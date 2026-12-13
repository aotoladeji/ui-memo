<?php

namespace App\Actions;

use App\Models\{AuditLog, Memo, MemoContribution, MemoRecipient, MemoRoute, User};
use App\Services\{ChainVisibility, RoutingGuard};
use Illuminate\Support\Facades\DB;

class ForwardMemo
{
    public function __construct(private RoutingGuard $guard, private ChainVisibility $vis) {}

    public function handle(User $sender, Memo $memo, array $in, bool $thruStep = false): MemoRoute
    {
        return DB::transaction(function () use ($sender, $memo, $in, $thruStep) {
            $currentMemo = Memo::findOrFail($memo->id);
            abort_if(
                !$thruStep && !empty($currentMemo->thru_chain) && is_null($currentMemo->thru_completed_at),
                409,
                'This memo is still in its THRU approval chain.'
            );

            // 1. Sender must hold the memo. Their latest hop becomes the parent.
            $parent = $this->vis->viewerRoute($memo, $sender, $in['from_route_id'] ?? null);

            // 2. Forwarding is peer-to-peer. Tighten here if governance forbids leaving the unit.
            $typedRecipients = $in['recipients'] ?? null;
            $recipientIds = $typedRecipients
                ? array_values(array_unique(array_map(fn ($recipient) => (int) $recipient['user_id'], $typedRecipients)))
                : array_values(array_unique(array_map('intval', $in['recipient_ids'] ?? [])));
            $this->guard->assertCanSend($sender, 'peer', $recipientIds);
            $editorIds = array_values(array_unique(array_map('intval', $in['editor_ids'] ?? [])));
            if ($editorIds) {
                abort_if($memo->document?->kind !== 'template', 422, 'Only template memos can be sent for editing.');
                abort_if(array_diff($editorIds, $recipientIds) || in_array($sender->id, $editorIds, true), 422, 'Editors must be selected recipients.');
            }

            // 3. A sender can only reference (include or exclude) what they can see themselves.
            $seen = $this->vis->visibleIds($memo, $sender, $parent->id);
            foreach ($in['rules'] ?? [] as $r) {
                abort_unless(in_array($r['target_id'], $seen[$r['target_type']] ?? [], true), 422, 'Invalid visibility target.');
            }

            // 4. The hop. Its id is the forward_id.
            $route = MemoRoute::create([
                'memo_id' => $memo->id, 'parent_route_id' => $parent->id, 'depth' => $parent->depth + 1,
                'path' => '', 'kind' => 'forward', 'from_user_id' => $sender->id,
                'annotation_mode' => $in['include_annotations'] ? 'all' : 'none',
                'note_mode' => $in['note_mode'] ?? 'all',
                'hidden_classifications' => $in['hidden_classifications'] ?? [],
                'message' => $in['message'] ?? null,
            ]);
            $route->update(['path' => $parent->path . $route->id . '/']);

            // 5. Per-item overrides; the original rows are never touched.
            foreach ($in['rules'] ?? [] as $r) {
                $route->rules()->create(['target_type' => $r['target_type'], 'target_id' => $r['target_id'], 'effect' => $r['effect']]);
            }

            // 6. Recipients and audit trail.
            $seenRecipients = [];
            foreach ($typedRecipients ?: array_map(fn ($uid) => ['user_id' => $uid, 'recipient_type' => 'to'], $recipientIds) as $recipient) {
                $uid = (int) $recipient['user_id'];
                if (! $uid || isset($seenRecipients[$uid])) continue;
                $seenRecipients[$uid] = true;
                MemoRecipient::create([
                    'memo_id' => $memo->id,
                    'route_id' => $route->id,
                    'user_id' => $uid,
                    'recipient_type' => $recipient['recipient_type'] ?? 'to',
                    'is_hidden_recipient' => (bool) ($recipient['is_hidden_recipient'] ?? false),
                    'delivered_at' => now(),
                ]);
            }
            foreach ($editorIds as $editorId) {
                MemoContribution::create([
                    'memo_id' => $memo->id, 'route_id' => $route->id,
                    'grantor_id' => $sender->id, 'editor_id' => $editorId,
                    'subject' => $memo->subject, 'body' => $memo->document->template_data['body'] ?? '',
                ]);
            }
            AuditLog::record($memo, $sender, 'memo.forwarded', [
                'route_id' => $route->id, 'to' => $recipientIds,
                'editor_ids' => $editorIds,
                'mask' => ['annotations' => $route->annotation_mode, 'notes' => $route->note_mode,
                           'classes' => $route->hidden_classifications, 'rules' => $in['rules'] ?? []],
            ]);
            return $route;
        });
    }
}
