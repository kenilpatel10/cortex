// The key of this run. Without one, any program on this computer could ask the service for the text you selected, work the screen with the permission macOS gave to Cortex,
// pair a phone or type into a terminal: the header x-lead-hub only keeps web pages out. The desktop app makes a new key each time it starts the service and hands it over as
// the first line of its input: never in a file, on the command line or in the environment, where other programs could read it. Cortex's own windows add it to what they ask.
// Started by hand or by a test there is no key, and everything answers as before.
import { timingSafeEqual } from 'node:crypto'

const line = () => new Promise((done) => {
  let b = ''; const end = (v) => { clearTimeout(t); process.stdin.off('data', on); process.stdin.pause(); process.stdin.unref?.(); done(v) }, t = setTimeout(() => end(''), 5000)
  const on = (c) => { b += c; const i = b.indexOf('\n'); if (i >= 0) end(b.slice(0, i).trim()); else if (b.length > 200) end('') }
  process.stdin.setEncoding('utf8').on('data', on).on('end', () => end('')).on('error', () => end(''))
})
const keyed = process.env.CORTEX_KEYED === '1'; delete process.env.CORTEX_KEYED // not for the programs started from here
export const KEY = keyed ? await line() : ''
if (keyed && !/^[0-9a-f]{64}$/.test(KEY)) { console.error('The key of this run did not arrive.'); process.exit(1) } // never open without it
/** For what the service asks of itself. */
export const KEYH = KEY ? { 'x-cortex-key': KEY } : {}
// the helper in Chrome has no key. These three only carry Teams work and the sign-in you asked for in Setup, each with its own checks
const FREE = new Set(['/api/teams/helper', '/api/signin/pending', '/api/signin/cookie'])
// reading these is as good as doing: what is typed on the screen, the code that pairs a phone, what was said on it, and the line all of that is told on
const SHUT = /^\/api\/(drive|picked|phone|events)(\/|$)/
/** May this request be answered? Everything that changes something needs the key, and so does reading what is in SHUT. */
export function keyOk(req, pth) {
  if (!KEY || FREE.has(pth) || ((req.method === 'GET' || req.method === 'HEAD') && !SHUT.test(pth))) return true
  const a = Buffer.from(String(req.headers['x-cortex-key'] || '')), b = Buffer.from(KEY); return a.length === b.length && timingSafeEqual(a, b)
}
