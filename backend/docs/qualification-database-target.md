# Admin Phase 02 qualification target

The development configuration explicitly selects `FITPOD_SHARED_DATABASE_TARGET=qualification`, `NODE_ENV=development` and `FITPOD_LOCAL_ADMIN=true`.

| Setting | Value |
| --- | --- |
| Neon project | `young-morning-07785860` |
| Branch | `fitpod-admin-qualification` |
| Branch ID | `br-late-frost-aowmpi1h` |
| Direct host | `ep-still-mode-ao8uo8z7.c-2.ap-southeast-1.aws.neon.tech` |
| Database | `fitpod_db` |
| Endpoint fingerprint | `6eb0c3e81e22` |

Set `DATABASE_NEON_BRANCH_ID` and `FITPOD_BOOKING_PUBLICATION_BRANCH` to the branch ID shown above. Use all four [restricted runtime URLs](local-development-database.md) for this host. The local server verifies its role and database identity gates, historical retirement count and publication guard. The qualification branch already has the Phase 02 migration. No migration or account creation is part of onboarding.

Keep background jobs paused. Use only approved sandbox payment and media settings. Qualification clears inherited public callback destinations and disables password-recovery email. Keep live-provider credentials out of the development files. Use HTTPS for device testing because the database was cloned from production. Access and share only approved test records.

Use `disposable` with `NODE_ENV=test` for the loopback fixture target when required by a test. Production stays on its existing host and branch with hosting-injected environment variables. The obsolete qualification branch remains historical.
