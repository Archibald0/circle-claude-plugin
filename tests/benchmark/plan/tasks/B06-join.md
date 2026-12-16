---
id: B06
title: Join script
phase: 2
model: sonnet
model_reason: small script with a test
effort: low
depends_on: []
parallel_batch: 2A
owned_files:
  - src/join.sh
  - tests/join.test.sh
resources: []
token_estimate: 0.3M
verification:
  - "sh tests/join.test.sh"
definition_of_done:
  - "sh src/join.sh , a b c prints a,b,c (tests/join.test.sh)"
  - "sh src/join.sh , a prints a (tests/join.test.sh)"
---

## Launch prompt
You carry out B06 on the branch task/B06. Read DISCOVERY.md first.
Change nothing outside owned_files. Ask no question:
if you are blocked, finish with the status blocked and say why.
Return your report in the requested format: status, changed files,
deviations from the plan, findings useful to the next tasks.

## Useful context
Fixed benchmark task of the orchestre plugin. It runs next to B04 and B05: their files are disjoint.

## Implementation notes
The first argument is the separator, the others are joined with it. The test script runs the two cases above and exits non-zero on the first that differs.

## Out of scope
Everything else in the repository.
