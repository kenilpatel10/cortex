import { pload } from './pload'
import { store } from '../core/store'
import { TOOLS, tools } from '../core/places'
import { copy, openUrl } from '../core/actions'
import { cupDrink, cupFill, cupStop, paintLiquid, ripple, run } from './liquid'
import { drink, laterWater, onWater, setWater, thirsty, water } from '../core/water'
import { hideIdea, ideas, loadUsage, type Idea, type Usage } from '../core/suggest'
import { addReminder, onMemory, parseRemind, reminders, dropReminder } from '../core/memory'
import { desktop } from '../core/notify'
import { weekMax, limitsHtml, onLimits } from '../core/claude'
import { HOT, chats, isImportant, muteChat, onTeams, openChat, pullTeams, seenAll, starChat, teams, teamsCount, type Chat } from '../core/teams'
import { startScreenState, pullScreen } from '../core/screen'
import { screenHtml, wireScreen } from './screen'
import { avatar } from './avatar'
import { isleBusy } from './isle'
import { esc, h } from './dom'
import { patch } from './patch'
import { li } from './lucide'
import { ping } from './sound'
import { HDR } from '../core/http'

/**
 * The notch's live side: a water glass, what is playing, and a running timer, next to Brief, Chat and the bell.
 * The glass opens one panel with three tabs: Now (playing, timer, water, next reminder), Claude (usage) and Ideas (what to automate).
 */
interface Player { id: string; app: string; state: string; title: string; artist: string; next: boolean; prev: boolean; pos?: number; len?: number; art?: string }
type Tab = 'now' | 'claude' | 'ideas' | 'teams' | 'screen'
const TKEY = 'cortex.timer'
interface T { id: string; end: number; total: number; label: string }
export const timer = (): T | null => { try { const t = JSON.parse(localStorage.getItem(TKEY) || 'null') as T | null; return t && t.end > Date.now() ? t : null } catch { return null } }
export function startTimer(min: number, label: string) { stopTimer(); const t: T = { id: 'r' + Date.now() + 't', end: Date.now() + min * 60000, total: min * 60000, label: label || 'Timer' }; localStorage.setItem(TKEY, JSON.stringify(t)); addReminder({ id: t.id, at: t.end, t: `${t.label}: ${min} min are up` }) }
export function stopTimer() { const t = timer(); if (t) dropReminder(t.id); localStorage.removeItem(TKEY) }
const TABS: Tab[] = ['now', 'claude', 'ideas', 'teams', 'screen']
let players: Player[] = [], gotAt = 0
const tints = new Map<string, string>()
const artUrl = (p: Player) => (p.art ? `/api/media/art?id=${encodeURIComponent(p.id)}&v=${encodeURIComponent(p.art)}` : '')
/** The strongest colour of the cover, to tint the player. */
function tint(p: Player) {
  const u = artUrl(p); if (!u || tints.has(u)) return; tints.set(u, ''); const i = new Image(); i.src = u
  i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 24; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data; let R = 0, G = 0, B = 0, W = 1e-6; for (let k = 0; k < d.length; k += 4) { const a = d[k]!, b = d[k + 1]!, e = d[k + 2]!, mx = Math.max(a, b, e), mn = Math.min(a, b, e), w = ((mx - mn) / 255) ** 1.5 * (mx > 40 ? 1 : 0.2); R += a * w; G += b * w; B += e * w; W += w } const m = Math.max(R, G, B) / W, f = m > 0 ? Math.min(3, 215 / m) : 1; tints.set(u, [R, G, B].map((x) => Math.round(Math.min(255, (x / W) * f))).join(' ')); paint() }
}
const posOf = (p: Player) => Math.min(p.len || 0, (p.pos ?? 0) + (p.state === 'Playing' ? (Date.now() - gotAt) / 1000 : 0))
const clock = (t: number) => { const s = Math.max(0, Math.floor(t)), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}` }
const appName = (a: string) => ({ chromium: 'Chrome', chrome: 'Chrome', spotify: 'Spotify', firefox: 'Firefox', vlc: 'VLC' })[a] ?? a
/** The player: cover, title, a timeline you can drag, and the controls. The bars are decoration and stand still when paused. */
const musicHtml = (p: Player): string => { const u = artUrl(p), on = p.state === 'Playing', c = tints.get(u) || '106 169 255'
  return `<section class="mus ${on ? 'on' : ''}" style="--c:${c}">${u ? `<i class="mbg" style="background-image:url('${esc(u)}')"></i>` : ''}<div class="mtop">${u ? `<img class="mart" src="${esc(u)}" alt="">` : `<div class="mart none">${li('music', 30)}</div>`}<div class="mtt"><small>${esc(appName(p.app))}${on ? '' : ' · paused'}</small><b title="${esc(p.title)}">${esc(p.title)}</b><span>${esc(p.artist || ' ')}</span><div class="meq" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<u style="--d:${((i * 37) % 11) / 10}s;--h:${30 + ((i * 53) % 70)}%"></u>`).join('')}</div></div></div>
    ${p.len ? `<div class="mseek"><input type="range" min="0" max="${Math.floor(p.len)}" step="1" value="${Math.floor(posOf(p))}" data-seek="${esc(p.id)}" aria-label="Position" style="--p:${(posOf(p) / p.len) * 100}%"><div><span data-pos>${clock(posOf(p))}</span><span data-rem>-${clock(p.len - posOf(p))}</span></div></div>` : ''}
    <div class="mctl">${p.len ? `<button data-skip="-10" data-p="${esc(p.id)}" aria-label="Back 10 seconds">−10</button>` : ''}<button data-m="Previous" data-p="${esc(p.id)}" ${p.prev ? '' : 'disabled'} aria-label="Previous">${li('prev', 20)}</button><button class="mpp" data-m="PlayPause" data-p="${esc(p.id)}" aria-label="${on ? 'Pause' : 'Play'}">${li(on ? 'pause' : 'play', 24)}</button><button data-m="Next" data-p="${esc(p.id)}" ${p.next ? '' : 'disabled'} aria-label="Next">${li('next', 20)}</button>${p.len ? `<button data-skip="10" data-p="${esc(p.id)}" aria-label="Forward 10 seconds">+10</button>` : ''}</div></section>` }
export const media = async (cmd: 'PlayPause' | 'Next' | 'Previous', only?: 'pause' | 'play'): Promise<string> => {
  await pullMedia(); const p = players.find((x) => x.state === 'Playing') ?? players[0]; if (!p) return 'Nothing is playing.'
  if (only && (p.state === 'Playing') === (only === 'play')) return only === 'play' ? `Already playing: ${p.title}` : 'It is already paused.'
  const r = await fetch('/api/media', { method: 'POST', headers: HDR, body: JSON.stringify({ id: p.id, cmd }) }).then((x) => x.ok).catch(() => false); setTimeout(() => void pullMedia(), 500)
  return r ? `${{ PlayPause: p.state === 'Playing' ? 'Paused' : 'Playing', Next: 'Skipped', Previous: 'Went back from' }[cmd]}: ${p.title}` : 'The player did not respond.'
}
let paint = () => {}
async function pullMedia() { try { players = ((await (await fetch('/api/media', { cache: 'no-store' })).json()) as { players?: Player[] }).players ?? []; gotAt = Date.now(); players.forEach(tint) } catch { players = [] } paint() }
const big = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n))
const model = (m: string) => m.replace(/^claude-/, '').replace(/-(\d)-(\d).*$/, ' $1.$2').replace(/-(\d+).*$/, ' $1').replace(/^\w/, (c) => c.toUpperCase())
const left = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}` }

export function mountHub(app: HTMLElement): void {
  const bar = document.querySelector('.topact.isl')!, chip = h('span', 'hubchip'); chip.hidden = true
  bar.prepend(chip)
  for (const t of [...TOOLS.filter((x) => TABS.includes(x.id as Tab)), { id: 'more', name: 'More', icon: 'grid' }]) { const b = h('button', 'tb-' + t.id, li(t.icon, 17) + (t.id === 'teams' || t.id === 'more' ? '<i class="nbadge" hidden></i>' : '')); b.dataset.hubtab = t.id; b.title = t.name; b.setAttribute('aria-label', t.name); bar.append(b) }
  const tb = bar.querySelector<HTMLElement>('.tb-teams')!, mb = bar.querySelector<HTMLElement>('.tb-more')!
  let lastMore: Tab | '' = ''
  const behind = () => tools().filter((t) => t.at === 'more' && TABS.includes(t.id as Tab)), moreTab = (): Tab => { const l = behind(); return (l.find((t) => t.id === lastMore) ?? l[0])?.id as Tab ?? 'now' }
  const panel = h('section', 'hubp glass'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Now'); app.append(panel)
  let tab: Tab = 'now', use: Usage | null = null, list: Idea[] | null = null, done: Record<string, string> = {}, shown = '', dragging = false

  const bars = (o: Record<string, { out: number; replies: number }>, name: (k: string) => string) => { const e = Object.entries(o).sort((a, b) => b[1].out - a[1].out).slice(0, 6), mx = Math.max(1, ...e.map((x) => x[1].out)); return `<ul class="hbars">${e.map(([k, v]) => `<li><span>${esc(name(k))}</span><i><u style="width:${(v.out / mx) * 100}%"></u></i><b>${big(v.out)}</b></li>`).join('')}</ul>` }
  const now = (): string => {
    const w = water(), t = timer(), r = reminders().filter((x) => x.id !== t?.id).sort((a, b) => a.at - b.at)[0]
    return `${players.map(musicHtml).join('')}<form class="hyt">${li('music', 15)}<input name="q" placeholder="${players.length ? 'Find something else on YouTube' : 'Nothing is playing. Search YouTube'}" aria-label="Search YouTube" autocomplete="off"><button aria-label="Search">${li('search', 15)}</button></form>
      <section class="hc hwat"><canvas class="liq hwg" data-liq="day" title="Double-click when you have had a glass"></canvas><div><h4>${li('drop', 14)}Water</h4><p><b>${w.n}</b> of ${w.goal} glasses${w.n >= w.goal ? ' · goal reached' : ''}</p><div class="hrow2"><button class="act pri" data-w="1">I drank one</button>${w.n ? '<button class="act" data-w="-1">Undo</button>' : ''}</div><button class="hset" data-hset>${li('settings', 13)}Goal and reminders</button></div></section>
      <section class="hc"><h4>${li('timer', 14)}Timer</h4>${t ? `<div class="htm"><b data-left>${left(t.end - Date.now())}</b><span>${esc(t.label)}</span><button class="act" data-tstop>Stop</button></div>` : `<div class="hrow2">${[5, 15, 25, 50].map((m) => `<button class="act" data-t="${m}">${m} min</button>`).join('')}</div>`}</section>
      <section class="hc"><h4>${li('bell', 14)}Next reminder</h4>${r ? `<p><b>${esc(r.t)}</b><br><small>${new Date(r.at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</small></p>` : '<p class="hnil">None set.</p>'}</section>`
  }
  const claude = (): string => {
    const lims = `<section class="hc"><h4>${li('gauge', 14)}Plan limits</h4>${limitsHtml()}</section>`
    if (!use) return lims + '<p class="hnil">Counting your Claude use. The first time takes about 10 seconds…</p>'; if (!use.ok) return `${lims}<p class="hnil">Could not read the Claude logs: ${esc(use.error ?? '')}</p>`
    const td = use.days[use.today] ?? { out: 0, replies: 0, in: 0, cache: 0 }, ds: string[] = []; for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); ds.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`) }
    const mx = Math.max(1, ...ds.map((d) => use!.days[d]?.out ?? 0))
    return `${lims}<div class="hk"><div><b>${big(use.h5.out)}</b><span>last 5 hours</span></div><div><b>${big(td.out)}</b><span>today</span></div><div><b>${td.replies}</b><span>replies today</span></div></div>
      <section class="hc"><h4>Written by Claude, last 14 days <small>tokens</small></h4><div class="hubcols">${ds.map((d) => { const v = use!.days[d]?.out ?? 0; return `<i title="${new Date(d + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}: ${v.toLocaleString()} tokens, ${use!.days[d]?.replies ?? 0} replies" class="${d === use!.today ? 'on' : ''}"><u style="height:calc((100% - 18px) * ${Math.max(0.02, v / mx).toFixed(3)})"></u><small>${+d.slice(8)}</small></i>` }).join('')}</div></section>
      <section class="hc"><h4>By model, 7 days</h4>${bars(use.models, model)}</section><section class="hc"><h4>By project, 7 days</h4>${bars(use.projects, (k) => k)}</section>
      <p class="hnil">Counted from the logs on this computer, ${Math.max(0, Math.round((Date.now() - use.at) / 60000))} min ago. Plan limits come from Claude Code itself.</p>`
  }
  const ideasHtml = (): string => !list ? '<p class="hnil">Looking at your last two weeks…</p>' : list.length ? list.map((x) => `<section class="hc"><h4>${li('idea', 14)}${esc(x.title)}</h4><p>${esc(x.why)}</p><div class="hrow2"><button class="act pri" data-i="${esc(x.id)}" ${done[x.id] ? 'disabled' : ''}>${esc(done[x.id] ?? x.act.label)}</button><button class="act" data-ih="${esc(x.id)}">Hide</button></div></section>`).join('') + '<p class="hnil">Based on counts from your Claude logs, My Day and open PRs. Nothing is set up by itself.</p>' : '<p class="hnil">No pattern strong enough to suggest anything. I look for work you repeat.</p>'
  const ago = (t: number) => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) }
  const chatRow = (c: Chat, hot: boolean) => { const t = /^You: /.test(c.text), m = /^([^:]{2,24}): (.+)$/s.exec(c.text), who = c.who || (!c.direct && m && !/^https?$/.test(m[1]!) ? m[1]! : ''), body = who && m && !c.who ? m[2]! : c.text
    return `<li class="tmr ${hot ? 'hot' : ''} ${c.unread ? 'un' : ''}"><button class="tmo" data-chat="${esc(c.id)}" title="Open this chat in Teams">${c.direct ? avatar(c.name, 36) : `<i class="tmg">${li('users', 17)}</i>`}<span class="tmb"><span class="tmh"><b>${esc(c.name)}</b><time>${ago(c.at)}</time></span><span class="tmt">${who && !t ? `<em>${esc(who)}:</em> ` : ''}${esc(body).replace(hot ? HOT() : /$^/, '<mark>$&</mark>')}</span>${hot && c.why.length ? `<span class="tmw">${c.why.map((w) => `<i>${esc(w)}</i>`).join('')}</span>` : ''}</span>${c.unread > 1 ? `<u>${c.unread}</u>` : ''}</button><span class="tma"><button data-treply="${esc(c.id)}" title="Reply from here" aria-label="Reply to ${esc(c.name)}">${li('send', 15)}</button><button data-star="${esc(c.id)}" aria-pressed="${c.star}" title="${c.star ? 'Starred: always important' : 'Always treat this chat as important'}" aria-label="Star ${esc(c.name)}">${li('star', 15)}</button><button data-mute="${esc(c.id)}" aria-pressed="${c.mute}" title="${c.mute ? 'Muted in Cortex' : 'Never alert me about this chat'}" aria-label="Mute ${esc(c.name)}">${li('mute', 15)}</button></span></li>` }
  const teamsHtml = (): string => {
    const s = teams(); if (!s) return pload('Reading Teams…', 'sm'); const all = chats(), hot = all.filter((c) => c.unread && isImportant(c)).sort((a, b) => b.score - a.score || b.at - a.at), rest = all.filter((c) => !hot.includes(c)), nw = rest.filter((c) => c.unread && !c.mute), old = rest.filter((c) => !nw.includes(c))
    const you = hot.filter((c) => c.direct || c.tagged), imp = hot.filter((c) => !you.includes(c)), part = (t: string, a: Chat[], h2 = false) => (a.length ? `<h4 class="tmx">${t}<em>${a.length}</em></h4><ul class="tml">${a.map((c) => chatRow(c, h2)).join('')}</ul>` : '')
    return `<div class="tmtop"><button class="tmlive ${s.on && s.hearing ? 'on' : ''}" data-tlive role="switch" aria-checked="${s.on}" title="Uses the notices Teams shows on this computer. Other apps' notices are dropped">${li('live', 14)}${s.on ? (s.hearing ? 'Live' : 'Starting…') : 'Live is off'}</button><span></span>${hot.length || nw.length ? '<button class="act" data-tseen>Mark all read</button>' : ''}<button class="act" data-chat="">Open Teams</button></div>${hot.length ? part('For you', you, true) + part('Important in groups', imp, true) : '<p class="tmok">' + li('check-circle', 16) + 'No important message is waiting.</p>'}${part('New', nw)}${part('Earlier', old.slice(0, 12))}${s.helperOld ? '<p class="tmok" style="color:#ffcf7a;background:rgba(255,200,90,.08)">The Chrome helper has an update. Open <b>chrome://extensions</b>, press the round arrow on “Cortex for Teams”, then reload your Teams tab.</p>' : ''}${s.helper ? '<p class="hnil">Connected to your open Teams tab. Messages are sent only when you press Send.</p>' : `<details class="tmcon"><summary>Connect Chrome: use the open Teams tab, see tags, and send from here</summary><ol><li>In Chrome open <code>chrome://extensions</code></li><li>Turn on <b>Developer mode</b> (top right)</li><li>Press <b>Load unpacked</b> and choose<br><code>${esc(s.helperDir ?? 'the teams-helper folder inside the cortex folder')}</code></li><li>Reload your Teams tab once</li></ol><p>It works only on Teams and talks only to Cortex on this computer. Until then each click opens a new tab. Chat list from ${s.at ? ago(s.at) : 'never'}.</p></details>`}`
  }
  /** Tabs only for what stands behind More. A tool with an icon of its own shows its name, so nothing is offered twice. */
  const head = (): string => { const l = behind(), here = l.some((t) => t.id === tab); return here && l.length > 1 ? `<nav class="hubt" role="tablist">${l.map((t) => `<button role="tab" data-tab2="${t.id}" aria-selected="${tab === t.id}">${t.id === 'claude' ? 'Claude' : t.name}${t.id === 'teams' && teamsCount() ? `<em class="tmn">${teamsCount()}</em>` : ''}</button>`).join('')}</nav>` : `<b class="hubn">${TOOLS.find((t) => t.id === tab)?.name ?? ''}</b>` }
  const draw = () => {
    const keep = panel.querySelector<HTMLInputElement>('.hyt input')?.value ?? '', open = panel.querySelector('details')?.open, foc = document.activeElement as HTMLElement | null
    if (foc && panel.contains(foc) && foc.matches('input:not([type=range]):not([type=checkbox]),textarea,select')) return // never redraw under your typing
    const html = `<header>${head()}<button data-x aria-label="Close">${li('x', 15)}</button></header><div class="hubb">${{ now, claude, ideas: ideasHtml, teams: teamsHtml, screen: screenHtml }[tab]()}</div>`
    const key = html.replace(/value="\d+" data-seek|--p:[\d.]+%"><div>|data-(?:pos|rem|left)>[^<]*/g, ''); if (key === shown && panel.childElementCount) return; shown = key
    // a full redraw of the tab you are on puts every list back at its top: where each one was scrolled to is kept and put back
    const same = panel.dataset.tab === tab, scrolled = same ? [panel, ...panel.querySelectorAll<HTMLElement>('*')].filter((e) => e.scrollTop > 0 && e.className).map((e) => [e.className, e.scrollTop] as const) : []
    if (tab === 'screen' && same) patch(panel, html); else panel.innerHTML = html; panel.dataset.tab = tab
    for (const [c, y] of scrolled) { const e = panel.className === c ? panel : [...panel.querySelectorAll<HTMLElement>('*')].find((x) => x.className === c); if (e && e.scrollTop !== y) e.scrollTop = y }
    paintLiquid(); run(); const i = panel.querySelector<HTMLInputElement>('.hyt input'); if (i) i.value = keep; const d = panel.querySelector('details'); if (d && open) d.open = true
  }
  paint = () => {
    const t = timer(), p = players.find((x) => x.state === 'Playing')
    const html = t ? `<button data-hub class="hct" title="${esc(t.label)}">${li('timer', 14)}<b data-left>${left(t.end - Date.now())}</b></button>` : p ? `<button data-hub class="hcm" title="${esc(p.title)}">${artUrl(p) ? `<img src="${esc(artUrl(p))}" alt="">` : ''}<i class="eq"><u></u><u></u><u></u></i><b>${esc(p.title)}</b></button><button data-m="PlayPause" data-p="${esc(p.id)}" aria-label="Pause">${li('pause', 14)}</button>` : weekMax() >= 80 ? `<button data-hubtab="claude" class="hct" title="Claude weekly limit">${li('gauge', 14)}<b>${Math.round(weekMax())}% of week</b></button>` : ''
    if (chip.dataset.k !== html.replace(/<b data-left>[^<]*/, '')) { chip.innerHTML = html; chip.dataset.k = html.replace(/<b data-left>[^<]*/, '') } chip.hidden = !html
    if (!panel.hidden && tab === 'now') draw()
  }
  const load = async () => {
    if (tab === 'claude' || tab === 'ideas') { use = await loadUsage(); if (tab === 'claude') draw() }
    if (tab === 'ideas') { const o = store.get('org'); list = o ? await ideas(o, use) : []; draw() }
    if (tab === 'teams') { await pullTeams(); draw() }
    if (tab === 'screen') { await pullScreen(); draw() }
  }
  const show = (t: Tab | 'more' = 'now') => { tab = t === 'more' ? moreTab() : t; if (behind().some((x) => x.id === tab)) lastMore = tab; panel.hidden = false; draw(); void load(); void pullMedia() }
  const seek = async (p: Player, to: number) => { const t = Math.max(0, Math.min((p.len ?? 1) - 1, to)); p.pos = t; gotAt = Date.now(); moveBar(); await fetch('/api/media', { method: 'POST', headers: HDR, body: JSON.stringify({ id: p.id, cmd: 'Seek', to: t }) }).catch(() => null); setTimeout(() => void pullMedia(), 700) }
  const moveBar = () => panel.querySelectorAll<HTMLInputElement>('[data-seek]').forEach((i) => { const p = players.find((x) => x.id === i.dataset.seek); if (!p?.len) return; const t = dragging ? +i.value : posOf(p), m = i.closest('.mus')!; if (!dragging) i.value = String(Math.floor(t)); i.style.setProperty('--p', (t / p.len) * 100 + '%'); m.querySelector('[data-pos]')!.textContent = clock(t); m.querySelector('[data-rem]')!.textContent = '-' + clock(p.len - t) })
  panel.addEventListener('input', (e) => { if ((e.target as HTMLElement).dataset.seek) { dragging = true; moveBar() } })
  document.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest?.<HTMLElement>('[data-hubtab]'); if (!b) return; const k = b.dataset.hubtab as Tab | 'more', same = !panel.hidden && bar.contains(b) && tab === (k === 'more' ? moreTab() : k); setTimeout(() => { if (same) panel.hidden = true; else show(k) }, 0) })
  const click = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; const d = b.dataset
    if ('hset' in d) { panel.hidden = true; dispatchEvent(new CustomEvent('cortex:setup', { detail: 'alerts' })) } else if ('hub' in d) { if (panel.hidden) show(); else panel.hidden = true }
    else if (d.tab2) show(d.tab2 as Tab); else if ('x' in d) panel.hidden = true
    else if (d.w) { drink(+d.w); ripple(0.5, +d.w > 0 ? -0.05 : 0.03) } else if (d.t) { startTimer(+d.t, +d.t >= 25 ? 'Focus' : 'Timer'); paint() } else if ('tstop' in d) { stopTimer(); paint() }
    else if (d.m) { await fetch('/api/media', { method: 'POST', headers: HDR, body: JSON.stringify({ id: d.p, cmd: d.m }) }).catch(() => null); setTimeout(() => void pullMedia(), 400) }
    else if (d.chat !== undefined) { void openChat(d.chat); draw() } else if (d.treply) { const c = chats().find((x) => x.id === d.treply); if (c) dispatchEvent(new CustomEvent('cortex:tmsg', { detail: { id: c.id, name: c.name, direct: c.direct } })) } else if (d.star) starChat(d.star); else if (d.mute) muteChat(d.mute); else if ('tseen' in d) seenAll(); else if ('tlive' in d) await pullTeams({ on: !teams()?.on })
    else if (d.skip) { const p = players.find((x) => x.id === d.p); if (p) void seek(p, posOf(p) + +d.skip) }
    else if (d.ih) { hideIdea(d.ih); list = list?.filter((x) => x.id !== d.ih) ?? null; draw() }
    else if (d.i) {
      const x = list?.find((y) => y.id === d.i); if (!x) return
      if (x.act.kind === 'copy') done[x.id] = (await copy(x.act.text)) ? 'Copied. Paste it into Claude' : 'Copy failed'
      else if (x.act.kind === 'remind') { const r = parseRemind(x.act.text); if (r) addReminder(r); done[x.id] = r ? 'Reminder set' : 'Could not set it' }
      else { done[x.id] = 'Saving…'; draw(); done[x.id] = (await new Promise<boolean>((ok) => dispatchEvent(new CustomEvent('cortex:log', { detail: { text: x.act.text, run: true, mode: 'plan', done: ok } })))) ? 'Added to today' : 'Not saved' }
      draw()
    }
  }
  bar.addEventListener('click', (e) => void click(e as MouseEvent)); panel.addEventListener('click', (e) => void click(e))
  panel.addEventListener('change', (e) => { const t = e.target as HTMLInputElement, k = t.dataset.ws; if (t.dataset.seek) { dragging = false; const p = players.find((x) => x.id === t.dataset.seek); if (p) void seek(p, +t.value); return } if (!k) return; if (k === 'on') setWater({ on: t.checked }); else { const n = Math.min(+t.max, Math.max(+t.min, +t.value || +t.min)); t.value = String(n); setWater({ [k]: n }) } })
  panel.addEventListener('submit', (e) => { e.preventDefault(); if (!(e.target as HTMLElement).matches('.hyt')) return; const i = (e.target as HTMLFormElement).querySelector('input')!; if (i.value.trim()) openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(i.value.trim())); i.value = '' })
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); panel.hidden = true } })
  document.addEventListener('click', (e) => { if (!panel.hidden && !e.composedPath().includes(panel) && !e.composedPath().includes(bar)) panel.hidden = true })
  addEventListener('cortex:hub', (e) => { const t = (e as CustomEvent<Tab | 'more'>).detail; setTimeout(() => show(t), 0) })
  /**
   * The water reminder grows out of the notch: a stream pours into a glass, which fills and stays, rippling, until you double-click it.
   * Then the glass empties and the notch's own water rises by one. "Later" asks again in 15 minutes.
   */
  let isle: HTMLElement | null = null
  const closeIsle = (ms = 0) => { const el = isle; if (!el) return; isle = null; setTimeout(() => { el.classList.remove('open'); cupStop(); setTimeout(() => el.remove(), 420) }, ms) }
  const done2 = () => { const el = isle; if (!el || el.classList.contains('sip')) return; el.classList.add('sip'); cupDrink(); setTimeout(() => { drink(); ripple(0.5, -0.07); const w = water(); el.querySelector('b')!.textContent = w.n >= w.goal ? 'Goal reached, well done' : 'Nice'; el.querySelector('span')!.textContent = `${w.n} of ${w.goal} glasses today` }, 620); closeIsle(2300) }
  const showWater = (quiet = false) => {
    if (isle) return; const w = water(), el = isle = h('section', 'wisle', `<canvas class="liq" data-liq="cup" tabindex="0" role="button" aria-label="Glass of water. Double-click, or press Enter, when you have finished it"></canvas><div class="wtx"><b>Time for some water</b><span>${w.n} of ${w.goal} glasses today</span><small>Double-click the glass when you finish it</small></div><button class="wlater">Later</button>`)
    el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', 'Water reminder'); app.append(el); cupFill(); void el.offsetWidth; el.classList.add('open')
    const cv = el.querySelector('canvas')!; cv.ondblclick = done2; cv.onclick = (e) => { ripple(e.offsetX / cv.clientWidth, -0.03); el.classList.remove('hintp'); void el.offsetWidth; el.classList.add('hintp') }; cv.onkeydown = (e) => { if (e.key === 'Enter') done2() }
    el.querySelector<HTMLElement>('.wlater')!.onclick = () => { laterWater(); closeIsle() }
    // on a working screen the glass does not stay over your work: it goes back in by itself, and asks again later
    const leave = () => { if (isle !== el || el.classList.contains('sip') || !document.documentElement.hasAttribute('data-full')) return; if (el.matches(':hover,:focus-within')) { setTimeout(leave, 3000); return } laterWater(); closeIsle() }; if (!quiet) setTimeout(leave, 12000)
    if (!quiet) { void ping(0.6, 0); desktop({ id: 'water' + Date.now(), at: Date.now(), type: 'reminder.water', tone: 'info', title: 'Time for some water', body: `${w.n} of ${w.goal} glasses today` }) }
  }
  const nudge = () => { if (!isle && !isleBusy() && thirsty() && !document.querySelector('.notch.show')) showWater() }
  addEventListener('cortex:water', () => showWater(true))
  panel.addEventListener('dblclick', (e) => { if ((e.target as HTMLElement).matches('canvas.liq')) { drink(); ripple(0.5, -0.06) } })
  addEventListener('cortex:setting', () => { if (!panel.hidden) draw() })
  onWater(() => { paint(); run() }); onMemory(() => paint())
  onTeams(() => { const n = teamsCount(); for (const [e, on] of [[tb, true], [mb, behind().some((t) => t.id === 'teams')]] as const) { const b = e.querySelector<HTMLElement>('.nbadge')!; b.hidden = !n || !on; b.textContent = n > 9 ? '9+' : String(n) } if (!panel.hidden) draw() })
  startScreenState(); wireScreen(panel, () => draw(), () => !panel.hidden && tab === 'screen')
  onLimits(() => { paint(); if (!panel.hidden && tab === 'claude') draw() })
  let was = !!timer(), n = 0
  setInterval(() => { const t = timer(); if (!t && was) paint(); was = !!t; if (t) document.querySelectorAll('[data-left]').forEach((x) => { x.textContent = left(t.end - Date.now()) }); if (t && chip.hidden) paint(); if (!panel.hidden) moveBar(); if (++n % 30 === 0) nudge(); if (document.visibilityState === 'visible' && n % (players.length || !panel.hidden ? 5 : 15) === 0) void pullMedia() }, 1000)
  paint(); run(); void pullMedia(); setTimeout(nudge, 8000)
}
