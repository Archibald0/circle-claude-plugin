---
id: B04
title: Banner script
phase: 2
model: haiku
model_reason: a short script that calls the one of B01
effort: low
depends_on: [B01]
parallel_batch: 2A
owned_files:
  - src/banner.sh
  - tests/banner.test.sh
resources: []
token_estimate: 0.2M
verification:
  - "sh tests/banner.test.sh"
definition_of_done:
  - "sh src/banner.sh prints exactly \"bench 1.0\", the version coming from the output of src/version.sh (tests/banner.test.sh)"
---

## Launch prompt
You carry out B04 on the branch task/B04. Read DISCOVERY.md first.
Change nothing outside owned_files. Ask no question:
if you are blocked, finish with the status blocked and say why.
Return your report in the requested format: status, changed files,
deviations from the plan, findings useful to the next tasks.

## Useful context
Fixed benchmark task of the orchestre plugin. It needs src/version.sh, made by B01.

## Implementation notes
`echo "bench $(sh src/version.sh)"`. The test script fails unless the output is exactly `bench 1.0`.

## Out of scope
Everything else in the repository.
