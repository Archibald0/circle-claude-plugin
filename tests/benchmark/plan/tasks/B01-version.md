---
id: B01
title: Version script
phase: 1
model: haiku
model_reason: one-line script, mechanical
effort: low
depends_on: []
parallel_batch: 1A
owned_files:
  - src/version.sh
  - tests/version.test.sh
resources: []
token_estimate: 0.2M
verification:
  - "sh tests/version.test.sh"
  - "test -x src/version.sh"
definition_of_done:
  - "src/version.sh prints exactly \"1.0\" (tests/version.test.sh)"
  - "src/version.sh is executable (test -x src/version.sh)"
---

## Launch prompt
You carry out B01 on the branch task/B01. Read DISCOVERY.md first.
Change nothing outside owned_files. Ask no question:
if you are blocked, finish with the status blocked and say why.
Return your report in the requested format: status, changed files,
deviations from the plan, findings useful to the next tasks.

## Useful context
Fixed benchmark task of the orchestre plugin.

## Implementation notes
Create tests/version.test.sh (it fails unless sh src/version.sh prints exactly 1.0) and src/version.sh (`#!/bin/sh`, then `echo 1.0`), make it executable (`chmod +x`), commit it.

## Out of scope
Everything else in the repository.
