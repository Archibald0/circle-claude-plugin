// The token counter of the orchestre mod (0.27.0): what the turn.step events of the pilot session say each request cost,
// added up in memory, then poured in batches into plans/<name>/usage.json through scripts/usage.mjs, its sole writer (see the
// format at the head of that script). Pure functions, without $: hooks/register.tsx calls them, tests/mod-progress.test.mjs
// tests them and runs the command they build against the real usage.mjs.
//
// Tie of an agent to its task and its step (trial R2 of plan v1): no event names them. An agent is tied once, by the first
// of these that gives them:
// - the command `progress.mjs step <plan> <<'ORCHESTRE_DATA'` (or the `<<'ORCHESTRE_JSON'` of 1.0.0, or `--json`) in its
//   prompt (turn.start text) or in the first of its Bash calls (tool.call) that carries one, whose data gives task and step:
//   the agents of the main checkout. It takes priority: it replaces a tie made by a prompt text. A step whose data carries
//   `isolated: true` ties nothing: it is the
//   step of the worker of a task in a worktree, run by the clerk that notes its start (pStart of workflows/run-phase.js),
//   and that clerk stays untied;
// - else, on turn.start only, the opening words of a prompt at the start of a line (the harness frame before it, its lines
//   indented): `Task <id> of the plan <plan>. First read` ties the worker isolated in a worktree (pWorker) to <id>/worker,
//   `Challenge of the task <id> of the plan <plan>: ` ties the challenger (pChallenge) to <id>/challenge. Neither carries a
//   step command: Claude Code's isolation guard would refuse it.
// Untied, summed per agent and per run without a task: the plan readers, the replanner and its model choice, the evaluator
// of a re-evaluation after a refused pass, the clerks that note a start in a worktree, wait for a ruling, close a task or end
// the run, and the clerk that applies the rulings.
//
// The run of a request (runOf): an agent's goes to the earliest run not yet ended at its first request, started at most
// GRACE_MS later. The pilot's goes to the run in progress when it answered; between two runs, to the run that ended last
// before it (V15 of plan v1: the pilot is idle while a run is open, and works between two runs, on the report of the run that
// ended, its measures, its points to settle and the launch of the next one), only when that run ended after the first request
// this counter saw: a session opened after the end of the last run, or a pilot before the plan's first run, counts nothing.

// At most one write every WRITE_MS, plus one at the end of a turn of the pilot
export const WRITE_MS = 30000
// An agent seen up to GRACE_MS before its run started belongs to it (the plan reader writes run-start after its first
// requests); a request that no run claims after that long is dropped
export const GRACE_MS = 5 * 60000
export const COUNTS = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']

// byPrompt: the agents tied by a prompt text, that a step command may still tie again; since: the time of the first request
// counted (a run that ended before it gets none of the pilot's requests)
export const newCounter = () => ({ pending: [], first: {}, ties: {}, byPrompt: {}, who: {}, pilotModel: null, since: null })

// The task and the step a text gives in a `progress.mjs step` command (heredoc of the workflow, or --json), null otherwise,
// and null for the step of an isolated worker that its start clerk runs (`isolated: true`). Two forms of the heredoc: the
// brace-free lines of 1.1.0 (`task T01`, `step worker`, `isolated true`, see scripts/payload.mjs), and the JSON line of 0.18.0
// to 1.0.0 (ORCHESTRE_JSON), which a session may still show. In the prompt of an agent, the lines of the command are indented
const DATA = /progress\.mjs["']?\s+step\s+(?:"[^"\n]*"|\S+)\s+<<\s*-?\s*['"]?ORCHESTRE_DATA['"]?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*ORCHESTRE_DATA[ \t]*(?:\r?\n|$)/
const HEREDOC = /progress\.mjs["']?\s+step\s+\S+\s+<<\s*-?\s*['"]?ORCHESTRE_JSON['"]?[ \t]*\r?\n\s*(\{[^\n]*\})/
const OPTION = /progress\.mjs["']?\s+step\s+\S+\s+--json\s+'(\{[^']*\})'/
// A value of the brace-free form: a text as it is, or between double quotes (an id holds no escape); true, false, null
const value = v => (v === 'true' ? true : v === 'false' ? false : v === 'null' ? null : /^".*"$/.test(v) ? v.slice(1, -1) : v)
const tied = E => (typeof E?.task === 'string' && E.task && typeof E?.step === 'string' && E.step && E.isolated !== true ? { task: E.task, step: E.step } : null)
export function tieOf(text) {
  if (typeof text !== 'string' || !text.includes('progress.mjs')) return null
  const d = text.match(DATA)
  if (d) {
    const E = {}
    for (const line of d[1].split('\n')) {
      const m = line.trim().match(/^(task|step|isolated)[ \t]+(.+)$/)
      if (m && !(m[1] in E)) E[m[1]] = value(m[2].trim())
    }
    return tied(E)
  }
  const m = text.match(HEREDOC) || text.match(OPTION)
  if (!m) return null
  try {
    return tied(JSON.parse(m[1]))
  } catch {
    return null
  }
}

// The task and the step the opening words of a prompt give, for the agents of a worktree, which carry no step command: the
// isolated worker (pWorker of workflows/run-phase.js) and the challenger (pChallenge), at the start of a line, null otherwise.
// The clerk of a challenge step (`Challenge of the task <id> of the plan <plan>, which runs in a worktree`) does not match
const PROMPTS = [
  [/^[ \t]*Task (\S+) of the plan \S+\. First read /m, 'worker'],
  [/^[ \t]*Challenge of the task (\S+) of the plan \S+: /m, 'challenge'],
]
export function tieOfPrompt(text) {
  if (typeof text !== 'string') return null
  for (const [re, step] of PROMPTS) {
    const m = text.match(re)
    if (m) return { task: m[1], step }
  }
  return null
}

// An agent tied once: by the first step command found in its prompt or its Bash calls, else (prompt true: a turn.start text)
// by the opening words of its prompt. A step command replaces a tie made by a prompt text, never one made by a command
export function noteTie(counter, agentId, text, prompt = false) {
  if (!agentId || (counter.ties[agentId] && !counter.byPrompt[agentId])) return false
  const tie = tieOf(text)
  if (tie) { counter.ties[agentId] = tie; delete counter.byPrompt[agentId]; return true }
  if (!prompt || counter.ties[agentId]) return false
  const guess = tieOfPrompt(text)
  if (guess) { counter.ties[agentId] = guess; counter.byPrompt[agentId] = true }
  return !!guess
}

// Who an agent is (1.1.0): its role (the type it was spawned as, `orchestre:worker`), the agent that launched it (null: the pilot
// session or its workflow) and the effort of its last request. info: its row of $.agent.list(), asked for once per agent and
// absent where the engine does not list it: the role stays null then, and the parent too
export const knows = (counter, agentId) => !agentId || !!counter.who[agentId]?.listed
export function noteWho(counter, agentId, info, effort) {
  if (!agentId) return
  const w = (counter.who[agentId] ??= { role: null, parent: null, effort: null, listed: false })
  if (info && typeof info === 'object') {
    w.listed = true
    if (typeof info.type === 'string' && info.type) w.role = info.type
    if (typeof info.parentId === 'string' && info.parentId) w.parent = info.parentId
  }
  const e = effort ?? info?.effort
  if (typeof e === 'string' ? e : typeof e === 'number') w.effort = String(e)
}

// One request: t the time it answered, agentId absent for the pilot, model the one that answered, usage its four counts
export function count(counter, { t, agentId = null, model, usage }) {
  if (!usage || typeof usage !== 'object') return false
  const n = k => (Number.isInteger(usage[k]) && usage[k] > 0 ? usage[k] : 0)
  const m = (typeof usage.model === 'string' && usage.model) || (typeof model === 'string' && model) || 'unknown'
  counter.pending.push({ t, agent: agentId || null, model: m, ...Object.fromEntries(COUNTS.map(k => [k, n(k)])) })
  if (counter.since == null || t < counter.since) counter.since = t
  if (agentId) counter.first[agentId] ??= t
  else counter.pilotModel = m
  return true
}

// The run a request belongs to, among the runs of the plan followed ({ number, start, end }, in ms). The pilot: the run in
// progress when it answered, else the run that ended last before it, if that run ended at or after `since` (null: no bound).
// An agent, by the time of its first request: the earliest run not yet ended then, started at most GRACE_MS later. null: none
export function runOf(runs, t, agent, since = null) {
  const fits = r => r.start != null && (agent ? r.start - GRACE_MS <= t : r.start <= t) && (r.end == null || t <= r.end)
  const found = (runs || []).filter(fits).sort((a, b) => a.number - b.number)
  if (found.length) return found[0].number
  if (agent) return null
  const ended = (runs || []).filter(r => r.start != null && r.end != null && r.end <= t && (since == null || r.end >= since))
  return ended.length ? ended.sort((a, b) => b.end - a.end || b.number - a.number)[0].number : null
}

// The role, the parent and the effort of an agent, for its line of a batch; none for the pilot
const whoOf = (counter, agent) => { const w = agent ? counter.who[agent] : null; return agent ? { role: w?.role ?? null, parent: w?.parent ?? null, effort: w?.effort ?? null } : {} }

// The batches to pour now, one record per run: the pending requests summed by agent and model. An agent's request that no
// run claims yet stays pending while it is less than GRACE_MS old; the rest is dropped. Empties what it pours.
export function batches(counter, runs, now) {
  const byRun = new Map(), kept = []
  for (const p of counter.pending) {
    const t = p.agent ? counter.first[p.agent] ?? p.t : p.t
    const run = runOf(runs, t, p.agent, counter.since)
    if (run == null) { if (p.agent && now - t < GRACE_MS) kept.push(p); continue }
    const lines = byRun.get(run) ?? new Map()
    byRun.set(run, lines)
    const key = `${p.agent ?? ''}\u0000${p.model}`
    const tie = p.agent ? counter.ties[p.agent] : null
    const s = lines.get(key) ?? { agent: p.agent, task: tie?.task ?? null, step: tie?.step ?? null, ...whoOf(counter, p.agent), model: p.model, requests: 0, ...Object.fromEntries(COUNTS.map(k => [k, 0])) }
    s.requests++
    for (const k of COUNTS) s[k] += p[k]
    lines.set(key, s)
  }
  counter.pending = kept
  return [...byRun.entries()].sort((a, b) => a[0] - b[0]).map(([run, lines]) => ({ kind: 'tokens', run, pilot_model: counter.pilotModel, sums: [...lines.values()] }))
}

// The command the mod gives $.process.run: node, usage.mjs of the plugin, the plan; the records on standard input
export const usageCommand = (node, pluginRoot, plan, records) => ({ argv: [node, `${pluginRoot}/scripts/usage.mjs`, 'add', plan], stdin: JSON.stringify({ records }) })
