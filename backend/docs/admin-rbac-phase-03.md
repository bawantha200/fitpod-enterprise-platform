# Admin RBAC Phase 03 qualification

Phase 03 uses one Admin application with the existing Gym and Café workspaces.
The Admin identity response exposes effective grants already checked by the
backend. The frontend uses them to decide which navigation, pages, monitoring
views and actions may mount. System Admin uses the scoped Phase 02 projections.
The original Super Admin dashboards and business routes remain available.

The qualification connection pool leaves headroom below the shared role's
connection limit. Staff authorization diagnostics identify the failed stage
and a sanitized category. The [Café remediation](qualification-cafe-read-remediation.md)
records the reviewed qualification-only column grants and rollback. The three-panel
Custom Role editor reuses the operational permission catalogue and the existing
create and edit API contracts.

## Verified results

Authenticated live checks ran against `fitpod_db` on `br-late-frost-aowmpi1h`.
The browser and API checks were limited to reads and normal session operations.

| Check | Result |
| --- | --- |
| Super Admin live regression | 16/16 passed, including Café Orders, Promotions, and Reports. |
| System Admin restricted URLs | 17/17 denied, with no non-authentication API requests from the denied pages. |
| Backend authorization | 9/9 read-only probes returned HTTP 403 with `STAFF_ACCESS_DENIED`. |
| System Admin session lifecycle | Refresh, workspace switching, logout, previous bearer rejection, Back navigation, direct dashboard redirect, and re-login passed. Logout returned HTTP 204 and the previously working bearer then returned HTTP 401. |
| Protected grants | Authenticated identity returned 56 effective grants for Super Admin and 11 for System Admin, matching the approved catalogue. |
| Custom Role editor | 14/14 focused frontend tests passed. Changed-file lint and the production frontend build passed. Create and edit interactions used fixture responses. |

## Outstanding verification and limitations

- Intermittent HTTP 503 responses occurred during live checks. The affected
  security checks passed on targeted rerun. The underlying cause remains unconfirmed.
- The private test windows closed. The environment blocked cleanup of their
  temporary Edge profile folders.
- Custom Role writes to the live database were outside verification. The
  editor's save flow was verified with fixtures.
- Pod maintenance writes were verified in a disposable fixture. No live pod
  maintenance status change was tested.
- Production rollout was outside qualification and has not been performed.
