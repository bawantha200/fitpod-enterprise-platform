# M02.6 Phase 07 checkpoints

## 07.1 — CONDITIONAL PASS

Bawantha 1b9299838cdc622f8d1b0fc49200cd2b9b6c157b. Incoming 44 modified and 115 untracked files. No staged changes. Checked the full status and the [audit](../../backend/docs/booking-rules-phase-06-audit.md), [99-file inventory and cross-platform matrix](../../backend/docs/booking-rules-phase-06-results.md) and [raw benchmark](../../backend/docs/booking-rules-phase-06-benchmark.json). All 38 modified, 11 created and 50 evidence files present. Both manifests match all five LF-normalized SQL hashes. Application publicationEnabled false, independent booking_publication_disabled trigger installed in the approved SQL. No interrupted qualification process found. The two residual staff fixtures have stale PID files. Existing development processes and prior files remain untouched.

The Phase 06 matrix remains applicable. Treat a closed weekday as an empty weekly period. The ten settings group into six dated settings (duration, weekly periods, changeover, recurring cleaning, exceptions, interval) and four request-time policies (solo hold, shared deadline, paid cancellation, advance period).

| Integration | Finding |
|---|---|
| Migrations 01–05, bookingReadiness, issue_booking | Snapshot and role guards are complementary. The restricted identity must survive connection recycling. No shared role proof. Legacy write exclusion and one-way constraints make a binary-only rollback unsafe. |
| bookingConfigurationRepository, resolver, publication and impact | Locked head, exact DB clock, whole visible timeline, replacement and cancellation dependencies. The preview checks operating ranges and cleaning against commitments. Application and SQL gates block actual publication. |
| Admin router, validators and editor | Admin middleware, JSON limit, preview throttling, version preconditions and qualified option lists. Generated labels remain read-only. No operational publication test authorized. |
| Booking service and repository | Dated duration and availability reads share the resolver. Each duration repeats reconstruction and slot pricing. Legacy solo and group issue retain five-minute constants. Legacy paid window is 60. Authorization rate limits and polling delays are independent. |
| Customer clients | Mobile provider and Web use dated IDs, bounds, issued timestamps and selection keys. Legacy picker helpers still contain the old allowlist. Web quick planning is a hint. Dated fan-out can race another revision. Updated clients need the options-capable backend first. |
| Customer routes | Legacy body validators enumerate required fields but do not reject all unknown keys. Creation forwards selected inputs and recomputes price. Optional stamps preserve old clients. Strict unknown-key rejection is limited to Admin rules. |
| Calendar | M02 projects days with the approved helper and issued occupancy. Range summary uses first known day. Pre-baseline schedule is unknown. SQL still reads legacy tables, requiring grants even in versioned mode. |
| Settlement, expiry, cancellation and pass | Persisted deadlines and immutable confirmation constrain recovery. Payment callbacks and two-round settlement must retain existing evidence through outages. The legacy stored ten-minute group field conflicts with the five-minute writer. No reconciliation attempted. |
| Dependencies | M01 sessions and Staff RBAC, M03 money/pass, M06 reports and public copy require separate operational checks. No application changes in this qualification. |

## 07.2 — CONDITIONAL PASS

[Reproduction, all timings, throughput, memory, counts and variability](measurements.md). Both repeat and both diagnostic Node tests reported pass, all 32 result groups contained zero request errors and no remaining cluster PID. The combined filtered PowerShell command returned status 1 despite these results. Treat this as a runner discrepancy. The test process emits a pg warning about submitting simultaneous queries to a single client. No algorithm, caching, schema or runtime change was made.

At 10 minutes, original and repeat p95 differences were +30.8%, +8.8%, +7.1%. Across the three runs the versioned p95 CV was 11.85% versus 1.46% legacy. In the instrumented sparse case versioned latency was slightly lower. The data cannot assign the original 30.8% delta to the resolver. Measured blocking is dominated by synchronous per-minute pricing and repeated Intl.DateTimeFormat construction in getZonedParts. The sparse versioned 10-minute grid examined 96 starts per request, spent 306 of 336 ms of slot work pricing, and performed 5,024 zone conversions on average. Server work averaged 7.44 ms and reconstruction plus resolution 0.34 ms. Denser conflicts reduced priceable slots and conversions to 1,985 per request despite quadrupled rows. The remaining version-specific cost includes extra readiness SQL. Run order, GC, host contention and unequal issued buffers confound exact p95 attribution. Heap deltas are net changes only. Phase 06 cold development first-contentful paint at 390/768/1440 was 7864/9012/10244 ms with eight requests including five durations. These are single development observations.

Proposed owner gates are zero correctness errors, identical slot and financial results for equivalent inputs, and no worsening of median paired p95 or loop p99 versus matched legacy across randomized independent rounds. Use the measured legacy ranges as review triggers. Profile formatter reuse only after separate review. No production throughput inference.

## 07.3 — BLOCKED for native acceptance

The existing temporary FitPod06 profile ran read-only without snapshots or Vulkan. Android 37 x86-64 is the only installed system image. SDK inspection confirmed APK min 24, target 36 and x86-64 support. The emulator forced 4096 MiB guest RAM and suggested 16384 MiB host RAM versus 7915 available total. ADB moved from offline to device and boot completed in 46.6 s. With no concurrent Metro or qualification load the package service accepted the existing 266,533,247-byte device-local APK within the 150-second command window and pm path confirmed installation. This resolves the installation check and excludes a universal incompatibility. Previous streaming, service loss and timeout do not establish a unique cause.

Offline loopback Metro was started after installation. Android launched com.fitpod.customer PID 4427. System apps logged ANRs before launch. [System UI evidence](android-anr.png) and subsequent dumpsys focus on Application Not Responding: com.fitpod.customer prevented a reliable screen check. No successful new bundle request was observed. Resource pressure is plausible, application failure cannot be ruled out. Only the owned ADB reverse, Metro and emulator were stopped. No profile deletion. The prior Metro build and provider checks do not qualify native screens. All device scenarios including touch, responsive layout, resume, authentication, network recovery, payments and history remain open. [Physical-device procedure and checklist](device.md).

## 07.4 — CONDITIONAL PASS

The extended enforcement harness ran on PostgreSQL 18.3 loopback port 50238, API PID 23364. It retains the original fixture checks, assertions and 180-second timeout. The child rechecks directory, marker, host, port, actor and database before assuming the fixture-only restricted session. Real Express M02 routers, JWT verification, revocation and active-user lookup use synthetic signed customer tokens. No password exchange or production jobs. Unauthorized requests, stale selection and duplicate hold failed. A 60-minute solo was issued at revision 4, recovered with original expiry, paid by synthetic wallet, confirmed with pass and cancellation preview, then cancelled twice with one refund. Two-person exact replay and a three-person decline followed by fresh second-round authorizations both settled automatically with two 750 payments and one shared pass. Separate pending group cancellation passed.

28 lifecycle, two-round, group wallet and disposable PayHere tests passed. They include mock completion scheduling and nine synthetic settlement tests covering duplicate and cross-endpoint callback races, invalid notifications, late money, failed pass insertion rollback and refund replay. Enforcement separately covers pending provider verification, concurrent expiry and settlement, failed writes and retry. Coverage spans API, repository and test doubles. No live provider, production worker, authenticated native payment or end-to-end Admin publication.

## 07.5 — CONDITIONAL PASS

Authenticated Express API restart run passed 1/1 in 44.04 s on PostgreSQL 18.3 loopback port 57936. Chrome reloaded the same hold across process replacement (358 → 357 seconds). API PIDs included 2360, 17872, 26180, 4472, 22568, 21600, 14060 and 25524. lifecycle.cjs and api.cjs exercise killed DB session, denied revision storage, post-COMMIT lost acknowledgements, re-read and retry with persisted state and group recovery. Scoped API processes only. Provider interruption and expiry covered separately by synthetic tests. Native restart blocked, no full host or live gateway failover claim.

## 07.6 — CONDITIONAL PASS

| Risk combination | Evidence and verdict |
|---|---|
| Scheduled duration replacement, order and stale selections × hours, grid, cleaning, closure | PASS. history.cjs extended enforcement 1/1 on loopback 58519. March 1 2090 switched to 45 minutes, 30-minute spacing, 08–15, 09–10 cleaning. Existing 13–14 reservation retained exact end and 20 minutes of occupancy alongside new 08–08:45 + 10 minutes. Thursday closed, March 3 holiday stayed fixed. |
| Replacement, cancellation and dependent edits × midnight, split periods, shortened days and fixed exceptions | PASS for deterministic timeline, impact, foundation, Admin rules and benchmark fixtures. 38/38 including PostgreSQL. Historical watermark reconstruction, same-date collisions, legacy unknowns, protected holds and extensions. Simulated Colombo boundaries only. |
| Immediate hold, group, cancellation and horizon × outstanding commitments | PASS for enforcement and lifecycle scenarios. Confirmed financial evidence protected, stale creates rejected, narrowing retained calendar commitments. No automatic rescheduling, cancellation or refund observed. |
| Customer and staff visual interpretation | CONDITIONAL PASS. Reviewed Phase 06 dev-cold-390/scheduled.jpg in its separate scenario (45 minutes, LKR 1125, 15-minute buffer, 30-minute starts). Chrome reporting checks passed at 320/390/768/1024/1440. [Opening columns](calendar.png) used the browser fixture pod, [Wednesday](mixed.png) used the actual [synthetic service response](calendar.json). Both buffer spans, cleaning and closed Thursday legible. Scroll required. Summary still advertises a single 20-minute changeover. Require mixed-week clarification before relying on that label. |

Representative combinations only. Visual replay injected the weekly service result into the authenticated reporting fixture. No native visual acceptance or live midnight soak.

## 07.7 — CONDITIONAL PASS with explicit failures and external blocks

[Security review and bundle impact](security.md) · [Exact selections](selections.md) · [Five deferred suites](neon.md)

| Selection | Verdict | Result |
|---|---|---|
| Original regression | PASS | 317 passing across 121 backend, 26 Web, 9 Mobile, 38 foundation/timeline/rules, 73 extended backend, 31 extended Mobile and 19 reporting Web. Includes 24 Admin PostgreSQL and 9 synthetic PayHere. |
| Authentication and Admin | PASS | 41/41 including persistent refresh, cross-origin rejection and authorization. Both Chrome reporting runs passed. |
| Focused backend | PASS | 173/173. Disposable enforcement also passed in the lifecycle, restart and scheduled runs. |
| Focused Web | PASS | 110/110 including the earlier 109 selection. Changed customer and Admin lint, including adminSession.browser.mjs, passed. Vite built in 1.22 s. |
| Mobile | PASS for source and automated tests | 86/86. 138 files parsed, 619 references checked. |
| M04 websiteContentIntegration.test.js | FAIL, existing | 4/6. Test 3 published target rendering and test 5 default copy and routing failed again. Preserve Café behavior and tests for M04. |
| Uniform unknown-field rejection | FAIL | Customer validator gap. Admin strict validation passed. |
| Neon | BLOCKED | Separate authorization required. |

Do not sum overlapping gates. No skipped tests in the counted passing selections. All five hashes, branch, guard source, unstaged diff whitespace and qualification JS syntax rechecked.

## 07.8 — BLOCKED for operational release

[Readiness, least privilege, historical transition, coordination and Phase 08 recommendations](readiness.md). Planning complete. No shared changes or release execution. Phase 07 verdict is CONDITIONAL PASS for local evidence only.
