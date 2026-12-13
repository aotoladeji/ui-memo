<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use PhpOffice\PhpSpreadsheet\IOFactory;

class BackfillUserDesignations extends Command
{
    protected $signature = 'users:backfill-designations
        {file? : Staff import spreadsheet (xlsx/xls/csv). Defaults to the newest file in storage/app/temp}
        {--overwrite : Replace existing designations instead of only filling blank ones}
        {--dry-run : Report what would change without writing to the database}';

    protected $description = 'Fill staff job designations from an imported staff spreadsheet (matched by PF/staff number)';

    public function handle(): int
    {
        $file = $this->argument('file') ?: $this->latestImportFile();

        if (!$file || !is_file($file)) {
            $this->error('No staff import file found. Pass the path to an xlsx/xls/csv file.');
            return self::FAILURE;
        }

        $this->info("Reading {$file}");

        $reader = IOFactory::createReaderForFile($file);
        if (method_exists($reader, 'setReadDataOnly')) {
            $reader->setReadDataOnly(true);
        }

        $sheet = $reader->load($file)->getActiveSheet();
        $rows = $sheet->toArray(null, true, false, false);

        $headers = array_map(fn ($h) => strtolower(trim((string) $h)), $rows[0] ?? []);
        $staffNoCol = $this->findColumn($headers, fn ($h) => str_contains($h, 'pf') && str_contains($h, 'number'))
            ?? $this->findColumn($headers, fn ($h) => in_array($h, ['staff no', 'staff number', 'staff_no'], true));
        $designationCol = $this->findColumn($headers, fn ($h) => str_contains($h, 'designation'))
            ?? $this->findColumn($headers, fn ($h) => str_contains($h, 'position'));

        if ($staffNoCol === null || $designationCol === null) {
            $this->error('Could not find the PF/staff number and designation columns in the header row.');
            return self::FAILURE;
        }

        $overwrite = (bool) $this->option('overwrite');
        $dryRun = (bool) $this->option('dry-run');
        $filled = 0;
        $matched = 0;
        $skipped = 0;
        $missing = 0;

        foreach (array_slice($rows, 1) as $row) {
            $staffNo = trim((string) ($row[$staffNoCol] ?? ''));
            $designation = trim((string) ($row[$designationCol] ?? ''));

            if ($staffNo === '' || $designation === '') {
                continue;
            }

            $user = User::where('staff_no', $staffNo)->first();
            if (!$user) {
                $missing++;
                continue;
            }

            $matched++;

            if (!$overwrite && filled($user->designation)) {
                $skipped++;
                continue;
            }

            if ($user->designation === $designation) {
                $skipped++;
                continue;
            }

            if (!$dryRun) {
                $user->designation = $designation;
                $user->save();
            }
            $filled++;
        }

        $verb = $dryRun ? 'Would fill' : 'Filled';
        $this->info("Matched {$matched} staff; {$verb} {$filled} designation(s); {$skipped} already set; {$missing} not found in the database.");

        return self::SUCCESS;
    }

    private function latestImportFile(): ?string
    {
        $files = glob(storage_path('app/temp/import_*.{xlsx,xls,csv}'), GLOB_BRACE) ?: [];
        usort($files, fn ($a, $b) => filemtime($b) <=> filemtime($a));

        return $files[0] ?? null;
    }

    /** @param list<string> $headers */
    private function findColumn(array $headers, callable $matches): ?int
    {
        foreach ($headers as $index => $header) {
            if ($matches($header)) {
                return $index;
            }
        }

        return null;
    }
}
