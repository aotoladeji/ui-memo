<?php

namespace Tests\Feature;

use App\Models\{Faculty, Department, Memo, MemoDistributionTarget, MemoRecipient, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MemoDistributionTest extends TestCase
{
    use RefreshDatabase;

    private Faculty $faculty;
    private Unit $unit;
    private Unit $otherUnit;
    private Unit $distributionUnit;
    private User $author;
    private User $visible;
    private User $cc;
    private User $unitMember;
    private User $hidden;
    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->faculty = Faculty::create(['name' => 'Faculty of Science', 'code' => 'SCI']);
        $dept = Department::create(['faculty_id' => $this->faculty->id, 'name' => 'Computer Science', 'code' => 'CSC']);
        $otherDept = Department::create(['faculty_id' => $this->faculty->id, 'name' => 'Physics', 'code' => 'PHY']);
        $registryFaculty = Faculty::create(['name' => 'Administration', 'code' => 'ADMIN']);
        $registryDept = Department::create(['faculty_id' => $registryFaculty->id, 'name' => 'Registry', 'code' => 'REG']);
        $this->unit = Unit::create(['department_id' => $dept->id, 'name' => 'ICT Unit', 'code' => 'ICT']);
        $this->otherUnit = Unit::create(['department_id' => $otherDept->id, 'name' => 'Physics Unit', 'code' => 'PHY']);
        $distributionUnit = Unit::create(['department_id' => $registryDept->id, 'name' => 'Registry Unit', 'code' => 'REG']);
        $this->distributionUnit = $distributionUnit;

        $mk = fn (string $no, string $name, ?Unit $unit = null, string $role = 'staff') => User::forceCreate([
            'staff_no' => $no,
            'name' => $name,
            'email' => strtolower($no) . '@ui.edu.ng',
            'password' => 'password123',
            'unit_id' => $unit?->id,
            'role' => $role,
            'is_active' => true,
        ]);

        $this->author = $mk('ST001', 'Author User', $this->unit);
        $this->visible = $mk('ST002', 'Visible Recipient', $this->unit);
        $this->cc = $mk('ST003', 'Carbon Copy', $this->unit);
        $this->unitMember = $mk('ST004', 'Distribution Member', $distributionUnit);
        $this->hidden = $mk('ST005', 'Hidden Member', $this->otherUnit);
        $this->superAdmin = $mk('SA001', 'Super Admin', null, 'super_admin');
    }

    private function createDraft(): Memo
    {
        Sanctum::actingAs($this->author);
        $id = $this->postJson('/api/v1/memos', [
            'kind' => 'template',
            'subject' => 'Distribution memo',
            'routing_type' => 'peer',
            'template' => ['to' => 'All Concerned', 'date' => '2026-06-25', 'body' => 'Body'],
        ])->assertCreated()->json('id');

        return Memo::findOrFail($id);
    }

    private function sendWithDistribution(Memo $memo): void
    {
        Sanctum::actingAs($this->author);
        $this->postJson("/api/v1/memos/{$memo->id}/send", [
            'recipient_ids' => [$this->visible->id],
            'cc_user_ids' => [$this->cc->id],
            'distribution' => [
                ['target_type' => 'unit', 'target_id' => $this->distributionUnit->id, 'hidden' => false],
                ['target_type' => 'user', 'target_id' => $this->hidden->id, 'hidden' => true],
            ],
        ])->assertOk();
    }

    public function test_send_delivers_to_cc_and_distribution_and_persists_labels(): void
    {
        $memo = $this->createDraft();
        $this->sendWithDistribution($memo);

        $this->assertDatabaseHas('memo_recipients', [
            'memo_id' => $memo->id, 'user_id' => $this->cc->id, 'recipient_type' => 'cc',
        ]);
        $this->assertDatabaseHas('memo_recipients', [
            'memo_id' => $memo->id, 'user_id' => $this->unitMember->id, 'recipient_type' => 'distribution',
        ]);
        $this->assertDatabaseHas('memo_recipients', [
            'memo_id' => $memo->id, 'user_id' => $this->hidden->id,
            'recipient_type' => 'distribution', 'is_hidden_recipient' => true,
        ]);

        $targets = MemoDistributionTarget::where('memo_id', $memo->id)->orderBy('sort_order')->get();
        $this->assertCount(2, $targets);
        $this->assertSame('Registry Unit', $targets[0]->label);
        $this->assertFalse($targets[0]->hidden);
        $this->assertSame('Hidden Member', $targets[1]->label);
        $this->assertTrue($targets[1]->hidden);

        // CC is a real delivery, not just a printed line.
        Sanctum::actingAs($this->cc);
        $this->getJson("/api/v1/memos/{$memo->id}")->assertOk();
    }

    public function test_regular_recipient_never_sees_hidden_target_while_sender_and_super_admin_do(): void
    {
        $memo = $this->createDraft();
        $this->sendWithDistribution($memo);

        Sanctum::actingAs($this->visible);
        $visibleView = $this->getJson("/api/v1/memos/{$memo->id}")->assertOk()->json();
        $this->assertSame(['Registry Unit'], collect($visibleView['distribution'])->pluck('label')->all());
        $this->assertSame(['Carbon Copy'], collect($visibleView['cc_recipients'])->pluck('name')->all());

        // A hidden member still sees the visible distribution list and CC, never their own hidden entry.
        Sanctum::actingAs($this->hidden);
        $hiddenView = $this->getJson("/api/v1/memos/{$memo->id}")->assertOk()->json();
        $this->assertSame(['Registry Unit'], collect($hiddenView['distribution'])->pluck('label')->all());
        $this->assertSame(['Carbon Copy'], collect($hiddenView['cc_recipients'])->pluck('name')->all());

        Sanctum::actingAs($this->author);
        $authorView = $this->getJson("/api/v1/memos/{$memo->id}")->assertOk()->json();
        $this->assertSame(['Registry Unit', 'Hidden Member'], collect($authorView['distribution'])->pluck('label')->all());
        $this->assertSame([false, true], collect($authorView['distribution'])->pluck('hidden')->all());

        Sanctum::actingAs($this->superAdmin);
        $auditView = $this->getJson("/api/v1/memos/{$memo->id}")->assertOk()->json();
        $this->assertSame(['Registry Unit', 'Hidden Member'], collect($auditView['distribution'])->pluck('label')->all());
    }

    public function test_tracking_filters_hidden_members_for_recipients_but_not_sender(): void
    {
        $memo = $this->createDraft();
        $this->sendWithDistribution($memo);

        Sanctum::actingAs($this->visible);
        $tracking = $this->getJson("/api/v1/memos/{$memo->id}/tracking")->assertOk()->json();
        $this->assertSame(['Registry Unit'], collect($tracking['distribution'])->pluck('label')->all());
        $this->assertSame(['Distribution Member'], collect($tracking['distribution_recipients'])->pluck('user.name')->all());
        $this->assertSame(['Carbon Copy'], collect($tracking['cc_recipients'])->pluck('user.name')->all());

        Sanctum::actingAs($this->author);
        $senderTracking = $this->getJson("/api/v1/memos/{$memo->id}/tracking")->assertOk()->json();
        $names = collect($senderTracking['distribution_recipients'])->pluck('user.name')->all();
        $this->assertContains('Distribution Member', $names);
        $this->assertContains('Hidden Member', $names);
        $this->assertTrue(collect($senderTracking['distribution_recipients'])->firstWhere('user.name', 'Hidden Member')['hidden']);

        Sanctum::actingAs($this->superAdmin);
        $adminTracking = $this->getJson("/api/v1/memos/{$memo->id}/tracking")->assertOk()->json();
        $this->assertContains('Hidden Member', collect($adminTracking['distribution_recipients'])->pluck('user.name')->all());
    }

    public function test_visible_distribution_membership_wins_over_hidden_overlap(): void
    {
        $memo = $this->createDraft();
        Sanctum::actingAs($this->author);
        $this->postJson("/api/v1/memos/{$memo->id}/send", [
            'recipient_ids' => [$this->visible->id],
            'distribution' => [
                ['target_type' => 'user', 'target_id' => $this->hidden->id, 'hidden' => true],
                ['target_type' => 'unit', 'target_id' => $this->otherUnit->id, 'hidden' => false],
            ],
        ])->assertOk();

        $this->assertDatabaseHas('memo_recipients', [
            'memo_id' => $memo->id, 'user_id' => $this->hidden->id,
            'recipient_type' => 'distribution', 'is_hidden_recipient' => false,
        ]);
    }

    public function test_thru_chain_preserves_cc_and_hidden_distribution_until_completion(): void
    {
        $thru1 = User::forceCreate([
            'staff_no' => 'AP001', 'name' => 'Approver One', 'email' => 'ap001@ui.edu.ng',
            'password' => 'password123', 'unit_id' => $this->unit->id, 'is_active' => true,
        ]);
        $thru2 = User::forceCreate([
            'staff_no' => 'AP002', 'name' => 'Approver Two', 'email' => 'ap002@ui.edu.ng',
            'password' => 'password123', 'unit_id' => $this->unit->id, 'is_active' => true,
        ]);

        $memo = $this->createDraft();
        Sanctum::actingAs($this->author);
        $this->postJson("/api/v1/memos/{$memo->id}/send", [
            'recipient_ids' => [$this->visible->id],
            'thru_user_ids' => [$thru1->id, $thru2->id],
            'cc_user_ids' => [$this->cc->id],
            'distribution' => [
                ['target_type' => 'unit', 'target_id' => $this->distributionUnit->id, 'hidden' => false],
                ['target_type' => 'user', 'target_id' => $this->hidden->id, 'hidden' => true],
            ],
        ])->assertOk();

        // Nothing final is delivered while the chain is in progress.
        $this->assertSame(1, MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->cc->id)->whereNull('delivered_at')->count());
        $this->assertSame(1, MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->hidden->id)->where('recipient_type', 'distribution')->where('is_hidden_recipient', true)->whereNull('delivered_at')->count());

        app(\App\Actions\ForwardToNextInChain::class)->handle($thru1, $memo->fresh());
        app(\App\Actions\ForwardToNextInChain::class)->handle($thru2, $memo->fresh());

        $memo->refresh();
        $this->assertNotNull($memo->thru_completed_at);
        $this->assertSame('cc', MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->cc->id)->value('recipient_type'));
        $this->assertNotNull(MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->cc->id)->value('delivered_at'));
        $this->assertSame(1, MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->hidden->id)->where('recipient_type', 'distribution')->where('is_hidden_recipient', true)->whereNotNull('delivered_at')->count());

        Sanctum::actingAs($this->visible);
        $view = $this->getJson("/api/v1/memos/{$memo->id}")->assertOk()->json();
        $this->assertSame(['Registry Unit'], collect($view['distribution'])->pluck('label')->all());
    }

    public function test_recipient_type_is_not_duplicated_when_explicit_and_distribution_overlap(): void
    {
        $memo = $this->createDraft();
        Sanctum::actingAs($this->author);
        $this->postJson("/api/v1/memos/{$memo->id}/send", [
            'recipient_ids' => [$this->visible->id],
            'cc_user_ids' => [$this->cc->id],
            'distribution' => [
                ['target_type' => 'user', 'target_id' => $this->visible->id, 'hidden' => false],
                ['target_type' => 'user', 'target_id' => $this->cc->id, 'hidden' => false],
            ],
        ])->assertOk();

        $this->assertSame(1, MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->visible->id)->count());
        $this->assertSame('to', MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->visible->id)->value('recipient_type'));
        $this->assertSame(1, MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->cc->id)->count());
        $this->assertSame('cc', MemoRecipient::where('memo_id', $memo->id)->where('user_id', $this->cc->id)->value('recipient_type'));
    }
}
