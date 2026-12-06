<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('memo_contributions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('memo_id')->constrained()->cascadeOnDelete();
            $table->foreignId('route_id')->constrained('memo_routes')->cascadeOnDelete();
            $table->foreignId('grantor_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('editor_id')->constrained('users')->cascadeOnDelete();
            $table->string('status', 20)->default('draft');
            $table->string('subject', 255);
            $table->longText('body');
            $table->foreignId('revised_memo_id')->nullable()->constrained('memos')->nullOnDelete();
            $table->timestamps();
            $table->unique(['route_id', 'editor_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('memo_contributions');
    }
};
