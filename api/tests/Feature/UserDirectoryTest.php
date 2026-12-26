<?php

namespace Tests\Feature;

use App\Models\{Department, Faculty, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class UserDirectoryTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $staffNo, string $name, array $extra = []): User
    {
        $faculty = Faculty::firstOrCreate(['code' => 'SCI'], ['name' => 'Faculty of Science']);
        $department = Department::firstOrCreate(['code' => 'CSC'], ['faculty_id' => $faculty->id, 'name' => 'Computer Science']);
        $unit = Unit::firstOrCreate(['code' => 'ICT'], ['department_id' => $department->id, 'name' => 'ICT Unit']);

        return User::forceCreate(array_merge([
            'staff_no' => $staffNo,
            'name' => $name,
            'email' => strtolower($staffNo) . '@ui.edu.ng',
            'password' => 'password123',
            'unit_id' => $unit->id,
            'role' => 'staff',
            'is_active' => true,
        ], $extra));
    }

    public function test_search_returns_the_real_designation_separate_from_the_honorific_title(): void
    {
        $me = $this->makeUser('ST001', 'Ada Okafor');
        $this->makeUser('ST002', 'Tunde Bello', ['title' => 'Mr', 'designation' => 'Network Administrator']);
        Sanctum::actingAs($me);

        $row = collect($this->getJson('/api/v1/users/search?q=Tunde')->assertOk()->json())->firstWhere('name', 'Tunde Bello');

        $this->assertSame('Network Administrator', $row['designation']);
        $this->assertSame('Mr', $row['title']);
        $this->assertNull($row['position']);
    }

    public function test_designation_is_searchable(): void
    {
        $me = $this->makeUser('ST001', 'Ada Okafor');
        $this->makeUser('ST002', 'Tunde Bello', ['designation' => 'Network Administrator']);
        Sanctum::actingAs($me);

        $this->getJson('/api/v1/users/search?q=Network+Administrator')
            ->assertOk()
            ->assertJsonFragment(['name' => 'Tunde Bello', 'designation' => 'Network Administrator']);
    }

    public function test_organization_logins_are_not_offered_as_memo_recipients(): void
    {
        $me = $this->makeUser('ST001', 'Ada Okafor');
        $this->makeUser('ORG001', 'Registry Office Login', [
            'role' => 'org_account',
            'email' => 'registry@ui.edu.ng',
        ]);
        $this->makeUser('ORG002', 'Science Faculty Login', [
            'role' => 'org_account',
            'email' => 'science@ui.edu.ng',
        ]);
        Sanctum::actingAs($me);

        $names = collect($this->getJson('/api/v1/users/search')->assertOk()->json())->pluck('name');
        $this->assertFalse($names->contains('Registry Office Login'));
        $this->assertFalse($names->contains('Science Faculty Login'));

        $hit = collect($this->getJson('/api/v1/users/search?q=Registry')->assertOk()->json())->pluck('name');
        $this->assertFalse($hit->contains('Registry Office Login'));
    }}
