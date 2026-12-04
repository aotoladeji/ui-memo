<?php

namespace Tests\Feature;

use App\Models\{Department, Faculty, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class UnitDirectoryTest extends TestCase
{
    use RefreshDatabase;

    public function test_authenticated_staff_can_list_units_for_memo_signature(): void
    {
        $faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $department = Department::create(['faculty_id' => $faculty->id, 'name' => 'Computer Science', 'code' => 'CSC']);
        $unit = Unit::create(['department_id' => $department->id, 'name' => 'ICT Unit', 'code' => 'ICT']);
        $user = User::forceCreate([
            'staff_no' => 'ST001',
            'name' => 'Ada Okafor',
            'email' => 'st001@ui.edu.ng',
            'password' => 'password123',
            'unit_id' => null,
            'role' => 'staff',
            'is_active' => true,
        ]);
        Sanctum::actingAs($user);

        $this->getJson('/api/v1/units')
            ->assertOk()
            ->assertExactJson([[
                'id' => $unit->id,
                'name' => 'ICT Unit',
                'department_id' => $department->id,
                'department_name' => 'Computer Science',
            ]]);
    }
}
