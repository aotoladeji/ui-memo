<?php

namespace App\Services;

use App\Models\{Department, Unit, User};

/** Decides whether a (scoped) Admin may touch an org node or a user. SuperAdmin may touch anything. */
class AdminScopeGuard
{
    public function facultyIds(User $a): ?array   // null = unrestricted
    {
        if ($a->isSuperAdmin()) return null;
        return $a->adminScopes()
            ->where('scope_type', 'faculty')
            ->pluck('faculty_id')
            ->filter()
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    public function canFaculty(User $a, int $facultyId): bool
    {
        $ids = $this->facultyIds($a);
        return $ids === null || in_array($facultyId, $ids, true);
    }

    public function departmentIds(User $a): ?array   // null = unrestricted
    {
        if ($a->isSuperAdmin()) return null;
        $scopes = $a->adminScopes()->get();
        $facIds = $scopes->where('scope_type', 'faculty')->pluck('faculty_id')->filter();
        return Department::whereIn('faculty_id', $facIds)->pluck('id')
            ->merge($scopes->where('scope_type', 'department')->pluck('department_id'))
            ->filter()
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    public function canDepartment(User $a, int $deptId): bool
    {
        $ids = $this->departmentIds($a);
        return $ids === null || in_array($deptId, $ids, true);
    }

    public function canUnit(User $a, Unit $u): bool
    {
        if ($a->isSuperAdmin()) return true;
        if ($a->role === 'unit_head') {
            return $a->unit_id && (int) $a->unit_id === (int) $u->id;
        }
        return $this->canDepartment($a, $u->department_id);
    }

    /** Admins manage Staff/Unit Heads inside their scope only. Never Admins or SuperAdmins. */
    public function canUser(User $a, User $target): bool
    {
        if ($a->isSuperAdmin()) return true;
        if (in_array($target->role, ['super_admin', 'admin'], true)) return false;

        if ($a->role === 'unit_head') {
            return $target->role === 'staff'
                && $a->unit_id
                && (int) $a->unit_id === (int) $target->unit_id;
        }

        return $target->unit && $this->canUnit($a, $target->unit);
    }
}
