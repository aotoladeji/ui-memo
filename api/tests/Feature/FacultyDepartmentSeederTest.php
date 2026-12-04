<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\Faculty;
use App\Models\Memo;
use App\Models\Unit;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\FacultyDepartmentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FacultyDepartmentSeederTest extends TestCase
{
    use RefreshDatabase;

    public function test_csv_organization_rows_are_imported_idempotently_with_faculty_relationships(): void
    {
        $this->seed(FacultyDepartmentSeeder::class);

        $this->assertSame(33, Faculty::count());
        $this->assertSame(175, Department::count());

        $agriculture = Faculty::where('name', 'Agriculture')->firstOrFail();
        $agriculturalEconomics = Department::where('name', 'Agricultural Economics')->firstOrFail();
        $this->assertSame($agriculture->id, $agriculturalEconomics->faculty_id);

        $computing = Faculty::where('name', 'Computing')->firstOrFail();
        $computerScience = Department::where('name', 'Computer Science and Artificial Intelligence')->firstOrFail();
        $this->assertSame($computing->id, $computerScience->faculty_id);
        $this->assertSame('Academic', $computerScience->dept_category);

        $this->seed(FacultyDepartmentSeeder::class);
        $this->assertSame(33, Faculty::count());
        $this->assertSame(175, Department::count());
    }

    public function test_default_database_seeder_imports_only_real_organization_data(): void
    {
        $this->seed(DatabaseSeeder::class);

        $this->assertSame(33, Faculty::count());
        $this->assertSame(175, Department::count());
        $this->assertSame(0, Unit::count());
        $this->assertSame(0, User::count());
        $this->assertSame(0, Memo::count());
    }
}
