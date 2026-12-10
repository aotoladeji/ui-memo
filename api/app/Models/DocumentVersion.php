<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DocumentVersion extends Model
{
    protected $guarded = ['id'];

    protected $casts = ['version' => 'integer'];

    public function document()
    {
        return $this->belongsTo(ManagedDocument::class, 'document_id');
    }

    public function changedBy()
    {
        return $this->belongsTo(User::class, 'changed_by');
    }
}
