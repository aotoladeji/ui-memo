<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\{InitiateMemo, SendMemo};
use App\Http\Controllers\Controller;
use App\Models\{AuditLog, Memo, MemoAttachment, MemoContribution, MemoDocument, MemoDraftingRequest, MemoRecipient, MemoRoute, Minute, MinuteReply, Unit, User};
use App\Services\{ChainVisibility, MemoAudience, RoutingGuard};
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;

class MemoController extends Controller
{
    private const DEFAULT_PER_PAGE = 20;
    private const MAX_PER_PAGE = 100;

    public function index(Request $r)
    {
        $d = $r->validate([
            'box' => 'nullable|in:inbox,sent,drafts',
            'page' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|min:1',
            'period' => 'nullable|in:week,month,year',
            'date' => 'required_with:period|nullable|date_format:Y-m-d',
            'user_id' => 'nullable|integer|min:1',
            'unit_id' => 'nullable|integer|min:1|prohibits:user_id',
        ]);

        $user = $r->user();
        $box = $d['box'] ?? 'inbox';
        $perPage = min(self::MAX_PER_PAGE, max(1, (int) ($d['per_page'] ?? self::DEFAULT_PER_PAGE)));

        $q = Memo::visibleTo($user)
            ->with(['author.unit.department','document','distributionTargets'])
            ->latest('memos.id');

        match ($box) {
            'drafts' => $q->where('status', 'draft')->where('created_by', $user->id),
            'sent'   => $q->where('status', '!=', 'draft')->where(function ($query) use ($user) {
                $query->where('created_by', $user->id)
                    ->orWhereHas('routes', fn ($route) => $route->where('kind', 'forward')->where('from_user_id', $user->id));
            }),
            default  => $this->inboxQuery($q, $user),
        };

        if ($box !== 'drafts' && (isset($d['period']) || isset($d['user_id']) || isset($d['unit_id']))) {
            $start = isset($d['period']) ? Carbon::createFromFormat('!Y-m-d', $d['date']) : null;
            $end = null;
            if ($start) {
                match ($d['period']) {
                    'week' => $start->startOfWeek(),
                    'month' => $start->startOfMonth(),
                    'year' => $start->startOfYear(),
                };
                $end = match ($d['period']) {
                    'week' => $start->copy()->addWeek(),
                    'month' => $start->copy()->addMonth(),
                    'year' => $start->copy()->addYear(),
                };
            }

            if ($box === 'inbox') {
                $q->whereHas('recipients', function ($recipient) use ($user, $d, $start, $end) {
                    $recipient->where('user_id', $user->id)->whereIn('recipient_type', ['to', 'thru'])
                        ->whereNotNull('delivered_at');
                    if ($start) $recipient->where('delivered_at', '>=', $start)->where('delivered_at', '<', $end);
                    if (isset($d['user_id']) || isset($d['unit_id'])) {
                        $recipient->whereHas('route.sender', function ($sender) use ($d) {
                            if (isset($d['user_id'])) $sender->whereKey($d['user_id']);
                            if (isset($d['unit_id'])) $sender->where('unit_id', $d['unit_id']);
                        });
                    }
                });
            } else {
                $q->whereHas('routes', function ($route) use ($user, $d, $start, $end) {
                    $route->where('from_user_id', $user->id)->whereIn('kind', ['origin', 'forward']);
                    if ($start) {
                        $route->where(function ($dates) use ($start, $end) {
                            $dates->where(function ($origin) use ($start, $end) {
                                $origin->where('kind', 'origin')->where('memos.sent_at', '>=', $start)->where('memos.sent_at', '<', $end);
                            })->orWhere(function ($forward) use ($start, $end) {
                                $forward->where('kind', 'forward')->where('memo_routes.created_at', '>=', $start)->where('memo_routes.created_at', '<', $end);
                            });
                        });
                    }
                    if (isset($d['user_id']) || isset($d['unit_id'])) {
                        $route->whereHas('recipients', function ($recipient) use ($d) {
                            $recipient->whereIn('recipient_type', ['to', 'thru'])->whereNotNull('delivered_at');
                            if (isset($d['user_id'])) $recipient->where('user_id', $d['user_id']);
                            if (isset($d['unit_id'])) $recipient->whereHas('user', fn ($target) => $target->where('unit_id', $d['unit_id']));
                        });
                    }
                });
            }
        }

        $paginator = $q->paginate($perPage);
        $memos = $paginator->getCollection();
        $memoIds = $memos->pluck('id');
        $contributionStates = $box === 'drafts' || $memoIds->isEmpty()
            ? collect()
            : MemoContribution::whereIn('memo_id', $memoIds)
                ->where(fn ($query) => $query
                    ->where(fn ($editor) => $editor->where('editor_id', $user->id)->where('status', 'draft')
                        ->whereExists(fn ($recipient) => $recipient->selectRaw('1')->from('memo_recipients')
                            ->whereColumn('memo_recipients.route_id', 'memo_contributions.route_id')
                            ->where('memo_recipients.user_id', $user->id)->whereNotNull('memo_recipients.delivered_at')))
                    ->orWhere(fn ($grantor) => $grantor->where('grantor_id', $user->id)->where('status', 'submitted')))
                ->get(['memo_id', 'editor_id', 'status'])
                ->groupBy('memo_id');

        $unreadMemoIds = $memoIds->isEmpty()
            ? collect()
            : MemoRecipient::whereIn('memo_id', $memoIds)
                ->where('user_id', $user->id)
                ->whereIn('recipient_type', ['to', 'thru'])
                ->whereNotNull('delivered_at')
                ->whereRaw('memo_recipients.id = (SELECT MAX(latest.id) FROM memo_recipients AS latest WHERE latest.memo_id = memo_recipients.memo_id AND latest.user_id = memo_recipients.user_id AND latest.recipient_type IN (?, ?) AND latest.delivered_at IS NOT NULL)', ['to', 'thru'])
                ->whereNull('read_at')
                ->pluck('memo_id')
                ->flip();

        // Get THRU chain status for current user
        $thruPendingMemoIds = $memoIds->isEmpty()
            ? collect()
            : MemoRecipient::whereIn('memo_id', $memoIds)
                ->where('user_id', $user->id)
                ->where('recipient_type', 'thru')
                ->whereNotNull('delivered_at')
                ->whereNull('forwarded_at')
                ->pluck('memo_id')
                ->flip();

        $receivedAtByMemo = $memoIds->isEmpty()
            ? collect()
            : MemoRecipient::whereIn('memo_id', $memoIds)
                ->where('user_id', $user->id)
                ->whereNotNull('delivered_at')
                ->selectRaw('memo_id, MAX(delivered_at) as received_at')
                ->groupBy('memo_id')
                ->pluck('received_at', 'memo_id')
                ->map(fn ($receivedAt) => $receivedAt ? Carbon::parse($receivedAt)->toISOString() : null);

        $sentRoutes = $box !== 'sent' || $memoIds->isEmpty()
            ? collect()
            : MemoRoute::whereIn('memo_id', $memoIds)
                ->where('from_user_id', $user->id)
                ->whereIn('kind', ['origin', 'forward'])
                ->orderByDesc('id')
                ->get(['id', 'memo_id', 'kind', 'created_at'])
                ->unique('memo_id')
                ->keyBy('memo_id');
        $sentRecipients = $sentRoutes->isEmpty()
            ? collect()
            : MemoRecipient::whereIn('route_id', $sentRoutes->pluck('id'))
                ->whereIn('recipient_type', ['to', 'thru'])
                ->with('user:id,name')
                ->orderBy('id')
                ->get()
                ->groupBy('route_id');

        $sentThruMemos = $memos->filter(fn ($memo) => !empty($memo->thru_chain) && $sentRoutes->get($memo->id)?->kind === 'origin');
        $chainRecipients = $sentThruMemos->isEmpty()
            ? collect()
            : MemoRecipient::whereIn('memo_id', $sentThruMemos->pluck('id'))
                ->where('recipient_type', 'thru')
                ->with('user:id,name')
                ->orderBy('recipient_order')
                ->get()
                ->groupBy('memo_id');
        $lastThruRecipients = $sentThruMemos->map(function ($memo) use ($chainRecipients) {
            return $chainRecipients->get($memo->id, collect())
                ->first(fn ($recipient) => $recipient->recipient_order === count($memo->thru_chain) - 1 && $recipient->forwarded_at);
        })->filter();
        $finalRoutes = $lastThruRecipients->isEmpty()
            ? collect()
            : MemoRoute::whereIn('parent_route_id', $lastThruRecipients->pluck('route_id'))
                ->where('kind', 'forward')
                ->orderBy('id')
                ->get()
                ->filter(fn ($route) => $lastThruRecipients->contains(fn ($recipient) =>
                    $recipient->memo_id === $route->memo_id
                    && $recipient->route_id === $route->parent_route_id
                    && $recipient->user_id === $route->from_user_id))
                ->unique('memo_id')
                ->keyBy('memo_id');
        $finalRecipients = $finalRoutes->isEmpty()
            ? collect()
            : MemoRecipient::whereIn('route_id', $finalRoutes->pluck('id'))
                ->where('recipient_type', 'to')
                ->with('user:id,name')
                ->orderBy('id')
                ->get()
                ->groupBy('route_id');

        $ccRows = $memoIds->isEmpty()
            ? collect()
            : MemoRecipient::whereIn('memo_id', $memoIds)
                ->where('recipient_type', 'cc')
                ->with('user:id,name,staff_no')
                ->orderBy('id')
                ->get()
                ->groupBy('memo_id');
        $audience = app(MemoAudience::class);

        $data = $memos->map(function ($m) use ($user, $box, $unreadMemoIds, $thruPendingMemoIds, $receivedAtByMemo, $sentRoutes, $sentRecipients, $chainRecipients, $finalRoutes, $finalRecipients, $contributionStates, $ccRows, $audience) {
            $author = $m->author;
            $dept = $author?->unit?->department?->name ?? $author?->unit?->name ?? '';
            $unread = isset($unreadMemoIds[$m->id]);
            $awaitingThruForward = isset($thruPendingMemoIds[$m->id]);

            $doc = $m->document;
            $tpl = $doc?->kind === 'template' ? ($doc->template_data ?? null) : null;
            $sentRoute = $sentRoutes->get($m->id);
            $reportRecipients = $sentRoute ? $sentRecipients->get($sentRoute->id, collect()) : collect();
            if ($sentRoute?->kind === 'origin' && !empty($m->thru_chain)) {
                $finalRoute = $finalRoutes->get($m->id);
                $toRecipients = $finalRoute
                    ? $finalRecipients->get($finalRoute->id, collect())
                    : $reportRecipients->where('recipient_type', 'to');
                $reportRecipients = $chainRecipients->get($m->id, collect())->concat($toRecipients);
            }
            return [
                'id' => $m->id,
                'ref_no' => $m->ref_no,
                'subject' => $m->subject,
                'priority' => $m->priority,
                'status' => $m->status,
                'sent_at' => $sentRoute?->kind === 'forward' ? $sentRoute->created_at : $m->sent_at,
                'delivery_report' => $box === 'sent' && $sentRoute
                    ? $reportRecipients->map(fn ($recipient) => [
                        'user_id' => $recipient->user_id,
                        'name' => $recipient->user?->name,
                        'delivered_at' => $recipient->delivered_at,
                        'read_at' => $recipient->read_at,
                    ])->values()
                    : null,
                'received_at' => $receivedAtByMemo[$m->id] ?? null,
                'unread' => $unread,
                'awaiting_thru_forward' => $awaitingThruForward,
                'contribution_status' => $contributionStates->get($m->id)?->contains('status', 'submitted') ? 'review' : ($contributionStates->has($m->id) ? 'edit' : null),
                'template_preset' => $tpl['template_preset'] ?? null,
                'preview' => $tpl ? [
                    'department_id' => $tpl['department_id'] ?? null,
                    'department_name' => $tpl['department_name'] ?? '',
                    'office_line' => $tpl['office_line'] ?? '',
                    'from_name' => $tpl['from_name'] ?? '',
                    'from_staff_no' => $tpl['from_staff_no'] ?? '',
                    'to' => $tpl['to'] ?? '',
                    'thru' => $tpl['thru'] ?? [],
                    'cc' => $tpl['cc'] ?? [],
                    'distribution' => $audience->distribution($m, $user, $m->distributionTargets),
                    'cc_recipients' => $audience->ccRecipients($m, $ccRows->get($m->id, collect())),
                    'date' => $tpl['date'] ?? '',
                    'body' => $tpl['body'] ?? '',
                    'signature' => $tpl['signature'] ?? ['name' => $author?->name ?? '', 'title' => '', 'unit' => ''],
                    'reference_number' => $tpl['reference_number'] ?? null,
                    'template_config' => $tpl['template_config'] ?? null,
                ] : null,
                'author' => [
                    'id' => $author?->id,
                    'name' => $author?->name ?? '',
                    'department' => $dept,
                ],
            ];
        })->values();

        return response()->json([
            'data' => $data,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'timezone' => config('app.timezone'),
                'from' => $paginator->firstItem(),
                'to' => $paginator->lastItem(),
            ],
            'links' => [
                'first' => $paginator->url(1),
                'last' => $paginator->url($paginator->lastPage()),
                'prev' => $paginator->previousPageUrl(),
                'next' => $paginator->nextPageUrl(),
            ],
        ]);
    }

    private function inboxQuery($query, User $user)
    {
        return $query->where('status', '!=', 'draft')
            ->whereHas('recipients', fn ($recipient) => $recipient
                ->where('user_id', $user->id)
                ->whereIn('recipient_type', ['to', 'thru'])
                ->whereNotNull('delivered_at'));
    }

    public function unreadCount(Request $r)
    {
        $user = $r->user();
        $count = $this->inboxQuery(Memo::query(), $user)
            ->whereHas('recipients', fn ($recipient) => $recipient
                ->where('user_id', $user->id)
                ->whereIn('recipient_type', ['to', 'thru'])
                ->whereNotNull('delivered_at')
                ->whereNull('read_at')
                ->whereRaw('memo_recipients.id = (SELECT MAX(latest.id) FROM memo_recipients AS latest WHERE latest.memo_id = memo_recipients.memo_id AND latest.user_id = memo_recipients.user_id AND latest.recipient_type IN (?, ?) AND latest.delivered_at IS NOT NULL)', ['to', 'thru']))
            ->count();

        return response()->json(['count' => $count]);
    }

    public function store(Request $r, InitiateMemo $initiate, RoutingGuard $guard)
    {
        $user = $r->user();
        $credentialUser = $user;
        $draftingRequest = null;

        if ($r->input('drafting_request_id')) {
            $draftingRequestId = (int) $r->input('drafting_request_id');
            $draftingRequest = MemoDraftingRequest::with('principal')->findOrFail($draftingRequestId);
            abort_unless($draftingRequest->drafter_id === $user->id, 403, 'Only the assigned person can draft this memo.');
            abort_unless($draftingRequest->status === 'assigned' && ! $draftingRequest->memo_id, 409, 'This drafting assignment is no longer available.');
            abort_unless($draftingRequest->principal?->canPrepareOnBehalf(), 403, 'The memo principal is not permitted to use on-behalf drafting.');
            $credentialUser = $draftingRequest->principal;
        }

        if ($r->input('kind') === 'template') {
            $d = $r->validate([
                'subject' => 'required|string|max:255',
                'routing_type' => 'nullable|in:internal_unit,peer,global',
                'priority' => 'nullable|in:normal,urgent',
                'page_count' => 'nullable|integer|min:1|max:500',
                'page_dims' => 'nullable|array',
                'template' => 'required|array',
                'template.to' => 'required|string|filled',
                'template.date' => ['required', 'date_format:Y-m-d'],
                'template.signature_unit_id' => 'nullable|integer|exists:units,id',
                'drafting_request_id' => 'nullable|integer',
            ]);
            $signatureUnitId = $d['template']['signature_unit_id'] ?? $credentialUser->unit_id;
            if ($draftingRequest && $credentialUser->unit_id) {
                $signatureUnitId = $credentialUser->unit_id;
            } elseif ($draftingRequest && ! $signatureUnitId) {
                $signatureUnitId = $user->unit_id;
            }
            abort_unless($signatureUnitId, 422, 'Select a unit for the memo signature.');

            $routing = $d['routing_type'] ?? 'peer';
            if ($routing === 'global') {
                $guard->assertCanSend($credentialUser, 'global');
            }

            $unit = Unit::with('department')->findOrFail($signatureUnitId);
            $dept = $unit?->department;

            $template = $r->input('template', []);
            $template['to'] = $template['to'];
            $template['date'] = $template['date'];
            $template['subject'] = $d['subject'];
            $template['thru'] = isset($template['thru']) && is_array($template['thru']) ? array_values($template['thru']) : [];
            $template['cc'] = isset($template['cc']) && is_array($template['cc']) ? array_values($template['cc']) : [];
            $template['office_line'] = $template['office_line'] ?? '';
            $template['body'] = $template['body'] ?? '';

            // The principal, not the secretary or assigned drafter, supplies every fixed identity field.
            $fromType = ($template['from_type'] ?? 'name') === 'designation' ? 'designation' : 'name';
            $template['from_type'] = $fromType;
            $template['from_name'] = $fromType === 'designation' ? $this->principalDesignation($credentialUser) : $credentialUser->name;
            $template['from_staff_no'] = $fromType === 'name' ? ($credentialUser->staff_no ?? '') : '';
            $template['department_name'] = $dept?->name ?? $unit?->name ?? '';
            if ($dept?->id) {
                $template['department_id'] = $dept->id;
            }
            $template['signature'] = [
                'name' => $credentialUser->name,
                'title' => $credentialUser->title ?? '',
                'unit' => $unit?->name ?? '',
            ];
            $template['signature_name'] = $credentialUser->name;
            $template['signature_title'] = $credentialUser->title ?? '';
            $template['signature_unit'] = $unit?->name ?? '';
            $template['signature_unit_id'] = $unit?->id ?? $credentialUser->unit_id;
            $template['template_preset'] = $template['template_preset'] ?? null;
            $template['template_config'] = $template['template_config'] ?? null;

            $d['routing_type'] = $routing;
            $memo = $initiate->handleTemplate($credentialUser, $d, $template);
            $this->recordDrafterAndRequest($memo, $user, $draftingRequest);
            return response()->json(['id' => $memo->id, 'ref_no' => $memo->ref_no], 201);
        }

        $d = $r->validate([
            'subject' => 'required|string|max:255',
            'routing_type' => 'required|in:internal_unit,peer,global',
            'priority' => 'nullable|in:normal,urgent',
            'file' => 'required|file|mimetypes:application/pdf,image/png,image/jpeg|mimes:pdf,png,jpg,jpeg|max:20480',
            'page_count' => 'nullable|integer|min:1|max:500',
            'page_dims' => 'nullable|array',
            'page_dims.*.w' => 'required_with:page_dims|numeric|min:1',
            'page_dims.*.h' => 'required_with:page_dims|numeric|min:1',
            'drafting_request_id' => 'nullable|integer',
        ], [
            'file.mimes' => 'Only PDF, PNG, and JPEG files are supported. Word documents (.doc, .docx) are not supported and must be exported to PDF first.',
            'file.mimetypes' => 'Only PDF, PNG, and JPEG files are supported. Word documents (.doc, .docx) are not supported and must be exported to PDF first.',
        ]);

        if ($d['routing_type'] === 'global') {
            $guard->assertCanSend($credentialUser, 'global');
        }

        $memo = $initiate->handle($credentialUser, $d, $r->file('file'));
        $this->recordDrafterAndRequest($memo, $user, $draftingRequest);
        return response()->json(['id' => $memo->id, 'ref_no' => $memo->ref_no], 201);
    }

    private function principalDesignation(User $user): string
    {
        $positions = [
            'HOD' => 'Head of Department',
            'Dean' => 'Dean',
            'VC' => 'Vice-Chancellor',
            'DVC' => 'Deputy Vice-Chancellor',
            'Registrar' => 'Registrar',
            'Bursar' => 'Bursar',
            'Director' => 'Director',
        ];
        $designation = $user->position
            ? ($positions[$user->position] ?? $user->position)
            : ($user->designation ?? '');
        return $designation ?: $user->name;
    }

    private function recordDrafterAndRequest(Memo $memo, User $actualDrafter, ?MemoDraftingRequest $request): void
    {
        $memo->drafted_by_id = $actualDrafter->id;
        $memo->save();

        if ($actualDrafter->id !== $memo->created_by) {
            $origin = MemoRoute::where(['memo_id' => $memo->id, 'kind' => 'origin'])->firstOrFail();
            MemoRecipient::create([
                'memo_id' => $memo->id,
                'route_id' => $origin->id,
                'user_id' => $actualDrafter->id,
                'recipient_type' => 'author',
                'delivered_at' => now(),
            ]);
        }

        if ($request) {
            $request->update(['memo_id' => $memo->id]);
        }
    }

    public function updateTemplate(Request $r, Memo $memo)
    {
        $user = $r->user();
        $isPrincipal = $memo->created_by === $user->id;
        $isAssignedDrafter = $memo->drafted_by_id === $user->id;
        abort_if($memo->status !== 'draft' || (! $isPrincipal && ! $isAssignedDrafter), 403, 'Forbidden');

        $d = $r->validate([
            'subject' => 'sometimes|required|string|max:255',
            'page_count' => 'nullable|integer|min:1|max:500',
            'page_dims' => 'nullable|array',
            'template' => 'nullable|array',
        ]);

        if (isset($d['subject'])) {
            $memo->update(['subject' => $d['subject']]);
        }

        $doc = $memo->document;
        if ($doc && $doc->kind === 'template') {
            $existingTemplate = $doc->template_data ?? [];
            $newTemplate = $r->input('template', []);

            // Re-apply immutable credentials from the memo principal; an assigned drafter cannot replace them.
            $credentialUser = User::findOrFail($memo->created_by)->loadMissing('unit.department');
            $unit = $credentialUser->unit;
            $dept = $unit?->department;

            $merged = array_merge($existingTemplate, $newTemplate);
            if (! $unit && ! empty($merged['signature_unit_id'])) {
                $unit = Unit::with('department')->find($merged['signature_unit_id']);
                $dept = $unit?->department;
            }
            if (isset($d['subject'])) {
                $merged['subject'] = $d['subject'];
            }
            $fromType = ($merged['from_type'] ?? 'name') === 'designation' ? 'designation' : 'name';
            $merged['from_type'] = $fromType;
            $merged['from_name'] = $fromType === 'designation' ? $this->principalDesignation($credentialUser) : $credentialUser->name;
            $merged['from_staff_no'] = $fromType === 'name' ? ($credentialUser->staff_no ?? '') : '';
            $merged['department_name'] = $dept?->name ?? $unit?->name ?? '';
            if ($dept?->id) {
                $merged['department_id'] = $dept->id;
            }
            $merged['signature'] = [
                'name' => $credentialUser->name,
                'title' => $credentialUser->title ?? '',
                'unit' => $unit?->name ?? '',
            ];
            $merged['signature_name'] = $credentialUser->name;
            $merged['signature_title'] = $credentialUser->title ?? '';
            $merged['signature_unit'] = $unit?->name ?? '';
            $merged['signature_unit_id'] = $unit?->id ?? $merged['signature_unit_id'] ?? $credentialUser->unit_id;
            if (isset($newTemplate['thru']) && is_array($newTemplate['thru'])) {
                $merged['thru'] = array_values($newTemplate['thru']);
            }
            if (isset($newTemplate['cc']) && is_array($newTemplate['cc'])) {
                $merged['cc'] = array_values($newTemplate['cc']);
            }

            $docUpdates = ['template_data' => $merged];
            if (isset($d['page_count'])) {
                $docUpdates['page_count'] = $d['page_count'];
            }
            if (array_key_exists('page_dims', $d)) {
                $docUpdates['page_dims'] = $d['page_dims'];
            }
            $doc->update($docUpdates);
        }

        return response()->json(['status' => 'updated']);
    }

    public function send(Request $r, Memo $memo, SendMemo $send)
    {
        $d = $r->validate([
            'recipient_ids' => 'array',
            'recipient_ids.*' => 'integer|exists:users,id',
            'thru_user_ids' => 'array',
            'thru_user_ids.*' => 'integer|exists:users,id',
            'editor_ids' => 'array',
            'editor_ids.*' => 'integer|exists:users,id',
            'recipient_unit_ids' => 'array',
            'recipient_unit_ids.*' => 'integer',
            'cc_user_ids' => 'array',
            'cc_user_ids.*' => 'integer|exists:users,id',
            'distribution' => 'array|max:100',
            'distribution.*.target_type' => 'required|in:faculty,unit,user',
            'distribution.*.target_id' => 'required|integer|min:1',
            'distribution.*.hidden' => 'boolean',
        ]);
        $send->handle(
            $r->user(),
            $memo,
            $d['recipient_ids'] ?? [],
            $d['thru_user_ids'] ?? [],
            $d['editor_ids'] ?? [],
            $d['recipient_unit_ids'] ?? [],
            $d['cc_user_ids'] ?? [],
            $d['distribution'] ?? [],
        );
        return ['status' => 'sent'];
    }

    /** Memo + FILTERED annotations/notes/replies/minutes/minuteReplies for this viewer. Masked items are never serialised. */
    public function show(Request $r, Memo $memo, ChainVisibility $vis, MemoAudience $audience)
    {
        $d = $r->validate([
            'route_id' => 'nullable|integer|min:1',
            'view' => 'nullable|in:inbox,sent',
        ]);
        $sentView = ($d['view'] ?? 'inbox') === 'sent';
        $viewer = $r->user();
        try {
            $v = $vis->view(
                $memo,
                $viewer,
                isset($d['route_id']) ? (int) $d['route_id'] : null,
                $sentView,
            );   // 404 if not a recipient
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            // SuperAdmins may audit a memo they did not receive, including hidden distribution.
            abort_unless($viewer->isSuperAdmin(), 404);
            $origin = MemoRoute::where('memo_id', $memo->id)->where('kind', 'origin')->orderBy('id')->firstOrFail();
            $v = ['route' => $origin] + $vis->viewAt($memo, $origin->path, $viewer->id);
        }
        MemoRecipient::where(['memo_id' => $memo->id, 'user_id' => $viewer->id, 'route_id' => $v['route']->id])
            ->whereNull('read_at')->update(['read_at' => now()]);
        AuditLog::record($memo, $viewer, 'memo.viewed', ['route_id' => $v['route']->id, 'view' => $sentView ? 'sent' : 'inbox']);

        $doc = $memo->document;
        $isTemplate = $doc && $doc->kind === 'template';

        $authorIds = collect($v['notes'])->pluck('author_id')
            ->merge(collect($v['notes'])->pluck('assigned_to'))
            ->merge(collect($v['replies'])->pluck('author_id'))
            ->merge(collect($v['annotations'])->pluck('author_id'))
            ->merge(collect($v['minutes'])->pluck('author_id'))
            ->merge(collect($v['minute_replies'])->pluck('author_id'))
            ->unique()
            ->filter();

        $names = User::whereIn('id', $authorIds)
            ->get(['id', 'name', 'is_executive'])
            ->keyBy('id');

        $viewer = $r->user();
        $isPrincipal = $memo->created_by === $viewer->id;
        $isAssignedDrafter = $memo->drafted_by_id === $viewer->id;
        $draftingRequest = $memo->draftingRequest()->first();
        $canSend = $isPrincipal || (
            $isAssignedDrafter
            && $draftingRequest?->drafter_id === $viewer->id
            && $draftingRequest?->status === 'approved'
            && $draftingRequest->send_authorized
        );

        return [
            'memo' => array_merge(
                $memo->only('id', 'ref_no', 'subject', 'priority', 'status', 'routing_type', 'created_by', 'thru_chain', 'current_thru_index', 'thru_completed_at'),
                [
                    'drafted_by_id' => $memo->drafted_by_id,
                    'can_edit' => $isPrincipal || $isAssignedDrafter,
                    'can_send' => $memo->status === 'draft' && $canSend,
                    'on_behalf' => $memo->drafted_by_id && $memo->drafted_by_id !== $memo->created_by,
                ],
            ),
            'route' => ['id' => $v['route']->id, 'kind' => $v['route']->kind, 'depth' => $v['route']->depth],
            'document' => [
                'url' => $isTemplate ? null : "/api/v1/memos/{$memo->id}/file",
                'mime' => $doc?->mime ?? ($isTemplate ? 'application/json' : 'application/pdf'),
                'page_count' => (int) ($doc?->page_count ?? 1),
                'page_dims' => $doc?->page_dims,
                'kind' => $isTemplate ? 'template' : 'file',
                'template' => $isTemplate ? ($doc->template_data ?? null) : null,
            ],
            'distribution' => $isTemplate ? $audience->distribution($memo, $viewer) : [],
            'cc_recipients' => $isTemplate ? $audience->ccRecipients($memo) : [],
            'annotations' => $v['annotations'],
            'notes' => $v['notes'],
            'replies' => $v['replies'],
            'minutes' => $v['minutes'],
            'minuteReplies' => $v['minute_replies'],
            'authors' => (object) $names->toArray(),
            'attachments' => $memo->attachments()->orderBy('id')->get()
                ->map(fn (MemoAttachment $attachment) => $this->attachmentPayload($attachment))->values(),
        ];
    }

    /** Attach a supporting document to a draft. The memo itself remains immutable once sent. */
    public function storeAttachment(Request $r, Memo $memo)
    {
        $user = $r->user();
        abort_unless(
            $memo->created_by === $user->id || $memo->drafted_by_id === $user->id,
            403,
            'Only the memo principal or assigned drafter can attach documents.'
        );
        abort_unless($memo->status === 'draft', 409, 'Attachments can only be added while the memo is a draft.');

        $r->validate([
            'document' => [
                'required',
                'file',
                'max:20480',
                'mimes:pdf,png,jpg,jpeg,doc,docx,xls,xlsx,ppt,pptx,txt,csv',
            ],
        ], [
            'document.mimes' => 'Attach PDF, Word, Excel, PowerPoint, image, text or CSV documents.',
        ]);

        $file = $r->file('document');
        $disk = config('filesystems.memo_disk', 'local');
        $path = $file->store('memo-attachments/' . now()->format('Y/m'), $disk);
        if (! $path) {
            abort(500, 'Failed to store attachment.');
        }

        $realPath = $file->getRealPath();
        $sha256 = $realPath && is_file($realPath) ? hash_file('sha256', $realPath) : null;
        $originalName = basename(str_replace('\\', '/', $file->getClientOriginalName())) ?: 'document';
        $size = (int) ($file->getSize() ?: 0);
        $mime = $file->getMimeType() ?: $file->getClientMimeType();

        try {
            $attachment = MemoAttachment::create([
                'memo_id' => $memo->id,
                'storage_path' => $path,
                'original_name' => mb_substr($originalName, 0, 255),
                'mime' => $mime,
                'size' => $size,
                'sha256' => $sha256,
                'uploaded_by' => $user->id,
            ]);
        } catch (\Throwable $e) {
            Storage::disk($disk)->delete($path);
            throw $e;
        }

        AuditLog::record($memo, $user, 'memo.attachment_added', ['attachment_id' => $attachment->id]);

        return response()->json($this->attachmentPayload($attachment), 201);
    }

    /** Download a memo attachment after checking that the viewer can see this memo. */
    public function downloadAttachment(Request $r, Memo $memo, MemoAttachment $attachment, ChainVisibility $vis)
    {
        abort_unless($attachment->memo_id === $memo->id, 404);
        $d = $r->validate(['route_id' => 'nullable|integer|min:1']);
        $vis->viewerRoute($memo, $r->user(), isset($d['route_id']) ? (int) $d['route_id'] : null);

        $disk = config('filesystems.memo_disk', 'local');
        abort_unless(Storage::disk($disk)->exists($attachment->storage_path), 404);

        return Storage::disk($disk)->download(
            $attachment->storage_path,
            $attachment->original_name,
            ['Content-Type' => $attachment->mime ?: 'application/octet-stream'],
        );
    }

    private function attachmentPayload(MemoAttachment $attachment): array
    {
        return [
            'id' => $attachment->id,
            'name' => $attachment->original_name,
            'mime' => $attachment->mime,
            'size' => (int) $attachment->size,
            'url' => "/api/v1/memos/{$attachment->memo_id}/attachments/{$attachment->id}/file",
        ];
    }

    /** Streams the original, only after the recipient check. Swap for an S3 temporaryUrl in production. */
    public function file(Request $r, Memo $memo, ChainVisibility $vis)
    {
        $d = $r->validate(['route_id' => 'nullable|integer|min:1']);
        $vis->viewerRoute($memo, $r->user(), isset($d['route_id']) ? (int) $d['route_id'] : null);
        $doc = $memo->document;
        if (! $doc || $doc->kind === 'template') {
            abort(404, 'No file exists for template memo.');
        }
        $disk = Storage::disk(config('filesystems.memo_disk', 'local'));
        // A row without its stored file is a 404, never an unhandled 500.
        abort_unless($disk->exists($doc->storage_path), 404, 'The memo file is no longer in storage.');
        return $disk->response($doc->storage_path, null, ['Content-Type' => $doc->mime]);
    }
}
