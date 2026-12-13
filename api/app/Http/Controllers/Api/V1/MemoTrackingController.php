<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\ForwardToNextInChain;
use App\Http\Controllers\Controller;
use App\Models\{Memo, MemoRecipient, MemoRoute, User};
use App\Services\{ChainVisibility, MemoAudience};
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MemoTrackingController extends Controller
{
    private const THRU_FORWARD_RULES = [
        'message' => 'nullable|string|max:2000',
        'include_annotations' => 'required|boolean',
        'note_mode' => 'required|in:all,none',
        'hidden_classifications' => 'array',
        'hidden_classifications.*' => 'in:executive,confidential',
        'rules' => 'array|max:500',
        'rules.*.target_type' => 'required|in:sticky_note,annotation,minute',
        'rules.*.target_id' => 'required|integer',
        'rules.*.effect' => 'required|in:include,exclude',
        'from_route_id' => 'nullable|integer|min:1',
    ];

    public function show(Request $request, Memo $memo, MemoAudience $audience): JsonResponse
    {
        $user = $request->user();

        // Visibility check: user must be a recipient, the author, or a SuperAdmin auditing the memo.
        $isAuthor = $memo->created_by === $user->id;
        $isSuperAdmin = $user->isSuperAdmin();
        $isRecipient = MemoRecipient::where('memo_id', $memo->id)
            ->where('user_id', $user->id)
            ->whereNotNull('delivered_at')
            ->exists();

        abort_unless($isAuthor || $isRecipient || $isSuperAdmin, 403, 'You do not have access to this memo.');

        $canSeeHidden = $audience->canSeeHidden($memo, $user);

        // Load all recipients with user info. Hidden distribution members exist only
        // for the sender and SuperAdmins; everyone else must not even learn their names.
        $recipients = MemoRecipient::where('memo_id', $memo->id)
            ->with('user:id,name,staff_no')
            ->orderBy('recipient_type') // 'thru' comes before 'to'
            ->orderBy('recipient_order')
            ->orderBy('id')
            ->get()
            ->filter(fn (MemoRecipient $recipient) => $canSeeHidden
                || ! ($recipient->recipient_type === 'distribution' && $recipient->is_hidden_recipient))
            ->values();

        // Separate THRU and TO recipients
        $thruRecipients = $recipients->where('recipient_type', 'thru')->values();
        $toRecipients = $recipients->where('recipient_type', 'to')->values();
        $ccRecipients = $recipients->where('recipient_type', 'cc')->unique('user_id')->values();
        $distributionRecipients = $recipients->where('recipient_type', 'distribution')->unique('user_id')->values();

        // Build THRU chain status
        $thruChainStatus = $thruRecipients->map(function ($recipient) use ($memo) {
            $isCurrent = $memo->thru_chain && 
                         isset($memo->thru_chain[$recipient->recipient_order]) &&
                         $recipient->recipient_order === $memo->current_thru_index;

            return [
                'user' => [
                    'id' => $recipient->user->id,
                    'name' => $recipient->user->name,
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
                    'staff_no' => $recipient->user->staff_no,
                ],
                'delivered_at' => $recipient->delivered_at?->toISOString(),
                'read_at' => $recipient->read_at?->toISOString(),
                'status' => $this->getToStatus($recipient),
            ];
        });

        $ccRecipientsStatus = $ccRecipients->map(function ($recipient) {
            return [
                'user' => [
                    'id' => $recipient->user->id,
                    'name' => $recipient->user->name,
                    'staff_no' => $recipient->user->staff_no,
                ],
                'delivered_at' => $recipient->delivered_at?->toISOString(),
                'read_at' => $recipient->read_at?->toISOString(),
                'status' => $this->getToStatus($recipient),
            ];
        });

        $distributionStatus = $distributionRecipients->map(function ($recipient) use ($canSeeHidden) {
            return [
                'user' => [
                    'id' => $recipient->user->id,
                    'name' => $recipient->user->name,
                    'staff_no' => $recipient->user->staff_no,
                ],
                'hidden' => $canSeeHidden && (bool) $recipient->is_hidden_recipient,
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
            'cc_recipients' => $ccRecipientsStatus,
            'distribution' => $audience->distribution($memo, $user),
            'distribution_recipients' => $distributionStatus,
        ]);
    }

    public function forwardThru(Request $request, Memo $memo, ForwardToNextInChain $action): JsonResponse
    {
        $user = $request->user();
        $result = $action->handle($user, $memo, $request->validate(self::THRU_FORWARD_RULES));

        return response()->json([
            'message' => 'Memo forwarded successfully in THRU chain.',
            'data' => $result,
        ]);
    }

    public function previewForwardThru(
        Request $request,
        Memo $memo,
        ForwardToNextInChain $action,
        ChainVisibility $visibility
    ): JsonResponse {
        $input = $request->validate(self::THRU_FORWARD_RULES);
        DB::beginTransaction();
        try {
            $result = $action->handle($request->user(), $memo, $input);
            $route = MemoRoute::findOrFail($result['route_id']);
            $recipientIds = $result['recipient_ids'];
            $users = User::whereIn('id', $recipientIds)->get(['id', 'name'])->keyBy('id');
            $previews = [];

            foreach ($recipientIds as $recipientId) {
                $visible = $visibility->viewAt($memo, $route->path, $recipientId);
                $previews[] = [
                    'recipient_id' => $recipientId,
                    'recipient' => [
                        'id' => $recipientId,
                        'name' => $users->get($recipientId)?->name ?? '',
                    ],
                    'notes' => $visible['notes']->map->only('id', 'page_number', 'x', 'y', 'body', 'addressed_to', 'classification', 'author_id')->values()->all(),
                    'annotations' => $visible['annotations']->map->only('id', 'page_number', 'tool', 'geometry', 'style')->values()->all(),
                    'replies' => $visible['replies']->map->only('id', 'note_id', 'body', 'author_id')->values()->all(),
                    'minutes' => $visible['minutes']->map->only('id', 'page_number', 'x', 'y', 'body', 'addressed_to', 'classification', 'author_id')->values()->all(),
                    'minute_replies' => $visible['minute_replies']->map->only('id', 'minute_id', 'body', 'author_id')->values()->all(),
                ];
            }

            $first = $previews[0] ?? [
                'notes' => [],
                'annotations' => [],
                'replies' => [],
                'minutes' => [],
                'minute_replies' => [],
            ];

            return response()->json([
                'notes' => $first['notes'],
                'annotations' => $first['annotations'],
                'replies' => $first['replies'],
                'minutes' => $first['minutes'],
                'minute_replies' => $first['minute_replies'],
                'recipients' => $previews,
            ]);
        } finally {
            DB::rollBack();
        }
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
