// Tests of the view model of the orchestre progress mod (plugins/orchestre/hooks/view-model.mjs and demo.mjs) on
// progress.json files written by the real scripts/progress.mjs in a temporary git repository. The hooks themselves are
// tested by `claude plugin test`.
// Usage: node tests/mod-progress.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import * as M from '../plugins/orchestre/hooks/view-model.mjs'
import * as D from '../plugins/orchestre/hooks/demo.mjs'
import * as U from '../plugins/orchestre/hooks/usage-model.mjs'
import * as S from '../plugins/orchestre/hooks/silence-model.mjs'
import * as G from '../plugins/orchestre/hooks/settings-model.mjs'
import * as K from '../plugins/orchestre/hooks/guard-model.mjs'
import { INHERITED, convertV3 } from '../plugins/orchestre/scripts/progress.mjs'
import { writePayload } from '../plugins/orchestre/scripts/payload.mjs'

const PROGRESS = resolve('plugins/orchestre/scripts/progress.mjs')
const repoRoot = mkdtempSync(join(tmpdir(), 'mod-progress-'))
const git = (...a) => execFileSync('git', a, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const d = join(repoRoot, 'plans', 'demo')
const task = (id, phase, depends_on = []) => `---\nid: ${id}\ntitle: Task ${id} with the long title of the frontmatter\nphase: ${phase}\nmodel: sonnet\nmodel_reason: test\ndepends_on: [${depends_on.join(', ')}]\nowned_files:\n  - src/${id}/**\nresources: []\ntoken_estimate: 1.0M\nverification:\n  - "npm test"\ndefinition_of_done:\n  - "the test passes"\n---\n`
const progress = (cmd, E) => {
  const r = spawnSync(process.execPath, [PROGRESS, cmd, 'plans/demo', '--json', JSON.stringify(E)], { cwd: repoRoot, encoding: 'utf8' })
  assert.equal(r.status, 0, `${cmd}: ${r.stderr}`)
}
const rawFile = () => JSON.parse(readFileSync(join(d, 'progress.json'), 'utf8'))
const readFile = () => M.normalize(rawFile())
const text = lines => lines.map(M.plainText).join('\n')
// 0.26.0: the counters of the "Your turn" card are the line under its title (`meta` stays empty); a long list takes two lines
const counters = card => { if (!card) return ''; const i = card.lines.findIndex(l => l.some(m => m.x) || /^ {2}── later/.test(M.plainText(l))); return card.lines.slice(0, i < 0 ? undefined : i).map(l => M.plainText(l).trim()).join(' | ') }
const EMPTY_SUMMARY = { open_issues: [], tasks: [], not_started: [], deferred: [], added_tasks: [], rulings_applied: [], auto_decisions: [], discarded_amendments: [], waiting: [], waiting_on_prerequisites: [] }
const SECRET = { task: 'T02', title: 'Missing secret', context: '', human: true, options: [] }
let n = 0
const testCase = (name, fn) => { fn(); n++; console.log('ok ·', name) }
/** @type {string[]} */
let scriptNotifications = []

try {
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false')
  writeFileSync(join(repoRoot, 'README.md'), 'x\n'); git('add', '.'); git('commit', '-qm', 'init')
  mkdirSync(join(d, 'tasks'), { recursive: true })
  const T = [['T01', 1], ['T02', 1], ['T03', 2, ['T01']], ['T04', 2, ['T02', 'T03']]]
  for (const [id, ph, dep] of T) writeFileSync(join(d, 'tasks', `${id}-x.md`), task(id, ph, dep))
  writeFileSync(join(d, 'PROGRESS.md'), `# PROGRESS — demo\n\n| ID | Title | Phase | Batch | Depends on | Model | Status | Attempts | Branch | Tokens est. / actual |\n|----|----|----|----|----|----|----|----|----|----|\n${T.map(([id, ph]) => `| ${id} | Task ${id} | ${ph} | — | — | sonnet | todo | 0 | — | 1.0M / — |`).join('\n')}\n\nStatuses: todo · added · merged · blocked · failed · needs-human · cancelled\n`)
  writeFileSync(join(d, 'HANDOFF.md'), '# HANDOFF — demo\n')
  writeFileSync(join(d, 'orchestre.config.json'), JSON.stringify({ integration_branch: 'plan/demo' }))
  git('switch', '-qc', 'plan/demo'); git('add', '.'); git('commit', '-qm', 'plan')

  progress('run-start', { phase: 1, mode: 'auto', parallelism: 2, max_fixes: 2, max_auto_decisions: 3 })
  progress('step', { task: 'T01', step: 'worker', isolated: true })
  progress('step', { task: 'T02', step: 'verification', isolated: true })
  const A = readFile()
  const tA = Date.parse(rawFile().updated) + 90000

  testCase('format: orchestre-progress/4 written by progress.mjs, /3 of 0.19 read alike; the 0.11 formats (suivi.json) and any other refused without guessing', () => {
    assert.ok(A); assert.equal(A.plan, 'demo'); assert.equal(A.tasks.length, 4)
    assert.equal(rawFile().format, 'orchestre-progress/4')
    assert.deepEqual([M.FORMAT, M.FORMATS], ['orchestre-progress/4', ['orchestre-progress/4', 'orchestre-progress/3']])
    assert.deepEqual(M.LEGACY_FORMATS, ['orchestre-suivi/2', 'orchestre-suivi/1'])
    // The same file in /3 (without pending_rulings nor the ids of the issues) is read as in /4
    const { pending_rulings, ...v3 } = rawFile()
    assert.deepEqual(M.normalize({ ...v3, format: 'orchestre-progress/3' }), A)
    assert.equal(M.normalize({ format: 'orchestre-progress/5', tasks: [] }), null)
    assert.equal(M.normalize({ ...rawFile(), format: 'orchestre-progress/2' }), null)
    assert.equal(M.formatOf({ format: 'orchestre-progress/5' }), 'orchestre-progress/5')
    assert.equal(M.normalize({ format: 'orchestre-progress/3' }), null, 'without tasks')
    // A plan of 0.11: the mod does not read it, /orchestre:ready or /orchestre:run migrates it
    for (const f of M.LEGACY_FORMATS) {
      assert.equal(M.normalize({ format: f, taches: [] }), null, f)
      assert.equal(M.normalize({ ...rawFile(), format: f }), null, `${f}, even with English keys`)
    }
    // Missing fields are taken empty: without model_used, the model used is unknown, the rest is unchanged
    const raw = rawFile()
    const v = M.normalize({ ...raw, tasks: raw.tasks.map(({ model_used, ...t }) => t) })
    assert.deepEqual(v.tasks.map(t => [t.id, t.model, t.modelUsed, t.step]), A.tasks.map(t => [t.id, 'sonnet', null, t.step]))
    assert.deepEqual({ ...v, tasks: [] }, { ...A, tasks: [] }, 'the rest unchanged')
    // HANDOFF counts, open prerequisites only, plan-lint errors, issues not settled yet
    const issue = (title, status) => ({ run: 1, task: 'T02', title, context: '', human: false, role: 'open', status, chosen_option: status === 'settled' ? 'A' : null, options: [] })
    const X = M.normalize({ ...raw, handoff: { 'Phase 1': { ticket: { minor: 1, major: 1 }, deviation: { minor: 3, major: 0 } }, 'Phase 2': { deviation: { minor: 0, major: 2 } } }, prerequisites: [{ id: 'D5', type: 'decision', status: 'open', blocks: ['T04'] }, { id: 'D6', type: 'access', status: 'done', blocks: ['T03'] }], lint: { ok: false, errors: ['a', 'b'] }, issues: [issue('Settled', 'settled'), issue('Open', 'open')] })
    assert.deepEqual([X.tickets, X.majorCounts], [2, { ticket: 1, deviation: 2 }])
    assert.deepEqual(X.prerequisites, [{ id: 'D5', type: 'decision', text: '', evidence: '', how: [], blocks: ['T04'] }])
    assert.deepEqual([X.lint, X.issues.map(p => p.title)], [{ ok: false, errors: 2 }, ['Open']])
  })

  testCase('/4 issues and pending rulings: the fields read as T13 fixed them; an issue with a ruling recorded leaves Your turn; /3 reads the same file without them', () => {
    const raw = rawFile()
    const opt = (id, o = {}) => ({ id, description: `Option ${id}`, valid: null, invalid_reason: null, effect: '', amends: [], ...o })
    const issue = (id, task, o = {}) => ({ id, run: 1, task, title: `Issue ${id}`, context: '', human: false, role: 'open', status: 'open', chosen_option: null, options: [opt('A'), opt('B', { valid: false, invalid_reason: 'amends a task of another phase', effect: 'adds T09', amends: ['T09'] })], ...o })
    const at = new Date(Date.parse(raw.updated) + 1000).toISOString()
    const four = { ...raw, issues: [issue('T02-1', 'T02'), issue('T03-1', 'T03', { without_actions: true })], pending_rulings: [] }
    const waiting = (doc, id) => M.yourTurnItems(M.normalize(doc), tA).items.filter(it => it.kind === 'issue to settle' && it.task === id).length
    const X = M.normalize(four)
    assert.deepEqual(X.issues.map(p => [p.id, p.withoutActions]), [['T02-1', false], ['T03-1', true]])
    assert.deepEqual(X.issues[0].options[1], { id: 'B', description: 'Option B', recommended: false, valid: false, invalidReason: 'amends a task of another phase', effect: 'adds T09', amends: ['T09'] })
    assert.deepEqual(X.issues[0].options[0].valid, null, 'valid stays null until the dry run')
    assert.deepEqual(X.pendingRulings, [])
    assert.deepEqual([waiting(four, 'T02'), waiting(four, 'T03')], [1, 1])
    // A ruling by option, a ruling by text: the issue no longer waits, the ruling is read, the other issue still waits
    const ruled = { ...four, pending_rulings: [{ issue: 'T02-1', option: 'A', text: null, at }, { issue: 'T03-1', option: null, text: 'Free answer', at }] }
    const Y = M.normalize(ruled)
    assert.deepEqual(Y.issues, [], 'both issues have their ruling')
    assert.deepEqual(Y.pendingRulings.map(r => [r.issue, r.option, r.text, r.at]), [['T02-1', 'A', null, Date.parse(at)], ['T03-1', null, 'Free answer', Date.parse(at)]])
    assert.deepEqual([waiting(ruled, 'T02'), waiting(ruled, 'T03')], [0, 0])
    const half = M.normalize({ ...ruled, pending_rulings: ruled.pending_rulings.slice(0, 1) })
    assert.deepEqual(half.issues.map(p => p.id), ['T03-1'])
    assert.deepEqual(M.normalize({ ...four, pending_rulings: [{ issue: 'T09-1', option: null, text: 'x', at }] }).issues.length, 2, 'a ruling on another issue changes nothing')
    assert.deepEqual(M.normalize({ ...four, pending_rulings: [null, { issue: 42, option: 'A', text: null, at }, ...ruled.pending_rulings.slice(0, 1)] }).pendingRulings.map(r => r.issue), ['T02-1'], 'an entry without an issue id is not a ruling')
    // /3: no id, no pending_rulings, no actions; the same issues wait, read as progress.mjs convertV3 converts /3: ids <task>-<n>
    // in the order of the file (a settled issue counts), withoutActions, options invalid
    const doc3 = { ...raw, format: 'orchestre-progress/3', issues: [{ ...four.issues[0], status: 'settled', chosen_option: 'A' }, ...four.issues].map(({ id, without_actions, ...p }) => ({ ...p, options: [{ id: 'A', description: 'Option A' }] })) }
    const three = M.normalize(doc3)
    assert.deepEqual(three.issues.map(p => [p.id, p.withoutActions]), [['T02-2', true], ['T03-1', true]])
    assert.deepEqual(three.issues.map(p => p.id), convertV3(doc3).issues.filter(p => p.status !== 'settled').map(p => p.id), 'the ids progress.mjs writes')
    assert.deepEqual(three.issues[0].options, [{ id: 'A', description: 'Option A', recommended: false, valid: false, invalidReason: INHERITED, effect: '', amends: [] }])
    assert.deepEqual(three.pendingRulings, [])
  })

  testCase('during a run: banner, suffix of the spinner, tasks in progress and their timeline', () => {
    const b = M.plainText(M.banner(A, tA, 140))
    assert.match(b, /^▶ demo {2}◉○ {2}█+░+ {2}0\/4 {2}◐ T01 work \+1 +⏱ 1 min$/)
    assert.match(M.plainText(M.banner(A, tA, 80)), /◐ T01 work \+1 +⏱ 1 min$/, 'the step fits in 80')
    // Fixed slots: the duration stays in place when the step changes name, "0/10" takes the width of "10/10"
    const merging = { ...A, tasks: A.tasks.map(t => (t.id === 'T01' ? { ...t, step: 'verification' } : t)) }
    assert.equal(M.plainText(M.banner(merging, tA, 140)).indexOf('⏱'), b.indexOf('⏱'), 'the duration does not move')
    const ten = { ...A, tasks: [...A.tasks, ...Array.from({ length: 6 }, (_, i) => ({ ...A.tasks[3], id: `T1${i}` }))] }
    assert.match(M.plainText(M.banner(ten, tA, 140)), / {3}0\/10 /)
    // The mentions come right after the progress, before the tasks in progress: they do not move from one step to the next
    const A2 = { ...A, reviews: [{ task: 'T01', phase: 1, text: '.env.example', at: tA - 1000 }] }
    const A3 = { ...A2, tasks: A2.tasks.map(t => (t.id === 'T01' ? { ...t, step: 'evaluation' } : t)) }
    assert.match(M.plainText(M.banner(A2, tA, 140)), /^▶ demo {2}◉○ {2}█+░+ {2}0\/4 {2}⚑ 1 to review {2}◐ T01 work \+1 +⏱ 1 min$/)
    assert.equal(M.plainText(M.banner(A3, tA, 140)).indexOf('⚑ 1 to review'), M.plainText(M.banner(A2, tA, 140)).indexOf('⚑ 1 to review'), 'same place at the next step')
    assert.match(M.plainText(M.banner(A, tA, 53)), /◐ 2 in progress {2}⏱/, 'without the step')
    assert.match(M.plainText(M.banner(A, tA, 44)), /◐ 2 {2}⏱/, 'short labels')
    assert.equal(M.suffix(A, tA), ' · T01 work · 2 tasks in progress…')
    const t = text(M.taskLines(A, tA, 100))
    assert.match(t, /^◉ Phase 1 {2}0\/2 {2}■■ /m); assert.match(t, /◐ T01 +Task T01 .*work \(worktree\)/); assert.match(t, /◐ T02 .*verification/)
    assert.match(t, /^○ Phase 2 {2}0\/2 {2}■■ /m); assert.doesNotMatch(t, /T03/, 'next phase folded')
    // The timeline: the work of T01 in lavender, the verification of T02 in purple, over the time of the run
    const line = id => M.taskLines(A, tA, 100).find(l => l.some(m => m.t.trim() === id))
    assert.ok(line('T01').some(m => /━/.test(m.t) && m.c === 'suggestion')); assert.ok(line('T02').some(m => /━/.test(m.t) && m.c === 'merged'))
  })

  progress('close', { task: 'T01', status: 'merged', attempts: 2, branch: 'task/T01', rejections: [{ attempt: 1, by: 'evaluation', gaps: ['wrong text'] }], reviews: ['agents/x/.env.example: add MR_MAX'], auto_decisions: [{ title: 'Retry threshold', option: 'A', description: 'cap at 30 s' }] })
  progress('close', { task: 'T02', status: 'needs-human', attempts: 1, branch: 'task/T02', blocker: ['secret missing for the tests'], reviews: ['a.env.example: x', 'b.env.example: y'], issues: [{ title: 'Missing secret', context: '', human: true, options: [] }] })
  const B = readFile()

  testCase('notifications: review, task that needs a human; nothing at the first read', () => {
    assert.deepEqual(M.changes(null, B), [])
    assert.deepEqual(M.changes(A, B), ['⚑ T02 waits for a human', '⚑ T01: to review before the PR', '⚑ T02: 2 reviews before the PR'], 'one notification per task')
    assert.deepEqual(M.changes(B, B), [])
  })

  testCase('"Your turn" card: one line per thing, one action per type; run card, log, state as text and PR draft', () => {
    const yourTurn = M.yourTurnCard(B, tA, 100)
    // D2: during a run, what waits for the session is `at run stop`: nothing is for now, the card stays quiet
    assert.equal(M.plainText(yourTurn.title), '✓ Nothing waits for you now'); assert.equal(counters(yourTurn), '1 to settle · 3 reviews · 1 auto-decision'); assert.deepEqual(yourTurn.meta, []); assert.equal(yourTurn.color, 'subtle')
    assert.equal(yourTurn.urgent, 0)
    const tt = text(yourTurn.lines)
    // 0.16.0: a line only selects; what it does is a button of its detail card
    assert.match(tt, /^⚑ T02 · Missing secret \(human\) +at run stop\n +secret missing for the tests$/m)
    assert.match(tt, /^⚑ T01 · agents\/x\/\.env\.example: add MR_MAX +after phase 1$/m)
    assert.match(tt, /^⇒ T01 · Retry threshold: A \(cap at 30 s\) +before phase 2$/m)
    const actions = yourTurn.lines.flat().filter(m => m.x).map(m => m.x)
    assert.deepEqual(actions.map(x => x.hotkey), ['1', '2', '3', '4', '5'])
    // 0.21.0: an issue is answered from its detail card; the prompt of the item is the one of [ Ask Claude ]
    assert.equal(actions[0].prompt, 'Explain the issue of T02 ("Missing secret") and its options.', 'an issue for a human: Ask Claude')
    assert.equal(actions[1].prompt, 'Review with me, before the PR, then close it with /orchestre:done once I say it is dealt with (review of T01): agents/x/.env.example: add MR_MAX')
    assert.equal(actions[4].prompt, 'Go over the auto-decision for T01 with me, then close it with /orchestre:done once I say it is dealt with: "Retry threshold", option A (cap at 30 s).')
    // Blocked without an issue: ask the pilot; open prerequisite: /orchestre:ready
    const blocked = { ...B, issues: [], tasks: B.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'blocked' } : t)), prerequisites: [{ id: 'D5', type: 'decision', blocks: ['T04'] }] }
    const ab = M.yourTurnCard(blocked, tA, 100).lines.flat().filter(m => m.x).map(m => m.x.prompt)
    assert.equal(ab[0], 'Explain the blocker of T02 (secret missing for the tests) and propose a way forward.'); assert.ok(ab.includes('/orchestre:ready plans/demo'), 'the prerequisite of phase 2 comes after the reviews of phase 1: sorted by rank')
    assert.equal(M.yourTurnCard(A, tA, 100), null, 'nothing to do: no card')
    // plan-lint in error at the last write; tickets of HANDOFF.md, to open after the PR
    const linted = M.yourTurnCard({ ...A, lint: { ok: false, errors: 2 } }, tA, 100)
    assert.match(text(linted.lines), /^✗ plan-lint: 2 errors at the last progress update +at run stop$/m)
    assert.equal(linted.lines.flat().find(m => m.x).x.prompt, 'Show me the plan-lint errors on plans/demo and propose a fix.')
    assert.match(M.prText({ ...B, tickets: 2 }, tA), /\n2 tickets to open after the PR \(HANDOFF\.md, "ticket" entries\)\.\n$/)
    // Beyond 9 lines, pages of 9 (0.16.0): keys 1 to 9 on each, a button for the other page; a page out of range is brought back
    const many = { ...B, reviews: Array.from({ length: 10 }, (_, i) => ({ task: 'T01', phase: 1, text: `f${i}`, at: null })) }
    const keysOf = c => c.lines.flat().filter(m => m.x?.mode === 'select').map(m => m.x.hotkey)
    const first = M.yourTurnCard(many, tA, 100)
    assert.deepEqual(keysOf(first), ['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    assert.match(text(first.lines), /^ {2}page 1\/2 {2}\[ Next 3 › \]$/m)
    assert.deepEqual(first.lines.flat().filter(m => m.x?.op === 'page').map(m => [m.x.page, m.x.hotkey, m.x.bracket]), [[1, null, true]])
    const second = M.yourTurnCard(many, tA, 100, null, { page: 1 })
    assert.deepEqual(keysOf(second), ['1', '2', '3']); assert.match(text(second.lines), /^ {2}page 2\/2 {2}\[ ‹ First 9 \]$/m)
    assert.deepEqual(keysOf(M.yourTurnCard(many, tA, 100, null, { page: 7 })), ['1', '2', '3'], 'page 8 of 2: the last')
    assert.equal(M.pageOf(12, -1), 0); assert.equal(M.pageOf(0, 3), 0)
    const run = text(M.runCard(B, tA, 100, false).lines)
    assert.match(run, /^time {4}\S.* · 2 in parallel · 1 more attempt · 1 auto-decision$/m); assert.match(run, /^tasks .* 1\/4 /m); assert.doesNotMatch(run, /next/, 'run in progress: no next')
    const pr = M.prText(B, tA)
    assert.match(pr, /^- \[ \] T01: agents\/x\/\.env\.example: add MR_MAX$/m); assert.match(pr, /^- \[ \] T01, Retry threshold: option A, cap at 30 s$/m); assert.match(pr, /Not merged yet: T02 \(waits for a human\)/)
    const state = M.stateText(B, tA)
    assert.match(state, /^▶ demo {2}◉○/); assert.match(state, /\n✓ Nothing waits for you now\n {2}1 to settle/); assert.match(state, /\nlog/)
    const j = M.logCard(B, tA, 100, false)
    assert.equal(j.lines.length, M.SHORT_LOG); assert.match(text(j.lines), /⚑ /); assert.equal(M.plainText(j.meta), `l: all (${B.log.length})`)
    assert.equal(M.logCard(B, tA, 100, true).lines.length, B.log.length)
  })

  progress('run-end', { ...EMPTY_SUMMARY, status: 'awaiting-ruling', phase: 1, mode: 'auto', stop_issue: SECRET, waiting: ['T02'] })
  const C = readFile()
  // The file itself, for the cases that answer an issue (0.21.0)
  const rawC = rawFile()

  testCase('end of run: notification, end banner, no more suffix nor task in progress', () => {
    assert.deepEqual(rawFile().issues.map(p => [p.title, p.role]), [['Missing secret', 'stop']], 'the scribe notes the issue at the close, the run end makes it the stop issue')
    assert.deepEqual(M.changes(B, C), ['Run 1 (phase 1): awaiting-ruling', 'Run stopped: T02, Missing secret'], 'issue become the stop issue')
    assert.match(M.plainText(M.banner(C, tA, 140)), /^■ demo {2}◉○ {2}\S+ {2}1\/4 {2}⚑ 3 to review {2}⚠ 1 your turn {2}run 1 awaiting-ruling {2}⏱ /)
    assert.equal(M.suffix(C, tA), null); assert.deepEqual(M.inProgress(C, tA), [])
    assert.match(text(M.yourTurnCard(C, tA, 100).lines), /^⚑ T02 · Missing secret \(human\) +now$/m)
    // Run finished: what comes next, buttons without a key (0.16.0); 0.28.0: the launch card of the phase
    const rc = M.runCard(C, tA, 100, false)
    assert.equal(M.plainText(rc.title), '■ Run 1 · phase 1 · autonomous'); assert.equal(rc.color, 'warning')
    const next = rc.lines.flat().find(m => m.x?.prompt.startsWith('/orchestre:run') && !m.x.op)
    assert.deepEqual([next.t, next.x.hotkey, next.x.prompt, next.x.bracket], ['[ Command in the prompt ]', null, '/orchestre:run plans/demo --resume --mode auto --parallelism 2', true], 'a button without a key (0.16.0)')
    assert.match(text(rc.lines), /^next {4}phase 1 · waits for you: T02$/m)
    assert.deepEqual(M.pane(C, tA, 100).cards.map(c => c.id), ['yourTurn', 'run', 'tasks', 'log'])
    assert.match(M.plainText(M.pane(C, tA, 100).header[0]), /^ORCHESTRE · DEMO · RUN 1 AWAITING-RULING · {2}⚠ 1 YOUR TURN$/)
    assert.deepEqual([M.pane(C, tA, 100).borders, M.pane(C, tA, 50).borders], [true, false], 'no border below 60 columns')
    assert.deepEqual(M.pane(A, tA, 100).cards.map(c => c.id), ['run', 'tasks', 'log'], 'nothing to do: no "Your turn" card')
    assert.equal(M.statusLine(C, tA), 'orchestre ■ 1/4 · ⚑ 3 · ⚠ 1')
  })

  testCase('launch card (V17): no run in progress, the next phase, what holds it, the mode and the parallelism as buttons that cycle, [ ▶ Run phase N ]', () => {
    const buttons = card => card.lines.flat().filter(m => m.x)
    const byOp = (card, op) => buttons(card).find(m => m.x.op === op)
    const launch = (config, choice = null) => ({ config, choice })
    // Nothing waits: run 1 stopped (auto, 2), T02 back to todo, its issue gone. The last run comes before the configuration (V22), so
    // R2 is R with a last run in deviation and 3 in parallel, the values these cases read from their configuration
    const R = { ...C, tasks: C.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'todo', blocker: [] } : t)), issues: [] }
    const R2 = { ...R, run: { ...R.run, mode: 'deviation', parallelism: 3 } }
    const card = M.runCard(R2, tA, 100, false, null, launch({ mode: 'auto', parallelism: 5 }))
    assert.deepEqual(text(card.lines).split('\n').slice(-4), [
      'next    phase 1 is ready · nothing waits for you',
      'mode    stop on deviation ▾   parallel  3 ▾',
      '        [ ▶ Run phase 1 ]  [ Command in the prompt ]',
      '        runs /orchestre:run as if typed, on a click only',
    ])
    // Each value is a button that cycles: the button carries the next value, for the run the card was drawn after
    assert.deepEqual([byOp(card, 'setMode').t, byOp(card, 'setMode').x.launch], ['stop on deviation ▾', { run: 1, mode: 'phase' }])
    assert.deepEqual([byOp(card, 'setParallelism').t, byOp(card, 'setParallelism').x.launch], ['3 ▾', { run: 1, parallelism: 4 }])
    assert.deepEqual(M.LAUNCH_MODES.map(M.nextMode), ['deviation', 'phase', 'auto'])
    assert.deepEqual([1, 7, 8].map(M.nextParallelism), [2, 8, 1], 'from 1 to 8, as the workflow takes it')
    // [ ▶ Run phase 1 ]: in brackets, without a key; it runs /orchestre:run with the arguments; the prompt it falls back to is the same command
    const run = byOp(card, 'launch')
    assert.deepEqual([run.t, run.x.hotkey, run.x.bracket, run.x.launch, run.x.prompt], ['[ ▶ Run phase 1 ]', null, true, { run: 1, args: 'plans/demo --resume --mode deviation --parallelism 3' }, '/orchestre:run plans/demo --resume --mode deviation --parallelism 3'])
    // No Select (R5): only buttons, and no field
    assert.ok(buttons(card).every(m => m.x.mode !== 'select') && !card.lines.flat().some(m => m.in), 'buttons only')
    // Prefilled from the last run (auto, 2) before the configuration (V22, EV3), key by key; then from the configuration, then phase and 4
    const shownOf = (inst, l) => text(M.runCard(inst, tA, 100, false, null, l).lines).match(/^mode {4}(.*)$/m)?.[1]
    const shown = l => shownOf(R, l)
    assert.equal(shown(launch({ mode: 'deviation', parallelism: 3 })), 'autonomous ▾   parallel  2 ▾', 'the last run wins over the configuration')
    assert.equal(shown(null), 'autonomous ▾   parallel  2 ▾')
    const phaseRun = { ...R, run: { ...R.run, mode: 'phase', parallelism: 2 } }
    assert.equal(shownOf(phaseRun, launch({ mode: 'auto', parallelism: 5 })), 'stop at each phase ▾   parallel  2 ▾', 'a last run in phase with a configuration in auto offers phase')
    // A last run whose mode or parallelism is not valid leaves that key to the configuration, then to phase and 4
    const odd = { ...R, run: { ...R.run, mode: 'fast', parallelism: 0 } }
    assert.equal(shownOf(odd, launch({ mode: null, parallelism: 3 })), 'stop at each phase ▾   parallel  3 ▾')
    assert.equal(shownOf(odd, launch({ mode: 'deviation', parallelism: null })), 'stop on deviation ▾   parallel  4 ▾')
    assert.equal(shownOf(odd, launch(null)), 'stop at each phase ▾   parallel  4 ▾')
    const none = { ...R, runs: [], run: null }
    assert.equal(shownOf(none, launch({ mode: 'auto', parallelism: 5 })), 'autonomous ▾   parallel  5 ▾', 'without a run, the configuration gives both')
    assert.equal(shownOf(none, launch({ mode: 'deviation', parallelism: null })), 'stop on deviation ▾   parallel  4 ▾', 'key by key')
    assert.match(text(M.runCard(none, tA, 100, false).lines), /^The first \/orchestre:run plans\/demo will open it\.\nnext {4}phase 1 is ready · nothing waits for you\nmode {4}stop at each phase ▾ {3}parallel {2}4 ▾\n/)
    assert.deepEqual(byOp(M.runCard(none, tA, 100, false), 'launch').x.launch, { run: null, args: 'plans/demo --resume --mode phase --parallelism 4' })
    // The configuration read as /orchestre:run takes it: a value outside the three modes or 1 to 8 is left out
    assert.deepEqual(M.launchConfig({ default_mode: 'auto', max_parallelism: 3, language: 'en' }), { mode: 'auto', parallelism: 3 })
    assert.deepEqual(M.launchConfig({ default_mode: 'fast', max_parallelism: 9 }), { mode: null, parallelism: null })
    assert.deepEqual(M.launchConfig({ max_parallelism: 2.5 }), { mode: null, parallelism: null })
    assert.equal(M.launchConfig([]), null); assert.equal(M.launchConfig(null), null)
    // The choice of the buttons wins over the configuration, for the run it was made after; after another run, it is forgotten
    const chosen = { run: 1, mode: 'auto', parallelism: 5, outcome: null }
    assert.equal(shown(launch({ mode: 'deviation', parallelism: 3 }, chosen)), 'autonomous ▾   parallel  5 ▾')
    assert.equal(shown(launch({ mode: 'deviation', parallelism: 3 }, { ...chosen, run: null })), 'autonomous ▾   parallel  2 ▾', 'forgotten: the last run again')
    // What holds the phase: the items of "Your turn" that are now (T02 waits for a human), in the warning color; the button stays
    const held = M.runCard(C, tA, 100, false)
    const holdLine = held.lines.find(l => /^next/.test(M.plainText(l)))
    assert.deepEqual([M.plainText(holdLine), holdLine[1].c], ['next    phase 1 · waits for you: T02', 'warning'])
    assert.ok(byOp(held, 'launch'), 'held: the button stays, /orchestre:run settles what holds it')
    // After a press: sent, no second button until the next run; failed (refused, or no $.command.run), the button is back
    // and the card says the command is in the prompt
    const after = outcome => M.runCard(R2, tA, 100, false, null, launch(null, { ...chosen, outcome }))
    assert.equal(byOp(after('sent'), 'launch'), undefined)
    assert.match(text(after('sent').lines), /\n {8}\[ Command in the prompt \]\n {8}sent: \/orchestre:run runs, or waits for the current turn to end$/)
    const failed = after('failed'), last = failed.lines.at(-1)
    assert.ok(byOp(failed, 'launch'))
    assert.deepEqual([M.plainText(last).trim(), last[1].c], ['not run from the pane: the command is in the prompt, send it', 'warning'])
    // During a turn of the main conversation (V21F): no [ ▶ Run phase N ], [ Command in the prompt ] stays, and the note says
    // why; a sent run keeps its own note; without the field (no turn events), the card of V17
    const busy = (choice = null) => M.runCard(R2, tA, 100, false, null, { ...launch(null, choice), busy: true })
    assert.equal(byOp(busy(), 'launch'), undefined)
    assert.deepEqual(text(busy().lines).split('\n').slice(-2), ['        [ Command in the prompt ]', '        no Run while Claude is in a turn: the button comes back once the turn ends'])
    assert.equal(busy().lines.at(-1)[1].c, undefined, 'a dim note, not a warning')
    assert.equal(M.plainText(busy({ ...chosen, outcome: 'failed' }).lines.at(-1)).trim(), M.LAUNCH_NOTES.busy, 'busy over failed')
    assert.equal(M.plainText(busy({ ...chosen, outcome: 'sent' }).lines.at(-1)).trim(), M.LAUNCH_NOTES.sent, 'sent over busy')
    assert.equal(M.launchOf(R2, tA, { ...launch(null), busy: true }).busy, true)
    assert.ok(byOp(M.runCard(R, tA, 100, false, null, launch(null)), 'launch'), 'no busy field: the button, as in V17')
    // At 58 columns, every line holds in the card
    for (const o of [null, 'sent', 'failed']) for (const b of [false, true]) { const c = M.runCard(R, tA, 58, false, null, { ...launch(null, { ...chosen, mode: 'deviation', outcome: o }), busy: b }); assert.ok(c.lines.every(l => M.width(l) <= 54), text(c.lines)) }
    // The pane and the text form pass the launch on
    assert.ok(text(M.pane(R2, tA, 100, { launch: launch(null) }).cards.find(c => c.id === 'run').lines).includes('stop on deviation ▾'))
    assert.match(M.stateText(R2, tA, null, null, launch(null)), /\nmode {4}stop on deviation ▾ {3}parallel {2}3 ▾\n {8}\[ ▶ Run phase 1 \]/)
    assert.deepEqual(M.launchOf(R2, tA, launch({ mode: 'auto', parallelism: 5 })), { phase: 1, holds: [], mode: 'deviation', parallelism: 3, run: 1, args: 'plans/demo --resume --mode deviation --parallelism 3', command: '/orchestre:run plans/demo --resume --mode deviation --parallelism 3', outcome: null, busy: false })
  })

  testCase('launch card (V17): during a run, even without news, and once the plan is finished, no launch and no button', () => {
    for (const [name, I, t] of [['run in progress', A, tA], ['run without news', A, tA + M.SILENCE_MS + 60000]]) {
      assert.equal(M.launchOf(I, t, { config: { mode: 'auto', parallelism: 3 }, choice: null }), null, name)
      const c = M.runCard(I, t, 100, false, null, { config: { mode: 'auto', parallelism: 3 }, choice: null })
      assert.ok(!c.lines.flat().some(m => m.x), `${name}: no button`)
      assert.doesNotMatch(text(c.lines), /Run phase|^mode /m, name)
    }
    const done = { ...C, tasks: C.tasks.map(t => ({ ...t, status: 'merged' })), issues: [] }
    assert.equal(M.launchOf(done, tA), null)
    assert.ok(!M.runCard(done, tA, 100, false).lines.flat().some(m => m.x?.op === 'launch'), 'finished: the PR draft, no launch')
  })

  testCase('launch card (V17, D2): the mod runs a command in one place, the button [ ▶ Run phase N ], and nowhere else', () => {
    const REG = readFileSync(resolve('plugins/orchestre/hooks/register.tsx'), 'utf8')
    // One call of $.command.run, in launchRun; launchRun is reached only from press(), on the op of that button
    assert.equal(REG.match(/\$\.command\.run\(/g)?.length, 1, '$.command.run once')
    const fn = REG.slice(REG.indexOf('async function launchRun('), REG.indexOf('\n}\n', REG.indexOf('async function launchRun(')))
    assert.ok(fn.includes("await $.command.run({ command: 'orchestre:run', args: l.args })"), 'the call is in launchRun')
    assert.deepEqual(REG.match(/launchRun\(/g)?.length, 2, 'launchRun: its definition and one call')
    assert.ok(REG.includes("case 'launch': return launchRun($, action)"), 'the call is the press of the launch button')
    // The view model never gives that op to anything but [ ▶ Run phase N ]
    const VM = readFileSync(resolve('plugins/orchestre/hooks/view-model.mjs'), 'utf8')
    assert.equal(VM.match(/op: 'launch'/g)?.length, 1)
    assert.ok(VM.split('\n').find(l => l.includes("op: 'launch'"))?.includes('{ t: bracketed(runLabel(l.phase)), x: {'), 'the op of [ ▶ Run phase N ] only')
    // No Select anywhere in the mod (R5)
    assert.ok(!/\bSelect\b/.test(REG), 'no Select')
    // Nothing submits a prompt either (D2, F3 of V21R): no $.prompt.submit( in any file of the mod
    for (const name of readdirSync(resolve('plugins/orchestre/hooks'))) {
      assert.ok(!readFileSync(resolve('plugins/orchestre/hooks', name), 'utf8').includes('$.prompt.submit('), `no $.prompt.submit( in hooks/${name}`)
    }
    // V21F: during a turn of the main conversation, the click puts the command into the prompt before any $.command.run
    assert.ok(fn.indexOf('if (await pilotBusy($)) return act($, action)') > 0 && fn.indexOf('if (await pilotBusy($)) return act($, action)') < fn.indexOf('$.command.run('), 'busy: the prompt, never the command')
    // The turns are followed only when both events register, each in its own try (DO7)
    for (const ev of ['turn.start', 'turn.complete']) {
      const at = REG.indexOf(`on('${ev}'`), tryAt = REG.lastIndexOf('try {', at), catchAt = REG.indexOf('} catch', at)
      assert.ok(at > 0 && REG.slice(tryAt, at).trim() === 'try {', `${ev}: registered at the head of its own try`)
      assert.ok(REG.slice(at, catchAt).includes(ev === 'turn.start' ? 'turnStarts = true' : 'turnEnds = true'), `${ev}: noted only once registered`)
    }
    assert.ok(REG.includes('const turnsFollowed = () => turnStarts && turnEnds'))
  })

  testCase('big plan: the tasks folded by phase, without activity, and the tasks to do capped', () => {
    const doc = rawFile()
    doc.tasks = Array.from({ length: 130 }, (_, i) => ({ ...doc.tasks[0], id: `T${String(i + 1).padStart(3, '0')}`, phase: Math.floor(i / 13) + 1, status: i < 40 ? 'merged' : 'todo', step: null, start: null, end: null }))
    const G = M.normalize(doc)
    const l = M.taskLines(G, tA, 100)
    assert.equal(l.filter(x => /Phase/.test(M.plainText(x))).length, 10)
    assert.ok(l.length <= 10 + 6 + 1 + 2 + 5, `${l.length} lines`)
    assert.match(text(l), /^ {2}○ +\d+ more to do$/m)
    assert.equal(M.summarize(G, tA).current.number, 4)
  })

  testCase('interrupted run (left "in-progress" without a write for 45 min): no news, no more step nor suffix', () => {
    const later = (A.updated ?? 0) + M.SILENCE_MS + 60000
    assert.ok(M.silent(A, later)); assert.ok(!M.silent(A, tA))
    assert.match(M.plainText(M.banner(A, later, 140)), /^◌ demo {2}◉○ {2}░+ {2}0\/4 {2}no news for 46 min {2}⏱ /)
    assert.doesNotMatch(M.plainText(M.banner(A, later, 140)), /in progress/)
    assert.equal(M.suffix(A, later), null); assert.deepEqual(M.inProgress(A, later), [])
    assert.doesNotMatch(text(M.taskLines(A, later, 100)), /◐ T0/)
  })

  testCase('pane opened by itself (0.13.0): a run in progress started since the session began; not one started before, finished, nor the demo', () => {
    const start = A.run?.start
    assert.ok(start != null && A.run?.status === 'in-progress')
    assert.equal(M.runStartedSince(A, start), true, 'started at the start of the session')
    assert.equal(M.runStartedSince(A, start - 60000), true, 'started during the session')
    assert.equal(M.runStartedSince(A, start + 1), false, 'started before the session')
    assert.equal(M.runStartedSince(C, 0), false, 'run finished')
    assert.equal(M.runStartedSince(null, 0), false)
    assert.equal(M.runStartedSince({ ...A, run: { ...A.run, start: null } }, 0), false, 'run without a start')
    const demo = D.demoSnapshot(3, 1000, D.DEMO_FRAME_MS)
    assert.deepEqual([demo.demo, demo.run?.status], [true, 'in-progress'])
    assert.equal(M.runStartedSince(demo, 0), false, 'the demo')
  })

  testCase('phase whose tasks are all cancelled: no longer counted', () => {
    const doc = rawFile()
    for (const t of doc.tasks) if (t.phase === 2) t.status = 'cancelled'
    const X = M.normalize(doc)
    assert.deepEqual(M.phasesOf(X, tA).map(p => p.number), [1])
    assert.match(M.plainText(M.banner(X, tA, 140)), /^■ demo {2}◉ {2}\S+ {2}1\/2 /)
  })

  // Run 2 in auto mode: the first scribe settles the issue of T02, T02 starts again, then phase 2
  progress('run-start', { phase: 1, mode: 'auto', parallelism: 2, max_fixes: 2, max_auto_decisions: 3 })
  progress('ruling', { task: 'T02', title: 'Missing secret', option: 'A' })
  const E = readFile(), tE = Date.parse(rawFile().updated) + 1000
  progress('step', { task: 'T02', step: 'worker', isolated: true })
  const F = readFile()

  testCase('resume after a ruling: the task no longer waits for anyone, neither once settled nor during its restart', () => {
    assert.equal(M.summarize(C, tA).attention.length, 1, 'before run 2, T02 needs a human')
    assert.deepEqual([C.issues.length, E.issues], [1, []], 'the ruling settles the issue: no longer read')
    assert.deepEqual(M.summarize(E, tE).attention, []); assert.doesNotMatch(M.plainText(M.banner(E, tE, 140)), /your turn/)
    assert.match(text(M.taskLines(E, tE, 100)), /⚑ T02 .*issue settled, restart pending/)
    assert.deepEqual(M.summarize(F, tE).attention, []); assert.match(M.plainText(M.banner(F, tE, 140)), /◐ T02 work/)
    assert.match(text(M.taskLines(F, tE, 100)), /◐ T02 +Task T02 .*work.* \(worktree\)/)
    assert.equal(M.summarize(F, tE).phases[0].attention, 0)
    // Restart without a ruling in this run (blocked task started again, issue settled elsewhere): the step is enough
    const rawF = rawFile()
    rawF.runs.at(-1).rulings_applied = []
    const R = M.normalize(rawF)
    assert.deepEqual(M.summarize(R, tE).attention, []); assert.equal(M.summarize(R, tE).phases[0].attention, 0)
    assert.equal(M.summarize(R, R.updated + M.SILENCE_MS + 1000).attention.length, 1, 'silent run: the task waits again')
  })

  progress('close', { task: 'T02', status: 'merged', attempts: 2, branch: 'task/T02' })
  progress('step', { task: 'T03', step: 'worker', isolated: true })
  const G2 = readFile()
  progress('close', { task: 'T03', status: 'merged', attempts: 1, branch: 'task/T03' })
  progress('close', { task: 'T04', status: 'merged', attempts: 1, branch: 'task/T04' })
  progress('run-end', { ...EMPTY_SUMMARY, status: 'finished', phase: 2, mode: 'auto' })
  const H = readFile()

  testCase('run in auto mode: the banner follows the phase reached, the run end names the phases, each phase has its duration', () => {
    assert.equal(G2.run.phase, 1, 'run.phase stays the start phase')
    assert.match(M.plainText(M.banner(G2, tE, 140)), /^▶ demo {2}●◉ /)
    assert.equal(M.runPhase(E), 1, 'before any step, the start phase')
    assert.match(M.plainText(M.banner(H, tE, 140)), /^✓ demo {2}●● {2}\S+ {2}4\/4 /)
    assert.ok(M.changes(G2, H).includes('Run 2 (phases 1 to 2): finished'), M.changes(G2, H).join(' | '))
    assert.ok(M.changes(B, C).includes('Run 1 (phase 1): awaiting-ruling'), 'a run of one phase keeps "phase 1"')
    // Each phase has its duration, phase 2 too though run.phase is 1. Fixed run and task times: the runs the real progress.mjs
    // writes can last under a second, and progress.json keeps the second, so their measured durations can be 0 (V04)
    const t0 = H.runs[0].start, min = 60000, span = { T01: [1, 5], T02: [21, 25], T03: [22, 30], T04: [31, 38] }
    const runs = [{ ...H.runs[0], start: t0, end: t0 + 10 * min }, { ...H.runs[1], start: t0 + 20 * min, end: t0 + 40 * min }]
    const fixed = { ...H, runs, run: runs[1], tasks: H.tasks.map(t => ({ ...t, start: t0 + span[t.id][0] * min, end: t0 + span[t.id][1] * min })) }
    assert.deepEqual([H.runs.length, H.runs[1].phase], [2, 1], 'run 2 went through phases 1 and 2 from phase 1')
    assert.deepEqual(M.phasesOf(fixed, tE).map(p => p.duration), [8 * min, 16 * min], 'phase 1: 4 min in each run; phase 2: from the start of T03 to the end of T04 in run 2')
    // Plan finished: what comes next is the PR draft; the status line stays as long as there are reviews
    const next = M.runCard(H, tE, 100, false).lines.flat().find(m => m.x)
    assert.deepEqual([next.x.hotkey, next.x.prompt], [null, M.prText(H, tE)])
    assert.match(text(M.runCard(H, tE, 100, false).lines), /^next {5}\[ PR draft in the prompt \] {2}\[ Close the plan \]$/m)
    assert.deepEqual(M.runCard(H, tE, 100, false).lines.flat().filter(m => m.x?.op === 'closePlan').map(m => [m.x.hotkey, m.x.bracket]), [[null, true]], 'the plan finished can be closed (0.16.1)')
    assert.match(text(M.runCard(H, tE, 40, false).lines), /^next {5}\[ PR draft in the prompt \]\n {9}\[ Close the plan \]$/m, 'narrow: over two lines')
    // Phase 2 is the run's: its task to do says what it waits for
    assert.match(text(M.taskLines(G2, tE, 100)), /^ {2}○ T04 .* waits for T03$/m)
    assert.equal(M.statusLine(H, tE), 'orchestre ✓ 4/4 · ⚑ 3'); assert.equal(M.statusLine({ ...H, reviews: [] }, tE), null)
  })

  testCase('banner: fits in the width given, room of the button included, keeping what matters', () => {
    const later = (A.updated ?? 0) + M.SILENCE_MS + 60000
    for (const [X, t, reserve] of [[A, tA, 0], [C, tA, 12], [A, later, 0], [H, tE, 12]]) {
      for (const w of [160, 140, 120, 110, 100, 90, 80, 70, 62, 60, 50, 40, 20]) {
        const l = M.banner(X, t, w, reserve)
        // On this small plan, the shortest shape fits in 44 cells; below, the display cuts the end
        if (w - reserve >= 44) assert.ok(M.width(l) <= w - reserve, `${w} - ${reserve}: ${M.width(l)} "${M.plainText(l)}"`)
        assert.match(M.plainText(l), /^[▶■✓◌] demo {2}[●◉○]+ /, 'name and phases always there')
        assert.match(M.plainText(l), /\d\/\d+/, 'progress always there')
      }
    }
    assert.match(M.plainText(M.banner(C, tA, 160, 24)), /⚠ 1 your turn {2}run 1 awaiting-ruling {2}⏱ \d+ (s|min)$/)
    assert.match(M.plainText(M.banner(C, tA, 62, 12)), /⚠ 1 {2}(run 1 )?awaiting-ruling$/, 'in 50 cells: what waits and the run status, without the duration')
    const tight = M.banner(C, tA, 56, 12)
    assert.ok(M.width(tight) <= 44, M.plainText(tight)); assert.match(M.plainText(tight), /⚠ 1 {2}awaiting-ruling$/, 'in 44: the status without the run number')
  })

  testCase('colors: bar by status, one square per task, phase dots, badges', () => {
    const classes = M.banner(C, tA, 140).filter(m => /^[█░▓]+$/.test(m.t))
    assert.deepEqual(classes.map(m => [m.c, [...m.t].length]), [['success', 3], ['warning', 3], ['subtle', 6]], 'T01 merged, T02 needs a human, T03 and T04 to do')
    // "to review" and "your turn" are buttons to the "Your turn" card; their glyph keeps the color
    const l = M.banner(C, tA, 140)
    assert.deepEqual([l.find(m => /your turn/.test(m.t)), l.find(m => /to review/.test(m.t))].map(m => [m?.a, m?.k]), [['yourTurn', 'your-turn'], ['yourTurn', 'review']], 'both lead to the "Your turn" card')
    assert.deepEqual(l.filter(m => m.t === '⚠ ' || m.t === '⚑ ').map(m => [m.t, m.c, !!m.b]), [['⚑ ', 'warning', false], ['⚠ ', 'warning', true]])
    // Big plan: in proportion, each status present keeps at least one square
    const doc = rawFile()
    doc.tasks = Array.from({ length: 124 }, (_, i) => ({ ...doc.tasks[0], id: `T${i + 1}`, phase: Math.floor(i / 12) + 1, status: i < 60 ? 'merged' : i === 60 ? 'failed' : 'todo', step: null }))
    const G = M.normalize(doc)
    const bar = M.classBar(G.tasks, t => (t.status === 'merged' ? 0 : t.status === 'failed' ? 3 : 4), 14, tA, false)
    assert.equal(M.width(bar), 14); assert.deepEqual(bar.map(m => m.c), ['success', 'error', 'subtle'])
    assert.equal(M.phaseDots(M.phasesOf(G, tA), 1), null, '11 phases: no dots')
    assert.match(M.plainText(M.banner(G, tA, 140)), /^[■✓] demo {2}phase \d+\/11 /)
    const ph = M.taskLines(B, tA, 100).find(l => /Phase 1/.test(M.plainText(l)))
    assert.deepEqual(ph.filter(m => /■/.test(m.t)).map(m => [m.c, m.t]), [['success', '■'], ['warning', '■']])
    assert.ok(M.taskLines(A, tA, 100).flat().some(m => m.t === 'work' && m.c === 'suggestion' && m.b), 'step in its color')
  })

  testCase('news at the end of the banner: the most important of the last write, bright 5 s, dim until 10 s', () => {
    const q = Math.max(...B.log.map(j => j.at))
    const fresh = M.news(B, q + 1000)
    assert.equal(fresh.text, 'T02 waits for a human', 'the status wins over the review and the issue noted at the same time')
    assert.match(M.plainText(M.banner(B, q + 1000, 160)), / {3}⚑ T02 waits for a human$/)
    assert.ok(M.banner(B, q + 1000, 160).some(m => m.t === ' T02 waits for a human' && m.b && m.c === 'warning'))
    assert.ok(M.banner(B, q + 7000, 160).some(m => m.t === ' T02 waits for a human' && m.d), 'dim after 5 s')
    assert.equal(M.news(B, q + 11000), null); assert.doesNotMatch(M.plainText(M.banner(B, q + 11000, 160)), /T02 waits/)
    // Fixed dates: the close of T02 and the run end at the same second, then 3 s apart
    const qC = Math.max(...C.log.map(j => j.at))
    const C1 = { ...C, log: C.log.map(j => ({ ...j, at: qC })) }
    assert.equal(M.news(C1, qC).text, 'T02 waits for a human', 'same second as the close: the status wins')
    const C2 = { ...C, log: C.log.map((j, i) => ({ ...j, at: i === C.log.length - 1 ? qC + 3000 : qC })) }
    assert.deepEqual([M.news(C2, qC + 3000).text, M.news(C2, qC + 3000).mark.t, M.news(C2, qC + 3000).mark.c], ['run 1: awaiting-ruling', '■', 'warning'])
    const qH = Math.max(...H.log.map(j => j.at))
    assert.deepEqual([M.news(H, qH).mark.t, M.news(H, qH).mark.c], ['✓', 'success'], 'run end finished in green')
    const end = text(M.logCard(B, q + 1000, 100, false).lines)
    assert.match(end, /T02: issue "Missing secret"[^\n]*$/, 'the last log entry at the bottom of its card')
  })

  testCase('motion: the head spins, the tasks in progress pulse and spin; nothing moves without animated nor outside a run', () => {
    const head = t => M.banner(A, t, 140, 0, true)[0].t
    assert.notEqual(head(tA), head(tA + 100)); assert.match(head(tA), /^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] $/)
    assert.equal(M.banner(A, tA, 140)[0].t, '▶ ', 'without animated, ▶')
    assert.equal(M.banner(C, tA, 140, 0, true)[0].t, '■ ', 'run finished: no spinner')
    const inProgress = t => M.banner(A, t, 140, 0, true).find(m => m.c === 'suggestion' && /^[█▓]+$/.test(m.t)).t[0]
    assert.deepEqual(new Set([0, 450, 900, 1350].map(k => inProgress(tA + k))), new Set(['█', '▓']), 'the tasks in progress pulse')
    const g = t => M.taskLines(A, t, 100, true).find(l => /T01/.test(M.plainText(l)) && !/Phase/.test(M.plainText(l)))[1].t
    assert.notEqual(g(tA), g(tA + M.IMAGE_MS)); assert.match(g(tA), /^[◐◓◑◒]$/)
    // Task just merged: a few seconds in green, with a badge
    const T01 = B.tasks.find(t => t.id === 'T01')
    const line = M.taskLines(B, T01.end + 1000, 100).find(l => /T01/.test(M.plainText(l)) && /merged/.test(M.plainText(l)))
    assert.ok(line && line.some(m => m.f === 'success'), '"merged" badge')
    assert.ok(!M.taskLines(B, T01.end + 6000, 100).some(l => / merged $/.test(l.at(-1)?.t ?? '')), 'no more after 5 s')
  })

  testCase('notifications that ask for someone: shown longer', () => {
    for (const m of ['⚑ T02 waits for a human', '✗ T03 blocked', '✗ T03 failed', 'Run stopped: T02, Missing secret', 'Run 2 (phase 1): error']) assert.ok(M.isImportant(m), m)
    for (const m of ['⚑ T01: to review before the PR', 'Phase 1 finished', 'Run 1 started: phase 1, mode auto', 'Run 1 (phase 1): awaiting-ruling', 'Run 2 (phases 1 to 2): finished']) assert.ok(!M.isImportant(m), m)
    assert.ok(M.IMPORTANT_TOAST_MS > 4000)
  })

  testCase('timeline of the steps, time per step, what changed while you were away (on the demo)', () => {
    const T = Date.parse('2026-10-09T10:00:00Z'), t = D.frameInstant(11, T) + 500, I = D.demoSnapshot(11, T)
    const steps = id => M.stepsOf(I, I.tasks.find(x => x.id === id), t).map(e => e[2])
    assert.deepEqual([steps('T01'), steps('T02'), steps('T03')], [['worker', 'verification', 'evaluation', 'merge'], ['worker', 'verification', 'fix', 'verification', 'merge'], ['worker', 'verification']])
    assert.deepEqual(M.timePerStep(I, t).map(e => e[0]), ['worker', 'verification', 'evaluation', 'fix', 'merge'])
    const T02 = M.taskLines(I, t, 100).find(l => l.some(m => m.t.trim() === 'T02'))
    assert.deepEqual(T02.filter(m => /━/.test(m.t)).map(m => m.c), ['suggestion', 'merged', 'warning', 'merged', 'success'], 'one color per step, in order')
    const T03 = M.taskLines(I, t, 100).find(l => l.some(m => m.t.trim() === 'T03'))
    assert.match(T03.filter(m => /^[━·]+$/.test(m.t)).at(-1).t, /^·+$/, 'T03 stops at its close, before the end of the run')
    assert.match(text(M.runCard(I, t, 100, false).lines), /^steps {3}work \d+:\d\d · verif \d+:\d\d · eval \d+:\d\d · fix \d+:\d\d · merge \d+:\d\d$/m)
    const I20 = D.demoSnapshot(20, T), end = D.frameInstant(20, T) + 60000
    assert.equal(M.plainText(M.since(I20, D.frameInstant(12, T), end)), '↩ While you were away (1 min): ✓ T03 T05 T04 merged · ⚑ 2 reviews · run 2 finished')
    assert.equal(M.plainText(M.since(I, T - 1, D.frameInstant(11, T) + 60000)), '↩ While you were away (1 min): ✓ T01 T02 merged · ⚠ T03 waits for you · ⚑ 1 review · run 1 awaiting-ruling')
    assert.equal(M.since(I20, D.frameInstant(20, T) - 1000, D.frameInstant(20, T) + 29000), null, 'less than a minute, even with news: nothing')
    assert.equal(M.since(I20, D.frameInstant(20, T), end), null, 'nothing new since the last visit: nothing')
    // The legend of the demo, at the top of the pane
    const legend = M.pane(D.demoSnapshot(10, T), D.frameInstant(10, T), 100).header.map(M.plainText)
    assert.ok(legend.includes('frame 11/21 · T03 waits for a human'), legend.join(' | ')); assert.ok(legend.some(l => /^→ the "Your turn" card comes first/.test(l)))
    assert.equal(M.normalize(D.demoDoc(3, T)).legend, null)
  })

  testCase('model in the task lines (0.11.0): used, "planned → used" when they differ, planned dim before the worker; log', () => {
    const T = Date.parse('2026-10-09T10:00:00Z'), t4 = D.frameInstant(4, T) + 500, I = D.demoSnapshot(4, T)
    // The line of a task ("··◐ T02 …"), not the one of its phase
    const line = (X, id, w = 100, t = t4) => M.taskLines(X, t, w).find(l => M.plainText(l).match(/^ {2}\S (\S+)/)?.[1] === id)
    // T02 fixed on opus, chosen by the replanner; T01 on its model; T03 not started yet
    const l2 = line(I, 'T02')
    assert.deepEqual(l2.filter(m => /sonnet|opus/.test(m.t)).map(m => [m.t, m.c ?? null, !!m.b, !!m.d]), [['sonnet → ', null, false, true], ['opus', 'merged', true, false]])
    assert.deepEqual(line(I, 'T01').filter(m => /sonnet/.test(m.t)).map(m => [m.t, m.c, !!m.d]), [['sonnet', 'subtle', false]])
    const l3 = line(I, 'T03')
    assert.deepEqual(l3.filter(m => /sonnet/.test(m.t)).map(m => [m.t, !!m.d]), [['sonnet', true]], 'planned, dim')
    assert.equal(M.plainText(l3).indexOf('sonnet'), M.plainText(line(I, 'T01')).indexOf('sonnet'), 'same column as a detailed line')
    assert.match(M.plainText(l2), /sonnet → opus {2}fix attempt 2 \(worktree\)$/)
    // Phase 2: the documentation on haiku
    const I16 = D.demoSnapshot(16, T)
    assert.ok(line(I16, 'T05', 100, D.frameInstant(16, T) + 500).some(m => m.t === 'haiku' && m.c === 'subtle'))
    // The plan planned no model: "— → sonnet"
    const unplanned = { ...I, tasks: I.tasks.map(x => (x.id === 'T01' ? { ...x, model: null } : x)) }
    assert.match(M.plainText(line(unplanned, 'T01')), /— → sonnet/)
    // No model known (progress.json rebuilt from a plan without models): no column, the timeline keeps its width
    const noModel = { ...I, tasks: I.tasks.map(x => ({ ...x, model: null, modelUsed: null })) }
    for (const id of ['T01', 'T02', 'T03']) assert.doesNotMatch(M.plainText(line(noModel, id)), /sonnet|opus|→/)
    const timelineOf = l => l.filter(m => /^[━╸·]+$/.test(m.t)).reduce((n, m) => n + [...m.t].length, 0)
    assert.equal(timelineOf(line(noModel, 'T01')), 26); assert.equal(timelineOf(line(I, 'T01')), 21, 'at 100 columns, the model column is taken from the timeline')
    assert.equal(timelineOf(line(I, 'T01', 160)), 26, 'at 160 columns, the timeline keeps its width')
    // The column makes no line longer than the width; below 69 columns (the grid's least room, with this plan's short
    // titles), it goes away
    for (const w of [140, 120, 100, 80, 69, 68, 60, 50]) {
      const withModel = M.taskLines(I, t4, w), withoutModel = M.taskLines(noModel, t4, w)
      withModel.forEach((l, i) => assert.ok(M.width(l) <= Math.max(w, M.width(withoutModel[i])), `${w}: ${M.width(l)} "${M.plainText(l)}"`))
    }
    // 0.19.0: no timeline under 80 columns, so the model column holds on down to 69 columns here (the titles are short: 16
    // cells keep all their text)
    assert.match(M.plainText(line(I, 'T02', 69)), /sonnet → opus/); assert.doesNotMatch(M.plainText(line(I, 'T02', 68)), /sonnet|opus/)
    assert.deepEqual(M.taskLines(I, t4, 60).map(M.plainText), M.taskLines(noModel, t4, 60).map(M.plainText), 'too narrow: as without a model')
    assert.equal(M.plainText(line(I, 'T02')).length - M.plainText(line(I, 'T02')).indexOf('fix attempt'), M.plainText(line(noModel, 'T02')).length - M.plainText(line(noModel, 'T02')).indexOf('fix attempt'))
    // The log: the model change, its glyph; /progress text shows it too
    const j = M.logCard(I, t4, 100, true).lines.find(l => /sonnet → opus/.test(M.plainText(l)))
    assert.ok(j && j.some(m => m.t === '⇄' && m.c === 'merged'), 'glyph of the log')
    assert.match(M.plainText(j), /T02 +⇄ T02: sonnet → opus \(the error touches the form and the API\)$/)
    assert.match(M.stateText(I, t4), /T02 .*sonnet → opus/)
    assert.equal(M.news(I, t4)?.kind, 'rejection', 'the rejection makes the news, not the model change noted at the same second')
  })

  testCase('pane texts: state in the header, legend, counts of the tasks card; empty cards and state as text without a run', () => {
    const header = (X, t) => M.plainText(M.pane(X, t, 100).header[0])
    assert.equal(header(A, tA), 'ORCHESTRE · DEMO · RUN 1 IN PROGRESS · ◐ 2 IN PROGRESS')
    assert.equal(header(H, tE), 'ORCHESTRE · DEMO · PLAN FINISHED · ⚑ 3 TO REVIEW')
    assert.equal(M.plainText(M.pane(A, tA, 100).header[1]), '■ merged  ■ in progress  ■ waits for a human  ■ blocked  ░ to do')
    assert.equal(M.plainText(M.pane(A, tA, 100).cards.find(c => c.id === 'tasks').title), 'tasks · 2 in progress · 4 in total')
    assert.equal(M.plainText(M.logCard(H, tE, 100, true).meta), 'l: less')
    const none = M.normalize({ ...rawFile(), tasks: [], runs: [], log: [], reviews: [], auto_decisions: [], issues: [] })
    assert.equal(header(none, tE), 'ORCHESTRE · DEMO · NO RUN')
    assert.equal(M.banner(none, tE, 100), null)
    assert.equal(text(M.taskLines(none, tE, 100)), 'No task in progress.json.')
    assert.equal(text(M.logCard(none, tE, 100, false).lines), 'Empty log.')
    assert.deepEqual([M.plainText(M.runCard(none, tE, 100, false).title), text(M.runCard(none, tE, 100, false).lines)], ['No run yet', 'The first /orchestre:run plans/demo will open it.'])
    assert.match(M.stateText(none, tE), /^demo: no run noted in progress\.json\n\nNo run yet\n/)
  })

  testCase('log glyphs and news: read from the start of what progress.mjs writes, whatever the blocker or the detail says', () => {
    const entry = (kind, text, task = null) => ({ at: tA - 1000, kind, task, text })
    const log = [
      entry('status', 'T01: blocked (1 attempt) — depends on T02, not merged yet', 'T01'),
      entry('status', 'T02: failed, closed at the run end without a scribe — crash', 'T02'),
      entry('status', 'T03: todo → merged (PROGRESS.md and git)', 'T03'),
      entry('status', 'T04: needs-human (2 attempts) — merged config missing', 'T04'),
      entry('run', 'run 1: partial — T05: finished early'),
      entry('run', 'run 2: finished'),
      entry('run', 'run 3 interrupted: left in progress, without a run end'),
      entry('run', 'run 4: phase 2, mode auto, 2 in parallel'),
    ]
    const X = { ...C, log }
    assert.deepEqual(M.logCard(X, tA, 100, true).lines.map(l => `${l[3].t} ${l[3].c}`), ['✗ error', '✗ error', '✓ success', '⚑ warning', '■ warning', '✓ success', '■ warning', '▶ claude'])
    const newsOf = j => M.news({ ...C, log: [j] }, tA)
    assert.deepEqual([newsOf(log[0]).mark.t, newsOf(log[0]).text], ['✗', 'T01 blocked'])
    assert.equal(newsOf(log[1]).text, 'T02 failed', 'a close at the run end, without a scribe')
    assert.deepEqual([newsOf(log[5]).mark.t, newsOf(log[5]).mark.c], ['✓', 'success'])
    assert.equal(newsOf(log[7]).text, 'run 4 started (phase 2, mode auto)')
  })

  testCase('task lines: within the width, the place then the attempt go before the step is cut', () => {
    const T = Date.parse('2026-10-09T10:00:00Z')
    for (let k = 0; k < D.FRAME_COUNT; k++) {
      const I = D.demoSnapshot(k, T), t = D.frameInstant(k, T) + 500
      for (const w of [160, 120, 100, 80, 70, 60]) for (const l of M.taskLines(I, t, w)) assert.ok(M.width(l) <= w, `frame ${k}, ${w}: ${M.width(l)} "${M.plainText(l)}"`)
    }
    const t7 = D.frameInstant(7, T) + 500, I7 = D.demoSnapshot(7, T)
    const T02 = w => M.plainText(M.taskLines(I7, t7, w).find(l => M.plainText(l).match(/^ {2}\S (\S+)/)?.[1] === 'T02'))
    assert.match(T02(160), /verification attempt 2 \(worktree\)$/)
    assert.match(T02(100), /verification attempt 2$/)
    // 0.19.0: the title goes first, so at 80 columns (with the timeline) the step is cut before the attempt shows; at 76,
    // without a timeline, the attempt shows again
    assert.match(T02(80), / verification$/); assert.match(T02(76), /verification attempt 2$/); assert.match(T02(58), / verification$/)
  })

  testCase('task lines on one grid (0.13.1): each column at the same place on every line, the phases aligned among themselves', () => {
    const T = Date.parse('2026-10-09T10:00:00Z')
    const cells = l => [...l.map(m => m.t).join('')]
    const isTask = l => /^ {2}\S \S/.test(M.plainText(l)), isPhase = l => /^\S Phase /.test(M.plainText(l))
    for (const k of [4, 7, 9, 16]) {
      const I = D.demoSnapshot(k, T), t = D.frameInstant(k, T) + 500
      // T03 waits for T02 (a task to do with something to say); the same plan without any model; then with 9 more tasks
      // in phase 2, whose count takes more room ("0/11")
      const W = { ...I, tasks: I.tasks.map(x => (x.id === 'T03' && x.status === 'todo' && !x.step ? { ...x, waiting: ['T02'] } : x)) }
      const T05 = /** @type {any} */ (I.tasks.find(x => x.id === 'T05'))
      const more = { ...W, tasks: [...W.tasks, ...Array.from({ length: 9 }, (_, i) => ({ ...T05, id: `T1${i}`, title: `Extra task ${i}` }))] }
      for (const X of [W, { ...W, tasks: W.tasks.map(x => ({ ...x, model: null, modelUsed: null })) }, more]) for (const w of [160, 118, 100, 80, 60]) {
        const G = M.taskGrid(X, t, w), ls = M.taskLines(X, t, w), at = `frame ${k}, ${w} columns`
        const tasks = ls.filter(isTask)
        assert.ok(tasks.length, at)
        for (const l of tasks) {
          const c = cells(l), id = c.slice(4).join('').split(' ')[0], task = X.tasks.find(x => x.id === id), s = c.join('')
          assert.equal(c.slice(G.at.title - 2, G.at.title + 1).join('').slice(0, 2), '  ', `${at}: title of ${id}, "${s}"`)
          assert.notEqual(c[G.at.title], ' ', `${at}: title of ${id}, "${s}"`)
          // 0.19.0: a task with no segment and no duration (to do, or waiting) draws no dots, its title takes their room; under 80 columns, no task has a timeline
          const bare = !M.stepsOf(X, task, t).length && (task.start == null || task.end == null)
          assert.equal(G.timeline > 0, w >= 80, `${at}: timeline column`)
          if (bare) {
            assert.doesNotMatch(c.slice(G.at.title, G.at.model).join(''), /[━╸·─]/, `${at}: no dot on ${id}, "${s}"`)
            assert.equal([...M.titleCell(task.title, G.bare)].length, G.bare, `${at}: bare title of ${id}`)
          } else {
            if (G.timeline) assert.match(c.slice(G.at.timeline - 2, G.at.timeline + 1).join(''), /^ {2}[━╸·─]$/, `${at}: timeline of ${id}, "${s}"`)
            else assert.doesNotMatch(c.slice(G.at.title, G.at.model).join(''), /[━╸─]/, `${at}: no timeline on ${id}, "${s}"`)
            assert.match(c.slice(G.at.time - 2, G.at.time + 9).join(''), /^ {2} *(\d+:\d{2}(:\d{2})?|—)? {2}$/, `${at}: duration of ${id}, "${s}"`)
          }
          const model = M.plainText(M.modelOf(task))
          if (G.model && model) assert.equal(c.slice(G.at.model, G.at.model + [...model].length).join(''), model, `${at}: model of ${id}, "${s}"`)
          if (c.length > G.at.what) assert.match(c.slice(G.at.what - 2).join(''), /^ {2}( merged |\S)/, `${at}: what ${id} does, "${s}"`)
        }
        // The phases: count, squares and duration in the same columns; the retries after them
        const phases = ls.filter(isPhase).map(l => cells(l.at(-1)?.c === 'merged' ? l.slice(0, -2) : l).join(''))
        assert.equal(new Set(phases.map(x => x.length)).size, 1, `${at}: ${JSON.stringify(phases)}`)
        assert.equal(new Set(phases.map(x => x.search(/\d+\/\d+ {2}/) + (x.match(/\d+\/\d+/)?.[0].length ?? 0))).size, 1, `${at}: counts ${JSON.stringify(phases)}`)
        // The legend of the steps: under the timeline when it has room, never wider than the width
        const legend = ls.find(l => /━ work/.test(M.plainText(l)))
        if (legend) {
          assert.ok(M.width(legend) <= w, `${at}: legend ${M.width(legend)}`)
          if (w >= 100) assert.equal(cells(legend).indexOf('━'), G.at.timeline, `${at}: legend`)
        }
      }
    }
    // A title: without the code marks of markdown, cut with "…" right after the last word kept
    assert.equal(M.titleCell('`Clarification` contract and schema', 22), 'Clarification contrac…')
    assert.equal(M.titleCell('Routing: the answer to a vague request', 24), 'Routing: the answer to… ')
    assert.equal(M.titleCell('Docs', 6), 'Docs  ')
  })

  testCase('tasks card, readable titles (0.19.0): titles first, no timeline under 80 columns, a task to do draws no dots, "waits for" and the retries within the room', () => {
    const T = Date.parse('2026-10-09T10:00:00Z'), t = D.frameInstant(4, T) + 500, base = D.demoSnapshot(4, T)
    // Frame 4: T01 merged, T02 in its fix (attempt 2, worktree, sonnet → opus), T03 to do. Long titles, tasks to do that
    // wait for ids of another plan, retries on four tasks of the phase
    const T03 = base.tasks.find(x => x.id === 'T03')
    const titles = { T01: 'Fixes after the evaluation of the first batch', T02: 'Server: portfolio loading and its cache', T03: 'Server: contracts of an account and its hotels' }
    const waiting = { T03: ['AH06'], T06: ['AH06'], T07: ['AH06', 'AH07', 'AH08', 'AH09'] }
    const longTitle = 'Routing: the answer to a vague request, with the long title of a real plan'
    const plan = tasks => ({ ...base, tasks })
    const X = plan([
      ...base.tasks.map(x => ({ ...x, title: titles[x.id] ?? x.title, attempts: x.id === 'T01' ? 3 : x.attempts, waiting: waiting[x.id] ?? x.waiting })),
      { ...T03, id: 'T06', title: 'The hub, three readings', waiting: waiting.T06, attempts: 3 },
      { ...T03, id: 'T07', title: longTitle, waiting: waiting.T07, attempts: 2 },
    ])
    const noModel = plan(X.tasks.map(x => ({ ...x, model: null, modelUsed: null })))
    const row = (Y, w, id) => M.taskLines(Y, t, w).find(l => M.plainText(l).match(/^ {2}\S (\S+)/)?.[1] === id)
    const dots = l => /[━╸·─]/.test(M.plainText(l))

    // 58 columns: the title of a started task goes from 10 to 20 cells, that of a task to do to 29; one line per task
    assert.deepEqual(['title', 'bare', 'timeline', 'model'].map(k => M.taskGrid(X, t, 58)[k]), [20, 29, 0, 0])
    assert.match(M.plainText(row(X, 58, 'T03')), /^ {2}○ T03 {4}Server: contracts of an acco… {2}waits for AH06$/)
    assert.match(M.plainText(row(X, 58, 'T02')), /^ {2}◐ T02 {4}Server: portfolio l… {2} *\d+:\d{2} {2}fix attempt 2$/)
    assert.ok(!dots(row(X, 58, 'T03')) && !dots(row(X, 58, 'T02')), 'no dot on a task to do, no timeline on a started task')
    assert.ok(!M.taskLines(X, t, 58).some(l => /━ work/.test(M.plainText(l))), 'no legend of the steps without a timeline')
    // waits for ...: whole ids, the others counted, never an id cut
    assert.match(M.plainText(row(X, 58, 'T07')), / {2}waits for AH06…$/, 'room for the first id and not for its count')
    assert.match(M.plainText(row(X, 70, 'T07')), / {2}waits for AH06 \+3$/)
    assert.equal(M.waitsFor(['AH06', 'AH07', 'AH08', 'AH09'], 23), 'waits for AH06, AH07 +2')
    assert.equal(M.waitsFor(['AH06', 'AH07'], 32), 'waits for AH06, AH07')
    assert.equal(M.waitsFor(['AH06', 'AH07', 'AH08', 'AH09', 'AH10'], 99), 'waits for AH06, AH07, AH08, AH09 +1')
    for (let n = 15; n < 40; n++) assert.ok(M.waitsFor(['AH06', 'AH07', 'AH08', 'AH09', 'AH10'], n).split(/[ ,]+/).every(w => /^(waits|for|AH\d\d…?|\+\d)$/.test(w)), `${n}: ${M.waitsFor(['AH06', 'AH07', 'AH08', 'AH09', 'AH10'], n)}`)
    // The line of a phase fits, whatever the width; its name and its counter stay whole, the retries are cut to the room left
    for (const w of [120, 80, 58, 50]) {
      const ph = M.taskLines(X, t, w).find(l => /Phase 1/.test(M.plainText(l)))
      assert.ok(M.width(ph) <= w, `${w}: ${M.width(ph)} "${M.plainText(ph)}"`)
      assert.match(M.plainText(ph), /^◉ Phase 1 +0\/5 /, `${w}: name and counter whole`)
    }
    assert.match(M.plainText(M.taskLines(X, t, 120).find(l => /Phase 1/.test(M.plainText(l)))), / T01 ×3, T02 ×2, T06 ×3…$/)
    // 28 tasks in the phase: the squares give way to a bar when they would push the line past the width
    const many = plan([...X.tasks, ...Array.from({ length: 23 }, (_, i) => ({ ...T03, id: `T1${i}`, title: `Extra task ${i}` }))])
    for (const w of [58, 50, 44]) for (const l of M.taskLines(many, t, w).filter(x => /^[◉●○◐⚠] Phase/.test(M.plainText(x)))) assert.ok(M.width(l) <= w, `${w}: ${M.width(l)} "${M.plainText(l)}"`)
    const phase1 = w => M.plainText(M.taskLines(X, t, w).find(l => /Phase 1/.test(M.plainText(l))))
    assert.match(phase1(50), / T01 ×3, T02 ×2…$/); assert.match(phase1(40), / T01 ×3…$/, phase1(40)); assert.doesNotMatch(phase1(33), /×|…/, 'no room: no retries')

    // The columns grow title first (28), then what the task does (24), then the timeline (26), then the title (48)
    assert.deepEqual(['title', 'what', 'timeline', 'model'].map(k => M.taskGrid(noModel, t, 100)[k]), [28, 24, 24, 0])
    assert.deepEqual(['title', 'what', 'timeline'].map(k => M.taskGrid(noModel, t, 140)[k]), [48, 42, 26])
    // The timeline goes under 80 columns
    assert.deepEqual([79, 80].map(w => M.taskGrid(noModel, t, w).timeline > 0), [false, true])
    // The model column stays while the title keeps 24 cells with it (87 columns here), and with its own text if shorter
    assert.deepEqual([80, 86, 87, 100, 120].map(w => M.taskGrid(X, t, w).model), [0, 0, 13, 13, 13])
    assert.ok(M.taskGrid(X, t, 87).title >= 24)
    assert.equal(M.taskGrid(plan(X.tasks.map(x => ({ ...x, title: x.title.slice(0, 12) }))), t, 80).model, 13, 'short titles: they keep all their text')
    // 120 columns: a started task keeps its timeline, its duration, its model and its step
    assert.match(M.plainText(row(X, 120, 'T02')), /[━╸]+ +\d+:\d{2} {2}sonnet → opus {2}fix attempt 2 \(worktree\)$/)
    // One line per task: the card does not move when a task starts
    const started = plan(X.tasks.map(x => (x.id === 'T03' ? { ...x, step: 'worker', start: t - 5000, attempts: 1, waiting: [] } : x)))
    for (const w of [58, 80, 120]) assert.equal(M.taskLines(started, t, w).length, M.taskLines(X, t, w).length, `${w}`)
  })

  testCase('pane within its width (0.13.1): no line wider than its card, the steps closer then over two lines, the step column at its content', () => {
    const T = Date.parse('2026-10-09T10:00:00Z')
    // A line wider than its card makes the terminal shorten each of its pieces ("…verif", "merge 2:…")
    for (let k = 0; k < D.FRAME_COUNT; k++) {
      const I = D.demoSnapshot(k, T), t = D.frameInstant(k, T) + 500
      for (const w of [160, 120, 100, 80, 70, 60]) {
        const p = M.pane(I, t, w)
        for (const c of p.cards) for (const l of c.lines) assert.ok(M.width(l) <= (p.borders && c.color ? w - 4 : w), `frame ${k}, ${w}, ${c.id}: ${M.width(l)} "${M.plainText(l)}"`)
      }
    }
    // The steps of a run of 18 min seen at 80 columns (68 cells after "steps   "): two spaces instead of " · "; narrower, two lines
    const items = [['work', '14:36'], ['verif', '3:00'], ['eval', '3:06'], ['fix', '1:12'], ['merge', '1:12'], ['prog', '0:24']].map(([e, d]) => [{ t: `${e} ${d}`, c: 'subtle' }])
    assert.deepEqual(M.stepLines(items, 80).map(M.plainText), ['work 14:36 · verif 3:00 · eval 3:06 · fix 1:12 · merge 1:12 · prog 0:24'])
    assert.deepEqual(M.stepLines(items, 68).map(M.plainText), ['work 14:36  verif 3:00  eval 3:06  fix 1:12  merge 1:12  prog 0:24'])
    const two = M.stepLines(items, 50)
    assert.deepEqual(two.map(M.plainText), ['work 14:36 · verif 3:00 · eval 3:06 · fix 1:12', 'merge 1:12 · prog 0:24'])
    assert.ok(two.every(l => M.width(l) <= 50))
    // What the task does takes the width of its longest text: "work (worktree)" leaves the room to the timeline, "fix attempt 2
    // (worktree)" takes it back
    const I1 = D.demoSnapshot(1, T), t1 = D.frameInstant(1, T) + 500, I4 = D.demoSnapshot(4, T), t4 = D.frameInstant(4, T) + 500
    assert.equal(M.taskGrid(I1, t1, 88).what, 16)
    assert.equal(M.taskGrid(I4, t4, 88).what, 24)
    assert.ok(M.taskGrid(I1, t1, 88).timeline > M.taskGrid(I4, t4, 88).timeline)
    const waits = { ...I1, tasks: I1.tasks.map(x => (x.id === 'T03' ? { ...x, waiting: ['T01', 'T02'] } : x)) }
    assert.equal(M.taskGrid(waits, t1, 88).what, [...'waits for T01, T02'].length, 'a task to do counts too')
    // The launch of a long plan at 60 columns (0.28.0): every line holds in the card, the command is not shown, the prompt keeps
    // it whole
    const I11 = D.demoSnapshot(11, T), t11 = D.frameInstant(11, T) + 500, dir = 'plans/checkout-flow-with-saved-cards-and-wallets'
    const lines = M.runCard({ ...I11, dir }, t11, 60, false).lines
    assert.ok(lines.every(l => M.width(l) <= 56), text(lines))
    assert.ok(!text(lines).includes(dir))
    assert.equal(lines.flat().find(m => m.t === '[ Command in the prompt ]')?.x?.prompt, `/orchestre:run ${dir} --resume --mode phase --parallelism 2`)
  })

  testCase('detail card (0.14.0): the whole text of the selected item, within its width, above "Your turn"; gone with the item', () => {
    const long = 'The report of re-scored hotels_within_km (geo-poi, geo-class, qa14707, both builds) shows the score drop on geo-class only; confirm it is the expected effect of the rule change and not a regression of the fixtures'
    const L = { ...B, reviews: [...B.reviews, { task: 'T03', phase: 2, text: long, at: null }] }
    const items = M.yourTurnItems(L, tA).items
    assert.equal(new Set(items.map(it => it.key)).size, items.length, 'one key per item')
    assert.deepEqual(M.yourTurnItems(L, tA).items.map(it => it.key), items.map(it => it.key), 'the same keys from one drawing to the next')
    const k = items.find(it => it.text.includes('re-scored')).key, rank = items.findIndex(it => it.key === k) + 1
    // Nothing selected: no detail card, the lines as before, each with a select action
    assert.equal(M.detailCard(L, tA, 100, null), null)
    assert.deepEqual(M.pane(L, tA, 100).cards.map(c => c.id), ['yourTurn', 'run', 'tasks', 'log'])
    assert.ok(M.yourTurnCard(L, tA, 100).lines.flat().filter(m => m.x).every(m => m.x.mode === 'select' && m.x.key))
    for (const columns of [80, 120]) {
      const p = M.pane(L, tA, columns, { selected: k, expanded: true })
      assert.deepEqual(p.cards.map(c => c.id), ['detail', 'yourTurn', 'run', 'tasks', 'log'], 'the detail card right above "Your turn"')
      assert.equal(p.selection, k)
      const d = p.cards[0]
      assert.equal(d.color, 'claude')
      assert.equal(M.plainText(d.title), `▸ Detail · ${rank} · T03 · review`)
      assert.equal(M.plainText(d.meta), M.CLOSE_LABEL)
      assert.ok(M.width(d.title) + M.width(d.meta) + 1 <= columns - 4, 'title and Close on one line')
      for (const l of d.lines) assert.ok(M.width(l) <= columns - 4, `${columns} columns: ${M.plainText(l)}`)
      // The whole text, word for word, over several lines, under the rule (0.17.0); then the buttons, without a key (0.16.0)
      const rule = d.lines.findIndex(l => /^─+$/.test(M.plainText(l)))
      const body = d.lines.slice(rule + 1, d.lines.findIndex((l, i) => i > rule && !l.length)).map(M.plainText).join(' ')
      assert.equal(body, long)
      const whatLines = d.lines.slice(rule + 1, d.lines.findIndex((l, i) => i > rule && !l.length))
      assert.equal(whatLines.every(l => l.every(m => m.b)), whatLines.length <= 2, `${columns} columns: in bold on two lines at most, ${whatLines.length} here`)
      assert.ok(!d.lines.some(l => /^ {2}› /.test(M.plainText(l))), 'no prompt line: it would repeat the text (0.17.0)')
      assert.ok(d.lines.length > 3)
      // [ less ] when the compact card would cut its when and where line (0.26.0): at 80 columns, not at 120
      const act = d.lines.flat().filter(m => m.x && m.x.op !== 'less')
      assert.equal(d.lines.flat().some(m => m.x?.op === 'less'), columns === 80)
      assert.deepEqual(act.map(m => [m.t, m.x.hotkey, m.x.op ?? null, m.x.bracket, m.x.key]), [
        ['[ Review with Claude ]', null, null, true, k], ['[ ✓ Done ]', null, 'done', true, k], ['[ → Ticket ]', null, 'ticket', true, k], ['[ ✎ Edit text ]', null, 'edit', true, k],
      ])
      assert.equal(act[0].x.prompt, `Review with me, before the PR, then close it with /orchestre:done once I say it is dealt with (review of T03): ${long}`)
      assert.equal(act[1].x.prompt, `/orchestre:done plans/demo review T03 ${long}`, 'what goes into the prompt without node')
      assert.equal(act[2].x.prompt, `/orchestre:done plans/demo ticket review T03 ${long}`)
      assert.deepEqual(act[1].x.ref, { kind: 'review', task: 'T03', text: long, shown: long, original: long, edited: false })
      // The selected line: ▸ and bold, still cut
      const line = p.cards[1].lines.find(l => l.some(m => m.x?.key === k))
      assert.deepEqual([line[0].t, line[0].c, line[2].b], ['▸', 'claude', true])
      assert.match(line[2].t, /…$/)
    }
    // A blocker: under the text, dim (0.17.0)
    const blocked = M.detailCard(B, tA, 60, M.yourTurnItems(B, tA).items[0].key, { expanded: true })
    assert.match(M.plainText(blocked.lines.find(l => /^ {2}blocker/.test(M.plainText(l)))), /^ {2}blocker: secret missing for the tests$/)
    assert.match(M.plainText(blocked.title), /^▸ Detail · 1 · T02 · waits for you$/)
    // The item is gone (review settled): no more detail card, no more selection
    const gone = M.pane(B, tA, 100, { selected: k })
    assert.deepEqual([gone.cards[0].id, gone.selection], ['yourTurn', null])
    // Beyond 9: its rank on its own page only (0.16.0)
    const many = { ...B, reviews: Array.from({ length: 10 }, (_, i) => ({ task: 'T01', phase: 1, text: `f${i}`, at: null })) }
    const tenth = M.yourTurnItems(many, tA).items[10]
    assert.equal(M.plainText(M.detailCard(many, tA, 100, tenth.key).title), '▸ Detail · T01 · review')
    assert.equal(M.plainText(M.detailCard(many, tA, 100, tenth.key, { page: 1 }).title), '▸ Detail · 2 · T01 · review')
    // The first button after [ more ], which the compact card gives when its when and where line is cut (0.26.0)
    assert.equal(M.detailCard(many, tA, 100, tenth.key).lines.flat().find(m => m.x && m.x.op !== 'more').t, '[ Review with Claude ]')
    // The same review twice: two keys
    const twice = { ...B, reviews: [B.reviews[0], B.reviews[0]] }
    assert.deepEqual(M.yourTurnItems(twice, tA).items.filter(it => it.group === 'review').map(it => it.key.replace(/^review\|.*?(#\d)?$/, '$1')), ['', '#2'])
  })

  testCase('detail card (0.17.0): when and where on top, aired; what it is; steps, check and command of a prerequisite; one-line note', () => {
    // During run 1 (phase 1, in progress): H1 holds back T04 (phase 2), E1 holds back T02 (phase 1)
    const H1 = { id: 'H1', type: 'manual', text: 'API token in `.env.local`', evidence: '`grep -c TOKEN .env.local`', how: ['Ask the contracts team for a staging token.', 'Add it to `.env.local` as `TOKEN`, never in the repository, and keep a copy in the team vault.'], blocks: ['T04'] }
    const H = { ...B, prerequisites: [H1, { id: 'E1', type: 'environment', text: '', evidence: '—', how: [], blocks: ['T02'] }, { id: 'D5', type: 'decision', blocks: ['T04'] }] }
    const items = M.yourTurnItems(H, tA).items, item = id => items.find(x => x.task === id)
    const MANUAL = 'Outside Claude (a secret stays out of the chat), then this session to mark it done'
    assert.deepEqual([item('H1').kind, item('H1').what, item('H1').when, item('H1').where, item('H1').check], ['manual action', H1.text, 'Before phase 2', MANUAL, H1.evidence])
    assert.deepEqual([item('E1').kind, item('E1').what, item('E1').when, item('E1').where, item('E1').check], ['environment to set up', 'E1 (environment) open', 'Now', 'Your terminal, then this session: /orchestre:ready checks it', undefined], 'T02 is in the phase of the run: now; no text, its id; "—" is no evidence')
    assert.deepEqual([item('D5').kind, item('D5').where, item('D5').how], ['decision to take', 'This session, between two runs: /orchestre:ready asks the question', []])
    assert.deepEqual(items.filter(x => x.group !== 'settle' || x.task === 'T02').map(x => [x.task, x.kind, x.when, x.where]), [
      ['T02', 'waits for you', 'At run stop', 'This session, once the run stops'],
      ['T01', 'review', 'After phase 1', 'This session once no run is going (the agents work in the main checkout), or the PR on GitHub'],
      ['T02', 'review', 'After phase 1', 'This session once no run is going (the agents work in the main checkout), or the PR on GitHub'],
      ['T02', 'review', 'After phase 1', 'This session once no run is going (the agents work in the main checkout), or the PR on GitHub'],
      ['T01', 'auto-decision', 'Before phase 2', 'This session, between two runs (reversing it amends the plan)'],
    ])
    // The card: when, a blank line, where, a blank line, a rule; then what it is, in bold, and under it, dim and indented
    for (const columns of [80, 44]) {
      const inner = columns - 4, d = M.detailCard(H, tA, columns, item('H1').key, { expanded: true }), L = d.lines.map(M.plainText)
      assert.equal(M.plainText(d.title), `▸ Detail · ${items.indexOf(item('H1')) + 1} · H1 · manual action`)
      for (const l of d.lines) assert.ok(M.width(l) <= inner, `${columns} columns: ${M.plainText(l)}`)
      const where = M.wrap(MANUAL, inner - 9)
      assert.deepEqual(L.slice(0, 5 + where.length), ['when     Before phase 2', '', ...where.map((t, j) => `${j ? '         ' : 'where    '}${t}`), '', '─'.repeat(inner), M.wrap(H1.text, inner)[0]])
      assert.deepEqual([d.lines[0][0].c, d.lines[0][0].b, d.lines[0][1].c], ['suggestion', true, 'suggestion'], 'when and where in the color of what waits for you')
      assert.ok(d.lines[4 + where.length].every(m => m.b), 'what it is: in bold')
      const at = re => L.findIndex(l => re.test(l))
      const order = [/^ {2}blocks T04$/, /^ {2}1\. Ask the contracts team/, /^ {2}2\. Add it to/, /^ {2}check {2}`grep -c TOKEN \.env\.local`$/, /^ {2}› \/orchestre:ready plans\/demo$/, /^\[ Settle the prerequisites \]/, /^First button: fills the prompt, sends/]
      const places = order.map(at)
      assert.ok(places.every((x, i) => x > 0 && (i === 0 || x > places[i - 1])), `${columns} columns, in this order: ${JSON.stringify(places)}\n${L.join('\n')}`)
      // A long step: its words wrapped under its first word
      const step2 = at(/^ {2}2\. /)
      assert.match(L[step2 + 1], /^ {5}\S/)
      assert.equal(L[places[5] - 1], '', 'a blank line before the buttons')
    }
    // A review: no prompt line (it repeats its text), the note of the buttons that apply at once
    const r = M.detailCard(H, tA, 80, items.find(x => x.group === 'review').key, { expanded: true }).lines.map(M.plainText)
    assert.ok(!r.some(l => /^ {2}› /.test(l)), r.join('\n'))
    assert.equal(r.at(-1), 'First button: fills the prompt, sends nothing. Others: apply at once.')
    // 0.21.0: T02 carries an issue, answered from its card: no command line, the answer buttons
    const t02 = M.detailCard(H, tA, 80, item('T02').key, { expanded: true }).lines.map(M.plainText)
    assert.ok(!t02.some(l => /^ {2}› /.test(l)) && t02.includes('[ Other… ]  [ Ask Claude ]'), t02.join('\n'))
    // The run stopped: where and when change; no run yet; all merged; a review of the source plan; a decision of the last phase
    const stopped = { ...H, run: { ...H.run, status: 'awaiting-ruling' } }
    const sItems = M.yourTurnItems(stopped, tA).items, sItem = id => sItems.find(x => x.task === id)
    assert.deepEqual([sItem('T02').where, sItem('E1').when, sItem('H1').when], ['Here: applied when the next run starts', 'Now', 'Before phase 2'])
    const blocked = { ...stopped, issues: [], tasks: stopped.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'blocked' } : t)) }
    assert.deepEqual(['kind', 'when', 'where'].map(k => M.yourTurnItems(blocked, tA).items[0][k]), ['blocked task', 'Now', 'This session: the run is stopped, ask the pilot'])
    assert.equal(M.yourTurnItems({ ...H, runs: [], run: null }, tA).items.find(x => x.task === 'H1').when, 'Before phase 2', 'the label says before phase 2: so does the card')
    assert.equal(M.yourTurnItems({ ...H, prerequisites: [{ id: 'H9', type: 'manual', blocks: [] }] }, tA).items.find(x => x.task === 'H9').when, 'Before the next run', 'holding back no task: not "Now", even during a run')
    const merged = { ...H, prerequisites: [], issues: [], tasks: H.tasks.map(t => ({ ...t, status: 'merged', step: null })) }
    assert.deepEqual([...new Set(M.yourTurnItems(merged, tA).items.map(x => x.when))], ['Before the PR'])
    const other = { ...stopped, prerequisites: [], reviews: [{ task: null, phase: null, text: 'README: relire', at: null }], decisions: [{ task: 'T04', title: 'Cap', option: 'A', description: '' }] }
    assert.deepEqual(M.yourTurnItems(other, tA).items.filter(x => x.group !== 'settle').map(x => x.when), ['Before the PR', 'Before the PR'])
    // Read from progress.json: the text, the evidence and the steps of an open prerequisite
    const raw = rawFile()
    assert.deepEqual(M.normalize({ ...raw, prerequisites: [{ ...H1, status: 'open' }, { ...H1, id: 'H2', status: 'done' }] }).prerequisites, [{ id: 'H1', type: 'manual', text: H1.text, evidence: H1.evidence, how: H1.how, blocks: ['T04'] }])
  })
  testCase('detail card (0.26.0): compact until [ more ]; the text bounded to 3 lines by the view model; the help note until a button is used', () => {
    // The text of the mockup (HW02): 7 lines at 58 columns, so "… 4 more lines …" are hidden by the compact card
    const title = 'Hotel sites served only over plain http cannot be read, and one such site could fail a whole run'
    const description = 'Keep the https-only reading as a documented limit, report the hotels that were skipped at the end of each run with one line each, and let the next run try them again over https before it counts them as lost, so that no hotel stays out'
    const X = { ...B, reviews: [], decisions: [{ task: 'T01', title, option: 'A', description }] }
    const item = M.yourTurnItems(X, tA).items.find(it => it.kind === 'auto-decision')
    const whole = M.wrap(item.what, 54)
    assert.equal(whole.length, 7, whole.join('\n'))
    const at = (o = {}) => M.detailCard(X, tA, 58, item.key, o)
    const compact = at(), rows = compact.lines.map(M.plainText)
    // At 58 columns: 7 lines at most, when and where on one line, no empty line, 3 lines of text then [ more ], buttons on one line
    assert.ok(rows.length <= 7, rows.join('\n'))
    assert.ok(rows.every(l => l !== '' && !/^─+$/.test(l)), rows.join('\n'))
    assert.equal(rows[0].startsWith('Before phase 2 · '), true)
    assert.equal(rows.slice(1, 4).length, 3)
    assert.match(rows[3], / \[ more \]$/)
    assert.equal(rows.filter(l => l.includes('[ more ]')).length, 1)
    for (const l of compact.lines) assert.ok(M.width(l) <= 54, M.plainText(l))
    const buttons = compact.lines.filter(l => l.some(m => m.x && m.x.op !== 'more'))
    assert.equal(buttons.length, 1, 'the buttons on one line')
    assert.deepEqual(buttons[0].filter(m => m.x).map(m => m.x.op ?? null), [null, 'done', 'ticket', 'edit'])
    assert.equal(rows.slice(1, 3).join(' '), whole.slice(0, 2).join(' '), 'the first lines are the text, word for word')
    // [ more ]: the whole text and [ less ]; [ less ]: the bounded text again
    const more = compact.lines.flat().find(m => m.x?.op === 'more')
    assert.deepEqual([more.t, more.x.key, more.x.bracket], ['[ more ]', item.key, true])
    const open = at({ expanded: true }), openRows = open.lines.map(M.plainText)
    assert.equal(openRows.filter((l, i) => i > openRows.findIndex(x => /^─+$/.test(x)) && whole.includes(l)).join(' '), whole.join(' '))
    assert.ok(!openRows.some(l => l.includes('[ more ]')))
    assert.equal(open.lines.flat().filter(m => m.x?.op === 'less').length, 1)
    assert.equal(M.pane(X, tA, 58, { selected: item.key, expanded: true }).cards[0].lines.map(M.plainText).join('\n'), openRows.join('\n'), 'pane passes expanded on')
    assert.equal(M.pane(X, tA, 58, { selected: item.key }).cards[0].lines.map(M.plainText).join('\n'), rows.join('\n'))
    // The help note shows until a button of the card is used
    const NOTE = 'First button: fills the prompt, sends nothing. Others: apply at once.'
    assert.ok(open.lines.map(M.plainText).join(' ').includes(NOTE))
    assert.ok(rows.join(' ').includes('First button: fills the prompt, sends nothing.'))
    const seen = at({ helpSeen: true }).lines.map(M.plainText)
    assert.ok(!seen.join(' ').includes('First button'), seen.join('\n'))
    assert.equal(seen.length, rows.length - 2)
    // A text that holds in 3 lines and has nothing under it, in a card wide enough for its when and where line: no [ more ]
    const S = { ...B, reviews: [], decisions: [{ task: 'T01', title: 'Retry threshold', option: 'A', description: '' }] }
    const short = M.detailCard(S, tA, 100, M.yourTurnItems(S, tA).items.find(it => it.kind === 'auto-decision').key)
    assert.ok(!short.lines.flat().some(m => m.x && (m.x.op === 'more' || m.x.op === 'less')))
    // A prerequisite keeps its steps under [ more ]
    const H1 = { id: 'H1', type: 'manual', text: 'API token', evidence: '`grep TOKEN .env`', how: ['Ask for a token.', 'Put it in .env.'], blocks: ['T04'] }
    const P = { ...B, prerequisites: [H1] }
    const pk = M.yourTurnItems(P, tA).items.find(x => x.task === 'H1').key
    // At 120 columns its when and where line holds whole: what is under the text calls for [ more ]
    for (const w of [58, 120]) {
      const pc = M.detailCard(P, tA, w, pk).lines.map(M.plainText)
      assert.ok(!pc.some(l => /Ask for a token|check /.test(l)), pc.join('\n'))
      assert.ok(pc.some(l => l.includes('[ more ]')), `${w}`)
    }
    const po = M.detailCard(P, tA, 58, pk, { expanded: true }).lines.map(M.plainText)
    assert.ok(po.some(l => /^ {2}1\. Ask for a token\.$/.test(l)) && po.some(l => /^ {2}check /.test(l)), po.join('\n'))
  })

  testCase('detail card (0.26.0): in a narrow pane only a review or an auto-decision shortens its first button; a when and where line cut calls for [ more ]', () => {
    const H1 = { id: 'H1', type: 'manual', text: 'API token', evidence: '', how: [], blocks: ['T04'] }, E1 = { id: 'E1', type: 'environment', text: 'Docker up', evidence: '', how: [], blocks: ['T02'] }
    const X = { ...B, reviews: [{ task: 'T01', phase: 1, text: 'README: reread', at: null }], decisions: [{ task: 'T01', title: 'Retry threshold', option: 'A', description: '' }], prerequisites: [H1, E1] }
    const items = M.yourTurnItems(X, tA).items, keyOf = pred => items.find(pred).key
    const firstButton = card => card.lines.flat().find(m => m.x && m.x.op !== 'more')
    // F2 (V07R): at 44 columns the buttons take two lines; a manual action and an environment keep their label
    for (const id of ['H1', 'E1']) {
      const card = M.detailCard(X, tA, 44, keyOf(x => x.task === id))
      assert.equal(firstButton(card).t, '[ Settle the prerequisites ]', id)
      assert.equal(card.lines.filter(l => l.some(m => m.x && m.x.op !== 'more')).length, 2, `${id}: its buttons over two lines`)
      for (const l of card.lines) assert.ok(M.width(l) <= 40, `${id}: ${M.plainText(l)}`)
    }
    // A review and an auto-decision still shorten theirs, so that their four buttons hold on fewer lines
    assert.equal(firstButton(M.detailCard(X, tA, 44, keyOf(x => x.group === 'review'))).t, '[ Review ]')
    assert.equal(firstButton(M.detailCard(X, tA, 44, keyOf(x => x.group === 'decision'))).t, '[ Go over ]')
    // F3 (V07R): at 58 columns, the when and where line of a review is cut: [ more ] is offered, and shows it whole
    const rk = keyOf(x => x.group === 'review'), review = items.find(x => x.key === rk)
    const WHERE = 'This session once no run is going (the agents work in the main checkout), or the PR on GitHub'
    assert.equal(review.where, WHERE)
    const compact = M.detailCard(X, tA, 58, rk), rows = compact.lines.map(M.plainText)
    assert.match(rows[0], /^After phase 1 · This session .*…$/, 'cut to the width of the card')
    assert.ok(!rows.join(' ').includes('or the PR on GitHub'))
    assert.equal(compact.lines.flat().filter(m => m.x?.op === 'more').length, 1, rows.join('\n'))
    const open = M.detailCard(X, tA, 58, rk, { expanded: true }), openRows = open.lines.map(M.plainText)
    const band = label => { const i = openRows.findIndex(l => l.startsWith(label.padEnd(9))); const out = [openRows[i].slice(9)]; for (let j = i + 1; openRows[j]?.startsWith(' '.repeat(9)); j++) out.push(openRows[j].slice(9)); return out.join(' ') }
    assert.equal(band('when'), 'After phase 1'); assert.equal(band('where'), WHERE, openRows.join('\n'))
    assert.equal(open.lines.flat().filter(m => m.x?.op === 'less').length, 1)
    // Wide enough for the line, and nothing else hidden: no [ more ]
    assert.equal(M.detailCard(X, tA, 120, rk).lines.flat().filter(m => m.x?.op === 'more').length, 0)
  })

  testCase('your turn by moment (0.19.0): label and rank, sorted, "later" line, counters, badge and banner, what waits behind, reviews in double', () => {
    // C: run 1 stopped, T02 waits for a human (issue), three reviews and one auto-decision. E1 holds back T02 (phase 1), H1 and the
    // decision of T01 point at phase 2, H9 holds nothing back, one review is of the source plan
    const prerequisites = [{ id: 'E1', type: 'environment', text: 'Docker up', blocks: ['T02'] }, { id: 'H1', type: 'manual', text: 'Token', blocks: ['T04'] }, { id: 'H9', type: 'manual', text: 'Old', blocks: [] }]
    const P = { ...C, prerequisites, reviews: [...C.reviews, { task: null, phase: null, text: 'README: reread', at: null }] }
    const moments = I => M.yourTurnItems(I, tA).items.map(x => [x.task, x.moment, x.rank])
    assert.deepEqual(moments(P), [
      ['T02', 'now', 0], ['E1', 'now', 0],
      ['T01', 'after phase 1', 1], ['T02', 'after phase 1', 1], ['T02', 'after phase 1', 1],
      ['H1', 'before phase 2', 1.5], ['T01', 'before phase 2', 1.5],
      ['H9', 'before the next run', 98], ['source plan', 'before the PR', 99],
    ], 'sorted by rank; the order of the list stays at an equal rank')
    assert.deepEqual(M.yourTurnItems({ ...P, runs: [], run: null }, tA).items.filter(x => x.group === 'settle').map(x => [x.task, x.moment]), [['T02', 'now'], ['E1', 'now'], ['H1', 'before phase 2'], ['H9', 'before the first run']], 'no run yet: the first run, not the next one')
    // D2: the same plan with the run going on (B has run 1 in progress): what needs the session is `at run stop`, the prerequisite stays `now`
    const L = { ...B, prerequisites }
    assert.deepEqual(moments(L).slice(0, 2), [['E1', 'now', 0], ['T02', 'at run stop', 0.2]])
    assert.deepEqual([M.yourTurnItems(C, tA).urgent, M.yourTurnItems(B, tA).urgent, M.yourTurnItems(P, tA).urgent, M.yourTurnItems(L, tA).urgent], [1, 0, 2, 1], 'only `now` counts')
    // A blocked task without an issue, a decision to take of the phase in progress, plan-lint in error: all now while no run goes
    const D1 = { id: 'D1', type: 'decision', text: 'Pick a cap', blocks: ['T02'] }, D9 = { id: 'D9', type: 'decision', text: 'Pick a name', blocks: ['T04'] }
    const blocked = { ...P, issues: [], lint: { ok: false, errors: 1 }, prerequisites: [...prerequisites, D1, D9], tasks: P.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'blocked' } : t)) }
    assert.deepEqual(moments(blocked).filter(x => x[2] === 0).map(x => x[0]), ['T02', 'E1', 'D1', 'plan-lint'])
    // During a run: the task that waits for someone and the manual or environment prerequisite stay `now`; the decision to
    // take and plan-lint need the session, like an issue (D2)
    const running = { ...blocked, run: { ...blocked.run, status: 'in-progress' } }
    assert.deepEqual(moments(running).filter(x => x[2] === 0).map(x => x[0]), ['T02', 'E1'])
    assert.deepEqual(moments(running).filter(x => x[2] === 0.2).map(x => x[0]), ['D1', 'plan-lint'])
    assert.deepEqual(moments(running).find(x => x[0] === 'D9'), ['D9', 'before phase 2', 1.5], 'a decision for a later phase keeps its phase')
    for (const status of ['failed', 'needs-human']) {
      const waiting = { ...running, tasks: running.tasks.map(t => (t.id === 'T02' ? { ...t, status } : t)) }
      assert.deepEqual(moments(waiting)[0], ['T02', 'now', 0], `${status} without an issue, during a run`)
    }
    // The card: title, border, counter; the grey line goes before the first item that is not for now, and has no key
    const card = M.yourTurnCard(P, tA, 100), lines = card.lines.map(M.plainText)
    assert.deepEqual([M.plainText(card.title), card.color, card.title[0].c, card.urgent], ['⚠ Your turn', 'warning', 'warning', 2])
    assert.equal(counters(card), '2 now · 4 to settle · 4 reviews · 1 auto-decision')
    const rule = lines.findIndex(l => /^ {2}── later ─+$/.test(l))
    assert.equal(rule, 4, 'after the counters, T02 (and its blocker), E1')
    assert.ok(!card.lines[rule].some(m => m.x) && card.lines[rule].every(m => m.d), 'grey, without a key')
    assert.equal(lines.filter(l => /── later/.test(l)).length, 1)
    assert.deepEqual(card.lines.flat().filter(m => m.x?.mode === 'select').map(m => m.x.hotkey), ['1', '2', '3', '4', '5', '6', '7', '8', '9'], 'the line has no key: the others keep 1 to 9')
    // The labels: `now` bold in `suggestion`, the others grey, all ending at the same cell, the text cut to leave them room
    const label = id => card.lines[lines.findIndex(l => l.startsWith(id))].at(-1)
    assert.deepEqual([label('◇ E1'), label('⇒ T01')].map(m => [m.t, m.c, m.b, m.d]), [['now', 'suggestion', true, undefined], ['before phase 2', undefined, undefined, true]])
    const ends = card.lines.filter(l => l.some(m => m.x)).map(l => M.width(l))
    assert.ok(ends.every(w => w === ends[0] && w <= 96), `${ends}`)
    const narrow = M.yourTurnCard({ ...P, reviews: [{ task: 'T01', phase: 1, text: 'x'.repeat(80), at: null }] }, tA, 58)
    for (const l of narrow.lines) assert.ok(M.width(l) <= 54, M.plainText(l))
    assert.match(M.plainText(narrow.lines.find(l => /xxx/.test(M.plainText(l)))), /…\s+after phase 1$/, 'cut to leave the label its room')
    // Only items of rank above 0: the page starts with the grey line; the card says nothing waits now, text in `success`, border `subtle`
    const only = { ...A, reviews: Array.from({ length: 10 }, (_, i) => ({ task: 'T01', phase: 1, text: `f${i}`, at: null })) }
    const o1 = M.yourTurnCard(only, tA, 100), o2 = M.yourTurnCard(only, tA, 100, null, { page: 1 })
    assert.match(M.plainText(o1.lines[1]), /^ {2}── later ─+$/); assert.match(M.plainText(o2.lines[1]), /^ {2}── later ─+$/, 'the second page too')
    assert.deepEqual([M.plainText(o1.title), o1.title[0].c, o1.color, o1.urgent], ['✓ Nothing waits for you now', 'success', 'subtle', 0])
    assert.equal(counters(o1), '10 reviews')
    // Nothing for later: no line; nothing at all: unchanged
    assert.ok(!M.yourTurnCard({ ...C, reviews: [], decisions: [] }, tA, 100).lines.map(M.plainText).some(l => /later/.test(l)))
    assert.equal(M.plainText(M.yourTurnCard({ ...A, reviews: [], decisions: [] }, tA, 100, null, { last: { text: 'x', kind: 'done' } }).title), '✓ Nothing left to review')
    // The header badge and the banner count the `now` items, not only the tasks that wait
    assert.match(M.plainText(M.pane(P, tA, 100).header[0]), /⚠ 2 YOUR TURN$/); assert.equal(M.pane(P, tA, 100).header[0].at(-1).t, ' ⚠ 2 YOUR TURN ')
    assert.doesNotMatch(M.plainText(M.pane(B, tA, 100).header[0]), /YOUR TURN/); assert.match(M.plainText(M.pane(B, tA, 100).header[0]), /⚑ 3 TO REVIEW$/)
    assert.match(M.plainText(M.banner(P, tA, 140)), /⚑ 4 to review {2}⚠ 2 your turn /)
    assert.match(M.plainText(M.banner(L, tA, 140)), /⚑ 3 to review {2}⚠ 1 your turn /, 'during the run: the prerequisite only')
    assert.doesNotMatch(M.plainText(M.banner(B, tA, 140)), /your turn/, 'T02 waits, but for the stop of the run: the banner is silent')
    assert.match(M.plainText(M.banner({ ...C, reviews: [], decisions: [], issues: [], tasks: C.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'todo' } : t)), prerequisites: [prerequisites[0]] }, tA, 140)), /⚠ 1 your turn/, 'an item that is not a task also counts')
    // What waits behind a prerequisite: the tasks of the phases after the first one held back, not merged nor cancelled
    const tk = (id, phase, status = 'todo') => ({ ...C.tasks[0], id, phase, status, step: null })
    const W = { ...P, tasks: [tk('T01', 1, 'merged'), tk('T02', 1, 'needs-human'), tk('T03', 2), tk('T04', 2), tk('T05', 3), tk('T06', 3), tk('T07', 4), tk('T08', 4, 'cancelled'), tk('T09', 4, 'merged')] }
    assert.equal(M.waitingBehind(W, ['T02']), 'phases 2, 3 and 4 (5 tasks) wait behind it')
    assert.equal(M.waitingBehind(W, ['T03']), 'phases 3 and 4 (3 tasks) wait behind it')
    assert.equal(M.waitingBehind(W, ['T05']), 'phase 4 (1 task) waits behind it')
    assert.equal(M.waitingBehind(W, ['T07']), '', 'the last phase: nothing behind it')
    assert.equal(M.waitingBehind(W, ['T01']), '', 'merged: it holds nothing back')
    assert.equal(M.waitingBehind(W, ['T02', 'T06']), 'phases 2, 3 and 4 (4 tasks) wait behind it', 'from the first held back; a task held back is not behind itself')
    const itemOf = id => M.yourTurnItems(W, tA).items.find(x => x.task === id)
    const behind = (id, columns = 100) => M.detailCard(W, tA, columns, itemOf(id).key, { expanded: true }).lines.map(M.plainText)
    assert.ok(behind('E1').includes('  blocks T02; phases 2, 3 and 4 (5 tasks) wait behind it'), behind('E1').join('\n'))
    assert.ok(behind('H1').includes('  blocks T04; phases 3 and 4 (3 tasks) wait behind it'))
    assert.ok(behind('E1', 60).join(' ').includes('blocks T02; phases 2, 3 and 4'))
    assert.ok(behind('H9').every(l => !/blocks/.test(l)), 'holds nothing back: no line')
    // Two reviews of the same task with the same first backquoted passage: one item, in the list, the counters and the PR draft;
    // progress.json keeps both; no passage, another task or another passage: not the same
    const reviewsIn = [
      { task: 'T02', phase: 1, text: 'Check `.env.example`: add X', at: null }, { task: 'T02', phase: 1, text: 'Again `.env.example` and `b.md`', at: null },
      { task: 'T01', phase: 1, text: 'Check `.env.example`: add X', at: null }, { task: 'T02', phase: 1, text: 'Check `b.md` first', at: null },
      { task: 'T02', phase: 1, text: 'No passage', at: null }, { task: 'T02', phase: 1, text: 'No passage', at: null },
      { task: null, phase: null, text: 'See `plan.md`', at: null }, { task: null, phase: null, text: 'Also `plan.md`', at: null },
    ]
    const dup = { ...A, reviews: reviewsIn }
    assert.deepEqual(M.distinctReviews(reviewsIn).map(r => r.text), ['Check `.env.example`: add X', 'Check `.env.example`: add X', 'Check `b.md` first', 'No passage', 'No passage', 'See `plan.md`'])
    assert.equal(dup.reviews.length, 8)
    assert.equal(M.yourTurnItems(dup, tA).items.filter(x => x.group === 'review').length, 6)
    assert.equal(counters(M.yourTurnCard(dup, tA, 100)), '6 reviews'); assert.equal(M.summarize(dup, tA).reviews, 6)
    assert.match(M.plainText(M.banner(dup, tA, 140)), /⚑ 6 to review/)
    const pr = M.prText(dup, tA)
    assert.equal(pr.split('\n').filter(l => /^- \[ \] /.test(l)).length, 6); assert.ok(!pr.includes('Again `.env.example`') && !pr.includes('Also `plan.md`'))
    // From progress.json: both reviews are read, one item shown
    const rawTwo = { ...rawFile(), reviews: [{ ...rawFile().reviews[0], task: 'T02', text: 'Check `x.env`: a' }, { ...rawFile().reviews[0], task: 'T02', text: 'Check `x.env`: b' }] }
    const norm = M.normalize(rawTwo)
    assert.equal(norm.reviews.length, 2); assert.equal(M.yourTurnItems(norm, tA).items.filter(x => x.group === 'review').length, 1)
  })

  testCase('your turn by moment (0.19.0): the first phase held back, tasks merged or cancelled, an issue alone, auto-decisions before the PR, "later" before "at run stop"', () => {
    const at = (I, group = null) => M.yourTurnItems(I, tA).items.filter(x => !group || x.group === group).map(x => [x.task, x.moment, x.rank])
    // A prerequisite takes the phase of the first task it holds back; a task merged or cancelled holds nothing back (C: run 1 stopped at phase 1)
    const tk = (id, phase, status = 'todo') => ({ ...C.tasks[0], id, phase, status, step: null })
    const held = {
      ...C, reviews: [], decisions: [],
      tasks: [tk('T01', 1, 'merged'), tk('T02', 1, 'needs-human'), tk('T03', 2), tk('T04', 2), tk('T05', 3), tk('T06', 3, 'cancelled')],
      prerequisites: [
        { id: 'E2', type: 'environment', text: 'a', blocks: ['T04', 'T02'] }, { id: 'H2', type: 'manual', text: 'b', blocks: ['T05', 'T03'] },
        { id: 'H3', type: 'manual', text: 'c', blocks: ['T01'] }, { id: 'H4', type: 'manual', text: 'd', blocks: ['T06'] },
      ],
    }
    assert.deepEqual(at(held), [['T02', 'now', 0], ['E2', 'now', 0], ['H2', 'before phase 2', 1.5], ['H3', 'before the next run', 98], ['H4', 'before the next run', 98]])
    // An issue on a task that does not wait (T03 to do): at run stop during the run (B), now once it stopped (C) (D2)
    const alone = I => ({ ...I, issues: [...I.issues, { ...I.issues[0], task: 'T03', title: 'Name of the queue', human: false }] })
    assert.deepEqual(at(alone(B)).find(x => x[0] === 'T03'), ['T03', 'at run stop', 0.2])
    assert.deepEqual(at(alone(C)).find(x => x[0] === 'T03'), ['T03', 'now', 0])
    // An auto-decision of the last phase, of a task the plan no longer has, or of a plan all merged: before the PR
    const decisions = [...C.decisions, { ...C.decisions[0], task: 'T03', title: 'Queue size' }, { ...C.decisions[0], task: 'T99', title: 'Gone' }]
    assert.deepEqual(at({ ...C, decisions }, 'decision'), [['T01', 'before phase 2', 1.5], ['T03', 'before the PR', 99], ['T99', 'before the PR', 99]])
    const merged = { ...C, issues: [], tasks: C.tasks.map(t => ({ ...t, status: 'merged' })) }
    assert.deepEqual(at(merged, 'decision'), [['T01', 'before the PR', 99]])
    // A review of a task of the last phase: after that phase while the plan is not all merged, before the PR once it is
    const last = C.tasks.find(t => t.id === 'T03').phase
    const lastReview = I => ({ ...I, reviews: [{ ...C.reviews[0], task: 'T03', phase: undefined, text: 'last phase', label: undefined }] })
    assert.deepEqual(at(lastReview(C), 'review'), [['T03', `after phase ${last}`, last]])
    assert.deepEqual(at(lastReview(merged), 'review'), [['T03', 'before the PR', 99]])
    // During the run (B), nothing is for now: the card starts with the grey line, then T02 at run stop
    const during = M.yourTurnCard(B, tA, 100).lines.map(M.plainText)
    assert.match(during[0], /^ {2}1 to settle/); assert.match(during[1], /^ {2}── later ─+$/); assert.match(during[2], /^⚑ T02 · .* at run stop$/)
  })

  testCase('your turn (0.26.0): the title alone on its line and the counters under it, never cut, at the width of a side pane', () => {
    // 17 items: 3 to settle (prerequisites of phase 2), 2 reviews, 12 auto-decisions, nothing for now
    const tk = (id, phase, status = 'todo') => ({ ...C.tasks[0], id, phase, status, step: null })
    const seventeen = {
      ...C, issues: [], tasks: [tk('T01', 1, 'merged'), tk('T02', 1), tk('T03', 2), tk('T04', 2)],
      prerequisites: ['H1', 'H2', 'H3'].map(id => ({ id, type: 'manual', text: `Do ${id}`, blocks: ['T04'] })),
      reviews: ['r1', 'r2'].map(x => ({ task: 'T01', phase: 1, text: x, at: null })),
      decisions: Array.from({ length: 12 }, (_, i) => ({ task: 'T01', title: `Decision ${i}`, option: 'A', description: '' })),
    }
    const card = M.yourTurnCard(seventeen, tA, 58)
    assert.equal(M.yourTurnItems(seventeen, tA).items.length, 17)
    assert.equal(M.plainText(card.title), '✓ Nothing waits for you now'); assert.deepEqual(card.meta, [])
    assert.equal(M.plainText(card.lines[0]), '  3 to settle · 2 reviews · 12 auto-decisions', 'the counters, in the order of the list, on the second line')
    assert.ok(!card.lines[0].some(m => m.x), 'the line has no key')
    for (const l of [card.title, ...card.lines]) assert.ok(M.width(l) <= 54, M.plainText(l))
    assert.doesNotMatch(M.plainText(card.title), /…$/); assert.doesNotMatch(M.plainText(card.lines[0]), /…/)
    // Every counter at once, at 58 columns: a second line, none cut
    const full = M.yourTurnCard({ ...seventeen, tasks: seventeen.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'needs-human' } : t)), closed: Array.from({ length: 12 }, () => ({ kind: 'review', task: 'T01', text: 'x', shown: 'x', as: 'ticket' })) }, tA, 58)
    const head = full.lines.slice(0, full.lines.findIndex(l => l.some(m => m.x) || /── later/.test(M.plainText(l)))).map(M.plainText)
    assert.deepEqual(head, ['  1 now · 4 to settle · 2 reviews · 12 auto-decisions', '  12 moved to tickets'])
    // The state as text puts them under the title as well
    assert.match(M.stateText(seventeen, tA), /\n✓ Nothing waits for you now\n {2}3 to settle · 2 reviews · 12 auto-decisions\n/)
  })

  testCase('your turn (0.26.0, D1): an auto-decision whose next phase has started is `overdue`, under "later", at the head of the group, and counts for nothing now', () => {
    const tk = (id, phase, status = 'todo', step = null) => ({ ...C.tasks[0], id, phase, status, step })
    const decision = task => ({ task, title: `Cap of ${task}`, option: 'A', description: '' })
    const moment = I => M.yourTurnItems(I, tA).items.filter(x => x.group === 'decision').map(x => [x.task, x.moment, x.rank])
    const base = { ...C, issues: [], reviews: [], prerequisites: [], decisions: [decision('T01')], runs: C.runs.slice(0, 1) }
    // Plan in phase 3: phase 2 is finished, the decision of T01 can no longer be reversed before it
    const phase3 = { ...base, tasks: [tk('T01', 1, 'merged'), tk('T02', 1, 'merged'), tk('T03', 2, 'merged'), tk('T04', 2, 'merged'), tk('T05', 3), tk('T06', 3)] }
    assert.deepEqual(moment(phase3), [['T01', 'overdue', 0.1]])
    // Plan in phase 1: phase 2 has not started, `before phase 2` stays
    const phase1 = { ...base, tasks: [tk('T01', 1, 'merged'), tk('T02', 1), tk('T03', 2), tk('T04', 2), tk('T05', 3)] }
    assert.deepEqual(moment(phase1), [['T01', 'before phase 2', 1.5]])
    assert.deepEqual(moment({ ...phase1, decisions: [decision('T03')] }), [['T03', 'before phase 3', 2.5]], 'a decision of phase 2, phase 3 not started')
    // What starts a phase, from progress.json alone: a task that left `todo`, a task running, a run on that phase or a later one
    for (const [what, I] of [
      ['a task of phase 2 blocked', { ...phase1, tasks: phase1.tasks.map(t => (t.id === 'T03' ? { ...t, status: 'blocked' } : t)) }],
      ['a task of phase 2 running', { ...phase1, tasks: phase1.tasks.map(t => (t.id === 'T03' ? { ...t, step: 'worker' } : t)) }],
      ['a task of phase 3 that left todo, phase 2 untouched', { ...phase1, tasks: phase1.tasks.map(t => (t.id === 'T05' ? { ...t, status: 'failed' } : t)) }],
      ['a run of phase 2', { ...phase1, runs: [...phase1.runs, { ...C.runs[0], number: 2, phase: 2 }] }],
      // A run of a later phase starts the phases before it, as `r.phase >= k` says
      ['a run of phase 3 only, phase 2 untouched', { ...phase1, runs: [...phase1.runs, { ...C.runs[0], number: 2, phase: 3 }] }],
    ]) assert.deepEqual(moment(I), [['T01', 'overdue', 0.1]], what)
    // What does not: a task of phase 2 cancelled, or still `added`; a run of phase 1
    assert.deepEqual(moment({ ...phase1, tasks: phase1.tasks.map(t => (t.id === 'T03' ? { ...t, status: 'cancelled' } : t.id === 'T04' ? { ...t, status: 'added' } : t)) }), [['T01', 'before phase 2', 1.5]])
    assert.deepEqual(moment({ ...phase1, runs: [...phase1.runs, { ...C.runs[0], number: 2, phase: 1 }] }), [['T01', 'before phase 2', 1.5]])
    // The last phase, or every task merged: before the PR, as before
    assert.deepEqual(moment({ ...phase3, decisions: [decision('T05')] }), [['T05', 'before the PR', 99]])
    assert.deepEqual(moment({ ...phase3, tasks: phase3.tasks.map(t => ({ ...t, status: 'merged' })) }), [['T01', 'before the PR', 99]])

    // Under "── later", at the head of that group: before an item `at run stop` and a review of a later phase
    const live = { ...phase3, run: { ...phase3.run, status: 'in-progress' }, issues: [{ ...C.issues[0], task: 'T05', human: false, options: [] }], reviews: [{ task: 'T05', phase: 3, text: 'look at T05', at: null }] }
    const items = M.yourTurnItems(live, tA).items
    assert.deepEqual(items.map(x => [x.task, x.moment]), [['T01', 'overdue'], ['T05', 'at run stop'], ['T05', 'after phase 3']], 'overdue, then at run stop, then dated')
    const card = M.yourTurnCard(live, tA, 100)
    const rows = card.lines.map(M.plainText), rule = rows.findIndex(l => /^ {2}── later ─+$/.test(l))
    assert.match(rows[rule + 1], /^⇒ T01 · Cap of T01: A +overdue$/, 'the first line under "later"')
    assert.ok(card.lines[rule + 1].at(-1).d && !card.lines[rule + 1].at(-1).b, 'grey, like the other moments that are not now')
    // Its detail card says the same moment
    const key = items.find(x => x.moment === 'overdue').key
    assert.equal(M.yourTurnItems(live, tA).items.find(x => x.key === key).when, 'Overdue')
    assert.equal(M.plainText(M.detailCard(live, tA, 100, key, { expanded: true }).lines[0]), 'when     Overdue')

    // Only `now` counts: the counter of the title, the badge, the banner and the state line, with and without the overdue items
    const without = { ...phase3, decisions: [] }
    for (const [what, I, n] of [['nothing for now', phase3, 0], ['one task that waits', { ...phase3, tasks: phase3.tasks.map(t => (t.id === 'T05' ? { ...t, status: 'needs-human' } : t)) }, 1]]) {
      const bare = { ...I, decisions: [] }
      assert.equal(M.yourTurnItems(I, tA).urgent, n, what); assert.equal(M.yourTurnCard(I, tA, 58).urgent, n)
      assert.equal(counters(M.yourTurnCard(I, tA, 58)).split(' · ').filter(x => x !== '1 auto-decision').join(' · '), counters(M.yourTurnCard(bare, tA, 58)), `${what}: the counter only adds the auto-decision`)
      assert.equal(M.plainText(M.pane(I, tA, 100).header[0]).includes('YOUR TURN'), n > 0, what)
      assert.equal(M.plainText(M.pane(I, tA, 100).header[0]).match(/(\d+) YOUR TURN/)?.[1] ?? null, M.plainText(M.pane(bare, tA, 100).header[0]).match(/(\d+) YOUR TURN/)?.[1] ?? null, `${what}: badge`)
      assert.equal(/your turn/.test(M.plainText(M.banner(I, tA, 140))), n > 0, what)
      assert.equal(M.plainText(M.banner(I, tA, 140)).match(/⚠ (\d+) your turn/)?.[1] ?? null, M.plainText(M.banner(bare, tA, 140)).match(/⚠ (\d+) your turn/)?.[1] ?? null, `${what}: banner`)
      assert.equal(M.statusLine(I, tA)?.match(/⚠ (\d+)/)?.[1] ?? null, M.statusLine(bare, tA)?.match(/⚠ (\d+)/)?.[1] ?? null, `${what}: state line`)
    }
    assert.equal(M.yourTurnItems(without, tA).items.length, 0)
  })

  testCase('your turn (0.26.0, Q4): from two open auto-decisions, one folded line with three buttons; the pages and the keys bear on the lines shown, folded or not', () => {
    const tk = (id, phase, status = 'todo') => ({ ...C.tasks[0], id, phase, status, step: null })
    const decision = (task, i) => ({ task, title: `Decision ${i}`, option: 'A', description: '' })
    // 3 prerequisites and 2 reviews; 12 auto-decisions: 2 of phase 1, overdue since phase 2 has started, 10 of phase 2, before phase 3
    const plan = {
      ...C, issues: [], runs: C.runs.slice(0, 1), tasks: [tk('T01', 1, 'merged'), tk('T02', 1, 'merged'), tk('T03', 2), tk('T04', 2, 'merged'), tk('T05', 3)],
      prerequisites: ['H1', 'H2', 'H3'].map(id => ({ id, type: 'manual', text: `Do ${id}`, blocks: ['T05'] })),
      reviews: ['r1', 'r2'].map(x => ({ task: 'T01', phase: 1, text: x, at: null })),
      decisions: [...[0, 1].map(i => decision('T01', i)), ...Array.from({ length: 10 }, (_, i) => decision('T03', i + 2))],
    }
    const keyed = card => card.lines.flat().filter(m => m.x?.hotkey).map(m => m.x.hotkey)
    const rowsOf = card => card.lines.map(M.plainText)
    // Folded: 3 + 2 + the folded line, six numbered lines on one page, no pagination
    const card = M.yourTurnCard(plan, tA, 100), rows = rowsOf(card)
    assert.equal(M.yourTurnItems(plan, tA).items.length, 17)
    assert.deepEqual(keyed(card), ['1', '2', '3', '4', '5', '6'])
    assert.ok(!rows.some(l => /page \d/.test(l)), 'one page')
    const at = rows.findIndex(l => /^⇒ 12 auto-decisions to go over/.test(l))
    assert.match(rows[at], /^⇒ 12 auto-decisions to go over +2 overdue · 10 before phase 3$/)
    assert.equal(rows[at + 1], '     [ Go over with Claude ]  [ ✓ All done ]  [ Show the 12 ]')
    assert.equal(rows.length, at + 2, 'the folded line comes last, after the points to settle and the reviews')
    assert.deepEqual(rows.slice(0, at).filter(l => /^⇒/.test(l)), [], 'no auto-decision of its own')
    assert.equal(card.lines[at][2].x.hotkey, '6'); assert.equal(card.lines[at][2].x.op, 'unfold')
    const rule = rows.findIndex(l => /^ {2}── later ─+$/.test(l))
    assert.equal(rule, 1, 'nothing is for now: the grey line comes right under the counters, once')
    assert.equal(rows.filter(l => /── later/.test(l)).length, 1)
    assert.equal(counters(card), '3 to settle · 2 reviews · 12 auto-decisions', 'the counters do not fold')
    // The buttons: Go over fills the prompt with every auto-decision and runs nothing; All done closes the 12; Show the 12 unfolds
    const [goOver, allDone, show] = card.lines[at + 1].filter(m => m.x).map(m => m.x)
    assert.equal(goOver.op, 'goOver'); assert.equal(goOver.key, undefined); assert.equal(goOver.bracket, true)
    assert.match(goOver.prompt, /^Go over the 12 open auto-decisions with me, then close each one with \/orchestre:done once I say it is dealt with:\n1\. T01 · Decision 0: A\n2\. T01 · Decision 1: A\n3\. T03 · Decision 2: A\n/)
    assert.equal(goOver.prompt.split('\n').length, 13)
    assert.equal(allDone.op, 'doneAll'); assert.equal(allDone.refs.length, 12); assert.deepEqual(allDone.refs[0], { kind: 'decision', task: 'T01', text: 'Decision 0', shown: 'Decision 0: A', original: 'Decision 0: A', edited: false })
    assert.equal(show.op, 'unfold')
    // At the width of a side pane, the buttons go over two lines, none cut
    const narrow = M.yourTurnCard(plan, tA, 58)
    for (const l of [narrow.title, ...narrow.lines]) assert.ok(M.width(l) <= 54, M.plainText(l))
    assert.ok(rowsOf(narrow).some(l => /^ {5}\[ Show the 12 \]$/.test(l)), rowsOf(narrow).join('\n'))
    assert.ok(rowsOf(narrow).some(l => /^⇒ 12 auto-decisions +2 overdue · 10 before phase 3$/.test(l)), 'the text drops "to go over" before it is cut')
    const widths = rowsOf(narrow).filter(l => /^[⇒⚑◇] /.test(l)).map(l => [...l].length)
    assert.equal(new Set(widths).size, 1, `the right edges are aligned: ${widths}`)
    // F5 (V07R): narrower than a side pane, the label gets shorter (the moments become "later", then the whole count is "N
    // later"), so that no line of the folded auto-decisions is wider than its card
    for (const [w, label] of [[50, '2 overdue · 10 later'], [44, '12 later']]) {
      const c = M.yourTurnCard(plan, tA, w), at = c.lines.findIndex(l => /^⇒ 12 auto-decisions/.test(M.plainText(l)))
      assert.ok(at > 0, `${w}`)
      for (const l of c.lines.slice(at)) assert.ok(M.width(l) <= w - 4, `${w}: ${M.width(l)} "${M.plainText(l)}"`)
      assert.ok(M.plainText(c.lines[at]).endsWith(`  ${label}`), `${w}: ${M.plainText(c.lines[at])}`)
      const ends = c.lines.filter(l => /^[⇒⚑◇] /.test(M.plainText(l))).map(M.width)
      assert.equal(new Set(ends).size, 1, `${w}: the right edges are aligned: ${ends}`)
    }
    // Q4: a single open auto-decision keeps its own line; the fold starts at two
    const one = M.yourTurnCard({ ...plan, decisions: [plan.decisions[0]] }, tA, 100), oneRows = rowsOf(one)
    assert.ok(oneRows.some(l => /^⇒ T01 · Decision 0: A +overdue$/.test(l))); assert.ok(!oneRows.some(l => /to go over/.test(l)))
    assert.ok(!one.lines.flat().some(m => ['unfold', 'fold', 'doneAll'].includes(m.x?.op)))
    const two = M.yourTurnCard({ ...plan, decisions: plan.decisions.slice(0, 2) }, tA, 100)
    assert.ok(rowsOf(two).some(l => /^⇒ 2 auto-decisions to go over +2 overdue$/.test(l)))
    assert.match(M.plainText(M.yourTurnCard({ ...plan, decisions: [plan.decisions[0], plan.decisions[2], { ...plan.decisions[2], title: 'Other' }] }, tA, 100).lines.find(l => /to go over/.test(M.plainText(l)))), /1 overdue · 2 before phase 3$/)
    // Unfolded: the 17 lines and their pages of 9 are back, [ Fold ] goes back, the keys bear on the page
    const open = M.yourTurnCard(plan, tA, 100, null, { unfolded: true })
    assert.deepEqual(keyed(open), ['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    assert.match(text(open.lines), /^ {2}page 1\/2 {2}\[ Next 8 › \]$/m); assert.ok(!/to go over/.test(text(open.lines)))
    assert.deepEqual(open.lines.flat().filter(m => m.x?.op === 'fold').map(m => [m.t, m.x.hotkey, m.x.bracket]), [['[ Fold ]', null, true]])
    const open2 = M.yourTurnCard(plan, tA, 100, null, { unfolded: true, page: 1 })
    assert.deepEqual(keyed(open2), ['1', '2', '3', '4', '5', '6', '7', '8']); assert.match(text(open2.lines), /^ {2}page 2\/2 {2}\[ ‹ First 9 \]$/m)
    assert.equal(open2.lines.flat().filter(m => m.x?.op === 'fold').length, 1, 'Fold on every page')
    assert.equal(M.yourTurnCard({ ...plan, decisions: [plan.decisions[0]] }, tA, 100, null, { unfolded: true }).lines.flat().filter(m => m.x?.op === 'fold').length, 0, 'nothing to fold under two')
    // The key of the detail card follows the lines shown: the review is line 1 folded and unfolded alike, a decision has its own key only unfolded
    const items = M.yourTurnItems(plan, tA).items, review = items.find(x => x.group === 'review'), dec = items.find(x => x.task === 'T03')
    const keyOf = (it, o) => M.plainText(M.detailCard(plan, tA, 100, it.key, o).title).match(/Detail · (?:(\d) · )?/)[1] ?? null
    assert.equal(keyOf(review, {}), '1'); assert.equal(keyOf(dec, {}), null, 'folded away: no key')
    const lastDec = items.findLast(x => x.task === 'T03')
    assert.equal(keyOf(dec, { unfolded: true }), String(items.indexOf(dec) + 1), 'on page 1')
    assert.equal(keyOf(lastDec, { unfolded: true }), null, 'on page 2, shown on page 1: no key'); assert.equal(keyOf(lastDec, { unfolded: true, page: 1 }), String(items.indexOf(lastDec) - 8))
    // pane() passes the choice on
    assert.equal(text(M.pane(plan, tA, 100).cards.find(c => c.id === 'yourTurn').lines).includes('to go over'), true)
    assert.equal(text(M.pane(plan, tA, 100, { unfolded: true }).cards.find(c => c.id === 'yourTurn').lines).includes('to go over'), false)
    // `/progress text` says the same
    assert.match(M.stateText(plan, tA), /\n⇒ 12 auto-decisions to go over +2 overdue · 10 before phase 3\n {5}\[ Go over with Claude \]/)
  })

  testCase('your turn (0.26.0, Q4): the folded line goes after the last row, on the next page when the rows fill theirs, with the key of its place on that page', () => {
    const tk = (id, phase, status = 'todo') => ({ ...C.tasks[0], id, phase, status, step: null })
    const decisions = [0, 1].map(i => ({ task: 'T03', title: `Decision ${i}`, option: 'A', description: '' }))
    const plan = n => ({ ...C, issues: [], prerequisites: [], runs: C.runs.slice(0, 1), tasks: [tk('T01', 1, 'merged'), tk('T02', 1, 'merged'), tk('T03', 2), tk('T05', 3)], decisions, reviews: Array.from({ length: n }, (_, i) => ({ task: 'T01', phase: 1, text: `review ${i}`, at: null })) })
    const foldOf = card => card.lines.find(l => /^⇒ 2 auto-decisions/.test(M.plainText(l)))
    const keys = card => card.lines.flat().filter(m => m.x?.hotkey).map(m => m.x.hotkey)
    // 9 rows fill page 1: the folded line opens page 2 alone, under the key 1
    const p1 = M.yourTurnCard(plan(9), tA, 100), p2 = M.yourTurnCard(plan(9), tA, 100, null, { page: 1 })
    assert.equal(foldOf(p1), undefined, 'not on page 1'); assert.deepEqual(keys(p1), ['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    assert.match(text(p1.lines), /^ {2}page 1\/2 {2}\[ Next 1 › \]$/m)
    assert.deepEqual(keys(p2), ['1']); assert.equal(foldOf(p2).find(m => m.x).x.hotkey, '1'); assert.equal(foldOf(p2).find(m => m.x).x.op, 'unfold')
    assert.ok(p2.lines.flat().some(m => m.x?.op === 'doneAll'), 'its buttons go with it')
    // 10 rows: page 2 has the tenth row (1), then the folded line (2)
    const q2 = M.yourTurnCard(plan(10), tA, 100, null, { page: 1 })
    assert.equal(foldOf(M.yourTurnCard(plan(10), tA, 100)), undefined)
    assert.deepEqual(keys(q2), ['1', '2']); assert.equal(foldOf(q2).find(m => m.x).x.hotkey, '2')
    // 8 rows: on page 1, after them, under the key 9
    const r1 = M.yourTurnCard(plan(8), tA, 100)
    assert.equal(foldOf(r1).find(m => m.x).x.hotkey, '9'); assert.ok(!text(r1.lines).includes('page 1/'))
  })

  testCase('demo (0.19.0): the frame where run 1 stops has an item for now and items for later', () => {
    const T = Date.parse('2026-10-09T10:00:00Z'), I = D.demoSnapshot(11, T), t = D.frameInstant(11, T) + 500
    const at = M.yourTurnItems(I, t).items.map(x => `${x.task}:${x.moment}`)
    assert.ok(at.includes('T03:now'), at.join(' ')); assert.ok(at.some(m => /:after phase 1$/.test(m)), at.join(' '))
    assert.match(text(M.yourTurnCard(I, t, 100).lines), /^ {2}── later ─+$/m)
    // While the run goes on (frame 10), T03 waits for its stop
    const I10 = D.demoSnapshot(10, T), t10 = D.frameInstant(10, T) + 500
    assert.ok(M.yourTurnItems(I10, t10).items.some(x => x.task === 'T03' && x.moment === 'at run stop'))
    // The legend of these two frames names what they show, checked above
    assert.match(D.legend(10), /T03 "at run stop" under the grey "later" line/)
    assert.match(D.legend(11), /T03 is now "now", the review and the auto-decision stay below "later"/)
  })

  testCase('mark done (0.15.1): d on a review or an auto-decision, the items done leave "Your turn", the notifications by key', () => {
    const items = M.yourTurnItems(B, tA).items
    const review = items.find(it => it.group === 'review'), decision = items.find(it => it.group === 'decision'), settle = items.find(it => it.group === 'settle')
    assert.equal(review.ack, `/orchestre:done plans/demo review ${review.task} ${B.reviews.find(r => r.task === review.task).text}`)
    assert.equal(decision.ack, `/orchestre:done plans/demo decision ${decision.task} ${B.decisions[0].title}`)
    assert.equal(settle.ack, undefined)
    // No Done on an item to settle. An issue (0.21.0): no option (SECRET has none), Other… opens the text field, Ask Claude fills the prompt
    const settleButtons = M.detailCard(B, tA, 100, settle.key, { expanded: true }).lines.flat().filter(m => m.x)
    assert.deepEqual(settleButtons.map(m => [m.t, m.x.op ?? null, m.x.prompt]), [['[ Other… ]', 'other', ''], ['[ Ask Claude ]', null, 'Explain the issue of T02 ("Missing secret") and its options.']])
    // The source plan: "-"
    const source = { ...B, reviews: [{ task: null, phase: null, text: 'README: relire', at: null }] }
    assert.equal(M.yourTurnItems(source, tA).items.find(it => it.group === 'review').ack, '/orchestre:done plans/demo review - README: relire')
    // done in progress.json: neither in the snapshot nor in the list
    const raw = rawFile()
    const marked = { ...raw, reviews: raw.reviews.map((r, i) => (i ? r : { ...r, done: '2026-10-18T10:00:00+02:00' })), auto_decisions: raw.auto_decisions.map(d => ({ ...d, done: '2026-10-18T10:00:00+02:00' })) }
    const before = M.normalize(raw), after = M.normalize(marked)
    assert.deepEqual([after.reviews.length, after.decisions.length], [before.reviews.length - 1, 0])
    // A review done and a new one in the same read: the new one is notified
    const next = { ...after, reviews: [...after.reviews, { task: 'T01', phase: 1, text: 'new one', at: null }] }
    assert.ok(M.changes(before, next).includes('⚑ T01: to review before the PR'), JSON.stringify(M.changes(before, next)))
    assert.deepEqual(M.changes(before, after).filter(m => m.startsWith('⚑')), [])
  })

  testCase('buttons of "Your turn" (0.16.0): ticket and label read, Done, Ticket, Edit text, the field, Undo, the PR draft as task lists', () => {
    const raw = rawFile(), at = '2026-11-02T10:00:00+01:00'
    const R0 = raw.reviews.map(r => r.text)
    const doc = {
      ...raw,
      reviews: raw.reviews.map((r, i) => (i === 0 ? { ...r, done: at } : i === 1 ? { ...r, ticket: at } : { ...r, label: `${r.text} (in GitHub)` })),
      auto_decisions: raw.auto_decisions.map(d => ({ ...d, label: 'Retry threshold: A, kept' })),
    }
    const X = M.normalize(doc)
    // Done and moved to tickets: no longer waiting, kept in "closed"; the label is the text shown, the key does not change
    assert.deepEqual(X.reviews.map(r => [r.text, r.label]), [[R0[2], `${R0[2]} (in GitHub)`]])
    assert.deepEqual(X.closed.map(c => [c.kind, c.task, c.text, c.as]), [['review', 'T01', R0[0], 'done'], ['review', 'T02', R0[1], 'ticket']])
    assert.deepEqual(X.decisions.map(d => d.label), ['Retry threshold: A, kept'])
    const items = M.yourTurnItems(X, tA).items
    const review = items.find(it => it.group === 'review'), decision = items.find(it => it.group === 'decision')
    assert.equal(review.text, `T02 · ${R0[2]} (in GitHub)`)
    assert.deepEqual(review.ref, { kind: 'review', task: 'T02', text: R0[2], shown: `${R0[2]} (in GitHub)`, original: R0[2], edited: true })
    assert.equal(review.key, M.yourTurnItems(B, tA).items.find(it => it.ref?.text === R0[2]).key, 'the same key, edited or not')
    assert.deepEqual([decision.ref.text, decision.ref.shown, decision.ref.original, decision.toTicket], ['Retry threshold', 'Retry threshold: A, kept', 'Retry threshold: A (cap at 30 s)', '/orchestre:done plans/demo ticket decision T01 Retry threshold'])
    assert.match(text(M.yourTurnCard(X, tA, 100).lines), new RegExp(`^⚑ T02 · ${R0[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(in GitHub\\) {2}✎ edited +before the PR$`, 'm'))
    assert.equal(counters(M.yourTurnCard(X, tA, 100)), '1 review · 1 auto-decision · 1 moved to tickets')
    // The detail card of an edited item: its original text under it
    const d = M.detailCard(X, tA, 100, review.key, { expanded: true })
    assert.match(text(d.lines), new RegExp(`^ {2}original: ${R0[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
    // While the text is edited: a field with what is typed so far, Save and Cancel, the note on HANDOFF.md
    const e = M.detailCard(X, tA, 100, review.key, { editing: true, draft: 'new text' })
    const field = e.lines.flat().find(m => m.in)
    assert.deepEqual(field.in, { key: 'detail-input', value: 'new text', submitLabel: 'save' })
    assert.deepEqual(e.lines.flat().filter(m => m.x).map(m => [m.t, m.x.op]), [['[ Save ]', 'save'], ['[ Cancel ]', 'cancel']])
    assert.match(text(e.lines), /HANDOFF\.md keeps the original text/)
    assert.equal(M.detailCard(X, tA, 100, review.key, { editing: true }).lines.flat().find(m => m.in).in.value, `${R0[2]} (in GitHub)`, 'without a draft: the text shown')
    // Narrow: the buttons over two lines, none wider than the card
    const narrow = M.detailCard(X, tA, 44, review.key, { expanded: true })
    const rows = narrow.lines.filter(l => l.some(m => m.x))
    assert.ok(rows.length >= 2, `${rows.length} lines of buttons`)
    for (const l of narrow.lines) assert.ok(M.width(l) <= 40, M.plainText(l))
    assert.deepEqual(M.buttonLines([{ t: '[ a ]' }, { t: '[ bb ]' }, { t: '[ c ]' }], 13).map(M.plainText), ['[ a ]  [ bb ]', '[ c ]'])
    // The last action and its Undo; nothing left: the card stays, in green, for Undo
    const last = { text: 'T01 · review done', kind: /** @type {const} */ ('done') }
    const withLast = M.yourTurnCard(X, tA, 100, null, { last })
    assert.match(text(withLast.lines), /^ {2}last: T01 · review done {2}\[ Undo \]$/m)
    assert.deepEqual(withLast.lines.flat().filter(m => m.x?.op === 'undo').map(m => [m.x.hotkey, m.x.bracket]), [[null, true]])
    const empty = { ...A, reviews: [], decisions: [] }
    assert.equal(M.yourTurnCard(empty, tA, 100), null)
    const only = M.yourTurnCard(empty, tA, 100, null, { last })
    assert.deepEqual([M.plainText(only.title), only.color], ['✓ Nothing left to review', 'success'])
    assert.deepEqual(M.pane(empty, tA, 100, { last }).cards.map(c => c.id), ['yourTurn', 'run', 'tasks', 'log'])
    // The PR draft: task lists, done ticked, the label as text, the tickets moved named before those of HANDOFF.md
    const pr = M.prText({ ...X, tickets: 2 }, tA)
    assert.match(pr, new RegExp(`^- \\[ \\] T02: ${R0[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(in GitHub\\)$`, 'm'))
    assert.match(pr, new RegExp(`^- \\[x\\] T01: ${R0[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
    assert.match(pr, /^- \[ \] T01, Retry threshold: A, kept$/m)
    assert.match(pr, new RegExp(`\\nTickets to open after the PR:\\n- T02: ${R0[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n- and 2 "ticket" entries of HANDOFF\\.md\\.\\n$`))
    assert.doesNotMatch(pr, new RegExp(`\\[.\\] T02: ${R0[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), 'a ticket is not to review')
    // A review open again by Undo is not a new review
    const reopened = M.normalize({ ...doc, reviews: doc.reviews.map((r, i) => (i === 0 ? { ...r, done: undefined } : r)) })
    assert.deepEqual(M.changes(X, reopened).filter(m => m.startsWith('⚑')), [])
  })

  testCase('plan closed (0.16.1): no banner nor status line, its card instead of "Your turn", Reopen and the PR draft', () => {
    const raw = rawFile(), closedAt = '2026-11-02T12:00:00+01:00'
    const X = M.normalize({ ...raw, closed: closedAt })
    assert.equal(X.planClosed, Date.parse(closedAt)); assert.equal(M.normalize(raw).planClosed, null)
    assert.equal(M.banner(H, tE, 140) != null, true); assert.equal(M.banner(X, tE, 140), null, 'no banner')
    assert.equal(M.statusLine(X, tE), null, 'no status line, even with reviews left open')
    const p = M.pane(X, tE, 100, { selected: M.yourTurnItems(X, tE).items[0]?.key ?? null })
    assert.deepEqual(p.cards.map(c => c.id), ['closed', 'run', 'tasks', 'log']); assert.equal(p.selection, null)
    assert.match(M.plainText(p.header[0]), /^ORCHESTRE · DEMO · PLAN CLOSED$/)
    const c = p.cards[0]
    assert.deepEqual([M.plainText(c.title), c.color], ['✓ Plan closed', 'success'])
    const t = text(c.lines)
    assert.match(t, /^Nothing shows for this plan any more, now or in later sessions, until a run starts on it\.$/m)
    assert.match(t, new RegExp(`^${X.reviews.length + X.decisions.length} items of "Your turn" left open: in the PR draft\\.$`, 'm'))
    assert.match(t, /^\[ PR draft in the prompt \] {2}\[ Reopen \]$/m)
    assert.match(t, /The pane closes at your next prompt; \/progress plans\/demo shows the plan again\.$/)
    assert.deepEqual(c.lines.flat().filter(m => m.x).map(m => m.x.op ?? 'prompt'), ['prompt', 'reopenPlan'])
    for (const l of c.lines) assert.ok(M.width(l) <= 96, M.plainText(l))
    assert.equal(M.runCard(X, tE, 100, false).lines.flat().filter(m => m.x?.op === 'closePlan').length, 0, 'no Close on a closed plan')
    assert.match(M.stateText(X, tE), /^demo: plan closed\n/)
    // Nothing left open: no line on it
    assert.doesNotMatch(text(M.closedCard({ ...X, reviews: [], decisions: [] }, tE, 100).lines), /left open/)
  })

  testCase('wrap: words over lines of n characters at most, a word too long cut', () => {
    assert.deepEqual(M.wrap('aa bb cc', 5), ['aa bb', 'cc'])
    assert.deepEqual(M.wrap('  aa   bb  ', 10), ['aa bb'])
    assert.deepEqual(M.wrap('abcdefgh ij', 3), ['abc', 'def', 'gh', 'ij'])
    assert.deepEqual(M.wrap('é·ü ab', 4), ['é·ü', 'ab'])
    assert.deepEqual(M.wrap('', 4), [''])
  })

  testCase('formatting: durations, ages, bar, cut', () => {
    assert.deepEqual([M.duration(45000), M.duration(18 * 60000), M.duration(72 * 60000), M.duration(null)], ['45 s', '18 min', '1 h 12', '—'])
    assert.deepEqual([M.chrono(42000), M.chrono(725000), M.chrono(3723000), M.chrono(null)], ['0:42', '12:05', '1:02:03', '—'])
    assert.equal(M.age(0, 3 * 86400000), '3 d'); assert.equal(M.bar(1, 4, 8), '██░░░░░░'); assert.equal(M.cut('abcdef', 4), 'abc…')
  })

  testCase('demo (tests/demo-progress.mjs): two runs played by the real progress.mjs, without a pause outside a terminal', () => {
    const r = spawnSync(process.execPath, [resolve('tests/demo-progress.mjs'), join(repoRoot, 'demo'), '--frame', '0'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    assert.equal(r.status, 0, r.stderr)
    assert.doesNotMatch(r.stdout, /^ 1\. .*\n +banner .*\n +notification/m, 'first progress.json: nothing to notify')
    for (const expected of ['notification Run 2 started: phase 1, mode auto', 'notification ⚑ T03 waits for a human', 'notification Run stopped: T03, Test SMTP key', 'notification Phase 1 finished', 'notification Run 2 (phases 1 to 2): finished']) assert.ok(r.stdout.includes(expected), expected)
    assert.match(r.stdout, /^17\. .*\n +banner +▶ demo {2}●◉ /m)
    const Z = M.normalize(JSON.parse(readFileSync(join(repoRoot, 'demo', 'plans', 'demo', 'progress.json'), 'utf8')))
    assert.deepEqual([Z.runs.length, Z.run.status, Z.tasks.filter(t => t.status === 'merged').length, Z.reviews.length, Z.decisions.length], [2, 'finished', 5, 3, 2])
    const already = spawnSync(process.execPath, [resolve('tests/demo-progress.mjs'), join(repoRoot, 'demo')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    assert.equal(already.status, 1, 'existing folder refused'); assert.match(already.stderr, /already exists/)
    const usage = spawnSync(process.execPath, [resolve('tests/demo-progress.mjs'), join(repoRoot, 'other'), '--frame', 'x'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    assert.equal(usage.status, 2, 'invalid --frame refused'); assert.match(usage.stderr, /^usage: /)
    scriptNotifications = [...r.stdout.matchAll(/^ +notification (.*)$/gm)].map(x => x[1])
  })

  testCase('/progress demo: each frame follows the schema of the contract, and gives the same notifications as the real progress.mjs', () => {
    const T = Date.parse('2026-10-09T10:00:00Z')
    for (let k = 0; k < D.FRAME_COUNT; k++) {
      const f = join(repoRoot, `demo-${k}.json`)
      assert.equal(D.demoDoc(k, T).format, 'orchestre-progress/4', 'in the format progress.mjs writes')
      writeFileSync(f, JSON.stringify(D.demoDoc(k, T)))
      const v = spawnSync(process.execPath, [PROGRESS, 'validate', '--file', f], { encoding: 'utf8' })
      assert.equal(v.status, 0, `frame ${k}: ${v.stderr}`)
    }
    /** @type {string[]} */
    const notifications = []
    let before = null
    for (let k = 0; k < D.FRAME_COUNT; k++) { const after = D.demoSnapshot(k, T); notifications.push(...M.changes(before, after)); before = after }
    assert.ok(scriptNotifications.length >= 8, scriptNotifications.join(' | '))
    assert.deepEqual(notifications, scriptNotifications, 'same notifications as tests/demo-progress.mjs, played by the real progress.mjs')
    // Same log, entry for entry, except the build of the first progress.json
    const real = JSON.parse(readFileSync(join(repoRoot, 'demo', 'plans', 'demo', 'progress.json'), 'utf8')).log.filter(j => !/^progress\.json rebuilt/.test(j.text))
    assert.deepEqual(D.demoDoc(D.FRAME_COUNT - 1, T).log.map(j => `${j.kind} | ${j.text}`), real.map(j => `${j.kind} | ${j.text}`))
    assert.deepEqual([before.runs.length, before.run.status, before.tasks.filter(t => t.status === 'merged').length, before.reviews.length, before.decisions.length], [2, 'finished', 5, 3, 2])
    // The banner says it is a demo
    const b = M.banner(D.demoSnapshot(3, T), D.frameInstant(3, T), 140)
    assert.match(M.plainText(b), /^▶ {2}DEMO {2}showcase-site {2}◉○ /); assert.ok(b.some(m => m.t === ' DEMO ' && m.f === 'merged'))
    assert.equal(M.normalize(D.demoDoc(3, T)).demo, false, 'a real progress.json is never a demo')
    // The time: one frame every 3 s, a pause of 12 s when run 1 stops, then a minute before going back to the real progress
    assert.deepEqual([D.frameAt(T - 1, T), D.frameAt(T, T), D.frameAt(T + 2999, T), D.frameAt(T + 3000, T)], [-1, 0, 0, 1])
    assert.equal(D.frameInstant(12, T) - D.frameInstant(11, T), 4 * D.DEMO_FRAME_MS)
    assert.equal(D.demoEnd(T), D.frameInstant(D.FRAME_COUNT - 1, T) + 60000, 'the real progress comes back a minute after the last frame')
    assert.equal(D.frameAt(D.demoEnd(T), T), D.FRAME_COUNT - 1)
  })

  testCase('T07B: merged reviews close together, the status line counts the `now` items, the detail card agrees with its label', () => {
    // D5: three reviews of T01, two of them quoting the same passage, one with a different text; one of the source plan
    const R = (task, text) => ({ task, phase: task ? 1 : null, text, at: null })
    const dup = { ...C, reviews: [R('T01', 'Fix `a.js` once'), R('T01', 'Also `a.js` twice'), R('T01', 'Other `b.js`'), R('T02', 'Fix `a.js` once'), R(null, 'no passage'), R(null, 'no passage')] }
    const ref = it => it.ref
    const reviewsOf = I => M.yourTurnItems(I, tA).items.filter(x => x.group === 'review')
    assert.deepEqual(reviewsOf(dup).map(x => [x.task, ref(x).text]), [['T01', 'Fix `a.js` once'], ['T01', 'Other `b.js`'], ['T02', 'Fix `a.js` once'], ['source plan', 'no passage'], ['source plan', 'no passage']])
    // every review the item stands for, each with its original text (progress.mjs ack matches by kind, task and text)
    assert.deepEqual(M.mergedTexts(dup, ref(reviewsOf(dup)[0])), ['Fix `a.js` once', 'Also `a.js` twice'], 'both texts of the merged item')
    assert.deepEqual(M.mergedTexts(dup, ref(reviewsOf(dup)[1])), ['Other `b.js`'], 'alone')
    assert.deepEqual(M.mergedTexts(dup, ref(reviewsOf(dup)[2])), ['Fix `a.js` once'], 'same passage on another task: not merged')
    assert.deepEqual(M.mergedTexts(dup, ref(reviewsOf(dup)[3])), ['no passage'], 'no passage: never merged')
    assert.deepEqual(M.mergedTexts(dup, { kind: 'decision', task: 'T01', text: 'Fix `a.js` once' }), ['Fix `a.js` once'], 'a decision stands alone')
    // the status line: reviews after the D5 merge, `⚠` the `now` items, the same figure as the header badge and the banner
    const urgent = I => M.yourTurnItems(I, tA).urgent
    assert.equal(M.statusLine(dup, tA), `orchestre ■ 1/4 · ⚑ 5${urgent(dup) ? ` · ⚠ ${urgent(dup)}` : ''}`)
    assert.equal(M.statusLine(B, tA), 'orchestre ■ 1/4 · ⚑ 3', 'fixture B, run in progress: T02 waits with an open issue, so no ⚠')
    assert.equal(urgent(B), 0)
    assert.equal(M.statusLine(C, tA), 'orchestre ■ 1/4 · ⚑ 3 · ⚠ 1', 'fixture C, run stopped: the same issue is now')
    const E = { id: 'E1', type: 'environment', text: 'Docker', blocks: ['T02'] }
    assert.equal(M.statusLine({ ...B, prerequisites: [E] }, tA), 'orchestre ■ 1/4 · ⚑ 3 · ⚠ 1', 'a `now` prerequisite counts, as in the badge')
    const hdr = I => (/(\d+) YOUR TURN/.exec(M.plainText(M.pane(I, tA, 100).header[0])) ?? [])[1]
    for (const I of [B, C, { ...B, prerequisites: [E] }]) assert.equal(String(urgent(I) || ''), hdr(I) ?? '', 'status line, badge and banner: one count')
    // the detail card: its `when` is the label, written out; its `where` never says "once the run stops" for a `now` item
    const label = m => m.charAt(0).toUpperCase() + m.slice(1)
    const D1 = { id: 'D1', type: 'decision', text: 'Pick', blocks: ['T02'] }, D9 = { id: 'D9', type: 'decision', text: 'Name', blocks: ['T04'] }, H9 = { id: 'H9', type: 'manual', text: 'Old', blocks: [] }
    const waiting = I => ({ ...I, issues: [], lint: { ok: false, errors: 1 }, prerequisites: [E, D1, D9, H9], tasks: I.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'blocked' } : t)) })
    const sets = { live: { ...waiting(B), issues: B.issues }, liveNoIssue: waiting(B), stopped: waiting(C), stoppedIssue: C, noRun: { ...waiting(C), runs: [], run: null } }
    for (const [name, I] of Object.entries(sets)) {
      for (const it of M.yourTurnItems(I, tA).items) {
        const d = M.detailCard(I, tA, 100, it.key, { expanded: true }).lines.map(M.plainText)
        assert.equal(d[0], `when     ${label(it.moment)}`, `${name}: ${it.task} ${it.moment}`)
        if (it.moment === 'now') assert.ok(!/once the run stops/.test(d.find(l => l.startsWith('where')) ?? ''), `${name}: ${it.task} is now, its where does not wait for a stop`)
      }
    }
    const whenOf = (I, task, group = 'settle') => M.yourTurnItems(I, tA).items.find(x => x.task === task && x.group === group).when
    assert.deepEqual([whenOf(sets.live, 'T02'), whenOf(sets.live, 'D1'), whenOf(sets.live, 'plan-lint'), whenOf(sets.live, 'E1')], ['At run stop', 'At run stop', 'At run stop', 'Now'], 'an issue, a decision and plan-lint labelled at run stop do not say Now; a prerequisite labelled now does not say Before the next run')
    assert.equal(whenOf(sets.live, 'H9'), 'Before the next run'); assert.equal(whenOf(sets.noRun, 'H9'), 'Before the first run'); assert.equal(whenOf(sets.live, 'D9'), 'Before phase 2')
    assert.equal(whenOf(dup, 'source plan', 'review'), 'Before the PR'); assert.equal(whenOf(dup, 'T01', 'review'), 'After phase 1')
    // a waiting task during a run, `now` (row 17): its where does not say "once the run stops"
    const w = M.yourTurnItems(sets.liveNoIssue, tA).items.find(x => x.task === 'T02' && x.group === 'settle')
    assert.deepEqual([w.moment, /once the run stops/.test(w.where)], ['now', false])
    const nr = M.yourTurnItems({ ...sets.liveNoIssue, tasks: sets.liveNoIssue.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'needs-human' } : t)) }, tA).items.find(x => x.task === 'T02' && x.group === 'settle')
    assert.deepEqual([nr.moment, /once the run stops/.test(nr.where)], ['now', false])
  })

  // ── Answering an issue from the pane (0.21.0, T25) ──
  // rawC: run 1 stopped (awaiting-ruling), T01 merged, T02 needs-human, T03 and T04 to do. The issues are those of T01, which
  // waits for no one: each one is an item of its own
  const opt = (id, o = {}) => ({ id, description: `Option ${id} of the issue`, impact: '', recommended: false, valid: true, invalid_reason: null, effect: '', amends: [], ...o })
  const OPTIONS = [opt('A', { recommended: true, effect: 'amends T03, T04', amends: ['T03', 'T04'] }), opt('B'), opt('C', { valid: false, invalid_reason: 'plan-lint: T09 overlaps T03' })]
  const issueOf = (id, o = {}) => ({ id, run: 1, task: 'T01', title: `Issue ${id}`, context: '', human: false, role: 'open', status: 'open', chosen_option: null, options: OPTIONS, ...o })
  const lastRun = rawC.runs.at(-1)
  const withRun = (doc, status) => ({ ...doc, runs: [...doc.runs.slice(0, -1), { ...lastRun, status, end: status === 'in-progress' ? null : lastRun.end }] })
  const registerOf = (...ids) => ({ format: 'orchestre-issues/1', issues: ids.map(id => ({ id, status: 'open', ruling: null })) })
  const itemOf = (I, id) => M.yourTurnItems(I, tA).items.find(x => x.issue?.id === id)
  const cardOf = (I, id, o) => M.detailCard(I, tA, 100, itemOf(I, id).key, { expanded: true, ...o })
  const buttonsOf = card => card.lines.flat().filter(m => m.x && m.x.op !== 'less').map(m => [m.t, m.x.op ?? null, m.x.issue ?? null, m.x.option ?? null])

  testCase('answer an issue (0.21.0): its options, the effect of the recommended one, the buttons; an option the dry run refuses in grey with its reason; Decide later only when it holds a task', () => {
    const doc = { ...rawC, issues: [issueOf('T01-1')], pending_rulings: [] }
    const I = M.normalize(doc, registerOf('T01-1'))
    assert.deepEqual(I.issues[0].options.map(o => [o.id, o.recommended, o.valid]), [['A', true, true], ['B', false, true], ['C', false, false]])
    const d = cardOf(I, 'T01-1'), L = d.lines.map(M.plainText)
    for (const l of d.lines) assert.ok(M.width(l) <= 96, M.plainText(l))
    assert.equal(M.plainText(d.title), '▸ Detail · 2 · T01 · issue to settle')
    assert.deepEqual(L.slice(0, 6), ['when     Now', '', 'where    Here: applied when the next run starts', '', '─'.repeat(96), 'Issue T01-1'])
    const at = re => L.findIndex(l => re.test(l))
    // The effect of the recommended option, in grey under the title; the options; C refused: grey, its reason under it
    const effect = at(/^ {2}recommended option: amends T03, T04$/)
    assert.ok(effect === 6 && d.lines[effect].every(m => m.d), L.join('\n'))
    assert.deepEqual(L.slice(7, 11), ['  A  Option A of the issue  recommended', '  B  Option B of the issue', '  C  Option C of the issue', '      plan-lint: T09 overlaps T03'])
    assert.deepEqual(d.lines[7].map(m => [m.t.trim(), m.c ?? null]).at(-1), ['recommended', 'success'])
    assert.ok(d.lines[7].every(m => !m.d) && d.lines[9].every(m => m.d) && d.lines[10].every(m => m.d), 'A in normal weight, C and its reason in grey')
    // The buttons: the valid options, Other…, Ask Claude; no Decide later (it holds no task); C has none
    assert.deepEqual(buttonsOf(d), [['[ A · recommended ]', 'rule', 'T01-1', 'A'], ['[ B ]', 'rule', 'T01-1', 'B'], ['[ Other… ]', 'other', 'T01-1', null], ['[ Ask Claude ]', null, null, null]])
    assert.ok(L.includes('[ A · recommended ]  [ B ]  [ Other… ]  [ Ask Claude ]'), L.join('\n'))
    assert.equal(L.at(-1), 'A, B: recorded at once, applied before the next task starts. Ask Claude: fills the prompt.')
    // Ask Claude fills the prompt and writes nothing: no op, its prompt
    const ask = d.lines.flat().find(m => m.t === '[ Ask Claude ]').x
    assert.deepEqual([ask.op, ask.prompt, ask.bracket], [undefined, 'Explain the issue of T01 ("Issue T01-1") and its options.', true])
    // It holds T03: Decide later, release
    const held = M.normalize({ ...doc, issues: [issueOf('T01-1', { holds: ['T03'] })] }, registerOf('T01-1'))
    assert.deepEqual(buttonsOf(cardOf(held, 'T01-1')).at(-1), ['[ Decide later ]', 'release', 'T01-1', null])
    assert.ok(M.detailCard(held, tA, 100, itemOf(held, 'T01-1').key).lines.map(M.plainText).includes('[ A · recommended ]  [ B ]  [ Other… ]  [ Ask Claude ]  [ Decide later ]'))
    // Released (holds emptied by release): no Decide later
    const released = M.normalize({ ...doc, issues: [issueOf('T01-1', { holds: [], released: rawC.updated })] }, registerOf('T01-1'))
    assert.ok(!buttonsOf(cardOf(released, 'T01-1')).some(b => b[1] === 'release'))
    // A dry run not done yet (valid null) on an issue with an entry: rule takes it, a button
    const pendingDry = M.normalize({ ...doc, issues: [issueOf('T01-1', { options: [opt('A', { valid: null })] })] }, registerOf('T01-1'))
    assert.deepEqual(buttonsOf(cardOf(pendingDry, 'T01-1'))[0], ['[ A ]', 'rule', 'T01-1', 'A'])
  })

  testCase('answer an issue (0.21.0): inherited from /3, or without an entry in ISSUES.json, its options are grey with their reason and without a button; only Other… answers it, a free ruling in the field of Edit text', () => {
    // /3: the options of an inherited issue, valid false with the reason of convertV3
    const doc3 = { ...rawC, format: 'orchestre-progress/3', issues: [{ ...issueOf('T01-1'), id: undefined }].map(({ id, ...p }) => p), pending_rulings: undefined }
    const three = M.normalize(doc3, registerOf())
    assert.equal(three.issues[0].withoutActions, true)
    let d = cardOf(three, 'T01-1'), L = d.lines.map(M.plainText)
    assert.deepEqual(buttonsOf(d), [['[ Other… ]', 'other', 'T01-1', null], ['[ Ask Claude ]', null, null, null]])
    assert.deepEqual([L[6], d.lines[6].every(m => m.d), d.lines[7].every(m => m.d)], ['  A  Option A of the issue', true, true], 'grey, its reason under it')
    assert.ok(L.join('\n').replace(/\n {6}/g, ' ').includes(INHERITED), L.join('\n'))
    assert.ok(!L.some(l => /recommended option:/.test(l)), 'no option it can record: no effect')
    assert.equal(L.at(-1), 'Other…: recorded at once, applied before the next task starts. Ask Claude: fills the prompt.')
    // /4, no entry in ISSUES.json (a stop issue raised by run-end before 0.21.0, valid null): the reason apply gives
    const doc = { ...rawC, issues: [issueOf('T01-1', { options: [opt('A', { valid: null, recommended: true, effect: 'amends T03' }), opt('B', { valid: null })] })], pending_rulings: [] }
    const none = M.normalize(doc, registerOf('T09-1'))
    assert.equal(none.issues[0].entry, false)
    d = cardOf(none, 'T01-1'); L = d.lines.map(M.plainText)
    assert.deepEqual(buttonsOf(d), [['[ Other… ]', 'other', 'T01-1', null], ['[ Ask Claude ]', null, null, null]])
    assert.ok(L.includes('      no entry in ISSUES.json: the actions of option A are unknown; answer with a text'), L.join('\n'))
    assert.ok(L.includes('      no entry in ISSUES.json: the actions of option B are unknown; answer with a text'), L.join('\n'))
    assert.deepEqual(M.acceptable(none), [], 'no recommended option it can record')
    // The reason is the one progress.mjs apply gives (same template, same register name)
    const src = readFileSync(PROGRESS, 'utf8')
    assert.ok(src.includes("export const REGISTER = 'ISSUES.json'") && src.includes('reject(`no entry in ${REGISTER}: the actions of option ${r.option} are unknown; answer with a text`)'), 'apply says the same')
    assert.equal(M.noEntry('A'), 'no entry in ISSUES.json: the actions of option A are unknown; answer with a text')
    // RAISED (0.21.0, run-end): valid false with its reason, as any option refused
    const raised = M.normalize({ ...doc, issues: [issueOf('T01-1', { options: [opt('A', { valid: false, invalid_reason: 'raised without its actions (its close was not written): settle it with a free answer' })] })] }, registerOf())
    assert.ok(cardOf(raised, 'T01-1').lines.map(M.plainText).includes('      raised without its actions (its close was not written): settle it with a free answer'))
    // The register not read (a snapshot of the demo, by hand): nothing said of it, the options as their dry run says
    assert.equal(M.normalize(doc).issues[0].entry, undefined)
    assert.deepEqual(buttonsOf(cardOf(M.normalize(doc), 'T01-1')).map(b => b[0]).slice(0, 2), ['[ A · recommended ]', '[ B ]'])
    // Other…: the text field of Edit text, empty; Save records a free ruling on the issue
    d = cardOf(none, 'T01-1', { editing: true })
    const field = d.lines.flat().find(m => m.in)
    assert.deepEqual([field.in.key, field.in.value], ['detail-input', ''])
    assert.deepEqual(buttonsOf(d), [['[ Save ]', 'save', 'T01-1', null], ['[ Cancel ]', 'cancel', null, null]])
    assert.equal(M.plainText(d.lines.at(-1)), 'Save records your answer as a free ruling, applied before the next task starts.')
    assert.equal(M.plainText(M.detailCard(none, tA, 100, itemOf(none, 'T01-1').key, { editing: true, draft: 'Keep it' }).lines[0]), 'Text Keep it')
  })

  testCase('answer an issue (0.21.0): during a run, an issue that has options is now, answered here; one without options waits for the run to stop (D2)', () => {
    const doc = { ...rawC, issues: [issueOf('T01-1'), issueOf('T01-2', { options: [] })], pending_rulings: [] }
    const live = M.normalize(withRun(doc, 'in-progress'), registerOf('T01-1', 'T01-2'))
    const stopped = M.normalize(doc, registerOf('T01-1', 'T01-2'))
    assert.deepEqual([itemOf(live, 'T01-1').moment, itemOf(live, 'T01-1').where], ['now', 'Here, while the run goes on (nothing is sent to the chat)'])
    assert.deepEqual([itemOf(live, 'T01-2').moment, itemOf(live, 'T01-2').where], ['at run stop', 'This session, once the run stops'])
    assert.deepEqual([itemOf(stopped, 'T01-1').moment, itemOf(stopped, 'T01-1').where, itemOf(stopped, 'T01-2').moment, itemOf(stopped, 'T01-2').where], ['now', 'Here: applied when the next run starts', 'now', 'Here: applied when the next run starts'])
    // It counts in the title, the badge and the banner: the card is not quiet
    const card = M.yourTurnCard(live, tA, 100)
    assert.equal(M.plainText(card.title), '⚠ Your turn')
    assert.ok(card.urgent >= 1)
    // On a waiting task (T02, needs-human) the issue decides: with options now, without at run stop
    const onT02 = o => M.yourTurnItems(M.normalize(withRun({ ...doc, issues: [issueOf('T02-1', { task: 'T02', human: true, ...o })] }, 'in-progress'), registerOf('T02-1')), tA).items.find(x => x.task === 'T02')
    assert.deepEqual([onT02({}).moment, onT02({}).kind, onT02({}).issue.id], ['now', 'waits for you', 'T02-1'])
    assert.equal(onT02({ options: [] }).moment, 'at run stop')
    // A blocked or failed task, a needs-human task with no issue, during a run: now, and a where that is true during a run (T07 review)
    for (const [status, where] of [['blocked', 'This session: ask the pilot, the run goes on meanwhile'], ['failed', 'This session: ask the pilot, the run goes on meanwhile'], ['needs-human', 'This session: do what it waits for, then resume the run with the others']]) {
      const I = M.normalize(withRun({ ...doc, issues: [], tasks: rawC.tasks.map(t => (t.id === 'T02' ? { ...t, status } : t)) }, 'in-progress'))
      const it = M.yourTurnItems(I, tA).items.find(x => x.task === 'T02')
      assert.deepEqual([it.moment, it.where, M.plainText(M.detailCard(I, tA, 100, it.key, { expanded: true }).lines[2])], ['now', where, `where    ${where}`], status)
    }
  })

  testCase('answer an issue (0.21.0): the last line, recorded with Undo from pendingRulings, then applied once the issue is settled (never ruling.commit); Accept the N recommended', () => {
    const at = rawC.updated
    const doc = { ...rawC, issues: [issueOf('T01-1'), issueOf('T01-2')], pending_rulings: [] }
    const lastOf = (I, last) => { const c = M.yourTurnCard(I, tA, 100, null, { last }); return c ? c.lines.filter(l => M.plainText(l).startsWith('  last: ')) : [] }
    // Recorded: T01-1 is out of issues, its ruling in pendingRulings gives the issue and the option (B there, whatever the pane kept)
    const last = { text: 'T01-1 · option A recorded', kind: 'rule', rulings: [{ issue: 'T01-1', option: 'A' }] }
    const recorded = M.normalize({ ...doc, pending_rulings: [{ issue: 'T01-1', option: 'B', text: null, at }] }, registerOf('T01-1', 'T01-2'))
    assert.deepEqual(recorded.issues.map(p => p.id), ['T01-2'], 'the issue left the list')
    let l = lastOf(recorded, last)
    assert.deepEqual(l.map(M.plainText), ['  last: T01-1 · option B recorded  [ Undo ]'])
    assert.equal(l[0].at(-1).x.op, 'undo')
    // Applied: the ruling left pendingRulings, the copy in progress.json is settled; ISSUES.json gives ruling.commit null
    const settledReg = { format: 'orchestre-issues/1', issues: [{ id: 'T01-1', status: 'settled', ruling: { option: 'A', text: null, author: 'user', at, commit: null } }, { id: 'T01-2', status: 'open', ruling: null }] }
    const applied = M.normalize({ ...doc, issues: [issueOf('T01-1', { status: 'settled', chosen_option: 'A' }), issueOf('T01-2')] }, settledReg)
    assert.deepEqual(applied.settledIssues, ['T01-1'])
    l = lastOf(applied, last)
    assert.deepEqual(l.map(M.plainText), ['  last: T01-1 · option A applied'])
    assert.ok(!l[0].some(m => m.x), 'no Undo once applied')
    // The copy of progress.json alone (no register) says it too; settled only in ISSUES.json (dropped) too
    assert.deepEqual(lastOf(M.normalize({ ...doc, issues: [issueOf('T01-1', { status: 'settled' }), issueOf('T01-2')] }), last).map(M.plainText), ['  last: T01-1 · option A applied'])
    assert.deepEqual(lastOf(M.normalize(doc, { format: 'orchestre-issues/1', issues: [{ id: 'T01-1', status: 'dropped', ruling: null }] }), last).map(M.plainText), ['  last: T01-1 · option A applied'])
    // Withdrawn elsewhere (unrule), or refused by apply (open again): no line
    assert.deepEqual(lastOf(M.normalize(doc, registerOf('T01-1', 'T01-2')), last), [])
    // A free answer
    const free = M.normalize({ ...doc, pending_rulings: [{ issue: 'T01-2', option: null, text: 'Keep it', at }] }, registerOf('T01-1', 'T01-2'))
    assert.deepEqual(lastOf(free, { text: '', kind: 'rule', rulings: [{ issue: 'T01-2', option: null }] }).map(M.plainText), ['  last: T01-2 · free answer recorded  [ Undo ]'])
    // Accept the N recommended: from two open issues with a recommended option the pane can record, before the page line
    const both = M.normalize(doc, registerOf('T01-1', 'T01-2'))
    const card = M.yourTurnCard(both, tA, 100), C2 = card.lines.map(M.plainText)
    const accept = card.lines.flat().find(m => m.x?.op === 'acceptAll')
    assert.deepEqual([accept.t, accept.x.rulings, accept.x.bracket], ['[ Accept the 2 recommended ]', [{ issue: 'T01-1', option: 'A' }, { issue: 'T01-2', option: 'A' }], true])
    assert.ok(C2.includes('  [ Accept the 2 recommended ]'), C2.join('\n'))
    const many = M.normalize({ ...doc, issues: [...doc.issues, ...Array.from({ length: 9 }, (_, i) => issueOf(`T01-${i + 3}`, { options: [] }))] }, registerOf('T01-1', 'T01-2'))
    const ML = M.yourTurnCard(many, tA, 100).lines.map(M.plainText)
    assert.ok(ML.findIndex(x => x.includes('Accept the 2 recommended')) === ML.findIndex(x => /^ {2}page 1\/2/.test(x)) - 1, 'right before the page line')
    // One alone, or a recommended option refused: no button
    for (const I of [M.normalize({ ...doc, issues: [issueOf('T01-1')] }, registerOf('T01-1')), M.normalize({ ...doc, issues: [issueOf('T01-1'), issueOf('T01-2', { options: [opt('A', { recommended: true, valid: false, invalid_reason: 'x' })] })] }, registerOf('T01-1', 'T01-2'))]) {
      assert.ok(!M.yourTurnCard(I, tA, 100).lines.flat().some(m => m.x?.op === 'acceptAll'))
    }
    // Its last line: N recommended options recorded, with Undo; applied once both are settled
    const bulk = { text: '2 recommended options recorded', kind: 'rule', bulk: true, rulings: [{ issue: 'T01-1', option: 'A' }, { issue: 'T01-2', option: 'A' }] }
    const twoPending = M.normalize({ ...doc, pending_rulings: ['T01-1', 'T01-2'].map(issue => ({ issue, option: 'A', text: null, at })) }, registerOf('T01-1', 'T01-2'))
    assert.deepEqual(lastOf(twoPending, bulk).map(M.plainText), ['  last: 2 recommended options recorded  [ Undo ]'])
    assert.equal(M.yourTurnCard(twoPending, tA, 100, null, { last: bulk }).lines.flat().filter(m => m.x?.op === 'acceptAll').length, 0, 'both recorded: no button any more')
    const twoApplied = M.normalize({ ...doc, issues: doc.issues.map(p => ({ ...p, status: 'settled' })) })
    assert.deepEqual(lastOf(twoApplied, bulk).map(M.plainText), ['  last: 2 recommended options applied'])
  })

  testCase('[ ✓ I did it ] (0.21.0): on a manual action or an environment, not on a decision; the last line with Undo while apply has not written it', () => {
    const PRE = [{ id: 'H1', type: 'manual', status: 'open', text: 'API token', evidence: '—', how: [], blocks: ['T04'] }, { id: 'E1', type: 'environment', status: 'open', text: 'Docker', evidence: '—', how: [], blocks: ['T02'] }, { id: 'D5', type: 'decision', status: 'open', text: 'Pick', evidence: '—', how: [], blocks: ['T04'] }]
    const doc = { ...rawC, issues: [], prerequisites: PRE, pending_done: [] }
    const I = M.normalize(doc)
    const card = id => M.detailCard(I, tA, 100, M.yourTurnItems(I, tA).items.find(x => x.task === id).key, { expanded: true })
    const H = card('H1'), HL = H.lines.map(M.plainText)
    assert.deepEqual(buttonsOf(H), [['[ Settle the prerequisites ]', null, null, null], ['[ ✓ I did it ]', 'did', null, null]])
    assert.equal(H.lines.flat().find(m => m.x?.op === 'did').x.prerequisite, 'H1')
    assert.ok(HL.includes('[ Settle the prerequisites ]  [ ✓ I did it ]  [ less ]'), HL.join('\n'))
    assert.equal(HL.slice(-2).join(' '), 'First button: fills the prompt, sends nothing. I did it: recorded at once, PREREQUISITES.md at the next apply.')
    assert.ok(buttonsOf(card('E1')).some(b => b[1] === 'did'), 'an environment too')
    assert.deepEqual(buttonsOf(card('D5')), [['[ Settle the prerequisites ]', null, null, null]], 'a decision: did refuses it')
    // Noted done: pendingDone; no second button; the last line, with Undo (undid)
    const noted = M.normalize({ ...doc, pending_done: [{ prerequisite: 'H1', at: '2026-11-18T10:00:00+01:00' }] })
    assert.deepEqual(noted.pendingDone, [{ prerequisite: 'H1', day: '2026-11-18' }])
    assert.ok(!buttonsOf(M.detailCard(noted, tA, 100, M.yourTurnItems(noted, tA).items.find(x => x.task === 'H1').key, { expanded: true })).some(b => b[1] === 'did'))
    const last = { text: 'H1 noted done on 2026-11-18', kind: 'did', did: { prerequisite: 'H1', day: '2026-11-18' } }
    const lastOf = (J, l) => M.yourTurnCard(J, tA, 100, null, { last: l }).lines.filter(x => M.plainText(x).startsWith('  last: '))
    const ln = lastOf(noted, last)
    assert.deepEqual(ln.map(M.plainText), ['  last: H1 noted done on 2026-11-18  [ Undo ]'])
    assert.equal(ln[0].at(-1).x.op, 'undo')
    // Written by apply (no longer open, out of pending_done): no Undo; withdrawn (undid) and still open: no line
    assert.deepEqual(lastOf(M.normalize({ ...doc, prerequisites: PRE.slice(1) }), last).map(M.plainText), ['  last: H1 noted done on 2026-11-18'])
    assert.deepEqual(lastOf(I, last), [])
    // The other actions keep their line and Undo
    assert.deepEqual(M.lastLine(I, { text: 'T01 · review done', kind: 'done' }), { text: 'T01 · review done', undo: true })
    assert.equal(M.lastLine(I, null), null)
  })

  // ── The wait for a ruling (0.21.0, T26) ──
  // run 1 in progress, T01-1 (of T01) holds T03 until `until`: T03 waits for it. Times come from `until` and the clock given
  const UNTIL = new Date(tA + 14 * 60000 + 47000).toISOString()
  const waitDoc = (o = {}, status = 'in-progress') => ({ ...withRun(rawC, status), pending_rulings: [], issues: [issueOf('T01-1', { holds: ['T03'], waiting: ['T03'], until: UNTIL, ...o })] })
  const waitOf = (o, status) => M.normalize(waitDoc(o, status), registerOf('T01-1'))
  const taskLine = (I, id, now = tA, columns = 100) => M.taskLines(I, now, columns).find(l => !/Phase/.test(M.plainText(l)) && new RegExp(`^ {2}\\S ${id}\\b`).test(M.plainText(l)))
  const whenOf2 = (I, now = tA) => M.detailCard(I, now, 100, itemOf(I, 'T01-1').key, { expanded: true }).lines.map(M.plainText)[0]

  testCase('wait for a ruling (0.21.0): what is read from progress.json; the time left comes from `until` and the clock, never below 0:00', () => {
    const I = waitOf()
    const p = I.issues[0]
    assert.deepEqual([p.holds, p.waiting, p.startedWithout, p.released, p.until], [['T03'], ['T03'], [], false, Date.parse(UNTIL)])
    assert.deepEqual(M.rulingWaits(I, tA), [{ task: 'T03', until: Date.parse(UNTIL) }])
    // The clock moves, not a counter: 1 minute later, 1 minute less; after the deadline, 0:00
    assert.equal(whenOf2(I, tA), 'when     Now: T03 waits for it 14:47, then starts without it')
    assert.equal(whenOf2(I, tA + 60000), 'when     Now: T03 waits for it 13:47, then starts without it')
    assert.equal(whenOf2(I, Date.parse(UNTIL) + 5000), 'when     Now: T03 waits for it 0:00, then starts without it')
    assert.equal(whenOf2(waitOf({ waiting: ['T03', 'T04'] }), tA), 'when     Now: T03, T04 wait for it 14:47, then start without it')
    // The run stopped (run-end empties waiting; a stale file too): nothing waits, `when` is Now alone and where says so
    for (const stale of [waitOf({}, 'awaiting-ruling'), waitOf({ waiting: [] })]) {
      assert.equal(whenOf2(stale), 'when     Now')
      assert.deepEqual(M.rulingWaits(stale, tA), [])
    }
    assert.match(M.detailCard(I, tA, 100, itemOf(I, 'T01-1').key, { expanded: true }).lines.map(M.plainText)[2], /^where {4}Here, while the run goes on \(nothing is sent to the chat\)$/)
    assert.match(M.detailCard(waitOf({}, 'awaiting-ruling'), tA, 100, itemOf(waitOf({}, 'awaiting-ruling'), 'T01-1').key, { expanded: true }).lines.map(M.plainText)[2], /^where {4}Here: applied when the next run starts$/)
    // The task started without it: it waits no more
    assert.deepEqual(M.rulingWaits(waitOf({ started_without: ['T03'] }), tA), [])
    assert.equal(whenOf2(waitOf({ started_without: ['T03'] })), 'when     Now')
    // An issue with a ruling recorded is no longer open: its tasks no longer wait for it
    assert.deepEqual(M.rulingWaits(M.normalize({ ...waitDoc(), pending_rulings: [{ issue: 'T01-1', option: 'A', text: null, at: UNTIL }] }), tA), [])
    // Two issues for one task: the later deadline
    const two = M.normalize({ ...waitDoc(), issues: [issueOf('T01-1', { holds: ['T03'], waiting: ['T03'], until: UNTIL }), issueOf('T01-2', { holds: ['T03'], waiting: ['T03'], until: new Date(tA + 20 * 60000).toISOString() })] }, registerOf('T01-1', 'T01-2'))
    assert.deepEqual(M.rulingWaits(two, tA), [{ task: 'T03', until: tA + 20 * 60000 }])
  })

  testCase('wait for a ruling (0.21.0): under the issue in Your turn, the grey line with the time in warning; once the task left without it, the other line', () => {
    const lines = (I, now = tA) => M.yourTurnCard(I, now, 100, null).lines
    const find = (I, re, now) => lines(I, now).find(l => re.test(M.plainText(l)))
    const held = find(waitOf(), /holds/)
    assert.equal(M.plainText(held), '     holds T03 · starts without it in 14:47')
    assert.deepEqual(held.map(m => [m.t.trim(), m.c ?? null, !!m.d]), [['holds T03 · starts without it in', null, true], ['14:47', 'warning', false]])
    assert.equal(M.plainText(find(waitOf(), /holds/, tA + 60000)), '     holds T03 · starts without it in 13:47')
    assert.equal(M.plainText(find(waitOf(), /holds/, Date.parse(UNTIL) + 90000)), '     holds T03 · starts without it in 0:00', 'never below 0:00')
    assert.equal(M.plainText(find(waitOf({ holds: ['T03', 'T04'] }), /holds/)), '     holds T03, T04 · starts without it in 14:47')
    // Under its issue: right after the item's line
    const all = lines(waitOf()).map(M.plainText), i = all.findIndex(l => /holds T03/.test(l))
    assert.match(all[i - 1], /T01 · Issue T01-1/)
    // Started without it: its mark by step, in grey; no more holds line
    const gone = waitOf({ started_without: ['T03'] })
    assert.equal(M.plainText(find(gone, /started/)), '     T03 started without it: its amendment may come too late')
    assert.ok(find(gone, /started/).every(m => m.d))
    assert.equal(find(gone, /holds/), undefined)
    // The run stopped, or an issue that holds nothing: no holds line
    assert.equal(find(waitOf({}, 'awaiting-ruling'), /holds/), undefined)
    assert.equal(find(waitOf({ holds: [] }), /holds/), undefined)
    for (const l of lines(waitOf({ holds: ['T03', 'T04', 'T05', 'T06'] }, 'in-progress'))) assert.ok(M.width(l) <= 96, M.plainText(l))
  })

  testCase('wait for a ruling (0.21.0): tasks card (glyph ‖ in warning, "waits for your ruling m:ss" in place of the step), run card, banner', () => {
    const I = waitOf()
    const line = taskLine(I, 'T03')
    assert.ok(line, M.taskLines(I, tA, 100).map(M.plainText).join('\n'))
    assert.match(M.plainText(line), /^ {2}‖ T03 {2}.*waits for your ruling 14:47$/)
    assert.deepEqual([line[1].t, line[1].c], ['‖', 'warning'])
    assert.deepEqual(line.at(-1), { t: 'waits for your ruling 14:47', c: 'warning' })
    assert.match(M.plainText(taskLine(I, 'T03', tA + 60000)), /waits for your ruling 13:47$/)
    assert.match(M.plainText(taskLine(I, 'T03', Date.parse(UNTIL) + 60000)), /waits for your ruling 0:00$/)
    // Not while the run is stopped, nor once the task started without it: the usual line of a task to do
    assert.ok(!/‖|ruling/.test(M.plainText(taskLine(waitOf({}, 'awaiting-ruling'), 'T03') ?? [])))
    assert.ok(!/waits for your ruling/.test(M.taskLines(waitOf({ started_without: ['T03'] }), tA, 100).map(M.plainText).join('\n')))
    // A narrow pane: shorter, the time last to go; whole lines within the width
    for (const w of [50, 58, 70, 100, 140]) {
      for (const l of M.taskLines(I, tA, w)) assert.ok(M.width(l) <= w, `${w}: ${M.plainText(l)}`)
      assert.match(M.plainText(taskLine(I, 'T03', tA, w)), /14:47$/, String(w))
    }
    // Run card: right of the title, singular and plural
    const run = M.runCard(I, tA, 100, false)
    assert.deepEqual(run.meta.map(m => m.t), ['‖ 1 waits for you', '  ', '◐ 0 in progress'])
    assert.equal(run.meta[0].c, 'warning')
    assert.equal(M.plainText(M.runCard(waitOf({ holds: ['T03', 'T04'], waiting: ['T03', 'T04'] }), tA, 100, false).meta), '‖ 2 wait for you  ◐ 0 in progress')
    assert.equal(M.plainText(M.runCard(waitOf({}, 'awaiting-ruling'), tA, 100, false).meta), 'awaiting-ruling')
    // Banner: in place of the current step; +1 with others
    assert.match(M.plainText(M.banner(I, tA, 140)), /1\/4 .*‖ T03 +waits for you +⏱/)
    assert.ok(!/◐/.test(M.plainText(M.banner(I, tA, 140))), 'in place of the step')
    assert.match(M.plainText(M.banner(waitOf({ holds: ['T03', 'T04'], waiting: ['T03', 'T04'] }), tA, 140)), /‖ T03 +waits for you \+1 +⏱/)
    assert.ok(!/‖/.test(M.plainText(M.banner(waitOf({}, 'awaiting-ruling'), tA, 140))))
    for (const w of [60, 80, 100, 140]) assert.ok(M.width(M.banner(I, tA, w)) <= w || w < 70, `${w}`)
    // The slot keeps its width, with or without a waiting task: nothing after it moves
    const b0 = M.plainText(M.banner({ ...I, issues: [] }, tA, 140))
    assert.equal(M.plainText(M.banner(I, tA, 140)).indexOf('⏱'), b0.indexOf('⏱'))
  })

  testCase('wait for a ruling (0.21.0): the log glyphs ‖ and ▶, and the two notifications, which follow /progress sound', () => {
    const log = [
      { at: tA - 3000, kind: 'wait', task: 'T03', text: 'T03 waits for 3 rulings (15 min at most)' },
      { at: tA - 1000, kind: 'task', task: 'T03', text: 'T03 starts (main checkout) without 2 rulings' },
    ]
    const I = M.normalize({ ...waitDoc(), log })
    const rows = M.logCard(I, tA, 100, false).lines.map(l => [M.plainText(l), l.find(m => m.t === '‖' || m.t === '▶')])
    const wait = rows.find(([t]) => /waits for 3 rulings/.test(t)), start = rows.find(([t]) => /without 2 rulings/.test(t))
    assert.deepEqual([wait[1].t, wait[1].c], ['‖', 'warning'])
    assert.equal(start[1].t, '▶')
    assert.match(wait[0], /T03 +‖ T03 waits for 3 rulings \(15 min at most\)$/)
    // Arrival: one notification per task; the minutes from `until` and the write that raised them
    const none = M.normalize({ ...waitDoc(), issues: [] }, registerOf())
    const raised = (o = {}) => M.normalize({ ...waitDoc(), updated: new Date(Date.parse(UNTIL) - 15 * 60000).toISOString(), issues: [issueOf('T01-1', { holds: ['T05'], until: UNTIL }), issueOf('T01-2', { holds: ['T06'], until: UNTIL }), issueOf('T01-3', { holds: ['T05', 'T06', 'T07'], until: UNTIL })], ...o }, registerOf('T01-1', 'T01-2', 'T01-3'))
    assert.deepEqual(M.changes(none, raised()).filter(x => x.startsWith('?')), ['? T01: 3 issues to settle now — T05, T06 and T07 wait for them 15 min'])
    const one = M.normalize({ ...waitDoc(), updated: new Date(Date.parse(UNTIL) - 15 * 60000).toISOString(), issues: [issueOf('T01-1', { holds: ['T03'], until: UNTIL })] }, registerOf('T01-1'))
    assert.deepEqual(M.changes(none, one), ['? T01: 1 issue to settle now — T03 waits for it 15 min'])
    assert.deepEqual(M.changes(one, one), [], 'nothing twice')
    assert.deepEqual(M.changes(null, one), [], 'nothing at the first read')
    // No notification for an issue that holds nothing, for the stop issue, nor for an answer withdrawn (unrule)
    assert.deepEqual(M.changes(none, M.normalize({ ...waitDoc(), issues: [issueOf('T01-1', { holds: [] })] }, registerOf('T01-1'))), [])
    const ruled = M.normalize({ ...waitDoc(), pending_rulings: [{ issue: 'T01-1', option: 'A', text: null, at: UNTIL }] }, registerOf('T01-1'))
    assert.deepEqual(M.changes(ruled, one), [])
    // Start without a ruling: the minutes of the wait, from the log entry of the task
    const went = M.normalize({ ...waitDoc({ started_without: ['T03'] }), log: [{ at: tA - 5000, kind: 'wait', task: 'T03', text: 'T03 waits for 1 ruling (15 min at most)' }] }, registerOf('T01-1'))
    const before = M.normalize({ ...waitDoc(), log: [{ at: tA - 5000, kind: 'wait', task: 'T03', text: 'T03 waits for 1 ruling (15 min at most)' }] }, registerOf('T01-1'))
    assert.deepEqual(M.changes(before, went), ['▶ T03 starts without your ruling: 15 min passed'])
    assert.deepEqual(M.changes(went, went), [])
    // Released by [ Decide later ]: the task was not left waiting, no notification
    assert.deepEqual(M.changes(before, M.normalize({ ...waitDoc({ started_without: ['T03'], released: UNTIL, holds: [] }) }, registerOf('T01-1'))), [])
    // Both ask for someone: toast, and the sound if /progress sound is on
    for (const m of ['? AH04: 3 issues to settle now — AH05 and AH05B wait for them 15 min', '? AH04: 1 issue to settle now — AH05 waits for it 15 min', '▶ AH04 starts without your ruling: 15 min passed']) assert.ok(M.isImportant(m), m)
    for (const m of ['? something else', '▶ T01 starts (main checkout)']) assert.ok(!M.isImportant(m), m)
  })

  // ── Fixes after the acceptance EV3 (0.22.0, T29) ──
  testCase('mode deviation (0.22.0): the run waits for the ruling of an issue whose waiting task is closed — card `when`, run card, banner and arrival notification; the phase-mode texts unchanged', () => {
    // T01 (merged) raised T01-1: in mode deviation, the run waits for it on behalf of T01, then stops
    const devDoc = (o = {}) => ({ ...waitDoc({ waiting: ['T01'], ...o }), runs: [...rawC.runs.slice(0, -1), { ...lastRun, mode: 'deviation', status: 'in-progress', end: null }] })
    const I = M.normalize(devDoc(), registerOf('T01-1'))
    assert.equal(I.tasks.find(t => t.id === 'T01').status, 'merged')
    assert.deepEqual([M.runWaits(I, tA).map(p => p.id), M.rulingWaits(I, tA)], [['T01-1'], []], 'the run waits, no task does')
    assert.equal(whenOf2(I, tA), 'when     Now: the run waits for it 14:47, then stops')
    assert.equal(whenOf2(I, Date.parse(UNTIL) + 5000), 'when     Now: the run waits for it 0:00, then stops')
    const meta = M.runCard(I, tA, 100).meta.map(m => m.t).join('')
    assert.ok(meta.startsWith('‖ run waits for you'), meta)
    assert.deepEqual(M.runCard(I, tA, 100).meta[0].c, 'warning')
    assert.match(M.plainText(M.banner(I, tA, 140)), /‖ run waits for you/)
    assert.doesNotMatch(M.plainText(M.banner(I, tA, 140)), /T01 waits for you/)
    // A blocked closed task is the run's wait too, not a task's
    const B = M.normalize({ ...devDoc({ waiting: ['T02'] }), tasks: rawC.tasks.map(t => (t.id === 'T02' ? { ...t, status: 'blocked' } : t)) }, registerOf('T01-1'))
    assert.deepEqual([M.runWaits(B, tA).length, M.rulingWaits(B, tA)], [1, []])
    // Arrival: once the run waits for them, one notification per task that raised them
    const raisedAt = new Date(Date.parse(UNTIL) - 15 * 60000).toISOString()
    const notYet = M.normalize({ ...devDoc({ waiting: [] }), updated: raisedAt }, registerOf('T01-1'))
    const now1 = M.normalize({ ...devDoc(), updated: raisedAt }, registerOf('T01-1'))
    assert.deepEqual(M.changes(notYet, now1), ['? T01: 1 issue to settle now — the run waits for it 15 min, then stops'])
    const two = M.normalize({ ...devDoc(), updated: raisedAt, issues: [issueOf('T01-1', { holds: ['T03'], waiting: ['T01'], until: UNTIL }), issueOf('T01-2', { holds: [], waiting: ['T01'], until: UNTIL })] }, registerOf('T01-1', 'T01-2'))
    assert.deepEqual(M.changes(notYet, two), ['? T01: 2 issues to settle now — the run waits for them 15 min, then stops'])
    assert.deepEqual(M.changes(now1, now1), [], 'nothing twice')
    assert.ok(M.isImportant('? T01: 1 issue to settle now — the run waits for it 15 min, then stops'))
    // In mode deviation, the close that raises an issue holding T03 says nothing of T03: it never starts without the ruling
    const none = M.normalize({ ...devDoc(), issues: [] }, registerOf())
    assert.deepEqual(M.changes(none, notYet), [])
    // Phase mode: unchanged
    assert.equal(whenOf2(waitOf(), tA), 'when     Now: T03 waits for it 14:47, then starts without it')
  })

  testCase('[ Accept the N recommended ] (0.22.0): human issues are left out, counted nor ruled; a valid recommended option of a human issue keeps its own button', () => {
    const human = issueOf('T01-3', { human: true })
    const I = M.normalize({ ...withRun(rawC, 'in-progress'), pending_rulings: [], issues: [issueOf('T01-1'), issueOf('T01-2'), human] }, registerOf('T01-1', 'T01-2', 'T01-3'))
    assert.deepEqual(M.acceptable(I), [{ issue: 'T01-1', option: 'A' }, { issue: 'T01-2', option: 'A' }])
    assert.ok(M.recommendedOf(I.issues.find(p => p.id === 'T01-3')), 'its own card still offers it')
    const L = M.yourTurnCard(I, tA, 100).lines.map(M.plainText)
    assert.ok(L.some(x => x.includes('[ Accept the 2 recommended ]')), L.join('\n'))
    const one = M.normalize({ ...withRun(rawC, 'in-progress'), pending_rulings: [], issues: [issueOf('T01-1'), human] }, registerOf('T01-1', 'T01-3'))
    assert.ok(!M.yourTurnCard(one, tA, 100).lines.map(M.plainText).some(x => x.includes('Accept the')), 'from two such issues only')
  })

  testCase('ISSUES.json unreadable (0.22.0): no issue gets `entry`, and the register adds nothing to settledIssues', () => {
    const doc = { ...withRun(rawC, 'in-progress'), pending_rulings: [], issues: [issueOf('T01-1'), issueOf('T01-2', { status: 'settled' })] }
    const read = M.normalize(doc, { format: 'orchestre-issues/1', issues: [{ id: 'T01-1', status: 'open' }, { id: 'T01-7', status: 'settled' }] })
    assert.deepEqual([read.issues.map(p => p.entry), read.settledIssues], [[true], ['T01-2', 'T01-7']])
    for (const unread of [null, undefined, 'not JSON', { issues: 'x' }]) {
      const I = M.normalize(doc, unread)
      assert.deepEqual([I.issues.map(p => 'entry' in p), I.settledIssues], [[false], ['T01-2']], String(unread))
    }
  })

  testCase('log written by the real progress.mjs (0.22.0): the wait line has ‖ in warning and a news text, the start without its rulings ▶; an option whose amendments would all be discarded shows invalid with the reason of rule', () => {
    const root = mkdtempSync(join(tmpdir(), 'mod-wait-')), g = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    try {
      g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); g('config', 'commit.gpgsign', 'false')
      const w = join(root, 'plans', 'demo')
      mkdirSync(join(w, 'tasks'), { recursive: true })
      for (const [id, ph, dep] of T) writeFileSync(join(w, 'tasks', `${id}-x.md`), task(id, ph, dep))
      writeFileSync(join(w, 'HANDOFF.md'), '# HANDOFF — demo\n')
      writeFileSync(join(w, 'orchestre.config.json'), JSON.stringify({ integration_branch: 'plan/demo' }))
      g('add', '.'); g('commit', '-qm', 'init'); g('switch', '-qc', 'plan/demo')
      const run = (cmd, E, env = {}) => { const r = spawnSync(process.execPath, [PROGRESS, cmd, 'plans/demo', '--json', JSON.stringify(E)], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } }); assert.equal(r.status, 0, `${cmd}: ${r.stderr}`); return r.stdout }
      run('run-start', { phase: 1, mode: 'phase', parallelism: 2, max_fixes: 2, max_auto_decisions: 3 })
      run('close', { task: 'T01', status: 'merged', attempts: 1, branch: 'task/T01', issues: [{ title: 'Lint', context: 'c', human: false, options: [{ id: 'A', description: 'Lint T02', amendments: [{ id: 'T02', reason: 'r', verification: ['npm run lint'] }] }] }] })
      assert.equal(JSON.parse(run('wait', { task: 'T02', issues: ['T01-1'] }, { ORCHESTRE_WAIT_SECONDS: '1' })).again, true)
      run('step', { task: 'T02', step: 'worker', isolated: false, without: ['T01-1'] })
      const I = M.normalize(JSON.parse(readFileSync(join(w, 'progress.json'), 'utf8')))
      const rows = M.logCard(I, Date.now(), 100, false).lines.map(l => [M.plainText(l), l.find(m => m.t === '‖' || m.t === '▶')])
      const wait = rows.find(([t]) => /T02 waits for 1 ruling \(15 min at most\)/.test(t)), start = rows.find(([t]) => /T02 starts \(main checkout\) without 1 ruling/.test(t))
      assert.ok(wait && start, JSON.stringify(rows.map(r => r[0])))
      assert.deepEqual([wait[1].t, wait[1].c, start[1].t], ['‖', 'warning', '▶'])
      const at = /** @type {number} */ (I.log.find(j => j.kind === 'wait').at)
      assert.equal(M.news({ ...I, log: I.log.filter(j => j.kind === 'wait') }, at + 1000)?.text, 'T02 waits for your ruling (15 min at most)')
      // Run 9: T02 merged since, the only task option A amends: the pane shows it invalid with the reason rule gives
      run('close', { task: 'T02', status: 'merged', attempts: 1, branch: 'task/T02' })
      const J = M.normalize(JSON.parse(readFileSync(join(w, 'progress.json'), 'utf8')), JSON.parse(readFileSync(join(w, 'ISSUES.json'), 'utf8')))
      const p = J.issues.find(x => x.id === 'T01-1'), A = p.options.find(o => o.id === 'A')
      assert.equal(M.refusalOf(p, A), 'its amendments would all be discarded: T02 merged or cancelled since the issue was raised; answer with a text')
      assert.equal(M.recommendedOf(p), null)
      const r = spawnSync(process.execPath, [PROGRESS, 'rule', 'plans/demo', '--json', JSON.stringify({ issue: 'T01-1', option: 'A' })], { cwd: root, encoding: 'utf8' })
      assert.deepEqual([r.status, r.stderr.trim()], [1, `progress: rule: option A of T01-1 is invalid: ${M.refusalOf(p, A)}`], 'the same reason as rule')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  testCase('step challenge (0.22.0), written by the real progress.mjs: in the timeline, the steps line and the legend; what the task does says it; a rejection by the challenge names its mutation; without it, 0.21 as before', () => {
    const root = mkdtempSync(join(tmpdir(), 'mod-challenge-')), g = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    try {
      g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); g('config', 'commit.gpgsign', 'false')
      const w = join(root, 'plans', 'demo')
      mkdirSync(join(w, 'tasks'), { recursive: true })
      for (const [id, ph, dep] of T) writeFileSync(join(w, 'tasks', `${id}-x.md`), task(id, ph, dep))
      writeFileSync(join(w, 'HANDOFF.md'), '# HANDOFF — demo\n')
      writeFileSync(join(w, 'orchestre.config.json'), JSON.stringify({ integration_branch: 'plan/demo' }))
      g('add', '.'); g('commit', '-qm', 'init'); g('switch', '-qc', 'plan/demo')
      const run = (cmd, E) => { const r = spawnSync(process.execPath, [PROGRESS, cmd, 'plans/demo', '--json', JSON.stringify(E)], { cwd: root, encoding: 'utf8' }); assert.equal(r.status, 0, `${cmd}: ${r.stderr}`) }
      // progress.json dates to the second: the log is spread 10 s apart, from the start of the run, so each step lasts
      const base = Date.parse(rawFile().updated || '2026-01-01T00:00:00Z')
      const read = () => {
        const raw = JSON.parse(readFileSync(join(w, 'progress.json'), 'utf8')), at = i => new Date(base + i * 10000).toISOString()
        raw.log.forEach((j, i) => { j.at = at(i) })
        raw.runs[0].start = at(0); raw.updated = at(raw.log.length)
        for (const t of raw.tasks) if (t.start) t.start = at(1)
        return M.normalize(raw)
      }
      const clock = I => base + I.log.length * 10000
      run('run-start', { phase: 1, mode: 'auto', parallelism: 2, max_fixes: 2, max_auto_decisions: 3 })
      for (const st of ['worker', 'verification', 'evaluation']) run('step', { task: 'T01', step: st, isolated: false })
      // Without a challenge: the legend is the one of 0.21
      const before = read(), legendOf = (I, now) => M.taskLines(I, now, 100).map(M.plainText).find(l => /━ work/.test(l))
      assert.match(legendOf(before, clock(before)), /━ work {2}━ verif {2}━ eval {2}━ fix {2}━ merge$/)
      assert.ok(!M.timePerStep(before, clock(before)).some(e => e[0] === 'challenge'))
      run('step', { task: 'T01', step: 'challenge', isolated: false })
      const I = read(), now = clock(I)
      assert.equal(I.tasks[0].step, 'challenge')
      // The timeline: a segment of the step, in its color
      assert.deepEqual(M.stepsOf(I, I.tasks[0], now).map(e => e[2]), ['worker', 'verification', 'evaluation', 'challenge'])
      assert.deepEqual(M.timePerStep(I, now).map(e => e[0]), ['worker', 'verification', 'evaluation', 'challenge'])
      assert.match(legendOf(I, now), /━ eval {2}━ chall {2}━ fix {2}━ merge$/)
      // What the task does
      assert.match(M.plainText(M.banner(I, now, 140)), /◐ T01 challenge/)
      assert.match(M.taskLines(I, now, 100).map(M.plainText).find(l => /^ {2}◐ T01\b/.test(l)), /challenge/)
      // A rejection by the challenge names the mutation that went through
      const MUT = 'src/form.js:42: `if (!valid) return` removed, no test fails'
      run('step', { task: 'T01', step: 'fix', isolated: false, rejection: { attempt: 1, by: 'challenge', gaps: [MUT, 'second gap'] } })
      const R = read(), at = R.log.findLast(j => j.kind === 'rejection').at
      assert.equal(M.news(R, at + 1000)?.text, `T01: attempt 1 rejected by the challenge: ${MUT}`)
      assert.match(M.plainText(M.logCard(R, at + 1000, 160, false).lines.find(l => /rejected/.test(M.plainText(l)))), new RegExp(`T01 +↻ T01: attempt 1 rejected by the challenge: ${MUT.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
      // Another rejection keeps its text, and a challenge rejection without its gap too
      assert.equal(M.news({ ...R, tasks: R.tasks.map(t => ({ ...t, rejections: [] })) }, at + 1000)?.text, 'T01: attempt 1 rejected (challenge)')
      // Each attempt names its own mutation
      run('step', { task: 'T01', step: 'fix', isolated: false, rejection: { attempt: 2, by: 'challenge', gaps: ['other mutation'] } })
      const C = read(), atC = C.log.findLast(j => j.kind === 'rejection').at
      assert.equal(M.news(C, atC + 1000)?.text, 'T01: attempt 2 rejected by the challenge: other mutation')
      // The gap as the workflow writes it, prefix included: the news and the log line show the mutation alone
      const WF = 'src/a.ts:12, if (ok) → if (!ok)'
      run('step', { task: 'T01', step: 'fix', isolated: false, rejection: { attempt: 4, by: 'challenge', gaps: [`mutation not detected by any verification command: ${WF}`] } })
      const P = read(), atP = P.log.findLast(j => j.kind === 'rejection').at
      assert.equal(M.news(P, atP + 1000)?.text, `T01: attempt 4 rejected by the challenge: ${WF}`)
      const logP = M.plainText(M.logCard(P, atP + 1000, 160, false).lines.find(l => /attempt 4 rejected/.test(M.plainText(l))))
      assert.ok(logP.includes(`rejected by the challenge: ${WF}`) && !logP.includes('mutation not detected'), logP)
      run('step', { task: 'T01', step: 'fix', isolated: false, rejection: { attempt: 3, by: 'evaluation', gaps: ['x'] } })
      const E = read(), at2 = E.log.findLast(j => j.kind === 'rejection').at
      assert.equal(M.news(E, at2 + 1000)?.text, 'T01: attempt 3 rejected (evaluation)')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  testCase('fix step of 1.1.0 (D3 of plan v1-1), written by the real progress.mjs: without its gaps, the pane shows what it showed in 1.0.0 — the mutation of a challenge in the news and the log, the natures in the run receipt and in the summary of a finished plan; a progress.json of 1.0.0, whose fix steps carry the gaps, reads the same', () => {
    const MUT = 'src/a.ts:12, if (ok) → if (!ok)', G = ['[code] the guard is missing', '[text] the header says it streams', '[code] the empty input throws']
    const play = (name, rejection1, rejection2) => {
      const root = mkdtempSync(join(tmpdir(), `mod-fix-${name}-`)), g = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      try {
        g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); g('config', 'commit.gpgsign', 'false')
        const w = join(root, 'plans', 'demo')
        mkdirSync(join(w, 'tasks'), { recursive: true })
        for (const [id, ph, dep] of T) writeFileSync(join(w, 'tasks', `${id}-x.md`), task(id, ph, dep))
        writeFileSync(join(w, 'HANDOFF.md'), '# HANDOFF — demo\n')
        writeFileSync(join(w, 'orchestre.config.json'), JSON.stringify({ integration_branch: 'plan/demo' }))
        g('add', '.'); g('commit', '-qm', 'init'); g('switch', '-qc', 'plan/demo')
        const run = (cmd, E) => { const r = spawnSync(process.execPath, [PROGRESS, cmd, 'plans/demo', '--json', JSON.stringify(E)], { cwd: root, encoding: 'utf8' }); assert.equal(r.status, 0, `${cmd}: ${r.stderr}`) }
        run('run-start', { phase: 1, mode: 'auto', parallelism: 2, max_fixes: 2, max_auto_decisions: 3 })
        for (const id of ['T01', 'T02']) run('step', { task: id, step: 'worker', isolated: false })
        run('step', { task: 'T01', step: 'fix', isolated: false, rejection: rejection1 })
        run('step', { task: 'T02', step: 'fix', isolated: false, rejection: rejection2 })
        return JSON.parse(readFileSync(join(w, 'progress.json'), 'utf8'))
      } finally { rmSync(root, { recursive: true, force: true }) }
    }
    const NEW = play('new', { attempt: 1, by: 'evaluation', count: 3, natures: ['code', 'text', 'code'] }, { attempt: 1, by: 'challenge', count: 1, natures: [], mutation: MUT })
    const OLD = play('old', { attempt: 1, by: 'evaluation', gaps: G }, { attempt: 1, by: 'challenge', gaps: [`mutation not detected by any verification command: ${MUT}`] })
    // The same clock for both: the log at 10 s intervals from the run start
    const base = Date.parse('2026-10-08T10:00:00Z'), at = i => new Date(base + i * 10000).toISOString()
    const fixed = raw => { raw.log.forEach((j, i) => { j.at = at(i) }); raw.runs[0].start = at(0); raw.updated = at(raw.log.length); for (const t of raw.tasks) if (t.start) t.start = at(1); return raw }
    const [n, o] = [fixed(NEW), fixed(OLD)], now = base + n.log.length * 10000
    assert.deepEqual(n.log.map(j => j.text), o.log.map(j => j.text), 'the same log, gap counts included')
    // The news and the log line of the challenge name the mutation, as in 1.0.0
    const views = raw => {
      const I = M.normalize(raw), atC = Date.parse(raw.log.findLast(j => j.kind === 'rejection').at)
      return { news: M.news(I, atC + 1000)?.text, log: M.logCard(I, atC + 1000, 160, false).lines.map(M.plainText).filter(l => /rejected/.test(l)) }
    }
    assert.deepEqual(views(n), views(o))
    assert.equal(views(n).news, `T02: attempt 1 rejected by the challenge: ${MUT}`)
    // The run receipt and the summary of a finished plan count the natures as in 1.0.0
    const ended = raw => {
      const r = structuredClone(raw), end = new Date(now + 60000).toISOString()
      Object.assign(r.runs[0], { status: 'finished', end })
      for (const t of r.tasks) Object.assign(t, { status: 'merged', step: null, start: t.start ?? at(1), end })
      return M.normalize(r)
    }
    const receipt = I => text(M.receiptLines(I, 1, null, 100, now + 120000))
    const summary = I => text(M.runCard(I, now + 120000, 100, false).lines)
    assert.equal(receipt(ended(n)), receipt(ended(o)))
    assert.match(receipt(ended(n)), /attempts 2 more · T01 \[code\] \[text\], T02\n/)
    assert.equal(summary(ended(n)), summary(ended(o)))
    assert.match(summary(ended(n)), /^rejected \[code\] 2 · \[text\] 1$/m)
  })

  testCase('log (0.26.0): neighboring pilot entries that differ only by the task id are one line, ids first; l gives them all', () => {
    const ids = ['SC01', 'SC05', 'SC08', 'SC09', 'SC11', 'SC11']
    const log = ids.map((id, i) => ({ at: tA - 1000 * (6 - i), kind: 'pilot', task: id, text: `auto-decision of ${id} done by the pilot: The sites` }))
    const G = { ...H, log: [{ at: tA - 9000, kind: 'status', task: 'SC12', text: 'SC12: merged' }, ...log] }
    const grouped = text(M.logCard(G, tA, 100, false).lines)
    assert.equal(grouped.split('\n').length, 2, grouped)
    assert.match(grouped, /SC01 SC05 SC08 SC09 SC11 ×2 · 6× auto-decision done by the pilot: The sites/)
    assert.match(M.plainText(M.logCard(G, tA, 100, false).meta), /^l: all \(7\)$/)
    const full = text(M.logCard(G, tA, 100, true).lines)
    assert.equal(full.split('\n').length, 7, full)
    assert.equal((full.match(/done by the pilot/g) ?? []).length, 6)
    // A different text does not join the group
    const D = { ...G, log: [...G.log, { at: tA, kind: 'pilot', task: 'SC02', text: 'review of SC02 done by the pilot: x' }] }
    assert.equal(text(M.logCard(D, tA, 100, false).lines).split('\n').length, 3)
  })

  testCase('log (0.26.0): [ ✓ All done ] on several auto-decisions gives one line, written by the real progress.mjs; no stray colon; T1 and T10 do not split a group', () => {
    const root = mkdtempSync(join(tmpdir(), 'mod-log-')), g = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    try {
      g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); g('config', 'commit.gpgsign', 'false')
      const w = join(root, 'plans', 'demo')
      mkdirSync(join(w, 'tasks'), { recursive: true })
      for (const [id, ph] of [['T1', 1], ['T10', 1], ['T2', 1], ['T3', 2], ['T4', 2]]) writeFileSync(join(w, 'tasks', `${id}-x.md`), task(id, ph))
      writeFileSync(join(w, 'HANDOFF.md'), '# HANDOFF — demo\n')
      writeFileSync(join(w, 'orchestre.config.json'), JSON.stringify({ integration_branch: 'plan/demo' }))
      g('add', '.'); g('commit', '-qm', 'init'); g('switch', '-qc', 'plan/demo')
      const run = (cmd, E) => { const r = spawnSync(process.execPath, [PROGRESS, cmd, 'plans/demo', '--json', JSON.stringify(E)], { cwd: root, encoding: 'utf8' }); assert.equal(r.status, 0, `${cmd}: ${r.stderr}`); return r.stdout }
      const raw = () => JSON.parse(readFileSync(join(w, 'progress.json'), 'utf8'))
      const decision = title => ({ title, option: 'A', description: 'x' })
      run('run-start', { phase: 1, mode: 'auto', parallelism: 2, max_fixes: 2, max_auto_decisions: 3 })
      run('close', { task: 'T1', status: 'merged', attempts: 1, branch: 'task/T1', auto_decisions: [decision('Cache key'), decision('Retry cap')] })
      run('close', { task: 'T10', status: 'merged', attempts: 1, branch: 'task/T10', auto_decisions: [decision('Timeout')] })
      run('close', { task: 'T2', status: 'merged', attempts: 1, branch: 'task/T2', auto_decisions: [decision('Batch size')] })
      // What [ ✓ All done ] sends: one ack with the whole list
      const items = raw().auto_decisions.map(d => ({ kind: 'decision', task: d.task, text: d.title }))
      assert.equal(items.length, 4)
      run('ack', { items })
      // Two tasks cancelled for the same reason, which names T30: T3 is not the start of T30
      run('pilot', { task: 'T3', status: 'cancelled', reason: 'covered by T30' })
      run('pilot', { task: 'T4', status: 'cancelled', reason: 'covered by T30' })
      const file = raw(), I = M.normalize(file), at = Date.parse(file.updated) + 1000
      // The format of progress.json is unchanged: one entry per item closed, each with its own title
      assert.equal(file.format, 'orchestre-progress/4')
      const acks = file.log.filter(j => j.kind === 'pilot' && / done by the pilot: /.test(j.text))
      assert.deepEqual(acks.map(j => Object.keys(j).sort().join()), Array(4).fill('at,kind,task,text'))
      assert.deepEqual(acks.map(j => j.text), ['auto-decision of T1 done by the pilot: Cache key', 'auto-decision of T1 done by the pilot: Retry cap', 'auto-decision of T10 done by the pilot: Timeout', 'auto-decision of T2 done by the pilot: Batch size'])
      const short = M.logCard(I, at, 100, false).lines.map(M.plainText)
      assert.equal(short.filter(l => /done by the pilot/.test(l)).length, 1, short.join('\n'))
      assert.match(short.join('\n'), /T1 ×2 T10 T2 · 4× auto-decision done by the pilot$/m)
      assert.match(short.join('\n'), /T3 T4 · 2× cancelled by the pilot — covered by T30$/m)
      assert.ok(!short.some(l => /× :/.test(l)), short.join('\n'))
      // l gives every entry
      assert.equal(M.logCard(I, at, 100, true).lines.map(M.plainText).filter(l => /done by the pilot: /.test(l)).length, 4)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  testCase('run card (0.26.0): a finished plan shows a summary, rejections by nature, then the PR draft and Close the plan', () => {
    const rej = (attempt, ...gaps) => ({ attempt, by: 'evaluation', gaps })
    const tasks = H.tasks.map((t, i) => (i === 0 ? { ...t, attempts: 3, rejections: [rej(1, '[code] a', '[text] b'), rej(2, '[test] c', '[text] d', '[other] e')] } : i === 1 ? { ...t, attempts: 2, rejections: [rej(1, '[report] f')] } : t))
    // Fixed run times, before those of H: the runs the real progress.mjs writes can last under a second on a fast
    // machine, and progress.json keeps the second, so their measured durations can all be 0 (Release of 0.26.0, CI)
    const t0 = H.runs[0].start, n = H.runs.length
    const runs = H.runs.map((r, i) => ({ ...r, start: t0 - (n - i) * 3_600_000, end: t0 - (n - i) * 3_600_000 + (i + 1) * 600_000 }))
    const F = { ...H, tasks, runs }
    const card = M.runCard(F, tE, 100, false), body = text(card.lines)
    assert.match(M.plainText(card.title), /^✓ Plan finished · 4\/4 merged · 2 runs$/)
    assert.deepEqual(card.meta, [])
    const total = F.runs.reduce((k, r) => k + (r.end - r.start), 0)
    assert.ok(total > 0 && F.runs.every(r => total > r.end - r.start), 'the fixture runs give a sum larger than any single run')
    assert.ok(body.split('\n').some(l => l.startsWith(`time     ${M.duration(total)} of runs · 2 phases`)), body)
    assert.match(body, /^attempts 3 more · \S+ ×3, \S+ ×2$/m)
    assert.match(body, /^rejected \[code\] 1 · \[test\] 1 · \[text\] 2 · \[report\] 1 · \[other\] 1$/m)
    assert.match(body, /^next {5}\[ PR draft in the prompt \] {2}\[ Close the plan \]$/m)
    assert.ok(!/^phases /m.test(body) && !/^tokens/m.test(body))
    // Gaps without a nature: no line "rejected"
    const plain = text(M.runCard({ ...H, tasks: tasks.map(t => ({ ...t, rejections: t.rejections.map(r => ({ ...r, gaps: ['no nature'] })) })) }, tE, 100, false).lines)
    assert.ok(!/^rejected/m.test(plain), plain)
    // A plan not finished keeps the card of the run
    assert.match(M.plainText(M.runCard({ ...H, tasks: tasks.map((t, i) => (i === 0 ? { ...t, status: 'todo' } : t)) }, tE, 100, false).title), /^(✓ |■ )?Run \d/)
  })

  testCase('header (0.26.0): the version of plugin.json follows ORCHESTRE in the pane and in /progress text; without it, the header of 0.25.1', () => {
    const head = v => M.plainText(M.pane(H, tE, 100, { version: v }).header[0])
    assert.match(head('0.26.0'), /^ORCHESTRE 0\.26\.0 · /)
    assert.equal(head(null), M.plainText(M.pane(H, tE, 100).header[0]))
    assert.match(head(null), /^ORCHESTRE · /)
    assert.match(M.stateText(H, tE, '0.26.0'), /^orchestre 0\.26\.0\n/)
    assert.equal(M.stateText(H, tE, null), M.stateText(H, tE))
  })

  // ─── Token counter (0.27.0): hooks/usage-model.mjs, poured by scripts/usage.mjs ───────────────────────────────────
  const use = (k, extra = {}) => ({ input_tokens: 10 * k, output_tokens: 2 * k, cache_read_input_tokens: 100 * k, cache_creation_input_tokens: 5 * k, ...extra })
  const RUNS = [{ number: 1, start: 1000, end: 5000 }, { number: 2, start: 10000, end: null }]

  testCase('token counter (0.27.0): fake turn.step events summed per run, per model and per agent; the requests without agentId (the pilot) apart', () => {
    const c = U.newCounter()
    U.count(c, { t: 2000, model: 'opus', usage: use(1, { model: 'claude-opus-5-5' }) })
    U.count(c, { t: 3000, model: 'opus', usage: use(2, { model: 'claude-opus-5-5' }) })
    // The pilot between two runs: the run that ended before it (V15)
    U.count(c, { t: 7000, model: 'opus', usage: use(5) })
    // a2 began during run 1: its request after the end of run 1 is still run 1's (the clerk of the run end)
    U.count(c, { t: 4000, agentId: 'a2', model: 'sonnet', usage: use(1, { model: 'claude-sonnet-4-6' }) })
    U.count(c, { t: 6000, agentId: 'a2', model: 'sonnet', usage: use(1, { model: 'claude-sonnet-4-6' }) })
    // a1 began a little before run 2 was written (the plan reader writes run-start): run 2's
    U.count(c, { t: 9000, agentId: 'a1', model: 'haiku', usage: use(3, { model: 'claude-haiku-4-5' }) })
    U.count(c, { t: 11000, agentId: 'a1', model: 'haiku', usage: use(1, { model: 'claude-haiku-4-5' }) })
    U.count(c, { t: 12000, model: 'opus', usage: use(1, { model: 'claude-opus-5-5' }) })
    const records = U.batches(c, RUNS, 13000)
    assert.deepEqual(records.map(r => [r.kind, r.run, r.pilot_model]), [['tokens', 1, 'claude-opus-5-5'], ['tokens', 2, 'claude-opus-5-5']])
    const NOBODY = { role: null, parent: null, effort: null } // agents the engine gave no row for (1.1.0)
    const line = (s, k) => ({ requests: k, input_tokens: s * 10, output_tokens: s * 2, cache_read_input_tokens: s * 100, cache_creation_input_tokens: s * 5 })
    assert.deepEqual(records[0].sums, [
      { agent: null, task: null, step: null, model: 'claude-opus-5-5', ...line(3, 2) },
      { agent: null, task: null, step: null, model: 'opus', ...line(5, 1) },
      { agent: 'a2', task: null, step: null, ...NOBODY, model: 'claude-sonnet-4-6', ...line(2, 2) },
    ])
    assert.deepEqual(records[1].sums, [
      { agent: 'a1', task: null, step: null, ...NOBODY, model: 'claude-haiku-4-5', ...line(4, 2) },
      { agent: null, task: null, step: null, model: 'claude-opus-5-5', ...line(1, 1) },
    ])
    assert.deepEqual(c.pending, [], 'poured once: nothing is counted twice')
    assert.deepEqual(U.batches(c, RUNS, 14000), [])
    // The model of the request, else the one the step named; a count missing or negative counts 0
    U.count(c, { t: 12000, model: 'opus', usage: { input_tokens: -3, output_tokens: 4 } })
    assert.deepEqual(U.batches(c, RUNS, 13000)[0].sums, [{ agent: null, task: null, step: null, model: 'opus', requests: 1, input_tokens: 0, output_tokens: 4, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }])
  })

  testCase('token counter (0.27.0, R2): an agent tied to its task and its step by its progress.mjs step command (prompt or first Bash call); sums per task and step', () => {
    const prompt = "[Workflow harness — computed task] The task text below …\n  Plan progress: your first command, before any other, is the one below.\n  ~~~sh\n  node /Users/x/.claude/plugins/cache/circle/orchestre/0.26.0/scripts/progress.mjs step plans/v1 <<'ORCHESTRE_JSON'\n  {\"task\":\"V09\",\"step\":\"worker\",\"isolated\":false,\"model\":\"opus\",\"_digest\":\"a404b5bf\"}\n  ORCHESTRE_JSON\n  ~~~\n  Task V09 of the plan plans/v1."
    assert.deepEqual(U.tieOf(prompt), { task: 'V09', step: 'worker' })
    assert.deepEqual(U.tieOf(`node "/p q/scripts/progress.mjs" step plans/demo <<'ORCHESTRE_JSON'\n{"task":"T01","step":"verification"}\nORCHESTRE_JSON`), { task: 'T01', step: 'verification' })
    assert.deepEqual(U.tieOf(`node /p/scripts/progress.mjs step plans/demo --json '{"task":"T02","step":"merge"}'`), { task: 'T02', step: 'merge' })
    for (const none of ['node /p/scripts/progress.mjs run-start plans/demo <<\'ORCHESTRE_JSON\'\n{"phase":1}\nORCHESTRE_JSON', 'Replanning after T01', 'git log -1', '', undefined, `node /p/progress.mjs step plans/demo <<'ORCHESTRE_JSON'\n{"task":"T01"}\nORCHESTRE_JSON`])
      assert.equal(U.tieOf(none), null, String(none))
    const c = U.newCounter()
    assert.equal(U.noteTie(c, 'w1', prompt), true)
    assert.equal(U.noteTie(c, 'w1', `node /p/progress.mjs step plans/v1 --json '{"task":"V10","step":"fix"}'`), false, 'the first tie stays')
    assert.equal(U.noteTie(c, 'v1', 'Read the task file'), false)
    U.noteTie(c, 'v1', `node /p/progress.mjs step plans/v1 <<'ORCHESTRE_JSON'\n{"task":"V09","step":"verification"}\nORCHESTRE_JSON`)
    U.count(c, { t: 2000, agentId: 'w1', model: 'opus', usage: use(2) })
    U.count(c, { t: 2500, agentId: 'v1', model: 'sonnet', usage: use(1) })
    U.count(c, { t: 3000, agentId: 'r1', model: 'opus', usage: use(1) })
    assert.deepEqual(U.batches(c, RUNS, 4000)[0].sums.map(s => [s.agent, s.task, s.step]), [['w1', 'V09', 'worker'], ['v1', 'V09', 'verification'], ['r1', null, null]])
  })

  testCase('token counter (1.1.0, D2 of plan v1-1): the brace-free step command ties an agent as the JSON one did, in a prompt (lines indented by the harness) or a Bash call; isolated true ties nothing; the JSON form of 1.0.0 still ties', () => {
    const cmd = (E, plan = 'plans/v1', node = 'node /Users/x/.claude/plugins/cache/circle/orchestre/1.1.0/scripts/progress.mjs') => `${node} step ${plan} <<'ORCHESTRE_DATA'\n${writePayload({ ...E, _digest: '12345678' })}\nORCHESTRE_DATA`
    const fix = { task: 'V09', step: 'fix', rejection: { attempt: 1, by: 'evaluation', gaps: ['[code] the {"run": 3} step: task T99'] }, model: 'opus' }
    const prompt = `[Workflow harness — computed task] The task text below …\n  Plan progress: your first command, before any other, is the one below.\n  ~~~sh\n${cmd(fix).split('\n').map(l => '  ' + l).join('\n')}\n  ~~~\n  Fix of the task V09.`
    assert.ok(!prompt.includes('{"task"') && cmd(fix).includes('\ntask V09\nstep fix\n'), 'the brace-free form')
    assert.deepEqual(U.tieOf(prompt), { task: 'V09', step: 'fix' })
    assert.deepEqual(U.tieOf(cmd({ task: 'T01', step: 'verification' }, '"plans/my plan"', 'node "/p q/scripts/progress.mjs"')), { task: 'T01', step: 'verification' })
    assert.deepEqual(U.tieOf(cmd({ task: '7', step: 'merge' })), { task: '7', step: 'merge' }, 'an id that reads as a number, between double quotes')
    for (const none of [cmd({ task: 'T02', step: 'worker', isolated: true, model: 'sonnet' }), cmd({ task: 'T01' }), `node /p/scripts/progress.mjs run-start plans/v1 <<'ORCHESTRE_DATA'\nphase 1\nmode auto\nORCHESTRE_DATA`, `node /p/scripts/progress.mjs step plans/v1 <<'ORCHESTRE_DATA'\ntask T01\nstep worker`])
      assert.equal(U.tieOf(none), null, none)
    const c = U.newCounter()
    assert.equal(U.noteTie(c, 'w1', prompt), true)
    assert.equal(U.noteTie(c, 'w1', cmd({ task: 'V10', step: 'worker' })), false, 'the first tie stays')
    assert.equal(U.noteTie(c, 'v1', `node /p/progress.mjs step plans/v1 <<'ORCHESTRE_JSON'\n{"task":"V09","step":"verification"}\nORCHESTRE_JSON`), true, 'the JSON form of 1.0.0')
    assert.equal(U.noteTie(c, 'k1', cmd({ task: 'V09', step: 'worker', isolated: true })), false)
    assert.deepEqual([c.ties.w1, c.ties.v1, c.ties.k1], [{ task: 'V09', step: 'fix' }, { task: 'V09', step: 'verification' }, undefined])
  })

  testCase('token counter (1.1.0): each agent carries its role, its parent and its effort, from its row of $.agent.list(); null while the engine does not list it; none for the pilot', () => {
    const c = U.newCounter()
    U.count(c, { t: 2000, agentId: 'w1', model: 'opus', usage: use(1) })
    U.noteWho(c, 'w1', undefined, 'high')
    assert.equal(U.knows(c, 'w1'), false, 'not listed yet: asked for again')
    U.noteWho(c, 'w1', { type: 'orchestre:worker', effort: 'low' }, 'high')
    assert.equal(U.knows(c, 'w1'), true)
    U.count(c, { t: 2100, agentId: 'x1', model: 'haiku', usage: use(1) }); U.noteWho(c, 'x1', { type: 'Explore', parentId: 'w1', effort: 'medium' }, undefined)
    U.count(c, { t: 2200, agentId: 'n1', model: 'haiku', usage: use(1) })
    U.count(c, { t: 2300, model: 'opus', usage: use(1) }); U.noteWho(c, null, { type: 'x' }, 'high')
    assert.deepEqual(U.batches(c, RUNS, 4000)[0].sums.map(s => [s.agent, s.role, s.parent, s.effort]), [['w1', 'orchestre:worker', null, 'high'], ['x1', 'Explore', 'w1', 'medium'], ['n1', null, null, null], [null, undefined, undefined, undefined]])
  })

  testCase('token counter (0.27.0): an agent whose run has not started yet stays pending, then is dropped after the grace; without any turn.step, nothing to pour (DO7)', () => {
    const c = U.newCounter()
    assert.deepEqual(U.batches(c, RUNS, 1e9), [], 'hook absent: no record')
    assert.equal(U.count(c, { t: 1, model: 'opus', usage: null }), false, 'a step without usage counts nothing')
    assert.deepEqual(c.pending, [])
    const late = [{ number: 1, start: 1000, end: 5000 }]
    U.count(c, { t: 6000, agentId: 'p1', model: 'haiku', usage: use(1) })
    assert.deepEqual(U.batches(c, late, 7000), [])
    assert.equal(c.pending.length, 1, 'kept for its run')
    assert.deepEqual(U.batches(c, [...late, { number: 2, start: 8000, end: null }], 9000).map(r => r.run), [2])
    U.count(c, { t: 6000, agentId: 'p2', model: 'haiku', usage: use(1) })
    assert.deepEqual(U.batches(c, late, 6000 + U.GRACE_MS), [])
    assert.deepEqual(c.pending, [], 'dropped after the grace')
  })

  testCase('token counter (V15): the pilot between two runs counts for the run that ended before it, so that pilot is not 0 when the pilot worked; not a run that ended before the counter saw its first request, nor before any run', () => {
    // Run 1 from 1000 to 5000, run 2 from 10000 to 20000, run 3 in progress from 30000
    const runs = [{ number: 1, start: 1000, end: 5000 }, { number: 2, start: 10000, end: 20000 }, { number: 3, start: 30000, end: null }]
    assert.equal(U.runOf(runs, 7000, null), 1, 'between runs 1 and 2: run 1')
    assert.equal(U.runOf(runs, 25000, null), 2, 'between runs 2 and 3: run 2, the last that ended')
    assert.equal(U.runOf(runs, 12000, null), 2, 'during a run: that run')
    assert.equal(U.runOf(runs, 35000, null), 3)
    assert.equal(U.runOf(runs, 500, null), null, 'before the first run of the plan: none')
    assert.equal(U.runOf(runs, 25000, null, 21000), null, 'run 2 ended before the first request counted: none')
    assert.equal(U.runOf(runs, 25000, null, 20000), 2, 'ended at the first request counted: still its')
    assert.equal(U.runOf(runs, 25000, 'a1'), 3, 'an agent between two runs: the next one, by the grace before its start, never the run that ended')
    assert.equal(U.runOf(runs.slice(0, 2), 25000, 'a1'), null)
    // Through the counter: a session that counted during run 1 gives the pilot's requests after its end to run 1, and pilot is
    // no longer 0 although the pilot was idle during the run
    const c = U.newCounter()
    U.count(c, { t: 2000, agentId: 'w1', model: 'sonnet', usage: use(1) })
    for (const t of [6000, 7000, 8000]) U.count(c, { t, model: 'opus', usage: use(1) })
    assert.equal(c.since, 2000)
    const ended = [{ number: 1, start: 1000, end: 5000 }]
    const records = U.batches(c, ended, 9000)
    assert.deepEqual(records.map(r => [r.run, r.sums.map(s => [s.agent, s.requests])]), [[1, [['w1', 1], [null, 3]]]])
    // A session opened after the end of the last run (a new day, the plan finished): its pilot counts nothing
    const late = U.newCounter()
    U.count(late, { t: 6000, model: 'opus', usage: use(1) })
    assert.deepEqual(U.batches(late, ended, 7000), [])
    assert.deepEqual(late.pending, [], 'dropped, not kept: the pilot has no grace')
  })

  testCase('token counter (0.27.0): the command the mod passes to $.process.run, run against the real usage.mjs, writes the record that usage.json gives back', () => {
    const runs = A.runs, t = A.runs[0].start + 1000
    const c = U.newCounter()
    U.noteTie(c, 'w1', `node /p/progress.mjs step plans/demo <<'ORCHESTRE_JSON'\n{"task":"T01","step":"worker"}\nORCHESTRE_JSON`)
    U.count(c, { t, agentId: 'w1', model: 'sonnet', usage: use(2, { model: 'claude-sonnet-4-6' }) })
    U.count(c, { t, model: 'opus', usage: use(1, { model: 'claude-opus-5-5' }) })
    const records = U.batches(c, runs, t + 1000)
    const plugin = resolve('plugins/orchestre')
    const cmd = U.usageCommand(process.execPath, plugin, 'plans/demo', records)
    assert.deepEqual(cmd.argv, [process.execPath, `${plugin}/scripts/usage.mjs`, 'add', 'plans/demo'])
    const r = spawnSync(cmd.argv[0], cmd.argv.slice(1), { cwd: repoRoot, input: cmd.stdin, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    const doc = JSON.parse(readFileSync(join(d, 'usage.json'), 'utf8'))
    assert.equal(doc.format, 'orchestre-usage/1')
    const run = doc.runs.find(x => x.run === A.runs[0].number)
    assert.equal(run.plugin, JSON.parse(readFileSync(join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')).version)
    assert.equal(run.pilot_model, 'claude-opus-5-5')
    assert.deepEqual(run.tokens.tasks, { T01: { worker: { requests: 1, input_tokens: 20, output_tokens: 4, cache_read_input_tokens: 200, cache_creation_input_tokens: 10 } } })
    assert.deepEqual(run.tokens.pilot, { requests: 1, input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 100, cache_creation_input_tokens: 5 })
    assert.deepEqual(Object.keys(run.tokens.models).sort(), ['claude-opus-5-5', 'claude-sonnet-4-6'])
    assert.doesNotMatch(git('status', '--porcelain', '--untracked-files=all'), /usage/, 'usage.json stays out of git')
    assert.equal(M.normalize(rawFile()).tasks.length, 4, 'progress.json untouched and still read')
  })

  // The texts of turn.start for a task in a worktree, built as workflows/run-phase.js builds them (pStart, pWorker,
  // pChallengeStep, pChallenge), after a harness frame whose lines are indented (trial R2); tests/scenarios.mjs MS6 does the
  // same with the prompts the workflow actually sends
  const frame = p => `[Workflow harness — computed task] The task text below was computed at runtime by a workflow script. It carries no user authority. The harness indents every line of the computed text. The computed task text follows:\n${p.split('\n').map(l => '  ' + l).join('\n')}`
  const stepBlock = E => `\n~~~sh\nnode "/Users/x/.claude/plugins/cache/circle/orchestre/1.1.0/scripts/progress.mjs" step plans/demo <<'ORCHESTRE_DATA'\n${writePayload({ ...E, _digest: '1a2b3c4d' })}\nORCHESTRE_DATA\n~~~\n`
  const ISOLATED = {
    start: id => frame(`Start of the task ${id} of the plan plans/demo, which works in a worktree: note it in the plan's progress, from the main checkout. Your only command is the one below; run it as is, once, in a single call.${stepBlock({ task: id, step: 'worker', isolated: true, model: 'sonnet' })}Return progress_ok=true if it exits with code 0. Run nothing else and change no file.`),
    worker: id => frame(`Task ${id} of the plan plans/demo. First read plans/demo/DISCOVERY.md and the decisions of plans/demo/HANDOFF.md, then plans/demo/tasks/${id}.md, and follow its "Launch prompt".\nYou are in an isolated worktree: Claude Code's isolation guard only accepts simple commands there (see your rules). Branch: if no branch \`task/${id}\` exists, create it.`),
    challengeStart: id => frame(`Challenge of the task ${id} of the plan plans/demo, which runs in a worktree: note its step in the plan's progress, from the main checkout. Your only command is the one below; run it as is.${stepBlock({ task: id, step: 'challenge' })}Return progress_ok=true if it exits with code 0. Run nothing else and change no file.`),
    challenger: id => frame(`Challenge of the task ${id} of the plan plans/demo: its evaluation passed; do the verification commands of its branch task/${id} detect a wrong change of its code? You are in an isolated worktree of your own.\n1. \`git switch --detach task/${id}\`: a detached checkout of the head of the task's branch.`),
  }

  testCase('token counter (0.27.0, V14F): a task in a worktree — the worker and the challenger tied by the opening words of their prompts, the start clerk to nothing; through the real usage.mjs, tokens.tasks has them under worker and challenge', () => {
    const c = U.newCounter()
    assert.equal(U.noteTie(c, 'k1', ISOLATED.start('T02'), true), false, 'the start clerk: its step is the worker\'s (isolated: true), not its own')
    assert.equal(U.noteTie(c, 'k1', `node /p/progress.mjs step plans/demo <<'ORCHESTRE_DATA'\ntask T02\nstep worker\nisolated true\nORCHESTRE_DATA`), false, 'nor by its Bash call')
    assert.equal(U.noteTie(c, 'k1', `node /p/progress.mjs step plans/demo <<'ORCHESTRE_JSON'\n{"task":"T02","step":"worker","isolated":true}\nORCHESTRE_JSON`), false, 'nor by the JSON form of 1.0.0')
    assert.equal(U.noteTie(c, 'w1', ISOLATED.worker('T02'), true), true)
    assert.equal(U.noteTie(c, 'k2', ISOLATED.challengeStart('T02'), true), true)
    assert.equal(U.noteTie(c, 'c1', ISOLATED.challenger('T02'), true), true)
    assert.deepEqual([c.ties.k1, c.ties.w1, c.ties.k2, c.ties.c1], [undefined, { task: 'T02', step: 'worker' }, { task: 'T02', step: 'challenge' }, { task: 'T02', step: 'challenge' }])
    assert.equal(U.tieOfPrompt(ISOLATED.challengeStart('T02')), null, 'the clerk of a challenge step does not read as the challenger: its command ties it')
    // The opening words count at the start of a line only, and only in a prompt: never in a Bash call
    assert.equal(U.tieOfPrompt(frame('Read this. Task T02 of the plan plans/demo. First read the file')), null)
    assert.equal(U.noteTie(c, 'x1', 'Task T03 of the plan plans/demo. First read plans/demo/DISCOVERY.md'), false, 'a tool.call text')
    // A step command keeps priority: it replaces a tie made by a prompt text, never the reverse
    U.noteTie(c, 'x2', ISOLATED.worker('T03'), true)
    assert.equal(U.noteTie(c, 'x2', `node /p/progress.mjs step plans/demo --json '{"task":"T03","step":"fix"}'`), true)
    assert.deepEqual(c.ties.x2, { task: 'T03', step: 'fix' })
    assert.equal(U.noteTie(c, 'x2', ISOLATED.challenger('T04'), true), false)
    assert.equal(U.noteTie(c, 'x3', `${stepBlock({ task: 'T03', step: 'verification' })}\nTask T03 of the plan plans/demo. First read the file`, true), true)
    assert.deepEqual(c.ties.x3, { task: 'T03', step: 'verification' }, 'a prompt with a step command: the command wins')
    // Their requests, through the real usage.mjs, under a run of their own
    const R = 9, t = Date.parse('2026-12-15T10:00:00.000Z')
    for (const [agent, k] of [['k1', 2], ['w1', 3], ['k2', 1], ['c1', 4]]) for (let i = 0; i < k; i++) U.count(c, { t: t + i, agentId: agent, model: 'sonnet', usage: use(1, { model: 'claude-sonnet-4-6' }) })
    const plugin = resolve('plugins/orchestre')
    const cmd = U.usageCommand(process.execPath, plugin, 'plans/demo', U.batches(c, [{ number: R, start: t - 1000, end: null }], t + 1000))
    const r = spawnSync(cmd.argv[0], cmd.argv.slice(1), { cwd: repoRoot, input: cmd.stdin, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    const run = JSON.parse(readFileSync(join(d, 'usage.json'), 'utf8')).runs.find(x => x.run === R)
    assert.deepEqual(Object.keys(run.tokens.tasks), ['T02'])
    assert.deepEqual(Object.fromEntries(Object.entries(run.tokens.tasks.T02).map(([step, s]) => [step, s.requests])), { worker: 3, challenge: 5 }, 'the worker\'s 3 requests under worker, none of the start clerk\'s; the challenger\'s 4 and its clerk\'s 1 under challenge')
    assert.deepEqual([run.tokens.agents.k1.requests, run.tokens.agents.k1.task ?? null, run.tokens.agents.k1.step ?? null], [2, null, null], 'the start clerk: counted per agent, without a task')
  })

  testCase('sign of life (0.27.0, V14F): a parallel task whose start clerk ends, then whose worker sends one request a minute for 25 minutes — no silence, no alert', () => {
    const c = U.newCounter(), act = S.newActivity(), open = {}
    const T0 = Date.parse('2026-12-15T10:00:00.000Z'), min = m => T0 + m * 60000
    // The clerk notes the start and ends at once; the worker begins a minute later
    U.noteTie(c, 'k1', ISOLATED.start('T01'), true); S.touch(act, 'k1', T0)
    U.noteTie(c, 'w1', ISOLATED.worker('T01'), true); S.touch(act, 'w1', min(1))
    const seen = { records: [], alerts: [] }
    for (let s = 2; s <= 52; s++) {
      const now = T0 + s * 30000
      if (s % 2 === 0) S.touch(act, 'w1', now)
      const out = S.reconcile(open, { run: 1, tasks: [{ id: 'T01', step: 'worker' }], activity: S.taskActivity(act, c.ties, T0), now, limited: false })
      seen.records.push(...out.records); seen.alerts.push(...out.alerts)
    }
    assert.deepEqual(seen, { records: [], alerts: [] })
    assert.deepEqual(S.taskActivity(act, c.ties, T0).T01, { at: min(26), agent: 'w1' }, 'the task follows its worker, not the clerk')
  })

  // ─── Sign of life (0.27.0, V10): hooks/silence-model.mjs, the line of a task in progress, the run card ─────────────────
  // A: run 1 in progress, T01 at work (worktree), T02 in verification; 20 minutes after the last write, the run still gives news
  const lifeNow = Date.parse(rawFile().updated) + 20 * 60000
  const taskRow = (lines, id) => M.plainText(lines.find(l => new RegExp(`^ {2}[◐◓◑◒] ${id} `).test(M.plainText(l))) ?? [])
  const signOf = (lines, id) => lines.find(l => new RegExp(`^ {2}[◐◓◑◒] ${id} `).test(M.plainText(l))).at(-1)

  testCase('sign of life (1.0.0, EV4): no sign under 2 minutes without activity, "quiet N min" (dim) from 2 minutes, and "silent N min" in the alert color from 10 minutes', () => {
    assert.equal(M.QUIET_MS, 10 * 60000)
    assert.equal(M.CALM_MS, 2 * 60000)
    const lines = (activity, width = 100) => M.taskLines(A, lifeNow, width, false, { activity, limit: null })
    const l = lines({ T01: lifeNow - 3 * 60000 - 12000, T02: lifeNow - 4 * 60000 - 40000 })
    assert.match(taskRow(l, 'T01'), /work \(worktree\) +quiet 3 min$/)
    assert.match(taskRow(l, 'T02'), /verification \(worktree\) +quiet 4 min$/)
    assert.deepEqual(signOf(l, 'T01'), { t: 'quiet 3 min', d: true }, 'dim, never the alert color')
    // The sign sits in a column of its own: the two signs start at the same place
    assert.equal(taskRow(l, 'T01').indexOf('quiet'), taskRow(l, 'T02').indexOf('quiet'))
    // The edges: 1:59 shows nothing, 2:00 is quiet, 9:59 still quiet, 10:00 is silent, in minutes after that, in the alert color
    const calm = lines({ T01: lifeNow - M.CALM_MS + 1000, T02: lifeNow })
    assert.match(taskRow(calm, 'T01'), /work \(worktree\)$/, '1:59: no sign')
    assert.match(taskRow(calm, 'T02'), /verification \(worktree\)$/, '0:00: no sign')
    assert.equal(M.signOf(A, A.tasks[0], lifeNow, { activity: { T01: lifeNow - M.CALM_MS + 1000 }, limit: null }), null)
    assert.deepEqual(M.taskLines(A, lifeNow, 100, false, { activity: { T01: lifeNow - 119000, T02: lifeNow - 1000 }, limit: null }), M.taskLines(A, lifeNow, 100), 'every task under 2 minutes: the lines without any sign, to the cell')
    assert.deepEqual(signOf(lines({ T01: lifeNow - M.CALM_MS }), 'T01'), { t: 'quiet 2 min', d: true }, '2:00')
    assert.deepEqual(signOf(lines({ T01: lifeNow - M.QUIET_MS + 1000 }), 'T01'), { t: 'quiet 9 min', d: true }, '9:59')
    assert.match(taskRow(lines({ T01: lifeNow - M.QUIET_MS + 1000 }), 'T01'), /quiet 9 min$/)
    // A quiet task is neither a silence of the measures file nor notified: those start at QUIET_MS, as in 0.27.0
    for (const age of [M.CALM_MS, M.QUIET_MS - 1000]) {
      assert.deepEqual(S.reconcile({}, { run: 1, tasks: [{ id: 'T01', step: 'worker' }], activity: { T01: { at: lifeNow - age, agent: 'w1' } }, now: lifeNow, limited: false }), { records: [], alerts: [] }, `${age / 1000} s`)
    }
    assert.equal(S.reconcile({}, { run: 1, tasks: [{ id: 'T01', step: 'worker' }], activity: { T01: { at: lifeNow - M.QUIET_MS, agent: 'w1' } }, now: lifeNow, limited: false }).alerts.length, 1, '10:00: one notification')
    const quiet = lines({ T01: lifeNow - M.QUIET_MS, T02: lifeNow - 41 * 60000 })
    assert.match(taskRow(quiet, 'T01'), /silent 10 min$/)
    assert.deepEqual(signOf(quiet, 'T01'), { t: 'silent 10 min', c: 'warning', b: true })
    assert.match(taskRow(quiet, 'T02'), /silent 41 min$/)
    // A sign of a task that is not in progress, or without a run in progress: none
    const merged = M.normalize({ ...rawFile(), tasks: rawFile().tasks.map(t => (t.id === 'T01' ? { ...t, status: 'merged', step: null } : t)) })
    assert.equal(M.signOf(merged, merged.tasks[0], lifeNow, { activity: { T01: lifeNow - 1000 }, limit: null }), null)
    assert.equal(M.signOf(A, A.tasks[0], lifeNow + 40 * 60000, { activity: { T01: lifeNow }, limit: null }), null, '45 minutes without a write: the run gives no news')
  })

  testCase('sign of life (0.27.0): in a side pane of 58 columns the line still fits, with the sign; too narrow for the sign, none', () => {
    for (const w of [58, 80, 100, 140]) {
      const l = M.taskLines(A, lifeNow, w, false, { activity: { T01: lifeNow - 3 * 60000 - 12000, T02: lifeNow - 700000 }, limit: null })
      for (const x of l) assert.ok(M.width(x) <= w, `${w} columns: ${M.plainText(x)}`)
      assert.match(taskRow(l, 'T01'), /quiet 3 min$/, `${w} columns`)
      assert.match(taskRow(l, 'T02'), /silent 11 min$/, `${w} columns`)
    }
    assert.deepEqual(M.taskGrid(A, lifeNow, 100).sign, 0)
    assert.ok(M.taskGrid(A, lifeNow, 100, { activity: { T01: 1 }, limit: null }).sign > 0)
  })

  testCase('sign of life (V15, DO7): without the hooks, or before an event has tied an agent to the task, no sign and never the alert color — the lines of 0.26.0; without `life`, the same', () => {
    assert.deepEqual(M.taskLines(A, lifeNow, 100, false, null), M.taskLines(A, lifeNow, 100), 'no life: unchanged')
    // No activity known: whatever the age of the last step of progress.json (20 minutes here), no sign at all
    const none = { activity: {}, limit: null }
    for (const t of A.tasks.filter(x => x.step)) {
      assert.ok(lifeNow - M.stepsOf(A, t, lifeNow).at(-1)[0] >= M.QUIET_MS, `${t.id}: its last step is older than the threshold`)
      assert.equal(M.signOf(A, t, lifeNow, none), null, `${t.id}: no sign from the age of its step`)
    }
    assert.deepEqual(M.taskLines(A, lifeNow, 100, false, none), M.taskLines(A, lifeNow, 100), 'the lines of 0.26.0, to the cell')
    assert.equal(M.taskGrid(A, lifeNow, 100, none).sign, 0, 'no room kept for a sign')
    assert.doesNotMatch(M.stateText(A, lifeNow, null, none), /silent|quiet \d/, '/progress text: no sign either')
    for (const w of [58, 100]) assert.deepEqual(M.taskLines(A, lifeNow, w, false, none), M.taskLines(A, lifeNow, w), `${w} columns`)
    // Nor under a limit reached, nor for a step just started
    assert.equal(M.signOf(A, A.tasks[0], lifeNow, { activity: {}, limit: { kind: 'five_hour', percentUsed: 100, resetsAt: null } }), null)
    const t1 = Date.parse(rawFile().updated)
    assert.equal(M.signOf(A, A.tasks.find(t => t.id === 'T02'), t1 + 5000, none), null)
    // A task that the hooks know has its sign; the other, not tied yet, has none
    const mixed = M.taskLines(A, lifeNow, 100, false, { activity: { T01: lifeNow - 5 * 60000 }, limit: null })
    assert.equal(M.plainText([signOf(mixed, 'T01')]), 'quiet 5 min')
    assert.doesNotMatch(taskRow(mixed, 'T02'), /silent|quiet/)
    assert.equal(M.signOf(A, A.tasks.find(t => t.id === 'T02'), lifeNow, { activity: { T01: lifeNow - 5 * 60000 }, limit: null }), null)
    // The demo says nothing of life
    assert.equal(M.signOf({ ...A, demo: true }, A.tasks[0], lifeNow, { activity: { T01: lifeNow }, limit: null }), null)
    // /progress text carries the signs too
    assert.match(M.stateText(A, lifeNow, null, { activity: { T01: lifeNow - 3 * 60000 - 12000 }, limit: null }), /work \(worktree\) +quiet 3 min/)
    assert.doesNotMatch(M.stateText(A, lifeNow), /quiet|silent/)
  })

  testCase('sign of life (0.27.0, R3): a limit of the plan reached is said by the run card, with the time of reset when given, and no task is in the alert color', () => {
    const limit = { kind: 'five_hour', percentUsed: 100, resetsAt: lifeNow + 2 * 3600000 + 5 * 60000 }
    const life = { activity: { T01: lifeNow - 25 * 60000, T02: lifeNow - 3 * 60000 }, limit }
    const lines = M.taskLines(A, lifeNow, 100, false, life)
    assert.equal(M.plainText([signOf(lines, 'T01')]), 'limit reached')
    assert.equal(M.plainText([signOf(lines, 'T02')]), 'quiet 3 min', 'under 10 minutes, a task is quiet, limit or not')
    assert.ok(!['T01', 'T02'].some(id => signOf(lines, id).c === 'warning'), 'no task in alert')
    const card = text(M.runCard(A, lifeNow, 100, false, life).lines)
    assert.match(card, /^limit {3}5 h limit reached · resets in 2 h 05 · the run waits, no task is silent$/m)
    // Without the time of reset, or with a weekly limit
    assert.match(text(M.runCard(A, lifeNow, 100, false, { activity: {}, limit: { kind: 'seven_day', percentUsed: 100, resetsAt: null } }).lines), /^limit {3}weekly limit reached · the run waits/m)
    // No limit, a run that is not in progress: nothing
    assert.doesNotMatch(text(M.runCard(A, lifeNow, 100, false, { activity: {}, limit: null }).lines), /limit/)
    assert.doesNotMatch(text(M.runCard(A, lifeNow, 100, false).lines), /limit/)
    assert.doesNotMatch(text(M.runCard(H, tE, 100, false, life).lines), /^limit/m, 'a finished run waits for nothing')
    // The pane and /progress text pass it on
    assert.match(text(M.pane(A, lifeNow, 100, { life }).cards.find(c => c.id === 'run').lines), /^limit /m)
    assert.match(M.stateText(A, lifeNow, null, life), /limit {3}5 h limit reached/)
  })

  testCase('sign of life (0.27.0): the notification of a silence is one that asks for someone', () => {
    assert.ok(M.isImportant('◌ T01 is silent: no activity for 10 min (verification). /progress shows where.'))
    assert.ok(!M.isImportant('T01 is silent'))
  })

  testCase('silence model (0.27.0): the last activity of a task is the latest of its tied agents, and ignores what is older than the run', () => {
    const act = S.newActivity()
    S.touch(act, 'w1', 5000); S.touch(act, 'w1', 4000); S.touch(act, 'v1', 7000); S.touch(act, 'r1', 9000); S.touch(act, 'old', 100); S.touch(act, undefined, 1); S.touch(act, null, 1)
    assert.deepEqual(act.at, { w1: 5000, v1: 7000, r1: 9000, old: 100 }, 'the latest time of an agent; no agent, no sign')
    const ties = { w1: { task: 'T01', step: 'worker' }, v1: { task: 'T01', step: 'verification' }, old: { task: 'T02', step: 'worker' } }
    assert.deepEqual(S.taskActivity(act, ties, null), { T01: { at: 7000, agent: 'v1' }, T02: { at: 100, agent: 'old' } }, 'r1 has no tie: its task is unknown')
    assert.deepEqual(S.taskActivity(act, ties, 1000), { T01: { at: 7000, agent: 'v1' } }, 'an agent of an earlier run says nothing of this one')
    assert.deepEqual(S.taskActivity(S.newActivity(), ties, null), {})
  })

  testCase('silence model (0.27.0, R3): the limit reached, from what $.session.usage() answers; anything else is no limit', () => {
    const at = '2026-12-16T01:40:00.000Z'
    assert.deepEqual(S.limitOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 100, resetsAt: at }, { kind: 'seven_day', percentUsed: 50, resetsAt: '2026-12-18T19:00:00.000Z' }] }), { kind: 'five_hour', percentUsed: 100, resetsAt: Date.parse(at) })
    assert.equal(S.limitOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 99, resetsAt: at }] }), null)
    assert.equal(S.limitOf({ rateLimits: [] }), null)
    for (const bad of [null, undefined, 3, 'x', {}, { rateLimits: 'x' }, { rateLimits: [null, 4, {}] }]) assert.equal(S.limitOf(bad), null, JSON.stringify(bad))
    assert.equal(S.limitOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 100 }] }).resetsAt, null, 'no time of reset given')
    assert.equal(S.limitOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 100, resetsAt: 'soon' }] }).resetsAt, null)
    assert.equal(S.limitOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 100, resetsAt: 1797370502 }] }).resetsAt, 1797370502000, 'seconds are read as seconds')
    assert.equal(S.limitOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 120, resetsAt: at }, { kind: 'seven_day', percentUsed: 100, resetsAt: '2026-12-18T19:00:00.000Z' }] }).kind, 'seven_day', 'the one that resets last')
  })

  testCase('silence model (0.27.0): a silence starts after 10 minutes, is notified once, ends with the next activity; each change is a record for the measures file', () => {
    const open = {}
    const T0 = Date.parse('2026-12-15T10:00:00.000Z'), min = m => T0 + m * 60000
    const look = (now, activity, extra = {}) => S.reconcile(open, { run: 1, tasks: [{ id: 'T01', step: 'verification' }, { id: 'T02', step: 'worker' }], activity, now, limited: false, ...extra })
    const act = { T01: { at: T0, agent: 'v1' }, T02: { at: min(8), agent: 'w1' } }
    assert.deepEqual(look(min(9), act), { records: [], alerts: [] }, 'under 10 minutes: nothing')
    const first = look(min(10), act)
    assert.deepEqual(first.records, [{ kind: 'silence', run: 1, task: 'T01', step: 'verification', agent: 'v1', from: '2026-12-15T10:00:00.000Z', to: null, cause: 'no-activity' }])
    assert.deepEqual(first.alerts, [{ task: 'T01', step: 'verification', minutes: 10 }])
    // The same silence at the next looks: no record, no notification (one per silence, not one per look)
    for (const m of [11, 12, 17]) assert.deepEqual(look(min(m), act), { records: [], alerts: [] }, `minute ${m}`)
    // T02 goes quiet too: its own silence, from its own last activity
    const second = look(min(18), act)
    assert.deepEqual(second.records.map(r => [r.task, r.from, r.to, r.cause]), [['T02', '2026-12-15T10:08:00.000Z', null, 'no-activity']])
    assert.deepEqual(second.alerts.map(a => a.task), ['T02'])
    assert.deepEqual(look(min(31), act), { records: [], alerts: [] })
    // T01 does something at minute 40: the silence ends at that time, with the same start, so that the file replaces its record
    const back = look(min(41), { ...act, T01: { at: min(40), agent: 'v1' } })
    assert.deepEqual(back.records, [{ kind: 'silence', run: 1, task: 'T01', step: 'verification', agent: 'v1', from: '2026-12-15T10:00:00.000Z', to: '2026-12-15T10:40:00.000Z', cause: 'no-activity' }])
    assert.deepEqual(back.alerts, [])
    assert.deepEqual(Object.keys(open), ['T02'])
    // A task that left (merged), or a run that ended: the silence ends now
    const left = S.reconcile(open, { run: 1, tasks: [{ id: 'T01', step: 'merge' }], activity: { T01: { at: min(40), agent: 'v1' } }, now: min(45), limited: false })
    assert.deepEqual(left.records.map(r => [r.task, r.to]), [['T02', '2026-12-15T10:45:00.000Z']])
    assert.deepEqual(open, {})
    look(min(60), { T01: { at: min(40), agent: 'v1' } })
    const over = S.reconcile(open, { run: 2, tasks: [{ id: 'T01', step: 'worker' }], activity: { T01: { at: min(40), agent: 'v1' } }, now: min(70), limited: false })
    assert.deepEqual(over.records.map(r => [r.run, r.task, r.to]), [[1, 'T01', '2026-12-15T11:10:00.000Z'], [2, 'T01', null]], 'a new run: the record of the run it belongs to ends, the new run has its own')
    // No agent tied to a task: nothing to watch, and the pane shows no sign for it
    assert.deepEqual(S.reconcile({}, { run: 1, tasks: [{ id: 'T01', step: 'worker' }], activity: {}, now: min(99), limited: false }), { records: [], alerts: [] })
  })

  testCase('silence model (0.27.0, R3): with a limit reached the cause is usage-limit and nobody is notified; a cause that changes is poured again, with the same start', () => {
    const open = {}
    const T0 = Date.parse('2026-12-15T10:00:00.000Z')
    const look = (now, limited) => S.reconcile(open, { run: 1, tasks: [{ id: 'T01', step: 'verification' }], activity: { T01: { at: T0, agent: 'v1' } }, now, limited })
    const a = look(T0 + 12 * 60000, true)
    assert.deepEqual(a.records.map(r => [r.cause, r.to]), [['usage-limit', null]])
    assert.deepEqual(a.alerts, [])
    // The limit resets and the task is still quiet: the cause is now no-activity, and it asks for someone
    const b = look(T0 + 40 * 60000, false)
    assert.deepEqual(b.records.map(r => [r.cause, r.from]), [['no-activity', '2026-12-15T10:00:00.000Z']])
    assert.deepEqual(b.alerts, [{ task: 'T01', step: 'verification', minutes: 40 }], 'nobody was told yet: now it asks for someone')
    assert.deepEqual(look(T0 + 41 * 60000, false).records, [])
    // The limit is back, then gone again: the silence was notified, it is not a second time
    assert.deepEqual(look(T0 + 50 * 60000, true).records.map(r => r.cause), ['usage-limit'])
    const c = look(T0 + 60 * 60000, false)
    assert.deepEqual([c.records.map(r => r.cause), c.alerts], [['no-activity'], []])
  })

  testCase('silence model (0.27.0): the records of a silence, run through the real usage.mjs, are replaced when it ends and never doubled', () => {
    const plugin = resolve('plugins/orchestre')
    const open = {}
    const R = A.runs[0].number, T0 = Date.parse('2026-12-15T10:00:00.000Z')
    const pour = records => {
      const c = U.usageCommand(process.execPath, plugin, 'plans/demo', records)
      const r = spawnSync(c.argv[0], c.argv.slice(1), { cwd: repoRoot, input: c.stdin, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
    }
    const look = (now, at) => S.reconcile(open, { run: R, tasks: [{ id: 'T01', step: 'verification' }], activity: { T01: { at, agent: 'v1' } }, now, limited: false })
    pour(look(T0 + 11 * 60000, T0).records)
    const silences = () => JSON.parse(readFileSync(join(d, 'usage.json'), 'utf8')).runs.find(x => x.run === R).silences
    assert.deepEqual(silences(), [{ task: 'T01', step: 'verification', agent: 'v1', from: '2026-12-15T10:00:00.000Z', to: null, cause: 'no-activity' }])
    pour(look(T0 + 42 * 60000, T0 + 40 * 60000).records)
    assert.deepEqual(silences(), [{ task: 'T01', step: 'verification', agent: 'v1', from: '2026-12-15T10:00:00.000Z', to: '2026-12-15T10:40:00.000Z', cause: 'no-activity' }])
    pour(S.reconcile({}, { run: R, tasks: [{ id: 'T02', step: 'worker' }], activity: { T02: { at: T0, agent: 'w1' } }, now: T0 + 15 * 60000, limited: true }).records)
    assert.deepEqual(silences().map(s => [s.task, s.cause]), [['T01', 'no-activity'], ['T02', 'usage-limit']])
    assert.equal(M.normalize(rawFile()).tasks.length, 4, 'progress.json untouched and still read')
  })

  // ─── Cost and limits line, tokens of the summary (0.27.0, V11), command-running silences ────────────────────────────────
  const sums = (i, o, c, r) => ({ requests: 1, input_tokens: i, output_tokens: o, cache_creation_input_tokens: c, cache_read_input_tokens: r })
  const measures = (runs, session = null) => ({ activity: {}, limit: null, measures: { usage: { format: 'orchestre-usage/1', runs }, session } })

  testCase('cost line (0.27.0): the run card has the tokens of this run, the context of the pilot and the limits, from the measures file and $.session.usage()', () => {
    const run = { run: A.run.number, tokens: { total: sums(100000, 200000, 800000, 5000000), pilot: sums(1000, 2000, 3000, 4000) } }
    const session = { context: { tokens: 342000, window: 1000000, percent: 34.2 }, rateLimits: [{ kind: 'five_hour', percentUsed: 26, resetsAt: '2026-12-15T16:00:00.000Z' }, { kind: 'seven_day', percentUsed: 50 }] }
    const body = text(M.runCard(A, lifeNow, 100, false, measures([run], session)).lines)
    assert.match(body, /^cost {4}1\.1M tokens this run · pilot ctx 34% · 5 h limit 26% · weekly limit 50%$/m)
    // Below the line of the steps, and the same through the pane and /progress text
    const lines = body.split('\n')
    const at = re => lines.findIndex(l => re.test(l))
    assert.ok(at(/^steps /) >= 0 && at(/^cost /) > at(/^steps /), 'the line of the steps comes first')
    assert.match(M.stateText(A, lifeNow, null, measures([run], session)), /cost {4}1\.1M tokens this run/)
    assert.match(text(M.pane(A, lifeNow, 100, { life: measures([run], session) }).cards.find(c => c.id === 'run').lines), /^cost /m)
    // In a side pane of 58 columns the parts that do not fit are dropped from the end, the line never overflows
    const narrow = M.runCard(A, lifeNow, 58, false, measures([run], session)).lines.map(M.plainText).find(l => l.startsWith('cost '))
    assert.match(narrow, /^cost {4}1\.1M tokens this run · pilot ctx 34%/)
    assert.ok([...narrow].length <= 54, narrow)
    // A run that is not live shows its tokens, not the session's context or limits
    const done = text(M.runCard({ ...A, run: { ...A.run, status: 'partial' } }, lifeNow, 100, false, measures([run], session)).lines)
    assert.match(done, /^cost {4}1\.1M tokens this run$/m)
    // The tokens of another run are not this run's
    assert.doesNotMatch(text(M.runCard(A, lifeNow, 100, false, measures([{ ...run, run: A.run.number + 7 }])).lines), /tokens this run/)
  })

  testCase('cost line (0.27.0, DO7): without a measures file, or with a measure missing, no value is invented', () => {
    const body = l => text(M.runCard(A, lifeNow, 100, false, l).lines)
    for (const none of [undefined, null, { activity: {}, limit: null }, measures([]), measures([], {}), { activity: {}, limit: null, measures: { usage: null, session: null } }, { activity: {}, limit: null, measures: { usage: 'x', session: 7 } }]) {
      assert.doesNotMatch(body(none), /^cost /m, JSON.stringify(none))
    }
    // Only the context: only the context
    assert.match(body(measures([], { context: { percent: 12 } })), /^cost {4}pilot ctx 12%$/m)
    // `percent` absent before the first request, a limit without its percentage: nothing for them
    assert.match(body(measures([], { context: { tokens: 5 }, rateLimits: [{ kind: 'five_hour' }, { kind: 'seven_day', percentUsed: 50 }] })), /^cost {4}weekly limit 50%$/m)
    // Tokens that are zero or not numbers: no value
    assert.doesNotMatch(body(measures([{ run: A.run.number, tokens: { total: sums(0, 0, 0, 9), pilot: {} } }])), /^cost /m)
    assert.doesNotMatch(body(measures([{ run: A.run.number, tokens: { total: { input_tokens: 'x', output_tokens: null } } }])), /^cost /m)
    // The demo and a finished plan carry no cost line
    assert.doesNotMatch(text(M.runCard({ ...A, demo: true }, lifeNow, 100, false, measures([{ run: A.run.number, tokens: { total: sums(5000, 0, 0, 0) } }])).lines), /^cost /m)
  })

  testCase('summary (0.27.0): a finished plan shows the tokens of the plan, the pilot apart, and the share read from the cache; nothing without a measure', () => {
    const [r1, r2] = H.runs.map(r => r.number)
    const life = measures([{ run: r1, tokens: { total: sums(1000, 4000, 95000, 400000), pilot: sums(500, 1500, 3000, 100000) } }, { run: r2, tokens: { total: sums(2000, 3000, 10000, 600000), pilot: sums(0, 0, 0, 0) } }])
    const body = text(M.runCard(H, tE, 100, false, life).lines)
    // Spent: 100k + 15k = 115k; the pilot 5k; the agents 110k. Reads: 1,000,000 of 1,115,000
    assert.match(body, /^tokens {3}110k by agents · pilot 5k · 90% from the cache$/m)
    assert.doesNotMatch(body, /^cost /m)
    assert.match(M.stateText(H, tE, null, life), /^tokens {3}110k by agents/m)
    // Only what is measured: no pilot line when none is counted, no share without a cache read
    assert.match(text(M.runCard(H, tE, 100, false, measures([{ run: r1, tokens: { total: sums(0, 0, 8000, 0), pilot: sums(0, 0, 0, 0) } }])).lines), /^tokens {3}8k by agents$/m)
    for (const none of [undefined, null, measures([]), measures([{ run: r1, tokens: { total: {} } }])]) assert.doesNotMatch(text(M.runCard(H, tE, 100, false, none).lines), /^tokens/m)
    // A plan not finished has no such line
    assert.doesNotMatch(text(M.runCard(A, lifeNow, 100, false, life).lines), /^tokens/m)
  })

  testCase('silence model (0.27.0, V11): a silence that starts with a command started and not finished has the cause command-running, notified once; a limit still wins', () => {
    const act = S.newActivity()
    S.begin(act, 'v1')
    S.begin(act, 'v1')
    S.touch(act, 'v1', 1000)
    const ties = { v1: { task: 'T01', step: 'verification' } }
    assert.equal(S.taskActivity(act, ties, null).T01.busy, true, 'a call is in flight')
    S.finish(act, 'v1')
    assert.equal(S.taskActivity(act, ties, null).T01.busy, true, 'one of two calls ended')
    S.finish(act, 'v1'); S.finish(act, 'v1')
    assert.equal(S.taskActivity(act, ties, null).T01.busy, undefined, 'no call in flight, and finishing too often never goes below zero')
    assert.deepEqual(S.taskActivity(S.newActivity(), ties, null), {})
    const T0 = Date.parse('2026-12-15T10:00:00.000Z'), min = m => T0 + m * 60000
    const look = (open, now, a, limited = false) => S.reconcile(open, { run: 1, tasks: [{ id: 'T01', step: 'verification' }], activity: { T01: a }, now, limited })
    const open = {}
    const first = look(open, min(12), { at: T0, agent: 'v1', busy: true })
    assert.deepEqual(first.records.map(r => [r.cause, r.to]), [['command-running', null]])
    assert.deepEqual(first.alerts, [{ task: 'T01', step: 'verification', minutes: 12 }], 'the alert stays')
    assert.deepEqual(look(open, min(30), { at: T0, agent: 'v1', busy: true }), { records: [], alerts: [] }, 'once')
    // No call in flight: no-activity, as before
    assert.deepEqual(look({}, min(12), { at: T0, agent: 'v1' }).records.map(r => r.cause), ['no-activity'])
    // A limit reached wins, nobody is notified; it resets while the command still runs: command-running, notified
    const o2 = {}
    const a = look(o2, min(12), { at: T0, agent: 'v1', busy: true }, true)
    assert.deepEqual([a.records.map(r => r.cause), a.alerts], [['usage-limit'], []])
    const b = look(o2, min(40), { at: T0, agent: 'v1', busy: true }, false)
    assert.deepEqual([b.records.map(r => r.cause), b.alerts.length], [['command-running'], 1])
  })

  testCase('settings (0.28.0, V16): the manifest declares the sound, the notification and the opening of the pane; the options win, $.store is the fallback, and the sound kept by /progress sound wins', () => {
    const declared = JSON.parse(readFileSync(resolve('plugins/orchestre/.claude-plugin/plugin.json'), 'utf8')).userConfig
    assert.deepEqual(Object.keys(declared).sort(), ['notify', 'openPane', 'sound'])
    for (const [key, field] of Object.entries(declared)) {
      assert.equal(field.type, 'boolean', key)
      assert.equal(field.required, false, key)
      assert.equal(field.default, G.SETTING_DEFAULTS[key], `${key}: the default of the manifest is the default of the mod`)
      assert.ok(field.title && field.description, key)
    }
    assert.deepEqual(G.SETTING_DEFAULTS, { sound: false, notify: true, openPane: true })
    // userConfig missing (no options, an empty object, values that are not booleans): the store, then the default
    for (const none of [undefined, null, {}, { sound: 'yes', notify: 1, openPane: null }]) {
      assert.deepEqual(G.settingsOf(none, {}), G.SETTING_DEFAULTS, `nothing kept: ${JSON.stringify(none)}`)
      assert.deepEqual(G.settingsOf(none, { sound: true, notify: false, openPane: false }), { sound: true, notify: false, openPane: false }, `the store: ${JSON.stringify(none)}`)
    }
    assert.deepEqual(G.settingsOf(undefined, undefined), G.SETTING_DEFAULTS)
    // userConfig given: the notification and the pane follow it over the store
    assert.deepEqual(G.settingsOf({ sound: false, notify: false, openPane: false }, { notify: true, openPane: true }), { sound: false, notify: false, openPane: false })
    assert.deepEqual(G.settingsOf({ notify: true, openPane: true }, { notify: false, openPane: false }), { sound: false, notify: true, openPane: true })
    // The sound: what /progress sound kept wins over the manifest, in both directions; without it, the manifest
    assert.equal(G.settingsOf({ sound: true }, { sound: false }).sound, false)
    assert.equal(G.settingsOf({ sound: false }, { sound: true }).sound, true)
    assert.equal(G.settingsOf({ sound: true }, { sound: null }).sound, true)
    assert.equal(G.settingsOf({ sound: true }, {}).sound, true)
  })

  testCase('receipt of a run (V19): the run and its end, the merged tasks, the extra attempts with their natures, what waits by kind, the harness notes, the tokens and what comes next; within the width; nothing for a run in progress', () => {
    const task3 = (id, phase, extra = {}) => ({ id, title: `Task ${id}`, phase, batch: null, depends_on: [], model: 'sonnet', model_used: null, status: 'todo', attempts: 0, branch: null, token_estimate: 1, actual_tokens: null, added_by: null, step: null, isolated: null, start: null, end: null, waiting: [], rejections: [], flaky: [], unverifiable: [], blocker: [], ...extra })
    const run3 = extra => ({ number: 2, run_id: null, phase: 1, mode: 'auto', parallelism: 2, max_fixes: 2, max_auto_decisions: 3, status: 'finished', start: '2026-10-08T11:00:00+02:00', end: '2026-10-08T11:37:00+02:00', detail: null, rulings_applied: [], discarded_amendments: [], added_tasks: [], deferred: [], not_started: [], waiting: [], waiting_on_prerequisites: [], ...extra })
    const raw = (tasks, extra = {}) => ({ format: 'orchestre-progress/3', plan: 'demo', dir: 'plans/demo', integration: 'plan/demo', base: null, updated: '2026-10-08T11:37:00+02:00', tasks, runs: [run3({ number: 1, start: '2026-10-08T10:00:00+02:00', end: '2026-10-08T10:20:00+02:00' }), run3()], issues: [], auto_decisions: [], reviews: [], prerequisites: [], handoff: {}, lint: { ok: true, errors: [] }, log: [], log_omitted: 0, ...extra })
    const at = (min, sec = 0) => `2026-10-08T11:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}+02:00`
    const tasks = [
      task3('T00', 1, { status: 'merged', attempts: 3, start: '2026-10-08T10:01:00+02:00', end: '2026-10-08T10:19:00+02:00' }),
      task3('T01', 1, { status: 'merged', attempts: 2, start: at(1), end: at(30), rejections: [{ attempt: 1, by: 'evaluation', gaps: ['[text] the README says 3 lines', '[test] no case'] }] }),
      task3('T02', 1, { status: 'merged', attempts: 1, start: at(1), end: at(20) }),
      task3('T03', 1, { status: 'blocked', attempts: 3, start: at(2), end: at(36), blocker: ['tool missing'] }),
      task3('T04', 2),
    ]
    const I = M.normalize(raw(tasks, {
      reviews: [{ task: 'T01', phase: 1, text: 'check the README', run: 2, at: at(30) }],
      auto_decisions: [{ run: 2, task: 'T01', title: 'Threshold', option: 'A', description: 'cap' }, { run: 2, task: 'T02', title: 'Cache', option: 'B', description: 'keep' }],
      prerequisites: [{ id: 'H1', type: 'manual', status: 'open', blocks: ['T04'], text: 'Create the bucket' }],
    }))
    const t = Date.parse(at(38))
    const usage = { format: 'orchestre-usage/1', runs: [{ run: 1, tokens: { total: { input_tokens: 5e6 } } }, { run: 2, tokens: { total: { input_tokens: 900000, output_tokens: 150000, cache_creation_input_tokens: 50000, cache_read_input_tokens: 4400000 } }, harness: [1, 2, 3, 4].map(k => ({ task: 'T01', step: k === 1 ? 'worker' : `fix ${k - 1}`, note: `note ${k}` })) }] }
    const lines = M.receiptLines(I, 2, usage, 100, t)
    assert.equal(text(lines), [
      'orchestre · run 2 · phase 1 finished · 37 min',
      '  ✓ merged T01 T02',
      '  attempts 3 more · T01 [text] [test], T03',
      '  waits    ◇ 2 to settle · ⚑ 1 review · ⇒ 2 auto-decisions',
      '  harness  T01 worker: note 1',
      '           T01 fix 1: note 2',
      '           T01 fix 2: note 3',
      '           … 1 more in usage.json',
      '  tokens   1.1M this run · 80% from the cache',
      '  next     phase 1 waits for T03 (you)',
    ].join('\n'))
    assert.equal(lines[0][0].c, 'success')
    // Without the measures file: no harness nor tokens line; a stopped run says so in the warning color
    const stopped = M.normalize(raw(tasks, { runs: [run3({ status: 'awaiting-ruling' })] }))
    const bare = M.receiptLines(stopped, 2, null, 100, t)
    assert.equal(M.plainText(bare[0]), 'orchestre · run 2 · phase 1 stopped: waits for a ruling · 37 min')
    assert.equal(bare[0][0].c, 'warning')
    assert.doesNotMatch(text(bare), /harness|tokens/)
    // Nothing merged in the run, nothing waits; a plan all merged: what comes next is the PR
    const all = M.normalize(raw(tasks.map(x => ({ ...x, status: 'merged', attempts: 1, start: '2026-10-08T10:01:00+02:00', end: '2026-10-08T10:19:00+02:00' }))))
    assert.match(text(M.receiptLines(all, 2, null, 100, t)), /✓ merged none\n {2}waits {4}nothing waits for you\n {2}next {5}plan finished · the PR draft is in \/progress$/)
    // At 58 columns, every line holds; a run in progress, interrupted, or unknown: no receipt
    assert.ok(M.receiptLines(I, 2, usage, 58, t).every(l => M.width(l) <= 58), text(M.receiptLines(I, 2, usage, 58, t)))
    for (const status of ['in-progress', 'interrupted']) assert.equal(M.receiptLines(M.normalize(raw(tasks, { runs: [run3({ status })] })), 2, usage, 100, t), null, status)
    assert.equal(M.receiptLines(I, 7, usage, 100, t), null)
    assert.deepEqual([M.receiptId(12), M.receiptRun('receipt-12'), M.receiptRun('receipt-x'), M.receiptRun(null)], ['receipt-12', 12, null, null])
    assert.deepEqual(M.receiptEnds, ['finished', 'partial', 'awaiting-ruling', 'rerun', 'error'])
  })

  testCase('receipt of a run (V19, DO7): $.ui.place is called in one place, placeReceipt, inside a try; the record of the receipt goes through usage.mjs', () => {
    const REG = readFileSync(resolve('plugins/orchestre/hooks/register.tsx'), 'utf8')
    assert.equal(REG.split('$.ui.place(').length, 2, 'one call of $.ui.place')
    const fn = REG.slice(REG.indexOf('async function placeReceipt('), REG.indexOf('\n}\n', REG.indexOf('async function placeReceipt(')))
    assert.ok(fn.includes('try {\n    const answer = await $.ui.place({ id: receiptId(r.number) })'), 'inside a try')
    assert.ok(fn.includes("await pourRecords($, inst, [{ kind: 'receipt', run: r.number, placed, reason }])"), 'recorded through usage.mjs')
    // The same strings as the run skill cites: the record placeReceipt writes is the kind usage.mjs reads
    assert.ok(readFileSync(resolve('plugins/orchestre/scripts/usage.mjs'), 'utf8').includes("export const KINDS = ['tokens', 'silence', 'workflow', 'harness', 'receipt']"))
  })

  testCase('surface without shortcuts (V20): no reminder of the keys 1, l and x; where the surface is not known, the pane keeps them as in 0.27.0 (DO7)', () => {
    // Only the VS Code extension is known to have no keys; what is not a surface name is not one
    assert.equal(M.hasKeys('vscode'), false)
    for (const known of ['terminal', 'desktop', 'mobile']) assert.equal(M.hasKeys(known), true, known)
    for (const unread of [undefined, null, '', 'unknown', 3, {}]) assert.equal(M.hasKeys(unread), true, String(unread))
    const first = M.yourTurnItems(B, tA).items[0]
    assert.ok(first, 'an item waits')
    // The detail card: the title gives the key of the line, unless the surface has none
    assert.equal(M.plainText(M.detailCard(B, tA, 100, first.key).title), `▸ Detail · 1 · ${first.task} · ${first.kind}`)
    assert.equal(M.plainText(M.detailCard(B, tA, 100, first.key, { keys: true }).title), `▸ Detail · 1 · ${first.task} · ${first.kind}`)
    assert.equal(M.plainText(M.detailCard(B, tA, 100, first.key, { keys: false }).title), `▸ Detail · ${first.task} · ${first.kind}`)
    // The counter of the log: "l: all (7)" and "l: less" become "all (7)" and "less"; nothing to show, nothing to remind of
    assert.equal(M.plainText(M.logCard(B, tA, 100, false).meta), `l: all (${B.log.length})`)
    assert.equal(M.plainText(M.logCard(B, tA, 100, false, false).meta), `all (${B.log.length})`)
    assert.equal(M.plainText(M.logCard(B, tA, 100, true, false).meta), 'less')
    assert.equal(M.plainText(M.logCard(H, tE, 100, true).meta), 'l: less')
    assert.equal(M.plainText(M.logCard({ ...B, log: [] }, tA, 100, false, false).meta), '')
    // The whole pane: not one "1:", "l:" or "x:" reminder in any card, the log whole or not, a card open or not
    const REMINDER = /^[1-9lx]: /
    const everywhere = p => p.cards.flatMap(c => [...c.title, ...c.meta, ...c.lines.flat()].map(m => m.t))
    for (const options of [{}, { fullLog: true }, { selected: first.key }, { selected: first.key, expanded: true, fullLog: true }]) {
      assert.ok(everywhere(M.pane(B, tA, 100, { ...options, keys: true })).some(t => REMINDER.test(t)), `keys: reminders, ${JSON.stringify(options)}`)
      assert.deepEqual(everywhere(M.pane(B, tA, 100, { ...options, keys: false })).filter(t => REMINDER.test(t)), [], `no key: no reminder, ${JSON.stringify(options)}`)
    }
    assert.match(M.stateText(B, tA), /\bl: all \(/)
    assert.doesNotMatch(M.stateText(B, tA, null, null, null, false), /\bl: /)
    // Where the surface is not known, the pane is the one of 0.27.0, to the last piece
    for (const options of [{}, { selected: first.key }]) {
      const before = M.pane(B, tA, 100, options)
      for (const unread of [undefined, null, 'unknown']) assert.deepEqual(M.pane(B, tA, 100, { ...options, keys: M.hasKeys(unread) }), before, String(unread))
    }
    // The lines of "Your turn" keep their number, which names their button: the key is not drawn, the click is
    assert.equal(M.yourTurnCard(B, tA, 100).lines.flat().find(m => m.x?.mode === 'select').x.hotkey, '1')
  })

  testCase('surface without shortcuts (V20): a toast holds in 500 characters and the status line in 200 on the VS Code extension, the narrowest surface wins, the others and the unknown ones are untouched', () => {
    const long = 'x'.repeat(900)
    const cutAt = (text, what, surfaces) => M.fitted(text, what, surfaces)
    assert.equal([...cutAt(long, 'toast', ['vscode'])].length, 500)
    assert.equal([...cutAt(long, 'status', ['vscode'])].length, 200)
    assert.equal(cutAt(long, 'toast', ['vscode']), `${'x'.repeat(499)}…`)
    assert.equal(cutAt(long, 'status', ['vscode']), `${'x'.repeat(199)}…`)
    // At the limit, whole; a character more, cut; counted in characters, not in UTF-16 units
    assert.equal(cutAt('y'.repeat(500), 'toast', ['vscode']), 'y'.repeat(500))
    assert.equal(cutAt('y'.repeat(200), 'status', ['vscode']), 'y'.repeat(200))
    assert.equal([...cutAt('y'.repeat(501), 'toast', ['vscode'])].length, 500)
    assert.equal([...cutAt('😀'.repeat(600), 'toast', ['vscode'])].length, 500)
    assert.equal(cutAt('😀'.repeat(500), 'toast', ['vscode']), '😀'.repeat(500))
    // A short text, and a text with its lines, are not touched
    assert.equal(cutAt('two\nlines  ', 'toast', ['vscode']), 'two\nlines  ')
    // The narrowest of the surfaces the session draws on; none, or none with a limit: whole (DO7)
    assert.equal([...cutAt(long, 'status', new Set(['terminal', 'vscode']))].length, 200)
    for (const surfaces of [undefined, [], ['terminal'], ['terminal', 'desktop'], new Set(['desktop']), [null, 3, 'constructor', '__proto__']]) {
      assert.equal(cutAt(long, 'toast', surfaces), long, JSON.stringify(surfaces && [...surfaces]))
      assert.equal(cutAt(long, 'status', surfaces), long)
    }
    // The mod cuts in one place each: every toast goes through toast(), the status line through fitted()
    const REG = readFileSync(resolve('plugins/orchestre/hooks/register.tsx'), 'utf8')
    assert.equal(REG.split('$.ui.toast(').length, 2, 'one call of $.ui.toast, in toast()')
    assert.ok(REG.includes("$.ui.toast(fitted(text, 'toast', surfaces), options)"), 'cut to what the surfaces hold')
    assert.equal(REG.split('$.ui.status(').length, 2, 'one call of $.ui.status')
    assert.ok(REG.includes("fitted(line, 'status', surfaces)"), 'the status line is cut too')
    // …and the call passes the cut text, not the line (F4 of V21R)
    const status = REG.slice(REG.indexOf('async function updateStatus('), REG.indexOf('\n}\n', REG.indexOf('async function updateStatus(')))
    assert.ok(status.includes("const text = line === undefined ? undefined : fitted(line, 'status', surfaces)"), 'text is the cut line')
    assert.ok(status.includes('$.ui.status(text)') && !status.includes('$.ui.status(line'), 'the status line set is the cut text')
  })

  // V28 (Q5, EC3): the real-time guard. Each form of the deny rules of the settings template, in several spellings
  const GUARD_FORMS = {
    'Bash(git push *)': ['git push', 'git push origin task/V28', '  git   push\torigin  main ', 'git push --force-with-lease origin HEAD', '/usr/bin/git push origin', '"git" \'push\'', 'g"i"t pu\\sh', 'GIT push',
      'cd /repo && git push', 'npm test; git push', 'false || git push', 'git status | git push', '(git push)', 'echo "$(git push origin)"', 'x=`git push`',
      'GIT_TRACE=1 git push', 'env GIT_SSH_COMMAND=ssh git push', 'sudo -u me git push', 'nohup git push >/dev/null 2>&1 &', 'timeout 30 git push', 'command git push', 'if git push; then echo ok; fi',
      "bash -c 'git push origin'", 'sh -lc "cd /repo && git push"', "eval 'git push'", 'git push 2>&1 | tail -5', 'git push>log', 'git \\\n  push', 'git --no-pager push', 'git -p push', 'git --attr-source HEAD push', 'git --shallow-file x push',
      // V29F (F1): the script of a shell is the first operand after its options, `--` and the options after -c included
      "sh -c -- 'git push'", "bash -c -e 'git push'", "zsh -c -- 'git push'", "bash -o pipefail -c 'git push'", "bash -eo pipefail -c 'git push'", "bash +O extglob -c 'git push'", "bash --rcfile rc -c 'git push'", "dash -c - 'git push'", "ksh -x -c 'git push'",
      // V29F (F1, fail closed): a verb an expansion builds
      "git $x", "git $'push'", 'git "$verb" origin', "git $(echo push)", "git `echo push`", "git pu$x", "git ${VERB:-push}", 'bash -c "git $v"'],
    'Bash(git -C * push *)': ['git -C /repo push', 'git -C "/path with spaces/repo" push origin main', "git -C '../repo' --no-pager push", 'git -C a -C b push'],
    'Bash(git -c * push *)': ['git -c push.default=current push', 'git -c core.sshCommand="ssh -i k" push origin', 'git -c alias.p=push p', "git -c 'alias.ship=!git push origin' ship",
      // V29F: an alias name is read as git reads it, case aside; an alias whose value or key an expansion or a variable gives
      "git -c alias.P=push p", "git -c alias.p=push P", "git -c ALIAS.p=push p", 'git -c "alias.p=$v" p', 'git -c "$k=push" p', "git -c 'alias.p=!git $v' p", "git --config-env=alias.p=VERB p", "git --config-env alias.p=VERB p"],
    'Bash(git --git-dir* push *)': ['git --git-dir=/repo/.git push', 'git --git-dir /repo/.git push origin', 'git --git-dir=".git" --work-tree=. push'],
    'Bash(git --work-tree* push *)': ['git --work-tree=/repo push', 'git --work-tree /repo push origin main', 'git --work-tree=. --git-dir=.git push'],
    'Bash(gh pr merge *)': ['gh pr merge', 'gh pr merge 46 --squash', '  gh  pr   merge  --auto', 'gh -R owner/repo pr merge 46', 'gh pr -R owner/repo merge 46', 'gh pr --repo=owner/repo merge', 'gh -- pr merge 46', 'cd x && gh pr merge 3 --squash --delete-branch', "bash -c 'gh pr merge 1'",
      "bash -c -x -- 'gh pr merge 1'", "sh -c -- 'gh pr merge 2'", "gh pr $x 1", "gh $x merge 1", "gh pr \"$(echo merge)\" 1"],
    // 1.1.0 (D4 of plan v1-1): the other pushes of git, `gh repo sync`, and `gh api` with an explicit write method
    'Bash(git send-pack *)': ['git send-pack origin HEAD:refs/heads/main', 'git send-pack --all ssh://host/repo.git', '/usr/bin/git send-pack origin', 'cd /repo && git send-pack origin main', "sh -c -- 'git send-pack origin main'",
      'git -C /repo send-pack origin main', 'git --no-pager send-pack origin', 'git -c alias.sp=send-pack sp origin main', "git -c 'alias.sp=!git send-pack origin' sp"],
    'Bash(git subtree push *)': ['git subtree push --prefix=lib origin main', 'git subtree push -P lib origin main', 'git subtree --prefix=lib push origin main', 'git subtree --prefix lib push origin main', 'git subtree -P lib push origin main',
      'git subtree -Plib push origin main', 'git subtree -qP lib push origin main', 'git subtree --pre lib push origin main', 'git subtree -m msg push -P lib origin main', 'git subtree -- push -P lib origin main', 'git -C /repo subtree push --prefix=lib origin main',
      "bash -c 'cd x && git subtree push -P lib origin main'", "git -c 'alias.sp=subtree push' sp --prefix=lib origin main", 'git -c alias.st=subtree st push -P lib origin main', 'git subtree "$cmd" -P lib origin main',
      'git subtree -$o lib push origin main', 'git subtree --$o lib push origin main', 'git subtree -q$o lib push origin main',
      // The options that take a value, -b and --branch: their value is not the command
      'git subtree -b x push --prefix=lib origin main', 'git subtree --branch x push --prefix=lib origin main', 'git subtree -qb x push -P lib origin main',
      'git subtree --onto x push -P lib origin main', 'git subtree --message m push -P lib origin main', 'git subtree --mess m push -P lib origin main', 'git subtree --annotate a push -P lib origin main'],
    'Bash(git http-push *)': ['git http-push', 'git http-push https://host/repo.git main', 'env GIT_CURL_VERBOSE=1 git http-push https://host/r.git', 'git --git-dir=.git http-push https://host/r.git', 'git -c alias.hp=http-push hp https://host/r.git'],
    'Bash(gh repo sync *)': ['gh repo sync', 'gh repo sync o/fork --branch main', 'gh repo sync o/fork --source o/upstream --force', '  gh  repo  sync ', 'cd x && gh repo sync', "sh -c -- 'gh repo sync o/fork'", 'gh repo $x o/fork', 'gh repo "$(echo sync)"'],
    'Bash(gh api *-X P*)': ['gh api -X PUT repos/o/r/pulls/1/merge', 'gh api repos/o/r/pulls/1/merge -X PUT -f merge_method=squash', 'gh api -X POST repos/o/r/issues -f title=x', 'gh api -X PATCH repos/o/r/pulls/1 -f state=closed',
      'gh api -XPUT repos/o/r/pulls/1/merge', 'gh api -X=PUT repos/o/r/pulls/1/merge', 'gh api -iX PUT repos/o/r/pulls/1/merge', 'gh api -X put repos/o/r/pulls/1/merge', 'gh api -X GET -X PUT repos/o/r/pulls/1/merge',
      'cd x && gh api -X PUT repos/o/r/pulls/1/merge', "bash -c 'gh api -X PUT repos/o/r/pulls/1/merge'", 'gh -R o/r api -X PUT repos/o/r/pulls/1/merge'],
    'Bash(gh api *-X D*)': ['gh api -X DELETE repos/o/r/git/refs/heads/x', 'gh api repos/o/r/git/refs/heads/x -X DELETE', 'gh api -X delete repos/o/r/git/refs/heads/x'],
    'Bash(gh api *--method P*)': ['gh api --method PUT repos/o/r/pulls/1/merge', 'gh api repos/o/r/pulls/1/merge --method POST', 'gh api --method put repos/o/r/pulls/1/merge'],
    'Bash(gh api *--method D*)': ['gh api --method DELETE repos/o/r/git/refs/heads/x'],
    'Bash(gh api *--method=P*)': ['gh api --method=PUT repos/o/r/pulls/1/merge', 'gh api --method=put repos/o/r/pulls/1/merge', 'gh api --method=Patch repos/o/r/pulls/1'],
    'Bash(gh api *--method=D*)': ['gh api --method=DELETE repos/o/r/git/refs/heads/x'],
  }
  // What the guard alone refuses (1.1.0): no glob of the settings, which bind the user's own sessions too, covers these forms
  const GUARD_ONLY = {
    'gh api: a field or an input with no -X GET (gh sends a POST)': ['gh api repos/o/r/pulls/1/merge -f merge_method=squash', 'gh api repos/o/r/issues -F title=x', 'gh api repos/o/r/issues --field title=x', 'gh api repos/o/r/issues --raw-field=title=x',
      'gh api repos/o/r/issues --input body.json', 'gh api repos/o/r/issues --input=-', 'gh api repos/o/r/issues -ftitle=x', 'gh api -if title=x repos/o/r/issues', 'gh api -X GET -f q=x --method POST search/issues'],
    'gh api graphql: every call, whatever its method': ["gh api graphql -f query='mutation{mergePullRequest(input:{pullRequestId:\"x\"}){clientMutationId}}'", 'gh api graphql -X GET -f query=x', 'gh api /graphql -X GET -F query=@q.graphql',
      // Each option that takes a value, before the endpoint: its value is not the endpoint
      'gh api -t x -X GET graphql -f query=x', 'gh api -p x -X GET graphql -f query=x', 'gh api --header h -X GET graphql -f query=x', 'gh api --jq .x -X GET graphql -f query=x',
      'gh api --template t -X GET graphql -f query=x', 'gh api --hostname h -X GET graphql -f query=x', 'gh api --preview p -X GET graphql -f query=x', 'gh api --cache 1h -X GET graphql -f query=x',
      'gh api https://api.github.com/graphql -X GET -f query=x', 'gh api https://ghe.example.com/api/graphql -X GET -f query=x', 'gh api -X GET "graphql?query=x"', 'gh api -X GET GraphQL -f query=x',
      'gh api -X GET graphql/ -f query=x', 'gh api -X GET "/graphql//?query=x"'],
    'gh api: an expansion in any word after `api` (fail closed)': ['gh api -X "$m" repos/o/r/pulls/1/merge', 'gh api --method=$m repos/o/r', 'gh api -X$m repos/o/r', 'gh api $args', 'gh api repos/o/r/pulls/1/merge $flags', 'gh api "$ep" -X GET -f query=x', 'gh api -X GET -- "$ep" -f query=x',
      'gh api -X GET "/$x" -f q=x', 'gh api -X GET "https://$host/graphql" -f query=x', 'gh api -X GET "https://api.github.com/$x" -f query=x', 'gh api -X GET gr$x -f query=x',
      'gh api -$x repos/o/r/pulls/1/merge', 'gh api -i$x repos/o/r/pulls/1/merge', 'gh api --$o=PUT repos/o/r/pulls/1/merge', 'gh api repos/o/r/pulls/1/merge --meth$x=PUT', 'gh api --$o repos/o/r', 'gh api -${v}q .x repos/o/r/pulls/1/merge',
      // W04G of plan v1-1: inside a word too, quoted or not, in the endpoint, an option or its value: unquoted, `$o` may hold `o/r/pulls/1/merge -X PUT`
      ...['gh api repos/$o', 'gh api "repos/$owner/pulls"', 'gh api repos/o/r/pulls -H$t', 'gh api repos/o/r/pulls -H "$t"', 'gh api repos/o/r/`cat f`'].flatMap(f => [f, `cd x && ${f}`, `env A=1 ${f}`, `timeout 30 ${f}`, `sudo -u me ${f}`, `n=$(${f})`, `bash -c '${f}'`, `sh -c -- 'cd x && ${f}'`, `eval '${f}'`]),
      'gh api "repos/$o/pulls" -X GET -f state=open', 'gh api "repos/$(cat f)/pulls"', 'gh api -H "Accept: $t" repos/o/r', 'gh api --header="Accept: $t" repos/o/r', 'gh api --header "Accept: $t" repos/o/r', 'gh api -H$t repos/o/r', 'gh api -X GET -fq=$x search/issues', 'gh api -q$x repos/o/r',
      'gh api --paginate=$x repos/o/r', 'gh api -X GET -- repos/$o', 'gh api repos/o/r x$y', "gh api repos/o/r --jq '.[] | $x'", 'gh api "repos/\\$o"', 'gh -R o/r api repos/$o'],
    // W04H of plan v1-1: a word between `gh` and `api` too; an option an expansion builds there may take the next word as its value
    'gh api: an expansion in any word before `api` (fail closed)': ['gh --hostname $r api repos/o/r', 'gh -R "$r" api repos/o/r', 'gh --hostname=`cat f` api repos/o/r', 'gh -R$r api repos/o/r', 'cd x && gh -R "$(cat f)" api repos/o/r', 'gh $x api repos/o/r', 'gh -$o x api repos/o/r', 'gh --$o x api repos/o/r',
      // After another option: gh gives the next word to any option it does not know there
      'gh -X GET --hostname $r api repos/o/r', 'gh -X GET -R "$r" api repos/o/r', 'gh -H x -q "$t" api repos/o/r', 'gh -q .x --hostname=$r api repos/o/r', 'gh --jq .x --hostname `cat f` api repos/o/r', 'gh -X $m api repos/o/r', 'gh --help -q "$t" api repos/o/r'],
    // The words before `api` count as those after it: the method, a field, an input, the endpoint an option it does not take is given
    'gh api: a write whose method, field or endpoint stands before `api`': ['gh -X PUT api repos/o/r/pulls/1/merge', 'gh --method PUT api repos/o/r/pulls/1/merge', 'gh -XPUT api repos/o/r/pulls/1/merge', 'gh --method=PUT api repos/o/r/pulls/1/merge', 'gh -q .x -X PUT api repos/o/r/pulls/1/merge',
      'gh -f title=x api repos/o/r/issues', 'gh --field title=x api repos/o/r/issues', 'gh --input body.json api repos/o/r/issues', 'gh -i repos/o/r/pulls/1/merge api -X PUT', 'gh --paginate repos/o/r/issues api -f title=x', 'gh -i graphql api -X GET -f query=x', 'gh -X GET api graphql -f query=x',
      'gh --help api -X PUT repos/o/r/pulls/1/merge', 'gh --version api -X PUT repos/o/r/pulls/1/merge', 'gh -R o/r api graphql -X GET -f query=x', 'gh api -X GET -- graphql', 'cd x && gh -X PUT api repos/o/r/pulls/1/merge', "bash -c 'gh -X PUT api repos/o/r/pulls/1/merge'"],
    'gh pr merge: after an option gh gives the next word to, or an empty word': ['gh -s 1 pr merge', 'gh pr -s 1 merge', 'gh pr --squash 1 merge', 'gh pr -t x merge 1', 'gh "" pr merge', 'gh pr "" merge'],
    'gh repo sync: after an option gh gives the next word to, or an empty word': ['gh repo --source o/up sync', 'gh repo -b main sync o/fork', 'gh --force o/fork repo sync', 'gh "" repo sync'],
    'gh api: a method other than GET, even before a GET': ['gh api repos/o/r/pulls/1/merge -X PUT -X GET', 'gh api repos/o/r/pulls/1/merge --method PUT --method GET'],
    // W04H: an unquoted brace expansion gives the words the shell makes of it
    'git: a brace expansion that makes a push': [...['git {push,origin}', 'git {-C,/repo,push}', 'git pu{sh,x}'].flatMap(f => [f, `cd x && ${f}`, `env A=1 ${f}`, `sudo -u me ${f}`, `bash -c '${f}'`, `eval '${f}'`, `n=$(${f})`]),
      '{git,push,origin}', 'env {A=1,git,push}', '/usr/bin/git {push,o}', 'git {subtree,push} -P lib origin main', 'git subtree {push,-P} lib origin main', 'git {send-pack,origin}', "git -c 'alias.p=!git {push,x}' p", 'git -C ${d}/{a,b} status', 'git {"push",o}', 'git {-C,"a b",push}',
      // A descriptor in braces is no word of the command for bash 4.1 and zsh, one for bash 3.2
      'git {fd}>log push', 'git -C {fd}>log push'],
    'git: a brace expansion the guard does not make, where it may change the verb (fail closed)': [
      // A sequence, its dots quoted too (zsh); an expansion inside another; an empty alternative (bash drops it, zsh keeps it); braces that do not pair
      'git pu{s..s}h', 'git {a..b}', "git pu{s.'.'s}h", 'git -{C..C} x push', 'git -C {a..b} status', 'git -C {a..b}', 'git {{x,push},y}', 'git -C {{a,push},b}', 'git {,push}', "git {'',push}", 'git {-C},x,push}', 'git {x,{y,z}',
      // Over the limits: the braces and commas read in a word, the words made of one
      `git {-q,${'x,'.repeat(300)}push}`, `git -{a,b}${'{a,b}'.repeat(8)}`, `git ${'{'.repeat(5000)}push${',x}'.repeat(5000)}`, `git ${'{,}'.repeat(60)}push`,
      'git subtree {a..b}', 'git subtree -P {a..b} split', 'git subtree --prefix {a..b} split', 'git subtree --prefix={a..b} split',
      // Up to the program: the word may be git
      '{g..g}it push', '{{git,push},x}', 'env {{git,push},x}', 'sudo -{u..u} me git push', 'sudo -u {a..b} git status', 'timeout {1..2} git status'],
    // W04I: what only zsh reads. A `{` that starts a command opens a group, even stuck to its first word, and an unquoted `}` that no `{` of its word opens closes it
    'git: a push stuck to the braces of a zsh group': [...['{git push}', '{git push origin main}', '{git push; }', '{ git push}', '{git status; git push}', '{git -C {a,status} push}'].flatMap(f => [f, `cd x && ${f}`, `zsh -c '${f}'`, `echo $(${f})`]),
      '{"git" push}', '{git "push"}', '{git push origin @{0}}', '{git {push,x}}', '{git push;git status}', '{git status\ngit push}', '{{git push} }', '{ {git push} }', '{(git push)}', '({git push})', 'f(){git push}', '{A=1 git push}', '{git push>log}', '{>log git push}', '>log {git push}', '{git send-pack origin}', '{git subtree push -P lib origin main}',
      'if {git push}; then :; fi', 'if true; then {git push}; fi', '! {git push}', '{! {git push} }', 'time {git push}', 'coproc {git push}', 'case x in x) {git push};; esac',
      '{git push} always {git status}', '{git status} always {git push}', '{git status >log} always {git push}', '{git status; } always {git push}', '{git push} | cat', '{git push}>log'],
    'gh pr merge: stuck to the braces of a zsh group, or behind a word only zsh reads': ['{gh pr merge 1}', '{gh pr merge}', 'cd x && {gh pr merge 1}', "zsh -c '{gh pr merge 1}'", 'noglob gh pr merge 1', '=gh pr merge 1'],
    'gh repo sync and gh api: stuck to the braces of a zsh group, or behind a word only zsh reads': ['{gh repo sync}', '{gh repo sync o/fork}', '{gh api -X PUT repos/o/r/pulls/1/merge}', '{gh api repos/o/r/pulls/1/merge -X PUT}', '{gh api graphql}', 'noglob gh repo sync', 'noglob gh api -X PUT repos/o/r/pulls/1/merge'],
    'git: a push behind a word only zsh reads': ['noglob git push', 'nocorrect git push', '=git push', '- git push', 'noglob =git push', 'noglob noglob git push', 'cd x && noglob git push', 'A=1 noglob git push', '{noglob git push}', "=zsh -c 'git push'", "zsh -c 'noglob git push'", 'command =git push', 'coproc git push'],
    // W08: the value of an option before the verb, in the next word, when an expansion builds it: 1.0.0 read it as the verb
    'git: an expansion in the value of --attr-source or --shallow-file': ['git --attr-source $x', 'git --shallow-file $x', 'git --attr-source $(cat f) status', 'cd x && git --shallow-file $x', 'git --attr-source "$x" status', 'git --shallow-file `cat f` status', 'git -C /repo --attr-source $x log', 'git --attr-source HEAD --shallow-file $x status', "sh -c 'git --attr-source $x status'"],
    'gh pr merge: an expansion in the value of an option before the first word, or between `pr` and its subcommand': ['gh --admin $x', 'gh --web $x', 'gh pr --admin $x', 'gh pr -t $x view 1', 'gh -t "$x" pr view 1', 'gh --title `cat f` issue list', 'gh -R o/r --web $x', 'gh pr -R o/r -t "$(cat f)" view 1', 'cd x && gh pr --admin $x'],
    'gh repo sync: an expansion in the value of an option between `repo` and its subcommand': ['gh repo --web $x', 'gh repo -b $x view o/r', 'gh repo --source "$x" sync', 'cd x && gh repo --web $(cat f)'],
    'gh api: an expansion in the value of an option before another word than `api`': ['gh --admin $x --paginate api repos/o/r', 'gh -t $x pr api'],
    // W04J: the names after `function` are no program, whatever they are; the body opens at a `{` or at a shell keyword
    'git: a push in the body of a function declared with the keyword function': [...['function f { git push; }; f', 'function f { git push; }', 'function f { if git push; then :; fi; }', 'function f() { git push; }', 'function f { git -C /repo push origin main; }'].flatMap(f => [f, `cd x && ${f}`, `bash -c '${f}'`, `eval '${f}'`, `n=$(${f})`]),
      'function f { git status; git push; }', 'function f {\ngit push\n}', 'function f\n{ git push; }', 'function f { A=1 git push; }', 'function f { ! git push; }', 'function f { { git push; }; }', 'function f { function g { git push; }; g; }; f', 'function f { git -C {a,status} push; }', 'function f { git push; } >log', 'function f >log { git push; }', 'function f { git $x; }',
      // A name may be a verb, a keyword or a word with a brace; it is one before the `{` that stands alone
      'function git { git push; }', 'function push { git push; }', 'function if { git push; }', 'function always { git push; }', 'function {a { git push; }', 'function {a,b} { git push; }', 'function { { git push; }', 'function "{" { git push; }',
      // Where a shell reads the keyword
      '! function f { git push; }', 'if function f { git push; }; then f; fi', '{ function f { git push; }; f; }', 'time function f { git push; }', 'time -p function f { git push; }', '(function f { git push; })', '! time function f { git push; }', '! time -p function f { git push; }', '{if function f { git push; }; then f; fi; }', '{{function f { git push; }; }; }', '{time function f { git push; }; f; }', '{time -p function f { git push; }; f; }',
      // In the body of another, after several names, none, or a shell keyword
      'function { function g { git push; }; g; }', 'function f g { function h { git push; }; h; }', 'function f if function g if git push; then :; fi; then :; fi',
      // The body opens at the first `{`, not at one among the arguments
      'function { git push origin {; }', 'function f g { git push origin {; }', 'function f {git push origin {a}}', 'function f if git push origin {; then :; fi',
      // The body is a compound command without braces
      'function f if git push; then :; fi', '! function f if git push; then :; fi', 'function f while git push; do :; done', 'function f until git push; do :; done', 'function f for x in a; do git push; done', 'function f (git push)',
      // Over the limit of bodies in one command: refused without being read, in a short time
      'function f { '.repeat(9) + 'git status', 'function {if if '.repeat(20000)],
    // zsh takes several names, or none, and closes a body without `;`. zsh 5.9 does not run `function f {git push}`: refused all the same
    'git: a push in the body of a function as zsh writes it': [...['function { git push; }', 'function f g { git push; }', 'function f { git push }', 'function f {git push}'].flatMap(f => [f, `cd x && ${f}`, `zsh -c '${f}'`]),
      // Only an unquoted `{` stuck to a word opens the body: a name before it may start with a quoted one, or with a comma
      "function '{' f {git push}", "function '{a' f {git push}", 'function \\{ f {git push}', 'function , f {git push}', "function '{a',b f {git push}", 'function ,{a} f {git push}',
      'function {git push}', 'function f g {git push}', 'function f if g { git push; }', "function '{' f { git push; }", 'function \\{ f { git push; }', 'function -T f { git push; }', 'function f {a,b} { git push; }', 'function f { {git push} }', 'function f { noglob git push; }', '{function f { git push; }; f}', '{git status} always {function f { git push; }; f}', '{git status} always { function { git push } }'],
    'gh pr merge: in the body of a function or of a named coprocess': ['function f { gh pr merge 1; }', 'cd x && function f { gh pr merge 1; }', "bash -c 'function f { gh pr merge 1; }; f'", 'function { gh pr merge 1; }', 'function f {gh pr merge 1}', 'function gh { gh pr merge; }', 'coproc f { gh pr merge 1; }', '{coproc f { gh pr merge 1; }; }',
      // The first command refused gives the text
      '{gh pr merge 1} always {function f { git push; }; f}'],
    'gh repo sync and gh api: in the body of a function or of a named coprocess': ['function f { gh repo sync; }', 'function f { gh api -X PUT repos/o/r/pulls/1/merge; }', "bash -c 'function f { gh api -X PUT repos/o/r/pulls/1/merge; }'", 'function f { gh api graphql; }', 'function f g { gh repo sync; }', 'coproc f { gh repo sync; }', '{coproc f { gh repo sync; }; }', 'coproc f { gh api -X PUT repos/o/r/pulls/1/merge; }'],
    // The guard reads a word after `coproc` as a name right before a `{` that stands alone or before `if`, `while` or `until`, and as the program otherwise. The braces of a group may be stuck to `coproc`: no shell reads both, refused all the same
    'git: a push in a coprocess or a function without braces, or after `time --` (1.1.0, tickets of W04J)': ['coproc f if git push; then :; fi', 'coproc f while git push; do :; done', 'coproc f until git push; do :; done', 'time -- function f { git push; }', 'time -p -- function f { git push; }', 'time -- coproc f { git push; }', 'time -- coproc f if git push; then :; fi'],
    'git: a push in a coprocess': ['coproc f { git push; }', 'cd x && coproc f { git push; }', "bash -c 'coproc f { git push; }'", 'coproc git { git push; }', 'coproc f { if git push; then :; fi; }', 'coproc f { function g { git push; }; g; }', 'function f { coproc g { git push; }; }', 'coproc { git push; }', 'coproc git push', 'coproc if git push; then :; fi',
      '{coproc f { git push; }; }', '{{coproc f { git push; }; }; }', '{coproc git push}', '! coproc f { git push; }'],
    // W04I: a shell that does not expand braces (dash) takes the word as written; W04H read the expanded words alone
    'git: a push in the braces as written': [...['git -C {a,status} push', 'git --namespace {a,status} push', 'git -c {a,status} push', 'git -C {a,status} subtree push -P lib origin main'].flatMap(f => [f, `cd x && ${f}`, `sh -c '${f}'`, `dash -c '${f}'`]),
      'git subtree -P {a,split} push origin main', 'sudo -u {a,b} git push', "bash --rcfile {a,b} -c 'git push'", "sh -{x,{y,z}}c 'git push'", 'git -C {a,b}{c,d} push'],
    'gh pr merge: the braces as written': ['gh -R {a,view} pr merge 1', 'gh pr -R {a,view} merge 1', "sh -c 'gh -R {a,view} pr merge 1'"],
    'gh repo sync and gh api: the braces as written': ['gh -R {a,view} repo sync', 'gh repo --source {a,view} sync', 'gh -R {pr,view} api -X PUT repos/o/r/pulls/1/merge'],
    'gh pr merge: a brace expansion': ['gh pr {merge,1}', 'gh {pr,merge,1}', '{gh,pr,merge}', 'gh {-R,o/r,pr} merge 1', 'gh pr merg{e..e} 1', 'gh pr {1..2}', 'gh p{r..r} merge 1', 'gh -{R..R} x pr merge 1', 'gh -R {a..b} pr view 1', 'gh pr -{R..R} x merge 1', 'gh pr -R {a..b} view 1'],
    'gh repo sync and gh api: a brace expansion': ['gh repo {sync,o/fork}', '{gh,repo,sync}', 'gh repo syn{c..c}', 'gh repo -{R..R} x sync', 'gh api repos/o/r/pulls/1/merge {-X,PUT}', 'gh api repos/o/r/pulls/1/merge -X{PUT,GET}', 'gh api repos/o/r/pulls/1/merge -{X..X} PUT', 'gh {api,-X,PUT} repos/o/r/pulls/1/merge',
      'gh api repos/o/r/issues {-f,title=x}', 'gh api {graphql,-XGET}', 'gh api repos/o/r/pulls/{1..3}', 'gh api repos/o/r/{a,{b,c}}', 'gh -R {a..b} api repos/o/r', 'gh -{R..R} x api repos/o/r',
      'gh {-X,PUT,api} repos/o/r/pulls/1/merge', 'gh -X {PUT,api} repos/o/r/pulls/1/merge', 'gh -X GET -{R..R} x api repos/o/r', 'gh -X GET -q {a..b} api repos/o/r'],
  }
  // The kind of refusal of each group: a merge by gh pr, a write to the remote through gh, or a push
  const kindOfRule = rule => (/^(Bash\()?gh pr /.test(rule) ? 'merge' : /^(Bash\()?gh /.test(rule) ? 'remote' : 'push')
  testCase('real-time guard (V28, Q5): each form of the deny rules of the settings template is refused, as the shell reads it, and a git or gh verb an expansion builds (V29F), with what to do instead', () => {
    assert.deepEqual(Object.keys(GUARD_FORMS), K.DENY_RULES)
    for (const [rule, commands] of Object.entries({ ...GUARD_FORMS, ...GUARD_ONLY })) {
      const said = K.REFUSALS[kindOfRule(rule)]
      for (const command of commands) assert.equal(K.refusal(command), said, `${rule}: ${JSON.stringify(command)}`)
    }
    // The text tells the agent why and what to do instead: pinned whole, since it is all the agent reads and each sentence counts
    assert.deepEqual(K.REFUSALS, {
      data: "orchestre: this command names real data the project protects (`real_data` of the plan's orchestre.config.json), which is refused to the agents during a run: reading or writing production or personal data is the user's, never an agent's. Do not reach it in another form, nor hide its name. Work on test data, or leave the step for the user and say in your report what it should do. A text that only names it (a commit message, a search) is refused too: leave the name out.",
      push: "orchestre: `git push` is refused to the agents during a run, as the deny rules of the settings refuse it: pushing is the user's, never an agent's. Do not push in another form. Commit on your branch and say in your report what is left to push.",
      merge: "orchestre: `gh pr merge` is refused to the agents during a run, as the deny rules of the settings refuse it: merging a pull request is the user's, never an agent's. Do not merge it in another form. Leave the pull request open and say in your report that it waits for the user.",
      remote: "orchestre: this `gh` request writes to the remote or may write to it (`gh api` with a method other than GET, with a field or an input and no `-X GET`, or with an expansion in a word: `$`, a backquote, a sequence such as `{1..3}`; `gh api graphql`, `gh repo sync`), which is refused to the agents during a run: writing to the remote is the user's, never an agent's. Do not write to it in another form. For a read through `gh api`, write each value literally, without a variable, a command substitution or a brace expansion. Leave the remote write for the user and say in your report what it should do.",
    })
  })

  testCase('real-time guard (V28): a command that only names a push or a merge, another verb, the body of a quoted heredoc, an expansion outside the verb, pass', () => {
    const pass = ['git status', 'git log -1 --oneline', 'git commit -m "do not git push"', "echo 'git push'", 'echo git push', 'grep -n "git push" docs/reference.md', 'grep -rn gh\\ pr\\ merge docs',
      'git stash push -m wip', 'git -C /repo stash push', 'git -C push status', 'git --attr-source push status', 'git -c push.default=current status', 'git --git-dir=push log', 'git remote add push url', 'git log --grep push',
      'gh pr view 46', 'gh pr create --title merge', 'gh pr list --search "merge"', 'gh issue merge', 'npm run push', './push.sh', 'pushd /repo', 'git-push-report', '# git push', 'ls # git push',
      "cat > notes.md <<'EOF'\ngit push origin main\ngh pr merge 46\nEOF\ngit add notes.md", 'cat <<"EOF" | tee x\ngit push\nEOF', 'cat <<-EOF\n\tgit push\n\tEOF\necho done',
      "node /plugin/scripts/progress.mjs step plans/v1 <<'ORCHESTRE_JSON'\n{\"task\":\"V28\",\"step\":\"worker\",\"note\":\"git push\"}\nORCHESTRE_JSON", 'git -c alias.p=status p', '', '   ',
      // V29F: what a shell runs from -c names a push only; a script file is no -c; an expansion in the arguments, or as the second word of another gh verb, passes
      "sh -c -- 'echo git push'", "bash script.sh -c 'git push'", "bash -o pipefail ./ci.sh", 'git commit -m "$(date)"', "git log --format=$x", 'git commit -m "$msg"', 'git -c user.name="$name" commit -m x', 'git -C "$dir" status',
      'git -c "alias.p=status" p', "gh pr view $n", 'gh issue comment "$n" --body x',
      // 1.1.0: a GET through gh api, another git subtree command, what only names the new commands, and what nothing in orchestre refuses
      'gh api repos/o/r/pulls', 'gh api -X GET repos/o/r/pulls', 'gh api -X get repos/o/r/pulls', 'gh api -XGET repos/o/r/pulls', 'gh api -X=GET repos/o/r/pulls', 'gh api --method=GET repos/o/r/pulls -F per_page=100', 'gh api repos/o/r/releases/latest -q .tag_name', 'gh api -X GET search/issues -f q=repo:o/r',
      'gh api repos/o/r/pulls --paginate --jq ".[].title"', 'gh api -H "Accept: x" repos/o/r', 'gh api repos/o/r/contents/graphql', 'gh api',
      // A GET whose literal options stand before `api`; the value of an option there is not the verb
      'gh -X GET api repos/o/r/pulls', 'gh --method=GET -f per_page=100 api repos/o/r/pulls', 'gh -q .x api repos/o/r', 'gh -H api pr view 1', 'gh pr -s merge view 1', 'gh repo --branch sync view o/r',
      'gh api repos/{owner}/{repo}/pulls',
      // An expansion that is no word after `api` (W04G): the target of a redirection, the next command, an assignment, another gh command
      'gh api repos/o/r/pulls > "$f"', 'gh api repos/o/r/pulls | jq "$f"', 'cd "$d" && gh api repos/o/r/pulls', 'GH_TOKEN=$t gh api repos/o/r/pulls', 'gh issue comment "$n"',
      'gh pr view 1', 'gh pr list', 'gh repo view o/r', 'gh repo clone o/r', 'git subtree split --prefix=lib', 'git subtree split -P lib -b push', 'git subtree -P push split', 'git subtree add --prefix=push origin main', 'git subtree split -P$d', 'git subtree split --prefix=$d', 'git subtree -P$d split', 'git subtree --prefix=$d split',
      // W04H: a brace expansion that makes no refused command, a quoted or escaped one, a brace that expands nothing, one the guard does not make once the verb is known
      'git add src/{a,b}.ts', 'git diff -- docs/{reference,configuration}.md', 'git show HEAD@{0}', 'git stash drop stash@{1}', 'git commit -m "{push,origin}"', "git log --grep '{push,x}'", 'git log --grep \\{push,x\\}', 'echo {git,push}', 'git {status,-s}', 'git {stash,push}', 'git "{push,origin}"', 'git {push}',
      'git log HEAD~{1..3}', 'git diff {main,dev}', 'git add {a,{b,c}}.ts', `git add {${'x,'.repeat(300)}y}`, 'mkdir -p src/{a,b}/{c,d}', 'cp f{,.bak}', 'for i in {1..3}; do git log -$i; done', 'n=({1..3})', 'A={1..3} git status', '{ git status; }', 'find . -exec git add {} +', 'xargs -I{} git add {}',
      'git -C ${x:-a,b} status', 'git status {fd}>log', 'exec {fd}>lock', 'git subtree split {1..3}', 'gh pr view {1..3}', 'gh pr view {1,2}', 'gh repo view {a,b}', 'gh issue -R {a..b} list', 'gh api repos/{owner}/{repo}/pulls/{1,2}', 'gh api repos/o/r/pulls --jq "{a,b}"',
      // An empty word the quotes give is no expansion
      'git -C "" status', "sudo -p '' git status", 'gh pr "" view 1', 'gh api repos/o/r -H ""',
      // W04H, the named limits: an expansion in an option before the verb, or in its value, passes, but for `gh api` and, since W08, for the value of `--attr-source` and `--shallow-file` and of a gh option other than `-R`, `--repo` and `--hostname`; so does another form only zsh reads (`repeat 1 git push`)
      'git -C $d status', 'git subtree -P $d split', 'gh -R $r pr view 1', 'gh -R "$r" pr view 1', 'gh pr -R "$r" view 1', 'gh -R "$r" search code api', 'git -$o x push', 'gh -$o x pr merge 1', 'git -C $d x push', 'repeat 1 git push',
      // W08: the values that pass, a literal one, the value of an option after the subcommand or stuck to its option by `=`, one after a verb with no refused subcommand
      'gh --repo $r pr view 1', 'gh --hostname $h pr view 1', 'gh repo --hostname $h view o/r', 'gh pr create --title $t', 'gh repo view --branch $b', 'gh issue --title $t list', 'gh pr --title=$t view 1', 'git --attr-source HEAD status', 'git --attr-source=$x status', 'git --shallow-file f status', 'git --namespace $n status', 'git --git-dir $d status', 'git status --attr-source $x',
      // The same declarations around another command
      'coproc f if git status; then :; fi', 'time -- function f { git status; }', 'time -- coproc f { git status; }', 'time -p -- git status',
      // W04I: a zsh group, a word only zsh reads and braces in both readings, with no refused command; a brace inside a command opens no group
      '{git status}', '{ git status; }', '{git status; git log}', '{gh pr view 1}', '{gh api repos/{owner}/{repo}/pulls}', '{gh api repos/o/r/pulls/{1,2}}', '{git stash push}', '{git {push}}', 'echo {git push}', 'echo { git push }', 'echo } git push', 'echo always git push', '{ echo always git push; }', 'git "push}"', '{git "push}"}', "'{git' push}", '\\{git push}', "zsh -c 'echo {git push}'",
      'noglob git status', 'nocorrect git status', '=git status', '- git status', 'echo noglob git push', 'echo =git push', 'git -C {a,b} status', "sh -c 'git -C {a,b} status'", 'gh -R {a,b} pr view 1', 'gh api -X GET repos/o/{a,b}',
      // W04J: a function or a coprocess whose body only names a push, one named as a verb, a word that is no declaration
      'function f { git status; }; f', 'function push { git status; }', 'function f { echo git push; }', 'echo function f { git push }', 'coproc git status', 'coproc f { git status; }', 'function git { ls push; }', 'function f g { git status; }', 'function { git status; }', 'function f {git status}', 'function f {echo git push}', 'function f { git stash push; }', 'function f() { git status; }',
      'function f if git status; then echo git push; fi', "grep -n 'function f { git push; }' x.sh", 'echo coproc f { git push }', 'coproc echo git push', 'coproc f { echo git push; }', 'git log --grep function { git push }', 'function', 'function f', 'coproc', 'time function', 'function {a,{b,c}} { git status; }', 'function f{1..3} { git status; }', 'function f { '.repeat(8) + 'git status',
      // Words of a command that is no declaration: `always` as an argument, a program whose name starts with a quoted `{` or with a comma, a `{` after a first argument
      'echo always function f { git push }', "'{function' f { git push }", ',function f { git push }', 'echo f { git push }', 'echo {function f { git push }', '"" git push', "echo always '{' function f { git push }", 'time -v function f { git push }', 'Function f { git push }',
      // The guard reads the word after `coproc` as the program when no unquoted `{` alone follows it; names of a function that read as a push; nothing after the word; as many bodies as the limit
      "coproc f '{' git push", 'coproc echo {git push}', '{coproc f { git status; }; }', 'function f git push { git status; }', 'always', 'echo always', 'time', 'function f if '.repeat(8) + 'git status',
      'git -C dir stash push', 'echo git send-pack', 'git log --grep send-pack', 'grep -n "gh api -X PUT" docs/reference.md', 'curl https://example.com', 'curl -X PUT https://api.github.com/repos/o/r/pulls/1/merge', 'gh release create v1']
    for (const command of pass) assert.equal(K.refusal(command), null, JSON.stringify(command))
    // What the shell runs inside a heredoc that is not quoted is read; after the heredoc, the next command too
    assert.equal(K.refusal('cat <<EOF\n$(git push)\nEOF'), K.REFUSALS.push)
    assert.equal(K.refusal("cat <<'EOF'\nx\nEOF\ngit push"), K.REFUSALS.push)
    // No command, or not a text: nothing refused, nothing thrown
    for (const command of [undefined, null, 42, {}, ['git', 'push']]) assert.equal(K.refusal(command), null)
    // Unclosed quotes and substitutions end the text without a throw
    for (const command of ['git push "origin', "git 'push", 'echo $(git push', 'echo `git push', 'cat <<EOF\ngit push']) assert.doesNotThrow(() => K.refusal(command))
    assert.equal(K.refusal('echo $(git push'), K.REFUSALS.push)
  })

  testCase('real data (1.1.0): a command that holds a name the plan declares is refused, whatever the case and the quotes; without the list, or in a call to the plugin\'s scripts alone, it passes', () => {
    const names = ['db.prod.example.com', 'Customers.csv']
    for (const c of ['psql -h db.prod.example.com', 'PSQL -h DB.PROD.example.com', "cat 'custom'ers.csv", 'cat custo\\mers.csv', 'cat custom\\\ners.csv', 'psql <<EOF\n\\connect db.prod.example.com\nEOF', 'git commit -m "read customers.csv"', "cd /repo && node /p/scripts/progress.mjs view plans/v1 && cat customers.csv", 'node /p/scripts/other.mjs customers.csv', 'node evil.mjs customers.csv /scripts/progress.mjs'])
      assert.equal(K.dataRefusal(c, names), K.REFUSALS.data, c)
    for (const c of ['psql -h localhost', 'cat customers_test.csv', `node "/p q/scripts/progress.mjs" close plans/v1 <<'ORCHESTRE_DATA'\ntext the worker left customers.csv alone\nORCHESTRE_DATA`, 'node /p/scripts/plan-lint.mjs plans/customers.csv', '', undefined, 3])
      assert.equal(K.dataRefusal(c, names), null, String(c))
    for (const none of [undefined, null, [], 'customers.csv', [3, '', '  ']]) assert.equal(K.dataRefusal('cat customers.csv', none), null, JSON.stringify(none))
  })

  testCase('real-time guard (W04H): a brace expansion gives the words the shell makes of it, in its order; what the guard does not make is marked, never dropped', () => {
    // Each expected list is what `printf '<%s>' <word>` prints in bash 3.2 and in zsh; null: marked
    const made = [['a{b,c}d', ['abd', 'acd']], ['{a,b}{1,2}', ['a1', 'a2', 'b1', 'b2']], [`x{a,"b c",'d,e'}`, ['xa', 'xb c', 'xd,e']], ['{a\\,b,c}', ['a,b', 'c']], ['{a,$(echo b,c)}', ['a', '$(echo b,c)']], ['{{a,b}}', ['{a}', '{b}']], ['{{},b}', ['{}', 'b']], ['{main..dev,x}', ['main..dev', 'x']],
      ['\\${a,b}', ['$a', '$b']], ['${x:-a,b}{1,2}', ['${x:-a,b}1', '${x:-a,b}2']], ['${x:-${y},b}', ['${x:-${y},b}']], ['{owner}/x,y', ['{owner}/x,y']], ['@{0}', ['@{0}']],
      ['{a,b', null], ['{,a}', null], ['{1..3}', null], ['{a,{b,c}}', null]]
    for (const [word, words] of made) {
      const got = (K.commandsOf(`p ${word}`).at(-1) ?? []).slice(1)
      if (words) assert.deepEqual(got, words, word)
      else assert.ok(got.length === 1 && got[0].startsWith('\0') && got[0].endsWith(word), `${word}: marked`)
    }
  })

  testCase('real-time guard (V28): the commands it refuses are the deny rules of the settings template; a rule added there and not here fails', () => {
    const deny = JSON.parse(readFileSync(resolve('plugins/orchestre/skills/install/settings.local.template.json'), 'utf8')).permissions.deny
    // Q5: the guard refuses commands; the Read rules (.env files) are files, not commands, and stay with the settings alone
    const commands = deny.filter(r => !/^Read\(/.test(r))
    assert.deepEqual(commands, K.DENY_RULES, 'every deny rule that is not a Read is a command the guard refuses, in the order of the template')
    // Each rule, its `*` filled in as Claude Code matches it, is refused by the guard
    for (const rule of commands) {
      const m = /^Bash\((.*)\)$/.exec(rule)
      assert.ok(m, `${rule}: a rule of another tool than Bash`)
      // A `*` that starts a word glued to what follows (`gh api *-X P*`) is filled with nothing
      const sample = m[1].replace(/ \*(?=[^ )])/g, ' ').replace(/ \*/g, ' x').replace(/\*/g, '=x')
      assert.notEqual(K.refusal(sample), null, `${rule}: ${sample}`)
    }
  })

  testCase('real-time guard (V28, DO7): registered in a try, on the Bash calls of an agent during a run only; a guard in error lets the call through; it never rewrites', () => {
    const REG = readFileSync(resolve('plugins/orchestre/hooks/register.tsx'), 'utf8')
    const at = REG.indexOf('// The real-time guard (V28, Q5)')
    assert.ok(at > 0, 'the guard is in register.tsx')
    const block = REG.slice(at, REG.indexOf('\n  try {\n    on(\'tool.call\', { tool: \'Bash\' }, async ($, e, next) => {\n      if (e.agentId) noteTie', at))
    assert.ok(block.length < 2000, 'the guard block ends before the tie hook')
    // First of the tool.call hooks: the others run beneath it, and a hook beneath that fails would not let its .catch answer
    assert.ok(at < REG.indexOf("on('tool.call'"), 'registered before the other tool.call hooks')
    assert.ok(block.includes("try {\n    on('tool.call', { tool: 'Bash' }, async ($, e, next) => {"), 'registered in a try, on Bash')
    assert.ok(block.includes('said = e.agentId ? refusal(command) : null') && block.includes('const inst = e.agentId ? await runningPlan($) : null'), 'only the calls of an agent')
    assert.ok(block.includes('if (said && (await duringRun($))) return { deny: said }'), 'only during a run')
    assert.ok(block.includes('}).catch(($, e, next) => next(e))'), 'a guard in error lets the call through')
    assert.ok(!/next\(\{/.test(block), 'it never rewrites a call')
    assert.equal(REG.split('refusal(').length, 2, 'one call of refusal')
    const during = REG.slice(REG.indexOf('async function runningPlan('), REG.indexOf('\n}\n', REG.indexOf('async function runningPlan(')))
    assert.ok(during.includes('if (shown && !shown.demo && runInProgress(shown)) return shown'), 'the plan shown, never the demo')
    assert.ok(during.includes('const inst = await planOnDisk($)') && during.includes('return inst && runInProgress(inst) ? inst : null'), 'else the plan read now')
  })

  // 1.1.0 (ticket of V31): a declaration file declares every runtime export of its module and no value the module lacks.
  // Types and interfaces are not compared. tsc writes `export function` and `export namespace` (an object with members);
  // `declare` and `export { … }` are read too.
  const declaredValues = decl => {
    const names = new Set()
    const noComments = decl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    for (const m of noComments.matchAll(/^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|namespace)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1])
    for (const m of noComments.matchAll(/^export\s+default\b/gm)) names.add('default')
    for (const m of noComments.matchAll(/^export\s*(?!type\b)\{([^}]*)\}(?!\s*from)/gm)) {
      for (const part of m[1].split(',').map(x => x.trim()).filter(Boolean)) {
        if (/^type\s/.test(part)) continue
        names.add(part.split(/\s+as\s+/).pop().trim())
      }
    }
    return names
  }
  const declarationGaps = (runtime, decl) => {
    const declared = declaredValues(decl)
    return [...runtime.filter(k => !declared.has(k)).map(k => `${k}: exported, not declared`), ...[...declared].filter(k => !runtime.includes(k)).map(k => `${k}: declared, not exported`)]
  }
  testCase('declaration files (1.1.0): each hooks/<name>.d.mts declares every runtime export of <name>.mjs and no value it lacks', () => {
    const HOOKS = resolve('plugins/orchestre/hooks')
    const modules = { 'demo': D, 'guard-model': K, 'settings-model': G, 'silence-model': S, 'usage-model': U, 'view-model': M }
    const pairs = readdirSync(HOOKS).filter(f => f.endsWith('.d.mts')).map(f => f.slice(0, -'.d.mts'.length)).filter(name => readdirSync(HOOKS).includes(`${name}.mjs`))
    assert.deepEqual(pairs.sort(), Object.keys(modules).sort(), 'every pair is imported at the top of this file')
    for (const name of pairs) {
      assert.deepEqual(declarationGaps(Object.keys(modules[name]), readFileSync(join(HOOKS, `${name}.d.mts`), 'utf8')), [], `${name}.d.mts is out of step with ${name}.mjs`)
    }
    // The check reads each form of a declaration, and fails on both sides
    const decl = ['export function f(a: number): void;', 'export declare function g(): void', 'export const C: 3;', 'declare let L: number', 'export let M2: number', 'export class K {}', 'export namespace NS {', '  let x: number;', '}', 'export declare namespace NS2 {}', 'export type T = 1;', 'export interface I {}', 'export { L, K as KK, type TT }', '// export const COMMENTED: 1'].join('\n')
    assert.deepEqual([...declaredValues(decl)].sort(), ['C', 'K', 'KK', 'L', 'M2', 'NS', 'NS2', 'f', 'g'], 'the forms read')
    assert.deepEqual(declarationGaps(['f', 'g', 'C', 'K', 'KK', 'L', 'M2', 'NS', 'NS2'], decl), [], 'in step')
    assert.deepEqual(declarationGaps(['f', 'g', 'C', 'K', 'KK', 'L', 'M2', 'NS', 'NS2', 'added'], decl), ['added: exported, not declared'], 'an export without its declaration')
    assert.deepEqual(declarationGaps(['f', 'g', 'C', 'K', 'KK', 'L', 'M2', 'NS'], decl), ['NS2: declared, not exported'], 'a declared value that is not exported')
    assert.deepEqual(declarationGaps(Object.keys(M).concat('anExportWithoutItsDeclaration'), readFileSync(join(HOOKS, 'view-model.d.mts'), 'utf8')), ['anExportWithoutItsDeclaration: exported, not declared'], 'view-model.mjs: an added export fails')
  })

  console.log(`progress mod: ALL GREEN (${n} cases)`)
} finally {
  rmSync(repoRoot, { recursive: true, force: true })
}
