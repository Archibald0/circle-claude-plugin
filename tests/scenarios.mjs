import fs from 'node:fs'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
const SRC = process.argv[2]
const src = fs.readFileSync(SRC, 'utf8')
for (const bad of ['Date.now', 'Math.random', 'new Date(', 'require(', 'import ']) assert.ok(!src.includes(bad), `forbidden: ${bad}`)
// The reader of the brace-free form of progress commands (1.1.0), which progress.mjs imports; the workflow carries its writer
const { readPayload, writePayload } = await import(pathToFileURL(join(resolve(dirname(SRC), '..'), 'scripts', 'payload.mjs')).href)
// The progress commands parse() met, by subcommand (and step), for the scenario that checks every builder was played
const seenCommands = new Set()
// Every prompt the workflow sent to an agent in the scenarios, for the check of the version stories (VS1)
const seenPrompts = []
const body = src.replace(/^export const meta = /m, 'const meta = ')
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const run = new AsyncFunction('args', 'agent', 'phase', 'log', body)
// Fingerprint of the plan-lint output the plan-reader copies (0.18.1), taken from the workflow itself. An answer of the
// plan-reader without a "digest" key gets the right one: the scenarios play a faithful copy unless they say otherwise
// (a digest of another plan, or the key present without a value)
const planDigest = new Function(src.match(/\nfunction planDigest\(p\) \{\n[\s\S]*?\n\}/)[0] + '\nreturn planDigest')()
// Likewise (0.19.0): an answer of the verifier without a "scope" key gets a faithful copy of plan-lint --scope for the task and
// the branch of its instruction, nothing outside the owned files; a pass of the evaluator without a "proofs" key gets a proof
// by the diff. A scenario that plays something else gives the key, even without a value
const scopeDigest = new Function(src.match(/\nfunction scopeDigest\(p\) \{\n[\s\S]*?\n\}/)[0] + '\nreturn scopeDigest')()
const sealScope = s => ({ ...s, digest: scopeDigest(s) })
const scopeIn = prompt => {
  const m = String(prompt).match(/ --scope (\S+) --branch (\S+) --integration /)
  assert.ok(m, 'verifier without a scope command: ' + String(prompt).slice(0, 200))
  return sealScope({ task: m[1], branch: m[2], files: [], outside: [], tests_removed: [], skips_added: [] })
}
const PROOFS = [{ criterion: 'every criterion of the definition of done', by: 'diff', ref: 'src/a.ts:1' }]
// Likewise (0.20.0): every JSON of a progress command carries "_digest", checked by parse below; a close agent that reports
// progress_ok=true without a "close" key gets a faithful copy of the output of close, from the input of its instruction and
// the commit, rejected and discarded of its answer
const payloadDigest = new Function(src.match(/\nfunction payloadDigest\(p, skip = '_digest'\) \{\n[\s\S]*?\n\}/)[0] + '\nreturn payloadDigest')()
const closeIn = prompt => joinedClose(progressCommands(prompt).map(parse))
// The data of the close among the parsed commands of an instruction: the close command, or the close in parts (1.1.0) joined,
// each part in order and the whole checked against its _digest, as progress.mjs joins them
function joinedClose(parsed) {
  const cs = parsed.filter(x => x.cmd === 'close')
  if (!cs.length) return undefined
  if (!('part' in cs[0].E)) { assert.equal(cs.length, 1, 'one close command, or parts'); return cs[0].E }
  const n = cs[0].E.parts
  assert.deepEqual(cs.map(x => [x.E.task, x.E.close, x.E.part, x.E.parts]), cs.map((x, i) => [cs[0].E.task, cs[0].E.close, i + 1, n]), 'the parts of one close, in order')
  const { _digest, ...E } = readPayload(cs.map(x => x.E.text).join(''))
  assert.equal(_digest, cs[0].E.close); assert.equal(_digest, payloadDigest(E))
  return E
}
const sealClose = (E, a) => { const o = { task: E.task, status: E.status, commit: a.commit ?? 'p1', rejected: a.rejected || [], discarded: a.discarded || [], issues: [], pending: [], message: `${E.task} ${E.status}` }; return { ...o, digest: payloadDigest(o, 'digest') } }
// Likewise (0.20.0): a plan-reader that opens the run (run_start_ok=true) with neither an "apply" nor an "apply_ok" key gets a
// faithful output of apply without a ruling, when its instruction has the apply command
const sealApply = o => ({ ...o, digest: payloadDigest(o, 'digest') })
const NO_RULING = sealApply({ applied: [], rejected: [], discarded: [], amended: [], added_tasks: [], commit: null, message: 'no ruling to apply' })
const applyCmdIn = prompt => (String(prompt).match(/~~~sh\n(node "?[^\n"]*progress\.mjs"? apply [^\n]*)\n~~~/) || [])[1] || null
// The line progress.mjs run-start prints, for the first run of the plan, with the phase and the mode of the instruction
const RUN_START_LINE = prompt => { const m = String(prompt).match(/\nphase (\d+)\nmode (\w+)\n/); return `progress: run 1 opened (phase ${m ? m[1] : 1}, mode ${m ? m[2] : 'phase'})` }
const sealed = (k, a, prompt) => {
  if (!a || typeof a !== 'object') return a
  if (k.startsWith('plan-reader')) {
    const b0 = 'digest' in a ? a : { ...a, digest: planDigest(a) }
    // V15: a plan reader that opened the run copies the line of run-start, unless the scenario gives the key
    const b = a.run_start_ok === true && !('run_start_output' in a) ? { ...b0, run_start_output: RUN_START_LINE(prompt) } : b0
    return a.run_start_ok === true && !('apply' in a) && !('apply_ok' in a) && applyCmdIn(prompt) ? { ...b, apply_ok: true, apply: NO_RULING } : b
  }
  if (k.endsWith(' · verification') && !('scope' in a)) return { ...a, scope: scopeIn(prompt) }
  if (k.endsWith(' · evaluation') && a.verdict === 'pass' && !('proofs' in a)) return { ...a, proofs: PROOFS }
  if (k.endsWith(' · progress') && a.progress_ok === true && !('close' in a) && closeIn(prompt)) return { ...a, close: sealClose(closeIn(prompt), a) }
  return a
}
// lint is required since 0.12.0 (/orchestre:run passes it): no default path any more
const ARGS = { plan: 'plans/p', phase: 1, mode: 'phase', parallelism: 4, integration: 'plan/p', max_fixes: 2, escalation: ['sonnet', 'opus'], lint: '/plug/scripts/plan-lint.mjs' }
// T00 without a model (plan from before 0.11.0): worker on sonnet, fixes along the ladder, without the replanner's choice;
// the M* scenarios play tasks that have a model
const T00 = { id: 'T00', title: 'Tooling', file: 'plans/p/tasks/T00.md', phase: 1, depends_on: [], resources: ['local-db', 'port-3000'], status: 'todo', verification: ['sh scripts/typecheck.sh', 'sh scripts/e2e-local.sh'] }
const T01 = { id: 'T01', title: 'Foundations', file: 'plans/p/tasks/T01.md', phase: 1, model: 'opus', depends_on: ['T00'], resources: ['local-db', 'port-3000'], status: 'todo', verification: ['pnpm test'] }
// Copies: the workflow amends verification and depends_on in memory
const plan = (...ts) => ({ ok: true, tasks: ts.map(t => ({ ...t })) })
const report = (n, extra = {}) => ({ status: 'done', summary: `report ${n}: 96/96 three times`, branch: 'task/T00', commit: 'c' + n, path: '/repo', findings: [{ category: 'Verified commands', content: 'routes prewarmed ' + n }], deviations: [], ...extra })
const ok = (x) => ({ ok: true, results: [{ command: 'sh scripts/typecheck.sh', code: 0, excerpt: 'tsc ' + x }, { command: 'sh scripts/e2e-local.sh', code: 0, excerpt: '96 passed ' + x }] })
const SOK = { ok: true, commit: 's1', rejected: [] }
const MOK = { ok: true, merged: true, check_ok: true, commit: 'm1' }
const NOTHING = { major: false, entries: [], issues: [] }
// The replanner keeps these reviews asked by the worker (0.23.0)
const KEEP = (...ds) => ({ ...NOTHING, reviews: ds.map(d => ({ deviation: d, review: d })) })
const DEVIATION = [{ type: 'deviation', description: 'isSuperAdmin optional in UpdateUserSchema' }]
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
let last = null
async function scenario(name, q, args = {}) {
  const calls = [], logs = [], unexpected = [], cut = []
  const agent = async (prompt, opts = {}) => {
    calls.push({ prompt, opts }); seenPrompts.push({ label: opts.label, prompt })
    const k = opts.label
    cut.push(...cutPayloads(prompt).map(v => `${k}: ${v}`))
    if (!(k in q) || !q[k].length) { unexpected.push(k); throw new Error(`[${name}] unexpected call: ${k}`) }
    const v = q[k].shift()
    return sealed(k, typeof v === 'function' ? await v(prompt, opts) : v, prompt)
  }
  const res = await run({ ...ARGS, ...args }, agent, () => {}, (m) => logs.push(m))
  last = res
  // The workflow catches an agent that throws where only the display is at stake (the clerk of a task start, of the run end):
  // a call without an answer must not pass for such a failure
  assert.deepEqual(unexpected, [], `[${name}] call without an answer`)
  assert.deepEqual(cut, [], `[${name}] progress payload cut by "…" that the prompt gives longer`)
  return { res, calls, logs, q }
}
const byLabel = (calls, l) => calls.filter(c => c.opts.label === l)
const idx = (calls, l) => calls.findIndex(c => c.opts.label === l)
const drained = (name, q) => { for (const k in q) assert.equal(q[k].length, 0, `${name}: answer not consumed for ${k}`) }
let n = 0
// node tests/scenarios.mjs <workflow> [<prefixes>]: only the cases whose id starts with one of the comma-separated prefixes (CH,X3)
const ONLY = process.argv[3] ? process.argv[3].split(',') : null
async function test(name, fn) {
  if (ONLY && !ONLY.some(p => name.startsWith(p))) return
  last = null
  try { await fn(); n++; console.log('ok ·', name) } catch (e) { console.log('FAILED ·', name, '\n', JSON.stringify(last, null, 1)); throw e }
}
// T00 merged without a story, with possible deviations; T01 likewise
const t00 = (deviations = [], merge = MOK) => ({ 'T00 · worker': [report(0, { deviations })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [merge] })
const t01 = () => ({ 'T01 · worker': [report(1, { branch: 'task/T01' })], 'T01 · verification': [ok(2)], 'T01 · evaluation': [{ verdict: 'pass' }], 'T01 · merge': [MOK], 'T01 · progress': [SOK] })
const RP_E = { major: true, entries: [{ type: 'deviation', severity: 'major', description: 'contract widened' }], issues: [{ title: 'UpdateUserSchema contract', context: 'isSuperAdmin optional', options: [
  { id: 'A', description: 'Keep optional and test rule (d)', impact: 'one more test', recommended: true,
    entries: [{ type: 'debt', severity: 'minor', description: 'document the contract' }],
    added_tasks: [{ id: 'T00C', title: 'Rule d test', phase: 0, content: '---\nid: T00C\nphase: 0\nmodel: sonnet\n---\n' }],
    amendments: [{ id: 'T01', verification: ['pnpm test:rule-d'], definition_of_done: ['rule (d) is tested'], reason: 'security rule without a test' }] },
  { id: 'B', description: 'Make the field required', impact: 'breaks partial calls', recommended: false } ] }] }

// ——— Non-regression v0.3 ———
await test('A: T00 blocked after 2 rejections, T01 not started', async () => {
  const { res, calls, q } = await scenario('A', {
    'plan-reader': [plan(T00, T01)], 'T00 · worker': [report(0)],
    'T00 · verification': [ok(1), ok(2), { ok: false, results: [{ command: 'sh scripts/e2e-local.sh', code: 1, excerpt: '95 passed, 1 failed' }], failures: [{ command: 'sh scripts/e2e-local.sh', excerpt: 'ECONNRESET /healthz' }] }],
    // B1 is [code]: a text-only rejection would keep the task's model (V23), and this case is about the ladder
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['[code] A1', '[test] A2'] }, { verdict: 'fail', gaps: ['[code] B1'] }],
    'T00 · fix 1': [report(1)], 'T00 · fix 2': [report(2)],
    'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  const t = res.tasks.find(x => x.id === 'T00')
  assert.equal(res.status, 'partial'); assert.equal(t.status, 'blocked'); assert.equal(t.attempts, 3)
  assert.deepEqual(t.blocker, ['sh scripts/e2e-local.sh: ECONNRESET /healthz'])
  assert.deepEqual(t.rejections, [{ attempt: 1, by: 'evaluation', gaps: ['[code] A1', '[test] A2'] }, { attempt: 2, by: 'evaluation', gaps: ['[code] B1'] }])
  assert.deepEqual(res.not_started, ['T01'])
  assert.equal(byLabel(calls, 'T00 · fix 1')[0].opts.model, 'sonnet'); assert.equal(byLabel(calls, 'T00 · fix 2')[0].opts.model, 'opus')
  const ev = byLabel(calls, 'T00 · evaluation')
  assert.ok(ev[0].prompt.includes('96 passed 1') && !ev[0].prompt.includes('96 passed 2'))
  assert.ok(ev[1].prompt.includes('96 passed 2') && ev[1].prompt.includes('report 1: 96/96') && ev[1].prompt.includes('not a proof'))
  const rp = byLabel(calls, 'T00 · replanning')[0]
  assert.equal(rp.opts.model, 'opus'); assert.ok(rp.prompt.includes(', in /repo') && rp.prompt.includes('plans/p/tasks/T00.md'), 'replan: path of the unmerged work')
  const sc = byLabel(calls, 'T00 · progress')[0]
  assert.ok(sc.opts.schema.required.includes('ok'), 'scribe: schema')
  assert.ok(sc.prompt.includes('rejection · minor') && sc.prompt.includes('"[code] A1"') && sc.prompt.includes('this blocker') && !sc.prompt.includes('plan-lint.mjs'), 'scribe: rejections and blocker, no plan-lint without a creation')
  drained('A', q)
})
await test('B: T00 merged after 1 rejection + flaky, T01 blocked by its worker', async () => {
  const { res, calls, q } = await scenario('B', {
    'plan-reader': [plan(T00, T01)], 'T00 · worker': [report(0)],
    'T00 · verification': [ok(1), { ...ok(2), flaky: ['journal.spec.ts:53'] }],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['[code] C1'] }, { verdict: 'pass' }],
    'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · progress': [SOK],
    'T01 · worker': [{ status: 'blocked', summary: 'blocked', branch: 'task/T01', path: '/repo', blocker: 'ambiguous schema' }],
    'T01 · replanning': [NOTHING], 'T01 · progress': [SOK] })
  const t0 = res.tasks.find(x => x.id === 'T00'), t1 = res.tasks.find(x => x.id === 'T01')
  assert.equal(res.status, 'partial'); assert.equal(t0.status, 'merged'); assert.equal(t0.attempts, 2); assert.ok(!('blocker' in t0))
  assert.deepEqual(t0.rejections, [{ attempt: 1, by: 'evaluation', gaps: ['[code] C1'] }]); assert.deepEqual(t0.flaky, ['journal.spec.ts:53'])
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('rejection · minor') && sc.includes('Flaky tests') && !sc.includes('this blocker'))
  assert.equal(t1.status, 'blocked'); assert.deepEqual(t1.blocker, ['ambiguous schema'])
  drained('B', q)
})
await test('C: verifier without an answer then success; integrator in the v0.3 format', async () => {
  const { res, q } = await scenario('C', {
    'plan-reader': [plan(T00)], 'T00 · worker': [report(0)],
    'T00 · verification': [null, ok(2)], 'T00 · evaluation': [{ verdict: 'pass' }],
    'T00 · fix 1': [report(1)], 'T00 · merge': [{ ok: true }], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(res.tasks[0].status, 'merged')
  assert.deepEqual(res.tasks[0].rejections, [{ attempt: 1, by: 'verification', gaps: ['verifier without an answer'] }])
  drained('C', q)
})
await test('D: unverifiable criterion → blind spot and replanning, without a fail or a duplicate', async () => {
  const UV = 'typecheck.sh from a worktree: the task runs in the main checkout'
  const { res, calls, q } = await scenario('D', {
    'plan-reader': [plan(T00)], 'T00 · worker': [report(0)],
    'T00 · verification': [{ ...ok(1), flaky: ['journal.spec.ts:53'] }, { ...ok(2), flaky: ['journal.spec.ts:53'] }],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'], unverifiable: [UV] }, { verdict: 'pass', unverifiable: [UV] }],
    'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  const t = res.tasks[0]
  assert.equal(res.status, 'finished'); assert.equal(t.status, 'merged'); assert.deepEqual(t.unverifiable, [UV])
  assert.ok(byLabel(calls, 'T00 · replanning')[0].prompt.includes(UV), 'replan: unverifiable criterion passed on')
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('blind-spot · minor') && sc.split(UV).length === 2 && sc.split('journal.spec.ts:53').length === 2)
  drained('D', q)
})

// ——— v0.4: auto-decisions and guardrails ———
await test('E: autonomous, recommended option taken automatically (amendment, added task brought back to the current phase)', async () => {
  const { res, calls, q } = await scenario('E', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [RP_E], 'T00 · progress': [SOK], ...t01() }, { mode: 'auto' })
  assert.equal(res.status, 'rerun')
  assert.deepEqual(res.auto_decisions, [{ task: 'T00', title: 'UpdateUserSchema contract', option: 'A', description: 'Keep optional and test rule (d)' }])
  const rp = byLabel(calls, 'T00 · replanning')[0]
  assert.equal(rp.opts.model, 'opus'); assert.ok(rp.prompt.includes(', mode auto).') && rp.prompt.includes(', merged into plan/p'))
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  for (const x of ['option A taken automatically (autonomous mode)', '"id":"T00C"', 'phase: 1', 'pnpm test:rule-d', 'amendment · major', 'plan-lint.mjs plans/p --integration plan/p', 'document the contract', 'contract widened', 'git checkout HEAD --'])
    assert.ok(sc.includes(x), 'scribe: ' + x)
  assert.ok(!sc.includes('phase: 0'), 'scribe: past phase corrected')
  assert.ok(byLabel(calls, 'T01 · verification')[0].prompt.includes('pnpm test:rule-d'), 'T01: verification amended')
  assert.ok(byLabel(calls, 'T01 · worker')[0].prompt.includes('Keep optional and test rule (d) (taken automatically)'), 'T01: decision passed on')
  assert.deepEqual(res.added_tasks, [{ id: 'T00C', phase: 1, title: 'Rule d test' }])
  drained('E', q)
})
const issueN = i => ({ title: 'P' + i, context: '', options: [{ id: 'A', description: 'a' + i, recommended: true }, { id: 'B', description: 'b' + i }] })
await test('F: circuit breaker at the 4th issue (cap of 3 by default)', async () => {
  const { res, calls, q } = await scenario('F', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [{ major: true, entries: [], issues: [issueN(1), issueN(2), issueN(3), issueN(4)] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.auto_decisions.length, 3)
  assert.equal(res.stop_issue.title, 'P4'); assert.equal(res.stop_issue.circuit_breaker, true); assert.equal(res.stop_issue.human, false)
  assert.deepEqual(res.not_started, ['T01']); assert.equal(idx(calls, 'T01 · worker'), -1)
  drained('F', q)
})
await test('F2: cap passed as 0, the following issues kept', async () => {
  const { res, q } = await scenario('F2', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [{ major: true, entries: [], issues: [issueN(1), issueN(2)] }], 'T00 · progress': [SOK] }, { mode: 'auto', max_auto_decisions: 0 })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.auto_decisions.length, 0)
  assert.equal(res.stop_issue.title, 'P1'); assert.equal(res.open_issues.length, 1); assert.equal(res.open_issues[0].circuit_breaker, true)
  drained('F2', q)
})
await test('G: human issue in autonomous mode → stop', async () => {
  const { res, calls, q } = await scenario('G', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [{ major: true, entries: [], issues: [{ title: 'Prod access', human: true, options: [] }] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.human, true); assert.equal(res.stop_issue.title, 'Prod access')
  assert.equal(res.auto_decisions.length, 0); assert.equal(idx(calls, 'T01 · worker'), -1)
  drained('G', q)
})
await test('G2: needs-human deviation without a human issue → stop all the same', async () => {
  const { res, q } = await scenario('G2', { 'plan-reader': [plan(T00, T01)], ...t00([{ type: 'needs-human', description: 'API key required' }]), 'T00 · replanning': [{ major: false, entries: [{ type: 'needs-human', severity: 'major', description: 'key' }], issues: [] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.title, 'Human need reported by T00'); assert.ok(res.stop_issue.context.includes('API key required'))
  drained('G2', q)
})
await test('H: post-merge check failed → merged + needs-human + stop', async () => {
  const { res, calls, q } = await scenario('H', { 'plan-reader': [plan(T00, T01)], ...t00([], { ok: false, merged: true, check_ok: false, detail: 'tsc: 2 errors' }), 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.tasks[0].status, 'merged'); assert.equal(res.status, 'awaiting-ruling')
  assert.equal(res.stop_issue.human, true); assert.ok(res.stop_issue.title.includes('Post-merge check'))
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('needs-human') && sc.includes('tsc: 2 errors') && sc.includes('status "merged"'))
  assert.deepEqual(res.not_started, ['T01']); assert.equal(idx(calls, 'T00 · replanning'), -1)
  drained('H', q)
})
await test('H2: merge conflict → blocked', async () => {
  const { res, q } = await scenario('H2', { 'plan-reader': [plan(T00)], ...t00([], { ok: false, merged: false, conflict: true, detail: 'conflict src/a.ts' }), 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'partial'); assert.equal(res.tasks[0].status, 'blocked'); assert.deepEqual(res.tasks[0].blocker, ['merge: conflict src/a.ts'])
  drained('H2', q)
})
await test('I1: by phase, the issue stays open with its actions; task added in phase 2', async () => {
  const rp = { ...RP_E, added_tasks: [{ id: 'T09', title: 'Doc', phase: 2, content: '---\nid: T09\nphase: 2\n---' }] }
  const { res, calls, q } = await scenario('I1', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [rp], 'T00 · progress': [SOK], ...t01() })
  assert.equal(res.status, 'finished'); assert.equal(res.open_issues.length, 1); assert.equal(res.auto_decisions.length, 0)
  assert.equal(res.open_issues[0].options[0].amendments[0].id, 'T01', 'actions kept in the summary of the pilot')
  assert.equal(byLabel(calls, 'T00 · replanning')[0].opts.model, 'opus')
  assert.ok(!byLabel(calls, 'T01 · verification')[0].prompt.includes('pnpm test:rule-d'), 'nothing applied without a ruling')
  assert.deepEqual(res.added_tasks, [{ id: 'T09', phase: 2, title: 'Doc' }])
  drained('I1', q)
})
await test('I2: stop on deviation', async () => {
  const { res, q } = await scenario('I2', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [RP_E], 'T00 · progress': [SOK] }, { mode: 'deviation' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.title, 'UpdateUserSchema contract'); assert.deepEqual(res.not_started, ['T01'])
  drained('I2', q)
})
// 0.20.0: no args.rulings any more. An arg rulings is ignored: no ruling scribe, the plan reader first
const RULING = [{ task: 'T02', title: 'Contract', option: { id: 'B', description: 'Test rule d', entries: [{ type: 'debt', severity: 'minor', description: 'x' }], amendments: [{ id: 'T01', verification: ['pnpm test:d'], reason: 'r' }], added_tasks: [{ id: 'T01B', title: 'Doc', phase: 0, content: '---\nid: T01B\nphase: 0\n---' }] } }]
await test('J: an arg rulings (0.19) is no longer read: no scribe applies a ruling, the plan reader comes first, no option reaches an agent', async () => {
  const { res, calls, q } = await scenario('J', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] }, { rulings: RULING })
  assert.equal(idx(calls, 'plan-reader'), 0); assert.ok(calls.every(c => !c.opts.label.startsWith('ruling ')))
  assert.ok(calls.every(c => !c.prompt.includes('Test rule d') && !c.prompt.includes('pnpm test:d')), 'nothing of the option in a prompt')
  assert.deepEqual(res.rulings_applied, []); assert.equal(res.status, 'finished')
  drained('J', q)
})
await test('K: amendment rejected by the scribe at the close → stop', async () => {
  const { res, calls, q } = await scenario('K', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [RP_E], 'T00 · progress': [{ ok: true, commit: 's', rejected: [{ id: 'T01', reason: 'plan-lint' }] }] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.ok(res.stop_issue.title.includes('rejected')); assert.equal(idx(calls, 'T01 · worker'), -1)
  drained('K', q)
})
await test('K2: scribe without an answer → stop', async () => {
  const { res, q } = await scenario('K2', { 'plan-reader': [plan(T00, T01)], ...t00(), 'T00 · progress': [null] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.title, 'Progress of T00 not committed')
  drained('K2', q)
})
await test('L: two recommended options → stop without a decision', async () => {
  const p2 = { title: 'X', options: [{ id: 'A', description: 'a', recommended: true }, { id: 'B', description: 'b', recommended: true }] }
  const { res, q } = await scenario('L', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [{ major: true, entries: [], issues: [p2] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.title, 'X'); assert.ok(!res.stop_issue.circuit_breaker); assert.equal(res.auto_decisions.length, 0)
  drained('L', q)
})
await test('L2: no recommended option → stop without a decision', async () => {
  const p0 = { title: 'Y', options: [{ id: 'A', description: 'a' }, { id: 'B', description: 'b' }] }
  const { res, q } = await scenario('L2', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [{ major: true, entries: [], issues: [p0] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.title, 'Y'); assert.equal(res.auto_decisions.length, 0)
  drained('L2', q)
})
await test('M: amendments of a task done or running → discarded and recorded', async () => {
  const rp = { major: true, entries: [], issues: [{ title: 'Z', options: [{ id: 'A', description: 'a', recommended: true, amendments: [{ id: 'T00', verification: ['x'], reason: 'r0' }, { id: 'T01', verification: ['y'], reason: 'r1' }] }] }] }
  const { res, calls, q } = await scenario('M', { 'plan-reader': [plan({ ...T00, status: 'merged' }, T01)], 'T01 · worker': [report(1, { branch: 'task/T01', deviations: DEVIATION })], 'T01 · verification': [ok(2)], 'T01 · evaluation': [{ verdict: 'pass' }], 'T01 · merge': [MOK], 'T01 · replanning': [rp], 'T01 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'finished'); assert.equal(res.auto_decisions.length, 1)
  assert.deepEqual(res.discarded_amendments.map(a => [a.task, a.id]), [['T01', 'T00'], ['T01', 'T01']])
  const sc = byLabel(calls, 'T01 · progress')[0].prompt
  assert.ok(sc.includes('amendment not applied') && !sc.includes('Amendments, for tasks not yet started'))
  drained('M', q)
})
await test('N: new dependency on an added task → task deferred to the next run', async () => {
  const rp = { major: true, entries: [], issues: [{ title: 'Prerequisite', options: [{ id: 'A', description: 'add T00D', recommended: true, added_tasks: [{ id: 'T00D', title: 'Prerequisite', phase: 1, content: '---\nid: T00D\nphase: 1\n---' }], amendments: [{ id: 'T01', depends_on: ['T00D'], reason: 'prerequisite' }] }] }] }
  const { res, calls, q } = await scenario('N', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [rp], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'rerun'); assert.deepEqual(res.deferred, ['T01']); assert.deepEqual(res.not_started, []); assert.equal(idx(calls, 'T01 · worker'), -1)
  drained('N', q)
})
await test('O: replanner without an answer → deviations noted major, stop', async () => {
  const { res, calls, q } = await scenario('O', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [null], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.title, 'Replanning of T00 without an answer')
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('(not rated: replanner without an answer)') && sc.includes('"severity":"major"'))
  assert.deepEqual(res.not_started, ['T01'])
  drained('O', q)
})
await test('P: an amended task waits until the progress is committed', async () => {
  const A0 = { ...T00, resources: [] }, B2 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [], verification: ['pnpm test:t02'] }, C1 = { ...T01, resources: [], depends_on: ['T02'] }
  const e1 = deferred(), e2 = deferred(), order = []
  const rp = { major: true, entries: [], issues: [{ title: 'Race', options: [{ id: 'A', description: 'test', recommended: true, amendments: [{ id: 'T01', verification: ['pnpm test:race'], reason: 'r' }] }] }] }
  const { res, calls, q } = await scenario('P', {
    'plan-reader': [plan(A0, B2, C1)],
    'T00 · worker': [report(0, { deviations: DEVIATION, path: '/wt/T00' })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
    'T02 · worker': [report(2, { branch: 'task/T02', path: '/wt/T02' })], 'T02 · verification': [ok(2)], 'T02 · evaluation': [{ verdict: 'pass' }], 'T02 · merge': [MOK],
    'T02 · progress': [async () => { e1.resolve(); await e2.promise; return SOK }],
    'T00 · replanning': [async () => { await e1.promise; setTimeout(() => e2.resolve(), 0); return rp }],
    'T00 · progress': [async () => { await new Promise(r => setTimeout(r, 20)); order.push('end of T00 progress'); return SOK }],
    'T01 · worker': [() => { order.push('T01 worker'); return report(1, { branch: 'task/T01' }) }], 'T01 · verification': [ok(3)], 'T01 · evaluation': [{ verdict: 'pass' }], 'T01 · merge': [MOK], 'T01 · progress': [SOK] }, { mode: 'auto' })
  assert.deepEqual(order, ['end of T00 progress', 'T01 worker'])
  assert.ok(byLabel(calls, 'T01 · verification')[0].prompt.includes('pnpm test:race'))
  assert.equal(res.status, 'finished')
  drained('P', q)
})
await test('Q: cancelled task counted as done', async () => {
  const { res, q } = await scenario('Q', { 'plan-reader': [plan({ ...T00, status: 'cancelled' }, T01)], ...t01() })
  assert.equal(res.status, 'finished'); assert.deepEqual(res.tasks.map(t => t.id), ['T01'])
  drained('Q', q)
})
await test('E2: in phase 2, a task proposed in phase 1 is brought back to phase 2', async () => {
  const P2 = t => ({ ...t, phase: 2 })
  const rp = { major: true, entries: [], issues: [{ title: 'Catch-up', options: [{ id: 'A', description: 'add T00E', recommended: true, added_tasks: [{ id: 'T00E', title: 'Catch-up', phase: 1, content: '---\nid: T00E\nphase: 1\n---' }] }] }] }
  const { res, calls, q } = await scenario('E2', { 'plan-reader': [plan(P2(T00))], ...t00(DEVIATION), 'T00 · replanning': [rp], 'T00 · progress': [SOK] }, { mode: 'auto', phase: 2 })
  assert.equal(res.status, 'rerun'); assert.deepEqual(res.added_tasks, [{ id: 'T00E', phase: 2, title: 'Catch-up' }])
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('phase: 2') && !sc.includes('phase: 1'), 'content: phase corrected')
  drained('E2', q)
})

// ——— v0.5: guardrails seen for real ———
await test('S1: sensitive deviation without an issue → human stop, entry forced to major', async () => {
  const devs = [{ type: 'decision', description: 'the test runs on the dev database mission_space' }]
  const { res, calls, q } = await scenario('S1', { 'plan-reader': [plan(T00, T01)], ...t00(devs), 'T00 · replanning': [{ major: false, entries: [{ type: 'decision', severity: 'minor', description: 'test on the dev database' }], issues: [] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.stop_issue.human, true); assert.ok(res.stop_issue.title.includes('Sensitive deviation'))
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  assert.ok(rp.includes('major automatically') && rp.includes('dev database mission_space'), 'replan: sensitive deviation listed')
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('"severity":"major","description":"test on the dev database"'), 'entry forced to major')
  assert.equal(res.tasks[0].status, 'merged')
  drained('S1', q)
})
await test('S1b: sensitive deviation with an issue, by phase → open issue, no stop', async () => {
  const devs = [{ type: 'deviation', description: 'restore of the prod dump to rehearse' }]
  const { res, calls, q } = await scenario('S1b', { 'plan-reader': [plan(T00, T01)], ...t00(devs), 'T00 · replanning': [RP_E], 'T00 · progress': [SOK], ...t01() })
  assert.equal(res.status, 'finished'); assert.equal(res.open_issues.length, 1)
  assert.ok(!byLabel(calls, 'T01 · replanning').length)
  drained('S1b', q)
})
await test('S1c: ordinary deviation → no list of sensitive deviations', async () => {
  const { calls, q } = await scenario('S1c', { 'plan-reader': [plan(T00)], ...t00(DEVIATION), 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  assert.ok(!byLabel(calls, 'T00 · replanning')[0].prompt.includes('major automatically'))
  drained('S1c', q)
})
await test('S2: auto-decision that cites a task that does not exist → stop, nothing applied', async () => {
  const rp = { major: true, entries: [], issues: [{ title: 'Code 1 accepted', options: [{ id: 'A', description: 'bound the decision; T06B will provide the script', recommended: true, entries: [{ type: 'decision', severity: 'major', description: 'script delivered by T06B' }] }, { id: 'B', description: 'other' }] }] }
  const { res, calls, q } = await scenario('S2', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [rp], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.ok((res.stop_issue.inconsistency || '').includes('T06B')); assert.equal(res.auto_decisions.length, 0)
  assert.ok(!byLabel(calls, 'T00 · progress')[0].prompt.includes('taken automatically'))
  drained('S2', q)
})
await test('S2b: cited task of another phase, known to plan-lint → applied, files checked by the scribe', async () => {
  const rp = { major: true, entries: [], issues: [{ title: 'Next', options: [{ id: 'A', description: 'T07 will reread docs/DEPLOY.md', recommended: true }] }] }
  const pl = { ...plan(T00, T01), all: [{ id: 'T00', phase: 1 }, { id: 'T01', phase: 1 }, { id: 'T07', phase: 2 }], max_phase: 2 }
  const { res, calls, q } = await scenario('S2b', { 'plan-reader': [pl], ...t00(DEVIATION), 'T00 · replanning': [rp], 'T00 · progress': [SOK], ...t01() }, { mode: 'auto' })
  assert.equal(res.auto_decisions.length, 1); assert.equal(res.status, 'finished')
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('ls -d') && sc.includes('T07 will reread docs/DEPLOY.md'), 'scribe: check of the files cited by the auto-decision')
  assert.ok(!byLabel(calls, 'T00 · replanning')[0].prompt.includes('last phase of the plan'), 'not the last phase')
  drained('S2b', q)
})
await test('S3: blocked task with a human issue → status needs-human', async () => {
  const { res, calls, q } = await scenario('S3', { 'plan-reader': [plan(T00, T01)], 'T00 · worker': [{ status: 'blocked', summary: 'blocked', branch: 'task/T00', path: '/repo', blocker: 'restore refused' }], 'T00 · replanning': [{ major: true, entries: [], issues: [{ title: 'Real data', human: true, options: [] }] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.tasks[0].status, 'needs-human'); assert.equal(res.status, 'awaiting-ruling')
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('status "needs-human"'))
  drained('S3', q)
})
await test('S3b: needs-human task not rerun without a decision', async () => {
  const { res, calls, q } = await scenario('S3b', { 'plan-reader': [plan({ ...T00, status: 'needs-human' }, T01)] })
  assert.equal(res.status, 'partial'); assert.deepEqual(res.waiting, ['T00']); assert.deepEqual(res.not_started, ['T01']); assert.equal(calls.length, 1)
  drained('S3b', q)
})
await test("S3c: rerun on the user's decision", async () => {
  const { res, q } = await scenario('S3c', { 'plan-reader': [plan({ ...T00, status: 'needs-human' }, T01)], ...t00(), 'T00 · progress': [SOK], ...t01() }, { rerun: ['T00'] })
  assert.equal(res.status, 'finished'); assert.deepEqual(res.waiting, [])
  drained('S3c', q)
})
await test('S4: last phase → convergence instruction (tickets)', async () => {
  const { calls, q } = await scenario('S4', { 'plan-reader': [{ ...plan(T00), all: [{ id: 'T00', phase: 1 }], max_phase: 1 }], ...t00(DEVIATION), 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  assert.ok(rp.includes(', last phase of the plan, mode phase)'))
  drained('S4', q)
})
await test('S5: real data (verifier) and truth of the texts (evaluator)', async () => {
  const { calls, q } = await scenario('S5', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  assert.ok(byLabel(calls, 'T00 · verification')[0].prompt.includes('real data, an action reserved'))
  assert.ok(byLabel(calls, 'T00 · evaluation')[0].prompt.includes('Return the verdict, the gaps and the proofs by your rules.'))
  drained('S5', q)
})
await test('S6: quality first — evaluator and replanner on opus, verifier and scribe on sonnet', async () => {
  const { calls, q } = await scenario('S6', { 'plan-reader': [plan(T00)], ...t00(DEVIATION), 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  const m = l => byLabel(calls, l)[0].opts.model
  assert.equal(m('T00 · evaluation'), 'opus'); assert.equal(m('T00 · replanning'), 'opus')
  assert.equal(m('T00 · verification'), 'sonnet'); assert.equal(m('T00 · progress'), 'sonnet'); assert.equal(m('plan-reader'), 'haiku')
  drained('S6', q)
})
// ——— v0.6: plugin (namespaced agents, plan-lint shipped with the plugin) ———
const LP = '/Users/x/.claude/plugins/cache/circle/orchestre/0.6.0/scripts/plan-lint.mjs'
await test('P1: plugin — "orchestre:*" agents by default, plan-lint of the plugin passed by args (reading and scribe)', async () => {
  const { res, calls, q } = await scenario('P1', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [RP_E], 'T00 · progress': [SOK], ...t01() }, { mode: 'auto', lint: LP })
  assert.equal(res.status, 'rerun')
  const at = l => byLabel(calls, l)[0].opts.agentType
  assert.equal(at('plan-reader'), 'orchestre:plan-reader'); assert.equal(at('T00 · worker'), 'orchestre:worker'); assert.equal(at('T00 · verification'), 'orchestre:verifier')
  assert.equal(at('T00 · evaluation'), 'orchestre:evaluator'); assert.equal(at('T00 · merge'), 'orchestre:integrator'); assert.equal(at('T00 · replanning'), 'orchestre:replanner'); assert.equal(at('T00 · progress'), 'orchestre:scribe')
  assert.ok(byLabel(calls, 'plan-reader')[0].prompt.includes(`node ${LP} plans/p --reader --phase 1 --integration plan/p`), 'reading: plan-lint of the plugin, --reader (0.18.1)')
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes(`node ${LP} plans/p --integration plan/p`) && !sc.includes('.claude/orchestre/') && !sc.includes(ARGS.lint), 'scribe: plan-lint of the plugin')
  drained('P1', q)
})
await test('P2: manual install — empty agent_prefix gives unprefixed agent types; without lint (required since 0.12.0), an error and no agent', async () => {
  const { calls, q } = await scenario('P2', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK] }, { agent_prefix: '', parallelism: 1 })
  assert.equal(byLabel(calls, 'plan-reader')[0].opts.agentType, 'plan-reader'); assert.equal(byLabel(calls, 'T00 · worker')[0].opts.agentType, 'worker')
  assert.ok(byLabel(calls, 'plan-reader')[0].prompt.includes('node /plug/scripts/plan-lint.mjs plans/p --reader'))
  drained('P2', q)
  const b = await scenario('P2b', {}, { agent_prefix: '', lint: undefined })
  assert.deepEqual(b.res, { status: 'error', detail: 'args required: plan, phase, integration, lint' }); assert.equal(b.calls.length, 0)
})
await test('P3: plan-lint path with a space → quoted; parallel tasks → orchestre:isolated-worker', async () => {
  const L = '/Users/x y/.claude/plugins/cache/circle/orchestre/0.6.0/scripts/plan-lint.mjs'
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }
  const T03 = { ...T00, id: 'T03', title: 'Again', file: 'plans/p/tasks/T03.md', resources: [] }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const { res, calls, q } = await scenario('P3', { 'plan-reader': [plan(T02, T03)], ...tt('T02'), ...tt('T03') }, { lint: L })
  assert.equal(res.status, 'finished')
  assert.ok(byLabel(calls, 'plan-reader')[0].prompt.includes(`node "${L}" plans/p --reader`))
  assert.equal(byLabel(calls, 'T02 · worker')[0].opts.agentType, 'orchestre:isolated-worker'); assert.equal(byLabel(calls, 'T02 · worker')[0].opts.isolation, 'worktree')
  drained('P3', q)
})
// ——— v0.6: fixes from the review ———
await test('Q1: unknown mode → error, no agent launched', async () => {
  const { res, calls } = await scenario('Q1', {}, { mode: 'deviations' })
  assert.equal(res.status, 'error'); assert.ok(res.detail.includes('auto, deviation or phase')); assert.equal(calls.length, 0)
})
await test('Q2: base branch passed to plan-lint (reading and scribe)', async () => {
  const { calls, q } = await scenario('Q2', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [RP_E], 'T00 · progress': [SOK], ...t01() }, { mode: 'auto', base: 'develop' })
  assert.ok(byLabel(calls, 'plan-reader')[0].prompt.includes('--integration plan/p --base develop'))
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('--integration plan/p --base develop'))
  drained('Q2', q)
})
await test('Q4: autonomous, amendment of a task of another phase already merged → discarded, not sent to the scribe', async () => {
  const rp = { major: true, entries: [], issues: [{ title: 'W', options: [{ id: 'A', description: 'a', recommended: true, amendments: [{ id: 'T09', verification: ['z'], reason: 'r9' }] }] }] }
  const T00b = { ...T00, phase: 2 }
  const { res, calls, q } = await scenario('Q4', { 'plan-reader': [{ ...plan(T00b), all: [{ id: 'T09', phase: 1, status: 'merged' }, { id: 'T00', phase: 2, status: 'todo' }], max_phase: 2 }], ...t00(DEVIATION), 'T00 · replanning': [rp], 'T00 · progress': [SOK] }, { mode: 'auto', phase: 2 })
  assert.equal(res.status, 'finished'); assert.deepEqual(res.discarded_amendments.map(a => [a.task, a.id]), [['T00', 'T09']])
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(!sc.includes('Amendments, for tasks not yet started') && sc.includes('amendment not applied'))
  drained('Q4', q)
})
await test('Q5: branch taken back — single rule, exact branch returned, in the main checkout as in a worktree', async () => {
  const { calls, q } = await scenario('Q5', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  const w = byLabel(calls, 'T00 · worker')[0].prompt
  for (const x of ['git switch -c task/T00', 'for-each-ref', "refs/heads/task/T00-r*", 'git worktree list', 'task/T00-r<n>', 'return its exact name in "branch"', 'main checkout'])
    assert.ok(w.includes(x), 'worker: ' + x)
  assert.ok(!w.includes('Commit all your work on task/T00.'), 'worker: no imposed branch any more')
  drained('Q5', q)
})
await test('Q6: parallelism of 1 → never a worktree, even between independent tasks', async () => {
  const T02 = { ...T00, id: 'T02', file: 'plans/p/tasks/T02.md', resources: [] }, T03 = { ...T00, id: 'T03', file: 'plans/p/tasks/T03.md', resources: [] }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const { res, calls, q } = await scenario('Q6', { 'plan-reader': [plan(T02, T03)], ...tt('T02'), ...tt('T03') }, { parallelism: 1 })
  assert.equal(res.status, 'finished')
  for (const id of ['T02', 'T03']) { const o = byLabel(calls, `${id} · worker`)[0].opts; assert.equal(o.agentType, 'orchestre:worker'); assert.equal(o.isolation, undefined) }
  drained('Q6', q)
})
await test('Q7: exception during a task → failed with the reason in "blocker"', async () => {
  const { res, q } = await scenario('Q7', { 'plan-reader': [plan(T00)], 'T00 · worker': [() => { throw new Error('boom') }] })
  assert.equal(res.status, 'partial'); const t = res.tasks.find(x => x.id === 'T00')
  assert.equal(t.status, 'failed'); assert.deepEqual(t.blocker, ['workflow error: Error: boom'])
  drained('Q7', q)
})
// ——— v0.6.1: prerequisites (PREREQUISITES.md) ———
await test('R1: open prerequisite → the task waits, the one that depends on it too; no agent launched', async () => {
  const { res, calls, q } = await scenario('R1', { 'plan-reader': [plan({ ...T00, open_prerequisites: ['D5'] }, T01)] })
  assert.equal(res.status, 'partial'); assert.deepEqual(res.waiting_on_prerequisites, [{ id: 'T00', prerequisites: ['D5'] }])
  assert.deepEqual(res.not_started, ['T01']); assert.deepEqual(res.waiting, []); assert.equal(calls.length, 1)
  const ts = byLabel(calls, 'plan-reader')[0].opts.schema.properties.tasks.items
  assert.ok(ts.properties.open_prerequisites && ts.required.includes('open_prerequisites'), 'plan-reader: schema, required field')
  drained('R1', q)
})
await test('R2: the rest of the phase runs while a task waits for its prerequisite', async () => {
  const T02 = { ...T00, id: 'T02', file: 'plans/p/tasks/T02.md', resources: [], open_prerequisites: ['H1'] }, T03 = { ...T00, id: 'T03', file: 'plans/p/tasks/T03.md', resources: [] }
  const { res, q } = await scenario('R2', { 'plan-reader': [plan(T02, T03)], 'T03 · worker': [report(3, { branch: 'task/T03' })], 'T03 · verification': [ok(3)], 'T03 · evaluation': [{ verdict: 'pass' }], 'T03 · merge': [MOK], 'T03 · progress': [SOK] })
  assert.equal(res.status, 'partial'); assert.deepEqual(res.tasks.map(t => [t.id, t.status]), [['T03', 'merged']])
  assert.deepEqual(res.waiting_on_prerequisites, [{ id: 'T02', prerequisites: ['H1'] }])
  drained('R2', q)
})
await test('R3: a "needs-human" task that is rerun still waits for its open prerequisite', async () => {
  const { res, calls, q } = await scenario('R3', { 'plan-reader': [plan({ ...T00, status: 'needs-human', open_prerequisites: ['D6'] })] }, { rerun: ['T00'] })
  assert.equal(res.status, 'partial'); assert.deepEqual(res.waiting, []); assert.deepEqual(res.waiting_on_prerequisites, [{ id: 'T00', prerequisites: ['D6'] }]); assert.equal(calls.length, 1)
  drained('R3', q)
})
await test('R4: prerequisites done (empty list) → the task starts normally', async () => {
  const { res, q } = await scenario('R4', { 'plan-reader': [plan({ ...T00, open_prerequisites: [] })], ...t00(), 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.deepEqual(res.waiting_on_prerequisites, [])
  drained('R4', q)
})
await test('R5: the replanner reads PREREQUISITES.md; an issue about an open prerequisite is human; an added task cites its prerequisites (by the rules of the replanner since 1.1.0, M9 of the prompts audit)', async () => {
  const { calls, q } = await scenario('R5', { 'plan-reader': [plan(T00)], ...t00(DEVIATION), 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  for (const x of ['plans/p/PREREQUISITES.md', 'an issue about an open prerequisite of PREREQUISITES.md', 'return an issue in "issues" by your rules: added tasks in phase 1 or later']) assert.ok(rp.includes(x), 'replan: ' + x)
  drained('R5', q)
})
// ——— v0.6.2: files forbidden to the agents → reviews before the PR, without a stop ———
await test('U1: evaluator passes with an unreadable file → "review" entry, no replanning and no stop', async () => {
  const { res, calls, q } = await scenario('U1', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass', unreadable: ['agents/x/.env.example'] }], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(idx(calls, 'T00 · replanning'), -1)
  assert.deepEqual(res.reviews, [{ task: 'T00', review: 'agents/x/.env.example: unreadable by the agents, to review by the human before the PR' }])
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('"type":"review"') && sc.includes('agents/x/.env.example'), 'scribe: review entry')
  const ev = byLabel(calls, 'T00 · evaluation')[0]
  assert.ok(ev.prompt.includes('"unreadable"') && ev.prompt.includes('never get around') && ev.opts.schema.properties.unreadable, 'evaluator: instruction and schema')
  assert.ok(byLabel(calls, 'T00 · worker')[0].prompt.includes('deviation of type "review"'), 'worker: instruction')
  assert.ok(byLabel(calls, 'T00 · worker')[0].opts.schema.properties.deviations.items.properties.type.enum.includes('review'), 'worker: review type in the schema')
  drained('U1', q)
})
await test('U2: "review" deviation that cites a .env, kept by the replanner → neither a sensitive deviation, nor an issue, nor a stop', async () => {
  const REV = [{ type: 'review', description: 'add MR_REVIEW_MODEL_MAX_ATTEMPTS to agents/mr_review/.env.example (file forbidden to the agents)' }]
  const { res, calls, q } = await scenario('U2', { 'plan-reader': [plan(T00, T01)], ...t00(REV), 'T00 · replanning': [KEEP(REV[0].description)], 'T00 · progress': [SOK], ...t01() }, { mode: 'deviation' })
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  assert.equal(res.status, 'finished'); assert.ok(rp.includes('Reviews asked by the worker, to sort: ["add MR_REVIEW_MODEL_MAX_ATTEMPTS') && rp.includes('Deviations reported: []') && !rp.includes('Sensitive deviations'), 'replan: the review to sort, not a deviation')
  assert.equal(res.reviews.length, 1); assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('MR_REVIEW_MODEL_MAX_ATTEMPTS'))
  drained('U2', q)
})
await test('U2b (0.23.0): reviews asked by the worker that the replanner does not keep → entries of HANDOFF.md, no review; without its answer they stay reviews', async () => {
  const NOTE = 'No forbidden file touched; docs/glossary.md got one more section', REAL = 'MAJOR: the README says 202 where the code answers 200'
  const REV = [{ type: 'review', description: NOTE }, { type: 'review', description: REAL }, { type: 'review', description: '.env.example: add MR_MAX' }]
  const PT = { title: 'README wrong on 202', context: '', options: [{ id: 'A', description: 'fix it', recommended: true }, { id: 'B', description: 'leave' }] }
  const RP = { major: true, entries: [{ type: 'deviation', severity: 'minor', description: NOTE }, { type: 'deviation', severity: 'major', description: REAL }], issues: [PT], reviews: [{ deviation: '.env.example: add MR_MAX', review: '.env.example: add MR_MAX' }] }
  const { res, calls, q } = await scenario('U2b', { 'plan-reader': [plan(T00)], ...t00(REV), 'T00 · replanning': [RP], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'finished'); assert.deepEqual(res.reviews.map(x => x.review), ['.env.example: add MR_MAX'])
  assert.equal(res.auto_decisions.length, 1, 'the major one is an issue, settled as any other')
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes(JSON.stringify({ type: 'deviation', severity: 'minor', description: NOTE })) && !sc.includes(JSON.stringify({ type: 'review', severity: 'major', description: NOTE })), 'scribe: the note is a minor entry')
  drained('U2b', q)
  // No answer from the replanner, and nothing else to rate: the reviews stay as the worker wrote them, without a stop
  const b = await scenario('U2b-silent', { 'plan-reader': [plan(T00)], ...t00(REV.slice(0, 1)), 'T00 · replanning': [null], 'T00 · progress': [SOK] })
  assert.equal(b.res.status, 'finished'); assert.deepEqual(b.res.reviews.map(x => x.review), [NOTE])
  drained('U2b-silent', b.q)
})
await test('U3: ordinary deviation + review → the replanner rates the deviation and sorts the review, without a sensitive deviation', async () => {
  const MIX = [{ type: 'review', description: 'reread .env.example' }, ...DEVIATION]
  const { res, calls, q } = await scenario('U3', { 'plan-reader': [plan(T00)], ...t00(MIX), 'T00 · replanning': [KEEP('reread .env.example')], 'T00 · progress': [SOK] })
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  assert.ok(rp.includes('isSuperAdmin') && rp.includes('to sort: ["reread .env.example"]') && !rp.includes('Sensitive deviations'), 'replan: the deviation apart from the review to sort')
  // The rule of a forbidden file is the replanner's (M9 of the prompts audit, 1.1.0): the prompt sorts the reviews by it
  assert.ok(rp.includes('to sort: ["reread .env.example"]. Sort them by your rules.') && byLabel(calls, 'T00 · replanning')[0].opts.schema.properties.reviews, 'replan: instruction and schema')
  assert.equal(res.status, 'finished'); assert.equal(res.reviews.length, 1)
  drained('U3', q)
})
await test('U4: deviations of the first attempt kept after a fix that does not repeat them; findings handed to the fix', async () => {
  const REV = [{ type: 'review', description: 'add X to agents/x/.env.example' }, ...DEVIATION]
  const { res, calls, q } = await scenario('U4', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0, { deviations: REV })], 'T00 · verification': [ok(1), ok(2)],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'] }, { verdict: 'pass' }], 'T00 · fix 1': [report(1, { deviations: [...DEVIATION] })], 'T00 · merge': [MOK], 'T00 · replanning': [KEEP('add X to agents/x/.env.example')], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(res.reviews.length, 1)
  const fx = byLabel(calls, 'T00 · fix 1')[0]
  assert.ok(fx.prompt.includes('Deviations already reported') && fx.prompt.includes('isSuperAdmin'), 'fix: earlier deviations')
  assert.ok(fx.prompt.includes('routes prewarmed 0') && fx.prompt.includes('updated list'), 'fix: earlier findings')
  assert.ok(fx.opts.schema.properties.deviations.items.properties.type.enum.includes('review'), 'fix: review type in the schema')
  assert.ok(byLabel(calls, 'T00 · evaluation')[1].prompt.includes('isSuperAdmin'), 'evaluation 2: deviations accumulated')
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  assert.ok(rp.includes('isSuperAdmin') && rp.includes('to sort: ["add X to agents/x/.env.example"]'), 'replan: deviation of the first attempt, and its review to sort')
  assert.equal(rp.split('isSuperAdmin optional').length - 1, 1, 'replan: deviation repeated only once')
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('routes prewarmed 1') && !sc.includes('routes prewarmed 0'), 'scribe: findings of the fix, which returned the updated list')
  drained('U4', q)
})
await test('U5: file unreadable at the first evaluation only → review kept', async () => {
  const { res, calls, q } = await scenario('U5', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1), ok(2)],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'], unreadable: ['a/.env.example'] }, { verdict: 'pass' }], 'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(idx(calls, 'T00 · replanning'), -1)
  assert.deepEqual(res.reviews.map(x => x.review), ['a/.env.example: unreadable by the agents, to review by the human before the PR'])
  drained('U5', q)
})
await test('U6: fix without an answer → failed with the report of the first attempt (deviations, review, branch)', async () => {
  const REV = [{ type: 'review', description: 'add X to agents/x/.env.example' }, ...DEVIATION]
  const { res, calls, q } = await scenario('U6', { 'plan-reader': [plan(T00, T01)], 'T00 · worker': [report(0, { deviations: REV })], 'T00 · verification': [ok(1)],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'] }], 'T00 · fix 1': [null], 'T00 · replanning': [KEEP('add X to agents/x/.env.example')], 'T00 · progress': [SOK] })
  const t = res.tasks.find(x => x.id === 'T00')
  assert.equal(t.status, 'failed'); assert.equal(t.branch, 'task/T00'); assert.equal(t.attempts, 2)
  assert.ok(t.blocker[0].includes('fix without an answer'))
  assert.ok(byLabel(calls, 'T00 · replanning')[0].prompt.includes('isSuperAdmin'), 'replan: deviation of the first attempt')
  assert.deepEqual(t.reviews, ['add X to agents/x/.env.example'])
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('branch task/T00'), 'scribe: branch kept')
  assert.ok(res.not_started.includes('T01'))
  drained('U6', q)
})
await test('U7: verification command refused by the permissions → neither a failure nor a fix; review; post-merge check on the next one', async () => {
  const FORBID = 'grep -q MR_MAX agents/x/.env.example'
  const T = { ...T00, verification: [FORBID, 'sh scripts/e2e-local.sh'] }
  const V = { ok: true, results: [{ command: 'sh scripts/e2e-local.sh', code: 0, excerpt: '96 passed' }], forbidden: ['cd "/repo" && ' + FORBID + ' ; echo "code=$?"'] }
  const { res, calls, q } = await scenario('U7', { 'plan-reader': [plan(T)], 'T00 · worker': [report(0)], 'T00 · verification': [V], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(idx(calls, 'T00 · fix 1'), -1); assert.equal(idx(calls, 'T00 · replanning'), -1)
  const ve = byLabel(calls, 'T00 · verification')[0]
  assert.ok(ve.prompt.includes('"forbidden"') && ve.prompt.includes('never get around it') && ve.opts.schema.properties.forbidden, 'verifier: instruction and schema')
  assert.ok(byLabel(calls, 'T00 · evaluation')[0].prompt.includes(FORBID), 'evaluator: refused command reported')
  const mg = byLabel(calls, 'T00 · merge')[0].prompt
  assert.ok(mg.includes('check command, without a pipe: sh scripts/e2e-local.sh.'), 'check: first allowed command')
  assert.deepEqual(res.reviews.map(x => x.review), ["command `" + FORBID + "` refused to the agents: to run by the human before the PR"])
  drained('U7', q)
})
await test('U8: ban reported as an ordinary deviation → reclassified as a review by the replanner, without a stop; not if the deviation also concerns prod', async () => {
  const D = 'read of agents/x/.env.example refused: variable MR_MAX not added'
  const RP = { major: false, entries: [], issues: [], reviews: [{ deviation: D, review: 'agents/x/.env.example: add MR_MAX' }] }
  const { res, calls, q } = await scenario('U8', { 'plan-reader': [plan(T00, T01)], ...t00([{ type: 'deviation', description: D }]), 'T00 · replanning': [RP], 'T00 · progress': [SOK], ...t01() }, { mode: 'deviation' })
  assert.equal(res.status, 'finished'); assert.deepEqual(res.reviews.map(x => x.review), ['agents/x/.env.example: add MR_MAX'])
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  assert.ok(rp.includes('Sensitive deviations') && rp.includes('except for a deviation that only concerns a file forbidden to the agents'), 'replan: exception to the sensitive deviations')
  drained('U8', q)
  const D2 = 'read of agents/x/.env.example refused; the script also reads the prod database'
  const RP2 = { major: false, entries: [], issues: [], reviews: [{ deviation: D2, review: 'agents/x/.env.example: reread' }] }
  const b = await scenario('U8b', { 'plan-reader': [plan(T00, T01)], ...t00([{ type: 'deviation', description: D2 }]), 'T00 · replanning': [RP2], 'T00 · progress': [SOK] }, { mode: 'deviation' })
  assert.equal(b.res.status, 'awaiting-ruling'); assert.ok(b.res.stop_issue.human && b.res.stop_issue.title.includes('Sensitive deviation'), 'reclassification refused: prod stays sensitive')
  assert.equal(b.res.reviews.length, 1)
  drained('U8b', b.q)
})
await test('U9: same file cited by the worker, the evaluator and the replanner → a single review', async () => {
  const R0 = 'add X to agents/x/.env.example'
  const RP = { major: false, entries: [{ type: 'review', severity: 'major', description: R0 }], issues: [], reviews: [{ review: R0 }] }
  const { res, calls, q } = await scenario('U9', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0, { deviations: [{ type: 'review', description: R0 }, ...DEVIATION] })], 'T00 · verification': [ok(1)],
    'T00 · evaluation': [{ verdict: 'pass', unreadable: ['agents/x/.env.example'] }], 'T00 · merge': [MOK], 'T00 · replanning': [RP], 'T00 · progress': [SOK] })
  assert.deepEqual(res.reviews.map(x => x.review), [R0])
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.equal(sc.split(R0).length - 1, 1, 'scribe: a single entry')
  drained('U9', q)
})
await test('U7b: all the verification commands refused → blocked without a fix or a merge', async () => {
  const FORBID = 'grep -q MR_MAX agents/x/.env.example'
  const T = { ...T00, verification: [FORBID] }
  const { res, calls, q } = await scenario('U7b', { 'plan-reader': [plan(T, T01)], 'T00 · worker': [report(0)], 'T00 · verification': [{ ok: true, results: [], forbidden: [FORBID] }], 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  const t = res.tasks.find(x => x.id === 'T00')
  assert.equal(t.status, 'blocked'); assert.ok(t.blocker[0].includes('no verification command allowed'))
  for (const l of ['T00 · evaluation', 'T00 · fix 1', 'T00 · merge']) assert.equal(idx(calls, l), -1, l)
  assert.equal(t.reviews.length, 1); assert.ok(res.not_started.includes('T01'))
  drained('U7b', q)
})
await test('U7c: "forbidden" command that is not a command of the task → failure, fix', async () => {
  const { res, calls, q } = await scenario('U7c', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [{ ...ok(1), forbidden: ['cat secrets/x'] }, ok(2)],
    'T00 · fix 1': [report(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(res.tasks[0].attempts, 2)
  assert.ok(byLabel(calls, 'T00 · fix 1')[0].prompt.includes('cat secrets/x: refused according to the verifier'))
  assert.equal(res.reviews.length, 0)
  drained('U7c', q)
})
await test('U8c: reclassification of a deviation that also concerns prod → human stop, even with another issue', async () => {
  const D = 'read of agents/x/.env.example refused; the script also reads the prod database'
  const PT = { title: 'Contract', context: '', options: [{ id: 'A', description: 'keep', recommended: true }, { id: 'B', description: 'change' }] }
  const RP = { major: true, entries: [], issues: [PT], reviews: [{ deviation: D, review: 'agents/x/.env.example: reread' }] }
  const { res, q } = await scenario('U8c', { 'plan-reader': [plan(T00, T01)], ...t00([{ type: 'deviation', description: D }, ...DEVIATION]), 'T00 · replanning': [RP], 'T00 · progress': [SOK] }, { mode: 'auto' })
  assert.equal(res.status, 'awaiting-ruling'); assert.ok(res.stop_issue.human && res.stop_issue.title.includes('reclassified as a review'))
  drained('U8c', q)
})
await test('U9b: .env.example of the root unreadable, review of another .env.example → two reviews', async () => {
  const R0 = 'agents/x/.env.example: add MR_MAX'
  const { res, q } = await scenario('U9b', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0, { deviations: [{ type: 'review', description: R0 }] })], 'T00 · verification': [ok(1)],
    'T00 · evaluation': [{ verdict: 'pass', unreadable: ['.env.example'] }], 'T00 · merge': [MOK], 'T00 · replanning': [KEEP(R0)], 'T00 · progress': [SOK] })
  assert.deepEqual(res.reviews.map(x => x.review), [R0, '.env.example: unreadable by the agents, to review by the human before the PR'])
  drained('U9b', q)
})
await test('U4b: fix that returns no findings → those of the earlier attempt stay', async () => {
  const C = { status: 'done', summary: 'fixed', branch: 'task/T00', commit: 'c1', path: '/repo' }
  const { calls, q } = await scenario('U4b', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1), ok(2)],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'] }, { verdict: 'pass' }], 'T00 · fix 1': [C], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('routes prewarmed 0'))
  drained('U4b', q)
})
await test('U7d: two commands that only differ by their leading cd → only the refused one is forbidden', async () => {
  const A = 'cd api && pnpm test', W = 'cd web && pnpm test'
  const T = { ...T00, verification: [A, W] }
  const V = { ok: true, results: [{ command: W, code: 0, excerpt: 'ok' }], forbidden: ['cd "/repo" && ' + A + ' ; echo "code=$?"'] }
  const { res, calls, q } = await scenario('U7d', { 'plan-reader': [plan(T)], 'T00 · worker': [report(0)], 'T00 · verification': [V], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished')
  assert.deepEqual(res.reviews.map(x => x.review), ["command `" + A + "` refused to the agents: to run by the human before the PR"])
  assert.ok(byLabel(calls, 'T00 · merge')[0].prompt.includes(': ' + W + '.'), 'check: the web command')
  drained('U7d', q)
})
// ——— 0.8.0: progress.json by scripts/progress.mjs, which the agents run on instruction ———
const PROG = '/plug/scripts/progress.mjs'
const AP = { progress: PROG }
const withProgress = x => ({ ...x, progress_ok: true })
const planOpened = (...ts) => ({ ...plan(...ts), run_start_ok: true })
const COK = { progress_ok: true, commit: 'g1', detail: '' }
// Progress commands of an instruction (0.18.0): a block between ~~~ lines, the data in a heredoc whose delimiter is quoted,
// in the brace-free form since 1.1.0, one line per value (a declaration, hoisted: sealed uses it from the first scenarios on)
function progressCommands(prompt) { return [...prompt.matchAll(/~~~sh\n(node "?[^\n"]*progress\.mjs"? [^\n]*<<'ORCHESTRE_DATA'\n[\s\S]*?\nORCHESTRE_DATA)\n~~~/g)].map(m => m[1]) }
// Each payload carries its "_digest" (0.20.0), which must match: parse checks it and gives the object without it. No command
// holds a curly brace (1.1.0, D2 of plan v1-1: Claude Code's permission check asks about a quote inside a curly brace still
// open), whatever its texts: parse checks it on every progress command of every scenario. seenCommands: the builders met
function parse(c) {
  const m = c.match(/progress\.mjs"? (\S+) ("[^"]*"|\S+) <<'ORCHESTRE_DATA'\n([\s\S]*)\nORCHESTRE_DATA$/)
  assert.ok(m, 'malformed progress command: ' + c)
  assert.ok(!c.includes('{'), `${m[1]}: a curly brace in a progress command: ${c}`)
  const { _digest, ...E } = readPayload(m[3])
  assert.equal(_digest, payloadDigest(E), `${m[1]}: _digest missing or wrong`)
  seenCommands.add(m[1] === 'step' ? `step ${E.step}${E.isolated === true ? ' isolated' : ''}` : m[1] === 'close' && 'part' in E ? 'close part' : m[1])
  return { cmd: m[1], plan: m[2], E }
}
// A text of a progress payload cut by "…" while the same prompt gives it longer (0.22.2, issue #22): the agent that copies the
// command sees both, completes the cut text in the heredoc, and the payload fails its digest. For each string of each payload
// of the prompt (nested ones included) that ends with "…": a violation when the prompt, its whitespace collapsed, holds that text
// without the "…" followed by more text (an occurrence followed by the "…" itself is the payload's own). A declaration, hoisted:
// scenario() and play() collect the violations of every call and assert them after the run, as for the calls without an answer
function cutPayloads(prompt) {
  const flat = String(prompt).replace(/\s+/g, ' '), found = []
  const walk = x => {
    if (typeof x === 'string') {
      if (!x.endsWith('…') || x.length < 2) return
      const head = x.slice(0, -1)
      for (let i = flat.indexOf(head); i !== -1; i = flat.indexOf(head, i + 1)) {
        const next = flat.slice(i + head.length)
        if (next.trim() && !next.startsWith('…')) { found.push(`"${x.length > 70 ? x.slice(0, 69) + '…' : x}": the prompt holds it longer`); return }
      }
    } else if (Array.isArray(x)) x.forEach(walk)
    else if (x && typeof x === 'object') Object.values(x).forEach(walk)
  }
  for (const c of progressCommands(String(prompt))) walk(parse(c).E)
  return found
}
// The Bash tool of Claude Code decodes the \uXXXX sequences of a command before the shell reads it (issue #1); the agents
// played by play() go through the same decoding when BASH_TOOL.decodes is on
const BASH_TOOL = { decodes: false }
const bashTool = c => (BASH_TOOL.decodes ? c.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : c)
const progressOf = (calls, label, i = 0) => progressCommands(byLabel(calls, label)[i].prompt).map(parse)
const HEADER = 'Plan progress: your first command, before any other'
const s00 = (extra = {}) => ({ 'T00 · worker': [withProgress(report(0))], 'T00 · verification': [withProgress(ok(1))], 'T00 · evaluation': [withProgress({ verdict: 'pass' })], 'T00 · merge': [withProgress(MOK)], 'T00 · progress': [withProgress(SOK)], ...extra })
const s01 = () => ({ 'T01 · worker': [withProgress(report(1, { branch: 'task/T01' }))], 'T01 · verification': [withProgress(ok(2))], 'T01 · evaluation': [withProgress({ verdict: 'pass' })], 'T01 · merge': [withProgress(MOK)], 'T01 · progress': [withProgress(SOK)] })
const ISSUE_E = { task: 'T00', title: 'UpdateUserSchema contract', context: 'isSuperAdmin optional', human: false, options: [{ id: 'A', description: 'Keep optional and test rule (d)', impact: 'one more test', recommended: true }, { id: 'B', description: 'Make the field required', impact: 'breaks partial calls', recommended: false }] }
// The issue of RP_E as close gets it (0.20.0): whole, its options with their actions, the task added brought back to phase 1
const ISSUE_WHOLE = { ...ISSUE_E, options: [{ ...RP_E.issues[0].options[0], added_tasks: [{ id: 'T00C', title: 'Rule d test', phase: 1, content: '---\nid: T00C\nphase: 1\nmodel: sonnet\n---\n' }] }, RP_E.issues[0].options[1]] }

await test('V1: progress — the plan reader opens the run, each agent first runs its step, the scribe closes before its commit, the clerk closes the run', async () => {
  const { res, calls, q } = await scenario('V1', { 'plan-reader': [planOpened(T00)], ...s00(), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished'); assert.deepEqual(res.progress_failures, [])
  const lp = byLabel(calls, 'plan-reader')[0].prompt
  assert.ok(lp.startsWith(HEADER + ', opens the run'))
  assert.deepEqual(progressOf(calls, 'plan-reader'), [{ cmd: 'run-start', plan: 'plans/p', E: { phase: 1, mode: 'phase', parallelism: 4, max_fixes: 2, max_auto_decisions: 3 } }])
  assert.ok(lp.includes('plan-lint.mjs plans/p --reader --phase 1') && lp.includes('with run_start_ok'))
  for (const [l, E] of [['T00 · worker', { task: 'T00', step: 'worker', isolated: false, model: 'sonnet' }], ['T00 · verification', { task: 'T00', step: 'verification' }], ['T00 · evaluation', { task: 'T00', step: 'evaluation' }], ['T00 · merge', { task: 'T00', step: 'merge' }]]) {
    assert.ok(byLabel(calls, l)[0].prompt.startsWith(HEADER), l + ': step first')
    assert.deepEqual(progressOf(calls, l), [{ cmd: 'step', plan: 'plans/p', E }], l)
  }
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.deepEqual(progressOf(calls, 'T00 · progress'), [{ cmd: 'step', plan: 'plans/p', E: { task: 'T00', step: 'progress' } }, { cmd: 'close', plan: 'plans/p', E: { task: 'T00', status: 'merged', attempts: 1, branch: 'task/T00' } }])
  // 0.20.0: a task with findings closes through the scribe, which writes DISCOVERY.md only, then runs close, which commits
  assert.ok(!sc.includes('- PROGRESS.md: row') && sc.includes('Never write HANDOFF.md, PROGRESS.md, a task or an amendment yourself, and make no commit') && sc.includes('commits them with DISCOVERY.md, with the message "progress(T00): merged"'))
  assert.ok(sc.indexOf('progress.mjs close') > sc.indexOf('DISCOVERY.md: integrate'), 'close written after the rest')
  assert.deepEqual([byLabel(calls, 'T00 · progress')[0].opts.agentType, byLabel(calls, 'T00 · progress')[0].opts.model], ['orchestre:scribe', 'sonnet'])
  const clerk = byLabel(calls, 'run end · progress')
  assert.equal(clerk.length, 1); assert.equal(idx(calls, 'run end · progress'), calls.length - 1, 'the clerk comes last')
  assert.deepEqual([clerk[0].opts.agentType, clerk[0].opts.model, clerk[0].opts.schema.required], ['orchestre:clerk', 'haiku', ['progress_ok']])
  const [re] = progressOf(calls, 'run end · progress')
  assert.deepEqual([re.cmd, re.E.status, re.E.not_started, re.E.open_issues], ['run-end', 'finished', [], []])
  assert.deepEqual(re.E.tasks, [{ id: 'T00', status: 'merged', attempts: 1, branch: 'task/T00' }], 'summary without the workers\' summaries')
  for (const x of ['1. `git switch plan/p`', '`git diff --name-only HEAD -- plans/p/PROGRESS.md`', '`git commit -m "progress: end of the run of phase 1" -- plans/p/PROGRESS.md`']) assert.ok(clerk[0].prompt.includes(x), 'clerk: ' + x)
  assert.ok(!clerk[0].prompt.includes('git add'), 'the clerk only commits PROGRESS.md')
  assert.deepEqual([byLabel(calls, 'plan-reader')[0].opts.schema.required, byLabel(calls, 'T00 · progress')[0].opts.schema.required, byLabel(calls, 'T00 · worker')[0].opts.schema.required], [['ok', 'tasks', 'all', 'max_phase', 'digest', 'run_start_ok', 'run_start_output', 'apply_ok'], ['progress_ok'], ['status', 'summary', 'branch', 'path']], 'result required only where it decides what follows')
  drained('V1', q)
})
await test('V2: progress — fix and its rejection, escaped text; full close in autonomous mode (auto-decision, added task, amendment, replanning)', async () => {
  const M = "[text] the option's `--force` costs $5", LONG = '[code] npm test: 2 failures\n  at a.test.ts:12\n' + 'x'.repeat(400)
  const { res, calls, q } = await scenario('V2', {
    'plan-reader': [planOpened(T00, T01)], 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))],
    'T00 · evaluation': [withProgress({ verdict: 'fail', gaps: [M, LONG] }), withProgress({ verdict: 'pass' })], 'T00 · fix 1': [withProgress(report(1))],
    'T00 · merge': [withProgress(MOK)], 'T00 · replanning': [RP_E], 'T00 · progress': [withProgress(SOK)], ...s01(), 'run end · progress': [COK] }, { ...AP, mode: 'auto' })
  const LONG_ONE = '[code] npm test: 2 failures at a.test.ts:12 ' + 'x'.repeat(400)
  assert.equal(LONG_ONE.length, 444)
  assert.equal(res.status, 'rerun'); assert.deepEqual(res.progress_failures, [])
  const fix = byLabel(calls, 'T00 · fix 1')[0].prompt
  // 1.1.0 (D3 of plan v1-1): the step of a fix carries the number and the natures of the gaps, never their text
  assert.deepEqual(progressOf(calls, 'T00 · fix 1'), [{ cmd: 'step', plan: 'plans/p', E: { task: 'T00', step: 'fix', rejection: { attempt: 1, by: 'evaluation', count: 2, natures: ['text', 'code'] }, model: 'sonnet' } }], 'the step of a fix without its gaps')
  assert.ok(fix.includes(LONG), 'the fix worker gets the whole gap')
  assert.ok(progressCommands(fix).every(c => !c.includes('npm test') && !c.includes('--force')), 'no gap text in the data of the step')
  assert.ok(fix.includes("the option's `--force` costs $5") && !fix.includes('\\u0027'), 'apostrophe, backtick and dollar as they are, in the quoted heredoc')
  const D = { task: 'T00', title: 'UpdateUserSchema contract', option: 'A', description: 'Keep optional and test rule (d)' }
  // 0.20.0: the whole close goes to close: the replanner's entries, the rejection uncut, the decided issue whole with auto (close
  // applies its option: its entries, its task brought back to phase 1, its amendment); nothing of it in the scribe's instruction
  const [A, B] = RP_E.issues[0].options
  assert.deepEqual(progressOf(calls, 'T00 · progress')[1].E, {
    task: 'T00', status: 'merged', attempts: 2, branch: 'task/T00', entries: [{ type: 'deviation', severity: 'major', description: 'contract widened' }],
    rejections: [{ attempt: 1, by: 'evaluation', gaps: [M, '[code] npm test: 2 failures at a.test.ts:12 ' + 'x'.repeat(400)] }],
    issues: [{ task: 'T00', title: 'UpdateUserSchema contract', context: 'isSuperAdmin optional', human: false, auto: 'A', options: [
      { ...A, added_tasks: [{ id: 'T00C', title: 'Rule d test', phase: 1, content: '---\nid: T00C\nphase: 1\nmodel: sonnet\n---\n' }] }, B] }],
    replanning: true })
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(sc.includes('Decisions taken automatically in this close: ["UpdateUserSchema contract: Keep optional and test rule (d)"]') && sc.includes('(`ls -d <path>`)') && sc.includes('Return in "missing" each path'))
  assert.ok(!sc.includes('plan-lint.mjs') && !sc.includes('- HANDOFF.md') && !sc.includes('New tasks: create them'), 'neither plan-lint, nor HANDOFF.md, nor a task for the scribe')
  assert.deepEqual(progressOf(calls, 'T01 · progress')[1].E, { task: 'T01', status: 'merged', attempts: 1, branch: 'task/T01' }, 'nothing of T00 in the close of T01')
  const re = progressOf(calls, 'run end · progress')[0].E
  assert.deepEqual([re.status, re.auto_decisions, re.added_tasks], ['rerun', [D], [{ id: 'T00C', phase: 1, title: 'Rule d test', added_by: 'T00' }]])
  assert.deepEqual(res.added_tasks, [{ id: 'T00C', phase: 1, title: 'Rule d test' }], 'summary of the pilot unchanged')
  drained('V2', q)
})
await test('V3: progress — parallel tasks → worker step with isolated=true, run by the clerk (0.18.2); script path with a space quoted', async () => {
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }
  const T03 = { ...T00, id: 'T03', title: 'Again', file: 'plans/p/tasks/T03.md', resources: [] }
  const tt = id => ({ [`${id} · start`]: [COK], [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [withProgress(ok(id))], [`${id} · evaluation`]: [withProgress({ verdict: 'pass' })], [`${id} · merge`]: [withProgress(MOK)], [`${id} · progress`]: [withProgress(SOK)] })
  const PROG_SPACE = '/Users/x y/.claude/plugins/cache/circle/orchestre/0.8.0/scripts/progress.mjs'
  // Args values as strings or negative: integers valid for the progress schema
  const { res, calls, q } = await scenario('V3', { 'plan-reader': [planOpened(T02, T03)], ...tt('T02'), ...tt('T03'), 'run end · progress': [COK] }, { progress: PROG_SPACE, max_fixes: '2', max_auto_decisions: -1 })
  assert.equal(res.status, 'finished')
  assert.deepEqual(progressOf(calls, 'plan-reader')[0].E, { phase: 1, mode: 'phase', parallelism: 4, max_fixes: 2, max_auto_decisions: 0 })
  assert.deepEqual(res.progress_failures, [])
  for (const id of ['T02', 'T03']) assert.deepEqual(progressOf(calls, `${id} · start`), [{ cmd: 'step', plan: 'plans/p', E: { task: id, step: 'worker', isolated: true, model: 'sonnet' } }])
  assert.ok(byLabel(calls, 'T02 · start')[0].prompt.includes(`~~~sh\nnode "${PROG_SPACE}" step plans/p <<'ORCHESTRE_DATA'\ntask T02\nstep worker\nisolated true\n`))
  drained('V3', q)
})
await test('V4: progress — issues of the close passed whole, with their actions (0.20.0); run-end gets them without; the stop issue goes to the clerk', async () => {
  // Fresh answers for each scenario: the queues drain
  const withDev = () => ({ 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · replanning': [RP_E] })
  let { res, calls, q } = await scenario('V4a', { 'plan-reader': [planOpened(T00, T01)], ...s00(withDev()), ...s01(), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished')
  assert.deepEqual(progressOf(calls, 'T00 · progress')[1].E.issues, [ISSUE_WHOLE])
  assert.equal(res.open_issues[0].options[0].amendments[0].id, 'T01', 'the summary of the pilot keeps the actions')
  let re = progressOf(calls, 'run end · progress')[0].E
  assert.deepEqual(re.open_issues, [ISSUE_E]); assert.ok(!('stop_issue' in re))
  drained('V4a', q)
  ;({ res, calls, q } = await scenario('V4b', { 'plan-reader': [planOpened(T00, T01)], ...s00(withDev()), 'run end · progress': [COK] }, { ...AP, mode: 'deviation' }))
  assert.equal(res.status, 'awaiting-ruling'); assert.deepEqual(res.not_started, ['T01'])
  assert.deepEqual(progressOf(calls, 'T00 · progress')[1].E.issues, [ISSUE_WHOLE])
  re = progressOf(calls, 'run end · progress')[0].E
  assert.deepEqual([re.status, re.stop_issue, re.open_issues, re.not_started], ['awaiting-ruling', ISSUE_E, [], ['T01']])
  drained('V4b', q)
})
await test('V6: progress — run start refused by the script → error, no task and no clerk', async () => {
  const E1 = 'progress: PROGRESS.md, row 5: unknown status "in-progress" for T00'
  let { res, calls, q } = await scenario('V6a', { 'plan-reader': [{ ok: false, tasks: [], run_start_ok: false, progress_error: E1 }] }, AP)
  assert.equal(res.status, 'error'); assert.ok(res.detail.startsWith('progress: run not opened') && res.detail.includes(E1))
  assert.deepEqual(res.progress_failures, [{ task: null, step: 'run-start', error: E1 }]); assert.equal(calls.length, 1)
  drained('V6a', q)
  // 0.20.0: a run start refused runs no apply: the rulings stay recorded
  assert.ok(byLabel(calls, 'plan-reader')[0].prompt.includes('Otherwise, stop there without doing anything else'))
  assert.deepEqual(res.rulings_applied, [])
  ;({ res, calls, q } = await scenario('V6c', { 'plan-reader': [plan(T00)] }, AP))
  assert.equal(res.status, 'error'); assert.deepEqual(res.progress_failures, [{ task: null, step: 'run-start', error: 'result not reported' }])
  drained('V6c', q)
  // First agent without an answer: we do not know if the run is opened, no clerk
  ;({ res, calls, q } = await scenario('V6e', { 'plan-reader': [null] }, AP))
  assert.deepEqual([res.status, calls.length], ['error', 1])
  drained('V6e', q)
})
await test('V7: progress — step failed or not reported → the run goes on, progress_failures cites it', async () => {
  const { res, q } = await scenario('V7', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · worker': [report(0)], 'T00 · verification': [{ ...ok(1), progress_ok: false, progress_error: 'progress: lock held' }] }), 'run end · progress': [{ progress_ok: false, progress_error: 'progress: no run in progress' }] }, AP)
  assert.equal(res.status, 'finished')
  assert.deepEqual(res.progress_failures, [{ task: 'T00', step: 'worker', error: 'result not reported' }, { task: 'T00', step: 'verification', error: 'progress: lock held' }, { task: null, step: 'run-end', error: 'progress: no run in progress' }])
  drained('V7', q)
  // Clerk that could not switch to the integration branch: PROGRESS.md not committed, reported
  const r2 = await scenario('V7b', { 'plan-reader': [planOpened(T00)], ...s00(), 'run end · progress': [{ progress_ok: true, commit: '', detail: 'git switch refused: local changes' }] }, AP)
  assert.deepEqual(r2.res.progress_failures, [{ task: null, step: 'run-end', error: 'PROGRESS.md not committed: git switch refused: local changes' }])
  drained('V7b', r2.q)
  // Clerk without an answer, or that throws (usage limit): the summary comes back to the pilot all the same
  for (const [name, answer, error] of [['V7c', null, 'clerk without an answer'], ['V7d', () => { throw new Error('usage limit') }, 'clerk failed: Error: usage limit']]) {
    const r3 = await scenario(name, { 'plan-reader': [planOpened(T00, T01)], ...s00({ 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · replanning': [RP_E] }), ...s01(), 'run end · progress': [answer] }, AP)
    assert.equal(r3.res.status, 'finished'); assert.equal(r3.res.open_issues[0].options[0].amendments[0].id, 'T01', 'actions kept')
    assert.deepEqual(r3.res.progress_failures, [{ task: null, step: 'run-end', error }])
    drained(name, r3.q)
  }
})
await test('V8: progress — close not written → human stop; the clerk runs all the same', async () => {
  // 0.20.0: close writes everything or nothing; refused for another reason than an altered payload, it is not run again
  let { res, calls, q } = await scenario('V8a', { 'plan-reader': [planOpened(T00, T01)], ...s00({ 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · replanning': [{ major: false, entries: [{ type: 'deviation', severity: 'minor', description: 'isSuperAdmin optional' }], issues: [] }], 'T00 · progress': [{ progress_ok: false, progress_error: 'progress: write refused' }] }), 'run end · progress': [COK] }, AP)
  assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.human, res.not_started], ['awaiting-ruling', 'Progress of T00 not committed', true, ['T01']])
  assert.equal(res.stop_issue.context, 'close refused: progress: write refused. Nothing of the close is written (HANDOFF.md, tasks, amendments, ISSUES.json); the run end closes T00 in progress.json from the summary. HANDOFF entries not written: ["deviation · minor · isSuperAdmin optional"]')
  assert.deepEqual(res.progress_failures, [{ task: 'T00', step: 'close', error: 'progress: write refused' }])
  assert.equal(byLabel(calls, 'T00 · progress').length, 1, 'not run again')
  const re = progressOf(calls, 'run end · progress')[0].E
  assert.deepEqual([re.status, re.stop_issue.title, re.tasks], ['awaiting-ruling', 'Progress of T00 not committed', [{ id: 'T00', status: 'merged', attempts: 1, branch: 'task/T00' }]])
  drained('V8a', q)
  // Post-merge check failed: its issue goes with the close
  ;({ res, calls, q } = await scenario('V8c', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · merge': [withProgress({ ok: false, merged: true, check_ok: false, detail: 'typecheck failed' })] }), 'run end · progress': [COK] }, AP))
  assert.equal(res.status, 'awaiting-ruling')
  assert.deepEqual(progressOf(calls, 'T00 · progress')[1].E.issues.map(p => [p.title, p.human]), [['Post-merge check failed after T00', true]])
  drained('V8c', q)
  // Authorization rule of progress missing: the verifier cites the progress command among the refused ones; it is not a failure of the task
  ;({ res, calls, q } = await scenario('V8d', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · verification': [{ ...ok(1), progress_ok: false, progress_error: 'permission refused', forbidden: [`node ${PROG} step plans/p --json '{}'`] }] }), 'run end · progress': [COK] }, AP))
  assert.equal(res.status, 'finished'); assert.equal(byLabel(calls, 'T00 · evaluation').length, 1); assert.deepEqual(res.reviews, [])
  drained('V8d', q)
})
await test("V9: progress — plan unreadable after the run start → clerk; exception of a task → summary for run-end", async () => {
  let { res, calls, q } = await scenario('V9a', { 'plan-reader': [{ ok: false, errors: ['T09: unknown dependency'], tasks: [], run_start_ok: true }], 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'error'); assert.deepEqual(progressOf(calls, 'run end · progress')[0].E.detail, 'T09: unknown dependency')
  drained('V9a', q)
  ;({ res, calls, q } = await scenario('V9b', { 'plan-reader': [planOpened(T00)], 'T00 · worker': [() => { throw new Error("the agent's process crashed") }], 'run end · progress': [COK] }, AP))
  assert.equal(res.status, 'partial')
  assert.deepEqual(progressOf(calls, 'run end · progress')[0].E.tasks, [{ id: 'T00', status: 'failed', blocker: ["workflow error: Error: the agent's process crashed"] }], 'attempts and branch unknown: progress keeps its own')
  drained('V9b', q)
})
await test('V13: progress — close with flaky tests, unverifiable criterion and review; in autonomous mode, issue without a single recommendation in the close', async () => {
  const UV = 'behavior in a worktree: the task runs in the main checkout'
  const R = { type: 'review', description: '.env.example: add MR_MAX' }
  let { res, calls, q } = await scenario('V13a', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · worker': [withProgress(report(0, { deviations: [R] }))], 'T00 · verification': [withProgress({ ...ok(1), flaky: ['journal.spec.ts:53'] })], 'T00 · evaluation': [withProgress({ verdict: 'pass', unverifiable: [UV] })], 'T00 · replanning': [KEEP(R.description)] }), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished')
  assert.deepEqual(progressOf(calls, 'T00 · progress')[1].E, { task: 'T00', status: 'merged', attempts: 1, branch: 'task/T00', entries: [{ type: 'review', severity: 'major', description: '.env.example: add MR_MAX' }], flaky: ['journal.spec.ts:53'], unverifiable: [UV], reviews: ['.env.example: add MR_MAX'], replanning: true })
  drained('V13a', q)
  const P2 = { title: 'Two recommended', context: '', options: [{ id: 'A', description: 'a', recommended: true }, { id: 'B', description: 'b', recommended: true }] }
  ;({ res, calls, q } = await scenario('V13b', { 'plan-reader': [planOpened(T00, T01)], ...s00({ 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · replanning': [{ major: true, entries: [], issues: [P2] }] }), 'run end · progress': [COK] }, { ...AP, mode: 'auto' }))
  assert.equal(res.status, 'awaiting-ruling')
  const cl = progressOf(calls, 'T00 · progress')[1].E
  assert.deepEqual(cl.issues, [{ task: 'T00', title: 'Two recommended', context: '', human: false, options: [{ id: 'A', description: 'a', recommended: true }, { id: 'B', description: 'b', recommended: true }] }])
  assert.ok(!('auto_decisions' in cl))
  drained('V13b', q)
  // Recommended option that cites a task nothing creates; cap of auto-decisions at 0: circuit breaker
  const P3 = { title: 'Code 1 accepted', options: [{ id: 'A', description: 'T06B will provide the script', recommended: true }, { id: 'B', description: 'other' }] }
  ;({ res, calls, q } = await scenario('V13c', { 'plan-reader': [planOpened(T00, T01)], ...s00({ 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · replanning': [{ major: true, entries: [], issues: [P3, issueN(1)] }] }), 'run end · progress': [COK] }, { ...AP, mode: 'auto', max_auto_decisions: 0 }))
  const [p3, p1] = progressOf(calls, 'T00 · progress')[1].E.issues
  assert.deepEqual([p3.title, p3.inconsistency, p1.title, p1.circuit_breaker], ['Code 1 accepted', 'cited tasks that do not exist and that the option does not create: T06B', 'P1', true])
  assert.equal(progressOf(calls, 'plan-reader')[0].E.max_auto_decisions, 0)
  drained('V13c', q)
})
await test('V10: without args.progress, instructions of 0.6.3: no progress command, no clerk', async () => {
  const { res, calls, q } = await scenario('V10', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.ok(!('progress_failures' in res))
  assert.ok(calls.every(c => !c.prompt.includes('progress.mjs') && !c.prompt.includes('Plan progress')))
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('- PROGRESS.md: row T00 → status "merged", attempts 1, branch task/T00'))
  drained('V10', q)
})

// ——— 0.8.0: the workflow played with the real progress.mjs, in a temporary repository; the simulated agents run the commands of their instruction ———
const PROGRESS_SCRIPT = join(resolve(dirname(SRC), '..'), 'scripts', 'progress.mjs')
// A task file that plan-lint accepts, and that close writes from the content of an added task (0.20.0)
const taskText = (id, dep, phase = 1) => `---\nid: ${id}\ntitle: Task ${id}\nphase: ${phase}\nmodel: sonnet\ndepends_on: [${dep.join(', ')}]\nparallel_batch: 1A\nowned_files:\n  - src/${id}/**\nresources: []\ntoken_estimate: 1.0M\nverification:\n  - "npm test"\ndefinition_of_done:\n  - "the test passes"\n---\n\n## Launch prompt\nYou carry out ${id}.\n`
// A plan in the 0.12 format (tasks/, PROGRESS.md, English keys): plan-lint refuses a French plan (taches/)
function toyRepo() {
  const root = fs.mkdtempSync(join(tmpdir(), 'scenarios-progress-'))
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false')
  fs.writeFileSync(join(root, 'README.md'), 'x\n'); git('add', '.'); git('commit', '-qm', 'init')
  const d = join(root, 'plans', 'p')
  fs.mkdirSync(join(d, 'tasks'), { recursive: true })
  const writeTask = (id, dep) => fs.writeFileSync(join(d, 'tasks', `${id}-x.md`), taskText(id, dep))
  writeTask('T00', []); writeTask('T01', ['T00'])
  fs.writeFileSync(join(d, 'PROGRESS.md'), '# PROGRESS — p\n\n| ID | Title | Phase | Batch | Depends on | Model | Status | Attempts | Branch | Tokens est. / actual |\n|---|---|---|---|---|---|---|---|---|---|\n| T00 | Task T00 | 1 | 1A | — | sonnet | todo | 0 | — | 1.0M / — |\n| T01 | Task T01 | 1 | 1A | T00 | sonnet | todo | 0 | — | 1.0M / — |\n\nStatuses: todo · added · merged · blocked · failed · needs-human · cancelled\n')
  fs.writeFileSync(join(d, 'HANDOFF.md'), '# HANDOFF — p\n\nEntries: `deviation`, `blind-spot`, `decision`, `debt`, `needs-human`, `ticket`, `review`, rated `minor` or `major`.\n')
  fs.writeFileSync(join(d, 'DISCOVERY.md'), '# DISCOVERY — p\n\n## Existing context\n\n## Verified commands\n\n## Quick map\n\n## Observed conventions\n\n## Pitfalls and fixes\n\n## Context recommendations (end of run)\n')
  fs.writeFileSync(join(d, 'orchestre.config.json'), JSON.stringify({ integration_branch: 'plan/p' }))
  git('switch', '-qc', 'plan/p'); git('add', '.'); git('commit', '-qm', 'plan')
  return { root, git, writeTask, doc: () => JSON.parse(fs.readFileSync(join(d, 'progress.json'), 'utf8')), row: id => fs.readFileSync(join(d, 'PROGRESS.md'), 'utf8').split('\n').find(l => l.startsWith(`| ${id} `)) }
}
// The refusal of Claude Code's isolation guard, as an isolated worker reported it on a real run
const GUARD = 'This agent is isolated in a worktree, but this command is in a form too complex to verify that it stays inside the worktree. Refusing to run it.'
// The guard simulated on every command an isolated agent is given (0.22.0), by the rules of isolated-worker.md and
// challenger.md: a leading cd, export or assignment, a chaining, pipe, subcommand, heredoc or redirection, inline code, or an
// absolute path is refused. The commands are the backticked spans of the instruction outside its ~~~ blocks (the progress
// commands of those blocks are refused above); a <placeholder> reads as a word
const givenCommands = prompt => [...String(prompt).replace(/~~~sh\n[\s\S]*?\n~~~/g, '').matchAll(/`([^`\n]+)`/g)].map(m => m[1])
const refusedByGuard = c => {
  const s = String(c).replace(/<[a-z][a-z -]*>/g, 'x').trim()
  return /^(cd|export)\s/.test(s) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(s) || /&&|\|\||;|\||\$\(|<<|<|>/.test(s) || /\b(node|tsx|python3?|php|bash|sh|ruby|perl)\s+-[ec]\b/.test(s) || /(^|\s)['"]?[/~]/.test(s)
}
// Each progress command of the instruction goes through the shell, in order; the report carries their exit codes
async function play(name, D, q, args = {}) {
  const launched = [], unexpected = [], calls = [], cut = []
  const agent = async (prompt, opts = {}) => {
    const k = opts.label
    calls.push({ label: k, prompt }); seenPrompts.push({ label: k, prompt })
    cut.push(...cutPayloads(prompt).map(v => `${k}: ${v}`))
    if (!(k in q) || !q[k].length) { unexpected.push(k); throw new Error(`[${name}] unexpected call: ${k}`) }
    const v0 = q[k].shift(), cs = progressCommands(prompt), firstRun = launched.length
    // null: an agent that did not answer (expired login, usage limit) ran nothing either (0.19.0)
    if (v0 === null) return null
    if (opts.isolation === 'worktree') for (const c of givenCommands(prompt)) if (refusedByGuard(c)) launched.push({ label: k, code: 1, out: '', err: `${GUARD} ${c}` })
    // { before, answer }: what the agent does before its progress commands (the scribe writes DISCOVERY.md)
    // { tamper, answer } (0.20.0): the agent changes the command it runs, as a copy altered on the way
    const v = v0 && typeof v0 === 'object' && 'before' in v0 ? (v0.before(), v0.answer) : v0 && typeof v0 === 'object' && 'tamper' in v0 ? v0.answer : v0
    const tamper = v0 && typeof v0 === 'object' && 'tamper' in v0 ? v0.tamper : c => c
    // An agent isolated in a worktree is refused its progress commands by Claude Code's isolation guard (0.18.2): none is launched
    // wait (0.21.0): run again while it answers again, as the clerk does; ORCHESTRE_WAIT_SECONDS keeps each run short
    // A close in parts (1.1.0), by the rule of scribe.md and clerk.md: a part refused for an altered payload runs again, once,
    // alone; refused again, or refused for another reason, the agent stops there, without the parts after it
    const codes = []
    for (const c of cs) {
      if (opts.isolation === 'worktree') { launched.push({ label: k, code: 1, out: '', err: GUARD }); codes.push(1); continue }
      const once = () => { const r = spawnSync('sh', ['-c', bashTool(tamper(c))], { cwd: D.root, encoding: 'utf8', env: { ...process.env, ORCHESTRE_WAIT_SECONDS: '2' } }); launched.push({ label: k, code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }); return r }
      let r = once()
      while (r.status === 0 && /progress\.mjs"? wait /.test(c) && JSON.parse(r.stdout).again) r = once()
      const part = /progress\.mjs"? close /.test(c) && /\nparts \d+\n/.test(c)
      if (part && r.status !== 0 && /payload altered in transit/.test(r.stderr)) r = once()
      codes.push(r.status)
      if (part && r.status !== 0) break
    }
    // The output of close or of wait, copied as printed (0.20.0, 0.21.0), and the first line of the error of the last command
    const lastRun = launched[launched.length - 1]
    const outputOf = cmd => (cs.length && new RegExp(`progress\\.mjs"? ${cmd} `).test(cs[cs.length - 1]) && codes[codes.length - 1] === 0 ? JSON.parse(lastRun.out) : null)
    const closeOutput = outputOf('close'), waitOutput = outputOf('wait')
    const answer = sealed(k, typeof v === 'function' ? await v(prompt, opts) : v, prompt)
    // The clerk also runs the cleaning of the worktrees: its last line goes in "worktrees"
    const wt = [...prompt.matchAll(/`(node "?[^`"]*worktrees\.mjs"? clean [^`]*)`/g)].map(m => m[1])
    const cleaning = wt.map(c => { const r = spawnSync('sh', ['-c', c], { cwd: D.root, encoding: 'utf8' }); launched.push({ label: k, code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }); return r.stdout.trim() || r.stderr.trim() }).pop()
    // apply during the run (0.21.0), by the clerk, without JSON: its output copied as printed, or its error
    if (!cs.length && applyCmdIn(prompt) && !('apply' in answer)) {
      const r = spawnSync('sh', ['-c', applyCmdIn(prompt)], { cwd: D.root, encoding: 'utf8' }); launched.push({ label: k, code: r.status, out: r.stdout.trim(), err: r.stderr.trim() })
      return { ...answer, ...(r.status === 0 ? { progress_ok: true, apply: JSON.parse(r.stdout) } : { progress_ok: false, progress_error: r.stderr.trim().split('\n')[0] }) }
    }
    if (!cs.length) return answer
    const failed = codes[codes.length - 1] !== 0 && opts.isolation !== 'worktree' ? { progress_error: lastRun.err.split('\n')[0] } : {}
    const opens = cs[0].includes('progress.mjs" run-start') || cs[0].includes('progress.mjs run-start')
    // apply (0.20.0), after a run-start that passed: its output copied as printed, or its error
    let applied = {}
    if (opens && codes[0] === 0 && applyCmdIn(prompt) && !('apply' in answer)) {
      const r = spawnSync('sh', ['-c', applyCmdIn(prompt)], { cwd: D.root, encoding: 'utf8' }); launched.push({ label: k, code: r.status, out: r.stdout.trim(), err: r.stderr.trim() })
      applied = r.status === 0 ? { apply_ok: true, apply: JSON.parse(r.stdout) } : { apply_ok: false, apply_error: r.stderr.trim().split('\n')[0] }
    }
    const startLine = opens && codes[0] === 0 && !('run_start_output' in answer) ? { run_start_output: launched[firstRun].out } : {}
    return { ...answer, ...(opens ? { run_start_ok: codes[0] === 0 } : {}), ...startLine, ...applied, progress_ok: codes[codes.length - 1] === 0, ...failed, ...(closeOutput && !('close' in answer) ? { close: closeOutput } : {}), ...(waitOutput && !('wait' in answer) ? { wait: waitOutput } : {}), ...(cleaning ? { worktrees: cleaning } : {}) }
  }
  last = null
  const res = await run({ ...ARGS, progress: PROGRESS_SCRIPT, ...args }, agent, () => {}, () => {})
  last = { res, launched }
  assert.deepEqual(unexpected, [], `[${name}] call without an answer`)
  assert.deepEqual(cut, [], `[${name}] progress payload cut by "…" that the prompt gives longer`)
  return { res, launched, calls }
}
const T0 = { ...T00, resources: [], file: 'plans/p/tasks/T00-x.md', verification: ['npm test'] }
const T1 = { ...T01, model: 'sonnet', resources: [], file: 'plans/p/tasks/T01-x.md', verification: ['npm test'] }
await test('V11: real progress.mjs — T00 merged after a rejection, T01 blocked: progress.json valid, log in order, PROGRESS.md regenerated', async () => {
  const D = toyRepo()
  try {
    const M = "[text] false comment on the option's `--force` ($HOME)"
    const { res, launched } = await play('V11', D, {
      'plan-reader': [plan(T0, T1)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1), ok(2)], 'T00 · evaluation': [{ verdict: 'fail', gaps: [M] }, { verdict: 'pass' }],
      'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · progress': [SOK],
      'T01 · worker': [{ status: 'blocked', summary: 'blocked', branch: 'task/T01', path: D.root, blocker: 'ambiguous schema' }], 'T01 · replanning': [NOTHING], 'T01 · progress': [SOK],
      'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [], 'all the progress commands pass')
    assert.equal(launched.length, 15, '13 progress commands, apply (0.20.0, without a ruling) and the cleaning of the worktrees: T01, without a finding, closes through the clerk, without a step')
    assert.equal(res.status, 'partial'); assert.deepEqual(res.progress_failures, [])
    const doc = D.doc(), t = id => doc.tasks.find(x => x.id === id)
    assert.deepEqual(doc.runs.map(r => [r.number, r.status, r.phase, r.mode, r.parallelism, r.end !== null]), [[1, 'partial', 1, 'phase', 4, true]])
    assert.deepEqual([t('T00').status, t('T00').attempts, t('T00').branch, t('T00').step, t('T00').isolated], ['merged', 2, 'task/T00', null, false])
    assert.deepEqual(t('T00').rejections, [{ attempt: 1, by: 'evaluation', gaps: [M] }])
    assert.deepEqual([t('T01').status, t('T01').attempts, t('T01').blocker, t('T01').step], ['blocked', 1, ['ambiguous schema'], null])
    assert.deepEqual(doc.log.filter(e => e.task === 'T00').map(e => e.text), ['T00 starts (main checkout)', 'T00: verification', 'T00: evaluation', 'T00: attempt 1 rejected (evaluation): 1 gap(s)', 'T00: fix (attempt 2)', 'T00: verification', 'T00: evaluation', 'T00: merge', 'T00: progress', 'T00: merged (2 attempts)'])
    assert.deepEqual(doc.log.filter(e => e.task === 'T01').map(e => e.text), ['T01 starts (main checkout)', 'T01: replanning finished', 'T01: blocked (1 attempt) — ambiguous schema'])
    assert.match(D.row('T00'), /\| merged  \| 2 +\| task\/T00 \| 1\.0M \/ see \/workflows \|$/)
    assert.match(D.row('T01'), /\| blocked +\| 1 +\| task\/T01 \|/)
    // 0.20.0: close wrote HANDOFF.md and committed the plan, one commit per close; the scribe wrote DISCOVERY.md only
    const handoff = fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8')
    assert.ok(handoff.includes(`## T00\n\n- rejection · minor · attempt 1, evaluation: ${M}\n`) && handoff.includes('## T01\n\n- blocker · major · ambiguous schema\n'), handoff)
    assert.deepEqual(D.git('log', '--format=%s', '-2').trim().split('\n'), ['progress(T01): blocked', 'progress(T00): merged'])
    assert.equal(launched.find(l => l.label === 'run end · progress').out, 'progress: run 1 partial', 'nothing to commit for the clerk')
    assert.equal(launched[launched.length - 1].out, 'worktrees plans/p: 0 removed, 0 kept')
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('V11b (issue #1): real progress.mjs through the Bash tool that decodes \\uXXXX — apostrophes, backticks, $, globs and a literal \\u0027 reach progress.json as written', async () => {
  const D = toyRepo()
  BASH_TOOL.decodes = true
  try {
    // The texts of the issue: French free text, code names in Markdown, a variable, an issue title
    const GAP = "[code] l'hôte de `bodyStrippedPathPrefixes` ignore $bodyStrippedPathPrefixes (phase 3), *.ts, et le texte \\u0027 tel quel, {\"run\": 3} et \\\\u0041"
    const REVIEW = "relire `src/l'hôte.ts` d'un œil (phase 3), $HOME"
    const BLOCKER = "d'un `run-end` qui casse : $(echo boom) (phase 3), *"
    const { res, launched } = await play('V11b', D, {
      'plan-reader': [plan(T0, T1)], 'T00 · worker': [report(0, { deviations: [{ type: 'review', description: REVIEW }] })], 'T00 · verification': [ok(1), ok(2)],
      'T00 · evaluation': [{ verdict: 'fail', gaps: [GAP] }, { verdict: 'pass' }], 'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · replanning': [KEEP(REVIEW)], 'T00 · progress': [SOK],
      'T01 · worker': [{ status: 'blocked', summary: 'blocked', branch: 'task/T01', path: D.root, blocker: BLOCKER }], 'T01 · replanning': [NOTHING], 'T01 · progress': [SOK],
      'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [], 'every progress command passes the decoding')
    assert.deepEqual(res.progress_failures, [])
    const doc = D.doc(), t = id => doc.tasks.find(x => x.id === id)
    assert.deepEqual(t('T00').rejections, [{ attempt: 1, by: 'evaluation', gaps: [GAP] }], 'the gap as written, its literal \\u0027 included')
    assert.ok(doc.reviews.some(r => r.task === 'T00' && r.text === REVIEW), JSON.stringify(doc.reviews))
    assert.deepEqual(t('T01').blocker, [BLOCKER])
    assert.equal(doc.runs[0].status, 'partial', 'run-end written: the run no longer stays in progress')
    // The form of 0.17, through the same decoding: the \u0027 becomes a quote again and the shell breaks
    const E = { task: 'T01', status: 'cancelled', reason: "l'hôte `x` $y" }
    const old = `"${process.execPath}" "${PROGRESS_SCRIPT}" pilot plans/p --json '${JSON.stringify(E).replace(/'/g, '\\u0027').replace(/`/g, '\\u0060').replace(/\$/g, '\\u0024')}'`
    assert.notEqual(spawnSync('sh', ['-c', bashTool(old)], { cwd: D.root, encoding: 'utf8' }).status, 0, 'the 0.17 form breaks under the decoding')
    const json = `"${process.execPath}" "${PROGRESS_SCRIPT}" pilot plans/p <<'ORCHESTRE_JSON'\n${JSON.stringify(E)}\nORCHESTRE_JSON`
    const r = spawnSync('sh', ['-c', bashTool(json)], { cwd: D.root, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.ok(D.doc().log.some(e => e.kind === 'pilot' && e.text.includes("l'hôte `x` $y")))
    // The brace-free form of 1.1.0 keeps the guarantee: a text that holds \u sequences, backslashes and curly braces reaches
    // progress.json as written, through the same decoding, and the command holds neither a curly brace nor a \u
    const TRICKY = "d'un {\"run\": 3} \\u0027 \\\\u0041 \\x7b `x` $y"
    const F = { task: 'T00', status: 'cancelled', reason: TRICKY }
    const now = `"${process.execPath}" "${PROGRESS_SCRIPT}" pilot plans/p <<'ORCHESTRE_DATA'\n${writePayload(F)}\nORCHESTRE_DATA`
    assert.ok(!now.includes('{') && !/\\u/.test(now) && bashTool(now) === now, now)
    const r2 = spawnSync('sh', ['-c', bashTool(now)], { cwd: D.root, encoding: 'utf8' })
    assert.equal(r2.status, 0, r2.stderr)
    assert.ok(D.doc().log.some(e => e.kind === 'pilot' && e.text.endsWith(`— ${TRICKY}`)), JSON.stringify(D.doc().log.slice(-2)))
  } finally { BASH_TOOL.decodes = false; fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('V12: real progress.mjs — exception of a task: run-end closes it as failed and regenerates PROGRESS.md, which the clerk will commit', async () => {
  const D = toyRepo()
  try {
    const { res, launched } = await play('V12', D, { 'plan-reader': [plan(T0)], 'T00 · worker': [() => { throw new Error('boom') }], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.equal(res.status, 'partial'); assert.deepEqual(res.progress_failures, [])
    assert.equal(launched.find(l => l.label === 'run end · progress').out, 'progress: run 1 partial; PROGRESS.md regenerated, to commit')
    const t = D.doc().tasks.find(x => x.id === 'T00')
    assert.deepEqual([t.status, t.step, t.blocker], ['failed', null, ['workflow error: Error: boom']])
    assert.match(D.row('T00'), /\| failed +\| 1 +\|/, 'attempts of progress (worker step), not the 0 of the summary')
    assert.equal(D.git('status', '--porcelain'), ' M plans/p/PROGRESS.md\n', 'only PROGRESS.md, progress.json outside git')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// The real progress.mjs run directly in a toy repository, as the pilot does between two runs (0.20.0): rule records the user's
// rulings; seed raises issues through a close of T00 in a run of its own, as a stopped run leaves them
const script = (D, cmd, E) => { const r = spawnSync(process.execPath, [PROGRESS_SCRIPT, cmd, 'plans/p', ...(E ? ['--json', JSON.stringify(E)] : [])], { cwd: D.root, encoding: 'utf8' }); assert.equal(r.status, 0, `${cmd}: ${r.stderr}`); return r.stdout.trim() }
const seed = (D, issues) => {
  script(D, 'run-start', { phase: 1, mode: 'phase', parallelism: 4, max_fixes: 2, max_auto_decisions: 3 })
  const out = JSON.parse(script(D, 'close', { task: 'T00', status: 'needs-human', attempts: 1, branch: 'task/T00', issues }))
  script(D, 'run-end', { status: 'awaiting-ruling', tasks: [], open_issues: [] })
  if (D.git('status', '--porcelain').trim()) D.git('commit', '-qam', 'progress: end of run 1')
  return out.issues
}
const register = D => JSON.parse(fs.readFileSync(join(D.root, 'plans', 'p', 'ISSUES.json'), 'utf8'))
await test('V14: real progress.mjs — full close in autonomous mode (auto-decision, added task, stop issue, review), then ruling at the next run', async () => {
  const D = toyRepo()
  try {
    const P2 = { title: 'Two recommended', context: "either one, the user's call", options: [{ id: 'A', description: 'a', recommended: true, entries: [{ type: 'debt', severity: 'minor', description: 'x' }] }, { id: 'B', description: 'b', recommended: true }] }
    const R = { type: 'review', description: '.env.example: add MR_MAX' }
    // 0.20.0: the option's task carries a content plan-lint accepts (phase 0, brought back to 1); close writes it, the scribe no longer does
    const [A, B] = RP_E.issues[0].options
    const RP = { ...RP_E, issues: [{ ...RP_E.issues[0], options: [{ ...A, added_tasks: [{ id: 'T00C', title: 'Rule d test', phase: 0, content: taskText('T00C', ['T00'], 0) }] }, B] }, P2], reviews: [{ deviation: R.description, review: R.description }] }
    const run1 = await play('V14a', D, {
      'plan-reader': [plan(T0, T1)], 'T00 · worker': [report(0, { deviations: [...DEVIATION, R] })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
      'T00 · replanning': [RP], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'auto' })
    assert.deepEqual(run1.launched.filter(l => l.code !== 0), [])
    assert.equal(run1.res.status, 'awaiting-ruling'); assert.deepEqual(run1.res.progress_failures, [])
    let doc = D.doc()
    assert.deepEqual(doc.tasks.map(x => [x.id, x.status, x.added_by]), [['T00', 'merged', null], ['T00C', 'added', 'T00'], ['T01', 'todo', null]])
    assert.deepEqual(doc.auto_decisions, [{ run: 1, task: 'T00', title: 'UpdateUserSchema contract', option: 'A', description: 'Keep optional and test rule (d)' }])
    assert.deepEqual(doc.issues.map(p => [p.run, p.task, p.title, p.role, p.status, p.options.length]), [[1, 'T00', 'Two recommended', 'stop', 'open', 2], [1, 'T00', 'UpdateUserSchema contract', 'open', 'settled', 2]])
    assert.deepEqual(doc.reviews.map(r => [r.task, r.text, r.run]), [['T00', '.env.example: add MR_MAX', 1]])
    assert.deepEqual([doc.runs[0].status, doc.runs[0].added_tasks, doc.runs[0].not_started], ['awaiting-ruling', [{ id: 'T00C', phase: 1, title: 'Rule d test' }], ['T01']])
    assert.ok(doc.log.some(e => e.kind === 'amendment' && e.task === 'T01'))
    assert.ok(/\| T00C \| Rule d test /.test(D.row('T00C')), 'row added by the script, title from the replanner')
    // close applied the decided option and committed it: the task file, the amendment, HANDOFF.md and ISSUES.json, nothing left over
    const P = join(D.root, 'plans', 'p')
    assert.ok(fs.readFileSync(join(P, 'tasks', 'T00C-rule-d-test.md'), 'utf8').startsWith('---\nid: T00C\ntitle: Task T00C\nphase: 1\n'))
    assert.ok(fs.readFileSync(join(P, 'tasks', 'T01-x.md'), 'utf8').includes('  - "pnpm test:rule-d"'))
    assert.ok(fs.readFileSync(join(P, 'HANDOFF.md'), 'utf8').includes('- decision · major · UpdateUserSchema contract: option A taken automatically (autonomous mode) — Keep optional and test rule (d)\n- debt · minor · document the contract\n'))
    const reg = JSON.parse(fs.readFileSync(join(P, 'ISSUES.json'), 'utf8'))
    assert.deepEqual(reg.issues.map(p => [p.title, p.status, p.ruling ? p.ruling.author : null]), [['Two recommended', 'open', null], ['UpdateUserSchema contract', 'settled', 'auto']])
    assert.equal(D.git('status', '--porcelain'), '', 'close committed the whole close')
    // Run 2 (0.20.0): the user settles "Two recommended" with rule, between the runs; the plan reader opens the run and applies it
    const id = reg.issues.find(p => p.title === 'Two recommended').id
    script(D, 'rule', { issue: id, option: 'A' })
    const run2 = await play('V14b', D, { 'plan-reader': [plan({ ...T0, status: 'merged' })], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(run2.launched.filter(l => l.code !== 0), [])
    const out = JSON.parse(run2.launched[1].out)
    assert.deepEqual([run2.launched[0].out.split(';')[0], out.applied, out.rejected, out.message.split(';')[0]], ['progress: run 2 opened (phase 1, mode phase)', [{ issue: id, task: 'T00', option: 'A', text: null }], [], `1 ruling applied (${id})`])
    assert.deepEqual(run2.launched.slice(2).map(l => l.out.split(';')[0]), ['progress: run 2 finished', 'worktrees plans/p: 0 removed, 0 kept'])
    assert.equal(run2.res.status, 'finished'); assert.deepEqual(run2.res.rulings_applied, [{ issue: id, task: 'T00', option: 'A', text: null }])
    doc = D.doc()
    assert.deepEqual([doc.issues[0].status, doc.issues[0].chosen_option], ['settled', 'A'])
    assert.deepEqual(doc.runs.map(r => [r.number, r.status]), [[1, 'awaiting-ruling'], [2, 'finished']])
    assert.deepEqual(doc.runs[1].rulings_applied, [{ task: 'T00', title: 'Two recommended', option: 'A' }], 'kept by run-end: the summary no longer carries rulings_applied')
    assert.ok(fs.readFileSync(join(P, 'HANDOFF.md'), 'utf8').includes('- decision · major · Two recommended: option A settled by the user — a\n- debt · minor · x\n'))
    assert.deepEqual(register(D).issues.find(p => p.id === id).ruling.author, 'user')
    assert.equal(D.git('log', '--format=%s', '-1').trim(), `progress: rulings ${id}`)
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('V15: real progress.mjs — task added by a ruling (apply) kept in the run despite the run-end summary, which does not know it', async () => {
  const D = toyRepo()
  try {
    const [id] = seed(D, [{ title: 'Contract', context: 'c', human: false, options: [{ id: 'B', description: 'Test', recommended: true, added_tasks: [{ id: 'T00D', title: 'Contract test', phase: 1, content: taskText('T00D', ['T00']) }] }, { id: 'C', description: 'Leave it' }] }])
    script(D, 'rule', { issue: id, option: 'B' })
    const r = await play('V15', D, { 'plan-reader': [plan({ ...T0, status: 'needs-human' })], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(r.launched.filter(l => l.code !== 0), [])
    assert.deepEqual(JSON.parse(r.launched[1].out).added_tasks, [{ id: 'T00D', title: 'Contract test', phase: 1 }])
    const doc = D.doc()
    assert.deepEqual(doc.runs[1].added_tasks, [{ id: 'T00D', phase: 1, title: 'Contract test' }])
    assert.deepEqual(doc.tasks.find(x => x.id === 'T00D').added_by, 'T00')
    assert.deepEqual(r.res.added_tasks, [], 'not an added task of the run: the plan read after apply already has it')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— Batch A (0.8.0): environment of the working folders, branch taken back, cleaning of the worktrees ———
const SETUP = { setup: ['pnpm install --frozen-lockfile', 'pnpm prisma generate'], shared_setup: { 'test-db': ['pnpm db:test:prepare'], unused: ['make x'] } }
await test('A1: setup run by each worker on its branch and by the integrator before the check; shared setup only under the declared resource', async () => {
  const TB = { ...T00, resources: ['test-db'] }, TN = { ...T01, depends_on: [], resources: [] }
  const { res, calls, q } = await scenario('A1', { 'plan-reader': [plan(TB, TN)], ...t00(), 'T00 · progress': [SOK], 'T01 · worker': [report(1, { branch: 'task/T01', path: '/wt/T01' })], 'T01 · verification': [ok(2)], 'T01 · evaluation': [{ verdict: 'pass' }], 'T01 · merge': [MOK], 'T01 · progress': [SOK] }, SETUP)
  assert.equal(res.status, 'finished')
  const w0 = byLabel(calls, 'T00 · worker')[0].prompt, w1 = byLabel(calls, 'T01 · worker')[0].prompt
  assert.ok(w0.includes('Environment setup, once on your branch, before any other work: run one by one, as they are, these project commands: `pnpm install --frozen-lockfile`, `pnpm prisma generate`, `pnpm db:test:prepare`.'))
  assert.ok(w1.includes('these project commands: `pnpm install --frozen-lockfile`, `pnpm prisma generate`.'), 'T01 does not declare test-db')
  assert.ok(w0.indexOf('Environment setup') > w0.indexOf('Branch:'), 'after the branch')
  assert.ok(!w0.includes('make x') && !w1.includes('make x'))
  const f0 = byLabel(calls, 'T00 · merge')[0].prompt
  assert.ok(f0.indexOf('`pnpm db:test:prepare`') > f0.indexOf('return merged=true') && f0.indexOf('`pnpm db:test:prepare`') < f0.indexOf('this check command'), 'integrator: between the merge and the check')
  assert.ok(f0.includes('do not run the check: return check_ok=false'))
  assert.ok(!byLabel(calls, 'T01 · merge')[0].prompt.includes('db:test:prepare'))
  assert.ok(!/setup/i.test(byLabel(calls, 'T00 · verification')[0].prompt), 'the verifier sets up nothing')
  drained('A1', q)
})
await test('A2: without setup, or malformed, no instruction; branch taken back by a merge, never a rebase; guard recalled to the isolated worker only', async () => {
  let { calls, q } = await scenario('A2', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] }, { setup: 'pnpm install', shared_setup: [['x']] })
  const w = byLabel(calls, 'T00 · worker')[0].prompt
  assert.ok(calls.every(c => !c.prompt.includes('Environment setup')))
  for (const x of ['git merge-base --is-ancestor plan/p HEAD', 'git merge --no-edit plan/p', 'git merge --abort', 'Never a rebase or a reset']) assert.ok(w.includes(x), 'taken back: ' + x)
  assert.ok(!w.includes('isolation guard'), 'main checkout: no guard')
  drained('A2', q)
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }, T03 = { ...T02, id: 'T03', file: 'plans/p/tasks/T03.md' }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  ;({ calls, q } = await scenario('A2b', { 'plan-reader': [plan(T02, T03)], ...tt('T02'), ...tt('T03') }))
  assert.ok(byLabel(calls, 'T02 · worker')[0].prompt.includes("You are in an isolated worktree: Claude Code's isolation guard only accepts simple commands there"))
  drained('A2b', q)
})
await test('A3: the clerk cleans the worktrees after the commit of PROGRESS.md; its line comes back to the pilot', async () => {
  const { res, calls, q } = await scenario('A3', { 'plan-reader': [planOpened(T00)], ...s00(), 'run end · progress': [{ ...COK, worktrees: 'worktrees plans/p: 1 removed, 0 kept' }] }, AP)
  assert.equal(res.worktrees, 'worktrees plans/p: 1 removed, 0 kept')
  const g = byLabel(calls, 'run end · progress')[0]
  assert.ok(g.prompt.includes('4. `node /plug/scripts/worktrees.mjs clean plans/p`') && g.prompt.indexOf('worktrees.mjs') > g.prompt.indexOf('git commit'))
  assert.ok(g.prompt.includes('skip steps 3 and 4'))
  assert.ok('worktrees' in g.opts.schema.properties)
  drained('A3', q)
})
await test('A4: real worktrees.mjs — at the end of the run, the clean worktree of an earlier attempt is removed, its branch kept', async () => {
  const D = toyRepo()
  try {
    const W = join(D.root, '..', `wt-${process.pid}`)
    D.git('worktree', 'add', '-q', '-b', 'task/T01', W, 'plan/p')
    const r = await play('A4', D, { 'plan-reader': [plan(T0)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(r.launched.filter(l => l.code !== 0), [])
    assert.match(r.res.worktrees, /^removed task\/T01 \(.*\), branch kept\nworktrees plans\/p: 1 removed, 0 kept$/)
    assert.ok(!fs.existsSync(W))
    assert.ok(D.git('branch', '--list', 'task/T01').includes('task/T01'), 'branch kept')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('A5: fix — the setup runs again if needed; integrator — nothing changed after the setup; stop that names it', async () => {
  const TB = { ...T00, resources: ['test-db'] }
  const { res, calls, q } = await scenario('A5', { 'plan-reader': [plan(TB)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1), ok(2)], 'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'] }, { verdict: 'pass' }], 'T00 · fix 1': [report(1)], 'T00 · merge': [{ ok: false, merged: true, check_ok: false, detail: 'setup: changed files src/generated/client.ts' }], 'T00 · progress': [SOK] }, SETUP)
  const c = byLabel(calls, 'T00 · fix 1')[0].prompt
  assert.ok(c.includes('If your fix changes the dependencies or what is generated, first run again') && c.includes('`pnpm db:test:prepare`'))
  const f = byLabel(calls, 'T00 · merge')[0].prompt
  assert.ok(f.includes('`git status --porcelain` must be empty') && f.includes('"setup: changed files"'))
  assert.equal(res.status, 'awaiting-ruling'); assert.ok(res.stop_issue.context.startsWith('setup or post-merge check failed on plan/p'))
  drained('A5', q)
})
// ——— 0.11.0: the model of each task, and the choice of the model of the fixes ———
const TM = (model, extra = {}) => ({ id: 'T05', title: 'Model', file: 'plans/p/tasks/T05.md', phase: 1, ...(model ? { model } : {}), model_reason: 'routine implementation', depends_on: [], resources: [], status: 'todo', verification: ['npm test'], ...extra })
const report5 = (n, extra = {}) => withProgress(report(n, { branch: 'task/T05', ...extra }))
const ok5 = x => withProgress({ ok: true, results: [{ command: 'npm test', code: 0, excerpt: 'ok ' + x }] })
const fail5 = g => withProgress({ verdict: 'fail', gaps: [g] })
const end5 = () => ({ 'T05 · merge': [withProgress(MOK)], 'T05 · progress': [withProgress(SOK)], 'run end · progress': [COK] })
const steps = (calls, l) => byLabel(calls, l).map(c => progressCommands(c.prompt).map(parse)[0].E)
await test('M1: the worker runs on the task\'s model, as is, and passes it to progress; without a rejection, no model choice', async () => {
  for (const m of ['haiku', 'opus', 'fable']) {
    const { res, calls, q } = await scenario('M1 ' + m, { 'plan-reader': [planOpened(TM(m))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1)], 'T05 · evaluation': [withProgress({ verdict: 'pass' })], ...end5() }, AP)
    assert.equal(res.status, 'finished')
    assert.equal(byLabel(calls, 'T05 · worker')[0].opts.model, m)
    assert.deepEqual(steps(calls, 'T05 · worker'), [{ task: 'T05', step: 'worker', isolated: false, model: m }])
    assert.ok(!calls.some(c => /model choice/.test(c.opts.label)))
    drained('M1 ' + m, q)
  }
})
await test('M2: after each rejected attempt, the replanner chooses the model and the effort of the fix; change in progress; down to the floor; no choice after the last attempt', async () => {
  // A2 is [code]: a text-only rejection would skip the model choice (V23, scenario TX1)
  const A1 = '[code] module architecture to rework', A2 = '[code] typo in the message'
  const { res, calls, logs, q } = await scenario('M2', {
    'plan-reader': [planOpened(TM('sonnet'))], 'T05 · worker': [report5(0)],
    'T05 · verification': [ok5(1), ok5(2), withProgress({ ok: false, results: [{ command: 'npm test', code: 1, excerpt: '1 failed' }], failures: [{ command: 'npm test', excerpt: '1 failed' }] })],
    'T05 · evaluation': [fail5(A1), fail5(A2)],
    'T05 · model choice 1': [{ model: 'opus', effort: 'xhigh', reason: "gap in the module's architecture" }], 'T05 · model choice 2': [{ model: 'haiku', effort: 'low', reason: 'text typo' }],
    'T05 · fix 1': [report5(1)], 'T05 · fix 2': [report5(2)],
    'T05 · replanning': [NOTHING], 'T05 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  const t = res.tasks[0]
  assert.deepEqual([t.status, t.attempts], ['blocked', 3])
  const [c1, c2] = [1, 2].map(i => byLabel(calls, `T05 · model choice ${i}`)[0])
  // The options of 0.24.0, with the effort in the schema of the answer (0.25.0), never max
  assert.deepEqual([c1.opts.agentType, c1.opts.model, c1.opts.effort, c1.opts.schema.required, c1.opts.schema.properties.model.enum, c1.opts.schema.properties.effort.enum], ['orchestre:replanner', 'opus', 'low', ['model', 'effort', 'reason'], ['haiku', 'sonnet', 'opus'], ['low', 'medium', 'high', 'xhigh']])
  assert.deepEqual(Object.keys(c1.opts).sort(), ['agentType', 'effort', 'label', 'model', 'schema'])
  for (const x of ['Model planned by the plan: sonnet ("routine implementation")', 'floor', 'Effort planned by the plan: none, so high; it is a floor too', 'Attempt 1, on sonnet at effort high, was rejected by the evaluation', JSON.stringify([A1]), 'plans/p/tasks/T05.md', 'effort (low, medium, high or xhigh, never max)', 'by your rules on the model and effort of a fix.']) assert.ok(c1.prompt.includes(x), 'choice 1: ' + x)
  // The effort before the model is the replanner's rule, which the prompt cites (M10 of the prompts audit, 1.1.0)
  assert.ok(!c1.prompt.includes('the effort before the model'), 'choice 1: the rule cited, not repeated')
  assert.ok(!c1.prompt.includes('Attempts rejected before it') && !c1.prompt.includes('progress.mjs'), 'choice 1: no history, no progress command')
  assert.ok(c2.prompt.includes('Attempt 2, on opus at effort xhigh') && c2.prompt.includes(`Attempts rejected before it: ${JSON.stringify([{ attempt: 1, model: 'sonnet', effort: 'high', by: 'evaluation', gaps: [A1] }])}`), 'choice 2: earlier rejections, their models and their efforts')
  assert.ok(idx(calls, 'T05 · model choice 1') > idx(calls, 'T05 · evaluation') && idx(calls, 'T05 · model choice 1') < idx(calls, 'T05 · fix 1'))
  assert.deepEqual(['T05 · fix 1', 'T05 · fix 2'].map(l => byLabel(calls, l)[0].opts.model), ['opus', 'sonnet'], 'opus, then sonnet: the haiku choice is raised to the floor')
  // The effort chosen, xhigh; then low, raised to the task's effort: high, the task having none
  assert.deepEqual(['T05 · fix 1', 'T05 · fix 2'].map(l => byLabel(calls, l)[0].opts.effort), ['xhigh', 'high'])
  assert.deepEqual(steps(calls, 'T05 · fix 1')[0], { task: 'T05', step: 'fix', rejection: { attempt: 1, by: 'evaluation', count: 1, natures: ['code'] }, model: 'opus', change: { from: 'sonnet', to: 'opus', reason: "gap in the module's architecture" } })
  assert.deepEqual(steps(calls, 'T05 · fix 2')[0].change, { from: 'opus', to: 'sonnet', reason: "text typo; raised to the task's model (sonnet)" })
  assert.ok(logs.includes("T05: fix 1 on opus (instead of sonnet), effort xhigh: gap in the module's architecture"), logs.join('\n'))
  assert.ok(logs.includes("T05: effort low of the model choice raised to the task's effort (high)"), logs.join('\n'))
  assert.ok(logs.includes("T05: fix 2 on sonnet (instead of opus), effort high: text typo; raised to the task's model (sonnet)"), logs.join('\n'))
  drained('M2', q)
})
await test('M3: task on opus or fable (0.24.0) — no model choice: the fix runs on the task\'s model and effort (0.25.0), without a change, and the log says so', async () => {
  // On opus at xhigh, the fix keeps xhigh; on fable without an effort, high
  for (const [m, extra, e] of [['opus', { effort: 'xhigh' }, 'xhigh'], ['fable', {}, 'high']]) {
    const { res, calls, logs, q } = await scenario('M3 ' + m, { 'plan-reader': [planOpened(TM(m, extra))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [fail5('[code] M'), withProgress({ verdict: 'pass' })], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
    assert.deepEqual([res.status, res.tasks[0].attempts], ['finished', 2])
    assert.ok(!calls.some(c => /model choice/.test(c.opts.label) || c.opts.agentType === 'orchestre:replanner'), 'no call of the replanner for the choice')
    assert.deepEqual(['T05 · worker', 'T05 · fix 1'].map(l => [byLabel(calls, l)[0].opts.model, byLabel(calls, l)[0].opts.effort]), [[m, e], [m, e]])
    const E = steps(calls, 'T05 · fix 1')[0]
    assert.deepEqual([E.model, 'change' in E], [m, false], 'same model as the attempt: no change')
    assert.ok(logs.includes(`T05: fix 1 on ${m}, effort ${e}: task on ${m}: the fix keeps the task's model, without a model choice`), 'the fix, its model and its effort in the log: ' + logs.join(' | '))
    drained('M3 ' + m, q)
  }
})
await test('M7: effort of a fix (0.25.0) — the model choice\'s, raised to the task\'s effort; without a valid one (absent, unknown, max) or without a call, the task\'s; high for a task without effort; max kept for a task at max; the step keeps its keys', async () => {
  const EFFORT_LOG = /^T05: (effort \S+ of the model choice raised|model choice without an effort|invalid effort in the model choice)/
  // name, task, answer of the model choice (undefined: no call), effort of the fix, line of the log about the effort
  const cases = [
    ['higher', TM('sonnet', { effort: 'medium' }), { model: 'sonnet', effort: 'high', reason: 'r' }, 'high', null],
    ['below the floor', TM('sonnet', { effort: 'medium' }), { model: 'sonnet', effort: 'low', reason: 'r' }, 'medium', "T05: effort low of the model choice raised to the task's effort (medium)"],
    ['max', TM('sonnet', { effort: 'medium' }), { model: 'opus', effort: 'max', reason: 'r' }, 'medium', "T05: invalid effort in the model choice (max): the fix keeps the task's effort (medium)"],
    ['unknown', TM('haiku', { effort: 'low' }), { model: 'sonnet', effort: 'highest', reason: 'r' }, 'low', "T05: invalid effort in the model choice (highest): the fix keeps the task's effort (low)"],
    // An invalid model does not drop a valid effort: the model follows the ladder, the effort is kept (#38)
    ['invalid model, valid effort', TM('sonnet', { effort: 'medium' }), { model: 'gpt-5', effort: 'xhigh', reason: 'r' }, 'xhigh', null],
    ['absent', TM('sonnet', { effort: 'medium' }), { model: 'sonnet', reason: 'r' }, 'medium', "T05: model choice without an effort: the fix keeps the task's effort (medium)"],
    ['no answer', TM('sonnet', { effort: 'xhigh' }), null, 'xhigh', null],
    ['task without effort', TM('sonnet'), { model: 'sonnet', effort: 'medium', reason: 'r' }, 'high', "T05: effort medium of the model choice raised to the task's effort (high)"],
    ['task without effort, no answer', TM('sonnet'), null, 'high', null],
    ['task at max', TM('sonnet', { effort: 'max' }), { model: 'sonnet', effort: 'xhigh', reason: 'r' }, 'max', "T05: effort xhigh of the model choice raised to the task's effort (max)"],
    ['task without a model', TM(null, { effort: 'low' }), undefined, 'low', null],
    ['task without a model nor effort', TM(null), undefined, 'high', null],
  ]
  for (const [name, task, answer, e, line] of cases) {
    const { res, calls, logs, q } = await scenario('M7 ' + name, { 'plan-reader': [planOpened(task)], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [fail5('[code] M'), withProgress({ verdict: 'pass' })],
      ...(answer === undefined ? {} : { 'T05 · model choice 1': [answer] }), 'T05 · fix 1': [report5(1)], ...end5() }, AP)
    assert.deepEqual([res.status, res.tasks[0].attempts], ['finished', 2], name)
    assert.equal(byLabel(calls, 'T05 · worker')[0].opts.effort, task.effort || 'high', name + ': effort of the worker')
    assert.equal(byLabel(calls, 'T05 · fix 1')[0].opts.effort, e, name + ': effort of the fix')
    if (name === 'invalid model, valid effort') assert.equal(byLabel(calls, 'T05 · fix 1')[0].opts.model, 'sonnet', name + ': the fix follows the escalation ladder')
    assert.ok(logs.some(l => l.startsWith('T05: fix 1 on ') && l.includes(`, effort ${e}: `)), name + ': the log line of the fix: ' + logs.join(' | '))
    assert.deepEqual(logs.filter(l => EFFORT_LOG.test(l)), line ? [line] : [], name + ': ' + logs.join(' | '))
    // The effort of a fix goes neither into the JSON of its step nor into progress
    assert.ok(!('effort' in steps(calls, 'T05 · fix 1')[0]), name + ': no effort in the step')
    drained('M7 ' + name, q)
  }
})
await test('M4: choice missing or invalid — the escalation ladder applies, above the floor, and the change says so', async () => {
  const { res, calls, logs, q } = await scenario('M4', {
    'plan-reader': [planOpened(TM('haiku'))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2), ok5(3)],
    'T05 · evaluation': [fail5('M1'), fail5('M2'), withProgress({ verdict: 'pass' })],
    'T05 · model choice 1': [null], 'T05 · model choice 2': [{ model: 'gpt-5', reason: 'x' }],
    'T05 · fix 1': [report5(1)], 'T05 · fix 2': [report5(2)], ...end5() }, AP)
  assert.deepEqual([res.status, res.tasks[0].attempts], ['finished', 3])
  assert.equal(byLabel(calls, 'T05 · worker')[0].opts.model, 'haiku')
  assert.deepEqual(['T05 · fix 1', 'T05 · fix 2'].map(l => byLabel(calls, l)[0].opts.model), ['sonnet', 'opus'])
  assert.deepEqual(steps(calls, 'T05 · fix 1')[0].change, { from: 'haiku', to: 'sonnet', reason: 'model choice without an answer: escalation ladder, fix 1' })
  assert.deepEqual(steps(calls, 'T05 · fix 2')[0].change, { from: 'sonnet', to: 'opus', reason: 'invalid choice (gpt-5): escalation ladder, fix 2' })
  assert.ok(logs.includes('T05: model choice without an answer: escalation ladder, fix 1'))
  drained('M4', q)
  // Ladder of the project: that of args.escalation
  const r2 = await scenario('M4b', { 'plan-reader': [planOpened(TM('sonnet'))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [fail5('M1'), withProgress({ verdict: 'pass' })], 'T05 · model choice 1': [null], 'T05 · fix 1': [report5(1)], ...end5() }, { ...AP, escalation: ['opus'] })
  assert.equal(byLabel(r2.calls, 'T05 · fix 1')[0].opts.model, 'opus')
  drained('M4b', r2.q)
})
await test('M5: task without a model — behavior of 0.10: sonnet, then the ladder, without a call to the replanner; the ladder change goes to progress', async () => {
  const { res, calls, q } = await scenario('M5', {
    'plan-reader': [planOpened(TM(null))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2), ok5(3)],
    'T05 · evaluation': [fail5('M1'), fail5('M2'), withProgress({ verdict: 'pass' })], 'T05 · fix 1': [report5(1)], 'T05 · fix 2': [report5(2)], ...end5() }, AP)
  assert.equal(res.status, 'finished')
  assert.ok(!calls.some(c => /model choice/.test(c.opts.label) || c.opts.agentType === 'orchestre:replanner'))
  assert.deepEqual(['T05 · worker', 'T05 · fix 1', 'T05 · fix 2'].map(l => byLabel(calls, l)[0].opts.model), ['sonnet', 'sonnet', 'opus'])
  assert.deepEqual(steps(calls, 'T05 · worker')[0].model, 'sonnet')
  const [e1, e2] = [steps(calls, 'T05 · fix 1')[0], steps(calls, 'T05 · fix 2')[0]]
  assert.deepEqual([e1.model, 'change' in e1], ['sonnet', false])
  assert.deepEqual([e2.model, e2.change], ['opus', { from: 'sonnet', to: 'opus', reason: 'no model in the plan: escalation ladder, fix 2' }])
  drained('M5', q)
  // Without progress: no command, same models
  const r2 = await scenario('M5b', { 'plan-reader': [plan(TM(null))], 'T05 · worker': [report(0, { branch: 'task/T05' })], 'T05 · verification': [ok(1), ok(2)], 'T05 · evaluation': [{ verdict: 'fail', gaps: ['M'] }, { verdict: 'pass' }], 'T05 · fix 1': [report(1, { branch: 'task/T05' })], 'T05 · merge': [MOK], 'T05 · progress': [SOK] })
  assert.ok(r2.calls.every(c => !c.prompt.includes('progress.mjs')))
  assert.equal(byLabel(r2.calls, 'T05 · fix 1')[0].opts.model, 'sonnet')
  drained('M5b', r2.q)
})
await test('M6: real progress.mjs — model used and change noted in progress.json, in the log between the rejection and the fix; PROGRESS.md keeps the model of the plan', async () => {
  const D = toyRepo()
  try {
    const { res, launched } = await play('M6', D, {
      'plan-reader': [plan({ ...T1, depends_on: [], model_reason: 'routine implementation' })], 'T01 · worker': [report(1, { branch: 'task/T01' })], 'T01 · verification': [ok(1), ok(2)],
      'T01 · evaluation': [{ verdict: 'fail', gaps: ['architecture'] }, { verdict: 'pass' }], 'T01 · model choice 1': [{ model: 'opus', reason: "gap in the module's architecture" }],
      'T01 · fix 1': [report(2, { branch: 'task/T01' })], 'T01 · merge': [MOK], 'T01 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [], 'all the progress commands pass')
    assert.equal(res.status, 'finished'); assert.deepEqual(res.progress_failures, [])
    const doc = D.doc(), t = doc.tasks.find(x => x.id === 'T01')
    assert.deepEqual([doc.format, t.model, t.model_used, t.status], ['orchestre-progress/4', 'sonnet', 'opus', 'merged'])
    assert.deepEqual(doc.log.filter(e => e.task === 'T01').map(e => e.text).slice(3, 6), ['T01: attempt 1 rejected (evaluation): 1 gap(s)', "T01: sonnet → opus (gap in the module's architecture)", 'T01: fix (attempt 2)'])
    assert.equal(doc.log.filter(e => e.kind === 'model').length, 1)
    assert.match(D.row('T01'), /\| sonnet +\| merged \|/)
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— 0.12.0: required lint, mode "deviation", language of the free text, English branches and commits ———
await test('W1: without lint (required since 0.12.0) → error, no agent launched', async () => {
  for (const lint of [undefined, '']) {
    const { res, calls } = await scenario('W1 ' + JSON.stringify(lint), {}, { lint })
    assert.deepEqual(res, { status: 'error', detail: 'args required: plan, phase, integration, lint' }); assert.equal(calls.length, 0)
  }
})
await test('W2: mode "devia" of 0.11 → error, no agent launched; mode "deviation" stops on the first issue', async () => {
  const { res, calls } = await scenario('W2', {}, { mode: 'devia' })
  assert.deepEqual(res, { status: 'error', detail: 'unknown mode: devia (auto, deviation or phase)' }); assert.equal(calls.length, 0)
  const b = await scenario('W2b', { 'plan-reader': [plan(T00, T01)], ...t00(DEVIATION), 'T00 · replanning': [{ major: true, entries: [], issues: [issueN(1), issueN(2)] }], 'T00 · progress': [SOK] }, { mode: 'deviation' })
  assert.equal(b.res.status, 'awaiting-ruling'); assert.equal(b.res.mode, 'deviation'); assert.equal(b.res.stop_issue.title, 'P1')
  assert.deepEqual(b.res.open_issues.map(p => p.title), ['P2']); assert.equal(b.res.auto_decisions.length, 0)
  assert.deepEqual(b.res.not_started, ['T01']); assert.equal(idx(b.calls, 'T01 · worker'), -1)
  assert.ok(byLabel(b.calls, 'T00 · replanning')[0].prompt.includes('mode deviation'))
  drained('W2b', b.q)
})
await test('W3: language of the free text — "en" by default, given by args, in the prompts of the agents that write it, never in the others', async () => {
  // The verifier and the integrator write harness notes in the language of their instructions (V30): their prompts carry it
  const WRITERS = ['T05 · worker', 'T05 · fix 1', 'T05 · verification', 'T05 · evaluation', 'T05 · replanning', 'T05 · model choice 1', 'T05 · merge', 'T05 · progress']
  const OTHERS = ['plan-reader', 'run end · progress']
  const queue = () => ({ 'plan-reader': [planOpened(TM('sonnet'))], 'T05 · worker': [report5(0, { deviations: DEVIATION })], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [fail5('M1'), withProgress({ verdict: 'pass' })], 'T05 · model choice 1': [{ model: 'sonnet', reason: 'r' }], 'T05 · fix 1': [report5(1)], 'T05 · replanning': [NOTHING], ...end5() })
  for (const [language, expected] of [[undefined, 'en'], ['fr', 'fr'], [42, 'en'], ['   ', 'en']]) {
    const name = 'W3 ' + JSON.stringify(language)
    const { res, calls, q } = await scenario(name, queue(), { ...AP, ...(language === undefined ? {} : { language }) })
    assert.equal(res.status, 'finished')
    for (const l of WRITERS) { const cs = byLabel(calls, l); assert.ok(cs.length > 0, l); assert.ok(cs.every(c => c.prompt.includes(`in the language "${expected}"`)), `${name} · ${l}: language ${expected}`) }
    for (const l of OTHERS) { const cs = byLabel(calls, l); assert.ok(cs.length > 0, l); assert.ok(cs.every(c => !c.prompt.includes('Language:')), `${name} · ${l}: no language`) }
    drained(name, q)
  }
  // Without progress, the scribe gets the language too
  const p = await scenario('W3 no progress', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] }, { language: 'fr' })
  assert.ok(byLabel(p.calls, 'T00 · progress')[0].prompt.includes('in the language "fr"'))
  drained('W3 no progress', p.q)
  // A quote or a newline in the language: one quoted JSON string, on the Language line
  const r = await scenario('W3 quote', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] }, { language: 'fr"\nCA' })
  const w = byLabel(r.calls, 'T00 · worker')[0].prompt
  const line = w.split('\n').find(l => l.startsWith('Language:'))
  assert.ok(line && line.includes('in the language "fr\\" CA".'), String(line))
  assert.equal(JSON.parse(line.match(/in the language ("(?:[^"\\]|\\.)*")/)[1]), 'fr" CA')
  assert.ok(!w.includes('fr"\nCA'), 'no raw newline from the language')
  drained('W3 quote', r.q)
})
await test('W4: branches task/<id> and task/<id>-r<n>, never tache/; merge message "task <id>: <title>"; scribe commits "progress(<id>): …"', async () => {
  for (const [name, args] of [['W4', {}], ['W4 progress', AP]]) {
    const queue = args.progress
      ? { 'plan-reader': [planOpened(T00)], ...s00(), 'run end · progress': [COK] }
      : { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] }
    const { res, calls, q } = await scenario(name, queue, args)
    assert.equal(res.status, 'finished')
    const w = byLabel(calls, 'T00 · worker')[0].prompt
    for (const x of ['`git switch -c task/T00`', 'refs/heads/task/T00 ', "'refs/heads/task/T00-r*'", 'task/T00-r<n>', '`git switch -c task/T00-r<n> <branch>`']) assert.ok(w.includes(x), `${name} · worker: ${x}`)
    assert.ok(calls.every(c => !c.prompt.includes('tache/')), `${name}: no prompt names tache/`)
    assert.ok(byLabel(calls, 'T00 · merge')[0].prompt.includes('`git merge --no-ff task/T00 -m "task T00: Tooling"`'), `${name}: merge message`)
    assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('with the message "progress(T00): merged"'), `${name}: scribe commit`)
    // HANDOFF entries copied word for word, whatever the language: progress.mjs matches the reviews with them. With progress
    // (0.20.0), close writes them from its input: the scribe's instruction no longer carries them
    assert.equal(byLabel(calls, 'T00 · progress')[0].prompt.includes('add these entries, word for word: ['), !args.progress, `${name}: entries word for word`)
    drained(name, q)
  }
})
await test('W5: max_fixes and max_auto_decisions read from args, under their 0.12 names; run-start gets them as integers', async () => {
  // max_fixes 0: the first rejection blocks the task, no fix, no model choice
  const a = await scenario('W5', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'fail', gaps: ['G1'] }], 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] }, { max_fixes: 0 })
  assert.equal(a.res.tasks[0].status, 'blocked'); assert.equal(a.res.tasks[0].attempts, 1); assert.deepEqual(a.res.tasks[0].blocker, ['[other] G1'])
  assert.equal(idx(a.calls, 'T00 · fix 1'), -1)
  assert.ok(a.logs.includes('T00: attempt 1 rejected by the evaluation, gaps per nature: code 0, test 0, text 0, report 0, other 1'), 'the rejection that blocks the task is counted too (0.24.0)')
  drained('W5', a.q)
  // With progress: run-start carries the values of args, strings made integers
  const b = await scenario('W5 progress', { 'plan-reader': [planOpened(T00)], ...s00(), 'run end · progress': [COK] }, { ...AP, max_fixes: '1', max_auto_decisions: 5, parallelism: 2 })
  const start = progressOf(b.calls, 'plan-reader')[0]
  assert.equal(start.cmd, 'run-start'); assert.deepEqual(start.E, { phase: 1, mode: 'phase', parallelism: 2, max_fixes: 1, max_auto_decisions: 5 })
  drained('W5 progress', b.q)
})
await test('W5R: the prompt of each fix says which fix it is out of max_fixes, and what follows the last one; another max_fixes changes the numbers', async () => {
  const run = async (max, name) => {
    const gaps = ['[code] G1']
    const q = { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [], 'T00 · evaluation': [], 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] }
    for (let i = 0; i <= max; i++) { q['T00 · verification'].push(ok(i + 1)); q['T00 · evaluation'].push({ verdict: 'fail', gaps }) }
    for (let i = 1; i <= max; i++) q[`T00 · fix ${i}`] = [report(i)]
    return await scenario(name, q, { max_fixes: max })
  }
  const a = await run(2, 'W5R 2')
  assert.equal(a.res.tasks[0].status, 'blocked')
  const f1 = byLabel(a.calls, 'T00 · fix 1')[0].prompt, f2 = byLabel(a.calls, 'T00 · fix 2')[0].prompt
  assert.ok(f1.includes('This is fix 1 out of 2 allowed. If this one is rejected too, 1 more fix remains; after the last one, a task still rejected is blocked and waits for a human.'), f1)
  assert.ok(f2.includes('This is fix 2 out of 2 allowed. It is the last one: if it is rejected too, the task is blocked and waits for a human.'), f2)
  // The task file again, and the targeted search of the worker's rules in DISCOVERY.md and HANDOFF.md (V30, F3 of V29R)
  for (const p of [f1, f2]) assert.ok(p.includes('Read plans/p/tasks/T00.md again. In plans/p/DISCOVERY.md and plans/p/HANDOFF.md, search as your rules say (the task id, the paths of its owned_files, what the gaps name) rather than reading them whole.'), p)
  drained('W5R 2', a.q)
  const b = await run(3, 'W5R 3')
  const g = i => byLabel(b.calls, `T00 · fix ${i}`)[0].prompt
  assert.ok(g(1).includes('This is fix 1 out of 3 allowed. If this one is rejected too, 2 more fixes remain; after the last one, a task still rejected is blocked and waits for a human.'), g(1))
  assert.ok(g(2).includes('This is fix 2 out of 3 allowed. If this one is rejected too, 1 more fix remains; after the last one, a task still rejected is blocked and waits for a human.'), g(2))
  assert.ok(g(3).includes('This is fix 3 out of 3 allowed. It is the last one: if it is rejected too, the task is blocked and waits for a human.'), g(3))
  drained('W5R 3', b.q)
})
await test('W6: run end — the tasks waiting on a prerequisite and the needs-human tasks waiting for a rerun reach run-end', async () => {
  const T02 = { ...T00, id: 'T02', file: 'plans/p/tasks/T02.md', resources: [], status: 'needs-human' }
  const { res, calls, q } = await scenario('W6', { 'plan-reader': [planOpened({ ...T00, open_prerequisites: ['D5'] }, T02)], 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'partial')
  assert.deepEqual(res.waiting_on_prerequisites, [{ id: 'T00', prerequisites: ['D5'] }]); assert.deepEqual(res.waiting, ['T02'])
  const end = progressOf(calls, 'run end · progress')[0]
  assert.equal(end.cmd, 'run-end'); assert.equal(end.E.status, 'partial')
  assert.deepEqual(end.E.waiting_on_prerequisites, [{ id: 'T00', prerequisites: ['D5'] }]); assert.deepEqual(end.E.waiting, ['T02']); assert.deepEqual(end.E.not_started, [])
  drained('W6', q)
})
await test('W7: integrator — check_ok decides over ok (0.12 name of controle_ok): a failed check stops the run, the task stays merged', async () => {
  const { res, calls, q } = await scenario('W7', { 'plan-reader': [plan(T00)], ...t00([], { ok: true, merged: true, check_ok: false, detail: 'tsc: 2 errors' }), 'T00 · progress': [SOK] })
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.tasks[0].status, 'merged')
  assert.equal(res.stop_issue.title, 'Post-merge check failed after T00'); assert.match(res.stop_issue.context, /tsc: 2 errors$/)
  const schema = byLabel(calls, 'T00 · merge')[0].opts.schema
  assert.ok(schema.properties.check_ok && schema.properties.merged && !schema.properties.controle_ok, 'integrator: schema in English')
  drained('W7', q)
})
await test('W8: sensitive deviations spotted in English and in French (free text of a plan in "fr"); a db: script name is not one', async () => {
  const sensitive = ['le test tourne sur la base de dev', 'copie des données réelles pour la recette', 'the test writes to the dev db', 'seeded with real user data', 'copied live customer data into fixtures', 'uses the staging DBs']
  for (const [i, d] of sensitive.entries()) {
    const name = `W8 ${i}`
    const { res, calls, q } = await scenario(name, { 'plan-reader': [plan(T00, T01)], ...t00([{ type: 'decision', description: d }]), 'T00 · replanning': [{ major: false, entries: [{ type: 'decision', severity: 'minor', description: d }], issues: [] }], 'T00 · progress': [SOK] }, { mode: 'auto' })
    assert.equal(res.status, 'awaiting-ruling', `${name}: ${d}`); assert.equal(res.stop_issue.title, 'Sensitive deviation of T00 without a decision issue'); assert.equal(res.stop_issue.context, d)
    assert.ok(byLabel(calls, 'T00 · replanning')[0].prompt.includes('major automatically'), `${name}: listed as sensitive`)
    assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes(`"severity":"major","description":${JSON.stringify(d)}`), `${name}: entry forced to major`)
    drained(name, q)
  }
  const plain = 'pnpm db:test:prepare added to the verification of T01'
  const { res, calls, q } = await scenario('W8 plain', { 'plan-reader': [plan(T00, T01)], ...t00([{ type: 'decision', description: plain }]), 'T00 · replanning': [{ major: false, entries: [{ type: 'decision', severity: 'minor', description: plain }], issues: [] }], 'T00 · progress': [SOK], ...t01() }, { mode: 'auto' })
  assert.equal(res.status, 'finished'); assert.ok(!byLabel(calls, 'T00 · replanning')[0].prompt.includes('major automatically'))
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes(`"severity":"minor","description":${JSON.stringify(plain)}`))
  drained('W8 plain', q)
})
await test('W9: shell — plan path with a space quoted in the plan-lint and clerk commands; task title made safe in the merge message', async () => {
  const P = 'plans/my plan', T = { ...T00, title: 'Add `--json` "flag" for $HOME \\ paths', file: 'plans/my plan/tasks/T00.md' }
  const { res, calls, q } = await scenario('W9', { 'plan-reader': [planOpened(T)], ...s00(), 'run end · progress': [COK] }, { ...AP, plan: P })
  assert.equal(res.status, 'finished')
  assert.ok(byLabel(calls, 'plan-reader')[0].prompt.includes('`node /plug/scripts/plan-lint.mjs "plans/my plan" --reader --phase 1 --integration plan/p`'))
  const g = byLabel(calls, 'run end · progress')[0].prompt
  assert.ok(g.includes('`git diff --name-only HEAD -- "plans/my plan/PROGRESS.md"`') && g.includes('-- "plans/my plan/PROGRESS.md"`, which only commits'))
  assert.ok(g.includes('worktrees.mjs clean "plans/my plan"`'))
  const m = byLabel(calls, 'T00 · merge')[0].prompt
  assert.ok(m.includes(`-m "task T00: Add '--json' 'flag' for HOME  paths"\``), m.split('\n')[0])
  drained('W9', q)
})
await test('W10: blank lint → error; language cut at 40 characters; a forbidden project command named progress.mjs is still forbidden', async () => {
  const blank = await scenario('W10 lint', {}, { lint: '   ' })
  assert.deepEqual(blank.res, { status: 'error', detail: 'args required: plan, phase, integration, lint' }); assert.equal(blank.calls.length, 0)
  const long = 'x'.repeat(60)
  const l = await scenario('W10 language', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] }, { language: long })
  assert.ok(byLabel(l.calls, 'T00 · worker')[0].prompt.includes(`in the language "${'x'.repeat(39)}…"`))
  drained('W10 language', l.q)
  // A verification command of the project that runs its own progress.mjs, refused by the permissions: a review for the human, not hidden
  const T = { ...T00, verification: ['node scripts/progress.mjs --check', 'sh scripts/e2e-local.sh'] }
  const f = await scenario('W10 forbidden', { 'plan-reader': [planOpened(T)], 'T00 · worker': [withProgress(report(0))],
    'T00 · verification': [withProgress({ ok: true, results: [{ command: 'sh scripts/e2e-local.sh', code: 0, excerpt: '96 passed' }], forbidden: ['node scripts/progress.mjs --check', `node ${PROG} step plans/p --json '{}'`] })],
    'T00 · evaluation': [withProgress({ verdict: 'pass' })], 'T00 · merge': [withProgress(MOK)], 'T00 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  assert.equal(f.res.status, 'finished')
  assert.deepEqual(f.res.reviews, [{ task: 'T00', review: 'command `node scripts/progress.mjs --check` refused to the agents: to run by the human before the PR' }])
  assert.ok(byLabel(f.calls, 'T00 · merge')[0].prompt.includes('this check command, without a pipe: sh scripts/e2e-local.sh.'))
  drained('W10 forbidden', f.q)
})
await test('W11: a worktree is never removed by force (0.18.0) — kept by git, a review; uncommitted work seen by the verifier', async () => {
  assert.ok(!src.includes('remove --force'), 'run-phase.js asks for a forced removal of a worktree')
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }
  const T03 = { ...T00, id: 'T03', title: 'Again', file: 'plans/p/tasks/T03.md', resources: [] }
  const KEPT = "fatal: '/wt/T02' contains modified or untracked files, use --force to delete it"
  const tt = (id, verif = ok(id), merge = MOK) => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [verif], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [merge], [`${id} · progress`]: [SOK] })
  const { res, calls, logs, q } = await scenario('W11', { 'plan-reader': [plan(T02, T03)], ...tt('T02', ok('T02'), { ...MOK, worktree_kept: KEPT }), ...tt('T03', { ...ok('T03'), uncommitted: ['dist/bundle.js'] }) })
  assert.equal(res.status, 'finished')
  const mg = byLabel(calls, 'T02 · merge')[0].prompt
  assert.ok(mg.includes('`git worktree remove "/wt/T02"`') && mg.includes('never with --force') && mg.includes('worktree_kept'), 'merge: removal without force')
  const vf = byLabel(calls, 'T02 · verification')[0].prompt
  assert.ok(vf.includes('`cd "/wt/T02" && git status --porcelain --untracked-files=all`') && vf.includes('owned_files, in plans/p/tasks/T02.md') && vf.includes('"uncommitted"'), 'verification: uncommitted work first')
  assert.deepEqual(res.reviews.map(x => x.task), ['T02'])
  assert.ok(res.reviews[0].review.startsWith(`worktree /wt/T02 kept after the merge of T02 (${KEPT})`), res.reviews[0].review)
  assert.ok(byLabel(calls, 'T02 · progress')[0].prompt.includes('worktree /wt/T02 kept after the merge'), 'scribe: the review in HANDOFF.md')
  assert.ok(logs.some(l => l === 'T02: worktree /wt/T02 kept, uncommitted work'))
  assert.ok(logs.some(l => l === "T03: uncommitted in /wt/T03, outside the task's files: dist/bundle.js"))
  assert.ok(!byLabel(calls, 'T03 · progress')[0].prompt.includes('kept after the merge'), 'T03: no review')
  drained('W11', q)
})
// ——— 0.18.1: the copy of the plan-reader checked against the digest of plan-lint --reader ———
const SECOND = 'plan-reader · second reading'
await test('R1: a copy that does not match its digest (status of T00 changed) → second reading, without run-start; the faithful copy runs', async () => {
  const wrong = { ...plan({ ...T00, status: 'merged' }), digest: planDigest(plan(T00)) }
  const { res, calls, logs, q } = await scenario('R1', { 'plan-reader': [wrong], [SECOND]: [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.deepEqual(res.tasks.map(t => [t.id, t.status]), [['T00', 'merged']], 'T00 runs: the second copy says todo')
  assert.deepEqual(calls.slice(0, 3).map(c => c.opts.label), ['plan-reader', SECOND, 'T00 · worker'])
  const p2 = byLabel(calls, SECOND)[0]
  assert.ok(p2.prompt.startsWith('Your first copy of this output did not match its digest. Run `node /plug/scripts/plan-lint.mjs plans/p --reader --phase 1 --integration plan/p`'), p2.prompt)
  assert.equal(p2.opts.agentType, 'orchestre:plan-reader'); assert.equal(p2.opts.model, 'haiku'); assert.deepEqual(p2.opts.schema.required, ['ok', 'tasks', 'all', 'max_phase', 'digest'])
  assert.ok(logs.some(l => l.startsWith(`plan-reader: copy of plan-lint that does not match its digest (${planDigest(plan(T00))}, ${planDigest(wrong)} computed); second reading`)), JSON.stringify(logs))
  drained('R1', q)
})
await test('R2: progress — two copies that do not match (a verification rephrased, then no digest) → error, no task started, a single run-start, the clerk closes the run', async () => {
  const rephrased = { ...planOpened({ ...T00, verification: ['typecheck', 'e2e'] }), digest: planDigest(plan(T00)) }
  const { res, calls, q } = await scenario('R2', { 'plan-reader': [rephrased], [SECOND]: [{ ...plan(T00), digest: undefined }], 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'error')
  assert.equal(res.detail, "plan-reader: two copies of plan-lint's output that do not match its digest; no task started. Launch a new run.")
  assert.deepEqual(calls.map(c => c.opts.label), ['plan-reader', SECOND, 'run end · progress'], 'no worker')
  assert.deepEqual(progressOf(calls, 'plan-reader').map(c => c.cmd), ['run-start'])
  assert.deepEqual(progressOf(calls, SECOND), [], 'the run is already open: no second run-start')
  assert.ok(!byLabel(calls, SECOND)[0].prompt.includes('run_start_ok'))
  assert.deepEqual(progressOf(calls, 'run end · progress').map(c => [c.cmd, c.E.status]), [['run-end', 'error']])
  drained('R2', q)
})
await test('R3: a copy that turns a plan in error into a valid plan → second reading; the errors of plan-lint stop the run, no task started', async () => {
  const truth = { ok: false, errors: ['T09: unknown dependency'], tasks: [] }
  const { res, calls, q } = await scenario('R3', { 'plan-reader': [{ ok: true, errors: [], tasks: [{ ...T00 }], digest: planDigest(truth) }], [SECOND]: [truth] })
  assert.equal(res.status, 'error'); assert.deepEqual(res.detail, ['T09: unknown dependency'])
  assert.deepEqual(calls.map(c => c.opts.label), ['plan-reader', SECOND])
  // Two copies that do not match, the second one of a plan in error: its errors, as copied, in the detail
  const r = await scenario('R3b', { 'plan-reader': [{ ...truth, digest: '00000000' }], [SECOND]: [{ ...truth, digest: '00000000' }] })
  assert.equal(r.res.detail, "plan-reader: two copies of plan-lint's output that do not match its digest; no task started. Launch a new run. plan-lint, as copied: T09: unknown dependency")
  drained('R3', q); drained('R3b', r.q)
})
await test('R4: the digest reads a field left out, empty or null alike, and changes with each field the workflow reads', () => {
  const base = { ok: true, errors: [], tasks: [{ ...T01, title: 'Foundations', model_reason: 'contract', effort: 'high', open_prerequisites: ['D1'] }], all: [{ id: 'T01', phase: 1, status: 'todo' }], max_phase: 2 }
  const d = planDigest(base)
  assert.match(d, /^[0-9a-f]{8}$/)
  assert.equal(planDigest({ ...base, errors: undefined }), d); assert.equal(planDigest({ ...base, tasks: [{ ...base.tasks[0], resources: null }] }), planDigest({ ...base, tasks: [{ ...base.tasks[0], resources: [] }] }))
  assert.equal(planDigest({ ...base, tasks: [{ ...base.tasks[0], model: undefined }] }), planDigest({ ...base, tasks: [{ ...base.tasks[0], model: '' }] }))
  assert.equal(planDigest({ ...base, digest: 'x', run_start_ok: true, progress_error: 'y', warnings: ['w'] }), d, 'only the fields the workflow reads')
  const t = base.tasks[0]
  const changes = [{ ok: false }, { errors: ['e'] }, { max_phase: 3 }, { all: [{ id: 'T01', phase: 1, status: 'merged' }] }, { all: [] },
    ...['id', 'title', 'file', 'model', 'model_reason', 'effort', 'status'].map(k => ({ tasks: [{ ...t, [k]: t[k] + 'x' }] })), { tasks: [{ ...t, phase: 2 }] },
    ...['depends_on', 'resources', 'verification', 'open_prerequisites'].map(k => ({ tasks: [{ ...t, [k]: [...t[k], 'x'] }] })), { tasks: [] }, { tasks: [t, t] }]
  for (const c of changes) assert.notEqual(planDigest({ ...base, ...c }), d, JSON.stringify(c))
  // challenge (0.22.0): only `true` counts; a plan without the key keeps the digest of 0.21
  assert.equal(d, 'f7ab775e', 'digest of 0.21 for a plan without challenge')
  assert.notEqual(planDigest({ ...base, tasks: [{ ...t, challenge: true }] }), d); assert.equal(planDigest({ ...base, tasks: [{ ...t, challenge: false }] }), d)
  assert.equal(planDigest({ ...base, tasks: [{ ...t, challenge: 'true' }] }), d, 'a string is not true')
  assert.match(src.match(/\nconst PLAN_S = .*/)[0], /open_prerequisites: strs, challenge: bool \}/, 'the schema of the plan carries challenge for the plan-reader copy')
  // Robust to a copy of any shape: never an exception
  for (const x of [{}, { tasks: [null, 3, 'T01'] }, { tasks: 'T01', all: {} }]) assert.match(planDigest(x), /^[0-9a-f]{8}$/)
})
await test('R5: real plan-lint --reader read by a plan-reader that copies its output → digest that matches, a single reading, the run goes on', async () => {
  const D = toyRepo()
  const LINT_SCRIPT = join(resolve(dirname(SRC), '..'), 'scripts', 'plan-lint.mjs')
  try {
    let printed = null
    const reader = prompt => {
      const cmd = prompt.match(/[Rr]un `([^`]*--reader[^`]*)`/)[1]
      const r = spawnSync('sh', ['-c', cmd], { cwd: D.root, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      assert.equal(r.stdout.trim().split('\n').length, 1, 'one line of JSON, no warning')
      printed = JSON.parse(r.stdout)
      return printed
    }
    const { res } = await play('R5', D, {
      'plan-reader': [reader], 'T00 · worker': [report(0, { branch: 'task/T00' })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK],
      'T01 · worker': [{ status: 'blocked', summary: 'blocked', branch: 'task/T01', path: D.root, blocker: 'ambiguous schema' }], 'T01 · replanning': [NOTHING], 'T01 · progress': [SOK],
      'run end · progress': [{ commit: '', detail: '' }] }, { lint: LINT_SCRIPT })
    assert.deepEqual(Object.keys(printed), ['ok', 'errors', 'tasks', 'all', 'max_phase', 'digest'])
    assert.deepEqual(Object.keys(printed.tasks[0]), ['id', 'title', 'file', 'phase', 'model', 'effort', 'depends_on', 'resources', 'status', 'verification', 'open_prerequisites'])
    assert.equal(printed.digest, planDigest(printed), 'plan-lint and the workflow compute the same digest')
    assert.equal(res.status, 'partial'); assert.deepEqual(res.tasks.map(t => [t.id, t.status]), [['T00', 'merged'], ['T01', 'blocked']])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// V15 of plan v1: a plan reader on haiku dropped `all`, and the digest check stopped 3 of 5 openings of a phase 2
const COPY_ALL = 'Copy `all` (every task of the plan, of every phase, with its status) and `max_phase` as printed too, even where `all` repeats the tasks.'
await test('R6: the schema of the plan reader requires all and max_phase, at the first reading, the second and the one that opens the run, and its prompt names both as fields to copy as printed', async () => {
  const wrong = { ...plan(T00), digest: planDigest(plan({ ...T00, status: 'merged' })) }
  const { calls, q } = await scenario('R6', { 'plan-reader': [wrong], [SECOND]: [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  const o = await scenario('R6 opens', { 'plan-reader': [{ ok: false, errors: ['T09: unknown dependency'], tasks: [], run_start_ok: true }], 'run end · progress': [COK] }, AP)
  for (const c of [byLabel(calls, 'plan-reader')[0], byLabel(calls, SECOND)[0], byLabel(o.calls, 'plan-reader')[0]]) {
    assert.ok(['all', 'max_phase'].every(k => c.opts.schema.required.includes(k)), `${c.opts.label}: all and max_phase required`)
    assert.deepEqual([c.opts.schema.properties.all.type, c.opts.schema.properties.max_phase.type], ['array', 'integer'])
    assert.ok(c.prompt.includes(COPY_ALL), `${c.opts.label}: the prompt names both`)
  }
  // A copy without `all` (read as empty) does not match the digest of a plan that has it: the second reading, then the stop
  const full = { ...plan(T00), all: [{ id: 'T00', phase: 1, status: 'todo' }, { id: 'T09', phase: 1, status: 'merged' }], max_phase: 2 }
  assert.notEqual(planDigest({ ...full, all: undefined }), planDigest(full))
  assert.notEqual(planDigest({ ...full, max_phase: undefined }), planDigest(full))
  drained('R6', q); drained('R6 opens', o.q)
})
// ——— 0.18.2: the start of a task that works in a worktree is noted by the clerk, from the main checkout ———
// Claude Code's isolation guard refuses a progress command to an agent isolated in a worktree: the worker step was never
// written, and the task showed as not started for the whole of its worker
const P2 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }
const P3 = { ...T00, id: 'T03', title: 'Again', file: 'plans/p/tasks/T03.md', model: 'opus', resources: [] }
const iso = (id, extra = {}) => ({ [`${id} · start`]: [COK], [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [withProgress(ok(id))], [`${id} · evaluation`]: [withProgress({ verdict: 'pass' })], [`${id} · merge`]: [withProgress(MOK)], [`${id} · progress`]: [withProgress(SOK)], ...extra })
const starts = calls => calls.filter(c => / · start$/.test(c.opts.label))
await test('X1: progress — a task in a worktree: the clerk notes its start before the worker, which carries no progress command; its fix keeps its step; nothing changes in the main checkout nor without progress', async () => {
  const { res, calls, q } = await scenario('X1', { 'plan-reader': [planOpened(P2, P3)],
    ...iso('T02', { 'T02 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T02 · evaluation': [withProgress({ verdict: 'fail', gaps: ['G1'] }), withProgress({ verdict: 'pass' })], 'T02 · fix 1': [withProgress(report('fix', { branch: 'task/T02', path: '/wt/T02' }))] }),
    ...iso('T03'), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished')
  // The isolated worker returns no progress_ok: nothing is expected from it any more
  assert.deepEqual(res.progress_failures, [])
  assert.equal(starts(calls).length, 2)
  for (const [id, model] of [['T02', 'sonnet'], ['T03', 'opus']]) {
    const st = byLabel(calls, `${id} · start`)[0], w = byLabel(calls, `${id} · worker`)[0]
    assert.ok(idx(calls, `${id} · start`) < idx(calls, `${id} · worker`), id + ': the start before the worker')
    assert.deepEqual([st.opts.agentType, st.opts.model, st.opts.isolation, st.opts.schema.required], ['orchestre:clerk', 'haiku', undefined, ['progress_ok']])
    assert.deepEqual(progressOf(calls, `${id} · start`), [{ cmd: 'step', plan: 'plans/p', E: { task: id, step: 'worker', isolated: true, model } }])
    for (const x of ['git ', 'worktrees.mjs', 'run-end']) assert.ok(!st.prompt.includes(x), `${id} · start: no "${x}"`)
    assert.ok(st.prompt.includes('Your only command is the one below') && st.prompt.includes('Run nothing else and change no file'))
    assert.deepEqual([w.opts.agentType, w.opts.isolation, w.opts.model], ['orchestre:isolated-worker', 'worktree', model])
    assert.ok(w.prompt.startsWith(`Task ${id} of the plan plans/p.`) && !w.prompt.includes('progress.mjs') && !w.prompt.includes('ORCHESTRE_DATA'), id + ': the isolated worker carries no progress command')
    assert.ok(!('progress_ok' in w.opts.schema.properties) && !('progress_error' in w.opts.schema.properties) && 'deviations' in w.opts.schema.properties, id + ': no progress result in the report of the isolated worker')
    assert.deepEqual(w.opts.schema.required, ['status', 'summary', 'branch', 'path'])
  }
  // The fix of a task in a worktree is not isolated (it works there by cd): it keeps its step, as the agents that follow
  const fx = byLabel(calls, 'T02 · fix 1')[0]
  assert.deepEqual([fx.opts.agentType, fx.opts.isolation], ['orchestre:worker', undefined])
  assert.deepEqual(progressOf(calls, 'T02 · fix 1').map(c => [c.cmd, c.E.step]), [['step', 'fix']])
  assert.ok('progress_ok' in fx.opts.schema.properties, 'the fix reports the result of its step')
  for (const l of ['T02 · fix 1', 'T02 · verification', 'T02 · evaluation', 'T02 · merge']) assert.ok(byLabel(calls, l)[0].prompt.startsWith(HEADER), l + ': step first')
  drained('X1', q)
  // Parallelism of 1: main checkout, where the guard does not apply; the worker runs its step itself, no clerk at the start
  const main = id => ({ [`${id} · worker`]: [withProgress(report(id, { branch: `task/${id}` }))], [`${id} · verification`]: [withProgress(ok(id))], [`${id} · evaluation`]: [withProgress({ verdict: 'pass' })], [`${id} · merge`]: [withProgress(MOK)], [`${id} · progress`]: [withProgress(SOK)] })
  const m = await scenario('X1 main checkout', { 'plan-reader': [planOpened(P2, P3)], ...main('T02'), ...main('T03'), 'run end · progress': [COK] }, { ...AP, parallelism: 1 })
  assert.equal(m.res.status, 'finished'); assert.deepEqual(m.res.progress_failures, []); assert.equal(starts(m.calls).length, 0)
  assert.ok(byLabel(m.calls, 'T03 · worker')[0].prompt.startsWith(HEADER) && 'progress_ok' in byLabel(m.calls, 'T03 · worker')[0].opts.schema.properties)
  assert.deepEqual(progressOf(m.calls, 'T03 · worker'), [{ cmd: 'step', plan: 'plans/p', E: { task: 'T03', step: 'worker', isolated: false, model: 'opus' } }])
  drained('X1 main checkout', m.q)
  // Without progress: no clerk at the start, in a worktree as elsewhere
  const bare = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const w = await scenario('X1 without progress', { 'plan-reader': [plan(P2, P3)], ...bare('T02'), ...bare('T03') })
  assert.equal(w.res.status, 'finished'); assert.ok(!('progress_failures' in w.res)); assert.equal(starts(w.calls).length, 0)
  assert.equal(byLabel(w.calls, 'T02 · worker')[0].opts.isolation, 'worktree')
  drained('X1 without progress', w.q)
})
await test('X2: progress — the clerk of a task start fails, does not answer or throws: only the display suffers, the worker starts and the failure goes to progress_failures', async () => {
  const cases = [
    ['X2a', { progress_ok: false, progress_error: 'progress: lock held' }, 'progress: lock held'], ['X2b', { progress_ok: false }, 'failure without a message'], ['X2c', {}, 'result not reported'],
    ['X2d', null, 'clerk without an answer'], ['X2e', () => { throw new Error('usage limit') }, 'clerk failed: Error: usage limit'],
  ]
  for (const [name, answer, error] of cases) {
    const { res, calls, q } = await scenario(name, { 'plan-reader': [planOpened(P2, P3)], ...iso('T02', { 'T02 · start': [answer] }), ...iso('T03'), 'run end · progress': [COK] }, AP)
    assert.equal(res.status, 'finished', name); assert.deepEqual(res.tasks.map(t => [t.id, t.status]), [['T02', 'merged'], ['T03', 'merged']], name)
    assert.deepEqual(res.progress_failures, [{ task: 'T02', step: 'worker', error }], name)
    assert.ok(idx(calls, 'T02 · start') < idx(calls, 'T02 · worker'), name + ': the worker starts all the same, after the clerk')
    drained(name, q)
  }
  // An isolated worker that still reports a progress result (rules of an earlier version loaded): nothing is read from it
  const { res, q } = await scenario('X2f', { 'plan-reader': [planOpened(P2, P3)], ...iso('T02', { 'T02 · worker': [{ ...report('T02', { branch: 'task/T02', path: '/wt/T02' }), progress_ok: false, progress_error: GUARD }] }), ...iso('T03'), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished'); assert.deepEqual(res.progress_failures, [])
  drained('X2f', q)
  // The start is awaited: the worker is launched once the clerk has answered, so that its step is written before the next ones
  const order = []
  const g = await scenario('X2g', { 'plan-reader': [planOpened(P2, P3)], ...iso('T02', { 'T02 · start': [async () => { await new Promise(r => setTimeout(r, 20)); order.push('T02 clerk'); return COK }], 'T02 · worker': [() => { order.push('T02 worker'); return report('T02', { branch: 'task/T02', path: '/wt/T02' }) }] }), ...iso('T03'), 'run end · progress': [COK] }, AP)
  assert.deepEqual(order, ['T02 clerk', 'T02 worker']); assert.deepEqual(g.res.progress_failures, [])
  drained('X2g', g.q)
})
await test('X3: real progress.mjs, under an isolation guard that refuses the progress commands of an isolated agent — while each worker runs in its worktree, progress.json holds its worker step', async () => {
  const D = toyRepo()
  try {
    D.writeTask('T02', []); D.writeTask('T03', [])
    const R2 = { ...T0, id: 'T02', title: 'Task T02', file: 'plans/p/tasks/T02-x.md' }, R3 = { ...T0, id: 'T03', title: 'Task T03', file: 'plans/p/tasks/T03-x.md' }
    // What progress.json holds of the task when its worker starts: the mod shows a task in progress from its step
    const during = {}
    const worker = id => () => { const t = D.doc().tasks.find(x => x.id === id); during[id] = [t.step, t.isolated, t.model_used, D.doc().runs[0].status]; return report(id, { branch: `task/${id}`, path: D.root }) }
    const real = id => ({ [`${id} · start`]: [{}], [`${id} · worker`]: [worker(id)], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
    const { res, launched } = await play('X3', D, { 'plan-reader': [plan(R2, R3)], ...real('T02'), ...real('T03'), 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [], 'nothing for the guard to refuse: no progress command goes to an isolated agent')
    assert.equal(res.status, 'finished'); assert.deepEqual(res.progress_failures, [])
    assert.deepEqual(during, { T02: ['worker', true, 'sonnet', 'in-progress'], T03: ['worker', true, 'sonnet', 'in-progress'] })
    assert.deepEqual(launched.filter(l => / · start$/.test(l.label)).map(l => [l.label, l.out]), [['T02 · start', 'progress: T02 → worker (sonnet)'], ['T03 · start', 'progress: T03 → worker (sonnet)']])
    const doc = D.doc()
    for (const id of ['T02', 'T03']) {
      assert.deepEqual(doc.log.filter(e => e.task === id && e.kind !== 'added').map(e => e.text), [`${id} starts (worktree)`, `${id}: verification`, `${id}: evaluation`, `${id}: merge`, `${id}: progress`, `${id}: merged (1 attempt)`], id)
      const t = doc.tasks.find(x => x.id === id)
      assert.deepEqual([t.status, t.step, t.isolated], ['merged', null, true], id)
    }
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— 0.19.0: circuit breaker, agents not answering ———
// On a real run (0.18.1) the login expired: every agent came back without an answer, and each close turned that into issues
// ("Replanning without an answer", "Progress not committed"); the run stayed in progress for hours
const SILENT = 'agents not answering: 2 calls in a row without an answer'
const silentDetail = (labels, ids) => `${SILENT} (${labels}). Login expired, usage limit or network. ${ids} interrupted, their branches kept. Launch a new run once claude answers again.`
// T02 in the main checkout (parallelism 1), T03 independent and ready: the verifier then the fix do not answer
const y1 = (extra = {}) => ({ 'plan-reader': [planOpened(P2, P3)], 'T02 · worker': [withProgress(report('T02', { branch: 'task/T02' }))], 'T02 · verification': [null], 'T02 · fix 1': [null], 'run end · progress': [COK], ...extra })
await test('Y1: circuit breaker — two calls in a row without an answer → error, the task interrupted without a close (neither replanner, nor scribe, nor issue), no task starts any more', async () => {
  const { res, calls, q } = await scenario('Y1', y1(), { ...AP, parallelism: 1 })
  assert.equal(res.status, 'error')
  assert.equal(res.detail, silentDetail('T02 · verification, T02 · fix 1', 'T02'))
  assert.deepEqual(res.interrupted, ['T02']); assert.deepEqual(res.tasks, []); assert.deepEqual(res.not_started, ['T03'])
  assert.ok(!('stop_issue' in res)); assert.deepEqual(res.open_issues, []); assert.deepEqual(res.progress_failures, [])
  for (const l of ['T02 · replanning', 'T02 · progress', 'T03 · worker']) assert.equal(idx(calls, l), -1, l)
  // run-end: the run in error, no task closed (run-end clears the step of T02), no issue; "interrupted" is not for it
  const [end] = progressOf(calls, 'run end · progress')
  assert.deepEqual([end.cmd, end.E.status, end.E.detail, end.E.tasks, end.E.open_issues, end.E.not_started], ['run-end', 'error', res.detail, [], [], ['T03']])
  assert.ok(!('interrupted' in end.E) && !('stop_issue' in end.E))
  drained('Y1', q)
  // The second call without an answer throws (API error): the same
  const t = await scenario('Y1 throws', y1({ 'T02 · fix 1': [() => { throw new Error('401 authentication_error') }] }), { ...AP, parallelism: 1 })
  assert.deepEqual([t.res.status, t.res.detail, t.res.interrupted, t.res.tasks], ['error', res.detail, ['T02'], []])
  drained('Y1 throws', t.q)
})
await test('Y2: circuit breaker — the run end clerk does not answer either, or throws: the return stays error with the same detail', async () => {
  for (const [name, answer, error] of [['Y2 null', null, 'clerk without an answer'], ['Y2 throws', () => { throw new Error('401') }, 'clerk failed: Error: 401']]) {
    const { res, calls, q } = await scenario(name, y1({ 'run end · progress': [answer] }), { ...AP, parallelism: 1 })
    assert.deepEqual([res.status, res.detail, res.interrupted, res.tasks], ['error', silentDetail('T02 · verification, T02 · fix 1', 'T02'), ['T02'], []], name)
    assert.deepEqual(res.progress_failures, [{ task: null, step: 'run-end', error }], name)
    assert.equal(byLabel(calls, 'run end · progress').length, 1, name + ': the clerk is called after the breaker')
    drained(name, q)
  }
})
await test('Y3: circuit breaker — a task in flight at the threshold is not closed: it stops at its next call and comes out in "interrupted"', async () => {
  const e = deferred()
  const { res, calls, q } = await scenario('Y3', { 'plan-reader': [plan(P2, P3)],
    'T02 · worker': [null],
    // Second call in a row without an answer: the threshold; the worker of T03 answers afterwards
    'T02 · progress': [() => { setTimeout(() => e.resolve(), 0); return null }],
    'T03 · worker': [async () => { await e.promise; return report('T03', { branch: 'task/T03', path: '/wt/T03' }) }] })
  assert.equal(res.status, 'error'); assert.equal(res.detail, silentDetail('T02 · worker, T02 · progress', 'T02, T03'))
  assert.deepEqual(res.interrupted, ['T02', 'T03']); assert.deepEqual(res.tasks, [])
  assert.equal(byLabel(calls, 'T03 · worker')[0].opts.isolation, 'worktree', 'T03 runs in parallel')
  for (const l of ['T03 · verification', 'T03 · replanning', 'T03 · progress', 'T02 · replanning']) assert.equal(idx(calls, l), -1, l)
  drained('Y3', q)
  // The clerks of both task starts do not answer: the start that trips the breaker is not a failure of the clerk, and no worker starts
  const s = await scenario('Y3 starts', { 'plan-reader': [planOpened(P2, P3)], 'T02 · start': [null], 'T03 · start': [null], 'run end · progress': [COK] }, AP)
  assert.equal(s.res.status, 'error'); assert.equal(s.res.detail.split(' (')[1].split(')')[0], 'T02 · start, T03 · start')
  assert.deepEqual([...s.res.interrupted].sort(), ['T02', 'T03']); assert.deepEqual(s.res.tasks, [])
  assert.deepEqual(s.res.progress_failures, [{ task: 'T02', step: 'worker', error: 'clerk without an answer' }])
  drained('Y3 starts', s.q)
})
await test('Y3r: real progress.mjs — circuit breaker: the interrupted tasks keep their status and branch, their step is cleared, the run is in error', async () => {
  const D = toyRepo()
  try {
    D.writeTask('T02', []); D.writeTask('T03', [])
    const R2 = { ...T0, id: 'T02', title: 'Task T02', file: 'plans/p/tasks/T02-x.md' }, R3 = { ...T0, id: 'T03', title: 'Task T03', file: 'plans/p/tasks/T03-x.md' }
    const e = deferred()
    const { res, launched } = await play('Y3r', D, { 'plan-reader': [plan(R2, R3)], 'T02 · start': [{}], 'T03 · start': [{}],
      'T02 · worker': [() => { setTimeout(() => e.resolve(), 0); return null }], 'T02 · progress': [null],
      'T03 · worker': [async () => { await e.promise; return report('T03', { branch: 'task/T03', path: D.root }) }],
      'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.equal(res.status, 'error'); assert.deepEqual(res.interrupted, ['T02', 'T03']); assert.deepEqual(res.progress_failures, [])
    const doc = D.doc(), t = id => doc.tasks.find(x => x.id === id)
    for (const id of ['T02', 'T03']) assert.deepEqual([t(id).status, t(id).branch, t(id).step, t(id).blocker], ['todo', null, null, []], id)
    assert.deepEqual(launched.filter(l => l.label === 'T02 · progress'), [], 'T02: no close command')
    assert.deepEqual(doc.issues, [])
    assert.deepEqual(doc.runs.map(r => [r.status, r.detail]), [['error', res.detail]])
    assert.ok(doc.log.some(x => x.task === 'T03' && x.text === 'T03: step "worker" without a close at the end of the run'))
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('Y4: circuit breaker — an answer resets the count: without an answer, an answer, without an answer again → the task goes on as in 0.18.2', async () => {
  const { res, q } = await scenario('Y4', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)],
    'T00 · verification': [null, null, ok(3)], 'T00 · fix 1': [report(1)], 'T00 · fix 2': [report(2)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.ok(!('interrupted' in res)); assert.equal(res.tasks[0].status, 'merged')
  assert.deepEqual(res.tasks[0].rejections.map(x => x.gaps), [['verifier without an answer'], ['verifier without an answer']])
  drained('Y4', q)
})
await test('Y5: circuit breaker — a single call without an answer keeps the behavior of 0.18.2: failed, replanning, scribe', async () => {
  const { res, calls, q } = await scenario('Y5', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'] }], 'T00 · fix 1': [null], 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'partial'); assert.ok(!('interrupted' in res))
  assert.deepEqual([res.tasks[0].status, res.tasks[0].blocker], ['failed', ['fix without an answer (usage limit or API error)']])
  assert.ok(idx(calls, 'T00 · replanning') < idx(calls, 'T00 · progress'))
  drained('Y5', q)
})
await test('Y6: circuit breaker — a close interrupted at its scribe leaves nothing in the summary (issues, auto-decision, discarded amendment, added task); a failed post-merge check stays', async () => {
  const RP = { major: true, entries: [], issues: [
    { title: 'Contract', options: [{ id: 'A', description: 'add T02B', recommended: true, added_tasks: [{ id: 'T02B', title: 'Contract test', phase: 1, content: '---\nid: T02B\nphase: 1\n---' }], amendments: [{ id: 'T03', verification: ['pnpm test:x'], reason: 'r' }] }, { id: 'B', description: 'b' }] },
    { title: 'Prod access', human: true, options: [] }] }
  // T02 reaches its scribe, which does not answer; just before, the worker of T03 did not answer either
  const play2 = (name, extra) => {
    const e = deferred()
    return scenario(name, { 'plan-reader': [planOpened(P2, P3)], ...iso('T02', { 'T02 · worker': [report('T02', { branch: 'task/T02', path: '/wt/T02', deviations: DEVIATION })],
      'T02 · progress': [async () => { e.resolve(); await new Promise(r => setTimeout(r, 10)); return null }], ...extra }),
    'T03 · start': [COK], 'T03 · worker': [async () => { await e.promise; return null }], 'run end · progress': [COK] }, { ...AP, mode: 'auto' })
  }
  const { res, calls, q } = await play2('Y6', { 'T02 · replanning': [RP] })
  assert.equal(res.status, 'error'); assert.equal(res.detail.split(' (')[1].split(')')[0], 'T03 · worker, T02 · progress')
  assert.deepEqual([...res.interrupted].sort(), ['T02', 'T03']); assert.deepEqual(res.tasks, [])
  assert.deepEqual([res.stop_issue, res.open_issues, res.auto_decisions, res.discarded_amendments, res.added_tasks], [undefined, [], [], [], []])
  assert.equal(idx(calls, 'T03 · progress'), -1, 'T03: no close either')
  const [end] = progressOf(calls, 'run end · progress')
  assert.deepEqual([end.E.status, end.E.open_issues, end.E.auto_decisions, end.E.discarded_amendments, end.E.added_tasks, 'stop_issue' in end.E], ['error', [], [], [], [], false])
  drained('Y6', q)
  // Merge done, post-merge check failed: that issue belongs to the merge, not to the close, and stays
  const k = await play2('Y6 check', { 'T02 · worker': [report('T02', { branch: 'task/T02', path: '/wt/T02' })], 'T02 · merge': [withProgress({ ok: false, merged: true, check_ok: false, detail: 'tsc: 2 errors' })] })
  assert.equal(k.res.status, 'error'); assert.deepEqual([...k.res.interrupted].sort(), ['T02', 'T03'])
  assert.equal(k.res.stop_issue.title, 'Post-merge check failed after T02'); assert.deepEqual(k.res.open_issues, [])
  drained('Y6 check', k.q)
})
await test('Z1: post-merge check skipped (0.19.0) — a task of the main checkout whose merged tree is the verified branch\'s closes as merged without an issue', async () => {
  const SKIP = 'post-merge check skipped, same tree as the verified branch'
  const { res, calls, logs, q } = await scenario('Z1', { 'plan-reader': [plan(T00)], ...t00([], { ...MOK, check_skipped: true }), 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(res.tasks[0].status, 'merged')
  assert.equal(res.stop_issue, undefined); assert.deepEqual(res.open_issues, [])
  const m = byLabel(calls, 'T00 · merge')[0]
  assert.ok(m.opts.schema.properties.check_skipped, 'integrator: check_skipped in the schema')
  const at = m.prompt.indexOf('`git diff --name-only task/T00 HEAD`')
  assert.ok(at > m.prompt.indexOf('return merged=true') && at < m.prompt.indexOf('this check command'), 'comparison after the merge, before the check')
  assert.ok(m.prompt.includes('run neither the setup nor the check below, and return check_skipped=true, check_ok=true and ok=true'))
  assert.ok(logs.includes(`T00: ${SKIP}`), logs.join('\n'))
  assert.ok(!byLabel(calls, 'T00 · progress')[0].prompt.includes('needs-human'), 'scribe: no needs-human entry')
  drained('Z1', q)
  // Tree differs: the check runs and is reported as before, without the log line
  const d = await scenario('Z1 checked', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  assert.equal(d.res.status, 'finished'); assert.ok(!d.logs.some(l => l.includes(SKIP)))
  drained('Z1 checked', d.q)
  // Skipped, but the check reported failed: a failure, as before
  const f = await scenario('Z1 failed', { 'plan-reader': [plan(T00)], ...t00([], { ok: false, merged: true, check_ok: false, check_skipped: true, detail: 'x' }), 'T00 · progress': [SOK] })
  assert.equal(f.res.stop_issue.title, 'Post-merge check failed after T00'); assert.ok(!f.logs.some(l => l.includes(SKIP)))
  drained('Z1 failed', f.q)
})
await test('Z2: post-merge check of a task in a worktree — never offered to skip; skipped all the same, it is a check not done: stop, human issue', async () => {
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }
  const T03 = { ...T00, id: 'T03', title: 'Again', file: 'plans/p/tasks/T03.md', resources: [] }
  const tt = (id, merge = MOK) => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [merge], [`${id} · progress`]: [SOK] })
  const { res, calls, logs, q } = await scenario('Z2', { 'plan-reader': [plan(T02, T03)], ...tt('T02', { ...MOK, check_skipped: true }), ...tt('T03') })
  for (const id of ['T02', 'T03']) {
    const mg = byLabel(calls, `${id} · merge`)[0].prompt
    assert.ok(mg.includes(`git worktree remove "/wt/${id}"`), `${id}: in a worktree`)
    assert.ok(!mg.includes('git diff --name-only') && !mg.includes('check_skipped'), `${id}: no offer to skip the check`)
  }
  assert.equal(res.status, 'awaiting-ruling'); assert.equal(res.tasks.find(t => t.id === 'T02').status, 'merged')
  assert.equal(res.stop_issue.title, 'Post-merge check failed after T02'); assert.equal(res.stop_issue.human, true)
  assert.match(res.stop_issue.context, /^post-merge check not run on plan\/p \(sh scripts\/typecheck\.sh\): skipped by the integrator for a task in a worktree/)
  assert.ok(byLabel(calls, 'T02 · progress')[0].prompt.includes('"type":"needs-human","severity":"major","description":"post-merge check not run'), 'scribe: needs-human entry')
  assert.ok(!logs.some(l => l.includes('post-merge check skipped')), logs.join('\n'))
  drained('Z2', q)
})
// ——— 0.19.0: scope of the branch (plan-lint --scope) and proofs of the evaluator ———
const scopeFor = (task, branch, extra = {}) => sealScope({ task, branch, files: [], outside: [], tests_removed: [], skips_added: [], ...extra })
const SCOPE_CMD = 'node /plug/scripts/plan-lint.mjs plans/p --scope T00 --branch task/T00 --integration plan/p'
const OUT = scopeFor('T00', 'task/T00', { files: ['docs/x.md', 'src/a.ts', 'src/b.ts'], outside: ['docs/x.md', 'src/b.ts'] })
const OUT_GAP = 'files changed outside owned_files: docs/x.md, src/b.ts'
const UNREAD = 'could not be read: check yourself, in the diff, that it touches no file outside owned_files'
await test('SC1: scope — a file changed outside owned_files is rejected by the verification, without an evaluation of that attempt; the fix gets the gap', async () => {
  const { res, calls, logs, q } = await scenario('SC1', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [{ ...ok(1), scope: OUT }, ok(2)],
    'T00 · fix 1': [report(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  assert.equal(res.status, 'finished'); assert.equal(res.tasks[0].status, 'merged')
  assert.deepEqual(res.tasks[0].rejections, [{ attempt: 1, by: 'verification', gaps: [OUT_GAP] }])
  assert.equal(byLabel(calls, 'T00 · evaluation').length, 1, 'no evaluation of the rejected attempt')
  assert.ok(idx(calls, 'T00 · fix 1') < idx(calls, 'T00 · evaluation') && byLabel(calls, 'T00 · fix 1')[0].prompt.includes(OUT_GAP))
  const vf = byLabel(calls, 'T00 · verification')[0]
  assert.ok(vf.prompt.includes(`First, from the folder you start in (the main checkout), without a \`cd\`: \`${SCOPE_CMD}\`.`), vf.prompt.slice(0, 400))
  assert.ok(vf.prompt.includes('Return its line of JSON in "scope" as your rules say.'))
  assert.ok(vf.prompt.indexOf('--scope') < vf.prompt.indexOf('git status --porcelain'), 'the scope first, then the status')
  assert.deepEqual(vf.opts.schema.properties.scope.required, ['task', 'branch', 'files', 'outside', 'tests_removed', 'skips_added', 'digest'])
  assert.equal(idx(calls, 'T00 · scope · second reading'), -1, 'a faithful copy is read once')
  assert.ok(!logs.some(l => l.includes('--scope')), logs.join('\n'))
  drained('SC1', q)
  // The verification fails as well: its failure, then the scope gap
  const f = await scenario('SC1 failed', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)],
    'T00 · verification': [{ ok: false, results: ok(1).results, failures: [{ command: 'sh scripts/e2e-local.sh', excerpt: '2 failed' }], scope: OUT }], 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] }, { max_fixes: 0 })
  assert.deepEqual([f.res.tasks[0].status, f.res.tasks[0].blocker], ['blocked', ['sh scripts/e2e-local.sh: 2 failed', OUT_GAP]])
  drained('SC1 failed', f.q)
})
await test('SC2: scope — a copy that does not match its digest is read again by the plan-reader; unfaithful twice, the task goes on without these facts, with a blind-spot · minor entry, never a rejection', async () => {
  // The verifier leaves a file out of "outside": the digest no longer matches; the plan-reader copies it faithfully → the facts of the second reading
  const COPY = { ...OUT, outside: ['src/b.ts'] }
  const a = await scenario('SC2 second reading', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [{ ...ok(1), scope: COPY }], 'T00 · scope · second reading': [OUT],
    'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] }, { max_fixes: 0 })
  assert.deepEqual(a.res.tasks[0].blocker, [OUT_GAP], 'the faithful copy of the second reading decides')
  const sr = byLabel(a.calls, 'T00 · scope · second reading')[0]
  assert.deepEqual([sr.opts.agentType, sr.opts.model, sr.opts.schema.required.at(-1)], ['orchestre:plan-reader', 'haiku', 'digest'])
  assert.ok(sr.prompt.includes(`Run \`${SCOPE_CMD}\``) && sr.prompt.includes('`digest` included, character for character') && !sr.prompt.includes('--reader'))
  assert.ok(a.logs.includes('T00: copy of plan-lint --scope that does not match its digest; second reading'), a.logs.join('\n'))
  drained('SC2 second reading', a.q)
  // Unfaithful twice: no rejection, evaluation without the facts (it checks the scope itself), merged, blind spot in HANDOFF.md
  const BLIND = 'scope of T00 not checked: two copies of plan-lint --scope that do not match its digest (verifier, plan-reader); the files outside owned_files and the tests removed or skipped were left to the evaluator, from the diff'
  const b = await scenario('SC2 twice', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [{ ...ok(1), scope: COPY }], 'T00 · scope · second reading': [COPY], 'T00 · progress': [SOK] })
  assert.equal(b.res.status, 'finished'); assert.deepEqual([b.res.tasks[0].status, b.res.tasks[0].attempts, b.res.tasks[0].rejections], ['merged', 1, undefined])
  const ev = byLabel(b.calls, 'T00 · evaluation')[0].prompt
  assert.ok(ev.includes(UNREAD) && !ev.includes('tests_removed'), 'evaluation without the facts')
  assert.ok(byLabel(b.calls, 'T00 · progress')[0].prompt.includes(JSON.stringify({ type: 'blind-spot', severity: 'minor', description: BLIND })), 'blind-spot · minor entry for HANDOFF.md')
  assert.ok(b.logs.includes(`T00: ${BLIND}`))
  assert.equal(idx(b.calls, 'T00 · replanning'), -1, 'a blind spot of the scope alone needs no replanning')
  drained('SC2 twice', b.q)
  // The scope command refused to the verifier (no scope, cited in forbidden), the plan-reader without an answer: neither a failure, nor a fix; blind spot
  const c = await scenario('SC2 refused', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [{ ...ok(1), scope: undefined, forbidden: [`cd "/repo" && ${SCOPE_CMD}`] }], 'T00 · scope · second reading': [null], 'T00 · progress': [SOK] })
  assert.deepEqual([c.res.status, c.res.tasks[0].status, c.res.tasks[0].rejections, c.res.tasks[0].reviews], ['finished', 'merged', undefined, undefined])
  assert.ok(byLabel(c.calls, 'T00 · progress')[0].prompt.includes('"type":"blind-spot","severity":"minor","description":"scope of T00 not checked'))
  drained('SC2 refused', c.q)
  // A copy faithful to its digest, but of another branch or another task: read again
  for (const [name, other] of [['branch', scopeFor('T00', 'task/T09')], ['task', scopeFor('T09', 'task/T00')]]) {
    const d = await scenario('SC2 other ' + name, { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [{ ...ok(1), scope: other }], 'T00 · scope · second reading': [scopeFor('T00', 'task/T00')], 'T00 · progress': [SOK] })
    assert.equal(d.res.tasks[0].status, 'merged'); assert.ok(!byLabel(d.calls, 'T00 · evaluation')[0].prompt.includes(UNREAD), name)
    drained('SC2 other ' + name, d.q)
  }
  // The verification fails anyway: no second reading, no blind spot
  const e = await scenario('SC2 failed', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [{ ok: false, results: [], failures: [{ command: 'sh scripts/typecheck.sh' }], scope: COPY }], 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] }, { max_fixes: 0 })
  assert.deepEqual(e.res.tasks[0].blocker, ['sh scripts/typecheck.sh: failure'])
  // pScribe names blind-spot entries in its rule of duplicates (M20 of the prompts audit, 1.1.0): the entry is what must be absent
  assert.ok(!byLabel(e.calls, 'T00 · progress')[0].prompt.includes('"type":"blind-spot"') && !byLabel(e.calls, 'T00 · progress')[0].prompt.includes('scope of T00 not checked'))
  drained('SC2 failed', e.q)
})
await test('SC3: scope — tests_removed and skips_added are passed in the evaluator\'s instruction; the rule and the path heuristic are its rules (M6 of the prompts audit, 1.1.0); the evaluator does not read the scope itself', async () => {
  const S = scopeFor('T00', 'task/T00', { files: ['docs/latest.md', 'src/a.ts', 'tests/a.test.mjs', 'tests/b.test.mjs'], tests_removed: ['docs/latest.md', 'tests/a.test.mjs'], skips_added: [{ file: 'tests/b.test.mjs', line: 4, marker: '.skip(' }] })
  const { res, calls, q } = await scenario('SC3', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [{ ...ok(1), scope: S }], 'T00 · progress': [SOK] })
  assert.equal(res.tasks[0].status, 'merged', 'the workflow rejects nothing for a removed test: the evaluator judges')
  const ev = byLabel(calls, 'T00 · evaluation')[0].prompt
  for (const x of ['Test files deleted or renamed (tests_removed): ["docs/latest.md","tests/a.test.mjs"]', 'Skipped-test markers added (skips_added): [{"file":"tests/b.test.mjs","line":4,"marker":".skip("}]',
    'the files outside owned_files are already checked, do not read the scope yourself']) assert.ok(ev.includes(x), x)
  for (const x of ['A test deleted or skipped is a gap', 'such a file is not a gap by itself']) assert.ok(!ev.includes(x), 'a rule of evaluator.md repeated: ' + x)
  assert.ok(!ev.includes(UNREAD))
  drained('SC3', q)
})
await test('SC4: proofs — a pass without proofs is sent back once with the reason; invalid again, an evaluation without an answer; a command proof needs a verifier result of code 0', async () => {
  const P = (by, ref) => ({ criterion: 'the test passes', by, ref })
  // Sent back once, with the reason, without a progress command; the second pass holds: merged on the first attempt
  const a = await scenario('SC4 sent back', { 'plan-reader': [planOpened(T00)], ...s00(), 'T00 · evaluation': [withProgress({ verdict: 'pass', proofs: [] })], 'T00 · evaluation · proofs': [{ verdict: 'pass', proofs: [P('diff', 'src/a.ts:3')] }], 'run end · progress': [COK] }, AP)
  assert.equal(a.res.status, 'finished'); assert.deepEqual([a.res.tasks[0].status, a.res.tasks[0].attempts], ['merged', 1]); assert.deepEqual(a.res.progress_failures, [])
  const back = byLabel(a.calls, 'T00 · evaluation · proofs')[0]
  assert.ok(back.prompt.startsWith('Your first evaluation of this attempt of the task T00 returned pass, refused by the workflow: pass without proofs. Evaluate again, from the start.'), back.prompt.slice(0, 200))
  assert.deepEqual(progressCommands(back.prompt), [], 'no second step command')
  assert.deepEqual([back.opts.agentType, back.opts.model, back.opts.schema.properties.proofs.items.properties.by.enum], ['orchestre:evaluator', 'opus', ['diff', 'test', 'command', 'report']])
  assert.ok(a.logs.includes('T00: pass refused, pass without proofs; evaluation sent back'), a.logs.join('\n'))
  assert.deepEqual(a.res.measures.filter(x => ['pass-refused', 'post-merge-check'].includes(x.measure)).map(x => [x.measure, x.task, x.step ?? null, x.value]), [['pass-refused', 'T00', 'attempt 1', 'pass without proofs'], ['post-merge-check', 'T00', null, 'passed']])
  const first = byLabel(a.calls, 'T00 · evaluation')[0].prompt
  // The contract of the proofs is the evaluator's rule, which its prompt cites (M6 of the prompts audit, 1.1.0)
  assert.ok(first.includes('Return the verdict, the gaps and the proofs by your rules.') && !first.includes('On a pass, return'))
  drained('SC4 sent back', a.q)
  // Invalid twice: treated as an evaluation without an answer → rejected attempt, fix
  const b = await scenario('SC4 twice', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · evaluation': [{ verdict: 'pass', proofs: undefined }, { verdict: 'pass' }], 'T00 · evaluation · proofs': [{ verdict: 'pass', proofs: [] }], 'T00 · verification': [ok(1), ok(2)], 'T00 · fix 1': [report(1)], 'T00 · progress': [SOK] })
  assert.deepEqual(b.res.tasks[0].rejections, [{ attempt: 1, by: 'evaluation', gaps: ['[other] evaluator without an answer: pass refused twice, pass without proofs'] }])
  assert.equal(b.res.tasks[0].status, 'merged'); drained('SC4 twice', b.q)
  // A command proof: accepted on a result of code 0 (leading cd and echo of the code aside), refused on code 1 or on a command the verifier did not run
  const V = { ok: true, results: [{ command: 'cd "/repo" && sh scripts/typecheck.sh; echo "code=$?"', code: 0, excerpt: 'ok' }, { command: 'sh scripts/e2e-local.sh', code: 1, excerpt: '1 failed' }] }
  const c = await scenario('SC4 command ok', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [V], 'T00 · evaluation': [{ verdict: 'pass', proofs: [P('command', 'sh scripts/typecheck.sh'), P('test', 'tests/a.test.mjs: case x'), P('report', 'mutations named')] }], 'T00 · progress': [SOK] })
  assert.equal(c.res.tasks[0].status, 'merged'); assert.equal(idx(c.calls, 'T00 · evaluation · proofs'), -1); drained('SC4 command ok', c.q)
  for (const [name, ref, reason] of [['code 1', 'sh scripts/e2e-local.sh', 'sh scripts/e2e-local.sh'], ['not run', 'npm test', 'npm test']]) {
    const d = await scenario('SC4 ' + name, { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [V], 'T00 · evaluation': [{ verdict: 'pass', proofs: [P('diff', 'src/a.ts:1'), P('command', ref)] }], 'T00 · evaluation · proofs': [{ verdict: 'pass', proofs: [P('diff', 'src/a.ts:1')] }], 'T00 · progress': [SOK] })
    assert.ok(byLabel(d.calls, 'T00 · evaluation · proofs')[0].prompt.includes(`refused by the workflow: command proofs that match no result of code 0 of the verifier: ${reason}.`), name)
    assert.equal(d.res.tasks[0].status, 'merged'); drained('SC4 ' + name, d.q)
  }
  // A proof without a ref, or with a "by" outside the four: refused
  for (const [name, proof] of [['ref', P('diff', ' ')], ['by', P('trust', 'me')]]) {
    const g = await scenario('SC4 ' + name, { 'plan-reader': [plan(T00)], ...t00(), 'T00 · evaluation': [{ verdict: 'pass', proofs: [proof] }], 'T00 · evaluation · proofs': [{ verdict: 'pass' , proofs: [P('diff', 'src/a.ts:1')] }], 'T00 · progress': [SOK] })
    assert.ok(byLabel(g.calls, 'T00 · evaluation · proofs')[0].prompt.includes('refused by the workflow: proofs without a criterion, a "by" among diff, test, command, report or a ref:'), name)
    drained('SC4 ' + name, g.q)
  }
  // A fail needs no proofs
  const h = await scenario('SC4 fail', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'] }, { verdict: 'pass' }], 'T00 · verification': [ok(1), ok(2)], 'T00 · fix 1': [report(1)], 'T00 · progress': [SOK] })
  assert.deepEqual(h.res.tasks[0].rejections, [{ attempt: 1, by: 'evaluation', gaps: ['[other] M1'] }]); assert.equal(idx(h.calls, 'T00 · evaluation · proofs'), -1)
  drained('SC4 fail', h.q)
})
await test('SC5: real plan-lint --scope run by a verifier that copies its output → digest that matches; outside rejected, then skips_added passed to the evaluator', async () => {
  const D = toyRepo()
  const LINT_SCRIPT = join(resolve(dirname(SRC), '..'), 'scripts', 'plan-lint.mjs')
  try {
    D.git('switch', '-qc', 'task/T00')
    fs.mkdirSync(join(D.root, 'src', 'T00'), { recursive: true }); fs.mkdirSync(join(D.root, 'docs'))
    fs.writeFileSync(join(D.root, 'src', 'T00', 'a.test.js'), "it.skip('later', () => {})\n"); fs.writeFileSync(join(D.root, 'docs', 'x.md'), 'x\n')
    D.git('add', 'src', 'docs'); D.git('commit', '-qm', 'work'); D.git('switch', '-q', 'plan/p')
    const printed = []
    const verifier = n => prompt => {
      const cmd = prompt.match(/without a `cd`: `([^`]*--scope[^`]*)`/)[1]
      const r = spawnSync('sh', ['-c', cmd], { cwd: D.root, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      printed.push(JSON.parse(r.stdout))
      return { ok: true, results: [{ command: 'npm test', code: 0, excerpt: 'ok ' + n }], scope: printed.at(-1) }
    }
    const fix = () => { D.git('switch', '-q', 'task/T00'); D.git('rm', '-q', 'docs/x.md'); D.git('commit', '-qm', 'fix'); D.git('switch', '-q', 'plan/p'); return report(1) }
    const { res } = await play('SC5', D, { 'plan-reader': [plan(T0)], 'T00 · worker': [report(0)], 'T00 · verification': [verifier(1), verifier(2)], 'T00 · fix 1': [fix],
      'T00 · evaluation': [prompt => { assert.ok(prompt.includes('[{"file":"src/T00/a.test.js","line":1,"marker":".skip("}]'), prompt); return { verdict: 'pass' } }], 'T00 · merge': [MOK], 'T00 · progress': [SOK],
      'run end · progress': [{ commit: '', detail: '' }] }, { lint: LINT_SCRIPT, parallelism: 1 })
    assert.deepEqual(printed[0].outside, ['docs/x.md']); assert.equal(printed[0].digest, scopeDigest(printed[0]), 'plan-lint and the workflow compute the same digest')
    assert.deepEqual([printed[1].outside, printed[1].tests_removed], [[], []])
    assert.deepEqual(res.tasks.map(t => [t.id, t.status, t.rejections]), [['T00', 'merged', [{ attempt: 1, by: 'verification', gaps: ['files changed outside owned_files: docs/x.md'] }]]])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('SC6: circuit breaker — a task merged then interrupted at its scribe or at its replanning comes out in merged_unclosed with what its close did not record; one interrupted before its merge does not', async () => {
  const RP = { major: true, entries: [], issues: [
    { title: 'Contract', options: [{ id: 'A', description: 'add T02B', recommended: true, added_tasks: [{ id: 'T02B', title: 'Contract test', phase: 1, content: '---\nid: T02B\nphase: 1\n---' }] }, { id: 'B', description: 'b' }] },
    { title: 'Prod access', human: true, options: [] }], reviews: [{ deviation: '.env.example: add MR_MAX', review: '.env.example: add MR_MAX' }] }
  const R = { type: 'review', description: '.env.example: add MR_MAX' }
  const UV = 'behavior in a worktree: the task runs in the main checkout'
  // T02 merged, then its call at `at` does not answer; just before, the worker of T03 did not answer either
  const trip = (name, at, extra) => {
    const e = deferred()
    return scenario(name, { 'plan-reader': [planOpened(P2, P3)], ...iso('T02', { 'T02 · worker': [report('T02', { branch: 'task/T02', path: '/wt/T02', deviations: [...DEVIATION, R] })],
      'T02 · evaluation': [withProgress({ verdict: 'pass', unverifiable: [UV] })], [at]: [async () => { e.resolve(); await new Promise(r => setTimeout(r, 10)); return null }], ...extra }),
    'T03 · start': [COK], 'T03 · worker': [async () => { await e.promise; return null }], 'run end · progress': [COK] }, { ...AP, mode: 'auto' })
  }
  const SENTENCE = 'T02 merged before the trip: their deviations were not recorded, see merged_unclosed.'
  const s = await trip('SC6 scribe', 'T02 · progress', { 'T02 · replanning': [RP] })
  assert.equal(s.res.status, 'error'); assert.deepEqual([...s.res.interrupted].sort(), ['T02', 'T03'])
  assert.ok(s.res.detail.startsWith('agents not answering: ') && s.res.detail.endsWith(` interrupted, their branches kept. Launch a new run once claude answers again. ${SENTENCE}`), s.res.detail)
  assert.equal(s.res.merged_unclosed.length, 1, 'T03, interrupted before its merge, is not there')
  const [u] = s.res.merged_unclosed
  assert.deepEqual([u.id, u.branch, u.deviations, u.reviews, u.unverifiable], ['T02', 'task/T02', DEVIATION, [R.description], [UV]])
  assert.deepEqual(u.issues.map(p => [p.task, p.title, p.human]), [['T02', 'Prod access', true], ['T02', 'Contract', false]], 'the human issue and the auto-decision never written')
  assert.equal(u.issues[1].options[0].added_tasks[0].id, 'T02B', 'options with their actions')
  assert.deepEqual([s.res.stop_issue, s.res.open_issues, s.res.auto_decisions, s.res.added_tasks], [undefined, [], [], []], 'forget still clears the summary')
  const [end] = progressOf(s.calls, 'run end · progress')
  assert.ok(!('merged_unclosed' in end.E) && end.E.detail.endsWith(SENTENCE), 'merged_unclosed is not for run-end')
  drained('SC6 scribe', s.q)
  // Interrupted at its own merge call (T11C): the integrator was launched, so git merge may have run. T02 comes out in
  // merged_unclosed with merge: 'unknown', besides interrupted, with what its close would have recorded
  const m = await trip('SC6 merge', 'T02 · merge', { 'T02 · progress': [] })
  assert.equal(m.res.status, 'error'); assert.deepEqual([...m.res.interrupted].sort(), ['T02', 'T03'])
  assert.deepEqual(m.res.merged_unclosed, [{ id: 'T02', branch: 'task/T02', merge: 'unknown', deviations: DEVIATION, reviews: [R.description], unverifiable: [UV], issues: [] }])
  assert.ok(m.res.detail.endsWith(' T02 without a merge verdict, which may have run: see merged_unclosed.') && !m.res.detail.includes('merged before the trip'), m.res.detail)
  for (const l of ['T02 · replanning', 'T02 · progress']) assert.equal(idx(m.calls, l), -1, l)
  drained('SC6 merge', m.q)
  // A post-merge check failed, then the scribe interrupted: the issue of the check stays in stop_issue, and does not come
  // again in merged_unclosed (mutation W18 of T11R)
  const w = await trip('SC6 check', 'T02 · progress', { 'T02 · merge': [withProgress({ ...MOK, check_ok: false, detail: 'tests red' })], 'T02 · replanning': [NOTHING] })
  assert.equal(w.res.status, 'error'); assert.equal(w.res.stop_issue && w.res.stop_issue.title, 'Post-merge check failed after T02')
  assert.deepEqual(w.res.merged_unclosed.map(u => [u.id, u.merge, u.issues]), [['T02', undefined, []]])
  drained('SC6 check', w.q)
  // Interrupted at its replanning: the breaker latches while the integrator of T02 merges (the workers of T03 and T04 do not
  // answer); the merge done, the replanning never starts. Nothing rated, no issue; deviations, reviews and unverifiable criteria all the same
  const P4 = { ...T00, id: 'T04', title: 'Fourth', file: 'plans/p/tasks/T04.md', resources: [] }
  const atMerge = (name, extra, merge = MOK) => {
    const e = deferred()
    const silent = async () => { await e.promise; return null }
    return scenario(name, { 'plan-reader': [planOpened(P2, P3, P4)], ...iso('T02', { 'T02 · worker': [report('T02', { branch: 'task/T02', path: '/wt/T02', deviations: [...DEVIATION, R] })],
      'T02 · evaluation': [withProgress({ verdict: 'pass', unverifiable: [UV] })], 'T02 · merge': [async () => { e.resolve(); await new Promise(r => setTimeout(r, 10)); return withProgress(merge) }], 'T02 · progress': [], ...extra }),
    'T03 · start': [COK], 'T03 · worker': [silent], 'T04 · start': [COK], 'T04 · worker': [silent], 'run end · progress': [COK] }, { ...AP, mode: 'auto' })
  }
  const p = await atMerge('SC6 replanning', {})
  assert.equal(p.res.status, 'error'); assert.equal(p.res.detail.split(' (')[1].split(')')[0], 'T03 · worker, T04 · worker'); assert.ok(p.res.detail.endsWith(SENTENCE), p.res.detail)
  assert.deepEqual(p.res.merged_unclosed, [{ id: 'T02', branch: 'task/T02', deviations: DEVIATION, reviews: [R.description], unverifiable: [UV], issues: [] }])
  assert.deepEqual([...p.res.interrupted].sort(), ['T02', 'T03', 'T04'])
  for (const l of ['T02 · replanning', 'T02 · progress', 'T03 · progress']) assert.equal(idx(p.calls, l), -1, l)
  drained('SC6 replanning', p.q)
  // The breaker latches while T02 is evaluated: its merge call is refused before any integrator is launched, so the merge did
  // not run and T02 is only interrupted
  const b = deferred(), quiet = async () => { await b.promise; return null }
  const bm = await scenario('SC6 before merge', { 'plan-reader': [planOpened(P2, P3, P4)], ...iso('T02', { 'T02 · evaluation': [async () => { b.resolve(); await new Promise(r => setTimeout(r, 10)); return withProgress({ verdict: 'pass' }) }], 'T02 · merge': [], 'T02 · progress': [] }),
    'T03 · start': [COK], 'T03 · worker': [quiet], 'T04 · start': [COK], 'T04 · worker': [quiet], 'run end · progress': [COK] }, { ...AP, mode: 'auto' })
  assert.deepEqual([bm.res.status, bm.res.merged_unclosed, [...bm.res.interrupted].sort()], ['error', [], ['T02', 'T03', 'T04']])
  assert.equal(idx(bm.calls, 'T02 · merge'), -1, 'no integrator launched')
  drained('SC6 before merge', bm.q)
  // A file unreadable for the evaluator and a kept worktree: their reviews too
  const k = await atMerge('SC6 reviews', { 'T02 · worker': [report('T02', { branch: 'task/T02', path: '/wt/T02', deviations: DEVIATION })],
    'T02 · evaluation': [withProgress({ verdict: 'pass', unreadable: ['agents/x/.env.example'] })] }, { ...MOK, worktree_kept: 'contains modified or untracked files' })
  assert.deepEqual(k.res.merged_unclosed[0].reviews, ['agents/x/.env.example: unreadable by the agents, to review by the human before the PR', 'worktree /wt/T02 kept after the merge of T02 (contains modified or untracked files): what it holds uncommitted is not in plan/p; look at it, then remove it'])
  drained('SC6 reviews', k.q)
  // No task merged before the trip: merged_unclosed empty, the detail of 0.19.0 without the sentence
  const n0 = await scenario('SC6 none', y1(), { ...AP, parallelism: 1 })
  assert.deepEqual([n0.res.merged_unclosed, n0.res.detail], [[], silentDetail('T02 · verification, T02 · fix 1', 'T02')])
  drained('SC6 none', n0.q)
  // An integrator launched that returns no verdict (#20, run 12 of 0.22.0): the first silence does not trip the breaker, the task
  // is closed as blocked; whatever happens after, T02 comes out once in merged_unclosed with merge: 'unknown'
  const verdictless = (name, merge, after) => scenario(name, { 'plan-reader': [planOpened(P2)], 'T02 · worker': [withProgress(report('T02', { branch: 'task/T02', deviations: [...DEVIATION, R] }))],
    'T02 · verification': [withProgress(ok('T02'))], 'T02 · evaluation': [withProgress({ verdict: 'pass', unverifiable: [UV] })], 'T02 · merge': [merge], 'run end · progress': [COK], ...after }, { ...AP, parallelism: 1, mode: 'auto' })
  const UNKNOWN = [{ id: 'T02', branch: 'task/T02', merge: 'unknown', deviations: DEVIATION, reviews: [R.description], unverifiable: [UV], issues: [] }]
  // The breaker trips at the next call of the task (its replanning)
  const r12 = await verdictless('SC6 run 12', null, { 'T02 · replanning': [null] })
  assert.equal(r12.res.status, 'error'); assert.deepEqual(r12.res.interrupted, ['T02'])
  assert.deepEqual(r12.res.merged_unclosed, UNKNOWN)
  assert.ok(r12.res.detail.startsWith('agents not answering: ') && r12.res.detail.endsWith(' T02 without a merge verdict, which may have run: see merged_unclosed.') && !/before (its|their) merge/.test(r12.res.detail) && !r12.res.detail.includes('merged before the trip'), r12.res.detail)
  assert.equal(idx(r12.calls, 'T02 · progress'), -1, 'no close of an interrupted task')
  drained('SC6 run 12', r12.q)
  // The breaker never trips: the replanning answers, the task is closed as blocked, and the return still says its merge is unknown
  const nb = await verdictless('SC6 no breaker', null, { 'T02 · replanning': [NOTHING], 'T02 · progress': [withProgress(SOK)] })
  assert.deepEqual([nb.res.status, nb.res.tasks.map(t => [t.id, t.status, t.blocker]), nb.res.interrupted], ['partial', [['T02', 'blocked', ['integrator without an answer']]], undefined])
  assert.deepEqual(nb.res.merged_unclosed, UNKNOWN)
  const [nend] = progressOf(nb.calls, 'run end · progress')
  assert.ok(!('merged_unclosed' in nend.E), 'merged_unclosed is not for run-end')
  drained('SC6 no breaker', nb.q)
  // An integrator call that throws (ENOTFOUND): no verdict either
  const th = await verdictless('SC6 error', async () => { throw new Error('getaddrinfo ENOTFOUND') }, {})
  assert.deepEqual(th.res.tasks.map(t => [t.id, t.status]), [['T02', 'failed']])
  assert.deepEqual(th.res.merged_unclosed, UNKNOWN)
  drained('SC6 error', th.q)
  // A verdict, merged or not, and a run without a merge, add nothing outside the breaker
  const v = await verdictless('SC6 verdict', withProgress({ ok: false, merged: false, detail: 'conflict' }), { 'T02 · replanning': [NOTHING], 'T02 · progress': [withProgress(SOK)] })
  assert.ok(!('merged_unclosed' in v.res), 'a merge refused with a verdict is not unknown')
  drained('SC6 verdict', v.q)
  const g = await verdictless('SC6 merged', withProgress(MOK), { 'T02 · replanning': [NOTHING], 'T02 · progress': [withProgress(SOK)] })
  assert.ok(!('merged_unclosed' in g.res), 'a task merged with a verdict adds nothing outside the breaker')
  drained('SC6 merged', g.q)
})
await test('SC7: scope — a blind spot of attempt 1 (scope unread twice) does not survive attempt 2, whose scope is read (mutation W21 of T11R)', async () => {
  const COPY = { ...OUT, outside: ['src/b.ts'] }
  const { res, calls, q } = await scenario('SC7', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [{ ...ok(1), scope: COPY }, ok(2)], 'T00 · scope · second reading': [COPY],
    'T00 · evaluation': [{ verdict: 'fail', gaps: ['G1'] }, { verdict: 'pass' }], 'T00 · fix 1': [report(1)], 'T00 · progress': [SOK] })
  assert.deepEqual([res.status, res.tasks[0].status, res.tasks[0].attempts], ['finished', 'merged', 2])
  assert.ok(byLabel(calls, 'T00 · evaluation')[0].prompt.includes(UNREAD) && !byLabel(calls, 'T00 · evaluation')[1].prompt.includes(UNREAD), 'attempt 1 without the facts, attempt 2 with them')
  const sc = byLabel(calls, 'T00 · progress')[0].prompt
  assert.ok(!sc.includes('"type":"blind-spot"') && !sc.includes('scope of T00 not checked'), 'no blind spot of the scope once attempt 2 read it')
  drained('SC7', q)
})

// ——— 0.20.0: close writes the plan; digests of the progress commands and of the output of close ———
const AGAIN = 'Your first run of the progress command below was refused (payload altered in transit)'
const ALTERED = cmd => ({ progress_ok: false, progress_error: `progress: ${cmd}: payload altered in transit (_digest "0", 1 computed): nothing is written` })
await test('CL1: close — without a finding nor a flaky test, one single haiku call, the clerk: git switch first, then close; no step, no DISCOVERY.md, no scribe', async () => {
  const { res, calls, q } = await scenario('CL1', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · worker': [withProgress(report(0, { findings: [] }))] }), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished'); assert.deepEqual(res.progress_failures, [])
  const cs = byLabel(calls, 'T00 · progress')
  assert.equal(cs.length, 1, 'one single call')
  assert.deepEqual([cs[0].opts.agentType, cs[0].opts.model, cs[0].opts.schema.required], ['orchestre:clerk', 'haiku', ['progress_ok']])
  assert.ok(!calls.some(c => c.opts.agentType === 'orchestre:scribe'), 'no scribe')
  assert.deepEqual(progressOf(calls, 'T00 · progress'), [{ cmd: 'close', plan: 'plans/p', E: { task: 'T00', status: 'merged', attempts: 1, branch: 'task/T00' } }])
  const p = cs[0].prompt
  assert.ok(p.startsWith('Close of the task T00 of the plan plans/p, in the main checkout, the switch first and the close command last:\n1. `git switch plan/p`. If it fails, run nothing else'), p.slice(0, 200))
  assert.ok(p.indexOf('`git switch plan/p`') < p.indexOf('progress.mjs close'), 'the switch before close')
  assert.ok(!p.includes('DISCOVERY.md:') && !p.includes('Language:') && !p.includes('ls -d'), 'nothing to write, no free text, no auto-decision')
  assert.ok(p.includes('Never write HANDOFF.md, PROGRESS.md, a task or an amendment yourself, and make no commit: the close command does.'))
  assert.ok(p.includes('return it in "close" exactly as printed, every field and every value, `digest` included'))
  drained('CL1', q)
  // The close agent without an answer (a single one: no circuit breaker): the task stays merged, a human stop
  for (const [name, w, who] of [['CL1 clerk silent', report(0, { findings: [] }), 'Clerk'], ['CL1 scribe silent', report(0), 'Scribe']]) {
    const s = await scenario(name, { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · worker': [withProgress(w)], 'T00 · progress': [null] }), 'run end · progress': [COK] }, AP)
    assert.deepEqual([s.res.status, s.res.tasks[0].status, s.res.stop_issue.title, s.res.stop_issue.context], ['awaiting-ruling', 'merged', 'Progress of T00 not committed', `${who} without an answer.`], name)
    drained(name, s.q)
  }
})
await test('CL2: close — a finding or a flaky test: one single call, the scribe, which switches, writes DISCOVERY.md, then runs close', async () => {
  for (const [name, w, v] of [['CL2 findings', report(0), ok(1)], ['CL2 flaky', report(0, { findings: [] }), { ...ok(1), flaky: ['a.spec.ts:3'] }]]) {
    const { res, calls, q } = await scenario(name, { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · worker': [withProgress(w)], 'T00 · verification': [withProgress(v)] }), 'run end · progress': [COK] }, AP)
    assert.equal(res.status, 'finished')
    const cs = byLabel(calls, 'T00 · progress')
    assert.equal(cs.length, 1, `${name}: one single call`)
    assert.deepEqual([cs[0].opts.agentType, cs[0].opts.model], ['orchestre:scribe', 'sonnet'], name)
    const p = cs[0].prompt, sw = p.indexOf('\n1. `git switch plan/p`.'), disc = p.indexOf('\n2. plans/p/DISCOVERY.md: integrate these findings'), close = p.indexOf('progress.mjs close')
    assert.ok(sw > 0 && sw < disc && disc < close, `${name}: switch, DISCOVERY.md, then close`)
    assert.ok(p.includes('commits them with DISCOVERY.md, with the message "progress(T00): merged"') && p.includes('Never write HANDOFF.md, PROGRESS.md, a task or an amendment yourself'), name)
    assert.deepEqual(progressOf(calls, 'T00 · progress').map(x => x.cmd), ['step', 'close'], name)
    if (v.flaky) {
      assert.ok(p.includes('Flaky tests (passed on the second run): add them to the section "Pitfalls and fixes": ["a.spec.ts:3"]'))
      assert.deepEqual(progressOf(calls, 'T00 · progress')[1].E.flaky, ['a.spec.ts:3'], 'close writes the debt entry')
    }
    drained(name, q)
  }
})
await test('CL3: real progress.mjs — a close altered on the way is refused, nothing written: run again once, faithful, it passes; altered twice, a human stop, as a failed scribe', async () => {
  const alter = c => c.replace('\nattempts 1\n', '\nattempts 3\n')
  for (const twice of [false, true]) {
    const D = toyRepo(), name = twice ? 'CL3 twice' : 'CL3 once'
    try {
      const { res, launched } = await play(name, D, { 'plan-reader': [plan(T0)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
        'T00 · progress': [{ tamper: alter, answer: SOK }, twice ? { tamper: alter, answer: SOK } : SOK], 'run end · progress': [{ commit: '', detail: '' }] })
      // The scribe's step first (T0 has findings), then the close; the second call runs the close only
      const closes = launched.filter(l => l.label === 'T00 · progress').slice(1)
      assert.deepEqual(closes.map(l => l.code), [1, twice ? 1 : 0], name)
      assert.match(closes[0].err, /^progress: close: payload altered in transit \(_digest "[0-9a-f]{8}", [0-9a-f]{8} computed\): nothing is written$/)
      const commits = D.git('log', '--format=%s').split('\n').filter(s => s.startsWith('progress(T00)'))
      const t = D.doc().tasks.find(x => x.id === 'T00')
      if (!twice) {
        assert.deepEqual([res.status, res.progress_failures, commits, t.status, t.attempts], ['finished', [], ['progress(T00): merged'], 'merged', 1])
      } else {
        assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.human, commits], ['awaiting-ruling', 'Progress of T00 not committed', true, []])
        assert.ok(res.stop_issue.context.startsWith('close refused twice: progress: close: payload altered in transit'), res.stop_issue.context)
        assert.ok(!fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8').includes('## T00'), 'nothing written')
        assert.deepEqual([t.status, t.step], ['merged', null], 'the run end closes T00 from the summary')
      }
    } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
  }
  // The second call says why, and runs the same command
  const { calls, q } = await scenario('CL3 prompt', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · progress': [ALTERED('close'), withProgress(SOK)] }), 'run end · progress': [COK] }, AP)
  const [a, b] = byLabel(calls, 'T00 · progress')
  assert.ok(!a.prompt.startsWith(AGAIN) && b.prompt.startsWith(AGAIN))
  assert.deepEqual(progressOf(calls, 'T00 · progress', 1), progressOf(calls, 'T00 · progress', 0).filter(x => x.cmd === 'close'), 'the same close, without the step again')
  drained('CL3 prompt', q)
})
// Close in parts (1.1.0, D3 and D11 of plan v1-1): an issue whose options each add a task, the task files padded to `size`
// characters; the replanner raises it, the close carries it whole with the content of each task
const PART_MAX = Number(src.match(/\nconst CLOSE_PART_MAX = (\d+)\n/)[1])
const bigIssue = (size, ids = ['A', 'B', 'C']) => ({ title: 'Draft of the form', context: 'the form loses its draft between two visits', options: ids.map((x, i) => {
  const id = `T00${x}`, head = taskText(id, ['T00']), line = 'Context: the form keeps its "draft" between two visits, {state} and `x` as they are.\n'
  return { id: x, description: `Option ${x}: a task ${id}`, impact: 'one more task', recommended: i === 0, added_tasks: [{ id, title: `Draft ${x}`, phase: 1, content: head + line.repeat(Math.max(0, Math.ceil((size - head.length) / line.length))) }] }
}) })
const playedOf = (calls, label) => progressCommands(calls.find(c => c.label === label).prompt).map(parse)
const partsOf = (calls, label) => playedOf(calls, label).filter(x => x.cmd === 'close')
const datesOut = t => String(t).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)/g, '<date>')
await test('CP1: real progress.mjs — a close of about 30,000 characters (an issue with three options, each adding a task file of 8 KB) goes in parts, each command under the limit with its own digest; each part is kept, the last one closes; the result equals the close of the same data in one command', async () => {
  const D = toyRepo(), D2 = toyRepo()
  try {
    const RP = { major: true, entries: [{ type: 'deviation', severity: 'major', description: 'the draft is lost' }], issues: [bigIssue(8192)] }
    const { res, calls, launched } = await play('CP1', D, { 'plan-reader': [plan(T0)], 'T00 · worker': [report(0, { deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
      'T00 · replanning': [RP], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] })
    const prompt = calls.find(c => c.label === 'T00 · progress').prompt, cmds = progressCommands(prompt).filter(c => /progress\.mjs"? close /.test(c)), parts = partsOf(calls, 'T00 · progress')
    const E = joinedClose(parts)
    assert.equal(PART_MAX, 3000, 'D11: at most 3,000 characters')
    assert.ok(writePayload(E).length > 27000 && cmds.length >= 10, `${writePayload(E).length} characters in ${cmds.length} commands`)
    assert.ok(cmds.every(c => c.length <= PART_MAX), cmds.map(c => c.length).join(', '))
    assert.deepEqual(parts.map(x => [x.E.part, x.E.parts]), parts.map((_, i) => [i + 1, parts.length]))
    assert.ok(prompt.includes(`The ${cmds.length} commands below: one close in ${cmds.length} parts`) && prompt.includes('Run the parts in order, each as is and once; a part refused for "payload altered in transit" wrote nothing: run that part again, once, as is, and only that one, before the next.'), 'the instruction of the parts')
    // Each part but the last is kept; the last closes
    const ran = launched.filter(l => l.label === 'T00 · progress' && /^progress: close of T00|^\{/.test(l.out))
    assert.deepEqual(ran.map(l => l.code), cmds.map(() => 0))
    assert.ok(ran.slice(0, -1).every((l, i) => l.out === `progress: close of T00, part ${i + 1} of ${cmds.length} kept; nothing is written to the plan before the last part`), ran.map(l => l.out.slice(0, 80)).join('\n'))
    const out = JSON.parse(ran[ran.length - 1].out)
    assert.deepEqual([res.progress_failures, out.task, out.status, out.issues], [[], 'T00', 'merged', ['T00-1']])
    assert.deepEqual(fs.readdirSync(join(D.root, 'plans', 'p')).filter(x => x.startsWith('.progress.part.')), [], 'no part left')
    // The same data in one command, on a twin repository opened by the same run-start
    script(D2, 'run-start', playedOf(calls, 'plan-reader')[0].E)
    const single = JSON.parse(script(D2, 'close', E))
    const same = o => { const { commit, message, digest, ...rest } = o; return JSON.parse(datesOut(JSON.stringify(rest))) }
    assert.deepEqual(same(out), same(single))
    const files = (X, c) => X.git('show', '--name-only', '--format=', c).trim().split('\n').sort()
    assert.deepEqual(files(D, out.commit), files(D2, single.commit))
    for (const x of files(D, out.commit)) assert.equal(datesOut(D.git('show', `${out.commit}:${x}`)), datesOut(D2.git('show', `${single.commit}:${x}`)), x)
  } finally { for (const X of [D, D2]) fs.rmSync(X.root, { recursive: true, force: true }) }
})
await test('CP2: real progress.mjs — the second of three parts altered once is refused alone and run again alone, the parts already kept stay, nothing is written before the last part; altered twice, the parts after it are not run, nothing is written, a human stop as for an altered close (CL3)', async () => {
  for (const twice of [false, true]) {
    const D = toyRepo(), name = twice ? 'CP2 twice' : 'CP2 once', before = []
    let altered = 0
    // The second part altered (once or twice); before each run of the third, what the plan holds
    const tamper = c => {
      if (/\npart 2\n/.test(c) && altered < (twice ? 2 : 1)) { altered++; return c.replace(/\ntext "?./, m => m.slice(0, -1) + (m.endsWith('x') ? 'y' : 'x')) }
      if (/\npart 3\n/.test(c)) before.push({ handoff: fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8').includes('## T00'), commits: D.git('log', '--format=%s').split('\n').filter(x => x.startsWith('progress(T00)')).length, row: D.row('T00'), issues: fs.existsSync(join(D.root, 'plans', 'p', 'ISSUES.json')) })
      return c
    }
    try {
      const RP = { major: true, entries: [{ type: 'deviation', severity: 'major', description: 'the draft is lost' }], issues: [bigIssue(5000, ['A'])] }
      const Q = { 'plan-reader': [plan(T0)], 'T00 · worker': [report(0, { deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
        'T00 · replanning': [RP], 'T00 · progress': [{ tamper, answer: SOK }], 'run end · progress': [{ commit: '', detail: '' }] }
      const { res, calls, launched } = await play(name, D, Q)
      assert.equal(partsOf(calls, 'T00 · progress').length, 3, 'three parts')
      // The scribe's step first (T0 has findings), then the parts: 1, 2 refused, 2 again, then 3, or the stop
      const runs = launched.filter(l => l.label === 'T00 · progress').slice(1)
      assert.deepEqual(runs.map(l => l.code), twice ? [0, 1, 1] : [0, 1, 0, 0], name)
      assert.match(runs[1].err, /^progress: close: payload altered in transit \(_digest "[0-9a-f]{8}", [0-9a-f]{8} computed\): nothing is written$/)
      assert.equal(calls.filter(c => c.label === 'T00 · progress').length, 1, 'the workflow does not call the close again: the agent ran the part again')
      const commits = D.git('log', '--format=%s').split('\n').filter(x => x.startsWith('progress(T00)'))
      if (!twice) {
        assert.deepEqual([before.length, before[0].handoff, before[0].commits, before[0].issues, /\| merged \|/.test(before[0].row)], [1, false, 0, false, false], 'nothing written before the last part')
        assert.deepEqual([res.progress_failures, commits], [[], ['progress(T00): merged']])
        assert.ok(fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8').includes('## T00') && fs.existsSync(join(D.root, 'plans', 'p', 'ISSUES.json')), 'the close written')
      } else {
        assert.deepEqual(before, [], 'the third part is not run')
        assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.human, commits], ['awaiting-ruling', 'Progress of T00 not committed', true, []])
        assert.ok(res.stop_issue.context.startsWith('close refused twice: progress: close: payload altered in transit'), res.stop_issue.context)
        assert.ok(!fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8').includes('## T00') && !fs.existsSync(join(D.root, 'plans', 'p', 'ISSUES.json')), 'nothing written')
      }
      drained(name, Q)
    } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
  }
})
// The builders of the close commands taken from the workflow source, with a fixed script path: the length of a command, and so
// where the slices are cut, depends on the path of progress.mjs, so CP1 meets a quoted digest in some checkouts only
const source = re => src.match(re)[0]
const closeCommandsOf = new Function('payloadDigest', [`const PROGRESS_CMD = 'node /opt/orchestre/scripts/progress.mjs', PLANARG = 'plans/p', CLOSE_PART_MAX = ${PART_MAX}`,
  source(/\nconst HEREDOC = .*/), source(/\nfunction writePayload\(x\) \{\n[\s\S]*?\n\}/), source(/\nconst progressCmd = .*/), source(/\nconst closeCommands = E => \{\n[\s\S]*?\n\}/), 'return closeCommands'].join('\n'))(payloadDigest)
await test('CP3: close in parts — a part whose _digest reads as a number, written between quotes, stays within the limit, over a fixed series of closes; each part is as long as the limit allows, whatever the digits of its number', () => {
  let quotedFull = 0
  for (let k = 0; k < 100; k++) {
    const E = { task: 'T00', status: 'merged', entries: [{ type: 'debt', severity: 'minor', description: `close ${k} of the series: ${'the form loses its draft. '.repeat(1100)}` }] }
    const cmds = closeCommandsOf(E)
    assert.ok(cmds.length >= 10, `close ${k}: ${cmds.length} commands`)
    assert.ok(cmds.every(c => c.length <= PART_MAX), `close ${k}: ${cmds.map(c => c.length).join(', ')}`)
    assert.deepEqual(joinedClose(cmds.map(parse)), E, `close ${k}`)
    // Only a full part (not the last) can exceed the limit, and only with 10 parts or more: the real count, shorter than the 999 of
    // the measure by 1 character, no longer makes room for the 2 quotes
    quotedFull += cmds.slice(0, -1).filter(c => /\n_digest "/.test(c)).length
  }
  assert.ok(quotedFull > 0, 'no full part with a quoted _digest in the series')
  // From 100 parts the real count is as long as the 999 of the measure: the 2 quotes add to the measured length in full, and a
  // margin of 1 gives 3001 characters. The command exactly at the limit shows that these closes meet that worst case
  const lengths = []
  let longest = 0
  for (let k = 0; k < 4; k++) {
    const E = { task: 'T00', status: 'merged', entries: [{ type: 'debt', severity: 'minor', description: `close ${k} of 100 parts or more: ${'the-form-loses-its-draft.'.repeat(12000)}` }] }
    const cmds = closeCommandsOf(E)
    assert.ok(cmds.length > 100, `${cmds.length} commands`)
    assert.ok(cmds.every(c => c.length <= PART_MAX), `close ${k} of 100 parts or more: ${cmds.map(c => c.length).join(', ')}`)
    assert.deepEqual(joinedClose(cmds.map(parse)), E, `close ${k} of 100 parts or more`)
    longest = Math.max(longest, ...cmds.map(c => c.length))
    // The last part aside, which holds what is left
    cmds.slice(0, -1).forEach((c, i) => (lengths[i] ||= []).push(c.length - (/\n_digest "/.test(c) ? 2 : 0)))
  }
  assert.equal(longest, PART_MAX, 'the longest command of the closes of 100 parts or more')
  // Any digest can be quoted, so every part keeps room for the 2 quotes, and takes the rest: without them, the longest at each
  // number is 2 under the limit. A part measured with another number than its own is 1 off where the number gains a digit (9 and
  // 10, 99 and 100). A quoted digest at the measure shortens a slice by 2 at most
  lengths.forEach((ls, i) => {
    assert.equal(Math.max(...ls), PART_MAX - 2, `part ${i + 1}, quotes of the _digest aside: ${ls.join(', ')}`)
    assert.ok(Math.min(...ls) >= PART_MAX - 4, `part ${i + 1}, quotes of the _digest aside: ${ls.join(', ')}`)
  })
  // A close goes whole up to the limit, and in parts from the next character
  const sizes = Array.from({ length: 300 }, (_, n) => closeCommandsOf({ task: 'T00', status: 'merged', blocker: 'x'.repeat(2700 + n) }))
  assert.ok(sizes.flat().every(c => c.length <= PART_MAX), 'a close around the limit')
  assert.equal(Math.max(...sizes.filter(c => c.length === 1).map(c => c[0].length)), PART_MAX, 'the longest close in one command')
  assert.ok(sizes.at(-1).length > 1, 'a close over the limit goes in parts')
})
await test('CP4: close in parts — a text made of emoji is never cut between the two halves of one, whatever the offset; the parts give the close back', () => {
  for (let k = 0; k < 4; k++) {
    const E = { task: 'T00', status: 'merged', entries: [{ type: 'debt', severity: 'minor', description: `${'x'.repeat(k)}${'\u{1F600}'.repeat(9000)}` }] }
    const cmds = closeCommandsOf(E)
    assert.ok(cmds.length > 5 && cmds.every(c => c.length <= PART_MAX), `${cmds.length} commands`)
    for (const c of cmds) assert.equal(Buffer.from(c, 'utf8').toString('utf8'), c, `offset ${k}: half a character in a part`)
    assert.deepEqual(joinedClose(cmds.map(parse)), E, `offset ${k}`)
  }
})
await test('CL4: close — its output is read back through its digest: an altered copy, or the copy of another close, stops for a human; a faithful one gives rejected and discarded', async () => {
  const out = (x = {}) => { const o = { task: 'T00', status: 'merged', commit: 'p1', rejected: [], discarded: [], issues: [], pending: [], message: 'T00 merged', ...x }; return { ...o, digest: payloadDigest(o, 'digest') } }
  for (const [name, close] of [['CL4 altered', { ...out({ rejected: [{ id: 'T00C', reason: 'r' }] }), rejected: [] }], ['CL4 other task', out({ task: 'T01' })], ['CL4 other status', out({ status: 'blocked' })], ['CL4 none', undefined]]) {
    const { res, q } = await scenario(name, { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · progress': [withProgress({ close })] }), 'run end · progress': [COK] }, AP)
    assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.human], ['awaiting-ruling', 'Progress of T00: output of close not read', true], name)
    assert.ok(res.stop_issue.context.includes('Read the commit "progress(T00): merged" on plan/p'), name)
    drained(name, q)
  }
  const { res, q } = await scenario('CL4 faithful', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · progress': [withProgress({ close: out({ rejected: [{ id: 'T00C', reason: 'plan-lint: x' }], discarded: [{ id: 'T09', reason: 'merged' }] }) })] }), 'run end · progress': [COK] }, AP)
  assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.context], ['awaiting-ruling', 'Progress of T00: tasks, amendments or decisions rejected', '[{"id":"T00C","reason":"plan-lint: x"}]'])
  assert.deepEqual(res.discarded_amendments, [{ task: 'T00', id: 'T09', reason: 'merged' }])
  drained('CL4 faithful', q)
})
await test('CL5: close — a path cited by an auto-decision that neither exists nor belongs to a task created: a human stop (the check of the 0.19 scribe, kept)', async () => {
  const { res, calls, q } = await scenario('CL5', { 'plan-reader': [planOpened(T00, T01)], ...s00({ 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · replanning': [RP_E], 'T00 · progress': [withProgress({ missing: ['src/rule-d.ts'] })] }), 'run end · progress': [COK] }, { ...AP, mode: 'auto' })
  assert.deepEqual([res.status, res.stop_issue.title], ['awaiting-ruling', 'Progress of T00: tasks, amendments or decisions rejected'])
  assert.deepEqual(JSON.parse(res.stop_issue.context), [{ id: 'src/rule-d.ts', reason: 'cited by an auto-decision: it does not exist and no task created by this close owns it' }])
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('Return in "missing" each path that does neither'))
  // 1.1.0: the files of a task the close amends count as owned (those it owns, those the amendment adds), as progress.mjs close counts them
  assert.ok(byLabel(calls, 'T00 · progress')[0].prompt.includes('or that a task created or amended by this close owns it (the owned_files of its file in the plan, those an amendment adds'))
  drained('CL5', q)
})
await test('CL6: digests — run start, start of a task in a worktree and run end refused for an altered payload run again once; the step of a working agent does not', async () => {
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [withProgress(ok(id))], [`${id} · evaluation`]: [withProgress({ verdict: 'pass' })], [`${id} · merge`]: [withProgress(MOK)], [`${id} · progress`]: [withProgress(SOK)] })
  const { res, calls, q } = await scenario('CL6', {
    'plan-reader': [{ ok: false, tasks: [], run_start_ok: false, ...ALTERED('run-start') }, planOpened(T02, { ...T00, id: 'T03', title: 'Again', file: 'plans/p/tasks/T03.md', resources: [] })],
    'T02 · start': [ALTERED('step'), COK], 'T03 · start': [COK], ...tt('T02'), ...tt('T03'), 'run end · progress': [ALTERED('run-end'), COK] }, AP)
  assert.equal(res.status, 'finished'); assert.deepEqual(res.progress_failures, [])
  for (const [l, n] of [['plan-reader', 2], ['T02 · start', 2], ['T03 · start', 1], ['run end · progress', 2]]) assert.equal(byLabel(calls, l).length, n, l)
  for (const l of ['plan-reader', 'T02 · start', 'run end · progress']) {
    const [a, b] = byLabel(calls, l)
    assert.ok(!a.prompt.startsWith(AGAIN) && b.prompt.startsWith(AGAIN), l)
    assert.deepEqual(progressOf(calls, l, 1), progressOf(calls, l, 0), `${l}: the same command`)
  }
  drained('CL6', q)
  // Altered twice: no third call; the failure goes where it went before (run not opened, progress_failures)
  const r2 = await scenario('CL6 twice', { 'plan-reader': [{ ok: false, tasks: [], run_start_ok: false, ...ALTERED('run-start') }, { ok: false, tasks: [], run_start_ok: false, ...ALTERED('run-start') }] }, AP)
  assert.equal(r2.res.status, 'error'); assert.ok(r2.res.detail.startsWith('progress: run not opened (run-start), no task started — progress: run-start: payload altered in transit'))
  drained('CL6 twice', r2.q)
  const r3 = await scenario('CL6 end', { 'plan-reader': [planOpened(T00)], ...s00(), 'run end · progress': [ALTERED('run-end'), ALTERED('run-end')] }, AP)
  assert.deepEqual(r3.res.progress_failures, [{ task: null, step: 'run-end', error: ALTERED('run-end').progress_error }])
  drained('CL6 end', r3.q)
  // The step of a working agent: display only, never run again
  const r4 = await scenario('CL6 step', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · verification': [{ ...ok(1), ...ALTERED('step') }] }), 'run end · progress': [COK] }, AP)
  assert.equal(r4.res.status, 'finished'); assert.equal(byLabel(r4.calls, 'T00 · verification').length, 1)
  assert.deepEqual(r4.res.progress_failures, [{ task: 'T00', step: 'verification', error: ALTERED('step').progress_error }])
  drained('CL6 step', r4.q)
  // A command reported as passed is never run again, whatever its message: a second close would record its issues twice,
  // a second run-start would open another run
  const r5 = await scenario('CL6 passed', { 'plan-reader': [{ ...planOpened(T00), progress_error: ALTERED('run-start').progress_error }], ...s00({ 'T00 · progress': [withProgress({ ...SOK, progress_error: ALTERED('close').progress_error })] }), 'run end · progress': [COK] }, AP)
  assert.equal(r5.res.status, 'finished'); assert.deepEqual([byLabel(r5.calls, 'plan-reader').length, byLabel(r5.calls, 'T00 · progress').length], [1, 1])
  drained('CL6 passed', r5.q)
})
await test('CL7: close, autonomous — the amendments of the decided option on a task done or running stay out of the issue close applies, and go to it as amendments not applied (scenario M with progress)', async () => {
  const rp = { major: true, entries: [], issues: [{ title: 'Z', options: [{ id: 'A', description: 'a', recommended: true, amendments: [{ id: 'T00', verification: ['x'], reason: 'r0' }, { id: 'T01', verification: ['y'], reason: 'r1' }] }] }] }
  const { res, calls, q } = await scenario('CL7', { 'plan-reader': [planOpened({ ...T00, status: 'merged' }, T01)], 'T01 · worker': [withProgress(report(1, { branch: 'task/T01', deviations: DEVIATION }))], 'T01 · verification': [withProgress(ok(2))], 'T01 · evaluation': [withProgress({ verdict: 'pass' })], 'T01 · merge': [withProgress(MOK)], 'T01 · replanning': [rp], 'T01 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, { ...AP, mode: 'auto' })
  assert.equal(res.status, 'finished')
  assert.deepEqual(res.discarded_amendments.map(a => [a.task, a.id]), [['T01', 'T00'], ['T01', 'T01']])
  const E = progressOf(calls, 'T01 · progress')[1].E
  assert.deepEqual([E.issues[0].auto, E.issues[0].options[0].amendments, E.discarded_amendments], ['A', [], [{ id: 'T00', reason: 'r0' }, { id: 'T01', reason: 'r1' }]])
  drained('CL7', q)
})
// ——— 0.20.0: rulings by reference. The pilot records the user's answers with progress.mjs rule; the plan reader that opens the
// run applies them (progress.mjs apply) before it reads the plan, in the same call; no option goes through args any more ———
const APPLY_CMD = 'node /plug/scripts/progress.mjs apply plans/p'
// The detail of a refused ruling says when an issue is open again, and when apply dropped the ruling: its output does not say which
const REOPENED = 'An issue is open again only when apply reopened it, its option invalid with the reason (refused by plan-lint or by an action, or no entry in ISSUES.json); a ruling on an unknown or already settled issue, an absent option or an option already invalid is dropped, and nothing is reopened.'
const L0 = ['plan-reader', 'T00 · worker', 'T00 · verification', 'T00 · evaluation', 'T00 · merge', 'T00 · progress', 'run end · progress']
// Outside the ~~~ blocks of an instruction: what the agent reads as instructions, not the JSON it copies to a script
const prose = prompt => prompt.replace(/~~~sh\n[\s\S]*?\n~~~/g, '')
await test('RB1: without a ruling, no agent call more than in 0.19 — the plan reader opens the run, runs apply, then plan-lint; apply writes nothing', async () => {
  const { res, calls, q } = await scenario('RB1', { 'plan-reader': [planOpened(T00)], ...s00(), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished'); assert.deepEqual(res.rulings_applied, [])
  assert.deepEqual(calls.map(c => c.opts.label), L0, 'the calls of 0.19 without a ruling')
  const lp = byLabel(calls, 'plan-reader')[0].prompt
  const at = [lp.indexOf("progress.mjs run-start plans/p <<'ORCHESTRE_DATA'"), lp.indexOf(`~~~sh\n${APPLY_CMD}\n~~~`), lp.indexOf('Then run `node /plug/scripts/plan-lint.mjs plans/p --reader')]
  assert.ok(at.every(i => i > 0) && at[0] < at[1] && at[1] < at[2], 'run-start, then apply, then plan-lint: ' + at)
  assert.ok(lp.includes('return it in "apply" exactly as printed') && lp.includes('stop there without running plan-lint: apply_ok=false'))
  assert.ok(!('rulings_applied' in progressOf(calls, 'run end · progress')[0].E), 'run-end keeps what apply noted in the run')
  drained('RB1', q)
  // Without progress, nothing to apply: no apply command
  const r = await scenario('RB1 no progress', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  assert.deepEqual(r.calls.map(c => c.opts.label), ['plan-reader', 'T00 · worker', 'T00 · verification', 'T00 · evaluation', 'T00 · merge', 'T00 · progress'])
  assert.ok(r.calls.every(c => !c.prompt.includes(' apply ')))
  drained('RB1 no progress', r.q)
  // The real progress.mjs: apply without a ruling prints its output and commits nothing
  const D = toyRepo()
  try {
    const head = D.git('rev-parse', 'HEAD').trim()
    const p = await play('RB1 real', D, { 'plan-reader': [plan({ ...T0, status: 'merged' })], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(p.calls.map(c => c.label), ['plan-reader', 'run end · progress'])
    assert.deepEqual(p.launched.slice(0, 2).map(l => [l.label, l.code]), [['plan-reader', 0], ['plan-reader', 0]])
    assert.deepEqual(JSON.parse(p.launched[1].out), NO_RULING)
    assert.equal(p.res.status, 'finished'); assert.deepEqual(p.res.progress_failures, [])
    assert.equal(D.git('rev-parse', 'HEAD').trim(), head, 'no commit')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('RB2: real progress.mjs — three rulings recorded by rule: one single agent call, the plan reader, applies them and reads the plan before the first task; one commit', async () => {
  const D = toyRepo()
  try {
    const ids = seed(D, [
      { title: 'Lint', context: 'c', human: false, options: [{ id: 'A', description: 'Lint the guard', recommended: true, amendments: [{ id: 'T01', verification: ['npm run lint'], reason: 'lint the guard' }] }, { id: 'B', description: 'Leave it' }] },
      { title: 'Docs', context: 'c', human: false, options: [{ id: 'A', description: 'Document it', recommended: true, entries: [{ type: 'debt', severity: 'minor', description: 'document the guard' }] }, { id: 'B', description: 'Leave it' }] },
      { title: 'Naming', context: 'c', human: false, options: [{ id: 'A', description: 'x' }, { id: 'B', description: 'y' }] },
    ])
    script(D, 'rule', { items: [{ issue: ids[0], option: 'A' }, { issue: ids[1], option: 'A' }, { issue: ids[2], text: 'Keep the current name' }] })
    const head = D.git('rev-parse', 'HEAD').trim()
    const { res, launched, calls } = await play('RB2', D, {
      'plan-reader': [plan({ ...T0, status: 'merged' }, T1)], 'T01 · worker': [report(1, { branch: 'task/T01' })], 'T01 · verification': [ok(1)], 'T01 · evaluation': [{ verdict: 'pass' }], 'T01 · merge': [MOK], 'T01 · progress': [SOK],
      'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.deepEqual(calls.map(c => c.label).slice(0, 2), ['plan-reader', 'T01 · worker'], 'one single call before the first task')
    const out = JSON.parse(launched[1].out)
    assert.deepEqual([launched[1].label, out.applied.map(a => a.issue), out.rejected], ['plan-reader', ids, []])
    assert.deepEqual(res.rulings_applied, [{ issue: ids[0], task: 'T00', option: 'A', text: null }, { issue: ids[1], task: 'T00', option: 'A', text: null }, { issue: ids[2], task: 'T00', option: null, text: 'Keep the current name' }])
    assert.equal(res.status, 'finished')
    assert.deepEqual(D.git('log', '--format=%s', `${head}..HEAD`).trim().split('\n').reverse(), [`progress: rulings ${ids.join(', ')}`, 'progress(T01): merged'])
    assert.ok(fs.readFileSync(join(D.root, 'plans', 'p', 'tasks', 'T01-x.md'), 'utf8').includes('  - "npm run lint"'))
    const w = calls.find(c => c.label === 'T01 · worker').prompt
    for (const x of [`${ids[0]}: option A (settled by the user)`, `${ids[2]}: Keep the current name (settled by the user)`]) assert.ok(w.includes(x), 'worker decisions: ' + x)
    assert.deepEqual(D.doc().runs[1].rulings_applied, [{ task: 'T00', title: 'Lint', option: 'A' }, { task: 'T00', title: 'Docs', option: 'A' }, { task: 'T00', title: 'Naming', option: 'free answer' }], 'kept by run-end')
    assert.deepEqual(register(D).issues.map(p => [p.id, p.status]), ids.map(id => [id, 'settled']))
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('RB3: real progress.mjs — a ruling apply refuses stops the run before any task, in awaiting-ruling, its issue open again; the other two are applied', async () => {
  const D = toyRepo()
  try {
    D.writeTask('T02', []); script(D, 'view'); D.git('add', 'plans'); D.git('commit', '-qm', 'T02')
    // Each option alone is valid (dry run); the second, after the first, makes a cycle
    const ids = seed(D, [
      { title: 'Order', context: 'c', human: false, options: [{ id: 'A', description: 'T02 after T01', amendments: [{ id: 'T02', depends_on: ['T01'], reason: 'after T01' }] }, { id: 'B', description: 'Leave it' }] },
      { title: 'Reverse', context: 'c', human: false, options: [{ id: 'A', description: 'T01 after T02', amendments: [{ id: 'T01', depends_on: ['T02'], reason: 'after T02' }] }, { id: 'B', description: 'Leave it' }] },
      { title: 'Docs', context: 'c', human: false, options: [{ id: 'A', description: 'Document it', entries: [{ type: 'debt', severity: 'minor', description: 'document the order' }] }, { id: 'B', description: 'Leave it' }] },
    ])
    assert.deepEqual(D.doc().issues.map(p => p.options[0].valid), [true, true, true], 'each option valid alone')
    script(D, 'rule', { items: [{ issue: ids[0], option: 'A' }, { issue: ids[1], option: 'A' }, { issue: ids[2], option: 'A' }] })
    const T2 = { ...T1, id: 'T02', depends_on: [], file: 'plans/p/tasks/T02-x.md' }
    const { res, launched, calls } = await play('RB3', D, { 'plan-reader': [plan(T1, T2)], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.deepEqual(calls.map(c => c.label), ['plan-reader', 'run end · progress'], 'no task started')
    assert.equal(res.status, 'awaiting-ruling'); assert.ok(!('stop_issue' in res), 'no new issue: the one ruled on is open again')
    assert.deepEqual(res.rulings_applied.map(a => a.issue), [ids[0], ids[2]])
    assert.deepEqual(res.rulings_refused.map(x => [x.issue, x.option]), [[ids[1], 'A']]); assert.match(res.rulings_refused[0].reason, /cycle/)
    assert.ok(res.detail.startsWith(`rulings refused by apply: ${ids[1]} (option A: plan-lint:`) && res.detail.endsWith(`. ${REOPENED} No task started.`), res.detail)
    const reg = register(D).issues
    assert.deepEqual(reg.map(p => [p.id, p.status, p.options[0].valid]), [[ids[0], 'settled', true], [ids[1], 'open', false], [ids[2], 'settled', true]])
    assert.match(reg[1].options[0].invalid_reason, /cycle/)
    const doc = D.doc()
    assert.deepEqual(doc.issues.map(p => [p.id, p.status]), [[ids[0], 'settled'], [ids[1], 'open'], [ids[2], 'settled']], 'run-end added no issue')
    assert.deepEqual(doc.pending_rulings, [])
    assert.deepEqual([doc.runs[1].status, doc.runs[1].rulings_applied.map(a => a.title)], ['awaiting-ruling', ['Order', 'Docs']])
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('RB4: apply failed, its copy unfaithful, or an amendment it discarded — the run stops before any task or goes on; the clerk closes the run', async () => {
  const E1 = 'progress: apply: the main checkout is on main, not on the integration branch plan/p'
  let { res, calls, q } = await scenario('RB4 failed', { 'plan-reader': [{ ...planOpened(T00), apply_ok: false, apply_error: E1 }], 'run end · progress': [COK] }, AP)
  assert.deepEqual(calls.map(c => c.opts.label), ['plan-reader', 'run end · progress'])
  assert.deepEqual([res.status, res.detail], ['error', `progress: rulings not applied (apply), no task started — ${E1}. The rulings stay recorded: the next run applies them.`])
  drained('RB4 failed', q)
  ;({ res, calls, q } = await scenario('RB4 not reported', { 'plan-reader': [{ ...planOpened(T00), apply: NO_RULING }], 'run end · progress': [COK] }, AP))
  assert.ok(res.status === 'error' && res.detail.endsWith('result not reported. The rulings stay recorded: the next run applies them.'), res.detail)
  drained('RB4 not reported', q)
  const lie = { ...NO_RULING, rejected: [] , applied: [{ issue: 'T02-1', task: 'T02', option: 'B', text: null }] }
  ;({ res, calls, q } = await scenario('RB4 unfaithful', { 'plan-reader': [{ ...planOpened(T00), apply_ok: true, apply: lie }], 'run end · progress': [COK] }, AP))
  assert.deepEqual([res.status, calls.length, res.rulings_applied], ['error', 2, []])
  assert.ok(res.detail.startsWith('progress: output of apply not read, no task started — the copy does not match its digest.'), res.detail)
  drained('RB4 unfaithful', q)
  // A copy without its lists, whatever its digest: not read either, and the workflow does not throw
  ;({ res, calls, q } = await scenario('RB4 without lists', { 'plan-reader': [{ ...planOpened(T00), apply_ok: true, apply: sealApply({ commit: null, message: 'no ruling to apply' }) }], 'run end · progress': [COK] }, AP))
  assert.deepEqual([res.status, calls.length], ['error', 2]); assert.ok(res.detail.startsWith('progress: output of apply not read'), res.detail)
  drained('RB4 without lists', q)
  // Faithful, with an amendment discarded: the run goes on; the pilot gets it in the return (task null: apply's output does not
  // give it). run-end gets an empty list: apply already noted it in the run with its task, and run-end keeps what the run holds
  const kept = sealApply({ applied: [{ issue: 'T02-1', task: 'T02', option: 'B', text: null }], rejected: [], discarded: [{ id: 'T09', reason: 'merged' }], amended: [], added_tasks: [], commit: 'a1', message: '1 ruling applied (T02-1); committed a1' })
  ;({ res, calls, q } = await scenario('RB4 discarded', { 'plan-reader': [{ ...planOpened(T00), apply_ok: true, apply: kept }], ...s00(), 'run end · progress': [COK] }, AP))
  assert.equal(res.status, 'finished'); assert.deepEqual(res.discarded_amendments, [{ task: null, id: 'T09', reason: 'merged' }])
  assert.deepEqual(res.rulings_applied, [{ issue: 'T02-1', task: 'T02', option: 'B', text: null }])
  const re = progressOf(calls, 'run end · progress')[0].E
  assert.deepEqual([re.discarded_amendments, 'rulings_applied' in re], [[], false])
  assert.ok(byLabel(calls, 'T00 · worker')[0].prompt.includes('"T02-1: option B (settled by the user)"'))
  drained('RB4 discarded', q)
  // Refused, in the copy: awaiting-ruling before any task
  const refused = sealApply({ ...kept, discarded: [], rejected: [{ issue: 'T02-2', option: null, text: 'x', reason: 'issue already settled' }] })
  ;({ res, calls, q } = await scenario('RB4 refused', { 'plan-reader': [{ ...planOpened(T00), apply_ok: true, apply: refused }], 'run end · progress': [COK] }, AP))
  assert.deepEqual([res.status, res.detail, calls.length], ['awaiting-ruling', `rulings refused by apply: T02-2 (text: issue already settled). ${REOPENED} No task started.`, 2])
  assert.equal(progressOf(calls, 'run end · progress')[0].E.status, 'awaiting-ruling')
  drained('RB4 refused', q)
})
await test('RB5: real progress.mjs, autonomous — the automatic decision reaches the register through the close (auto: <option> on the issue); no action of an option goes through the instructions of an agent', async () => {
  const D = toyRepo()
  try {
    const [A, B] = RP_E.issues[0].options
    const RP = { ...RP_E, issues: [{ ...RP_E.issues[0], options: [{ ...A, added_tasks: [{ id: 'T00C', title: 'Rule d test', phase: 0, content: taskText('T00C', ['T00'], 0) }] }, B] }] }
    const { res, launched, calls } = await play('RB5', D, {
      'plan-reader': [{ ...plan(T0), all: [{ id: 'T00', phase: 1, status: 'todo' }, { id: 'T01', phase: 1, status: 'todo' }] }], 'T00 · worker': [report(0, { deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
      'T00 · replanning': [RP], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'auto' })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.equal(res.status, 'rerun', 'T00C added to the phase')
    assert.deepEqual(res.auto_decisions.map(d => [d.title, d.option]), [['UpdateUserSchema contract', 'A']])
    // The close carries the issue whole, auto naming the option; close applies it
    const cl = calls.find(c => c.label === 'T00 · progress').prompt
    const E = progressCommands(cl).map(parse).find(x => x.cmd === 'close').E
    assert.deepEqual(E.issues.map(p => [p.title, p.auto]), [['UpdateUserSchema contract', 'A']])
    assert.ok(!('entries' in E) || E.entries.every(e => !/taken automatically/.test(e.description)), 'the decision entry is not passed apart: close writes it from auto')
    const reg = register(D).issues
    assert.deepEqual(reg.map(p => [p.title, p.status, p.ruling.option, p.ruling.author]), [['UpdateUserSchema contract', 'settled', 'A', 'auto']])
    assert.deepEqual(reg[0].options[0].amendments.map(a => a.id), ['T01'])
    assert.ok(fs.readFileSync(join(D.root, 'plans', 'p', 'tasks', 'T01-x.md'), 'utf8').includes('  - "pnpm test:rule-d"'), 'amendment applied by close')
    assert.equal(D.git('log', '-1', '--format=%s').trim(), 'progress(T00): merged')
    const files = D.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n')
    for (const f of ['plans/p/ISSUES.json', 'plans/p/HANDOFF.md', 'plans/p/tasks/T01-x.md', 'plans/p/tasks/T00C-rule-d-test.md']) assert.ok(files.includes(f), `${f} in the commit of close: ${files}`)
    // No agent reads an action of the option as an instruction: neither the scribe nor any other, and no ruling call
    assert.ok(calls.every(c => !c.label.startsWith('ruling ')))
    for (const c of calls) for (const x of ['pnpm test:rule-d', 'document the contract', 'T00C', 'New tasks: create them', 'Amendments, for tasks not yet started']) assert.ok(!prose(c.prompt).includes(x), `${c.label}: ${x}`)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— 0.20.0, fixes before the release (T20D): the whole close, an auto-decision close rejects, a dependency close adds ———
// The lines under "## <id>" of HANDOFF.md, without their "- "
const section = (D, id) => {
  const ls = fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8').split('\n'), h = ls.indexOf(`## ${id}`), out = []
  for (let i = h + 1; h >= 0 && i < ls.length && !ls[i].startsWith('## '); i++) if (ls[i].startsWith('- ')) out.push(ls[i].slice(2))
  return out
}
// T00 alone in the phase's tasks; T01, of the same phase, only in "all": amendable, never started in the run
const onlyT0 = () => ({ ...plan(T0), all: [{ id: 'T00', phase: 1, status: 'todo' }, { id: 'T01', phase: 1, status: 'todo' }] })
const closeOf = launched => JSON.parse(launched.filter(l => l.label === 'T00 · progress').pop().out)
await test('CL8: real progress.mjs, autonomous — one close of T00 carries an added task, an amendment, a review, a rejected attempt, an unverifiable criterion, a flaky test and an automatic decision: one commit, each line of HANDOFF.md once', async () => {
  const D = toyRepo()
  try {
    const GAP = '[test] the guard of rule (d) has no test', UV = 'rule (d) in a worktree: not provable from the main checkout', FLAKY = 'journal.spec.ts:53'
    const R = { type: 'review', description: '.env.example: add MR_MAX' }
    const AUTO = { title: 'UpdateUserSchema contract', context: 'isSuperAdmin optional', options: [
      { id: 'A', description: 'Keep optional and test rule (d)', recommended: true, entries: [{ type: 'debt', severity: 'minor', description: 'document the contract' }], amendments: [{ id: 'T01', verification: ['pnpm test:rule-d'], reason: 'security rule without a test' }] },
      { id: 'B', description: 'Make the field required', recommended: false }] }
    const RP = { major: true, entries: [{ type: 'deviation', severity: 'major', description: 'contract widened' }], added_tasks: [{ id: 'T00C', title: 'Rule d test', phase: 1, content: taskText('T00C', ['T00']) }], issues: [AUTO], reviews: [{ deviation: R.description, review: R.description }] }
    const P = join(D.root, 'plans', 'p'), head = D.git('rev-parse', 'HEAD').trim()
    const { res, launched, calls } = await play('CL8', D, {
      'plan-reader': [onlyT0()], 'T00 · worker': [report(0, { deviations: [...DEVIATION, R] })], 'T00 · verification': [ok(1), { ...ok(2), flaky: [FLAKY] }],
      'T00 · evaluation': [{ verdict: 'fail', gaps: [GAP] }, { verdict: 'pass', unverifiable: [UV] }], 'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · replanning': [RP],
      // The scribe (findings, a flaky test) files a finding in DISCOVERY.md, then runs close
      'T00 · progress': [{ before: () => fs.appendFileSync(join(P, 'DISCOVERY.md'), '- routes prewarmed 1\n'), answer: SOK }], 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'auto' })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.deepEqual([res.status, res.progress_failures, 'stop_issue' in res], ['rerun', [], false], 'T00C added to the phase, nothing rejected')
    assert.ok(!calls.some(c => c.label.startsWith('T00C ')), 'a task added during a run does not start in it')
    // One close, by the scribe: every piece of it in the input
    const E = progressCommands(calls.find(c => c.label === 'T00 · progress').prompt).map(parse).find(x => x.cmd === 'close').E
    assert.deepEqual([E.rejections, E.unverifiable, E.flaky, E.reviews, E.added_tasks.map(x => x.id), E.issues.map(p => [p.title, p.auto])], [[{ attempt: 1, by: 'evaluation', gaps: [GAP] }], [UV], [FLAKY], [R.description], ['T00C'], [[AUTO.title, 'A']]])
    assert.deepEqual(closeOf(launched).rejected, [])
    // A single commit on the integration branch, with the added task, the amended task, HANDOFF.md and DISCOVERY.md
    assert.deepEqual(D.git('log', '--format=%s', `${head}..HEAD`).trim().split('\n'), ['progress(T00): merged'])
    const files = D.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n')
    for (const f of ['plans/p/tasks/T00C-rule-d-test.md', 'plans/p/tasks/T01-x.md', 'plans/p/HANDOFF.md', 'plans/p/DISCOVERY.md', 'plans/p/ISSUES.json']) assert.ok(files.includes(f), `${f} in the commit of close: ${files}`)
    assert.ok(fs.readFileSync(join(P, 'tasks', 'T01-x.md'), 'utf8').includes('  - "pnpm test:rule-d"'))
    // Each line of the close once, in the order of close, the decision line and the review line included
    assert.deepEqual(section(D, 'T00'), [
      'deviation · major · contract widened',
      'review · major · .env.example: add MR_MAX',
      `rejection · minor · attempt 1, evaluation: ${GAP}`,
      `blind-spot · minor · criterion unverifiable in the context of the task: ${UV}`,
      `debt · minor · flaky test, passed on the second run: ${FLAKY}`,
      'decision · major · UpdateUserSchema contract: option A taken automatically (autonomous mode) — Keep optional and test rule (d)',
      'debt · minor · document the contract',
      'amendment · major · T01: security rule without a test',
    ])
    assert.deepEqual(register(D).issues.map(p => [p.title, p.status, p.ruling && p.ruling.author]), [[AUTO.title, 'settled', 'auto']])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('CL9: real progress.mjs, autonomous — the decided option cites for T01 a file that neither exists nor belongs to T01 or to a task the close creates: close rejects the decision by itself, the issue stays open, a human stop', async () => {
  const D = toyRepo()
  try {
    const MISSING = 'src/schema/user.ts'
    // A cited path counts only when its first folder exists in the checkout: an empty one, which git does not see
    fs.mkdirSync(join(D.root, 'src'), { recursive: true })
    const AUTO = { title: 'Schema owner', context: 'c', options: [
      { id: 'A', description: 'T01 owns the schema', recommended: true, entries: [{ type: 'debt', severity: 'minor', description: 'document the schema' }], amendments: [{ id: 'T01', verification: ['pnpm test:schema', '`' + MISSING + '` is read by the schema test'], reason: 'cites the schema' }] },
      { id: 'B', description: 'Leave it', recommended: false }] }
    const P = join(D.root, 'plans', 'p'), t01 = fs.readFileSync(join(P, 'tasks', 'T01-x.md'), 'utf8'), head = D.git('rev-parse', 'HEAD').trim()
    // The clerk (no finding) reports no "missing": the check of the agent was skipped, close's own check holds
    const { res, launched } = await play('CL9', D, {
      'plan-reader': [onlyT0()], 'T00 · worker': [report(0, { findings: [], deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
      'T00 · replanning': [{ major: true, entries: [], issues: [AUTO] }], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'auto' })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    const reason = `inconsistent auto-decision on issue "${AUTO.title}", option A: ${MISSING} does not exist and no task creates it`
    // The rejected item names its issue (0.21.0): its id and its title
    const rej = { id: MISSING, issue: 'T00-1', title: AUTO.title, reason }
    assert.deepEqual(closeOf(launched).rejected, [rej])
    assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.human, JSON.parse(res.stop_issue.context)], ['awaiting-ruling', 'Progress of T00: tasks, amendments or decisions rejected', true, [rej]])
    // The decision is not taken (0.21.0): neither the return nor progress.json after run-end counts it; its issue is open in
    // progress.json, in ISSUES.json (below) and in open_issues, with its options
    assert.deepEqual(res.auto_decisions, [], 'the rejected decision is not in the return')
    assert.deepEqual(D.doc().auto_decisions, [], 'run-end did not count the rejected decision again')
    assert.deepEqual(D.doc().issues.filter(p => p.title === AUTO.title).map(p => [p.id, p.status, p.chosen_option]), [['T00-1', 'open', null]])
    assert.deepEqual(res.open_issues.map(p => [p.title, p.options.map(o => o.id)]), [[AUTO.title, ['A', 'B']]])
    // Nothing of the option is written: T01 as it was, no decision nor entry of the option; the needs-human entry instead
    assert.equal(fs.readFileSync(join(P, 'tasks', 'T01-x.md'), 'utf8'), t01)
    assert.deepEqual(section(D, 'T00'), [`needs-human · major · inconsistent auto-decision: ${MISSING} does not exist and no task creates it`])
    assert.deepEqual(register(D).issues.map(p => [p.title, p.status, p.ruling]), [[AUTO.title, 'open', null]])
    assert.deepEqual(D.git('log', '--format=%s', `${head}..HEAD`).trim().split('\n'), ['progress(T00): merged'])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('CL9B: real progress.mjs, autonomous — the decided option amends T01 to add an owned file that does not exist yet (V09 of plan v1): the files of the amended task count as owned, close accepts the decision and writes the amendment', async () => {
  const D = toyRepo()
  try {
    const FILE = 'src/schema/user.ts'
    fs.mkdirSync(join(D.root, 'src'), { recursive: true })
    const AUTO = { title: 'Schema owner', context: 'c', options: [
      { id: 'A', description: 'T01 owns the schema', recommended: true, amendments: [{ id: 'T01', owned_files: [FILE], verification: ['`' + FILE + '` is read by the schema test'], reason: 'owns the schema' }] },
      { id: 'B', description: 'Leave it', recommended: false }] }
    const P = join(D.root, 'plans', 'p')
    const { launched } = await play('CL9B', D, {
      'plan-reader': [onlyT0()], 'T00 · worker': [report(0, { findings: [], deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
      'T00 · replanning': [{ major: true, entries: [], issues: [AUTO] }], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'auto' })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.deepEqual(closeOf(launched).rejected, [])
    assert.ok(fs.readFileSync(join(P, 'tasks', 'T01-x.md'), 'utf8').includes(FILE), 'the amendment is written in the task')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('CL9C: real progress.mjs, autonomous — the other option amends T01 to own the file the decided one cites: it does not count, the decision is refused and T01 is unchanged', async () => {
  const D = toyRepo()
  try {
    const FILE = 'src/schema/user.ts', P = join(D.root, 'plans', 'p'), t01 = fs.readFileSync(join(P, 'tasks', 'T01-x.md'), 'utf8')
    fs.mkdirSync(join(D.root, 'src'), { recursive: true })
    const AUTO = { title: 'Schema owner', context: 'c', options: [
      { id: 'A', description: 'T01 checks the schema', recommended: true, amendments: [{ id: 'T01', verification: ['`' + FILE + '` is read by the schema test'], reason: 'checks the schema' }] },
      { id: 'B', description: 'T01 owns the schema', recommended: false, amendments: [{ id: 'T01', owned_files: [FILE], reason: 'owns the schema' }] }] }
    const { launched } = await play('CL9C', D, {
      'plan-reader': [onlyT0()], 'T00 · worker': [report(0, { findings: [], deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
      'T00 · replanning': [{ major: true, entries: [], issues: [AUTO] }], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'auto' })
    assert.deepEqual(closeOf(launched).rejected.map(x => x.id), [FILE])
    assert.equal(fs.readFileSync(join(P, 'tasks', 'T01-x.md'), 'utf8'), t01)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('CL11: real progress.mjs, autonomous — the close of CL8 refused twice: its context lists every HANDOFF line the accepted close writes; the automatic decision is not taken, its issue open in open_issues and progress.json', async () => {
  const GAP = 'the guard of rule (d) has no test', UV = 'rule (d) in a worktree: not provable from the main checkout', FLAKY = 'journal.spec.ts:53'
  const R = { type: 'review', description: '.env.example: add MR_MAX' }
  const AUTO = { title: 'UpdateUserSchema contract', context: 'isSuperAdmin optional', options: [
    { id: 'A', description: 'Keep optional and test rule (d)', recommended: true, entries: [{ type: 'debt', severity: 'minor', description: 'document the contract' }], amendments: [{ id: 'T01', verification: ['pnpm test:rule-d'], reason: 'security rule without a test' }] },
    { id: 'B', description: 'Make the field required', recommended: false }] }
  const RP = { major: true, entries: [{ type: 'deviation', severity: 'major', description: 'contract widened' }], issues: [AUTO], reviews: [{ deviation: R.description, review: R.description }] }
  const alter = c => c.replace('\nstatus merged\n', '\nstatus failed\n')
  const run = async (name, progress) => {
    const D = toyRepo()
    const out = await play(name, D, {
      'plan-reader': [onlyT0()], 'T00 · worker': [report(0, { deviations: [...DEVIATION, R] })], 'T00 · verification': [ok(1), { ...ok(2), flaky: [FLAKY] }],
      'T00 · evaluation': [{ verdict: 'fail', gaps: [GAP] }, { verdict: 'pass', unverifiable: [UV] }], 'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · replanning': [RP],
      'T00 · progress': progress, 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'auto' })
    return { D, ...out }
  }
  const A = await run('CL11 accepted', [SOK]), B = await run('CL11 refused', [{ tamper: alter, answer: SOK }, { tamper: alter, answer: SOK }])
  try {
    const written = section(A.D, 'T00')
    assert.equal(A.res.status, 'finished')
    assert.ok(written.length >= 8 && written.some(l => l.startsWith('decision · major · UpdateUserSchema contract: option A taken automatically')), `the accepted close: ${written}`)
    assert.deepEqual(A.res.auto_decisions.map(d => d.title), [AUTO.title])
    // Refused twice: nothing written, a human stop whose context lists each line of the accepted close
    assert.deepEqual([B.res.status, B.res.stop_issue.title, section(B.D, 'T00')], ['awaiting-ruling', 'Progress of T00 not committed', []])
    const [head, tail] = B.res.stop_issue.context.split(' Automatic decisions not taken, their issues back in open_issues: ')
    const lost = JSON.parse(head.slice(head.indexOf('HANDOFF entries not written: ') + 'HANDOFF entries not written: '.length)), undecided = JSON.parse(tail)
    for (const l of written) assert.ok([...lost, ...undecided].includes(l), `a line of the accepted close missing from the context of the refused one: ${l}`)
    // The decision line and the actions of its option apart: they are not to be written, the issue is open again
    assert.deepEqual(undecided, written.filter(l => !lost.includes(l)))
    assert.ok(undecided[0].startsWith('decision · major · UpdateUserSchema contract: option A'), undecided[0])
    // Not taken: neither the return nor progress.json after run-end lists it; its issue open, in open_issues with its options
    assert.deepEqual(B.res.auto_decisions, [], 'the decision of a refused close is not in the return')
    assert.deepEqual(B.D.doc().auto_decisions, [], 'run-end did not record the decision of a refused close')
    assert.deepEqual(B.res.open_issues.map(p => [p.title, p.options.map(o => [o.id, (o.entries || []).length])]), [[AUTO.title, [['A', 1], ['B', 0]]]])
    const p = B.D.doc().issues.find(x => x.title === AUTO.title)
    assert.deepEqual([p.status, p.options.map(o => o.valid)], ['open', [false, false]], 'open, its options invalid: no ISSUES.json entry')
  } finally { for (const x of [A, B]) fs.rmSync(x.D.root, { recursive: true, force: true }) }
  // A task that fails (its fix without an answer): the blocker line too
  const failing = async (name, progress) => {
    const D = toyRepo()
    const out = await play(name, D, { 'plan-reader': [onlyT0()], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'fail', gaps: ['M1'] }], 'T00 · fix 1': [null],
      'T00 · replanning': [NOTHING], 'T00 · progress': progress, 'run end · progress': [{ commit: '', detail: '' }] })
    return { D, ...out }
  }
  const toBlocked = c => c.replace('\nstatus failed\n', '\nstatus blocked\n')
  const FA = await failing('CL11 failed, accepted', [SOK]), FB = await failing('CL11 failed, refused', [{ tamper: toBlocked, answer: SOK }, { tamper: toBlocked, answer: SOK }])
  try {
    const written = section(FA.D, 'T00'), ctx = FB.res.stop_issue.context
    assert.ok(written.includes('blocker · major · fix without an answer (usage limit or API error)'), `the accepted close: ${written}`)
    assert.deepEqual([FB.res.stop_issue.title, section(FB.D, 'T00')], ['Progress of T00 not committed', []])
    const lost = JSON.parse(ctx.slice(ctx.indexOf('HANDOFF entries not written: ') + 'HANDOFF entries not written: '.length))
    assert.deepEqual(lost, written, 'the context of the refused close lists the lines of the accepted one, in its order')
  } finally { for (const x of [FA, FB]) fs.rmSync(x.D.root, { recursive: true, force: true }) }
})
await test('CL10: real progress.mjs — the replanner adds a task that shares files with a task of its phase, without a dependency: close gives it a depends_on and its HANDOFF line, rejects nothing; no stop, and the task does not start in this run', async () => {
  const D = toyRepo()
  try {
    const content = taskText('T00D', ['T00']).replace('src/T00D/**', 'src/T01/**')
    const RP = { major: false, entries: [], issues: [], added_tasks: [{ id: 'T00D', title: 'Shares T01', phase: 1, content }] }
    const { res, launched, calls } = await play('CL10', D, {
      'plan-reader': [onlyT0()], 'T00 · worker': [report(0, { findings: [], deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK],
      'T00 · replanning': [RP], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.deepEqual(closeOf(launched).rejected, [], 'nothing rejected: the overlap is settled by a dependency')
    assert.deepEqual([res.status, 'stop_issue' in res, res.added_tasks.map(x => x.id)], ['rerun', false, ['T00D']])
    assert.ok(!calls.some(c => c.label.startsWith('T00D ')), 'the added task does not start in this run')
    assert.match(fs.readFileSync(join(D.root, 'plans', 'p', 'tasks', 'T00D-shares-t01.md'), 'utf8'), /^depends_on: \[T00, T01\]$/m)
    assert.deepEqual(section(D, 'T00'), ['amendment · minor · T00D: depends on T01, added automatically: the two tasks of phase 1 share src/T01/**'])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})

// ——— 0.21.0: answering during the run. close gives an open issue that is not human a deadline and the tasks it holds (waits); a held
// task, once ready, waits for the ruling (progress.mjs wait, by the clerk), then starts, after an apply when it was ruled ———
const sealWait = o => ({ ...o, digest: payloadDigest(o, 'digest') })
const waitAnswer = (task, x = {}) => withProgress({ wait: sealWait({ task, settled: [], released: [], timeout: [], again: false, ...x }) })
// The output of close, faithful to the input of its instruction, with its waits and pending
const closeWith = (x = {}) => prompt => { const E = closeIn(prompt), o = { task: E.task, status: E.status, commit: 'p1', rejected: [], discarded: [], issues: [], pending: [], waits: [], message: `${E.task} ${E.status}`, ...x }; return withProgress({ close: { ...o, digest: payloadDigest(o, 'digest') } }) }
const applyAnswer = (x = {}) => withProgress({ apply: sealApply({ applied: [], rejected: [], discarded: [], amended: [], added_tasks: [], commit: 'a1', message: 'applied', ...x }) })
const HOLD = { issue: 'T00-1', until: '2026-11-18T10:15:00.000Z', holds: ['T01'] }
const RULED = { issue: 'T00-1', task: 'T00', option: 'A', text: null }
const W0 = { ...T00, resources: [] }, W1 = { ...T01, resources: [] }, W2 = { ...W1, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md' }, W3 = { ...W1, id: 'T03', title: 'Third', file: 'plans/p/tasks/T03.md' }
const flow = (id, extra = {}) => ({ [`${id} · worker`]: [withProgress(report(id, { branch: `task/${id}` }))], [`${id} · verification`]: [withProgress(ok(id))], [`${id} · evaluation`]: [withProgress({ verdict: 'pass' })], [`${id} · merge`]: [withProgress(MOK)], [`${id} · progress`]: [withProgress(SOK)], ...extra })
const stepOf = (calls, label) => progressOf(calls, label)[0].E
const labels = calls => calls.map(c => c.opts.label)
await test('WA1: a ruling in time — the held task waits (clerk, outside the exclusive queue) while another task runs in the main checkout; apply waits for that task, then the amendment is in the held task before its worker', async () => {
  const seen = deferred(), over = deferred(), order = []
  const { res, calls, q } = await scenario('WA1', {
    'plan-reader': [planOpened(W0, W1, W2, W3)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }),
    'T01 · wait': [async () => { await seen.promise; setTimeout(() => over.resolve(), 0); return waitAnswer('T01', { settled: ['T00-1'] }) }],
    ...flow('T02', { 'T02 · worker': [() => { order.push('T02 worker'); seen.resolve(); return withProgress(report(2, { branch: 'task/T02' })) }], 'T02 · progress': [async () => { await over.promise; order.push('T02 closed'); return withProgress(SOK) }] }),
    'rulings · apply': [() => { order.push('apply'); return applyAnswer({ applied: [RULED], amended: [{ id: 'T01', verification: ['pnpm test:rule'], depends_on: ['T03'] }] }) }],
    ...flow('T03', { 'T03 · worker': [() => { order.push('T03 worker'); return withProgress(report(3, { branch: 'task/T03' })) }] }),
    ...flow('T01', { 'T01 · worker': [() => { order.push('T01 worker'); return withProgress(report(1, { branch: 'task/T01' })) }] }),
    'run end · progress': [COK] }, { ...AP, parallelism: 1 })
  // T02 ran in the main checkout while T01 waited; the ruling came in, apply waited for the end of T02 (the lock of the main checkout)
  assert.deepEqual(order, ['T02 worker', 'T02 closed', 'apply', 'T03 worker', 'T01 worker'])
  assert.ok(idx(calls, 'T01 · wait') < idx(calls, 'T02 · worker') && byLabel(calls, 'T02 · worker')[0].opts.agentType === 'orchestre:worker', 'T02 started in the main checkout during the wait')
  const w = byLabel(calls, 'T01 · wait')[0]
  assert.deepEqual([w.opts.agentType, w.opts.model, progressOf(calls, 'T01 · wait')[0].cmd, progressOf(calls, 'T01 · wait')[0].E], ['orchestre:clerk', 'haiku', 'wait', { task: 'T01', issues: ['T00-1'] }])
  const a = byLabel(calls, 'rulings · apply')[0]
  assert.deepEqual([a.opts.agentType, applyCmdIn(a.prompt)], ['orchestre:clerk', APPLY_CMD])
  assert.ok(a.prompt.includes('1. `git switch plan/p`'), 'apply on the integration branch')
  // The verification and the dependency added: T01 after T03, its verifier runs the new command, its worker reads the ruling
  assert.ok(byLabel(calls, 'T01 · verification')[0].prompt.includes('pnpm test:rule'))
  assert.ok(byLabel(calls, 'T01 · worker')[0].prompt.includes('"T00-1: option A (settled by the user)"'))
  assert.ok(!('without' in stepOf(calls, 'T01 · worker')), 'ruled: T01 starts with it, not without it')
  assert.deepEqual([res.status, res.rulings_applied, res.open_issues], ['finished', [RULED], []])
  drained('WA1', q)
})
await test('WA2: the deadline passes — the task starts without the ruling (step "without"); a ruling applied while it runs is late: not in its verification, an amendment not applied at its close', async () => {
  const applied = deferred()
  const LATE = { id: 'T01', verification: ['pnpm test:late'], depends_on: [] }
  const { res, calls, q } = await scenario('WA2', {
    'plan-reader': [planOpened(W0, W1, W2)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }),
    'T01 · wait': [waitAnswer('T01', { timeout: ['T00-1'] })],
    ...iso('T02', { 'T02 · progress': [closeWith({ pending: ['T00-1'] })] }),
    'rulings · apply': [() => { setTimeout(() => applied.resolve(), 0); return applyAnswer({ applied: [RULED], amended: [LATE] }) }],
    ...iso('T01', { 'T01 · worker': [async () => { await applied.promise; return report(1, { branch: 'task/T01', path: '/wt/T01' }) }] }),
    'run end · progress': [COK] }, AP)
  assert.deepEqual(stepOf(calls, 'T01 · start'), { task: 'T01', step: 'worker', isolated: true, model: 'opus', without: ['T00-1'] })
  assert.ok(idx(calls, 'rulings · apply') > idx(calls, 'T02 · progress') && idx(calls, 'rulings · apply') < idx(calls, 'T01 · verification'), 'apply at the close of T02, while T01 runs')
  assert.ok(!byLabel(calls, 'T01 · verification')[0].prompt.includes('pnpm test:late'), 'not in the verification of a task already started')
  const E = closeIn(byLabel(calls, 'T01 · progress')[0].prompt)
  assert.equal(E.discarded_amendments.length, 1)
  assert.match(E.discarded_amendments[0].reason, /^ruled during the run after T01 started \(T00-1\): pnpm test:late$/)
  assert.deepEqual(res.discarded_amendments.map(d => [d.task, d.id]), [['T01', 'T01']])
  assert.equal(res.status, 'finished')
  drained('WA2', q)
})
await test('WA3: Decide later (release) — the task starts without waiting more, without the ruling, and no apply; an answer after a wait without an answer goes on', async () => {
  const { res, calls, q } = await scenario('WA3', {
    'plan-reader': [planOpened(W0, W1)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }),
    'T01 · wait': [null, waitAnswer('T01', { again: true }), waitAnswer('T01', { released: ['T00-1'] })], ...flow('T01'), 'run end · progress': [COK] }, AP)
  assert.deepEqual(stepOf(calls, 'T01 · worker').without, ['T00-1'])
  assert.deepEqual([byLabel(calls, 'T01 · wait').length, idx(calls, 'rulings · apply'), res.status, res.progress_failures.length], [3, -1, 'finished', 0], 'a wait cut short (again) goes on in a new call')
  drained('WA3', q)
  // A copy of the output of wait that does not match its digest: the task starts without its rulings, as in 0.20, and no apply
  const lie = { ...waitAnswer('T01').wait, settled: ['T00-1'] }
  const r = await scenario('WA3 unfaithful', { 'plan-reader': [planOpened(W0, W1)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }), 'T01 · wait': [withProgress({ wait: lie })], ...flow('T01'), 'run end · progress': [COK] }, AP)
  assert.deepEqual([stepOf(r.calls, 'T01 · worker').without, idx(r.calls, 'rulings · apply'), r.res.status], [['T00-1'], -1, 'finished'])
  assert.ok(r.logs.some(m => m.startsWith('T01: wait failed (output of wait not read, the copy does not match its digest)')), JSON.stringify(r.logs))
  drained('WA3 unfaithful', r.q)
})
await test('WA4: a wait without an answer twice trips the circuit breaker — error, the held task does not start', async () => {
  const { res, calls, logs, q } = await scenario('WA4', {
    'plan-reader': [planOpened(W0, W1)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }),
    'T01 · wait': [null, null], 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'error')
  assert.ok(res.detail.startsWith(`${SILENT} (T01 · wait, T01 · wait).`), res.detail)
  assert.deepEqual([res.not_started, idx(calls, 'T01 · worker'), idx(calls, 'T01 · start')], [['T01'], -1, -1])
  // The breaker is not a failed wait: the task does not start, and the log does not say it starts without its rulings
  assert.ok(!logs.some(m => m.startsWith('T01: wait failed')), JSON.stringify(logs))
  drained('WA4', q)
})
await test('WA5: a copy of the output of close that does not match its digest triggers neither wait nor apply: a stop for a human', async () => {
  const tampered = prompt => { const x = closeWith({ issues: ['T00-1'], waits: [HOLD], pending: ['T00-1'] })(prompt); return { ...x, close: { ...x.close, pending: [] } } }
  const { res, calls, q } = await scenario('WA5', { 'plan-reader': [planOpened(W0, W1)], ...s00({ 'T00 · progress': [tampered] }), 'run end · progress': [COK] }, AP)
  assert.deepEqual([res.status, res.stop_issue.title], ['awaiting-ruling', 'Progress of T00: output of close not read'])
  assert.ok(!calls.some(c => / · wait$/.test(c.opts.label) || c.opts.label === 'rulings · apply'))
  assert.deepEqual(res.not_started, ['T01'])
  drained('WA5', q)
})
await test('WA6: a pending ruling at a close is applied at once; a dependency on a task apply creates in this run postpones the task to the next run; a refused ruling, a failed apply or an output not read stop the run', async () => {
  const added = { applied: [RULED], added_tasks: [{ id: 'T00D', title: 'Prerequisite', phase: 1 }], amended: [{ id: 'T01', verification: [], depends_on: ['T00D'] }] }
  let { res, calls, q } = await scenario('WA6', { 'plan-reader': [planOpened(W0, W1)], ...s00({ 'T00 · progress': [closeWith({ pending: ['T00-1'] })] }), 'rulings · apply': [applyAnswer(added)], 'run end · progress': [COK] }, AP)
  assert.equal(idx(calls, 'rulings · apply'), idx(calls, 'T00 · progress') + 1)
  assert.deepEqual([res.status, res.deferred, res.not_started, res.added_tasks.map(x => x.id), idx(calls, 'T01 · worker')], ['rerun', ['T01'], [], ['T00D'], -1])
  drained('WA6', q)
  const stops = [
    ['refused', applyAnswer({ rejected: [{ issue: 'T00-1', option: 'A', text: null, reason: 'plan-lint: x' }] }), 'Rulings refused by apply during the run', `rulings refused by apply: T00-1 (option A: plan-lint: x). ${REOPENED}`],
    ['failed', { progress_ok: false, progress_error: 'progress: apply: not on plan/p' }, 'Rulings not applied during the run', 'progress.mjs apply failed: progress: apply: not on plan/p. Nothing of it is written; the rulings stay recorded: the next run applies them.'],
    ['unread', withProgress({ apply: { ...applyAnswer(added).apply, applied: [] } }), 'Rulings applied during the run: output of apply not read', null],
  ]
  for (const [name, answer, title, context] of stops) {
    ;({ res, calls, q } = await scenario(`WA6 ${name}`, { 'plan-reader': [planOpened(W0, W1)], ...s00({ 'T00 · progress': [closeWith({ pending: ['T00-1'] })] }), 'rulings · apply': [answer], 'run end · progress': [COK] }, AP))
    assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.task, res.stop_issue.human, idx(calls, 'T01 · worker')], ['awaiting-ruling', title, 'T00', true, -1], name)
    if (context) assert.equal(res.stop_issue.context, context, name)
    drained(`WA6 ${name}`, q)
  }
})
await test('WA10: the ruling arrives while the task waits, through the close of a task in parallel: one apply only; the wait ends settled and the task starts with the amendment', async () => {
  const applied = deferred()
  const { res, calls, q } = await scenario('WA10', {
    'plan-reader': [planOpened(W0, W1, W2)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }),
    'T01 · wait': [async () => { await applied.promise; return waitAnswer('T01', { settled: ['T00-1'] }) }],
    ...iso('T02', { 'T02 · progress': [closeWith({ pending: ['T00-1'] })] }),
    'rulings · apply': [() => { setTimeout(() => applied.resolve(), 0); return applyAnswer({ applied: [RULED], amended: [{ id: 'T01', verification: ['pnpm test:w10'], depends_on: [] }] }) }],
    ...flow('T01'), 'run end · progress': [COK] }, AP)
  assert.deepEqual([byLabel(calls, 'rulings · apply').length, idx(calls, 'T01 · wait') < idx(calls, 'rulings · apply'), idx(calls, 'rulings · apply') < idx(calls, 'T01 · worker')], [1, true, true])
  assert.ok(byLabel(calls, 'T01 · verification')[0].prompt.includes('pnpm test:w10'))
  assert.ok(!('without' in stepOf(calls, 'T01 · worker')))
  assert.deepEqual([res.status, res.rulings_applied], ['finished', [RULED]])
  drained('WA10', q)
})
await test('WA11: a held task waits only once its dependencies are done; a ruling applied before its wait settles it: the task starts with the amendment, without a wait', async () => {
  const D2 = { ...W2, depends_on: ['T01'] }
  const { res, calls, q } = await scenario('WA11', {
    'plan-reader': [planOpened(W0, W1, D2)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [{ ...HOLD, holds: ['T02'] }] })] }),
    ...flow('T01', { 'T01 · progress': [closeWith({ pending: ['T00-1'] })] }),
    'rulings · apply': [applyAnswer({ applied: [RULED], amended: [{ id: 'T02', verification: ['pnpm test:w11'], depends_on: [] }] })],
    ...flow('T02'), 'run end · progress': [COK] }, { ...AP, parallelism: 1 })
  // No wait while T01 runs (a dependency of T02), nor after the apply that settled its issue
  assert.equal(idx(calls, 'T02 · wait'), -1)
  assert.ok(idx(calls, 'T01 · progress') < idx(calls, 'rulings · apply') && idx(calls, 'rulings · apply') < idx(calls, 'T02 · worker'))
  assert.ok(byLabel(calls, 'T02 · verification')[0].prompt.includes('pnpm test:w11'))
  assert.ok(!('without' in stepOf(calls, 'T02 · worker')))
  assert.deepEqual([res.status, res.rulings_applied], ['finished', [RULED]])
  drained('WA11', q)
})
await test('WA12: a task does not start while its wait runs, even when another task ends meanwhile', async () => {
  const closed = deferred()
  const { res, calls, q } = await scenario('WA12', {
    'plan-reader': [planOpened(W0, W1, W2)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }),
    'T01 · wait': [async () => { await closed.promise; return waitAnswer('T01', { released: ['T00-1'] }) }],
    ...iso('T02', { 'T02 · progress': [() => { setTimeout(() => closed.resolve(), 0); return withProgress(SOK) }] }),
    ...flow('T01'), 'run end · progress': [COK] }, AP)
  assert.ok(idx(calls, 'T02 · progress') < idx(calls, 'T01 · worker'))
  assert.deepEqual(stepOf(calls, 'T01 · worker').without, ['T00-1'], 'T01 started after its wait, without the released ruling')
  assert.equal(res.status, 'finished')
  drained('WA12', q)
})
await test('WA13: the circuit breaker trips while apply runs: the run waits for the apply in flight before its end; an apply cut by the breaker is no human stop', async () => {
  // T01 (a worktree) fails while apply runs: its fix and its replanner do not answer, the breaker trips and T01 ends without a
  // close; apply, in flight, answers after
  const order = [], asked = deferred(), gone = deferred()
  const t01 = (go, fix, replanning) => ({ 'T01 · start': [COK], 'T01 · worker': [async () => { await go.promise; return report(1, { branch: 'task/T01', path: '/wt/T01' }) }],
    'T01 · verification': [withProgress(ok(1))], 'T01 · evaluation': [withProgress({ verdict: 'fail', gaps: ['M1'] })], 'T01 · fix 1': [fix], 'T01 · replanning': [replanning] })
  const r = await scenario('WA13', {
    'plan-reader': [planOpened(W0, W1, W2)], ...s00(),
    ...iso('T02', { 'T02 · progress': [closeWith({ pending: ['T00-1'] })] }),
    'rulings · apply': [async () => { asked.resolve(); await gone.promise; order.push('apply'); return applyAnswer({ applied: [RULED] }) }],
    ...t01(asked, null, () => { setTimeout(() => gone.resolve(), 10); return null }),
    'run end · progress': [() => { order.push('run end'); return COK }] }, AP)
  assert.deepEqual([r.res.status, order, r.res.rulings_applied], ['error', ['apply', 'run end'], [RULED]])
  drained('WA13', r.q)
  // The breaker trips on apply itself (a second silence in a row, after the fix of T01): the run ends on the breaker, without a
  // stop for a human
  const silenced = deferred(), asked2 = deferred()
  const s = await scenario('WA13 apply', {
    'plan-reader': [planOpened(W0, W1, W2)], ...s00(),
    ...iso('T02', { 'T02 · progress': [closeWith({ pending: ['T00-1'] })] }),
    'rulings · apply': [async () => { asked2.resolve(); await silenced.promise; return null }],
    ...t01(asked2, () => { setTimeout(() => silenced.resolve(), 0); return null }, async () => { await new Promise(x => setTimeout(x, 20)); return NOTHING }),
    'run end · progress': [COK] }, AP)
  assert.deepEqual([s.res.status, s.res.stop_issue], ['error', undefined])
  assert.ok(s.res.detail.startsWith(SILENT), s.res.detail)
  drained('WA13 apply', s.q)
})
await test('WA14: the stop of a refused ruling names the task that first asked for the apply', async () => {
  const seen = deferred(), over = deferred()
  const { res, q } = await scenario('WA14', {
    'plan-reader': [planOpened(W0, W1, W2)], ...s00({ 'T00 · progress': [closeWith({ issues: ['T00-1'], waits: [HOLD] })] }),
    'T01 · wait': [async () => { await seen.promise; setTimeout(() => over.resolve(), 0); return waitAnswer('T01', { settled: ['T00-1'] }) }],
    ...flow('T02', { 'T02 · worker': [() => { seen.resolve(); return withProgress(report(2, { branch: 'task/T02' })) }], 'T02 · progress': [async prompt => { await over.promise; return closeWith({ pending: ['T00-1'] })(prompt) }] }),
    'rulings · apply': [applyAnswer({ rejected: [{ issue: 'T00-1', option: 'A', text: null, reason: 'plan-lint: x' }] })],
    'run end · progress': [COK] }, { ...AP, parallelism: 1 })
  assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.task], ['awaiting-ruling', 'Rulings refused by apply during the run', 'T01'])
  drained('WA14', q)
})
// The real progress.mjs: the replanner of T00 raises an issue whose option A adds a verification to T01, not started
const RP_W = { major: true, entries: [], issues: [{ title: 'Lint rule', context: 'c', options: [{ id: 'A', description: 'Lint T01', recommended: true, amendments: [{ id: 'T01', verification: ['npm run lint'], reason: 'lint the rule' }] }, { id: 'B', description: 'Leave it' }] }] }
const issueId = D => D.doc().issues.find(p => p.title === 'Lint rule').id
const t1 = (worker = report(1, { branch: 'task/T01', findings: [] })) => ({ 'T01 · worker': [worker], 'T01 · verification': [ok(2)], 'T01 · evaluation': [{ verdict: 'pass' }], 'T01 · merge': [MOK], 'T01 · progress': [SOK] })
const t0w = () => ({ 'plan-reader': [plan(T0, T1)], 'T00 · worker': [report(0, { findings: [], deviations: DEVIATION })], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · replanning': [RP_W], 'T00 · progress': [SOK] })
await test('WA7: real progress.mjs — the user rules during the wait: wait settles it, apply commits it, T01 starts with the verification added; the log says it waited', async () => {
  const D = toyRepo()
  try {
    const { res, launched, calls } = await play('WA7', D, { ...t0w(), 'T01 · wait': [{ before: () => script(D, 'rule', { issue: issueId(D), option: 'A' }), answer: {} }], 'rulings · apply': [{}], ...t1(), 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    const id = issueId(D), close = closeOf(launched)
    assert.deepEqual([close.waits.map(w => [w.issue, w.holds]), close.pending], [[[id, ['T01']]], []])
    assert.deepEqual(JSON.parse(launched.find(l => l.label === 'T01 · wait').out).settled, [id])
    assert.ok(calls.findIndex(c => c.label === 'rulings · apply') < calls.findIndex(c => c.label === 'T01 · worker'))
    assert.ok(calls.find(c => c.label === 'T01 · verification').prompt.includes('npm run lint'))
    assert.deepEqual([res.status, res.rulings_applied, res.open_issues], ['finished', [{ issue: id, task: 'T00', option: 'A', text: null }], []])
    const doc = D.doc(), log = doc.log.map(e => [e.kind, e.task, e.text])
    const at = x => log.findIndex(e => JSON.stringify(e) === JSON.stringify(x))
    const marks = [['wait', 'T01', 'T01 waits for 1 ruling (15 min at most)'], ['ruling', 'T00', `${id}: option A applied`], ['task', 'T01', 'T01 starts (main checkout)']].map(at)
    assert.ok(marks.every(i => i >= 0) && marks[0] < marks[1] && marks[1] < marks[2], JSON.stringify(log))
    assert.deepEqual([doc.issues.find(p => p.id === id).status, doc.issues.find(p => p.id === id).waiting || []], ['settled', []])
    assert.ok(D.git('log', '--format=%s').includes(`progress: rulings ${id}\n`))
    assert.ok(fs.readFileSync(join(D.root, 'plans', 'p', 'tasks', 'T01-x.md'), 'utf8').includes('  - "npm run lint"'))
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('WA8: real progress.mjs — the deadline passes: T01 starts without the ruling (log), the user rules while it runs; at its close apply discards the late amendment with a blind-spot', async () => {
  const D = toyRepo()
  try {
    const past = () => { const f = join(D.root, 'plans', 'p', 'progress.json'), doc = D.doc(); doc.issues.find(p => p.title === 'Lint rule').until = '2000-01-01T00:00:00.000Z'; fs.writeFileSync(f, JSON.stringify(doc, null, 2)) }
    const { res, launched, calls } = await play('WA8', D, { ...t0w(), 'T01 · wait': [{ before: past, answer: {} }],
      ...t1({ before: () => script(D, 'rule', { issue: issueId(D), option: 'A' }), answer: report(1, { branch: 'task/T01', findings: [] }) }), 'rulings · apply': [{}], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    const id = issueId(D)
    assert.deepEqual(JSON.parse(launched.find(l => l.label === 'T01 · wait').out).timeout, [id])
    assert.deepEqual(progressCommands(calls.find(c => c.label === 'T01 · worker').prompt).map(parse)[0].E.without, [id])
    assert.ok(calls.findIndex(c => c.label === 'rulings · apply') > calls.findIndex(c => c.label === 'T01 · progress'), 'apply after the close of T01')
    assert.ok(!calls.find(c => c.label === 'T01 · verification').prompt.includes('npm run lint'))
    const log = D.doc().log.filter(e => e.task === 'T01').map(e => e.text)
    assert.ok(log.includes('T01 waits for 1 ruling (15 min at most)') && log.includes('T01 starts (main checkout) without 1 ruling'), JSON.stringify(log))
    assert.ok(section(D, 'T00').includes('blind-spot · major · amendment not applied to T01: lint the rule'), JSON.stringify(section(D, 'T00')))
    assert.deepEqual([res.status, res.discarded_amendments], ['finished', [{ task: null, id: 'T01', reason: 'lint the rule' }]])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('WA9: real progress.mjs — ruling_wait_minutes 0 behaves as 0.20: no deadline, no wait, no apply; T01 starts at once, the issue open', async () => {
  const D = toyRepo()
  try {
    fs.writeFileSync(join(D.root, 'plans', 'p', 'orchestre.config.json'), JSON.stringify({ integration_branch: 'plan/p', ruling_wait_minutes: 0 }))
    D.git('commit', '-qam', 'no wait')
    const { res, launched, calls } = await play('WA9', D, { ...t0w(), ...t1(), 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.deepEqual(closeOf(launched).waits, [])
    assert.deepEqual(calls.map(c => c.label), ['plan-reader', 'T00 · worker', 'T00 · verification', 'T00 · evaluation', 'T00 · merge', 'T00 · replanning', 'T00 · progress', 'T01 · worker', 'T01 · verification', 'T01 · evaluation', 'T01 · merge', 'T01 · progress', 'run end · progress'])
    assert.deepEqual([res.status, res.open_issues.map(p => p.title)], ['finished', ['Lint rule']])
    assert.ok(!D.doc().log.some(e => e.kind === 'wait'))
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— 0.21.0, mode deviation (D3): a major issue that is not human, given a deadline by close, waits for its ruling once the tasks
// in flight end, on behalf of the task whose close raised it; ruled in time, it is applied and the run goes on ———
const DV = { mode: 'deviation', progress: PROG }
const STOPS = '2026-11-18T10:15:00.000Z'
const DUE = (issue, holds = []) => ({ issue, until: STOPS, holds })
const X2 = { ...W2, depends_on: [] }
// T00 (a worktree) raises the issues of rp at its close, which gives them their ids and deadlines; T02 (a worktree) runs meanwhile
// and ends only after that close
const dev = (rp, close, extra = {}) => {
  const closed = deferred()
  return {
    'plan-reader': [planOpened(W0, W1, X2)],
    ...iso('T00', { 'T00 · worker': [report('T00', { branch: 'task/T00', path: '/wt/T00', deviations: DEVIATION })], 'T00 · replanning': [rp], 'T00 · progress': [prompt => { setTimeout(() => closed.resolve(), 0); return closeWith(close)(prompt) }] }),
    ...iso('T02', { 'T02 · worker': [async () => { await closed.promise; return report('T02', { branch: 'task/T02', path: '/wt/T02' }) }] }),
    'run end · progress': [COK], ...extra,
  }
}
const RP_D = { major: true, entries: [], issues: [issueN(1)] }
const RULED_D = { issue: 'T00-1', task: 'T00', option: 'A', text: null }
await test('WD1: mode deviation, ruled in time — no task starts while the issue waits; the task in flight ends, then the run waits for the ruling, applies it and goes on', async () => {
  const { res, calls, logs, q } = await scenario('WD1', dev(RP_D, { issues: ['T00-1'], waits: [DUE('T00-1')] }, {
    'T00 · wait': [waitAnswer('T00', { settled: ['T00-1'] })],
    'rulings · apply': [applyAnswer({ applied: [RULED_D], amended: [{ id: 'T01', verification: ['pnpm test:wd1'], depends_on: [] }] })],
    ...flow('T01') }), DV)
  // The task in flight (T02) ended before the wait; T01, ready since T00 merged, started only after the apply
  assert.ok(idx(calls, 'T00 · progress') < idx(calls, 'T02 · progress') && idx(calls, 'T02 · progress') < idx(calls, 'T00 · wait'), JSON.stringify(labels(calls)))
  assert.ok(idx(calls, 'T00 · wait') < idx(calls, 'rulings · apply') && idx(calls, 'rulings · apply') < idx(calls, 'T01 · worker'), JSON.stringify(labels(calls)))
  const w = byLabel(calls, 'T00 · wait')[0]
  assert.deepEqual([w.opts.agentType, w.opts.model, progressOf(calls, 'T00 · wait')[0].cmd, progressOf(calls, 'T00 · wait')[0].E], ['orchestre:clerk', 'haiku', 'wait', { task: 'T00', issues: ['T00-1'] }])
  assert.ok(w.prompt.includes('Wait of the run of the plan plans/p (mode deviation): the issues T00-1, raised at the close of T00, stop it unless the user rules on them first.'), w.prompt)
  assert.ok(byLabel(calls, 'T01 · verification')[0].prompt.includes('pnpm test:wd1'))
  assert.ok(logs.includes('T00-1: ruled in time, the run goes on'), JSON.stringify(logs))
  assert.deepEqual([res.status, res.stop_issue, res.open_issues, res.rulings_applied], ['finished', undefined, [], [RULED_D]])
  drained('WD1', q)
  // Ruled before its wait (pending in the output of the close that recorded it): the apply runs first and settles it, no wait
  const p = await scenario('WD1 pending', dev(RP_D, { issues: ['T00-1'], waits: [DUE('T00-1')], pending: ['T00-1'] }, {
    'rulings · apply': [applyAnswer({ applied: [RULED_D] })], ...iso('T01') }), DV)
  assert.deepEqual([p.res.status, p.res.open_issues, p.calls.some(c => / · wait$/.test(c.opts.label)), idx(p.calls, 'rulings · apply') < idx(p.calls, 'T01 · worker')], ['finished', [], false, true])
  drained('WD1 pending', p.q)
})
await test('WD2: mode deviation, no ruling by the deadline — the run stops in awaiting-ruling, as before; released, a failed wait or a close without a deadline likewise', async () => {
  const cases = [
    ['timeout', [waitAnswer('T00', { timeout: ['T00-1'] })], 'T00: wait over; the run stops on T00-1'],
    ['released', [waitAnswer('T00', { released: ['T00-1'] })], 'T00: wait over; the run stops on T00-1'],
    ['failed', [{ progress_ok: false, progress_error: 'progress: wait: unknown issue' }], 'T00: wait failed (progress: wait: unknown issue); the run stops on T00-1'],
  ]
  for (const [name, wait, line] of cases) {
    const { res, calls, logs, q } = await scenario(`WD2 ${name}`, dev(RP_D, { issues: ['T00-1'], waits: [DUE('T00-1')] }, { 'T00 · wait': wait }), DV)
    assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.human, res.open_issues, res.not_started], ['awaiting-ruling', 'P1', false, [], ['T01']], name)
    assert.deepEqual([idx(calls, 'rulings · apply'), idx(calls, 'T01 · worker')], [-1, -1], name)
    assert.ok(logs.includes(line), `${name}: ${JSON.stringify(logs)}`)
    drained(`WD2 ${name}`, q)
  }
  // Without a deadline (ruling_wait_minutes 0), no wait: the issue stops the run at its close, as before
  const n = await scenario('WD2 no deadline', dev(RP_D, { issues: ['T00-1'], waits: [] }), DV)
  assert.deepEqual([n.res.status, n.res.stop_issue.title, n.res.not_started, n.calls.some(c => / · wait$/.test(c.opts.label))], ['awaiting-ruling', 'P1', ['T01'], false])
  drained('WD2 no deadline', n.q)
  // Two issues: P1 ruled, P2 not; the run stops on P2, without an apply; P1 stays open, its ruling for the next run start
  const two = await scenario('WD2 two', dev({ ...RP_D, issues: [issueN(1), issueN(2)] }, { issues: ['T00-1', 'T00-2'], waits: [DUE('T00-1'), DUE('T00-2')] }, {
    'T00 · wait': [waitAnswer('T00', { settled: ['T00-1'], timeout: ['T00-2'] })] }), DV)
  assert.deepEqual(progressOf(two.calls, 'T00 · wait')[0].E, { task: 'T00', issues: ['T00-1', 'T00-2'] })
  assert.deepEqual([two.res.status, two.res.stop_issue.title, two.res.open_issues.map(p => p.title), idx(two.calls, 'rulings · apply')], ['awaiting-ruling', 'P2', ['P1'], -1])
  drained('WD2 two', two.q)
})
await test('WD3: mode deviation, a human issue — the run stops at once, without a wait; an issue that is not human of the same close stays open', async () => {
  const HUMAN = { ...issueN(9), human: true }
  for (const [name, rp] of [['alone', { ...RP_D, issues: [HUMAN] }], ['with another', { ...RP_D, issues: [issueN(1), HUMAN] }]]) {
    const { res, calls, q } = await scenario(`WD3 ${name}`, dev(rp, { issues: rp.issues.map((_, i) => `T00-${i + 1}`), waits: rp.issues.filter(p => !p.human).map((_, i) => DUE(`T00-${i + 1}`)) }), DV)
    assert.deepEqual([res.status, res.stop_issue.title, res.stop_issue.human, res.open_issues.map(p => p.title), res.not_started], ['awaiting-ruling', 'P9', true, rp.issues.length > 1 ? ['P1'] : [], ['T01']], name)
    assert.ok(!calls.some(c => / · wait$/.test(c.opts.label)), `${name}: no wait`)
    assert.ok(idx(calls, 'T02 · progress') > idx(calls, 'T00 · progress'), `${name}: the task in flight ends`)
    drained(`WD3 ${name}`, q)
  }
})
await test('WD4: mode deviation — an issue waits twice at most: ruled, then an apply that does not settle it, twice, and the run stops on it', async () => {
  const { res, calls, q } = await scenario('WD4', dev(RP_D, { issues: ['T00-1'], waits: [DUE('T00-1')] }, {
    'T00 · wait': [waitAnswer('T00', { settled: ['T00-1'] }), waitAnswer('T00', { settled: ['T00-1'] })],
    'rulings · apply': [applyAnswer(), applyAnswer()] }), DV)
  assert.deepEqual([byLabel(calls, 'T00 · wait').length, byLabel(calls, 'rulings · apply').length], [2, 2])
  assert.deepEqual([res.status, res.stop_issue.title, res.not_started, idx(calls, 'T01 · worker')], ['awaiting-ruling', 'P1', ['T01'], -1])
  drained('WD4', q)
})
await test('WD5: mode deviation — the circuit breaker trips during the wait: error, the issue in stop_issue, no task starts', async () => {
  const { res, calls, q } = await scenario('WD5', dev(RP_D, { issues: ['T00-1'], waits: [DUE('T00-1')] }, { 'T00 · wait': [null, null] }), DV)
  assert.equal(res.status, 'error')
  assert.ok(res.detail.startsWith(`${SILENT} (T00 · wait, T00 · wait).`), res.detail)
  assert.deepEqual([res.stop_issue && res.stop_issue.title, res.not_started, idx(calls, 'T01 · worker')], ['P1', ['T01'], -1])
  drained('WD5', q)
})
await test('WD7: mode deviation — one wait per task whose close raised an issue, once the last task ends; the run stops on the first issue past its deadline and ends only after the other wait', async () => {
  const closed = deferred(), order = []
  const { res, calls, q } = await scenario('WD7', {
    'plan-reader': [planOpened(W0, X2)],
    ...iso('T00', { 'T00 · worker': [report('T00', { branch: 'task/T00', path: '/wt/T00', deviations: DEVIATION })], 'T00 · replanning': [RP_D], 'T00 · progress': [prompt => { setTimeout(() => closed.resolve(), 0); return closeWith({ issues: ['T00-1'], waits: [DUE('T00-1')] })(prompt) }] }),
    ...iso('T02', { 'T02 · worker': [async () => { await closed.promise; return report('T02', { branch: 'task/T02', path: '/wt/T02', deviations: DEVIATION }) }], 'T02 · replanning': [{ ...RP_D, issues: [issueN(2)] }], 'T02 · progress': [closeWith({ issues: ['T02-1'], waits: [DUE('T02-1')] })] }),
    'T00 · wait': [waitAnswer('T00', { timeout: ['T00-1'] })],
    'T02 · wait': [async () => { await new Promise(x => setTimeout(x, 20)); order.push('T02 wait'); return waitAnswer('T02', { settled: ['T02-1'] }) }],
    'run end · progress': [() => { order.push('run end'); return COK }] }, DV)
  assert.deepEqual([progressOf(calls, 'T00 · wait')[0].E, progressOf(calls, 'T02 · wait')[0].E], [{ task: 'T00', issues: ['T00-1'] }, { task: 'T02', issues: ['T02-1'] }])
  assert.ok(idx(calls, 'T02 · progress') < idx(calls, 'T00 · wait'), 'the waits start once no task runs')
  // Stopped: P2, ruled, is not applied during the run; it stays open, its ruling for the next run start
  assert.deepEqual([res.status, res.stop_issue.title, res.open_issues.map(p => p.title), idx(calls, 'rulings · apply'), order], ['awaiting-ruling', 'P1', ['P2'], -1, ['T02 wait', 'run end']])
  // 0.22.0 (T23-1): stopped, the run starts no new wait, even for P2, ruled in time but not applied
  assert.deepEqual([byLabel(calls, 'T00 · wait').length, byLabel(calls, 'T02 · wait').length], [1, 1])
  drained('WD7', q)
})
await test('WD6: real progress.mjs, mode deviation — the user rules during the wait: apply commits it and T01 starts with the verification added, without a wait of its own; past the deadline, the run stops', async () => {
  let D = toyRepo()
  try {
    const { res, launched, calls } = await play('WD6', D, { ...t0w(), 'T00 · wait': [{ before: () => script(D, 'rule', { issue: issueId(D), option: 'A' }), answer: {} }], 'rulings · apply': [{}], ...t1(), 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'deviation' })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    const id = issueId(D)
    assert.deepEqual(closeOf(launched).waits.map(w => [w.issue, w.holds]), [[id, ['T01']]])
    assert.deepEqual(JSON.parse(launched.find(l => l.label === 'T00 · wait').out).settled, [id])
    assert.ok(!calls.some(c => c.label === 'T01 · wait'), 'T01, held by the same issue, starts after the apply without a wait')
    assert.ok(calls.findIndex(c => c.label === 'rulings · apply') < calls.findIndex(c => c.label === 'T01 · worker'))
    assert.ok(calls.find(c => c.label === 'T01 · verification').prompt.includes('npm run lint'))
    assert.deepEqual([res.status, res.stop_issue, res.open_issues, res.rulings_applied], ['finished', undefined, [], [{ issue: id, task: 'T00', option: 'A', text: null }]])
    assert.ok(D.doc().log.some(e => e.kind === 'wait' && e.task === 'T00'), 'the log says the run waited')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
  D = toyRepo()
  try {
    const past = () => { const f = join(D.root, 'plans', 'p', 'progress.json'), doc = D.doc(); doc.issues.find(p => p.title === 'Lint rule').until = '2000-01-01T00:00:00.000Z'; fs.writeFileSync(f, JSON.stringify(doc, null, 2)) }
    const { res, launched, calls } = await play('WD6 deadline', D, { ...t0w(), 'T00 · wait': [{ before: past, answer: {} }], 'run end · progress': [{ commit: '', detail: '' }] }, { mode: 'deviation' })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    assert.deepEqual(JSON.parse(launched.find(l => l.label === 'T00 · wait').out).timeout, [issueId(D)])
    assert.deepEqual([res.status, res.stop_issue.title, res.not_started, calls.some(c => c.label === 'T01 · worker' || c.label === 'rulings · apply')], ['awaiting-ruling', 'Lint rule', ['T01'], false])
    assert.equal(D.doc().runs[0].status, 'awaiting-ruling')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— 0.22.0: fixes after the acceptance EV3 ———
await test('R9: real progress.mjs — the run end refused once (payload altered in transit) is run once more by the clerk: the run end is written, the run no longer in progress', async () => {
  const D = toyRepo()
  try {
    const alter = c => c.replace('\ndeferred []\n', '\ndeferred.0 T09\n')
    const { res, launched, calls } = await play('R9', D, { 'plan-reader': [plan(T0)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK],
      'run end · progress': [{ tamper: alter, answer: { commit: '', detail: '' } }, { commit: '', detail: '' }] })
    const ends = launched.filter(l => l.label === 'run end · progress' && /^progress: run/.test(l.out || l.err))
    assert.deepEqual(ends.map(l => l.code), [1, 0], JSON.stringify(ends))
    assert.match(ends[0].err, /^progress: run-end: payload altered in transit/)
    const again = calls.filter(c => c.label === 'run end · progress')
    assert.deepEqual([again.length, again[0].prompt.startsWith(AGAIN), again[1].prompt.startsWith(AGAIN)], [2, false, true])
    assert.deepEqual([res.status, res.progress_failures, D.doc().runs[0].status], ['finished', [], 'finished'])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('UN1: real progress.mjs — the user withdraws a ruling (Undo of the pane) between the end of the wait and the apply: the apply leaves it out, T01 starts without it (step "without"), the run goes on', async () => {
  const D = toyRepo()
  try {
    const { res, launched, calls } = await play('UN1', D, { ...t0w(), 'T01 · wait': [{ before: () => script(D, 'rule', { issue: issueId(D), option: 'A' }), answer: {} }],
      'rulings · apply': [{ before: () => script(D, 'unrule', { issue: issueId(D) }), answer: {} }], ...t1(), 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    const id = issueId(D)
    assert.deepEqual(JSON.parse(launched.find(l => l.label === 'T01 · wait').out).settled, [id])
    assert.equal(JSON.parse(launched.find(l => l.label === 'rulings · apply').out).message, 'no ruling to apply')
    assert.deepEqual(progressCommands(calls.find(c => c.label === 'T01 · worker').prompt).map(parse)[0].E.without, [id])
    assert.ok(!calls.find(c => c.label === 'T01 · verification').prompt.includes('npm run lint'))
    assert.deepEqual([res.status, res.stop_issue, res.rulings_applied, res.open_issues.map(p => p.title)], ['finished', undefined, [], ['Lint rule']])
    assert.ok(D.doc().log.some(e => e.task === 'T01' && e.text === 'T01 starts (main checkout) without 1 ruling'), 'the log says it started without it')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('PF1: real progress.mjs — rulings applied by the pre-flight (apply outside a run) are recorded in the next run: runs[].rulings_applied, the return and the decisions given to the agents', async () => {
  const D = toyRepo()
  try {
    const ids = seed(D, [
      { title: 'Lint', context: 'c', human: false, options: [{ id: 'A', description: 'Lint the guard', amendments: [{ id: 'T01', verification: ['npm run lint'], reason: 'lint the guard' }] }, { id: 'B', description: 'Leave it' }] },
      { title: 'Naming', context: 'c', human: false, options: [{ id: 'A', description: 'x' }, { id: 'B', description: 'y' }] },
    ])
    script(D, 'rule', { items: [{ issue: ids[0], option: 'A' }, { issue: ids[1], text: 'Keep the current name' }] })
    assert.deepEqual(JSON.parse(script(D, 'apply')).applied.map(a => a.issue), ids, 'the pre-flight applies them')
    const { res, launched, calls } = await play('PF1', D, {
      'plan-reader': [plan({ ...T0, status: 'merged' }, T1)], 'T01 · worker': [report(1, { branch: 'task/T01' })], 'T01 · verification': [ok(1)], 'T01 · evaluation': [{ verdict: 'pass' }], 'T01 · merge': [MOK], 'T01 · progress': [SOK],
      'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    const out = JSON.parse(launched[1].out)
    assert.deepEqual([out.applied, out.before_run.map(a => a.issue)], [[], ids])
    const both = [{ issue: ids[0], task: 'T00', option: 'A', text: null }, { issue: ids[1], task: 'T00', option: null, text: 'Keep the current name' }]
    assert.deepEqual([res.status, res.rulings_applied], ['finished', both])
    const w = calls.find(c => c.label === 'T01 · worker').prompt
    for (const x of [`${ids[0]}: option A (settled by the user)`, `${ids[1]}: Keep the current name (settled by the user)`]) assert.ok(w.includes(x), 'worker decisions: ' + x)
    assert.ok(fs.readFileSync(join(D.root, 'plans', 'p', 'tasks', 'T01-x.md'), 'utf8').includes('  - "npm run lint"'))
    assert.deepEqual(D.doc().runs[1].rulings_applied, [{ task: 'T00', title: 'Lint', option: 'A' }, { task: 'T00', title: 'Naming', option: 'free answer' }], 'kept by run-end')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
const pl = (calls, l) => calls.filter(c => c.label === l), pi = (calls, l) => calls.findIndex(c => c.label === l)
// T00 and T02 in worktrees; T00 raises the issues of rp at its close; what T02 does is up to the caller
const R2T = { ...T0, id: 'T02', title: 'Task T02', file: 'plans/p/tasks/T02-x.md' }
const withT02 = D => { D.writeTask('T02', []); script(D, 'view'); D.git('add', 'plans'); D.git('commit', '-qm', 'T02') }
const realIso = (id, extra = {}) => ({ [`${id} · start`]: [{}], [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: '/wt', deviations: DEVIATION })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · replanning`]: [NOTHING], [`${id} · progress`]: [SOK], ...extra })
const PROD = { major: true, entries: [], issues: [{ title: 'Prod access', context: 'c', human: true, options: [{ id: 'A', description: 'Use the staging account' }] }] }
await test('ST1: real progress.mjs — a run stopped by a human issue while another task\'s wait runs starts no new wait nor apply, returns only after that wait, and leaves no task nor issue waiting', async () => {
  const D = toyRepo()
  try {
    withT02(D)
    const started = deferred(), closed = deferred(), order = []
    const past = () => { const f = join(D.root, 'plans', 'p', 'progress.json'), doc = D.doc(); doc.issues.find(p => p.title === 'Lint rule').until = '2000-01-01T00:00:00.000Z'; fs.writeFileSync(f, JSON.stringify(doc, null, 2)) }
    const { res, calls } = await play('ST1', D, {
      'plan-reader': [plan(T0, T1, R2T)],
      ...realIso('T00', { 'T00 · replanning': [RP_W] }),
      'T01 · wait': [{ before: () => { past(); setTimeout(() => started.resolve(), 0) }, answer: async () => { await closed.promise; order.push('wait over'); return {} } }],
      ...realIso('T02', { 'T02 · worker': [async () => { await started.promise; return report('T02', { branch: 'task/T02', path: '/wt', deviations: DEVIATION }) }], 'T02 · replanning': [PROD],
        'T02 · progress': [() => { setTimeout(() => closed.resolve(), 0); return SOK }] }),
      'run end · progress': [() => { order.push('run end'); return { commit: '', detail: '' } }] })
    assert.deepEqual([res.status, res.stop_issue.title, res.not_started], ['awaiting-ruling', 'Prod access', ['T01']])
    assert.deepEqual([pl(calls, 'T01 · wait').length, pi(calls, 'rulings · apply'), pi(calls, 'T01 · worker')], [1, -1, -1], 'no new wait, no apply, T01 not started')
    assert.deepEqual(order, ['wait over', 'run end'], 'the run ends after the wait in flight')
    const doc = D.doc()
    assert.deepEqual([doc.runs[0].status, doc.issues.filter(p => (p.waiting || []).length).map(p => p.id), doc.tasks.filter(t => t.step).map(t => t.id)], ['awaiting-ruling', [], []])
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('HU1: real progress.mjs — a human issue ruled from the pane during the run never restarts its needs-human task in that run, and still stops it: no apply after the stop, the ruling kept for the next run start', async () => {
  const D = toyRepo()
  try {
    withT02(D)
    const closed = deferred()
    const { res, calls } = await play('HU1', D, {
      'plan-reader': [plan(T0, R2T)],
      ...realIso('T00', { 'T00 · replanning': [PROD], 'T00 · progress': [() => { setTimeout(() => closed.resolve(), 0); return SOK }] }),
      ...realIso('T02', { 'T02 · worker': [{ before: () => {}, answer: async () => { await closed.promise; script(D, 'rule', { issue: D.doc().issues.find(p => p.title === 'Prod access').id, option: 'A' }); return report('T02', { branch: 'task/T02', path: '/wt' }) } }] }),
      'run end · progress': [{ commit: '', detail: '' }] })
    const H = D.doc().issues.find(p => p.title === 'Prod access').id
    assert.deepEqual([res.status, res.stop_issue.title, res.rulings_applied], ['awaiting-ruling', 'Prod access', []])
    assert.deepEqual([pl(calls, 'T00 · worker').length, pi(calls, 'rulings · apply')], [1, -1])
    assert.deepEqual(D.doc().pending_rulings.map(r => r.issue), [H], 'kept for the next run start')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('HU2: real progress.mjs — a human issue of an earlier run, ruled from the pane during a run and applied by an apply of that run, does not restart its needs-human task without rerun', async () => {
  const D = toyRepo()
  try {
    withT02(D)
    const [H] = seed(D, [{ title: 'Prod access', context: 'c', human: true, options: [{ id: 'A', description: 'Use the staging account' }] }])
    const issue = { major: true, entries: [], issues: [{ title: 'Docs', context: 'c', options: [{ id: 'A', description: 'a', entries: [{ type: 'debt', severity: 'minor', description: 'd' }] }] }] }
    const R2s = { ...R2T, model: 'sonnet' }
    const { res, calls } = await play('HU2', D, {
      'plan-reader': [plan({ ...T0, status: 'needs-human' }, R2s)],
      'T02 · worker': [{ before: () => script(D, 'rule', { issue: H, option: 'A' }), answer: report('T02', { branch: 'task/T02', deviations: DEVIATION }) }], 'T02 · verification': [ok(2)], 'T02 · evaluation': [{ verdict: 'pass' }], 'T02 · merge': [MOK], 'T02 · replanning': [issue], 'T02 · progress': [SOK],
      'rulings · apply': [{}], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(res.rulings_applied.map(a => a.issue), [H], 'applied during the run')
    assert.deepEqual([pi(calls, 'T00 · worker'), res.tasks.map(t => t.id), res.waiting], [-1, ['T02'], ['T00']], 'T00 waits for rerun')
    assert.equal(D.doc().tasks.find(t => t.id === 'T00').status, 'needs-human')
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('IG1: a close output whose issues do not hold one id per issue passed maps none of them: every issue stays in open_issues, with a log line', async () => {
  const rp = { major: true, entries: [], issues: [issueN(1), issueN(2)] }
  const { res, logs, q } = await scenario('IG1', { 'plan-reader': [planOpened(W0)], ...flow('T00', { 'T00 · worker': [withProgress(report('T00', { branch: 'task/T00', deviations: DEVIATION }))], 'T00 · replanning': [rp], 'T00 · progress': [closeWith({ issues: ['T00-2'] })] }), 'run end · progress': [COK] }, AP)
  assert.deepEqual(res.open_issues.map(p => p.title), ['P1', 'P2'])
  assert.ok(logs.some(l => l === 'T00: close gave 1 issue ids for 2 issues: none mapped, each stays in open_issues'), JSON.stringify(logs))
  drained('IG1', q)
})
await test('TI1: real progress.mjs — one close raises two issues that hold T01; the user rules only the second during the wait: open_issues keeps the first with its options and drops the second, rulings_applied lists the second', async () => {
  const D = toyRepo()
  try {
    const two = { major: true, entries: [], issues: [{ ...RP_W.issues[0], title: 'First' }, { ...RP_W.issues[0], title: 'Second', options: [{ id: 'A', description: 'Test T01', amendments: [{ id: 'T01', verification: ['npm run e2e'], reason: 'e2e' }] }, { id: 'B', description: 'Leave it' }] }] }
    const ids = () => ['First', 'Second'].map(t => D.doc().issues.find(p => p.title === t).id)
    const during = () => { const f = join(D.root, 'plans', 'p', 'progress.json'), doc = D.doc(); doc.issues.find(p => p.title === 'First').until = '2000-01-01T00:00:00.000Z'; fs.writeFileSync(f, JSON.stringify(doc, null, 2)); script(D, 'rule', { issue: ids()[1], option: 'A' }) }
    const { res, launched, calls } = await play('TI1', D, { ...t0w(), 'T00 · replanning': [two], 'T01 · wait': [{ before: during, answer: {} }], 'rulings · apply': [{}], ...t1(), 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [])
    const [first, second] = ids()
    assert.deepEqual(closeOf(launched).waits.map(w => [w.issue, w.holds]), [[first, ['T01']], [second, ['T01']]])
    assert.deepEqual(res.open_issues.map(p => [p.title, p.options.map(o => o.id)]), [['First', ['A', 'B']]])
    assert.deepEqual(res.rulings_applied, [{ issue: second, task: 'T00', option: 'A', text: null }])
    assert.deepEqual(progressCommands(calls.find(c => c.label === 'T01 · worker').prompt).map(parse)[0].E.without, [first])
    assert.ok(calls.find(c => c.label === 'T01 · verification').prompt.includes('npm run e2e'))
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— 0.22.0: the challenger, on the tasks marked challenge: true ———
// C0: T00 marked, in the main checkout, without a model (the fixes follow the ladder, without a model choice)
const C0 = { ...T00, resources: [], challenge: true }
const MUT = (file, line, detected, change = 'if (ok) → if (!ok)') => ({ file, line, change, detected, ...(detected ? { by: 'sh scripts/typecheck.sh' } : {}) })
const SURVIVOR = 'mutation not detected by any verification command: src/a.ts:12, if (ok) → if (!ok)'
const challenged = (passes, extra = {}) => ({ 'plan-reader': [planOpened(C0)], 'T00 · worker': [withProgress(report(0))], 'T00 · challenge · start': passes.map(() => COK), 'T00 · challenge': passes, 'T00 · merge': [withProgress(MOK)], 'T00 · progress': [withProgress(SOK)], 'run end · progress': [COK], ...extra })
const closeE = (calls, id = 'T00') => joinedClose(progressOf(calls, `${id} · progress`))
// The record of the challenge passes (V30): one decision · minor entry under the task's section, the counted mutations of every pass
const RECORD = (list, id = 'T00') => ({ type: 'decision', severity: 'minor', description: `challenge of ${id}, mutations tried: ${list}` })
await test('CH1: challenger — a task without the key challenge, or with challenge: false, gets no challenger call; its run is that of 0.21', async () => {
  for (const [name, t] of [['CH1 absent', T00], ['CH1 false', { ...T00, challenge: false }], ['CH1 text', { ...T00, challenge: 'true' }]]) {
    const { res, calls, q } = await scenario(name, { 'plan-reader': [plan({ ...t, resources: [] })], ...t00(), 'T00 · progress': [SOK] })
    assert.equal(res.status, 'finished', name); assert.equal(res.tasks[0].status, 'merged', name)
    assert.ok(!calls.some(c => /challenge/.test(c.opts.label) || c.opts.agentType === 'orchestre:challenger'), name + ': no challenger, no challenge step')
    assert.ok(idx(calls, 'T00 · evaluation') < idx(calls, 'T00 · merge'), name)
    drained(name, q)
  }
})
await test('CH2: challenger — a surviving mutation rejects the attempt (by: challenge); the fix adds the missing test, then verification, evaluation and challenge run again; the second pass without a survivor merges the task', async () => {
  // First pass: one survivor in the code; a survivor on a test file and a fourth mutation (beyond 3) are not counted
  const pass1 = { ok: true, path: '/wt/c1', mutations: [MUT('src/a.ts', 12, false), MUT('src/a.ts', 20, true), MUT('tests/a.test.ts', 3, false), MUT('src/b.ts', 7, false)] }
  const pass2 = { ok: true, path: '/wt/c2', mutations: [MUT('src/a.ts', 12, true), MUT('src/a.ts', 20, true)] }
  const { res, calls, logs, q } = await scenario('CH2', challenged([pass1, pass2], {
    'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })],
    'T00 · fix 1': [withProgress(report(1, { summary: 'test of the guard of src/a.ts:12 added' }))] }), { ...AP, parallelism: 1 })
  const t = res.tasks[0]
  assert.equal(res.status, 'finished'); assert.deepEqual([t.status, t.attempts], ['merged', 2])
  assert.deepEqual(t.rejections, [{ attempt: 1, by: 'challenge', gaps: [SURVIVOR] }])
  assert.deepEqual(calls.map(c => c.opts.label).filter(l => l.startsWith('T00')), ['T00 · worker', 'T00 · verification', 'T00 · evaluation', 'T00 · challenge · start', 'T00 · challenge', 'T00 · fix 1', 'T00 · verification', 'T00 · evaluation', 'T00 · challenge · start', 'T00 · challenge', 'T00 · merge', 'T00 · progress'])
  // The challenger: the agent of the plugin, sonnet (D9), in a worktree of its own, on a detached checkout of the branch
  for (const c of byLabel(calls, 'T00 · challenge')) {
    assert.deepEqual([c.opts.agentType, c.opts.model, c.opts.isolation, c.opts.schema.required], ['orchestre:challenger', 'sonnet', 'worktree', ['ok', 'mutations']])
    for (const x of ['`git switch --detach task/T00`', 'never the branch itself', '3 mutations at most, one at a time', 'never a test', '`sh scripts/typecheck.sh`', '`sh scripts/e2e-local.sh`', '`git checkout HEAD -- <file>`', '`git status --porcelain`', 'plans/p/tasks/T00.md']) assert.ok(c.prompt.includes(x), 'challenger: ' + x)
    assert.ok(!c.prompt.includes('progress.mjs') && !c.prompt.includes('ORCHESTRE_DATA') && !c.prompt.includes('cd "'), 'challenger: no progress command, no cd')
  }
  // Its step, noted by the clerk from the main checkout before each pass
  for (const i of [0, 1]) assert.deepEqual(progressOf(calls, 'T00 · challenge · start', i), [{ cmd: 'step', plan: 'plans/p', E: { task: 'T00', step: 'challenge' } }])
  assert.deepEqual(byLabel(calls, 'T00 · challenge · start').map(c => [c.opts.agentType, c.opts.model, c.opts.isolation]), [['orchestre:clerk', 'haiku', undefined], ['orchestre:clerk', 'haiku', undefined]])
  assert.ok(idx(calls, 'T00 · challenge · start') < idx(calls, 'T00 · challenge'))
  // The fix: the rejection by the challenge in its step, and what to do of it
  const fx = byLabel(calls, 'T00 · fix 1')[0]
  // 1.1.0: the mutation in a field of its own, as the pane shows it; no gap text, the close records it
  assert.deepEqual(progressOf(calls, 'T00 · fix 1')[0].E.rejection, { attempt: 1, by: 'challenge', count: 1, natures: [], mutation: 'src/a.ts:12, if (ok) → if (!ok)' })
  assert.ok(fx.prompt.includes(`- ${SURVIVOR}`) && fx.prompt.includes('These gaps come from the challenger') && fx.prompt.includes('Add to the task\'s tests the case that fails under that change'))
  assert.deepEqual(closeE(calls).rejections, [{ attempt: 1, by: 'challenge', gaps: [SURVIVOR] }])
  assert.ok(logs.includes('T00: challenge, mutations of a test file not counted: tests/a.test.ts') && logs.includes('T00: challenge, 3 mutation(s) tried, 1 not detected') && logs.includes('T00: challenge, 2 mutation(s) tried, 0 not detected'), JSON.stringify(logs))
  drained('CH2', q)
  // The fixes of the challenge count in max_fixes: survivors again after the last fix allowed, the task is blocked
  const b = await scenario('CH2 max_fixes', challenged([pass1, pass1], {
    'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })],
    'T00 · fix 1': [withProgress(report(1))], 'T00 · merge': [], 'T00 · replanning': [NOTHING] }), { ...AP, parallelism: 1, max_fixes: 1 })
  assert.deepEqual([b.res.tasks[0].status, b.res.tasks[0].attempts, b.res.tasks[0].blocker], ['blocked', 2, [SURVIVOR]])
  assert.equal(idx(b.calls, 'T00 · fix 2'), -1); assert.equal(idx(b.calls, 'T00 · merge'), -1)
  drained('CH2 max_fixes', b.q)
  // The model choice of a task with a model reads the rejection as the challenge's
  const m = await scenario('CH2 model choice', challenged([pass1, pass2], {
    'plan-reader': [planOpened({ ...C0, model: 'sonnet' })], 'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })],
    'T00 · model choice 1': [{ model: 'sonnet', reason: 'a missing test' }], 'T00 · fix 1': [withProgress(report(1))] }), { ...AP, parallelism: 1 })
  assert.equal(m.res.tasks[0].status, 'merged')
  assert.ok(byLabel(m.calls, 'T00 · model choice 1')[0].prompt.includes('was rejected by the challenge (changes of its code that no verification command detected)'))
  drained('CH2 model choice', m.q)
})
await test('CH3: challenger — without an answer, or unable to run its pass (ok=false), it is no rejection: the task is merged with a blind-spot · minor; a command refused to the agents is not given to it', async () => {
  for (const [name, answer, why] of [['CH3 silent', null, 'challenger without an answer'], ['CH3 not run', { ok: false, mutations: [], detail: 'npm test fails before any mutation' }, 'challenger could not run its pass (npm test fails before any mutation)']]) {
    const { res, calls, q } = await scenario(name, challenged([answer], { 'T00 · verification': [withProgress(ok(1))], 'T00 · evaluation': [withProgress({ verdict: 'pass' })] }), { ...AP, parallelism: 1 })
    const t = res.tasks[0]
    assert.equal(res.status, 'finished', name); assert.deepEqual([t.status, t.attempts, t.rejections], ['merged', 1, undefined], name)
    assert.equal(idx(calls, 'T00 · fix 1'), -1, name)
    const blind = `challenge of T00 not done: ${why}; the tests of its branch were not challenged by mutations`
    assert.deepEqual(closeE(calls).entries, [{ type: 'blind-spot', severity: 'minor', description: blind }], name)
    assert.equal(idx(calls, 'T00 · replanning'), -1, name + ': a blind spot of the challenge calls no replanner')
    drained(name, q)
  }
  // A pass that counted no mutation (#12): an empty list, or only mutations of a test file (not counted). A blind spot, never a rejection
  for (const [name, mutations] of [['CH3 empty', []], ['CH3 tests only', [MUT('tests/a.test.ts', 3, false), MUT('src/a.spec.ts', 4, false)]]]) {
    const { res, calls, logs, q } = await scenario(name, challenged([{ ok: true, mutations }], { 'T00 · verification': [withProgress(ok(1))], 'T00 · evaluation': [withProgress({ verdict: 'pass' })] }), { ...AP, parallelism: 1 })
    const t = res.tasks[0]
    assert.equal(res.status, 'finished', name); assert.deepEqual([t.status, t.attempts, t.rejections], ['merged', 1, undefined], name)
    assert.equal(idx(calls, 'T00 · fix 1'), -1, name)
    assert.deepEqual(closeE(calls).entries, [{ type: 'blind-spot', severity: 'minor', description: 'challenge of T00: no mutation tried' }], name)
    assert.equal(idx(calls, 'T00 · replanning'), -1, name + ': a blind spot of the challenge calls no replanner')
    assert.ok(logs.some(l => l.startsWith('T00: challenge, ') && l.endsWith(' not detected')), name)
    drained(name, q)
  }
  // At least one counted mutation, detected: no such entry
  const cn = await scenario('CH3 counted', challenged([{ ok: true, mutations: [MUT('src/a.ts', 12, true), MUT('tests/a.test.ts', 3, false)] }], { 'T00 · verification': [withProgress(ok(1))], 'T00 · evaluation': [withProgress({ verdict: 'pass' })] }), { ...AP, parallelism: 1 })
  assert.equal(cn.res.tasks[0].status, 'merged')
  assert.deepEqual(closeE(cn.calls).entries || [], [RECORD('src/a.ts:12, if (ok) → if (!ok), detected by sh scripts/typecheck.sh')], 'a pass with a counted mutation writes no blind spot, only the record of the mutations tried, without the test file (V30)')
  drained('CH3 counted', cn.q)
  // A verification command refused to the agents is not given to the challenger; the others are
  const FORBIDDEN = 'sh scripts/e2e-local.sh'
  const { calls, q } = await scenario('CH3 forbidden', challenged([{ ok: true, mutations: [MUT('src/a.ts', 12, true)] }], {
    'T00 · verification': [withProgress({ ...ok(1), results: [{ command: 'sh scripts/typecheck.sh', code: 0, excerpt: 'tsc' }], forbidden: [FORBIDDEN] })], 'T00 · evaluation': [withProgress({ verdict: 'pass' })] }), { ...AP, parallelism: 1 })
  const cp = byLabel(calls, 'T00 · challenge')[0].prompt
  assert.ok(cp.includes('`sh scripts/typecheck.sh`') && !cp.includes(FORBIDDEN))
  drained('CH3 forbidden', q)
})
await test('CH4: real progress.mjs, under the simulated isolation guard of X3 — every command given to the challenger is a simple one; the step challenge and the rejection by: challenge reach progress.json', async () => {
  // The simulated guard refuses what the rules of the isolated agents forbid
  for (const c of ['cd /repo && npm test', 'npm test; echo $?', 'npm test | tail', 'echo $(pwd)', 'FOO=1 npm test', 'export FOO=1', 'node -e "1"', 'node /plug/scripts/progress.mjs step plans/p', "cat <<'X'", 'npm test > out.txt']) assert.ok(refusedByGuard(c), 'guard: ' + c)
  for (const c of ['git switch --detach task/T00', 'git diff plan/p...HEAD -- <file>', 'git checkout HEAD -- <file>', 'npm test', 'pwd']) assert.ok(!refusedByGuard(c), 'guard: ' + c)
  const D = toyRepo()
  try {
    const C = { ...T0, challenge: true }
    const { res, launched, calls } = await play('CH4', D, {
      'plan-reader': [plan(C)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1), ok(2)], 'T00 · evaluation': [{ verdict: 'pass' }, { verdict: 'pass' }],
      'T00 · challenge · start': [{}, {}], 'T00 · challenge': [{ ok: true, mutations: [MUT('src/a.ts', 12, false)] }, { ok: true, mutations: [MUT('src/a.ts', 12, true)] }],
      'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { setup: ['npm ci'] })
    assert.deepEqual(launched.filter(l => l.code !== 0), [], 'nothing for the guard to refuse: every command of the challenger is a simple one, and its step goes to the clerk')
    const given = givenCommands(calls.find(c => c.label === 'T00 · challenge').prompt)
    assert.deepEqual(given, ['git switch --detach task/T00', 'npm ci', 'git diff --name-only plan/p...HEAD', 'git diff plan/p...HEAD -- <file>', 'npm test', 'git checkout HEAD -- <file>', 'git status --porcelain', 'pwd'])
    assert.equal(res.status, 'finished')
    const t = D.doc().tasks.find(x => x.id === 'T00')
    assert.deepEqual([t.status, t.attempts, t.rejections], ['merged', 2, [{ attempt: 1, by: 'challenge', gaps: [SURVIVOR] }]])
    assert.deepEqual(D.doc().log.filter(e => e.task === 'T00' && e.kind !== 'added').map(e => e.text), ['T00 starts (main checkout)', 'T00: verification', 'T00: evaluation', 'T00: challenge', 'T00: attempt 1 rejected (challenge): 1 gap(s)', 'T00: fix (attempt 2)', 'T00: verification', 'T00: evaluation', 'T00: challenge', 'T00: merge', 'T00: progress', 'T00: merged (2 attempts)'])
    assert.ok(fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8').includes(`- rejection · minor · attempt 1, challenge: ${SURVIVOR}\n`))
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// ——— 0.22.1 (#17): an equivalent mutant neither rejects nor blocks ———
const EQ = (file, line, reason, change = 'if (ok) → if (!ok)') => ({ ...MUT(file, line, false, change), equivalent: true, ...(reason === undefined ? {} : { reason }) })
const EQ_REASON = 'the guard repeats the check of the caller: no input reaches it'
await test('CH5: challenger — an equivalent mutation (equivalent: true and a reason) is logged and not counted; one with no reason still rejects; a survivor the fix answers with a deviation is weighed by the evaluator, and the next pass is told the mutations already tried', async () => {
  const merged = () => ({ 'T00 · verification': [withProgress(ok(1))], 'T00 · evaluation': [withProgress({ verdict: 'pass' })] })
  // Case 1: one equivalent mutation, the others detected: merged at attempt 1, no rejection, no blind spot, one log line
  const a = await scenario('CH5 equivalent', challenged([{ ok: true, mutations: [EQ('src/a.ts', 12, EQ_REASON), MUT('src/a.ts', 20, true), { ...MUT('src/b.ts', 7, true), equivalent: true, reason: 'a detected mutation is not equivalent' }] }], merged()), { ...AP, parallelism: 1 })
  assert.equal(a.res.status, 'finished'); assert.deepEqual([a.res.tasks[0].status, a.res.tasks[0].attempts, a.res.tasks[0].rejections], ['merged', 1, undefined])
  assert.equal(idx(a.calls, 'T00 · fix 1'), -1)
  assert.deepEqual(closeE(a.calls).entries || [], [RECORD(`src/a.ts:12, if (ok) → if (!ok), equivalent: ${EQ_REASON}; src/a.ts:20, if (ok) → if (!ok), detected by sh scripts/typecheck.sh; src/b.ts:7, if (ok) → if (!ok), detected by sh scripts/typecheck.sh`)], 'an equivalent mutation writes no blind spot; the record gives its reason (V30)')
  assert.ok(a.logs.includes(`T00: challenge, equivalent mutation not counted: src/a.ts:12, ${EQ_REASON}`) && a.logs.includes('T00: challenge, 3 mutation(s) tried, 0 not detected'), JSON.stringify(a.logs))
  assert.equal(a.logs.filter(l => l.includes('equivalent mutation not counted')).length, 1, 'only the undetected equivalent mutation is logged')
  drained('CH5 equivalent', a.q)
  // An equivalent mutation still counts among the 3 of a pass: the fourth is dropped
  const four = await scenario('CH5 cap', challenged([{ ok: true, mutations: [EQ('src/a.ts', 12, EQ_REASON), MUT('src/a.ts', 20, true), MUT('src/b.ts', 7, true), MUT('src/b.ts', 9, false)] }], merged()), { ...AP, parallelism: 1 })
  assert.equal(four.res.tasks[0].status, 'merged'); assert.equal(four.res.tasks[0].rejections, undefined)
  drained('CH5 cap', four.q)
  // Without a reason (absent, empty or blank), or not flagged, or detected: counted as in 0.22.0
  for (const [name, m] of [['no reason', EQ('src/a.ts', 12)], ['empty reason', EQ('src/a.ts', 12, '')], ['blank reason', EQ('src/a.ts', 12, '  \n ')], ['equivalent false', { ...EQ('src/a.ts', 12, EQ_REASON), equivalent: false }]]) {
    const b = await scenario('CH5 ' + name, challenged([{ ok: true, mutations: [m] }, { ok: true, mutations: [MUT('src/a.ts', 20, true)] }], { 'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })], 'T00 · fix 1': [withProgress(report(1))] }), { ...AP, parallelism: 1 })
    assert.deepEqual([b.res.tasks[0].status, b.res.tasks[0].attempts, b.res.tasks[0].rejections], ['merged', 2, [{ attempt: 1, by: 'challenge', gaps: [SURVIVOR] }]], name)
    assert.ok(!b.logs.some(l => l.includes('equivalent mutation not counted')), name)
    drained('CH5 ' + name, b.q)
  }
  // A mutation of a test file reported as equivalent (0.22.2, issue #24, mutation W17e): it is a mutation of a test file, not
  // counted as such, never as an equivalent one: no 'equivalent mutation not counted' line, and the next pass is told 'not detected'
  const onTest = await scenario('CH5 test file', challenged([{ ok: true, mutations: [EQ('tests/a.test.ts', 3, EQ_REASON), MUT('src/a.ts', 12, false)] }, { ok: true, mutations: [MUT('src/b.ts', 7, true)] }], { 'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })], 'T00 · fix 1': [withProgress(report(1))] }), { ...AP, parallelism: 1 })
  assert.deepEqual([onTest.res.tasks[0].status, onTest.res.tasks[0].attempts, onTest.res.tasks[0].rejections], ['merged', 2, [{ attempt: 1, by: 'challenge', gaps: [SURVIVOR] }]], 'the survivor of the source file rejects the attempt')
  assert.ok(!onTest.logs.some(l => l.includes('equivalent mutation not counted')), 'a mutation of a test file is not logged as an equivalent one: ' + JSON.stringify(onTest.logs))
  assert.ok(onTest.logs.includes('T00: challenge, mutations of a test file not counted: tests/a.test.ts'), JSON.stringify(onTest.logs))
  const [, onTest2] = byLabel(onTest.calls, 'T00 · challenge').map(c => c.prompt)
  assert.ok(onTest2.includes('- tests/a.test.ts:3, if (ok) → if (!ok), not detected') && !onTest2.includes(EQ_REASON), 'the next pass lists it as not detected, without its reason')
  drained('CH5 test file', onTest.q)
  // Case 2: a survivor rejects attempt 1; the fix answers it with a deviation that says why it is equivalent; the evaluator is told
  // to weigh it; the second pass is told the mutations of the first and finds no survivor; merged within max_fixes
  const WHY = 'src/a.ts:12: the guard repeats the check of the caller, no test could observe it'
  const pass1 = { ok: true, mutations: [MUT('src/a.ts', 12, false), MUT('src/a.ts', 20, true), MUT('tests/a.test.ts', 3, false)] }
  const pass2 = { ok: true, mutations: [MUT('src/b.ts', 7, true), MUT('src/c.ts', 5, true)] }
  const { res, calls, logs, q } = await scenario('CH5 deviation', challenged([pass1, pass2], {
    'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })],
    'T00 · fix 1': [withProgress(report(1, { deviations: [{ type: 'deviation', description: WHY }] }))], 'T00 · replanning': [NOTHING] }), { ...AP, parallelism: 1, max_fixes: 1 })
  assert.equal(res.status, 'finished'); assert.deepEqual([res.tasks[0].status, res.tasks[0].attempts], ['merged', 2])
  assert.deepEqual(res.tasks[0].rejections, [{ attempt: 1, by: 'challenge', gaps: [SURVIVOR] }])
  const fix = byLabel(calls, 'T00 · fix 1')[0].prompt
  assert.ok(fix.includes('answer it with a deviation of your report that names the mutation (file:line) and says why no test could observe it') && fix.includes('The evaluator weighs that reason against the diff and accepts it only if it holds'))
  const [e1, e2] = byLabel(calls, 'T00 · evaluation').map(c => c.prompt)
  assert.ok(!e1.includes('rejected by the challenger'), 'the first evaluation has no survivor to weigh')
  assert.ok(e2.includes('rejected by the challenger') && e2.includes(JSON.stringify([SURVIVOR])) && e2.includes('weigh its reason against the diff, and accept it only if it holds') && e2.includes(WHY), 'the second evaluation weighs the deviation of the fix')
  const [c1, c2] = byLabel(calls, 'T00 · challenge').map(c => c.prompt)
  assert.ok(!c1.includes('already tried'), 'the first pass has no list')
  for (const x of ['Mutations already tried by the earlier passes of this task (file:line, change, result): do not try them again', '- src/a.ts:12, if (ok) → if (!ok), not detected', '- src/a.ts:20, if (ok) → if (!ok), detected by sh scripts/typecheck.sh', '- tests/a.test.ts:3, if (ok) → if (!ok), not detected']) assert.ok(c2.includes(x), 'second pass: ' + x)
  // An equivalent mutant is the challenger's rule, which its prompt cites (M11 of the prompts audit, 1.1.0)
  assert.ok(c2.includes(' Equivalent mutants: as your rules say.') && !c2.includes('"equivalent" true'))
  assert.deepEqual(givenCommands(c2), givenCommands(c1), 'the list adds no command')
  assert.ok(logs.includes('T00: challenge, 2 mutation(s) tried, 0 not detected'), JSON.stringify(logs))
  drained('CH5 deviation', q)
  // The list grows with each pass: a third pass lists the mutations of both
  const third = await scenario('CH5 three passes', challenged([{ ok: true, mutations: [EQ('src/c.ts', 3, EQ_REASON), MUT('src/a.ts', 12, false)] }, { ok: true, mutations: [MUT('src/b.ts', 7, false)] }, pass2], {
    'T00 · verification': [1, 2, 3].map(n => withProgress(ok(n))), 'T00 · evaluation': [1, 2, 3].map(() => withProgress({ verdict: 'pass' })),
    'T00 · fix 1': [withProgress(report(1))], 'T00 · fix 2': [withProgress(report(2))] }), { ...AP, parallelism: 1, max_fixes: 2 })
  const p3 = byLabel(third.calls, 'T00 · challenge')[2].prompt
  assert.ok(p3.includes('- src/a.ts:12, if (ok) → if (!ok), not detected') && p3.includes('- src/b.ts:7, if (ok) → if (!ok), not detected'), 'third pass: both earlier passes listed')
  assert.ok(p3.includes(`- src/c.ts:3, if (ok) → if (!ok), equivalent: ${EQ_REASON}`), 'third pass: an equivalent mutation is listed with its reason')
  drained('CH5 three passes', third.q)
})
// An equivalent mutation of the real pass, with the real progress.mjs: the log and HANDOFF.md carry no rejection
await test('CH5 real: progress.mjs — an equivalent mutation writes no rejection in progress.json, and none in HANDOFF.md', async () => {
  const D = toyRepo()
  try {
    const { res } = await play('CH5 real', D, {
      'plan-reader': [plan({ ...T0, challenge: true })], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }],
      'T00 · challenge · start': [{}], 'T00 · challenge': [{ ok: true, mutations: [EQ('src/a.ts', 12, EQ_REASON), MUT('src/a.ts', 20, true)] }],
      'T00 · merge': [MOK], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { setup: ['npm ci'] })
    assert.equal(res.status, 'finished')
    const t = D.doc().tasks.find(x => x.id === 'T00')
    assert.deepEqual([t.status, t.attempts, t.rejections || []], ['merged', 1, []])
    assert.ok(!fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8').includes('rejection'))
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
// The record of a challenge pass (V30, EV4 of plan v1): a pass whose mutations were all detected left no trace in the plan.
// The close writes one decision · minor entry under the task's section of HANDOFF.md, with the mutations tried and the command
// that detected each; a task without challenge gets none
await test('CH6 real: progress.mjs — after a challenge pass with two detected mutations, HANDOFF.md lists them under the task; a task without challenge gets no such entry', async () => {
  const LINE = '- decision · minor · challenge of T00, mutations tried: src/a.ts:12, if (ok) → if (!ok), detected by npm test; src/b.ts:7, return x → return null, detected by npm test\n'
  for (const challenge of [true, false]) {
    const D = toyRepo()
    try {
      const { res, calls } = await play(`CH6 ${challenge}`, D, {
        'plan-reader': [plan({ ...T0, ...(challenge ? { challenge } : {}) })], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }],
        ...(challenge ? { 'T00 · challenge · start': [{}], 'T00 · challenge': [{ ok: true, mutations: [{ ...MUT('src/a.ts', 12, true), by: 'npm test' }, { ...MUT('src/b.ts', 7, true, 'return x → return null'), by: 'npm test' }] }] } : {}),
        'T00 · merge': [MOK], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] }, { setup: ['npm ci'] })
      assert.equal(res.status, 'finished')
      assert.equal(calls.some(c => c.label === 'T00 · challenge'), challenge)
      const t = D.doc().tasks.find(x => x.id === 'T00')
      assert.deepEqual([t.status, t.attempts, t.rejections || []], ['merged', 1, []])
      const handoff = fs.readFileSync(join(D.root, 'plans', 'p', 'HANDOFF.md'), 'utf8')
      const section = handoff.slice(handoff.indexOf('## T00\n'))
      assert.ok(!challenge || handoff.includes('## T00\n'), `${challenge}: the section of the task: ${handoff}`)
      if (challenge) assert.ok(section.includes(LINE), 'the record under ## T00: ' + section)
      else assert.ok(!handoff.includes('challenge of T00') && !handoff.includes('mutations tried'), 'no record without challenge: ' + handoff)
      assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
    } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
  }
})
// The digest false stop of run 14 (T37): the close of a task that opens no issue prints waits: [], and the clerk's copy keeps it
await test('CL12: close — the schema requires every field the script prints, waits included; a copy with waits: [] closes the task without a stop issue; a copy that dropped it is not read (its digest differs)', async () => {
  const { res, calls, q } = await scenario('CL12', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · progress': [closeWith()] }), 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished'); assert.equal(res.tasks[0].status, 'merged'); assert.equal(res.stop_issue, undefined)
  const schema = byLabel(calls, 'T00 · progress')[0].opts.schema
  assert.deepEqual(schema.properties.close.required, ['task', 'status', 'commit', 'rejected', 'discarded', 'issues', 'pending', 'waits', 'message', 'digest'])
  assert.deepEqual(schema.properties.close.properties.waits, { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, until: { type: 'string' }, holds: { type: 'array', items: { type: 'string' } } }, required: ['issue', 'until', 'holds'] } })
  drained('CL12', q)
  // The copy of run 14: the digest is the real one (waits included), the agent's copy lacks waits
  const real = { task: 'T00', status: 'merged', commit: 'p1', rejected: [], discarded: [], issues: [], pending: [], waits: [], message: 'T00 merged' }
  const dropped = { task: 'T00', status: 'merged', commit: 'p1', rejected: [], discarded: [], issues: [], pending: [], message: 'T00 merged', digest: payloadDigest(real, 'digest') }
  const bad = await scenario('CL12 dropped', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · progress': [withProgress({ close: dropped })] }), 'run end · progress': [COK] }, AP)
  assert.deepEqual([bad.res.status, bad.res.stop_issue.title], ['awaiting-ruling', 'Progress of T00: output of close not read'])
  drained('CL12 dropped', bad.q)
})
// ——— 0.24.0: the fix loop — what the fix and the evaluator receive, the nature of the gaps ———
const one = x => x.replace(/\s+/g, ' ').trim()
// The data of the progress command of a call, as the agent gets it: every key, _digest included
const rawStep = (calls, l) => readPayload(progressCommands(byLabel(calls, l)[0].prompt)[0].split('\n').slice(1, -1).join('\n'))
await test('FL1: two rejections in a row — each evaluation gets the summary of every attempt and the gaps of its earlier rejections; each fix the summaries, the changed files and the earlier gaps; the step carries the number and the natures of the gaps (1.1.0)', async () => {
  const S = ['worker: parser added', 'fix 1: test of the empty input', 'fix 2: empty input handled']
  const G1 = '[test] no test of the empty input', G2 = '[text] the header says "streams"\n  while the parser buffers', G3 = '[code] the empty input still throws'
  const { res, calls, logs, q } = await scenario('FL1', {
    'plan-reader': [planOpened(TM(null))], 'T05 · worker': [report5(0, { summary: S[0], changed_files: ['src/parser.ts'] })],
    'T05 · verification': [ok5(1), ok5(2), ok5(3)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: [G1, G2] }), withProgress({ verdict: 'fail', gaps: [G3] }), withProgress({ verdict: 'pass' })],
    'T05 · fix 1': [report5(1, { summary: S[1], changed_files: ['tests/parser.test.ts'] })], 'T05 · fix 2': [report5(2, { summary: S[2], changed_files: ['src/parser.ts'] })], ...end5() }, AP)
  assert.deepEqual([res.status, res.tasks[0].status, res.tasks[0].attempts], ['finished', 'merged', 3])
  assert.deepEqual(res.tasks[0].rejections, [{ attempt: 1, by: 'evaluation', gaps: [G1, G2] }, { attempt: 2, by: 'evaluation', gaps: [G3] }])
  const summaries = k => JSON.stringify(S.slice(0, k).map((summary, i) => ({ attempt: i + 1, summary })))
  const earlier = k => `Gaps of your earlier rejections of this task, per attempt (see your rules): ${JSON.stringify([{ attempt: 1, gaps: [G1, one(G2)] }, { attempt: 2, gaps: [G3] }].slice(0, k))}`
  const ev = byLabel(calls, 'T05 · evaluation').map(c => c.prompt)
  // The summary of each attempt with its number, the changed files joined
  assert.ok(ev[0].includes(`{"summaries":${summaries(1)},"changed_files":["src/parser.ts"]`), ev[0])
  assert.ok(ev[1].includes(`{"summaries":${summaries(2)},"changed_files":["src/parser.ts","tests/parser.test.ts"]`), 'evaluation 2: the worker and fix 1')
  assert.ok(ev[2].includes(`{"summaries":${summaries(3)},"changed_files":["src/parser.ts","tests/parser.test.ts"]`), 'evaluation 3: all three')
  // The gaps of the earlier rejections by the evaluation: none at the first, rejection 1 at the second, 1 and 2 at the third
  assert.ok(!ev[0].includes('Gaps of your earlier rejections') && !ev[0].includes(G1), 'evaluation 1: no earlier gap')
  assert.ok(ev[1].includes(earlier(1) + '.') && !ev[1].includes(G3), 'evaluation 2: the gaps of rejection 1')
  assert.ok(ev[2].includes(earlier(2) + '.'), 'evaluation 3: the gaps of rejections 1 and 2')
  // A criterion met by the report of one attempt: the evaluator's rule since 1.1.0 (M6 of the prompts audit), not repeated in the prompt
  assert.ok(ev.every(e => !e.includes('is in the report of one attempt') && e.includes('Report of the worker and of its fixes, the summary of each attempt with its number')))
  // The fixes: the summaries and the changed files of the earlier attempts; at fix 2, the gaps of rejection 1, whole, one line each
  const [f1, f2] = ['T05 · fix 1', 'T05 · fix 2'].map(l => byLabel(calls, l)[0].prompt)
  assert.ok(f1.includes(`Summaries of the earlier attempts (attempt 1 is the worker's): ${summaries(1)}.`) && f1.includes('Files changed by the earlier attempts: ["src/parser.ts"].'), 'fix 1: the summary and the files of the worker')
  assert.ok(f1.includes(`Gaps to fix:\n- ${G1}\n- ${G2}\n`) && !f1.includes('Gaps of the earlier rejections'), 'fix 1: the current gaps, no earlier rejection')
  assert.ok(f2.includes(`Gaps to fix:\n- ${G3}\n`), 'fix 2: the gaps of rejection 2')
  assert.ok(f2.includes(`Gaps of the earlier rejections of this task, each answered by the fix that followed it (see your rules):\n- attempt 1, the evaluation: ${G1}\n- attempt 1, the evaluation: ${one(G2)}\n`), 'fix 2: the gaps of rejection 1, whole, one line each')
  assert.ok(f2.includes(`Summaries of the earlier attempts (attempt 1 is the worker's): ${summaries(2)}.`) && f2.includes('Files changed by the earlier attempts: ["src/parser.ts","tests/parser.test.ts"].'))
  // The JSON of the step of a fix: exactly the keys of 0.23.0
  const [j1, j2] = ['T05 · fix 1', 'T05 · fix 2'].map(l => rawStep(calls, l))
  assert.deepEqual(Object.keys(j1).sort(), ['_digest', 'model', 'rejection', 'step', 'task'])
  assert.deepEqual(Object.keys(j2).sort(), ['_digest', 'change', 'model', 'rejection', 'step', 'task'])
  // 1.1.0 (D3 of plan v1-1): the number and the natures of the gaps instead of their text; the mutation for a challenge only
  for (const j of [j1, j2]) assert.deepEqual(Object.keys(j.rejection).sort(), ['attempt', 'by', 'count', 'natures'])
  assert.deepEqual(Object.keys(j2.change).sort(), ['from', 'reason', 'to'])
  assert.deepEqual(steps(calls, 'T05 · fix 1')[0], { task: 'T05', step: 'fix', rejection: { attempt: 1, by: 'evaluation', count: 2, natures: ['test', 'text'] }, model: 'sonnet' })
  assert.deepEqual(steps(calls, 'T05 · fix 2')[0], { task: 'T05', step: 'fix', rejection: { attempt: 2, by: 'evaluation', count: 1, natures: ['code'] }, model: 'opus', change: { from: 'sonnet', to: 'opus', reason: 'no model in the plan: escalation ladder, fix 2' } })
  assert.ok(logs.includes('T05: attempt 1 rejected by the evaluation, gaps per nature: code 0, test 1, text 1, report 0, other 0'), logs.join('\n'))
  assert.ok(logs.includes('T05: attempt 2 rejected by the evaluation, gaps per nature: code 1, test 0, text 0, report 0, other 0'), logs.join('\n'))
  drained('FL1', q)
})
await test('FS1: short fix step (1.1.0, D3 and R2 of plan v1-1) — gaps of 2,000 characters stay out of the step command, which stays under 800 characters; the fix gets them whole, the close records them; the fix\'s schema requires progress_ok, without progress.mjs it does not', async () => {
  const BIG = ['[code] ' + 'a '.repeat(995) + 'end', '[test] ' + 'b'.repeat(1993), 'c'.repeat(2000)]
  const WHOLE = [BIG[0], BIG[1], '[other] ' + BIG[2]]
  const { res, calls, q } = await scenario('FS1', {
    'plan-reader': [planOpened(TM(null))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: BIG }), withProgress({ verdict: 'pass' })], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
  assert.deepEqual([res.status, res.tasks[0].status, res.progress_failures], ['finished', 'merged', []])
  const fix = byLabel(calls, 'T05 · fix 1')[0], [cmd] = progressCommands(fix.prompt)
  assert.ok(BIG.every(g => g.length === 2000) && cmd.length < 800, `the step command: ${cmd.length} characters`)
  assert.deepEqual(parse(cmd).E, { task: 'T05', step: 'fix', rejection: { attempt: 1, by: 'evaluation', count: 3, natures: ['code', 'test', 'other'] }, model: 'sonnet' })
  assert.ok(WHOLE.every(g => fix.prompt.includes(`\n- ${g}`)), 'the fix gets each gap whole')
  assert.deepEqual(closeE(calls, 'T05').rejections, [{ attempt: 1, by: 'evaluation', gaps: WHOLE }], 'the close records the gaps whole')
  assert.deepEqual(fix.opts.schema.required, ['status', 'summary', 'branch', 'path', 'progress_ok'], 'a fix always says whether its step passed')
  assert.deepEqual(Object.keys(fix.opts.schema.properties), Object.keys(byLabel(calls, 'T05 · worker')[0].opts.schema.properties), 'the same report as the worker')
  drained('FS1', q)
  // Without progress.mjs, no step: progress_ok is not required
  const r2 = await scenario('FS1 without progress', {
    'plan-reader': [plan(TM(null))], 'T05 · worker': [report(0, { branch: 'task/T05' })], 'T05 · verification': [ok(1), ok(2)],
    'T05 · evaluation': [{ verdict: 'fail', gaps: ['[code] x'] }, { verdict: 'pass' }], 'T05 · fix 1': [report(1, { branch: 'task/T05' })], 'T05 · merge': [MOK], 'T05 · progress': [SOK] })
  assert.deepEqual(byLabel(r2.calls, 'T05 · fix 1')[0].opts.schema.required, ['status', 'summary', 'branch', 'path'])
  drained('FS1 without progress', r2.q)
})
await test('FL2: a fix report without summary nor changed_files removes nothing — evaluation 2 still gets the worker\'s summary, with its attempt number, and its changed files', async () => {
  const S0 = 'worker: parser added'
  const { res, calls, q } = await scenario('FL2', {
    'plan-reader': [planOpened(TM(null))], 'T05 · worker': [report5(0, { summary: S0, changed_files: ['src/parser.ts'] })],
    'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [fail5('[code] the empty input throws'), withProgress({ verdict: 'pass' })],
    'T05 · fix 1': [withProgress({ status: 'done', branch: 'task/T05', path: '/repo' })], ...end5() }, AP)
  assert.deepEqual([res.status, res.tasks[0].status, res.tasks[0].summary], ['finished', 'merged', S0])
  const ev2 = byLabel(calls, 'T05 · evaluation')[1].prompt
  assert.ok(ev2.includes(`{"summaries":${JSON.stringify([{ attempt: 1, summary: S0 }])},"changed_files":["src/parser.ts"]`), ev2)
  assert.ok(ev2.includes('"findings":[{"category":"Verified commands","content":"routes prewarmed 0"}]'), 'the findings of the worker, not replaced by a fix that gives none')
  drained('FL2', q)
})
await test('FL3: nature of the gaps — [text] and [code] kept as they are, a gap without a nature and the workflow\'s own gaps get [other]; the log counts them; the fix and the model choice get them with their nature', async () => {
  const G = ['[text] the header says it streams', '[code] the guard of the empty input is missing', 'no nature here']
  const N = [G[0], G[1], '[other] no nature here']
  const { res, calls, logs, q } = await scenario('FL3', {
    'plan-reader': [planOpened(TM('sonnet'))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: G }), withProgress({ verdict: 'pass' })],
    'T05 · model choice 1': [{ model: 'sonnet', reason: 'r' }], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
  assert.deepEqual([res.status, res.tasks[0].rejections], ['finished', [{ attempt: 1, by: 'evaluation', gaps: N }]])
  assert.deepEqual(steps(calls, 'T05 · fix 1')[0].rejection, { attempt: 1, by: 'evaluation', count: 3, natures: ['text', 'code', 'other'] }, 'the step: the natures, not the gaps (1.1.0)')
  assert.ok(logs.includes('T05: attempt 1 rejected by the evaluation, gaps per nature: code 1, test 0, text 1, report 0, other 1'), logs.join('\n'))
  assert.ok(byLabel(calls, 'T05 · fix 1')[0].prompt.includes(`Gaps to fix:\n${N.map(g => '- ' + g).join('\n')}\n`), 'fix: the gaps with their nature')
  assert.ok(byLabel(calls, 'T05 · model choice 1')[0].prompt.includes(`Gaps: ${JSON.stringify(N)}.`), 'model choice: the gaps with their nature')
  drained('FL3', q)
  // The gaps the workflow writes itself (an evaluator without an answer, a fail without detail) get [other]; a gap the
  // evaluator already marked [other] is not marked twice; a nature that is not one of the four, or not at the start, is none
  for (const [name, answer, gaps] of [['silent', null, ['[other] evaluator without an answer']], ['no detail', withProgress({ verdict: 'fail' }), ['[other] verdict fail without detail']], ['marked', fail5('[other] already marked'), ['[other] already marked']],
    ['unknown', fail5('[style] the name is long'), ['[other] [style] the name is long']], ['not at the start', fail5('see the [code] below'), ['[other] see the [code] below']]]) {
    const r = await scenario('FL3 ' + name, { 'plan-reader': [planOpened(TM(null))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [answer, withProgress({ verdict: 'pass' })], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
    assert.deepEqual(r.res.tasks[0].rejections, [{ attempt: 1, by: 'evaluation', gaps }], name)
    assert.ok(r.logs.includes('T05: attempt 1 rejected by the evaluation, gaps per nature: code 0, test 0, text 0, report 0, other 1'), name)
    drained('FL3 ' + name, r.q)
  }
})
await test('FL4: the gaps of a rejection by the verification and by the challenger are those of 0.23.0, without a nature, and not counted in the log; the fix after them gets them as earlier gaps', async () => {
  const FAIL = { ok: false, results: [{ command: 'sh scripts/e2e-local.sh', code: 1, excerpt: '1 failed' }], failures: [{ command: 'sh scripts/e2e-local.sh', excerpt: '1 failed' }] }
  const pass1 = { ok: true, path: '/wt/c1', mutations: [MUT('src/a.ts', 12, false)] }, pass2 = { ok: true, path: '/wt/c2', mutations: [MUT('src/a.ts', 12, true)] }
  const { res, calls, logs, q } = await scenario('FL4', challenged([pass1, pass2], {
    'T00 · verification': [withProgress(FAIL), withProgress(ok(2)), withProgress(ok(3))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })],
    'T00 · fix 1': [withProgress(report(1))], 'T00 · fix 2': [withProgress(report(2))] }), { ...AP, parallelism: 1 })
  assert.deepEqual([res.status, res.tasks[0].status, res.tasks[0].attempts], ['finished', 'merged', 3])
  assert.deepEqual(res.tasks[0].rejections, [{ attempt: 1, by: 'verification', gaps: ['sh scripts/e2e-local.sh: 1 failed'] }, { attempt: 2, by: 'challenge', gaps: [SURVIVOR] }])
  // 1.1.0: in the step, no nature for either, the mutation for the challenge
  assert.deepEqual([1, 2].map(i => steps(calls, `T00 · fix ${i}`)[0].rejection), [{ attempt: 1, by: 'verification', count: 1, natures: [] }, { attempt: 2, by: 'challenge', count: 1, natures: [], mutation: 'src/a.ts:12, if (ok) → if (!ok)' }])
  assert.ok(!logs.some(l => l.includes('gaps per nature')), logs.join('\n'))
  assert.ok(byLabel(calls, 'T00 · fix 2')[0].prompt.includes('\n- attempt 1, the verification: sh scripts/e2e-local.sh: 1 failed\n'), 'fix 2: the rejection by the verification, as an earlier gap')
  assert.ok(byLabel(calls, 'T00 · evaluation').every(c => !c.prompt.includes('Gaps of your earlier rejections')), 'no rejection by the evaluation: no earlier gap for the evaluator')
  drained('FL4', q)
  // The mutation field holds at most 200 characters, never cut: 'file:line, change' up to 200, the place alone from 201 on,
  // no field when even the place is longer
  const at = n => 'x'.repeat(n - 'src/a.ts:12, '.length)
  for (const [name, m, mutation] of [['200', MUT('src/a.ts', 12, false, at(200)), `src/a.ts:12, ${at(200)}`], ['201', MUT('src/a.ts', 12, false, at(201)), 'src/a.ts:12'],
    ['long place', MUT('s'.repeat(198) + '.ts', 12, false), undefined]]) {
    const r = await scenario('FL4 mutation ' + name, challenged([{ ok: true, path: '/wt/c1', mutations: [m] }, pass2], {
      'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'pass' })],
      'T00 · fix 1': [withProgress(report(1))] }), { ...AP, parallelism: 1 })
    const rejection = steps(r.calls, 'T00 · fix 1')[0].rejection
    assert.deepEqual([rejection.mutation, Object.hasOwn(rejection, 'mutation')], [mutation, mutation !== undefined], name)
    assert.ok(!mutation || mutation.length <= 200, name)
    drained('FL4 mutation ' + name, r.q)
  }
  // A rejection by the challenger, then one by the evaluation: fix 2 gets the survivor as an earlier gap of the challenge; the
  // third evaluation only gets the gaps of the evaluation
  const G = '[code] the empty input still throws'
  const b = await scenario('FL4 challenge first', challenged([pass1, pass2], {
    'T00 · verification': [withProgress(ok(1)), withProgress(ok(2)), withProgress(ok(3))], 'T00 · evaluation': [withProgress({ verdict: 'pass' }), withProgress({ verdict: 'fail', gaps: [G] }), withProgress({ verdict: 'pass' })],
    'T00 · fix 1': [withProgress(report(1))], 'T00 · fix 2': [withProgress(report(2))] }), { ...AP, parallelism: 1 })
  assert.deepEqual(b.res.tasks[0].rejections, [{ attempt: 1, by: 'challenge', gaps: [SURVIVOR] }, { attempt: 2, by: 'evaluation', gaps: [G] }])
  assert.ok(byLabel(b.calls, 'T00 · fix 2')[0].prompt.includes(`\n- attempt 1, the challenge: ${SURVIVOR}\n`), 'fix 2: the rejection by the challenger, as an earlier gap')
  assert.ok(byLabel(b.calls, 'T00 · evaluation')[2].prompt.includes(`Gaps of your earlier rejections of this task, per attempt (see your rules): ${JSON.stringify([{ attempt: 2, gaps: [G] }])}.`), 'evaluation 3: only the gaps of the evaluation')
  drained('FL4 challenge first', b.q)
})
await test('FL5: the evaluation rejects attempt 1, then passes attempt 2 without proofs — the call sent back for proofs still gets the gaps of rejection 1', async () => {
  const G = '[code] the empty input still throws', P = (by, ref) => ({ criterion: 'the test passes', by, ref })
  const r = await scenario('FL5', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · verification': [ok(1), ok(2)], 'T00 · evaluation': [{ verdict: 'fail', gaps: [G] }, { verdict: 'pass', proofs: undefined }],
    'T00 · evaluation · proofs': [{ verdict: 'pass', proofs: [P('diff', 'src/a.ts:1')] }], 'T00 · fix 1': [report(1)], 'T00 · progress': [SOK] })
  const back = byLabel(r.calls, 'T00 · evaluation · proofs')[0]
  assert.ok(back, 'the proofs call ran')
  assert.ok(back.prompt.includes(`Gaps of your earlier rejections of this task, per attempt (see your rules): ${JSON.stringify([{ attempt: 1, gaps: [G] }])}.`), 'proofs call: the gaps of rejection 1')
  drained('FL5', r.q)
})
// ——— 0.25.0: the effort at each call ———
// The table of the workflow (D7, D8), written again here: a change of the table has to change this one too
const EFFORT_TABLE = { clerk: 'medium', 'plan-reader': 'medium', verifier: 'medium', integrator: 'medium', scribe: 'medium', challenger: 'medium', evaluator: 'high', replanner: 'high', worker: 'high', 'isolated-worker': 'high' }
await test('EF1: a task on sonnet in a worktree, marked challenge, with deviations, findings and one rejection, beside a task without effort — every call carries the effort of its agent; the workers the task\'s, the fix the model choice\'s, the model choice low', async () => {
  const T5 = TM('sonnet', { effort: 'medium', challenge: true }), T6 = { ...TM(null), id: 'T06', title: 'Other', file: 'plans/p/tasks/T06.md' }
  const at = (id, n, extra = {}) => withProgress(report(n, { branch: `task/${id}`, path: `/wt/${id}`, ...extra }))
  const { res, calls, logs, q } = await scenario('EF1', { 'plan-reader': [planOpened(T5, T6)],
    'T05 · start': [COK], 'T05 · worker': [report(0, { branch: 'task/T05', path: '/wt/T05', deviations: DEVIATION })], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [fail5('[code] the empty input throws'), withProgress({ verdict: 'pass' })], 'T05 · model choice 1': [{ model: 'sonnet', effort: 'xhigh', reason: 'a case skipped' }],
    'T05 · fix 1': [at('T05', 1)], 'T05 · challenge · start': [COK], 'T05 · challenge': [{ ok: true, path: '/wt/c', mutations: [MUT('src/a.ts', 12, true)] }],
    'T05 · merge': [withProgress(MOK)], 'T05 · replanning': [NOTHING], 'T05 · progress': [withProgress(SOK)],
    'T06 · start': [COK], 'T06 · worker': [report(6, { branch: 'task/T06', path: '/wt/T06', findings: [] })], 'T06 · verification': [ok5(6)], 'T06 · evaluation': [withProgress({ verdict: 'pass' })],
    'T06 · merge': [withProgress(MOK)], 'T06 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  assert.deepEqual([res.status, ...res.tasks.map(t => [t.id, t.status, t.attempts]).sort()], ['finished', ['T05', 'merged', 2], ['T06', 'merged', 1]])
  // Every agent of the plugin is reached: the close of T05 by the scribe (findings), that of T06 by the clerk
  assert.deepEqual([...new Set(calls.map(c => c.opts.agentType))].sort(), Object.keys(EFFORT_TABLE).map(a => 'orchestre:' + a).sort())
  assert.deepEqual(['T05 · progress', 'T06 · progress'].map(l => byLabel(calls, l)[0].opts.agentType), ['orchestre:scribe', 'orchestre:clerk'])
  assert.deepEqual(['T05 · worker', 'T06 · worker'].map(l => [byLabel(calls, l)[0].opts.agentType, byLabel(calls, l)[0].opts.isolation]), [['orchestre:isolated-worker', 'worktree'], ['orchestre:isolated-worker', 'worktree']])
  const own = { 'T05 · worker': 'medium', 'T06 · worker': 'high', 'T05 · fix 1': 'xhigh', 'T05 · model choice 1': 'low' }
  for (const c of calls) {
    const expected = own[c.opts.label] ?? EFFORT_TABLE[c.opts.agentType.replace(/^orchestre:/, '')]
    assert.ok(expected, `${c.opts.label}: agent ${c.opts.agentType}`)
    assert.equal(c.opts.effort, expected, `${c.opts.label} (${c.opts.agentType}): effort`)
  }
  assert.ok(logs.includes('T05: fix 1 on sonnet, effort xhigh: a case skipped'), logs.join('\n'))
  // The JSON of the step of the fix: the keys of 0.24.0, the effort in none of them
  assert.deepEqual(Object.keys(rawStep(calls, 'T05 · fix 1')).sort(), ['_digest', 'model', 'rejection', 'step', 'task'])
  drained('EF1', q)
})
// ——— 0.27.0: measures of the workflow (plan v1, V12) ———
const mine = (res, m) => res.measures.filter(x => x.measure === m).map(x => [x.task, x.step ?? null, x.value, x.note ?? null])
await test('MS1: three tasks, one depending on another — measures at each start: tasks in progress, ready not launched, not ready and why, worktree and why', async () => {
  const T02 = { ...T00, id: 'T02', title: 'First', file: 'plans/p/tasks/T02.md', resources: [] }
  const T03 = { ...T02, id: 'T03', title: 'Depends', file: 'plans/p/tasks/T03.md', depends_on: ['T02'] }
  const T04 = { ...T02, id: 'T04', title: 'Alone', file: 'plans/p/tasks/T04.md' }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const { res, calls, logs, q } = await scenario('MS1', { 'plan-reader': [plan(T02, T03, T04)], ...tt('T02'), ...tt('T03'), ...tt('T04') })
  assert.equal(res.status, 'finished')
  // Every entry is a record of kind "workflow" for usage.mjs, without a run (the pilot gives it)
  assert.ok(res.measures.length && res.measures.every(x => x.kind === 'workflow' && typeof x.measure === 'string' && !('run' in x)), JSON.stringify(res.measures))
  // T02 and T04 start in the same pass of the scheduling loop, T02 first (T04 can overlap it), then T04 while T02 runs; the
  // measures are taken once the pass has launched both: two in progress, no ready task left waiting, T03 waits for T02
  assert.deepEqual(mine(res, 'tasks-in-progress').slice(0, 2), [['T02', null, 2, null], ['T04', null, 2, null]])
  assert.deepEqual(mine(res, 'ready-not-launched').slice(0, 2), [['T02', null, 0, null], ['T04', null, 0, null]])
  assert.deepEqual(mine(res, 'not-ready').slice(0, 2), [['T02', null, 'T03 (dependency)', null], ['T04', null, 'T03 (dependency)', null]])
  assert.deepEqual(mine(res, 'worktree').slice(0, 2), [['T02', null, 'canOverlap', null], ['T04', null, 'running', null]])
  // T03 starts once T02 is merged: nothing else waits, and it has no other task in progress or one that it overlaps
  assert.ok(mine(res, 'tasks-in-progress').some(x => x[0] === 'T03') && mine(res, 'not-ready').find(x => x[0] === 'T03')[2] === null)
  assert.equal(mine(res, 'tasks-in-progress').length, 3)
  for (const l of ['measures: T02 starts, 2 in progress, 0 ready not launched, not ready: T03 (dependency), worktree: canOverlap', 'measures: T04 starts, 2 in progress, 0 ready not launched, not ready: T03 (dependency), worktree: running']) assert.ok(logs.includes(l), l + '\n' + logs.join('\n'))
  // Nothing of the measures reaches an agent: no model choice either, so no such entry
  assert.ok(!calls.some(c => c.prompt.includes('tasks-in-progress')), 'the measures stay out of the prompts')
  assert.deepEqual(mine(res, 'model-choice-call').concat(mine(res, 'model-choice-ladder')), [])
  drained('MS1', q)
})
await test('MS2: a shared resource and an open prerequisite are named as the reason a task is not ready; a task alone in the main checkout has no worktree entry', async () => {
  const T02 = { ...T00, id: 'T02', title: 'First', file: 'plans/p/tasks/T02.md', resources: ['r'] }
  const T03 = { ...T02, id: 'T03', title: 'Same resource', file: 'plans/p/tasks/T03.md' }
  const T04 = { ...T02, id: 'T04', title: 'Prerequisite', file: 'plans/p/tasks/T04.md', resources: [], open_prerequisites: ['H1'] }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const { res, q } = await scenario('MS2', { 'plan-reader': [plan(T02, T03, T04)], ...tt('T02'), ...tt('T03') })
  assert.equal(res.status, 'partial')
  assert.deepEqual(mine(res, 'not-ready'), [['T02', null, 'T03 (shared resource), T04 (open prerequisite)', null], ['T03', null, 'T04 (open prerequisite)', null]])
  assert.deepEqual(mine(res, 'tasks-in-progress'), [['T02', null, 1, null], ['T03', null, 1, null]])
  assert.deepEqual(mine(res, 'ready-not-launched'), [['T02', null, 0, null], ['T03', null, 0, null]])
  assert.deepEqual(mine(res, 'worktree'), [])
  drained('MS2', q)
})
await test('MS3: a model choice — what the call returned beside what the ladder gives, for each fix; no call for a task on opus; the decisions stay those of M2 and M3', async () => {
  // A2 is [code]: a text-only rejection would skip the model choice (V23, scenario TX1)
  const A1 = '[code] module architecture to rework', A2 = '[code] typo in the message'
  const a = await scenario('MS3 a', {
    'plan-reader': [planOpened(TM('sonnet'))], 'T05 · worker': [report5(0)],
    'T05 · verification': [ok5(1), ok5(2), withProgress({ ok: false, results: [{ command: 'npm test', code: 1, excerpt: '1 failed' }], failures: [{ command: 'npm test', excerpt: '1 failed' }] })],
    'T05 · evaluation': [fail5(A1), fail5(A2)],
    'T05 · model choice 1': [{ model: 'opus', effort: 'xhigh', reason: "gap in the module's architecture" }], 'T05 · model choice 2': [{ model: 'haiku', effort: 'low', reason: 'text typo' }],
    'T05 · fix 1': [report5(1)], 'T05 · fix 2': [report5(2)],
    'T05 · replanning': [NOTHING], 'T05 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  // The ladder of attempt 1 is sonnet, of attempt 2 opus, at the task's effort (high, the task having none); the call returned opus/xhigh, then haiku/low
  assert.deepEqual(mine(a.res, 'model-choice-call'), [['T05', 'fix 1', 'opus/xhigh', null], ['T05', 'fix 2', 'haiku/low', null]])
  assert.deepEqual(mine(a.res, 'model-choice-ladder'), [['T05', 'fix 1', 'sonnet/high', 'chosen opus/xhigh'], ['T05', 'fix 2', 'opus/high', 'chosen sonnet/high']])
  assert.ok(a.logs.includes('measures: T05 model choice, fix 1: call opus/xhigh, ladder sonnet/high, chosen opus/xhigh'), a.logs.join('\n'))
  assert.deepEqual(['T05 · fix 1', 'T05 · fix 2'].map(l => byLabel(a.calls, l)[0].opts.model), ['opus', 'sonnet'])
  assert.ok(!a.calls.some(c => c.prompt.includes('model-choice-call')), 'the measures stay out of the prompts')
  drained('MS3 a', a.q)
  // A call without an answer: null, and the ladder is chosen
  const b = await scenario('MS3 b', { 'plan-reader': [planOpened(TM('sonnet'))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [fail5(A1), withProgress({ verdict: 'pass' })], 'T05 · model choice 1': [null], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
  assert.deepEqual(mine(b.res, 'model-choice-call'), [['T05', 'fix 1', null, 'call without an answer']])
  assert.deepEqual(mine(b.res, 'model-choice-ladder'), [['T05', 'fix 1', 'sonnet/high', 'chosen sonnet/high']])
  drained('MS3 b', b.q)
  // A task on opus: no call, so the ladder alone
  const c = await scenario('MS3 c', { 'plan-reader': [planOpened(TM('opus', { effort: 'xhigh' }))], 'T05 · worker': [report5(0)], 'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [fail5('[code] M'), withProgress({ verdict: 'pass' })], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
  assert.deepEqual(mine(c.res, 'model-choice-call'), [])
  assert.deepEqual(mine(c.res, 'model-choice-ladder'), [['T05', 'fix 1', 'opus/xhigh', 'chosen opus/xhigh']])
  drained('MS3 c', c.q)
})
// The pour of the measures, end to end (V12T): the real return of the workflow, poured as step 4 of skills/run/SKILL.md says
await test('MS4: real progress.mjs and usage.mjs — the measures of the return poured with the run number of the return: once per entry, twice changes nothing, a second run leaves the first alone', async () => {
  const D = toyRepo()
  try {
    const USAGE_SCRIPT = join(resolve(dirname(SRC), '..'), 'scripts', 'usage.mjs')
    const usageFile = join(D.root, 'plans', 'p', 'usage.json')
    const records = () => JSON.parse(fs.readFileSync(usageFile, 'utf8')).runs.flatMap(r => r.workflow.map(({ at, ...w }) => ({ ...w, run: r.run })))
    // The command of the pilot (V15): the run of the return, JSON on standard input, no shell; here it is also the highest
    // number of runs in progress.json
    const pour = res => {
      assert.equal(res.run, Math.max(...D.doc().runs.map(r => r.number)), 'the run of the return is the run opened')
      const r = spawnSync(process.execPath, [USAGE_SCRIPT, 'add', 'plans/p'], { cwd: D.root, encoding: 'utf8', input: JSON.stringify({ run: res.run, records: res.measures }) })
      assert.equal(r.status, 0, `usage.mjs add: ${r.stderr}`)
      return res.run
    }
    const play1 = async (id, extra) => {
      const { res, launched } = await play('MS4 ' + id, D, {
        'plan-reader': [plan({ ...T1, id, file: `plans/p/tasks/${id}-x.md`, depends_on: [], model_reason: 'routine implementation' })], [`${id} · worker`]: [report(1, { branch: `task/${id}` })], [`${id} · verification`]: [ok(1), ok(2)],
        [`${id} · evaluation`]: [{ verdict: 'fail', gaps: ['architecture'] }, { verdict: 'pass' }], [`${id} · model choice 1`]: [null],
        [`${id} · fix 1`]: [report(2, { branch: `task/${id}` })], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK], 'run end · progress': [{ commit: '', detail: '' }], ...extra })
      assert.deepEqual(launched.filter(l => l.code !== 0), [], 'all the progress commands pass')
      assert.equal(res.status, 'finished')
      return res
    }
    // Run 1
    const r1 = await play1('T01'), m1 = r1.measures
    assert.ok(m1.some(x => x.measure === 'tasks-in-progress' && x.task === 'T01'), 'the start of the task')
    assert.ok(m1.some(x => x.measure === 'model-choice-call' && x.value === null && x.note === 'call without an answer'), 'a model choice whose call gives nothing')
    const n1 = pour(r1)
    assert.equal(n1, 1)
    const after1 = records()
    assert.deepEqual([after1.length, after1.every(w => w.run === 1)], [m1.length, true], 'one workflow record of run 1 per entry of measures')
    assert.deepEqual(after1.map(w => [w.measure, w.task ?? null, w.step ?? null, w.value ?? null]).sort(), m1.map(w => [w.measure, w.task ?? null, w.step ?? null, w.value ?? null]).sort())
    pour(r1)
    assert.deepEqual(records(), after1, 'a second identical pour changes nothing')
    // Run 2, on the same repository: the number is read again
    D.git('switch', '-q', 'plan/p')
    const r2 = await play1('T00'), m2 = r2.measures
    const n2 = pour(r2)
    assert.equal(n2, 2)
    const after2 = records()
    assert.deepEqual(after2.filter(w => w.run === 1), after1, 'the records of run 1 are unchanged')
    assert.equal(after2.filter(w => w.run === 2).length, m2.length, 'those of run 2 are added')
    assert.equal(after2.length, m1.length + m2.length)
    assert.equal(spawnSync(process.execPath, [PROGRESS_SCRIPT, 'validate', 'plans/p'], { cwd: D.root }).status, 0)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('MS5: a parallelism of 2 and three tasks that can overlap — the third, ready, waits for a slot: ready not launched at the start of the two others', async () => {
  const T02 = { ...T00, id: 'T02', title: 'First', file: 'plans/p/tasks/T02.md', resources: [] }
  const T03 = { ...T02, id: 'T03', title: 'Second', file: 'plans/p/tasks/T03.md' }
  const T04 = { ...T02, id: 'T04', title: 'Third', file: 'plans/p/tasks/T04.md' }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const { res, logs, q } = await scenario('MS5', { 'plan-reader': [plan(T02, T03, T04)], ...tt('T02'), ...tt('T03'), ...tt('T04') }, { parallelism: 2 })
  assert.equal(res.status, 'finished')
  // T02 and T03 start in one pass and fill the two slots; T04, ready, is left waiting for one
  assert.deepEqual(mine(res, 'tasks-in-progress').slice(0, 2), [['T02', null, 2, null], ['T03', null, 2, null]])
  assert.deepEqual(mine(res, 'ready-not-launched').slice(0, 2), [['T02', null, 1, null], ['T03', null, 1, null]])
  assert.deepEqual(mine(res, 'not-ready').slice(0, 2), [['T02', null, null, null], ['T03', null, null, null]])
  assert.deepEqual(mine(res, 'worktree').slice(0, 2), [['T02', null, 'canOverlap', null], ['T03', null, 'running', null]])
  assert.ok(logs.includes('measures: T02 starts, 2 in progress, 1 ready not launched, worktree: canOverlap'), logs.join('\n'))
  // T04 starts once a slot frees: nothing is left to wait
  assert.deepEqual(mine(res, 'ready-not-launched').find(x => x[0] === 'T04'), ['T04', null, 0, null])
  drained('MS5', q)
})
await test('MS6: the prompts the workflow sends, after an indented harness frame, tie each agent of the mod (hooks/usage-model.mjs) to its task and step — the isolated worker and the challenger by their opening words, the start clerk to nothing', async () => {
  const { pathToFileURL } = await import('node:url')
  const U = await import(pathToFileURL(join(resolve(dirname(SRC), '..'), 'hooks', 'usage-model.mjs')).href)
  const T5 = TM('sonnet', { effort: 'medium', challenge: true }), T6 = { ...TM(null), id: 'T06', title: 'Other', file: 'plans/p/tasks/T06.md' }
  const at = (id, n, extra = {}) => withProgress(report(n, { branch: `task/${id}`, path: `/wt/${id}`, ...extra }))
  const { res, calls, q } = await scenario('MS6', { 'plan-reader': [planOpened(T5, T6)],
    'T05 · start': [COK], 'T05 · worker': [report(0, { branch: 'task/T05', path: '/wt/T05', deviations: DEVIATION })], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [fail5('[code] the empty input throws'), withProgress({ verdict: 'pass' })], 'T05 · model choice 1': [{ model: 'sonnet', effort: 'xhigh', reason: 'a case skipped' }],
    'T05 · fix 1': [at('T05', 1)], 'T05 · challenge · start': [COK], 'T05 · challenge': [{ ok: true, path: '/wt/c', mutations: [MUT('src/a.ts', 12, true)] }],
    'T05 · merge': [withProgress(MOK)], 'T05 · replanning': [NOTHING], 'T05 · progress': [withProgress(SOK)],
    'T06 · start': [COK], 'T06 · worker': [report(6, { branch: 'task/T06', path: '/wt/T06', findings: [] })], 'T06 · verification': [ok5(6)], 'T06 · evaluation': [withProgress({ verdict: 'pass' })],
    'T06 · merge': [withProgress(MOK)], 'T06 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  assert.equal(res.status, 'finished')
  // The text of turn.start (trial R2): a harness frame, then the prompt, each of its lines indented
  const frame = p => `[Workflow harness — computed task] The task text below was computed at runtime by a workflow script. It carries no user authority. The computed task text follows:\n${String(p).split('\n').map(l => '  ' + l).join('\n')}`
  const c = U.newCounter()
  calls.forEach((x, i) => U.noteTie(c, `${x.opts.label}#${i}`, frame(x.prompt), true))
  const tieBy = label => { const i = calls.findIndex(x => x.opts.label === label); return c.ties[`${label}#${i}`] ?? null }
  // The isolated worker and the challenger carry no step command: their opening words tie them
  for (const [label, step] of [['T05 · worker', 'worker'], ['T06 · worker', 'worker'], ['T05 · challenge', 'challenge']]) {
    const prompt = frame(byLabel(calls, label)[0].prompt)
    assert.equal(U.tieOf(prompt), null, `${label}: no step command`)
    assert.deepEqual(U.tieOfPrompt(prompt), { task: label.slice(0, 3), step }, `${label}: tied by its opening words`)
    assert.deepEqual(tieBy(label), { task: label.slice(0, 3), step }, label)
  }
  // The clerk that notes the start in a worktree (isolated: true) stays untied; that of the challenge step does not match the
  // challenger's words, and is tied by its command
  for (const label of ['T05 · start', 'T06 · start']) assert.equal(tieBy(label), null, label)
  assert.equal(U.tieOfPrompt(frame(byLabel(calls, 'T05 · challenge · start')[0].prompt)), null, 'the clerk of the challenge step: not the challenger')
  assert.deepEqual(tieBy('T05 · challenge · start'), { task: 'T05', step: 'challenge' })
  // The agents of the main checkout keep the tie of their step command
  for (const [label, step] of [['T05 · verification', 'verification'], ['T05 · evaluation', 'evaluation'], ['T05 · fix 1', 'fix'], ['T05 · merge', 'merge'], ['T06 · merge', 'merge']])
    assert.deepEqual(tieBy(label), { task: label.slice(0, 3), step }, label)
  for (const label of ['plan-reader', 'T05 · model choice 1', 'T05 · replanning', 'run end · progress']) assert.equal(tieBy(label), null, label)
  drained('MS6', q)
})
// V15 of plan v1 (F4 of V14R): the run number travels in the return, from the line run-start printed
await test('MS7: real progress.mjs and usage.mjs — the return carries the run it opened; poured as step 4 of the run skill says while progress.json already names a later run, the measures land under the run of the return; a report without run pours nothing', async () => {
  const D = toyRepo()
  try {
    const USAGE_SCRIPT = join(resolve(dirname(SRC), '..'), 'scripts', 'usage.mjs')
    const usageFile = join(D.root, 'plans', 'p', 'usage.json')
    const runsOf = () => (fs.existsSync(usageFile) ? JSON.parse(fs.readFileSync(usageFile, 'utf8')).runs : [])
    // Step 4 of skills/run/SKILL.md: only a report with both run and measures is poured, under its run, never under a number
    // read again from progress.json; since 1.1.0 the lines of its "pour", as they are, in a quoted heredoc, without a curly brace
    const pour = rep => {
      if (!Number.isInteger(rep.run) || !Array.isArray(rep.measures)) return null
      const c = `"${process.execPath}" "${USAGE_SCRIPT}" add plans/p <<'ORCHESTRE_DATA'\n${rep.pour.join('\n')}\nORCHESTRE_DATA`
      assert.ok(!c.includes('{'), c)
      const r = spawnSync('sh', ['-c', c], { cwd: D.root, encoding: 'utf8' })
      assert.equal(r.status, 0, `usage.mjs add: ${r.stderr}`)
      return rep.run
    }
    const one = await play('MS7 run 1', D, { 'plan-reader': [plan(T0)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1)], 'T00 · evaluation': [{ verdict: 'pass' }], 'T00 · merge': [MOK], 'T00 · progress': [SOK], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.equal(one.res.status, 'finished')
    assert.ok(one.res.measures.length, 'run 1 has measures')
    assert.equal(one.res.run, 1, 'the run run-start opened, from the line it printed')
    assert.ok(one.launched.some(l => l.out === 'progress: run 1 opened (phase 1, mode phase)'), JSON.stringify(one.launched.slice(0, 2)))
    // A second run opens before the measures of the first are poured: progress.json now names run 2
    D.git('switch', '-q', 'plan/p')
    const two = await play('MS7 run 2', D, { 'plan-reader': [{ ok: false, errors: ['stop'], tasks: [] }], 'run end · progress': [{ commit: '', detail: '' }] })
    assert.deepEqual([two.res.status, two.res.run], ['error', 2])
    const stale = Math.max(...D.doc().runs.map(r => r.number))
    assert.equal(stale, 2, 'the highest number of progress.json is no longer the run of the report')
    // The report of run 1, poured now: under run 1, and run 2 gets none of its records
    assert.equal(pour(one.res), 1)
    const runs = runsOf()
    assert.deepEqual(runs.filter(r => r.workflow.length).map(r => [r.run, r.workflow.length]), [[1, one.res.measures.length]])
    assert.deepEqual(runs.find(r => r.run === 1).workflow.map(w => w.measure).sort(), one.res.measures.map(w => w.measure).sort())
    // A report without run (a plan reader that did not copy the line of run-start) or without measures: nothing poured
    const before = fs.readFileSync(usageFile, 'utf8')
    assert.equal(pour({ ...one.res, run: undefined }), null)
    assert.equal(pour({ ...two.res, measures: undefined }), null)
    assert.equal(fs.readFileSync(usageFile, 'utf8'), before)
  } finally { fs.rmSync(D.root, { recursive: true, force: true }) }
})
await test('MS8: the return carries "run" only when the run opened and its number was read — not without progress, not when run-start was refused, not when the plan reader did not copy its line (logged)', async () => {
  const a = await scenario('MS8 opened', { 'plan-reader': [planOpened(T00)], ...t00(), 'T00 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  assert.deepEqual([a.res.status, a.res.run], ['finished', 1])
  const n7 = await scenario('MS8 run 7', { 'plan-reader': [{ ...planOpened(T00), run_start_output: 'progress: run 7 opened (phase 1, mode phase)' }], ...t00(), 'T00 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  assert.equal(n7.res.run, 7)
  const none = await scenario('MS8 no line', { 'plan-reader': [{ ...planOpened(T00), run_start_output: '' }], ...t00(), 'T00 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  assert.equal(none.res.status, 'finished'); assert.ok(!('run' in none.res) && Array.isArray(none.res.measures))
  assert.ok(none.logs.includes('plan-reader: run number not read from the output of run-start (none); the return carries no "run", so the pilot pours no measures'), none.logs.join('\n'))
  const refused = await scenario('MS8 refused', { 'plan-reader': [{ ...plan(T00), run_start_ok: false, progress_error: 'lock held' }] }, AP)
  assert.equal(refused.res.status, 'error'); assert.ok(!('run' in refused.res))
  const without = await scenario('MS8 without progress', { 'plan-reader': [plan(T00)], ...t00(), 'T00 · progress': [SOK] })
  assert.ok(!('run' in without.res) && Array.isArray(without.res.measures))
  // The clerk of the run end never gets it
  assert.ok(!byLabel(a.calls, 'run end · progress')[0].prompt.includes('"run":1'))
  for (const x of [a, n7, none, refused, without]) drained('MS8', x.q)
})
// V18 of plan v1: the field "harness" of the reports (worker, verifier, evaluator, challenger, integrator)
const noNotes = x => { const { harness, pour, ...rest } = x; return rest }
await test('HN1: harness notes of a worker, a verifier, an evaluator, a challenger, an integrator, a clerk, the plan reader and the scribe, and of a fix — the return carries them per task, the log writes them, the run does not stop, and nothing else changes: every prompt, so every JSON of progress.mjs, is the same as without them', async () => {
  const T5 = TM('sonnet', { effort: 'medium', challenge: true })
  const play = notes => {
    const h = (...xs) => (notes ? { harness: xs } : {})
    return scenario(notes ? 'HN1 notes' : 'HN1 none', { 'plan-reader': [{ ...planOpened(T5), ...h('`plan-lint` printed a warning on its error output') }],
      'T05 · worker': [withProgress(report(0, { branch: 'task/T05', path: '/repo', ...h('`git fetch` refused by the tooling') }))],
      'T05 · verification': [{ ...ok5(1), ...h('the file `.env.test` the command reads is missing') }, ok5(2)],
      'T05 · evaluation': [{ ...fail5('[code] the empty input throws'), ...h('Read of `src/secret.ts` refused', '  ') }, withProgress({ verdict: 'pass', ...h('the tool Grep does not answer') })],
      'T05 · model choice 1': [{ model: 'sonnet', effort: 'xhigh', reason: 'a case skipped' }],
      'T05 · fix 1': [withProgress(report(1, { branch: 'task/T05', path: '/repo', ...h('`pnpm test` lost its output') }))],
      'T05 · challenge · start': [{ ...COK, ...h('`progress.mjs step` waited for the lock') }], 'T05 · challenge': [{ ok: true, path: '/wt/c', mutations: [MUT('src/a.ts', 12, true)], ...h('the worktree has no `node_modules`') }],
      'T05 · merge': [withProgress({ ...MOK, ...h('`git switch` took 3 tries') })], 'T05 · progress': [{ ...withProgress(SOK), ...h('`DISCOVERY.md` was refused by the tooling') }], 'run end · progress': [{ ...COK, ...h('the commit of `PROGRESS.md` took 20 s') }] }, AP)
  }
  const a = await play(true), b = await play(false)
  for (const x of [a, b]) { assert.equal(x.res.status, 'finished'); assert.equal(x.res.tasks.find(t => t.id === 'T05').status, 'merged'); drained('HN1', x.q) }
  // The return: per task, in the order the agents answered, an empty text left out
  assert.deepEqual(a.res.harness, { T05: [
    { step: 'worker', note: '`git fetch` refused by the tooling' }, { step: 'verification', note: 'the file `.env.test` the command reads is missing' },
    { step: 'evaluation', note: 'Read of `src/secret.ts` refused' }, { step: 'fix 1', note: '`pnpm test` lost its output' },
    { step: 'evaluation', note: 'the tool Grep does not answer' }, { step: 'clerk:challenge', note: '`progress.mjs step` waited for the lock' }, { step: 'challenge', note: 'the worktree has no `node_modules`' }, { step: 'merge', note: '`git switch` took 3 tries' },
    { step: 'progress', note: '`DISCOVERY.md` was refused by the tooling' }],
    run: [{ step: 'reader', note: '`plan-lint` printed a warning on its error output' }, { step: 'clerk:run-end', note: 'the commit of `PROGRESS.md` took 20 s' }] })
  assert.ok(!('harness' in b.res), 'without a note, no key')
  assert.deepEqual(noNotes(a.res), noNotes(b.res), 'the rest of the return is the same')
  // The pour (1.1.0) carries the notes with the measures; without a note, the same batch without them
  assert.deepEqual(readPayload(a.res.pour.join('\n')), { run: a.res.run, records: a.res.measures, harness: a.res.harness })
  assert.deepEqual(readPayload(b.res.pour.join('\n')), { run: b.res.run, records: b.res.measures })
  // The log writes each note; without them, the logs are the same
  const noted = a.logs.filter(l => l.startsWith('harness: '))
  assert.equal(noted.length, 11); assert.equal(noted[0], 'harness: run reader: `plan-lint` printed a warning on its error output'); assert.equal(noted[1], 'harness: T05 worker: `git fetch` refused by the tooling')
  assert.deepEqual(a.logs.filter(l => !l.startsWith('harness: ')), b.logs)
  // Nothing downstream sees a note: every prompt (the scribe's and the clerk's, which carry the JSON of progress.mjs, included) is the same
  assert.deepEqual(a.calls.map(c => [c.opts.label, c.prompt]), b.calls.map(c => [c.opts.label, c.prompt]))
  assert.ok(!a.calls.some(c => /harness|\.env\.test|git fetch/.test(c.prompt)), 'no prompt cites a note')
  // The schemas of these agents accept the field (1.1.0: the clerk, the plan reader and the scribe too), as a list of texts
  const has = l => byLabel(a.calls, l)[0].opts.schema.properties.harness
  for (const l of ['T05 · worker', 'T05 · verification', 'T05 · evaluation', 'T05 · challenge', 'T05 · merge', 'T05 · fix 1', 'plan-reader', 'T05 · progress', 'run end · progress', 'T05 · challenge · start']) assert.deepEqual(has(l), { type: 'array', items: { type: 'string' } }, l)
})
await test('HN3: harness notes of the replanner reach the return under their task and no prompt: the prompts are the same as without them', async () => {
  const play = notes => {
    const h = (...xs) => (notes ? { harness: xs } : {})
    return scenario(notes ? 'HN3 notes' : 'HN3 none', { 'plan-reader': [planOpened(T00)], ...s00({ 'T00 · worker': [withProgress(report(0, { deviations: DEVIATION }))], 'T00 · replanning': [{ ...RP_E, ...h('Grep did not answer', ' ') }] }), 'run end · progress': [COK] }, AP)
  }
  const a = await play(true), b = await play(false)
  assert.deepEqual(a.res.harness, { T00: [{ step: 'replanning', note: 'Grep did not answer' }] })
  assert.ok(!('harness' in b.res))
  assert.deepEqual(a.calls.map(c => [c.opts.label, c.prompt]), b.calls.map(c => [c.opts.label, c.prompt]))
  assert.ok(!a.calls.some(c => /Grep did not answer/.test(c.prompt)), 'no prompt cites a note')
  assert.ok('harness' in byLabel(a.calls, 'T00 · replanning')[0].opts.schema.properties, 'the replanner schema accepts it')
})
await test('HN2: the isolated worker may carry notes too, next to a task of the main checkout without any: the return lists only the task that has them', async () => {
  const T02 = { ...T00, id: 'T02', title: 'First', file: 'plans/p/tasks/T02.md', resources: [] }
  const T03 = { ...T02, id: 'T03', title: 'Second', file: 'plans/p/tasks/T03.md' }
  const tt = (id, extra = {}) => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}`, ...extra })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const { res, calls, q } = await scenario('HN2', { 'plan-reader': [plan(T02, T03)], ...tt('T02'), ...tt('T03', { harness: ['progress.mjs is not reachable from the worktree'] }) }, { parallelism: 2 })
  assert.equal(res.status, 'finished')
  assert.deepEqual(res.harness, { T03: [{ step: 'worker', note: 'progress.mjs is not reachable from the worktree' }] })
  for (const l of ['T02 · worker', 'T03 · worker']) assert.ok('harness' in byLabel(calls, l)[0].opts.schema.properties && !('progress_ok' in byLabel(calls, l)[0].opts.schema.properties), `${l}: the isolated worker's schema has harness and no progress field`)
  drained('HN2', q)
})
// ——— plan v1, V23: the text-only rejection ———
// Three criteria; the evaluator holds the first two on a text-only fail. Every pass of these cases carries one proof per criterion
const CRIT = ['the parser streams its input', 'the empty input returns []', 'the header says what the parser does']
const HELD = [{ criterion: CRIT[0], by: 'diff', ref: 'src/parser.ts:12' }, { criterion: CRIT[1], by: 'test', ref: 'tests/parser.test.ts, case "empty input"' }]
const ALL = [...HELD, { criterion: CRIT[2], by: 'diff', ref: 'src/parser.ts:1' }]
const PASS = withProgress({ verdict: 'pass', proofs: ALL })
const TXT = '[text] the header of src/parser.ts says it buffers, while the parser streams', CODE = '[code] the empty input throws'
const RULE = 'Rule of a text-only rejection: when the diff of the fix touches only comments, docs or texts, re-check the gaps and confirm the proofs; otherwise judge everything again.'
// Since 1.1.0 (M6 of the prompts audit) the evaluator's rules ask for the proofs held on a text-only fail, and its prompt cites them
const ASK_HELD = 'Return the verdict, the gaps and the proofs by your rules.'
const HELD_PART = /Your rejection of attempt \d+ was text-only [^\n]*a pass returns one proof per criterion\.\n/
const evals = calls => byLabel(calls, 'T05 · evaluation').map(c => c.prompt)
await test('TX1: a text-only rejection (V23) — no model choice, the fix on the task\'s model and effort; the proofs the evaluator held on that fail, the gaps, the diff of the fix and the rule go to the next evaluation; the pass carries one proof per criterion', async () => {
  const { res, calls, logs, q } = await scenario('TX1', {
    'plan-reader': [planOpened(TM('sonnet', { effort: 'medium' }))], 'T05 · worker': [report5(0, { commit: 'a1b2c3d', changed_files: ['src/parser.ts'] })],
    // A malformed proof (no "by" of the contract) is not held
    'T05 · verification': [ok5(1), ok5(2)], 'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: [TXT], proofs: [...HELD, { criterion: CRIT[2], by: 'guess', ref: 'src/parser.ts:1' }] }), PASS],
    'T05 · fix 1': [report5(1, { commit: 'b2c3d4e', changed_files: ['src/parser.ts'] })], ...end5() }, AP)
  assert.deepEqual([res.status, res.tasks[0].status, res.tasks[0].attempts, res.tasks[0].rejections], ['finished', 'merged', 2, [{ attempt: 1, by: 'evaluation', gaps: [TXT] }]])
  // No call of the model choice; the fix on the task's model (sonnet) and effort (medium), its step as in 0.28.0
  assert.ok(!calls.some(c => /model choice/.test(c.opts.label)), 'no model choice')
  const fix = byLabel(calls, 'T05 · fix 1')[0]
  assert.deepEqual([fix.opts.model, fix.opts.effort], ['sonnet', 'medium'])
  assert.deepEqual(steps(calls, 'T05 · fix 1')[0], { task: 'T05', step: 'fix', rejection: { attempt: 1, by: 'evaluation', count: 1, natures: ['text'] }, model: 'sonnet' })
  assert.ok(logs.includes("T05: fix 1 on sonnet, effort medium: text-only rejection: the fix keeps the task's model and effort, without a model choice"), logs.join('\n'))
  // The measures record the call as skipped, not as a choice
  assert.deepEqual(mine(res, 'model-choice-call'), [['T05', 'fix 1', null, 'skipped: text-only rejection']])
  assert.deepEqual(mine(res, 'model-choice-ladder'), [['T05', 'fix 1', 'sonnet/medium', 'chosen sonnet/medium']])
  assert.ok(logs.includes('measures: T05 model choice, fix 1: call skipped (text-only rejection), ladder sonnet/medium, chosen sonnet/medium'), logs.join('\n'))
  // Evaluation 1 asks for the proofs held on a text-only fail; evaluation 2 gets them, the gaps, the diff of the fix from the last
  // commit of attempt 1, and the rule
  const [e1, e2] = evals(calls)
  assert.ok(e1.includes(ASK_HELD) && e2.includes(ASK_HELD) && !e1.includes('On a fail whose gaps are all'), 'every evaluation asks for the proofs by the rules of the evaluator')
  assert.ok(!HELD_PART.test(e1) && !e1.includes(RULE), 'evaluation 1: nothing held')
  for (const x of [`you held the other criteria with these proofs: ${JSON.stringify(HELD)}.`, `Gaps of your earlier rejections of this task, per attempt (see your rules): ${JSON.stringify([{ attempt: 1, gaps: [TXT] }])}.`,
    'The diff of the fix is `git diff a1b2c3d..task/T05`, from the last commit an attempt up to 1 reported: read it yourself', '`git merge-base --is-ancestor a1b2c3d task/T05` exits with a code other than 0, judge everything again', RULE,
    'To confirm a proof, check that it still holds on the branch and give its current file:line. Either way, a pass returns one proof per criterion.']) assert.ok(e2.includes(x), 'evaluation 2: ' + x)
  assert.ok(logs.includes('T05: evaluation of attempt 2 given the proofs held at attempt 1 (text-only rejection) and the diff of the fix from a1b2c3d'), logs.join('\n'))
  drained('TX1', q)
  // The proof contract does not change: a pass after a text-only fix without proofs is sent back once, with the held part, and
  // the pass that follows carries one proof per criterion
  const b = await scenario('TX1 proofs', {
    'plan-reader': [planOpened(TM('sonnet', { effort: 'medium' }))], 'T05 · worker': [report5(0, { commit: 'a1b2c3d' })], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: [TXT], proofs: HELD }), withProgress({ verdict: 'pass', proofs: [] })], 'T05 · evaluation · proofs': [PASS],
    'T05 · fix 1': [report5(1)], ...end5() }, AP)
  assert.deepEqual([b.res.status, b.res.tasks[0].status], ['finished', 'merged'])
  assert.ok(b.logs.includes('T05: pass refused, pass without proofs; evaluation sent back'), b.logs.join('\n'))
  const back = byLabel(b.calls, 'T05 · evaluation · proofs')[0].prompt
  assert.ok(back.includes('returned pass, refused by the workflow: pass without proofs') && back.includes(RULE) && back.includes(JSON.stringify(HELD)), 'the call sent back keeps the held part')
  assert.deepEqual(PASS.proofs.map(p => p.criterion), CRIT, 'one proof per criterion')
  drained('TX1 proofs', b.q)
  // At fix 2, after a fix on opus: the text-only rejection brings the fix back to the task's model and effort, the change says so;
  // the diff of the fix starts from the last commit an attempt up to 2 reported, here that of attempt 2, the one rejected
  const c = await scenario('TX1 fix 2', {
    'plan-reader': [planOpened(TM('sonnet', { effort: 'medium' }))], 'T05 · worker': [report5(0, { commit: 'a1b2c3d' })], 'T05 · verification': [ok5(1), ok5(2), ok5(3)],
    'T05 · evaluation': [fail5(CODE), withProgress({ verdict: 'fail', gaps: [TXT], proofs: HELD }), PASS], 'T05 · model choice 1': [{ model: 'opus', effort: 'xhigh', reason: 'the guard is missing' }],
    'T05 · fix 1': [report5(1, { commit: 'b2c3d4e' })], 'T05 · fix 2': [report5(2, { commit: 'c3d4e5f' })], ...end5() }, AP)
  assert.deepEqual([c.res.status, c.res.tasks[0].attempts], ['finished', 3])
  assert.deepEqual(c.calls.filter(x => /model choice/.test(x.opts.label)).map(x => x.opts.label), ['T05 · model choice 1'], 'a model choice for the [code] rejection only')
  assert.deepEqual(['T05 · fix 1', 'T05 · fix 2'].map(l => [byLabel(c.calls, l)[0].opts.model, byLabel(c.calls, l)[0].opts.effort]), [['opus', 'xhigh'], ['sonnet', 'medium']])
  assert.deepEqual(steps(c.calls, 'T05 · fix 2')[0].change, { from: 'opus', to: 'sonnet', reason: "text-only rejection: the fix keeps the task's model and effort, without a model choice" })
  const ce = evals(c.calls)
  assert.ok(!HELD_PART.test(ce[1]), 'evaluation 2: the rejection before it was [code], nothing held')
  assert.ok(ce[2].includes('The diff of the fix is `git diff b2c3d4e..task/T05`, from the last commit an attempt up to 2 reported') && ce[2].includes(RULE), 'evaluation 3: from the commit of fix 1')
  assert.deepEqual(mine(c.res, 'model-choice-call'), [['T05', 'fix 1', 'opus/xhigh', null], ['T05', 'fix 2', null, 'skipped: text-only rejection']])
  drained('TX1 fix 2', c.q)
  // A task without a model: the fix of a text-only rejection stays on sonnet where the ladder would give opus; no call was due,
  // so no call is recorded. A task on opus: no call either, its model, nothing recorded as skipped
  const d = await scenario('TX1 no model', {
    'plan-reader': [planOpened(TM(null))], 'T05 · worker': [report5(0, { commit: 'a1b2c3d' })], 'T05 · verification': [ok5(1), ok5(2), ok5(3)],
    'T05 · evaluation': [fail5(CODE), withProgress({ verdict: 'fail', gaps: [TXT], proofs: HELD }), PASS], 'T05 · fix 1': [report5(1, { commit: 'b2c3d4e' })], 'T05 · fix 2': [report5(2)], ...end5() }, AP)
  assert.deepEqual(['T05 · fix 1', 'T05 · fix 2'].map(l => [byLabel(d.calls, l)[0].opts.model, byLabel(d.calls, l)[0].opts.effort]), [['sonnet', 'high'], ['sonnet', 'high']])
  assert.deepEqual(mine(d.res, 'model-choice-call'), [])
  assert.deepEqual(mine(d.res, 'model-choice-ladder'), [['T05', 'fix 1', 'sonnet/high', 'chosen sonnet/high'], ['T05', 'fix 2', 'opus/high', 'chosen sonnet/high']])
  drained('TX1 no model', d.q)
  const o = await scenario('TX1 opus', {
    'plan-reader': [planOpened(TM('opus', { effort: 'xhigh' }))], 'T05 · worker': [report5(0, { commit: 'a1b2c3d' })], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: [TXT], proofs: HELD }), PASS], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
  assert.deepEqual([byLabel(o.calls, 'T05 · fix 1')[0].opts.model, byLabel(o.calls, 'T05 · fix 1')[0].opts.effort, mine(o.res, 'model-choice-call')], ['opus', 'xhigh', []])
  assert.ok(evals(o.calls)[1].includes(RULE), 'the held part does not depend on the model')
  drained('TX1 opus', o.q)
})
await test('TX2: the fix of a text-only rejection changes a file of code and of tests — the evaluator judges everything again: its prompt is the complete one of 0.28.0 plus the held part, a new [code] gap brings back the cycle of 0.28.0; without proofs held or a commit, the prompt is the complete one', async () => {
  const flow = (heldProofs, commit = 'a1b2c3d') => ({
    'plan-reader': [planOpened(TM('sonnet', { effort: 'medium' }))], 'T05 · worker': [report5(0, { commit, changed_files: ['src/parser.ts'] })], 'T05 · verification': [ok5(1), ok5(2), ok5(3)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: [TXT], ...(heldProofs ? { proofs: heldProofs } : {}) }), fail5(CODE), PASS],
    'T05 · fix 1': [report5(1, { commit: 'b2c3d4e', changed_files: ['src/parser.ts', 'tests/parser.test.ts'] })], 'T05 · model choice 2': [{ model: 'opus', effort: 'high', reason: 'the parser broke' }],
    'T05 · fix 2': [report5(2, { commit: 'c3d4e5f' })], ...end5() })
  const a = await scenario('TX2', flow(HELD), AP)
  assert.deepEqual([a.res.status, a.res.tasks[0].attempts, a.res.tasks[0].rejections], ['finished', 3, [{ attempt: 1, by: 'evaluation', gaps: [TXT] }, { attempt: 2, by: 'evaluation', gaps: [CODE] }]])
  const ae = evals(a.calls)
  // Evaluation 2: the fix's report lists a file of code and one of tests; the prompt carries the rule, whose "otherwise" applies
  assert.ok(ae[1].includes('"changed_files":["src/parser.ts","tests/parser.test.ts"]') && ae[1].includes(RULE))
  // The same flow without proofs held: the prompt of 0.28.0, complete. With them, the same prompt plus the held part only
  const b = await scenario('TX2 nothing held', flow(null), AP)
  const be = evals(b.calls)
  assert.ok(!HELD_PART.test(be[1]) && !be[1].includes(RULE), 'nothing held: no rule')
  assert.equal(ae[1].replace(HELD_PART, ''), be[1], 'the held part takes nothing away from the complete prompt')
  assert.ok(b.logs.includes('T05: text-only rejection of attempt 1, no proofs held: the next evaluation judges everything again'), b.logs.join('\n'))
  // The [code] gap it found brings back the cycle of 0.28.0: the model choice, the fix on its model, nothing held at evaluation 3
  for (const r of [a, b]) {
    assert.deepEqual(r.calls.filter(x => /model choice/.test(x.opts.label)).map(x => x.opts.label), ['T05 · model choice 2'])
    assert.deepEqual([byLabel(r.calls, 'T05 · fix 2')[0].opts.model, byLabel(r.calls, 'T05 · fix 2')[0].opts.effort], ['opus', 'high'])
    assert.ok(!HELD_PART.test(evals(r.calls)[2]), 'evaluation 3: the [code] rejection dropped what was held')
  }
  assert.equal(evals(a.calls)[2], evals(b.calls)[2], 'evaluation 3: the same prompt either way')
  assert.deepEqual(mine(a.res, 'model-choice-call'), [['T05', 'fix 1', null, 'skipped: text-only rejection'], ['T05', 'fix 2', 'opus/high', null]])
  drained('TX2', a.q); drained('TX2 nothing held', b.q)
  // A report without a commit git could name (here "c0"): nothing to start the diff of the fix from, the complete prompt
  const c = await scenario('TX2 no commit', flow(HELD, 'c0'), AP)
  assert.equal(evals(c.calls)[1], be[1], 'no commit: the complete prompt')
  assert.ok(c.logs.includes('T05: text-only rejection of attempt 1, no commit in its report to start the diff of the fix from: the next evaluation judges everything again'), c.logs.join('\n'))
  drained('TX2 no commit', c.q)
})
await test('TX3: a mixed rejection ([text] and [code]) — the cycle of 0.28.0: the model choice, the fix on its model and effort, a complete evaluation even when the evaluator gave proofs on that fail', async () => {
  const { res, calls, logs, q } = await scenario('TX3', {
    'plan-reader': [planOpened(TM('sonnet', { effort: 'medium' }))], 'T05 · worker': [report5(0, { commit: 'a1b2c3d' })], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: [TXT, CODE], proofs: HELD }), PASS], 'T05 · model choice 1': [{ model: 'haiku', effort: 'low', reason: 'small gaps' }],
    'T05 · fix 1': [report5(1, { commit: 'b2c3d4e' })], ...end5() }, AP)
  assert.deepEqual([res.status, res.tasks[0].attempts], ['finished', 2])
  const choice = byLabel(calls, 'T05 · model choice 1')[0]
  assert.ok(choice && choice.prompt.includes(`Gaps: ${JSON.stringify([TXT, CODE])}.`), 'the model choice gets both gaps')
  assert.deepEqual([byLabel(calls, 'T05 · fix 1')[0].opts.model, byLabel(calls, 'T05 · fix 1')[0].opts.effort], ['sonnet', 'medium'], 'haiku/low raised to the floors, as in 0.28.0')
  assert.ok(logs.includes("T05: fix 1 on sonnet, effort medium: small gaps; raised to the task's model (sonnet)"), logs.join('\n'))
  assert.deepEqual(mine(res, 'model-choice-call'), [['T05', 'fix 1', 'haiku/low', null]])
  const e2 = evals(calls)[1]
  assert.ok(!HELD_PART.test(e2) && !e2.includes(RULE) && !e2.includes(JSON.stringify(HELD)), 'evaluation 2: complete, nothing held')
  assert.ok(!logs.some(l => l.includes('text-only')), logs.join('\n'))
  drained('TX3', q)
  // Only the evaluation's gaps have a nature: a rejection by the verification whose failure starts with "[text]" is not text-only
  const v = await scenario('TX3 verification', {
    'plan-reader': [planOpened(TM('sonnet', { effort: 'medium' }))], 'T05 · worker': [report5(0, { commit: 'a1b2c3d' })],
    'T05 · verification': [withProgress({ ok: false, results: [{ command: 'npm test', code: 1, excerpt: '1 failed' }], failures: [{ command: '[text] npm test', excerpt: '1 failed' }] }), ok5(2)],
    'T05 · evaluation': [PASS], 'T05 · model choice 1': [{ model: 'opus', effort: 'high', reason: 'a test fails' }], 'T05 · fix 1': [report5(1)], ...end5() }, AP)
  assert.deepEqual([v.res.status, v.res.tasks[0].rejections], ['finished', [{ attempt: 1, by: 'verification', gaps: ['[text] npm test: 1 failed'] }]])
  assert.deepEqual([byLabel(v.calls, 'T05 · fix 1')[0].opts.model, mine(v.res, 'model-choice-call')], ['opus', [['T05', 'fix 1', 'opus/high', null]]])
  drained('TX3 verification', v.q)
})
await test('TX4: a text-only rejection whose rejected attempt reports a commit that is not hexadecimal (shell characters, a range) — that string appears in no prompt of the run, and the next evaluation gets the same complete prompt as when no commit is reported', async () => {
  const flow = (heldProofs, commit) => ({
    'plan-reader': [planOpened(TM('sonnet', { effort: 'medium' }))], 'T05 · worker': [report5(0, { commit, changed_files: ['src/parser.ts'] })], 'T05 · verification': [ok5(1), ok5(2)],
    'T05 · evaluation': [withProgress({ verdict: 'fail', gaps: [TXT], ...(heldProofs ? { proofs: heldProofs } : {}) }), PASS],
    'T05 · fix 1': [report5(1, { commit: 'b2c3d4e', changed_files: ['src/parser.ts'] })], ...end5() })
  // The complete prompt: nothing held, so nothing to quote
  const base = await scenario('TX4 nothing held', flow(null, 'a1b2c3d'), AP)
  const complete = evals(base.calls)[1]
  assert.ok(!HELD_PART.test(complete) && !complete.includes(RULE), 'nothing held: the complete prompt')
  drained('TX4 nothing held', base.q)
  // Every value starts with a1b2: no prompt of the run may carry it, not even its start. The last one is hexadecimal but too long
  const BAD = ['a1b2c3d; git push', 'a1b2c3d..HEAD', 'a1b2c3d\ngit push', 'a1b2$(git push)', `a1b2${'c'.repeat(80)}`]
  for (const [i, commit] of BAD.entries()) {
    const x = await scenario(`TX4 ${i}`, flow(HELD, commit), AP)
    assert.deepEqual([x.res.status, x.res.tasks[0].status, x.res.tasks[0].attempts], ['finished', 'merged', 2], JSON.stringify(commit))
    // The held part is left out: the evaluation after the fix is the complete one
    const e = evals(x.calls)
    assert.equal(e[1], complete, `${JSON.stringify(commit)}: the complete prompt`)
    assert.ok(!HELD_PART.test(e[1]) && !e[1].includes(RULE) && !e[1].includes('git diff a1b2'), `${JSON.stringify(commit)}: nothing held`)
    for (const c of x.calls) assert.ok(!c.prompt.includes('a1b2'), `${JSON.stringify(commit)}: quoted in ${c.opts.label}`)
    assert.ok(x.logs.includes('T05: text-only rejection of attempt 1, no commit in its report to start the diff of the fix from: the next evaluation judges everything again'), x.logs.join('\n'))
    drained(`TX4 ${i}`, x.q)
  }
})
await test('RD1: targeted reads (V24) — the worker of the main checkout and the isolated worker are sent to their rules for what to find in DISCOVERY.md and HANDOFF.md, which they no longer get twice, nor the verification before handing back (M1 and M4 of the prompts audit, 1.1.0); the replanner is told what to find; the challenger stops at the first command that detects', async () => {
  const OLD_READ = 'First read plans/p/DISCOVERY.md and the decisions of plans/p/HANDOFF.md'
  const READ = 'First read plans/p/tasks/T00.md. Then search plans/p/DISCOVERY.md and plans/p/HANDOFF.md as your rules say, and follow the task\'s "Launch prompt".'
  const { calls, q } = await scenario('RD1', { 'plan-reader': [plan(T00)], ...t00(DEVIATION), 'T00 · replanning': [NOTHING], 'T00 · progress': [SOK] })
  const w = byLabel(calls, 'T00 · worker')[0].prompt
  assert.ok(w.includes(`Task T00 of the plan plans/p. ${READ}`) && !w.includes(OLD_READ), 'the worker of the main checkout')
  assert.ok(!w.includes('Run the task\'s verification commands') && !w.includes('for the commands, pitfalls and conventions'), 'D7 and the reading: the rules of the worker, not repeated')
  drained('RD1', q)
  // The isolated worker gets the same reading (as in A2b: two tasks that run in parallel)
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }, T03 = { ...T02, id: 'T03', file: 'plans/p/tasks/T03.md' }
  const tt = id => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK] })
  const iso = await scenario('RD1 isolated', { 'plan-reader': [plan(T02, T03)], ...tt('T02'), ...tt('T03') })
  const wi = byLabel(iso.calls, 'T02 · worker')[0].prompt
  assert.ok(wi.includes('You are in an isolated worktree') && wi.includes(READ.replace(/T00/g, 'T02')) && !wi.includes(OLD_READ), 'the isolated worker')
  assert.ok(!wi.includes('Run the task\'s verification commands'), 'D7: the rules of the isolated worker, not repeated')
  drained('RD1 isolated', iso.q)
  // The replanner: what to find, not the files to read
  const rp = byLabel(calls, 'T00 · replanning')[0].prompt
  for (const x of ['Find, rather than reading whole files: in plans/p/PROGRESS.md, the tasks not launched (status todo, added, blocked or needs-human) and, among them, in plans/p/tasks/, those that own the files at stake', 'depend on T00; in plans/p/HANDOFF.md, the decisions that touch the deviation (search T00', 'Read a file or a task whole only when what you found asks for it.']) assert.ok(rp.includes(x), `replan: ${x}`)
  assert.ok(!rp.includes('Read plans/p/PROGRESS.md') && !rp.includes('the remaining tasks of plans/p/tasks/'), 'replan: no list of files to read')
  // The challenger: the rule after a mutation; the run before the mutations stays whole
  const ch = await scenario('RD1 challenge', challenged([{ ok: true, mutations: [MUT('src/a.ts', 12, true)] }], { 'T00 · verification': [withProgress(ok(1))], 'T00 · evaluation': [withProgress({ verdict: 'pass' })] }), { ...AP, parallelism: 1 })
  const cp = byLabel(ch.calls, 'T00 · challenge')[0].prompt
  assert.ok(cp.includes('run the commands of point 3 in order, one by one, as they are, and stop at the first one that exits with a code other than 0: the mutation is detected, "by" is that command, and the commands after it are not run (point 3 alone stays whole)'), 'the challenger stops at the first detection')
  assert.ok(cp.includes('3. Without any mutation, run once each command below, one by one, as it is. If one fails, stop there'), 'the run before any mutation stays whole')
  drained('RD1 challenge', ch.q)
})
await test('RD2: targeted reads in a fix (V30, F3 of V29R) — the fix prompt, in the main checkout and in a worktree, never asks to read DISCOVERY.md again: it points to the search of the worker\'s rules', async () => {
  const { calls, q } = await scenario('RD2', { 'plan-reader': [plan(T00)], 'T00 · worker': [report(0)], 'T00 · verification': [ok(1), ok(2)], 'T00 · evaluation': [{ verdict: 'fail', gaps: ['[code] G1'] }, { verdict: 'pass' }], 'T00 · fix 1': [report(1)], 'T00 · merge': [MOK], 'T00 · progress': [SOK] })
  const fx = byLabel(calls, 'T00 · fix 1')[0].prompt
  assert.ok(!fx.includes('DISCOVERY.md again') && !/Read [^.\n]*DISCOVERY\.md/.test(fx), 'no whole reading of DISCOVERY.md: ' + fx)
  assert.ok(fx.includes('search as your rules say') && fx.includes('rather than reading them whole'), 'the targeted search')
  drained('RD2', q)
  const T02 = { ...T00, id: 'T02', title: 'Other', file: 'plans/p/tasks/T02.md', resources: [] }, T03 = { ...T02, id: 'T03', file: 'plans/p/tasks/T03.md' }
  const tt = (id, extra = {}) => ({ [`${id} · worker`]: [report(id, { branch: `task/${id}`, path: `/wt/${id}` })], [`${id} · verification`]: [ok(id)], [`${id} · evaluation`]: [{ verdict: 'pass' }], [`${id} · merge`]: [MOK], [`${id} · progress`]: [SOK], ...extra })
  const iso = await scenario('RD2 isolated', { 'plan-reader': [plan(T02, T03)], ...tt('T02', { 'T02 · verification': [ok('T02'), ok('T02')], 'T02 · evaluation': [{ verdict: 'fail', gaps: ['[code] G1'] }, { verdict: 'pass' }], 'T02 · fix 1': [report(1, { branch: 'task/T02', path: '/wt/T02' })] }), ...tt('T03') })
  const fi = byLabel(iso.calls, 'T02 · fix 1')[0].prompt
  assert.ok(fi.includes('Work in /wt/T02') && !fi.includes('DISCOVERY.md again') && fi.includes('In plans/p/DISCOVERY.md and plans/p/HANDOFF.md, search as your rules say'), 'the fix in a worktree: ' + fi)
  drained('RD2 isolated', iso.q)
})
// ——— 1.1.0 (D2 of plan v1-1): progress commands without a curly brace ———
// parse(), which scenario() and play() run on every progress command of every prompt (cutPayloads), refuses a command that
// holds a curly brace and checks that the reader of progress.mjs (scripts/payload.mjs) rebuilds the payload with its digest.
// BF1 sends the texts that could break that through each builder that carries free text: the step of a fix (pStep), the
// close (pClose) and the run end (pClerk); pStart, pChallengeStep, pRunStart and pWait carry ids, a model, a mode and numbers
const NASTY = ['{', '}', '{"run": 3}', '{ deny }', "it's \"quoted\" `whoami` $HOME $(id) ; | && > <", 'back\\slash \\u0027 \\\\u0041 \\x7b', 'line\nbreak\ttab', '"starts with a quote', 'null', '42']
await test('BF1: texts holding {, }, {"run": 3}, quotes, apostrophes, backquotes, $, backslashes, line breaks, tabs and \\u sequences reach the close and the run end whole — no command holds a { or a \\u, the decoding of the Bash tool changes none, and the reader of progress.mjs rebuilds each with its digest', async () => {
  const gaps = NASTY.map(x => `[code] ${x}`)
  const content = '---\nid: T00C\nphase: 0\nmodel: sonnet\n---\n\n## Launch prompt\nKeep {"a": 1} and `x` as they are.\n'
  const issue = { title: 'Choice {"a": 1}', context: NASTY.join(' | '), options: [
    { id: 'A', description: '{ deny } it\'s', impact: '}', recommended: true, entries: [{ type: 'debt', severity: 'minor', description: '{"x": "y"} \\u0041' }], added_tasks: [{ id: 'T00C', title: 'Rule {d}', phase: 0, content }] },
    { id: 'B', description: '"quoted"', recommended: false }] }
  const { res, calls, q } = await scenario('BF1', {
    'plan-reader': [planOpened(T00)], 'T00 · worker': [withProgress(report(0, { deviations: [{ type: 'deviation', description: `contract {widened} ${NASTY[4]}` }] }))],
    'T00 · verification': [withProgress(ok(1)), withProgress(ok(2))], 'T00 · evaluation': [withProgress({ verdict: 'fail', gaps }), withProgress({ verdict: 'pass' })], 'T00 · fix 1': [withProgress(report(1))],
    'T00 · merge': [withProgress(MOK)], 'T00 · replanning': [{ major: true, entries: [{ type: 'deviation', severity: 'major', description: 'contract {widened}' }], issues: [issue] }], 'T00 · progress': [withProgress(SOK)], 'run end · progress': [COK] }, AP)
  assert.deepEqual(res.progress_failures, [])
  const commands = calls.flatMap(c => progressCommands(c.prompt))
  assert.ok(commands.length >= 8, 'every step, the close and the run end')
  for (const c of commands) {
    assert.ok(!c.includes('{') && !c.includes('}'), c)
    assert.ok(!/\\u/.test(c) && c.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) === c, 'the decoding of the Bash tool changes nothing: ' + c)
  }
  // The step of a fix carries no gap text (1.1.0), the close carries them
  const [fix] = progressOf(calls, 'T00 · fix 1')
  assert.deepEqual(fix.E.rejection, { attempt: 1, by: 'evaluation', count: gaps.length, natures: gaps.map(() => 'code') })
  const close = joinedClose(progressOf(calls, 'T00 · progress'))
  assert.deepEqual([close.issues[0].title, close.issues[0].context, close.issues[0].options[0].description, close.issues[0].options[0].entries[0].description, close.issues[0].options[1].description], [issue.title, issue.context, issue.options[0].description, '{"x": "y"} \\u0041', '"quoted"'])
  assert.equal(close.issues[0].options[0].added_tasks[0].content, content.replace('phase: 0', 'phase: 1'), 'a multi-line content with braces, whole')
  assert.deepEqual(close.rejections, [{ attempt: 1, by: 'evaluation', gaps: gaps.map(g => g.replace(/\s+/g, ' ').trim()) }], 'the gaps whole, on one line each (oneLine)')
  const [end] = progressOf(calls, 'run end · progress')
  assert.deepEqual([end.E.open_issues[0].title, end.E.open_issues[0].options.map(o => o.description)], [issue.title, ['{ deny } it\'s', '"quoted"']])
  drained('BF1', q)
})
await test('BF2: every builder of a progress command was played by the scenarios above and passed parse — run-start, the steps (the worker in the main checkout and in a worktree, verification, evaluation, challenge, fix, merge, progress), close, close in parts, wait, run-end', async () => {
  // Only meaningful over the whole suite: with a filter of prefixes, the builders met depend on the cases chosen
  if (ONLY) return
  for (const k of ['run-start', 'step worker', 'step worker isolated', 'step verification', 'step evaluation', 'step challenge', 'step fix', 'step merge', 'step progress', 'close', 'close part', 'wait', 'run-end']) assert.ok(seenCommands.has(k), `${k}: no scenario played it (${[...seenCommands].join(', ')})`)
})
await test('BF3: the pour of the return (1.1.0) — the batch { run, records, harness } written by the writer of the progress commands, one line per item, without a curly brace; no pour without a run', async () => {
  const notes = { 'T00 · worker': [withProgress(report(0, { harness: ['a {"run": 3} note', "it's `x`"] }))] }
  const { res, q } = await scenario('BF3', { 'plan-reader': [planOpened(T00)], ...s00(notes), 'run end · progress': [COK] }, AP)
  assert.ok(Array.isArray(res.pour) && res.pour.every(l => typeof l === 'string' && !l.includes('\n') && !l.includes('{')), JSON.stringify(res.pour))
  assert.deepEqual(readPayload(res.pour.join('\n')), { run: 1, records: res.measures, harness: { T00: [{ step: 'worker', note: 'a {"run": 3} note' }, { step: 'worker', note: "it's `x`" }] } })
  assert.equal(res.pour.join('\n'), writePayload({ run: res.run, records: res.measures, harness: res.harness }))
  drained('BF3', q)
  const none = await scenario('BF3 without a run', { 'plan-reader': [{ ...planOpened(T00), run_start_output: '' }], ...s00(), 'run end · progress': [COK] }, AP)
  assert.ok(!('run' in none.res) && !('pour' in none.res), 'no run read, no pour')
  drained('BF3 without a run', none.q)
})
await test('VS1: no prompt the workflow built in the scenarios above holds a version story, a version of 0.x in parentheses or "since 0." and a version (H2 and M18 of the prompts audit, 1.1.0)', async () => {
  // Only meaningful over the whole suite, as BF2
  if (ONLY) return
  assert.ok(seenPrompts.length > 500 && new Set(seenPrompts.map(p => String(p.label).split(' · ').slice(1).join(' · '))).size > 15, `prompts seen: ${seenPrompts.length}`)
  for (const re of [/\(0\.\d+(\.\d+)?\)/, /\bsince 0\.\d+/]) {
    const found = seenPrompts.filter(p => re.test(p.prompt))
    assert.deepEqual(found.map(p => `${p.label}: ${p.prompt.match(re)[0]}`), [], `a version story in a prompt: ${re}`)
  }
  // The check catches one: a prompt with such a story fails it
  for (const bad of ['Close of a task (since 0.20.0)', 'the scribe (0.6.3) writes']) assert.ok([/\(0\.\d+(\.\d+)?\)/, /\bsince 0\.\d+/].some(re => re.test(bad)), bad)
})
console.log(`scenarios: ALL GREEN (${n} cases)`)
