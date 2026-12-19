# Stage 7 — Independent style reviewer result

- Reviewer: `egm-style`; fresh foreground session `ses_e5332c7eeffeTu6yCUcsrqbwaZ`.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`.
- Active scope: 1–597; full target read through 822 for context.
- Standard: persona only; no additional style standard.
- Result: **COMPLETE — two Majors, four Nits**.
- The interrupted first attempt is not counted. This result came from a fresh child session.

## Findings

### egm-style-1-1 — Major: Calibrate the sender-identity claim

**Scope:** 28, 523. **Action:** CALIBRATE.

“Proves who sent the update” overstates the identity guarantee. HMAC authenticates the trusted workflow's assertion, not the Telegram sender independently—as line 252 explains. Use “binds the workflow-asserted actor and message identity, but not the command text.”

### egm-style-1-2 — Major: Calibrate the active clinical-storage claim

**Scope:** 594. **Action:** CALIBRATE.

“Already stores patient payloads” implies an active database-writing path. The current safety service uses memory; clinical logging belongs to the disconnected legacy workflow, and the runtime report establishes no Supabase operations. Say that `clinical_queries` supports the legacy clinical schema and is not written by the current safety service.

### egm-style-1-3 — Nit: Describe all existing startup settings

**Scope:** 24. **Action:** CALIBRATE.

Startup does not read “only” the token and allowlist: `src/api/start.js:3–6` also reads host and port. Replace this with “Startup loads API authentication and listener settings, but no database configuration.”

### egm-style-1-4 — Nit: Separate credential incompatibility from privilege and leak claims

**Scope:** 549. **Action:** CALIBRATE / DROP.

A JWT does not inherently bypass RLS or confer excessive authority; the existing PostgREST adapter accepts authenticated-user JWTs. Calibrate the first sentence to the credential-type mismatch with direct PostgreSQL login. Drop the unsupported claim that these credentials are “most likely to leak.”

### egm-style-1-5 — Nit: State the SQL transition-logic tradeoff directly

**Scope:** 534. **Action:** CALIBRATE.

“Makes the state machine harder to test” is an unsupported comparative judgment. State the concrete tradeoff: transition logic would reside in SQL functions rather than backend-controlled transactions.

### egm-style-1-6 — Nit: Remove the detached rate-limiter caveat

**Scope:** 561, final sentence. **Action:** DROP.

“A connection cap alone is not an HTTP rate limiter” supplies no concrete in-scope operator decision. Remove this detached caveat; retain the preceding connection-budget and timeout rationale.

## Completion/read audit

**COMPLETE.** Bundled persona read at 1–67; target read through 822, with findings restricted to 1–597. No additional style standard supplied.

Reading list read at 1–47. All 47 required files reached EOF. Coverage uses `D:/Clinova/egm_review_sources/reading-list.txt` entry numbers; each range starts at line 1:

```text
01–12 endpoints: 18, 36, 23, 63, 149, 9, 7, 111, 27, 234, 136, 235
13–24 endpoints: 5153, 273, 119, 225, 851, 26, 34, 33, 54, 32, 131, 32
25–36 endpoints: 9, 70, 49, 63, 130, 88, 90, 91, 96, 35, 15, 416
37–47 endpoints: 20, 239, 244, 253, 150, 888, 71, 162, 60, 59, 994
```

Clipped export lines were recovered using the supplied lossless companions. No required file was inaccessible. No files changed, code/tests executed, or prior reviewer findings retrieved.
