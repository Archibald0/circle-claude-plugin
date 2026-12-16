// The sign of life of the orchestre mod (0.27.0): when each agent of a run last did something (a turn.start, a turn.step or
// a tool.call), which task that agent works for, and so which task has been quiet for too long. Pure functions, without $: hooks/
// register.tsx calls them, tests/mod-progress.test.mjs tests them. The tie of an agent to its task is the one the token
// counter keeps (hooks/usage-model.mjs, `ties`): no event names an agent's task (trial R2 of plan v1).
//
// A silence is a task in progress whose agents did nothing for QUIET_MS (decision Q3). It is poured into the measures file
// (plans/<name>/usage.json, kind silence, through scripts/usage.mjs) when it starts, and again when it ends. Its cause is
// `usage-limit` when $.session.usage() says that a limit of the plan is reached (the run then waits, nobody is silent),
// `command-running` when an agent of the task has a tool call started and not ended (a long command: it makes no event until
// it ends, so it looks like a silence; the measure that settles a verification timeout must tell it apart; a Bash call ends
// at its timeout, 10 minutes at most unless BASH_MAX_TIMEOUT_MS raises it, so only a call still open QUIET_MS after the
// agent's last activity counts), and
// `no-activity` otherwise. The last two are notified, once.
import { QUIET_MS } from './view-model.mjs'

export const newActivity = () => ({ at: /** @type {Record<string, number>} */ ({}), busy: /** @type {Record<string, number>} */ ({}) })

/** An agent started a tool call. @param {{ busy?: Record<string, number> }} act @param {string | null | undefined} agentId */
export function begin(act, agentId) {
  if (!agentId) return
  act.busy ??= {}
  act.busy[agentId] = (act.busy[agentId] ?? 0) + 1
}

/** An agent's tool call ended (or failed). @param {{ busy?: Record<string, number> }} act @param {string | null | undefined} agentId */
export function finish(act, agentId) {
  if (!agentId || !act.busy?.[agentId]) return
  if (--act.busy[agentId] <= 0) delete act.busy[agentId]
}

/** An agent did something at `t`. @param {{ at: Record<string, number> }} act @param {string | null | undefined} agentId @param {number} t */
export function touch(act, agentId, t) {
  if (agentId && !(act.at[agentId] >= t)) act.at[agentId] = t
}

/**
 * The last activity of each task: the latest of its agents' (those the counter tied to it), ignoring what is older than
 * `since` (the start of the run: an agent of an earlier run tied to the same task says nothing about this one).
 * `busy: true` when an agent of the task has a call started and not ended.
 * @param {{ at: Record<string, number>, busy?: Record<string, number> }} act @param {Record<string, { task: string, step: string }>} ties @param {number | null} since
 * @returns {Record<string, { at: number, agent: string, busy?: true }>}
 */
export function taskActivity(act, ties, since) {
  /** @type {Record<string, { at: number, agent: string, busy?: true }>} */
  const out = {}
  for (const [agent, at] of Object.entries(act.at)) {
    const tie = ties[agent]
    if (!tie || (since != null && at < since)) continue
    const k = out[tie.task]
    if (!k || at > k.at) out[tie.task] = { at, agent }
  }
  for (const [agent, n] of Object.entries(act.busy ?? {})) {
    const tie = ties[agent], k = tie && out[tie.task]
    if (k && n > 0 && (act.at[agent] ?? 0) >= (since ?? 0)) k.busy = true
  }
  return out
}

/**
 * The limit of the plan that $.session.usage() says is reached (percentUsed of 100 or more), or null. The one that resets
 * last if two are. `resetsAt` in ms, null when it is not given or not a date.
 * @param {unknown} usage @returns {{ kind: string, percentUsed: number, resetsAt: number | null } | null}
 */
export function limitOf(usage) {
  const list = usage && typeof usage === 'object' ? /** @type {{ rateLimits?: unknown }} */ (usage).rateLimits : null
  if (!Array.isArray(list)) return null
  /** @type {{ kind: string, percentUsed: number, resetsAt: number | null } | null} */
  let found = null
  for (const l of list) {
    if (!l || typeof l !== 'object' || !(l.percentUsed >= 100)) continue
    const at = typeof l.resetsAt === 'number' ? (l.resetsAt < 1e12 ? l.resetsAt * 1000 : l.resetsAt) : typeof l.resetsAt === 'string' ? Date.parse(l.resetsAt) : NaN
    const x = { kind: typeof l.kind === 'string' ? l.kind : 'limit', percentUsed: l.percentUsed, resetsAt: Number.isNaN(at) ? null : at }
    if (!found || (x.resetsAt ?? 0) > (found.resetsAt ?? 0)) found = x
  }
  return found
}

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString()

/**
 * What changed in the silences between two looks. `open` is the memory of the silences seen (by task), changed in place.
 * Returns the records to pour (kind silence: a silence that starts or changes its cause, a silence that ends) and the tasks
 * to notify (a silence of cause `no-activity` or `command-running`, once: at its start, or when a limit that explained it has reset and it goes on).
 * @param {Record<string, { run: number, from: number, step: string | null, agent: string | null, cause: string, alerted: boolean }>} open
 * @param {{ run: number, tasks: { id: string, step: string | null }[], activity: Record<string, { at: number, agent: string, busy?: boolean }>, now: number, limited: boolean }} look
 * @returns {{ records: object[], alerts: { task: string, step: string | null, minutes: number }[] }}
 */
export function reconcile(open, { run, tasks, activity, now, limited }) {
  /** @type {object[]} */
  const records = []
  /** @type {{ task: string, step: string | null, minutes: number }[]} */
  const alerts = []
  /** @param {{ busy?: boolean } | undefined} a */
  const causeOf = a => (limited ? 'usage-limit' : a?.busy ? 'command-running' : 'no-activity')
  /** @param {string} task @param {number | null} to */
  const end = (task, to) => {
    const o = open[task]
    if (!o) return
    records.push({ kind: 'silence', run: o.run, task, step: o.step, agent: o.agent, from: iso(o.from), to: to == null ? null : iso(to), cause: o.cause })
    delete open[task]
  }
  const live = new Set(tasks.map(t => t.id))
  // A task that left (merged, blocked, the run ended), or whose agent did something since: its silence ended
  for (const task of Object.keys(open)) {
    const o = /** @type {NonNullable<typeof open[string]>} */ (open[task])
    if (o.run !== run || !live.has(task)) end(task, now)
    else if ((activity[task]?.at ?? o.from) > o.from) end(task, /** @type {{ at: number }} */ (activity[task]).at)
  }
  for (const t of tasks) {
    const a = activity[t.id]
    if (!a || now - a.at < QUIET_MS) continue
    const o = open[t.id], cause = causeOf(a)
    if (!o) {
      open[t.id] = { run, from: a.at, step: t.step, agent: a.agent, cause, alerted: cause !== 'usage-limit' }
      records.push({ kind: 'silence', run, task: t.id, step: t.step, agent: a.agent, from: iso(a.at), to: null, cause })
      if (cause !== 'usage-limit') alerts.push({ task: t.id, step: t.step, minutes: Math.floor((now - a.at) / 60000) })
    } else if (o.cause !== cause) {
      o.cause = cause
      if (cause !== 'usage-limit' && !o.alerted) { o.alerted = true; alerts.push({ task: t.id, step: o.step, minutes: Math.floor((now - o.from) / 60000) }) }
      records.push({ kind: 'silence', run, task: t.id, step: o.step, agent: o.agent, from: iso(o.from), to: null, cause })
    }
  }
  return { records, alerts }
}
