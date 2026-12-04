# Implementation Plan: Memo Tracking with THRU Routing

## Overview

This plan implements THRU routing for the University of Ibadan memo system, enabling hierarchical approval chains where intermediate approvers must review and forward before memos reach final recipients. The sender can track progress in real-time (sent, pending, forwarded, delivered, read) for each person in the chain.

## Architecture Summary

The existing memo system uses:
- **MemoRoute** and **MemoRecipient** to track forwarding chains and recipients
- **ChainVisibility** service to filter content by route path
- **SendMemo** action for initial send, **ForwardMemo** for general forwarding
- **delivered_at** and **read_at** columns in memo_recipients (read tracking already implemented in MemoController::show line 90)

New THRU routing extends this with:
- **thru_chain** (JSON array of user IDs) in memos table defining the approval chain
- **current_thru_index** in memos table tracking which THRU person currently has it
- **recipient_type='thru'** and **recipient_order** in memo_recipients to identify THRU persons
- **ForwardToNextInChain** action to advance through the chain
- **MemoTrackingController** to expose chain status via API

## Implementation Plan

### FEAT-001: Database Schema (Backend Foundation)

- [ ] 1. Create database migration for THRU routing schema.
      Add thru_chain (json, nullable), current_thru_index (integer, default 0), thru_completed_at (timestamp, nullable) to memos table.
      Add forwarded_at (timestamp, nullable), recipient_order (integer, default 0) to memo_recipients table.
      Files: api/database/migrations/YYYY_MM_DD_HHMMSS_add_thru_routing_to_memos.php
      Verify: `cd api && php artisan migrate` — migration succeeds, columns exist in database.

- [ ] 2. Update Memo and MemoRecipient models with casts for new fields.
      Memo: add 'thru_chain' => 'array', 'thru_completed_at' => 'datetime' to $casts.
      MemoRecipient: add 'forwarded_at' => 'datetime' to $casts.
      Files: api/app/Models/Memo.php, api/app/Models/MemoRecipient.php
      Verify: `cd api && php artisan tinker`, run Schema::hasColumns checks — returns true for all new columns.

### FEAT-002: Backend THRU Chain Logic

- [ ] 3. Update SendMemo action to handle THRU chains.
      Accept optional thru_user_ids array parameter. Set memos.thru_chain and current_thru_index.
      Create MemoRecipient rows with recipient_type='thru' and recipient_order for THRU persons.
      Set delivered_at to now() only for first THRU person; others remain null.
      Create TO recipient rows but leave delivered_at null until chain completes.
      Files: api/app/Actions/SendMemo.php
      Verify: Create memo via API with thru_user_ids, query database to confirm MemoRecipient rows have correct recipient_type and order.

- [ ] 4. Create ForwardToNextInChain action.
      Validate current user is memos.thru_chain[current_thru_index].
      Update that user's MemoRecipient: set forwarded_at to now().
      Increment memos.current_thru_index.
      If more THRU persons remain, create/update next THRU person's MemoRecipient with delivered_at.
      If chain complete, set memos.thru_completed_at and update all TO recipients' delivered_at.
      Files: api/app/Actions/ForwardToNextInChain.php
      Verify: Call action via test, confirm forwarded_at set, next recipient gets delivered_at.

- [ ] 5. Create MemoTrackingController with tracking and forward-thru endpoints.
      show($memoId): return memo thru_chain status and all recipients with timestamps (delivered_at, read_at, forwarded_at).
      forwardThru($memoId): call ForwardToNextInChain action.
      Files: api/app/Http/Controllers/Api/V1/MemoTrackingController.php
      Verify: GET /memos/{id}/tracking returns JSON with chain status; POST /memos/{id}/forward-thru advances chain.

- [ ] 6. Register tracking routes in API routes file.
      Add GET /memos/{memo}/tracking and POST /memos/{memo}/forward-thru in auth:sanctum middleware group.
      Files: api/routes/api.php
      Verify: Routes registered, accessible with authentication.

- [ ] 7. Write comprehensive THRU routing tests.
      Test cases: send with THRU chain, first THRU forwards to next, non-THRU cannot forward, last THRU completes chain delivers to TO, tracking endpoint returns correct status at each stage.
      Follow ChainVisibilityTest.php pattern: use RefreshDatabase, create Faculty/Department/Unit/Users, Sanctum::actingAs.
      Files: api/tests/Feature/ThruRoutingTest.php
      Verify: `cd api && php artisan test --filter=ThruRoutingTest` — all tests pass.

### FEAT-003: Frontend THRU UI and Tracking

- [ ] 8. Update TypeScript types for THRU fields.
      Add thru_chain, current_thru_index, thru_completed_at to MemoView.memo interface.
      Create MemoRecipientTracking and TrackingStatus interfaces for tracking API response.
      Files: web/src/shared/types.ts
      Verify: `cd web && npm run typecheck` — no TypeScript errors.

- [ ] 9. Add THRU field to memo compose page.
      Add thruUsers state (UserLite[]). Render THRU field with UserPicker and ordered list showing chain order.
      Include up/down buttons to reorder THRU persons.
      Submit thru_user_ids array in template object or FormData when creating memo.
      Files: web/src/features/memo-compose/ComposePage.tsx
      Verify: Create memo with THRU users, check network request includes thru_user_ids array.

- [ ] 10. Update memo viewer to show 'Forward to Next' button for THRU persons.
       Fetch tracking data via useQuery. If current user is in thru_chain at current_thru_index and not yet forwarded, show button.
       Button calls POST /memos/{id}/forward-thru, refetches tracking, shows success message.
       Files: web/src/features/memo-viewer/MemoPage.tsx
       Verify: Login as THRU person, see button in memo viewer, click it, confirm forwarded_at timestamp set.

- [ ] 11. Create TrackingTimeline component.
       Render vertical timeline: sent by author, each THRU person with status (⏳ pending or ✓ forwarded with timestamp), TO recipients with delivered/read status.
       Highlight current pending person. Use Lucide icons (Clock, CheckCircle) and Tailwind styling (card, surface, brand-* colors).
       Files: web/src/features/memo-viewer/components/TrackingTimeline.tsx
       Verify: Component renders correctly with mock data, all status indicators and timestamps display.

- [ ] 12. Add tracking tab to memo viewer page.
       Below/alongside NotesAndMinutesPanel, add Tracking tab. Render TrackingTimeline with fetched tracking data.
       Visible for sent memos (not drafts). Author sees full tracking; recipients see their position.
       Files: web/src/features/memo-viewer/MemoPage.tsx
       Verify: Tracking tab appears, timeline shows correct chain status.

- [ ] 13. Add 'Awaiting Your Forward' badge to inbox.
       For each memo in list, check if current user is THRU person at current_thru_index and forwarded_at is null.
       Render orange badge 'Awaiting Your Forward' next to subject (same style as 'Urgent' badge).
       Files: web/src/features/inbox/MemoListPage.tsx
       Verify: THRU person sees badge in inbox, badge disappears after forwarding.

- [ ] 14. Build and test frontend.
       Run TypeScript type check and build to confirm no errors.
       Files: web/ (all modified files)
       Verify: `cd web && npm run build` — builds without errors; `cd web && npm run test` — frontend tests pass.

## Digest

### Files Modified

**Backend:**

1. **api/database/migrations/YYYY_MM_DD_HHMMSS_add_thru_routing_to_memos.php** (new)
   - up(): Add columns to memos (thru_chain, current_thru_index, thru_completed_at) and memo_recipients (forwarded_at, recipient_order)
   - Tests: PHPUnit Feature tests (ThruRoutingTest.php)
   - Verified: php artisan migrate succeeds

2. **api/app/Models/Memo.php**
   - $casts property (line 12-13): Add 'thru_chain' => 'array', 'thru_completed_at' => 'datetime'
   - Tests: Covered by feature tests
   - Verified: Tinker confirms casting works

3. **api/app/Models/MemoRecipient.php**
   - $casts property (line 7): Add 'forwarded_at' => 'datetime'
   - Tests: Covered by feature tests
   - Verified: Timestamp casting works in queries

4. **api/app/Actions/SendMemo.php**
   - handle() method (line 18-45): Accept thru_user_ids parameter, set memos.thru_chain, create THRU recipients with recipient_type='thru' and recipient_order, set delivered_at for first THRU person only
   - Tests: ThruRoutingTest::test_send_memo_with_thru_chain_creates_recipients_in_order
   - Verified: php artisan test passes

5. **api/app/Actions/ForwardToNextInChain.php** (new)
   - handle(User $user, Memo $memo): Validate user is current THRU person, update forwarded_at, increment current_thru_index, deliver to next THRU or complete chain
   - Tests: ThruRoutingTest::test_thru_person_can_forward_to_next, test_last_thru_person_completes_chain
   - Verified: php artisan test passes

6. **api/app/Http/Controllers/Api/V1/MemoTrackingController.php** (new)
   - show(Memo $memo): Return tracking JSON with thru_chain status and all recipients
   - forwardThru(Request $r, Memo $memo): Call ForwardToNextInChain action
   - Tests: ThruRoutingTest::test_tracking_endpoint_returns_correct_status
   - Verified: API endpoints return correct JSON structure

7. **api/routes/api.php**
   - auth:sanctum middleware group (line 19-67): Add GET /memos/{memo}/tracking and POST /memos/{memo}/forward-thru routes
   - Tests: Route accessibility verified in feature tests
   - Verified: Routes registered and accessible

8. **api/tests/Feature/ThruRoutingTest.php** (new)
   - Test methods: test_send_memo_with_thru_chain, test_thru_person_forwards_to_next, test_non_thru_cannot_forward, test_chain_completion_delivers_to_all, test_tracking_endpoint
   - Verified: php artisan test --filter=ThruRoutingTest passes

**Frontend:**

9. **web/src/shared/types.ts**
   - MemoView.memo interface (line 20): Add thru_chain: number[] | null, current_thru_index: number, thru_completed_at: string | null
   - Add MemoRecipientTracking, TrackingStatus interfaces for tracking API response
   - Tests: Type checking in TypeScript compilation
   - Verified: npm run typecheck passes

10. **web/src/features/memo-compose/ComposePage.tsx**
    - Component state (line 20-30): Add thruUsers: UserLite[]
    - Form UI (line 180-200): Add THRU field with UserPicker and ordered list with reorder buttons
    - submit() method (line 50-90): Include thru_user_ids in template object or FormData
    - Tests: Manual testing, form submission includes thru_user_ids
    - Verified: Network request shows thru_user_ids array

11. **web/src/features/memo-viewer/MemoPage.tsx**
    - useQuery hook (line 15): Add tracking data fetch via /memos/{id}/tracking
    - Header section (line 60-80): Add conditional 'Forward to Next in Chain' button for THRU persons
    - Button handler: POST /memos/{id}/forward-thru, refetch, show message
    - Add Tracking tab UI
    - Tests: Manual testing with THRU chains
    - Verified: Button appears for THRU persons, forwarding works

12. **web/src/features/memo-viewer/components/TrackingTimeline.tsx** (new)
    - Component accepting TrackingStatus props
    - Render vertical timeline with sent/pending/forwarded/delivered/read status for each person
    - Use Lucide icons, Tailwind styling
    - Tests: Component rendering in context
    - Verified: Timeline displays correctly with all states

13. **web/src/features/inbox/MemoListPage.tsx**
    - Memo list item rendering (line 60-70): Add conditional 'Awaiting Your Forward' badge
    - Badge logic: Check if user is THRU person at current_thru_index with no forwarded_at
    - Tests: Manual testing, badge appears and disappears correctly
    - Verified: Badge visible in inbox for pending THRU actions

## Verification Summary

**Build Commands:**
- Backend: `cd api && composer install && php artisan migrate`
- Frontend: `cd web && npm install && npm run build`

**Test Commands:**
- Backend: `cd api && php artisan test` or `vendor/bin/phpunit`
- Frontend: `cd web && npm run test`
- Type check: `cd web && npm run typecheck`

**Manual Test Flow:**
1. Create memo with TO: User A, THRU: User B → User C (in that order)
2. Send memo
3. Login as User B: See 'Awaiting Your Forward' badge in inbox, see 'Forward to Next in Chain' button in viewer
4. User B forwards: Verify forwarded_at timestamp set, User C now sees badge
5. Login as User C: Forward to User A
6. Login as User A: See memo delivered (delivered_at set)
7. User A opens memo: Verify read_at timestamp set
8. Login as original sender: View tracking page, see complete chain with all timestamps (sent, forwarded by B, forwarded by C, delivered to A, read by A)

**Existing Features Preserved:**
- Read receipt tracking: Already implemented (MemoController::show line 90 sets read_at)
- Delivery confirmation: delivered_at column exists, now populated by THRU chain completion
- Forwarding: Existing ForwardMemo action unchanged, THRU uses separate ForwardToNextInChain action
- Visibility filtering: ChainVisibility service unchanged

## Notes

This plan leverages existing infrastructure:
- MemoRecipient already has delivered_at and read_at for tracking
- MemoController already updates read_at when memo is opened
- Route chain patterns established in MemoRoute/MemoRecipient
- UserPicker component exists for selecting users
- Testing patterns established in ChainVisibilityTest.php

The THRU routing is implemented as an ordered chain distinct from general forwarding. When a memo has a THRU chain, it flows: Sender → THRU[0] → THRU[1] → ... → THRU[n-1] → TO recipients. Each THRU person must explicitly forward before the next receives it. The sender can view progress at any time via the tracking endpoint.
