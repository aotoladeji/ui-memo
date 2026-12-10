<?php

namespace Tests\Feature;

use App\Models\{Department, Faculty, MemoRecipient, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class UnitHeadTest extends TestCase
{
    use RefreshDatabase;

    private Unit $unit;
    private Unit $otherUnit;
    private User $superAdmin;
    private User $unitHead;
    private User $staff;
    private User $otherStaff;

    protected function setUp(): void
    {
        parent::setUp();

        $faculty = Faculty::create(['name' => 'F', 'code' => 'F']);
        $department = Department::create(['faculty_id' => $faculty->id, 'name' => 'D', 'code' => 'D']);
        $this->unit = Unit::create(['department_id' => $department->id, 'name' => 'ICT', 'code' => 'ICT']);
        $this->otherUnit = Unit::create(['department_id' => $department->id, 'name' => 'LIB', 'code' => 'LIB']);

        $mk = fn (string $no, string $role, ?int $unitId) => User::forceCreate([
            'staff_no' => $no,
            'name' => $no,
            'email' => strtolower($no) . '@t.test',
            'password' => 'password123',
            'unit_id' => $unitId,
            'role' => $role,
            'is_active' => true,
        ]);

        $this->superAdmin = $mk('SA001', 'super_admin', null);
        $this->unitHead = $mk('HD001', 'unit_head', $this->unit->id);
        $this->staff = $mk('ST001', 'staff', $this->unit->id);
        $this->otherStaff = $mk('ST002', 'staff', $this->otherUnit->id);
    }

    public function test_super_admin_can_assign_unit_head_and_sync_staff_role(): void
    {
        Sanctum::actingAs($this->superAdmin);

        $this->patchJson("/api/v1/admin/units/{$this->unit->id}", ['head_user_id' => $this->staff->id])
            ->assertOk()
            ->assertJsonPath('head_user_id', $this->staff->id);

        $this->assertSame($this->staff->id, $this->unit->fresh()->head_user_id);
        $this->assertSame('unit_head', $this->staff->fresh()->role);
    }

    public function test_unit_head_can_manage_only_own_staff(): void
    {
        Sanctum::actingAs($this->unitHead);

        $listed = collect($this->getJson('/api/v1/admin/users')->assertOk()->json('data'))->pluck('id');
        $this->assertTrue($listed->contains($this->staff->id));
        $this->assertFalse($listed->contains($this->otherStaff->id));
        $this->assertFalse($listed->contains($this->unitHead->id));

        $this->postJson('/api/v1/admin/users', [
            'staff_no' => 'NEW001',
            'name' => 'New Staff',
            'email' => 'new@t.test',
            'password' => 'password1234',
            'unit_id' => $this->otherUnit->id,
            'role' => 'unit_head',
        ])->assertCreated()->assertJsonPath('unit_id', $this->unit->id)->assertJsonPath('role', 'staff');

        $created = User::where('staff_no', 'NEW001')->firstOrFail();
        $this->assertSame($this->unit->id, $created->unit_id);
        $this->assertSame('staff', $created->role);

        $this->patchJson("/api/v1/admin/users/{$this->staff->id}", ['name' => 'Managed Staff'])->assertOk();
        $this->assertSame('Managed Staff', $this->staff->fresh()->name);

        $this->patchJson("/api/v1/admin/users/{$this->otherStaff->id}", ['name' => 'Nope'])->assertForbidden();
        $this->patchJson("/api/v1/admin/users/{$this->staff->id}", ['unit_id' => $this->otherUnit->id])->assertForbidden();
        $this->patchJson("/api/v1/admin/users/{$this->staff->id}", ['role' => 'unit_head'])->assertForbidden();
        $this->assertSame($this->unit->id, $this->staff->fresh()->unit_id);
        $this->assertSame('staff', $this->staff->fresh()->role); // failed payloads did not partially alter earlier fields
    }

    public function test_unit_head_cannot_use_organization_admin_or_manage_outside_own_unit(): void
    {
        Sanctum::actingAs($this->unitHead);

        $this->getJson('/api/v1/admin/org')->assertForbidden();
        $this->deleteJson("/api/v1/admin/users/{$this->otherStaff->id}")->assertForbidden();
        $this->deleteJson("/api/v1/admin/users/{$this->staff->id}")->assertNoContent();
        $this->assertFalse($this->staff->fresh()->is_active);
    }

    public function test_unit_head_can_message_own_unit(): void
    {
        Sanctum::actingAs($this->unitHead);

        $memoId = $this->postJson('/api/v1/memos', [
            'kind' => 'template',
            'subject' => 'Unit update',
            'routing_type' => 'internal_unit',
            'template' => ['to' => 'All unit staff', 'date' => '2026-12-10', 'body' => 'Hello unit.'],
        ])->assertCreated()->json('id');

        $this->postJson("/api/v1/memos/{$memoId}/send", [
            'recipient_ids' => [],
            'thru_user_ids' => [],
        ])->assertOk();

        $recipientIds = MemoRecipient::where('memo_id', $memoId)
            ->where('recipient_type', 'to')->pluck('user_id');
        $this->assertTrue($recipientIds->contains($this->staff->id));
        $this->assertFalse($recipientIds->contains($this->otherStaff->id));
        $this->assertFalse($recipientIds->contains($this->unitHead->id));
    }
}
