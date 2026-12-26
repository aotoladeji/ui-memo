<?php

namespace App\Services;

use App\Models\{Department, Faculty, Unit, User};
use Illuminate\Support\Facades\DB;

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
        // Organization logins identify themselves by email only; they carry no
        // staff number because they are not staff and never appear on a memo.
        $email = trim((string) ($data['email'] ?? '')) ?: $suggested['email'];
        $this->assertLoginAvailable($email);

        return DB::transaction(function () use ($data, $type, $scopeId, $org, $email) {
            $account = User::forceCreate([
                'staff_no' => null,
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

        $email = array_key_exists('email', $data)
            ? trim((string) $data['email'])
            : $account->email;
        $this->assertLoginAvailable($email, $account->id);

        $payload = [];
        foreach (['name', 'is_active'] as $field) {
            if (array_key_exists($field, $data)) $payload[$field] = $data[$field];
        }
        $payload['staff_no'] = null;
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

    /** @return array{email:string,name:string} */
    public function suggestedLogin(string $type, object $org): array
    {
        return [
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

    private function assertLoginAvailable(string $email, ?int $exceptUserId = null): void
    {
        abort_if($email === '' || strlen($email) > 190, 422, 'The email is required and may not exceed 190 characters.');
        abort_unless(filter_var($email, FILTER_VALIDATE_EMAIL), 422, 'Enter a valid email address.');

        $emailTaken = User::withTrashed()
            ->whereRaw('LOWER(email) = LOWER(?)', [$email])
            ->when($exceptUserId, fn ($q) => $q->where('id', '!=', $exceptUserId))
            ->exists();
        abort_if($emailTaken, 422, 'That email address is already in use.');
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
