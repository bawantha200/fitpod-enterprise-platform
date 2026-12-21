const { createHash, randomBytes } = require("node:crypto");

const hash = value => createHash("sha256").update(value).digest("hex");
const validProof = value => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

function createDirectSocialReplayRepository(pool) {
  return {
    async issueGoogleNonce() {
      const nonce = randomBytes(32).toString("base64url");
      const nonceProof = randomBytes(32).toString("base64url");
      await pool.query(`
        WITH expired AS (
          DELETE FROM public.direct_social_google_challenges WHERE proof_hash IN (
            SELECT proof_hash FROM public.direct_social_google_challenges
            WHERE expires_at <= clock_timestamp() ORDER BY expires_at LIMIT 256 FOR UPDATE SKIP LOCKED
          )
        )
        INSERT INTO public.direct_social_google_challenges (proof_hash, nonce_hash, expires_at)
        VALUES ($1, $2, clock_timestamp() + interval '5 minutes')`, [hash(nonceProof), hash(nonce)]);
      return { nonce, nonceProof };
    },
    async canVerify({ provider, nonceProof, credentialHash }) {
      if (provider === "GOOGLE" && !validProof(nonceProof)) return false;
      const { rows: [result] } = await pool.query(`SELECT
        NOT EXISTS (SELECT 1 FROM public.direct_social_consumed_credentials
          WHERE provider = $1 AND credential_hash = $2)
        AND ($1 <> 'GOOGLE' OR EXISTS (SELECT 1 FROM public.direct_social_google_challenges
          WHERE proof_hash = $3 AND expires_at > clock_timestamp())) AS allowed`,
      [provider, credentialHash, provider === "GOOGLE" ? hash(nonceProof) : null]);
      return result?.allowed === true;
    },
    async consume({ provider, nonceProof, nonce, credentialHash, expiresAt }) {
      if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() ||
          (provider === "GOOGLE" && (!validProof(nonceProof) || !validProof(nonce)))) return false;
      const { rowCount } = await pool.query(`
        WITH challenge AS (
          DELETE FROM public.direct_social_google_challenges
          WHERE $1 = 'GOOGLE' AND proof_hash = $4 AND nonce_hash = $5 AND expires_at > clock_timestamp()
          RETURNING proof_hash
        ), expired AS (
          DELETE FROM public.direct_social_consumed_credentials WHERE (provider, credential_hash) IN (
            SELECT provider, credential_hash FROM public.direct_social_consumed_credentials
            WHERE expires_at <= clock_timestamp() ORDER BY expires_at LIMIT 256 FOR UPDATE SKIP LOCKED
          )
        )
        INSERT INTO public.direct_social_consumed_credentials (provider, credential_hash, expires_at)
        SELECT $1, $2, $3::timestamptz
        WHERE $3::timestamptz > clock_timestamp() AND ($1 <> 'GOOGLE' OR EXISTS (SELECT 1 FROM challenge))
        ON CONFLICT (provider, credential_hash) DO NOTHING`,
      [provider, credentialHash, new Date(expiresAt), provider === "GOOGLE" ? hash(nonceProof) : null,
        provider === "GOOGLE" ? hash(nonce) : null]);
      return rowCount === 1;
    },
  };
}

module.exports = { createDirectSocialReplayRepository };
