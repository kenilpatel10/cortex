// Checks what the page handles without AI: a time log that is one plain thing.  Run:  node test/noai.mjs
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url'
const mem = new Map(), noop = () => {}
Object.assign(globalThis, { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) }, addEventListener: noop, removeEventListener: noop, dispatchEvent: noop, window: globalThis,
  document: { hidden: false, documentElement: { dataset: {}, toggleAttribute: noop, setAttribute: noop }, addEventListener: noop, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add: noop }, append: noop, setAttribute: noop, addEventListener: noop }), body: { append: noop } } })
const dir = mkdtempSync(path.join(os.tmpdir(), 'cortex-noai-')), out = path.join(dir, 'd.mjs')
await build({ entryPoints: ['src/core/dayapi.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent', loader: { '.css': 'empty' } })
const { plainLog } = await import(pathToFileURL(out)); rmSync(dir, { recursive: true, force: true })

const cats = ['Development', 'Code Review', 'Meetings'], plan = [{ id: 'a', title: 'Datepicker range fix', status: 'planned' }, { id: 'b', title: 'Old thing', status: 'done' }]
// [what is typed, what must come out: "hours|category|title", or null when the AI must decide]
const CASES = [
  ['2h reviewed pr 722', '2|Code Review|Reviewed pr 722'],
  ['reviewed pr 722 for 2 hours', '2|Code Review|Reviewed pr 722'],
  ['standup 30 min', '0.5|Meetings|Standup'],
  ['1.5h fixed 37101 login spinner', '1.5|Development|Fixed 37101 login spinner'],
  ['call with jay - 45m', '0.75|Meetings|Call with jay'],
  ['reviewed pr 722', null],                       // no time said
  ['2h review and 1h standup', null],              // two things
  ['1h datepicker work', null],                    // may be the line already on the plan
  ['1h on 50595 datepicker', '1|Development|On 50595 datepicker'], // a ticket number: matched by number later
  ['20h big thing', null],                         // not a believable day
  ['2h', null],
]
let bad = 0
for (const [say, want] of CASES) { const r = plainLog(say, cats, plan), got = r ? `${r[0].h}|${r[0].cat}|${r[0].title}` : null, ok = got === want && (!r || r[0].status === 'done'); console.log(`${ok ? 'ok  ' : 'FAIL'}  ${say}${ok ? '' : `   -> ${got}, wanted ${want}`}`); if (!ok) bad++ }
console.log(`\n${CASES.length - bad} of ${CASES.length} passed`); process.exit(bad ? 1 : 0)
