<?php

namespace App\Services;

use App\Models\{Department, Unit, User};

/**
 * Decides whether an administrator or organization account may touch an org
 * node or a user. SuperAdmin may touch anything; scoped Admins use admin_scopes;
 * organization accounts use their account_scope_type/id.
 */
class AdminScopeGuard
{
    public function facultyIds(User $a): ?array   // null = unrestricted
    {
        if ($a->isSuperAdmin()) return null;

        if ($a->isOrgAccount()) {
            $facultyId = $this->orgFacultyId($a);
            return $facultyId ? [$facultyId] : [];
        }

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

        if ($a->isOrgAccount()) {
            return $this->orgDepartmentIds($a);
        }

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

    public function unitIds(User $a): ?array   // null = unrestricted
    {
        if ($a->isSuperAdmin()) return null;

        if ($a->isOrgAccount()) {
            return $this->orgUnitIds($a);
        }

        $deptIds = $this->departmentIds($a);
        if ($deptIds === null) return null;

        return Unit::whereIn('department_id', $deptIds)
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    public function canUnit(User $a, Unit $u): bool
    {
        if ($a->isSuperAdmin()) return true;
        $ids = $this->unitIds($a);
        return $ids === null || in_array((int) $u->id, $ids, true);
    }

    /** Admins and organization accounts manage Staff/Unit Heads inside their scope only. Never other Admins or accounts. */
    public function canUser(User $a, User $target): bool
    {
        if ($a->isSuperAdmin()) return true;
        if (in_array($target->role, ['super_admin', 'admin', 'org_account'], true)) return false;
        return $target->unit && $this->canUnit($a, $target->unit);
    }

    private function orgFacultyId(User $a): ?int
    {
        return match ($a->account_scope_type) {
            'faculty' => $a->account_scope_id ? (int) $a->account_scope_id : null,
            'department' => Department::whereKey($a->account_scope_id)->value('faculty_id'),
            'unit' => Unit::query()
                ->join('departments', 'departments.id', '=', 'units.department_id')
                ->where('units.id', $a->account_scope_id)
                ->value('departments.faculty_id'),
            default => null,
        };
    }

    private function orgDepartmentIds(User $a): array
    {
        return match ($a->account_scope_type) {
            'faculty' => Department::where('faculty_id', $a->account_scope_id)
                ->pluck('id')->map(fn ($id) => (int) $id)->all(),
            'department' => $a->account_scope_id ? [(int) $a->account_scope_id] : [],
            'unit' => Unit::whereKey($a->account_scope_id)
                ->pluck('department_id')->filter()->map(fn ($id) => (int) $id)->all(),
            default => [],
        };
    }

    private function orgUnitIds(User $a): array
    {
        return match ($a->account_scope_type) {
            'faculty' => Unit::whereHas('department', fn ($q) => $q->where('faculty_id', $a->account_scope_id))
                ->pluck('id')->map(fn ($id) => (int) $id)->all(),
            'department' => Unit::where('department_id', $a->account_scope_id)
                ->pluck('id')->map(fn ($id) => (int) $id)->all(),
            'unit' => $a->account_scope_id ? [(int) $a->account_scope_id] : [],
            default => [],
        };
    }
}
