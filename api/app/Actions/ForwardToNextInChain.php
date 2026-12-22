<?php

namespace App\Actions;

use App\Models\{AuditLog, Memo, MemoRecipient, MemoSendOutbox, User};
use Illuminate\Support\Facades\DB;

class ForwardToNextInChain
{
    public function __construct(private ForwardMemo $forwardMemo) {}

    public function handle(User $user, Memo $memo, array $input = []): array
    {
        return DB::transaction(function () use ($user, $memo, $input) {
            $locked = Memo::whereKey($memo->id)->lockForUpdate()->firstOrFail();

            abort_if(empty($locked->thru_chain), 422, 'This memo does not have a THRU chain.');
            abort_if(!is_null($locked->thru_completed_at), 422, 'THRU chain has already been completed.');

            $currentIndex = (int) $locked->current_thru_index;
            $thruChain = array_map('intval', $locked->thru_chain);
            abort_unless(
                isset($thruChain[$currentIndex]) && $thruChain[$currentIndex] === $user->id,
                403,
                'You are not the current THRU recipient for this memo.'
            );

            $currentRecipient = MemoRecipient::where([
                'memo_id' => $locked->id,
                'user_id' => $user->id,
                'recipient_type' => 'thru',
                'recipient_order' => $currentIndex,
            ])->firstOrFail();

            $nextIndex = $currentIndex + 1;
            $isLastThru = $nextIndex >= count($thruChain);
            if ($isLastThru) {
                $outbox = MemoSendOutbox::where('memo_id', $locked->id)->latest('id')->first();
                abort_if($outbox && $outbox->status !== 'completed', 409, 'Final recipients are still being prepared. Try forwarding again shortly.');
            }

            $pendingFinal = $isLastThru
                ? MemoRecipient::where('memo_id', $locked->id)
                    ->whereIn('recipient_type', ['to', 'cc', 'distribution'])
                    ->whereNull('delivered_at')
                    ->get(['user_id', 'recipient_type', 'is_hidden_recipient'])
                    ->unique('user_id')
                    ->values()
                : collect();

            $recipientIds = $isLastThru
                ? $pendingFinal->pluck('user_id')->map(fn ($id) => (int) $id)->all()
                : [$thruChain[$nextIndex]];

            $typedRecipients = $isLastThru
                ? $pendingFinal->map(fn ($recipient) => [
                    'user_id' => (int) $recipient->user_id,
                    'recipient_type' => $recipient->recipient_type,
                    'is_hidden_recipient' => (bool) $recipient->is_hidden_recipient,
                ])->all()
                : null;

            $payload = [
                'recipient_ids' => $recipientIds,
                'message' => $input['message'] ?? null,
                'include_annotations' => $input['include_annotations'] ?? true,
                'note_mode' => $input['note_mode'] ?? 'all',
                'hidden_classifications' => $input['hidden_classifications'] ?? [],
                'rules' => $input['rules'] ?? [],
                'from_route_id' => $currentRecipient->route_id,
            ];
            if ($typedRecipients !== null) {
                $payload['recipients'] = $typedRecipients;
            }

            $route = $this->forwardMemo->handle($user, $locked, $payload, true);

            $currentRecipient->update(['forwarded_at' => now()]);

            if (!$isLastThru) {
                $nextThruUserId = $recipientIds[0];
                $nextRecipient = MemoRecipient::where('route_id', $route->id)
                    ->where('user_id', $nextThruUserId)
                    ->firstOrFail();
                $nextRecipient->update([
                    'recipient_type' => 'thru',
                    'recipient_order' => $nextIndex,
                ]);
                // Remove any stale thru recipients at this order from other branches
                MemoRecipient::where('memo_id', $locked->id)
                    ->where('user_id', $nextThruUserId)
                    ->where('recipient_type', 'thru')
                    ->where('recipient_order', $nextIndex)
                    ->where('id', '!=', $nextRecipient->id)
                    ->delete();

                $locked->update(['current_thru_index' => $nextIndex]);
                AuditLog::record($locked, $user, 'memo.thru_forwarded', [
                    'from_index' => $currentIndex,
                    'to_index' => $nextIndex,
                    'next_user_id' => $nextThruUserId,
                    'route_id' => $route->id,
                ]);

                return [
                    'status' => 'forwarded_to_next',
                    'route_id' => $route->id,
                    'recipient_ids' => $recipientIds,
                    'next_thru_user_id' => $nextThruUserId,
                    'remaining_thru_count' => count($thruChain) - $nextIndex - 1,
                ];
            } else {
                // When THRU chain completes, only delete final recipients that haven't been delivered yet
                MemoRecipient::where('memo_id', $locked->id)
                    ->whereIn('recipient_type', ['to', 'cc', 'distribution'])
                    ->whereNull('delivered_at')
                    ->whereIn('user_id', $recipientIds)
                    ->delete();
                $locked->update([
                    'current_thru_index' => $nextIndex,
                    'thru_completed_at' => now(),
                ]);

                AuditLog::record($locked, $user, 'memo.thru_completed', [
                    'from_index' => $currentIndex,
                    'delivered_to_count' => count($recipientIds),
                    'route_id' => $route->id,
                ]);

                return [
                    'status' => 'chain_completed',
                    'route_id' => $route->id,
                    'recipient_ids' => $recipientIds,
                    'delivered_to_count' => count($recipientIds),
                ];
            }
        });
    }
}
