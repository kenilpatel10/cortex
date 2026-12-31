import { store, type Settings } from '../core/store'
import { ACCENTS, BASES, accentOf, applyTheme, baseOf, vars } from '../core/theme'
import { askDesktop, desktopState, KIND_LABEL, prefs, setPref } from '../core/notify'
import { setWater, water } from '../core/water'
import { views } from '../views/registry'
import { li } from './lucide'
import { clapOn, setClap } from '../voice/voice'

/**
 * The parts of the Settings page that are about how Cortex looks and behaves here: Appearance, Notch and navigation, Desktop and voice, and how alerts show.
 * (The page itself, and everything about your work and connections, is setup.ts.) Each choice works at once and is kept in this browser; the desktop ones are kept by the app.
 */
interface Desk { stay: boolean; place: string; wall: boolean; login: boolean; canLogin: boolean; links: string; browsers: [string, string][]; ask: string; voice: string; lost: string[]; mac: boolean }
type Shell = { desk?: (k?: string, v?: unknown) => Promise<Desk | null> }
const shell = () => (window as unknown as { cortexDesktop?: Shell }).cortexDesktop
let desk: Desk | null = null, clapErr = ''
export const pullDesk = async (): Promise<void> => { try { desk = (await shell()?.desk?.()) ?? null } catch { desk = null } }

const now = () => store.get('settings')
const NOTCH: [string, string, string][] = [['water', 'Water and what is playing', 'drop'], ['teams', 'Teams', 'users'], ['brief', 'Morning brief', 'sparkles'], ['ask', 'Ask Cortex', 'message'], ['voice', 'Talk', 'mic'], ['bell', 'Notifications', 'bell']]
/** Save one choice and let the app follow it. */
export function setSetting(p: Partial<Settings>): void {
  const s: Settings = { ...now(), ...p }; store.set('settings', s); if ('theme' in p || 'tint' in p) applyTheme(s); if ('notch' in p) paintNotch()
  dispatchEvent(new CustomEvent('cortex:setting', { detail: Object.keys(p) }))
}
export function paintNotch(): void { document.documentElement.dataset.nonotch = (now().notch ?? []).join(' ') }

const row = (ic: string, name: string, sub: string, ctl: string) => `<div class="cfr"><i>${li(ic, 17)}</i><span><b>${name}</b>${sub ? `<small>${sub}</small>` : ''}</span>${ctl}</div>`
const sw = (key: string, on: boolean, label: string, off = false) => `<button class="cfs" role="switch" aria-checked="${on}" aria-label="${label}" data-set="${key}"${off ? ' disabled' : ''}><i></i></button>`
const seg = (key: string, cur: string, label: string, l: [string, string][]) => `<div class="cfg" role="radiogroup" aria-label="${label}">${l.map(([v, n]) => `<button role="radio" aria-checked="${cur === v}" data-set="${key}" data-val="${v}">${n}</button>`).join('')}</div>`
const css = (v: Record<string, string>) => Object.entries(v).map(([k, x]) => `${k}:${x}`).join(';')

function look(): string {
  const s = now(), b = baseOf(s), a = accentOf(s)
  return `<h3>Appearance</h3><p class="slead">Colours and motion. A choice shows at once, everywhere in Cortex.</p>
    <h4 class="sh4">Theme</h4><div class="thms" role="radiogroup" aria-label="Theme">${BASES.map((x) => `<button class="thm" role="radio" aria-checked="${x.id === b.id}" data-set="theme" data-val="${x.id}" style="${css(vars(x, a))}"><span class="thp"><u></u><u></u><u></u><i></i></span><b>${x.name}</b><small>${x.sub}</small></button>`).join('')}</div>
    <h4 class="sh4">Accent</h4><div class="acs" role="radiogroup" aria-label="Accent">${ACCENTS.map((x) => `<button class="acd" role="radio" aria-checked="${x.id === a.id}" data-set="tint" data-val="${x.id}" style="${css(vars(b, x))}"><i></i>${x.name}</button>`).join('')}</div>
    <p class="shelp">Green, amber and red are not offered: they mean finished, needs you and failed.</p>
    <h4 class="sh4">Interface</h4><div class="cfl">
    ${row('brain', 'Home screen', 'Lean is flat and calm, and lighter on the computer', seg('home', s.home ?? '3d', 'Home screen', [['3d', '3D'], ['lean', 'Lean']]))}
    ${row('activity', 'Motion', 'Off: nothing moves by itself', seg('anim', s.anim, 'Motion', [['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']]))}</div>`
}
function bars(): string {
  const s = now(), hv = s.hover !== 'off', w = water(), hrs = (k: 'from' | 'to', lo: number) => `<select data-water="${k}" aria-label="${k === 'from' ? 'From' : 'Until'}">${Array.from({ length: 24 }, (_, i) => i + lo).map((n) => `<option value="${n}"${w[k] === n ? ' selected' : ''}>${String(n).padStart(2, '0')}:00</option>`).join('')}</select>`
  const pick = (k: 'goal' | 'every', l: number[], f: (n: number) => string) => `<select data-water="${k}" aria-label="${k === 'goal' ? 'Goal' : 'How often'}">${[...new Set([...l, w[k]])].sort((x, y) => x - y).map((n) => `<option value="${n}"${w[k] === n ? ' selected' : ''}>${f(n)}</option>`).join('')}</select>`
  return `<h3>Notch and navigation</h3><p class="slead">What stands at the edges of the window, and how it comes out.</p>
    <h4 class="sh4">Notch</h4><div class="cfl">
    ${row('sparkles', 'Open under the pointer', 'Rest on an icon to see its panel, move away and it closes. A click keeps it open', sw('hover', hv, 'Open under the pointer'))}
    ${row('timer', 'How long to rest', 'Slower means fewer panels opening by accident', seg('hoverMs', s.hoverMs ?? 'normal', 'How long to rest', [['quick', 'Quick'], ['normal', 'Normal'], ['slow', 'Slow']]))}</div>
    <h4 class="sh4">In the notch</h4><div class="cfc">${NOTCH.map(([id, n, ic]) => { const on = !(s.notch ?? []).includes(id); return `<button class="cfx" role="switch" aria-checked="${on}" data-set="notch" data-val="${id}">${li(ic, 15)}${n}</button>` }).join('')}</div>
    <h4 class="sh4">Navigation</h4><div class="cfl">
    ${row('full', 'Slides away', 'Move the pointer to that side of the window and it comes out', seg('bars', s.bars ?? 'hover', 'Slides away', [['hover', 'Everywhere'], ['hide', 'Working screens'], ['show', 'Never']]))}
    ${row('grid', 'Side', 'Where the navigation stands', seg('side', s.side ?? 'right', 'Side', [['left', 'Left'], ['right', 'Right']]))}
    ${views().filter((v) => v.own3d && !v.fallback && !v.parked).map((v) => row('layers', v.name, 'A 3D screen. Off: not in the navigation, never drawn', sw('hide:' + v.id, !(s.hide ?? []).includes(v.id), v.name))).join('')}</div>
    <h4 class="sh4">Water reminders</h4><div class="cfl">${row('drop', 'Remind me to drink', w.on ? 'A glass comes out of the notch' : 'Off', sw('water', w.on, 'Water reminders'))}
    ${w.on ? row('gauge', 'Goal and hours', '', `<div class="cfsel">${pick('goal', [4, 6, 8, 10, 12], (n) => n + ' glasses')}${pick('every', [30, 45, 60, 75, 90, 120], (n) => `every ${n} min`)}${hrs('from', 0)}${hrs('to', 1)}</div>`) : ''}</div>`
}
function deskHtml(): string {
  const d = desk, no = 'Only in the Cortex app, not in a browser'
  return `<h3>Desktop and voice</h3><p class="slead">Cortex outside its own window: at the screen’s notch, in the menu bar, and by voice.</p>
    ${!d ? `<p class="snote">${no}.</p>` : `<h4 class="sh4">Ask from anywhere</h4><div class="cfl">
    ${row('sparkles', d.mac ? 'Stay at the notch' : 'Stay at the top', 'A small sign over every app. It opens under the pointer', sw('d:stay', d.stay, 'Stay at the notch'))}
    ${row('full', 'Where it comes out', d.place === 'free' ? 'You dragged it to its own place. Pick one to put it back' : '', seg('d:place', d.place, 'Where it comes out', [['top', 'Top'], ['center', 'Centre'], ['bottom', 'Bottom']]))}
    ${row('message', 'Type', 'Shortcut, from any app', `<kbd>${d.ask || 'Taken by another app'}</kbd>`)}${row('mic', 'Talk', 'Shortcut, from any app', `<kbd>${d.voice || 'Taken by another app'}</kbd>`)}</div>
    <h4 class="sh4">On this computer</h4><div class="cfl">
    ${row('zap', 'Start at login', d.canLogin ? 'Out of sight, so reminders and alerts work' : 'Open Cortex from Applications for this', sw('d:login', d.login, 'Start at login', !d.canLogin))}
    ${row('brain', 'Live wallpaper', 'The particle brain behind your windows. Uses some battery', sw('d:wall', d.wall, 'Live wallpaper'))}
    ${d.browsers.length > 1 ? row('external', 'Open links in', '', seg('d:links', d.links, 'Open links in', d.browsers.map(([v, n]) => [v, n === 'Default browser' ? 'Default' : n]))) : ''}</div>`}
    <h4 class="sh4">Voice</h4><div class="cfl">${row('mic', 'Clap twice to talk', clapErr || 'Keeps the microphone on. Sound is checked on this computer, never saved or sent', sw('clap', clapOn(), 'Clap twice to talk'))}</div>`
}
/** Under Alerts: how they show in this window. */
export function alertsHere(): string {
  const p = prefs(), dk = desktopState(), one = (k: keyof typeof p, n: string, sub = '') => row('bell', n, sub, sw('n:' + k, p[k], n))
  return `<h4 class="phh">How they show here</h4><div class="cfl">${one('sound', 'Chime')}${one('glow', 'Glowing screen border')}${one('desktop', 'Desktop alerts', dk === 'denied' ? 'Blocked in this window’s settings' : '')}${dk === 'default' ? `<div class="sa"><button class="act" data-set="allow">Allow desktop alerts</button></div>` : ''}${one('nudges', 'Day nudges', 'Plan the day, a midday check, close the day')}</div>
    <h4 class="phh">What the bell counts</h4><div class="cfl">${(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((k) => one(k, KIND_LABEL[k])).join('')}</div>`
}
export const PREF_TABS = ['look', 'bars', 'desk']
export const prefBody = (tab: string): string => (tab === 'look' ? look() : tab === 'bars' ? bars() : deskHtml())
/** A click on one of these controls. True when it was one; `again` draws the page anew. */
export function prefClick(b: HTMLElement, again: () => void): boolean {
  const k = b.dataset.set, v = b.dataset.val ?? '', on = b.getAttribute('aria-checked') !== 'true'; if (!k) return false
  if (k.startsWith('d:')) { void shell()?.desk?.(k.slice(2), v || (b.getAttribute('role') === 'switch' ? on : v)).then((d) => { desk = d ?? desk; again() }); return true }
  if (k.startsWith('n:')) setPref(k.slice(2) as never, on); else if (k === 'allow') { void Promise.resolve(askDesktop()).then(again); return true }
  else if (k === 'clap') { void setClap(on).then((e) => { clapErr = e ?? ''; again() }); return true }
  else if (k === 'water') setWater({ on })
  else if (k === 'hover') setSetting({ hover: on ? 'on' : 'off' })
  else if (k === 'notch') { const l = now().notch ?? []; setSetting({ notch: on ? l.filter((x) => x !== v) : [...l, v] }) }
  else if (k.startsWith('hide:')) { const id = k.slice(5), l = now().hide ?? []; setSetting({ hide: on ? l.filter((x) => x !== id) : [...l, id] }) }
  else setSetting({ [k]: v } as Partial<Settings>)
  again(); return true
}
export function prefChange(t: HTMLSelectElement, again: () => void): boolean { const k = t.dataset.water; if (!k) return false; setWater({ [k]: Number(t.value) }); again(); return true }
/** Words to find a setting by: what it is called, other words for it, and the section it is in. */
export const FIND: [string, string, string][] = [
  ['Theme', 'colour color dark black graphite nebula ocean ember midnight', 'look'], ['Accent', 'colour color blue violet pink cyan silver', 'look'], ['Home screen', '3d lean interface', 'look'], ['Motion', 'animation reduced', 'look'],
  ['Open under the pointer', 'hover notch cursor', 'bars'], ['How long to rest', 'hover delay speed', 'bars'], ['In the notch', 'icons water teams brief ask talk bell', 'bars'], ['Navigation', 'bar dock side hide slide left right', 'bars'], ['Water reminders', 'drink glass goal', 'bars'],
  ['Ask from anywhere', 'shortcut notch sign island place', 'desk'], ['Start at login', 'autostart', 'desk'], ['Live wallpaper', 'background brain battery', 'desk'], ['Open links in', 'browser safari chrome', 'desk'], ['Clap twice to talk', 'microphone voice', 'desk'],
  ['You', 'name company profile', 'you'], ['Connections', 'azure tfs token pat cadence agent os hub teams sign in connect', 'conn'], ['Projects', 'folder repository repos code', 'repos'], ['Team areas', 'module owner', 'areas'],
  ['Reviews', 'model automatic pull request rules review voice names', 'ai'], ['Assistant', 'brief morning notes memory nudges', 'brain'], ['My team', 'alerts members people', 'alerts'], ['Alerts', 'notification chime sound glow desktop bell', 'alerts'], ['Phone', 'mobile tailscale pair', 'phone'], ['Is everything running', 'health programs computer', 'pc'],
]
export function mountPrefs(onChange: (keys: string[]) => void): void {
  applyTheme(now()); paintNotch()
  addEventListener('cortex:setting', (e) => onChange((e as CustomEvent<string[]>).detail))
  addEventListener('cortex:prefs', () => dispatchEvent(new CustomEvent('cortex:setup', { detail: 'look' })))
  addEventListener('cortex:setpref', ((e: CustomEvent<{ key: 'home' | 'anim'; value: string }>) => setSetting({ [e.detail.key]: e.detail.value } as Partial<Settings>)) as EventListener)
  addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if (e.key === ',' && !e.ctrlKey && !e.altKey && (e.metaKey || (!t.matches?.('input,textarea,select') && !t.isContentEditable))) { e.preventDefault(); dispatchEvent(new CustomEvent('cortex:prefs')) } })
}
