<?php

namespace Tests\Feature;

use App\Models\{Department, Faculty, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TemplateConfigTest extends TestCase
{
    use RefreshDatabase;

    public function test_get_default_template_config_for_department(): void
    {
        $faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $dept = Department::create(['faculty_id' => $faculty->id, 'name' => 'Computer Science', 'code' => 'CSC']);
        $admin = User::forceCreate([
            'staff_no' => 'ADM001',
            'email' => 'admin@test.local',
            'name' => 'Admin User',
            'password' => bcrypt('password'),
            'role' => 'super_admin',
            'is_active' => true,
        ]);

        $res = $this->actingAs($admin)->getJson("/api/v1/admin/departments/{$dept->id}/template");

        $res->assertOk()
            ->assertJsonStructure([
                'template_config' => [
                    'university_name',
                    'header_labels' => ['from', 'to', 'thru', 'date', 'ref', 'subject'],
                    'fonts' => ['department_name', 'university_name', 'header_labels', 'body'],
                    'logo_config' => ['position', 'size'],
                    'custom_lines',
                ],
            ]);
    }

    public function test_update_template_config(): void
    {
        $faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $dept = Department::create(['faculty_id' => $faculty->id, 'name' => 'Computer Science', 'code' => 'CSC']);
        $admin = User::forceCreate([
            'staff_no' => 'ADM001',
            'email' => 'admin@test.local',
            'name' => 'Admin User',
            'password' => bcrypt('password'),
            'role' => 'super_admin',
            'is_active' => true,
        ]);

        $config = [
            'university_name' => 'Custom University Name',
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
                    'family' => 'Arial',
                    'size' => 18,
                    'weight' => 'bold',
                    'color' => '#FF0000',
                ],
                'university_name' => [
                    'family' => 'Arial',
                    'size' => 12,
                    'weight' => 'normal',
                    'color' => '#000000',
                ],
                'header_labels' => [
                    'family' => 'Calibri',
                    'size' => 14,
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
                'position' => 'top-right',
                'size' => 60,
            ],
            'custom_lines' => [
                [
                    'text' => 'Ministry of Education',
                    'position' => 'after_heading',
                    'font_family' => 'Arial',
                    'font_size' => 11,
                    'font_weight' => 'normal',
                    'font_color' => '#000000',
                ],
            ],
        ];

        $res = $this->actingAs($admin)->putJson("/api/v1/admin/departments/{$dept->id}/template", $config);

        $res->assertOk()
            ->assertJson(['template_config' => ['university_name' => 'Custom University Name']]);

        $this->assertDatabaseHas('departments', [
            'id' => $dept->id,
        ]);

        $dept->refresh();
        $this->assertIsArray($dept->template_config);
        $this->assertEquals('Custom University Name', $dept->template_config['university_name']);
        $this->assertEquals('top-right', $dept->template_config['logo_config']['position']);
        $this->assertEquals(60, $dept->template_config['logo_config']['size']);
    }

    public function test_template_config_validation(): void
    {
        $faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $dept = Department::create(['faculty_id' => $faculty->id, 'name' => 'Computer Science', 'code' => 'CSC']);
        $admin = User::forceCreate([
            'staff_no' => 'ADM001',
            'email' => 'admin@test.local',
            'name' => 'Admin User',
            'password' => bcrypt('password'),
            'role' => 'super_admin',
            'is_active' => true,
        ]);

        // Invalid logo position
        $config = [
            'university_name' => 'Test',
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
                    'family' => 'Arial',
                    'size' => 18,
                    'weight' => 'bold',
                    'color' => '#FF0000',
                ],
                'university_name' => [
                    'family' => 'Arial',
                    'size' => 12,
                    'weight' => 'normal',
                    'color' => '#000000',
                ],
                'header_labels' => [
                    'family' => 'Arial',
                    'size' => 12,
                    'weight' => 'bold',
                    'color' => '#000000',
                ],
                'body' => [
                    'family' => 'Arial',
                    'size' => 12,
                    'weight' => 'normal',
                    'color' => '#000000',
                ],
            ],
            'logo_config' => [
                'position' => 'invalid-position',
                'size' => 50,
            ],
            'custom_lines' => [],
        ];

        $res = $this->actingAs($admin)->putJson("/api/v1/admin/departments/{$dept->id}/template", $config);

        $res->assertStatus(422)
            ->assertJsonValidationErrors('logo_config.position');
    }

    public function test_non_admin_cannot_access_template_config(): void
    {
        $faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $dept = Department::create(['faculty_id' => $faculty->id, 'name' => 'Computer Science', 'code' => 'CSC']);
        $user = User::forceCreate([
            'staff_no' => 'USR001',
            'email' => 'user@test.local',
            'name' => 'Regular User',
            'password' => bcrypt('password'),
            'role' => 'user',
            'is_active' => true,
        ]);

        $res = $this->actingAs($user)->getJson("/api/v1/admin/departments/{$dept->id}/template");

        $res->assertStatus(403);
    }
}
