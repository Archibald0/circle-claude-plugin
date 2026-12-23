# CLAUDE.md

Repository of the `circle` marketplace and of the `orchestre` plugin (`plugins/orchestre/`). The tests are at the root (`tests/`). `docs/reference.md` describes the plugin and maps the repository (section "Development"). Everything in the repository is written in English.

## Tests

- `npm test` takes about 3 minutes, far longer on a loaded machine. Run it in the foreground with a 600000 ms timeout. Read its exit code from a redirected run (`npm test > log; echo $?`): a pipe to `tail` hides it, and zsh has no `PIPESTATUS`.
- `npm run validate` is judged by its exit code alone. It prints `error TS…` lines and `ICON_MISSING` under its warnings, and still ends with `N pass, 0 fail`: a grep for `error` reports a false failure.
- The workflow scenarios need the workflow's path: `node tests/scenarios.mjs plugins/orchestre/workflows/run-phase.js [<prefixes>]`. Without the path they crash. They stop at the first failing scenario.
- To show that a guard is tested, run a mutation trial on a copy of the repository: see "Develop" in `docs/reference.md`.

## Pins

- `tests/commands.test.mjs` pins literal sentences of the skills, the agents, `skills/prepare/format.md`, the docs, the README and the CHANGELOG. When you change a sentence it cites, change its assertion in the same commit.
- The README line on `docs/upgrading.md` ("0.11 to <version>.", pinned as a literal in `tests/commands.test.mjs`) and the counts of the tests in `docs/reference.md` follow each version.
- `planDigest` is written twice, in `scripts/plan-lint.mjs` and in `workflows/run-phase.js`: change both.
- Two more pairs are written on both sides (1.1.0), each pinned by `tests/commands.test.mjs`: `writePayload`, the writer of the brace-free data of the progress commands, in `scripts/payload.mjs` (which also holds its reader, `readPayload`, imported by `progress.mjs` and `usage.mjs`) and in `workflows/run-phase.js`, the same text to the character; and `CLOSE_PART_MAX`, the size limit of a part of a close, in `scripts/progress.mjs` and in `workflows/run-phase.js`.
- A module of `plugins/orchestre/hooks/` that has a `<name>.d.mts` declares each of its runtime exports there, and the declaration file declares no value the module does not export; `tests/mod-progress.test.mjs` checks every pair, so an export added to a module needs its declaration in the same commit.

## Texts

- Docs, skills and agents describe what the code enforces, checked against the code, not the hoped-for result.
- One fact, one wording: the effort of a fix, for example, reads the same in `format.md`, `docs/reference.md`, `docs/configuration.md`, `docs/upgrading.md` and the CHANGELOG. When you change one, change them all.

## Pitfalls

- Never try a changed script of `plugins/orchestre/scripts/` on a live plan: `progress.mjs`, `migrate.mjs`, `worktrees.mjs` and `settings.mjs` write the plan, its progress, the worktrees or the settings, and some commit. Try them on a temporary repository (`sh tests/toy-repo.sh <folder>`).
- On macOS, `sed -i` needs a suffix argument: edit files with an editor or a script instead.

## Versions

Follow "Publish a version" in `docs/reference.md`: raise `version` in `plugins/orchestre/.claude-plugin/plugin.json`, add the section `## <version> — <date>: <title>` to `CHANGELOG.md`, then run `npm test` and `npm run validate`. On a push to `main`, the `Release` action runs `npm test`, tags `orchestre--v<version>` and opens the Release from that section; without the section, it fails and tags nothing.
