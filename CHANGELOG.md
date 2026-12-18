# Changelog — plugin orchestre

Up to 0.5, each version comes from the SPACE-Platform pilot (plan `acces-par-metier`, 15 tasks, 4 phases). 0.6.0 changes the packaging; the following ones come from the first project run with the plugin (plan `mr-review-recall`).

## 1.0.0 — 2026-12-18: the sign of life says `quiet`, one command per call for the pilot, the record of a challenge pass, and no type warning in `npm run validate`

What 1.0 guarantees: `progress.json` stays `orchestre-progress/4` and `usage.json` stays `orchestre-usage/1`; the format of the plans (the frontmatter of a task, `orchestre.config.json`) is unchanged since 0.25.1, so a plan written for 0.25.1 runs as it is. The 1.0 came out because a real plan ran end to end on 0.29.0 without a change of format: `crawlington-tickets`, 13 tasks in 5 runs, 12 merged at their first attempt, in the `phase` mode with the auto permission mode. No element of phase 4 was taken out: none degraded the benchmark or that plan. Going back to 0.29.0 stays possible: you lose the fixes below, and nothing else changes. See [`docs/upgrading.md`](docs/upgrading.md).

- Sign of life. A task in progress shows no sign under 2 minutes without activity of its agents (any request or tool call resets that age, so `active 0:12` said little), `quiet N min` (dim, no alert, no notification) from 2 minutes, and `silent N min` in the alert color with one notification from 10 minutes, as before (`CALM_MS` and `QUIET_MS` in `hooks/view-model.mjs`).
- Pilot. `/orchestre:run` runs each command of its pre-flight and of its loop as its own Bash call, without `;`, `&&`, `|`, a variable assignment or an `echo` of the exit code: a combined command around an allowed script asks for a permission in the manual permission mode, and the settings refuse it whole when one of its parts is denied (a combined command that named `.env` was refused on a real plan). It now finds a `.env` at the root with `ls -A`, a rule of its own `allowed-tools`, which names no `.env` path.
- Challenge pass. The close of a task whose challenger tried mutations writes one `decision · minor` entry under the task's section of `HANDOFF.md` that lists the mutations counted (those of a test file are not) and the command that detected each; a pass whose mutations were all detected left no trace before.
- Agents. The verifier's and the merge's harness notes follow the plan's `language` like the others; the evaluator's diff of a text-only fix starts at the last commit an attempt up to the rejected one reported (the longer diff, never a shorter one); the fix prompt points to the targeted search of the worker's rules instead of asking to read `DISCOVERY.md` again; the replanner states the effort grid and the rule "no criterion on the report" in the words of `skills/prepare/format.md` and cites no path of the plugin; the Batch column of `PROGRESS.md` shows `parallel_batch`, which the order of execution never reads.
- `npm run validate`. It prints no `error TS` line any more: `hooks/view-model.d.mts` and `hooks/demo.d.mts` type the two modules the tests of the mod import, and the test fakes are typed. No code of the plugin changes for it.
- README. The image of `/progress` is the capture of 0.29.0 (this plan between phases 4 and 5). The README states that a run needs the auto permission mode and which features of the pane need an API a Claude Code may not carry and fall back without it.
- Docs. `docs/reference.md` describes the sign of life, the challenge record, the language of the harness notes and the one-command rule; its Known limits replace the open line on the manual permission mode with what the acceptance of 0.29.0 saw (Claude Code 2.1.351: about 30 prompts for a plan of one task, so a run needs the auto permission mode, and a form of the agents' progress commands that Claude Code can check is for 1.1), and say what that acceptance saw of the guard. The Known limits of the guard name the remote writes that nothing in orchestre refuses. Neither the guard nor the `deny` rules of the settings refuse a merge through the GitHub API (`gh api … pulls/<n>/merge`, a GraphQL `mergePullRequest`), `gh repo sync <repo>`, `git send-pack`, `git subtree push`, `git http-push`, or an HTTP client such as `curl`: for these writes to the remote, only Claude Code's permission mode stands, and what its auto mode does with them has not been checked. The README says what refuses what; `docs/upgrading.md` has a section from 0.25.1 to 1.0.0, and its item 5 says what going back to 0.29.0 loses; its 0.27.0 to 0.28.0 section says that 0.28.0 dropped the fallback of the sign of life on the age of the last step of `progress.json`; the Development map of `docs/reference.md` lists the guard, the settings model and the type files of the hooks.
- Not checked in a real session. Of 1.0.0, covered by tests but not seen on screen: `quiet N min` on a task line. Of 0.29.0, not seen after its acceptance: the guard on `gh pr merge`, the launch card taking the last run before the configuration, the text-only rejection with the evaluator reading the diff of the fix, the challenger's stop at the first command that detects a mutation, the saving of the targeted reads (not measured), whether the one-hour cache applied, and the Desktop app and the VS Code extension on 0.29.0.

## 0.29.0 — 2026-12-17: a cheaper text-only rejection, targeted reads for the worker and the replanner, a challenger that stops at the first detection, a real-time guard on pushes, and the launch card order

`progress.json` stays `orchestre-progress/4` and the plans keep their format; no key is added to a task or to `orchestre.config.json`. Of the three conditional tasks of the plan, two are cancelled as not delivered and one is delivered. V26, the model of a fix by the ladder, is cancelled (EC1, refused: the measure of the model choice holds one call in the whole plan, which gave the same as the ladder, and one sample cannot show that the call never differs). V27, the verification timeout, is cancelled (EC2, refused: no task went silent on a hung command in any real run, so there is no key `verification_timeout`). V28, the real-time guard, is delivered (EC3, accepted, below). Going back to 0.28.0 stays possible: you lose the cheaper text-only rejection, the targeted reads, the challenger that stops at the first detection, the real-time guard and the launch card order, and nothing else changes; no key of the plan or of the settings is involved. See [`docs/upgrading.md`](docs/upgrading.md).

- Text-only rejection. A rejection by the evaluation whose gaps are all `[text]` stays a rejection and costs a fix, but it gets no model choice: its fix runs on the task's model and at the task's effort (sonnet for a task without `model`, not along the `escalation` ladder), and the measure `model-choice-call` records `skipped: text-only rejection` for a task on haiku or sonnet only. On that fail the evaluator also returns the proofs of the criteria it holds; the next evaluation gets them, the gaps and the diff of the fix, from the commit the rejected attempt's report gives (used only when it is hexadecimal, 4 to 64 characters), and when that diff touches only comments, docs or texts it re-checks the gaps and confirms the proofs, otherwise it judges everything again. A pass still carries one proof per criterion; the workflow cannot enforce which branch the evaluator takes. `skills/prepare/format.md` and `skills/prepare/SKILL.md` say the same.
- Targeted reads. The worker and the replanner no longer read the plan's `DISCOVERY.md` and `HANDOFF.md` whole: they search them for what touches the task's files and for the decisions that cite the task, which cuts the tokens spent on a large plan. A launch prompt that says to read `DISCOVERY.md` first means this reading; the template of `/orchestre:prepare` says it. The decisions already given in the worker's instructions are not read again.
- Challenger. After each mutation it runs the verification commands in order and stops at the first one that exits with a code other than 0: that command is `by`, and the commands after it are not run. The run before any mutation stays whole.
- Real-time guard. During a run, the `/progress` mod refuses to any subagent of the session (a call that carries an `agentId`), not only the agents of the workflow, the Bash commands that the `deny` rules of the settings template refuse: `git push` in each of its forms and `gh pr merge`, as a shell reads them (quotes, options before the verb, `git -C <dir>`, `cd … && git push`, the script of `sh -c` after the shell's options and `--`, `env`, an alias set with `git -c alias.p=push`). A git verb, or a gh word that could make `pr merge`, that an expansion builds (`git $x`, `gh pr $x 1`) is refused (fail closed); an expansion elsewhere (`git commit -m "$(date)"`) passes. The agent gets a tool error: for a push, it tells the agent to commit on its branch and to say in its report what is left to push; for `gh pr merge`, to leave the pull request open and to say in its report that it waits for the user. The guard refuses only those commands: reading `.env` files stays refused by the `Read(...)` rules of the settings alone, which it does not check. Its known limits: it does not see a push or a merge in a script file or a program (node, python…), in a script a shell reads from its input (a heredoc, a here-string, a pipe), behind a program built by an expansion (`$x push`; a git or gh verb built by one is refused), behind a program that runs its arguments and that the guard does not unwrap (`find -exec`, `watch`…), through a git alias from a config file, from `GIT_CONFIG_*` variables or through another alias, or through a `gh` alias, nor during a run of a plan other than the one the mod follows. There the `deny` rules of the settings stay the guard. A run left `in-progress` by a crash keeps the agents' pushes refused until the run is closed. A call of the main conversation, a call outside a run and a guard in error pass.
- Launch card. The mode and the parallelism it offers now come from the buttons' choice, then the last run, then `default_mode` and `max_parallelism` of the plan's `orchestre.config.json`, then `phase` and 4 (0.28.0 took the configuration before the last run): a plan whose last run used `--mode phase` offers `phase` for the next phase, where 0.28.0 offered the configured `auto` and dropped the stop between phases. After a run, the card offers the last run's mode and parallelism until its buttons change them, so a change of `orchestre.config.json` takes effect from the card only once the buttons choose it.
- Docs. `docs/reference.md` describes the text-only rejection, the targeted reads, the challenger and the guard, and its counts of tests follow the suites; `docs/configuration.md`, the model choice of a fix in `docs/reference.md` and the models step of `/orchestre:ready` name the exception of the ladder; `docs/upgrading.md` has a section from 0.28.0 to 0.29.0; the README says what the guard refuses and reads. Known limits of `docs/reference.md` now say what the acceptance of 0.28.0 saw.
- Not checked in a real session. Of 0.29.0, covered by tests but not seen in a real session: the real-time guard refusing a call of a subagent (only the engine kit ran it; the refusal reaching an agent as a tool error with the hook's text was seen in a trial of the mod, R1, not with the guard itself; the acceptance of 0.29.0 checks it in a toy repository before the release is merged), the launch card taking the last run before the configuration, the text-only rejection with the evaluator reading the diff of the fix, the targeted reads of the worker and the replanner, and the challenger's stop at the first command that detects a mutation.

## 0.28.0 — 2026-12-16: what the mod reaches (a notification outside Claude Code, settings, a launch card, a run receipt, the VS Code extension), fixes of the measures

`progress.json` stays `orchestre-progress/4` and the plans keep their format. The measures file `usage.json` stays in format `orchestre-usage/1` and gains the record kinds `harness` and `receipt`; a `usage.json` written by 0.27.0 is read as is. The mod gets three settings in `userConfig`. Going back to 0.27.0 stays possible: 0.27.0 keeps the new keys of a `usage.json` that holds them and ignores them, and refuses to write a record of the kind `harness` or `receipt`; you lose the notification outside Claude Code, the three settings, the launch card with its arguments, the run receipt, and the harness notes; the 0.27.0 pane keeps drawing in the VS Code extension, but without the hidden key reminders, the clickable lines and the cut of a toast to 500 characters and of the status line to 200. See [`docs/upgrading.md`](docs/upgrading.md).

- Fixes of the measures (0.27.0 follow-ups). The pilot's requests between two runs now go to the run that ended last before the request, bounded by the time of the first request the counter saw; the pilot's pre-flight before the plan's first run is not counted, and the launch of run N+1 is counted for run N. Without the hooks, or before an event has tied an agent to a task, a task shows no sign of life, as in 0.26.0, instead of the age of its last step; a reached limit shows no sign on such a task either, and the run card still names it. The plan reader's output requires `all` and `max_phase`, which a reader on haiku dropped, stopping 3 of 5 openings of a phase 2 in the benchmark. The workflow now returns the number of the run it opened (`run`), read from the line `progress.mjs run-start` printed, which the plan reader copies as is into the new field `run_start_output`; the pilot pours the measures under that `run`, and pours nothing, saying so in one line, when the report carries none, rather than filing them under a wrong run.
- Notification outside Claude Code. What asks for someone goes first through the notification of your terminal or host (`$.ui.notify`). The toast and the sound play only when nothing was sent (`isSent: false`, an error, or a Claude Code without the API): when the notification is sent, neither plays. A terminal that sends and swallows the notification gives you neither.
- Settings of the mod. The manifest declares `sound`, `notify` and `openPane` in `userConfig`, rows of `/config` where the host shows them. Once `/progress sound` has been used, the sound it keeps wins over its `/config` row; for the notification and the opening of the pane, the `/config` value wins. In the VS Code extension the mod has no `/config` row, so change its settings from the terminal. On a host without `userConfig`, the mod falls back on its store, then on the defaults.
- Launch card. When no run is in progress and a phase is left, the run card offers `[ ▶ Run phase N ]`, with the mode and the parallelism as two buttons that cycle their values (from the plan's `orchestre.config.json`, then the last run, then `phase` and 4). A click runs `/orchestre:run plans/<name> --resume --mode <m> --parallelism <n>` as if you had typed it; nothing else runs it. While Claude is in a turn of the main conversation, the card does not offer `[ ▶ Run phase N ]` and says why, and a click on a card drawn before that turn puts the command in the prompt: nothing runs. A sent command whose turn ends without a new run gives `[ ▶ Run phase N ]` back. When Claude Code refuses the command or has no such API, it goes into the prompt and the card says so. `[ Resume command in the prompt ]` becomes `[ Command in the prompt ]`, and the command it prepares carries the chosen mode and parallelism.
- Arguments of `/orchestre:run`. `--mode <auto|deviation|phase>` and `--parallelism <n>` (1 to 8) give the choice for this launch: with both, the pilot asks nothing, says in one line that they come from the arguments, and leaves `orchestre.config.json` as it is; with one, it takes the place of its key; a value outside those is left out and said.
- Harness notes. Five reports (the worker's, which the isolated worker shares, the verifier's, the evaluator's, the challenger's and the integrator's; one rule, word for word, in the six agent files) may carry an optional `harness`: short texts on what the tooling did to the agent. The workflow returns them per task as `harness: { <task>: [ { step, note } ] }` and logs each as `harness: <task> <step>: <note>`; nothing enters `progress.json`. The pilot pours them with the measures.
- Measures file. `usage.json` gains the kinds `harness` (`{ run, task, step, note }`, never added twice) and `receipt` (`{ run, placed, reason? }`, a later one replaces it); the format stays `orchestre-usage/1`. The pour of the pilot prints a second line on the receipt of its run: `receipt: placed in the conversation by /progress for run <run>`, `receipt: not placed for run <run>` or `receipt: none recorded for run <run>`.
- Run receipt. At the end of each run, `/progress` places one block in the conversation: what the run merged, its extra attempts, what waits for you, the harness notes, its tokens and what comes next. Only the session that ran the run's agents places it and records it: the one where an agent tied to a task of the plan was active since the run started, never a session that only follows the plan, even when a subagent of its own works during the run. There is none for a pilot started with `claude --bg`, because a session that draws nothing never starts following the plan, so the reread of `progress.json` that places the receipt never runs there; none on a Claude Code without turn and tool events, where no agent is tied; and it is not placed in the VS Code extension. When the pour prints `receipt: placed`, the pilot's summary leaves out the receipt's figures; with `receipt: not placed` or `receipt: none recorded` (the record can land after the pour), it writes them as before.
- The pane in the VS Code extension. It has drawn there since 2.1.299, without keyboard shortcuts: the key reminders (`1:`, `l:`, `x:`) are no longer shown there, each line of "Your turn", the log counter and `✕ Close` are clickable as a whole, and, once the session has drawn on VS Code or attached from it, a toast is cut to 500 characters and the status line to 200, on every surface of that session until the next session start. A surface the mod does not know keeps the keys and cuts nothing.
- Docs. `docs/reference.md` no longer says that nothing is drawn in the VS Code extension and describes the notification and its fallback, the settings, the launch card, the arguments, the receipt and the harness notes; the README has a section on what the mod reads, writes, launches and submits; `docs/configuration.md` describes the three settings of the mod and the two arguments of `/orchestre:run`. `docs/upgrading.md` has a section from 0.27.0 to 0.28.0.
- Not checked in a real session. The native notification on each surface (terminal, Desktop app, VS Code extension) and the three rows of the mod in `/config`; the launch card, a click on `[ ▶ Run phase N ]` during a turn of the pilot, and the pilot reading the two arguments the card passes; the plan reader on haiku copying `run_start_output` (if it does not, no measures are poured, with no message); a harness note given by a real agent; the run receipt in the terminal, its redraw with the harness notes after the pilot's pour, and whether the receipt record lands before the pour; the pane in the VS Code extension, namely the whole-line click on the lines of "Your turn" and on the log counter, and the cut of a toast to 500 characters and of the status line to 200 (these two limits come from the plan, not from the documentation of Claude Code). The tests of the view model and of the engine cover them.

## 0.27.0 — 2026-12-16: measures (tokens, silences, workflow), a sign of life, a cost line, a benchmark plan, fixes of the pane

`progress.json` stays `orchestre-progress/4` and the plans keep their format. A new file, `plans/<name>/usage.json` (format `orchestre-usage/1`), holds the measures; it lives outside git, next to `progress.json`, and `scripts/usage.mjs` is its only writer. Going back to 0.26.0 stays possible: 0.26.0 ignores `usage.json`. See [`docs/upgrading.md`](docs/upgrading.md).

- Measures file. `plans/<name>/usage.json` holds, run by run, three kinds of records: the tokens of the run, the silences and the measures of the workflow. It is listed in `.git/info/exclude`, as `progress.json` is, and never enters the contract of `progress.json`. The writes are best effort: a write that fails or is refused is not retried, so a lost batch undercounts, and the file is never a condition of a run.
- Token counter. The mod counts the tokens of each request of the pilot session and of each agent of the workflow (from the `turn.step` events), by model, and by task and step when it can tie an agent to its task. The pilot counts only between the start and the end of a run, and an agent goes to the earliest run not yet ended at its first request, including a run that starts up to 5 minutes later (the plan reader writes its run start after its first requests), and a request that no run claims within 5 minutes is dropped. The sums are poured into `usage.json` at most every 30 seconds and at the end of a pilot turn. A session where the mod's hooks do not run (a Claude Code without the events) counts nothing; a session that draws no pane (a pilot in the background) still counts, which no test covers. An agent is tied to its task by the first `progress.mjs step` command of its prompt or of its Bash calls; the worker isolated in a worktree and the challenger, which carry none, are tied by the opening words of their prompts (`Task <id> of the plan <plan>. First read`, `Challenge of the task <id> of the plan <plan>: `). The clerk that notes the start of a task in a worktree runs the worker's step for it (`isolated: true`), which ties nothing, so its requests never go under the task's `worker` step. Tied to no task: the plan readers, the replanner and its model choice, the evaluator of a re-evaluation after a refused pass, the clerks that note a start in a worktree, wait for a ruling, close a task or end the run, and the clerk that applies the rulings.
- Sign of life. On the tasks card, a task in progress ends its line with `active 0:12`, the age of the last `turn.start`, `turn.step` or `tool.call` of its agents; after 10 minutes without activity it shows `silent N min` in the alert color and sends one notification. The sign of a parallel task follows its worker, not the clerk that noted its start. Each silence is written to `usage.json` with its cause: `usage-limit`, `command-running` or `no-activity`. A Bash call ends at its timeout (10 minutes at most unless `BASH_MAX_TIMEOUT_MS` raises it), and its command then moves to the background or is stopped: `command-running` marks only a call still open 10 minutes after the agent's last activity, and a long verification usually shows as `no-activity`. Without the hooks, or when no agent is tied to the task, the sign falls back on the age of the last step of `progress.json`: it then neither notifies nor writes a silence. A reached usage limit shows `limit reached` in place of `silent`, with no notification.
- Usage-limit line. When `$.session.usage()` says that a limit of the plan is reached, the run card gives a `limit` line with its name and the time left before the reset, shown as a duration (`resets in 2 h 05`), and says that the run waits.
- Cost line. The run card has a `cost` line: the tokens of the run (input, output and cache creation; the cache reads are not added), the context of the pilot session and the limits of the plan, while the run is live. A token count that is missing or zero is not shown; the context and a limit show only when `$.session.usage()` gives them (0% included). No line appears when nothing is measured. No dollar figure.
- Tokens in the end-of-plan summary. The summary of a finished plan has a `tokens` line: what the agents spent over every run, the pilot apart, and the share read from the cache (cache reads over input, output, cache creation and cache reads).
- Measures of the workflow. The report of a phase run carries `measures`, a list of `workflow` records that the log repeats: at each start, taken once the scheduling pass has launched every task it can, the tasks in progress, the ready tasks left waiting for a slot, the tasks not ready and why, the worktree of a parallel task, and, at each fix, the model choice of the replanner against the escalation ladder. `/orchestre:run` pours them into `usage.json` after each run, under the number of that run (the highest `number` of `runs` in `progress.json`); a record with the same run, measure, task and step replaces the earlier one, so pouring a run again counts it once. They change no decision of the workflow.
- Benchmark plan. `sh tests/toy-repo.sh <folder> --benchmark` lays down, next to `plans/demo`, the plan `plans/bench` (branch `plan/bench`, 6 tasks in 2 phases) to replay the same work and compare runs; `tests/benchmark.test.mjs` checks it in `npm run test:scripts`. `docs/reference.md` says what to note.
- Settings. `settings.mjs` now allows `usage.mjs`, and the `run` skill carries its permission. On an existing install, `settings.mjs check` reports that rule as missing until `settings.mjs apply`, or the next `/orchestre:install`, `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run` that offers it.
- Fixes of the pane (V08). At 44 columns, when the buttons of a compact Detail card take two lines, only an item with a `ref` shortens its first button to `[ Go over ]`; a manual action keeps `[ Settle the prerequisites ]`. A compact card at 58 columns now shows `[ more ]` whenever its `when · where` line is cut, which is the case of most reviews and auto-decisions; `[ more ]` shows the whole line. At 50 and 44 columns no line of the folded auto-decisions is wider than its card: the label falls back to `N later`, then is cut. `[ ✓ All done ]` leaves one grouped line in the short log; neighboring pilot entries without a task id group when their texts are equal; an entry that starts with its task id keeps no stray ` : `. Its Undo reopens only what that press closed, not an item closed in between by `/orchestre:done`; a small window remains of about one process start, between the pane's read and its write. The line and Undo say `1 auto-decision` in the singular. The header no longer reads `plugin.json` again after a failed read.
- Docs. `docs/reference.md` describes the measures file, the sign of life, the cost line, the measures of the workflow and their pouring, and how to replay the benchmark; its counts of tests follow the suites. `docs/upgrading.md` has a section from 0.26.0 to 0.27.0.
- Not checked in a real session. The sign of life, the usage-limit line, the cost line, the tokens of the summary, the token counter and the silence cause `command-running` are covered by tests that feed made-up events modeled on the trials of the plan; nobody has seen them in a real Claude Code pane. `command-running` also relies on Claude Code keeping the `tool.call` hook open until the call ends, which has not been shown: if the hook ends early, such a silence is recorded as `no-activity`. Nobody has seen on screen the pane fixes of V08 either: `[ more ]` on a cut `when · where` line at 58 columns, the label of the folded line falling back to `N later` at 50 and 44 columns, the short first button kept only for a ref at 44 columns, the grouped line after `[ ✓ All done ]`, and the singular `1 auto-decision`. Nor has a real run poured its measures into `usage.json`, nor `usage.json` totals been compared with `/workflows`. The acceptance of 0.27.0 checks them.

## 0.26.0 — 2026-12-14: a lighter pane (folded auto-decisions, compact card, end-of-plan summary), an announced mode, a leaner task template

`progress.json` stays `orchestre-progress/4` and the plans keep their format: a task that still carries `context_budget` or `max_turns` stays valid, without a warning. Going back to 0.25.1 is supported. See [`docs/upgrading.md`](docs/upgrading.md).

- "Your turn", title and counters. The title now stands alone on the first line, and the counters (now, to settle, reviews, auto-decisions, moved to tickets) take the line under it, on two lines if needed, so that a side pane no longer cuts them. `/progress text` prints them the same way.
- `overdue`. An auto-decision whose next phase has started now shows `overdue`, at the head of the group **Later**, instead of the stale `before phase N`. It is not counted as `now`: the badge, the banner, the state line and the title counter do not change. `/orchestre:status` and `progress.mjs status` show it the same way.
- Folded auto-decisions. From two open auto-decisions, "Your turn" gives them one line, after the points to settle and the reviews, with their count and how many are overdue. Under it, three buttons: `[ Go over with Claude ]` (fills the prompt with all of them, sends nothing), `[ ✓ All done ]` (closes them all at once, with an Undo) and `[ Show the N ]` (each gets its own line; `[ Fold ]` goes back). The pages and the keys `1` to `9` follow the lines shown. `/progress demo` now has two auto-decisions, so that it shows the fold.
- Compact Detail card. When and where stand on one line, the text is bounded to 3 lines followed by `[ more ]`, and the buttons stay on one line (for a review or an auto-decision, at 58 columns the card holds in 7 lines at most, and its first button is then `[ Go over ]` or `[ Review ]`). `[ more ]` shows the whole card, `[ less ]` folds it back, `[ ✎ Edit text ]` opens it whole. The help note under the buttons shows until you use a button of a Detail card; the pane remembers it in the store of the mod, and keeps showing it if the store cannot keep it. The card of an issue is unchanged.
- Grouped log. Neighboring pilot entries that differ only by the task id fold into one line (ids first, `×2` for a repeated one); `l` still shows every entry.
- End-of-plan summary. Once every task is merged and no run is live, the run card gives the cumulated time of the runs, the phases, the extra attempts per task and the gaps of the rejections by nature (`[code]`, `[test]`, `[text]`, `[report]`, `[other]`, when a gap carries one), then `[ PR draft in the prompt ]` and `[ Close the plan ]`.
- Version in the header. The header of the pane and `/progress text` show the version of the plugin; when `plugin.json` cannot be read, they stay as in 0.25.1.
- Task template. `/orchestre:prepare` no longer writes `context_budget` and `max_turns`, which no script read; the token estimate is described as an order of magnitude, not a budget. The launch prompt of the template no longer fixes the branch `task/T01`: it refers to the branch the instructions of the run give, which can be a resumed branch.
- Remaining attempts. Every fix prompt tells the worker which fix it is out of `max_fixes` and that, after the last one, a task still rejected is blocked and waits for a human.
- Announced mode. When `orchestre.config.json` gives both `default_mode` and `max_parallelism`, `/orchestre:run` asks nothing: it announces the mode and the parallelism in one line, says that they come from the configuration and how to change them, and goes on. To change them, edit `default_mode` and `max_parallelism` in `orchestre.config.json` and commit the file on the integration branch between two runs, or ask for another mode and the pilot edits and commits it; a run already launched is not interrupted, and the change holds from the next `/orchestre:run`. Without these two keys, the question stays.
- `PROGRESS.md`. The pre-flight of `/orchestre:run` commits the regenerated `PROGRESS.md` without a question when it changes only by spaces (`git diff --ignore-all-space --quiet`), with the same message; a changed cell is still shown and asked.
- Docs. `docs/reference.md` describes the new pane and the announced mode, and its "Known limits" no longer say that 0.6.1, 0.6.2, 0.12.0 and 0.13.0 have not run for real; they name what stays unverified and add that a pilot session moved to the background does not keep a run going. `docs/upgrading.md` has a section from 0.25.1 to 0.26.0.
- Not checked on screen. The folded auto-decisions, the compact Detail card, the end-of-plan summary, the grouped log, the version in the header, the counters line and `overdue` are covered by the tests of the view model and of the engine; nobody has seen them in a real Claude Code pane yet.

## 0.25.1 — 2026-12-11: the tickets after 0.25.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.25.1 changes no behavior (only a comment of `plan-lint`, `docs/reference.md` and the tests), so going back to 0.25.0 is supported. See [`docs/upgrading.md`](docs/upgrading.md).

- Tests. Scenario M7 covers a model choice with an invalid model and a valid effort: the fix follows the escalation ladder and keeps the effort returned. A mutation that dropped that effort whenever the model was invalid survived every test.
- Texts corrected against the code and the Claude Code docs. The header of `plan-lint.mjs` lists the checks of the effort: an unknown effort is an error, `max` on a remaining task a warning. `docs/reference.md` says that `maxEffortLevel` caps the effort from any settings file, not only from managed settings, the lowest one applying, and calls the organization's cap an effort limit, as Claude Code does.

Fixes #38.
Fixes #39.
Fixes #40.

## 0.25.0 — 2026-12-10: the effort of every agent is set at its call, and plan-lint checks the effort of a task

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.25.0 changes one script (`plan-lint` now refuses an unknown `effort`, so a plan that carries one must be fixed), the workflow, the agents and the skills `prepare`, `run` and `ready`. Going back to 0.24.0 is supported. See [`docs/upgrading.md`](docs/upgrading.md).

- Effort at each call. Every agent call of the workflow passes an effort from one table (the model choice of the replanner for a fix runs at `low`): `medium` for clerk, plan-reader, verifier, integrator, scribe and challenger, `high` for evaluator, replanner, worker and isolated-worker. A run no longer depends on the effort of the pilot session, and the frontmatter of each agent carries the same value, for a use outside the workflow. The worker runs at the task's effort, `high` when it has none.
- Effort of a fix. The model choice of a fix now also returns an effort (`low` to `xhigh`, never `max`), raised to the task's effort; without a valid answer, or with no call (a task without a model, or on opus or fable), the fix keeps the task's effort. The replanner raises the effort before it changes the model. The log line of each fix gives its effort; `progress.json` is unchanged.
- Grid for a task. `/orchestre:prepare`, the replanner and the pilot choose the effort of a task along one grid: `low` for mechanical work on haiku, `medium` for a well-specified task on sonnet, `high` for a hard or long task or one on opus, `xhigh` only with its reason in `model_reason`, never `max`. The task template no longer offers `max`.
- plan-lint. An `effort` other than `low`, `medium`, `high`, `xhigh` or `max`, is an error that names the task, the value and the accepted values; a value that is not a single name is an error that names the task and the accepted values. `effort: max` on a task still to do is a warning, not an error. A task without `effort` stays valid, with no warning.
- Pre-flight. `/orchestre:run` and `/orchestre:ready` report `CLAUDE_CODE_EFFORT_LEVEL` when it is set, in one non-blocking line: it replaces the effort of each task and agent.
- Gaps and the evaluator. The nature of a gap (`[code]`, `[test]`, `[text]`, `[report]`) stays in English whatever the language of the plan, and the rest of a gap follows the language of the instructions; the worker's fix rule reads "do not undo what the fix of an earlier rejection added"; `format.md` states what the evaluator receives after a fix.
- Docs. `docs/reference.md` gives the table agent, model, effort, the order of precedence and the counts of the tests; `docs/configuration.md` describes `effort` in a task.
- Tests. `plan-lint.test.mjs` covers the effort of a task; `scenarios.mjs` pins the effort at each call, the effort of a fix, the skipped model choice and the scenario FL5 (the evaluation sent back for proofs gets the gaps of the earlier rejection); `commands.test.mjs` pins the grid, the pre-flight and the frontmatter of the agents.

## 0.24.0 — 2026-12-10: the fix loop remembers its earlier attempts, and plans stop asking the report for proof

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.24.0 changes none of the scripts (only the workflow, the agents and the skills `prepare` and `run`), so going back to 0.23.0 is supported. See [`docs/upgrading.md`](docs/upgrading.md).

- Fix loop. After a rejection, each fix now gets the summaries of the earlier attempts, the files they changed and the gaps of every earlier rejection. The evaluator gets the summary of every attempt with its number, and from the second attempt on the gaps of its own earlier rejections, which it checks first before judging the rest; a new gap stays possible. A fix's report no longer has to repeat the earlier ones: a criterion that asks for report content is met if an attempt's report holds it, unless a later attempt contradicts it. The JSON written to `progress.json` is unchanged.
- Nature of each gap. The evaluator starts each gap of a rejection with its nature in brackets: `[code]`, `[test]`, `[text]` or `[report]`; the workflow puts `[other]` in front of a gap without a valid nature. The gaps stay texts, so the nature is read in `progress.json` (`rejections`) and in the `rejection` entries of `HANDOFF.md` (for a blocked task, the last rejection is in its blocker); the log of the workflow, in `/workflows`, counts the gaps per nature after each rejection by the evaluation.
- Model of a fix. A task on opus or fable no longer calls the replanner to choose the model of a fix: its answer was known in advance (bounded by opus, raised to the task's model), so the fix keeps the task's model.
- No criterion on the report. `/orchestre:prepare`, the replanner and the pilot no longer write a criterion that bears on what the worker's report contains: a criterion is demonstrated by the diff or by a verification command, and a request to the report goes in the launch prompt. A task whose deliverable is the report itself (global review, measure, probe) keeps such criteria, and the evaluator still accepts the proof of type `report`, which plans already written need.
- Tests. `scenarios.mjs`: scenarios on the summaries and gaps passed to the fix and to the evaluator, the natures of the gaps, and the skipped model choice. `commands.test.mjs` pins the new rules of the agents and skills.

## 0.23.0 — 2026-12-02: "Your turn" keeps only what matters, and follows the conversation

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.23.0 changes none of the scripts (only the workflow, the agents, the skills `run` and `done`, and two prompts of the `/progress` pane), so going back to 0.22.3 is supported. See [`docs/upgrading.md`](docs/upgrading.md).

- Fewer reviews. On 22 real plans, about 7 reviews out of 10 were free notes of a worker ("No forbidden file touched…", a test not run, a remark on a text), each one a `review · major` in "Your turn"; real defects sat among them without an issue. A deviation of type `review` written by a worker no longer becomes a review as is: the replanner sorts it. It stays a review only if the human must do it themselves before the PR and no agent can (a file or a command forbidden to the agents, a manual action outside the repository without which the merged work does not run). Every other one is rated like a deviation: a minor one is an entry of HANDOFF.md that asks nothing, a major one is an issue with its options. A replanner without an answer leaves them as reviews, without a stop. The worker's instructions keep `review` for a forbidden file or a refused verification command. Cost: one replanning more for a task whose only deviations are reviews.
- "Your turn" kept up to date. Claude may now start `/orchestre:done` itself: as soon as the user says in the conversation that a review or an auto-decision is dealt with, it closes that one, and never an item the user did not name. `/orchestre:run` has the pilot record at once what the user says they did (`/orchestre:done`, `progress.mjs did`, `progress.mjs rule`), during a run too. In the `/progress` pane, the prompts of `[ Review with Claude ]` and `[ Go over with Claude ]` ask for the close once the user says it is dealt with.
- Issues in plain words. The replanner writes the title, the context and the options of an issue for a human who did not follow the run: what the application shows or does, the risk, the concrete effect of each option; task ids and code identifiers come after, in parentheses. `/orchestre:run` asks its questions the same way, without them.
- Docs. `docs/upgrading.md` says 0.22.2 changed none of the scripts (only the workflow); the README has its own "Going back" bullet, which names the false stop of 0.22.0.
- Tests. `scenarios.mjs`: U2b (reviews sorted, a silent replanner), and the scenarios with a worker's review updated. `commands.test.mjs`, `mod-progress.test.mjs` and the mod's `progress.test.tsx` pin the new texts.

Fixes #31 and #34.

## 0.22.3 — 2026-11-26: /orchestre:prepare starts on its own only when orchestre is named

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.3 changes only the description of the skill `prepare`, so going back to 0.22.2 is supported. See [`docs/upgrading.md`](docs/upgrading.md).

- `/orchestre:prepare`. Its description is the only text of the skill that Claude reads before starting it. It now limits the skill to the orchestre plugin: Claude starts it when the user types the command, or names orchestre and asks for a plan for it. The words orchestrator, agents, roles or master plan alone no longer start it, in any language. Before, a request for a master plan "for the orchestrator", meant for another tool, started it in a conversation about a training course. The typed command is unchanged.
- Tests. `commands.test.mjs` checks that the description of `prepare` states that limit.

Fixes #32.

## 0.22.2 — 2026-11-20: fewer stops: whole gaps in the step of a fix, and the texts after 0.22.1

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.2 changes no script and adds no field, so a file it wrote is read as it is by 0.22.1 and by 0.22.0, and going back within 0.22 is supported. See [`docs/upgrading.md`](docs/upgrading.md).

- Step of a fix. The `step` payload of a fix now carries each gap of its rejection whole, on one line, never cut with an ellipsis, as `close` already did. A worker that completed a cut gap in its heredoc could change the payload and fail its digest (run 16).
- Circuit breaker. For a task whose integrator returned no verdict, the detail now reads `<ids> without a merge verdict, which may have run: see merged_unclosed.` instead of saying the merge was interrupted, which was wrong when the breaker tripped at a later call.
- Tests. Every prompt of the scenarios is checked for a payload text cut by an ellipsis that the prompt gives longer; a scenario covers a test-file mutation the challenger reports as equivalent; `progress.mjs apply --run-stopped` with no run in progress and nothing to apply leaves `progress.json` byte-identical.
- Texts corrected against the code. The 0.22.1 bullet on the pane says the `isCollapsed` mounts clear the `isCollapsed` type warnings only (other type warnings of `npm run validate` remain in `tests/progress.test.tsx` and `register.tsx`); the 0.20.0 retry no longer lists the wait, which arrived in 0.21.0; `docs/reference.md` gives the test counts and the scenarios that run real scripts as the suites print them. The README splits the row of the buttons of the issue card (`[ Accept the N recommended ]` on the Your turn card, `[ ✓ I did it ]` on the card of a prerequisite) and says which downgrades are supported.

Fixes #22.
Fixes #23.
Fixes #24.
Fixes #25.
Fixes #26.
Fixes #27.
Fixes #28.

## 0.22.1 — 2026-11-19: fewer stops: the challenger's equivalent mutations, merges without a verdict, and the texts after 0.22.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.1 adds no field, so a file it wrote is read as it is by 0.22.0 and going back is supported (with the false stop of the empty `waits`, below). See [`docs/upgrading.md`](docs/upgrading.md).

- Challenger. An equivalent mutation (`equivalent: true` with a `reason`, because no test could observe it) is logged and not counted: it neither rejects the attempt nor uses up `max_fixes`. Without a reason it counts as not detected. After a rejection, the fix may answer a survivor it judges equivalent with a deviation that names the mutation and says why, and the evaluator weighs that reason against the diff. From the second pass, the challenger is told the mutations already tried. A pass that tried no countable mutation is the blind spot `challenge of <id>: no mutation tried`, never a rejection.
- Merges without a verdict. A task whose integrator was launched and gave no verdict (no answer, an error or the circuit breaker, even when it trips at a later call) always comes out in `merged_unclosed` with `merge: "unknown"`, and `merged_unclosed` is returned on any return when it is not empty, not only on a breaker return. The pilot checks for the commit `task <id>:` and reruns the post-merge check by hand if it is there.
- Run 14's false stop. The output of `progress.mjs close` always carries `waits`, empty or not, and the workflow requires it: a clerk that dropped `waits: []` can no longer stop the run on `Progress of <id>: output of close not read`.
- Rulings after the last run. Section 4 of `/orchestre:run` lists `pending_rulings` and `pending_done`, offers `unrule` and `undid`, and runs `progress.mjs apply` once the issues of the last phase are settled and no run is `in-progress`. At point 4 of the pre-flight, when a run is still `in-progress`, the pilot asks whether it is stopped and runs `progress.mjs apply <plan> --run-stopped`, which first marks that run `interrupted`, then records the rulings in `applied_outside`, never in the dead run.
- Texts corrected against the code. `docs/reference.md` (test counts, the retry of a refused progress write, the notifications, the moment of an issue, the challenger's worktrees at the pre-flight, `waits`), `docs/upgrading.md` and `docs/configuration.md` (`ruling_wait_minutes` is a deadline counted from the close), the retry of the 0.20.0 section and the `status` claim of the 0.22.0 section of this file. The README gets the buttons of the issue card, the Undo of a ruling or a `did`, the `challenge` step of the flowchart, and the step of 0.20 in Upgrading.
- Pane. A rejection by the challenge reads `rejected by the challenge: <mutation>` without the prefix the workflow writes on each gap, the note under `[ ✓ I did it ]` and the demo toast say `PREREQUISITES.md at the next apply`, and the mounts of the pane tests pass `isCollapsed`, which clears the `isCollapsed` type warnings of `npm run validate` (other type warnings remain, in `tests/progress.test.tsx` and `register.tsx`).

Fixes #11.
Fixes #12.
Fixes #13.
Fixes #14.
Fixes #15.
Fixes #16.
Fixes #17.
Fixes #18.
Fixes #19.
Fixes #20.

## 0.22.0 — 2026-11-19: fewer stops: the challenger, and the fixes after 0.21.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.0 reads a file that 0.21.0 wrote, but 0.21.0 refuses a `progress.json` that holds one of the 0.22.0 additions (`is not allowed` for the step or the rejection `challenge`, `field unknown` for `applied_outside` and `applied_before`), so going back to 0.21.0 is not supported. See [`docs/upgrading.md`](docs/upgrading.md).

- Challenger. A task marked `challenge: true` in its frontmatter is challenged after each successful evaluation. The `challenger` agent (sonnet) works in a worktree of its own, on a detached checkout of the task's branch, tries 3 changes at most of the code the task added, never of its tests, and runs the task's verification commands after each. A change that no command detects rejects the attempt (`by: challenge`): the fix adds the missing test, then verification, evaluation and challenge run again, within `max_fixes`. A challenger that does not answer, or cannot run its pass, is no rejection: the task merges with a `blind-spot · minor`. `worktrees.mjs clean` also removes the challenger's detached worktrees.
- The key `challenge`. `plan-lint` accepts only `true` or `false` (absent means `false`) and passes the key to the workflow, in the plan view and its digest, only when true: a plan without it behaves as in 0.21. `progress.json` accepts the step `challenge` and a rejection `by: challenge`.
- The pane shows the step `challenge` in the timeline of the tasks card and in the steps line of the run card (`chall`); the banner and the task line say `challenge` while it runs, and a rejection reads `rejected by the challenge: <mutation>` in the news and the log.
- Skills. `/orchestre:prepare` marks `challenge: true` on the tasks whose reason to stand alone is risk and says so in its summary; `format.md` has the key in the task template. `/orchestre:ready` offers the key for the risky tasks of an older plan, and `/orchestre:run` explains a rejection by the challenge in its report. `tests/commands.test.mjs` checks the key cited by the skills against plan-lint and the workflow.
- Undo during a run. `progress.mjs apply` leaves out a ruling or a `did` withdrawn while it runs (`unrule`, `undid`, the `[ Undo ]` of `/progress`), with a log line, applies the rest and exits 0; a task whose wait ended on a ruling withdrawn before the apply starts without it, and its step says so.
- Pre-flight of `/orchestre:run`. Before `apply`, the pilot lists the rulings and the prerequisites noted done between runs and offers to withdraw them. The rulings applied there are recorded in the run that starts next (`rulings_applied`, `applied_before` in `progress.json`, `before_run` in the output of `apply`).
- Fixes after the acceptance of 0.21.0. `progress.mjs rule` refuses an option whose amendments all target tasks merged or cancelled since its issue was raised, that adds no task and that writes no HANDOFF entry other than its decision (an option that also writes a review, a ticket or another entry stays valid); the pane and `progress.mjs status` show it invalid with the same reason (`/orchestre:status` does not list options). In mode `deviation`, the pane tells the run's wait apart: `Now: the run waits for it <m:ss>, then stops` on the card, `‖ run waits for you` on the run card and the banner, and a notification when issues arrive. `[ Accept the N recommended ]` leaves out human issues. The clerk runs a run end refused as `payload altered in transit` once more, and a close output whose `issues` does not give one id per issue maps none of them.

## 0.21.0 — 2026-11-18: fewer stops: answering during the run

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.21.0 reads a file that 0.20.0 wrote, but 0.20.0 refuses, with `field unknown`, a `progress.json` that 0.21.0 has written, so going back to 0.20.0 is not supported. See [`docs/upgrading.md`](docs/upgrading.md).

- Answering during the run. A task that a valid option of an open, non-human issue would amend waits for your ruling once it is ready, up to `ruling_wait_minutes` in `orchestre.config.json` (15 by default, an integer from 0 to 60, 0 to never wait), while the rest of the phase goes on. Answered in time, the ruling is applied during the run (`progress.mjs apply`, one commit) and the task starts with the verifications and dependencies added. Released or past its deadline, it starts without the ruling, and the log says so. A ruling recorded while tasks run is applied right after the next close.
- Script side. `progress.mjs close` gives each such issue a deadline and lists the tasks it holds (`waits`). New commands: `wait` (blocks at most 100 seconds per call, then `again`), `release` (the tasks start without the ruling), `did` and `undid` (a manual prerequisite noted done, written into PREREQUISITES.md by the next `apply`).
- Mode `deviation`. A major issue that is not human no longer stops the run at once: no new task starts, the tasks in flight finish, then the run waits for the ruling up to `ruling_wait_minutes`. Ruled in time, the phase goes on; released, past its deadline or after a failed wait, it stops as before.
- The pane. An issue's detail card has a button per option, `[ Other… ]`, `[ Ask Claude ]`, `[ Decide later ]`, `[ Accept the N recommended ]` and `[ ✓ I did it ]`, and works during a run; an issue with options counts as `now` then. A waiting task shows `‖` and a countdown, with notifications for the arrival of the issues and the start without a ruling.
- Three human stops for an apply during the run: `Rulings not applied during the run`, `Rulings applied during the run: output of apply not read` and `Rulings refused by apply during the run`. A stopping run lets the waits already running finish first.
- Skills. `/orchestre:run` applies the rulings and the prerequisites noted outside a run at its pre-flight, and allows during a run only `rule`, `release` and `did`; `/orchestre:ready` reports them without applying them.
- Fixes after the acceptance of 0.20.0. Issues raised by the run end without an ISSUES.json entry have each option marked invalid, and `rule` refuses them. `close`'s `rejected` items carry `issue` and `title`; an automatic decision that close rejects, or that a refused close carried, no longer counts, and its issue is open again. The stop `Progress of <id> not committed` lists every HANDOFF line close would have written, and those issues are settled by a text answer after the pilot writes the actions by hand.

## 0.20.0 — 2026-11-17: fewer stops: the issue register, and rulings by reference

`progress.json` changes format (`orchestre-progress/3` to `/4`); the plans do not. Settle the open issues before updating: see [`docs/upgrading.md`](docs/upgrading.md).

- Issue register. `plans/<name>/ISSUES.json` (`orchestre-issues/1`), tracked by git and written by `progress.mjs` alone, keeps each issue whole: its options with their HANDOFF entries, added tasks and amendments, its status and its ruling. When an issue is raised, each option gets a dry run: the script applies it to a temporary copy of the plan and runs plan-lint, and writes `valid` and `invalid_reason`. An invalid option is not offered, and the pilot says why. `progress.json` keeps a short copy of each open issue for display (`effect`, `amends`, `valid`).
- `progress.json` in `orchestre-progress/4`. A `/3` file from 0.19 is read, and converted at the next write. An open issue inherited from `/3` has no actions any more: it is settled by a free answer.
- Rulings by reference. `args.rulings` is gone. The pilot settles an issue with the question tool, then records the answer with `progress.mjs rule` (`{ issue, option }` or `{ issue, text }`, one at a time or as `{ items }`, recorded whole or not at all); `progress.mjs unrule` withdraws it until it is applied. The answer lives in `progress.json` only (`pending_rulings`), outside git, and the issue leaves "Your turn" and `/orchestre:status` at once. When at least two issues have a valid recommended option, the first question is `Accept the N recommended options?`. `/orchestre:run --resume` lists the rulings recorded and not applied yet.
- `progress.mjs apply`. At the start of the next run, the plan reader opens the run, runs `apply` (one commit `progress: rulings <ids>`), then reads the plan: HANDOFF.md, the task files, ISSUES.json and PROGRESS.md are written by the script, in one agent call where 0.19 had one scribe call per ruling. The decision and the actions of an option get the same HANDOFF.md lines as in `close`. A task an option adds joins the phase of the run that applies it when its own phase is earlier, noted `amendment · minor · <id>: phase <a> raised to phase <b>…`. A task an option adds that shares files with a task of its phase gets a dependency on it automatically instead of stopping the run, noted `amendment · minor · <id>: depends on <other>, added automatically: …` (`plan-lint --json` gains `overlaps`). A ruling that `apply` refuses stops the run before any task, in `awaiting-ruling`, with `rulings_refused`; the others are applied. Its issue is open again, the option invalid with the reason, when plan-lint or an action refused the option or when the issue has no entry in ISSUES.json; a ruling on an unknown or already settled issue, an absent option or an option already invalid is dropped, and the `detail` says so. `apply` refuses (code 1, nothing written, the rulings kept) when a ruling is withdrawn or changed while it runs. The return's `rulings_applied` lists `{ issue, task, option, text }`, and `ruling.commit` stays null in ISSUES.json: the commit is in the output of `apply` (of `close` for an automatic decision).
- `progress.mjs close` writes and commits the plan. On the integration branch only, in one commit `progress(<id>): <status>`: the HANDOFF.md entries, the files of the added tasks, the amendments, PROGRESS.md, ISSUES.json and DISCOVERY.md when it changed. What plan-lint refuses is put back and listed in `rejected`; an amendment of a merged or cancelled task is listed in `discarded`. An automatic decision whose option cites a path that neither exists nor is owned by a task the close adds is rejected by `close` itself: nothing of its option is written, its issue stays open, HANDOFF.md gets `needs-human · major · inconsistent auto-decision: <path> does not exist and no task creates it`, and the run stops for a human. Run twice, `close` adds no issue and no automatic decision again. `close`, its dry run and `apply` no longer run plan-lint while they hold the progress lock. A task with neither findings nor flaky tests closes in one haiku call by the clerk; otherwise the scribe adds the findings to DISCOVERY.md, then runs `close`. `docs/reference.md` describes its input and its output.
- `run-end` keeps the rulings applied and the amendments discarded that `apply` noted in the run, and adds those of the summary, instead of replacing them.
- Digests. Every progress command carries a `_digest`, and the script refuses a payload that does not match (`payload altered in transit`, nothing written); the workflow runs that call once more, for the steps that go through the clerk or the plan reader only (the run start, the start of a task, the close and the run end); the steps the task's own agents write are not retried. The workflow checks the agent's copy of the output of `close` and `apply` against their `digest`; a copy that does not match stops the run for a human.
- The pane and `/orchestre:status` read the format `/4`. An issue you have answered stops showing in "Your turn" even though the answer is not applied yet.
- Agents: `plan-reader` describes the run it opens, `run-start`, then `apply`, whose commit is the script's, then plan-lint; `scribe` no longer describes a ruling at the start of a run.
- Skills: `run` settles the issues as above, lists the pending rulings on `--resume`, and no skill cites `rulings` as an argument any more. It asks for a free answer, without options, for an issue that has no entry in ISSUES.json; it writes by hand only the issues of `merged_unclosed`, which `rule` refuses, and runs plan-lint until "valid plan" before their commit. On `Progress of <id>: output of close not read`, it reads the commit of the close and never runs `close` again; on `Progress of <id> not committed`, it writes the HANDOFF.md entries the refused close left in the stop issue and commits them with DISCOVERY.md before the new run. `format.md` shows `ISSUES.json` in the structure of the plan; `tests/commands.test.mjs` checks the commands, fields, stop titles and details they cite against the scripts and the workflow.
- Progress lock. `close` and `apply` commit under `.progress.lock`, and a lock whose process still runs is never taken over, whatever its age: a slow pre-commit hook makes the other progress commands wait, and refuse after 20 s, instead of letting one take the lock and see its write wiped by the restore of a refused commit.

## 0.19.0 — 2026-11-16: fewer stops: circuit breaker, scope check, triage and "when to act"

Nothing to migrate: plans, `progress.json` and the settings keep their format.

- Circuit breaker for agents not answering. When two agent calls in a row come back without an answer (expired login, usage limit, network), the run stops at once with status `error` and the detail `agents not answering: ...`, instead of turning every task into phantom issues. Tasks in flight are interrupted without a close: their status and branch do not move, their step is cleared at the run end, and they are listed in `interrupted`. A task merged just before the trip comes out in `merged_unclosed` with its deviations, reviews, unverifiable criteria and issues, which its close did not record; the skill `run` lists them and has every issue settled before the new run, the ones autonomous mode had decided automatically included, since their decisions were never written. A task whose own merge call tripped the breaker comes out there too, with `merge: "unknown"`: its merge may have run, so the pilot checks for its commit `task <id>:` on the integration branch before the new run. Found, the task is handled as merged and its verifications run on the integration branch, as for `repair`; not found, the next run takes it up from its branch. A single call without an answer behaves as before.
- The post-merge check is skipped when it would prove nothing: for a task of the main checkout whose merged tree is identical to the verified branch, the integrator runs neither the setup nor the check again (`check_skipped`). Tasks in a worktree always get the check. The model of a fix is chosen with low effort.
- `worktrees.mjs space`: compares the free disk space with the size of the working folder times the parallelism; one line, `⚠` only when space is lacking, never blocking. Called by the pre-flight of `/orchestre:run` and by `/orchestre:ready`.
- `plan-lint --scope`: read-only scope check of a task branch (files outside `owned_files`, tests deleted or renamed, skipped-test markers added, digest). The verification rejects an attempt that changes a file outside `owned_files`; the evaluator must back each `pass` with one proof per criterion (`diff`, `test`, `command` or `report`), and a `pass` without valid proofs is sent back once.
- `progress.mjs triage`: sorts the open reviews and auto-decisions at the end of a run, writes nothing. `/orchestre:run` closes alone the duplicates, the automatic decisions replaced by a ruling, the "unreadable by the agents" reviews whose file no longer differs, and the kept-worktree reviews whose folder is gone. It offers the rest by task in phase mode, at the end of each phase, and at the end of the command; at the end of a phase, autonomous and deviation mode say in one line per task how many items stay open and go on, without a question.
- "Your turn" says when each item can be acted on (`now`, `at run stop`, `after phase 2`, `before phase 3`, `before the PR`, `before the next run`), sorted, with a grey `── later ───` line; the counter, the header badge, the banner and the status line count only what is for now. Two reviews of the same task that quote the same first passage show as one item; Done and Ticket close all of them. `/orchestre:status` says the same in three lines, `**Now**`, `**At run stop**` and `**Later**`.
- The tasks card gives the titles more room in a narrow pane: 29 cells for a task not started at 58 columns instead of 10, 20 for a started one, which keeps its duration and its step but loses its timeline under 80 columns.
- Skills: `run` handles the breaker, `merged_unclosed`, `check_skipped`, `space` and `triage`; `tests/commands.test.mjs` checks each of them against the code.

## 0.18.2 — 2026-11-13: the start of a task in a worktree, noted from the main checkout

On a real run, Claude Code's isolation guard refused the progress command to the workers isolated in a worktree: "too complex to verify that it stays inside the worktree". The command is a heredoc (0.18.0) that names a script outside the worktree. The worker step was therefore never written, and that step is what makes a task "in progress": the banner and `/progress` showed "0 in progress" and the task as not started for the whole of its worker, its longest step, while the workflow was running it. It was seen on a run that followed a ruling: its two added tasks started in parallel, hence in worktrees. One worker also reported the refusal as a `review`, which reached "Your turn".

- Workflow: for a task that works in a worktree, the `clerk` (haiku) runs the worker step from the main checkout (`step`, `isolated: true`, the model launched), and the worker is launched once the clerk has answered. The isolated worker no longer carries a progress command, and its report has no `progress_ok` to fill. A clerk that fails, does not answer or throws only spoils the display: the failure goes to `progress_failures` (`step: "worker"`) and the worker starts all the same. Nothing changes for a task of the main checkout, whose worker runs its step itself, nor for the fix of a task in a worktree (the fix is not isolated), nor without `progress`.
- Agents: `clerk` notes the start of a task as well as the end of a run; `isolated-worker` has no rule for a progress command any more, nor an exception to the guard for it.
- Cost: one short call on haiku per task in a worktree, before its worker.
- Tests: scenarios X1 to X3. X1: the clerk before the worker, the worker without a command, the fix with its step, nothing at the start in the main checkout nor without progress. X2: a clerk that fails in five ways, and a start that is awaited. X3: the real `progress.mjs` under a guard that refuses the progress commands of an isolated agent; `progress.json` holds the worker step while the worker runs, and the scenario fails on the workflow of 0.18.1. The harness now refuses a call without an answer, which a failure the workflow catches would have hidden. `commands` checks the rules of the two agents against the workflow. 23 mutations of the new code, all detected.
- Still to check on a real run: that the rule `Bash(node <plugin>/scripts/progress.mjs *)` covers the heredoc form in manual permission mode.

## 0.18.1 — 2026-11-04: the plan-reader's copy checked against plan-lint

The plan-reader, on haiku, ran `plan-lint --json` and retyped its output into the schema of the workflow, which runs no command itself. Nothing compared that copy with what plan-lint printed, and `--json` holds much more than the workflow reads (warnings, prerequisites and their steps, `ready`, `used_prefixes`…): the agent had to sort, and it rephrased. A real run on 0.17.0 went wrong because of it (run 6, reported on 2026-11-04). Everything a run does comes from that copy: statuses, dependencies, verification commands, prerequisites, last phase.

- `plan-lint --reader`: the JSON of the workflow and nothing else, on one line: `ok`, `errors`, the tasks of the phase with the twelve fields the workflow reads, `all`, `max_phase`, and `digest`, a fingerprint of these fields (FNV-1a on 32 bits, 8 hexadecimal digits; a field left out, empty or null reads alike). `--json` does not change: `/orchestre:ready`, `/orchestre:run` and `/orchestre:prepare` read it.
- Workflow: the plan-reader runs `--reader` and returns its JSON exactly as printed, `digest` included (required by the schema); the workflow computes the digest again on the copy. When it does not match, a second reading, which does not run `run-start` again (the run is open); when the second one does not match either, the run stops in `error` before any task, and the clerk closes it in progress. The digest covers `ok`: a copy that turns a plan in error into a valid one is caught.
- `planDigest` is written twice, to the character, in `scripts/plan-lint.mjs` and in `workflows/run-phase.js`, which can load no module; `tests/commands.test.mjs` compares them.
- Tests: `plan-lint` (`--reader`: its fields, one line, the digest, a status that changes it, a plan in error printed with its digest); scenarios R1 to R5 (a wrong copy then a faithful one; two wrong copies with progress: `error`, a single `run-start`, no worker; a copy that makes a plan in error valid; the digest field by field; the real `plan-lint.mjs` read through `play()`, the same digest on both sides); commands (the same `planDigest`, the skills keep `--json`). The fake answers of the plan-reader get the right digest unless a scenario says otherwise. Five mutations of the check, all caught.

## 0.18.0 — 2026-11-04: public release, safeguards that hold

The first public version. An adversarial review before the release found promises of the README that the code did not keep, and a repository presented as private under another name. Each one is now held by the code, or said as it is.

- License: MIT (`LICENSE`, `"license"` in `plugin.json`).
- The repository is public, under `Archibald0/circle-claude-plugin`: install commands, first try (clone over HTTPS), `repository` of `plugin.json` (which `/orchestre:install --team` writes into `.claude/settings.json`), tag pinning. The section "Access to the repository" is gone.
- Settings (`settings.local.template.json`, `settings.mjs`):
  - `Bash(git -C * diff *)` and `Bash(git -C * log *)` are no longer written: a `*` before the subcommand also matches `-c`, so `git -C . -c core.fsmonitor=<program> diff` ran a program without asking. The evaluator reads `git diff <integration>...<branch>` from the main checkout.
  - `Read(./.env)` and `Read(./.env.*)` become `Read(.env)` and `Read(.env.*)`, at any depth; the exceptions of the templates follow them.
  - New denials: `git -c * push *`, `git --git-dir* push *`, `git --work-tree* push *`, `gh pr merge *`.
  - `settings.mjs` lists the four rules of 0.17 it no longer writes (`REMOVED`): `check` reports them in the local file and `apply` replaces them, in the agreement `/prepare`, `/ready` and `/run` already ask. In the project or user settings, they are the user's own and left alone.
- Agents: `worker` and `isolated-worker` carry `disallowedTools: "mcp__*"`; they no longer inherit the MCP servers of the session. The other agents already list their tools.
- Workflow:
  - The integrator removes the worktree of a parallel task without `--force`. When git refuses (uncommitted work), the worktree stays, `worktree_kept` says why, and a review before the PR names it.
  - The verifier first runs `git status --porcelain --untracked-files=all` in the task's folder: a file of the task left uncommitted is a failure, another one is logged.
  - Progress commands (issue #1): the Bash tool of Claude Code decodes the `\uXXXX` sequences of a command before the shell reads it. The `'`, ``` and `$` that kept a JSON object inside `--json '…'` became a quote, a command substitution and a dollar again: on a text in French with apostrophes, backticks or `$`, writes of progress failed (`fix`, `ruling`, `run-end`), rulings were half applied and runs stayed in progress. The agents now get the JSON on standard input, in a heredoc whose delimiter is quoted (`<<'ORCHESTRE_JSON'`), shown in a block between `~~~` lines that no backtick of the text can close; a backslash followed by `u` in a text is written so that it survives the decoding. `/orchestre:run` (`pilot`) and `/orchestre:done` (`ack`, `ticket`) give the same form; `progress.mjs --json` still works. Scenario V11b plays a run with the texts of the issue through a shell that decodes `\u` like the Bash tool, and checks that the form of 0.17 breaks there.
- Plans: the branches `task/<id>` belong to the repository, and two plans numbered their tasks from T01. `plan-lint`, with `--integration`, refuses a plan that has never run while a branch `task/<id>` of one of its ids exists, and names the plan that holds that id (folders next to it, plans on the local branches `plan/*`). `plan-lint --used-prefixes` lists the prefixes in use; `/orchestre:prepare` gives a new plan a free one (`T`, otherwise letters of its name), `/orchestre:ready` offers one when `plan-lint` refuses.
- Docs: the safeguards of the README and of `docs/reference.md` say what holds them (rules, tools, instructions) and where a permission rule stops; the Bash sandbox is named for a guarantee at the level of the system. `docs/upgrading.md`: from 0.17 to 0.18.
- Tests: `settings.mjs` (an install of 0.17, the install of 0.11 with its four extra removals), the template (no option nor wildcard between `git` and its subcommand, no `.env` denial anchored at `./`, the new denials), the agents (no MCP tool), the workflow (scenario W11: worktree kept, uncommitted work; no `remove --force` in the source), `plan-lint` (ids across plans, `--used-prefixes`).

## 0.17.0 — 2026-11-03: when and where in the detail card of "Your turn"

The detail card of a line of "Your turn" said what an item was, not when nor where to act on it. A prerequisite read "H1 (manual) open, blocks T09", with nothing about what there was to do, although the Prerequisite column of PREREQUISITES.md reached `progress.json`: `normalize()` dropped it. And the prompt of a review repeated its whole text under it. Asked by Fabien on 2026-11-03 (more description for the H prerequisites, a "when" that says the moment to launch the step, a "where" that says whether it is in this session or not); the layout was chosen among three on a page of mock-ups (B, when and where on top, aired), with the wording of each line.

- `/progress` pane, detail card:
  - on top, in blue, `when` then `where`, a blank line between them and before a rule;
  - under the rule, what the item is, in bold on two lines at most (a long review stays in normal weight), then, dim and indented, its blocker, the tasks a prerequisite holds back (`blocks T09`), its numbered steps, its evidence (`check`) and the command the first button prepares (`› /orchestre:ready plans/<name>`); no longer the prompt of a review, which repeated its text;
  - the title ends with what the item is: "manual action", "decision to take", "environment to set up", "waits for you", "blocked task", "issue to settle", "plan-lint error", "review", "auto-decision" (the group before: "to settle", "to review before the PR");
  - under the buttons, one line: "First button: fills the prompt, sends nothing. Others: apply at once.", or "The button fills the prompt; nothing is sent." (two lines before).
- `when` and `where`, drawn by the view model from the state of the plan, never written by an agent:
  - when: "Now" for what stops the run (issue, task that waits for a human, blocked or failed, plan-lint in error); for a prerequisite, "Before phase N" when the first task it holds back is in a later phase, otherwise "Now" during a run and "Before the next run" between two, "Before the first run" before any; "After phase N" for a review, the phase of its task; "Before phase N+1" for an auto-decision, to reverse it before the next phase builds on it; "Before the PR" for a review of the source plan, an auto-decision of the last phase, or when every task is merged;
  - where: "This session" (the pilot, where `/progress` is open), with what it waits for ("once the run stops", "between two runs"); "Outside Claude (a secret stays out of the chat), then this session to mark it done" for a manual action; "Your terminal, then this session: /orchestre:ready checks it" for an environment; "This session once no run is going (the agents work in the main checkout), or the PR on GitHub" for a review.
- PREREQUISITES.md: a section `## <ID> · how` under the table, the numbered steps of a manual action or an environment, in the plan's language (format.md). `/orchestre:prepare` writes one for each open manual action or environment, asking the user what it cannot know (who gives an access, which console); `/orchestre:ready` offers it when it is missing.
- `plan-lint`: reads these sections (`how` in `--json`, an indented line goes on with its step, any other line ends the list); error for a section of an id that is not in the table or written twice; warning for a section without steps, and for an open manual action or environment that holds back a task without one (with `--phase`, only those of the phase).
- `progress.mjs`: the prerequisites of `progress.json` carry `evidence` and `how`, optional fields of `orchestre-progress/3`.
- Tests: `plan-lint` (the sections, the errors and warnings), `progress.mjs` (`evidence` and `how` in `progress.json`), the view model (when and where for each kind of item and each state of the run, the order and the width of the lines at 80 and 44 columns, the bold, the note, the command; the existing cases moved to the new card), the pane under the engine (when, where and the rule). 12 mutations of the new code (view model and plan-lint), 12 detected; `tsc --checkJs --strict` without error on the view model. `npm run validate` (`claude plugin test`) left to run on the Mac. `/progress demo` has no prerequisite yet: one there would show "Your turn" from the first frame and change its whole story.

## 0.16.1 — 2026-11-02: close the plan

Once a plan was finished, orchestre stayed on screen: the end banner until "✕ Hide", for one session only, the pane until Esc, and the next session followed the same plan again, as the last `progress.json` written. Asked by Fabien on 2026-11-02 ("orchestre stays open even when everything is finished"); the plan closes through a button, never on its own, and the pane closes at the next prompt (his choices).

- `[ Close the plan ]`, in the run card next to `[ PR draft in the prompt ]`, once every task is merged or cancelled and no run is in progress; over two lines when the card lacks room. It runs `progress.mjs close-plan`:
  - the banner and the status line go at once;
  - the pane shows "✓ Plan closed" instead of "Your turn": what closing changed, the items left open (they stay open, in the PR draft), `[ PR draft in the prompt ]` and `[ Reopen ]`; it closes at the next prompt;
  - from then on, the mod no longer follows the plan, in this session or the next ones: it takes the `progress.json` written last among the plans not closed (a closed one is read once per change to know it). `/progress` says "no plan in progress in this repository; plans/<name> is closed. /progress plans/<name> shows it."; `/progress plans/<name>` shows it, with `[ Reopen ]`.
- `progress.mjs`: `close-plan {}` sets the optional `closed` date of `progress.json` (schema `orchestre-progress/3`); refused while a run is in progress, or while a task is neither merged nor cancelled. `reopen-plan {}` removes it; `run-start` removes it too ("plan open again: a run starts"), so a run that starts on the plan shows it again and opens the pane as for any run. `status` and `/orchestre:status` say "plan finished, closed".
- `/orchestre:run`: at the end of a finished plan, says what `[ Close the plan ]` does.
- Tests: `progress.mjs` (close-plan refused during a run and with a task not merged, reopen-plan, run-start, status), the view model (no banner nor status line, the card of the closed plan, the button over two lines) and the mod under the engine (the button, the pane closed at the next prompt, `/progress` and `/progress plans/<name>`, Reopen, a plan closed in an earlier session).

## 0.16.0 — 2026-11-02: close "Your turn" with buttons, without a prompt

At the end of a plan, the reviews before the PR and the auto-decisions stayed in "Your turn", even those on tasks merged long before and already reviewed in GitHub. Closing one took a key, a prompt sent and a turn of Claude, one item at a time, and items beyond the 9th had no key. Reported by Fabien on 2026-11-02 ("I would like to close a task quickly, without going through a prompt"; "no need for keys to act, clearly identifiable buttons are good"); a playable prototype compared 0.15.1 and 0.16.0 before the code.

- `/progress` pane, detail card of a line of "Your turn": its actions are buttons, drawn in brackets, without a key.
  - The first one prepares the item's request in the prompt, as before: `[ Review with Claude ]`, `[ Go over with Claude ]`, `[ Resume the run ]`, `[ Ask the pilot ]`… It replaces "1 again → …", which was unclear.
  - On a review or an auto-decision, three buttons act at once, without a prompt nor a turn of Claude: `[ ✓ Done ]`, `[ → Ticket ]` (to open after the PR) and `[ ✎ Edit text ]` (a field, `[ Save ]`, `[ Cancel ]`; Enter saves). A line under the buttons says which ones prepare the prompt and which ones act.
  - The mod runs `scripts/progress.mjs` for them (`$.process.run`, its object on standard input, from the root of the repository), the only writer of `progress.json`, with its lock; then reads `progress.json` again and says what was done in a notification. The node of the PATH, otherwise `/opt/homebrew/bin/node` or `/usr/local/bin/node`; none found: a notification says so, and Done and Ticket put in the prompt the `/orchestre:done` that does the same.
- Under "Your turn": the last of these actions and `[ Undo ]` (`reopen`, or `relabel` back to the previous text); "Your turn" stays, in green ("✓ Nothing left to review"), while there is something to undo. Beyond 9 items, pages of 9: `[ Next 3 › ]`, `[ ‹ First 9 ]`, the keys 1 to 9 on each page.
- Keys: 1 to 9 only show a line in the detail card, a second press closes it (it acted). `d`, `c` and `p` are gone: the run card has `[ Resume command in the prompt ]`, followed by the command, and `[ PR draft in the prompt ]`. The lines of "Your turn" no longer end with "→ <action>"; an edited one ends with "✎ edited".
- `progress.mjs`:
  - `ack` takes a list, `{ "items": [ … ] }`, in one write, all or nothing;
  - `ticket` (same object): the item gets a `ticket` date and leaves "Your turn";
  - `reopen`: the item done or moved to tickets is open again;
  - `relabel { kind, task, text, label }`: the text shown; `text` stays the key that ties it to HANDOFF.md and to the closes, so neither the next run nor a close brings the original back; `label` null, empty or equal to the original removes it.
  - Schema `orchestre-progress/3`: `ticket` and `label`, optional, on the reviews and the auto-decisions. `status` (and `/orchestre:status`) no longer counts the reviews moved to tickets among the reviews, and adds them to the tickets.
- `/orchestre:done`: with the plan folder alone, lists what is still open, numbered (the reviews of merged tasks first), and closes it on a one-line answer, `1-6 done, 8 ticket, all decisions done` (`keep` leaves an item open); a review is named by its number or a range, `all` covers the auto-decisions only. `/orchestre:done <plan> ticket review|decision <task|-> <text>` moves one item to tickets. `/orchestre:run`, at the end of a finished plan with items still open, says how to close them.
- PR draft: the reviews and the auto-decisions as task lists, `- [ ]` open, `- [x]` done, with the text edited if it was; the items moved to tickets under "Tickets to open after the PR", before the count of the "ticket" entries of HANDOFF.md.
- Notifications: a review open again by Undo is not announced as a new review.
- `/progress demo`: its legend names the buttons instead of the keys c and p, and a button pressed during the demo says "this button would…".
- Docs: README (buttons of the pane, `/orchestre:done`), `docs/reference.md` (the buttons of "Your turn", a section `/orchestre:done`, the counts of tests), `docs/upgrading.md` (from 0.15 to 0.16).
- Not in this version: the end banner still comes back in each new session until "✕ Hide" (to keep it hidden across sessions, and a plan closed for good, are the next step). The field of `[ ✎ Edit text ]` takes the keyboard when the pane has it; whether it gets the focus at once in the terminal and the desktop app is to check on a real plan.
- Tests: `progress.mjs` (a list in one write, all or nothing; ticket, reopen, relabel; nothing brought back by HANDOFF.md nor a close), `status.mjs` (reviews and tickets counted), the view model (buttons, pages, field, last action, PR draft, no notification on Undo) and the mod under the engine (`$.process.run` stubbed: the commands run, Undo, the field, node of Homebrew, no node).

## 0.15.1 — 2026-10-19: reviews and auto-decisions that leave "Your turn"

In the `/progress` pane, the reviews before the PR and the auto-decisions stayed in "Your turn" for the whole plan, even once dealt with: `progress.json` only added them, and nothing could mark them done. Reported by Fabien on 2026-10-16 ("items stay even when they have been dealt with").

- `progress.mjs ack { kind: "review" | "decision", task, text }`: marks a review (by its text) or an auto-decision (by its title) done. The text is matched exactly, otherwise on a unique start; `task` null (or `-`) for the source plan. The item stays in `progress.json` with its `done` date (new optional field of the schema), so that neither HANDOFF.md (read again at each run start) nor a close brings it back. A second call changes nothing; an item not found, or a start shared by several, is refused (code 1, nothing written). Logged as a pilot action.
- New command `/orchestre:done <plan-dir> review|decision <task|-> <text>`, which runs `ack` and copies its line.
- In the detail card of a review or an auto-decision, a second action: "d → mark done", which prepares `/orchestre:done …` in the prompt; nothing is sent. An item to settle has none: it leaves the list with the run, as before.
- The pane, `/orchestre:status` and `progress.mjs status` no longer count the items done. The two status commands count the open reviews of `progress.json` when it exists (HANDOFF.md otherwise): a review noted only by a close is now counted, as in the pane.
- The notification of a new review compares the reviews by task and text, no longer by the length of the list, which a review done shortens.
- Not in this version: an issue settled in the pilot session outside a run still waits for the next run, and a prerequisite marked done waits for the next write of `progress.mjs`.
## 0.15.0 — 2026-10-19: fewer tasks, each for a reason

A plan no longer grows one task per finding. Asked by Fabien on 2026-10-19 after the plan `qa14707` (orchestre 0.14): 13 tasks prepared, 29 merged. The 16 added during the run came one per finding, from the replanner (7) and from the pilot after the rulings of a live evaluation (9); 9 of them owned `geocode_tool.py` and ran one after the other, each with a full cycle of worker, verification, evaluation, merge and progress.

- `format.md`, splitting rules:
  - a task of its own only for a reason: parallel work, a contract other tasks start from, a risk worth its own evaluation, or a size over half a context together with its neighbor. Documentation, configuration and tests of a change, the removal of what it replaces, a follow-up finding on the same files go into the task that causes them. Neither a different model nor a list of root causes is a reason;
  - a phase is an increment checked end to end, no longer a layer of the code, unless a later phase depends on that layer as a contract;
  - a task is worth a pull request a developer would review on its own, and takes the model of its most demanding part.
- `/orchestre:prepare`: a new plan merges two chained tasks of one phase that own the same files unless a reason keeps them apart; a conversion merges a source task with its neighbor on the same rule. New step 2e: an evaluation the agents do not run (production model, real data) gets a reserved task "fixes after the evaluation", which its findings amend. The skeptical review asks each task for its reason, and the summary gives the number of tasks and, per task, why it stands alone.
- Replanner (agent and workflow instructions): before adding a task, amend a task not yet started that owns the files concerned, then one added task for all the findings of an answer on the same files; a separate task only for a reason of the splitting rule. At equal safety, fewer tasks counts as less costly.
- `/orchestre:run`: the tasks the pilot writes between two runs (after a ruling or a live evaluation) follow the same order. When two of them would share files, the pilot asks "Group these <N> findings?" ("One task per module", recommended, or "One task per finding", each with its number of tasks), runs plan-lint, then commits the task files alone: `plan(<n>): add <ids>`.
- No format changes: plans of 0.12 to 0.14 run as they are.

## 0.14.0 — 2026-10-16: the detail card of "Your turn"

In the `/progress` pane, the lines of "Your turn" stay cut to one line each, and their whole text can now be read before acting. Asked by Fabien on 2026-10-16 from a capture where most of the 10 lines were cut ("Q24 · The report of re-scored hotels_within_km is not produced; a human should re-score t…"); option A ("a detail card above") chosen out of five compared, then validated on a playable prototype.

- 1 to 9, or a click on a line, show its item in a new detail card, right above "Your turn", with a round border in the `claude` color:
  - its top line: "▸ Detail · 1 · Q09 · to settle" (or "to review before the PR", "auto-decision"), and the button "✕ Close" on x;
  - the whole text, wrapped to the width of the card (`wrap()`, exported for the tests), then the blocker and the text the action prepares in the prompt, each under its label;
  - the button of the action ("1 again → resume the run"), without a key of its own; nothing is sent.
- A second press on the same line acts, as a single press did before, and closes the card. Another key shows its item instead. x or "✕ Close" closes it without acting. Esc still closes the pane.
- The selected line gets ▸ in the `claude` color and its text in bold; it stays cut.
- The card follows the item, not its place in the list: each item has a key (its group and its text, `yourTurnItems()`), so a line added above it during a run does not change what the card shows. When the item is gone (settled, merged), the card closes at the next drawing.
- `/progress text` does not change.

## 0.13.1 — 2026-10-16: the tasks card on one grid, the pane within its width, without the bar of keys

In the `/progress` pane, the "tasks" card puts each thing in the same column on every line. Asked by Fabien on 2026-10-14 after a real run (13 tasks, 5 phases) where the counts of the phases, the titles and what the tasks do did not line up; layout A ("compact phase headers") chosen out of two compared on the same data. On 2026-10-15, a second capture at 80 columns showed the run card cut ("…verif", "merge 2:…") and the titles cut at 12 cells: no line of the pane is wider than its card any more, and the titles get the room the step column does not use.

- Phase lines: the count first, then the squares, then the duration, each in a column of its own, the same for every phase ("◉ Phase 2  0/4  ■■■■  2 min"), then the retries. The squares of a phase with fewer tasks no longer push its count and its duration.
- Task lines, on one grid (`taskGrid()`, exported for the tests):
  - two spaces between columns: the "…" of a cut title no longer runs into the dots of the timeline;
  - the title takes the room left, up to 40 cells instead of 22, without the code marks of markdown (`` `GeoIntent` `` reads GeoIntent), cut right after the last word kept;
  - the room left goes first to what the task does, up to its longest text on the card (16 cells at least, 24 at most: "fix attempt 2 (worktree)"), then to the title (24), to the timeline (26), to the title again (40), then to what the task does. At 80 columns, with "fix attempt 2" or "waits for Q18" at most, the titles get 24 cells (12 in 0.13.0). The columns move when that text gets longer during a run;
  - the tasks to do keep an empty duration column: what they do starts in the same column as on the detailed lines. Without a known model, it started 9 cells earlier;
  - the id column takes the width of the longest id (3 cells at least), and the name of a phase the room of the glyph and the id of a task.
- The legend of the steps starts right under the timeline; when the width lacks room, its items get closer, then it moves left, and it never goes past the width.
- "N more to do": its glyph under those of the tasks.
- Run card, within the card (its border and padding take 4 columns): a line wider than its card made the terminal shorten each of its pieces ("work 9:22 …verif 3:57 · … merge 2:… · prog 0:"):
  - the steps: " · " between them, or two spaces, or else over two lines (`stepLines()`);
  - the time: the parallelism goes first when the card lacks room;
  - what comes next: "in the prompt" goes, then the resume command is cut; the prompt keeps it whole.
- The model column now shows from 73 columns (75 before), on the demo plan; below, the lines are the same as without a model.
- Pane: the line of keys under the header (`y`, `r`, `t`, `l`, then "1-9: act · Esc: close") is gone, decided by Fabien on 2026-10-16; a blank line keeps its room. ↑ ↓, Page Up and Page Down scroll the pane, and the banner still opens it at a card. `l` stays, as the counter of the log card ("l: all (24)", "l: less"): a button, shown when there is something to show or to hide. No control has the focus at the opening any more (the first key of the bar had it). README, `docs/reference.md` and `docs/upgrading.md` follow.
- Tests (`plugins/orchestre/tests/progress.test.tsx`, under the engine): no key of the bar nor its help, the blank line; the log button absent on an empty log, then "all (7)", "less" and back on a log of 7 entries, with the oldest entry shown only in the whole log; that test keeps `$.state` itself, which does not redraw, so the pane is mounted again after each press. Run by `npm run validate` on the Mac.
- Tests (`tests/mod-progress.test.mjs`, 26 cases): a new case, "pane within its width": no line of a card wider than the card, on every frame of the demo from 60 to 160 columns; `stepLines()` at 80, 68 and 50 cells; the step column at the width of its longest text, tasks to do included; the resume of a long plan at 60 columns. A new case, "task lines on one grid": 4 frames of the demo, 3 plans (with models, without, with 11 tasks in a phase), 5 widths from 60 to 160; on every task line, the title, the timeline, the duration, the model and what the task does start at the columns of `taskGrid()`; the phase lines are of the same width with their counts aligned; the legend under the timeline from 100 columns and never wider than the width; `titleCell()`. Moved to the new layout: the phase lines, "more to do", the threshold of the model column, the timeline at 100 columns (21 cells, 11 before). 17 mutations of the new code, 17 detected; `tsc --checkJs --strict` without error. `npm run validate` (`claude plugin test`) left to run on the Mac.
- Left: the screenshot of the README (`brand/screenshots/progress-panel.png`) shows the 0.13.0 layout, to take again on a real run.

## 0.13.0 — 2026-10-13: the install from /orchestre:prepare, through one script

`/orchestre:prepare` installs orchestre in the repository when its settings are missing, and one script checks and writes the settings for the four commands that need them. The progress pane opens by itself at the first run of the session. Decided by Fabien on 2026-10-13.

- `scripts/settings.mjs check|apply [--team] [--json] [--add '<json>']` (new):
  - it compares the settings Claude Code merges (`.claude/settings.local.json`, `.claude/settings.json`, user settings) with the model of `/orchestre:install`, rule by rule: `ok`, `missing`, `wrong` (a value such as `worktree.baseRef: "fresh"`), `misplaced` (an exception `Read(!.env.example)` before the rule it corrects). Settings present but incomplete are not complete: it tests the rules, not the file;
  - the model has one source: `skills/install/settings.local.template.json`, read as is, plus the rules of the plugin's three scripts at the root as the command typed it (`${CLAUDE_PLUGIN_ROOT}`, symbolic links kept), between double quotes when the root holds a space, as the workflow runs them;
  - it lists the rules of an older install, to remove from the local file: another installed version of the plugin, orchestre 0.11 and earlier (`Workflow(orchestre:executer-phase)`, `suivi.mjs`), the manual install of v0.5. A rule of a development copy of the plugin is kept;
  - `apply` writes the local file only (and `.claude/settings.json` with `--team`: the marketplace and the plugin, no permission rule), keeps every other key and rule, writes nothing when there is nothing to change, refuses a settings file that is not valid JSON, and excludes from git, through `.git/info/exclude`, a local file that git neither ignores nor tracks (Claude Code excludes it only when it creates it itself);
  - the same version of the plugin reached by another path (a symbolic link) is not taken for an older one;
  - `--add` carries the rules of the project chosen with the user (deployment tool, project commands, `env.PATH`), checked and written with the model;
  - text: "settings complete", "settings missing" (no rule of orchestre yet) or "settings incomplete" (an older install, or the plugin updated since), then one line per change; JSON on one line, like plan-lint; exit codes 0 complete or written, 1 incomplete, 2 invalid call or file, 3 write refused (the Bash sandbox refuses writes to the settings files: the command to run with `!`); warnings for a rule denied elsewhere, a rule of an older install in the user or project settings, `autoContinueAtUsageLimit` off in the user settings, a `settings.local.json` that git shows or tracks, an exclusion that could not be written. Managed settings are not read. "settings missing" is decided from the local file alone: rules of orchestre in the user settings do not make a repository installed;
- `/orchestre:prepare`: at its prerequisites, after the git check and before the name of the plan, `settings.mjs check`. "missing": the sections 1 to 5 of `/orchestre:install`, read from the plugin, each agreement with the question tool; "incomplete": its lines, then `apply` after one agreement. Declined: the preparation goes on, and the summary says that `/orchestre:ready` and `/orchestre:run` will stop until `/orchestre:install`.
- `/orchestre:ready` (point 1.2) and `/orchestre:run` (pre-flight point 3): `settings.mjs check`, before the migration of a plan of 0.11. "missing" stops and sends to `/orchestre:install`; "incomplete" is written on the spot after agreement, otherwise it stops and sends to `/orchestre:install`. The deployment tool stays checked by the command.
- `/orchestre:install [--team]`: the same script, sole source of the settings. The merge of the template, the rules of the scripts and the removal of older rules move to it; the deployment tool, the project commands and `PATH` go through `--add`; the `.gitignore` point gives way to `.git/info/exclude`.
- Template: `autoContinueAtUsageLimit` removed. The settings reference of Claude Code gives it the scope "User or managed" (code.claude.com/docs/en/settings-reference), and it is on by default in an interactive session signed in with a claude.ai subscription (code.claude.com/docs/en/interactive-mode). The line written by 0.12 and earlier stays in place.
- Mod: the `/progress` pane opens by itself once per session, when a run started since the session began is read in progress; without focus, so the prompt keeps the keyboard. Not for a run started before the session, nor for the demo, nor again after `/clear` or a reload of the module. Claude Code keeps a pane opened by a mod on its own waiting in a terminal narrower than 144 columns, 110 once the user has opened it, until the terminal is widened (code.claude.com/docs/en/plugins/mods/interface): a notification then says once that `/progress` opens it.
- Documentation found on the way:
  - code.claude.com/docs/en/settings, "When edits take effect": Claude Code watches its settings files and reloads them during the session, permission rules included; it says nothing of `worktree.baseRef`. `/orchestre:run` offers a new session when it writes that key;
  - code.claude.com/docs/en/permissions: `Read(./.env)` matches the `.env` of the current folder only. The denials of the template cover `.env` and `.env.*` at the root of the repository, not in a subfolder, contrary to what the README said ("at every depth", since 0.6.2). The text is corrected; the template is unchanged, to settle.
- Tests:
  - `tests/settings.test.mjs` (new, 21 tests, in `test:scripts`): settings absent, complete, partial, the real install of 0.11.0 taken from `dd14f89`, rules of other versions and of other tools, the same version through a symbolic link, not valid JSON, `--team` (a pinned ref, the plugin turned off, no repository in `plugin.json`), scopes and precedence, a repository never installed with rules of orchestre in the user settings, `--add`, linked worktree, tracked file or shown by git, `.git/info/exclude` that cannot be written, plugin root with a space, output over 64 KB through a pipe;
  - `tests/commands.test.mjs`: one script for the four commands, its three headers quoted by the skills, `/ready` and `/run` send to `/orchestre:install`, the check before the migration, the install after the git check in `/prepare`, the allowed-tools of `/install` in `/prepare`;
  - the mod: 24 cases of the view model, 25 tests under the engine (4 new);
  - review by a separate agent: 1 blocking point (a placeholder left in this entry), 1 major (the ".env at every depth" of the README, false since 0.6.2: text corrected, template left to settle) and 28 minor; fixed: "settings missing" decided from the local file, an exclusion that fails no longer turns a write into exit code 2, the same version through a link kept, the marketplace compared on its source and repository, the advice of exit code 3, a warning for a local file shown by git (and its exclusion by `apply`), the consequence of a tracked file, `${CLAUDE_PLUGIN_ROOT}` in the install read by `/prepare`, the exit codes 2 and 3 in the skills, the questions of the install inside `/prepare`, `.worktreeinclude` left to commit, the pane after `/clear` then a reload, the 144 columns, the README, and a plugin root with a space, whose rules are now written between double quotes, as the workflow runs the scripts; left: a `worktree` that is not an object is replaced without its old value on the line, the tests need the history of `dd14f89` (a shallow clone fails, as for `migrate.test.mjs`);
  - 84 mutations of the new code (settings.mjs, the four skills, the template, the mod), 80 detected; the 4 left are equivalent: a guard against rewriting an unchanged file, never reached with a change to write; the check of the current root, covered by the check of the version; the optional opening quote in the pattern of an older rule, since the version is read at the end of the path; the variable of the module that the mod keeps next to `$.state`, which `/clear` now restores;

### Upgrading from 0.12.0

1. Between two runs: `/plugin marketplace update circle`, then `/reload-plugins`.
2. In each repository, the next `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run` offers to replace the rules of 0.12 (the path of the scripts contains the version), in one agreement; `/orchestre:install` does it too.

### Not verified in real use yet

- The install launched by `/orchestre:prepare`, on opus, with the question tool: sections 1 to 5 of `/orchestre:install` followed from the file.
- Settings written during a session: are the permission rules taken by the workflow launched next in the same session? Is `worktree.baseRef` reloaded?
- The rendering of the pre-flight in Claude Code: the lines of `settings.mjs`, the question, the stop on "settings missing".
- `autoContinueAtUsageLimit` written in `.claude/settings.local.json` by 0.12: really without effect (`/status`, Setting sources)?
- The Bash sandbox: refusal of the write, exit code 3, the command with `!` (the documentation says `!` runs outside the sandbox, unless its strict mode is on).
- The pane opened by itself in the terminal and in the desktop app, without the focus; the notification in a narrow terminal.
- Still open from 0.12: the five commands in Claude Code, the migration of a real plan of 0.11, the `language` line, the mod in English.

## 0.12.0 — 2026-10-12: everything in English

The whole plugin moves to English, apart from its name, orchestre: commands, workflow, agents, plan and progress formats, mod, documentation. A plan of 0.11 is migrated once, with the user's agreement; a plan's free text is written in its `language`. Glossary validated by Fabien on 2026-10-11 (`0.12.0/GLOSSAIRE.md` in the working folder), contract of the progress in `0.12.0/CONTRACT.md` and `progress.v3.schema.json`, in the same folder, outside the repository. Earlier entries of this changelog stay in French, as written.

- Commands:

  | 0.11 | 0.12 |
  | :- | :- |
  | `/orchestre:installer [--equipe]` | `/orchestre:install [--team]` |
  | `/orchestre:preparer` | `/orchestre:prepare` |
  | `/orchestre:pret [--sans-repetition]` | `/orchestre:ready [--no-dry-run]` |
  | `/orchestre:lancer [--reprendre]` | `/orchestre:run [--resume]` |
  | `/orchestre:etat` | `/orchestre:status` |
  | `/suivi` (`texte`, `son`, `demo`, `auto`) | `/progress` (`text`, `sound`, `demo`, `auto`) |

- Plan format (`skills/prepare/format.md`):
  - files: `tasks/` (was `taches/`), `PROGRESS.md` (`SUIVI.md`), `PREREQUISITES.md` (`PREREQUIS.md`); HANDOFF.md and DISCOVERY.md keep their names;
  - frontmatter keys: `title`, `model`, `model_reason`, `depends_on`, `parallel_batch`, `owned_files`, `resources`, `prerequisites`, `context_budget`, `token_estimate` (written `1.0M`), `max_turns`, `definition_of_done`;
  - statuses: `todo` · `added` · `merged` · `blocked` · `failed` · `needs-human` · `cancelled`; HANDOFF types `deviation`, `blind-spot`, `decision`, `debt`, `needs-human`, `ticket`, `review` (and `rejection`, `amendment`, `blocker` during a run), rated `minor` or `major`; section titles, table headers and legends in English;
  - `orchestre.config.json`: `max_parallelism`, `default_mode` (`auto`, `deviation`, `phase`; 0.11's `devia` is refused), `integration_branch`, `base_branch`, `evaluator` (`always`), `max_fixes`, `escalation`, `max_auto_decisions`, `pilot_context_cap`, `setup`, `shared_setup`, `fable`, and the new `language`.
- `language`: the language of the plan's free text (task titles, criteria, `model_reason`, HANDOFF descriptions, Prerequisite and Evidence cells, DISCOVERY), `"en"` when absent. `/orchestre:prepare` asks for it for each plan (the language of the conversation, recommended, or English; in an English conversation, the source plan's language for a conversion, French otherwise), `/orchestre:ready` shows it, `/orchestre:run` passes it to the workflow, which writes it in the prompts of the agents that write free text. The pilot talks to the user in it. Keys, values, section titles, branches and commit messages stay in English.
- Scripts:
  - plan-lint: the format above; it refuses a plan of 0.11 (`taches/`) or a French key, naming `migrate.mjs` and the English key, as well as `SUIVI.md`, `PREREQUIS.md` or `suivi.json` left next to `tasks/`, and a `default_mode` outside `auto`, `deviation`, `phase`; it warns about an `evaluator` other than `always`. Its JSON is in English (`errors`, `warnings`, `tasks`, `all`, `max_phase`, `prerequisites`, `ready`, `fable`, `language`);
  - `progress.mjs` (was `suivi.mjs`): contract `orchestre-progress/3`, file `plans/<name>/progress.json` (was `suivi.json`), commands `run-start`, `step`, `close`, `ruling`, `run-end`, `pilot`, `view`, `status`, `validate`. It reads a file of `orchestre-suivi/2` or `/1` and converts it at its first write;
  - `status.mjs` (was `etat.mjs`), and `worktrees.mjs clean [--dry-run] [--run-stopped]` (was `nettoyer [--essai] [--run-arrete]`);
  - git history is read in both languages: merge commits "task <id>: " and "tâche <id> : ", branches `task/*` and `tache/*`.
- `migrate.mjs` (new) converts a plan of 0.11 once, from the main checkout:
  - preview by default; `--write` migrates and commits the plan folder alone (`orchestre: migrate plan <name> to the 0.12 format`);
  - it refuses a plan folder with uncommitted changes, a run still "en-cours" (unless `--run-stopped`), and a linked worktree; on a failure, it restores the plan folder and says nothing is migrated; it is idempotent;
  - keys, values, file names and section titles move to English, the free text stays as written, the plan gets `"language": "fr"`; CRLF files stay CRLF; git history is not rewritten.
- Migration at the pre-flight of `/orchestre:ready` and `/orchestre:run`: a plan with `taches/`, or French files left next to `tasks/` by another clone, is shown in a preview and migrated after agreement. The tasks started in 0.11 on `tache/<id>` and not merged are reported, never taken back.
- Workflow `orchestre:run-phase` (was `orchestre:executer-phase`):
  - args in English (`parallelism`, `max_fixes`, `escalation`, `max_auto_decisions`, `rulings`, `rerun`, `agent_prefix`, `progress`, `setup`, `shared_setup`, and the new `language`); return value and statuses in English (`finished`, `partial`, `awaiting-ruling`, `rerun`, `error`; `stop_issue`, `open_issues`, `progress_failures`);
  - `lint` is required: the fallback `.claude/orchestre/plan-lint.mjs` of the manual install (v0.5) is gone;
  - branches `task/<id>` and `task/<id>-r<n>`, merge commits "task <id>: <title>", the title made safe for the shell; a plan path with a space is quoted;
  - the keywords of sensitive deviations are in English and in French, as strong in both; the progress command is recognized among the forbidden commands by its exact path; the scribe adds HANDOFF entries word for word.
- Agents renamed: `plan-reader`, `worker`, `isolated-worker`, `verifier`, `evaluator`, `integrator`, `replanner`, `scribe`, `clerk` (were `lecteur-plan`, `worker`, `worker-isole`, `verificateur`, `evaluateur`, `integrateur`, `replanificateur`, `scribe`, `greffier`).
- Settings: the rules of 0.11 (`Workflow(orchestre:executer-phase)`, `suivi.mjs`) are replaced by `/orchestre:install` or at the pre-flight of `/orchestre:run`, like those of an older version. The template allows `Workflow(orchestre:run-phase)` and `Bash(git for-each-ref *)` (taking a branch back).
- Commit messages in English: `plan(<name>): initial plan`, `ready(<name>): <verdict>`, `progress(<id>): <status> by hand`, `progress: PROGRESS.md regenerated by progress.mjs`, `chore: exclude plans/ and .claude/ from the formatter and linter`; dates written with `date +%F`.
- Mod:
  - `/progress` (`text`, `demo`, `sound`, `auto`, `plans/<name>`); pane keys y (your turn), r (run), t (tasks), l (log), 1 to 9, c (resume of a stopped run), p (PR draft) — in 0.11, r went to "À toi", b to the run, j to the log and l resumed the run; buttons "⤢ Details" and "✕ Hide";
  - it reads `progress.json` in `orchestre-progress/3` only. A plan of 0.11 (`suivi.json`) is not read: a notification says once how to migrate it, `/progress plans/<name>` too, and says which plan is shown instead. A `progress.json` still in a format of 0.11 is converted at the next write of `progress.mjs`;
  - the sound setting is kept under `sound`, taken once from `son`;
  - "waits for a human", as `/orchestre:status` says it; the demo plays a plan named `showcase-site`, with the log texts of `progress.mjs`;
  - fixed on the way: a blocked task whose blocker said "merged" was shown with a green ✓ (the log and the news now read the status from the start of the text); the lines of the tasks card could be wider than the pane; a notification said once came back after `/clear`.
- Toy repository: `tests/toy-repo.sh` (was `depot-jouet.sh`), with an English plan.
- Tests:
  - plan-lint 24 cases, `/orchestre:status` 9, `progress.mjs` 27, `worktrees.mjs` 4, `migrate.mjs` 21 (new: plans written by the real scripts of 0.11, taken from `dd14f89`);
  - 103 scenarios of the workflow (93 in 0.11, none removed);
  - settings template, and `tests/commands.test.mjs` (new, 15 tests): the contract between the skills and the workflow, the scripts, the agents and the plan format;
  - 23 cases of the mod's view model, 21 tests of the mod under the engine;
  - `npm test` runs `test:scripts`, `test:workflow`, `test:commands` and `test:mod`;
  - each of the four code batches (1, 2a, 2b, 3) was reviewed by a separate agent, its findings fixed, then checked by mutations (75, 68, 102, and 142 of 144: an equivalent mutant and a cosmetic gap left), all detected otherwise; this documentation was fact-checked the same way.

### Incompatible with 0.11

- The scripts of 0.12 refuse a plan in the format of 0.11 until it is migrated, and orchestre 0.11 does not read a migrated plan (its plan-lint looks for `taches/`). Once a plan is migrated, it runs with 0.12.
- A task started in 0.11 and not merged starts again from the integration branch: its branch `tache/<id>` stays in git, for reference, and `/orchestre:status` shows the task in progress as long as that branch exists.
- A plan shared with others: once migrated and pushed, a clone still on 0.11 cannot run it. Update every clone first; a clone that pulls the migrated plan runs `/orchestre:ready` once, which converts its own `suivi.json`.
- The settings rules of 0.11 do not allow the workflow and the scripts of 0.12: they are replaced at the first `/orchestre:install` or `/orchestre:run`.

### Upgrading from 0.11.0

1. Between two runs: `/plugin marketplace update circle`, then `/reload-plugins`.
2. In each repository: `/orchestre:install`, which replaces the rules of 0.11.
3. For each plan in progress: `/orchestre:ready plans/<name>`, which shows the migration and does it after agreement (`/orchestre:run` offers it too). A run of 0.11 left "en-cours": confirm that it is stopped when the command asks.
4. `/suivi` becomes `/progress`.

### Not verified in real use yet

- The five commands in English in Claude Code, and the questions they ask.
- The migration of a real plan of 0.11 at the pre-flight, then its run in 0.12.
- The `language` line: do the agents write their free text in the plan's language (`fr` for a migrated plan)?
- The mod in English in the terminal and the desktop app: the cards, the keys y, r, t, l, c and p, the sound.
- Still open from 0.11: does the `model` passed at the call replace the one of the agent's frontmatter; the `model: opus` of `/orchestre:prepare`; the replanner's choice of model; the cost per task (data to collect).

## 0.11.0 — 10/10/2026 : un modèle par tâche, choisi à la préparation

Plan validé par Fabien le 10/10 (session Chat) : Opus attribue un modèle à chaque tâche quand il prépare le plan, et le workflow l'applique sans le recalculer.

- Plan : chaque tâche porte `modele` (haiku, sonnet ou opus) et `raison_modele`, une ligne, dans le frontmatter existant (`format.md`, section « Modèle de chaque tâche »). `fable` reste valide pour les plans existants ; `/orchestre:preparer` ne le choisit jamais.
- `/orchestre:preparer` tourne sur opus : `model: opus` dans son frontmatter, champ que les skills de plugin acceptent (code.claude.com/docs/en/skills). Ce réglage ne vaut que pour le tour en cours, d'où la consigne de poser les questions avec l'outil de question, qui garde le tour. Le skill remplit les deux champs, raison obligatoire, selon ces critères :
  - haiku pour le mécanique (renommage, documentation, configuration) ;
  - sonnet par défaut pour implémenter ;
  - opus pour l'architecture, les tâches ambiguës et celles qui touchent plusieurs modules.
  Une conversion garde un modèle haiku, sonnet ou opus donné par le plan source.
- Fable, au choix de l'utilisateur (demande de Fabien du 11/10 : fable coûte plus cher sans être plus efficace qu'opus à ce jour) :
  - `/orchestre:preparer` demande « Utiliser fable pour ce plan ? », « Non » recommandé. Sur « Oui », il propose les tâches mises sur opus, et seules celles que l'utilisateur coche passent sur fable. La réponse va dans `orchestre.config.json` : `"fable": true` ou `false` ;
  - plan-lint : avec `"fable": false`, une tâche restante sur fable ou une `escalade` qui le contient est une erreur, dans tout le plan. Sans le réglage (plan d'avant), c'est un avertissement. Une valeur qui n'est pas un booléen est une erreur. Son JSON rend `fable` ;
  - `/orchestre:pret` affiche le réglage. S'il manque alors qu'une tâche est sur fable, il pose la question ; sur « Non », il propose de repasser ces tâches sur opus. `/orchestre:lancer` dit ce que veulent dire ces avertissements ;
  - le replanificateur ne choisit jamais fable, ni pour une correction ni pour une tâche qu'il ajoute : fable ne vient que d'une tâche désignée par l'utilisateur, comme plancher. Le workflow ne change pas.
- plan-lint :
  - un `modele` hors de haiku, sonnet, opus et fable est une erreur, tout comme un modèle illisible (une liste) ;
  - un `modele` absent (ou vide : `modele:`, `modele: ""`) ou une `raison_modele` absente ne donnent qu'un avertissement, pour les tâches restantes (avec `--phase`, celles de la phase) : « modèle manquant » n'est plus une erreur. Un modèle refusé ne reçoit pas, en plus, l'avertissement de la raison ;
  - il ne juge jamais le choix, et son JSON rend `raison_modele`.
- Workflow :
  - Tâche avec modèle : le worker tourne sur ce modèle, tel quel. Après chaque essai refusé suivi d'une correction, un appel « choix du modèle » au replanificateur (opus, lecture seule) reçoit le refus : manques, refus par la vérification ou par l'évaluation, modèle de l'essai, essais refusés avant lui. Il rend `{ modele, raison }`. Le workflow ne descend jamais sous le modèle de la tâche, qui sert de plancher. Si la réponse est absente ou invalide, l'échelle `escalade` s'applique. Le choix vaut pour le run.
  - Tâche sans modèle : comportement de la 0.10 (sonnet, puis l'échelle), sans appel au replanificateur.
  - Le worker et chaque correction passent leur modèle dans leur commande `etape`, et le changement s'il y en a un (`{ de, vers, raison }`).
  - Chaque choix va au log du run, avec sa raison, même quand le modèle ne change pas (choix relevé au plancher).
- Suivi : contrat `orchestre-suivi/2` (`0.11.0/CONTRAT.md` et `suivi.v2.schema.json`, dans le dossier de travail ; `SCHEMA` de suivi.mjs en reste la copie, hors descriptions) :
  - `tache.modele_utilise` : le dernier modèle lancé sur la tâche, null avant le worker ;
  - `tache.modele` : null quand le plan n'en donne pas, et une tâche sans modèle entre désormais dans le suivi ;
  - genre de journal `modele` : « T03 : sonnet → opus (raison) » ;
  - colonne Modèle de SUIVI.md : « — » pour un modèle null.
  suivi.mjs relit un fichier /1 et le migre en mémoire. La première écriture le passe en /2, avec une note au journal ; `valider` dit qu'il le sera.
- `/orchestre:pret` affiche le modèle et sa raison pour chaque tâche restante, et signale les tâches sans modèle ou sans raison. `/orchestre:lancer` ne présente plus les avertissements de plan-lint comme des commandes composées à réécrire : il dit en une ligne ce que veulent dire les modèles ou raisons absents.
- Mod :
  - il lit /1 et /2 ;
  - dans la carte des tâches, une colonne Modèle montre le modèle utilisé, « prévu → utilisé » quand ils diffèrent (« — → sonnet » sans modèle prévu), et le modèle prévu, estompé, avant le worker. Elle se prend sur la frise, puis sur le titre, quand la place manque (la frise garde ses 26 cellules dès 115 colonnes environ, et ce que fait la tâche garde 30 cellules quand c'est possible), et disparaît en deçà de 60 colonnes plus sa largeur ;
  - les changements de modèle s'affichent au journal (⇄) ;
  - dans `/suivi demo` et `tests/demo-suivi.mjs`, T05 tourne sur haiku et la correction de T02 passe de sonnet à opus.
- Replanificateur : une section « Choix du modèle d'une correction », et une tâche qu'il ajoute porte son modèle et sa raison.
- Dépôt jouet (`tests/depot-jouet.sh`) : T01 passe sur haiku, avec sa raison, et la config dit `"fable": false`. Dans `/workflows`, on voit si son worker tourne bien sur haiku, et non sur le sonnet du frontmatter de l'agent.
- Tests :
  - 93 scénarios du workflow (6 nouveaux, dont un avec le vrai suivi.mjs) ;
  - 19 cas de plan-lint, 8 de `/orchestre:etat` et 22 de suivi.mjs ;
  - 20 cas du modèle du mod et 16 tests sous le moteur ;
  - 82 mutations du nouveau code (workflow, suivi.mjs, plan-lint et son réglage fable, mod, démo, hooks), toutes détectées.

### Incompatible avec la 0.10

Un suivi.mjs 0.10.x ou antérieur refuse un suivi.json /2 (« suivi.json est au format orchestre-suivi/2, ce lecteur lit orchestre-suivi/1 »), et le mod d'une 0.10 le refuse aussi. Une fois un plan migré, on ne revient pas à une 0.10. Si c'est nécessaire, supprimer `plans/<nom>/suivi.json` : il se reconstruit depuis SUIVI.md, HANDOFF.md et plan-lint, sans les champs de run.

### Mettre à jour depuis la 0.10.1

1. Entre deux runs : `/plugin marketplace update circle`, puis `/reload-plugins`. Au lancement suivant, `/orchestre:lancer` propose de remplacer les règles d'autorisation des scripts, dont le chemin contient la version.
2. Un plan écrit avant la 0.11.0 a déjà un `modele` pour chaque tâche, puisque plan-lint l'exigeait. Ses corrections passent donc au choix du replanificateur. plan-lint avertit des `raison_modele` absentes, sans rien bloquer, et `/orchestre:pret` les liste. Une tâche sur fable, sans réglage `fable`, tourne encore ; `/orchestre:pret` fait trancher.
3. Le premier run migre `suivi.json` en /2.

### Pas encore vérifié en réel

- Le `model` passé à l'appel d'un agent remplace-t-il celui du frontmatter de l'agent (`worker.md` et `worker-isole.md` : sonnet) ?
- Le `model: opus` de `/orchestre:preparer` est-il appliqué, et tient-il pendant les questions ?
- Le choix du replanificateur en run réel : pertinence des raisons, coût de l'appel opus.
- Le coût par tâche : donnée à collecter.
- Le rendu des cartes avec la colonne du modèle.

## 0.10.1 — 10/10/2026 : boutons du bandeau à cliquer, avec une icône

Demandé par Fabien après la 0.10.0 : plus de touche 1 pour « Détail » ni de touche 0 pour « Masquer », mais une icône qui dit qu'on peut cliquer.

- « 1: Détail » devient « ⤢ Détail » (pastille orange au survol), « 0: Masquer » devient « ✕ Masquer » (estompé). Les deux se cliquent et n'ont plus de touche : un 1 ou un 0 tapé en premier dans un prompt vide s'écrit de nouveau dans le prompt.
- La place gardée au bout du bandeau passe de 12 à 11 cellules pour « ⤢ Détail », et de 12 à 10 pour « ✕ Masquer ».
- Dans le panneau, rien ne change : r, b, t, j, 1 à 9, l et p restent des touches, parce qu'elles ne touchent pas au prompt.
- La démo dit « clique « ⤢ Détail » au bout du bandeau » au premier pas.
- Tests : 19 cas du modèle et 15 tests sous le moteur ; 108 des 110 mutations détectées, dont « Détail garde la touche 1 » et « Masquer garde la touche 0 » ; les 2 autres ne changent que le défilement vers une carte, que le kit de test ne voit pas.

### Mettre à jour depuis la 0.10.0

Entre deux runs : `/plugin marketplace update circle`, puis `/reload-plugins`.

## 0.10.0 — 09/10/2026 : refonte du suivi, une vue en cartes

D'après l'artefact « Refonte du suivi Orchestre » (UI inspirée de Flightdeck) et les choix de Fabien : une vue en cartes, un bandeau sur une ligne, les pistes UX-1, UX-2, UX-3, UX-5, UX-6, UX-7, UX-8 et UX-9.

- Panneau `/suivi` en cartes, à la place des quatre onglets :
  - en tête, l'état global (« ORCHESTRE · PLAN · RUN 1 ARBITRAGE · ⚠ 1 À TOI ») et la légende des couleurs ;
  - « À toi » d'abord, quand quelque chose t'attend, et seulement alors ;
  - le run : phases en frise, barre par statut avec ses comptes, durée, essais de plus et décisions d'office, temps passé dans chaque étape, et la suite quand il est fini ;
  - les tâches : une ligne par phase, et sous les phases actives une ligne par tâche avec sa frise sur le temps du run ;
  - le journal en colonnes (âge, source colorée, message), ses 6 dernières entrées, ou tout avec j.
  - Chaque carte a un bord arrondi de sa couleur (ambre pour « À toi », orange Claude pour un run en cours, vert pour un run fini, rouge pour une erreur), sauf sous 60 colonnes.
  - r, b, t et j font défiler jusqu'à une carte (`$.ui.scroll`). ← et → restent à Claude Code.
- UX-1, « À toi » devient une liste d'actions : une ligne par chose, une touche de 1 à 9, et une action selon le type, préparée dans le prompt, jamais envoyée :
  - point à trancher ou tâche qui attend un humain : `/orchestre:lancer plans/<nom> --reprendre`, qui repose la question (le pilote fait trancher avec l'outil de question) ;
  - tâche bloquée ou en échec sans point : « Explique le blocage de T03 (…) et propose une suite. » ;
  - prérequis ouvert : `/orchestre:pret plans/<nom>` ; plan-lint en erreur : une demande au pilote ;
  - relecture : « Relis avec moi, avant la PR (relecture de T01) : … » ; décision d'office : « Revois avec moi la décision prise d'office pour T02 : … ».
- UX-2, un bandeau qui ne bouge plus : « 2/5 » prend la largeur de « 5/5 », et l'étape en cours tient dans une case fixe (celle de « vérification +9 »). « replanification », rare, la dépasse.
- UX-3, pendant ton absence : au premier prompt après 15 min sans prompt, une notification dit ce qui a changé (« ↩ Depuis 16 min : ✓ T01 fusionnée · ⚠ T02 t'attend ») ; le panneau rouvert le dit en tête, depuis sa dernière ouverture (après une minute au moins).
- UX-5, le temps de chaque étape : la frise de chaque tâche est coloriée par étape, datée par le journal (« T01 démarre » pour la réalisation, « T01 : vérification » pour les suivantes), et la carte du run donne le temps total par étape. Le mod lit désormais tout le journal de suivi.json (200 entrées au plus) au lieu des 40 dernières.
- UX-6, des notifications à deux niveaux : une notification seulement pour une tâche qui attend un humain, bloquée ou en échec, un run arrêté ou en erreur. Fusions, fins de phase, runs lancés ou terminés et relectures se lisent au bout du bandeau et dans le journal. `/suivi son` ajoute un son à ces notifications (macOS, `afplay` ; rien sur un terminal Linux ou Windows), coupé par défaut, gardé d'une session à l'autre ($.store).
- UX-7, la suite en une touche : un run fini propose `/orchestre:lancer plans/<nom> --reprendre` (touche l), un plan terminé le brouillon de PR (touche p).
- UX-8, une trace quand le bandeau est masqué : après « Masquer », la ligne d'état garde « orchestre ✓ 5/5 · ⚑ 3 » tant qu'il reste une relecture ou une tâche qui attend.
- UX-9, une démo commentée : l'en-tête du panneau donne le pas (« pas 11/21 · T03 attend un humain ») et, à certains pas, le geste à essayer. Dans la démo, une touche d'action dit ce qu'elle préparerait, sans rien mettre dans le prompt.
- Tests : 19 cas du modèle et 15 tests sous le moteur ; 106 des 108 mutations du modèle, de la démo et des hooks sont détectées, les 2 autres ne changent que le défilement vers une carte. Le kit de test n'a pas la mise en page du moteur : le défilement vers une carte (`$.ui.scroll`) n'y est pas vérifié, ni le style de survol.

### Mettre à jour depuis la 0.9.1

1. Entre deux runs : `/plugin marketplace update circle`, puis `/reload-plugins`.
2. `/suivi demo`, puis `/suivi` pendant la démo, pour voir les cartes et essayer les touches.

### Pas encore vérifié en réel

- Le rendu des cartes dans le terminal du Mac (bords, largeurs, frise) et le défilement vers une carte, juste après l'ouverture du panneau compris (un second essai est fait 250 ms plus tard).
- Le son sur le Mac (`afplay`).
- Le seuil de 15 min pour « pendant ton absence » : à régler à l'usage.

## 0.9.1 — 09/10/2026 : bandeau cliquable, onglets et fin de démo

Retours de Fabien sur `/suivi demo`, vue sur le Mac en 0.9.0.

- Bandeau :
  - « ⚑ n à relire » et « ⚠ n à toi » viennent juste après l'avancement, avant les tâches en cours : ils ne bougent plus à chaque étape, le texte des tâches n'ayant jamais la même longueur.
  - Ils se cliquent : « à relire » ouvre le panneau sur l'onglet À relire, « à toi » sur le Bilan (tâches qui attendent avec leur raison, prérequis ouverts, points à trancher). Un bouton n'a pas de fond coloré au repos : le glyphe garde sa couleur, la pastille ambre vient au survol.
  - « /suivi pour le détail » devient le bouton « 1: Détail », qui ouvre le panneau sur l'onglet déjà choisi. La touche 1 marche aussi tapée seule dans un prompt vide, comme 0 pour « Masquer » : un prompt vide où l'on tape d'abord « 1 » ouvre le panneau.
- Panneau :
  - les quatre onglets restent des boutons, dans le même ordre : ↑↓ et Tab les parcourent sans sauter, le focus part de l'onglet ouvert, les autres sont estompés. L'onglet ouvert est rappelé en pastille, au début d'une ligne d'aide : « t r j b : onglet · Échap : fermer ».
  - ← et → ne changent pas d'onglet : dans un panneau, ces touches sont à Claude Code, et un mod ne peut pas les capter (seul un élément `Client` lit les touches). ← peut donc faire sortir du panneau.
  - Panneau vide : « Rien à suivre dans ce dépôt : aucun plans/<nom>/suivi.json… /suivi demo joue la démo. », au lieu de « Aucun suivi.json lu pour l'instant. ».
- Fin de démo : le panneau ouvert pendant la démo, titré « (démo) », se ferme quand le vrai suivi reprend, une minute après le dernier pas ou à `/suivi auto`. Un panneau ouvert avant la démo reste ouvert.
- Tests : 18 cas du modèle et 13 tests sous le moteur, dont un nouveau sur les clics du bandeau ; les 83 mutations du modèle, de la démo et des hooks, rejouées sur le code final, sont toutes détectées. Le kit de test ne rend pas le style de survol (`hover`).

### Mettre à jour depuis la 0.9.0

1. Entre deux runs : `/plugin marketplace update circle`, puis `/reload-plugins`.
2. `/suivi demo` pour voir le bandeau cliquable.

### Pas encore vérifié en réel

- Le clic dans le bandeau sur le terminal du Mac : d'après la doc des mods, un clic donne le focus au bandeau ; sinon, Ctrl+X puis Tab, et Entrée.
- La pastille ambre au survol des mentions.

## 0.9.0 — 09/10/2026 : le mod de suivi entre dans orchestre

Le plugin `orchestre-suivi` (0.2.0) est fusionné dans `orchestre` : une seule installation, une seule version. « Unknown command: /suivi », vu sur le Mac le 09/10 avec orchestre 0.8.0 et orchestre-suivi 0.2.0, voulait dire que le mod n'était pas chargé ; la cause (installation du second plugin, version de Claude Code ou réglage) n'est pas établie. Avec un seul plugin, installer ou mettre à jour `orchestre` apporte `/suivi`.

- Le mod est maintenant dans `plugins/orchestre/` : `hooks/` (`hooks.json`, `register.tsx`, `modele.mjs`, `demo.mjs`), `types/index.d.ts`, déclaré dans `plugin.json` par `"types"`, et `tests/suivi.test.tsx`. Son contenu est celui d'orchestre-suivi 0.2.0 (historique en annexe ci-dessous).
- Ce qui change de nom : le mod s'appelle `orchestre` (ligne des mods actifs de `/plugin`, lignes `orchestre:` du journal de débogage), son état est rangé sous `orchestre` dans `$.state`, le panneau a l'identifiant `orchestre`, et ses notifications commencent par « orchestre : ». Le format de `suivi.json` garde son nom, `orchestre-suivi/1` : c'est le contrat entre `suivi.mjs` et le mod, il ne change pas.
- La marketplace ne liste plus `orchestre-suivi`. S'il est encore installé, il faut le désinstaller : sinon les deux mods réclament `/suivi`, et deux bandeaux s'affichent pendant un run.
- Le comportement d'une version de Claude Code antérieure à 2.1.287 face au module de hooks n'a pas été essayé (prérequis du plugin : 2.1.271).
- Dépôt : `tests/orchestre-suivi.test.mjs` devient `tests/mod-suivi.test.mjs` ; `npm run validate` valide un seul plugin et lance `claude plugin test plugins/orchestre` ; `.gitignore` écarte les types et le `tsconfig.json` que le moteur écrit dans un plugin chargé par `--plugin-dir`.
- Tests : `npm test` (87 scénarios du workflow, 17 cas de plan-lint, 7 de `/orchestre:etat`, 19 de `suivi.mjs`, 4 de `worktrees.mjs`, le modèle de réglages, 18 cas du modèle du mod) et `npm run validate` (12 tests du mod sous le moteur) passent ; les 65 mutations du modèle, de la démo et des hooks, rejouées sur le code déplacé, sont toutes détectées. Vérifié avec Claude Code 2.1.295.

### Mettre à jour depuis la 0.8.1

1. Entre deux runs : `/plugin marketplace update circle`.
2. Si `orchestre-suivi` est installé : `/plugin uninstall orchestre-suivi@circle`.
3. `/reload-plugins`, ou une session neuve.
4. Vérifier : `claude plugin list` montre `orchestre@circle` en 0.9.0, `/plugin` nomme `orchestre` sur la ligne des mods actifs, et `/suivi demo` joue la démo.

### Pas encore vérifié en réel

- Le chargement du mod sur le Mac, et son dessin réel (bandeau, spinner, panneau, couleurs, animation) : `/suivi demo` sert à le vérifier.

## 0.8.1 — 08/10/2026 : sortie de plan-lint coupée à 64 Ko

Trouvé en session test sur MonitIA (124 lignes dans SUIVI.md) : `/orchestre:etat` et `suivi.mjs etat` affichaient « plan-lint n'a pas rendu d'état ({) ». Le tableau de SUIVI.md avait aussi perdu toutes ses estimations (« — / voir /workflows »), et 12 lignes de tâches étaient restées sous la légende.

- plan-lint : la sortie n'est plus coupée. `process.exit()`, juste après l'écriture du JSON, coupait la sortie à 65 536 octets dans un tube. C'est le cas d'un gros plan lu sans `--phase` (etat.mjs, suivi.mjs, `/orchestre:pret`). Le code de sortie passe maintenant par `process.exitCode`, avec la même valeur. etat.mjs fait de même, et les deux scripts qui lisent plan-lint acceptent une sortie jusqu'à 64 Mo.
- `suivi.mjs`, quand plan-lint ne rend rien :
  - sans suivi.json, plus de reconstruction : l'écriture est refusée (code 1) et rien n'est écrit. C'est ce qui avait fabriqué un suivi sans estimations ni statuts relus dans git ;
  - avec suivi.json, les champs de plan, les statuts de git et les prérequis sont gardés tels quels, et le journal le note une fois.
- `suivi.mjs` reprend dans le tableau les lignes de tâches écrites sous la légende par un scribe d'avant la 0.8.0, avec leurs cellules (titre, essais, branche, tokens réels). plan-lint les lisait déjà ; la vue les laissait hors du tableau.
  - Seule compte une ligne qui a au moins les cellules de l'en-tête et un statut connu. Une ligne d'un autre tableau (notes, décisions) reste du texte, et n'empêche pas la reconstruction de suivi.json.
  - Une ligne qui reprend une tâche déjà lue la remplace, à sa place, comme plan-lint qui garde la dernière.
- plan-lint : une ligne d'un autre tableau sous la légende, avec moins de cellules que l'en-tête ou sans statut, n'est plus lue comme une tâche. Un tableau de notes qui citait une tâche fusionnée la faisait repasser à « à-faire ». Ce défaut existait depuis la 0.6.3.
- plan-lint `--json` : le JSON tient sur une ligne et, avec `--phase`, ne rend que les avertissements des tâches de la phase. C'est ce que lit le lecteur-plan par l'outil Bash, qui ne montre qu'un aperçu d'une sortie trop longue. Sur un plan d'essai de 160 tâches à vérifications composées, `--phase 3` passe de 68 931 à 22 401 octets, et le plan entier de 129 915 à 102 334. Le seuil exact de l'outil Bash est une donnée à collecter.
- Relu par un agent séparé, sur scénarios : les cas qu'il a trouvés (tableau de notes, doublon sous la légende) sont dans les tests.
- Tests : 17 cas de plan-lint, dont un JSON de plus de 64 Ko lu par un tube ; 19 cas de suivi.mjs, dont plan-lint coupé et lignes sous la légende ; 12 mutations du correctif, toutes détectées.

### Mettre à jour depuis la 0.8.0

1. Entre deux runs : `/plugin marketplace update circle`, puis `/reload-plugins` ou une session neuve.
2. Au lancement suivant, le pré-vol de `/orchestre:lancer` régénère SUIVI.md par `suivi.mjs vue`. Les estimations reviennent du frontmatter, et les lignes restées sous la légende entrent dans le tableau. Ce SUIVI.md est à commiter une fois, après accord.

## 0.8.0 — 08/10/2026 : suivi dynamique et environnement des worktrees

Elle part de la 0.6.3 : il n'y a ni 0.6.4 ni 0.7.0. Deux volets : le suivi dynamique (`suivi.json`), et les correctifs tirés d'un projet réel mené en 0.6.3 (MonitIA), qui ralentissaient le plus le flux : environnement des dossiers de travail périmé, branches tenues par les worktrees des essais précédents, commandes refusées par la garde d'isolement des worktrees de Claude Code, scratchpad commun. Contrat `orchestre-suivi/1`, choix tranchés et retours du projet : dossier `0.8.0/` du dossier de travail (CONTRAT.md, ECARTS.md, RETOURS-monitia.md).

### Suivi dynamique

- `scripts/suivi.mjs` : seul écrivain de `plans/<nom>/suivi.json` (hors git, par `.git/info/exclude`) et de la vue SUIVI.md, dont il ne régénère que le tableau. Node 18, aucune dépendance. Commandes `debut-run`, `etape`, `cloture`, `arbitrage`, `fin-run`, `pilote`, `vue`, `etat`, `valider` ; l'objet JSON sur l'entrée standard ou dans `--json '<objet>'`. Verrou, fichier temporaire renommé, validation de chaque écriture (refus : code 1, fichiers intacts). Un `suivi.json` perdu se reconstruit depuis SUIVI.md, HANDOFF.md et plan-lint.
- Branché dans le workflow, par `args.suivi` (le chemin du script, passé par `/orchestre:lancer`). Le workflow ne lance rien : il écrit dans la consigne de chaque agent la commande à lancer, en une ligne (objet JSON entre guillemets simples, apostrophe, accent grave et dollar en échappements `\u`), et lit son résultat dans `suivi_ok`. Les textes passés au suivi tiennent sur une ligne et sont coupés à 240 caractères (extraits de commande) ; HANDOFF.md garde le texte entier.
  - Ouverture du run (`debut-run`) : le premier agent du run, soit le premier scribe d'arbitrage, soit le lecteur-plan. Un arbitrage est ainsi noté dans le run qui l'applique. Ouverture refusée : le run rend `erreur` avant toute tâche.
  - Étapes : première commande du worker (avec `isole`), du vérificateur, de l'évaluateur, de la correction (avec son refus), de l'intégrateur et du scribe. Une étape ratée ne fausse que l'affichage : le run continue, et elle va dans `suivi_echecs`.
  - Clôture et arbitrage : le scribe lance `cloture` ou `arbitrage` juste avant son commit ; le script régénère SUIVI.md, que le scribe n'édite plus. La clôture porte statut, essais, branche, refus, tests instables, critères non vérifiables, blocage, relectures, points (sans leurs actions), décisions d'office, tâches ajoutées, amendements, et la fin de la replanification. Une clôture ou un arbitrage non écrit arrête le run pour un humain, comme un scribe en échec ; leur `suivi_ok` est requis dans le schéma, comme `ouverture_ok` pour l'agent qui ouvre le run.
  - Fin de run : nouvel agent `orchestre:greffier` (haiku), une fois par run, à toute sortie qui suit l'ouverture : `fin-run` avec le bilan (sans les actions ni les résumés), puis commit de SUIVI.md seul (`git commit … -- <plan>/SUIVI.md`) s'il a changé. C'est le cas d'une tâche close par une exception du workflow, que `fin-run` clôt d'après le bilan, en gardant les essais et la branche du suivi. Un greffier qui lève ou ne répond pas ne fait pas perdre le bilan.
  - Sans `args.suivi`, consignes et suivi de la 0.6.3 à l'identique.
- `suivi.mjs` :
  - une tâche ajoutée dont le fichier n'existe pas (retirée par le scribe sur un refus de plan-lint, qu'il signale de son côté) est sautée et notée au journal, au lieu de faire refuser toute la clôture ;
  - `fin-run` complète les tâches ajoutées du run au lieu de les remplacer (le bilan ne connaît pas celles des arbitrages), et fait entrer dans le suivi une tâche ajoutée par une clôture non écrite ;
  - `vue` relit les statuts dans SUIVI.md et git, comme `debut-run` : une tâche fusionnée à la main sans `pilote` passe à « fusionnée ».
- `/orchestre:lancer` : passe `suivi` ; au pré-vol, contrôle la règle `Bash(node …/suivi.mjs *)` et l'agent `orchestre:greffier`, et régénère SUIVI.md par `suivi.mjs vue`, commité seul après accord ; lit `suivi_echecs` ; les gestes du pilote (tâche fusionnée à la main, annulée) passent par `suivi.mjs pilote` ; `--reprendre` affiche `suivi.mjs etat`.
- `/orchestre:installer` : ajoute la règle du suivi avec celle de plan-lint ; `/orchestre:pret` la contrôle.
- Agents : une règle commune pour la commande de suivi (la lancer telle quelle, une seule fois, et rendre son résultat ; elle n'écrit que le suivi, hors git ; refusée ou en échec, elle ne compte nulle part ailleurs). Le workflow écarte aussi une commande de suivi citée parmi les commandes refusées au vérificateur.
- Tests : 15 scénarios du workflow avec le suivi, dont 4 qui lancent le vrai `suivi.mjs` dans un dépôt temporaire (refus et blocage, exception, clôture complète puis arbitrage, tâche ajoutée par un arbitrage) ; 17 cas pour `suivi.mjs`.
- `/orchestre:etat` reste en place ; `suivi.mjs etat` en donne le même contenu, plus l'étape de chaque tâche pendant un run.

### Environnement des dossiers de travail

- Préparation de l'environnement, déclarée par le projet dans `orchestre.config.json` (le plugin ne connaît aucune stack) :
  - `preparation` : commandes qui remettent un dossier de travail à jour (dépendances, code généré). Chaque worker les lance sur sa branche, avant tout autre travail ; l'intégrateur, entre la fusion et le contrôle post-fusion, et `git status` doit rester vide après elles ; une correction les relance si elle touche aux dépendances ou au code généré. Sur MonitIA, le contrôle post-fusion échouait sur du code généré périmé à chaque fusion d'une migration (5 arrêts dans une phase), et un worker isolé testait sur une base de test non préparée.
  - `preparation_partagee` : `{ "<ressource>": [commandes] }` pour un service commun (base de test) ; lancées seulement par les agents d'une tâche qui déclare cette ressource, donc jamais deux à la fois.
  - `/orchestre:pret` les propose d'après le dépôt et les essaie ; `/orchestre:preparer` les écrit dans un plan neuf ; `/orchestre:lancer` les passe au workflow et signale leur absence ; plan-lint vérifie leur forme.
- Worktrees des essais précédents : nouveau script `scripts/worktrees.mjs nettoyer`. Il retire les worktrees propres des tâches du plan (sans `--force`, verrou levé, branche gardée), garde et signale ceux qui ont du travail non commité, ne touche ni au checkout principal ni au dossier d'où il est lancé, et refuse tant que `suivi.json` note un run en cours (`--run-arrete` après confirmation). Le greffier le lance en fin de run, `/orchestre:lancer` au pré-vol. Sur MonitIA, 24 worktrees tenaient les branches de 17 tâches, d'où des branches `-r2` à `-r4`.
- Reprise d'une branche : remise à jour par `git merge --no-edit <intégration>` (vérifiée par `git merge-base --is-ancestor`), jamais par un rebase, que le classifieur du mode auto refuse (« Git Destructive »). Nouvelle autorisation `Bash(git merge-base *)` dans le modèle de l'installeur.
- Garde d'isolement des worktrees (Claude Code) : elle refuse aux agents isolés toute commande qu'elle ne peut pas prouver confinée au worktree (321 refus sur MonitIA). worker-isole reçoit des règles de commandes simples : pas de `cd`, d'`export` ni d'affectation en tête, pas d'enchaînement ni de sous-commande, pas de code évalué en ligne ni de script jetable hors du worktree, pas de `; echo $?` (le code de sortie est dans le résultat de l'outil), pas de filtre sur une sortie d'échec ; une commande refusée se découpe, elle ne se contourne pas.
- `/orchestre:installer` : si un outil du projet est introuvable dans le shell des agents, propose une clé `env` (PATH) dans `.claude/settings.local.json`. Sur MonitIA, Node hors du PATH faisait préfixer chaque commande par `export PATH=…`, que la garde refuse.
- plan-lint : avertissements (non bloquants) sur les commandes de vérification et de préparation composées, à évaluation en ligne ou en chemin absolu, et sur une ressource de préparation qu'aucune tâche ne déclare ; champ `avertissements` du JSON.
- Fichiers temporaires des workers dans `<scratchpad>/<id>/`, jamais dans le dépôt ; un worker ne lance pas un fichier écrit par un autre. Sur MonitIA, un worker avait lancé le script d'un autre, qui a modifié un troisième worktree.
- Workers : jamais de rebase, de reset ni de réécriture d'historique.

### Mettre à jour depuis la 0.6.3

1. `/plugin marketplace update circle`, puis `/reload-plugins` ou une session neuve.
2. Dans chaque dépôt : `/orchestre:installer` (règles de `suivi.mjs` et `worktrees.mjs`, `git merge-base`, clé `env` si besoin), puis une session neuve.
3. Pour chaque plan : `/orchestre:pret plans/<nom>` (préparation de l'environnement, vérifications composées).
4. `/orchestre:lancer plans/<nom>` : au pré-vol, il retire les worktrees propres des essais précédents et régénère le tableau de SUIVI.md, à commiter une fois.

### Pas encore vérifié en réel

- La garde d'isolement accepte-t-elle les commandes de suivi (`node <suivi.mjs> etape … --json '…'`), un `git merge-base` ou un script du projet lancé depuis le worktree ?
- L'écriture de `suivi.json` dans le checkout principal depuis un worktree isolé.
- Le coût des appels de suivi et de la préparation par tâche : donnée à collecter.

## 0.6.3 — 29/09/2026 : état du plan

- Nouvelle commande `/orchestre:etat [plans/<nom>]` : l'avancement du plan en un tableau compact.
  - Une ligne par phase, avec sa barre de progression.
  - Les tâches en cours : branche `tache/<id>`, dans le checkout ou un worktree, âge du dernier commit.
  - Ce qui attend l'utilisateur : prérequis ouverts et tâches qu'ils bloquent, tâches en attente d'un humain, bloquées ou en échec, relectures avant la PR, tickets, erreurs de plan-lint.
  - Sans argument, le seul plan de `plans/`.
- Faite pour la session pilote pendant un run : elle ne fait que lire (aucun switch, aucune écriture, git sans verrou optionnel), à partir de plan-lint et de git. Le script `scripts/etat.mjs` calcule tout, et Claude ne fait que recopier une quinzaine de lignes. L'étape de chaque agent reste dans `/workflows`.
- Vérifié avec Claude Code 2.1.285, avec et sans argument : la commande injectée dans la skill est autorisée par `allowed-tools`, le tableau est recopié tel quel et le dépôt reste inchangé.
- Tests : 7 cas pour l'état dans un dépôt jouet (`tests/etat.test.mjs`), dans `npm test`.

## 0.6.2 — 29/09/2026 : fichiers interdits aux agents

Au premier run réel (mr-review-recall, phase 2), les agents n'avaient pas le droit de lire les `.env.example` qu'une tâche devait modifier : la règle `Read(./.env.*)` que `/orchestre:installer` écrit dans `.claude/settings.local.json` les couvre aussi, à toutes les profondeurs. Le blocage remontait comme un point à trancher. Pendant ce run, la session pilote recevait aussi des demandes sur le dépôt (vérifier un fichier, afficher un diff) alors que les agents travaillaient dans le checkout principal.

- Fichier que les agents n'ont pas le droit de lire ou d'écrire, ou commande qu'ils n'ont pas le droit de lancer (réglages de l'organisation ou du projet) : aucun agent ne contourne l'interdiction, et le run ne s'arrête pas, sauf dans les deux cas notés plus bas. Il en sort une entrée `relecture · majeur` de HANDOFF.md, que l'humain fait avant la PR, sans replanification ni écart sensible, dans les trois modes. Nouveau champ de rapport : `relectures`.
  - Le worker décrit la modification attendue dans un écart de type `relecture`.
  - Le vérificateur cite une commande refusée dans `interdites` : elle ne compte pas en échec et ne déclenche aucune correction. Le contrôle post-fusion prend la première commande permise. Une « interdite » qui n'est pas une commande de la tâche compte en échec ; une tâche dont aucune commande n'est permise finit bloquée, sans correction ni fusion, car rien ne la prouve.
  - L'évaluateur cite un fichier illisible dans `illisibles` : ce n'est ni un manque ni un critère non vérifiable. Un fichier cité une fois reste en relecture aux évaluations suivantes.
  - Le replanificateur reclasse en relecture une interdiction que le worker a remontée comme un écart ordinaire (champ `relectures`). Le reclassement ne lève l'écart sensible que si seule la mention d'un `.env` le rendait sensible : un écart reclassé qui cite aussi une base, la prod ou un secret arrête le run pour un humain, quels que soient les autres points.
- `/orchestre:lancer` : les relectures vont dans le résumé de phase. À la fin, elles sont listées avec la commande à lancer soi-même dans un terminal à part : un secret glissé dans l'un de ces fichiers n'entre jamais dans le contexte du pilote.
- `/orchestre:lancer` se place à la racine du dépôt au début de chaque phase. Pendant un run, il ne touche pas au checkout principal : ni `switch`, `checkout`, `stash`, `reset` ni commit, aucune écriture, et `git status` seulement avec `GIT_OPTIONAL_LOCKS=0`. Une demande sur le dépôt attend la fin du run.
- `/orchestre:installer` : les refus de lecture gardent `.env` et `.env.*`, avec une exception pour chaque modèle versionné : `Read(!.env.example)`, `Read(!.env.sample)`, `Read(!.env.template)`, `Read(!.env.dist)`. Une exception n'annule que les règles placées avant elle dans le même fichier : elles suivent donc `Read(./.env.*)`. Sur un projet déjà installé, la commande propose de les ajouter ; `/orchestre:lancer` et `/orchestre:pret` signalent l'ancienne règle. Vérifié sur Claude Code 2.1.285 : les `.env.example` deviennent lisibles et modifiables à toutes les profondeurs, tandis que `.env`, `agents/x/.env` et `.env.local` restent refusés.
- `/orchestre:preparer` et `/orchestre:pret` repèrent les fichiers interdits aux agents dès la planification : une tâche ne les possède pas, aucune commande de vérification ne les lit, et une entrée `relecture` les annonce.
- Corrections :
  - Après une correction, les écarts des essais précédents étaient perdus, car le rapport de correction remplaçait celui du worker : un écart majeur remonté au premier essai, un contrat changé par exemple, échappait au replanificateur. Ils sont maintenant cumulés d'un essai à l'autre. Le worker de correction les reçoit pour ne pas les répéter, et reçoit aussi les découvertes précédentes, qu'il rend à jour ; s'il ne rend pas de découvertes, les précédentes restent. Valait déjà pour la v0.5.
  - Conséquence assumée : un écart sensible remonté à un essai reste sensible même si la correction l'a réparé. Il donne un point (arrêt en arrêt sur déviation, décision d'office en autonome, point à trancher en arrêt par phase), ou un arrêt humain si le replanificateur n'en rend aucun.
  - Une correction sans réponse (limite d'usage, erreur d'API) faisait finir la tâche en échec sans aucun rapport, avec la raison « worker sans réponse ». Elle finit maintenant en échec avec le rapport des essais précédents (écarts, relectures, branche) et la raison « correction sans réponse ».
- Scribe : une entrée `relecture`, `ticket` ou `angle-mort` déjà présente mot pour mot sous le même titre ne s'ajoute pas une seconde fois, à la relance d'une tâche par exemple. Les refus et blocages s'ajoutent toujours, car ils comptent les essais.
- Tests : 67 scénarios (15 nouveaux), 13 cas plan-lint, 30 mutations détectées, chacune par un cas qui échoue.

## 0.6.1 — 29/09/2026 : prêt à lancer

Tout ce qu'un humain doit décider ou faire est repéré à la planification, écrit dans le plan et contrôlé par plan-lint avant chaque phase. Au premier run réel (mr-review-recall), quatre décisions ouvertes du plan source n'avaient été posées ni à la conversion ni au lancement.

- `PREREQUIS.md` dans le plan : une ligne par prérequis (décision, geste humain ou environnement), avec son statut (`ouvert`, `fait`, `abandonné`) et sa preuve. Chaque tâche cite les siens dans `prerequis:`.
- plan-lint : refuse un prérequis inconnu, en double, pris par une tâche, de type ou de statut inconnu ; une décision au statut `fait` qu'aucune entrée de HANDOFF.md commençant par `décision ·` ne cite ; une décision ouverte qu'aucune tâche restante ne cite ; un PREREQUIS.md sans tableau reconnu ou avec une ligne ignorée. Il signale un geste ou un environnement ouvert que rien ne cite, et compte une tâche « besoin-humain » comme en attente. Le JSON donne `prerequis_ouverts` par tâche, `prerequis` (avec les tâches bloquées) et `pret` par phase. La sortie texte affiche un bloc « Prêt à lancer ». Un `\|` est permis dans une cellule de tableau.
- Workflow : une tâche dont un prérequis est ouvert ne part pas, même relancée ; les tâches de sa phase qui en dépendent attendent avec elle, et le reste tourne. Nouveau champ de rapport : `en_attente_prerequis`.
- `/orchestre:preparer` : le plafond de 3 questions disparaît. Il pose toutes les décisions ouvertes, par lots de 4, avec une option « Reporter », inventorie gestes et environnement dans PREREQUIS.md, et conclut phase par phase si le plan est prêt à lancer.
- Nouvelle commande `/orchestre:pret` : environnement, prérequis (décisions tranchées sur-le-champ, gestes à faire), répétition à blanc des vérifications sûres, verdict par phase. Pour un plan écrit avant la 0.6.1, elle construit d'abord PREREQUIS.md.
- `/orchestre:lancer` : contrôle des prérequis au pré-vol et avant chaque phase, preuve des prérequis d'environnement rejouée ; en arrêt par phase, le résumé de la phase va dans le texte même de la question de fin de phase, si bien que le pilote ne peut plus le sauter. Une phase `partiel` avec des tâches ajoutées ou reportées est relancée d'elle-même.
- Le replanificateur lit PREREQUIS.md : un point sur un prérequis ouvert est humain, et une tâche ajoutée cite ses prérequis. Le lecteur du plan doit rendre `prerequis_ouverts` pour chaque tâche.
- Répétition à blanc : un échec n'est classé « déjà présent » que si aucune tâche n'est fusionnée ou s'il se reproduit sur la branche de base ; l'état git est comparé avant et après.
- Tests : 52 scénarios (5 nouveaux), 13 cas plan-lint (4 nouveaux), 13 mutations détectées, une par garde-fou nouveau.

## 0.6.0 — 29/09/2026 : plugin

L'orchestrateur devient un plugin installable depuis la marketplace `circle`, au lieu d'une copie dans le `.claude/` de chaque projet. La logique d'orchestration est celle de la v0.5, avec les corrections listées plus bas.

- Commandes namespacées : `/orchestre:lancer` (ex-`/lancer`), workflow `orchestre:executer-phase`, agents `orchestre:<agent>`.
- Nouvelle commande `/orchestre:installer` : réglages du projet (`worktree.baseRef`, `autoContinueAtUsageLimit`, autorisations et refus), `.worktreeinclude`, exclusions du formateur, retrait d'une installation manuelle, partage avec l'équipe (`--equipe`).
- Nouvelle commande `/orchestre:preparer` : convertit un plan déjà écrit ou en rédige un nouveau, au format de l'orchestrateur, puis le valide avec plan-lint. Elle reprend le modèle de brief de planification de la v0.5.
- Workflow : nouveaux `args`, passés par `/orchestre:lancer` : `lint` (chemin de plan-lint dans le plugin ; sans lui, l'ancien `.claude/orchestre/plan-lint.mjs`), `prefixe_agents` (`orchestre:` par défaut ; `''` pour une installation manuelle) et `base` (branche de base, lue par plan-lint). `horodatage`, que rien ne lisait, disparaît.
- plan-lint : `--base` (sinon `main`, sinon `master`) ; refuse une branche qui commence par `-` (git l'aurait lue comme une option : `--output=…` écrivait un fichier) et un dossier sans `taches/`.

Corrections issues de la relecture de la v0.6, dont plusieurs valaient déjà pour la v0.5 :

- **Mode** : il vaut `auto`, `devia` ou `phase`, et toute autre valeur arrête le run. Avant, une valeur inconnue retombait sans bruit en arrêt par phase : « arrêt sur déviation » ne marchait que si le pilote devinait `devia`. `/orchestre:lancer` passe maintenant les codes exacts.
- **Fusions d'un plan précédent** : plan-lint ne compte plus que les commits « tâche <id> : » de la branche d'intégration absents de la branche de base. Avant, dès le deuxième plan d'un dépôt, les fusions du premier, déjà dans `main`, faisaient passer pour fusionnées les tâches de même identifiant. Nouveau champ de config : `branche_base`.
- **Amendement d'une tâche déjà fusionnée** : il est écarté et consigné en angle mort, et le run continue. C'est le cas d'un arbitrage tranché après que sa tâche a tourné, ou, en autonome, d'une tâche d'une autre phase. Avant, le scribe le refusait et le run s'arrêtait.
- **Reprise d'une tâche** : une seule règle, dans le checkout principal comme en worktree. Le worker reprend la branche la plus récente, ou en crée une nouvelle `tache/<id>-r<n>` si un worktree la tient encore, et rend son nom exact. Avant, une reprise dans le checkout principal échouait sur une branche tenue par un worktree.
- **Parallélisme de 1** : plus de worktree, donc plus de réinstallation des dépendances pour rien.
- **Erreur du workflow pendant une tâche** : sa raison arrive dans `blocage`.
- **`arbitrages_appliques`** : des objets `{ tache, titre, option }` au lieu de `tache/option`, ambigu ; un arbitrage appliqué avec des refus s'annonce « appliqué en partie ».
- **plan-lint** : une virgule entre guillemets ne coupe plus un élément de liste courte ; « 1 tâche » au singulier.
- **Skills** :
  - `/orchestre:installer` écrit les réglages après accord, ne retire jamais l'ancienne installation pendant un run, et reconnaît tous ses fichiers ;
  - `/orchestre:preparer` n'ouvre ni `.env` ni dump, et ne lance les tests que s'ils ne touchent ni base partagée ni données réelles.
- **Tests** : 47 scénarios simulés, dont 10 nouveaux pour le plugin et les corrections ; 9 cas de plan-lint versionnés (`tests/plan-lint.test.mjs`) ; 11 mutations, une par correction, toutes détectées ; un dépôt jouet pour un essai réel (`tests/depot-jouet.sh`).
- Vérifié : `claude plugin validate` du plugin et de la marketplace, installation depuis la marketplace, inventaire (3 skills, 8 agents) ; sur un plugin de test, workflow de plugin appelé par son nom, agent du plugin résolu depuis `agent({ agentType: '<plugin>:<agent>' })`, `${CLAUDE_PLUGIN_ROOT}` substitué dans le corps d'un agent et d'une skill. Pas encore de run complet sous forme de plugin.

## 0.5.0 — 29/09/2026 : après la phase 4

- Écarts sensibles (données, base, prod, secret) majeurs d'office ; sans point de décision, arrêt pour un humain.
- Cohérence des décisions d'office : une option qui cite une tâche que rien ne crée n'est pas appliquée et le run s'arrête ; le scribe vérifie les fichiers cités. plan-lint rend `tous` et `phase_max`.
- Statut `besoin-humain` : une tâche en attente d'un humain ne repart qu'avec `args.relancer`.
- Données réelles : aucun agent n'ouvre, ne restaure ni ne copie de données de production ou personnelles réelles ; un test ne modifie pas une base partagée.
- Textes vrais : l'évaluateur vérifie commentaires, DECISIONS et procédures.
- Convergence : en dernière phase, les points qui ne protègent pas le déploiement deviennent des tickets.
- Qualité d'abord : évaluateur et replanificateur sur opus, vérificateur et scribe sur sonnet.
- 37 scénarios simulés, 25 mutations détectées.

## 0.4.0 — 28/09/2026 : après la phase 2

- Points à trancher avec options et actions prêtes à appliquer ; en mode autonome, l'option recommandée est prise d'office.
- Garde-fous : point humain, coupe-circuit (`decisions_office_max`), compte rendu obligatoire du scribe, plan-lint après chaque création ou amendement.
- Arbitrages de l'utilisateur appliqués par le scribe (`args.arbitrages`), statut `à-relancer`.
- worker-isole installe les dépendances dans son worktree.

## 0.3.0 — 28/09/2026 : après les évaluations de T00

- Le vérificateur rend code de sortie et extrait de chaque commande, que l'évaluateur reçoit comme preuves ; le rapport du worker est un livrable, pas une preuve.
- Refus consignés (`refus · mineur`) ; critères non vérifiables notés en angle mort au lieu d'un KO.

## 0.2.0 — 28/09/2026 : après la phase 1

- Relance tolérée des tests instables, raison exacte des blocages, reprise de la branche d'une tâche relancée, retour du scribe sur la branche d'intégration, correction d'une tâche bloquée depuis la session pilote.

## 0.1.0 — 27/09/2026

- Premier workflow `executer-phase` : un run par phase, worktrees pour les tâches parallèles, `effort` transmis, plan-lint `--integration`.

## Annexe : historique du plugin orchestre-suivi, fusionné en 0.9.0

Versions publiées du mod quand il était un plugin à part, recopiées sans changement, titres décalés d'un niveau.

### orchestre-suivi 0.2.0 — 09/10/2026 : couleurs, animation et `/suivi demo`

0.1.0 a été publiée sans être vue en réel ; cette version ajoute ce qu'il faut pour la voir dans n'importe quelle session.

- Bandeau au-dessus du prompt pendant un run : phases, barre d'avancement, tâche et étape en cours, relectures, tâches qui attendent, durée du run, dernière nouvelle ; à la fin du run, son statut, jusqu'à « Masquer » (touche 0) ou au run suivant. Il tient dans la largeur de la bande : l'aide, la nouvelle, le détail de l'étape, puis les libellés, la barre, la durée et le numéro du run partent tour à tour.
- En couleurs et animé, d'après la maquette validée le 08/10 (couleurs du thème de la personne) :
  - barre par statut : une ou plusieurs cases par tâche, ou en proportion sur un gros plan, vertes quand elles sont fusionnées, bleues quand elles sont en cours (elles pulsent), ambre quand elles attendent un humain, rouges quand elles sont bloquées ou en échec, grises sinon ; dans le panneau et le Bilan, une case ■ par tâche de chaque phase ;
  - phases en points (● faite, ◉ celle du run, ○ à venir), ou « phase 3/27 » au-delà de 10 phases ;
  - roue qui tourne en tête du bandeau et ◐◓◑◒ pour les tâches en cours, avec leur chrono ; redessin toutes les 150 ms pendant un run actif et tant qu'une nouvelle a moins de 10 s, toutes les 30 s pour un run sans nouvelles, rien sinon ;
  - dernière nouvelle au bout du bandeau (« ✓ T01 fusionnée », « ⚑ T03 attend un humain », « ▶ run 2 lancé ») : la plus importante de la dernière écriture, vive 5 s puis estompée jusqu'à 10 s ; « Dernières nouvelles » au bas de l'onglet Tâches ;
  - pastilles sur fond coloré : « ⚠ à toi » en ambre, l'onglet ouvert, une tâche tout juste fusionnée (« fusionnée » en vert, 5 s) ; une couleur par étape (réalisation, vérification, évaluation, correction, fusion).
- Mode démo : `/suivi demo`, dans n'importe quelle session, joue en mémoire deux runs d'un plan fictif (`site-vitrine`, 5 tâches, 2 phases) en un peu plus d'une minute : bandeau marqué DÉMO, notifications, arrêt sur un arbitrage avec une pause de 12 s, reprise, fin. Rien n'est lu ni écrit dans le dépôt pendant la démo ; le vrai suivi reprend une minute après le dernier pas, ou à `/suivi auto`. Un « Masquer » de la démo ne vaut pas pour les vrais runs ; une démo figée par un rechargement du mod s'efface.
- Les documents de la démo suivent le schéma du contrat (vérifié par `suivi.mjs valider` à chaque pas), et `tests/demo-suivi.mjs` joue le même scénario avec le vrai `suivi.mjs` : les tests vérifient les mêmes notifications et le même journal, entrée pour entrée.
- Le mode démo a remplacé `tests/demo-suivi.mjs` comme façon de voir le mod ; le script reste pour les tests.
- Tests : 18 cas du modèle sur des `suivi.json` écrits par le vrai `suivi.mjs`, dont `/suivi demo` comparée au vrai `suivi.mjs` (`npm test`) ; 12 tests sous le moteur (`claude plugin test`), sur le terminal et le bureau, dont `/clear` simulé par un `$.state` tenu par le test, l'animation sous une horloge simulée et la démo de bout en bout ; 65 mutations du modèle, de la démo et des hooks, rejouées sur le code final, toutes détectées. Vérifié avec le kit de test de Claude Code 2.1.294.

#### Pas encore vérifié en réel

- Le chargement du mod sur le Mac (Claude Code 2.1.287 ou plus attendu ; `/plugin` doit le nommer parmi les mods actifs).
- Le dessin réel du bandeau, du spinner et du panneau, couleurs et animation comprises (le kit de test valide les arbres, pas le rendu) : `/suivi demo` sert à le vérifier. Le coût d'un redessin toutes les 150 ms pendant un run est une donnée à collecter.
- Le coût d'une relecture toutes les 2 s sur un gros `suivi.json` (au-delà de 4 Mio, `$.fs.read` refuse et l'affichage garde la lecture précédente).

### orchestre-suivi 0.1.0 — 08/10/2026 : premier mod de suivi

Le mod suit un run du plugin `orchestre` (0.8 ou plus) dans la session pilote, sous Claude Code 2.1.287 ou plus (version à partir de laquelle les mods sont actifs par défaut, d'après la doc des mods), d'après les maquettes validées (bandeau, panneau, relectures, bilan). Il lit `plans/<nom>/suivi.json` au format `orchestre-suivi/1`, écrit par `scripts/suivi.mjs` d'orchestre, et n'écrit rien dans le dépôt.

- Plan suivi : celui de `/suivi plans/<nom>`, sinon le `suivi.json` écrit en dernier dans `plans/` (`/suivi auto` y revient). Le dossier `plans/` est cherché dans le dossier de la session et ses parents. Relecture toutes les 2 s, seulement si le fichier a changé.
- Bandeau au-dessus du prompt pendant un run : phase, barre d'avancement, tâches en cours, relectures, tâches qui attendent, durée du run ; à la fin du run, son statut, jusqu'à « Masquer » (touche 0) ou au run suivant. Il tient dans la largeur de la bande : l'aide, puis les libellés, la barre, la durée et le numéro du run partent tour à tour.
- Spinner : la tâche et l'étape en cours, et le nombre de tâches qui tournent.
- `/suivi` répond même pendant un tour : un panneau à quatre onglets (Tâches, À relire, Journal, Bilan ; touches t, r, j, b), ou le même état en texte avec `/suivi texte` ou là où un panneau ne se place pas. Le Bilan propose « Préparer la PR dans le prompt » (touche p) : un brouillon avec les relectures, les décisions d'office et ce qui attend, jamais envoyé.
- Notifications : run lancé ou arrêté, phase terminée, tâche qui attend un humain, bloquée ou en échec, nouvelle relecture, point d'arrêt.
- Choix faits faute de donnée dans suivi.json : pas de titre de phase (« Phase N ») ; les « écarts conservés » des maquettes deviennent le nombre d'entrées majeures de HANDOFF.md par type ; les heures sont des âges (« il y a 12 min »), le fuseau du mod n'étant pas vérifié.
- Suivi des sessions : une session interactive, ou hébergée par l'app de bureau (lecture au `session.attach` quand elle démarre sans surface) ; un `claude -p` ne lit rien.
- Pendant un run, le bandeau se redessine toutes les 30 s même sans nouvelle écriture de `suivi.json` : la durée avance. Un run resté « en-cours » sans écriture depuis 45 min est montré « ◌ sans nouvelles depuis … » (session fermée en plein run), sans tâche en cours ni suffixe au spinner.
- Une notification par tâche pour ses relectures (« ⚑ T02 : 2 relectures avant la PR ») ; le point d'arrêt noté par le scribe à la clôture est signalé quand la fin du run en fait un arrêt ; une phase dont toutes les tâches sont annulées n'est plus comptée ; le brouillon de PR s'ajoute à ce qui est déjà tapé dans le prompt.
- Relu par un agent avant livraison : ces neuf défauts relevés, tous corrigés.
- Trouvés en jouant la démo (`tests/demo-suivi.mjs`), corrigés : un run en mode auto montrait encore sa phase de départ en phase 2 (le bandeau suit maintenant la plus haute phase des tâches que le run a démarrées ou closes, et la fin de run dit « phases 1 à 2 ») ; la durée d'une phase ne comptait que les runs partis de cette phase (elle va maintenant, dans chaque run, du premier démarrage au dernier achèvement de ses tâches) ; une tâche dont le run venait de trancher le point, ou qu'il avait relancée, restait « à toi ».
- Aligné sur la doc des mods (code.claude.com/docs/en/plugins/mods, pages interface, référence, API, tests et dépannage), lue en entier :
  - la bande au-dessus du prompt est partagée : ce que les mods suivants y dessinent reste affiché sous le bandeau ;
  - « Masquer » a la touche 0, qui marche aussi tapée seule dans un prompt vide, sans focus sur la bande ;
  - `/suivi` est enregistrée en dernier, dans un try/catch : un nom déjà pris ne bloque plus la lecture ni le bandeau, et une notification le dit ;
  - le bandeau tient dans `bodyColumns`, la place du bouton « Masquer » comprise ;
  - après `/clear`, `/resume` ou `/branch`, qui remettent `$.state` à zéro sans relancer `session.start` : le plan choisi par `/suivi plans/<nom>` et le « Masquer » reviennent, et `suivi.json` est relu tout de suite (`classic.SessionStart`) ;
  - Échap ferme le panneau ; les notifications qui demandent quelqu'un (attend un humain, bloquée, en échec, run arrêté ou en erreur) restent 15 s au lieu de 4.
- Démo : `node tests/demo-suivi.mjs <dossier>` crée un dépôt jouet et y joue deux runs avec le vrai `suivi.mjs`, sans agent ni modèle ; après chaque pas, elle affiche ce que le mod doit montrer, calculé par son modèle.
- Tests : 14 cas du modèle sur des `suivi.json` écrits par le vrai `suivi.mjs`, dont la démo jouée sans pause (`npm test`) ; 7 tests sous le moteur (`claude plugin test`), sur le terminal et le bureau, dont `/clear` simulé par un `$.state` tenu par le test ; 34 mutations du modèle et des hooks, rejouées sur le code final, toutes détectées. Vérifié avec le kit de test de Claude Code 2.1.294.

#### Pas encore vérifié en réel

- Le chargement du mod sur le Mac (Claude Code 2.1.287 ou plus attendu ; `/plugin` doit le nommer parmi les mods actifs).
- Le dessin réel du bandeau, du spinner et du panneau (le kit de test valide les arbres, pas le rendu) : la démo sert à le vérifier.
- Le coût d'une relecture toutes les 2 s sur un gros `suivi.json` (au-delà de 4 Mio, `$.fs.read` refuse et l'affichage garde la lecture précédente).
