# Review: THRU Routing Feature Implementation

## Evidence Review

Reviewed commit `0ad6ccf` and recorded verification evidence showing:
- Backend tests: 57 tests, 461 assertions passing
- Frontend build: Successful without errors
- Implementation covers Steps 3-14 from FEAT-002 and FEAT-003

## Files Examined

**Backend:**
- `api/app/Actions/SendMemo.php` - THRU chain setup
- `api/app/Actions/ForwardToNextInChain.php` - Chain progression logic
- `api/app/Http/Controllers/Api/V1/MemoTrackingController.php` - Tracking endpoints
- `api/app/Http/Controllers/Api/V1/MemoController.php` - Send and show endpoints
- `api/app/Jobs/FanOutRecipients.php` - TO recipient delivery logic
- `api/routes/api.php` - Route registration
- `api/tests/Feature/ThruRoutingTest.php` - Test coverage

**Frontend:**
- `web/src/shared/types.ts` - TypeScript interfaces
- `web/src/features/memo-compose/ComposePage.tsx` - THRU field in compose
- `web/src/features/memo-viewer/components/SendDialog.tsx` - THRU field in send
- `web/src/features/memo-viewer/MemoPage.tsx` - Forward button and tracking tab
- `web/src/features/memo-viewer/components/TrackingTimeline.tsx` - Timeline component
- `web/src/features/inbox/MemoListPage.tsx` - Badge implementation

---

## Findings

### BLOCKER 1: Missing THRU fields in MemoController::show() response

**Location:** `api/app/Http/Controllers/Api/V1/MemoController.php:271-273`

**Issue:**
```php
'memo' => $memo->only('id', 'ref_no', 'subject', 'priority', 'status', 'routing_type', 'created_by'),
```

The show method returns only a subset of memo fields but omits the new THRU routing fields that the frontend TypeScript interface expects:
- `thru_chain`
- `current_thru_index`
- `thru_completed_at`

**Evidence:**
The TypeScript interface in `web/src/shared/types.ts:36-39` declares these fields:
```typescript
thru_chain?: number[] | null;
current_thru_index?: number;
thru_completed_at?: string | null;
```

The frontend MemoPage component reads these fields (line 125):
```typescript
const isCurrentThruPerson = tracking && tracking.memo.has_thru_chain && 
  tracking.thru_chain.some(r => r.user.id === me.id && r.is_current && !r.forwarded_at);
```

However, the tracking query relies on the separate tracking endpoint. The main concern is that if any frontend code attempts to check `data.memo.thru_chain` from the show endpoint, it will be undefined.

**User-Visible Consequence:**
Frontend cannot determine if a memo has a THRU chain without calling the separate tracking endpoint. This may cause the "Forward to Next in Chain" button logic to fail or not display correctly when viewing a memo.

**Correction:**
In `MemoController.php` line 271-273, change:
```php
'memo' => $memo->only('id', 'ref_no', 'subject', 'priority', 'status', 'routing_type', 'created_by'),
```
to:
```php
'memo' => $memo->only('id', 'ref_no', 'subject', 'priority', 'status', 'routing_type', 'created_by', 'thru_chain', 'current_thru_index', 'thru_completed_at'),
```

---

### BLOCKER 2: Send endpoint doesn't accept thru_user_ids parameter

**Location:** `api/app/Http/Controllers/Api/V1/MemoController.php:238-242`

**Issue:**
```php
public function send(Request $r, Memo $memo, SendMemo $send)
{
    $d = $r->validate(['recipient_ids' => 'array', 'recipient_ids.*' => 'integer|exists:users,id']);
    $send->handle($r->user(), $memo, $d['recipient_ids'] ?? []);
    return ['status' => 'sent'];
}
```

The send method validates only `recipient_ids` but the frontend SendDialog component (line 36-37) sends:
```typescript
await api.post(`/memos/${memoId}/send`, { 
  recipient_ids: to.map((u) => u.id),
  thru_user_ids: thru.map((u) => u.id)
});
```

The `thru_user_ids` parameter is not validated and is never passed to `SendMemo::handle()`, even though that action accepts and uses it (line 11):
```php
public function handle(User $u, Memo $memo, array $recipientIds = [], array $thruUserIds = []): Memo
```

**Evidence:**
Step 3 requirement: "Accept optional thru_user_ids array parameter" in SendMemo action - the action supports it but the controller endpoint doesn't expose it.

Frontend test scenario (Step 14, check #1): "Create memo with THRU chain (User B → User C)" - this cannot work because thru_user_ids is silently ignored.

**User-Visible Consequence:**
When a user selects THRU approvers in the UI and clicks Send, the THRU chain is completely ignored. The memo goes directly to TO recipients without any approval routing. This is a critical failure of the entire feature.

**Correction:**
In `MemoController.php` lines 238-242, change:
```php
public function send(Request $r, Memo $memo, SendMemo $send)
{
    $d = $r->validate([
        'recipient_ids' => 'array', 
        'recipient_ids.*' => 'integer|exists:users,id',
        'thru_user_ids' => 'array',
        'thru_user_ids.*' => 'integer|exists:users,id'
    ]);
    $send->handle($r->user(), $memo, $d['recipient_ids'] ?? [], $d['thru_user_ids'] ?? []);
    return ['status' => 'sent'];
}
```

---

## Verification of Other Requirements

✅ **ForwardToNextInChain action** (Step 4): Correctly validates current user, updates forwarded_at, increments index, delivers to next THRU or completes chain.

✅ **MemoTrackingController** (Step 5): Both show() and forwardThru() methods implemented correctly with proper visibility checks.

✅ **Routes registered** (Step 6): Both GET `/memos/{memo}/tracking` and POST `/memos/{memo}/forward-thru` are present in `api/routes/api.php:60-61`.

✅ **ThruRoutingTest** (Step 7): Comprehensive test suite with 7 tests covering send, forward, chain completion, tracking endpoint, and access control.

✅ **TypeScript types** (Step 8): All interfaces correctly defined in `types.ts`.

✅ **Frontend THRU field** (Steps 9, 10): Both ComposePage and SendDialog include THRU user picker with ordered list display.

✅ **TrackingTimeline component** (Step 11): Complete implementation with icons, status badges, and timestamps.

✅ **Tracking tab** (Step 12): MemoPage includes tracking tab toggle and conditional rendering.

✅ **Inbox badge** (Step 13): MemoListPage shows orange "Awaiting Your Forward" badge when `awaiting_thru_forward` is true.

✅ **MemoController::index()** includes `awaiting_thru_forward` flag logic (lines 61-65).

✅ **FanOutRecipients job** correctly withholds TO recipient delivery when active THRU chain exists (lines 48-50).

---

## Approved Behavior Trade-offs

The implementation correctly follows the approved design where:
1. THRU recipients are created by SendMemo action with explicit recipient_order
2. Only the first THRU person gets delivered_at immediately
3. TO recipients are created by FanOutRecipients with delivered_at = null until chain completes
4. ForwardToNextInChain advances through the chain and delivers to TO recipients when complete

---

## Summary

Two critical blockers prevent the THRU routing feature from working:

1. The send endpoint doesn't accept or pass through the `thru_user_ids` parameter, causing all THRU selections to be silently ignored
2. The memo show endpoint doesn't return the new THRU chain fields, though the frontend currently works around this by using the separate tracking endpoint

All other components (actions, routes, tests, frontend UI) are correctly implemented. Once these two controller methods are fixed, the feature will function as specified.
