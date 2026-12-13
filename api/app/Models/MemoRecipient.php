<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MemoRecipient extends Model
{
    protected $guarded = ['id'];
    protected $casts = [
        'delivered_at' => 'datetime',
        'read_at' => 'datetime',
        'forwarded_at' => 'datetime',
        'is_hidden_recipient' => 'boolean',
    ];

    public function route() { return $this->belongsTo(MemoRoute::class, 'route_id'); }

    protected static function booted(): void
    {
        // Rows are delivered on creation unless the caller explicitly marks them pending (delivered_at => null).
        static::creating(function (self $r) {
            if (!array_key_exists('delivered_at', $r->getAttributes())) {
                $r->delivered_at = now();
            }
        });
    }
    public function memo() { return $this->belongsTo(Memo::class); }
    public function user() { return $this->belongsTo(User::class); }
}
