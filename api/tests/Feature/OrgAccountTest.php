<?php
namespace Tests\Feature;
use App\Models\{AdminScope, Department, Faculty, Memo, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;
/**
 * Organizations keep a login of their own. The human unit head can change
 * without changing the account that owns the unit's memos and documents.
 * The login identifies itself by email only: organization accounts are not
 * staff, carry no staff number, and never appear on a memo.
 */
class OrgAccountTest extends TestCase
{
    use RefreshDatabase;
    private Faculty $faculty;
    private Department $department;
    private Unit $unit;
    private Unit $otherUnit;
    private User $superAdmin;
    private User $staff;
    private User $otherStaff;
    protected function setUp(): void
    {
        parent::setUp();
        $this->faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $this->department = Department::create([
            'faculty_id' => $this->faculty->id,
            'name' => 'Computer Science',
            'code' => 'CSC',
        ]);
        $this->unit = Unit::create([
            'department_id' => $this->department->id,
            'name' => 'Registry',
            'code' => 'REG',
        ]);
        $this->otherUnit = Unit::create([
            'department_id' => $this->department->id,
            'name' => 'Library',
            'code' => 'LIB',
        ]);
        $this->superAdmin = $this->makeUser('SA001', 'Super Admin', 'super_admin', null);
        $this->staff = $this->makeUser('ST001', 'Ada Okafor', 'staff', $this->unit->id);
        $this->otherStaff = $this->makeUser('ST002', 'Tunde Bello', 'staff', $this->otherUnit->id);
    }
    public function test_super_admin_creates_a_persistent_unit_login_without_a_staff_number(): void
    {
        Sanctum::actingAs($this->superAdmin);
        $res = $this->postJson('/api/v1/admin/org-accounts', [
            'scope_type' => 'unit',
            'scope_id' => $this->unit->id,
            'name' => 'Registry Office',
            'email' => 'registry@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertCreated();
        $account = User::where('email', 'registry@ui.edu.ng')->firstOrFail();
        $this->assertNull($account->staff_no);
        $res->assertJsonPath('account.id', $account->id)
            ->assertJsonPath('account.role', 'org_account')
            ->assertJsonPath('account.staff_no', null)
            ->assertJsonPath('account.account_scope_type', 'unit')
            ->assertJsonPath('account.account_scope_id', $this->unit->id);
        $this->assertSame('org_account', $account->role);
        $this->assertSame($this->unit->id, $account->unit_id);
        $this->assertSame($account->id, $this->unit->fresh()->account_user_id);
        $login = $this->postJson('/api/v1/auth/login', [
            'email' => 'registry@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertOk();
        $login->assertJsonPath('user.role', 'org_account')
            ->assertJsonPath('user.unit_id', $this->unit->id)
            ->assertJsonPath('user.display_title', 'Unit Account · Registry')
            ->assertJsonPath('must_change_password', true);
    }
    public function test_unit_login_manages_its_own_people_but_not_another_unit(): void
    {
        $account = $this->unitAccount();
        Sanctum::actingAs($account);
        $listed = collect($this->getJson('/api/v1/admin/users')->assertOk()->json('data'))->pluck('id');
        $this->assertTrue($listed->contains($this->staff->id));
        $this->assertFalse($listed->contains($this->otherStaff->id));
        $this->assertFalse($listed->contains($account->id));
        $this->patchJson("/api/v1/admin/users/{$this->staff->id}", ['name' => 'Ada Managed'])->assertOk();
        $this->assertSame('Ada Managed', $this->staff->fresh()->name);
        $this->patchJson("/api/v1/admin/users/{$this->otherStaff->id}", ['name' => 'Nope'])->assertForbidden();
        $this->postJson('/api/v1/admin/users', [
            'staff_no' => 'NEW001',
            'name' => 'New Staff',
            'email' => 'new@ui.edu.ng',
            'password' => 'password1234',
            'unit_id' => $this->otherUnit->id,
            'role' => 'staff',
        ])->assertForbidden();
    }
    public function test_unit_login_sees_only_its_own_branch_and_cannot_restructure_units(): void
    {
        $account = $this->unitAccount();
        Sanctum::actingAs($account);
        $tree = $this->getJson('/api/v1/admin/org')->assertOk()->json();
        $unitNames = collect($tree)->flatMap(fn ($f) => $f['departments'])
            ->flatMap(fn ($d) => $d['units'])
            ->pluck('name');
        $this->assertTrue($unitNames->contains('Registry'));
        $this->assertFalse($unitNames->contains('Library'));
        $this->postJson('/api/v1/admin/units', [
            'department_id' => $this->department->id,
            'name' => 'New Unit',
            'code' => 'NEW',
        ])->assertForbidden();
        $this->deleteJson("/api/v1/admin/units/{$this->unit->id}")->assertForbidden();
        $this->patchJson("/api/v1/admin/units/{$this->unit->id}", ['name' => 'Registry Desk'])
            ->assertOk()
            ->assertJsonPath('name', 'Registry Desk');
    }
    public function test_changing_the_human_unit_head_keeps_the_unit_login_and_its_memos(): void
    {
        $account = $this->unitAccount();
        Sanctum::actingAs($account);
        $memoId = $this->postJson('/api/v1/memos', [
            'kind' => 'template',
            'subject' => 'Registry records',
            'routing_type' => 'internal_unit',
            'template' => ['to' => 'Registry staff', 'date' => '2026-12-12', 'body' => 'Keep this file.'],
        ])->assertCreated()->json('id');
        Sanctum::actingAs($this->superAdmin);
        $this->patchJson("/api/v1/admin/units/{$this->unit->id}", ['head_user_id' => $this->staff->id])
            ->assertOk();
        $this->assertSame('unit_head', $this->staff->fresh()->role);
        $this->assertSame($this->unit->id, $this->staff->fresh()->unit_id);
        $this->assertSame($account->id, $this->unit->fresh()->account_user_id);
        $this->assertSame($account->id, Memo::findOrFail($memoId)->created_by);
        $this->assertTrue($account->fresh()->is_active);
        $this->postJson('/api/v1/auth/login', [
            'email' => $account->email,
            'password' => 'Secret#2026',
        ])->assertOk()->assertJsonPath('user.role', 'org_account');
    }
    public function test_personal_unit_head_keeps_staff_privileges_and_the_unit_head_title(): void
    {
        $this->unit->update(['head_user_id' => $this->staff->id]);
        $this->staff->forceFill(['role' => 'unit_head'])->save();
        $login = $this->postJson('/api/v1/auth/login', [
            'email' => $this->staff->email,
            'password' => 'password123',
        ])->assertOk();
        $login->assertJsonPath('user.role', 'unit_head')
            ->assertJsonPath('user.display_title', 'Unit Head · Registry');
        Sanctum::actingAs($this->staff->fresh());
        $this->getJson('/api/v1/admin/users')->assertForbidden();
        $this->getJson('/api/v1/admin/org')->assertForbidden();
    }
    public function test_scoped_admin_can_create_a_login_only_inside_the_scope(): void
    {
        $admin = $this->makeUser('AD001', 'Scoped Admin', 'admin', $this->unit->id);
        AdminScope::create([
            'user_id' => $admin->id,
            'scope_type' => 'department',
            'department_id' => $this->department->id,
        ]);
        $outsideFaculty = Faculty::create(['name' => 'Faculty of Arts', 'code' => 'ART']);
        $outsideDepartment = Department::create([
            'faculty_id' => $outsideFaculty->id,
            'name' => 'History',
            'code' => 'HIS',
        ]);
        $outsideUnit = Unit::create([
            'department_id' => $outsideDepartment->id,
            'name' => 'Archives',
            'code' => 'ARC',
        ]);
        Sanctum::actingAs($admin);
        $this->postJson('/api/v1/admin/org-accounts', [
            'scope_type' => 'unit',
            'scope_id' => $this->unit->id,
            'email' => 'registry@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertCreated();
        $this->postJson('/api/v1/admin/org-accounts', [
            'scope_type' => 'unit',
            'scope_id' => $outsideUnit->id,
            'email' => 'outside@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertForbidden();
    }
    public function test_department_login_administers_its_units_but_not_the_hierarchy(): void
    {
        Sanctum::actingAs($this->superAdmin);
        $this->postJson('/api/v1/admin/org-accounts', [
            'scope_type' => 'department',
            'scope_id' => $this->department->id,
            'email' => 'csc@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertCreated()->assertJsonPath('account.title', 'Department Account');
        $account = User::where('email', 'csc@ui.edu.ng')->firstOrFail();
        $account->forceFill(['must_change_password' => false])->save();
        $this->assertNull($account->staff_no);
        $this->assertNull($account->unit_id);
        Sanctum::actingAs($account);
        $listed = collect($this->getJson('/api/v1/admin/users')->assertOk()->json('data'))->pluck('id');
        $this->assertTrue($listed->contains($this->staff->id));
        $this->assertTrue($listed->contains($this->otherStaff->id));
        // Both units in the department are inside its scope.
        $this->postJson('/api/v1/admin/users', [
            'staff_no' => 'NEW002',
            'name' => 'Department Staff',
            'email' => 'department.staff@ui.edu.ng',
            'password' => 'password1234',
            'unit_id' => $this->otherUnit->id,
            'role' => 'staff',
        ])->assertCreated();
        // It may add a unit to its own department...
        $this->postJson('/api/v1/admin/units', [
            'department_id' => $this->department->id,
            'name' => 'Exams',
            'code' => 'EXM',
        ])->assertCreated();
        // ...but cannot add or remove departments (SuperAdmin/Admin only).
        $this->postJson('/api/v1/admin/departments', [
            'faculty_id' => $this->faculty->id,
            'name' => 'Mathematics',
            'code' => 'MTH',
        ])->assertForbidden();
        $this->postJson('/api/v1/auth/login', [
            'email' => 'csc@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertOk()->assertJsonPath('user.display_title', 'Department Account');
    }
    public function test_faculty_login_covers_its_departments_and_units_only(): void
    {
        $outsideFaculty = Faculty::create(['name' => 'Faculty of Arts', 'code' => 'ART']);
        $outsideDepartment = Department::create([
            'faculty_id' => $outsideFaculty->id,
            'name' => 'History',
            'code' => 'HIS',
        ]);
        $outsideUnit = Unit::create([
            'department_id' => $outsideDepartment->id,
            'name' => 'Archives',
            'code' => 'ARC',
        ]);
        Sanctum::actingAs($this->superAdmin);
        $this->postJson('/api/v1/admin/org-accounts', [
            'scope_type' => 'faculty',
            'scope_id' => $this->faculty->id,
            'email' => 'science@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertCreated()->assertJsonPath('account.title', 'Faculty Account');
        $account = User::where('email', 'science@ui.edu.ng')->firstOrFail();
        $account->forceFill(['must_change_password' => false])->save();
        Sanctum::actingAs($account);
        $tree = $this->getJson('/api/v1/admin/org')->assertOk()->json();
        $unitNames = collect($tree)->flatMap(fn ($f) => $f['departments'])
            ->flatMap(fn ($d) => $d['units'])
            ->pluck('name');
        $this->assertTrue($unitNames->contains('Registry'));
        $this->assertTrue($unitNames->contains('Library'));
        $this->assertFalse($unitNames->contains('Archives'));
        $this->postJson('/api/v1/admin/units', [
            'department_id' => $this->department->id,
            'name' => 'Faculty Desk',
            'code' => 'FDSK',
        ])->assertCreated();
        $this->postJson('/api/v1/admin/units', [
            'department_id' => $outsideDepartment->id,
            'name' => 'Outside Desk',
            'code' => 'ODSK',
        ])->assertForbidden();
    }
    public function test_deactivating_an_org_login_revokes_access(): void
    {
        $account = $this->unitAccount();
        $account->createToken('spa');
        Sanctum::actingAs($this->superAdmin);
        $this->deleteJson("/api/v1/admin/org-accounts/{$account->id}")->assertNoContent();
        $this->assertFalse($account->fresh()->is_active);
        $this->assertCount(0, $account->tokens);
        $this->postJson('/api/v1/auth/login', [
            'email' => $account->email,
            'password' => 'Secret#2026',
        ])->assertStatus(422);
    }
    private function makeUser(string $staffNo, string $name, string $role, ?int $unitId): User
    {
        return User::forceCreate([
            'staff_no' => $staffNo,
            'name' => $name,
            'email' => strtolower($staffNo) . '@ui.edu.ng',
            'password' => 'password123',
            'role' => $role,
            'unit_id' => $unitId,
            'is_active' => true,
        ]);
    }
    private function unitAccount(): User
    {
        Sanctum::actingAs($this->superAdmin);
        $this->postJson('/api/v1/admin/org-accounts', [
            'scope_type' => 'unit',
            'scope_id' => $this->unit->id,
            'name' => 'Registry Office',
            'email' => 'registry@ui.edu.ng',
            'password' => 'Secret#2026',
        ])->assertCreated();
        return User::where('email', 'registry@ui.edu.ng')->firstOrFail()
            ->forceFill(['must_change_password' => false]);
    }
}
