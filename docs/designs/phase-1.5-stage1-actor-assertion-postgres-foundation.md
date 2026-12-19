# Phase 1.5 / Stage 1: Signed Telegram Actor Assertion and Direct Postgres Foundation

* **Author:** omarmohamed211
* **Status:** Accepted
* **Date:** 2026-11-05

--------------------------------------------------------------------------------

## Overview

Stage 1 adds two foundations to the Phase 1 safety service:

1. A signed Telegram actor assertion at the n8n ingress, verified by the backend before any case operation.
2. A direct Postgres connection foundation with a dedicated least-privilege runtime role, protected configuration, TLS verification for remote databases, a bounded pool, and a transaction-local actor setting.

Stage 1 does not add the case schema, the case repository, or the persistence cutover. The existing in-memory case store remains in place temporarily. That is a deliberate stage boundary, not a new fallback: Stage 1 is not production case storage, and the no-fallback rule for the final design applies when the repository is introduced. Stage 1 must be described as a foundation, never as a completed persistent-storage release.

The work is constrained by the current Cloud deployment. n8n Cloud does not provide server environment access. n8n Variables are configuration values, not secret storage. n8n documents the Node.js `crypto` module as available in the Cloud Code node, but the Code node cannot read n8n credentials. This is documentation evidence, not a test of the user's live instance. The documented secure mechanism selected for this design is Crypto node v2 with a Crypto credential: the HMAC secret stays in n8n's encrypted credential store and the signing node reads it at execution time. Implementation and deployment must stop if the live preflight cannot establish that mechanism.

## The Problem

The safety API currently authenticates every caller with one shared Bearer token. The Telegram actor (`chat_id`, `user_id`) is read from the request body and trusted because the caller is expected to be the n8n workflow. That is not an identity boundary. Any party that obtains the shared token can submit another allowlisted Telegram user's ID and operate on that user's cases. `docs/phase1-integration.md` already records this limitation.

The backend also has no database foundation. Cases, revisions, pending confirmations, resolutions and expiry live in process memory. A restart erases them. `src/api/start.js` loads API authentication, the allowlist and listener host/port; it has no database configuration, no pool, no role check and no transaction boundary. `package.json` has no Postgres driver. The existing `src/db/supabase.js` is a PostgREST adapter that requires an authenticated end-user JWT and rejects service and secret keys; it cannot become the dedicated direct-Postgres path without being replaced.

The ingress change has a specific Cloud constraint. The current Cloud workflow uses a Code node to decode Telegram updates and a Header Auth credential to carry the Bearer token. A Code node cannot read that credential. Putting the HMAC secret in the Code node, a workflow parameter, `$vars` or a Cloud Variable would expose it to anyone who can view or edit the workflow, and would violate the requirement not to embed or hardcode the secret.

There is also a command-integrity problem. A signature over only `user_id`, `chat_id`, `message_id` and a timestamp binds only the workflow-asserted actor and message identity, not which command was sent. A bearer-token holder who observes a valid signed request could keep the signature and replace the message text. The signature must cover the exact message text as well as the actor and message identity.

## Goals

* Every request to `POST /v1/workflow/events` must carry a valid HMAC-SHA256 actor assertion that binds the Telegram `user_id`, `chat_id`, `message_id`, timestamp and exact `message.text`.
* The backend must verify the assertion before any case operation and reject missing, malformed, stale, forged, cross-actor or replayed assertions. Every public response uses a fixed generic envelope only; it never contains the signature, secret, authorization header, reason code or message text. A caller may infer failure categories from the status classes this design itself declares — 401 for authentication-family failures, 400 for caller-input violations such as a non-private actor, and 503 for availability — and learns nothing finer.
* The existing Bearer token must remain transport authentication. The assertion is an additional proof, not a replacement.
* The n8n Cloud workflow must sign with a Crypto node using a Crypto credential. The HMAC secret must not appear in workflow JSON, node parameters, Variables, execution data, logs or documentation.
* The backend must load a direct Postgres configuration that rejects service-role keys, Supabase secret keys, JWT-style credentials and pharmacist credentials as runtime database credentials.
* Remote database connections must use TLS with certificate and hostname verification. Loopback connections may explicitly disable TLS for local Supabase.
* The runtime must use one dedicated least-privilege `LOGIN` role with no `SUPERUSER`, `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, `REPLICATION` or inheritance of privileged roles. The migration role and runtime role must be documented separately.
* The connection pool must be bounded. The transaction helper must set the normalized actor with transaction-local state, roll back on every error path, and release every checked-out connection exactly once.
* Startup and readiness must verify the runtime role attributes and a permission-bearing database read. A database that is missing, unreachable, misconfigured or over-privileged must fail closed.
* Configuration and security tests must cover signature normalization, timestamp freshness, duplicate message replay, body/actor mismatch, credential rejection, TLS policy, pool bounds, role denial, transaction-local actor isolation, rollback and release.
* The Telegram command and response contract and the restricted renderer must remain unchanged. Clinical recommendations must remain disabled, and only synthetic data may be used.

## Non-Goals

* The case schema migration, case tables, row-level security policies, audit tables, confirmation-token storage or the case repository. Those are later stages.
* Durable, restart-safe replay protection. Stage 1 uses a bounded in-memory replay guard. Durable uniqueness belongs to the case repository, where a database constraint can enforce it.
* Production case storage or a claim that the in-memory store has been replaced.
* Changing the Telegram command set, response envelope, status allowlist or restricted renderer.
* Clinical recommendations, dose guidance, AI-generated advice or real patient data.
* Per-Telegram-user Supabase accounts or per-user database roles.
* Reusing `src/db/supabase.js` for case storage.
* Verification against the linked cloud Supabase project. It remains blocked until a management credential is available; local Supabase is the authoritative database target.
* A general-purpose observability platform, alerting stack or log aggregation pipeline.

## Open Questions

* **Actual Cloud Crypto node availability:** Does the live n8n Cloud workflow expose Crypto node version 2 and a Crypto credential with an `Hmac Secret` field? The repository cannot inspect the live instance. This is a mandatory preflight. If the node or credential is absent, Stage 1 stops and reports the blocker; it must not fall back to a Code node, `$vars` or a workflow parameter.
* **Linked cloud database credential:** The linked Supabase project still needs a personal access token or database password before cloud-side role and migration verification can run. Local Supabase remains the authoritative target until then.

The author approved the temporary, process-local replay boundary for Stage 1. The author also selected rejection of new requests when the replay cache is full; live entries must not be evicted to admit new requests. Neither approval establishes restart-safe or multi-process replay protection.

## Critical User Journeys (CUJs)

### CUJ 1: Authorized private message reaches the case service

* **Given:** A Telegram user is on the backend allowlist, the message is a private text message, the n8n Crypto credential and the backend assertion secret match, and the database runtime role is valid.
* **When:** The user sends `/case_new`. The decoder emits the canonical assertion fields, the Crypto node signs them, and the HTTP node sends the body, Bearer token and assertion headers.
* **Then:** The backend verifies the Bearer token, parses the bounded body, verifies the assertion before calling the service, and returns the existing `case_created` envelope. The renderer delivers the existing safety-hold reply. No clinical recommendation is produced.

### CUJ 2: Duplicate, stale, altered or forged assertion is rejected

* **Given:** A valid signed request has already been processed, or an attacker holds the shared Bearer token but not the HMAC secret.
* **When:** The same signed request is sent again within the freshness window; the timestamp is moved outside the window; the message text is changed while keeping the old signature; or the signature is missing or malformed.
* **Then:** The backend rejects the request before `service.handle`. A duplicate is rejected by the replay guard, not by timestamp freshness. A stale request is rejected by the freshness check. An altered command is rejected because the signature covers the exact text. No case operation occurs, and the response contains no reason, signature, secret or authorization header.

### CUJ 3: Database foundation fails closed

* **Given:** The database is unreachable, the runtime role is over-privileged, the password is rejected, or the TLS policy is invalid.
* **When:** The service starts, or `/ready` is called, or a signed case request arrives after the database becomes unavailable.
* **Then:** Startup exits without listening; `/ready` returns 503; a signed case request returns `service_unavailable` before the temporary in-memory case store is called. Database availability permits the Stage 1 prototype to run; it does not mean its case state is persisted.

### CUJ 4: Transaction-local actor isolation and cleanup

* **Given:** The runtime pool is connected as `clinova_runtime` and a repository function calls `withActor('111', fn)`.
* **When:** The callback reads `current_setting('clinova.actor', true)`, then the transaction commits or throws.
* **Then:** The callback sees `111` inside the transaction. After commit or rollback, a reused connection has no actor (`NULL` or an empty string from `current_setting`). The client is released exactly once; a failed commit or rollback destroys the client instead of returning a connection with uncertain state to the pool.

### CUJ 5: Cloud preflight stops on an unsupported runtime

* **Given:** The operator is about to import the rebuilt Cloud workflow.
* **When:** The operator checks the live n8n Cloud workflow for Crypto node version 2 and a Crypto credential with an `Hmac Secret`.
* **Then:** If both exist, the operator creates the credential, selects it on the Crypto node, and runs the synthetic message test. If either is absent, the operator stops and reports the blocker. The design does not fall back to a Code node, `$vars` or a workflow parameter.

## Technical Plan (Architecture)

### System context

```text
Telegram private message
        |
        v
n8n Cloud workflow
  Telegram Trigger
        |
        v
  Decode Incoming Update (Code node)
    - validates private sender and allowlist
    - deduplicates Telegram updates
    - emits user_id, chat_id, message_id, timestamp, canonical string, text
        |
        v
  Private Authorized Message? (IF)
        | true
        v
  Sign Actor Assertion (Crypto node v2)
    - action: HMAC
    - type: SHA256
    - encoding: hex
    - value: $json.actor_canonical
    - credential: Crypto credential (Hmac Secret)
    - output: $json.actor_signature
        |
        v
  Call Phase 1 Safety API (HTTP Request)
    - Authorization: Bearer token (Header Auth credential in Cloud)
    - X-Clinova-Actor-* assertion headers
    - JSON body: actor + message
        |
        v
Phase 1 safety API
  Bearer token check
        |
  bounded JSON body parse
        |
  actor assertion verification
    - normalization
    - private-chat identity
    - timestamp freshness
    - body/header match
    - constant-time HMAC comparison
    - replay guard
        |
  workflow service
     - allowlist
     - database readiness check
     - existing in-memory case state (temporary in Stage 1)
        |
  restricted status renderer
        |
  Telegram safety-hold reply
```

The database foundation is a separate path used by the composition root and by future repository code:

```text
src/api/start.js
   -> src/api/runtime.js
        -> src/security/actor-assertion.js
        -> src/db/config.js
        -> src/db/postgres.js
             -> pg Pool (bounded)
             -> assertRuntimeRole()
             -> checkReadiness()
             -> withActor(actor, fn)
                  -> BEGIN
                  -> set_config('clinova.actor', $1, true)
                  -> transaction-local timeouts
                  -> fn(client)
                  -> COMMIT or ROLLBACK
                  -> release exactly once
```

### Ingress assertion

#### Canonical payload

The signed payload is a UTF-8 string with six fields separated by a single LF (`\n`, U+000A):

```text
clinova-actor-v1
<user_id>
<chat_id>
<message_id>
<timestamp>
<message.text>
```

Rules:

* `user_id`, `chat_id` and `message_id` are decimal strings with no leading `+`, no whitespace and no thousands separators. `user_id` and `chat_id` match `^[1-9][0-9]{0,19}$`; `message_id` matches `^[1-9][0-9]{0,29}$`.
* `chat_id` must equal `user_id`. The chat is private.
* `timestamp` is Unix time in whole seconds as a decimal string. It matches `^[1-9][0-9]{0,11}$`; leading zeros are not accepted. Its source is the decoder signing clock, computed as `Math.floor(Date.now() / 1000)`, not Telegram message time; freshness is measured from signing, so delayed Telegram delivery must still arrive within the allowed skew window.
* `message.text` is the exact string sent in the HTTP body. It is the last field, so it may contain newlines and any Unicode accepted by Telegram. There is no trailing delimiter after the text.
* No trimming, case folding, Unicode normalization, JSON re-serialization or number coercion occurs before signing or verification. The service may trim the text for command parsing only after the assertion has been verified.
* The HMAC is HMAC-SHA256 with the shared secret encoded as UTF-8. The signature is lowercase hexadecimal, exactly 64 characters.
* The version string is part of the signed input. A future version change requires a new prefix and a coordinated backend change.

Telegram's numeric IDs are converted to decimal strings only at the decoder boundary, and only after `Number.isSafeInteger` and positive-range checks. Already-string IDs must match the grammar exactly. Unsafe numbers are rejected, not rounded. From that boundary onward, signing and verification use strings only. Reject unpaired UTF-16 surrogates rather than allowing UTF-8 encoding to replace distinct invalid strings with the same bytes. The body reader must also reject invalid UTF-8. Valid Unicode, line endings and whitespace in message text are preserved; the 1,000-character bound means JavaScript string length, matching the existing service.

The decoder builds the canonical string from the same values it puts in the item. The backend rebuilds it from the verified headers and the parsed body. A parity test compares the decoder output with the backend canonical function for the same synthetic update.

#### HTTP contract

The HTTP node sends these headers in addition to the existing `Authorization: Bearer <token>`:

| Header | Value | Rule |
|---|---|---|
| `X-Clinova-Actor-User` | `$json.telegram_user_id` | Decimal string, 1–20 digits, no leading zero |
| `X-Clinova-Actor-Chat` | `$json.chat_id` | Must equal the user header |
| `X-Clinova-Actor-Message` | `$json.message_id` | Decimal string, 1–30 digits, no leading zero |
| `X-Clinova-Actor-Timestamp` | `$json.assertion_timestamp` | Unix seconds, 1–12 digits, no leading zero |
| `X-Clinova-Actor-Signature` | `$json.actor_signature` | Lowercase hex HMAC-SHA256, 64 characters |

The JSON body remains the existing contract:

```json
{
  "actor": { "chat_id": "111", "user_id": "111" },
  "message": { "id": "1", "text": "/case_new" }
}
```

The verifier requires the header values to match the body values exactly. It does not trust the body actor before the signature is verified. A body with a different actor or message ID is rejected.

#### n8n Cloud signing mechanism

The secure mechanism is an n8n **Crypto node version 2** with a **Crypto credential**:

* The credential type is `crypto`. Its `Hmac Secret` field is a password field.
* n8n stores the credential encrypted in its credential store. It is read by the Crypto node at execution time. It is not exposed in expressions, node parameters, workflow JSON, `$vars` or execution data.
* The Crypto node action is `hmac`, type `SHA256`, encoding `hex`, value `={{ $json.actor_canonical }}`, output property `actor_signature`.
* The credential reference is copied into the workflow as `{ id, name }` only. Credential data is never exported.
* The operator creates one credential named `Clinova Actor Assertion` and selects it on the Crypto node. The same secret is configured on the backend as `CLINOVA_ACTOR_ASSERTION_SECRET`.

The following alternatives are rejected:

* **Code node `crypto` with `$env`:** n8n Cloud does not provide server environment access. `$env` is not a Cloud secret store.
* **Code node `crypto` with `$vars`:** Variables are visible and editable configuration, not secret storage.
* **Crypto node with the secret in a node parameter:** The secret would appear in workflow JSON and any exported copy.
* **External secret store:** External secrets are Enterprise-only, resolve only in credential fields, and add a vault dependency that is not required for a single HMAC credential. They remain an optional Enterprise enhancement, not the Stage 1 mechanism.

The live Cloud instance must be checked before implementing or deploying the signing change. Drafting may continue under the author's earlier approval; a repository export or upstream source inspection does not pass this preflight. The operator must:

1. Record the actual Cloud version and confirm `n8n-nodes-base.crypto`, `typeVersion: 2`, and a `crypto` credential with `hmacSecret` are available; record which workflow-level manual-execution/progress persistence settings (`saveManualExecutions`, `saveExecutionProgress`) the verified runtime supports.
2. In an isolated, unpublished probe, check Code-node `crypto` availability and HMAC-SHA256 support using non-secret test data. Report only capability/pass booleans, not a key or digest. A successful Code probe does not provide credential access and does not change the selected signer.
3. Test the Crypto credential mechanism with a disposable synthetic credential and an independently known HMAC result. Check that a normal workflow export contains only the credential's ID and name. Do not export decrypted credentials or retain execution payloads.
4. Stop if the credential-backed mechanism is unavailable or its operation cannot be verified. An unavailable Code module alone is not a blocker if the selected Crypto node works; record that result accurately.
5. After the implementation is approved and built, generate a fresh secret from at least 32 random bytes, store its printable encoding in the Crypto credential and protected backend configuration, and use those same UTF-8 characters on both sides. Do not decode the printable key on only one side. Import the seven-node artifact into an empty, unpublished workflow and select the credential there.
6. Under a separate operator publication approval, send one synthetic private message and verify the backend status and restricted Telegram reply without recording headers or signatures.

There is no unsigned fallback. HMAC authenticates a statement made by the trusted workflow, not a native Telegram signature. Telegram-to-n8n webhook authentication and access to the workflow/credential must also be checked during deployment. A compromised n8n instance or an editor able to use the signing credential can forge assertions; encrypted credential storage does not remove that residual risk.

#### Replay handling

Timestamp freshness bounds how long a signature can be used. It does not stop a duplicate inside that window. The backend therefore keeps a bounded in-memory replay guard:

* Key: `<user_id>:<message_id>`.
* Value: the final accepted second, `timestamp + max_skew_seconds`. Because freshness includes that second, purge only when `now_seconds` is strictly greater, not equal.
* A successfully verified assertion is recorded before the service is called.
* A duplicate with an unexpired entry is rejected as a replay. The exact captured assertion fails freshness after its entry expires. A newly signed assertion for the same message after expiry is outside this temporary guard's guarantee; freshness does not establish message lifetime uniqueness.
* The cache is bounded at 10,000 entries in the composed runtime. It purges expired entries but never evicts an unexpired entry. If all slots remain occupied, a new key gets 503 `service_unavailable` with internal code `assertion_capacity`; existing duplicates remain replays. No service call occurs on either failure.
* Checking and inserting a key is one synchronous operation in the in-memory store, before any service await. Simultaneous copies cannot both be admitted. The store retains only message identity and expiry, not text, signatures or credentials.
* It is per process and is not durable across restarts. Run one backend process for the Stage 1 synthetic exercise. Multiple processes, a cache reset, or a restart defeat this guard; they are not supported replay-protected deployments.
* The n8n decoder's static-data dedupe remains as a first line, but it is not the security boundary.

A consumed key stays consumed even when the service returns an error or its response is lost. Stage 1 rejects that exact retry rather than promising an idempotent response. Do not enable automatic HTTP retries or free the key on an uncertain service outcome.

Stage 1 must not claim restart-safe replay protection. The Stage 2 case repository must enforce durable, actor-scoped message uniqueness and return an idempotent outcome for an exact retry. A case-scoped constraint alone would not prevent reuse of one message to create or change another case. Durable consumption must be coordinated with the case transaction; replacing the cache alone is not sufficient. That repository work remains outside Stage 1.

### Backend verification

A new `src/security/actor-assertion.js` module exports:

* `canonicalActorPayload({ userId, chatId, messageId, timestamp, text })` for tests and parity checks.
* `createActorAssertionVerifier({ secret, maxSkewSeconds, now, replayStore })` returning `{ verify(headers, body) }`; the server awaits verification. `now` returns epoch milliseconds.
* `createMemoryReplayStore({ maxEntries, now })` for the bounded Stage 1 store and deterministic tests. Its check-and-record operation returns `accepted`, `replay` or `full` atomically. It is a test/replacement seam, not a claim that durable repository idempotence can be implemented by swapping a cache alone.
* `ActorAssertionError` with a closed `code` and an internal `httpStatus`.

Verification order in `src/api/server.js`:

1. Method and route check.
2. Bearer token check, using the existing constant-time comparison. A failure returns 401 `service_unavailable`.
3. Bounded JSON body parse. A failure returns 400 `invalid_input`.
4. Assertion verification. No case operation runs before this completes.
5. `service.handle(body)`.
6. Existing response allowlist and status mapping.

Assertion verification steps:

1. Read the five headers. Reject missing values, arrays, duplicate assertion header names and comma-joined values. Apply decimal grammar to the four identity/time values and lowercase-hex grammar to the signature. Reject whitespace and noncanonical numeric strings. Header names are case-insensitive; values are not. The HTTP adapter checks duplicate names in `rawHeaders` before Node's normalized header map is used.
2. Require `chat_id === user_id`.
3. Parse the timestamp as an integer and require `abs(now_seconds - timestamp) <= maxSkewSeconds`. The clock is injectable for tests; production uses the system clock.
4. Require `body.actor.user_id`, `body.actor.chat_id` and `body.message.id` to be strings equal to the signed headers. Require `body.message.text` to be a string of at most 1,000 characters and to contain no unpaired UTF-16 surrogates. Do not coerce numbers or trim the text. A violation on this step uses the declared `assertion_body_invalid` mapping.
5. Rebuild the canonical payload and compute HMAC-SHA256. Compare the expected and supplied signature with `timingSafeEqual` after a length check. A malformed signature is rejected before comparison.
6. Ask the replay guard to record the key. If the key is already live, reject as a replay; if a new key cannot fit without evicting a live entry, fail unavailable. Invalid signatures never consume cache capacity.
7. Return the verified identity to the server. The server passes the original body to the service; the service still enforces its allowlist and private-actor rule.

Error mapping:

| Condition | Public response | Reason code (internal only) |
|---|---|---|
| Missing header or signature | 401 `service_unavailable` | `assertion_missing` |
| Malformed header, timestamp or signature | 401 `service_unavailable` | `assertion_malformed` |
| Past or future timestamp outside the allowed skew | 401 `service_unavailable` | `assertion_stale` |
| Invalid HMAC | 401 `service_unavailable` | `assertion_invalid` |
| Replay within the window | 401 `service_unavailable` | `assertion_replay` |
| New key when all replay slots are live | 503 `service_unavailable` | `assertion_capacity` |
| `chat_id !== user_id` | 400 `invalid_input` | `actor_not_private` |
| Header/body mismatch | 401 `service_unavailable` | `assertion_body_mismatch` |
| Body field missing/not a string, `body.message.text` missing, non-string, over 1,000 characters, or containing unpaired surrogates | 401 `service_unavailable` | `assertion_body_invalid` |
| Actor not on the service allowlist | 400 `invalid_input` | existing service behavior |

The public response never contains the reason code, signature, secret, authorization header or any part of the message text beyond the normal status envelope. Within one status class, different failure reasons are indistinguishable to the caller; the status classes in the table are the only publicly observable distinctions.

The server does not log request headers, bodies, signatures or secrets. On assertion failure it returns the generic envelope and records no value-bearing message. The startup path logs only a fixed event and a closed error code. Tests assert that thrown errors and responses do not contain the secret, the signature or a full authorization value.

### Direct Postgres foundation

#### Configuration contract

Configuration is read from discrete environment variables. A single connection URL is not accepted, because URL parsing makes it easy to smuggle `sslmode=require`, credentials or query parameters and to leak the URL in an error.

| Variable | Required | Default | Validation |
|---|---|---|---|
| `CLINOVA_DB_HOST` | yes | — | Hostname or IP. Reject `://`, `@`, `/`, `?`, `#`, whitespace and empty values. |
| `CLINOVA_DB_PORT` | no | `5432` | Integer 1–65535. |
| `CLINOVA_DB_NAME` | yes | — | Identifier matching `^[A-Za-z_][A-Za-z0-9_]{0,62}$`. |
| `CLINOVA_DB_USER` | yes | — | Must equal `CLINOVA_DB_EXPECTED_ROLE` and must not, case-insensitively, equal `postgres`, `supabase_admin`, `service_role`, `authenticated`, `anon`, `authenticator`, `supabase_auth_admin` or `supabase_storage_admin`, and must not contain the substring `pharmacist`. Supabase Auth users (including legacy pharmacist logins) are email identities in `auth.users`, not PostgreSQL login roles, so they are structurally outside this role check. This is a reserved-name screen, not proof of a person’s identity. |
| `CLINOVA_DB_EXPECTED_ROLE` | no | `clinova_runtime` | Identifier. |
| `CLINOVA_DB_PASSWORD` | yes | — | 24–512 UTF-8 bytes. Reject Supabase API/management keys (`sb_secret_`, `sb_publishable_`, `sbp_`), Bearer/JWT-shaped values, values containing `service_role`, and values equal to any configured API token, assertion secret, pharmacist password or publishable key. |
| `CLINOVA_DB_SSL_MODE` | no | `verify-full` | `verify-full` or `disable`. `disable` is allowed only when the host is loopback (`localhost`, `127.0.0.1`, `::1`). |
| `CLINOVA_DB_SSL_CA_PATH` | no | — | Path to a PEM CA file. Read at startup. Required only for a private CA; otherwise the system trust store is used. |
| `CLINOVA_DB_POOL_MAX` | no | `5` | Integer 1–20. |
| `CLINOVA_DB_CONNECT_TIMEOUT_MS` | no | `5000` | Integer 1000–30000. |
| `CLINOVA_DB_STATEMENT_TIMEOUT_MS` | no | `5000` | Integer 100–10000, and less than the workflow service timeout. |
| `CLINOVA_DB_IDLE_TIMEOUT_MS` | no | `30000` | Integer 1000–300000. |
| `CLINOVA_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS` | no | `10000` | Integer 1000–60000. |
| `CLINOVA_DB_LOCK_TIMEOUT_MS` | no | `2000` | Integer 100–10000. |
| `CLINOVA_ACTOR_ASSERTION_SECRET` | yes | — | 32–512 UTF-8 bytes. Reject Supabase key prefixes and equality with the API token or pharmacist password. Never logged. |
| `CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS` | no | `60` | Integer 5–300. |

The existing variables `CLINOVA_SAFETY_API_TOKEN`, `CLINOVA_SAFETY_ALLOWED_USER_IDS`, `CLINOVA_SAFETY_API_HOST` and `CLINOVA_SAFETY_API_PORT` keep their current meaning.

Parse numeric configuration as whole decimal strings before conversion; reject partial parses, fractions, scientific notation and blank required values. Set every connection identity field explicitly instead of falling back to `PGHOST`, `PGUSER`, `PGPASSWORD` or a connection URL. Reject ambient `PGOPTIONS` and `NODE_TLS_REJECT_UNAUTHORIZED=0` in the safety runtime. Do not load migration or pharmacist credentials into that runtime merely to compare them. Equality screening uses legacy values only if they are already supplied; an arbitrary reused password has no recognizable provenance. Separate operator provisioning, a freshly generated runtime password and verified role identity are therefore required as well as string screening.

Remote hosts require `verify-full` with `rejectUnauthorized: true` and hostname verification. `require`, `prefer` and `verify-ca` are not accepted. The CA certificate is read from `CLINOVA_DB_SSL_CA_PATH` when supplied; otherwise the system trust store is used. Use Node's `tls.checkServerIdentity` against the configured hostname or IP, including IP subject alternative names; do not replace it with an always-successful callback. SNI is set for DNS names, not IP literals. The CA path and connection values are not logged. The policy label `verify-full` is translated into `pg` TLS options, not passed as a libpq connection-string shortcut.

The configuration module throws typed `DatabaseConfigError` values whose messages name the variable and the rule, never the value. The password and secret are never included in `toString`, error messages, startup logs or test failure output.

#### Role model

| Role | Purpose | Attributes and grants | Credential location |
|---|---|---|---|
| Migration role (`postgres` on Supabase, `clinova_migrator` self-hosted) | Owns the schema, applies migrations, creates future case tables and grants | DDL and ownership. Never used by the running service. | Supabase management credential or protected operator access. Never in the backend environment. |
| Runtime role (`clinova_runtime`) | Runs the safety service's direct Postgres operations | `LOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS`. `CONNECT` on the database, `USAGE` on the schema, future `SELECT`/`INSERT`/`UPDATE` on case tables. No DDL, no `TRUNCATE`, no `DELETE` on audit. | `CLINOVA_DB_PASSWORD` in the backend secret store. Never the Supabase `service_role` key, `sb_secret_` key, JWT or pharmacist password. |

The runtime role is created out of band, not by a migration that would contain a password. The operator creates it without a password, then sets the password interactively with `psql`'s `\password` command or the equivalent protected console. The password is generated by a password manager and never appears in a repository file, shell argument, screenshot or chat. The future case migration grants privileges to `clinova_runtime`; Stage 1 does not create tables.

The runtime role is not a member of any other role. Membership checks are transitive; if provisioning appears to require an exception, the operator stops and records a decision instead of widening this policy, and the service still refuses to start.

No persistent object is created for a readiness probe. Stage 1 grants no clinical-table access and creates no case objects. Provisioning must remove effective DDL authority, including grants inherited through `PUBLIC`; `NOINHERIT` alone does not remove those grants. If tightening a `PUBLIC` grant would affect other users, stop for an operator decision rather than changing a shared database automatically. The service checks policy and refuses to start; it never grants or revokes its own privileges.

#### Startup and readiness role check

`assertRuntimeRole(client, expectedRole)` runs these checks inside a read-only transaction:

* `session_user` and `current_user` both equal the expected role.
* `rolcanlogin` is true.
* `rolinherit` is false.
* `rolsuper`, `rolbypassrls`, `rolcreaterole`, `rolcreatedb` and `rolreplication` are all false.
* Transitive membership is empty: the runtime inherits nothing, including through `NOINHERIT` plus `SET ROLE`, and holds no membership in any platform-privileged, file/program-access, pharmacist-named or migration role.
* `has_database_privilege(current_user, current_database(), 'CONNECT')` is true.
* `has_schema_privilege(current_user, 'public', 'USAGE')` is true. A future dedicated schema replaces `public` in this check.
* Effective database `CREATE`/`TEMPORARY` privileges and `CREATE` on non-system schemas are absent; the runtime owns no database, schema, application relation or application function. Membership checks include transitive membership, replication-capable roles, server-file/program roles and the migration role, not only inherited privileges.
* Effective relation-level privileges on application objects are absent: `has_table_privilege` for `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` and `TRIGGER`, and `has_sequence_privilege` for `USAGE` and `UPDATE`, must be false across every user-defined schema, whether granted directly, through `PUBLIC` or through reachable role membership. The runtime owns no relation in a user-defined schema. This check does not blanket-deny function `EXECUTE`, which PostgreSQL grants to `PUBLIC` by default; the runtime must not call platform or security-definer functions, and future repository code must not invoke them.
* The connection has no pre-existing actor outside an actor transaction. A nonempty session default for `clinova.actor` is a configuration violation, not something readiness silently resets.

`checkReadiness(): Promise<boolean>` acquires one client, starts a read-only transaction, runs the role check, reads the `public` namespace row from `pg_catalog.pg_namespace` and checks effective `CONNECT` and `USAGE`, then rolls back and releases. It returns exactly `true` only when every check and cleanup succeeds. Failures return `false`; internal classification uses a closed database error code, never driver error text. This is a catalog/privilege probe for the foundation, not evidence of case-table access, RLS or persistence. The future repository must replace it with its own permission-bearing case read once that schema exists. No clinical table is granted to make a health check pass.

Startup runs the same check before the server listens. If the database is missing, unreachable, misconfigured or over-privileged, the process exits with a fixed error code and does not open a listening socket.

#### Bounded pool

The pool is created once with the configured maximum (`CLINOVA_DB_POOL_MAX`, default 5), zero idle minimum, configured idle/connect/statement timeouts, connection recycling via `maxUses` 7500, an explicit TLS policy object, and `application_name: 'clinova-safety-api'`. Exact option wiring is normative in implementation task 5. Idle-client errors are recorded as a fixed event without driver text, which could contain host or role details. The pool is closed on `SIGTERM` and `SIGINT`.

#### Transaction helper

`withActor(actor, fn)` is the only way future repository code obtains a query client. It validates the actor as a canonical decimal Telegram user ID — the same grammar as the verified `X-Clinova-Actor-User` header (1–20 digits, no leading zero), normally the exact verified value — before acquiring a connection. It opens a bounded transaction, sets the actor transaction-locally, awaits the callback, requires a confirmed commit, and releases or destroys the client exactly as the cleanup table below specifies. Its implementation sequence is normative in task 5.

The implementation must track acquisition, transaction start, commit attempt, timeout and release separately. In particular, a successful rollback after a failed commit must not clear the destroy-client flag.

| Path | Cleanup and outcome |
|---|---|
| Validation or acquisition fails | Callback is not called. No release is attempted for a client that was never acquired. A client arriving after an acquisition deadline is released immediately and never used. |
| `BEGIN` fails | Attempt rollback if possible; destroy the acquired client even if rollback succeeds. |
| Actor/timeout setup, callback or SQL fails | Roll back before release. Reuse only after a confirmed rollback and only if there was no transport failure, local query timeout or commit attempt. |
| `COMMIT` fails or has an unexpected command tag | Attempt rollback if possible, destroy the client, and report failure. Lost acknowledgement is an unknown commit outcome; never auto-retry. |
| `ROLLBACK` fails or stalls | Destroy the client. Preserve the primary error rather than replacing it with the rollback error. |
| Callback/operation deadline expires | Prevent any later commit, destroy the connection and reject. Closing the connection aborts an open transaction; it cannot undo a commit already accepted by Postgres. Observe late callback rejection without logging it. |
| Success | Return only after confirmed commit, then release once. |

Rules:

* The actor is passed as a bind parameter to `set_config`. It is never interpolated into SQL.
* `set_config(..., true)` is transaction-local. No session-level `SET` is used. Commit or rollback clears the value before the connection returns to the pool.
* `withActor` is not reentrant. Repository functions receive the client and must not call `withActor` again.
* The callback must not retain the client after it returns.
* The callback receives a scoped query interface, not pool or release access. It may not start/end transactions, change session state, perform external network calls, or launch unawaited work. Calls through that interface after completion or cancellation fail without reaching Postgres.
* Every checked-out client is released exactly once. A failed `BEGIN`, `COMMIT` or `ROLLBACK` releases the client with an error so the pool destroys it instead of reusing a connection with unknown state.
* The original error is rethrown. Rollback errors are not allowed to mask it; they only influence whether the client is destroyed.
* The statement and lock timeouts are set inside the transaction, so a caller cannot inherit a longer timeout from a previous use of the pooled connection.

#### Timeout budget

Per-query timeouts do not add up to a transaction deadline. The foundation therefore has a 7-second total operation deadline, including acquisition and cleanup, inside the existing 8-second service dependency budget:

| Layer | Budget |
|---|---|
| n8n HTTP Request node | 35 s |
| Safety server request race | 30 s |
| Workflow service dependency race | 8 s |
| Database operation, including acquisition and cleanup | 7 s |
| Database statement timeout | 5 s |
| Database lock timeout | 2 s |
| Database connection timeout | 5 s |

Use a monotonic timer for operation duration. Reserve up to 500 ms of the operation budget for rollback; clip each query's timeout to the remaining work budget. If rollback cannot complete before the total deadline, destroy the client. The configured connect, statement and lock limits are ceilings, not extra time added to the total. A callback that never settles cannot hold a pool slot indefinitely. A bare `Promise.race` is insufficient: the timeout path must revoke the scoped query interface, suppress a late commit and dispose of the connection. Unit tests may inject shorter deadlines; the composed runtime uses 7 seconds.

A commit whose acknowledgement is lost remains ambiguous even when the client is destroyed. Stage 1 has no case writes, so it does not claim write idempotence; the future repository must make retries idempotent and must not treat an ambiguous commit as a clean failure.

### Service integration and failure behavior

`createWorkflowService` already accepts a `readinessCheck` function, but currently ignores its resolved value. Change that hook to require exactly `true`; `false`, an unexpected value, rejection or timeout must become `service_unavailable` before a case operation. Its low-level test default returns `true` explicitly. The composition root always overrides that test default with `() => database.checkReadiness()` and cannot select a no-op fallback. The existing in-memory store remains the only case store in Stage 1, and its use is blocked while the database foundation is unavailable. Successful readiness does not make those cases persistent.

`createSafetyServer` adds:

* `assertionVerifier` (required). The server rejects construction without a verifier with a `verify` function.
* `readinessCheck` (optional). If omitted, `GET /ready` returns 503 rather than a false positive.
* `GET /health` remains a liveness probe that does not touch the database.
* `GET /ready` requires the same Bearer token as case routes and verifies it with the existing constant-time comparison before any database work. It additionally allows at most two concurrent readiness checks in-process; excess requests are rejected with the generic unavailable envelope before pool acquisition and never queue. Readiness is never cached as success. The database connection cap alone is not request admission; `/ready` enforces its own.

The existing response allowlist, status set and renderer remain unchanged. The renderer already handles `service_unavailable` and `invalid_input`; no Telegram-facing text changes are required.

Failure behavior:

| Situation | Behavior |
|---|---|
| Missing or invalid Bearer token | 401 `service_unavailable`; assertion and service are not called. |
| Unauthenticated `/ready` probe | 401 `service_unavailable`; no database work is attempted. |
| Missing, malformed, stale or forged assertion | 401 or 400 per the mapping; service is not called. |
| Replayed assertion | 401 `service_unavailable`; service is not called. |
| Replay store full for a new message | 503 `service_unavailable`; no live key is evicted and the service is not called. |
| Actor not on the allowlist | 400 `invalid_input` from the existing service. |
| Database unreachable, timeout, auth failure, permission denial or role violation | 503 `service_unavailable`; no in-memory fallback is reported as success. |
| `/ready` database failure | 503 generic; no details. |
| Startup database or configuration failure | Process exits without listening; fixed error code only. |
| n8n Crypto node failure | The workflow branch stops; no unsigned HTTP request is sent. The user gets no success reply. |
| n8n API 401/503 | The HTTP node's `neverError` returns the error body; the renderer returns the existing safety hold. |

### Scope boundary for Stage 1

Stage 1 deliberately leaves the case state in memory. It adds the assertion boundary, the database foundation and the tests that prove those foundations. It does not add the case tables, row-level security, audit, confirmation-token storage or repository. The Stage 2 migration and repository must:

* Create the case aggregate and audit tables under the migration role.
* Grant only the required DML to `clinova_runtime`.
* Add the durable message-identity uniqueness constraint that replaces the in-memory replay guard.
* Wire the repository into `createWorkflowService` and remove the temporary in-memory case store.
* Prove restart persistence, cross-user denial, concurrent confirmation, expiry and audit history against local Supabase.

Until then, the service must not be represented as production persistent-case storage.

## Alternatives Considered

### Ingress assertion

**Keep the workflow unchanged and trust the body actor.**
Rejected: it leaves isolation as an application-correctness property under a fully trusted caller. Any holder of the shared Bearer token could name another allowlisted Telegram user and operate on that user's cases. That is the exact risk Stage 1 exists to remove.

**Let the Telegram webhook secret token stand in for the assertion.**
Rejected: Telegram's webhook secret authenticates Telegram to the n8n webhook. It says nothing to the backend about which Telegram actor the request represents, and the backend never sees that header. It also would not survive a leaked backend Bearer token, because the attacker would call the backend directly.

**Sign in the Code node with the Node.js `crypto` module and `$env`.**
Rejected: n8n Cloud does not give workflows server environment access, so `$env` is unavailable. Even where it exists, it is a process-wide configuration surface, not a credential store. A design that depends on it would fail on the actual deployment target.

**Sign in the Code node with `$vars` or a Cloud Variable.**
Rejected: Variables are readable and editable configuration. Anyone who can view or edit the workflow can read the secret, and exports or execution data may carry it. The requirement is that the secret never appears in workflow JSON, node parameters, Variables or logs.

**Use a Crypto node with the secret typed into a node parameter.**
Rejected: the secret would be written into the workflow JSON and every exported copy. It would also appear in the node's parameters in the editor. This is the same failure as `$vars` with a shorter path to exposure.

**Use an external secret store (1Password, Vault, AWS Secrets Manager and similar).**
Rejected for Stage 1: on n8n Cloud this is an Enterprise feature, and external secrets resolve only in credential fields, not arbitrary node parameters. It adds a second infrastructure dependency and a second credential lifecycle to protect one HMAC secret. It remains a valid Enterprise hardening option later, not the foundation mechanism.

**Use a Crypto node with a Crypto credential.**
Chosen: the `crypto` credential stores `hmacSecret` as a password field in n8n's encrypted credential store. The Crypto node reads it at execution time, and the workflow contains only a credential reference. This is the only mechanism found that keeps the secret out of the workflow while still working on Cloud.

**Sign only `user_id`, `chat_id`, `message_id` and timestamp.**
Rejected: those four fields bind only the workflow-asserted actor and message identity, not the command. The selected six-field payload also signs the exact `message.text`. A holder of the Bearer token could keep a valid signature and replace the body's `message.text` — for example turning a status check into a case mutation. The signature must cover the exact text.

**Sign a JSON serialization of the body instead of a fixed field layout.**
Rejected: JSON serialization is not canonical. Key order, whitespace, number formatting and Unicode escaping can differ between the Code node and the backend, so two implementations of the same "object" produce different bytes. A fixed LF-delimited layout with an explicit version prefix removes that ambiguity.

**Use asymmetric signing (Ed25519 or RSA) instead of HMAC.**
Rejected for Stage 1: the backend would verify with a public key, which is a real improvement against secret disclosure at the backend. But the Crypto node's signing action and credential field are built around a private key, key generation and rotation become an operator task, and the threat model here is a leaked shared Bearer token, not backend compromise. HMAC-SHA256 with a single well-protected symmetric secret meets the requirement with less machinery. This can be revisited if the secret must be held only on the n8n side.

### Database access

**PostgREST with one security-definer function per transition.**
Rejected: it still needs a way to inject the actor, and each HTTP call commits independently, so a transition touching several tables cannot be atomic without collapsing the whole transition into one SQL function. That relocates transition logic from the backend into SQL functions, replacing backend tests with database-level checks and coupling the state machine’s evolution to SQL deployment. Direct Postgres keeps the transition in one transaction the backend controls.

**PostgREST with one shared pharmacist session and `auth.uid()` policies.**
Rejected: every Telegram actor collapses to the same `auth.uid()`, so per-user isolation is impossible by construction. Row-level security would compare every row to the same identity.

**Reuse `src/db/supabase.js` unchanged.**
Rejected: it requires an authenticated end-user JWT and rejects a dedicated role credential. It also has no transaction boundary and cannot carry a transaction-local actor setting. The adapter stays for the clinical path and is not reused for case storage.

**Per-Telegram-user Supabase accounts.**
Rejected: Telegram users have no Supabase password, and provisioning one account per user adds an identity lifecycle with no consumer. The chosen model is one backend account with a per-row actor key.

**One role for both migration and runtime.**
Rejected: it would give the running service DDL and ownership. A compromised or buggy runtime could then alter or drop its own audit trail. The migration role and the runtime role are separate, and only the migration role owns the schema.

**Use the Supabase `service_role` key, the local `sb_secret_` key, or a JWT as the runtime credential.**
Rejected: the service-role key bypasses row-level security and carries platform-wide authority, and none of these is a password credential for a direct PostgreSQL `LOGIN` connection — JWTs and API keys belong to the PostgREST/Auth token path. The runtime uses a dedicated password-authenticated `LOGIN` role with no bypass attributes.

**Accept a single connection URL instead of discrete variables.**
Rejected: URL parsing makes it easy to smuggle `sslmode`, credentials or query parameters, and a URL tends to appear whole in error messages and logs. Discrete variables let each value be validated and let the password be redacted independently.

**Use `sslmode=require` or `verify-ca` for remote databases.**
Rejected: `require` encrypts but does not verify the server certificate, so it does not stop an active interception. `verify-ca` checks the chain but not the hostname. Remote connections use `verify-full` with `rejectUnauthorized: true` and hostname verification; TLS is disabled only for explicit loopback hosts.

**Set the actor with a session-level `SET`.**
Rejected: a session setting survives the transaction and the connection's return to the pool. The next borrower could inherit the previous actor and write under the wrong identity. `set_config(..., true)` is transaction-local and is cleared by commit or rollback.

**Use the pool defaults instead of a bounded, configured pool.**
Rejected: `pg` already has a bounded default pool, but its default connection count may exceed the budget allocated to this service, and its default connection wait is not a useful failure deadline. This design declares its own connection cap and timeout, recycles connections, and closes on shutdown.

### Replay and verification

**Treat timestamp freshness as replay protection.**
Rejected: freshness only bounds how long a captured request can be reused. A duplicate inside the window is still valid. The design keeps an explicit replay guard keyed on `<user_id>:<message_id>` in addition to the freshness check.

**Add the durable replay table now.**
Rejected for Stage 1: it requires a schema object, which the stated scope forbids. The in-memory guard is a temporary boundary; durable uniqueness and transactional idempotence belong to the Stage 2 migration and repository.

**Use PGlite as the sole verification target.**
Rejected: PGlite cannot prove real role privileges, connection-pool behavior, `FORCE RLS`, TLS or Supabase Auth. It stays as a fast constraint and policy test; local Supabase is the authoritative target.

**Keep the in-memory maps alongside the database repository.**
Rejected: it duplicates case state into another writable store beside the database repository, silently reintroducing the fallback the requirements forbid and creating consistency obligations between the two. In Stage 1 there is no database case store yet, so the in-memory store remains the only store; it is removed when the repository lands, not kept beside it.

**Defer the database foundation entirely until the case tables exist.**
Rejected: the role, TLS, pool and transaction-local actor behavior are independent of the table schema, and getting them wrong later would be entangled with the persistence cutover. Building and testing the foundation first keeps the Stage 2 migration focused on tables, grants and constraints.

### Deferred to later stages

These alternatives were weighed in the brief and are recorded here because they constrain the next stage. None is implemented in Stage 1.

**A fully normalized five-table state model.**
Rejected for the first cut: the state machine allows one pending change and derives observations from the message log. A `cases` row plus `case_messages` plus `case_audit` meets the hard requirements with fewer joins. A revisions-history table is deferred until a read path needs it.

**Reuse `clinical_audit_log` for case audit.**
Rejected: its actor is a UUID tied to `auth.users`, its payload policy is clinical-only, and its read policy exposes rows to administrators. Case audit needs its own actor representation and retention.

**Hard-delete expired cases.**
Rejected: it destroys the audit trail and makes `case_expired` indistinguishable from a missing case. The chosen model blocks access, retains the row and audit history for 30 days, then allows a privileged, separately audited purge that the runtime role cannot perform.

**Dual-write `clinical_queries`.**
Rejected: it is the designated store for the disconnected legacy clinical workflow’s patient payloads; the current safety service writes nothing to the database. Writing safety cases there too would create two systems of record and a second place to leak patient data. `cases` and `case_messages` are the safety system of record.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

This is a plan for a later implementation, not a record of completed code or tests. Approval of this section includes the inspection-driven Technical Plan clarifications: the distinction between documented and live Cloud capability, strict byte/string handling, fail-closed replay capacity, an exact-`true` readiness result, and bounded cleanup that destroys a client after an uncertain commit. The author has already selected rejection of new requests when the replay cache is full.

### Entry gate and inspected integration points

Before changing runtime files, complete the live Cloud capability preflight described above and record its sanitized outcome. If credential-backed signing cannot be verified, stop the Stage 1 implementation. Do not install an unsigned compatibility path while waiting for Cloud access. The current drafting session has inspected documentation and upstream source only; it has not executed that preflight.

The implementation must account for these observed behaviors, rather than merely adding new modules:

* The decoder currently string-coerces IDs and combines captions with text. Only validated private text messages may produce signing fields, and the exact text must be preserved.
* The canonical generator currently has six nodes. The Cloud builder validates that six-node shape and deletes **all** explicit HTTP headers. Both builders must change together so the five assertion headers survive Cloud export.
* The HTTP server currently authenticates only the Bearer token. Its body reader replaces invalid UTF-8 rather than rejecting it.
* The workflow service already has a readiness hook, but treats a resolved `false` as success. Both `/ready` and the case path must require exactly `true`.
* Startup currently creates the service directly and has no pool lifecycle. The existing PostgREST adapter serves a different identity model and must remain separate.
* Existing HTTP tests send unsigned bodies and sometimes reuse message IDs to test domain behavior. They must use real signed test requests, with fresh IDs except in explicit replay tests.

The working tree already contains unrelated or earlier Phase 1 edits. Preserve them. Inspect the implementation diff against that starting state; do not reset the tree, replace a downloaded workflow, or overwrite the broader architecture RFC.

### Unified file and task list

File labels and inline code paths are relative to the repository root; links are relative to this document. Files marked **Create** are proposed files, not existing implementation. No files are deleted.

1. **Declare the driver and test entry points.**
   * [package.json](../../package.json) — **Modify.** Add `pg` as the only new runtime dependency, using a supported, patched release compatible with the project's Node 20 minimum. Keep the existing ESM mode, health-only `start`, and `start:safety` commands. Add `test:postgres` to run `node --test tests/database/postgres-live.mjs` explicitly. Keep `npm test` offline and independent of Cloud or database credentials.
   * [package-lock.json](../../package-lock.json) — **Modify through npm.** Record the resolved driver and transitive versions; do not hand-edit the lockfile. Verify a clean `npm ci`. No ORM, `dotenv`, Redis client, n8n package, or additional test framework is introduced.

2. **Make the protected configuration discoverable without providing credentials.**
   * [.env.example](../../.env.example) — **Modify.** List every assertion and database variable from the Configuration contract, with blank required secrets, the dedicated runtime role name, and documented non-secret defaults. State that the application does not automatically load this template. Mark `CLINOVA_DB_SSL_MODE=disable` as an explicit loopback-only development setting, not the general default. Explain that database identity, API token and HMAC key are separately provisioned. Keep legacy PostgREST configuration in its separate section; do not add a migration password or a connection URL.

3. **Implement assertion validation and the bounded replay store.**
   * [src/security/actor-assertion.js](../../src/security/actor-assertion.js) — **Create.** Implement the canonical payload, verifier, replay-store and error APIs specified above using Node's built-in `crypto`. Add `readActorAssertionConfig(env)` for secret/skew validation so database configuration does not own ingress authentication. Validate factory dependencies and configuration at construction; there is no default signing secret, verifier bypass, or environment-based test mode.
   * Use one wall-clock snapshot for freshness and replay admission. Validate field types and Unicode before computing HMAC. Compare two 32-byte digest buffers with `timingSafeEqual`; never compare hex strings for authentication. Returned verified identity contains only normalized IDs and time, not the key, signature or text.
   * The replay store's synchronous check-and-record operation purges expired entries, checks an existing key before considering capacity, then inserts or returns `full`. Scan for expiry without assuming insertion order equals expiry order. Store at most 10,000 identity/expiry entries in the runtime. An unsuccessful signature cannot fill the store; a successfully consumed key is not removed after a service error. This remains a single-process, non-durable guard.

4. **Implement database configuration validation and TLS policy.**
   * [src/db/config.js](../../src/db/config.js) — **Create.** Export `readDatabaseConfig(env, { readCaFile })` and `DatabaseConfigError`; default the file reader to a Node filesystem read, with an injected reader for tests. Return validated connection and timeout settings privately to the database factory. Error messages contain a variable name and fixed rule only, never its value or the filesystem error's path.
   * Apply the complete table of ranges and defaults. Require explicit host, database, username and password. Validate DNS names/IP literals, not merely the absence of a URL delimiter. Deny reserved platform roles and pharmacist-named accounts even if `CLINOVA_DB_EXPECTED_ROLE` is changed to match. Screen password/key shapes and equality with already-present legacy secrets without loading those legacy credentials into the safety process.
   * Reject connection-URL configuration, `PGOPTIONS`, and disabled process-wide certificate verification. Supply all `pg` identity fields explicitly so ambient `PG*` credentials cannot fill gaps. Interpret `verify-full` in application code: verified certificate chain plus `tls.checkServerIdentity` for the configured host, with optional CA bytes. Reject unreadable/invalid CA material and a CA setting combined with disabled TLS. No insecure retry follows a TLS failure.

5. **Implement one pool and one transaction lifecycle.**
   * [src/db/postgres.js](../../src/db/postgres.js) — **Create.** Export `createPostgresDatabase(config, options)` returning only `checkReadiness()`, `withActor(actor, fn)` and idempotent `close()`. Keep the pool private. Allow a pool factory, monotonic clock and timers to be injected for tests; production imports `Pool` from `pg`. Do not export a general `pool.query` escape path to application code.
   * Construct one pool with: `max` from `CLINOVA_DB_POOL_MAX` (default 5); `min: 0`; `idleTimeoutMillis` from `CLINOVA_DB_IDLE_TIMEOUT_MS`; `connectionTimeoutMillis` from `CLINOVA_DB_CONNECT_TIMEOUT_MS`; `maxUses: 7500`; `allowExitOnIdle: false`; `application_name: 'clinova-safety-api'`; an explicit `ssl` object with `rejectUnauthorized: true`, optional CA and configured-host identity verification for `verify-full`, or `ssl: false` only for explicit loopback `disable`; and `query_timeout` from `CLINOVA_DB_STATEMENT_TIMEOUT_MS`. Clip waits to the total operation budget. Handle idle-client errors with a fixed event/code; never print the driver error, connection options or SQL parameters.
   * Keep role inspection internal. Use schema-qualified catalogs, bound values and explicit boolean checks. Check login/session identity, role flags, an empty transitive membership set, ownership, effective `CONNECT`/`USAGE`, absence of effective DDL/TEMP authority, absence of effective relation-level application-object privileges, and absence of a session actor. Include known risk roles in negative tests; `NOINHERIT` must not hide `SET ROLE` authority. Missing catalog rows or incomplete results are failures.
   * Use a read-only, bounded transaction for readiness; roll it back even on success and return `true` only after successful cleanup. Return `false` for acquisition, authentication, TLS, privilege, timeout, shutdown or cleanup failures. Classify errors with closed codes/SQLSTATE, not driver-message matching. Do not grant privileges or create a table to make the probe pass.
   * Implement `withActor` as the lifecycle and cleanup table specifies: validate before acquisition; set the actor with bound `set_config('clinova.actor', $1, true)` after `BEGIN`; set local timeouts; await the callback; require the `COMMIT` command tag. Preserve the primary exception, but keep a separate irreversible destroy-client flag after a failed `BEGIN`, commit attempt with unknown outcome, transport failure or local timeout.
   * The scoped callback interface exposes only awaited queries and enforces its lifetime. It is not a SQL firewall: future repository callbacks remain trusted, reviewed code and must not issue transaction-control/session-state commands or retain the interface. Track unfinished queries, revoke the interface on completion/cancellation, and do not issue a late commit after a deadline. Use the 7-second total budget with up to 500 ms reserved for cleanup; a stalled callback, rollback or late acquisition must not leak a slot. `close()` prevents new work and ends the pool after bounded in-flight cleanup.

6. **Insert the assertion boundary without weakening the response boundary.**
   * [src/api/server.js](../../src/api/server.js) — **Modify.** Require an assertion verifier at construction. Preserve route checking, constant-time Bearer verification, the 16 KiB body limit, content-type requirement, cache/security response headers and response-field allowlist. Decode the body with fatal UTF-8 handling. After body parsing, reject duplicate assertion header names using `rawHeaders`, then await verification before calling `service.handle`.
   * Map only the declared assertion errors to the specified 400/401/503 envelopes; unknown errors remain generic 503. Do not echo rejected values. Preserve 404 behavior for unrelated routes and the existing handler timeout.
   * Add Bearer-gated `GET /ready`: verify the existing Bearer token with the constant-time comparison before readiness work; allow at most two concurrent checks in-process; reject excess requests with the generic unavailable envelope before pool acquisition and never queue; retain the 8-second readiness ceiling and shorter injectable test timeout. Return the same fixed availability/clinical-disabled fields as `/health` on success and the generic unavailable envelope on failure. Missing hook, anything other than `true`, rejection or timeout returns 503. `/health` must remain a database-free liveness probe.

7. **Make database failure block temporary case state.**
   * [src/api/workflow-service.js](../../src/api/workflow-service.js) — **Modify.** Change readiness to require exactly `true` before the first case lookup, creation or mutation. Change its low-level default to `async () => true` for isolated domain tests and document that only the composed runtime is deployable. The runtime always supplies the real database check. Update the misleading “No real DB is used” comment to distinguish the foundation probe from the still-in-memory case store. Do not change case commands, domain behavior, TTL, maps, repository interfaces or response statuses in this stage.

8. **Compose startup, readiness and shutdown in a testable module.**
   * [src/api/runtime.js](../../src/api/runtime.js) — **Create.** Export `createSafetyRuntime({ env, databaseFactory, serverFactory })`, with real implementations as defaults and `{ start, close }` as the lifecycle interface. Validate all settings before pool/socket creation. `start()` creates one database foundation, one replay store/verifier and the existing workflow service; wires the same database readiness function into the server and service; verifies readiness; then listens. Treat every non-`true` result as failure. On any partial startup failure, close acquired resources and reject without listening.
   * [src/api/start.js](../../src/api/start.js) — **Modify.** Keep this as the executable entry point. Call the runtime, register one `SIGINT`/`SIGTERM` shutdown path, and log only fixed startup/failure events with closed codes. Shutdown stops accepting requests, makes readiness false, drains bounded database work and closes the pool once. Use a 10-second shutdown ceiling, then close remaining HTTP connections; do not leave a listener or checked-out client behind. A failed startup exits nonzero without printing a raw exception or environment object. Leave [src/server.js](../../src/server.js), the health-only service, unchanged.

9. **Prepare signing data in the decoder without reading the key.**
   * [n8n/build/s01_route_incoming.js](../../n8n/build/s01_route_incoming.js) — **Modify.** Add strict ID normalization at the Telegram boundary and an `actor_assertion_ready` boolean. Set it true only for an original `message` with explicit private chat type, matching positive user/chat IDs, a valid message ID, an allowed sender, string text within the bound, and no voice/audio input. Edited/channel updates, captions without text, callbacks, unsafe numeric IDs and malformed text cannot reach signing.
   * Preserve the exact `message.text` for the body and canonical payload. Emit `assertion_timestamp` and `actor_canonical` only for signable messages. Do not require `crypto`, access credentials, attach a signature or store a key in this Code node. Keep the existing non-secret allowlist sources and first-line static-data update dedupe. Preserve disconnected legacy metadata where it does not affect admission; replace value-bearing malformed-error output with a fixed reason. A callback or denied item never becomes signable merely because it carries matching numeric IDs.

10. **Generate the seven-node graph and its canonical export together.**
    * [n8n/build/generator.mjs](../../n8n/build/generator.mjs) — **Modify.** Make the IF true branch require `actor_assertion_ready === true` in addition to its existing checks, and route it only to `Sign Actor Assertion`. Define that node as `n8n-nodes-base.crypto`, version 2, with `action: hmac`, `type: SHA256`, `binaryData: false`, `encoding: hex`, `value: ={{ $json.actor_canonical }}` and `dataPropertyName: actor_signature`. Use only a placeholder `crypto` credential reference with exact shared constants declared once in `generator.mjs` and imported by `cloud-export.mjs`: `{ id: 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL_ID', name: 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL' }`. Its error behavior must stop the branch; no continue-on-error or retry path may send an unsigned request.
    * Preserve the existing HTTP body and Bearer mechanism for the self-hosted export, adding the five assertion headers from the signed item. Disable automatic request retries explicitly. Keep the 35-second HTTP timeout, generic error-body handling, false branch to the restricted renderer and sole Telegram send. Keep `active: false`, empty pin data and no saved successful/error executions. Candidate workflow settings for manual-run and progress persistence are `saveManualExecutions: false` and `saveExecutionProgress: false`: the preflight records which the verified runtime honors, the generator writes exactly the supported subset, and an unsupported needed key is a recorded blocker, not a silent skip.
    * [n8n/clinova-workflow.json](../../n8n/clinova-workflow.json) — **Regenerate, not hand-edit.** Run the generator after snippet changes and require exact normalized parity with a fresh build. This remains the canonical seven-node, inactive artifact, with placeholders rather than instance credentials. Do not reconnect any legacy clinical or pharmacist-session nodes.

11. **Preserve assertion headers and credential references in Cloud exports.**
    * [n8n/build/cloud-export.mjs](../../n8n/build/cloud-export.mjs) — **Modify.** Validate the seven-node graph and recover an `actorCredential` reference from unambiguous version-2 HMAC signing nodes, including suffixed imports. Copy only `{ id, name }`; reject conflicting selections. Allow a placeholder when the credential has not yet been selected; label the artifact unconfigured by emitting a fixed `actor-assertion-credential-unconfigured` summary line and setting `wf.meta.unconfiguredActorCredential: true`, toggling exit behavior with whether unconfigured export was expected. There is no CLI option for the HMAC key or Bearer token.
    * Replace blanket header deletion with an exact assertion-header allowlist: preserve the five generated headers and remove the manual Authorization expression only. Cloud Header Auth remains the sole Bearer source. Attach the Crypto credential to the signer, not the decoder or HTTP node. Keep the existing non-secret Cloud allowlists, HTTPS endpoint checks, clone-not-mutate behavior and source/output overwrite guards. Update the graph descriptions and setup notes to seven nodes.
    * [n8n/cloud-ready-workflow.json](../../n8n/cloud-ready-workflow.json) — **Generate locally after preflight; remain Git-ignored.** Build from the canonical artifact plus an operator-provided normal workflow export. It may contain instance credential references but no credential data. Import only into an empty, unpublished canvas under the operator's control. The input [n8n/cloud-current-workflow.json](../../n8n/cloud-current-workflow.json) and any downloaded historical export are read-only inputs, not files to rewrite. Publication is a later human gate.

12. **Add independent assertion fixtures and unit tests.**
    * [tests/fixtures/actor-assertions.js](../../tests/fixtures/actor-assertions.js) — **Create.** Supply clearly public synthetic keys/tokens, a fixed assertion clock, independent canonical byte fixtures and a request-signing helper. The helper must not call the production canonical function; otherwise a matching bug could pass on both sides. Keep message-ID allocation scoped to a test server/actor so ordinary test clients do not accidentally collide. Permit deliberate raw malformed fields for negative tests without relaxing production validation.
    * [tests/actor-assertion.test.js](../../tests/actor-assertion.test.js) — **Create.** Cover known HMAC results; decoder/backend byte parity; valid multibyte text, emoji, LF/CRLF and preserved whitespace; no trailing delimiter; zero/leading-zero/signed/whitespace/exponential/overlong IDs and timestamps; numeric bodies; unpaired surrogates; missing/array/comma-joined headers; uppercase, short, long and non-hex signatures; wrong key; changed command; header/body mismatch; and private-actor mismatch.
    * Test freshness at both inclusive skew boundaries and one second outside each; assert the source is the signing clock, not Telegram message time, using a fixture whose message date differs from the signing clock. Test exact duplicate requests, the same message re-signed with a different fresh timestamp, two concurrent copies, two actors with the same message ID, invalid signatures not consuming capacity, and consumption surviving service failure. At capacity, existing duplicates must still reject as replay and new keys must return unavailable without eviction. Test out-of-order expiry, retention through the final valid second, and recovery only after expiry. Demonstrate with a fresh store that restart protection is **not** provided. Use fixed-name boolean assertions for cryptographic equality; failure output must not print digests, tokens or fixture keys. Do not use timing measurements as evidence of constant-time comparison.

13. **Test configuration and the actual TLS option path.**
    * [tests/database/config.test.js](../../tests/database/config.test.js) — **Create.** Table-test all required variables, defaults, range endpoints and malformed values. Cover reserved/changed expected roles, pharmacist credentials, Supabase API/management keys, JWT/Bearer-shaped passwords, reused configured secrets, URL/host injection, ambient credentials, `PGOPTIONS`, global TLS disablement, CA read failures, pool limits and timeout relationships. Test explicit loopback disablement for the three allowed host forms and rejection for remote/lookalike hosts. Assert that rejected values never enter configuration errors.
    * [tests/fixtures/foundation-tls.js](../../tests/fixtures/foundation-tls.js) — **Create.** Hold known-public, synthetic certificate/key fixtures for tests only: a test CA, matching DNS/IP identities, a mismatched identity and an expired certificate. None may be used as deployment trust or credentials. Keeping fixtures in the test suite avoids an OpenSSL or certificate-generation package dependency during tests.
    * [tests/database/postgres-tls.test.js](../../tests/database/postgres-tls.test.js) — **Create.** Use the real `pg` connection path against a loopback test endpoint that acknowledges PostgreSQL's SSL negotiation and performs a Node TLS handshake. Verify a trusted matching identity succeeds at TLS, and unknown CA, expired certificate and DNS/IP mismatch fail before a database login can proceed. Verify there is no plaintext or unverified retry. The fixture need not implement a database: mark the positive result as TLS negotiation evidence, not successful SQL/readiness. Catch fixture TLS errors without printing certificate, connection or credential values. Actual SQL is covered by the separate local Supabase suite.

14. **Prove pool, role and transaction cleanup with failure injection.**
    * [tests/database/postgres.test.js](../../tests/database/postgres.test.js) — **Create.** Use fake pools/clients and controlled clocks to assert the exact pool options and one-pool lifecycle. Table-test every role flag, direct/transitive privileged membership, denied database/schema privileges, application-object grants through direct, `PUBLIC` and membership paths (including relation DML/TRUNCATE and sequence privileges), ownership violation, identity mismatch, inherited `PUBLIC` authority, pre-existing actor and malformed catalog result. `checkReadiness` must return false on any failed check or cleanup, including a resolved false result from a dependency.
    * Cover validation before acquisition, pool rejection, late acquisition, failed `BEGIN`, failed actor/timeout setup, synchronous callback throw, rejected callback/query, server statement/lock timeout, local query timeout, hung callback, failed/ambiguous `COMMIT`, unexpected commit command tag, failed/stalled rollback and shutdown. Assert a bound actor value and transaction-local flag, the query order, no callback before setup, no success before confirmed commit, no automatic retry and exactly one release per acquired client. A successful rollback after failed commit must still destroy the client. Verify a late callback cannot query or commit, primary errors are preserved, and subsequent work is not poisoned by a failed operation.

15. **Test the composed runtime and executable boundary.**
    * [tests/api-runtime.test.js](../../tests/api-runtime.test.js) — **Create.** Inject database/server factories, not an authentication bypass. Verify invalid settings create no pool/socket; initial false/rejected/timed-out readiness never calls listen; a successful start wires the real check into both consumers; listen/partial-start failures close the database; and repeated close/signals end resources once. Exercise late completion and shutdown deadlines with short test timers. Test `/health` independently from readiness, readiness degradation after startup, and the unavailable response while stopping. Capture only synthetic-process output and assert that injected secret/header/error markers do not escape. Include a child-process check of the executable's invalid-configuration nonzero exit with no listener or raw exception output.

16. **Convert the existing HTTP suite to signed traffic and extend failure coverage.**
    * [tests/workflow-integration.test.js](../../tests/workflow-integration.test.js) — **Modify.** Construct a real verifier for every test server and sign every request intended to reach the service. Keep missing/wrong Bearer tests intentionally unauthenticated. Keep the assertion clock separate from domain TTL clocks. Update the duplicate-message HTTP expectation to the assertion's 401 result; test domain confirmation replay separately using a fresh Telegram message ID.
    * Add Bearer-before-verifier and verifier-before-service call-count checks; tampered text/actor/time; malformed raw and duplicate headers; invalid UTF-8; exact concurrent duplicate POSTs; cache exhaustion; and no secret/signature/header leakage through responses or captured logs. Test false, undefined, rejected and timed-out readiness before any case operation, then restoration with a new message ID. A consumed request must stay consumed after readiness failure.
    * Preserve all existing response-injection, ownership, revision, product-reset, provider-timeout and restricted-rendering regressions. Sign malformed extra-field requests when the intended assertion is that **service** validation rejects them. Keep normalization failures distinct from a valid-but-mismatched private actor. The snippet-to-HTTP test may simulate HMAC with Node test code but must say it does not execute the n8n Crypto node. Update graph assertions so admitted traffic reaches the signer before HTTP, while denied traffic still reaches only the restricted renderer.

17. **Extend Cloud and graph regressions without claiming live Cloud execution.**
    * [tests/n8n-cloud.test.js](../../tests/n8n-cloud.test.js) — **Modify.** Replace six-node/no-header assumptions with the seven-node graph, exact five-header set and Header Auth-only Bearer injection. Test Crypto parameters/credential references, ambiguous or placeholder signer credentials against the exact shared placeholder constants and the `unconfiguredActorCredential` meta flag, source immutability, suffixed imports and exclusion of credential data. With all environment/Variable access blocked, test signable private text and rejection of groups, mismatches, voice, callbacks, edits, captions, unsafe IDs and malformed Unicode. Test repeated updates with shared static data. The repeated-update cases share one static-data object across sequential invocations instead of the current fresh-per-call construction, so the decoder’s static-data dedupe runs against genuine sequential state. No decoded item contains a key or signature before the Crypto node.
    * [tests/phase1-safety.test.js](../../tests/phase1-safety.test.js) — **Modify.** Keep exact generator/export parity, renderer parity and clinical-path isolation; add that every reachable HTTP path passes the signer after the private-message gate. Assert inactive/unpinned export, disabled execution retention, no signer error bypass and no automatic HTTP retry. Continue generating into a unique temporary directory, not over the checked-in artifact during tests.
    * [n8n/build/harness.mjs](../../n8n/build/harness.mjs) — **Modify only its decoder checks.** Add explicit chat type and matching IDs for signable synthetic fixtures; distinguish legacy metadata classification from permission to sign. Check canonical/timestamp fields, exact text and duplicate suppression. Keep the historical disconnected snippets and their tests; do not teach the harness to read a real Crypto credential or describe it as a Cloud runtime test.
    * [n8n/build/validate-workflow.mjs](../../n8n/build/validate-workflow.mjs) — **Modify.** Resolve the canonical artifact relative to the script instead of a hardcoded drive path. Make failed structural/security checks exit nonzero, not merely print `BAD`. Check node/edge validity, required signer placement, header expressions, credential-reference-only shape, no pins, inactive state and retention/retry settings, plus the Persistence block for the manual/progress settings recorded by the preflight. Report fixed check names/counts, never node parameters that could carry secrets. The Node test suite remains the authoritative automated graph check.

18. **Verify the foundation on actual local Supabase/Postgres.**
    * [tests/database/postgres-live.mjs](../../tests/database/postgres-live.mjs) — **Create as an explicitly invoked suite.** Its name keeps it outside default `*.test.js` discovery. Require a separately provisioned local runtime role and complete protected connection configuration; fail, rather than skip, when invoked without them. Refuse non-loopback targets. It must not load management credentials, grant/revoke privileges, reset Supabase or create the case schema.
    * Use a one-connection pool to prove the same server connection sees actor `111`, then no actor after commit, actor `222`, then no actor after rollback. Check actual `session_user`/`current_user`, local timeouts and parameter binding. Cause a real SQL error and a bounded `pg_sleep` timeout; prove cleanup and subsequent successful use. Hold the pool's only connection through the test seam to verify bounded acquisition failure and recovery. Check that attempted DDL/TEMP creation is denied, with any unexpectedly successful operation rolled back and the test failed.
    * Exercise the actual composed safety runtime against this foundation using only synthetic case creation/status commands. No external medication-provider request is needed. All injected raw-pool access is confined to tests, not the runtime API. Manual local role/grant mutation and outage cases below supplement this suite; mocked role rows alone do not prove database enforcement.

19. **Write the operational procedure and evidence record.**
    * [docs/phase1.5-stage1-runbook.md](../phase1.5-stage1-runbook.md) — **Create.** Document the exact configuration table, canonical bytes/header contract, private-chat rules, failure mapping, single-process limit and non-idempotent retry behavior. Include the live Cloud Code capability probe and credential-backed Crypto test; secret creation in a password manager; protected backend injection; credential selection; webhook/editor access checks; execution-retention restrictions; verified TLS/CA setup; and separate migration/runtime role provisioning. Never instruct an operator to paste a secret into chat, a shell argument, a Variable or exported JSON.
    * The local database procedure must use an operator-approved disposable Supabase stack. The current local configuration uses Postgres 17 on port 54322 with its pooler disabled; confirm the running values instead of assuming them. Create `clinova_runtime` out of band, set its password interactively, grant only the foundation access, inspect `PUBLIC` grants and remove DDL/TEMP authority only in the approved test database. Stop before a change that could affect another database user. No `db reset` is authorized by this plan; any destructive reset needs separate confirmation.
    * Include ordered publication, outage and rotation procedures. Before changing a signing key, pause the workflow and drain in-flight requests; rotate the credential and backend together, test, then seek publication approval. There is one active key, not an implicit old-key grace path. Restarting the backend loses temporary cases and replay state. Wait beyond the maximum remaining assertion lifetime (up to twice the configured skew for a previously future-dated assertion) before reopening the synthetic route. If rollout fails, leave it unpublished/unavailable; do not restore an unsigned backend or disable database readiness to obtain a success reply.
    * [docs/phase1.5-stage1-verification.md](../phase1.5-stage1-verification.md) — **Create.** Start with pending results, then record actual commands, version numbers, artifact hashes, test identifiers/counts, environment, expected/observed outcome and blockers. Separate offline code tests, local SQL/TLS evidence, live Cloud capability, and Telegram delivery. Record booleans/closed codes and sanitized execution identifiers only. Preserve the prior Phase 1 results as historical evidence, not proof that Stage 1 signing or Postgres has passed. Never include credentials, digests, full headers, patient text or raw execution exports.

20. **Update top-level entry points without overstating delivery.**
    * [README.md](../../README.md) — **Modify.** Replace “no external runtime dependencies” with the `pg` requirement; distinguish the unchanged health-only server from the signed, database-gated safety runtime. Link configuration and verification instructions. Preserve the synthetic-only/clinical-hold warning and state that case persistence is still absent.
    * [docs/architecture.md](../architecture.md) — **Modify.** Add the signed-ingress and separate direct-Postgres foundation boundary, linking the runbook and Stage 1 design. Keep the clinical PostgREST path and future clinical architecture separate. Do not describe readiness as a case-storage implementation.

21. **Document the two database identity models and the provisioning boundary.**
    * [docs/database.md](../database.md) — **Modify.** Add a Stage 1 foundation section for `clinova_runtime`, verified TLS, bounded pooling and transaction-local actor context. Limit existing “application access uses a user JWT” statements to the clinical/PostgREST path. Record that Stage 1 grants no clinical-table access and has no case-table/RLS proof yet.
    * [docs/supabase-setup.md](../supabase-setup.md) — **Modify.** Link the out-of-band role procedure and explicit live-test command. Separate migration authority from runtime configuration; distinguish existing migration setup from this schema-free stage. Keep destructive reset and remote migration commands behind operator approval, and keep the missing linked-cloud credential an explicit blocker.

22. **Update integration and delivery claims only from observed results.**
    * [docs/phase1-integration.md](../phase1-integration.md) — **Modify.** Document the seven-node route, five new headers, exact text binding, `/ready`, required configuration and the new `pg` dependency. Replace the current body-trust explanation with the signed-workflow boundary and its residual compromise risk. Preserve command/response examples and historical results under their original scope; link the new evidence record rather than relabel old passes as signed tests.
    * [docs/build-status.md](../build-status.md) — **Modify.** Distinguish implemented foundation, verified environment and deferred persistence/replay durability. State unavailable Cloud tests as blocked/unverified. Do not declare identity, privacy, clinical or production readiness merely because HMAC and local SQL tests pass.

23. **Update current n8n deployment guidance.**
    * [n8n/README.md](../../n8n/README.md) — **Modify.** Describe the signer and seven-node inactive artifact, link the preflight, and distinguish saved/imported workflow state from publication and actual Telegram delivery.
    * [n8n/docs/CLOUD_SETUP.md](../../n8n/docs/CLOUD_SETUP.md) — **Modify.** Put the live capability stop gate first; add the signing node/credential to the import procedure; retain the empty-canvas and single-webhook-owner safeguards. Explicitly preserve the five assertion headers while using Header Auth for Bearer. Replace the existing suggestion to save execution payloads for debugging with sanitized checks that do not retain signatures. Publication remains a separate approval, not an automatic build step.
    * [n8n/docs/CREDENTIALS_SETUP.md](../../n8n/docs/CREDENTIALS_SETUP.md) — **Modify.** Add the `crypto.hmacSecret` credential and its separate purpose from Telegram and Header Auth. State that Header Auth still needs its literal `Bearer ` prefix. Link coordinated rotation and restricted credential/editor access; keep historical OpenAI/pharmacist credentials clearly outside the current graph.
    * [n8n/docs/ENVIRONMENT_VARIABLES.md](../../n8n/docs/ENVIRONMENT_VARIABLES.md) — **Modify.** Show the HMAC secret as backend protected configuration paired with an n8n Crypto credential, never a Code-node environment/Variable setting. Link, rather than duplicate, the backend-only database configuration. The n8n workflow must never receive the direct-Postgres password.

24. **Prevent historical documentation from becoming an unsafe alternative deployment path.**
    * [n8n/docs/NODE_CONFIGURATION.md](../../n8n/docs/NODE_CONFIGURATION.md) — **Modify.** Add a current seven-node section with the exact Crypto and header parameters. Label the 129-node census and full-assistant configuration as historical, disconnected and not instructions for this release. Preserve history rather than rewriting it to look tested under the new graph.
    * [n8n/docs/DATABASE_CONNECTION.md](../../n8n/docs/DATABASE_CONNECTION.md) — **Modify.** Add a current-boundary notice: the Cloud workflow calls the safety API, and only that backend owns the direct database connection. The remaining pharmacist JWT/static-data guidance describes the disconnected clinical workflow and must not be used for Stage 1.
    * [n8n/docs/TESTING.md](../../n8n/docs/TESTING.md) — **Modify.** Add the signing, duplicate-message and failure-path checks and link the new verification record. Label historical full-assistant go-live steps as inapplicable. Distinguish mocked snippet/HMAC execution from the actual Cloud Crypto run, and require measured backend status plus the restricted Telegram reply for an end-to-end pass.

**Explicitly unchanged:** [src/db/supabase.js](../../src/db/supabase.js), [src/patient/case-session.js](../../src/patient/case-session.js), clinical/research/calculation modules, [n8n/build/s43_restricted_status.js](../../n8n/build/s43_restricted_status.js), other disconnected snippets, existing migration tests, both existing SQL migrations, [supabase/seed.sql](../../supabase/seed.sql), [supabase/config.toml](../../supabase/config.toml), [.gitignore](../../.gitignore), [concepts_brief.md](../../concepts_brief.md), the [broader Phase 1.5 RFC](./phase-1.5-persistent-case-storage.md), and the historical [Phase 1 runtime report](../../n8n/docs/PHASE1_RUNTIME_TEST_REPORT.md). No new migration, case table, repository, audit table, confirmation store, CI platform or production deployment is part of this implementation list. Existing ignore rules already protect local environment and Cloud-export files; they are not a substitute for keeping secrets outside the repository.

### Verification and acceptance sequence

1. **Cloud capability gate, before implementation.** In the actual instance, verify Code-node crypto capability with non-secret data, then verify the selected Crypto v2 credential-backed HMAC mechanism and a credential-reference-only normal export. Record the Cloud/node version, evidence identifiers and pass/fail booleans. If access or the mechanism is missing, record the blocker and stop. Upstream source and the November 4 unsigned round trip do not pass this gate.

2. **Offline tests after implementation.** Run `npm ci` and `npm test`, including all new assertion/configuration/pool/TLS/runtime suites and the updated HTTP/Cloud/Phase 1 tests. Run `node --check` on changed JavaScript modules and the n8n build scripts. From `n8n/build`, run `node wrapcheck.mjs`, `node harness.mjs`, `node generator.mjs` and `node validate-workflow.mjs`; verify the resulting canonical export matches the generator. There is no existing lint/build/CI job to claim as passed. The graph and HTTP suites must prove zero service calls for invalid assertions and zero unsigned routes to HTTP.

3. **Local Postgres authority.** After separate operator provisioning on the disposable local stack, run `npm run test:postgres`. Record the actual PostgreSQL, Supabase and `pg` versions and the runtime role checks. Require transaction-local actor clearing on reused connections after success and failure, denied DDL/TEMP and relation-DML/TRUNCATE access, bounded saturation/query failures and successful subsequent work. A separate disposable pool configured with `maxUses: 3` and `max: 1` performs five sequential read-only exchanges while the test counts pool `connect` events; exactly two distinct connections must be created (recycling after three uses). If the installed driver does not honor `maxUses`, record a blocker rather than weakening the assertion. This verifies a connection foundation, not persistence, case RLS, audit or restart recovery.

4. **Operator-controlled negative database cases.** On that same disposable stack only, separately test a wrong password, revoked schema usage, an over-privileged runtime role, privileged role membership and a stopped database. For each applicable case, check startup refusal and post-start `/ready`/signed-request 503 behavior, with no case success. Restore the baseline before the next case and rerun the positive check. Scope each case: wrong password and a stopped database are startup-refusal cases (post-start `/ready`/signed-request checks are not applicable); revoked schema usage, an over-privileged role and privileged membership are startup-refusal cases and, if the server had started before the change, also post-start 503 checks. Wrong-password behavior affects new connections only until pooled connections recycle. Do not mutate roles or stop/reset a shared or linked-cloud database for these tests. The test runner receives only runtime credentials; the operator performs privileged setup independently.

5. **Signed Cloud-to-backend acceptance, under publication approval.** Import the seven-node artifact into an empty workflow, select both authentication credentials, confirm the backend is ready, and approve publication separately. With synthetic text only, verify `/case_new` and same-case `check`; observe a valid structured backend result and the restricted Telegram reply. Verify denied/private-mismatch/voice/callback paths make no HTTP request, signer/credential failure stops before HTTP, and backend 401/503 never becomes a case-success reply. Exercise duplicate update handling and a duplicate signed POST in a controlled test that retains neither its signature nor its full headers. Do not count workflow `success` alone as delivery evidence.

6. **Secret-handling and scope check.** Check the diff and generated artifacts for secret material, credential data, saved/pinned signed items, logs, insecure TLS options, session-level actor `SET`, forbidden database credentials and added case-schema/repository files. Use scans that report paths/check names without printing matched values. Confirm every new or modified file is in the inventory above. Update evidence and entry-point documentation only with observed results, listing each blocked check explicitly.

Stage 1 is accepted only when its required tests and live signing gate have passed, the public response/clinical hold is unchanged, and the evidence makes the temporary storage/replay limits explicit. Remote Supabase, persistent cases, durable idempotence and clinical use remain unverified and out of scope even after this acceptance.

### Source evidence used for this plan

Repository inspection covered the decoder, both workflow builders and canonical graph; the safety server/service/startup; the separate PostgREST adapter; configuration/package files; the affected test suites; and current versus historical operational documentation.

The following external sources were inspected on 2026-11-05. They describe supported interfaces, not the installed Cloud runtime, and their moving-branch contents must be matched to the live version during preflight:

* [n8n Code-node library support](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.code/) documents Cloud availability of `crypto` but does not establish credential access.
* [Crypto v2 implementation](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/Crypto/v2/CryptoV2.node.ts) reads `crypto.hmacSecret`, signs `value`, and copies the input item while adding `dataPropertyName`.
* [Crypto credential definition](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/credentials/Crypto.credentials.ts) declares `hmacSecret` as a password field.
* [node-postgres TLS configuration](https://node-postgres.com/features/ssl) documents the explicit `ssl` object and warns that connection-string SSL parameters can replace it. This plan rejects that mixed configuration path.

--------------------------------------------------------------------------------

## Reconciliation with the Concepts Brief

The approved [concepts brief](../../concepts_brief.md) and this complete Stage 1 draft were re-read for finalization. The differences below were decided during the author's section approvals; they are recorded here rather than silently changing the predecessor. This comparison is not an independent design review.

### Contradictions and temporary differences already decided

* **Signing component:** Brief: “The existing n8n decoder node emits a signed actor assertion.” Draft: “The secure mechanism is an n8n **Crypto node version 2** with a **Crypto credential**”. **Approved decision:** keep the separate credential-backed signer; the decoder validates fields and constructs the canonical string but never reads the key or signs. The Cloud Code node's lack of credential access makes the brief's literal placement unsuitable.
* **Signed fields:** Brief: “It signs a canonical string of `user_id`, `chat_id`, Telegram `message_id` and a timestamp”. Draft: “The signature must cover the exact message text as well as the actor and message identity.” **Approved decision:** retain the versioned payload with exact `message.text` binding; the four-field payload would leave command substitution possible.
* **Temporary case storage:** Brief: “In-memory storage exists only as an injected test double.” Draft: “The existing in-memory case store remains in place temporarily.” **Approved Stage 1 exception:** retain the existing store only for the synthetic foundation stage, with real database readiness required before case operations. It is not persistent storage, a production release, or a fallback beside a repository. Remove it at the repository cutover.
* **Exact retries:** Brief: “The repository should store the consumed token, its resulting revision and its outcome, and return the recorded outcome for the same actor.” Draft: “Stage 1 rejects that exact retry rather than promising an idempotent response.” **Approved Stage 1 limitation:** reject repeated signed HTTP requests with the process-local guard and keep automatic retries disabled. Assertion replay admission and confirmation-token consumption are different mechanisms; this stage does not satisfy the later repository's durable, transactional retry contract.
* **Completeness of the blocker list:** Brief: “This is the only remaining item that can turn a verification result into an unverified claim.” Draft: “The live Cloud instance must be checked before implementing or deploying the signing change.” **Approved clarification:** the linked Supabase credential is not the only verification blocker. Actual Cloud Crypto v2/credential operation is also unverified and must pass before implementation. Upstream documentation, source inspection and the earlier unsigned Telegram round trip do not satisfy it; design finalization may proceed.

No contradiction remains open after applying those earlier decisions. The draft is not being changed back to the brief's four-field, decoder-signing description, and the brief's final persistence guarantees are not being relaxed.

### Architecture, interface and dependency additions

These details were not settled by the brief and are now part of the approved Technical Plan and Detailed Implementation Plan:

| Addition | Effect and boundary |
|---|---|
| Versioned assertion wire contract and strict admission | Five `X-Clinova-Actor-*` headers, the `clinova-actor-v1` payload, canonical decimal strings and byte-preserving text define the n8n/backend interface. Only original, authorized private text messages reach signing. Malformed IDs, duplicate headers, invalid UTF-8 and unpaired surrogates are rejected. The JSON body shape and Telegram reply/status contract remain unchanged. |
| Bounded replay admission | The runtime holds at most 10,000 entries, never evicts live entries, rejects new keys with 503 at capacity, and retains consumed keys after service failure. This adds an availability limit as well as a replay check. It works only within one running process and does not provide message-lifetime uniqueness or restart safety. |
| Explicit runtime configuration and signing dependency | The database uses discrete protected settings rather than a connection URL; remote TLS verifies the certificate and configured host. The HMAC key uses an n8n Crypto credential plus separate backend configuration. `pg` remains the only new runtime package; no vault service, ORM or replay service is added. Actual Cloud credential-backed signing is a mandatory dependency gate. |
| Readiness interface and Stage 1 case gating | `GET /ready` is separate from database-free `/health`. Startup and every valid case operation require the real readiness check to resolve to exactly `true`. Until case tables exist, readiness checks catalog access and effective role privileges, not case-table access, RLS or persistence. |
| Bounded transaction and shutdown interfaces | Future repository callbacks receive a scoped query interface through `withActor`, not a raw pool. A 7-second total database deadline includes acquisition and cleanup, with up to 500 ms reserved for rollback. Failed or uncertain commits destroy the client even after successful rollback; late work cannot commit. Shutdown is bounded separately. |
| Coordinated signing-key cutover | One key is active at a time. Pause and drain before coordinated rotation; do not add an old-key grace path or unsigned rollback. Because restart loses replay state, wait beyond the remaining assertion lifetime before reopening the synthetic route. Publication stays a separate operator approval. |

### Deferred requirements remain in force

The brief explicitly stages the trust boundary and access path before schema work. This document stops at that first stage. It does not replace the later requirements for:

* The `cases`, `case_messages` and dedicated `case_audit` model, migration-owned objects, least-privilege grants and actor-based RLS.
* One authoritative persisted aggregate, revision-based conditional transactions, hashed confirmation tokens, durable actor-scoped message uniqueness and recorded idempotent outcomes.
* Persisted ordered messages and revision-bound extraction snapshots, with no nondeterministic extraction during restart.
* Database-time expiry, fixed TTL, repeated expired-case behavior, 30-day retention and separately authorized purge. Stage 1 leaves the existing in-memory TTL/domain behavior unchanged; it does not claim those final semantics.
* Token-free, clinical-payload-free audit, typed repository failure mapping, restart persistence, concurrent-confirmation handling and actual case-policy verification on local Supabase.

The existing clinical PostgREST adapter and its identity model remain separate. No new case migration or repository is authorized by this document. The [broader Phase 1.5 RFC](./phase-1.5-persistent-case-storage.md) is a separate planning baseline, reconstructed from the unchanged concepts brief after an accidental overwrite. It is not an exact recovery of the original RFC.

## Approval and Handoff Record

| Gate | Recorded outcome |
|---|---|
| Predecessor context and Stage 1 scope | Approved by the author before drafting. |
| Overview & Goals | Approved by the author. |
| Technical Plan | Approved by the author, including the signing mechanism, exact-text binding and temporary storage/replay boundary. |
| Alternatives Considered | Approved by the author. |
| Detailed Implementation Plan | Approved by the author's section-approval reply, including its stated Technical Plan clarifications: documented versus live Cloud capability, strict byte/string handling, no live replay-entry eviction, exact-`true` readiness, and bounded cleanup after uncertain commit. |
| Predecessor reconciliation | Completed against the full brief and draft; earlier decisions recorded above, with no new unresolved divergence. |
| Final save location | Approved by the author and saved separately at `docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`. |
| Broader RFC reconstruction | Approved by the author after the accidental overwrite. Rebuilt from the unchanged concepts brief with a reconstruction notice; not an exact recovery of the original RFC. |
| Alternatives rejection provenance | The `Rejected:` notes record decisions made during the 2026-11-04/05 author approval sessions; this repository has no external issue/discussion tracker, so the technical rationales are retained without unsupported personal attributions. |
| Independent design review | Completed 2026-11-07 as a consolidated five-stage review; findings consolidated in `consolidated_review_report.md` (0 Blockers, 9 Majors, 13 Nits before resolution); findings and dispositions recorded in the Goldfish annotated resolution report. |

Section approval is approval of a design, not evidence of implementation or permission to bypass the Cloud preflight, database provisioning or publication gates. No runtime code, dependency installation, schema or new security/database test result was produced by this drafting continuation. Live Cloud signing is unverified; linked-cloud Supabase verification remains blocked. Local Supabase remains the planned authoritative database target, not a result already obtained for this foundation.

--------------------------------------------------------------------------------

*Drafted with EGM*
