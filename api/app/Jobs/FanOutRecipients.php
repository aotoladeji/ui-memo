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
            
            $q = User::where('is_active', 1)->where('id', '!=', $sender->id);

            match ($this->type) {
                'global' => null,
                'internal_unit' => $q->where('unit_id', $sender->unit_id)
                                     ->when($this->recipientIds, fn ($x) => $x->whereIn('id', $this->recipientIds)),
                'peer' => $q->whereIn('id', $this->recipientIds),
            };

            $q->select('id')->chunkById(1000, function ($users) use ($hasActiveThruChain) {
                $now = now();
                MemoRecipient::insertOrIgnore($users->map(fn ($u) => [
                    'memo_id' => $this->memoId,
                    'route_id' => $this->routeId,
                    'user_id' => $u->id,
                    'recipient_type' => 'to',
                    // Don't deliver to TO recipients yet if THRU chain is active
                    'delivered_at' => $hasActiveThruChain ? null : $now,
                    'created_at' => $now,
                    'updated_at' => $now,
                ])->all());
            });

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
