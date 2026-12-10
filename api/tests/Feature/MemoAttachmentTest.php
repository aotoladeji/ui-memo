<?php

namespace Tests\Feature;

use App\Models\{Department, Faculty, Memo, MemoRecipient, MemoRoute, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MemoAttachmentTest extends TestCase
{
    use RefreshDatabase;

    private User $author;
    private User $recipient;
    private User $other;
    private Memo $memo;
    private MemoRoute $origin;

    protected function setUp(): void
    {
        parent::setUp();

        $faculty = Faculty::create(['name' => 'F', 'code' => 'F']);
        $department = Department::create(['faculty_id' => $faculty->id, 'name' => 'D', 'code' => 'D']);
        $unit = Unit::create(['department_id' => $department->id, 'name' => 'U', 'code' => 'U']);

        $mk = fn (string $no) => tap(new User([
            'staff_no' => $no,
            'name' => $no,
            'email' => strtolower($no) . '@t.test',
            'password' => 'password123',
            'unit_id' => $unit->id,
            'role' => 'staff',
            'is_active' => true,
        ]), fn ($user) => $user->save());

        $this->author = $mk('AUTH');
        $this->recipient = $mk('RECIP');
        $this->other = $mk('OTHER');

        $this->memo = Memo::create([
            'uuid' => (string) \Str::uuid(),
            'ref_no' => 'A/1',
            'subject' => 'With attachment',
            'created_by' => $this->author->id,
            'routing_type' => 'peer',
            'status' => 'draft',
        ]);
        $this->origin = MemoRoute::create([
            'memo_id' => $this->memo->id,
            'depth' => 0,
            'path' => '',
            'kind' => 'origin',
            'from_user_id' => $this->author->id,
        ]);
        $this->origin->update(['path' => "/{$this->origin->id}/"]);
        MemoRecipient::create([
            'memo_id' => $this->memo->id,
            'route_id' => $this->origin->id,
            'user_id' => $this->author->id,
            'recipient_type' => 'author',
            'delivered_at' => now(),
        ]);
    }

    public function test_author_can_attach_documents_and_recipients_can_download_them(): void
    {
        $disk = config('filesystems.memo_disk', 'local');
        Storage::fake($disk);
        Sanctum::actingAs($this->author);

        $response = $this->postJson("/api/v1/memos/{$this->memo->id}/attachments", [
            'document' => UploadedFile::fake()->createWithContent('evidence.txt', 'Supporting document'),
        ])->assertCreated();

        $response->assertJsonPath('name', 'evidence.txt');
        $response->assertJsonPath('mime', 'text/plain');
        $response->assertJsonPath('size', strlen('Supporting document'));
        $attachmentId = $response->json('id');
        $url = "/api/v1/memos/{$this->memo->id}/attachments/{$attachmentId}/file";

        // The same attachment is returned with the memo, not rendered as memo content.
        $this->getJson("/api/v1/memos/{$this->memo->id}?view=sent")
            ->assertOk()
            ->assertJsonPath('attachments.0.name', 'evidence.txt')
            ->assertJsonPath('attachments.0.url', $url);

        // A recipient on the memo can download it; an unrelated user cannot.
        MemoRecipient::create([
            'memo_id' => $this->memo->id,
            'route_id' => $this->origin->id,
            'user_id' => $this->recipient->id,
            'recipient_type' => 'to',
            'delivered_at' => now(),
        ]);
        Sanctum::actingAs($this->recipient);
        $this->get($url)->assertOk();
        Sanctum::actingAs($this->other);
        $this->get($url)->assertNotFound();
    }

    public function test_only_draft_author_can_attach_and_unsupported_documents_are_rejected(): void
    {
        $disk = config('filesystems.memo_disk', 'local');
        Storage::fake($disk);

        Sanctum::actingAs($this->recipient);
        $this->postJson("/api/v1/memos/{$this->memo->id}/attachments", [
            'document' => UploadedFile::fake()->createWithContent('x.txt', 'x'),
        ])->assertForbidden();

        Sanctum::actingAs($this->author);
        $this->memo->update(['status' => 'sent']);
        $this->postJson("/api/v1/memos/{$this->memo->id}/attachments", [
            'document' => UploadedFile::fake()->createWithContent('x.txt', 'x'),
        ])->assertStatus(409);

        $this->memo->update(['status' => 'draft']);
        $this->postJson("/api/v1/memos/{$this->memo->id}/attachments", [
            'document' => UploadedFile::fake()->createWithContent('x.exe', 'x'),
        ])->assertUnprocessable();
    }
}

