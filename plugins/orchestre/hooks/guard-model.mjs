// The real-time guard of a run (V28 of plan v1, Q5, EC3): during a run, the mod refuses to any subagent of the session (a
// call that carries an `agentId`), not only the agents of the workflow, the commands the `deny` rules of
// skills/install/settings.local.template.json refuse: `git push` in each of its forms and `gh pr merge`. Those rules stay
// the guard: this one adds a refusal that tells the agent what to do instead, and holds where the rules are missing from a
// project's settings. It refuses, it never rewrites a command; a write outside a task's owned_files is not its concern (Q5).
// Pure functions, without $: hooks/register.tsx calls them, tests/mod-progress.test.mjs tests them and compares DENY_RULES
// with the template.
//
// A command is read the way a shell splits it, not as a text: spaces, quotes, a path to git, options before the verb
// (`git -C <dir>`, `-c`, `--git-dir`, `--work-tree`), any simple command of the line (after `;`, `&&`, `||`, `|`, a
// newline, in `( )`, `$( )`, backquotes, the script of `sh -c` after its options and `--`, `eval`, behind `env`, `sudo`,
// `nohup`, `timeout`…), and an alias set by `git -c alias.<name>=push`. A git or gh verb that still holds `$` or a
// backquote after that reading is built by an expansion the guard cannot know: it is refused (fail closed). A text that
// only names a push (an `echo`, a `grep`, a commit message, the body of a quoted heredoc) is not refused, nor is another
// verb whose argument is `push` (`git stash push`).
//
// It does not see a push or a merge in a script file or a program (node, python…), in a script a shell reads from its
// input (a heredoc, a here-string, a pipe), behind a program built by an expansion (`$x push`; a git or gh verb built by
// one is refused), behind a program that runs its arguments and that the guard does not unwrap (`find -exec`, `watch`…),
// through a git alias from a config file, from `GIT_CONFIG_*` variables or through another alias, or through a `gh`
// alias, nor during a run of a plan other than the one the mod follows.
//
// Neither the guard nor the `deny` rules of the settings refuse a merge through the GitHub API (`gh api … pulls/<n>/merge`,
// a GraphQL `mergePullRequest`), `gh repo sync <repo>`, `git send-pack`, `git subtree push`, `git http-push`, or an HTTP
// client such as `curl`: for these writes to the remote, only Claude Code's permission mode stands, and what its auto mode
// does with them has not been checked.

/** The `deny` rules of the settings template that are commands: the guard refuses each of them (tests/mod-progress.test.mjs). */
export const DENY_RULES = ['Bash(git push *)', 'Bash(git -C * push *)', 'Bash(git -c * push *)', 'Bash(git --git-dir* push *)', 'Bash(git --work-tree* push *)', 'Bash(gh pr merge *)']

/** What the agent reads, as the error of its tool call: why, and what to do instead. */
export const REFUSALS = {
  push: "orchestre: `git push` is refused to the agents during a run, as the deny rules of the settings refuse it: pushing is the user's, never an agent's. Do not push in another form. Commit on your branch and say in your report what is left to push.",
  merge: "orchestre: `gh pr merge` is refused to the agents during a run, as the deny rules of the settings refuse it: merging a pull request is the user's, never an agent's. Do not merge it in another form. Leave the pull request open and say in your report that it waits for the user.",
}

const DEPTH = 8
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
// Words of the shell before the command they run
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{'])
// Commands that run the one after them; for each, its options that take the next word as their value
const WRAPPERS = {
  env: ['-u', '--unset', '-C', '--chdir'],
  sudo: ['-u', '-g', '-C', '-D', '-h', '-p', '-U', '-r', '-t', '-T'],
  nice: ['-n', '--adjustment'],
  timeout: ['-s', '--signal', '-k', '--kill-after'],
  xargs: ['-I', '-L', '-n', '-P', '-d', '-E', '-s', '-a'],
  time: [], command: [], builtin: [], nohup: [], exec: ['-a'],
}
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh'])
// The long options of these shells that take the next word as their value (`-o`, `+o`, `-O`, `+O` are read in a cluster)
const SHELL_VALUES = new Set(['--rcfile', '--init-file'])
const GIT_VALUES = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env'])
const GH_VALUES = new Set(['-R', '--repo', '--hostname'])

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
 * The simple commands of a shell line, each as its list of words, quotes removed; what runs in `$( )`, backquotes and the
 * expanded body of a heredoc counts too. Not a shell: enough to find the verb of each command.
 * @param {unknown} src @param {number} [depth] @returns {string[][]}
 */
export function commandsOf(src, depth = 0) {
  /** @type {string[][]} */
  const out = []
  if (typeof src !== 'string' || depth > DEPTH) return out
  /** @type {string[]} */
  let words = []
  /** @type {string | null} */
  let word = null
  let dropNext = false
  /** @type {{ delimiter: string, strip: boolean, quoted: boolean }[]} */
  let heredocs = []
  const endWord = () => {
    if (word !== null) { if (dropNext) dropNext = false; else words.push(word) }
    word = null
  }
  const endCommand = () => { endWord(); dropNext = false; if (words.length) out.push(words); words = [] }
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
      // A redirection: a file descriptor before it and its target after it are not words of the command
      if (word !== null && /^\d+$/.test(word)) word = null
      else endWord()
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
    word = (word ?? '') + c
    i++
  }
  endCommand()
  return out
}

/** The name of a program, from its path. @param {string} w */
const nameOf = w => w.replace(/^.*\//, '').toLowerCase()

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
    while (w.length && (/** @type {string} */ (w[0]).startsWith('-') || (name === 'env' && ASSIGNMENT.test(/** @type {string} */ (w[0]))))) {
      const o = /** @type {string} */ (w.shift())
      if (o === '--') break
      if (values.includes(o)) w.shift()
    }
    if (name === 'timeout') w.shift()
  }
  return w
}

/** A word an expansion builds: it still holds `$` or a backquote after the shell reading. @param {unknown} w */
const built = w => typeof w === 'string' && /[$`]/.test(w)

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
 * an expansion builds, so that it may set any alias. @param {string[]} args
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
    return { verb: a, alias: Object.hasOwn(aliases, name) ? aliases[name] : undefined, open }
  }
  return null
}

/** @param {string[]} words @param {number} depth @returns {'push' | 'merge' | null} */
function kindOf(words, depth) {
  const w = program(words)
  if (!w.length) return null
  const name = nameOf(/** @type {string} */ (w[0]))
  if (SHELLS.has(name)) return kindIn(scriptOf(w.slice(1)), depth + 1)
  if (name === 'eval') return kindIn(w.slice(1).join(' '), depth + 1)
  // A verb an expansion builds is refused (fail closed); the program word and the arguments are not read that way
  if (name === 'git') {
    const g = gitVerb(w.slice(1))
    if (!g) return null
    if (g.verb === 'push' || built(g.verb) || g.open) return 'push'
    if (g.alias === undefined) return null
    const alias = g.alias.trim()
    if (alias.startsWith('!')) return kindIn(alias.slice(1), depth + 1)
    const first = alias.split(/\s+/)[0]
    return first === 'push' || built(first) ? 'push' : null
  }
  if (name === 'gh') {
    const verbs = []
    const args = w.slice(1)
    for (let i = 0; i < args.length && verbs.length < 2; i++) {
      const a = /** @type {string} */ (args[i])
      if (GH_VALUES.has(a)) { i++; continue }
      if (!a.startsWith('-')) verbs.push(a)
    }
    // A second word an expansion builds counts after `pr` only: `gh api "$path"` names no merge
    return (verbs[0] === 'pr' && (verbs[1] === 'merge' || built(verbs[1]))) || built(verbs[0]) ? 'merge' : null
  }
  return null
}

/** @param {unknown} src @param {number} depth @returns {'push' | 'merge' | null} */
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
