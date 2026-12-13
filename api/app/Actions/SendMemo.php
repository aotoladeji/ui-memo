<?php

namespace App\Actions;

use App\Models\{AuditLog, Faculty, Memo, MemoContribution, MemoDistributionTarget, MemoDraftingRequest, MemoRecipient, MemoRoute, MemoSendOutbox, Unit, User};
use App\Services\{RoutingGuard, SendOutboxProcessor};
use Illuminate\Support\Facades\DB;

class SendMemo
{
    public function __construct(
        private RoutingGuard $guard,
        private SendOutboxProcessor $outbox,
    ) {}

    /**
     * @param array<int,int> $distribution each entry: ['target_type' => faculty|unit|user, 'target_id' => int, 'hidden' => bool]
     */
    public function handle(
        User $u,
        Memo $memo,
        array $recipientIds = [],
        array $thruUserIds = [],
        array $editorIds = [],
        array $recipientUnitIds = [],
        array $ccUserIds = [],
        array $distribution = [],
    ): Memo {
        $recipientIds = array_values(array_unique(array_map('intval', $recipientIds)));
        $recipientUnitIds = array_values(array_unique(array_map('intval', $recipientUnitIds)));
        $thruUserIds = array_values(array_unique(array_map('intval', $thruUserIds)));
        $editorIds = array_values(array_unique(array_map('intval', $editorIds)));
        $ccUserIds = array_values(array_unique(array_map('intval', $ccUserIds)));

        $distribution = collect($distribution)
            ->map(fn ($target) => [
                'target_type' => (string) ($target['target_type'] ?? ''),
                'target_id' => (int) ($target['target_id'] ?? 0),
                'hidden' => (bool) ($target['hidden'] ?? false),
            ])
            ->filter(fn ($target) => $target['target_id'] > 0)
            ->unique(fn ($target) => $target['target_type'] . ':' . $target['target_id'])
            ->values()
            ->all();

        abort_if(
            array_intersect($recipientIds, $thruUserIds),
            422,
            'A person cannot be both an approval-chain recipient and a final recipient.'
        );

        $outboxRow = DB::transaction(function () use ($memo, $u, $recipientIds, $recipientUnitIds, $thruUserIds, $editorIds, $ccUserIds, $distribution) {
            $locked = Memo::whereKey($memo->id)->lockForUpdate()->firstOrFail();

            $isPrincipal = $locked->created_by === $u->id;
            if (! $isPrincipal) {
                $request = MemoDraftingRequest::where('memo_id', $locked->id)->first();
                abort_unless(
                    $locked->drafted_by_id === $u->id
                    && $request?->drafter_id === $u->id
                    && $request?->status === 'approved'
                    && $request->send_authorized,
                    403,
                    'The unit head or principal officer has not authorised this person to send the memo.'
                );
            }
            abort_if($locked->status !== 'draft', 409, 'This memo has already been sent.');

            $hasDistribution = ! empty($distribution);
            $hasCc = ! empty($ccUserIds);
            if ($hasDistribution || $hasCc) {
                abort_unless(
                    $locked->document()->where('kind', 'template')->exists(),
                    422,
                    'Distribution and CC recipients are only available on template memos.'
                );
                abort_unless(
                    $locked->routing_type === 'peer',
                    422,
                    'Distribution and CC recipients are only available when sending to specific recipients.'
                );
            }

            // A memo can be addressed to whole units. Delivery still uses active members;
            // the unit receives/manages it without the sender choosing individual staff.
            if ($recipientUnitIds) {
                $validUnitCount = Unit::whereIn('id', $recipientUnitIds)->count();
                abort_if($validUnitCount !== count($recipientUnitIds), 422, 'Unknown or inactive unit.');

                $unitMemberIds = User::whereIn('unit_id', $recipientUnitIds)
                    ->where('is_active', true)
                    ->pluck('id')
                    ->map(fn ($id) => (int) $id)
                    ->all();
                $recipientIds = array_values(array_unique(array_merge($recipientIds, $unitMemberIds)));
            }

            $recipientIds = array_values(array_diff($recipientIds, [$u->id]));
            $ccUserIds = array_values(array_diff($ccUserIds, [$u->id], $thruUserIds, $recipientIds));

            abort_if(array_intersect($recipientIds, $thruUserIds), 422, 'A person cannot be both an approval-chain recipient and a final recipient.');
            abort_if(array_intersect($ccUserIds, $thruUserIds), 422, 'A person cannot be both an approval-chain recipient and a CC recipient.');

            if ($ccUserIds) {
                $validCcCount = User::whereIn('id', $ccUserIds)->where('is_active', true)->count();
                abort_if($validCcCount !== count($ccUserIds), 422, 'Unknown or inactive CC recipient.');
            }

            // Resolve distribution targets to active members and a printed label snapshot.
            $distributionRows = [];
            $distributionMembers = []; // user_id => hidden (visible membership wins)
            $sort = 0;
            foreach ($distribution as $target) {
                abort_unless(
                    in_array($target['target_type'], ['faculty', 'unit', 'user'], true),
                    422,
                    'Unknown distribution target.'
                );

                if ($target['target_type'] === 'faculty') {
                    $faculty = Faculty::findOrFail($target['target_id']);
                    $memberIds = User::where('is_active', true)
                        ->whereHas('unit.department', fn ($query) => $query->where('faculty_id', $faculty->id))
                        ->pluck('id')
                        ->map(fn ($id) => (int) $id)
                        ->all();
                    $label = $faculty->name;
                } elseif ($target['target_type'] === 'unit') {
                    $unit = Unit::findOrFail($target['target_id']);
                    $memberIds = User::where('unit_id', $unit->id)
                        ->where('is_active', true)
                        ->pluck('id')
                        ->map(fn ($id) => (int) $id)
                        ->all();
                    $label = $unit->name;
                } else {
                    $person = User::where('id', $target['target_id'])->where('is_active', true)->firstOrFail();
                    $memberIds = [(int) $person->id];
                    $label = $person->name;
                }

                $distributionRows[] = [
                    'memo_id' => $locked->id,
                    'target_type' => $target['target_type'],
                    'target_id' => $target['target_id'],
                    'label' => $label,
                    'hidden' => $target['hidden'],
                    'sort_order' => $sort++,
                    'created_at' => now(),
                    'updated_at' => now(),
                ];

                foreach ($memberIds as $memberId) {
                    if (in_array($memberId, $thruUserIds, true) || in_array($memberId, $recipientIds, true) || in_array($memberId, $ccUserIds, true) || $memberId === $u->id) {
                        continue;
                    }
                    $distributionMembers[$memberId] = array_key_exists($memberId, $distributionMembers)
                        ? ($distributionMembers[$memberId] && $target['hidden'])
                        : $target['hidden'];
                }
            }

            if ($editorIds) {
                abort_if($locked->document?->kind !== 'template', 422, 'Only template memos can be sent for editing.');
                abort_if($locked->routing_type === 'global' || array_diff($editorIds, $recipientIds), 422, 'Editors must be selected final recipients.');
                abort_if(in_array($locked->created_by, $editorIds, true), 422, 'You cannot grant editing permission to yourself.');
                $editors = User::whereIn('id', $editorIds)->where('is_active', true);
                if ($locked->routing_type === 'internal_unit') {
                    $credentialUserForEditors = User::findOrFail($locked->created_by);
                    $editors->where('unit_id', $credentialUserForEditors->unit_id);
                }
                abort_if($editors->count() !== count($editorIds), 422, 'Editors must be active eligible recipients.');
            }

            $finalUserIds = array_values(array_unique(array_merge(
                $recipientIds,
                $ccUserIds,
                array_map('intval', array_keys($distributionMembers)),
            )));

            if ($locked->routing_type === 'peer' && empty($finalUserIds)) {
                abort(422, 'Choose at least one recipient, CC, or distribution target.');
            }

            $routingUser = $u;
            if (! $isPrincipal) {
                $routingUser = User::findOrFail($locked->created_by);
            }
            $this->guard->assertCanSend($routingUser, $locked->routing_type, $finalUserIds);

            $route = MemoRoute::where(['memo_id' => $locked->id, 'kind' => 'origin'])->firstOrFail();
            foreach ($editorIds as $editorId) {
                MemoContribution::create([
                    'memo_id' => $locked->id,
                    'route_id' => $route->id,
                    'grantor_id' => $locked->created_by,
                    'editor_id' => $editorId,
                    'subject' => $locked->subject,
                    'body' => $locked->document->template_data['body'] ?? '',
                ]);
            }

            // If THRU chain is provided, set it on the memo
            if (! empty($thruUserIds)) {
                $locked->update([
                    'thru_chain' => $thruUserIds,
                    'current_thru_index' => 0,
                ]);
            }

            MemoDistributionTarget::where('memo_id', $locked->id)->delete();
            if ($distributionRows) {
                MemoDistributionTarget::insert($distributionRows);
            }

            $updated = Memo::where('id', $locked->id)
                ->where('created_by', $locked->created_by)
                ->where('status', 'draft')
                ->update(['status' => 'sent', 'sent_at' => now()]);
            abort_if($updated !== 1, 409, 'This memo has already been sent.');

            // Create THRU recipients if chain exists
            if (! empty($thruUserIds)) {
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

            $typedDistribution = collect($distributionMembers)
                ->map(fn (bool $hidden, int $userId) => ['user_id' => $userId, 'hidden' => $hidden])
                ->values()
                ->all();

            AuditLog::record($locked, $u, 'memo.sent', [
                'type' => $locked->routing_type,
                'count' => count($recipientIds),
                'recipient_unit_ids' => $recipientUnitIds,
                'recipient_unit_count' => count($recipientUnitIds),
                'cc_count' => count($ccUserIds),
                'distribution_count' => count($distributionMembers),
                'distribution_targets' => collect($distributionRows)->map(fn ($row) => [
                    'type' => $row['target_type'],
                    'id' => $row['target_id'],
                    'hidden' => $row['hidden'],
                ])->all(),
                'hidden_distribution_count' => collect($distributionMembers)->filter()->count(),
                'thru_count' => count($thruUserIds),
                'editor_ids' => $editorIds,
                'drafted_by_id' => $locked->drafted_by_id,
                'on_behalf_of_id' => $locked->created_by !== $u->id ? $locked->created_by : null,
                'sent_by_id' => $u->id,
            ]);

            return MemoSendOutbox::create([
                'memo_id' => $locked->id,
                'route_id' => $route->id,
                'sender_id' => $routingUser->id,
                'routing_type' => $locked->routing_type,
                'recipient_ids' => $recipientIds,
                'payload' => [
                    'cc' => $ccUserIds,
                    'distribution' => $typedDistribution,
                ],
                'status' => 'pending',
            ]);
        });

        // Dispatched only after the draft->sent + audit + outbox transaction commits.
        $this->outbox->dispatch($outboxRow);

        return $memo->refresh();
    }
}
