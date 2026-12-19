# Stage 7 — Critic Review

- Date: 2026-11-05.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`.
- Target SHA-256: `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`.
- Active feature scope: 1–597. Reviewers read 598–822 only as implementation context.
- Preset: consolidated full review. This is a single independent audit per persona, not a claim of iterative convergence. No remediation or target edits occurred.
- Completion: **COMPLETE**. All three required reviewers completed, read their personas and all selected context, and returned the required finding fields. All 47 reading-list files were covered by each reviewer.
- Outcome: **revisions requested**. Ten raw findings (five Majors, five Nits) consolidate to nine items (five Majors, four Nits). The duplicate attribution finding retains the higher reported severity; the raw disagreement is preserved below.

## Reviewer completion

| Reviewer | Fresh foreground session | Standard | Raw result |
|---|---|---|---|
| `egm-design` | `ses_e5368b6d0ffe5gdAFWUAM9SdGI` | Bundled feature-spec standard | 2 Majors, 1 Nit; [full result and read/search audit](egm_review_sources/critic-design-result.md) |
| `egm-structural` | `ses_e5352f3c2ffeE6gdCQ5uKmXPHM` | Bundled feature-spec standard | 1 Major; [full result, heading map and read audit](egm_review_sources/critic-structural-result.md) |
| `egm-style` | `ses_e5332c7eeffeTu6yCUcsrqbwaZ` | Persona; no extra standard | 2 Majors, 4 Nits; [full result and read audit](egm_review_sources/critic-style-result.md) |

The first style attempt, `ses_e53497b6effea76MC3J28o13XW`, was interrupted and is not counted. It is retained in [the incomplete-attempt record](egm_review_sources/critic-style-interrupted-attempt1.md).

## Consolidated findings

### CR-01 — Major: Enforce the runtime's application-object privilege limits

**Scope:** 350–377. **Source:** `egm-design-1-1`.

The role checks do not explicitly reject unexpected grants on application objects. An accidental direct or `PUBLIC` TRUNCATE grant could pass the checklist even though TRUNCATE is prohibited. The existing clinical append-only trigger covers UPDATE/DELETE, not TRUNCATE; the reviewer did not claim an unwanted grant currently exists.

**Proposed action:** Define an effective application-object privilege policy for this schema-free foundation, including unwanted DML/TRUNCATE and privileged function execution. Check direct grants, `PUBLIC`, and reachable role authority; add negative startup/readiness tests. Do not solve this by granting clinical access or changing shared grants automatically. Any provisioning change remains an operator decision.

### CR-02 — Major: Protect readiness work before it reaches the database pool

**Scope:** 377–395, 439–466; clarified by 649. **Source:** `egm-design-1-2`.

The unauthenticated readiness endpoint performs role/catalog transactions in the same pool used by valid case requests. Pool size and per-operation deadlines do not bound incoming work or its queue.

**Proposed action:** Select an enforceable monitoring-access boundary and bounded admission policy. Reject unauthorized or excess work before acquisition. If probes are coalesced, do not allow an unbounded set of waiters or make stale readiness a success. Test bursts against a slow database, bounded queued work and recovery.

### CR-03 — Major: Remove unsupported personal attributions from alternatives, or link their decisions

**Scope:** 502, 511, 534, 542–543, 549, 569, 575, 591. **Sources:** `egm-design-1-3` (Nit), `egm-structural-1-1` (Major).

The technical alternatives and reasons are present. The issue is the feature-spec standard's requirement for decision links when a rejection is attributed to a maintainer. The narrative approval record has no qualifying links.

**Proposed action:** Keep the technical reasons and either supply the existing decision links or remove “by author” in those alternatives. Do not fabricate issue/PR evidence or erase the separate approval record. The structural reviewer treats this as a standard-compliance failure; the design reviewer treats it as a Nit. The higher severity is retained for traceability, not as a claim of runtime danger.

### CR-04 — Major: Describe HMAC as authentication of the workflow's statement

**Scope:** 28, 523. **Source:** `egm-style-1-1`; CALIBRATE.

“Proves who sent the update” overstates the guarantee already limited at line 252. HMAC binds the workflow-asserted actor/message identity; it is not an independent Telegram signature.

**Proposed action:** Use that narrower wording in the command-binding explanation while retaining exact-text signing and the workflow/credential-compromise limitation.

### CR-05 — Major: Distinguish the legacy clinical schema from active writes

**Scope:** 594. **Source:** `egm-style-1-2`; CALIBRATE.

The assertion that `clinical_queries` “already stores patient payloads” can be read as an active current-service write claim. Current safety cases remain in memory, and the supplied runtime evidence did not establish Supabase operations.

**Proposed action:** State that the table supports the disconnected clinical path and is not written by the current safety service. Preserve the no-dual-write decision without overstating observed execution.

### CR-06 — Nit: Describe startup's existing configuration accurately

**Scope:** 24. **Source:** `egm-style-1-3`; CALIBRATE.

Startup also reads listener host/port. Replace “only” token/allowlist with API authentication and listener settings, while retaining the absence of database configuration.

### CR-07 — Nit: Explain rejected credential types without unsupported generalizations

**Scope:** 549. **Source:** `egm-style-1-4`; CALIBRATE / DROP.

User JWTs do not inherently bypass RLS. Explain that Supabase API/JWT credentials do not meet this direct-Postgres login contract, distinguish service-role authority, and remove the unsupported “most likely to leak” claim. Keep the runtime's credential prohibition intact.

### CR-08 — Nit: State the SQL-function tradeoff without an unmeasured comparison

**Scope:** 534. **Source:** `egm-style-1-5`; CALIBRATE.

Explain that transition logic moves into SQL functions rather than asserting it is necessarily harder to test. This is separate from the attribution issue on the same line.

### CR-09 — Nit: Attach the capacity caveat to a concrete admission decision

**Scope:** 561. **Source:** `egm-style-1-6`; reviewer action DROP.

The style reviewer recommends removing the detached sentence that a pool cap is not an HTTP rate limiter. The design reviewer identifies the related, reachable readiness-capacity risk in CR-02.

**Synthesis:** Do not interpret deleting the sentence as fixing CR-02. Resolve the actual readiness/admission decision, then either relocate this explanation next to that policy or drop only the redundant sentence. This records the tension rather than silently accepting contradictory remedies.

## Traceability matrix

| Raw finding | Reported severity | Consolidated item |
|---|---|---|
| `egm-design-1-1` | Major | CR-01 |
| `egm-design-1-2` | Major | CR-02 |
| `egm-design-1-3` | Nit | CR-03 |
| `egm-structural-1-1` | Major | CR-03 |
| `egm-style-1-1` | Major | CR-04 |
| `egm-style-1-2` | Major | CR-05 |
| `egm-style-1-3` | Nit | CR-06 |
| `egm-style-1-4` | Nit | CR-07 |
| `egm-style-1-5` | Nit | CR-08 |
| `egm-style-1-6` | Nit | CR-09, coordinated with CR-02 |

## Limits and next stage

No target, source, dependency, workflow or database change was made. No Stage 1 test or live capability result was produced. The reviewers' proposed actions remain unapproved. Continue to Stage 8 with this saved report, the complete comprehension report and the required initial Zoom Out report. Actual Cloud signing, local database provisioning and publication remain separate gates.
