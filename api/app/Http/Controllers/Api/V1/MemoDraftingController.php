<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\{MemoDraftingRequest, Unit, User};
use Illuminate\Http\Request;

class MemoDraftingController extends Controller
{
    public function index(Request $r)
    {
        $user = $r->user();
        $requests = MemoDraftingRequest::with(['principal:id,name,staff_no', 'drafter:id,name,staff_no', 'memo:id,ref_no,subject,status,created_by'])
            ->when(! $user->isSuperAdmin() && $user->canPrepareOnBehalf(), fn ($q) => $q->where('principal_id', $user->id))
            ->when(! $user->isSuperAdmin() && ! $user->canPrepareOnBehalf(), fn ($q) => $q->where('drafter_id', $user->id))
            ->orderByDesc('id')
            ->get();

        return $requests->map(fn (MemoDraftingRequest $request) => $this->payload($request))->values();
    }

    public function show(Request $r, MemoDraftingRequest $memoDraftingRequest)
    {
        $this->assertCanView($r->user(), $memoDraftingRequest);
        return $this->payload($memoDraftingRequest->load(['principal', 'drafter', 'memo']));
    }

    public function store(Request $r)
    {
        $principal = $r->user();
        abort_unless($principal->canPrepareOnBehalf(), 403, 'Only unit heads, principal officers and organization logins can assign on-behalf drafting.');

        $d = $r->validate([
            'drafter_id' => 'required|integer|exists:users,id',
            'title' => 'nullable|string|max:255',
            'instructions' => 'nullable|string|max:5000',
        ]);

        $drafter = User::findOrFail($d['drafter_id']);
        abort_unless($drafter->id !== $principal->id, 422, 'Choose another person or secretary.');
        abort_unless($drafter->is_active, 422, 'The assigned person must have an active account.');
        // Only a person drafts: organization logins are principals, never drafters.
        abort_unless(
            in_array($drafter->role, ['staff', 'unit_head', 'principal_officer'], true),
            422,
            'Assign a staff member, unit head or principal officer to draft.'
        );
        $this->assertDrafterWithinScope($principal, $drafter);

        $request = MemoDraftingRequest::create([
            'principal_id' => $principal->id,
            'drafter_id' => $drafter->id,
            'status' => 'assigned',
            'send_authorized' => false,
            'title' => $d['title'] ?? null,
            'instructions' => $d['instructions'] ?? null,
        ]);

        return response()->json($this->payload($request->load(['principal', 'drafter', 'memo'])), 201);
    }

    public function submit(Request $r, MemoDraftingRequest $memoDraftingRequest)
    {
        $user = $r->user();
        abort_unless($memoDraftingRequest->drafter_id === $user->id, 403, 'Only the assigned person can submit this draft.');
        abort_unless(
            in_array($memoDraftingRequest->status, ['assigned', 'rejected'], true),
            409,
            'This drafting assignment has already been submitted or reviewed.'
        );
        abort_unless($memoDraftingRequest->memo_id, 422, 'Prepare and save the memo or document first.');

        $memoDraftingRequest->update(['status' => 'submitted', 'send_authorized' => false]);
        return $this->payload($memoDraftingRequest->fresh()->load(['principal', 'drafter', 'memo']));
    }

    public function approve(Request $r, MemoDraftingRequest $memoDraftingRequest)
    {
        $user = $r->user();
        abort_unless(
            $memoDraftingRequest->principal_id === $user->id || $user->isSuperAdmin(),
            403,
            'Only the memo principal or a super administrator can approve this draft.'
        );
        abort_unless($user->canPrepareOnBehalf(), 403);

        $d = $r->validate(['send_authorized' => 'nullable|boolean']);
        abort_unless($memoDraftingRequest->memo_id, 422, 'The assigned person has not prepared the memo or document.');
        abort_unless(
            in_array($memoDraftingRequest->status, ['submitted', 'approved'], true),
            409,
            'The assigned person must submit the draft before approval.'
        );

        $memoDraftingRequest->update([
            'status' => 'approved',
            'send_authorized' => (bool) ($d['send_authorized'] ?? false),
        ]);

        return $this->payload($memoDraftingRequest->fresh()->load(['principal', 'drafter', 'memo']));
    }

    public function reject(Request $r, MemoDraftingRequest $memoDraftingRequest)
    {
        $user = $r->user();
        abort_unless(
            $memoDraftingRequest->principal_id === $user->id || $user->isSuperAdmin(),
            403,
            'Only the memo principal or a super administrator can review this draft.'
        );
        abort_unless($user->canPrepareOnBehalf(), 403);
        abort_unless(
            in_array($memoDraftingRequest->status, ['submitted', 'approved'], true),
            409,
            'Only a submitted or approved draft can be rejected.'
        );

        $memoDraftingRequest->update(['status' => 'rejected', 'send_authorized' => false]);
        return $this->payload($memoDraftingRequest->fresh()->load(['principal', 'drafter', 'memo']));
    }

    /**
     * Drafters must belong to the principal's own organization:
     * unit heads and unit logins assign within their unit, department logins
     * within their department's units, faculty logins within the faculty.
     */
    private function assertDrafterWithinScope(User $principal, User $drafter): void
    {
        if ($principal->isSuperAdmin() || $principal->role === 'principal_officer') {
            return;
        }

        $drafterUnitId = $drafter->unit_id
            ? (int) $drafter->unit_id
            : null;

        if ($principal->role === 'unit_head') {
            abort_unless($principal->unit_id, 422, 'A unit head must belong to a unit.');
            abort_unless(
                $drafterUnitId !== null && $drafterUnitId === (int) $principal->unit_id,
                403,
                'Unit heads can assign people in their own unit.'
            );
            return;
        }

        abort_unless($principal->isOrgAccount(), 403, 'This account cannot assign drafting.');
        $scopeId = (int) $principal->account_scope_id;
        $unit = $drafterUnitId ? Unit::with('department')->find($drafterUnitId) : null;

        match ($principal->account_scope_type) {
            'unit' => abort_unless(
                $unit && $drafterUnitId === $scopeId,
                403,
                'This unit login can assign people in its own unit.'
            ),
            'department' => abort_unless(
                $unit && (int) $unit->department_id === $scopeId,
                403,
                'This department login can assign people in its own department.'
            ),
            'faculty' => abort_unless(
                $unit && (int) $unit->department?->faculty_id === $scopeId,
                403,
                'This faculty login can assign people in its own faculty.'
            ),
            default => abort(422, 'Unknown organization scope.'),
        };
    }

    private function assertCanView(User $user, MemoDraftingRequest $request): void
    {
        abort_unless(
            $user->isSuperAdmin()
            || $request->principal_id === $user->id
            || $request->drafter_id === $user->id,
            403
        );
    }

    private function payload(MemoDraftingRequest $request): array
    {
        return [
            'id' => $request->id,
            'status' => $request->status,
            'send_authorized' => (bool) $request->send_authorized,
            'title' => $request->title,
            'instructions' => $request->instructions,
            'created_at' => $request->created_at,
            'principal' => $request->principal ? [
                'id' => $request->principal->id,
                'name' => $request->principal->name,
                'staff_no' => $request->principal->staff_no,
            ] : null,
            'drafter' => $request->drafter ? [
                'id' => $request->drafter->id,
                'name' => $request->drafter->name,
                'staff_no' => $request->drafter->staff_no,
            ] : null,
            'memo' => $request->memo ? [
                'id' => $request->memo->id,
                'ref_no' => $request->memo->ref_no,
                'subject' => $request->memo->subject,
                'status' => $request->memo->status,
                'created_by' => $request->memo->created_by,
            ] : null,
        ];
    }
}
