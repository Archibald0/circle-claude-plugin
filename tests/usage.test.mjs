// Tests of usage.mjs (plans/<name>/usage.json, format orchestre-usage/1, 0.27.0), in temporary git repositories.
// Usage: node tests/usage.test.mjs [path of usage.mjs]
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { execFileSync, spawnSync, spawn } from 'node:child_process'

const USAGE_MJS = resolve(process.argv[2] || 'plugins/orchestre/scripts/usage.mjs')
const { writePayload } = await import(pathToFileURL(join(dirname(USAGE_MJS), 'payload.mjs')).href)
const VERSION = JSON.parse(readFileSync(join(dirname(USAGE_MJS), '..', '.claude-plugin', 'plugin.json'), 'utf8')).version
const temporaries = []
let n = 0
const test = async (name, fn) => { await fn(); n++; console.log('ok ·', name) }

// A toy git repository with a plan in plans/demo (a tasks/ folder is enough for usage.mjs)
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'usage-'))
  temporaries.push(root)
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false')
  const d = join(root, 'plans', 'demo')
  mkdirSync(join(d, 'tasks'), { recursive: true })
  writeFileSync(join(d, 'tasks', 'T01-x.md'), '---\nid: T01\n---\n')
  writeFileSync(join(d, 'PROGRESS.md'), '# PROGRESS — demo\n')
  git('add', '.'); git('commit', '-qm', 'plan')
  const add = (E, { cwd = root, arg = 'plans/demo' } = {}) => {
    const r = spawnSync(process.execPath, [USAGE_MJS, 'add', arg], { cwd, input: typeof E === 'string' ? E : JSON.stringify(E), encoding: 'utf8' })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const launch = E => new Promise(res => {
    const c = spawn(process.execPath, [USAGE_MJS, 'add', 'plans/demo'], { cwd: root })
    let err = ''
    c.stderr.on('data', b => { err += b })
    c.on('close', code => res({ code, err }))
    c.stdin.end(JSON.stringify(E))
  })
  const file = join(d, 'usage.json')
  return { root, d, git, add, launch, file, doc: () => JSON.parse(readFileSync(file, 'utf8')), leftovers: () => readdirSync(d).filter(f => f.startsWith('.usage')) }
}

const sums = (agent, model, k, extra = {}) => ({ agent, model, requests: k, input_tokens: 10 * k, output_tokens: 2 * k, cache_read_input_tokens: 100 * k, cache_creation_input_tokens: 5 * k, ...extra })
const ZERO = { requests: 0, input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

try {
  await test('the three kinds of records: tokens summed by run, pilot, model, agent, task and step; silences; workflow measures; plugin version and pilot model on the run', () => {
    const R = repo()
    const r = R.add({ records: [
      { kind: 'tokens', run: 1, pilot_model: 'claude-opus-5-5', sums: [sums(null, 'claude-opus-5-5', 2), sums('a1', 'claude-sonnet-4-6', 3, { task: 'T01', step: 'worker', role: 'orchestre:worker', effort: 'high' }), sums('a2', 'claude-haiku-4-5', 1)] },
      { kind: 'silence', run: 1, task: 'T01', step: 'worker', from: '2026-12-15T10:00:00+01:00', cause: 'no activity' },
      { kind: 'workflow', run: 1, measure: 'agents', value: 9 },
    ] })
    assert.equal(r.code, 0, r.err)
    assert.equal(r.out, 'usage: 3 records added to plans/demo/usage.json\n')
    const doc = R.doc()
    assert.equal(doc.format, 'orchestre-usage/1')
    assert.equal(doc.plan, 'plans/demo')
    assert.equal(doc.runs.length, 1)
    const run = doc.runs[0]
    assert.deepEqual([run.run, run.plugin, run.pilot_model], [1, VERSION, 'claude-opus-5-5'])
    assert.deepEqual(run.tokens.total, { requests: 6, input_tokens: 60, output_tokens: 12, cache_read_input_tokens: 600, cache_creation_input_tokens: 30 })
    assert.deepEqual(run.tokens.pilot, { requests: 2, input_tokens: 20, output_tokens: 4, cache_read_input_tokens: 200, cache_creation_input_tokens: 10 })
    assert.deepEqual(Object.keys(run.tokens.models).sort(), ['claude-haiku-4-5', 'claude-opus-5-5', 'claude-sonnet-4-6'])
    assert.equal(run.tokens.models['claude-sonnet-4-6'].requests, 3)
    assert.deepEqual(run.tokens.agents.a1, { task: 'T01', step: 'worker', role: 'orchestre:worker', parent: null, effort: 'high', model: 'claude-sonnet-4-6', requests: 3, input_tokens: 30, output_tokens: 6, cache_read_input_tokens: 300, cache_creation_input_tokens: 15 })
    assert.deepEqual([run.tokens.agents.a2.task, run.tokens.agents.a2.step], [null, null])
    assert.deepEqual(run.tokens.tasks, { T01: { worker: { requests: 3, input_tokens: 30, output_tokens: 6, cache_read_input_tokens: 300, cache_creation_input_tokens: 15 } } })
    assert.deepEqual(run.silences, [{ task: 'T01', step: 'worker', agent: null, from: '2026-12-15T10:00:00+01:00', to: null, cause: 'no activity' }])
    assert.deepEqual(run.workflow.map(w => [w.measure, w.value, w.task]), [['agents', 9, null]])
    assert.ok(!Number.isNaN(Date.parse(run.workflow[0].at)))
    // A second batch adds to the sums; a tie given later counts the agent's earlier requests under its task; a silence with
    // the same task, step, agent and start is replaced (it ended); another run comes in order; an agent tied to a task
    // without a step, or to a step without a task, counts per agent but not per task
    assert.equal(R.add({ records: [
      { kind: 'tokens', run: 1, sums: [sums('a2', 'claude-haiku-4-5', 1, { task: 'T01', step: 'verification', role: 'orchestre:verifier', parent: 'a1' }), sums(null, 'claude-opus-5-5', 1)] },
      { kind: 'silence', run: 1, task: 'T01', step: 'worker', from: '2026-12-15T10:00:00+01:00', to: '2026-12-15T10:12:00+01:00', cause: 'no activity' },
      { kind: 'tokens', run: 3, sums: [] },
      { kind: 'tokens', run: 2, sums: [sums(null, 'claude-opus-5-5', 1), sums('a3', 'claude-sonnet-4-6', 1, { task: 'T02' }), sums('a4', 'claude-sonnet-4-6', 1, { step: 'worker' })] },
    ] }).code, 0)
    const again = R.doc()
    assert.deepEqual(again.runs.map(x => x.run), [1, 2, 3])
    const one = again.runs[0]
    assert.equal(one.tokens.total.requests, 8)
    assert.deepEqual([one.tokens.agents.a2.role, one.tokens.agents.a2.parent, one.tokens.agents.a2.effort], ['orchestre:verifier', 'a1', null], 'the role and the parent a later batch gives')
    assert.deepEqual([one.tokens.agents.a1.role, one.tokens.agents.a1.effort], ['orchestre:worker', 'high'], 'kept when a batch gives none')
    assert.equal(one.pilot_model, 'claude-opus-5-5', 'kept when a batch gives none')
    // Summed again from the agents at each batch: a1, absent from this batch, still counts its 3 requests once, not twice
    assert.deepEqual(one.tokens.tasks, { T01: {
      worker: { requests: 3, input_tokens: 30, output_tokens: 6, cache_read_input_tokens: 300, cache_creation_input_tokens: 15 },
      verification: { requests: 2, input_tokens: 20, output_tokens: 4, cache_read_input_tokens: 200, cache_creation_input_tokens: 10 },
    } })
    assert.deepEqual(one.silences.map(s => s.to), ['2026-12-15T10:12:00+01:00'])
    const two = again.runs[1]
    assert.deepEqual([two.tokens.agents.a3.task, two.tokens.agents.a3.step, two.tokens.agents.a4.task, two.tokens.agents.a4.step], ['T02', null, null, 'worker'])
    assert.equal(two.tokens.total.requests, 3)
    assert.deepEqual(two.tokens.tasks, {}, 'only the agents tied to a task and a step count per task')
    assert.deepEqual(again.runs[2].tokens.total, ZERO)
    assert.deepEqual(R.leftovers(), [])
  })

  await test('a later batch moves an agent to another step or another task: all its requests follow it, the old key is gone', () => {
    const R = repo()
    const tokens = (run, ...lines) => assert.equal(R.add({ kind: 'tokens', run, sums: lines }).code, 0)
    const total = k => ({ requests: k, input_tokens: 10 * k, output_tokens: 2 * k, cache_read_input_tokens: 100 * k, cache_creation_input_tokens: 5 * k })
    // Run 1, the step: T01 verification, then T01 evaluation
    tokens(1, sums('b1', 'claude-sonnet-4-6', 2, { task: 'T01', step: 'verification' }))
    assert.deepEqual(R.doc().runs[0].tokens.tasks, { T01: { verification: total(2) } })
    tokens(1, sums('b1', 'claude-sonnet-4-6', 1, { task: 'T01', step: 'evaluation' }))
    let run = R.doc().runs[0]
    assert.deepEqual([run.tokens.agents.b1.task, run.tokens.agents.b1.step], ['T01', 'evaluation'])
    assert.deepEqual(run.tokens.tasks, { T01: { evaluation: total(3) } }, 'both batches under evaluation, no verification key')
    // A batch without a tie keeps the agent's tie; two agents on the same task and step add up; a line without agent is the pilot's
    tokens(1, sums('b1', 'claude-sonnet-4-6', 1), sums('b3', 'claude-opus-5-5', 1, { task: 'T01', step: 'evaluation' }), { ...sums(null, 'claude-opus-5-5', 1), agent: undefined })
    run = R.doc().runs[0]
    assert.deepEqual([run.tokens.agents.b1.task, run.tokens.agents.b1.step], ['T01', 'evaluation'])
    assert.deepEqual(run.tokens.tasks, { T01: { evaluation: total(5) } })
    assert.deepEqual([Object.keys(run.tokens.agents).sort(), run.tokens.pilot], [['b1', 'b3'], total(1)])
    // Run 2, the task: T01 worker, then T02 worker
    tokens(2, sums('c1', 'claude-sonnet-4-6', 2, { task: 'T01', step: 'worker' }))
    tokens(2, sums('c1', 'claude-sonnet-4-6', 1, { task: 'T02', step: 'worker' }))
    run = R.doc().runs[1]
    assert.deepEqual([run.tokens.agents.c1.task, run.tokens.agents.c1.step], ['T02', 'worker'])
    assert.deepEqual(run.tokens.tasks, { T02: { worker: total(3) } }, 'both batches under T02, no T01 key')
  })

  await test('usage.json, its lock and its temporary files stay out of git: git status --porcelain is empty after a write', () => {
    const R = repo()
    assert.equal(R.git('status', '--porcelain'), '')
    assert.equal(R.add({ kind: 'workflow', run: 1, measure: 'fixes', value: 0 }).code, 0)
    assert.ok(existsSync(R.file))
    assert.equal(R.git('status', '--porcelain'), '')
    const exclude = readFileSync(join(R.root, '.git', 'info', 'exclude'), 'utf8')
    assert.ok(exclude.includes('# orchestre: measures of plan plans/demo, outside git\n/plans/demo/usage.json\n/plans/demo/.usage.lock\n/plans/demo/.usage.*.tmp\n'), exclude)
    // Written once: a second write adds nothing to .git/info/exclude
    assert.equal(R.add({ kind: 'workflow', run: 1, measure: 'fixes', value: 1 }).code, 0)
    assert.equal(readFileSync(join(R.root, '.git', 'info', 'exclude'), 'utf8'), exclude)
    // Already ignored by the repository: nothing added
    const S = repo()
    writeFileSync(join(S.root, '.gitignore'), 'usage.json\n.usage.*\n'); S.git('add', '.'); S.git('commit', '-qm', 'ignore')
    const before = readFileSync(join(S.root, '.git', 'info', 'exclude'), 'utf8')
    assert.equal(S.add({ kind: 'workflow', run: 1, measure: 'fixes', value: 0 }).code, 0)
    assert.equal(readFileSync(join(S.root, '.git', 'info', 'exclude'), 'utf8'), before)
    assert.equal(S.git('status', '--porcelain'), '')
  })

  await test('8 writes in parallel lose no record, and leave no lock nor temporary file', async () => {
    const R = repo()
    const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => R.launch({ records: [
      { kind: 'tokens', run: 1, sums: [sums(`a${i}`, 'claude-sonnet-4-6', 1), sums(null, 'claude-opus-5-5', 1)] },
      { kind: 'workflow', run: 1, measure: `m${i}`, value: i },
    ] })))
    assert.ok(rs.every(r => r.code === 0), rs.map(r => r.err).join('\n'))
    const run = R.doc().runs[0]
    assert.equal(run.tokens.total.requests, 16)
    assert.equal(run.tokens.pilot.requests, 8)
    assert.deepEqual(Object.keys(run.tokens.agents).sort(), ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'])
    assert.deepEqual(run.workflow.map(w => w.measure).sort(), ['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'])
    assert.deepEqual(R.leftovers(), [])
  })

  await test('an unreadable usage.json is rebuilt without an error', () => {
    for (const bad of ['{ "format": "orchestre-usage/1", "runs": [', '', '[1, 2]', 'null']) {
      const R = repo()
      writeFileSync(R.file, bad)
      const r = R.add({ kind: 'tokens', run: 2, sums: [sums(null, 'claude-opus-5-5', 1)] })
      assert.equal(r.code, 0, r.err)
      assert.equal(r.out, 'usage: 1 record added to plans/demo/usage.json (usage.json was unreadable: rebuilt)\n')
      assert.equal(r.err, '')
      assert.deepEqual(R.doc().runs.map(x => [x.run, x.tokens.total.requests]), [[2, 1]])
    }
  })

  await test('a usage.json in an unknown format is refused and left as it is, with a message', () => {
    for (const other of ['{"format":"orchestre-usage/2","runs":[]}', '{"runs":[]}']) {
      const R = repo()
      writeFileSync(R.file, other)
      const r = R.add({ kind: 'tokens', run: 1, sums: [sums(null, 'claude-opus-5-5', 1)] })
      assert.equal(r.code, 1)
      assert.match(r.err, /^usage: plans\/demo\/usage\.json is in format ("orchestre-usage\/2"|null), this script writes orchestre-usage\/1: left as it is, nothing written\./)
      assert.equal(readFileSync(R.file, 'utf8'), other)
      assert.deepEqual(R.leftovers(), [])
    }
  })

  await test('an invalid record is refused (code 1) and an invalid call (code 2), usage.json unchanged', () => {
    const R = repo()
    assert.equal(R.add({ kind: 'workflow', run: 1, measure: 'x', value: 1 }).code, 0)
    const before = readFileSync(R.file, 'utf8')
    const refused = [
      [{ kind: 'cost', run: 1 }, /record\.kind: "cost" is not one of tokens, silence, workflow/],
      [{ kind: 'tokens', run: 0, sums: [] }, /record\.run: an integer from 1 is expected/],
      [{ kind: 'tokens', run: 1, sums: [{ ...sums(null, 'm', 1), output_tokens: -1 }] }, /record\.sums\[0\]\.output_tokens: an integer from 0 is expected/],
      [{ kind: 'tokens', run: 1, sums: [sums('a1', 'm', 1, { role: 3 })] }, /record\.sums\[0\]\.role: a text or null is expected/],
      [{ kind: 'tokens', run: 1, sums: [{ ...sums(null, '', 1) }] }, /record\.sums\[0\]\.model: a text is expected/],
      [{ kind: 'silence', run: 1, task: 'T01', step: 'worker', from: 'yesterday', cause: 'x' }, /record\.from: a date is expected/],
      [{ kind: 'silence', run: 1, task: 'T01', step: 'worker', from: '2026-12-15T10:00:00+01:00', cause: '' }, /record\.cause: a text is expected/],
      [{ records: [{ kind: 'workflow', run: 1, measure: 'ok', value: 1 }, { kind: 'workflow', run: 1, measure: 'x', value: {} }] }, /records\[1\]\.value: a number, a text or null is expected/],
    ]
    for (const [E, re] of refused) {
      const r = R.add(E)
      assert.equal(r.code, 1, JSON.stringify(E))
      assert.match(r.err, re)
      assert.match(r.err, /^usage: record refused, usage\.json unchanged:/)
    }
    assert.equal(R.add('{not json').code, 2)
    assert.equal(R.add('[1]').code, 2)
    // The brace-free form (1.1.0), malformed: code 2 with the line
    const malformed = R.add('run 2\nrecords.1.kind workflow')
    assert.equal(malformed.code, 2)
    assert.match(malformed.err, /^usage: standard input: invalid data, line 2: records\.1: index 1 comes before index 0/)
    assert.equal(R.add({ kind: 'workflow', run: 1, measure: 'x', value: 1 }, { arg: 'plans/nothing' }).code, 2)
    const nope = spawnSync(process.execPath, [USAGE_MJS, 'write', 'plans/demo'], { cwd: R.root, input: '{}', encoding: 'utf8' })
    assert.equal(nope.status, 2)
    assert.match(nope.stderr, /^usage: usage: usage\.mjs add <plan-dir>/)
    assert.equal(readFileSync(R.file, 'utf8'), before)
  })

  await test('it never opens progress.json nor its lock: a held .progress.lock and an unreadable progress.json do not hold it back', () => {
    const R = repo()
    writeFileSync(join(R.d, '.progress.lock'), `${process.pid}\n`)
    writeFileSync(join(R.d, 'progress.json'), '{ not json')
    const t0 = Date.now()
    const r = R.add({ kind: 'tokens', run: 1, sums: [sums(null, 'claude-opus-5-5', 1)] })
    assert.equal(r.code, 0, r.err)
    assert.ok(Date.now() - t0 < 10000, 'no wait for the lock of progress.mjs')
    assert.equal(readFileSync(join(R.d, '.progress.lock'), 'utf8'), `${process.pid}\n`)
    assert.equal(readFileSync(join(R.d, 'progress.json'), 'utf8'), '{ not json')
    assert.doesNotMatch(readFileSync(USAGE_MJS, 'utf8').replace(/^\s*\/\/.*$/gm, ''), /progress\.json|\.progress\.lock/, 'named in comments only')
  })

  await test('from a worktree, usage.json is written in the main checkout', () => {
    const R = repo()
    const wt = join(R.root, '..', `${R.root.split('/').pop()}-wt`)
    temporaries.push(wt)
    R.git('worktree', 'add', '-q', wt, '-b', 'task/T01')
    const r = R.add({ kind: 'workflow', run: 1, measure: 'x', value: 1 }, { cwd: wt })
    assert.equal(r.code, 0, r.err)
    assert.ok(existsSync(R.file))
    assert.ok(!existsSync(join(wt, 'plans', 'demo', 'usage.json')))
  })

  await test('the measures of a workflow run, poured as the pilot pours them ({ run, records }): added to the run, and pouring the same run twice does not count it twice', () => {
    const R = repo()
    // What run-phase.js returns in "measures": records of kind workflow, without a run
    const measures = [
      { kind: 'workflow', measure: 'tasks-in-progress', value: 1, task: 'T01', unit: 'tasks' },
      { kind: 'workflow', measure: 'tasks-in-progress', value: 2, task: 'T02', unit: 'tasks' },
      { kind: 'workflow', measure: 'not-ready', value: 'T03 (dependency)', task: 'T01' },
      { kind: 'workflow', measure: 'model-choice-call', value: 'opus/xhigh', task: 'T01', step: 'fix 1', note: null },
      { kind: 'workflow', measure: 'model-choice-ladder', value: 'sonnet/high', task: 'T01', step: 'fix 1', note: 'chosen opus/xhigh' },
    ]
    const shape = w => [w.measure, w.task, w.step, w.value, w.note]
    assert.equal(R.add({ run: 2, records: measures }).code, 0)
    let run = R.doc().runs.find(x => x.run === 2)
    assert.deepEqual(run.workflow.map(shape), measures.map(m => [m.measure, m.task, m.step ?? null, m.value, m.note ?? null]), 'every measure, under the run of the batch')
    assert.ok(run.workflow.every(w => !Number.isNaN(Date.parse(w.at))))
    assert.equal(run.workflow[0].unit, 'tasks')
    // The same run poured again: nothing counted twice
    assert.equal(R.add({ run: 2, records: measures }).code, 0)
    run = R.doc().runs.find(x => x.run === 2)
    assert.equal(run.workflow.length, measures.length, 'the same run poured twice: the same entries')
    // A measure of the same run, task and step poured with another value replaces the earlier one; another task or step is another entry
    assert.equal(R.add({ run: 2, records: [{ kind: 'workflow', measure: 'tasks-in-progress', value: 3, task: 'T02', unit: 'tasks' }, { kind: 'workflow', measure: 'model-choice-call', value: 'haiku/low', task: 'T01', step: 'fix 2' }] }).code, 0)
    run = R.doc().runs.find(x => x.run === 2)
    assert.deepEqual(run.workflow.filter(w => w.measure === 'tasks-in-progress').map(w => [w.task, w.value]), [['T01', 1], ['T02', 3]])
    assert.equal(run.workflow.length, measures.length + 1)
    // Another run is its own: the same measures poured under run 3 do not touch run 2; a record with its own run keeps it
    assert.equal(R.add({ run: 3, records: [...measures, { kind: 'workflow', run: 2, measure: 'extra', value: 1 }] }).code, 0)
    const doc = R.doc()
    assert.deepEqual(doc.runs.map(x => [x.run, x.workflow.length]), [[2, measures.length + 2], [3, measures.length]])
    // A batch without a run, whose records have none either, is refused with the file unchanged
    const before = readFileSync(R.file, 'utf8')
    const refused = R.add({ records: [{ kind: 'workflow', measure: 'x', value: 1 }] })
    assert.equal(refused.code, 1); assert.match(refused.err, /records\[0\]\.run: an integer from 1 is expected/)
    assert.equal(readFileSync(R.file, 'utf8'), before)
  })

  await test('V19: the harness notes of the workflow, poured with the measures ({ run, records, harness }): one record per note under the run, a note poured again is not added twice, a bad shape is refused', () => {
    const R = repo()
    // A usage.json written before V19: its run has neither harness nor receipt
    writeFileSync(R.file, JSON.stringify({ format: 'orchestre-usage/1', plan: 'plans/demo', updated: null, runs: [{ run: 2, plugin: '0.27.0', pilot_model: null, updated: null, tokens: { total: ZERO, pilot: ZERO, models: {}, agents: {}, tasks: {} }, silences: [], workflow: [] }] }))
    // The `harness` of the workflow's return (V18), as it is
    const harness = { T05: [{ step: 'worker', note: 'git log refused by a hook' }, { step: 'fix 1', note: 'npm test timed out once' }], T06: [{ step: 'verification', note: 'no tests/fixtures folder' }] }
    const measures = [{ kind: 'workflow', measure: 'tasks-in-progress', value: 1, task: 'T05', unit: 'tasks' }]
    const r = R.add({ run: 2, records: measures, harness })
    assert.equal(r.code, 0, r.err)
    assert.equal(r.out.split('\n')[0], 'usage: 4 records added to plans/demo/usage.json')
    let run = R.doc().runs.find(x => x.run === 2)
    assert.deepEqual(run.harness, [
      { task: 'T05', step: 'worker', note: 'git log refused by a hook' },
      { task: 'T05', step: 'fix 1', note: 'npm test timed out once' },
      { task: 'T06', step: 'verification', note: 'no tests/fixtures folder' },
    ])
    assert.equal(run.workflow.length, 1)
    // Poured again: nothing twice; a new note of the same task and step is added
    assert.equal(R.add({ run: 2, records: measures, harness }).code, 0)
    assert.equal(R.add({ run: 2, records: [], harness: { T05: [{ step: 'worker', note: 'a second note' }] } }).code, 0)
    run = R.doc().runs.find(x => x.run === 2)
    assert.equal(run.harness.length, 4)
    assert.equal(run.workflow.length, 1)
    // A run without notes (the return has no `harness` key): no harness record, an empty list on a new run
    assert.equal(R.add({ run: 3, records: measures }).code, 0)
    assert.deepEqual(R.doc().runs.find(x => x.run === 3).harness, [])
    // A bad shape, or a note without its text: refused, usage.json unchanged
    const before = readFileSync(R.file, 'utf8')
    for (const [bad, re] of [[[{ step: 'worker', note: 'x' }], /harness: an object \{ <task>: \[ \{ step, note \} \] \} is expected/], [{ T05: { step: 'worker' } }, /harness\.T05: a list is expected/], [{ T05: [{ step: 'worker', note: '' }] }, /harness\.T05\[0\]\.note: a text is expected/]]) {
      const x = R.add({ run: 2, records: measures, harness: bad })
      assert.equal(x.code, 1, JSON.stringify(bad))
      assert.match(x.err, re)
    }
    assert.equal(readFileSync(R.file, 'utf8'), before)
  })

  await test('V19: the receipt of a run, recorded by the mod; the pour of the pilot prints whether it is placed — placed, not placed, none', () => {
    const R = repo()
    const measures = [{ kind: 'workflow', measure: 'tasks-in-progress', value: 1, task: 'T01', unit: 'tasks' }]
    // The mod writes { records } without a run of its batch: no line on the receipt
    const mod = R.add({ records: [{ kind: 'receipt', run: 1, placed: true }, { kind: 'receipt', run: 2, placed: false, reason: 'no attached surface draws placed rows yet' }] })
    assert.equal(mod.code, 0, mod.err)
    assert.equal(mod.out, 'usage: 2 records added to plans/demo/usage.json\n')
    assert.deepEqual(R.doc().runs.map(x => [x.run, x.receipt.placed, x.receipt.reason]), [[1, true, null], [2, false, 'no attached surface draws placed rows yet']])
    assert.ok(!Number.isNaN(Date.parse(R.doc().runs[0].receipt.at)))
    // Branch 1: the receipt is placed, the pilot's summary does not repeat its figures
    const one = R.add({ run: 1, records: measures, harness: { T01: [{ step: 'worker', note: 'x' }] } })
    assert.equal(one.code, 0, one.err)
    assert.deepEqual(one.out.split('\n'), ['usage: 2 records added to plans/demo/usage.json', 'receipt: placed in the conversation by /progress for run 1', ''])
    // Branch 2: not placed (VS Code, R5), or none recorded (no mod, an older Claude Code, a pilot in the background): the summary as before
    const two = R.add({ run: 2, records: measures })
    assert.equal(two.out.split('\n')[1], 'receipt: not placed for run 2 (no attached surface draws placed rows yet)')
    const three = R.add({ run: 3, records: measures })
    assert.equal(three.out.split('\n')[1], 'receipt: none recorded for run 3')
    // The pour is never refused for the receipt: its records land whatever it says
    assert.deepEqual(R.doc().runs.map(x => [x.run, x.workflow.length]), [[1, 1], [2, 1], [3, 1]])
    // A later record of the mod for the same run replaces the earlier one
    assert.equal(R.add({ kind: 'receipt', run: 3, placed: true }).out, 'usage: 1 record added to plans/demo/usage.json\n')
    assert.equal(R.add({ run: 3, records: [] }).out.split('\n')[1], 'receipt: placed in the conversation by /progress for run 3')
    // An invalid receipt is refused
    const bad = R.add({ kind: 'receipt', run: 4, placed: 'yes' })
    assert.equal(bad.code, 1)
    assert.match(bad.err, /record\.placed: true or false is expected/)
  })

  await test('the pour in the brace-free form (1.1.0, D2 of plan v1-1): the batch { run, records, harness } as key/value lines writes what the same batch as JSON writes; no curly brace in it', () => {
    const measures = [
      { kind: 'workflow', measure: 'tasks-in-progress', value: 1, task: 'T01', unit: 'tasks' },
      { kind: 'workflow', measure: 'not-ready', value: 'T03 (dependency), T04 {wait for a ruling}', task: 'T01' },
      { kind: 'workflow', measure: 'model-choice-call', value: null, task: 'T01', step: 'fix 1', note: 'skipped: text-only rejection' },
      { kind: 'workflow', measure: 'worktree', value: '42', task: 'T02' },
    ]
    const harness = { T01: [{ step: 'worker', note: 'git log refused: "a {\\"run\\": 3} hook" it\'s `x` $y \\u0027' }], 'T-2': [{ step: 'fix 1', note: 'line\nbreak\ttab' }] }
    const batch = { run: 2, records: measures, harness }
    const text = writePayload(batch)
    assert.ok(!text.includes('{') && !text.includes('}') && !/\\u/.test(text), text)
    const J = repo(), B = repo()
    const a = J.add(batch), b = B.add(text)
    assert.equal(b.code, 0, b.err)
    assert.deepEqual([b.code, b.out.replace(B.root, ''), b.err], [a.code, a.out.replace(J.root, ''), a.err])
    const shape = d => d.runs.map(r => ({ ...r, updated: null, workflow: r.workflow.map(w => ({ ...w, at: null })) }))
    assert.deepEqual(shape(B.doc()), shape(J.doc()))
    assert.deepEqual(B.doc().runs[0].harness.map(h => h.note), [harness.T01[0].note, harness['T-2'][0].note])
    assert.deepEqual(B.doc().runs[0].workflow.find(w => w.measure === 'worktree').value, '42', 'a text of digits stays a text')
    // A single record, as the mod could write it, in the brace-free form too
    assert.equal(B.add(writePayload({ kind: 'receipt', run: 2, placed: false, reason: 'no surface {x}' })).code, 0)
    assert.equal(B.doc().runs[0].receipt.reason, 'no surface {x}')
  })

  console.log(`ALL GREEN (${n} usage tests)`)
} finally {
  for (const d of temporaries) rmSync(d, { recursive: true, force: true })
}
