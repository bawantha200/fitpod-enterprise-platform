// Shared with password registration. The caller owns the transaction.
async function provisionCustomer(client, { name, email, passwordHash, phone, emailVerificationStatus }) {
  const { rows: [user] } = emailVerificationStatus === "verified" ? await client.query(
    `INSERT INTO public.users (name, email, password_hash, user_type, account_status, email_verification_status)
     VALUES ($1, $2, NULL, 'CUSTOMER', 'ACTIVE', 'verified')
     RETURNING id, name, email, user_type, account_status, deleted_at, email_verification_status`,
    [name, email]
  ) : await client.query(
    `INSERT INTO public.users (name, email, password_hash, user_type, account_status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, name, email, user_type, account_status, deleted_at`,
    [name, email, passwordHash, "CUSTOMER", "ACTIVE"]
  );
  const { rows: [profile] } = await client.query(
    `INSERT INTO public.customer_profiles (user_id, phone)
     VALUES ($1, $2)
     RETURNING id, phone, height, weight`,
    [user.id, phone || null]
  );
  await client.query(
    `INSERT INTO public.wallets (customer_id, balance)
     VALUES ($1, 0)
     ON CONFLICT (customer_id) DO NOTHING`,
    [profile.id]
  );
  return { user, profile };
}

module.exports = { provisionCustomer };
