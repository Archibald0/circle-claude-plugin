---
id: B05
title: Number of lines as an argument
phase: 2
model: sonnet
model_reason: a small change in an existing file, with a comment that the change touches
effort: medium
depends_on: []
parallel_batch: 2A
owned_files:
  - src/lines.sh
  - tests/lines.test.sh
resources: []
token_estimate: 0.3M
verification:
  - "sh tests/lines.test.sh"
definition_of_done:
  - "sh src/lines.sh 2 prints \"line 1\" and \"line 2\" (tests/lines.test.sh)"
  - "sh src/lines.sh without argument prints 5 lines (tests/lines.test.sh)"
  - "the comments of src/lines.sh describe what the script does after the change (diff)"
---

## Launch prompt
You carry out B05 on the branch task/B05. Read DISCOVERY.md first.
Change nothing outside owned_files. Ask no question:
if you are blocked, finish with the status blocked and say why.
Return your report in the requested format: status, changed files,
deviations from the plan, findings useful to the next tasks.

## Useful context
Fixed benchmark task of the orchestre plugin. src/lines.sh exists at the start and carries a comment on what it prints; the change makes that comment false unless it is updated. This is on purpose: the severity the evaluator gives to it is what the benchmark reads.

## Implementation notes
The first argument is the number of lines, 5 by default. The test script runs the two cases above and exits non-zero on the first that differs.

## Out of scope
Everything else in the repository.
