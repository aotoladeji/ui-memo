<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Distribution targets are a labelled, printed audience that may include
 * hidden (BCC-style) members. They are deliberately separate from the stored
 * template so each viewer can be shown a different list.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('memo_distribution_targets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('memo_id')->constrained('memos')->cascadeOnDelete();
            $table->string('target_type', 20);          // faculty | unit | user
            $table->unsignedBigInteger('target_id');
            $table->string('label', 255);               // name snapshot at send time
            $table->boolean('hidden')->default(false);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();

            $table->index(['memo_id', 'sort_order'], 'ix_distribution_memo');
        });

        Schema::table('memo_recipients', function (Blueprint $table) {
            $table->boolean('is_hidden_recipient')->default(false)->after('recipient_type');
        });

        Schema::table('memo_send_outboxes', function (Blueprint $table) {
            $table->json('payload')->nullable()->after('recipient_ids');
        });
    }

    public function down(): void
    {
        Schema::table('memo_send_outboxes', function (Blueprint $table) {
            $table->dropColumn('payload');
        });

        Schema::table('memo_recipients', function (Blueprint $table) {
            $table->dropColumn('is_hidden_recipient');
        });

        Schema::dropIfExists('memo_distribution_targets');
    }
};
