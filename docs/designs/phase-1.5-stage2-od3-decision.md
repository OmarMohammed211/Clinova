# OD-3 Decision Record — Confirmation-Credential Exposure

* **Decision:** OD-3 = **Option A** — the confirmation credential is withheld; nothing secret is sent to Telegram or written to n8n execution history
* **Sub-decision:** **A-plain** — no audit fingerprint, no `confirmation_secret`
* **Decided by:** Omar Mohammed
* **Date:** 2026-11-10
* **Status:** decided and applied to design revision 7 and matrix revision 2; **G1 closed 2026-11-10** (signature in §6), authorizing G2 only
* **Supersedes:** the "OD-3 remains open" statements in design revision 6 §8.3, §16.1, §16.2 and the matrix revision 1 rows `S2-CF-03`, `S2-CF-07`, `S2-OD-02`

## 1. Selected option and rationale

Option A withholds the credential. The `confirmation_required` response carries `case_id`, `revision` and `kind` and nothing else; the server verifies a confirmation against the stored pending tuple, not against a secret.

The rationale, in the order it matters:

1. **No exposure surface.** Under B1 and B2 the credential appears in the Telegram chat and in n8n execution history, which Stage 2 cannot redact (gap G-16). Under A there is nothing to redact.
2. **Recovery survives.** An uncertain commit on a staging command is recoverable: the retry returns the recorded `confirmation_required` outcome with revision and kind, and the actor confirms without a secret. B1 fails this property.
3. **The schema shrinks.** A removes a column and a co-variance check instead of adding a secret and a rotation procedure.
4. **Binding remains sound without a secret.** Because confirmation increments `revision` and is the only transition that clears `pending_*`, two different pending operations cannot exist at the same revision (§8.1). `(revision, kind)` is therefore a complete discriminator.

**Rejected: B1.** The credential is random and not derivable from the stored hash, and the receipt may not store it (P-10). A lost `confirmation_required` response would leave the actor unable to confirm and unable to restage, because a pending operation already exists. The design records B1 as incompatible with durable staging recovery; choosing it would have required a recovery mechanism that does not exist in Stage 2.

**Rejected: B2.** Recovery works, but the credential is exposed in the chat and in execution history for the life of the pending row, and rotating `confirmation_secret` invalidates every outstanding operation.

## 2. Sub-decision: A-plain

A-plain stores no fingerprint. A2 would add `pending_fingerprint = HMAC-SHA256(confirmation_secret, case_id ‖ revision ‖ kind ‖ pending_created_at)` for audit correlation.

A-plain is adopted because the audit row already carries `case_id`, `revision`, `change_kind`, `update_id` and `occurred_at`; A2 duplicates facts already present and pays for them with a new credential and a rotation procedure. A2 remains available by later decision, which would be a schema migration plus a credential decision, not a reinterpretation of this record.

Under A-plain, `case_audit.confirmation_fingerprint` is retained as a nullable column and is **always null**. It must not be populated. Retaining it avoids a second schema change and preserves the A2 path; populating it without an A2 decision would be a defect.

## 3. Exact effects

### 3.1 Schema (`case_store.cases`, §5.2)

- Remove the column `pending_token_hash`.
- Remove the check `((pending_kind is null) = (pending_token_hash is null))`.
- Retain the co-variance checks on `pending_kind`, `pending_payload`, `pending_revision` and `pending_created_at`, and the rule `pending_revision = revision`.
- No column is added. No new secret exists.
- `case_store.case_audit.confirmation_fingerprint` remains nullable and always null (§2).

### 3.2 Staging statement (§7.2 step 8)

```sql
update case_store.cases
   set pending_kind       = $3,
       pending_revision   = revision,
       pending_payload    = $4::jsonb,
       pending_created_at = now(),
       updated_at         = now()
 where case_id = $1
   and revision = $2
   and pending_kind is null
   and expires_at > clock_timestamp()
returning revision;
```

No credential is written. The duplicate-message pre-check and its savepoint recovery are unchanged.

### 3.3 Confirmation predicate (§8.5)

```sql
pending_kind = $kind and pending_revision = $revision
```

plus the existing `revision = $expected`, `pending_revision = $2` and `expires_at > clock_timestamp()` predicates. There is no credential comparison because there is no credential. §8.4's 128-bit, constant-time and no-plaintext-storage rules are satisfied vacuously — the credential does not exist — and are not deleted, so a future B-form would have to meet them.

### 3.4 Command grammar

`confirm <revision> <kind>`, where `<kind>` is one of the five pending kinds. The ingress parser keeps its three-part shape; `ID.test(parts[1])` is replaced by a revision-integer check and `parts[2]` becomes a kind allowlist. The reply template no longer renders a token.

### 3.5 API validation (`src/api/server.js`, §11.1)

- `validResult` accepts `confirmation_required` **without** `confirmation_token`.
- A `confirmation_token` present on `confirmation_required` is rejected as an invalid envelope, so a partial deployment cannot leak a stale token.
- No other status or key changes. `rate_limited` and `retry_after` are unaffected.

### 3.6 Envelope

`{version, status:"confirmation_required", case_id, revision, kind}` — five keys in total: `version`, `status`, and the three payload keys `case_id`, `revision` and `kind`. No token key exists.

### 3.7 Recovery (§8.7)

An uncertain commit on a staging command is recovered by a same-identity retry: the completed receipt returns `confirmation_required` with revision and kind, and the actor confirms without a second mutation. This is the property that decided A.

### 3.8 Audit

No fingerprint is written. `change_kind`, `outcome` and `reason_code` are unchanged. A confirmation is still recorded as `message_confirmed`, `resolution_confirmed` or `reconciliation_confirmed` with `revision_before`/`revision_after`.

### 3.9 Credentials and operations

- No `confirmation_secret` is provisioned or rotated. The `confirmation_secret` row in §15.4 applies to B2 only and is now inactive.
- The HMAC signing key, runtime DB password, purge credential and bearer token are unchanged.

### 3.10 Threat model and residual risks

- **T-06 (credential theft)** is eliminated for A-plain: there is no credential in the chat or in execution history.
- **RR-5 (credential exposure under B1/B2)** is closed.
- **RR-1** (runtime credential can impersonate any actor) and **RR-2** (owner can rewrite audit) are unaffected and remain in the register.

### 3.11 Tests and matrix

- `S2-T-N05` (no credential in the confirmation command) becomes mandatory.
- `S2-T-A04` asserts a tokenless `confirmation_required` is accepted **and** that a present token is rejected.
- `S2-T-H02` continues to scan logs and envelopes for credential-shaped values; under A a hit is a defect.
- Rows re-issued: `S2-CF-02`, `S2-CF-03`, `S2-CF-04`, `S2-CF-07`, `S2-OD-02`. Exact text in §5.

## 4. Supersession table

| Frozen text (revision 6 / matrix revision 1) | Under this decision |
|---|---|
| "The sketch shows the Option B column shape" (§5.2) | The sketch has no credential column |
| `pending_token_hash bytea check (…)` (§5.2) | Removed |
| `((pending_kind is null) = (pending_token_hash is null))` (§5.2) | Removed; other co-variance checks remain |
| `pending_token_hash = $4, -- null under Option A` (§7.2) | Line removed; payload becomes `$4` |
| "OD-3 … still open", "It is not selected" (§8.3) | Decided: A |
| "Every decision below is unresolved" (§16.1) | True for all but OD-3 |
| OD-3 row in the open-decision register (§16.2) | Decided row, no blocking gate |
| `S2-OD-02` "OD-3 is not selected" (§16.5) | Decided as A |
| Matrix `S2-CF-03` `blocked` | `review` |
| Matrix `S2-CF-07` `blocked` | `test` |
| Matrix `S2-OD-02` `blocked` | `review` |
| Matrix `S2-CF-02` "binds … kind and the server-stored payload" | Binds actor, case, revision, kind and the stored payload; no credential predicate |
| Matrix `S2-CF-04` "128-bit, constant-time …" | No credential exists; rules hold vacuously and are retained for a future B-form |

## 5. Re-issued matrix rows (applied in matrix revision 2)

| ID | Re-issued requirement | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-CF-02 | Confirmation binds actor, case, revision, kind and the server-stored payload; under A there is no credential predicate | §8.2, §8.5 | S2-T-C04; attempt each mismatch and assert refusal; assert the applied payload equals the stored one | E3 | G5 | test |
| S2-CF-03 | OD-3 decided as A on 2026-11-10; credential withheld; B1 recorded as incompatible with durable staging recovery | §8.3 | Review this record; assert no credential field exists in the envelope, schema or grammar | — | G1 | review |
| S2-CF-04 | Under A no credential is generated, transmitted, stored or compared; the 128-bit, constant-time and no-plaintext rules are retained for a future B-form | §8.4 | S2-T-H02 scanning captured envelopes and logs; S2-T-N05; a credential-shaped value anywhere is a defect | E1, E6 | G5, G7 | test |
| S2-CF-07 | Staging recovery after an uncertain commit holds: a same-identity retry returns revision and kind, and confirmation needs no secret | §8.7 | S2-T-F02 applied to a staging command; assert the retry returns `confirmation_required` with revision and kind | E4 | G5 | test |
| S2-OD-02 | OD-3 is decided as A (A-plain); the record states the rationale, the blast radius and B1's incompatibility; no silent default selected it | §16.2, §16.3 | Review this record and the supersession table | — | G1 | review |

## 6. G1 closure

**Signed. G1 is closed as of 2026-11-10.**

```
G1 — DESIGN FREEZE AND DECISION CLOSURE

Design:  docs/designs/phase-1.5-stage2-persistent-case-storage.md  revision 7
Matrix:  docs/designs/phase-1.5-stage2-acceptance-matrix.md        revision 2
OD-3:    Option A (A-plain), decided 2026-11-10 by Omar Mohammed
Delta:   design §5.2, §5.5, §7.2, §8.3, §9.4, §11.1, §12.6, §16.1-16.2, §16.5
         matrix rows S2-CF-02, S2-CF-03, S2-CF-04, S2-CF-07, S2-OD-02 and §21 counts

G1 status:        CLOSED — signed 2026-11-10 by the operator
G2 authorized:    Yes — G2 only
Implementation:   Not authorized
```

| Signature | Value |
|---|---|
| Signed by | Operator |
| Date | 2026-11-10 |
| Act | Accepted the revision 7 / revision 2 delta and closed G1 |
| Basis | The author's report. The operator **did not independently verify the files or their hashes** before signing |
| Scope | G2 only — schema, roles and policies migration against a disposable database |

Closing G1 authorizes **G2 only**: the schema, roles and policies migration against a disposable database. It does not authorize G5 repository work, G4 ingress changes, any deployment, or any clinical use.

## 7. What this record does not authorize

No application code, migration, workflow edit, dependency, credential, database change, deployment, linked-cloud access or Git commit. The design and matrix revisions are documentation. G1 is closed and authorizes **G2 only**; G4, G5, G7, G8 and every deployment remain unauthorized until their own gates open, and no clinical use is authorized at any gate.

## 8. Provenance

| Artifact | Revision | SHA-256 at issue |
|---|---|---|
| Design | 7 | `CF362D271AAA8F95ED8CE20ED4AEDF80C8EBDEF54CAC890B6A5A382EA82B7CE4` |
| Matrix | 2 | `341A870DA2DDB86AD5C7C2BD748A614B3E2E9186B60FEBCD5A3E3D6126355B69` |
| Superseded design | 6 | `FE4C695C406BB777096796C79889F90B25AEEA628B5399932C2B3B3152D3FF18` (bytes preserved at `egm_stage2_design/frozen-rev6/design-r6.md`) |
| Superseded matrix | 1 | `0D42E133CFC0EFD684B678E13B2DB454B740F0C0D18AEBBCE59B88B98C8710A3` (bytes preserved at `egm_stage2_design/frozen-rev6/matrix-r1.md`) |

Both current hashes were computed by the author after the delta was applied and recorded in `phase-1.5-stage2-design-freeze.md` §1. They are independently unverified, like the pair they replace.
