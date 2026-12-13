<?php

use App\Http\Controllers\Api\V1\{AnnotationController, AuthController, DocumentController, FacultyDirectoryController, ForwardController, MemoController, MemoContributionController, MemoDraftingController, MemoTrackingController, MinuteController, NoteController, UnitDirectoryController, UserDirectoryController};
use App\Http\Controllers\Api\V1\Admin\{OrgAccountController, OrgController, UserAdminController};
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    Route::post('auth/login', [AuthController::class, 'login'])->middleware('throttle:10,1');
    Route::post('auth/forgot-password', [AuthController::class, 'forgotPassword'])->middleware('throttle:5,1');
    Route::post('auth/reset-password', [AuthController::class, 'resetPassword'])->middleware('throttle:5,1');

    Route::middleware(['auth:sanctum', 'require.password.change'])->group(function () {
        Route::get('auth/me', [AuthController::class, 'me']);
        Route::post('auth/logout', [AuthController::class, 'logout']);
        Route::post('auth/change-password', [AuthController::class, 'changePassword']);
        Route::get('users/search', [UserDirectoryController::class, 'index']);
        Route::get('units', [UnitDirectoryController::class, 'index']);
        Route::get('faculties', [FacultyDirectoryController::class, 'index']);

        // Memos
        Route::get('memos', [MemoController::class, 'index']);
        Route::get('memos/unread-count', [MemoController::class, 'unreadCount']);
        Route::post('memos', [MemoController::class, 'store']);
        Route::get('memos/{memo}', [MemoController::class, 'show']);
        Route::patch('memos/{memo}/template', [MemoController::class, 'updateTemplate']);
        Route::get('memos/{memo}/file', [MemoController::class, 'file']);
        Route::post('memos/{memo}/attachments', [MemoController::class, 'storeAttachment']);
        Route::get('memos/{memo}/attachments/{attachment}/file', [MemoController::class, 'downloadAttachment']);
        Route::post('memos/{memo}/send', [MemoController::class, 'send']);
        Route::get('memos/{memo}/contributions', [MemoContributionController::class, 'index']);
        Route::put('memos/{memo}/contributions/{contribution}', [MemoContributionController::class, 'save']);
        Route::post('memos/{memo}/contributions/{contribution}/accept', [MemoContributionController::class, 'accept']);
        Route::post('memos/{memo}/complete', [ForwardController::class, 'complete']);

        // Standalone document management: editable Word/spreadsheet documents, sending, versions and change tracking.
        Route::get('documents', [DocumentController::class, 'index']);
        Route::post('documents', [DocumentController::class, 'store']);
        Route::post('documents/upload', [DocumentController::class, 'upload']);
        Route::get('documents/{document}', [DocumentController::class, 'show']);
        Route::patch('documents/{document}', [DocumentController::class, 'update']);
        Route::post('documents/{document}/send', [DocumentController::class, 'send']);
        Route::get('documents/{document}/tracking', [DocumentController::class, 'tracking']);
        Route::get('documents/{document}/download', [DocumentController::class, 'download']);

        // On-behalf drafting: assignment and review for unit heads / principal officers; assigned drafters can prepare drafts.
        Route::get('drafting-requests', [MemoDraftingController::class, 'index']);
        Route::post('drafting-requests', [MemoDraftingController::class, 'store']);
        Route::get('drafting-requests/{memoDraftingRequest}', [MemoDraftingController::class, 'show']);
        Route::post('drafting-requests/{memoDraftingRequest}/submit', [MemoDraftingController::class, 'submit']);
        Route::post('drafting-requests/{memoDraftingRequest}/approve', [MemoDraftingController::class, 'approve']);
        Route::post('drafting-requests/{memoDraftingRequest}/reject', [MemoDraftingController::class, 'reject']);

        // Annotations, notes, replies
        Route::put('memos/{memo}/annotations', [AnnotationController::class, 'sync'])->middleware('throttle:120,1');
        Route::delete('annotations/{annotation}', [AnnotationController::class, 'destroy']);
        Route::post('memos/{memo}/notes', [NoteController::class, 'store']);
        Route::patch('notes/{note}', [NoteController::class, 'update']);
        Route::delete('notes/{note}', [NoteController::class, 'destroy']);
        Route::post('notes/{note}/replies', [NoteController::class, 'reply'])->middleware('throttle:60,1');

        // Minutes
        Route::post('memos/{memo}/minutes', [MinuteController::class, 'store']);
        Route::post('minutes', [MinuteController::class, 'store']);
        Route::patch('minutes/{minute}', [MinuteController::class, 'update']);
        Route::delete('minutes/{minute}', [MinuteController::class, 'destroy']);
        Route::post('minutes/{minute}/replies', [MinuteController::class, 'reply']);

        // Forwarding with selective masking
        Route::post('memos/{memo}/forward', [ForwardController::class, 'store']);
        Route::post('memos/{memo}/forward-preview', [ForwardController::class, 'preview']);

        // THRU routing and tracking
        Route::get('memos/{memo}/tracking', [MemoTrackingController::class, 'show']);
        Route::post('memos/{memo}/forward-thru', [MemoTrackingController::class, 'forwardThru']);
        Route::post('memos/{memo}/forward-thru-preview', [MemoTrackingController::class, 'previewForwardThru']);

        // Department logo (viewable by authenticated users)
        Route::get('departments/{department}/logo', [OrgController::class, 'showLogo']);

        // Effective template for the compose screen (unit -> department -> faculty -> default).
        Route::get('templates/effective', [OrgController::class, 'effectiveTemplate']);

        // Administration
        Route::prefix('admin')->group(function () {
            // Organization accounts may read the tree and manage their own units/people;
            // only SuperAdmin and scoped Admins may create departments or org logins.
            Route::middleware('role:super_admin,admin,org_account')->group(function () {
                Route::get('org', [OrgController::class, 'tree']);
                Route::post('units', [OrgController::class, 'storeUnit']);
                Route::patch('units/{unit}', [OrgController::class, 'updateUnit']);
                Route::delete('units/{unit}', [OrgController::class, 'destroyUnit']);

                // Template configuration for the organization the account belongs to.
                Route::get('faculties/{faculty}/template', [OrgController::class, 'getFacultyTemplate']);
                Route::put('faculties/{faculty}/template', [OrgController::class, 'updateFacultyTemplate']);
                Route::get('departments/{department}/template', [OrgController::class, 'getTemplate']);
                Route::put('departments/{department}/template', [OrgController::class, 'updateTemplate']);
                Route::get('units/{unit}/template', [OrgController::class, 'getUnitTemplate']);
                Route::put('units/{unit}/template', [OrgController::class, 'updateUnitTemplate']);
            });
            Route::middleware('role:super_admin,admin')->group(function () {
                Route::post('departments', [OrgController::class, 'storeDepartment']);
                Route::patch('departments/{department}', [OrgController::class, 'updateDepartment']);
                Route::delete('departments/{department}', [OrgController::class, 'destroyDepartment']);
                Route::post('departments/{department}/logo', [OrgController::class, 'uploadLogo']);
            });
            Route::middleware('role:super_admin,admin,org_account')->group(function () {
                Route::get('users', [UserAdminController::class, 'index']);
                Route::post('users', [UserAdminController::class, 'store']);
                Route::patch('users/{user}', [UserAdminController::class, 'update']);
                Route::delete('users/{user}', [UserAdminController::class, 'destroy']);
            });
            Route::middleware('role:super_admin,admin')->group(function () {
                Route::post('org-accounts', [OrgAccountController::class, 'store']);
                Route::patch('org-accounts/{user}', [OrgAccountController::class, 'update']);
                Route::delete('org-accounts/{user}', [OrgAccountController::class, 'destroy']);
            });
            Route::middleware('role:super_admin')->group(function () {
                Route::post('faculties', [OrgController::class, 'storeFaculty']);
                Route::patch('faculties/{faculty}', [OrgController::class, 'updateFaculty']);
                Route::delete('faculties/{faculty}', [OrgController::class, 'destroyFaculty']);
                Route::patch('users/{user}/permissions', [UserAdminController::class, 'permissions']);
                Route::post('admins/{user}/scopes', [UserAdminController::class, 'assignScope']);
                Route::delete('admins/{user}/scopes/{scope}', [UserAdminController::class, 'removeScope']);
                Route::post('users/import-preview', [UserAdminController::class, 'importPreview']);
                Route::post('users/import-process', [UserAdminController::class, 'importProcess']);
                Route::get('users/import-status', [UserAdminController::class, 'importStatus']);
            });
        });
    });
});
