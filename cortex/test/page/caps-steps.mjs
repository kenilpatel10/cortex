// Cortex on a machine without Hivemind (and without Claude Code). Start the pretend bridge with the tools pinned off:
//   CORTEX_CAPS=node,git node test/run.mjs --serve
// then serve dist and film this. Terminals and Works should drop out of the dock; everything else stays.
const q = (s) => `document.querySelector(${JSON.stringify(s)})`
const wait = (cond, ms = 15000) => `for (let i = 0; i < ${ms / 200} && !(${cond}); i++) await sleep(200);`
const vis = (id) => `(() => { const b = document.querySelector('button[data-v=${JSON.stringify(id).slice(1, -1)}]'); return b ? !b.hidden : null })()`
export default [
  ['@reload', ''],
  // the bridge reports what is installed
  ['-caps-api', `return await (await fetch('/api/caps')).json()`],
  // the dock drops the screens that need Hivemind, keeps the rest
  ['-dock', `${wait(`${q('button[data-v=brain]')}`)} ${wait(`${q('button[data-v=terminals]')} && ${q('button[data-v=terminals]')}.hidden`, 15000)} return { terminals: ${vis('terminals')}, works: ${vis('works')}, brain: ${vis('brain')}, people: ${vis('people')}, day: ${vis('day')}, connected: ${vis('connected')}, cockpit: ${vis('cockpit')} }`],
  ['s-1-dock', ''],
  // trying to open Terminals (e.g. a stale shortcut) lands you back on Brain, no broken screen
  ['-nav-gated', `document.dispatchEvent(new CustomEvent('cortex:go', { detail: 'terminals' })); await sleep(700); return { pressed: ${q('button[data-v][aria-pressed=true]')}?.dataset.v, view: window.cortex?.store?.get('view') }`],
  // Setup, This computer spells out what is limited here
  ['-setup-note', `document.dispatchEvent(new CustomEvent('cortex:setup')); ${wait(`!${q('.setov')}.hidden`)} ${q('[data-tab=pc]')}.click(); ${wait(`${q('.setb .srl .sr')}`, 25000)} await sleep(600); return { note: (${q('.setb .snote')}?.innerText || '').replace(/\\s+/g, ' ').slice(0, 200), hive: [...document.querySelectorAll('.setb .sr')].find((r) => /Hivemind/.test(r.innerText))?.innerText.replace(/\\s+/g, ' ').slice(0, 80) }`],
  ['s-2-setup', ''],
]
