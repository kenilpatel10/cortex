// Checks when Ask triggers what: every sentence here must go to the route named beside it.  Run:  node test/route.mjs
// To add a case: one line, written the way it is really typed (typos included), and where it must go.
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url'

// the page's modules expect a browser: give them an empty one
const mem = new Map(), noop = () => {}
Object.assign(globalThis, { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) }, addEventListener: noop, removeEventListener: noop, dispatchEvent: noop, window: globalThis,
  document: { hidden: false, documentElement: { dataset: {}, toggleAttribute: noop, setAttribute: noop }, addEventListener: noop, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add: noop }, append: noop, setAttribute: noop, addEventListener: noop }), body: { append: noop } } })
const dir = mkdtempSync(path.join(os.tmpdir(), 'cortex-route-')), out = path.join(dir, 'route.mjs')
await build({ entryPoints: ['src/core/route.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent', loader: { '.css': 'empty' } })
const { route, ROUTES } = await import(pathToFileURL(out)); rmSync(dir, { recursive: true, force: true })

const org = { me: 'Test Lead', members: [], prs: [], items: [], terminals: [] }
const people = ['jay', 'krinal', 'rakshit'], x = { busy: false, hasChat: (rest) => people.includes(rest.trim().toLowerCase().split(/\s+/)[0]) }
const CASES = [
  // ---- a Teams message
  ['tell jay the build is red, please check it', 'message'],
  ['ask krinal how far the login fix is', 'message'],
  ['mesage rakshit on teams to join the call', 'message'],
  ['ping jay about the release notes', 'message'],
  ['tell nobody-i-know to call me', '!message'],
  ['tell me what is blocked', '!message'],
  // ---- lists of tickets
  ['get list of 8.7.10 item ehich is running complte in arch review', 'board'],
  ['8.7.10 items in arch review', 'board'],
  // ---- jobs
  ['we need to add new tfs for on failed login attempt more then 2 time then captacha should be required add this in dev azure', 'work'],
  ['cret agent os task for 37101', 'work'],
  ['create agent os task for 37101', 'work'],
  ['add 37101 to agents o', 'work'],
  ['fix 37101 in shop', 'work'],
  ['chekc ticket 51234 and bring up the sver for its branch', 'work'],
  ['https://dev.azure.com/Org/Proj/_git/shop/pullrequest/722 check this pr has 3 comment open claude and check this barnch', 'work'],
  ['creat a bug in tfs: save button does nothing', 'work'],
  ['/work tidy the footer in shop', 'work'],
  // ---- plain questions are never work
  ['what is the status of ticket 51234?', 'work'], // a question about a work item is reasoned about: Cortex reads the ticket itself
  ['which tickets of pankaj are still open', 'work'], ['undo that', 'work'],
  ['who is blocked today', 'think'],
  ['how many prs are open', 'think'],
  ['No single API can replace it everywhere. I have not changed any code. send this message to jay', '!message'],
  ['tell jay about this', '!message'], ['ask krinal and jay for there update', '!message'], ['tell jay the build is red and comment on 1690', '!message'], ['reply yes to him', 'think'], ['tell jay that the build is red', 'message'],
  // ---- day
  ['plan my day', 'planday'],
  ['day: review the two open prs', 'day'],
  ['log reviewed pr 722 for an hour', 'log'],
  ['log in is broken on staging', '!log'],
  // ---- the rest
  ['on my screen, open the teams tab', 'screen'],
  ['open youtube', 'screen'], ['Open YouTube and play lofi music', 'screen'], ['play the first video', 'screen'], ['search for cats on google', 'screen'], ['scroll down', 'screen'], ['go to github.com', 'screen'], ['play despacito on youtube', 'screen'],
  ['open #722', '!screen'], ['open pr 722', '!screen'], ['how do i open youtube?', '!screen'], ['what is playing on youtube', '!screen'], ['open terminals', '!screen'], ['search for the login ticket', '!screen'], ['search youtube for lofi music', 'screen'],
  ['/jobs', 'command'],
  ['/agentos sign in', 'command'],
  ['/work list', 'command'],
]
let bad = 0
for (const [say, want] of CASES) {
  const got = route(say, org, x).to, ok = want[0] === '!' ? got !== want.slice(1) : got === want
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${want.padEnd(9)} ${say}${ok ? '' : `   -> went to ${got}`}`); if (!ok) bad++
}
// while an answer is still being written, no job and no ticket list is started
for (const say of ['fix 37101 in shop', '8.7.10 items in arch review']) { const got = route(say, org, { ...x, busy: true }).to; const ok = got !== 'work' && got !== 'board'; console.log(`${ok ? 'ok  ' : 'FAIL'}  (busy)    ${say}${ok ? '' : ' -> ' + got}`); if (!ok) bad++ }
const undescribed = ROUTES.filter((r) => !r.when || !r.then).map((r) => r.to); if (undescribed.length) { console.log('FAIL  routes without a description: ' + undescribed.join(', ')); bad++ }
console.log(`\n${CASES.length + 2 - Math.min(bad, CASES.length + 2)} of ${CASES.length + 2} passed`); process.exit(bad ? 1 : 0)
