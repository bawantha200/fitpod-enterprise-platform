# Chatbot inference configuration

These backend-only flags control provider invocation independently of the chatbot's persisted availability setting, retrieval rules, and knowledge authorization. Each flag is enabled only by the exact lowercase value `true`. Missing, empty, whitespace-padded, or any other value is disabled. Invalid chatbot flag values do not prevent unrelated backend modules from starting.

| Variable | Default | Runtime behavior |
| --- | --- | --- |
| `CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE` | `false` | May enable customer inference in development or production when explicitly set to `true`. |
| `CHATBOT_ALLOW_ADMIN_KNOWLEDGE_INFERENCE` | `false` | May enable Admin live tests against authorized published knowledge in development only. Always forced off in production and unsupported environments. |
| `CHATBOT_ALLOW_ADMIN_SYNTHETIC_INFERENCE` | `false` | May enable the isolated synthetic Admin test in development only. Always forced off in production and unsupported environments. |

## Local development

Set these process or local `backend/.env` values only in an approved development environment:

```dotenv
CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE=true
CHATBOT_ALLOW_ADMIN_KNOWLEDGE_INFERENCE=true
CHATBOT_ALLOW_ADMIN_SYNTHETIC_INFERENCE=false
```

The Admin knowledge and synthetic paths remain separate. Keep synthetic inference off when testing published knowledge. Do not put these flags in frontend configuration or expose provider credentials to clients.

## Initial production configuration

Start with all three values set to `false`. Future production customer inference requires explicit deployment approval and protected runtime configuration; set only `CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE=true` after provider eligibility, privacy, database, and release checks are complete. Both Admin inference flags are forced off in production regardless of their configured values. The persisted chatbot enabled setting is an additional independent gate.

For rollback, set the customer flag to `false` in protected runtime configuration and restart or roll the backend process. The persisted availability setting can also be disabled as a separate customer-facing shutdown control. No database rollback is needed to disable inference.

## Deployment limitations

Rate limits, provider concurrency, and temporary age-confirmation sessions are process-local. The current safe deployment shape is one active backend instance. With multiple instances, each process has separate limits and session state, so effective quotas multiply and age-confirmed requests may land on a process that does not hold the session. Do not scale horizontally without an approved shared-state design.

The guest limiter uses the socket peer address and does not trust arbitrary forwarded IP headers. Behind a reverse proxy, verify the proxy topology and that guest throttling is useful for the actual peer address before broad traffic. Configure the Web same-origin `/api` reverse proxy and the Mobile release `EXPO_PUBLIC_API_URL` independently.
