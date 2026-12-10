<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Imports\UsersImport;
use App\Models\{AdminScope, PermissionAuditLog, User};
use App\Services\AdminScopeGuard;
use Illuminate\Http\Request;

class UserAdminController extends Controller
{
    public function __construct(private AdminScopeGuard $scope) {}

    public function index(Request $r)
    {
        $actor = $r->user();
        $deptIds = $this->scope->departmentIds($actor);
        $isUnitHead = $actor->role === 'unit_head';
        $s = trim((string) $r->query('q', ''));
        $users = User::with('unit:id,name,code,department_id')
            ->where('is_active', true)  // Only show active users
            ->when($isUnitHead, fn ($q) => $q->where('unit_id', $actor->unit_id)->where('role', 'staff'))
            ->when(! $isUnitHead && $deptIds !== null, fn ($q) => $q->whereHas('unit', fn ($u) => $u->whereIn('department_id', $deptIds))->whereIn('role', ['staff', 'unit_head']))
            ->when($s, fn ($q) => $q->where(fn ($w) => $w->where('name', 'like', "%$s%")->orWhere('staff_no', 'like', "$s%")))
            ->orderBy('name');

        if ($r->has('page') || $r->has('per_page')) {
            return $users->paginate($r->integer('per_page', 30));
        }

        return ['data' => $users->get()];
    }

    public function store(Request $r)
    {
        $actor = $r->user();
        $isUnitHead = $actor->role === 'unit_head';

        if ($isUnitHead) {
            abort_unless($actor->unit_id, 422, 'A unit head must belong to a unit.');
            $r->merge(['unit_id' => $actor->unit_id, 'role' => 'staff']);
        }

        $d = $r->validate([
            'staff_no' => 'required|max:30|unique:users', 'name' => 'required|max:160', 'email' => 'required|email|unique:users',
            'password' => 'required|min:10', 'unit_id' => 'required|exists:units,id',
            'role' => 'required|in:admin,unit_head,staff,principal_officer', 'is_executive' => 'boolean',
            'position' => 'nullable|in:HOD,Dean,VC,DVC,Registrar,Bursar,Director',
        ]);
        if ($isUnitHead) {
            $d['unit_id'] = $actor->unit_id;
            $d['role'] = 'staff';
        }
        abort_if($d['role'] === 'admin' && !$actor->isSuperAdmin(), 403, 'Only SuperAdmin creates Admins.');
        $unit = \App\Models\Unit::findOrFail($d['unit_id']);
        abort_unless($this->scope->canUnit($actor, $unit), 403, 'Unit is outside your scope.');
        $u = new User(collect($d)->except(['role', 'position'])->all());   // role and position are guarded; set explicitly
        $u->role = $d['role'];
        $u->position = $d['position'] ?? null;
        $u->save();
        return response($u, 201);
    }

    public function update(Request $r, User $user)
    {
        $actor = $r->user();
        abort_unless($this->scope->canUser($actor, $user), 403);
        $isUnitHead = $actor->role === 'unit_head';
        $d = $r->validate([
            'name' => 'sometimes|max:160', 
            'email' => 'sometimes|email|unique:users,email,' . $user->id,
            'staff_no' => 'sometimes|max:30|unique:users,staff_no,' . $user->id,
            'unit_id' => 'sometimes|exists:units,id',
            'is_active' => 'boolean', 
            'is_executive' => 'boolean',
            'can_send_global_broadcast' => 'boolean',
            'password' => 'sometimes|min:10',
            'role' => 'sometimes|in:admin,unit_head,staff,principal_officer',
            'position' => 'nullable|in:HOD,Dean,VC,DVC,Registrar,Bursar,Director',
        ]);
        
        // Only SuperAdmin can assign admin role or modify can_send_global_broadcast
        if (isset($d['role']) && $d['role'] === 'admin' && !$actor->isSuperAdmin()) {
            abort(403, 'Only SuperAdmin can assign Admin role.');
        }
        if (isset($d['can_send_global_broadcast']) && !$actor->isSuperAdmin()) {
            abort(403, 'Only SuperAdmin can modify global broadcast permission.');
        }

        if ($isUnitHead) {
            if (isset($d['role'])) {
                abort_unless($d['role'] === 'staff', 403, 'Unit heads can only manage staff accounts.');
                unset($d['role']);
            }
            if (isset($d['unit_id'])) {
                abort_unless((int) $d['unit_id'] === (int) $actor->unit_id, 403, 'Unit heads cannot move staff to another unit.');
                $d['unit_id'] = $actor->unit_id;
            }
        }
        
        if (isset($d['unit_id'])) abort_unless($this->scope->canUnit($actor, \App\Models\Unit::findOrFail($d['unit_id'])), 403);
        
        // Handle role separately as it's guarded
        if (isset($d['role'])) {
            $user->role = $d['role'];
            unset($d['role']);
        }
        
        // Handle position separately as it's guarded
        if (array_key_exists('position', $d)) {
            $user->position = $d['position'];
            unset($d['position']);
        }
        
        $user->update($d);
        $user->save();
        
        return $user->fresh();
    }

    public function destroy(Request $r, User $user)
    {
        abort_unless($this->scope->canUser($r->user(), $user) && $user->id !== $r->user()->id, 403);
        $user->update(['is_active' => false]);   // deactivate, never hard-delete (memo history must remain)
        $user->tokens()->delete();
        return response()->noContent();
    }

    /** SuperAdmin only (route middleware). Audited. */
    public function permissions(Request $r, User $user)
    {
        $d = $r->validate(['can_send_global_broadcast' => 'required|boolean']);
        PermissionAuditLog::create(['actor_id' => $r->user()->id, 'target_user_id' => $user->id,
            'permission' => 'can_send_global_broadcast', 'old_value' => $user->can_send_global_broadcast,
            'new_value' => $d['can_send_global_broadcast']]);
        $user->forceFill($d)->save();
        return $user->only('id', 'name', 'can_send_global_broadcast');
    }

    public function assignScope(Request $r, User $user)
    {
        $d = $r->validate(['scope_type' => 'required|in:faculty,department',
                           'faculty_id' => 'required_if:scope_type,faculty|nullable|exists:faculties,id',
                           'department_id' => 'required_if:scope_type,department|nullable|exists:departments,id']);
        abort_unless($user->role === 'admin', 422, 'Scopes apply to Admin accounts only.');
        return response(AdminScope::create($d + ['user_id' => $user->id]), 201);
    }

    public function removeScope(User $user, AdminScope $scope)
    {
        abort_unless($scope->user_id === $user->id, 404);
        $scope->delete();
        return response()->noContent();
    }

    /** SuperAdmin only. Upload Excel file and preview data before import. */
    public function importPreview(Request $r)
    {
        // Increase limits for large files
        set_time_limit(300); // 5 minutes
        ini_set('memory_limit', '512M');
        
        $r->validate([
            'file' => 'required|file|mimes:xlsx,xls,csv|max:10240', // Max 10MB
        ]);

        $file = $r->file('file');
        
        // Store file temporarily with a unique name
        $filename = 'import_' . time() . '_' . uniqid() . '.' . $file->getClientOriginalExtension();
        $filePath = $file->storeAs('temp', $filename);

        // Fast path: skip parsing; import-process reads the file once and validates headers there.
        if ($r->boolean('skip_preview')) {
            return response()->json(['success' => true, 'file_path' => $filePath]);
        }

        $fullPath = storage_path('app/' . $filePath);

        $importer = new UsersImport();
        $result = $importer->import($fullPath);
        
        // Add the file path to the result so we can use it later
        if ($result['success']) {
            $result['file_path'] = $filePath;
        }

        return response()->json($result);
    }

    /**
     * SuperAdmin only. Imports the next batch of rows from an uploaded file.
     * Progress (offset + totals) is persisted beside the file, so a stopped import resumes where it left off.
     */
    public function importProcess(Request $r)
    {
        set_time_limit(300);
        ini_set('memory_limit', '1024M');

        $d = $r->validate([
            'file_path' => ['required', 'string', 'regex:#^temp/import_[A-Za-z0-9_.]+$#'],
            'limit' => 'nullable|integer|min:1|max:200',
        ]);

        $filePath = storage_path('app/' . $d['file_path']);
        if (!file_exists($filePath)) {
            return response()->json(['success' => false, 'message' => 'File not found. Please upload again.'], 400);
        }

        $rowsFile = $filePath . '.rows.json';
        $stateFile = $filePath . '.state.json';

        // Parse the spreadsheet once; later batches read the cached rows.
        if (!file_exists($rowsFile)) {
            $importer = new UsersImport();
            $fileResult = $importer->import($filePath);
            if (!$fileResult['success']) {
                return response()->json($fileResult, 400);
            }
            file_put_contents($rowsFile, json_encode($importer->getAllRows()));
        }
        $rows = json_decode(file_get_contents($rowsFile), true) ?: [];

        $state = file_exists($stateFile) ? json_decode(file_get_contents($stateFile), true) : null;
        $state ??= ['offset' => 0, 'imported' => 0, 'failed' => 0, 'errors' => [],
                    'mapping' => ['faculties_created' => [], 'departments_created' => [], 'units_created' => []]];
        $total = count($rows);

        if ($state['offset'] < $total) {
            $batch = array_slice($rows, $state['offset'], $d['limit'] ?? 25);
            $result = (new UsersImport())->process($batch, $r->user());

            if (!$result['success']) {
                return response()->json($result + ['processed' => $state['offset'], 'total' => $total], 500);
            }

            $state['offset'] += count($batch);
            $state['imported'] += $result['imported'];
            $state['failed'] += $result['failed'];
            $state['errors'] = array_merge($state['errors'], $result['errors']);
            foreach ($result['mapping'] as $k => $v) {
                $state['mapping'][$k] = array_values(array_unique(array_merge($state['mapping'][$k], $v)));
            }
            file_put_contents($stateFile, json_encode($state));
        }

        $done = $state['offset'] >= $total;
        $response = [
            'success' => true,
            'done' => $done,
            'processed' => $state['offset'],
            'total' => $total,
            'imported' => $state['imported'],
            'failed' => $state['failed'],
        ];
        if ($done) {
            $response += ['errors' => $state['errors'], 'mapping' => $state['mapping']];
            @unlink($filePath);
            @unlink($rowsFile);
            @unlink($stateFile);
        }

        return response()->json($response);
    }

    /** SuperAdmin only. Reports an unfinished import so the UI can offer to resume it. */
    public function importStatus(Request $r)
    {
        $d = $r->validate(['file_path' => ['required', 'string', 'regex:#^temp/import_[A-Za-z0-9_.]+$#']]);
        $filePath = storage_path('app/' . $d['file_path']);
        if (!file_exists($filePath)) {
            return response()->json(['resumable' => false]);
        }
        $rowsFile = $filePath . '.rows.json';
        $stateFile = $filePath . '.state.json';
        $state = file_exists($stateFile) ? json_decode(file_get_contents($stateFile), true) : null;
        $total = file_exists($rowsFile) ? count(json_decode(file_get_contents($rowsFile), true) ?: []) : null;

        return response()->json([
            'resumable' => true,
            'processed' => $state['offset'] ?? 0,
            'total' => $total,
            'imported' => $state['imported'] ?? 0,
            'failed' => $state['failed'] ?? 0,
        ]);
    }
}

