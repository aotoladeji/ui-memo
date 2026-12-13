<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Templates can be set at any level of the organization. A unit inherits its
 * department's template, which inherits the faculty's template when the lower
 * level has not been customised.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('faculties', function (Blueprint $table) {
            $table->json('template_config')->nullable()->after('code');
        });

        Schema::table('units', function (Blueprint $table) {
            $table->json('template_config')->nullable()->after('code');
        });
    }

    public function down(): void
    {
        Schema::table('units', function (Blueprint $table) {
            $table->dropColumn('template_config');
        });

        Schema::table('faculties', function (Blueprint $table) {
            $table->dropColumn('template_config');
        });
    }
};
