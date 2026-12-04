<?php

namespace Tests\Feature;

use App\Actions\{ForwardToNextInChain, SendMemo};
use App\Models\{Department, Faculty, Memo, MemoDocument, MemoRecipient, MemoRoute, Unit, User};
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

        MemoRoute::create([
            'memo_id' => $memo->id,
            'parent_route_id' => null,
            'depth' => 0,
            'path' => '',
            'kind' => 'origin',
            'from_user_id' => $this->author->id,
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
        $response = $this->postJson("/api/v1/memos/{$memo->id}/forward-thru");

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
}
