<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ManagedDocument extends Model
{
    protected $guarded = ['id'];

    protected $casts = [
        'sent_at' => 'datetime',
        'version' => 'integer',
    ];

    public function owner()
    {
        return $this->belongsTo(User::class, 'owner_id');
    }

    public function recipients()
    {
        return $this->hasMany(DocumentRecipient::class, 'document_id');
    }

    public function versions()
    {
        return $this->hasMany(DocumentVersion::class, 'document_id');
    }

    public function activityLogs()
    {
        return $this->hasMany(DocumentActivityLog::class, 'document_id');
    }
}
