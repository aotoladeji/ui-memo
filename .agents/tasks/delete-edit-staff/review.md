# Code Review: Delete and Edit Staff Functionality

## Review Summary
**Verdict**: CHANGES_REQUESTED

The implementation covers the basic requirements for edit and delete functionality but has 1 critical blocker that must be addressed before approval.

---

## Critical Blocker

### ❌ Blocker 1: Missing Frontend Guard to Prevent Current User Self-Deletion UI
**Files**: 
- `web/src/features/admin/PeoplePage.tsx:156-171`

**Issue**: The frontend displays the delete button for the currently logged-in user without disabling it. While the backend correctly prevents self-deletion (line 100 in `UserAdminController.php`: `$user->id !== $r->user()->id`), users can still click the delete button for themselves, receive a 403 error, and see an unhelpful error message.

**Evidence**:

Backend protection exists (UserAdminController.php:100):
```php
abort_unless($this->scope->canUser($r->user(), $user) && $user->id !== $r->user()->id, 403);
```

Frontend renders delete button for all users without checking current user ID (PeoplePage.tsx:156-171):
```typescript
<button
  onClick={() => handleDeleteClick(u)}
  className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
  title="Delete staff member"
>
  <Trash2 size={18} />
</button>
```

**User-Visible Consequence**: When an admin clicks the delete button for themselves, they see a generic "Failed to delete user" error message rather than a clear indication that self-deletion is not allowed. This creates a confusing user experience.

**Required Fix**: Add a check in the frontend to disable or hide the delete button for the current user. The EditStaffModal already fetches current user data via `useQuery({ queryKey: ['auth-me'], ...})`. Use the same pattern in the main component:

```typescript
// In PeoplePage component, add:
const { data: currentUser } = useQuery({
  queryKey: ['auth-me'],
  queryFn: async () => (await api.get('/auth/me')).data,
});

// Then in the table row rendering, conditionally disable the delete button:
<button
  onClick={() => handleDeleteClick(u)}
  disabled={currentUser?.id === u.id}
  className={`p-2 rounded-lg transition-colors ${
    currentUser?.id === u.id 
      ? 'text-gray-400 cursor-not-allowed' 
      : 'text-red-600 hover:bg-red-50'
  }`}
  title={currentUser?.id === u.id ? "Cannot delete yourself" : "Delete staff member"}
>
  <Trash2 size={18} />
</button>
```

---

## Verified Functionality ✅

The following requirements are correctly implemented:

### ✅ 1. Delete Staff Feature - Backend
**File**: `api/app/Http/Controllers/Api/V1/Admin/UserAdminController.php:100-105`

- DELETE endpoint exists and is protected by role middleware
- Implements soft delete by setting `is_active` to false (preserves memo history)
- Invalidates user tokens after deletion
- Prevents self-deletion: `$user->id !== $r->user()->id`
- Checks authorization via AdminScopeGuard

```php
public function destroy(Request $r, User $user)
{
    abort_unless($this->scope->canUser($r->user(), $user) && $user->id !== $r->user()->id, 403);
    $user->update(['is_active' => false]);
    $user->tokens()->delete();
    return response()->noContent();
}
```

### ✅ 2. Delete Staff Feature - Frontend
**File**: `web/src/features/admin/PeoplePage.tsx:84-111,296-335`

- Delete button with trash icon added to each staff row
- Confirmation dialog displays user's name
- Clear warning message about account deactivation
- Loading states during deletion
- Invalidates query cache after successful deletion
- Shows success/error messages

The dialog correctly warns users:
```typescript
<p className="text-red-900 font-medium">
  Are you sure you want to delete <strong>{selectedUser?.name}</strong>?
</p>
<p className="text-red-700 text-sm mt-2">
  This will deactivate the user account. The user will no longer be able to log in.
</p>
```

### ✅ 3. Edit Staff Feature - Backend
**File**: `api/app/Http/Controllers/Api/V1/Admin/UserAdminController.php:52-96`

Correctly updated to support editing:
- `email` - with uniqueness validation excluding current user
- `staff_no` - with uniqueness validation excluding current user
- `name`, `title`, `unit_id` - basic validation
- `role` - validated to `admin|unit_head|staff` with SuperAdmin restriction for admin role
- `position` - validated to enum values (HOD, Dean, VC, DVC, Registrar, Bursar, Director)
- `is_executive` - boolean flag
- `can_send_global_broadcast` - boolean flag with SuperAdmin-only restriction

Proper handling of guarded fields:
```php
// Handle role separately as it's guarded
if (isset($d['role'])) {
    $user->role = $d['role'];
    unset($d['role']);
}

// Handle position separately as it's guarded
if (array_key_exists('position', $d)) {
    $user->position = $d['position'];
    unset($d['position']);
}
```

Returns fresh model data after update:
```php
$user->update($d);
$user->save();
return $user->fresh();
```

### ✅ 4. Edit Staff Feature - Frontend
**File**: `web/src/features/admin/PeoplePage.tsx:522-740`

Complete EditStaffModal component with:
- Pre-filled form data using useEffect hook
- All required fields: staff_no, name, email, title, unit_id, role, position
- Executive member checkbox
- Global broadcast permission checkbox (SuperAdmin only)
- Fetches current user to check if SuperAdmin
- Conditionally hides admin role option for non-SuperAdmins
- Conditionally hides global broadcast permission for non-SuperAdmins
- Professional styling matching create staff button
- Loading states with spinning icon
- Error handling with alert messages

```typescript
useEffect(() => {
  if (user && open) {
    setFormData({
      staff_no: user.staff_no || '',
      name: user.name || '',
      email: user.email || '',
      title: user.title || '',
      unit_id: user.unit_id?.toString() || '',
      role: user.role || 'staff',
      position: user.position || '',
      is_executive: user.is_executive || false,
      can_send_global_broadcast: user.can_send_global_broadcast || false,
    });
  }
}, [user, open]);
```

### ✅ 5. UI Improvements
**File**: `web/src/features/admin/PeoplePage.tsx:142-171`

- Added Actions column to staff table
- Edit button with Pencil icon (brand-600 color)
- Delete button with Trash2 icon (red-600 color)
- Hover effects: `hover:bg-brand-50` and `hover:bg-red-50`
- Professional styling consistent with create staff button
- Proper spacing with flexbox gap

### ✅ 6. Authorization Checks
**Multiple files**

Backend authorization properly enforced:
- Route middleware: `role:super_admin,admin` (api/routes/api.php:49)
- AdminScopeGuard: Checks if admin has permission to manage user (UserAdminController.php:52)
- SuperAdmin-only restrictions:
  - Assigning admin role (UserAdminController.php:67-69)
  - Modifying can_send_global_broadcast (UserAdminController.php:70-72)
- Self-deletion prevention (UserAdminController.php:100)

Frontend authorization awareness:
- Fetches current user to check SuperAdmin status
- Conditionally shows admin role option
- Conditionally shows global broadcast permission

### ✅ 7. Data Model Support
**File**: `api/app/Models/User.php:13`

User model correctly guards sensitive fields:
```php
protected $guarded = ['id', 'can_send_global_broadcast', 'role', 'position'];
```

This is why the controller manually sets these fields instead of mass-assigning them.

### ✅ 8. Interface Type Definition
**File**: `web/src/features/admin/PeoplePage.tsx:8`

Row interface updated to include all fields needed for editing:
```typescript
interface Row { 
  id: number; 
  name: string; 
  staff_no: string; 
  email: string; 
  title: string | null; 
  role: string; 
  position: string | null; 
  is_active: boolean; 
  is_executive: boolean; 
  can_send_global_broadcast: boolean; 
  unit_id: number; 
  unit?: { id: number; name: string } 
}
```

---

## Verification Evidence

According to commit message:
- npm run build: Successful, PeoplePage-D4mRS7tH.js (26.43 kB) generated ✅
- Routes verified: PATCH /admin/users/{user} and DELETE /admin/users/{user} exist ✅
- Authorization middleware in place (role:super_admin,admin) ✅
- TypeScript compilation passed with no errors ✅

---

## Compliance with User Request

Original user request (message 12): "delete staff should be included, edit staff info too"

**Verification**:
1. ✅ Delete staff functionality implemented with confirmation dialog
2. ✅ Edit staff functionality implemented with all editable fields
3. ✅ Both operations have proper authorization
4. ✅ Professional UI with icons and hover effects
5. ⚠️ Minor UX issue: delete button shows for current user (blocker 1)

---

## Summary

The implementation is nearly complete and well-architected. The backend properly prevents all dangerous operations including self-deletion. However, there is one UX blocker where the frontend allows users to attempt self-deletion, leading to a confusing error experience. Once this frontend guard is added, the implementation will be production-ready and fully meet all requirements.
