<?php

namespace App\Models;

use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;
use Illuminate\Notifications\Notifiable;

class User extends Authenticatable
{
    use HasApiTokens, Notifiable, SoftDeletes;

    protected $guarded = ['id', 'can_send_global_broadcast', 'role', 'position'];   // never mass-assignable
    protected $hidden = ['password', 'remember_token'];
    protected $casts = ['is_executive' => 'boolean', 'is_active' => 'boolean',
                        'can_send_global_broadcast' => 'boolean', 'must_change_password' => 'boolean', 'password' => 'hashed'];

    public function unit() { return $this->belongsTo(Unit::class); }
    public function adminScopes() { return $this->hasMany(AdminScope::class); }
    public function isSuperAdmin(): bool { return $this->role === 'super_admin'; }
    public function isOrgAccount(): bool { return $this->role === 'org_account'; }
    public function mayBroadcast(): bool { return $this->isSuperAdmin() || $this->can_send_global_broadcast; }
    public function canPrepareOnBehalf(): bool
    {
        return $this->isSuperAdmin()
            || $this->role === 'org_account'
            || in_array($this->role, ['unit_head', 'principal_officer'], true);
    }

    /** Faculty a unit-head account belongs to, following the unit -> department chain. */
    public function headedUnit()
    {
        return Unit::where('head_user_id', $this->id)->first();
    }
}
