const { createHash, randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { readCredential, createDirectSocialIdentityVerifier } = require('./directSocialIdentityVerifier');
const { createDirectSocialReplayRepository } = require('../repositories/directSocialReplayRepository');

const digest = value => createHash('sha256').update(value).digest('hex');
const deny = () => { throw Object.assign(new Error('Verify your linked Google account again.'), { statusCode: 403 }); };
const eligible = `u.id=$1 AND u.user_type='CUSTOMER' AND u.account_status='ACTIVE'
  AND u.deleted_at IS NULL AND u.customer_password_confirmed=false
  AND u.customer_session_version IS NOT DISTINCT FROM $2::uuid
  AND EXISTS (SELECT 1 FROM public.customer_profiles p WHERE p.user_id=u.id)
  AND NOT EXISTS (SELECT 1 FROM public.revoked_auth_sessions WHERE token_hash=$3 AND expires_at>clock_timestamp())
  AND lower(btrim(u.email))=lower($4)`;
const mapping = `g.user_id=$1 AND g.provider='GOOGLE' AND g.direct_issuer='https://accounts.google.com'
  AND g.provider_user_id=$5 AND NOT EXISTS (
    SELECT 1 FROM public.user_auth_providers other WHERE other.provider='GOOGLE'
    AND other.provider_user_id=$5 AND other.id<>g.id)`;

// Single-process test runtime. Only digests of proofs, grants and session tokens are retained.
// Restarting the process invalidates outstanding challenges and grants.
function createPasswordEstablishment(pool, clientId, { googleKeySet, now = Date.now } = {}) {
  const verifier = createDirectSocialIdentityVerifier({ env: { GOOGLE_CLIENT_ID: clientId }, googleKeySet, now });
  const replay = createDirectSocialReplayRepository(pool);
  const pending = new Map();
  function remember(kind, key, session, expiry, extra = {}) {
    for (const [k, v] of pending) if (v.expiry <= now()) pending.delete(k);
    if (pending.size >= 1024) deny();
    pending.set(kind + digest(key), { ...session, expiry, ...extra });
  }
  function take(kind, key, session) {
    if (typeof key !== 'string' || !/^[\w-]{43}$/.test(key)) deny();
    const index = kind + digest(key);
    const entry = pending.get(index);
    if (!entry || entry.id !== session.id || entry.tokenHash !== session.tokenHash ||
        entry.version !== session.version || entry.expiry <= now()) deny();
    pending.delete(index); // Consume before any await, including bcrypt.
    return entry;
  }
  return {
    async nonce(session) {
      const challenge = await replay.issueGoogleNonce();
      remember('nonce', challenge.nonceProof, session, now() + 300000);
      return challenge;
    },
    async verify(session, body) {
      const credential = readCredential(body, 'idToken');
      const attempt = { provider: 'GOOGLE', nonceProof: body.nonceProof, credentialHash: digest(credential) };
      take('nonce', body.nonceProof, session);
      if (!await replay.canVerify(attempt)) deny();
      const identity = await verifier.verifyGoogle(credential);
      if (!await replay.consume({ ...attempt, nonce: identity.nonce, expiresAt: identity.expiresAt })) deny();
      if (!identity.verified || identity.issuer !== 'https://accounts.google.com' ||
          !['google-verified', 'google-authoritative'].includes(identity.emailEvidence)) deny();
      const params = [session.id, session.version, session.tokenHash, identity.email, identity.subject];
      const { rows } = await pool.query(`SELECT g.id FROM public.users u
        JOIN public.user_auth_providers g ON g.user_id=u.id WHERE ${eligible} AND ${mapping}`, params);
      if (rows.length !== 1) deny();
      const authorization = randomBytes(32).toString('base64url');
      const expiry = Math.min(now() + 120000, identity.expiresAt, session.expires);
      if (!Number.isFinite(expiry) || expiry <= now()) deny();
      remember('grant', authorization, session, expiry, { params, mappingId: rows[0].id });
      return { authorization, expiresIn: expiry - now() };
    },
    async complete(session, { authorization, newPassword, confirmation }) {
      if (typeof newPassword !== 'string' || newPassword !== confirmation ||
          newPassword.length < 8 || Buffer.byteLength(newPassword) > 72) {
        throw Object.assign(new Error('Check the password and confirmation.'), { statusCode: 400 });
      }
      const grant = take('grant', authorization, session);
      const hash = await bcrypt.hash(newPassword, 10);
      if (grant.expiry <= now()) deny();
      const result = await pool.query(`WITH linked AS (
          SELECT g.id FROM public.user_auth_providers g WHERE ${mapping} AND g.id=$6 FOR UPDATE
        )
        UPDATE public.users u SET password_hash=$7, customer_password_confirmed=true,
          customer_session_version=gen_random_uuid(), updated_at=now()
        WHERE ${eligible} AND EXISTS (SELECT 1 FROM linked)
          AND clock_timestamp() < $8::timestamptz`,
        [...grant.params, grant.mappingId, hash, new Date(grant.expiry)]);
      if (result.rowCount !== 1) deny();
      return { established: true };
    },
  };
}

module.exports = { createPasswordEstablishment };
