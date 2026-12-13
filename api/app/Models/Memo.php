<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Memo extends Model
{
    use SoftDeletes;
    protected $guarded = ['id'];
    protected $casts = [
        'sent_at' => 'datetime',
        'thru_chain' => 'array',
        'thru_completed_at' => 'datetime'
    ];

    public function author() { return $this->belongsTo(User::class, 'created_by'); }
    public function drafter() { return $this->belongsTo(User::class, 'drafted_by_id'); }
    public function draftingRequest() { return $this->hasOne(MemoDraftingRequest::class, 'memo_id'); }
    public function document() { return $this->hasOne(MemoDocument::class)->latestOfMany(); }
    public function documents() { return $this->hasMany(MemoDocument::class); }
    public function attachments() { return $this->hasMany(MemoAttachment::class); }
    public function routes() { return $this->hasMany(MemoRoute::class); }
    public function recipients() { return $this->hasMany(MemoRecipient::class); }
    public function distributionTargets() { return $this->hasMany(MemoDistributionTarget::class); }
    public function minutes() { return $this->hasMany(Minute::class); }
    public function contributions() { return $this->hasMany(MemoContribution::class); }

    /** Row-level security: a memo exists for a user only if they hold a recipient row. */
    public function scopeVisibleTo(Builder $q, User $u): Builder
    {
        return $q->whereIn('memos.id', MemoRecipient::select('memo_id')
            ->where('user_id', $u->id)
            ->where(fn ($d) => $d->whereNotNull('delivered_at')->orWhere('recipient_type', 'author')));
    }
}
