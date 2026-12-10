<?php

namespace Tests\Feature;

use App\Models\{Department, DocumentActivityLog, DocumentRecipient, DocumentVersion, Faculty, ManagedDocument, Unit, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DocumentControllerTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;
    private User $recipient;
    private User $other;

    protected function setUp(): void
    {
        parent::setUp();

        $faculty = Faculty::create(['name' => 'F', 'code' => 'F']);
        $department = Department::create(['faculty_id' => $faculty->id, 'name' => 'D', 'code' => 'D']);
        $unit = Unit::create(['department_id' => $department->id, 'name' => 'U', 'code' => 'U']);
        $mk = fn (string $no) => User::forceCreate([
            'staff_no' => $no, 'name' => $no, 'email' => strtolower($no) . '@t.test', 'password' => 'password123',
            'unit_id' => $unit->id, 'role' => 'staff', 'is_active' => true,
        ]);
        $this->owner = $mk('OWNER');
        $this->recipient = $mk('RECIP');
        $this->other = $mk('OTHER');
    }

    public function test_create_edit_formatting_sanitize_and_version_change_log(): void
    {
        Sanctum::actingAs($this->owner);
        $id = $this->postJson('/api/v1/documents', [
            'title' => 'Project note',
            'kind' => 'word',
            'content' => '<h1 style="text-align:center">Title</h1><p><strong>Bold</strong><span style="font-family:Arial;font-size:14pt;color:red">Styled</span><script>alert(1)</script></p>',
        ])->assertCreated()->json('id');

        $document = ManagedDocument::findOrFail($id);
        $this->assertStringContainsString('<h1', $document->content);
        $this->assertStringContainsString('text-align:center', $document->content);
        $this->assertStringContainsString('<strong>Bold</strong>', $document->content);
        $this->assertStringContainsString('font-family:Arial', $document->content);
        $this->assertStringNotContainsString('<script', $document->content);
        $this->assertStringNotContainsString('alert(1)', $document->content);
        $this->assertSame(1, $document->version);
        $this->assertDatabaseHas('document_versions', ['document_id' => $id, 'version' => 1]);
        $this->assertDatabaseHas('document_activity_logs', ['document_id' => $id, 'action' => 'created']);

        $this->patchJson("/api/v1/documents/{$id}", [
            'title' => 'Project note revised',
            'content' => $document->content . '<p>A new paragraph.</p>',
        ])->assertOk();

        $document->refresh();
        $this->assertSame(2, $document->version);
        $this->assertSame('Project note revised', $document->title);
        $this->assertDatabaseHas('document_versions', ['document_id' => $id, 'version' => 2]);
        $this->assertDatabaseHas('document_activity_logs', ['document_id' => $id, 'action' => 'title_changed']);
        $this->assertDatabaseHas('document_activity_logs', ['document_id' => $id, 'action' => 'edited']);
        $edit = DocumentActivityLog::where('document_id', $id)->where('action', 'edited')->firstOrFail();
        $this->assertSame(1, $edit->meta['previous_version']);
        $this->assertSame(2, $edit->meta['version']);
        $this->assertStringContainsString('A new paragraph', $edit->meta['new_excerpt']);
        $this->assertSame(2, DocumentVersion::where('document_id', $id)->count());

        // No log/version is created when content does not change.
        $versionCount = DocumentVersion::where('document_id', $id)->count();
        $this->patchJson("/api/v1/documents/{$id}", ['content' => $document->content])->assertOk();
        $this->assertSame($versionCount, DocumentVersion::where('document_id', $id)->count());
    }

    public function test_safe_images_and_shapes_are_preserved_while_unsafe_content_is_removed(): void
    {
        $sanitized = \App\Services\DocumentSanitizer::html(
            '<p>Shapes</p><img src="data:image/png;base64,AAAA" alt="Pixel" onerror="alert(1)" /><svg viewBox="0 0 10 10" onload="alert(1)"><rect x="1" y="1" width="8" height="8" fill="blue"/><script>alert(1)</script></svg><img src="javascript:alert(1)" alt="bad" />'
        );

        $this->assertStringContainsString('<img src="data:image/png;base64,AAAA" alt="Pixel"', $sanitized);
        $this->assertStringContainsString('<svg viewBox="0 0 10 10"', $sanitized);
        $this->assertStringContainsString('<rect x="1" y="1" width="8" height="8" fill="blue"', $sanitized);
        $this->assertStringNotContainsString('onerror', $sanitized);
        $this->assertStringNotContainsString('onload', $sanitized);
        $this->assertStringNotContainsString('<script', $sanitized);
        $this->assertStringNotContainsString('javascript:', $sanitized);
    }

    public function test_read_only_recipient_can_view_track_but_not_edit(): void
    {
        $document = $this->makeDocument();
        Sanctum::actingAs($this->owner);
        $this->postJson("/api/v1/documents/{$document->id}/send", [
            'recipient_ids' => [$this->recipient->id], 'mode' => 'read_only',
        ])->assertOk();

        Sanctum::actingAs($this->recipient);
        $shown = $this->getJson("/api/v1/documents/{$document->id}")->assertOk();
        $shown->assertJsonPath('can_edit', false);
        $shown->assertJsonPath('send_mode', 'read_only');
        $this->patchJson("/api/v1/documents/{$document->id}", ['content' => '<p>Changed</p>'])->assertForbidden();

        $tracking = $this->getJson("/api/v1/documents/{$document->id}/tracking")->assertOk();
        // Recipients can inspect their own tracking, not other recipients.
        $this->assertSame(1, count($tracking->json('recipients')));
        $recipient = DocumentRecipient::where('document_id', $document->id)->where('user_id', $this->recipient->id)->firstOrFail();
        $this->assertNotNull($recipient->read_at);
        $this->assertSame($document->version, $document->fresh()->version);

        Sanctum::actingAs($this->other);
        $this->getJson("/api/v1/documents/{$document->id}")->assertNotFound();
        $this->patchJson("/api/v1/documents/{$document->id}", ['content' => '<p>No</p>'])->assertNotFound();
    }

    public function test_editable_sent_document_changes_are_saved_and_logged(): void
    {
        $document = $this->makeDocument();
        Sanctum::actingAs($this->owner);
        $this->postJson("/api/v1/documents/{$document->id}/send", [
            'recipient_ids' => [$this->recipient->id], 'mode' => 'editable',
        ])->assertOk();

        Sanctum::actingAs($this->recipient);
        $this->getJson("/api/v1/documents/{$document->id}")->assertOk()->assertJsonPath('can_edit', true);
        $this->patchJson("/api/v1/documents/{$document->id}", [
            'content' => '<p>Recipient edit</p><p><em>New formatting</em></p>',
        ])->assertOk();

        $document->refresh();
        $this->assertSame('sent', $document->status);
        $this->assertSame('editable', $document->send_mode);
        $this->assertSame(2, $document->version);
        $this->assertStringContainsString('Recipient edit', $document->content);
        $this->assertDatabaseHas('document_activity_logs', [
            'document_id' => $document->id, 'actor_id' => $this->recipient->id, 'action' => 'edited',
        ]);
        $this->assertDatabaseHas('document_versions', [
            'document_id' => $document->id, 'version' => 2, 'changed_by' => $this->recipient->id,
        ]);
        $edit = DocumentActivityLog::where('document_id', $document->id)->where('action', 'edited')->latest('id')->firstOrFail();
        $this->assertTrue($edit->meta['sent_document']);

        Sanctum::actingAs($this->owner);
        $tracking = $this->getJson("/api/v1/documents/{$document->id}/tracking")->assertOk();
        $this->assertNotEmpty($tracking->json('changes'));
        $this->assertSame(2, $tracking->json('document.version'));
        $this->assertNotEmpty($tracking->json('versions'));
    }

    public function test_create_sheet_normalizes_cells_and_downloads_csv(): void
    {
        Sanctum::actingAs($this->owner);
        $id = $this->postJson('/api/v1/documents', [
            'title' => 'Budget', 'kind' => 'sheet',
            'content' => json_encode(['rows' => [['Item', 'Cost'], ['Paper', '12'], ['Pens', '5']]]),
        ])->assertCreated()->json('id');

        $document = ManagedDocument::findOrFail($id);
        $this->assertSame('sheet', $document->kind);
        $rows = json_decode($document->content, true)['rows'];
        $this->assertSame(['Item', 'Cost'], $rows[0]);
        $this->assertSame(['Paper', '12'], $rows[1]);

        $this->patchJson("/api/v1/documents/{$id}", ['content' => json_encode(['rows' => [['Item', 'Cost'], ['Paper, A4', '12']]])])->assertOk();
        $response = $this->getJson("/api/v1/documents/{$id}/download")->assertOk();
        $this->assertStringContainsString('"Item","Cost"', $response->getContent());
        $this->assertStringContainsString('"Paper, A4","12"', $response->getContent());
    }

    public function test_spreadsheet_cell_formatting_is_preserved_for_rendering_xlsx_and_csv_values(): void
    {
        Sanctum::actingAs($this->owner);
        $formattedCell = [
            'value' => 'Total', 'bold' => true, 'italic' => true, 'underline' => true, 'strike' => true,
            'fontFamily' => 'Arial', 'fontSize' => 14, 'color' => '#FF0000', 'background' => '#FFFF00', 'align' => 'center',
            'onmouseover' => 'alert(1)', 'unknown' => 'x',
        ];
        $id = $this->postJson('/api/v1/documents', [
            'title' => 'Formatted', 'kind' => 'sheet', 'content' => json_encode(['rows' => [[$formattedCell]]]),
        ])->assertCreated()->json('id');

        $document = ManagedDocument::findOrFail($id);
        $cell = json_decode($document->content, true)['rows'][0][0];
        $this->assertSame('Total', $cell['value']);
        $this->assertTrue($cell['bold']);
        $this->assertTrue($cell['italic']);
        $this->assertTrue($cell['underline']);
        $this->assertTrue($cell['strike']);
        $this->assertSame('Arial', $cell['fontFamily']);
        $this->assertSame(14, $cell['fontSize']);
        $this->assertSame('#ff0000', $cell['color']);
        $this->assertSame('#ffff00', $cell['background']);
        $this->assertSame('center', $cell['align']);
        $this->assertArrayNotHasKey('onmouseover', $cell);
        $this->assertArrayNotHasKey('unknown', $cell);

        $xlsx = $this->get("/api/v1/documents/{$id}/download?format=xlsx")->assertOk();
        $spreadsheet = \PhpOffice\PhpSpreadsheet\IOFactory::load($xlsx->baseResponse->getFile()->getPathname());
        $spreadsheetCell = $spreadsheet->getActiveSheet()->getCell('A1');
        $style = $spreadsheet->getActiveSheet()->getStyle('A1');
        $this->assertSame('Total', $spreadsheetCell->getValue());
        $this->assertTrue($style->getFont()->getBold());
        $this->assertTrue($style->getFont()->getItalic());
        $this->assertSame(\PhpOffice\PhpSpreadsheet\Style\Font::UNDERLINE_SINGLE, $style->getFont()->getUnderline());
        $this->assertTrue($style->getFont()->getStrikethrough());
        $this->assertSame('Arial', $style->getFont()->getName());
        $this->assertEquals(14, $style->getFont()->getSize());
        $this->assertSame('FF0000', $style->getFont()->getColor()->getRGB());
        $this->assertSame('FFFF00', $style->getFill()->getStartColor()->getRGB());
        $this->assertSame(\PhpOffice\PhpSpreadsheet\Style\Alignment::HORIZONTAL_CENTER, $style->getAlignment()->getHorizontal());
        $spreadsheet->disconnectWorksheets();

        $csv = $this->get("/api/v1/documents/{$id}/download?format=csv")->assertOk();
        $this->assertStringContainsString('"Total"', $csv->getContent());
        $this->assertStringNotContainsString('onmouseover', $csv->getContent());
    }

    public function test_csv_upload_converts_to_editable_sheet(): void
    {
        Sanctum::actingAs($this->owner);
        $file = UploadedFile::fake()->createWithContent('budget.csv', "Item,Cost\nPaper,12\nPens,5\n");
        $id = $this->post('/api/v1/documents/upload', ['kind' => 'sheet', 'document' => $file])->assertCreated()->json('id');
        $document = ManagedDocument::findOrFail($id);
        $this->assertSame('sheet', $document->kind);
        $rows = json_decode($document->content, true)['rows'];
        $this->assertSame(['Item', 'Cost'], $rows[0]);
        $this->assertSame(['Paper', '12'], $rows[1]);
        $this->assertNotNull($document->storage_path);
        $this->assertNotNull($document->original_name);
    }

    public function test_word_downloads_as_docx_and_spreadsheet_downloads_as_xlsx_or_csv(): void
    {
        Sanctum::actingAs($this->owner);

        $wordId = $this->postJson('/api/v1/documents', [
            'title' => 'Word export', 'kind' => 'word', 'content' => '<p><strong>Hello</strong> formatted world</p>',
        ])->assertCreated()->json('id');
        $wordResponse = $this->get("/api/v1/documents/{$wordId}/download?format=docx")->assertOk();
        $wordResponse->assertHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        $wordResponse->assertHeader('Content-Disposition', 'attachment; filename=Word-export.docx');

        $wordFile = $wordResponse->baseResponse->getFile()->getPathname();
        $zip = new \ZipArchive();
        $this->assertTrue($zip->open($wordFile) === true);
        $this->assertNotFalse($zip->statName('[Content_Types].xml'));
        $documentHtml = $zip->getFromName('word/document.html');
        $this->assertStringContainsString('<strong>Hello</strong>', $documentHtml);
        $this->assertStringContainsString('formatted world', $documentHtml);
        $zip->close();

        $sheetId = $this->postJson('/api/v1/documents', [
            'title' => 'Excel export', 'kind' => 'sheet', 'content' => json_encode(['rows' => [['Item', 'Cost'], ['Paper, A4', '12']]]),
        ])->assertCreated()->json('id');

        $xlsxResponse = $this->get("/api/v1/documents/{$sheetId}/download?format=xlsx")->assertOk();
        $xlsxResponse->assertHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        $xlsxResponse->assertHeader('Content-Disposition', 'attachment; filename=Excel-export.xlsx');
        $spreadsheet = \PhpOffice\PhpSpreadsheet\IOFactory::load($xlsxResponse->baseResponse->getFile()->getPathname());
        $sheet = $spreadsheet->getActiveSheet();
        $this->assertSame('Item', $sheet->getCell('A1')->getValue());
        $this->assertSame('Cost', $sheet->getCell('B1')->getValue());
        $this->assertSame('Paper, A4', $sheet->getCell('A2')->getValue());
        $this->assertEquals(12, $sheet->getCell('B2')->getValue());
        $spreadsheet->disconnectWorksheets();

        $csvResponse = $this->get("/api/v1/documents/{$sheetId}/download?format=csv")->assertOk();
        $this->assertStringContainsString('"Paper, A4","12"', $csvResponse->getContent());
    }

    public function test_super_admin_has_full_document_access(): void
    {
        $document = $this->makeDocument();
        $superAdmin = User::forceCreate([
            'staff_no' => 'SA001', 'name' => 'Super Admin', 'email' => 'sa@t.test', 'password' => 'password123',
            'unit_id' => null, 'role' => 'super_admin', 'is_active' => true,
        ]);

        Sanctum::actingAs($superAdmin);
        $this->getJson('/api/v1/documents')->assertOk()->assertJsonFragment(['id' => $document->id]);
        $this->getJson("/api/v1/documents/{$document->id}")->assertOk()->assertJsonPath('can_edit', true)->assertJsonPath('can_send', true);
        $this->patchJson("/api/v1/documents/{$document->id}", ['content' => '<p>SuperAdmin edit</p>'])->assertOk();
        $this->postJson("/api/v1/documents/{$document->id}/send", ['recipient_ids' => [$this->recipient->id], 'mode' => 'editable'])->assertOk();
        $this->getJson("/api/v1/documents/{$document->id}/tracking")->assertOk();
    }

    private function makeDocument(): ManagedDocument
    {
        Sanctum::actingAs($this->owner);
        $id = $this->postJson('/api/v1/documents', ['title' => 'Shared', 'kind' => 'word', 'content' => '<p>Original</p>'])->assertCreated()->json('id');
        return ManagedDocument::findOrFail($id);
    }
}
