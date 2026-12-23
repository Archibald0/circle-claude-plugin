// Tests of the mod under the engine (`claude plugin test plugins/orchestre`): a repository in memory, served by the hooks
// of the test under the plugin ($.fs, $.session.cwd), and a progress.json that changes between two reads.
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { banner, width, normalize, DETAILS_RESERVE, HIDE_RESERVE } from '../hooks/view-model.mjs'
import { FRAME_COUNT, frameInstant, demoSnapshot } from '../hooks/demo.mjs'

const ROOT = '/repo'
const PROGRESS = `${ROOT}/plans/demo/progress.json`
// The issue register (0.21.0), served by world() when the test gives it a text
const ISSUES = `${ROOT}/plans/demo/ISSUES.json`
const CONFIG = `${ROOT}/plans/demo/orchestre.config.json`
// The measures file (0.27.0), served by world() when the test gives it a text (the receipt reads it, 0.28.0)
const USAGE = `${ROOT}/plans/demo/usage.json`
const T0 = Date.parse('2026-10-08T12:00:00+02:00')

const task = (id: string, phase: number, extra: object = {}) => ({ id, title: `Task ${id}`, phase, batch: null, depends_on: [], model: 'sonnet', model_used: null, status: 'todo', attempts: 0, branch: null, token_estimate: 1, actual_tokens: null, added_by: null, step: null, isolated: null, start: null, end: null, waiting: [], rejections: [], flaky: [], unverifiable: [], blocker: [], ...extra })
const run = (extra: object = {}) => ({ number: 1, run_id: null, phase: 1, mode: 'auto', parallelism: 2, max_fixes: 2, max_auto_decisions: 3, status: 'in-progress', start: '2026-10-08T11:30:00+02:00', end: null, detail: null, rulings_applied: [], discarded_amendments: [], added_tasks: [], deferred: [], not_started: [], waiting: [], waiting_on_prerequisites: [], ...extra })
const doc = (tasks: object[], extra: object = {}) => JSON.stringify({
  format: 'orchestre-progress/3', plan: 'demo', dir: 'plans/demo', integration: 'plan/demo', base: null, updated: '2026-10-08T11:59:00+02:00',
  tasks, runs: [run()],
  issues: [], auto_decisions: [], reviews: [], prerequisites: [], handoff: {}, lint: { ok: true, errors: [] }, log: [], log_omitted: 0, ...extra,
})

// What the engine does under any plugin: start the session, give its folder, register a command, draw.
// Under the banner, another mod draws too: it must stay visible.
const registered: string[] = []
function down(on: On, commandLine: 'ok' | 'taken' = 'ok') {
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.attach', ($, e) => ({ clientId: e.clientId }))
  on('classic.SessionStart', () => ({}))
  on('session.cwd', () => ({ value: ROOT }))
  on('command.register', ($, e) => (registered.push(e.name), commandLine === 'taken' ? { deny: `"/${e.name}" refused: another plugin registered it` } : { value: { command: e.name } }))
  on('ui.render', ($, e) => { const { Box, Text } = $.ui.resolve(e); return e.component === 'AbovePrompt' ? <Text>banner of another mod</Text> : <Box /> })
  on('prompt.submit', ($, e) => ({ text: e.text }))
}

// The world under the plugin: a progress.json file that is replaced, the interface calls noted
function world(on: On, commandLine: 'ok' | 'taken' = 'ok') {
  const file = { text: doc([task('T01', 1, { step: 'worker', isolated: true, start: '2026-10-08T11:31:00+02:00' }), task('T02', 1), task('T03', 2)]), mtime: 1 }
  const register = { text: null as string | null }
  // The plan's orchestre.config.json (0.28.0, the launch card), served when the test gives it a text
  const config = { text: null as string | null, mtime: 1 }
  const usage = { text: null as string | null, mtime: 1 }
  const toasts: string[] = [], opened: string[] = [], filled: string[] = [], closed: string[] = [], statuses: (string | undefined)[] = [], sounds: string[] = []
  down(on, commandLine)
  on('ui.status', ($, e) => { statuses.push(e.text); return { value: undefined } })
  on('audio.play', ($, e) => { sounds.push('asset' in e.clip ? String(e.clip.asset) : '?'); return { value: undefined } })
  on('fs.exists', ($, e) => ({ value: e.path === `${ROOT}/plans` || e.path === PROGRESS || (e.path === ISSUES && register.text != null) || (e.path === CONFIG && config.text != null) || (e.path === USAGE && usage.text != null) }))
  on('fs.list', () => ({ value: [{ name: 'demo', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false }, { name: 'README.md', kind: 'file' as const, size: 3, mtimeMs: 0, isLink: false }] }))
  on('fs.stat', ($, e) => (e.path === PROGRESS ? { value: { kind: 'file' as const, size: file.text.length, mtimeMs: file.mtime, isLink: false } } : e.path === CONFIG && config.text != null ? { value: { kind: 'file' as const, size: config.text.length, mtimeMs: config.mtime, isLink: false } } : e.path === USAGE && usage.text != null ? { value: { kind: 'file' as const, size: usage.text.length, mtimeMs: usage.mtime, isLink: false } } : { deny: 'ENOENT' }))
  on('fs.read', ($, e) => (e.path === PROGRESS ? { value: file.text } : e.path === ISSUES && register.text != null ? { value: register.text } : e.path === CONFIG && config.text != null ? { value: config.text } : e.path === USAGE && usage.text != null ? { value: usage.text } : { deny: 'ENOENT' }))
  on('ui.toast', ($, e) => { toasts.push(e.text + (e.timeoutMs ? ` (${e.timeoutMs} ms)` : '')); return { value: undefined } })
  on('ui.open', ($, e) => { opened.push(e.id + (e.closeOnEscape ? ' (Esc closes)' : '')); return { value: { isPlaced: true as const } } })
  on('ui.close', ($, e) => { closed.push(e.id); return { value: undefined } })
  on('prompt.fill', ($, e) => { filled.push(`${e.mode}:${e.text}`); return { isFilled: true } })
  return { file, register, config, usage, toasts, opened, filled, closed, statuses, sounds }
}

// The head of the banner during a run: a spinning wheel
const WHEEL = /^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] $/

const BAND = { component: 'AbovePrompt' as const, props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 10, bodyColumns: 140, scroll: { offset: 0, bodyRows: 9 }, view: {} } }
const PANE = { component: 'Pane' as const, requestId: 'orchestre', props: { title: 'Orchestre', isFocused: true, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 30 }, view: {} } }
const CMD = (args: string, columns = 120) => ({ command: 'progress', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns } }) as never

// A minute of animation at 150 ms: a few seconds of drawings under the kit
test('banner, /progress and notifications during a run, on the terminal and the desktop', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect(registered).toEqual(['progress'])
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface, ...BAND })
    expect(await ui.find({ text: WHEEL })).toBeDefined()
    expect(await ui.find({ text: /0\/3/ })).toBeDefined()
    expect(await ui.find({ text: /◐ T01 / })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: 'work' }))?.props.color).toBe('suggestion')
    expect((await ui.find({ type: 'Text', text: /^█+$/ }))?.props.color).toBe('suggestion')
    expect(await ui.find({ text: /⏱ 30 min/ })).toBeDefined()
    expect(await ui.find({ text: /banner of another mod/ })).toBeDefined()
    await ui.unmount()
  }
  // Without a write of progress.json, the banner already shown is redrawn at each frame: the wheel spins, the duration goes on
  const mounted = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  const frame = async () => String((await mounted.find({ text: WHEEL }))?.children?.[0] ?? '')
  const before = await frame()
  await clock.advance(150)
  expect(await frame()).not.toBe(before)
  await clock.advance(60000)
  expect(await mounted.find({ text: /⏱ 31 min/ })).toBeDefined()
  await mounted.unmount()
  const text = await $.command.run(CMD('text'))
  expect(text.text ?? '').toMatch(/^▶ demo {2}◉○/)
  // T01 merged, T02 waits for a human: one notification at the next read, for what asks for someone
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { status: 'needs-human', blocker: ['secret'] }), task('T03', 2)])
  w.file.mtime = 2
  await clock.advance(2100)
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
})

// The step `challenge` (0.22.0): the banner names it in its color, the pane shows it on the line of the task
test('step challenge (0.22.0): the banner and the tasks card say it, in the color of the step', async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = doc([task('T01', 1, { step: 'challenge', isolated: true, start: '2026-10-08T11:31:00+02:00' }), task('T02', 1), task('T03', 2)])
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: /◐ T01 / })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: 'challenge' }))?.props.color).toBe('claude')
  await ui.unmount()
})

// Run 1 stopped on an issue for a human on T02, a review and an auto-decision of T01
const STOPPED = doc([task('T01', 1, { status: 'merged', attempts: 2 }), task('T02', 1, { status: 'needs-human', blocker: ['secret missing'] })], {
  runs: [run({ mode: 'phase', status: 'awaiting-ruling', end: '2026-10-08T11:50:00+02:00', waiting: ['T02'] })],
  issues: [{ run: 1, task: 'T02', title: 'Missing secret', context: '', human: true, role: 'stop', status: 'open', chosen_option: null, options: [] }],
  reviews: [{ task: 'T01', phase: 1, text: '.env.example: add MR_MAX', run: 1, at: '2026-10-08T11:40:00+02:00' }],
  auto_decisions: [{ run: 1, task: 'T01', title: 'Threshold', option: 'A', description: 'cap at 30 s' }],
})

test('/progress pane: a view in cards, its keys, its buttons; the actions prepared in the prompt', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = STOPPED
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  expect(r.text ?? '').toBe('Progress of demo opened in the pane.')
  expect(w.opened).toEqual(['orchestre (Esc closes)'])
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    // At the top, the overall state; then a blank line, without the keys that scrolled to a card nor their help (0.13.1)
    expect(await ui.find({ type: 'Text', text: ' ⚠ 1 YOUR TURN ' })).toBeDefined()
    for (const id of ['yourTurn', 'run', 'tasks', 'log']) expect(await ui.find({ type: 'Button', key: `nav-${id}` })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /1-9: act/ })).toBeUndefined()
    // The cards, in order, with their border: "Your turn" in amber, the stopped run in amber too
    expect((await ui.find({ type: 'Text', text: '⚠ Your turn' }))?.props.color).toBe('warning')
    // 0.19.0: the label of each line on its right, `now` bold in `suggestion`, the others grey; the grey line before the first of them
    const nowLabel = await ui.find({ type: 'Text', text: /^now$/ })
    expect([nowLabel?.props.color, nowLabel?.props.bold]).toEqual(['suggestion', true])
    expect((await ui.find({ type: 'Text', text: /^after phase 1$/ }))?.props.dimColor).toBe(true)
    expect(await ui.find({ type: 'Text', text: /^ {2}── later ─+$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^■ Run 1 · phase 1 · stop at each phase$/ })).toBeDefined()
    expect((await ui.find({ key: 'card-yourTurn' }))?.props.borderStyle).toBe('round')
    expect((await ui.find({ key: 'card-run' }))?.props.borderColor).toBe('warning')
    expect((await ui.find({ key: 'card-tasks' }))?.props.borderStyle).toBeUndefined()
    // One key per line of "Your turn"; what comes next after the run: a button in brackets, without a key (0.16.0)
    const action = (k: string) => ui.find({ type: 'Button', key: `action-${k}` })
    expect([(await action('1'))?.props.label, (await action('1'))?.props.hotkey, (await action('1'))?.props.plain]).toEqual(['T02 · Missing secret (human)', '1', true])
    expect((await action('2'))?.props.label).toBe('T01 · .env.example: add MR_MAX')
    expect((await action('3'))?.props.label).toBe('T01 · Threshold: A (cap at 30 s)')
    const next = await action('next')
    expect([next?.props.label, next?.props.hotkey, next?.props.plain]).toEqual(['Command in the prompt', undefined, undefined])
    expect(await action('c')).toBeUndefined()
    expect(await action('p')).toBeUndefined()
    // An empty log: nothing for l to show
    expect(await ui.find({ type: 'Button', key: 'log-full' })).toBeUndefined()
    expect(await ui.find({ key: 'card-detail' })).toBeUndefined()
    // 1 to 9: a first press shows the detail card above "Your turn", with its border and ✕ Close on x; a second press on the
    // same line closes it, without acting (0.16.0). $.state is kept by the test and does not redraw: the pane is mounted
    // again after each press
    const filledBefore = w.filled.length
    await ui.press({ key: 'action-1' })
    await ui.unmount()
    const pane = () => $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    const one = await pane()
    expect(w.filled.length).toBe(filledBefore)
    expect([(await one.find({ key: 'card-detail' }))?.props.borderStyle, (await one.find({ key: 'card-detail' }))?.props.borderColor]).toEqual(['round', 'claude'])
    expect(await one.find({ type: 'Text', text: '▸ Detail' })).toBeDefined()
    expect(await one.find({ type: 'Text', text: '▸' })).toBeDefined()
    // 0.17.0: when and where on top of the card, then what it is
    expect(await one.find({ type: 'Text', text: 'when     ' })).toBeDefined()
    expect(await one.find({ type: 'Text', text: 'Now' })).toBeDefined()
    expect(await one.find({ type: 'Text', text: 'where    ' })).toBeDefined()
    // 0.21.0: an issue is answered here, applied when the next run starts
    expect(await one.find({ type: 'Text', text: /^Here: applied when the next run starts$/ })).toBeDefined()
    expect(await one.find({ type: 'Text', text: /^─+$/ })).toBeDefined()
    const close = await one.find({ type: 'Button', key: 'detail-close' })
    expect([close?.props.label, close?.props.hotkey]).toEqual(['✕ Close', 'x'])
    const act = await one.find({ type: 'Button', key: 'detail-act' })
    expect([act?.props.label, act?.props.hotkey, act?.props.plain]).toEqual(['Ask Claude', undefined, undefined])
    // An item to settle: neither Done nor Ticket nor Edit text
    for (const k of ['detail-done', 'detail-ticket', 'detail-edit']) expect(await one.find({ type: 'Button', key: k })).toBeUndefined()
    await one.press({ key: 'action-1' })
    await one.unmount()
    // Closed, nothing in the prompt. Then 2 shows its detail, its first button prepares the prompt
    const two = await pane()
    expect(await two.find({ key: 'card-detail' })).toBeUndefined()
    expect(w.filled.length).toBe(filledBefore)
    await two.press({ key: 'action-2' })
    await two.unmount()
    const twoDetail = await pane()
    expect(await twoDetail.find({ type: 'Text', text: /\.env\.example: add MR_MAX/ })).toBeDefined()
    // A review (0.16.0): Done, Ticket, Edit text, in brackets, without a key
    const buttons = await Promise.all(['detail-act', 'detail-done', 'detail-ticket', 'detail-edit'].map(k => twoDetail.find({ type: 'Button', key: k })))
    expect(buttons.map(b => [b?.props.label, b?.props.hotkey, b?.props.plain])).toEqual([['Review with Claude', undefined, undefined], ['✓ Done', undefined, undefined], ['→ Ticket', undefined, undefined], ['✎ Edit text', undefined, undefined]])
    await twoDetail.press({ key: 'detail-act' })
    await twoDetail.unmount()
    // 3, then 2: the detail card follows; x closes it without acting
    const three = await pane()
    expect(await three.find({ key: 'card-detail' })).toBeUndefined()
    await three.press({ key: 'action-3' })
    await three.unmount()
    const switched = await pane()
    expect((await switched.find({ type: 'Button', key: 'detail-act' }))?.props.label).toBe('Go over with Claude')
    await switched.press({ key: 'action-2' })
    await switched.unmount()
    const closing = await pane()
    expect((await closing.find({ type: 'Button', key: 'detail-act' }))?.props.label).toBe('Review with Claude')
    await closing.press({ key: 'detail-close' })
    await closing.unmount()
    const closed = await pane()
    expect(await closed.find({ key: 'card-detail' })).toBeUndefined()
    await closed.press({ key: 'action-next' })
    await closed.unmount()
  }
  expect(w.filled).toEqual([
    'append:Review with me, before the PR, then close it with /orchestre:done once I say it is dealt with (review of T01): .env.example: add MR_MAX', 'append:/orchestre:run plans/demo --resume --mode phase --parallelism 2',
    'append:Review with me, before the PR, then close it with /orchestre:done once I say it is dealt with (review of T01): .env.example: add MR_MAX', 'append:/orchestre:run plans/demo --resume --mode phase --parallelism 2',
  ])
  // Scrolling to a card ($.ui.scroll) needs the layout of the engine, which the test kit does not have
  expect(w.toasts.filter(t => t === 'In the prompt: read it, complete it, then send it. Nothing was sent.').length).toBe(4)
  // Narrow: no more borders
  const narrow = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE, props: { ...PANE.props, bodyColumns: 50 } })
  expect((await narrow.find({ key: 'card-run' }))?.props.borderStyle).toBeUndefined()
  await narrow.unmount()
  // Plan finished: what comes next is the PR draft, its reviews as a task list (0.16.0)
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 2 }), task('T02', 1, { status: 'merged', attempts: 1 })], {
    runs: [run({ number: 2, status: 'finished', start: '2026-10-08T11:52:00+02:00', end: '2026-10-08T11:58:00+02:00' })],
    reviews: [{ task: 'T01', phase: 1, text: '.env.example: add MR_MAX', run: 1, at: '2026-10-08T11:40:00+02:00' }],
  })
  w.file.mtime = 2
  await clock.advance(2100)
  const end = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect((await end.find({ type: 'Text', text: '✓ Nothing waits for you now' }))?.props.color).toBe('success')
  expect((await end.find({ key: 'card-yourTurn' }))?.props.borderColor).toBe('subtle')
  expect(await end.find({ type: 'Text', text: /^ {2}── later ─+$/ })).toBeDefined()
  expect(await end.find({ type: 'Text', text: 'before the PR' })).toBeDefined()
  expect((await end.find({ type: 'Button', key: 'action-next' }))?.props.label).toBe('PR draft in the prompt')
  await end.press({ key: 'action-next' })
  await end.unmount()
  expect(w.filled.at(-1) ?? '').toMatch(/^append:Plan demo: 2\/2 tasks merged, 1 run\.[\s\S]*- \[ \] T01: \.env\.example: add MR_MAX/)
})

// 0.16.0: the buttons of a review or an auto-decision run progress.mjs, without a prompt nor a turn of Claude
const REVIEWS = (marks: { done?: boolean; ticket?: boolean; label?: string; closed?: boolean } = {}) => doc([task('T01', 1, { status: 'merged', attempts: 1 })], {
  runs: [run({ status: 'finished', end: '2026-10-08T11:58:00+02:00' })],
  ...(marks.closed ? { closed: '2026-10-08T12:00:00+02:00' } : {}),
  reviews: [{ task: 'T01', phase: 1, text: '.env.example: add MR_MAX', run: 1, at: '2026-10-08T11:40:00+02:00', ...(marks.done ? { done: '2026-10-08T12:00:00+02:00' } : {}), ...(marks.ticket ? { ticket: '2026-10-08T12:00:00+02:00' } : {}), ...(marks.label ? { label: marks.label } : {}) }],
  auto_decisions: [{ run: 1, task: 'T01', title: 'Threshold', option: 'A', description: 'cap at 30 s' }],
})
// `as never` on the handler returns: the engine types a process.run answer more narrowly than the literals the fakes give
function progressScript(on: On, w: ReturnType<typeof world>, node: 'path' | 'homebrew' | 'none' = 'path') {
  const calls: string[] = []
  on('process.run', ($, e) => {
    const [bin, first, verb, dir] = e.argv
    const found = node === 'path' ? bin === 'node' : node === 'homebrew' ? bin === '/opt/homebrew/bin/node' : false
    if (first === '--version') return found ? { value: { exitCode: 0, stdout: 'v22.1.0\n', stderr: '' } } as never : { deny: `spawn ${bin} ENOENT` } as never
    if (!found) return { deny: `spawn ${bin} ENOENT` } as never
    calls.push(`${String(bin).replace(/.*\//, '')} ${String(first).replace(/^.*\/(scripts\/progress\.mjs)$/, '$1')} ${verb} ${dir} ${e.init?.stdin ?? ''} (cwd ${e.init?.cwd})`)
    const E = JSON.parse(e.init?.stdin ?? '{}') as { kind: string; label?: string | null }
    if (verb === 'close-plan' || verb === 'reopen-plan') {
      w.file.text = REVIEWS({ closed: verb === 'close-plan' }); w.file.mtime++
      return { value: { exitCode: 0, stdout: verb === 'close-plan' ? 'progress: plan closed, 2 items left open (in the PR draft); /progress no longer follows it\n' : 'progress: plan open again; /progress follows it\n', stderr: '' } } as never
    }
    const marks = verb === 'ack' ? { done: true } : verb === 'ticket' ? { ticket: true } : verb === 'relabel' && E.label ? { label: E.label } : {}
    if (E.kind === 'review') { w.file.text = REVIEWS(marks); w.file.mtime++ }
    const what = `${E.kind === 'review' ? 'review' : 'auto-decision'} of T01`
    const out = { ack: `${what} done; it leaves "Your turn"`, ticket: `${what} moved to tickets; it leaves "Your turn"`, reopen: `${what} open again; back in "Your turn"`, relabel: `${what}: text changed; HANDOFF.md keeps the original` }[String(verb)]
    return { value: { exitCode: 0, stdout: `progress: ${out}\n`, stderr: '' } } as never
  })
  return calls
}

test('buttons of "Your turn" (0.16.0): Done, Ticket, Edit text and Undo run progress.mjs from the repository; the last action and Undo', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = REVIEWS()
  const calls = progressScript(on, w)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const pressIn = async (...keys: string[]) => { for (const key of keys) { const ui = await pane(); await ui.press({ key }); await ui.unmount() } }
  // Done: progress.mjs ack, its object on standard input, from the root of the repository; nothing in the prompt
  await pressIn('action-1', 'detail-done')
  expect(calls).toEqual(['node scripts/progress.mjs ack plans/demo {"kind":"review","task":"T01","text":".env.example: add MR_MAX"} (cwd /repo)'])
  expect(w.filled).toEqual([])
  expect(w.toasts.at(-1)).toBe('T01 · review done')
  let ui = await pane()
  expect(await ui.find({ key: 'card-detail' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /\.env\.example: add MR_MAX/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'T01 · review done' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'undo' }))?.props.label).toBe('Undo')
  await ui.press({ key: 'undo' })
  await ui.unmount()
  // Undo: progress.mjs reopen; the review is back, no last action left
  expect(calls.at(-1)).toBe('node scripts/progress.mjs reopen plans/demo {"kind":"review","task":"T01","text":".env.example: add MR_MAX"} (cwd /repo)')
  expect(w.toasts.at(-1)).toBe('Undone: T01 · review is back in "Your turn".')
  ui = await pane()
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('T01 · .env.example: add MR_MAX')
  await ui.unmount()
  // Ticket on the auto-decision: progress.mjs ticket, by its title
  await pressIn('action-2', 'detail-ticket')
  expect(calls.at(-1)).toBe('node scripts/progress.mjs ticket plans/demo {"kind":"decision","task":"T01","text":"Threshold"} (cwd /repo)')
  expect(w.toasts.at(-1)).toBe('T01 · auto-decision moved to tickets')
  // Edit text: a field with the text shown; Enter saves through progress.mjs relabel; Undo gives the original back
  await pressIn('action-1', 'detail-edit')
  ui = await pane()
  expect((await ui.find({ key: 'detail-input' }))?.props.value).toBe('.env.example: add MR_MAX')
  expect(await ui.find({ type: 'Button', key: 'detail-save' })).toBeDefined()
  await ui.input({ key: 'detail-input', text: '.env.example: add MR_MAX (checked in GitHub)' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('node scripts/progress.mjs relabel plans/demo {"kind":"review","task":"T01","text":".env.example: add MR_MAX","label":".env.example: add MR_MAX (checked in GitHub)"} (cwd /repo)')
  expect(w.toasts.at(-1)).toBe('T01 · review: text changed')
  ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('T01 · .env.example: add MR_MAX (checked in GitHub)')
  expect(await ui.find({ key: 'detail-input' })).toBeUndefined()
  await ui.press({ key: 'undo' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('node scripts/progress.mjs relabel plans/demo {"kind":"review","task":"T01","text":".env.example: add MR_MAX","label":null} (cwd /repo)')
  expect(w.toasts.at(-1)).toBe('Undone: T01 · review has its original text back.')
  // The detail card stays open on the item after a save and its Undo; Cancel: nothing written, the field goes
  const before = calls.length
  await pressIn('detail-edit', 'detail-cancel')
  expect(calls.length).toBe(before)
  ui = await pane()
  expect(await ui.find({ key: 'detail-input' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'detail-edit' })).toBeDefined()
  // A second press on its line closes it
  await ui.press({ key: 'action-1' })
  await ui.unmount()
  ui = await pane()
  expect(await ui.find({ key: 'card-detail' })).toBeUndefined()
  await ui.unmount()
})

// T07B: two reviews of one task that quote the same passage show as one item (D5); Done and Undo act on both
test('buttons of "Your turn" (T07B): Done and Ticket on merged duplicate reviews close each one with its own text; Undo brings every one back', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  const TEXTS = ['Fix `a.js` once', 'Also `a.js` twice']
  const open = new Set(TEXTS)
  const write = () => {
    w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 })], {
      runs: [run({ status: 'finished', end: '2026-10-08T11:58:00+02:00' })],
      reviews: TEXTS.filter(t => open.has(t)).map(text => ({ task: 'T01', phase: 1, text, run: 1, at: '2026-10-08T11:40:00+02:00' })),
    })
    w.file.mtime++
  }
  write()
  const calls: string[] = []
  on('process.run', ($, e) => {
    const [bin, first, verb] = e.argv
    if (first === '--version') return bin === 'node' ? { value: { exitCode: 0, stdout: 'v22.1.0\n', stderr: '' } } as never : { deny: `spawn ${bin} ENOENT` } as never
    const E = JSON.parse(e.init?.stdin ?? '{}') as { text: string }
    calls.push(`${verb} ${E.text}`)
    if (verb === 'ack' || verb === 'ticket') open.delete(E.text); else open.add(E.text)
    write()
    return { value: { exitCode: 0, stdout: `progress: review of T01 ${verb}\n`, stderr: '' } } as never
  })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const pressIn = async (...keys: string[]) => { for (const key of keys) { const ui = await pane(); await ui.press({ key }); await ui.unmount() } }
  let ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('T01 · Fix `a.js` once')
  expect(await ui.find({ type: 'Button', key: 'action-2' })).toBeUndefined()
  await ui.unmount()
  // Done: one ack per review, each with its own text; none shows again; one last line
  await pressIn('action-1', 'detail-done')
  expect(calls).toEqual(['ack Fix `a.js` once', 'ack Also `a.js` twice'])
  ui = await pane()
  expect(await ui.find({ type: 'Button', key: 'action-1' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /a\.js/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'T01 · review done' })).toBeDefined()
  expect(w.toasts.at(-1)).toBe('T01 · review done')
  // Undo: both are back
  await ui.press({ key: 'undo' })
  await ui.unmount()
  expect(calls.slice(2)).toEqual(['reopen Fix `a.js` once', 'reopen Also `a.js` twice'])
  expect([...open]).toEqual(['Fix `a.js` once', 'Also `a.js` twice'])
  ui = await pane()
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  await ui.unmount()
  // Ticket: the same, through progress.mjs ticket
  await pressIn('action-1', 'detail-ticket')
  expect(calls.slice(4)).toEqual(['ticket Fix `a.js` once', 'ticket Also `a.js` twice'])
  expect(open.size).toBe(0)
})

// 0.26.0 (Q4): from two open auto-decisions, one folded line; All done is one progress.mjs ack of the whole list
test('folded auto-decisions (0.26.0): All done runs one ack with the 12, then Undo one reopen with the same 12; Go over fills the prompt and sends nothing; Show the 12 and Fold', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  const TITLES = Array.from({ length: 12 }, (_, i) => `Decision ${i + 1}`)
  const open = new Set(TITLES)
  const write = () => {
    w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 })], {
      runs: [run({ status: 'finished', end: '2026-10-08T11:58:00+02:00' })],
      auto_decisions: TITLES.map(title => ({ run: 1, task: 'T01', title, option: 'A', description: '', ...(open.has(title) ? {} : { done: '2026-10-08T12:00:00+02:00' }) })),
    })
    w.file.mtime++
  }
  write()
  const calls: string[] = []
  on('process.run', ($, e) => {
    const [bin, first, verb] = e.argv
    if (first === '--version') return bin === 'node' ? { value: { exitCode: 0, stdout: 'v22.1.0\n', stderr: '' } } as never : { deny: `spawn ${bin} ENOENT` } as never
    const E = JSON.parse(e.init?.stdin ?? '{}') as { items: { text: string }[] }
    calls.push(`${verb} ${e.init?.stdin}`)
    for (const { text } of E.items) { if (verb === 'ack') open.delete(text); else open.add(text) }
    write()
    return { value: { exitCode: 0, stdout: `progress: ${E.items.length} ${verb === 'ack' ? 'done; they leave' : 'open again; back in'} "Your turn"\n`, stderr: '' } } as never
  })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const items = JSON.stringify({ items: TITLES.map(text => ({ kind: 'decision', task: 'T01', text })) })
  let ui = await pane()
  // Folded: one line with the key 1, its three buttons; none of the 12 has a line of its own
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('12 auto-decisions to go over')
  expect(await ui.find({ type: 'Button', key: 'action-2' })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'go-over' }))?.props.label).toBe('Go over with Claude')
  expect((await ui.find({ type: 'Button', key: 'done-all' }))?.props.label).toBe('✓ All done')
  expect((await ui.find({ type: 'Button', key: 'unfold' }))?.props.label).toBe('Show the 12')
  // Go over with Claude: every auto-decision in the prompt, nothing sent, nothing run
  await ui.press({ key: 'go-over' })
  expect(w.filled).toHaveLength(1)
  expect(w.filled[0]).toMatch(/^append:Go over the 12 open auto-decisions with me, then close each one with \/orchestre:done once I say it is dealt with:\n1\. T01 · Decision 1: A\n/)
  expect(w.filled[0]).toContain('12. T01 · Decision 12: A')
  expect(calls).toEqual([])
  // All done: one ack with the 12 items, from the root of the repository
  await ui.press({ key: 'done-all' })
  await ui.unmount()
  expect(calls).toEqual([`ack ${items}`])
  expect(w.toasts.at(-1)).toBe('12 done; they leave "Your turn"')
  ui = await pane()
  expect(await ui.find({ type: 'Button', key: 'action-1' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '12 auto-decisions done' })).toBeDefined()
  // Undo: one reopen with the same 12 items; the folded line is back
  await ui.press({ key: 'undo' })
  await ui.unmount()
  expect(calls).toEqual([`ack ${items}`, `reopen ${items}`])
  expect(w.toasts.at(-1)).toBe('Undone: 12 auto-decisions are back in "Your turn".')
  expect([...open]).toEqual(TITLES)
  ui = await pane()
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('12 auto-decisions to go over')
  // Show the 12: each has its line, keys 1 to 9 and a second page, [ Fold ] to go back
  await ui.press({ key: 'unfold' })
  await ui.unmount()
  ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('T01 · Decision 1: A')
  expect((await ui.find({ type: 'Button', key: 'action-9' }))?.props.label).toBe('T01 · Decision 9: A')
  expect((await ui.find({ type: 'Button', key: 'page' }))?.props.label).toBe('Next 3 ›')
  expect(await ui.find({ type: 'Button', key: 'go-over' })).toBeUndefined()
  await ui.press({ key: 'page' })
  await ui.unmount()
  ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-3' }))?.props.label).toBe('T01 · Decision 12: A')
  expect((await ui.find({ type: 'Button', key: 'fold' }))?.props.label).toBe('Fold')
  await ui.press({ key: 'fold' })
  await ui.unmount()
  ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('12 auto-decisions to go over')
  expect(await ui.find({ type: 'Button', key: 'page' })).toBeUndefined()
  await ui.unmount()
  expect(calls).toHaveLength(2)
})

// F10 of V07R: an auto-decision closed elsewhere (/orchestre:done) after the pane was drawn is left out of All done, so that
// Undo does not bring it back
test('folded auto-decisions (0.26.0): All done leaves out what was closed elsewhere since the pane was drawn; Undo reopens only what it closed', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  const TITLES = ['Decision 1', 'Decision 2', 'Decision 3']
  const open = new Set(TITLES)
  const write = () => {
    w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 })], {
      runs: [run({ status: 'finished', end: '2026-10-08T11:58:00+02:00' })],
      auto_decisions: TITLES.map(title => ({ run: 1, task: 'T01', title, option: 'A', description: '', ...(open.has(title) ? {} : { done: '2026-10-08T12:00:00+02:00' }) })),
    })
    w.file.mtime++
  }
  write()
  const calls: string[] = []
  on('process.run', ($, e) => {
    const [bin, first, verb] = e.argv
    if (first === '--version') return bin === 'node' ? { value: { exitCode: 0, stdout: 'v22.1.0\n', stderr: '' } } as never : { deny: `spawn ${bin} ENOENT` } as never
    const E = JSON.parse(e.init?.stdin ?? '{}') as { items: { text: string }[] }
    calls.push(`${verb} ${E.items.map(x => x.text).join(', ')}`)
    for (const { text } of E.items) { if (verb === 'ack') open.delete(text); else open.add(text) }
    write()
    return { value: { exitCode: 0, stdout: `progress: ${E.items.length} ${verb === 'ack' ? 'done; they leave' : 'open again; back in'} "Your turn"\n`, stderr: '' } } as never
  })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  let ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('3 auto-decisions to go over')
  // /orchestre:done closes Decision 2 in another session; the pane still shows the three
  open.delete('Decision 2')
  write()
  await ui.press({ key: 'done-all' })
  await ui.unmount()
  expect(calls).toEqual(['ack Decision 1, Decision 3'])
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: '2 auto-decisions done' })).toBeDefined()
  await ui.press({ key: 'undo' })
  await ui.unmount()
  expect(calls).toEqual(['ack Decision 1, Decision 3', 'reopen Decision 1, Decision 3'])
  expect(w.toasts.at(-1)).toBe('Undone: 2 auto-decisions are back in "Your turn".')
  // Decision 2 stays closed: the line is back for the two the press closed
  expect([...open].sort()).toEqual(['Decision 1', 'Decision 3'])
  ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('2 auto-decisions to go over')
  await ui.unmount()
})

// F9 of V07R: the version comes from plugin.json through $.fs.read, once; a manifest that cannot be read is not read again
function versionWorld(on: On, manifest: string | null) {
  const reads: string[] = []
  down(on)
  on('fs.exists', ($, e) => ({ value: e.path === `${ROOT}/plans` || e.path === PROGRESS }))
  on('fs.list', () => ({ value: [{ name: 'demo', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false }] }))
  on('fs.stat', ($, e) => (e.path === PROGRESS ? { value: { kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false } } : { deny: 'ENOENT' }))
  on('fs.read', ($, e) => {
    if (e.path.endsWith('/.claude-plugin/plugin.json')) { reads.push(e.path); return manifest == null ? { deny: 'ENOENT' } : { value: manifest } }
    return e.path === PROGRESS ? { value: STOPPED } : { deny: 'ENOENT' }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }) as never)
  return reads
}
test('header (0.26.0): the version of plugin.json after ORCHESTRE in the pane and in /progress text, read once', async ($, on) => {
  mock.clock(on, { now: T0 })
  const reads = versionWorld(on, JSON.stringify({ name: 'orchestre', version: '9.8.7' }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect((await $.command.run(CMD('text'))).text ?? '').toMatch(/^orchestre 9\.8\.7\n■ demo {2}/)
  for (let i = 0; i < 3; i++) {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
    expect(await ui.find({ type: 'Text', text: ' 9.8.7' })).toBeDefined()
    await ui.unmount()
  }
  expect(reads).toHaveLength(1)
  expect(reads[0]).toMatch(/\/\.claude-plugin\/plugin\.json$/)
})
test('header (0.26.0): plugin.json that cannot be read: the header of 0.25.1, and the manifest is not read again at each render', async ($, on) => {
  mock.clock(on, { now: T0 })
  const reads = versionWorld(on, null)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect((await $.command.run(CMD('text'))).text ?? '').toMatch(/^■ demo {2}/)
  for (let i = 0; i < 3; i++) {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
    expect(await ui.find({ type: 'Text', text: 'ORCHESTRE' })).toBeDefined()
    await ui.unmount()
  }
  expect((await $.command.run(CMD('text'))).text ?? '').toMatch(/^■ demo {2}/)
  expect(reads).toHaveLength(1)
})

test('[ Close the plan ] (0.16.1): the banner goes at once, the pane closes at the next prompt, the plan is no longer followed; /progress plans/<name> and Reopen', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = REVIEWS()
  const calls = progressScript(on, w)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const band = async () => { const b = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND }); const found = await b.find({ type: 'Text', text: /^demo$/ }); await b.unmount(); return found }
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect(await band()).toBeDefined()
  let ui = await pane()
  const close = await ui.find({ type: 'Button', key: 'close-plan' })
  expect([close?.props.label, close?.props.hotkey, close?.props.plain]).toEqual(['Close the plan', undefined, undefined])
  await ui.press({ key: 'close-plan' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('node scripts/progress.mjs close-plan plans/demo {} (cwd /repo)')
  expect(w.toasts.at(-1)).toBe('Plan closed: nothing shows for it any more. The pane closes at your next prompt.')
  // The banner goes at once; the pane shows the card of the closed plan, without "Your turn"
  expect(await band()).toBeUndefined()
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: '✓ Plan closed' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'reopen-plan' }))?.props.label).toBe('Reopen')
  expect((await ui.find({ type: 'Button', key: 'action-next-closed' }))?.props.label).toBe('PR draft in the prompt')
  expect(await ui.find({ key: 'card-yourTurn' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'close-plan' })).toBeUndefined()
  await ui.unmount()
  expect(w.closed).toEqual([])
  // The next prompt: the pane closes, nothing is followed any more
  await $.prompt.submit({ text: 'thanks' } as never)
  expect(w.closed).toEqual(['orchestre'])
  expect(await band()).toBeUndefined()
  expect(w.statuses.filter(x => x !== undefined)).toEqual([])
  expect((await $.command.run(CMD(''))).text).toBe('orchestre: no plan in progress in this repository; plans/demo is closed. /progress plans/demo shows it.')
  // /progress plans/demo shows it again, with Reopen; Reopen follows it again
  expect((await $.command.run({ ...(CMD('plans/demo') as object), presentation: { isFullscreen: true, columns: 160 } } as never)).text).toBe('Progress of demo opened in the pane.')
  expect(await band()).toBeUndefined()
  ui = await pane()
  await ui.press({ key: 'reopen-plan' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('node scripts/progress.mjs reopen-plan plans/demo {} (cwd /repo)')
  expect(w.toasts.at(-1)).toBe('Plan open again: /progress follows it.')
  expect(await band()).toBeDefined()
})

test('a plan closed in an earlier session (0.16.1): neither banner nor pane opened; a run that starts follows it again', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = REVIEWS({ closed: true })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const b = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await b.find({ type: 'Text', text: /^demo$/ })).toBeUndefined()
  await b.unmount()
  expect(w.opened).toEqual([])
  // A run starts on it (progress.mjs run-start removes "closed"): followed again, and the pane opens by itself
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { step: 'worker', isolated: false, start: '2026-10-08T12:00:30+02:00' })], { runs: [run({ number: 2, start: '2026-10-08T12:00:20+02:00' })] })
  w.file.mtime++
  await clock.advance(2100)
  const again = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await again.find({ type: 'Text', text: /^demo$/ })).toBeDefined()
  await again.unmount()
  expect(w.opened).toEqual(['orchestre (Esc closes)'])
})

test('buttons of "Your turn" (0.16.0): node of Homebrew when the PATH has none; no node at all: /orchestre:done in the prompt', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = REVIEWS()
  const calls = progressScript(on, w, 'homebrew')
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  for (const key of ['action-1', 'detail-done']) { const ui = await pane(); await ui.press({ key }); await ui.unmount() }
  expect(calls).toEqual(['node scripts/progress.mjs ack plans/demo {"kind":"review","task":"T01","text":".env.example: add MR_MAX"} (cwd /repo)'])
})

test('buttons of "Your turn" (0.16.0): no node found, the /orchestre:done that does the same goes into the prompt', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = REVIEWS()
  const calls = progressScript(on, w, 'none')
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  for (const key of ['action-1', 'detail-ticket']) { const ui = await pane(); await ui.press({ key }); await ui.unmount() }
  expect(calls).toEqual([])
  expect(w.filled).toEqual(['append:/orchestre:done plans/demo ticket review T01 .env.example: add MR_MAX'])
  expect(w.toasts.at(-1) ?? '').toMatch(/^orchestre: Claude Code did not find node to run progress\.mjs .* \/orchestre:done is in the prompt instead: send it\. \(15000 ms\)$/)
})

// 0.11.0: the model planned and the model used of each task
const MODELS = doc([
  task('T01', 1, { step: 'fix', isolated: true, attempts: 2, start: '2026-10-08T11:31:00+02:00', model_used: 'opus' }),
  task('T02', 1, { step: 'worker', isolated: true, start: '2026-10-08T11:32:00+02:00', model_used: 'sonnet' }),
  task('T03', 1, { model: 'haiku', model_used: null }),
], {
  log: [
    { at: '2026-10-08T11:30:00+02:00', kind: 'run', task: null, text: 'run 1: phase 1, mode auto, 2 in parallel' },
    { at: '2026-10-08T11:30:10+02:00', kind: 'pilot', task: null, text: 'settings checked' },
    { at: '2026-10-08T11:30:20+02:00', kind: 'pilot', task: null, text: 'plan committed on plan/demo' },
    { at: '2026-10-08T11:31:00+02:00', kind: 'task', task: 'T01', text: 'T01 starts (worktree)' },
    { at: '2026-10-08T11:40:00+02:00', kind: 'rejection', task: 'T01', text: 'T01: attempt 1 rejected (evaluation): 1 gap(s)' },
    { at: '2026-10-08T11:40:00+02:00', kind: 'model', task: 'T01', text: 'T01: sonnet → opus (architecture gap)' },
    { at: '2026-10-08T11:40:00+02:00', kind: 'step', task: 'T01', text: 'T01: fix (attempt 2)' },
  ],
})

test('task lines: the model used, "planned → used" when they differ, the planned one before the worker; changes in the log (0.11.0); formats not read', async ($, on) => {
  mock.clock(on, { now: T0 })
  const memory = state(on)
  const w = world(on)
  w.file.text = MODELS
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  expect(r.text ?? '').toMatch(/opened in the pane/)
  expect(w.toasts.filter(t => /format/.test(t))).toEqual([])
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    // T01: planned sonnet, fixed on opus; T02: sonnet, as planned; T03: haiku planned, not started yet
    const used = await ui.find({ type: 'Text', text: /^opus$/ })
    expect([used?.props.color, used?.props.bold]).toEqual(['merged', true])
    expect((await ui.find({ type: 'Text', text: /^sonnet → $/ }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: /^sonnet$/ }))?.props.color).toBe('subtle')
    expect((await ui.find({ type: 'Text', text: /^haiku$/ }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: 'fix' }))?.props.color).toBe('warning')
    // The log: the model change, with its glyph, among its last 6 entries
    expect((await ui.find({ type: 'Text', text: /^⇄$/ }))?.props.color).toBe('merged')
    expect(await ui.find({ type: 'Text', text: /T01: sonnet → opus \(architecture gap\)/ })).toBeDefined()
    // l, the counter of the log card (0.13.1): the whole log, then its last entries again. $.state is kept by the test and
    // does not redraw: the pane is mounted again after each press
    const toggle = async (view: typeof ui) => (await view.find({ type: 'Button', key: 'log-full' }))?.props
    expect([(await toggle(ui))?.label, (await toggle(ui))?.hotkey]).toEqual(['all (7)', 'l'])
    expect(await ui.find({ type: 'Text', text: /run 1: phase 1, mode auto/ })).toBeUndefined()
    await ui.press({ key: 'log-full' })
    await ui.unmount()
    const whole = await $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    expect((await toggle(whole))?.label).toBe('less')
    expect(await whole.find({ type: 'Text', text: /run 1: phase 1, mode auto/ })).toBeDefined()
    await whole.press({ key: 'log-full' })
    await whole.unmount()
    const short = await $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    expect((await toggle(short))?.label).toBe('all (7)')
    await short.unmount()
  }
  const text = await $.command.run(CMD('text'))
  expect(text.text ?? '').toMatch(/T01 .*sonnet → opus/)
  expect(text.text ?? '').toMatch(/T03 .*haiku/)
  // A format this mod does not read: said once, nothing else
  w.file.text = MODELS.replace('"orchestre-progress/3"', '"orchestre-progress/5"')
  w.file.mtime = 2
  await $.command.run(CMD('text'))
  await $.command.run(CMD('text'))
  expect(w.toasts.filter(t => /format/.test(t))).toEqual(['orchestre: plans/demo/progress.json is in the format orchestre-progress/5; this mod reads orchestre-progress/4 and orchestre-progress/3. Update the orchestre plugin. (15000 ms)'])
  // /clear resets $.state, not what was already said
  memory.erase()
  await $.classic.SessionStart({ source: 'clear' } as never)
  expect(w.toasts.filter(t => /format/.test(t)).length).toBe(1)
  // A progress.json still in a format of 0.11: the next write of progress.mjs converts it
  w.file.text = MODELS.replace('"orchestre-progress/3"', '"orchestre-suivi/2"')
  w.file.mtime = 3
  await $.command.run(CMD('text'))
  expect(w.toasts.filter(t => /format/.test(t)).at(-1)).toBe('orchestre: plans/demo/progress.json is in a format of orchestre 0.11 (orchestre-suivi/2); this mod reads orchestre-progress/4: the next write of progress.mjs converts it. (15000 ms)')
  // The same file in /4 (0.20.0): read as in /3, nothing said
  const said = w.toasts.filter(t => /format/.test(t)).length
  w.file.text = MODELS.replace('"orchestre-progress/3"', '"orchestre-progress/4"')
  w.file.mtime = 4
  const v4 = await $.command.run(CMD('text'))
  expect(w.toasts.filter(t => /format/.test(t)).length).toBe(said)
  expect(v4.text ?? '').toBe(text.text ?? '')
})

test('nothing to follow: no banner, /progress says it; a hosted session waits for its surface, a -p reads nothing', async ($, on) => {
  mock.clock(on, { now: T0 })
  const readBack: string[] = []
  down(on)
  on('fs.exists', ($, e) => { readBack.push(e.path); return { value: false } })
  on('fs.read', ($, e) => { readBack.push(e.path); return { deny: 'ENOENT' } })
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: false })
  expect(readBack).toEqual([])
  // The desktop app hosts the session without a surface at the start, then connects to it
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  expect(readBack.length).toBeGreaterThan(0)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: /▶/ })).toBeUndefined()
  expect(await ui.find({ text: /banner of another mod/ })).toBeDefined()
  await ui.unmount()
  const r = await $.command.run(CMD('', 80))
  expect(r.text ?? '').toBe('orchestre: nothing to follow in this repository: no plans/<name>/progress.json. It appears at the first run of orchestre 0.12 or later. /progress demo plays the demo.')
})

test('a plan of 0.11 (suivi.json, no progress.json): not read, the way to migrate it said once, even after /clear', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const memory = state(on)
  const LEGACY = `${ROOT}/plans/demo/suivi.json`
  const toasts: string[] = [], read: string[] = []
  down(on)
  on('fs.exists', ($, e) => ({ value: e.path === `${ROOT}/plans` || e.path === LEGACY }))
  on('fs.list', () => ({ value: [{ name: 'demo', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false }] }))
  on('fs.stat', ($, e) => (e.path === LEGACY ? { value: { kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false } } : { deny: 'ENOENT' }))
  on('fs.read', ($, e) => { read.push(e.path); return { deny: 'ENOENT' } })
  on('ui.toast', ($, e) => { toasts.push(e.text + (e.timeoutMs ? ` (${e.timeoutMs} ms)` : '')); return { value: undefined } })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.advance(6100)
  const NOTE = 'plans/demo is in the 0.11 format (suivi.json): /orchestre:ready plans/demo or /orchestre:run plans/demo offers to migrate it.'
  expect(toasts).toEqual([`orchestre: ${NOTE} (15000 ms)`])
  expect(read).toEqual([])
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: /▶|■/ })).toBeUndefined()
  await ui.unmount()
  const r = await $.command.run(CMD(''))
  expect(r.text ?? '').toMatch(new RegExp(`^orchestre: nothing to follow in this repository: no plans/<name>/progress\\.json\\. .*\\n${NOTE.replace(/[.()/:]/g, '\\$&')}$`))
  expect(toasts.length).toBe(1)
  memory.erase()
  await $.classic.SessionStart({ source: 'clear' } as never)
  await clock.advance(4100)
  expect(toasts.length).toBe(1)
  // The note is about the plan given: none for a plan without suivi.json
  expect((await $.command.run(CMD('plans/other'))).text ?? '').toMatch(/^orchestre: nothing to follow in this repository: no plans\/<name>\/progress\.json\. [^\n]*$/)
  expect((await $.command.run(CMD('plans/demo'))).text ?? '').toMatch(new RegExp(`\\n${NOTE.replace(/[.()/:]/g, '\\$&')}$`))
})

test('/progress plans/<name> on a plan without progress.json: says which plan is shown instead, and how to migrate a plan of 0.11', async ($, on) => {
  mock.clock(on, { now: T0 })
  const A = `${ROOT}/plans/a/progress.json`, B = `${ROOT}/plans/b/suivi.json`
  const files: Record<string, string> = { [A]: doc([task('T01', 1, { step: 'worker', isolated: true })], { plan: 'a', dir: 'plans/a' }), [B]: '{}', [`${ROOT}/plans/d/progress.json`]: '{"format":"orchestre-progress/9","tasks":[]}' }
  down(on)
  on('fs.exists', ($, e) => ({ value: e.path === `${ROOT}/plans` || e.path in files }))
  on('fs.list', () => ({ value: ['a', 'b', 'c', 'd'].map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }))
  on('fs.stat', ($, e) => (files[e.path] ? { value: { kind: 'file' as const, size: files[e.path]!.length, mtimeMs: e.path === A ? 2 : 1, isLink: false } } : { deny: 'ENOENT' }))
  on('fs.read', ($, e) => (files[e.path] ? { value: files[e.path]! } : { deny: 'ENOENT' }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const b = (await $.command.run(CMD('plans/b text'))).text ?? ''
  expect(b.split('\n').slice(0, 3)).toEqual(['orchestre: plans/b has no progress.json; plans/a is shown instead.', 'plans/b is in the 0.11 format (suivi.json): /orchestre:ready plans/b or /orchestre:run plans/b offers to migrate it.', b.split('\n')[2]!])
  expect(b.split('\n')[2]).toMatch(/^▶ a /)
  expect((await $.command.run(CMD('plans/c text'))).text ?? '').toMatch(/^orchestre: plans\/c has no progress\.json; plans\/a is shown instead\.\n▶ a /)
  expect((await $.command.run(CMD('plans/d text'))).text ?? '').toMatch(/^orchestre: plans\/d\/progress\.json cannot be read by this mod; plans\/a is shown instead\.\n▶ a /)
  expect((await $.command.run(CMD('plans/a text'))).text ?? '').toMatch(/^▶ a /)
})

test('where the pane does not open: /progress gives the state as text, "⤢ Details" says it', async ($, on) => {
  mock.clock(on, { now: T0 })
  const toasts: string[] = []
  down(on)
  on('fs.exists', ($, e) => ({ value: e.path === `${ROOT}/plans` || e.path === PROGRESS }))
  on('fs.list', () => ({ value: [{ name: 'demo', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false }] }))
  on('fs.stat', ($, e) => (e.path === PROGRESS ? { value: { kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false } } : { deny: 'ENOENT' }))
  on('fs.read', ($, e) => (e.path === PROGRESS ? { value: STOPPED } : { deny: 'ENOENT' }))
  on('ui.toast', ($, e) => { toasts.push(e.text); return { value: undefined } })
  on('ui.open', () => ({ value: { isPlaced: false as const } }) as never)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect((await $.command.run(CMD(''))).text ?? '').toMatch(/^■ demo {2}.*\n\n⚠ Your turn\n {2}1 now · 1 to settle/)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  await ui.press({ key: 'details' })
  await ui.unmount()
  expect(toasts).toEqual(['The pane does not open here: /progress text gives the same state.'])
})

test('a desktop session not interactive at the start is followed', async ($, on) => {
  mock.clock(on, { now: T0 })
  const readBack: string[] = []
  down(on)
  on('fs.exists', ($, e) => { readBack.push(e.path); return { value: false } })
  await $.session.start({ cwd: ROOT, surface: 'desktop', isInteractive: false })
  expect(readBack.length).toBeGreaterThan(0)
})

// $.state kept by the test, to simulate /clear, /resume and /branch: all the values go back to their default
function state(on: On) {
  const values = new Map<string, { value: unknown; version: number }>()
  on('state.get', ($, e) => ({ value: values.get(e.key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', ($, e) => {
    const before = values.get(e.key)?.version ?? 0
    if (e.ifVersion != null && e.ifVersion !== before) return { value: { isSet: false, version: before } } as never
    values.set(e.key, { value: e.value, version: before + 1 })
    return { value: { isSet: true, version: before + 1 } } as never
  })
  return { erase: () => values.clear(), put: (key: string, value: unknown) => { values.set(key, { value, version: 1 }) }, get: (key: string) => values.get(key)?.value }
}

// $.store kept by the test, with the values left by an earlier version of the mod
function store(on: On, initial: Record<string, unknown>) {
  const values = new Map(Object.entries(initial))
  on('store.get', ($, e) => ({ value: values.has(e.key) ? values.get(e.key) : null }) as never)
  on('store.set', ($, e) => { values.set(e.key, e.value); return { value: undefined } as never })
  return values
}

const FINISHED = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { status: 'needs-human', blocker: ['secret'] })], {
  runs: [run({ mode: 'phase', status: 'awaiting-ruling', end: '2026-10-08T11:50:00+02:00', waiting: ['T02'] })],
  reviews: [{ task: 'T01', phase: 1, text: '.env.example: add MR_MAX', run: 1, at: '2026-10-08T11:40:00+02:00' }],
})

test('end of run: "✕ Hide" can be clicked, without a key, room of the buttons kept, still hidden after /clear', async ($, on) => {
  mock.clock(on, { now: T0 })
  const memory = state(on)
  const w = world(on)
  w.file.text = FINISHED
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  // A width where the labels fit with "   ⤢ Details" alone (12 cells), not with " ✕ Hide" too (7 more)
  expect([DETAILS_RESERVE, HIDE_RESERVE]).toEqual([12, 7])
  const both = DETAILS_RESERVE + HIDE_RESERVE
  const inst = normalize(JSON.parse(FINISHED))!
  const toReview = (columns: number, reserve: number) => banner(inst, T0, columns, reserve)!.find(m => m.k === 'review')?.t
  let columns = width(banner(inst, T0, 1000)!) + both
  while (columns > 40 && !(toReview(columns, both) === '1' && toReview(columns, DETAILS_RESERVE) === '1 to review')) columns--
  expect([toReview(columns, both), toReview(columns, DETAILS_RESERVE)]).toEqual(['1', '1 to review'])
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND, props: { ...BAND.props, bodyColumns: columns } })
  expect(await ui.find({ text: /■ / })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'goto-review' }))?.props.label).toBe('1')
  // Two buttons to click, with their icon, without a key
  const details = await ui.find({ key: 'details' }), hide = await ui.find({ key: 'hide' })
  expect([details?.props.label, details?.props.hotkey, hide?.props.label, hide?.props.hotkey]).toEqual(['⤢ Details', undefined, '✕ Hide', undefined])
  expect(w.statuses).toEqual([])
  await ui.press({ key: 'hide' })
  await ui.unmount()
  // Hidden, the banner leaves a trace in the status line: a review is left, and a task that waits
  expect(w.statuses).toEqual(['orchestre ■ 1/2 · ⚑ 1 · ⚠ 1'])
  const hidden = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await hidden.find({ text: /■ / })).toBeUndefined()
  expect(await hidden.find({ text: /banner of another mod/ })).toBeDefined()
  await hidden.unmount()
  // /clear resets $.state without running session.start again: the choice comes back with classic.SessionStart
  memory.erase()
  await $.classic.SessionStart({ source: 'clear' } as never)
  const after = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await after.find({ text: /■ / })).toBeUndefined()
  await after.unmount()
})

test('banner: "to review" and "your turn" open the pane on the "Your turn" card, "Details" at the top', async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = FINISHED
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface, ...BAND })
    // The glyph keeps its color; the mention is a button (the kit does not render the hover style)
    expect((await ui.find({ type: 'Text', text: '⚠ ' }))?.props.color).toBe('warning')
    expect((await ui.find({ type: 'Button', key: 'goto-your-turn' }))?.props.label).toBe('1 your turn')
    expect((await ui.find({ type: 'Button', key: 'goto-review' }))?.props.label).toBe('1 to review')
    expect((await ui.find({ type: 'Button', key: 'details' }))?.props.label).toBe('⤢ Details')
    await ui.press({ key: 'goto-your-turn' })
    await ui.press({ key: 'goto-review' })
    await ui.press({ key: 'details' })
    await ui.unmount()
  }
  expect(w.opened).toEqual(Array(6).fill('orchestre (Esc closes)'))
})

test('notifications: only what asks for someone, with a sound after /progress sound', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const saved = store(on, {})
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect((await $.command.run(CMD('sound'))).text ?? '').toBe('orchestre: sound on when something waits for you (macOS). /progress sound to turn it off.')
  expect(saved.get('sound')).toBe(true)
  // T01 merged and a review (no notification), T02 waits for a human (notification and sound)
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { status: 'needs-human', blocker: ['secret'] }), task('T03', 2)], { reviews: [{ task: 'T01', phase: 1, text: 'x', run: 1, at: '2026-10-08T11:59:00+02:00' }] })
  w.file.mtime = 2
  await clock.advance(2100)
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
  expect((await $.command.run(CMD('sound'))).text ?? '').toBe('orchestre: sound off. /progress sound to turn it back on.')
  expect(saved.get('sound')).toBe(false)
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { status: 'needs-human', blocker: ['secret'] }), task('T03', 2, { status: 'blocked' })])
  w.file.mtime = 3
  await clock.advance(2100)
  expect(w.toasts.at(-1)).toBe('✗ T03 blocked (15000 ms)')
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
})

// The wait for a ruling (0.21.0): the two notifications (arrival of issues that hold a task, start of that task without the
// ruling) ask for someone, so they follow /progress sound; the pane says who waits, with the time left from `until`
test('wait for a ruling (0.21.0): the arrival of the issues and the start without a ruling notify, with a sound after /progress sound; the tasks card and the banner say who waits', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const saved = store(on, {})
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run(CMD('sound'))
  expect(saved.get('sound')).toBe(true)
  const opt = { id: 'A', description: 'Option A', impact: '', recommended: true, valid: true, invalid_reason: null, effect: 'amends T03', amends: ['T03'] }
  const issue = (extra: object = {}) => ({ id: 'T01-1', run: 1, task: 'T01', title: 'Issue one', context: '', human: false, role: 'open', status: 'open', chosen_option: null, options: [opt], holds: ['T03'], until: '2026-10-08T12:14:00+02:00', waiting: [], ...extra })
  const put = (issues: object[], log: object[] = []) => {
    w.file.text = JSON.stringify({ ...JSON.parse(doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1), task('T03', 2)])), format: 'orchestre-progress/4', pending_rulings: [], issues, log })
    w.file.mtime++
  }
  // Arrival: one toast, one sound
  put([issue()])
  await clock.advance(2100)
  expect(w.toasts).toEqual(['? T01: 1 issue to settle now — T03 waits for it 15 min (15000 ms)'])
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
  // T03 waits: the banner and the tasks card say so, with the time left of the file's deadline
  put([issue({ waiting: ['T03'] })], [{ at: '2026-10-08T11:59:00+02:00', kind: 'wait', task: 'T03', text: 'T03 waits for 1 ruling (15 min at most)' }])
  await clock.advance(2100)
  expect(w.toasts.length).toBe(1)
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect(await ui.find({ type: 'Text', text: /waits for your ruling \d+:\d\d$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '‖ 1 waits for you' })).toBeDefined()
  await ui.unmount()
  // It starts without the ruling: the mark written by step
  put([issue({ started_without: ['T03'] })], [{ at: '2026-10-08T11:59:00+02:00', kind: 'wait', task: 'T03', text: 'T03 waits for 1 ruling (15 min at most)' }])
  await clock.advance(2100)
  expect(w.toasts.at(-1)).toBe('▶ T03 starts without your ruling: 15 min passed (15000 ms)')
  expect(w.sounds).toEqual(['sounds/waiting.wav', 'sounds/waiting.wav'])
})

test('sound setting of 0.11 ("son"): taken once, then kept under "sound"', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const saved = store(on, { son: true })
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect([saved.get('sound'), saved.get('son')]).toEqual([true, true])
  w.file.text = doc([task('T01', 1), task('T02', 1, { status: 'needs-human', blocker: ['secret'] }), task('T03', 2)])
  w.file.mtime = 2
  await clock.advance(2100)
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
  // Turned off under "sound": the old key no longer counts
  await $.command.run(CMD('sound'))
  expect([saved.get('sound'), saved.get('son')]).toEqual([false, true])
})

test('sound setting: "sound" wins over the old "son"', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  store(on, { son: true, sound: false })
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.file.text = doc([task('T01', 1), task('T02', 1, { status: 'needs-human', blocker: ['secret'] }), task('T03', 2)])
  w.file.mtime = 2
  await clock.advance(2100)
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
  expect(w.sounds).toEqual([])
})

// 0.28.0 (V16): what asks for someone goes through $.ui.notify first; the toast and the sound of 0.27.0 play only when it sent
// nothing (whatever the reason), failed, or is missing (DO7). Each case: T02 comes to wait for a human, then one line is read.
const WAITS = () => doc([task('T01', 1), task('T02', 1, { status: 'needs-human', blocker: ['secret'] }), task('T03', 2)])
type Answer = 'sent' | 'no-channel' | 'no-surface' | 'fails' | 'absent'
async function notified($: Engine, on: On, answer: Answer, options?: Record<string, boolean>) {
  const clock = mock.clock(on, { now: T0 })
  const saved = store(on, { sound: true })
  const w = world(on)
  const calls: string[] = []
  if (answer !== 'absent') {
    on('ui.notify', ($, e) => {
      calls.push(e.text)
      if (answer === 'fails') throw new Error('no channel works')
      return { value: answer === 'sent' ? { isSent: true as const, channel: 'iterm2' as const } : { isSent: false as const, reason: answer } } as never
    })
  }
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.file.text = WAITS()
  w.file.mtime = 2
  await clock.advance(2100)
  return { w, calls, saved, clock }
}

test('notification outside Claude Code (0.28.0): sent, the native notification replaces the toast and the sound', async ($, on) => {
  const { w, calls } = await notified($, on, 'sent')
  expect(calls).toEqual(['⚑ T02 waits for a human'])
  expect(w.toasts).toEqual([])
  expect(w.sounds).toEqual([])
})

for (const [where, reason] of [['a terminal with no channel', 'no-channel'], ['VS Code', 'no-surface']] as const) {
  test(`notification outside Claude Code (0.28.0): not sent (${reason}, ${where}), the toast and the sound of 0.27.0 play`, async ($, on) => {
    const { w, calls } = await notified($, on, reason)
    expect(calls).toEqual(['⚑ T02 waits for a human'])
    expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
    expect(w.sounds).toEqual(['sounds/waiting.wav'])
  })
}

test('notification outside Claude Code (0.28.0): $.ui.notify refused or failing, the toast and the sound play', async ($, on) => {
  const { w, calls } = await notified($, on, 'fails')
  expect(calls).toEqual(['⚑ T02 waits for a human'])
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
})

test('notification outside Claude Code (0.28.0): nothing answers $.ui.notify (the API missing), the toast and the sound play', async ($, on) => {
  const { w } = await notified($, on, 'absent')
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
})

test('notification outside Claude Code (0.28.0): a line that is not important is never sent', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const calls: string[] = []
  on('ui.notify', ($, e) => { calls.push(e.text); return { value: { isSent: true as const, channel: 'iterm2' as const } } as never })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1), task('T03', 2)], { reviews: [{ task: 'T01', phase: 1, text: 'x', run: 1, at: '2026-10-08T11:59:00+02:00' }] })
  w.file.mtime = 2
  await clock.advance(2100)
  expect(calls).toEqual([])
  expect(w.toasts).toEqual([])
})

test('settings of the manifest (0.28.0): notify off, $.ui.notify is not called and the toast plays', { options: { notify: false, sound: true } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const calls: string[] = []
  on('ui.notify', ($, e) => { calls.push(e.text); return { value: { isSent: true as const, channel: 'iterm2' as const } } as never })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.file.text = WAITS()
  w.file.mtime = 2
  await clock.advance(2100)
  expect(calls).toEqual([])
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
  // The sound of the manifest, with nothing kept in the store
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
})

test('settings of the manifest (0.28.0): the defaults notify and keep the sound off', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const calls: string[] = []
  on('ui.notify', ($, e) => { calls.push(e.text); return { value: { isSent: false as const, reason: 'no-channel' as const } } as never })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.file.text = WAITS()
  w.file.mtime = 2
  await clock.advance(2100)
  expect(calls).toEqual(['⚑ T02 waits for a human'])
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
  expect(w.sounds).toEqual([])
})

test('settings of the manifest (0.28.0): /progress sound writes $.store, which wins over the sound of the manifest', { options: { sound: true } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const saved = store(on, {})
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  // The manifest says on: the command turns it off, and says so
  expect((await $.command.run(CMD('sound'))).text ?? '').toBe('orchestre: sound off. /progress sound to turn it back on.')
  expect(saved.get('sound')).toBe(false)
  w.file.text = WAITS()
  w.file.mtime = 2
  await clock.advance(2100)
  expect(w.toasts).toEqual(['⚑ T02 waits for a human (15000 ms)'])
  expect(w.sounds).toEqual([])
  // A new session reads the store first: the manifest's sound does not come back
  expect(saved.get('sound')).toBe(false)
})

test('settings of the manifest (0.28.0): the store keeps the sound over a manifest that says off', { options: { sound: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  store(on, { sound: true })
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.file.text = WAITS()
  w.file.mtime = 2
  await clock.advance(2100)
  expect(w.sounds).toEqual(['sounds/waiting.wav'])
})

test('settings of the manifest (0.28.0): the pane does not open by itself when openPane is off', { options: { openPane: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const memory = state(on)
  const w = autoWorld(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.startRun(2, '2026-10-08T12:00:05+02:00')
  await clock.advance(5000)
  expect(w.opens).toEqual([])
  expect(w.toasts.filter(t => /pane/.test(t))).toEqual([])
  expect(memory.get('autoOpened')).toBeFalsy()
  // /progress still opens it
  await $.command.run(CMD(''))
  expect(w.opens.at(-1)).toBe('orchestre (focus) (Esc closes)')
})

test('back after 15 min without a prompt: a notification says what changed', { timeoutMs: 60000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'start the run' } as never)
  await $.command.run(CMD(''))
  expect(w.toasts).toEqual([])
  // During the absence: T01 merged, T02 starts to wait
  const q = (min: number) => new Date(T0 + min * 60000).toISOString()
  // A finished run: 16 minutes of clock without an animation to draw
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1, end: q(5) }), task('T02', 1, { status: 'needs-human', blocker: ['secret'], end: q(9) }), task('T03', 2)], { runs: [run({ status: 'awaiting-ruling', start: q(-30), end: q(10) })], log: [
    { at: q(5), kind: 'status', task: 'T01', text: 'T01: merged (1 attempt)' },
    { at: q(9), kind: 'status', task: 'T02', text: 'T02: needs-human (1 attempt) — secret' },
  ] })
  w.file.mtime = 2
  await clock.advance(16 * 60000)
  const before = w.toasts.length
  await $.prompt.submit({ text: 'where are we?' } as never)
  expect(w.toasts.slice(before)).toEqual(['↩ While you were away (16 min): ✓ T01 merged · ⚠ T02 waits for you (15000 ms)'])
  // A prompt shortly after, even with news in the log: nothing
  w.file.text = w.file.text.replace('"log":[', `"log":[{"at":"${q(16.5)}","kind":"status","task":"T03","text":"T03: merged (1 attempt)"},`)
  w.file.mtime = 3
  await clock.advance(60000)
  await $.prompt.submit({ text: 'thanks' } as never)
  expect(w.toasts.length).toBe(before + 1)
  // The pane opened again says at the top what changed since its last opening
  await $.command.run(CMD(''))
  const p = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect(await p.find({ type: 'Text', text: 'While you were away (17 min)' })).toBeDefined()
  expect(await p.find({ type: 'Text', text: '⚠ T02 waits for you' })).toBeDefined()
  await p.unmount()
})

test('/progress already taken by another plugin: the progress starts anyway and says it', async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on, 'taken')
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: WHEEL })).toBeDefined()
  await ui.unmount()
  expect(w.toasts.some(t => t.startsWith('orchestre: /progress could not be added'))).toBe(true)
})

test('after /clear: the plan chosen by /progress plans/<name> comes back, and progress.json is read again right away', async ($, on) => {
  mock.clock(on, { now: T0 })
  const memory = state(on)
  const OTHER = `${ROOT}/plans/other/progress.json`
  const files: Record<string, { text: string; mtime: number }> = {
    [PROGRESS]: { text: doc([task('T01', 1, { step: 'worker', isolated: true })]), mtime: 2 },
    [OTHER]: { text: doc([task('A01', 1, { step: 'worker', isolated: true })], { plan: 'other', dir: 'plans/other' }), mtime: 1 },
  }
  down(on)
  on('fs.exists', ($, e) => ({ value: e.path === `${ROOT}/plans` || e.path in files }))
  on('fs.list', () => ({ value: ['demo', 'other'].map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }))
  on('fs.stat', ($, e) => { const f = files[e.path]; return f ? { value: { kind: 'file' as const, size: f.text.length, mtimeMs: f.mtime, isLink: false } } : { deny: 'ENOENT' } })
  on('fs.read', ($, e) => { const f = files[e.path]; return f ? { value: f.text } : { deny: 'ENOENT' } })
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const choice = await $.command.run(CMD('plans/other text'))
  expect(choice.text ?? '').toMatch(/^▶ other /)
  expect((await $.command.run(CMD('auto text'))).text ?? '').toMatch(/^▶ demo /)
  expect((await $.command.run(CMD('plans/other text'))).text ?? '').toMatch(/^▶ other /)
  // What /clear leaves: $.state at its default values, the timer still there but not passed yet
  memory.erase()
  await $.classic.SessionStart({ source: 'clear' } as never)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: WHEEL })).toBeDefined()
  expect(await ui.find({ text: /^other$/ })).toBeDefined()
  await ui.unmount()
})

test('run left "in-progress" without news: no more animation, but its age goes on every 30 s', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = doc([task('T01', 1, { step: 'worker', isolated: true, start: '2026-10-08T11:05:00+02:00' })], { updated: '2026-10-08T11:10:00+02:00' })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: /^◌ $/ })).toBeDefined()
  expect(await ui.find({ text: /no news for 50 min/ })).toBeDefined()
  await clock.advance(61000)
  expect(await ui.find({ text: /no news for 51 min/ })).toBeDefined()
  await ui.unmount()
})

test('/progress demo, without a repository: a run played in memory, marked DEMO, its notifications, then back to the real progress', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const toasts: string[] = [], readBack: string[] = [], opened: string[] = [], closed: string[] = [], filled: string[] = []
  down(on)
  on('prompt.fill', ($, e) => { filled.push(e.text); return { isFilled: true } })
  on('fs.exists', ($, e) => { readBack.push(e.path); return { value: false } })
  on('ui.toast', ($, e) => { toasts.push(e.text + (e.timeoutMs ? ` (${e.timeoutMs} ms)` : '')); return { value: undefined } })
  on('ui.open', ($, e) => { opened.push(e.title ?? ''); return { value: { isPlaced: true as const } } })
  on('ui.close', ($, e) => { closed.push(e.id); return { value: undefined } })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const r = await $.command.run(CMD('demo'))
  expect(r.text ?? '').toMatch(/^Demo started: the run of a made-up plan, showcase-site/)
  expect((await $.command.run(CMD(''))).text ?? '').toBe('Progress of showcase-site opened in the pane.')
  expect(opened).toEqual(['Orchestre · showcase-site (demo)'])
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect((await ui.find({ type: 'Text', text: ' DEMO ' }))?.props.backgroundColor).toBe('merged')
  expect(await ui.find({ text: /^showcase-site$/ })).toBeDefined()
  expect(await ui.find({ text: WHEEL })).toBeDefined()
  expect((await $.command.run(CMD('text'))).text ?? '').toMatch(/^▶ {2}DEMO {2}showcase-site/)
  // During the demo, no progress.json is looked for
  const before = readBack.length
  await clock.advance(frameInstant(FRAME_COUNT - 1, 0) + 500)
  expect(readBack.length).toBe(before)
  expect(await ui.find({ text: /^✓ $/ })).toBeDefined()
  // Only what asks for someone becomes a notification
  expect(toasts).toContain('⚑ T03 waits for a human (15000 ms)')
  expect(toasts).toContain('Run stopped: T03, Test SMTP key (15000 ms)')
  expect(toasts.some(t => t.startsWith('Phase 1 finished'))).toBe(false)
  expect(toasts.some(t => t.startsWith('Run 2 (phases 1 to 2): finished'))).toBe(false)
  expect(toasts.at(-1) ?? '').toBe('Demo finished. The real progress comes back in a minute; /progress auto for right now. (15000 ms)')
  await ui.unmount()
  // In the demo, an action of the pane says what it would do, without putting anything in the prompt
  const p = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect(await p.find({ type: 'Text', text: /^frame 21\/21 · End of run 2: finished$/ })).toBeDefined()
  expect(await p.find({ type: 'Text', text: /^→ \[ PR draft in the prompt \] in the run card; \[ ✓ Done \] in the detail of a review$/ })).toBeDefined()
  expect((await p.find({ type: 'Text', text: ' DEMO ' }))?.props.backgroundColor).toBe('merged')
  await p.press({ key: 'action-next' })
  await p.unmount()
  expect(filled).toEqual([])
  expect(toasts.at(-1) ?? '').toMatch(/^Demo: this button would prepare in the prompt "Plan showcase-site: 5\/5 tasks merged/)
  // The two auto-decisions of the demo share one line (0.26.0): its buttons say what they would do and run nothing (no process.run here)
  const folded = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect((await folded.find({ type: 'Button', key: 'unfold' }))?.props.label).toBe('Show the 2')
  await folded.press({ key: 'done-all' })
  expect(toasts.at(-1) ?? '').toBe('Demo: nothing is written. In a real plan, this button marks the 2 auto-decisions done; Undo brings them back. (15000 ms)')
  await folded.press({ key: 'go-over' })
  expect(toasts.at(-1) ?? '').toMatch(/^Demo: this button would prepare in the prompt "Go over the 2 open auto-decisions with me, then/)
  await folded.press({ key: 'unfold' })
  await folded.unmount()
  expect(filled).toEqual([])
  // A minute after the end, the real progress comes back: here, nothing to follow; the pane of the demo closes
  expect(closed).toEqual([])
  await clock.advance(60000)
  expect(readBack.length).toBeGreaterThan(before)
  expect(closed).toEqual(['orchestre'])
  const empty = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect(await empty.find({ type: 'Text', text: /^Nothing to follow in this repository: no plans\/<name>\/progress\.json\. .*\/progress demo plays the demo\.$/ })).toBeDefined()
  await empty.unmount()
  const after = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await after.find({ type: 'Text', text: ' DEMO ' })).toBeUndefined()
  await after.unmount()
})

test('/progress demo in a followed repository: the real plan waits, /progress auto goes back to it', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run(CMD('demo'))
  // progress.json changes during the demo: nothing is read, no notification of the real plan
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { status: 'needs-human', blocker: ['secret'] }), task('T03', 2)])
  w.file.mtime = 2
  await clock.advance(2100)
  expect(w.toasts.some(t => t.includes('T02 waits'))).toBe(false)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: /^showcase-site$/ })).toBeDefined()
  await ui.unmount()
  // The pane opened during the demo closes when going back to the real progress; a pane opened outside the demo does not
  await $.command.run(CMD(''))
  expect(w.closed).toEqual([])
  expect((await $.command.run(CMD('auto text'))).text ?? '').toMatch(/^▶ demo {2}/)
  expect(w.closed).toEqual(['orchestre'])
  await $.command.run(CMD(''))
  await $.command.run(CMD('auto'))
  expect(w.closed).toEqual(['orchestre'])
  const real = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await real.find({ type: 'Text', text: ' DEMO ' })).toBeUndefined()
  expect(await real.find({ text: /^demo$/ })).toBeDefined()
  await real.unmount()
})

test('"Hide" during the demo does not hide the real run of the same number', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = FINISHED
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  // A pane opened before the demo stays open when it hands back
  await $.command.run(CMD(''))
  await $.command.run(CMD('demo'))
  // Run 1 of the demo stops awaiting its ruling: it is hidden
  await clock.advance(frameInstant(11, 0) + 100)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: /^showcase-site$/ })).toBeDefined()
  await ui.press({ key: 'hide' })
  await ui.unmount()
  await $.command.run(CMD('auto'))
  expect(w.closed).toEqual([])
  const real = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await real.find({ text: /^■ $/ })).toBeDefined()
  expect(await real.find({ text: /^demo$/ })).toBeDefined()
  await real.unmount()
})

test('reload of the mod in the middle of the demo, with nothing to follow: the frozen demo goes away', async ($, on) => {
  mock.clock(on, { now: T0 })
  const memory = state(on)
  down(on)
  on('fs.exists', () => ({ value: false }))
  // What $.state keeps from before the reload: the last frame of the demo
  memory.put('snapshot', demoSnapshot(5, T0 - 20000))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ type: 'Text', text: ' DEMO ' })).toBeUndefined()
  await ui.unmount()
})

// The pane opened by itself (0.13.0): a repository whose progress.json the test replaces, the openings and their focus noted
function autoWorld(on: On, placed = true) {
  const file = { text: doc([task('T01', 1, { step: 'worker', isolated: true })]), mtime: 1 }
  const opens: string[] = [], toasts: string[] = []
  down(on)
  on('fs.exists', ($, e) => ({ value: e.path === `${ROOT}/plans` || e.path === PROGRESS }))
  on('fs.list', () => ({ value: [{ name: 'demo', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false }] }))
  on('fs.stat', ($, e) => (e.path === PROGRESS ? { value: { kind: 'file' as const, size: file.text.length, mtimeMs: file.mtime, isLink: false } } : { deny: 'ENOENT' }))
  on('fs.read', ($, e) => (e.path === PROGRESS ? { value: file.text } : { deny: 'ENOENT' }))
  on('ui.toast', ($, e) => { toasts.push(e.text); return { value: undefined } })
  on('ui.open', ($, e) => { opens.push(`${e.id}${e.focus ? ' (focus)' : ''}${e.closeOnEscape ? ' (Esc closes)' : ''}`); return { value: placed ? { isPlaced: true as const } : { isPlaced: false as const, reason: 'terminal narrower than 144 columns' } } as never })
  on('ui.close', () => ({ value: undefined }))
  // Run <n> started at <start>, after the runs before it (interrupted)
  const startRun = (n: number, start: string) => {
    file.text = doc([task('T01', 1, { step: 'worker', isolated: true })], { runs: [...Array.from({ length: n - 1 }, (_, i) => run({ number: i + 1, status: 'interrupted', end: start })), run({ number: n, start })] })
    file.mtime += 1
  }
  return { file, opens, toasts, startRun }
}

test('pane opened by itself at the first run started during the session, without the keyboard; never again in the session', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const memory = state(on)
  const w = autoWorld(on)
  // Run 1, left in progress since 11:30, before the session: nothing opens
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.advance(2100)
  expect(w.opens).toEqual([])
  // Run 2, started during the session: the pane, Esc closes it, the prompt keeps the keyboard
  w.startRun(2, '2026-10-08T12:00:05+02:00')
  await clock.advance(5000)
  expect(w.opens).toEqual(['orchestre (Esc closes)'])
  expect(w.toasts.filter(t => /pane/.test(t))).toEqual([])
  // Run 3, same session: not again; nor after /clear ($.state back to its defaults)
  w.startRun(3, '2026-10-08T12:01:00+02:00')
  await clock.advance(60000)
  memory.erase()
  await $.classic.SessionStart({ source: 'clear' } as never)
  expect(memory.get('autoOpened')).toBe(true)
  w.startRun(4, '2026-10-08T12:02:00+02:00')
  await clock.advance(60000)
  expect(w.opens).toEqual(['orchestre (Esc closes)'])
  // /progress still opens it, with the keyboard
  await $.command.run(CMD(''))
  expect(w.opens.at(-1)).toBe('orchestre (focus) (Esc closes)')
})

test('pane opened by itself: a reload of the mod in the session does not open it again', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const memory = state(on)
  const w = autoWorld(on)
  // What $.state keeps from before the reload: the pane already opened by itself
  memory.put('autoOpened', true)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.startRun(2, '2026-10-08T12:00:05+02:00')
  await clock.advance(5000)
  expect(w.opens).toEqual([])
})

test('pane opened by itself where the terminal keeps it waiting: a notification says /progress, once', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = autoWorld(on, false)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  w.startRun(2, '2026-10-08T12:00:05+02:00')
  await clock.advance(5000)
  expect(w.opens).toEqual(['orchestre (Esc closes)'])
  expect(w.toasts.filter(t => /pane/.test(t))).toEqual(['orchestre: run 2 started. /progress opens its pane.'])
  w.startRun(3, '2026-10-08T12:01:00+02:00')
  await clock.advance(60000)
  expect(w.opens.length).toBe(1)
  expect(w.toasts.filter(t => /pane/.test(t)).length).toBe(1)
})

test('pane opened by itself: never for the demo', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const opens: string[] = []
  down(on)
  on('fs.exists', () => ({ value: false }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.open', ($, e) => { opens.push(e.id); return { value: { isPlaced: true as const } } })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run(CMD('demo'))
  await clock.advance(frameInstant(5, 0) + 100)
  expect(opens).toEqual([])
})

// progress.json /4: the same stopped run, its issue with an id, and a ruling recorded for it and not applied yet (rule, 0.20.0)
const asFour = (pending: object[]) => {
  const raw = JSON.parse(STOPPED)
  return JSON.stringify({ ...raw, format: 'orchestre-progress/4', issues: raw.issues.map((p: object) => ({ id: 'T02-1', ...p })), pending_rulings: pending })
}

test('/progress pane on a /4 file: an issue with a ruling recorded and not applied yet is no longer in Your turn; without it, it is', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  for (const [pending, shown] of [[[], true], [[{ issue: 'T02-1', option: null, text: 'Use the staging key', at: '2026-10-08T11:55:00+02:00' }], false]] as const) {
    w.file.text = asFour([...pending])
    w.file.mtime = (w.file.mtime ?? 0) + 1
    await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
    const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
    expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe(shown ? 'T02 · Missing secret (human)' : 'T02 · waits for a human')
    await ui.unmount()
  }
})

// 0.21.0 (T25): an issue answered from its detail card during a run; every button goes through progress.mjs (rule, unrule,
// release, did, undid), as Done and Ticket; Ask Claude fills the prompt and writes nothing
test('answer an issue (0.21.0): options, Other…, Ask Claude, Decide later, Accept the N recommended, I did it; Undo; recorded, then applied', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  const opt = (id: string, o: object = {}) => ({ id, description: `Option ${id}`, impact: '', recommended: false, valid: true, invalid_reason: null, effect: '', amends: [], ...o })
  const OPTIONS = [opt('A', { recommended: true, effect: 'amends T03', amends: ['T03'] }), opt('B'), opt('C', { valid: false, invalid_reason: 'plan-lint: T09 overlaps T03' })]
  const at = '2026-10-08T12:00:00+02:00'
  const S = { pending: [] as { issue: string; option: string | null; text: string | null; at: string }[], settled: new Set<string>(), holds: ['T03'], done: [] as { prerequisite: string; at: string }[], written: false }
  const write = () => {
    const issue = (id: string, title: string, holds: string[]) => ({ id, run: 1, task: 'T01', title, context: '', human: false, role: 'open', status: S.settled.has(id) ? 'settled' : 'open', chosen_option: null, options: OPTIONS, holds })
    w.file.text = JSON.stringify({
      ...JSON.parse(doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1), task('T03', 2)])), format: 'orchestre-progress/4',
      issues: [issue('T01-1', 'Issue one', S.holds), issue('T01-2', 'Issue two', [])], pending_rulings: S.pending, pending_done: S.done,
      prerequisites: S.written ? [] : [{ id: 'H1', type: 'manual', status: 'open', text: 'API token', evidence: '—', how: [], blocks: ['T03'] }],
    })
    w.register.text = JSON.stringify({ format: 'orchestre-issues/1', issues: ['T01-1', 'T01-2'].map(id => ({ id, status: S.settled.has(id) ? 'settled' : 'open', ruling: S.settled.has(id) ? { option: null, text: 'x', author: 'user', at, commit: null } : null })) })
    w.file.mtime++
  }
  write()
  const calls: string[] = []
  on('process.run', ($, e) => {
    const [bin, first, verb] = e.argv
    if (first === '--version') return bin === 'node' ? { value: { exitCode: 0, stdout: 'v22.1.0\n', stderr: '' } } as never : { deny: `spawn ${bin} ENOENT` } as never
    const stdin = e.init?.stdin ?? '{}', E = JSON.parse(stdin)
    calls.push(`${verb} ${stdin}`)
    const items: { issue?: string; option?: string; text?: string; prerequisite?: string }[] = E.items ?? [E]
    if (verb === 'rule') S.pending.push(...items.map(x => ({ issue: String(x.issue), option: x.option ?? null, text: x.text ?? null, at })))
    if (verb === 'unrule') S.pending = S.pending.filter(r => !items.some(x => x.issue === r.issue))
    if (verb === 'release') S.holds = []
    if (verb === 'did') S.done.push({ prerequisite: String(E.prerequisite), at })
    if (verb === 'undid') S.done = []
    write()
    return { value: { exitCode: 0, stdout: `progress: ${verb} done\n`, stderr: '' } } as never
  })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const pressIn = async (...keys: string[]) => { for (const key of keys) { const ui = await pane(); await ui.press({ key }); await ui.unmount() } }
  const labelOf = async (key: string) => { const ui = await pane(); const b = await ui.find({ type: 'Button', key }); await ui.unmount(); return b?.props.label }
  // During the run, the issue is `now`; its card: one button per valid option, Other…, Ask Claude, Decide later (it holds T03)
  let ui = await pane()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('T01 · Issue one')
  expect(await ui.find({ type: 'Text', text: ' ⚠ 3 YOUR TURN ' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: ' ⚠ 2 YOUR TURN ' })).toBeDefined()
  await ui.press({ key: 'action-1' })
  await ui.unmount()
  ui = await pane()
  const keys = ['detail-rule-A', 'detail-rule-B', 'detail-rule-C', 'detail-other', 'detail-act', 'detail-release']
  expect(await Promise.all(keys.map(async k => (await ui.find({ type: 'Button', key: k }))?.props.label))).toEqual(['A · recommended', 'B', undefined, 'Other…', 'Ask Claude', 'Decide later'])
  expect(await ui.find({ type: 'Text', text: /^ {2}recommended option: amends T03$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Here, while the run goes on (nothing is sent to the chat)' })).toBeDefined()
  // Option A: rule, the issue leaves the list, the card closes, the last line with Undo
  await ui.press({ key: 'detail-rule-A' })
  await ui.unmount()
  expect(calls).toEqual(['rule {"issue":"T01-1","option":"A"}'])
  ui = await pane()
  expect(await ui.find({ key: 'card-detail' })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.label).toBe('T01 · Issue two')
  expect(await ui.find({ type: 'Text', text: 'T01-1 · option A recorded' })).toBeDefined()
  // Undo: unrule; the issue is back
  await ui.press({ key: 'undo' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('unrule {"issue":"T01-1"}')
  expect(await labelOf('action-1')).toBe('T01 · Issue one')
  expect(await labelOf('undo')).toBeUndefined()
  // Ask Claude: the prompt, nothing written
  await pressIn('action-1', 'detail-act')
  expect(w.filled.at(-1)).toBe('append:Explain the issue of T01 ("Issue one") and its options.')
  expect(calls.length).toBe(2)
  // Decide later: release; T03 no longer waits, the button goes
  await pressIn('action-1', 'detail-release')
  expect(calls.at(-1)).toBe('release {"issue":"T01-1"}')
  await pressIn('action-1')
  expect(await labelOf('detail-release')).toBeUndefined()
  expect(await labelOf('detail-rule-A')).toBe('A · recommended')
  await pressIn('detail-close')
  // Accept the 2 recommended: one rule of a list; its last line; Undo: one unrule of a list
  expect(await labelOf('accept-all')).toBe('Accept the 2 recommended')
  await pressIn('accept-all')
  expect(calls.at(-1)).toBe('rule {"items":[{"issue":"T01-1","option":"A"},{"issue":"T01-2","option":"A"}]}')
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: '2 recommended options recorded' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'accept-all' })).toBeUndefined()
  await ui.press({ key: 'undo' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('unrule {"items":[{"issue":"T01-1"},{"issue":"T01-2"}]}')
  // I did it on the manual action H1 (the third line): did; the last line with the day; Undo: undid
  expect(await labelOf('action-3')).toBe('H1 (manual) open, blocks T03')
  await pressIn('action-3')
  expect(await labelOf('detail-did')).toBe('✓ I did it')
  await pressIn('detail-did')
  expect(calls.at(-1)).toBe('did {"prerequisite":"H1"}')
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: 'H1 noted done on 2026-10-08' })).toBeDefined()
  await ui.press({ key: 'undo' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('undid {"prerequisite":"H1"}')
  // Other…: the text field, empty; Enter records a free ruling
  await pressIn('action-1', 'detail-other')
  ui = await pane()
  expect((await ui.find({ key: 'detail-input' }))?.props.value).toBe('')
  await ui.input({ key: 'detail-input', text: 'Keep the union, guard it' })
  await ui.unmount()
  expect(calls.at(-1)).toBe('rule {"issue":"T01-1","text":"Keep the union, guard it"}')
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: 'T01-1 · free answer recorded' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeDefined()
  await ui.unmount()
  // apply (the run, between two tasks): the ruling leaves pending_rulings, the issue is settled (ruling.commit null): applied,
  // without Undo
  S.pending = []
  S.settled.add('T01-1')
  write()
  await clock.advance(2100)
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: 'T01-1 · free answer applied' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  await ui.unmount()
})

// 0.21.0: ISSUES.json is read next to progress.json. An issue without an entry there (absent file: an empty register) has its
// options grey, without a button, as apply would refuse them; with an entry, its buttons
test('answer an issue (0.21.0): the options of an issue without an entry in ISSUES.json have no button; with one, they do', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  const raw = JSON.parse(STOPPED)
  w.file.text = JSON.stringify({ ...raw, format: 'orchestre-progress/4', pending_rulings: [], issues: [{ ...raw.issues[0], id: 'T02-1', human: false, options: [{ id: 'A', description: 'Use the staging key', impact: '', recommended: true, valid: null, invalid_reason: null, effect: '', amends: [] }] }] })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  for (const [register, button] of [[null, undefined], [JSON.stringify({ format: 'orchestre-issues/1', issues: [{ id: 'T02-1', status: 'open', ruling: null }] }), 'A · recommended']] as const) {
    w.register.text = register
    w.file.mtime++
    await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
    let ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
    if (!(await ui.find({ key: 'card-detail' }))) { await ui.press({ key: 'action-1' }); await ui.unmount(); ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE }) }
    expect((await ui.find({ type: 'Button', key: 'detail-rule-A' }))?.props.label).toBe(button)
    expect((await ui.find({ type: 'Button', key: 'detail-other' }))?.props.label).toBe('Other…')
    expect(!!(await ui.find({ type: 'Text', text: /no entry in ISSUES\.json: the actions of option A are unknown; answer with a text/ }))).toBe(register == null)
    await ui.unmount()
  }
})

// 0.26.0: the detail card is compact; [ more ] and [ less ] give the whole text and the bounded one; [ ✎ Edit text ] opens it whole;
// the help note stays until a button of the card is used, the setting kept in $.store ('detailHelp')
test('compact detail card (0.26.0): [ more ] and [ less ], Edit text opens it whole, the help note until a button is used', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const saved = store(on, {})
  const w = world(on)
  const long = 'Hotel sites served only over plain http cannot be read, and one such site could fail a whole run. Keep the https-only reading as a documented limit, and report the hotels that were skipped at the end of each run, one line each, so that the team can contact them. This stays the rule until a later version reads them.'
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 })], {
    runs: [run({ status: 'finished', end: '2026-10-08T11:58:00+02:00' })],
    auto_decisions: [{ run: 1, task: 'T01', title: long, option: 'A', description: '' }],
  })
  progressScript(on, w)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const pressIn = async (...keys: string[]) => { for (const key of keys) { const ui = await pane(); await ui.press({ key }); await ui.unmount() } }
  await pressIn('action-1')
  let ui = await pane()
  // Compact: the bounded text and [ more ]; the whole end of the text is not there; the note shows
  expect(await ui.find({ type: 'Button', key: 'detail-more' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'detail-less' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /until a later version reads them/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^First button: fills the prompt, sends nothing/ })).toBeDefined()
  await ui.unmount()
  // [ more ]: the whole text, [ less ]; [ less ]: bounded again
  await pressIn('detail-more')
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: /until a later version reads them/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'detail-less' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'detail-more' })).toBeUndefined()
  await ui.unmount()
  await pressIn('detail-less')
  ui = await pane()
  expect(await ui.find({ type: 'Button', key: 'detail-more' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /until a later version reads them/ })).toBeUndefined()
  await ui.unmount()
  // More and Less are not "using a button": the note stays and nothing is kept
  expect(saved.get('detailHelp')).toBeUndefined()
  // Edit text opens the card whole: after Cancel, the whole text is shown
  await pressIn('detail-edit', 'detail-cancel')
  ui = await pane()
  expect(await ui.find({ type: 'Text', text: /until a later version reads them/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'detail-less' })).toBeDefined()
  // A button of the card was used: no note any more, and the setting is kept
  expect(saved.get('detailHelp')).toBe(true)
  expect(await ui.find({ type: 'Text', text: /^First button: fills the prompt/ })).toBeUndefined()
  await ui.unmount()
})

// 0.26.0: without a store that keeps the setting, the help note stays shown after a button is used
test('compact detail card (0.26.0): when the store refuses the setting, the help note stays shown', async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  on('store.get', () => ({ value: null }) as never)
  on('store.set', () => { throw new Error('no store') })
  const w = world(on)
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 })], {
    runs: [run({ status: 'finished', end: '2026-10-08T11:58:00+02:00' })],
    auto_decisions: [{ run: 1, task: 'T01', title: 'Retry threshold', option: 'A', description: '' }],
  })
  progressScript(on, w)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const pane = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const pressIn = async (...keys: string[]) => { for (const key of keys) { const ui = await pane(); await ui.press({ key }); await ui.unmount() } }
  await pressIn('action-1', 'detail-ticket')
  await pressIn('action-1')
  const ui = await pane()
  expect(await ui.find({ type: 'Text', text: /^First button: fills the prompt/ })).toBeDefined()
  await ui.unmount()
})

// 0.27.0: the token counter. The engine beneath answers each request with its usage; usage.mjs is answered here, its real
// run is in tests/mod-progress.test.mjs
function counterWorld(on: On) {
  const writes: { argv: string[]; records: { run: number; pilot_model: string | null; sums: { agent: string | null; task: string | null; step: string | null; model: string; requests: number; input_tokens: number }[] }[] }[] = []
  on('process.run', ($, e) => {
    if (e.argv[1] === '--version') return { value: { exitCode: 0, stdout: 'v22.1.0\n', stderr: '' } } as never
    writes.push({ argv: [...e.argv], records: JSON.parse(e.init?.stdin ?? '{}').records })
    return { value: { exitCode: 0, stdout: 'usage: 1 record added to plans/demo/usage.json\n', stderr: '' } } as never
  })
  on('turn.step', async function* ($, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 100, cache_creation_input_tokens: 5, model: e.model } }
  })
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.complete', ($, e) => ({ text: e.answer }))
  return writes
}
async function step($: Engine, model: string, agentId?: string) {
  const s = $.turn.step({ turnId: `turn-${agentId ?? 'main'}`, index: 0, model, messageCount: 1, ...(agentId ? { agentId } : {}) })
  for await (const _ of s) { /* the chunks */ }
  return s.result
}
const endTurn = ($: Engine, agentId?: string) => $.turn.complete({ turnId: `turn-${agentId ?? 'main'}`, answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer', ...(agentId ? { agentId } : {}) })

test('token counter (0.27.0): requests summed in memory, poured through usage.mjs at most every 30 s and at the end of a turn of the pilot, never per request', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  const writes = counterWorld(on)
  const calls: string[] = []
  on('tool.call', ($, e) => { calls.push(`${e.tool} ${e.agentId}`); return { deny: 'not run under the test' } })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  // T01 in a worktree, as the workflow starts it: the clerk runs the worker step for it (isolated: true), which ties the clerk to
  // nothing; the worker carries no step command and is tied by the opening words of its prompt (turn.start), after the
  // harness frame
  await $.turn.start({ turnId: 'turn-k1', agentId: 'k1', text: "[Workflow harness — computed task] The computed task text follows:\n  Start of the task T01 of the plan plans/demo, which works in a worktree: note it in the plan's progress, from the main checkout.\n  ~~~sh\n  node /plugin/scripts/progress.mjs step plans/demo <<'ORCHESTRE_JSON'\n  {\"task\":\"T01\",\"step\":\"worker\",\"isolated\":true}\n  ORCHESTRE_JSON\n  ~~~" })
  await step($, 'claude-haiku-4-5', 'k1')
  await $.turn.start({ turnId: 'turn-w1', agentId: 'w1', text: "[Workflow harness — computed task] The computed task text follows:\n  Task T01 of the plan plans/demo. First read plans/demo/DISCOVERY.md and the decisions of plans/demo/HANDOFF.md, then plans/demo/tasks/T01.md, and follow its \"Launch prompt\".\n  You are in an isolated worktree: Claude Code's isolation guard only accepts simple commands there (see your rules)." })
  for (let i = 0; i < 6; i++) await step($, 'claude-opus-5-5')
  for (let i = 0; i < 4; i++) await step($, 'claude-sonnet-4-6', 'w1')
  await step($, 'claude-haiku-4-5', 'r1')
  // The verifier of T01: tied by its first Bash call (tool.call), which the mod lets pass
  await $.tool.call({ tool: 'Bash', command: "node /plugin/scripts/progress.mjs step plans/demo <<'ORCHESTRE_JSON'\n{\"task\":\"T01\",\"step\":\"verification\"}\nORCHESTRE_JSON", agentId: 'v1' })
  await step($, 'claude-sonnet-4-6', 'v1')
  expect(calls).toEqual(['Bash v1'])
  expect(writes.length).toBe(0)
  // The end of an agent's turn writes nothing; the batch waits for its 30 s
  await endTurn($, 'w1')
  await clock.advance(29000)
  expect(writes.length).toBe(0)
  await clock.advance(1500)
  expect(writes.length).toBe(1)
  expect(writes[0]!.argv.slice(1)).toEqual([expect.stringMatching(/\/scripts\/usage\.mjs$/), 'add', 'plans/demo'])
  const [first] = writes[0]!.records
  expect([first!.run, first!.pilot_model]).toEqual([1, 'claude-opus-5-5'])
  expect(first!.sums.map(s => [s.agent, s.task, s.step, s.model, s.requests, s.input_tokens])).toEqual([
    ['k1', null, null, 'claude-haiku-4-5', 1, 10],
    [null, null, null, 'claude-opus-5-5', 6, 60],
    ['w1', 'T01', 'worker', 'claude-sonnet-4-6', 4, 40],
    ['r1', null, null, 'claude-haiku-4-5', 1, 10],
    ['v1', 'T01', 'verification', 'claude-sonnet-4-6', 1, 10],
  ])
  // Many requests within 30 s: one write; the end of a turn of the pilot pours what is left right away
  for (let i = 0; i < 20; i++) { await step($, 'claude-opus-5-5'); await clock.advance(1000) }
  expect(writes.length).toBe(1)
  await clock.advance(10500)
  expect(writes.length).toBe(2)
  await step($, 'claude-opus-5-5')
  await endTurn($)
  // Poured without holding the end of the turn: settled within the next tick
  await clock.advance(10)
  expect(writes.length).toBe(3)
  expect(writes[2]!.records[0]!.sums.map(s => s.requests)).toEqual([1])
  // Nothing left: the timer armed by that request writes nothing
  await clock.advance(60000)
  expect(writes.length).toBe(3)
  expect(writes.flatMap(w => w.records).reduce((k, r) => k + r.sums.reduce((j, s) => j + s.requests, 0), 0)).toBe(34)
})

test('token counter (1.1.0): the role and the parent of an agent come from its spawn, which the mod passes on unchanged, its effort from its requests', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  const writes = counterWorld(on)
  on('agent.spawn', () => ({ model: 'claude-haiku-4-5', agentId: 'x1' }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const spawned = await $.agent.spawn({ prompt: 'look', description: 'look', subagentType: 'Explore', parentAgentId: 'w1' })
  expect(spawned).toEqual({ model: 'claude-haiku-4-5', agentId: 'x1' })
  const s = $.turn.step({ turnId: 'turn-x1', index: 0, model: 'claude-haiku-4-5', messageCount: 1, agentId: 'x1', effort: 'medium' })
  for await (const _ of s) { /* the chunks */ }
  await s.result
  await clock.advance(30500)
  const sums = writes[0]!.records[0]!.sums as unknown as { agent: string; role: string; parent: string; effort: string }[]
  expect(sums.map(x => [x.agent, x.role, x.parent, x.effort])).toEqual([['x1', 'Explore', 'w1', 'medium']])
})

test('token counter (1.1.0): the brace-free step command of a Bash call ties its agent, as the JSON one of 1.0.0 does', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  const writes = counterWorld(on)
  on('tool.call', () => ({ deny: 'not run under the test' }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: "node /plugin/scripts/progress.mjs step plans/demo <<'ORCHESTRE_DATA'\ntask T01\nstep verification\n_digest \"12345678\"\nORCHESTRE_DATA", agentId: 'v1' })
  await step($, 'claude-sonnet-4-6', 'v1')
  await $.tool.call({ tool: 'Bash', command: "node /plugin/scripts/progress.mjs step plans/demo <<'ORCHESTRE_DATA'\ntask T01\nstep worker\nisolated true\nORCHESTRE_DATA", agentId: 'k1' })
  await step($, 'claude-haiku-4-5', 'k1')
  await clock.advance(30500)
  expect(writes.length).toBe(1)
  expect(writes[0]!.records[0]!.sums.map(s => [s.agent, s.task, s.step])).toEqual([['v1', 'T01', 'verification'], ['k1', null, null]])
})

test('token counter (0.27.0): without any turn.step event, nothing is written and the mod works as before (DO7)', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  const runs: string[] = []
  on('process.run', ($, e) => { runs.push(e.argv.join(' ')); return { deny: 'no process here' } })
  on('turn.complete', ($, e) => ({ text: e.answer }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await endTurn($)
  await clock.advance(120000)
  expect(runs).toEqual([])
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
  expect(await ui.find({ text: /0\/3/ })).toBeDefined()
  await ui.unmount()
})

// 0.27.0: the sign of life. The hooks give each agent's last activity, tied to its task as the counter does; the pane shows
// nothing under 2 minutes, "quiet N min" (1.0.0) or "silent N min", a notification says a silence once, the silence is poured through usage.mjs
const STARTS = { at: '2026-10-08T11:31:00+02:00', kind: 'task', task: 'T01', text: 'T01 starts (attempt 1)' }
const TIE_T01 = "node /plugin/scripts/progress.mjs step plans/demo <<'ORCHESTRE_JSON'\n{\"task\":\"T01\",\"step\":\"worker\"}\nORCHESTRE_JSON"
const silencesOf = (writes: ReturnType<typeof counterWorld>) => writes.flatMap(w => w.records as unknown as { kind: string; task: string; from: string; to: string | null; cause: string }[]).filter(r => r.kind === 'silence')

test('sign of life (0.27.0, 1.0.0): no sign, quiet from 2 minutes, then silent after 10 minutes with one notification and one record per change; the activity brings it back', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = doc([task('T01', 1, { step: 'worker', isolated: true, start: '2026-10-08T11:31:00+02:00' }), task('T02', 1), task('T03', 2)], { log: [STARTS] })
  const writes = counterWorld(on)
  on('tool.call', () => ({ deny: 'not run under the test' }))
  on('session.usage', () => ({ value: { startedAt: T0, rateLimits: [{ kind: 'five_hour', percentUsed: 12, resetsAt: '2026-10-08T16:00:00.000Z' }] } }) as never)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const sign = async () => {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
    const found = await ui.find({ type: 'Text', text: /^(active \d+:\d\d|quiet \d+ min|silent \d+ min|limit reached)$/ })
    await ui.unmount()
    return found ? { text: String(found.text ?? ''), color: found.props.color as string | undefined, ...(found.props.dimColor ? { dim: true } : {}) } : null
  }
  // The worker of T01, tied by its prompt; each request and each call is a sign of life
  await $.turn.start({ turnId: 'turn-w1', agentId: 'w1', text: TIE_T01 })
  await step($, 'claude-sonnet-4-6', 'w1')
  await clock.advance(12000)
  expect(await sign()).toBeNull()
  // A call of any tool counts, at its start and at its end
  await $.tool.call({ tool: 'Read', agentId: 'w1' } as never)
  await clock.advance(5000)
  expect(await sign()).toBeNull()
  // 2 minutes after the call: quiet, dim, nothing said
  await clock.advance(115000)
  expect(await sign()).toEqual({ text: 'quiet 2 min', color: undefined, dim: true })
  // 9 minutes after the call: still quiet, nothing said, nothing poured
  await clock.advance(7 * 60000)
  expect(await sign()).toEqual({ text: 'quiet 9 min', color: undefined, dim: true })
  expect(w.toasts).toEqual([])
  expect(silencesOf(writes)).toEqual([])
  // Past 10 minutes: silent, in the alert color, one notification, however often it is redrawn
  await clock.advance(2 * 60000)
  const silent = await sign()
  expect(silent).toEqual({ text: expect.stringMatching(/^silent 1[01] min$/), color: 'warning' })
  await sign(); await sign()
  await clock.advance(3 * 60000)
  expect(w.toasts.filter(t => /^◌ T01 is silent: no activity for 1\d min \(worker\)/.test(t))).toHaveLength(1)
  expect(w.toasts.filter(t => /silent/.test(t))).toHaveLength(1)
  expect(w.toasts[0]).toContain(`${15000} ms`)
  // The silence is poured once, still open, with its cause
  expect(silencesOf(writes)).toEqual([{ kind: 'silence', run: 1, task: 'T01', step: 'worker', agent: 'w1', from: new Date(T0 + 12000).toISOString(), to: null, cause: 'no-activity' }])
  // The agent does something: the silence ends (its record is replaced by the file: same start, an end), the sign is gone again
  await step($, 'claude-sonnet-4-6', 'w1')
  await clock.advance(31000)
  const ended = silencesOf(writes)
  expect(ended).toHaveLength(2)
  expect(ended[1]).toEqual({ ...ended[0], to: expect.any(String) })
  expect(ended[1]!.to).not.toBeNull()
  expect(await sign()).toBeNull()
  expect(w.toasts.filter(t => /silent/.test(t))).toHaveLength(1)
})

test('sign of life (0.27.0, V11): a silence that starts while the agent has a call started and not ended has the cause command-running; it still shows silent in the alert color and is notified once', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = doc([task('T01', 1, { step: 'worker', isolated: true, start: '2026-10-08T11:31:00+02:00' }), task('T02', 1), task('T03', 2)], { log: [STARTS] })
  const writes = counterWorld(on)
  let release: () => void = () => undefined
  on('tool.call', () => new Promise(done => { release = () => done({ deny: 'not run under the test' } as never) }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.turn.start({ turnId: 'turn-w1', agentId: 'w1', text: TIE_T01 })
  await step($, 'claude-sonnet-4-6', 'w1')
  // A long command: the call starts and does not end
  const held = $.tool.call({ tool: 'Bash', command: 'npm test', agentId: 'w1' } as never)
  await clock.advance(13 * 60000)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const found = await ui.find({ type: 'Text', text: /^silent \d+ min$/ })
  await ui.unmount()
  expect(found?.props.color).toBe('warning')
  expect(w.toasts.filter(t => /^◌ T01 is silent: no activity for 1\d min \(worker\)/.test(t))).toHaveLength(1)
  expect(silencesOf(writes).map(s => [s.task, s.cause, s.to])).toEqual([['T01', 'command-running', null]])
  // The command ends: the silence ends with the same cause, and nothing is said again
  release()
  await held
  await clock.advance(31000)
  const all = silencesOf(writes)
  expect(all.map(s => [s.cause, s.to === null])).toEqual([['command-running', true], ['command-running', false]])
  expect(w.toasts.filter(t => /silent/.test(t))).toHaveLength(1)
})

test('sign of life (0.27.0, R3): a limit of the plan reached is the cause, said by the run card; no task goes into alert, nobody is notified', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = doc([task('T01', 1, { step: 'worker', isolated: true, start: '2026-10-08T11:31:00+02:00' }), task('T02', 1), task('T03', 2)], { log: [STARTS] })
  const writes = counterWorld(on)
  let limited = false
  on('session.usage', () => ({ value: { rateLimits: [{ kind: 'five_hour', percentUsed: limited ? 100 : 40, resetsAt: new Date(T0 + 3 * 3600000).toISOString() }] } }) as never)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.turn.start({ turnId: 'turn-w1', agentId: 'w1', text: TIE_T01 })
  await step($, 'claude-sonnet-4-6', 'w1')
  limited = true
  await clock.advance(12 * 60000)
  const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect(await ui.find({ type: 'Text', text: /5 h limit reached · resets in 2 h 4\d · the run waits/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'limit reached' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^silent/ })).toBeUndefined()
  await ui.unmount()
  expect(w.toasts.filter(t => /silent/.test(t))).toEqual([])
  expect(silencesOf(writes).map(s => [s.task, s.cause, s.to])).toEqual([['T01', 'usage-limit', null]])
})

test('sign of life (V15, DO7): without the hooks that feed it, or before an event has tied an agent to the task, no sign, as in 0.26.0', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = doc([task('T01', 1, { step: 'worker', isolated: true, start: '2026-10-08T11:31:00+02:00' }), task('T02', 1), task('T03', 2)], { log: [STARTS] })
  const runs: string[] = []
  on('process.run', ($, e) => { runs.push(e.argv.join(' ')); return { deny: 'no process here' } })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const pane = async () => { const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE }); const f = await ui.find({ type: 'Text', text: /^(active|silent) / }); await ui.unmount(); return f ? String(f.text ?? '') : null }
  // 29 minutes after the step started (11:31), no event ever seen: no sign (the age of a step is no silence), no notification,
  // no write
  expect(await pane()).toBeNull()
  await clock.advance(60000)
  expect(await pane()).toBeNull()
  expect(w.toasts.filter(t => /silent/.test(t))).toEqual([])
  expect(runs).toEqual([])
})

test('token counter (V15): the requests of the pilot between two runs go to the run that ended, so that pilot is no longer 0', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const writes = counterWorld(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  // During run 1 (in progress since 11:30), one request of the pilot, then the run ends at 12:01
  await step($, 'claude-opus-5-5')
  await clock.advance(31000)
  expect(writes.map(x => x.records.map(r => r.run))).toEqual([[1]])
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1), task('T03', 2)], { runs: [run({ status: 'finished', end: '2026-10-08T12:01:00+02:00' })] })
  w.file.mtime = 2
  await clock.advance(60000)
  // The pilot reads the report, pours the measures, settles the points, launches the next run: no run is in progress
  for (let i = 0; i < 3; i++) await step($, 'claude-opus-5-5')
  await endTurn($)
  await clock.advance(10)
  const pilot = writes.flatMap(x => x.records).filter(r => r.run === 1).flatMap(r => r.sums).filter(x => x.agent === null)
  expect(pilot.reduce((k, x) => k + x.requests, 0)).toBe(4)
  expect(writes.flatMap(x => x.records).every(r => r.run === 1)).toBe(true)
})

// 0.28.0 (V17): the launch card. Run 1 stopped, T02 to do again, nothing waits; the last run gives the mode and the
// parallelism (V22: before the configuration, which here says something else). Each case opens the pane, presses buttons (the pane is mounted again after each press: $.state does not redraw
// under the kit), and looks at what the mod ran, put in the prompt and drew.
const READY = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1), task('T03', 2)], {
  runs: [run({ mode: 'deviation', parallelism: 3, status: 'finished', end: '2026-10-08T11:50:00+02:00' })],
})
// absent: the TypeError a Claude Code without $.command.run throws at the call; unanswered: nothing beneath answers the command
type Launch = 'sent' | 'refused' | 'absent' | 'unanswered'
async function launchWorld($: Engine, on: On, answer: Launch) {
  const clock = mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = READY
  w.config.text = JSON.stringify({ integration_branch: 'plan/demo', default_mode: 'auto', max_parallelism: 5 })
  const runs: string[] = []
  if (answer !== 'unanswered') {
    on('command.run', { command: 'orchestre:run' }, ($, e) => {
      runs.push(e.args)
      if (answer === 'refused') throw new Error('not now')
      if (answer === 'absent') throw new TypeError('$.command.run is not a function')
      return { text: '' }
    })
  }
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const mount = () => $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  const press = async (key: string) => { const ui = await mount(); await ui.press({ key }); await ui.unmount() }
  const label = async (key: string) => { const ui = await mount(); const b = await ui.find({ type: 'Button', key }); await ui.unmount(); return b ? String(b.props.label) : null }
  const shows = async (text: RegExp) => { const ui = await mount(); const t = await ui.find({ type: 'Text', text }); await ui.unmount(); return t ? { text: String(t.children?.[0] ?? ''), color: t.props.color } : null }
  return { w, clock, runs, press, label, shows }
}

test('launch card (V17, V22): the last run prefills, the buttons cycle, [ ▶ Run phase 1 ] runs /orchestre:run through $.command.run with the values chosen', async ($, on) => {
  const { w, runs, press, label, shows } = await launchWorld($, on, 'sent')
  expect(await shows(/^phase 1 is ready · nothing waits for you$/)).not.toBeNull()
  expect([await label('launch-mode'), await label('launch-parallel'), await label('launch-run'), await label('action-next')]).toEqual(['stop on deviation ▾', '3 ▾', '▶ Run phase 1', 'Command in the prompt'])
  expect(await shows(/^runs \/orchestre:run as if typed, on a click only$/)).not.toBeNull()
  // The mode: deviation → phase → auto; the parallelism: 3 → 4
  await press('launch-mode')
  await press('launch-mode')
  await press('launch-parallel')
  expect([await label('launch-mode'), await label('launch-parallel')]).toEqual(['autonomous ▾', '4 ▾'])
  // Nothing ran yet: the buttons of the values run nothing, fill nothing
  expect([runs, w.filled]).toEqual([[], []])
  // Two clicks before the card is drawn again: one run
  const drawn = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  await drawn.press({ key: 'launch-run' })
  await drawn.press({ key: 'launch-run' })
  await drawn.unmount()
  expect(runs).toEqual(['plans/demo --resume --mode auto --parallelism 4'])
  expect(w.filled).toEqual([])
  // Sent: the card says when it starts, and offers no second run until the next one
  expect(await shows(/^sent: \/orchestre:run runs, or waits for the current turn to end$/)).not.toBeNull()
  expect(await label('launch-run')).toBeNull()
  // [ Command in the prompt ] still prepares the same command, without sending it
  await press('action-next')
  expect(w.filled).toEqual(['append:/orchestre:run plans/demo --resume --mode auto --parallelism 4'])
  expect(runs.length).toBe(1)
})

// The kit cannot take $.command.run away from the mod: the API missing is played as nothing beneath to answer it (as V16
// plays a missing $.ui.notify), and as the TypeError an older Claude Code throws at the call, which the kit hands back as a rejection
for (const [answer, why] of [['refused', 'rejects'], ['unanswered', 'has nothing to answer it (the API missing)'], ['absent', 'throws a TypeError (the API missing)']] as const) {
  test(`launch card (V17): $.command.run ${why}, the command goes into the prompt as before and the card says so`, async ($, on) => {
    const { w, runs, press, label, shows } = await launchWorld($, on, answer)
    await press('launch-parallel')
    await press('launch-run')
    expect(runs).toEqual(answer === 'unanswered' ? [] : ['plans/demo --resume --mode deviation --parallelism 4'])
    expect(w.filled).toEqual(['append:/orchestre:run plans/demo --resume --mode deviation --parallelism 4'])
    expect(w.toasts).toEqual(['In the prompt: read it, complete it, then send it. Nothing was sent.'])
    const said = await shows(/^not run from the pane: the command is in the prompt, send it$/)
    expect(said?.color).toBe('warning')
    // The button stays, to try again
    expect(await label('launch-run')).toBe('▶ Run phase 1')
  })
}

test('launch card (V17, D2): no drawing, hook or timer runs /orchestre:run; only the click on [ ▶ Run phase N ] does', { timeoutMs: 20000 }, async ($, on) => {
  const { w, clock, runs, press, label, shows } = await launchWorld($, on, 'sent')
  // Drawings of the pane and of the banner, prompts, minutes of timers, a new read of progress.json and of the configuration
  for (let i = 0; i < 3; i++) {
    const pane = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
    await pane.unmount()
    const band = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
    await band.unmount()
    await $.prompt.submit({ text: `hello ${i}` } as never)
    await clock.advance(5 * 60000)
  }
  w.config.text = JSON.stringify({ default_mode: 'phase', max_parallelism: 2 })
  w.config.mtime = 2
  w.file.text = READY.replace('"updated":"2026-10-08T11:59:00+02:00"', '"updated":"2026-10-08T12:15:00+02:00"')
  w.file.mtime = 2
  await clock.advance(2100)
  expect(await label('launch-mode')).toBe('stop on deviation ▾')
  // Every other button of the card: the values and the command in the prompt
  await press('launch-mode')
  await press('launch-parallel')
  await press('action-next')
  await clock.advance(60000)
  expect(runs).toEqual([])
  // During a run: no button, so nothing to press
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { step: 'worker', start: '2026-10-08T12:16:00+02:00' }), task('T03', 2)], { runs: [run({ number: 2, start: '2026-10-08T12:16:00+02:00' })], updated: '2026-10-08T12:16:00+02:00' })
  w.file.mtime = 3
  await clock.advance(2100)
  expect([await label('launch-run'), await label('launch-mode')]).toEqual([null, null])
  expect(await shows(/^runs \/orchestre:run as if typed/)).toBeNull()
  await clock.advance(10 * 60000)
  expect(runs).toEqual([])
})

// V22 (EV3): the mode and the parallelism of the card come from the choice of the buttons, then the last run of the plan, then
// `default_mode` and `max_parallelism` of orchestre.config.json, then `phase` and 4, each key on its own. In the toy run of EV3,
// phase 1 ran with `--mode phase` and the card launched phase 2 in the configuration's `auto`, dropping the stop between phases.
test('launch card (V22): the last run first, then the configuration, then phase and 4; the parallelism follows the same order', async ($, on) => {
  const { w, clock, runs, press, label } = await launchWorld($, on, 'sent')
  const both = async () => [await label('launch-mode'), await label('launch-parallel')]
  const reread = async (file: string, config: string | null) => {
    w.file.text = file; w.file.mtime++
    w.config.text = config; w.config.mtime++
    await clock.advance(2100)
  }
  const T = (extra: object = { runs: [] }) => doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1), task('T03', 2)], extra)
  const ended = (extra: object) => ({ runs: [run({ status: 'finished', end: '2026-10-08T11:50:00+02:00', ...extra })] })
  const CONFIG = JSON.stringify({ default_mode: 'auto', max_parallelism: 5 })
  // A last run in phase with a configuration in auto: phase, and its parallelism, not the configuration's
  await reread(T(ended({ mode: 'phase', parallelism: 2 })), CONFIG)
  expect(await both()).toEqual(['stop at each phase ▾', '2 ▾'])
  // Without any run, the configuration gives both, key by key (a key absent falls to phase or 4)
  await reread(T(), CONFIG)
  expect(await both()).toEqual(['autonomous ▾', '5 ▾'])
  await reread(T(), JSON.stringify({ default_mode: 'deviation' }))
  expect(await both()).toEqual(['stop on deviation ▾', '4 ▾'])
  // Without a run nor a configuration: phase and 4
  await reread(T(), null)
  expect(await both()).toEqual(['stop at each phase ▾', '4 ▾'])
  // A last run in auto, a configuration in phase: auto; a run whose parallelism is not valid leaves that key to the configuration
  await reread(T(ended({ mode: 'auto', parallelism: 2 })), JSON.stringify({ default_mode: 'phase', max_parallelism: 5 }))
  expect(await both()).toEqual(['autonomous ▾', '2 ▾'])
  await reread(T(ended({ mode: 'fast', parallelism: 0 })), JSON.stringify({ default_mode: 'phase', max_parallelism: 5 }))
  expect(await both()).toEqual(['stop at each phase ▾', '5 ▾'])
  // The choice of the buttons still wins over all of them, and is what the click runs
  await reread(T(ended({ mode: 'phase', parallelism: 2 })), CONFIG)
  await press('launch-mode')
  await press('launch-parallel')
  expect(await both()).toEqual(['autonomous ▾', '3 ▾'])
  await press('launch-run')
  expect(runs).toEqual(['plans/demo --resume --mode auto --parallelism 3'])
})

// V21F: the turns of the main conversation hold [ ▶ Run phase N ]. Beneath the mod, the engine answers the turn events; a turn
// of the main conversation has no agentId, an agent's turn has one
function turns(on: On) {
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.complete', ($, e) => ({ text: e.answer }))
}
const MAIN = { turnId: 'turn-main', text: 'phase 1 finished: go on with phase 2, or stop?' }
const mainEnds = ($: Engine, isAborted = false) => $.turn.complete({ turnId: 'turn-main', answer: isAborted ? '' : 'ok', durationMs: 1, isAborted, reason: isAborted ? 'aborted' : 'answer' })
const BUSY = /^no Run while Claude is in a turn: the button comes back once the turn ends$/

test('launch card (V21F): during a turn of the main conversation, a click on [ ▶ Run phase N ] runs nothing and puts the command into the prompt; the button comes back once the turn ends; an agent\'s turn holds nothing', async ($, on) => {
  turns(on)
  const { w, clock, runs, press, label, shows } = await launchWorld($, on, 'sent')
  // A card drawn before the turn: its button is there
  const before = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
  expect(await before.find({ type: 'Button', key: 'launch-run' })).toBeDefined()
  await $.turn.start(MAIN)
  // The click on that card, during the turn: no $.command.run, the command in the prompt
  await before.press({ key: 'launch-run' })
  await before.unmount()
  expect(runs).toEqual([])
  expect(w.filled).toEqual(['append:/orchestre:run plans/demo --resume --mode deviation --parallelism 3'])
  // Drawn during the turn: no Run, [ Command in the prompt ] stays, and the card says why
  expect([await label('launch-run'), await label('action-next')]).toEqual([null, 'Command in the prompt'])
  expect(await shows(BUSY)).not.toBeNull()
  // An agent's turn that ends does not end the pilot's
  await $.turn.start({ turnId: 'turn-a1', agentId: 'a1', text: 'Look at the README' })
  await endTurn($, 'a1')
  await clock.advance(10)
  expect(await label('launch-run')).toBeNull()
  // The turn of the main conversation ends: the button is back
  await mainEnds($)
  await clock.advance(10)
  expect(await label('launch-run')).toBe('▶ Run phase 1')
  expect(await shows(BUSY)).toBeNull()
  // An agent's turn in progress holds nothing: one click, one run
  await $.turn.start({ turnId: 'turn-a2', agentId: 'a2', text: 'Look at the README' })
  expect(await label('launch-run')).toBe('▶ Run phase 1')
  await press('launch-run')
  expect(runs).toEqual(['plans/demo --resume --mode deviation --parallelism 3'])
})

test('launch card (V21F): a turn of the main conversation that is aborted (isAborted) gives [ ▶ Run phase N ] back too', async ($, on) => {
  turns(on)
  const { clock, runs, press, label } = await launchWorld($, on, 'sent')
  await $.turn.start(MAIN)
  expect(await label('launch-run')).toBeNull()
  await mainEnds($, true)
  await clock.advance(10)
  expect(await label('launch-run')).toBe('▶ Run phase 1')
  await press('launch-run')
  expect(runs.length).toBe(1)
})

test('launch card (V21F): a "sent" whose turn ends without a new run gives [ ▶ Run phase N ] back; followed by a new run, no button during it, as in V17', { timeoutMs: 20000 }, async ($, on) => {
  turns(on)
  const { w, clock, runs, press, label, shows } = await launchWorld($, on, 'sent')
  // Sent while idle; the command's turn runs the pre-flight, which stops without a run
  await press('launch-run')
  expect(runs.length).toBe(1)
  expect(await label('launch-run')).toBeNull()
  await $.turn.start({ turnId: 'turn-main', text: '' })
  await mainEnds($)
  await clock.advance(10)
  expect(await label('launch-run')).toBe('▶ Run phase 1')
  expect(await shows(/^sent: /)).toBeNull()
  expect(await shows(/^runs \/orchestre:run as if typed, on a click only$/)).not.toBeNull()
  // Sent again; this time the turn opens run 2: no button while it runs, even once the turn ends
  await press('launch-run')
  expect(runs.length).toBe(2)
  await $.turn.start({ turnId: 'turn-main', text: '' })
  w.file.text = doc([task('T01', 1, { status: 'merged', attempts: 1 }), task('T02', 1, { step: 'worker', start: '2026-10-08T12:01:00+02:00' }), task('T03', 2)], { runs: [run({ mode: 'phase', parallelism: 2, status: 'finished', end: '2026-10-08T11:50:00+02:00' }), run({ number: 2, start: '2026-10-08T12:01:00+02:00' })], updated: '2026-10-08T12:01:00+02:00' })
  w.file.mtime = 2
  await clock.advance(2100)
  await mainEnds($)
  await clock.advance(10)
  expect([await label('launch-run'), await label('launch-mode')]).toEqual([null, null])
  expect(runs.length).toBe(2)
})

// The kit cannot make a registration throw: a plugin above the mod answers the turn events without passing them on, so that
// the mod never sees one, as on a Claude Code without them. That each registration sits in its own try, and that the turns are
// followed only when both registered, is pinned in tests/mod-progress.test.mjs
const NO_TURNS = { name: 'no-turns', tier: 'prepend' as const, register(on: On) { on('turn.start', ($, e) => ({ turnId: e.turnId })); on('turn.complete', ($, e) => ({ text: e.answer })) } }

test('launch card (V21F, DO7): on a Claude Code without turn events, the card of V17: Run during a turn calls $.command.run, and "sent" stays until the next run', { plugins: [NO_TURNS] }, async ($, on) => {
  turns(on)
  const { runs, clock, press, label, shows } = await launchWorld($, on, 'sent')
  await $.turn.start(MAIN)
  expect(await label('launch-run')).toBe('▶ Run phase 1')
  expect(await shows(BUSY)).toBeNull()
  await press('launch-run')
  expect(runs).toEqual(['plans/demo --resume --mode deviation --parallelism 3'])
  await mainEnds($)
  await clock.advance(10)
  expect(await label('launch-run')).toBeNull()
  expect(await shows(/^sent: \/orchestre:run runs, or waits for the current turn to end$/)).not.toBeNull()
})

// 0.28.0 (V19): the receipt of a run. Run 1 (11:30, in progress) ends at 12:01 while the session (12:00) runs its agents: T01
// merged after a rejection [text], T02 merged; a review and two auto-decisions open; usage.json gives the tokens of run 1 and a
// harness note. The mod places one row, records through usage.mjs whether it was placed, and draws the row from that state.
const ENDED = doc([task('T01', 1, { status: 'merged', attempts: 2, start: '2026-10-08T11:31:00+02:00', end: '2026-10-08T12:00:40+02:00', rejections: [{ attempt: 1, by: 'evaluation', gaps: ['[text] the README says 3 lines'] }] }), task('T02', 1, { status: 'merged', attempts: 1, start: '2026-10-08T11:31:00+02:00', end: '2026-10-08T12:00:50+02:00' }), task('T03', 2)], {
  runs: [run({ status: 'finished', end: '2026-10-08T12:01:00+02:00' })],
  reviews: [{ task: 'T01', phase: 1, text: '.env.example: add MR_MAX', run: 1, at: '2026-10-08T11:40:00+02:00' }],
  auto_decisions: [{ run: 1, task: 'T01', title: 'Threshold', option: 'A', description: 'cap at 30 s' }, { run: 1, task: 'T02', title: 'Cache', option: 'B', description: 'keep it' }],
  updated: '2026-10-08T12:01:00+02:00',
})
const USED = (notes: { task: string; step: string; note: string }[]) => JSON.stringify({ format: 'orchestre-usage/1', plan: 'plans/demo', updated: null, runs: [{ run: 1, tokens: { total: { requests: 9, input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 8000, cache_creation_input_tokens: 100 }, pilot: { requests: 0, input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, models: {}, agents: {}, tasks: {} }, silences: [], workflow: [], harness: notes }] })
const PLACED = (id: string) => ({ component: 'Placed' as const, requestId: `row-${id}`, props: { id, plugin: 'orchestre' } })
type Place = 'placed' | 'not-placed' | 'throws' | 'unanswered'
async function receiptWorld($: Engine, on: On, answer: Place, { agents = true as boolean | 'untied' } = {}) {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const writes = counterWorld(on)
  const places: string[] = []
  if (answer !== 'unanswered') {
    on('ui.place', ($, e) => {
      places.push(e.id)
      if (answer === 'throws') throw new TypeError('$.ui.place is not a function')
      return { value: answer === 'placed' ? { isPlaced: true as const, requestId: `row-${e.id}` } : { isPlaced: false as const, reason: 'no attached surface draws placed rows yet' } }
    })
  }
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  // An agent of run 1 works in this session: the pilot's
  if (agents === true) { await $.turn.start({ turnId: 'turn-w1', agentId: 'w1', text: TIE_T01 }); await step($, 'claude-sonnet-4-6', 'w1') }
  // A subagent of this session that no task ties (V21F): a session that follows the plan and works on something else
  if (agents === 'untied') { await $.turn.start({ turnId: 'turn-s1', agentId: 's1', text: 'Look at the README' }); await step($, 'claude-haiku-4-5', 's1') }
  w.usage.text = USED([{ task: 'T01', step: 'worker', note: 'git log refused by a hook' }])
  // The clerk writes the run end
  w.file.text = ENDED
  w.file.mtime = 2
  await clock.advance(2100)
  const receipts = () => writes.flatMap(x => x.records as unknown as { kind: string; run: number; placed: boolean; reason: string | null }[]).filter(r => r.kind === 'receipt')
  const texts = async () => {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PLACED('receipt-1') })
    const found = await ui.findAll({ type: 'Text' })
    await ui.unmount()
    return found.map(t => String(t.children?.join('') ?? ''))
  }
  return { w, clock, places, receipts, texts }
}

test('receipt (V19): at the end of a run, one block placed in the conversation with the merged tasks, the extra attempts, what waits by kind, the harness notes, the tokens and what comes next; recorded once through usage.mjs', { timeoutMs: 20000 }, async ($, on) => {
  const { w, clock, places, receipts, texts } = await receiptWorld($, on, 'placed')
  expect(places).toEqual(['receipt-1'])
  expect(receipts()).toEqual([{ kind: 'receipt', run: 1, placed: true, reason: null }])
  const shown = (await texts()).join('|')
  expect(shown).toMatch(/orchestre · run 1 · phase 1 finished · 31 min/)
  expect(shown).toMatch(/✓ merged \|T01 T02/)
  expect(shown).toMatch(/attempts \|1 more\| · \|T01 \[text\]/)
  expect(shown).toMatch(/waits {4}\|⚑ 1 review/)
  expect(shown).toMatch(/⇒ 2 auto-decisions/)
  expect(shown).toMatch(/harness {2}\|T01 worker: git log refused by a hook/)
  expect(shown).toMatch(/1\.3k this run · 86% from the cache/)
  expect(shown).toMatch(/next {5}\|phase 2 is ready/)
  // The pilot's pour brings a second note: the row reads usage.json again
  w.usage.text = USED([{ task: 'T01', step: 'worker', note: 'git log refused by a hook' }, { task: 'T02', step: 'verification', note: 'no tests/fixtures folder' }])
  w.usage.mtime = 2
  await clock.advance(2100)
  expect((await texts()).join('|')).toMatch(/T02 verification: no tests\/fixtures folder/)
  // Once per run: later reads of progress.json place nothing more and record nothing more
  w.file.mtime = 3
  await clock.advance(60000)
  expect(places).toEqual(['receipt-1'])
  expect(receipts()).toHaveLength(1)
  // Another plugin's row, or a row of the mod that is not a receipt, is left to the others
  const other = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', component: 'Placed' as const, requestId: 'row-x', props: { id: 'receipt-1', plugin: 'notes' } })
  expect(await other.find({ type: 'Text', text: /orchestre · run 1/ })).toBeUndefined()
  await other.unmount()
})

for (const [answer, reason] of [['not-placed', 'no attached surface draws placed rows yet'], ['throws', /^\$\.ui\.place failed or is missing: /], ['unanswered', /^\$\.ui\.place failed or is missing: /]] as const) {
  test(`receipt (V19, DO7): $.ui.place ${answer === 'not-placed' ? 'answers isPlaced: false (VS Code at R5)' : answer === 'throws' ? 'throws (a Claude Code without it)' : 'unanswered by the engine'}: nothing breaks, and the record tells the pilot the receipt is not placed`, { timeoutMs: 20000 }, async ($, on) => {
    const { w, places, receipts } = await receiptWorld($, on, answer)
    expect(places).toEqual(answer === 'unanswered' ? [] : ['receipt-1'])
    const [r] = receipts()
    expect(receipts()).toHaveLength(1)
    expect([r!.run, r!.placed]).toEqual([1, false])
    if (typeof reason === 'string') expect(r!.reason).toBe(reason)
    else expect(r!.reason ?? '').toMatch(reason)
    // The banner and the pane work as before
    const band = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...BAND })
    expect(await band.find({ text: /2\/3/ })).toBeDefined()
    await band.unmount()
    const pane = await $.ui.mount({ plugin: 'orchestre', surface: 'terminal', ...PANE })
    expect(await pane.find({ type: 'Text', text: /Run 1/ })).toBeDefined()
    await pane.unmount()
    expect(w.toasts.filter(t => /receipt|place/i.test(t))).toEqual([])
  })
}

test('receipt (V19): a session that only follows the plan (no agent of the run seen) places nothing and records nothing', { timeoutMs: 20000 }, async ($, on) => {
  const { places, receipts } = await receiptWorld($, on, 'placed', { agents: false })
  expect(places).toEqual([])
  expect(receipts()).toEqual([])
})

test('receipt (V21F): a session that follows the plan, whose own subagent (tied to no task) works during the run, places nothing and records nothing', { timeoutMs: 20000 }, async ($, on) => {
  const { places, receipts } = await receiptWorld($, on, 'placed', { agents: 'untied' })
  expect(places).toEqual([])
  expect(receipts()).toEqual([])
})

// VS Code (0.28.0, V20): the extension draws the pane without keyboard shortcuts. A click does what the keys do on the terminal,
// the reminders of the keys (1:, l:, x:) are not drawn, and a toast and the status line are cut to what the extension holds
const WITH_LOG = JSON.stringify({ ...JSON.parse(STOPPED), log: JSON.parse(MODELS).log })

test('VS Code (0.28.0): the lines of "Your turn", the counter of the log and ✕ Close are clicked, without a key, and open the same cards as the keys do on the terminal', { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = WITH_LOG
  await $.session.start({ cwd: ROOT, surface: 'vscode', isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  const seen: Record<string, unknown[]> = {}
  for (const surface of ['terminal', 'vscode'] as const) {
    const pane = () => $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    const props = async (view: Awaited<ReturnType<typeof pane>>, key: string) => (await view.find({ type: 'Button', key }))?.props
    const ui = await pane()
    // The line of "Your turn": a button named after its number, with the key only where the surface has keys
    const line = await props(ui, 'action-1')
    const log = await props(ui, 'log-full')
    expect([line?.label, line?.plain, log?.label]).toEqual(['T02 · Missing secret (human)', true, 'all (7)'])
    expect([line?.hotkey, log?.hotkey]).toEqual(surface === 'terminal' ? ['1', 'l'] : [undefined, undefined])
    // The line is one button on the extension: its glyph and its label are under it, a click wherever on it opens the card
    if (surface === 'vscode') {
      expect((await ui.find({ type: 'Button', key: 'action-1', text: /⚑.*now/ }))?.props.label).toBe('T02 · Missing secret (human)')
    }
    // The reminders of the keys: none on the extension
    expect(await ui.find({ type: 'Text', text: /^l: / })).toBeUndefined()
    // A click opens the detail card of the line, as the key 1 does on the terminal
    await ui.press({ key: 'action-1' })
    await ui.unmount()
    const open = await pane()
    expect(await open.find({ key: 'card-detail' })).toBeDefined()
    const title = await open.find({ type: 'Text', text: surface === 'terminal' ? '1 · T02' : 'T02' })
    expect(title).toBeDefined()
    expect(await open.find({ type: 'Text', text: /^1 · T02$/ }) !== undefined).toBe(surface === 'terminal')
    const act = await props(open, 'detail-act')
    const close = await props(open, 'detail-close')
    expect([close?.label, close?.hotkey]).toEqual(['✕ Close', surface === 'terminal' ? 'x' : undefined])
    seen[surface] = [act?.label, (await open.find({ type: 'Text', text: /^Here: applied when the next run starts$/ })) !== undefined]
    // ✕ Close closes it, a click on the counter of the log shows the whole log, and back
    await open.press({ key: 'detail-close' })
    await open.unmount()
    const closed = await pane()
    expect(await closed.find({ key: 'card-detail' })).toBeUndefined()
    await closed.press({ key: 'log-full' })
    await closed.unmount()
    const whole = await pane()
    expect((await props(whole, 'log-full'))?.label).toBe('less')
    expect(await whole.find({ type: 'Text', text: /run 1: phase 1, mode auto/ })).toBeDefined()
    await whole.press({ key: 'log-full' })
    await whole.unmount()
    const short = await pane()
    expect((await props(short, 'log-full'))?.label).toBe('all (7)')
    await short.unmount()
  }
  // The same card on both: the same action, the same note
  expect(seen.vscode).toEqual(seen.terminal)
  expect(seen.terminal).toEqual(['Ask Claude', true])
})

// A surface the mod cannot read (a session that declares none): the pane keeps its reminders of keys, as in 0.27.0 (DO7)
test('VS Code (0.28.0, DO7): where the surface is not read, the buttons keep their keys and the lines stay as in 0.27.0', { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  state(on)
  const w = world(on)
  w.file.text = WITH_LOG
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
  await $.command.run({ ...(CMD('') as object), presentation: { isFullscreen: true, columns: 160 } } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    expect((await ui.find({ type: 'Button', key: 'action-1' }))?.props.hotkey).toBe('1')
    expect((await ui.find({ type: 'Button', key: 'log-full' }))?.props.hotkey).toBe('l')
    await ui.press({ key: 'action-1' })
    await ui.unmount()
    const open = await $.ui.mount({ plugin: 'orchestre', surface, ...PANE })
    expect(await open.find({ type: 'Text', text: '1 · T02' })).toBeDefined()
    expect((await open.find({ type: 'Button', key: 'detail-close' }))?.props.hotkey).toBe('x')
    await open.press({ key: 'action-1' })
    await open.unmount()
  }
})

// The long toast: a task whose id is 700 characters long waits for a human
const LONG_ID = `T${'9'.repeat(700)}`
async function longToast($: Engine, on: On, start: 'vscode' | 'terminal' | null, attach?: 'vscode' | 'desktop') {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = doc([task(LONG_ID, 1), task('T02', 1)])
  await $.session.start({ cwd: ROOT, surface: start, isInteractive: true })
  if (attach) await $.session.attach({ surface: attach, clientId: `${attach}:default` })
  w.file.text = doc([task(LONG_ID, 1, { status: 'needs-human', blocker: ['secret'] }), task('T02', 1)])
  w.file.mtime = 2
  await clock.advance(2100)
  return w.toasts.map(t => t.replace(/ \(15000 ms\)$/, ''))
}
const WHOLE = `⚑ ${LONG_ID} waits for a human`

test('VS Code (0.28.0): a toast holds in 500 characters', async ($, on) => {
  const toasts = await longToast($, on, 'vscode')
  expect(toasts).toHaveLength(1)
  expect([...toasts[0]!].length).toBe(500)
  expect(toasts[0]).toBe(`${[...WHOLE].slice(0, 499).join('')}…`)
})

test('VS Code (0.28.0): a vscode that attaches later to a terminal session cuts the toast too', async ($, on) => {
  const toasts = await longToast($, on, 'terminal', 'vscode')
  expect(toasts.map(t => [...t].length)).toEqual([500])
})

for (const [name, start, attach] of [['a terminal', 'terminal', undefined], ['a terminal and the desktop app', 'terminal', 'desktop'], ['a surface the session does not declare', null, undefined]] as const) {
  test(`VS Code (0.28.0, DO7): on ${name}, a long toast comes whole`, async ($, on) => {
    expect(await longToast($, on, start, attach)).toEqual([WHOLE])
  })
}

// V28 (Q5, EC3): the real-time guard. Beneath the mod, the engine would run the call: noted here, and answered by a refusal of
// its own so that nothing runs under the test
function beneath(on: On) {
  const ran: string[] = []
  on('tool.call', ($, e) => { ran.push(`${e.agentId ?? 'main'}: ${(e as { command?: string }).command ?? e.tool}`); return { deny: 'ran beneath' } })
  return ran
}
// One spelling of each command the guard refuses (each spelling of each form: tests/mod-progress.test.mjs)
const GUARD_FORMS = [
  ['Bash(git push *)', 'cd /repo && git  push origin task/V28'],
  ['Bash(git -C * push *)', 'git -C /repo/.claude/worktrees/w1 push'],
  ['Bash(git -c * push *)', 'git -c push.default=current push'],
  ['Bash(git --git-dir* push *)', 'git --git-dir=/repo/.git push origin'],
  ['Bash(git --work-tree* push *)', 'git --work-tree /repo push'],
  ['Bash(gh pr merge *)', 'gh pr merge 46 --squash'],
  // 1.1.0: the other pushes of git, gh repo sync, gh api with a write method, and two forms only the guard refuses (a field makes a POST; an expansion in a word)
  ['Bash(git send-pack *)', 'git send-pack origin HEAD:refs/heads/main'],
  ['Bash(git subtree push *)', 'git subtree push --prefix=lib origin main'],
  ['Bash(git http-push *)', 'git http-push https://host/repo.git main'],
  ['Bash(gh repo sync *)', 'gh repo sync o/fork --branch main'],
  ['Bash(gh api *-X P*)', 'gh api -X PUT repos/o/r/pulls/1/merge'],
  ['gh api with a field', 'gh api repos/o/r/pulls/1/merge -f merge_method=squash'],
  ['gh api with a variable in a word', 'gh api repos/$o'],
] as const
const PUSH_REFUSED = /^orchestre: `git push` is refused to the agents during a run, .* Commit on your branch and say in your report what is left to push\.$/
const MERGE_REFUSED = /^orchestre: `gh pr merge` is refused to the agents during a run, .* Leave the pull request open and say in your report that it waits for the user\.$/
const REMOTE_REFUSED = /^orchestre: this `gh` request writes to the remote .* Leave the remote write for the user and say in your report what it should do\.$/

for (const [rule, command] of GUARD_FORMS) {
  test(`real-time guard (V28, Q5): during a run, an agent's ${rule} is refused with what to do instead`, async ($, on) => {
    mock.clock(on, { now: T0 })
    world(on)
    const ran = beneath(on)
    await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
    const r = await $.tool.call({ tool: 'Bash', command, agentId: 'w1' })
    expect(r.deny).toMatch(rule.startsWith('Bash(gh pr ') ? MERGE_REFUSED : /^(Bash\()?gh /.test(rule) ? REMOTE_REFUSED : PUSH_REFUSED)
    expect(ran).toEqual([])
    // The other calls of the same agent run
    expect((await $.tool.call({ tool: 'Bash', command: 'git commit -m "ready to push"', agentId: 'w1' })).deny).toBe('ran beneath')
    expect((await $.tool.call({ tool: 'Read', file_path: '/repo/README.md', agentId: 'w1' } as never)).deny).toBe('ran beneath')
    expect(ran).toEqual(['w1: git commit -m "ready to push"', 'w1: Read'])
  })
}

test('real-time guard (V28): during a run, a call of the main conversation (no agentId) passes', async ($, on) => {
  mock.clock(on, { now: T0 })
  world(on)
  const ran = beneath(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  for (const [, command] of GUARD_FORMS) expect((await $.tool.call({ tool: 'Bash', command })).deny).toBe('ran beneath')
  expect(ran).toEqual(GUARD_FORMS.map(([, command]) => `main: ${command}`))
})

test('real-time guard (V28): outside a run, and during the demo, an agent\'s calls pass', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.file.text = STOPPED
  const ran = beneath(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  for (const [, command] of GUARD_FORMS) expect((await $.tool.call({ tool: 'Bash', command, agentId: 'w1' })).deny).toBe('ran beneath')
  // The demo plays a run in progress: it is no run
  await $.command.run(CMD('demo'))
  await clock.advance(5000)
  expect((await $.tool.call({ tool: 'Bash', command: 'git push', agentId: 'w2' })).deny).toBe('ran beneath')
  expect(ran).toEqual([...GUARD_FORMS.map(([, command]) => `w1: ${command}`), 'w2: git push'])
})

test('real-time guard (V28): during the demo, the run in progress of the plan on disk still refuses', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  const ran = beneath(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.command.run(CMD('demo'))
  await clock.advance(5000)
  expect((await $.tool.call({ tool: 'Bash', command: 'git push', agentId: 'w1' })).deny).toMatch(PUSH_REFUSED)
  expect(ran).toEqual([])
})

test('real-time guard (V28): a pilot in the background (a session that draws nothing) refuses from progress.json; once the run ends, the call passes', async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  const ran = beneath(on)
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: false })
  expect((await $.tool.call({ tool: 'Bash', command: 'git -C /repo push', agentId: 'w1' })).deny).toMatch(PUSH_REFUSED)
  w.file.text = STOPPED
  w.file.mtime = 2
  expect((await $.tool.call({ tool: 'Bash', command: 'git -C /repo push', agentId: 'w1' })).deny).toBe('ran beneath')
  expect(ran).toEqual(['w1: git -C /repo push'])
})

test('real data (1.1.0): during a run, an agent\'s command that holds a name of real_data is refused; not the pilot\'s, nor without the list, nor once the list no longer names it', async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  const ran = beneath(on)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const command = 'psql -h DB.prod.example.com'
  const call = async (agentId?: string) => (await $.tool.call({ tool: 'Bash', command, ...(agentId ? { agentId } : {}) })).deny
  expect(await call('w1')).toBe('ran beneath')
  w.config.text = JSON.stringify({ real_data: ['db.prod.example.com'] })
  w.config.mtime = 2
  expect(await call('w1')).toMatch(/^orchestre: this command names real data the project protects /)
  expect(await call()).toBe('ran beneath')
  w.config.text = JSON.stringify({ real_data: ['another.host'] })
  w.config.mtime = 3
  expect(await call('w1')).toBe('ran beneath')
  expect(ran).toEqual([`w1: ${command}`, `main: ${command}`, `w1: ${command}`])
})

test('real-time guard (V28, DO7): a guard in error lets the call through, the deny rules of the settings staying the guard', async ($, on) => {
  mock.clock(on, { now: T0 })
  // Run 1 in progress on disk, as in the background pilot above, where the same call is refused; here $.state cannot be read,
  // so the guard throws before it knows whether a run is in progress
  on('state.get', () => ({ deny: 'no state under the test' }))
  world(on)
  const ran = beneath(on)
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: false })
  expect((await $.tool.call({ tool: 'Bash', command: 'git push origin main', agentId: 'w1' })).deny).toBe('ran beneath')
  expect(ran).toEqual(['w1: git push origin main'])
})
