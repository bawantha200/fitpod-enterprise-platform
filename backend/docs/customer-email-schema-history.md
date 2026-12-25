# Customer email schema and retired Facebook sign-in

The existing authentication migrations are historical records. The provider namespace still permits historical Facebook mappings in `user_auth_providers` and the replay table. The application no longer uses these mappings to authenticate or link a customer. Keep existing records and applied migration SQL intact.

Migration `20261221_customer_passwordless_email.sql` was applied on the isolated Neon test branch. It keeps the canonical email index, preserves existing emails and password hashes, and requires non-customer identities to have a canonical email and password hash. Historical verification status remains unknown. Before restoring either `NOT NULL` constraint, verify that no rows would violate it. Preserve any pending contact email and verification state before removing those columns.

Customers without a canonical email cannot create a solo booking payment hold, start PayHere checkout, or top up a wallet. Pending contact email is never sent to PayHere.

Before any deployment, establish whether customers who used Facebook have a usable password or verified Google mapping. For customers without either, approve a recovery process that independently verifies ownership and enrolls another sign-in method on the same FitPod account. An email match or a pending email address cannot establish ownership. Keep each customer's profile, wallet, bookings, and payments attached to the original account.
