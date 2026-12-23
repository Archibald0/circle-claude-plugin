// payload (orchestre plugin 1.1.0): the brace-free form of the data of a progress.mjs or usage.mjs command (D2 and R1 of plan
// v1-1). Claude Code's permission check refuses to check, and so asks about, a command that holds a quote inside a curly brace
// still open: the JSON of a heredoc made every progress command of a run ask in the manual permission mode, although the
// script was allowed. This form holds no curly brace at all, whatever the data holds. Imported by progress.mjs and usage.mjs,
// never run; workflows/run-phase.js, which can import nothing, carries the same writePayload, to the character
// (tests/commands.test.mjs checks it).
//
// One line per value, `<path> <value>`, in a heredoc whose delimiter is quoted, so that the shell reads nothing in it:
//   task T01
//   rejection.gaps.0 [code] the guard is missing
//   isolated true
// - path: the keys from the top, joined by dots; a number is the index of a list, from 0, in order. A key other than a
//   letter or `_` followed by letters, digits, `_` or `-` is written between double quotes, as a quoted value.
// - value: `null`, `true`, `false`, a JSON number, `[]` (empty list) and `[:]` (empty object) are those; anything else is a
//   text. A text is written as it is, unless it is empty, looks like one of the above, starts with a double quote, starts
//   or ends with a space, or holds a curly brace, a backslash or a control character: it is then written between double
//   quotes, with the escapes \\ \" \n \t \r and \xHH (two hexadecimal digits: \x7b for an opening curly brace, \x7d for a
//   closing one). A backslash followed by "u" is written \x5c: the Bash tool of Claude Code decodes the \uXXXX sequences
//   of a command before the shell reads it (issue #1), and no \u is ever written. Between the quotes, a double quote may
//   also stand as it is.
// - blank lines, and the spaces at the start and the end of a line, are ignored.

// The lines of a JSON object: the same data JSON.stringify keeps (a key whose value is undefined is left out)
export function writePayload(x) {
  const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/
  const quote = s => {
    let out = ''
    for (let i = 0; i < s.length; i++) {
      const c = s[i], n = s.charCodeAt(i)
      if (c === '\\') out += s[i + 1] === 'u' ? '\\x5c' : '\\\\'
      else if (c === '"') out += '\\"'
      else if (c === '\n') out += '\\n'
      else if (c === '\t') out += '\\t'
      else if (c === '\r') out += '\\r'
      else if (c === '{' || c === '}' || n < 32 || n === 127) out += '\\x' + n.toString(16).padStart(2, '0')
      else out += c
    }
    return '"' + out + '"'
  }
  const plain = s => s !== '' && !/[\\{}\x00-\x1f\x7f]/.test(s) && !/^\s|\s$/.test(s) && s[0] !== '"' && !['null', 'true', 'false', '[]', '[:]'].includes(s) && !NUMBER.test(s)
  const key = k => (/^[A-Za-z_][\w-]*$/.test(k) ? k : quote(k))
  const lines = []
  const walk = (path, v) => {
    if (Array.isArray(v)) {
      if (!v.length) lines.push(path + ' []')
      v.forEach((y, i) => walk(path + '.' + i, y))
    } else if (v !== null && typeof v === 'object') {
      const ks = Object.keys(v)
      if (!ks.length) lines.push(path + ' [:]')
      for (const k of ks) walk(path + '.' + key(k), v[k])
    } else lines.push(path + ' ' + (typeof v === 'string' ? (plain(v) ? v : quote(v)) : String(v)))
  }
  const top = JSON.parse(JSON.stringify(x))
  for (const k of Object.keys(top)) walk(key(k), top[k])
  return lines.join('\n')
}

// The object of those lines; throws an Error whose message names the line and what is wrong
export function readPayload(text) {
  const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/
  const ESCAPES = { '\\': '\\', '"': '"', n: '\n', t: '\t', r: '\r' }
  const out = {}, closed = new WeakSet()
  let at = 0
  const bad = why => { throw new Error(`line ${at}: ${why}`) }
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
  const put = (o, k, v) => { if (Array.isArray(o)) o.push(v); else Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }) }
  // The text between two double quotes from s[from] (a quote), and the index after the closing one; last: the closing quote
  // ends the line, and a double quote before it stands as it is
  const unquote = (s, from, last) => {
    let v = '', i = from + 1
    const end = last ? s.length - 1 : -1
    for (;;) {
      if (i >= s.length || (last && i >= end)) {
        if (last && i === end && s[end] === '"') return [v, s.length]
        bad('a closing double quote is missing')
      }
      const c = s[i]
      if (c === '"' && !last) return [v, i + 1]
      if (c !== '\\') { v += c; i++; continue }
      const e = s[i + 1]
      if (e === 'x') {
        const h = s.slice(i + 2, i + 4)
        if (!/^[0-9a-fA-F]{2}$/.test(h)) bad('\\x takes two hexadecimal digits')
        v += String.fromCharCode(parseInt(h, 16)); i += 4
      } else if (e !== undefined && own(ESCAPES, e)) { v += ESCAPES[e]; i += 2 }
      else bad(`unknown escape \\${e ?? ''}`)
    }
  }
  for (const raw of String(text).split('\n')) {
    at++
    const line = raw.trim()
    if (!line) continue
    const path = []
    let p = 0
    for (;;) {
      if (line[p] === '"') {
        const [k, next] = unquote(line, p, false)
        path.push(k); p = next
      } else {
        const seg = /^[^\s."]*/.exec(line.slice(p))[0]
        if (/^(?:0|[1-9]\d*)$/.test(seg)) path.push(Number(seg))
        else if (/^[A-Za-z_][\w-]*$/.test(seg)) path.push(seg)
        else bad(seg ? `invalid key ${seg}` : 'a key is expected')
        p += seg.length
      }
      if (line[p] !== '.') break
      p++
    }
    if (typeof path[0] === 'number') bad('the first key is a name, not an index')
    if (line[p] !== ' ' && line[p] !== '\t') bad('a value is expected after the key, separated by a space')
    const v = line.slice(p + 1).trim()
    const value = v === 'null' ? null : v === 'true' ? true : v === 'false' ? false : v === '[]' ? [] : v === '[:]' ? {} : NUMBER.test(v) ? Number(v) : v[0] === '"' ? unquote(v, 0, true)[0] : v
    if (value !== null && typeof value === 'object') closed.add(value)
    let o = out
    path.forEach((k, j) => {
      const name = path.slice(0, j + 1).join('.')
      if (Array.isArray(o) !== (typeof k === 'number')) bad(`${name}: ${typeof k === 'number' ? 'an index of something that is not a list' : 'a key of a list'}`)
      if (closed.has(o)) bad(`${name}: inside a value already given`)
      const has = Array.isArray(o) ? k < o.length : own(o, k)
      if (Array.isArray(o) && k > o.length) bad(`${name}: index ${k} comes before index ${o.length}`)
      if (j === path.length - 1) {
        if (has) bad(`${name}: given twice`)
        put(o, k, value)
      } else if (has) {
        o = o[k]
        if (o === null || typeof o !== 'object') bad(`${name}: a text or a value, and keys under it`)
      } else {
        const next = typeof path[j + 1] === 'number' ? [] : {}
        put(o, k, next); o = next
      }
    })
  }
  return out
}

// The data of a write, a JSON object or the brace-free form (a text that does not start with a curly brace): the object, or
// an Error whose message says what is wrong, for the script to refuse the call. --json takes a JSON object only
export function readData(raw, source) {
  if (source === '--json' || raw.trimStart().startsWith('{')) {
    let E
    try { E = JSON.parse(raw) } catch (e) { throw new Error(`${source}: invalid JSON (${e.message})`) }
    if (!E || typeof E !== 'object' || Array.isArray(E)) throw new Error(`${source}: a JSON object is expected`)
    return E
  }
  try { return readPayload(raw) } catch (e) { throw new Error(`${source}: invalid data, ${e.message}`) }
}
