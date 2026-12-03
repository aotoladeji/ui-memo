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
    private array $mappingResults = [];

    public function import(string $filePath): array
    {
        try {
            $spreadsheet = IOFactory::load($filePath);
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
                $lowerHeader = strtolower($header);
                if (strpos($lowerHeader, 'pf') !== false || strpos($lowerHeader, 'number') !== false) {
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

                $this->preview[] = [
                    'row' => $i + 1,
                    'data' => $data,
                ];
            }

            return [
                'success' => true,
                'preview' => $this->preview,
                'total' => count($this->preview),
                'format' => 'university', // Indicate format detected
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
        $defaultPassword = env('IMPORT_DEFAULT_PASSWORD', 'UI@2026');
        $facultiesCreated = [];
        $departmentsCreated = [];
        $unitsCreated = [];

        DB::beginTransaction();
        
        try {
            foreach ($previewData as $item) {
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
            $faculty = Faculty::create([
                'name' => $facultyName,
                'code' => $this->generateCode($facultyName),
            ]);
            $facultiesCreated[] = $facultyName;
        }

        // Find or create department
        $department = Department::where('faculty_id', $faculty->id)
            ->whereRaw('LOWER(REPLACE(REPLACE(name, " ", ""), "&", "AND")) = ?', [$departmentNameNormalized])
            ->first();
        
        if (!$department) {
            $department = Department::create([
                'faculty_id' => $faculty->id,
                'name' => $departmentName,
                'code' => $this->generateCode($departmentName),
            ]);
            $departmentsCreated[] = $departmentName;
        }

        // Find or create unit (use department name as default unit name)
        $unit = Unit::where('department_id', $department->id)
            ->whereRaw('LOWER(REPLACE(REPLACE(name, " ", ""), "&", "AND")) = ?', [$departmentNameNormalized])
            ->first();
        
        if (!$unit) {
            $unit = Unit::create([
                'department_id' => $department->id,
                'name' => $departmentName,
                'code' => $this->generateCode($departmentName),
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

    private function mapDesignationToPosition(?string $designation): ?string
    {
        if (empty($designation)) return null;

        $designationLower = strtolower($designation);
        
        if (strpos($designationLower, 'vice-chancellor') !== false || strpos($designationLower, 'vice chancellor') !== false) {
            return 'VC';
        }
        if (strpos($designationLower, 'deputy') !== false && strpos($designationLower, 'vice') !== false) {
            return 'DVC';
        }
        if (strpos($designationLower, 'dean') !== false) {
            return 'Dean';
        }
        if (strpos($designationLower, 'head') !== false && strpos($designationLower, 'department') !== false) {
            return 'HOD';
        }
        if (strpos($designationLower, 'registrar') !== false) {
            return 'Registrar';
        }
        if (strpos($designationLower, 'bursar') !== false) {
            return 'Bursar';
        }
        if (strpos($designationLower, 'director') !== false) {
            return 'Director';
        }

        return null;
    }
}
