import { parseRemind } from './core/memory'
import { drink, setWater, water } from './core/water'
import { paintLiquid, ripple, run } from './ui/liquid'
import { showWork, startWork, type Tab, heroRot } from './phone-work'
import { startHealth } from './phone-health'
import { startOrb } from './phone-orb'
import { icons } from './phone-icons'
import { pushKeep, pushOff, pushOn, pushState } from './phone-push'
import { IOS } from './phone-voice'

/** Cortex on the phone: water, and quick capture. It knows nothing about work: the computer's phone server has no such data to give. */
type Kind = 'note' | 'idea' | 'remind'; interface Item { id: string; kind: Kind; t: string; at?: number; sent?: boolean; rung?: boolean }
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T, esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const LITE = localStorage.getItem('cx.lite') === '1'
/** The service worker reads this phone's key from here, for the buttons on a notification. */
const keyKeep = () => { if ('caches' in window) void caches.open('cx-key').then(async (c) => { if (token) await c.put('/_k', new Response(token)); else await c.delete('/_k') }).catch(() => {}) }
let token = localStorage.getItem('cx.token') ?? '', kind: Kind | null = null, items: Item[] = JSON.parse(localStorage.getItem('cx.items') ?? '[]') as Item[], owed = Number(localStorage.getItem('cx.drinks') ?? 0), busy = false, synced = false
const keep = () => { localStorage.setItem('cx.items', JSON.stringify(items.slice(-60))); localStorage.setItem('cx.drinks', String(owed)) }
const post = (p: string, b: unknown) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(b) })
const TABS: Tab[] = ['brain', 'work', 'sessions', 'home']; let tab: Tab = TABS.find((t) => t === (location.hash === '#day' ? 'home' : location.hash.slice(1))) ?? TABS.find((t) => t === localStorage.getItem('cx.tab')) ?? 'brain', work = localStorage.getItem('cx.work') === '1'
/** The Work tab is there only while the computer allows work from the phone. */
const tabs = () => { const w = !!token && work, t: Tab = w ? tab : 'home'; $('nav').hidden = !w; $('#dayb').hidden = !w; $('#workoff').hidden = !token || work || !synced; for (const x of TABS) $('#' + x).hidden = !token || t !== x; $('#home').classList.toggle('w', w); document.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); showWork(w, t); if (t === 'home' && token) { run(); paintLiquid() } }
const goTab = (t: Tab) => { const m = $('#' + t), again = tab === t; tab = t; localStorage.setItem('cx.tab', tab); tabs(); scrollTo(0, 0); if (!again) { m.classList.add('enter'); setTimeout(() => m.classList.remove('enter'), 750) } }
document.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]'); if (b) goTab(b.dataset.tab as Tab) })
icons(); const pairOrb = startOrb($<HTMLCanvasElement>('#pair canvas'))
// opening: the brain forms itself, and stays until your computer has answered (or it is clear that it will not)
const splashOrb = startOrb($<HTMLCanvasElement>('#splash canvas'), { intro: true, ...(LITE ? { n: 1600 } : {}) }); splashOrb.busy(2); splashOrb.on(true); let splashed = false
const unsplash = (say = '') => { if (splashed) return; if (say) $('#splash small').textContent = say; splashed = true; const t0 = performance.now(); const go = () => {
  if (!splashOrb.formed() && performance.now() - t0 < 6000 && !document.hidden) { setTimeout(go, 60); return } // never leave half formed
  // The brain formed in the middle travels to its place at the top of the home screen, and the page rises in under it. Anywhere else it simply fades.
  const sp = $('#splash'), hc = $<HTMLCanvasElement>('#brain canvas'), r = hc.getBoundingClientRect(), end = () => { sp.hidden = true; splashOrb.on(false) }
  if (!r.height || !$('#asks').hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) { sp.classList.add('out'); setTimeout(end, 480); return }
  const w = innerWidth, h = innerHeight, hero = hc.parentElement!, m = $('#brain')
  hero.classList.add('hold'); m.classList.add('enter'); setTimeout(() => m.classList.remove('enter'), 1200); splashOrb.busy(0); sp.classList.add('fly')
  $('#splash canvas').style.transform = `translate(${r.left + r.width / 2 - w / 2}px,${r.top + r.height / 2 - h / 2}px) scale(${Math.min(r.width * 0.5, r.height * 0.6) / Math.min(w * 0.5, h * 0.6)})`
  setTimeout(() => { heroRot(splashOrb.rot()); hero.classList.remove('hold'); sp.classList.add('out'); setTimeout(end, 340) }, 900)
}; setTimeout(go, Math.max(0, 2300 - performance.now())) }
setTimeout(unsplash, 8000)
const show = () => { if (!token) unsplash(); $('#pair').hidden = !!token; pairOrb.on(!token); tabs(); if (token) { draw(); run(); paintLiquid(); void sync() } }
const draw = () => { const w = water(); $('#you b').textContent = w.n >= w.goal ? `Goal reached: ${w.n} glasses` : `${w.n} of ${w.goal} glasses`; $('#you ul').innerHTML = items.slice(-8).reverse().map((x) => `<li>${esc(x.t)}<small>${{ note: 'Note', idea: 'Idea', remind: 'Reminder' }[x.kind]}${x.at ? ' · ' + new Date(x.at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : ''} · ${x.sent ? 'on your computer' : 'waiting to send'}</small></li>`).join('') }
const live = (ok: boolean) => { const l = $('.live'); l.textContent = ok ? '● Connected' : 'Not connected'; l.classList.toggle('ok', ok) }
async function sync() {
  if (busy || !token) return; busy = true
  try {
    const send = items.filter((x) => !x.sent), d = owed ? 1 : 0, r = await post('/p/sync', { items: send.map(({ id, kind: k, t, at }) => ({ id, kind: k, t, at })), ...(d ? { drink: d } : {}) })
    if (r.status === 401) { token = ''; localStorage.removeItem('cx.token'); keyKeep(); busy = false; return show() } if (!r.ok) throw 0
    const j = (await r.json()) as { water?: { n: number; date: string; goal: number; last: number } | null; work?: boolean }; if (!!j.work !== work || !synced) { synced = true; work = !!j.work; localStorage.setItem('cx.work', work ? '1' : '0'); tabs() } send.forEach((x) => { x.sent = true }); owed -= d; keep(); live(true); if (!work) unsplash()
    if (j.water && !owed && j.water.date === water().date && j.water.n !== water().n) { setWater({ n: j.water.n, goal: j.water.goal, last: j.water.last }); ripple(0.5, -0.05) }
    draw()
  } catch { live(false); unsplash('Your computer did not answer') } busy = false; if (owed) setTimeout(() => void sync(), 200)
}
const sip = () => { drink(); ripple(0.5, -0.07); navigator.vibrate?.(18); owed++; keep(); draw(); void sync() }
let tap = 0; const cv = $('#you canvas'); cv.addEventListener('click', (e) => { const n = Date.now(); ripple(e.offsetX / cv.clientWidth, -0.03); if (n - tap < 420) { tap = 0; sip() } else tap = n }); cv.addEventListener('keydown', (e) => { if (e.key === 'Enter') sip() })
let pairing = false
$('#pair form').addEventListener('submit', (e) => { e.preventDefault(); const m = $('#pair .msg'), c = $<HTMLInputElement>('#code'), b = $<HTMLButtonElement>('#pair button'); if (pairing) return; if (c.value.length !== 6) { m.textContent = 'The code has 6 digits.'; return } pairing = true; b.disabled = true; m.textContent = 'Connecting…'
  post('/p/pair', { code: c.value, name: IOS ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Phone' }).then(async (r) => { const j = (await r.json()) as { token?: string; error?: string }; if (j.token) { token = j.token; localStorage.setItem('cx.token', token); c.value = ''; m.textContent = ''; keyKeep(); show(); void pushKeep(post).then(() => pushDraw()) } else { m.textContent = j.error ?? 'That did not work.'; c.value = ''; c.focus() } }).catch(() => { m.textContent = 'The computer did not answer.' }).finally(() => { pairing = false; b.disabled = false }) })
// digits only, and the sixth one connects: no need to find the button
$('#code').addEventListener('input', () => { const c = $<HTMLInputElement>('#code'), v = c.value.replace(/\D/g, '').slice(0, 6); if (v !== c.value) c.value = v; if (v.length === 6) $<HTMLFormElement>('#pair form').requestSubmit(); else if (v) $('#pair .msg').textContent = '' })
const add = (k: Kind, t: string, at?: number) => { const b = new Uint8Array(8); crypto.getRandomValues(b); items.push({ id: 'p' + [...b].map((x) => x.toString(16).padStart(2, '0')).join(''), kind: k, t, ...(at ? { at } : {}) }); keep(); draw(); void sync() }
/** The ask bar also takes "remind me at 4pm to…", "note …" and "idea …": kept on the phone and filed on the computer, no AI. Returns what to say, or null when the text is something else. */
function capture(text: string): string | null {
  const when = (at: number) => new Date(at).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })
  if (/^(?:please\s+)?remind(?:er)?\b/i.test(text)) { const r = parseRemind(text.replace(/^(?:please\s+)?remind(?:er)?\b(?:\s+me)?/i, 'remind me')); if (!r) return 'When should I remind you? Add a time, for example “remind me at 4pm to check the build” or “remind me in 20 minutes to call Jay”.'; add('remind', r.t, r.at); return `Reminder set for ${when(r.at)}: ${r.t}` }
  if (/^(?:i (?:just )?)?(?:drank|had)(?: a| some| one)?(?: glass(?: of)?)? ?water$/i.test(text)) { sip(); const w = water(); return `Counted. ${w.n} of ${w.goal} glasses today.` }
  const m = /^(note|idea|remember)\b(?:\s+that)?\s*[:,-]?\s*(.+)/is.exec(text); if (!m) return null
  const k: Kind = m[1]!.toLowerCase() === 'idea' ? 'idea' : 'note'; add(k, m[2]!.trim()); return k === 'idea' ? 'Idea saved.' : 'Note saved.'
}
const ta = $<HTMLTextAreaElement>('#you textarea'), msg = $('#you .msg'), now = (): Kind => kind ?? (/^remind\b/i.test(ta.value) && parseRemind(ta.value) ? 'remind' : /^idea\b/i.test(ta.value) ? 'idea' : 'note')
const hint = () => { const k = now(), r = k === 'remind' ? parseRemind(ta.value) : null; document.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k))); msg.textContent = k !== 'remind' || !ta.value.trim() ? '' : r ? `Your computer will remind you ${new Date(r.at).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}` : 'Add a time, for example “at 4pm” or “tomorrow at 10”.' }
ta.addEventListener('input', hint); document.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]'); if (b) { kind = b.dataset.k as Kind; hint() } })
$('#you form').addEventListener('submit', (e) => { e.preventDefault(); const v = ta.value.trim(); if (!v) return; const k = now(), r = k === 'remind' ? parseRemind(v) : null; if (k === 'remind' && !r) return hint(); add(k, r?.t ?? v.replace(/^idea\s*[:,-]?\s*/i, ''), r?.at); ta.value = ''; kind = null; hint(); msg.textContent = 'Saved.' })
setInterval(() => { if (!document.hidden) void sync() }, 5000); document.addEventListener('visibilitychange', () => { if (!document.hidden) void sync() }); startWork(() => token, goTab, capture, unsplash); keyKeep(); startHealth(() => token, () => ({ view: tab, lite: LITE }))
{ const sp = $<HTMLInputElement>('#wspeak'), li = $<HTMLInputElement>('#wlite'); sp.checked = localStorage.getItem('cx.speak') !== '0'; li.checked = LITE; sp.addEventListener('change', () => localStorage.setItem('cx.speak', sp.checked ? '1' : '0')); li.addEventListener('change', () => { localStorage.setItem('cx.lite', li.checked ? '1' : '0'); location.reload() }) }
// Where the keyboard does not make the page smaller (an iPhone), the screens that fill the phone end above it, so the box you type in stays in view
{ const vv = window.visualViewport; if (vv) { const kb = () => { const h = Math.round(innerHeight - vv.height - vv.offsetTop); document.documentElement.style.setProperty('--kb', vv.scale < 1.01 && h > 80 ? h + 'px' : '0px') }; vv.addEventListener('resize', kb); vv.addEventListener('scroll', kb) } }
 hint(); show()
// a reminder you wrote on the phone also rings here while Cortex is open on the phone (the computer rings it too)
const ring = () => { const due = items.find((x) => x.kind === 'remind' && x.at && x.at <= Date.now() && !x.rung); if (!due || !$('#ring').hidden) return; due.rung = true; keep(); $('#ring span').innerHTML = `<small>Reminder</small>${esc(due.t)}`; $('#ring').hidden = false; navigator.vibrate?.([200, 120, 200]) }
$('#ring button').addEventListener('click', () => { $('#ring').hidden = true; ring() }); setInterval(ring, 15000); ring()

// notifications while the app is closed
const PUSH: Record<string, string> = { on: 'On. Reminders, jobs that need you and Claude waiting reach this phone, also when Cortex is closed.', off: 'Off. Turn on to get reminders, jobs that need you and Claude waiting, also when Cortex is closed.', denied: IOS ? 'Notifications are blocked for Cortex. Allow them in Settings, under Notifications, Cortex.' : 'Notifications are blocked for Cortex. Allow them in the site settings of this page.', insecure: 'Needs the secure address. Open the https address from Settings, Phone, on your computer, pair there, then turn this on.', unsupported: IOS ? (matchMedia('(display-mode: standalone)').matches ? 'This iPhone cannot do notifications for Cortex. They need iOS 16.4 or newer.' : 'On an iPhone, add Cortex to the Home Screen first: tap Share, then “Add to Home Screen”, and open it from there.') : 'This browser cannot do notifications. Use Chrome.' }
const pushDraw = async (say = '') => { const st = await pushState(), b = $<HTMLButtonElement>('#pushb'); $('#pushs').textContent = say || PUSH[st]!; b.hidden = st !== 'on' && st !== 'off'; b.textContent = st === 'on' ? 'Turn off' : 'Turn on'; b.classList.toggle('p', st === 'off'); b.dataset.st = st }
$('#pushb').addEventListener('click', async () => { const b = $<HTMLButtonElement>('#pushb'); b.disabled = true; const say = b.dataset.st === 'on' ? await pushOff(post) : await pushOn(post); b.disabled = false; void pushDraw(say) })
navigator.serviceWorker?.addEventListener('message', (e) => { const t = TABS.find((x) => x === (e.data as { tab?: string } | null)?.tab); if (t && token) goTab(t) })
void pushDraw(); if (token) void pushKeep(post)
