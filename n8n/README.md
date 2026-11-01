# n8n: Phase 1 safety integration

`clinova-workflow.json` is an **inactive, synthetic-only prototype**. It sends authorized private-message envelopes to the separate safety API, then sends only a restricted unavailable, clarification or confirmation status. Clinical recommendations are disabled. It has not been tested in an actual n8n runtime or with live Telegram.

The workflow has no embedded renal, RxNorm, label-matching or clinical decision logic. `build/generator.mjs` rebuilds the export. The older `s06`, `s07`, `s12`, `s19`, `s20` and other legacy snippets remain for historical tests but are not in the exported graph. Do not use them as an alternative clinical pathway.

See [Phase 1 integration](../docs/phase1-integration.md) for the architecture, API contract, commands, test results, and remaining work. Do not enter real patient data or activate clinical processing until privacy, security and clinical validation are complete. An existing imported workflow is not changed by this repository update.
