// Contract between the commands of the orchestre plugin (skills/*/SKILL.md, format.md) and its engine: the workflow
// run-phase, the scripts, the agents and the plan format. The skills are prompts: this test reads what they cite (args,
// fields, statuses, options, scripts, rules, names) and checks it against the code, then runs the commands they give on
// plans written from format.md, from the toy repository and in the format of orchestre 0.11.
// Usage: node tests/commands.test.mjs
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { LEGACY, LEGEND } from '../plugins/orchestre/scripts/progress.mjs'
import { convertHandoff } from '../plugins/orchestre/scripts/migrate.mjs'
import { refusal } from '../plugins/orchestre/hooks/guard-model.mjs'
import { SCRIPTS as RULED } from '../plugins/orchestre/scripts/settings.mjs'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const PLUGIN = join(ROOT, 'plugins', 'orchestre')
const SCRIPTS = join(PLUGIN, 'scripts')
const read = p => readFileSync(p, 'utf8')
const sorted = xs => [...new Set(xs)].sort()
const SKILLS = ['install', 'prepare', 'ready', 'run', 'status', 'done']
const text = Object.fromEntries(SKILLS.map(s => [s, read(join(PLUGIN, 'skills', s, 'SKILL.md'))]))
const FORMAT = read(join(PLUGIN, 'skills', 'prepare', 'format.md'))
const WF = read(join(PLUGIN, 'workflows', 'run-phase.js'))
const SRC = Object.fromEntries(['plan-lint', 'progress', 'worktrees', 'migrate', 'status', 'settings', 'usage'].map(s => [s, read(join(SCRIPTS, `${s}.mjs`))]))
const AGENTS = sorted(readdirSync(join(PLUGIN, 'agents')).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)))
const RULE = s => `Bash(node \${CLAUDE_PLUGIN_ROOT}/scripts/${s} *)`

// Frontmatter of a skill: scalars, and lists of "  - item"
function frontmatter(t) {
  const m = t.match(/^---\n([\s\S]*?)\n---\n/)
  assert.ok(m, 'frontmatter missing')
  const fm = {}
  let list = null
  for (const line of m[1].split('\n')) {
    const item = line.match(/^\s+-\s+(.*)$/)
    if (item && list) { fm[list].push(item[1].trim()); continue }
    const kv = line.match(/^([a-z-]+):\s*(.*)$/)
    if (!kv) continue
    if (kv[2] === '') { fm[kv[1]] = []; list = kv[1] } else { fm[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1'); list = null }
  }
  return { fm, body: t.slice(m[0].length) }
}
const FM = Object.fromEntries(SKILLS.map(s => [s, frontmatter(text[s])]))
// A numbered point of a skill, its sub-bullets included: from "<n>. <start>" to the next point or heading of the same level
function point(t, n, start) {
  const lines = t.split('\n')
  const i = lines.findIndex(l => l.startsWith(`${n}. ${start}`))
  assert.ok(i >= 0, `point "${n}. ${start}" not found`)
  let j = i + 1
  while (j < lines.length && !/^(\d+\. |#)/.test(lines[j])) j++
  return lines.slice(i, j).join('\n')
}
// Lines allowed to name what orchestre 0.11 and earlier called otherwise: detection, migration, manual install of v0.5
const legacyLine = l => /0\.11|manual install|v0\.5|migrate/i.test(l)
// Names of orchestre 0.11 and earlier (glossary 0.12.0)
const OLD = [/executer-phase/, /\bsuivi\.mjs\b/, /\betat\.mjs\b/, /\bSUIVI\.md\b/, /\bPREREQUIS\.md\b/, /\bsuivi\.json\b/, /\btaches\//, /\btache\//, /tâche/, /à-faire/, /fusionnée/, /besoin-humain/, /annulée/, /bloquée/, /échec/, /\barbitrages?\b/, /points_a_trancher/, /decisions_office/, /branche_(?:integration|base)/, /mode_par_defaut/, /parallelisme/, /corrections_max/, /\bescalade\b/, /\bpreparation(?:_partagee)?\b/, /\brelancer\b/, /prefixe_agents/, /\bdevia\b/, /systematique/, /\bhumain\b/, /\bmodele\b/, /raison_modele/, /depend_de/, /fichiers_possedes/, /definition_du_fini/, /\/orchestre:(?:installer|preparer|pret|lancer|etat)\b/, /\bgreffier\b/, /lecteur-plan/, /verificateur/, /evaluateur/, /integrateur/, /replanificateur/, /worker-isole/, /--equipe/, /--reprendre/, /--sans-repetition/, /\bdécision\b/, /\bgeste\b/, /\benvironnement\b/, /\bmajeur\b/, /\bmineur\b/, /Prompt de lancement/, /Hors périmètre/, /\bStatuts\b/, /Entrées/, /\bplan source\b/]
// What such a line may cite on purpose: files, branches, commits, keys and rules of 0.11 that the detection and the migration
// name. On such a line, these names, in a code span or between double quotes, are blanked before the checks; the rest of the
// line, other names of 0.11 included (a command, a status), is checked like any other
const CITABLE = [/executer-phase/, /\bsuivi\.mjs\b/, /\bsuivi\.json\b/, /\bSUIVI\.md\b/, /\bPREREQUIS\.md\b/, /\btaches\//, /\btache\//, /tâche <id> : /, /branche_(?:integration|base)/, /\.claude\/skills\/lancer/]
const scrub = l => (legacyLine(l) ? l.replace(/`[^`\n]*`|"[^"\n]*"/g, x => (CITABLE.some(re => re.test(x)) ? '``' : x)) : l)
const codeSpans = t => [...t.matchAll(/`([^`\n]+)`/g)].map(m => m[1])
// Options a script knows: the quoted '--x' of its source
const optionsOf = src => new Set([...src.matchAll(/'(--[a-z-]+)'/g)].map(m => m[1]))

const tmp = []
const tempDir = prefix => { const d = mkdtempSync(join(tmpdir(), prefix)); tmp.push(d); return d }
const node = (args, cwd) => { const r = spawnSync('node', args, { cwd, encoding: 'utf8' }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') } }
const gitIn = cwd => (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const newRepo = prefix => {
  const d = tempDir(prefix), git = gitIn(d)
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false')
  writeFileSync(join(d, 'README.md'), 'x\n'); git('add', '.'); git('commit', '-qm', 'init')
  return { d, git }
}
const write = (base, files) => { for (const [f, c] of Object.entries(files)) { mkdirSync(join(base, f, '..'), { recursive: true }); writeFileSync(join(base, f), c) } }

let n = 0
const test = (name, fn) => { fn(); n++; console.log('ok ·', name) }

try {
  test('six commands in English: folders, names, descriptions, arguments, model invocation', () => {
    const dirs = readdirSync(join(PLUGIN, 'skills')).filter(d => statSync(join(PLUGIN, 'skills', d)).isDirectory())
    assert.deepEqual(sorted(dirs), sorted(SKILLS))
    const hints = { install: '[--team]', prepare: '<existing plan (file or folder) | goal of the plan>', ready: '<plan-dir> [--no-dry-run]', run: '<plan-dir> [--resume] [--mode <auto|deviation|phase>] [--parallelism <n>]', status: '[<plan-dir>]', done: '<plan-dir> [ticket] [review|decision <task|-> <text>]' }
    for (const s of SKILLS) {
      const { fm, body } = FM[s]
      assert.equal(fm.name, s, `${s}: name`)
      assert.ok(fm.description && fm.description.includes(`/orchestre:${s}`), `${s}: description without /orchestre:${s}`)
      assert.equal(fm['argument-hint'], hints[s], `${s}: argument-hint`)
      for (const opt of hints[s].match(/--[a-z-]+/g) || []) assert.ok(body.includes(`\`${opt}\``), `${s}: option ${opt} not explained`)
      assert.equal(fm['disable-model-invocation'], s === 'prepare' || s === 'done' ? undefined : 'true', `${s}: disable-model-invocation`)
    }
    assert.equal(FM.prepare.fm.model, 'opus')
    assert.match(FM.prepare.fm.description, /^For the orchestre plugin only\. Use when the user types \/orchestre:prepare, or names orchestre itself and asks to prepare, write or convert a plan for it\. Never on words such as orchestrator, agents, roles or master plan alone/, 'prepare: Claude starts it only when orchestre is named (#32)')
  })

  test('scripts and files cited exist; each script a skill launches is in its allowed-tools, and only those', () => {
    for (const s of SKILLS) {
      const { fm, body } = FM[s]
      for (const m of text[s].matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/([a-z-]+\.mjs)/g)) assert.ok(existsSync(join(SCRIPTS, m[1])), `${s}: unknown script ${m[1]}`)
      for (const m of text[s].matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w.-]+)/g)) assert.ok(existsSync(join(PLUGIN, 'skills', s, m[1])), `${s}: unknown file ${m[1]}`)
      const launched = [...body.matchAll(/(?<!Bash\()node \$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/([a-z-]+\.mjs)/g)].map(m => m[1])
      const allowed = (fm['allowed-tools'] || []).map(r => r.match(/^Bash\(node \$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/([a-z-]+\.mjs) \*\)$/)).filter(Boolean).map(m => m[1])
      assert.deepEqual(sorted(launched), sorted(allowed), `${s}: scripts launched and allowed`)
      // Commands of the body run by the skill itself, without a rule in the settings
      for (const [cmd, rule] of [['git branch --list ', 'Bash(git branch --list *)'], ['test -e ', 'Bash(test -e *)'], ['date +', 'Bash(date *)']]) {
        if (codeSpans(body).some(c => c.startsWith(cmd))) assert.ok((fm['allowed-tools'] || []).includes(rule), `${s}: ${rule} missing from allowed-tools`)
      }
    }
    assert.ok(text.status.includes('!`node ${CLAUDE_PLUGIN_ROOT}/scripts/status.mjs $ARGUMENTS`'), 'status: injected command')
  })

  test('agents: /orchestre:run lists exactly the agents of the plugin; any orchestre:<x> cited exists', () => {
    const listed = [...point(text.run, 2, 'Plugin:').matchAll(/`orchestre:([a-z-]+)`/g)].map(m => m[1])
    assert.deepEqual(sorted(listed), AGENTS)
    const known = new Set([...AGENTS, 'run-phase', ...SKILLS])
    for (const s of SKILLS) for (const l of text[s].split('\n').map(scrub)) {
      for (const m of l.matchAll(/orchestre:([a-z][a-z-]*)/g)) assert.ok(known.has(m[1]), `${s}: unknown orchestre:${m[1]}`)
    }
    assert.match(WF, /export const meta = \{\s*name: 'run-phase'/)
    assert.ok(text.run.includes('workflow `orchestre:run-phase` (Workflow tool, parameter `name`)'))
  })

  test('/orchestre:run passes exactly the args the workflow reads, the required ones included', () => {
    const m = text.run.match(/with `args`: `\{ ([a-z_, ]+) \}`/)
    assert.ok(m, 'args list not found')
    const passed = m[1].split(/,\s*/)
    const readByWf = [...WF.matchAll(/\bA\.([a-z_]+)/g)].map(x => x[1])
    assert.deepEqual(sorted(passed), sorted(readByWf))
    const required = WF.match(/args required: ([a-z_, ]+)'/)[1].split(/,\s*/)
    for (const a of required) assert.ok(passed.includes(a), `required arg ${a} not passed`)
    for (const a of ['lint', 'progress', 'agent_prefix', 'language', 'setup', 'shared_setup', 'max_auto_decisions', 'rerun']) assert.ok(text.run.includes(`\`${a}\`:`) || text.run.includes(`\`${a}\` and \``), `arg ${a} not explained`)
    const modes = WF.match(/if \(!\[([^\]]+)\]\.includes\(MODE\)\)/)[1].split(/,\s*/).map(x => x.replace(/'/g, ''))
    assert.deepEqual(modes, ['auto', 'deviation', 'phase'])
    assert.ok(text.run.includes('`auto` (autonomous), `deviation` (stop on deviation) or `phase` (stop at each phase), exactly'))
    assert.ok(text.run.includes('`agent_prefix`: `orchestre:`'))
    assert.ok(text.run.includes('`lint`: `${CLAUDE_PLUGIN_ROOT}/scripts/plan-lint.mjs`') && text.run.includes('`progress`: `${CLAUDE_PLUGIN_ROOT}/scripts/progress.mjs`'))
  })

  test('/orchestre:run reads the statuses and fields of the return value: stop_issue, open_issues, progress_failures, repair and stop…', () => {
    const statuses = Object.values(LEGACY.runStatus).filter(s => !['in-progress', 'interrupted'].includes(s))
    for (const s of statuses) assert.ok(WF.includes(`'${s}'`), `status ${s} not in the workflow`)
    const handled = [...point(text.run, 4, 'On receiving the report').matchAll(/^\s+- `([a-z-]+)`(?:, or a run interrupted)?:/gm)].map(m => m[1])
    assert.deepEqual(sorted(handled), sorted(statuses))
    const FIELDS = ['status', 'detail', 'stop_issue', 'open_issues', 'progress_failures', 'auto_decisions', 'discarded_amendments', 'rulings_applied', 'rulings_refused', 'worktrees', 'waiting', 'waiting_on_prerequisites', 'deferred', 'added_tasks', 'reviews', 'rejections', 'unverifiable', 'blocker', 'branch', 'circuit_breaker', 'inconsistency', 'human', 'interrupted', 'merged_unclosed']
    for (const f of FIELDS) {
      assert.ok(text.run.includes(`\`${f}\``), `field ${f} not read by /orchestre:run`)
      assert.match(WF, new RegExp(`\\b${f}\\b`), `field ${f} not in the workflow`)
    }
    // Any snake_case name the skill cites: an arg, a config key, a field above, or a name of the workflow, of plan-lint or of a schema key of progress.mjs (0.20.0)
    for (const l of text.run.split('\n').map(scrub)) {
      for (const m of l.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) assert.ok(new RegExp(`\\b${m[1]}\\b`).test(WF) || SRC['plan-lint'].includes(m[1]) || FORMAT.includes(`"${m[1]}"`) || SRC.progress.includes(`${m[1]}:`), `unknown name ${m[1]} in /orchestre:run`)
    }
    // progress_failures[] { task, step, error }
    assert.match(WF, /progressFailures\.push\(\{ task[^}]*\bstep\b[^}]*\berror\b/)
    assert.ok(text.run.includes('(`task`, `step`, `error`)'))
    // Post-merge check: the options of the workflow, by their ids
    const ids = WF.match(/title: `Post-merge check failed[^\n]*?options: \[\{ id: '([a-z]+)'[^\n]*?\{ id: '([a-z]+)'/)
    assert.ok(ids, 'options of the post-merge check not found in the workflow')
    assert.deepEqual([ids[1], ids[2]], ['repair', 'stop'])
    assert.match(text.run, /options `repair` \(recommended\) and `stop`[^\n]*on `repair`, repair here, on the integration branch[^\n]*on `stop`, go to the end/)
    // Run not opened
    assert.ok(WF.includes('detail: `progress: run not opened'))
    assert.ok(text.run.includes('A `detail` that starts with "progress: run not opened"'))
    // Rulings (0.20.0): recorded by rule, applied by apply at the run start; no option in the args, no skill cites `rulings`
    assert.ok(!/\bA\.rulings\b/.test(WF) && !WF.includes('args.rulings'), 'the workflow no longer reads args.rulings')
    for (const s of SKILLS) assert.ok(!text[s].includes('`rulings`'), `${s}: cites \`rulings\` in the args`)
    assert.ok(text.run.includes('`{"issue":"<id>","text":"<answer>"}` for a free answer, "Other" included'))
    assert.ok(text.run.includes('Never pass an option in `args`, and never write the decision or its actions yourself'))
    assert.ok(text.run.includes("node ${CLAUDE_PLUGIN_ROOT}/scripts/progress.mjs rule <plan> <<'ORCHESTRE_JSON'"))
    // The plan reader that opens the run runs apply, then plan-lint; a refused ruling stops before any task, its fields read by the skill
    assert.ok(WF.includes('const APPLY_CMD = PROGRESS && `${PROGRESS_CMD} apply ${PLANARG}`') && WF.includes("opens ? pRunStart('return ok=false and empty tasks') + pApply() : ''"))
    assert.match(WF, /if \(ap\.rejected\.length\) return await stopBefore\('awaiting-ruling'/)
    for (const x of ['progress: rulings not applied', 'progress: output of apply not read']) assert.ok(WF.includes(x) && text.run.includes(`A \`detail\` that starts with "${x}"`), x)
  })

  test('script commands of the skills: subcommands and options known to each script', () => {
    const progressCommands = SRC.progress.match(/usage: progress\.mjs <([a-z|-]+)>/)[1].split('|')
    const OPTS = Object.fromEntries(Object.entries(SRC).map(([k, v]) => [k, optionsOf(v)]))
    for (const s of SKILLS) for (const span of codeSpans(text[s])) {
      const m = span.match(/scripts\/([a-z-]+)\.mjs (.*)$/)
      if (!m || span.startsWith('Bash(')) continue
      const [, script, rest] = m
      for (const o of rest.match(/--[a-z-]+/g) || []) assert.ok(OPTS[script].has(o), `${s}: ${script}.mjs does not know ${o} (\`${span}\`)`)
      const sub = rest.match(/^([a-z][a-z-]*)/)
      if (script === 'progress') assert.ok(sub && progressCommands.includes(sub[1]), `${s}: progress.mjs ${sub && sub[1]}`)
      if (script === 'worktrees') assert.ok(sub && ['clean', 'space'].includes(sub[1]), `${s}: worktrees.mjs ${sub && sub[1]}`)
      if (script === 'settings') assert.ok(sub && ['check', 'apply'].includes(sub[1]), `${s}: settings.mjs ${sub && sub[1]}`)
      if (script === 'usage') assert.ok(sub && sub[1] === 'add', `${s}: usage.mjs ${sub && sub[1]}`)
    }
    for (const s of ['run', 'ready']) {
      for (const o of ['`--write`', '`--write --run-stopped`']) assert.ok(text[s].includes(o), `${s}: ${o}`)
      assert.ok(text[s].includes('scripts/migrate.mjs <plan>`'), `${s}: migrate.mjs`)
    }
    assert.ok(text.run.includes('run it again with `--run-stopped`') && OPTS.worktrees.has('--run-stopped'))
    assert.ok(text.ready.includes('worktrees.mjs clean <plan> --dry-run`'))
  })

  test('0.20.0: the skill run settles issues with rule, offers valid options only, and --resume lists the rulings not applied; format.md shows ISSUES.json', () => {
    const progressCommands = SRC.progress.match(/usage: progress\.mjs <([a-z|-]+)>/)[1].split('|')
    for (const c of ['rule', 'unrule', 'apply']) assert.ok(progressCommands.includes(c), `progress.mjs knows ${c}`)
    // The fields the skill reads in the issues of progress.json are the ones of its schema
    for (const f of ['valid', 'invalid_reason', 'without_actions', 'pending_rulings', 'effect']) {
      assert.ok(text.run.includes(`\`${f}`) || text.run.includes(f), `run: ${f}`)
      assert.ok(SRC.progress.includes(f), `progress.mjs: ${f}`)
    }
    // An invalid option is not offered and its reason is said; the question about all the recommended options comes first
    assert.match(text.run, /An option with `valid: false` is not offered: say its `invalid_reason` in one line/)
    assert.match(text.run, /With at least two issues whose recommended option is valid, the first question is `Accept the N recommended options\?`/)
    assert.ok(text.run.includes('record them in one `rule` as `{"items":[…]}`'))
    // The answer goes through the question tool, then rule; unrule withdraws it until apply
    assert.match(text.run, /question tool[^\n]*Then record the answer, between two runs, with the `progress\.mjs rule` block/)
    assert.match(text.run, /`progress\.mjs unrule` withdraws a ruling recorded and not applied yet/)
    // --resume: the rulings recorded and not applied yet, from pending_rulings
    // 0.22.0: listed, and offered for withdrawal, at point 4 of the pre-flight, before apply
    assert.match(text.run, /Rulings recorded outside a run: first list what apply would write, from `progress\.json`: its `pending_rulings`/)
    // The structure of the plan in format.md has the register, tracked by git and written by the script
    assert.match(FORMAT, /^├── ISSUES\.json .*orchestre-issues\/1.*tracked by git.*progress\.mjs alone/m)
    assert.ok(SRC.progress.includes("REGISTER = 'ISSUES.json'") && SRC.progress.includes("REGISTER_FORMAT = 'orchestre-issues/1'"))
    assert.ok(FORMAT.includes('`valid`, `invalid_reason`') && FORMAT.includes('`progress.mjs apply`'))
  })

  test('0.19.0: the skills run, ready and status cite the circuit breaker, space and triage as the code gives them', () => {
    // Circuit breaker: the detail the workflow writes is the one the skill reads, and the fields of its return are read
    assert.ok(WF.includes('`agents not answering: '), 'workflow: detail of the breaker')
    const from = text.run.indexOf('"agents not answering:"'), breaker = text.run.slice(from, text.run.indexOf('Having an issue settled'))
    assert.ok(from > 0 && breaker.length > 0, 'run: the breaker is not handled')
    for (const w of ['`/login`', 'usage limit', '`interrupted`', '`merged_unclosed`', '`stop_issue`', '`open_issues`', 'recorded before the trip', 'No issue to settle', 'already merged']) assert.ok(breaker.toLowerCase().includes(w.toLowerCase()), `run: breaker line without ${w}`)
    assert.ok(breaker.includes('question tool'), 'run: issues of the breaker settled with the question tool')
    assert.match(WF, /merged_unclosed: mergedUnclosed/)
    // merged_unclosed: the fields the skill cites are the ones the workflow returns, and its issues are settled before the new run
    const entry = WF.match(/mergedUnclosed\.push\(\{([^\n]*)\}\) \}/)
    assert.ok(entry, 'workflow: entry of merged_unclosed')
    const wfFields = ['id', 'branch', 'deviations', 'reviews', 'unverifiable', 'issues']
    for (const f of wfFields) assert.match(entry[1], new RegExp(`(^|[ ,{])${f}[:,]`), `workflow: merged_unclosed returns ${f}`)
    const mu = text.run.slice(text.run.indexOf('A non-empty `merged_unclosed`'), text.run.indexOf('Having an issue settled'))
    for (const f of wfFields.slice(2)) assert.ok(mu.includes(`\`${f}\``), `run: merged_unclosed cites ${f}`)
    assert.ok(/every one of its `issues` settled with the question tool before the new run/.test(mu), 'run: the issues of merged_unclosed are settled before the new run')
    assert.ok(mu.includes('decided automatically') && mu.includes('never written') && mu.includes('never present them as already applied'), 'run: auto-decided issues are not presented as applied')
    assert.ok(mu.includes('An empty `merged_unclosed` adds nothing.'), 'run: an empty merged_unclosed adds nothing')
    // A task interrupted at its own merge (T11C): the marker the skill cites is the one the workflow returns, set on the
    // integrator call only, and the skill looks for the commit "task <id>:" before the new run
    const marker = entry[1].match(/\.\.\.\(unknown \? \{ merge: '([a-z]+)' \} : \{\}\)/)
    assert.ok(marker, 'workflow: marker of a merge unknown in merged_unclosed')
    // Whatever the integrator's failure (an error, the breaker) and its silence: the marker is set once, at the call
    assert.match(WF, /label: `\$\{t\.id\} · merge`[^\n]*\n\s*\.catch\(err => \{ if \(launched\) unclosedOf\([^\n]*, true\); throw err \}\)/, 'workflow: the integrator call marks its task merge unknown')
    assert.match(WF, /if \(!i\) \{ unclosedOf\([^\n]*, true\); return await closeTask\(t, 'blocked', attempts, r, \['integrator without an answer'\], trace\) \}/, 'workflow: an integrator without an answer marks its task merge unknown')
    assert.match(WF, /\.\.\.\(mergedUnclosed\.length \? \{ merged_unclosed: mergedUnclosed \} : \{\}\)/, 'workflow: merged_unclosed outside the breaker when not empty')
    const cited = `\`merge: "${marker[1]}"\``
    assert.ok(breaker.includes(`the tasks in \`interrupted\` are taken up by the next run, from their branch, except a task that is also in \`merged_unclosed\` with ${cited}`), 'run: the exception to the tasks in interrupted')
    const at = mu.indexOf(`An entry with ${cited}`)
    assert.ok(at > 0, 'run: an entry with a merge unknown')
    const unk = mu.slice(at)
    for (const w of ['Before the new run, check whether a commit `task <id>:` is on the integration branch', 'If it is, the task is merged: handle the entry as above', 'run the task\'s verifications on the integration branch before the new run, as for `repair`', 'If it is not, the merge did not run: say that the next run takes the task up from its branch']) assert.ok(unk.includes(w), `run: merge unknown without "${w}"`)
    // T40: merged_unclosed outside the breaker, and the pre-flight when another session runs
    const runN = text.run.replace(/\s+/g, ' ')
    for (const w of ['When `merged_unclosed` is not empty, whatever the `status` of the return (`finished`, `rerun`, `partial`, `awaiting-ruling`, `error`), handle it first', 'before any rerun of the phase is offered. Then, by `status`:', 'on any return and not only on the breaker\'s', 'The exception is a `blocked` or `needs-human` task with `merge: "unknown"`, which the workflow did close', 'was closed by the workflow: its deviations, reviews and issues are already written under `## <id>`', 'do not write them into HANDOFF.md again', 'An `interrupted` or `failed` task (no close) is handled as the paragraph above says', 'If it is not stopped, another session runs the plan: stop the pre-flight here, say so, and run neither `apply` nor the checks that follow. Otherwise, `node', 'If `clean` refuses and the user says that run is not stopped, another session runs the plan: stop the pre-flight here and say so']) assert.ok(runN.includes(w), `run: T40 without "${w}"`)
    // check_skipped: a log line, nothing to ask
    assert.ok(text.run.includes('`check_skipped`') && text.run.includes('it asks nothing of the user'))
    // space: run and ready launch it, not blocking; the script has it, with its option
    for (const s of ['run', 'ready']) {
      assert.ok(codeSpans(text[s]).includes('node ${CLAUDE_PLUGIN_ROOT}/scripts/worktrees.mjs space <plan> --parallelism <n>'), `${s}: worktrees.mjs space`)
      assert.ok(text[s].includes('block nothing'), `${s}: space is not blocking`)
    }
    assert.ok(SRC.worktrees.includes("argv[0] === 'space'") && optionsOf(SRC.worktrees).has('--parallelism'), 'worktrees.mjs: space')
    // triage: the skill reads the format of the script, closes only safe through ack, and says what to do on a non-zero exit
    assert.ok(codeSpans(text.run).some(c => c.startsWith('node ${CLAUDE_PLUGIN_ROOT}/scripts/progress.mjs triage <plan>')))
    assert.ok(/function triage\(/.test(SRC.progress) && /cmd === 'triage'/.test(SRC.progress), 'progress.mjs: triage')
    assert.ok(text.run.includes('`{ plan, base, integration, safe, open }`') && SRC.progress.includes('return { plan: ctx.name, base, integration: ctx.integration, safe, open }'))
    for (const reason of ['duplicate', 'superseded', 'no-diff', 'worktree-gone']) { assert.ok(text.run.includes(`\`${reason}\``), `run: reason ${reason}`); assert.ok(SRC.progress.includes(`'${reason}'`), `progress.mjs: reason ${reason}`) }
    assert.ok(text.run.includes('`{ "items": <safe> }`') && text.run.includes('`{ task, items: [{ kind, task, text }] }`'))
    assert.ok(/A non-zero exit of `triage` \(2: plan not found or ambiguous; 1: `progress.json` unreadable/.test(text.run), 'run: non-zero exit of triage')
    assert.ok(text.run.includes('"triage not available"') && text.run.includes('never read the failure as an empty `safe` list') && text.run.includes('close nothing alone'))
    // The exit codes the skill states are the script's
    const bad = tempDir('triage-')
    const none = node([join(SCRIPTS, 'progress.mjs'), 'triage', join(bad, 'plans', 'nothing')], bad)
    assert.equal(none.code, 2, none.out)
    assert.match(none.out, /^progress: /)
    // status: the three lines and the label of a prerequisite that holds back nothing, in the docs
    const REF = read(join(ROOT, 'docs', 'reference.md'))
    for (const w of ['**Now**', '**At run stop**', '**Later**', '`before the next run`', '`before the first run`', '`plan-lint --scope`'.replace('`plan-lint --scope`', '`--scope`')]) assert.ok(REF.includes(w), `docs/reference.md without ${w}`)
    assert.ok(SRC.status.includes('before the next run') && SRC.status.includes('before the first run'))
    for (const w of ['entry with `*` owns the paths that start with the text before the `*`', '`docs/sc.md` does not own `docs/sc.md.bak`', '`*.md`) owns nothing', '`outside`']) assert.ok(REF.includes(w), `docs/reference.md: --scope without ${w}`)
  })

  test('0.19.0: at the end of a phase, autonomous and deviation mode close safe and ask nothing; open is offered only in phase mode and at the end of the command', () => {
    const fin = text.run.split('\n').find(l => l.startsWith('   - `finished`:'))
    assert.ok(fin && fin.includes('In phase mode'), 'run: the finished bullet')
    const auto = fin.slice(0, fin.indexOf('In phase mode'))
    for (const w of ['In autonomous or deviation mode, the triage asks no question', 'close `safe` through `ack`', 'say in one line per task how many items of `open` stay open', 'go on to the next phase without waiting']) assert.ok(auto.includes(w), `run: finished, autonomous mode without "${w}"`)
    assert.ok(!/question tool|\boffer/i.test(auto), 'run: finished, autonomous mode offers nothing with the question tool')
    // Every sentence of the skill that offers `open` with the question tool is for phase mode or the end of the command
    for (const s of text.run.split(/\.\s+/).filter(s => s.includes("`open`") && /question tool|\boffer `open`/i.test(s))) {
      assert.ok(/phase mode/.test(s), `run: open offered outside phase mode: ${s}`)
      if (!s.startsWith('In phase mode')) assert.ok(s.includes('only in phase mode') && s.includes('at the end of the command'), `run: open offered without its moments: ${s}`)
    }
    const end = text.run.slice(text.run.indexOf('## 4. End'), text.run.indexOf('## During a run'))
    assert.ok(end.includes('Offer `open` to the user with the question tool only in phase mode, at the end of a phase before the end-of-phase question, and at the end of the command'), 'run: when open is offered')
    assert.ok(end.includes('At the end of a phase in autonomous or deviation mode, do not offer it: say in one line per task how many of its items stay open, ask nothing, and go on to the next phase.'), 'run: autonomous mode does not stop on open')
    const REF = read(join(ROOT, 'docs', 'reference.md'))
    const tri = REF.slice(REF.indexOf('**End-of-run triage**'), REF.indexOf('\n', REF.indexOf('**End-of-run triage**')))
    assert.ok(tri.includes('in phase mode at the end of each phase, before the end-of-phase question, and at the end of the command') && tri.includes('Autonomous and deviation mode do not stop on it at the end of a phase'), 'docs/reference.md: when open is offered')
  })

  test('0.19.0: the check_skipped rule of the integrator agent is the one pMerge gives', () => {
    const INTEG = read(join(PLUGIN, 'agents', 'integrator.md'))
    const pm = WF.slice(WF.indexOf('const pMerge = '), WF.indexOf('\n// Choice of the model'))
    assert.ok(pm.length > 0, 'workflow: pMerge')
    // The comparison: given only for a task of the main checkout, the same command on both sides
    const cmp = pm.match(/\$\{isolated \? '' : `\nThen compare the tree of \$\{INTEG\} with the verified branch: \\`(git diff --quiet \$\{r\.branch\} HEAD)\\`/)
    assert.ok(cmp, 'pMerge: the comparison only for a task of the main checkout')
    assert.ok(INTEG.includes(`Check skipped: only when your instructions give the comparison \`${cmp[1].replace('${r.branch}', '<branch>')}\` (a task of the main checkout, never a task in a worktree)`), 'integrator.md: when check_skipped applies')
    // Code 0: the same values returned
    const values = s => [...s.matchAll(/([a-z_]+)=(true|false)/g)].map(m => m[0]).sort()
    const wf0 = pm.match(/Code 0: [^`]*?return ([^.]*)\./), ag0 = INTEG.match(/Code 0: [^\n]*?return ([^.]*)\./)
    assert.ok(wf0 && ag0, 'code 0 of the comparison')
    assert.deepEqual(values(ag0[1]), values(wf0[1]))
    assert.deepEqual(values(wf0[1]), ['check_ok=true', 'check_skipped=true', 'ok=true'])
    // Any other code: no check_skipped, on both sides; and the workflow takes a skipped check in a worktree as a check not done
    assert.ok(pm.includes('Any other code: go on below, without check_skipped.') && INTEG.includes('Any other code, or no comparison in your instructions: no `check_skipped`'), 'any other code')
    assert.ok(WF.includes('const skipped = i.check_skipped === true, notRun = skipped && isolated'), 'workflow: check_skipped read for the main checkout only')
  })

  test('settings: one script, settings.mjs, for /install, /prepare, /ready and /run; its headers are those the skills read', () => {
    // The model holds the rules of the scripts the workflow's agents run: plan-lint (lint), progress, worktrees (derived from it)
    assert.deepEqual(sorted(RULED), ['plan-lint.mjs', 'progress.mjs', 'usage.mjs', 'worktrees.mjs'])
    assert.ok(WF.includes('worktrees.mjs'))
    // The rules of 0.11 and of other versions are the script's business, no longer written in the skills
    for (const old of ['executer-phase', 'suivi.mjs', 'etat.mjs']) assert.ok(SRC.settings.includes(old), `settings.mjs: ${old}`)
    for (const s of SKILLS) {
      assert.ok(!text[s].includes('settings.local.template.json'), `${s}: template merged by hand`)
      for (const script of RULED) assert.ok(!text[s].includes(`\`${RULE(script)}\``), `${s}: rule of ${script} written in the skill`)
    }
    for (const s of ['install', 'prepare', 'ready', 'run']) {
      assert.ok(text[s].includes('`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs check`') || text[s].includes('`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs` (below, `settings.mjs`)'), `${s}: settings.mjs check`)
      assert.ok(text[s].includes('`settings.mjs apply`'), `${s}: settings.mjs apply`)
    }
    assert.ok(text.install.includes('`settings.mjs check` (plus `--team` if given)') && text.install.includes('with the same arguments (`--add`, `--team`)'))
    // The three headers, as the script prints them, quoted by /prepare, /ready and /run
    const r = newRepo('settings-')
    const env = { ...process.env, CLAUDE_CONFIG_DIR: tempDir('home-') }
    const out = () => spawnSync('node', [join(SCRIPTS, 'settings.mjs'), 'check'], { cwd: r.d, encoding: 'utf8', env }).stdout
    const missing = out()
    mkdirSync(join(r.d, '.claude'), { recursive: true })
    writeFileSync(join(r.d, '.claude', 'settings.local.json'), JSON.stringify({ permissions: { allow: ['Workflow(orchestre:executer-phase)'] } }))
    const incomplete = out()
    spawnSync('node', [join(SCRIPTS, 'settings.mjs'), 'apply'], { cwd: r.d, encoding: 'utf8', env })
    const complete = out()
    for (const [h, o] of [['settings missing', missing], ['settings incomplete', incomplete], ['settings complete', complete]]) {
      assert.ok(o.startsWith(`${h.startsWith('settings complete') ? '✓' : '✗'} ${h} for orchestre `), `${h}: ${o.split('\n')[0]}`)
      for (const s of ['prepare', 'ready', 'run']) assert.ok(text[s].includes(`- "${h}`), `${s}: case "${h}"`)
    }
    // /ready and /run: "missing" stops and sends to /orchestre:install; "incomplete" is written on the spot after agreement
    for (const [s, n] of [['ready', 2], ['run', 3]]) {
      const p = point(text[s], n, 'Settings:')
      assert.match(p, /- "settings missing"[^\n]*Stop[^\n]*`\/orchestre:install`/)
      assert.match(p, /- "settings incomplete"[^\n]*question tool[^\n]*`settings\.mjs apply`[^\n]*If the user declines: stop[^\n]*`\/orchestre:install`/)
      assert.ok(!p.includes('/orchestre:prepare'), `${s}: sends to /orchestre:prepare`)
      assert.match(p, /Exit code 3[^\n]*`!`/)
    }
    // /prepare: "missing" does the sections 1 to 5 of /install; declined, the preparation goes on
    assert.ok(text.prepare.includes('Read `${CLAUDE_PLUGIN_ROOT}/skills/install/SKILL.md` and do its sections 1 to 5, as `/orchestre:install` without `--team`'))
    for (const n of [1, 2, 3, 4, 5]) assert.match(text.install, new RegExp(`^## ${n}\\. `, 'm'))
    assert.match(text.prepare, /The user declines the install or the write: go on preparing the plan/)
    for (const t of FM.install.fm['allowed-tools']) assert.ok(FM.prepare.fm['allowed-tools'].includes(t), `prepare: ${t} of /install missing from allowed-tools`)
  })

  test('no name of orchestre 0.11 outside the lines about detection, migration or the manual install', () => {
    const files = { ...Object.fromEntries(SKILLS.map(s => [`${s}/SKILL.md`, text[s]])), 'prepare/format.md': FORMAT, 'install/settings.local.template.json': read(join(PLUGIN, 'skills', 'install', 'settings.local.template.json')), 'tests/toy-repo.sh': read(join(ROOT, 'tests', 'toy-repo.sh')) }
    for (const [f, t] of Object.entries(files)) {
      let manualInstall = false
      for (const [i, l] of t.split('\n').entries()) {
        if (/^## /.test(l)) manualInstall = f === 'install/SKILL.md' && /^## 5\. Old manual install/.test(l)
        if (manualInstall) continue
        for (const re of OLD) assert.ok(!re.test(scrub(l)), `${f}:${i + 1}: name of 0.11 ${re}: ${l.trim().slice(0, 120)}`)
      }
    }
  })

  test('format.md says the format the scripts read and migrate.mjs writes', () => {
    const blocks = [...FORMAT.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map(m => ({ lang: m[1], body: m[2] }))
    const block = start => { const b = blocks.find(x => x.body.startsWith(start)); assert.ok(b, `block "${start}" not found in format.md`); return b.body }
    // Task template: keys and body sections
    const task = block('---\nid: T01')
    const keys = [...task.split('---')[1].matchAll(/^([a-z_]+):/gm)].map(m => m[1])
    assert.deepEqual(sorted(keys), sorted(['id', 'phase', 'effort', 'verification', 'challenge', ...Object.values(LEGACY.taskKeys).filter(k => !['context_budget', 'max_turns'].includes(k))]))
    assert.ok(!/context_budget|max_turns/.test(FORMAT), 'format.md names no budget key that no script reads')
    assert.deepEqual([...task.matchAll(/^## (.+)$/gm)].map(m => m[1]), Object.values(LEGACY.taskSections))
    assert.match(task, /on the branch your instructions give \(task\/T01, or\na resumed branch\)\./)
    // PROGRESS.md: title, columns, legend
    const progress = block('# PROGRESS — <name>')
    const header = progress.split('\n').find(l => l.startsWith('| ID'))
    assert.deepEqual(header.split('|').slice(1, -1).map(c => c.trim()), Object.values(LEGACY.progressColumns))
    assert.ok(progress.includes(`\n${LEGEND}\n`))
    // PREREQUISITES.md: columns, types and statuses
    const prereq = block('# PREREQUISITES — <name>')
    assert.deepEqual(prereq.split('\n').find(l => l.startsWith('| ID')).split('|').slice(1, -1).map(c => c.trim()), Object.values(LEGACY.prerequisiteColumns))
    assert.ok(prereq.includes(`Types: ${Object.values(LEGACY.prerequisiteType).join(' · ')}. Statuses: ${[...new Set(Object.values(LEGACY.prerequisiteStatus))].join(' · ')}.`))
    // HANDOFF.md: the "Entries:" line that migrate.mjs writes from the one of 0.11
    const handoff = block('# HANDOFF — <name>')
    const entries = convertHandoff('Entrées : `écart`, `angle-mort`, `décision`, `dette`, `besoin-humain`, `ticket`, `relecture`, classées `mineur` ou `majeur`.\n', {})
    assert.equal(handoff.split('\n')[1], entries.trim())
    const added = Object.values(LEGACY.handoffType).filter(t => !entries.includes(`\`${t}\``))
    assert.ok(FORMAT.includes(`also adds the types ${added.slice(0, -1).map(t => `\`${t}\``).join(', ')} and \`${added.at(-1)}\``), 'types added during a run')
    // DISCOVERY.md
    const discovery = block('# DISCOVERY — <name>')
    assert.deepEqual([...discovery.matchAll(/^## (.+)$/gm)].map(m => m[1]), Object.values(LEGACY.discoverySections).filter(s => s !== 'Context recommendations'))
    // orchestre.config.json: the keys of 0.12, and the values plan-lint accepts
    const config = JSON.parse(blocks.find(b => b.lang === 'json').body)
    assert.deepEqual(sorted(Object.keys(config)), sorted([...Object.values(LEGACY.configKeys), 'fable', 'language', 'ruling_wait_minutes']))
    assert.equal(config.evaluator, 'always'); assert.equal(config.language, 'en'); assert.equal(config.integration_branch, 'plan/<name>')
    // /orchestre:run reads every key of the config it uses (evaluator is indicative, fable is for plan-lint)
    const p5 = point(text.run, 5, 'Read `orchestre.config.json`')
    for (const k of Object.keys(config).filter(k => !['evaluator', 'fable'].includes(k))) assert.ok(p5.includes(`\`${k}\``), `/orchestre:run does not read ${k}`)
  })

  test('a plan assembled from the templates of format.md: plan-lint, progress.mjs and migrate.mjs accept it', () => {
    const blocks = [...FORMAT.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map(m => m[2])
    const b = start => blocks.find(x => x.startsWith(start)).replace(/<name>/g, 'demo')
    const { d, git } = newRepo('format-')
    const config = JSON.parse(b('{'))
    config.setup = ['npm ci']; config.shared_setup = { db: ['npm run db:test'] }
    write(join(d, 'plans', 'demo'), {
      'tasks/T01-example.md': b('---\nid: T01').replace(/^title: …$/m, 'title: Example task').replace('model_reason: "…"', 'model_reason: "example"').replace('resources: []', 'resources: [db]').replace('prerequisites: []', 'prerequisites: [D5, E1]'),
      'PROGRESS.md': b('# PROGRESS').replace('| T01 | …     |', '| T01 | Example task |'),
      'PREREQUISITES.md': b('# PREREQUISITES'),
      'HANDOFF.md': b('# HANDOFF'),
      'DISCOVERY.md': b('# DISCOVERY'),
      'orchestre.config.json': JSON.stringify(config, null, 2) + '\n',
    })
    git('switch', '-qc', 'plan/demo'); git('add', '.'); git('commit', '-qm', 'plan(demo): initial plan')
    const lint = node([join(SCRIPTS, 'plan-lint.mjs'), 'plans/demo', '--json', '--integration', 'plan/demo'], d)
    const j = JSON.parse(lint.out)
    assert.deepEqual(j.errors, [], lint.out)
    assert.equal(j.language, 'en')
    assert.deepEqual(j.prerequisites.map(x => [x.id, x.type, x.status]), [['D5', 'decision', 'open'], ['H1', 'manual', 'done'], ['E1', 'environment', 'open']])
    assert.deepEqual(j.tasks[0].open_prerequisites, ['D5', 'E1'])
    assert.equal(j.tasks[0].challenge, true, 'the template of format.md carries challenge: true, which plan-lint passes on')
    const view = node([join(SCRIPTS, 'progress.mjs'), 'view', 'plans/demo', '--stdout'], d)
    assert.equal(view.code, 0, view.out)
    assert.ok(view.out.includes('| T01 | Example task |') && view.out.includes(LEGEND))
    // The row of format.md is the one progress.mjs writes from the task of format.md, cell by cell
    const row = t => t.split('\n').find(l => l.startsWith('| T01 ')).split('|').slice(1, -1).map(c => c.trim())
    assert.deepEqual(row(read(join(d, 'plans', 'demo', 'PROGRESS.md'))), row(view.out))
    const mig = node([join(SCRIPTS, 'migrate.mjs'), 'plans/demo'], d)
    assert.equal(mig.code, 0, mig.out); assert.match(mig.out, /nothing to migrate/)
  })

  test('toy repository: English plan accepted by plan-lint; the commands of the skills run on it as written', () => {
    const d = join(tempDir('toy-'), 'repo')
    const r = spawnSync('sh', [join(ROOT, 'tests', 'toy-repo.sh'), d], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /\/orchestre:install, a new session, and \/orchestre:run plans\/demo/)
    const git = gitIn(d)
    git('switch', '-q', 'plan/demo')
    const lint = node([join(SCRIPTS, 'plan-lint.mjs'), 'plans/demo', '--json', '--integration', 'plan/demo'], d)
    const j = JSON.parse(lint.out)
    assert.equal(j.ok, true, lint.out); assert.deepEqual(j.warnings, []); assert.equal(j.language, 'en'); assert.equal(j.fable, false)
    assert.deepEqual(j.tasks.map(t => [t.id, t.model, t.status]), [['T01', 'haiku', 'todo']])
    // The view regenerated is the file as written: no drift at the first pre-flight
    const view = node([join(SCRIPTS, 'progress.mjs'), 'view', 'plans/demo', '--stdout'], d)
    assert.equal(view.out, read(join(d, 'plans', 'demo', 'PROGRESS.md')))
    assert.match(node([join(SCRIPTS, 'migrate.mjs'), 'plans/demo'], d).out, /nothing to migrate/)
    assert.equal(node([join(SCRIPTS, 'worktrees.mjs'), 'clean', 'plans/demo', '--dry-run'], d).code, 0)
    assert.match(node([join(SCRIPTS, 'status.mjs'), 'plans/demo'], d).out, /^## demo — 0\/1 task/)
    assert.equal(node([join(SCRIPTS, 'progress.mjs'), 'status', 'plans/demo'], d).code, 0)
    // The pilot's action, with the JSON of /orchestre:run: a heredoc whose delimiter is quoted (0.18.0)
    const pilot = text.run.match(/progress\.mjs pilot <plan> <<'ORCHESTRE_JSON'\n\s*(\{[^\n]+\})\n\s*ORCHESTRE_JSON\n/)
    assert.ok(pilot, 'pilot command not found')
    const json = pilot[1].replace('<id>', 'T01').replace('<reason>', 'merged by hand in the test')
    assert.deepEqual(Object.keys(JSON.parse(json)), ['task', 'status', 'reason'])
    const p = node([join(SCRIPTS, 'progress.mjs'), 'pilot', 'plans/demo', '--json', json], d)
    assert.equal(p.code, 0, p.out)
    assert.match(read(join(d, 'plans', 'demo', 'PROGRESS.md')), /\| T01 \| Hello script \|.*\| merged \|/)
    // An apostrophe, a backtick and a dollar in the reason, as they are, through the shell, in the heredoc of the skill
    assert.ok(!text.run.includes("--json '{") && !text.done.includes("--json '<object>'"), 'no JSON in single quotes left in /run or /done')
    const raw = pilot[1].replace('<id>', 'T01').replace('"merged"', '"cancelled"').replace('<reason>', "the user's choice, `x` for $HOME")
    const sh = spawnSync('sh', ['-c', `node "${join(SCRIPTS, 'progress.mjs')}" pilot plans/demo <<'ORCHESTRE_JSON'\n${raw}\nORCHESTRE_JSON`], { cwd: d, encoding: 'utf8' })
    assert.equal(sh.status, 0, sh.stderr)
    assert.ok(JSON.parse(read(join(d, 'plans', 'demo', 'progress.json'))).log.some(e => e.kind === 'pilot' && e.text.includes("the user's choice, `x` for $HOME")))
  })

  test('a plan of 0.11: the skills detect what plan-lint refuses; migrate.mjs, as they run it, converts it and keeps tache/*', () => {
    // Detection: the files plan-lint refuses next to tasks/, and taches/
    const nextTo = SRC['plan-lint'].match(/for \(const f of \[([^\]]+)\]\) if \(existsSync\(join\(dir, f\)\)\)/)[1].split(/,\s*/).map(x => x.replace(/'/g, ''))
    for (const s of ['run', 'ready']) {
      const sentence = text[s].split('\n').find(l => l.includes('is still in the French format of orchestre 0.11 or earlier'))
      assert.ok(sentence, `${s}: detection sentence`)
      for (const f of ['`<plan>/taches/`', ...nextTo.map(f => `\`${f}\``), '`<plan>/tasks/`']) assert.ok(sentence.includes(f), `${s}: ${f} not detected`)
    }
    const french = {
      'taches/T01-bonjour.md': '---\nid: T01\ntitre: Script bonjour\nphase: 1\nmodele: haiku\nraison_modele: mécanique\neffort: low\ndepend_de: []\nfichiers_possedes:\n  - src/bonjour.sh\nressources: []\nestimation_tokens: 0.2M\nverification:\n  - "sh src/bonjour.sh"\ndefinition_du_fini:\n  - "src/bonjour.sh affiche bonjour"\n---\n\n## Prompt de lancement\nTu réalises T01 sur la branche tache/T01.\n',
      'SUIVI.md': '| ID  | Titre          | Phase | Lot | Dépend de | Modèle | Statut  | Essais | Branche | Tokens est. / réels |\n|-----|----------------|-------|-----|-----------|--------|---------|--------|---------|---------------------|\n| T01 | Script bonjour | 1     | 1A  | —         | haiku  | bloquée | 1      | tache/T01 | 0,2 M / —           |\n\nStatuts : à-faire · ajoutée · fusionnée · bloquée · échec · besoin-humain · annulée\n',
      'HANDOFF.md': '# HANDOFF — demo\nEntrées : `écart`, `angle-mort`, `décision`, `dette`, `besoin-humain`, `ticket`, classées `mineur` ou `majeur`.\n',
      'PREREQUIS.md': '# PREREQUIS — demo\n\n| ID | Type | Prérequis | Statut | Preuve |\n|----|------|-----------|--------|--------|\n',
      'DISCOVERY.md': '# DISCOVERY — demo\n## Contexte existant\n',
      'orchestre.config.json': '{ "parallelisme_max": 1, "mode_par_defaut": "devia", "branche_integration": "plan/demo", "evaluateur": "systematique" }\n',
    }
    // Each case of the detection is refused by plan-lint, which names migrate.mjs
    for (const extra of [null, ...nextTo]) {
      const { d, git } = newRepo('legacy-')
      write(join(d, 'plans', 'demo'), extra ? { 'tasks/T01-x.md': '---\nid: T01\ntitle: x\nphase: 1\nverification:\n  - "true"\ndefinition_of_done:\n  - "x"\n---\n', 'orchestre.config.json': '{}', [extra]: extra.endsWith('.json') ? '{}' : '| ID | Statut |\n' } : french)
      git('add', '.'); git('commit', '-qm', 'plan')
      const lint = node([join(SCRIPTS, 'plan-lint.mjs'), 'plans/demo'], d)
      assert.notEqual(lint.code, 0, `plan-lint accepts ${extra || 'taches/'}`)
      assert.match(lint.out, /migrate\.mjs/, `plan-lint does not name migrate.mjs for ${extra || 'taches/'}`)
    }
    // The migration as the pre-flight runs it: on the integration branch, preview, then --write; tache/* stays
    const { d, git } = newRepo('migration-')
    write(join(d, 'plans', 'demo'), french)
    git('switch', '-qc', 'plan/demo'); git('add', '.'); git('commit', '-qm', 'plan(demo) : plan initial')
    git('branch', 'tache/T01')
    const preview = node([join(SCRIPTS, 'migrate.mjs'), 'plans/demo'], d)
    assert.equal(preview.code, 0, preview.out)
    assert.ok(existsSync(join(d, 'plans', 'demo', 'taches')), 'the preview wrote')
    const w = node([join(SCRIPTS, 'migrate.mjs'), 'plans/demo', '--write'], d)
    assert.equal(w.code, 0, w.out)
    const message = SRC.migrate.match(/const message = `([^`]+)`/)[1].replace('${ctx.name}', '<name>')
    for (const s of ['run', 'ready']) assert.ok(text[s].includes(`\`${message}\``), `${s}: commit message of migrate.mjs`)
    assert.equal(git('log', '-1', '--format=%s'), message.replace('<name>', 'demo') + '\n')
    const lint = JSON.parse(node([join(SCRIPTS, 'plan-lint.mjs'), 'plans/demo', '--json', '--integration', 'plan/demo'], d).out)
    assert.equal(lint.ok, true, JSON.stringify(lint.errors)); assert.equal(lint.language, 'fr')
    // The text of the task names task/T01; the Branch cell keeps the branch git really has, tache/T01
    assert.match(read(join(d, 'plans', 'demo', 'tasks', 'T01-bonjour.md')), /sur la branche task\/T01\./)
    assert.match(read(join(d, 'plans', 'demo', 'PROGRESS.md')), /\| tache\/T01 \|/)
    // The branch of git keeps its name: the command of the skills finds it
    const cmd = text.run.match(/`git branch --list "tache\/\*" --no-merged <integration branch>`/)
    assert.ok(cmd && text.ready.includes(cmd[0]))
    assert.equal(git('branch', '--list', 'tache/*', '--no-merged', 'plan/demo').trim(), '')
    git('switch', '-qc', 'tache/T02'); writeFileSync(join(d, 'x.txt'), 'x'); git('add', '.'); git('commit', '-qm', 'feat: x'); git('switch', '-q', 'plan/demo')
    assert.equal(git('branch', '--list', 'tache/*', '--no-merged', 'plan/demo').trim(), 'tache/T02')
    // Fix here on its branch: this run's task/<id>*, then, for a plan migrated from 0.11, tache/<id>*, the most recent
    assert.ok(text.run.includes('If `branch` is null or missing from git, take the most recent of `git branch --list "task/<id>*" --sort=-committerdate`; if there is none, for a plan migrated from orchestre 0.11, the most recent of `git branch --list "tache/<id>*" --sort=-committerdate`'))
    assert.ok(text.run.includes('first brought up to date with the integration branch (`git merge <integration branch>`, never a rebase)'))
  })

  test('pre-flight: the migration comes before every script that refuses a plan of 0.11; one confirmation of a stopped run', () => {
    const nothing = SRC.migrate.match(/already in the 0\.12 format, nothing to migrate/)
    assert.ok(nothing)
    for (const s of ['run', 'ready']) {
      const t = text[s]
      const at = x => { const i = t.indexOf(x); assert.ok(i >= 0, `${s}: ${x} not found`); return i }
      const migration = at('scripts/migrate.mjs <plan>`, from the main checkout, on the integration branch.')
      for (const x of ['worktrees.mjs clean <plan>', 'plan-lint.mjs <plan> --', ...(s === 'run' ? ['progress.mjs view <plan>'] : [])]) assert.ok(migration < at(x), `${s}: ${x} comes before the migration`)
      assert.ok(t.includes(`if it answers "${nothing[0]}", go on`), `${s}: answer of the preview`)
      assert.ok(t.includes('If the user declines'), `${s}: refusal of the migration`)
      assert.ok(at('scripts/settings.mjs check`') < migration, `${s}: the settings are checked before the migration`)
    }
    const prep = x => { const i = text.prepare.indexOf(x); assert.ok(i >= 0, `prepare: ${x}`); return i }
    assert.ok(prep('- A git repository on its base branch') < prep('scripts/settings.mjs check`') && prep('scripts/settings.mjs check`') < prep('- Name of the plan:'), 'prepare: the install after the git check, before the name of the plan')
    assert.ok(prep('A folder `plans/<name>/` already written for orchestre is not a plan to convert') < prep('scripts/settings.mjs check`'))
    // /run: the stopped run confirmed at the migration also holds for worktrees.mjs; /ready: the confirmation at the start holds
    assert.ok(text.run.includes('run it again with `--write --run-stopped`, and that answer also holds for `worktrees.mjs clean` at point 6'))
    assert.ok(text.run.includes('If the user said at the migration or at the rulings (point 4) that the run is stopped, run it with `--run-stopped` straight away.'))
    assert.ok(text.ready.includes('the user confirmed at the start that no run is active, so run it again with `--write --run-stopped`'))
    assert.ok(text.ready.includes('Never during a run of the orchestrator: first have the user confirm that no run is active'))
    // /ready migrates on the integration branch only
    assert.ok(text.ready.includes('If the integration branch does not exist yet, do not migrate'))
    // Language before the plan's is known
    for (const s of ['run', 'ready']) assert.ok(text[s].includes('and for a plan of orchestre 0.11 not migrated yet, talk to the user in the language of the conversation'), `${s}: language before the migration`)
  })

  test('commit messages and fixed lines: the names validated for 0.12, consistent with the scripts and the workflow', () => {
    const NAMES = {
      install: ['`chore: exclude plans/ and .claude/ from the formatter and linter`', '`chore: remove the manual install of the orchestrator (replaced by the orchestre plugin)`'],
      prepare: ['`plan(<name>): initial plan`', '`decision · major · <ID>: … (settled by the user)`', '"Language of the plan?"', '"Use fable for this plan?"'],
      ready: ['`ready(<name>): <short verdict>`, the short verdict in English', '"Checked by /orchestre:ready on <date>: <one-line verdict>" (`date +%F`', '"confirmed by the user on <date>" (`date +%F`)', '`decision · major · <ID>: … (settled by the user)`'],
      run: ['`progress: PROGRESS.md regenerated by progress.mjs`', '`chore: exclude plans/ and .claude/ from the formatter and linter`', '`progress(<id>): <status> by hand`', 'the message "task <id>: <title>"', '`decision · major · <ID>: … (settled by the user)`', 'line "Checked by /orchestre:ready"'],
    }
    for (const [s, names] of Object.entries(NAMES)) for (const x of names) assert.ok(text[s].includes(x), `${s}: ${x}`)
    assert.ok(SRC.migrate.includes('Checked by /orchestre:ready on ${v[1]}: ${v[2]}'))
    assert.ok(WF.includes('-m "task ${t.id}: '), 'merge message of the workflow')
    assert.ok(SRC.progress.includes('`progress: rulings ${ids.join') && text.run.includes('its commit `progress: rulings …`'), 'commit of apply, named by the skill')
    assert.ok(WF.includes('(settled by the user)'))
  })

  test('language: asked by /prepare for each plan, shown by /ready, passed by /run; /install leaves it alone', () => {
    // Two options always (the question tool needs 2 to 4), "Other" added by the tool
    assert.match(text.prepare, /^- Language of the plan's free text \(`language`[^\n]*"Language of the plan\?", with two options: the language of the conversation first, recommended, then English; when the conversation is in English, the second option is the language of the source plan for a conversion, French otherwise\.[^\n]*short code \(`fr`, `en`, `es`…\)/m)
    assert.ok(text.prepare.includes('`language` (step 0)'), '/prepare writes language in the config')
    assert.ok(text.ready.includes('`language`. Say the plan\'s `language` in one line'))
    assert.match(SRC['plan-lint'], /language: typeof language === 'string'/)
    assert.ok(text.run.includes('`language`: `language` of the config, as is, `"en"` when absent'))
    assert.ok(!/`language`/.test(text.install), '/install asks nothing about language')
    for (const s of ['run', 'ready']) assert.ok(text[s].includes('in the plan\'s language: `language` of `orchestre.config.json`, `"en"` when absent'), `${s}: language of the pilot`)
  })

  test('version (0.15.0): the README badge and a CHANGELOG section follow plugin.json', () => {
    const version = JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version
    const badges = [...read(join(ROOT, 'README.md')).matchAll(/badge\/orchestre-([0-9.]+)-/g)].map(m => m[1])
    assert.deepEqual(badges, [version], 'one orchestre badge, at the version of plugin.json')
    assert.ok(read(join(ROOT, 'CHANGELOG.md')).includes(`\n## ${version} `), `CHANGELOG.md: section ## ${version}`)
  })

  test('splitting rule (0.15.0): one rule in the format, cited by /prepare, /run, the replanner and the workflow', () => {
    assert.ok(FORMAT.includes('- Own task only for a reason:'), 'format.md defines the rule')
    for (const reason of ['parallel:', 'contract:', 'risk:', 'size:']) assert.ok(FORMAT.includes(`  - ${reason}`), `format.md: reason ${reason}`)
    assert.ok(text.prepare.includes('"Own task only for a reason"'), '/prepare cites the rule')
    assert.ok(text.run.includes('"Own task only for a reason"') && text.run.includes('"Group these <N> findings?"'), '/run: pilot tasks follow the rule')
    assert.ok(read(join(PLUGIN, 'agents', 'replanner.md')).includes('before adding a task, prefer, in this order'), 'replanner: amend, group, then add')
    assert.ok(WF.includes('Before adding a task, prefer amending a task not yet started'), 'workflow instructions of the replanner')
  })

  test('agents without MCP tools (0.18.0): the workers inherit none, the other agents list their tools without any MCP', () => {
    for (const a of AGENTS) {
      const fm = read(join(PLUGIN, 'agents', `${a}.md`)).match(/^---\n([\s\S]*?)\n---\n/)[1]
      const tools = (fm.match(/^tools:\s*(.*)$/m) || [])[1]
      if (tools) assert.ok(!/mcp__/.test(tools), `${a}: an MCP tool among its tools`)
      // Without a tools field, an agent inherits every tool of the session, the user's MCP servers included (code.claude.com/docs/en/sub-agents)
      else assert.match(fm, /^disallowedTools:\s*"?mcp__\*"?\s*$/m, `${a}: no tools field and no disallowedTools: mcp__*`)
    }
    assert.ok(['worker', 'isolated-worker'].every(a => AGENTS.includes(a)))
  })

  test('digest of the plan (0.18.1): the same planDigest in plan-lint and in the workflow, which reads plan-lint --reader; the plan-reader copies it', () => {
    const fn = t => (t.match(/\nfunction planDigest\(p\) \{\n[\s\S]*?\n\}/) || [''])[0]
    assert.ok(fn(WF).length > 100, 'planDigest missing from run-phase.js')
    assert.equal(fn(SRC['plan-lint']), fn(WF), 'planDigest differs between scripts/plan-lint.mjs and workflows/run-phase.js')
    assert.ok(WF.includes('--reader --phase ${PHASE}') && !/plan-lint[^\n]*--json/.test(WF.replace(/\/\/[^\n]*/g, '')), 'the workflow reads plan-lint --reader, not --json')
    // The fields the workflow requires of the copy: those --reader prints, digest included
    const schema = WF.match(/const PLAN_S = S\(\{([\s\S]*?)\n/)[1]
    for (const k of ['ok', 'errors', 'tasks', 'all', 'max_phase', 'digest']) assert.ok(schema.includes(`${k}: `), `PLAN_S: ${k}`)
    const reader = read(join(PLUGIN, 'agents', 'plan-reader.md'))
    assert.ok(reader.includes('`digest` included, character for character') && reader.includes('plan-lint --reader'), 'plan-reader.md')
    // The skills keep --json, which does not change
    for (const s of ['ready']) assert.ok(text[s].includes('--json --integration'), s)
    assert.ok(!SKILLS.some(s => text[s].includes('--reader')), 'a skill reads --reader: it is the JSON of the workflow')
  })

  test('start of a task in a worktree (0.18.2): the isolated worker runs no progress command, the clerk notes its start', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    // Claude Code's isolation guard refuses the command to an agent isolated in a worktree: its rules no longer describe one
    assert.ok(agent('isolated-worker').includes('you run no progress command (`progress.mjs`)'), 'isolated-worker.md: no progress command')
    assert.ok(!/ORCHESTRE_JSON|progress_ok|heredoc/.test(agent('isolated-worker')), 'isolated-worker.md still describes a progress command to run')
    // The agents of the main checkout keep theirs
    for (const a of ['worker', 'verifier', 'evaluator', 'integrator', 'scribe', 'plan-reader']) assert.ok(agent(a).includes('ORCHESTRE_JSON'), `${a}.md: rule of the progress command`)
    for (const x of ['progress.mjs step', 'progress.mjs run-end', 'Start of a task: the progress command is your only command']) assert.ok(agent('clerk').includes(x), `clerk.md: ${x}`)
    // The workflow gives the step to the clerk, and none to the isolated worker
    assert.ok(WF.includes("if (isolated) await noteStart(t, workerModel)") && WF.includes("label: `${t.id} · start`, agentType: AG('clerk')"), 'run-phase.js: the clerk notes the start')
    assert.ok(WF.includes("`${isolated ? '' : pStep(t.id, 'worker', { isolated: false, model, ...withoutOf(wo) })}Task"), 'run-phase.js: no step in the instructions of the isolated worker')
  })

  test('digest of the scope (0.19.0): the same scopeDigest in plan-lint and in the workflow, which reads the copy of plan-lint --scope; each field changes it, marker included', () => {
    const fn = t => (t.match(/\nfunction scopeDigest\(p\) \{\n[\s\S]*?\n\}/) || [''])[0]
    assert.ok(fn(WF).length > 100, 'scopeDigest missing from run-phase.js')
    assert.equal(fn(SRC['plan-lint']), fn(WF), 'scopeDigest differs between scripts/plan-lint.mjs and workflows/run-phase.js')
    const load = t => new Function(fn(t) + '\nreturn scopeDigest')()
    const lint = load(SRC['plan-lint']), wf = load(WF)
    const skip = { file: 'tests/x.test.mjs', line: 3, marker: '.skip(' }
    const base = { task: 'T04', branch: 'task/T04', files: ['a.js', 'tests/x.test.mjs'], outside: ['a.js'], tests_removed: ['tests/y.test.mjs'], skips_added: [skip] }
    assert.equal(wf(base), lint(base))
    const variants = { task: { task: 'T05' }, branch: { branch: 'task/T04-r2' }, files: { files: ['a.js'] }, outside: { outside: [] }, tests_removed: { tests_removed: ['docs/latest.md'] },
      'skips_added.file': { skips_added: [{ ...skip, file: 'tests/z.test.mjs' }] }, 'skips_added.line': { skips_added: [{ ...skip, line: 4 }] }, 'skips_added.marker': { skips_added: [{ ...skip, marker: '.only(' }] } }
    for (const [field, change] of Object.entries(variants)) {
      const v = { ...base, ...change }
      assert.equal(wf(v), lint(v), `${field}: the two copies differ`)
      assert.notEqual(wf(v), wf(base), `${field}: not covered by the digest`)
    }
    // A field left out reads as empty, as for planDigest
    assert.equal(wf({ ...base, outside: undefined }), wf({ ...base, outside: [] }))
  })

  test('digest of the payloads (0.20.0): the same payloadDigest in progress.mjs and in the workflow, which puts _digest in each progress command and reads the output of close through its digest', () => {
    const fn = t => (t.match(/function payloadDigest\(p, skip = '_digest'\) \{\n[\s\S]*?\n\}/) || [''])[0]
    assert.ok(fn(WF).length > 100, 'payloadDigest missing from run-phase.js')
    assert.equal(fn(SRC.progress), fn(WF), 'payloadDigest differs between scripts/progress.mjs and workflows/run-phase.js')
    const wf = new Function(fn(WF) + '\nreturn payloadDigest')()
    assert.equal(wf({ task: 'T01', status: 'merged', issues: [] }), 'e4a3b3bf', 'the fixed vector of tests/progress.test.mjs')
    // Keys sorted at every level; the field skipped is left out at the top level only
    assert.equal(wf({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } }), wf({ a: { c: [3, { e: 5, f: 4 }], d: 2 }, b: 1 }))
    assert.equal(wf({ a: 1, _digest: 'x' }), wf({ a: 1 })); assert.notEqual(wf({ a: { _digest: 'x' } }), wf({ a: {} }))
    assert.equal(wf({ a: 1, digest: 'x' }, 'digest'), wf({ a: 1 }, 'digest')); assert.notEqual(wf({ a: 1, digest: 'x' }), wf({ a: 1 }))
    assert.ok(WF.includes('heredocJson({ ...E, _digest: payloadDigest(E) })'), 'run-phase.js: _digest in every progress command')
    assert.ok(WF.includes("x.digest === payloadDigest(x, 'digest')"), 'run-phase.js: the output of close read through its digest')
  })

  test('close of a task (0.20.0): the clerk or the scribe switches to the integration branch, then runs close; the scribe no longer writes HANDOFF.md, a task nor an amendment', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const scribe = agent('scribe'), clerk = agent('clerk')
    const inWF = x => WF.includes(x.replace(/`/g, '\\`'))
    assert.ok(scribe.includes('Close of a task (`progress.mjs close`, since 0.20.0): you no longer write HANDOFF.md, a task nor an amendment'), 'scribe.md')
    assert.ok(inWF('Never write HANDOFF.md, PROGRESS.md, a task or an amendment yourself, and make no commit: the close command does.'), 'run-phase.js: the instruction of close')
    assert.ok(inWF('`git switch ${INTEG}`. If it fails, run nothing else'), 'run-phase.js: the switch, step 1 of the close')
    for (const x of ['`node …/progress.mjs close …`', 'Close of a task: first `git switch <integration branch>`', '`test -e <path>`', '`digest` included, character for character']) assert.ok(clerk.includes(x), `clerk.md: ${x}`)
    // The commands of the close are allowed to the agents by the template of /orchestre:install
    const allow = JSON.parse(read(join(PLUGIN, 'skills', 'install', 'settings.local.template.json'))).permissions.allow
    for (const r of ['Bash(git switch *)', 'Bash(test -e *)']) assert.ok(allow.includes(r), `template: ${r}`)
  })

  test('scope check and proofs (0.19.0): the rules of verifier.md and evaluator.md match the instructions of the workflow', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const verifier = agent('verifier'), evaluator = agent('evaluator')
    // The workflow's texts are in template literals: a backtick there is written \`
    const inWF = x => WF.includes(x.replace(/`/g, '\\`'))
    // Verifier: the scope check first, from the main checkout, its JSON copied in "scope"; never a failure nor a forbidden command
    assert.ok(WF.includes('--scope ${t.id} --branch ${r.branch} --integration ${INTEG}'), 'run-phase.js: the scope command')
    assert.match(WF, /const VERIF_S = S\(\{[^\n]*scope: SCOPE_S/, 'VERIF_S: scope')
    for (const x of ['First, the scope check your instructions give (`plan-lint.mjs … --scope …`), from the folder you start in (the main checkout), without a `cd`', '`digest` included, character for character', 'the workflow checks the copy against the digest', 'cite it neither among the failures nor in `forbidden`']) assert.ok(verifier.includes(x), `verifier.md: ${x}`)
    for (const x of ['First, from the folder you start in (the main checkout), without a `cd`', '`digest` included, character for character', 'the workflow checks the copy against the digest', 'cite it neither among the failures nor in "forbidden"']) assert.ok(inWF(x), `run-phase.js: ${x}`)
    // Evaluator: the proofs, with the four kinds of the schema
    const by = JSON.parse(WF.match(/const PROOF_BY = (\[[^\]\n]*\])/)[1].replace(/'/g, '"'))
    assert.deepEqual(by, ['diff', 'test', 'command', 'report'])
    for (const b of by) { assert.ok(evaluator.includes(`\`${b}\``), `evaluator.md: ${b}`); assert.ok(inWF(`\`${b}\``), `run-phase.js: ${b}`) }
    for (const k of ['criterion', 'by', 'ref']) { assert.ok(evaluator.includes(`\`${k}\``), `evaluator.md: ${k}`); assert.ok(WF.includes(`"${k}"`), `run-phase.js: ${k}`) }
    assert.ok(evaluator.includes('On a pass, return `proofs`: one entry per criterion of `definition_of_done`') && WF.includes('On a pass, return "proofs": one entry per criterion of the definition of done'))
    for (const x of ['(only a result of code 0 proves)', '(only for a criterion that asks for report content)']) { assert.ok(evaluator.includes(x), `evaluator.md: ${x}`); assert.ok(WF.includes(x), `run-phase.js: ${x}`) }
    // Evaluator: the facts of the scope, the rule on a removed or skipped test, the path heuristic; it no longer reads the scope itself
    for (const x of ['do not read the scope yourself', 'a test deleted or skipped is a gap, unless the definition of done asks for it',
      'lists the paths containing `test` or `spec` (case-insensitive), which can include files that are not tests (such as `docs/latest.md`): such a file is not a gap by itself.']) {
      assert.ok(evaluator.includes(x), `evaluator.md: ${x}`)
      assert.ok(inWF(x) || inWF(x[0].toUpperCase() + x.slice(1)), `run-phase.js: ${x}`)
    }
    assert.ok(!evaluator.includes('Also check that the diff touches no file outside'), 'evaluator.md: the scope is the workflow\'s')
    assert.ok(evaluator.includes('When your instructions say the scope check could not be read, check these points yourself') && WF.includes('could not be read: check yourself, in the diff'), 'fallback without the facts')
  })

  test('fixes before 0.20.0: the plan reader runs apply, the scribe no ruling; the skill run reads the stops of close and apply as the workflow writes them; docs/reference.md describes close, the return and the two paths', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const reader = agent('plan-reader'), scribe = agent('scribe')
    // A definition of the workflow, up to the next top-level const
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // The plan reader that opens the run: run-start, then apply (the script commits, not the agent), then plan-lint
    const readerBody = frontmatter(reader).body
    const at = ['1. `progress.mjs run-start`', '2. `progress.mjs apply`', '3. The plan-lint command'].map(x => readerBody.indexOf(x))
    assert.ok(at.every(i => i > 0) && at[0] < at[1] && at[1] < at[2], `plan-reader.md: run-start, apply, then plan-lint: ${at}`)
    assert.ok(/^description: [^\n]*progress\.mjs run-start, then progress\.mjs apply/m.test(reader), 'plan-reader.md: its description names run-start and apply')
    assert.ok(reader.includes('return its one line of JSON in `apply` exactly as printed') && reader.includes('`apply_ok=true`') && reader.includes('`apply_ok=false`, the first line of its error in `apply_error`, and stop there: no plan-lint'), 'plan-reader.md: apply, apply_ok, apply_error')
    assert.ok(reader.includes('The script writes and commits, not you: running it is allowed') && reader.includes('You change nothing yourself: you edit no file and make no commit'), 'plan-reader.md: the commit of apply is the script\'s')
    // Each field it names is in the schema of the plan reader and in its instructions
    const schema = WF.match(/const PLAN_S = S\(\{([\s\S]*?)\n/)[1], prompts = ['pRunStart', 'pApply', 'pReader'].map(def).join('\n')
    const fields = codeSpans(reader).map(x => x.replace(/=(true|false)$/, '')).filter(x => /^[a-z]+(?:_[a-z]+)*$/.test(x))
    for (const f of ['apply', 'apply_ok', 'apply_error']) assert.ok(fields.includes(f), `plan-reader.md: ${f}`)
    for (const f of fields) {
      assert.ok(schema.includes(`${f}: `), `plan-reader.md names ${f}, absent from PLAN_S`)
      assert.ok(prompts.includes(f), `plan-reader.md names ${f}, absent from the instructions of the plan reader`)
    }
    // The scribe: no ruling and no run start any more; the progress commands it names are those the workflow sends it
    assert.ok(!/\bruling/i.test(scribe) && !scribe.includes('run-start'), 'scribe.md: a ruling or a run start')
    const pc = def('pClose'), sent = new Set([...pc.matchAll(/progressCmd\('([a-z-]+)'/g)].map(m => m[1]))
    if (pc.includes('pStep(')) sent.add('step')
    assert.ok(!/progressCmd\(|pStep\(|pRunStart\(|pApply\(/.test(def('pScribe') + def('pUpdates')), 'run-phase.js: the scribe without progress gets no progress command')
    assert.ok(WF.includes("{ agentType: AG('scribe'), model: 'sonnet', effort: EFFORT.scribe }") && WF.includes('ask(pClose(t, final, E,'), 'run-phase.js: the scribe gets pClose')
    const named = [...scribe.matchAll(/progress\.mjs ([a-z-]+)/g)].map(m => m[1])
    assert.ok(named.length > 0, 'scribe.md: names no progress command')
    for (const c of named) assert.ok(sent.has(c), `scribe.md names progress.mjs ${c}, which the workflow does not send to the scribe`)
    // The stops of a close the skill run reads: titles written by the workflow, and what the pilot does
    const titles = [...WF.matchAll(/humanIssue\(t\.id, `(Progress of \$\{t\.id\}[^`]*)`/g)].map(m => m[1].replace(/\$\{t\.id\}/g, '<id>'))
    const citedTitles = [...text.run.matchAll(/A stop issue `(Progress of [^`]+)`/g)].map(m => m[1])
    for (const t of ['Progress of <id>: output of close not read', 'Progress of <id> not committed']) assert.ok(citedTitles.includes(t), `run: the stop ${t} is not handled`)
    for (const t of citedTitles) assert.ok(titles.includes(t), `run: cites a stop the workflow does not write: ${t}`)
    const stopText = t => { const i = text.run.indexOf(`A stop issue \`${t}\``); return text.run.slice(i, text.run.indexOf(' A ', i + 20)) }
    const notRead = stopText('Progress of <id>: output of close not read')
    for (const w of ['close ran and has already committed', 'read the commit `progress(<id>): <status>` on the integration branch and HANDOFF.md under `## <id>`', 'Never run `progress.mjs close` again by hand']) assert.ok(notRead.includes(w), `run: output of close not read without "${w}"`)
    assert.ok(WF.includes('Read the commit "progress(${t.id}): ${final}" on ${INTEG} and HANDOFF.md under "## ${t.id}" before the next run.'), 'run-phase.js: the context of an output of close not read')
    const notCommitted = stopText('Progress of <id> not committed')
    for (const w of ['whose context lists `HANDOFF entries not written`', 'before the new run, write these entries under `## <id>` in HANDOFF.md', 'then commit them on the integration branch, together with `<plan>/DISCOVERY.md` if `git status` shows it modified']) assert.ok(notCommitted.includes(w), `run: close not committed without "${w}"`)
    assert.ok(WF.includes('HANDOFF entries not written: ${JSON.stringify(lost)}'), 'run-phase.js: the context of a refused close lists the entries not written')
    // An issue without an entry in ISSUES.json: an answer recorded as a text; its options offered only when the workflow return gives them. A refused ruling: open again only when apply reopened it
    const noEntry = text.run.slice(text.run.indexOf('So does an issue of `progress.json` that has no entry in `ISSUES.json`'), text.run.indexOf(' With at least two issues'))
    for (const w of ['since `apply` refuses an option whose actions it does not know: its answer is always recorded as a text', 'When the workflow return gives its options', 'offer them, write the actions of the chosen option by hand as said above, then record `rule` with the text `option <id>: <description>`', 'otherwise, offer no option and ask for a free answer']) assert.ok(noEntry.includes(w), `run: an issue without an ISSUES.json entry without "${w}"`)
    assert.ok(!noEntry.includes('offer no option and ask for a free answer, since'), 'run: an issue without an ISSUES.json entry is no longer always a free answer without options')
    for (const w of ['An issue is open again only when apply reopened it', 'is dropped, and nothing is reopened']) assert.ok(text.run.includes(w) && WF.includes(w),`run and run-phase.js: "${w}"`)
    // merged_unclosed: rule refuses these issues, the pilot writes them by hand, plan-lint before the commit
    const mu = text.run.slice(text.run.indexOf('A non-empty `merged_unclosed`'), text.run.indexOf('An entry with `merge: "unknown"`'))
    assert.ok(mu.includes('so `rule` refuses them'), 'run: rule refuses the issues of merged_unclosed')
    assert.match(mu, /`decision · major · <title>: option <id> settled by the user — <description>`[^\n]*run plan-lint until "valid plan", then commit on the integration branch/, 'run: plan-lint before the commit of a ruling written by hand')
    assert.ok(mu.includes('Every other issue goes through `rule`'), 'run: every issue outside merged_unclosed goes through rule')
    // docs/reference.md: close, ruling.commit, the dependency added on an overlap, the return of 0.20.0, the two paths
    const REF = read(join(ROOT, 'docs', 'reference.md'))
    const req = WF.match(/const CLOSE_OUT_S = S\(\{[^\n]*\}, \[([^\]]+)\]\)/)[1].split(/,\s*/).map(x => x.replace(/'/g, ''))
    const from = REF.indexOf('- `progress.mjs close <plan>`'), closeDoc = REF.slice(from, REF.indexOf('\n', from))
    // `waits` is required since 0.22.1 (it is always printed): the doc line lists it with the other fields
    assert.ok(req.includes('waits'), 'CLOSE_OUT_S requires waits')
    assert.ok(from > 0 && closeDoc.includes(`\`{ ${req.join(', ')} }\``), `docs/reference.md: the output of close, ${req.join(', ')}`)
    assert.ok(!/Optional fields of the outputs: `waits`/.test(REF), 'reference.md: waits is no longer an optional field')
    for (const w of ['`entries`', '`discarded_amendments`', '`added_tasks`, `{ id, title, phase, content }`, a task file being written only when `content` is given', '`issues`, whole', '`auto: <option id>`', 'and commits them', 'in one commit `progress(<id>): <status>`']) assert.ok(closeDoc.includes(w), `docs/reference.md: close without ${w}`)
    assert.ok(REF.includes('`ruling.commit` stays null in ISSUES.json, for a user ruling and for `auto`') && REF.includes('The commit is in the `commit` field of the output of `apply` (of `close` for `auto`)'), 'docs/reference.md: ruling.commit')
    assert.ok(REF.includes('`amendment · minor · <id>: depends on <other>, added automatically: …`') && SRC.progress.includes('depends on ${d.on}, added automatically: '), 'docs/reference.md: the dependency added on an overlap')
    assert.ok(REF.includes('`rulings_refused`, `[{ issue, option, text, reason }]`, comes with status `awaiting-ruling` and no `stop_issue`') && REF.includes('`rulings_applied` lists the rulings `apply` applied at the start of the run, `[{ issue, task, option, text }]`'), 'docs/reference.md: the return of 0.20.0')
    const prefixes = [...REF.matchAll(/`detail` that starts with "([^"]+)"/g)].map(m => m[1])
    for (const x of ['progress: rulings not applied (apply)', 'progress: output of apply not read']) assert.ok(prefixes.includes(x), `docs/reference.md: the detail "${x}"`)
    for (const x of prefixes) assert.ok(WF.includes(x), `docs/reference.md cites a detail the workflow does not write: ${x}`)
    assert.ok(REF.includes('then records the answer with `rule`; `apply` writes it into the plan at the pre-flight of the next run, or during a run') && REF.includes('those of `merged_unclosed` (a return with a task merged and not closed, with or without the circuit breaker) reached neither `progress.json` nor ISSUES.json, so `rule` refuses them') && REF.includes('runs plan-lint until "valid plan", then commits on the integration branch'), 'docs/reference.md: the two paths')
  })

  test('fixes after EV2 (0.21.0): upgrading.md says which run applies a ruling of 0.19.0; the skill run settles the issues of a task whose progress was not committed by a free answer; docs/reference.md names the issue of a rejected automatic decision', () => {
    const UP = read(join(ROOT, 'docs', 'upgrading.md')), REF = read(join(ROOT, 'docs', 'reference.md'))
    const step1 = UP.slice(UP.indexOf('## From 0.19.0 to 0.20.0'), UP.indexOf('\n2. ', UP.indexOf('## From 0.19.0 to 0.20.0')))
    assert.ok(step1.includes('only the next 0.19.0 run applies a ruling settled on 0.19.0'), 'upgrading.md, step 1: only the next 0.19.0 run applies a ruling settled on 0.19.0')
    for (const w of ['write the actions of the chosen option by hand', "mark the issue settled with 0.19's `progress.mjs ruling`", 'answer it with a text after the update']) assert.ok(step1.includes(w), `upgrading.md, step 1: ${w}`)
    assert.ok(text.run.includes('The issues of a task whose progress was not committed are settled by a free answer'), 'run: the issues of a task whose progress was not committed are settled by a free answer')
    assert.ok(text.run.includes('then write the actions of the chosen option by hand, as for `merged_unclosed`'), 'run: the pilot writes the actions of the chosen option by hand')
    assert.ok(text.run.includes('A context that also lists `Automatic decisions not taken`: do not write those lines') && WF.includes(' Automatic decisions not taken, their issues back in open_issues: '), 'run and run-phase.js: the automatic decisions of a refused close')
    assert.ok(REF.includes('`{ id, issue, title, reason }` for each path an automatic decision cites'), 'docs/reference.md: the issue of a rejected automatic decision in the output of close')
    assert.ok(REF.includes('`raised without its actions (its close was not written): settle it with a free answer`') && SRC.progress.includes("'raised without its actions (its close was not written): settle it with a free answer'"), 'docs/reference.md: the reason run-end gives')
  })

  test('answering during the run (0.21.0): the clerk runs wait again while it says again, outside the exclusive queue, and apply in it; the outputs of close and apply declare waits and done; no new arg', () => {
    const clerk = read(join(PLUGIN, 'agents', 'clerk.md'))
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // The rules of the clerk are those its instructions give
    for (const x of ['`node …/progress.mjs wait …`', 'while that line says `"again":true`, run the same command again, unchanged, in a new call, without a timeout of your own', 'Once it says `"again":false`, return that last line in `wait`', 'Rulings of the run (`node …/progress.mjs apply …`, without JSON): first `git switch <integration branch>`']) assert.ok(clerk.includes(x), `clerk.md: ${x}`)
    assert.match(clerk, /^description: [^\n]*scripts\/progress\.mjs wait[^\n]*scripts\/progress\.mjs apply/m, 'clerk.md: its description names wait and apply')
    const pw = def('pWait'), pa = def('pApplyRun')
    for (const x of ['While that line says "again":true, run the same command again, unchanged, without a timeout of your own', 'Once it says "again":false, return that last line in "wait"', "progressCmd('wait', { task: t.id, issues: ids })"]) assert.ok(pw.includes(x), `pWait: ${x}`)
    assert.ok(pa.includes("\\`git switch ${INTEG}\\`. If it fails, run nothing else") && pa.includes('block(APPLY_CMD)'), 'pApplyRun: the switch, then apply')
    // The wait outside the exclusive queue, apply in it; both by the clerk
    assert.ok(WF.includes("ask(pWait(t, ids, again), { label: `${t.id} · wait`, agentType: AG('clerk')") && !/exclusive\(\(\) => ask\(pWait/.test(WF), 'run-phase.js: the wait, by the clerk, outside the exclusive queue')
    assert.ok(WF.includes("exclusive(() => ask(pApplyRun(), { label: 'rulings · apply', agentType: AG('clerk')"), 'run-phase.js: apply, by the clerk, in the exclusive queue')
    // The outputs the workflow reads, as progress.mjs prints them: waits of close, the fields of wait, done of apply
    assert.match(def('CLOSE_OUT_S'), /waits: WAITS_S/, 'CLOSE_OUT_S declares waits')
    assert.ok(SRC.progress.includes('pending: r.doc.pending_rulings.map(x => x.issue), waits: r.waits,'), 'progress.mjs: close prints waits')
    assert.ok(WF.includes("commit: nullable('string'), done: strs,") && SRC.progress.includes('if (dids.length) result.done = []'), 'APPLY_S declares done')
    const outKeys = (WF.match(/const WAIT_OUT_S = S\(\{[^\n]*\}, \[([^\]]+)\]\)/) || [])[1] || ''
    assert.deepEqual(outKeys.split(/,\s*/).map(x => x.replace(/'/g, '')), ['task', 'settled', 'released', 'timeout', 'again', 'digest'], 'WAIT_OUT_S')
    assert.ok(SRC.progress.includes('out = { task: t.id, settled: [], released: [], timeout: [] }') && SRC.progress.includes('const res = { ...out, again: next !== Infinity }'), 'progress.mjs: the output of wait')
    // The duration and the deadline come from progress.mjs: the workflow reads no arg for them
    assert.ok(!/\bA\.(ruling_wait|wait|until|deadline)/.test(WF), 'run-phase.js: an arg for the wait')
  })

  test('pilot skills (0.21.0): the commands, the config key and the fields the skills and docs cite exist in the scripts and the workflow', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), CONF = read(join(ROOT, 'docs', 'configuration.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md'))
    const usage = (SRC.progress.match(/const USAGE = '([^']+)'/) || [])[1] || ''
    const cmds = usage.slice(usage.indexOf('<') + 1, usage.indexOf('>')).split('|')
    // The commands the docs and the skill run cite are commands of progress.mjs, and the docs describe the four added
    for (const c of ['wait', 'release', 'did', 'undid', 'rule', 'unrule', 'apply']) assert.ok(cmds.includes(c), `progress.mjs: command ${c}`)
    for (const c of ['wait', 'release', 'did', 'undid']) assert.ok(REF.includes('`progress.mjs ' + c + ' <plan>`'), `reference.md describes ${c}`)
    for (const m of text.run.matchAll(/progress\.mjs (\w[\w-]*)/g)) assert.ok(cmds.includes(m[1]) || m[1] === 'mjs', `run: progress.mjs ${m[1]} exists`)
    for (const m of REF.matchAll(/`progress\.mjs ([a-z-]+)(?: <plan>)?`/g)) assert.ok(cmds.includes(m[1]), `reference.md: progress.mjs ${m[1]} exists`)
    // run: apply in the pre-flight, ready only reports, and during a run the only writes are rule, release and did
    assert.ok(text.run.includes('progress.mjs apply <plan>`, from the main checkout'), 'run: apply in the pre-flight')
    const runApply = text.run.indexOf('progress.mjs apply <plan>`, from the main checkout'), runLint = text.run.indexOf('7. `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-lint.mjs')
    assert.ok(runApply > 0 && runLint > runApply && text.run.indexOf('5. Read `orchestre.config.json`') > runApply, 'run: apply comes before the plan-lint and prerequisite check of point 7')
    const choices = text.run.slice(text.run.indexOf("## 2. The user's choices"), text.run.indexOf('## 3.'))
    assert.ok(choices.includes('were listed, offered for withdrawal and applied at point 4 of the pre-flight') && !choices.includes('(point 9) applies') && !choices.includes('`pending_rulings`'), 'run: section 2 cites the point that holds apply, and lists nothing left after it')
    assert.ok(text.ready.includes('`pending_rulings`') && text.ready.includes('`pending_done`') && text.ready.includes('never apply them here'), 'ready: reports, never applies')
    assert.ok(!text.ready.includes('progress.mjs apply <plan>'), 'ready: no apply command')
    const during = text.run.slice(text.run.indexOf('## During a run'), text.run.indexOf('## Context'))
    assert.ok(during.includes('The only writes you may make during a run are `/orchestre:done` (') && during.includes('`progress.mjs rule`, `release`') && during.includes('and `did`') && during.includes('no other write is allowed'), 'run: during a run, /orchestre:done (0.23.0), rule, release and did only')
    assert.ok(text.run.includes('## "Your turn", kept up to date') && text.run.includes('record it at once, without being asked') && text.run.includes('never what you judge done yourself'), 'run: the pilot records what the user says is dealt with (0.23.0)')
    assert.ok(FM.done.fm.description.includes('on your own, without being asked') && FM.done.body.includes('## On your own'), 'done: Claude closes what the user says is dealt with (0.23.0)')
    assert.ok(text.run.includes('No task id and no code identifier') && read(join(PLUGIN, 'agents', 'replanner.md')).includes('An issue is read by a human who did not follow the run'), 'issues in plain words (#34)')
    assert.ok(!/progress\.mjs (unrule|undid|pilot|ack|close|apply)/.test(during), 'run: no other progress command during a run')
    // Mode deviation (D3): said by run and reference.md
    assert.ok(text.run.includes('In `deviation`, a major issue that is not human no longer stops the run at once') && text.run.includes('waits for the ruling until its deadline'), 'run: mode deviation waits')
    assert.ok(REF.includes('it first waits for that ruling'), 'reference.md: mode deviation waits')
    // The config key: format.md, plan-lint, the docs, the same bounds
    assert.ok(FORMAT.includes('"ruling_wait_minutes": 15') && FORMAT.includes('`ruling_wait_minutes` (0.21.0)') && FORMAT.includes('from 0 to 60'), 'format.md describes ruling_wait_minutes')
    assert.ok(SRC['plan-lint'].includes('config.ruling_wait_minutes >= 0 && config.ruling_wait_minutes <= 60'), 'plan-lint checks 0 to 60')
    assert.ok(CONF.includes('`ruling_wait_minutes`') && UPG.includes('`ruling_wait_minutes`') && REF.includes('`ruling_wait_minutes`'), 'docs cite ruling_wait_minutes')
    // The fields of the progress.json the docs name are in the schema of progress.mjs
    for (const f of ['until', 'holds', 'waiting', 'started_without', 'released', 'pending_done']) assert.ok(SRC.progress.includes(f), `progress.mjs: field ${f}`)
    // The three stops of an apply during the run, as the workflow writes them
    for (const t of ['Rulings not applied during the run', 'Rulings applied during the run: output of apply not read', 'Rulings refused by apply during the run']) assert.ok(WF.includes(t) && text.run.includes(t) && REF.includes(t), `stop ${t}`)
    // The section of the changelog, written for this version
    const version = JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version
    assert.ok(/^## 0\.21\.0 — \d{4}-\d{2}-\d{2}: .+$/m.test(read(join(ROOT, 'CHANGELOG.md'))) && version >= '0.21.0', 'CHANGELOG.md: ## 0.21.0 — <date>: <title>')
  })

  test('fixes after EV3 (0.22.0): the skill run and docs/reference.md say what the code does; the clerk runs an altered run end once more; apply and close outputs declared', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), clerk = read(join(PLUGIN, 'agents', 'clerk.md'))
    const VMS = read(join(PLUGIN, 'hooks', 'view-model.mjs'))
    const both = (x, label) => { assert.ok(text.run.includes(x), `run: ${label || x}`); assert.ok(REF.includes(x), `reference.md: ${label || x}`) }
    // T21-1, T21-2: the two lists of a refused close, and the two hand paths
    assert.ok(REF.includes('`HANDOFF entries not written`') && REF.includes('`Automatic decisions not taken, their issues back in open_issues`') && REF.includes('the pilot does not write these'), 'reference.md: the two lists of a refused close')
    assert.ok(WF.includes(' Automatic decisions not taken, their issues back in open_issues: ') && WF.includes('HANDOFF entries not written'), 'run-phase.js: the two lists')
    assert.ok(text.run.includes('If `rule` refuses that text after the actions of the option were committed') && text.run.includes('write the decision line by hand: `decision · major · <title>: option <id> settled by the user — <description>` under `## <task>` of HANDOFF.md, then run plan-lint until "valid plan" and commit'), 'run: the decision line when rule refuses the text')
    assert.ok(REF.includes('For the second, the pilot writes the actions of the chosen option by hand') && REF.includes('records `rule` with the text `option <id>: <description>`, and `apply` writes the decision line'), 'reference.md: the second hand path')
    // T22-1: the compatibility of /4
    for (const [f, t] of [['upgrading.md', UPG], ['CHANGELOG.md', CL]]) assert.ok(t.includes('0.20.0 refuses, with `field unknown`, a `progress.json` that 0.21.0 has written, so going back to 0.20.0 is not supported') && /0\.21\.0 reads a (`progress\.json`|file) that 0\.20\.0 wrote/.test(t), f)
    // T22-3: the outputs the workflow reads, as progress.mjs prints them
    assert.ok(WF.includes("commit: nullable('string'), done: strs,") && /before_run: \{ type: 'array'/.test(WF) && SRC.progress.includes('result.before_run = before.map('), 'APPLY_S declares done and before_run')
    // T23-1, T23-2, T23-3
    both('starts no new wait', 'a stopped run starts no new wait')
    both('(`ruling_wait_minutes`, 15 min by default)', 'the deadline of the waits of a stopped run')
    assert.ok(text.run.includes('a wait left behind would mark its task waiting again after the run end') && REF.includes('a wait left behind would mark its task `waiting` again after the run end'), 'why a stopped run lets the waits end')
    both('nothing of the apply is written and the rulings stay recorded, so the next run applies them')
    both('the last commit `progress: rulings …` on the integration branch and the issues of `progress.json`')
    both('the same procedure as')
    assert.ok(REF.includes('with the log line `<id>: wait failed (...)`') && WF.includes(': wait failed ('), 'reference.md: a failed wait')
    assert.ok(REF.includes('its close writes the amendment as a blind-spot') && text.run.includes('its close writes the amendment as a blind-spot'), 'an amendment after the start')
    assert.ok(REF.includes('`waits`, always present since 0.22.1') && REF.includes('`done` in the output of `apply`'), 'reference.md: the optional fields')
    both('A held task waits once its dependencies are done and no apply runs; when that apply settled its issue, it starts without a wait.')
    assert.ok(REF.includes('it shows in `rulings_applied`, and the pilot does not have it settled again') && text.run.includes('it shows in `rulings_applied`, and you do not have it settled again'), 'open_issues and rulings_applied')
    // T24-1, T24-3: mode deviation
    assert.ok(text.run.includes('In mode `deviation`, an issue the run waits for that the user releases with `[ Decide later ]` stops the run as when its deadline passes, because a release is not a ruling.') && REF.includes('In mode `deviation`, an issue the run waits for that you release with `[ Decide later ]` stops the run as when its deadline passes, because a release is not a ruling.'), 'release in mode deviation')
    // V06: mode announced, PROGRESS.md regenerated without a question, template branch
    assert.ok(text.run.includes('When `orchestre.config.json` gives both `default_mode` (`auto`, `deviation` or `phase`) and `max_parallelism`, ask nothing: announce in one line the mode and the number of simultaneous tasks, say that they come from the configuration and how to change them, and go on.') && text.run.includes('Without these two keys, ask with the question tool for the mode'), 'run: mode announced from the config, question without it')
    // V07F: one wording for the way to change the announced mode, in the skill, the docs, the README and the CHANGELOG
    const CHANGE = 'To change them, edit \`default_mode\` and \`max_parallelism\` in \`orchestre.config.json\` and commit the file on the integration branch between two runs, or ask for another mode and the pilot edits and commits it; a run already launched is not interrupted, and the change holds from the next \`/orchestre:run\`.'
    const CHANGE_DOCS = [['run', text.run], ['reference', REF], ['README', read(join(ROOT, 'README.md'))], ['CHANGELOG', read(join(ROOT, 'CHANGELOG.md'))], ['upgrading', read(join(ROOT, 'docs', 'upgrading.md'))], ['configuration', read(join(ROOT, 'docs', 'configuration.md'))]]
    for (const [name, body] of CHANGE_DOCS) assert.ok(body.includes(CHANGE), `${name}: the way to change the announced mode`)
    assert.ok(text.run.includes('Never interrupt a run already launched for this.') && !text.run.includes('the user interrupts, edits') && !REF.includes('(interrupt, edit the two keys'), 'run: no interruption to change the mode')
    assert.ok(read(join(ROOT, 'docs', 'upgrading.md')).includes('is announced from the first `/orchestre:run` after the update') && read(join(ROOT, 'docs', 'upgrading.md')).includes('To be asked again, leave out one of the two keys'), 'upgrading: the announce holds for a plan that gives both keys')
    assert.ok(REF.includes('for a review or an auto-decision, at 58 columns it holds in 7 lines at most') && REF.includes('The compact Detail card and the grouped log of 0.26.0, the lines of the end-of-plan summary other than its tokens line') && REF.includes('The migration of a real plan of 0.11 has not been seen either.'), 'reference: compact card, not checked on screen')
    assert.ok(text.run.includes('`git diff --ignore-all-space --quiet -- <plan>/PROGRESS.md`, exit code 0). If so, ask nothing: commit it alone on the integration branch') && text.run.includes('If a cell changes, show the rows that change other than by spaces, then commit it alone after agreement.'), 'run: PROGRESS.md regenerated, both cases')
    assert.ok(FORMAT.includes('You carry out T01 on the branch your instructions give (task/T01, or\na resumed branch).') && !FORMAT.includes('on the branch task/T01'), 'format: launch prompt names no fixed branch')
    assert.ok(!text.run.includes('(D3)') && !REF.includes('(D3)'), 'no plan reference (D3) in run or reference')
    assert.ok(text.run.includes('On a stop, `open_issues` can hold an issue already ruled during the run and not applied yet. Before asking the user, read `pending_rulings` in `progress.json`, do not ask again about an issue ruled there, and tell the user that the next run start applies it.'), 'run: a ruled issue on a stop')
    assert.ok(REF.includes('reads `pending_rulings` in `progress.json`, does not ask again about an issue ruled there') && REF.includes('the first issue still waiting becomes `stop_issue` when none is set and the others go to `open_issues`'), 'reference.md: a ruled issue on a stop')
    // T25-1 to T25-4: the pane
    assert.ok(!/Resume the run|Settle when resuming/.test(REF), 'reference.md: no button of before 0.21.0')
    assert.ok(REF.includes('`[ Decide later ]` only when the issue holds a task') && REF.includes('`/orchestre:run plans/<name> --resume`'), 'reference.md: the issue card and how to resume')
    assert.ok(REF.includes('The pane reads `ISSUES.json` read-only') && REF.includes('an absent file counts as an empty register') && REF.includes('every answer from the pane goes through a command of `progress.mjs`'), 'reference.md: ISSUES.json')
    assert.ok(REF.includes('an issue with at least one option is `now`, a human issue and an issue whose options are all refused included; an issue without options stays `at run stop`') && REF.includes('A waiting task that carries an issue follows the rule of that issue.'), 'reference.md: the moment of an issue')
    assert.ok(REF.includes('it leaves out human issues, which are answered from their own card') && !REF.includes('a human issue with a valid recommended option included'), 'reference.md: Accept the N recommended')
    // Human issue ruled during a run
    assert.ok(text.run.includes('A `stop_issue` already ruled from the pane (its id in `pending_rulings`) is not asked again either: its ruling is applied at the pre-flight (point 4), and its task goes in `rerun` if the ruling restarts it.'), 'run: a stop_issue already ruled')
    both('neither lets the run go on nor restarts its `needs-human` task')
    // T28R: Undo during a run, the pre-flight, the deviation texts
    assert.ok(REF.includes('Undo during a run (0.22.0).') && REF.includes('leaves the withdrawn one out with a log line') && SRC.progress.includes('withdrawn while apply ran: left out'), 'reference.md: Undo during a run')
    assert.ok(text.run.includes('The rulings it applies here are recorded in the run that the next run start opens') && SRC.progress.includes('run.applied_before = before'), 'run: the rulings of the pre-flight recorded in the next run')
    for (const x of ['`Now: the run waits for it <m:ss>, then stops`', '`‖ run waits for you`', '`? <id>: <n> issues to settle now — the run waits for them <m> min, then stops`']) assert.ok(REF.includes(x), `reference.md: ${x}`)
    for (const x of [': the run waits for it ${timeLeft(p.until, now)}, then stops', "'  ‖ run waits for you'", "'‖ run waits for you'", '} to settle now — the run waits for ${']) assert.ok(VMS.includes(x), `view-model.mjs: ${x}`)
    // Run 9: the clerk runs once more a run end refused as altered, as the workflow asks
    assert.ok(clerk.includes('Run again after `payload altered in transit`') && clerk.includes('at the start of a task, at the close of a task and at the end of a run alike: run the command once, with the payload as received'), 'clerk.md: the run once more')
    assert.ok(WF.includes('const pAgain = `Your first run of the progress command below was refused (payload altered in transit)') && clerk.includes('`Your first run of the progress command below was refused (payload altered in transit)`'), 'clerk.md quotes the opening of pAgain')
    assert.ok(WF.includes("if (altered(g)) { log('run end: run-end refused, payload altered in transit; run again'); g = await end(true) }") && /const pClerk = \(v, again = false\) => `\$\{again \? pAgain : ''\}/.test(WF), 'run-phase.js: run-end run once more, with pAgain')
    // Run 9: the reason rule gives for an option that would be wasted
    assert.ok(REF.includes('`its amendments would all be discarded: <ids> merged or cancelled since the issue was raised; answer with a text`') && SRC.progress.includes('its amendments would all be discarded: ${ids.join'), 'reference.md: the reason of a wasted option')
  })

  test('outputs of close, wait and apply (0.22.1): every field the real progress.mjs prints, with an issue that holds a task and without one, a did pending and without one, is declared in CLOSE_OUT_S, WAIT_OUT_S and APPLY_S; every field printed every time, empty or not, is required; waits is an array of { issue, until, holds }', () => {
    // The top-level keys of a schema S({ … }, [ … ]) of run-phase.js, nested schemas left out
    const keysOf = name => {
      const i = WF.indexOf(`const ${name} = S({`), j = WF.indexOf('\nconst ', i + 1)
      assert.ok(i >= 0 && j > i, `run-phase.js: ${name}`)
      let t = WF.slice(i + `const ${name} = S({`.length, j)
      for (let k = 0; k < 6; k++) t = t.replace(/\([^()]*\)/g, '').replace(/\{[^{}]*\}/g, '').replace(/\[[^[\]]*\]/g, '')
      return new Set([...t.matchAll(/(?:^|[\s,])([a-z_]+):/g)].map(m => m[1]))
    }
    // The required list of a schema: its last [ … ]. A field the script prints every time must be in it, or an agent that drops it
    // (run 14: the clerk dropped waits: []) makes its copy's digest differ and stops the run on 'output of close not read'
    const requiredOf = name => {
      const i = WF.indexOf(`const ${name} = S({`), j = WF.indexOf('\nconst ', i + 1)
      const m = WF.slice(i, j).trim().match(/\}, \[([^\]]*)\]\)$/)
      assert.ok(m, `run-phase.js: the required list of ${name}`)
      return new Set([...m[1].matchAll(/'([a-z_]+)'/g)].map(x => x[1]))
    }
    const CLOSE = keysOf('CLOSE_OUT_S'), APPLY = keysOf('APPLY_S'), WAIT = keysOf('WAIT_OUT_S')
    const always = (out, name, label) => { const req = requiredOf(name); for (const k of Object.keys(out)) assert.ok(req.has(k), `${label}: ${k} is printed but not required by ${name}`) }
    assert.ok(CLOSE.has('waits') && CLOSE.has('digest') && !CLOSE.has('issue'), [...CLOSE].join())
    assert.ok(APPLY.has('done') && APPLY.has('before_run') && APPLY.has('amended') && !APPLY.has('verification'), [...APPLY].join())
    assert.ok(WF.includes("const WAITS_S = { type: 'array', items: S({ issue: str, until: str, holds: strs }, ['issue', 'until', 'holds']) }"), 'WAITS_S')
    assert.ok(/const holdFrom = out => \{ for \(const w of arr\(out\.waits\)\) for \(const id of arr\(w\.holds\)\)/.test(WF), 'the workflow reads the held tasks from waits[].holds')
    // A plan of two tasks of phase 1 and a manual prerequisite, on its integration branch
    const D = tempDir('outputs-')
    assert.equal(spawnSync('sh', [join(ROOT, 'tests', 'toy-repo.sh'), join(D, 'r')], { encoding: 'utf8' }).status, 0)
    const R = join(D, 'r'), git = gitIn(R), plan = join(R, 'plans', 'demo')
    git('switch', '-q', 'plan/demo')
    writeFileSync(join(plan, 'tasks', 'T02-other.md'), read(join(plan, 'tasks', 'T01-hello.md')).replace('id: T01', 'id: T02').replace('title: Hello script', 'title: Other script').replace(/src\/hello\.sh/g, 'src/other.sh'))
    writeFileSync(join(plan, 'PREREQUISITES.md'), '# PREREQUISITES — demo\n\n| ID | Type | Prerequisite | Status | Evidence |\n|----|------|--------------|--------|----------|\n| M1 | manual | A token | open | |\n\nTypes: decision · manual · environment.\n')
    git('add', '.'); git('commit', '-qm', 'plan')
    const run = (cmd, E, env = {}) => { const r = spawnSync('node', [join(SCRIPTS, 'progress.mjs'), cmd, 'plans/demo', ...(E ? ['--json', JSON.stringify(E)] : [])], { cwd: R, encoding: 'utf8', env: { ...process.env, ...env } }); assert.equal(r.status, 0, `${cmd}: ${r.stderr}`); return r.stdout.trim() }
    const within = (out, keys, label) => { for (const k of Object.keys(out)) assert.ok(keys.has(k), `${label}: field ${k} not declared`) }
    run('view')
    git('add', '.'); git('commit', '-qm', 'view', '--allow-empty')
    run('run-start', { phase: 1, mode: 'phase', parallelism: 1, max_fixes: 2, max_auto_decisions: 3 })
    const held = JSON.parse(run('close', { task: 'T01', status: 'merged', attempts: 1, branch: 'task/T01', issues: [{ title: 'Lint', context: 'c', human: false, options: [{ id: 'A', description: 'Lint T02', amendments: [{ id: 'T02', reason: 'r', verification: ['sh src/other.sh'] }] }] }] }))
    assert.deepEqual(held.waits.map(w => [Object.keys(w).sort(), w.holds]), [[['holds', 'issue', 'until'], ['T02']]])
    within(held, CLOSE, 'close with an issue that holds a task'); always(held, 'CLOSE_OUT_S', 'close with an issue that holds a task')
    // wait: the issue is open and has a deadline, so the call answers again after the shortened wait
    const waited = JSON.parse(run('wait', { task: 'T02', issues: ['T01-1'] }, { ORCHESTRE_WAIT_SECONDS: '1' }))
    assert.equal(waited.again, true)
    within(waited, WAIT, 'wait'); always(waited, 'WAIT_OUT_S', 'wait')
    run('rule', { issue: 'T01-1', option: 'A' })
    const applied = JSON.parse(run('apply'))
    assert.ok(!('done' in applied) && applied.applied.length === 1)
    within(applied, APPLY, 'apply without a did'); always(applied, 'APPLY_S', 'apply without a did')
    run('did', { prerequisite: 'M1' })
    const done = JSON.parse(run('apply'))
    assert.deepEqual(done.done, ['M1'])
    within(done, APPLY, 'apply with a did')
    assert.ok(!requiredOf('APPLY_S').has('done') && !requiredOf('APPLY_S').has('before_run'), 'done and before_run are printed only sometimes: not required')
    const plain = JSON.parse(run('close', { task: 'T02', status: 'blocked', attempts: 1, branch: 'task/T02', blocker: ['x'] }))
    assert.deepEqual(plain.waits, [])
    within(plain, CLOSE, 'close without an issue'); always(plain, 'CLOSE_OUT_S', 'close without an issue')
  })

  test('challenger (0.22.0): the rules of challenger.md match the instructions and the schema of the workflow; isolated, it runs simple commands and no progress command', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const ch = agent('challenger')
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    const inWF = x => WF.includes(x.replace(/`/g, '\\`'))
    // The agent: sonnet (D9), isolated in a worktree, without an MCP tool
    const fm = ch.match(/^---\n([\s\S]*?)\n---\n/)[1]
    for (const x of [/^name: challenger$/m, /^model: sonnet$/m, /^isolation: worktree$/m]) assert.match(fm, x, 'challenger.md: ' + x)
    assert.ok(WF.includes("agentType: AG('challenger'), model: 'sonnet', effort: EFFORT.challenger, schema: CHALLENGE_S, isolation: 'worktree'"), 'run-phase.js: the challenger call')
    // Only for a task marked challenge: true, after a pass; its gaps reject the attempt by the challenge
    assert.ok(WF.includes("else if (t.challenge === true) { const survivors = await challenge(t, r, trace); if (survivors.length) { by = 'challenge'; gaps = survivors } }"), 'run-phase.js: the challenge after a pass')
    // 3 mutations at most, in the workflow and in the rules
    const max = Number((WF.match(/\nconst MUTATIONS_MAX = (\d+)\n/) || [])[1])
    assert.equal(max, 3)
    assert.ok(ch.includes(`${max} mutations at most, one at a time`) && WF.includes('${MUTATIONS_MAX} mutations at most, one at a time') && WF.includes('c.mutations.slice(0, MUTATIONS_MAX)'), 'the cap of mutations')
    // The commands of the instructions, in the rules too: the detached checkout, the restore, the clean state, the path
    for (const x of ['`git switch --detach ', '`git checkout HEAD -- <file>`', '`git status --porcelain`', '`pwd`']) { assert.ok(ch.includes(x), `challenger.md: ${x}`); assert.ok(inWF(x), `run-phase.js: ${x}`) }
    // The restore is pinned in the challenger's own prompt: the clerk's instructions cite the same command elsewhere in the file
    assert.ok(def('pChallenge').includes('\\`git checkout HEAD -- <file>\\`'), 'run-phase.js: pChallenge restores with git checkout HEAD -- <file>')
    for (const x of ['never the branch itself, which the main checkout or the worker\'s worktree holds', 'never a test']) { assert.ok(ch.includes(x), `challenger.md: ${x}`); assert.ok(inWF(x), `run-phase.js: ${x}`) }
    // The fields it returns: those of CHALLENGE_S and MUTATION_S, each cited in its rules, as the workflow names them
    const keys = name => [...def(name).replace(/\[[^\]]*\]\)$/m, '').matchAll(/(\w+): (?:str|bool|\{)/g)].map(m => m[1])
    // harness (V18): optional, in the rules of the agent and not in the prompt (see the test of the harness notes)
    const fields = [...keys('MUTATION_S'), ...keys('CHALLENGE_S').filter(k => k !== 'type' && k !== 'items' && k !== 'harness')]
    assert.deepEqual(sorted(fields), sorted(['file', 'line', 'change', 'detected', 'by', 'equivalent', 'reason', 'ok', 'path', 'mutations', 'detail']))
    for (const k of fields) { assert.ok(ch.includes(`\`${k}\``), `challenger.md: ${k}`); assert.ok(def('pChallenge').includes(`"${k}"`) || def('pChallenge').includes(` ${k}=`), `run-phase.js, pChallenge: ${k}`) }
    // Equivalent mutants (0.22.1, #17): `equivalent` and `reason` in the schema, the rules and the instructions; only a reason makes a
    // mutation equivalent; the mutations of the earlier passes are given to the next one; the fix answers a survivor by a
    // deviation and the evaluator weighs it
    assert.ok(def('MUTATION_S').includes('equivalent: bool, reason: str') && def('MUTATION_S').includes("['file', 'change', 'detected'])"), 'MUTATION_S declares equivalent and reason, both optional')
    for (const k of ['equivalent', 'reason']) assert.ok(ch.includes(`\`${k}\``) && def('pChallenge').includes(`"${k}"`), `${k}: in challenger.md and in pChallenge`)
    assert.ok(ch.includes('`equivalent` without a `reason` counts as not detected') && def('pChallenge').includes('"equivalent" without a "reason" counts as not detected'), 'an equivalent mutation without a reason counts as not detected')
    assert.ok(ch.includes('do not try them again, pick other lines of the diff') && def('pChallenge').includes('do not try them again, pick other lines of the diff') && WF.slice(WF.indexOf('async function challenge')).includes('pChallenge(t, r, cmds, trace.tried)'), 'the mutations already tried')
    assert.ok(WF.includes('const equivalentOf = m => m.detected === false && m.equivalent === true && typeof m.reason === \'string\' && oneLine(m.reason) !== \'\''), 'run-phase.js: equivalentOf')
    assert.ok(def('pFix').includes('answer it with a deviation of your report that names the mutation (file:line) and says why no test could observe it') && def('pEval').includes('weigh its reason against the diff, and accept it only if it holds'), 'pFix and pEval: the deviation of an equivalent survivor')
    assert.ok(WF.includes('pEval(t, r, facts, scope, null, challenged, earlier, held)') && WF.includes('pEval(t, r, facts, scope, refusal, challenged, earlier, held)'), 'run-phase.js: both evaluations get the survivors (and the earlier gaps, 0.24.0, and what a text-only rejection held, V23)')
    // The gap of a survivor keeps its text: the pane strips the prefix (T38)
    assert.ok(WF.includes('`mutation not detected by any verification command: ${where(m)}, ${oneLine(m.change)}`'), 'run-phase.js: the gap text of a survivor')
    // Isolated: no progress command (the clerk notes its step), and the guard rules of the isolated worker, word for word
    assert.ok(ch.includes('you run no progress command (`progress.mjs`)') && !/ORCHESTRE_JSON|progress_ok|heredoc/.test(ch), 'challenger.md: no progress command')
    assert.ok(!/progressCmd\(|pStep\(/.test(def('pChallenge')) && /progressCmd\('step', \{ task: t\.id, step: 'challenge' \}\)/.test(def('pChallengeStep')), 'run-phase.js: the step of the challenge by the clerk only')
    const guard = t => t.slice(t.indexOf('- Commands, in your worktree:'), t.indexOf('\n', t.indexOf('  - the exit code is read')))
    assert.ok(guard(ch).length > 300 && guard(ch) === guard(agent('isolated-worker')), 'challenger.md: the guard rules of isolated-worker.md')
  })

  test('challenge (0.22.0): the key cited by the skills and format.md is the one plan-lint validates and the workflow reads', () => {
    // plan-lint: boolean key, refused otherwise, in the view only when true; the workflow reads it as `t.challenge === true`
    assert.ok(SRC['plan-lint'].includes("challengeState(t.challenge) === 'rejected'") && SRC['plan-lint'].includes('challenge must be true or false'), 'plan-lint: the key is validated')
    assert.ok(WF.includes('t.challenge === true') && WF.includes("agentType: AG('challenger')"), 'run-phase.js: the key and the challenger')
    // format.md: the key in the template and its rule, with the cap the workflow applies
    assert.match(FORMAT, /^challenge: true +#/m, 'format.md: the key in the task template')
    const max = WF.match(/\nconst MUTATIONS_MAX = (\d+)\n/)[1]
    assert.ok(FORMAT.includes('`challenge: true` (0.22.0)') && FORMAT.includes(`${max} mutations at most`) && FORMAT.includes('Only `true` or `false` is accepted'), 'format.md: the rule of the key')
    // The skills: prepare marks the risky tasks and says so, ready offers the key for an older plan, run explains a rejection by the challenge
    assert.ok(text.prepare.includes('Mark `challenge: true`') && text.prepare.includes('whose reason to stand alone is risk') && /summary \(step 6\)/.test(text.prepare.slice(text.prepare.indexOf('Mark `challenge: true`'), text.prepare.indexOf('Mark `challenge: true`') + 600)), 'prepare: marks the risky tasks')
    assert.ok(text.prepare.includes('`challenge: true` for the risky ones'), 'prepare: the summary names them')
    assert.ok(text.ready.includes('add `challenge: true`') && text.ready.includes('plan written before 0.22.0'), 'ready: offers the key')
    assert.ok(text.run.includes('`by: challenge`') && WF.includes("by = 'challenge'"), 'run: explains a rejection by the challenge')
    // The docs describe the key and the challenger, and cite commands that exist
    const REF = read(join(ROOT, 'docs', 'reference.md')), CONF = read(join(ROOT, 'docs', 'configuration.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md'))
    for (const [f, t] of [['reference.md', REF], ['configuration.md', CONF], ['upgrading.md', UPG]]) assert.ok(t.includes('`challenge: true`'), `${f}: the key`)
    assert.ok(REF.includes('| Challenge | `challenger` | sonnet |') && REF.includes('`worktrees.mjs clean`'), 'reference.md: the challenger step')
    for (const f of [REF, CONF, UPG.slice(UPG.indexOf('## From 0.21.0 to 0.22.0'), UPG.indexOf('## From 0.20.0 to 0.21.0'))]) for (const m of f.matchAll(/\/orchestre:([a-z]+)/g)) assert.ok(SKILLS.includes(m[1]), `/orchestre:${m[1]} exists`)
    // The version: the section of the changelog, the README badge and the upgrade note
    const version = JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version
    assert.ok(version >= '0.22.0', 'version 0.22.0 or later')
    assert.ok(/^## 0\.22\.0 — \d{4}-\d{2}-\d{2}: .+$/m.test(read(join(ROOT, 'CHANGELOG.md'))), 'CHANGELOG.md: ## 0.22.0 — <date>: <title>')
    assert.ok(UPG.includes('## From 0.21.0 to 0.22.0'), 'upgrading.md: the 0.22.0 section')
  })

  test('skills, docs and version (0.22.1): rulings after the last run, a dead run, the texts of 0.22.0 corrected, the prefix of the challenger gaps', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), CONF = read(join(ROOT, 'docs', 'configuration.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), README = read(join(ROOT, 'README.md'))
    const APPLY = 'node ${CLAUDE_PLUGIN_ROOT}/scripts/progress.mjs apply <plan>'
    const at4 = text.run.indexOf('Rulings recorded outside a run'), point4 = text.run.slice(at4, text.run.indexOf('\n5. Read `orchestre.config.json`'))
    const end = text.run.slice(text.run.indexOf('## 4. End'), text.run.indexOf('## During a run'))
    // #18: section 4 applies the rulings recorded after the last run, with the command of point 4
    assert.ok(at4 > 0 && point4.includes(`\`${APPLY}\``), 'run: apply at point 4')
    assert.ok(end.includes(`\`${APPLY}\``), 'run: section 4 cites the same apply command as point 4')
    for (const w of ['Rulings recorded after the last run', 'no run is `in-progress`', '`pending_rulings`', '`pending_done`', '`progress.mjs unrule`', '`progress.mjs undid`', 'from the main checkout, on the integration branch', 'copy its output', 'say in one line what it applied']) assert.ok(end.includes(w), `run, section 4: ${w}`)
    assert.ok(REF.includes('Rulings recorded after the last run of a plan are applied the same way at the end of `/orchestre:run` (0.22.1)'), 'reference.md: the rulings applied at the end')
    // #19: a run still in-progress at point 4 is asked about, as at point 6, and apply --run-stopped marks it
    for (const w of ['If `progress.json` marks a run `in-progress`, ask the user, as at point 6, whether that run is stopped', '`' + APPLY + ' --run-stopped`', 'it first marks that run `interrupted`', '`applied_outside`', 'that answer also holds for `worktrees.mjs clean` at point 6']) assert.ok(point4.includes(w), `run, point 4: ${w}`)
    assert.ok(text.run.includes('If the user said at the migration or at the rulings (point 4) that the run is stopped'), 'run: point 6 follows the answer of point 4')
    assert.ok(SRC.progress.includes("'--run-stopped'") && optionsOf(SRC.progress).has('--run-stopped'), 'progress.mjs knows --run-stopped')
    assert.ok(REF.includes('runs `apply <plan> --run-stopped` (0.22.1)') && REF.includes('never into that run'), 'reference.md: where the rulings go for a dead run')
    // T40: reference.md
    for (const w of ['`/orchestre:run` handles it first, whatever the `status`, before any rerun of the phase', 'A `blocked` or `needs-human` task with that entry was closed by the workflow', 'the pilot does not write them again', 'an `interrupted` or `failed` task (no close) is handled as `merged_unclosed` above']) assert.ok(REF.replace(/\s+/g, ' ').includes(w), `reference.md: T40 without "${w}"`)
    // #20, #12, #17: merge unknown without the breaker, no mutation tried, an equivalent mutation
    for (const w of ['gave no verdict (no answer, an error or the circuit breaker)', 'with or without the breaker', '`challenge of <id>: no mutation tried`', 'an equivalent mutation the challenger reports with a reason is logged and not counted', 'answers a survivor it judges equivalent with a deviation that says why']) assert.ok(text.run.replace(/\s+/g, ' ').includes(w), `run: ${w}`)
    for (const w of ['`merge: "unknown"`, with or without the breaker', 'no mutation tried', '`equivalent: true`', 'neither rejects nor uses up `max_fixes`', 'the evaluator weighs']) assert.ok(REF.replace(/\s+/g, ' ').includes(w), `reference.md: ${w}`)
    // #13: the texts of 0.22.0 corrected against the code
    assert.ok(REF.includes('for the steps that go through the clerk or the plan reader') && REF.includes('are not retried'), 'reference.md: the steps whose refused write is retried')
    assert.ok(CL.includes('for the steps that go through the clerk or the plan reader only'), 'CHANGELOG.md: the retry of 0.20.0')
    for (const [f, t] of [['upgrading.md', UPG], ['configuration.md', CONF]]) assert.ok(t.includes('counted from the close of the task that raised the issue'), `${f}: ruling_wait_minutes is a deadline`)
    assert.ok(REF.includes('`? <task>: N issues to settle now`') && REF.includes('`▶ <task> starts without your ruling`'), 'reference.md: the notifications of 0.21.0')
    assert.ok(REF.includes('an issue with an option is `now`, 0.21.0') && !REF.includes('(during a run, an issue, a decision to take'), 'reference.md: the moment of an issue')
    assert.ok(!CL.includes('the pane and `status` show it invalid') && CL.includes('`progress.mjs status` show it invalid with the same reason'), 'CHANGELOG.md: status of the invalid option')
    const VMS = read(join(PLUGIN, 'hooks', 'view-model.mjs')), prefix = VMS.match(/const MUTATION_PREFIX = '([^']+)'/)
    assert.ok(prefix && WF.includes('`' + prefix[1] + '${where(m)}'), 'view-model.mjs strips the prefix run-phase.js writes on each challenger gap')
    // #14: README
    for (const w of ['`[ Other… ]`', '`[ Accept the N recommended ]`', '`[ ✓ I did it ]`', 'withdraws a ruling or a `did`', 'challenge{"challenge<br/>', '**Going back.** Going back to 0.19, 0.20 or 0.21 is not supported; going back within 0.22 is, to 0.22.0 with its false stop on an empty `waits`.', 'to 1.0.0.']) assert.ok(README.includes(w), `README.md: ${w}`)
    assert.ok(!README.includes('from 0.12 and from 0.11'), 'README.md: no stale upgrading line')
    // #15: the pre-flight and the challenger's worktrees; the downgrade text of 0.22.0 is pinned as that of 0.21.0 is
    assert.ok(REF.includes("the challenger's detached worktrees go with them when the run has no progress, and one that has changes or commits of its own is kept and reported"), 'reference.md: the challenger worktrees at the pre-flight')
    assert.ok(/The step `challenge`|step `challenge`/.test(REF) && SRC.worktrees.includes('one with commits of its own is reported, never removed'), 'worktrees.mjs: the header says what reference.md says')
    for (const [f, t] of [['upgrading.md', UPG], ['CHANGELOG.md', CL]]) assert.ok(/0\.21\.0 refuses a `progress\.json` that holds one of (these|the 0\.22\.0) additions \(`is not allowed` for the step (or the rejection )?`challenge`, `field unknown` for `applied_outside` and `applied_before`\)/.test(t) && t.includes('going back to 0.21.0 is not supported'), `${f}: the downgrade text of 0.22.0`)
    // The version: 0.22.1, the badge, the section and ten lines, the upgrade note, and the commands cited exist
    const version = JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version
    assert.ok(version >= '0.22.1', 'version 0.22.1 or later')
    const at1 = CL.indexOf('## 0.22.1 — '), first = CL.slice(at1, CL.indexOf('\n## ', at1 + 4))
    assert.ok(/^## 0\.22\.1 — \d{4}-\d{2}-\d{2}: .+$/m.test(first.split('\n')[0]), 'CHANGELOG.md has the section ## 0.22.1 — <date>: <title>')
    assert.deepEqual(first.split('\n').filter(l => /^Fixes #\d+\.$/.test(l)), Array.from({ length: 10 }, (_, i) => `Fixes #${11 + i}.`), 'CHANGELOG.md: Fixes #11. to Fixes #20.')
    assert.ok(first.includes('which clears the `isCollapsed` type warnings of `npm run validate`') && !first.includes('clears the type warnings'), 'CHANGELOG.md 0.22.1: the Pane bullet claims only the isCollapsed warnings')
    assert.ok(UPG.includes('## From 0.22.0 to 0.22.1') && UPG.includes('Going back to 0.22.0 is supported'), 'upgrading.md: the 0.22.1 section')
    const sec = UPG.slice(UPG.indexOf('## From 0.22.0 to 0.22.1'), UPG.indexOf('## From 0.21.0 to 0.22.0'))
    for (const m of [...sec.matchAll(/\/orchestre:([a-z]+)/g), ...first.matchAll(/\/orchestre:([a-z]+)/g)]) assert.ok(SKILLS.includes(m[1]), `/orchestre:${m[1]} exists`)
    for (const m of [...sec.matchAll(/progress\.mjs ([a-z-]+)/g), ...first.matchAll(/progress\.mjs ([a-z-]+)/g)]) assert.ok(SRC.progress.match(/usage: progress\.mjs <([a-z|-]+)>/)[1].split('|').includes(m[1]), `progress.mjs ${m[1]}`)
  })

  test('docs and version (0.22.2): the doc fixes of #26 to #28, the step of a fix and the breaker detail, the section and seven lines', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), README = read(join(ROOT, 'README.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md'))
    const flat = t => t.replace(/\s+/g, ' ')
    // #27: the 0.20.0 retry no longer lists the wait (it arrived in 0.21.0)
    const at20 = CL.indexOf('## 0.20.0 — '), s20 = CL.slice(at20, CL.indexOf('\n## ', at20 + 4))
    assert.ok(s20.includes('for the steps that go through the clerk or the plan reader only (the run start, the start of a task, the close and the run end)') && !s20.includes('the wait'), 'CHANGELOG.md 0.20.0: the retry list without the wait')
    assert.ok(REF.includes('about thirty of which run the real `progress.mjs` or `worktrees.mjs` (two the real `plan-lint.mjs`)'), 'reference.md: the scenarios that run real scripts')
    // #28: the two README rows and the downgrade sentence
    assert.ok(/^\| `\[ Accept the N recommended \]` \| "Your turn" card \|/m.test(README) && /^\| `\[ ✓ I did it \]` \| Detail card of a prerequisite \|/m.test(README), 'README.md: the two buttons in their own rows')
    assert.ok(!/`\[ Decide later \]`, `\[ Accept/.test(README), 'README.md: the row of the issue card no longer holds them')
    assert.ok(README.includes('**Going back.** Going back to 0.19, 0.20 or 0.21 is not supported; going back within 0.22 is, to 0.22.0 with its false stop on an empty `waits`.'), 'README.md: the downgrades')
    // T41: the step of a fix and the breaker detail
    assert.ok(flat(REF).includes('`step` payload carries each gap whole, on one line, never cut with an ellipsis (0.22.2)'), 'reference.md: whole gaps in the step of a fix')
    assert.ok(flat(REF).includes('`<ids> without a merge verdict, which may have run: see merged_unclosed.`') && WF.includes('without a merge verdict, which may have run: see merged_unclosed'), 'reference.md and run-phase.js: the breaker detail')
    // The version, the section, seven lines, the upgrade note, the commands cited
    const version = JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version
    assert.ok(version >= '0.22.2', 'version 0.22.2 or later')
    const at = CL.indexOf('\n## 0.22.2 — ') + 1, first = CL.slice(at, CL.indexOf('\n## ', at + 4))
    assert.ok(/^## 0\.22\.2 — \d{4}-\d{2}-\d{2}: .+$/.test(first.split('\n')[0]), 'CHANGELOG.md: section ## 0.22.2 — <date>: <title>')
    assert.deepEqual(first.split('\n').filter(l => /^Fixes #\d+\.$/.test(l)), Array.from({ length: 7 }, (_, i) => `Fixes #${22 + i}.`), 'CHANGELOG.md: Fixes #22. to Fixes #28.')
    assert.ok(!first.includes('#29'), 'CHANGELOG.md 0.22.2 does not cite #29')
    assert.ok(UPG.includes('## From 0.22.1 to 0.22.2') && UPG.includes('Going back to 0.22.1 is supported'), 'upgrading.md: the 0.22.2 section')
    const sec = UPG.slice(UPG.indexOf('## From 0.22.1 to 0.22.2'), UPG.indexOf('## From 0.22.0 to 0.22.1'))
    for (const m of [...sec.matchAll(/\/orchestre:([a-z]+)/g), ...first.matchAll(/\/orchestre:([a-z]+)/g)]) assert.ok(SKILLS.includes(m[1]), `/orchestre:${m[1]} exists`)
    for (const m of [...sec.matchAll(/progress\.mjs ([a-z-]+)/g), ...first.matchAll(/progress\.mjs ([a-z-]+)/g)]) assert.ok(SRC.progress.match(/usage: progress\.mjs <([a-z|-]+)>/)[1].split('|').includes(m[1]), `progress.mjs ${m[1]}`)
  })

  test('fix loop (0.24.0): evaluator.md and worker.md carry the rules of the reports of all attempts, of the earlier gaps and of the fix; the natures the evaluator cites are those the workflow recognizes', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const evaluator = agent('evaluator'), worker = agent('worker')
    const inWF = x => WF.includes(x.replace(/`/g, '\\`'))
    // Reports of all attempts (D1): the same rule in the agent and in the instruction of the workflow
    const held = 'a criterion that asks for report content is met if that content is in the report of one attempt, unless a later attempt contradicts it'
    assert.ok(evaluator.includes('Reports of all attempts: after a fix, your instructions give the summary of each attempt with its number (attempt 1 is the worker\'s)') && evaluator.includes(held), 'evaluator.md: the reports of all attempts')
    assert.ok(inWF('A criterion that asks for report content is met if that content is in the report of one attempt, unless a later attempt contradicts it.'), 'run-phase.js: the same rule')
    assert.ok(evaluator.includes('`report` and the passage of the report of an attempt') && inWF('`report` and the passage of the report of an attempt'), 'proof by the report: of an attempt')
    // Earlier gaps (D3): checked first, then the rest, a new gap possible
    assert.ok(evaluator.includes('Earlier gaps: from the second attempt on, your instructions give the gaps of your earlier rejections of the task, per attempt. Check them first, one by one, against the diff, then judge the rest of the definition of done as at the first attempt: a gap fixed is no longer one, and a new gap stays possible.'), 'evaluator.md: the earlier gaps')
    assert.ok(inWF('Gaps of your earlier rejections of this task, per attempt (see your rules): '), 'run-phase.js: the earlier gaps for the evaluator')
    // The fix (D2)
    assert.ok(worker.includes('- Fix of a task (your instructions say "Fix of the task"): besides the gaps to fix, they give the summaries of the earlier attempts, the files changed so far and the gaps of the earlier rejections. Do not redo what an earlier attempt already fixed, and do not undo what the fix of an earlier rejection added: its fix stays.'), 'worker.md: the rule of the fix')
    for (const x of ['Fix of the task ${t.id}.', 'Gaps of the earlier rejections of this task, each answered by the fix that followed it (see your rules):', "Summaries of the earlier attempts (attempt 1 is the worker's): ", 'Files changed by the earlier attempts: ']) assert.ok(WF.includes(x), `run-phase.js: ${x}`)
    // Natures (D12): the four of the evaluator, with their meaning, are GAP_NATURES; [other] is the workflow's
    const natures = JSON.parse(WF.match(/const GAP_NATURES = (\[[^\]\n]*\])/)[1].replace(/'/g, '"'))
    assert.deepEqual(natures, ['code', 'test', 'text', 'report'])
    const rule = evaluator.split('\n').find(l => l.startsWith('- Nature of each gap: start each gap with its nature in brackets'))
    assert.ok(rule, 'evaluator.md: the rule of the natures')
    assert.deepEqual([...rule.matchAll(/`\[([a-z]+)\]`/g)].map(m => m[1]), [...natures, 'other'], 'evaluator.md: the natures it cites, then [other]')
    for (const [k, meaning] of [['code', 'the behavior does not hold a criterion'], ['test', 'a test is missing or does not prove'], ['text', 'a comment, a header, a doc or a label says something false'], ['report', 'the report or a proof of execution is missing']]) assert.ok(rule.includes(`\`[${k}]\` (${meaning})`), `evaluator.md: [${k}] and its meaning`)
    assert.ok(rule.includes('The nature stays in English, as written here, whatever the language of your instructions; the rest of the gap follows that language.'), 'evaluator.md: the nature stays in English')
    assert.ok(rule.includes('The workflow puts `[other]` in front of a gap without one of these natures.') && WF.includes('`[other] ${g}`'), 'the workflow marks [other]')
  })

  test('text-only rejection (V23): evaluator.md and the evaluator\'s prompt state the same rule; the replanner is told it gets no such rejection', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const evaluator = agent('evaluator'), replanner = agent('replanner')
    const inWF = x => WF.includes(x.replace(/`/g, '\\`'))
    const def = n => { const i = WF.indexOf(`\nconst ${n} = `); assert.ok(i >= 0, `run-phase.js: ${n}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // The rule, one constant of the workflow, word for word in the agent and in the part of the prompt that follows such a fix
    const rule = (WF.match(/\nconst TEXT_ONLY_RULE = '([^'\n]*)'\n/) || [])[1]
    assert.equal(rule, 'when the diff of the fix touches only comments, docs or texts, re-check the gaps and confirm the proofs; otherwise judge everything again')
    assert.ok(evaluator.includes(`Rule of a text-only rejection: ${rule}.`), 'evaluator.md: the rule')
    assert.ok(def('pHeld').includes('Rule of a text-only rejection: ${TEXT_ONLY_RULE}.'), 'pHeld: the rule')
    assert.ok(def('pEval').includes("${held ? pHeld(r, held) : ''}"), 'pEval: the held part')
    // The rest of the rule, the same on both sides: the proofs asked on such a fail, how the diff of the fix is read, a proof confirmed
    assert.ok(evaluator.includes('on a fail whose gaps are all `[text]`, also return `proofs` for the criteria you hold, in the same form as on a pass') && inWF('On a fail whose gaps are all `[text]`, also return "proofs" for the criteria you hold, in the same form'), 'the proofs held on a text-only fail')
    assert.ok(evaluator.includes('from the last commit an attempt up to the one you rejected reported): read that diff yourself') && def('pHeld').includes('from the last commit an attempt up to ${held.attempt} reported: read it yourself'), 'the diff of the fix, read by the evaluator')
    assert.ok(evaluator.includes('if that commit is not an ancestor of the branch, judge everything again') && def('pHeld').includes('--is-ancestor ${held.commit} ${r.branch}\\` exits with a code other than 0, judge everything again'), 'a commit that is not an ancestor')
    for (const x of ['To confirm a proof, check that it still holds on the branch and give its current file:line.', 'Either way, a pass returns one proof per criterion.']) { assert.ok(evaluator.includes(x), `evaluator.md: ${x}`); assert.ok(def('pHeld').includes(x), `pHeld: ${x}`) }
    // The proof contract does not move: the pass rule and the schema of the proofs are those of 0.19.0
    assert.ok(evaluator.includes('On a pass, return `proofs`: one entry per criterion of `definition_of_done`') && WF.includes("const PROOF_BY = ['diff', 'test', 'command', 'report']"))
    // Text-only: the evaluation's gaps, all [text]; no model choice, the task's model and effort
    assert.ok(def('textOnly').includes("x.by === 'evaluation' && x.gaps.every(g => natureOf(g) === 'text')"), 'textOnly')
    assert.ok(WF.includes("else if (textOnly(rejection)) { model = t.model || 'sonnet'; reason = \"text-only rejection: the fix keeps the task's model and effort, without a model choice\" }"), 'chooseModel: no call')
    assert.ok(replanner.includes("A rejection by the evaluation whose gaps are all `[text]` never reaches you: the workflow runs its fix on the task's model and effort."), 'replanner.md')
  })

  test('targeted reads (V24): the worker, the isolated worker, the task template and the worker\'s prompt state one reading of DISCOVERY.md and HANDOFF.md; the replanner\'s prompt names what to find; the challenger stops at the first command that detects; the exception of V23 is in format.md and in prepare', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const def = n => { const i = WF.indexOf(`\nconst ${n} = `); assert.ok(i >= 0, `run-phase.js: ${n}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    const flat = t => t.replace(/\s+/g, ' ')
    // The workers: why the two files are read, what is searched in them, the decisions already given, and D7 kept
    const reading = [
      'First read the task file. Then look in the plan\'s DISCOVERY.md for the commands, pitfalls and conventions that touch the task\'s files, and in HANDOFF.md for the decisions that cite the task or its files: those are what the two files are for.',
      'Search them (grep the task id and the paths of its `owned_files`) rather than reading them whole: HANDOFF.md can weigh over 100,000 characters.',
      'A launch prompt that says to read DISCOVERY.md first means this reading, and the decisions already given in your instructions ("Decisions taken") are not to be read again. Then follow the task\'s "Launch prompt".']
    for (const a of ['worker', 'isolated-worker']) {
      for (const x of reading) assert.ok(agent(a).includes(x), `${a}.md: ${x}`)
      assert.ok(!agent(a).includes('First read the plan\'s DISCOVERY.md'), `${a}.md: the whole reading of 0.28.0`)
      assert.ok(agent(a).includes('- Before handing back, run all the `verification` commands of the task.'), `${a}.md: D7`)
    }
    // The worker's prompt (pWorker, isolated or not), in the same words; the prefix the token counter ties the worker by stays
    const pw = def('pWorker')
    for (const x of ['Task ${t.id} of the plan ${PLAN}. First read ${t.file}. Then look in ${PLAN}/DISCOVERY.md for the commands, pitfalls and conventions that touch the task\'s files, and in ${PLAN}/HANDOFF.md for the decisions that cite the task or its files: search them (grep the task id and the paths of its owned_files) rather than reading them whole.', 'A launch prompt that says to read DISCOVERY.md first means this reading, and the decisions given below are not to be read again. Then follow the task\'s "Launch prompt".', 'Run the task\'s verification commands before handing back.']) assert.ok(pw.includes(x), `pWorker: ${x}`)
    assert.ok(!pw.includes('First read ${PLAN}/DISCOVERY.md'), 'pWorker: the whole reading of 0.28.0')
    // The task template: the same reading, in its launch prompt
    assert.ok(flat(FORMAT).includes('Look in DISCOVERY.md for the commands, pitfalls and conventions that touch your files, and in HANDOFF.md for the decisions that cite this task or its files: search them rather than reading them whole. Then read the files listed in Useful context.') && !FORMAT.includes('Read DISCOVERY.md first'), 'format.md: launch prompt of the template')
    // The replanner's prompt: what to find, not the files to read
    const pr = def('pReplan')
    for (const x of ['Find, rather than reading whole files: in ${PLAN}/PROGRESS.md, the tasks not launched (status todo, added, blocked or needs-human) and, among them, in ${PLAN}/tasks/, those that own the files at stake', 'in ${PLAN}/HANDOFF.md, the decisions that touch the deviation', 'Read a file or a task whole only when what you found asks for it.']) assert.ok(pr.includes(x), `pReplan: ${x}`)
    assert.ok(!pr.includes('Read ${PLAN}/PROGRESS.md') && !pr.includes('the remaining tasks of ${PLAN}/tasks/'), 'pReplan: the list of files to read')
    // The challenger: it stops at the first command that detects, after a mutation; the run before any mutation stays whole
    const ch = agent('challenger'), pc = def('pChallenge')
    const stop = 'stop at the first one that exits with a code other than 0: the mutation is detected, '
    assert.ok(ch.includes(`and ${stop}\`by\` is that command, and the commands after it are not run. A mutation is not detected only when every command exits with 0. The run before any mutation stays whole.`), 'challenger.md: the first detection')
    assert.ok(pc.includes(`and ${stop}"by" is that command, and the commands after it are not run (point 3 alone stays whole)`) && pc.includes('A mutation is not detected only when every command exits with 0.'), 'pChallenge: the first detection')
    assert.ok(ch.includes('- Before any mutation, run the task\'s verification commands once, as your instructions give them. If one fails, stop:') && pc.includes('3. Without any mutation, run once each command below, one by one, as it is. If one fails, stop there'), 'the run before the mutations stays whole')
    // The exception of V23, in the same words in the format and in the preparation
    const exception = 'A rejection by the evaluation whose gaps are all `[text]` gets no model choice: its fix runs on the task\'s model and at the task\'s effort (sonnet for a task without `model`, not along the `escalation` ladder).'
    for (const [name, t] of [['format.md', FORMAT], ['prepare', text.prepare]]) assert.ok(t.includes(exception), `${name}: the exception of a text-only rejection`)
  })

  test('no criterion on the report (0.24.0): format.md carries the rule with its ways out and its exception; prepare, run and the replanner cite it; the fix model is no longer chosen for opus or fable', () => {
    const rule = 'No criterion on the report'
    assert.ok(FORMAT.includes(`${rule}: none bears on what the worker's report contains`), 'format.md: the rule')
    for (const x of ['a test, a verification command, or `challenge: true`', 'is written in "Launch prompt" or "Implementation notes", never in `definition_of_done`', 'Exception: a task whose deliverable is the report itself']) assert.ok(FORMAT.includes(x), `format.md: ${x}`)
    const prepare = text.prepare, run = text.run, replanner = read(join(PLUGIN, 'agents', 'replanner.md'))
    assert.ok(prepare.includes(`see "${rule}" in \`format.md\``) && prepare.includes('is converted along that rule'), 'prepare: conversion (2a)')
    assert.ok(prepare.includes(`rule "${rule}" of \`format.md\`, except for a task whose deliverable is the report`), 'prepare: critical review')
    assert.ok(prepare.includes('which criteria of the source plan on the report were converted'), 'prepare: summary')
    assert.ok(replanner.includes(`no criterion on the content of the report, see "${rule}" below`) && replanner.includes('none on the content of the report, same rule'), 'replanner: tasks to add and amendments')
    assert.ok(run.includes(`none on the content of the report (rule "${rule}" of that format`), 'run: tasks the pilot writes')
    for (const [name, t] of [['format.md', FORMAT], ['prepare', prepare]]) assert.ok(!/the replanner chooses the model of (the|every) (next )?fix/.test(t) || t.includes('for a task on haiku or sonnet'), `${name}: the model choice of a fix is bounded`)
    assert.ok(FORMAT.includes('For a task on opus or fable, no model choice is made') && prepare.includes('for a task on opus or fable, no choice is made'), 'the fix of opus or fable runs on the task model')
  })

  test('effort at each call (0.25.0): one table in the workflow, the frontmatter of each agent carries its value; every agent() and ask() call passes an effort; the replanner chooses the effort before the model', () => {
    // The table: one value for each agent of the plugin, the same as its frontmatter
    const table = new Function(`return ${WF.match(/\nconst EFFORT = (\{[^\n]*\})\n/)[1]}`)()
    assert.deepEqual(Object.keys(table).sort(), AGENTS, 'EFFORT: one entry per agent of agents/')
    assert.deepEqual(table, { clerk: 'medium', 'plan-reader': 'medium', verifier: 'medium', integrator: 'medium', scribe: 'medium', challenger: 'medium', evaluator: 'high', replanner: 'high', worker: 'high', 'isolated-worker': 'high' }, 'EFFORT: the values of D7 and D8')
    for (const a of AGENTS) assert.equal(frontmatter(read(join(PLUGIN, 'agents', `${a}.md`))).fm.effort, table[a], `${a}.md: effort of the table`)
    // Every call: the options it passes, or the definition of the variable it passes, carry an effort for each agent they name.
    // Comments set aside; the pass-through of ask() to agent() is not a call
    const code = WF.replace(/^\s*\/\/[^\n]*$/gm, '')
    const callArgs = at => {
      const args = []
      let depth = 0, start = at + 1, quote = null
      for (let i = at; i < code.length; i++) {
        const ch = code[i]
        if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = null; continue }
        if (ch === "'" || ch === '"') quote = ch
        else if ('([{'.includes(ch)) depth++
        else if (')]}'.includes(ch)) { if (--depth === 0) { args.push(code.slice(start, i).trim()); return args } }
        else if (ch === ',' && depth === 1) { args.push(code.slice(start, i).trim()); start = i + 1 }
      }
      throw new Error('call not closed at ' + at)
    }
    const calls = [...code.matchAll(/\b(agent|ask)\(/g)].filter(m => !code.slice(0, m.index).endsWith('function ')).map(m => ({ at: m.index, text: code.slice(m.index, m.index + 60), args: callArgs(m.index + m[0].length - 1) }))
    const through = calls.filter(c => c.args[0] === 'prompt' && c.args[1] === 'opts')
    assert.equal(through.length, 1, 'run-phase.js: the pass-through of ask() to agent()')
    const own = calls.filter(c => !through.includes(c))
    assert.ok(own.length >= 18, `run-phase.js: ${own.length} agent() and ask() calls found, 18 at least expected`)
    for (const c of own) {
      const o = c.args[1] || ''
      const options = /^[A-Za-z_$][\w$]*$/.test(o) ? (code.match(new RegExp(`\\bconst ${o.replace(/\$/g, '\\$')} = ([^\\n]*)`)) || [])[1] || '' : o
      const agents = (options.match(/agentType: /g) || []).length, efforts = (options.match(/\beffort: /g) || []).length
      assert.ok(agents > 0, `run-phase.js, ${c.text}: no agentType in its options`)
      assert.equal(efforts, agents, `run-phase.js, ${c.text}: an effort for each agent it may call`)
    }
    // The rule of the replanner, and the instruction that cites it
    const replanner = read(join(PLUGIN, 'agents', 'replanner.md'))
    assert.ok(replanner.includes('## Model and effort of a fix') && !replanner.includes('## Model of a fix'), 'replanner.md: the section')
    assert.ok(replanner.includes('The effort before the model: raise the effort before changing the model when the gap shows work done too fast on the right model (a case or a check skipped, a criterion half done); change the model when the gap is beyond that model.'), 'replanner.md: the effort before the model')
    const choice = JSON.parse(WF.match(/\nconst CHOICE_EFFORTS = (\[[^\]\n]*\])/)[1].replace(/'/g, '"'))
    assert.deepEqual(choice, ['low', 'medium', 'high', 'xhigh'], 'CHOICE_EFFORTS: never max')
    assert.ok(replanner.includes(`Effort: ${choice.map(e => `\`${e}\``).join(', ').replace(/, (`xhigh`)$/, ' or $1')}, never \`max\`.`), 'replanner.md: the efforts it may return')
    assert.ok(WF.includes('effort (low, medium, high or xhigh, never max) and reason, on one line, by your rules on the model and effort of a fix: the effort before the model;'), 'run-phase.js: the model choice cites the rule')
  })

  test('effort grid and pre-flight (0.25.0): format.md carries the grid and the template of plan-lint, prepare and the replanner cite it, run and ready check CLAUDE_CODE_EFFORT_LEVEL', () => {
    // The template offers the values plan-lint accepts, minus max, which it accepts with a warning
    const accepted = JSON.parse(SRC['plan-lint'].match(/\nconst EFFORTS = (\[[^\]\n]*\])/)[1].replace(/'/g, '"'))
    assert.deepEqual(accepted, ['low', 'medium', 'high', 'xhigh', 'max'])
    const offered = FORMAT.match(/^effort: high +# ([a-z |]+?);/m)
    assert.ok(offered, 'format.md: the effort line of the template')
    assert.deepEqual(offered[1].split(' | '), accepted.filter(e => e !== 'max'), 'format.md: the template offers the accepted efforts without max')
    assert.ok(FORMAT.includes('plan-lint accepts max with a warning'), 'format.md: max in the template')
    // The grid
    assert.ok(FORMAT.includes('## Model and effort of each task') && !FORMAT.includes('## Model of each task'), 'format.md: the section')
    for (const l of ['`low` for mechanical work on haiku', '`medium` for a well-specified task on sonnet', '`high` for a hard or long task, or one on opus', '`xhigh` only with its reason written in `model_reason`', 'never `max`']) assert.ok(FORMAT.includes(l), `format.md: grid line "${l}"`)
    // What plan-lint refuses and warns about, and what the run does with the effort of a fix
    assert.ok(FORMAT.includes('an `effort` other than `low`, `medium`, `high`, `xhigh` and `max`'), 'format.md: the error on an unknown effort')
    assert.ok(FORMAT.includes('about `effort: max` on a task still to do'), 'format.md: the warning on max')
    assert.ok(FORMAT.includes('It returns an effort with the model, from `low` to `xhigh`, never `max`; the workflow raises that effort to the task\'s effort, which serves as a floor too. The replanner is told to raise the effort before it changes the model: that is its rule, not something the workflow enforces.'), 'format.md: the replanner chooses the effort of a fix, the workflow raises it')
    assert.ok(FORMAT.includes('When the effort answer is missing or not valid, or when no choice is made, the fix runs at the task\'s effort, which can be `max`.'), 'format.md: the fix keeps the task\'s effort')
    assert.ok(FORMAT.includes('the fix runs on the task\'s model and at the task\'s effort'), 'format.md: no choice for opus or fable')
    // The preparation and the replanner cite the grid
    const grid = 'grid of "Model and effort of each task" in `format.md`'
    const prepare = text.prepare
    assert.ok(prepare.includes('## 2c. Model and effort of each task'), 'prepare: 2c title')
    assert.ok(prepare.includes(`\`effort\` along the ${grid}`), 'prepare: 2a')
    assert.ok(prepare.includes(`an \`effort\` along the ${grid}`), 'prepare: 2c')
    assert.ok(prepare.includes('- Effort: along the grid of `format.md`'), 'prepare: 2a effort bullet')
    assert.ok(prepare.includes('an `effort` outside the grid of `format.md`'), 'prepare: critical review')
    assert.ok(prepare.includes('why this model and this effort (grid of `format.md`)'), 'prepare: summary')
    assert.ok(read(join(PLUGIN, 'agents', 'replanner.md')).includes('its `effort` along the effort grid below'), 'replanner: added tasks')
    // The pre-flight of run and ready: the command, its permission rule, the text of the warning
    for (const s of ['run', 'ready']) {
      assert.ok(frontmatter(text[s]).fm['allowed-tools'].includes('Bash(printenv CLAUDE_CODE_EFFORT_LEVEL)'), `${s}: allowed-tools`)
      assert.ok(text[s].includes('`printenv CLAUDE_CODE_EFFORT_LEVEL`: if the variable is set, say in one line that it replaces the effort of each task and of each agent during the run'), `${s}: the command and the text of the warning`)
    }
    assert.ok(text.run.includes('say nothing. It is not blocking.'), 'run: not blocking')
    assert.ok(text.run.includes('`effort` along the grid of "Model and effort of each task" of that format (never `max`, `xhigh` only with its reason in `model_reason`)'), 'run: the pilot writes the effort of its tasks along the grid')
  })
  test('docs of the effort (0.25.0): the table of the agents, the precedence, the grid and the upgrade section follow the code', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), CFG = read(join(ROOT, 'docs', 'configuration.md')), UPG25 = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md'))
    const EF = Object.fromEntries([...WF.matchAll(/^const EFFORT = \{(.*)\}$/gm)][0][1].split(',').map(p => p.split(':').map(x => x.trim().replace(/'/g, ''))))
    for (const a of ['clerk', 'plan-reader', 'verifier', 'integrator', 'scribe', 'challenger', 'evaluator', 'replanner']) assert.ok(REF.includes(`| \`${a}\` | `) && new RegExp(`\\| \`${a}\` \\| \\w+ \\| ${EF[a]} \\|`).test(REF), `reference.md: ${a} at ${EF[a]}`)
    assert.ok(REF.includes('`CLAUDE_CODE_EFFORT_LEVEL` comes first, then the effort passed to the call, then the frontmatter') && REF.includes('The effort of the pilot session no longer plays'), 'reference.md: precedence')
    assert.ok(REF.includes('as Claude Code documents it') && REF.includes('Only the effort of the call over the frontmatter was also observed') && REF.includes('A `maxEffortLevel` setting, in any settings file (the lowest one applies), or an effort limit set by the organization still limits') && !REF.includes('`maxEffortLevel` managed setting'), 'reference.md: the precedence is documented, not observed, and a cap still limits it')
    assert.ok(REF.includes('chooses the model of the fix from the rejection, and its effort together with it'), 'reference.md: the model choice returns the effort too')
    assert.ok(UPG25.includes('the worker at the task\'s effort, a fix at the effort of item 3, and the model choice of a fix at `low`') && !UPG25.includes('(`medium` or `high`, see the table'), 'upgrading.md: item 2 follows the call')
    assert.ok(CFG.includes('## Task setting: `effort`') && CFG.includes('`xhigh` only with its reason written in `model_reason`') && CFG.includes('never `max`'), 'configuration.md: the grid')
    assert.ok(UPG25.includes('## From 0.24.0 to 0.25.0') && UPG25.includes('going back to 0.24.0 is supported') && UPG25.includes('refuses an unknown `effort`'), 'upgrading.md: the 0.25.0 section')
    const sec = CL.slice(CL.indexOf('## 0.25.0 '), CL.indexOf('## 0.24.0 '))
    assert.ok(sec.includes('`progress.json` stays `orchestre-progress/4`') && sec.includes('Going back to 0.24.0 is supported') && sec.includes('must be fixed'), 'CHANGELOG.md: the 0.25.0 section')
    assert.ok(sec.includes('the rest of a gap follows the language of the instructions') && sec.includes('the scenario FL5'), 'CHANGELOG.md: the language of a gap and the scenario FL5')
  })

  test('docs of 0.26.0: the CHANGELOG section, the upgrade section and the pane and run docs say the same', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md'))
    const sec = CL.slice(CL.indexOf('## 0.26.0 '), CL.indexOf('## 0.25.1 '))
    assert.ok(sec.includes('`progress.json` stays `orchestre-progress/4`') && sec.includes('`context_budget` or `max_turns` stays valid') && sec.includes('Going back to 0.25.1 is supported'), 'CHANGELOG.md: the 0.26.0 section')
    assert.ok(UPG.includes('## From 0.25.1 to 0.26.0') && UPG.includes('`orchestre-progress/4`') && UPG.includes('`context_budget` or `max_turns` stays valid') && UPG.includes('going back to 0.25.1 is supported'), 'upgrading.md: the 0.26.0 section')
    for (const w of ['`overdue`', 'Folded auto-decisions', 'compact Detail card', 'grouped log', 'end-of-plan summary', 'version of the plugin']) assert.ok(sec.toLowerCase().includes(w.toLowerCase()), `CHANGELOG.md: ${w}`)
    for (const w of ['**`overdue`** (0.26.0)', '**Folded auto-decisions** (0.26.0)', '**The compact Detail card** (0.26.0)', '**The grouped log** (0.26.0)', '**The end-of-plan summary** (0.26.0)', '**The version** (0.26.0)', '**Your turn, title and counters** (0.26.0)', 'an auto-decision `overdue` (0.26.0', 'it asks nothing and announces them in one line']) assert.ok(REF.includes(w), `reference.md: ${w}`)
    assert.ok(REF.includes('does not keep a run going') && !REF.includes('have not run for real yet'), 'reference.md: the known limits')
  })

  test('docs of 0.27.0: the CHANGELOG section, the upgrade section and the reference say the same about the measures', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), flat = t => t.replace(/\s+/g, ' ')
    const sec = CL.slice(CL.indexOf('## 0.27.0 '), CL.indexOf('## 0.26.0 '))
    assert.ok(sec.includes('`progress.json` stays `orchestre-progress/4`') && sec.includes('`plans/<name>/usage.json` (format `orchestre-usage/1`)') && sec.includes('outside git') && sec.includes('Going back to 0.26.0 stays possible') && sec.includes('0.26.0 ignores `usage.json`'), 'CHANGELOG.md: the 0.27.0 section')
    assert.ok(UPG.includes('## From 0.26.0 to 0.27.0') && UPG.includes('`orchestre-progress/4`') && UPG.includes('`orchestre-usage/1`') && UPG.includes('going back to 0.26.0 is supported') && UPG.includes('`settings.mjs check` reports that rule as missing until `settings.mjs apply`'), 'upgrading.md: the 0.27.0 section')
    for (const w of ['Measures file', 'Token counter', 'Sign of life', 'Usage-limit line', 'Cost line', 'Tokens in the end-of-plan summary', 'Measures of the workflow', 'Benchmark plan', '`usage.mjs`', '`command-running`', '`[ more ]` whenever its `when · where` line is cut']) assert.ok(sec.includes(w), `CHANGELOG.md: ${w}`)
    assert.ok(sec.includes('Not checked in a real session') && sec.includes('keeping the `tool.call` hook open until the call ends') && sec.includes('recorded as `no-activity`'), 'CHANGELOG.md: what has not been seen')
    // V14F: the tie of the agents in a worktree, the untied ones, a Bash call that ends at its timeout, the start measures after
    // the pass, the sessions that count, the pane fixes not seen; the same words in the reference
    const UNTIED = 'the plan readers, the replanner and its model choice, the evaluator of a re-evaluation after a refused pass, the clerks that note a start in a worktree, wait for a ruling, close a task or end the run, and the clerk that applies the rulings'
    const NOT_SEEN = '`[ more ]` on a cut `when · where` line at 58 columns, the label of the folded line falling back to `N later` at 50 and 44 columns, the short first button kept only for a ref at 44 columns, the grouped line after `[ ✓ All done ]`, and the singular `1 auto-decision`'
    const TIMEOUT = 'Bash call ends at its timeout'
    const MARKS = '`command-running` marks only a call still open 10 minutes after the agent\'s last activity'
    const PANELESS = 'a session that draws no pane (a pilot in the background) still counts, which no test covers'
    for (const w of [UNTIED, NOT_SEEN, TIMEOUT, '10 minutes at most unless `BASH_MAX_TIMEOUT_MS` raises it', MARKS, 'a long verification usually shows as `no-activity`', PANELESS, 'A session where the mod\'s hooks do not run (a Claude Code without the events) counts nothing', '(`Task <id> of the plan <plan>. First read`, `Challenge of the task <id> of the plan <plan>: `)', 'which ties nothing, so its requests never go under the task\'s `worker` step', 'The sign of a parallel task follows its worker, not the clerk that noted its start', 'taken once the scheduling pass has launched every task it can', 'the ready tasks left waiting for a slot']) assert.ok(sec.includes(w), `CHANGELOG.md: ${w}`)
    for (const w of [UNTIED, NOT_SEEN, TIMEOUT, '10 minutes at most unless `BASH_MAX_TIMEOUT_MS` raises it', MARKS, 'a long verification usually shows as `no-activity`', PANELESS, 'a session where the mod\'s hooks do not run counts nothing', '`Task <id> of the plan <plan>. First read` ties the worker isolated in a worktree to the `worker` step of `<id>`', '`Challenge of the task <id> of the plan <plan>: ` ties the challenger to its `challenge` step', 'a step marked so ties nothing: that clerk stays untied', 'the requests of the start clerk never go under the task\'s `worker` step', 'taken once the pass of the scheduling loop that launched it has launched every task it can', 'the ready tasks the pass left waiting for a slot; a task that waits for the checkout counts as not ready', '`ready-not-launched` above zero: every slot was taken']) assert.ok(flat(REF).includes(flat(w)), `reference.md: ${w}`)
    for (const w of ['### The measures file', '### Replay the benchmark plan', '**The sign of life** (0.27.0)', '**The usage-limit line** (0.27.0)', '**The cost line** (0.27.0)', '**Tokens in the end-of-plan summary** (0.27.0)', '`sh tests/toy-repo.sh <folder> --benchmark`', 'it pours nothing, and says so in one line, when the return carries no `run` or no `measures`', 'which the workflow reads from the line `progress.mjs run-start` printed', 'A `workflow` record with the same run, measure, task and step as an earlier one replaces it, so that pouring a run again counts it once', 'the task shows no sign, a reached limit included, while the run card still names the limit', 'to the run that ended last before the request, bounded by the time of the first request the counter saw', 'pilot\'s pre-flight before the plan\'s first run is not counted, and the launch of run N+1 is counted for run N', 'found in its prompt (`turn.start`) or, failing that, in the first of its Bash calls that carries one', 'becomes `command-running` or `no-activity`, the way a new silence would', 'so the sign of a parallel task follows its worker, not that clerk', 'A token count that is missing or zero is not shown; the context and a limit show only when `$.session.usage()` gives them (0% included)', '`usage-limit`', '`command-running`', '`no-activity`', 'is shown as a duration', 'input + output + cache creation; the cache reads are left out of the count', 'cache reads over input + output + cache creation + cache reads', '`command-running` relies on Claude Code keeping the `tool.call` hook open until the call ends: the acceptance of 0.27.0 saw it do so']) assert.ok(flat(REF).includes(flat(w)), `reference.md: ${w}`)
  })

  test('docs of 0.28.0: the CHANGELOG section, the upgrade section, the reference and the README say the same about the notification, the settings, the launch card, the receipt, the harness notes and the VS Code pane', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), RD = read(join(ROOT, 'README.md')), flat = t => t.replace(/\s+/g, ' ')
    const sec = CL.slice(CL.indexOf('## 0.28.0 '), CL.indexOf('## 0.27.0 '))
    assert.ok(sec.length > 0, 'the section of 0.28.0')
    assert.ok(sec.includes('`progress.json` stays `orchestre-progress/4`') && sec.includes('stays in format `orchestre-usage/1` and gains the record kinds `harness` and `receipt`') && sec.includes('a `usage.json` written by 0.27.0 is read as is') && sec.includes('Going back to 0.27.0 stays possible') && sec.includes('refuses to write a record of the kind `harness` or `receipt`') && sec.includes('`userConfig`'), 'CHANGELOG.md: the 0.28.0 section')
    assert.ok(UPG.includes('## From 0.27.0 to 0.28.0') && UPG.includes('`orchestre-progress/4`') && UPG.includes('`orchestre-usage/1`') && UPG.includes('Going back to 0.27.0 is supported') && UPG.includes('refuses a record of the kind `harness` or `receipt`') && UPG.includes('read as is'), 'upgrading.md: the 0.28.0 section')
    for (const w of ['Fixes of the measures', 'Notification outside Claude Code', 'Settings of the mod', 'Launch card', 'Arguments of `/orchestre:run`', 'Harness notes', 'Measures file', 'Run receipt', 'The pane in the VS Code extension', 'neither plays', 'the sound it keeps wins over its `/config` row', 'the mod has no `/config` row', '`receipt: placed in the conversation by /progress for run <run>`', '`receipt: none recorded for run <run>`', 'a pilot started with `claude --bg`', 'Not checked in a real session', 'the three rows of the mod in `/config`', 'its redraw with the harness notes after the pilot\'s pour', 'whether the receipt record lands before the pour', 'the whole-line click on the lines of "Your turn" and on the log counter', 'a toast to 500 characters and of the status line to 200', 'these two limits come from the plan, not from the documentation of Claude Code']) assert.ok(sec.includes(w), `CHANGELOG.md: ${w}`)
    for (const w of ['It also draws in the VS Code extension since 2.1.299, without keyboard shortcuts and with clickable lines', '**The settings of the mod** (0.28.0)', '**The launch card** (0.28.0)', '**The run receipt** (0.28.0)', '**The pane in the VS Code extension** (0.28.0)', '**The harness notes** (0.28.0)', 'When it is sent, neither the toast nor the sound plays', 'once `/progress sound` has been used, the sound it keeps in the store wins over the `/config` row', 'In the VS Code extension the mod has no `/config` row (R5', 'so its settings are changed from the terminal', '`[ Command in the prompt ]`', '`--mode <auto|deviation|phase>` and `--parallelism <n>`', 'stays in format `orchestre-usage/1`', 'a `usage.json` written by 0.27.0 is read as is', 'read as `harness: []` and `receipt: null`', '`receipt: placed in the conversation by /progress for run <run>`, `receipt: not placed for run <run>`', '`receipt: none recorded for run <run>`', 'nly the session that ran the run\'s agents places it and records it', 'There is no receipt for a pilot started with `claude --bg`: a session that draws nothing never starts following the plan, so the reread of `progress.json` that places the receipt never runs there', 'It is not placed in the VS Code extension', 'the pilot writes its full summary', 'ilot\'s requests go to the run in progress; between two runs, to the run that ended last before the request', 'the key reminders (`1:`, `l:`, `x:`)', 'a click does what the key does in a terminal: it opens the detail card of the line, switches between the last entries and the whole log, or closes the card', 'a toast is cut to 500 characters and the status line to 200, on every surface of that session, until the next session start', 'A surface the mod does not know keeps the keys and cuts nothing', 'the native notification and the toast on each surface (terminal, Desktop app, VS Code extension)', 'the receipt\'s redraw with the harness notes after the pilot\'s pour', 'the whole-line click on the lines of "Your turn" there']) assert.ok(flat(REF).includes(flat(w)), `reference.md: ${w}`)
    assert.ok(!REF.includes('nothing is drawn.') || !REF.includes('In the VS Code extension panel, under'), 'reference.md: the VS Code extension draws')
    assert.ok(!REF.includes('Resume command in the prompt') && RD.includes('`[ Command in the prompt ]`') && !RD.includes('Resume command in the prompt'), 'the button is `[ Command in the prompt ]` in the README and the reference')
    for (const w of ['## What the `/progress` mod reaches', '**Reads:**', '**Writes:**', '**Launches:**', '**Submits:**', '`$.process.run`', '--mode <auto\\|deviation\\|phase>']) assert.ok(RD.includes(w), `README.md: ${w}`)
    // V21F (F1): a click during a turn of the pilot and a "sent" without a run, in one wording, in the five texts; the note of the card says the same
    const CLICK = 'While Claude is in a turn of the main conversation, the card does not offer `[ ▶ Run phase N ]` and says why, and a click on a card drawn before that turn puts the command in the prompt: nothing runs.'
    const SENT = 'A sent command whose turn ends without a new run gives `[ ▶ Run phase N ]` back.'
    const line = (t, head) => { const i = t.indexOf(head); return i < 0 ? '' : t.slice(i, t.indexOf('\n', i)) }
    const LAUNCH = { 'reference.md, the launch card': line(REF, '- **The launch card** (0.28.0)'), 'CHANGELOG.md, Launch card': line(sec, '- Launch card.'), 'README.md, the row of the launch card': line(RD, '| `[ ▶ Run phase N ]`'), 'README.md, Submits': line(RD, '- **Submits:**'), 'upgrading.md, item 3': line(UPG.slice(UPG.indexOf('## From 0.27.0 to 0.28.0')), '3. The run card offers') }
    for (const [where, t] of Object.entries(LAUNCH)) {
      assert.ok(t.includes(CLICK) && t.includes(SENT), `${where}: the click during a turn and the sent without a run`)
      assert.ok(!t.includes('once the current turn ends'), `${where}: no run queued behind a turn`)
    }
    const VM = read(join(PLUGIN, 'hooks', 'view-model.mjs'))
    assert.ok(VM.includes("busy: 'no Run while Claude is in a turn: the button comes back once the turn ends'") && VM.includes("idle: 'runs /orchestre:run as if typed, on a click only'"), 'LAUNCH_NOTES: the note during a turn, and an idle note that queues nothing')
    // V21F (F2, F5 c): which session places the receipt, and why a pilot started with claude --bg gets none
    for (const w of ['the session where an agent tied to a task of the plan (by its `progress.mjs step` command or the opening words of its prompt, as for the sign of life) was active since the run started', 'A session that only follows the plan places nothing, even when a subagent of its own works during the run']) assert.ok(flat(REF).includes(w), `reference.md: ${w}`)
    for (const w of ['the one where an agent tied to a task of the plan was active since the run started, never a session that only follows the plan, even when a subagent of its own works during the run', 'because a session that draws nothing never starts following the plan, so the reread of `progress.json` that places the receipt never runs there']) assert.ok(sec.includes(w), `CHANGELOG.md: ${w}`)
    assert.ok(SRC.usage.includes('never a session that only') && SRC.usage.includes('follows the plan), when it sees the run end'), 'usage.mjs: its header says which session writes the receipt')
    // V21F (F5 a, b, d)
    assert.ok(REF.includes('a toast says what changed; that note stays a toast only. Since 0.28.0 each of the others goes first through `$.ui.notify`') && !REF.includes('each of them goes first through'), 'reference.md: the note after 15 minutes stays a toast')
    assert.ok(!REF.includes('It only reads `plans/<name>/progress.json`') && REF.includes('It writes `progress.json` only through `scripts/progress.mjs`, which its buttons run'), 'reference.md: what the mod reads and writes')
    assert.ok(!RD.includes('It never writes the plan') && RD.includes('- **Writes:** `progress.json`, through its writer `scripts/progress.mjs`, which the buttons run'), 'README.md: the mod writes progress.json through progress.mjs')
    assert.ok(RD.includes("The pilot asks no question when both are given, or when one is given and the plan's configuration gives the other"), 'README.md: when the arguments launch without a question')
    // V21F (F6): what the acceptance of 0.27.0 saw is off the lists of what was not seen; usage.json and /workflows are two measures
    for (const w of ['which has not been shown yet', 'the match of its totals with `/workflows`', 'a live `/orchestre:run` pouring them has not been seen', '`/workflows` stays the reference']) assert.ok(!REF.includes(w), `reference.md, no longer: ${w}`)
    for (const w of ['came to 65–87% of the `totalTokens` of `/workflows` per phase run', 'Every agent of the run is counted in `usage.json`.', 'A benchmark therefore compares `usage.json` with `usage.json`.', 'saw the pilot pour 12 workflow records per phase run under that run\'s number', 'saw the rest of 0.27.0 in a real session']) assert.ok(REF.includes(w), `reference.md: ${w}`)
    // 0.28.0 as released lists all four as not seen; the acceptance of 0.28.0 saw the first three, so the reference keeps only the last (V29)
    for (const w of ['a click on `[ ▶ Run phase N ]` during a turn of the pilot', 'the pilot reading the two arguments the card passes', 'the plan reader on haiku copying `run_start_output` (if it does not, no measures are poured, with no message)', 'a harness note given by a real agent']) assert.ok(sec.includes(w), `not seen in a real session: ${w}`)
    assert.ok(REF.includes('the receipt\'s redraw with the harness notes after the pilot\'s pour') && !REF.includes('a harness note given by a real agent') && !REF.includes('the pilot reading the two arguments the card passes') && !REF.includes('a click on `[ ▶ Run phase N ]` during a turn of the pilot'), 'reference.md: what the acceptance of 0.28.0 saw is off the list')
    // V21F (F6 e): the settings of the mod and the arguments in docs/configuration.md, as the manifest gives them
    const CONF = read(join(ROOT, 'docs', 'configuration.md'))
    assert.ok(CONF.includes('## Mod settings: `userConfig`'), 'configuration.md: the settings of the mod')
    for (const [k, v] of Object.entries(JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).userConfig)) assert.ok(CONF.includes(`| \`${k}\` | ${v.title} | ${v.default ? 'on' : 'off'} |`), `configuration.md: ${k}`)
    for (const w of ['once `/progress sound` has been used, the sound it keeps in the store wins over the `/config` row', 'The VS Code extension has no `/config` row for these settings', '`--mode <auto|deviation|phase>` and `--parallelism <n>` (1 to 8) replace `default_mode` and `max_parallelism` for that launch only']) assert.ok(CONF.includes(w), `configuration.md: ${w}`)
  })

  // The real-time guard, in one wording (V29F): reading .env files is the Read rules' alone; what the guard does not see
  const GUARD_ENV = 'reading `.env` files stays refused by the `Read(...)` rules of the settings alone'
  const GUARD_LIMITS = 'does not see a push or a merge in a script file or a program (node, python…), in a script a shell reads from its input (a heredoc, a here-string, a pipe), behind a program built by an expansion (`$x push`; a git or gh verb built by one is refused), behind a program that runs its arguments and that the guard does not unwrap (`find -exec`, `watch`…), through a git alias from a config file, from `GIT_CONFIG_*` variables or through another alias, or through a `gh` alias, nor during a run of a plan other than the one the mod follows.'

  test('docs of 0.29.0: the CHANGELOG section, the upgrade section, the reference and the configuration say the same about the text-only rejection, the targeted reads, the challenger, the guard and the launch card', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), RD = read(join(ROOT, 'README.md')), CONF = read(join(ROOT, 'docs', 'configuration.md')), flat = x => x.replace(/\s+/g, ' ')
    const sec = CL.slice(CL.indexOf('## 0.29.0 '), CL.indexOf('## 0.28.0 '))
    assert.ok(sec.length > 0, 'the section of 0.29.0')
    assert.ok(sec.includes('`progress.json` stays `orchestre-progress/4`') && sec.includes('Going back to 0.28.0 stays possible') && sec.includes('V26, the model of a fix by the ladder, is cancelled (EC1') && sec.includes('V27, the verification timeout, is cancelled (EC2') && sec.includes('V28, the real-time guard, is delivered (EC3') && sec.includes('there is no key `verification_timeout`'), 'CHANGELOG.md: the 0.29.0 section')
    assert.ok(UPG.includes('## From 0.28.0 to 0.29.0') && UPG.includes('`orchestre-progress/4`') && UPG.includes('Going back to 0.28.0 is supported') && UPG.includes('there is no `verification_timeout`'), 'upgrading.md: the 0.29.0 section')
    // The exception of V23, in the words of format.md, in each place that describes the ladder
    const EXC = "gets no model choice: its fix runs on the task's model and at the task's effort (sonnet for a task without `model`, not along the `escalation` ladder)"
    assert.ok(FORMAT.includes('A rejection by the evaluation whose gaps are all `[text]` ' + EXC), 'format.md: the exception')
    for (const [name, text] of [['reference.md', REF], ['CHANGELOG.md', sec], ['upgrading.md', UPG.slice(UPG.indexOf('## From 0.28.0 to 0.29.0'), UPG.indexOf('## From 0.27.0 to 0.28.0'))]]) assert.ok(flat(text).includes(flat(EXC)), `${name}: the exception of the text-only rejection`)
    assert.ok(CONF.includes('since 0.29.0 the ladder does not apply to a rejection by the evaluation whose gaps are all `[text]`'), 'configuration.md: the exception')
    // The guard: the .env files and its limits, each text on its own (F2 of V29R: `A && B || C` left the upgrade section unchecked)
    const GUARD = [['reference.md', REF], ['CHANGELOG.md', sec], ['upgrading.md', UPG.slice(UPG.indexOf('## From 0.28.0 to 0.29.0'), UPG.indexOf('## From 0.27.0 to 0.28.0'))]]
    for (const [name, x] of GUARD) {
      assert.ok((x.length > 0) && (flat(x).includes(GUARD_ENV)), `${name}: the Read rules alone refuse reading .env files`)
      assert.ok((x.length > 0) && (flat(x).includes(flat(GUARD_LIMITS))), `${name}: the known limits of the guard`)
    }
    assert.ok(flat(REF).includes('reading `.env` files stays refused by the `Read(...)` rules of the settings alone (`Read(.env)`, `Read(.env.*)` and their exceptions), which the guard does not check') && flat(REF).includes('A run left `in-progress` by a crash keeps the agents\' pushes refused until the run is closed') && flat(REF).includes('a guard in error lets the call through'), 'reference.md: the guard')
    const GUARD_SRC = read(join(PLUGIN, 'hooks', 'guard-model.mjs'))
    assert.ok(GUARD_SRC.includes('export const DENY_RULES') && GUARD_SRC.includes("'Bash(gh pr merge *)'"), 'guard-model.mjs: the rules the docs cite')
    // The targeted reads, the challenger, the launch card, the measure
    for (const w of ['**Text-only rejection** (0.29.0)', '**Targeted reads** (0.29.0)', '**The real-time guard** (0.29.0)', 'stops at the first one that exits with a code other than 0 (that command is `by`)', 'then from the last run (0.29.0; 0.28.0 took the plan\'s configuration first), then from `default_mode`', '`skipped: text-only rejection`', 'the commands after it are not run (0.29.0)', "searches `DISCOVERY.md` and `HANDOFF.md` instead of reading them whole"]) assert.ok(flat(REF).includes(flat(w)), `reference.md: ${w}`)
    assert.ok(!REF.includes("then from `default_mode` and `max_parallelism` of the plan's `orchestre.config.json` (a key that is absent or invalid is ignored, key by key), then from the last run"), 'reference.md: the launch card order of 0.28.0 is gone')
    assert.ok(sec.includes('0.28.0 took the configuration before the last run') && UPG.includes('before those of `orchestre.config.json`'), 'CHANGELOG.md and upgrading.md: the launch card order')
    assert.ok(read(join(PLUGIN, 'hooks', 'view-model.mjs')).length > 0 && flat(REF).includes('Of 0.29.0, covered by tests but not seen in a real session: the guard refusing `gh pr merge`'), 'reference.md: the guard on gh pr merge is not seen yet')
  })

  test('docs of 0.29.0 (V29F): the guard in one wording (its scope, its limits), the launch card after a run, the README, one list of what was not seen, the text-only exception', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), RD = read(join(ROOT, 'README.md')), CONF = read(join(ROOT, 'docs', 'configuration.md')), flat = x => x.replace(/\s+/g, ' ')
    const between = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, `section: ${a}`); return t.slice(i, j) }
    const SRC_GUARD = read(join(PLUGIN, 'hooks', 'guard-model.mjs'))
    // The four texts of the guard: the reference bullet and its Known limits, the CHANGELOG item, step 4 of the upgrade, the header of guard-model.mjs
    const HEAD = SRC_GUARD.slice(0, SRC_GUARD.indexOf('\n\n')).split('\n').map(l => l.replace(/^\/\/ ?/, '')).join(' ')
    const TEXTS = [
      ['reference.md, the guard bullet', between(REF, '- **The real-time guard** (0.29.0)', '\n- ')],
      ['reference.md, Known limits', between(REF, '- The real-time guard (0.29.0) refuses', '\n- ')],
      ['CHANGELOG.md, Real-time guard', between(CL, '- Real-time guard. ', '\n- ')],
      ['upgrading.md, step 4', between(between(UPG, '## From 0.28.0 to 0.29.0', '## From 0.27.0 to 0.28.0'), '4. ', '\n5. ')],
      ['guard-model.mjs, the header', HEAD],
    ]
    for (const [name, x] of TEXTS) {
      assert.ok((flat(x).includes(flat(GUARD_LIMITS))), `${name}: the known limits, in one wording`)
      assert.ok((flat(x).includes('any subagent of the session (a call that carries an `agentId`), not only the agents of the workflow')), `${name}: any subagent of the session`)
    }
    // No text promises every spelling
    const docs = readdirSync(join(ROOT, 'docs')).filter(f => f.endsWith('.md')).map(f => [`docs/${f}`, read(join(ROOT, 'docs', f))])
    const titles = [...read(join(ROOT, 'tests', 'mod-progress.test.mjs')).matchAll(/testCase\('([^']*)'/g)].map(m => m[1]).join('\n')
    for (const [name, x] of [...docs, ['CHANGELOG.md', CL], ['README.md', RD], ['guard-model.mjs', SRC_GUARD], ['the case titles of mod-progress.test.mjs', titles]]) {
      for (const w of ['whatever its spelling', 'however spelled']) assert.ok(!flat(x).includes(w), `${name}: no "${w}"`)
    }
    // F5: the README says what the mod refuses and what it reads for it
    const reach = between(RD, '## What the `/progress` mod reaches', '\n## ')
    assert.ok(reach.includes('- **Refuses:** during a run, the Bash calls of any subagent of the session (not only the agents of the workflow) that the guard reads as `git push` or `gh pr merge` (0.29.0). To know a run is in progress, it reads the plan\'s `progress.json`. A guard in error lets the call through'), 'README.md: the Refuses line')
    // F4: after a run, the card keeps the last run's values until its buttons change them
    const CARD = 'After a run, the card offers the last run\'s mode and parallelism until its buttons change them, so a change of `orchestre.config.json` takes effect from the card only once the buttons choose it.'
    for (const [name, x] of [['reference.md, the launch card', between(REF, '- **The launch card** (0.28.0)', '\n- ')], ['README.md, the launch row', between(RD, '| `[ ▶ Run phase N ]`, `mode ▾`', '\n')], ['configuration.md', CONF]]) assert.ok((flat(x).includes(CARD)), `${name}: the card after a run`)
    // F6: one list of what 0.29.0 has not seen in a real session, in the reference and the CHANGELOG
    const SEEN = 'covered by tests but not seen in a real session: the real-time guard refusing a call of a subagent (only the engine kit ran it; the refusal reaching an agent as a tool error with the hook\'s text was seen in a trial of the mod, R1, not with the guard itself; the acceptance of 0.29.0 checks it in a toy repository before the release is merged), the launch card taking the last run before the configuration, the text-only rejection with the evaluator reading the diff of the fix, the targeted reads of the worker and the replanner, and the challenger\'s stop at the first command that detects a mutation.'
    const SEEN_NOW = 'the guard refusing `gh pr merge` in a real session, the launch card taking the last run before the configuration, the text-only rejection with the evaluator reading the diff of the fix, the challenger\'s stop at the first command that detects a mutation, the saving of the targeted reads (not measured), whether the one-hour cache of `subagentPromptCacheTtl` was applied'
    assert.ok((flat(between(REF, '## Known limits', '\n## ')).includes(SEEN_NOW)), 'reference.md, Known limits: what 0.29.0 has still not seen after its acceptance')
    assert.ok((flat(between(CL, '- Not checked in a real session. Of 0.29.0', '\n\n')).includes(SEEN)), 'CHANGELOG.md 0.29.0: what it has not seen')
    // F7: the text-only exception, in the words of format.md, where the ladder or the cases without a model choice are given
    const EXC = "A rejection by the evaluation whose gaps are all `[text]` gets no model choice: its fix runs on the task's model and at the task's effort (sonnet for a task without `model`, not along the `escalation` ladder)."
    assert.ok(FORMAT.includes(EXC), 'format.md: the sentence quoted')
    for (const [name, x] of [['ready/SKILL.md, models', between(text.ready, '2. Models:', '\n   - ')], ['configuration.md, no model choice', between(CONF, '`plan-lint` refuses any other value with an error.', '\n')], ['reference.md, the model of a fix', between(REF, 'Each task carries its model and the reason for it', '\n')]]) assert.ok((flat(x).includes(EXC)), `${name}: the text-only exception`)
  })

  test('docs of 1.0.0: the version, the CHANGELOG section, the upgrade section, the README requirements, the sign of life, the manual permission mode, the guard limits and the allowed-tools of the run', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), RD = read(join(ROOT, 'README.md')), flat = x => x.replace(/\s+/g, ' ')
    const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, `section: ${a}`); return s.slice(i, j) }
    assert.ok(JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version === '1.0.0' && RD.includes('orchestre-1.0.0-E8743B') && RD.includes('0.11 to 1.0.0.'), 'the version, the badge and the README line')
    const sec = between(CL, '## 1.0.0 — ', '## 0.29.0 — ')
    assert.ok(sec.includes('`progress.json` stays `orchestre-progress/4`') && sec.includes('unchanged since 0.25.1') && sec.includes('Going back to 0.29.0 stays possible'), 'CHANGELOG.md: what 1.0 guarantees')
    for (const w of ['`quiet N min`', 'one command per call'.replace('one command per call', 'its own Bash call'), 'mutations counted', 'no `error TS` line', 'auto permission mode', 'for 1.1'.replace('for 1.1', '1.1')]) assert.ok(flat(sec).includes(w), `CHANGELOG.md 1.0.0: ${w}`)
    assert.ok(UPG.includes('## From 0.25.1 to 1.0.0') && UPG.includes('`orchestre-usage/1`') && UPG.includes('a plan written for 0.25.1 runs as it is'), 'upgrading.md: the 1.0.0 section')
    assert.ok(RD.includes('The requirement stays Claude Code 2.1.287.') && RD.includes('that feature falls back and the pane keeps its behavior of 0.25.1') && RD.includes('A run needs the auto permission mode'), 'README.md: the requirements and the permission mode')
    assert.ok(RD.includes('brand/screenshots/progress-panel.png') && /alt="The \/progress pane between two phases/.test(RD), 'README.md: the image and its alt text')
    const LIM = flat(between(REF, '## Known limits', '\n## '))
    assert.ok(LIM.includes('A run needs the auto permission mode.') && LIM.includes('about 30 prompts') && LIM.includes('is planned for 1.1') && !LIM.includes('the manual permission mode (see the heredoc'), 'reference.md: the manual permission mode')
    assert.ok(flat(REF).includes('From 2 minutes') || flat(REF).includes('from 2 minutes (1.0.0'), 'reference.md: the sign of life')
    for (const w of ['`CALM_MS`', '`quiet N min`', 'challenge of <id>, mutations tried', 'follow the plan\'s `language`', 'its own Bash call']) assert.ok(flat(REF).includes(w), `reference.md: ${w}`)
    // The real-time guard bullet of Known limits keeps its limits and the .env sentence, each checked in its own place
    const GB = between(REF, '- The real-time guard (0.29.0) refuses', '\n- ')
    assert.ok(GB.includes('reading `.env` files stays refused by the `Read(...)` rules of the settings alone') && GB.includes('or through a `gh` alias'), 'reference.md, Known limits: the guard bullet keeps the .env sentence and its limits')
    assert.ok(between(REF, '- **The real-time guard** (0.29.0)', '\n- ').includes('`.env`'), 'reference.md: the guard bullet of the pane names .env')
    // allowed-tools of the run: `ls -A` is the only ls rule, and nothing that could print the content of a file
    const rules = FM.run.fm['allowed-tools']
    assert.deepEqual(rules.filter(r => r.startsWith('Bash(ls')), ['Bash(ls -A)'], 'run: Bash(ls -A) is the only ls rule')
    for (const p of ['Bash(cat', 'Bash(head', 'Bash(tail', 'Bash(less', 'Bash(more', 'Bash(grep', 'Read(']) assert.ok(!rules.some(r => r.startsWith(p)), `run: no rule ${p}`)
    // The list is pinned whole (F2 of V32R): a prefix list lets `Bash(sed *)` or `Bash(*)` through, and any command that could print a file (a `.env`) must be a deliberate change of this test
    assert.deepEqual(rules, [...['plan-lint', 'settings', 'progress', 'worktrees', 'usage', 'migrate'].map(s => `Bash(node \${CLAUDE_PLUGIN_ROOT}/scripts/${s}.mjs *)`), 'Bash(claude --version)', 'Bash(node --version)', 'Bash(printenv CLAUDE_CODE_EFFORT_LEVEL)', 'Bash(ls -A)', 'Bash(git rev-parse *)', 'Bash(git status *)', 'Bash(git branch --list *)'], 'run: allowed-tools, the exact list')
  })

  // The writes to the remote that neither the guard nor the deny rules refuse (F1 of V32R), in one wording
  const GUARD_REMOTE = "Neither the guard nor the `deny` rules of the settings refuse a merge through the GitHub API (`gh api … pulls/<n>/merge`, a GraphQL `mergePullRequest`), `gh repo sync <repo>`, `git send-pack`, `git subtree push`, `git http-push`, or an HTTP client such as `curl`: for these writes to the remote, only Claude Code's permission mode stands, and what its auto mode does with them has not been checked."

  test('docs of 1.0.0 (V32F): the writes to the remote that nothing refuses, in each text of the guard and the README; the docs slips of the review', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), RD = read(join(ROOT, 'README.md')), flat = x => x.replace(/\s+/g, ' ')
    const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, `section: ${a}`); return s.slice(i, j) }
    const SRC = read(join(PLUGIN, 'hooks', 'guard-model.mjs'))
    const HEAD = SRC.slice(0, SRC.indexOf('\n\n')).split('\n').map(l => l.replace(/^\/\/ ?/, '')).join(' ')
    // Each text on its own: removing the clause from any one fails
    for (const [name, x] of [['reference.md, the guard bullet', between(REF, '- **The real-time guard** (0.29.0)', '\n- ')], ['reference.md, Known limits', between(REF, '- The real-time guard (0.29.0) refuses', '\n- ')], ['guard-model.mjs, the header', HEAD], ['CHANGELOG.md, 1.0.0', between(CL, '## 1.0.0 — ', '## 0.29.0 — ')], ['upgrading.md, 0.25.1 to 1.0.0', between(UPG, '## From 0.25.1 to 1.0.0', '## From 0.28.0 to 0.29.0')]]) assert.ok(flat(x).includes(flat(GUARD_REMOTE)), `${name}: the writes to the remote that nothing refuses`)
    // The released texts keep their wording: the 0.29.0 sections do not carry the clause
    assert.ok(!flat(between(CL, '## 0.29.0 — ', '## 0.28.0 — ')).includes('gh repo sync') && !flat(between(UPG, '## From 0.28.0 to 0.29.0', '## From 0.27.0 to 0.28.0')).includes('gh repo sync'), 'the 0.29.0 texts are as released')
    // The README says what refuses what
    assert.ok(RD.includes('The settings deny <code>git push</code> in its usual forms and <code>gh pr merge</code>, and during a run the <code>/progress</code> mod refuses them to the subagents. Other writes to the remote, a merge through <code>gh api</code> for example, are left to Claude Code\'s permission mode (see Known limits in <code>docs/reference.md</code>).') && !RD.includes('No agent is allowed to push'), 'README.md: what refuses what')
    assert.ok(flat(between(REF, '- No agent is allowed to push', '\n- ')).includes('Other writes to the remote are left to Claude Code\'s permission mode'), 'reference.md: the security bullet')
    // The forms the clause names are let through by refusal(), and the two it refuses are still refused
    for (const c of ['gh api -X PUT repos/o/r/pulls/1/merge', "gh api graphql -f query='mutation{mergePullRequest(input:{pullRequestId:\"x\"}){clientMutationId}}'", 'gh repo sync o/fork --branch main', 'git send-pack origin HEAD:refs/heads/main', 'git subtree push --prefix=lib origin main', 'git http-push', 'curl -X PUT https://api.github.com/repos/o/r/pulls/1/merge']) assert.equal(refusal(c), null, `the guard lets through: ${c}`)
    for (const c of ['git push origin main', 'gh pr merge 1']) assert.ok(refusal(c), `the guard refuses: ${c}`)
    // F4: going back to 0.29.0, and the fallback of the sign of life that 0.28.0 dropped
    const item5 = between(UPG, '5. 0.29.0 to 1.0.0:', '\n\n')
    assert.ok(flat(item5).includes('Going back to 0.29.0 is supported: you lose the `quiet N min` sign of life') && flat(item5).includes('and nothing else'), 'upgrading.md: what going back to 0.29.0 loses')
    assert.ok(flat(between(UPG, '## From 0.27.0 to 0.28.0', '## From 0.26.0 to 0.27.0')).includes('0.28.0 dropped the fallback of the sign of life on the age of the last step of `progress.json`'), 'upgrading.md: 0.28.0 dropped the fallback')
    // F5: the Development map names these files, and each exists
    const MAP = between(REF, '├── hooks/hooks.json', '├── sounds/')
    for (const f of ['guard-model.mjs', 'settings-model.mjs', 'usage-model.d.mts', 'silence-model.d.mts', 'settings-model.d.mts', 'guard-model.d.mts']) assert.ok(MAP.includes(f) && existsSync(join(PLUGIN, 'hooks', f)), `reference.md, the Development map: hooks/${f}`)
  })

  test('harness notes (V18): the five reports accept `harness`, the six agents that write them carry one rule, the plan reader copies run_start_output, all and max_phase', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // One rule, word for word: the worker's (the isolated worker carries it too), the verifier's, the evaluator's, the challenger's, the integrator's
    const RULE = '- Harness notes: when the tooling around you fails you (a command it refused or lost, an expected file that is missing, a tool that does not answer), add one short text per fact to `harness`, in the language your instructions give, naming the command or the path. It is optional: leave it out when nothing failed. Never a deviation from the plan, a doubt about the work or a finding: those have their own fields, and `harness` changes no verdict.'
    const WRITERS = ['worker', 'isolated-worker', 'verifier', 'evaluator', 'challenger', 'integrator']
    for (const a of WRITERS) assert.ok(agent(a).split('\n').includes(RULE), `${a}.md: the rule of the harness notes, a bullet of its own`)
    for (const a of AGENTS.filter(x => !WRITERS.includes(x))) assert.ok(!/harness/i.test(agent(a)), `${a}.md writes no harness note`)
    // The rule sits outside the guard rules the isolated agents share (they stay identical, see the challenger test)
    const guard = t => (t.match(/- Commands, in your worktree:[\s\S]*?\n(?=- |\n|$)/) || [''])[0]
    assert.ok(!guard(agent('challenger')).includes('Harness notes') && !guard(agent('isolated-worker')).includes('Harness notes'), 'the rule is no part of the guard rules')
    // The schemas: the five reports, the isolated worker's through REPORT_S, no other one
    assert.ok(WF.includes("const HARNESS_P = { harness: strs }"), 'HARNESS_P: a list of texts, optional')
    for (const n of ['REPORT_S', 'VERIF_S', 'EVAL_S', 'CHALLENGE_S', 'INTEG_S']) assert.ok(def(n).includes('...HARNESS_P'), `${n} accepts harness`)
    for (const n of ['PLAN_S', 'SCRIBE_S', 'CLERK_S', 'REPLAN_S', 'SCOPE_S']) assert.ok(!def(n).includes('HARNESS_P'), `${n} has no harness`)
    assert.ok(def('REPORT_ISOLATED_S').includes('Object.entries(REPORT_S.properties).filter(([k]) => !(k in PROGRESS_P))'), 'the isolated worker\'s schema derives from REPORT_S, harness included')
    assert.equal(WF.split('...HARNESS_P').length - 1, 5, 'five schemas carry it')
    // The key never enters a prompt of the workflow: the agents' rules carry the rule, the prompts the data
    assert.ok(!/\$\{[^}]*harness/.test(WF), 'no prompt cites the notes')
    for (const l of ['`harness: ${t.id} ${step}: ${short(n, 300)}`', 'const harnessOf = () => (harness.size ? { harness: Object.fromEntries(harness) } : {})']) assert.ok(WF.includes(l), `run-phase.js: ${l}`)
    // The plan reader (V15 asked for it): the line run-start prints goes into run_start_output, as is; all and max_phase as plan-lint prints them
    const reader = agent('plan-reader')
    assert.ok(reader.includes('copy the line it printed (`progress: run <n> opened …`), as is, into `run_start_output`'), 'plan-reader.md: run_start_output')
    assert.ok(reader.includes('`all` (every task of the plan, of every phase, with its status) and `max_phase` are copied as plan-lint prints them'), 'plan-reader.md: all and max_phase')
    assert.ok(def('pRunStart').includes('(\\`progress: run <n> opened …\\`) in run_start_output, exactly as printed') && def('pReader').includes('Copy \\`all\\`'), 'the instructions of the workflow say the same')
  })

  test('0.27.0: the pilot pours the measures of the workflow into the measures file, with the command usage.mjs reads', () => {
    // The sentence of the skill, and the script it names: the verb, the shape of the batch, the run of the batch standing for its records
    // V15: under the run of the report, only when it carries both run and measures, never a number read from progress.json
    // V19: the harness notes of the report go with the measures, in the same batch
    const sentence = 'when it carries both `run` and `measures`, pour its `measures` and its `harness` notes into the measures file of the plan, once, whatever its `status`: the run\'s number is the report\'s `run`, never one read from `<plan>/progress.json`, and the command is `node ${CLAUDE_PLUGIN_ROOT}/scripts/usage.mjs add <plan>`, with `{"run":<run>,"records":<measures>,"harness":<harness>}` on standard input in a quoted heredoc, as for `rule` below, `run`, `measures` and `harness` copied as they are; without a `harness` key in the report, leave `"harness"` out. Pouring the same run again counts it once. A report without `run` or without `measures` (a run that did not open, or a plan reader that did not copy the line of `run-start`) pours nothing: say so in one line.'
    assert.ok(text.run.includes(`4. On receiving the report, ${sentence}`), 'run: the pour of the measures, first thing on the report')
    assert.ok(!text.run.includes('highest `number`'), 'run: no run number read again from progress.json')
    assert.ok(SRC.usage.includes("argv[0] !== 'add'") && SRC.usage.includes('E.records') && SRC.usage.includes('E.run') && SRC.usage.includes('E.harness'), 'usage.mjs: add, { run, records, harness }')
    assert.ok(SRC.usage.includes('so that pouring a run twice counts it once'), 'usage.mjs: its header says what the skill says')
    // The workflow returns the key on every exit, through finish, and no step written by progress.mjs carries it
    assert.ok(WF.includes('...v, ...(runNumber != null ? { run: runNumber } : {}), measures, ...harnessOf(), progress_failures') && WF.includes(': { ...v, measures, ...harnessOf() }'), 'workflow: measures on every return, and the run opened when it is known')
    // Every measure the workflow records is one the skill's script validates: a name, a value that is a text, a number or null
    const names = [...WF.matchAll(/measure\('([a-z-]+)'/g)].map(m => m[1])
    assert.deepEqual(sorted([...new Set(names)]), ['model-choice-call', 'model-choice-ladder', 'not-ready', 'ready-not-launched', 'tasks-in-progress', 'worktree'])
    // The pilot runs the script itself: its rule is among those settings.mjs writes, never in a skill
    assert.ok(RULED.includes('usage.mjs') && !text.run.includes('`' + RULE('usage.mjs') + '`'), 'settings: the rule of usage.mjs')
  })

  test('receipt of a run (V19): the pilot learns from the output of its pour whether the receipt is placed, then leaves out its figures or writes its summary as without a receipt; each branch is what usage.mjs prints', () => {
    const point4 = text.run.slice(text.run.indexOf('4. On receiving the report, '), text.run.indexOf('Then add its `auto_decisions`'))
    const RECEIPT = [
      'The receipt of the run. The `/progress` mod of this session places a receipt of the run in the conversation as soon as it sees the run end in `progress.json`, which the workflow writes before it returns, and records in the measures file whether it placed it; the harness notes appear in it once your pour has written them. The pour prints that record on its second line, so you know without waiting.',
      '`receipt: placed in the conversation by /progress for run <run>`: the receipt shows the merged tasks, the extra attempts, what waits for the user by kind, the `harness` notes, the tokens of the run and what comes next; your summary of the run does not repeat these figures, and keeps what asks for a judgment: the auto-decisions to reread, the actions done by hand, your recommendations.',
      '`receipt: not placed …` (a surface that does not draw it, a Claude Code without `$.ui.place`), `receipt: none recorded …` (no mod in this session, or it has not seen the run end yet), no pour, or a pour that failed: write your summary with its figures, as without a receipt.',
    ]
    for (const s of RECEIPT) assert.ok(point4.includes(s), `run, point 4: ${s.slice(0, 60)}`)
    assert.ok(text.run.includes('The text of the question itself starts with the summary of the phase, 5 lines at most (without the figures of a placed receipt, point 4):'), 'run: the end-of-phase summary follows the receipt')
    // The prefixes the skill cites are the constants of usage.mjs, and the mod writes the record usage.mjs reads
    const constant = name => (SRC.usage.match(new RegExp(`export const ${name} = '([^']+)'`)) || [])[1]
    assert.ok(RECEIPT[1].startsWith('`' + constant('RECEIPT_PLACED') + ' for run'), 'placed: the prefix of usage.mjs')
    assert.ok(RECEIPT[2].startsWith('`' + constant('RECEIPT_NOT_PLACED') + ' …`') && RECEIPT[2].includes('`' + constant('RECEIPT_NONE') + ' …`'), 'not placed, none: the prefixes of usage.mjs')
    assert.ok(read(join(PLUGIN, 'hooks', 'register.tsx')).includes("{ kind: 'receipt', run: r.number, placed, reason }"), 'the mod writes the record of kind receipt')
    // Each branch, from the real usage.mjs in a temporary repository: the mod's record, then the pilot's pour as point 4 gives it
    const d = tempDir('receipt-')
    const git = (...a) => execFileSync('git', a, { cwd: d, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    git('init', '-q', '-b', 'main')
    mkdirSync(join(d, 'plans', 'demo', 'tasks'), { recursive: true })
    const add = E => spawnSync('node', [join(SCRIPTS, 'usage.mjs'), 'add', 'plans/demo'], { cwd: d, input: JSON.stringify(E), encoding: 'utf8' })
    const report = { run: 1, measures: [{ kind: 'workflow', measure: 'tasks-in-progress', value: 1, task: 'T01', unit: 'tasks' }], harness: { T01: [{ step: 'worker', note: 'git log refused by a hook' }] } }
    const pour = rep => add({ run: rep.run, records: rep.measures, ...(rep.harness ? { harness: rep.harness } : {}) })
    // Branch 1: placed
    assert.equal(add({ records: [{ kind: 'receipt', run: 1, placed: true }] }).status, 0)
    const placed = pour(report)
    assert.equal(placed.status, 0, placed.stderr)
    assert.equal(placed.stdout.split('\n')[1], `${constant('RECEIPT_PLACED')} for run 1`)
    // Branch 2: not placed (VS Code), or none recorded (no mod, or not seen yet), and a report without harness
    assert.equal(add({ records: [{ kind: 'receipt', run: 2, placed: false, reason: 'no attached surface draws placed rows yet' }] }).status, 0)
    assert.ok(pour({ ...report, run: 2 }).stdout.split('\n')[1].startsWith(constant('RECEIPT_NOT_PLACED') + ' '))
    const none = pour({ run: 3, measures: report.measures })
    assert.equal(none.status, 0, none.stderr)
    assert.ok(none.stdout.split('\n')[1].startsWith(constant('RECEIPT_NONE') + ' '))
    const runs = JSON.parse(read(join(d, 'plans', 'demo', 'usage.json'))).runs
    assert.deepEqual(runs.map(r => [r.run, r.harness.length, r.workflow.length]), [[1, 1, 1], [2, 1, 1], [3, 0, 1]])
  })

  test('launch card (V17): /orchestre:run reads the mode and the parallelism the card passes, before the announce from the configuration, and does not ask them again', () => {
    assert.equal(FM.run.fm['argument-hint'], '<plan-dir> [--resume] [--mode <auto|deviation|phase>] [--parallelism <n>]')
    const choices = text.run.slice(text.run.indexOf("## 2. The user's choices"), text.run.indexOf('## 3.'))
    const ARGS = 'Arguments first. The plan folder is the first argument; the options follow it. `--mode` (`auto`, `deviation` or `phase`) and `--parallelism` (an integer from 1 to 8), when the arguments give them, are the user\'s choice for this launch, made before it, as the launch card of `/progress` passes them: read them before the two cases below and do not ask them again.'
    assert.ok(choices.includes(ARGS), 'run: the arguments are read and not asked again')
    assert.ok(choices.includes('When both are given, ask nothing: announce in one line the mode and the number of simultaneous tasks, say that they come from the arguments, and go on. They hold for this `/orchestre:run` only and do not change `orchestre.config.json`.'), 'run: both given, announced, config unchanged')
    assert.ok(choices.includes('When only one of the two is given, it takes the place of its key of `orchestre.config.json` in the two cases below.'), 'run: one given')
    // Read before the announce of V06 (D3), which still holds without them
    assert.ok(choices.indexOf(ARGS) >= 0 && choices.indexOf(ARGS) < choices.indexOf('Two cases. When `orchestre.config.json` gives both'), 'run: the arguments come before the two cases')
    // The values the skill takes are those the card cycles through and the workflow takes (run-phase.js PAR: 1 to 8)
    const VM = read(join(PLUGIN, 'hooks', 'view-model.mjs')), REG = read(join(PLUGIN, 'hooks', 'register.tsx'))
    assert.ok(VM.includes("export const LAUNCH_MODES = ['auto', 'deviation', 'phase']") && VM.includes('export const MAX_PARALLELISM = 8') && WF.includes('Math.min(Number(A.parallelism) || 4, 8)'), 'the card, the skill and the workflow take the same values')
    // The card passes exactly the options the skill reads, after --resume
    assert.ok(VM.includes('`${dirOf(inst)} --resume --mode ${mode} --parallelism ${parallelism}`'), 'view-model: the arguments of the card')
    assert.ok(REG.includes("await $.command.run({ command: 'orchestre:run', args: l.args })"), 'register: the button runs /orchestre:run with the arguments of the card')
  })

  test('fixes after EV4 (V30): the pilot runs one command per call and finds a .env without naming it', () => {
    const preflight = text.run.slice(text.run.indexOf('## 1. Pre-flight'), text.run.indexOf("## 2. The user's choices"))
    assert.ok(preflight.includes('One command per call, in the pre-flight and in the loop: run each command of this skill as its own Bash call, as written, without `;`, `&&` or `|`, without a variable assignment and without an `echo` of the exit code, which the Bash tool reports.'), 'run: one command per call')
    assert.ok(preflight.includes('A command combined around an allowed script asks for a permission in the manual permission mode, and the settings refuse it whole when one of its parts is denied.'), 'run: why')
    assert.ok(point(text.run, 6, 'If the project has a `.env`').includes('Find it with `ls -A` at the root of the project, which names no `.env` path, and read its output: the `Read(.env)` deny rules of the settings refuse a command that names one.'), 'run: the .env is found without naming it')
    assert.ok(FM.run.fm['allowed-tools'].includes('Bash(ls -A)'), 'run: ls -A allowed')
    // The commands the skill gives are single ones: none combined, none echoing an exit code
    for (const c of codeSpans(text.run).filter(x => /^(node|git|claude|printenv|ls) /.test(x))) assert.ok(!/&&|\$\?|;\s*echo|\becho\b.*exit/.test(c), `run: a combined command: ${c}`)
  })

  test('fixes after EV4 (V30): the replanner states the rules it took from format.md and cites no plugin path; parallel_batch, the writer of the progress files and the language of the verifier and the merge', () => {
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    const replanner = read(join(PLUGIN, 'agents', 'replanner.md'))
    // The replanner runs in the project, where skills/prepare/format.md does not exist: no path of the plugin, the rules in its own text
    assert.ok(!/skills\/|format\.md/.test(replanner), 'replanner.md: no path of the plugin')
    for (const l of ['`low` for mechanical work on haiku', '`medium` for a well-specified task on sonnet', '`high` for a hard or long task, or one on opus', '`xhigh` only with its reason written in `model_reason`', 'never `max`']) {
      assert.ok(FORMAT.includes(`- ${l}`) && replanner.includes(`- ${l}`), `the grid line, the same in format.md and replanner.md: ${l}`)
    }
    const RULE = 'No criterion on the report: none bears on what the worker\'s report contains (what it names, lists or explains). What one would want to read there becomes a test, a verification command, or `challenge: true` when the point is to prove that a guard is tested. A request made to the report (an entry of changelog in the findings, for example) is written in "Launch prompt" or "Implementation notes", never in `definition_of_done`. Exception: a task whose deliverable is the report itself (the read-only global review, a measure, a probe) keeps criteria on what its report establishes'
    assert.ok(FORMAT.includes(RULE) && replanner.includes(RULE), 'the rule and its exception, the same in format.md and replanner.md')
    // parallel_batch: progress.mjs reads it for the Batch column, the order of execution never
    assert.ok(FORMAT.includes('`parallel_batch` is indicative: the Batch column of PROGRESS.md shows it, and the order of execution never reads it.') && !FORMAT.includes('nothing reads them'), 'format.md: parallel_batch')
    assert.ok(SRC.progress.includes("batch: val('parallel_batch')") && !WF.includes('parallel_batch'), 'progress.mjs reads it, the workflow does not')
    // The evaluator: who writes the progress files
    assert.ok(def('pEval').includes('PROGRESS.md, HANDOFF.md and DISCOVERY.md are only written at the end of the task, after your evaluation, by the close command that the clerk or the scribe runs (the scribe writes DISCOVERY.md just before it): their state proves nothing, either way.') && !def('pEval').includes('written by the scribe only'), 'pEval: the close command writes them')
    // The fix: the targeted search of the worker's rules, not DISCOVERY.md whole again
    assert.ok(def('pFix').includes('In ${PLAN}/DISCOVERY.md and ${PLAN}/HANDOFF.md, search as your rules say (the task id, the paths of its owned_files, what the gaps name) rather than reading them whole.') && !def('pFix').includes('DISCOVERY.md again'), 'pFix: the targeted search')
    // The verifier and the integrator write harness notes in the language of their instructions: their prompts end with it
    for (const p of ['pVerif', 'pMerge']) assert.match(def(p), /\$\{pLanguage\}`(\n\/\/[^\n]*)*$/, `${p}: the language line ends the prompt`)
  })

  console.log(`commands: ALL GREEN (${n} tests)`)
} finally {
  for (const d of tmp) rmSync(d, { recursive: true, force: true })
}
