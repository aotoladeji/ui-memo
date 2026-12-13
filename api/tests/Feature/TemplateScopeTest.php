<?php

namespace Tests\Feature;

use App\Models\{Department, Faculty, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Templates are configured by SuperAdmin at several levels and inherited by
 * the compose screen. Organization logins customise their own branch so the
 * staff below them compose with the right letterhead.
 */
class TemplateScopeTest extends TestCase
{
    use RefreshDatabase;

    private Faculty $faculty;
    private Faculty $otherFaculty;
    private Department $department;
    private Department $otherDepartment;
    private Unit $unit;
    private Unit $siblingUnit;
    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $this->otherFaculty = Faculty::create(['name' => 'Faculty of Arts', 'code' => 'ART']);
        $this->department = Department::create([
            'faculty_id' => $this->faculty->id,
            'name' => 'Computer Science',
            'code' => 'CSC',
        ]);
        $this->otherDepartment = Department::create([
            'faculty_id' => $this->otherFaculty->id,
            'name' => 'History',
            'code' => 'HIS',
        ]);
        $this->unit = Unit::create([
            'department_id' => $this->department->id,
            'name' => 'MIS',
            'code' => 'MIS',
        ]);
        $this->siblingUnit = Unit::create([
            'department_id' => $this->department->id,
            'name' => 'Networks',
            'code' => 'NET',
        ]);
        $this->superAdmin = $this->makeUser('SA001', 'Super Admin', 'super_admin');
    }

    public function test_faculty_and_unit_tables_store_template_config(): void
    {
        $this->assertTrue(Schema::hasColumn('faculties', 'template_config'));
        $this->assertTrue(Schema::hasColumn('units', 'template_config'));

        $config = $this->config('Faculty Letterhead');
        $this->faculty->update(['template_config' => $config]);
        $this->unit->update(['template_config' => $config]);

        $this->assertEquals('Faculty Letterhead', $this->faculty->fresh()->template_config['university_name']);
        $this->assertEquals('Faculty Letterhead', $this->unit->fresh()->template_config['university_name']);
    }

    public function test_effective_template_prefers_unit_then_department_then_faculty(): void
    {
        Sanctum::actingAs($this->superAdmin);

        $facultyConfig = $this->config('Faculty Letterhead');
        $departmentConfig = $this->config('Department Letterhead');
        $unitConfig = $this->config('Unit Letterhead');

        $this->faculty->update(['template_config' => $facultyConfig]);
        $this->department->update(['template_config' => $departmentConfig]);

        $this->getJson("/api/v1/templates/effective?unit_id={$this->unit->id}")
            ->assertOk()
            ->assertJsonPath('source', 'department')
            ->assertJsonPath('template_config.university_name', 'Department Letterhead');

        $this->unit->update(['template_config' => $unitConfig]);

        $this->getJson("/api/v1/templates/effective?unit_id={$this->unit->id}")
            ->assertOk()
            ->assertJsonPath('source', 'unit')
            ->assertJsonPath('template_config.university_name', 'Unit Letterhead');

        $this->getJson("/api/v1/templates/effective?faculty_id={$this->faculty->id}")
            ->assertOk()
            ->assertJsonPath('source', 'faculty')
            ->assertJsonPath('template_config.university_name', 'Faculty Letterhead');

        $this->getJson('/api/v1/templates/effective')
            ->assertOk()
            ->assertJsonPath('source', 'default')
            ->assertJsonPath('template_config.logo_config.position', 'top-center');
    }

    public function test_unit_login_customises_its_own_unit_template_only(): void
    {
        $unitAccount = $this->makeUser('MIS001', 'MIS Office', 'org_account', null, 'unit', $this->unit->id);
        Sanctum::actingAs($unitAccount);

        $this->getJson("/api/v1/templates/effective")
            ->assertOk()
            ->assertJsonPath('source', 'default');

        $this->putJson("/api/v1/admin/units/{$this->unit->id}/template", $this->config('MIS Letterhead'))
            ->assertOk()
            ->assertJsonPath('template_config.university_name', 'MIS Letterhead');

        $this->assertEquals('MIS Letterhead', $this->unit->fresh()->template_config['university_name']);
        $this->assertNull($this->siblingUnit->fresh()->template_config);

        $this->putJson("/api/v1/admin/units/{$this->siblingUnit->id}/template", $this->config('Wrong Unit'))
            ->assertForbidden();

        $this->putJson("/api/v1/admin/departments/{$this->department->id}/template", $this->config('Wrong Department'))
            ->assertForbidden();

        $this->getJson("/api/v1/templates/effective")
            ->assertOk()
            ->assertJsonPath('source', 'unit')
            ->assertJsonPath('template_config.university_name', 'MIS Letterhead');
    }

    public function test_faculty_login_manages_departments_and_units_inside_its_faculty(): void
    {
        $facultyAccount = $this->makeUser('SCI001', 'Science Office', 'org_account', null, 'faculty', $this->faculty->id);
        Sanctum::actingAs($facultyAccount);

        $this->putJson("/api/v1/admin/faculties/{$this->faculty->id}/template", $this->config('Science Faculty'))
            ->assertOk();

        $this->putJson("/api/v1/admin/departments/{$this->department->id}/template", $this->config('Computer Science'))
            ->assertOk();

        $this->putJson("/api/v1/admin/units/{$this->unit->id}/template", $this->config('MIS Unit'))
            ->assertOk();

        $this->putJson("/api/v1/admin/departments/{$this->otherDepartment->id}/template", $this->config('History'))
            ->assertForbidden();

        $this->assertEquals('Science Faculty', $this->faculty->fresh()->template_config['university_name']);
        $this->assertEquals('Computer Science', $this->department->fresh()->template_config['university_name']);
        $this->assertEquals('MIS Unit', $this->unit->fresh()->template_config['university_name']);
    }

    public function test_staff_reads_the_effective_template_but_cannot_edit_it(): void
    {
        $this->department->update(['template_config' => $this->config('Department Letterhead')]);
        $staff = $this->makeUser('STF001', 'Plain Staff', 'staff', $this->unit->id);
        Sanctum::actingAs($staff);

        $this->getJson("/api/v1/templates/effective?unit_id={$this->unit->id}")
            ->assertOk()
            ->assertJsonPath('source', 'department')
            ->assertJsonPath('template_config.university_name', 'Department Letterhead');

        $this->putJson("/api/v1/admin/units/{$this->unit->id}/template", $this->config('Not Allowed'))
            ->assertForbidden();
    }

    private function makeUser(
        string $staffNo,
        string $name,
        string $role,
        ?int $unitId = null,
        ?string $scopeType = null,
        ?int $scopeId = null,
    ): User {
        return User::forceCreate([
            'staff_no' => $staffNo,
            'name' => $name,
            'email' => strtolower($staffNo) . '@ui.edu.ng',
            'password' => 'password123',
            'role' => $role,
            'unit_id' => $unitId,
            'account_scope_type' => $scopeType,
            'account_scope_id' => $scopeId,
            'is_active' => true,
        ]);
    }

    private function config(string $universityName): array
    {
        return [
            'university_name' => $universityName,
            'header_labels' => [
                'from' => 'FROM',
                'to' => 'TO',
                'thru' => 'THRU',
                'date' => 'DATE',
                'ref' => 'REF',
                'subject' => 'SUBJECT',
            ],
            'fonts' => [
                'department_name' => ['family' => 'Times New Roman', 'size' => 16, 'weight' => 'bold', 'color' => '#000000'],
                'university_name' => ['family' => 'Times New Roman', 'size' => 11, 'weight' => 'bold', 'color' => '#000000'],
                'header_labels' => ['family' => 'Times New Roman', 'size' => 12, 'weight' => 'bold', 'color' => '#000000'],
                'body' => ['family' => 'Times New Roman', 'size' => 12, 'weight' => 'normal', 'color' => '#000000'],
            ],
            'logo_config' => ['position' => 'top-center', 'size' => 50],
            'custom_lines' => [],
        ];
    }
}
