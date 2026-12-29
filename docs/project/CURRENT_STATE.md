# CLINOVA current state

**Observed:** 2026-12-29, after the Phase 2 corrections, branch `arena/c724e3ea-clinova`. Update this file as findings change; the [master plan](../CLINOVA_Master_Rebuild_Plan.md) stays stable.

**Boundary:** synthetic data only. Clinical recommendations are disabled. Nothing here establishes clinical validity or production readiness.

## Baseline decision

The operator approved the Phase 0 baseline on 2026-12-29, together with this choice:

- **Chosen:** keep the frozen Stage 2 design (revision 7, matrix revision 2), including OD-3 Option A: no confirmation token. *Replaced on 2026-12-29 by design revision 8 and matrix revision 3, which keep OD-3.* The master plan is the overall roadmap; the [eight Stage 2 gates](../designs/phase-1.5-stage2-design-freeze.md) govern how persistence is built.
- **Rejected:** reopening the design to follow the master plan's Phase 5 summary, which describes earlier drafts (hashed tokens, five tables). That would need a new revision and sign-off.
- **Security effect:** no confirmation credential is generated, sent or stored once Stage 2 is built. Today's in-memory service still uses plaintext tokens.
- **Not authorized by this approval:** migrations, role or grant changes, workflow publication, deployment, or any gate beyond those already recorded.

## What exists

| Area | State |
|---|---|
| Stage 1 signed ingress and Postgres foundation | Implemented; operator accepted 2026-11-08. Reviewed in [Phase 2](PHASE2_STAGE1_REVIEW.md), which extended the readiness check. `supabase`, `package.json` and the canonical workflow are unchanged since `e9bc684` |
| Safety API and case commands | Working; cases and replay history are in memory and lost on restart |
| Renal estimates, RxNorm, OpenFDA/DailyMed search | Implemented; tested with mocks, not clinically validated |
| Interaction engine | Logic only; no data source configured |
| OpenAI extraction adapter | Present, not connected |
| Clinical database migrations | Written; not used by the safety API. Run unchanged on local PostgreSQL, except for the pgvector line |
| Local PostgreSQL setup | Built and tested on a disposable 18.6 server; not yet run on the operator's server. See the [guide](../local-postgresql.md) and [decision](../decisions/2026-12-29-local-postgresql.md) |
| Persistent cases (Stage 2) | Design revision 8 and matrix revision 3 approved 2026-12-29. G1 closed again the same day. G2 (schema, roles, policies) is [built and tested](G2_REPORT.md) on a throwaway server, and accepted. No service code uses it |

## Evidence

Run on Windows, Node 24.20.0, npm 11.19.0.

| Command | Result | What it does not prove |
|---|---|---|
| `npm test` | 191 passed. 0 failed, 0 skipped, exit 0 | Live PostgreSQL permissions, live providers |
| `n8n/build`: `node harness.mjs` | 28 passed, exit 0 | Execution inside n8n |
| `n8n/build`: `node wrapcheck.mjs` | 43 snippets compile, exit 0 | Behaviour |
| `n8n/build`: `node validate-workflow.mjs` | Pass, exit 0 | Cloud configuration |
| `npm run test:postgres` | 1 passed, exit 0, on a disposable PostgreSQL 18.6 set up by `db/local/setup.sql` | The operator's own server, Cloud, case persistence |
| `db/local/verify.sql` | Pass on the same disposable server | The operator's own server |
| `npm run test:case-store` | 45 of 49 pass, 4 known gaps, exit 0, on throwaway PostgreSQL 18.6 servers | The operator's own server; the service itself |
| `npm run test:case-store:broken` | 8 of 8 deliberate faults caught, exit 0 | Test families U, N and A, which need later code |
| `npm audit --omit=dev` | 0 vulnerabilities | Unpublished vulnerabilities |

**Historical only, not re-run:** live SQL 1/1 and operator negatives 15/15 on PostgreSQL 17.11; Cloud publication and Telegram delivery (operator-reported). See the [Stage 1 record](../phase1.5-stage1-verification.md).

## Differences from the master plan

| Plan | Observed |
|---|---|
| HEAD `e9bc684` | Later commits on this branch add documents, local PostgreSQL files, tests and the Phase 2 readiness fix |
| Recorded file hashes | 10 of 12 checked match. The Stage 1 design differs only in its status line (Proposed to Accepted); `.gitignore` gained entries |
| Stage 2 drafts are unapproved | Revision 7 approved and G1 signed 2026-11-10; revision 8 approved 2026-12-29. Hashes match the freeze record |
| Hashed confirmation tokens | No token (OD-3) |
| Five case tables | Six, including `denial_counters` |

## Open items

1. The full live SQL suite now passes against the current readiness query on a disposable PostgreSQL 18.6. It still has to run on the operator's server. The November negative cases have not been repeated on version 18.
2. Signed Cloud failure paths and preflight teardown have no recorded evidence.
3. The readiness check covers `auth` but skips the other Supabase-internal schemas, and does not check rights to run functions. Gate G6 covers those schemas.
4. The readiness check requires zero table privileges, so case-table grants stop the API from starting until gate G6 replaces it.
5. A lost confirmation token blocks changes to that case until it expires; no command cancels a pending change. Revision 8 designs one; it is not built.
6. `supabase/.temp` links this checkout to a cloud project. Confirm the target before any Supabase CLI command, and use local-only commands for G2.
7. The PostgreSQL 18 service on port 5432 is the new local target. It listens on all network interfaces; the guide has an optional step to limit it.
8. [G3](G3_REPORT.md) is accepted. It found a design defect (the refusal of a 21st case) that needs a signed revision before G5 (option A chosen: refuse without a receipt), and three gaps in `src/db` for G5 to fix. Do not apply its migration to `clinova_dev` before G6: the API would refuse to start.
9. `main` holds only the initial commit. No CI exists.

## Next steps

1. Phase 1: done. The [safety contract](SAFETY_CONTRACT_DRAFT.md) was approved on 2026-12-29.
2. Phase 2: [review](PHASE2_STAGE1_REVIEW.md) and corrections done. The operator accepted the Stage 1 baseline on 2026-12-29, at `0a19440`.
3. Phase 4: the operator runs the [local PostgreSQL guide](../local-postgresql.md), including both live checks.
4. Phases 5 and 6: G2 is accepted. G3 is accepted. Next, sign the revision for the 21st case, then authorize G4.
5. Phase 3: n8n Cloud preflight, required before G4.
