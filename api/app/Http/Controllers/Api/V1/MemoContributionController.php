<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\InitiateMemo;
use App\Http\Controllers\Controller;
use App\Models\{AuditLog, Memo, MemoContribution};
use App\Services\ChainVisibility;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MemoContributionController extends Controller
{
    public function index(Request $request, Memo $memo, ChainVisibility $visibility)
    {
        $visibility->viewerRoute($memo, $request->user());
        $userId = $request->user()->id;
        $rows = $memo->contributions()->with('editor:id,name')
            ->where(fn ($query) => $query
                ->where(fn ($editor) => $editor->where('editor_id', $userId)->whereExists(function ($recipient) use ($userId) {
                    $recipient->selectRaw('1')->from('memo_recipients')
                        ->whereColumn('memo_recipients.route_id', 'memo_contributions.route_id')
                        ->where('memo_recipients.user_id', $userId)->whereNotNull('memo_recipients.delivered_at');
                }))
                ->orWhere('grantor_id', $userId))
            ->get();

        return $rows->map(fn (MemoContribution $row) => [
            'id' => $row->id,
            'editor_id' => $row->editor_id,
            'editor_name' => $row->editor?->name,
            'status' => $row->status,
            'subject' => $row->editor_id === $userId || $row->status !== 'draft' ? $row->subject : null,
            'body' => $row->editor_id === $userId || $row->status !== 'draft' ? $row->body : null,
            'revised_memo_id' => $row->grantor_id === $userId ? $row->revised_memo_id : null,
        ]);
    }

    public function save(Request $request, Memo $memo, MemoContribution $contribution, ChainVisibility $visibility)
    {
        $visibility->viewerRoute($memo, $request->user());
        $data = $request->validate([
            'subject' => 'required|string|max:255',
            'body' => 'present|string|max:250000',
            'submit' => 'required|boolean',
        ]);

        DB::transaction(function () use ($request, $memo, $contribution, $data) {
            $row = MemoContribution::whereKey($contribution->id)->lockForUpdate()->firstOrFail();
            abort_unless($row->memo_id === $memo->id && $row->editor_id === $request->user()->id, 404);
            abort_unless($memo->recipients()->where('route_id', $row->route_id)->where('user_id', $row->editor_id)->whereNotNull('delivered_at')->exists(), 404);
            abort_unless($row->status === 'draft', 409, 'This contribution has already been submitted.');
            $row->update(['subject' => $data['subject'], 'body' => $data['body'], 'status' => $data['submit'] ? 'submitted' : 'draft']);
            if ($data['submit']) {
                AuditLog::record($memo, $request->user(), 'memo.contribution_submitted', ['contribution_id' => $row->id]);
            }
        });

        return ['message' => $data['submit'] ? 'Contribution sent back for review.' : 'Working draft saved.'];
    }

    public function accept(Request $request, Memo $memo, MemoContribution $contribution, ChainVisibility $visibility, InitiateMemo $initiate)
    {
        $visibility->viewerRoute($memo, $request->user());
        $data = $request->validate([
            'subject' => 'required|string|max:255',
            'body' => 'present|string|max:250000',
            'page_count' => 'required|integer|min:1|max:500',
            'page_dims' => 'required|array|max:500',
            'page_dims.*.w' => 'required|numeric|gt:0',
            'page_dims.*.h' => 'required|numeric|gt:0',
        ]);

        $draft = DB::transaction(function () use ($request, $memo, $contribution, $data, $initiate) {
            $row = MemoContribution::whereKey($contribution->id)->lockForUpdate()->firstOrFail();
            abort_unless($row->memo_id === $memo->id && $row->grantor_id === $request->user()->id, 404);
            abort_unless($row->status === 'submitted', 409, 'This contribution is not awaiting review.');
            $document = $memo->document;
            abort_unless($document && $document->kind === 'template', 422, 'Only template memos can be revised.');
            $template = $document->template_data ?? [];
            $template['body'] = $data['body'];
            $template['subject'] = $data['subject'];
            $user = $request->user()->loadMissing('unit.department');
            $template['from_name'] = $user->name;
            $template['from_staff_no'] = $user->staff_no ?? '';
            $template['department_id'] = $user->unit?->department?->id;
            $template['department_name'] = $user->unit?->department?->name ?? $user->unit?->name ?? '';
            $template['signature'] = ['name' => $user->name, 'title' => $user->title ?? '', 'unit' => $user->unit?->name ?? ''];
            $template['signature_name'] = $user->name;
            $template['signature_title'] = $user->title ?? '';
            $template['signature_unit'] = $user->unit?->name ?? '';
            $template['signature_unit_id'] = $user->unit_id;
            unset($template['reference_number']);
            $draft = $initiate->handleTemplate($request->user(), [
                'subject' => $data['subject'],
                'routing_type' => $memo->routing_type,
                'priority' => $memo->priority,
                'page_count' => $data['page_count'],
                'page_dims' => $data['page_dims'],
            ], $template);
            $row->update(['status' => 'accepted', 'revised_memo_id' => $draft->id]);
            AuditLog::record($memo, $request->user(), 'memo.contribution_accepted', ['contribution_id' => $row->id, 'draft_id' => $draft->id]);
            return $draft;
        });

        return response()->json(['id' => $draft->id], 201);
    }
}
