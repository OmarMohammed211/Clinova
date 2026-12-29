# Phase 2: Stage 1 foundation review

**Date:** 2026-12-29. **Reviewed commit:** `e4357a9`, branch `arena/c724e3ea-clinova`. **Status:** corrections done on the operator's approval; baseline accepted by the operator on 2026-12-29, closing Phase 2 (at `0a19440`, which includes the corrections). The sections below describe `e4357a9`, before the corrections. Acceptance means only that the Stage 1 baseline, with the recorded differences and corrections, is accepted as the Phase 2 result. It does not mean the system is ready for production or clinical use, and it does not authorize any migration or n8n publishing.

**Boundary:** synthetic data only. Clinical recommendations are disabled. Nothing here establishes clinical validity or production readiness. This review was done by the same assistant that worked on the repository. It is not an independent review.

## Corrections made

| Difference | What changed | Proof |
|---|---|---|
| D-01 | `src/db/postgres.js` now checks the `auth` schema and `MAINTAIN` | On a disposable PostgreSQL 18.6 server: normal setup accepted, six extra permissions each refused, `npm run test:postgres` 1 passed, exit 0. Server deleted |
| D-02 | LOCAL-04 now tries 13 extra permissions against the real query | It failed on the old code. All seven switched-off variants are now caught, and so is undoing either part of the D-01 fix |
| D-03, D-04 | The listed documents and the README were corrected | Read against the code |

`npm test` after the corrections: 191 passed, 0 failed, 0 skipped, exit 0. The new cases are inside LOCAL-04, so the count is unchanged.

**Limits of the fix:** the check needs PostgreSQL 17 or newer. On an older version the API refuses to start. It was not tested against Supabase, whose own `auth` permissions could make the check refuse. Rights to run functions are still not checked, by design. Add `MAINTAIN` to the planned Stage 2 revision.

## Result at `e4357a9`

The Stage 1 code matches its design, with one known exception in the database permission check (D-01).

- **C-01 holds.** `/ready` is protected before any database work, and its tests catch each control being broken.
- **C-02 holds only in part.** The check refuses every ordinary extra permission tried. It misses permissions in the `auth` schema and one newer PostgreSQL permission. Its tests also do not notice when parts of the check are switched off.
- **Six documents have outdated or overstated text.** The README has no false statement, but it leaves things out.

**Recommendation:** accept the baseline after the corrections below. None needs a migration, a permission change or a change to the frozen Stage 2 design.

## Current checks

Windows, Node 24.20.0. All were run on 2026-12-29.

| Command | Result | What it does not prove |
|---|---|---|
| `npm test` | 191 passed, 0 failed, 0 skipped, exit 0 | Permissions on a real server, n8n Cloud, live providers |
| `n8n/build`: `node harness.mjs` | 28 passed, exit 0 | Running inside n8n |
| `n8n/build`: `node wrapcheck.mjs` | 43 snippets compile, exit 0 | Behaviour |
| `node n8n/build/validate-workflow.mjs` | Pass, exit 0 | Cloud configuration |
| `npm audit --omit=dev` | 0 vulnerabilities | Unpublished vulnerabilities |

`harness.mjs` reads files from the current folder, so it fails with "unknown snippet key" when run from the project root. The documents correctly say to run it from `n8n/build`.

**Unchanged since Stage 1 was accepted (`e9bc684`):** everything under `src/`, `supabase/`, `package.json` and the workflow builder. The hashes of `n8n/clinova-workflow.json`, `package.json` and `package-lock.json` match the [Stage 1 record](../phase1.5-stage1-verification.md).

**Not run in this review:** `npm run test:postgres`. It passed earlier the same day on a disposable PostgreSQL 18.6 server, and `src` has not changed since.

## C-01: protecting `/ready`

| Rule | Code | Test | With the control broken |
|---|---|---|---|
| Bearer token checked before database work | `src/api/server.js:54` | API-S1-05 | Test fails |
| At most two checks at once, no queue | `src/api/server.js:55` | API-S1-05, API-S1-06 | Tests fail |
| A timed-out check keeps its slot until it finishes | `src/api/server.js:57-60` | API-S1-06 | Tests fail |
| Only exactly `true` counts as ready | `src/api/server.js:64`, `src/api/runtime.js:50`, `src/api/workflow-service.js:59` | API-S1-04, API-S1-06, RUNTIME-02 | Test fails (tried in the service) |
| `/health` never uses the database | `src/api/server.js:52` | API-S1-05 | Not tried |

The review log promised burst and slow-database tests. API-S1-05 and API-S1-06 cover both, with a simulated database. The limit applies to one process, as designed.

## C-02: checking database permissions

I ran the real check from `src/db/postgres.js` against the project's own local setup in PGlite (PostgreSQL 18.6), adding one permission at a time to `clinova_runtime`.

| Extra permission | API readiness check | `db/local/verify.sql` |
|---|---|---|
| Table read, directly | Refused | Not checked separately |
| Table truncate, through `PUBLIC` | Refused | Not checked separately |
| One column only, in `public` or another schema | Refused | Not checked separately |
| Sequence use | Refused | Not checked separately |
| Membership of another role | Refused | Refused (LOCAL-03) |
| Creating objects in `public` | Refused | Not checked separately |
| Temporary tables, through `PUBLIC` | Refused | Refused (LOCAL-03) |
| Owning a table | Refused | Not checked separately |
| **Reading `auth.users`** | **Accepted** | Refused |
| **Changing `auth.users`** | **Accepted** | Not checked separately |
| **Creating objects in `auth`** | **Accepted** | Refused |
| **`MAINTAIN` on a clinical table** | **Accepted** | Refused |
| Running the drug approval function | Accepted, by design | Refused |

**None of these permissions is granted by the project's setup.** The gap is that the API would not notice if someone added one. `verify.sql` does notice, but only when someone runs it.

The approval function is accepted because the design does not check function permissions. The function also refuses callers without the pharmacist role.

### Test strength

I switched off one part of the check at a time and ran `postgres.test.js` and `local-setup.test.js`. **All seven changes went unnoticed (17 of 17 tests passed):** table, column, sequence, membership, table ownership, schema creation, and database creation or temporary tables.

Most of these tests supply made-up answers from the database. Only LOCAL-04 runs the real query with a real extra permission, and it tries just one. That one is caught by both the table and the column check, so either can be missing.

## Design to code

Line numbers are at `e4357a9`. Test IDs are defined in the test files and indexed in the [safety contract](SAFETY_CONTRACT_DRAFT.md).

| Design rule | Code | Tests | State |
|---|---|---|---|
| Signed text has six fields in a fixed order, with exact message text | `src/security/actor-assertion.js:76-81`; `n8n/build/s01_route_incoming.js:115-118` | ASSERT-01, ASSERT-02 | Matches |
| Strict number formats; duplicate headers refused | `src/security/actor-assertion.js:3-6, 106-116`; `src/api/server.js:73-79` | ASSERT-03, API-S1-02 | Matches |
| Private chat only; request body must match the headers | `src/security/actor-assertion.js:117, 122-127` | ASSERT-04, API-S1-02 | Matches |
| Signing time within the allowed window (60 seconds by default) | `src/security/actor-assertion.js:118-121` | ASSERT-05 | Matches; test fails when broken |
| Constant-time signature comparison | `src/security/actor-assertion.js:129-131` | ASSERT-01; the timing itself is by inspection | Matches |
| Replays refused; a full store refuses new messages and never evicts | `src/security/actor-assertion.js:83-98, 132-135` | ASSERT-06, ASSERT-07, API-S1-03 | Matches; tests fail when broken |
| Bearer token, then body, then signature, then service | `src/api/server.js:69-85` | API-S1-01 | Matches |
| Allowlist checked before readiness or case work | `src/api/workflow-service.js:56-59` | API-S1-09, API-S1-04 | Matches |
| Error responses give no reason and no secret | `src/api/server.js:90-94` | API-S1-07 | Matches |
| Separate database settings; no URLs or platform credentials | `src/db/config.js:27-64` | DB-CONFIG-01 to 04 | Matches |
| Remote connections verify certificate and host name | `src/db/config.js:65-86` | DB-CONFIG-05, TLS suite | Matches |
| Limited private pool (5 by default), recycled after 7,500 uses | `src/db/postgres.js:97-109` | PG-01; PG-LIVE for recycling | Matches |
| Exact role properties and no extra permissions | `src/db/postgres.js:26-78` | PG-02 to PG-04, LOCAL-04 | **Differs: D-01. Weak tests: D-02** |
| Actor set only inside the transaction, then cleared | `src/db/postgres.js:195-223` | PG-05; PG-LIVE | Matches |
| Uncertain connections destroyed; no commit retry | `src/db/postgres.js:216-237` | PG-07 to PG-10, PG-12 | Matches |
| Startup listens only after readiness; shutdown has a time limit | `src/api/runtime.js:53-103`; `src/api/start.js` | RUNTIME-01 to 08 | Matches |
| Seven-node workflow; signer stops on error; no automatic retry | `n8n/build/generator.mjs:19-73` | P1-19, P1-25, API-09, API-19 | Matches |
| Cloud export copies only credential IDs and names | `n8n/build/cloud-export.mjs:19-66, 111-129` | `tests/n8n-cloud.test.js` | Matches offline; Cloud is operator-reported |

**Replay limit:** used messages are remembered in one process's memory. A restart or a second process forgets them. This is the approved Stage 1 limit, and Stage 2 replaces it.

## The 22 review findings

The [resolution log](../../egm_review_sources/stage1-review-resolution-log.md) shows that the design text was updated. This table shows what exists now.

| Finding | Now |
|---|---|
| C-01 | Implemented and tested |
| C-02 | **Partly implemented: D-01, D-02** |
| C-03 signing time source | Implemented; ASSERT-02 |
| C-04 error privacy | Implemented; API-S1-07 |
| C-05 invalid body mapping | Implemented; ASSERT-04 |
| C-06 reserved role names | Implemented; DB-CONFIG-03. Screens names only and does not prove identity, as designed |
| C-10 no role membership | Implemented. Test does not detect its removal: D-02 |
| C-12 actor format in `withActor` | Implemented; PG-05 |
| C-14 wrong-password case | Operator-reported in November on version 17.11 |
| C-18 capacity note | Settled by C-01 |
| C-19 no saved executions | In the generated workflow and tested; Cloud behaviour is operator-reported |
| C-20 connection recycling | PG-LIVE passed on 18.6 earlier on 2026-12-29 |
| C-21 placeholder credentials | Implemented; Cloud export tests |
| C-22 repeated-update test | Implemented; Cloud decoder test |
| C-07, C-08, C-09, C-11, C-13, C-15, C-16, C-17 | Wording only. No code needed |

## Differences found

| ID | Difference | Why it matters | Proposed fix |
|---|---|---|---|
| D-01 | The readiness check skips the `auth` schema and does not look for `MAINTAIN`. The design says every user-defined schema | On Supabase, `auth` belonged to the platform. On your local server it is the project's own table linking logins to people. A stray permission there would go unnoticed at startup. The skipped schemas were a known limit; `MAINTAIN` is new here | Remove `auth` from the skipped list and add `MAINTAIN` |
| D-02 | Tests do not notice when parts of the permission check are removed | A later edit could weaken the check and still pass | Extend LOCAL-04 to try each permission in the C-02 table |
| D-03 | Documents are outdated or overstated | See the next table | Edit them |
| D-04 | The [Phase 1 report](PHASE1_COMPLETION_REPORT.md) lists the API's 30-second limit as conflicting with a 10-second one | **My mistake.** The 10 seconds covers receiving a request; the 30 covers handling it. A 45-second handler completed normally with both settings present | Correct the report |

**D-01 fix, tried in a temporary copy:** the normal setup was still accepted, and every permission in the table was refused except the approval function. It has not been run on a full server. PostgreSQL 16 and older do not have `MAINTAIN`, so the changed query would fail there. The project uses 18 and previously used 17.

**Stage 2 already plans part of this.** Its section 6.6 checks `auth` and the other skipped schemas at gate G6. It does not mention `MAINTAIN`; add that to the planned Stage 2 revision.

### Documents to correct

| Document | Problem |
|---|---|
| `docs/project/CURRENT_STATE.md` | Names an old commit, old test counts and finished next steps |
| `docs/clinical-safety.md:12` | Says no interaction checker exists. One does, with no data source |
| `docs/phase1-integration.md`, "Remaining" item 1 | Lists the local SQL and Cloud checks as still to do. They were accepted in November |
| `docs/build-status.md`, Stage 1 row | Says downloaded exports are not ignored by Git. They are |
| `docs/database.md:68` | Tells you to use local Supabase for the live test. The current target is plain PostgreSQL |
| `n8n/README.md:13` | Calls the workflow "certified". The operator accepted it; nobody certified it |
| `PHASE1_COMPLETION_REPORT.md`, `PHASE1_CORRECTION_REGISTER.md` | The allowlist test (AUTH-06) is no longer missing. Implemented is now 31 and partially implemented 24. Also D-04 |

**README:** nothing false found. It does not link to the safety contract, and does not say that `src/db/supabase.js` cannot work with the local PostgreSQL database.

## Evidence still missing

- Setup, `verify.sql` and the live test on your own PostgreSQL server (OPS-08)
- The November failure cases repeated on version 18 (AUTH-11)
- n8n Cloud failure cases: bad signature, outage and duplicate (INT-12)
- An independent review

## Proposed corrective work

1. Fix D-01 in `src/db/postgres.js`.
2. Extend the tests for D-02, then repeat the seven switched-off variants to prove they are caught.
3. Correct the documents, including D-04, and add the two README notes.
4. Rerun `npm test`. Then run `npm run test:postgres` on a server, because the Stage 1 record requires it after any change to this query.

## Gate decision

- [ ] Accept the Stage 1 baseline as it is, with the differences recorded
- [x] Do the corrective work first, then accept the baseline (operator, 2026-12-29)

**Baseline accepted after corrections by:** Operator, in writing **Date:** 2026-12-29

Accepting the baseline closes Phase 2. It does not mean the system is ready for production or clinical use, and it does not authorize any migration or n8n publishing.
