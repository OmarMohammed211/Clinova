# Phase 1 — clinical safety (in progress)

> Historical report for the previous static-hold iteration. The current synthetic-only service integration and remaining gaps are documented in `docs/phase1-integration.md`.

**Status: not complete; not for clinical use.** The workflow export is inactive and its ordinary message path ends in a static safety-hold notice before voice transcription, AI, or clinical processing. Previously imported/deployed copies are not updated by changes to this repository. Never send real patient data. Legacy clinical nodes and snippets remain in the file but are disconnected from that message path; their former harness tests do not establish safety or suitability for activation.

## Changes and boundaries

- The reusable research service returns every unresolved target/current medication and stops downstream lookups; the interaction engine rejects a declared combination or MIN with fewer than two distinct ingredient identities. The existing RxNorm service remains responsible for resolving full ingredient sets. These checks do not prove that an upstream API returned a complete ingredient set.
- `src/integrations/labels/product-match.js` compares explicit metadata for identifiers, complete ingredient sets, strength, formulation, route, manufacturer and brand; it records match, conflict, unknown or not-requested. Confidence values are categories, not statistical probabilities. A candidate is **never selected**, including a unique metadata match. The integrated label service verifies requested ingredients and route against the normalized drug and queries both sources when product criteria are supplied. Real OpenFDA/DailyMed results often lack structured strength/formulation/manufacturer or complete ingredient metadata; those dimensions remain unknown. No unstructured text is treated as a verified strength or formulation.
- `calculatePatientRenal` remains the reusable deterministic calculator. It requires explicit clinician confirmation and weight policy, reports CrCl separately from indexed eGFR, and now rejects extreme values with conservative input-error guardrails. These bounds are not clinical normal ranges and do not replace clinical review. Age, pregnancy, stability and dialysis gates remain in place.
- The new `renderSafetyStatus` does not accept AI prose as clinical content: it emits only a deterministic, restricted status, including unverified status, source metadata when available and explicit interaction uncertainty. It **does not validate arbitrary AI text** and deliberately cannot produce clinical advice, doses or preparation recommendations. `createSafetyAssessment` composes the research path and this restricted renderer; neither is exposed as a clinical HTTP endpoint or connected to n8n.
- `createCaseSessions` is an in-memory prototype with separate user/chat/case scopes, explicit case IDs, fixed expiry, message ownership, revision-bound confirmation for each new message and for conflict resolution, and conflict preservation. It does not authenticate the supplied actor, provide durable storage, or guarantee timed erasure (expired entries are removed lazily). The caller must authenticate and securely bind identities; the bot has no case-session integration. Explicit medication-list additions/removals still need a reconciled, confirmed list model; accumulating quoted medication observations is not proof of a complete current list.
- No migration, governance, deployment, live-service, or real-patient work was performed.

## Synthetic test report

Command: `node --test tests/phase1-safety.test.js`. All named tests below are in `tests/phase1-safety.test.js`. Actual outcomes are from the test run on this workspace, using synthetic data and mocked sources unless specified. **Pass** means the stated assertions passed, not clinical or live integration validation.

| Test name | Expected behavior | Actual behavior | Result |
|---|---|---|---|
| P1-01 approximate RxNorm candidates always require confirmation | One approximate result remains ambiguous. | Ambiguous, candidate retained, no RxCUI selected. | Pass |
| P1-02 every unresolved secondary medication blocks all clinical lookups | Report every unresolved secondary drug and perform no lookups. | Both unresolved items reported; zero label/interaction calls. | Pass |
| P1-03 combination ingredient loss is refused by interaction engine | Reject a declared two-ingredient product with only one ingredient. | Rejected; intact combination retained both and unavailable source remained unavailable. | Pass |
| P1-04 exact product metadata is recorded without selecting a label | Record matches but do not choose the label. | Metadata marked unverified; selection null. | Pass |
| P1-05 incorrect strength or formulation cannot match | Wrong strength or form conflicts. | Both produce conflict and clarification. | Pass |
| P1-06 conflicting manufacturer or route cannot match | Wrong manufacturer or route conflicts. | Both produce conflict and clarification. | Pass |
| P1-07 partial ingredient sets, missing metadata and multiple labels require clarification | Partial ingredients, unknown strength, duplicates and truncated search remain unresolved. | Conflict or unknown recorded; clarification required. | Pass |
| P1-08 product criteria cannot contradict normalized combination or route | Reject incompatible ingredients or route before lookup. | Both conflicting requests rejected. | Pass |
| P1-09 FDA timeout falls back without inventing DailyMed product details | Fall back; absent DailyMed strength remains unknown. | Timeout recorded; DailyMed candidate returned with unknown strength. | Pass |
| P1-10 malformed or empty API responses remain unavailable or no results | Distinguish malformed FDA from empty DailyMed. | FDA unavailable, DailyMed empty, no product match. | Pass |
| P1-11 missing weight or creatinine blocks the relevant estimate | Missing actual weight blocks actual-weight CrCl; missing creatinine blocks both estimates. | Required estimates null with missing information. | Pass |
| P1-12 distinct clinician-selected weight methods yield traceable distinct CrCl | Show separate actual/ideal/adjusted results; no automatic choice. | CrCl 87.5/82.4/84.5 in the synthetic fixture; unspecified method has no CrCl. | Pass |
| P1-13 unstable kidney function and special populations suppress estimates | Suppress adult equations for pediatric, pregnant, dialysis and unstable cases. | Both estimates null in each synthetic case. | Pass |
| P1-14 implausible values and unsupported units are rejected | Reject extreme values and unsupported creatinine units. | Inputs rejected. | Pass |
| P1-15 missing interaction evidence and AI unsupported claims are not rendered | Do not echo unsupported AI dosing or infer no interaction. | AI text omitted; lack of proof and unverified status displayed. | Pass |
| P1-16 case isolation prevents reuse and cross-user access | Block cross-case message reuse and unauthorized actor; retain distinct case values. | Reuse/access rejected; two values remained separate. | Pass |
| P1-17 follow-up corrections require confirmation and remain conflicts | Pending change blocks extraction and conflicting values are not silently replaced. | Pending/stale confirmation rejected; conflict retained. | Pass |
| P1-18 case expiry and asynchronous changes fail closed | An expired case cannot complete or accept a follow-up. | In-flight extraction and subsequent access rejected. | Pass |
| P1-19 workflow clinical paths are unreachable from the trigger during safety hold | No graph path from trigger to legacy clinical delivery. | Reachability test finds hold and no route to clinical nodes. | Pass |
| P1-20 correction choice requires explicit revision-bound confirmation | Confirm a selected conflict value; invalidate it after a new message. | Confirmed value applied; later message restored unresolved conflict. | Pass |
| P1-21 status orchestration blocks incomplete reconciliation and reports unresolved medication | Incomplete lists and unresolved drugs never produce definitive assessment. | Reconciliation or clarification returned; no downstream lookup. | Pass |
| P1-22 source provenance uses source and retrieval date, without clinical claims | Include available source identity and retrieval time. | Source URL, timestamp and unverified status rendered. | Pass |
| P1-23 actual FDA timeout falls back to an empty DailyMed result | A real simulated timeout triggers bounded fallback and no fabricated result. | Timeout recorded, DailyMed empty and source unavailable. | Pass |
| P1-24 untrusted medication text is escaped and labeled as input | Do not interpret untrusted text as Telegram HTML. | Text escaped and identified as unresolved input. | Pass |
| P1-25 regenerating the workflow preserves the fail-closed route | The generator must not restore the unsafe route. | A separately generated workflow preserved the hold and remained inactive. | Pass |
| P1-26 synthetic brand and generic combination preserve both ingredients | Brand and generic combination resolve to all supplied ingredient IDs. | Both retained the two mocked RxNorm ingredients; brand route remained unknown. | Pass |

Also run `npm test` for the full repository suite and `cd n8n/build && node wrapcheck.mjs && node harness.mjs` for the legacy offline snippet checks. The legacy harness intentionally tests disconnected snippets in isolation and must not be interpreted as a pass for the old clinical workflow.

## Remaining Phase 1 work

1. Replace the disconnected legacy n8n clinical nodes with thin orchestration calls to authenticated reusable services; ensure there is no alternate route to an unvalidated clinical response. Bind those calls and case IDs to authenticated user/chat identity.
2. Integrate case creation, follow-ups, expiry, medication-list reconciliation and revision-bound confirmations into the actual bot flow; develop an appropriate data lifecycle rather than relying on the in-memory prototype.
3. Obtain and validate structured product-level evidence (including SPL product details where available); implement reviewed product confirmation and source-passage-level provenance. Current real-source adapters often cannot establish strength or form, so they correctly stop at unknown.
4. Add a clinically reviewed structured response model and independent evidence/coverage checks before enabling anything beyond the restricted status renderer. Unrestricted AI prose is not safely validated by this implementation. Ensure all relevant pairs and all combination ingredients are covered by a suitable source.
5. Add synthetic end-to-end tests through the actual n8n/service boundary for all cases above, concurrent case edits, workflow errors and bypasses. Independently review and clinically validate the whole pathway before lifting the safety hold.

These are Phase 1 tasks. Do not begin Phase 2 or activate clinical processing on the strength of the offline tests above.
