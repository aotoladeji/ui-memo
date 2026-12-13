<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One entry in a memo's printed DISTRIBUTION block (may be hidden from other recipients). */
class MemoDistributionTarget extends Model
{
    protected $guarded = ['id'];
    protected $casts = ['hidden' => 'boolean'];

    public function memo() { return $this->belongsTo(Memo::class); }
}
