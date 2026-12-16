---
id: B02
title: Safe division script
phase: 1
model: sonnet
model_reason: a guard (division by zero) whose tests must really detect a missing guard
effort: medium
challenge: true
depends_on: []
parallel_batch: 1A
owned_files:
  - src/safe-div.sh
  - tests/safe-div.test.sh
resources: []
token_estimate: 0.4M
verification:
  - "sh tests/safe-div.test.sh"
definition_of_done:
  - "sh src/safe-div.sh 6 3 prints 2 and exits 0 (tests/safe-div.test.sh)"
  - "sh src/safe-div.sh 6 0 prints nothing on the standard output, writes a message on the standard error and exits 2 (tests/safe-div.test.sh)"
  - "sh src/safe-div.sh with fewer than two arguments exits 64 (tests/safe-div.test.sh)"
---

## Launch prompt
You carry out B02 on the branch task/B02. Read DISCOVERY.md first.
Change nothing outside owned_files. Ask no question:
if you are blocked, finish with the status blocked and say why.
Return your report in the requested format: status, changed files,
deviations from the plan, findings useful to the next tasks.

## Useful context
Fixed benchmark task of the orchestre plugin. It runs next to B03: their files are disjoint.

## Implementation notes
Integer division with `$((a / b))`. The test script runs the three cases above and exits non-zero on the first that differs.

## Out of scope
Everything else in the repository.
