<?php

namespace App\Services;

use App\Models\{Memo, MemoDistributionTarget, MemoRecipient, User};
use Illuminate\Support\Collection;

/**
 * Decides which distribution entries and CC recipients a viewer may see.
 * Hidden distribution members are visible only to the memo principal (sender)
 * and SuperAdmins; everyone else sees just the visible entries.
 */
class MemoAudience
{
    public function canSeeHidden(Memo $memo, User $viewer): bool
    {
        return $viewer->isSuperAdmin() || (int) $memo->created_by === (int) $viewer->id;
    }

    /**
     * @param Collection<int,MemoDistributionTarget>|null $targets pre-loaded for list endpoints
     * @return array<int,array{type:string,id:int,label:string,hidden:bool}>
     */
    public function distribution(Memo $memo, User $viewer, ?Collection $targets = null): array
    {
        $targets ??= $memo->distributionTargets()->orderBy('sort_order')->orderBy('id')->get();
        $seeHidden = $this->canSeeHidden($memo, $viewer);

        return $targets
            ->filter(fn (MemoDistributionTarget $target) => $seeHidden || ! $target->hidden)
            ->map(fn (MemoDistributionTarget $target) => [
                'type' => $target->target_type,
                'id' => (int) $target->target_id,
                'label' => $target->label,
                'hidden' => (bool) $target->hidden,
            ])
            ->values()
            ->all();
    }

    /**
     * @param Collection<int,MemoRecipient>|null $rows pre-loaded for list endpoints
     * @return array<int,array{id:int,name:?string,staff_no:?string}>
     */
    public function ccRecipients(Memo $memo, ?Collection $rows = null): array
    {
        $rows ??= $memo->recipients()
            ->where('recipient_type', 'cc')
            ->with('user:id,name,staff_no')
            ->get();

        return $rows
            ->unique('user_id')
            ->map(fn (MemoRecipient $row) => [
                'id' => (int) $row->user_id,
                'name' => $row->user?->name,
                'staff_no' => $row->user?->staff_no,
            ])
            ->values()
            ->all();
    }
}
