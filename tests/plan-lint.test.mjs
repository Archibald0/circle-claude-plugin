// Tests of plan-lint on toy plans, in a temporary git repository.
// Usage: node tests/plan-lint.test.mjs [path of plan-lint.mjs]
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'

const LINT = resolve(process.argv[2] || 'plugins/orchestre/scripts/plan-lint.mjs')
const root = mkdtempSync(join(tmpdir(), 'plan-lint-'))
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const lint = (...a) => {
  const r = spawnSync('node', [LINT, ...a], { cwd: root, encoding: 'utf8' })
  return { code: r.status, out: r.stdout, err: r.stderr, json: a.includes('--json') && r.stdout ? JSON.parse(r.stdout) : null }
}
// model and reason: null to omit the line; an empty string writes "model:" without a value
const task = (id, { phase = 1, depends_on = '[]', files = [`src/${id}/**`], resources = '[]', verification = ['"npm test"'], done = ['"the test passes"'], prerequisites = null, model = 'sonnet', reason = 'ordinary implementation', challenge = null, effort = 'high' } = {}) => `---
id: ${id}
title: Task ${id}
phase: ${phase}
${model != null ? `model: ${model}\n` : ''}${reason != null ? `model_reason: ${reason}\n` : ''}${effort != null ? `effort: ${effort}\n` : ''}${challenge != null ? `challenge: ${challenge}\n` : ''}depends_on: ${depends_on}
owned_files:
${files.map(f => `  - ${f}`).join('\n')}
resources: ${resources}${prerequisites ? `\nprerequisites: ${prerequisites}` : ''}
token_estimate: 1.0M
verification:
${verification.map(v => `  - ${v}`).join('\n')}
definition_of_done:
${done.map(v => `  - ${v}`).join('\n')}
---

## Launch prompt
You carry out ${id}.
`
const PROGRESS = ids => `| ID | Title | Phase | Batch | Depends on | Model | Status | Attempts | Branch | Tokens est. / actual |
|----|-------|-------|-------|------------|-------|--------|----------|--------|----------------------|
${ids.map(([id, st]) => `| ${id} | Task ${id} | 1 | 1A | — | sonnet | ${st} | 0 | — | 1.0M / — |`).join('\n')}
`
function plan(name, tasks, progress) {
  const d = join(root, 'plans', name)
  mkdirSync(join(d, 'tasks'), { recursive: true })
  for (const [id, txt] of Object.entries(tasks)) writeFileSync(join(d, 'tasks', `${id}-x.md`), txt)
  writeFileSync(join(d, 'PROGRESS.md'), PROGRESS(progress || Object.keys(tasks).map(id => [id, 'todo'])))
  return `plans/${name}`
}
let n = 0
const test = (name, fn) => { fn(); n++; console.log('ok ·', name) }

try {
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false')
  const p = plan('ok', { T01: task('T01'), T02: task('T02', { depends_on: '[T01]' }), T03: task('T03', { phase: 2, depends_on: '[T02]' }), T02B: task('T02B', { resources: '[db]', files: ['src/b/**'] }) })
  git('add', '.'); git('commit', '-qm', 'plan'); git('switch', '-qc', 'plan/ok')

  test('valid plan: full JSON (tasks, all, max_phase, language), readable estimate', () => {
    const r = lint(p, '--json')
    assert.equal(r.code, 0, r.out + r.err); assert.equal(r.json.ok, true)
    assert.deepEqual(Object.keys(r.json), ['ok', 'errors', 'warnings', 'tasks', 'all', 'max_phase', 'prerequisites', 'ready', 'fable', 'language', 'used_prefixes', 'overlaps'])
    assert.deepEqual(r.json.overlaps, [])
    assert.equal(r.json.max_phase, 2); assert.equal(r.json.all.length, 4); assert.equal(r.json.tasks.length, 4); assert.equal(r.json.language, 'en')
    const t02b = r.json.tasks.find(t => t.id === 'T02B')
    assert.deepEqual(Object.keys(t02b), ['id', 'title', 'file', 'phase', 'model', 'model_reason', 'effort', 'depends_on', 'resources', 'status', 'verification', 'token_estimate', 'open_prerequisites'])
    assert.deepEqual(t02b.resources, ['db']); assert.equal(t02b.status, 'todo'); assert.deepEqual(t02b.verification, ['npm test']); assert.equal(t02b.token_estimate, 1)
    const h = lint(p); assert.equal(h.code, 0); assert.match(h.out, /^✓ valid plan: 4 tasks\. Remaining, in estimated tokens: phase 1 3\.0M · phase 2 1\.0M · total 4\.0M$/m)
  })
  test('--phase: only the tasks of the phase, and phase 2 refused while phase 1 is not done', () => {
    const r = lint(p, '--json', '--phase', '1'); assert.equal(r.json.tasks.length, 3); assert.equal(r.json.all.length, 4)
    const r2 = lint(p, '--json', '--phase', '2'); assert.equal(r2.code, 1)
    assert.ok(r2.json.errors.includes('T01 (phase 1) is neither merged nor cancelled: phase 2 cannot start'), r2.json.errors.join('\n'))
  })
  test('--integration: the commit "task <id>: " on the branch is the source of truth, "tâche <id> : " of 0.11 too; "cancelled" counts as done', () => {
    git('commit', '-q', '--allow-empty', '-m', 'task T01: x'); git('commit', '-q', '--allow-empty', '-m', 'tâche T02 : x')
    writeFileSync(join(root, p, 'PROGRESS.md'), PROGRESS([['T01', 'todo'], ['T02', 'todo'], ['T02B', 'cancelled'], ['T03', 'todo']]))
    const r = lint(p, '--json', '--phase', '2', '--integration', 'plan/ok')
    assert.equal(r.code, 0, JSON.stringify(r.json)); assert.equal(r.json.tasks[0].id, 'T03')
    assert.deepEqual(r.json.all.map(t => [t.id, t.status]), [['T01', 'merged'], ['T02', 'merged'], ['T02B', 'cancelled'], ['T03', 'todo']])
  })
  test('--integration: unknown branch reported, branch that looks like an option refused without writing anything', () => {
    const r = lint(p, '--json', '--integration', 'plan/missing'); assert.equal(r.code, 1)
    assert.ok(r.json.errors.includes('integration branch not found: plan/missing'))
    const x = join(root, 'written.txt'), r2 = lint(p, '--integration', `--output=${x}`)
    assert.equal(r2.code, 2); assert.ok(!existsSync(x), 'git must not write anything'); assert.match(r2.err, /^invalid integration branch: --output=/)
  })
  test('--integration: merges of an earlier plan, already in main, do not count', () => {
    git('switch', '-q', 'main'); git('commit', '-q', '--allow-empty', '-m', 'task T03: earlier plan, already in main'); git('switch', '-qc', 'plan/new')
    const r = lint(p, '--json', '--integration', 'plan/new')
    assert.equal(r.code, 0, JSON.stringify(r.json)); assert.equal(r.json.all.find(t => t.id === 'T03').status, 'todo')
    const r2 = lint(p, '--json', '--integration', 'plan/new', '--base', 'main'); assert.equal(r2.json.all.find(t => t.id === 'T03').status, 'todo')
    const r3 = lint(p, '--json', '--integration', 'plan/new', '--base', 'develop'); assert.equal(r3.code, 1)
    assert.ok(r3.json.errors.includes('base branch not found: develop'))
    git('switch', '-q', 'plan/ok')
  })
  test('inline list: a comma inside quotes does not split the item', () => {
    const txt = task('C01').replace('verification:\n  - "npm test"', `verification: ["pnpm test --reporter=dot,summary", 'echo ''a, b''', npm run lint]`).replace('definition_of_done:\n  - "the test passes"', 'definition_of_done: [one, "two, three"]')
    const q = plan('short', { C01: txt })
    const r = lint(q, '--json'); assert.equal(r.code, 0, JSON.stringify(r.json))
    assert.deepEqual(r.json.tasks[0].verification, ['pnpm test --reporter=dot,summary', "echo 'a, b'", 'npm run lint'])
    assert.equal(lint(q).out.trim().startsWith('✓ valid plan: 1 task.'), true)
  })
  test('prerequisites: waiting tasks (direct and through a dependency), next phase waiting, JSON and text output', () => {
    const q = plan('pre', {
      P01: task('P01', { prerequisites: '[H1]' }),
      P02: task('P02', { prerequisites: '[D5, E1]' }),
      P03: task('P03', { depends_on: '[P02]' }),
      P04: task('P04', { phase: 2, prerequisites: '[H2]' }),
    })
    writeFileSync(join(root, q, 'PREREQUISITES.md'), `# PREREQUISITES — pre

| ID | Type | Prerequisite | Status | Evidence |
|----|------|--------------|--------|----------|
| D5 | decision | Choose the model provider | open | — |
| H1 | manual | API key in \`.env\` | done | confirmed by Fabien |
| E1 | environment | Test database \\| port 5433 | dropped | no longer needed |
| H2 | Manual | Service account | Open | — |
`)
    const r = lint(q, '--json'); assert.equal(r.code, 0, JSON.stringify(r.json && r.json.errors))
    const t = id => r.json.tasks.find(x => x.id === id)
    assert.deepEqual(t('P01').open_prerequisites, []); assert.deepEqual(t('P02').open_prerequisites, ['D5']); assert.deepEqual(t('P04').open_prerequisites, ['H2'])
    const e1 = r.json.prerequisites.find(x => x.id === 'E1')
    assert.deepEqual(e1, { id: 'E1', type: 'environment', text: 'Test database | port 5433', status: 'dropped', evidence: 'no longer needed', how: [], blocks: ['P02'] })
    assert.deepEqual(r.json.prerequisites.find(x => x.id === 'D5').blocks, ['P02']); assert.equal(r.json.prerequisites.find(x => x.id === 'H2').type, 'manual')
    assert.deepEqual(r.json.ready[0], { phase: 1, after_phase: null, tasks: 3, waiting: [{ id: 'P02', waiting_on: ['D5'] }, { id: 'P03', waiting_on: ['P02'] }] })
    assert.equal(r.json.ready[1].after_phase, 1); assert.deepEqual(r.json.ready[1].waiting, [{ id: 'P04', waiting_on: ['H2'] }])
    const h = lint(q).out
    assert.ok(h.includes('Open prerequisites: D5 (decision) → P02 · H2 (manual) → P04'), h)
    assert.ok(h.includes('- phase 1: P02 waits for D5; P03 waits for P02'), h)
    assert.ok(h.includes('- phase 2: waits for the end of phase 1; no task can start; P04 waits for H2'), h)
    const r1 = lint(q, '--json', '--phase', '1'); assert.equal(r1.json.ready.length, 1); assert.equal(r1.json.tasks.length, 3)
  })
  test('prerequisites: unknown id, duplicate or taken by a task, unknown type and status, done decision missing from HANDOFF', () => {
    const q = plan('prek', { K01: task('K01', { prerequisites: '[D9, K02]' }), K02: task('K02') })
    writeFileSync(join(root, q, 'PREREQUISITES.md'), `| ID | Type | Prerequisite | Status | Evidence |
|----|------|--------------|--------|----------|
| D1 | decision | a | done | HANDOFF |
| D1 | decision | b | open | — |
| K02 | manual | c | open | — |
| X1 | idea | d | open | — |
| X2 | manual | e | maybe | — |
| D2 | decision | f | done | HANDOFF |
| D3 | decision | g | done | HANDOFF |
| D4 | décision | h | ouvert | — |
`)
    writeFileSync(join(root, q, 'HANDOFF.md'), '# HANDOFF — prek\nEntries: `decision`…\n## source plan\ndecision · major · D2: option A chosen (settled by Fabien)\nneeds-human · major · D3: decision for the PO\n')
    const r = lint(q, '--json'); assert.equal(r.code, 1)
    const e = r.json.errors.join('\n')
    for (const x of ['K01: unknown prerequisite D9', 'prerequisite D1: duplicate id', 'prerequisite K02: id already taken by a task', 'prerequisite X1: unknown type "idea"', 'prerequisite X2: unknown status "maybe"', 'prerequisite D1: decision marked "done" without a "decision" entry citing it in HANDOFF.md', 'prerequisite D3: decision marked "done" without a "decision" entry citing it in HANDOFF.md', 'prerequisite D4: unknown type "décision"', 'prerequisite D4: unknown status "ouvert"'])
      assert.ok(e.includes(x), 'expected: ' + x + '\n' + e)
    assert.ok(!e.includes('prerequisite D2'), 'D2 is written in HANDOFF.md')
  })
  test('prerequisites: without PREREQUISITES.md, a task that cites one is refused; otherwise, a simple reminder', () => {
    const q = plan('without', { S01: task('S01', { prerequisites: '[D1]' }) })
    const r = lint(q, '--json'); assert.equal(r.code, 1); assert.ok(r.json.errors.includes('S01: unknown prerequisite D1 (no PREREQUISITES.md)'))
    const q2 = plan('without2', { S02: task('S02') })
    const h = lint(q2); assert.equal(h.code, 0); assert.match(h.out, /no PREREQUISITES\.md/); assert.ok(!h.out.includes('Ready to run'))
  })
  test('prerequisites: table not recognized, row ignored, last cell without "|", orphan open decision, orphan manual, needs-human task', () => {
    const q = plan('orph', { O01: task('O01', { prerequisites: '[E2]' }), O02: task('O02') }, [['O01', 'todo'], ['O02', 'needs-human']])
    writeFileSync(join(root, q, 'PREREQUISITES.md'), '| Identifier | What | State |\n|---|---|---|\n| D1 | decision | open |\n')
    let r = lint(q, '--json'); assert.equal(r.code, 1)
    assert.ok(r.json.errors.includes('PREREQUISITES.md: no table recognized (headers ID, Type, Prerequisite, Status, Evidence)'), JSON.stringify(r.json.errors))
    writeFileSync(join(root, q, 'PREREQUISITES.md'), '| ID | Type | Prerequisite | Status | Evidence |\n|:--|---|---|---|---|\n| d6 | decision | x | open | — |\n| D7 | decision | y | open | — |\n| H3 | manual | z | open | — |\n| E2 | environment | test database | done | `docker ps` without a closing bar\n')
    r = lint(q, '--json'); const e = r.json.errors.join('\n')
    assert.ok(e.includes('PREREQUISITES.md: row ignored, invalid id "d6"'), e)
    assert.ok(e.includes('prerequisite D7: open decision that no remaining task cites'), e)
    assert.ok(!e.includes('H3'), 'an orphan manual prerequisite is a warning, not an error')
    assert.equal(r.json.prerequisites.find(x => x.id === 'E2').evidence, '`docker ps` without a closing bar')
    assert.deepEqual(r.json.ready[0].waiting, [{ id: 'O02', waiting_on: ['needs-human'] }])
    writeFileSync(join(root, q, 'PREREQUISITES.md'), '| ID | Type | Prerequisite | Status | Evidence |\n|---|---|---|---|---|\n| H3 | manual | z | open | — |\n| E2 | environment | test database | done | ok |\n')
    const h = lint(q); assert.equal(h.code, 0, h.out)
    assert.ok(h.out.includes('⚠ prerequisite H3 (manual) open, but no remaining task cites it'), h.out)
    assert.ok(h.out.includes('- phase 1: O02 waits for needs-human'), h.out)
  })
  test('prerequisites: "## <ID> · how" read as steps (0.17.0), unknown or doubled section, open action without steps as a warning', () => {
    const q = plan('how', { W01: task('W01', { prerequisites: '[H1, E1, D1]' }), W02: task('W02', { phase: 2, prerequisites: '[H2]' }) })
    writeFileSync(join(root, q, 'PREREQUISITES.md'), `# PREREQUISITES — how

| ID | Type | Prerequisite | Status | Evidence |
|----|------|--------------|--------|----------|
| H1 | manual | API token in \`.env.local\` | open | \`grep -c TOKEN .env.local\` |
| E1 | environment | Test database | open | \`docker compose ps db\` |
| D1 | decision | Pick the provider | open | — |
| H2 | manual | Service account | open | — |

## H1 · how
Ask first.

1. Ask the contracts team for a staging token.
2. Add it to \`.env.local\` as \`TOKEN\`,
   never in the repository.

3) Mark it done: /orchestre:ready checks it.
Checked by /orchestre:ready on 2026-11-03: not ready.
4. Not a step: the list ended above.

## E1 · How
- \`docker compose up -d db\`

## Notes
- not a step of E1
`)
    let r = lint(q, '--json'); assert.equal(r.code, 0, JSON.stringify(r.json.errors))
    const p = id => r.json.prerequisites.find(x => x.id === id)
    assert.deepEqual(p('H1').how, ['Ask the contracts team for a staging token.', 'Add it to `.env.local` as `TOKEN`, never in the repository.', 'Mark it done: /orchestre:ready checks it.'])
    assert.equal(p('H1').evidence, '`grep -c TOKEN .env.local`')
    assert.deepEqual(p('E1').how, ['`docker compose up -d db`']); assert.deepEqual(p('D1').how, [])
    const w = r.json.warnings.join('\n')
    assert.ok(w.includes('prerequisite H2 (manual) open without a "## H2 · how" section in PREREQUISITES.md'), w)
    assert.ok(!/prerequisite (H1|E1|D1) /.test(w), 'H1 and E1 have their steps; a decision needs none: ' + w)
    assert.ok(!lint(q, '--json', '--phase', '1').json.warnings.some(x => x.includes('H2')), 'H2 blocks only a task of phase 2')
    writeFileSync(join(root, q, 'PREREQUISITES.md'), '| ID | Type | Prerequisite | Status | Evidence |\n|---|---|---|---|---|\n| H1 | manual | a | open | — |\n| E1 | environment | b | done | ok |\n| D1 | decision | c | open | — |\n| H2 | manual | d | done | ok |\n\n## H1 · how\n1. One.\n\n## H1 · how\n1. Two.\n\n## H9 · how\n1. Three.\n\n## E1 · how\nNothing here.\n\n## Notes\n- not a step of E1\n')
    r = lint(q, '--json'); assert.equal(r.code, 1)
    const e = r.json.errors.join('\n')
    assert.ok(e.includes('PREREQUISITES.md: section "## H1 · how" written twice'), e)
    assert.ok(e.includes('PREREQUISITES.md: section "## H9 · how" for a prerequisite that is not in the table'), e)
    assert.ok(r.json.warnings.includes('PREREQUISITES.md: section "## E1 · how" without steps (a numbered list)'), r.json.warnings.join('\n'))
  })
  test('errors: verification, done, unknown or later dependency, cycle, duplicate, shared files in parallel', () => {
    const q = plan('ko', {
      A01: task('A01', { verification: [], done: [] }).replace('verification:\n\n', 'verification: []\n').replace('definition_of_done:\n\n', 'definition_of_done: []\n'),
      A02: task('A02', { depends_on: '[A09]' }),
      A03: task('A03', { depends_on: '[A04]' }), A04: task('A04', { depends_on: '[A03]', phase: 1 }),
      A05: task('A05', { depends_on: '[A06]' }), A06: task('A06', { phase: 2 }),
      A07: task('A07', { files: ['src/common/**'] }), A08: task('A08', { files: ['src/common/x.ts'] }),
    })
    writeFileSync(join(root, q, 'tasks', 'A07-double.md'), task('A07', { files: ['src/other/**'] }))
    const r = lint(q, '--json'); assert.equal(r.code, 1)
    const e = r.json.errors.join('\n')
    for (const x of ['A01: no verification command', 'A01: no definition of done', 'A02: unknown dependency A09', 'A03: dependency cycle', 'A05: depends on A06, from a later phase', 'A07: duplicate id', 'A07 and A08 can run together and share files'])
      assert.ok(e.includes(x), 'expected: ' + x + '\n' + e)
  })
  test('shared resource: no file error, the tasks will be serialized', () => {
    const q = plan('res', { R01: task('R01', { files: ['src/c/**'], resources: '[db]' }), R02: task('R02', { files: ['src/c/y.ts'], resources: '[db]' }) })
    assert.equal(lint(q, '--json').code, 0)
    assert.deepEqual(lint(q, '--json').json.overlaps, [])
  })
  test('overlaps (0.20.0): the pairs of one phase that can run together and share files, with the entries that overlap; not with a dependency, a resource or another phase', () => {
    const q = plan('overlaps', {
      O01: task('O01', { files: ['src/common/**', 'docs/a.md # the doc'] }), O02: task('O02', { files: ['src/common/x.ts', 'lib/**'] }),
      O03: task('O03', { files: ['docs/a.md', 'src/common/y.ts'] }),
      // A dependency, a resource in common, another phase: the files are shared, the pair is not listed
      O04: task('O04', { files: ['src/common/x.ts'], depends_on: '[O01, O02]' }), O05: task('O05', { files: ['lib/**'], resources: '[db]' }), O06: task('O06', { files: ['lib/**'], resources: '[db]' }),
      O07: task('O07', { phase: 2, files: ['src/common/**'] }),
    })
    const r = lint(q, '--json'); assert.equal(r.code, 1)
    assert.deepEqual(r.json.overlaps, [
      { a: 'O01', b: 'O02', files: ['src/common/**', 'src/common/x.ts'] },
      { a: 'O01', b: 'O03', files: ['src/common/**', 'src/common/y.ts', 'docs/a.md'] },
      { a: 'O02', b: 'O05', files: ['lib/**'] }, { a: 'O02', b: 'O06', files: ['lib/**'] },
    ])
    // Each pair is also the error, and no error without its pair
    const share = r.json.errors.filter(e => e.endsWith('can run together and share files'))
    assert.deepEqual(share, r.json.overlaps.map(o => `${o.a} and ${o.b} can run together and share files`))
    assert.ok(!('overlaps' in JSON.parse(lint(q, '--reader').out)), '--reader keeps its fields: its digest does not move')
  })
  test('folder without tasks/: clear stop; plan in the French format of 0.11: stop that names migrate.mjs', () => {
    mkdirSync(join(root, 'plans', 'empty'), { recursive: true })
    let r = lint('plans/empty'); assert.equal(r.code, 2); assert.match(r.err, /^task folder not found: plans\/empty\/tasks/)
    mkdirSync(join(root, 'plans', 'fr', 'taches'), { recursive: true })
    r = lint('plans/fr', '--json'); assert.equal(r.code, 2); assert.equal(r.out, '')
    assert.match(r.err, /^plan in the French format of orchestre 0\.11 and earlier \(taches\/\): migrate it first with node ".*\/scripts\/migrate\.mjs" plans\/fr\n$/)
  })
  test('French keys of 0.11 in a task or in orchestre.config.json: errors that name the English key', () => {
    const q = plan('frkeys', { F01: task('F01').replace('depends_on: []', 'depend_de: [F02]').replace('title: Task F01', 'titre: Tâche F01'), F02: task('F02') })
    writeFileSync(join(root, q, 'orchestre.config.json'), JSON.stringify({ branche_integration: 'plan/frkeys', escalation: ['sonnet', 'opus'], preparation: ['pnpm install'] }))
    const r = lint(q, '--json'); assert.equal(r.code, 1)
    assert.deepEqual(r.json.errors, [
      'F01: French key "titre" of orchestre 0.11 and earlier: rename it "title"', 'F01: French key "depend_de" of orchestre 0.11 and earlier: rename it "depends_on"',
      'orchestre.config.json: French key "branche_integration" of orchestre 0.11 and earlier: rename it "integration_branch"', 'orchestre.config.json: French key "preparation" of orchestre 0.11 and earlier: rename it "setup"',
    ])
  })
  test('warnings: compound verifications of remaining tasks, compound setup or without a declared resource; nothing is blocked', () => {
    const V = ['"cd api && pnpm test"', '"git diff --quiet plan/x...HEAD -- src; echo $?"', '"PATH=/opt/n/bin:$PATH pnpm typecheck"', "\"pnpm exec tsx -e 'import(1)'\"", "\"grep -E 'a|b;c' src/x.ts\"", '"pnpm test -- --reporter=dot 2>&1"', '"git diff --quiet plan/x...HEAD -- src"']
    const d = plan('warn', { T01: task('T01', { verification: V, resources: '[test-db]' }), T02: task('T02', { verification: ['"cd x && make"'], files: ['lib/**'] }) }, [['T01', 'todo'], ['T02', 'cancelled']])
    writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify({ setup: ['pnpm install --frozen-lockfile', 'pnpm prisma generate && pnpm build'], shared_setup: { 'test-db': ['pnpm db:test:prepare'], 'port-3000': ['pnpm e2e:prepare'] } }))
    const r = lint(d, '--json')
    assert.equal(r.code, 0, r.out); assert.equal(r.json.ok, true)
    const a = r.json.warnings
    assert.deepEqual(a.filter(x => x.startsWith('T01:')).map(x => x.match(/`(.*)` \((.*?)\):/).slice(1)), [
      ['cd api && pnpm test', 'chaining or subcommand, cd, export or assignment first'],
      ['git diff --quiet plan/x...HEAD -- src; echo $?', 'chaining or subcommand'],
      ['PATH=/opt/n/bin:$PATH pnpm typecheck', 'cd, export or assignment first'],
      ["pnpm exec tsx -e 'import(1)'", 'code evaluated inline'],
    ], 'quotes, redirection and simple command are not reported')
    assert.ok(!a.some(x => x.startsWith('T02')), 'cancelled task: no warning')
    assert.ok(a.includes("setup: `pnpm prisma generate && pnpm build` (chaining or subcommand): an agent isolated in a worktree will be refused it (Claude Code's isolation guard): make it a simple command, or a project script"))
    assert.ok(a.includes('shared_setup: no task declares the resource "port-3000"; its commands will never run'))
    assert.equal(a.length, 6)
    const t = lint(d)
    assert.equal(t.code, 0); assert.match(t.out, /^✓ valid plan/); assert.match(t.out, /\n⚠ T01: verification `cd api && pnpm test`/)
    writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify({ setup: 'pnpm install', shared_setup: { db: 'x' } }))
    const e = lint(d, '--json')
    assert.equal(e.code, 1)
    assert.deepEqual(e.json.errors, ['orchestre.config.json: "setup" must be a list of commands', 'orchestre.config.json: "shared_setup" must map each resource to a list of commands'])
  })

  test('warnings: neither false positives (grep -e, sed -e, find -exec \\;, quotes) nor false negatives (substitution inside double quotes, php -r, node -p, absolute path)', () => {
    const no = ['grep -e "TODO" src', "sed -e 's/a/b/' x.txt", 'find src -name "*.tmp" -exec rm {} \\;', "grep -E 'a|b;c' src", 'sh scripts/check.sh', 'pnpm test -- --reporter=dot 2>&1', "echo 'a `b` $(c)'"]
    const yes = [['grep "$(cat x)" src', 'chaining or subcommand'], ['echo "`date`"', 'chaining or subcommand'], ['php -r "echo 1;"', 'code evaluated inline'], ['node -p "1+1"', 'code evaluated inline'], ['/usr/bin/python3 -c "print(1)"', 'code evaluated inline'], ['node --no-warnings -e "x"', 'code evaluated inline'], ['deno eval "1"', 'code evaluated inline'], ['node /home/u/x.mjs', 'script by absolute path']]
    const d = plan('warn2', { T01: task('T01', { verification: [...no, ...yes.map(([c]) => c)].map(c => JSON.stringify(c)) }) })
    const a = lint(d, '--json').json.warnings
    assert.deepEqual(a.map(x => x.match(/^T01: verification `(.*)` \((.*?)\):/).slice(1)), yes)
  })

  test('JSON over 64 KB read through a pipe: full output, exit code kept (0.8.1)', () => {
    // process.exit() right after console.log cut the output at 65,536 bytes in a pipe (MonitIA, 08/10)
    const ts = {}
    for (let i = 1; i <= 220; i++) { const id = `T${String(i).padStart(3, '0')}`; ts[id] = task(id, { phase: Math.ceil(i / 20), verification: [`"pnpm test -- src/${id} --reporter=verbose"`, `"sh scripts/e2e-local.sh ${id}"`] }) }
    const d = plan('big', ts)
    const pipe = spawnSync('sh', ['-c', `node "${LINT}" "${d}" --json | cat`], { cwd: root, encoding: 'utf8' })
    assert.ok(Buffer.byteLength(pipe.stdout) > 65536, `output too small for the case: ${Buffer.byteLength(pipe.stdout)} bytes`)
    assert.equal(JSON.parse(pipe.stdout).tasks.length, 220)
    const direct = spawnSync('node', [LINT, d, '--json'], { cwd: root, encoding: 'utf8' })
    assert.equal(direct.stdout, pipe.stdout); assert.equal(direct.status, 0)
    const ko = plan('big-ko', { ...ts, T999: task('T999', { depends_on: '[T000]' }) })
    const r = spawnSync('sh', ['-c', `node "${LINT}" "${ko}" --json | cat; exit 0`], { cwd: root, encoding: 'utf8' })
    assert.equal(JSON.parse(r.stdout).ok, false)
    assert.equal(spawnSync('node', [LINT, ko, '--json'], { cwd: root, encoding: 'utf8' }).status, 1)
  })

  test('PROGRESS.md: a row of another table under the legend is not a task; --phase only returns the warnings of the phase (0.8.1)', () => {
    const d = plan('notes', { T01: task('T01'), T02: task('T02', { phase: 2, verification: ['"cd web && npm test"'] }), T03: task('T03', { phase: 1, verification: ['"cd api && npm test"'] }) }, [['T01', 'merged'], ['T02', 'todo'], ['T03', 'todo']])
    writeFileSync(join(root, d, 'PROGRESS.md'), PROGRESS([['T01', 'merged'], ['T02', 'todo'], ['T03', 'todo']]) + '\nStatuses: todo · merged\n\n## Pilot notes\n\n| ID | Note |\n|----|------|\n| T01 | rerun by hand on 07/10 |\n| D1 | settled: option B |\n')
    const r = lint(d, '--json')
    assert.equal(r.json.tasks.find(t => t.id === 'T01').status, 'merged')
    assert.equal(r.json.warnings.length, 2)
    const p2 = spawnSync('node', [LINT, d, '--json', '--phase', '2'], { cwd: root, encoding: 'utf8' })
    assert.deepEqual(JSON.parse(p2.stdout).warnings.map(a => a.slice(0, 3)), ['T02'])
  })

  test('model: valid, unknown or unreadable value; model or reason missing as a warning, never for a done task; the choice is not judged', () => {
    const d = plan('models', {
      T01: task('T01', { model: 'haiku', reason: 'mechanical renaming' }), T02: task('T02', { model: 'opus', reason: 'architecture' }), T03: task('T03', { model: 'fable', reason: 'existing plan' }),
      T04: task('T04', { model: null, reason: null }), T05: task('T05', { model: 'sonnet', reason: null }), T06: task('T06', { model: '', reason: '' }),
      T07: task('T07', { model: null, reason: null }), T08: task('T08', { model: 'haiku', reason: 'architecture of the whole system' }), T12: task('T12', { model: '""', reason: null }),
    }, [['T01', 'todo'], ['T02', 'todo'], ['T03', 'todo'], ['T04', 'todo'], ['T05', 'todo'], ['T06', 'todo'], ['T07', 'merged'], ['T08', 'todo'], ['T12', 'todo']])
    let r = lint(d, '--json')
    assert.equal(r.code, 0, r.out); assert.equal(r.json.ok, true, 'absent or without reason: nothing is blocked')
    const t = id => r.json.tasks.find(x => x.id === id)
    assert.deepEqual(['T01', 'T02', 'T03', 'T05', 'T08'].map(id => t(id).model), ['haiku', 'opus', 'fable', 'sonnet', 'haiku'])
    assert.ok(!('model' in t('T04')) && !('model' in t('T06')) && !('model' in t('T12')), 'absent or empty ("model:", "model: \\"\\""): no model field')
    assert.deepEqual([t('T01').model_reason, 'model_reason' in t('T05')], ['mechanical renaming', false])
    const a = r.json.warnings.filter(x => /: (no model|model \S+ without model_reason)/.test(x))
    assert.deepEqual(a.map(x => x.slice(0, 3)), ['T04', 'T05', 'T06', 'T12'], 'T07 merged: no warning; T08: choice never judged')
    assert.match(a[0], /^T04: no model \(haiku, sonnet, opus\): the worker will run on sonnet/)
    assert.match(a[1], /^T05: model sonnet without model_reason/)
    const text = lint(d)
    assert.equal(text.code, 0); assert.ok(text.out.includes('✓ valid plan') && text.out.includes('⚠ T04: no model'), 'as text: valid plan and warning')
    // With --phase, only the tasks of the phase
    assert.deepEqual(JSON.parse(spawnSync('node', [LINT, d, '--json', '--phase', '2'], { cwd: root, encoding: 'utf8' }).stdout).warnings, [])
    // Unknown value or list: error that names the task
    writeFileSync(join(root, d, 'tasks', 'T09-x.md'), task('T09', { model: 'gpt-5', reason: 'x' }))
    writeFileSync(join(root, d, 'tasks', 'T10-x.md'), task('T10', { model: '\n  - sonnet', reason: 'x' }))
    writeFileSync(join(root, d, 'tasks', 'T11-x.md'), task('T11', { model: 'Sonnet', reason: null }))
    r = lint(d, '--json')
    assert.equal(r.code, 1); assert.equal(r.json.ok, false)
    assert.deepEqual(r.json.errors.filter(e => /model/.test(e)), ['T09: unknown model "gpt-5" (haiku, sonnet, opus, fable)', 'T10: unreadable model (a single name: haiku, sonnet, opus, fable)', 'T11: unknown model "Sonnet" (haiku, sonnet, opus, fable)'])
    assert.ok(!r.json.warnings.some(x => /^T(09|10|11): /.test(x)), 'a rejected model is not, on top, a model without a reason')
  })

  test('effort (0.25.0): low to max accepted; unknown or unreadable value is an error; max warns on a remaining task; absent is valid; --reader digest pinned', () => {
    const E = ['low', 'medium', 'high', 'xhigh']
    const d = plan('efforts', Object.fromEntries([...E.map((e, i) => [`T0${i + 1}`, task(`T0${i + 1}`, { effort: e })]), ['T05', task('T05', { effort: null })], ['T06', task('T06', { effort: '' })]]))
    let r = lint(d, '--json')
    assert.equal(r.code, 0, r.out); assert.deepEqual([r.json.errors, r.json.warnings], [[], []], 'valid efforts and no effort: nothing, no warning')
    assert.deepEqual(r.json.tasks.slice(0, 5).map(t => t.effort), ['low', 'medium', 'high', 'xhigh', ''])
    const rd = lint(d, '--reader', '--phase', '1')
    assert.equal(rd.code, 0, rd.out)
    assert.equal(JSON.parse(rd.out).digest, 'da686c71')
    assert.equal(rd.out.trim(), '{"ok":true,"errors":[],"tasks":[{"id":"T01","title":"Task T01","file":"plans/efforts/tasks/T01-x.md","phase":1,"model":"sonnet","model_reason":"ordinary implementation","effort":"low","depends_on":[],"resources":[],"status":"todo","verification":["npm test"],"open_prerequisites":[]},{"id":"T02","title":"Task T02","file":"plans/efforts/tasks/T02-x.md","phase":1,"model":"sonnet","model_reason":"ordinary implementation","effort":"medium","depends_on":[],"resources":[],"status":"todo","verification":["npm test"],"open_prerequisites":[]},{"id":"T03","title":"Task T03","file":"plans/efforts/tasks/T03-x.md","phase":1,"model":"sonnet","model_reason":"ordinary implementation","effort":"high","depends_on":[],"resources":[],"status":"todo","verification":["npm test"],"open_prerequisites":[]},{"id":"T04","title":"Task T04","file":"plans/efforts/tasks/T04-x.md","phase":1,"model":"sonnet","model_reason":"ordinary implementation","effort":"xhigh","depends_on":[],"resources":[],"status":"todo","verification":["npm test"],"open_prerequisites":[]},{"id":"T05","title":"Task T05","file":"plans/efforts/tasks/T05-x.md","phase":1,"model":"sonnet","model_reason":"ordinary implementation","effort":"","depends_on":[],"resources":[],"status":"todo","verification":["npm test"],"open_prerequisites":[]},{"id":"T06","title":"Task T06","file":"plans/efforts/tasks/T06-x.md","phase":1,"model":"sonnet","model_reason":"ordinary implementation","effort":"","depends_on":[],"resources":[],"status":"todo","verification":["npm test"],"open_prerequisites":[]}],"all":[{"id":"T01","phase":1,"status":"todo"},{"id":"T02","phase":1,"status":"todo"},{"id":"T03","phase":1,"status":"todo"},{"id":"T04","phase":1,"status":"todo"},{"id":"T05","phase":1,"status":"todo"},{"id":"T06","phase":1,"status":"todo"}],"max_phase":1,"digest":"da686c71"}')
    // max: one warning for a remaining task, none for a merged one, and nothing else changes
    const m = plan('effort-max', { T01: task('T01', { effort: 'max' }), T02: task('T02', { effort: 'max' }), T03: task('T03', { effort: 'low' }) }, [['T01', 'todo'], ['T02', 'merged'], ['T03', 'todo']])
    r = lint(m, '--json')
    assert.equal(r.code, 0, r.out); assert.equal(r.json.ok, true); assert.deepEqual(r.json.errors, [])
    assert.equal(r.json.warnings.length, 1); assert.match(r.json.warnings[0], /^T01: effort max: /)
    assert.deepEqual(JSON.parse(spawnSync('node', [LINT, m, '--json', '--phase', '2'], { cwd: root, encoding: 'utf8' }).stdout).warnings, [])
    // Unknown value or list: error that names the task, the value and the accepted values
    writeFileSync(join(root, d, 'tasks', 'T07-x.md'), task('T07', { effort: 'Medium' }))
    writeFileSync(join(root, d, 'tasks', 'T08-x.md'), task('T08', { effort: '\n  - high' }))
    writeFileSync(join(root, d, 'tasks', 'T09-x.md'), task('T09', { effort: 'ultra' }))
    r = lint(d, '--json')
    assert.equal(r.code, 1); assert.equal(r.json.ok, false)
    assert.deepEqual(r.json.errors.filter(e => /effort/.test(e)), ['T07: unknown effort "Medium" (low, medium, high, xhigh, max)', 'T08: unreadable effort (a single name: low, medium, high, xhigh, max)', 'T09: unknown effort "ultra" (low, medium, high, xhigh, max)'])
  })

  test('fable: allowed by orchestre.config.json (fable: true); refused by fable: false; without the setting, a warning', () => {
    const d = plan('fable', {
      T01: task('T01', { model: 'fable', reason: 'at the user\'s request' }), T02: task('T02', { model: 'fable', reason: 'x' }),
      T03: task('T03', { model: 'opus', reason: 'architecture' }), T04: task('T04', { phase: 2, depends_on: '[T03]', model: 'fable', reason: 'x' }),
    }, [['T01', 'todo'], ['T02', 'merged'], ['T03', 'todo'], ['T04', 'todo']])
    const config = c => (c == null ? rmSync(join(root, d, 'orchestre.config.json'), { force: true }) : writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify(c)))
    const fab = x => x.filter(e => /fable/.test(e))
    // Without the setting: warnings for the remaining tasks (T02 merged has none), nothing blocks
    config(null)
    let r = lint(d, '--json')
    assert.equal(r.code, 0, r.out); assert.equal(r.json.fable, null)
    assert.deepEqual(fab(r.json.warnings).map(x => x.slice(0, 3)), ['T01', 'T04'])
    assert.match(fab(r.json.warnings)[0], /^T01: model fable, without a "fable" setting in orchestre\.config\.json: to settle with the user \(\/orchestre:ready\)$/)
    assert.deepEqual(fab(JSON.parse(spawnSync('node', [LINT, d, '--json', '--phase', '1'], { cwd: root, encoding: 'utf8' }).stdout).warnings).map(x => x.slice(0, 3)), ['T01'], '--phase: the phase only')
    // fable: true: nothing
    config({ fable: true, escalation: ['sonnet', 'fable'] })
    r = lint(d, '--json')
    assert.equal(r.code, 0); assert.equal(r.json.fable, true); assert.deepEqual([fab(r.json.errors), fab(r.json.warnings)], [[], []])
    // fable: false: error for each remaining task on fable, all phases, and for the escalation
    config({ fable: false, escalation: ['sonnet', 'fable'] })
    r = lint(d, '--json')
    assert.equal(r.code, 1); assert.equal(r.json.fable, false)
    assert.deepEqual(fab(r.json.errors), ['T01: model fable, refused by orchestre.config.json (fable: false): move the task to opus, or set fable: true if the user wants it', 'T04: model fable, refused by orchestre.config.json (fable: false): move the task to opus, or set fable: true if the user wants it', 'orchestre.config.json: "escalation" contains fable, refused by fable: false'])
    assert.equal(fab(JSON.parse(spawnSync('node', [LINT, d, '--json', '--phase', '1'], { cwd: root, encoding: 'utf8' }).stdout).errors).length, 3, 'with --phase too: the setting applies to the whole plan')
    assert.ok(lint(d).out.includes('✗ T01: model fable, refused'), 'as text')
    // Without a task on fable, fable: false says nothing; an escalation on fable without the setting warns
    writeFileSync(join(root, d, 'tasks', 'T01-x.md'), task('T01', { model: 'opus', reason: 'x' })); writeFileSync(join(root, d, 'tasks', 'T04-x.md'), task('T04', { phase: 2, depends_on: '[T03]', model: 'opus', reason: 'x' }))
    config({ fable: false })
    r = lint(d, '--json')
    assert.equal(r.code, 0); assert.deepEqual([fab(r.json.errors), fab(r.json.warnings)], [[], []])
    config({ escalation: ['fable'] })
    assert.deepEqual(fab(lint(d, '--json').json.warnings), ['orchestre.config.json: "escalation" contains fable, without a "fable" setting: to settle with the user (/orchestre:ready)'])
    // A value that is not a boolean: error
    config({ fable: 'no' })
    r = lint(d, '--json')
    assert.equal(r.code, 1); assert.deepEqual(fab(r.json.errors), ['orchestre.config.json: "fable" must be true or false']); assert.equal(r.json.fable, null)
  })

  test('language: "en" by default, the value of orchestre.config.json otherwise; an empty or non-text value is an error', () => {
    const d = plan('lang', { T01: task('T01') })
    assert.equal(lint(d, '--json').json.language, 'en')
    writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify({ language: ' fr ' }))
    let r = lint(d, '--json'); assert.equal(r.code, 0); assert.equal(r.json.language, 'fr')
    for (const bad of ['', 3, null]) {
      writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify({ language: bad }))
      r = lint(d, '--json'); assert.equal(r.code, 1, JSON.stringify(bad)); assert.deepEqual(r.json.errors, ['orchestre.config.json: "language" must be a non-empty text, like "en" or "fr"']); assert.equal(r.json.language, 'en')
    }
  })

  test('ruling_wait_minutes (0.21.0): absent, 0, 15 and 60 accepted; anything but an integer from 0 to 60 is an error', () => {
    const d = plan('wait', { T01: task('T01') })
    const withWait = x => { writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify(x === undefined ? {} : { ruling_wait_minutes: x })); return lint(d, '--json') }
    for (const ok of [undefined, 0, 1, 15, 60]) { const r = withWait(ok); assert.equal(r.code, 0, JSON.stringify(ok)); assert.deepEqual(r.json.errors, []) }
    for (const bad of [-1, 61, 1.5, '15', null, true, [15]]) {
      const r = withWait(bad)
      assert.equal(r.code, 1, JSON.stringify(bad))
      assert.deepEqual(r.json.errors, [`orchestre.config.json: "ruling_wait_minutes" must be an integer from 0 to 60 (15 when absent, 0 to never wait), not ${JSON.stringify(bad)}`])
    }
  })

  test('real_data (1.1.0): a list of names of 3 characters or more; a verification of a task still to do, or a setup command, that names one is an error', () => {
    const d = plan('real', { T01: task('T01') })
    const withData = c => { writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify(c)); return lint(d, '--json') }
    for (const ok of [[], ['db.prod.example.com', 'customers.csv']]) assert.deepEqual(withData({ real_data: ok }).json.errors, [], JSON.stringify(ok))
    for (const bad of ['db.prod', null, [3], [''], ['ab'], {}]) {
      const r = withData({ real_data: bad })
      assert.equal(r.code, 1, JSON.stringify(bad))
      assert.deepEqual(r.json.errors, [`orchestre.config.json: "real_data" must be a list of names of at least 3 characters (a host, a database, a dump file), not ${JSON.stringify(bad)}`])
    }
    const r = withData({ real_data: ['DB.prod'], setup: ['npm ci', 'seed --from db.PROD'], shared_setup: {} })
    assert.deepEqual(r.json.errors, ['orchestre.config.json: setup: `seed --from db.PROD` names "DB.prod" of "real_data": the guard would refuse it during the run'])
    const e = plan('real-task', { T01: task('T01').replace(/verification:\n/, 'verification:\n  - "dump-check customers.csv"\n') })
    writeFileSync(join(root, e, 'orchestre.config.json'), JSON.stringify({ real_data: ['customers.csv'] }))
    assert.deepEqual(lint(e, '--json').json.errors, ['T01: `dump-check customers.csv` names "customers.csv" of "real_data": the guard would refuse it during the run'])
  })

  test('token estimate: "1.0M", "0.5 M" and "1,2 M" of 0.11 read alike', () => {
    const d = plan('tok', { T01: task('T01'), T02: task('T02').replace('token_estimate: 1.0M', 'token_estimate: 0.5 M'), T03: task('T03').replace('token_estimate: 1.0M', 'token_estimate: "1,2 M"') })
    assert.deepEqual(lint(d, '--json').json.tasks.map(t => t.token_estimate), [1, 0.5, 1.2])
    assert.match(lint(d).out, /phase 1 2\.7M · total 2\.7M/)
  })

  test('context_budget and max_turns (dropped from the template): a task that still carries them stays valid, without a warning', () => {
    const d = plan('legacy-budget', { T01: task('T01').replace('token_estimate: 1.0M', 'context_budget: 40%\ntoken_estimate: 1.0M\nmax_turns: 60') })
    const r = lint(d, '--json')
    assert.equal(r.code, 0, r.out + r.err); assert.deepEqual(r.json.errors, []); assert.deepEqual(r.json.warnings, [])
    assert.equal(r.json.tasks[0].token_estimate, 1)
  })
  test('merges read on the first parent only: a worker commit "task T03: …" inside the branch of T04 does not merge T03', () => {
    const d = plan('firstparent', { T03: task('T03'), T04: task('T04') })
    git('add', '.'); git('commit', '-qm', 'plan firstparent'); git('switch', '-qc', 'plan/firstparent')
    git('switch', '-qc', 'task/T04'); git('commit', '-q', '--allow-empty', '-m', 'task T03: share a helper'); git('switch', '-q', 'plan/firstparent')
    git('merge', '-q', '--no-ff', 'task/T04', '-m', 'task T04: Task T04')
    const r = lint(d, '--json', '--integration', 'plan/firstparent')
    assert.deepEqual(r.json.all.map(t => [t.id, t.status]), [['T03', 'todo'], ['T04', 'merged']])
    git('switch', '-q', 'plan/ok')
  })

  test('files of the French format next to tasks/, and French values in orchestre.config.json: errors (default_mode) or warning (evaluator)', () => {
    const d = plan('leftover', { T01: task('T01') })
    for (const f of ['SUIVI.md', 'PREREQUIS.md', 'suivi.json']) writeFileSync(join(root, d, f), 'x')
    writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify({ default_mode: 'devia', evaluator: 'systematique' }))
    const r = lint(d, '--json')
    assert.equal(r.code, 1)
    assert.deepEqual(r.json.errors.map(e => e.replace(/node ".*?"/, 'node "…"')), [
      'SUIVI.md: file of the French format of orchestre 0.11 next to tasks/: run node "…" plans/leftover, which converts what is left',
      'PREREQUIS.md: file of the French format of orchestre 0.11 next to tasks/: run node "…" plans/leftover, which converts what is left',
      'suivi.json: file of the French format of orchestre 0.11 next to tasks/: run node "…" plans/leftover, which converts what is left',
      'orchestre.config.json: "default_mode" must be auto, deviation or phase, not "devia"',
    ])
    assert.ok(r.json.warnings.includes('orchestre.config.json: "evaluator" is indicative and only takes "always" (the evaluation is always systematic), not "systematique"'))
    for (const f of ['SUIVI.md', 'PREREQUIS.md', 'suivi.json']) rmSync(join(root, d, f))
    writeFileSync(join(root, d, 'orchestre.config.json'), JSON.stringify({ default_mode: 'deviation', evaluator: 'always' }))
    const ok = lint(d, '--json'); assert.equal(ok.code, 0); assert.deepEqual(ok.json.warnings, [])
  })

  test('ids across plans (0.18.0): a branch task/<id> left by another plan refuses a plan that never ran; used_prefixes; --used-prefixes', () => {
    // Plan alpha: committed on its branch only (pull request not merged), it ran T21 (branch task/T21)
    git('switch', '-q', 'main'); git('switch', '-qc', 'plan/alpha')
    plan('alpha', { T21: task('T21'), T22: task('T22') }); git('add', 'plans/alpha'); git('commit', '-qm', 'plan alpha')
    git('switch', '-qc', 'task/T21'); git('commit', '-q', '--allow-empty', '-m', 'work of alpha'); git('switch', '-q', 'main')
    assert.ok(!existsSync(join(root, 'plans', 'alpha')), 'alpha lives on its branch only')
    // Plan beta, prepared from main with the same ids
    git('switch', '-qc', 'plan/beta'); const b = plan('beta', { T21: task('T21'), T23: task('T23') }); git('add', b); git('commit', '-qm', 'plan beta')
    const r = lint(b, '--json', '--integration', 'plan/beta')
    assert.equal(r.code, 1, r.out)
    const e = r.json.errors.filter(x => x.startsWith('T21: '))
    assert.equal(e.length, 1, JSON.stringify(r.json.errors))
    assert.ok(e[0].startsWith('T21: a branch task/T21 already exists and this plan has never run: its worker would take it back'), e[0])
    assert.ok(e[0].includes('the task T21 of plans/alpha on plan/alpha') && e[0].includes('git branch -D task/T21'), e[0])
    assert.ok(!r.json.errors.some(x => x.startsWith('T23')), 'T23: no branch, no error')
    assert.ok(r.json.used_prefixes.includes('T'))
    // Without --integration, git is not read: no error
    assert.equal(lint(b, '--json').json.ok, true)
    // A plan that has run keeps its branches: a run in progress.json, or a task no longer todo
    writeFileSync(join(root, b, 'progress.json'), JSON.stringify({ runs: [{ number: 1 }] }))
    assert.equal(lint(b, '--json', '--integration', 'plan/beta').json.ok, true)
    rmSync(join(root, b, 'progress.json'))
    writeFileSync(join(root, b, 'PROGRESS.md'), PROGRESS([['T21', 'blocked'], ['T23', 'todo']]))
    assert.ok(!lint(b, '--json', '--integration', 'plan/beta').json.errors.some(x => x.startsWith('T21: a branch')))
    writeFileSync(join(root, b, 'PROGRESS.md'), PROGRESS([['T21', 'todo'], ['T23', 'todo']]))
    // A branch of no plan found: refused too, without a plan to name
    git('branch', 'task/T23-r2', 'main')
    const o = lint(b, '--json', '--integration', 'plan/beta').json.errors.find(x => x.startsWith('T23: '))
    assert.ok(o && o.includes('(a task of a plan no longer here, or an older attempt)'), o)
    git('branch', '-q', '-D', 'task/T23-r2')
    // Without a plan: the prefixes in use, for /orchestre:prepare
    const u = JSON.parse(spawnSync('node', [LINT, '--used-prefixes'], { cwd: root, encoding: 'utf8' }).stdout)
    assert.ok(u.used_prefixes.includes('T'))
    assert.deepEqual(u.plans.find(x => x.plan === 'plans/alpha on plan/alpha'), { plan: 'plans/alpha on plan/alpha', prefixes: ['T'] })
    assert.ok(u.task_branches.includes('T21'))
    // A plan with its own prefix: neither the branch task/T21 nor plan alpha concern it
    git('switch', '-q', 'main'); git('switch', '-qc', 'plan/gamma'); const g = plan('gamma', { GA01: task('GA01'), GA02: task('GA02', { depends_on: '[GA01]' }) }); git('add', g); git('commit', '-qm', 'plan gamma')
    const gr = lint(g, '--json', '--integration', 'plan/gamma')
    assert.equal(gr.json.ok, true, JSON.stringify(gr.json.errors)); assert.deepEqual(gr.json.tasks.map(t => t.id), ['GA01', 'GA02'])
    git('switch', '-q', 'plan/ok')
    for (const x of ['task/T21', 'plan/alpha', 'plan/beta', 'plan/gamma']) git('branch', '-q', '-D', x)
  })

  test('--reader (0.18.1): the fields of the workflow only, one line, digest of these fields; it changes with a status; plan in error printed with its digest', () => {
    const src = readFileSync(LINT, 'utf8')
    const planDigest = new Function(src.match(/\nfunction planDigest\(p\) \{\n[\s\S]*?\n\}/)[0] + '\nreturn planDigest')()
    const R = plan('reader', { T01: task('T01'), T02: task('T02', { depends_on: '[T01]', model: null, reason: null, prerequisites: '[D1]', resources: '[local-db]' }) })
    writeFileSync(join(root, R, 'PREREQUISITES.md'), '| ID | Type | Prerequisite | Status | Evidence |\n|----|------|--------------|--------|----------|\n| D1 | decision | Choose the schema | open | — |\n')
    const r = lint(R, '--reader', '--phase', '1')
    assert.equal(r.code, 0, r.out + r.err)
    assert.equal(r.out.trim().split('\n').length, 1, 'one line: no warning after the JSON')
    const j = JSON.parse(r.out)
    assert.deepEqual(Object.keys(j), ['ok', 'errors', 'tasks', 'all', 'max_phase', 'digest'])
    assert.deepEqual(Object.keys(j.tasks[0]), ['id', 'title', 'file', 'phase', 'model', 'model_reason', 'effort', 'depends_on', 'resources', 'status', 'verification', 'open_prerequisites'])
    assert.deepEqual(Object.keys(j.tasks[1]), ['id', 'title', 'file', 'phase', 'effort', 'depends_on', 'resources', 'status', 'verification', 'open_prerequisites'], 'no model: left out, as in --json')
    assert.deepEqual(j.tasks[1].open_prerequisites, ['D1']); assert.deepEqual(j.tasks[1].resources, ['local-db'])
    assert.equal(j.digest, planDigest(j))
    // The same values as --json, for the fields the workflow reads
    const full = lint(R, '--json', '--phase', '1').json
    assert.deepEqual(j.tasks.map(t => [t.id, t.file, t.status, t.depends_on, t.verification]), full.tasks.map(t => [t.id, t.file, t.status, t.depends_on, t.verification]))
    assert.equal(j.max_phase, full.max_phase); assert.deepEqual(j.all, full.all)
    // A status that changes changes the digest
    writeFileSync(join(root, R, 'PROGRESS.md'), PROGRESS([['T01', 'cancelled'], ['T02', 'todo']]))
    const j2 = JSON.parse(lint(R, '--reader', '--phase', '1').out)
    assert.equal(j2.tasks[0].status, 'cancelled'); assert.notEqual(j2.digest, j.digest); assert.equal(j2.digest, planDigest(j2))
    // Plan in error: exit code 1, the errors in the JSON, with their digest
    const E = plan('reader-ko', { T01: task('T01', { depends_on: '[T09]' }) })
    const e = lint(E, '--reader')
    assert.equal(e.code, 1)
    const je = JSON.parse(e.out)
    assert.equal(je.ok, false); assert.ok(je.errors.some(x => x.includes('T09')), JSON.stringify(je.errors)); assert.equal(je.digest, planDigest(je))
  })

  test('challenge (0.22.0): boolean key, in --reader and its digest only when true; refused when it is not true or false', () => {
    const src = readFileSync(LINT, 'utf8')
    const planDigest = new Function(src.match(/\nfunction planDigest\(p\) \{\n[\s\S]*?\n\}/)[0] + '\nreturn planDigest')()
    const C = plan('chal', { T01: task('T01'), T02: task('T02', { challenge: 'true' }), T03: task('T03', { challenge: 'false' }), T04: task('T04', { challenge: '' }) })
    const r = lint(C, '--reader', '--phase', '1')
    assert.equal(r.code, 0, r.out + r.err)
    const j = JSON.parse(r.out)
    assert.deepEqual(j.tasks.map(t => t.challenge), [undefined, true, undefined, undefined], 'only true is in the view')
    assert.equal(j.digest, planDigest(j))
    const f = lint(C, '--json', '--phase', '1').json.tasks
    assert.deepEqual(f.map(t => t.challenge), [undefined, true, undefined, undefined], 'and in --json')
    // The digest changes with the key, and a plan without any keeps its digest
    const plain = JSON.parse(lint(plan('chal0', { T01: task('T01'), T02: task('T02'), T03: task('T03', { challenge: 'false' }), T04: task('T04') }), '--reader', '--phase', '1').out)
    assert.notEqual(planDigest({ ...j, digest: undefined }), planDigest({ ...plain, tasks: plain.tasks.map((t, i) => ({ ...t, file: j.tasks[i].file })) }))
    assert.equal(planDigest({ ...plain, tasks: plain.tasks.map(t => ({ ...t, challenge: undefined })) }), plain.digest)
    for (const bad of ['yes', '1', 'True', '[true]']) {
      const e = lint(plan(`chal-${bad.replace(/\W/g, '')}`, { T01: task('T01', { challenge: bad }) }), '--json')
      assert.equal(e.code, 1, bad); assert.ok(e.json.errors.includes('T01: challenge must be true or false'), JSON.stringify(e.json.errors))
    }
  })

  // --scope (0.19.0): the scope check of a task branch, in the temporary repository
  const put = (path, text) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text) }
  const commit = (msg, ...paths) => { git('add', '--', ...paths); git('commit', '-q', '-m', msg) }
  const scopeOf = (id, branch, integ = 'plan/scope') => { const r = lint('plans/scope', '--scope', id, '--branch', branch, '--integration', integ); return { ...r, rep: r.out ? JSON.parse(r.out) : null } }
  const scopeDigest = new Function(readFileSync(LINT, 'utf8').match(/\nfunction scopeDigest\(p\) \{\n[\s\S]*?\n\}/)[0] + '\nreturn scopeDigest')()
  git('switch', '-qc', 'plan/scope')
  // Owned: a glob, an exact file whose comment holds a "*" (still exact), an exact file written "./", a directory, a glob that
  // ends inside a name ("lib/gl*" owns "lib/glob-x.js"), and "*.md", which owns nothing (no text before its "*")
  const S = plan('scope', { SC01: task('SC01', { files: ['src/sc/**', '"docs/sc.md # its backup *.bak is not owned"', './lib/exact.js', 'lib/dir/', 'lib/gl*', '*.md'] }) })
  // Each file has its own content, so that git pairs no deletion with an unrelated addition as a rename
  put('tests/keep.test.js', 'one\n'); put('tests/old.test.js', 'a\nb\nc\nd\ne\nf\ng\nh\n'); put('src/sc/a.js', 'first\nsecond\nthird\n'); put('docs/sc.md', 'doc\nit.only(\n'); put('README.md', 'readme\n')
  put('src/sc/OldSpec.kt', 'spec kotlin\n'); put('notes.txt', 'notes\n'); put('lib/was.js', 'w1\nw2\nw3\nw4\n')
  commit('plan scope', S, 'tests/keep.test.js', 'tests/old.test.js', 'src/sc/a.js', 'docs/sc.md', 'README.md', 'src/sc/OldSpec.kt', 'notes.txt', 'lib/was.js')
  git('switch', '-qc', 'task/SC01')
  // docs/sc.md: a line removed that carries a marker ("-it.only(") is not reported
  put('src/sc/a.js', 'first\n// @Ignore\n// @IgnoreProperties\nsecond\nthird\n'); put('src/sc/deep/b.js', 'b\n'); put('docs/sc.md', 'doc\nmore\n')
  put('src/sc/c.test.js', "describe('x', () => {\n  it.skip('a', () => {})\n  xit('b')\n  exit(1)\n  it.only('c')\n})\n"); put('src/sc/with space.rs', 'fn a() {}\n#[ignore]\n')
  // The other markers, each next to a near miss that is not one (after a letter, a "." or a "$"; "@Ignore" followed by a "$")
  put('src/sc/markers.txt', "xdescribe('a')\nit.todo('b')\n@pytest.mark.skipif(x)\nt.Skip(\"c\")\nfit.todo('n')\nobj.xdescribe('n')\nst.Skip(\"n\")\n$xit('n')\n@Ignore$n\n")
  // A double quote in a name: git quotes the path of the header "+++ " ("b/src/sc/q\"x.js"); its added line "++ b/evil.js" reads
  // "+++ b/evil.js" in the patch, which is not a header inside a hunk
  put('src/sc/q"x.js', "a\n++ b/evil.js\nxit('q')\n")
  // A control character, a tab and an accent in a name: git quotes the path ("b/src/sc/ctl\001\té.js"), with an octal escape that
  // JSON.parse cannot read
  const CTL = 'src/sc/ctl\x01\té.js'
  put(CTL, "it.skip('c')\n")
  put('lib/exact.js', 'exact\n'); put('lib/dir/x.js', 'in dir\n'); put('lib/glob-x.js', 'glob\n'); git('rm', '-q', 'src/sc/OldSpec.kt')
  // A copy of a.js as it was, while a.js changes: what git reports as a copy when the user sets diff.renames=copies
  put('src/sc/a-copy.js', 'first\nsecond\nthird\n')
  commit('task SC01: owned files', 'src/sc/a-copy.js', 'src/sc/a.js', 'src/sc/deep/b.js', 'docs/sc.md', 'src/sc/c.test.js', 'src/sc/with space.rs', 'src/sc/markers.txt', 'src/sc/q"x.js', CTL, 'lib/exact.js', 'lib/dir/x.js', 'lib/glob-x.js')
  put('README.md', 'readme\nedited\n'); put('lib/other.js', 'other\n'); put('docs/sc.md.bak', 'backup\n'); git('rm', '-q', 'tests/keep.test.js', 'notes.txt'); git('mv', 'tests/old.test.js', 'tests/fresh.test.js'); git('mv', 'lib/was.js', 'lib/is.js')
  // git lists the rename by its new name, "tests/fresh.test.js", before "tests/keep.test.js": tests_removed is sorted all the same
  commit('task SC01: outside', 'README.md', 'lib/other.js', 'docs/sc.md.bak', 'tests', 'lib')
  const expected = {
    task: 'SC01', branch: 'task/SC01',
    files: ['README.md', 'docs/sc.md', 'docs/sc.md.bak', 'lib/dir/x.js', 'lib/exact.js', 'lib/glob-x.js', 'lib/is.js', 'lib/other.js', 'lib/was.js', 'notes.txt', 'src/sc/OldSpec.kt', 'src/sc/a-copy.js', 'src/sc/a.js','src/sc/c.test.js', CTL,
      'src/sc/deep/b.js', 'src/sc/markers.txt', 'src/sc/q"x.js', 'src/sc/with space.rs', 'tests/fresh.test.js', 'tests/keep.test.js', 'tests/old.test.js'],
    outside: ['README.md', 'docs/sc.md.bak', 'lib/is.js', 'lib/other.js', 'lib/was.js', 'notes.txt', 'tests/fresh.test.js', 'tests/keep.test.js', 'tests/old.test.js'],
    // A test path is matched case-insensitively ("OldSpec"); a file deleted or renamed that is not a test is not here
    tests_removed: ['src/sc/OldSpec.kt', 'tests/keep.test.js', 'tests/old.test.js'],
    skips_added: [
      { file: 'src/sc/a.js', line: 2, marker: '@Ignore' },
      { file: 'src/sc/c.test.js', line: 2, marker: '.skip(' }, { file: 'src/sc/c.test.js', line: 3, marker: 'xit(' }, { file: 'src/sc/c.test.js', line: 5, marker: '.only(' },
      { file: CTL, line: 1, marker: '.skip(' },
      { file: 'src/sc/markers.txt', line: 1, marker: 'xdescribe(' }, { file: 'src/sc/markers.txt', line: 2, marker: 'it.todo(' },
      { file: 'src/sc/markers.txt', line: 3, marker: '@pytest.mark.skip' }, { file: 'src/sc/markers.txt', line: 4, marker: 't.Skip(' },
      { file: 'src/sc/q"x.js', line: 3, marker: 'xit(' },
      { file: 'src/sc/with space.rs', line: 2, marker: '#[ignore]' },
    ],
  }
  let scope
  test('--scope: one line of JSON with task, branch, files, outside (a glob and an exact entry own their files), tests_removed (deleted and renamed), skips_added (file and line) and digest; exit code 0 with gaps', () => {
    const r = scopeOf('SC01', 'task/SC01'); scope = r.rep
    assert.equal(r.code, 0, r.out + r.err); assert.equal(r.out.trim().split('\n').length, 1); assert.equal(r.err, '')
    assert.deepEqual(Object.keys(r.rep), ['task', 'branch', 'files', 'outside', 'tests_removed', 'skips_added', 'digest'])
    const { digest, ...fields } = r.rep
    assert.deepEqual(fields, expected); assert.equal(digest, scopeDigest(fields))
    // The plan folder may come after the options: their values are not read as the plan
    const last = lint('--scope', 'SC01', '--branch', 'task/SC01', '--integration', 'plan/scope', 'plans/scope')
    assert.equal(last.code, 0, last.err); assert.deepEqual(JSON.parse(last.out), r.rep)
    // The user's git settings do not change the report, one at a time: diff.renames=copies would turn the addition of a-copy.js
    // into a copy; colors, paths without "b/", an external diff or a textconv (here "true": nothing) would change the patch;
    // core.quotepath=false leaves the "é" of the quoted name raw, as UTF-8
    writeFileSync(join(root, '.git', 'info', 'attributes'), '* diff=nop\n')
    for (const [k, v] of [['diff.renames', 'copies'], ['color.diff', 'always'], ['diff.noprefix', 'true'], ['diff.external', 'true'], ['diff.nop.textconv', 'true'], ['core.quotepath', 'false']]) {
      git('config', k, v); const u = scopeOf('SC01', 'task/SC01'); git('config', '--unset', k)
      assert.equal(u.code, 0, `${k}=${v}: ${u.err}`); assert.deepEqual(u.rep, r.rep, `${k}=${v}`)
    }
    rmSync(join(root, '.git', 'info', 'attributes'))
    // A file named like the range ("plan/scope...task/SC01") does not make git read the range as a path: "--" ends the revisions
    put('plan/scope...task/SC01', 'x\n'); const named = scopeOf('SC01', 'task/SC01'); rmSync(join(root, 'plan'), { recursive: true })
    assert.equal(named.code, 0, named.err); assert.deepEqual(named.rep, r.rep, 'a file named like the range')
    // owned_files written as a single value, not a list, is read as a list of one
    const one = plan('scope-one', { SO01: task('SO01').replace(/owned_files:\n  - .*\n/, 'owned_files: src/sc/**\n') })
    const single = lint(one, '--scope', 'SO01', '--branch', 'task/SC01', '--integration', 'plan/scope'); rmSync(join(root, one), { recursive: true })
    assert.equal(single.code, 0, single.err); assert.deepEqual(JSON.parse(single.out).outside, expected.files.filter(f => !f.startsWith('src/sc/')))
  })
  test('--scope: a branch resumed reports only its own files, whether or not the integration branch moved on and was merged into it', () => {
    git('switch', '-q', 'plan/scope'); put('src/sc/from-integration.js', 'i\n'); put('other-integration.txt', '// it.skip(\n'); commit('integration moves on', 'src/sc/from-integration.js', 'other-integration.txt')
    const r = scopeOf('SC01', 'task/SC01'); assert.equal(r.code, 0, r.out + r.err); assert.deepEqual(r.rep, scope, 'integration moved on, branch not updated')
    git('switch', '-q', 'task/SC01'); git('merge', '-q', '--no-edit', 'plan/scope')
    const r2 = scopeOf('SC01', 'task/SC01'); assert.equal(r2.code, 0, r2.out + r2.err); assert.deepEqual(r2.rep, scope, 'integration branch merged into it')
    put('src/sc/after-merge.js', 'x\n'); commit('task SC01: after the merge', 'src/sc/after-merge.js')
    assert.deepEqual(scopeOf('SC01', 'task/SC01').rep.files, [...expected.files, 'src/sc/after-merge.js'].sort(), 'its own work after the merge is still seen')
  })
  test('--scope: the digest changes with each field (task, branch, files, outside, tests_removed, skips_added: file, line, marker)', () => {
    const { digest, ...f } = scope
    const variants = {
      task: { ...f, task: 'SC02' }, branch: { ...f, branch: 'task/SC01-r2' }, files: { ...f, files: [...f.files, 'z'] }, outside: { ...f, outside: f.outside.slice(1) },
      tests_removed: { ...f, tests_removed: f.tests_removed.slice(1) }, skips_added: { ...f, skips_added: f.skips_added.slice(1) },
      'skip file': { ...f, skips_added: f.skips_added.map((s, i) => (i ? s : { ...s, file: 'src/sc/b.js' })) },
      'skip line': { ...f, skips_added: f.skips_added.map((s, i) => (i ? s : { ...s, line: 9 })) },
      'skip marker': { ...f, skips_added: f.skips_added.map((s, i) => (i ? s : { ...s, marker: '.only(' })) },
    }
    const seen = new Set([digest])
    for (const [k, v] of Object.entries(variants)) { const d = scopeDigest(v); assert.ok(!seen.has(d), `the digest ignores ${k}`); seen.add(d) }
    assert.match(digest, /^[0-9a-f]{8}$/)
  })
  test('--scope: a clean branch reports nothing; a file added then removed leaves nothing; a removed test is still reported', () => {
    git('switch', '-q', 'plan/scope'); git('branch', '-q', 'task/SC03'); git('switch', '-q', 'task/SC03')
    const r = scopeOf('SC01', 'task/SC03'); assert.equal(r.code, 0)
    assert.deepEqual({ ...r.rep, digest: undefined }, { task: 'SC01', branch: 'task/SC03', files: [], outside: [], tests_removed: [], skips_added: [], digest: undefined })
    put('src/sc/own.test.js', 'x\n'); commit('task SC01: a test', 'src/sc/own.test.js'); git('rm', '-q', 'src/sc/own.test.js'); commit('task SC01: removed', 'src/sc')
    assert.deepEqual(scopeOf('SC01', 'task/SC03').rep.files, [], 'added then removed: nothing left')
    git('rm', '-q', 'tests/keep.test.js'); commit('task SC01: remove a test', 'tests')
    const r2 = scopeOf('SC01', 'task/SC03').rep; assert.deepEqual(r2.tests_removed, ['tests/keep.test.js']); assert.deepEqual(r2.outside, ['tests/keep.test.js'])
  })
  test('--scope: an invalid call exits with 2 and prints nothing on stdout; the function never calls process.exit()', () => {
    // A branch with no history in common with the integration branch
    git('switch', '-q', '--orphan', 'task/SC05'); writeFileSync(join(root, 'alone.txt'), 'alone\n'); git('add', '--', 'alone.txt'); git('commit', '-q', '-m', 'alone'); git('switch', '-q', 'plan/scope')
    // Each call with the message that names its refusal: a guard taken away would still exit 2 through a later one
    const calls = [
      [['--scope', 'SC01', '--integration', 'plan/scope'], /needs a valid --branch/], [['--scope', 'SC01', '--branch', 'task/SC01'], /needs a valid --integration/],
      [['--scope', 'SC09', '--branch', 'task/SC01', '--integration', 'plan/scope'], /^unknown task: SC09$/m],
      [['--scope', 'SC01', '--branch', 'task/nope', '--integration', 'plan/scope'], /^branch not found: task\/nope$/m], [['--scope', 'SC01', '--branch', 'task/SC01', '--integration', 'plan/nope'], /^branch not found: plan\/nope$/m],
      [['--scope', 'SC01', '--branch', 'task/SC05', '--integration', 'plan/scope'], /^cannot diff plan\/scope\.\.\.task\/SC05/m],
      // A name that git resolves but that is not a local branch
      [['--scope', 'SC01', '--branch', 'HEAD', '--integration', 'plan/scope'], /^branch not found: HEAD$/m],
      [['--scope', 'SC01', '--branch', '--output=x', '--integration', 'plan/scope'], /needs a valid --branch/],
      [['--scope', '--branch', 'task/SC01', '--integration', 'plan/scope'], /needs a task id/], [['--branch', 'task/SC01', '--integration', 'plan/scope', '--scope'], /needs a task id/],
      [['--scope', 'SC01', '--branch', 'task/SC01', '--integration', 'plan/scope', '--json'], /cannot go with --json/], [['--scope', 'SC01', '--branch', 'task/SC01', '--integration', 'plan/scope', '--reader'], /cannot go with --json/],
    ]
    for (const [c, msg] of calls) { const r = lint('plans/scope', ...c); assert.equal(r.code, 2, `${c.join(' ')}: ${r.code} ${r.out}${r.err}`); assert.equal(r.out, '', c.join(' ')); assert.match(r.err, msg, c.join(' ')) }
    assert.ok(!existsSync(join(root, 'x')))
    // An option-like name is refused for what it is, not as an unknown branch ("refs/heads/--output=x" alone would also fail)
    assert.match(lint('plans/scope', '--scope', 'SC01', '--branch', 'task/SC01', '--integration', '--output=x').err, /invalid integration branch/)
    assert.ok(!/process\.exit\(/.test(readFileSync(LINT, 'utf8').match(/\nfunction scopeReport\(t\) \{\n[\s\S]*?\n\}/)[0]))
    // Nor the dispatch to it, nor anything after the plan is read (comments aside)
    const src = readFileSync(LINT, 'utf8'), from = src.indexOf('\nlint: {')
    assert.ok(from > 0); assert.ok(!/process\.exit\(/.test(src.slice(from).replace(/\/\/.*$/gm, '')))
    // The other modes are unchanged by the new options: the plan is still read as before
    assert.equal(lint('plans/scope', '--json').json.ok, true)
  })
  test('--scope: a big report goes through a pipe whole (no process.exit() cutting the output at 64 KB)', () => {
    git('switch', '-q', 'plan/scope'); git('switch', '-qc', 'task/SC04')
    for (let i = 0; i < 1500; i++) writeFileSync(join(root, `big-${String(i).padStart(5, '0')}-long-name-to-fill-the-output.txt`), 'x\n')
    git('add', '--', 'big-*.txt'); git('commit', '-q', '-m', 'task SC01: many files')
    const r = scopeOf('SC01', 'task/SC04'); assert.equal(r.code, 0, r.err); assert.ok(r.out.length > 65536, String(r.out.length)); assert.ok(r.rep.outside.length >= 1500)
    assert.equal(r.rep.digest, scopeDigest(r.rep))
  })
  git('switch', '-q', 'plan/ok')
  for (const b of ['task/SC01', 'task/SC03', 'task/SC04', 'task/SC05', 'plan/scope']) git('branch', '-q', '-D', b)

  console.log(`plan-lint: ALL GREEN (${n} tests)`)
} finally {
  rmSync(root, { recursive: true, force: true })
}
