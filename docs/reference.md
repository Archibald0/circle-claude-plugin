# orchestre reference

The detail behind the [README](../README.md). Settings written into a repository: [`configuration.md`](configuration.md). Coming from an earlier version: [`upgrading.md`](upgrading.md). Plan format: [`format.md`](../plugins/orchestre/skills/prepare/format.md).

- [Installation](#installation)
- [Commands](#commands)
- [The progress display](#the-progress-display)
- [What a run does](#what-a-run-does)
- [Known limits](#known-limits)
- [Development](#development)

## Installation

This repository is the Claude Code plugin marketplace `circle` ([Claude Code plugins](https://code.claude.com/docs/en/plugins)). It holds one plugin, `orchestre`.

### Requirements

- Claude Code 2.1.271 or later, with dynamic workflows: paid plans; on Pro, the *Dynamic workflows* line of `/config`.
- The progress display (banner, `/progress`) is a mod, made of function hooks: it needs Claude Code 2.1.287 or later (`claude --version`), the version from which mods are on by default ([mods documentation](https://code.claude.com/docs/en/plugins/mods/overview)).
- `git` and Node.js 18 or later on the machine: the plan check (`plan-lint`) and the progress are Node scripts without dependencies.

### Install

Once per machine, in a Claude Code session:

```
/plugin marketplace add Archibald0/circle-claude-plugin
/plugin install orchestre@circle
/reload-plugins
```

Or from a terminal:

```sh
claude plugin marketplace add Archibald0/circle-claude-plugin
claude plugin install orchestre@circle
```

Check: `claude plugin list` shows `orchestre@circle` enabled, and `/orchestre:` offers `install`, `prepare`, `ready`, `run` and `status`. `/plugin` says whether the progress display is loaded: the line under the tabs names the active mods, `orchestre` among them.

### Update

Between two runs, never during one:

```
/plugin marketplace update circle
/reload-plugins
```

Or from a terminal: `claude plugin update orchestre@circle`, then a new session.

- An update only arrives if the version in `plugins/orchestre/.claude-plugin/plugin.json` changed. Otherwise, the command answers that the plugin is already up to date.
- Automatic update: `/plugin` → *Marketplaces* → `circle` → *Enable auto-update*.
- The path of the plugin's scripts contains the version number. After an update, `scripts/settings.mjs` finds the rules of the older version, and `/orchestre:prepare`, `/orchestre:ready` and `/orchestre:run` offer to replace them, in one agreement.
- Installed version: `claude plugin list`.

Version notes: [`upgrading.md`](upgrading.md).

### First try

A toy repository with one task checks the install end to end in a few minutes:

```sh
git clone https://github.com/Archibald0/circle-claude-plugin.git && cd circle-claude-plugin
sh tests/toy-repo.sh ~/tmp/orchestre-toy
cd ~/tmp/orchestre-toy && claude
```

Then `/orchestre:install`, a new session, `/orchestre:ready plans/demo` and `/orchestre:run plans/demo`. The plan is already written there, so `/orchestre:prepare` does not apply.

## Commands

`/orchestre:prepare`, `/orchestre:ready` and `/orchestre:run` are used in that order. `/orchestre:install` runs from `/orchestre:prepare` when needed, `/orchestre:status` shows where a plan stands, and `/orchestre:done` closes the reviews and the auto-decisions left at the end.

### `/orchestre:prepare`: write or convert a plan

It starts by checking the install:

- orchestre was never installed in the repository: it runs `/orchestre:install`, each write and each commit after your agreement;
- an older version or an update of the plugin left the settings incomplete: it shows the rules to add or replace, and writes them after one agreement.

If you decline, the preparation goes on. Then `/orchestre:ready` and `/orchestre:run` stop until `/orchestre:install` has run when the settings are missing, and offer to write the missing rules themselves when they are incomplete.

Two uses:

- `/orchestre:prepare docs/my-plan.md` converts a plan already written (file or folder). The splitting, the vocabulary and the decisions of the source plan are kept. What is missing (owned files, verification commands, definition of done) comes from an exploration of the repository. The summary gives a correspondence table, source plan → tasks.
- `/orchestre:prepare add the CSV export of the bookings` explores the repository, splits and writes a new plan.

Then, in order:

- **Language.** It asks the language of the plan's free text (`language`: task titles, criteria, HANDOFF descriptions…). Keys, statuses, section titles and commit messages stay in English.
- **Models.** Each task gets a model and a line that justifies it (`model`, `model_reason`): haiku for mechanical work (renaming, documentation, configuration), sonnet by default to implement, opus for architecture, ambiguous tasks and those that touch several modules. The skill itself runs on opus (field `model`), for the turn.
- **Fable.** It asks whether to use fable for this plan. "No" is recommended: it costs more, with no gain observed over opus so far. On "Yes", only the tasks you check move to fable. The answer goes into `orchestre.config.json` (`fable`), which `plan-lint` enforces.
- **Decisions.** Every open decision is asked, in batches of 4, without a cap. Only those you choose to defer stay open.
- **Prerequisites.** What an agent will never do (access, secret, paid account, real data) and the environment the verifications need go into `PREREQUISITES.md`. Each task cites what it waits for.
- **Validation.** `plan-lint` validates the plan, a skeptical subagent reviews it, then it is committed on the branch `plan/<name>` after your agreement.

### `/orchestre:install`: prepare the repository

Once per repository, at its root. `/orchestre:prepare` runs it on its own when the settings are missing. A plugin cannot set the settings the orchestrator needs, so the command writes them into the project, showing each change before making it. What it writes, and why: [`configuration.md`](configuration.md). `--team` also declares the plugin for the repository's team: [Sharing with a team](configuration.md#sharing-with-a-team).

### `/orchestre:ready plans/<name>`: check that everything is ready

The day before the launch, without executing any task, it checks:

- **the environment**: settings, tools, git, formatter, untracked folders, permissions of the verification commands. `scripts/settings.mjs` checks the settings. Left incomplete by an older version or an update of the plugin, they are written on the spot after your agreement. Missing, the check stops and sends to `/orchestre:install`;
- **the plan format**: a plan of orchestre 0.11 is migrated here, after agreement (see [`upgrading.md`](upgrading.md#from-011-to-012));
- **the prerequisites**: the decisions still open, to settle on the spot, and the actions that are yours, with how to do them (the section `## <ID> · how` of PREREQUISITES.md, which the `/progress` pane shows; offered when it is missing);
- **a dry run** of the safe verification commands (no shared database, real data, paid call or deployment). It reveals the missing tools or permissions and the failures already present;
- **the environment setup**, in `orchestre.config.json`: `setup` (dependencies, generated code: run by each worker on its branch and by the integrator after each merge, before the check) and `shared_setup` (a common service such as a test database, per declared resource). The command proposes one from the repository if it is missing;
- **the free disk space** (0.19.0): `scripts/worktrees.mjs space` compares the free space of the disk with the size of the working folder (ignored files included, `.git` excluded) times the parallelism. One line, with `⚠` only when space is lacking; `space: not measured (<reason>)` when the measure fails (no `statfsSync` before Node 18.15). It never blocks;
- **the rulings and prerequisites noted outside a run** (0.21.0): the answers recorded with `rule` and the prerequisites noted with `did`, read in `progress.json` and reported, never applied: `/orchestre:run` applies them at its pre-flight, and at its end when they were recorded after the last run of the plan (section 4 of the skill, 0.22.1);
- **the compound verification commands**, which `plan-lint` reports: an agent isolated in a worktree would see them refused.

It gives a verdict phase by phase, for example "phases 1 to 3 ready; phase 4: T12 waits for D5". During the run, a task whose prerequisite is still open does not start, and the rest of the phase runs. `--no-dry-run` skips the dry run.

### `/orchestre:run plans/<name>`: execute

In a new session. The pre-flight checks the version, the settings (as `/orchestre:ready` does), git, the plan format (it migrates a plan of 0.11), the worktrees left by earlier attempts (cleaned up: the challenger's detached worktrees go with them when the run has no progress, and one that has changes or commits of its own is kept and reported, as the header of `worktrees.mjs` says) and the free disk space for the parallel worktrees (`worktrees.mjs space`, a warning only), `plan-lint` and the prerequisites of the phase, the formatter and the progress. Then it settles the mode and the number of simultaneous tasks (0.26.0): when `orchestre.config.json` gives both `default_mode` and `max_parallelism`, it asks nothing and announces them in one line, saying that they come from the configuration and how to change them. To change them, edit `default_mode` and `max_parallelism` in `orchestre.config.json` and commit the file on the integration branch between two runs, or ask for another mode and the pilot edits and commits it; a run already launched is not interrupted, and the change holds from the next `/orchestre:run`. Without these two keys, it asks. It launches one run of the workflow per phase. When `PROGRESS.md` is regenerated by the pre-flight and changes only by spaces, the pilot commits it without a question; a changed cell is shown and asked first. The three modes:

- **stop at each phase**: issues to settle, then a summary of the phase in the question "go on?". Advised for a first plan;
- **stop on deviation**: the run stops on any major deviation, for a ruling. Since 0.21.0 it first waits for that ruling, `ruling_wait_minutes` minutes (15 by default) at most: no new task starts, the tasks in flight finish, and an issue settled in time, from the pane or with `rule`, is applied during the run, which then goes on. Released with `[ Decide later ]`, past its deadline or with a wait that failed, it stops as before. A human issue stops the run at once; `ruling_wait_minutes: 0` keeps the behavior of 0.20;
- **autonomous**: the safest option of each major issue is taken automatically. Any issue for a human stops the run, and the run also stops beyond 3 auto-decisions.

During a run, the pilot session does not touch the main checkout, where the agents work: a request about the repository waits for the end of the run. A file the agents may not read or write (project or organization settings), or a command they may not run, does not stop the run. It becomes a review, to do yourself before the PR, with the command given at the end.

The state of the plan and of its runs is kept in `plans/<name>/progress.json` (outside git). Only `scripts/progress.mjs` writes it, together with the `PROGRESS.md` view. To resume in a new session: `/orchestre:run plans/<name> --resume`; the state is in the plan and in git. At the end, the integration branch is ready for a PR: merging into `main` and deploying stay human actions.

**Agents not answering** (0.19.0). When two agent calls in a row come back without an answer (login expired, usage limit, network), the run stops at once with status `error` and a `detail` that starts with `agents not answering:`, instead of turning every task into phantom issues. The tasks in flight stop without a close: their status and branch do not move, and they are listed in `interrupted`. Check `claude` (`/login`) and the usage limit, then launch a new run. The breaker itself leaves no issue to settle; a `stop_issue` or `open_issues` in the return were recorded before the trip and are settled as usual. A task merged just before the trip is not taken up by the next run: it comes out in `merged_unclosed`, with its `id`, `branch`, `deviations`, `reviews`, `unverifiable` criteria and `issues`, which `/orchestre:run` lists and has settled before the new run. `merged_unclosed` is always present on a breaker return, empty when no task was merged before the trip; since 0.22.1 it also comes on any other return (`partial`, `finished`, `rerun`, `awaiting-ruling`) when it is not empty, and `/orchestre:run` handles it first, whatever the `status`, before any rerun of the phase. Its `issues` also hold the issues that autonomous mode had decided automatically, as full issues with their options: their decisions, added tasks and amendments were never written, so none of them counts as applied until settled. A task whose integrator was launched and gave no verdict (no answer, an error or the breaker, which may trip at a later call) is in `merged_unclosed` with `merge: "unknown"`, with or without the breaker, and in `interrupted`, `blocked`, `needs-human` or `failed` of the return: `git merge` may have run before the integrator stopped answering. When the breaker trips, the `detail` of the return says so for these tasks (0.22.2): `<ids> without a merge verdict, which may have run: see merged_unclosed.` Before the new run, `/orchestre:run` checks for its commit `task <id>:` on the integration branch. Found, the task is merged: its entry is handled as above, and since its post-merge check never ran, its verifications are run on the integration branch, as for `repair`. Not found, the next run takes the task up from its branch (a `needs-human` task restarts only through `rerun`, after the user's decision). A `blocked` or `needs-human` task with that entry was closed by the workflow: its deviations, reviews and issues are already written, so the pilot does not write them again and only runs the verifications if the commit is there; an `interrupted` or `failed` task (no close) is handled as `merged_unclosed` above.

**Post-merge check skipped** (0.19.0). For a task that ran in the main checkout, when the merged tree is identical to the branch the verifier checked (`git diff --quiet <branch> HEAD`), the integrator runs neither the setup nor the check again (`check_skipped`; the log says so). It asks nothing of you. A task in a worktree always gets its check.

**Scope check** (0.19.0). `plan-lint <plan> --scope <id> --branch <branch> --integration <branch>` is a read-only check of a task branch: it prints one JSON line with the fields `task`, `branch`, `files` (every file the branch changed), the files changed outside `owned_files` (`outside`), the test files deleted or renamed (`tests_removed`, a heuristic on the path: any path containing `test` or `spec`, so `docs/latest.md` counts too), the skipped-test markers added (`skips_added`, each with its `marker`) and its fingerprint `digest`. The verification runs it: a file outside `owned_files` rejects the attempt, and the evaluator must back each `pass` with one proof per criterion (`diff`, `test`, `command` or `report`). Gaps are reported, never an error (exit code 0); `--scope` cannot be combined with `--json` or `--reader`. It reads `owned_files` more strictly than the overlap check: an entry with `*` owns the paths that start with the text before the `*`; an entry without `*` owns its path and what is under it as a directory (`docs/sc.md` does not own `docs/sc.md.bak`); an entry with nothing before its `*` (`*.md`) owns nothing, so every file it would match comes out in `outside` and fails the verification.

**End-of-run triage** (0.19.0). `progress.mjs triage <plan>` sorts the open reviews and auto-decisions without writing anything, and prints JSON `{ plan, base, integration, safe, open }`. `safe` is what `/orchestre:run` closes alone, each item with its `reason`: `duplicate` (same task, same first backquoted passage), `superseded` (an automatic decision replaced by a later ruling of yours), `no-diff` (a review "unreadable by the agents" whose file no longer differs between the base and the integration branch), `worktree-gone` (a review "worktree … kept" whose folder no longer exists). They close in one write, passed as `{ "items": <safe> }` to `ack`. `open` lists everything else by task, and the command never closes it: a review that asks you to change a forbidden file always stays there. The triage runs at the end of each phase and at the end of the command. `open` is offered to you, task by task ("Done", "Ticket", "Keep open"), in phase mode at the end of each phase, before the end-of-phase question, and at the end of the command. Autonomous and deviation mode do not stop on it at the end of a phase: they close `safe`, say in one line per task how many items stay open, and go on to the next phase. Exit code 2: plan not found or ambiguous; 1: `progress.json` unreadable (message on stderr), which `/orchestre:run` reports as "triage not available" and closes nothing.

**Issue register and rulings** (0.20.0). `plans/<name>/ISSUES.json` (`orchestre-issues/1`) is tracked by git and written by `scripts/progress.mjs` alone; `progress.mjs validate` checks it. One entry per issue: `id` (`<task>-<n>`, stable), `task`, `title`, `context`, `human`, `options`, `status` (`open`, `settled` or `dropped`) and `ruling` (`option` or `text`, `author` `user` or `auto`, `at`, `commit`). Each option keeps its HANDOFF `entries`, `added_tasks` and `amendments`, and the verdict of a dry run: when an issue is raised, the script applies the option to a temporary copy of the plan and runs plan-lint, which gives `valid` and `invalid_reason`. `progress.json` keeps a short copy of each open issue for display, with `effect` (one sentence) and `amends` (ids) per option, and `pending_rulings`, the answers recorded and not applied yet. `ruling.commit` stays null in ISSUES.json, for a user ruling and for `auto`: the ruling is written in the commit that applies it, whose hash is not known before that commit. The commit is in the `commit` field of the output of `apply` (of `close` for `auto`), and its message is `progress: rulings <ids>` (`progress(<id>): <status>` for `auto`).

- `progress.mjs rule <plan>`: records your answer to an open issue, `{"issue":"<id>","option":"<option id>"}` or `{"issue":"<id>","text":"<answer>"}`; several as `{"items":[…]}`, recorded whole or not at all. It writes `progress.json` only, so it is safe during a run, and the issue leaves "Your turn" and `/orchestre:status`. Refused: an unknown or settled issue, an issue that already has a ruling, an invalid option (with its reason). An issue inherited from a `/3` file has no valid option: answer with a text. So does an issue of `progress.json` that has no entry in ISSUES.json (a stop issue the run end recorded because the close of its task was not written): the actions of its options are unknown, so the run end marks each option `valid: false` (`raised without its actions (its close was not written): settle it with a free answer`), and `rule` refuses any option of such an issue with that reason (code 1), since `apply` would refuse it. An option whose amendments all target tasks merged or cancelled since its issue was raised, that adds no task and that writes no HANDOFF entry other than its decision (a `decision` or `amendment` entry), is refused too (0.22.0), since `apply` would write its decision and discard every action; an option that also writes a `review`, a `ticket` or any other entry stays valid, and `apply` writes those entries and `amendment not applied` for each amendment discarded (`rule`, `progress.json` and `status` read the entries in ISSUES.json and give the same verdict): `its amendments would all be discarded: <ids> merged or cancelled since the issue was raised; answer with a text`. `progress.json` marks it `valid: false` with that reason, so the pane says it, and `progress.mjs status` prints it under the moments as `<issue> option <id> is invalid: <reason>` while the issue is open and not ruled. An option with only some such amendments names them in its `effect` (`<ids> merged or cancelled since: its amendment would be discarded`).
- `progress.mjs unrule <plan>`: `{"issue":"<id>"}` or `{"items":[…]}`, withdraws a ruling recorded and not applied yet; refused once applied.
- `progress.mjs apply <plan>`: no input. Applies the recorded rulings to the plan, on the integration branch only, in one commit `progress: rulings <ids>`: HANDOFF.md (`decision · major · … settled by the user`, then the actions of the option, with the same lines as `close`), the task files, ISSUES.json and PROGRESS.md. A task an option adds joins the phase of the run that applies it when its own phase is earlier (`amendment · minor · <id>: phase <a> raised to phase <b>…`). The workflow runs it at the start of each run, through the plan reader. A ruling it cannot apply is listed in `rejected`, the others are applied. It reopens the issue (open again, the option `valid: false` with the reason) when plan-lint or an action refuses the option, or when the issue has no entry in ISSUES.json; it drops the ruling, marking nothing, on an unknown or already settled issue, an absent option or an option already invalid. Either way the run stops before any task (see the workflow return below). Code 1, nothing written, the rulings kept: the main checkout is not on the integration branch, or the commit is refused. A ruling or a `did` withdrawn (`unrule`, `undid`: an `[ Undo ]` of the pane) or changed while it runs no longer refuses it (0.22.0): apply puts every file back, runs again on what is recorded now, leaves the withdrawn one out with a log line (`<id>: option <id> withdrawn while apply ran: left out`, `<id>: "done" withdrawn while apply ran: left out`), applies the rest and exits 0. Run outside a run (the pre-flight of `/orchestre:run`), it keeps the rulings it applied in `applied_outside` of `progress.json` (0.22.0); the next `run-start` records them in its run, in `rulings_applied` and `applied_before`, and the apply of that run reports them to the workflow in an optional field `before_run`, `[{ issue, task, option, text }]`. Both fields are optional, and written only when there are rulings to report; 0.21.0 refuses a file that has them (`field unknown`). Rulings recorded after the last run of a plan are applied the same way at the end of `/orchestre:run` (0.22.1): once the issues of the last phase are settled and no run is `in-progress`, the pilot lists `pending_rulings` and `pending_done`, offers `unrule` and `undid`, then runs `apply` on the integration branch, as at the pre-flight. When `progress.json` still marks a run `in-progress` (session closed without a run end), the pilot asks, as for `worktrees.mjs clean`, whether that run is stopped, and if it is, runs `apply <plan> --run-stopped` (0.22.1): the dead run is first marked `interrupted`, then the rulings go to `applied_outside`, never into that run, and the next `run-start` records them in its own. Without the option, a run in progress receives the rulings, which the apply of a running workflow needs.
- `progress.mjs close <plan>`: run by the clerk, or by the scribe after DISCOVERY.md, at the close of each task, on the integration branch only. Its input, besides `task`, `status`, `attempts`, `branch`, `blocker`, `rejections`, `unverifiable`, `flaky` and `reviews`: `entries`, the HANDOFF entries `{ type, severity, description }`, written word for word (the reviews among them); `added_tasks`, `{ id, title, phase, content }`, a task file being written only when `content` is given; `discarded_amendments`, the amendments the workflow could not make (task merged, cancelled or running), noted `blind-spot · major · amendment not applied to <id>: …`; and `issues`, whole, each option with its `entries`, `added_tasks` and `amendments`. An issue with `auto: <option id>` is an automatic decision: close applies that option (`decision · major · <title>: option <id> taken automatically (autonomous mode) — …`, then the actions of the option). close writes HANDOFF.md under `## <task>` (a line already there is not written twice), the tasks created, the amendments, ISSUES.json (each option of a new issue with its dry run) and PROGRESS.md, and commits them, with DISCOVERY.md when it changed, in one commit `progress(<id>): <status>`. Run twice, it adds no issue. Its output is one line of JSON, `{ task, status, commit, rejected, discarded, issues, pending, waits, message, digest }`: `rejected`, `{ id, reason }` for each task or amendment plan-lint refuses (put back) and `{ id, issue, title, reason }` for each path an automatic decision cites that neither exists nor is owned by a task the close creates, `issue` being the id of its issue and `title` its title (that decision is not applied, its issue stays open, and HANDOFF.md gets `needs-human · major · inconsistent auto-decision: <path> does not exist and no task creates it`; the workflow no longer counts it among the automatic decisions of the run); `discarded`, the amendments of a merged or cancelled task; `issues`, the ids of the issues of this close; `pending`, the issues with a ruling recorded and not applied yet; `waits`, always present since 0.22.1, empty when no task waits (`[{ issue, until, holds }]` otherwise); `digest`, the fingerprint against which the workflow checks the agent's copy. A `rejected` that is not empty stops the run for a human (`Progress of <id>: tasks, amendments or decisions rejected`); a copy that does not match its digest too (`Progress of <id>: output of close not read`), and the pilot reads the commit instead of running close again.
- The progress lock (0.20.0): `close` and `apply` commit under `plans/<name>/.progress.lock`, so that a refused commit puts progress.json and ISSUES.json back before any other writer reads them. A slow pre-commit hook of the project therefore makes the other progress commands (`rule`, `step`, …) wait, and refuse after 20 s (`lock … held by process … for more than 20 s`); a `rule` made during the commit is kept, whether the commit is accepted or refused. A lock whose process still runs is never removed, whatever its age; one is removed only when its process no longer runs, or when its pid cannot be read and it is older than 60 s.
- A task added by `close`, its dry run or `apply` that shares files with a task of its phase, without a dependency between them (`plan-lint --json`, `overlaps`), gets a `depends_on` on that task instead of being refused, noted `amendment · minor · <id>: depends on <other>, added automatically: …` in HANDOFF.md. A task added during a run never starts in that run.
- Every write of `progress.mjs` that carries a `_digest` is checked against the payload and refused when they differ (`payload altered in transit`, nothing written). The workflow runs the call once more for the steps that go through the clerk or the plan reader: the run start (and the apply that goes with it), the start of a task and its `challenge` step, the wait, the close and the run end. The other steps, written by the agent of the task itself (`worker`, `verification`, `evaluation`…), are not retried: a refused one only spoils the display.

`/orchestre:run` settles each issue with the question tool, then records the answer with `rule`; `apply` writes it into the plan at the pre-flight of the next run, or during a run (0.21.0, below). An invalid option is not offered, and its reason is said; with at least two issues whose recommended option is valid, the first question is `Accept the N recommended options?`. `/orchestre:run --resume` lists the rulings recorded and not applied yet. Two issues take a hand path: those of `merged_unclosed` (a return with a task merged and not closed, with or without the circuit breaker) reached neither `progress.json` nor ISSUES.json, so `rule` refuses them, and those of a task whose progress was not committed (stop `Progress of <id> not committed`) have no entry in ISSUES.json. For the first, the pilot writes the chosen option itself (`decision · major · <title>: option <id> settled by the user — <description>` under the task in HANDOFF.md, then its added tasks and amendments), runs plan-lint until "valid plan", then commits on the integration branch. For the second, the pilot writes the actions of the chosen option by hand (its entries, added tasks and amendments), runs plan-lint until "valid plan" and commits, then records `rule` with the text `option <id>: <description>`, and `apply` writes the decision line at the next run start. If `rule` refuses that text once the actions are committed (the issue is no longer in `progress.json`, for example), the pilot writes the decision line by hand, runs plan-lint and commits, so that committed actions never stay without their decision line.

After a refused close, the stop `Progress of <id> not committed` gives two lists in its context. `HANDOFF entries not written` holds the entries and the blocker, rejection, blind-spot and flaky lines the close would have written: the pilot writes these lines under `## <id>` in HANDOFF.md and commits them, with DISCOVERY.md when the scribe changed it. `Automatic decisions not taken, their issues back in open_issues` holds each automatic decision line with the lines of its option: the pilot does not write these, since those decisions were not applied, and their issues are settled like the `open_issues`.

**Answering during the run** (0.21.0). A run no longer has to stop for an issue that can wait. `progress.mjs close` gives each open issue that is not human a deadline, `ruling_wait_minutes` after it was raised (15 by default, 0 to never wait, an integer from 0 to 60 checked by plan-lint), and lists the tasks not started yet that its valid options amend (`holds`); its output carries them in `waits`.

- `progress.mjs wait <plan>`: `{"task":"<id>","issues":["<id>",…]}`, run by the clerk for a task that waits. It blocks until each issue has a ruling (recorded or applied), is released or reaches its deadline, 100 seconds at most per call, then prints `{ task, settled, released, timeout, again, digest }`; `again` means the 100 seconds passed first, and the clerk runs it again, the deadline staying the one of `progress.json`. A human issue is refused. The first call notes the task in the `waiting` of each issue.
- `progress.mjs release <plan>`: `{"issue":"<id>"}`, the `[ Decide later ]` of the pane. The tasks the issue holds start without waiting for it; the issue stays open.
- `progress.mjs did <plan>` and `progress.mjs undid <plan>`: `{"prerequisite":"<id>"}`, the `[ ✓ I did it ]` of the pane and its `[ Undo ]`. A manual or environment prerequisite is noted done in `progress.json` (`pending_done`), and the next `apply` writes it into PREREQUISITES.md (`done`, `confirmed by the user on <date>`) in the same commit as the rulings; `apply` then also prints `done: [ids]`. `did` refuses a decision prerequisite, and `apply` drops, with a log line, a `did` whose prerequisite is no longer open. `undid` removes a `did` that was not written yet.
- `progress.json` stays `orchestre-progress/4`: 0.21.0 only adds optional fields (`until`, `holds`, `waiting`, `started_without`, `released` on an issue, `pending_done` at the top, and a log kind `wait`). A `/4` file of 0.20.0 stays valid, but 0.20.0 refuses a file that 0.21.0 wrote (`field unknown`).
- In the workflow, in `phase` and `auto` modes, a task held by an open non-human issue waits once it is ready and once its dependencies are done, and no apply is running (`<id> · wait` agent), up to the deadline, while the rest of the phase goes on. A ruling recorded while tasks run is applied right after the next close, or before a held task starts (`rulings · apply` agent, one at a time, in the main checkout). Released or past its deadline, the task starts without the ruling, noted in the log (`<id> starts (main checkout) without <n> rulings`). A held task waits once its dependencies are done and no apply runs; when that apply settled its issue, it starts without a wait. A wait that fails, or whose copy fails its digest check, does not stop the run: the task starts without its rulings, with the log line `<id>: wait failed (...)`. A wait that gets no answer twice in a row trips the circuit breaker.
- An amendment ruled during the run on a task already started is not applied to its work: if the task merges, its close writes the amendment as a blind-spot (`blind-spot · major · amendment not applied to <id>: …`) and lists it in `discarded_amendments`; otherwise the amendment stays in the task file for the next run.
- Optional fields of the outputs: `done` in the output of `apply` (only when a `did` was applied), and `before_run` in the output of `apply` (0.22.0, above).
- A run that stops (stop issue or circuit breaker) starts no new wait or apply, and first lets the waits and the apply in flight finish, up to their deadline (`ruling_wait_minutes`, 15 min by default): a wait left behind would mark its task `waiting` again after the run end.
- Three human stops come from an apply during the run. `Rulings not applied during the run`: apply failed, nothing of the apply is written and the rulings stay recorded, so the next run applies them. `Rulings applied during the run: output of apply not read`: apply committed, but its output could not be checked; before the next run, the pilot reads the last commit `progress: rulings …` on the integration branch and the issues of `progress.json`. `Rulings refused by apply during the run`: the same procedure as the refusal at the run start (`rulings_refused`, below): the pilot says why each was refused and has settled again the issues apply reopened.
- An issue settled by an apply during the run leaves `open_issues` in the return: it shows in `rulings_applied`, and the pilot does not have it settled again.
- Undo during a run (0.22.0). The `[ Undo ]` of a ruling (`unrule`) or of a `did` (`undid`) withdraws it until an apply writes it. Before the apply that would take it, the ruling is simply no longer there: a task whose wait ended on that ruling starts without it (its step carries `without`, and the log says `<id> starts (main checkout) without 1 ruling`), and the run goes on. While that apply runs, apply leaves it out with a log line and applies the rest. Once applied, it can no longer be withdrawn: the issue is settled, and `[ Undo ]` is gone.
- A human issue still stops the run at once. A ruling on it recorded during the run (from the pane), even applied by an apply of that run, neither lets the run go on nor restarts its `needs-human` task: the task only starts again in `rerun`, and `/orchestre:run` does not ask again about a `stop_issue` already ruled.
- Mode `deviation`: see the modes list above. In mode `deviation`, an issue the run waits for that you release with `[ Decide later ]` stops the run as when its deadline passes, because a release is not a ruling. When the run stops while issues still wait, the first issue still waiting becomes `stop_issue` when none is set and the others go to `open_issues`. On a stop, `open_issues` can hold an issue already ruled during the run and not applied yet: before asking you, `/orchestre:run` reads `pending_rulings` in `progress.json`, does not ask again about an issue ruled there, and tells you that the next run start applies it.
- The pane in mode `deviation` (0.22.0): the run's wait is told apart from a held task's by the status of the task in the issue's `waiting`, already closed (merged, blocked, failed or needs-human). The detail card's when says `Now: the run waits for it <m:ss>, then stops`; the run card, right of its title, and the banner, in place of the step, say `‖ run waits for you`; its arrival is notified as `? <id>: <n> issues to settle now — the run waits for them <m> min, then stops` (`1 issue … waits for it`).
- The pane (0.21.0): an issue's detail card carries its answers. Each option is a button (`[ A · recommended ]`, `[ B ]`…) with the effect of the recommended one in grey; an option the dry run refuses, or an issue without entry in ISSUES.json, is grey with its reason. `[ Other… ]` records a free answer, `[ Ask Claude ]` fills the prompt, `[ Decide later ]` releases the held task, `[ Accept the N recommended ]` rules them all at once (it leaves out human issues, which are answered from their own card, and appears from two such issues), and `[ ✓ I did it ]` notes a manual action done. A line `last: <id> · option A recorded  [ Undo ]` becomes `applied` once `apply` wrote it. During a run, an issue that has options counts as `now` (one without options stays `at run stop`). A waiting task shows `‖` and a countdown (`holds AH04 · starts without it in 14:47`), the banner says `‖ AH04 waits for you`, and two notifications follow `/progress sound`: the arrival of the issues a task waits for and its start without a ruling. A task released by `[ Decide later ]` starts without a notification. The pane reads `ISSUES.json` read-only, next to `progress.json` (an absent file counts as an empty register), and every answer from the pane goes through a command of `progress.mjs`: `rule`, `unrule`, `release`, `did` and `undid`, which write `progress.json` only, so nothing touches the checkout during a run.
- The issue card of 0.21.0, for every issue, human issues included: a button per option, `[ Other… ]` for a free answer, `[ Ask Claude ]`, and `[ Decide later ]` only when the issue holds a task. After answering a human issue from the pane, resume the run with `/orchestre:run plans/<name> --resume` (the run card's `[ Resume command in the prompt ]` puts it in the prompt): its pre-flight applies the ruling, and the task goes in `rerun` if the ruling restarts it.
- The moment of an issue (0.21.0): during a run, an issue with at least one option is `now`, a human issue and an issue whose options are all refused included; an issue without options stays `at run stop`. A waiting task that carries an issue follows the rule of that issue.

**Workflow return** (0.20.0). `rulings_applied` lists the rulings `apply` applied at the start of the run, `[{ issue, task, option, text }]` (`option` null for a free answer, `text` null for an option), then those an apply applied during the run (0.21.0), and first those the pre-flight applied outside a run just before (0.22.0, `before_run`). `rulings_refused`, `[{ issue, option, text, reason }]`, comes with status `awaiting-ruling` and no `stop_issue`: no task started, the other rulings are applied, and `/orchestre:run` says why each was refused and has settled again the issues still open. A `detail` that starts with "progress: rulings not applied (apply)": apply failed, nothing is written and no task started; the pilot settles its cause (the main checkout on the integration branch, a hook that refused the commit), and the rulings stay recorded for the next run. A `detail` that starts with "progress: output of apply not read": apply ran and committed, but the copy of its output did not match its digest, and no task started; the pilot reads the last commit `progress: rulings …` on the integration branch and the issues of `progress.json` before a new run.

The pilot ran in auto permission mode. In manual mode, any command that is not allowed suspends the run until you answer.

### `/orchestre:status [plans/<name>]`: see where the plan stands

At any time, including in the pilot session during a run: the command only reads, without switch, write or git lock. Without an argument, it takes the only plan in `plans/`. A script computes the table and Claude copies it as is. It reads the task statuses, steps, dates, runs, issues and auto-decisions from `progress.json` (contract `/3`); git stays the source of truth for a merged task (the commit "task <id>:" on the integration branch). Without a readable `progress.json`, or with a format it does not know, it falls back to `plan-lint` and the reviews of `HANDOFF.md`. Here, the plan of `tests/demo-progress.mjs` after its first run, with a ticket added to `HANDOFF.md`:

```text
## demo — 2/5 tasks · 40%
`█████████░░░░░░░░░░░░░░░` phase 1 in progress · last merge T02 just now

| Phase | Progress | Tasks |
| :-- | :-- | :-- |
| ⚠ 1 | `██████░░░░` 66% | 2/3 |
| ○ 2 | `░░░░░░░░░░` 0% | 0/2 |

**Now**: T03 waits for a human
**Later**: 1 review after phase 1 · 1 auto-decision before phase 2 · 1 ticket after the PR
```

✓ phase finished, ● started, ⚠ a task there waits for a human, is blocked or failed, ○ not started. While tasks are started, a line **In progress** lists them, for example "T04 (worktree, last commit 3 min ago)". A task is in progress when its branch `task/<id>` (or `tache/<id>` of 0.11) exists; the exact step of each agent can be read in `/workflows`. The reviews counted are the open reviews of `progress.json`, and the `review` entries of `HANDOFF.md` without it, two reviews of the same task that quote the same first passage counting as one. What waits for you is on up to three lines, by moment (0.19.0), as in the `/progress` pane:

- **Now**: what you can act on now;
- **At run stop**: during a run, the issues, the decisions to take and the plan-lint errors, which wait for the session;
- **Later**: what has a later moment, such as `EV1 before phase 2`, an auto-decision `overdue` (0.26.0: its next phase has started; it comes first, in `/orchestre:status` as in the `/progress` pane), `2 reviews after phase 1`, `H3 before the next run` (`before the first run` without any run: a prerequisite that holds back no task left), `1 review before the PR`, and the tickets.

A line without an item is not written; when nothing waits, the single line `**Your turn**: nothing for now`.

### `/orchestre:done plans/<name>`: close what is left in "Your turn"

The reviews before the PR and the auto-decisions stay in "Your turn" until they are closed: by you, or by Claude as soon as you tell it one is dealt with (0.23.0); `/orchestre:status` counts them too. In the `/progress` pane, the buttons of the detail card do it one by one, without a turn ([The buttons of "Your turn"](#banner-pane-notifications)). The command does it in one answer:

- `/orchestre:done plans/<name>`, the plan alone, lists what is still open, numbered, the reviews of merged tasks first, and waits for a line such as `1-6 done, 8 ticket, all decisions done`. `done` marks an item done, `ticket` moves it to the tickets to open after the PR, `keep` leaves it open; what the answer leaves out stays open. A review is named by its number or a range: `all` covers the auto-decisions only. A number outside the list or an unknown action: nothing is written, and the command asks again.
- `/orchestre:done plans/<name> review|decision <task|-> <text>` marks one item done; with `ticket` before the kind, moves it to tickets. `-` stands for the source plan; the text can be a unique start of it. This is what the pane puts in the prompt when Claude Code finds no node to run `progress.mjs`.

The command writes through `progress.mjs` only, safe during a run, and carries its own permission (`allowed-tools`): nothing to add to the settings. An item closed stays in `progress.json` with its date, so that neither the next run nor a close brings it back.

## The progress display

The progress mod follows the run without a turn of Claude. It only reads `plans/<name>/progress.json`. `/orchestre:status` gives the plan, `/workflows` the step of each agent.

It draws in the terminal and in the Code tab of the desktop app. In the VS Code extension panel, under `claude -p` and in a cloud session, nothing is drawn.

### Banner, pane, notifications

- **Opening.** The pane opens by itself at the first run started in the session, without taking the keyboard from the prompt. Claude Code keeps a pane opened that way waiting in a terminal narrower than 144 columns (110 once you have opened it yourself), until the terminal is widened; a notification then says that `/progress` opens it.
- **The banner**, above the prompt: progress, then what waits for you ("⚑ to review", "⚠ your turn", which can be clicked), then the task in progress. "⤢ Details", at the end, opens the pane. At the end of a run, "✕ Hide" hides the banner; the status line then keeps "orchestre ✓ 5/5 · ⚑ 3" as long as something is left to do. These buttons are clicked; they have no key.
- **The spinner** gets a suffix: the task and step in progress, and the number of tasks running.
- **Your turn, title and counters** (0.26.0). The title stands alone on the first line; the counters (now, to settle, reviews, auto-decisions, moved to tickets) take the line under it, on two lines if needed, so that a side pane does not cut them. `/progress text` prints them the same way.
- **`overdue`** (0.26.0). An auto-decision whose next phase has started shows `overdue` in place of `before phase N`, at the head of the `later` group. It is not counted as `now`: the badge, the banner, the state line and the title counter do not change. `/orchestre:status` and `progress.mjs status` say it the same way.
- **Folded auto-decisions** (0.26.0). From two open auto-decisions, "Your turn" gives them one line, after the points to settle and the reviews, with their count and how many are overdue. Under it, `[ Go over with Claude ]` fills the prompt with all of them and sends nothing, `[ ✓ All done ]` closes them all at once (`[ Undo ]` brings them back) and `[ Show the N ]` gives each its own line, `[ Fold ]` going back. The pages and the keys `1` to `9` follow the lines shown. The mod keeps the unfolded state in memory only.
- **The compact Detail card** (0.26.0). For any item but an issue, the card gives when and where on one line, the text bounded to 3 lines followed by `[ more ]`, and the buttons on one line; for a review or an auto-decision, at 58 columns it holds in 7 lines at most, and its first button is then `[ Go over ]` or `[ Review ]`; a manual action or an environment can take more lines and keeps its own first button. `[ more ]` shows the whole card (steps, `check`, blocker, the command the first button prepares), `[ less ]` folds it back, `[ ✎ Edit text ]` opens it whole. `[ more ]` shows only when something is hidden. The help note under the buttons shows until a button of a Detail card is used; that is kept in the store of the mod (`detailHelp`), and the note stays shown when the store cannot keep it. The card of an issue is unchanged.
- **The grouped log** (0.26.0). Neighboring pilot entries that differ only by the task id fold into one line (the ids first, `×2` for a repeated one); `l` still shows every entry.
- **The end-of-plan summary** (0.26.0). Once every task is merged or cancelled and no run is live, the run card gives the cumulated time of the runs, the phases, the extra attempts per task and the gaps of the rejections by nature (`[code]`, `[test]`, `[text]`, `[report]`, `[other]`, only when a gap carries one), then `[ PR draft in the prompt ]` and `[ Close the plan ]`.
- **The version** (0.26.0). The header of the pane and `/progress text` show the version of the plugin, read from `plugin.json`; when it cannot be read, they stay as before.
- **The pane**, in cards: "Your turn" first, when something waits for you, then the run, the tasks as timelines and the log. ↑ ↓, Page Up and Page Down scroll the pane; `l`, the counter of the log card, switches between its last entries and the whole log. The keys `1` to `9` show a line of "Your turn" in the detail card; a second press closes it. The card opens on when and where to act, in blue (0.17.0), on one line for a review, an auto-decision and the like, as the compact card of 0.26.0 says above; its when follows the label of the item (0.19.0): "Now" for what can be done now, "At run stop" for what waits for the session during a run (an issue with no option, a decision to take, a plan-lint error; an issue with an option is `now`, 0.21.0), "Before phase 3" for a prerequisite that holds back a task of phase 3, "After phase 2" for a review, "Before the PR" once everything is merged; "This session", "Outside Claude" for a manual action, or "the PR on GitHub" for a review, with what it waits for (a review waits for the run to stop: the agents work in the main checkout). Then the text, bounded to 3 lines followed by `[ more ]` when something is hidden; `[ more ]` shows the whole card (the blocker, the tasks a prerequisite holds back, its steps and its evidence (`check`), the command the first button prepares), and `[ less ]` folds it back. The buttons come last. The folded line of the auto-decisions counts as one line. Beyond 9 lines, "Your turn" goes by pages of 9 (`[ Next 3 › ]`); the folded line is always the last; when the other lines fill their last page, it opens the next one. The run card gives what comes next after a run: `[ Resume command in the prompt ]`, or `[ PR draft in the prompt ]` once the plan is finished. `Esc` closes the pane. ← and → stay with Claude Code. `/progress text` gives the same state as text.
- **When to act** (0.19.0). Each line of "Your turn" ends with a label: `now`, `at run stop` (during a run, an issue with no option, a decision to take or a plan-lint error waits for the session; an issue with an option is `now`, 0.21.0), `overdue` (0.26.0: an auto-decision whose next phase has started, at the head of the `later` group), `after phase 2`, `before phase 3`, `before the PR`, and `before the next run` (`before the first run` without any run) for a prerequisite that holds back no task left. A blocked, failed or waiting task stays `now`; during a run, one that carries an open issue follows the rule of that issue (below, 0.21.0). The list is sorted by label, with a grey `── later ───` line under what is for now. The counters, on the line under the title (0.26.0), start with `N now ·`; the header badge, the banner (`⚠ N your turn`) and the status line count only what is for now, and the card says `✓ Nothing waits for you now` when nothing can be done yet. The detail card says the same moment as the label, and that of a prerequisite says what waits behind it (`blocks AH05E; phases 3 and 4 (10 tasks) wait behind it`). Two reviews of the same task that quote the same first passage show as one item, in the list and in the PR draft; `[ ✓ Done ]` and `[ → Ticket ]` close every review it stands for, and `[ Undo ]` brings them all back.
- **The tasks card** (0.19.0) gives the titles more room, in a narrow pane above all: a task not started writes its title over the room of its timeline and duration (29 cells at 58 columns instead of 10), a started task keeps 20 cells, its duration and its step but loses its timeline under 80 columns, and `waits for AH06 +3` never cuts an id.
- **The buttons of "Your turn"** (0.16.0), in brackets, without a key. In the detail card, the first one prepares the item's request in the prompt (`[ Review with Claude ]`, `[ Go over with Claude ]`, `[ Ask Claude ]`…); nothing is sent without you. On a review before the PR or an auto-decision, three more act at once, without a turn of Claude: `[ ✓ Done ]` (it leaves "Your turn" and is ticked in the PR draft), `[ → Ticket ]` (it joins the tickets to open after the PR, listed in the PR draft) and `[ ✎ Edit text ]` (a field, then `[ Save ]`; HANDOFF.md keeps the original, so the next run does not bring the item back). `[ Undo ]`, under "Your turn", cancels the last of them. These buttons run `scripts/progress.mjs` of the plugin, the only writer of `progress.json`, from the root of the repository (`ack`, `ticket`, `relabel`, `reopen`), with the node of the PATH, otherwise `/opt/homebrew/bin/node` or `/usr/local/bin/node`. When Claude Code finds no node (an app started from the Dock may not have the PATH of the terminal), a notification says so and `[ ✓ Done ]` and `[ → Ticket ]` put in the prompt the `/orchestre:done` that does the same; `claude plugin validate plugins/orchestre` lists this call (`$.process.run`).
- **Close what is left at the end of a plan.** `/orchestre:done plans/<name>`, the plan alone, lists the reviews and the auto-decisions still open, numbered, those of merged tasks first, and closes them on a one-line answer: `1-6 done, 8 ticket, all decisions done` (`keep` leaves an item open). A review is named by its number or a range: `all` covers the auto-decisions only.
- **Notifications** come only for a task that waits for a human, is blocked or failed, for a run stopped or in error, and (0.21.0) for the issues a task or the run waits for (`? <task>: N issues to settle now`) and for a task that starts without its ruling (`▶ <task> starts without your ruling`). `/progress sound` adds a sound (macOS). At the first prompt after 15 min without a prompt, a notification says what changed.
- **Close the plan** (0.16.1). Once every task is merged or cancelled and no run is in progress, the run card offers `[ Close the plan ]`. The banner and the status line go at once; the pane shows "✓ Plan closed", with `[ PR draft in the prompt ]` and `[ Reopen ]`, and closes at your next prompt. From then on nothing shows for the plan, in this session or the next ones: `/progress` says it is closed, and `/progress plans/<name>` shows it again, with `[ Reopen ]`. What is left open in "Your turn" stays open, in the PR draft. A run that starts on the plan opens it again on its own. The button runs `progress.mjs close-plan` (and `reopen-plan`), which notes the date in `progress.json` (`closed`); `/orchestre:status` then says "plan finished, closed".
- **The plan followed** is the one whose `progress.json` was written last, skipping the plans closed. `/progress plans/<name>` picks a plan, closed or not; `/progress auto` goes back to the last one written.

### See it without a run

In any session where the mod is loaded, with or without a plan:

```
/progress demo
```

The mod plays in memory two runs of a made-up plan of 5 tasks, `showcase-site`, in a little over a minute: animated banner in colors, marked DEMO, notifications, a stop awaiting a ruling (a 12 s pause to open `/progress`), the resume, the end. The header of the pane gives the frame and, at some frames, what to try. A button says what it would do, without putting anything in the prompt or writing anything. Nothing is read or written in the repository meanwhile. A minute after the last frame, the real progress comes back; `/progress auto` goes back to it right away. The scenario is that of `tests/demo-progress.mjs`, which plays it with the real `progress.mjs`: the tests check that both give the same notifications and the same log.

### Troubleshooting

If the mod shows nothing ([mods troubleshooting](https://code.claude.com/docs/en/plugins/mods/troubleshoot)):

- `claude --version`: 2.1.287 or later;
- `claude plugin test`, run in a folder without a mod, must say "no hooks module to load"; otherwise a setting (`disableAllHooks`) or a policy of the organization blocks mods;
- the trust prompt of the folder must have been accepted;
- `/plugin` must name `orchestre` on the line of the active mods;
- "Unknown command: /progress": the mod is not loaded, see the points above; `claude plugin list` must show `orchestre@circle` in 0.12.0 or later (`/progress` was `/suivi` before);
- with `--plugin-dir`, a line of the transcript says why a drawing is refused (`refused:`) or a hook skipped (`hook skipped:`). For an installed mod, these lines only go to the log: `claude --debug-file mod.log`, then look for `orchestre` in `mod.log`.

## What a run does

The plugin runs a dev plan split into tasks (`plans/<name>/`, one file per task) from a pilot Claude Code session. A run equals a phase: each run of the workflow `orchestre:run-phase` covers work by subagents, verification, evaluation, fixes, merge into an integration branch and progress. For each ready task (dependencies merged, prerequisites done, resources free):

| Step | Agent | Model | Role |
| :- | :- | :- | :- |
| Reading | `plan-reader` | haiku | `plan-lint --reader` as JSON: tasks of the phase, statuses, dependencies; the workflow checks the copy against its digest, reads the plan a second time when it does not match, then stops before any task |
| Start, in a worktree | `clerk` | haiku | notes the start of the task in the progress, from the main checkout, before its worker is launched: Claude Code's isolation guard refuses a progress command to an agent isolated in a worktree |
| Work | `worker`, or `isolated-worker` in a worktree if tasks run in parallel | the task's model, as is (sonnet if it has none) | carries out the task on `task/<id>`, runs its verifications, returns a report |
| Verification | `verifier` | sonnet | checks that the task's files are committed (a file of the task left uncommitted is a failure), then replays the verification commands: exit code and excerpt of each |
| Evaluation | `evaluator` | opus | judges each criterion of done on evidence (diff, results of the verifier) |
| Challenge | `challenger` | sonnet | only for a task marked `challenge: true` (0.22.0), after a passed evaluation: in a worktree of its own, on a detached checkout of the task's branch, tries 3 mutations at most of the code the task added, never of its tests, and runs the verification commands after each. A mutation that no command detects rejects the attempt (`by: challenge`) |
| Model choice | `replanner` | opus | after a rejected attempt, chooses the model of the fix from the rejection, and its effort together with it (0.25.0); the task's model is the floor; without a valid model, the `escalation` ladder. Not called for a task on opus or fable (0.24.0): the fix keeps the task's model |
| Fixes | `worker` | model chosen; without a model in the plan: sonnet then opus (`escalation`) | 2 fixes at most (`max_fixes`), on the gaps found; its `step` payload carries each gap whole, on one line, never cut with an ellipsis (0.22.2) |
| Merge | `integrator` | sonnet | `--no-ff` into `plan/<name>`, then the post-merge check; removes the task's worktree without force, and keeps it, as a review, when git finds uncommitted work there |
| Replanning | `replanner` | opus | rates the deviations, prepares the issues to settle with their options |
| Progress | `clerk`, or `scribe` | haiku, or sonnet | a task with neither findings nor flaky tests is closed by the clerk; otherwise the scribe adds the findings to `DISCOVERY.md`, then runs the close. `progress.mjs close` itself writes `HANDOFF.md`, the tasks created or amended, `ISSUES.json` and `PROGRESS.md`, and commits them (0.20.0) |
| End of run | `clerk` | haiku | closes the run with `progress.mjs run-end`, commits `PROGRESS.md` if it changed, removes the clean worktrees of the tasks (`worktrees.mjs`) |

**Challenge** (0.22.0). The key `challenge: true` in the frontmatter of a task, written by `/orchestre:prepare` on the tasks whose reason to stand alone is risk (and offered by `/orchestre:ready` for an older plan), has the challenger try 3 mutations at most after each successful evaluation. `plan-lint` accepts only `true` or `false` (absent means `false`) and passes the key to the workflow in the plan view and its digest only when true, so a plan without it behaves as in 0.21. A mutation that no verification command detects rejects the attempt with `by: challenge`; the gaps name the mutation, and the fix adds the missing test, then verification, evaluation and challenge run again, within `max_fixes`. A challenger that does not answer, or cannot run its pass, is no rejection: the task merges with a `blind-spot · minor` in its close. Nor is a pass that tried no countable mutation (an empty list, or only mutations of test files): it is the blind spot `challenge of <id>: no mutation tried` (0.22.1). A mutation the challenger reports as equivalent (`equivalent: true` with a `reason`, because no test could observe it) is logged and not counted, so it neither rejects nor uses up `max_fixes`; without a reason it counts as not detected. After a rejection, the fix may answer a survivor it judges equivalent with a deviation that names the mutation and says why, which the evaluator weighs against the diff; from the second pass, the challenger is given the mutations already tried and picks other lines. The challenger restores each mutated file with `git checkout HEAD -- <file>`. The step `challenge` shows in the pane (`chall` in the run card, `rejected by the challenge: <mutation>` in the news and the log). `worktrees.mjs clean` also removes the challenger's detached worktrees. `progress.json` accepts the step `challenge` and a rejection `by: challenge`: 0.21.0 refuses a file that has them (`"challenge" is not allowed`, the value is outside its list of steps and of rejection origins).

Each task carries its model and the reason for it, chosen by opus when the plan is prepared. After a rejected attempt, the replanner chooses the model of the fix, never below the task's; for a task on opus or fable, it is not called (0.24.0), since its answer, bounded by opus and raised to the task's model, is known in advance.

**Effort of each agent** (0.25.0). The workflow passes an effort at every call, from one table except the replanner's model choice for a fix, which runs at `low`; the frontmatter of each agent carries the same value, for a use outside the workflow.

| Agent | Model | Effort |
| :- | :- | :- |
| `clerk` | haiku | medium |
| `plan-reader` | haiku | medium |
| `verifier` | sonnet | medium |
| `integrator` | sonnet | medium |
| `scribe` | sonnet | medium |
| `challenger` | sonnet | medium |
| `evaluator` | opus | high |
| `replanner` | opus | high |
| `worker`, `isolated-worker` | the task's model (sonnet without one) | the task's effort (`high` without one) |
| `worker` for a fix | the model chosen, as above | the effort the replanner returns with the model (its answer is never `max`), raised to the task's effort; the task's effort, which can be `max`, when its answer is not valid or when there is no call (a task without a model, or on opus or fable) |

Order of precedence, as Claude Code documents it: the environment variable `CLAUDE_CODE_EFFORT_LEVEL` comes first, then the effort passed to the call, then the frontmatter of the agent. Only the effort of the call over the frontmatter was also observed, on a toy repository. The effort of the pilot session no longer plays: every call passes one. A `maxEffortLevel` setting, in any settings file (the lowest one applies), or an effort limit set by the organization still limits the effort an agent runs at. The effort of a task is checked by `plan-lint` (`low`, `medium`, `high`, `xhigh`, `max`; anything else is an error) and chosen along the grid of [`configuration.md`](configuration.md#task-setting-effort).

**What a fix and the evaluator receive** (0.24.0). After a rejection, the fix is given, besides the current gaps, the summary of each earlier attempt (attempt 1 is the worker's), the files changed so far and the gaps of every earlier rejection, each with what rejected it. The evaluator is given the summary of every attempt with its number; from the second attempt on, it also gets the gaps of its own earlier rejections (`by: evaluation`), checks them first against the diff, then judges the rest of the definition of done: a new gap stays possible. A fix's report adds to the earlier ones: a criterion that asks for report content is met if that content is in the report of one attempt, unless a later attempt contradicts it. The JSON of the step and `progress.json` get no new field.

**Nature of a gap** (0.24.0). The evaluator starts each gap of a rejection with its nature in brackets: `[code]` (the behavior does not hold a criterion), `[test]` (a test is missing or does not prove), `[text]` (a comment, a header, a doc or a label says something false) or `[report]` (the report or a proof of execution is missing). The workflow puts `[other]` in front of a gap without one of these. The gaps stay texts: read the natures in `progress.json` (`rejections` of each task) and in the `rejection` entries of `HANDOFF.md` under the task; the gaps of the last rejection of a blocked task are in its blocker. The count of the gaps per nature after each rejection by the evaluation is only in the log of the workflow, shown in `/workflows`.

**Progress.** `plans/<name>/progress.json`, outside git, holds the state of the plan and of its runs (contract `orchestre-progress/4` since 0.20.0; a `/3` file is read and converted at the next write). Only `scripts/progress.mjs` writes it, together with the `PROGRESS.md` view. The workflow launches nothing itself: each agent first runs the step command its instructions carry (for the worker and each fix, it also records the model launched). The worker isolated in a worktree carries none: the clerk runs its step from the main checkout, just before it starts (0.18.2). The first agent of the run opens it, the scribe closes the task, the clerk closes the run.

**Safeguards.**

- No agent is allowed to push, merge into `main` or deploy. The settings deny `git push` in its usual forms (`git push`, `git -C <folder> push`, `git -c <option> push`, `git --git-dir=… push`, `git --work-tree=… push`) and `gh pr merge`; the workers have no MCP tools (`disallowedTools: mcp__*`); the instructions of every agent forbid it. A permission rule does not see every way a command can be written (code.claude.com/docs/en/permissions): with the Bash sandbox of Claude Code on (`/sandbox`), the commands and the processes they start reach only the hosts you allow.
- No agent opens, restores or copies real production or personal data: these actions are the human's.
- A deviation that touches data, a database, production or a secret is always major.
- No agent gets around a read or write ban: the file concerned goes to human review before the PR.
- No agent rewrites history (rebase, reset): a branch taken back receives the integration branch by a merge.
- A worktree that holds uncommitted work is never removed.
- Two plans of a repository never share a task id: the branches `task/<id>` belong to the repository. `/orchestre:prepare` gives a new plan a free prefix, and `plan-lint` refuses a plan that has never run while a branch `task/<id>` of one of its ids exists.
- An interrupted run is not resumed: a new one is launched, and the tasks already merged are skipped.

**Origin.** The orchestration was worked out on a pilot of 15 tasks in 4 phases (SPACE-Platform, plan `acces-par-metier`). Version history: [`CHANGELOG.md`](../CHANGELOG.md).

## Known limits

- The plugin first ran for real on 2026-09-29, on a plan of 37 tasks, and has run on real plans since. What stays unverified: the manual permission mode (see the heredoc of the progress commands below), Linux and Windows (never tried), and the sound of `/progress sound`, which exists on macOS only. The folded auto-decisions, the compact Detail card, the end-of-plan summary, the grouped log, the version in the header, the counters line and `overdue` of 0.26.0 are covered by tests but have not been seen in a real pane. The migration of a real plan of 0.11 has not been seen either.
- A pilot session moved to the background does not keep a run going, and a run does not wait for a usage limit there: keep the pilot session in the foreground until the run ends.
- The reviews are read by no agent: without you before the PR, a file forbidden to the agents goes out without a review.
- A ban that the worker reports as an ordinary deviation is only reclassified as a review if its description cites neither a database, nor production, nor a secret (`DATABASE_URL`, `JWT_SECRET`…). Otherwise the run stops for a human.
- `/orchestre:ready` spots the "safe" commands on the strength of the configuration and of `DISCOVERY.md`. When in doubt, it asks you to run them yourself with `!`.
- The settings (worktree, permissions) cannot come from a plugin: `scripts/settings.mjs` writes them into each project, from `/orchestre:install`, `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run`. Its check does not read the managed settings of an organization. Claude Code reloads the permission rules during the session; for `worktree.baseRef`, its documentation does not say, hence a run in a new session. If the Bash sandbox is on, it refuses the writes of the script into the settings files: the command gives the line to run yourself at the prompt with `!`, which runs outside the sandbox.
- The denials of the template, `Read(.env)` and `Read(.env.*)`, match at any depth (`apps/api/.env` included) and bind the file tools of Claude Code (code.claude.com/docs/en/permissions). They do not reach a script or a test that opens the file itself: for that, turn on the Bash sandbox of Claude Code and add the `.env` files to its `filesystem.denyRead`.
- The progress commands of the agents carry their JSON in a heredoc whose delimiter is quoted (0.18.0): the Bash tool of Claude Code decodes the `\uXXXX` sequences of a command before the shell reads it, which broke the `--json '…'` of 0.17 on a text with an apostrophe, a backtick or a `$`. The tests run these commands through a shell that decodes `\u` the same way. On a real run, Claude Code's isolation guard refused that heredoc to the workers isolated in a worktree ("too complex to verify that it stays inside the worktree"), and their tasks showed as not started while they ran: since 0.18.2 an isolated worker carries no progress command, and the clerk notes its start from the main checkout. Whether the rule `Bash(node <plugin>/scripts/progress.mjs *)` covers the heredoc form in manual permission mode is still to check on a real run.
- The actual tokens are not collected automatically: read them in `/workflows`, task by task. On the pilot, the actual figure was 3 to 8 times the estimate.
- In autonomous mode, the auto-decisions are only reviewed at the PR. The circuit breaker caps their number, not their quality.
- Sensitive deviations are spotted by keywords (data, database, production, secret…, in English and in French). The filter catches wide, but does not see a risk worded otherwise.
- Two tasks that share a database or a port run one after the other.
## Development

### Repository content

```
.claude-plugin/marketplace.json      catalog of the "circle" marketplace
plugins/orchestre/
├── .claude-plugin/plugin.json       manifest (name, version, contract of the types)
├── skills/install/                  /orchestre:install, settings template
├── skills/prepare/                  /orchestre:prepare, format of a plan (format.md)
├── skills/ready/                    /orchestre:ready
├── skills/run/                      /orchestre:run
├── skills/status/                   /orchestre:status
├── skills/done/                     /orchestre:done
├── agents/                          the 10 agents of the workflow
├── workflows/run-phase.js           the workflow, one run per phase
├── scripts/                         plan-lint.mjs (validates and compiles a plan), status.mjs (/orchestre:status),
│                                    progress.mjs (progress.json and PROGRESS.md), worktrees.mjs (cleanup of the
│                                    worktrees), migrate.mjs (plans of 0.11 to the 0.12 format), settings.mjs (the
│                                    settings of Claude Code checked against the model of /orchestre:install, and written)
├── hooks/hooks.json                 declares the module of the mod
├── hooks/register.tsx               the mod: files, timer, drawing, /progress
├── hooks/view-model.mjs             reading of progress.json and layout, without the engine
├── hooks/demo.mjs                   /progress demo: the run played in memory, frame by frame, and its legend
├── sounds/waiting.wav               the sound of /progress sound
├── types/index.d.ts                 contract of the mod's state ($.state)
└── tests/progress.test.tsx          tests under the engine (claude plugin test)
tests/
├── scenarios.mjs                    simulated scenarios of the workflow
├── plan-lint.test.mjs               plan-lint on toy plans
├── status.test.mjs                  /orchestre:status on a toy repository
├── progress.test.mjs                progress.mjs in temporary repositories
├── worktrees.test.mjs               worktrees.mjs in temporary repositories
├── migrate.test.mjs                 migrate.mjs on plans written by the real scripts of 0.11
├── settings.test.mjs                settings.mjs in temporary repositories, the install of 0.11 included
├── settings-template.test.mjs       settings template of /orchestre:install
├── commands.test.mjs                contract between the skills and the workflow, scripts, agents and plan format
├── mod-progress.test.mjs            view model of the mod on progress.json files written by progress.mjs
├── toy-repo.sh                      toy repository for a real try
└── demo-progress.mjs                the scenario of /progress demo played by the real progress.mjs (tests)
docs/                                reference, configuration, upgrading
CLAUDE.md                            context for Claude Code sessions that work on this repository
brand/                               README banner and screenshot, social preview of the repository
.github/workflows/release.yml        tag and GitHub Release of each version
```

### Develop

- Try a change without installing it: `claude --plugin-dir plugins/orchestre`, then `/reload-plugins` after each change.
- Tests: `npm test` runs four groups, which can also be run alone:
  - `npm run test:scripts`: 38 cases of `plan-lint`, 24 of `/orchestre:status`, 75 of `progress.mjs`, 15 of `worktrees.mjs`, 21 of `migrate.mjs` and 22 of `settings.mjs`, in temporary git repositories;
  - `npm run test:workflow`: 186 scenarios of the workflow, with simulated agents, about thirty of which run the real `progress.mjs` or `worktrees.mjs` (two the real `plan-lint.mjs`) in a temporary repository;
  - `npm run test:commands`: the settings template, and 44 tests of the contract between the skills, the agents and the rest of the plugin;
  - `npm run test:mod`: 59 cases of the mod's view model on `progress.json` files written by `progress.mjs`, `/progress demo` compared with the real `progress.mjs` included.
- Validation: `npm run validate` (`claude plugin validate` on the plugin and on the marketplace, then `claude plugin test` of the plugin, which runs the 39 tests of the mod under the engine).
- Check that a guard is tested (mutation trial), without touching the repository: copy a branch with `git archive <branch> | tar -x -C <folder>`, break the guard in the copy, then run from the copy `node tests/scenarios.mjs plugins/orchestre/workflows/run-phase.js <prefixes>`, `node tests/plan-lint.test.mjs` and `node tests/commands.test.mjs`. A mutation that no test catches is a missing test. The scenarios stop at the first failing case: to see every case that catches a mutation, run one prefix at a time (comma-separated prefixes select the cases whose id starts with one of them).
- Try the mod without installing it: `claude --plugin-dir plugins/orchestre`, then `/progress demo`; or, on a real `progress.json`, `node tests/demo-progress.mjs <folder>` in another terminal.
- The workflow script has no access to files and cannot import anything; `Date.now()`, `Math.random()` and `new Date()` are forbidden there. `planDigest` is therefore written twice, in `scripts/plan-lint.mjs` and in `workflows/run-phase.js`: change both, `tests/commands.test.mjs` checks they are the same. Before changing it, load the reference `/workflow-authoring`.

### Publish a version

1. Raise `version` in `plugins/orchestre/.claude-plugin/plugin.json`: without that, nobody gets the update.
2. Add the entry to `CHANGELOG.md`, under a heading `## <version> — <date>: <title>`, and update the version of the `orchestre` badge at the top of `README.md`.
3. `npm test && npm run validate`.
4. Commit and push to `main`. The Release workflow (`.github/workflows/release.yml`) then runs `npm test`, tags the commit `orchestre--v<version>` and opens the GitHub Release, with the `CHANGELOG.md` section of the version as notes. It fails, without a tag, when `CHANGELOG.md` has no section for the version or a test fails: fix and push again, the tag goes on the fixed commit.
5. On each machine: `/plugin marketplace update circle`.

Tags follow the convention of Claude Code, `<plugin>--v<version>`, so that a plugin which depends on orchestre with a version range can resolve it. To stay on one version, add the marketplace at its tag: `/plugin marketplace add Archibald0/circle-claude-plugin#orchestre--v0.13.0`. To open the Release of an older tag: *Actions* > *Release* > *Run workflow*, with the version.
