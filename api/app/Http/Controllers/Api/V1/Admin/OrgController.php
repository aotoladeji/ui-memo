<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Models\{Department, Faculty, Unit, User};
use App\Services\AdminScopeGuard;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Throwable;

/** Faculties: SuperAdmin only (route middleware). Departments/Units: SuperAdmin or in-scope Admin. */
class OrgController extends Controller
{
    public function __construct(private AdminScopeGuard $scope) {}

    public function tree(Request $r)
    {
        $deptIds = $this->scope->departmentIds($r->user());
        $unitIds = $this->scope->unitIds($r->user());
        $query = Faculty::with([
            'account:id,name,staff_no,email,is_active',
            'departments' => fn ($q) => $deptIds === null ? $q : $q->whereIn('id', $deptIds),
            'departments.account:id,name,staff_no,email,is_active',
            'departments.units' => fn ($q) => $unitIds === null ? $q : $q->whereIn('id', $unitIds),
            'departments.units.account:id,name,staff_no,email,is_active',
        ])->orderBy('name');

        // Handle pagination if requested
        if ($r->has('page') || $r->has('per_page')) {
            return $query->paginate($r->integer('per_page', 20));
        }

        return $query->get();
    }

    // Faculties
    public function storeFaculty(Request $r) { return response(Faculty::create($r->validate(['name' => 'required|max:160', 'code' => 'required|max:20|unique:faculties,code'])), 201); }
    public function updateFaculty(Request $r, Faculty $faculty) { $faculty->update($r->validate(['name' => 'sometimes|max:160', 'code' => "sometimes|max:20|unique:faculties,code,{$faculty->id}"])); return $faculty; }
    public function destroyFaculty(Faculty $faculty)
    {
        abort_if($faculty->departments()->exists(), 409, 'Remove its departments first.');
        $this->deactivateAccount($faculty->account_user_id);
        $faculty->delete();
        return response()->noContent();
    }

    // Departments
    public function storeDepartment(Request $r)
    {
        $d = $r->validate([
            'faculty_id' => 'required|exists:faculties,id',
            'name' => 'required|max:160',
            'code' => [
                'required',
                'max:20',
                Rule::unique('departments', 'code')
                    ->where('faculty_id', $r->input('faculty_id'))
                    ->whereNull('deleted_at'),
            ],
            'logo' => 'nullable|file|image|max:1024',
        ]);

        abort_unless(
            $this->scope->canFaculty($r->user(), (int) $d['faculty_id']),
            403,
            'You are not permitted to create departments in this faculty.'
        );

        $storedLogoPath = null;
        try {
            $dept = DB::transaction(function () use ($r, $d, &$storedLogoPath) {
                $dept = Department::create(collect($d)->except('logo')->all());

                if ($r->hasFile('logo')) {
                    $storedLogoPath = $this->storeLogoFile($dept, $r->file('logo'));
                    $dept->update([
                        'has_logo' => true,
                        'logo_path' => $storedLogoPath,
                    ]);
                }

                return $dept;
            });

            return response($dept->fresh(), 201);
        } catch (Throwable $e) {
            if ($storedLogoPath && Storage::disk('local')->exists($storedLogoPath)) {
                Storage::disk('local')->delete($storedLogoPath);
            }
            throw $e;
        }
    }

    public function uploadLogo(Request $r, Department $department)
    {
        abort_unless($this->scope->canDepartment($r->user(), $department->id), 403);
        $r->validate([
            'logo' => 'required|file|image|max:1024',
        ]);

        $oldPath = $department->logo_path;
        $path = $this->storeLogoFile($department, $r->file('logo'));

        try {
            $department->update([
                'has_logo' => true,
                'logo_path' => $path,
            ]);
        } catch (Throwable $e) {
            if ($path && Storage::disk('local')->exists($path)) {
                Storage::disk('local')->delete($path);
            }
            throw $e;
        }

        if ($oldPath && $oldPath !== $path && Storage::disk('local')->exists($oldPath)) {
            Storage::disk('local')->delete($oldPath);
        }

        return response($department->fresh(), 200);
    }

    private function storeLogoFile(Department $department, UploadedFile $file): string
    {
        $mime = $file->getMimeType() ?: $file->getClientMimeType();
        $ext = match ($mime) {
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'image/gif' => 'gif',
            'image/webp' => 'webp',
            'image/svg+xml' => 'svg',
            default => $file->guessExtension() ?: ($file->getClientOriginalExtension() ?: 'png'),
        };

        return $file->storeAs('logos', "dept_{$department->id}.{$ext}", 'local');
    }

    public function showLogo(Department $department)
    {
        if (!$department->has_logo || !$department->logo_path || !Storage::disk('local')->exists($department->logo_path)) {
            abort(404, 'Logo not found.');
        }

        $mime = Storage::disk('local')->mimeType($department->logo_path) ?: 'image/png';
        return Storage::disk('local')->response($department->logo_path, null, [
            'Content-Type' => $mime,
        ]);
    }

    public function updateDepartment(Request $r, Department $department)
    {
        abort_unless($this->scope->canDepartment($r->user(), $department->id), 403);
        $department->update($r->validate(['name' => 'sometimes|max:160', 'code' => 'sometimes|max:20']));
        return $department;
    }

    public function destroyDepartment(Request $r, Department $department)
    {
        abort_unless($this->scope->canDepartment($r->user(), $department->id), 403);
        abort_if($department->units()->exists(), 409, 'Remove its units first.');
        if ($department->logo_path && Storage::disk('local')->exists($department->logo_path)) {
            Storage::disk('local')->delete($department->logo_path);
        }
        $this->deactivateAccount($department->account_user_id);
        $department->delete();
        return response()->noContent();
    }

    // Template Configuration
    /** Returns the template a compose screen should start from for the chosen organization. */
    public function effectiveTemplate(Request $r)
    {
        [$unit, $department, $faculty] = $this->resolveTemplateContext($r);

        $config = $unit?->template_config
            ?? $department?->template_config
            ?? $faculty?->template_config;

        return response()->json([
            'template_config' => $config ?? $this->defaultTemplateConfig(),
            'source' => $unit?->template_config ? 'unit'
                : ($department?->template_config ? 'department'
                : ($faculty?->template_config ? 'faculty' : 'default')),
        ]);
    }

    public function getFacultyTemplate(Request $r, Faculty $faculty)
    {
        abort_unless($this->canManageTemplate($r->user(), 'faculty', $faculty->id), 403);

        return response()->json([
            'template_config' => $faculty->template_config ?? $this->defaultTemplateConfig(),
        ]);
    }

    public function updateFacultyTemplate(Request $r, Faculty $faculty)
    {
        abort_unless($this->canManageTemplate($r->user(), 'faculty', $faculty->id), 403);

        $faculty->update(['template_config' => $this->validatedTemplateConfig($r)]);
        return response()->json([
            'template_config' => $faculty->fresh()->template_config,
        ]);
    }

    public function getTemplate(Request $r, Department $department)
    {
        abort_unless($this->canManageTemplate($r->user(), 'department', $department->id), 403);

        return response()->json([
            'template_config' => $department->template_config
                ?? $department->faculty?->template_config
                ?? $this->defaultTemplateConfig(),
        ]);
    }

    public function updateTemplate(Request $r, Department $department)
    {
        abort_unless($this->canManageTemplate($r->user(), 'department', $department->id), 403);

        $department->update(['template_config' => $this->validatedTemplateConfig($r)]);
        return response()->json([
            'template_config' => $department->fresh()->template_config,
        ]);
    }

    public function getUnitTemplate(Request $r, Unit $unit)
    {
        abort_unless($this->canManageTemplate($r->user(), 'unit', $unit->id), 403);

        return response()->json([
            'template_config' => $unit->template_config
                ?? $unit->department?->template_config
                ?? $unit->department?->faculty?->template_config
                ?? $this->defaultTemplateConfig(),
        ]);
    }

    public function updateUnitTemplate(Request $r, Unit $unit)
    {
        abort_unless($this->canManageTemplate($r->user(), 'unit', $unit->id), 403);

        $unit->update(['template_config' => $this->validatedTemplateConfig($r)]);
        return response()->json([
            'template_config' => $unit->fresh()->template_config,
        ]);
    }

    private function validatedTemplateConfig(Request $r): array
    {
        return $r->validate([
            'university_name' => 'required|string|max:255',
            'header_labels' => 'required|array',
            'header_labels.from' => 'required|string|max:50',
            'header_labels.to' => 'required|string|max:50',
            'header_labels.thru' => 'required|string|max:50',
            'header_labels.date' => 'required|string|max:50',
            'header_labels.ref' => 'required|string|max:50',
            'header_labels.subject' => 'required|string|max:50',
            'fonts' => 'required|array',
            'fonts.department_name' => 'required|array',
            'fonts.department_name.family' => 'required|string|max:100',
            'fonts.department_name.size' => 'required|integer|min:8|max:32',
            'fonts.department_name.weight' => 'required|in:normal,bold',
            'fonts.department_name.color' => 'required|string|regex:/^#[0-9A-Fa-f]{6}$/',
            'fonts.university_name' => 'required|array',
            'fonts.university_name.family' => 'required|string|max:100',
            'fonts.university_name.size' => 'required|integer|min:8|max:24',
            'fonts.university_name.weight' => 'required|in:normal,bold',
            'fonts.university_name.color' => 'required|string|regex:/^#[0-9A-Fa-f]{6}$/',
            'fonts.header_labels' => 'required|array',
            'fonts.header_labels.family' => 'required|string|max:100',
            'fonts.header_labels.size' => 'required|integer|min:8|max:20',
            'fonts.header_labels.weight' => 'required|in:normal,bold',
            'fonts.header_labels.color' => 'required|string|regex:/^#[0-9A-Fa-f]{6}$/',
            'fonts.body' => 'required|array',
            'fonts.body.family' => 'required|string|max:100',
            'fonts.body.size' => 'required|integer|min:8|max:20',
            'fonts.body.weight' => 'required|in:normal,bold',
            'fonts.body.color' => 'required|string|regex:/^#[0-9A-Fa-f]{6}$/',
            'logo_config' => 'required|array',
            'logo_config.position' => 'required|in:top-left,top-center,top-right,bottom-left,bottom-right,none',
            'logo_config.size' => 'required|integer|min:30|max:100',
            'additional_logo_config' => 'nullable|array',
            'additional_logo_config.position' => 'required_with:additional_logo_config|in:top-left,top-center,top-right,bottom-left,bottom-right,none',
            'additional_logo_config.size' => 'required_with:additional_logo_config|integer|min:30|max:100',
            'additional_logo_config.use_department_logo' => 'nullable|boolean',
            'custom_lines' => 'nullable|array',
            'custom_lines.*.text' => 'required|string|max:255',
            'custom_lines.*.position' => 'required|in:before_heading,after_heading',
            'custom_lines.*.font_family' => 'required|string|max:100',
            'custom_lines.*.font_size' => 'required|integer|min:8|max:24',
            'custom_lines.*.font_weight' => 'required|in:normal,bold',
            'custom_lines.*.font_color' => 'required|string|regex:/^#[0-9A-Fa-f]{6}$/',
        ]);
    }

    /**
     * Resolve the unit/department/faculty used by the compose screen.
     * Explicit query parameters win; otherwise the signed-in account's own
     * organization is used, including organization logins with no personal unit.
     */
    private function resolveTemplateContext(Request $r): array
    {
        $unit = $r->filled('unit_id') ? Unit::with('department.faculty')->find((int) $r->input('unit_id')) : null;
        $department = $r->filled('department_id')
            ? Department::with('faculty')->find((int) $r->input('department_id'))
            : $unit?->department;
        $faculty = $r->filled('faculty_id')
            ? Faculty::find((int) $r->input('faculty_id'))
            : $department?->faculty;

        if (! $unit && ! $department && ! $faculty) {
            $user = $r->user();

            if ($user->isOrgAccount()) {
                $scopeId = (int) $user->account_scope_id;
                if ($user->account_scope_type === 'faculty') {
                    $faculty = Faculty::find($scopeId);
                } elseif ($user->account_scope_type === 'department') {
                    $department = Department::with('faculty')->find($scopeId);
                    $faculty = $department?->faculty;
                } elseif ($user->account_scope_type === 'unit') {
                    $unit = Unit::with('department.faculty')->find($scopeId);
                    $department = $unit?->department;
                    $faculty = $department?->faculty;
                }
            }

            if (! $unit && ! $department && ! $faculty) {
                $user->loadMissing('unit.department.faculty');
                $unit = $user->unit;
                $department = $unit?->department;
                $faculty = $department?->faculty;
            }
        }

        return [$unit, $department, $faculty];
    }

    /**
     * SuperAdmins manage any level. Scoped admins manage their scope. An
     * organization login manages its own node and the nodes below it (a
     * faculty login covers its departments/units, a unit login only its unit).
     */
    private function canManageTemplate(User $user, string $type, int $id): bool
    {
        if ($user->isSuperAdmin()) return true;

        if ($user->role === 'admin') {
            return match ($type) {
                'faculty' => $this->scope->canFaculty($user, $id),
                'department' => $this->scope->canDepartment($user, $id),
                'unit' => ($unit = Unit::find($id)) && $this->scope->canUnit($user, $unit),
                default => false,
            };
        }

        if (! $user->isOrgAccount()) return false;

        $ownType = $user->account_scope_type;
        $ownId = (int) $user->account_scope_id;
        if ($ownType === $type && $ownId === $id) return true;

        return match ($ownType) {
            'faculty' => match ($type) {
                'department' => Department::whereKey($id)->where('faculty_id', $ownId)->exists(),
                'unit' => Unit::whereKey($id)
                    ->whereHas('department', fn ($q) => $q->where('faculty_id', $ownId))
                    ->exists(),
                default => false,
            },
            'department' => $type === 'unit'
                && Unit::whereKey($id)->where('department_id', $ownId)->exists(),
            default => false,
        };
    }

    private function defaultTemplateConfig(): array
    {
        return [
            'university_name' => 'UNIVERSITY OF IBADAN, IBADAN, NIGERIA',
            'header_labels' => [
                'from' => 'FROM',
                'to' => 'TO',
                'thru' => 'THRU',
                'date' => 'DATE',
                'ref' => 'REF',
                'subject' => 'SUBJECT',
            ],
            'fonts' => [
                'department_name' => [
                    'family' => 'Times New Roman',
                    'size' => 16,
                    'weight' => 'bold',
                    'color' => '#000000',
                ],
                'university_name' => [
                    'family' => 'Times New Roman',
                    'size' => 11,
                    'weight' => 'bold',
                    'color' => '#000000',
                ],
                'header_labels' => [
                    'family' => 'Times New Roman',
                    'size' => 12,
                    'weight' => 'bold',
                    'color' => '#000000',
                ],
                'body' => [
                    'family' => 'Times New Roman',
                    'size' => 12,
                    'weight' => 'normal',
                    'color' => '#000000',
                ],
            ],
            'logo_config' => [
                'position' => 'top-center',
                'size' => 50,
            ],
            'custom_lines' => [],
        ];
    }

    // Units
    public function storeUnit(Request $r)
    {
        $this->abortIfUnitAccount($r->user());
        $d = $r->validate(['department_id' => 'required|exists:departments,id', 'name' => 'required|max:160', 'code' => 'required|max:20', 'head_user_id' => 'nullable|integer|exists:users,id']);
        abort_unless($this->scope->canDepartment($r->user(), $d['department_id']), 403);

        $headUserId = $d['head_user_id'] ?? null;
        $unit = Unit::create(collect($d)->except('head_user_id')->all());

        if ($headUserId) {
            $head = User::findOrFail($headUserId);
            abort_unless($head->is_active, 422, 'The unit head must have an active account.');
            abort_unless(! $head->unit_id || (int) $head->unit_id === (int) $unit->id, 422, 'Assign a member of this unit or an unassigned user as its unit head.');
            abort_unless(in_array($head->role, ['staff', 'unit_head'], true), 422, 'Assign a staff member or unit head, not an administrator.');
            $head->unit_id = $unit->id;
            $head->role = 'unit_head';
            $head->save();
            $unit->head_user_id = $head->id;
            $unit->save();
        }

        return response($unit->fresh(), 201);
    }
    public function updateUnit(Request $r, Unit $unit)
    {
        abort_unless($this->scope->canUnit($r->user(), $unit), 403);
        $d = $r->validate([
            'name' => 'sometimes|max:160',
            'code' => 'sometimes|max:20',
            'head_user_id' => 'nullable|integer|exists:users,id',
        ]);

        $oldHeadId = $unit->head_user_id ? (int) $unit->head_user_id : null;
        $headProvided = array_key_exists('head_user_id', $d);
        $newHeadId = $headProvided
            ? ($d['head_user_id'] ? (int) $d['head_user_id'] : null)
            : $oldHeadId;

        if ($headProvided && $newHeadId) {
            $head = User::findOrFail($newHeadId);
            abort_unless($head->is_active, 422, 'The unit head must have an active account.');
            abort_unless((int) $head->unit_id === (int) $unit->id, 422, 'Assign a member of this unit as its unit head.');
            abort_unless(in_array($head->role, ['staff', 'unit_head'], true), 422, 'Assign a staff member or unit head, not an administrator.');
            abort_unless(
                ! Unit::where('id', '!=', $unit->id)->where('head_user_id', $newHeadId)->exists(),
                422,
                'This person already heads another unit.'
            );
        }

        $unit->update(collect($d)->except('head_user_id')->all());

        if ($headProvided) {
            $unit->head_user_id = $newHeadId;
            $unit->save();

            if ($newHeadId) {
                $head = User::findOrFail($newHeadId);
                $head->role = 'unit_head';
                $head->save();
            }

            if ($oldHeadId && $oldHeadId !== $newHeadId) {
                $oldHead = User::find($oldHeadId);
                if ($oldHead && $oldHead->role === 'unit_head'
                    && ! Unit::where('id', '!=', $unit->id)->where('head_user_id', $oldHeadId)->exists()) {
                    $oldHead->role = 'staff';
                    $oldHead->save();
                }
            }
        }

        return $unit->fresh();
    }
    public function destroyUnit(Request $r, Unit $unit)
    {
        $this->abortIfUnitAccount($r->user());
        abort_unless($this->scope->canUnit($r->user(), $unit), 403);
        abort_if($unit->members()->exists(), 409, 'Reassign its members first.');
        $this->deactivateAccount($unit->account_user_id);
        $unit->delete();
        return response()->noContent();
    }

    /** A unit login administers people, not the unit hierarchy itself. */
    private function abortIfUnitAccount(User $user): void
    {
        abort_if($user->isOrgAccount() && $user->account_scope_type === 'unit', 403, 'Unit logins cannot create or remove units.');
    }

    private function deactivateAccount(?int $userId): void
    {
        if (! $userId) return;
        $account = User::find($userId);
        if ($account && $account->isOrgAccount()) {
            $account->forceFill(['is_active' => false])->save();
            $account->tokens()->delete();
        }
    }
}
