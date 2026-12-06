<?php

namespace Tests\Feature;

use App\Models\{Department, Faculty, Memo, MemoDocument, MemoRecipient, MemoRoute, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MemoPaginationTest extends TestCase
{
    use RefreshDatabase;

    private User $sender;
    private User $receiver;

    protected function setUp(): void
    {
        parent::setUp();

        $f = Faculty::create(['name' => 'Science', 'code' => 'SCI']);
        $d = Department::create(['faculty_id' => $f->id, 'name' => 'CSC', 'code' => 'CSC']);
        $u = Unit::create(['department_id' => $d->id, 'name' => 'ICT', 'code' => 'ICT']);

        $this->sender = User::forceCreate([
            'staff_no' => 'ST001',
            'name' => 'Sender',
            'email' => 'sender@ui.edu.ng',
            'password' => 'password123',
            'unit_id' => $u->id,
            'role' => 'staff',
            'is_active' => true,
        ]);

        $this->receiver = User::forceCreate([
            'staff_no' => 'ST002',
            'name' => 'Receiver',
            'email' => 'receiver@ui.edu.ng',
            'password' => 'password123',
            'unit_id' => $u->id,
            'role' => 'staff',
            'is_active' => true,
        ]);
    }

    private function seedMemo(string $subject, string $status, ?User $to = null): Memo
    {
        $memo = Memo::create([
            'uuid' => (string) \Str::uuid(),
            'ref_no' => 'UI/ICT/2026/' . \Str::random(8),
            'subject' => $subject,
            'created_by' => $this->sender->id,
            'origin_unit_id' => $this->sender->unit_id,
            'routing_type' => 'peer',
            'status' => $status,
            'sent_at' => $status === 'sent' ? now() : null,
        ]);

        MemoDocument::create([
            'memo_id' => $memo->id,
            'kind' => 'template',
            'mime' => 'application/json',
            'page_count' => 1,
            'template_data' => ['to' => 'Receiver', 'date' => '2026-06-25', 'body' => 'Body'],
        ]);

        $route = MemoRoute::create([
            'memo_id' => $memo->id,
            'depth' => 0,
            'path' => '',
            'kind' => 'origin',
            'from_user_id' => $this->sender->id,
        ]);
        $route->update(['path' => "/{$route->id}/"]);

        MemoRecipient::create([
            'memo_id' => $memo->id,
            'route_id' => $route->id,
            'user_id' => $this->sender->id,
            'recipient_type' => 'author',
        ]);

        if ($to) {
            MemoRecipient::create([
                'memo_id' => $memo->id,
                'route_id' => $route->id,
                'user_id' => $to->id,
                'recipient_type' => 'to',
            ]);
        }

        return $memo;
    }

    public function test_pagination_page_boundaries_max_per_page_and_empty_results(): void
    {
        // Empty boxes initially
        Sanctum::actingAs($this->receiver);
        $empty = $this->getJson('/api/v1/memos?box=inbox')->assertOk();
        $this->assertSame([], $empty->json('data'));
        $this->assertSame(0, $empty->json('meta.total'));
        $this->assertSame(1, $empty->json('meta.last_page'));
        $this->assertSame(20, $empty->json('meta.per_page'));

        // Seed 12 sent memos (received by receiver) and 7 drafts
        for ($i = 1; $i <= 12; $i++) {
            $this->seedMemo("Sent Memo {$i}", 'sent', $this->receiver);
        }
        for ($i = 1; $i <= 7; $i++) {
            $this->seedMemo("Draft Memo {$i}", 'draft');
        }

        // Inbox pages with per_page=5 -> 5, 5, 2
        Sanctum::actingAs($this->receiver);
        $p1 = $this->getJson('/api/v1/memos?box=inbox&page=1&per_page=5')->assertOk();
        $this->assertCount(5, $p1->json('data'));
        $this->assertSame(12, $p1->json('meta.total'));
        $this->assertSame(3, $p1->json('meta.last_page'));
        $this->assertSame('Sent Memo 12', $p1->json('data.0.subject'));

        $p3 = $this->getJson('/api/v1/memos?box=inbox&page=3&per_page=5')->assertOk();
        $this->assertCount(2, $p3->json('data'));
        $this->assertSame('Sent Memo 2', $p3->json('data.0.subject'));
        $this->assertSame('Sent Memo 1', $p3->json('data.1.subject'));

        // Out-of-bounds page returns empty data with accurate meta
        $p4 = $this->getJson('/api/v1/memos?box=inbox&page=4&per_page=5')->assertOk();
        $this->assertSame([], $p4->json('data'));
        $this->assertSame(12, $p4->json('meta.total'));

        // Sent and drafts pagination
        Sanctum::actingAs($this->sender);
        $sentP2 = $this->getJson('/api/v1/memos?box=sent&page=2&per_page=10')->assertOk();
        $this->assertCount(2, $sentP2->json('data'));
        $this->assertSame(12, $sentP2->json('meta.total'));

        $draftsP2 = $this->getJson('/api/v1/memos?box=drafts&page=2&per_page=5')->assertOk();
        $this->assertCount(2, $draftsP2->json('data'));
        $this->assertSame(7, $draftsP2->json('meta.total'));

        // Oversized per_page is clamped to 100; invalid per_page=0 is rejected
        $clamped = $this->getJson('/api/v1/memos?box=sent&per_page=500')->assertOk();
        $this->assertSame(100, $clamped->json('meta.per_page'));
        $this->getJson('/api/v1/memos?box=sent&per_page=0')->assertStatus(422);
    }

    public function test_unread_state_is_preserved_accurately_across_pages(): void
    {
        $memos = [];
        for ($i = 1; $i <= 6; $i++) {
            $memos[$i] = $this->seedMemo("Inbox Item {$i}", 'sent', $this->receiver);
        }

        // Page 1 has memos 6,5,4; Page 2 has memos 3,2,1.
        // Receiver reads memo #6 (on page 1) and memo #2 (on page 2).
        Sanctum::actingAs($this->receiver);
        $this->getJson("/api/v1/memos/{$memos[6]->id}")->assertOk();
        $this->getJson("/api/v1/memos/{$memos[2]->id}")->assertOk();

        $page1 = $this->getJson('/api/v1/memos?box=inbox&page=1&per_page=3')->assertOk();
        $this->assertFalse($page1->json('data.0.unread')); // Memo 6
        $this->assertTrue($page1->json('data.1.unread'));  // Memo 5
        $this->assertTrue($page1->json('data.2.unread'));  // Memo 4

        $page2 = $this->getJson('/api/v1/memos?box=inbox&page=2&per_page=3')->assertOk();
        $this->assertTrue($page2->json('data.0.unread'));  // Memo 3
        $this->assertFalse($page2->json('data.1.unread')); // Memo 2
        $this->assertTrue($page2->json('data.2.unread'));  // Memo 1
    }

    public function test_calendar_filters_count_distinct_sent_and_received_memos(): void
    {
        $june = $this->seedMemo('June memo', 'sent', $this->receiver);
        $june->update(['sent_at' => '2026-06-15 10:00:00']);
        $june->recipients()->where('user_id', $this->receiver->id)->update(['delivered_at' => '2026-06-15 10:00:00']);
        $july = $this->seedMemo('July memo', 'sent', $this->receiver);
        $july->update(['sent_at' => '2026-07-01 10:00:00']);
        $july->recipients()->where('user_id', $this->receiver->id)->update(['delivered_at' => '2026-07-01 10:00:00']);

        Sanctum::actingAs($this->sender);
        $this->getJson('/api/v1/memos?box=sent&period=month&date=2026-06-18&user_id='.$this->receiver->id)
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $june->id);
        $this->getJson('/api/v1/memos?box=sent&period=week&date=2026-06-15&unit_id='.$this->receiver->unit_id)
            ->assertOk()->assertJsonPath('meta.total', 1);
        $this->getJson('/api/v1/memos?box=sent&period=year&date=2026-01-01')
            ->assertOk()->assertJsonPath('meta.total', 2);

        Sanctum::actingAs($this->receiver);
        $this->getJson('/api/v1/memos?box=inbox&period=month&date=2026-06-30&user_id='.$this->sender->id)
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $june->id);
        $this->getJson('/api/v1/memos?box=inbox&period=week&date=2026-06-30&unit_id='.$this->sender->unit_id)
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $july->id);
        $this->getJson('/api/v1/memos?box=inbox&period=month')->assertUnprocessable();
        $this->getJson('/api/v1/memos?box=inbox&user_id='.$this->sender->id.'&unit_id='.$this->sender->unit_id)->assertUnprocessable();
    }

    public function test_granted_recipient_can_submit_private_draft_for_author_review(): void
    {
        $memo = $this->seedMemo('Original', 'draft');
        Sanctum::actingAs($this->sender);
        $this->postJson("/api/v1/memos/{$memo->id}/send", [
            'recipient_ids' => [$this->receiver->id],
            'editor_ids' => [$this->receiver->id],
        ])->assertOk();
        $this->getJson('/api/v1/memos?box=sent')->assertJsonPath('data.0.contribution_status', null);

        Sanctum::actingAs($this->receiver);
        $this->getJson('/api/v1/memos?box=inbox')->assertJsonPath('data.0.contribution_status', 'edit');
        $contribution = $this->getJson("/api/v1/memos/{$memo->id}/contributions")->assertOk()->json('0.id');
        $changes = ['subject' => 'Proposed subject', 'body' => 'Secretary draft', 'submit' => false];
        $this->putJson("/api/v1/memos/{$memo->id}/contributions/{$contribution}", $changes)->assertOk();

        Sanctum::actingAs($this->sender);
        $this->getJson("/api/v1/memos/{$memo->id}/contributions")->assertJsonPath('0.body', null);
        $this->postJson("/api/v1/memos/{$memo->id}/contributions/{$contribution}/accept", [
            'subject' => 'Review', 'body' => 'Review', 'page_count' => 1, 'page_dims' => [['w' => 595, 'h' => 842]],
        ])->assertStatus(409);

        Sanctum::actingAs($this->receiver);
        $this->putJson("/api/v1/memos/{$memo->id}/contributions/{$contribution}", [...$changes, 'submit' => true])->assertOk();
        $this->putJson("/api/v1/memos/{$memo->id}/contributions/{$contribution}", $changes)->assertStatus(409);

        Sanctum::actingAs($this->sender);
        $this->getJson('/api/v1/memos?box=sent')->assertJsonPath('data.0.contribution_status', 'review');
        $this->getJson("/api/v1/memos/{$memo->id}/contributions")->assertJsonPath('0.body', 'Secretary draft');
        $result = $this->postJson("/api/v1/memos/{$memo->id}/contributions/{$contribution}/accept", [
            'subject' => 'Final subject', 'body' => 'Fine tuned', 'page_count' => 1, 'page_dims' => [['w' => 595, 'h' => 842]],
        ])->assertCreated();
        $revised = Memo::findOrFail($result->json('id'));
        $this->assertSame('draft', $revised->status);
        $this->assertSame($this->sender->id, $revised->created_by);
        $this->assertSame('Fine tuned', $revised->document->template_data['body']);
        $this->assertSame('Body', $memo->fresh()->document->template_data['body']);
        $this->assertSame('Original', $memo->fresh()->subject);
        $this->postJson("/api/v1/memos/{$memo->id}/contributions/{$contribution}/accept", [
            'subject' => 'Again', 'body' => 'Again', 'page_count' => 1, 'page_dims' => [['w' => 595, 'h' => 842]],
        ])->assertStatus(409);
    }

    public function test_editing_requires_explicit_grant_and_a_delivered_memo(): void
    {
        $memo = $this->seedMemo('No permission', 'draft');
        Sanctum::actingAs($this->sender);
        $this->postJson("/api/v1/memos/{$memo->id}/send", [
            'recipient_ids' => [$this->receiver->id],
            'editor_ids' => [$this->sender->id],
        ])->assertUnprocessable();
        $this->postJson("/api/v1/memos/{$memo->id}/send", ['recipient_ids' => [$this->receiver->id]])->assertOk();
        Sanctum::actingAs($this->receiver);
        $this->getJson("/api/v1/memos/{$memo->id}/contributions")->assertOk()->assertExactJson([]);
        $this->patchJson("/api/v1/memos/{$memo->id}/template", ['subject' => 'Unauthorized'])->assertForbidden();

        $other = $this->seedMemo('Pending delivery', 'draft');
        Sanctum::actingAs($this->sender);
        $approver = User::forceCreate([
            'staff_no' => 'ST003', 'name' => 'Approver', 'email' => 'approver@ui.edu.ng',
            'password' => 'password123', 'unit_id' => $this->sender->unit_id, 'role' => 'staff', 'is_active' => true,
        ]);
        $this->postJson("/api/v1/memos/{$other->id}/send", [
            'recipient_ids' => [$this->receiver->id], 'thru_user_ids' => [$approver->id], 'editor_ids' => [$this->receiver->id],
        ])->assertOk();
        Sanctum::actingAs($this->receiver);
        $this->getJson("/api/v1/memos/{$other->id}/contributions")->assertNotFound();
    }

    public function test_forwarded_template_can_be_granted_and_returned_to_the_forwarder(): void
    {
        $memo = $this->seedMemo('Forwarded memo', 'sent', $this->receiver);
        $editor = User::forceCreate([
            'staff_no' => 'ST004', 'name' => 'Editor', 'email' => 'editor@ui.edu.ng',
            'password' => 'password123', 'unit_id' => $this->sender->unit_id, 'role' => 'staff', 'is_active' => true,
        ]);
        Sanctum::actingAs($this->receiver);
        $forward = $this->postJson("/api/v1/memos/{$memo->id}/forward", [
            'recipient_ids' => [$editor->id], 'editor_ids' => [$editor->id],
            'include_annotations' => true, 'note_mode' => 'all',
        ])->assertCreated();
        $this->assertNotNull($forward->json('forward_id'));

        Sanctum::actingAs($editor);
        $id = $this->getJson("/api/v1/memos/{$memo->id}/contributions")->assertOk()->json('0.id');
        $this->putJson("/api/v1/memos/{$memo->id}/contributions/{$id}", [
            'subject' => 'Forwarded revision', 'body' => 'Contribution', 'submit' => true,
        ])->assertOk();
        Sanctum::actingAs($this->sender);
        $this->getJson("/api/v1/memos/{$memo->id}/contributions")->assertExactJson([]);
        Sanctum::actingAs($this->receiver);
        $response = $this->postJson("/api/v1/memos/{$memo->id}/contributions/{$id}/accept", [
            'subject' => 'Forwarded revision', 'body' => 'Fine tuned', 'page_count' => 1,
            'page_dims' => [['w' => 595, 'h' => 842]],
        ])->assertCreated();
        $draft = Memo::findOrFail($response->json('id'));
        $this->assertSame($this->receiver->id, $draft->created_by);
        $this->assertSame($this->receiver->name, $draft->document->template_data['from_name']);
        $this->assertSame('Body', $memo->fresh()->document->template_data['body']);
    }

    public function test_permission_cannot_be_used_by_another_recipient_or_for_an_uploaded_file(): void
    {
        $other = User::forceCreate([
            'staff_no' => 'ST005', 'name' => 'Other', 'email' => 'other@ui.edu.ng',
            'password' => 'password123', 'unit_id' => $this->sender->unit_id, 'role' => 'staff', 'is_active' => true,
        ]);
        $memo = $this->seedMemo('Private contribution', 'draft');
        Sanctum::actingAs($this->sender);
        $this->postJson("/api/v1/memos/{$memo->id}/send", [
            'recipient_ids' => [$this->receiver->id, $other->id], 'editor_ids' => [$this->receiver->id],
        ])->assertOk();
        $id = $memo->contributions()->firstOrFail()->id;
        Sanctum::actingAs($other);
        $this->getJson("/api/v1/memos/{$memo->id}/contributions")->assertExactJson([]);
        $this->putJson("/api/v1/memos/{$memo->id}/contributions/{$id}", [
            'subject' => 'Spoof', 'body' => 'Spoof', 'submit' => true,
        ])->assertNotFound();

        $file = $this->seedMemo('Uploaded file', 'draft');
        $file->document->update(['kind' => 'file']);
        Sanctum::actingAs($this->sender);
        $this->postJson("/api/v1/memos/{$file->id}/send", [
            'recipient_ids' => [$this->receiver->id], 'editor_ids' => [$this->receiver->id],
        ])->assertUnprocessable();
        $this->assertSame('draft', $file->fresh()->status);
    }

    public function test_sent_filter_matches_recipient_and_date_on_the_same_route(): void
    {
        $memo = $this->seedMemo('Multiple sends', 'sent', $this->receiver);
        $memo->update(['sent_at' => '2026-06-15 10:00:00']);
        $other = User::forceCreate([
            'staff_no' => 'ST006', 'name' => 'Other', 'email' => 'other2@ui.edu.ng',
            'password' => 'password123', 'unit_id' => $this->sender->unit_id, 'role' => 'staff', 'is_active' => true,
        ]);
        $origin = $memo->routes()->where('kind', 'origin')->firstOrFail();
        $forward = MemoRoute::create([
            'memo_id' => $memo->id, 'parent_route_id' => $origin->id, 'depth' => 1,
            'path' => '/1/2/', 'kind' => 'forward', 'from_user_id' => $this->sender->id,
            'created_at' => '2026-07-15 10:00:00',
        ]);
        MemoRecipient::create(['memo_id' => $memo->id, 'route_id' => $forward->id, 'user_id' => $other->id, 'recipient_type' => 'to']);
        Sanctum::actingAs($this->sender);
        $this->getJson('/api/v1/memos?box=sent&period=month&date=2026-06-15&user_id='.$other->id)
            ->assertOk()->assertJsonPath('meta.total', 0);
        $this->getJson('/api/v1/memos?box=sent&period=month&date=2026-07-15&user_id='.$other->id)
            ->assertOk()->assertJsonPath('meta.total', 1);
        $this->getJson('/api/v1/memos?box=sent&period=year&date=2026-01-01')
            ->assertOk()->assertJsonPath('meta.total', 1);
    }
}
