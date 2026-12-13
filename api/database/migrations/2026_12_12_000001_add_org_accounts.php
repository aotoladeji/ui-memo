<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Organization login accounts.
 *
 * A faculty, department or unit can own a persistent login. The account is a
 * normal users row with role "org_account" plus its scope columns, so memos and
 * documents it creates survive changes of the human unit head.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('account_scope_type', 20)->nullable()->after('role');
            $table->unsignedBigInteger('account_scope_id')->nullable()->after('account_scope_type');
            $table->index(['account_scope_type', 'account_scope_id'], 'ix_users_account_scope');
        });

        Schema::table('faculties', function (Blueprint $table) {
            $table->unsignedBigInteger('account_user_id')->nullable()->after('code');
            $table->index('account_user_id', 'ix_faculties_account');
        });

        Schema::table('departments', function (Blueprint $table) {
            $table->unsignedBigInteger('account_user_id')->nullable()->after('code');
            $table->index('account_user_id', 'ix_departments_account');
        });

        Schema::table('units', function (Blueprint $table) {
            $table->unsignedBigInteger('account_user_id')->nullable()->after('head_user_id');
            $table->index('account_user_id', 'ix_units_account');
        });
    }

    public function down(): void
    {
        Schema::table('units', function (Blueprint $table) {
            $table->dropIndex('ix_units_account');
            $table->dropColumn('account_user_id');
        });

        Schema::table('departments', function (Blueprint $table) {
            $table->dropIndex('ix_departments_account');
            $table->dropColumn('account_user_id');
        });

        Schema::table('faculties', function (Blueprint $table) {
            $table->dropIndex('ix_faculties_account');
            $table->dropColumn('account_user_id');
        });

        Schema::table('users', function (Blueprint $table) {
            $table->dropIndex('ix_users_account_scope');
            $table->dropColumn(['account_scope_type', 'account_scope_id']);
        });
    }
};
