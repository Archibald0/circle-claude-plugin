#!/usr/bin/env node
// plan-lint (orchestre plugin 0.12.0): validates a plan folder and compiles it to JSON. Node 18 or later, no dependencies.
// Usage: node <plugin root>/scripts/plan-lint.mjs <plan-dir> [--json | --reader] [--phase N] [--integration <branch>] [--base <branch>]
//        node <plugin root>/scripts/plan-lint.mjs --used-prefixes [<plans folder>]
//        node <plugin root>/scripts/plan-lint.mjs <plan-dir> --scope <task id> --branch <branch> --integration <branch>
// With --integration, a task whose merge commit "task <id>: " is on the integration branch, and not on the base branch
// (--base, else main, else master), counts as merged: git is the source of truth. The base excludes merges of earlier plans
// already in main. Commits "tâche <id> : " of orchestre 0.11 and earlier count too: git history is never rewritten.
// A task "cancelled" in PROGRESS.md counts as done: it blocks neither its phase nor the tasks that depend on it.
// PREREQUISITES.md (optional): what the plan expects from a human or the environment. A task lists its own in "prerequisites";
// while one of them is "open", the task waits (open_prerequisites) and the rest of the phase can run. Under the table, a
// section "## <ID> · how" lists the steps of a manual action or an environment (0.17.0): "how" in the JSON, a warning
// when an open one that blocks a task has none.
// Warnings (block nothing): compound verification or setup commands, which an agent isolated in a worktree would be refused
// by Claude Code's isolation guard; shared setup resource that no task declares; remaining task without model or
// model_reason. A model outside MODELS is an error; the choice itself is never judged. An effort outside EFFORTS is an
// error, and `max` on a remaining task a warning (0.25.0).
// Fable: orchestre.config.json says whether the user allows it ("fable": true or false, asked by /orchestre:prepare).
// A remaining task on fable, or an escalation that contains it: error with fable: false, warning without the setting.
// orchestre.config.json (optional): setup, a list of commands; shared_setup, { resource: [commands] }; language, the language
// of the free text written during a run ("en" by default); ruling_wait_minutes (0.21.0), an integer from 0 to 60, how long
// a task held by an open issue waits for its ruling (15 by default, 0: never).
// A plan in the French format of orchestre 0.11 and earlier (taches/, SUIVI.md, French keys) is refused: scripts/migrate.mjs
// converts it once.
// Task ids across plans (0.18.0): the branches task/<id> belong to the repository, not to a plan. With --integration, a plan
// that has never run is refused while a branch task/<id> of one of its ids already exists: its worker would take that
// branch back and build on the work of another plan; the error names the plan that holds the id, in the folders next to
// this one or committed on a local branch plan/* (where a plan lives until its pull request is merged). "used_prefixes": the
// prefixes of the plans next to this one and of the branches task/*. Usage without a plan: plan-lint.mjs --used-prefixes
// [<plans folder>], which also reads the branches plan/*, for /orchestre:prepare, which gives a new plan a free prefix.
// --reader (0.18.1): the JSON of the workflow orchestre:run-phase, and nothing else: ok, errors, the tasks of the phase with
// the fields the workflow reads, all, max_phase, and "digest", a fingerprint of these fields (planDigest). The plan-reader,
// an agent, retypes this JSON; the workflow computes the fingerprint again on its copy and reads the plan a second time,
// then stops, when they differ. 0.22.0: the key `challenge: true` of a task (boolean, absent means false) is in the view, and in the
// digest, only when true: a plan without it keeps its digest. --json does not change, but for "challenge: true" on a task: /orchestre:ready, /orchestre:run and /orchestre:prepare read it.
// overlaps (0.20.0, --json only): [{ a, b, files }], the pairs of tasks of one phase that can run together and share files (the
// error "<a> and <b> can run together and share files"), with the owned_files entries that overlap.
// --scope (0.19.0): the scope check of a task branch, read-only. It reads `git diff --name-status <integration>...<branch>` (the
// changes of the branch since it left the integration branch: a merge of the integration branch into it adds nothing) and prints
// one line of JSON: task, branch, files (every path touched, both sides of a rename), outside (the files outside the task's
// owned_files: an entry with "*" is matched like the overlap check, by the text before the "*"; an entry without owns its path
// and what is under it as a directory, so "docs/sc.md" does not own "docs/sc.md.bak"; an entry with nothing before its "*", such
// as "*.md", owns nothing: the check reports too much rather than hide a file), tests_removed (test files deleted or
// renamed: a path that contains "test" or "spec", "__tests__" included), skips_added (lines added that carry a marker of a
// skipped test: file, line, marker) and digest
// (scopeDigest, FNV-1a as for --reader). Gaps are not an error: exit code 0, 2 for an invalid call. Whether a removed test is
// legitimate is the evaluator's call.
import { readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs'
import { join, dirname, resolve, relative, basename, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const MIGRATE = join(dirname(fileURLToPath(import.meta.url)), 'migrate.mjs')
const argv = process.argv.slice(2)
if (argv[0] === '--used-prefixes') {
  const plansDir = argv[1] || 'plans'
  const others = [...folderPlans(plansDir, null), ...branchPlans(plansDir, null, null)]
  const branches = taskBranchIds()
  const byPlan = new Map()
  for (const o of others) byPlan.set(o.where, [...new Set([...(byPlan.get(o.where) || []), prefixOf(o.id)])].sort())
  console.log(JSON.stringify({ used_prefixes: [...new Set([...others.map(o => prefixOf(o.id)), ...branches.map(prefixOf)])].filter(Boolean).sort(), plans: [...byPlan].map(([plan, prefixes]) => ({ plan, prefixes })), task_branches: [...new Set(branches)].sort() }))
  process.exit(0)
}
const dir = argv.find((a, i) => !a.startsWith('--') && !['--phase', '--integration', '--base', '--scope', '--branch'].includes(argv[i - 1]))
const ii = argv.indexOf('--integration')
const integ = ii >= 0 ? argv[ii + 1] : null
const bi = argv.indexOf('--base')
const baseArg = bi >= 0 ? argv[bi + 1] : null
const si = argv.indexOf('--scope')
const scopeId = si >= 0 ? argv[si + 1] ?? '' : null
const bri = argv.indexOf('--branch')
const branchArg = bri >= 0 ? argv[bri + 1] : null
const asJson = argv.includes('--json')
const asReader = argv.includes('--reader')
const pi = argv.indexOf('--phase')
const phaseF = pi >= 0 ? Number(argv[pi + 1]) : null
if (!dir) { console.error('usage: plan-lint <plan-dir> [--json | --reader] [--phase N] [--integration <branch>] [--base <branch>] | plan-lint <plan-dir> --scope <task id> --branch <branch> --integration <branch> | plan-lint --used-prefixes [<plans folder>]'); process.exit(2) }
// A branch name never starts with "-": git would read it as an option (--output=… would write a file)
for (const [name, b] of [['integration', integ], ['base', baseArg]]) if (b != null && (!b || b.startsWith('-'))) { console.error(`invalid ${name} branch: ${b}`); process.exit(2) }
if (!existsSync(join(dir, 'tasks'))) {
  if (existsSync(join(dir, 'taches'))) console.error(`plan in the French format of orchestre 0.11 and earlier (taches/): migrate it first with node "${MIGRATE}" ${dir}`)
  else console.error(`task folder not found: ${join(dir, 'tasks')}`)
  process.exit(2)
}

const arr = x => (Array.isArray(x) ? x : x ? [x] : [])
// Compound command: chaining or subcommand, cd/export/assignment first, code evaluated inline by an interpreter,
// script by absolute path. Quoted text does not count, except a substitution inside double quotes; "\;" neither.
const withoutQuotes = c => c.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, '""')
const withoutSingleQuotes = c => c.replace(/'[^']*'/g, "''")
const INTERPRETERS = 'node|nodejs|deno|bun|tsx|ts-node|python[0-9.]*|ruby|perl|php|bash|sh|zsh|pwsh|powershell'
const INLINE = new RegExp(`(^|[\\s/])(${INTERPRETERS})\\s+(?:-{1,2}[\\w-]+\\s+)*(-e|-c|-p|-r|--eval|--print|-Command)\\s+["'\`]`)
function compound(c) {
  const s = String(c), bare = withoutQuotes(s).replace(/\\;/g, ''), reasons = []
  if (/&&|\|\||;|\|/.test(bare) || /\$\(|`|<\(/.test(withoutSingleQuotes(s))) reasons.push('chaining or subcommand')
  if (/^\s*(cd|export)\s/.test(s) || /^\s*[A-Za-z_][A-Za-z0-9_]*=\S*\s/.test(s)) reasons.push('cd, export or assignment first')
  if (INLINE.test(s) || /(^|\s)deno\s+eval\s/.test(s)) reasons.push('code evaluated inline')
  if (/(^|\s)\/[^\s'"]+\.(sh|bash|mjs|cjs|js|ts|py|rb|php|pl)(\s|$)/.test(withoutQuotes(s))) reasons.push('script by absolute path')
  return reasons
}
// Fixed part of an owned_files entry: what comes before a comment ("#") and before the first "*"
const root = p => p.split('#')[0].trim().replace(/\*.*$/, '')
const short = c => (String(c).length > 100 ? String(c).slice(0, 99) + '…' : String(c))
const done = s => s === 'merged' || s === 'cancelled'
// Models of a task: /orchestre:prepare picks haiku, sonnet or opus; fable only on the tasks the user designates
const MODELS = ['haiku', 'sonnet', 'opus', 'fable']
// Frontmatter text field: an empty value ("model:") reads as an empty list, hence as absent
const fmText = x => (typeof x === 'string' && x.trim() ? x.trim() : null)
// Model of a task: absent (nothing, or an empty value), valid, or rejected by an error
const modelState = x => (fmText(x) === null && (x === undefined || typeof x === 'string' || (Array.isArray(x) && !x.length)) ? 'absent' : MODELS.includes(fmText(x)) ? 'valid' : 'rejected')
// Efforts of a task (0.25.0): a value outside EFFORTS is an error; `max` is accepted with a warning; absent stays valid
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const effortState = x => (fmText(x) === null && (x === undefined || typeof x === 'string' || (Array.isArray(x) && !x.length)) ? 'absent' : EFFORTS.includes(fmText(x)) ? 'valid' : 'rejected')
// Key `challenge` of a task (0.22.0): true or false, absent (nothing, or an empty value) means false
const challengeState = x => (x === undefined || (Array.isArray(x) && !x.length) ? 'absent' : x === 'true' ? 'true' : x === 'false' ? 'false' : 'rejected')
const challenged = t => challengeState(t.challenge) === 'true'
// French names of orchestre 0.11 and earlier: read silently, they would be ignored (a dependency, a branch), hence an error
const FRENCH_TASK_KEYS = { titre: 'title', modele: 'model', raison_modele: 'model_reason', depend_de: 'depends_on', lot_parallele: 'parallel_batch', fichiers_possedes: 'owned_files', ressources: 'resources', prerequis: 'prerequisites', budget_contexte: 'context_budget', estimation_tokens: 'token_estimate', max_tours: 'max_turns', definition_du_fini: 'definition_of_done' }
const FRENCH_CONFIG_KEYS = { parallelisme_max: 'max_parallelism', mode_par_defaut: 'default_mode', branche_integration: 'integration_branch', branche_base: 'base_branch', evaluateur: 'evaluator', corrections_max: 'max_fixes', escalade: 'escalation', decisions_office_max: 'max_auto_decisions', plafond_session_pilote: 'pilot_context_cap', preparation: 'setup', preparation_partagee: 'shared_setup' }
function unquote(v) {
  v = v.trim()
  if (v.startsWith('"')) { const m = v.match(/^"((?:[^"\\]|\\.)*)"/); return m ? m[1].replace(/\\(["\\])/g, '$1') : v }
  if (v.startsWith("'")) { const m = v.match(/^'((?:[^']|'')*)'/); return m ? m[1].replace(/''/g, "'") : v }
  return v.replace(/\s+#.*$/, '').trim()
}
// Inline list [a, "b, c"]: commas inside quotes do not split items
function inlineList(v) {
  const s = v.trim()
  if (!s.startsWith('[')) return null
  const out = []
  let cur = '', q = null
  for (let i = 1; i < s.length; i++) {
    const c = s[i]
    if (q) {
      cur += c
      if (q === '"' && c === '\\') { cur += s[++i] ?? ''; continue }
      if (c === q) { if (q === "'" && s[i + 1] === "'") { cur += s[++i]; continue } q = null }
    } else if (c === '"' || c === "'") { q = c; cur += c }
    else if (c === ',' || c === ']') { if (cur.trim()) out.push(unquote(cur)); cur = ''; if (c === ']') return out }
    else cur += c
  }
  return null
}
function frontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return null
  const out = {}
  let key = null
  for (const line of m[1].split(/\r?\n/)) {
    const item = line.match(/^\s+-\s+(.*)$/)
    if (item && key) { if (!Array.isArray(out[key])) out[key] = []; out[key].push(unquote(item[1])); continue }
    const kv = line.match(/^([a-z_]+):\s*(.*)$/)
    if (kv) { key = kv[1]; const l = inlineList(kv[2]); out[key] = l !== null ? l : kv[2].trim() === '' ? [] : unquote(kv[2]) }
  }
  return out
}
// Cells of a Markdown table row; "\|" is a "|" inside a cell
const cells = line => {
  const l = line.trim(), p = l.split(/(?<!\\)\|/)
  if (p.length && p[0].trim() === '') p.shift()
  if (/(?<!\\)\|$/.test(l)) p.pop()
  return p.map(c => c.trim().replace(/\\\|/g, '|'))
}
function statuses() {
  const p = join(dir, 'PROGRESS.md'), map = {}
  if (!existsSync(p)) return map
  let cols = null
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue
    const row = cells(line)
    if (!cols && row.includes('ID') && row.includes('Status')) { cols = { id: row.indexOf('ID'), st: row.indexOf('Status'), n: row.length }; continue }
    // A row of another table (fewer cells than the header, or no status) is not a task (0.8.1)
    if (cols && row.length >= cols.n && row[cols.st] && /^[A-Z]+\d+[A-Z]*$/.test(row[cols.id] || '')) map[row[cols.id]] = row[cols.st]
  }
  return map
}
// ─── Other plans of the repository (0.18.0) ───
function gitIn(cwd, args) { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }) }
function repoTop() { try { return gitIn(process.cwd(), ['rev-parse', '--show-toplevel']).trim() } catch { return null } }
function idOf(text) { const fm = frontmatter(text); return fm && typeof fm.id === 'string' && fm.id ? fm.id : null }
function prefixOf(id) { return (String(id).match(/^[A-Z]+/) || [''])[0] }
// Plans in the folders next to this one (own: the name of this plan's folder, left out): [{ id, where }]
function folderPlans(plansDir, own) {
  const found = []
  let names = []
  try { names = readdirSync(plansDir).sort() } catch { return found }
  for (const name of names) {
    if (name === own) continue
    let files = []
    try { files = readdirSync(join(plansDir, name, 'tasks')).filter(f => f.endsWith('.md')).sort() } catch { continue }
    const where = relative(process.cwd(), join(plansDir, name)).split(sep).join('/')
    for (const f of files) { try { const id = idOf(readFileSync(join(plansDir, name, 'tasks', f), 'utf8')); if (id) found.push({ id, where }) } catch {} }
  }
  return found
}
// Plans committed on the local branches plan/* (ownInteg, this plan's integration branch, left out; so is a folder named own)
function branchPlans(plansDir, own, ownInteg) {
  const found = [], top = repoTop()
  if (!top) return found
  let rel
  try { rel = relative(realpathSync(top), realpathSync(resolve(plansDir))).split(sep).join('/') } catch { return found }
  if (rel.startsWith('..')) return found
  const prefix = rel ? `${rel}/` : ''
  let branches = []
  try { branches = gitIn(top, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/plan/']).split('\n').filter(Boolean) } catch { return found }
  for (const b of branches) {
    if (b === ownInteg) continue
    let paths = []
    try { paths = gitIn(top, ['ls-tree', '-r', '--name-only', b, '--', prefix || '.']).split('\n') } catch { continue }
    for (const p of paths) {
      const m = p.slice(prefix.length).match(/^([^/]+)\/tasks\/[^/]+\.md$/)
      if (!p.startsWith(prefix) || !m || m[1] === own) continue
      try { const id = idOf(gitIn(top, ['show', `${b}:${p}`])); if (id) found.push({ id, where: `${prefix}${m[1]} on ${b}` }) } catch {}
    }
  }
  return found
}
// Ids of the local branches task/<id> and task/<id>-r<n> (tache/ of 0.11 too)
function taskBranchIds() {
  try { return gitIn(process.cwd(), ['for-each-ref', '--format=%(refname:short)', 'refs/heads/task/', 'refs/heads/tache/']).split('\n').filter(Boolean).map(r => r.replace(/^(?:task|tache)\//, '').replace(/-r\d+$/, '')) } catch { return [] }
}

// "1.0M", "1.0 M", and "1,0 M" written by orchestre 0.11 and earlier
const tokens = s => { const m = String(s || '').match(/([\d.,]+)\s*M/i); return m ? Number(m[1].replace(',', '.')) : 0 }
const norm = s => String(s || '').trim().toLowerCase()
const TYPES = ['decision', 'manual', 'environment']
const PREREQ_STATUSES = ['open', 'done', 'dropped']
// "## H1 · how" under the table (0.17.0): the steps of a prerequisite, a numbered or bulleted list; an indented line goes on
// with the step above, any other line ends the list ("Checked by /orchestre:ready…" included)
const HOW = /^##\s+(\S+)\s+·\s+how\s*$/i
function howSections(lines) {
  const out = new Map()
  let cur = null
  for (const line of lines) {
    const h = line.match(HOW)
    if (h) {
      if (out.has(h[1])) errors.push(`PREREQUISITES.md: section "## ${h[1]} · how" written twice`)
      cur = []; out.set(h[1], cur); continue
    }
    if (!cur) continue
    if (/^#/.test(line)) { cur = null; continue }
    const step = line.match(/^\s*(?:\d+[.)]|[-*])\s+(.*\S)\s*$/)
    if (step) cur.push(step[1])
    else if (/^\s+\S/.test(line) && cur.length) cur[cur.length - 1] += ' ' + line.trim()
    else if (line.trim() && cur.length) cur = null
  }
  return out
}
function prerequisites() {
  const p = join(dir, 'PREREQUISITES.md'), list = []
  if (!existsSync(p)) return null
  let cols = null
  const lines = readFileSync(p, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue
    const row = cells(line)
    const idx = k => row.findIndex(x => norm(x) === norm(k))
    if (!cols && idx('ID') >= 0 && idx('Status') >= 0) { cols = Object.fromEntries(['ID', 'Type', 'Prerequisite', 'Status', 'Evidence'].map(k => [k, idx(k)])); continue }
    const c = k => (cols && cols[k] >= 0 ? row[cols[k]] || '' : '')
    if (!cols || row.every(x => /^:?-*:?$/.test(x))) continue
    if (/^[A-Z]+\d+[A-Z]*$/.test(c('ID'))) list.push({ id: c('ID'), type: TYPES.includes(norm(c('Type'))) ? norm(c('Type')) : c('Type'), text: c('Prerequisite'), status: PREREQ_STATUSES.includes(norm(c('Status'))) ? norm(c('Status')) : c('Status'), evidence: c('Evidence') })
    else errors.push(`PREREQUISITES.md: row ignored, invalid id "${c('ID')}" (capital letters then digits, like D5)`)
  }
  if (!cols) errors.push('PREREQUISITES.md: no table recognized (headers ID, Type, Prerequisite, Status, Evidence)')
  const how = howSections(lines)
  for (const [id, steps] of how) {
    if (!list.some(x => x.id === id)) errors.push(`PREREQUISITES.md: section "## ${id} · how" for a prerequisite that is not in the table`)
    else if (!steps.length) warnings.push(`PREREQUISITES.md: section "## ${id} · how" without steps (a numbered list)`)
  }
  for (const x of list) x.how = how.get(x.id) || []
  return list
}

const errors = [], warnings = [], T = new Map(), tdir = join(dir, 'tasks')
for (const f of readdirSync(tdir).filter(f => f.endsWith('.md')).sort()) {
  const fm = frontmatter(readFileSync(join(tdir, f), 'utf8'))
  if (!fm || !fm.id) { errors.push(`${f}: frontmatter missing or without id`); continue }
  if (T.has(fm.id)) errors.push(`${fm.id}: duplicate id`)
  for (const k of Object.keys(fm)) if (Object.hasOwn(FRENCH_TASK_KEYS, k)) errors.push(`${fm.id}: French key "${k}" of orchestre 0.11 and earlier: rename it "${FRENCH_TASK_KEYS[k]}"`)
  T.set(fm.id, { ...fm, file: join(tdir, f), phase: Number(fm.phase) })
}
// The rest of the check is one labeled block, left at its indentation to keep the diff small: --scope leaves it early
// (`break lint`) and, like every path here, ends through process.exitCode, never process.exit()
lint: {
if (scopeId != null) { scopeReport(T.get(scopeId)); break lint }
// Files of the French format left next to tasks/: PROGRESS.md would be missing (every task read as todo), or the progress
// file of 0.11 ignored; migrate.mjs converts what is left
for (const f of ['SUIVI.md', 'PREREQUIS.md', 'suivi.json']) if (existsSync(join(dir, f))) errors.push(`${f}: file of the French format of orchestre 0.11 next to tasks/: run node "${MIGRATE}" ${dir}, which converts what is left`)
const st = statuses()
const git = args => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const exists = b => { try { git(['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]); return true } catch { return false } }
if (integ) {
  const base = baseArg || ['main', 'master'].find(exists)
  if (baseArg && !exists(baseArg)) errors.push(`base branch not found: ${baseArg}`)
  try {
    // First-parent only: the merge commits of the integrator, not a commit of a worker that happens to start with "task <id>: "
    const log = git(['log', '--first-parent', '--format=%s', base && base !== integ ? `${base}..${integ}` : integ, '--'])
    for (const m of log.matchAll(/^(?:task (\S+):|tâche (\S+) :)/gm)) st[m[1] || m[2]] = 'merged'
  } catch { errors.push(`integration branch not found: ${integ}`) }
}
// Ids across plans (0.18.0): a branch task/<id> that already exists while this plan has never run belongs to another plan
// or to an older attempt; the worker would take it back. A plan that has run (a run in progress.json, or a task that is no
// longer todo) keeps its own branches
const plansDir = dirname(resolve(dir)), ownName = basename(resolve(dir))
const nearby = folderPlans(plansDir, ownName)
const ranRuns = (() => { try { const j = JSON.parse(readFileSync(join(dir, 'progress.json'), 'utf8')); return Array.isArray(j.runs) ? j.runs.length : 0 } catch { return 0 } })()
const launched = ranRuns > 0 || [...T.keys()].some(id => (st[id] || 'todo') !== 'todo')
const branchIds = integ ? taskBranchIds() : []
const collisions = integ && !launched ? [...new Set(branchIds)].filter(id => T.has(id)).sort() : []
// The plans committed on the branches plan/* (one git show per task) are read only to name the plan of a refused id:
// progress.mjs runs plan-lint at each of its writes
const others = collisions.length ? [...nearby, ...branchPlans(plansDir, ownName, integ)] : nearby
for (const id of collisions) {
  const where = [...new Set(others.filter(o => o.id === id).map(o => o.where))]
  errors.push(`${id}: a branch task/${id} already exists and this plan has never run: its worker would take it back and build on it (${where.length ? `the task ${id} of ${where.join(', ')}` : 'a task of a plan no longer here, or an older attempt'}). Give this plan its own prefix (/orchestre:prepare picks a free one: node plan-lint.mjs --used-prefixes), or delete the branch if its work is no longer needed (git branch -D task/${id})`)
}
const usedPrefixes = [...new Set([...nearby.map(o => prefixOf(o.id)), ...branchIds.filter(id => !T.has(id)).map(prefixOf)])].filter(Boolean).sort()
for (const t of T.values()) {
  if (!t.phase) errors.push(`${t.id}: missing phase`)
  // Model absent (nothing, "model:", "model: \"\""): warning below (the worker will run on sonnet, then the escalation
  // ladder); unknown value or list: error
  if (modelState(t.model) === 'rejected' && fmText(t.model) !== null) errors.push(`${t.id}: unknown model "${fmText(t.model)}" (${MODELS.join(', ')})`)
  else if (modelState(t.model) === 'rejected') errors.push(`${t.id}: unreadable model (a single name: ${MODELS.join(', ')})`)
  if (effortState(t.effort) === 'rejected' && fmText(t.effort) !== null) errors.push(`${t.id}: unknown effort "${fmText(t.effort)}" (${EFFORTS.join(', ')})`)
  else if (effortState(t.effort) === 'rejected') errors.push(`${t.id}: unreadable effort (a single name: ${EFFORTS.join(', ')})`)
  if (challengeState(t.challenge) === 'rejected') errors.push(`${t.id}: challenge must be true or false`)
  if (!arr(t.verification).length) errors.push(`${t.id}: no verification command`)
  if (!arr(t.definition_of_done).length) errors.push(`${t.id}: no definition of done`)
  for (const d of arr(t.depends_on)) {
    if (!T.has(d)) errors.push(`${t.id}: unknown dependency ${d}`)
    else if (T.get(d).phase > t.phase) errors.push(`${t.id}: depends on ${d}, from a later phase`)
  }
}
const ancestors = (id, seen = new Set()) => { for (const d of arr(T.get(id)?.depends_on)) if (T.has(d) && !seen.has(d)) { seen.add(d); ancestors(d, seen) } return seen }
for (const id of T.keys()) if (ancestors(id).has(id)) errors.push(`${id}: dependency cycle`)
// The owned_files entries of two tasks that overlap, as written (comment left out): an entry whose fixed part starts the other's
const shared = (a, b) => {
  const out = []
  for (const x of arr(a)) for (const y of arr(b)) {
    const p = root(String(x)), q = root(String(y))
    if (p === q || p.startsWith(q) || q.startsWith(p)) for (const f of [x, y]) { const e = String(f).split('#')[0].trim(); if (!out.includes(e)) out.push(e) }
  }
  return out
}
// overlaps (0.20.0, --json): each pair of tasks of one phase that can run together (no dependency between them, no resource
// in common) and share files, with the entries that overlap; each one is also an error. progress.mjs apply reads it to give
// a task it adds a dependency on the task it shares files with.
const overlapping = []
const ids = [...T.keys()]
for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
  const a = T.get(ids[i]), b = T.get(ids[j])
  if (a.phase !== b.phase || ancestors(a.id).has(b.id) || ancestors(b.id).has(a.id)) continue
  if (arr(a.resources).some(r => arr(b.resources).includes(r))) continue
  const files = shared(a.owned_files, b.owned_files)
  if (files.length) { errors.push(`${a.id} and ${b.id} can run together and share files`); overlapping.push({ a: a.id, b: b.id, files }) }
}
if (phaseF != null) for (const t of T.values()) if (t.phase < phaseF && !done(st[t.id] || 'todo')) errors.push(`${t.id} (phase ${t.phase}) is neither merged nor cancelled: phase ${phaseF} cannot start`)

// Prerequisites: known ids, types and statuses; a "done" decision is written in HANDOFF.md, where agents read it
const P = prerequisites(), PR = new Map()
const handoff = existsSync(join(dir, 'HANDOFF.md')) ? readFileSync(join(dir, 'HANDOFF.md'), 'utf8').split(/\r?\n/) : []
const cites = (l, id) => new RegExp(`(^|[^A-Za-z0-9])${id}([^A-Za-z0-9]|$)`).test(l)
for (const x of P || []) {
  if (PR.has(x.id)) errors.push(`prerequisite ${x.id}: duplicate id`)
  if (T.has(x.id)) errors.push(`prerequisite ${x.id}: id already taken by a task`)
  if (!TYPES.includes(x.type)) errors.push(`prerequisite ${x.id}: unknown type "${x.type}" (decision, manual or environment)`)
  if (!PREREQ_STATUSES.includes(x.status)) errors.push(`prerequisite ${x.id}: unknown status "${x.status}" (open, done or dropped)`)
  if (x.type === 'decision' && x.status === 'done' && !handoff.some(l => /^\s*(?:[-*]\s*)?decision\s*·/i.test(l) && cites(l, x.id))) errors.push(`prerequisite ${x.id}: decision marked "done" without a "decision" entry citing it in HANDOFF.md`)
  PR.set(x.id, x)
}
for (const t of T.values()) for (const id of arr(t.prerequisites)) if (!PR.has(id)) errors.push(`${t.id}: unknown prerequisite ${id}${P ? '' : ' (no PREREQUISITES.md)'}`)
const open = t => arr(t.prerequisites).filter(id => PR.has(id) && PR.get(id).status === 'open')
// Ready to run, phase by phase: a task waits for its open prerequisites, or for a task of its phase that waits;
// a phase waits for the end of the previous one if a task waits there
const remaining = t => !done(st[t.id] || 'todo')
const ready = []
let blockedPhase = null
for (const ph of [...new Set([...T.values()].filter(remaining).map(t => t.phase))].sort((a, b) => a - b)) {
  const ts = [...T.values()].filter(t => t.phase === ph && remaining(t))
  const waits = new Map(ts.filter(t => open(t).length || st[t.id] === 'needs-human').map(t => [t.id, [...(st[t.id] === 'needs-human' ? ['needs-human'] : []), ...open(t)]]))
  for (let changed = true; changed;) {
    changed = false
    for (const t of ts) if (!waits.has(t.id)) { const d = arr(t.depends_on).filter(x => waits.has(x)); if (d.length) { waits.set(t.id, d); changed = true } }
  }
  ready.push({ phase: ph, after_phase: blockedPhase, tasks: ts.length, waiting: [...waits].map(([id, a]) => ({ id, waiting_on: a })) })
  if (waits.size && blockedPhase == null) blockedPhase = ph
}

const tasks = [...T.values()].filter(t => phaseF == null || t.phase === phaseF).map(t => ({
  id: t.id, title: t.title || '', file: t.file, phase: t.phase, ...(fmText(t.model) ? { model: fmText(t.model) } : {}), ...(fmText(t.model_reason) ? { model_reason: fmText(t.model_reason) } : {}), effort: t.effort || '',
  depends_on: arr(t.depends_on), resources: arr(t.resources), status: st[t.id] || 'todo',
  verification: arr(t.verification), token_estimate: tokens(t.token_estimate), open_prerequisites: open(t), ...(challenged(t) ? { challenge: true } : {}),
}))
// All tasks, whatever the requested phase: the orchestrator checks the tasks named by an auto-decision
const all = [...T.values()].map(t => ({ id: t.id, phase: t.phase, status: st[t.id] || 'todo' }))
const maxPhase = Math.max(0, ...[...T.values()].map(t => t.phase || 0))
const blocks = id => [...T.values()].filter(t => remaining(t) && arr(t.prerequisites).includes(id)).map(t => t.id)
const prereqs = [...PR.values()].map(x => ({ ...x, blocks: blocks(x.id) }))
// A deferred decision that no remaining task cites would block nothing: an agent would settle it instead of the human
for (const x of prereqs) if (x.type === 'decision' && x.status === 'open' && !x.blocks.length) errors.push(`prerequisite ${x.id}: open decision that no remaining task cites in "prerequisites" (add it to the tasks it affects, or set it to "dropped")`)
const orphans = prereqs.filter(x => x.type !== 'decision' && x.status === 'open' && !x.blocks.length)
// A manual action or an environment without its steps: the /progress pane shows only its text (0.17.0); a plan written
// before keeps running. With --phase, only those that block a task of the phase
for (const x of prereqs) if (x.type !== 'decision' && x.status === 'open' && x.blocks.length && !x.how.length && (phaseF == null || x.blocks.some(id => T.get(id)?.phase === phaseF))) warnings.push(`prerequisite ${x.id} (${x.type}) open without a "## ${x.id} · how" section in PREREQUISITES.md: the /progress pane will show only its text, not the steps to follow`)

// Verification commands of remaining tasks: compound, they would be refused to an agent isolated in a worktree
const refusable = "an agent isolated in a worktree will be refused it (Claude Code's isolation guard): make it a simple command, or a project script"
// With --phase, only the tasks of the phase: the plan reader needs only them, and the output stays short (0.8.1)
for (const t of T.values()) if (!done(st[t.id] || 'todo') && (phaseF == null || t.phase === phaseF)) for (const c of arr(t.verification)) {
  const r = compound(c)
  if (r.length) warnings.push(`${t.id}: verification \`${short(c)}\` (${r.join(', ')}): ${refusable}`)
}
// Model and reason of remaining tasks: /orchestre:prepare writes them; an older plan still runs
for (const t of T.values()) if (!done(st[t.id] || 'todo') && (phaseF == null || t.phase === phaseF)) {
  if (modelState(t.model) === 'absent') warnings.push(`${t.id}: no model (${MODELS.slice(0, 3).join(', ')}): the worker will run on sonnet, and its fixes will follow the escalation ladder`)
  else if (modelState(t.model) === 'valid' && !fmText(t.model_reason)) warnings.push(`${t.id}: model ${fmText(t.model)} without model_reason (one line that justifies the choice)`)
}
// Effort `max` on a remaining task: accepted, but out of the task template (0.25.0)
for (const t of T.values()) if (!done(st[t.id] || 'todo') && (phaseF == null || t.phase === phaseF) && fmText(t.effort) === 'max') {
  warnings.push(`${t.id}: effort max: it is out of the task template, and the effort rises only when a task needs it (xhigh needs its reason in model_reason)`)
}
// orchestre.config.json: environment setup (shape, simple commands, resources declared by a task), fable, language
let config = null
if (existsSync(join(dir, 'orchestre.config.json'))) {
  try { config = JSON.parse(readFileSync(join(dir, 'orchestre.config.json'), 'utf8')) } catch (e) { errors.push(`orchestre.config.json unreadable: ${e.message}`) }
}
if (config && typeof config === 'object') for (const k of Object.keys(config)) if (Object.hasOwn(FRENCH_CONFIG_KEYS, k)) errors.push(`orchestre.config.json: French key "${k}" of orchestre 0.11 and earlier: rename it "${FRENCH_CONFIG_KEYS[k]}"`)
const isList = x => Array.isArray(x) && x.every(c => typeof c === 'string' && c.trim())
if (config && config.setup !== undefined) {
  if (!isList(config.setup)) errors.push('orchestre.config.json: "setup" must be a list of commands')
  else for (const c of config.setup) { const r = compound(c); if (r.length) warnings.push(`setup: \`${short(c)}\` (${r.join(', ')}): ${refusable}`) }
}
if (config && config.shared_setup !== undefined) {
  const sp = config.shared_setup
  if (!sp || typeof sp !== 'object' || Array.isArray(sp) || !Object.values(sp).every(isList)) errors.push('orchestre.config.json: "shared_setup" must map each resource to a list of commands')
  else for (const [res, cs] of Object.entries(sp)) {
    if (![...T.values()].some(t => arr(t.resources).includes(res))) warnings.push(`shared_setup: no task declares the resource "${res}"; its commands will never run`)
    for (const c of cs) { const r = compound(c); if (r.length) warnings.push(`shared_setup (${res}): \`${short(c)}\` (${r.join(', ')}): ${refusable}`) }
  }
}
// Run mode and evaluator: English values only ("devia" and "systematique" of 0.11 are converted by migrate.mjs)
if (config && config.default_mode !== undefined && !['auto', 'deviation', 'phase'].includes(config.default_mode)) errors.push(`orchestre.config.json: "default_mode" must be auto, deviation or phase, not ${JSON.stringify(config.default_mode)}`)
// Wait for a ruling (0.21.0, DO2): how many minutes a task held by an open issue waits for its ruling; 0, never
if (config && config.ruling_wait_minutes !== undefined && !(Number.isInteger(config.ruling_wait_minutes) && config.ruling_wait_minutes >= 0 && config.ruling_wait_minutes <= 60)) errors.push(`orchestre.config.json: "ruling_wait_minutes" must be an integer from 0 to 60 (15 when absent, 0 to never wait), not ${JSON.stringify(config.ruling_wait_minutes)}`)
// Real data (1.1.0): the names the real-time guard refuses in a command of an agent during a run (hooks/guard-model.mjs). One
// of the plan's own commands that holds one would be refused in the run: an error, on the tasks still to do
if (config && config.real_data !== undefined) {
  const names = config.real_data
  if (!Array.isArray(names) || !names.every(n => typeof n === 'string' && n.trim().length >= 3)) errors.push(`orchestre.config.json: "real_data" must be a list of names of at least 3 characters (a host, a database, a dump file), not ${JSON.stringify(names)}`)
  else {
    const named = c => names.find(n => String(c).toLowerCase().includes(n.trim().toLowerCase()))
    const check = (where, cs) => { for (const c of arr(cs)) { const n = named(c); if (n) errors.push(`${where}: \`${short(String(c))}\` names "${n}" of "real_data": the guard would refuse it during the run`) } }
    for (const t of T.values()) if (!done(st[t.id] || 'todo')) check(t.id, t.verification)
    check('orchestre.config.json: setup', config.setup)
    if (config.shared_setup && typeof config.shared_setup === 'object') for (const [res, cs] of Object.entries(config.shared_setup)) check(`orchestre.config.json: shared_setup (${res})`, cs)
  }
}
if (config && config.evaluator !== undefined && config.evaluator !== 'always') warnings.push(`orchestre.config.json: "evaluator" is indicative and only takes "always" (the evaluation is always systematic), not ${JSON.stringify(config.evaluator)}`)
// Fable: allowed only if the user said so (fable: true). With fable: false, a remaining task on fable or an escalation
// that contains it blocks, across the whole plan; without the setting (older plan), a warning makes the user decide
const fable = config && config.fable !== undefined ? config.fable : null
if (fable !== null && typeof fable !== 'boolean') errors.push('orchestre.config.json: "fable" must be true or false')
else if (fable !== true) {
  const onFable = [...T.values()].filter(t => !done(st[t.id] || 'todo') && fmText(t.model) === 'fable')
  const escFable = !!config && Array.isArray(config.escalation) && config.escalation.includes('fable')
  if (fable === false) {
    for (const t of onFable) errors.push(`${t.id}: model fable, refused by orchestre.config.json (fable: false): move the task to opus, or set fable: true if the user wants it`)
    if (escFable) errors.push('orchestre.config.json: "escalation" contains fable, refused by fable: false')
  } else {
    for (const t of onFable.filter(t => phaseF == null || t.phase === phaseF)) warnings.push(`${t.id}: model fable, without a "fable" setting in orchestre.config.json: to settle with the user (/orchestre:ready)`)
    if (escFable) warnings.push('orchestre.config.json: "escalation" contains fable, without a "fable" setting: to settle with the user (/orchestre:ready)')
  }
}
// Language of the free text written during a run (HANDOFF, DISCOVERY, reports); keys, statuses and titles stay in English
const language = config && config.language !== undefined ? config.language : 'en'
if (typeof language !== 'string' || !language.trim()) errors.push('orchestre.config.json: "language" must be a non-empty text, like "en" or "fr"')
const readyShown = ready.filter(p => phaseF == null || p.phase === phaseF)
// JSON on one line: read by scripts and agents, it thus stays under the Bash tool's display thresholds longer (0.8.1)
if (asReader) console.log(JSON.stringify(readerView({ ok: errors.length === 0, errors, tasks, all, max_phase: maxPhase })))
else if (asJson) console.log(JSON.stringify({ ok: errors.length === 0, errors, warnings, tasks, all, max_phase: maxPhase, prerequisites: prereqs, ready: readyShown, fable: typeof fable === 'boolean' ? fable : null, language: typeof language === 'string' && language.trim() ? language.trim() : 'en', used_prefixes: usedPrefixes, overlaps: overlapping }))
else {
  if (errors.length) console.log(errors.map(e => '✗ ' + e).join('\n'))
  else {
    const byPhase = {}
    for (const t of tasks) if (!done(t.status)) byPhase[t.phase] = (byPhase[t.phase] || 0) + t.token_estimate
    const fmt = n => n.toFixed(1) + 'M'
    console.log(`✓ valid plan: ${T.size} task${T.size > 1 ? 's' : ''}. Remaining, in estimated tokens: ` +
      Object.entries(byPhase).map(([p, n]) => `phase ${p} ${fmt(n)}`).join(' · ') +
      ` · total ${fmt(Object.values(byPhase).reduce((a, b) => a + b, 0))}`)
    if (!P) console.log('ℹ no PREREQUISITES.md: no prerequisite declared (see /orchestre:ready)')
    for (const x of orphans) console.log(`⚠ prerequisite ${x.id} (${x.type}) open, but no remaining task cites it`)
    const openShown = prereqs.filter(x => x.status === 'open' && x.blocks.length)
    if (openShown.length) console.log('Open prerequisites: ' + openShown.map(x => `${x.id} (${x.type}) → ${x.blocks.join(', ')}`).join(' · '))
    if (P || openShown.length) {
      console.log('Ready to run:')
      for (const p of readyShown) {
        const what = [
          ...(p.after_phase != null ? [`waits for the end of phase ${p.after_phase}`] : []),
          ...(p.waiting.length === p.tasks ? ['no task can start'] : []),
          ...p.waiting.map(e => `${e.id} waits for ${e.waiting_on.join(', ')}`),
        ]
        console.log(`- phase ${p.phase}: ${what.length ? what.join('; ') : 'ready'}`)
      }
    }
  }
}
if (!asJson && !asReader) for (const a of warnings) console.log('⚠ ' + a)
// No process.exit() here: in a pipe, it would cut the output at 64 KB (the JSON of a big plan, 0.8.1)
process.exitCode = errors.length ? 1 : 0
}

// --reader (0.18.1): the fields of the plan the workflow reads, with their fingerprint. Texts as text, lists of texts, phases
// as integers or left out: the copy fits the workflow's schema field for field, and the fingerprint reads the same values.
function readerView(p) {
  const text = x => (x == null ? '' : String(x)), texts = x => arr(x).map(text), int = x => (Number.isInteger(x) ? x : undefined)
  const v = {
    ok: p.ok, errors: texts(p.errors),
    tasks: p.tasks.map(t => ({
      id: text(t.id), title: text(t.title), file: text(t.file), phase: int(t.phase),
      ...(t.model !== undefined ? { model: text(t.model) } : {}), ...(t.model_reason !== undefined ? { model_reason: text(t.model_reason) } : {}),
      effort: text(t.effort), depends_on: texts(t.depends_on), resources: texts(t.resources), status: text(t.status),
      verification: texts(t.verification), open_prerequisites: texts(t.open_prerequisites),
      ...(t.challenge === true ? { challenge: true } : {}),
    })),
    all: p.all.map(x => ({ id: text(x.id), phase: int(x.phase), status: text(x.status) })),
    max_phase: int(p.max_phase),
  }
  return { ...v, digest: planDigest(v) }
}
// Fingerprint of what the workflow reads from plan-lint (0.18.1). The same text, to the character, in
// workflows/run-phase.js, which can load no module: tests/commands.test.mjs compares them. A field left out, empty or
// null reads alike; FNV-1a on 32 bits, as 8 hexadecimal digits.
function planDigest(p) {
  const s = x => (typeof x === 'string' ? x : ''), ss = x => (Array.isArray(x) ? x.map(s) : []), n = x => (Number.isInteger(x) ? x : null)
  const list = x => (Array.isArray(x) ? x : []).map(y => (y && typeof y === 'object' ? y : {}))
  const c = JSON.stringify([p.ok === true, ss(p.errors),
    list(p.tasks).map(t => [s(t.id), s(t.title), s(t.file), n(t.phase), s(t.model), s(t.model_reason), s(t.effort), ss(t.depends_on), ss(t.resources), s(t.status), ss(t.verification), ss(t.open_prerequisites), ...(t.challenge === true ? [true] : [])]),
    list(p.all).map(x => [s(x.id), n(x.phase), s(x.status)]), n(p.max_phase)])
  let h = 0x811c9dc5
  for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0')
}

// --scope (0.19.0): see the header. Ends through process.exitCode: 0 with the report, 2 for an invalid call.
function scopeReport(t) {
  // Markers of a skipped test, from this list: a line added that carries one is reported. A word is not preceded by a letter, a
  // digit, "_", "$" or "." ("exit(" is not "xit("); "@Ignore" is not "@IgnoreProperties". (Inside the function: it runs before the
  // end of the file, where a const would not be set yet.)
  const BEFORE = '(?<![\\w$.])'
  const SKIP_MARKERS = [
    ['.skip(', /\.skip\(/], ['.only(', /\.only\(/], ['xit(', new RegExp(`${BEFORE}xit\\(`)], ['xdescribe(', new RegExp(`${BEFORE}xdescribe\\(`)],
    ['it.todo(', new RegExp(`${BEFORE}it\\.todo\\(`)], ['@Ignore', /@Ignore(?![\w$])/], ['@pytest.mark.skip', /@pytest\.mark\.skip/],
    ['t.Skip(', new RegExp(`${BEFORE}t\\.Skip\\(`)], ['#[ignore]', /#\[ignore\]/],
  ]
  const isTestPath = p => /test|spec/i.test(p)
  const fail = m => { console.error(m); process.exitCode = 2 }
  if (!scopeId || scopeId.startsWith('-')) return fail('--scope needs a task id')
  if (asJson || asReader) return fail('--scope cannot go with --json or --reader')
  for (const [name, b] of [['branch', branchArg], ['integration', integ]]) if (!b || b.startsWith('-')) return fail(`--scope needs a valid --${name} <branch>`)
  if (!t) return fail(`unknown task: ${scopeId}`)
  const cwd = process.cwd()
  for (const b of [branchArg, integ]) {
    try { gitIn(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]) } catch { return fail(`branch not found: ${b}`) }
  }
  // Three dots: from the merge base of the two branches, so the changes of the integration branch since the task branch left it
  // (or since the last merge of it into the branch) are not the branch's own
  const range = [`${integ}...${branchArg}`, '--']
  // -M: renames only, whatever the user's diff.renames (with "copies", git would report a copy, a "C" with two paths)
  const opts = ['diff', '-M','--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/']
  let names, patch
  try {
    names = gitIn(cwd, [...opts, '--name-status', '-z', ...range])
    patch = gitIn(cwd, [...opts, '-U0', ...range])
  } catch { return fail(`cannot diff ${integ}...${branchArg} (no common history?)`) }
  const touched = new Set(), removed = new Set(), tk = names.split('\0').filter(Boolean)
  for (let i = 0; i < tk.length;) {
    const status = tk[i++][0]
    // A rename carries two paths
    if (status === 'R') {
      const from = tk[i++], to = tk[i++]
      touched.add(from); touched.add(to)
      if (isTestPath(from)) removed.add(from)
    } else {
      const p = tk[i++]
      touched.add(p)
      if (status === 'D' && isTestPath(p)) removed.add(p)
    }
  }
  // An entry with a "*" owns the paths that start with the text before it (as the overlap check reads it), and nothing when no
  // text comes before it ("*.md", "./*"); without, the path itself and what is under it
  const owned = [].concat(t.owned_files ?? []).map(x => ({ r: root(String(x)).replace(/^\.\//, ''), glob: String(x).split('#')[0].includes('*') })).filter(o => o.r)
  const owns = f => owned.some(o => (o.glob ? f.startsWith(o.r) : f === o.r || f.startsWith(o.r.endsWith('/') ? o.r : `${o.r}/`)))
  // A path git quotes in a header ("b/q\"x.js", "b/c\001\303\251.js"): C escapes, one octal escape per byte of a control or
  // non-ASCII character, which JSON.parse cannot read
  const cPath = q => {
    const s = Buffer.from(q.slice(1, -1), 'utf8'), out = []
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== 0x5c) { out.push(s[i]); continue }
      const e = String.fromCharCode(s[++i])
      if (e >= '0' && e <= '7') { out.push(parseInt(s.toString('latin1', i, i + 3), 8)); i += 2 }
      else out.push({ a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 }[e] ?? s[i])
    }
    return Buffer.from(out).toString('utf8')
  }
  // Lines added, from the patch without context: a header "@@ -a,b +c,d @@" gives the number of the first line added
  const skips = []
  // A hunk always follows the header "+++ " of its file, which sets file
  let file = null, line = 0, inHunk = false
  for (const l of patch.split('\n')) {
    if (l.startsWith('diff --git ')) { inHunk = false; continue }
    const h = l.match(/^@@ -\S+ \+(\d+)/)
    if (h) { inHunk = true; line = Number(h[1]); continue }
    if (!inHunk) {
      // "+++ b/path" (a tab ends a path with spaces; a path with a special character is quoted); "+++ /dev/null" heads a
      // deletion, whose hunks hold no line added, so its file is never read
      if (l.startsWith('+++ ')) {
        let p = l.slice(4).replace(/\t$/, '')
        if (p.startsWith('"')) p = cPath(p)
        file = p.slice(2)
      }
      continue
    }
    // Only an added line ("+") counts
    if (l[0] !== '+') continue
    for (const [marker, re] of SKIP_MARKERS) if (re.test(l.slice(1))) skips.push({ file, line, marker })
    line++
  }
  const files = [...touched].sort()
  const r = { task: scopeId, branch: branchArg, files, outside: files.filter(f => !owns(f)), tests_removed: [...removed].sort(), skips_added: skips }
  console.log(JSON.stringify({ ...r, digest: scopeDigest(r) }))
}
// Fingerprint of the fields of --scope (0.19.0), FNV-1a on 32 bits as for planDigest. Self-contained, so that a script that
// can load no module may copy it: a field left out, empty or null reads alike.
function scopeDigest(p) {
  const s = x => (typeof x === 'string' ? x : ''), ss = x => (Array.isArray(x) ? x.map(s) : [])
  const list = x => (Array.isArray(x) ? x : []).map(y => (y && typeof y === 'object' ? y : {}))
  const c = JSON.stringify([s(p.task), s(p.branch), ss(p.files), ss(p.outside), ss(p.tests_removed),
    list(p.skips_added).map(x => [s(x.file), Number.isInteger(x.line) ? x.line : null, s(x.marker)])])
  let h = 0x811c9dc5
  for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0')
}
