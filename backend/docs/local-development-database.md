# Restricted local development database

The project lead supplies an approved `backend/.env` through the team's secure channel. Use the [local startup guide](../../docs/local-development-setup.md) for backend, web and mobile commands.

| Environment variable | Restricted database login |
| --- | --- |
| `DATABASE_URL` | `fitpod_shared_runtime` |
| `FITPOD_BOOKING_DATABASE_URL` | `fitpod_booking_v4` |
| `FITPOD_BOOKING_PUBLISHER_DATABASE_URL` | `fitpod_booking_publisher` |
| `FITPOD_SHARED_STAFF_DATABASE_URL` | `fitpod_staff_app` |

For current Admin Phase 02 development, use the [qualification target](qualification-database-target.md). Use direct connections to `fitpod_db` with exactly `sslmode=verify-full&channel_binding=require`. URL-encode connection credentials. Supply the dedicated `STAFF_JWT_SIGNING_KEY` and separate Customer `JWT_SECRET`. The backend validates host, role and branch selection before allocating pools. Startup checks database identity, runtime privileges and booking isolation before listening.

The publisher credential is used to verify the publication boundary. Qualification publication remains closed. Keep scheduled jobs paused and use isolated sandbox provider configuration. Local startup never runs database migrations.

## Admin schema compatibility

The deployed production application stays paired with its current schema and deployment configuration. Current code retains the legacy `ADMIN` authorization path only before the Phase 02 role catalogue is installed. Once `SUPER_ADMIN` exists, legacy `ADMIN` profiles are ineligible for Admin sign-in. Qualification uses the migrated catalogue, with 56 `SUPER_ADMIN` grants and 11 `SYSTEM_ADMIN` grants. Access requires an active account with the assigned role. Staff retains its own runtime pool and activation checks.

A production rollout requires a separate reviewed migration and deployment plan. Leave existing local credential files in place for recovery. The standard and optional device launchers read their connection URLs from the backend environment.
