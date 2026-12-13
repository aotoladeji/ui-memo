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

    public function test_unit_head_cannot_manage_people(): void
    {
        Sanctum::actingAs($this->unitHead);

        $this->getJson('/api/v1/admin/users')->assertForbidden();
        $this->postJson('/api/v1/admin/users', [
            'staff_no' => 'NEW001', 'name' => 'New Staff', 'email' => 'new@t.test', 'password' => 'password1234',
            'unit_id' => $this->unit->id, 'role' => 'staff',
        ])->assertForbidden();
        $this->patchJson("/api/v1/admin/users/{$this->staff->id}", ['name' => 'Nope'])->assertForbidden();
        $this->deleteJson("/api/v1/admin/users/{$this->staff->id}")->assertForbidden();
    }

    public function test_unit_head_cannot_use_organization_admin(): void
    {
        Sanctum::actingAs($this->unitHead);
        $this->getJson('/api/v1/admin/org')->assertForbidden();
    }

    public function test_unit_head_can_message_any_other_unit_without_choosing_individual_staff(): void
    {
        Sanctum::actingAs($this->unitHead);
        $memoId = $this->postJson('/api/v1/memos', [
            'kind' => 'template', 'subject' => 'For Registry', 'routing_type' => 'peer',
            'template' => ['to' => 'Registry', 'date' => '2026-12-11', 'body' => 'Hello Registry.'],
        ])->assertCreated()->json('id');

        $this->postJson("/api/v1/memos/{$memoId}/send", [
            'recipient_ids' => [], 'recipient_unit_ids' => [$this->otherUnit->id], 'thru_user_ids' => [],
        ])->assertOk();

        $this->assertTrue(MemoRecipient::where('memo_id', $memoId)->where('user_id', $this->otherStaff->id)->where('recipient_type', 'to')->exists());
        $this->assertFalse(MemoRecipient::where('memo_id', $memoId)->where('user_id', $this->staff->id)->where('recipient_type', 'to')->exists());
        $this->assertTrue(MemoRecipient::where('memo_id', $memoId)->where('user_id', $this->otherStaff->id)->where('recipient_type', 'to')->whereNotNull('delivered_at')->exists());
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
