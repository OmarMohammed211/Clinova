# Clinova Workflow — Credentials Setup

The workflow uses exactly **two** n8n credential types. Supabase operations deliberately use *no* n8n credential: their `Authorization`/`apikey` headers are built at runtime from the `Auth Session (X)` code nodes.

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
