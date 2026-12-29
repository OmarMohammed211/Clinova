# Phase 1.5 / Stage 2 — Revision 8 / Matrix 3 — delta, approved and applied

**Status: applied on 2026-12-29 to [design revision 8](phase-1.5-stage2-persistent-case-storage-rev8.md) and [matrix revision 3](phase-1.5-stage2-acceptance-matrix-rev3.md), which the operator approved the same day.** Those two files are authoritative; this one is the record of what changed. The text below was written before approval. G1 is reopened and its new closure is not signed. Prepared and amended 2026-12-29 on branch `arena/c724e3ea-clinova` at `b9b7489`.

This document does not change design revision 7 or matrix revision 2. It authorizes no gate, migration, grant, workflow change, publication or deployment. Phase 2 acceptance is not production or clinical readiness. Synthetic data only; clinical recommendations remain disabled.

| Frozen file | Revision | SHA-256 |
|---|---|---|
| [Design](phase-1.5-stage2-persistent-case-storage.md) | 7 | `cf362d271aaa8f95ed8ce20ed4aedf80c8ebdef54cac890b6a5a382ea82b7ce4` |
| [Matrix](phase-1.5-stage2-acceptance-matrix.md) | 2 | `341a870da2ddb86ad5c7c2bd748a614b3e2e9186b60febcd5a3e3d6126355b69` |

**Contents:** [1 Scope](#1-scope-and-authority) · [2 Review points](#2-review-points-answered) · [3 How to apply](#3-how-to-read-and-apply-the-edits) · [4 Design edits](#4-design-edits) · [5 Matrix edits](#5-matrix-edits) · [6 Matrix delta](#6-matrix-delta) · [7 What does not change](#7-what-does-not-change) · [8 Signing](#8-signing-procedure) · [9 Missing evidence](#9-evidence-still-missing) · [10 Checks](#10-checks-made-on-this-draft)

## 1. Scope and authority

| Item | Subject | Authority | Earliest gate affected |
|---|---|---|---|
| DEC-03 | Local PostgreSQL 18 is the test environment | DEC-11 | G2 |
| DEC-04 | G2 uses a separate throwaway server | DEC-04, as clarified by the operator on 2026-12-29 (RP-10) | G2 |
| DCR-01 | Missing `pending_created_at` check | DEC-11 | G2 |
| DCR-02 | Isolation proved by grants and RLS | DEC-11 | G2 |
| DCR-03 | Exact-grant check covers every grantee | DEC-11 | G2, G6 |
| DCR-04 | Wrong decision references; decision log | DEC-11 | G4 |
| DCR-05 | OD-4 assigned to one gate | DEC-11 | G5 |
| DCR-06 | Token-refusal test cited | DEC-11 | G7 |
| DCR-07 | Command and renderer work assigned | DEC-11 | G4 |
| **DCR-08** | Cancel command | **Beyond DEC-11.** Policy is DEC-07 (B). Included on the operator's explicit instruction | **G2**, because it adds two allowed values to the table sketches |
| **DCR-09** | Deny `MAINTAIN` | **Beyond DEC-11.** Included on the operator's explicit instruction | G6 |
| **RP-14** | The service may not change a case's expiry | **Beyond DEC-11.** Included on the operator's explicit instruction | G2, G6 |

DCR-09 and RP-14 have no row in the [safety contract](../project/SAFETY_CONTRACT_DRAFT.md#corrections-needed-in-the-frozen-design) yet. DCR-09 comes from finding D-01 in the [Phase 2 review](../project/PHASE2_STAGE1_REVIEW.md); RP-14 was found while writing this draft.

## 2. Review points: answered

The operator answered all 14 on 2026-12-29. The edits below follow these answers. They take effect only on signature.

| # | Question | Answer |
|---|---|---|
| RP-01 | Command name | `cancel <revision>` |
| RP-02 | Cancel receipt and reply | The **new** revision, and the kind that was cancelled |
| RP-03 | Cancel audit entry | `field_name` null; new reason code `no_pending_operation` |
| RP-04 | Reply texts | As written in the §11.1 edit. No text shows a staged value (DEC-06) |
| RP-05 | Gate for OD-4 | G5. G8 waits only on OD-6 |
| RP-06 | Reconciliation after a cancel | The user must reconcile again before `assess` |
| **RP-07** | Requests after a 503 | **Three in all:** the first and two resends, waiting 250 ms and 1 000 ms. This keeps the DEC-08 limit; the design's third wait, 3 000 ms, is removed. It replaces "three resends" in the operator's earlier brief |
| RP-08 | Publishing the workflow | G4 builds it; G7 publishes it unchanged |
| RP-09 | Gate that builds the command parsing | G5 |
| **RP-10** | Where G2 runs | **A separate throwaway PostgreSQL 18 server.** Accepted by the operator as a clarification of DEC-04, so that no roles or credentials stay on their own server |
| RP-11 | Database guard | Only names starting with `clinova_g2_` |
| RP-12 | Rights gained through role membership | Checked as well as direct grants |
| RP-13 | Test ID for the reply texts | None. The n8n harness covers them at G4 |
| **RP-14** | The service's right to update `expires_at` ("New" in the question list) | **Removed.** No statement uses it, and §10.1 fixes expiry at creation |

**Found while drafting:**

- **G2 needs its own bootstrap script.** `db/local/bootstrap.sql:6` refuses any database not named `clinova_dev`. The existing migrations also need `auth`, three roles, and one pgvector line left out (`db/local/build.mjs:7`). Included as text; writing the script is G2 work.
- **An unset function permission means everyone may run it.** `aclexplode` of an unset ACL returns no rows, so a simple listing would miss this. Included in DCR-03.
- **`S2-T-U01`, the grammar test, had no matrix row**, like `S2-T-A04`. Now cited by S2-CF-08.
- **The matrix says the decision log has 19 entries; it has 20.** It becomes 25.
- **Known and not changed:** §6.6 item 8 checks policy names and commands but not which roles they apply to; this draft checks the roles at G2 only.

## 3. How to read and apply the edits

- All line numbers are those of the **frozen** files. Apply the edits to copies, working from the highest line number down.
- **Replace line** swaps whole lines. **Within line** swaps one fragment that occurs once in that line. **Insert after** adds lines and removes nothing.
- When two edits are at the same line, apply them in the order shown.
- The new files give their issue date, 2026-12-29. Approval and G1 closure are recorded only in the freeze record, so signing never changes a hashed file.
- The SQL has been checked by reading only. No database command was run for this draft.

## 4. Design edits

### 4.1 DEC-03 — PostgreSQL 18 is the test environment

The floor in the harness is 17 because `MAINTAIN` does not exist before it. The decided environment is 18, so results from 17 are not acceptance evidence.

**D-01** · design line 60 · within line · DEC-03

Frozen text:

~~~~text
a disposable local Supabase stack on PostgreSQL 17 (`supabase/config.toml`: `major_version = 17`, direct port `54322`, pooler disabled).
~~~~

Replacement:

~~~~text
plain local PostgreSQL 18, on a separate throwaway server (DEC-03, DEC-04). It replaces the local Supabase stack on PostgreSQL 17 named in revision 7. Every result records the exact server version (§13.2). Nothing in Stage 2 is tested on Supabase; a return to it needs its own evidence.
~~~~

**D-02** · design line 544 · within line · DEC-03

Frozen text:

~~~~text
the Stage 1 verified local stack is 17.11.
~~~~

Replacement:

~~~~text
§13.2 requires 17 or newer.
~~~~

**D-03** · design line 1673 · replace line · DEC-03, DEC-04

Frozen text:

~~~~text
| E2 | Local Supabase PostgreSQL 17.11, migrated from empty | Schema, RLS, grants, statement families, single-connection behaviour |
~~~~

Replacement:

~~~~text
| E2 | Plain local PostgreSQL 18 (DEC-03), on a separate throwaway server (DEC-04), in a database named `clinova_g2_*`, migrated from empty after the bootstrap below | Schema, RLS, grants, statement families, single-connection behaviour |
~~~~

**D-04** · design line 1679 · replace line · DEC-03, DEC-04

Frozen text:

~~~~text
`date_bin` requires PostgreSQL 14 or newer; the verified stack is 17.11, and the harness asserts `server_version_num >= 140000` before running the denial tests.
~~~~

Replacement:

~~~~text
**Version.** Every run records `version()` and `server_version_num` in its artifact and stops unless `server_version_num >= 170000`. The floor is 17 because the `MAINTAIN` privilege (§6.2) does not exist before it; `date_bin` needs only 14. Acceptance evidence comes from major version 18.

**Database guard.** Before any change, the G2 apply step and every harness run check the connection that will do the work. They abort unless `current_database()` starts with `clinova_g2_`, and also if the server holds a database named `clinova_dev`, because that means it is the operator's own server. The guard is in the apply step and harness, not in the migration, which must remain applicable to the real database later.

**Bootstrap.** The two existing migrations expect the `auth` schema and the `anon`, `authenticated` and `service_role` roles that Supabase supplied. The disposable database gets them from its own bootstrap, and the one pgvector line is left out as in `db/local/build.mjs`. `db/local/bootstrap.sql` cannot be reused unchanged, because it accepts only `clinova_dev`. The migration files themselves are not edited.
~~~~


### 4.2 DEC-04 — a separate throwaway server for G2

Roles belong to a whole PostgreSQL server, not to one database. On a shared server, `clinova_case_owner` and `clinova_purge` would outlive the test database. Deleting a separate server removes the databases, roles and passwords together.

**D-05** · design line 1879 · within line · DEC-04

Frozen text:

~~~~text
a disposable database available;
~~~~

Replacement:

~~~~text
a separate throwaway PostgreSQL 18 server available, not the one holding `clinova_dev` (DEC-04), and the §13.2 guard shown to refuse both a wrong name and a server that holds `clinova_dev`;
~~~~

**D-06** · design line 1881 · within line · DEC-03, DCR-02, DCR-03

Frozen text:

~~~~text
migration applies from empty;
~~~~

Replacement:

~~~~text
the captured server version; migration applies from empty; the §5.1 isolation proof; the §6.6 item 4 listing of every grantee;
~~~~

**D-07** · design line 1882 · replace line · DEC-04

Frozen text:

~~~~text
- Rollback: drop the database; nothing outside it changed.
~~~~

Replacement:

~~~~text
- Rollback: delete the throwaway server, which removes its databases, roles and credentials. The operator's own server and `clinova_dev` are never touched.
~~~~

**D-08** · design line 1887 · within line · DEC-03, DEC-04

Frozen text:

~~~~text
the E2–E5 environments,
~~~~

Replacement:

~~~~text
the E2–E5 environments with the §13.2 version check and database guard,
~~~~


### 4.3 DCR-01 — the missing check

Design line 1179 already says all four pending fields are set or empty together. The sketch enforced only three. The refusal cases are in the S2-CF-01 row, section 5.

**D-09** · design line 398 · insert after · DCR-01

Follows the line that begins: “check ((pending_kind is null) = (pending_revision is null)),”

~~~~text
  check ((pending_kind is null) = (pending_created_at is null)),
~~~~


### 4.4 DCR-02 — isolation proved by grants and RLS

`auth` belonged to the platform on Supabase. Here it is the project's own table linking logins to people, so it moves from the "internal" list to the fully checked schemas (§6.6 items 5 and 6, under DCR-03).

**D-10** · design line 122 · within line · DCR-02

Frozen text:

~~~~text
The existing Supabase-internal schema exclusions (`auth`, `storage`,
~~~~

Replacement:

~~~~text
`auth` is the project's own schema on local PostgreSQL and is checked in full, like any application schema (§6.6 item 5). The existing platform-schema exclusions (`storage`,
~~~~

**D-11** · design line 368 · replace line · DCR-02

Frozen text:

~~~~text
- A dedicated schema `case_store`, **not** `public`. `supabase/config.toml` exposes only `public` and `graphql_public` through PostgREST, so `case_store` is unreachable by `anon`, `authenticated` and `service_role` even if a grant is mistaken.
~~~~

Replacement:

~~~~text
- A dedicated schema `case_store`, **not** `public`. Plain PostgreSQL has no API layer that hides a schema, so isolation is proved from the live catalog at G2:
  1. `USAGE` on `case_store` is held only by its owner, `clinova_runtime` and `clinova_purge`; `CREATE` only by its owner; `PUBLIC` holds neither.
  2. Every grant inside it matches §6.2 and §6.3 exactly, for every grantee (§6.6 item 4).
  3. No other non-superuser role has any effective privilege there, tested with the `has_*_privilege` functions so that rights gained through membership also count. The built-in `pg_read_all_data`, `pg_write_all_data` and `pg_maintain` roles hold such rights by design; they are acceptable only while they have no non-superuser member.
  4. No role is a member of `clinova_runtime`. `clinova_case_owner` has no member except a recorded migration role, and `clinova_purge` none except the named operator login.
  5. RLS is enabled and forced on all six tables, and every policy applies only to `clinova_runtime` or `clinova_case_owner`, never to `PUBLIC`.

  A superuser bypasses all of this. That is the owner-trust boundary (§4.11, RR-2), not something this proof covers.
~~~~

**D-12** · design line 1625 · replace line · DCR-02

Frozen text:

~~~~text
- `case_store` is not in `supabase/config.toml`'s exposed schema list, so PostgREST cannot reach it.
~~~~

Replacement:

~~~~text
- `case_store` is reachable only by its owner, `clinova_runtime` and `clinova_purge`. This is proved from grants, role membership and RLS on the live database (§5.1), not from any API configuration.
~~~~

**D-13** · design line 2129 · within line · DCR-02

Frozen text:

~~~~text
Not reachable through PostgREST
~~~~

Replacement:

~~~~text
Reachable only through the granted roles; since revision 8, proved by grants and RLS rather than by PostgREST configuration
~~~~


### 4.5 DCR-03 — any unexpected grantee fails

The check today looks only at `clinova_runtime` and `PUBLIC`, so a mistaken grant to `authenticated` would pass. RLS would hide rows from it, but RLS does not stop `TRUNCATE`.

The 31 expected entries are 9 table grants, 17 column grants (12 on `cases`, 4 on `case_events`, 1 on `denial_counters`), 2 sequences, 2 schema grants and 1 function.

**D-14** · design line 784 · replace line · DCR-03

Frozen text:

~~~~text
4. **Expected grants exact**: enumerate `pg_class.relacl` and `pg_attribute.attacl` for `case_store` objects, filter to grants to `clinova_runtime` and to `PUBLIC`, and require the set to equal the matrix. Any extra grant fails. For `case_store.purge_expired`, enumerate `pg_proc.proacl` via `aclexplode`: `clinova_purge` must be the only non-owner grantee with `EXECUTE`, `PUBLIC` must hold none, and no other role may appear. An explicit owner entry is permitted but not required, because the owner's rights are implicit; the check must not fail merely because the owner is absent from the ACL.
~~~~

Replacement:

~~~~text
4. **Expected grants exact, for every grantee**: list every ACL entry on the `case_store` schema and on every relation, column, sequence and function in it. Do not filter by role. Set aside only entries whose grantee is the object's owner, and require that owner to be `clinova_case_owner`. The rest must equal the 31 entries of §6.2 and §6.3, with no grant option on any of them. Any other grantee, privilege, object or grant option fails. An owner entry is permitted but not required, because the owner's rights are implicit; the check must not fail merely because the owner is absent from the ACL. An unset ACL is read through `acldefault`: an unset function ACL means `PUBLIC` may execute it, and `aclexplode` of null would return no rows and hide that.
~~~~

**D-15** · design line 785 · replace line · DCR-02, DCR-09

Frozen text:

~~~~text
5. **No privileges elsewhere**: for every relation, column and sequence in every non-internal schema not named in the matrix, `has_*_privilege` is false. This replaces `no_relation_privileges` without weakening it. Function `EXECUTE` outside `case_store` keeps the Stage 1 policy and is not newly denied.
~~~~

Replacement:

~~~~text
5. **No privileges elsewhere**: for every relation, column and sequence in every other schema that is not internal, `has_*_privilege` is false for every privilege, `MAINTAIN` included. This replaces `no_relation_privileges` without weakening it. `auth` is one of these schemas: it is the project's own, holding the table that links logins to people, so it is checked in full, and `USAGE` and `CREATE` on it are also false. Internal means only `pg_*`, `information_schema` and the schemas in item 6. Function `EXECUTE` outside `case_store` keeps the Stage 1 policy and is not newly denied.
~~~~

**D-16** · design line 786 · within line · DCR-02

Frozen text:

~~~~text
for each of `auth`, `storage`,
~~~~

Replacement:

~~~~text
for each of `storage`,
~~~~

**D-17** · design line 786 · within line · DCR-09

Frozen text:

~~~~text
`has_*_privilege` is false on every relation, column and sequence in it.
~~~~

Replacement:

~~~~text
`has_*_privilege` is false on every relation, column and sequence in it, `MAINTAIN` included.
~~~~

**D-18** · design line 791 · insert after · DCR-03

Follows the line that begins: “The probe returns a single boolean. It never returns a partial reason to an unauthentic...”

~~~~text

Item 4 can be read with one query. This is a sketch, like the rest of this document:

```sql
with ns as (
  select oid, nspacl, nspowner from pg_catalog.pg_namespace where nspname = 'case_store'
), entry as (
  select 'schema' as object, ns.nspowner as owner, a.*
    from ns cross join lateral pg_catalog.aclexplode(
      coalesce(ns.nspacl, pg_catalog.acldefault('n', ns.nspowner))) a
  union all
  select c.relname::text, c.relowner, a.*
    from pg_catalog.pg_class c join ns on ns.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault(
      (case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) a
   where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  union all
  select c.relname || '.' || t.attname, c.relowner, a.*
    from pg_catalog.pg_attribute t
    join pg_catalog.pg_class c on c.oid = t.attrelid join ns on ns.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(t.attacl) a   -- unset means no column grant
  union all
  select p.oid::regprocedure::text, p.proowner, a.*
    from pg_catalog.pg_proc p join ns on ns.oid = p.pronamespace
    cross join lateral pg_catalog.aclexplode(
      coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
)
select object, grantee, privilege_type, is_grantable from entry where grantee <> owner;
-- grantee 0 is PUBLIC. The result must equal the 31 expected entries; ownership is checked separately.
```
~~~~

**D-19** · design line 1727 · insert after · DCR-03, DCR-09

Follows the line that begins: “| S2-T-P13 | FORCE RLS applies to the owner: an owner-session query without the owner...”

~~~~text
| S2-T-P14 | Readiness fails when `MAINTAIN` is granted to `clinova_runtime` or to `clinova_purge`, on a case table, a `public` table or `auth.users`. Each grant is tried alone, and readiness returns once it is revoked |
| S2-T-P15 | Readiness fails when an unexpected role holds anything in `case_store`. A temporary role with no other rights is given, one at a time: `USAGE` on the schema, `SELECT` and `TRUNCATE` on a table, `UPDATE` on one column, `USAGE` on a sequence, `EXECUTE` on the purge function. A grant option added to an expected grant also fails; an owner entry does not. The role is dropped afterwards |
~~~~

**D-20** · design line 1908 · within line · DCR-03, DCR-09

Frozen text:

~~~~text
the sequence resolution via `pg_get_serial_sequence`,
~~~~

Replacement:

~~~~text
the every-grantee listing, the `MAINTAIN` denial, the full `auth` check, the sequence resolution via `pg_get_serial_sequence`,
~~~~

**D-21** · design line 1909 · within line · DCR-03, DCR-09

Frozen text:

~~~~text
S2-T-P08 through S2-T-P13 pass;
~~~~

Replacement:

~~~~text
S2-T-P08 through S2-T-P15 pass;
~~~~


### 4.6 DCR-04 — decision references and log

OD-2 is about a database check on reason codes, not retries. The matrix half of this correction, OD-1 to DEC-07, is in the S2-CF-08 row.

**D-22** · design line 183 · within line · DCR-04

Frozen text:

~~~~text
retry a case mutation automatically without an approved decision (OD-2)
~~~~

Replacement:

~~~~text
resend an event except as DEC-08 allows: the identical update, after a `503`, at most three attempts in all, and only from G5 once receipts exist (§11.5)
~~~~

**D-23** · design line 1488 · replace line · DCR-04

Frozen text:

~~~~text
- Backoff 250 ms, 1 000 ms, 3 000 ms; at most three attempts for `503`. A `429` wait is outside that count.
~~~~

Replacement:

~~~~text
- At most three attempts for `503`: the first request and two identical resends (DEC-08). Wait 250 ms before attempt 2 and 1 000 ms before attempt 3. A `429` wait is outside that count.
~~~~

**D-24** · design line 1490 · insert after · DCR-04

Follows the line that begins: “- Do not retry a read command differently from a mutating command; both are safe to rei...”

~~~~text
- Automatic resending is allowed only from G5, once receipts exist. Before that there is no recorded outcome to recover, so it stays off.
- An unchanged request keeps its signed timestamp, so the whole sequence must fit inside the freshness window (`maxSkewSeconds`, default 60 s). A `401` ends it. The n8n request timeout must be chosen with this in mind.
~~~~

**D-25** · design line 1553 · within line · DCR-04

Frozen text:

~~~~text
retries only `503`
~~~~

Replacement:

~~~~text
retries only `503`, at most three attempts in all and only from G5 (DEC-08)
~~~~

**D-26** · design line 2091 · replace line · DCR-04

Frozen text:

~~~~text
OD-3 is decided: Option A, A-plain, on 2026-11-10, and applied in this revision. Every other decision below is unresolved. None is silently defaulted: where the design needs a value to be complete, it states the provisional value and says so. The remaining decisions block a gate rather than the design.
~~~~

Replacement:

~~~~text
OD-3 is decided: Option A, A-plain, on 2026-11-10. The other twelve were accepted as written by the operator on 2026-12-29 (DEC-09), so for each one the Recommendation column is the decision. None was silently defaulted. The Blocks column names the gate that must implement the decision or wait for it. OD-10 and OD-11 still stand in front of any real data.
~~~~

**D-27** · design line 2098 · within line · DCR-04

Frozen text:

~~~~text
60 s window / 10 threshold (provisional) vs other values
~~~~

Replacement:

~~~~text
60 s window / 10 threshold (accepted, DEC-09) vs other values
~~~~

**D-28** · design line 2098 · within line · DCR-04

Frozen text:

~~~~text
Ship provisional; changing it later is a constant, not a migration
~~~~

Replacement:

~~~~text
Decided; changing it later is a constant, not a migration
~~~~

**D-29** · design line 2133 · replace line · DCR-04, DCR-08

Frozen text:

~~~~text
| No reject command; adding one requires a revision increment or staging sequence | 5 | Keeps the `(revision, kind)` binding sound |
~~~~

Replacement:

~~~~text
| No reject command; adding one requires a revision increment or staging sequence | 5 | Superseded in revision 8 by DEC-07. The condition is met: `cancel` increments the revision |
~~~~

**D-30** · design line 2138 · insert after · DCR-04

Follows the line that begins: “| 24-hour maximum enforced by a database check, not only code | 6 | A bind-parameter bu...”

~~~~text
| DEC-03 (2026-12-29): Stage 2 is built and tested on local PostgreSQL 18 | 8 | Replaces local Supabase on PostgreSQL 17; the harness requires 17 or newer |
| DEC-04 (2026-12-29), clarified the same day: G2 runs on a separate throwaway PostgreSQL 18 server | 8 | Rollback deletes that server with its roles and credentials; the harness refuses any server holding `clinova_dev` |
| DEC-07 (2026-12-29): a user can cancel a staged change | 8 | `cancel <revision>` clears it and increments the revision |
| DEC-08 (2026-12-29): n8n may resend the identical update after a `503` | 8 | At most three attempts in all, only from G5 once receipts exist |
| DEC-09 (2026-12-29): OD-1, OD-2 and OD-4 to OD-13 accepted as written | 8 | No provisional value remains in §16.2 |
~~~~


### 4.7 DCR-05 — one gate for OD-4

**G5.** The cap is enforced inside `/case_new`'s transaction (§7.3), which G5 builds. Both rows that test it, S2-TX-09 and S2-TM-05, are already gated G5. The value, 20, is decided, so nothing about it is left for G8.

**D-31** · design line 1864 · within line · DCR-05

Frozen text:

~~~~text
typed failures | none |
~~~~

Replacement:

~~~~text
typed failures | none (OD-4 decided: 20, enforced here) |
~~~~

**D-32** · design line 1867 · within line · DCR-05

Frozen text:

~~~~text
| OD-4, OD-6 |
~~~~

Replacement:

~~~~text
| OD-6 |
~~~~

**D-33** · design line 2100 · replace line · DCR-05

Frozen text:

~~~~text
| OD-4 | Live-case cap per actor | 20 (provisional) vs other values vs no cap | 20 | G5 | Ship 20; changing it is a constant |
~~~~

Replacement:

~~~~text
| OD-4 | Live-case cap per actor | 20 (accepted, DEC-09) vs other values vs no cap | 20 | **G5**, which builds the transaction that enforces it (§7.3) | Decided; changing it later is a constant |
~~~~


### 4.8 DCR-06 — the token-refusal test

The design already defines `S2-T-A04` (line 1799). Only the matrix lacked the citation; see S2-CF-04 and S2-ER-01 in section 5. One unclear phrase in the unit test is fixed with it.

**D-34** · design line 1689 · within line · DCR-06, DCR-08

Frozen text:

~~~~text
Includes `rate_limited` with `retry_after`, and `confirmation_required` under both OD-3 shapes
~~~~

Replacement:

~~~~text
Includes `rate_limited` with `retry_after`, `change_cancelled` with `case_id`, `revision` and `kind`, and `confirmation_required`: accepted without a token, refused with one
~~~~


### 4.9 DCR-07 — who builds the command and renderer changes

| Gate | Builds |
|---|---|
| G4 | In the workflow source: replies for tokenless `confirmation_required`, `change_cancelled` and `rate_limited`; the resend of §11.5. **Not published** |
| G5 | In the API: `confirm <revision> <kind>` and `cancel <revision>` parsing; the repository operations |
| G7 | The response envelope, then the release of API and workflow together |

**D-35** · design line 1863 · within line · DCR-07

Frozen text:

~~~~text
eight headers, body/header equality
~~~~

Replacement:

~~~~text
eight headers, body/header equality; Stage 2 replies and resend built, not published
~~~~

**D-36** · design line 1894 · insert after · DCR-07

Follows the line that begins: “- Work: clinova-actor-v2 canonical string with the eight-header set and body text; ...”

~~~~text
- Replies and resend: this gate also builds, in the workflow source, the fixed replies of §11.1 for the tokenless `confirmation_required`, `change_cancelled` and `rate_limited`, and the resend of §11.5. The renderer refuses a token, an unknown kind and a `retry_after` outside 1–60.
- Not published here: the live workflow and the deployed verifier both stay at v1 until G7 releases them together. The resend therefore cannot run before G5's receipts exist.
~~~~

**D-37** · design line 1895 · within line · DCR-07

Frozen text:

~~~~text
a captured v2 request and its verification result.
~~~~

Replacement:

~~~~text
a captured v2 request and its verification result; the n8n harness showing the exact reply for each new status and the "Service unavailable" reply for each refused shape.
~~~~

**D-38** · design line 1901 · within line · DCR-07, DCR-08

Frozen text:

~~~~text
typed failures and the audit projection.
~~~~

Replacement:

~~~~text
typed failures and the audit projection; the `confirm <revision> <kind>` and `cancel <revision>` command parsing; the cancel operation (§7.2).
~~~~

**D-39** · design line 1866 · within line · DCR-07

Frozen text:

~~~~text
tokenless Option-A confirmation
~~~~

Replacement:

~~~~text
tokenless Option-A confirmation, `change_cancelled`; end-to-end release
~~~~

**D-40** · design line 1914 · within line · DCR-07

Frozen text:

~~~~text
G4 and G5 green;
~~~~

Replacement:

~~~~text
G4, G5 and G6 green;
~~~~

**D-41** · design line 1915 · insert after · DCR-07, DCR-08

Follows the line that begins: “- Work: add rate_limited to the status set and the map, allow it without case_id, c...”

~~~~text
- Also add `change_cancelled` to the status set, requiring `case_id`, `revision` and `kind` and refusing a token.
- Release: the server change, the v2 verifier and the workflow built at G4 go live together, unchanged since their gates, after a separate operator approval to publish.
~~~~

**D-42** · design line 1916 · within line · DCR-07, DCR-08

Frozen text:

~~~~text
S2-T-A01 through S2-T-A04 pass;
~~~~

Replacement:

~~~~text
S2-T-A01 through S2-T-A05 and S2-T-U05 pass; one synthetic case staged, confirmed and cancelled end to end;
~~~~

**D-43** · design line 1917 · replace line · DCR-07

Frozen text:

~~~~text
- Rollback: revert the server change; no schema impact.
~~~~

Replacement:

~~~~text
- Rollback: revert the server, the verifier and the workflow together; no schema impact.
~~~~


### 4.10 DCR-08 — the cancel command

> **Beyond DEC-11's literal scope.** Included on the operator's explicit instruction. The policy itself is DEC-07 (B).

| Question | Answer |
|---|---|
| Command | `/case <case-id> cancel <revision>`, with the revision shown in the confirmation request |
| Effect | In one T1 transaction: all four `pending_*` fields cleared, `revision` + 1. `log_revision`, messages, resolutions, product and snapshot unchanged |
| Success | `change_cancelled` with `case_id`, the new `revision` and the cancelled `kind`. No token, no staged value |
| Nothing pending | `invalid_input`, reason `no_pending_operation` |
| Wrong or old revision | `invalid_input`, reason `revision_mismatch` |
| Expired case | `case_expired`, as for every command |
| Missing or foreign case | The denial path, as for every command. No receipt |
| Cancel against confirm | The row lock puts them in order. Exactly one wins, and the revision moves once |
| Same update again | The receipt returns the first answer. Nothing moves again |
| Old confirmation later | Refused: its revision has passed, even if the same kind is staged again |
| Schema | No new table or column. One value added to each of two allowed lists, in the same G2 migration |
| Permissions | None added. All six columns written are already in §6.3's list |

**D-44** · design line 208 · within line · DCR-08

Frozen text:

~~~~text
`resolve` and `confirm` create or change state.
~~~~

Replacement:

~~~~text
`resolve`, `confirm` and `cancel` create or change state.
~~~~

**D-45** · design line 466 · within line · DCR-08

Frozen text:

~~~~text
'change_confirmed',
~~~~

Replacement:

~~~~text
'change_confirmed','change_cancelled',
~~~~

**D-46** · design line 498 · within line · DCR-08

Frozen text:

~~~~text
'confirmation_rejected',
~~~~

Replacement:

~~~~text
'confirmation_rejected','pending_cancelled',
~~~~

**D-47** · design line 614 · within line · DCR-08

Frozen text:

~~~~text
| Message rejected |
~~~~

Replacement:

~~~~text
| Message rejected (reserved; no command reaches it) |
~~~~

**D-48** · design line 614 · insert after · DCR-08

Follows the line that begins: “| Message rejected | unchanged | unchanged | unchanged | unchanged | unchanged | unchan...”

~~~~text
| Pending change cancelled | +1 | unchanged | unchanged | Not written, so it no longer equals `revision`: reconcile again before `assess` | Still valid | unchanged |
~~~~

**D-49** · design line 797 · within line · DCR-08

Frozen text:

~~~~text
`reconcile`, `readCase`,
~~~~

Replacement:

~~~~text
`reconcile`, `cancelPending`, `readCase`,
~~~~

**D-50** · design line 925 · within line · DCR-08

Frozen text:

~~~~text
`resolve`, `confirm` |
~~~~

Replacement:

~~~~text
`resolve`, `confirm`, `cancel` |
~~~~

**D-51** · design line 1023 · insert after · DCR-08

Follows the line that begins: “resolutions clearing is driven by the stored pending_kind = 'reconciliation', not b...”

~~~~text

Cancellation clears the pending operation and applies nothing:

```sql
update case_store.cases
   set revision           = revision + 1,
       pending_kind       = null,
       pending_revision   = null,
       pending_payload    = null,
       pending_created_at = null,
       updated_at         = now()
 where case_id = $1
   and revision = $2
   and pending_kind is not null
   and pending_revision = $2
   and expires_at > clock_timestamp()
returning revision;
```

The cancelled kind is taken from the row read under the lock in step 2, never from the command. `log_revision`, `resolutions`, `reconciled_revision`, `product` and the snapshot are not written. The staged payload is gone once this commits.
~~~~

**D-52** · design line 1028 · within line · DCR-08

Frozen text:

~~~~text
as expired, pending_kind
~~~~

Replacement:

~~~~text
as expired, revision, pending_kind
~~~~

**D-53** · design line 1032 · within line · DCR-08

Frozen text:

~~~~text
Either way, audit and COMMIT; nothing was mutated.
~~~~

Replacement:

~~~~text
For `cancel`, a different `revision` gives `revision_mismatch`, and the same revision with no pending kind gives `no_pending_operation`. In every case, audit and COMMIT; nothing was mutated.
~~~~

**D-54** · design line 1184 · replace line · DCR-08

Frozen text:

~~~~text
| staged | one of five kinds | confirm → applied; case expiry → expired; purge → deleted |
~~~~

Replacement:

~~~~text
| staged | one of five kinds | confirm → applied; cancel → cancelled; case expiry → expired; purge → deleted |
~~~~

**D-55** · design line 1185 · insert after · DCR-08

Follows the line that begins: “| applied | null | stage again at the new revision |”

~~~~text
| cancelled | null | stage again at the new revision |
~~~~

**D-56** · design line 1189 · within line · DCR-08

Frozen text:

~~~~text
Confirmation is the only transition that applies a pending operation and increments `revision`.
~~~~

Replacement:

~~~~text
Confirmation is the only transition that applies a pending operation. Confirmation and cancellation each increment `revision` by one.
~~~~

**D-57** · design line 1191 · replace line · DCR-08

Frozen text:

~~~~text
**There is no reject command in Stage 2.** `case-session.js` has `rejectMessage`, but no ingress command reaches it. Because pending can only be cleared by confirmation or case expiry, and confirmation increments `revision`, it is impossible to have two different pending operations at the same revision. That property is what lets Option A bind a confirmation to `(revision, kind)` without a secret (§8.3). If a reject command is ever added, it must either increment `revision` or introduce a staging sequence; that is recorded in §16.
~~~~

Replacement:

~~~~text
**Cancellation (DEC-07).** `cancel <revision>` clears the pending operation without applying it. Pending can be cleared only by confirmation, cancellation or case expiry, and both commands increment `revision`, so it remains impossible to have two different pending operations at the same revision. That property is what lets Option A bind a confirmation to `(revision, kind)` without a secret (§8.3): after a cancel, a confirmation written for the cancelled change names a revision that has passed and can never apply to a later one, even of the same kind. A confirm and a cancel for one pending operation serialise on the case row; whichever commits first wins, and the other is receipted as `invalid_input`. Repeating a cancel with a new update changes nothing. `rejectMessage` in `case-session.js` stays unreachable and is not the model for this command, because it leaves the revision unchanged.
~~~~

**D-58** · design line 1245 · insert after · DCR-08

Follows the line that begins: “Under Option A, binding to (revision, kind) is sufficient because §8.1 makes two pend...”

~~~~text

`cancel <revision>` has the same form in every option and carries no credential and no kind, because one revision has at most one pending operation. In both commands the revision is `0` or a whole number up to 1 000 000 without a sign or leading zero. A missing or extra argument is malformed and is refused before any transaction (§7.1).
~~~~

**D-59** · design line 1255 · insert after · DCR-08

Follows the line that begins: “| confirm replay after commit | receipt change_confirmed | returns the same revisio...”

~~~~text
| `cancel` replay after commit | receipt `change_cancelled` | returns the same revision and kind; nothing moves, and a change staged since is untouched |
| Staging replay after that change was cancelled | receipt `confirmation_required` | returns the old revision and kind; confirming them is refused, because the revision has passed |
~~~~

**D-60** · design line 1280 · within line · DCR-08

Frozen text:

~~~~text
That covers staging, confirmation, revision conflicts,
~~~~

Replacement:

~~~~text
That covers staging, confirmation, cancellation, revision conflicts,
~~~~

**D-61** · design line 1295 · insert after · DCR-08

Follows the line that begins: “| reconciliation_confirmed | confirm (reconciliation) | applied or rejected | s...”

~~~~text
| `pending_cancelled` | `cancel` | `applied` or `rejected` | applied: `revision_after` = `revision_before` + 1; rejected: reason `no_pending_operation` or `revision_mismatch`. `field_name` is null; the staging row at the same revision says what was staged |
~~~~

**D-62** · design line 1303 · within line · DCR-08

Frozen text:

~~~~text
no ingress command reaches rejection
~~~~

Replacement:

~~~~text
a cancelled change is recorded as `pending_cancelled`
~~~~

**D-63** · design line 1323 · within line · DCR-08

Frozen text:

~~~~text
`pending_operation_exists`,
~~~~

Replacement:

~~~~text
`pending_operation_exists`, `no_pending_operation`,
~~~~

**D-64** · design line 1436 · within line · DCR-08

Frozen text:

~~~~text
`confirmation_required`, `change_confirmed` |
~~~~

Replacement:

~~~~text
`confirmation_required`, `change_confirmed`, `change_cancelled` |
~~~~

**D-65** · design line 1446 · insert after · DCR-07, DCR-08

Follows the line that begins: “rate_limited requires three server changes, all in the same implementation gate: add ...”

~~~~text

`change_cancelled` is added to `validStatuses` at the same gate. It requires `case_id`, `revision` and one of the five kinds, and a token on it is refused.

The renderer's replies for the new shapes are fixed. `<kind>` in a sentence is the renderer's existing description, and the standing safety notice still follows every reply:

| Status | Reply |
|---|---|
| `confirmation_required` | `Confirm the staged <kind>. Case: <case-id>. Confirm with /case <case-id> confirm <revision> <kind-code>. Cancel with /case <case-id> cancel <revision>.` |
| `change_cancelled` | `Staged <kind> cancelled; it was not applied. Case: <case-id>. Revision: <revision>.` |
| `rate_limited` | `Too many requests. Wait <retry_after> seconds, then try again.` |

No reply shows a staged value (DEC-06), and the `rate_limited` reply says nothing about whether a case exists.
~~~~

**D-66** · design line 1453 · within line · DCR-08

Frozen text:

~~~~text
`revision_conflict`, `confirmation_stale`
~~~~

Replacement:

~~~~text
`revision_conflict`, `confirmation_stale`, `no_pending_operation`
~~~~

**D-67** · design line 1532 · replace line · DCR-08

Frozen text:

~~~~text
| S2-CF-08 | No reject command exists; if one is added it must increment revision or add a staging sequence | §8.1, §16 |
~~~~

Replacement:

~~~~text
| S2-CF-08 | `cancel <revision>` clears the pending operation, applies nothing and increments `revision` by one, so no earlier confirmation can apply to a later change | §7.2, §8.1, §8.5 |
~~~~

**D-68** · design line 1605 · within line · DCR-08

Frozen text:

~~~~text
`revision` changes on apply;
~~~~

Replacement:

~~~~text
`revision` changes on apply and on cancel;
~~~~

**D-69** · design line 1685 · within line · DCR-08

Frozen text:

~~~~text
including the per-form `confirm` grammar (§8.5)
~~~~

Replacement:

~~~~text
including the per-form `confirm` grammar and `cancel <revision>` (§8.5)
~~~~

**D-70** · design line 1744 · insert after · DCR-08

Follows the line that begins: “| S2-T-C10 | Two /case_new calls by one actor near the cap do not exceed 21 | Assert ...”

~~~~text
| S2-T-C11 | A cancel racing a confirm produces exactly one winner | Two connections, both orders: one `change_cancelled` or `change_confirmed`, one `invalid_input`; revision moves once; for a staged message, its row exists only if the confirm won. Repeat with two cancels: one `change_cancelled` |
| S2-T-C12 | A repeated cancel returns its recorded outcome and moves nothing | Send the same `update_id` during and after the first: same payload, revision moved once, one audit row. Repeat after a new change is staged: that change is untouched, and the confirmation for the cancelled one is refused |
~~~~

**D-71** · design line 1799 · insert after · DCR-08

Follows the line that begins: “| S2-T-A04 | A confirmation_required envelope without confirmation_token passes the...”

~~~~text
| S2-T-A05 | A `change_cancelled` envelope has exactly `version`, `status`, `case_id`, `revision` and `kind`; a token, a staged value or any other key is rejected |
~~~~


### 4.11 DCR-09 — deny MAINTAIN

> **Beyond DEC-11's literal scope.** Included on the operator's explicit instruction. It mirrors the Stage 1 fix in `0a19440`.

`MAINTAIN` allows `LOCK TABLE`, `REINDEX`, `VACUUM` and similar commands. It reveals no rows, but it could block the service. The §6.6 changes and test `S2-T-P14` are in section 4.5, because they share lines with DCR-03. The policy that function `EXECUTE` outside `case_store` is not newly denied is kept word for word in item 5.

**D-72** · design lines 659–667 · replace line · DCR-09

Frozen text:

~~~~text
| Object | SELECT | INSERT | UPDATE | DELETE | TRUNCATE | REFERENCES | TRIGGER |
|---|---|---|---|---|---|---|---|
| schema `case_store` (no relation) | — | — | — | — | — | — | — |
| `case_store.cases` | yes | yes | column-level only | no | no | no | no |
| `case_store.case_messages` | yes | yes | no | no | no | no | no |
| `case_store.case_events` | yes | yes | column-level only | no | no | no | no |
| `case_store.case_audit` | no | yes | no | no | no | no | no |
| `case_store.denial_counters` | yes | yes | column-level only (`denials`) | no | no | no | no |
| `case_store.retention_runs` | no | no | no | no | no | no | no |
~~~~

Replacement:

~~~~text
| Object | SELECT | INSERT | UPDATE | DELETE | TRUNCATE | REFERENCES | TRIGGER | MAINTAIN |
|---|---|---|---|---|---|---|---|---|
| schema `case_store` (no relation) | — | — | — | — | — | — | — | — |
| `case_store.cases` | yes | yes | column-level only | no | no | no | no | no |
| `case_store.case_messages` | yes | yes | no | no | no | no | no | no |
| `case_store.case_events` | yes | yes | column-level only | no | no | no | no | no |
| `case_store.case_audit` | no | yes | no | no | no | no | no | no |
| `case_store.denial_counters` | yes | yes | column-level only (`denials`) | no | no | no | no | no |
| `case_store.retention_runs` | no | no | no | no | no | no | no | no |
~~~~

**D-73** · design line 692 · within line · DCR-09

Frozen text:

~~~~text
Absent everywhere: any privilege on `public` tables
~~~~

Replacement:

~~~~text
Absent everywhere: `MAINTAIN` on any relation, for `clinova_runtime` and `clinova_purge` alike; any privilege on `public` tables
~~~~

**D-74** · design line 692 · within line · DCR-02

Frozen text:

~~~~text
The named internal schemas are asserted absent by the readiness probe (§6.6), not assumed absent.
~~~~

Replacement:

~~~~text
These absences are asserted by the readiness probe (§6.6), not assumed; `auth` is the project's own schema locally and is checked in full.
~~~~

**D-75** · design line 789 · within line · DCR-09

Frozen text:

~~~~text
and no table privilege anywhere;
~~~~

Replacement:

~~~~text
and no relation privilege anywhere, `MAINTAIN` included;
~~~~

**D-76** · design line 1167 · within line · DCR-09

Frozen text:

~~~~text
`REFERENCES`, `TRIGGER` or table-level `UPDATE`
~~~~

Replacement:

~~~~text
`REFERENCES`, `TRIGGER`, `MAINTAIN` or table-level `UPDATE`
~~~~


### 4.12 RP-14 — the service cannot change a case's expiry

> **Beyond DEC-11's literal scope.** Included on the operator's explicit instruction.

§10.1 fixes `expires_at` at creation, and no statement in the design updates it. The grant would only have let a faulty service keep a case alive. Locking the row still works, because it needs `UPDATE` on any one column. Setting expiry when a case is created uses `INSERT`, which is unchanged.

**D-77** · design line 698 · within line · RP-14

Frozen text:

~~~~text
`log_revision`, `expires_at`, `pending_kind`,
~~~~

Replacement:

~~~~text
`log_revision`, `pending_kind`,
~~~~

**D-78** · design line 699 · replace line · RP-14

Frozen text:

~~~~text
- Not granted: `case_id`, `actor_key`, `created_at`. Ownership and identity are therefore immutable to the runtime even if a query tries.
~~~~

Replacement:

~~~~text
- Not granted: `case_id`, `actor_key`, `created_at`, `expires_at`. Ownership, identity and expiry are therefore immutable to the runtime even if a query tries. Tests that backdate `expires_at` do so as the owner, never as the runtime.
~~~~

**D-79** · design line 901 · within line · RP-14

Frozen text:

~~~~text
identity and actor columns are immutable
~~~~

Replacement:

~~~~text
identity, actor and expiry columns are immutable
~~~~

**D-80** · design line 1157 · within line · RP-14

Frozen text:

~~~~text
column `UPDATE` on 13 columns
~~~~

Replacement:

~~~~text
column `UPDATE` on 12 columns
~~~~

**D-81** · design line 1345 · within line · RP-14

Frozen text:

~~~~text
and never extended.
~~~~

Replacement:

~~~~text
and never extended; the runtime has no `UPDATE` on it (§6.3).
~~~~

**D-82** · design line 1718 · within line · RP-14

Frozen text:

~~~~text
outside the granted list (`42501`)
~~~~

Replacement:

~~~~text
outside the granted list, including `expires_at` (`42501`)
~~~~


### 4.13 Revision bookkeeping

**D-83** · design line 4 · replace line · Revision

Frozen text:

~~~~text
* **Status:** Design approved at revision 6 and amended to revision 7 by the OD-3 decision (Option A) on 2026-11-10 — **not implemented**; G1 closure pending operator signature
~~~~

Replacement:

~~~~text
* **Status:** Revision 8, issued 2026-12-29 for operator approval — **not implemented**. It has no authority until the freeze record shows its approval, and G2 may not start until that record shows a new G1 closure. Neither is recorded here
~~~~

**D-84** · design line 5 · replace line · Revision

Frozen text:

~~~~text
* **Date:** 2026-11-10
~~~~

Replacement:

~~~~text
* **Date:** 2026-11-10 (revision 7); 2026-12-29 (revision 8)
~~~~

**D-85** · design line 7 · within line · Revision

Frozen text:

~~~~text
phase-1.5-stage2-acceptance-matrix.md
~~~~

Replacement:

~~~~text
phase-1.5-stage2-acceptance-matrix-rev3.md
~~~~

**D-86** · design line 11 · within line · Revision

Frozen text:

~~~~text
**Revision.** 7 — applies OD-3
~~~~

Replacement:

~~~~text
**Revision.** 8 — moves testing to local PostgreSQL 18 on a separate throwaway server (DEC-03, DEC-04); adds the missing pending check in §5.2; proves isolation by grants and RLS; extends the exact-grant check to every grantee and to `MAINTAIN`; corrects decision references and logs DEC-03, 04, 07, 08 and 09; assigns OD-4 to G5; assigns the command, renderer and release work to G4, G5 and G7; adds the `cancel` command (DEC-07); limits a `503` to three attempts in all (DEC-08); removes the runtime's `UPDATE` on `expires_at`. Revision 7 — applies OD-3
~~~~

**D-87** · design line 19 · within line · Revision

Frozen text:

~~~~text
`phase-1.5-stage2-acceptance-matrix.md`
~~~~

Replacement:

~~~~text
`phase-1.5-stage2-acceptance-matrix-rev3.md`
~~~~

**D-88** · design line 872 · within line · Revision

Frozen text:

~~~~text
`phase-1.5-stage2-acceptance-matrix.md`
~~~~

Replacement:

~~~~text
`phase-1.5-stage2-acceptance-matrix-rev3.md`
~~~~

**D-89** · design line 1860 · within line · Revision

Frozen text:

~~~~text
none (OD-3 decided; G1 signature outstanding)
~~~~

Replacement:

~~~~text
none (every decision made; G1 reopened by revision 8, see the freeze record)
~~~~

**D-90** · design line 1873 · within line · Revision

Frozen text:

~~~~text
(matrix revision 2)
~~~~

Replacement:

~~~~text
(matrix revision 3)
~~~~

**D-91** · design line 2153 · within line · Revision

Frozen text:

~~~~text
Revision 7 applies the separate OD-3 decision.
~~~~

Replacement:

~~~~text
Revision 7 applies the separate OD-3 decision. Revision 8 was issued as one delta on 2026-12-29; its approval is recorded in the freeze record.
~~~~

**D-92** · design line 2157 · within line · Revision

Frozen text:

~~~~text
G1 closure is prepared in that record and remains **unsigned**, so G2 is not authorized. All other open decisions keep a provisional value and a named blocking gate.
~~~~

Replacement:

~~~~text
The other twelve decisions were accepted on 2026-12-29 (DEC-09). Revision 8 reopens G1, and G2 may not start until the freeze record shows a new G1 closure.
~~~~

**D-93** · design line 2164 · insert after · Revision

Follows the line that begins: “| 6 | §5.2 gains the 24-hour expires_at checks and the cases_actor_expiry index; §7...”

~~~~text
| 8 | §5.4 gains the `change_cancelled` status and §5.5 the `pending_cancelled` kind; §5.2 gains the `pending_created_at` check; §6.2 gains `MAINTAIN`; §6.3 loses `expires_at`; §9.5 gains `no_pending_operation`; tests S2-T-C11, C12, A05, P14 and P15 are added |
~~~~

**D-94** · design line 2176 · insert after · Revision

Follows the line that begins: “| 7 | OD-3 applied | Option A (A-plain) decided; schema, staging, predicate, validator,...”

~~~~text
| 8 | One delta | DEC-03, DEC-04, DCR-01 to DCR-09 and RP-14: test environment, grant checks, gate assignments, cancel command |
~~~~

**D-95** · design line 2180 · within line · Revision

Frozen text:

~~~~text
phase-1.5-stage2-acceptance-matrix.md
~~~~

Replacement:

~~~~text
phase-1.5-stage2-acceptance-matrix-rev3.md
~~~~


## 5. Matrix edits

**M-01** · matrix line 3 · replace line · Revision

Frozen text:

~~~~text
* **Companion to:** `docs/designs/phase-1.5-stage2-persistent-case-storage.md` (revision 7)
~~~~

Replacement:

~~~~text
* **Companion to:** `docs/designs/phase-1.5-stage2-persistent-case-storage-rev8.md` (revision 8)
~~~~

**M-02** · matrix line 4 · within line · Revision

Frozen text:

~~~~text
Revision 2. Design approved; OD-3 decided as Option A (A-plain).
~~~~

Replacement:

~~~~text
Revision 3, issued 2026-12-29 with design revision 8; approval is recorded in the freeze record. OD-3 decided as Option A (A-plain).
~~~~

**M-03** · matrix line 5 · replace line · Revision

Frozen text:

~~~~text
* **Date:** 2026-11-10
~~~~

Replacement:

~~~~text
* **Date:** 2026-11-10 (revision 2); 2026-12-29 (revision 3)
~~~~

**M-04** · matrix line 36 · within line · DCR-03, DCR-09

Frozen text:

~~~~text
S2-T-P01 … P13
~~~~

Replacement:

~~~~text
S2-T-P01 … P15
~~~~

**M-05** · matrix line 37 · within line · DCR-08

Frozen text:

~~~~text
S2-T-C01 … C10
~~~~

Replacement:

~~~~text
S2-T-C01 … C12
~~~~

**M-06** · matrix line 42 · within line · DCR-08

Frozen text:

~~~~text
S2-T-A01 … A04
~~~~

Replacement:

~~~~text
S2-T-A01 … A05
~~~~

**M-07** · matrix line 58 · replace line · DCR-02

Frozen text:

~~~~text
| S2-DB-01 | `case_store` is a non-exposed schema owned by `clinova_case_owner` | §5.1 | S2-T-I01; confirm the schema is absent from the PostgREST exposed list and that `pg_class.relowner` is the owner role | E2 | G2 | test |
~~~~

Replacement:

~~~~text
| S2-DB-01 | `case_store` is a non-exposed schema owned by `clinova_case_owner` | §5.1 | S2-T-I01; run the five-part isolation proof of §5.1 on plain PostgreSQL: schema grants, every grantee inside it, effective privileges of every other role, role membership, and forced RLS with policy roles; confirm that `pg_class.relowner` is the owner role | E2 | G2 | test |
~~~~

**M-08** · matrix line 105 · within line · DCR-01

Frozen text:

~~~~text
insert a partially populated pending tuple and expect a check violation
~~~~

Replacement:

~~~~text
insert each of the 14 partial combinations of `pending_kind`, `pending_revision`, `pending_payload` and `pending_created_at` (all except none set and all set), with `pending_revision` equal to `revision` where it is set, and expect `23514` every time, including the one with only `pending_created_at` missing; confirm that the none-set and all-set rows are accepted
~~~~

**M-09** · matrix line 108 · within line · DCR-06

Frozen text:

~~~~text
S2-T-N05; a credential-shaped value
~~~~

Replacement:

~~~~text
S2-T-N05; S2-T-A04, a tokenless confirmation accepted and one with a token refused; a credential-shaped value
~~~~

**M-10** · matrix line 110 · within line · DCR-08

Frozen text:

~~~~text
S2-T-C01, S2-T-C09,
~~~~

Replacement:

~~~~text
S2-T-C01, S2-T-C09, S2-T-C12,
~~~~

**M-11** · matrix line 112 · replace line · DCR-04, DCR-08

Frozen text:

~~~~text
| S2-CF-08 | No reject command exists; if one is added it must increment revision or add a staging sequence | §8.1, §16 | Review the command grammar and the OD-1 record | — | G1 | review |
~~~~

Replacement:

~~~~text
| S2-CF-08 | `cancel <revision>` clears the pending operation, applies nothing and increments `revision` by one, so no earlier confirmation can apply to a later change | §7.2, §8.1, §8.5 | S2-T-C11 (race), S2-T-C12 (replay), S2-T-A05 (envelope) and S2-T-U01 (grammar); the policy is the DEC-07 record | E1, E3 | G5, G7 | test |
~~~~

**M-12** · matrix line 131 · within line · RP-14

Frozen text:

~~~~text
S2-T-U06 and S2-T-I12; assert
~~~~

Replacement:

~~~~text
S2-T-U06, S2-T-I12 and S2-T-P04 (the runtime cannot update `expires_at`); assert
~~~~

**M-13** · matrix line 144 · within line · DCR-03, DCR-09

Frozen text:

~~~~text
S2-T-P08 and S2-T-P09
~~~~

Replacement:

~~~~text
S2-T-P08, S2-T-P09, S2-T-P14 (`MAINTAIN`) and S2-T-P15 (any unexpected role)
~~~~

**M-14** · matrix line 145 · within line · RP-14

Frozen text:

~~~~text
identity and actor columns are immutable
~~~~

Replacement:

~~~~text
identity, actor and expiry columns are immutable
~~~~

**M-15** · matrix line 145 · within line · RP-14

Frozen text:

~~~~text
assert `UPDATE cases SET actor_key = …` fails
~~~~

Replacement:

~~~~text
assert `UPDATE cases SET actor_key = …` and `UPDATE cases SET expires_at = …` both fail
~~~~

**M-16** · matrix line 152 · within line · DCR-02, DCR-03

Frozen text:

~~~~text
S2-T-P07, S2-T-P10 and S2-T-P12
~~~~

Replacement:

~~~~text
S2-T-P07, S2-T-P10, S2-T-P12 and S2-T-P15; `auth` is checked in full as a project schema, not skipped
~~~~

**M-17** · matrix line 158 · within line · DCR-06, DCR-08

Frozen text:

~~~~text
S2-T-A01, S2-T-A02 and S2-T-U05
~~~~

Replacement:

~~~~text
S2-T-A01, S2-T-A02, S2-T-A04, S2-T-A05 and S2-T-U05
~~~~

**M-18** · matrix line 163 · within line · DCR-04

Frozen text:

~~~~text
retries only `503` |
~~~~

Replacement:

~~~~text
retries only `503`, at most three attempts in all and only from G5 (DEC-08) |
~~~~

**M-19** · matrix line 163 · within line · DCR-04

Frozen text:

~~~~text
reuses the exact body and `update_id`
~~~~

Replacement:

~~~~text
reuses the exact body and `update_id`, that a fourth attempt never happens, and that `400`, `401` and `404` are never resent
~~~~

**M-20** · matrix line 187 · within line · DCR-02, DCR-03

Frozen text:

~~~~text
S2-T-P01 to S2-T-P07 and S2-T-P10
~~~~

Replacement:

~~~~text
S2-T-P01 to S2-T-P07, S2-T-P10 and S2-T-P15
~~~~

**M-21** · matrix line 197 · within line · DCR-03, DCR-09

Frozen text:

~~~~text
S2-T-P08 and S2-T-P09
~~~~

Replacement:

~~~~text
S2-T-P08, S2-T-P09, S2-T-P14 and S2-T-P15
~~~~

**M-22** · matrix line 215 · within line · DCR-07

Frozen text:

~~~~text
Review the change scope of every other gate
~~~~

Replacement:

~~~~text
Review the change scope of every other gate; confirm that the workflow G7 publishes is byte-identical to the one accepted at G4
~~~~

**M-23** · matrix line 239 · within line · DCR-04

Frozen text:

~~~~text
19 entries with revisions
~~~~

Replacement:

~~~~text
25 entries with revisions, including DEC-03, 04, 07, 08 and 09
~~~~

**M-24** · matrix line 240 · within line · DCR-04

Frozen text:

~~~~text
Review OD-1 and OD-4 wording
~~~~

Replacement:

~~~~text
Review §16.1 and the OD-1 and OD-4 rows: each value cites its acceptance under DEC-09
~~~~

**M-25** · matrix line 278 · within line · DCR-08

Frozen text:

~~~~text
If added, must increment revision
~~~~

Replacement:

~~~~text
Closed for a pending change by `cancel` (DEC-07); `close` stays unreachable
~~~~

**M-26** · matrix line 289 · within line · DCR-08

Frozen text:

~~~~text
| 85 |
~~~~

Replacement:

~~~~text
| 86 |
~~~~

**M-27** · matrix line 290 · within line · DCR-08

Frozen text:

~~~~text
| 29 |
~~~~

Replacement:

~~~~text
| 28 |
~~~~

**M-28** · matrix line 294 · within line · Revision

Frozen text:

~~~~text
81 distinct
~~~~

Replacement:

~~~~text
86 distinct
~~~~

**M-29** · matrix line 298 · within line · DCR-08

Frozen text:

~~~~text
116 = 85 test + 29 review + 2 partial + 0 blocked.
~~~~

Replacement:

~~~~text
116 = 86 test + 28 review + 2 partial + 0 blocked. Revision 3 moved S2-CF-08 from `review` to `test`, because the cancel command now exists to be tested.
~~~~

**M-30** · matrix line 300 · within line · DCR-08

Frozen text:

~~~~text
therefore 81 `test`, 10 `review` (S2-DB-07, S2-CF-03, S2-CF-08, S2-CF-09,
~~~~

Replacement:

~~~~text
therefore 82 `test`, 9 `review` (S2-DB-07, S2-CF-03, S2-CF-09,
~~~~

**M-31** · matrix line 316 · within line · Revision

Frozen text:

~~~~text
recorded; G1 signature outstanding
~~~~

Replacement:

~~~~text
recorded; G1 status is in the freeze record
~~~~

**M-32** · matrix line 330 · within line · DCR-04

Frozen text:

~~~~text
| Denial-limit parameters | G5 tuning |
~~~~

Replacement:

~~~~text
| Denial-limit parameters — accepted as written, DEC-09 | G5 tuning |
~~~~

**M-33** · matrix line 331 · within line · DCR-05

Frozen text:

~~~~text
| Live-case cap value | G5 |
~~~~

Replacement:

~~~~text
| Live-case cap value — accepted: 20, DEC-09 | G5 only; it no longer blocks G8 |
~~~~

**M-34** · matrix line 332 · within line · DCR-05

Frozen text:

~~~~text
| Purge scheduler | G8 |
~~~~

Replacement:

~~~~text
| Purge scheduler — accepted: external, DEC-09 | G8, which waits for it to be in place |
~~~~

**M-35** · matrix line 339 · insert after · Revision

Follows the line that begins: “**Revision 2 — 2026-11-10.** Delta review after OD-3 was decided as Option A (A-plain) ...”

~~~~text

**Revision 3 — 2026-12-29.** Delta review against design revision 8. Re-issued `S2-CF-08` (`review` → `test`; the cancel command). Extended the evidence of `S2-DB-01`, `S2-CF-01`, `S2-CF-04`, `S2-CF-06`, `S2-SEC-02`, `S2-SEC-03`, `S2-SEC-10`, `S2-RT-01`, `S2-ER-01`, `S2-ER-06`, `S2-TM-07`, `S2-TS-03`, `S2-GT-05`, `S2-OD-03` and `S2-OD-04`. Added test IDs `S2-T-C11`, `S2-T-C12`, `S2-T-A05`, `S2-T-P14` and `S2-T-P15`. Counts moved from 85/29/2/0 to 86/28/2/0; the row set is unchanged at 116, no ID was renumbered and no requirement was removed. The revision-2 file is preserved unchanged at `docs/designs/phase-1.5-stage2-acceptance-matrix.md`.
~~~~


## 6. Matrix delta

| Count | Revision 2 | Revision 3 |
|---|---|---|
| Requirement rows | 116 | 116 |
| `test` / `review` / `partial` / `blocked` | 85 / 29 / 2 / 0 | 86 / 28 / 2 / 0 |
| Test IDs | 81 | 86 |
| Test IDs no requirement row cites | 2 (`S2-T-A04`, `S2-T-U01`) | 0 |
| Decision-log entries | 20 (the matrix said 19) | 25 |

| Row | Change | From |
|---|---|---|
| S2-DB-01 | PostgREST check replaced by the five-part isolation proof | DCR-02 |
| S2-CF-01 | 14 named refusal cases | DCR-01 |
| S2-CF-04 | Cites `S2-T-A04` | DCR-06 |
| S2-CF-06 | Cites `S2-T-C12` | DCR-08 |
| S2-CF-08 | Reworded for the cancel command; `review` → `test`; gate G1 → G5, G7; OD-1 reference corrected to DEC-07 | DCR-04, DCR-08 |
| S2-SEC-02, S2-SEC-10, S2-TM-07, S2-TS-03 | Cite `S2-T-P14` and/or `S2-T-P15` | DCR-03, DCR-09 |
| S2-SEC-03, S2-RT-01 | The service cannot update `expires_at` | RP-14 |
| S2-ER-01 | Cites `S2-T-A04` and `S2-T-A05` | DCR-06, DCR-08 |
| S2-ER-06 | Three attempts in all; starting gate | DCR-04 |
| S2-GT-05 | G7 may publish only what G4 built | DCR-07 |
| S2-OD-03, S2-OD-04 | Log count; accepted values | DCR-04 |

| New test | Proves | Env | Gate |
|---|---|---|---|
| S2-T-C11 | Cancel against confirm: one winner | E3 | G5 |
| S2-T-C12 | Repeated cancel: same answer, nothing moves | E3 | G5 |
| S2-T-A05 | Cancel reply: no token, no staged value | E1 | G7 |
| S2-T-P14 | `MAINTAIN` anywhere fails readiness | E5 | G6 |
| S2-T-P15 | A grant to any unexpected role fails readiness | E5 | G6 |

No row was added or removed, and no ID was renumbered.

## 7. What does not change

- **OD-3 Option A.** No confirmation token is generated, sent or stored.
- **Six tables**, their columns and indexes. The schema changes are one check, two allowed values and one permission removed.
- **Retention:** 30 days after expiry, 31 days for denials, 1 year for the purge record, 1 day for counters.
- **Synthetic data only.** Clinical recommendations stay disabled.
- **The eight gates**, their order and separate approvals. G4 is still the only gate that edits n8n.
- **Function `EXECUTE` outside `case_store`** is still not newly denied.
- **Residual risks** RR-1 to RR-8. In particular, a stolen runtime password can still act as any user (RR-1), and the owner can still rewrite the audit (RR-2).
- **DEC-06:** confirmations do not show the value, for synthetic testing only. Revisit before real use.
- **DEC-10** is still partly open: drug records, clinical audit, feedback, and the legal minimum after discharge.
- **DEC-01 and DEC-02** still need their own migrations. An administrator can still give themselves the pharmacist role, and authors can still approve their own drafts.

## 8. Signing procedure

Nothing here has been done. **Signing reopens G1.** The 2026-11-10 closure covered revision 7 and matrix 2, so G2's authorization lapses until you sign a new closure. No database work happens before then.

1. **Review points: answered** on 2026-12-29 (section 2). Any further change goes into this draft first.
2. **Check the starting files.** Both must match the hashes at the top of this draft. Compare the committed bytes too: this repository has `core.autocrlf=true` and no `.gitattributes`, so a fresh Windows checkout can change line endings and give a different file hash with no real edit.

   ```bash
   sha256sum docs/designs/phase-1.5-stage2-persistent-case-storage.md docs/designs/phase-1.5-stage2-acceptance-matrix.md
   git show HEAD:docs/designs/phase-1.5-stage2-persistent-case-storage.md | sha256sum
   git show HEAD:docs/designs/phase-1.5-stage2-acceptance-matrix.md | sha256sum
   ```

3. **Copy, never edit in place.** Revision 7 and matrix 2 stay where they are, unchanged.

   | Copy from | To |
   |---|---|
   | `docs/designs/phase-1.5-stage2-persistent-case-storage.md` | `docs/designs/phase-1.5-stage2-persistent-case-storage-rev8.md` |
   | `docs/designs/phase-1.5-stage2-acceptance-matrix.md` | `docs/designs/phase-1.5-stage2-acceptance-matrix-rev3.md` |

4. **Apply** every edit in sections 4 and 5 to the copies. Then check that the counts match section 6, and that revision 7 and matrix 2 still have their old hashes.
5. **Hash** the two new files, with sizes and line counts.
6. **You review the difference** between old and new files and approve revision 8 / matrix 3 by hash.
7. **Supplement the freeze record**, adding without rewriting history:
   - §1: the new pair and hashes as current; revision 7 / matrix 2 as superseded, preserved in place.
   - §8: one log line each for the approval, the reopening of G1 and, later, its closure.
   - §9: G1 "Reopened by revision 8"; G2 "Suspended until G1 closes again"; G8 "OD-6 still to be put in place", which removes OD-4 from line 158.
   - The signed list of all 13 decisions that the design asks for at G1: OD-3 = A, and the other twelve accepted under DEC-09.
8. **Fresh G1 closure**, a separate signature from step 6, using the wording below. Only then may G2 start.
9. **Update the documents that point to revision 7:** the decision record (DEC-04 clarified to a separate server; `expires_at` removed), the safety contract (OPS-15, OPS-16, OPS-18, INT-07, DATA-15 and the DCR table, adding DCR-09 and RP-14), the correction register and the current-state page. Their line references are to revision 7.

> **G1 closure, revision 8 / matrix 3 — NOT SIGNED.**
> I have reviewed design revision 8 (SHA-256 `________`) and matrix revision 3 (SHA-256 `________`). I close G1 against them. This authorizes G2 only, on a separate throwaway PostgreSQL 18 server. It does not authorize G3 to G8, any change to my own PostgreSQL server or `clinova_dev`, n8n publishing, deployment or real data.
> Hashes checked by me: yes / no. Name: ________ Date: ________

## 9. Evidence still missing

This draft closes none of these. None has been run.

| ID | Missing | Who |
|---|---|---|
| OPS-08 | Checks on your own PostgreSQL server | You |
| AUTH-11 | The November refusal tests repeated on PostgreSQL 18 | You |
| INT-12 | Failure tests on n8n Cloud | You |
| — | Independent review of the design, this draft and Stage 1 | Someone other than the author |

Every test named for Stage 2 is planned, not run: 0 of 116 rows are accepted.

## 10. Checks made on this draft

A temporary script, separate from the one that wrote this file, read the edits back out of it and applied them to temporary copies.

- All 95 design edits and 35 matrix edits matched the frozen text at the stated lines.
- The result has the counts in section 6. The 116 requirement IDs are the same, in the same order, in both files, and no test ID was lost or repeated.
- Every one of the 86 test IDs is cited by at least one requirement row.
- No table changed its column count, and every code block is closed.
- Both frozen files still had the hashes at the top of this draft afterwards.

**Not checked:** the SQL was not run. No test suite applies to this file. PostgreSQL behaviour for ACLs, `aclexplode`, `acldefault` and `MAINTAIN` was taken from the PostgreSQL 18 documentation. The author of this draft made these checks, so they are not an independent review.
