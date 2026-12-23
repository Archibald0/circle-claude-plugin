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
import { writePayload, readPayload } from '../plugins/orchestre/scripts/payload.mjs'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const PLUGIN = join(ROOT, 'plugins', 'orchestre')
const SCRIPTS = join(PLUGIN, 'scripts')
const read = p => readFileSync(p, 'utf8')
const sorted = xs => [...new Set(xs)].sort()
const SKILLS = ['install', 'prepare', 'ready', 'run', 'status', 'done']
const text = Object.fromEntries(SKILLS.map(s => [s, read(join(PLUGIN, 'skills', s, 'SKILL.md'))]))
// /orchestre:run sends the pilot to two files of its folder (1.1.0): the recovery cases, and the migration of a plan of 0.11,
// which /orchestre:ready follows too. A pin of a moved sentence reads it in its file; RUN_ALL is the whole of what the pilot may read
const RECOVERY = read(join(PLUGIN, 'skills', 'run', 'recovery.md'))
const LEGACY_011 = read(join(PLUGIN, 'skills', 'run', 'legacy-0.11.md'))
const RUN_ALL = [text.run, RECOVERY, LEGACY_011].join('\n')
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
      for (const m of text[s].matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/(skills\/[\w./-]+\.md)/g)) assert.ok(existsSync(join(PLUGIN, m[1])), `${s}: unknown file ${m[1]}`)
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
      assert.ok(RUN_ALL.includes(`\`${f}\``), `field ${f} not read by /orchestre:run`)
      assert.match(WF, new RegExp(`\\b${f}\\b`), `field ${f} not in the workflow`)
    }
    // Any snake_case name the skill cites: an arg, a config key, a field above, or a name of the workflow, of plan-lint or of a schema key of progress.mjs (0.20.0)
    for (const l of RUN_ALL.split('\n').map(scrub)) {
      for (const m of l.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) assert.ok(new RegExp(`\\b${m[1]}\\b`).test(WF) || SRC['plan-lint'].includes(m[1]) || FORMAT.includes(`"${m[1]}"`) || SRC.progress.includes(`${m[1]}:`), `unknown name ${m[1]} in /orchestre:run`)
    }
    // progress_failures[] { task, step, error }
    assert.match(WF, /progressFailures\.push\(\{ task[^}]*\bstep\b[^}]*\berror\b/)
    assert.ok(text.run.includes('(`task`, `step`, `error`)'))
    // Post-merge check: the options of the workflow, by their ids
    const ids = WF.match(/title: `Post-merge check failed[^\n]*?options: \[\{ id: '([a-z]+)'[^\n]*?\{ id: '([a-z]+)'/)
    assert.ok(ids, 'options of the post-merge check not found in the workflow')
    assert.deepEqual([ids[1], ids[2]], ['repair', 'stop'])
    assert.match(RECOVERY, /options `repair` \(recommended\) and `stop`[^\n]*on `repair`, repair here, on the integration branch[^\n]*on `stop`, go to the end/)
    // Run not opened
    assert.ok(WF.includes('detail: `progress: run not opened'))
    assert.ok(RECOVERY.includes('A `detail` that starts with "progress: run not opened"'))
    // Rulings (0.20.0): recorded by rule, applied by apply at the run start; no option in the args, no skill cites `rulings`
    assert.ok(!/\bA\.rulings\b/.test(WF) && !WF.includes('args.rulings'), 'the workflow no longer reads args.rulings')
    for (const s of SKILLS) assert.ok(!text[s].includes('`rulings`'), `${s}: cites \`rulings\` in the args`)
    assert.ok(text.run.includes('the lines `issue <id>` and `option <option id>`, or `issue <id>` and `text <answer>` for a free answer, "Other" included'))
    assert.ok(text.run.includes('Never pass an option in `args`, and never write the decision or its actions yourself'))
    assert.ok(text.run.includes("node ${CLAUDE_PLUGIN_ROOT}/scripts/progress.mjs rule <plan> <<'ORCHESTRE_DATA'\n   issue <id>\n   option <option id>\n   ORCHESTRE_DATA"))
    // The plan reader that opens the run runs apply, then plan-lint; a refused ruling stops before any task, its fields read by the skill
    assert.ok(WF.includes('const APPLY_CMD = PROGRESS && `${PROGRESS_CMD} apply ${PLANARG}`') && WF.includes("opens ? pRunStart('return ok=false and empty tasks') + pApply() : ''"))
    assert.match(WF, /if \(ap\.rejected\.length\) return await stopBefore\('awaiting-ruling'/)
    for (const x of ['progress: rulings not applied', 'progress: output of apply not read']) assert.ok(WF.includes(x) && RECOVERY.includes(`A \`detail\` that starts with "${x}"`), x)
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
    for (const o of ['`--write`', '`--write --run-stopped`']) assert.ok(LEGACY_011.includes(o), `legacy-0.11.md: ${o}`)
    for (const s of ['run', 'ready']) assert.ok(text[s].includes('scripts/migrate.mjs <plan>`'), `${s}: migrate.mjs`)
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
    assert.ok(text.run.includes('record them in one `rule` as a list of items'))
    assert.ok(text.run.includes('a list of items is numbered from 0, in order (`items.0.issue <id>`, `items.0.option <option id>`, then `items.1.issue …`)'))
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
    const from = RECOVERY.indexOf('"agents not answering:"'), breaker = RECOVERY.slice(from)
    assert.ok(from > 0 && breaker.length > 0, 'run: the breaker is not handled')
    for (const w of ['`/login`', 'usage limit', '`interrupted`', '`merged_unclosed`', '`stop_issue`', '`open_issues`', 'recorded before the trip', 'No issue to settle', 'already merged']) assert.ok(breaker.toLowerCase().includes(w.toLowerCase()), `run: breaker line without ${w}`)
    assert.ok(breaker.includes('question tool'), 'run: issues of the breaker settled with the question tool')
    assert.match(WF, /merged_unclosed: mergedUnclosed/)
    // merged_unclosed: the fields the skill cites are the ones the workflow returns, and its issues are settled before the new run
    const entry = WF.match(/mergedUnclosed\.push\(\{([^\n]*)\}\) \}/)
    assert.ok(entry, 'workflow: entry of merged_unclosed')
    const wfFields = ['id', 'branch', 'deviations', 'reviews', 'unverifiable', 'issues']
    for (const f of wfFields) assert.match(entry[1], new RegExp(`(^|[ ,{])${f}[:,]`), `workflow: merged_unclosed returns ${f}`)
    const mu = RECOVERY.slice(RECOVERY.indexOf('A non-empty `merged_unclosed`'))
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
    const runN = text.run.replace(/\s+/g, ' '), recoveryN = RECOVERY.replace(/\s+/g, ' ')
    for (const w of ['When `merged_unclosed` is not empty, whatever the `status` of the return (`finished`, `rerun`, `partial`, `awaiting-ruling`, `error`), handle it first', 'before any rerun of the phase is offered. Then, by `status`:', 'If it is not stopped, another session runs the plan: stop the pre-flight here, say so, and run neither `apply` nor the checks that follow. Otherwise, `node', 'If `clean` refuses and the user says that run is not stopped, another session runs the plan: stop the pre-flight here and say so']) assert.ok(runN.includes(w), `run: T40 without "${w}"`)
    for (const w of ['on any return and not only on the breaker\'s', 'The exception is a `blocked` or `needs-human` task with `merge: "unknown"`, which the workflow did close', 'was closed by the workflow: its deviations, reviews and issues are already written under `## <id>`', 'do not write them into HANDOFF.md again', 'An `interrupted` or `failed` task (no close) is handled as the paragraph above says']) assert.ok(recoveryN.includes(w), `recovery.md: T40 without "${w}"`)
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
    assert.ok(text.run.includes('prints JSON with the keys `plan`, `base`, `integration`, `safe` and `open`') && SRC.progress.includes('return { plan: ctx.name, base, integration: ctx.integration, safe, open }'))
    for (const reason of ['duplicate', 'superseded', 'no-diff', 'worktree-gone']) { assert.ok(text.run.includes(`\`${reason}\``), `run: reason ${reason}`); assert.ok(SRC.progress.includes(`'${reason}'`), `progress.mjs: reason ${reason}`) }
    assert.ok(text.run.includes('the items of `safe` in its order, numbered from 0, three lines each (`items.0.kind`, `items.0.task`, `items.0.text`, each with its value as `safe` gives it, `task null` included)') && text.run.includes('`open` lists the rest, by `task`, each group with its `items` (`kind`, `task`, `text`)'))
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

  test('0.19.0: the check_skipped rule is the one pMerge gives, stated there only (1.1.0, M12 of the prompts audit)', () => {
    const INTEG = read(join(PLUGIN, 'agents', 'integrator.md'))
    const pm = WF.slice(WF.indexOf('const pMerge = '), WF.indexOf('\n// Choice of the model'))
    assert.ok(pm.length > 0, 'workflow: pMerge')
    // The comparison: given only for a task of the main checkout
    const cmp = pm.match(/\$\{isolated \? '' : `\nThen compare the tree of \$\{INTEG\} with the verified branch: \\`(git diff --name-only \$\{r\.branch\} HEAD)\\`/)
    assert.ok(cmp, 'pMerge: the comparison only for a task of the main checkout')
    // No output: the values returned
    const values = s => [...s.matchAll(/([a-z_]+)=(true|false)/g)].map(m => m[0]).sort()
    const wf0 = pm.match(/No output: [^`]*?return ([^.]*)\./)
    assert.ok(wf0, 'no output of the comparison')
    assert.deepEqual(values(wf0[1]), ['check_ok=true', 'check_skipped=true', 'ok=true'])
    // Any output or a failure: no check_skipped; and the workflow takes a skipped check in a worktree as a check not done
    assert.ok(pm.includes('If it prints a file or fails: go on below, without check_skipped.'), 'any output')
    assert.ok(WF.includes('const skipped = i.check_skipped === true, notRun = skipped && isolated'), 'workflow: check_skipped read for the main checkout only')
    // The procedure of the merge is the prompt's; the agent keeps what holds at every merge
    for (const x of ['check_skipped', 'Merge `--no-ff`', 'git diff --name-only']) assert.ok(!INTEG.includes(x), `integrator.md repeats the procedure of pMerge: ${x}`)
    for (const x of ['- A failed setup or check never undoes the merge; neither commit nor undo what a setup changed.', 'Never resolve a conflict yourself.', 'never with `--force` nor by deleting its folder']) assert.ok(INTEG.includes(x), `integrator.md: ${x}`)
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
    const files = { ...Object.fromEntries(SKILLS.map(s => [`${s}/SKILL.md`, text[s]])), 'run/recovery.md': RECOVERY, 'run/legacy-0.11.md': LEGACY_011, 'prepare/format.md': FORMAT,'install/settings.local.template.json': read(join(PLUGIN, 'skills', 'install', 'settings.local.template.json')), 'tests/toy-repo.sh': read(join(ROOT, 'tests', 'toy-repo.sh')) }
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
    assert.deepEqual(sorted(Object.keys(config)), sorted([...Object.values(LEGACY.configKeys), 'fable', 'language', 'real_data', 'ruling_wait_minutes']))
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
    // The pilot's action, with the data of /orchestre:run: key/value lines in a heredoc whose delimiter is quoted (0.18.0, 1.1.0)
    const pilot = text.run.match(/(progress\.mjs pilot <plan> <<'ORCHESTRE_DATA'\n(?:\s*[^\n]+\n)*?)\s*ORCHESTRE_DATA\n/)
    assert.ok(pilot, 'pilot command not found')
    const body = pilot[1].split('\n').slice(1).map(l => l.trim()).filter(Boolean)
    assert.deepEqual(body, ['task <id>', 'status merged', 'reason <reason>'])
    const pilotSh = lines => spawnSync('sh', ['-c', `node "${join(SCRIPTS, 'progress.mjs')}" pilot plans/demo <<'ORCHESTRE_DATA'\n${lines.join('\n')}\nORCHESTRE_DATA`], { cwd: d, encoding: 'utf8' })
    const p = pilotSh(body.map(l => l.replace('<id>', 'T01').replace('<reason>', 'merged by hand in the test')))
    assert.equal(p.status, 0, p.stderr)
    assert.match(read(join(d, 'plans', 'demo', 'PROGRESS.md')), /\| T01 \| Hello script \|.*\| merged \|/)
    // An apostrophe, a backtick, a dollar and double quotes in the reason, as they are, through the shell, in the heredoc of the skill
    assert.ok(!text.run.includes("--json '{") && !text.done.includes("--json '<object>'"), 'no JSON in single quotes left in /run or /done')
    const sh = pilotSh(body.map(l => l.replace('<id>', 'T01').replace('merged', 'cancelled').replace('<reason>', "the user's \"choice\", `x` for $HOME")))
    assert.equal(sh.status, 0, sh.stderr)
    assert.ok(JSON.parse(read(join(d, 'plans', 'demo', 'progress.json'))).log.some(e => e.kind === 'pilot' && e.text.includes("the user's \"choice\", `x` for $HOME")))
  })

  test('a plan of 0.11: the skills detect what plan-lint refuses; migrate.mjs, as they run it, converts it and keeps tache/*', () => {
    // Detection: the files plan-lint refuses next to tasks/, and taches/
    const nextTo = SRC['plan-lint'].match(/for \(const f of \[([^\]]+)\]\) if \(existsSync\(join\(dir, f\)\)\)/)[1].split(/,\s*/).map(x => x.replace(/'/g, ''))
    // One detection sentence, in the file /orchestre:run and /orchestre:ready both follow (1.1.0)
    const sentence = LEGACY_011.split('\n').find(l => l.includes('is still in the French format of orchestre 0.11 or earlier'))
    assert.ok(sentence, 'legacy-0.11.md: detection sentence')
    for (const f of ['`<plan>/taches/`', ...nextTo.map(f => `\`${f}\``), '`<plan>/tasks/`']) assert.ok(sentence.includes(f), `legacy-0.11.md: ${f} not detected`)
    for (const s of ['run', 'ready']) assert.ok(!text[s].includes('is still in the French format of orchestre 0.11 or earlier'), `${s}: the migration is still in the skill`)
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
    assert.ok(LEGACY_011.includes(`\`${message}\``), 'legacy-0.11.md: commit message of migrate.mjs')
    assert.equal(git('log', '-1', '--format=%s'), message.replace('<name>', 'demo') + '\n')
    const lint = JSON.parse(node([join(SCRIPTS, 'plan-lint.mjs'), 'plans/demo', '--json', '--integration', 'plan/demo'], d).out)
    assert.equal(lint.ok, true, JSON.stringify(lint.errors)); assert.equal(lint.language, 'fr')
    // The text of the task names task/T01; the Branch cell keeps the branch git really has, tache/T01
    assert.match(read(join(d, 'plans', 'demo', 'tasks', 'T01-bonjour.md')), /sur la branche task\/T01\./)
    assert.match(read(join(d, 'plans', 'demo', 'PROGRESS.md')), /\| tache\/T01 \|/)
    // The branch of git keeps its name: the command of the skills finds it
    const cmd = LEGACY_011.match(/`git branch --list "tache\/\*" --no-merged <integration branch>`/)
    assert.ok(cmd, 'legacy-0.11.md: the branches of 0.11 not merged')
    assert.equal(git('branch', '--list', 'tache/*', '--no-merged', 'plan/demo').trim(), '')
    git('switch', '-qc', 'tache/T02'); writeFileSync(join(d, 'x.txt'), 'x'); git('add', '.'); git('commit', '-qm', 'feat: x'); git('switch', '-q', 'plan/demo')
    assert.equal(git('branch', '--list', 'tache/*', '--no-merged', 'plan/demo').trim(), 'tache/T02')
    // Fix here on its branch: this run's task/<id>*, then, for a plan migrated from 0.11, tache/<id>*, the most recent
    assert.ok(RECOVERY.includes('If `branch` is null or missing from git, take the most recent of `git branch --list "task/<id>*" --sort=-committerdate`; if there is none, for a plan migrated from orchestre 0.11, the most recent of `git branch --list "tache/<id>*" --sort=-committerdate`'))
    assert.ok(RECOVERY.includes('first brought up to date with the integration branch (`git merge <integration branch>`, never a rebase)'))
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
      // Any other answer sends the pilot to the one file of the migration (M17 of the prompts audit, 1.1.0)
      const legacy = s === 'run' ? '`${CLAUDE_SKILL_DIR}/legacy-0.11.md`' : '`${CLAUDE_PLUGIN_ROOT}/skills/run/legacy-0.11.md`'
      assert.ok(t.includes(`if it answers "${nothing[0]}", go on. Otherwise read ${legacy} and follow it`), `${s}: the migration file, named where the pre-flight needs it`)
      assert.ok(at('scripts/settings.mjs check`') < migration, `${s}: the settings are checked before the migration`)
    }
    assert.ok(LEGACY_011.includes('If the user declines the migration: stop'), 'legacy-0.11.md: refusal of the migration')
    assert.ok(LEGACY_011.includes(`does not answer "${nothing[0]}"`), 'legacy-0.11.md: when it is read')
    const prep = x => { const i = text.prepare.indexOf(x); assert.ok(i >= 0, `prepare: ${x}`); return i }
    assert.ok(prep('- A git repository on its base branch') < prep('scripts/settings.mjs check`') && prep('scripts/settings.mjs check`') < prep('- Name of the plan:'), 'prepare: the install after the git check, before the name of the plan')
    assert.ok(prep('A folder `plans/<name>/` already written for orchestre is not a plan to convert') < prep('scripts/settings.mjs check`'))
    // /run: the stopped run confirmed at the migration also holds for worktrees.mjs; /ready: the confirmation at the start holds
    assert.ok(LEGACY_011.includes('run it again with `--write --run-stopped`, and that answer also holds for `worktrees.mjs clean` at point 6'))
    assert.ok(text.run.includes('If the user said at the migration or at the rulings (point 4) that the run is stopped, run it with `--run-stopped` straight away.'))
    assert.ok(LEGACY_011.includes('the user confirmed at the start that no run is active, so run it again with `--write --run-stopped`'))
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
      run: ['`progress: PROGRESS.md regenerated by progress.mjs`', '`chore: exclude plans/ and .claude/ from the formatter and linter`', '`progress(<id>): <status> by hand`', '`decision · major · <ID>: … (settled by the user)`', 'line "Checked by /orchestre:ready"'],
      recovery: ['the message "task <id>: <title>"'],
    }
    const IN = { ...text, recovery: RECOVERY }
    for (const [s, names] of Object.entries(NAMES)) for (const x of names) assert.ok(IN[s].includes(x), `${s}: ${x}`)
    assert.ok(SRC.migrate.includes('Checked by /orchestre:ready on ${v[1]}: ${v[2]}'))
    assert.ok(WF.includes('-m "task ${t.id}: '), 'merge message of the workflow')
    assert.ok(SRC.progress.includes('`progress: rulings ${ids.join') && RECOVERY.includes('its commit `progress: rulings …`'), 'commit of apply, named by the skill')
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
    // 1.1.0 (M9 of the prompts audit): the replanner's prompt cites its rules and no longer repeats them
    assert.ok(!WF.includes('Before adding a task, prefer amending a task not yet started') && WF.includes('return an issue in "issues" by your rules: added tasks in phase ${PHASE} or later, amendments only to tasks not yet started other than ${t.id}.'), 'workflow instructions of the replanner')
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
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // Claude Code's isolation guard refuses the command to an agent isolated in a worktree: its rules no longer describe one
    assert.ok(agent('isolated-worker').includes('you run no progress command (`progress.mjs`)'), 'isolated-worker.md: no progress command')
    assert.ok(!/ORCHESTRE_DATA|ORCHESTRE_JSON|progress_ok|heredoc/.test(agent('isolated-worker')), 'isolated-worker.md still describes a progress command to run')
    // The agents whose work is a progress command keep its rule, in the brace-free form of 1.1.0. Those that only get a step
    // command at the top of their instructions get its rule there, from pStep, and their files no longer repeat it (1.1.0, M13)
    for (const a of ['scribe', 'plan-reader', 'clerk']) assert.ok(agent(a).includes('its data lines and the `ORCHESTRE_DATA` line that closes them included') && !agent(a).includes('ORCHESTRE_JSON'), `${a}.md: rule of the progress command`)
    for (const a of ['worker', 'verifier', 'evaluator', 'integrator']) assert.ok(!/ORCHESTRE_DATA|ORCHESTRE_JSON|- Progress command:/.test(agent(a)), `${a}.md: the rule of the step command is pStep's`)
    assert.ok(!agent('scribe').includes('Step command') && !agent('scribe').includes('progress.mjs step'), 'scribe.md: the rule of its step command is pStep\'s')
    const ps = WF.slice(WF.indexOf('const pStep = '), WF.indexOf('\n', WF.indexOf('const pStep = ') + 300))
    for (const x of ['${runBlock}', 'It only writes progress.json, outside git, which none of your other rules forbids; never change, fix or rerun it.', 'refused or failed, it goes in no other field of your report']) assert.ok(ps.includes(x), `pStep: ${x}`)
    for (const x of ['progress.mjs step', 'progress.mjs run-end']) assert.ok(agent('clerk').includes(x), `clerk.md: ${x}`)
    // The start of a task in a worktree (L1 of the prompts audit, 1.1.0): pStart gives the clerk its only command
    assert.ok(def('pStart').includes('Your only command is the one below;') && def('pStart').includes('Run nothing else and change no file.') && !agent('clerk').includes('Start of a task: '), 'pStart: the only command')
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
    assert.ok(WF.includes('writePayload({ ...E, _digest: payloadDigest(E) })'), 'run-phase.js: _digest in every progress command')
    assert.ok(WF.includes("x.digest === payloadDigest(x, 'digest')"), 'run-phase.js: the output of close read through its digest')
  })

  test('brace-free form (1.1.0, D2 of plan v1-1): the same writePayload in scripts/payload.mjs and in the workflow; progress.mjs and usage.mjs read it; every progress command goes through it', () => {
    const PAYLOAD = read(join(SCRIPTS, 'payload.mjs'))
    const fn = t => (t.match(/\n(?:export )?function writePayload\(x\) \{\n[\s\S]*?\n\}/) || [''])[0].replace(/^\nexport /, '\n')
    assert.ok(fn(WF).length > 300, 'writePayload missing from run-phase.js')
    assert.equal(fn(PAYLOAD), fn(WF), 'writePayload differs between scripts/payload.mjs and workflows/run-phase.js')
    const wf = new Function(fn(WF) + '\nreturn writePayload')()
    const p = { task: 'T01', gaps: ['{"run": 3}', 'back\\u0027', ''], n: [1, null, true, {}, []] }
    assert.equal(wf(p), writePayload(p)); assert.deepEqual(readPayload(wf(p)), p)
    // A text that starts with a double quote is written between double quotes, and comes back whole; as it is, it would lose its outer quotes or be refused
    const q = { text: '"a" and "b"', items: ['"quoted"', '"', '"open'] }
    assert.equal(writePayload({ text: q.text }), 'text "\\"a\\" and \\"b\\""'); assert.deepEqual(readPayload(writePayload(q)), q)
    assert.deepEqual(readPayload('text "quoted"'), { text: 'quoted' }); assert.throws(() => readPayload('text "open'), /closing double quote/)
    for (const [name, x] of [['done', text.done], ['run', text.run], ['reference.md, the data of a command', (read(join(ROOT, 'docs', 'reference.md')).match(/^- The data of a command \(1\.1\.0\)\..*$/m) || [''])[0]]]) assert.ok(x.includes('A text that starts with a double quote goes between double quotes, with `\\"` for each double quote it holds.'), `${name}: a text that starts with a double quote`)
    for (const s of ['progress', 'usage']) assert.ok(SRC[s].includes("import { readData } from './payload.mjs'") && SRC[s].includes('return readData(raw, source)'), `${s}.mjs reads the brace-free form`)
    // One heredoc delimiter, quoted; no other way to build a progress command
    assert.ok(WF.includes("const HEREDOC = 'ORCHESTRE_DATA'") && !WF.includes('ORCHESTRE_JSON') && !WF.includes('heredocJson'))
    assert.equal((WF.match(/<<'\$\{HEREDOC\}'/g) || []).length, 1, 'progressCmd alone builds the heredoc')
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // Every progressCmd call is in a block, the two of closeCommands aside (1.1.0), whose commands pClose puts in blocks
    assert.equal((WF.match(/progressCmd\(/g) || []).length, (WF.match(/\$\{block\(progressCmd\('/g) || []).length + 2, 'every progressCmd call is in a block')
    assert.equal((def('closeCommands').match(/progressCmd\('close', /g) || []).length, 2, 'closeCommands: the close whole, or its parts')
    assert.ok(def('pClose').includes('${block(cmds[0])}') && def('pClose').includes('${cmds.map(block).join(\'\')}') && def('pClose').includes('const cmds = closeCommands(E)'), 'pClose: each command of closeCommands in a block')
    assert.equal((WF.match(/\$\{block\(progressCmd\('/g) || []).length, 6, 'pStep, pStart, pChallengeStep, pRunStart, pWait and pClerk')
    assert.ok(WF.includes('pour: writePayload({ run: runNumber, records: measures, ...harnessOf() }).split(\'\\n\')'), 'the pour of the return, by the same writer')
  })

  test('short data (1.1.0, D3 and D11 of plan v1-1): the step of a fix carries no gap text; a long close goes in parts under one size limit, the same in the workflow and in progress.mjs; the scribe and the clerk run the parts in order and run again only a refused part', () => {
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    // One limit, at most 3,000 characters (D11), the same on both sides
    const wf = Number((WF.match(/\nconst CLOSE_PART_MAX = (\d+)\n/) || [])[1]), sc = Number((SRC.progress.match(/\nexport const CLOSE_PART_MAX = (\d+)\n/) || [])[1])
    assert.ok(wf > 0 && wf <= 3000, `workflow: ${wf}`); assert.equal(sc, wf, 'progress.mjs and the workflow: one limit')
    // The step of a fix: no gap text, and the schema of the fix requires progress_ok
    assert.ok(def('pFix').includes("pStep(t.id, 'fix', fixStep(rejection, choice, mutation))") && !/gaps: \(rejection\.gaps/.test(def('pFix')), 'pFix: the short step')
    assert.ok(def('fixStep').includes('count: arr(rejection.gaps).length, natures: arr(rejection.gaps).map(natureOf).filter(Boolean)') && !/\bgaps: /.test(def('fixStep')), 'fixStep: the number and the natures, no gaps')
    assert.ok(WF.includes("const FIX_S = S(REPORT_S.properties, [...REPORT_S.required, 'progress_ok'])") && WF.includes('schema: PROGRESS ? FIX_S : REPORT_S'), 'the fix reports progress_ok')
    // The rule of the parts, word for word in the workflow, scribe.md and clerk.md
    const RULE = (WF.match(/\nconst CLOSE_PARTS_RULE = '([^'\n]+)'\n/) || [])[1]
    assert.equal(RULE, 'Run the parts in order, each as is and once; a part refused for "payload altered in transit" wrote nothing: run that part again, once, as is, and only that one, before the next')
    assert.ok(def('pClose').includes('${CLOSE_PARTS_RULE}.'), 'pClose gives the rule')
    for (const a of ['scribe', 'clerk']) assert.ok(agent(a).includes(`- Close in parts (1.1.0): a long close comes as several close commands, one part each. ${RULE}. Refused again, or refused for another reason: stop there, without running the parts after it`), `${a}.md: the rule of the parts`)
    assert.ok(agent('clerk').includes('without changing, fixing or rerunning it (a part of a close in parts aside, below)'), 'clerk.md: the exception to its rule of one run')
    // A close in parts is not called again by the workflow: the agent already ran the altered part again
    assert.ok(WF.includes('if (altered(s) && closeCommands(E).length === 1) {'), 'closeWithProgress: no second call for parts')
  })

  test('no curly brace in a command (1.1.0, D2 and R1 of plan v1-1): no block of code and no line of an agent or a skill that runs a script of the plugin holds a {, the install\'s settings.mjs --add aside', () => {
    const files = [...readdirSync(join(PLUGIN, 'agents')).filter(f => f.endsWith('.md')).map(f => join(PLUGIN, 'agents', f)),
      ...readdirSync(join(PLUGIN, 'skills'), { recursive: true }).filter(f => String(f).endsWith('.md')).map(f => join(PLUGIN, 'skills', String(f)))]
    assert.ok(files.length >= 17, 'the agents and the skills, format.md included')
    const substitute = t => t.replaceAll('${CLAUDE_PLUGIN_ROOT}', '/plugin').replaceAll('${CLAUDE_SKILL_DIR}', '/plugin/skills/x')
    // The one exception: the JSON argument of settings.mjs --add, which the install writes and which is not a progress command
    const exception = l => /settings\.mjs/.test(l) && /--add '\{/.test(l)
    const offending = file => {
      const t = substitute(read(file)), found = []
      for (const m of t.matchAll(/^[ \t]*(~~~|```)[^\n]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$/gm)) if (/\.mjs\b/.test(m[2]) && m[2].includes('{')) found.push(`block: ${m[2].slice(0, 80)}`)
      for (const l of t.split('\n')) if (/\b[a-z-]+\.mjs\b/.test(l) && l.includes('{') && !exception(l)) found.push(`line: ${l.slice(0, 120)}`)
      return found
    }
    for (const f of files) assert.deepEqual(offending(f), [], f)
    assert.ok(files.some(f => read(f).split('\n').some(exception)), 'the exception is still there to name')
    // Adding a JSON example back fails: in a block, or on a line that runs progress.mjs or usage.mjs
    const tmp = join(tempDir('braces-'), 'x.md')
    for (const bad of ["~~~sh\nnode ${CLAUDE_PLUGIN_ROOT}/scripts/progress.mjs rule <plan> <<'ORCHESTRE_DATA'\n{\"issue\":\"<id>\"}\nORCHESTRE_DATA\n~~~\n", 'Then run `node ${CLAUDE_PLUGIN_ROOT}/scripts/usage.mjs add <plan>` with `{"run":<run>}`.\n']) {
      writeFileSync(tmp, bad)
      assert.notDeepEqual(offending(tmp), [], bad)
    }
    // The pilot's examples parse in the new form: every block of /run and /done that runs progress.mjs
    for (const s of ['run', 'done']) for (const m of substitute(text[s]).matchAll(/progress\.mjs [a-z-]+ <plan(?:-dir)?> <<'ORCHESTRE_DATA'\n([\s\S]*?)\n[ \t]*ORCHESTRE_DATA/g)) {
      const body = m[1].split('\n').map(l => l.trim()).join('\n')
      assert.ok(Object.keys(readPayload(body)).length >= 2, `${s}: ${body}`)
    }
    // docs/reference.md: the form, the scripts that still read JSON, the exception of the install, and why (R1 of plan v1-1)
    const REF = read(join(ROOT, 'docs', 'reference.md'))
    for (const x of [
      'The workflow and the skills give every `progress.mjs` and `usage.mjs` command its data without a curly brace, one line per value, `<path> <value>`',
      'in a heredoc whose delimiter is quoted (`<<\'ORCHESTRE_DATA\'`)',
      '`scripts/payload.mjs` writes and reads this form, and `workflows/run-phase.js` carries the same writer, which `tests/commands.test.mjs` checks.',
      'Claude Code\'s permission check cannot check a command that holds a quote inside a curly brace still open, and asks before running it even when the script is allowed',
      'so no command of a run holds a `{`.',
      'The scripts still read a JSON object on standard input and in `--json`: the pane passes one through `$.process.run`, which is not a command of the Bash tool, and the install keeps the JSON argument of `settings.mjs --add`, the one command of a skill that holds a curly brace.',
      'Every write of `progress.mjs` that carries a `_digest` is checked against the payload, whatever its form,',
      'with the lines of the return\'s `pour` on standard input, in a quoted heredoc, copied as they are. Since 1.1.0 the workflow writes there the batch to pour',
      'Since 1.1.0 that data holds no curly brace, nor any `\\u`',
      'payload.mjs (the brace-free data of the progress and usage commands, imported, never run)',
    ]) assert.ok(REF.includes(x), `reference.md: ${x}`)
    assert.ok(!/\{"run": <run>, "records"|`\{"records": \[ … \]\}`/.test(REF), 'reference.md: the pour is no longer a JSON object')
  })

  test('close of a task (0.20.0): the clerk or the scribe switches to the integration branch, then runs close; the scribe no longer writes HANDOFF.md, a task nor an amendment', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const scribe = agent('scribe'), clerk = agent('clerk')
    const inWF = x => WF.includes(x.replace(/`/g, '\\`'))
    // H2 of the prompts audit (1.1.0): what the scribe writes, without the story of the versions
    assert.ok(scribe.includes('- Close of a task (`progress.mjs close`): of the plan\'s files, you write DISCOVERY.md alone. First `git switch` to the integration branch given'), 'scribe.md')
    assert.ok(inWF('Never write HANDOFF.md, PROGRESS.md, a task or an amendment yourself, and make no commit: the close command does.'), 'run-phase.js: the instruction of close')
    assert.ok(inWF('`git switch ${INTEG}`. If it fails, run nothing else'), 'run-phase.js: the switch, step 1 of the close')
    // The clerk (L1 of the prompts audit, 1.1.0): its rule of the progress command names close; pClose gives the steps, test -e and the copy
    assert.ok(clerk.includes('`node …/progress.mjs close …`') && !clerk.includes('Close of a task: '), 'clerk.md: close, without the steps of pClose')
    const pc = WF.slice(WF.indexOf('const pClose = '), WF.indexOf('\n}\n', WF.indexOf('const pClose = ')))
    for (const x of ['the switch first and the close command last:', '(\\`ls -d <path>\\`)', '`digest` included, character for character', 'Return in "missing" each path that does neither']) assert.ok(pc.includes(x), `pClose: ${x}`)
    // The commands of the close are allowed to the agents by the template of /orchestre:install
    const allow = JSON.parse(read(join(PLUGIN, 'skills', 'install', 'settings.local.template.json'))).permissions.allow
    for (const r of ['Bash(git switch *)', 'Bash(test -e *)']) assert.ok(allow.includes(r), `template: ${r}`)
  })

  test('scope check and proofs (0.19.0): verifier.md and evaluator.md state the rules once; the prompts of the workflow give the data of the call (1.1.0, M5 and M6 of the prompts audit)', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const verifier = agent('verifier'), evaluator = agent('evaluator')
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // The workflow's texts are in template literals: a backtick there is written \`
    const inWF = x => WF.includes(x.replace(/`/g, '\\`'))
    // Verifier: the scope check first, from the main checkout, its JSON copied in "scope"; never a failure nor a forbidden command
    assert.ok(WF.includes('--scope ${t.id} --branch ${r.branch} --integration ${INTEG}'), 'run-phase.js: the scope command')
    assert.match(WF, /const VERIF_S = S\(\{[^\n]*scope: SCOPE_S/, 'VERIF_S: scope')
    for (const x of ['First, the scope check your instructions give (`plan-lint.mjs … --scope …`), from the folder you start in (the main checkout), without a `cd`', '`digest` included, character for character', 'the workflow checks the copy against the digest', 'cite it neither among the failures nor in `forbidden`']) assert.ok(verifier.includes(x), `verifier.md: ${x}`)
    const pv = def('pVerif')
    assert.ok(inWF('First, from the folder you start in (the main checkout), without a `cd`') && pv.includes('Return its line of JSON in "scope" as your rules say.'), 'pVerif: the scope command, then the rule of the agent')
    for (const x of ['character for character', 'cite it neither among the failures', 'run it again once only', 'echo "code=', '"results"', '"flaky"']) assert.ok(!pv.includes(x), `pVerif repeats a rule of verifier.md: ${x}`)
    // The rules of the verifier moved from pVerif, word for word where they were the clearer copy
    for (const x of ['- If a test command fails, run it again once only. If it passes, the verification passes, but cite in `flaky` each test that failed then passed.\n', '- To read an exit code, never pipe the command, since a pipe gives the code of its last part: add `; echo "code=$?"` to each verification command.', 'in `results`, for each command, even a successful one, the command, its exit code (that of the second run if there was one) and the excerpt that proves it (summary line, 10 lines at most)', 'In `failures`, for each failure that counts, the command and a useful excerpt of its output, 30 lines at most.']) assert.ok(verifier.includes(x), `verifier.md: ${x}`)
    assert.ok(!verifier.includes('Never run it again more than once.'), 'verifier.md: M19')
    // Evaluator: the proofs, with the four kinds of the schema, in its rules only
    const by = JSON.parse(WF.match(/const PROOF_BY = (\[[^\]\n]*\])/)[1].replace(/'/g, '"'))
    assert.deepEqual(by, ['diff', 'test', 'command', 'report'])
    for (const b of by) assert.ok(evaluator.includes(`\`${b}\``), `evaluator.md: ${b}`)
    for (const k of ['criterion', 'by', 'ref']) assert.ok(evaluator.includes(`\`${k}\``), `evaluator.md: ${k}`)
    assert.ok(evaluator.includes('On a pass, return `proofs`: one entry per criterion of `definition_of_done`'))
    for (const x of ['(only a result of code 0 proves)', '(only for a criterion that asks for report content)']) assert.ok(evaluator.includes(x), `evaluator.md: ${x}`)
    const pe = def('pEval')
    assert.ok(!WF.includes('const pProofs') && pe.includes(' Return the verdict, the gaps and the proofs by your rules. Change nothing.'), 'pEval: the proofs by the rules of the agent')
    for (const x of ['On a pass, return "proofs"', 'For each criterion, look for a proof', 'tell the truth', 'This is rare', 'are only written at the end of the task', 'Verdict fail']) assert.ok(!pe.includes(x), `pEval repeats a rule of evaluator.md: ${x}`)
    // Evaluator: the facts of the scope, the rule on a removed or skipped test, the path heuristic; it no longer reads the scope itself
    for (const x of ['do not read the scope yourself', 'a test deleted or skipped is a gap, unless the definition of done asks for it',
      'lists the paths containing `test` or `spec` (case-insensitive), which can include files that are not tests (such as `docs/latest.md`): such a file is not a gap by itself.']) assert.ok(evaluator.includes(x), `evaluator.md: ${x}`)
    assert.ok(def('pScopeFacts').includes('do not read the scope yourself') && !def('pScopeFacts').includes('is a gap'), 'pScopeFacts: the facts, not the rule')
    assert.ok(!evaluator.includes('Also check that the diff touches no file outside'), 'evaluator.md: the scope is the workflow\'s')
    assert.ok(evaluator.includes('When your instructions say the scope check could not be read, check these points yourself') && WF.includes('could not be read: check yourself, in the diff'), 'fallback without the facts')
    // M7 and M8: the skeptic once, and no prescribed order for the earlier gaps
    assert.ok(!evaluator.includes('A plausible but undemonstrated criterion is a gap.') && !evaluator.includes('Check them first'), 'evaluator.md: M7 and M8')
  })

  test('fixes before 0.20.0: the plan reader runs apply, the scribe no ruling; the skill run reads the stops of close and apply as the workflow writes them; docs/reference.md describes close, the return and the two paths', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const reader = agent('plan-reader'), scribe = agent('scribe')
    // A definition of the workflow, up to the next top-level const
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // The plan reader that opens the run: run-start, then apply (the script commits, not the agent), then plan-lint. The order and
    // what to return of each are the prompt's (L1 of the prompts audit, 1.1.0); its file keeps how to run them and that apply commits
    const readerBody = frontmatter(reader).body
    const at = ['`progress.mjs run-start` comes first', 'Then `progress.mjs apply`'].map(x => readerBody.indexOf(x))
    assert.ok(at.every(i => i > 0) && at[0] < at[1], `plan-reader.md: run-start, then apply: ${at}`)
    assert.ok(/^description: [^\n]*progress\.mjs run-start, then progress\.mjs apply/m.test(reader), 'plan-reader.md: its description names run-start and apply')
    const pr = def('pReader')
    assert.ok(pr.includes("${opens ? pRunStart('return ok=false and empty tasks') + pApply() : ''}") && pr.includes("${opens ? 'Then run' : 'Run'} \\`${LINTCMD}"), 'pReader: run-start, then apply, then plan-lint')
    assert.ok(def('pApply').includes('return it in "apply" exactly as printed') && def('pApply').includes('apply_ok=true') && def('pApply').includes('Otherwise, stop there without running plan-lint: apply_ok=false, the first line of its error in apply_error'), 'pApply: apply, apply_ok, apply_error')
    assert.ok(!readerBody.includes('1. `progress.mjs run-start`') && !reader.includes('apply_ok'), 'plan-reader.md: the steps of pRunStart and pApply, once')
    assert.ok(reader.includes('The script writes and commits, not you: running it is allowed') && reader.includes('You change nothing yourself: you edit no file and make no commit'), 'plan-reader.md: the commit of apply is the script\'s')
    // Each field it names is in the schema of the plan reader and in its instructions
    const schema = WF.match(/const PLAN_S = S\(\{([\s\S]*?)\n/)[1], prompts = ['pRunStart', 'pApply', 'pReader'].map(def).join('\n')
    // `harness`, the one field of the rule shared by the ten agents, is checked with that rule
    const fields = codeSpans(reader).map(x => x.replace(/=(true|false)$/, '')).filter(x => /^[a-z]+(?:_[a-z]+)*$/.test(x) && x !== 'harness')
    for (const f of ['all', 'max_phase', 'digest']) assert.ok(fields.includes(f), `plan-reader.md: ${f}`)
    for (const f of fields) {
      assert.ok(schema.includes(`${f}: `), `plan-reader.md names ${f}, absent from PLAN_S`)
      assert.ok(prompts.includes(f), `plan-reader.md names ${f}, absent from the instructions of the plan reader`)
    }
    // The scribe: no ruling and no run start any more; the progress commands it names are those the workflow sends it
    assert.ok(!/\bruling/i.test(scribe) && !scribe.includes('run-start'), 'scribe.md: a ruling or a run start')
    const pc = def('pClose'), sent = new Set([...pc.matchAll(/progressCmd\('([a-z-]+)'/g)].map(m => m[1]))
    if (pc.includes('pStep(')) sent.add('step')
    if (pc.includes('closeCommands(E)')) sent.add('close')
    assert.ok(!/progressCmd\(|pStep\(|pRunStart\(|pApply\(/.test(def('pScribe') + def('pUpdates')), 'run-phase.js: the scribe without progress gets no progress command')
    assert.ok(WF.includes("{ agentType: AG('scribe'), model: 'sonnet', effort: EFFORT.scribe }") && WF.includes('ask(pClose(t, final, E,'), 'run-phase.js: the scribe gets pClose')
    const named = [...scribe.matchAll(/progress\.mjs ([a-z-]+)/g)].map(m => m[1])
    assert.ok(named.length > 0, 'scribe.md: names no progress command')
    for (const c of named) assert.ok(sent.has(c), `scribe.md names progress.mjs ${c}, which the workflow does not send to the scribe`)
    // The stops of a close the skill run reads: titles written by the workflow, and what the pilot does
    const titles = [...WF.matchAll(/humanIssue\(t\.id, `(Progress of \$\{t\.id\}[^`]*)`/g)].map(m => m[1].replace(/\$\{t\.id\}/g, '<id>'))
    const citedTitles = [...RECOVERY.matchAll(/A stop issue `(Progress of [^`]+)`/g)].map(m => m[1])
    for (const t of ['Progress of <id>: output of close not read', 'Progress of <id> not committed']) assert.ok(citedTitles.includes(t), `recovery.md: the stop ${t} is not handled`)
    for (const t of citedTitles) assert.ok(titles.includes(t), `recovery.md: cites a stop the workflow does not write: ${t}`)
    assert.ok(text.run.includes('for a stop issue whose title starts with `Rulings` or `Progress of`'), 'run: these stops send to recovery.md')
    const stopText = t => { const i = RECOVERY.indexOf(`A stop issue \`${t}\``); return RECOVERY.slice(i, RECOVERY.indexOf(' A ', i + 20)) }
    const notRead = stopText('Progress of <id>: output of close not read')
    for (const w of ['close ran and has already committed', 'read the commit `progress(<id>): <status>` on the integration branch and HANDOFF.md under `## <id>`', 'Never run `progress.mjs close` again by hand']) assert.ok(notRead.includes(w), `run: output of close not read without "${w}"`)
    assert.ok(WF.includes('Read the commit "progress(${t.id}): ${final}" on ${INTEG} and HANDOFF.md under "## ${t.id}" before the next run.'), 'run-phase.js: the context of an output of close not read')
    const notCommitted = stopText('Progress of <id> not committed')
    for (const w of ['whose context lists `HANDOFF entries not written`', 'before the new run, write these entries under `## <id>` in HANDOFF.md', 'then commit them on the integration branch, together with `<plan>/DISCOVERY.md` if `git status` shows it modified']) assert.ok(notCommitted.includes(w), `run: close not committed without "${w}"`)
    assert.ok(WF.includes('HANDOFF entries not written: ${JSON.stringify(lost)}'), 'run-phase.js: the context of a refused close lists the entries not written')
    // An issue without an entry in ISSUES.json: an answer recorded as a text; its options offered only when the workflow return gives them. A refused ruling: open again only when apply reopened it
    const noEntry = text.run.slice(text.run.indexOf('So does an issue of `progress.json` that has no entry in `ISSUES.json`'), text.run.indexOf(' With at least two issues'))
    for (const w of ['since `apply` refuses an option whose actions it does not know: its answer is always recorded as a text', 'When the workflow return gives its options', 'offer them, write the actions of the chosen option by hand as `recovery.md` says, then record `rule` with the text `option <id>: <description>`', 'otherwise, offer no option and ask for a free answer']) assert.ok(noEntry.includes(w), `run: an issue without an ISSUES.json entry without "${w}"`)
    assert.ok(!noEntry.includes('offer no option and ask for a free answer, since'), 'run: an issue without an ISSUES.json entry is no longer always a free answer without options')
    for (const w of ['An issue is open again only when apply reopened it', 'is dropped, and nothing is reopened']) assert.ok(RECOVERY.includes(w) && WF.includes(w),`recovery.md and run-phase.js: "${w}"`)
    // merged_unclosed: rule refuses these issues, the pilot writes them by hand, plan-lint before the commit
    const mu = RECOVERY.slice(RECOVERY.indexOf('A non-empty `merged_unclosed`'), RECOVERY.indexOf('An entry with `merge: "unknown"`'))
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
    assert.ok(RECOVERY.includes('The issues of a task whose progress was not committed are settled by a free answer'), 'recovery.md: the issues of a task whose progress was not committed are settled by a free answer')
    assert.ok(RECOVERY.includes('then write the actions of the chosen option by hand, as for `merged_unclosed`'), 'recovery.md: the pilot writes the actions of the chosen option by hand')
    assert.ok(RECOVERY.includes('A context that also lists `Automatic decisions not taken`: do not write those lines') && WF.includes(' Automatic decisions not taken, their issues back in open_issues: '), 'run and run-phase.js: the automatic decisions of a refused close')
    assert.ok(REF.includes('`{ id, issue, title, reason }` for each path an automatic decision cites'), 'docs/reference.md: the issue of a rejected automatic decision in the output of close')
    assert.ok(REF.includes('`raised without its actions (its close was not written): settle it with a free answer`') && SRC.progress.includes("'raised without its actions (its close was not written): settle it with a free answer'"), 'docs/reference.md: the reason run-end gives')
  })

  test('answering during the run (0.21.0): the clerk runs wait again while it says again, outside the exclusive queue, and apply in it; the outputs of close and apply declare waits and done; no new arg', () => {
    const clerk = read(join(PLUGIN, 'agents', 'clerk.md'))
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // The clerk's file names wait as the one command it runs again; how, and the rulings of the run, are its instructions' (L1 of
    // the prompts audit, 1.1.0)
    assert.ok(clerk.includes('- Wait of a task (`node …/progress.mjs wait …`): the only command you run again, while its line of JSON says `"again":true`, as your instructions say.'), 'clerk.md: the wait')
    for (const x of ['Once it says', 'Rulings of the run', 'git switch']) assert.ok(!clerk.includes(x), `clerk.md repeats pWait or pApplyRun: ${x}`)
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
    for (const m of RUN_ALL.matchAll(/progress\.mjs (\w[\w-]*)/g)) assert.ok(cmds.includes(m[1]) || m[1] === 'mjs', `run: progress.mjs ${m[1]} exists`)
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
    assert.ok(FORMAT.includes('"ruling_wait_minutes": 15') && FORMAT.includes('- `ruling_wait_minutes`: how long') && FORMAT.includes('from 0 to 60'), 'format.md describes ruling_wait_minutes')
    assert.ok(SRC['plan-lint'].includes('config.ruling_wait_minutes >= 0 && config.ruling_wait_minutes <= 60'), 'plan-lint checks 0 to 60')
    assert.ok(CONF.includes('`ruling_wait_minutes`') && UPG.includes('`ruling_wait_minutes`') && REF.includes('`ruling_wait_minutes`'), 'docs cite ruling_wait_minutes')
    // The fields of the progress.json the docs name are in the schema of progress.mjs
    for (const f of ['until', 'holds', 'waiting', 'started_without', 'released', 'pending_done']) assert.ok(SRC.progress.includes(f), `progress.mjs: field ${f}`)
    // The three stops of an apply during the run, as the workflow writes them
    for (const t of ['Rulings not applied during the run', 'Rulings applied during the run: output of apply not read', 'Rulings refused by apply during the run']) assert.ok(WF.includes(t) && RECOVERY.includes(t) && REF.includes(t), `stop ${t}`)
    // The section of the changelog, written for this version
    const version = JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version
    assert.ok(/^## 0\.21\.0 — \d{4}-\d{2}-\d{2}: .+$/m.test(read(join(ROOT, 'CHANGELOG.md'))) && version >= '0.21.0', 'CHANGELOG.md: ## 0.21.0 — <date>: <title>')
  })

  test('fixes after EV3 (0.22.0): the skill run and docs/reference.md say what the code does; the clerk runs an altered run end once more; apply and close outputs declared', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), clerk = read(join(PLUGIN, 'agents', 'clerk.md'))
    const VMS = read(join(PLUGIN, 'hooks', 'view-model.mjs'))
    const both = (x, label) => { assert.ok(text.run.includes(x), `run: ${label || x}`); assert.ok(REF.includes(x), `reference.md: ${label || x}`) }
    const bothRecovery = (x, label) => { assert.ok(RECOVERY.includes(x), `recovery.md: ${label || x}`); assert.ok(REF.includes(x), `reference.md: ${label || x}`) }
    // T21-1, T21-2: the two lists of a refused close, and the two hand paths
    assert.ok(REF.includes('`HANDOFF entries not written`') && REF.includes('`Automatic decisions not taken, their issues back in open_issues`') && REF.includes('the pilot does not write these'), 'reference.md: the two lists of a refused close')
    assert.ok(WF.includes(' Automatic decisions not taken, their issues back in open_issues: ') && WF.includes('HANDOFF entries not written'), 'run-phase.js: the two lists')
    assert.ok(RECOVERY.includes('If `rule` refuses that text after the actions of the option were committed') && RECOVERY.includes('write the decision line by hand: `decision · major · <title>: option <id> settled by the user — <description>` under `## <task>` of HANDOFF.md, then run plan-lint until "valid plan" and commit'), 'run: the decision line when rule refuses the text')
    assert.ok(REF.includes('For the second, the pilot writes the actions of the chosen option by hand') && REF.includes('records `rule` with the text `option <id>: <description>`, and `apply` writes the decision line'), 'reference.md: the second hand path')
    // T22-1: the compatibility of /4
    for (const [f, t] of [['upgrading.md', UPG], ['CHANGELOG.md', CL]]) assert.ok(t.includes('0.20.0 refuses, with `field unknown`, a `progress.json` that 0.21.0 has written, so going back to 0.20.0 is not supported') && /0\.21\.0 reads a (`progress\.json`|file) that 0\.20\.0 wrote/.test(t), f)
    // T22-3: the outputs the workflow reads, as progress.mjs prints them
    assert.ok(WF.includes("commit: nullable('string'), done: strs,") && /before_run: \{ type: 'array'/.test(WF) && SRC.progress.includes('result.before_run = before.map('), 'APPLY_S declares done and before_run')
    // T23-1, T23-2, T23-3
    bothRecovery('starts no new wait', 'a stopped run starts no new wait')
    bothRecovery('(`ruling_wait_minutes`, 15 min by default)', 'the deadline of the waits of a stopped run')
    assert.ok(RECOVERY.includes('a wait left behind would mark its task waiting again after the run end') && REF.includes('a wait left behind would mark its task `waiting` again after the run end'), 'why a stopped run lets the waits end')
    bothRecovery('nothing of the apply is written and the rulings stay recorded, so the next run applies them')
    bothRecovery('the last commit `progress: rulings …` on the integration branch and the issues of `progress.json`')
    bothRecovery('the same procedure as')
    assert.ok(REF.includes('with the log line `<id>: wait failed (...)`') && WF.includes(': wait failed ('), 'reference.md: a failed wait')
    assert.ok(REF.includes('its close writes the amendment as a blind-spot') && RECOVERY.includes('its close writes the amendment as a blind-spot'), 'an amendment after the start')
    assert.ok(REF.includes('`waits`, always present since 0.22.1') && REF.includes('`done` in the output of `apply`'), 'reference.md: the optional fields')
    both('A held task waits once its dependencies are done and no apply runs; when that apply settled its issue, it starts without a wait.')
    assert.ok(REF.includes('it shows in `rulings_applied`, and the pilot does not have it settled again') && text.run.includes('it shows in `rulings_applied`, and you do not have it settled again'), 'open_issues and rulings_applied')
    // T24-1, T24-3: mode deviation
    assert.ok(RECOVERY.includes('In mode `deviation`, an issue the run waits for that the user releases with `[ Decide later ]` stops the run as when its deadline passes, because a release is not a ruling.') && REF.includes('In mode `deviation`, an issue the run waits for that you release with `[ Decide later ]` stops the run as when its deadline passes, because a release is not a ruling.'), 'release in mode deviation')
    // V06: mode announced, PROGRESS.md regenerated without a question, template branch
    assert.ok(text.run.includes('When `orchestre.config.json` gives both `default_mode` (`auto`, `deviation` or `phase`) and `max_parallelism`, ask nothing: announce in one line the mode and the number of simultaneous tasks, say that they come from the configuration and how to change them, and go on.') && text.run.includes('Without these two keys, ask with the question tool for the mode'), 'run: mode announced from the config, question without it')
    // V07F: one wording for the way to change the announced mode, in the skill, the docs, the README and the CHANGELOG
    const CHANGE = 'To change them, edit \`default_mode\` and \`max_parallelism\` in \`orchestre.config.json\` and commit the file on the integration branch between two runs, or ask for another mode and the pilot edits and commits it; a run already launched is not interrupted, and the change holds from the next \`/orchestre:run\`.'
    const CHANGE_DOCS = [['run', text.run], ['reference', REF], ['README', read(join(ROOT, 'README.md'))], ['CHANGELOG', read(join(ROOT, 'CHANGELOG.md'))], ['upgrading', read(join(ROOT, 'docs', 'upgrading.md'))], ['configuration', read(join(ROOT, 'docs', 'configuration.md'))]]
    for (const [name, body] of CHANGE_DOCS) assert.ok(body.includes(CHANGE), `${name}: the way to change the announced mode`)
    assert.ok(text.run.includes('Never interrupt a run already launched for this.') && !text.run.includes('the user interrupts, edits') && !REF.includes('(interrupt, edit the two keys'), 'run: no interruption to change the mode')
    assert.ok(read(join(ROOT, 'docs', 'upgrading.md')).includes('is announced from the first `/orchestre:run` after the update') && read(join(ROOT, 'docs', 'upgrading.md')).includes('To be asked again, leave out one of the two keys'), 'upgrading: the announce holds for a plan that gives both keys')
    assert.ok(REF.includes('for a review or an auto-decision, at 58 columns it holds in 7 lines at most') && REF.includes('The compact Detail card and the grouped log of 0.26.0, the lines of the end-of-plan summary other than its tokens line') && REF.includes('The migration of a real plan of 0.11 has not been seen either.'), 'reference: compact card, not checked on screen')
    assert.ok(text.run.includes('`git diff --ignore-all-space -- <plan>/PROGRESS.md` prints nothing). If so, ask nothing: commit it alone on the integration branch') && text.run.includes('If a cell changes, show the rows that change other than by spaces, then commit it alone after agreement.'), 'run: PROGRESS.md regenerated, both cases')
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
    // The procedure, whose order counts, is the prompt's: the detached checkout, the run without a mutation, each mutation, the
    // restore and the clean state (M11 of the prompts audit, 1.1.0); the rules keep what always holds
    for (const x of ['`git switch --detach ', '`git checkout HEAD -- <file>`', '`git status --porcelain`', '`pwd`']) assert.ok(inWF(x), `run-phase.js: ${x}`)
    for (const x of ['`git switch --detach ', '`git checkout HEAD -- <file>`', 'Before any mutation', 'After each mutation', 'do not try them again']) assert.ok(!ch.includes(x), `challenger.md repeats the procedure of pChallenge: ${x}`)
    assert.ok(ch.includes('- Never `git switch <branch>` without `--detach`, never a new branch: the main checkout or the worker\'s worktree holds the task\'s branch.') && ch.includes('`pwd`'), 'challenger.md: the detached checkout, the path')
    // The restore is pinned in the challenger's own prompt: the clerk's instructions cite the same command elsewhere in the file
    assert.ok(def('pChallenge').includes('\\`git checkout HEAD -- <file>\\`'), 'run-phase.js: pChallenge restores with git checkout HEAD -- <file>')
    assert.ok(inWF('never the branch itself, which the main checkout or the worker\'s worktree holds'), 'run-phase.js: never the branch itself')
    assert.ok(ch.includes('never a test') && inWF('never a test'), 'never a test')
    // The fields it returns: those of CHALLENGE_S and MUTATION_S, each cited in its rules, as the workflow names them
    const keys = name => [...def(name).replace(/\[[^\]]*\]\)$/m, '').matchAll(/(\w+): (?:str|bool|\{)/g)].map(m => m[1])
    // harness (V18): optional, in the rules of the agent and not in the prompt (see the test of the harness notes)
    const fields = [...keys('MUTATION_S'), ...keys('CHALLENGE_S').filter(k => k !== 'type' && k !== 'items' && k !== 'harness')]
    assert.deepEqual(sorted(fields), sorted(['file', 'line', 'change', 'detected', 'by', 'equivalent', 'reason', 'ok', 'path', 'mutations', 'detail']))
    // equivalent and reason: the rule of an equivalent mutant is the agent's, which the prompt cites (M11)
    for (const k of fields) { assert.ok(ch.includes(`\`${k}\``), `challenger.md: ${k}`); assert.ok(['equivalent', 'reason'].includes(k) || def('pChallenge').includes(`"${k}"`) || def('pChallenge').includes(` ${k}=`), `run-phase.js, pChallenge: ${k}`) }
    // Equivalent mutants (0.22.1, #17): `equivalent` and `reason` in the schema, the rules and the instructions; only a reason makes a
    // mutation equivalent; the mutations of the earlier passes are given to the next one; the fix answers a survivor by a
    // deviation and the evaluator weighs it
    assert.ok(def('MUTATION_S').includes('equivalent: bool, reason: str') && def('MUTATION_S').includes("['file', 'change', 'detected'])"), 'MUTATION_S declares equivalent and reason, both optional')
    for (const k of ['equivalent', 'reason']) assert.ok(ch.includes(`\`${k}\``) && !def('pChallenge').includes(`"${k}"`), `${k}: in challenger.md only`)
    assert.ok(ch.includes('`equivalent` without a `reason` counts as not detected') && def('pChallenge').includes(' Equivalent mutants: as your rules say.'), 'an equivalent mutation without a reason counts as not detected')
    assert.ok(def('pChallenge').includes('do not try them again, pick other lines of the diff') && WF.slice(WF.indexOf('async function challenge')).includes('pChallenge(t, r, cmds, trace.tried)'), 'the mutations already tried')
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
    assert.ok(FORMAT.includes('`challenge: true` marks the tasks whose reason to stand alone is risk') && FORMAT.includes(`${max} mutations at most`) && FORMAT.includes('Only `true` or `false` is accepted'), 'format.md: the rule of the key')
    // The skills: prepare marks the risky tasks and says so, ready offers the key for an older plan, run explains a rejection by the challenge
    assert.ok(text.prepare.includes('Mark `challenge: true`') && text.prepare.includes('whose reason to stand alone is risk') && /summary \(step 6\)/.test(text.prepare.slice(text.prepare.indexOf('Mark `challenge: true`'), text.prepare.indexOf('Mark `challenge: true`') + 600)), 'prepare: marks the risky tasks')
    assert.ok(text.prepare.includes('`challenge: true` for the risky ones'), 'prepare: the summary names them')
    // H6 of the prompts audit (1.1.0): the check the old condition "a plan written before 0.22.0" meant, still never applied alone
    assert.ok(text.ready.includes('add `challenge: true`') && text.ready.includes('List the remaining tasks whose frontmatter has no `challenge` key and whose reason to stand alone is risk') && text.ready.includes('Never add it on your own'), 'ready: offers the key')
    assert.ok(!text.ready.includes('written before 0.22.0'), 'ready: a condition on the version that wrote the plan, which nothing records')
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
    for (const w of ['gave no verdict (no answer, an error or the circuit breaker)', 'with or without the breaker']) assert.ok(RECOVERY.replace(/\s+/g, ' ').includes(w), `recovery.md: ${w}`)
    for (const w of ['`challenge of <id>: no mutation tried`', 'an equivalent mutation the challenger reports with a reason is logged and not counted', 'answers a survivor it judges equivalent with a deviation that says why']) assert.ok(text.run.replace(/\s+/g, ' ').includes(w), `run: ${w}`)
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
    for (const w of ['`[ Other… ]`', '`[ Accept the N recommended ]`', '`[ ✓ I did it ]`', 'withdraws a ruling or a `did`', 'challenge{"challenge<br/>', '**Going back.** Going back to 0.19, 0.20 or 0.21 is not supported; going back within 0.22 is, to 0.22.0 with its false stop on an empty `waits`.', 'to 1.1.0.']) assert.ok(README.includes(w), `README.md: ${w}`)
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
    // Since 1.1.0 (D3 of plan v1-1) the step carries no gap text at all, which no copy can shorten
    assert.ok(flat(REF).includes('`step` payload carries the number of the gaps and their natures, never their text (1.1.0)') && !flat(REF).includes('carries each gap whole'), 'reference.md: no gap text in the step of a fix')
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
    // Reports of all attempts (D1): the rule of the agent, which the evaluator's prompt no longer repeats (M6 of the prompts audit, 1.1.0)
    const held = 'a criterion that asks for report content is met if that content is in the report of one attempt, unless a later attempt contradicts it'
    assert.ok(evaluator.includes('Reports of all attempts: after a fix, your instructions give the summary of each attempt with its number (attempt 1 is the worker\'s)') && evaluator.includes(held), 'evaluator.md: the reports of all attempts')
    assert.ok(!inWF('A criterion that asks for report content is met if that content is in the report of one attempt'), 'run-phase.js: the rule once, in evaluator.md')
    assert.ok(evaluator.includes('`report` and the passage of the report of an attempt'), 'proof by the report: of an attempt')
    // Earlier gaps (D3): each checked against the diff, the whole definition judged again, a new gap possible (M8: no prescribed order)
    assert.ok(evaluator.includes('Earlier gaps: from the second attempt on, your instructions give the gaps of your earlier rejections of the task, per attempt. Check each against the diff, and judge the whole definition of done as at the first attempt: a gap fixed is no longer one, and a new gap stays possible.'), 'evaluator.md: the earlier gaps')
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
    // The rest of the rule: the proofs asked on such a fail (the agent's rule only, since pProofs left the prompt, M6 of the prompts
    // audit, 1.1.0), how the diff of the fix is read, a proof confirmed (on both sides, on purpose)
    assert.ok(evaluator.includes('on a fail whose gaps are all `[text]`, also return `proofs` for the criteria you hold, in the same form as on a pass') && !inWF('On a fail whose gaps are all `[text]`'), 'the proofs held on a text-only fail')
    // F3 of V32R (1.1.0): the condition of the held part, in the words of pHeld, wherever it is stated
    assert.ok(evaluator.includes('At the next attempt, when an attempt up to the one you rejected reported its last commit, your instructions give those proofs') && !evaluator.includes('names its last commit') && !WF.includes('names its last commit'), 'the condition of the held part')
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
    // The worker's prompt (pWorker, isolated or not) cites these rules and no longer repeats them, nor the verification before handing
    // back, the taxonomy of the reviews and the report (M1, M3 and M4 of the prompts audit, 1.1.0); the prefix the token counter ties
    // the worker by stays
    const pw = def('pWorker')
    assert.ok(pw.includes('Task ${t.id} of the plan ${PLAN}. First read ${t.file}. Then search ${PLAN}/DISCOVERY.md and ${PLAN}/HANDOFF.md as your rules say, and follow the task\'s "Launch prompt".'), 'pWorker: the reading, by the rules of the worker')
    for (const x of ['for the commands, pitfalls and conventions', 'A launch prompt that says', 'Run the task\'s verification commands', 'The type "review" is for that only', 'Report: status, summary']) assert.ok(!pw.includes(x), `pWorker repeats a rule of worker.md: ${x}`)
    assert.ok(pw.includes('never get around the ban, by any command or script; describe the expected change in a deviation of type "review", the human will make it before the PR.'), 'pWorker: the boundary of a forbidden file stays')
    for (const a of ['worker', 'isolated-worker']) for (const x of ['The type `review` is for that only', '- Report: status, summary, branch, last commit']) assert.ok(agent(a).includes(x), `${a}.md: ${x}`)
    // L3 of the prompts audit (1.1.0): the keys of an older task that no code reads
    for (const a of ['worker', 'isolated-worker']) assert.ok(agent(a).includes('- `context_budget` and `max_turns`, in an older task, are ignored, and `token_estimate` is only an estimate shown to the user: no key of the task caps your turns or your tokens.'), `${a}.md: L3`)
    assert.ok(!/context_budget|max_turns|maxTurns/.test(WF), 'run-phase.js: no cap of turns')
    assert.ok(!pw.includes('First read ${PLAN}/DISCOVERY.md'), 'pWorker: the whole reading of 0.28.0')
    // The task template (M2 of the prompts audit, 1.1.0): its launch prompt keeps what is proper to the task and leaves the
    // reading of DISCOVERY.md and HANDOFF.md, owned_files, questions and the report to the worker's rules
    const prompt = FORMAT.slice(FORMAT.indexOf('## Launch prompt\n'), FORMAT.indexOf('## Useful context\n'))
    assert.ok(flat(prompt).includes('You carry out T01 on the branch your instructions give (task/T01, or a resumed branch). <What T01 changes in its owned_files, in a few sentences, and the order of its steps when that order matters.> First read the files listed in Useful context.'), 'format.md: launch prompt of the template')
    for (const x of ['DISCOVERY.md', 'HANDOFF.md', 'Ask no question', 'blocked', 'report', 'Change nothing outside']) assert.ok(!prompt.includes(x), `format.md: the launch prompt of the template repeats a rule of the worker: ${x}`)
    assert.ok(FORMAT.includes('The worker\'s rules already give the targeted reading of DISCOVERY.md and HANDOFF.md, the scope of owned_files, the status blocked instead of a question, and the report: the launch prompt does not repeat them.'), 'format.md: why the launch prompt is short')
    for (const x of ['the plan\'s DISCOVERY.md for the commands, pitfalls and conventions', 'Change only the files of `owned_files`', 'If you are blocked, return the status `blocked`', '- Report: status, summary']) for (const a of ['worker', 'isolated-worker']) assert.ok(agent(a).includes(x), `${a}.md: the rule the template leaves out: ${x}`)
    // The replanner's prompt: what to find, not the files to read
    const pr = def('pReplan')
    for (const x of ['Find, rather than reading whole files: in ${PLAN}/PROGRESS.md, the tasks not launched (status todo, added, blocked or needs-human) and, among them, in ${PLAN}/tasks/, those that own the files at stake', 'in ${PLAN}/HANDOFF.md, the decisions that touch the deviation', 'Read a file or a task whole only when what you found asks for it.']) assert.ok(pr.includes(x), `pReplan: ${x}`)
    assert.ok(!pr.includes('Read ${PLAN}/PROGRESS.md') && !pr.includes('the remaining tasks of ${PLAN}/tasks/'), 'pReplan: the list of files to read')
    // The challenger: it stops at the first command that detects, after a mutation; the run before any mutation stays whole
    const ch = agent('challenger'), pc = def('pChallenge')
    const stop = 'stop at the first one that exits with a code other than 0: the mutation is detected, '
    // In pChallenge only, the procedure whose order counts (M11 of the prompts audit, 1.1.0)
    assert.ok(!ch.includes(stop), 'challenger.md: the procedure is pChallenge\'s')
    assert.ok(pc.includes(`and ${stop}"by" is that command, and the commands after it are not run (point 3 alone stays whole)`) && pc.includes('A mutation is not detected only when every command exits with 0.'), 'pChallenge: the first detection')
    assert.ok(pc.includes('3. Without any mutation, run once each command below, one by one, as it is. If one fails, stop there'), 'the run before the mutations stays whole')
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
    // M10 of the prompts audit (1.1.0): the prompt cites the rule of the replanner, which alone states it
    assert.ok(WF.includes('effort (low, medium, high or xhigh, never max) and reason, on one line, by your rules on the model and effort of a fix. You may read the task file.') && !WF.includes('haiku for a mechanical gap'), 'run-phase.js: the model choice cites the rule')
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
    // M14 of the prompts audit (1.1.0): the grid and the model criteria are stated once, in format.md, which prepare cites
    assert.ok(prepare.includes(`\`effort\` along the ${grid}, whatever the source plan says.`), 'prepare: 2a, the source plan does not set the effort')
    assert.ok(prepare.includes(`an \`effort\` along the ${grid}; the model follows the criteria of that section.`), 'prepare: 2c cites the criteria of format.md')
    for (const x of ['- Effort: along the grid', '`low` on haiku', '`medium` for a well-specified task', '`xhigh` only with its reason', 'never `max`', '- `sonnet` by default to implement', '- `haiku` for mechanical work']) assert.ok(!prepare.includes(x), `prepare: restates the grid or the criteria of format.md: ${x}`)
    for (const x of ['- `sonnet` by default to implement', '- `haiku` for mechanical work', '- `opus` for architecture']) assert.ok(FORMAT.includes(x), `format.md: model criterion ${x}`)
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
  // The same limits in the current texts (1.1.0): the guard refuses more than a push or a merge. The released texts of 0.29.0 keep GUARD_LIMITS
  const GUARD_LIMITS_NOW = 'does not see a command it refuses in a script file or a program (node, python…), in a script a shell reads from its input (a heredoc, a here-string, a pipe), behind a program built by an expansion (`$x push`; a git or gh verb built by one is refused), behind a program that runs its arguments and that the guard does not unwrap (`find -exec`, `watch`…), through a git alias from a config file, from `GIT_CONFIG_*` variables or through another alias, or through a `gh` alias, nor one that an unquoted expansion that holds spaces, or nothing, gives in an option before the verb of a git command or of a gh command other than `gh api`, or in its value (`git -C $d status`, `git subtree -P $d split`), except a value, quoted or not, given in the next word to `--attr-source` or `--shallow-file` of git, or to an option of gh other than `-R`, `--repo` and `--hostname`, before the first word of the command or between `pr` or `repo` and its subcommand: that one is refused (`git --attr-source $x`, `gh pr --admin $x`), nor one after such an option whose name an expansion builds (`git -$o x push`), nor in another form only zsh reads (`repeat 1 git push`), nor during a run of a plan other than the one the mod follows.'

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
    const GUARD = [['reference.md', REF, GUARD_LIMITS_NOW], ['CHANGELOG.md', sec, GUARD_LIMITS], ['upgrading.md', UPG.slice(UPG.indexOf('## From 0.28.0 to 0.29.0'), UPG.indexOf('## From 0.27.0 to 0.28.0')), GUARD_LIMITS]]
    for (const [name, x, limits] of GUARD) {
      assert.ok((x.length > 0) && (flat(x).includes(GUARD_ENV)), `${name}: the Read rules alone refuse reading .env files`)
      assert.ok((x.length > 0) && (flat(x).includes(flat(limits))), `${name}: the known limits of the guard`)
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
    // The current texts carry the limits of 1.1.0, the released texts of 0.29.0 those of 0.29.0, each in one wording
    const TEXTS = [
      ['reference.md, the guard bullet', between(REF, '- **The real-time guard** (0.29.0)', '\n- '), GUARD_LIMITS_NOW],
      ['reference.md, Known limits', between(REF, '- The real-time guard (0.29.0) refuses', '\n- '), GUARD_LIMITS_NOW],
      ['CHANGELOG.md, Real-time guard', between(CL, '- Real-time guard. ', '\n- '), GUARD_LIMITS],
      ['upgrading.md, step 4', between(between(UPG, '## From 0.28.0 to 0.29.0', '## From 0.27.0 to 0.28.0'), '4. ', '\n5. '), GUARD_LIMITS],
      ['guard-model.mjs, the header', HEAD, GUARD_LIMITS_NOW],
    ]
    for (const [name, x, limits] of TEXTS) {
      assert.ok((flat(x).includes(flat(limits))), `${name}: the known limits, in one wording`)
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
    assert.ok(reach.includes('- **Refuses:** during a run, the Bash calls of any subagent of the session (not only the agents of the workflow) that the guard reads as `git push` or `gh pr merge` (0.29.0), or since 1.1.0 as `git send-pack`, `git subtree push`, `git http-push`, `gh repo sync`, a `gh api` request that is not a GET, or a `gh api` call with an expansion (a variable, a command substitution) in a word. To know a run is in progress, it reads the plan\'s `progress.json`. A guard in error lets the call through'), 'README.md: the Refuses line')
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
    const sec = between(CL, '## 1.0.0 — ', '## 0.29.0 — ')
    assert.ok(sec.includes('`progress.json` stays `orchestre-progress/4`') && sec.includes('unchanged since 0.25.1') && sec.includes('Going back to 0.29.0 stays possible'), 'CHANGELOG.md: what 1.0 guarantees')
    for (const w of ['`quiet N min`', 'one command per call'.replace('one command per call', 'its own Bash call'), 'mutations counted', 'no `error TS` line', 'auto permission mode', 'for 1.1'.replace('for 1.1', '1.1')]) assert.ok(flat(sec).includes(w), `CHANGELOG.md 1.0.0: ${w}`)
    assert.ok(UPG.includes('## From 0.25.1 to 1.0.0') && UPG.includes('`orchestre-usage/1`') && UPG.includes('a plan written for 0.25.1 runs as it is'), 'upgrading.md: the 1.0.0 section')
    assert.ok(RD.includes('The requirement stays Claude Code 2.1.287.') && RD.includes('that feature falls back and the pane keeps its behavior of 0.25.1') && RD.includes('Run in the auto permission mode'), 'README.md: the requirements and the permission mode')
    assert.ok(RD.includes('brand/screenshots/progress-panel.png') && /alt="The \/progress pane between two phases/.test(RD), 'README.md: the image and its alt text')
    const LIM = flat(between(REF, '## Known limits', '\n## '))
    assert.ok(LIM.includes('A run is meant for the auto permission mode.') && LIM.includes('about 30 prompts') && !LIM.includes('is planned for 1.1') && !LIM.includes('the manual permission mode (see the heredoc'), 'reference.md: the manual permission mode')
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
  // 1.1.0 (D4 of plan v1-1): the guard and the deny rules refuse those writes; what nothing in orchestre refuses, in one wording in the current texts
  const GUARD_REMOTE_NOW = "Nothing in orchestre refuses an HTTP client such as `curl`, a `gh` alias, or the other `gh` commands that write to the remote (`gh release create`, `gh pr close`, `gh pr edit`, `gh repo delete`, `gh workflow run`…): for these, only Claude Code's permission mode stands, and what its auto mode does with them has not been checked."
  // 1.1.0: what the guard refuses fail closed in `gh api` and `git subtree`, in one wording in the current texts
  const GUARD_API_BUILT_NOW = 'every `gh api` call in which a word between `gh` and `api`, or after `api` (the endpoint, an option or its value), holds `$` or a backquote, quoted or not, even when it would be a GET (`gh api repos/$o`, `gh api "repos/$owner/pulls"`, `gh api repos/o/r/pulls -H "$t"`, `gh -R "$r" api repos/o/r`): unquoted, the expansion may add `-X PUT`, and the guard cannot tell a quoted one from it.'
  const GUARD_BRACES_NOW = 'The guard reads an unquoted brace expansion both as bash and zsh expand it and as a shell that does not expand it, such as dash, and refuses the command when either reading gives one it refuses (`git {push,origin}` and `git -C {a,status} push` are refused, `git add src/{a,b}.ts` passes). It also reads the braces of a zsh group stuck to its command (`{git push}`) and the prefixes only zsh reads (`noglob`, `nocorrect`, `-`, `=git`). A brace expansion it does not expand (a sequence such as `{1..3}`, an expansion inside another, one over a size limit, an empty alternative, braces that do not pair) is refused, fail closed, where it may change the verb of a git or gh command, and in any word of `gh api`.'
  // The bodies the guard reads (W04J), in the guard bullet and the header
  const GUARD_BODIES_NOW = 'It reads the body of a function in both spellings (`f() { git push; }` and `function f { git push; }`) and that of a named coprocess (`coproc f { git push; }`, `coproc f if git push; then :; fi`).'
  const GUARD_SUBTREE_BUILT_NOW = 'a `git subtree` command, or an option before it, that an expansion builds (`git subtree -$o lib push`: it may be `-P`)'

  test('docs of 1.0.0 (V32F): the writes to the remote that nothing refuses, in each text of the guard and the README; the docs slips of the review', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), RD = read(join(ROOT, 'README.md')), flat = x => x.replace(/\s+/g, ' ')
    const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, `section: ${a}`); return s.slice(i, j) }
    const SRC = read(join(PLUGIN, 'hooks', 'guard-model.mjs'))
    const HEAD = SRC.slice(0, SRC.indexOf('\n\n')).split('\n').map(l => l.replace(/^\/\/ ?/, '')).join(' ')
    // Each text on its own: removing the clause from any one fails. The released texts of 1.0.0 keep their clause; the current ones carry that of 1.1.0, and no longer the one of 1.0.0
    for (const [name, x] of [['CHANGELOG.md, 1.0.0', between(CL, '## 1.0.0 — ', '## 0.29.0 — ')], ['upgrading.md, 0.25.1 to 1.0.0', between(UPG, '## From 0.25.1 to 1.0.0', '## From 0.28.0 to 0.29.0')]]) assert.ok(flat(x).includes(flat(GUARD_REMOTE)), `${name}: the writes to the remote that nothing refused in 1.0.0`)
    for (const [name, x] of [['reference.md, the guard bullet', between(REF, '- **The real-time guard** (0.29.0)', '\n- ')], ['reference.md, Known limits', between(REF, '- The real-time guard (0.29.0) refuses', '\n- ')], ['guard-model.mjs, the header', HEAD]]) {
      assert.ok(flat(x).includes(flat(GUARD_REMOTE_NOW)), `${name}: the writes to the remote that nothing in orchestre refuses`)
      assert.ok(!flat(x).includes(flat(GUARD_REMOTE)), `${name}: no longer the clause of 1.0.0`)
    }
    // The released texts keep their wording: the 0.29.0 sections do not carry the clause
    assert.ok(!flat(between(CL, '## 0.29.0 — ', '## 0.28.0 — ')).includes('gh repo sync') && !flat(between(UPG, '## From 0.28.0 to 0.29.0', '## From 0.27.0 to 0.28.0')).includes('gh repo sync'), 'the 0.29.0 texts are as released')
    // The README says what refuses what
    assert.ok(RD.includes('The settings deny <code>git push</code> in its usual forms, <code>git send-pack</code>, <code>git subtree push</code>, <code>git http-push</code>, <code>gh pr merge</code>, <code>gh repo sync</code> and <code>gh api</code> with an explicit write method, and during a run the <code>/progress</code> mod refuses them to the subagents, with every <code>gh api</code> request that is not a GET and every <code>gh api</code> call with an expansion (a variable, a command substitution) in a word. Other writes to the remote, through <code>curl</code> or another <code>gh</code> command for example, are left to Claude Code\'s permission mode (see Known limits in <code>docs/reference.md</code>).') && !RD.includes('No agent is allowed to push'), 'README.md: what refuses what')
    // configuration.md says which forms the globs cover and which the guard alone refuses (1.1.0)
    const CONF = flat(read(join(ROOT, 'docs', 'configuration.md')))
    for (const w of ['`gh api` with an explicit write method (`gh api *-X P*`, `gh api *-X D*`, and the same after `--method ` and `--method=`: POST, PUT, PATCH and DELETE, in capitals)', 'The real-time guard of the `/progress` mod alone refuses, to the subagents during a run, the other `gh api` requests that are not a GET: a field or an input with no `-X GET`, which gh sends as a POST, every `gh api graphql` call']) assert.ok(CONF.includes(w), `configuration.md: ${w}`)
    // What the guard refuses fail closed: the same wording in configuration.md, the reference.md guard bullet and Known limits, and the guard-model.mjs header
    for (const [name, x, subtree] of [['configuration.md', CONF, false], ['reference.md, the guard bullet', between(REF, '- **The real-time guard** (0.29.0)', '\n- '), true], ['reference.md, Known limits', between(REF, '- The real-time guard (0.29.0) refuses', '\n- '), false], ['guard-model.mjs, the header', HEAD, true]]) {
      assert.ok(flat(x).includes(GUARD_API_BUILT_NOW), `${name}: what the guard refuses fail closed in gh api`)
      assert.ok(flat(x).includes(GUARD_BRACES_NOW), `${name}: how the guard reads a brace expansion`)
      assert.ok(!subtree || flat(x).includes(GUARD_SUBTREE_BUILT_NOW), `${name}: what the guard refuses fail closed in git subtree`)
      assert.ok(!subtree || flat(x).includes(GUARD_BODIES_NOW), `${name}: the bodies of a function and of a coprocess the guard reads`)
    }
    for (const c of ['gh api repos/$o', 'gh api "repos/$owner/pulls"', 'gh api repos/o/r/pulls -H "$t"', 'gh api -$x repos/o/r/pulls/1/merge', 'gh api --$o=PUT repos/o/r/pulls/1/merge', 'git subtree -$o lib push origin main', 'gh -R "$r" api repos/o/r', 'git {push,origin}', 'git -C {a,status} push', '{git push}', 'noglob git push', 'nocorrect git push', '- git push', '=git push', 'git {1..3}', 'gh api repos/o/r/pulls/{1..3}', 'f() { git push; }', 'function f { git push; }', 'coproc f { git push; }', 'git --attr-source $x', 'git --shallow-file $x', 'gh pr --admin $x']) assert.ok(refusal(c), `the guard refuses, as its texts say: ${c}`)
    // gh reads the options of a command before its name too
    assert.ok(between(REF, '- **The real-time guard** (0.29.0)', '\n- ').includes('`gh -X PUT api …` (gh reads the options of a command before its name too)') && HEAD.includes('for gh, any option it reads there, `gh -X PUT api …`') && refusal('gh -X PUT api repos/o/r/pulls/1/merge'), 'the guard texts: an option before `api`')
    // The forms the texts say pass, the known limits included
    for (const c of ['git add src/{a,b}.ts', 'git -C $d status', 'gh -R $r pr view 1', 'gh --repo $r pr view 1', 'gh --hostname $h pr view 1', 'git subtree -P $d split', 'git -$o x push', 'repeat 1 git push', '$x push']) assert.equal(refusal(c), null, `the guard lets through: ${c}`)
    assert.ok(flat(between(REF, '- No agent is allowed to push', '\n- ')).includes('Other writes to the remote are left to Claude Code\'s permission mode'), 'reference.md: the security bullet')
    // The writes to the remote the clause of 1.0.0 names are refused since 1.1.0 (D4 of plan v1-1), and an HTTP client still passes
    for (const c of ['gh api -X PUT repos/o/r/pulls/1/merge', "gh api graphql -f query='mutation{mergePullRequest(input:{pullRequestId:\"x\"}){clientMutationId}}'", 'gh repo sync o/fork --branch main', 'git send-pack origin HEAD:refs/heads/main', 'git subtree push --prefix=lib origin main', 'git http-push', 'git push origin main', 'gh pr merge 1']) assert.ok(refusal(c), `the guard refuses: ${c}`)
    assert.equal(refusal('curl -X PUT https://api.github.com/repos/o/r/pulls/1/merge'), null, 'the guard lets an HTTP client through')
    // F4: going back to 0.29.0, and the fallback of the sign of life that 0.28.0 dropped
    const item5 = between(UPG, '5. 0.29.0 to 1.0.0:', '\n\n')
    assert.ok(flat(item5).includes('Going back to 0.29.0 is supported: you lose the `quiet N min` sign of life') && flat(item5).includes('and nothing else'), 'upgrading.md: what going back to 0.29.0 loses')
    assert.ok(flat(between(UPG, '## From 0.27.0 to 0.28.0', '## From 0.26.0 to 0.27.0')).includes('0.28.0 dropped the fallback of the sign of life on the age of the last step of `progress.json`'), 'upgrading.md: 0.28.0 dropped the fallback')
    // F5: the Development map names these files, and each exists
    const MAP = between(REF, '├── hooks/hooks.json', '├── sounds/')
    for (const f of ['guard-model.mjs', 'settings-model.mjs', 'usage-model.d.mts', 'silence-model.d.mts', 'settings-model.d.mts', 'guard-model.d.mts']) assert.ok(MAP.includes(f) && existsSync(join(PLUGIN, 'hooks', f)), `reference.md, the Development map: hooks/${f}`)
  })

  // The sentences of 1.1.0 that say what the live check (EL1 of plan v1-1) saw, in one wording in every text that carries them
  const MANUAL_NOW = 'In the manual permission mode, a run of a plan of one task (Claude Code 2.1.355, the live check of 1.1.0) went to the end with 8 permission prompts, against about 30 at the acceptance of 0.29.0 (Claude Code 2.1.351): every progress command of the agents ran in its 1.1.0 form, and the command behind each prompt was not noted; the likely ones are combined commands that no rule of the settings allows whole (`git switch … && git merge …`).'
  const DENY_SEEN = 'A headless trial of these rules (Claude Code 2.1.354, a toy repository whose `.claude/settings.local.json` was the 1.1.0 template) saw Claude Code refuse by a rule `gh api -X PUT repos/o/r/pulls/1/merge`, `gh api --method=PATCH repos/o/r`, `gh api --method DELETE repos/o/r/git/refs/heads/x`, `git send-pack origin HEAD:refs/heads/main` and `git subtree push --prefix=lib origin main`, and leave `gh api repos/o/r/pulls` and `gh api -X GET search/issues -f q=x` to its usual permission check, which asks when no rule allows the command; in a repository without the template the same five writes got only that check.'
  const DENY_NOT_SEEN = 'Not seen: `git http-push` and `gh repo sync` against their rules, the lowercase and stuck forms that the globs leave to the guard, and what a session in the auto permission mode does with the two reads'

  test('real data and the steps of the clerk (1.1.0): what the guard refuses and does not see, in one wording; the config key in the three places that write it; each step the workflow notes is documented', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), CONF = read(join(ROOT, 'docs', 'configuration.md')), CL = read(join(ROOT, 'CHANGELOG.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md'))
    const RULE = 'The real-time guard also refuses, during a run, a Bash command of an agent that names real data the plan declares: `real_data` of `orchestre.config.json`, a list of names (a production host, a database, a dump file). The name is looked for anywhere in the command, whatever the case, quotes and backslashes dropped, so a text that only names it (a commit message, a search) is refused too; a command made only of calls to the plugin\'s scripts passes, so that a report can name it. Without the list, nothing changes. It does not see a script or a program that reaches the data without its name in the command, a name an expansion builds, or a file read with the Read tool, which a `Read(…)` deny rule of the settings refuses.'
    for (const [name, x] of [['reference.md', REF], ['configuration.md', CONF], ['CHANGELOG.md', CL]]) assert.ok(x.includes(RULE), `${name}: real_data`)
    assert.ok(UPG.includes('add `real_data` to the plan\'s `orchestre.config.json`') && read(join(PLUGIN, 'skills', 'prepare', 'format.md')).includes('- `real_data`: the names of the real data'), 'upgrading.md and format.md: real_data')
    assert.ok(text.prepare.includes('their names go in `real_data` of `orchestre.config.json`'), 'prepare: real_data')
    const steps = [...new Set([...WF.matchAll(/noted\([^,]+, '(clerk[^']*)'/g)].map(m => m[1]))].sort()
    assert.deepEqual(steps, ['clerk:apply', 'clerk:challenge', 'clerk:run-end', 'clerk:start', 'clerk:wait'])
    for (const s of steps) for (const [name, x] of [['reference.md', REF], ['CHANGELOG.md', CL], ['upgrading.md', UPG]]) assert.ok(x.includes(`\`${s}\``), `${name}: ${s}`)
    // The workflow measures of 1.1.0 the CHANGELOG names are those the workflow writes
    for (const m of ['pass-refused', 'challenge-survivors', 'wait', 'scope-copy-altered', 'post-merge-check']) assert.ok(WF.includes(`measure('${m}', `) && CL.includes(`(\`${m}\`)`), m)
  })

  test('docs of 1.1.0: the version, the CHANGELOG section the Release action reads, the Node.js 24 actions, the upgrade section, and what the live check saw, in one wording', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md')), UPG = read(join(ROOT, 'docs', 'upgrading.md')), CL = read(join(ROOT, 'CHANGELOG.md')), RD = read(join(ROOT, 'README.md')), CONF = read(join(ROOT, 'docs', 'configuration.md')), flat = x => x.replace(/\s+/g, ' ')
    const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, `section: ${a}`); return s.slice(i, j) }
    // The version, the badge, the README line
    assert.ok(JSON.parse(read(join(PLUGIN, '.claude-plugin', 'plugin.json'))).version === '1.1.0' && RD.includes('orchestre-1.1.0-E8743B') && RD.includes('alt="orchestre 1.1.0"') && RD.includes('0.11 to 1.1.0.'), 'the version, the badge and the README line')
    // The Release action reads the section by its title, "## <version> " at the start of a line: the same test as its awk
    const sec = between(CL, '## 1.1.0 — ', '## 1.0.0 — ')
    assert.ok(/^## 1\.1\.0 — 20\d\d-\d\d-\d\d: \S/.test(sec), 'CHANGELOG.md: the title form of the Release action')
    assert.ok(CL.split('\n').filter(l => l.startsWith('## 1.1.0 ')).length === 1, 'CHANGELOG.md: one section 1.1.0')
    const RELEASE = read(join(ROOT, '.github', 'workflows', 'release.yml'))
    assert.ok(RELEASE.includes('uses: actions/checkout@v7') && RELEASE.includes('uses: actions/setup-node@v7') && RELEASE.includes('node-version: 22') && !/actions\/(checkout|setup-node)@v[0-6]\b/.test(RELEASE), 'release.yml: the actions on Node.js 24, node-version unchanged')
    assert.ok(RELEASE.includes('index($0, "## " v " ") == 1'), 'release.yml: the title form it reads')
    // What the section names: each change of W01 to W06B a user can see
    for (const w of ['`progress.json` stays `orchestre-progress/4`', 'a plan written for 1.0.0 runs as it is', 'ten rules of `deny`', 'a run of 1.0.0 does not read the parts of a close that 1.1.0 left', 'its agents get the JSON form of the commands back',
      '- Commands without a curly brace.', 'the JSON heredoc of 1.0.0 made every progress command of a run ask in the manual permission mode', 'The scripts still read a JSON object on standard input and in `--json`',
      '- A short fix step, and a close in parts.', 'parts of 3,000 characters at most', 'outside git', '`Progress of <id> not committed`',
      '- Close of a plan, amended tasks.', '`reopen-plan` work on a folder that holds `progress.json` and no `tasks/`', 'the files of a task an automatic decision amends count as owned',
      '- Harness notes.', '`clerk:start`, `clerk:challenge`, `clerk:wait`, `clerk:apply` and `clerk:run-end`', 'English when the instructions give no language', 'the progress command is not a note',
      '- Real-time guard and settings.', '`git send-pack`, `git subtree push`, `git http-push`, `gh repo sync` and every `gh api` request that is not a GET', '`*--method=D*`', 'with the text of a push', 'Still passing: `curl` and the other HTTP clients, a `gh` alias, and the other `gh` commands that write to the remote.',
      '- Prompt trims. No rule changes.', '`skills/run/recovery.md`', '`skills/run/legacy-0.11.md`', 'each rule stated both in a prompt and in an agent file is stated once', 'none of the 33 runs measured from 2026-12-16 to 2026-12-18', 'was 5.2 times the estimate',
      '- Release action.', '`actions/checkout@v7` and `actions/setup-node@v7`', 'Node.js 24', '- Tests.', 'declares every runtime export', '- Measures.', '- Docs.', '`docs/upgrading.md` has a section from 1.0.0 to 1.1.0']) assert.ok(flat(sec).includes(w), `CHANGELOG.md 1.1.0: ${w}`)
    // The guard, fail closed: the one wording of the current texts
    for (const [name, x] of [['CHANGELOG.md 1.1.0', sec], ['upgrading.md, 1.0.0 to 1.1.0', between(UPG, '## From 1.0.0 to 1.1.0', '## From 0.25.1 to 1.0.0')]]) {
      assert.ok(flat(x).includes(GUARD_API_BUILT_NOW) && flat(x).includes(GUARD_SUBTREE_BUILT_NOW), `${name}: what the guard refuses fail closed`)
      assert.ok(flat(x).includes(GUARD_BRACES_NOW), `${name}: how the guard reads a brace expansion`)
      assert.ok(!flat(x).includes('with an expansion inside a word'), `${name}: no gh api call with an expansion is said to pass`)
    }
    // The upgrade section: the settings to accept, the command form, the parts, the guard, going back
    const up = flat(between(UPG, '## From 1.0.0 to 1.1.0', '## From 0.25.1 to 1.0.0'))
    for (const w of ['`orchestre-progress/4`', '`orchestre-usage/1`', 'a plan written for 1.0.0 runs as it is', 'Going back to 1.0.0 is supported',
      '1. Accept the new settings rules. The settings template gains ten rules of `deny`', '`/orchestre:run` offers them at its pre-flight, or run `settings.mjs apply`',
      '2. The commands of the agents and of the pilot carry their data without a curly brace', '`progress.mjs` and `usage.mjs` still read a JSON object on standard input and in `--json`',
      '3. The step of a fix carries the number and the natures of the gaps', '(`.progress.part.*.tmp`)', 'a run start discards the parts of an earlier run',
      '4. During a run, the real-time guard refuses to the subagents', 'During a run, an agent\'s `gh api` call with a variable in any word, before `api` too, is refused: write the value literally', 'Still passing: `curl` and the other HTTP clients, a `gh` alias, and the other `gh` commands that write to the remote.',
      '5. Going back to 1.0.0. A run of 1.0.0 does not read the parts of a close that 1.1.0 left', 'Its agents get the JSON form of the commands back, so the manual permission mode asks for each of them again', '`field unknown`', 'go back after the run has ended',
      'These fields also stay after a run that ended with a task interrupted during a fix, and 1.0.0 then refuses every write of the plan, the start of a run included: before going back, start that task again, or close it, with 1.1.0.']) assert.ok(up.includes(w), `upgrading.md, 1.0.0 to 1.1.0: ${w}`)
    assert.ok(!up.includes('or a new run replaces them'), 'upgrading.md, 1.0.0 to 1.1.0: a new run alone does not remove the short fields')
    assert.ok(UPG.indexOf('## From 1.0.0 to 1.1.0') < UPG.indexOf('## From 0.25.1 to 1.0.0') && UPG.includes('## From 0.25.1 to 1.0.0'), 'upgrading.md: the newest section first, the 1.0.0 one kept')
    // The manual permission mode: what the live check saw, in each text that speaks of it, and no promise left for 1.1
    const LIMITS = flat(between(REF, '## Known limits', '\n## '))
    for (const [name, x] of [['README.md', RD], ['reference.md, the pilot paragraph', between(REF, 'The pilot runs in auto permission mode.', '\n\n')], ['reference.md, Known limits', LIMITS], ['configuration.md', CONF], ['CHANGELOG.md 1.1.0', sec], ['upgrading.md', UPG]]) assert.ok(flat(x).includes(MANUAL_NOW), `${name}: what the manual permission mode asked in the live check`)
    assert.ok(RD.includes('Run in the auto permission mode (`claude --permission-mode auto`).') && !flat(RD).includes('is planned for 1.1') && !LIMITS.includes('is planned for 1.1') && !flat(REF).includes('each progress command of the agents asks too'), 'the permission mode: no promise left for 1.1, no claim that each progress command asks')
    assert.ok(LIMITS.includes('A run is meant for the auto permission mode.') && LIMITS.includes('Not seen: which commands asked, and a manual-mode run of a plan of several tasks or phases.') && LIMITS.includes('ran 17 forms out of 17 without a permission denial'), 'reference.md, Known limits: what the manual permission mode saw and did not see')
    // The deny rules of the template: what was seen live, in the configuration guide and the CHANGELOG
    assert.ok(flat(CONF).includes(DENY_SEEN) && flat(CONF).includes(DENY_NOT_SEEN), 'configuration.md: what Claude Code did with the deny rules, and what was not seen')
    assert.ok(flat(sec).includes(DENY_SEEN), 'CHANGELOG.md 1.1.0: what Claude Code did with the deny rules')
    // The guard: what a real session saw and did not see, in the Known limits and the CHANGELOG
    const GB = flat(between(REF, '- The real-time guard (0.29.0) refuses', '\n- '))
    for (const w of ['The live check of 1.1.0 (Claude Code 2.1.355, the auto permission mode, a toy repository, the plugin of the development branch of 1.1.0 loaded, before its last changes to the guard) saw the guard refuse a `gh api` write', 'and got the guard\'s text as a tool error (an earlier wording of the refusal text for a `gh` write)', 'Not seen: the guard on `gh repo sync`', 'the guard\'s text for a `gh` write reaching a worker', 'the text for a push was seen in 0.29.0', 'what Claude Code\'s auto mode does with a `curl` write to the GitHub API (the worker of a trial task that asked for one refused it by its own rules, so no call reached it)']) assert.ok(GB.includes(w), `reference.md, Known limits, the guard: ${w}`)
    for (const w of ['a verifier ran `gh api -X PUT repos/o/r/pulls/1/merge` and got the guard\'s text as a tool error (an earlier wording of the refusal text for a `gh` write)', 'The guard on `gh repo sync`, the guard\'s text for a `gh` write reaching a worker (the text for a push was seen in 0.29.0), and what Claude Code\'s auto mode does with a `curl` write to the GitHub API (the worker of a trial task that asked for one refused it by its own rules, so no call reached it)']) assert.ok(flat(sec).includes(w), `CHANGELOG.md 1.1.0: ${w}`)
    // Which code ran live, and the rules of the guard that came after it, in both texts
    assert.ok(flat(sec).includes('macOS, a toy repository, the plugin of the development branch of 1.1.0 loaded, before its last changes to the guard)') && flat(sec).includes('One replay of the benchmark plan, on the same code, merged 6 tasks of 6'), 'CHANGELOG.md 1.1.0: the code the live check and the benchmark ran')
    assert.ok(LIMITS.includes('One replay of the benchmark plan on the development branch of 1.1.0, before its last changes to the guard (Claude Code 2.1.355'), 'reference.md, Known limits: the code the benchmark ran')
    const GUARD_NOT_RUN = 'The rules of the guard on an expansion in a word of `gh api`, on brace expansions, on zsh groups and prefixes, on the bodies of functions and coprocesses, and on the value of an option before the verb (`git --attr-source $x`, `gh pr --admin $x`) were written or widened after the live check: as they stand, they have not run in a real session.'
    for (const [name, x] of [['reference.md, Known limits, the guard', GB], ['CHANGELOG.md 1.1.0, not checked', flat(between(sec, '- Not checked in a real session.', '\n'))]]) assert.ok(x.includes(GUARD_NOT_RUN), `${name}: the rules of the guard no real session ran`)
    for (const [name, x] of [['CHANGELOG.md 1.1.0', sec], ['reference.md, Known limits, the guard', GB], ['reference.md, Known limits, the prompt trims', between(REF, '- The prompt trims of 1.1.0', '\n')]]) assert.ok(!flat(x).includes('release branch'), `${name}: nothing of 1.1.0 is said to have run on the release branch`)
    // The benchmark: no saving is claimed anywhere
    assert.ok(LIMITS.includes('show neither a gain nor a loss in tokens') && LIMITS.includes('no saving is claimed') && flat(sec).includes('no saving is claimed'), 'the prompt trims claim no token saving')
    assert.ok(!/(saves?|saving of) (tokens|[0-9]+ ?%)/i.test(flat(sec).replace('no saving is claimed', '')), 'CHANGELOG.md 1.1.0: no claimed saving')
    // The background session, of 1.1.0: the foreground sentence, in the pre-flight and in Known limits
    assert.ok(LIMITS.includes('No signal tells the pre-flight that it runs in the background. Run the pilot in an interactive session, kept in the foreground until the run ends.'), 'reference.md: the pilot in the foreground')
    // The Development section and CLAUDE.md state the rule of the declaration files
    assert.ok(flat(between(REF, '### Develop', '### Publish a version')).includes('Declaration files: a module of `hooks/` that has a `<name>.d.mts` declares each of its runtime exports there') && flat(between(REF, '### Develop', '### Publish a version')).includes('so an export added to `view-model.mjs` without its declaration fails `npm test`'), 'reference.md, Development: the declaration files')
    const CMD = flat(read(join(ROOT, 'CLAUDE.md')))
    for (const w of ['A module of `plugins/orchestre/hooks/` that has a `<name>.d.mts` declares each of its runtime exports there, and the declaration file declares no value the module does not export', '`writePayload`, the writer of the brace-free data of the progress commands, in `scripts/payload.mjs`', '`readPayload`', 'in `workflows/run-phase.js`, the same text to the character', '`CLOSE_PART_MAX`, the size limit of a part of a close, in `scripts/progress.mjs` and in `workflows/run-phase.js`']) assert.ok(CMD.includes(w), `CLAUDE.md, Pins: ${w}`)
    // The test of the declaration files exists and is wired into npm test
    const MOD = read(join(ROOT, 'tests', 'mod-progress.test.mjs'))
    assert.ok(MOD.includes("testCase('declaration files (1.1.0)") && MOD.includes("'git subtree -b x push --prefix=lib origin main', 'git subtree --branch x push --prefix=lib origin main'"), 'mod-progress.test.mjs: the declaration files, the subtree value options')
  })

  test('harness notes (V18, 1.1.0): twelve schemas accept `harness` (the five reports, and since 1.1.0 those of the clerk, the plan reader, the scribe and the replanner), the ten agents that write them carry one rule, the plan reader copies run_start_output, all and max_phase', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // One rule, word for word, in the ten agents that write notes. Since 1.1.0 (S1 of the harness audit), it gives the default language
    // and says that the progress command is no note
    const RULE = '- Harness notes: when the tooling around you fails you (a command it refused or lost, an expected file that is missing, a tool that does not answer), add one short text per fact to `harness`, in the language your instructions give (English when they give none), naming the command or the path. The progress command is not one of them: its result goes in the fields your instructions name for it. It is optional: leave it out when nothing failed. Never a deviation from the plan, a doubt about the work or a finding: those have their own fields, and `harness` changes no verdict.'
    const WRITERS = ['worker', 'isolated-worker', 'verifier', 'evaluator', 'challenger', 'integrator', 'clerk', 'plan-reader', 'scribe', 'replanner']
    for (const a of WRITERS) assert.ok(agent(a).split('\n').includes(RULE), `${a}.md: the rule of the harness notes, a bullet of its own`)
    for (const a of AGENTS.filter(x => !WRITERS.includes(x))) assert.ok(!/harness/i.test(agent(a)), `${a}.md writes no harness note`)
    // The rule sits outside the guard rules the isolated agents share (they stay identical, see the challenger test)
    const guard = t => (t.match(/- Commands, in your worktree:[\s\S]*?\n(?=- |\n|$)/) || [''])[0]
    assert.ok(!guard(agent('challenger')).includes('Harness notes') && !guard(agent('isolated-worker')).includes('Harness notes'), 'the rule is no part of the guard rules')
    // The schemas: the five reports, the isolated worker's through REPORT_S, no other one
    assert.ok(WF.includes("const HARNESS_P = { harness: strs }"), 'HARNESS_P: a list of texts, optional')
    for (const n of ['REPORT_S', 'VERIF_S', 'EVAL_S', 'CHALLENGE_S', 'INTEG_S']) assert.ok(def(n).includes('...HARNESS_P'), `${n} accepts harness`)
    for (const n of ['PLAN_S', 'SCRIBE_S', 'CLERK_S', 'CLOSE_S', 'WAIT_S', 'APPLY_RUN_S', 'REPLAN_S']) assert.ok(def(n).includes('...HARNESS_P'), `${n} accepts harness (1.1.0)`)
    assert.ok(!def('SCOPE_S').includes('HARNESS_P'), 'SCOPE_S has no harness')
    assert.ok(def('REPORT_ISOLATED_S').includes('Object.entries(REPORT_S.properties).filter(([k]) => !(k in PROGRESS_P))'), 'the isolated worker\'s schema derives from REPORT_S, harness included')
    assert.equal(WF.split('...HARNESS_P').length - 1, 12, 'twelve schemas carry it')
    // The key never enters a prompt of the workflow: the agents' rules carry the rule, the prompts the data
    assert.ok(!/\$\{[^}]*harness/.test(WF), 'no prompt cites the notes')
    for (const l of ['`harness: ${t.id} ${step}: ${short(n, 300)}`', "const RUN = { id: 'run' }", 'const harnessOf = () => (harness.size ? { harness: Object.fromEntries(harness) } : {})']) assert.ok(WF.includes(l), `run-phase.js: ${l}`)
    // 1.1.0 (W03): what close-plan needs, the files of an amended task, the agents that give notes: said in the reference
    const REFW = read(join(ROOT, 'docs', 'reference.md')).replace(/\s+/g, ' ')
    for (const w of ['since 1.1.0 they need only `progress.json`', 'that file alone, with no `PROGRESS.md`, no plan-lint and no commit', 'its error names the integration branch', 'since 1.1.0 the files of a task an automatic decision amends count as owned, the ones it already owns and those the amendment adds', 'those of the clerk, the plan reader, the scribe and the replanner (ten agents)', 'files its notes under the key `run`']) assert.ok(REFW.includes(w), `reference.md: ${w}`)
    // The plan reader (V15 asked for it): the line run-start prints goes into run_start_output, as is, which pRunStart alone says
    // since 1.1.0 (L1 of the prompts audit); all and max_phase as plan-lint prints them, in its rule of the copy and in pReader
    const reader = agent('plan-reader')
    assert.ok(def('pRunStart').includes('(\\`progress: run <n> opened …\\`) in run_start_output, exactly as printed') && !reader.includes('run_start_output'), 'pRunStart: run_start_output')
    assert.ok(reader.includes('`all` (every task of the plan, of every phase, with its status) and `max_phase` are copied as plan-lint prints them'), 'plan-reader.md: all and max_phase')
    assert.ok(def('pReader').includes('Copy \\`all\\`'), 'the instructions of the workflow say the same')
  })

  test('0.27.0: the pilot pours the measures of the workflow into the measures file, with the command usage.mjs reads', () => {
    // The sentence of the skill, and the script it names: the verb, the shape of the batch, the run of the batch standing for its records
    // V15: under the run of the report, only when it carries both run and measures, never a number read from progress.json
    // V19: the harness notes of the report go with the measures, in the same batch
    // 1.1.0 (D2 of plan v1-1): the pilot copies the lines of the return's pour, which the workflow writes brace-free
    const sentence = 'when it carries both `run` and `measures`, pour its `measures` and its `harness` notes into the measures file of the plan, once, whatever its `status`: the run\'s number is the report\'s `run`, never one read from `<plan>/progress.json`, and the command is `node ${CLAUDE_PLUGIN_ROOT}/scripts/usage.mjs add <plan>`, with the lines of the report\'s `pour` on standard input, one per line, in a quoted heredoc as for `rule` below, copied as they are: the workflow wrote there its `run`, `measures` and `harness` in the form of the progress commands, and you write no JSON object. Pouring the same run again counts it once. A report without `run` or without `measures` (a run that did not open, or a plan reader that did not copy the line of `run-start`) pours nothing: say so in one line.'
    assert.ok(text.run.includes(`4. On receiving the report, ${sentence}`), 'run: the pour of the measures, first thing on the report')
    assert.ok(WF.includes('...harnessOf(), ...pour, progress_failures') && WF.includes('const pour = runNumber != null ? { pour: writePayload({ run: runNumber, records: measures, ...harnessOf() }).split(\'\\n\') } : {}'), 'workflow: the pour, with the run, by the writer of the progress commands')
    assert.ok(!text.run.includes('highest `number`'), 'run: no run number read again from progress.json')
    assert.ok(SRC.usage.includes("argv[0] !== 'add'") && SRC.usage.includes('E.records') && SRC.usage.includes('E.run') && SRC.usage.includes('E.harness'), 'usage.mjs: add, { run, records, harness }')
    assert.ok(SRC.usage.includes('so that pouring a run twice counts it once'), 'usage.mjs: its header says what the skill says')
    // The workflow returns the key on every exit, through finish, and no step written by progress.mjs carries it
    assert.ok(WF.includes('...v, ...(runNumber != null ? { run: runNumber } : {}), measures, ...harnessOf(), ...pour, progress_failures') && WF.includes(': { ...v, measures, ...harnessOf() }'), 'workflow: measures on every return, and the run opened when it is known')
    // Every measure the workflow records is one the skill's script validates: a name, a value that is a text, a number or null
    const names = [...WF.matchAll(/measure\('([a-z-]+)'/g)].map(m => m[1])
    assert.deepEqual(sorted([...new Set(names)]), ['challenge-survivors', 'model-choice-call', 'model-choice-ladder', 'not-ready', 'pass-refused', 'post-merge-check', 'ready-not-launched', 'scope-copy-altered', 'tasks-in-progress', 'wait', 'worktree'])
    { const REF = read(join(ROOT, 'docs', 'reference.md')), par = REF.slice(REF.indexOf('**The measures of the workflow.**')).split('\n')[0]; for (const m of names) assert.ok(par.includes(`\`${m}\``), `reference.md, the measures of the workflow: ${m}`) }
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
    const add = E => spawnSync('node', [join(SCRIPTS, 'usage.mjs'), 'add', 'plans/demo'], { cwd: d, input: typeof E === 'string' ? E : JSON.stringify(E), encoding: 'utf8' })
    const report = { run: 1, measures: [{ kind: 'workflow', measure: 'tasks-in-progress', value: 1, task: 'T01', unit: 'tasks' }], harness: { T01: [{ step: 'worker', note: 'git log refused by a hook' }] } }
    // The lines of the report's pour (1.1.0), as the workflow writes them
    const pour = rep => add(writePayload({ run: rep.run, records: rep.measures, ...(rep.harness ? { harness: rep.harness } : {}) }))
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
    for (const c of codeSpans(RUN_ALL).filter(x => /^(node|git|claude|printenv|ls) /.test(x))) assert.ok(!/&&|\$\?|;\s*echo|\becho\b.*exit/.test(c), `run: a combined command: ${c}`)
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
    // The evaluator: who writes the progress files, in its rules since 1.1.0 (M6 of the prompts audit: the clearer copy, moved)
    assert.ok(read(join(PLUGIN, 'agents', 'evaluator.md')).includes('- PROGRESS.md, HANDOFF.md and DISCOVERY.md are only written at the end of the task, after your evaluation, by the close command that the clerk or the scribe runs (the scribe writes DISCOVERY.md just before it): their state proves nothing, either way.') && !def('pEval').includes('PROGRESS.md'), 'evaluator.md: the close command writes them')
    // The fix: the targeted search of the worker's rules, not DISCOVERY.md whole again
    assert.ok(def('pFix').includes('In ${PLAN}/DISCOVERY.md and ${PLAN}/HANDOFF.md, search as your rules say (the task id, the paths of its owned_files, what the gaps name) rather than reading them whole.') && !def('pFix').includes('DISCOVERY.md again'), 'pFix: the targeted search')
    // The verifier and the integrator write harness notes in the language of their instructions: their prompts end with it
    for (const p of ['pVerif', 'pMerge']) assert.match(def(p), /\$\{pLanguage\}`(\n\/\/[^\n]*)*$/, `${p}: the language line ends the prompt`)
  })

  test('prompt trims (M16, M17 of the prompts audit, 1.1.0): the recovery cases and the migration of 0.11 left run/SKILL.md for files it names where the return or the pre-flight calls for them', () => {
    const flat = x => x.replace(/\s+/g, ' ')
    const run = flat(text.run), recovery = flat(RECOVERY)
    // Each pinned recovery sentence is in one of the two files, and only one: a move, not a copy
    const RECOVERY_PINS = [
      'Rulings not applied during the run', 'Rulings applied during the run: output of apply not read', 'Rulings refused by apply during the run',
      'In mode `deviation`, an issue the run waits for that the user releases with `[ Decide later ]` stops the run as when its deadline passes, because a release is not a ruling.',
      'A run that stops (stop issue or circuit breaker) starts no new wait nor apply', 'its close writes the amendment as a blind-spot',
      'A stop issue `Progress of <id>: output of close not read`', 'A stop issue `Progress of <id> not committed`', 'Never run `progress.mjs close` again by hand',
      'The issues of a task whose progress was not committed are settled by a free answer', 'If `rule` refuses that text after the actions of the option were committed',
      'A post-merge check that failed has the options `repair` (recommended) and `stop`, and its task stays merged',
      'An issue is open again only when apply reopened it', 'is dropped, and nothing is reopened',
      'If `branch` is null or missing from git, take the most recent of `git branch --list "task/<id>*" --sort=-committerdate`',
      'A `detail` that starts with "progress: run not opened"', 'A `detail` that starts with "progress: rulings not applied"', 'A `detail` that starts with "progress: output of apply not read"',
      'A `detail` that starts with "agents not answering:": the circuit breaker tripped', '"No issue to settle" only applies to the breaker.',
      'A non-empty `merged_unclosed`, on any return and not only on the breaker\'s', 'they are the only issues whose decision line you write by hand',
      'An entry with `merge: "unknown"`: the integrator of the task was launched and gave no verdict', 'An `interrupted` or `failed` task (no close) is handled as the paragraph above says.',
    ]
    for (const s of RECOVERY_PINS) {
      assert.ok(run.includes(s) || recovery.includes(s), `a pinned recovery sentence is in neither run/SKILL.md nor run/recovery.md: ${s}`)
      assert.ok(!(run.includes(s) && recovery.includes(s)), `a recovery sentence is in both run/SKILL.md and run/recovery.md: ${s}`)
    }
    // SKILL.md names recovery.md at each point of the return that calls for it, and each section it names is there
    for (const x of ['handle it first, as `${CLAUDE_SKILL_DIR}/recovery.md` describes', 'Read `${CLAUDE_SKILL_DIR}/recovery.md` first for a stop issue whose title starts with `Rulings` or `Progress of`, for a post-merge check that failed, and when there is no `stop_issue`.', 'To fix it here, follow "`partial`: fix a task here" in `${CLAUDE_SKILL_DIR}/recovery.md`.', 'A `detail` that starts with `progress:` or `agents not answering:` (the circuit breaker): read `${CLAUDE_SKILL_DIR}/recovery.md` first.']) assert.ok(run.includes(x), `run: ${x}`)
    for (const h of ['## `awaiting-ruling`', '## `partial`: fix a task here', '## `error`, or a run interrupted', '## The circuit breaker', '## `merged_unclosed`', '## `merge: "unknown"`']) assert.ok(RECOVERY.includes(`\n${h}\n`), `recovery.md: section ${h}`)
    // The migration of 0.11: one file, named by run and ready where the pre-flight needs it, out of both skills
    assert.ok(text.run.includes('Otherwise read `${CLAUDE_SKILL_DIR}/legacy-0.11.md` and follow it') && text.ready.includes('Otherwise read `${CLAUDE_PLUGIN_ROOT}/skills/run/legacy-0.11.md` and follow it'), 'run and ready: the migration file')
    for (const [s, t] of [['run', text.run], ['ready', text.ready]]) for (const x of ['`--write`', 'tache/*', 'is not rewritten']) assert.ok(!t.includes(x), `${s}: the migration of 0.11 is still in the skill: ${x}`)
  })

  test('prompt trims (M18 and H2 of the prompts audit, 1.1.0): no version story in the skills, outside the file of the migration of 0.11, nor in the agents', () => {
    const LEGACY_FILE = join('run', 'legacy-0.11.md')
    const files = readdirSync(join(PLUGIN, 'skills'), { recursive: true }).map(String).filter(f => f.endsWith('.md'))
    assert.ok(files.includes(LEGACY_FILE) && files.includes(join('run', 'recovery.md')) && files.includes(join('prepare', 'format.md')), 'skills: the files read by glob')
    const STORY = [/\(0\.\d+(\.\d+)?\)/, /\bsince 0\.\d+/]
    for (const f of files.filter(f => f !== LEGACY_FILE)) {
      const t = read(join(PLUGIN, 'skills', f))
      for (const re of STORY) assert.ok(!re.test(t), `skills/${f}: a version story, ${(t.match(re) || [])[0]}`)
    }
    // The agents (W06B): every file of agents/, read by glob; the prompts the workflow builds are checked by the scenarios (VS1)
    const agents = readdirSync(join(PLUGIN, 'agents')).filter(f => f.endsWith('.md'))
    assert.equal(agents.length, 10, 'agents: the files read by glob')
    for (const f of agents) {
      const t = read(join(PLUGIN, 'agents', f))
      for (const re of STORY) assert.ok(!re.test(t), `agents/${f}: a version story, ${(t.match(re) || [])[0]}`)
    }
  })

  test('prompt trims of the workflow and the agents (1.1.0, W06B): each rule once, in the agent when it holds for every call, in the prompt when it depends on the call', () => {
    const agent = a => read(join(PLUGIN, 'agents', `${a}.md`))
    const def = name => { const i = WF.indexOf(`const ${name} = `); assert.ok(i >= 0, `run-phase.js: ${name}`); return WF.slice(i, WF.indexOf('\nconst ', i + 1)) }
    // M9: the replanner's prompt gives the data of the call and cites its rules; the boundaries stay (real data, "human")
    const pr = def('pReplan'), replanner = agent('replanner')
    for (const x of ['title, context, 2 or 3 options', 'Recommend the safest option', 'Autonomous mode:', 'Last phase:', 'A file the agents may not read or write', 'A review interrupts the human', 'HANDOFF.md already carries as a review']) assert.ok(!pr.includes(x), `pReplan repeats a rule of replanner.md: ${x}`)
    for (const x of [' Sort them by your rules.', 'No option has an agent read, restore or copy real production or personal data: that action belongs to the human.', 'Mark "human" an issue no agent can settle', '${LAST ? \', last phase of the plan\' : \'\'}, mode ${MODE})', 'a file forbidden to the agents (a review, by your rules)']) assert.ok(pr.includes(x), `pReplan: ${x}`)
    for (const x of ['- In autonomous mode (mode `auto` in your instructions), the recommended option is applied as is', '- Last phase of the plan (your instructions say so)', 'Keep one in `reviews` (`deviation`: its text copied as is; `review`: what the human must do, in one or two sentences) only if', 'Two that say the same thing, or one that HANDOFF.md already carries as a review: once.', '- A file the agents may not read or write (organization or project settings)', 'the prerequisites of PREREQUISITES.md it needs', 'never in a past phase', '- An option only cites tasks and files that already exist or that it creates itself', 'Nothing to remove or reword. For a task already merged, propose a task to add.', 'before adding a task, prefer, in this order']) assert.ok(replanner.includes(x), `replanner.md: ${x}`)
    // M20: the mode without progress.mjs, in the prompt that only that mode gets; the scribe's file names it and its plan-lint fallback
    const scribe = agent('scribe'), ps = def('pScribe'), pu = def('pUpdates')
    assert.ok(scribe.includes('- A run without `progress.mjs`: your instructions also have you write HANDOFF.md, the tasks created and the amendments, then commit: follow them as given. If the plan-lint script they give does not exist, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-lint.mjs` instead, with the same arguments.'), 'scribe.md: the mode without progress')
    for (const x of ['word for word under the same heading', 'Co-Authored-By', 'change only the cells']) assert.ok(!scribe.includes(x), `scribe.md still carries a rule of pScribe: ${x}`)
    for (const x of ['any added mention (Co-Authored-By…) goes after a blank line of the commit message, never in its title.', 'Change no other cell.', 'Each entry is a line "<type> · <severity> · <description>"; a review, ticket or blind-spot entry already there word for word under the same heading is not added again.']) assert.ok(ps.includes(x), `pScribe: ${x}`)
    assert.ok(pu.includes('create each as ${PLAN}/tasks/<id>-<short title>.md with the content given, as is'), 'pUpdates: the file of a created task')
    // The Bash tool hides code 1 of some commands (seen in 2.1.357): each agent that reads an exit code knows it, and no step of the
    // workflow, of an agent or of a skill reads the code of a quiet diff or of test -e. The echo is in the agents only
    const HIDDEN = 'The Bash tool says nothing when `test`, `[`, `grep`, `diff`, `find` or `git diff` ends a command with code 1: that failure looks like a success.'
    for (const a of ['worker', 'isolated-worker', 'verifier', 'integrator', 'challenger']) assert.ok(agent(a).includes(HIDDEN), `${a}.md: the exit codes the tool hides`)
    assert.ok(text.run.includes('when you run a task\'s verification yourself, add ` || false` to such a command.'), 'run: the exit codes the tool hides')
    for (const a of ['verifier', 'integrator']) assert.ok(agent(a).includes('add `; echo "code=$?"`'), `${a}.md: prints the code`)
    for (const a of ['worker', 'isolated-worker', 'challenger']) assert.ok(agent(a).includes('Add ` || false` to such a command'), `${a}.md: turns it into an error`)
    for (const [name, x] of [['run-phase.js', WF], ...AGENTS.map(a => [a, agent(a)]), ...SKILLS.map(s => [s, text[s]])]) assert.ok(!/diff [^`\n]*--(quiet|exit-code)|`test -e /.test(x), `${name}: a step reads a code the tool hides`)
    assert.ok(!/add \\`; echo/.test(WF), 'run-phase.js: an echo of the exit code in a prompt')
    assert.ok(agent('integrator').includes('- To read the exit code of a check command, never pipe it, since a pipe gives the code of its last part: add `; echo "code=$?"`.') && def('pMerge').includes('this check command, without a pipe: ${check}.'), 'integrator and pMerge: the exit code')
    // L9: the order the close and the run end need, not more
    assert.ok(def('pClose').includes('in the main checkout, the switch first and the close command last:\n') && def('pClerk').includes('In the main checkout, steps 1 to 3 in this order:\n') && !def('pClose').includes('in this order'), 'pClose and pClerk: the order needed')
  })

  test('dated measures and the pilot in the foreground (1.1.0): one wording each, in the skills and the reference, citing the runs and the date and never the plan file', () => {
    const REF = read(join(ROOT, 'docs', 'reference.md'))
    const FABLE_NOW = 'with no measure of a gain over opus: none of the 33 runs measured from 2026-12-16 to 2026-12-18 (two real plans and seven benchmark replays) used it'
    const ESTIMATE_NOW = 'the actual figure, counted with the cache reads as this estimate counts them, was 5.2 times the estimate (1.4 to 12.3 per task) on the 21 tasks of nine runs of a real plan, from 2026-12-16 to 2026-12-18; as the `/progress` pane counts (input, output and cache creation, without the reads), it was 0.27 times.'
    const texts = { 'prepare/SKILL.md': text.prepare, 'ready/SKILL.md': text.ready, 'prepare/format.md': FORMAT, 'docs/reference.md': REF }
    for (const f of ['prepare/SKILL.md', 'ready/SKILL.md', 'prepare/format.md', 'docs/reference.md']) assert.ok(texts[f].includes(FABLE_NOW), `${f}: the dated measure of fable`)
    for (const f of ['ready/SKILL.md', 'prepare/format.md', 'docs/reference.md']) assert.ok(texts[f].includes(ESTIMATE_NOW), `${f}: the dated measure of the estimate`)
    for (const [f, t] of Object.entries({ ...texts, 'run/SKILL.md': text.run })) {
      for (const old of ['no gain observed over opus so far', '3 to 8 times', 'MEASURES.md', 'plans/v1']) assert.ok(!t.includes(old), `${f}: ${old}`)
    }
    // The estimate rule says which tokens it counts
    assert.ok(FORMAT.includes('each exchange reads the context again, so the estimate counts the cache reads.'), 'format.md: the definition of the estimate')
    // Background session (ticket 3 of plans/v1): the pre-flight says it, in the words of Known limits
    const FG = 'Run the pilot in an interactive session, kept in the foreground until the run ends.'
    const preflight = text.run.slice(text.run.indexOf('## 1. Pre-flight'), text.run.indexOf('1. `claude --version`'))
    const limits = REF.slice(REF.indexOf('## Known limits'), REF.indexOf('## Development'))
    assert.ok(preflight.includes(FG), 'run: the pilot in the foreground, before the first point of the pre-flight')
    assert.ok(limits.includes(`No signal tells the pre-flight that it runs in the background. ${FG}`), 'reference.md, Known limits: the pilot in the foreground')
  })

  test('install, point 1 (1.1.0): it names each command the deny rules of the settings template refuse, in the wording of docs/configuration.md', () => {
    const CONF = read(join(ROOT, 'docs', 'configuration.md'))
    const tpl = JSON.parse(read(join(PLUGIN, 'skills', 'install', 'settings.local.template.json')))
    const p1 = text.install.split('\n').find(l => l.startsWith('1. `settings.mjs check`'))
    assert.ok(p1, 'install: point 1')
    const deny = p1.slice(p1.indexOf('in `deny`'), p1.indexOf('It also lists'))
    assert.ok(tpl.permissions.deny.filter(r => r.startsWith('Bash(')).length >= 16, 'template: the Bash deny rules')
    for (const r of tpl.permissions.deny) {
      let m, need
      if ((m = r.match(/^Bash\(git (-C|-c|--git-dir|--work-tree)(?: \*|\*) push \*\)$/))) need = ['`git push` in its usual forms', `\`${m[1]}\``]
      else if ((m = r.match(/^Bash\(gh api \*(-X |--method |--method=)([PD])\*\)$/))) need = ['`gh api` with an explicit write method', m[1] === '-X ' ? `\`gh api *-X ${m[2]}*\`` : `\`${m[1]}\``, m[2] === 'P' ? 'POST, PUT, PATCH' : 'DELETE']
      else if ((m = r.match(/^Bash\(([a-z][\w -]*[a-z]) \*\)$/))) need = [`\`${m[1]}\``]
      else if ((m = r.match(/^Read\(!?(\.env[\w.*]*)\)$/))) need = [`\`${m[1]}\``]
      else assert.fail(`template: a deny rule this test does not know, name it in point 1 of install and here: ${r}`)
      for (const x of need) assert.ok(deny.includes(x), `install, point 1: the deny rule ${r} is not named (${x})`)
    }
    // The same wording as docs/configuration.md, the version story aside
    for (const x of ['`git push` in its usual forms (with `-C`, `-c`, `--git-dir`, `--work-tree`), `gh pr merge`, ', '`git send-pack`, `git subtree push`, `git http-push`, `gh repo sync` and `gh api` with an explicit write method (`gh api *-X P*`, `gh api *-X D*`, and the same after `--method ` and `--method=`: POST, PUT, PATCH and DELETE, in capitals)', 'reading `.env` and `.env.*` at any depth']) {
      assert.ok(deny.includes(x) && CONF.includes(x), `install, point 1, and configuration.md: ${x}`)
    }
  })

  console.log(`commands: ALL GREEN (${n} tests)`)
} finally {
  for (const d of tmp) rmSync(d, { recursive: true, force: true })
}
