// Setup as a first-time user, on the pretend bridge.  Serve dist with test/page/serve.mjs, then:
//   FILM_W=1280 FILM_H=820 electron test/page/film.cjs --no-sandbox http://127.0.0.1:5199/ test/page/setup-steps.mjs <out dir>
const q = (s) => `document.querySelector(${JSON.stringify(s)})`
const wait = (cond, ms = 20000) => `for (let i = 0; i < ${ms / 200} && !(${cond}); i++) await sleep(200);`
const type = (s, v) => `{ const i = ${q(s)}; i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })) }`
const pills = `[...document.querySelectorAll('.sc')].map((c) => c.dataset.c + ': ' + c.querySelector('.sp').innerText)`
export default [
  ['-reset', `await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ done: false }) }); return 1`],
  ['@reload', ''],
  // step rail: the wizard shows numbered steps on the left, Next in the footer, no Finish yet
  ['-welcome', `${wait(`${q('.setov')} && !${q('.setov')}.hidden && ${q('[data-p=name]')}`)} return { open: !!${q('.setov')} && !${q('.setov')}.hidden, title: ${q('.setb h3')}?.innerText, steps: [...document.querySelectorAll('.wstep span')].map((s) => s.innerText), onStep: ${q('.wstep.won span')}?.innerText, next: ${q('[data-next]')}?.innerText.trim(), noFinish: !${q('[data-done]')} }`],
  ['s-1-welcome', ''],
  // name, then Save and continue → lands on the Connect step split into Recommended / Optional
  ['-profile', `${type('[data-p=name]', 'Asha Rao')} ${type('[data-p=org]', 'Acme Engineering')} ${q('[data-next]')}.click(); ${wait(`${q('.scl')} && ${q('.wstep.won span')}?.innerText === 'Connect'`)} ${wait(`!/Checking/.test(${q('.slead')}.innerText)`, 30000)} return { lead: ${q('.slead')}.innerText, groups: [...document.querySelectorAll('.sh4')].map((h) => h.innerText), recFirst: ${q('.sh4')}?.innerText, pills: ${pills} }`],
  ['s-2-connect', ''],
  ['-tfs-open', `${q('[data-open=tfs]')}.click(); await sleep(300); return { fields: [...document.querySelectorAll('.sc.open .sf')].map((f) => f.querySelector('span').innerText + ' / ' + f.querySelector('input').type + ' / ' + f.querySelector('input').placeholder), status: ${q('.sc.open .sst')}?.innerText }`],
  ['s-3-tfs', ''],
  ['-tfs-bad', `${type('.sc.open [data-f=tfs]', 'tfs dot company')} ${q('[data-save=tfs]')}.click(); ${wait(`${q('.sc.open .serr')}`)} return ${q('.sc.open .serr')}?.innerText`],
  ['s-4-tfs-error', ''],
  ['-tfs-good', `${type('.sc.open [data-f=tfs]', 'http://127.0.0.1:9/tfs/Col')} ${type('.sc.open [data-f=token]', 'TOKEN-THAT-MUST-NOT-COME-BACK')} ${q('[data-save=tfs]')}.click(); await sleep(600); ${wait(`${q('[data-c=tfs] .sp')}.innerText === 'Connected'`, 30000)} return { next: !!${q('[data-next]')}, tokenBox: ${q('.sc.open [data-f=token]')}.value + '|' + ${q('.sc.open [data-f=token]')}.placeholder, leaked: document.documentElement.innerHTML.includes('TOKEN-THAT'), pill: ${q('[data-c=tfs] .sp')}.innerText, status: ${q('.sc.open .sst')}?.innerText, disconnect: !!${q('[data-forget=tfs]')} }`],
  ['s-5-tfs-saved', ''],
  ['-tfs-forget', `${q('[data-forget=tfs]')}.click(); await sleep(200); const ask = ${q('[data-forget=tfs]')}.innerText; ${q('[data-forget=tfs]')}.click(); ${wait(`!${q('[data-forget=tfs]')}`)} return { ask, gone: !${q('[data-forget=tfs]')}, addr: ${q('.sc.open [data-f=tfs]')}.value }`],
  ['-cadence-off', `${q('[data-open=cadence]')}.click(); await sleep(200); ${q('[data-sw=cadence]')}.click(); ${wait(`/Off/.test(${q('[data-c=cadence] .sp')}.innerText)`)} const off = ${q('[data-c=cadence] .sp')}.innerText, offBtn = ${q('[data-sw=cadence]')}.innerText; const api = await (await fetch('/api/cadence/status')).json(); ${q('[data-sw=cadence]')}.click(); ${wait(`!/Off/.test(${q('[data-c=cadence] .sp')}.innerText)`)} return { off, offBtn, api: api.error, back: ${q('[data-c=cadence] .sp')}.innerText }`],
  ['-teams-optional', `const inOpt = [...document.querySelectorAll('.sh4')][1]?.nextElementSibling; ${q('[data-open=teams]')}.click(); await sleep(200); const teamsUrl = ${q('.sc.open [data-weburl]')}?.dataset.weburl; ${q('[data-open=teams]')}.click(); return { teamsUrl, sw: !!${q('[data-sw=teams]')}, save: !!${q('.sc.open [data-save]')}, teamsIsOptional: !!document.querySelector('.sh4 ~ .scl [data-c=teams]') }`],
  // every connection that has a browser page offers a one-click link to it
  ['-open-links', `${q('[data-open=github]')}.click(); await sleep(200); const gh = { label: ${q('.sc.open [data-weburl]')}?.innerText.trim(), url: ${q('.sc.open [data-weburl]')}?.dataset.weburl }; ${q('.sc.open [data-weburl]')}.click(); ${q('[data-open=github]')}.click(); return { gh }`],
  ['s-6-open-links', ''],
  // Cadence connects from the browser: Cortex arms it, the Chrome helper (simulated here) brings back the cookie, and it counts only once the check passes
  ['-cadence-connect', `${q('[data-open=cadence]')}.click(); await sleep(200); ${type('.sc.open [data-f=url]', 'http://127.0.0.1:1/cad')} ${q('[data-save=cadence]')}.click(); ${wait(`!/Saving/.test((${q('[data-save=cadence]')}||{}).innerText || '')`, 15000)} await sleep(400);
    const hasConnect = !!${q('.sc.open [data-capture=cadence]')};
    const H = { 'content-type': 'application/json', 'x-lead-hub': '1', 'x-helper': '1.2.0' };
    const arm = await (await fetch('/api/signin', { method: 'POST', headers: H, body: JSON.stringify({ id: 'cadence' }) })).json();
    const pend = await (await fetch('/api/signin/pending', { headers: H })).json();
    await fetch('/api/signin/cookie', { method: 'POST', headers: H, body: JSON.stringify({ token: pend.token, cookie: 'cad=1' }) });
    const stat = await (await fetch('/api/signin?id=cadence', { headers: { 'x-lead-hub': '1' } })).json();
    const cad = (await (await fetch('/api/setup')).json()).conns.find((c) => c.id === 'cadence');
    return { hasConnect, armedOk: arm.ok, armedHost: arm.host, pendMatchesArm: pend.url === arm.url, token: !!pend.token, cookieSaved: cad.fields.find((f) => f.k === 'cookie')?.has, stillArmed: stat.armed }`],
  // Next → Projects, with the folder validation
  ['-repos', `${q('[data-next]')}.click(); ${wait(`${q('.wstep.won span')}?.innerText === 'Projects'`)} ${q('[data-addrepo]')}.click(); await sleep(100); const e0 = ${q('.serr')}?.innerText; ${type('[data-newrepo]', '/no/such/place')} ${q('[data-addrepo]')}.click(); ${wait(`/not a folder/.test(${q('.serr')}?.innerText ?? '')`)} const e1 = ${q('.serr')}?.innerText; ${type('[data-newrepo]', '/tmp')} ${q('[data-addrepo]')}.click(); ${wait(`${q('.sr code')}`)} return { e0, e1, rows: [...document.querySelectorAll('.sr code')].map((c) => c.innerText) }`],
  ['s-6-projects', ''],
  // Next → This computer: the tools Cortex found here
  ['-pc', `${q('[data-next]')}.click(); ${wait(`${q('.wstep.won span')}?.innerText === 'This computer' && ${q('.sr .st')}`)} return [...document.querySelectorAll('.sr')].map((r) => r.innerText.replace(/\\n+/g, ' | '))`],
  ['s-7-computer', ''],
  // Next → All set: the review of what is connected, and the Finish button
  ['-review', `${q('[data-next]')}.click(); ${wait(`${q('.wstep.won span')}?.innerText === 'All set' && ${q('.wrev')}`)} return { title: ${q('.setb h3')}.innerText, restartNote: !!${q('.wri.warn [data-restart]')}, groups: [...document.querySelectorAll('.wrev .sh4')].map((h) => h.innerText), projects: [...document.querySelectorAll('.wrev .wri b')].map((b) => b.innerText), finish: ${q('[data-done]')}?.innerText.trim() }`],
  ['s-8-all-set', ''],
  ['-narrow-ok', `return { wide: document.documentElement.scrollWidth > innerWidth, bodyScroll: ${q('.setb')}.scrollWidth > ${q('.setb')}.clientWidth }`],
  ['-finish', `${q('[data-done]')}.click(); await sleep(900); const st = await (await fetch('/api/setup')).json(); return { done: st.done, name: st.profile.name, closed: ${q('.setov')}.hidden }`],
  // reopened after setup is finished: the five tabs are back, including Team areas
  ['-reopen', `${q('.preftop')}.click(); await sleep(300); ${q('.prefs [data-setup]')}.click(); ${wait(`!${q('.setov')}.hidden`)} await sleep(300); return { tabs: [...document.querySelectorAll('.setc nav [data-tab]')].map((t) => t.dataset.tab), noWizard: !${q('.wstep')}, done: ${q('.setb h3')}?.innerText }`],
  ['s-9-reopened', ''],
  ['-areas', `${q('[data-tab=areas]')}.click(); await sleep(200); const dis0 = ${q('[data-savea]')}.disabled; ${q('[data-adda]')}.click(); await sleep(100); ${type('.sar:last-child [data-a=who]', 'Asha')} ${q('[data-savea]')}.click(); await sleep(200); const half = ${q('.serr')}?.innerText; ${type('.sar:last-child [data-a=who]', 'Asha')} ${type('.sar:last-child [data-a=area]', 'Reports')} ${type('.sar:last-child [data-a=words]', 'report, dashboard, widget:0.6')} ${q('[data-savea]')}.click(); ${wait(`/Saved/.test(${q('.setc footer')}.innerText) || ${q('[data-savea]')}.disabled`)} await sleep(400); const st = await (await fetch('/api/setup')).json(); return { dis0, half, kept: st.areas, rows: document.querySelectorAll('.sar[data-i]').length }`],
  ['s-10-areas', ''],
]
