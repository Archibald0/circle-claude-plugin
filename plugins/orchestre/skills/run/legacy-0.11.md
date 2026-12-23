# Plans of orchestre 0.11

Read this file when `migrate.mjs <plan>`, run without option at point 4 of the pre-flight of `/orchestre:run` or of the environment of `/orchestre:ready`, does not answer "already in the 0.12 format, nothing to migrate". The commands keep the path the skill gives them, and run from the main checkout, on the integration branch.

The plan, or part of it, is still in the French format of orchestre 0.11 or earlier (`<plan>/taches/`, or `SUIVI.md`, `PREREQUIS.md`, `suivi.json` or French keys left next to `<plan>/tasks/` by another clone), which the scripts of this version refuse. Show its summary of the changes and say in one line that keys, values, file names and section titles move to English, that the free text stays as written and the plan gets `"language": "fr"`, and that the git history of 0.11 (branches `tache/*`, commits "tâche <id> : ") is not rewritten.

After agreement, run it again with `--write`: it migrates and commits the plan folder alone (`orchestre: migrate plan <name> to the 0.12 format`); copy its last lines. If it refuses because `suivi.json` marks a run "en-cours" (a run of orchestre 0.11 left open):

- `/orchestre:run`: ask the user whether that run is stopped (session closed without a run end); if it is, run it again with `--write --run-stopped`, and that answer also holds for `worktrees.mjs clean` at point 6.
- `/orchestre:ready`: the user confirmed at the start that no run is active, so run it again with `--write --run-stopped`, and say so in one line.

Any other refusal or error of the migration, or a commit refused by a hook (code 1, files migrated and staged): show the message and stop. If the user declines the migration: stop, the plan can neither run nor be checked in the format of orchestre 0.11.

After a migration: `git branch --list "tache/*" --no-merged <integration branch>`, keeping the plan's task ids. These tasks were started in 0.11 and not merged: say in one line that they will not be taken back, that they start again from the integration branch on `task/<id>`, and that the old branch stays in git, for reference.
