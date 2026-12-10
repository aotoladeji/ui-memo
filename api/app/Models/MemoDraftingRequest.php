<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MemoDraftingRequest extends Model
{
    protected $guarded = ['id'];

    protected $casts = [
        'send_authorized' => 'boolean',
    ];

    public const STATUSES = ['assigned', 'submitted', 'approved', 'rejected'];

    public function principal()
    {
        return $this->belongsTo(User::class, 'principal_id');
    }

    public function drafter()
    {
        return $this->belongsTo(User::class, 'drafter_id');
    }

    public function memo()
    {
        return $this->belongsTo(Memo::class);
    }
}
