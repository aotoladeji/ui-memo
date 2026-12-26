<?php

namespace Tests\Feature;

use App\Models\{AuditLog, Department, Faculty, Memo, MemoDraftingRequest, MemoRecipient, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class OnBehalfDraftingTest extends TestCase
{
    use RefreshDatabase;

    private Unit $unit;
    private Unit $otherUnit;
    private User $unitHead;
    private User $secretary;
    private User $other;
    private User $recipient;

    protected function setUp(): void
    {
        parent::setUp();

        $faculty = Faculty::create(['name' => 'F', 'code' => 'F']);
        $department = Department::create(['faculty_id' => $faculty->id, 'name' => 'D', 'code' => 'D']);
        $this->unit = Unit::create(['department_id' => $department->id, 'name' => 'Registry', 'code' => 'REG']);
        $this->otherUnit = Unit::create(['department_id' => $department->id, 'name' => 'ICT', 'code' => 'ICT']);

        $mk = fn (string $no, string $role, ?int $unitId, string $name = '') => User::forceCreate([
            'staff_no' => $no,
            'name' => $name ?: $no,
            'email' => strtolower($no) . '@t.test',
            'password' => 'password123',
            'unit_id' => $unitId,
            'role' => $role,
            'title' => $no . ' title',
            'is_active' => true,
        ]);

        $this->unitHead = $mk('HD001', 'unit_head', $this->unit->id, 'Head Person');
        $this->secretary = $mk('SEC001', 'staff', $this->unit->id, 'Secretary Person');
        $this->other = $mk('OTHER1', 'staff', $this->otherUnit->id, 'Other Person');
        $this->recipient = $mk('REC001', 'staff', $this->unit->id, 'Recipient Person');
    }

    public function test_unit_head_assigns_drafter_reviews_and_authorises_sending_with_principal_credentials(): void
    {
        Sanctum::actingAs($this->unitHead);
        $requestId = $this->postJson('/api/v1/drafting-requests', [
            'drafter_id' => $this->secretary->id,
            'title' => 'Registrar memo',
            'instructions' => 'Draft a short memorandum.',
        ])->assertCreated()->json('id');

        $request = MemoDraftingRequest::findOrFail($requestId);
        $this->assertSame($this->unitHead->id, $request->principal_id);
        $this->assertSame($this->secretary->id, $request->drafter_id);
        $this->assertSame('assigned', $request->status);

        // Ordinary staff cannot use the principal-only assignment endpoint.
        Sanctum::actingAs($this->other);
        $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->secretary->id])->assertForbidden();

        Sanctum::actingAs($this->secretary);
        $memoId = $this->postJson('/api/v1/memos', [
            'kind' => 'template',
            'drafting_request_id' => $requestId,
            'subject' => 'On-behalf memo',
            'routing_type' => 'peer',
            'template' => [
                'to' => 'All concerned',
                'date' => '2026-12-10',
                'body' => 'Prepared by secretary.',
                // Spoofed identity fields are ignored/overwritten.
                'from_name' => 'Secretary Person',
                'from_staff_no' => 'SECRETARY-999',
                'signature_name' => 'Secretary Person',
                'signature_unit' => 'Other Unit',
                'department_name' => 'Other Unit',
                'department_id' => $this->otherUnit->id,
                'signature_unit_id' => $this->otherUnit->id,
            ],
        ])->assertCreated()->json('id');

        $memo = Memo::findOrFail($memoId);
        $this->assertSame($this->unitHead->id, $memo->created_by);
        $this->assertSame($this->secretary->id, $memo->drafted_by_id);
        $this->assertNotSame($this->secretary->id, $memo->created_by);

        $template = $memo->document->template_data;
        $this->assertSame($this->unitHead->name, $template['from_name']);
        $this->assertSame($this->unitHead->staff_no, $template['from_staff_no']);
        $this->assertSame($this->unitHead->name, $template['signature']['name']);
        $this->assertSame($this->unit->name, $template['signature']['unit']);
        $this->assertSame($this->unitHead->name, $template['signature_name']);   // rendered signature
        $this->assertSame($this->unit->name, $template['signature_unit']);      // rendered signature unit
        $this->assertSame('D', $template['department_name']);
        $this->assertSame($this->unitHead->title, $template['signature']['title']);
        $this->assertNotSame('Secretary Person', $template['from_name']);
        $this->assertNotSame('Secretary Person', $template['signature']['name']);
        $this->assertNotSame('SECRETARY-999', $template['from_staff_no']);
        $this->assertNotSame($this->otherUnit->name, $template['signature']['unit']);

        // A secretary cannot replace protected fields during subsequent template updates.
        $this->patchJson("/api/v1/memos/{$memoId}/template", [
            'template' => [
                'from_name' => 'Secretary Person',
                'from_staff_no' => 'SECRETARY-999',
                'department_name' => 'Other Unit',
                'signature' => ['name' => 'Secretary Person', 'title' => 'x', 'unit' => 'Other Unit'],
                'body' => 'Revised body.',
            ],
        ])->assertOk();
        $template = $memo->fresh()->document->template_data;
        $this->assertSame($this->unitHead->name, $template['from_name']);
        $this->assertSame($this->unitHead->staff_no, $template['from_staff_no']);
        $this->assertSame($this->unitHead->name, $template['signature']['name']);
        $this->assertSame($this->unit->name, $template['signature']['unit']);
        $this->assertSame($this->unitHead->name, $template['signature_name']);
        $this->assertSame($this->unit->name, $template['signature_unit']);
        $this->assertSame('Revised body.', $template['body']);

        // Approval alone does not authorise sending; the secretary can send only after explicit permission.
        $this->postJson('/api/v1/drafting-requests/' . $requestId . '/submit')->assertOk();
        $this->postJson("/api/v1/memos/{$memoId}/send", ['recipient_ids' => [$this->recipient->id]])->assertForbidden(); // not approved yet

        Sanctum::actingAs($this->unitHead);
        $this->postJson('/api/v1/drafting-requests/' . $requestId . '/approve', ['send_authorized' => false])->assertOk();

        Sanctum::actingAs($this->secretary);
        $this->postJson("/api/v1/memos/{$memoId}/send", ['recipient_ids' => [$this->recipient->id]])->assertForbidden(); // approved, not authorised

        Sanctum::actingAs($this->unitHead);
        $this->postJson('/api/v1/drafting-requests/' . $requestId . '/approve', ['send_authorized' => true])->assertOk();

        Sanctum::actingAs($this->secretary);
        $this->postJson("/api/v1/memos/{$memoId}/send", ['recipient_ids' => [$this->recipient->id]])->assertOk();

        $memo = $memo->fresh();
        $this->assertSame('sent', $memo->status);
        $this->assertSame($this->unitHead->id, $memo->created_by);
        $this->assertSame($this->unitHead->name, $memo->document->template_data['from_name']);
        $this->assertSame($this->unitHead->name, $memo->document->template_data['signature']['name']);
        $this->assertSame($this->unitHead->staff_no, $memo->document->template_data['from_staff_no']);
        $this->assertSame($memoId, MemoRecipient::where('memo_id', $memoId)->where('user_id', $this->recipient->id)->value('memo_id'));
        $this->assertTrue(MemoRecipient::where('memo_id', $memoId)->where('user_id', $this->recipient->id)->where('recipient_type', 'to')->exists());
        $this->assertTrue(AuditLog::where('memo_id', $memoId)->where('action', 'memo.sent')->where('actor_id', $this->secretary->id)->exists());

        $audit = AuditLog::where('memo_id', $memoId)->where('action', 'memo.sent')->firstOrFail();
        $this->assertSame($this->unitHead->id, $audit->meta['on_behalf_of_id']);
        $this->assertSame($this->secretary->id, $audit->meta['sent_by_id']);
    }

    public function test_principal_officer_can_assign_any_active_person_and_cannot_be_impersonated(): void
    {
        $principal = User::forceCreate([
            'staff_no' => 'PO001', 'name' => 'Principal Officer', 'email' => 'po@t.test', 'password' => 'password123',
            'unit_id' => $this->unit->id, 'role' => 'principal_officer', 'is_active' => true,
        ]);
        Sanctum::actingAs($principal);

        $requestId = $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->other->id])->assertCreated()->json('id');
        Sanctum::actingAs($this->other);
        $memoId = $this->postJson('/api/v1/memos', [
            'kind' => 'template', 'drafting_request_id' => $requestId, 'subject' => 'Principal memo', 'routing_type' => 'peer',
            'template' => ['to' => 'Someone', 'date' => '2026-12-10', 'body' => 'Draft'],
        ])->assertCreated()->json('id');

        $memo = Memo::findOrFail($memoId);
        $this->assertSame($principal->id, $memo->created_by);
        $this->assertSame($this->other->id, $memo->drafted_by_id);
        $this->assertSame($principal->name, $memo->document->template_data['from_name']);
        $this->assertSame($principal->staff_no, $memo->document->template_data['from_staff_no']);
        $this->assertSame($principal->name, $memo->document->template_data['signature']['name']);
        $this->assertSame($principal->name, $memo->document->template_data['signature_name']);
        $this->assertNotSame($this->other->name, $memo->document->template_data['from_name']);
    }

    public function test_unit_head_cannot_assign_someone_from_another_unit(): void
    {
        Sanctum::actingAs($this->unitHead);
        $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->other->id])->assertForbidden();
    }

    public function test_super_admin_inherits_all_on_behalf_drafting_features(): void
    {
        $superAdmin = User::forceCreate([
            'staff_no' => 'SA001', 'name' => 'Super Admin', 'email' => 'sa@t.test', 'password' => 'password123',
            'unit_id' => null, 'role' => 'super_admin', 'is_active' => true,
        ]);

        Sanctum::actingAs($superAdmin);
        $requestId = $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->other->id])->assertCreated()->json('id');
        $this->assertCount(1, $this->getJson('/api/v1/drafting-requests')->assertOk()->json());

        Sanctum::actingAs($this->other);
        $memoId = $this->postJson('/api/v1/memos', [
            'kind' => 'template', 'drafting_request_id' => $requestId, 'subject' => 'Super admin on-behalf', 'routing_type' => 'peer',
            'template' => ['to' => 'Recipient', 'date' => '2026-12-10', 'body' => 'Draft', 'signature_unit_id' => $this->unit->id],
        ])->assertCreated()->json('id');
        $this->postJson('/api/v1/drafting-requests/' . $requestId . '/submit')->assertOk();

        Sanctum::actingAs($superAdmin);
        $this->postJson('/api/v1/drafting-requests/' . $requestId . '/approve', ['send_authorized' => true])->assertOk();

        Sanctum::actingAs($this->other);
        $this->postJson("/api/v1/memos/{$memoId}/send", ['recipient_ids' => [$this->recipient->id]])->assertOk();

        $memo = Memo::findOrFail($memoId);
        $this->assertSame($superAdmin->id, $memo->created_by);
        $this->assertSame($superAdmin->name, $memo->document->template_data['from_name']);
        $this->assertSame($superAdmin->name, $memo->document->template_data['signature_name']);
        $this->assertSame($superAdmin->staff_no, $memo->document->template_data['from_staff_no']);
        $this->assertNotSame($this->other->name, $memo->document->template_data['from_name']);
    }

    private function orgAccount(string $scopeType, int $scopeId, string $email): User
    {
        return User::forceCreate([
            'staff_no' => null,
            'name' => ucfirst($scopeType) . ' Office',
            'email' => $email,
            'password' => 'password123',
            'unit_id' => $scopeType === 'unit' ? $scopeId : null,
            'role' => 'org_account',
            'account_scope_type' => $scopeType,
            'account_scope_id' => $scopeId,
            'is_active' => true,
            'must_change_password' => false,
        ]);
    }

    public function test_unit_login_assigns_drafting_within_its_unit_and_keeps_org_identity(): void
    {
        $account = $this->orgAccount('unit', $this->unit->id, 'registry@t.test');
        Sanctum::actingAs($account);
        $requestId = $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->secretary->id])
            ->assertCreated()->json('id');
        // Outside its unit: refused.
        $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->other->id])->assertForbidden();
        // Organization logins are never drafters themselves.
        $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $account->id])->assertStatus(422);
        // The login sees its own assignments.
        $this->assertCount(1, $this->getJson('/api/v1/drafting-requests')->assertOk()->json());

        Sanctum::actingAs($this->secretary);
        $memoId = $this->postJson('/api/v1/memos', [
            'kind' => 'template', 'drafting_request_id' => $requestId, 'subject' => 'Unit login memo', 'routing_type' => 'peer',
            'template' => ['to' => 'Recipient', 'date' => '2026-12-10', 'body' => 'Draft'],
        ])->assertCreated()->json('id');
        $memo = Memo::findOrFail($memoId);
        $this->assertSame($account->id, $memo->created_by);
        $this->assertSame($this->secretary->id, $memo->drafted_by_id);
        $template = $memo->document->template_data;
        $this->assertSame($account->name, $template['from_name']);
        // Organization logins carry no staff number, so the memo prints none.
        $this->assertSame('', $template['from_staff_no']);
        $this->assertSame($account->name, $template['signature']['name']);
        $this->assertSame($this->unit->name, $template['signature']['unit']);
        $this->postJson('/api/v1/drafting-requests/' . $requestId . '/submit')->assertOk();

        Sanctum::actingAs($account);
        $this->postJson('/api/v1/drafting-requests/' . $requestId . '/approve', ['send_authorized' => true])->assertOk();
        Sanctum::actingAs($this->secretary);
        $this->postJson("/api/v1/memos/{$memoId}/send", ['recipient_ids' => [$this->recipient->id]])->assertOk();
    }

    public function test_department_login_assigns_any_drafter_in_its_department_but_not_outside(): void
    {
        $account = $this->orgAccount('department', $this->unit->department_id, 'csc@t.test');
        Sanctum::actingAs($account);
        // Both units belong to the login's department.
        $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->secretary->id])->assertCreated();
        $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $this->other->id])->assertCreated();

        $outsideFaculty = Faculty::create(['name' => 'Other Faculty', 'code' => 'OF']);
        $outsideDepartment = Department::create(['faculty_id' => $outsideFaculty->id, 'name' => 'Out Dept', 'code' => 'OD']);
        $outsideUnit = Unit::create(['department_id' => $outsideDepartment->id, 'name' => 'Out Unit', 'code' => 'OU']);
        $outside = User::forceCreate([
            'staff_no' => 'OUT002', 'name' => 'Outside Drafter', 'email' => 'out2@t.test', 'password' => 'password123',
            'unit_id' => $outsideUnit->id, 'role' => 'staff', 'is_active' => true,
        ]);
        $this->postJson('/api/v1/drafting-requests', ['drafter_id' => $outside->id])->assertForbidden();
    }}
