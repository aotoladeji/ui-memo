<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\{DocumentActivityLog, DocumentRecipient, DocumentVersion, ManagedDocument, User};
use App\Services\DocumentSanitizer;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx as XlsxWriter;
use Throwable;

class DocumentController extends Controller
{
    private const WORD_UPLOADS = ['docx', 'txt', 'html', 'htm'];
    private const SHEET_UPLOADS = ['xlsx', 'xls', 'csv'];

    public function index(Request $r)
    {
        $user = $r->user();
        $documents = ManagedDocument::query()
            ->with('owner:id,name')
            ->withCount('recipients')
            ->when(! $user->isSuperAdmin(), fn ($q) => $q->where(fn ($visible) => $visible->where('owner_id', $user->id)
                ->orWhereHas('recipients', fn ($recipient) => $recipient->where('user_id', $user->id))))
            ->orderByDesc('updated_at')
            ->orderByDesc('id')
            ->get();

        return $documents->map(fn (ManagedDocument $document) => $this->payload($document, $user))->values();
    }

    public function store(Request $r)
    {
        $user = $r->user();
        $d = $r->validate([
            'title' => 'required|string|max:255',
            'kind' => 'nullable|in:word,sheet',
            'content' => 'nullable|string|max:250000',
        ]);

        $kind = $d['kind'] ?? 'word';
        $content = $d['content'] ?? $this->blankContent($kind);
        $document = $this->createDocument($user, trim($d['title']), $kind, $content, 'Document created.');
        return response()->json($this->payload($document->fresh(['owner']), $user), 201);
    }

    public function upload(Request $r)
    {
        $user = $r->user();
        $d = $r->validate([
            'title' => 'nullable|string|max:255',
            'kind' => 'required|in:word,sheet',
            'document' => 'required|file|max:20480',
        ]);
        $kind = $d['kind'];
        $file = $r->file('document');
        $extension = strtolower($file->getClientOriginalExtension());
        $allowed = $kind === 'word' ? self::WORD_UPLOADS : self::SHEET_UPLOADS;

        if (! in_array($extension, $allowed, true)) {
            throw ValidationException::withMessages([
                'document' => $kind === 'word'
                    ? 'Upload a .docx, .txt, .html or .htm document. Legacy .doc and PDF files cannot be converted to an editable document here.'
                    : 'Upload an .xlsx, .xls or .csv spreadsheet.',
            ]);
        }

        $originalName = basename(str_replace('\\', '/', $file->getClientOriginalName())) ?: 'document';
        $title = trim((string) ($d['title'] ?? ''));
        $title = $title !== '' ? $title : (pathinfo($originalName, PATHINFO_FILENAME) ?: 'Uploaded document');
        $title = mb_substr($title, 0, 255);
        $disk = config('filesystems.memo_disk', 'local');
        $storagePath = $file->store('managed-document-originals', $disk);
        if (! $storagePath) abort(500, 'Failed to store uploaded document.');

        try {
            if ($kind === 'word') {
                $content = match ($extension) {
                    'docx' => $this->docxToHtml($file->getRealPath() ?: ''),
                    'txt' => $this->textToHtml((string) file_get_contents($file->getRealPath() ?: '')),
                    'html', 'htm' => DocumentSanitizer::html((string) file_get_contents($file->getRealPath() ?: '')),
                    default => '',
                };
            } else {
                $content = $this->spreadsheetContent($file->getRealPath() ?: '', $extension);
            }

            $document = $this->createDocument($user, $title, $kind, $content, 'Document uploaded and converted for editing.');
            $document->update([
                'storage_path' => $storagePath,
                'original_name' => mb_substr($originalName, 0, 255),
                'mime' => $file->getMimeType() ?: $file->getClientMimeType(),
            ]);
            DocumentActivityLog::record($document, $user, 'uploaded', 'Original document uploaded.', [
                'original_name' => $originalName,
                'extension' => $extension,
            ]);
        } catch (Throwable $e) {
            Storage::disk($disk)->delete($storagePath);
            if ($e instanceof ValidationException) throw $e;
            throw ValidationException::withMessages(['document' => 'The document could not be read or converted. ' . $e->getMessage()]);
        }

        return response()->json($this->payload($document->fresh(['owner']), $user), 201);
    }

    public function show(Request $r, ManagedDocument $document)
    {
        $user = $r->user();
        abort_unless($this->canView($document, $user), 404);

        $recipient = $document->recipients()->where('user_id', $user->id)->first();
        if ($recipient && ! $recipient->read_at) {
            $recipient->update(['read_at' => now()]);
            DocumentActivityLog::record($document, $user, 'viewed', 'Document opened.', ['recipient_id' => $recipient->id]);
        }

        return $this->payload($document->fresh(['owner']), $user);
    }

    public function update(Request $r, ManagedDocument $document)
    {
        $user = $r->user();
        abort_unless($this->canView($document, $user), 404);
        abort_unless($this->canEdit($document, $user), 403, 'This document is read-only for you.');

        $d = $r->validate([
            'title' => 'sometimes|required|string|max:255',
            'content' => 'sometimes|required|string|max:250000',
        ]);
        if ($d === []) return $this->payload($document->fresh(['owner']), $user);

        DB::transaction(function () use ($document, $user, $d) {
            $locked = ManagedDocument::whereKey($document->id)->lockForUpdate()->firstOrFail();
            abort_unless($this->canEdit($locked, $user), 403);

            if (array_key_exists('title', $d)) {
                $newTitle = trim($d['title']);
                if ($newTitle !== $locked->title) {
                    $oldTitle = $locked->title;
                    $locked->title = $newTitle;
                    $locked->save();
                    DocumentActivityLog::record($locked, $user, 'title_changed', 'Title changed.', ['from' => $oldTitle, 'to' => $newTitle]);
                }
            }

            if (array_key_exists('content', $d)) {
                $newContent = $locked->kind === 'sheet'
                    ? DocumentSanitizer::sheet($d['content'])
                    : DocumentSanitizer::html($d['content']);

                if ($newContent !== $locked->content) {
                    $oldContent = $locked->content;
                    $oldVersion = (int) $locked->version;
                    $newVersion = $oldVersion + 1;
                    $oldLength = strlen($oldContent);
                    $newLength = strlen($newContent);

                    $locked->content = $newContent;
                    $locked->version = $newVersion;
                    $locked->save();

                    DocumentVersion::create([
                        'document_id' => $locked->id,
                        'version' => $newVersion,
                        'title' => $locked->title,
                        'content' => $newContent,
                        'changed_by' => $user->id,
                        'summary' => "Version {$newVersion}: content changed; {$oldLength} bytes before, {$newLength} bytes after.",
                    ]);

                    DocumentActivityLog::record($locked, $user, 'edited', 'Document content changed; a new version and change log entry were saved.', [
                        'version' => $newVersion,
                        'previous_version' => $oldVersion,
                        'previous_length' => $oldLength,
                        'new_length' => $newLength,
                        'previous_excerpt' => $this->excerpt($oldContent, $locked->kind === 'sheet'),
                        'new_excerpt' => $this->excerpt($newContent, $locked->kind === 'sheet'),
                        'sent_document' => $locked->status === 'sent',
                    ]);
                }
            }
        });

        return $this->payload($document->fresh(['owner']), $user);
    }

    public function send(Request $r, ManagedDocument $document)
    {
        $user = $r->user();
        abort_unless($document->owner_id === $user->id || $user->isSuperAdmin(), 403, 'Only the document owner can send it.');

        $d = $r->validate([
            'recipient_ids' => 'required|array|min:1',
            'recipient_ids.*' => 'integer|exists:users,id',
            'mode' => 'required|in:read_only,editable',
        ]);
        $recipientIds = array_values(array_unique(array_map('intval', $d['recipient_ids'])));
        $recipientIds = array_values(array_filter($recipientIds, fn ($id) => $id !== (int) $user->id));
        abort_if($recipientIds === [], 422, 'Choose at least one other active recipient.');

        $recipients = User::whereIn('id', $recipientIds)->where('is_active', true)->get(['id']);
        abort_unless($recipients->count() === count($recipientIds), 422, 'Unknown or inactive recipient.');

        DB::transaction(function () use ($document, $user, $recipientIds, $d) {
            $locked = ManagedDocument::whereKey($document->id)->lockForUpdate()->firstOrFail();
            $wasSent = $locked->status === 'sent';
            $now = now();
            $locked->update([
                'status' => 'sent',
                'send_mode' => $d['mode'],
                'sent_at' => $locked->sent_at ?? $now,
            ]);

            foreach ($recipientIds as $recipientId) {
                DocumentRecipient::updateOrCreate(
                    ['document_id' => $locked->id, 'user_id' => $recipientId],
                    ['recipient_type' => 'to', 'delivered_at' => $now],
                );
            }

            DocumentActivityLog::record($locked, $user, 'sent', $wasSent ? 'Additional recipients added / sending settings updated.' : 'Document sent.', [
                'recipient_ids' => $recipientIds,
                'mode' => $d['mode'],
                'version' => $locked->version,
            ]);
        });

        return response()->json(['status' => 'sent']);
    }

    public function tracking(Request $r, ManagedDocument $document)
    {
        $user = $r->user();
        abort_unless($this->canView($document, $user), 404);

        $isOwner = $document->owner_id === $user->id || $user->isSuperAdmin();
        $recipients = $document->recipients()->with('user:id,name,staff_no')->orderBy('id')->get();
        if (! $isOwner) $recipients = $recipients->where('user_id', $user->id)->values();

        $versions = $document->versions()->with('changedBy:id,name')->orderByDesc('version')->get()
            ->map(fn (DocumentVersion $version) => [
                'id' => $version->id,
                'version' => $version->version,
                'title' => $version->title,
                'content' => $version->content,
                'changed_by' => $version->changedBy?->name,
                'changed_by_id' => $version->changed_by,
                'summary' => $version->summary,
                'created_at' => $version->created_at?->toISOString(),
            ])->values();

        $activity = $document->activityLogs()->with('actor:id,name')->orderByDesc('id')->get()
            ->map(fn (DocumentActivityLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'summary' => $log->summary,
                'actor_id' => $log->actor_id,
                'actor_name' => $log->actor?->name,
                'meta' => $log->meta ?? [],
                'created_at' => $log->created_at?->toISOString(),
            ])->values();

        return [
            'document' => $this->payload($document->fresh(['owner']), $user),
            'recipients' => $recipients->map(fn (DocumentRecipient $recipient) => [
                'id' => $recipient->id,
                'user_id' => $recipient->user_id,
                'name' => $recipient->user?->name,
                'staff_no' => $recipient->user?->staff_no,
                'recipient_type' => $recipient->recipient_type,
                'delivered_at' => $recipient->delivered_at?->toISOString(),
                'read_at' => $recipient->read_at?->toISOString(),
                'status' => $recipient->read_at ? 'read' : 'delivered',
                'send_mode' => $document->send_mode,
                'document_version' => $document->version,
            ])->values(),
            'versions' => $versions,
            'activity' => $activity,
            'changes' => $activity->where('action', 'edited')->values(),
        ];
    }

    public function download(Request $r, ManagedDocument $document)
    {
        $user = $r->user();
        abort_unless($this->canView($document, $user), 404);

        $d = $r->validate(['format' => 'nullable|in:html,docx,csv,xlsx']);
        $isSheet = $document->kind === 'sheet';
        $format = $d['format'] ?? ($isSheet ? 'csv' : 'html');
        $allowed = $isSheet ? ['csv', 'xlsx'] : ['html', 'docx'];
        abort_unless(in_array($format, $allowed, true), 422, 'Choose a supported download format for this document.');

        DocumentActivityLog::record($document, $user, 'downloaded', 'Document downloaded.', ['version' => $document->version, 'format' => $format]);

        $safeTitle = preg_replace('/[^A-Za-z0-9._-]+/', '-', $document->title) ?: 'document';
        if ($isSheet) {
            $rows = $this->sheetRows($document->content);
            if ($format === 'xlsx') return $this->xlsxDownload($rows, $safeTitle, $document->title);
            return $this->csvDownload($rows, $safeTitle);
        }

        if ($format === 'docx') return $this->docxDownload($document->content, $safeTitle, $document->title);

        $html = '<!doctype html><html><head><meta charset="utf-8"><title>' . htmlspecialchars($document->title, ENT_QUOTES, 'UTF-8') . '</title></head><body>' . $document->content . '</body></html>';
        return response($html, 200, [
            'Content-Type' => 'text/html; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="' . $safeTitle . '.html"',
        ]);
    }

    /** @return array<int, array<int, string|array<string,mixed>>> */
    private function sheetRows(string $content): array
    {
        $decoded = json_decode($content, true);
        $rows = is_array($decoded['rows'] ?? null) ? $decoded['rows'] : [[]];
        $normalized = [];
        foreach ($rows as $row) {
            $row = is_array($row) ? array_values($row) : [$row];
            $normalizedRow = [];
            foreach ($row as $cell) {
                if (is_array($cell)) $normalizedRow[] = $cell;
                elseif (is_scalar($cell) || $cell === null) $normalizedRow[] = (string) $cell;
                else $normalizedRow[] = json_encode($cell, JSON_UNESCAPED_UNICODE);
            }
            $normalized[] = $normalizedRow;
        }
        return $normalized === [] ? [[]] : $normalized;
    }

    /** @param array<int, array<int, string|array<string,mixed>>> $rows */
    private function csvDownload(array $rows, string $safeTitle)
    {
        $csv = '';
        foreach ($rows as $row) $csv .= implode(',', array_map(fn ($cell) => '"' . str_replace('"', '""', $this->sheetCellValue($cell)) . '"', $row)) . "\n";
        return response($csv, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="' . $safeTitle . '.csv"',
        ]);
    }

    /** @param string|array<string,mixed> $cell */
    private function sheetCellValue(string|array $cell): string
    {
        if (! is_array($cell)) return $cell;
        $value = $cell['value'] ?? $cell['text'] ?? '';
        return is_scalar($value) || $value === null ? (string) $value : json_encode($value, JSON_UNESCAPED_UNICODE);
    }

    private function spreadsheetColor(string $color): string
    {
        return strtoupper(ltrim($color, '#'));
    }

    /** @param array<int, array<int, string|array<string,mixed>>> $rows */
    private function xlsxDownload(array $rows, string $safeTitle, string $title)
    {
        $spreadsheet = new Spreadsheet();
        $sheet = $spreadsheet->getActiveSheet();
        $sheetTitle = trim(preg_replace('/[\\\\\/\?\*\[\]:]+/', '-', $title) ?? '', '-');
        $sheet->setTitle(mb_substr($sheetTitle ?: 'Document', 0, 31));

        foreach ($rows as $rowIndex => $row) {
            foreach ($row as $columnIndex => $cell) {
                $coordinate = [$columnIndex + 1, $rowIndex + 1];
                $sheet->setCellValue($coordinate, $this->sheetCellValue($cell));
                if (! is_array($cell)) continue;

                $style = $sheet->getStyle($coordinate);
                $font = $style->getFont();
                $font->setBold((bool) ($cell['bold'] ?? false));
                $font->setItalic((bool) ($cell['italic'] ?? false));
                $font->setUnderline(! empty($cell['underline']) ? \PhpOffice\PhpSpreadsheet\Style\Font::UNDERLINE_SINGLE : \PhpOffice\PhpSpreadsheet\Style\Font::UNDERLINE_NONE);
                $font->setStrikethrough((bool) ($cell['strike'] ?? false));
                if (! empty($cell['fontFamily'])) $font->setName((string) $cell['fontFamily']);
                if (! empty($cell['fontSize'])) $font->setSize((float) $cell['fontSize']);
                if (! empty($cell['color'])) $font->getColor()->setRGB($this->spreadsheetColor((string) $cell['color']));
                if (! empty($cell['background'])) {
                    $style->getFill()->setFillType(\PhpOffice\PhpSpreadsheet\Style\Fill::FILL_SOLID)
                        ->getStartColor()->setRGB($this->spreadsheetColor((string) $cell['background']));
                }
                if (in_array($cell['align'] ?? null, ['left', 'center', 'right'], true)) {
                    $style->getAlignment()->setHorizontal(match ($cell['align']) {
                        'center' => \PhpOffice\PhpSpreadsheet\Style\Alignment::HORIZONTAL_CENTER,
                        'right' => \PhpOffice\PhpSpreadsheet\Style\Alignment::HORIZONTAL_RIGHT,
                        default => \PhpOffice\PhpSpreadsheet\Style\Alignment::HORIZONTAL_LEFT,
                    });
                }
            }
        }

        $columnCount = max(1, ...array_map('count', $rows));
        foreach (range(1, $columnCount) as $column) {
            $sheet->getColumnDimensionByColumn($column)->setAutoSize(true);
        }

        $temporary = tempnam(sys_get_temp_dir(), 'memo-sheet-');
        if ($temporary === false) abort(500, 'Could not create spreadsheet download.');
        try {
            $writer = new XlsxWriter($spreadsheet);
            $writer->save($temporary);
        } finally {
            $spreadsheet->disconnectWorksheets();
        }

        return response()->download($temporary, $safeTitle . '.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend(true);
    }

    /** Native WordprocessingML package containing an HTML chunk; Word imports the sanitized rich formatting. */
    private function docxDownload(string $html, string $safeTitle, string $title)
    {
        if (! class_exists(\ZipArchive::class)) abort(500, 'ZIP support is required for Word document downloads.');
        $temporary = tempnam(sys_get_temp_dir(), 'memo-word-');
        if ($temporary === false) abort(500, 'Could not create Word document download.');

        $zip = new \ZipArchive();
        if ($zip->open($temporary, \ZipArchive::OVERWRITE) !== true) { @unlink($temporary); abort(500, 'Could not create Word document download.'); }

        $documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body><w:altChunk r:id="htmlChunk"/><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body>
</w:document>';
        $documentRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="htmlChunk" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="document.html"/></Relationships>';
        $rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
        $contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="html" ContentType="text/html"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
        $documentHtml = '<!doctype html><html><head><meta charset="utf-8"><title>' . htmlspecialchars($title, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</title></head><body>' . $html . '</body></html>';

        $zip->addFromString('[Content_Types].xml', $contentTypes);
        $zip->addFromString('_rels/.rels', $rootRels);
        $zip->addFromString('word/document.xml', $documentXml);
        $zip->addFromString('word/_rels/document.xml.rels', $documentRels);
        $zip->addFromString('word/document.html', $documentHtml);
        $zip->close();

        return response()->download($temporary, $safeTitle . '.docx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ])->deleteFileAfterSend(true);
    }

    private function createDocument(User $user, string $title, string $kind, string $content, string $summary): ManagedDocument
    {
        $content = $kind === 'sheet' ? DocumentSanitizer::sheet($content) : DocumentSanitizer::html($content);
        if ($kind !== 'sheet' && trim($content) === '') $content = '<p></p>';

        return DB::transaction(function () use ($user, $title, $kind, $content, $summary) {
            $document = ManagedDocument::create([
                'owner_id' => $user->id,
                'title' => $title,
                'kind' => $kind,
                'content' => $content,
                'status' => 'draft',
                'version' => 1,
            ]);
            DocumentVersion::create([
                'document_id' => $document->id,
                'version' => 1,
                'title' => $document->title,
                'content' => $document->content,
                'changed_by' => $user->id,
                'summary' => $summary,
            ]);
            DocumentActivityLog::record($document, $user, 'created', $summary, ['version' => 1]);
            return $document;
        });
    }

    private function blankContent(string $kind): string
    {
        if ($kind === 'sheet') {
            $rows = array_fill(0, 10, array_fill(0, 6, ''));
            return json_encode(['rows' => $rows], JSON_THROW_ON_ERROR);
        }
        return '<p></p>';
    }

    private function payload(ManagedDocument $document, User $user): array
    {
        return [
            'id' => $document->id,
            'title' => $document->title,
            'kind' => $document->kind,
            'content' => $document->content,
            'status' => $document->status,
            'send_mode' => $document->send_mode,
            'sent_at' => $document->sent_at?->toISOString(),
            'version' => (int) $document->version,
            'owner_id' => $document->owner_id,
            'owner_name' => $document->owner?->name,
            'original_name' => $document->original_name,
            'mime' => $document->mime,
            'has_original' => ! empty($document->storage_path),
            'recipient_count' => $document->recipients_count ?? $document->recipients()->count(),
            'can_edit' => $this->canEdit($document, $user),
            'can_send' => $document->owner_id === $user->id || $user->isSuperAdmin(),
            'created_at' => $document->created_at?->toISOString(),
            'updated_at' => $document->updated_at?->toISOString(),
        ];
    }

    private function canView(ManagedDocument $document, User $user): bool
    {
        return $document->owner_id === $user->id
            || $user->isSuperAdmin()
            || $document->recipients()->where('user_id', $user->id)->exists();
    }

    private function canEdit(ManagedDocument $document, User $user): bool
    {
        if ($document->owner_id === $user->id || $user->isSuperAdmin()) return true;
        return $document->send_mode === 'editable'
            && $document->recipients()->where('user_id', $user->id)->exists();
    }

    private function excerpt(string $content, bool $sheet): string
    {
        if ($sheet) return mb_substr($content, 0, 500);
        return mb_substr(trim(preg_replace('/\s+/u', ' ', strip_tags($content)) ?? strip_tags($content)), 0, 500);
    }

    private function textToHtml(string $text): string
    {
        $text = str_replace("\r", '', $text);
        $paragraphs = preg_split('/\n{2,}/', trim($text)) ?: [$text];
        $html = '';
        foreach ($paragraphs as $paragraph) {
            $html .= '<p>' . str_replace("\n", '<br>', htmlspecialchars($paragraph, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')) . '</p>';
        }
        return $html;
    }

    private function spreadsheetContent(string $path, string $extension): string
    {
        $spreadsheet = IOFactory::load($path);
        $rows = $spreadsheet->getActiveSheet()->toArray('', true, true, false);
        $rows = array_slice($rows, 0, 500);
        $normalized = [];
        foreach ($rows as $row) {
            $cells = [];
            foreach (array_slice(array_values(is_array($row) ? $row : [$row]), 0, 50) as $cell) {
                $cells[] = is_scalar($cell) || $cell === null ? (string) $cell : json_encode($cell, JSON_UNESCAPED_UNICODE);
            }
            $normalized[] = $cells;
        }
        return json_encode(['rows' => $normalized === [] ? [[]] : $normalized], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    private function docxToHtml(string $path): string
    {
        if (! class_exists(\ZipArchive::class)) throw new \RuntimeException('ZIP support is required for DOCX conversion.');
        $zip = new \ZipArchive();
        if ($zip->open($path) !== true) throw new \RuntimeException('Could not open DOCX file.');
        $xml = $zip->getFromName('word/document.xml');
        $zip->close();
        if (! is_string($xml) || $xml === '') throw new \RuntimeException('No editable document content found in DOCX file.');

        $dom = new \DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $dom->loadXML($xml);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        $xpath = new \DOMXPath($dom);
        $xpath->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');

        $html = '';
        $paragraphs = $xpath->query('//w:p');
        foreach (iterator_to_array($paragraphs ?: []) as $paragraph) {
            if (! $paragraph instanceof \DOMElement) continue;
            $inner = '';
            $runs = $xpath->query('.//w:r', $paragraph);
            foreach (iterator_to_array($runs ?: []) as $run) {
                if (! $run instanceof \DOMElement) continue;
                $text = '';
                foreach (iterator_to_array($xpath->query('.//w:t', $run) ?: []) as $textNode) $text .= $textNode->textContent;
                foreach (iterator_to_array($xpath->query('.//w:tab', $run) ?: []) as $_) $text .= "\t";
                if ($xpath->query('.//w:br', $run)?->length) $text .= "\n";
                $escaped = htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
                $escaped = str_replace(["\n", "\t"], ['<br>', '&nbsp;&nbsp;&nbsp;&nbsp;'], $escaped);
                if ($escaped === '') continue;
                if ($xpath->query('w:rPr/w:b', $run)?->length) $escaped = '<strong>' . $escaped . '</strong>';
                if ($xpath->query('w:rPr/w:i', $run)?->length) $escaped = '<em>' . $escaped . '</em>';
                if ($xpath->query('w:rPr/w:u', $run)?->length) $escaped = '<u>' . $escaped . '</u>';
                $inner .= $escaped;
            }

            if ($inner === '') continue;
            $styleNode = $xpath->query('w:pPr/w:pStyle/@w:val', $paragraph)?->item(0);
            $style = strtolower((string) ($styleNode?->nodeValue ?? ''));
            if (str_contains($style, 'heading1') || $style === 'heading1' || $style === '1') $html .= '<h1>' . $inner . '</h1>';
            elseif (str_contains($style, 'heading2') || $style === 'heading2' || $style === '2') $html .= '<h2>' . $inner . '</h2>';
            elseif (str_contains($style, 'heading3') || $style === 'heading3' || $style === '3') $html .= '<h3>' . $inner . '</h3>';
            else $html .= '<p>' . $inner . '</p>';
        }

        return DocumentSanitizer::html($html === '' ? '<p></p>' : $html);
    }
}
