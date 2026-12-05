# Group booking invitation integration

## Friends

The booking composer uses authenticated `GET /api/group-bookings/friends`. It returns `{ id, name }` for each eligible friend. `id` is `customer_profiles.id`, as required by booking creation. The two columns on `customer_friend_requests` instead reference `customer_profiles.user_id`. The lookup checks both directions and only accepts `ACCEPTED`, non-deleted rows. Booking creation checks those rows again inside the reservation transaction and uses the selected pod's capacity, including the organizer.

The verified user and customer profile schemas have no image field. Mobile uses initials and can display an optional profile picture URL if a future supported profile API supplies one. Booking never reads wallet balances to decide invitation eligibility and never changes friendship records.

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

No notification channel is part of this implementation. Receivers can reopen past invitations with the **Received invitations** link in My Bookings after the pending card disappears. The owner-scoped `/api/bookings/my` response remains unchanged.

## Release gate

`POST /api/group-bookings` returns 503 while authorization policy and PostgreSQL release verification are pending. The composer can preview wallet eligibility and select friends, but cannot authorize a wallet debit or reserve a slot. Existing bookings retain their deadlines. The optional staged workflow is stored separately and is never created by the public endpoint.

Authenticated `POST /api/group-bookings/friends/eligibility` accepts `podId`, `durationId`, ISO `startTime`, and `participantCount` including the organizer. It revalidates the slot and capacity and derives the threshold from authoritative pricing. The preview rounds the estimated share up to the nearest cent and checks a planned group size independently of current selection. It returns only `{ id, name, available }` for accepted friends. It accepts no threshold or target customer IDs and limits each organizer to 12 checks per 15 minutes across processes. The endpoint fails closed before the migration is installed. Preview results are neither reserved funds nor consent.

New manual Wallet or PayHere checkout attempts for shared bookings are refused before any debit or payment order insert. Existing PayHere callbacks can still reconcile orders already created. The mobile app has no manual checkout route for group bookings. Existing invitation responses record RSVP only. Rejection currently still cancels the unpaid group and closes pending invitations. The organizer can cancel the whole unpaid group via `POST /api/group-bookings/:bookingId/cancel` while there is no pending PayHere verification. Individual checkout remains available.

Owner-scoped `GET /api/bookings/my` includes pending group counts and the organizer's estimated share under `group_progress`. When a staged workflow exists, authorized detail responses include `workflow` and list responses include `group_phase` and `group_deadline`. Received participants continue to find group history through `GET /api/group-bookings/invitations`. Personal payment is shown only when the participant is persisted as `PAID`.

## Atomic settlement and staged lifecycle

The former booking-wallet operation locked one organizer wallet and committed payment, ledger, passcode, and booking confirmation together. Repeating it would commit each deduction independently and use the same `BK-<bookingId>` order ID. Individual checkout now calls the shared `recordBookingDebit` under its original transaction. The new internal `debitGroupBookingWallets(client, { bookingId, charges })` takes unique customer IDs, integer LKR cents, and persisted authorized ceilings supplied by the Booking workflow. It locks wallets in customer order, validates every balance before writing, and records each payment and ledger entry through the same helper. Payments reuse the existing unique order ID constraint with `GB-<booking UUID>-<customer UUID>`. A complete matching replay returns the same payment IDs; partial or inconsistent records fail. Booking owns commit and rollback.

Staged workflows lock pod, booking, and phase before wallet settlement. Booking rechecks friendships, locks the phase, verifies the authoritative held price breakdown, applies exact cent allocation, verifies persisted authorization versions and limits, and writes Paid statuses plus the access pass and confirmation under the same transaction. Current pricing is based on the selected time segments; no rule prices by headcount. The held authoritative total stays constant as the participant split changes. Legacy checkouts and callbacks keep their previous payment records. Participant access-pass ownership still requires a separate policy.

The migration adds workflow, participant consent and original share metadata, removal reasons, and the preview quota. The staged creation path records an original five-minute deadline and publishes its fixed five-minute review ceiling to existing slot-overlap checks up front. Responses stop at the original deadline. A rejection or organizer removal records its reason and recalculates estimates. Deadline recovery is idempotent, enters review when an accepted friend remains, cancels organizer-only outcomes, and expires unconfirmed bookings at the hard deadline. The server job can recover after a restart and never debits. The early review timing, live consent, POST approval, and automatic settlement dispatcher remain behind the gate. No top-up action is included in either phase.

Notifications can open the existing authenticated details route with `{ invitationId }` for a recipient or `{ bookingId }` for the organizer. The persisted `workflow.phase === 'REVIEW'` is the transition the Notifications developer should observe after commit. A notification publisher and durable delivery/deduplication are not implemented; a future event should key on booking ID and phase, carrying no wallet data.

## Remaining approvals

- Insufficient funds during settlement. The infrastructure rolls everything back. Approve whether the booking is cancelled immediately or remains pending to its deadline.
- Eligibility and authorization. Approve the preview threshold for production, exact maximum-charge consent per participant, and how to handle increased shares above that cap. Organizer approval cannot increase another customer's authorization.
- Early rejection timing. Approve whether review starts as soon as remaining responses resolve or at the original deadline, and the resulting absolute review deadline. The staged recovery currently enters review at the original deadline only.

The additive migration must be reviewed and applied to an isolated test database first. Release also requires real PostgreSQL verification of atomic rollback, concurrent spending, competing reservations, deadline recovery, and request replay. There is no live Group Booking charge path today.
