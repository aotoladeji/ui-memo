<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Department extends Model
{
    use SoftDeletes;

    protected $table = 'departments';

    protected $fillable = [
        'faculty_id',
        'name',
        'code',
        'dept_category',
        'has_logo',
        'logo_path',
        'template_config',
    ];

    protected $casts = [
        'has_logo' => 'boolean',
        'template_config' => 'array',
    ];

    public function faculty() { return $this->belongsTo(Faculty::class); }
    public function units() { return $this->hasMany(Unit::class); }
    public function account() { return $this->belongsTo(User::class, 'account_user_id'); }
}
