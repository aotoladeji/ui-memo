<?php

namespace App\Actions;

use App\Models\{AuditLog, Memo, MemoContribution, MemoRecipient, MemoRoute, MemoSendOutbox, User};
use App\Services\{RoutingGuard, SendOutboxProcessor};
use Illuminate\Support\Facades\DB;

class SendMemo
{
    public function __construct(
        private RoutingGuard $guard,
        private SendOutboxProcessor $outbox,
    ) {}

    public function handle(User $u, Memo $memo, array $recipientIds = [], array $thruUserIds = [], array $editorIds = []): Memo
    {
        $recipientIds = array_values(array_unique(array_map('intval', $recipientIds)));
        $thruUserIds = array_values(array_unique(array_map('intval', $thruUserIds)));
        $editorIds = array_values(array_unique(array_map('intval', $editorIds)));
        abort_if(
            array_intersect($recipientIds, $thruUserIds),
            422,
            'A person cannot be both an approval-chain recipient and a final recipient.'
        );

        $outboxRow = DB::transaction(function () use ($memo, $u, $recipientIds, $thruUserIds, $editorIds) {
            $locked = Memo::whereKey($memo->id)->lockForUpdate()->firstOrFail();

            abort_unless($locked->created_by === $u->id, 403, 'Only the author can send a draft.');
            abort_if($locked->status !== 'draft', 409, 'This memo has already been sent.');
            if ($editorIds) {
                abort_if($locked->document?->kind !== 'template', 422, 'Only template memos can be sent for editing.');
                abort_if($locked->routing_type === 'global' || array_diff($editorIds, $recipientIds), 422, 'Editors must be selected final recipients.');
                abort_if(in_array($u->id, $editorIds, true), 422, 'You cannot grant editing permission to yourself.');
                $editors = User::whereIn('id', $editorIds)->where('is_active', true);
                if ($locked->routing_type === 'internal_unit') {
                    $editors->where('unit_id', $u->unit_id);
                }
                abort_if($editors->count() !== count($editorIds), 422, 'Editors must be active eligible recipients.');
            }

            if ($locked->routing_type === 'peer' && empty($recipientIds)) {
                abort(422, 'Choose at least one recipient.');
            }

            $this->guard->assertCanSend($u, $locked->routing_type, $recipientIds);

            $route = MemoRoute::where(['memo_id' => $locked->id, 'kind' => 'origin'])->firstOrFail();
            foreach ($editorIds as $editorId) {
                MemoContribution::create([
                    'memo_id' => $locked->id,
                    'route_id' => $route->id,
                    'grantor_id' => $u->id,
                    'editor_id' => $editorId,
                    'subject' => $locked->subject,
                    'body' => $locked->document->template_data['body'] ?? '',
                ]);
            }

            // If THRU chain is provided, set it on the memo
            if (!empty($thruUserIds)) {
                $locked->update([
                    'thru_chain' => $thruUserIds,
                    'current_thru_index' => 0,
                ]);
            }

            $updated = Memo::where('id', $locked->id)
                ->where('created_by', $u->id)
                ->where('status', 'draft')
                ->update(['status' => 'sent', 'sent_at' => now()]);
            abort_if($updated !== 1, 409, 'This memo has already been sent.');

            // Create THRU recipients if chain exists
            if (!empty($thruUserIds)) {
                $now = now();
                foreach ($thruUserIds as $index => $userId) {
                    MemoRecipient::create([
                        'memo_id' => $locked->id,
                        'route_id' => $route->id,
                        'user_id' => $userId,
                        'recipient_type' => 'thru',
                        'recipient_order' => $index,
                        // Only the first THRU person receives it immediately
                        'delivered_at' => $index === 0 ? $now : null,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
            }

            AuditLog::record($locked, $u, 'memo.sent', [
                'type' => $locked->routing_type,
                'count' => count($recipientIds),
                'thru_count' => count($thruUserIds),
                'editor_ids' => $editorIds,
            ]);

            return MemoSendOutbox::create([
                'memo_id' => $locked->id,
                'route_id' => $route->id,
                'sender_id' => $u->id,
                'routing_type' => $locked->routing_type,
                'recipient_ids' => $recipientIds,
                'status' => 'pending',
            ]);
        });

        // Dispatched only after the draft->sent + audit + outbox transaction commits.
        $this->outbox->dispatch($outboxRow);

        return $memo->refresh();
    }
}
