# orchestre configuration

What orchestre writes into a repository, how to share it with a team, and where the settings of a plan live. Back to the [README](../README.md) · [`reference.md`](reference.md).

## Repository settings

A plugin cannot set the settings the orchestrator needs. `/orchestre:install` writes them into the project, showing each change before making it; `/orchestre:prepare` runs it on its own when the settings are missing.

The settings rules have one model and one check, in a script: `scripts/settings.mjs`. `/orchestre:prepare`, `/orchestre:ready` and `/orchestre:run` run it too. It compares the settings Claude Code merges (personal, project, user) with the model, rule by rule, and writes only what is missing.

What `/orchestre:install` writes:

- **`.claude/settings.local.json`** (personal, not versioned), through `settings.mjs`. When git does not ignore that file yet, the script excludes it from git through `.git/info/exclude`. It holds:
  - `worktree.baseRef: "head"`: the worktrees start from the integration branch;
  - permissions for the workflow `orchestre:run-phase`, the plugin's scripts (`plan-lint`, progress, worktree cleanup, and, since 0.27.0, `usage`), the agents' git commands and, if you accept them, the project's test and build commands;
  - denials: `git push` in its usual forms (with `-C`, `-c`, `--git-dir`, `--work-tree`), `gh pr merge`, and since 1.1.0 `git send-pack`, `git subtree push`, `git http-push`, `gh repo sync` and `gh api` with an explicit write method (`gh api *-X P*`, `gh api *-X D*`, and the same after `--method ` and `--method=`: POST, PUT, PATCH and DELETE, in capitals), the project's deployment tool, and reading `.env` and `.env.*` at any depth (`Read(.env)`, `Read(.env.*)`). The versioned templates (`.env.example`, `.env.sample`, `.env.template`, `.env.dist`) are excepted: the agents read and change them. A deny rule binds your own sessions too, so the `gh api` globs cover only a write method spelled as above, and leave out forms that may be reads (`gh api -X GET search/issues -f q=…`). The real-time guard of the `/progress` mod alone refuses, to the subagents during a run, the other `gh api` requests that are not a GET: a field or an input with no `-X GET`, which gh sends as a POST, every `gh api graphql` call, and a method in lower case or stuck to its option (`--method=put`, `-XPUT`). It also refuses, fail closed, every `gh api` call in which a word between `gh` and `api`, or after `api` (the endpoint, an option or its value), holds `$` or a backquote, quoted or not, even when it would be a GET (`gh api repos/$o`, `gh api "repos/$owner/pulls"`, `gh api repos/o/r/pulls -H "$t"`, `gh -R "$r" api repos/o/r`): unquoted, the expansion may add `-X PUT`, and the guard cannot tell a quoted one from it. The guard reads an unquoted brace expansion both as bash and zsh expand it and as a shell that does not expand it, such as dash, and refuses the command when either reading gives one it refuses (`git {push,origin}` and `git -C {a,status} push` are refused, `git add src/{a,b}.ts` passes). It also reads the braces of a zsh group stuck to its command (`{git push}`) and the prefixes only zsh reads (`noglob`, `nocorrect`, `-`, `=git`). A brace expansion it does not expand (a sequence such as `{1..3}`, an expansion inside another, one over a size limit, an empty alternative, braces that do not pair) is refused, fail closed, where it may change the verb of a git or gh command, and in any word of `gh api`. Outside a run and in the main conversation, only Claude Code's permission mode stands for those forms. A headless trial of these rules (Claude Code 2.1.354, a toy repository whose `.claude/settings.local.json` was the 1.1.0 template) saw Claude Code refuse by a rule `gh api -X PUT repos/o/r/pulls/1/merge`, `gh api --method=PATCH repos/o/r`, `gh api --method DELETE repos/o/r/git/refs/heads/x`, `git send-pack origin HEAD:refs/heads/main` and `git subtree push --prefix=lib origin main`, and leave `gh api repos/o/r/pulls` and `gh api -X GET search/issues -f q=x` to its usual permission check, which asks when no rule allows the command; in a repository without the template the same five writes got only that check. Not seen: `git http-push` and `gh repo sync` against their rules, the lowercase and stuck forms that the globs leave to the guard, and what a session in the auto permission mode does with the two reads;
  - `env.PATH`, if the project's tools (node, pnpm, php…) cannot be found in the agents' shell. Without it, the agents would prefix their commands with `export PATH=…`, which the isolation guard of the worktrees refuses.
- **`.worktreeinclude`**: the unversioned files (`.env`…) to copy into the worktrees of parallel tasks.
- **Formatter and linter exclusions** of `plans/` and `.claude/`, committed after your agreement.

It also removes an old manual install of the orchestrator (v0.5 and earlier): its files after your agreement, its settings rules through `settings.mjs`, which also removes the rules of an older version of the plugin.

**Usage limits.** A run paused on a usage limit starts again on its own through `autoContinueAtUsageLimit`. It is a setting of the user, on by default in an interactive session signed in with a claude.ai subscription (in `/config`). The plugin does not write it; the check warns if your user settings turn it off.

**Permission mode.** The pilot runs in auto permission mode. In the manual permission mode, a run of a plan of one task (Claude Code 2.1.355, the live check of 1.1.0) went to the end with 8 permission prompts, against about 30 at the acceptance of 0.29.0 (Claude Code 2.1.351): every progress command of the agents ran in its 1.1.0 form, and the command behind each prompt was not noted; the likely ones are combined commands that no rule of the settings allows whole (`git switch … && git merge …`). In manual mode, any command that no rule allows suspends the run until you answer.

Limits of these settings (managed settings, Bash sandbox, what a denial does not reach): [Known limits](reference.md#known-limits).

## Sharing with a team

`/orchestre:install --team` declares the marketplace and the plugin in `.claude/settings.json` (versioned). The people who open the repository are offered the plugin after accepting the trust of the folder.

- Their first `/orchestre:prepare` offers their own settings, or `/orchestre:install` writes them.
- The permission rules stay in each person's `.claude/settings.local.json`. The paths of the scripts differ from one machine to the next, and a denial of `git push` in the versioned file would hold for the whole team.

## Plan settings: `orchestre.config.json`

Each plan has its own `plans/<name>/orchestre.config.json`, written by `/orchestre:prepare`. It holds the integration and base branches, the default mode and the parallelism (`default_mode` and `max_parallelism`: when both are given, `/orchestre:run` announces them in one line. To change them, edit `default_mode` and `max_parallelism` in `orchestre.config.json` and commit the file on the integration branch between two runs, or ask for another mode and the pilot edits and commits it; a run already launched is not interrupted, and the change holds from the next `/orchestre:run`.), the fixes and their model ladder (`max_fixes` and `escalation`; since 0.29.0 the ladder does not apply to a rejection by the evaluation whose gaps are all `[text]`: it gets no model choice, and its fix runs on the task's model and at the task's effort, sonnet for a task without `model`), the fable setting, the cap on auto-decisions, the deadline for a ruling (`ruling_wait_minutes`, 15 minutes by default, 0 to never wait), counted from the close of the task that raised the issue, the context cap of the pilot session, the language of the plan, the real data an agent's command may not name during a run (`real_data`, below), and the environment setup (`setup`, `shared_setup`). `/orchestre:ready` proposes the setup when it is missing.

`real_data`: a list of names of at least 3 characters, for example `["db.prod.example.com", "customers-export.csv"]`. The real-time guard also refuses, during a run, a Bash command of an agent that names real data the plan declares: `real_data` of `orchestre.config.json`, a list of names (a production host, a database, a dump file). The name is looked for anywhere in the command, whatever the case, quotes and backslashes dropped, so a text that only names it (a commit message, a search) is refused too; a command made only of calls to the plugin's scripts passes, so that a report can name it. Without the list, nothing changes. It does not see a script or a program that reaches the data without its name in the command, a name an expansion builds, or a file read with the Read tool, which a `Read(…)` deny rule of the settings refuses. `plan-lint` refuses a list of another shape, and a `verification` or a setup command that holds one of the names.

**For one launch: the arguments of `/orchestre:run`** (0.28.0). `--mode <auto|deviation|phase>` and `--parallelism <n>` (1 to 8) replace `default_mode` and `max_parallelism` for that launch only, and leave `orchestre.config.json` as it is. With both, the pilot asks nothing and says in one line that they come from the arguments; with one, it takes the place of its key, and the other comes from the configuration as above. A value outside those is left out, and the pilot says so in one line. The launch card of `/progress` passes both. After a run, the card offers the last run's mode and parallelism until its buttons change them, so a change of `orchestre.config.json` takes effect from the card only once the buttons choose it.

Every key, with an example and its default where there is one: [`format.md`, `orchestre.config.json`](../plugins/orchestre/skills/prepare/format.md#orchestreconfigjson). The same file describes the rest of a plan: tasks, `PROGRESS.md`, `PREREQUISITES.md`, `HANDOFF.md` and `DISCOVERY.md`.

## Mod settings: `userConfig`

The `/progress` mod has three settings (0.28.0), declared in `userConfig` of `plugins/orchestre/.claude-plugin/plugin.json`. Where the host carries them, they are rows of `/config`:

| Setting | `/config` row | Default | What it does |
| :- | :- | :- | :- |
| `sound` | Sound | off | Plays a sound with the toast when something waits for you (macOS). |
| `notify` | Notification | on | Sends what waits for you as a notification of your terminal or host, outside Claude Code. When it is sent, neither the toast nor the sound plays; when nothing is sent, they do. |
| `openPane` | Open the pane | on | Opens the `/progress` pane by itself at the first run started in the session. |

For the notification and the opening of the pane, the `/config` value wins, and the store of the mod is read only when the host gives none. For the sound it is the other way round: once `/progress sound` has been used, the sound it keeps in the store wins over the `/config` row, and a later change of that row has no effect. The VS Code extension has no `/config` row for these settings: change them from the terminal. On a host that carries no `userConfig`, the mod falls back on its store, then on these defaults. Details: [the settings of the mod](reference.md#banner-pane-notifications).

## Task setting: `effort`

Each task may carry an `effort` in its frontmatter: how hard its worker thinks. `/orchestre:prepare` chooses it along this grid, which also holds for the replanner and for the tasks the pilot writes:

- `low` for mechanical work on haiku;
- `medium` for a well-specified task on sonnet;
- `high` for a hard or long task, or one on opus;
- `xhigh` only with its reason written in `model_reason`;
- never `max`: no measured run shows what it would gain. `plan-lint` accepts it, with a warning, for a plan whose author wants it, and the task template does not offer it.

`plan-lint` refuses any other value with an error. A task without `effort` stays valid: its worker runs at `high`. The worker runs at the task's effort, and a fix at the effort the replanner returns with its model: its answer is never `max` and is raised to the task's effort. The fix runs at the task's effort, which can be `max`, when the answer is not valid or when there is no call (a task without a model, or on opus or fable). A rejection by the evaluation whose gaps are all `[text]` gets no model choice: its fix runs on the task's model and at the task's effort (sonnet for a task without `model`, not along the `escalation` ladder). The environment variable `CLAUDE_CODE_EFFORT_LEVEL`, when set, replaces the effort of every task and agent; `/orchestre:run` and `/orchestre:ready` report it. The table of the agents' efforts is in [`reference.md`](reference.md#what-a-run-does).

## Task setting: `challenge`

No setting of the repository nor of `orchestre.config.json` turns the challenger on: it is a key of the task's frontmatter, `challenge: true`, which `/orchestre:prepare` writes on the tasks whose reason to stand alone is risk and `/orchestre:ready` offers for an older plan. Only `true` or `false` is accepted, and absent means `false`. After the evaluation of a marked task passes, the challenger (sonnet) tries 3 mutations at most of the code the task added, never of its tests; it runs the verification commands in order after each mutation and, since 0.29.0, stops at the first one that detects it; a mutation that no verification command detects rejects the attempt, and the fix, limited by `max_fixes`, adds the missing test. The key is described in [`format.md`](../plugins/orchestre/skills/prepare/format.md), the step in [the reference](reference.md#what-a-run-does).
