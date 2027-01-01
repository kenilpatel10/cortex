/** Text selected in a terminal, made ready for a person or another agent. */

const FRAME = /^[\s─━═╌┄╭╮╰╯┌┐└┘├┤┬┴┼│┃]+$/
/** Takes away what belongs to the screen and not to the text: frames, the marks agents put before a line, spaces at the ends and the shared indent. */
export function tidy(raw: string): string {
  const l = raw.replace(/\r/g, '').replace(/\u00a0/g, ' ').split('\n').filter((x) => !x.trim() || !FRAME.test(x)).map((x) => x.replace(/^(\s*)[│┃▌⎿]\s?/, '$1').replace(/\s*[│┃]\s*$/, '').replace(/^(\s*)[⏺●❯]\s/, '$1').trimEnd())
  while (l.length && !l[0]!.trim()) l.shift(); while (l.length && !l[l.length - 1]!.trim()) l.pop()
  // the first line often starts in the middle, so the other lines decide the indent
  const rest = l.slice(1).filter((x) => x.trim()), n = rest.length ? Math.min(...rest.map((x) => /^ */.exec(x)![0].length)) : 0
  return l.map((x, i) => (i ? x.slice(n) : x.trimStart())).join('\n').replace(/\n{3,}/g, '\n\n')
}
const DOTS = '••••••'
/** Passwords and keys are covered before text goes to a person or to the AI that writes the message. */
export function cover(t: string): { text: string; hid: number } {
  let hid = 0; const c = (a = '', z = '') => { hid++; return a + DOTS + z }
  const text = t
    .replace(/-----BEGIN [A-Z ]*KEY-----[\s\S]*?(?:-----END [A-Z ]*KEY-----|$)/g, () => c())
    .replace(/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[A-Z0-9]{16}|eyJ[\w-]{10,}\.[\w-]{10,}(?:\.[\w-]*)?)/g, () => c())
    .replace(/(:\/\/[^\s:/@]+:)[^\s@/]+(@)/g, (_m, a: string, z: string) => c(a, z))
    .replace(/(\bauthorization["']?\s*[:=]\s*["']?(?:bearer |basic )?|\bbearer )(?!•)[\w.~+/=-]{8,}/gi, (_m, a: string) => c(a))
    .replace(/(\b[\w-]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[:=]\s*["']?)(?!•|undefined\b|null\b|true\b|false\b|string\b|bearer\b)([^\s"',;]{6,})/gi, (_m, a: string) => c(a))
  return { text, hid }
}
/** What the AI writes from: lines with something covered are left out, so it has nothing to remark on. */
export const bare = (t: string): string => t.split('\n').filter((l) => !l.includes(DOTS)).join('\n').trim() || t
/** The message starts with the right name, whoever was chosen last. */
export const greet = (text: string, names: string[]): string => { const b = text.replace(/^(?:hi|hello|hey)\b[^\n,!]{0,40}[,!]\s*/i, ''), hi = `Hi${names.length === 1 ? ' ' + names[0]!.split(' ')[0] : ''},`; return /^\s*(?:[-*•]|\d+[.)])\s|^\n/.test(b) ? `${hi}\n${b.trimStart()}` : `${hi} ${b.replace(/^(?:The|This|A|An|We|There|It|These|One|Our)\b/, (w) => w.toLowerCase())}` }
/** Text for an agent, marked as something it is shown and not something it is told. */
export const quoted = (t: string) => t.split('\n').map((x) => ('> ' + x).trimEnd()).join('\n') + '\n\n'
export const linkIn = (t: string): string => /https?:\/\/[^\s<>"'`)\]]+/.exec(t)?.[0].replace(/[.,;:]+$/, '') ?? ''
