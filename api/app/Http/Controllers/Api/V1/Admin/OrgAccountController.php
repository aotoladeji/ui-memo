<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\OrgAccountService;
use Illuminate\Http\Request;

/**
 * Persistent faculty/department/unit login accounts.
 * Only SuperAdmin and scoped Admins may create or maintain them.
 */
class OrgAccountController extends Controller
{
    public function __construct(private OrgAccountService $accounts) {}

    public function store(Request $r)
    {
        $d = $r->validate([
            'scope_type' => 'required|in:faculty,department,unit',
            'scope_id' => 'required|integer|min:1',
            'name' => 'nullable|string|max:160',
            'staff_no' => 'nullable|string|max:30',
            'email' => 'nullable|email|max:190',
            'password' => 'required|string|min:10',
            'is_active' => 'boolean',
        ]);

        $account = $this->accounts->create($r->user(), $d);

        return response()->json([
            'account' => $this->accounts->shape($account),
            'message' => 'Organization login created.',
        ], 201);
    }

    public function update(Request $r, User $user)
    {
        $d = $r->validate([
            'name' => 'sometimes|string|max:160',
            'staff_no' => 'sometimes|string|max:30',
            'email' => 'sometimes|email|max:190',
            'password' => 'sometimes|nullable|string|min:10',
            'is_active' => 'sometimes|boolean',
        ]);

        $account = $this->accounts->update($r->user(), $user, $d);

        return response()->json([
            'account' => $this->accounts->shape($account),
            'message' => empty($d['password']) ? 'Organization login updated.' : 'Organization login updated. The account must change its password at next sign-in.',
        ]);
    }

    public function destroy(Request $r, User $user)
    {
        abort_unless($user->isOrgAccount(), 422, 'This user is not an organization account.');
        $this->accounts->update($r->user(), $user, ['is_active' => false]);

        return response()->noContent();
    }
}
