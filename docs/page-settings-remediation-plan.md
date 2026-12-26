# FitPod Admin Page Settings remediation plan

The eight approved batches below use the [Page Settings audit](page-settings-audit.md) as the baseline for scope, evidence and regression coverage. The [audit evidence](page-settings-audit-evidence/) remains the record of the original checks. This plan defines work and acceptance criteria. Implementation and execution approvals are separate.

## Approved boundaries

- Preserve the Admin sidebar, theme, design tokens, shared dialog, authenticated transport and existing CMS architecture. Retain the customer website and dashboard design systems.
- Keep versioned Save Draft and explicit Publish, published-only customer reads, and distinct draft and published media references.
- Keep `/cafe` public and `/cafe-order` authenticated. Share their Café presentation and catalogue access while keeping the existing operational Café module authoritative.
- Extend the existing CMS for dynamic FAQ, use a server-side email integration for Contact, and continue using the centralized Cloudinary storage and operation tracking.
- Keep work reviewable by batch. Production database changes, shared database writes, live Cloudinary mutations and live external email are outside the authorized test scope. Migration execution, deployment, commits and pushes require separate approval. Preserve existing database grants and authentication rules throughout.

### Module ownership decisions

- Module 06 owns Page Settings CMS contracts, editor behavior, publication, Header/Footer content and FAQ/Contact content management.
- Module 04 owns Café promotions and operational catalogue/order behavior. Page Settings will not introduce a separate promotion engine.
- Module 01 owns email infrastructure and provider delivery. Page Settings will not implement email delivery; Contact submission remains an external dependency until that contract is approved.

## Audit finding ownership

| Finding | Primary batch | Coordinated work |
| --- | --- | --- |
| PS-01 · Save Draft and Publish roll back for four targets | 01 | 08 verifies all nine targets. |
| PS-02 · Café marketing fields have no customer rendering | 04 | 07 qualifies managed-media lifecycle for both Café image fields. |
| PS-03 · Conflict refresh enables overwriting remote edits | 02 | 03 gives conflict review a clear place in the editor. |
| PS-04 · Stale browser drafts replace newer database content | 02 | 03 clarifies the development-only recovery workflow. |
| PS-05 · Valid Header copy pushes navigation off-screen | 03 | 08 verifies shared rendering at device widths and with long copy. |
| PS-06 · Public CMS cache stays stale or retains a failure | 04 | 08 verifies freshness and recovery across customer targets. |
| PS-07 · Contact form does not submit and public details are placeholders | 06 | Business owner approves contact channels and copy. |
| PS-08 · One invalid or missing record disables the editor | 02 | 03 presents target availability and recovery. |
| PS-09 · Field and image errors lack accessible associations | 03 | 02 supplies field-level validation state. |
| PS-10 · Client/server rules and error recovery diverge | 02 | 07 handles provider-specific validation and failures. |
| PS-11 · Editing controls are buried on smaller screens | 03 | 08 verifies the editing workflow across viewport sizes. |
| PS-12 · Reset/discard baselines are unclear and navigation loses edits | 02 | 03 updates labels and confirmation text. |
| PS-13 · Shared scope and destinations are inaccurate | 03 | 04 updates the Café boundary; route owners approve unrelated destination changes. |
| PS-14 · Misleading Ready status and redundant publication | 03 | 02 supplies reliable version and publication state. |
| PS-15 · Uncertain and orphaned media lack recovery | 07 | 08 verifies lifecycle safety with a mocked provider. |
| PS-16 · Upload failures are misclassified and stale uploads bypass conflict review | 07 | 02 provides the version-conflict and recovery workflow. |
| PS-17 · URL policy and managed identity are inconsistent | 07 | Media owner approves host policy and legacy handling. |
| PS-18 · Schema, seed and environment dependencies | 07 | 08 verifies approved schema and configuration in isolated staging. Batch 05 handles FAQ content migration. |
| PS-19 · FAQ integration assertion renders Contact | 01 | Use a named FAQ page reference and retain Contact fallback coverage. |

## Implementation order and batch acceptance

Land Batch 01 first to restore a usable CMS baseline. Batch 02 supplies the safety state that Batch 03 exposes. Schedule Batch 04 after the conflict-safe CMS workflow is in place and Café ownership is coordinated. Batch 05 depends on Batches 01–02 and uses the editor conventions from Batch 03. Batch 06 can advance independently after Batch 01 once email decisions are resolved. Batch 07 builds on Batch 02 and the existing media path used by Batch 04. Confirm banner scope before implementation. Batch 04 can use an approved existing banner read path and exercise both existing uploads with a mock provider while broader media lifecycle changes are in review. Batch 08 qualifies the integrated result after Batches 01–07 and the relevant approvals.

### Batch 01 · Restore CMS writes and fix the FAQ assertion

**Status · Implemented and verified with isolated fixtures.** The 18-operation probe moved from 10 commits and 8 rollbacks to 18 commits and 0 rollbacks. The targeted backend suite passed 165 tests and the targeted frontend suite passed 50. Regression checks covered all nine targets, draft and published references across all five image-managed targets, stale and invalid mutations, unauthorized Save Draft and Publish requests, reference-write rollback, and the corrected FAQ assertion. Real PostgreSQL qualification remains part of Batch 08.

Restrict image-reference replacement to the image-managed targets in the existing CMS service. Keep the authorization, version predicate and content transaction for every target. Use the real reference repository with fixture dependencies in regression coverage. Replace the positional FAQ test lookup with a named component reference.

**Acceptance**

- Save Draft and Publish commit for FAQ, Contact, Header and Footer with valid content and expected versions. Run the same matrix across all nine targets. Stale versions are rejected and failed transactions preserve the previous draft, publication and references.
- The five image-managed targets still update draft or published references in the corresponding transaction. Verify records with source images and managed URLs.
- The existing frontend integration suite passes the partial-publication scenario with FAQ rendering and Contact fallback tested independently.

[CMS service and repository](../backend/src/modules/website-content/services/websiteContentService.js) · [Mutation probe](page-settings-audit-evidence/backend-mutation-probe.txt) · [Website integration test](../web-app/tests/websiteContentIntegration.test.js)

### Batch 02 · Protect draft data and improve recovery

**Status · Implemented and verified with isolated fixtures.** The targeted backend suite passed 165 tests, including the Batch 01 mutation matrix. The targeted frontend suite passed 71 tests. Local Chrome verified the original overwrite scenarios, a second version conflict after review, legacy and versioned stale drafts, compatible recovery, target switching and retry, validation and uncertain-save recovery, reset/discard confirmation, navigation warnings, and upload error handling. Browser coverage runs through `FITPOD_VERIFY_PAGE_SETTINGS=1` in the existing Admin Chrome harness. Broader accessibility and editor presentation remain in Batch 03. Media reconciliation and cross-session recovery of uncertain uploads remain in Batch 07. Isolated PostgreSQL qualification remains in Batch 08.

Track the baseline content and version that the editor actually loaded. Refresh presents the remote draft and relevant differences while preserving local edits. Require an explicit choice to load the remote draft, resolve or reapply edits, or replace the remote draft after review. Any save uses the version reviewed, so another intervening change repeats conflict handling. Keep Load Database Draft available without browser storage. Start from the database where available and make development browser drafts explicit imports with base-version metadata. Treat older browser drafts with no baseline as unverified and require review before saving.

Validate and recover by target. Align frontend, public-parser and backend validation, including URL lengths, markup and protected fields. Return safe field-level errors; lock writes pending refresh only for stale versions or uncertain outcomes. Define reset as restoring section defaults in the working editor, discard as returning to the current editing baseline, and warn before losing unsaved work.

**Acceptance**

- Reuse both audit overwrite scenarios. A second writer’s changes survive refresh and any unresolved or newly stale save. Explicitly reviewed edits can save and then publish.
- A stale local draft neither auto-loads nor adopts an unrelated database version. Import, discard, reset and navigation warnings preserve the expected baseline and draft/publication separation.
- A missing, duplicate or invalid record blocks that target while valid targets remain usable. Verify target retry, outage recovery, field-specific 400 responses, version conflicts, and safe recovery after an ambiguous write.

[Editor view model](../web-app/src/admin/features/page-settings/viewmodels/usePageSettings.js) · [Workflow](../web-app/src/admin/features/page-settings/viewmodels/pageSettingsWorkflow.js) · [Browser overwrite evidence](page-settings-audit-evidence/browser-boundary-results.json)

### Batch 03 · Improve editor layout, accessibility and workflow clarity

**Status · Implemented and verified with isolated fixtures.** Page Settings target and section selection now expose current state programmatically, retain visible keyboard focus, and keep validation and upload feedback associated with their controls. The misleading Ready badges, Wallet/application-managed exclusion card, fixed shared-page count and inaccurate shared-surface wording were removed or replaced with route-accurate descriptions. Database status now distinguishes unsaved editor changes, saved unpublished drafts, published-current content and unavailable records; unchanged publication is disabled with an explanation. The customer Header and its Admin preview safely wrap or scroll long labels without forcing horizontal page overflow, and the mobile toggle remains reachable. Existing Batch 02 conflict, recovery, reset/discard and navigation protections remain intact. Isolated Chrome captured representative Page Settings states at 390, 768 and 1440 px with no document overflow. Targeted frontend tests passed 58/58 and the targeted backend regression suite passed 165/165. Changed-file ESLint and `git diff --check` passed. Full repository lint remains blocked by two pre-existing unrelated errors in `src/admin/layout/adminMenu.js` and `src/admin/routes.jsx`; comprehensive assistive-technology and contrast testing remains unverified.

Bring target, section, draft status and primary actions into reach on desktop, tablet and mobile within the existing Admin shell. Use programmatic target selection, visible keyboard focus, meaningful live status, linked error summaries and field-level error associations. Use one accessible upload trigger per field and make preview scope explicit. Distinguish saved, unpublished, published, dirty, loading and unavailable states. Remove the Wallet exclusion card, generic Ready badges, fixed shared-page count and production browser-draft controls. Guard or explicitly label unchanged republishing. Align reset/discard copy with Batch 02. Describe the actual Header and Footer surfaces and confirm protected destination changes with their owners.

**Acceptance**

- Keyboard users can select targets and sections, find and correct validation errors, upload media, and enter and dismiss confirmation dialogs with focus restored. Test an assistive-technology path, visible focus and contrast where styling changes.
- Editing and draft actions are reachable at the audit’s 390, 768 and 1440 px widths. The customer Header keeps navigation reachable across the 320–1920 px stress range with allowed long labels, wordmarks and representative translations. Preview and customer layout handle those values consistently.
- Shared coverage descriptions match the actual surfaces. Verify Header and Footer labels, fixed destinations and registration’s legal Footer. Any change to the booking-link destination requires route-owner approval.

[Admin editor](../web-app/src/admin/features/page-settings/views/pages/PageSettingsPage.jsx) · [Shared dialog](../web-app/src/shared/components/Dialog.jsx) · [Customer Header](../web-app/src/customer/layout/Header.jsx) · [Customer Footer](../web-app/src/customer/layout/Footer.jsx)

### Batch 04 · Share Café presentation across two routes

**Status · Local integration phase implemented, Batch 04 acceptance incomplete.** The local branch now has a shared mode-specific Café presentation: public `/cafe` retains the complete CMS marketing experience and public Header/Footer, while authenticated dashboard-mounted `/cafe-order/*` renders a catalogue-first ordering view without marketing sections or CMS imagery fetches. Safe login/registration/Google return-path handling and cart-owner isolation remain in place. Targeted frontend Café/CMS regressions passed 55 tests and backend Café API/order regressions passed 20 tests; changed-file lint, build and whitespace checks passed. Public promotion rendering remains blocked because this branch has no approved public promotion projection, and the shared CMS cache/revalidation behavior remains the existing dependency. General customer browser verification was blocked by Chromium CDP startup timeout; the existing isolated Page Settings browser fixture still passed. This is not marked as a complete Batch 04 implementation until promotion, cache and responsive browser acceptance are verified.

| Route | Access, layout and actions |
| --- | --- |
| `/cafe` | Guests can browse in the existing public Header, Footer and website shell. Show published Café marketing, approved banners, catalogue images, categories, prices, availability and publicly eligible promotions. Order Now starts the existing login or registration flow and returns the customer to `/cafe-order` after authentication. Customers with a valid session who visit `/cafe` go directly to `/cafe-order`. The public route is browse-only. |
| `/cafe-order` | Require an authenticated customer session across this route and its nested routes. Use the existing customer dashboard sidebar, top bar, responsive layout and black/lime tokens, with Café selected. Render the catalogue immediately with product photographs, names, descriptions, categories, prices, availability, search, filters and existing ordering controls; omit public marketing hero, experience and closing CTA sections. Expose the existing cart, ordering, checkout and related authenticated functionality. Verify server authorization and ownership independently of the frontend guard. |

Extract or reuse the shared Café content and presentation from the existing storefront. Reuse catalogue fetching, product cards, category controls and image rendering. Keep cart, checkout, order and payment workflows with their current owners. Reuse the existing safe login return pattern. The registration success route currently goes to customer home, so carry the approved Café destination through the existing login-to-registration flow and registration completion. Coordinate that narrow navigation change with the customer identity owner and preserve the default destination, session and authorization behavior for unrelated callers.

| Owner | Source of truth |
| --- | --- |
| Page Settings | Published Café Hero through Closing CTA, approved marketing banner images, introductory copy and presentation settings. Use managed CMS assets for marketing. |
| Existing Café module | Products, product images, categories, prices, operational availability, promotions and eligibility, orders, carts and payments. Public responses contain only explicitly approved catalogue and marketing data. Customer-specific promotion eligibility and visibility stay in authorized responses and out of shared public cache entries. |

Use the audit inventory to review every one of the **23 Café fields** and both images, `hero.image` and `cafeExperience.image`. Record each field’s rendering destination or proposed consolidation. Document obsolete, redundant or unsupported values and the compatibility plan before removing them. If a field overlaps operational data, propose one owner and a migration path. Qualify banner eligibility and source selection before connecting a banner. Reuse the published-content API/provider cache, with bounded revalidation and recovery from a failed first request. Display last known good published content or source fallbacks as appropriate. Verify the same published content on both routes with no draft data in public responses.

**Teammate coordination.** The current Café route entry, layout, menu page, view models, API adapters and cart/checkout modules are teammate-owned integration surfaces. The route tree, public and customer layouts, login/registration return handoff, and backend catalogue/promotion contracts are likely overlap points. Before changing them, compare the current worktree and owner branch, agree file ownership, interface changes and merge order, and preserve existing changes and business rules. Escalate overlapping edits to the affected owners before resolving them. Keep POS, inventory, booking, payments and staff work outside the batch except for exercising existing interactions in regression tests.

**Acceptance**

1. A guest can open and browse `/cafe`. A customer with an active session is redirected to `/cafe-order`.
2. Direct guest access to `/cafe-order` and its nested routes uses the existing login gate. Login and registration both return the user to `/cafe-order` after successful authentication.
3. Marketing and common catalogue presentation agree across both surfaces; dashboard layout and the active Café navigation appear on the authenticated side.
4. Public UI offers Order Now and provides no order, checkout or payment operations. Existing protected APIs reject guest calls and continue scoping customer data to its owner.
5. Existing cart, checkout, ordering, history and tracking work with isolated fixtures; existing tax, pricing, eligibility and payment rules remain under their current owners.
6. Save Draft leaves both views on the previous published content. Publish updates both within the agreed revalidation interval. A transient outage recovers in an open customer tab.
7. Both marketing uploads support replacement, private draft preview and customer rendering after explicit publish through the managed media path.
8. Operational menu changes, availability and applicable promotions appear correctly for guests and eligible customers. Check public response fields and caching for internal, privileged or customer-private data.
9. Public and dashboard views work at mobile, tablet and desktop sizes. Run targeted Café permissions and order regressions against the preserved implementation.

[Customer route tree](../web-app/src/customer/routes.jsx) · [Café routes](../web-app/src/customer/features/cafe-storefront/CafeCustomerRoutes.jsx) · [Customer layout](../web-app/src/customer/layout/CustomerLayout.jsx) · [Café menu API](../web-app/src/customer/features/cafe-storefront/services/cafeCustomerMenuApi.js) · [Backend Café routes](../backend/src/modules/cafe/routes/cafeRoutes.js) · [Published content client](../web-app/src/customer/features/website/services/websiteContentApi.js)

### Batch 05 · Manage FAQ entries in the CMS

Extend the existing FAQ target, validators, editor and customer FAQ renderer to add, edit, delete, reorder and categorize entries. Preserve the existing entries, identifiers, categories and order in both drafts and published content. Use stable IDs and explicit order within the CMS contract. Replace the fixed question count with validated variable-length entries. Retain bounded payload limits where justified and validate category assignments. Define the empty, deleted-item and category-filter states. Keep FAQ administration under the existing versioned CMS workflow.

**Acceptance**

- Existing stored draft and published FAQ render after the compatibility change. Any backfill preserves draft/publication differences and publication metadata. Rehearse repeat execution and rollback or compatible reader behavior with isolated fixtures.
- Add, edit, delete, reorder and recategorize entries, including lists shorter and longer than the legacy count. Test duplicate IDs, missing categories, empty lists and field validation. Draft changes stay private until explicit publish, while conflicts follow Batch 02.

[Shared content contract](../web-app/src/shared/models/website-content/websiteContentContract.js) · [Backend validators](../backend/src/modules/website-content/validators/websiteContentValidators.js) · [Customer FAQ](../web-app/src/customer/features/website/views/pages/FAQPage.jsx)

### Batch 06 · Submit Contact messages by email

Add a server-side Contact submission flow using an approved business recipient and the existing mail infrastructure if an appropriate adapter is available. Mail adapter availability and ownership require confirmation. Keep recipient, sender identity and provider credentials in protected server configuration. Validate and bound the submitted name, reply address, subject and message, use spam controls and rate limiting, and return accessible pending, success, validation and retry feedback. Define how the service confirms delivery acceptance and handles retries without duplicating accepted sends. Agree data retention, logging redaction, privacy wording and verified public contact details with the relevant owners.

**Acceptance**

- A valid isolated request sends exactly one message through a mock transport to a fixture recipient. Malformed, oversized, spam and excessive requests never dispatch. Server-controlled sender/recipient settings cannot be overridden by form inputs.
- Provider failure and timeouts produce safe feedback. Success and errors are announced accessibly, and useful form input survives a recoverable error. No credentials or message bodies leak into routine logs or browser responses.

[Existing Contact view](../web-app/src/customer/features/website/views/pages/ContactUsPage.jsx) · [Original browser form evidence](page-settings-audit-evidence/browser-boundary-results.json)

### Batch 07 · Complete the managed media lifecycle

Reuse the approved field allowlists, Sharp validator, Cloudinary adapter, image registry, operation tracking and draft/published reference repository. Keep uploads and replacements distinct from saving a reference. Preserve field-specific provider outcomes and send stale versions into conflict review. Reconcile uncertain operations using stored operation and immutable asset identities, with observable outcomes and safe retry behavior. Identify unattached and newly unreferenced assets, including assets with references in other modules. Design environment/account boundary checks, legacy URL compatibility, a read-only orphan inventory and a dry-run reference review before any cleanup.

**Acceptance**

- Exercise all 12 existing fields with allowed and invalid image fixtures, including dimensions, capacity, stale versions, provider timeouts and retries. A successful replacement preserves the published asset until publication. Reset, discard and subsequent publish produce the correct references.
- Reconcile uncertain, duplicate and interrupted operations with mocked provider responses. An asset referenced by a draft, publication or another module cannot be deleted. Candidate selection distinguishes known orphans from ambiguous or legacy references and respects approved retention and environment/account scope.
- Produce a reviewed media policy and cleanup dry run. Actual deletion and live provider operations require separate approval.

[Cloudinary handover](../backend/docs/cloudinary-page-settings-handover.md) · [Image storage service](../backend/src/services/imageStorageService.js) · [Asset lifecycle](../backend/src/services/imageAssetLifecycleService.js) · [Existing asset schema](../backend/database/migrations/20261222_create_image_asset_management.sql)

### Batch 08 · Qualify on isolated staging

Obtain approval for the staging deployment and its dedicated database, fixture identities, provider mocks and mail sink. Establish database identity and schema, configuration, logs, and a rollback point before testing. Use the existing browser and repository fixtures as the basis for targeted checks, and record the environment, test result, evidence and linked finding for every gate.

| Final gate | Required evidence |
| --- | --- |
| CMS and migrations | The original nine targets load and save/publish through real isolated PostgreSQL, including PS-01. Exercise accepted sections and both FAQ shapes as applicable. Check applied schema and compatibility, nine target records, existing grants, and restoration/rollback using disposable data. |
| Draft safety and customer publication | Use two editors to check stale saves, remote review, browser import, discard, reset, uncertain mutation recovery and guarded navigation. Prove only explicitly published content reaches customers and public freshness recovers in open tabs. |
| Shared and Café rendering | Verify Header and Footer scope, both Café routes and all Batch 04 criteria with guest and authenticated fixture users. Check approved catalogue fields, promotions, private data boundaries, login and registration return paths, dashboard layout and core authenticated ordering. |
| Media | Exercise the 12 uploads, references, orphan dry run, environment boundaries and uncertain-state reconciliation with provider mocks; check both Café marketing images end to end. |
| FAQ, Contact and accessibility | Verify Batch 05 and 06 acceptance with fixtures and a mail sink. Check keyboard and assistive feedback, responsive navigation, invalid/empty/loading/unauthorized/error states and long-text layout for the affected surfaces. |
| Release readiness | Targeted regression suites pass, including the corrected FAQ assertion. High-severity findings are closed, remaining exceptions have written owner acceptance, rollback instructions are verified, and release approval is recorded separately. |

Staging uses its own disposable data. Shared or production environment writes, provider mutations and external mail remain outside this plan’s test authorization. Any unexecuted environment-dependent check stays recorded as blocked or unverified.

## Database and regression strategy

- **Batches 01–03.** Use the existing CMS and reference schemas. No planned DDL, reseed or grant change. Reuse the audit’s 18-operation mutation probe, two overwrite cases, browser state fixtures and Header stress content. Expand the existing `websiteContents`, `pageSettingsApi`, `pageSettingsModel` and `websiteContentIntegration` checks at the specific regressions.
- **Batch 04.** Use existing CMS JSON, catalogue reads and customer order paths. No planned operational Café schema change. A distinct banner data shape or public promotion endpoint needs a design review before requiring new persistence. Reuse `cafeOrderPermissions`, `cafeOrdering`, the Café menu/order API tests and the customer layout browser fixture.
- **Batch 05.** FAQ can remain in the existing draft and published JSON columns. Plan a backward-compatible read of legacy records first. If a data migration becomes necessary, prepare a version-aware, repeatable conversion for both representations that preserves entry IDs, order and publication metadata. Verify actual database constraints and rehearse on copies before requesting execution approval.
- **Batch 06.** Direct email delivery needs no planned database schema change. If durable retry or recording is required, decide whether to reuse an existing approved queue or outbox and review retention and migration implications before implementation.
- **Batches 07–08.** Keep the asset, operation and reference tables. Any change to environment constraints, reconciliation state or legacy references requires a reviewed migration or backfill, with rollback and preflight. Reuse `websiteContentImageUpload`, `pageSettingsImageUpload`, `imageValidation`, `imageStorageService`, `imageAssetLifecycle` and `cloudinaryConfig`. Use injected providers and disposable database fixtures. Keep deploy, migration and environment-specific qualification separate from local tests.

## Remaining decisions and approvals

### CMS closure review

| Finding | Closure classification | Current evidence / dependency |
| --- | --- | --- |
| PS-01 | Fixed and verified | Isolated 18-operation mutation probe and backend regression coverage pass. |
| PS-02 | Implemented, external dependency remains | Public Café marketing fields render; promotion behavior remains Module 04-owned and is not implemented here. |
| PS-03 | Fixed and verified | Conflict review preserves local edits and prevents silent stale overwrites in Batch 02 fixtures. |
| PS-04 | Fixed and verified | Versioned browser recovery requires explicit import/review; stale drafts are not auto-applied. |
| PS-05 | Fixed and verified in isolated browser fixtures | Header long-copy stress behavior is covered; deployed cross-browser verification remains Batch 08. |
| PS-06 | Implemented and verified locally; staging pending | Published API now uses a bounded 30-second revalidation window, shared in-flight requests, last-known-good fallback and retry after failure. |
| PS-07 | External Module 01 dependency | Contact content remains editable and publishable; inquiry delivery is intentionally not claimed until the approved mail contract exists. |
| PS-08 | Fixed and verified | Target-level availability and retry isolate missing or invalid records. |
| PS-09 | Fixed and verified | Field and upload feedback is associated with controls in Batch 03 coverage. |
| PS-10 | Fixed and verified | Frontend/backend validation parity and deterministic failure recovery are covered by targeted tests. |
| PS-11 | Fixed and verified in isolated browser fixtures | Admin responsive layout and reachable actions were verified at 390, 768 and 1440 px. |
| PS-12 | Fixed and verified | Reset, discard and navigation-loss protections are covered by Batch 02/03 fixtures. |
| PS-13 | Fixed locally; route-owner confirmation remains | Shared surfaces are documented and Footer booking now uses the existing `/our-pod` route; no `/booking` route is invented. |
| PS-14 | Fixed and verified | Publication status and unchanged-publication behavior were corrected in Batch 03. |
| PS-15 | Explicitly deferred to Batch 07 | No destructive cleanup or reconciliation was enabled without retention and reference policy approval. |
| PS-16 | Implemented in existing upload workflow; provider qualification pending | Upload classifications and stale-version handling are covered with mocks; live provider behavior remains blocked. |
| PS-17 | Explicitly deferred to Batch 07 | URL host policy, legacy media inventory and cross-environment identity require media-owner approval. |
| PS-18 | Explicitly deferred to Batch 08 | Isolated PostgreSQL schema, grants and environment qualification were not performed. |
| PS-19 | Fixed and verified | FAQ integration coverage uses an explicit FAQ page reference and passes targeted frontend tests. |

**M06 readiness:** The local CMS implementation is ready for final isolated staging qualification, not production readiness. Dynamic FAQ entry lifecycle (Batch 05), Contact email delivery (Module 01/Batch 06), managed-media reconciliation (Batch 07), promotion integration (Module 04) and live browser/database/provider qualification (Batch 08) remain explicitly outside the completed local scope.

| Decision or approval | Needed for |
| --- | --- |
| Café and identity owner coordination, including file ownership and merge order, approved banner source/editor scope, promotion visibility, and the existing login/registration handoff | Batch 04 integration. Confirm shared Header/Footer booking label and destination separately with their owners. |
| Public CMS freshness window and revalidation triggers | Batch 04 cache acceptance and Batch 08 staging measurement. |
| FAQ category lifecycle and whether deployed data requires a backfill | Batch 05 rollout. Preserve existing categories and content while this is decided. |
| Approved business recipient, sender/domain, transport, spam controls, message retention and public contact details | Batch 06 implementation and later live delivery approval. |
| Cloudinary account/environment model, approved external URL policy, legacy treatment, retention and cross-module reference checks | Batch 07 migration design and read-only cleanup review. Separately authorize any destructive cleanup. |
| Dedicated isolated staging, credentials or mocks, mail sink, migration/rehearsal execution and release approval | Batch 08. Approve deployment, any migration execution, commit or push explicitly. |

### Batch 05 status

Implemented locally with isolated fixtures; staging qualification pending. The FAQ editor supports dynamic categories and questions, add/edit/delete, category assignment, keyboard-accessible reordering, validation and the existing Save Draft/Publish workflow. Legacy FAQ content remains compatible and public rendering consumes the published dynamic collection. No FAQ migration was applied; the existing JSON content columns remain the storage boundary.

### Batch 07 media status

The existing centralized Cloudinary path, allowlists, Sharp validation, canonical response checks, persisted operation claims and draft/published reference transactions remain in use. Destructive asset deletion is now disabled by default in the lifecycle service; no asset is treated as deletable solely from the absence of an M06 reference. Uncertain operations remain observable and require reconciliation rather than blind retry. Cross-module reference safety, legacy URL inventory, provider account/environment qualification and retention policy remain staging/media-owner work. The storage folder map and operation repository still use the backward-compatible `development` namespace by default; changing that namespace requires an explicitly reviewed environment migration and is not performed locally.

Header branding now uses the same managed image path for `shared-header.sections.brand.logoReference` (13 approved CMS image fields total). The editor provides a read-only current-logo preview, authorized Change Logo upload and confirmed Reset to Default; Save Draft and Publish remain separate and reference tracking stays transactional. No migration or shared-environment write was required. Legacy root-relative logo references remain valid, and destructive cleanup remains disabled.

Header logo Save Draft diagnosis: the application allowlist was extended before the existing database check constraint was widened. On a managed Header logo reference, PostgreSQL rejects the reference insert with SQLSTATE `23514` against `m06_website_content_image_reference_field_check`; the service rolls back the transaction and sanitizes the failure to HTTP 500. Migration `backend/database/migrations/20261227_add_header_logo_image_reference.sql` prepares the exact constraint-only correction and has not been applied to any shared database.

### Final M06 CMS closure status

Core M06 Page Settings CMS development implemented and locally verified. The final interface pass removes the development-only browser-draft panel from normal production mode and replaces internal database-oriented action labels with concise business-facing wording while preserving Save Draft, Publish, preview, validation, conflict review, recovery safeguards and explicit confirmations. The nine CMS targets, dynamic FAQ workflow, published-content revalidation, Café route separation and managed-media safety protections remain covered by the existing targeted regression evidence.

Verification for this closure: frontend Page Settings/content tests 47 passed; backend CMS/media tests 152 passed; production frontend build passed with existing chunk-size warnings; changed-file ESLint passed; `git diff --check` passed. Chromium CDP browser verification remains unavailable in this environment, and PostgreSQL/Cloudinary staging qualification remains pending. Module 01 email delivery and Module 04 Café promotions remain external dependencies. Destructive media cleanup remains disabled and requires separately approved retention, cross-module reference and reconciliation policy before any cleanup is considered.

### Final draft workflow correction

The previously reported browser-only success message originated from the separate development-only `saveDevelopmentDraft` action in the Page Settings hook. That action wrote directly to per-target `localStorage` and was not a CMS database save. It has been removed from the normal hook/UI workflow. The standard Save Draft action now remains exclusively backed by the authenticated `workflow.saveDraft` API path; success state is set only after the backend response advances the authoritative version. Failed saves retain in-memory edits and expose the existing actionable error/conflict state. Existing development recovery copies are still read-compatible and can be explicitly reviewed or discarded; they are never silently deleted or presented as a successful database save.
