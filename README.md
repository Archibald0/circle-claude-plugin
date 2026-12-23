<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/readme-banner-dark.gif">
    <img src="brand/readme-banner-light.gif" width="552" height="128" alt="orchestre logo: a pixel-art music stand whose staff fills up with notes, next to the name orchestre">
  </picture>
</p>

<p align="center">
  <strong>Write the plan. orchestre plays it through.</strong><br>
  A plugin for Claude Code.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/orchestre-1.1.0-E8743B" alt="orchestre 1.1.0">
  <img src="https://img.shields.io/badge/Claude%20Code-%E2%89%A5%202.1.287-1F2340" alt="Claude Code 2.1.287 or later">
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A5%2018-1F2340" alt="Node.js 18 or later">
</p>

<p align="center">
  <a href="#use">Use</a> ·
  <a href="#why-orchestre">Why</a> ·
  <a href="#install">Install</a> ·
  <a href="#reference">Reference</a> ·
  <a href="docs/reference.md">Docs</a>
</p>

A long dev plan does not fit in one Claude Code session: the context fills up, and someone has to track what is done, what failed and what is left. orchestre splits the work into a plan of phases and tasks, and runs it with a team of agents. Each task is done on its own branch, in its own worktree when tasks run side by side, then verified, evaluated and merged into an integration branch, until that branch is ready for a pull request. You step in only when a decision is yours.

**Follow a long run without watching it.** A banner above the prompt shows the phase, the progress and the task in progress. `/progress` opens a pane: what waits for you comes first, each item with its buttons (review it with Claude, mark it done, move it to tickets, fix its text), then the run, the tasks as timelines and the log. A notification comes only when a task needs you or a run stops, and when you come back after a break, one says what changed. To see it without a run: `/progress demo`.

<p align="center">
  <img src="brand/screenshots/progress-panel.png" width="732" alt="The /progress pane between two phases: the card of what waits for you, with one prerequisite to settle now and the auto-decisions folded into one line with their buttons, the finished run with its phases, steps, cost and the button that launches the next phase, the tasks by phase, and the log">
  <br>
  <em>The <code>/progress</code> pane between two phases: what waits for you (one item now, the auto-decisions folded into one line), the finished run with the launch of the next phase, the tasks and the log.</em>
</p>

## Use

Once orchestre is [installed](#install), at the root of your repository, on its base branch, with no uncommitted change:

```
/orchestre:prepare <goal or existing plan>   # write the plan: phases, tasks, decisions
/orchestre:ready plans/<name>                # the day before: settings, prerequisites, dry run
/orchestre:run plans/<name>                  # in a new session: one run per phase, up to the PR
/orchestre:status                            # where the plan stands, even during a run
/progress                                    # the live pane: what waits for you
```

- `/orchestre:prepare` installs orchestre in the repository first if needed. It gives each task a model, and asks every open decision; you can defer some. Claude starts it without the command only when you name orchestre: "prepare an orchestre plan for…". The words orchestrator or agents alone do not start it.
- `/orchestre:run` announces the mode and the parallelism in one line, without asking, when `orchestre.config.json` gives both `default_mode` and `max_parallelism` (the template of `/orchestre:prepare` writes them). To change them, edit `default_mode` and `max_parallelism` in `orchestre.config.json` and commit the file on the integration branch between two runs, or ask for another mode and the pilot edits and commits it; a run already launched is not interrupted, and the change holds from the next `/orchestre:run`. Without these two keys, it asks the mode: stop at each phase (advised for a first plan), stop on a major deviation, or autonomous.
- At the end, `plan/<name>` is ready for a pull request. The summary lists the auto-decisions and the files to review, and `[ PR draft in the prompt ]` in `/progress` drafts the PR text, with the reviews as a task list. What is left in "Your turn" closes from the pane, or with `/orchestre:done plans/<name>` in one answer, and `[ Close the plan ]` makes the plan disappear from the display. Pushing, merging into `main` and deploying stay with you.

The path of each task during a run:

```mermaid
flowchart LR
    work["work<br/>on the task's model"] --> verif["verification<br/>commands replayed"]
    verif -- pass --> evaluation{"evaluation<br/>on opus"}
    evaluation -- pass --> challenge{"challenge<br/>only if challenge: true"}
    challenge -- pass --> merge["merge<br/>into the integration branch"]
    challenge -- mutation not detected --> fix
    merge --> pr(["ready for a pull request"])
    verif -- fail --> fix["fix<br/>never below the task's model"]
    evaluation -- gaps --> fix
    fix --> verif
```

After two fixes by default, a task still rejected stops as blocked, with the exact reason. Every option and key: [Reference](#reference).

## Why orchestre

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>Isolated work</strong><br>
      Each task has its own branch, <code>task/&lt;id&gt;</code>, and its own worktree when tasks run side by side. It is merged with <code>--no-ff</code> into <code>plan/&lt;name&gt;</code>. No agent is meant to push, merge into <code>main</code> or deploy. The settings deny <code>git push</code> in its usual forms, <code>git send-pack</code>, <code>git subtree push</code>, <code>git http-push</code>, <code>gh pr merge</code>, <code>gh repo sync</code> and <code>gh api</code> with an explicit write method, and during a run the <code>/progress</code> mod refuses them to the subagents, with every <code>gh api</code> request that is not a GET and every <code>gh api</code> call with an expansion (a variable, a command substitution) in a word. Other writes to the remote, through <code>curl</code> or another <code>gh</code> command for example, are left to Claude Code's permission mode (see Known limits in <code>docs/reference.md</code>). The workers have no MCP tools.
    </td>
    <td width="33%" valign="top">
      <strong>Evaluation on evidence</strong><br>
      A verifier replays the task's verification commands. An evaluator on opus judges each criterion of done on the diff and those results, not on what the worker says it did. Up to two fixes follow by default (<code>max_fixes</code>).
    </td>
    <td width="33%" valign="top">
      <strong>A model per task</strong><br>
      The preparation gives each task haiku, sonnet or opus, with a one-line reason; fable only on the tasks you choose. A fix never runs on a model below the task's.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <strong>Scripts for the state, agents for the work</strong><br>
      Node scripts without dependencies validate the plan (<code>plan-lint.mjs</code>), write the progress (<code>progress.mjs</code>) and the settings (<code>settings.mjs</code>), and clean up the worktrees. The agents write the code and make the judgment calls.
    </td>
    <td width="33%" valign="top">
      <strong>A human only when needed</strong><br>
      Real data, production and deployment stay yours, and the agents are denied reading <code>.env</code> files, at any depth. A file the agents may not touch becomes a review to do before the pull request, without stopping the run.
    </td>
    <td width="33%" valign="top">
      <strong>Resume and follow</strong><br>
      An interrupted run is never continued: the next <code>/orchestre:run</code> starts a new run from the plan and git, and skips the merged tasks. A banner and the <code>/progress</code> pane show what waits for you.
    </td>
  </tr>
</table>

## Install

This repository is the plugin marketplace `circle`; orchestre is its only plugin. Once per machine, in a Claude Code session:

```
/plugin marketplace add Archibald0/circle-claude-plugin
/plugin install orchestre@circle
/reload-plugins
```

<details>
<summary><strong>Requirements</strong>: Claude Code 2.1.287 or later, <code>git</code>, Node.js 18 or later</summary>

- Claude Code 2.1.287 or later, with dynamic workflows: paid plans; on Pro, the *Dynamic workflows* line of `/config`. The commands need 2.1.271; the progress display needs 2.1.287.
- `git` and Node.js 18 or later.
- The requirement stays Claude Code 2.1.287. The features of the progress display that call an API of the mod engine (the token counter and the sign of life, which read the turn and tool events; the usage-limit and cost lines, which read `$.session.usage()`; the native notification; the run receipt; the launch card, which runs `/orchestre:run` through `$.command.run`; the real-time guard, a `tool.call` hook) were tried on Claude Code 2.1.348 to 2.1.351. Where Claude Code does not carry the API, that feature falls back and the pane keeps its behavior of 0.25.1 (for the launch card, the button puts the command in the prompt instead of running it). The lowest version that carries each API has not been determined. In the VS Code extension, the pane draws from 2.1.299.
- Run in the auto permission mode (`claude --permission-mode auto`). Since 1.1.0 the progress commands of the agents carry no curly brace: Claude Code could not check the commands that did. In the manual permission mode, a run of a plan of one task (Claude Code 2.1.355, the live check of 1.1.0) went to the end with 8 permission prompts, against about 30 at the acceptance of 0.29.0 (Claude Code 2.1.351): every progress command of the agents ran in its 1.1.0 form, and the command behind each prompt was not noted; the likely ones are combined commands that no rule of the settings allows whole (`git switch … && git merge …`).

</details>

To try orchestre on a toy repository first: [First try](docs/reference.md#first-try).

## Reference

<details>
<summary><strong>Commands and options</strong></summary>

| Command | What it does |
| :- | :- |
| `/orchestre:prepare <goal or existing plan>` | Converts a written plan, or writes a new one from a goal. Installs orchestre first if needed. |
| `/orchestre:install [--team]` | Writes the repository settings orchestre needs. `--team` also offers the plugin to the people who open the repository. |
| `/orchestre:ready plans/<name> [--no-dry-run]` | Checks that the plan can run, without running any task, and gives a verdict phase by phase. |
| `/orchestre:run plans/<name> [--resume] [--mode <auto\|deviation\|phase>] [--parallelism <n>]` | Runs the plan, one workflow run per phase. `--resume` first recalls where the plan stands. `--mode` and `--parallelism` (1 to 8) give the mode and the number of simultaneous tasks for this launch, without touching `orchestre.config.json`. The pilot asks no question when both are given, or when one is given and the plan's configuration gives the other; the launch card of `/progress` passes both. |
| `/orchestre:status [plans/<name>]` | Shows the progress of the plan as a table. Read-only, also during a run. |
| `/orchestre:done plans/<name> [ticket] [review\|decision <task\|-> <text>]` | With the plan alone, lists the reviews before the PR and the auto-decisions still open and closes them on a one-line answer (`1-6 done, 8 ticket`). With an item, marks it done, or moves it to tickets with `ticket`. The buttons of `/progress` do the same without a turn. |
| `/progress [plans/<name> \| auto]` | Opens the progress pane. A plan path picks the plan; `auto` follows the last one written. |
| `/progress text` | Gives the same state as text. |
| `/progress demo` | Plays two runs of a made-up plan in a little over a minute, without reading or writing the repository. |
| `/progress sound` | Turns on or off a sound when something waits for you (macOS). |

</details>

<details>
<summary><strong>Keys and buttons of the <code>/progress</code> pane</strong></summary>

<kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Page Up</kbd> and <kbd>Page Down</kbd> scroll the pane.

| Key | Action |
| :- | :- |
| <kbd>1</kbd> to <kbd>9</kbd> | Show a line of "Your turn" in the detail card: when and where to act, what it is (`[ more ]` adds the steps of a prerequisite, the blocker and the check), its buttons. A second press closes it. From two open auto-decisions, they share one folded line, the last: its key unfolds the list, as `[ Show the N ]` does. |
| <kbd>l</kbd> | Switch the log card between its last entries and the whole log (its counter, "l: all (24)"). |
| <kbd>Esc</kbd> | Close the pane. |

The actions are buttons, in brackets, without a key:

| Button | Where | What it does |
| :- | :- | :- |
| `[ Review with Claude ]`, `[ Go over with Claude ]`, `[ Ask Claude ]`… | Detail card | Prepares the item's request in the prompt; nothing is sent without you. In a narrow pane, the compact card of a review or an auto-decision shortens it to `[ Review ]` or `[ Go over ]`. |
| `[ more ]`, `[ less ]` | Detail card | `[ more ]` shows the whole card (blocker, steps, check, the command the first button prepares); it shows only when something is hidden. `[ less ]` folds it back. |
| `[ Go over with Claude ]`, `[ ✓ All done ]`, `[ Show the N ]`, `[ Fold ]` | Folded line of the auto-decisions, under "Your turn" | Fills the prompt with all the open auto-decisions (nothing is sent), closes them all at once (`[ Undo ]` brings them back), gives each its own line, or folds them again. |
| `[ ✓ Done ]`, `[ → Ticket ]`, `[ ✎ Edit text ]` | Detail card of a review or an auto-decision | Marks it done, moves it to the tickets to open after the PR, or changes its text. At once, without a turn of Claude. |
| `[ A · recommended ]`, `[ B ]`…, `[ Other… ]`, `[ Ask Claude ]`, `[ Decide later ]` | Detail card of an issue (also during a run) | Records a ruling on an option or as a free answer, fills the prompt, or releases the task the issue holds. Recorded in `progress.json`, applied by `apply`. |
| `[ Accept the N recommended ]` | "Your turn" card | Rules the recommended options of several issues at once, human issues left out. Recorded in `progress.json`, applied by `apply`. |
| `[ ✓ I did it ]` | Detail card of a prerequisite | Notes a manual action done. Recorded in `progress.json` (`PREREQUISITES.md` is written at the next apply). |
| `[ Undo ]` | Under "Your turn" | Cancels the last of these actions, and withdraws a ruling or a `did` until `apply` writes it. |
| `[ Next 3 › ]` | Under "Your turn" | Shows the items beyond the 9th. |
| `[ ▶ Run phase N ]`, `mode ▾`, `parallel ▾`, `[ Command in the prompt ]` | Launch card, in the run card when no run is in progress and a phase is left | The two `▾` buttons cycle the mode and the parallelism (1 to 8). After a run, the card offers the last run's mode and parallelism until its buttons change them, so a change of `orchestre.config.json` takes effect from the card only once the buttons choose it. `[ ▶ Run phase N ]` runs `/orchestre:run plans/<name> --resume --mode <m> --parallelism <n>` as if you had typed it, on a click and nothing else. While Claude is in a turn of the main conversation, the card does not offer `[ ▶ Run phase N ]` and says why, and a click on a card drawn before that turn puts the command in the prompt: nothing runs. A sent command whose turn ends without a new run gives `[ ▶ Run phase N ]` back. `[ Command in the prompt ]` puts the same command in the prompt without sending it. Where Claude Code refuses the command or has no such API, the command goes in the prompt and the card says so. |
| `[ PR draft in the prompt ]` | Run card, once the plan is finished | Prepares the PR draft. |
| `[ Close the plan ]` | Run card, once every task is merged | Closes the plan: the banner and the status line go at once, the pane closes at your next prompt, and nothing shows for the plan in the next sessions. What is left open stays in the PR draft. A run that starts on the plan opens it again. |
| `[ Reopen ]` | Card of the closed plan (`/progress plans/<name>`) | Opens the plan again: it is followed as before. |

In the banner, "⤢ Details" opens the pane and, after a run, "✕ Hide" hides the banner. Both are clicked; they have no key.

</details>

More:

- [`docs/reference.md`](docs/reference.md): installation, each command in detail, the progress display, what a run does, known limits, development.
- [`docs/configuration.md`](docs/configuration.md): the settings orchestre writes into a repository, sharing with a team, `orchestre.config.json`.
- [`docs/upgrading.md`](docs/upgrading.md): from each version to the next, 0.11 to 1.1.0.
- [Plan format, `format.md`](plugins/orchestre/skills/prepare/format.md): tasks, `PROGRESS.md`, `PREREQUISITES.md`, `HANDOFF.md`, `DISCOVERY.md`, `orchestre.config.json`.
- [`CHANGELOG.md`](CHANGELOG.md).

## What the `/progress` mod reaches

The pane is a mod of the plugin (`plugins/orchestre/hooks/`). It writes the `progress.json` of a plan only through `scripts/progress.mjs`, and that file stays `orchestre-progress/4`.

- **Reads:** `plans/<name>/progress.json`, `ISSUES.json` next to it, `orchestre.config.json` of the plan (`default_mode` and `max_parallelism`, for the launch card), the measures file `plans/<name>/usage.json`, and the manifest of the plugin (`.claude-plugin/plugin.json`, for the version in the header).
- **Writes:** `progress.json`, through its writer `scripts/progress.mjs`, which the buttons run (close, ticket, edit or rule an item, decide later, note a manual action, undo, close or reopen the plan); the measures file, through its writer `scripts/usage.mjs` (tokens, silences, the receipt record); its own settings in the store of the mod (`/progress sound`, the help note of the detail card).
- **Launches:** `scripts/progress.mjs` (the buttons that close, ticket, edit or rule an item) and `scripts/usage.mjs`, through `$.process.run`.
- **Submits:** a command, `/orchestre:run`, on a click of `[ ▶ Run phase N ]` and on nothing else (`$.command.run`). While Claude is in a turn of the main conversation, the card does not offer `[ ▶ Run phase N ]` and says why, and a click on a card drawn before that turn puts the command in the prompt: nothing runs. A sent command whose turn ends without a new run gives `[ ▶ Run phase N ]` back. It also fills the prompt on some buttons, but sends nothing.
- **Refuses:** during a run, the Bash calls of any subagent of the session (not only the agents of the workflow) that the guard reads as `git push` or `gh pr merge` (0.29.0), or since 1.1.0 as `git send-pack`, `git subtree push`, `git http-push`, `gh repo sync`, a `gh api` request that is not a GET, or a `gh api` call with an expansion (a variable, a command substitution) in a word. To know a run is in progress, it reads the plan's `progress.json`. A guard in error lets the call through: the `deny` rules of the settings stay the guard, for the forms they match.
- **Notifies:** what waits for you goes through the notification of your terminal or host first; the toast and the sound play only when nothing was sent. Three settings of the mod, in `/config` (Sound, Notification, Open the pane), where the host shows them.

Details: [The progress display](docs/reference.md#the-progress-display).

## Upgrading

Update between two runs, never during one: `/plugin marketplace update circle`, then `/reload-plugins`.

- **From 0.19 to 0.20.** Settle the open issues of your plans before updating: a `progress.json` of the `/3` format is converted at the first write of 0.20, and an issue left open in it can then only be settled by a free answer.
- **Going back.** Going back to 0.19, 0.20 or 0.21 is not supported; going back within 0.22 is, to 0.22.0 with its false stop on an empty `waits`. Going back from 0.23 to 0.22 is supported too, from 0.25 to 0.24, from 0.26 to 0.25.1, from 0.27 to 0.26.0, from 0.28 to 0.27.0, from 0.29 to 0.28.0, and from 1.0 to 0.29.0 (plans and `progress.json` keep their format).
- **From 0.17.** The next `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run` offers to replace four settings rules and to add the new denials of `git push`, in one agreement.
- **From 0.12.** The next `/orchestre:prepare`, `/orchestre:ready` or `/orchestre:run` offers to replace the settings rules of 0.12, in one agreement.
- **From 0.11.** The commands move to English (`/orchestre:lancer` becomes `/orchestre:run`, `/suivi` becomes `/progress`…). `/orchestre:ready` or `/orchestre:run` migrates each plan to the new format, after your agreement.

Details: [`docs/upgrading.md`](docs/upgrading.md).

---

License: [MIT](LICENSE).

orchestre is an independent project, not affiliated with or endorsed by Anthropic.
