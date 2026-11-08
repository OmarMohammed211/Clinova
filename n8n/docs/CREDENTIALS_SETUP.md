# Clinova Workflow — Credentials Setup

## Current seven-node Stage 1 workflow

1. **Telegram API (`telegramApi`)**: select the bot credential on `Telegram Trigger` and `Send Phase 1 Safety Hold` — two nodes. Cloud exports built from a downloaded workflow preserve its Telegram credential reference; the token remains in n8n.
2. **Safety API Header Auth (`httpHeaderAuth`, Cloud export)**: in `Call Phase 1 Safety API`, use **Authentication → Generic Credential Type → Header Auth** and create/select a credential:
   - Name: `Authorization`
   - Value: `Bearer <the same token configured as CLINOVA_SAFETY_API_TOKEN on the backend>`

3. **Actor assertion Crypto (`crypto`, both exports)**: create/select `Clinova Actor Assertion` on **Sign Actor Assertion only**, with a separately generated key in the credential's **Hmac Secret** (`hmacSecret`) field. Crypto node v2 performs HMAC-SHA256/hex using that credential. The backend's protected `CLINOVA_ACTOR_ASSERTION_SECRET` must contain the same printable UTF-8 characters; do not decode it on only one side. It must differ from the API token and database password. The decoder and HTTP node must not receive this credential/key.

Enter secret values only in protected credential forms/backend injection, never chat, shell arguments, screenshots, workflow parameters or Variables. Remove any manual Authorization header or `$vars.CLINOVA_SAFETY_API_TOKEN` expression, **but preserve all five generated assertion headers**. A generated key/token works only when the backend is coordinated with it.

**Header Auth does not add `Bearer ` automatically.** Its Value must include `Bearer`, one space, and the token. Supplying only the token returns 401 even when it is correct. Retrieve values through the password manager/protected secret store, not a plaintext value file.

The self-hosted canonical export retains its protected-process Bearer mechanism, but its HMAC key still belongs in a Crypto credential. The seven-node graph has no OpenAI, pharmacist, Supabase or direct-Postgres credential requirement. The database password belongs to the backend only.

Complete the [live capability/export/retention preflight](../../docs/phase1.5-stage1-runbook.md#5-live-cloud-capability-and-credential-preflight). Normal exports contain only credential `{ id, name }` references; never export decrypted credentials. An exact actor placeholder is unconfigured, not usable signing. Restrict workflow editors and credential users: an editor able to invoke the signer can forge workflow assertions even without reading the key. Keep no saved/pinned signed items. Follow [coordinated rotation](../../docs/phase1.5-stage1-runbook.md#7-outage-recovery-and-coordinated-rotation), with pause/drain, one active key, restart/replay precautions and separate publication approval; see [Cloud setup](CLOUD_SETUP.md).

## Historical full-assistant credentials

**Archive only — do not execute the following setup for Stage 1.** These sections describe the disconnected full-assistant workflow, which used two n8n credential types and assembled Supabase headers through `Auth Session (X)` Code nodes. Its pharmacist JWT/static-data flow is not the Stage 1 identity or retention model; historical security assertions below are not current deployment guarantees.

## 1. Telegram bot credential (`telegramApi`)

Placeholder in the imported workflow: node credential id `REPLACE_ME_TELEGRAM_CREDENTIAL`, name "Clinova Telegram Bot (select your credential)" — attached to **24** nodes (the `Telegram Trigger` + all 23 `n8n-nodes-base.telegram` nodes).

1. In n8n: **Credentials → New → Telegram API**.
2. Paste the bot token (created in @BotFather as `1234567890:AA...`).
3. **Rotate the current token first.** A token that ever passed through chat logs, code blocks, or generated documents must be considered compromised: open @BotFather → `/revoke` (or `/token`) on the bot to issue a fresh token, then create the credential with the *new* value.
4. Open the workflow and reselect your new credential on all 24 flagged nodes (n8n keeps the placeholder id until you pick a credential per node; using the credential name shown makes this a two-click operation per node batch).

## 2. OpenAI credential (`openAiApi`)

Placeholder: node credential id `REPLACE_ME_OPENAI_CREDENTIAL`, name "Clinova OpenAI account (select your credential)" — attached to **5** HTTP Request nodes (`AI Router & Extractor`, `AI Structuring Agent`, `Clinical Decision Agent`, `AI Knowledge Curator`, `Transcribe Voice Audio`).

1. Create an OpenAI **project API key** (`sk-...`) with the `write:databases`/models scope you need.
2. n8n: **Credentials → New → OpenAI**; paste the key.
3. The five nodes use `authentication: predefinedCredentialType` with `openAiApi` — pick the credential once and n8n injects the `Authorization: Bearer ...` header itself. (No Supabase or Telegram headers are sent to OpenAI.)
4. Budget/rate note: every clinical query triggers up to 2 OpenAI calls (router + decision; + 1 structuring on cache-miss), voice messages add a transcription call, and knowledge updates add a curator call.

## 3. What credentials are intentionally absent

| Service | Why no credential |
|---|---|
| Supabase PostgREST | Uses the pharmacist JWT (`Authorization: Bearer <jwt>`) **plus** `apikey: <supabase anon key>` headers assembled in the workflow from `Auth Session (X)` outputs — see DATABASE_CONNECTION.md. Adding an n8n credential here would conflict with the migration's service-role revocation model. |
| RxNav / OpenFDA / DailyMed | Public APIs; no auth. `OPENFDA_API_KEY` (optional) is a URL parameter produced by s07, not a credential. |

## 4. Least-privilege notes

- The Telegram token gives full bot API access; restrict who mirrors the n8n instance.
- The OpenAI key should be a low-limit project key; the bot sends no patient identifiers beyond what the pharmacist typed, but treat chat payloads as potentially clinical data and confirm OpenAI usage policy alignment for the deployment context.
- Nothing in the workflow writes secrets into items; the `supabase_anon_key` on items is the *publishable* key by design, and the pharmacist JWT exists transiently on items between the Auth Session node and the downstream HTTP nodes of the same branch execution.
