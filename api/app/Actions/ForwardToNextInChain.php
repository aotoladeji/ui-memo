<?php

namespace App\Actions;

use App\Models\{AuditLog, Memo, MemoRecipient, User};
use Illuminate\Support\Facades\DB;

class ForwardToNextInChain
{
    public function handle(User $user, Memo $memo): array
    {
        return DB::transaction(function () use ($user, $memo) {
            $locked = Memo::whereKey($memo->id)->lockForUpdate()->firstOrFail();

            // Validate memo has THRU chain
            abort_if(empty($locked->thru_chain), 422, 'This memo does not have a THRU chain.');
            abort_if(!is_null($locked->thru_completed_at), 422, 'THRU chain has already been completed.');

            $currentIndex = $locked->current_thru_index;
            $thruChain = $locked->thru_chain;

            // Validate current user is the active THRU person
            abort_unless(
                isset($thruChain[$currentIndex]) && $thruChain[$currentIndex] === $user->id,
                403,
                'You are not the current THRU recipient for this memo.'
            );

            // Update current THRU person's recipient record
            $currentRecipient = MemoRecipient::where([
                'memo_id' => $locked->id,
                'user_id' => $user->id,
                'recipient_type' => 'thru',
                'recipient_order' => $currentIndex,
            ])->firstOrFail();

            $currentRecipient->update(['forwarded_at' => now()]);

            // Increment the index
            $nextIndex = $currentIndex + 1;
            $locked->update(['current_thru_index' => $nextIndex]);

            $nextRecipient = null;

            // Check if there are more THRU persons
            if ($nextIndex < count($thruChain)) {
                // Deliver to next THRU person
                $nextThruUserId = $thruChain[$nextIndex];
                $nextRecipient = MemoRecipient::where([
                    'memo_id' => $locked->id,
                    'user_id' => $nextThruUserId,
                    'recipient_type' => 'thru',
                    'recipient_order' => $nextIndex,
                ])->firstOrFail();

                $nextRecipient->update(['delivered_at' => now()]);

                AuditLog::record($locked, $user, 'memo.thru_forwarded', [
                    'from_index' => $currentIndex,
                    'to_index' => $nextIndex,
                    'next_user_id' => $nextThruUserId,
                ]);

                return [
                    'status' => 'forwarded_to_next',
                    'next_thru_user_id' => $nextThruUserId,
                    'remaining_thru_count' => count($thruChain) - $nextIndex - 1,
                ];
            } else {
                // Chain complete - deliver to all final TO recipients
                $locked->update(['thru_completed_at' => now()]);

                $deliveredCount = MemoRecipient::where([
                    'memo_id' => $locked->id,
                    'recipient_type' => 'to',
                ])
                ->whereNull('delivered_at')
                ->update(['delivered_at' => now()]);

                AuditLog::record($locked, $user, 'memo.thru_completed', [
                    'from_index' => $currentIndex,
                    'delivered_to_count' => $deliveredCount,
                ]);

                return [
                    'status' => 'chain_completed',
                    'delivered_to_count' => $deliveredCount,
                ];
            }
        });
    }
}
