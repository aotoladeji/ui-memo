<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // The person's actual job designation, e.g. "System Analyst" or
            // "Network Administrator". `title` is an honorific (Mr/Mrs) and
            // `position` holds the recognised executive role codes.
            $table->string('designation', 160)->nullable()->after('title');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('designation');
        });
    }
};
