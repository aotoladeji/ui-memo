<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    public function login(Request $r)
    {
        $d = $r->validate([
            'email' => 'required|string', // Accept either email or staff number
            'password' => 'required|string'
        ]);
        
        // Try to find user by email or staff_no
        $identifier = $d['email'];
        $u = User::where(function($query) use ($identifier) {
            $query->whereRaw('LOWER(email) = LOWER(?)', [$identifier])
                  ->orWhereRaw('LOWER(staff_no) = LOWER(?)', [$identifier]);
        })
        ->where('is_active', 1)
        ->first();
        
        abort_unless($u && Hash::check($d['password'], $u->password), 422, 'Email/Staff Number or password is incorrect.');
        return ['token' => $u->createToken('spa')->plainTextToken, 'user' => $this->shape($u), 'must_change_password' => (bool)$u->must_change_password];
    }

    public function me(Request $r) { return $this->shape($r->user()); }

    public function logout(Request $r) { $r->user()->currentAccessToken()->delete(); return response()->noContent(); }

    public function changePassword(Request $r)
    {
        $d = $r->validate([
            'current_password' => 'required|string',
            'new_password' => [
                'required',
                'string',
                'min:10',
                'confirmed',
                'regex:/[A-Z]/',      // at least one uppercase
                'regex:/[a-z]/',      // at least one lowercase
                'regex:/[0-9]/',      // at least one number
                'regex:/[^A-Za-z0-9]/', // at least one special character
            ],
        ]);

        $user = $r->user();
        abort_unless(Hash::check($d['current_password'], $user->password), 422, 'Current password is incorrect.');
        
        $user->password = $d['new_password'];
        $user->must_change_password = false;
        $user->save();

        return ['message' => 'Password changed successfully', 'user' => $this->shape($user)];
    }

    public function forgotPassword(Request $r)
    {
        $data = $r->validate(['email' => 'required|email']);
        abort_if(config('mail.default') === 'log', 503, 'Password recovery email is not configured.');
        $status = Password::sendResetLink(['email' => $data['email'], 'is_active' => true]);
        if (!in_array($status, [Password::RESET_LINK_SENT, Password::INVALID_USER, Password::RESET_THROTTLED], true)) {
            abort(500, 'Unable to send a password reset email.');
        }

        return ['message' => 'If an active account exists for that email, a reset link has been sent.'];
    }

    public function resetPassword(Request $r)
    {
        $data = $r->validate([
            'email' => 'required|email',
            'token' => 'required|string',
            'password' => ['required', 'string', 'min:10', 'confirmed', 'regex:/[A-Z]/', 'regex:/[a-z]/', 'regex:/[0-9]/', 'regex:/[^A-Za-z0-9]/'],
        ]);
        $status = Password::reset(
            [...$data, 'is_active' => true],
            function (User $user, string $password) {
                $user->password = $password;
                $user->must_change_password = false;
                $user->setRememberToken(Str::random(60));
                $user->save();
                $user->tokens()->delete();
            }
        );

        if ($status !== Password::PASSWORD_RESET) {
            return response()->json(['message' => 'The reset link is invalid or expired.'], 422);
        }

        return ['message' => 'Password reset successfully. You can now sign in.'];
    }

    private function shape(User $u): array
    {
        $u->loadMissing('unit.department.faculty');
        $unit = $u->unit;
        $dept = $unit?->department;
        $faculty = $dept?->faculty;
        $headedUnit = $u->role === 'unit_head' ? $u->headedUnit() : null;

        return [
            'id' => $u->id,
            'name' => $u->name,
            'email' => $u->email,
            'role' => $u->role,
            'title' => $u->title,
            'position' => $u->position,
            'designation' => $u->designation,
            'display_title' => $this->displayTitle($u, $unit, $headedUnit),
            'is_org_account' => $u->isOrgAccount(),
            'account_scope_type' => $u->account_scope_type,
            'account_scope_id' => $u->account_scope_id,
            'unit_id' => $u->unit_id,
            'is_executive' => (bool)$u->is_executive,
            'can_send_global_broadcast' => (bool)$u->can_send_global_broadcast,
            'staff_no' => $u->staff_no,
            'unit_name' => $unit?->name,
            'department_id' => $dept?->id,
            'department_name' => $dept?->name,
            'faculty_name' => $faculty?->name,
            'head_unit_id' => $headedUnit?->id,
            'head_unit_name' => $headedUnit?->name,
            'must_change_password' => (bool) $u->must_change_password,
        ];
    }

    private function displayTitle(User $u, $unit, $headedUnit): string
    {
        if ($u->isOrgAccount()) {
            return match ($u->account_scope_type) {
                'faculty' => 'Faculty Account',
                'department' => 'Department Account',
                default => $unit?->name ? "Unit Account · {$unit->name}" : 'Unit Account',
            };
        }

        if ($u->role === 'unit_head') {
            return $headedUnit?->name ? "Unit Head · {$headedUnit->name}" : 'Unit Head';
        }

        return match ($u->role) {
            'super_admin' => 'Super Administrator',
            'admin' => 'Administrator',
            'principal_officer' => 'Principal Officer',
            default => $u->designation ?: ($u->position ?: ($u->title ?: 'Staff')),
        };
    }
}
