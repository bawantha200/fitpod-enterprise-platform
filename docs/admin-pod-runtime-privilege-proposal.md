# Admin pod runtime privilege proposal

This is a proposal only. It has not been executed, and no live Neon connection is required for the Admin Pod feature changes.

The current pod repository uses the application pool. The restricted booking roles are intentionally protected from arbitrary pod and booking writes, so they must not be reused for this Admin route. If production moves Admin pod writes to a restricted runtime, use a separately reviewed `fitpod_admin_runtime` role (or the deployment's equivalent) with only the following minimum access:

- `USAGE` on schema `public`.
- `SELECT` on the non-secret pod display columns used by the Admin list/detail queries: `id`, `name`, `location`, `description`, `capacity`, `equipment`, `image_url`, `hourly_rate`, `status`, `created_at`, `updated_at`, and `deleted_at` for predicates.
- `INSERT` only on pod content columns: `name`, `location`, `description`, `capacity`, `equipment`, and `image_url`. Do not grant `status`, `tuya_device_id`, or `deleted_at` insertion.
- `UPDATE` only on `name`, `location`, `description`, `capacity`, `equipment`, `image_url`, and `updated_at`. Do not grant status, Tuya assignment, deletion, or archival columns.
- `SELECT` on the minimum booking evidence columns needed by the capacity guard: active-booking identifiers/status/payment/time/deletion fields, and issued-pass `booking_id`, `created_at`, and `status`.
- `SELECT` on `booking_pricing_rules.is_active` so the service can verify that canonical pricing exists. The Admin pod route must not receive write access to pricing rules through this grant.

The grant should be accompanied by a privilege test that proves the role cannot update pod status or Tuya identifiers, delete/undelete pods, write bookings or passes, or modify pricing rules. Role creation, grants, migrations, and deployment remain operational prerequisites and are intentionally outside this change.
