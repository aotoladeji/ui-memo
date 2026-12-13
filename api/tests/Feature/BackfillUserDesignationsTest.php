<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BackfillUserDesignationsTest extends TestCase
{
    use RefreshDatabase;

    private string $file;

    protected function setUp(): void
    {
        parent::setUp();

        $this->file = storage_path('app/temp/test_designations_' . uniqid() . '.csv');
        @mkdir(dirname($this->file), 0777, true);
        file_put_contents($this->file, implode(PHP_EOL, [
            'PF NUMBER,Staff Name,Designation',
            'C1822,ABDULLAHI FRIDAY AROME,SUPERVISOR',
            'ST001,Ada Okafor,Systems Analyst',
        ]));
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
        parent::tearDown();
    }

    private function user(string $staffNo, array $extra = []): User
    {
        return User::forceCreate(array_merge([
            'staff_no' => $staffNo,
            'name' => 'Person ' . $staffNo,
            'email' => strtolower($staffNo) . '@ui.edu.ng',
            'password' => 'password123',
            'role' => 'staff',
            'is_active' => true,
        ], $extra));
    }

    public function test_command_fills_blank_designations_from_the_import_file(): void
    {
        $imported = $this->user('C1822', ['title' => '(MR)']);
        $alreadySet = $this->user('ST001', ['designation' => 'Senior Lecturer']);

        $this->artisan('users:backfill-designations', ['file' => $this->file])
            ->expectsOutputToContain('Filled 1 designation')
            ->assertSuccessful();

        $this->assertSame('SUPERVISOR', $imported->fresh()->designation);
        $this->assertSame('(MR)', $imported->fresh()->title);
        $this->assertSame('Senior Lecturer', $alreadySet->fresh()->designation);
    }

    public function test_dry_run_reports_without_writing(): void
    {
        $user = $this->user('C1822');

        $this->artisan('users:backfill-designations', ['file' => $this->file, '--dry-run' => true])
            ->expectsOutputToContain('Would fill 1 designation')
            ->assertSuccessful();

        $this->assertNull($user->fresh()->designation);
    }

    public function test_overwrite_replaces_an_existing_designation(): void
    {
        $user = $this->user('C1822', ['designation' => 'Old Title']);

        $this->artisan('users:backfill-designations', ['file' => $this->file, '--overwrite' => true])
            ->assertSuccessful();

        $this->assertSame('SUPERVISOR', $user->fresh()->designation);
    }
}
