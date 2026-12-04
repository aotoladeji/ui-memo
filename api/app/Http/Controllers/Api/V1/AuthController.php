<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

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
            $query->where('email', $identifier)
                  ->orWhere('staff_no', $identifier);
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

    private function shape(User $u): array
    {
        $u->loadMissing('unit.department.faculty');
        $unit = $u->unit;
        $dept = $unit?->department;
        $faculty = $dept?->faculty;

        return [
            'id' => $u->id,
            'name' => $u->name,
            'email' => $u->email,
            'role' => $u->role,
            'title' => $u->title,
            'unit_id' => $u->unit_id,
            'is_executive' => (bool)$u->is_executive,
            'can_send_global_broadcast' => (bool)$u->can_send_global_broadcast,
            'staff_no' => $u->staff_no,
            'unit_name' => $unit?->name,
            'department_id' => $dept?->id,
            'department_name' => $dept?->name,
            'faculty_name' => $faculty?->name,
        ];
    }
}
