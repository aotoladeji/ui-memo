<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('sticky_notes', function (Blueprint $table) {
            $table->string('addressed_to')->nullable();
        });
        Schema::table('minutes', function (Blueprint $table) {
            $table->string('addressed_to')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sticky_notes', function (Blueprint $table) {
            $table->dropColumn('addressed_to');
        });
        Schema::table('minutes', function (Blueprint $table) {
            $table->dropColumn('addressed_to');
        });
    }
};
