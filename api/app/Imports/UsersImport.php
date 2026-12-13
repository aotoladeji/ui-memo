<?php

namespace App\Imports;

use App\Models\{Department, Faculty, Unit, User};
use Illuminate\Support\Facades\{DB, Hash, Validator};
use Illuminate\Validation\Rule;
use PhpOffice\PhpSpreadsheet\IOFactory;

class UsersImport
{
    private array $results = [];
    private array $errors = [];
    private array $preview = [];
    private array $allRows = []; // Store all rows for full import
    private array $mappingResults = [];

    public function import(string $filePath): array
    {
        try {
            $reader = IOFactory::createReaderForFile($filePath);
            $reader->setReadDataOnly(true); // skip styles/formatting: faster and lighter on memory
            $spreadsheet = $reader->load($filePath);
            $sheet = $spreadsheet->getActiveSheet();
            $rows = $sheet->toArray();

            if (empty($rows)) {
                return ['success' => false, 'message' => 'File is empty'];
            }

            // Expected headers from university format: PF NUMBER, TITLE, Staff Name, Sex, Faculty, Dept, Staff Category, Designation, Phone Number, Email
            $headers = array_map('trim', $rows[0] ?? []);
            
            // Map header positions (case-insensitive)
            $headerMap = [];
            foreach ($headers as $index => $header) {
                $lowerHeader = strtolower(trim($header));
                
                // Match PF NUMBER specifically (must contain "pf" and "number" together, NOT phone)
                if ((strpos($lowerHeader, 'pf') !== false && strpos($lowerHeader, 'number') !== false) || 
                    $lowerHeader === 'pf number' || $lowerHeader === 'pfnumber' || $lowerHeader === 'staff no') {
                    $headerMap['staff_no'] = $index;
                } elseif (strpos($lowerHeader, 'staff name') !== false || $lowerHeader === 'name') {
                    $headerMap['name'] = $index;
                } elseif (strpos($lowerHeader, 'email') !== false) {
                    $headerMap['email'] = $index;
                } elseif (strpos($lowerHeader, 'title') !== false && !isset($headerMap['title'])) {
                    $headerMap['title'] = $index;
                } elseif (strpos($lowerHeader, 'faculty') !== false || strpos($lowerHeader, 'faculties') !== false) {
                    $headerMap['faculty'] = $index;
                } elseif (strpos($lowerHeader, 'dept') !== false || strpos($lowerHeader, 'department') !== false) {
                    $headerMap['department'] = $index;
                } elseif (strpos($lowerHeader, 'designation') !== false || strpos($lowerHeader, 'position') !== false) {
                    $headerMap['designation'] = $index;
                } elseif (strpos($lowerHeader, 'category') !== false) {
                    $headerMap['category'] = $index;
                }
            }

            // Validate required columns
            $requiredFields = ['staff_no', 'name', 'email'];
            $missingFields = array_diff($requiredFields, array_keys($headerMap));
            if (!empty($missingFields)) {
                return [
                    'success' => false,
                    'message' => 'Missing required columns. Expected: PF NUMBER, Staff Name, Email'
                ];
            }

            // Process data rows (skip header)
            // For large files, limit preview to first 100 rows but track total
            $totalRows = 0;
            $previewLimit = 100;
            
            for ($i = 1; $i < count($rows); $i++) {
                $row = $rows[$i];
                if (empty(array_filter($row))) continue; // Skip empty rows

                $data = [
                    'staff_no' => isset($headerMap['staff_no']) ? trim($row[$headerMap['staff_no']] ?? '') : '',
                    'name' => isset($headerMap['name']) ? trim($row[$headerMap['name']] ?? '') : '',
                    'email' => isset($headerMap['email']) ? trim($row[$headerMap['email']] ?? '') : '',
                    'title' => isset($headerMap['title']) ? trim($row[$headerMap['title']] ?? '') : '',
                    'faculty' => isset($headerMap['faculty']) ? trim($row[$headerMap['faculty']] ?? '') : '',
                    'department' => isset($headerMap['department']) ? trim($row[$headerMap['department']] ?? '') : '',
                    'designation' => isset($headerMap['designation']) ? trim($row[$headerMap['designation']] ?? '') : '',
                    'category' => isset($headerMap['category']) ? trim($row[$headerMap['category']] ?? '') : '',
                ];

                // Skip rows with no staff number
                if (empty($data['staff_no'])) continue;

                $totalRows++;
                
                $rowData = [
                    'row' => $i + 1,
                    'data' => $data,
                ];
                
                // Store ALL rows for processing
                $this->allRows[] = $rowData;
                
                // Only add to preview if under limit
                if (count($this->preview) < $previewLimit) {
                    $this->preview[] = $rowData;
                }
            }

            return [
                'success' => true,
                'preview' => $this->preview,
                'total' => $totalRows,
                'preview_count' => count($this->preview),
                'format' => 'university',
                'message' => $totalRows > $previewLimit ? "Showing first {$previewLimit} of {$totalRows} rows" : null,
            ];

        } catch (\Exception $e) {
            return [
                'success' => false,
                'message' => 'Error reading file: ' . $e->getMessage(),
            ];
        }
    }

    public function getAllRows(): array
    {
        return $this->allRows;
    }

    /** @param callable|null $onProgress fn(int $processed, int $total, int $imported, int $failed): void */
    public function process(array $previewData, User $actor, ?callable $onProgress = null): array
    {
        $total = count($previewData);
        $processed = 0;
        $step = max(1, (int) ceil($total / 100));
        $imported = 0;
        $failed = 0;
        $errors = [];
        $defaultPassword = Hash::make(env('IMPORT_DEFAULT_PASSWORD', 'UI@2026')); // hash once; the model's hashed cast skips already-hashed values
        $facultiesCreated = [];
        $departmentsCreated = [];
        $unitsCreated = [];

        DB::beginTransaction();
        
        try {
            foreach ($previewData as $item) {
                if ($onProgress && $processed > 0 && $processed % $step === 0) {
                    $onProgress($processed, $total, $imported, $failed);
                }
                $processed++;

                $row = $item['row'];
                $data = $item['data'];

                // Basic validation
                if (empty($data['staff_no']) || empty($data['name']) || empty($data['email'])) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => ['Staff number, name, and email are required'],
                    ];
                    continue;
                }

                // Check for duplicate email or staff_no
                if (User::where('email', $data['email'])->exists()) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => ["Email '{$data['email']}' already exists"],
                    ];
                    continue;
                }

                if (User::where('staff_no', $data['staff_no'])->exists()) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => ["Staff number '{$data['staff_no']}' already exists"],
                    ];
                    continue;
                }

                // Auto-map faculty and department
                try {
                    $unit = $this->findOrCreateOrganization($data, $facultiesCreated, $departmentsCreated, $unitsCreated);
                } catch (\Exception $e) {
                    $failed++;
                    $errors[] = [
                        'row' => $row,
                        'data' => $data,
                        'errors' => ['Organization mapping failed: ' . $e->getMessage()],
                    ];
                    continue;
                }

                // Determine role from category
                $role = 'staff';
                if (!empty($data['category'])) {
                    $categoryLower = strtolower($data['category']);
                    if (strpos($categoryLower, 'admin') !== false) {
                        $role = 'admin';
                    } elseif (strpos($categoryLower, 'head') !== false) {
                        $role = 'unit_head';
                    }
                }

                // Map designation to position
                $position = $this->mapDesignationToPosition($data['designation']);

                try {
                    $user = new User([
                        'staff_no' => $data['staff_no'],
                        'name' => $data['name'],
                        'email' => $data['email'],
                        'title' => $data['title'] ?: null,
                        'designation' => $data['designation'] ?: null,
                        'unit_id' => $unit->id,
                        'password' => $defaultPassword,
                        'must_change_password' => true,
                    ]);
                    $user->role = $role;
                    $user->position = $position;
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

            DB::commit();
            $onProgress && $onProgress($total, $total, $imported, $failed);
            
            return [
                'success' => true,
                'imported' => $imported,
                'failed' => $failed,
                'errors' => $errors,
                'mapping' => [
                    'faculties_created' => array_values(array_unique($facultiesCreated)),
                    'departments_created' => array_values(array_unique($departmentsCreated)),
                    'units_created' => array_values(array_unique($unitsCreated)),
                ],
            ];
        } catch (\Exception $e) {
            DB::rollBack();
            return [
                'success' => false,
                'message' => 'Import failed: ' . $e->getMessage(),
                'imported' => 0,
                'failed' => count($previewData),
                'errors' => [],
            ];
        }
    }

    private function findOrCreateOrganization(array $data, array &$facultiesCreated, array &$departmentsCreated, array &$unitsCreated): Unit
    {
        $facultyName = $data['faculty'] ?: 'General';
        $departmentName = $data['department'] ?: $facultyName;
        
        // Normalize names for matching
        $facultyNameNormalized = $this->normalizeName($facultyName);
        $departmentNameNormalized = $this->normalizeName($departmentName);

        // Find or create faculty
        $faculty = Faculty::whereRaw('LOWER(REPLACE(REPLACE(name, " ", ""), "&", "AND")) = ?', [$facultyNameNormalized])->first();
        
        if (!$faculty) {
            $code = $this->generateUniqueCode($facultyName, Faculty::class);
            $faculty = Faculty::create([
                'name' => $facultyName,
                'code' => $code,
            ]);
            $facultiesCreated[] = $facultyName;
        }

        // Find or create department
        $department = Department::where('faculty_id', $faculty->id)
            ->whereRaw('LOWER(REPLACE(REPLACE(name, " ", ""), "&", "AND")) = ?', [$departmentNameNormalized])
            ->first();
        
        if (!$department) {
            $code = $this->generateUniqueCode($departmentName, Department::class, ['faculty_id' => $faculty->id]);
            $department = Department::create([
                'faculty_id' => $faculty->id,
                'name' => $departmentName,
                'code' => $code,
            ]);
            $departmentsCreated[] = $departmentName;
        }

        // Find or create unit (use department name as default unit name)
        $unit = Unit::where('department_id', $department->id)
            ->whereRaw('LOWER(REPLACE(REPLACE(name, " ", ""), "&", "AND")) = ?', [$departmentNameNormalized])
            ->first();
        
        if (!$unit) {
            $code = $this->generateUniqueCode($departmentName, Unit::class, ['department_id' => $department->id]);
            $unit = Unit::create([
                'department_id' => $department->id,
                'name' => $departmentName,
                'code' => $code,
            ]);
            $unitsCreated[] = $departmentName;
        }

        return $unit;
    }

    private function normalizeName(string $name): string
    {
        // Remove spaces, convert to lowercase, and normalize common variations
        $normalized = strtolower(str_replace([' ', '&'], ['', 'and'], $name));
        return $normalized;
    }

    private function generateCode(string $name): string
    {
        // Generate a code from the name (first letters of words, up to 10 chars)
        $words = explode(' ', strtoupper($name));
        $code = '';
        foreach ($words as $word) {
            if (!empty($word)) {
                $code .= $word[0];
            }
        }
        return substr($code, 0, 10);
    }

    private function generateUniqueCode(string $name, string $modelClass, array $extraConditions = []): string
    {
        // Start with the basic code
        $baseCode = $this->generateCode($name);
        $code = $baseCode;
        $counter = 1;

        // Keep trying until we find a unique code
        while (true) {
            $query = $modelClass::where('code', $code);
            
            // Add extra conditions (e.g., faculty_id for departments)
            foreach ($extraConditions as $key => $value) {
                $query->where($key, $value);
            }
            
            if (!$query->exists()) {
                return $code;
            }
            
            // If code exists, append a number
            $counter++;
            $suffix = (string)$counter;
            $maxBaseLength = 10 - strlen($suffix);
            $code = substr($baseCode, 0, $maxBaseLength) . $suffix;
        }
    }

    private function mapDesignationToPosition(?string $designation): ?string
    {
        if (empty($designation)) return null;

        $designationLower = strtolower(trim($designation));
        
        // Vice-Chancellor
        if (strpos($designationLower, 'vice-chancellor') !== false || 
            strpos($designationLower, 'vice chancellor') !== false ||
            strpos($designationLower, 'vc') === 0) {
            return 'VC';
        }
        
        // Deputy Vice-Chancellor
        if ((strpos($designationLower, 'deputy') !== false && strpos($designationLower, 'vice') !== false) ||
            strpos($designationLower, 'dvc') !== false) {
            return 'DVC';
        }
        
        // Dean
        if (strpos($designationLower, 'dean') !== false) {
            return 'Dean';
        }
        
        // Head of Department
        if ((strpos($designationLower, 'head') !== false && strpos($designationLower, 'department') !== false) ||
            strpos($designationLower, 'hod') !== false) {
            return 'HOD';
        }
        
        // Registrar
        if (strpos($designationLower, 'registrar') !== false) {
            return 'Registrar';
        }
        
        // Bursar
        if (strpos($designationLower, 'bursar') !== false) {
            return 'Bursar';
        }
        
        // Director (various types)
        if (strpos($designationLower, 'director') !== false) {
            return 'Director';
        }

        // For other designations (lecturers, officers, supervisors, etc.),
        // return null as they are not executive positions. The raw designation
        // is still stored on the user for printing and addressed-to pickers.
        return null;
    }
}
