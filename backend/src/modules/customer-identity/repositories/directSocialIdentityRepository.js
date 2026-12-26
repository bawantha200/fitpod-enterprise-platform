const { provisionCustomer } = require("../services/customerProvisioning");
const { SocialAuthError } = require("../services/directSocialIdentityVerifier");
const bcrypt = require("bcryptjs");

const mappingConflict = () => new SocialAuthError(409, "PROVIDER_IDENTITY_CONFLICT",
  "This provider identity could not be resolved. Contact support.");
const provenanceUnknown = () => new SocialAuthError(409, "PROVIDER_PROVENANCE_UNVERIFIED",
  "The existing provider mapping must be verified. Contact support.");
const provisioningUnavailable = () => new SocialAuthError(503, "CUSTOMER_PROVISIONING_UNAVAILABLE",
  "New social accounts cannot be created yet.");

// No default pool or provenance assumptions. Both come from an approved composition.
function createDirectSocialIdentityRepository({
  pool,
  existingOnly = false,
  isDirectMapping,
  canonicalUniquenessVerified = false,
  recordDirectMapping,
}) {
  return {
    async withIdentityTransaction(identity, email, work) {
      const client = await pool.connect();
      let active = false;
      let discard;
      try {
        await client.query("BEGIN");
        active = true;
        const keys = [`provider:${identity.provider}:${identity.subject}`];
        if (email) keys.push(`email:${email}`);
        for (const key of keys.sort()) {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
        }
        const assertProvisioningReady = async () => {
          if (existingOnly) throw provisioningUnavailable();
          const ready = typeof canonicalUniquenessVerified === "function"
            ? await canonicalUniquenessVerified(client) : canonicalUniquenessVerified;
          if (ready !== true || typeof recordDirectMapping !== "function" ||
              typeof isDirectMapping !== "function") {
            throw provisioningUnavailable();
          }
        };
        async function bind(userId) {
          if (typeof recordDirectMapping !== "function" || typeof isDirectMapping !== "function") throw provenanceUnknown();
          const { rows: [mapping] } = await client.query(
            `INSERT INTO public.user_auth_providers (user_id, provider, provider_user_id)
             VALUES ($1, $2, $3) RETURNING id, user_id`, [userId, identity.provider, identity.subject]);
          if (!mapping?.id || mapping.user_id !== userId) throw mappingConflict();
          if (await recordDirectMapping(client, mapping, identity) !== true ||
              await isDirectMapping(client, mapping, identity) !== true) throw provenanceUnknown();
        }
        const result = await work({
          async findDirectCustomer() {
            const { rows } = await client.query(
              `SELECT id, user_id FROM public.user_auth_providers
               WHERE provider = $1 AND provider_user_id = $2 FOR UPDATE`,
              [identity.provider, identity.subject]
            );
            if (!rows.length) return null;
            if (rows.length !== 1) throw mappingConflict();
            const [mapping] = rows;
            if (await isDirectMapping?.(client, mapping, identity) !== true) throw provenanceUnknown();
            const { rows: users } = await client.query(
              `SELECT id, name, email, user_type, account_status, deleted_at,
                 to_jsonb(u)->>'customer_session_version' AS session_version,
                 to_jsonb(u)->>'pending_contact_email' AS pending_contact_email,
                 to_jsonb(u)->>'email_verification_status' AS email_verification_status
               FROM public.users u WHERE id = $1 FOR UPDATE`,
              [mapping.user_id]
            );
            if (users.length !== 1) throw mappingConflict();
            const { rows: profiles } = await client.query(
              `SELECT id, phone, height, weight FROM public.customer_profiles
               WHERE user_id = $1 LIMIT 2 FOR UPDATE`,
              [mapping.user_id]
            );
            if (profiles.length > 1) throw mappingConflict();
            return { user: users[0], profile: profiles[0] || null };
          },
          async linkDirectCustomer({ userId, password }, mapped) {
            if (mapped && mapped.user.id !== userId) throw mappingConflict();
            const { rows: [row] } = await client.query(`SELECT id, name, email, user_type,
              account_status, deleted_at, password_hash,
              to_jsonb(u)->>'customer_password_confirmed' AS password_confirmed FROM public.users u
              WHERE id = $1 AND user_type = 'CUSTOMER' AND account_status = 'ACTIVE' AND deleted_at IS NULL FOR UPDATE`, [userId]);
            if (!row || typeof row.password_hash !== "string" || !await bcrypt.compare(password, row.password_hash)) {
              throw new SocialAuthError(403, "ACCOUNT_REAUTHENTICATION_REQUIRED", "Verify your existing FitPod password to link an account.");
            }
            const { rows: profiles } = await client.query(`SELECT id, phone, height, weight
              FROM public.customer_profiles WHERE user_id = $1 LIMIT 2 FOR UPDATE`, [userId]);
            if (profiles.length !== 1) throw mappingConflict();
            if (!mapped) await bind(userId);
            if (row.password_confirmed === 'false') {
              await client.query("UPDATE public.users SET customer_password_confirmed=true WHERE id=$1", [userId]);
            }
            const { password_hash: _passwordHash, password_confirmed: _confirmed, ...user } = row;
            return { user, profile: profiles[0] };
          },
          async findCanonicalEmailOwners() {
            const { rows } = await client.query(
              "SELECT id FROM public.users WHERE lower(btrim(email)) = $1 LIMIT 2",
              [email]
            );
            return rows;
          },
          assertProvisioningReady,
          async provisionDirectCustomer(details) {
            await assertProvisioningReady();
            const result = await provisionCustomer(client, details);
            await bind(result.user.id);
            return result;
          },
        });
        // Only after mapping provenance, eligibility and (for linking) reauthentication.
        if (identity.verified === true && identity.provider === "GOOGLE" &&
            identity.issuer === "https://accounts.google.com" &&
            identity.emailEvidence === "google-authoritative" && identity.email &&
            result?.user?.id && result.user.email?.trim().toLowerCase() === identity.email.trim().toLowerCase() &&
            result.user.email_verification_status !== "verified") {
          const verified = await client.query(
            `UPDATE public.users SET email_verification_status = 'verified'
             WHERE id = $1 AND lower(btrim(email)) = lower(btrim($2))
               AND user_type = 'CUSTOMER' AND account_status = 'ACTIVE' AND deleted_at IS NULL
               AND email_verification_status IS DISTINCT FROM 'verified'`,
            [result.user.id, identity.email]);
          if (verified.rowCount) result.user.email_verification_status = "verified";
        }
        await client.query("COMMIT");
        active = false;
        return result;
      } catch (error) {
        if (active) {
          try {
            await client.query("ROLLBACK");
          } catch (rollbackError) {
            discard = rollbackError;
          }
        }
        if (["23505", "40001", "40P01"].includes(error?.code)) {
          throw mappingConflict();
        }
        throw error;
      } finally {
        client.release(discard);
      }
    },
  };
}

module.exports = { createDirectSocialIdentityRepository };
