import { store, type Settings } from '../core/store'
import { ACCENTS, BASES, accentOf, applyTheme, baseOf, vars } from '../core/theme'
import { askDesktop, desktopState, KIND_LABEL, prefs, pushLocal, setPref } from '../core/notify'
import { setWater, water } from '../core/water'
import { views } from '../views/registry'
import { icon } from './dom'
import { patch } from './patch'
import { EXTRA, extras, moved, roundBy, shownToo, spots, tools, type Tool } from '../core/places'
import { li } from './lucide'
import { mock, pair } from './mock'
import { demoOf, sayOf, SETUPS, setupOf, setupPatch } from '../core/setups'
import { deckPress, deckSet, VIEWS } from '../core/deckset'
import { clapOn, setClap } from '../voice/voice'

/**
 * The parts of the Settings page that are about how Cortex looks and behaves here: Appearance, Notch, Navigation, Desktop and voice, and how alerts show.
 * (The page itself, and everything about your work and connections, is setup.ts.) Each choice works at once and is kept in this browser; the desktop ones are kept by the app.
 */
interface Desk { stay: boolean; place: string; wall: boolean; login: boolean; canLogin: boolean; links: string; browsers: [string, string][]; ask: string; voice: string; caps?: { id: string; v: string; key: string; alt: string; ctrl: string }[]; lost: string[]; mac: boolean }
type Shell = { desk?: (k?: string, v?: unknown) => Promise<Desk | null> }
const shell = () => (window as unknown as { cortexDesktop?: Shell }).cortexDesktop
let desk: Desk | null = null, clapErr = ''
export const pullDesk = async (): Promise<void> => { try { desk = (await shell()?.desk?.()) ?? null } catch { desk = null } }

const now = () => store.get('settings')
/** Save one choice and let the app follow it. */
export function setSetting(p: Partial<Settings>): void {
  const s: Settings = { ...now(), ...p }; store.set('settings', s); if ('theme' in p || 'tint' in p) applyTheme(s); paintPlaces()
  dispatchEvent(new CustomEvent('cortex:setting', { detail: Object.keys(p) }))
}
const BTN: Record<string, string> = { ask: '[data-open=ask]', brief: '[data-open=brief]', talk: '.vbtn', bell: '[data-bell]' }
/** Put the notch's icons in their order and take out what is not there; and the small things that can be hidden. */
export function paintPlaces(): void {
  const bar = document.querySelector<HTMLElement>('.topact.isl'), l = tools(), root = document.documentElement; root.dataset.off = (now().off ?? []).join(' '); root.toggleAttribute('data-briefin', l.find((t) => t.id === 'brief')?.at !== 'notch'); if (!bar) return
  const set = (q: string, order: number, on: boolean) => { const b = bar.querySelector<HTMLElement>(q); if (b) { b.style.order = String(order); b.classList.toggle('noplace', !on) } }
  l.forEach((t, i) => set(BTN[t.id] ?? '.tb-' + t.id, i + 1, t.at === 'notch')); set('.tb-more', 90, l.some((t) => t.at === 'more' && t.id !== 'brief'))
}

const row = (ic: string, name: string, sub: string, ctl: string) => `<div class="cfr"><i>${li(ic, 17)}</i><span><b>${name}</b>${sub ? `<small>${sub}</small>` : ''}</span>${ctl}</div>`
const sw = (key: string, on: boolean, label: string, off = false) => `<button class="cfs" role="switch" aria-checked="${on}" aria-label="${label}" data-set="${key}"${off ? ' disabled' : ''}><i></i></button>`
const seg = (key: string, cur: string, label: string, l: [string, string][]) => `<div class="cfg" role="radiogroup" aria-label="${label}">${l.map(([v, n]) => `<button role="radio" aria-checked="${cur === v}" data-set="${key}" data-val="${v}">${n}</button>`).join('')}</div>`
const css = (v: Record<string, string>) => Object.entries(v).map(([k, x]) => `${k}:${x}`).join(';')

const SHOW = '<div class="mkbar"><div class="mkhost" data-mkhost></div><p class="mksay"><span data-mksay aria-live="polite"></span><button class="act" data-set="real">' + li('eye', 14) + 'See it in Cortex</button></p></div>'
const undoBtn = () => (before ? `<button class="act" data-set="undo">${li('undo', 14)}Undo</button>` : '')
/** The first page: ready-made setups, then every section with what it is for and how it stands now. */
function start(cards: [string, string, string, string, string][]): string {
  const s = now(), on = setupOf(s)
  return `<h3>Make Cortex yours</h3><p class="slead">Pick a setup to begin with, or open a part below. Every choice works at once.</p>
    <div class="sus" role="radiogroup" aria-label="Setup">${SETUPS.map((x) => `<button class="su" role="radio" aria-checked="${x.id === on}" data-set="setup" data-val="${x.id}">${mock({ ...s, ...setupPatch(x, s) }, x.id === 'focus', screenIds())}<b>${x.name}</b><small>${x.sub}</small></button>`).join('')}</div>
    <div class="suu"><span>${on ? '' : 'You have your own mix now. A setup changes only the bars, the home screen and motion; theme, icons and order stay yours.'}</span>${undoBtn()}</div>
    <div class="gos">${cards.map(([id, ic, n, what, st]) => `<button class="go" data-tab="${id}"><i>${li(ic, 18)}</i><span><b>${n}</b><small>${what}</small></span><em${st.startsWith('!') ? ' class="warn"' : ''}>${st.replace(/^!/, '')}</em></button>`).join('')}</div>`
}
/** How the sections of this file stand now, for the first page. */
export function prefState(id: string): string {
  const s = now(), rb = roundBy(), by = [rb.right && 'right-click', rb.space && 'Space'].filter(Boolean).join(' or ')
  if (id === 'look') return `${baseOf(s).name}, ${accentOf(s).name.toLowerCase()}`
  if (id === 'notch') return `${tools().filter((t) => t.at === 'notch').length} icons, ${{ hover: 'hides everywhere', hide: 'hides while you work', show: 'always there' }[s.top ?? 'hide']}`
  if (id === 'nav') return `${s.bars === 'off' ? 'No side bar' : `Bar at the ${s.side ?? 'right'}`}${by ? `, menu on ${by}` : ''}`
  if (id === 'deck') { const d = deckSet(); return `${d.views.filter((v) => v.on).length} views, ${d.work === 'board' ? 'open board' : 'side by side'}` }
  if (id === 'desk') return desk ? (desk.stay ? 'At the notch of your screen' : 'Shortcuts only') : clapOn() ? 'Clap to talk is on' : ''
  return ''
}
function look(): string {
  const s = now(), b = baseOf(s), a = accentOf(s)
  return `<h3>Appearance</h3><p class="slead">Colours and motion.</p>${SHOW}
    <h4 class="sh4">Theme</h4><div class="thms" role="radiogroup" aria-label="Theme">${BASES.map((x) => `<button class="thm" role="radio" aria-checked="${x.id === b.id}" data-set="theme" data-val="${x.id}" style="${css(vars(x, a))}"><span class="thp"><u></u><u></u><u></u><i></i></span><b>${x.name}</b><small>${x.sub}</small></button>`).join('')}</div>
    <h4 class="sh4">Accent</h4><div class="acs" role="radiogroup" aria-label="Accent">${ACCENTS.map((x) => `<button class="acd" role="radio" aria-checked="${x.id === a.id}" data-set="tint" data-val="${x.id}" style="${css(vars(b, x))}"><i></i>${x.name}</button>`).join('')}</div>
    <p class="shelp">Green, amber and red are not offered: they mean finished, needs you and failed.</p>
    <h4 class="sh4">Interface</h4><div class="cfl">
    ${row('brain', 'Home screen', 'Lean is flat and calm, and lighter on the computer', seg('home', s.home ?? '3d', 'Home screen', [['3d', '3D'], ['lean', 'Lean']]))}
    ${row('activity', 'Motion', 'Off: nothing moves by itself', seg('anim', s.anim, 'Motion', [['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']]))}</div>`
}
const grip = (id: string, name: string) => `<button class="cfh" data-grip="${id}" aria-label="Move ${name}. Drag, or use the up and down arrows" title="Drag to move">${li('rows', 15)}</button>`
function notch(): string {
  const s = now(), l = tools(), N: Record<string, string> = { notch: 'Notch', more: 'More', off: 'Off' }
  return `<h3>Notch</h3><p class="slead">The black bar at the top of the window, with your tools. Point at any choice to see what it does.</p>${SHOW}
    <h4 class="sh4">What goes where</h4><p class="shelp">Drag a row to change the order.</p>
    <div class="cfl" data-sort="tools">${l.map((t) => `<div class="cfr" data-id="${t.id}">${grip(t.id, t.name)}<i>${li(t.icon, 17)}</i><span><b>${t.name}</b><small>${t.sub}</small></span>${seg('at:' + t.id, t.at, t.name, t.can.map((c) => [c, t.id === 'brief' && c === 'more' ? 'In Ask' : N[c]!]))}</div>`).join('')}</div>
    <h4 class="sh4">How it behaves</h4><div class="cfl">
    ${row('sparkles', 'Open under the pointer', 'Rest on an icon to see its panel, move away and it closes. A click keeps it open', sw('hover', s.hover !== 'off', 'Open under the pointer'))}
    ${s.hover !== 'off' ? row('timer', 'How long to rest', 'Slower means fewer panels opening by accident', seg('hoverMs', s.hoverMs ?? 'normal', 'How long to rest', [['quick', 'Quick'], ['normal', 'Normal'], ['slow', 'Slow']])) : ''}
    ${row('full', 'Hide the notch', 'Hidden, it comes out when you point at the top edge', seg('top', s.top ?? 'hide', 'The notch slides away', [['show', 'Never'], ['hide', 'While I work'], ['hover', 'Everywhere']]))}
    ${row('music', 'What is running', 'The song, the timer or a nearly used plan limit, beside the icons', sw('off:live', shownToo('live'), 'What is running'))}</div>${reset('notch')}`
}
const reset = (k: string) => `<div class="sa cfz"><button class="act" data-set="reset" data-val="${k}">Put this page back as it was</button>${undoBtn()}</div>`
const screenIds = () => views().filter((v) => !v.fallback && !v.parked).map((v) => v.id)
function nav(): string {
  const s = now(), b = s.bars ?? 'hover', rb = roundBy(), ids = screenIds(), ex = extras(), tick = (id: string, k: 'side' | 'round', on: boolean, n: string) => `<button class="cfs" role="switch" aria-checked="${on}" aria-label="${n}" data-set="spot:${k}:${id}"><i></i></button>`
  return `<h3>Navigation</h3><p class="slead">How you get from screen to screen: a bar at the side, a round menu at the pointer, or both. Point at any choice to see what it does.</p>${SHOW}
    <h4 class="sh4">Side bar</h4><div class="cfl">
    ${row('full', 'Hide the side bar', b === 'off' ? 'There is no side bar. Use the round menu, search or the keys' : 'Hidden, it comes out when you point at that edge', seg('bars', b, 'The side bar slides away', [['show', 'Never'], ['hide', 'While I work'], ['hover', 'Everywhere'], ['off', 'No side bar']]))}
    ${b === 'off' ? '' : row('grid', 'Side', 'Where it stands', seg('side', s.side ?? 'right', 'Side', [['left', 'Left'], ['right', 'Right']]))}</div>
    <h4 class="sh4">Round menu</h4><div class="cfl">
    ${row('dot', 'Right-click opens it', 'Anywhere. Hold, move and let go to pick in one movement', sw('by:right', rb.right, 'Right-click opens the round menu'))}
    ${row('dot', 'Space opens it', 'At the pointer, while you are not typing', sw('by:space', rb.space, 'Space opens the round menu'))}
    ${row('plus', 'Also in it', '', `<div class="cfc">${EXTRA.map(([id, n, ic]) => `<button class="cfx" role="switch" aria-checked="${ex.includes(id)}" data-set="extra" data-val="${id}">${li(ic, 15)}${n}</button>`).join('')}</div>`)}</div>
    <h4 class="sh4">Screens</h4><div class="cfhd"><span>Drag to change the order. The number keys follow it</span><em>Side bar</em><em>Round</em></div>
    <div class="cfl" data-sort="screens">${spots(ids).map((x) => { const v = views().find((y) => y.id === x.id)!, n = x.id === 'brain' && s.home === 'lean' ? 'Home' : v.name; return `<div class="cfr" data-id="${x.id}">${grip(x.id, n)}<i>${icon(v.icon)}</i><span><b>${n}</b>${!x.side && !x.round ? `<small>${v.own3d && x.id !== 'brain' ? 'Switched off, never drawn' : 'Only through search and its key'}</small>` : ''}</span><em class="cft">${tick(x.id, 'side', x.side, n + ' in the side bar')}</em><em class="cft">${tick(x.id, 'round', x.round, n + ' in the round menu')}</em></div>` }).join('')}</div>
    <h4 class="sh4">Also on screen</h4><div class="cfl">
    ${row('rows', 'Small handles at the edges', 'They show where a hidden bar comes out', sw('off:handles', shownToo('handles'), 'Small handles at the edges'))}
    ${row('activity', 'Activity messages', 'Who reviewed or merged what, at the bottom of the home screen', sw('off:feed', shownToo('feed'), 'Activity messages'))}
    ${row('cloud-ok', 'Sync status', 'It always comes back when something is wrong', sw('off:sync', shownToo('sync'), 'Sync status'))}</div>${reset('nav')}`
}
/** Everything about the Terminals screen. */
function deckHtml(): string {
  const d = deckSet(), S: [string, string][] = [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']], t = (k: string, on: boolean, n: string) => sw('t:' + k, on, n), name = (id: string) => VIEWS.find(([x]) => x === id)![1], tick = (k: string, on: boolean, n: string) => `<em class="cft">${t(k, on, n)}</em>`, board = d.work === 'board'
  return `<h3>Terminals</h3><p class="slead">Which views you have, and how each one looks and behaves. Every choice works at once.</p><div class="sa"><button class="act" data-set="t:see">${li('eye', 14)}See it in Terminals</button></div>
    <h4 class="sh4">Views</h4><div class="cfhd"><span>Drag to change the order of the tabs</span><em>Tab</em><em>Side panel</em></div>
    <div class="cfl" data-sort="deck">${d.views.map((v) => { const [, n, ic, sub] = VIEWS.find(([x]) => x === v.id)!; return `<div class="cfr" data-id="${v.id}">${grip(v.id, n)}<i>${li(ic, 17)}</i><span><b>${n}</b><small>${sub}</small></span>${tick('view:' + v.id, v.on, n + ' has a tab')}${tick('list:' + v.id, d.list.includes(v.id), 'Side panel in ' + n)}</div>` }).join('')}</div>
    <div class="cfl">${row('term', 'Terminals opens with', '', seg('t:first', d.first, 'Terminals opens with', [['last', 'Last used'], ...d.views.filter((v) => v.on && v.id !== 'lay').map((v) => [v.id, name(v.id)] as [string, string])]))}
    ${row('rows', 'Side panel on hover', 'Where the panel is hidden, it slides out at the left edge', sw('off:rail', shownToo('rail'), 'Side panel on hover'))}</div>
    <h4 class="sh4">New agents</h4><div class="cfl">${row('sparkles', 'Permissions', d.perm === 'bypass' ? 'Claude and Codex never ask, also before they delete or push' : d.perm === 'auto' ? 'They ask only when something looks risky' : 'As in the settings of Claude and Codex', seg('t:perm', d.perm, 'Permissions of a new agent', [['bypass', 'Bypass'], ['auto', 'Auto'], ['own', 'Their own']]))}</div>
    <h4 class="sh4">Workspace</h4><div class="cfl">
    ${row('layers', 'Arranged as', board ? 'Every session is a tile you place freely' : 'The terminals you choose fill the window', seg('t:work', d.work, 'Arranged as', [['board', 'Open board'], ['panes', 'Side by side']]))}
    ${board ? row('full', 'Size of a new tile', 'Tidy up gives all of them this size', seg('t:size', d.size, 'Size of a new tile', S)) + row('graph', 'Small map', 'In the corner of the board', t('mini', d.mini, 'Small map')) + row('grid', 'Dots behind the tiles', '', t('dots', d.dots, 'Dots behind the tiles')) + row('zap', 'Terminals live at once', 'Fewer is lighter on the computer', seg('t:live', String(d.live), 'Terminals live at once', [['6', '6'], ['12', '12'], ['20', '20']])) : ''}
    ${row('edit', 'Text size', '', seg('t:font', String(d.font), 'Text size', [...new Set([11, 12, 13, 14, 16, d.font])].sort((a, b) => a - b).map((n) => [String(n), String(n)])))}
    ${row('send', 'Bar for selected text', 'Select text to copy it, send it, or open it in a new terminal', sw('off:pick', shownToo('pick'), 'Bar for selected text'))}</div>
    <h4 class="sh4">Map</h4><div class="cfl">
    ${row('brain', 'Brain in the middle', 'Off: only the number of sessions', t('brain', d.brain, 'Brain in the middle'))}
    ${row('rows', 'Quiet sessions in a project', 'The rest is folded into one line', seg('t:fold', String(d.fold), 'Quiet sessions in a project', [['3', '3'], ['6', '6'], ['12', '12'], ['0', 'All']]))}</div>
    <h4 class="sh4">Overview</h4><div class="cfl">
    ${row('user', 'Shown as', '', seg('t:look', d.look, 'Shown as', [['bots', 'Robots'], ['screens', 'Screens']]))}
    ${row('full', 'Size', '', seg('t:big', d.big, 'Size in the Overview', S))}
    ${row('moon', 'Resting sessions', 'Also the ones with nothing to do', t('rest', d.rest, 'Resting sessions'))}</div>
    <h4 class="sh4">Board and Map</h4><div class="cfl">${row('dot', 'Scrolling', d.scroll === 'move' ? 'Pinch, or ⌘ and scroll, zooms' : 'Drag the empty part to move', seg('t:scroll', d.scroll, 'Scrolling', [['move', 'Moves'], ['zoom', 'Zooms']]))}</div>${reset('deck')}`
}
/** Water reminders, shown under Alerts. */
function waterHtml(): string {
  const w = water(), hrs = (k: 'from' | 'to', lo: number) => `<select data-water="${k}" aria-label="${k === 'from' ? 'From' : 'Until'}">${Array.from({ length: 24 }, (_, i) => i + lo).map((n) => `<option value="${n}"${w[k] === n ? ' selected' : ''}>${String(n).padStart(2, '0')}:00</option>`).join('')}</select>`
  const pick = (k: 'goal' | 'every', l: number[], f: (n: number) => string) => `<select data-water="${k}" aria-label="${k === 'goal' ? 'Goal' : 'How often'}">${[...new Set([...l, w[k]])].sort((x, y) => x - y).map((n) => `<option value="${n}"${w[k] === n ? ' selected' : ''}>${f(n)}</option>`).join('')}</select>`
  return `<div class="cfl">${row('drop', 'Remind me to drink', w.on ? 'A small card in the notch asks when it is time' : 'Off', sw('water', w.on, 'Water reminders'))}
    ${w.on ? row('gauge', 'Goal and hours', '', `<div class="cfsel">${pick('goal', [4, 6, 8, 10, 12], (n) => n + ' glasses')}${pick('every', [30, 45, 60, 75, 90, 120], (n) => `every ${n} min`)}${hrs('from', 0)}${hrs('to', 1)}</div>`) : ''}</div>`
}
const CAP: Record<string, [string, string, string]> = { log: ['check-circle', 'Log work', 'Into My Day and Cadence'], remind: ['timer', 'Set a reminder', 'It rings at the notch, in any app'], note: ['items', 'Write a note', 'Kept in Notes and reminders'], idea: ['idea', 'Keep an idea', 'Kept in Notes and reminders'], water: ['drop', 'Drink water', 'The water card, in any app'], term: ['term', 'Open Terminals', 'Brings Cortex forward on that screen'], pick: ['send', 'Use selected text', 'Select text in any app, then this key. On a Mac ⌘C twice works too'] }
function deskHtml(): string {
  const d = desk, no = 'Only in the Cortex app, not in a browser'
  return `<h3>Desktop and voice</h3><p class="slead">Cortex outside its own window: at the screen’s notch, in the menu bar, and by voice.</p>
    ${!d ? `<p class="snote">${no}.</p>` : `<h4 class="sh4">Ask from anywhere</h4><div class="cfl">
    ${row('sparkles', d.mac ? 'Stay at the notch' : 'Stay at the top', 'A small sign over every app. It opens under the pointer', sw('d:stay', d.stay, 'Stay at the notch'))}
    ${row('full', 'Where it comes out', d.place === 'free' ? 'You dragged it to its own place. Pick one to put it back' : '', seg('d:place', d.place, 'Where it comes out', [['top', 'Top'], ['center', 'Centre'], ['bottom', 'Bottom']]))}
    ${row('message', 'Type', 'Shortcut, from any app', `<kbd>${d.ask || 'Taken by another app'}</kbd>`)}${row('mic', 'Talk', 'Shortcut, from any app', `<kbd>${d.voice || 'Taken by another app'}</kbd>`)}</div>
    ${d.caps?.length ? `<h4 class="sh4">Shortcuts from any app</h4><div class="cfl">${d.caps.map((c) => { const [ic, n, sub] = CAP[c.id] ?? ['zap', c.id, '']; return row(ic, n, c.v !== 'off' && !c.key ? 'Taken by another app. Pick the other keys' : sub, seg('d:cap:' + c.id, c.v, n, [...(d.mac ? [['alt', c.alt] as [string, string]] : []), ['ctrl', c.ctrl], ['off', 'Off']])) }).join('')}</div>` : ''}
    <h4 class="sh4">On this computer</h4><div class="cfl">
    ${row('zap', 'Start at login', d.canLogin ? 'Out of sight, so reminders and alerts work' : 'Open Cortex from Applications for this', sw('d:login', d.login, 'Start at login', !d.canLogin))}
    ${row('brain', 'Live wallpaper', 'The particle brain behind your windows. Uses some battery', sw('d:wall', d.wall, 'Live wallpaper'))}
    ${d.browsers.length > 1 ? row('external', 'Open links in', '', seg('d:links', d.links, 'Open links in', d.browsers.map(([v, n]) => [v, n === 'Default browser' ? 'Default' : n]))) : ''}</div>`}
    <h4 class="sh4">Voice</h4><div class="cfl">${row('mic', 'Clap twice to talk', clapErr || 'Keeps the microphone on. Sound is checked on this computer, never saved or sent', sw('clap', clapOn(), 'Clap twice to talk'))}</div>`
}
/** Under Alerts: how they show in this window. `fold` draws one closed group. */
export function alertsHere(fold: (id: string, name: string, sub: string, body: string) => string): string {
  const p = prefs(), dk = desktopState(), one = (k: keyof typeof p, ic: string, n: string, sub = '') => row(ic, n, sub, sw('n:' + k, p[k], n)), KI: Record<string, string> = { review: 'eye', mine: 'pr', teams: 'message', lead: 'search-check', remind: 'timer' }, ks = Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[], w = water()
  return `<h4 class="sh4">How an alert shows</h4><div class="cfl">${one('sound', 'music', 'Sound', 'A short chime')}${one('glow', 'sparkles', 'Glowing border', 'The edge of the window lights up in the colour of the alert')}${one('desktop', 'bell', 'Desktop alert', dk === 'denied' ? 'Blocked in this window’s settings' : 'Also seen while you are in another app')}</div>
    <div class="sa"><button class="act pri" data-set="try">${li('bell', 14)}Show me one</button>${dk === 'default' ? '<button class="act" data-set="allow">Allow desktop alerts</button>' : ''}</div>
    <h4 class="sh4">More</h4>${fold('bell', 'The bell in this window', `${ks.filter((k) => p[k]).length} of ${ks.length} kinds`, `<div class="cfl">${ks.map((k) => one(k, KI[k] ?? 'bell', KIND_LABEL[k])).join('')}</div>`)}${fold('day', 'Reminders through the day', [p.nudges && 'plan and close the day', w.on && 'water'].filter(Boolean).join(', ') || 'off', `<div class="cfl">${one('nudges', 'calendar', 'Plan and close the day', 'In the morning, at midday and in the evening')}</div>${waterHtml()}`)}`
}
export const PREF_TABS = ['start', 'look', 'notch', 'nav', 'deck', 'desk']
/** Made of buttons only: these are redrawn in place, so a switch slides and nothing blinks. */
export const LIVE_TABS = ['start', 'look', 'notch', 'nav', 'deck']
export const prefBody = (tab: string, cards: [string, string, string, string, string][] = []): string => (tab === 'start' ? start(cards) : tab === 'look' ? look() : tab === 'notch' ? notch() : tab === 'nav' ? nav() : tab === 'deck' ? deckHtml() : deskHtml())
let before: Settings | null = null // what was there before a setup or a reset, for Undo
/** What pressing this control would change. The picture shows it before you press, and a click saves the same thing. Null: it is not one of the kept settings. */
function wouldBe(b: HTMLElement): Partial<Settings> | null {
  const k = b.dataset.set ?? '', v = b.dataset.val ?? '', on = b.getAttribute('aria-checked') !== 'true', s = now()
  if (k === 'setup') { const x = SETUPS.find((y) => y.id === v); return x ? setupPatch(x, s) : null }
  if (k === 'hover') return { hover: on ? 'on' : 'off' }
  if (k.startsWith('at:')) return { tools: tools().map((t) => ({ id: t.id, at: t.id === k.slice(3) ? v : t.at })) }
  if (k.startsWith('spot:')) { const [, f, id] = k.split(':') as [string, 'side' | 'round', string]; return { screens: spots(screenIds()).map((x) => (x.id === id ? { ...x, [f]: on } : x)) } }
  if (k.startsWith('by:')) { const r = { ...roundBy(), [k.slice(3)]: on }; return { round: r, ...(!r.right && !r.space && s.bars === 'off' ? { bars: 'hover' as const } : {}) } } // one way around always stays
  if (k === 'extra') return { roundMore: on ? [...extras(), v] : extras().filter((x) => x !== v) }
  if (k.startsWith('off:')) { const id = k.slice(4), l = s.off ?? []; return { off: on ? l.filter((x) => x !== id) : [...l, id] } }
  if (k.startsWith('t:')) { const p = deckPress(k.slice(2), v, on, s); return p && { deck: { ...s.deck, ...p } } }
  if (k === 'reset' && v === 'deck') return { deck: undefined, off: (s.off ?? []).filter((x) => x !== 'rail' && x !== 'pick') }
  if (k === 'reset') return v === 'notch' ? { tools: undefined, hover: undefined, hoverMs: undefined, top: undefined, off: (s.off ?? []).filter((x) => x !== 'live') } : { screens: undefined, hide: undefined, bars: undefined, side: undefined, round: undefined, roundMore: undefined, off: (s.off ?? []).filter((x) => x === 'live' || x === 'rail' || x === 'pick') }
  return ['theme', 'tint', 'home', 'anim', 'top', 'bars', 'side', 'hoverMs'].includes(k) ? ({ [k]: v } as Partial<Settings>) : null
}
/** A click on one of these controls. True when it was one; `again` draws the page anew, `away` closes it to show Cortex itself. */
export function prefClick(b: HTMLElement, again: () => void, away: () => void): boolean {
  const k = b.dataset.set, v = b.dataset.val ?? '', on = b.getAttribute('aria-checked') !== 'true'; if (!k) return false
  if (k.startsWith('d:')) { void shell()?.desk?.(k.slice(2), v || (b.getAttribute('role') === 'switch' ? on : v)).then((d) => { desk = d ?? desk; again() }); return true }
  if (k === 'real') { away(); return true }
  if (k === 't:see') { away(); dispatchEvent(new CustomEvent('cortex:view', { detail: 'terminals' })); return true }
  if (k === 'try') { pushLocal({ type: 'reminder.try', tone: 'info', title: 'This is an alert', body: 'Real ones look and sound like this.' }); return true }
  if (k.startsWith('n:')) setPref(k.slice(2) as never, on); else if (k === 'allow') { void Promise.resolve(askDesktop()).then(again); return true }
  else if (k === 'clap') { void setClap(on).then((e) => { clapErr = e ?? ''; again() }); return true }
  else if (k === 'water') setWater({ on })
  else if (k === 'undo') { if (before) { const was = before; before = null; setSetting({ ...Object.fromEntries(Object.keys(now()).filter((x) => x !== 'view').map((x) => [x, undefined])), ...was, view: now().view }) } }
  else { const p = wouldBe(b); if (p) { if (k === 'setup' || k === 'reset') before = { ...now() }; setSetting(p) } }
  again(); said = b.dataset.set + '|' + v; picture(b.closest<HTMLElement>('.setov')); return true
}
let said = '' // the control just pressed: while the pointer is still on it, its picture is what you have, not what one more press would do
const keyOf = (b: HTMLElement) => b.dataset.set + '|' + (b.dataset.val ?? '')
/** Draw the small Cortex: as it is, or as it would be with the control you point at. */
function picture(box: HTMLElement | null, b?: HTMLElement | null): void {
  const host = box?.querySelector<HTMLElement>('[data-mkhost]'), say = box?.querySelector<HTMLElement>('[data-mksay]'); if (!host || !say) return
  const row = b?.closest<HTMLElement>('.cfr[data-id]'), k = b?.dataset.set ?? '', p = b && keyOf(b) !== said ? wouldBe(b) : null, hi = k.startsWith('off:') ? k.slice(4) : row ? (row.parentElement?.dataset.sort === 'tools' ? 'tool:' : 'screen:') + row.dataset.id : ''
  const s = { ...now(), ...(p ?? {}) }; patch(host, pair(s, screenIds(), { demo: demoOf(k), hi })); host.classList.toggle('try', !!p)
  const text = k === 'reset' ? 'Everything on this page as it was when Cortex was new.' : k ? sayOf(k, b?.dataset.val) : row ? 'This is where it stands now.' : ''
  say.innerHTML = text || 'This is your Cortex now. Point at any choice to see it here before you press it, or press a part of the picture.'
}
/** Point at a control, or reach it with Tab, and the picture shows it. Press a part of the picture to go to its setting. */
export function prefPicture(box: HTMLElement): void {
  let cur: HTMLElement | null = null
  const at = (t: EventTarget | null) => { const el = (t as HTMLElement | null)?.closest?.<HTMLElement>('.setb [data-set],.setb .cfr[data-id]') ?? null, b = el && el.matches('button[data-set]') ? el : el?.matches('.cfr') ? el : null; if (b === cur) return; cur = b; if (!b || !b.dataset.set || keyOf(b) !== said) said = ''; picture(box, b) }
  box.addEventListener('pointerover', (e) => at(e.target)); box.addEventListener('pointerleave', () => at(null)); box.addEventListener('focusin', (e) => { if ((e.target as HTMLElement).matches?.(':focus-visible')) at(e.target) })
  box.addEventListener('click', (e) => { const m = (e.target as HTMLElement).closest<HTMLElement>('.mkhost [data-mk]'), x = (e.target as HTMLElement).closest<HTMLElement>('.mkhost .mkd,.mkhost .mkn'); if (!m && !x) return; const [kind, id] = (m?.dataset.mk ?? '').split(':'), tab = kind === 'screen' || (!m && x!.matches('.mkd')) ? 'nav' : 'notch'; box.dispatchEvent(new CustomEvent('pref:go', { detail: { tab, id } })) })
}
export const prefDrawn = (box: HTMLElement): void => { picture(box) }
export function prefChange(t: HTMLSelectElement, again: () => void): boolean { const k = t.dataset.water; if (!k) return false; setWater({ [k]: Number(t.value) }); again(); return true }
const saveTools = (l: Tool[]) => setSetting({ tools: l.map((t) => ({ id: t.id, at: t.at })) })
const reorder = (kind: string, ids: string[]) => { const by = (x: { id: string }) => ids.indexOf(x.id); if (kind === 'deck') setSetting({ deck: { ...now().deck, views: deckSet().views.sort((a, b) => by(a) - by(b)) } }); else if (kind === 'tools') saveTools(tools().sort((a, b) => by(a) - by(b))); else setSetting({ screens: spots(screenIds()).sort((a, b) => by(a) - by(b)) }) }
/** Rows are moved by their handle: drag it, or press the up and down arrows on it. */
export function prefSort(box: HTMLElement, again: () => void): void {
  const ids = (l: HTMLElement) => [...l.querySelectorAll<HTMLElement>(':scope>[data-id]')].map((x) => x.dataset.id!)
  box.addEventListener('pointerdown', (e) => {
    const g = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]'), r = g?.closest<HTMLElement>('[data-id]'), l = r?.parentElement; if (!g || !r || !l || e.button) return
    e.preventDefault(); r.classList.add('drag'); const before = ids(l).join()
    const move = (m: PointerEvent) => { const o = [...l.querySelectorAll<HTMLElement>(':scope>[data-id]')].filter((x) => x !== r), at = o.find((x) => { const q = x.getBoundingClientRect(); return m.clientY < q.top + q.height / 2 }); if (at ? r.nextElementSibling !== at : l.lastElementChild !== r) l.insertBefore(r, at ?? null) }
    const up = () => { removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true); r.classList.remove('drag'); if (ids(l).join() !== before) { reorder(l.dataset.sort!, ids(l)); again() } }
    addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true)
  })
  box.addEventListener('keydown', (e) => {
    const g = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]'), l = g?.closest<HTMLElement>('[data-sort]'), d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (!g || !l || !d) return
    e.preventDefault(); const id = g.dataset.grip!, o = ids(l), i = o.indexOf(id), to = i + d; if (to < 0 || to >= o.length) return; reorder(l.dataset.sort!, moved(o.map((x) => ({ id: x })), id, to).map((x) => x.id)); again(); box.querySelector<HTMLElement>(`[data-grip="${id}"]`)?.focus()
  })
}
/** Words to find a setting by: what it is called, other words for it, and the section it is in. */
export const FIND: [string, string, string][] = [
  ['Make Cortex yours', 'setup preset focus light usual start undo ready', 'start'], ['Names to get right when you speak', 'voice words speech names', 'desk'],
  ['Theme', 'colour color dark black graphite nebula ocean ember midnight', 'look'], ['Accent', 'colour color blue violet pink cyan silver', 'look'], ['Home screen', '3d lean interface', 'look'], ['Motion', 'animation reduced', 'look'],
  ['Open under the pointer', 'hover notch cursor', 'notch'], ['What goes where', 'notch icons tabs more teams brief ask talk bell claude ideas deskdive order hide', 'notch'], ['What is running', 'song timer music chip', 'notch'],
  ['Hide the notch', 'slide away always', 'notch'], ['Side bar', 'navigation dock hide slide left right off', 'nav'], ['Round menu', 'right click space radial pie anywhere', 'nav'], ['Screens', 'order hide show office people 3d navigation', 'nav'], ['Also on screen', 'handles activity messages sync status hide', 'nav'], ['Terminals', 'workspace map overview layouts tabs order board canvas panes side panel session list hover default open', 'deck'], ['Workspace board', 'tile size small map dots zoom scroll live text font selected text bar', 'deck'], ['New agents', 'claude codex permission bypass auto mode yolo ask add', 'deck'], ['Overview', 'robots screens size resting', 'deck'], ['Map', 'brain fold projects sessions', 'deck'], ['How an alert shows', 'sound chime glow desktop test try water drink reminder', 'alerts'],
  ['Ask from anywhere', 'shortcut notch sign island place', 'desk'], ['Shortcuts from any app', 'option key log reminder note idea terminals selected text select anywhere', 'desk'], ['Start at login', 'autostart', 'desk'], ['Live wallpaper', 'background brain battery', 'desk'], ['Open links in', 'browser safari chrome', 'desk'], ['Clap twice to talk', 'microphone voice', 'desk'],
  ['You', 'name company profile', 'you'], ['Connections', 'azure tfs token pat cadence agent os hub teams sign in connect', 'conn'], ['Projects', 'folder repository repos code', 'repos'], ['Team areas', 'module owner', 'areas'],
  ['Reviews', 'model automatic pull request rules review', 'ai'], ['Assistant', 'brief morning notes memory nudges', 'brain'], ['My team', 'alerts members people', 'alerts'], ['How much reaches you', 'notification alerts quiet all nothing', 'alerts'], ['Phone', 'mobile tailscale pair', 'phone'], ['Is everything running', 'health programs computer', 'pc'],
]
export function mountPrefs(onChange: (keys: string[]) => void): void {
  applyTheme(now()); paintPlaces()
  addEventListener('cortex:setting', (e) => onChange((e as CustomEvent<string[]>).detail))
  addEventListener('cortex:prefs', () => dispatchEvent(new CustomEvent('cortex:setup', { detail: 'start' })))
  addEventListener('cortex:setpref', ((e: CustomEvent<{ key: 'home' | 'anim'; value: string }>) => setSetting({ [e.detail.key]: e.detail.value } as Partial<Settings>)) as EventListener)
  addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if (e.key === ',' && !e.ctrlKey && !e.altKey && (e.metaKey || (!t.matches?.('input,textarea,select') && !t.isContentEditable))) { e.preventDefault(); dispatchEvent(new CustomEvent('cortex:prefs')) } })
}
