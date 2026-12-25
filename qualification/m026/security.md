# Security and regression evidence

[Commands](selections.md) and [gate results](checkpoints.md) accompany this review. Identity tests cover synthetic sessions. No credentials, raw payment data or real customer data are required.

| Area | Verdict | Evidence |
|---|---|---|
| Admin and history boundaries | PASS | adminBookingRules.test.js exercises missing, expired, revoked, Customer and operational Staff identities on the mounted router. adminBookingRules.postgres.test.js covers history bounds and absent versions, stale preview 409 and readiness 503. |
| Customer | PASS for tested paths | Public duration and availability reads are intentional. Creation, wallet, cancellation and personal booking reads require customer authentication. lifecycle.cjs checks rejection and authenticated recovery. The payment notification path independently authenticates provider messages in synthetic tests. |
| Unknown keys | FAIL for uniform rejection | Admin rejects unexpected fields, unsupported options, invalid IDs and high-risk values. bookingValidators.js validates named fields on customer create, with no general extra-field rejection. bookingController.js maps selected inputs including selectionKey. No price override observed. Agree old-client compatibility and error behavior with owners before changing this contract. |
| CSRF and persistence | See 07.7 | adminBrowserSession.postgres.test.js exercises foreign Origin rejection, protocol header, Strict secure HttpOnly cookie, rotation, replay and revocation. Bearer authentication remains separate. No full production reverse-proxy validation. |
| Data integrity | PASS locally | Enforcement and history fixtures exercise restricted issuance, owner-only switches, legacy writer exclusion after synthetic activation, immutable decisions, occupancy, cancellation rights, pass anchors and group terms. Failure injection tests lost acknowledgements, denied storage and transaction rollback. |
| Publication and errors | PASS locally | Disabled publish, replacement and cancellation return 503. SQL denies insert independently. Admin preview bounds and identifier removal tested. The shared Chrome run reported a generic status 500 during its negative scenarios and passed. No general guarantee for every exceptional payload. |
| External environment | BLOCKED | [Neon plan](neon.md), shared grants, real device, live provider and deployment paths remain outside local proof. |

## Bundle impact — CONDITIONAL PASS

dist/index.html loads index-Qvf7G0lG.js as an initial module. Measured 1,110,754 bytes raw, 303,029 with Node gzip and 241,224 with Brotli. At 10 Mbit/s the payload alone would take approximately 889, 242 or 193 ms respectively, excluding connection setup, parsing, execution and other requests. These are transfer estimates. Compression availability and actual cold production paint remain unverified. The browser still processes the expanded script. The development paint numbers in 07.2 include development tooling and API work. The shared entry bundles multiple application areas, so attributing the warning to M02 alone would require an equivalent pre-change build. Collect route coverage and compare isolated lazy-route builds with frontend owner approval. No bundle restructuring.
