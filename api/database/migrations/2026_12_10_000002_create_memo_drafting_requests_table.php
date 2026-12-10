<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('memo_drafting_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('principal_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('drafter_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('memo_id')->nullable()->constrained('memos')->nullOnDelete();
            $table->string('status', 30)->default('assigned');
            $table->boolean('send_authorized')->default(false);
            $table->string('title', 255)->nullable();
            $table->text('instructions')->nullable();
            $table->timestamps();

            $table->index(['principal_id', 'status']);
            $table->index(['drafter_id', 'status']);
        });

        Schema::table('memos', function (Blueprint $table) {
            $table->foreignId('drafted_by_id')->nullable()->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('memo_drafting_requests');

        Schema::table('memos', function (Blueprint $table) {
            $table->dropConstrainedForeignId('drafted_by_id');
        });
    }
};
