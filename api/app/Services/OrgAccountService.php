<?php

namespace App\Services;

use App\Models\{Department, Faculty, Unit, User};
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Creates and maintains persistent login accounts for faculties, departments and units.
 *
 * The account is a normal users row with role "org_account". Its scope columns
 * point at the organization, which gives the account administrative rights over
 * that organization only. Memos/documents created while signed in with it stay
 * with the organization when the human unit head changes.
 */
class OrgAccountService
{
    public function __construct(private AdminScopeGuard $scope) {}

    public function create(User $actor, array $data): User
    {
        $type = $data['scope_type'];
        $scopeId = (int) $data['scope_id'];
        $org = $this->orgNode($type, $scopeId);
        $this->authorize($actor, $type, $scopeId, $org);

        abort_if(
            User::where('account_scope_type', $type)->where('account_scope_id', $scopeId)->where('is_active', true)->exists(),
            422,
            'This organization already has a login account.'
        );

        $suggested = $this->suggestedLogin($type, $org);
        $staffNo = trim((string) ($data['staff_no'] ?? '')) ?: $suggested['staff_no'];
        $email = trim((string) ($data['email'] ?? '')) ?: $suggested['email'];
        $this->assertLoginAvailable($staffNo, $email);

        return DB::transaction(function () use ($data, $type, $scopeId, $org, $staffNo, $email) {
            $account = User::forceCreate([
                'staff_no' => $staffNo,
                'name' => trim((string) ($data['name'] ?? '')) ?: $org->name,
                'email' => $email,
                'password' => $data['password'],
                'role' => 'org_account',
                'account_scope_type' => $type,
                'account_scope_id' => $scopeId,
                // Unit accounts also belong to their unit for memo signatures/routing.
                'unit_id' => $type === 'unit' ? $scopeId : null,
                'title' => $this->accountTitle($type),
                'is_active' => (bool) ($data['is_active'] ?? true),
                'must_change_password' => (bool) ($data['must_change_password'] ?? true),
            ]);

            $org->account_user_id = $account->id;
            $org->save();

            return $account;
        });
    }

    public function update(User $actor, User $account, array $data): User
    {
        abort_unless($account->isOrgAccount(), 422, 'This user is not an organization account.');
        $type = (string) $account->account_scope_type;
        $scopeId = (int) $account->account_scope_id;
        $org = $this->orgNode($type, $scopeId);
        $this->authorize($actor, $type, $scopeId, $org);

        $staffNo = array_key_exists('staff_no', $data)
            ? trim((string) $data['staff_no'])
            : $account->staff_no;
        $email = array_key_exists('email', $data)
            ? trim((string) $data['email'])
            : $account->email;
        $this->assertLoginAvailable($staffNo, $email, $account->id);

        $payload = [];
        foreach (['name', 'is_active'] as $field) {
            if (array_key_exists($field, $data)) $payload[$field] = $data[$field];
        }
        $payload['staff_no'] = $staffNo;
        $payload['email'] = $email;

        if (! empty($data['password'])) {
            $payload['password'] = $data['password'];
            $payload['must_change_password'] = true;
        }

        $account->forceFill($payload)->save();

        if (! empty($data['password']) || (array_key_exists('is_active', $data) && ! $data['is_active'])) {
            $account->tokens()->delete();
        }

        return $account->fresh();
    }

    public function deactivate(User $account): void
    {
        if (! $account->isOrgAccount()) return;
        $account->forceFill(['is_active' => false])->save();
        $account->tokens()->delete();
    }

    public function shape(User $account): array
    {
        return $account->only([
            'id', 'name', 'staff_no', 'email', 'role', 'title', 'unit_id', 'is_active',
            'account_scope_type', 'account_scope_id', 'must_change_password',
        ]);
    }

    /** @return array{staff_no:string,email:string,name:string} */
    public function suggestedLogin(string $type, object $org): array
    {
        $prefix = match ($type) {
            'faculty' => 'FAC',
            'department' => 'DEPT',
            default => 'UNIT',
        };

        return [
            'staff_no' => $this->uniqueStaffNo($prefix . '-' . $org->id),
            'email' => $this->uniqueEmail(strtolower($type) . '.' . $org->id . '@ui.edu.ng'),
            'name' => $org->name,
        ];
    }

    public function accountTitle(string $type): string
    {
        return ucfirst($type) . ' Account';
    }

    private function orgNode(string $type, int $id): Faculty|Department|Unit
    {
        return match ($type) {
            'faculty' => Faculty::findOrFail($id),
            'department' => Department::findOrFail($id),
            'unit' => Unit::findOrFail($id),
            default => abort(422, 'Unknown organization type.'),
        };
    }

    private function authorize(User $actor, string $type, int $id, Faculty|Department|Unit $org): void
    {
        if ($actor->isSuperAdmin()) return;

        abort_unless($actor->role === 'admin', 403, 'Only administrators may manage organization logins.');

        $allowed = match ($type) {
            'faculty' => $this->scope->canFaculty($actor, $id),
            'department' => $this->scope->canDepartment($actor, $id),
            'unit' => $this->scope->canUnit($actor, $org),
        };

        abort_unless($allowed, 403, 'This organization is outside your administrative scope.');
    }

    private function assertLoginAvailable(string $staffNo, string $email, ?int $exceptUserId = null): void
    {
        abort_if($staffNo === '' || strlen($staffNo) > 30, 422, 'The staff number is required and may not exceed 30 characters.');
        abort_if($email === '' || strlen($email) > 190, 422, 'The email is required and may not exceed 190 characters.');
        abort_unless(filter_var($email, FILTER_VALIDATE_EMAIL), 422, 'Enter a valid email address.');

        $staffTaken = User::withTrashed()
            ->whereRaw('LOWER(staff_no) = LOWER(?)', [$staffNo])
            ->when($exceptUserId, fn ($q) => $q->where('id', '!=', $exceptUserId))
            ->exists();
        abort_if($staffTaken, 422, 'That staff number is already in use.');

        $emailTaken = User::withTrashed()
            ->whereRaw('LOWER(email) = LOWER(?)', [$email])
            ->when($exceptUserId, fn ($q) => $q->where('id', '!=', $exceptUserId))
            ->exists();
        abort_if($emailTaken, 422, 'That email address is already in use.');
    }

    private function uniqueStaffNo(string $base): string
    {
        $base = Str::limit($base, 30, '');
        $candidate = $base;
        $i = 1;
        while (User::withTrashed()->whereRaw('LOWER(staff_no) = LOWER(?)', [$candidate])->exists()) {
            $i++;
            $suffix = '-' . $i;
            $candidate = Str::limit($base, 30 - strlen($suffix), '') . $suffix;
        }
        return $candidate;
    }

    private function uniqueEmail(string $email): string
    {
        [$local, $domain] = explode('@', $email, 2);
        $candidate = $email;
        $i = 1;
        while (User::withTrashed()->whereRaw('LOWER(email) = LOWER(?)', [$candidate])->exists()) {
            $i++;
            $candidate = $local . '.' . $i . '@' . $domain;
        }
        return $candidate;
    }
}
