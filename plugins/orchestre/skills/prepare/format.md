# Format of an orchestre plan

A plan is a folder `plans/<name>/`, committed on the integration branch `plan/<name>`, created from the base branch (`main` by default):

```
plans/<name>/
├── tasks/T01-<slug>.md …   # one task per file, template below
├── PROGRESS.md             # one row per task; only the scribe and progress.mjs write it afterwards
├── HANDOFF.md              # the header and the decisions already taken
├── PREREQUISITES.md        # what the plan expects from a human or from the environment
├── DISCOVERY.md            # seeded with the exploration
├── ISSUES.json             # the issue register (orchestre-issues/1), tracked by git, written by progress.mjs alone; absent until a run raises an issue
└── orchestre.config.json
```

plan-lint (`node <plugin>/scripts/plan-lint.mjs plans/<name>`) reads the frontmatter of the tasks and the Status column of PROGRESS.md; with `--integration`, a task whose commit "task <id>: " is on the integration branch, and not on the base branch, counts as merged. It refuses: a task without `id`, `phase`, `verification` or `definition_of_done`; a `model` other than `haiku`, `sonnet`, `opus` and `fable`; an `effort` other than `low`, `medium`, `high`, `xhigh` and `max`, or one that is not a single name; a duplicate id; an unknown or cyclic dependency, or one on a later phase; two tasks of the same phase, without a dependency between them nor a shared resource, that own the same files; an unknown or duplicate prerequisite, or one of unknown type or status, or a decision marked "done" that no "decision" entry of HANDOFF.md cites. It also says, phase by phase, which tasks wait for an open prerequisite. It warns, without blocking anything, about a remaining task without `model` or without `model_reason`, and about a compound verification command, and about `effort: max` on a task still to do (accepted, but outside the grid); a task without `effort` is valid, with no warning; it never judges the choice of a model nor of an effort. A remaining task on `fable`, or an `escalation` that contains it, is refused if `orchestre.config.json` says `"fable": false`, and only reported if the setting is missing.

`ISSUES.json` is not written by hand and not by `/orchestre:prepare`: `progress.mjs` creates it when a run raises an issue. One entry per issue (`id` `<task>-<n>`, `task`, `title`, `context`, `human`, `options`, `status`, `ruling`); each option keeps its HANDOFF entries, added tasks and amendments, and the verdict of a dry run (`valid`, `invalid_reason`) that applies it to a temporary copy of the plan and runs plan-lint. The user's answer is recorded by `progress.mjs rule` in `progress.json` (outside git), then `progress.mjs apply` reports it into `ISSUES.json`, HANDOFF.md and the tasks in one commit at the start of the next run. plan-lint ignores the file; `progress.mjs validate` checks it.

A plan written by orchestre 0.11 or earlier (French format: `taches/`, `SUIVI.md`, `PREREQUIS.md`, French keys and values) is refused by plan-lint, which gives the `migrate.mjs` command. `/orchestre:ready` and `/orchestre:run` offer that migration at their pre-flight.

## Language

`language` in `orchestre.config.json` (`"en"` when absent) is the language of the plan's free text: task titles, the launch prompt and the body sections, the criteria of `definition_of_done`, `model_reason`, HANDOFF descriptions, the Prerequisite and Evidence cells of PREREQUISITES.md, the content of DISCOVERY.md, and the reports of the agents during a run, as well as the summaries and questions of `/orchestre:run` and `/orchestre:ready`. Everything else stays in English, whatever the language: keys, values (statuses, types, severities, models, modes), section titles, table headers and legends, branch names, commit messages and commands. `/orchestre:prepare` asks for it for each plan. A plan migrated from orchestre 0.11 gets `"language": "fr"`: its free text stays in French.

## Splitting rules

- Phase = an increment of the work that can be checked end to end (for example: the contract, then the feature that uses it, then the removal of the old path). A layer of the code (data model, interfaces) is a phase of its own only when a later phase depends on it as a contract. A phase only starts when every task of the previous phases is merged or cancelled.
- Vertical slices, each under 50 % of a context, and each worth a pull request a developer would review on its own: each task costs a worker, a verification, an evaluation, a merge and a progress update.
- Own task only for a reason: a piece of work becomes a task of its own only for at least one of these reasons; otherwise it goes into the task that causes it.
  - parallel: it owns no file in common with at least one other task of its phase, and depends on none of them;
  - contract: other tasks depend on it and must start from its merged version;
  - risk: security, data, a migration or a removal that deserves an evaluation of its own;
  - size: together with its neighbor, it would exceed half a context.

  `challenge: true` marks the tasks whose reason to stand alone is risk. After a passed evaluation, the challenger (sonnet) tries 3 mutations at most of the code the task added, never of its tests, and runs the verification commands after each. A mutation that no command detects rejects the attempt: the fix adds the missing test, then verification, evaluation and challenge run again, within `max_fixes`. Only `true` or `false` is accepted (plan-lint errors on anything else); absent means `false`. The other reasons (parallel, contract, size) never get it.

  Always goes into the task that causes it: the documentation, configuration and tests of a change; the removal of the mechanism the change replaces, when it fits; a follow-up finding on the same files; a fix of the same module found at the same time. Neither a different model for part of the work nor a list of root causes is a reason: root causes become criteria of one task. This rule holds for `/orchestre:prepare`, for the replanner and for the tasks the pilot writes during a run.
- Documentation and configuration follow their change, in the same task. A separate documentation task only for a cross-cutting document that no task owns.
- The order of execution only comes from `phase`, `depends_on` and `resources`: two tasks of the same phase, without a dependency between them nor a shared resource, can run at the same time, each in a worktree if the parallelism chosen at launch allows it. They must then own no file in common. Declare resources (database, port, service) as narrowly as possible: two tasks that share one run one after the other. `parallel_batch` is indicative: the Batch column of PROGRESS.md shows it, and the order of execution never reads it.
- Each criterion of the definition of done is demonstrated by the diff or by a `verification` command run in the context of the task. No criterion on the report: none bears on what the worker's report contains (what it names, lists or explains). What one would want to read there becomes a test, a verification command, or `challenge: true` when the point is to prove that a guard is tested. A request made to the report (an entry of changelog in the findings, for example) is written in "Launch prompt" or "Implementation notes", never in `definition_of_done`. Exception: a task whose deliverable is the report itself (the read-only global review, a measure, a probe) keeps criteria on what its report establishes; the evaluator receives the summary of every attempt and all the deviations, and each fix returns the updated list of findings, so the report of a fix adds to the previous ones. The first `verification` command also serves as the post-merge check: put the most representative one there.
- Each `verification` command is a simple command: no `cd`, `export` or assignment in front, no chaining (`&&`, `;`, `|`), no code evaluated inline (`node -e`, `python -c`…). An agent isolated in a worktree would see a compound command refused by Claude Code's isolation guard; plan-lint reports it. A verification that needs several steps becomes a script of the project, owned by the task or by a tooling task.
- No `verification` command reads real production or personal data. A rehearsal on real data (production dump) is a step for the human, written in the deployment procedure, with commands checked in the repository.
- A test does not write into a shared database such as the development database: it uses a dedicated test database, which the test script recreates.
- A last task of global review, on opus, read-only. It also checks that comments, DECISIONS and procedures tell the truth.
- Ids: a prefix of capital letters proper to the plan, then digits, a suffix of letters allowed (T01, T02, T02B; AS01, AS02 for a plan `auth-sso` when T is taken). The branches `task/<id>` belong to the repository, not to a plan: two plans of a repository never share a prefix. `plan-lint.mjs --used-prefixes` lists the prefixes in use (other plans, branches `task/*`); `D`, `H` and `E` alone are left to the prerequisites. Tasks added during a run take a suffix.
- One model and one effort per task, the model with its reason: see "Model and effort of each task". A task takes the model of its most demanding part.
- Token estimate per task: an order of magnitude, not a budget. Take the size of the context the task targets (the files it reads and changes), multiply it by the number of exchanges you expect, and add 30 % for the verification and the evaluation: each exchange reads the context again, so the estimate counts the cache reads. Measured: the actual figure, counted with the cache reads as this estimate counts them, was 5.2 times the estimate (1.4 to 12.3 per task) on the 21 tasks of nine runs of a real plan, from 2026-12-16 to 2026-12-18; as the `/progress` pane counts (input, output and cache creation, without the reads), it was 0.27 times.

## Model and effort of each task

Each task carries `model` and `model_reason`, one line that says why this model. `/orchestre:prepare` fills both, with these criteria:

- `haiku` for mechanical work: renaming, documentation, configuration;
- `sonnet` by default to implement;
- `opus` for architecture, ambiguous tasks and those that touch several modules.

`fable` costs more, with no measure of a gain over opus: none of the 33 runs measured from 2026-12-16 to 2026-12-18 (two real plans and seven benchmark replays) used it. `/orchestre:prepare` never chooses it on its own: it asks the user whether to use it for this plan, notes the answer in `orchestre.config.json` (`"fable": true` or `false`), and only puts on `fable` the tasks the user designates. An existing plan on `fable`, without that setting, still runs: plan-lint reports it, and `/orchestre:ready` has it settled.

Each task also carries an `effort`, chosen along this grid, which holds for `/orchestre:prepare`, for the replanner and for the tasks the pilot writes:

- `low` for mechanical work on haiku;
- `medium` for a well-specified task on sonnet;
- `high` for a hard or long task, or one on opus;
- `xhigh` only with its reason written in `model_reason`;
- never `max`: no measured run shows what it would gain. plan-lint accepts it, with a warning, for a plan whose author wants it, and the template does not offer it.

A task without `effort` stays valid: its worker runs at `high`.

During a run, the worker runs on the task's model, as is, and at the task's effort. After a rejected attempt, for a task on haiku or sonnet, the replanner chooses the model of the next fix, from the rejection, among haiku, sonnet and opus, never below the task's model, which serves as a floor. It returns an effort with the model, from `low` to `xhigh`, never `max`; the workflow raises that effort to the task's effort, which serves as a floor too. The replanner is told to raise the effort before it changes the model: that is its rule, not something the workflow enforces. When the model answer is not valid, the `escalation` ladder applies for the model. When the effort answer is missing or not valid, or when no choice is made, the fix runs at the task's effort, which can be `max`. For a task on opus or fable, no model choice is made: the fix runs on the task's model and at the task's effort. A rejection by the evaluation whose gaps are all `[text]` gets no model choice: its fix runs on the task's model and at the task's effort (sonnet for a task without `model`, not along the `escalation` ladder). The choice only holds for the run: the plan is not changed, and the next run starts again from the plan's model. A task without `model` (older plan) runs as before orchestre 0.11.0: worker on sonnet, fixes along the ladder, without a call to the replanner, at the task's effort.

## Task template

```markdown
---
id: T01
title: …
phase: 1
model: sonnet           # haiku | sonnet | opus; fable only on a task designated by the user, with "fable": true
model_reason: "…"       # one line: why this model
effort: high            # low | medium | high | xhigh; see the grid (plan-lint accepts max with a warning)
depends_on: []
parallel_batch: 1A
owned_files:
  - path/**
resources: []           # shared database, port…: serializes the tasks
prerequisites: []       # ids of PREREQUISITES.md: the task waits until they are done
token_estimate: 1.0M
challenge: true         # optional, only on a risky task: a challenger changes its code after a passed evaluation (default false: leave the line out)
verification:
  - "<real command, found during the exploration>"
definition_of_done:
  - "<criterion demonstrable by the diff or by a verification command>"
---

## Launch prompt
You carry out T01 on the branch your instructions give (task/T01, or
a resumed branch). <What T01 changes in its owned_files, in a few
sentences, and the order of its steps when that order matters.> First
read the files listed in Useful context.

## Useful context
## Implementation notes
## Out of scope
```

The launch prompt keeps what is proper to the task: its branch, what it changes in its owned files, where to look first. The worker's rules already give the targeted reading of DISCOVERY.md and HANDOFF.md, the scope of owned_files, the status blocked instead of a question, and the report: the launch prompt does not repeat them.

The section titles stay in English; their content, the title and the criteria are written in the plan's `language`.

Lists of the frontmatter: for commands and criteria, one line `  - "…"` per item, between double quotes (`\"` for a double quote, `\\` for a backslash). The short form `[a, b]` suits ids and resources; an item that contains a comma in it goes between quotes.

## PROGRESS.md

```markdown
# PROGRESS — <name>

| ID  | Title | Phase | Batch | Depends on | Model  | Status | Attempts | Branch | Tokens est. / actual |
|-----|-------|-------|-------|------------|--------|--------|----------|--------|----------------------|
| T01 | …     | 1     | 1A    | —          | sonnet | todo   | 0        | —      | 1.0M / —             |

Statuses: todo · added · merged · blocked · failed · needs-human · cancelled
```

## PREREQUISITES.md

Everything the plan expects from a human or from the environment before a task can start. Each task concerned cites these ids in `prerequisites`: while one of them is `open`, the task does not start, and the tasks of its phase that depend on it wait with it; the rest runs. It starts again on its own at the first run after the prerequisite moves to `done`.

```markdown
# PREREQUISITES — <name>

| ID | Type | Prerequisite | Status | Evidence |
|----|------|--------------|--------|----------|
| D5 | decision | Choose the model provider of phase 4 | open | — |
| H1 | manual | Provider API key in `.env` (`PROVIDER_API_KEY`) | done | confirmed by the user on 2026-09-30 |
| E1 | environment | Test database started (`docker compose up -d db`) | open | `docker compose ps db` |

Types: decision · manual · environment. Statuses: open · done · dropped.

## E1 · how
1. `docker compose up -d db`
2. Run `/orchestre:ready plans/<name>`: it checks the evidence.
```

- Ids: capital letters then digits (D5, H1, E1), as for tasks, and distinct from the tasks' ids.
- `decision`: a choice that changes a task. It is settled at planning time; only a decision the user chooses to defer stays open, and it must then be cited in `prerequisites` by the tasks it affects (plan-lint refuses an open decision that nothing cites). Settled, it is written in HANDOFF.md, where the agents read it, as an entry that starts with its type: `decision · major · <ID>: …`. It then moves to `done`, with the evidence "HANDOFF".
- `manual`: what an agent never does — an access, a secret, a paid account, real data, a deployment.
- `environment`: a service, a tool or test data the verifications need.
- `Evidence`: what shows it is done — the HANDOFF entry, a file, a safe command, or the user's confirmation. Never the content of a secret.
- `## <ID> · how`, under the table, one section per `manual` or `environment` prerequisite: the steps the user follows, as a numbered list, in the plan's language (the heading stays in English). Concrete: what to get and from whom, where to put it, then how to mark it done. A line indented under a step goes on with it; any other line ends the list. The `/progress` pane shows these steps in the detail card of the prerequisite, with the evidence as `check`. plan-lint warns about an open one that blocks a task and has no section; a `decision` needs none, `/orchestre:ready` asks it. Never a secret, nor a step an agent would do.
- A `|` in a cell is written `\|`. `dropped` counts as `done`: the prerequisite is no longer needed.
- `/orchestre:ready` adds at the end of the file a line "Checked by /orchestre:ready on <date>: <verdict>".

## HANDOFF.md

```markdown
# HANDOFF — <name>
Entries: `deviation`, `blind-spot`, `decision`, `debt`, `needs-human`, `ticket`, `review`, rated `minor` or `major`.
```

Entries are filed under a heading `## <task id>`, or `## source plan` for those written before the run, in the format `type · severity · description`. During a run, the orchestrator also adds the types `rejection`, `amendment` and `blocker`. A `review` is about a file the agents may not read or write (project or organization settings), or about a command they may not run: the human does it before the PR, without the run stopping. `/orchestre:prepare` writes some at planning time, the orchestrator during a run.

## DISCOVERY.md

```markdown
# DISCOVERY — <name>
## Existing context
## Verified commands
## Quick map
## Observed conventions
## Pitfalls and fixes
## Context recommendations (end of run)
```

The test failures already present before the plan go in "Verified commands": they do not count against the tasks.

## orchestre.config.json

```json
{
  "max_parallelism": 4,
  "default_mode": "phase",
  "integration_branch": "plan/<name>",
  "base_branch": "main",
  "evaluator": "always",
  "max_fixes": 2,
  "escalation": ["sonnet", "opus"],
  "fable": false,
  "max_auto_decisions": 3,
  "ruling_wait_minutes": 15,
  "pilot_context_cap": 0.65,
  "language": "en",
  "real_data": ["<production host, database or dump file no agent may name>"],
  "setup": ["<install the dependencies from the lockfile>", "<code generation>"],
  "shared_setup": { "<resource>": ["<setup of the shared service, for example the test database>"] }
}
```

- `default_mode`: `auto` (autonomous), `deviation` (stop on deviation) or `phase` (stop at each phase).
- `base_branch`: the branch the integration branch starts from; `main` by default, to set if the repository uses another one.
- `evaluator` is indicative: the evaluation is always systematic.
- `fable`: `true` if the user allows fable for this plan, `false` otherwise; asked by `/orchestre:prepare` (or `/orchestre:ready` for an older plan). With `false`, plan-lint refuses a remaining task on `fable` and an `escalation` that contains it.
- `ruling_wait_minutes`: how long, in minutes, a task waits for the ruling of an open issue that its options would amend, and how long a run in `deviation` mode waits for the ruling of a major issue before stopping; an integer from 0 to 60, 15 when absent, 0 to never wait (plan-lint refuses anything else). A human issue is never waited for.
- `pilot_context_cap`: share of the pilot session's context beyond which `/orchestre:run` offers to go on in a new session.
- `language`: language of the free text (see "Language"), a short code such as `en` or `fr`; `"en"` when absent.
- `real_data`: the names of the real data (production host, database, dump file), at least 3 characters each; during a run, the real-time guard refuses a Bash command of an agent that holds one, whatever the case. Leave it out when there is none. plan-lint refuses a `verification` or a setup command that names one. It does not see a program that reaches the data without its name in the command.
- `setup`: commands of the project that bring a working folder up to date, without touching a shared service (dependencies, generated code). Each worker runs them once on its branch, the integrator after each merge, before the post-merge check. Without them, a worktree or a merge can keep stale dependencies or generated code.
- `shared_setup`: for each resource declared by the tasks (`resources`), the commands that prepare that shared service (migration of the test database…). They only run for a task that declares the resource, hence under its lock.
- Simple commands, like the verifications. The plugin knows no stack: it runs what the project declares.
