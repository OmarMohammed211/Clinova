# Clinova Workflow — Environment Variables Reference

This reference separates the current seven-node Stage 1 workflow from historical disconnected snippets. Configuration is administrator-controlled, never taken from Telegram text. Follow the [Cloud stop gates and publication procedure](CLOUD_SETUP.md).

## Current Phase 1 API configuration

| Setting | Self-hosted canonical export | Cloud export |
|---|---|---|
| `PHARMACIST_TELEGRAM_IDS`, `CLINOVA_QUERY_TELEGRAM_IDS` | `s01` reads `$env`, then `process.env`, then `$vars`; an explicit environment value, including an empty string, wins. | Non-secret lists configured in the decoder by `cloud-export.mjs`. No Variables subscription required. |
| `CLINOVA_SAFETY_API_URL` | n8n process environment, backend base URL. | Set the HTTPS endpoint in `Call Phase 1 Safety API`, or supply `--backend-url` when building. |
| `CLINOVA_SAFETY_API_TOKEN` | Protected environment on n8n and the backend; values must match. | Backend uses protected environment; n8n uses a **Header Auth credential** with `Authorization: Bearer <matching token>`. Never store it in `$vars` or workflow parameters. |
| `CLINOVA_SAFETY_ALLOWED_USER_IDS` | Required backend environment allowlist. | Same backend setting; it must include the configured Cloud Telegram user IDs. |
| `CLINOVA_ACTOR_ASSERTION_SECRET` | **Backend protected configuration only**, paired with an n8n **Crypto credential**, not a Code-node environment setting. | Same protected backend value and `crypto.hmacSecret` credential on `Sign Actor Assertion`. Never `$vars`, a Variable, Code constant or node parameter. |
| `CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS` | Backend only; default 60, range 5–300. | Same; timestamp originates from the decoder clock, not an environment value or Telegram message date. |

The default Cloud URL, `https://clinova-backend.invalid/v1/workflow/events`, is an unconfigured placeholder. A public HTTPS deployment of the safety API is needed to reach it from n8n Cloud; this is separate from the n8n editor URL and the Supabase project URL.

All direct database settings are **backend-only**; use the single [configuration table](../../docs/phase1.5-stage1-runbook.md#2-protected-backend-configuration) rather than duplicating them in n8n. The workflow must never receive `CLINOVA_DB_PASSWORD`, a migration credential or a pharmacist password. `.env.example` is not automatically loaded. Create the API token, assertion key and runtime-role password separately in protected storage.

## Access control (required)

| Variable | Used by | Notes |
|---|---|---|
| `PHARMACIST_TELEGRAM_IDS` | s01; historical s03 | Comma-separated **numeric** Telegram user IDs. Missing/empty lists authorize nobody. The current workflow only exposes Phase 1 case commands and restricted statuses. |
| `CLINOVA_QUERY_TELEGRAM_IDS` | s01 | Additional numeric Telegram user IDs admitted without pharmacist status. The current workflow still applies the private-message gate and backend allowlist. |

## Historical Supabase session (disconnected; not Stage 1 setup)

The following legacy password-grant/static-data instructions are preserved history, **not a fallback** for the signed workflow or direct database foundation. Do not provision these values in the Stage 1 workflow/backend.

| Variable | Used by | Notes |
|---|---|---|
| `SUPABASE_URL` | s08 (all Auth Session nodes) | `https://<project>.supabase.co`. Trailing slashes stripped. Alternative name `CLINOVA_SUPABASE_URL` is accepted. |
| `SUPABASE_PUBLISHABLE_KEY` | s08 | The project's **anon (publishable)** key. It is used both for the Supabase auth password grant AND as the PostgREST `apikey` header alongside the pharmacist JWT. This is not the service role key (service access was deliberately revoked in the migration). |
| `SUPABASE_PHARMACIST_EMAIL` | s08 | E-mail address of the dedicated Supabase auth user created for this bot. |
| `SUPABASE_PHARMACIST_PASSWORD` | s08 | Password of that user. Keep this in server env config (Docker `environment:` / n8n `.env`), never in chat or in a webhook payload. After login the JWT is cached in workflow static data and refreshed via `grant_type=refresh_token` when it approaches expiry; failed refreshes fall back to a new password grant and failures are **fail-closed** (`auth_failed: true`). |

## Historical AI models (not used by the Phase 1 workflow)

| Variable | Used by | Default |
|---|---|---|
| `CLINOVA_ROUTER_MODEL` | s09 `Build Router AI Request` | `gpt-4.1-mini` |
| `CLINOVA_STRUCTURING_MODEL` | s14 `Build Structuring AI Request` | `gpt-4.1-mini` |
| `CLINOVA_DECISION_MODEL` | s19 `Build Decision AI Request` | `gpt-4.1-mini` |
| `CLINOVA_CURATOR_MODEL` | s33 `Build Curator AI Request` | `gpt-4.1-mini` |
| `CLINOVA_TRANSCRIBE_MODEL` | `Transcribe Voice Audio` HTTP node (form field `model`) | `whisper-1` |

All model overrides fall back gracefully when unset. OpenAI requests themselves authenticate through the **n8n OpenAI credential** (see CREDENTIALS_SETUP.md) — not through these variables.

## Historical external data (optional)

| Variable | Used by | Notes |
|---|---|---|
| `OPENFDA_API_KEY` | s07 `RxNorm Normalizer` | Optional OpenFDA API key; s07 appends it as the `api_key` parameter to the generated OpenFDA label-search URLs. Without it OpenFDA still works at their public rate limits. |

## Not required by this workflow

- No Supabase service-role/API/management key in Stage 1: n8n calls only the safety API; its backend uses a separately provisioned direct PostgreSQL runtime login. The legacy clinical password-grant path described above is not the current database path.
- No Telegram token env var: the bot token lives in the n8n `telegramApi` credential instead.

## Where to set them

For the self-hosted canonical export, supply non-secret access lists/backend URL and the existing protected Bearer setting to the process through operator-managed configuration, without committing environment values. Permit only the required `$env` access. The HMAC key still belongs in the Crypto credential, **not** the decoder environment. Environment access depends on the n8n version; do not assume it is enabled.

### n8n Cloud (no server env access)

The generated Cloud export uses administrator-configured non-secret allowlists, an HTTPS backend URL, Header Auth for Bearer and a separate Crypto credential for HMAC. It does not depend on `$env`, `process.env` or `$vars`. Neither authentication secret may be stored in Cloud Variables.

The canonical `s01_route_incoming.js` also supports read-only custom variables for the two **non-secret allowlists** on plans that offer them (Cloud Pro/Enterprise). This fallback is specific to `s01`; historical snippets have not been ported to Cloud. HTTP authentication uses credential storage, not custom variables. See [CREDENTIALS_SETUP.md](CREDENTIALS_SETUP.md).
