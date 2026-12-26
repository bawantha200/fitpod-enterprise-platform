const { createDirectSocialIdentityVerifier } = require("./directSocialIdentityVerifier");
const { createDirectSocialLogin } = require("./directSocialLogin");
const { createDirectSocialIdentityRepository } = require("../repositories/directSocialIdentityRepository");
const { createDirectSocialReplayRepository } = require("../repositories/directSocialReplayRepository");

function createDirectSocialComposition(pool, env = process.env, googleKeySet, { existingOnly = false } = {}) {
  const replayGuard = createDirectSocialReplayRepository(pool);
  const repository = createDirectSocialIdentityRepository({
    pool,
    existingOnly,
    async isDirectMapping(client, mapping, identity) {
      const { rowCount } = await client.query(`SELECT 1 FROM public.user_auth_providers
        WHERE id = $1 AND provider = $2 AND provider_user_id = $3 AND direct_issuer = $4`,
      [mapping.id, identity.provider, identity.subject, identity.issuer]);
      return rowCount === 1;
    },
    async recordDirectMapping(client, mapping, identity) {
      const { rowCount } = await client.query(`UPDATE public.user_auth_providers SET direct_issuer = $2
        WHERE id = $1 AND direct_issuer IS NULL`, [mapping.id, identity.issuer]);
      return rowCount === 1;
    },
    async canonicalUniquenessVerified(client) {
      const { rowCount } = await client.query(`SELECT 1 FROM pg_catalog.pg_index
        WHERE indexrelid = to_regclass('public.users_fitpod_canonical_email_unique')
          AND indrelid = 'public.users'::regclass AND indisunique AND indisvalid AND indpred IS NULL
          AND pg_get_expr(indexprs, indrelid) IN ('lower(btrim((email)::text))', 'lower(btrim(email))')`);
      return rowCount === 1;
    },
  });
  const isEnabled = () => env.DIRECT_SOCIAL_AUTH_ENABLED === "true";
  const webId = env.GOOGLE_WEB_CLIENT_ID;
  const webEnabled = () => isEnabled() && /^[\w-]+\.apps\.googleusercontent\.com$/.test(webId || "");
  const webLogin = createDirectSocialLogin({
    verifier: createDirectSocialIdentityVerifier({ env: { GOOGLE_CLIENT_ID: webId }, googleKeySet }),
    repository, replayGuard,
  });
  return {
    isEnabled,
    issueGoogleNonce: replayGuard.issueGoogleNonce,
    googleWeb: {
      isEnabled: webEnabled,
      issueGoogleNonce: replayGuard.issueGoogleNonce,
      socialLogin: (provider, credentials, link) => webLogin(provider, credentials, link, { passwordless: true }),
    },
    socialLogin: createDirectSocialLogin({
      verifier: createDirectSocialIdentityVerifier({ env, googleKeySet,
        onVerifiedGoogleClaims: env.FITPOD_ANDROID_AUTH_EVIDENCE === "true"
          ? claims => console.info("Google claims verified", claims) : undefined,
      }), repository, replayGuard,
    }),
  };
}

module.exports = { createDirectSocialComposition };
