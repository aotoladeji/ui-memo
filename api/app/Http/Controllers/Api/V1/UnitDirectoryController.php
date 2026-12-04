<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Unit;
use Illuminate\Http\JsonResponse;

class UnitDirectoryController extends Controller
{
    public function index(): JsonResponse
    {
        $units = Unit::query()->with('department:id,name')->orderBy('name')->get()
            ->map(fn (Unit $unit) => [
                'id' => $unit->id,
                'name' => $unit->name,
                'department_id' => $unit->department_id,
                'department_name' => $unit->department?->name,
            ]);

        return response()->json($units);
    }
}
