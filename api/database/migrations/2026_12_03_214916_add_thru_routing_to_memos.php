<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('memos', function (Blueprint $table) {
            $table->json('thru_chain')->nullable()->after('routing_type');
            $table->integer('current_thru_index')->default(0)->after('thru_chain');
            $table->timestamp('thru_completed_at')->nullable()->after('current_thru_index');
        });

        Schema::table('memo_recipients', function (Blueprint $table) {
            $table->timestamp('forwarded_at')->nullable()->after('read_at');
            $table->integer('recipient_order')->default(0)->after('recipient_type');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('memos', function (Blueprint $table) {
            $table->dropColumn(['thru_chain', 'current_thru_index', 'thru_completed_at']);
        });

        Schema::table('memo_recipients', function (Blueprint $table) {
            $table->dropColumn(['forwarded_at', 'recipient_order']);
        });
    }
};
