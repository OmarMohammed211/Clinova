# Gate G2 report: schema, roles and policies

**Date:** 2026-12-29. **Status: accepted by the operator on 2026-12-29.** G3 is not authorized.

Built against [design revision 8](../designs/phase-1.5-stage2-persistent-case-storage-rev8.md) and [matrix revision 3](../designs/phase-1.5-stage2-acceptance-matrix-rev3.md). Synthetic data only. This is not a production-readiness or clinical claim.

## What was built

| File | Purpose |
|---|---|
| `supabase/migrations/20261229000300_case_store.sql` | Schema, six tables, constraints, purge function, grants and row security |
| `db/case-store/roles.sql` | Operator step: creates the owner and purge roles. Neither can log in |
| `db/case-store/apply.mjs` | Guarded apply step, for throwaway databases only |
| `tests/database/case-store-live.mjs` | Live tests. Builds its own server and deletes it |
| [`docs/evidence/g2/catalog.txt`](../evidence/g2/catalog.txt) | Permissions, roles and row security as PostgreSQL reports them |

Run it with `node --test tests/database/case-store-live.mjs`; since G3, `npm run test:case-store` runs all suites. To write the evidence file again, set `G2_EVIDENCE=docs/evidence/g2` first.

## Exit evidence

| Required by design §14.3 | Result |
|---|---|
| Server version | PostgreSQL 18.6 (180006) |
| Guard | Refuses a wrong name, and a server holding `clinova_dev`, before any change |
| Migration applies from empty | Pass. Refuses missing or unsafe roles and leaves nothing behind. A second run changes nothing |
| Isolation proof (§5.1) | Pass, all five parts |
| Every permission, for every role | Exactly the 31 expected entries |
| Role properties, `\dp`, `\df+` | In the evidence file |
| Two existing migrations | Unchanged since `1980817` |

| Command | Result |
|---|---|
| `npm run test:case-store` | 22 passed, 0 failed, 0 skipped, exit 0 |
| `npm test` | 191 passed, 0 failed, 0 skipped, exit 0 |
| `n8n/build`: `harness.mjs`, `wrapcheck.mjs`, `validate-workflow.mjs` | Exit 0 each |

**The tests can fail.** Six faults were put into the migration one at a time, and each was caught: row security not forced; anyone may purge; the missing pending check (DCR-01); the service may change expiry; a shorter purge limit; a receipt key that is not deferred. The migration was then restored.

## What G2 does not show

The operator accepted the gate, not individual matrix rows, so none is marked accepted. These G2 rows also need evidence from later gates:

| Row | Still needed |
|---|---|
| S2-DB-02, S2-DB-03 | Random command sequences, and two confirmations at the same time (G3, G5) |
| S2-ID-01 | The service's answer to a conflicting repeat (G5) |
| S2-CF-01 | Two staged changes at the same time (G5) |
| S2-AU-04, S2-AU-05, S2-RT-01 | Application checks: reason codes, log scrubbing, time limits (G5) |
| S2-AU-01, S2-SEC-01, S2-SEC-03, S2-SEC-07 | The readiness check (G6) |

- The statements ran from the test, not from the service. No repository code exists yet.
- Nothing was run on the operator's own server.
- Only the author has checked this work.

## Notes for later gates

1. **Do not apply this migration to `clinova_dev` before G6.** The current readiness check requires zero table permissions, so the API would refuse to start.
2. **G6:** `has_sequence_privilege` raises an error on anything that is not a sequence, and PostgreSQL may call it before filtering. The current readiness check already guards against this with `CASE`; keep that.
3. **Real use later:** the login that runs the purge needs `grant clinova_purge to <login> with inherit false, set true`.

## Undo

The throwaway server is deleted at the end of every run. To undo the code, revert the commit.
