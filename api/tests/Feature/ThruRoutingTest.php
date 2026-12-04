<?php

namespace Tests\Feature;

use App\Actions\{ForwardMemo, ForwardToNextInChain, SendMemo};
use App\Models\{Department, Faculty, Memo, MemoDocument, MemoRecipient, MemoRoute, StickyNote, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ThruRoutingTest extends TestCase
{
    use RefreshDatabase;

    private User $author;
    private User $thru1;
    private User $thru2;
    private User $to1;
    private User $to2;
    private Faculty $faculty;
    private Department $department;
    private Unit $unit;

    protected function setUp(): void
    {
        parent::setUp();

        $this->faculty = Faculty::create(['name' => 'Faculty of Test', 'code' => 'FT']);
        $this->department = Department::create([
            'faculty_id' => $this->faculty->id,
            'name' => 'Test Department',
            'code' => 'TD'
        ]);
        $this->unit = Unit::create([
            'department_id' => $this->department->id,
            'name' => 'Test Unit',
            'code' => 'TU'
        ]);

        $this->author = $this->createUser('author', 'Author User');
        $this->thru1 = $this->createUser('thru1', 'First THRU');
        $this->thru2 = $this->createUser('thru2', 'Second THRU');
        $this->to1 = $this->createUser('to1', 'First TO');
        $this->to2 = $this->createUser('to2', 'Second TO');
    }

    private function createUser(string $staffNo, string $name): User
    {
        return User::create([
            'staff_no' => $staffNo,
            'name' => $name,
            'email' => $staffNo . '@test.test',
            'password' => bcrypt('password'),
            'unit_id' => $this->unit->id,
            'is_active' => true,
        ]);
    }

    private function createDraftMemo(): Memo
    {
        $memo = Memo::create([
            'uuid' => (string) \Str::uuid(),
            'ref_no' => 'TEST/' . time(),
            'subject' => 'Test Memo',
            'created_by' => $this->author->id,
            'routing_type' => 'peer',
            'status' => 'draft',
        ]);

        MemoDocument::create([
            'memo_id' => $memo->id,
            'storage_path' => 'test.pdf',
            'mime' => 'application/pdf',
            'sha256' => str_repeat('0', 64),
        ]);

        $route = MemoRoute::create([
            'memo_id' => $memo->id,
            'parent_route_id' => null,
            'depth' => 0,
            'path' => '',
            'kind' => 'origin',
            'from_user_id' => $this->author->id,
        ]);
        $route->update(['path' => "/{$route->id}/"]);
        MemoRecipient::create([
            'memo_id' => $memo->id,
            'route_id' => $route->id,
            'user_id' => $this->author->id,
            'recipient_type' => 'author',
            'delivered_at' => now(),
        ]);

        return $memo;
    }

    public function test_send_memo_with_thru_chain_creates_recipients_in_order(): void
    {
        $memo = $this->createDraftMemo();
        $sendMemo = app(SendMemo::class);

        $result = $sendMemo->handle(
            $this->author,
            $memo,
            [$this->to1->id, $this->to2->id],
            [$this->thru1->id, $this->thru2->id]
        );

        $this->assertEquals('sent', $result->status);
        $this->assertEquals([$this->thru1->id, $this->thru2->id], $result->thru_chain);
        $this->assertEquals(0, $result->current_thru_index);

        // Check THRU recipients
        $thru1Recipient = MemoRecipient::where([
            'memo_id' => $memo->id,
            'user_id' => $this->thru1->id,
            'recipient_type' => 'thru',
            'recipient_order' => 0,
        ])->first();

        $this->assertNotNull($thru1Recipient);
        $this->assertNotNull($thru1Recipient->delivered_at);

        $thru2Recipient = MemoRecipient::where([
            'memo_id' => $memo->id,
            'user_id' => $this->thru2->id,
            'recipient_type' => 'thru',
            'recipient_order' => 1,
        ])->first();

        $this->assertNotNull($thru2Recipient);
        $this->assertNull($thru2Recipient->delivered_at);

        // Check TO recipients - should not be delivered yet
        $to1Recipient = MemoRecipient::where([
            'memo_id' => $memo->id,
            'user_id' => $this->to1->id,
            'recipient_type' => 'to',
        ])->first();

        $this->assertNotNull($to1Recipient);
        $this->assertNull($to1Recipient->delivered_at);
    }

    public function test_first_thru_person_can_forward_to_next(): void
    {
        $memo = $this->createDraftMemo();
        $sendMemo = app(SendMemo::class);

        $sendMemo->handle(
            $this->author,
            $memo,
            [$this->to1->id],
            [$this->thru1->id, $this->thru2->id]
        );

        $action = app(ForwardToNextInChain::class);
        $result = $action->handle($this->thru1, $memo->fresh());

        $this->assertEquals('forwarded_to_next', $result['status']);
        $this->assertEquals($this->thru2->id, $result['next_thru_user_id']);

        // Check first THRU person is marked as forwarded
        $thru1Recipient = MemoRecipient::where([
            'memo_id' => $memo->id,
            'user_id' => $this->thru1->id,
            'recipient_type' => 'thru',
        ])->first();

        $this->assertNotNull($thru1Recipient->forwarded_at);

        // Check second THRU person now has delivered_at
        $thru2Recipient = MemoRecipient::where([
            'memo_id' => $memo->id,
            'user_id' => $this->thru2->id,
            'recipient_type' => 'thru',
        ])->first();

        $this->assertNotNull($thru2Recipient->delivered_at);

        // Check memo's current_thru_index is incremented
        $memo->refresh();
        $this->assertEquals(1, $memo->current_thru_index);
    }

    public function test_non_thru_person_cannot_forward(): void
    {
        $memo = $this->createDraftMemo();
        $sendMemo = app(SendMemo::class);

        $sendMemo->handle(
            $this->author,
            $memo,
            [$this->to1->id],
            [$this->thru1->id, $this->thru2->id]
        );

        $action = app(ForwardToNextInChain::class);

        $this->expectException(\Symfony\Component\HttpKernel\Exception\HttpException::class);
        $this->expectExceptionMessage('You are not the current THRU recipient for this memo.');

        $action->handle($this->thru2, $memo->fresh());
    }

    public function test_last_thru_person_forwarding_delivers_to_all_to_recipients(): void
    {
        $memo = $this->createDraftMemo();
        $sendMemo = app(SendMemo::class);

        $sendMemo->handle(
            $this->author,
            $memo,
            [$this->to1->id, $this->to2->id],
            [$this->thru1->id, $this->thru2->id]
        );

        $action = app(ForwardToNextInChain::class);

        // First THRU forwards
        $action->handle($this->thru1, $memo->fresh());

        // Second THRU forwards (should complete chain)
        $result = $action->handle($this->thru2, $memo->fresh());

        $this->assertEquals('chain_completed', $result['status']);
        $this->assertEquals(2, $result['delivered_to_count']);

        // Check memo is marked as completed
        $memo->refresh();
        $this->assertNotNull($memo->thru_completed_at);
        $this->assertEquals(2, $memo->current_thru_index);

        // Check all TO recipients now have delivered_at
        $to1Recipient = MemoRecipient::where([
            'memo_id' => $memo->id,
            'user_id' => $this->to1->id,
            'recipient_type' => 'to',
        ])->first();

        $this->assertNotNull($to1Recipient->delivered_at);

        $to2Recipient = MemoRecipient::where([
            'memo_id' => $memo->id,
            'user_id' => $this->to2->id,
            'recipient_type' => 'to',
        ])->first();

        $this->assertNotNull($to2Recipient->delivered_at);
    }

    public function test_tracking_endpoint_returns_correct_status_at_each_stage(): void
    {
        $memo = $this->createDraftMemo();
        $sendMemo = app(SendMemo::class);

        $sendMemo->handle(
            $this->author,
            $memo,
            [$this->to1->id],
            [$this->thru1->id, $this->thru2->id]
        );

        // Test as author
        Sanctum::actingAs($this->author);
        $response = $this->getJson("/api/v1/memos/{$memo->id}/tracking");

        $response->assertOk();
        $data = $response->json();

        $this->assertTrue($data['memo']['has_thru_chain']);
        $this->assertEquals(0, $data['memo']['current_thru_index']);
        $this->assertNull($data['memo']['thru_completed_at']);

        // Check THRU chain status
        $this->assertCount(2, $data['thru_chain']);
        $this->assertEquals($this->thru1->id, $data['thru_chain'][0]['user']['id']);
        $this->assertNotNull($data['thru_chain'][0]['delivered_at']);
        $this->assertTrue($data['thru_chain'][0]['is_current']);
        $this->assertEquals('pending', $data['thru_chain'][0]['status']);

        $this->assertEquals($this->thru2->id, $data['thru_chain'][1]['user']['id']);
        $this->assertNull($data['thru_chain'][1]['delivered_at']);
        $this->assertFalse($data['thru_chain'][1]['is_current']);
        $this->assertEquals('awaiting', $data['thru_chain'][1]['status']);

        // Check TO recipients status
        $this->assertCount(1, $data['to_recipients']);
        $this->assertNull($data['to_recipients'][0]['delivered_at']);
        $this->assertEquals('pending', $data['to_recipients'][0]['status']);

        // Forward by first THRU and check again
        $action = app(ForwardToNextInChain::class);
        $action->handle($this->thru1, $memo->fresh());

        $response = $this->getJson("/api/v1/memos/{$memo->id}/tracking");
        $data = $response->json();

        $this->assertEquals(1, $data['memo']['current_thru_index']);
        $this->assertNotNull($data['thru_chain'][0]['forwarded_at']);
        $this->assertEquals('forwarded', $data['thru_chain'][0]['status']);
        $this->assertNotNull($data['thru_chain'][1]['delivered_at']);
        $this->assertTrue($data['thru_chain'][1]['is_current']);
        $this->assertEquals('pending', $data['thru_chain'][1]['status']);
    }

    public function test_forward_thru_endpoint_works(): void
    {
        $memo = $this->createDraftMemo();
        $sendMemo = app(SendMemo::class);

        $sendMemo->handle(
            $this->author,
            $memo,
            [$this->to1->id],
            [$this->thru1->id, $this->thru2->id]
        );

        Sanctum::actingAs($this->thru1);
        $response = $this->postJson("/api/v1/memos/{$memo->id}/forward-thru", [
            'include_annotations' => true,
            'note_mode' => 'all',
            'hidden_classifications' => [],
            'rules' => [],
        ]);

        $response->assertOk();
        $data = $response->json();

        $this->assertEquals('forwarded_to_next', $data['data']['status']);
        $this->assertEquals($this->thru2->id, $data['data']['next_thru_user_id']);
    }

    public function test_tracking_requires_recipient_or_author_access(): void
    {
        $memo = $this->createDraftMemo();
        $sendMemo = app(SendMemo::class);

        $sendMemo->handle(
            $this->author,
            $memo,
            [$this->to1->id],
            [$this->thru1->id]
        );

        $outsider = $this->createUser('outsider', 'Outsider User');

        Sanctum::actingAs($outsider);
        $response = $this->getJson("/api/v1/memos/{$memo->id}/tracking");

        $response->assertForbidden();
    }

    public function test_thru_forward_applies_per_hop_note_visibility(): void
    {
        $memo = $this->createDraftMemo();
        $origin = MemoRoute::where('memo_id', $memo->id)->where('kind', 'origin')->firstOrFail();
        $note = StickyNote::create([
            'memo_id' => $memo->id,
            'origin_route_id' => $origin->id,
            'author_id' => $this->author->id,
            'page_number' => 1,
            'x' => 0.2,
            'y' => 0.2,
            'body' => 'Only the first approver should see this.',
            'classification' => 'standard',
            'visibility_scope' => 'chain',
        ]);
        app(SendMemo::class)->handle(
            $this->author,
            $memo,
            [$this->to1->id],
            [$this->thru1->id, $this->thru2->id]
        );

        Sanctum::actingAs($this->thru1);
        $this->getJson("/api/v1/memos/{$memo->id}")
            ->assertOk()
            ->assertJsonFragment(['body' => 'Only the first approver should see this.']);

        $this->postJson("/api/v1/memos/{$memo->id}/forward-thru", [
            'include_annotations' => true,
            'note_mode' => 'all',
            'hidden_classifications' => [],
            'rules' => [[
                'target_type' => 'sticky_note',
                'target_id' => $note->id,
                'effect' => 'exclude',
            ]],
        ])->assertOk();

        Sanctum::actingAs($this->thru2);
        $this->getJson("/api/v1/memos/{$memo->id}")
            ->assertOk()
            ->assertJsonMissing(['body' => 'Only the first approver should see this.']);
    }

    public function test_final_recipient_cannot_view_or_track_memo_until_thru_chain_completes(): void
    {
        $memo = $this->createDraftMemo();
        app(SendMemo::class)->handle(
            $this->author,
            $memo,
            [$this->to1->id],
            [$this->thru1->id, $this->thru2->id]
        );

        Sanctum::actingAs($this->to1);
        $this->getJson("/api/v1/memos/{$memo->id}")->assertNotFound();
        $this->getJson("/api/v1/memos/{$memo->id}/tracking")->assertForbidden();

        $action = app(ForwardToNextInChain::class);
        $action->handle($this->thru1, $memo->fresh());
        $action->handle($this->thru2, $memo->fresh());

        $this->getJson("/api/v1/memos/{$memo->id}")->assertOk();
        $this->assertDatabaseHas('memo_recipients', [
            'memo_id' => $memo->id,
            'user_id' => $this->to1->id,
            'recipient_type' => 'to',
        ]);
        $this->assertNotNull(MemoRecipient::where('memo_id', $memo->id)
            ->where('user_id', $this->to1->id)
            ->where('recipient_type', 'to')
            ->value('read_at'));
    }

    public function test_forwarding_back_to_author_appears_in_inbox_and_forwarder_sent_box(): void
    {
        $memo = $this->createDraftMemo();
        app(SendMemo::class)->handle($this->author, $memo, [$this->to1->id], []);

        Sanctum::actingAs($this->author);
        $this->getJson('/api/v1/memos?box=inbox')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/memos/unread-count')->assertJsonPath('count', 0);

        Sanctum::actingAs($this->to1);
        app(ForwardMemo::class)->handle($this->to1, $memo->fresh(), [
            'recipient_ids' => [$this->author->id],
            'include_annotations' => true,
            'note_mode' => 'all',
        ]);
        $this->getJson('/api/v1/memos?box=sent')
            ->assertJsonPath('data.0.id', $memo->id)
            ->assertJsonPath('data.0.subject', $memo->subject)
            ->assertJsonPath('data.0.delivery_report.0.user_id', $this->author->id)
            ->assertJsonPath('data.0.delivery_report.0.read_at', null);

        Sanctum::actingAs($this->author);
        $this->getJson('/api/v1/memos?box=inbox')
            ->assertJsonPath('data.0.id', $memo->id)
            ->assertJsonPath('data.0.unread', true);
        $this->getJson('/api/v1/memos/unread-count')->assertJsonPath('count', 1);
        $this->getJson("/api/v1/memos/{$memo->id}")->assertOk();
        $this->getJson('/api/v1/memos/unread-count')->assertJsonPath('count', 0);
        $this->getJson('/api/v1/memos?box=inbox')->assertJsonPath('data.0.unread', false);
        Sanctum::actingAs($this->to1);
        $this->assertNotNull($this->getJson('/api/v1/memos?box=sent')->json('data.0.delivery_report.0.read_at'));
    }

    public function test_thru_forward_is_listed_in_forwarders_sent_box(): void
    {
        $memo = $this->createDraftMemo();
        app(SendMemo::class)->handle($this->author, $memo, [$this->to1->id], [$this->thru1->id]);
        app(ForwardToNextInChain::class)->handle($this->thru1, $memo->fresh());

        Sanctum::actingAs($this->thru1);
        $this->getJson('/api/v1/memos?box=sent')
            ->assertJsonPath('data.0.id', $memo->id)
            ->assertJsonPath('data.0.delivery_report.0.user_id', $this->to1->id);

        Sanctum::actingAs($this->author);
        $report = $this->getJson('/api/v1/memos?box=sent')->assertOk()->json('data.0.delivery_report');
        $this->assertEqualsCanonicalizing([$this->thru1->id, $this->to1->id], array_column($report, 'user_id'));
        $this->assertNotNull(collect($report)->firstWhere('user_id', $this->to1->id)['delivered_at']);
    }

    public function test_addressed_to_is_saved_and_only_the_author_can_update_it(): void
    {
        $memo = $this->createDraftMemo();
        app(SendMemo::class)->handle($this->author, $memo, [$this->to1->id], []);
        Sanctum::actingAs($this->to1);
        $data = ['page_number' => 1, 'x' => 0.2, 'y' => 0.2, 'body' => 'Please review.'];

        $noteId = $this->postJson("/api/v1/memos/{$memo->id}/notes", $data)->assertCreated()->json('id');
        $minuteId = $this->postJson("/api/v1/memos/{$memo->id}/minutes", $data)->assertCreated()->json('id');
        $this->patchJson("/api/v1/notes/{$noteId}", ['addressed_to' => 'The Registrar'])->assertOk();
        $this->patchJson("/api/v1/minutes/{$minuteId}", ['addressed_to' => 'The Director'])->assertOk();
        $this->getJson("/api/v1/memos/{$memo->id}")
            ->assertJsonFragment(['addressed_to' => 'The Registrar'])
            ->assertJsonFragment(['addressed_to' => 'The Director']);

        Sanctum::actingAs($this->author);
        $this->patchJson("/api/v1/notes/{$noteId}", ['addressed_to' => 'Changed'])->assertForbidden();
        $this->patchJson("/api/v1/minutes/{$minuteId}", ['addressed_to' => 'Changed'])->assertForbidden();
    }
}
