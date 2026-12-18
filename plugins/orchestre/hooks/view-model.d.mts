// Types of hooks/view-model.mjs, generated from its JSDoc with tsc --declaration, for register.tsx and the tests. Regenerate it when an export changes.
/**
 * A toast or the status line, cut with "…" to what the narrowest of the surfaces the session draws on holds; untouched when
 * none of them has a limit, or when no surface is known (DO7).
 * @param {string} text @param {'toast' | 'status'} what @param {Iterable<unknown>} [surfaces]
 */
export function fitted(text: string, what: "toast" | "status", surfaces?: Iterable<unknown>): string;
/**
 * progress.json (orchestre-progress/4 or /3) → what the mod shows; null if the format is not one of these.
 * Unknown fields are ignored, missing fields taken empty: a reader only refuses the format.
 * register (0.21.0): ISSUES.json, read by register.tsx next to progress.json (an absent file: an empty register). It only
 * says which issues have an entry (the options of one without an entry cannot be applied, apply refuses them) and which are
 * settled or dropped; the issues shown still come from progress.json alone, as in status.mjs and progress.mjs status.
 * @param {unknown} raw @param {unknown} [register] @returns {Snapshot | null}
 */
export function normalize(raw: unknown, register?: unknown): Snapshot | null;
/**
 * The phase the last run is at: the highest of the tasks it started or closed, at least the one it started on.
 * A run in auto mode goes from one phase to the next, and run.phase stays the one it started on. @param {Snapshot} inst
 */
export function runPhase(inst: Snapshot): number | null;
/**
 * The figures of the banner and of the headers. @param {Snapshot} inst @param {number} now ms
 */
export function summarize(inst: Snapshot, now: number): {
    total: number;
    done: number;
    inProgress: import("../types/index.d.ts").TaskView[];
    todo: number;
    silent: boolean;
    phases: import("../types/index.d.ts").PhaseView[];
    current: import("../types/index.d.ts").PhaseView | null;
    maxPhase: number;
    reviews: number;
    attention: import("../types/index.d.ts").TaskView[];
    run: import("../types/index.d.ts").RunView | null;
    duration: number | null;
    allMerged: boolean;
};
/** @param {Snapshot} inst @param {number} now @returns {PhaseView[]} */
export function phasesOf(inst: Snapshot, now: number): PhaseView[];
/** Readable duration: "45 s", "18 min", "1 h 12". @param {number | null} ms */
export function duration(ms: number | null): string;
/** Short age of an event: "45 s", "18 min", "1 h 12", "3 d" (no clock time: the mod's time zone is not sure). @param {number | null} ms @param {number} now */
export function age(ms: number | null, now: number): string;
/** @param {number} done @param {number} total @param {number} width */
export function bar(done: number, total: number, width: number): string;
/** Cuts to n visible characters, with "…". @param {string} s @param {number} n */
export function cut(s: string, n: number): string;
/**
 * Bar stacked by task class: one or more squares per task when they fit, otherwise in proportion, each class present
 * keeping at least one square. The tasks in progress pulse when `animated`.
 * @param {TaskView[]} ts @param {(t: TaskView) => number} classOf @param {number} squares @param {number} now @param {boolean} animated @returns {Line}
 */
export function classBar(ts: TaskView[], classOf: (t: TaskView) => number, squares: number, now: number, animated: boolean): Line;
/** The phases as dots: ● done, ◉ the run's, ○ amber one that waits, ○ to come; null beyond 10 phases. @param {PhaseView[]} phases @param {number | null} current @returns {Line | null} */
export function phaseDots(phases: PhaseView[], current: number | null): Line | null;
/**
 * The last news less than NEWS_MS old: a task closed, a run started or finished, a ruling, a rejection…
 * @param {Snapshot} inst @param {number} now @returns {{ mark: Piece, text: string, age: number, kind: string } | null}
 */
export function news(inst: Snapshot, now: number): {
    mark: Piece;
    text: string;
    age: number;
    kind: string;
} | null;
/** Glyph and color of a task; a task in progress spins when `animated`. @param {TaskView} t @param {boolean} active @param {number} [now] @param {boolean} [animated] @returns {Piece} */
export function glyph(t: TaskView, active: boolean, now?: number, animated?: boolean): Piece;
/**
 * What a task waits for (0.19.0): "waits for AH06, AH07", four ids at most. Within `n` cells, whole ids only, the others
 * counted: "waits for AH06 +3". When not even the first id and the count fit: "waits for AH06…". An id is only cut when
 * the room is too small for the first one.
 * @param {string[]} ids @param {number} [n]
 */
export function waitsFor(ids: string[], n?: number): string;
/** What a task does, in a few words. @param {TaskView} t @param {boolean} active @param {boolean} [settled] @param {number} [n] the room of the text on the card, for "waits for …" */
export function what(t: TaskView, active: boolean, settled?: boolean, n?: number): string;
/**
 * The banner above the prompt: one line, or nothing (null) when no run is to show. It fits in `columns` minus `reserve`
 * (the room of the buttons after it): the last news goes, then the detail of the step, then the labels and the bar get
 * shorter, then the duration and the run number, until it fits. The shortest shape takes about forty cells on a small
 * plan, about sixty at most on a big one; below that, the display cuts the end of the line. With `animated`, the head
 * spins and the tasks in progress pulse in the bar.
 * @param {Snapshot} inst @param {number} now @param {number} columns @param {number} [reserve] @param {boolean} [animated] @returns {Line | null}
 */
export function banner(inst: Snapshot, now: number, columns: number, reserve?: number, animated?: boolean): Line | null;
/** The suffix of the spinner during an active run: " · T22 verification · 3 tasks in progress…". @param {Snapshot} inst @param {number} now */
export function suffix(inst: Snapshot, now: number): string | null;
/** Stopwatch: "0:42", "12:05", "1:02:03". @param {number | null} ms */
export function chrono(ms: number | null): string;
/**
 * The steps of a task during the last run, dated by the log: each lasts until the next one, the last one until the close
 * of the task, or until now if it still runs.
 * @param {Snapshot} inst @param {TaskView} t @param {number} now @returns {[number, number, string][]}
 */
export function stepsOf(inst: Snapshot, t: TaskView, now: number): [number, number, string][];
/**
 * The steps of the run card within `room` cells (0.13.1): on one line with " · " between them, or with two spaces, or else
 * over several lines with " · ", never wider than the card. A line wider than its card makes the terminal shorten each of
 * its pieces ("…verif", "merge 2:…").
 * @param {Line[]} items @param {number} room @returns {Line[]}
 */
export function stepLines(items: Line[], room: number): Line[];
/** The time spent in each step during the last run, all tasks included. @param {Snapshot} inst @param {number} now @returns {[string, number][]} */
export function timePerStep(inst: Snapshot, now: number): [string, number][];
/**
 * The tasks that wait for a ruling while the run goes on, each with the deadline that ends its wait (the latest of its issues;
 * null when none gives one). A task that started or merged waits no more; an issue with a ruling recorded is no longer open.
 * @param {Snapshot} inst @param {number} now @returns {{ task: string, until: number | null }[]}
 */
export function rulingWaits(inst: Snapshot, now: number): {
    task: string;
    until: number | null;
}[];
/**
 * Why the pane offers no button for this option, or null when `rule` takes it, by the same two checks: valid false (the
 * dry run, an issue inherited from /3, one raised by run-end: its reason), or an issue without an entry in the register.
 * @param {IssueView} p @param {IssueOptionView} o @returns {string | null}
 */
export function refusalOf(p: IssueView, o: IssueOptionView): string | null;
/** @template {{ task: string | null, text: string }} R @param {R[]} reviews @returns {R[]} */
export function distinctReviews<R extends {
    task: string | null;
    text: string;
}>(reviews: R[]): R[];
/**
 * Every open review that D5 merges with the one of `ref`, their original texts (the first is `ref.text`): what Done or
 * Ticket must close, one `progress.mjs ack` each. A review with no backquoted passage, or a decision, stands alone.
 * @param {{ reviews: { task: string | null, text: string }[] }} inst @param {{ kind: string, task: string | null, text: string }} ref @returns {string[]}
 */
export function mergedTexts(inst: {
    reviews: {
        task: string | null;
        text: string;
    }[];
}, ref: {
    kind: string;
    task: string | null;
    text: string;
}): string[];
/**
 * What waits behind the tasks a prerequisite holds back, from the phases and the statuses of the plan: the tasks of the
 * phases after the first one held back, not merged nor cancelled. "phases 3 and 4 (10 tasks) wait behind it"; '' if nothing.
 * @param {Snapshot} inst @param {string[]} blocks
 */
export function waitingBehind(inst: Snapshot, blocks: string[]): string;
/**
 * What waits for you, one item per thing, each with its action: the tasks that need a human, blocked or failed, the
 * issues to settle, the open prerequisites, plan-lint in error, then the reviews and the auto-decisions to check before
 * the PR. Each item has a key that stays the same while the item is there (0.14.0: the detail card follows it, not its
 * place in the list, which changes during a run). A review or an auto-decision has its reference for progress.mjs
 * (0.16.0: the buttons of the detail card mark it done, move it to tickets or change its text). Each item also says what
 * it is, when and where to act (0.17.0), from the state of the plan: no agent writes them.
 * @param {Snapshot} inst @param {number} now
 * @returns {{ items: YourTurnItem[], urgent: number, settle: number }} urgent: the items that are `now`; settle: those to settle
 */
export function yourTurnItems(inst: Snapshot, now: number): {
    items: YourTurnItem[];
    urgent: number;
    settle: number;
};
/**
 * The line `last: …` of "Your turn", from the last action of the pane and the state of the plan; null: nothing to say.
 * A ruling (0.21.0) reads the plan, not what the pane remembers: while it is in pendingRulings, "<id> · option A recorded"
 * (the issue and the option of that entry) with Undo (unrule); once it has left pendingRulings and its issue is settled
 * (progress.json or ISSUES.json; never ruling.commit, which stays null), "<id> · option A applied", without Undo; withdrawn
 * or refused by apply, nothing. A prerequisite noted done (did): "<id> noted done on <date>" with Undo (undid) while apply
 * has not written it, then without Undo once it is no longer open. The other actions: their text and Undo.
 * @param {Snapshot} inst @param {LastAction | null} last @returns {{ text: string, undo: boolean } | null}
 */
export function lastLine(inst: Snapshot, last: LastAction | null): {
    text: string;
    undo: boolean;
} | null;
/**
 * The lines of "Your turn" as the card shows them (0.26.0, Q4): from two open auto-decisions on, they are folded into one line
 * that comes last, after the points to settle and the reviews, unless the list is unfolded ([ Show the N ]). `rows` are the
 * items that keep their own line, `decisions` every open auto-decision, `fold` whether they are folded. The pages and the keys
 * 1 to 9 count `rows` and that line, so they bear on what is shown, folded or not.
 * @param {YourTurnItem[]} items @param {boolean} [unfolded]
 * @returns {{ rows: YourTurnItem[], decisions: YourTurnItem[], fold: boolean, count: number }}
 */
export function yourTurnRows(items: YourTurnItem[], unfolded?: boolean): {
    rows: YourTurnItem[];
    decisions: YourTurnItem[];
    fold: boolean;
    count: number;
};
/**
 * The "Your turn" card: one line per item, cut to the width, 9 per page (0.16.0). The 9 of the page have a key, 1 to 9: a
 * press shows the item in the detail card, a second press on the same line closes it (0.16.0: the actions are buttons of
 * the detail card). The selected line has ▸ and its text in bold. Under the lines, the page and its button, then the last
 * action of the pane and its Undo button. null if there is nothing, neither item nor last action.
 * @param {Snapshot} inst @param {number} now @param {number} columns @param {string | null} [selected]
 * 0.26.0 (Q4): from two open auto-decisions on they share one line, the last, with its three buttons under it, unless `unfolded`
 * (then [ Fold ] goes back); see yourTurnRows.
 * @param {{ page?: number, last?: LastAction | null, unfolded?: boolean }} [o]
 * @returns {(Card & { urgent: number }) | null}
 */
export function yourTurnCard(inst: Snapshot, now: number, columns: number, selected?: string | null, { page, last, unfolded }?: {
    page?: number;
    last?: LastAction | null;
    unfolded?: boolean;
}): (Card & {
    urgent: number;
}) | null;
/**
 * The detail card (0.14.0), above "Your turn". 0.17.0: on top, when and where to act, in blue, a blank line between them
 * and before a rule; under it, what the item is, wrapped to the width of the card (in bold on two lines at most), its
 * blocker, the tasks it holds back, the steps and the evidence of a prerequisite, the command its action prepares (not the
 * prompt of a review, which repeats its text); then its buttons (0.16.0, no key): the action of the item, which prepares
 * the prompt; for a review or an auto-decision, Done, Ticket and Edit text, which apply at once; and a one-line note.
 * While the text is edited, a field and Save, Cancel. null if nothing is selected or if the item is gone (settled, merged).
 * @param {Snapshot} inst @param {number} now @param {number} columns @param {string | null} selected
 * @param {{ page?: number, editing?: boolean, draft?: string | null, unfolded?: boolean, expanded?: boolean, helpSeen?: boolean, keys?: boolean }} [o] draft: the text typed in the field so far;
 * unfolded: the auto-decisions have their own lines (an item folded away has no key); 0.26.0: expanded: the whole card, otherwise it is
 * compact (when and where on one line, the text bounded to 3 lines and [ more ], the buttons on one line); helpSeen: a button of the
 * card was used once, the help note no longer shows; 0.28.0: keys false (a surface without shortcuts, see hasKeys): the title does
 * not give the key of the line
 * @returns {Card | null}
 */
export function detailCard(inst: Snapshot, now: number, columns: number, selected: string | null, { page, editing, draft, unfolded, expanded, helpSeen, keys }?: {
    page?: number;
    editing?: boolean;
    draft?: string | null;
    unfolded?: boolean;
    expanded?: boolean;
    helpSeen?: boolean;
    keys?: boolean;
}): Card | null;
/**
 * Buttons drawn in brackets, two spaces apart, over as many lines as the width needs (0.16.0): a piece per button, its
 * text in brackets as Claude Code draws it (register.tsx gives the label without them).
 * @param {Line} buttons @param {number} room @returns {Line[]}
 */
export function buttonLines(buttons: Line, room: number): Line[];
/** The words of s over lines of n visible characters at most; a word longer than n is cut. @param {string} s @param {number} n @returns {string[]} */
export function wrap(s: string, n: number): string[];
/**
 * The two keys of orchestre.config.json the launch card reads, as /orchestre:run takes them: null for a key absent or not
 * valid; null when the file is not an object. @param {unknown} doc @returns {{ mode: string | null, parallelism: number | null } | null}
 */
export function launchConfig(doc: unknown): {
    mode: string | null;
    parallelism: number | null;
} | null;
/**
 * What the launch card offers, or null: a run in progress (even without news), a finished plan, or no phase left. `holds`:
 * who the next phase waits for now (the `now` items of "Your turn", by task or prerequisite); `outcome`: the last press of
 * [ ▶ Run phase N ] after this run; `busy`: a turn of the main conversation is in progress. The choice of the mod counts only
 * for the run it was made after.
 * @param {Snapshot} inst @param {number} now @param {import('../types/index.d.ts').LaunchInput | null} [launch]
 * @returns {{ phase: number, holds: string[], mode: string, parallelism: number, run: number | null, args: string, command: string, outcome: 'sent' | 'failed' | null, busy: boolean } | null}
 */
export function launchOf(inst: Snapshot, now: number, launch?: import("../types/index.d.ts").LaunchInput | null): {
    phase: number;
    holds: string[];
    mode: string;
    parallelism: number;
    run: number | null;
    args: string;
    command: string;
    outcome: "sent" | "failed" | null;
    busy: boolean;
} | null;
/**
 * The lines of the receipt of run n, or null when that run is unknown or not ended. Labels 9 cells wide under the title.
 * @param {Snapshot} inst @param {number} n @param {unknown} usage plans/<name>/usage.json as parsed, null if absent
 * @param {number} columns @param {number} now @returns {Line[] | null}
 */
export function receiptLines(inst: Snapshot, n: number, usage: unknown, columns: number, now: number): Line[] | null;
/**
 * The last run: phases as a timeline, bar by status with its counts, duration, time per step, and what comes next when it
 * is finished (the launch card of the next phase, or the PR draft when the plan is finished). `life` (0.27.0): the limit of
 * the plan that is reached. `launch` (0.28.0): the configuration and the choice the launch card reads.
 * @param {Snapshot} inst @param {number} now @param {number} columns @param {boolean} animated @param {import('../types/index.d.ts').Life | null} [life]
 * @param {import('../types/index.d.ts').LaunchInput | null} [launch] @returns {Card}
 */
export function runCard(inst: Snapshot, now: number, columns: number, animated: boolean, life?: import("../types/index.d.ts").Life | null, launch?: import("../types/index.d.ts").LaunchInput | null): Card;
/**
 * The model of a task (0.11.0): the model used, or "planned → used" when they differ ("—" if the plan plans none); before
 * the worker, the planned model, dim. Empty if nothing is known.
 * @param {TaskView} t @returns {Line}
 */
export function modelOf(t: TaskView): Line;
/** A title in its column: without the code marks of markdown, cut with "…" right after the last character kept, padded to n cells. @param {string} s @param {number} n */
export function titleCell(s: string, n: number): string;
/**
 * The sign of life of a task in progress (0.27.0), at the end of its line, from the age of the last activity of its agents
 * (the hooks of the mod): none under CALM_MS (1.0.0: any request or tool call resets that age, so a running clock said
 * little), "quiet 4 min" (dim, no alert, no notification) from CALM_MS, then "silent 12 min" in the alert color from
 * QUIET_MS, or "limit reached" (dim, no alert) when `$.session.usage()` says a limit of the plan is reached: the run
 * waits, nobody is silent. null (no sign, as in 0.26.0: DO7) without activity known for the task (no hooks, or no event that tied an agent to it yet): the age of its
 * last step is no sign of silence, a worker may work 15 minutes without writing a step (V15 of plan v1). null too when
 * `life` is not given, for the demo, or outside an active run.
 * @param {Snapshot} inst @param {TaskView} t @param {number} now @param {import('../types/index.d.ts').Life | null | undefined} life @returns {Piece | null}
 */
export function signOf(inst: Snapshot, t: TaskView, now: number, life: import("../types/index.d.ts").Life | null | undefined): Piece | null;
/**
 * The columns of the task lines in `columns` cells: where each one starts (`at`) and its width. The model column is 0
 * when no model is known, when it leaves the title, the timeline and what the task does less than their least room, or
 * when the title would keep less than 24 cells with it, or less than its longest title when that is shorter (0.19.0).
 * The timeline column is 0 under 80 columns. What the task does takes the width of its longest text on the card
 * (0.13.1): the title gets the rest, and the columns move when that text gets longer during a run. `bare` is the
 * width of the title of a task with neither a timeline nor a duration: it takes the room of both. With signs of life
 * (0.27.0, `life`), what the task does keeps room for the widest one after it (`sign` is its width, 0 without): that
 * column grows before the title does, and the least room of the title stays; below the width where 8 cells of the step
 * and the sign fit, the lines go without a sign.
 * @param {Snapshot} inst @param {number} now @param {number} columns @param {import('../types/index.d.ts').Life | null} [life]
 */
export function taskGrid(inst: Snapshot, now: number, columns: number, life?: import("../types/index.d.ts").Life | null): {
    id: number;
    lead: number;
    title: number;
    bare: number;
    timeline: number;
    model: number;
    what: number;
    sign: number;
    at: {
        title: number;
        timeline: number;
        time: number;
        model: number;
        what: number;
    };
};
/**
 * The tasks: one line per phase (one square per task), then, under the phases where something happens, one line per task
 * with its timeline over the time of the last run, its duration, its model and what it does, on the grid of taskGrid. A
 * task closed in an earlier run keeps a short line; the tasks to do of the current phase are capped at 6. A task in
 * progress ends with its sign of life (0.27.0, `life`), in a column of its own after what it does.
 * @param {Snapshot} inst @param {number} now @param {number} columns @param {boolean} [animated] @param {import('../types/index.d.ts').Life | null} [life] @returns {Line[]}
 */
export function taskLines(inst: Snapshot, now: number, columns: number, animated?: boolean, life?: import("../types/index.d.ts").Life | null): Line[];
/**
 * The log in columns: age, colored source, message; the last entries, or all of them with `full`; not grouped with `full`.
 * 0.28.0: `keys` false (a surface without shortcuts): its counter, "all (24)" or "less", does not remind of the key l.
 * @param {Snapshot} inst @param {number} now @param {number} columns @param {boolean} full @param {boolean} [keys] @returns {Card}
 */
export function logCard(inst: Snapshot, now: number, columns: number, full: boolean, keys?: boolean): Card;
/**
 * What changed since `t0` (your last visit), from the log: tasks merged, tasks that started to wait for you, run ends,
 * reviews. null if nothing happened, or if it was less than a minute ago.
 * @param {Snapshot} inst @param {number | null} t0 @param {number} now @returns {Line | null}
 */
export function since(inst: Snapshot, t0: number | null, now: number): Line | null;
/**
 * The whole pane: a header (overall state, legend, legend of the demo, what changed since the last visit), then the
 * cards. Below BORDER_COLUMNS columns, the cards lose their border.
 * @param {Snapshot} inst @param {number} now @param {number} columns
 * @param {{ animated?: boolean, fullLog?: boolean, since?: number | null, selected?: string | null, page?: number, editing?: boolean, draft?: string | null, last?: LastAction | null, unfolded?: boolean, expanded?: boolean, helpSeen?: boolean, version?: string | null, life?: import('../types/index.d.ts').Life | null, launch?: import('../types/index.d.ts').LaunchInput | null, keys?: boolean }} [options]
 * page, editing, draft and last: the page of "Your turn", the text of the detail card being edited, what is typed in its
 * field, the last action of the pane (0.16.0); unfolded: the auto-decisions have their own lines (0.26.0); expanded, helpSeen: the whole
 * detail card, no help note in it any more (0.26.0); version: the version of the plugin, after ORCHESTRE in the header (0.26.0), null
 * when plugin.json cannot be read; life: the signs of life of the tasks in progress and the limit reached (0.27.0), null: no sign, as in 0.26.0;
 * launch: the configuration and the choice the launch card reads (0.28.0), null: the last run gives the mode and the parallelism, else `phase` and 4;
 * keys: false on a surface without shortcuts (0.28.0, see hasKeys): no reminder of the keys 1 to 9, l and x in the texts; true, as in 0.27.0
 * @returns {{ header: Line[], cards: Card[], borders: boolean, selection: string | null }}
 */
export function pane(inst: Snapshot, now: number, columns: number, { animated, fullLog, since: t0, selected, page, editing, draft, last, unfolded, expanded, helpSeen, version, life, launch, keys }?: {
    animated?: boolean;
    fullLog?: boolean;
    since?: number | null;
    selected?: string | null;
    page?: number;
    editing?: boolean;
    draft?: string | null;
    last?: LastAction | null;
    unfolded?: boolean;
    expanded?: boolean;
    helpSeen?: boolean;
    version?: string | null;
    life?: import("../types/index.d.ts").Life | null;
    launch?: import("../types/index.d.ts").LaunchInput | null;
    keys?: boolean;
}): {
    header: Line[];
    cards: Card[];
    borders: boolean;
    selection: string | null;
};
/**
 * The card of a plan closed by the pilot (0.16.1): what closing it changed, what is left open, the PR draft and Reopen.
 * @param {Snapshot} inst @param {number} now @param {number} columns @returns {Card}
 */
export function closedCard(inst: Snapshot, now: number, columns: number): Card;
/** The status line when the banner is hidden and something is left to do: "orchestre ✓ 5/5 · ⚑ 3". @param {Snapshot} inst @param {number} now */
export function statusLine(inst: Snapshot, now: number): string | null;
/**
 * The state as text, where nothing is drawn (`/progress text`, pane refused): the version, the banner, then the cards.
 * @param {Snapshot} inst @param {number} now @param {string | null} [version] @param {import('../types/index.d.ts').Life | null} [life]
 * @param {import('../types/index.d.ts').LaunchInput | null} [launch] @param {boolean} [keys] false on a surface without shortcuts (0.28.0, see hasKeys)
 */
export function stateText(inst: Snapshot, now: number, version?: string | null, life?: import("../types/index.d.ts").Life | null, launch?: import("../types/index.d.ts").LaunchInput | null, keys?: boolean): string;
/**
 * Draft of a PR description, put in the prompt, never sent. The reviews and the auto-decisions as task lists (0.16.0):
 * those done are ticked, to check in the pull request; those moved to tickets join the tickets of HANDOFF.md.
 * @param {Snapshot} inst @param {number} now
 */
export function prText(inst: Snapshot, now: number): string;
/**
 * What deserves a notification between two reads: run started or finished, phase finished, task that needs a human,
 * blocked or failed, new review, stop issue. Nothing at the first read.
 * @param {Snapshot | null} before @param {Snapshot} after @returns {string[]}
 */
export function changes(before: Snapshot | null, after: Snapshot): string[];
/** @typedef {import('../types/index.d.ts').Snapshot} Snapshot */
/** @typedef {import('../types/index.d.ts').TaskView} TaskView */
/** @typedef {import('../types/index.d.ts').PhaseView} PhaseView */
/** @typedef {import('../types/index.d.ts').RunView} RunView */
/** @typedef {import('../types/index.d.ts').Piece} Piece */
/** @typedef {import('../types/index.d.ts').Line} Line */
/** @typedef {import('../types/index.d.ts').Card} Card */
/** @typedef {import('../types/index.d.ts').YourTurnItem} YourTurnItem */
/** @typedef {import('../types/index.d.ts').IssueView} IssueView */
/** @typedef {import('../types/index.d.ts').IssueOptionView} IssueOptionView */
/** @typedef {import('../types/index.d.ts').LastAction} LastAction */
export const FORMAT: "orchestre-progress/4";
export const FORMATS: string[];
export const LEGACY_FORMATS: string[];
export const STATUSES: string[];
export const SILENCE_MS: number;
export const QUIET_MS: number;
export const CALM_MS: number;
export const IMPORTANT_TOAST_MS: 15000;
export function hasKeys(surface: unknown): boolean;
export const DETAILS_GAP: "   ";
export const DETAILS_LABEL: "\u2922 Details";
export const HIDE_GAP: " ";
export const HIDE_LABEL: "\u2715 Hide";
export const DETAILS_RESERVE: number;
export const HIDE_RESERVE: number;
export function formatOf(raw: unknown): string | null;
export function runInProgress(inst: Snapshot): import("../types/index.d.ts").RunView | null;
export function runStartedSince(inst: Snapshot | null, since: number): boolean;
export function silent(inst: Snapshot, now: number): boolean;
export function activeRun(inst: Snapshot, now: number): import("../types/index.d.ts").RunView | null;
export function inProgress(inst: Snapshot, now: number): import("../types/index.d.ts").TaskView[];
export function needsSomeone(inst: Snapshot, now: number): (/** @param {TaskView} t */ t: TaskView) => boolean;
export function column(s: string, n: number): string;
export const IMAGE_MS: 150;
export const NEWS_MS: 10000;
export function wheel(m: number): string;
export function spin(m: number): string;
export function width(l: Line): number;
export const SHORT_LOG: 6;
export function isNow(it: {
    moment: string;
}): boolean;
export function runWaits(inst: Snapshot, now: number): IssueView[];
export function noEntry(option: string): string;
export function recommendedOf(p: IssueView): import("../types/index.d.ts").IssueOptionView | null;
export function acceptable(inst: Snapshot): {
    issue: string;
    option: string;
}[];
export const PAGE_SIZE: 9;
export function pageOf(count: number, page: number): number;
export const CLOSE_LABEL: "\u2715 Close";
export const DONE_LABEL: "\u2713 Done";
export const ALL_DONE_LABEL: "\u2713 All done";
export const TICKET_LABEL: "\u2192 Ticket";
export const EDIT_LABEL: "\u270E Edit text";
export const SAVE_LABEL: "Save";
export const CANCEL_LABEL: "Cancel";
export const UNDO_LABEL: "Undo";
export const CLOSE_PLAN_LABEL: "Close the plan";
export const REOPEN_LABEL: "Reopen";
export const OTHER_LABEL: "Other\u2026";
export const ASK_LABEL: "Ask Claude";
export const LATER_LABEL: "Decide later";
export const DID_LABEL: "\u2713 I did it";
export function bracketed(label: string): string;
export const LAUNCH_MODES: string[];
export const MAX_PARALLELISM: 8;
export function nextMode(mode: string): string;
export function nextParallelism(n: number): number;
export const COMMAND_LABEL: "Command in the prompt";
export function runLabel(n: number): string;
export namespace LAUNCH_NOTES {
    let idle: string;
    let sent: string;
    let busy: string;
    let failed: string;
}
export const RECEIPT_PREFIX: "receipt-";
export function receiptId(n: number): string;
export function receiptRun(id: unknown): number | null;
export const receiptEnds: string[];
export function plainText(l: Line): string;
export function isImportant(m: string): boolean;
export type Snapshot = import("../types/index.d.ts").Snapshot;
export type TaskView = import("../types/index.d.ts").TaskView;
export type PhaseView = import("../types/index.d.ts").PhaseView;
export type RunView = import("../types/index.d.ts").RunView;
export type Piece = import("../types/index.d.ts").Piece;
export type Line = import("../types/index.d.ts").Line;
export type Card = import("../types/index.d.ts").Card;
export type YourTurnItem = import("../types/index.d.ts").YourTurnItem;
export type IssueView = import("../types/index.d.ts").IssueView;
export type IssueOptionView = import("../types/index.d.ts").IssueOptionView;
export type LastAction = import("../types/index.d.ts").LastAction;
export type Moment = {
    moment: string;
    rank: number;
};
