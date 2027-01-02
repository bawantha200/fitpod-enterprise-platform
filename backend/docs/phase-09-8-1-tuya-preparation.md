# Phase 09.8.1 — Tuya Smart Lock preparation

**GO for supervised Phase 09.8.2 qualification once hardware and approval are available. NO-GO for customer deployment.** ROCKLO RL-FW091 compatibility remains unknown. No Cloud or device operations were performed. The current six-digit FitPod workflow conflicts with the standard seven-digit Wi-Fi custom password contract. Preserve existing confirmations and the isolated Mock demo.

## Evidence and capability boundaries

The [Tuya Smart Lock API reference](https://developer.tuya.com/en/docs/cloud/smart-door-lock?id=K9jgsgd4cgysr) covers residential and pro Wi-Fi and Zigbee locks, Bluetooth locks with connectivity requirements varying by operation, and some safe boxes. Check each operation against the exact product. Branding, app pairing and an online flag alone establish no password capability.

| Area | Documented API or behavior | Qualification required |
| --- | --- | --- |
| Identity | [Device details](https://developer.tuya.com/en/docs/cloud/7d3f13ae55?id=Kb2rzcwpmvaci) GET /v1.1/iot-03/devices/{device_id} returns id, product_id, category and online | Match product, firmware, protocol, region and physical pod. Fail closed on mismatch. |
| Custom code | Under /v1.0/devices/{device_id}/door-lock use POST /password-ticket then POST /temp-password. Use ticket_id, password_type ticket, encrypted password, opaque name, effective_time, invalid_time and type 0 for multiple use. | Prove custom support, repeat use and leading-zero preservation. Standard Wi-Fi uses seven digits, Zigbee and Bluetooth six. Bluetooth is outside this harness. |
| Time | Ten-digit Unix seconds for the one-time validity window. Periodic schedules have separate timezone and weekday semantics. | Convert instants once, display Asia/Colombo, reject fractional seconds here. Check device clock drift, timezone, inclusive start and exclusive end with actual keypad. |
| Installation | Create result.id is a reference. GET /temp-password/{password_id} reports phase and delivery_status. | Match ID, opaque name and window. Require phase 2 and delivery_status 2 together and physically qualify their meaning. Phase alone may mean sent. Configuring, failure, duplicate, capacity and overlap responses cannot authorize reveal. |
| Removal | DELETE /temp-passwords/{password_id} acknowledges submission. Read the original credential again. Wi-Fi phase 3 means deleting, 0 deleted. Zigbee 3 means frozen, 4 deleted. | Test late arrival, missing detail and deletion while offline. Missing evidence stays unresolved. Prove keypad rejection. |
| Connectivity and capacity | [Wi-Fi workflow](https://developer.tuya.com/en/docs/iot/wifi-doorlock-develop-process?id=K9eta08zvx4j7) describes delayed delivery. [Wi-Fi features](https://developer.tuya.com/en/docs/iot/wifi-doorlock-functions-introduction?id=K9n122dqkpx5b) describe up to ten temporary passwords for that solution. | Measure actual slots, queued changes, wake behavior and expiration offline. Existing codes may work while deletion is queued. Deny app access immediately and escalate physical risk. |
| Events | GET /open-logs with page_no, page_size, start_time and end_time in the v1.0 contract. Match unlock_temporary against the credential ID and filter update_time to the booking. | Verify timestamp units, paging, retention, duplicates and [MCU identity mapping](https://developer.tuya.com/en/docs/iot/wifi-doorlock-general-faq?id=K9feuwyujypfs). A group credential cannot identify the person. |
| Relocking | [Bluetooth functionality](https://developer.tuya.com/en/docs/app-development/bluetoothlock?id=Ka6o1i4rkvfhc) includes auto_lock_time on some devices. | Measure local bolt engagement independently of a door sensor or event. No evidence of this Wi-Fi model's behavior. |

GET /dynamic-password and POST /offline-temp-password are separate provider-generated mechanisms. Neither substitutes for an existing encrypted booking code. Never pad, truncate, regenerate or reinterpret a historical passcode. If seven digits are required, coordinate future issuance, encryption validation, policy, API and both clients for **new** bookings before activation.

## Implementation and security

- backend/src/modules/booking/access/tuyaContractProvider.js implements the existing six provider operations plus explicit discovery. Only NODE_ENV=test, isolated true, a synthetic device and an injected fixture transport qualify. No runtime selector, HTTP client, remote unlock or fallback. Qualification flags are test inputs. Discovery checks identity and online state separately from the prequalified capabilities. Capacity is a prerequisite, not a live slot counter.
- backend/tests/tuyaContractProvider.test.js exercises the adapter and existing lifecycle. The seal fixture supplies opaque synthetic bytes. No ticket cryptography, Cloud authentication or physical confirmation is claimed. The map guards concurrent writes within one instance only. Events are filtered samples for matched installed credentials, not durable history.
- backend/docs/phase-09-8-1-tuya-preparation.md records the plan. No existing source, database scripts or demo settings changed.

Retain financial settlement, confirmation, encrypted code and durable intent in the eligible transaction. Dispatch only after commit. One generation per booking serves the authorized individual or paid group participants. Require confirmed provider installation AND current application eligibility and time at reveal. Ordinary responses never contain the code. Cancellation immediately denies reveal. Retain unresolved creation identity and revoke any late installation on the pinned device. Never replay financial operations to recover provider state.

### Future configuration requirements, inactive

1. Use a dedicated isolated project and [link only the paired test account](https://developer.tuya.com/en/docs/iot/link-devices?id=Ka471nu1sfmkl). Confirm [service subscriptions and authorizations](https://developer.tuya.com/en/docs/iot/applying-for-api-group-permissions?id=Ka6vf012u6q76) for device details, Smart Lock password management and logs, IoT Core requirements, trial expiry, quotas and renewal. Exclude unlock privileges wherever separable.
2. Pin the [regional HTTPS endpoint](https://developer.tuya.com/en/docs/iot/api-request?id=Ka4a8uuo1j4t4) to the linked account data center. China openapi.tuyacn.com, western US openapi.tuyaus.com, eastern US openapi-ueaz.tuyaus.com, central EU openapi.tuyaeu.com, western EU openapi-weaz.tuyaeu.com, India openapi.tuyain.com, Singapore openapi-sg.iotbing.com. Verify project settings before selection. Never guess from laptop location.
3. Require separate deployment approval, feature switch default off, qualified product/firmware allowlist, regional endpoint, restricted worker identity and backend secret-store references for project ID credentials. Keep access ID and secret outside source and clients in a protected service vault or user-bound DPAPI for approved local tests. Validate TLS. Follow [request signing](https://developer.tuya.com/en/docs/iot/singnature?id=Ka43a5mtx1gsc) with canonical method, body digest, signed headers and ordered URL, HMAC-SHA256, synchronized timestamp and business access token. Use [token lifetime](https://developer.tuya.com/en/docs/cloud/6c1636a9bd?id=Ka7kjumkoa53v) for early single-flight refresh in memory. Never log headers, payloads, tickets, device IDs, codes or raw errors.
4. Implement and independently verify the documented ticket-key unwrap and AES-128 ECB PKCS7 password encryption with hex output before any Cloud write. Enforce ticket expiry. Keep codes as strings. Preserve long IDs losslessly or reject unsafe numeric IDs. Use a three-second request deadline in the harness. Future worker policy should bound read retries to three with jittered exponential delay and respect quotas. Log only opaque operation ID, stage, sanitized outcome and latency. Recheck eligibility before dispatch. An ambiguous write requires read reconciliation or operator escalation, never blind repetition. No documented idempotency guarantee was established.

## Database review proposal only

Keep pods.tuya_device_id as mapping and pin the dispatch target in fitpod_access.booking_access_provisions. Preserve booking and generation uniqueness, original confirmation references, operation identity and leases. No financial schema changes, new tables or migrations in this phase. Existing backend/database/proposals/access scripts remain isolated and Mock-specific.

Before real dispatch, review 03 and 04 provider checks for separately scoped Tuya identifiers and event provenance. Review 05 claim, credential and finish functions to persist the genuine provider_credential_ref upon submission, before installation, instead of synthesizing a Mock reference. Bind results to generation, operation and current lease. Keep cancellation effective even when late evidence arrives. After a crash with no returned ID, hold the intent for reconciliation. GET /temp-passwords may aid investigation but a matching name alone cannot prove identity. Prevent new creates during that uncertainty. Validate immutable mapping, event deduplication and retention before ingestion. Review 06 and 07 to keep fitpod_access_worker limited to required function executions and schema usage. Do not grant direct financial or passcode table writes or reuse mock_event for physical events. Require owner review and disposable restart, stale lease, privilege and rollback tests before deployment.

## Verification

Baseline Rojitha 86413cb. All counts have zero failures and skips.

| Evidence | Passed |
| --- | ---: |
| Existing backend startup, customer and disposable PostgreSQL tests including restricted access worker, repository, Café and payment settlement | 38 |
| Existing backend lifecycle, Booking, cancellation, group, Wallet, Café and development tests | 157 |
| Existing Customer Web automated tests | 310 |
| Existing Customer Mobile automated tests | 136 |
| New mocked transport tests | 10 |
| Total | 651 |

Run node --test backend/tests/tuyaContractProvider.test.js from repository root. Tests cover disabled activation, qualification and length rejection, leading zero at the seal boundary, shared reveal, expiry, offline and auth failure, concurrent duplicate and uncertain submission, late installation, lost deletion response, event filtering, mismatched evidence and different Zigbee deletion semantics. The first concurrency run exposed transient capability invalidation. Separating preflight inspection from discovery fixed it. Existing PostgreSQL evidence covers Mock only. No new device, Android, browser, real payment or Cloud acceptance run.

## Phase 09.8.2 supervised checklist

Use a bench lock with safe egress, mechanical recovery and an authorized observer. Record sanitized results and firmware for every check. Stop on unexpected access or missing evidence.

1. **Project** Verify isolated account, region, entitlements, expiry, quotas, time sync and approved backend-only signing implementation. Obtain explicit permission for external operations.
2. **Hardware** Pair through the supported Tuya Smart or Smart Life app. Record model, firmware, gateway requirements and protocol. Match returned device identity to the physical unit privately.
3. **Hardware and Cloud** Discover capability and slot limits. Confirm supported length, leading zero and multiple use. Use a synthetic timed credential, capture the returned reference privately and compare pending and confirmed status with the lock.
4. **Hardware** Reject early entry, accept exact keypad entry in-window including leading zero, reject incorrect entry and reject at expiry. Check repeated use and clock boundaries offline as well. No occupied pod.
5. **Hardware** Verify Web and Mobile deny early, unpaid and unrelated viewers. Confirm authorized group members share one credential. Cancel during creation and after installation. Check immediate app denial, original device deletion, late delivery cleanup and actual keypad rejection.
6. **Hardware** Disconnect network before creation and deletion, wake and reconnect. Verify no duplicate issuance, unresolved alerting, capacity exhaustion and slot recovery. Confirm independent timed expiry. Escalate any continued entry after cancellation.
7. **Hardware** Observe local automatic relock with door closed, verify bolt and safe exit, measure timing and repeat without network. Compare real temporary-password events with credential, window and pagination. Check no false person attribution.
8. **Hardware and project** Confirm all test credentials removed and unavailable at keypad, retain sanitized evidence and review any gaps before a separate deployment decision.
