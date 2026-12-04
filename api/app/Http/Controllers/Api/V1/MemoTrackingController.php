<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\ForwardToNextInChain;
use App\Http\Controllers\Controller;
use App\Models\{Memo, MemoRecipient, User};
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MemoTrackingController extends Controller
{
    public function show(Request $request, Memo $memo): JsonResponse
    {
        $user = $request->user();

        // Visibility check: user must be a recipient or the author
        $isAuthor = $memo->created_by === $user->id;
        $isRecipient = MemoRecipient::where('memo_id', $memo->id)
            ->where('user_id', $user->id)
            ->exists();

        abort_unless($isAuthor || $isRecipient, 403, 'You do not have access to this memo.');

        // Load all recipients with user info
        $recipients = MemoRecipient::where('memo_id', $memo->id)
            ->with('user:id,name,title,staff_no')
            ->orderBy('recipient_type') // 'thru' comes before 'to'
            ->orderBy('recipient_order')
            ->orderBy('id')
            ->get();

        // Separate THRU and TO recipients
        $thruRecipients = $recipients->where('recipient_type', 'thru')->values();
        $toRecipients = $recipients->where('recipient_type', 'to')->values();

        // Build THRU chain status
        $thruChainStatus = $thruRecipients->map(function ($recipient) use ($memo) {
            $isCurrent = $memo->thru_chain && 
                         isset($memo->thru_chain[$recipient->recipient_order]) &&
                         $recipient->recipient_order === $memo->current_thru_index;

            return [
                'user' => [
                    'id' => $recipient->user->id,
                    'name' => $recipient->user->name,
                    'title' => $recipient->user->title,
                    'staff_no' => $recipient->user->staff_no,
                ],
                'recipient_order' => $recipient->recipient_order,
                'delivered_at' => $recipient->delivered_at?->toISOString(),
                'read_at' => $recipient->read_at?->toISOString(),
                'forwarded_at' => $recipient->forwarded_at?->toISOString(),
                'is_current' => $isCurrent,
                'status' => $this->getThruStatus($recipient, $isCurrent, $memo),
            ];
        });

        // Build TO recipients status
        $toRecipientsStatus = $toRecipients->map(function ($recipient) {
            return [
                'user' => [
                    'id' => $recipient->user->id,
                    'name' => $recipient->user->name,
                    'title' => $recipient->user->title,
                    'staff_no' => $recipient->user->staff_no,
                ],
                'delivered_at' => $recipient->delivered_at?->toISOString(),
                'read_at' => $recipient->read_at?->toISOString(),
                'status' => $this->getToStatus($recipient),
            ];
        });

        return response()->json([
            'memo' => [
                'id' => $memo->id,
                'ref_no' => $memo->ref_no,
                'subject' => $memo->subject,
                'sent_at' => $memo->sent_at?->toISOString(),
                'has_thru_chain' => !empty($memo->thru_chain),
                'current_thru_index' => $memo->current_thru_index,
                'thru_completed_at' => $memo->thru_completed_at?->toISOString(),
            ],
            'thru_chain' => $thruChainStatus,
            'to_recipients' => $toRecipientsStatus,
        ]);
    }

    public function forwardThru(Request $request, Memo $memo, ForwardToNextInChain $action): JsonResponse
    {
        $user = $request->user();
        $result = $action->handle($user, $memo);

        return response()->json([
            'message' => 'Memo forwarded successfully in THRU chain.',
            'data' => $result,
        ]);
    }

    private function getThruStatus(MemoRecipient $recipient, bool $isCurrent, Memo $memo): string
    {
        if ($recipient->forwarded_at) {
            return 'forwarded';
        }
        if ($isCurrent && $recipient->delivered_at) {
            return 'pending';
        }
        if ($recipient->delivered_at) {
            return 'delivered';
        }
        return 'awaiting';
    }

    private function getToStatus(MemoRecipient $recipient): string
    {
        if ($recipient->read_at) {
            return 'read';
        }
        if ($recipient->delivered_at) {
            return 'delivered';
        }
        return 'pending';
    }
}
