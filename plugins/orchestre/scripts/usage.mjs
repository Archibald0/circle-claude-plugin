#!/usr/bin/env node
// usage (orchestre plugin 0.27.0): sole writer of plans/<name>/usage.json, the measures of a plan, outside git and outside
// the contract of progress.json (decisions D11, DO2, Q1, Q2 of plan v1). Node 18 or later, no dependencies.
// It never opens progress.json nor its lock: the measures never hold a write of the progress back, and the reverse.
//
// Usage: node <plugin root>/scripts/usage.mjs add <plan-dir> [--json '<object>']
// Reads one record, or { "records": [ … ] } for several, on standard input (or in --json), and adds them under one lock.
// Standard input takes the brace-free form of scripts/payload.mjs (1.1.0: the pilot pours the text the workflow returns in
// "pour") or a JSON object (the mod); --json a JSON object. The records are written below as JSON objects.
// Exit codes: 0 written; 1 refused (usage.json in an unknown format, an invalid record, the lock held for more than 20 s),
// usage.json unchanged; 2 invalid call.
//
// The records, each with its kind:
//   tokens    { kind: "tokens", run, pilot_model?, sums: [ { agent, task?, step?, role?, parent?, effort?, model, requests, input_tokens,
//               output_tokens, cache_read_input_tokens, cache_creation_input_tokens } ] }
//             written by the mod (hooks/register.tsx, from the turn.step events), in batches: each line is what one agent
//             (agent: its agentId) or the pilot (agent: null) spent on one model since the previous batch, added to the run's
//             sums. task and step: the task and the step of the agent, when the mod could tie it (hooks/usage-model.mjs
//             noteTie: tieOf, from a progress.mjs step command, else tieOfPrompt, from the opening words of a prompt);
//             a later batch can give them for an agent already counted. role (the type it was launched as), parent (the agent
//             that launched it, null for the pilot session) and effort (its last request's): 1.1.0, from the engine. pilot_model: the model of the pilot session.
//   silence   { kind: "silence", run, task, step, agent?, from, to?, cause }   (V10)
//             a task or an agent without activity, from <date> to <date> (null or absent: still silent), and its cause; a
//             record with the same task, step, agent and from replaces the earlier one (the silence goes on, then ends).
//   workflow  { kind: "workflow", run, measure, value, task?, step?, unit?, note? }   (V12)
//             a measure of the workflow that the pilot pours at the end of a run, dated by this script (at). A record with the
//             same run, measure, task and step replaces the earlier one, so that pouring a run twice counts it once. The
//             workflow (run-phase.js, key "measures") returns its records ready, without the run, and the number of the run
//             it opened in "run": the batch { "run": <run>, "records": <measures> } is poured, the run of the batch standing
//             for the records that carry none. Since 1.1.0 the workflow also returns that batch already written in the
//             brace-free form ("pour", its lines), which the pilot copies as it is.
//   harness   { kind: "harness", run, task, step, note }   (V19)
//             a note an agent gave on what the tooling did to it (the `harness` of the workflow's return, V18). The pilot pours
//             them with the measures: { "run": <run>, "records": <measures>, "harness": <harness> }, the `harness` of the return
//             ({ <task>: [ { step, note } ] }) as it is, each note becoming one record of the run of the batch. A note with the
//             same task, step and text as an earlier one of the run is not added again.
//   receipt   { kind: "receipt", run, placed, reason? }   (V19)
//             written once per run by the mod (hooks/register.tsx) of the session that ran the run's agents (one where an
//             agent tied to a task of the plan was active since the run started: the pilot's, never a session that only
//             follows the plan), when it sees the run end in progress.json: whether $.ui.place placed the receipt of the run in the conversation (placed: true or
//             false) and, if not, why (reason). A later one for the same run replaces it.
// The pour of the pilot (a batch with a run) prints a second line, on the receipt of that run as the file holds it after the
// write: "receipt: placed …" (RECEIPT_PLACED), "receipt: not placed …" (RECEIPT_NOT_PLACED) or "receipt: none …" (RECEIPT_NONE).
// run: the number of the run in progress.json (an integer from 1). Dates: ISO 8601.
//
// The file, format orchestre-usage/1:
//   { format, plan, updated, runs: [ { run, plugin, pilot_model, updated, tokens, silences, workflow, harness, receipt } ] },
//   runs by number. harness: [ { task, step, note } ]; receipt: { at, placed, reason } or null. A run written before V19 has
//   neither key: read as [] and null.
//   plugin: the version of the plugin that wrote last (its .claude-plugin/plugin.json); pilot_model: the last given.
//   tokens: { total, pilot, models: { <model>: Sums }, agents: { <agentId>: Sums & { task, step, role, parent, effort, model } },
//             tasks: { <task>: { <step>: Sums } } }, Sums = { requests, input_tokens, output_tokens,
//             cache_read_input_tokens, cache_creation_input_tokens }. pilot: the requests without an agent; tasks: the agents
//             tied to a task and a step, summed again at each write from agents.
//
// Guarantees: lock plans/<name>/.usage.lock (a writer waits, and refuses after 20 s; a lock whose process no longer runs is
// removed); write to .usage.<pid>.tmp then rename; files always in the main checkout, even when called from a worktree;
// usage.json, .usage.lock and .usage.*.tmp added to .git/info/exclude if git does not already ignore them.
// usage.json unreadable (not JSON, not an object): rebuilt, without an error. In another format: refused and left as it is.
import { readFileSync, writeFileSync, existsSync, openSync, closeSync, writeSync, renameSync, unlinkSync, statSync, mkdirSync, appendFileSync, realpathSync } from 'node:fs'
import { join, resolve, relative, dirname, isAbsolute, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readData } from './payload.mjs'

export const FORMAT = 'orchestre-usage/1'
export const FILE = 'usage.json'
export const KINDS = ['tokens', 'silence', 'workflow', 'harness', 'receipt']
// The starts of the line on the receipt that the pilot's pour prints; skills/run/SKILL.md cites them
export const RECEIPT_PLACED = 'receipt: placed in the conversation by /progress'
export const RECEIPT_NOT_PLACED = 'receipt: not placed'
export const RECEIPT_NONE = 'receipt: none recorded'
export const COUNTS = ['requests', 'input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']

class Refusal extends Error { constructor(m) { super(m); this.code = 1 } }
class UsageError extends Error { constructor(m) { super(m); this.code = 2 } }
const refuse = m => { throw new Refusal(m) }
const attempt = f => { try { return f() } catch { return null } }
const readOrNull = f => attempt(() => readFileSync(f, 'utf8'))
const ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
const git = (args, cwd) => execFileSync('git', args, { cwd, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const real = p => attempt(() => realpathSync(p)) || resolve(p)
const HERE = dirname(fileURLToPath(import.meta.url))

// ISO 8601 date with the machine's time zone, to the second, as progress.mjs writes it
function now(d = new Date()) {
  const p = n => String(n).padStart(2, '0'), o = -d.getTimezoneOffset(), a = Math.abs(o)
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o >= 0 ? '+' : '-'}${p(Math.floor(a / 60))}:${p(a % 60)}`
}

// The version of this plugin, from its manifest; null when it cannot be read
const pluginVersion = () => attempt(() => { const v = JSON.parse(readFileSync(join(HERE, '..', '.claude-plugin', 'plugin.json'), 'utf8')).version; return typeof v === 'string' && v ? v : null })

// The plan, in the main checkout (the first block of « git worktree list --porcelain », as progress.mjs and status.mjs)
function locate(arg) {
  if (!arg) throw new UsageError('give the folder of the plan: plans/<name>')
  const cwd = process.cwd()
  const here = attempt(() => git(['rev-parse', '--show-toplevel'], cwd).trim())
  if (!here) throw new UsageError('not in a git repository')
  const main = real((attempt(() => git(['worktree', 'list', '--porcelain'], cwd)) || '').match(/^worktree (.+)$/m)?.[1] || here)
  const abs = resolve(cwd, arg)
  let rel = null
  for (const base of [real(here), main]) {
    const r = existsSync(abs) ? relative(base, real(abs)) : null
    if (r != null && !r.startsWith('..') && !isAbsolute(r)) { rel = r; break }
  }
  if (rel == null) rel = relative(main, resolve(main, arg))
  const dir = join(main, rel)
  if (!existsSync(join(dir, 'tasks'))) throw new UsageError(`plan not found in this checkout: ${arg}`)
  return { root: main, dir, rel: rel.split(sep).join('/') || '.' }
}

// usage.json and its working files out of git, as progress.mjs does for progress.json
function excludeFromGit(ctx) {
  const common = attempt(() => git(['rev-parse', '--git-common-dir'], ctx.root).trim())
  if (!common) return
  const ignored = p => attempt(() => git(['check-ignore', '-q', p], ctx.root)) != null
  const missing = [[FILE, FILE], ['.usage.lock', '.usage.lock'], ['.usage.0.tmp', '.usage.*.tmp']].filter(([ex]) => !ignored(`${ctx.rel}/${ex}`)).map(([, m]) => `/${ctx.rel}/${m}`)
  if (!missing.length) return
  const f = join(resolve(ctx.root, common), 'info', 'exclude'), before = readOrNull(f) || ''
  mkdirSync(dirname(f), { recursive: true })
  appendFileSync(f, `${before && !before.endsWith('\n') ? '\n' : ''}# orchestre: measures of plan ${ctx.rel}, outside git\n${missing.join('\n')}\n`)
}

// Lock: exclusive creation, as progress.mjs. A lock whose process still runs is never removed: the writer waits, then refuses
// after 20 s. One whose process no longer runs, or without a pid and older than a minute, is removed.
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
function underLock(ctx, fn) {
  const p = join(ctx.dir, '.usage.lock'), deadline = Date.now() + 20000
  for (;;) {
    try { const fd = openSync(p, 'wx'); writeSync(fd, `${process.pid}\n`); closeSync(fd); break } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const pid = Number((readOrNull(p) || '').split('\n')[0]) || 0, age = attempt(() => Date.now() - statSync(p).mtimeMs)
      if (pid ? !alive(pid) : (age != null && age > 60000)) { attempt(() => unlinkSync(p)); continue }
      if (Date.now() > deadline) refuse(`lock ${ctx.rel}/.usage.lock held by process ${pid || '?'} for more than 20 s; if it no longer runs, delete the file`)
      sleep(10 + Math.floor(Math.random() * 30))
    }
  }
  try { return fn() } finally { attempt(() => unlinkSync(p)) }
}

// ─── Records ────────────────────────────────────────────────────────────────────────────────────────────────────
const isCount = v => Number.isInteger(v) && v >= 0
const isText = v => typeof v === 'string' && v.trim() !== ''
const isTextOrNull = v => v == null || isText(v)
const isDate = v => isText(v) && !Number.isNaN(Date.parse(v))
const zero = () => Object.fromEntries(COUNTS.map(k => [k, 0]))
const add = (into, s) => { for (const k of COUNTS) into[k] = (into[k] || 0) + s[k] }

// What is wrong with a record, [] if nothing; at: its place in the input
export function check(r, at = 'record') {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return [`${at}: an object is expected`]
  const err = []
  if (!KINDS.includes(r.kind)) return [`${at}.kind: ${JSON.stringify(r.kind)} is not one of ${KINDS.join(', ')}`]
  if (!Number.isInteger(r.run) || r.run < 1) err.push(`${at}.run: an integer from 1 is expected`)
  if (r.kind === 'tokens') {
    if (!isTextOrNull(r.pilot_model)) err.push(`${at}.pilot_model: a text or null is expected`)
    if (!Array.isArray(r.sums)) err.push(`${at}.sums: a list is expected`)
    else r.sums.forEach((s, i) => {
      const w = `${at}.sums[${i}]`
      if (!s || typeof s !== 'object') { err.push(`${w}: an object is expected`); return }
      if (!isTextOrNull(s.agent)) err.push(`${w}.agent: a text or null is expected`)
      for (const k of ['task', 'step', 'role', 'parent', 'effort']) if (!isTextOrNull(s[k])) err.push(`${w}.${k}: a text or null is expected`)
      if (!isText(s.model)) err.push(`${w}.model: a text is expected`)
      for (const k of COUNTS) if (!isCount(s[k])) err.push(`${w}.${k}: an integer from 0 is expected`)
    })
  } else if (r.kind === 'silence') {
    for (const k of ['task', 'step', 'agent']) if (!isTextOrNull(r[k])) err.push(`${at}.${k}: a text or null is expected`)
    if (!isDate(r.from)) err.push(`${at}.from: a date is expected`)
    if (r.to != null && !isDate(r.to)) err.push(`${at}.to: a date or null is expected`)
    if (!isText(r.cause)) err.push(`${at}.cause: a text is expected`)
  } else if (r.kind === 'harness') {
    for (const k of ['task', 'step', 'note']) if (!isText(r[k])) err.push(`${at}.${k}: a text is expected`)
  } else if (r.kind === 'receipt') {
    if (typeof r.placed !== 'boolean') err.push(`${at}.placed: true or false is expected`)
    if (!isTextOrNull(r.reason)) err.push(`${at}.reason: a text or null is expected`)
  } else {
    if (!isText(r.measure)) err.push(`${at}.measure: a text is expected`)
    if (!(r.value === null || typeof r.value === 'string' || (typeof r.value === 'number' && Number.isFinite(r.value)))) err.push(`${at}.value: a number, a text or null is expected`)
    for (const k of ['task', 'step', 'unit', 'note']) if (!isTextOrNull(r[k])) err.push(`${at}.${k}: a text or null is expected`)
  }
  return err
}

const emptyRun = run => ({ run, plugin: null, pilot_model: null, updated: null, tokens: { total: zero(), pilot: zero(), models: {}, agents: {}, tasks: {} }, silences: [], workflow: [], harness: [], receipt: null })
const emptyDoc = rel => ({ format: FORMAT, plan: rel, updated: null, runs: [] })

// Adds a valid record to the document, in memory
export function apply(doc, r, { plugin = null, at = now() } = {}) {
  let run = doc.runs.find(x => x.run === r.run)
  if (!run) { run = emptyRun(r.run); doc.runs.push(run); doc.runs.sort((a, b) => a.run - b.run) }
  if (plugin) run.plugin = plugin
  run.updated = at
  if (r.kind === 'tokens') {
    if (r.pilot_model) run.pilot_model = r.pilot_model
    const t = run.tokens
    for (const s of r.sums) {
      add(t.total, s)
      add((t.models[s.model] ??= zero()), s)
      if (s.agent == null) { add(t.pilot, s); continue }
      const a = (t.agents[s.agent] ??= { task: null, step: null, role: null, parent: null, effort: null, model: null, ...zero() })
      add(a, s)
      a.model = s.model
      if (s.task) a.task = s.task
      if (s.step) a.step = s.step
      for (const k of ['role', 'parent', 'effort']) if (s[k]) a[k] = s[k]
    }
    // By task and step: summed again from the agents, so that a tie given after the first batch counts its earlier requests
    t.tasks = {}
    for (const a of Object.values(t.agents)) if (a.task && a.step) add(((t.tasks[a.task] ??= {})[a.step] ??= zero()), a)
  } else if (r.kind === 'silence') {
    const s = { task: r.task ?? null, step: r.step ?? null, agent: r.agent ?? null, from: r.from, to: r.to ?? null, cause: r.cause }
    const i = run.silences.findIndex(x => x.task === s.task && x.step === s.step && x.agent === s.agent && x.from === s.from)
    if (i >= 0) run.silences[i] = s
    else run.silences.push(s)
  } else if (r.kind === 'harness') {
    const h = { task: r.task, step: r.step, note: r.note }
    run.harness = Array.isArray(run.harness) ? run.harness : []
    if (!run.harness.some(x => x.task === h.task && x.step === h.step && x.note === h.note)) run.harness.push(h)
  } else if (r.kind === 'receipt') {
    run.receipt = { at, placed: r.placed, reason: r.reason ?? null }
  } else {
    const w = { at, measure: r.measure, value: r.value, task: r.task ?? null, step: r.step ?? null, unit: r.unit ?? null, note: r.note ?? null }
    const i = run.workflow.findIndex(x => x.measure === w.measure && x.task === w.task && x.step === w.step)
    if (i >= 0) run.workflow[i] = w
    else run.workflow.push(w)
  }
  doc.updated = at
  return doc
}

// The line on the receipt of run n, as the document holds it: what the pilot reads after its pour (skills/run/SKILL.md, point 4)
export function receiptLine(doc, n) {
  const r = doc.runs.find(x => x.run === n)?.receipt
  if (r && r.placed === true) return `${RECEIPT_PLACED} for run ${n}`
  if (r && r.placed === false) return `${RECEIPT_NOT_PLACED} for run ${n}${r.reason ? ` (${r.reason})` : ''}`
  return `${RECEIPT_NONE} for run ${n}`
}

// The records of a batch: { records: [ … ] } and, for the pilot's pour, the `harness` of the workflow's return
// ({ <task>: [ { step, note } ] }), one record per note; the run of the batch for the records that carry none
function recordsOf(E) {
  const batch = E.records !== undefined || E.harness !== undefined
  if (!batch) return { batch, records: [E], err: check(E, 'record') }
  const err = []
  const given = E.records === undefined ? [] : Array.isArray(E.records) ? E.records : (err.push('records: a list is expected'), [])
  const notes = [], places = []
  if (E.harness !== undefined) {
    if (!E.harness || typeof E.harness !== 'object' || Array.isArray(E.harness)) err.push('harness: an object { <task>: [ { step, note } ] } is expected')
    else for (const [task, list] of Object.entries(E.harness)) {
      if (!Array.isArray(list)) { err.push(`harness.${task}: a list is expected`); continue }
      list.forEach((h, i) => { notes.push({ kind: 'harness', task, step: h?.step, note: h?.note }); places.push(`harness.${task}[${i}]`) })
    }
  }
  const withRun = r => (r && typeof r === 'object' && !Array.isArray(r) && r.run === undefined && E.run !== undefined ? { ...r, run: E.run } : r)
  const records = [...given, ...notes].map(withRun)
  err.push(...records.flatMap((r, i) => check(r, i < given.length ? `records[${i}]` : places[i - given.length])))
  return { batch, records, err }
}

// usage.json as found: null if absent; { rebuilt } if unreadable; refused if in another format
function load(ctx) {
  const f = join(ctx.dir, FILE)
  if (!existsSync(f)) return { doc: null }
  let doc
  try { doc = JSON.parse(readFileSync(f, 'utf8')) } catch { return { doc: null, rebuilt: true } }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { doc: null, rebuilt: true }
  if (doc.format !== FORMAT) refuse(`${ctx.rel}/${FILE} is in format ${JSON.stringify(doc.format ?? null)}, this script writes ${FORMAT}: left as it is, nothing written. Update the orchestre plugin, or move the file away`)
  if (!Array.isArray(doc.runs)) return { doc: null, rebuilt: true }
  return { doc }
}

// The brace-free form of payload.mjs (1.1.0) or a JSON object on standard input, a JSON object in --json
const EXPECTED = 'data expected on standard input (key/value lines or a JSON object), or a JSON object in --json'
function input(json) {
  const source = json != null ? '--json' : 'standard input'
  if (json == null && process.stdin.isTTY) throw new UsageError(EXPECTED)
  const raw = json != null ? json : attempt(() => readFileSync(0, 'utf8')) || ''
  if (!raw.trim()) throw new UsageError(EXPECTED)
  try { return readData(raw, source) } catch (e) { throw new UsageError(e.message) }
}

const USAGE = "usage: usage.mjs add <plan-dir> [--json '<object>']; a record, or { records: [ … ] }, as key/value lines or a JSON object on standard input, or a JSON object in --json"
function main() {
  const argv = process.argv.slice(2)
  if (argv[0] !== 'add') throw new UsageError(USAGE)
  const ji = argv.indexOf('--json')
  if (ji >= 0 && ji + 1 >= argv.length) throw new UsageError('--json: JSON object expected after the option')
  const arg = argv.slice(1).find((a, i, xs) => !a.startsWith('--') && xs[i - 1] !== '--json')
  const ctx = locate(arg)
  const E = input(ji >= 0 ? argv[ji + 1] : null)
  // { run, records, harness }: the run of the batch, for the records that do not carry their own (the pilot pours the measures
  // and the harness notes of the workflow so)
  const { batch, records, err } = recordsOf(E)
  if (err.length) refuse(`record refused, ${FILE} unchanged:\n${err.slice(0, 12).map(e => '  - ' + e).join('\n')}`)
  excludeFromGit(ctx)
  const plugin = pluginVersion()
  const { rebuilt, written } = underLock(ctx, () => {
    const { doc, rebuilt } = load(ctx)
    const next = doc ?? emptyDoc(ctx.rel)
    for (const r of records) apply(next, r, { plugin })
    const tmp = join(ctx.dir, `.usage.${process.pid}.tmp`)
    try { writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n'); renameSync(tmp, join(ctx.dir, FILE)) } finally { attempt(() => unlinkSync(tmp)) }
    return { rebuilt: !!rebuilt, written: next }
  })
  console.log(`usage: ${records.length} record${records.length > 1 ? 's' : ''} added to ${ctx.rel}/${FILE}${rebuilt ? ` (${FILE} was unreadable: rebuilt)` : ''}`)
  // The pilot's pour (a batch with its run): whether the mod placed the receipt of that run, read under the same lock
  if (batch && Number.isInteger(E.run) && E.run >= 1) console.log(receiptLine(written, E.run))
  return 0
}

const launched = process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))
if (launched) {
  try { process.exitCode = main() } catch (e) {
    if (e instanceof Refusal || e instanceof UsageError) { console.error(`usage: ${e.message}`); process.exitCode = e.code } else { console.error(`usage: unexpected error, nothing is written: ${(e && e.stack) || e}`); process.exitCode = 1 }
  }
}
