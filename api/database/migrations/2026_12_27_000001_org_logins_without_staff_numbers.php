<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Organization logins (faculty / department / unit accounts) have no staff
 * number: they are not people and never appear on a memo. Their only login
 * identifier is the email address. staff_no becomes nullable so those rows
 * can store NULL; existing organization accounts keep their memos but lose
 * the synthetic staff numbers that were generated for them.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('staff_no', 30)->nullable()->change();
        });

        DB::table('users')
            ->where('role', 'org_account')
            ->whereNotNull('staff_no')
            ->update(['staff_no' => null]);
    }

    public function down(): void
    {
        // Restore NOT NULL: give any NULL rows (organization accounts) a
        // synthetic, unique identifier first so the column change succeeds.
        DB::table('users')->whereNull('staff_no')->orderBy('id')->get()->each(function ($user) {
            DB::table('users')
                ->where('id', $user->id)
                ->update(['staff_no' => 'ORG-' . $user->id]);
        });

        Schema::table('users', function (Blueprint $table) {
            $table->string('staff_no', 30)->nullable(false)->change();
        });
    }
};
