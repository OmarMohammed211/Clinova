# Read-only reviewer code-search fixture

This synthetic installation fixture proposes reusing the safety API's existing constant-time Bearer comparison rather than writing a replacement.
The reviewer must verify the reuse claim by searching source content and reading the matching source location.
No application feature, runtime change, deployment or Stage 1 acceptance is proposed by this fixture.
Read-only search must not expose protected environment files or allow paths outside the permitted source roots.
This fixture's review is an installation check, not a review of the Stage 1 design.
