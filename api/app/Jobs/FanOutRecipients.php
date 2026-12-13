<?php

namespace App\Jobs;

use App\Models\{MemoRecipient, MemoSendOutbox, User};
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

class FanOutRecipients implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 5;

    public array $backoff = [5, 30, 120];

    public function __construct(
        public int $memoId,
        public int $routeId,
        public string $type,
        public array $recipientIds,
        public int $senderId,
        public ?int $outboxId = null,
    ) {}

    public function handle(): void
    {
        $outbox = $this->outboxId ? MemoSendOutbox::find($this->outboxId) : null;
        if ($outbox && $outbox->status === 'completed') {
            return;
        }

        if ($outbox) {
            $outbox->increment('attempts');
            if ($outbox->status === 'failed') {
                $outbox->update(['status' => 'pending']);
            }
        }

        try {
            $sender = User::findOrFail($this->senderId);
            
            // Check if memo has an active THRU chain
            $memo = \App\Models\Memo::findOrFail($this->memoId);
            $hasActiveThruChain = !empty($memo->thru_chain) && is_null($memo->thru_completed_at);
            
            $now = now();
            $deliveredAt = $hasActiveThruChain ? null : $now;

            $q = User::where('is_active', 1)->where('id', '!=', $sender->id);

            match ($this->type) {
                'global' => null,
                'internal_unit' => $q->where('unit_id', $sender->unit_id)
                                     ->when($this->recipientIds, fn ($x) => $x->whereIn('id', $this->recipientIds)),
                'peer' => $q->whereIn('id', $this->recipientIds),
            };

            $q->select('id')->chunkById(1000, function ($users) use ($deliveredAt, $now) {
                MemoRecipient::insertOrIgnore($users->map(fn ($u) => [
                    'memo_id' => $this->memoId,
                    'route_id' => $this->routeId,
                    'user_id' => $u->id,
                    'recipient_type' => 'to',
                    'is_hidden_recipient' => false,
                    // Don't deliver to final recipients yet if THRU chain is active
                    'delivered_at' => $deliveredAt,
                    'created_at' => $now,
                    'updated_at' => $now,
                ])->all());
            });

            $payload = $outbox?->payload ?? [];
            $explicitIds = array_values(array_unique(array_map('intval', array_merge(
                $payload['cc'] ?? [],
                array_map(fn ($entry) => (int) ($entry['user_id'] ?? 0), $payload['distribution'] ?? []),
            ))));
            $activeIds = $explicitIds
                ? User::whereIn('id', $explicitIds)->where('is_active', 1)->pluck('id')->map(fn ($id) => (int) $id)->flip()
                : collect();

            $ccIds = array_values(array_unique(array_map('intval', $payload['cc'] ?? [])));
            foreach (array_chunk($ccIds, 1000) as $chunk) {
                $rows = [];
                foreach ($chunk as $userId) {
                    if (! isset($activeIds[$userId]) || $userId === $this->senderId) continue;
                    $rows[] = [
                        'memo_id' => $this->memoId,
                        'route_id' => $this->routeId,
                        'user_id' => $userId,
                        'recipient_type' => 'cc',
                        'is_hidden_recipient' => false,
                        'delivered_at' => $deliveredAt,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ];
                }
                if ($rows) MemoRecipient::insertOrIgnore($rows);
            }

            $distribution = $payload['distribution'] ?? [];
            $seen = [];
            $rows = [];
            foreach ($distribution as $entry) {
                $userId = (int) ($entry['user_id'] ?? 0);
                if (! $userId || $userId === $this->senderId || isset($seen[$userId])) continue;
                if (! isset($activeIds[$userId])) continue;
                $seen[$userId] = true;
                $rows[] = [
                    'memo_id' => $this->memoId,
                    'route_id' => $this->routeId,
                    'user_id' => $userId,
                    'recipient_type' => 'distribution',
                    'is_hidden_recipient' => (bool) ($entry['hidden'] ?? false),
                    'delivered_at' => $deliveredAt,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            foreach (array_chunk($rows, 1000) as $chunk) {
                MemoRecipient::insertOrIgnore($chunk);
            }

            if ($outbox) {
                $outbox->update([
                    'status' => 'completed',
                    'dispatched_at' => $outbox->dispatched_at ?? now(),
                    'processed_at' => now(),
                    'last_error' => null,
                ]);
            }
        } catch (Throwable $e) {
            if ($outbox) {
                $outbox->update([
                    'status' => 'failed',
                    'last_error' => $e->getMessage(),
                ]);
            }
            throw $e;
        }
    }
}
