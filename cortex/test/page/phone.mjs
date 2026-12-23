// The phone app at phone size, against the pretend bridge: every tab, Ask, a job, a list, a session and the day.
//   node test/page/phone.mjs <bridge port> <phone port> <out dir>     (ports from `node test/run.mjs --serve` in bridge; never the real ones)
// Prints what each step saw and ends with FAILED lines, if any. Pictures are saved in <out dir>.
import { writeFileSync, mkdirSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import path from 'node:path'
const [bp, pp, out] = process.argv.slice(2); if (!bp || !pp || !out || bp === '4318' || pp === '4320') { console.error('usage: phone.mjs <pretend bridge port> <pretend phone port> <out dir>'); process.exit(1) }
const api = (b) => fetch(`http://127.0.0.1:${bp}/api/phone`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(b) }).then((r) => r.json())
await api({ forget: true }); await api({ on: true }); await api({ work: true }); const { code } = await api({ code: true })
const q = (s) => `document.querySelector(${JSON.stringify(s)})`, wide = `(document.documentElement.scrollWidth > innerWidth + 1)`
const wait = (cond, ms = 15000) => `for (let i = 0; i < ${ms / 200} && !(${cond}); i++) await sleep(200);`
const tab = (t) => `${q(`nav [data-tab="${t}"]`)}.click(); await sleep(900);`
const flat = (s) => `(${s}?.innerText ?? '').replace(/\\s+/g, ' ').trim().slice(0, 220)`
const bad = (s) => `/\\bundefined\\b|\\bNaN\\b|\\[object Object\\]/.test(${s}?.innerText ?? '')`
const say = (t) => `if (${q('#asks')}.hidden) ${q('#orb')}.click(); await sleep(500); ${q('#ask input')}.value = ${JSON.stringify(t)}; ${q('#ask')}.requestSubmit();`
const steps = [
  ['-pair', `await sleep(1500); ${q('#code')}.value = '${code}'; ${q('#pair form')}.requestSubmit(); ${wait(`!${q('nav')}.hidden`)} ${wait(`${q('#splash')}.hidden || ${q('#splash')}.classList.contains('out')`, 12000)} await sleep(1500); return { ok: !${q('nav')}.hidden && !${q('#brain')}.hidden, hello: ${q('#brain h1')}.innerText, line: ${flat(q('#brain .hero p'))}, wide: ${wide} }`],
  ['phone-1-brain', ''],
  ...['work', 'sessions', 'home', 'brain'].map((t) => ['-tab-' + t, `${tab(t)} const m = ${q('#' + t)}; return { ok: !m.hidden && !${wide} && !${bad('m')}, text: ${flat('m')} }`]),
  ['-ask-opens', `${q('#orb')}.click(); await sleep(900); return { ok: !${q('#asks')}.hidden && !!${q('#mic')} && ${q('#askc')}.children.length > 3, chips: ${q('#askc')}.children.length }`],
  ['phone-2-ask', ''],
  ['-question', `${say('get list of 8.7.10 item')} ${wait(`/8\\.7\\.10/.test(${q('#thread')}.innerText) && !${q('#thread .cx.wait')}`, 20000)} return { ok: /8\\.7\\.10/.test(${q('#thread')}.innerText) && !${bad(q('#thread'))}, rows: document.querySelectorAll('#thread .tk').length, text: ${flat(q('#thread'))} }`],
  ['phone-3-list', ''],
  ['-job', `${say('add 37200 to agent os')} ${wait(`${q('.jc')}`)} await sleep(600); const c = ${q('.jc')}; return { ok: !!c && /37200/.test(c.innerText), where: ${q('nav [aria-selected=true], nav .on')}?.innerText.trim() ?? '', card: ${flat('c')} }`],
  ['phone-4-job', ''],
  ['-job-hold', `if (!${q('#asks')}.hidden) ${q('[data-askx]')}.click(); ${tab('work')} const c = ${q('#jobs .jc')}; const hold = c?.querySelector('[data-a="hold"]'); hold?.click(); await sleep(800); return { ok: !!c, held: !!hold, card: ${flat(q('#jobs .jc'))}, segs: [...document.querySelectorAll('#wseg button')].map((b) => b.innerText.replace(/\\s+/g, ' ')).join(' | ') }`],
  ['-open-claude', `${say('open claude in shop')} ${wait(`[...document.querySelectorAll('.jc')].some((c) => /Claude in shop/i.test(c.innerText))`)} const c = [...document.querySelectorAll('.jc')].find((x) => /Claude in shop/i.test(x.innerText)); c?.querySelector('[data-a="start"]')?.click(); await sleep(4000); if (!${q('#asks')}.hidden) ${q('[data-askx]')}.click(); return { ok: !!c, card: ${flat('c')} }`],
  ['-sessions', `${tab('sessions')} ${wait(`${q('#ses')}.children.length && !${q('#ses .ld')}`, 20000)} const rows = [...${q('#ses')}.querySelectorAll('button')]; rows[0]?.click(); ${wait(`!${q('#sheet')}.hidden`, 5000)} ${wait(`${q('#talk')}.children.length && !${q('#talk .tload')}`, 15000)} return { ok: rows.length > 0 && !${q('#sheet')}.hidden && ${q('#talk')}.children.length > 0, rows: rows.length, title: ${flat(q('#sheet header span'))}, talk: [...${q('#talk')}.children].map((x) => x.className).slice(0, 8).join(' | '), said: ${flat(q('#talk'))} }`],
  ['phone-5-session', ''],
  ['-day', `${q('#sheet [data-back]')}.click(); await sleep(400); ${tab('home')} const shown = !${q('#dayb')}.hidden; if (shown) { ${q('#dlog input')}.value = '2h reviewed pr 722'; ${q('#dlog')}.requestSubmit(${q('#dlog [value=log]')}); ${wait(`${q('#daym')}.innerText.length > 5 && !/Sending/.test(${q('#daym')}.innerText)`, 12000)} } return { ok: shown && /Sent to your computer|logged/i.test(${q('#daym')}.innerText) && !${wide} && !${bad(q('#home'))}, dayShown: shown, day: ${flat(q('#dayv'))}, msg: ${flat(q('#daym'))} }`],
  ['phone-6-me', ''],
  ['-capture', `const t = ${q('#you textarea')}; t.value = 'Check the release notes'; t.dispatchEvent(new Event('input', { bubbles: true })); ${q('#you [data-k="note"]')}.click(); ${q('#you form')}.requestSubmit(); await sleep(900); return { ok: /release notes/.test(${q('#you ul')}.innerText), list: ${flat(q('#you ul'))}, switches: !!${q('#wspeak')} && !!${q('#wlite')} }`],
  ['-reviews', `document.querySelector('[data-pg="reviews"]')?.click(); ${wait(`document.querySelector('#pgb .rwa')`, 15000)} await sleep(500); const a = [...document.querySelectorAll('#pgb .rwa button')].map((x) => x.innerText.trim()); return { ok: a.includes('Review it') && a.includes('Open') && !${wide} && !${bad(q('#pgb'))}, acts: a.slice(0, 4), page: ${flat(q('#pgb'))} }`],
  ['phone-7-reviews', ''],
  ['-review-job', `document.querySelector('#pgb .rwa [data-go]')?.click(); ${wait(`[...document.querySelectorAll('.jc')].some((c) => /722/.test(c.innerText))`)} await sleep(600); const c = [...document.querySelectorAll('.jc')].find((x) => /722/.test(x.innerText)); const r = { ok: !!c && /Review PR 722/i.test(c.innerText) && !${wide}, card: ${flat('c')} }; c?.querySelector('[data-a="cancel"]')?.click(); await sleep(600); if (!${q('#asks')}.hidden) ${q('[data-askx]')}.click(); return r`],
  ['-find', `${tab('brain')} ${q('[data-find]')}.click(); await sleep(700); const open = [...document.querySelectorAll('section, div')].find((x) => !x.hidden && x.querySelector('input[type=search], input[placeholder*="Search"]')); return { ok: !!open && !${wide}, has: !!open }`],
]
mkdirSync(out, { recursive: true }); const f = path.join(out, 'steps.mjs'); writeFileSync(f, 'export default ' + JSON.stringify(steps))
let o = ''; try { o = execFileSync(path.resolve('node_modules/electron/dist/electron'), ['test/page/film.cjs', '--no-sandbox', `http://127.0.0.1:${pp}/`, f, out], { env: { ...process.env, FILM_W: '412', FILM_H: '900' }, encoding: 'utf8', timeout: 240000, stdio: ['ignore', 'pipe', 'ignore'] }) } catch (e) { o = String(e.stdout || e.message) }
console.log(o)
const fails = [...o.matchAll(/^(-[\w-]+) \{\n "ok": false/gm)].map((m) => m[1]); if (/driver error/.test(o)) fails.push('the driver stopped'); if (!/PAGE ERRORS: \[\]/.test(o)) fails.push('the page had errors')
console.log(fails.length ? 'FAILED: ' + fails.join(', ') : 'ALL PHONE STEPS PASSED'); process.exit(fails.length ? 1 : 0)
