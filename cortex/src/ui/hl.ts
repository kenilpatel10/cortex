/**
 * Colours for a line of code in a diff: comments, text in quotes, numbers and the words a language reserves. Small on purpose: it reads one line at a time and
 * knows families of languages, not each one, which is enough to make a change readable. Everything is escaped; only the spans are added here.
 */
import { esc } from './dom'

const WORDS = 'abstract as async await bool boolean break case catch char class const continue def default defer delete do double elif else enum export extends false final finally float fn for from func function if implements import in instanceof int interface internal is let long match module namespace new nil None null override package private protected public readonly return self static string struct super switch this throw throws trait True true try type typeof undefined unless use val var void when where while with yield False and not or pass raise except lambda'
const KW = new RegExp('^(?:' + WORDS.split(' ').join('|') + ')$')
const SLASH = /(\/\/.*$|\/\*.*?(?:\*\/|$))|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?)|\b(\d[\w.]*)\b|([A-Za-z_$][\w$]*)/g
const HASH = /(#.*$)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)|\b(\d[\w.]*)\b|([A-Za-z_$][\w$]*)/g
const MARK = /(<!--.*?(?:-->|$))|("[^"]*"?|'[^']*'?)|()(<\/?[A-Za-z][\w:-]*|\/?>)/g
const PLAIN = /()("(?:\\.|[^"\\])*"?)|\b(\d[\w.]*)\b|(true|false|null)\b/g
const FAMILY: Record<string, RegExp> = Object.fromEntries([
  ...'js jsx ts tsx mjs cjs vue svelte java kt kts go cs c h cpp hpp cc rs php swift scala dart groovy gradle css scss less'.split(' ').map((e) => [e, SLASH] as const),
  ...'py rb sh bash zsh yml yaml toml ini conf properties dockerfile tf pl r'.split(' ').map((e) => [e, HASH] as const),
  ...'html htm xml svg xsd xsl'.split(' ').map((e) => [e, MARK] as const), ...'json md txt sql'.split(' ').map((e) => [e, PLAIN] as const),
])
/** The family of a file, from the end of its name; null when it is not one this knows (the line is then shown plain). */
export const langOf = (path: string): RegExp | null => FAMILY[(/\.([A-Za-z0-9]+)$/.exec(path)?.[1] ?? path.split('/').pop() ?? '').toLowerCase()] ?? null
export function hl(line: string, re: RegExp | null): string {
  if (!re || line.length > 600) return esc(line)
  let out = '', at = 0; re.lastIndex = 0
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (!m[0]) { re.lastIndex++; continue }
    const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : re === MARK || re === PLAIN || KW.test(m[4] ?? '') ? 'k' : ''
    out += esc(line.slice(at, m.index)) + (cls ? `<i class="hl-${cls}">${esc(m[0])}</i>` : esc(m[0])); at = m.index + m[0].length
  }
  return out + esc(line.slice(at))
}
