# Group booking invitation integration

## Friends

The booking composer uses authenticated `GET /api/group-bookings/friends`. It returns `{ id, name }` for each eligible friend. `id` is `customer_profiles.id`, as required by booking creation. The two columns on `customer_friend_requests` instead reference `customer_profiles.user_id`. The lookup checks both directions and only accepts `ACCEPTED`, non-deleted rows. Booking creation checks those rows again inside the reservation transaction and uses the selected pod's capacity, including the organizer.

The verified user and customer profile schemas have no image field. Mobile uses initials and can display an optional profile picture URL if a future supported profile API supplies one. Booking checks wallet eligibility through the Wallet service and returns only the applicable eligibility indicator. The accepted-friends lookup is read-only.

## Notifications navigation

From the authenticated root navigator, open the details screen through the Booking History tab so the shared navigation bar stays visible.

```js
navigation.navigate('MainTabs', {
  screen: 'BookingHistory',
  params: {
    screen: 'GroupInvitationDetails',
    params: { invitationId },
    initial: false,
  },
});
```

Use `booking_participants.id` from `invitation_id`. This route can open without first visiting My Bookings or the invitations list. It calls authenticated `GET /api/group-bookings/invitations/:invitationId`, which verifies the invitation belongs to the signed-in recipient. Another customer's identifier returns 404. Organizers open the same screen with `{ bookingId }`, using the existing `GET /api/group-bookings/:bookingId`.

The existing `GET /api/group-bookings/invitations` list includes `invitation_id`, `booking_id`, session times, organizer and pod names, `participant_count`, `split_amount`, `invitation_status`, `booking_status`, `payment_status`, `hold_expires_at`, `server_now`, and `actionable`. Detail responses add `viewer` with `customerId`, `isOrganizer`, `invitationId`, `invitationStatus`, `splitAmount`, and `actionable`. On a received invitation, use `POST /api/group-bookings/:bookingId/invitations/respond` with `{ "response": "ACCEPTED" }` or `{ "response": "DECLINED" }`. A 404 indicates the invitation is unavailable to that customer, a 409 indicates a conflicting response or terminal state, and a 410 indicates an expired reservation. Use the detail response after every action.

Receivers can reopen past invitations with the **Received invitations** link in My Bookings after the pending card disappears. The owner-scoped `/api/bookings/my` response adds workflow progress without changing access.

## Release gate

`POST /api/group-bookings` returns 503 in the normal API while creation is off. The guarded isolated test fixtures enable the normal workflow for automated regression tests. Existing bookings retain their deadlines.

The authenticated eligibility endpoint validates the selected slot and group size, derives amounts from authoritative pricing, and limits each organizer to 12 checks per 15 minutes across processes. Preview results are neither reserved funds nor consent.

New manual Wallet or PayHere checkout attempts for shared bookings are refused before any debit or order insert. Existing PayHere callbacks can reconcile previously created orders. Historical version 1 invitations continue to use their legacy response behavior. The organizer can cancel a pending group through `POST /api/group-bookings/:bookingId/cancel`. Individual checkout remains available.

Owner-scoped `GET /api/bookings/my` includes pending group counts and the organizer's estimated share under `group_progress`. When a staged workflow exists, authorized detail responses include `workflow` and list responses include `group_phase` and `group_deadline`. Received participants continue to find group history through `GET /api/group-bookings/invitations`. Personal payment is shown only when the participant is persisted as `PAID`.

## Atomic settlement and staged lifecycle

The former booking-wallet operation locked one organizer wallet and committed payment, ledger, passcode, and booking confirmation together. Repeating it would commit each deduction independently and use the same `BK-<bookingId>` order ID. Individual checkout now calls the shared `recordBookingDebit` under its original transaction. The new internal `debitGroupBookingWallets(client, { bookingId, charges })` takes unique customer IDs, integer LKR cents, and persisted authorized ceilings supplied by the Booking workflow. It locks wallets in customer order, validates every balance before writing, and records each payment and ledger entry through the same helper. Payments reuse the existing unique order ID constraint with `GB-<booking UUID>-<customer UUID>`. A complete matching replay returns the same payment IDs; partial or inconsistent records fail. Booking owns commit and rollback.

Staged workflows lock pod, booking, and phase before wallet settlement. Booking rechecks friendships, locks the phase, verifies the authoritative held price breakdown, applies exact cent allocation, verifies persisted authorization versions and limits, and writes Paid statuses plus the access pass and confirmation under the same transaction. Current pricing is based on the selected time segments. The held authoritative total stays constant as the participant split changes. The organizer and participants with a `PAID` membership and their own successful booking payment can retrieve the same active pass through authenticated Booking Details. The booking must be confirmed and paid, and credentials are withheld after the pass expires.

The first migration adds workflow, original share metadata, removal reasons, and the preview quota. Both versions publish the hard reservation ceiling to existing slot-overlap checks up front. No top-up action is included in either phase.

## Two-round protocol

The second migration, `20261207_two_round_group_bookings.sql`, adds a protocol version and round to the workflow, an exact-cent consent record per participant and round, a create request key, a durable settlement marker, and an event outbox. Existing workflow rows remain on protocol version 1.

For the isolated Two-Round API, preview calls send the current `selectedFriendIds`. The backend calculates selected shares and each potential addition against the exact authoritative session quote. Only friend identity and an availability Boolean are returned for each friend. The organizer also receives the current participant count, total cents, their own exact share and eligibility, and a create request key. `POST /api/group-bookings` requires that request key and exact `amountCents`, alongside the selected pod, time, duration, and invitees. An identical replay returns the original booking.

New Group Invitations reserve the pod for five minutes from creation. A rejection or an organizer removing a pending invitation immediately opens Booking Review for the organizer and eligible remaining invitees, including those who had yet to respond. An organizer-only group is cancelled. The initial invitations are superseded and the original deadline stays in effect.

Opening Booking Review records a durable exact-cent request for each remaining participant, snapshots wallet eligibility, changes all remaining responses to pending, and writes updated invitation events in the same transaction. The response route still uses `{ round, response, amountCents }`, where `round` is an internal request version. Acceptance requires the exact current quote. Earlier authorizations remain available for audit. Rejection during review, expiration of the shared deadline, or insufficient funds at settlement cancels the booking and releases the reservation.

For this release, apply `20261209_group_booking_shared_deadline.sql` after the three already applied workflow migrations, then deploy the API and dispatcher together. The migration adds the workflow deadline marker and a participant acceptance timestamp so a previously accepted participant retains history access while their updated response is pending. Existing workflows retain stored deadlines and their earlier timing behavior. Stop older workflow writers before restarting with the updated backend. Group Booking startup validation checks the updated schema.

The final acceptance commits the ready marker before settlement runs. The dispatcher retries persisted ready work and recovers elapsed deadlines. Settlement checks the current round and exactly matching authorizations, the held price, pod capacity, overlapping reservations, and each participant's wallet under locks. An insufficient wallet balance rolls back the settlement and cancels the booking in the same locked operation. The normal server's dispatcher and creation endpoint remain off by default.

### Notification outbox

`group_booking_events` persists `GROUP_INITIAL_INVITATION`, `GROUP_PARTICIPANT_REJECTED`, `GROUP_UPDATED_INVITATION`, `GROUP_CANCELLED`, and `GROUP_CONFIRMED` alongside the underlying transition. `GROUP_REVIEW_REQUIRED` remains valid for historical records. Both the organizer and each remaining friend receive `GROUP_UPDATED_INVITATION`. Deliver events to `recipient_id` through the Notifications module. Use the event ID for delivery deduplication. The payload includes the booking ID, internal request version, route and parameters. Open `GroupInvitationDetails` through the authenticated Booking History tab using the recipient's `invitationId` or the organizer's `bookingId`. Closing or reopening a notification leaves the original deadline in effect.

## Isolated PostgreSQL verification

Use the isolated database for automated regression tests. Manual testing uses the normal development backend on port 5000 after migration and activation approval.

Set `TEST_DATABASE_URL` in `backend/.env` to the connection string copied from Neon Connect for the isolated test branch, database, and role. If the role password is stale, reset the test role on that branch and copy the full URL again. Use verified TLS with `sslmode=verify-full`. Add `TEST_DATABASE_NEON_BRANCH_ID` from that same branch. The guard reads `backend/.env`, verifies TLS, checks the connected database and expected branch, and compares the canonical test endpoint with `DATABASE_URL`. It never connects to the primary URL. It uses the direct variant of the same endpoint for session-scoped fixtures, even when the configured URL uses the pooled variant.

After the guard authenticates, `groupWallet.integration.test.js` applies the workflow migration inside a disposable schema on the isolated branch and removes that schema afterward. The Group Booking lifecycle suite also uses a disposable schema for its booking records and synthetic accepted friendships. The reservation concurrency suite uses uniquely named fixtures on the isolated branch and removes them after each case. A connection failure prevents these suites from creating fixtures and leaves migration and release verification pending.

## Normal database rollout plan for review

The guarded PostgreSQL run passed 32 tests, including automatic Round 02, exact per-person wallet debits, replay and concurrency protection, rejection, deadline recovery, and access-pass issuance. The normal database preflight used a verified TLS connection and a read-only transaction. It found the required booking, wallet, payment, ledger, and access-pass columns and constraints, zero pending shared bookings, and an available pod with capacity for three participants. All six Group Booking workflow tables were absent. The isolated sandbox account aliases were absent from the normal database.

1. Confirm the exact normal Neon branch ID and record the migration window and restore point. Identify the three existing test accounts privately. Verify active customer profiles, the organizer's accepted friendships, and wallet eligibility for the intended revised shares through the existing read path.
2. After migration approval, apply the following files in order with Group Booking creation and charging disabled. Stop on the first error and verify the resulting schema after each file.
   - `20261206_group_wallet_workflows.sql` creates the workflow, participant terms, and eligibility limits.
   - `20261207_two_round_group_bookings.sql` adds round metadata, authorization records, and the notification outbox.
   - `20261208_automatic_group_round_two.sql` adds durable exact-share requests for automatic Round 02.
3. Start the port 5000 backend with both controls off and verify the startup catalog check. Keep the same access-pass encryption key across the API and dispatcher. Switch all Group Booking writers together to avoid mixing the retired manual Round 02 protocol with automatic requests.
4. After approval for actual wallet debits, validate port 5000 health and authenticated capabilities, then run the organizer and two-friend scenario with existing accounts. Check that the reduced group sees two fresh requests and that each final payment and ledger entry matches its authorization. Check that the removed friend has no debit, the access pass appears after confirmation, and rejection or expiry releases the slot.

The normal catalog already has the booking and participant states required by the three migrations. Leave historical lifecycle, wallet backfill, and passcode migrations out of this rollout. The older `001_group_booking_support.sql` defines a booking-status constraint that excludes `PENDING`. Preserve any payment, ledger, and authorization records after activation. If rollout pauses, disable new creation first and keep processing existing groups to their terminal states.

The approved migration on 6 December 2026 applied all three files to `fitpod_db` on `br-green-sunset-ao1gag58` in one transaction. Verification found all six workflow tables and matched pre-migration and post-migration fingerprints for the 10 existing account, friendship, booking, wallet, ledger, payment, and access-pass tables. Both feature switches stayed off.

The pre-migration backup and its `verification.json` are under `%LOCALAPPDATA%\FitPod\Backups\2026-12-06T07-18-25-842Z-SvTTsP`. The PostgreSQL custom archive is encrypted with Windows DPAPI for the Windows user that created it. The restore rehearsal matched all 36 public tables against the source snapshot. Stock PostgreSQL requires removing Neon's `pg_attver` column metadata from a temporary pre-data restore script. The original encrypted archive retains that metadata and the original ownership and grants. The rehearsal used a disposable local role and omitted ownership and grants.

### Port 5000 configuration and rollback

Keep `GROUP_BOOKING_CREATION_ENABLED=false` and `GROUP_BOOKING_SETTLEMENT_ENABLED=false` through migration and startup verification. Both switches default to `false`. The normal backend checks the workflow catalog at startup and can serve Individual Booking and Wallet while Group Booking is off. Activation requires the validated catalog, a certificate-verified database connection, a matching `DATABASE_NEON_BRANCH_ID`, and the same access-pass encryption configuration for the API and dispatcher.

Group Booking is available to authenticated active customers when creation is enabled. Booking and invitation ownership, accepted friendship, pod capacity, exact consent, and wallet eligibility checks apply to every group.

After activation approval, set `GROUP_BOOKING_SETTLEMENT_ENABLED=true` and `GROUP_BOOKING_CREATION_ENABLED=true`, then start the normal server on port 5000 from `backend` with `npm.cmd start`. Verify authenticated capabilities before starting the manual test. Keep the encryption key stable while bookings are open. For Expo Web, use `http://localhost:8081` and set `EXPO_PUBLIC_API_URL` to `http://127.0.0.1:5000/api`. For USB Android, forward port 5000 with `adb reverse tcp:5000 tcp:5000` and use the same development API URL.

To stop admitting bookings, set `GROUP_BOOKING_CREATION_ENABLED=false` and restart the updated server with settlement still enabled. Existing groups can respond, settle, cancel, or expire. Once there are no `INVITING` or `REVIEW` workflows, set `GROUP_BOOKING_SETTLEMENT_ENABLED=false` and restart. Keep the additive schema and payment history. A database restore requires separate approval and reconciliation of writes made after the restore point.
