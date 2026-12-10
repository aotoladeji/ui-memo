<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MemoAttachment extends Model
{
    protected $guarded = ['id'];

    protected $casts = [
        'size' => 'integer',
    ];

    public function memo()
    {
        return $this->belongsTo(Memo::class);
    }

    public function uploader()
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }
}
