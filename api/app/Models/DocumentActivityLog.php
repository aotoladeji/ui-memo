<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DocumentActivityLog extends Model
{
    protected $guarded = ['id'];

    protected $casts = ['meta' => 'array'];

    public function document()
    {
        return $this->belongsTo(ManagedDocument::class, 'document_id');
    }

    public function actor()
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public static function record(ManagedDocument $document, ?User $actor, string $action, ?string $summary = null, array $meta = []): self
    {
        return static::create([
            'document_id' => $document->id,
            'actor_id' => $actor?->id,
            'action' => $action,
            'summary' => $summary,
            'meta' => $meta,
        ]);
    }
}
