<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\Faculty;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TemplateConfigTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private Department $department;

    protected function setUp(): void
    {
        parent::setUp();
        
        $faculty = Faculty::create(['name' => 'Test Faculty', 'code' => 'TF']);
        $this->department = Department::create([
            'faculty_id' => $faculty->id,
            'name' => 'Test Department',
            'code' => 'TD',
        ]);
        
        $this->admin = new User([
            'staff_no' => 'TEST001',
            'email' => 'admin@test.com',
            'password' => bcrypt('password'),
            'name' => 'Test Admin',
            'department_id' => $this->department->id,
        ]);
        $this->admin->role = 'super_admin';
        $this->admin->save();
    }

    /** @test */
    public function it_returns_default_template_config_for_department_without_custom_config()
    {
        // Verify user is super_admin
        $this->assertEquals('super_admin', $this->admin->role);
        $this->assertTrue($this->admin->isSuperAdmin());

        $response = $this->actingAs($this->admin)
            ->getJson("/api/v1/admin/departments/{$this->department->id}/template");

        if ($response->status() !== 200) {
            dump($response->json());
        }

        $response->assertOk()
            ->assertJsonStructure([
                'template_config' => [
                    'university_name',
                    'header_labels',
                    'fonts',
                    'logo_config',
                    'custom_lines',
                ],
            ]);

        $data = $response->json('template_config');
        $this->assertEquals('UNIVERSITY OF IBADAN, IBADAN, NIGERIA', $data['university_name']);
        $this->assertArrayHasKey('from', $data['header_labels']);
        $this->assertArrayHasKey('department_name', $data['fonts']);
    }

    /** @test */
    public function it_updates_template_config_successfully()
    {
        $customConfig = [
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
                    'family' => 'Arial',
                    'size' => 11,
                    'weight' => 'bold',
                    'color' => '#000000',
                ],
                'body' => [
                    'family' => 'Arial',
                    'size' => 11,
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
                    'text' => 'Custom Header Line',
                    'position' => 'before_heading',
                    'font_family' => 'Arial',
                    'font_size' => 10,
                    'font_weight' => 'bold',
                    'font_color' => '#0000FF',
                ],
            ],
        ];

        $response = $this->actingAs($this->admin)
            ->putJson("/api/v1/admin/departments/{$this->department->id}/template", $customConfig);

        $response->assertOk()
            ->assertJson([
                'template_config' => $customConfig,
            ]);

        $this->department->refresh();
        $this->assertEquals($customConfig, $this->department->template_config);
    }

    /** @test */
    public function it_validates_template_config_fields()
    {
        $invalidConfig = [
            'university_name' => '',  // Should be required
            'header_labels' => [
                'from' => 'FROM',
            ], // Missing required fields
            'fonts' => [], // Missing required nested structures
            'logo_config' => [
                'position' => 'invalid-position', // Invalid enum value
                'size' => 150, // Exceeds max
            ],
        ];

        $response = $this->actingAs($this->admin)
            ->putJson("/api/v1/admin/departments/{$this->department->id}/template", $invalidConfig);

        $response->assertStatus(422);
    }

    /** @test */
    public function it_requires_authentication_for_template_endpoints()
    {
        $response = $this->getJson("/api/v1/admin/departments/{$this->department->id}/template");
        $response->assertUnauthorized();

        $response = $this->putJson("/api/v1/admin/departments/{$this->department->id}/template", []);
        $response->assertUnauthorized();
    }

    /** @test */
    public function template_config_column_exists_in_departments_table()
    {
        $this->assertTrue(
            \Illuminate\Support\Facades\Schema::hasColumn('departments', 'template_config'),
            'template_config column does not exist in departments table'
        );
    }

    /** @test */
    public function it_stores_template_config_as_json()
    {
        $config = [
            'university_name' => 'Test University',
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
                    'size' => 16,
                    'weight' => 'bold',
                    'color' => '#000000',
                ],
                'university_name' => [
                    'family' => 'Arial',
                    'size' => 11,
                    'weight' => 'bold',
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
                    'size' => 11,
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

        $this->department->update(['template_config' => $config]);
        $this->department->refresh();

        $this->assertIsArray($this->department->template_config);
        $this->assertEquals('Test University', $this->department->template_config['university_name']);
    }
}
