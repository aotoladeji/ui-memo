<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DocumentRecipient extends Model
{
    protected $guarded = ['id'];

    protected $casts = [
        'delivered_at' => 'datetime',
        'read_at' => 'datetime',
    ];

    public function document()
    {
        return $this->belongsTo(ManagedDocument::class, 'document_id');
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
