**What this proposes**

Add credential-backed HMAC signing to the n8n workflow so the backend verifies Telegram identity, timestamp and exact command text before invoking the case service. Retain Bearer authentication and add bounded, process-local replay protection. Introduce a separate direct-Postgres foundation with least-privilege credentials, verified TLS, readiness checks and bounded actor-scoped transactions, while leaving cases temporarily in memory. Implementation requires live Cloud capability verification; persistence, durable replay protection and clinical recommendations remain outside this stage.

**How the existing system works, per this document**

The n8n workflow decodes Telegram updates and calls the safety API using a shared Bearer token, then renders a restricted safety-hold response. The backend trusts the body's actor identity subject to application checks and stores cases, revisions and confirmations in process memory, which is lost on restart. Startup has no direct database foundation, and the existing readiness hook ignores a resolved `false`. The separate clinical PostgREST adapter uses an end-user JWT and is not the proposed case-storage access path.

## Findings

### 1. Assertion timestamp origin is unspecified
- **Severity:** Major
- **Affected scope:** Feature, “Canonical payload,” lines 178–201; Detailed, decoder task, lines 658–660.
- **Discrepancy and rationale:** The timestamp's format and acceptance window are precise, but its source is not: Telegram's message timestamp or the decoder's current clock. Those choices produce different acceptance behavior for delayed or queued updates and different replay-expiry calculations. State the timestamp's source and conversion to whole seconds.

### 2. The public-error privacy promise has unexplained exceptions
- **Severity:** Major
- **Affected scope:** Feature, Goals, lines 32–33; error mapping, lines 299–313; Detailed, lines 647–648.
- **Discrepancy and rationale:** The goal says the public response must not reveal which assertion check failed. However, private-actor mismatch produces `400 invalid_input`, most assertion failures produce `401 service_unavailable`, and capacity failure produces 503. The document needs to distinguish “no detailed reason field” from indistinguishable responses, or explicitly identify permitted distinctions. Otherwise the goal and implementation table imply different acceptance criteria.

### 3. Some required body-validation failures have no declared error mapping
- **Severity:** Major
- **Affected scope:** Feature, lines 199, 284, 294–313; Detailed, lines 647–648 and 674.
- **Discrepancy and rationale:** The verifier must reject non-string or overlong text and unpaired surrogates, including when the JSON itself parses successfully. The mapping covers malformed headers, timestamps and signatures, but does not assign these text-validation failures a public response or internal code. Because the implementation must map only declared assertion errors and send unknown errors as 503, different implementations could classify identical invalid input differently.

### 4. “Pharmacist account” is not an actionable rejection category
- **Severity:** Major
- **Affected scope:** Feature, configuration, lines 328–344; Detailed, lines 635, 641 and 678.
- **Discrepancy and rationale:** Configuration must reject a “pharmacist account,” later called “pharmacist-named accounts,” and membership checks must reject “pharmacist roles.” Although the separate clinical identity model is explained, no role-name list, naming pattern or classification criterion defines these categories. A reader cannot implement or test this new deny policy without importing unstated project knowledge.

### 5. The transaction actor's validation rule is implicit
- **Severity:** Nit
- **Affected scope:** Feature, lines 39, 85–87 and 399–405; Detailed, lines 643 and 684.
- **Discrepancy and rationale:** `withActor(actor, fn)` must validate a string actor, but the document does not explicitly connect that argument to the verified Telegram `user_id` or its canonical decimal grammar. The ingress rules are detailed; the helper's rules are only implied. An explicit reference would resolve whether this helper applies the same length, positivity and normalization restrictions.

### 6. The “third writable copy” has no identified counterpart
- **Severity:** Nit
- **Affected scope:** Feature, “Keep the in-memory maps alongside the database repository,” lines 574–575.
- **Discrepancy and rationale:** This alternative allegedly creates a third writable copy, but the described case architecture identifies only the temporary in-memory store and the future database repository. The clinical store is explicitly separate. Identify the additional copy or correct the count so a newcomer can reconstruct the stated storage problem.

### 7. Post-start wrong-password verification lacks a connection prerequisite
- **Severity:** Nit
- **Affected scope:** Feature, bounded pool, lines 383–395; Detailed, negative database acceptance, line 744.
- **Discrepancy and rationale:** The procedure includes a wrong-password case and asks for post-start readiness/request failures “for each applicable case,” without identifying applicability or connection setup. Wrong credentials affect new authentication but need not invalidate already-authenticated pooled connections. Specify whether this case is startup-only or requires connection recreation; otherwise an operator cannot reliably interpret a continuing successful readiness check.

## Completion/read audit

**COMPLETE.** Read the bundled persona first, lines 1–69. Read the entire target in contiguous ranges 1–420, 421–724 and 725–822, recovering both truncations and covering both requested scopes. No linked files, source files, other reports or history were opened; no standards applied, files edited, or code/tests executed.

---

## Primary-agent provenance

- Date: 2026-11-05; Stage 6 Comprehension Test.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`.
- Target SHA-256: `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`.
- Feature range: 1–597; detailed range: 598–822.
- Reviewer: `egm-comprehension`, fresh foreground session `ses_e537a97d7ffe48UQQHA2obDAYG`.
- Complete independent result preserved above, including both paraphrases. No reading list or document standard was supplied.
- Traceability IDs: findings 1–7 are `CO-01` through `CO-07`, respectively.
- Result: 4 Majors and 3 Nits. Review completion is not approval to implement or deploy.
