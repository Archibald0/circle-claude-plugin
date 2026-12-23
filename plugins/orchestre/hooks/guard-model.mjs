// The real-time guard of a run (V28 of plan v1, Q5, EC3; widened in 1.1.0, D4 of plan v1-1): during a run, the mod refuses
// to any subagent of the session (a call that carries an `agentId`), not only the agents of the workflow, the commands that
// write to the remote: `git push` in each of its forms, `git send-pack`, `git subtree push`, `git http-push`, `gh pr merge`,
// `gh repo sync`, and every `gh api` request that is not a GET (a method other than GET, in any case; a field or an input
// with no `-X GET`, which makes gh send a POST; every `gh api graphql` call). The `deny` rules of
// skills/install/settings.local.template.json refuse the same commands in their usual forms, and `gh api` only with an
// explicit write method, so that a rule never blocks the user's own reads. Where a rule matches, it stays the guard: this
// one adds a refusal that tells the agent what to do instead, and holds where the rules are missing from a project's
// settings or do not reach. It refuses, it never rewrites a command; a write outside a task's owned_files is not its
// concern (Q5). Pure functions, without $: hooks/register.tsx calls them, tests/mod-progress.test.mjs tests them and
// compares DENY_RULES with the template.
//
// A command is read the way a shell splits it, not as a text: spaces, quotes, a path to git, options before the verb (`git
// -C <dir>`, `-c`, `--git-dir`, `--work-tree`; for gh, any option it reads there, `gh -X PUT api …`), any simple command of
// the line (after `;`, `&&`, `||`, `|`, a newline, in `( )`, `$( )`, backquotes, the script of `sh -c` after its options
// and `--`, `eval`, behind `env`, `sudo`, `nohup`, `timeout`…), and an alias set by `git -c alias.<name>=push`. A git or gh
// verb that still holds `$` or a backquote after that reading is built by an expansion the guard cannot know: it is refused
// (fail closed), and so are a `git subtree` command, or an option before it, that an expansion builds (`git subtree -$o lib
// push`: it may be `-P`), and every `gh api` call in which a word between `gh` and `api`, or after `api` (the endpoint, an
// option or its value), holds `$` or a backquote, quoted or not, even when it would be a GET (`gh api repos/$o`, `gh api
// "repos/$owner/pulls"`, `gh api repos/o/r/pulls -H "$t"`, `gh -R "$r" api repos/o/r`): unquoted, the expansion may add `-X
// PUT`, and the guard cannot tell a quoted one from it. The guard reads an unquoted brace expansion both as bash and zsh
// expand it and as a shell that does not expand it, such as dash, and refuses the command when either reading gives one it
// refuses (`git {push,origin}` and `git -C {a,status} push` are refused, `git add src/{a,b}.ts` passes). It also reads the
// braces of a zsh group stuck to its command (`{git push}`) and the prefixes only zsh reads (`noglob`, `nocorrect`, `-`,
// `=git`). A brace expansion it does not expand (a sequence such as `{1..3}`, an expansion inside another, one over a size
// limit, an empty alternative, braces that do not pair) is refused, fail closed, where it may change the verb of a git or
// gh command, and in any word of `gh api`. It reads the body of a function in both spellings (`f() { git push; }` and
// `function f { git push; }`) and that of a named coprocess (`coproc f { git push; }`, `coproc f if git push; then :; fi`). A text that only names a
// push (an `echo`, a `grep`, a commit message, the body of a quoted heredoc) is not refused, nor is another verb whose
// argument is `push` (`git stash push`).
//
// It does not see a command it refuses in a script file or a program (node, python…), in a script a shell reads from its
// input (a heredoc, a here-string, a pipe), behind a program built by an expansion (`$x push`; a git or gh verb built by
// one is refused), behind a program that runs its arguments and that the guard does not unwrap (`find -exec`, `watch`…),
// through a git alias from a config file, from `GIT_CONFIG_*` variables or through another alias, or through a `gh`
// alias, nor one that an unquoted expansion that holds spaces, or nothing, gives in an option before the verb of a git
// command or of a gh command other than `gh api`, or in its value (`git -C $d status`, `git subtree -P $d split`),
// except a value, quoted or not, given in the next word to `--attr-source` or `--shallow-file` of git, or to an option
// of gh other than `-R`, `--repo` and `--hostname`, before the first word of the command or between `pr` or `repo` and
// its subcommand: that one is refused (`git --attr-source $x`, `gh pr --admin $x`), nor one after such an option whose
// name an expansion builds (`git -$o x push`), nor in another form only zsh reads (`repeat 1 git push`), nor during
// a run of a plan other than the one the mod follows.
//
// Nothing in orchestre refuses an HTTP client such as `curl`, a `gh` alias, or the other `gh` commands that write to the
// remote (`gh release create`, `gh pr close`, `gh pr edit`, `gh repo delete`, `gh workflow run`…): for these, only
// Claude Code's permission mode stands, and what its auto mode does with them has not been checked.

/**
 * The `deny` rules of the settings template that are commands: the guard refuses each of them (tests/mod-progress.test.mjs).
 * The `gh api` globs cover an explicit write method only (`P…` for POST, PUT and PATCH, `D…` for DELETE): a rule binds the
 * user's own sessions too, so the requests a field or an input makes a POST, and `gh api graphql`, are left to the guard.
 */
export const DENY_RULES = ['Bash(git push *)', 'Bash(git -C * push *)', 'Bash(git -c * push *)', 'Bash(git --git-dir* push *)', 'Bash(git --work-tree* push *)', 'Bash(gh pr merge *)',
  'Bash(git send-pack *)', 'Bash(git subtree push *)', 'Bash(git http-push *)', 'Bash(gh repo sync *)',
  'Bash(gh api *-X P*)', 'Bash(gh api *-X D*)', 'Bash(gh api *--method P*)', 'Bash(gh api *--method D*)', 'Bash(gh api *--method=P*)', 'Bash(gh api *--method=D*)']

/** What the agent reads, as the error of its tool call: why, and what to do instead. */
export const REFUSALS = {
  data: "orchestre: this command names real data the project protects (`real_data` of the plan's orchestre.config.json), which is refused to the agents during a run: reading or writing production or personal data is the user's, never an agent's. Do not reach it in another form, nor hide its name. Work on test data, or leave the step for the user and say in your report what it should do. A text that only names it (a commit message, a search) is refused too: leave the name out.",
  push: "orchestre: `git push` is refused to the agents during a run, as the deny rules of the settings refuse it: pushing is the user's, never an agent's. Do not push in another form. Commit on your branch and say in your report what is left to push.",
  merge: "orchestre: `gh pr merge` is refused to the agents during a run, as the deny rules of the settings refuse it: merging a pull request is the user's, never an agent's. Do not merge it in another form. Leave the pull request open and say in your report that it waits for the user.",
  remote: "orchestre: this `gh` request writes to the remote or may write to it (`gh api` with a method other than GET, with a field or an input and no `-X GET`, or with an expansion in a word: `$`, a backquote, a sequence such as `{1..3}`; `gh api graphql`, `gh repo sync`), which is refused to the agents during a run: writing to the remote is the user's, never an agent's. Do not write to it in another form. For a read through `gh api`, write each value literally, without a variable, a command substitution or a brace expansion. Leave the remote write for the user and say in your report what it should do.",
}

const DEPTH = 8
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
// Words of the shell before the command they run
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', 'coproc', '!', '{'])
// The words that open a compound command whose first command follows them: after `coproc`, the word before one is a name
const COMPOUND = new Set(['if', 'while', 'until'])
// Commands that run the one after them; for each, its options that take the next word as their value
const WRAPPERS = {
  env: ['-u', '--unset', '-C', '--chdir'],
  sudo: ['-u', '-g', '-C', '-D', '-h', '-p', '-U', '-r', '-t', '-T'],
  nice: ['-n', '--adjustment'],
  timeout: ['-s', '--signal', '-k', '--kill-after'],
  xargs: ['-I', '-L', '-n', '-P', '-d', '-E', '-s', '-a'],
  time: [], command: [], builtin: [], nohup: [], exec: ['-a'],
  // Those only zsh reads
  noglob: [], nocorrect: [], '-': [],
}
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh'])
// The long options of these shells that take the next word as their value (`-o`, `+o`, `-O`, `+O` are read in a cluster)
const SHELL_VALUES = new Set(['--rcfile', '--init-file'])
const GIT_VALUES = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source', '--shallow-file'])
// The options gh knows before its command that take no value: any other one of two characters (`-X`), or a long one with no
// `=`, takes the next word, whether gh knows it there or not (`gh -X PUT api …`, `gh pr -s 1 merge`)
const GH_FLAGS = new Set(['--help', '--version'])
// The options whose value, when an expansion builds it, is refused as a verb would be: of git, these two; of gh, all but these
// three. 1.0.0 did not know that they take a value: it read it as a word of the command and refused it there (W08 of plan v1-1)
const GIT_REFUSED = new Set(['--attr-source', '--shallow-file'])
const GH_PASSED = new Set(['-R', '--repo', '--hostname'])
// `gh api`: its short options that take a value (in a cluster, the rest of the word or the next word), its long ones, and
// those that give the request a body, which makes it a POST unless a method is given
const API_SHORT = 'XfFHqtp'
const API_LONG = new Set(['--method', '--raw-field', '--field', '--input', '--header', '--jq', '--template', '--hostname', '--preview', '--cache'])
const API_BODY = new Set(['f', 'F', '--raw-field', '--field', '--input'])
// `git subtree`: its options that take a value; git also takes a long option abbreviated
const SUBTREE_SHORT = 'Pmb'
const SUBTREE_LONG = ['--prefix', '--message', '--onto', '--branch', '--annotate']
// What stands in a word for a brace expansion the guard does not make, with a character no shell command holds: SEQUENCE for
// the words of a sequence (`{1..3}`) or the descriptor of `{fd}>`, CUT for any words at all
const SEQUENCE = '\0', CUT = '\0\0'
// The most words the guard makes of one word, and the most unquoted braces and commas it reads in it
const BRACES_MAX = 256

/** The index of the `)` that closes the `(` before `i`, quotes skipped. @param {string} s @param {number} i */
function closing(s, i) {
  let depth = 1
  while (i < s.length) {
    const c = s[i]
    if (c === '\\') { i += 2; continue }
    if (c === "'") { const j = s.indexOf("'", i + 1); i = j < 0 ? s.length : j + 1; continue }
    if (c === '"') { i++; while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1; i++; continue }
    if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
    i++
  }
  return s.length
}
/** The index of the backquote that closes the one before `i`. @param {string} s @param {number} i */
function backquote(s, i) {
  while (i < s.length && s[i] !== '`') i += s[i] === '\\' ? 2 : 1
  return Math.min(i, s.length)
}
/** What runs inside a text the shell expands (a heredoc body that is not quoted): its $( ) and backquotes. @param {string} s @param {number} depth */
function substitutions(s, depth) {
  /** @type {string[][]} */
  const out = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue }
    if (s[i] === '$' && s[i + 1] === '(') { const j = closing(s, i + 2); out.push(...commandsOf(s.slice(i + 2, j), depth + 1)); i = j }
    else if (s[i] === '`') { const j = backquote(s, i + 1); out.push(...commandsOf(s.slice(i + 1, j), depth + 1)); i = j }
  }
  return out
}

/**
 * The words an unquoted brace expansion makes of a word, in the shell's order: `a{b,c}` gives `ab` and `ac`; a brace pair
 * with no comma of its own stays as it is (`{owner}`, `@{0}`). What the guard does not expand is marked, never dropped: a
 * sequence, quoted dots included (zsh reads them), with SEQUENCE; with CUT, an expansion inside another, the words over
 * BRACES_MAX, a word whose braces do not pair, and one that gives an empty word (bash drops it, zsh keeps it).
 * @param {string} word @param {number[]} live the places of its unquoted `{`, `}` and `,` @returns {string[]}
 */
function expanded(word, live) {
  if (live.length > BRACES_MAX) return [CUT + word]
  // The pairs that expand, in order; for each, the place of its `{`, those of its own commas, that of its `}`
  /** @type {[number, ...number[]][]} */
  const pairs = []
  /** @type {[number, ...number[]][]} */
  const open = []
  let unpaired = false
  for (const i of live) {
    if (word[i] === '{') open.push([i])
    else if (word[i] === ',') open[open.length - 1]?.push(i)
    else {
      const p = open.pop()
      if (!p) { unpaired = true; continue }
      p.push(i)
      if (p.length === 2 && !word.slice(p[0], i).includes('..')) continue
      if (pairs.some(q => q[0] > p[0])) return [CUT + word]
      pairs.push(p)
    }
  }
  if ((unpaired || open.length) && live.some(i => word[i] === ',')) return [CUT + word]
  // No expansion: the word as it is, a quoted empty one (`sudo -p '' git status`) included
  if (!pairs.length) return [word]
  /** @param {number} k @param {number} from @returns {Generator<string>} */
  function * make(k, from) {
    const p = pairs[k]
    if (!p) { yield word.slice(from); return }
    const head = word.slice(from, p[0]), stops = p.slice(1), end = /** @type {number} */ (stops[stops.length - 1]) + 1
    const parts = stops.length === 1 ? [SEQUENCE + word.slice(p[0], end)] : stops.map((stop, n) => word.slice(/** @type {number} */ (p[n]) + 1, stop))
    for (const part of parts) for (const tail of make(k + 1, end)) yield head + part + tail
  }
  /** @type {string[]} */
  const out = []
  for (const w of make(0, 0)) {
    if (!w) return [CUT + word]
    if (out.length === BRACES_MAX) { out.push(CUT); break }
    out.push(w)
  }
  return out
}

/**
 * A word as it is written, quotes removed, with the places of its unquoted `{`, `}` and `,` that a brace expansion reads.
 * @typedef {{ text: string, live: number[] }} Raw
 */

/** Whether a word ends with an unquoted `}` that no `{` of the word opens: it closes a zsh group. @param {Raw} w */
function closes({ text, live }) {
  if (!text.endsWith('}') || live[live.length - 1] !== text.length - 1) return false
  let open = 0
  for (const i of live.slice(0, -1)) {
    if (text[i] === '{') open++
    else if (text[i] === '}' && open) open--
  }
  return open === 0
}

/**
 * The commands zsh reads in one whose words touch the braces of a group (`{git push}`, `{ git push}`, `{a} always {b}`), those
 * braces dropped; none when no word does. A `{` opens a group where a command starts, even stuck to its first word; a `}`
 * closes one at the end of the last word. That the pair is whole is not checked: `{a; git push}` is two commands here.
 * @param {Raw[]} raw @returns {Raw[][]}
 */
function grouped(raw) {
  /** @type {Raw[][]} */
  const out = []
  /** @type {Raw[]} */
  let words = []
  let found = false, start = true
  const end = () => {
    // Each `}` that stands alone, then the one stuck to a word (`{{git push} }`)
    for (let last = words[words.length - 1]; last && closes(last); last = words[words.length - 1]) {
      found = true
      words.pop()
      if (last.text === '}') continue
      words.push({ text: last.text.slice(0, -1), live: last.live.slice(0, -1) })
      break
    }
    if (words.length) out.push(words)
    words = []
    start = true
  }
  raw.forEach((w, k) => {
    const next = raw[k + 1]
    if (w.text === 'always' && next?.live[0] === 0 && next.text[0] === '{') { end(); return }
    // The braces that open groups here (`{{git push} }` opens two)
    let n = 0
    if (start) while (w.live[n] === n && w.text[n] === '{') n++
    if (n) found = true
    const text = w.text.slice(n)
    if (n && !text) return
    words.push({ text, live: w.live.slice(n).map(i => i - n) })
    start &&= KEYWORDS.has(text) || text === 'time'
  })
  end()
  return found ? out : []
}

/** Whether a word is the reserved word `{`, not a quoted one, which is a name. @param {Raw | undefined} w */
const opens = w => w?.text === '{' && w.live.length === 1

/**
 * The commands that start inside one, after the names of a function declared with the keyword `function` or after the name of
 * a coprocess: each as the words from its body on, since those names are no program (`function f { git push` runs `git push`).
 * The body of a function opens at the first `{` that stands alone (zsh takes several names, or none), or at a shell keyword
 * right after one name (`function f if …`); with no such `{`, at the first word a `{` is stuck to. The guard reads a word
 * after `coproc` as a name right before a `{` that stands alone or a word of COMPOUND (`coproc f if …`), and as the program
 * too in the second case. A declaration inside the body of another is found too, and one after `time`, its `-p` and its `--`. Past DEPTH bodies in one command, they are not read but marked with CUT, so that the command is
 * refused.
 * @param {Raw[]} raw @returns {Raw[][]}
 */
function bodies(raw) {
  // The places where a command may start, each read once, and those of them where a body opens
  const starts = new Set([0])
  /** @type {Set<number>} */
  const found = new Set()
  const opensAt = (/** @type {number} */ at) => { found.add(at); starts.add(at) }
  for (const [k, w] of raw.entries()) {
    if (found.size > DEPTH) return [[{ text: CUT, live: [] }]]
    if (w.text === 'always' && raw[k + 1]?.live[0] === 0) starts.add(k + 1)
    if (!starts.has(k)) continue
    // The braces of a zsh group may be stuck to the word (`{function f { git push; }; f}`)
    let n = 0
    while (w.live[n] === n && w.text[n] === '{') n++
    const text = w.text.slice(n)
    if (text === 'function') {
      const rest = raw.slice(k + 1)
      const alone = rest.findIndex(opens), body = alone < 0 ? rest.findIndex(x => x.live[0] === 0 && x.text[0] === '{') : alone
      if (body >= 0) opensAt(k + 1 + body)
      if (KEYWORDS.has(raw[k + 2]?.text ?? '')) opensAt(k + 2)
    } else if (text === 'time') {
      // Its option `-p` and the `--` that ends its options, in that order
      let at = k + 1
      if (raw[at]?.text === '-p') at++
      if (raw[at]?.text === '--') at++
      starts.add(at)
    }
    else if (!text || KEYWORDS.has(text)) starts.add(k + 1)
    if (text === 'coproc' && (opens(raw[k + 2]) || COMPOUND.has(raw[k + 2]?.text ?? ''))) opensAt(k + 2)
  }
  return [...found].map(at => raw.slice(at))
}

/**
 * The simple commands of a shell line, each as its list of words, quotes removed; what runs in `$( )`, backquotes and the
 * expanded body of a heredoc counts too. Shells do not read an unquoted brace alike, so a command that holds one is given in
 * each reading: with and without the braces of a zsh group, each as written (dash) and expanded (bash, zsh). The body of a
 * function or of a named coprocess is given on its own too. Not a shell: enough to find the verb of each command.
 * @param {unknown} src @param {number} [depth] @returns {string[][]}
 */
export function commandsOf(src, depth = 0) {
  /** @type {string[][]} */
  const out = []
  if (typeof src !== 'string' || depth > DEPTH) return out
  /** @type {Raw[]} */
  let words = []
  /** @type {string | null} */
  let word = null
  // The places in `word` of the unquoted `{`, `}` and `,` a brace expansion reads, and how many `${` are open: none is read there
  /** @type {number[]} */
  let live = []
  let params = 0
  let dropNext = false
  /** @type {{ delimiter: string, strip: boolean, quoted: boolean }[]} */
  let heredocs = []
  const endWord = () => {
    if (word !== null) { if (dropNext) dropNext = false; else words.push({ text: word, live }) }
    word = null
    live = []
  }
  const endCommand = () => {
    endWord()
    dropNext = false
    if (words.length) {
      for (const raw of [words, ...bodies(words)].flatMap(c => [...grouped(c), c])) {
        const written = raw.map(w => w.text), made = raw.flatMap(w => expanded(w.text, w.live))
        if (made.length !== written.length || made.some((w, k) => w !== written[k])) out.push(written)
        out.push(made)
      }
    }
    words = []
  }
  const nested = (/** @type {string} */ text) => { out.push(...commandsOf(text, depth + 1)) }
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '\\') {
      if (src[i + 1] !== '\n') word = (word ?? '') + (src[i + 1] ?? '')
      i += 2
      continue
    }
    if (c === "'") {
      const j = src.indexOf("'", i + 1), end = j < 0 ? src.length : j
      word = (word ?? '') + src.slice(i + 1, end)
      i = end + 1
      continue
    }
    if (c === '"') {
      word = word ?? ''
      i++
      while (i < src.length && src[i] !== '"') {
        const d = src[i]
        if (d === '\\' && i + 1 < src.length) { const e = src[i + 1]; word += '$`"\\'.includes(e) ? e : e === '\n' ? '' : d + e; i += 2; continue }
        if (d === '$' && src[i + 1] === '(') { const j = closing(src, i + 2); nested(src.slice(i + 2, j)); word += src.slice(i, j + 1); i = j + 1; continue }
        if (d === '`') { const j = backquote(src, i + 1); nested(src.slice(i + 1, j)); word += src.slice(i, j + 1); i = j + 1; continue }
        word += d
        i++
      }
      i++
      continue
    }
    // What a substitution runs is read as commands of its own; its text stays in the word, so that a verb it builds shows
    if (c === '$' && src[i + 1] === '(') { const j = closing(src, i + 2); nested(src.slice(i + 2, j)); word = (word ?? '') + src.slice(i, j + 1); i = j + 1; continue }
    if (c === '`') { const j = backquote(src, i + 1); nested(src.slice(i + 1, j)); word = (word ?? '') + src.slice(i, j + 1); i = j + 1; continue }
    if (c === '#' && word === null) { while (i < src.length && src[i] !== '\n') i++; continue }
    if (c === '<' && src[i + 1] === '<' && src[i + 2] !== '<') {
      // A heredoc: its delimiter now, its body after the end of the line
      endWord()
      i += 2
      const strip = src[i] === '-'
      if (strip) i++
      while (src[i] === ' ' || src[i] === '\t') i++
      let delimiter = '', quoted = false
      while (i < src.length && !' \t\n;&|()<>'.includes(src[i])) {
        const q = src[i]
        if (q === "'" || q === '"') { quoted = true; const j = src.indexOf(q, i + 1), end = j < 0 ? src.length : j; delimiter += src.slice(i + 1, end); i = end + 1; continue }
        if (q === '\\') { quoted = true; delimiter += src[i + 1] ?? ''; i += 2; continue }
        delimiter += q
        i++
      }
      if (delimiter) heredocs.push({ delimiter, strip, quoted })
      continue
    }
    if (c === '<' || c === '>') {
      // A redirection: a file descriptor before it and its target after it are not words of the command. `{fd}>` is a
      // descriptor for bash 4.1 and zsh, a word for bash 3.2: marked, since it may be there or not
      if (word !== null && /^\d+$/.test(word)) word = null
      else {
        if (word !== null && /^\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(word)) { word = SEQUENCE + word; live = [] }
        endWord()
      }
      while (src[i] === '<' || src[i] === '>' || src[i] === '&' || src[i] === '|') i++
      dropNext = true
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r') { endWord(); i++; continue }
    if (c === '\n') {
      endCommand()
      i++
      for (const h of heredocs) {
        const start = i
        while (i < src.length) {
          const eol = src.indexOf('\n', i), end = eol < 0 ? src.length : eol
          const line = src.slice(i, end)
          i = end + 1
          if ((h.strip ? line.replace(/^\t+/, '') : line) === h.delimiter) break
        }
        if (!h.quoted) out.push(...substitutions(src.slice(start, i), depth))
      }
      heredocs = []
      continue
    }
    if (c === ';' || c === '&' || c === '|' || c === '(' || c === ')') { endCommand(); i++; continue }
    word = word ?? ''
    if (c === '$' && src[i + 1] === '{') { params++; word += '${'; i += 2; continue }
    if (params) { if (c === '}') params-- } else if (c === '{' || c === '}' || c === ',') live.push(word.length)
    word += c
    i++
  }
  endCommand()
  return out
}

/** The name of a program, from its path, or from the `=git` zsh reads as the path of git. @param {string} w */
const nameOf = w => w.replace(/^(.*\/|=)/, '').toLowerCase()

/** A word that holds a brace expansion the guard did not make: it may stand for several words. @param {unknown} w */
const vague = w => typeof w === 'string' && w.includes(SEQUENCE)

/** The words of a command from the program it runs: keywords, assignments and wrappers dropped. @param {string[]} words */
function program(words) {
  const w = [...words]
  for (let n = 0; n < 32 && w.length; n++) {
    const head = /** @type {string} */ (w[0])
    if (KEYWORDS.has(head) || ASSIGNMENT.test(head)) { w.shift(); continue }
    const name = nameOf(head)
    const values = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[/** @type {keyof typeof WRAPPERS} */ (name)] : null
    if (!values) return w
    w.shift()
    // An option, or the value of one, that the guard cannot expand may hold the program: it stands for it
    while (w.length && (/** @type {string} */ (w[0]).startsWith('-') || (name === 'env' && ASSIGNMENT.test(/** @type {string} */ (w[0]))))) {
      const o = /** @type {string} */ (w[0])
      if (vague(o)) return w
      w.shift()
      if (o === '--') break
      if (values.includes(o)) { if (vague(w[0])) return w; w.shift() }
    }
    if (name === 'timeout' && !vague(w[0])) w.shift()
  }
  return w
}

/** A word an expansion builds: it still holds `$`, a backquote or a brace expansion after the shell reading. @param {unknown} w */
const built = w => typeof w === 'string' && (/[$`]/.test(w) || vague(w))

/**
 * An option word that an expansion builds before its value: its name up to `=` (`--pre$x=lib`), or the letters of a short
 * cluster up to the first one that takes a value (`-q$x`; not `-P$x`, whose `$x` is the value of `-P`). Fail closed: the
 * expansion may give an option that takes the next word. @param {string} a @param {string} values
 */
function builtOption(a, values) {
  if (a.length < 2 || !a.startsWith('-')) return false
  if (a.startsWith('--')) return built(a.split('=', 1)[0])
  const k = [...a.slice(1)].findIndex(c => values.includes(c))
  return built(k < 0 ? a : a.slice(0, k + 2))
}

/**
 * The script a shell runs from `-c`: the first operand after its options, which `--` or `-` end; an `o` or `O` of a
 * cluster (`-o`, `+O`, `-eo`) and `--rcfile`, `--init-file` take the next word as their value. Undefined without `-c` (a
 * script file, or the input). @param {string[]} args @returns {string | undefined}
 */
function scriptOf(args) {
  let c = false
  for (let i = 0; i < args.length; i++) {
    const a = /** @type {string} */ (args[i])
    if (a === '--' || a === '-') return c ? args[i + 1] : undefined
    if (a.startsWith('--')) { if (SHELL_VALUES.has(a)) i++; continue }
    if (/^[-+]./.test(a)) {
      if (a[0] === '-' && a.includes('c')) c = true
      i += (a.match(/[oO]/g) ?? []).length
      continue
    }
    return c ? a : undefined
  }
  return undefined
}

/**
 * The verb of a git command, after its options; with the aliases its `-c alias.<name>=…` and `--config-env
 * alias.<name>=<variable>` set, their names read as git reads them, case aside. `open`: a `-c` or `--config-env` whose key
 * an expansion builds, so that it may set any alias. A value of GIT_REFUSED an expansion builds stands for the verb.
 * @param {string[]} args
 */
function gitVerb(args) {
  /** @type {Record<string, string>} */
  const aliases = {}
  let open = false
  for (let i = 0; i < args.length; i++) {
    let a = /** @type {string} */ (args[i])
    /** @type {string | null} */
    let v = null
    if (GIT_VALUES.has(a)) v = args[++i] ?? ''
    else if (a.startsWith('--config-env=')) { v = a.slice('--config-env='.length); a = '--config-env' }
    if (v !== null) {
      if (GIT_REFUSED.has(a) && built(v)) return { verb: v, rest: args.slice(i + 1), alias: undefined, open }
      if (a === '-c' || a === '--config-env') {
        const eq = v.indexOf('=')
        const key = eq < 0 ? v : v.slice(0, eq), value = eq < 0 ? '' : v.slice(eq + 1)
        const m = /^alias\.(.+)$/is.exec(key)
        // The value of --config-env names a variable: what its alias runs is not known
        if (built(key)) open = true
        else if (m) aliases[/** @type {string} */ (m[1]).toLowerCase()] = a === '-c' ? value : `$${value}`
      }
      continue
    }
    if (a.startsWith('-')) continue
    const name = a.toLowerCase()
    return { verb: a, rest: args.slice(i + 1), alias: Object.hasOwn(aliases, name) ? aliases[name] : undefined, open }
  }
  return null
}

/** The command of `git subtree` (`add`, `split`, `push`…): its first word that is not an option or an option's value. @param {string[]} args */
function subtreeCommand(args) {
  for (let i = 0; i < args.length; i++) {
    const a = /** @type {string} */ (args[i])
    if (a === '--') return args[i + 1]
    // An option an expansion builds may take the next word (`-$o lib push` with o=P): it stands for the command, built
    // So does a brace expansion the guard cannot make, in an option or in its value: it may give the command
    if (vague(a) || builtOption(a, SUBTREE_SHORT)) return a
    if (a.length < 2 || !a.startsWith('-')) return a
    // The first short option of a cluster that takes a value takes the rest of the word, or the next word when it ends it
    // (`-P lib`, `-qP lib`; `-Plib` holds it)
    const takes = a.startsWith('--') ? !a.includes('=') && SUBTREE_LONG.some(o => o.startsWith(a)) : [...a.slice(1)].findIndex(c => SUBTREE_SHORT.includes(c)) === a.length - 2
    if (takes && vague(args[++i])) return args[i]
  }
  return undefined
}

/** A git verb, and the words after it, that push: `push`, `send-pack`, `http-push`, `subtree push`, or a verb an expansion builds. @param {string} verb @param {string[]} rest */
function gitPushes(verb, rest) {
  if (verb === 'push' || verb === 'send-pack' || verb === 'http-push' || built(verb)) return true
  if (verb !== 'subtree') return false
  const command = subtreeCommand(rest)
  return command === 'push' || built(command)
}

/** The path of a `gh api` endpoint, lower case: without its scheme and host, its leading slashes and a GHES `api/`. @param {string} e */
const pathOf = e => e.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').replace(/^\/+/, '').replace(/^api\//i, '').toLowerCase()

/**
 * Whether the words of a `gh api` call but `gh` and `api`, those before `api` included since gh reads them alike (`gh -X PUT
 * api …`), make a request that is not a GET: a method other than GET, in any case, even when a later one is GET
 * (`-X{PUT,GET}` gives both); a field or an input without a method (gh then sends a POST); the GraphQL endpoint, whatever the
 * method. Fail closed: a word that holds an expansion, wherever it stands in it. The shell splits an unquoted one that holds
 * spaces, so `repos/$o` may add `-X PUT`, and a quoted one reads the same here (W04G of plan v1-1).
 * @param {string[]} args
 */
function apiWrites(args) {
  if (args.some(built)) return true
  /** @type {string[]} */
  const operands = []
  let get = false, body = false
  /** Whether a method is not GET. @param {string} m */
  const writes = m => { get = true; return m.toUpperCase() !== 'GET' }
  for (let i = 0; i < args.length; i++) {
    const a = /** @type {string} */ (args[i])
    if (a === '--') { operands.push(...args.slice(i + 1)); break }
    if (a.startsWith('--')) {
      const eq = a.indexOf('='), name = eq < 0 ? a : a.slice(0, eq)
      if (!API_LONG.has(name)) continue
      const value = eq < 0 ? args[++i] ?? '' : a.slice(eq + 1)
      if (name === '--method' && writes(value)) return true
      if (API_BODY.has(name)) body = true
      continue
    }
    if (a.length > 1 && a.startsWith('-')) {
      const k = [...a.slice(1)].findIndex(c => API_SHORT.includes(c)) + 1
      if (k === 0) continue
      const o = /** @type {string} */ (a[k]), stuck = a.slice(k + 1).replace(/^=/, '')
      const value = stuck || (args[++i] ?? '')
      if (o === 'X' && writes(value)) return true
      if (API_BODY.has(o)) body = true
      continue
    }
    operands.push(a)
  }
  if (body && !get) return true
  return operands.some(e => pathOf(e).replace(/[?#].*$/, '').replace(/\/+$/, '') === 'graphql')
}

/** @param {string[]} words @param {number} depth @returns {'push' | 'merge' | 'remote' | null} */
function kindOf(words, depth) {
  const w = program(words)
  if (!w.length) return null
  // A program the guard cannot expand may be git; a sequence alone gives no word a push could hold (`n=({1..3})`)
  if (vague(w[0])) return w.length > 1 || /** @type {string} */ (w[0]).includes(CUT) ? 'push' : null
  const name = nameOf(/** @type {string} */ (w[0]))
  if (SHELLS.has(name)) return kindIn(scriptOf(w.slice(1)), depth + 1)
  if (name === 'eval') return kindIn(w.slice(1).join(' '), depth + 1)
  // A verb an expansion builds is refused (fail closed); the program word and the arguments are not read that way
  if (name === 'git') {
    const args = w.slice(1), g = gitVerb(args)
    // A brace expansion the guard cannot make, up to the verb, may give another one
    if ((g ? args.slice(0, args.length - g.rest.length) : args).some(vague)) return 'push'
    if (!g) return null
    // A git command wins over an alias of the same name
    if (gitPushes(g.verb, g.rest) || g.open) return 'push'
    if (g.alias === undefined) return null
    const alias = g.alias.trim()
    if (alias.startsWith('!')) return kindIn(alias.slice(1), depth + 1)
    const [first = '', ...more] = alias.split(/\s+/)
    return gitPushes(first, [...more, ...g.rest]) ? 'push' : null
  }
  if (name === 'gh') {
    const args = w.slice(1)
    /** @type {number[]} */
    const at = []
    for (let i = 0; i < args.length && at.length < 2; i++) {
      const a = /** @type {string} */ (args[i])
      // The value of an option counts as a word when an expansion builds it, but for those of GH_PASSED
      if (/^-([^-]|-[^=]+)$/.test(a) && !GH_FLAGS.has(a)) { if (built(args[++i]) && !GH_PASSED.has(a)) at.push(i) }
      // gh skips an empty word (`gh "" pr merge`)
      else if (a && !a.startsWith('-')) at.push(i)
    }
    // The first two words that count, and the words read to find each
    const [first = args.length, second = args.length] = at
    const verb = args[first], sub = args[second]
    const before = args.slice(0, first + 1), between = args.slice(first + 1, second + 1)
    const unsure = built(verb) || before.some(vague)
    // An option an expansion builds may take the next word as its value: `api` may then be the verb further on
    if (verb === 'api' ? apiWrites([...args.slice(0, first), ...args.slice(first + 1)]) : (unsure || before.some(a => builtOption(a, 'R'))) && args.includes('api')) return 'remote'
    if (unsure) return 'merge'
    // A second word an expansion builds counts after `pr` and `repo`
    if (verb === 'pr' && (sub === 'merge' || built(sub) || between.some(vague))) return 'merge'
    if (verb === 'repo' && (sub === 'sync' || built(sub) || between.some(vague))) return 'remote'
    return null
  }
  return null
}

/** @param {unknown} src @param {number} depth @returns {'push' | 'merge' | 'remote' | null} */
function kindIn(src, depth) {
  if (depth > DEPTH) return null
  for (const words of commandsOf(src, depth)) {
    const k = kindOf(words, depth)
    if (k) return k
  }
  return null
}

/**
 * What the guard answers for the command of a Bash call: the text of its refusal, or null when it lets it through.
 * @param {unknown} command @returns {string | null}
 */
export function refusal(command) {
  const k = kindIn(command, 0)
  return k ? REFUSALS[k] : null
}

// The scripts of the plugin an agent runs with the plan's own texts as data: a report that names real data must still be recorded
const RECORDS = /\/scripts\/(?:progress|usage|plan-lint|worktrees)\.mjs$/

/**
 * What the guard answers for a command that names real data the project declares (`real_data` of orchestre.config.json, 1.1.0):
 * the text of its refusal, or null. A name is looked for anywhere in the command, whatever the case, quotes and backslashes
 * dropped; a command made only of calls to the plugin's scripts passes. It reads the command, not what it runs: a script or a
 * program that reaches the data without its name in the command passes, and so does a name an expansion builds.
 * @param {unknown} command @param {unknown} names @returns {string | null}
 */
export function dataRefusal(command, names) {
  if (typeof command !== 'string' || !Array.isArray(names)) return null
  const low = (/** @type {string} */ s) => s.toLowerCase(), said = [low(command), low(command.replace(/\\\r?\n|["'\\]/g, ''))]
  if (!names.some(n => typeof n === 'string' && n.trim() && said.some(s => s.includes(low(n.trim()))))) return null
  const all = commandsOf(command)
  return all.length && all.every(w => w[0] === 'node' && RECORDS.test(w[1] ?? '')) ? null : REFUSALS.data
}
