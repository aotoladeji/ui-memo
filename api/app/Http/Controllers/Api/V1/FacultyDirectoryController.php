<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Faculty;
use Illuminate\Http\JsonResponse;

class FacultyDirectoryController extends Controller
{
    /** Faculty picker for memo distribution. Minimal fields only. */
    public function index(): JsonResponse
    {
        return response()->json(
            Faculty::query()->orderBy('name')->get(['id', 'name', 'code'])
        );
    }
}
