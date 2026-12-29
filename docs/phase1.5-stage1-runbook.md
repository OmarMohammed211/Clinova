# Phase 1.5 / Stage 1 operations — synthetic data only

**Foundation, not persistent case storage. Clinical recommendations remain disabled.**
Use the [approved design](designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md) and [verification record](phase1.5-stage1-verification.md) together. A repository build, imported workflow, operator capability report and delivered Telegram reply are different evidence. Stage 1 was accepted by the operator on 2026-11-08 after offline tests 185/185, explicit live SQL 1/1, operator negatives 15/15, an inspected clean Cloud export and a reported live delivery. Record boundaries still apply: only the assistant-verified parts are independently evidenced, and delivery remains operator-reported.

## 1. Stop gates and scope

1. Verify the actual Cloud Crypto v2 credential mechanism and supported execution-retention settings before implementation/deployment. If unavailable or unverified, stop; never replace it with Code-node signing, Variables, a node parameter or unsigned requests.
2. Obtain operator approval for a **disposable local Supabase stack**, role provisioning and any grant change. Inspect shared `PUBLIC` effects first. This runbook does not authorize a reset, a migration, a shared-database outage or linked-cloud access.
3. Complete offline checks, explicit local SQL checks and separately approved negative database cases before deployment acceptance.
4. Import only into an empty, **unpublished** workflow. Publication/webhook changes and a signed Telegram exercise require separate operator approval.

Run one backend process. Cases, pending confirmations and the 10,000-entry replay guard remain in memory. Restart loses them. There is no case schema, repository, persistence cutover, durable idempotence or production release in this stage. Do not reconnect legacy clinical, voice, pharmacist-session or AI nodes.

## 2. Protected backend configuration

Node.js 20+ is required; `pg` is the only new runtime dependency. `.env.example` documents names/defaults but is **not automatically loaded**. Inject credentials through the service manager/secret store or an operator-controlled process environment, outside Git. Do not put secrets in chat, screenshots, shell arguments, shell history, workflow exports, logs or n8n Variables. Do not dump the environment or enable driver/HTTP tracing.

Provision three independent values: the Bearer token, HMAC key and runtime database password. Generate fresh random values in a password manager. Generate the HMAC key from at least 32 random bytes and store its printable encoding; both sides use those exact UTF-8 characters, not a base64/hex decode on one side only. An arbitrary reused password cannot be recognized from its shape; string screening does not replace separate provisioning. Never load migration/pharmacist credentials into the safety process merely to compare them.

All numeric settings are whole decimal strings; fractions, scientific notation, whitespace, partial parses and empty values are rejected. Omission, not an empty value, selects a default. Secret limits are UTF-8 bytes.

| Variable | Required / default | Validation / purpose |
|---|---|---|
| `CLINOVA_SAFETY_API_TOKEN` | Required | Independent 32–512-byte Bearer token; no CR, LF or NUL. Prefer a printable random value. |
| `CLINOVA_SAFETY_ALLOWED_USER_IDS` | Required | Nonempty comma-separated list of canonical positive Telegram user IDs, 1–20 digits, no leading zero. |
| `CLINOVA_SAFETY_API_HOST` | `127.0.0.1` | Explicit hostname/IP listener address. External exposure requires an approved HTTPS boundary. |
| `CLINOVA_SAFETY_API_PORT` | `3001` | Integer 1–65535. |
| `CLINOVA_ACTOR_ASSERTION_SECRET` | Required | Independent 32–512-byte HMAC key; reject Supabase key prefixes, Bearer/JWT shapes, invalid Unicode and equality with the API token or already-configured pharmacist password. |
| `CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS` | `60` | Integer 5–300; applies to past and future signing times. |
| `CLINOVA_DB_HOST` | Required | Valid DNS name or IP literal. No URL, credentials, path, whitespace, query, fragment, bracketed IPv6 or zone ID. |
| `CLINOVA_DB_PORT` | `5432` | Integer 1–65535. Local Supabase is configured separately on `54322`; verify the running target. |
| `CLINOVA_DB_NAME` | Required | Identifier `^[A-Za-z_][A-Za-z0-9_]{0,62}$`. |
| `CLINOVA_DB_USER` | Required | Identifier, exactly equal to the expected dedicated runtime role; reserved/platform/pharmacist names prohibited below. |
| `CLINOVA_DB_EXPECTED_ROLE` | `clinova_runtime` | Identifier; changing it does not bypass role policy. |
| `CLINOVA_DB_PASSWORD` | Required | Independent 24–512-byte database password; reject API/management keys, JWT/Bearer shapes, invalid Unicode/NUL, `service_role`, and configured-secret reuse. |
| `CLINOVA_DB_SSL_MODE` | `verify-full` | Only `verify-full` or explicit `disable`; disable only for exactly `localhost`, `127.0.0.1` or `::1`. |
| `CLINOVA_DB_SSL_CA_PATH` | Optional, unset/empty | Readable PEM CA bundle for a private CA, up to 1 MiB; certificates must be CAs. Invalid/unreadable material or a nonempty CA setting with disabled TLS fails. |
| `CLINOVA_DB_POOL_MAX` | `5` | Integer 1–20; idle minimum is zero. |
| `CLINOVA_DB_CONNECT_TIMEOUT_MS` | `5000` | Integer 1000–30000; further clipped to the operation work deadline. |
| `CLINOVA_DB_STATEMENT_TIMEOUT_MS` | `5000` | Nominal range 100–10000, also strictly below the 8000 ms service dependency budget; effective maximum is 7999. |
| `CLINOVA_DB_IDLE_TIMEOUT_MS` | `30000` | Integer 1000–300000. |
| `CLINOVA_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS` | `10000` | Integer 1000–60000, clipped inside each transaction. |
| `CLINOVA_DB_LOCK_TIMEOUT_MS` | `2000` | Integer 100–10000, clipped inside each transaction. |

Forbidden runtime usernames, case-insensitively: `postgres`, `supabase_admin`, `service_role`, `authenticated`, `anon`, `authenticator`, `supabase_auth_admin`, `supabase_storage_admin`, or any name containing `pharmacist`. This is a reserved-name screen, not proof of a person's identity. Supabase Auth email identities are not PostgreSQL login roles.

Database-password screening rejects `sb_secret_`, `sb_publishable_`, `sbp_`, JWT/Bearer-shaped values and values containing `service_role`; it also rejects equality with the API token, assertion secret, or already-present pharmacist/publishable/anon credentials. The runtime does not accept connection URLs (`CLINOVA_DB_URL`, `CLINOVA_DATABASE_URL`, `CLINOVA_DB_CONNECTION_STRING`, `DATABASE_URL`, `POSTGRES_URL`, `SUPABASE_DB_URL`, `PGCONNECTIONSTRING`), `PGOPTIONS`, `PGREPLICATION`, or `NODE_TLS_REJECT_UNAUTHORIZED=0`. Connection identity is explicit, never supplied by ambient `PGHOST`/`PGUSER`/`PGPASSWORD` defaults.

### TLS and pool policy

For remote hosts, verify both certificate trust and the configured hostname/IP SAN. DNS names get SNI; IP literals do not. Without an explicit CA bundle, the Node TLS default trust configuration is used. Install only operator-approved trust roots; never use the public test certificates in `tests/fixtures/`. `require`, `prefer`, `verify-ca`, disabled verification and insecure retries are forbidden.

The private pool uses `application_name: clinova-safety-api`, `maxUses: 7500`, zero idle minimum and `allowExitOnIdle: false`. Runtime code exposes no pool or release method. Trusted future repository callbacks get only `withActor(actor, fn)` and its scoped query interface. They must await all queries and must not change session/transaction state, call platform/security-definer functions, perform external I/O or retain that interface. This is not an SQL firewall.

| Layer | Default ceiling |
|---|---|
| n8n HTTP request | 35 seconds; automatic retries disabled |
| Safety handler | 30 seconds |
| Service dependency / authenticated readiness | 8 seconds |
| Database operation, including acquisition/cleanup | 7 seconds; up to 500 ms reserved for rollback |
| Database statement / connect / lock | 5 / 5 / 2 seconds, clipped to remaining budget |
| Runtime shutdown | 10 seconds, then force remaining HTTP connections closed |

## 3. Assertion and HTTP contract

The seven-node route is:

`Telegram Trigger → Decode Incoming Update → Private Authorized Message? → Sign Actor Assertion → Call Phase 1 Safety API → Render Restricted Status → Send Phase 1 Safety Hold`.

The false IF branch goes directly to the restricted renderer. Signer failure stops before HTTP, with no unsigned fallback and no success reply.

Only an original `message` with explicit `chat.type: private`, an allowlisted sender, matching positive user/chat IDs, a valid message ID, string text of at most 1,000 JavaScript code units, and no voice/audio can be signed. Edits, channel posts, callbacks, captions without text, unsafe numeric IDs and unpaired surrogates cannot be signed. Numeric Telegram IDs are converted once, after positive `Number.isSafeInteger` checks. String IDs must already be canonical. Decoder static-data dedupe is an additional filter, not the security boundary.

Canonical HMAC input is the UTF-8 encoding of this expression:

```js
['clinova-actor-v1', userId, chatId, messageId, timestamp, text].join('\n')
```

User/chat IDs are 1–20 digits; message IDs are 1–30; timestamps are 1–12. All are strings starting with 1–9. Timestamp comes from `Math.floor(Date.now() / 1000)` **at decoding/signing**, not Telegram message time. Preserve exact text, including whitespace, Unicode and LF/CRLF; add no trailing delimiter. Neither side signs a JSON serialization. The backend rejects invalid UTF-8 and unpaired UTF-16 surrogates. HMAC-SHA256 uses the same UTF-8 key on both sides and lowercase 64-character hexadecimal output; never record the output.

`POST /v1/workflow/events` still takes the actor/message JSON shown in [Phase 1 integration](phase1-integration.md), with `Content-Type: application/json`, a 16 KiB body limit and Bearer authentication **plus**:

| Header | Generated expression |
|---|---|
| `X-Clinova-Actor-User` | `={{ $json.telegram_user_id }}` |
| `X-Clinova-Actor-Chat` | `={{ $json.chat_id }}` |
| `X-Clinova-Actor-Message` | `={{ $json.message_id }}` |
| `X-Clinova-Actor-Timestamp` | `={{ $json.assertion_timestamp }}` |
| `X-Clinova-Actor-Signature` | `={{ $json.actor_signature }}` |

Header names are case-insensitive; duplicate names, arrays, comma-joined values and noncanonical values fail. IDs in the body must be strings exactly matching the headers. Verification precedes every service call; the service independently enforces its allowlist and requires database readiness to return **exactly `true`** before touching a case. The status allowlist, commands and restricted renderer are unchanged.

### Failure mapping and probes

Errors use only `{ "version": 1, "status": "service_unavailable" }` or the `invalid_input` equivalent. Internal codes below never enter public responses. Status classes remain distinguishable, not detailed failure reasons.

| Failure | HTTP / status | Internal assertion code, where applicable |
|---|---|---|
| Missing/invalid Bearer token | 401 / `service_unavailable` | No assertion/service call |
| Missing assertion header | 401 / `service_unavailable` | `assertion_missing` |
| Malformed/duplicate assertion header | 401 / `service_unavailable` | `assertion_malformed` |
| Time outside inclusive ±skew | 401 / `service_unavailable` | `assertion_stale` |
| Invalid HMAC | 401 / `service_unavailable` | `assertion_invalid` |
| Live duplicate message | 401 / `service_unavailable` | `assertion_replay` |
| New key at replay capacity | 503 / `service_unavailable` | `assertion_capacity` |
| Canonical user/chat IDs differ | 400 / `invalid_input` | `actor_not_private` |
| Well-typed header/body IDs differ | 401 / `service_unavailable` | `assertion_body_mismatch` |
| Missing/non-string body fields or invalid/overlong text | 401 / `service_unavailable` | `assertion_body_invalid` |
| Bad JSON, invalid UTF-8, content type or body size | 400 / `invalid_input` | No assertion/service call |
| Service allowlist/command violation | 400 / `invalid_input` | Existing service behavior |
| Database, dependency, cleanup, timeout or unknown failure | 503 / `service_unavailable` | Closed internal classification only |
| Unrelated method/path | 404 / `service_unavailable` | No case operation |

`GET /health` is unauthenticated, database-free liveness. `GET /ready` requires the same Bearer token; only an exact-true database check returns `{ "status": "ok", "clinical_recommendations": "disabled" }` with HTTP 200. Missing/invalid token returns 401 before database work. Missing/nontrue/rejected/timed-out checks return 503. At most **two** checks are admitted concurrently; excess probes return 503 without queuing. A timed-out hook retains its slot until the underlying work settles. Success is never cached. Use a protected in-process HTTP client for authenticated probes, not a token-bearing shell argument or verbose HTTP log.

### Replay and retry limits

The process-local key is `<user_id>:<message_id>`, retained through `timestamp + skew`; it is purged only in a later second. Admission/check/insertion is synchronous. At 10,000 live entries, new messages fail 503; live duplicates still fail 401. Invalid signatures do not consume entries. Valid signatures consume their entry **even if the service fails or the response is lost**. Never free entries, reset the cache or automatically retry to get a success response. A fresh Telegram message is a new attempt, not an idempotent replay of an uncertain mutation; inspect the synthetic case status first. A fresh signature after expiry is outside the temporary uniqueness guarantee.

HMAC proves a trusted workflow's statement, not a native Telegram signature. A compromised backend/HMAC key, n8n instance, or editor able to use the credential can forge actors. Check webhook authentication and workflow/credential access separately. Multiple processes or restarts defeat this replay boundary.

## 4. Local database provisioning — operator only

> For the current local server, use [Local PostgreSQL with pgAdmin](local-postgresql.md) instead of the provisioning steps here. The authority rules, live-suite checks and negative cases below still apply.

The checked-in configuration specifies Postgres major 17, direct port 54322 and a disabled local pooler. Confirm the **running** database, port, version, stack identity and disposable-data scope before acting. Do not print `supabase status` secret output or inspect credential files for diagnostics. A configured value is not proof that that server is running.

Keep migration authority (`postgres` on local Supabase; a separate migrator elsewhere) out of the safety environment. Existing clinical migrations and their Auth/PostgREST roles are a separate system. Stage 1 makes no schema migration and grants no clinical/case-table access.

In an operator-approved, protected interactive SQL session on the disposable stack:

1. Inspect whether `clinova_runtime` already exists. If it does, inspect its identity, flags, memberships, ownership and effective privileges rather than recreating/resetting it.
2. If absent and provisioning is approved, create it without a password literal:

   ```sql
   CREATE ROLE clinova_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB
     NOCREATEROLE NOREPLICATION NOBYPASSRLS;
   GRANT CONNECT ON DATABASE postgres TO clinova_runtime;
   GRANT USAGE ON SCHEMA public TO clinova_runtime;
   ```

3. In interactive `psql`, run `\password clinova_runtime`. Enter a fresh password-manager value at its hidden prompts. Never use `ALTER ROLE ... PASSWORD '...'`, a connection URL, a shell password argument or a password in a migration. SQL-editor alternatives must use a protected credential form, not retained SQL text.
4. Inspect **effective** authority, not just explicit grants: database `CREATE`/`TEMPORARY`, schema `CREATE`, every application relation/column/sequence grant across non-system schemas, ownership and transitive membership. The runtime may have **no role membership**, including `NOINHERIT` memberships usable via `SET ROLE`. It must own no database, schema, application relation or function. Its session actor must be absent/empty.
5. `PUBLIC` normally grants database `TEMPORARY`. Removing it affects other users. Only after explicit approval of that impact on this disposable database may the operator use, for example, `REVOKE TEMPORARY ON DATABASE postgres FROM PUBLIC;`. Inspect direct grants too. Do not blanket-revoke grants, widen the runtime's permissions, grant clinical reads for readiness or change a shared schema automatically. Stop for an operator decision on any unexpected authority.
6. Confirm `CONNECT` and public-schema `USAGE`; deny relation `SELECT`/`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`REFERENCES`/`TRIGGER`, column grants and sequence `USAGE`/`SELECT`/`UPDATE`. Function `EXECUTE` is not blanket-denied; platform/security-definer functions are prohibited for runtime callbacks.

Readiness executes schema-qualified catalog/privilege checks in a read-only transaction, then rolls back. It is **not** a case-table/RLS test. It never creates persistent probe objects or changes privileges. `withActor` uses a bound `set_config('clinova.actor', $1, true)` and transaction-local timeouts; confirmed commit/rollback clears the actor. Failed BEGIN/commit/rollback, uncertain transport and local deadlines discard connections. A lost commit acknowledgement is not retried.

### Explicit local SQL verification

Inject only protected runtime-role configuration. Do not use management/API/pharmacist credentials. Then run from the repository root:

```sh
npm run test:postgres
```

This command **fails, not skips**, without configuration and refuses non-loopback targets. It uses only synthetic actor/case commands. Test-only pool access verifies same-connection actor clearing, SQL/timeouts, saturation/recovery, denied DDL/TEMP and relation DML/TRUNCATE, and recycling: `maxUses: 3`, `max: 1`, five read-only exchanges, exactly two new connections. Do not weaken that assertion if recycling fails. On 2026-11-08 this run passed 1/1 on the local stack (PostgreSQL 17.11); see the [verification record](phase1.5-stage1-verification.md).

Permission-denial attempts run in rollback-only transactions, including any unexpectedly successful DDL/TEMP/TRUNCATE attempt. An existing public application relation is required; the runner does not create one to pass. Run only on the approved disposable stack: transaction rollback is not permission to probe shared data or trigger side effects. The composed-runtime part uses public **test-only** signing values and a loopback ephemeral HTTP listener, not deployment credentials.

On a fresh schema-free stack that relation does not exist, and the suite fails closed with `postgres_live_existing_application_relation_required` **before** the relation-DML, recycling and composed-runtime checks. That is a missing fixture, not a privilege finding. To close the gate, the operator may create exactly one synthetic throwaway table in the disposable database with migration/owner access, grant nothing to `clinova_runtime`, and remove it afterwards. The runtime role must not create it. Example, run by the operator in a separate privileged session — **not** with runtime configuration and not through chat:

```sql
CREATE TABLE public.clinova_stage1_denial_probe (synthetic integer);
-- No GRANT to clinova_runtime. Confirm with:
SELECT has_table_privilege('clinova_runtime', 'public.clinova_stage1_denial_probe', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE');
```

Require `false`, rerun `npm run test:postgres`, then drop the probe. If the privileged session is unavailable, record the relation-DML, recycling and composed-runtime checks as blocked rather than passed. This fixture is test-only; it is not the case schema and authorizes no clinical migration.

For a local PowerShell session, the operator can enter the DB password without placing it in command history/arguments. Set the non-secret settings separately from the table, confirm the target, and run this **locally, not through chat**:

```powershell
$password = Read-Host 'Local runtime-role database password' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
try {
  $env:CLINOVA_DB_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  npm run test:postgres
} finally {
  Remove-Item Env:\CLINOVA_DB_PASSWORD -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  $password.Dispose()
}
```

Use a dedicated session with no pre-existing password setting, no debug tracing and no transcript. The child process necessarily has the password in memory; this is not a defense against a compromised OS/operator. For the running service, prefer the protected service manager/secret store. Report only exit status, fixed test/check names, pass counts and the safe version output; never share the environment.

### Separately approved negative cases

The operator performs privileged setup independently; the runner receives runtime credentials only. Restore baseline and rerun the positive suite after **each** case.

| Disposable-stack case | Startup expectation | Already-started server expectation |
|---|---|---|
| Wrong runtime password | Refuses to listen | Not an acceptance probe: password changes affect new connections, not already-authenticated pooled sessions. |
| Revoked public-schema USAGE | Refuses to listen | Authenticated `/ready` and fresh signed case request return 503, no case success. Account for `PUBLIC` USAGE when removing effective access. |
| Over-privileged runtime role | Refuses to listen | `/ready` and fresh signed case request return 503. |
| Privileged/transitive role membership | Refuses to listen | `/ready` and fresh signed case request return 503, even with `NOINHERIT`. |
| Database stopped before startup | Refuses to listen | Not applicable to that startup-refusal case; any separate post-start outage test needs its own operator approval. |

Keep `/health` database-free during degradation. No role mutation, database stop/reset, linked-cloud test or destructive action is implied by a passing offline suite.

## 5. Live Cloud capability and credential preflight

Record the actual Cloud version; do not infer it from locally installed n8n or upstream source. Confirm `n8n-nodes-base.crypto`, `typeVersion: 2`, credential type `crypto`, and its `Hmac Secret` / `hmacSecret` password field. Record support for both `saveManualExecutions: false` and `saveExecutionProgress: false`; the current generator writes both based on the operator's reported support. An unsupported required restriction is a blocker.

Use an isolated, unpublished probe with execution saving/progress disabled, no pins and no production credential. A minimal **non-secret capability** Code probe is:

```js
let crypto_available = false, hmac_sha256_available = false;
try {
  const crypto = require('crypto');
  crypto_available = typeof crypto.createHmac === 'function';
  const digest = crypto.createHmac('sha256', 'public capability probe')
    .update('public nonclinical input', 'utf8').digest();
  hmac_sha256_available = digest.length === 32;
  digest.fill(0);
} catch { /* capability booleans only */ }
return [{ json: { crypto_available, hmac_sha256_available } }];
```

That probe is **not the signer**, cannot access credentials, and does not prove credential-backed HMAC correctness. Separately test Crypto v2 using a disposable synthetic Crypto credential and an independently known HMAC test vector (for example, RFC 4231), comparing in transient memory and reporting only `credential_hmac_match: true/false`. Do not store a key/digest in the saved workflow or comparison node. If the verification cannot be performed without retaining sensitive outputs, stop and resolve the tooling gap rather than enabling retention.

Inspect a **normal workflow export** locally: credential references must contain only `{ id, name }`; no credential data, HMAC secret, signed/pinned items or saved outputs. Never use decrypted credential export. Delete disposable credentials/probe artifacts under the operator's control and confirm no retained execution payloads. Report version, capability/match/reference-only/retention/teardown booleans and a sanitized execution identifier if available. A capability report does not prove the later deployment's credential selection, export hygiene or Telegram delivery.

## 6. Build, import and publication

1. Complete [offline verification](phase1.5-stage1-verification.md), local SQL and operator negative checks. Start only the composed runtime with `npm run start:safety`, using protected configuration; `npm start` remains health-only. Startup must refuse to listen unless its database check is exactly true.
2. Generate an instance-specific **new** Cloud output using [Cloud setup](../n8n/docs/CLOUD_SETUP.md). Preserve every downloaded/current export and pre-existing output. The builder takes non-secret IDs/URL and credential references, never secret arguments. A placeholder Crypto credential is explicitly unconfigured, not deployable.
3. Generate the fresh real HMAC key in the password manager; configure the same printable characters in the protected backend and `Clinova Actor Assertion` Crypto credential. Select that credential on the signer only. Select Telegram on both Telegram nodes and Header Auth on HTTP, with its literal `Bearer ` prefix.
4. Import into an empty unpublished canvas. Verify exactly seven nodes, the true-branch signer, all five assertion headers, original JSON body, stopped signer errors, no automatic HTTP retry and unchanged restricted renderer. Confirm no credential data or pins and no successful/error/manual/progress execution persistence. Do **not** turn execution saving on for debugging signed requests.
5. Check HTTPS backend trust/reachability, authenticated `/ready`, matched allowlists, Telegram-to-n8n webhook authentication and restricted editor/credential access. Keep just one approved webhook owner per bot; another workflow or test listener can replace it. Saving/importing is not publishing and does not update an already imported workflow.
6. **Ask the operator for publication approval and wait.** Only then publish/activate the intended version and retire the old webhook owner under that approval. Do not revert to an unsigned version.
7. With synthetic data only, verify `/case_new` and same-case `check`: measure backend HTTP status plus validated structured status, and separately confirm the restricted Telegram reply. Workflow `success` alone is not delivery evidence. A missing signing credential must stop before HTTP. Denied/group/mismatched/voice/callback inputs must not call HTTP; backend 401/503 must never become a case-success reply.
8. Exercise decoder duplicate handling and a duplicate signed POST in an approved in-memory test, retaining neither headers nor signature. Record only booleans/counts/status classes and sanitized execution identifiers. Do not print raw node data or patient text. Keep the synthetic route unpublished/unavailable if any gate fails.

## 7. Outage, recovery and coordinated rotation

1. Pause/unpublish the synthetic route under operator control, prevent new signing and drain in-flight requests. Never disable database readiness or signature checks to obtain a success reply.
2. For database incidents, inspect fixed error codes and protected local role/TLS settings. Do not log driver errors, connection values, SQL parameters or request payloads; do not retry uncertain writes.
3. For signing-key rotation, generate a new independent key in the password manager, update the n8n Crypto credential and protected backend together, and restart only after both are ready. **One active key** is supported; there is no implicit old-key grace path. Bearer and database credentials have their own separate rotation lifecycle.
4. Treat any restart as loss of all temporary cases and replay entries. Before reopening, wait **strictly more than twice the configured skew** after the last possible old signing event (over 120 seconds at the default); a previously future-dated assertion can have that much remaining validity. Do not use cache resets as an availability workaround.
5. Recheck positive readiness, required failures, credential/export hygiene and an approved synthetic signing test. Seek publication approval again before reopening. Use fresh case/message identities; old state was not persisted.
6. If rollback is needed, keep the route unpublished/unavailable while restoring a compatible **signed, database-gated** version. Never restore an unsigned backend or broaden database privileges as a shortcut. Record observed outcomes and remaining blockers in the evidence record.
