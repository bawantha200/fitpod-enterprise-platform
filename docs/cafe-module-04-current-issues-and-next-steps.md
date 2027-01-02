# Café Module 04 — Current Issues and Next Steps

**Reviewed:** 2026-12-22  
**Branch:** `Prabhashi`

## Findings from the current project

- The homepage Café links already navigate to `/cafe-order`. The storefront route is registered in `web-app/src/customer/routes.jsx` and rendered by `web-app/src/customer/features/cafe-storefront/CafeCustomerRoutes.jsx`.
- The screenshots show `/login?next=%2Fcafe-order%2Forders`. That is the **Customer** login route. “My orders” redirects a signed-out visitor to this route. Staff and Admin login are separate.
- At the time of this inspection, no process was listening on backend ports 5000 or 5001. This matches the browser's “Cannot reach the FitPod API” message and the earlier Vite proxy `ECONNREFUSED` errors. The storefront page can render while its API is unavailable.
- The screenshot's empty-menu text means the view model currently has zero visible items and no load error. It does not prove whether a database contains menu data. No database connection was made for this investigation.
- Existing source expects images as optional HTTPS `imageUrl` values. The item form labels the field “Image URL (optional)”; no Café upload endpoint or Café storage integration was found. `ItemImage.jsx` displays the image URL when present and otherwise shows an emoji fallback.

## Frontend routes and APIs

### Customer

- Homepage Café links: `/cafe-order` (`web-app/src/customer/layout/CustomerLayout.jsx`, `web-app/src/customer/features/home/views/pages/CustomerHome.jsx`).
- Storefront: `/cafe-order`, with cart, review, success, history and tracking routes in `web-app/src/customer/features/cafe-storefront/CafeCustomerRoutes.jsx`.
- Public menu: `GET /api/cafe/menu`. Expected envelope: `{ success: true, data: { categories: [...], items: [...] } }`. The customer adapter maps backend `sellingPrice` to UI `price`, retains UUIDs and `imageUrl`, and validates item availability.
- Customer login: `/login`, using the shared customer identity API. Customer order history calls `GET /api/cafe/orders/my`; details call `GET /api/cafe/orders/:orderId`; create calls `POST /api/cafe/orders`. These require a Customer session and backend ownership checks.
- The customer history route is protected in the frontend. A Cafe staff account should use Staff sign-in, not the Customer login page.

### Staff and Admin

- Staff login: `/staff/login` (`web-app/src/staff/routes.jsx`). Staff Café pages include `/staff/cafe/orders`, `/staff/cafe/pos`, `/staff/cafe/history` and `/staff/cafe/menu`. Staff web requests use the existing cookie/session transport. The backend Staff Café endpoints are mounted under `/api/staff/cafe/orders` through the shared Staff portal composition and require operational Staff permissions.
- Admin login: `/admin/login` (`web-app/src/admin/routes.jsx`). Admin Café pages are under `/admin/cafe/menu`, `/admin/cafe/categories`, `/admin/cafe/orders` and `/admin/reports`. Admin requests use the shared Admin session/transport.
- Customer, Staff and Admin authentication use different routes and session boundaries. Café code does not establish credentials or grant roles. The email/password alone cannot confirm the account's role or eligibility.

## Backend routes and response shape

The Café router is mounted once at `/api/cafe` in `backend/src/app.js` via `backend/src/modules/cafe/index.js`.

- Public reads: `GET /api/cafe/menu`, `GET /api/cafe/categories`.
- Admin catalogue operations: `/api/cafe/admin/categories` and `/api/cafe/admin/items` (GET/POST/PATCH/DELETE as declared in `backend/src/modules/cafe/routes/cafeRoutes.js`); guarded by shared Admin authentication.
- Customer operations: `POST /api/cafe/orders`, `GET /api/cafe/orders/my`, `GET /api/cafe/orders/:orderId`; guarded by Customer auth, with ownership enforcement for history/detail.
- Admin order/report reads: `GET /api/cafe/admin/orders`, `GET /api/cafe/admin/orders/:orderId`, `GET /api/cafe/admin/reports`; Admin-protected.
- Staff order operations: `/api/staff/cafe/orders` and its detail, walk-in and status routes, mounted through `backend/src/config/sharedStaffPortal.js` and protected by shared Staff session and RBAC middleware.
- Public menu response data is `{ categories, items }`. Categories contain `id`, `name` and display/order metadata. Items contain UUID `id`, UUID `categoryId`, `name`, `description`, `sellingPrice`, `imageUrl`, `isAvailable` and category display fields.
- Controllers use `{ success: true, data }` response envelopes. API failures are forwarded to shared error middleware; the frontend has loading, retry/error and empty states.

## Schema evidence and limits

The following describes the schema **expected by repository SQL and migration proposals**, not a live database inspection. The current database contents and deployed schema remain unknown.

- Catalogue tables used by SQL: `public.cafe_categories` and `public.cafe_items`.
- Category columns used: `id`, `name`, `description`, `is_active`, `sort_order`, `created_at`, `updated_at`.
- Menu item columns used: `id`, `category_id`, legacy/display `category`, `name`, `description`, `selling_price`, `image_url`, `is_available`, `deleted_at`, `created_at`, `updated_at`.
- Public menu SQL joins `cafe_items.category_id` to `cafe_categories.id`, and returns only active categories and items that are available, not soft-deleted, and assigned to active categories.
- Order repositories additionally expect `cafe_orders`, `order_items`, `cafe_order_status_history`, customer profiles/users and their documented IDs and columns. The staged migration proposals describe `cafe_orders.order_number`, order snapshots, and status-history constraints. These requirements need comparison with live metadata before any migration.
- Category names are checked case-insensitively in application transactions. The code and proposed migrations contain further constraints/index assumptions; verify their actual definitions before reuse or migration.
- No Café menu seed script was found in the inspected backend paths. The code has no supported fake-data fallback for production menu requests.

### Read-only SQL for an authorized non-production session

These queries are prepared for the later preflight only. They have **not** been run. First independently verify database, branch, endpoint and TLS identity, then run inside a read-only transaction. They return catalogue data and aggregate checks only; do not select customer rows.

```sql
BEGIN TRANSACTION READ ONLY;

SELECT current_database() AS database_name,
       current_schema() AS schema_name,
       inet_server_addr() AS server_address,
       inet_server_port() AS server_port;

SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('cafe_categories', 'cafe_items')
ORDER BY table_name, ordinal_position;

SELECT tc.table_name, tc.constraint_name, tc.constraint_type,
       kcu.column_name, ccu.table_name AS referenced_table,
       ccu.column_name AS referenced_column
FROM information_schema.table_constraints tc
LEFT JOIN information_schema.key_column_usage kcu
  ON kcu.constraint_schema = tc.constraint_schema
 AND kcu.constraint_name = tc.constraint_name
 AND kcu.table_name = tc.table_name
LEFT JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_schema = tc.constraint_schema
 AND ccu.constraint_name = tc.constraint_name
WHERE tc.table_schema = 'public'
  AND tc.table_name IN ('cafe_categories', 'cafe_items')
ORDER BY tc.table_name, tc.constraint_name, kcu.ordinal_position;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('cafe_categories', 'cafe_items')
ORDER BY tablename, indexname;

SELECT c.id, c.name, c.is_active,
       count(i.id) AS item_count,
       count(i.id) FILTER (WHERE i.is_available) AS available_item_count,
       count(i.id) FILTER (WHERE i.deleted_at IS NOT NULL) AS deleted_item_count
FROM public.cafe_categories c
LEFT JOIN public.cafe_items i ON i.category_id = c.id
GROUP BY c.id, c.name, c.is_active
ORDER BY c.sort_order, lower(c.name);

SELECT count(*) AS total_items,
       count(*) FILTER (WHERE is_available) AS available_items,
       count(*) FILTER (WHERE NOT is_available) AS unavailable_items,
       count(*) FILTER (WHERE deleted_at IS NOT NULL) AS deleted_items,
       count(*) FILTER (WHERE image_url IS NOT NULL AND btrim(image_url) <> '') AS items_with_image_url,
       count(*) FILTER (WHERE category_id IS NULL) AS items_without_category
FROM public.cafe_items;

SELECT count(*) AS invalid_category_references
FROM public.cafe_items i
LEFT JOIN public.cafe_categories c ON c.id = i.category_id
WHERE i.category_id IS NOT NULL AND c.id IS NULL;

ROLLBACK;
```

The queries must be extended with the exact approved branch-identity query/metadata check from `backend/scripts/cafe-schema-preflight.cjs`; do not treat `current_database()` alone as sufficient proof of the target.

## Image handling

- The backend validator accepts an optional HTTPS URL in `imageUrl`; it rejects credential-bearing URLs and invalid URLs. The database field used by SQL is `cafe_items.image_url`.
- The Admin form stores the entered URL through the API. No file upload/storage endpoint was found. To show photos, an Admin must provide HTTPS URLs hosted by an approved image service. Do not put local file paths into `imageUrl`.
- `ItemImage.jsx` falls back to an emoji when no URL exists or an image fails to load. Missing images therefore do not explain an empty menu; an empty menu means no eligible returned items or no items visible after client filtering.

## Why the menu and login can fail

- At inspection time, the backend was not listening on ports 5000 or 5001. A browser request proxied to port 5001 therefore cannot reach the API. The login screenshot explicitly showed an API reachability error.
- The menu screenshot displays the empty result state rather than the request error state. That can happen if a successful menu response contains no eligible items. Without a safe API/database check, this report cannot distinguish an empty/non-active catalogue from a response observed at another time.
- Do not add mock menu records or fake API success. Once the backend uses an approved non-production database, use the read-only preflight and then inspect the actual API response. If approved data exists but the API response is wrong, fix the repository/mapper; if there are no approved menu records, an authorized Admin can add categories and items through the existing Admin UI/API.
- The browser’s `/login?next=/cafe-order/orders` destination is customer authentication. A Customer login cannot grant Staff/Admin access. Staff must use `/staff/login`; Admin must use `/admin/login`. Shared auth team owns account identity/session infrastructure; Café owns Café endpoint usage and business authorization integration.

## Backend startup and ownership

`backend/src/server.js` requires database configuration and local TLS for secure local development. `npm run dev` invokes `node src/server.js --local-development`. Before listening, startup calls Booking runtime preparation for group booking and paid booking cancellation. After listening, it may schedule Booking hold cleanup/completion and group-booking dispatch jobs. Those operations belong to Booking/Payment and may write data; do not start against production or disable them casually to make Café work. The Café router itself is mounted by the shared app and cannot make the backend independent of global startup prerequisites.

## Safe next steps

1. Do not paste account passwords or `.env` values into chat. Confirm that the intended test account is a Customer, Staff or Admin account through its owner; use the matching login route.
2. Have the database owner provide an approved non-production database identity, rotated local credential, Neon branch identifier and endpoint identity. Configure locally without sharing the value. Required dedicated preflight names are `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID`; compare against the expected primary settings `DATABASE_URL` and `DATABASE_NEON_BRANCH_ID` without printing their values.
3. Verify strict TLS hostname/certificate identity and the exact non-production branch before any query. Run the repository preflight in read-only mode and review its sanitized report.
4. Compare actual tables, columns, defaults, keys, constraints, indexes, historical records and privileges with both Café migration proposals and repository SQL. Do not run DDL until the exact migration and target receive separate explicit approval.
5. After an approved migration and safe backend startup, test `GET /api/cafe/menu`, then verify its `categories` and `items` fields and `imageUrl` values. Test customer, Staff and Admin sign-in only on their own routes and with a confirmed matching account role.
6. If categories/items are absent, obtain the menu content and HTTPS image URLs from the Café owner, then enter them through Admin Café management. There is no seed or upload API in this implementation.
7. After database/API and image content are verified, compare the current storefront styling with the approved Café design reference and make any requested visual changes as a separate UI task.

**First action:** ask the database owner for an approved non-production target and rotated credential plus branch/endpoint identity, then configure the dedicated test settings locally without sharing values. Until that exists, the safe next step is not a login retry; it is establishing the approved non-production backend target.
