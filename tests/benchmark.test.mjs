// Test of the benchmark plan (tests/benchmark/, laid down by tests/toy-repo.sh <folder> --benchmark).
// Usage: node tests/benchmark.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

const ROOT = resolve('.')
const PLAN_LINT = join(ROOT, 'plugins', 'orchestre', 'scripts', 'plan-lint.mjs')
const tmp = mkdtempSync(join(tmpdir(), 'benchmark-'))
let n = 0
const test = (name, fn) => { fn(); n++; console.log('ok ·', name) }

try {
  const d = join(tmp, 'repo')
  const r = spawnSync('sh', [join(ROOT, 'tests', 'toy-repo.sh'), d, '--benchmark'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const git = (...a) => spawnSync('git', a, { cwd: d, encoding: 'utf8' })
  assert.equal(git('switch', '-q', 'plan/bench').status, 0)
  const lint = spawnSync(process.execPath, [PLAN_LINT, 'plans/bench', '--json', '--integration', 'plan/bench'], { cwd: d, encoding: 'utf8' })
  const j = JSON.parse(lint.stdout)

  test('valid plan, without a warning', () => {
    assert.equal(j.ok, true, lint.stdout)
    assert.deepEqual(j.warnings, [])
    assert.equal(j.language, 'en')
  })

  test('6 to 8 tasks in 2 phases, ids apart from the demo plan', () => {
    assert.ok(j.tasks.length >= 6 && j.tasks.length <= 8)
    assert.deepEqual([...new Set(j.tasks.map(t => t.phase))].sort(), [1, 2])
    assert.ok(j.tasks.every(t => /^B\d+$/.test(t.id)))
  })

  test('the shapes the benchmark needs: haiku, challenge, parallel, dependency', () => {
    assert.ok(j.tasks.some(t => t.model === 'haiku'))
    assert.equal(j.tasks.filter(t => t.challenge === true).length, 1)
    assert.ok(j.tasks.some(t => (t.depends_on || []).length > 0))
    const sameBatch = j.tasks.filter(t => t.phase === 1)
    assert.ok(sameBatch.length >= 2 && new Set(sameBatch.map(t => t.parallel_batch)).size === 1)
  })

  test('the starting file carries the comment that the change makes false', () => {
    const f = join(d, 'src', 'lines.sh')
    assert.ok(existsSync(f))
    assert.match(readFileSync(f, 'utf8'), /Always prints exactly 3 lines/)
  })

  test('the default toy repository is unchanged: no benchmark plan', () => {
    const e = join(tmp, 'plain')
    assert.equal(spawnSync('sh', [join(ROOT, 'tests', 'toy-repo.sh'), e], { encoding: 'utf8' }).status, 0)
    assert.ok(!existsSync(join(e, 'plans', 'bench')) && !existsSync(join(e, 'src', 'lines.sh')))
  })
} finally { rmSync(tmp, { recursive: true, force: true }) }
console.log(`${n} pass, 0 fail`)
