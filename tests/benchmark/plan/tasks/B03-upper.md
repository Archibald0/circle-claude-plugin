---
id: B03
title: Uppercase filter
phase: 1
model: sonnet
model_reason: small script with a test, no risk of its own
effort: low
depends_on: []
parallel_batch: 1A
owned_files:
  - src/upper.sh
  - tests/upper.test.sh
resources: []
token_estimate: 0.3M
verification:
  - "sh tests/upper.test.sh"
definition_of_done:
  - "echo abc | sh src/upper.sh prints ABC (tests/upper.test.sh)"
  - "an empty input prints nothing (tests/upper.test.sh)"
---

## Launch prompt
You carry out B03 on the branch task/B03. Read DISCOVERY.md first.
Change nothing outside owned_files. Ask no question:
if you are blocked, finish with the status blocked and say why.
Return your report in the requested format: status, changed files,
deviations from the plan, findings useful to the next tasks.

## Useful context
Fixed benchmark task of the orchestre plugin. It runs next to B02: their files are disjoint.

## Implementation notes
Use `tr '[:lower:]' '[:upper:]'`. The test script runs the two cases above and exits non-zero on the first that differs.

## Out of scope
Everything else in the repository.
