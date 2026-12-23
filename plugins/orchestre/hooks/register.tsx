// The mod of the orchestre plugin: follows a run in the pilot session. It is not read-only: it launches /orchestre:run from
// the launch card through $.command.run, and during a run it refuses Bash calls of the agents through the real-time guard.
// It reads plans/<name>/progress.json (orchestre-progress/4, or /3 of 0.19 and earlier), which only scripts/progress.mjs of orchestre writes, and draws:
//   - a banner above the prompt during a run (phase, progress, in progress, to review, duration);
//   - a suffix to the spinner (task and step in progress);
//   - /progress: a pane in cards (your turn, the run, the tasks as timelines, the log), or the same state as text;
//   - a notification only for what asks for someone: task that needs a human, blocked or failed, run stopped or in
//     error; with /progress sound, a sound too;
//   - on returning after 15 min without a prompt, what changed; a status line when the end banner is hidden;
//   - the pane opened by itself at the first run started during the session (0.13.0);
//   - in the detail card of a review or an auto-decision, the buttons Done, Ticket and Edit text, and Undo (0.16.0);
//   - in the detail card of an issue, its options, Other…, Ask Claude and Decide later; under the list, Accept the N
//     recommended; in the card of a manual action, I did it (0.21.0);
//   - from two open auto-decisions, one folded line under the others with Go over with Claude, All done (one ack of the
//     list, one reopen to undo it) and Show the N; Fold goes back (0.26.0);
//   - the token counter (0.27.0): what each request of the session costs (turn.step), the pilot's and each agent's, summed in
//     memory and poured at most every 30 s, and at the end of a turn of the pilot, into plans/<name>/usage.json through
//     scripts/usage.mjs, its sole writer (hooks/usage-model.mjs). Without turn.step, nothing is counted nor written;
//   - the sign of life (0.27.0): at the end of the line of a task in progress, nothing under 2 minutes without activity of
//     its agents, then "quiet 4 min" (1.0.0), and after 10 minutes "silent 12 min" and one notification; the silence is poured into the same file (hooks/silence-model.mjs);
//     when $.session.usage() says a limit of the plan is reached, the run card says so and nobody is silent;
//   - the notifications outside Claude Code (0.28.0): what asks for someone goes through $.ui.notify first, the toast and the
//     sound only when it sent nothing or is missing; the sound, the notification and the opening of the pane are settings of
//     the manifest (userConfig, hooks/settings-model.mjs), with $.store as the fallback;
//   - the launch card (0.28.0): when no run is in progress, the next phase, its mode and its parallelism (buttons that cycle
//     them, from the last run, then orchestre.config.json), and [ ▶ Run phase N ], the only place the mod runs a command:
//     $.command.run of /orchestre:run, on a click of that button and on nothing else (no drawing, hook or timer, D2). Refused,
//     or on a Claude Code without $.command.run, the command goes into the prompt instead, as before, and the card says so.
//     While a turn of the main conversation is in progress (turn.start without agentId, until its turn.complete), the
//     button is not offered and a click on a card drawn before puts the command into the prompt: nothing runs. A "sent"
//     whose turn ends without a new run gives the button back. Without turn.start or turn.complete, as in V17;
//   - the receipt of a run (0.28.0): at the end of a run, in the session where an agent tied to a task of the plan worked
//     during the run (the pilot's), one block placed in the conversation ($.ui.place) with what the run merged, its extra attempts, what waits for you, the harness notes of its
//     agents, its tokens and what comes next; whether it was placed is recorded through scripts/usage.mjs, for the pilot.
//   - the VS Code extension (0.28.0): it draws the pane without keyboard shortcuts, so there the lines of "Your turn" are one
//     button each, the buttons carry no key and the pane drops its reminders (1:, l:, x:); a toast and the status line are cut to
//     500 and 200 characters; where the surface is not read or has keys, as in 0.27.0 (view-model.mjs hasKeys, fitted).
//   - the real-time guard (V28; 1.1.0): during a run, the Bash calls of the agents that write to the remote (git push in its
//     forms, git send-pack, git subtree push, git http-push, gh pr merge, gh repo sync, a gh api request that is not a GET,
//     or any gh api call with an expansion, such as a variable, in a word) are refused with what to do instead
//     (hooks/guard-model.mjs); a guard in error lets the call through, the deny rules of the settings staying the guard where
//     they match.
// In the repository, it writes only through scripts/progress.mjs, the sole writer of progress.json: the buttons Done,
// Ticket, Edit text, the options of an issue (rule), Other… (rule with a text), Decide later (release), Accept the N
// recommended (rule of a list), I did it (did) and Undo (reopen, relabel, unrule, undid) run it ($.process.run), with the
// lock it takes. Its other writes are in $.state (display), $.store (the sound, and detailHelp once a button of the detail
// card was used) and the prompt (the other actions prepare a text there, never sent), and the measures through
// scripts/usage.mjs. It reads ISSUES.json next to progress.json, never writes it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Action, Card, ItemRef, LastAction, LaunchInput, Life, Snapshot, Line, Section } from '../types'
import { FRAME_COUNT, DEMO_FRAME_MS, DEMO_PLAN, demoEnd, demoSnapshot, frameAt } from './demo.mjs'
import { batches, count, newCounter, noteTie, noteWho, usageCommand, WRITE_MS } from './usage-model.mjs'
import { newActivity, touch, begin, finish, taskActivity, limitOf, reconcile } from './silence-model.mjs'
import { settingsOf } from './settings-model.mjs'
import { dataRefusal, refusal } from './guard-model.mjs'
import type { Limit, OpenSilence } from './silence-model.mjs'
import { IMPORTANT_TOAST_MS, DETAILS_GAP, DETAILS_LABEL, DETAILS_RESERVE, HIDE_GAP, HIDE_LABEL, HIDE_RESERVE, CLOSE_LABEL, FORMAT, FORMATS, LEGACY_FORMATS, IMAGE_MS, banner, plainText, changes, cut, since, formatOf, isImportant, statusLine, normalize, news, pane, activeRun, runInProgress, runStartedSince, suffix, stateText, yourTurnItems, mergedTexts, launchConfig, receiptId, receiptRun, receiptEnds, receiptLines, hasKeys, fitted } from './view-model.mjs'

const PANE_ID = 'orchestre'
// The sound played when something waits for you, with /progress sound (afplay on macOS; nothing on a Linux or Windows terminal)
const SOUND = 'sounds/waiting.wav'
// At the first prompt after this silence, a notification says what changed
const AWAY_MS = 15 * 60000
const NOTHING_TO_FOLLOW = 'to follow in this repository: no plans/<name>/progress.json. It appears at the first run of orchestre 0.12 or later. /progress demo plays the demo.'
const REREAD_MS = 2000
// An interrupted run ("no news") no longer moves: its age goes on every 30 s
const SLOW_MS = 30000
const snapshot = atom({ plugin: 'orchestre', key: 'snapshot' } as const, null)
const followedPlan = atom({ plugin: 'orchestre', key: 'plan' } as const, null)
const lastRead = atom({ plugin: 'orchestre', key: 'lastRead' } as const, 0)
const fullLog = atom({ plugin: 'orchestre', key: 'fullLog' } as const, false)
const selected = atom({ plugin: 'orchestre', key: 'selected' } as const, null)
const hidden = atom({ plugin: 'orchestre', key: 'hidden' } as const, null)
const alert = atom({ plugin: 'orchestre', key: 'alert' } as const, null)
const autoOpened = atom({ plugin: 'orchestre', key: 'autoOpened' } as const, false)
// "Your turn" (0.16.0): its page, the text of the detail card being edited, the last action of the pane
const page = atom({ plugin: 'orchestre', key: 'page' } as const, 0)
// 0.26.0: the open auto-decisions are folded into one line, until [ Show the N ] gives each its own (view-model.mjs yourTurnRows)
const unfolded = atom({ plugin: 'orchestre', key: 'unfolded' } as const, false)
// 0.26.0: the key of the item whose detail card shows whole ([ more ]); the card of any other item is compact
const expandedKey = atom({ plugin: 'orchestre', key: 'expandedKey' } as const, null)
const editing = atom({ plugin: 'orchestre', key: 'editing' } as const, false)
const last = atom({ plugin: 'orchestre', key: 'last' } as const, null)
// 0.28.0: the mode, the parallelism and the last outcome of the launch card, for the run they were chosen after
const launchChoice = atom({ plugin: 'orchestre', key: 'launch' } as const, null)
// 0.28.0: a turn of the main conversation is in progress (turn.start without agentId, until its turn.complete)
const pilotTurn = atom({ plugin: 'orchestre', key: 'turn' } as const, false)

// The buttons after the banner ("⤢ Details", "✕ Hide") are clicked, without a key: a digit typed alone in an empty prompt
// would have pressed them instead of writing it. Their labels and their room are in view-model.mjs.

// /clear, /resume and /branch reset $.state to its defaults without running session.start again: the person's two choices,
// and what was already said once, are kept here too, to restore them (classic.SessionStart). A reload of the module keeps
// $.state.
let chosenPlan: string | null = null
let chosenHidden: number | null = null
let alerted: string | null = null
// The pane opens by itself once per session, at the first run started since the session began (0.13.0): kept here and in
// $.state, so that neither /clear nor a reload of the module opens it again
let autoOpenedHere = false
let sessionStart: number | null = null
// 0.26.0: a button of the detail card was used once: its help note no longer shows. Kept in $.store ('detailHelp'); without a store, it stays shown
let helpSeen = false
// The surfaces the session draws on, as far as the mod has seen them (0.28.0): at the start of the session, at each attach and at
// each drawing, kept until the session starts again. A toast and the status line are not drawn on one surface: they are cut to what
// the narrowest of these holds (view-model.mjs `fitted`: the VS Code extension holds 500 characters of a toast and 200 of the
// status line). Empty, or only surfaces without a limit, they pass whole, as in 0.27.0 (DO7). The pane's own keys follow the
// surface of each drawing (`e.surface`), not this set.
const surfaces = new Set<string>()
function seeSurface(surface: unknown): void {
  if (typeof surface === 'string') surfaces.add(surface)
}
// A toast, cut to what the surfaces hold; every toast of the mod goes through here
function toast($: EngineInterface, text: string, options?: Parameters<EngineInterface['ui']['toast']>[1]): void {
  $.ui.toast(fitted(text, 'toast', surfaces), options)
}
// The version of the plugin, read once from its manifest (0.26.0); null when plugin.json cannot be read: the header stays as it
// was. Once, failure included: the read is kept, so a manifest that cannot be read is not read again at each render
let versionRead: Promise<string | null> | null = null
function versionOf($: EngineInterface): Promise<string | null> {
  versionRead ??= (async () => {
    try {
      const m = JSON.parse(String(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)))
      return typeof m?.version === 'string' && m.version ? m.version : null
    } catch {
      return null
    }
  })()
  return versionRead
}

const parent = (p: string) => p.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/'

// The plans/ folder of the repository: the one of the session's folder, otherwise of a parent folder (4 at most)
async function repoRoot($: EngineInterface): Promise<string | null> {
  let dir = await $.session.cwd()
  for (let i = 0; i < 5; i++) {
    if (await $.fs.exists(`${dir}/plans`).catch(() => false)) return dir
    const up = parent(dir)
    if (up === dir) break
    dir = up
  }
  return null
}

// The plan to follow: the one /progress plans/<name> chose, if it has a progress.json; otherwise the progress.json written
// last, that of the run in progress since the workflow writes it at each transition, unless the pilot closed that plan
// (0.16.1): then the next one. A list and stats; a progress.json is read only to know whether it is closed, once per mtime.
async function findPlan($: EngineInterface, base: string, file = 'progress.json'): Promise<string | null> {
  const chosen = await read($, followedPlan)
  if (chosen && (await $.fs.exists(`${base}/${chosen}/${file}`).catch(() => false))) return chosen
  const entries = await $.fs.list(`${base}/plans`).catch(() => [])
  const found: { plan: string; mtime: number }[] = []
  for (const d of entries.filter(x => x.kind === 'dir').slice(0, 50)) {
    const st = await $.fs.stat(`${base}/plans/${d.name}/${file}`).catch(() => null)
    if (st) found.push({ plan: `plans/${d.name}`, mtime: st.mtimeMs })
  }
  found.sort((a, b) => b.mtime - a.mtime)
  if (file !== 'progress.json') return found[0]?.plan ?? null
  lastClosed = null
  for (const f of found) {
    // The plan closed in this session stays followed until the next prompt, for its card in the pane
    if (f.plan !== holdPlan && (await isClosed($, `${base}/${f.plan}/${file}`, f.mtime))) { lastClosed ??= f.plan; continue }
    return f.plan
  }
  return null
}

// Plans closed by the pilot (0.16.1): the answer kept by file and mtime; the most recent one skipped by the last search; the
// one closed in this session, kept until the next prompt (its card, Reopen)
const closedFiles = new Map<string, { mtime: number; closed: boolean }>()
let lastClosed: string | null = null
let holdPlan: string | null = null
async function isClosed($: EngineInterface, f: string, mtime: number): Promise<boolean> {
  const kept = closedFiles.get(f)
  if (kept && kept.mtime === mtime) return kept.closed
  const doc = await readJson($, f)
  const closed = typeof doc === 'object' && doc !== null && typeof (doc as { closed?: unknown }).closed === 'string'
  closedFiles.set(f, { mtime, closed })
  return closed
}

// A plan of orchestre 0.11 or earlier: a suivi.json without a progress.json. The mod does not read it: it says how to migrate
// it. The plan given, otherwise the suivi.json written last.
async function legacyNote($: EngineInterface, given: string | null = null): Promise<string | null> {
  const base = await repoRoot($)
  if (!base) return null
  const plan = given ? ((await $.fs.exists(`${base}/${given}/suivi.json`).catch(() => false)) ? given : null) : await findPlan($, base, 'suivi.json')
  return plan ? `${plan} is in the 0.11 format (suivi.json): /orchestre:ready ${plan} or /orchestre:run ${plan} offers to migrate it.` : null
}

// The plan chosen by /progress plans/<name>, when another one is shown: why, in a line (empty if it is the one shown)
async function notFollowed($: EngineInterface, given: string, inst: Snapshot): Promise<string> {
  const shown = inst.dir || `plans/${inst.plan}`
  if (shown === given) return ''
  const base = await repoRoot($)
  const readable = !!base && (await $.fs.exists(`${base}/${given}/progress.json`).catch(() => false))
  const note = readable ? null : await legacyNote($, given)
  return `orchestre: ${readable ? `${given}/progress.json cannot be read by this mod` : `${given} has no progress.json`}; ${shown} is shown instead.${note ? `\n${note}` : ''}\n`
}

async function readJson($: EngineInterface, filePath: string): Promise<unknown> {
  try {
    const t = await $.fs.read(filePath)
    return typeof t === 'string' ? JSON.parse(t) : null
  } catch {
    return null // missing, too big or being renamed: the previous display stays
  }
}

// Says once something the person must act on (unknown format, plan of 0.11), keyed so as not to repeat it
async function alertOnce($: EngineInterface, key: string, message: string): Promise<void> {
  if (alerted === key || (await read($, alert)) === key) return
  alerted = key
  await update($, alert, () => key)
  toast($, message, { timeoutMs: IMPORTANT_TOAST_MS })
}

// Reads progress.json again if it changed (or if it is another file), updates the snapshot and notifies what deserves it.
// During the demo, nothing is read. A demo left on screen after a reload of the mod goes away if there is nothing to follow.
let lastFile: string | null = null
async function refresh($: EngineInterface, force: boolean): Promise<void> {
  if (demo) return
  const base = await repoRoot($)
  if (!base) return forgetDemo($)
  const plan = await findPlan($, base)
  if (!plan) {
    // Said once: no need to look for it again every 2 s
    const note = (alerted ?? (await read($, alert)))?.startsWith('legacy:') ? null : await legacyNote($)
    if (note) await alertOnce($, `legacy:${note}`, `orchestre: ${note}`)
    // The plan shown was closed (0.16.1): nothing shows any more
    const shown = await read($, snapshot)
    if (shown && !shown.demo && shown.planClosed != null) {
      await update($, snapshot, () => null)
      lastFile = null
      await updateStatus($)
    }
    return forgetDemo($)
  }
  const f = `${base}/${plan}/progress.json`
  const st = await $.fs.stat(f).catch(() => null)
  if (!st) return forgetDemo($)
  await redrawReceipts($, `${base}/${plan}/usage.json`)
  if (!force && f === lastFile && st.mtimeMs === (await read($, lastRead))) return
  const doc = await readJson($, f)
  if (doc === null) return
  lastFile = f
  await update($, lastRead, () => st.mtimeMs)
  if (!FORMATS.includes(formatOf(doc) ?? '')) {
    const format = formatOf(doc)
    await alertOnce($, `format:${format}`, format && LEGACY_FORMATS.includes(format)
      ? `orchestre: ${plan}/progress.json is in a format of orchestre 0.11 (${format}); this mod reads ${FORMAT}: the next write of progress.mjs converts it.`
      : `orchestre: ${plan}/progress.json ${format ? `is in the format ${format}` : 'gives no format'}; this mod reads ${FORMATS.join(' and ')}. Update the orchestre plugin.`)
    return
  }
  // ISSUES.json (0.21.0): which issues have an entry, whose options apply can apply. An absent file is an empty register, as
  // progress.mjs reads it; an unreadable one (or a file being renamed) says nothing, and rule says what it refuses
  const issuesFile = `${base}/${plan}/ISSUES.json`
  const registered = await $.fs.exists(issuesFile).catch(() => null)
  const register = registered === false ? { issues: [] } : registered ? await readJson($, issuesFile) : null
  const after = normalize(doc, register)
  if (!after) return
  const before = await read($, snapshot)
  await update($, snapshot, () => after)
  notify($, changes(before, after))
  await updateStatus($)
  await autoOpen($, after)
  void placeReceipt($, after).catch(() => undefined)
}

// The first run started during the session opens the pane, without taking the keyboard from the prompt. Where Claude Code
// keeps a pane opened by a mod on its own waiting (a terminal narrower than 144 columns), a notification says /progress.
async function autoOpen($: EngineInterface, inst: Snapshot): Promise<void> {
  if (!openPaneOn || autoOpenedHere || sessionStart == null || !runStartedSince(inst, sessionStart)) return
  autoOpenedHere = true
  if (await read($, autoOpened)) return
  await update($, autoOpened, () => true)
  if (!(await openPane($, inst, null, false))) toast($, `orchestre: run ${inst.run?.number} started. /progress opens its pane.`, { timeoutMs: IMPORTANT_TOAST_MS })
}

// Only what asks for someone becomes a notification; the rest can be read at the end of the banner and in the log of the pane.
// 0.28.0: through $.ui.notify first (the person's own channel, outside Claude Code). When it answers that nothing was sent
// (`isSent: false`, whatever the reason: no channel in a terminal, no surface in VS Code), when it fails, or when the host has
// no such API, the toast and the sound (if the sound setting is on) play, as in 0.27.0 (DO7).
let soundOn = false
let notifyOn = true
let openPaneOn = true
// The options `register` received: the values of the manifest's userConfig (none on a host that does not carry it)
let userOptions: Readonly<Record<string, unknown>> | undefined
async function sent($: EngineInterface, message: string): Promise<boolean> {
  if (!notifyOn) return false
  try {
    return (await $.ui.notify(message))?.isSent === true
  } catch {
    return false
  }
}
async function notifyAll($: EngineInterface, important: string[]): Promise<void> {
  let played = false
  for (const message of important) {
    if (await sent($, message)) continue
    toast($, message, { timeoutMs: IMPORTANT_TOAST_MS })
    played = true
  }
  if (played && soundOn) void $.audio.play({ asset: SOUND }).catch(() => undefined)
}
function notify($: EngineInterface, messages: string[]): void {
  const important = messages.filter(isImportant)
  if (important.length) void notifyAll($, important).catch(() => undefined)
}

// The status line: when the end banner is hidden and something is left to do (reviews, what waits)
let lastStatus: string | undefined
async function updateStatus($: EngineInterface): Promise<void> {
  const inst = await read($, snapshot)
  const runHidden = !!inst?.run && inst.run.status !== 'in-progress' && (await read($, hidden)) === inst.run.number
  const line = inst && runHidden ? statusLine(inst, await $.clock.now()) ?? undefined : undefined
  // Cut to what the surfaces hold of the status line (200 characters in the VS Code extension)
  const text = line === undefined ? undefined : fitted(line, 'status', surfaces)
  if (text === lastStatus) return
  lastStatus = text
  try { $.ui.status(text) } catch { /* no status line on this surface */ }
}

async function forgetDemo($: EngineInterface): Promise<void> {
  if ((await read($, snapshot))?.demo) await update($, snapshot, () => null)
}

// The demo mode (/progress demo): a run played in memory, frame by frame, with its notifications; the last frame stays a
// minute, then the real progress comes back. The "Hide" of a run of the demo does not hold for the real runs.
let demo: { start: number; frameMs: number; seen: number; finished: boolean } | null = null
// The pane opened during the demo has "(demo)" in its title: it closes when the demo hands back
let demoPane = false
async function startDemo($: EngineInterface): Promise<void> {
  demo = { start: await $.clock.now(), frameMs: DEMO_FRAME_MS, seen: -1, finished: false }
  chosenHidden = null
  await update($, hidden, () => null)
  await advanceDemo($)
}
async function advanceDemo($: EngineInterface): Promise<void> {
  if (!demo) return
  const now = await $.clock.now()
  if (now >= demoEnd(demo.start, demo.frameMs)) return quitDemo($)
  const k = Math.max(0, frameAt(now, demo.start, demo.frameMs))
  const before = await read($, snapshot)
  // After /clear, the current frame comes back without a notification
  if (k === demo.seen && before?.demo) return
  const following = demo.seen >= 0 && !!before?.demo
  demo.seen = k
  const after = demoSnapshot(k, demo.start, demo.frameMs)
  await update($, snapshot, () => after)
  if (following) notify($, changes(before, after))
  await updateStatus($)
  if (k === FRAME_COUNT - 1 && !demo.finished) {
    demo.finished = true
    toast($, 'Demo finished. The real progress comes back in a minute; /progress auto for right now.', { timeoutMs: IMPORTANT_TOAST_MS })
  }
}
async function quitDemo($: EngineInterface): Promise<void> {
  if (!demo) return
  demo = null
  if (demoPane) {
    demoPane = false
    await $.ui.close({ id: PANE_ID }).catch(() => undefined)
  }
  chosenHidden = null
  await update($, hidden, () => null)
  await update($, snapshot, () => null)
  await update($, lastRead, () => 0)
  lastFile = null
  await refresh($, true).catch(() => undefined)
  await updateStatus($)
}

// It only follows where something is drawn: the terminal (REPL), or a session the desktop app hosts, which starts without
// a surface and gets one when the app connects (session.attach). A `claude -p` reads nothing.
let started = false
async function startFollowing($: EngineInterface): Promise<void> {
  if (started) return
  started = true
  lastPrompt = await $.clock.now()
  sessionStart = lastPrompt
  // The sound setting, kept under "sound"; taken once from "son", its key before 0.12, then written under "sound"
  let saved = await $.store.get('sound').catch(() => null)
  if (saved == null) {
    const old = await $.store.get('son').catch(() => null)
    if (old != null) { saved = old === true; await $.store.set('sound', saved).catch(() => undefined) }
  }
  // The three settings (0.28.0): the manifest's userConfig, $.store where the host gives none; the sound kept by /progress sound wins
  const kept = async (key: string) => await $.store.get(key).catch(() => null)
  const settings = settingsOf(userOptions, { sound: saved, notify: await kept('notify'), openPane: await kept('openPane') })
  soundOn = settings.sound
  notifyOn = settings.notify
  openPaneOn = settings.openPane
  helpSeen = (await $.store.get('detailHelp').catch(() => null)) === true
  await refresh($, true).catch(() => undefined)
  $.clock.every(REREAD_MS, () => { void refresh($, false).catch(() => undefined) })
  armWatch($)
  $.clock.every(IMAGE_MS, () => { void animate($).catch(() => undefined) })
  // Last: a name already taken makes the registration fail, and the progress must run anyway
  try {
    await $.command.register({ name: 'progress', description: 'Progress of the orchestre plan: what waits for you, the run, the tasks, the log', argumentHint: '[plans/<name> | auto | demo | sound] [text]', immediate: true })
  } catch (err) {
    toast($, `orchestre: /progress could not be added (${err instanceof Error ? err.message : String(err)}). The banner and the notifications stay on.`, { timeoutMs: IMPORTANT_TOAST_MS })
  }
}

// The animations: during an active run, and as long as a piece of news is less than 10 s old, everything is redrawn at each
// frame (spinner, pulsing bar, stopwatches, fading news). A run without news no longer moves: every 30 s.
let lastRedraw = 0
async function animate($: EngineInterface): Promise<void> {
  if (demo) await advanceDemo($)
  const inst = await read($, snapshot)
  if (!inst) return
  const now = await $.clock.now()
  const lively = !!activeRun(inst, now) || !!news(inst, now)
  if (!lively && !(runInProgress(inst) && now - lastRedraw >= SLOW_MS)) return
  lastRedraw = now
  $.ui.invalidate('ui.render')
}

// After /clear, /resume or /branch: the person's choices come back, and progress.json is read again right away
async function restore($: EngineInterface): Promise<void> {
  if (chosenPlan) await update($, followedPlan, () => chosenPlan)
  if (chosenHidden != null) await update($, hidden, () => chosenHidden)
  // The pane already opened by itself: kept in $.state too, so that a reload after /clear does not open it again
  if (autoOpenedHere) await update($, autoOpened, () => true)
  // The last action of the pane, still undoable
  await showLast($)
  await refresh($, true).catch(() => undefined)
  await updateStatus($)
}

// The person's return: their first prompt after AWAY_MS of silence
let lastPrompt: number | null = null
// The openings of the pane: it says at the top what changed since the previous one
let lastOpening: number | null = null
let previousVisit: number | null = null

export const register: Register = (on, options) => {
  userOptions = options
  surfaces.clear()
  on('session.start', async ($, e, next) => {
    surfaces.clear()
    seeSurface(e.surface)
    const r = await next(e)
    if (e.isInteractive || e.surface !== null) await startFollowing($)
    return r
  })

  on('session.attach', async ($, e, next) => {
    seeSurface(e.surface)
    const r = await next(e)
    await startFollowing($)
    return r
  })

  on('classic.SessionStart', { source: ['clear', 'resume', 'fork'] }, async ($, e, next) => {
    const r = await next(e)
    if (started) await restore($)
    return r
  })

  // On returning after a silence, what changed since the last prompt. The prompt goes first, always.
  on('prompt.submit', async ($, e, next) => {
    const r = await next(e)
    // The plan closed in this session (0.16.1): its pane closes at the next prompt, and it is no longer followed
    if (holdPlan) await releaseClosed($)
    const now = await $.clock.now()
    const before = lastPrompt
    lastPrompt = now
    if (before == null || now - before < AWAY_MS) return r
    const inst = await read($, snapshot)
    const l = inst && !inst.demo ? since(inst, before, now) : null
    if (l) toast($, plainText(l), { timeoutMs: IMPORTANT_TOAST_MS })
    return r
  }).catch(($, e, next) => next(e))

  // /progress answers right away, even during a turn: the pane, or the state as text
  on('command.run', { command: 'progress' }, async ($, e) => {
    const words = e.args.trim().split(/\s+/).filter(Boolean)
    if (words.includes('sound')) {
      soundOn = !soundOn
      await $.store.set('sound', soundOn).catch(() => undefined)
      return { text: soundOn ? 'orchestre: sound on when something waits for you (macOS). /progress sound to turn it off.' : 'orchestre: sound off. /progress sound to turn it back on.' }
    }
    if (words.includes('demo')) {
      await startDemo($)
      return { text: `Demo started: the run of a made-up plan, ${DEMO_PLAN} (5 tasks, 2 phases), played in a little over a minute in the banner and the notifications, marked DEMO. /progress opens the pane; /progress auto goes back to the real progress.` }
    }
    const plan = words.find(m => m.startsWith('plans/'))
    if (plan) {
      chosenPlan = plan.replace(/\/+$/, '')
      await update($, followedPlan, () => chosenPlan)
    }
    if (words.includes('auto')) {
      chosenPlan = null
      await update($, followedPlan, () => null)
    }
    if (plan || words.includes('auto')) await quitDemo($)
    await refresh($, true).catch(() => undefined)
    const inst = await read($, snapshot)
    if (!inst) {
      const note = await legacyNote($, chosenPlan)
      // Plans there, but closed (0.16.1): say which one, and how to see it
      if (lastClosed) return { text: `orchestre: no plan in progress in this repository; ${lastClosed} is closed. /progress ${lastClosed} shows it.${note ? `\n${note}` : ''}` }
      return { text: `orchestre: nothing ${NOTHING_TO_FOLLOW}${note ? `\n${note}` : ''}` }
    }
    const elsewhere = chosenPlan ? await notFollowed($, chosenPlan, inst) : ''
    const now = await $.clock.now()
    if (words.includes('text')) return { text: elsewhere + stateText(inst, now, await versionOf($), await lifeOf($, inst), await launchInputOf($, inst), [...surfaces].every(hasKeys)) }
    return { text: elsewhere + ((await openPane($, inst)) ? `Progress of ${inst.plan} opened in the pane.` : stateText(inst, now, await versionOf($), await lifeOf($, inst), await launchInputOf($, inst), [...surfaces].every(hasKeys))) }
  })

  // The banner: during a run, then the end state until it is hidden or a run starts again. The band is shared: what the
  // next mods draw (next) stays below. "⤢ Details" opens the pane, "✕ Hide" hides the end banner: two buttons to click,
  // at the end of the line.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    seeSurface(e.surface)
    const inst = await read($, snapshot)
    if (!inst || !inst.run || e.props.hasSurvey) return next(e)
    const finished = inst.run.status !== 'in-progress'
    if (finished && (await read($, hidden)) === inst.run.number) return next(e)
    const line = banner(inst, await $.clock.now(), e.props.bodyColumns, DETAILS_RESERVE + (finished ? HIDE_RESERVE : 0), true)
    if (!line) return next(e)
    const others = await next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const number = inst.run.number
    return (
      <Box flexDirection="column">
        <Box key="orchestre" flexDirection="row">
          {draw($, e, line, 'banner')}
          <Text>{DETAILS_GAP}</Text>
          <Button key="details" label={DETAILS_LABEL} plain hover={{ scope: 'orchestre-details', color: 'inverseText', backgroundColor: 'claude', bold: true }} onPress={() => openFromBanner($, null)} />
          {finished && <Text>{HIDE_GAP}</Text>}
          {finished && <Button key="hide" label={HIDE_LABEL} plain dimColor onPress={async () => { chosenHidden = number; await update($, hidden, () => number); await updateStatus($) }} />}
        </Box>
        {others}
      </Box>
    )
  })

  // The spinner: the task and step in progress, and the number of tasks running
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const inst = await read($, snapshot)
    const s = inst ? suffix(inst, await $.clock.now()) : null
    return s ? next({ ...e, props: { ...e.props, suffix: s } }) : next(e)
  })

  // The pane: a view in cards, under the header and a blank line (0.13.1: no more keys that scroll to a card; ↑ ↓ and
  // Page Up/Down scroll the pane). The lines of "Your turn" have the keys 1 to 9 of their page: a press shows the detail
  // card, a second press closes it, x too (0.14.0, 0.16.0). The actions are buttons without a key (0.16.0): in the detail
  // card, the action of the item, and for a review or an auto-decision Done, Ticket and Edit text; Undo, the other page,
  // what comes next after a run. l shows the whole log. ← and → stay with Claude Code.
  on('ui.render', { component: 'Pane', requestId: PANE_ID }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    seeSurface(e.surface)
    const inst = await read($, snapshot)
    if (!inst) return <Text dimColor wrap="wrap">{`Nothing ${NOTHING_TO_FOLLOW}`}</Text>
    const now = await $.clock.now()
    const full = await read($, fullLog)
    const chosen = await read($, selected)
    const isEditing = await read($, editing)
    const p = pane(inst, now, e.props.bodyColumns, { animated: true, fullLog: full, since: previousVisit, selected: chosen, page: await read($, page), editing: isEditing, draft, last: await read($, last), unfolded: await read($, unfolded), expanded: chosen != null && (await read($, expandedKey)) === chosen, helpSeen, version: await versionOf($), life: await lifeOf($, inst), launch: await launchInputOf($, inst), keys: hasKeys(e.surface) })
    // The selected item is gone (settled, merged): its detail card closes, and the edit with it
    if (chosen && !p.selection) void update($, selected, () => null).catch(() => undefined)
    if (isEditing && !p.selection) void update($, editing, () => false).catch(() => undefined)
    return (
      <Box flexDirection="column">
        {p.header.map((l, i) => (i < 2 ? <Box key={`header-${i}`} flexDirection="row" justifyContent="center">{draw($, e, l, `header-${i}-l`)}</Box> : draw($, e, l, `header-${i}`)))}
        <Text key="spacer"> </Text>
        {p.cards.map(c => card($, e, c, p.borders))}
      </Box>
    )
  })

  // The receipt of a run (0.28.0), in the row placeReceipt placed: drawn from the state at the end of the run and from
  // usage.json; a row of another plugin, or one the mod cannot draw (its state lost by a reload), passes. Registered in a try:
  // on a Claude Code without placed rows, nothing is drawn (DO7)
  try {
    on('ui.render', { component: 'Placed' }, async ($, e, next) => {
      const n = e.props.plugin === 'orchestre' ? receiptRun(e.props.id) : null
      const inst = n == null ? null : await receiptState($, n)
      const lines = inst && n != null ? receiptLines(inst, n, await usageDoc($, inst), Math.min(RECEIPT_COLUMNS, e.viewport?.columns ?? RECEIPT_COLUMNS), await $.clock.now()) : null
      if (!lines) return next(e)
      const { Box } = $.ui.resolve(e)
      return <Box flexDirection="column">{lines.map((l: Line, i: number) => draw($, e, l, `receipt-${n}-${i}`))}</Box>
    })
  } catch { /* no placed rows on this engine: no receipt */ }

  // The token counter (0.27.0). Each hook is registered in a try, and lets the event pass unchanged: on a Claude Code
  // without these events, or where one fails, the mod stays as in 0.26.0 (DO7). The tie of an agent to its task and its
  // step comes from the `progress.mjs step` command of its prompt (turn.start) or of the first of its Bash calls that carries
  // one (tool.call), else from the opening words of its prompt (the isolated worker, the challenger); the agents that stay
  // untied are listed at the head of hooks/usage-model.mjs.
  try {
    on('turn.step', async function* ($, e, next) {
      const r = yield* next(e)
      await noteActivity($, e.agentId)
      if (r?.usage) void tally($, e.agentId ?? null, e.model, r.usage, e.effort).catch(() => undefined)
      return r
    })
  } catch { /* no turn.step on this engine: nothing is counted */ }
  // The type and the parent of each agent (1.1.0), a workflow's included, which $.agent.list() does not name
  try {
    on('agent.spawn', async ($, e, next) => {
      const r = await next(e)
      noteWho(counter, r?.agentId, { role: e.subagentType, parent: e.parentAgentId })
      return r
    })
  } catch { /* no agent.spawn on this engine: no role, no parent */ }
  turnStarts = turnEnds = false
  try {
    on('turn.start', async ($, e, next) => {
      if (e.agentId) noteTie(counter, e.agentId, e.text, true)
      // The launch card (0.28.0): a turn of the main conversation holds [ ▶ Run phase N ] until its turn.complete
      else if (turnsFollowed()) await update($, pilotTurn, () => true)
      await noteActivity($, e.agentId)
      return next(e)
    }).catch(($, e, next) => next(e))
    turnStarts = true
  } catch { /* no turn.start: the tie comes from tool.call alone, and the launch card stays as in V17 */ }
  // The real-time guard (V28, Q5): during a run, a Bash call of an agent (agentId) that pushes or merges a pull request is
  // refused, with what to do instead (hooks/guard-model.mjs); the main conversation and the calls outside a run pass. It
  // refuses, it never rewrites. A guard in error lets the call through: the deny rules of the settings stay the guard (DO7).
  // Registered before the other tool.call hooks of the mod, which run beneath it: its .catch answers for its own failure
  try {
    on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
      const command = (e as { command?: unknown }).command, said = e.agentId ? refusal(command) : null
      if (said && (await duringRun($))) return { deny: said }
      // The real data the plan declares (1.1.0): its configuration is only read during a run
      const inst = e.agentId ? await runningPlan($) : null
      const data = inst ? dataRefusal(command, await realDataOf($, inst)) : null
      if (data) return { deny: data }
      return next(e)
    }).catch(($, e, next) => next(e))
  } catch { /* no tool.call on this engine: the deny rules of the settings alone */ }
  try {
    on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
      if (e.agentId) noteTie(counter, e.agentId, (e as { command?: unknown }).command)
      return next(e)
    }).catch(($, e, next) => next(e))
  } catch { /* no tie from the calls */ }
  // The sign of life (0.27.0): an agent's call of any tool, at its start and at its end, is a sign that it works
  try {
    on('tool.call', async ($, e, next) => {
      await noteActivity($, e.agentId)
      // A call started and not ended is a command that may run long: its silence is `command-running`, not `no-activity`
      begin(activity, e.agentId)
      try {
        return await next(e)
      } finally {
        finish(activity, e.agentId)
        await noteActivity($, e.agentId)
      }
    }).catch(($, e, next) => next(e))
  } catch { /* no sign of life from the calls: without another event, the task shows no sign, as in 0.26.0 */ }
  try {
    on('turn.complete', async ($, e, next) => {
      // Answered or aborted (isAborted), the turn is over: the launch card gives [ ▶ Run phase N ] back
      try {
        const r = await next(e)
        if (e.agentId === undefined && counter.pending.length) void pour($)
        return r
      } finally {
        if (e.agentId === undefined) void turnEnded($).catch(() => undefined)
      }
    }).catch(($, e, next) => next(e))
    turnEnds = true
  } catch { /* no end of turn: the batches of every 30 s alone, and the launch card stays as in V17 */ }
}

// ─── Token counter (0.27.0) ───────────────────────────────────────────────────────────────────────────────────────
// Summed in memory (a reload of the module loses at most the last 30 s), poured through scripts/usage.mjs. A write that
// fails or that usage.mjs refuses is not tried again: the measures are an estimate, never worth a loop of writes.
const counter = newCounter()
let pourTimer: ReturnType<EngineInterface['clock']['after']> | null = null
let pouring: Promise<void> = Promise.resolve()

async function tally($: EngineInterface, agentId: string | null, model: string, usage: object, effort?: string | number): Promise<void> {
  noteWho(counter, agentId, { effort })
  if (!count(counter, { t: await $.clock.now(), agentId, model, usage })) return
  // One write at most every 30 s: the first request after a write arms the next one
  pourTimer ??= $.clock.after(WRITE_MS, () => { pourTimer = null; void pour($) })
}

// One write at a time (the timer and the end of a turn can meet)
function pour($: EngineInterface): Promise<void> {
  pouring = pouring.then(() => pourNow($)).catch(() => undefined)
  return pouring
}

async function pourNow($: EngineInterface): Promise<void> {
  if (!counter.pending.length) return
  const inst = await tokensPlan($)
  const records = batches(counter, inst?.runs ?? [], await $.clock.now())
  // Requests of an agent whose run has not started yet: looked at again in 30 s
  if (counter.pending.length) pourTimer ??= $.clock.after(WRITE_MS, () => { pourTimer = null; void pour($) })
  if (!inst || !records.length) return
  const base = await repoRoot($), bin = await findNode($)
  if (!base || !bin) return
  const c = usageCommand(bin, $.plugin.root, inst.dir || `plans/${inst.plan}`, records)
  await $.process.run(c.argv, { cwd: base, stdin: c.stdin, timeoutMs: 60000 }).catch(() => null)
}

// The plan whose runs the tokens go to: the one followed. A session that draws nothing (no startFollowing, a pilot in the
// background) reads it here, without notifying anything
async function tokensPlan($: EngineInterface): Promise<Snapshot | null> {
  const inst = await read($, snapshot)
  if (inst) return inst.demo ? null : inst
  if (started) return null
  return planOnDisk($)
}

// The plan the mod would follow, read from its progress.json now
async function planOnDisk($: EngineInterface): Promise<Snapshot | null> {
  const base = await repoRoot($)
  const plan = base ? await findPlan($, base) : null
  const doc = plan ? await readJson($, `${base}/${plan}/progress.json`) : null
  return doc && FORMATS.includes(formatOf(doc) ?? '') ? normalize(doc, null) : null
}

// A run of the plan is in progress, for the real-time guard (V28): the plan shown when its run is in progress, else the
// progress.json of the plan read now (a session that draws nothing, a pilot in the background, the demo shown, a plan just
// started); the demo is never a run
async function runningPlan($: EngineInterface): Promise<Snapshot | null> {
  const shown = await read($, snapshot)
  if (shown && !shown.demo && runInProgress(shown)) return shown
  const inst = await planOnDisk($)
  return inst && runInProgress(inst) ? inst : null
}
async function duringRun($: EngineInterface): Promise<boolean> {
  return !!(await runningPlan($))
}

// `real_data` of the plan's orchestre.config.json (1.1.0): the names the guard refuses in a command, read again only when the
// file changes; absent or unreadable: none
let dataSeen: { file: string; mtime: number; names: unknown } | null = null
async function realDataOf($: EngineInterface, inst: Snapshot): Promise<unknown> {
  const base = await repoRoot($)
  const file = base ? `${base}/${inst.dir || `plans/${inst.plan}`}/orchestre.config.json` : null
  const st = file ? await $.fs.stat(file).catch(() => null) : null
  if (!file || !st) return null
  if (!dataSeen || dataSeen.file !== file || dataSeen.mtime !== st.mtimeMs) dataSeen = { file, mtime: st.mtimeMs, names: ((await readJson($, file)) as { real_data?: unknown } | null)?.real_data }
  return dataSeen.names
}

// ─── Sign of life (0.27.0) ──────────────────────────────────────────────────────────────────────────────────────────
// When each agent last did something (turn.start, turn.step, tool.call, hooks above), and which task it works for (the tie of
// the token counter): the pane shows "quiet 4 min" or "silent 12 min" at the end of a task line (view-model.mjs signOf). Every
// WATCH_MS, a look (hooks/silence-model.mjs reconcile): a task whose agents did nothing for QUIET_MS is a silence, notified
// once (cause no-activity or command-running), and poured into the measures file when it starts and when it ends. A limit
// of the plan reached ($.session.usage(), asked in a try: absent on an older Claude Code) is the cause when the run waits
// for it: no alert then.
// Without these events, or before one has tied an agent to the task, the task shows no sign, as in 0.26.0 (DO7).
const WATCH_MS = 30000
const activity = newActivity()
const openSilences: Record<string, OpenSilence> = {}
let limit: Limit | null = null
let watching = false

async function noteActivity($: EngineInterface, agentId: string | undefined): Promise<void> {
  if (!agentId) return
  try {
    touch(activity, agentId, await $.clock.now())
    armWatch($)
  } catch { /* no clock, no sign: the fallback stands */ }
}

// Armed once, by the first sign of an agent or by the pane's start: a pilot in the background has no pane and still watches
function armWatch($: EngineInterface): void {
  if (watching) return
  watching = true
  $.clock.every(WATCH_MS, () => { void watch($).catch(() => undefined) })
}

// What the pane draws: the last activity of each task, the limit reached, and the measures (the cost line and the tokens of the
// summary): plans/<name>/usage.json read like progress.json (unreadable: absent), and what $.session.usage() answered
async function lifeOf($: EngineInterface, inst: Snapshot): Promise<Life | null> {
  if (inst.demo) return null
  const found = taskActivity(activity, counter.ties, inst.run?.start ?? null)
  return { activity: Object.fromEntries(Object.entries(found).map(([task, a]) => [task, a.at])), limit, measures: await measuresOf($, inst) }
}

// The session's own measures (context, limits), asked at most every WATCH_MS and only during a run; null where
// $.session.usage() is absent or answers nothing (an older Claude Code: the cost line then shows what usage.json holds)
let sessionAt = 0
let sessionSeen: unknown = null
async function sessionOf($: EngineInterface, inst: Snapshot): Promise<unknown> {
  const now = await $.clock.now()
  if (!runInProgress(inst) || !activeRun(inst, now)) return null
  if (now - sessionAt >= WATCH_MS) { sessionAt = now; sessionSeen = await usageOf($) }
  return sessionSeen
}

// plans/<name>/usage.json as parsed, read like progress.json: null when absent or unreadable
async function usageDoc($: EngineInterface, inst: Snapshot): Promise<unknown> {
  const base = await repoRoot($)
  return base ? await readJson($, `${base}/${inst.dir || `plans/${inst.plan}`}/usage.json`) : null
}

async function measuresOf($: EngineInterface, inst: Snapshot): Promise<Life['measures']> {
  try {
    const usage = await usageDoc($, inst)
    return { usage, session: await sessionOf($, inst) }
  } catch {
    return null
  }
}

async function usageOf($: EngineInterface): Promise<unknown> {
  try { return await $.session.usage() } catch { return null }
}

async function watch($: EngineInterface): Promise<void> {
  const inst = await tokensPlan($)
  const now = await $.clock.now()
  const run = inst ? runInProgress(inst) : null
  const live = !!inst && !!run && !!activeRun(inst, now)
  const seen = live ? await usageOf($) : null
  if (live) { sessionAt = now; sessionSeen = seen }
  limit = live ? limitOf(seen) : null
  const tasks = live && inst ? inst.tasks.filter(t => t.step && t.status !== 'merged').map(t => ({ id: t.id, step: t.step })) : []
  const { records, alerts } = reconcile(openSilences, { run: run?.number ?? 0, tasks, activity: taskActivity(activity, counter.ties, run?.start ?? null), now, limited: !!limit })
  if (alerts.length) notify($, alerts.map(a => `◌ ${a.task} is silent: no activity for ${a.minutes} min${a.step ? ` (${a.step})` : ''}. /progress shows where.`))
  if (!inst || !records.length) return
  await pourRecords($, inst, records)
}

// Records of the measures file that the mod writes besides the token batches (the silences, the receipt): through the same
// queue as the tokens, one write at a time
function pourRecords($: EngineInterface, inst: Snapshot, records: object[]): Promise<void> {
  pouring = pouring.then(async () => {
    const base = await repoRoot($), bin = await findNode($)
    if (!base || !bin) return
    const c = usageCommand(bin, $.plugin.root, inst.dir || `plans/${inst.plan}`, records)
    await $.process.run(c.argv, { cwd: base, stdin: c.stdin, timeoutMs: 60000 }).catch(() => null)
  }).catch(() => undefined)
  return pouring
}

// ─── Receipt of a run (0.28.0) ──────────────────────────────────────────────────────────────────────────────────────
// When the session that ran a run's agents sees that run end in progress.json, the mod places one row at the end of the
// conversation. That session is the one where an agent tied to a task of the plan (counter.ties: its `progress.mjs step`
// command, or the opening words of its prompt) was active since the run started: the pilot's. A session that only follows
// the plan places nothing, even when a subagent of its own works during the run, since nothing ties it to a task (V21F). A
// session that draws nothing (a pilot started with `claude --bg`) never starts following the plan (startFollowing), so the
// reread of progress.json that places the receipt (refresh) never runs there. The row is placed with $.ui.place and drawn by view-model.mjs receiptLines;
// the mod records once, through usage.mjs (kind receipt), whether it was placed. The pilot reads that record in the output of its pour of the measures (skills/run/SKILL.md, point 4): placed, its
// summary does not repeat the receipt's figures; otherwise it writes it as before. The clerk writes the run end before the
// workflow returns, but the mod only sees it at its next reread (REREAD_MS) and writes the record through the pourRecords
// queue, a usage.mjs process: nothing orders that record before the pour. It usually lands first; if the pour comes first, it
// prints `receipt: none recorded` and the pilot writes its full summary. The harness notes come with the pour, and a change of
// usage.json draws the row again. Without $.ui.place (it throws), or when it answers isPlaced: false (VS Code at R5), nothing
// shows and the record says why (DO7). Once per run in a session; the state at the run end is kept here, for the drawing.
const RECEIPT_COLUMNS = 100
const receipts = new Map<number, Snapshot>()
let receiptFile: { file: string; mtime: number } | null = null

async function placeReceipt($: EngineInterface, inst: Snapshot): Promise<void> {
  const r = inst.run
  if (inst.demo || !r || receipts.has(r.number) || !receiptEnds.includes(r.status)) return
  if (sessionStart == null || r.end == null || r.end < sessionStart) return
  const since = r.start ?? sessionStart
  const worked = taskActivity(activity, counter.ties, since)
  if (!inst.tasks.some(t => worked[t.id])) return
  receipts.set(r.number, inst)
  let placed = false
  let reason: string | null = null
  try {
    const answer = await $.ui.place({ id: receiptId(r.number) })
    if (answer.isPlaced) placed = true
    else reason = answer.reason || 'not placed'
  } catch (err) {
    reason = `$.ui.place failed or is missing: ${err instanceof Error ? err.message : String(err)}`
  }
  await pourRecords($, inst, [{ kind: 'receipt', run: r.number, placed, reason }])
}

// The state the receipt of run n is drawn from: the one kept at its end, else the plan followed while n is its last run
async function receiptState($: EngineInterface, n: number): Promise<Snapshot | null> {
  const kept = receipts.get(n)
  if (kept) return kept
  const cur = await read($, snapshot)
  return cur && !cur.demo && cur.run?.number === n ? cur : null
}

// usage.json changed since the last look (the pilot's pour, the tokens): the placed receipts are drawn again
async function redrawReceipts($: EngineInterface, file: string): Promise<void> {
  if (!receipts.size) return
  const mtime = (await $.fs.stat(file).catch(() => null))?.mtimeMs ?? 0
  if (receiptFile && receiptFile.file === file && receiptFile.mtime === mtime) return
  receiptFile = { file, mtime }
  try { $.ui.invalidate('ui.render') } catch { /* nothing to draw again on this surface */ }
}

// ─── Launch card (0.28.0) ───────────────────────────────────────────────────────────────────────────────────────────
// What it reads beside progress.json: `default_mode` and `max_parallelism` of the plan's orchestre.config.json (read again
// only when its mtime changes; absent or unreadable: none; the card takes them after the last run), the choice kept in $.state, and whether a
// turn of the main conversation is in progress. Only while no run is in progress: during a run the card offers nothing, and
// nothing is read.
let configSeen: { file: string; mtime: number; config: LaunchInput['config'] } | null = null
async function launchInputOf($: EngineInterface, inst: Snapshot): Promise<LaunchInput | null> {
  if (runInProgress(inst)) return null
  // The demo has no configuration; its buttons still cycle
  if (inst.demo) return { config: null, choice: await read($, launchChoice) }
  try {
    const base = await repoRoot($)
    const file = base ? `${base}/${inst.dir || `plans/${inst.plan}`}/orchestre.config.json` : null
    const st = file ? await $.fs.stat(file).catch(() => null) : null
    if (!file || !st) configSeen = null
    else if (!configSeen || configSeen.file !== file || configSeen.mtime !== st.mtimeMs) configSeen = { file, mtime: st.mtimeMs, config: launchConfig(await readJson($, file)) }
    return { config: configSeen?.config ?? null, choice: await read($, launchChoice), busy: await pilotBusy($) }
  } catch {
    return null
  }
}

// The turns of the main conversation (0.28.0, V21F): followed only when both turn.start and turn.complete are registered.
// With one missing (an older Claude Code, a registration that throws), no turn is ever in progress for the card, and a "sent"
// stays until the next run: the card of V17 (DO7).
let turnStarts = false
let turnEnds = false
const turnsFollowed = () => turnStarts && turnEnds
async function pilotBusy($: EngineInterface): Promise<boolean> {
  return turnsFollowed() && (await read($, pilotTurn)) === true
}

// The end of a turn of the main conversation, answered or aborted. The turn that ran a "sent" /orchestre:run ended: if no new
// run is in progress.json (read again now), the pre-flight stopped without one, so [ ▶ Run phase N ] comes back and the note
// "sent: …" goes. A new run makes the choice of the old one void anyway (launchOf).
async function turnEnded($: EngineInterface): Promise<void> {
  await update($, pilotTurn, () => false)
  if (!turnsFollowed()) return
  const kept = await read($, launchChoice)
  if (!kept || kept.outcome !== 'sent') return
  await refresh($, true).catch(() => undefined)
  const inst = await read($, snapshot)
  if (!inst || inst.demo || runInProgress(inst) || (inst.run?.number ?? null) !== kept.run) return
  await update($, launchChoice, c => (c && c.run === kept.run && c.outcome === 'sent' ? { ...c, outcome: null } : c))
}

// [ ▶ Run phase N ]: the only call of $.command.run in the mod, reached from press() alone, so only by a click on that button
// (D2). It runs /orchestre:run as if typed (R6: $.prompt.submit refuses a text that starts with /). Never during a turn of the
// main conversation (V21F): Claude Code would queue the command and run it once the turn ends, even after the person answered
// the pilot "stop". The card does not offer the button then; a click on a card drawn before the turn started puts the command
// into the prompt, as [ Command in the prompt ] does, and nothing runs. On a Claude Code without turn events, a click during a
// turn is queued, as in V17. Refused (it rejects) or missing (an older Claude Code), the command goes into the prompt, and the
// card says so (DO7). During the demo, a notification says what it would run.
async function launchRun($: EngineInterface, action: Action): Promise<void> {
  const l = action.launch
  if (!l?.args) return
  const inst = await read($, snapshot)
  if (inst?.demo) {
    toast($, `Demo: this button would run "/orchestre:run ${l.args}".`, { timeoutMs: IMPORTANT_TOAST_MS })
    return
  }
  // Already sent after this run (a second click before the card is drawn again): nothing runs twice
  const kept = await read($, launchChoice)
  if (kept && kept.run === l.run && kept.outcome === 'sent') return
  // A turn of the main conversation in progress: the command goes into the prompt, for the person to send
  if (await pilotBusy($)) return act($, action)
  const noted = (outcome: 'sent' | 'failed') => update($, launchChoice, c => ({ ...(c && c.run === l.run ? c : { run: l.run, mode: null, parallelism: null }), outcome }))
  await noted('sent')
  try {
    await $.command.run({ command: 'orchestre:run', args: l.args })
  } catch {
    // Refused, or a Claude Code without $.command.run (the call throws): the command goes into the prompt
    await noted('failed')
    await act($, action)
  }
}

// The mode or the parallelism of the launch card: the next value, kept for the run the card was drawn after
async function launchSet($: EngineInterface, action: Action): Promise<void> {
  const l = action.launch
  if (!l) return
  await update($, launchChoice, c => {
    const kept = c && c.run === l.run ? c : { run: l.run, mode: null, parallelism: null, outcome: null }
    return { ...kept, ...(l.mode ? { mode: l.mode } : {}), ...(l.parallelism ? { parallelism: l.parallelism } : {}) }
  })
}

// A card: border in its color (except below 60 columns, or without a color), title on the left, counter on the right.
// The counter of the log card ("l: all (24)", "l: less") is a button, on the key l where the surface has keys, when there is
// something to show or to hide. The close button of the detail card has the key x on the same terms (0.28.0, hasKeys).
function card($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], c: Card, borders: boolean) {
  const { Box, Button } = $.ui.resolve(e)
  const frame = borders && c.color ? { borderStyle: 'round', borderColor: c.color, paddingX: 1 } : {}
  const logToggle = c.id === 'log' && !!c.meta[0]?.t
  const close = c.id === 'detail'
  const keys = hasKeys(e.surface)
  return (
    <Box key={`card-${c.id}`} flexDirection="column" marginTop={1} {...frame}>
      <Box key={`card-${c.id}-top`} flexDirection="row" justifyContent="space-between">
        {draw($, e, c.title, `card-${c.id}-title`)}
        {close
          ? <Button key="detail-close" label={CLOSE_LABEL} {...(keys ? { hotkey: 'x' } : {})} plain dimColor onPress={() => update($, selected, () => null)} />
          : logToggle
          ? <Button key="log-full" label={(c.meta[0]?.t ?? '').replace(/^l: /, '')} {...(keys ? { hotkey: 'l' } : {})} plain dimColor onPress={() => toggleLog($)} />
          : c.meta.length ? draw($, e, c.meta, `card-${c.id}-meta`) : null}
      </Box>
      {c.lines.map((l, i) => draw($, e, l, `card-${c.id}-${i}`))}
    </Box>
  )
}

// l in the log card: the whole log, or back to its last entries; the pane scrolls to the card
async function toggleLog($: EngineInterface): Promise<void> {
  await update($, fullLog, v => !v)
  scrollTo($, 'log')
}
// Right after the opening, the card may not be drawn yet: a second attempt a little later
function scrollTo($: EngineInterface, id: Section): void {
  const attempt = () => $.ui.scroll({ in: PANE_ID, to: { key: `card-${id}` }, block: 'start' })
  attempt().catch(() => { void $.clock.sleep(250).then(attempt).catch(() => undefined) })
}

// The pane, scrolled to a card if one is named. Opened during the demo, it will close with it. Opened by the mod on its own,
// it does not ask for the keyboard (focus accepts only true: left out).
async function openPane($: EngineInterface, inst: Snapshot, target: Section | null = null, focus = true): Promise<boolean> {
  const options = { id: PANE_ID, title: `Orchestre · ${inst.plan}${inst.demo ? ' (demo)' : ''}`, closeOnEscape: true as const }
  const opened = await $.ui.open(focus ? { ...options, focus: true as const } : options).catch(() => null)
  if (!opened?.isPlaced) return false
  demoPane = inst.demo
  const now = await $.clock.now()
  previousVisit = lastOpening
  lastOpening = now
  if (target) scrollTo($, target)
  return true
}

// A click in the banner: "⤢ Details", "to review", "your turn"
async function openFromBanner($: EngineInterface, target: Section | null): Promise<void> {
  const inst = await read($, snapshot)
  if (inst && !(await openPane($, inst, target))) toast($, 'The pane does not open here: /progress text gives the same state.')
}

// A line of "Your turn" (1 to 9, or a click): a first press shows it in the detail card, a second press on the same line
// closes it (0.16.0; it acted in 0.14.0). The buttons (0.16.0): the action of the item prepares its prompt and closes the
// detail card; Done, Ticket, Edit text, Save and Undo run progress.mjs; the page button shows the other page.
function noteHelpSeen($: EngineInterface): void {
  if (helpSeen) return
  // Hidden only once the store has kept it: without a store (or when it refuses), the note stays shown
  void Promise.resolve().then(() => $.store.set('detailHelp', true)).then(() => { helpSeen = true }, () => undefined)
}

async function press($: EngineInterface, action: Action): Promise<void> {
  if (action.mode === 'select' && action.key) {
    const key = action.key
    draft = null
    await update($, editing, () => false)
    if ((await read($, selected)) === key) { await update($, selected, () => null); return }
    await update($, selected, () => key)
    scrollTo($, 'detail')
    return
  }
  // The help note of the detail card goes once one of its buttons is used (a button of the card carries its item's key)
  if (action.key && action.mode !== 'select' && action.op !== 'more' && action.op !== 'less') noteHelpSeen($)
  switch (action.op) {
    case 'done': case 'ticket': return closeItem($, action)
    case 'doneAll': return closeAll($, action)
    // The folded line of the auto-decisions: each gets its own line, or back to one (the page and the item shown go back to the start)
    case 'unfold': case 'fold':
      await update($, unfolded, () => action.op === 'unfold')
      await update($, page, () => 0)
      await update($, selected, () => null)
      await update($, editing, () => false)
      scrollTo($, 'yourTurn')
      return
    // 0.26.0: [ more ] and [ less ] on the detail card; [ ✎ Edit text ] opens the card unfolded, so that Cancel leaves it whole
    case 'more': case 'less': await update($, expandedKey, () => action.op === 'more' ? (action.key ?? null) : null); return
    case 'edit': draft = action.ref?.shown ?? null; await update($, expandedKey, () => action.key ?? null); await update($, editing, () => true); return
    // An issue (0.21.0): an option, all the recommended ones, the text field of Other…, Decide later; a manual action done
    case 'rule': return action.issue && action.option ? recordRulings($, [{ issue: action.issue, option: action.option }], false) : undefined
    case 'acceptAll': return recordRulings($, action.rulings ?? [], true)
    case 'other': draft = ''; await update($, editing, () => true); return
    case 'release': return releaseIssue($, action)
    case 'did': return noteDone($, action)
    case 'save': return saveEdit($, draft ?? action.ref?.shown ?? '')
    case 'cancel': draft = null; await update($, editing, () => false); return
    case 'undo': return undoLast($)
    case 'closePlan': return closePlan($)
    case 'reopenPlan': return reopenPlan($)
    // The launch card (0.28.0): the mode and the parallelism cycle; [ ▶ Run phase N ] runs /orchestre:run
    case 'setMode': case 'setParallelism': return launchSet($, action)
    case 'launch': return launchRun($, action)
    case 'page': {
      const to = action.page ?? 0
      await update($, page, () => to)
      await update($, selected, () => null)
      await update($, editing, () => false)
      scrollTo($, 'yourTurn')
      return
    }
  }
  if (action.key) await update($, selected, () => null)
  await act($, action)
}

// ─── Writes through progress.mjs (0.16.0) ─────────────────────────────────────────────────────────────────────────
// The node that runs progress.mjs: the one of the PATH, otherwise the usual places of Homebrew and of the installer (an app
// started from the Dock does not always have the PATH of the terminal). Kept once found.
const NODES = ['node', '/opt/homebrew/bin/node', '/usr/local/bin/node']
let nodeBin: string | null = null
async function findNode($: EngineInterface): Promise<string | null> {
  if (nodeBin) return nodeBin
  for (const bin of NODES) {
    const r = await $.process.run([bin, '--version'], { timeoutMs: 10000 }).catch(() => null)
    if (r && r.exitCode === 0 && /^v\d+/.test(r.stdout.trim())) { nodeBin = bin; return bin }
  }
  return null
}

// One write of progress.mjs on the plan followed, its object on standard input, from the root of the repository. null:
// no node found; otherwise whether it was done, and its line (its refusal when it refuses)
async function runProgress($: EngineInterface, verb: 'ack' | 'ticket' | 'reopen' | 'relabel' | 'close-plan' | 'reopen-plan' | 'rule' | 'unrule' | 'release' | 'did' | 'undid', payload: object): Promise<{ ok: boolean; out: string } | null> {
  const inst = await read($, snapshot), base = await repoRoot($)
  if (!inst || !base) return { ok: false, out: 'no plan followed in this repository' }
  const bin = await findNode($)
  if (!bin) return null
  const r = await $.process.run([bin, `${$.plugin.root}/scripts/progress.mjs`, verb, inst.dir || `plans/${inst.plan}`], { cwd: base, stdin: JSON.stringify(payload), timeoutMs: 60000 })
    .catch((err: unknown) => ({ exitCode: 1, stdout: '', stderr: `progress.mjs did not finish (${err instanceof Error ? err.message : String(err)})` }))
  const out = (r.exitCode === 0 ? r.stdout : r.stderr || r.stdout).trim().split('\n')[0] ?? ''
  return { ok: r.exitCode === 0, out }
}

// What Undo cancels, the last first: kept here, so that /clear does not lose it; the plan it was done on. 0.21.0: a ruling
// (rulings, bulk) or a prerequisite noted done (did), whose line and Undo follow the plan (view-model.mjs lastLine)
type Done = { plan: string; op: 'done' | 'ticket' | 'edit' | 'rule' | 'did'; ref?: ItemRef; items?: { kind: string; task: string | null; text: string }[]; prev: string | null; text: string; texts: string[]; rulings?: { issue: string; option: string | null }[]; bulk?: boolean; did?: { prerequisite: string; day: string } }
let undoStack: Done[] = []
// The text typed in the field of the detail card, so far
let draft: string | null = null
const NODE_MISSING = 'orchestre: Claude Code did not find node to run progress.mjs (see docs/reference.md, "The buttons of Your turn").'
const whoOf = (ref: ItemRef) => `${ref.task ?? 'source plan'} · ${ref.kind === 'review' ? 'review' : 'auto-decision'}`

async function showLast($: EngineInterface): Promise<void> {
  const u = undoStack[undoStack.length - 1]
  const value: LastAction | null = u ? { text: u.text, kind: u.op, ...(u.rulings ? { rulings: u.rulings } : {}), ...(u.bulk ? { bulk: true } : {}), ...(u.did ? { did: u.did } : {}) } : null
  await update($, last, () => value)
}

// After a write: the detail card closes, progress.json is read again, a notification says what was done
async function written($: EngineInterface, entry: Done | null, message: string): Promise<void> {
  if (entry) undoStack.push(entry)
  await showLast($)
  await refresh($, true).catch(() => undefined)
  toast($, message)
}

// Done or Ticket: progress.mjs ack or ticket. Without node, the /orchestre:done that does the same goes into the prompt.
async function closeItem($: EngineInterface, action: Action): Promise<void> {
  const inst = await read($, snapshot), ref = action.ref
  if (!inst || !ref) return
  if (inst.demo) { toast($, `Demo: nothing is written. In a real plan, this button would ${action.help}: ${cut(ref.shown, 60)}.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  // D5 shows duplicate reviews as one item: every review it stands for is closed, each with its own original text
  const verb = action.op === 'done' ? 'ack' : 'ticket', closed: string[] = []
  let r: { ok: boolean; out: string } | null = null, already = true
  for (const text of mergedTexts(inst, ref)) {
    r = await runProgress($, verb, { kind: ref.kind, task: ref.task, text })
    if (!r?.ok) break
    if (!/ already /.test(r.out)) { already = false; closed.push(text) }
  }
  if (closed.length && (!r || !r.ok)) undoStack.push({ plan: inst.plan, op: action.op === 'done' ? 'done' : 'ticket', ref, prev: null, text: `${whoOf(ref)} ${action.op === 'done' ? 'done' : 'moved to tickets'}`, texts: closed })
  if (closed.length && (!r || !r.ok)) await showLast($)
  if (!r) {
    if (action.prompt) await $.prompt.fill({ text: action.prompt, mode: 'append' }).catch(() => undefined)
    toast($, `${NODE_MISSING}${action.prompt ? ' /orchestre:done is in the prompt instead: send it.' : ''}`, { timeoutMs: IMPORTANT_TOAST_MS })
    return
  }
  if (!r.ok) { toast($, `orchestre: ${r.out.replace(/^progress: /, '')}`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  await update($, selected, () => null)
  await update($, editing, () => false)
  // Already closed elsewhere (/orchestre:done, another session): nothing to undo
  if (already) return written($, null, r.out.replace(/^progress: /, ''))
  const text = `${whoOf(ref)} ${action.op === 'done' ? 'done' : 'moved to tickets'}`
  return written($, { plan: inst.plan, op: action.op === 'done' ? 'done' : 'ticket', ref, prev: null, text, texts: closed }, text)
}

// [ ✓ All done ] on the folded line: one progress.mjs ack with the whole list, checked whole before any change; the last line
// says it, with Undo (one progress.mjs reopen with the same list). progress.json is read again first: an auto-decision closed
// elsewhere since the pane was drawn (/orchestre:done) is left out, so that Undo reopens only what this press closed
async function closeAll($: EngineInterface, action: Action): Promise<void> {
  const shown = await read($, snapshot), refs = action.refs ?? []
  if (!shown || !refs.length) return
  if (shown.demo) return demoToast($, `marks the ${refs.length} auto-decisions done; Undo brings them back`)
  await refresh($, true).catch(() => undefined)
  const inst = (await read($, snapshot)) ?? shown
  const open = inst.plan === shown.plan ? inst.decisions : shown.decisions
  const items = refs.filter(r => open.some(d => (d.task || null) === (r.task || null) && d.title === r.text)).map(r => ({ kind: r.kind, task: r.task, text: r.text }))
  if (!items.length) return written($, null, `The ${refs.length} auto-decisions were already closed: nothing to do.`)
  const r = await runProgress($, 'ack', { items })
  if (!r) { toast($, `${NODE_MISSING} Nothing is closed.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) return refused($, r.out)
  const out = r.out.replace(/^progress: /, '')
  // Every one was already closed elsewhere: nothing to undo
  if (/^0 done/.test(out)) return written($, null, out)
  const text = `${items.length} auto-decision${items.length > 1 ? 's' : ''} done`
  return written($, { plan: inst.plan, op: 'done', items, prev: null, text, texts: [] }, out)
}

// Save (or Enter in the field): progress.mjs relabel; the text the item had before goes to Undo
async function saveEdit($: EngineInterface, value: string): Promise<void> {
  const inst = await read($, snapshot), key = await read($, selected)
  const it = inst && key ? yourTurnItems(inst, await $.clock.now()).items.find(x => x.key === key) : null
  draft = null
  await update($, editing, () => false)
  const ref = it?.ref, label = value.replace(/\s+/g, ' ').trim()
  // The field of [ Other… ] on an issue (0.21.0): the text is a free ruling, recorded by progress.mjs rule
  if (it?.issue && !ref) return label && it.issue.id ? recordRulings($, [{ issue: it.issue.id, text: label }], false) : undefined
  if (!inst || !ref || !label || label === ref.shown) return
  if (inst.demo) { toast($, 'Demo: nothing is written. In a real plan, the new text would replace this one in the pane and the PR draft.', { timeoutMs: IMPORTANT_TOAST_MS }); return }
  const r = await runProgress($, 'relabel', { kind: ref.kind, task: ref.task, text: ref.text, label })
  if (!r) { toast($, `${NODE_MISSING} The text is unchanged.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) { toast($, `orchestre: ${r.out.replace(/^progress: /, '')}`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  const text = `${whoOf(ref)}: text changed`
  return written($, { plan: inst.plan, op: 'edit', ref, prev: ref.edited ? ref.shown : null, text, texts: [ref.text] }, text)
}

// ─── Answering an issue, a manual action done (0.21.0) ─────────────────────────────────────────────────────────────
const demoToast = ($: EngineInterface, what: string) => toast($, `Demo: nothing is written. In a real plan, this button ${what}.`, { timeoutMs: IMPORTANT_TOAST_MS })
const refused = ($: EngineInterface, out: string) => toast($, `orchestre: ${out.replace(/^progress: /, '')}`, { timeoutMs: IMPORTANT_TOAST_MS })

// An option, a free text (Other…) or every recommended option (Accept the N recommended): progress.mjs rule, one write. The
// issues leave "Your turn" (pendingRulings), the detail card closes, the last line says it recorded, with Undo (unrule)
type Answer = { issue: string; option?: string; text?: string }
async function recordRulings($: EngineInterface, answers: Answer[], bulk: boolean): Promise<void> {
  const inst = await read($, snapshot), first = answers[0]
  if (!inst || !first) return
  if (inst.demo) return demoToast($, 'records your answer; apply reports it into the plan before the next task starts')
  const r = await runProgress($, 'rule', bulk ? { items: answers } : first)
  if (!r) { toast($, `${NODE_MISSING} Nothing is recorded.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) return refused($, r.out)
  await update($, selected, () => null)
  await update($, editing, () => false)
  const rulings = answers.map(a => ({ issue: a.issue, option: a.option ?? null }))
  const text = bulk ? `${answers.length} recommended options recorded` : `${first.issue} · ${first.option ? `option ${first.option}` : 'free answer'} recorded`
  return written($, { plan: inst.plan, op: 'rule', prev: null, text, texts: [], rulings, ...(bulk ? { bulk: true } : {}) }, r.out.replace(/^progress: /, ''))
}

// [ Decide later ]: progress.mjs release; the tasks the issue holds start without its ruling, the issue stays open
async function releaseIssue($: EngineInterface, action: Action): Promise<void> {
  const inst = await read($, snapshot)
  if (!inst || !action.issue) return
  if (inst.demo) return demoToast($, 'lets the tasks it holds start without its ruling; the issue stays open')
  const r = await runProgress($, 'release', { issue: action.issue })
  if (!r) { toast($, `${NODE_MISSING} The tasks still wait.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) return refused($, r.out)
  await update($, selected, () => null)
  return written($, null, r.out.replace(/^progress: /, ''))
}

// [ ✓ I did it ]: progress.mjs did; apply writes it into PREREQUISITES.md. The last line gives the day it was noted, with
// Undo (undid) until apply has written it
async function noteDone($: EngineInterface, action: Action): Promise<void> {
  const inst = await read($, snapshot), id = action.prerequisite
  if (!inst || !id) return
  if (inst.demo) return demoToast($, 'notes it done; PREREQUISITES.md follows at the next apply')
  const r = await runProgress($, 'did', { prerequisite: id })
  if (!r) { toast($, `${NODE_MISSING} Nothing is noted.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) return refused($, r.out)
  await update($, selected, () => null)
  await refresh($, true).catch(() => undefined)
  const day = (await read($, snapshot))?.pendingDone?.find(x => x.prerequisite === id)?.day ?? new Date(await $.clock.now()).toISOString().slice(0, 10)
  const text = `${id} noted done on ${day}`
  return written($, { plan: inst.plan, op: 'did', prev: null, text, texts: [], did: { prerequisite: id, day } }, text)
}

// [ Close the plan ] (0.16.1): progress.mjs close-plan. The banner and the status line go at once; the pane shows the card of
// the closed plan until the next prompt, then closes; the plan is no longer followed, in this session or the next ones
async function closePlan($: EngineInterface): Promise<void> {
  const inst = await read($, snapshot)
  if (!inst) return
  if (inst.demo) { toast($, 'Demo: nothing is written. In a real plan, this button closes it: nothing shows for it any more, until a run starts on it again.', { timeoutMs: IMPORTANT_TOAST_MS }); return }
  const r = await runProgress($, 'close-plan', {})
  if (!r) { toast($, `${NODE_MISSING} The plan stays open.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) { toast($, `orchestre: ${r.out.replace(/^progress: /, '')}`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  holdPlan = inst.dir || `plans/${inst.plan}`
  await update($, selected, () => null)
  await update($, editing, () => false)
  await refresh($, true).catch(() => undefined)
  await updateStatus($)
  toast($, 'Plan closed: nothing shows for it any more. The pane closes at your next prompt.')
}

// [ Reopen ] in the card of the closed plan: progress.mjs reopen-plan; the plan is followed again
async function reopenPlan($: EngineInterface): Promise<void> {
  const inst = await read($, snapshot)
  if (!inst || inst.demo) return
  const r = await runProgress($, 'reopen-plan', {})
  if (!r) { toast($, `${NODE_MISSING} The plan stays closed.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) { toast($, `orchestre: ${r.out.replace(/^progress: /, '')}`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  holdPlan = null
  await refresh($, true).catch(() => undefined)
  await updateStatus($)
  toast($, 'Plan open again: /progress follows it.')
}

// The next prompt after [ Close the plan ]: the pane closes, the closed plan is no longer followed, even if /progress
// plans/<name> had chosen it
async function releaseClosed($: EngineInterface): Promise<void> {
  const dir = holdPlan
  holdPlan = null
  await $.ui.close({ id: PANE_ID }).catch(() => undefined)
  if (dir && chosenPlan === dir) {
    chosenPlan = null
    await update($, followedPlan, () => null)
  }
  await refresh($, true).catch(() => undefined)
  await updateStatus($)
}

// Undo: the last action of the pane cancelled, by progress.mjs reopen or relabel
async function undoLast($: EngineInterface): Promise<void> {
  const inst = await read($, snapshot), u = undoStack[undoStack.length - 1]
  if (!inst || !u) return
  // Another plan is followed now: what was done on the first one is no longer offered
  if (u.plan !== inst.plan) { undoStack = []; await showLast($); return }
  // A ruling (0.21.0): progress.mjs unrule of those still recorded; once applied, there is nothing to undo
  if (u.op === 'rule' || u.op === 'did') {
    const ids = (u.rulings ?? []).map(x => x.issue).filter(id => (inst.pendingRulings ?? []).some(p => p.issue === id))
    const noted = u.did && (inst.pendingDone ?? []).some(x => x.prerequisite === u.did?.prerequisite) ? u.did.prerequisite : null
    if (u.op === 'rule' ? !ids.length : !noted) { toast($, 'orchestre: already applied, or withdrawn: nothing to undo.'); return }
    const r = u.op === 'rule' ? await runProgress($, 'unrule', u.bulk ? { items: ids.map(issue => ({ issue })) } : { issue: ids[0] }) : await runProgress($, 'undid', { prerequisite: noted })
    if (!r) { toast($, `${NODE_MISSING} Nothing is undone.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
    if (!r.ok) return refused($, r.out)
    undoStack.pop()
    return written($, null, u.op === 'rule' ? `Undone: ${ids.join(', ')} back in "Your turn".` : `Undone: ${noted} is no longer noted done.`)
  }
  // [ ✓ All done ]: one progress.mjs reopen with the same list
  if (u.items) {
    const r = await runProgress($, 'reopen', { items: u.items })
    if (!r) { toast($, `${NODE_MISSING} Nothing is undone.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
    if (!r.ok) return refused($, r.out)
    undoStack.pop()
    return written($, null, `Undone: ${u.items.length} auto-decision${u.items.length > 1 ? 's are' : ' is'} back in "Your turn".`)
  }
  const ref = u.ref
  if (!ref) return
  const payload = { kind: ref.kind, task: ref.task, text: ref.text }
  // A press that closed several merged reviews brings every one of them back
  let r: { ok: boolean; out: string } | null = null
  const left = [...u.texts]
  while (left.length) {
    const text = left[0]
    r = await runProgress($, u.op === 'edit' ? 'relabel' : 'reopen', u.op === 'edit' ? { ...payload, label: u.prev } : { ...payload, text })
    if (!r?.ok) break
    left.shift()
  }
  u.texts = left
  if (!r) { toast($, `${NODE_MISSING} Nothing is undone.`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  if (!r.ok) { toast($, `orchestre: ${r.out.replace(/^progress: /, '')}`, { timeoutMs: IMPORTANT_TOAST_MS }); return }
  undoStack.pop()
  return written($, null, `Undone: ${whoOf(ref)} ${u.op === 'edit' ? (u.prev ? 'has its previous text back' : 'has its original text back') : 'is back in "Your turn"'}.`)
}

// An action of the pane: its text goes into the prompt, after what is already typed there, and nothing is sent. During
// the demo, nothing goes into the prompt: a notification says what the key would do.
async function act($: EngineInterface, action: Action): Promise<void> {
  const inst = await read($, snapshot)
  if (inst?.demo) {
    toast($, `Demo: this button would prepare in the prompt "${cut(action.prompt, 90)}".`, { timeoutMs: IMPORTANT_TOAST_MS })
    return
  }
  const filled = await $.prompt.fill({ text: action.prompt, mode: 'append' })
  toast($, filled.isFilled ? 'In the prompt: read it, complete it, then send it. Nothing was sent.' : 'The prompt did not take the text.')
}

// The keys of the buttons that are not in the detail card
const OP_KEYS: Partial<Record<NonNullable<Action['op']>, string>> = { undo: 'undo', page: 'page', closePlan: 'close-plan', reopenPlan: 'reopen-plan', acceptAll: 'accept-all', doneAll: 'done-all', goOver: 'go-over', unfold: 'unfold', fold: 'fold', setMode: 'launch-mode', setParallelism: 'launch-parallel', launch: 'launch-run' }

// The key (the element's address) of the button of an action: named after its line number (1 to 9) when it has one, whatever the
// surface does with the key itself
function buttonKey(action: Action, itemKey: string, i: number): string {
  return action.op === 'rule' ? `detail-rule-${action.option}` : action.hotkey ? `action-${action.hotkey}` : action.op ? (OP_KEYS[action.op] ?? `detail-${action.op}`) : action.mode === 'select' ? `action-${action.hotkey ?? `${itemKey}-${i}`}` : action.key ? 'detail-act' : `action-next${itemKey.startsWith('card-closed') ? '-closed' : ''}`
}

// A line of pieces: one Text per piece, in a row. On a surface without shortcuts (the VS Code extension, view-model.mjs hasKeys),
// a line of "Your turn" (the folded one too) is one button, pressed wherever on the line a click lands, and no button carries a
// key: nothing reminds of a key that does nothing there (0.28.0). Where the surface is not known, as in 0.27.0.
function draw($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], line: Line, itemKey: string) {
  const { Box, Button, Input, Text } = $.ui.resolve(e)
  if (!line.length) return <Text key={itemKey}> </Text>
  const keys = hasKeys(e.surface)
  const whole = keys ? undefined : line.find(m => m.x?.hotkey && !m.x.bracket)
  if (whole?.x) {
    const action = whole.x
    return (
      <Box key={itemKey} flexDirection="row">
        <Button key={buttonKey(action, itemKey, 0)} label={whole.t} plain onPress={() => press($, action)}>
          {line.map((m, i) => <Text key={`${itemKey}-${i}`} color={m.c} backgroundColor={m.f} bold={m.b} dimColor={m.d} wrap="truncate">{m.t}</Text>)}
        </Button>
      </Box>
    )
  }
  return (
    <Box key={itemKey} flexDirection="row">
      {line.map((m, i) => {
        const target = m.a, action = m.x
        // A mention of the banner leads to a card: a button, an amber badge on hover. An action of the pane: a button, with
        // a key on the lines of "Your turn" (1 to 9), in brackets without a key elsewhere (0.16.0).
        if (target) return <Button key={`goto-${m.k ?? target}`} label={m.t} plain hover={{ scope: `orchestre-${m.k ?? target}`, color: 'inverseText', backgroundColor: 'warning', bold: true }} onPress={() => openFromBanner($, target)} />
        // A text field in its place (0.16.0): what is typed is kept, Enter saves
        if (m.in) return <Input key={m.in.key} value={m.in.value} submitLabel={m.in.submitLabel} autoFocus onInput={(v: string) => { draft = v }} onSubmit={(v: string) => { void saveEdit($, v) }} />
        if (action) {
          // A button in brackets (0.16.0), its label without them; the lines of "Your turn" stay plain, with their key
          const label = action.bracket ? m.t.replace(/^\[ (.*) \]$/, '$1') : m.t
          // A button with a key (the lines of "Your turn", the folded one too) is named after it
          return <Button key={buttonKey(action, itemKey, i)} label={label} {...(action.bracket ? {} : { plain: true })} {...(action.hotkey ? { hotkey: action.hotkey } : {})} onPress={() => press($, action)} />
        }
        return <Text key={`${itemKey}-${i}`} color={m.c} backgroundColor={m.f} bold={m.b} dimColor={m.d} wrap="truncate">{m.t}</Text>
      })}
    </Box>
  )
}
