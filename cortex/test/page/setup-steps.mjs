// Setup as a first-time user, on the pretend bridge.  Serve dist with test/page/serve.mjs, then:
//   FILM_W=1280 FILM_H=820 electron test/page/film.cjs --no-sandbox http://127.0.0.1:5199/ test/page/setup-steps.mjs <out dir>
const q = (s) => `document.querySelector(${JSON.stringify(s)})`
const wait = (cond, ms = 20000) => `for (let i = 0; i < ${ms / 200} && !(${cond}); i++) await sleep(200);`
const type = (s, v) => `{ const i = ${q(s)}; i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })) }`
const pills = `[...document.querySelectorAll('.sc')].map((c) => c.dataset.c + ': ' + c.querySelector('.sp').innerText)`
export default [
  ['-reset', `await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ done: false }) }); return 1`],
  ['@reload', ''],
  ['-welcome', `${wait(`${q('.setov')} && !${q('.setov')}.hidden && ${q('[data-p=name]')}`)} return { open: !!${q('.setov')} && !${q('.setov')}.hidden, title: ${q('.setb h3')}?.innerText, steps: document.querySelectorAll('.ssteps li').length, finish: !!${q('[data-done]')} }`],
  ['s-1-welcome', ''],
  ['-profile', `${type('[data-p=name]', 'Asha Rao')} ${type('[data-p=org]', 'Acme Engineering')} ${q('[data-prof]')}.click(); ${wait(`${q('.scl')}`)} ${wait(`!/Checking/.test(${q('.slead')}.innerText)`, 30000)} return { lead: ${q('.slead')}.innerText, pills: ${pills} }`],
  ['s-2-connections', ''],
  ['-tfs-open', `${q('[data-open=tfs]')}.click(); await sleep(300); return { fields: [...document.querySelectorAll('.sc.open .sf')].map((f) => f.querySelector('span').innerText + ' / ' + f.querySelector('input').type + ' / ' + f.querySelector('input').placeholder), status: ${q('.sc.open .sst')}?.innerText }`],
  ['s-3-tfs', ''],
  ['-tfs-bad', `${type('.sc.open [data-f=tfs]', 'tfs dot company')} ${q('[data-save=tfs]')}.click(); ${wait(`${q('.sc.open .serr')}`)} return ${q('.sc.open .serr')}?.innerText`],
  ['s-4-tfs-error', ''],
  ['-tfs-good', `${type('.sc.open [data-f=tfs]', 'http://127.0.0.1:9/tfs/Col')} ${type('.sc.open [data-f=token]', 'TOKEN-THAT-MUST-NOT-COME-BACK')} ${q('[data-save=tfs]')}.click(); ${wait(`/restart/i.test(${q('.setc footer')}.innerText)`)} await sleep(600); ${wait(`!/Checking/.test(${q('[data-c=tfs] .sp')}.innerText)`, 30000)} return { footer: ${q('.setc footer')}.innerText, tokenBox: ${q('.sc.open [data-f=token]')}.value + '|' + ${q('.sc.open [data-f=token]')}.placeholder, leaked: document.documentElement.innerHTML.includes('TOKEN-THAT'), pill: ${q('[data-c=tfs] .sp')}.innerText, status: ${q('.sc.open .sst')}?.innerText, disconnect: !!${q('[data-forget=tfs]')} }`],
  ['s-5-tfs-saved', ''],
  ['-tfs-forget', `${q('[data-forget=tfs]')}.click(); await sleep(200); const ask = ${q('[data-forget=tfs]')}.innerText; ${q('[data-forget=tfs]')}.click(); ${wait(`!${q('[data-forget=tfs]')}`)} return { ask, gone: !${q('[data-forget=tfs]')}, addr: ${q('.sc.open [data-f=tfs]')}.value }`],
  ['-cadence-off', `${q('[data-open=cadence]')}.click(); await sleep(200); ${q('[data-sw=cadence]')}.click(); ${wait(`/Off/.test(${q('[data-c=cadence] .sp')}.innerText)`)} const off = ${q('[data-c=cadence] .sp')}.innerText, offBtn = ${q('[data-sw=cadence]')}.innerText; const api = await (await fetch('/api/cadence/status')).json(); ${q('[data-sw=cadence]')}.click(); ${wait(`!/Off/.test(${q('[data-c=cadence] .sp')}.innerText)`)} return { off, offBtn, api: api.error, back: ${q('[data-c=cadence] .sp')}.innerText }`],
    ['-teams', `${q('[data-open=teams]')}.click(); await sleep(200); return { note: ${q('.sc.open .snote')}.innerText, sw: !!${q('[data-sw=teams]')}, save: !!${q('.sc.open [data-save]')} }`],
  ['-repos', `${q('[data-tab=repos]')}.click(); await sleep(200); ${q('[data-addrepo]')}.click(); await sleep(100); const e0 = ${q('.serr')}?.innerText; ${type('[data-newrepo]', '/no/such/place')} ${q('[data-addrepo]')}.click(); ${wait(`/not a folder/.test(${q('.serr')}?.innerText ?? '')`)} const e1 = ${q('.serr')}?.innerText; ${type('[data-newrepo]', '/tmp')} ${q('[data-addrepo]')}.click(); ${wait(`${q('.sr code')}`)} return { e0, e1, rows: [...document.querySelectorAll('.sr code')].map((c) => c.innerText) }`],
  ['s-6-projects', ''],
  ['-areas', `${q('[data-tab=areas]')}.click(); await sleep(200); const dis0 = ${q('[data-savea]')}.disabled; ${q('[data-adda]')}.click(); await sleep(100); ${type('.sar:last-child [data-a=who]', 'Asha')} ${q('[data-savea]')}.click(); await sleep(200); const half = ${q('.serr')}?.innerText; ${type('.sar:last-child [data-a=who]', 'Asha')} ${type('.sar:last-child [data-a=area]', 'Reports')} ${type('.sar:last-child [data-a=words]', 'report, dashboard, widget:0.6')} ${q('[data-savea]')}.click(); ${wait(`/Saved/.test(${q('.setc footer')}.innerText) || ${q('[data-savea]')}.disabled`)} await sleep(400); const st = await (await fetch('/api/setup')).json(); return { dis0, half, kept: st.areas, rows: document.querySelectorAll('.sar[data-i]').length }`],
  ['s-7-areas', ''],
  ['-pc', `${q('[data-tab=pc]')}.click(); await sleep(200); ${wait(`${q('.sr .st')}`)} return [...document.querySelectorAll('.sr')].map((r) => r.innerText.replace(/\\n+/g, ' | '))`],
  ['s-8-computer', ''],
  ['-narrow-ok', `return { wide: document.documentElement.scrollWidth > innerWidth, bodyScroll: ${q('.setb')}.scrollWidth > ${q('.setb')}.clientWidth }`],
  ['-finish', `${q('[data-done]')}.click(); await sleep(900); const st = await (await fetch('/api/setup')).json(); return { done: st.done, name: st.profile.name, footer: ${q('.setc footer')}.innerText, finishGone: !${q('[data-done]')} }`],
  ['-esc', `${q('.setc input, .setc button')}.focus(); ${q('.setc')}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(200); const closed = ${q('.setov')}.hidden; ${q('.preftop')}.click(); await sleep(300); const inPrefs = !!${q('.prefs [data-setup]')}; ${q('.prefs [data-setup]')}.click(); await sleep(600); return { closed, inPrefs, reopened: !${q('.setov')}.hidden, title: ${q('.setb h3')}?.innerText, prefsClosed: ${q('.prefs')}.hidden }`],
  ['s-9-reopened', ''],
]
