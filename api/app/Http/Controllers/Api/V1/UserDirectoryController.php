<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;

class UserDirectoryController extends Controller
{
    /** Recipient picker. Returns minimal fields only. */
    public function index(Request $r)
    {
        $s = trim((string) $r->query('q', ''));
        return User::where('is_active', 1)->where('id', '!=', $r->user()->id)
            ->where('role', '!=', 'org_account')   // organization logins are not people and are never memo recipients
            ->when($s, fn ($q) => $q->where(fn ($w) => $w->where('name', 'like', "%$s%")->orWhere('staff_no', 'like', "$s%")
                ->orWhere('title', 'like', "%$s%")->orWhere('position', 'like', "%$s%")->orWhere('designation', 'like', "%$s%")))
            ->orderBy('name')->limit(20)->get(['id', 'name', 'unit_id', 'title', 'position', 'designation']);
    }
}
