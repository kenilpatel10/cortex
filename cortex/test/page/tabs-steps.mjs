// Every desktop tab on the pretend bridge: nothing wider than the window, no "undefined" on screen, no page errors.
//   FILM_W=1440 FILM_H=900 electron test/page/film.cjs --no-sandbox http://127.0.0.1:5199/ test/page/tabs-steps.mjs <out dir>
const q = (s) => `document.querySelector(${JSON.stringify(s)})`
const go = (v) => [['-' + v, `document.dispatchEvent(new CustomEvent('cortex:go', { detail: '${v}' })); await sleep(3500); const a = document.querySelector('#app'); return { wide: document.documentElement.scrollWidth > innerWidth + 2, text: a.innerText.replace(/\\s+/g, ' ').slice(0, 230), undefinedShown: /\\bundefined\\b|\\bNaN\\b|\\[object Object\\]/.test(a.innerText) }`], ['t-' + v, '']]
export default [
  ['-boot', `await sleep(5000); return { setupOpen: !${q('.setov')}.hidden, tabs: [...document.querySelectorAll('[data-view],[data-tab]')].map((b) => b.dataset.view || b.dataset.tab).join(' ') }`],
  ['-close', `${q('.setov [data-x]')}?.click(); await sleep(300); return ${q('.setov')}.hidden`],
  ...['brain', 'office', 'terminals', 'people', 'day', 'teamday', 'triage', 'works', 'cockpit', 'connected', 'classic'].flatMap(go),
  ['-cad-off', `await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ id: 'cadence', on: false }) }); document.dispatchEvent(new CustomEvent('cortex:go', { detail: 'brain' })); await sleep(800); document.dispatchEvent(new CustomEvent('cortex:go', { detail: 'day' })); await sleep(4000); const t = document.querySelector('#app').innerText.replace(/\\s+/g, ' '); await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ id: 'cadence', on: true }) }); return { says: (t.match(/[^.]*switched off[^.]*\\./i) || [])[0] ?? null, text: t.slice(0, 260) }`],
  ['t-day-off', ''],
  ['-prefs', `${q('.preftop')}.click(); await sleep(600); return ${q('.prefs')}.innerText.replace(/\\s+/g, ' ').slice(0, 500)`],
  ['t-prefs', ''],
]
