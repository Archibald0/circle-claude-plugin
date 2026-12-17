// Contract of the orchestre mod: what it keeps in $.state, and the model it draws from progress.json
// (orchestre-progress/4 or /3, see hooks/view-model.mjs). Dates in milliseconds since the epoch.

export type Status = 'todo' | 'added' | 'merged' | 'blocked' | 'failed' | 'needs-human' | 'cancelled'

export type TaskView = {
  id: string
  title: string
  phase: number
  status: Status
  attempts: number
  step: string | null
  isolated: boolean
  // The rejections of the attempts; by: verification, evaluation or challenge (0.22.0)
  rejections: { attempt: number; by: string; gaps: string[] }[]
  start: number | null
  end: number | null
  waiting: string[]
  blocker: string[]
  // Model planned by the plan, null if it gives none; last model launched on the task, null before the worker (0.11.0)
  model: string | null
  modelUsed: string | null
}

export type RunView = {
  number: number
  phase: number
  mode: string
  parallelism: number
  status: string
  start: number | null
  end: number | null
  detail: string | null
  // Tasks whose ruling this run applied (rulings_applied)
  ruledTasks: string[]
}

export type PhaseView = {
  number: number
  total: number
  done: number
  inProgress: number
  attention: number
  attempts: number
  retries: { id: string; attempts: number }[]
  duration: number | null
}

export type Snapshot = {
  // The run played by /progress demo, in memory: nothing comes from a progress.json
  demo: boolean
  // The legend of the demo frame ("frame 11/21 · T03 needs a human", then, on the next line, what to try); null outside the demo
  legend: string | null
  plan: string
  dir: string
  updated: number | null
  tasks: TaskView[]
  runs: RunView[]
  run: RunView | null
  // Open only; label: the text the pilot gave it in the pane (0.16.0), null or absent: its own
  reviews: { task: string | null; phase: number | null; text: string; at: number | null; label?: string | null }[]
  decisions: { task: string; title: string; option: string; description: string; label?: string | null }[]
  // Reviews and auto-decisions the pilot closed: done (0.15.1) or moved to tickets (0.16.0); text: its key (the review's
  // text, the decision's title), shown: what the PR draft says of it. Absent in a snapshot built by hand: none
  closed?: ClosedItem[]
  // Date the pilot closed the plan ([ Close the plan ], 0.16.1); null or absent: open. A closed plan is no longer followed
  // on its own: no banner, no status line, and the pane closes at the next prompt
  planClosed?: number | null
  // Open only, and without those whose ruling is recorded and not applied yet (pendingRulings). id, withoutActions, options
  // (orchestre-progress/4): absent in a snapshot built by hand. Read from a /3 file as progress.mjs convertV3 converts it: id
  // <task>-<n> in the order of the file (settled issues counted), withoutActions true, each option valid false with
  // invalidReason INHERITED, effect '' and amends []
  issues: IssueView[]
  // The rulings recorded by `progress.mjs rule` and not applied yet (/4 pending_rulings; empty from a /3 file). Absent in a
  // snapshot built by hand: none
  pendingRulings?: PendingRuling[]
  // The ids of the issues settled (0.21.0): their copy in progress.json says settled, or their entry of ISSUES.json settled or
  // dropped. Absent in a snapshot built by hand: none
  settledIssues?: string[]
  // The prerequisites noted done by `progress.mjs did` and not written into PREREQUISITES.md yet (0.21.0, /4 pending_done);
  // day: the date of its `at`, YYYY-MM-DD. Absent in a snapshot built by hand: none
  pendingDone?: { prerequisite: string; day: string }[]
  // Open only. text: the Prerequisite column; evidence: the Evidence column; how: the steps of "## <ID> · how" (0.17.0).
  // Absent in a snapshot built by hand: empty
  prerequisites: { id: string; type: string; text?: string; evidence?: string; how?: string[]; blocks: string[] }[]
  majorCounts: Record<string, number>
  tickets: number
  lint: { ok: boolean; errors: number }
  log: { at: number | null; kind: string; task: string | null; text: string }[]
}

// An issue of progress.json /4 (issues[]). id: its `id`, <task>-<n>; withoutActions: its `without_actions`, inherited from /3,
// its options carry no action (valid false), so only a free answer settles it; options: its `options`
// holds (0.21.0): its `holds`, the tasks not started yet that wait for its ruling, emptied by release ([ Decide later ]);
// entry (0.21.0): it has an entry in ISSUES.json, absent when the register was not read (a snapshot built by hand, the demo).
// false: its options cannot be applied (apply refuses them), only a free answer settles it
// until, waiting, startedWithout, released (0.21.0): the deadline of the wait for its ruling (ms, from `until`), the tasks that
// wait for it now (`waiting`), those that started without it (`started_without`), and whether [ Decide later ] released it
export type IssueView = { id?: string | null; task: string; title: string; human: boolean; role: string; withoutActions?: boolean; holds?: string[]; until?: number | null; waiting?: string[]; startedWithout?: string[]; released?: boolean; entry?: boolean; options?: IssueOptionView[] }

// An option of an issue (issues[].options[] of progress.json /4). valid: its `valid`, boolean | null, null until the dry run
// decides it; invalidReason: its `invalid_reason`, string | null, why it is refused (only when valid is false); effect: its
// `effect`, what applying it does; amends: its `amends`, the ids of the tasks it amends; recommended: its `recommended`
// (0.21.0; absent in a snapshot built by hand: not recommended)
export type IssueOptionView = { id: string; description: string; recommended?: boolean; valid: boolean | null; invalidReason: string | null; effect: string; amends: string[] }

// A ruling recorded and not applied yet: an entry of `pending_rulings` of progress.json /4, { issue, option | null, text | null,
// at }. issue: the id of the issue; option or text: the option chosen or a free text (one of the two, the other null); at: in the
// file an ISO date, here in milliseconds (null if it does not parse)
export type PendingRuling = { issue: string; option: string | null; text: string | null; at: number | null }

export type ClosedItem = { kind: 'review' | 'decision'; task: string | null; text: string; shown: string; as: 'done' | 'ticket' }

// What progress.mjs needs to find a review or an auto-decision (0.16.0): its kind, task (null: the source plan) and key
// (the review's text, the decision's title); shown: the text the pane shows, original: the one it shows without a label,
// edited: shown is a label the pilot gave
export type ItemRef = { kind: 'review' | 'decision'; task: string | null; text: string; shown: string; original: string; edited: boolean }

// A piece of a line: text, theme color (success, error, warning, suggestion, subtle, claude, merged, planMode, inverseText),
// bold, dim, background (a theme color: the "⚠ your turn" and "merged" badges)
// a: the pane card a click on the piece opens (banner), k the key of its button; x: the action of a piece of the pane.
// Both are drawn as buttons. in: a text field in its place (0.16.0), t being its text for the width and the text form
export type Piece = { t: string; c?: string; b?: boolean; d?: boolean; f?: string; a?: Section; k?: string; x?: Action; in?: { key: string; value: string; submitLabel: string } }
export type Line = Piece[]

// An action of the pane: a text prepared in the prompt, never sent; its key (1 to 9 on the lines of "Your turn"), its help
export type Action = { hotkey: string | null; prompt: string; help: string; key?: string; mode?: 'select'; op?: ActionOp; ref?: ItemRef; page?: number; bracket?: true; issue?: string; option?: string; rulings?: { issue: string; option: string }[]; prerequisite?: string; refs?: ItemRef[]; launch?: LaunchAction }
// key: the item of "Your turn" it comes from; mode select: a first press shows the detail card, a second one closes it
// (0.16.0; it acted in 0.14.0). op (0.16.0): what the button does instead of preparing the prompt: done, ticket (progress.mjs
// run by the mod; prompt: the /orchestre:done it falls back to), edit, save, cancel (the text field), undo, page (to page).
// bracket: a Button drawn in brackets, its piece text "[ label ]"
// closePlan, reopenPlan (0.16.1): progress.mjs close-plan, reopen-plan
// 0.21.0, on an issue (issue: its id): rule (option: the one recorded, progress.mjs rule), other (the text field, whose save
// records a free ruling), release ([ Decide later ], progress.mjs release); acceptAll (rulings: one rule of a list); on a
// manual action or an environment, did (prerequisite: its id, progress.mjs did)
// 0.26.0, on the folded line of the auto-decisions: doneAll (refs: the auto-decisions, one progress.mjs ack of the list), goOver (its prompt, nothing sent), unfold
// ([ Show the N ], also the key of the line), fold ([ Fold ]); on the detail card (key: its item), more ([ more ]: the whole card)
// and less ([ less ]: the compact card again), kept in memory by the mod, nothing written
// 0.28.0, on the launch card (launch: what the button carries): setMode and setParallelism (the next value of the cycle, kept
// in memory by the mod), launch ([ ▶ Run phase N ]: $.command.run of /orchestre:run with the arguments, on a click only; the
// prompt filled with the command when it is refused or missing)
export type ActionOp = 'done' | 'ticket' | 'edit' | 'save' | 'cancel' | 'undo' | 'page' | 'closePlan' | 'reopenPlan' | 'rule' | 'other' | 'release' | 'acceptAll' | 'did' | 'doneAll' | 'goOver' | 'unfold' | 'fold' | 'more' | 'less' | 'setMode' | 'setParallelism' | 'launch'

// What a button of the launch card carries (0.28.0): the run the card was drawn after (null: no run yet), the value it sets,
// or the arguments of /orchestre:run it runs
export type LaunchAction = { run: number | null; mode?: string; parallelism?: number; args?: string }

// The launch card's memory (0.28.0): the mode and the parallelism chosen with its buttons, and what the last press of
// [ ▶ Run phase N ] gave (sent: handed to $.command.run; failed: it rejected, or this Claude Code has none, and the command went into the prompt).
// Held for the run it was chosen after: a new run forgets it. null: nothing chosen, the card shows the last run, then the configuration
export type LaunchChoice = { run: number | null; mode: string | null; parallelism: number | null; outcome: 'sent' | 'failed' | null }

// What the launch card reads beside progress.json (0.28.0): `default_mode` and `max_parallelism` of the plan's
// orchestre.config.json (null when absent or not valid), and the choice kept by the mod. `busy`: a turn of the main
// conversation is in progress, so [ ▶ Run phase N ] is not offered (left out: as false, the card of V17)
export type LaunchInput = { config: { mode: string | null; parallelism: number | null } | null; choice: LaunchChoice | null; busy?: boolean }

// The last action of the pane, with its Undo button (0.16.0). 0.21.0: kind rule, rulings the issues recorded (and the option
// chosen, null for a free answer), bulk for [ Accept the N recommended ]; kind did, did the prerequisite and the day noted.
// The line and its Undo then follow the state of the plan (view-model.mjs lastLine): recorded, applied, or gone
export type LastAction = { text: string; kind: 'done' | 'ticket' | 'edit' | 'rule' | 'did'; rulings?: { issue: string; option: string | null }[]; bulk?: boolean; did?: { prerequisite: string; day: string } }

// An item of "Your turn": its key stays the same while it is there, its group says where it comes from
// ack, toTicket: the /orchestre:done that marks a review or an auto-decision done, or moves it to tickets, put in the prompt
// when the mod cannot run progress.mjs itself (0.16.0); ref: what progress.mjs needs to find it
// For the detail card (0.17.0): kind, what it is ("manual action", "review"…); what, its text without the id in front;
// when, the moment to act ("Now", "Before phase 3"…), and where, the place to act from, both drawn from the state of the
// plan; blocks, the tasks a prerequisite holds back; how and check, the steps and the evidence of a prerequisite;
// moment and rank (0.19.0), the label drawn on the right of the line ("now", "overdue", "at run stop", "after phase 1"…) and the rank
// that sorts the list (0 for now, 0.1 overdue, 0.2 at run stop, 99 before the PR)
// issue (0.21.0): the issue the item stands for (an issue, or a waiting task that carries one), answered from its detail card;
// did (0.21.0): a manual action or an environment, which [ ✓ I did it ] notes done
export type YourTurnItem = { key: string; group: 'settle' | 'review' | 'decision'; task: string; g: Piece; text: string; detail?: string; prompt: string; help: string; ack?: string; toTicket?: string; ref?: ItemRef; kind: string; what: string; when: string; moment: string; rank: number; where: string; blocks?: string[]; how?: string[]; check?: string; issue?: IssueView; did?: boolean }

// The cards of the pane, in order; the banner opens the pane at one of them
// closed: the card of a plan closed by the pilot (0.16.1)
export type Section = 'detail' | 'yourTurn' | 'closed' | 'run' | 'tasks' | 'log'

// A card: title and counter on the top line, border in the theme color (null: no border)
export type Card = { id: Section; color: string | null; title: Line; meta: Line; lines: Line[] }

// The signs of life of a run (0.27.0), read by the pane: activity, the last time (ms) an agent of each task in progress did
// something (a turn.start, a turn.step or a tool.call), by task id, from the hooks of the mod; limit, the limit of the plan that
// $.session.usage() says is reached (percentUsed of 100 or more), resetsAt in ms or null, null when none is
// measures (0.27.0): the contents of plans/<name>/usage.json as parsed (null when unreadable) and what $.session.usage()
// answered (null when absent), for the cost line and the tokens of the summary; absent: no such line
export type Life = { activity: Record<string, number>; limit: { kind: string; percentUsed: number; resetsAt: number | null } | null; measures?: { usage: unknown; session: unknown } | null }

declare module 'claude-code' {
  interface PluginState {
    'orchestre': {
      // Last valid read of progress.json, null while no plan is followed
      snapshot: Snapshot | null
      // Plan chosen by /progress plans/<name>; null: the progress.json written last (/progress auto goes back to it)
      plan: string | null
      // mtime of progress.json at the last read: it is only read again if it changed
      lastRead: number
      // The whole log in the pane (key l) rather than its last entries
      fullLog: boolean
      // The key of the item of "Your turn" shown in the detail card, null: no detail card (0.14.0)
      selected: string | null
      // The page of "Your turn" shown, from 0 (0.16.0)
      page: number
      // The open auto-decisions each have a line of their own, instead of one folded line (0.26.0)
      unfolded: boolean
      // The key of the item whose detail card shows whole, null: compact (0.26.0)
      expandedKey: string | null
      // The text of the item of the detail card is being edited (0.16.0)
      editing: boolean
      // The last action of the pane, which Undo cancels; null: none (0.16.0)
      last: LastAction | null
      // Number of the run whose end banner was hidden
      hidden: number | null
      // Unknown format or plan of 0.11 already reported, to say it only once
      alert: string | null
      // The pane already opened by itself in this session, at the first run started since it began (0.13.0)
      autoOpened: boolean
      // The launch card's mode, parallelism and last outcome, for the run it was chosen after (0.28.0); null: nothing chosen
      launch: LaunchChoice | null
      // A turn of the main conversation is in progress: its turn.start (without agentId) came, its turn.complete has not (0.28.0)
      turn: boolean
    }
  }
}
