<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('managed_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('owner_id')->constrained('users')->cascadeOnDelete();
            $table->string('title', 255);
            $table->string('kind', 20)->default('word'); // word | sheet
            $table->longText('content');
            $table->string('status', 30)->default('draft'); // draft | sent
            $table->string('send_mode', 30)->nullable(); // read_only | editable
            $table->timestamp('sent_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->string('storage_path', 255)->nullable();
            $table->string('original_name', 255)->nullable();
            $table->string('mime', 120)->nullable();
            $table->timestamps();

            $table->index(['owner_id', 'status']);
        });

        Schema::create('document_recipients', function (Blueprint $table) {
            $table->id();
            $table->foreignId('document_id')->constrained('managed_documents')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('recipient_type', 30)->default('to');
            $table->timestamp('delivered_at')->nullable();
            $table->timestamp('read_at')->nullable();
            $table->timestamps();

            $table->unique(['document_id', 'user_id']);
            $table->index(['user_id', 'delivered_at']);
        });

        Schema::create('document_versions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('document_id')->constrained('managed_documents')->cascadeOnDelete();
            $table->unsignedInteger('version');
            $table->string('title', 255);
            $table->longText('content');
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('summary', 500)->nullable();
            $table->timestamps();

            $table->unique(['document_id', 'version']);
        });

        Schema::create('document_activity_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('document_id')->constrained('managed_documents')->cascadeOnDelete();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 50);
            $table->string('summary', 500)->nullable();
            $table->json('meta')->nullable();
            $table->timestamps();

            $table->index(['document_id', 'id']);
            $table->index(['document_id', 'action']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('document_activity_logs');
        Schema::dropIfExists('document_versions');
        Schema::dropIfExists('document_recipients');
        Schema::dropIfExists('managed_documents');
    }
};
