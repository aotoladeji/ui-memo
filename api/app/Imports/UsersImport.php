<?php

namespace App\Imports;

use App\Models\{Unit, User};
use Illuminate\Support\Facades\{Hash, Validator};
use Illuminate\Validation\Rule;
use PhpOffice\PhpSpreadsheet\IOFactory;

class UsersImport
{
    private array $results = [];
    private array $errors = [];
    private array $preview = [];

    public function import(string $filePath): array
    {
        try {
            $spreadsheet = IOFactory::load($filePath);
            $sheet = $spreadsheet->getActiveSheet();
            $rows = $sheet->toArray();

            if (empty($rows)) {
                return ['success' => false, 'message' => 'File is empty'];
            }

            // Expected headers: staff_no, name, email, title, unit, role, position
            $headers = array_map('trim', array_map('strtolower', $rows[0] ?? []));
            $expectedHeaders = ['staff_no', 'name', 'email', 'title', 'unit', 'role', 'position'];
            
            $missingHeaders = array_diff($expectedHeaders, $headers);
            if (!empty($missingHeaders)) {
                return [
                    'success' => false,
                    'message' => 'Missing required columns: ' . implode(', ', $missingHeaders)
                ];
            }

            // Map header positions
            $headerMap = array_flip($headers);
            
            // Process data rows (skip header)
            for ($i = 1; $i < count($rows); $i++) {
                $row = $rows[$i];
                if (empty(array_filter($row))) continue; // Skip empty rows

                $data = [
                    'staff_no' => trim($row[$headerMap['staff_no']] ?? ''),
                    'name' => trim($row[$headerMap['name']] ?? ''),
                    'email' => trim($row[$headerMap['email']] ?? ''),
                    'title' => trim($row[$headerMap['title']] ?? ''),
                    'unit' => trim($row[$headerMap['unit']] ?? ''),
                    'role' => trim($row[$headerMap['role']] ?? ''),
                    'position' => trim($row[$headerMap['position']] ?? ''),
                ];

                $this->preview[] = [
                    'row' => $i + 1,
                    'data' => $data,
                ];
            }

            return [
                'success' => true,
                'preview' => $this->preview,
                'total' => count($this->preview),
            ];

        } catch (\Exception $e) {
            return [
                'success' => false,
                'message' => 'Error reading file: ' . $e->getMessage(),
            ];
        }
    }

    public function process(array $previewData, User $actor): array
    {
        $imported = 0;
        $failed = 0;
        $errors = [];

        \Illuminate\Support\Facades\DB::beginTransaction();
        
        try {
            foreach ($previewData as $item) {
                $row = $item['row'];
                $data = $item['data'];

                // Validate
                $validator = Validator::make($data, [
                    'staff_no' => 'required|max:30|unique:users,staff_no',
                    'name' => 'required|max:160',
                    'email' => 'required|email|unique:users,email',
                    'title' => 'nullable|max:120',
                    'unit' => 'required',
                    'role' => ['required', Rule::in(['admin', 'unit_head', 'staff'])],
                    'position' => ['nullable', Rule::in(['HOD', 'Dean', 'VC', 'DVC', 'Registrar', 'Bursar', 'Director'])],
                ]);

                if ($validator->fails()) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => $validator->errors()->all(),
                    ];
                    continue;
                }

                // Check super admin privilege for creating admin users
                if ($data['role'] === 'admin' && !$actor->isSuperAdmin()) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => ['Only SuperAdmin can create Admin users'],
                    ];
                    continue;
                }

                // Find unit by name or code (case-insensitive)
                $unit = Unit::whereRaw('LOWER(name) = ?', [strtolower($data['unit'])])
                    ->orWhereRaw('LOWER(code) = ?', [strtolower($data['unit'])])
                    ->first();

                if (!$unit) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => ["Unit '{$data['unit']}' not found"],
                    ];
                    continue;
                }

                try {
                    $user = new User([
                        'staff_no' => $data['staff_no'],
                        'name' => $data['name'],
                        'email' => $data['email'],
                        'title' => $data['title'] ?: null,
                        'unit_id' => $unit->id,
                        'password' => $data['staff_no'], // Default password is staff_no, Laravel's cast handles hashing
                    ]);
                    $user->role = $data['role'];
                    $user->position = $data['position'] ?: null;
                    $user->save();

                    $imported++;
                } catch (\Exception $e) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => [$e->getMessage()],
                    ];
                }
            }

            // If any failed, rollback all changes
            if ($failed > 0) {
                \Illuminate\Support\Facades\DB::rollBack();
                return [
                    'success' => false,
                    'message' => 'Import cancelled due to errors. No records were imported.',
                    'imported' => 0,
                    'failed' => $failed,
                    'errors' => $errors,
                ];
            }

            \Illuminate\Support\Facades\DB::commit();
            
            return [
                'success' => true,
                'imported' => $imported,
                'failed' => 0,
                'errors' => [],
            ];
        } catch (\Exception $e) {
            \Illuminate\Support\Facades\DB::rollBack();
            return [
                'success' => false,
                'message' => 'Import failed: ' . $e->getMessage(),
                'imported' => 0,
                'failed' => count($previewData),
                'errors' => [],
            ];
        }
    }
}
