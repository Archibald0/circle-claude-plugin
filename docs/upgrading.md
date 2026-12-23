# Upgrading orchestre

Update the plugin between two runs, never during one: `/plugin marketplace update circle`, then `/reload-plugins` ([Update](reference.md#update)). Version history: [`CHANGELOG.md`](../CHANGELOG.md). Back to the [README](../README.md).

## From 1.0.0 to 1.1.0

`progress.json` stays `orchestre-progress/4` and `usage.json` stays `orchestre-usage/1`; the format of the plans gains one optional key, `real_data` in `orchestre.config.json`, so a plan written for 1.0.0 runs as it is. 1.1.0 changes the scripts, the workflow, the agents, the skills, the guard of the mod and the settings template. Going back to 1.0.0 is supported: you lose the changes below, and item 5 says what to expect. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Accept the new settings rules. The settings template gains ten rules of `deny`: `git send-pack`, `git subtree push`, `git http-push`, `gh repo sync`, and `gh api` with a write method in capitals (`gh api *-X P*`, `gh api *-X D*`, and the same after `--method ` and `--method=`). `/orchestre:run` offers them at its pre-flight, or run `settings.mjs apply`; `/orchestre:install` writes them in a new project. The globs leave out the forms that may be reads (`gh api -X GET search/issues -f q=…`): during a run, the real-time guard refuses the other `gh api` requests that are not a GET.
2. The commands of the agents and of the pilot carry their data without a curly brace: one line per value, `<path> <value>`, in a heredoc whose delimiter is quoted, where 1.0.0 wrote a JSON object. Nothing to change in a plan. `progress.mjs` and `usage.mjs` still read a JSON object on standard input and in `--json`, and the `/progress` pane still passes JSON. Claude Code's permission check can now check these commands. In the manual permission mode, a run of a plan of one task (Claude Code 2.1.355, the live check of 1.1.0) went to the end with 8 permission prompts, against about 30 at the acceptance of 0.29.0 (Claude Code 2.1.351): every progress command of the agents ran in its 1.1.0 form, and the command behind each prompt was not noted; the likely ones are combined commands that no rule of the settings allows whole (`git switch … && git merge …`).
3. The step of a fix carries the number and the natures of the gaps and, for a rejection by the challenge, the mutation in 200 characters at most, not the gaps themselves; the close records the whole gaps as before. A close too long for one command is sent in parts of 3,000 characters at most, each with its own digest. The parts are kept next to `progress.json`, outside git (`.progress.part.*.tmp`), and nothing is written to the plan until the last one matches; a run start discards the parts of an earlier run. `progress.mjs close-plan` and `reopen-plan` work on a folder with `progress.json` and no `tasks/`, and an automatic decision that amends a task may cite the files that task creates.
4. During a run, the real-time guard refuses to the subagents, besides `git push` and `gh pr merge`, `git send-pack`, `git subtree push`, `git http-push`, `gh repo sync` and every `gh api` request that is not a GET (a method other than GET, a field or an input with no `-X GET`, every `gh api graphql` call). It refuses fail closed a `git subtree` command, or an option before it, that an expansion builds (`git subtree -$o lib push`: it may be `-P`), and every `gh api` call in which a word between `gh` and `api`, or after `api` (the endpoint, an option or its value), holds `$` or a backquote, quoted or not, even when it would be a GET (`gh api repos/$o`, `gh api "repos/$owner/pulls"`, `gh api repos/o/r/pulls -H "$t"`, `gh -R "$r" api repos/o/r`): unquoted, the expansion may add `-X PUT`, and the guard cannot tell a quoted one from it. The guard reads an unquoted brace expansion both as bash and zsh expand it and as a shell that does not expand it, such as dash, and refuses the command when either reading gives one it refuses (`git {push,origin}` and `git -C {a,status} push` are refused, `git add src/{a,b}.ts` passes). It also reads the braces of a zsh group stuck to its command (`{git push}`) and the prefixes only zsh reads (`noglob`, `nocorrect`, `-`, `=git`). A brace expansion it does not expand (a sequence such as `{1..3}`, an expansion inside another, one over a size limit, an empty alternative, braces that do not pair) is refused, fail closed, where it may change the verb of a git or gh command, and in any word of `gh api`. During a run, an agent's `gh api` call with a variable in any word, before `api` too, is refused: write the value literally, in the `verification` commands of your tasks too, since an agent runs them. Still passing: `curl` and the other HTTP clients, a `gh` alias, and the other `gh` commands that write to the remote.
5. Going back to 1.0.0. A run of 1.0.0 does not read the parts of a close that 1.1.0 left: they are ignored, and can be deleted (`.progress.part.*.tmp` next to `progress.json`). Its agents get the JSON form of the commands back, so the manual permission mode asks for each of them again. A `progress.json` written in the middle of a run by 1.1.0 holds, in the rejections of a task, the short fields of a fix step (`count`, `natures`, `mutation`) that 1.0.0 refuses (`field unknown`): go back after the run has ended. These fields also stay after a run that ended with a task interrupted during a fix, and 1.0.0 then refuses every write of the plan, the start of a run included: before going back, start that task again, or close it, with 1.1.0. The new `deny` rules stay in your settings until you remove them. The harness notes of the clerk, the plan reader, the scribe and the replanner, and the notes in English by default, are lost.
6. The skills and the agents are trimmed without a change of rule: the recovery cases of `/orchestre:run` are in `skills/run/recovery.md` and the migration of a plan of 0.11 in `skills/run/legacy-0.11.md`. A plan written before 1.1.0 runs as it is; its long launch prompts still work.
7. To have the guard refuse the commands of the agents that name real data, add `real_data` to the plan's `orchestre.config.json`, a list of names (a production host, a database, a dump file), and commit it between two runs. 1.0.0 ignores the key.
8. The harness notes of the clerk carry the call they come from (`clerk:start`, `clerk:challenge`, `clerk:wait`, `clerk:apply`, `clerk:run-end`), and `usage.json` the role, the parent and the effort of each agent. The files of a manual install of v0.5 are now named by `settings.mjs check`, as a warning, instead of the pre-flight of `/orchestre:run`.

## From 0.25.1 to 1.0.0

If you skip 0.26.0 to 0.29.0, nothing to migrate: `progress.json` stays `orchestre-progress/4`, `usage.json` stays `orchestre-usage/1` (new kinds of records from 0.28.0, read as is), and the format of the plans (the frontmatter of a task, `orchestre.config.json`) is unchanged; a plan written for 0.25.1 runs as it is, and a task may still carry `context_budget` and `max_turns`, which no script reads any more. Going back is supported one version at a time, each section below says what you lose. Update between two runs as above, then accept the settings `/orchestre:run` offers: the rule for `usage.mjs` is new since 0.27.0 (no rule of the settings changes in 1.0.0).

1. [0.25.1 to 0.26.0](#from-0251-to-0260): folded auto-decisions, the compact Detail card, the end-of-plan summary, the version in the header, and the mode and the parallelism announced from the configuration (change them as that section says).
2. [0.26.0 to 0.27.0](#from-0260-to-0270): the measures file `usage.json`, the sign of life, the cost line, the benchmark plan. A silence caused by a long command shows as `silent N min`.
3. [0.27.0 to 0.28.0](#from-0270-to-0280): notification outside Claude Code and three rows of the mod in `/config`, the launch card, the run receipt, the VS Code extension without keys, the harness notes.
4. [0.28.0 to 0.29.0](#from-0280-to-0290): a cheaper text-only rejection, the targeted reads, the challenger that stops at the first detection, the real-time guard, the launch card order.
5. 0.29.0 to 1.0.0: the sign of life shows no sign under 2 minutes and `quiet N min` from 2 minutes; the pilot runs its commands one per call; a challenge pass leaves its mutations under the task's section of `HANDOFF.md`; `npm run validate` prints no type warning. A run needs the auto permission mode: in the manual one, each progress command of the agents asks for permission. The Known limits of the real-time guard now name the remote writes that nothing in orchestre refuses. Neither the guard nor the `deny` rules of the settings refuse a merge through the GitHub API (`gh api … pulls/<n>/merge`, a GraphQL `mergePullRequest`), `gh repo sync <repo>`, `git send-pack`, `git subtree push`, `git http-push`, or an HTTP client such as `curl`: for these writes to the remote, only Claude Code's permission mode stands, and what its auto mode does with them has not been checked. Going back to 0.29.0 is supported: you lose the `quiet N min` sign of life, the pilot's one command per call, the record of a challenge pass, the corrections of the agents' texts and of the Batch column listed under Agents in the 1.0.0 section of `CHANGELOG.md`, and the `npm run validate` without an `error TS` line, and nothing else.

## From 0.28.0 to 0.29.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format; `usage.json` stays `orchestre-usage/1`. No key is added to a task or to `orchestre.config.json`, and no setting of the repository changes (there is no `verification_timeout`: its task was not delivered). Going back to 0.28.0 is supported: you lose the cheaper text-only rejection, the targeted reads, the challenger that stops at the first detection, the real-time guard and the launch card order, and nothing else. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate. A plan written before 0.29.0 runs as it is; a launch prompt that says to read `DISCOVERY.md` first is read as the targeted reading.
2. A rejection by the evaluation whose gaps are all `[text]` gets no model choice: its fix runs on the task's model and at the task's effort (sonnet for a task without `model`, not along the `escalation` ladder), and the evaluator checks the diff of the fix instead of judging everything again when it touches only comments, docs or texts. The measure `model-choice-call` records `skipped: text-only rejection` for a task on haiku or sonnet only.
3. The worker and the replanner search `DISCOVERY.md` and `HANDOFF.md` instead of reading them whole, and the challenger stops at the first verification command that detects a mutation.
4. During a run, the `/progress` mod refuses to any subagent of the session (a call that carries an `agentId`), not only the agents of the workflow, `git push` in its forms and `gh pr merge`, as a shell reads them, and a git or gh verb an expansion builds. It refuses only those commands: reading `.env` files stays refused by the `Read(...)` rules of the settings alone. It does not see a push or a merge in a script file or a program (node, python…), in a script a shell reads from its input (a heredoc, a here-string, a pipe), behind a program built by an expansion (`$x push`; a git or gh verb built by one is refused), behind a program that runs its arguments and that the guard does not unwrap (`find -exec`, `watch`…), through a git alias from a config file, from `GIT_CONFIG_*` variables or through another alias, or through a `gh` alias, nor during a run of a plan other than the one the mod follows. There the `deny` rules of the settings stay the guard. A run left `in-progress` by a crash keeps the agents' pushes refused until the run is closed.
5. The launch card offers the mode and the parallelism of the last run before those of `orchestre.config.json`.

## From 0.27.0 to 0.28.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format. `plans/<name>/usage.json` stays in format `orchestre-usage/1` and gains the record kinds `harness` and `receipt`; a `usage.json` written by 0.27.0 is read as is, its runs without these keys read as `harness: []` and `receipt: null`. Going back to 0.27.0 is supported: it keeps the new keys of a `usage.json` that holds them and ignores them, but its `usage.mjs` refuses a record of the kind `harness` or `receipt`, so you lose the receipt, the harness notes, the notification outside Claude Code, the three settings of the mod, the launch card and the arguments `--mode` and `--parallelism` of `/orchestre:run`. The 0.27.0 pane keeps drawing in the VS Code extension, but without the hidden key reminders, the clickable lines and the cut of a toast to 500 characters and of the status line to 200. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate. A plan written before 0.28.0 runs as it is. The settings of the repository need no change: `usage.mjs` already has its rule since 0.27.0.
2. The mod has three settings, `sound`, `notify` and `openPane`, as rows of `/config` where the host shows them. When the notification is sent, neither the toast nor the sound plays. Once `/progress sound` has been used, the sound it keeps wins over the `/config` row. In the VS Code extension the mod has no `/config` row: change its settings from the terminal.
3. The run card offers `[ ▶ Run phase N ]` with the mode and the parallelism as buttons; a click runs `/orchestre:run plans/<name> --resume --mode <m> --parallelism <n>`, and where Claude Code refuses it, the command goes into the prompt. While Claude is in a turn of the main conversation, the card does not offer `[ ▶ Run phase N ]` and says why, and a click on a card drawn before that turn puts the command in the prompt: nothing runs. A sent command whose turn ends without a new run gives `[ ▶ Run phase N ]` back. `[ Resume command in the prompt ]` is now `[ Command in the prompt ]`. `/orchestre:run` takes `--mode` and `--parallelism`.
4. The pilot pours the measures and the harness notes under the `run` of the workflow's report, which the plan reader copies from the line `progress.mjs run-start` printed; a report without `run` pours nothing. The pour prints a second line on the run receipt (`placed`, `not placed` or `none recorded`).
5. At the end of a run, `/progress` places a receipt in the conversation, in the session that ran the agents; there is none for a pilot started with `claude --bg`, on a Claude Code without turn and tool events, or in the VS Code extension. In the VS Code extension, the pane draws without keyboard shortcuts, with clickable lines, and cuts a toast to 500 characters and the status line to 200.
6. 0.28.0 dropped the fallback of the sign of life on the age of the last step of `progress.json` that 0.27.0 had: without the hooks, or before an event has tied an agent to the task, a task shows no sign of life, as in 0.26.0.

## From 0.26.0 to 0.27.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format. A new file, `plans/<name>/usage.json` (format `orchestre-usage/1`), holds the measures of a plan; it lives outside git, next to `progress.json`, and 0.26.0 ignores it, so going back to 0.26.0 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate. A plan written before 0.27.0 runs as it is; its first run of 0.27.0 creates `usage.json`.
2. `scripts/usage.mjs` is a new script, with its own permission rule. On an existing install, `settings.mjs check` reports that rule as missing until `settings.mjs apply`: accept the settings that the next `/orchestre:install`, `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run` offers, before the run. Without the rule, the pour of the measures of the workflow depends on a permission prompt; if the pour fails, the pilot says so in one line and the result of the run stands.
3. In the `/progress` pane, a task in progress ends its line with a sign of life (`active 0:12`, then `silent N min` and one notification after 10 minutes without activity), the run card has a `cost` line, and a reached usage limit has its own `limit` line. The summary of a finished plan has a `tokens` line. These measures need the hooks of the mod: without them, nothing is counted, and the sign of life falls back on the age of the last step of `progress.json`, without a notification.
4. To replay the same work and compare runs, `sh tests/toy-repo.sh <folder> --benchmark` lays down the plan `plans/bench` ([`reference.md`](reference.md#replay-the-benchmark-plan)).

## From 0.25.1 to 0.26.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: a task that still carries `context_budget` or `max_turns` stays valid, without a warning. 0.26.0 changes the pane, the skills `prepare` and `run` and the text of the fix prompt, so going back to 0.25.1 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate. A plan written before 0.26.0 runs as it is.
2. A plan whose `orchestre.config.json` already gives both `default_mode` (`auto`, `deviation` or `phase`) and `max_parallelism`, as the template of `/orchestre:prepare` writes them, is announced from the first `/orchestre:run` after the update: one line, no question. Check those two keys before that run. To change them, edit `default_mode` and `max_parallelism` in `orchestre.config.json` and commit the file on the integration branch between two runs, or ask for another mode and the pilot edits and commits it; a run already launched is not interrupted, and the change holds from the next `/orchestre:run`. To be asked again, leave out one of the two keys and commit the config on the integration branch.
3. In the `/progress` pane, two or more open auto-decisions now fold into one line (`[ Show the N ]` unfolds them), and the Detail card is compact (`[ more ]` shows it whole). An auto-decision whose next phase has started shows `overdue`, in the pane, in `/orchestre:status` and in `progress.mjs status`.

## From 0.25.0 to 0.25.1

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.25.1 changes no behavior (only a comment of `plan-lint`, `docs/reference.md` and the tests), so going back to 0.25.0 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate or to add.
2. A `maxEffortLevel` in any of your settings files, not only in managed settings, caps the effort of the agents: the lowest one applies.

## From 0.24.0 to 0.25.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.25.0 changes one script (`plan-lint`), the workflow, the agents and the skills `prepare`, `run` and `ready`, so going back to 0.24.0 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. `plan-lint` now refuses an unknown `effort` in a task: an unknown value (other than `low`, `medium`, `high`, `xhigh` or `max`) is an error that names the task and the value, and a value that is not a single name (a list, for example) is an error that names the task and the accepted values. A plan that carries one must be fixed before the next run. `effort: max` on a task still to do is only a warning; a task without `effort` stays valid.
2. Each agent of the table in [`reference.md`](reference.md#what-a-run-does) runs at the effort the workflow passes at its call, not at the effort of the pilot session: the worker at the task's effort, a fix at the effort of item 3, and the model choice of a fix at `low`. The environment variable `CLAUDE_CODE_EFFORT_LEVEL`, when set, still comes before everything; `/orchestre:run` and `/orchestre:ready` report it.
3. For a task with a model other than opus or fable, a fix runs at the effort the replanner returns with its model: its answer is never `max` and is raised to the task's effort; when the answer is not valid, the fix runs at the task's effort. A task on opus or fable keeps its model and its effort, without a call. A task without a model keeps the task's effort, without a call, while its model follows the `escalation` ladder (sonnet, then opus, by default). The task's effort is `high` when the task has none, and can be `max`.
4. `/orchestre:prepare` chooses the effort of a task along a grid and never writes `max`. Plans already written keep theirs.

## From 0.23.0 to 0.24.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.24.0 changes none of the scripts (only the workflow, the agents and the skills `prepare` and `run`), so going back to 0.23.0 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate or to add.
2. After a rejection, the fix is given the summaries of the earlier attempts, the files changed so far and the gaps of every earlier rejection, and is told not to undo what an earlier fix added. The evaluator is given the summary of every attempt and the gaps of its own earlier rejections.
3. Each gap of a rejection by the evaluation starts with its nature: `[code]`, `[test]`, `[text]`, `[report]`, or `[other]`. Read it in `progress.json` (`rejections`) and in the `rejection` entries of `HANDOFF.md`; the gaps of the last rejection of a blocked task are in its blocker. The count per nature is in the log of the workflow, in `/workflows`.
4. `/orchestre:prepare` writes no criterion on the content of the worker's report any more, except for a task whose deliverable is the report itself (read-only global review, measure, probe). Plans already written keep theirs: the evaluator still accepts a proof of type `report`.

## From 0.22.3 to 0.23.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.23.0 changes none of the scripts (only the workflow, the agents, the skills `run` and `done`, and two prompts of the `/progress` pane), so going back to 0.22.3 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate or to add. The reviews already open in your plans stay as they are: close the ones that ask nothing of you with `/orchestre:done plans/<name>`.
2. Fewer reviews in "Your turn". A review a worker asks for is now sorted by the replanner: it stays a review only if you must do it yourself before the PR (a file or a command forbidden to the agents, a manual action outside the repository). The others become entries of HANDOFF.md, or an issue when they are major.
3. "Your turn" follows the conversation. Tell Claude that a review, an auto-decision or a prerequisite is dealt with: it records it at once, without `/orchestre:done` typed by you. It closes nothing you did not name.
4. The questions on an issue are written in plain words: what the application does, the risk, the effect of each option, without task ids nor code names.

## From 0.22.2 to 0.22.3

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.3 changes only the description of `/orchestre:prepare`, so going back to 0.22.2 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate or to add.
2. Claude starts `/orchestre:prepare` without the command only when the user names orchestre. To prepare a plan, type the command, or name orchestre in the request.

## From 0.22.1 to 0.22.2

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.2 changes none of the scripts (only the workflow) and adds no field to `progress.json`, so a file that 0.22.2 wrote is read as it is by 0.22.1 (and by 0.22.0, with its false stop, below). Going back to 0.22.1 is supported. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate or to add.
2. The step of a fix carries the gaps of its rejection whole, so a worker no longer has a cut gap to complete in its progress command.
3. After a circuit breaker, the detail of a task whose integrator gave no verdict says `without a merge verdict, which may have run: see merged_unclosed`.

## From 0.22.0 to 0.22.1

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.1 adds no field to `progress.json`, and a file that 0.22.1 wrote is read as it is by 0.22.0. Going back to 0.22.0 is supported, with its false stop: the clerk could drop the empty `waits` of the output of `close` and stop the run on `Progress of <id>: output of close not read`. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate or to add.
2. `/orchestre:run` also applies, at its end, the rulings and the prerequisites noted done after the last run, and when `progress.json` still marks a run `in-progress`, it asks whether that run is stopped and then runs `progress.mjs apply <plan> --run-stopped`: the rulings no longer land in the dead run.
3. A task whose integrator gave no verdict comes out in `merged_unclosed` with `merge: "unknown"` on any return, with or without the circuit breaker.
4. The challenger no longer rejects an equivalent mutation, and a pass that tried nothing is a blind spot. `progress.mjs close` always prints `waits`.

## From 0.21.0 to 0.22.0

`progress.json` stays `orchestre-progress/4` and the plans keep their format: 0.22.0 only adds optional fields (the step `challenge`, a rejection `by: challenge`, `applied_outside`, `runs[].applied_before`), and a task may carry the optional key `challenge: true`. 0.21.0 refuses a `progress.json` that holds one of these additions (`is not allowed` for the step or the rejection `challenge`, `field unknown` for `applied_outside` and `applied_before`), so going back to 0.21.0 is not supported: at most, delete the file, which is rebuilt from PROGRESS.md, HANDOFF.md and git, without its log and its pending rulings. Update between two runs, never during one, then `/reload-plugins`, or a new session.

1. Nothing to migrate: a plan without `challenge` behaves as in 0.21.0, with no challenger pass.
2. To use the challenger, add `challenge: true` to the frontmatter of the risky tasks of an existing plan (`/orchestre:ready` offers it), or let `/orchestre:prepare` mark them in a new plan. Each marked task costs a challenger pass (sonnet, 3 mutations at most) after each successful evaluation.
3. An `[ Undo ]` of the pane during a run no longer stops it: `apply` leaves out a ruling or a `did` withdrawn while it ran, with a log line.
4. `/orchestre:run` lists, at its pre-flight, the rulings and the prerequisites noted outside a run, and offers to withdraw them before it applies them; the rulings applied there are recorded in the run that starts next.

## From 0.20.0 to 0.21.0

`progress.json` stays `orchestre-progress/4`: 0.21.0 only adds optional fields, and the plans keep their format. After the update, `/reload-plugins`, or a new session. Update between two runs, never during one.

1. 0.21.0 reads a `progress.json` that 0.20.0 wrote, as it is. 0.20.0 refuses, with `field unknown`, a `progress.json` that 0.21.0 has written, so going back to 0.20.0 is not supported: at most, delete the file, which is rebuilt from PROGRESS.md, HANDOFF.md and git, without its log and its pending rulings.
2. `orchestre.config.json` accepts `ruling_wait_minutes`, an integer from 0 to 60, 15 when absent: the deadline, counted from the close of the task that raised the issue, up to which a task, or a run in `deviation` mode, waits for the ruling. `0` keeps the behavior of 0.20.0. Nothing to add if 15 minutes suits you.
3. `/orchestre:run` applies at its pre-flight the rulings recorded and the prerequisites noted done outside a run; `/orchestre:ready` only reports them.
4. You can settle an issue during a run, from the `/progress` pane or with `rule`: the run applies the ruling itself and the task starts with the amendment. The pilot still touches neither the checkout nor git during a run.
5. In `deviation` mode, a major issue that is not human no longer stops the run at once: the run waits for the ruling, then stops as before if none comes.

## From 0.19.0 to 0.20.0

`progress.json` moves from `orchestre-progress/3` to `/4`; the plans and the settings keep their format. After the update, `/reload-plugins`, or a new session.

1. Before updating, settle the open issues of your plans. A `/3` file is read and converted at the first write of 0.20.0, and an issue left open in it no longer has its actions: it can only be settled by a free-text answer. An issue you settle before the update, in 0.19.0, is applied by that version as before, with one limit: only the next 0.19.0 run applies a ruling settled on 0.19.0, at its start. When that next run is on 0.20.0, the ruling is never applied: write the actions of the chosen option by hand (the entry `decision · major · <title>: option <id> settled by the user — <description>` under `## <task>` of HANDOFF.md, the amendments of the tasks not started), mark the issue settled with 0.19's `progress.mjs ruling` (`{ task, title, option }`), run plan-lint and commit, before the update; or leave it open and answer it with a text after the update.
2. Update between two runs, never during one. The first command that writes `progress.json` (`/orchestre:run`, a button of `/progress`) converts the file; `/orchestre:status` and the pane read both formats.
3. Answers are now recorded, not passed to the run: the pilot settles an issue with the question tool, then `progress.mjs rule` notes the answer in `progress.json`, and the next run applies it at its start (`progress.mjs apply`). `args.rulings` no longer exists. An answer not applied yet can be withdrawn with `progress.mjs unrule`. If you delete `progress.json` before it is applied, the answer is lost and the issue stays open.
4. A new file, `plans/<name>/ISSUES.json`, appears in the plan, tracked by git: commit it with the plan. Do not edit it by hand.
5. A task a ruling adds that shares files with another task of its phase gets a dependency on it automatically, where 0.19 stopped the run.

## From 0.18.2 to 0.19.0

Nothing to migrate: plans, `progress.json` and the settings keep their format. After the update, `/reload-plugins`, or a new session; the next `/orchestre:ready` or `/orchestre:run` offers the rules of the new version if `settings.mjs check` finds any missing (they name the version of the plugin). No plan to convert.

1. `/orchestre:run` and `/orchestre:ready` print the free disk space (`worktrees.mjs space`), a warning that blocks nothing.
2. Agents that do not answer (login expired, usage limit) stop the run at once, status `error`; log in again and launch a new run. A task merged just before is listed with what its close did not record.
3. The verification checks the scope of each task branch, and the evaluator backs each criterion with a proof.
4. At the end of a run, `/orchestre:run` closes alone the duplicates and what has gone stale (`progress.mjs triage`), and offers you the rest.
5. "Your turn", the banner, the status line and `/orchestre:status` say when each item can be acted on. Reviews that quote the same first passage show as one.

## From 0.18.1 to 0.18.2

Nothing to do: plans, `progress.json` and the settings keep their format. The rules of two agents change (`clerk`, `isolated-worker`): after the update, `/reload-plugins`, or a new session.

1. A task that works in a worktree shows "in progress" as soon as it starts: the clerk notes its start from the main checkout, as it already notes the end of the run. Before, Claude Code's isolation guard refused that command to the isolated worker, and the banner and `/progress` showed the task as not started for the whole of its worker.
2. A review left in "Your turn" by an earlier run, such as "The isolation guard refused the progress command…", asks nothing of you: close it with `[ ✓ Done ]`.

## From 0.18.0 to 0.18.1

Nothing to do: plans, `progress.json` and the settings keep their format. The plan-reader now runs `plan-lint --reader`, which the rule `Bash(node <plugin>/scripts/plan-lint.mjs *)` already covers, and the workflow checks its copy against the digest that plan-lint prints. A copy that does not match twice stops the run in `error` before any task: launch a new run.

## From 0.17 to 0.18

Plans and `progress.json` keep their format. The settings and the plans that share ids change.

1. Settings: the next `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run`, or `/orchestre:install`, offers in one agreement to replace four rules of the template of 0.17 and to add the new denials:
   - `Bash(git -C * diff *)` and `Bash(git -C * log *)` go: a `*` before the subcommand also matched `-c`, which makes git run a program. The evaluator now reads the diff from the main checkout.
   - `Read(./.env)` and `Read(./.env.*)` become `Read(.env)` and `Read(.env.*)`, which match at any depth (`apps/api/.env` included); the exceptions of the templates follow them.
   - New denials: `git -c * push *`, `git --git-dir* push *`, `git --work-tree* push *` and `gh pr merge *`. Like the denial of `git push`, they also hold for your own sessions in the repository.
2. The workers no longer get the MCP tools of your session (`disallowedTools: mcp__*`).
3. A worktree with uncommitted work is no longer removed after the merge: it stays, and a review before the PR names it.
4. Two plans of a repository no longer share task ids. A plan that has never run is refused while a branch `task/<id>` of one of its ids exists; `/orchestre:ready` offers to give it a free prefix. A plan that has already run goes on as it is. New plans get a free prefix from `/orchestre:prepare`.
5. The repository is public, under `Archibald0/circle-claude-plugin`. If you declared the plugin for a team (`/orchestre:install --team`), run it once again: it rewrites the source of the marketplace in `.claude/settings.json` (the old name still redirects).

## From 0.16 to 0.17

Nothing to do: plans of 0.12 to 0.16 run as they are, and `progress.json` keeps its format (`orchestre-progress/3`), with two optional fields on the prerequisites, `evidence` and `how`.

1. In the `/progress` pane, the detail card of a line of "Your turn" opens on when and where to act ("when Before phase 3", "where This session once no run is going…"), in blue, then what the item is. The prompt of a review is no longer repeated under its text; a command still is (`› /orchestre:ready plans/<name>`).
2. A prerequisite shows its text (the Prerequisite column of PREREQUISITES.md, which the card left out), the tasks it holds back, its steps and its evidence (`check`).
3. Its steps come from a new section of PREREQUISITES.md, `## <ID> · how`, under the table (see the [format](../plugins/orchestre/skills/prepare/format.md)). `/orchestre:prepare` writes it for each open manual action or environment; for a plan prepared before, `plan-lint` warns about those that lack it, and `/orchestre:ready plans/<name>` offers to write them. Without it, the card shows the text only.

## From 0.15 to 0.16

Nothing to do: `progress.json` keeps its format (`orchestre-progress/3`), with two optional fields on the reviews and the auto-decisions, `ticket` and `label`.

1. In the `/progress` pane, the actions are buttons without a key. `1` to `9` only show a line of "Your turn" in the detail card; a second press closes it (it acted in 0.14 and 0.15). `d`, `c` and `p` are gone: `[ ✓ Done ]` in the detail card, `[ Resume command in the prompt ]` and `[ PR draft in the prompt ]` in the run card.
2. On a review or an auto-decision, `[ ✓ Done ]`, `[ → Ticket ]` and `[ ✎ Edit text ]` act at once, without a turn of Claude, and `[ Undo ]` cancels the last one. The mod runs `scripts/progress.mjs` for them ([The buttons of "Your turn"](reference.md#banner-pane-notifications)).
3. `/orchestre:done plans/<name>`, the plan alone, closes what is left in one answer; `/orchestre:done plans/<name> ticket …` moves an item to tickets.
4. The PR draft gives the reviews and the auto-decisions as task lists, those done ticked, and names the items moved to tickets.
5. 0.16.1: `[ Close the plan ]`, in the run card of a finished plan, makes it disappear from the display for good: no banner, no status line, the pane closed at the next prompt, nothing in the next sessions. `/progress plans/<name>` and `[ Reopen ]` bring it back; a run that starts opens it again. `progress.json` gets an optional `closed` date.

## From 0.13 to 0.15

Nothing to do: no format changes, plans of 0.12 to 0.14 run as they are.

1. 0.14.0: in the `/progress` pane, 1 to 9 (or a click) show the whole text of a line of "Your turn" in a detail card; a second press acts.
2. 0.15.0: fewer tasks, each for a reason. `/orchestre:prepare`, the replanner and the pilot only give a piece of work a task of its own for parallel work, a contract, a risk or its size; the pilot asks before writing several tasks on the same files.
3. 0.15.1: a review before the PR or an auto-decision can be marked done with `/orchestre:done` (or `d` in the detail card of `/progress`); it then leaves "Your turn". The command carries its own permission (`allowed-tools`): nothing to add to the settings.

## From 0.12 to 0.13

0.13.0 checks and writes the settings through one script, `scripts/settings.mjs`, and `/orchestre:prepare` installs orchestre when it is missing.

1. Update the plugin. In each repository, the next `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run` finds the rules of 0.12 (the path of the scripts contains the version) and offers to replace them, in one agreement. `/orchestre:install` does it too.
2. `autoContinueAtUsageLimit`, which 0.12 and earlier wrote into `.claude/settings.local.json`: the settings reference of Claude Code gives it the scope "User or managed", so it most likely has no effect there; it is on by default. The plugin no longer writes it, and leaves the old line in place.
3. The `/progress` pane opens by itself at the first run started in the session.
4. 0.13.1: in the pane, `y`, `r` and `t` no longer scroll to a card, and the line of keys at the top is gone (↑ ↓, Page Up and Page Down scroll the pane). `l` stays, in the log card, for the whole log.

## From 0.11 to 0.12

0.12.0 moves the whole plugin to English, plan and progress formats included.

1. Update the plugin. The next `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run`, or `/orchestre:install`, finds through `scripts/settings.mjs` the rules of 0.11 (`Workflow(orchestre:executer-phase)`, the `suivi.mjs` rule). It offers to replace them with those of this version (`Workflow(orchestre:run-phase)`, the `progress.mjs` rule), with the rules of the model that are missing, in one agreement.
2. The commands change names:

   | 0.11 | 0.12 |
   | :- | :- |
   | `/orchestre:installer [--equipe]` | `/orchestre:install [--team]` |
   | `/orchestre:preparer` | `/orchestre:prepare` |
   | `/orchestre:pret [--sans-repetition]` | `/orchestre:ready [--no-dry-run]` |
   | `/orchestre:lancer [--reprendre]` | `/orchestre:run [--resume]` |
   | `/orchestre:etat` | `/orchestre:status` |
   | `/suivi` (`texte`, `son`, `demo`, `auto`) | `/progress` (`text`, `sound`, `demo`, `auto`) |

3. Plans: the scripts of 0.12 refuse a plan in the French format of 0.11 (`taches/`, `SUIVI.md`, `PREREQUIS.md`, `suivi.json`). `/orchestre:ready` or `/orchestre:run` detect it at their pre-flight and show a preview of the migration (`scripts/migrate.mjs`). After your agreement, they migrate it and commit the plan folder alone on the integration branch (`orchestre: migrate plan <name> to the 0.12 format`).
   - Keys, values, file names and section titles move to English (`tasks/`, `PROGRESS.md`, `PREREQUISITES.md`, `progress.json`). The free text stays as written, and the plan gets `"language": "fr"`.
   - The migration refuses a plan folder with uncommitted changes, and a run still marked in progress unless you confirm it is stopped.
4. Git history is not rewritten: the branches `tache/<id>` and the commits "tâche <id> : " stay, and the scripts still read them. A task started in 0.11 and not merged is not taken back: it starts again from the integration branch on `task/<id>`, and the old branch stays in git, for reference. `/orchestre:status` keeps showing that task in progress as long as the old branch exists.
5. The mod: `/suivi` becomes `/progress`. In the pane, `y` goes to "Your turn", `r` to the run (it went to "À toi"), `t` to the tasks, `l` to the log (it resumed the run), `c` prepares the resume of the run; `1` to `9` and `p` are unchanged. It only reads `progress.json`; for a plan of 0.11 not migrated yet, a notification says how to migrate it. The sound setting is kept.

orchestre 0.11 does not read a migrated plan: once a plan is migrated, it runs with 0.12 or later. For a plan shared with others, update every clone before migrating it. In a clone that pulls the migrated plan, run `/orchestre:ready plans/<name>` once: it converts the `suivi.json` that clone keeps outside git, which `plan-lint` refuses next to `tasks/`.
