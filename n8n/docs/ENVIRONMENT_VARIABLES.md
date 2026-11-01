# Clinova Workflow — Environment Variables Reference

Every variable below is read **server-side** by Supabase servers or the n8n runtime process (via `$env` / `process.env` in Code nodes, or n8n node expressions `$env.VAR`). None of them are read from Telegram messages, and none must ever be stored in items, credentials readable by non-admins, or sent to OpenAI/OpenFDA/DailyMed except where explicitly documented.

## Access control (required)

| Variable | Used by | Notes |
|---|---|---|
| `PHARMACIST_TELEGRAM_IDS` | s01, s03 | Comma-separated **numeric** Telegram user IDs of every pharmacist. Members may use clinical queries, knowledge updates and review callbacks. Missing/empty value ⇒ nobody is authorized (fail closed). |
| `CLINOVA_QUERY_TELEGRAM_IDS` | s01 | Comma-separated numeric Telegram IDs allowed to ask clinical questions **without** pharmacist rights (no buttons, no knowledge updates). Unknown chat IDs are refused entirely. |

## Supabase session (required)

| Variable | Used by | Notes |
|---|---|---|
| `SUPABASE_URL` | s08 (all Auth Session nodes) | `https://<project>.supabase.co`. Trailing slashes stripped. Alternative name `CLINOVA_SUPABASE_URL` is accepted. |
| `SUPABASE_PUBLISHABLE_KEY` | s08 | The project's **anon (publishable)** key. It is used both for the Supabase auth password grant AND as the PostgREST `apikey` header alongside the pharmacist JWT. This is not the service role key (service access was deliberately revoked in the migration). |
| `SUPABASE_PHARMACIST_EMAIL` | s08 | E-mail address of the dedicated Supabase auth user created for this bot. |
| `SUPABASE_PHARMACIST_PASSWORD` | s08 | Password of that user. Keep this in server env config (Docker `environment:` / n8n `.env`), never in chat or in a webhook payload. After login the JWT is cached in workflow static data and refreshed via `grant_type=refresh_token` when it approaches expiry; failed refreshes fall back to a new password grant and failures are **fail-closed** (`auth_failed: true`). |

## AI models (optional overrides, defaults shown)

| Variable | Used by | Default |
|---|---|---|
| `CLINOVA_ROUTER_MODEL` | s09 `Build Router AI Request` | `gpt-4.1-mini` |
| `CLINOVA_STRUCTURING_MODEL` | s14 `Build Structuring AI Request` | `gpt-4.1-mini` |
| `CLINOVA_DECISION_MODEL` | s19 `Build Decision AI Request` | `gpt-4.1-mini` |
| `CLINOVA_CURATOR_MODEL` | s33 `Build Curator AI Request` | `gpt-4.1-mini` |
| `CLINOVA_TRANSCRIBE_MODEL` | `Transcribe Voice Audio` HTTP node (form field `model`) | `whisper-1` |

All model overrides fall back gracefully when unset. OpenAI requests themselves authenticate through the **n8n OpenAI credential** (see CREDENTIALS_SETUP.md) — not through these variables.

## External data (optional)

| Variable | Used by | Notes |
|---|---|---|
| `OPENFDA_API_KEY` | s07 `RxNorm Normalizer` | Optional OpenFDA API key; s07 appends it as the `api_key` parameter to the generated OpenFDA label-search URLs. Without it OpenFDA still works at their public rate limits. |

## Not required by this workflow

- No `SUPABASE_SERVICE_ROLE_KEY` anywhere: the clinical database migration **revoked all privileges from `service_role`** on purpose; every DB operation runs as the pharmacist user obtained by the password grant.
- No Telegram token env var: the bot token lives in the n8n `telegramApi` credential instead.

## Where to set them

Recommended: n8n server environment (Docker Compose `environment:` block or the n8n `.env` file), so they exist for every workflow execution and are never part of any node configuration. n8n Code-node `$env` access must be allowed (default `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`).
