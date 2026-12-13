<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Faculty extends Model
{
    use SoftDeletes;
    protected $table = 'faculties';
    protected $guarded = ['id'];
    protected $casts = ['template_config' => 'array'];
    public function departments() { return $this->hasMany(Department::class); }
    public function account() { return $this->belongsTo(User::class, 'account_user_id'); }
}
