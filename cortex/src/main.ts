import { patch } from './ui/patch'
import './ui/style.css'
import { store } from './core/store'
import { hearDay, keepKnown } from './core/logday'
import { startKeep } from './core/keep'
import { startHand } from './core/hand'
import { knownWork } from './core/dayapi'
import type { OrgSnapshot } from './core/models'
import { ParticleEngine } from './particles/engine'
import { fresh, onFresh, startLiveSync, syncNow } from './core/livesync'
import { getView, views, type ViewInstance } from './views/registry'
import { hasCap, loadCaps, onCaps } from './core/caps'
import './views/brain'
import './views/lean'
import { mountPrefs } from './ui/prefs'
import { mountFront } from './core/front'
import { hasTeam, isMine, mineFirst, pullAlerts } from './core/myteam'
import { mountPair } from './ui/pair'
import { mountSetup } from './ui/setup'
import './views/office'
import './views/terminals'
import './views/people'
import './views/day'
import './views/teamday'
import './views/triage'
import './views/works'
import { startWorks } from './core/works'
import './views/cockpit'
import './views/reviews'
import './views/classic'
import './views/connected' // last, so the number keys of the screens before it stay as they were
import { MockAdapter } from './adapters/mock'
import { LiveAdapter } from './adapters/live'
import { snapshot, type Adapter } from './adapters/types'
import { esc, h, icon } from './ui/dom'
import { mountDrawer } from './ui/drawer'
import { mountConnections } from './ui/connections'
import gsap from 'gsap'
import { initWorkspace, isOpen as wsOpen, resumeTo } from './workspace'
import { onEvent } from './core/events'
import { hotPeople } from './core/intel'
import { mountAssistant } from './ui/assistant'
import { mountQuickLog } from './ui/quicklog'
import { mountNotifications } from './ui/notifications'
import { mountExclusive } from './ui/exclusive'
import { GO, mountKeys } from './ui/keys'
import { mountPalette } from './ui/palette'
import { startNotify } from './core/notify'
import { startPhone } from './core/phone'
import { mountHub } from './ui/hub'
import { startTeams } from './core/teams'
import { mountIsle } from './ui/isle'
import { mountHover } from './ui/hover'
import { mountRound } from './ui/round'
import { spots } from './core/places'
import { fullFor, mountEdges } from './ui/edges'
import { mountJobs } from './ui/jobs'
import { pullLimits } from './core/claude'
import { mountVoice } from './voice/voice'
import { isOpen, myItems, onTriage, startTriageWatch } from './core/triage'
import { startReminders } from './core/remind'
import './ui/theme.css'

const app = document.getElementById('app')!
const stage = h('div', 'stage'), canvas = h('canvas', 'gl'), overlay = h('div', 'overlay'), dock = h('nav', 'dock'), sync = h('div', 'sync glass')
stage.append(canvas, overlay); app.append(stage, dock, sync); mountDrawer(app)

const lowPower = matchMedia('(prefers-reduced-motion: reduce)').matches
let engine: ParticleEngine | null = null
try { engine = new ParticleEngine(canvas) } catch { engine = null } // no WebGL: Classic only
const motionFlag = () => { document.documentElement.dataset.motion = store.get('settings').anim }; motionFlag(); store.on('settings', motionFlag)
if (engine) engine.setAnimLevel(lowPower ? 'reduced' : store.get('settings').anim)
initWorkspace(app, engine)
mountAssistant(app); mountHub(app); mountVoice(); startPhone(); mountQuickLog(app); mountNotifications(app); mountPalette(app); startNotify(); startReminders(); startTriageWatch(); mountExclusive(); mountIsle(app); mountEdges(app); mountJobs(app); startWorks(); startTeams(); void pullLimits(); setInterval(() => void pullLimits(), 30000)
hearDay(); void startKeep(); startHand()
addEventListener('cortex:view', ((e: CustomEvent<string>) => void show(e.detail)) as EventListener)
if (engine) engine.setCount(store.get('settings').particles || 'auto')

let inst: ViewInstance | null = null, curId = '', introDone = false, leanOn = false
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** The wake-up: particles swirl into a brain, neurons ignite one by one, arcs draw, then the morning card appears. Any key or click skips it. */
async function intro() {
  const o = store.get('org'); if (!engine || !o) return
  introDone = true; document.body.classList.add('intro')
  const cap = h('div', 'introcap', `<small>${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</small><b>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${esc((o.me ?? '').split(' ')[0] || 'there')}</b>`); app.append(cap)
  engine.neurons.setReveal(0)
  void engine.morphTo('galaxy', { duration: 0.01, swirl: false })
  let done = false
  const finish = () => { if (done) return; done = true; tl.kill(); engine!.finishMorph(); engine!.neurons.setReveal(1); document.body.classList.remove('intro'); cap.remove(); removeEventListener('pointerdown', finish); removeEventListener('keydown', finish); dispatchEvent(new CustomEvent('cortex:flourish')) }
  const tl = gsap.timeline({ onComplete: finish })
  const r = { v: 0 }
  tl.add(() => void engine!.morphTo('brain', { duration: 3.2 }), 0.15)
    .fromTo(cap, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.9, ease: 'power2.out' }, 0.6)
    .to(r, { v: 1, duration: 2.1, ease: 'none', onUpdate: () => engine!.neurons.setReveal(r.v) }, 1.9)
    .to(cap, { opacity: 0, y: -10, duration: 0.7, ease: 'power2.in' }, 3.5)
    .add(() => { const me = o.members.find((m) => m.name === o.me)?.id; if (me) hotPeople(o, 5).forEach((x, i) => setTimeout(() => engine!.neurons.synapse(me, x.id, x.tone === 'bad' ? '#ff5d6c' : '#ffb454'), 250 * i)); document.body.classList.remove('intro'); dispatchEvent(new CustomEvent('cortex:flourish')) }, 4.0)
    .to({}, { duration: 0.8 }, 4.0)
  setTimeout(() => { addEventListener('pointerdown', finish); addEventListener('keydown', finish) }, 400)
}
const replay = () => { introDone = false; void show('brain') }
addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if ((e.key === 'i' || e.key === 'I') && !t.matches?.('input,textarea,select') && !t.isContentEditable && !e.metaKey && !e.ctrlKey && !e.altKey) replay() })
let showTk = 0
async function show(id: string) {
  // a newer call wins: an older one still waiting (the dive out, the intro) must not mount its screen on top afterwards
  const tk = ++showTk
  // a screen that is parked, or a 3D screen switched off in Settings, is never drawn: whatever asked for it gets the screen that stands in
  const park = getView(id); if (park?.parked) id = park.parked; else if (off3d(id)) id = 'brain'
  const want = getView(id); if (want?.needs && !want.needs.every(hasCap)) id = 'brain' // its program is not on this computer
  const asked = getView(id), def = (asked && !(asked.fallback && engine) ? asked : engine ? getView('brain') : getView('classic'))!
  const useGL = engine && (def.particleShape || def.own3d), prev = curId; curId = def.id
  const leanUI = store.get('settings').home === 'lean'; document.documentElement.dataset.ui = leanUI ? 'lean' : '3d'
  const lean = def.id === 'brain' && leanUI, wasLean = leanOn; leanOn = lean
  const eff = lean ? getView('lean')! : useGL ? def : getView('classic')!
  const calm = !!engine && engine.anim === 'full'
  if (calm && !wasLean && !leanUI && prev === 'brain' && def.own3d && !document.body.classList.contains('intro')) { void engine!.scaleTo(3.2, 0.6); canvas.style.opacity = '0'; await sleep(520); if (tk !== showTk) return } // dive out of the brain
  inst?.unmount(); inst = null
  const shown = lean ? 'brain' : eff.id
  store.set('view', shown); store.set('settings', { ...store.get('settings'), view: shown })
  const particles = !leanUI && !!(useGL && def.particleShape)
  canvas.style.opacity = particles ? '1' : '0'; canvas.style.pointerEvents = particles ? '' : 'none'; engine?.setPaused(!particles)
  if (particles) { const first = !introDone && def.id === 'brain' && calm && !new URLSearchParams(location.search).has('nointro'); if (first) { await intro(); if (tk !== showTk) return } else if (wsOpen()) resumeTo(def.particleShape!); else { if (calm && prev && prev !== def.id) { engine!.scaleTo(0.45, 0); void engine!.scaleTo(1, 0.9) } void engine!.morphTo(def.particleShape!) } } else if (!wsOpen()) engine?.scaleTo(1, 0)
  fullFor(shown); inst = eff.mount({ root: overlay, stage, engine: engine! })
  paintDock(shown)
}
/** One flat row of screens: icons, with the name shown on the one you are in. Keys: 1–8, or G then a letter. */
const GO_KEY: Record<string, string> = Object.fromEntries(GO.map(([k, v]) => [v, k.toUpperCase()]))
const tabs = views().filter((v) => !v.fallback && !v.parked)
const spotOf = () => spots(tabs.map((v) => v.id))
/** A 3D screen that stands nowhere is switched off: it is never drawn. Home always stays. */
function off3d(id: string) { const s = id !== 'brain' && getView(id)?.own3d ? spotOf().find((x) => x.id === id) : null; return !!s && !s.side && !s.round }
/** The screens you can go to, in your order: this is what the number keys count. */
const shownTabs = () => spotOf().filter((s) => s.side || s.round || s.id === 'brain').map((s) => tabs.find((v) => v.id === s.id)!).filter((v) => !gated(v))
function paintDock(id: string) { dock.querySelectorAll<HTMLElement>('button[data-v]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === id))) }
tabs.forEach((v, i) => {
  const b = h('button', 'tab', `${icon(v.icon)}<span>${v.name}</span><em hidden></em>`); b.dataset.v = v.id
  b.setAttribute('aria-label', v.name); b.onclick = () => void show(v.id); dock.appendChild(b); void i
})
function paintTabs() {
  const on = shownTabs(), all = spotOf(); tabs.forEach((v) => { const b = dock.querySelector<HTMLElement>(`button[data-v="${v.id}"]`); if (!b) return; const n = on.indexOf(v); const at = all.findIndex((x) => x.id === v.id); b.hidden = n < 0 || !all[at]!.side; b.style.order = String(at); b.title = `${v.id === 'brain' && store.get('settings').home === 'lean' ? 'Home' : v.name}${n >= 0 && n < 9 ? ' · ' + (n + 1) : ''}${GO_KEY[v.id] ? ' · G then ' + GO_KEY[v.id] : ''}` })
  const cur = getView(curId); if (cur && (gated(cur) || off3d(cur.id))) void show('brain')
}
// A screen whose program is missing on this computer (Terminals, Works without Hivemind) is taken out of the dock, and leaving it on lands you back on Brain.
const gated = (v: { needs?: ('hive' | 'claude')[] }) => !!(v.needs && !v.needs.every(hasCap))
onCaps(paintTabs)
// At the foot of the navigation: Settings and the shortcuts. They are not screens, so the number keys pass them by.
{ const foot = (cls: string, ic: string, name: string, key: string, run: () => void) => { const b = h('button', 'tab ' + cls, `${icon(ic)}<span>${name}</span>`); b.title = `${name} ( ${key} )`; b.setAttribute('aria-label', name); b.onclick = run; dock.append(b) }; dock.append(h('i', 'dsep')); foot('preftop', 'settings', 'Settings', ',', () => dispatchEvent(new CustomEvent('cortex:prefs'))); foot('helptop', 'help', 'Shortcuts', '?', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }))) }
// A number on Triage: how many of your tickets nobody has started.
onTriage(() => { const n = myItems().filter(isOpen).length, e = dock.querySelector<HTMLElement>('button[data-v=triage] em'); if (e) { e.textContent = String(n); e.hidden = !n } })
addEventListener('keydown', (e) => { const n = Number(e.key), v = shownTabs()[n - 1]; if (v && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target instanceof HTMLElement && (e.target.matches('input,textarea,select') || e.target.isContentEditable))) void show(v.id) })
/** The first dock tab is the home screen: it takes the name and icon of the layout chosen in Settings. */
function paintHome() { const b = dock.querySelector<HTMLElement>('button[data-v=brain]'), lean = store.get('settings').home === 'lean'; if (!b) return; const name = lean ? 'Home' : 'Brain'; b.innerHTML = `${icon(lean ? 'grid' : 'brain')}<span>${name}</span><em hidden></em>`; b.setAttribute('aria-label', name); b.title = `${name} · 1` }
paintHome(); paintTabs()
mountPair(app)
mountSetup(app)
mountPrefs((keys) => {
  if (keys.includes('anim')) engine?.setAnimLevel(store.get('settings').anim)
  if (keys.includes('screens')) paintTabs()
  if (keys.some((k) => ['bars', 'side', 'top'].includes(k))) fullFor()
  if (keys.includes('home')) { paintHome(); paintTabs(); void show('brain') }
})
mountHover(); mountRound(app, { screens: () => shownTabs().map((v) => v.id), cur: () => curId, go: (id) => void show(id) })
mountKeys(app, (v) => void show(v), () => shownTabs().map((t) => t.id), () => curId)
mountFront()
// the team is read once at the start; when it changes in Setup the people list is laid out again
void pullAlerts(); addEventListener('cortex:team', () => { const o = store.get('org'); if (o) { lastSig = ''; setOrg({ ...o }) } })
document.addEventListener('cortex:go', (e) => { void show((e as CustomEvent<string>).detail) })

// Data: real sources through the bridge. Seeded sample data is only a labelled fallback when the bridge is unreachable.
const live = new LiveAdapter(), mock = new MockAdapter()
mountConnections(app, sync, () => sync_(true))
let adapter: Adapter = live
let retry = 0
/** The data without its clock times. Most refreshes bring back exactly what is already on screen, and then nothing is redrawn. */
let lastOrg: OrgSnapshot | null = null, lastSig = ''
const sigOf = (o: OrgSnapshot) => JSON.stringify({ ...o, syncedAt: 0, azureAt: 0, sources: (o.sources ?? []).map((s) => [s.id, s.state]) })
function setOrg(o: OrgSnapshot) {
  // the people you defined as your team come first on every screen, and carry a mark
  if (hasTeam()) o = { ...o, members: mineFirst(o.members.map((m) => ({ ...m, mine: isMine(m.name) })), (m) => m.name) }
  const sig = sigOf(o), cur = store.get('org')
  if (cur && cur === lastOrg && sig === lastSig) { Object.assign(cur, { syncedAt: o.syncedAt, azureAt: o.azureAt, sources: o.sources }); return }
  lastOrg = o; lastSig = sig; store.set('org', o); keepKnown(knownWork(o))
}
async function sync_(force = false) {
  store.set('sync', { state: 'syncing', at: Date.now() })
  try { setOrg(await live.load(force)); adapter = live; store.set('sync', { state: 'ok', at: Date.now() }) }
  catch (e) {
    if (!store.get('org')) { store.set('org', await snapshot(mock, 'mock')); adapter = mock }
    store.set('sync', { state: navigator.onLine ? 'error' : 'offline', at: Date.now(), error: 'Cortex cannot reach its helper program. Close Cortex and open it again.' })
    if (store.get('org')?.source === 'mock' && !retry) retry = window.setTimeout(() => { retry = 0; void sync_() }, 5000) // keep trying until real data arrives
  }
}
const ageTxt = (ms: number) => { const m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago` }
const paintSync = () => {
  const s = store.get('sync'), o = store.get('org')
  if (o?.source !== 'bridge') { patch(sync, `<i class="${s.state}"></i>${o ? 'sample data' : '…'} · ${s.state}`); sync.title = s.error ?? ''; sync.dataset.a = 'conn'; return }
  const age = o.azureAt ? Date.now() - o.azureAt : Infinity, cls = fresh.running ? 'syncing' : age > 60 * 60000 || !fresh.hubUp && age > 15 * 60000 ? 'error' : age > 10 * 60000 ? 'warn' : 'ok'
  patch(sync, `<i class="${s.state === 'error' ? 'error' : cls}"></i><button class="synctxt" data-a="conn" title="Connections">Azure ${fresh.running ? 'syncing' + (fresh.phase ? ': ' + fresh.phase.toLowerCase().slice(0, 28) : '…') : isFinite(age) ? ageTxt(age) : 'never'}</button><span class="sep">·</span><span title="${fresh.stream === 'live' ? 'Terminals and changes are pushed the moment they happen' : 'Live stream unavailable: checking every minute'}">${fresh.stream === 'live' ? 'terminals live' : 'polling'}</span><button class="syncbtn" data-sync title="${fresh.direct ? 'Read Azure DevOps again now' : fresh.hubUp ? 'Ask Lead Review Hub to sync Azure now' : 'Lead Review Hub is not running on :4317'}" ${fresh.running ? 'disabled' : ''}>↻</button>`)
  sync.title = cls === 'ok' ? '' : fresh.direct ? (fresh.hubUp ? 'Azure data is getting old. ↻ reads Azure DevOps again now.' : 'Azure DevOps does not answer. Check the address and token in Settings, Connections.') : fresh.hubUp ? 'Azure data is getting old. Lead Review Hub syncs on its own timer; ↻ asks it to sync now.' : 'Lead Review Hub is not running, so Azure data cannot refresh. Start Lead Review Hub again on the computer that runs it.'
}
sync.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-sync]')) { void syncNow().then((r) => { if (!r.ok) { sync.title = r.why ?? ''; paintSync() } }) } })
onFresh(paintSync)
store.on('sync', paintSync); store.on('org', paintSync); paintSync()
;(async () => {
  // adapt the dock to what is installed here; it corrects a moment after launch if the last answer has changed,
  // and again when Setup changed something or the bridge came back (a tool may have been installed meanwhile)
  void loadCaps(); addEventListener('cortex:setup-changed', () => void loadCaps()); onEvent('hello', () => void loadCaps())
  // a link can open one screen: /?view=reviews
  await sync_(); { const want = new URLSearchParams(location.search).get('view'); await show(want && getView(want) ? want : store.get('view')) }
  // a screen that changed something on the server asks for the data to be read again
  addEventListener('cortex:refresh', () => void sync_())
  startLiveSync({ refresh: (f) => sync_(f), azureAge: () => { const a = store.get('org')?.azureAt; return a ? Date.now() - a : 0 } })
  const feed = (e: import('./core/models').ActivityEvent) => store.set('activity', [e, ...store.get('activity')].slice(0, 30))
  // the feed follows the adapter, whoever changed it (the timer here, or a sync asked by the live stream): sample events must stop once real data is in
  let off = adapter.subscribe(feed), fedBy = adapter
  store.on('sync', () => { if (fedBy !== adapter) { off(); fedBy = adapter; off = adapter.subscribe(feed) } })
  setInterval(() => void sync_(), store.get('settings').refreshSec * 1000)
})()
void adapter


;(window as unknown as { cortex: unknown }).cortex = { store, engine, live, refresh: () => sync_(true), replay }
