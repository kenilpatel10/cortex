// The menu for text you selected in any app (shown by desktop/pick.cjs). The menu itself is the one of Terminals (ui/deck/pick.ts).
// as text, not as style files: shared with the main page they would become a file of their own there, loaded before the base styles they must come after
import theme from './ui/theme.css?inline'
import deck from './ui/deck/deck.css?inline'
import { followTheme } from './core/theme'
import { pullTeams } from './core/teams'
import { get, post, type Sess } from './ui/deck/line'
import { picking, type Src } from './ui/deck/pick'
import { esc, h } from './ui/dom'
import { li } from './ui/lucide'

interface Shell { onShow(f: (d: { text: string; app: string; why: string; how: string; x: number; y: number }) => void): void; onLeft(f: () => void): void; rects(l: { x: number; y: number; w: number; h: number }[], hold: boolean): void; hide(): void; rest(): void; allow(): void; main(ev: string, d: unknown): void }
const shell = (window as unknown as { cortexPick?: Shell }).cortexPick, MAC = /mac/i.test(navigator.platform)
{ const s = document.createElement('style'); s.textContent = theme + deck; document.head.prepend(s) }
followTheme()
let agents: Src[] = [], up = false, hold = false, had = false
const readAgents = async () => { const j = await get<{ sessions?: Sess[] }>(''); agents = (j.sessions ?? []).filter((s) => s.kind === 'agent' && !s.asleep && s.live !== false).map((s) => ({ id: s.id, name: s.name, agent: true, cwd: s.cwd })) }
const folder = () => { try { return localStorage.getItem('dk.folder') ?? '' } catch { return '' } }
const menu = picking(document.createElement('div'), {
  src: () => null, text: () => '', agents: () => agents, put: (id, text) => shell?.main('cortex:put', { id, text }),
  folders: async () => (await get<{ folders?: { path: string; name: string }[] }>('/options')).folders ?? [],
  start: async (d) => { const r = await post<{ id?: string }>('/start', { kind: 'agent', agent: localStorage.getItem('dk.agent') || 'claude', mode: '', model: '', ...d }); if (!r.id) return r.error ?? 'It could not be started.'; shell?.main('cortex:terminal', r.id); return '' },
  back: () => {},
})
/** A short word at the pointer when there is nothing to show a menu for. */
const word = (x: number, y: number, html: string, ms: number) => { document.querySelectorAll('.pkb').forEach((e) => e.remove()); const b = h('div', 'pkb', `<p>${html}</p>`); b.setAttribute('role', 'status'); document.body.append(b); b.style.left = Math.max(10, Math.min(innerWidth - b.offsetWidth - 10, x - b.offsetWidth / 2)) + 'px'; b.style.top = Math.max(10, Math.min(innerHeight - b.offsetHeight - 10, y + 16)) + 'px'; window.setTimeout(() => b.remove(), ms); return b }
shell?.onShow((d) => {
  up = true; had = false; void pullTeams(); document.querySelectorAll('.pkb').forEach((e) => e.remove())
  const key = MAC ? '⌘C' : 'Ctrl+C'
  const show = () => { if (d.text.trim().length > 1) menu.open({ id: '', name: d.app, agent: false, cwd: folder() }, d.text, d.x, d.y); else word(d.x, d.y, d.why === 'secure' ? 'Passwords are never read' : d.why === 'off' ? 'Cortex is still starting. Try again in a moment' : `Nothing is selected here. Select some text, then press it again`, 2600) }
  if (d.why === 'perm') { // without the permission only copied text can be used
    const b = word(d.x, d.y, `${li('lock', 14)}<span>macOS must allow Cortex to read selected text</span><button data-s>Allow it</button>${d.text.trim() ? `<button data-c title="${esc(d.text.slice(0, 120))}">Use what I copied (${key})</button>` : ''}<small>No permission needed: select the text and press ${key} twice. To use this shortcut without copying, in Privacy &amp; Security, ${esc(d.how)}. Then quit Cortex and open it again.</small>`, 30000)
    b.addEventListener('click', (e) => { const t = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!t) return; b.remove(); if ('s' in t.dataset) shell.allow(); else show() }); return
  }
  void readAgents().finally(show)
})
shell?.onLeft(() => { menu.left(); document.querySelectorAll('.pkb').forEach((e) => e.remove()) })
addEventListener('keydown', (e) => { if (menu.key(e)) return; if (e.key === 'Escape') document.querySelectorAll('.pkb').forEach((x) => x.remove()) }, true)
addEventListener('pointerdown', () => { hold = true; tick() }, true); addEventListener('pointerup', () => { hold = false }, true); addEventListener('pointercancel', () => { hold = false }, true)
/** Tells the shell where the menu is, gives the keyboard back when only the small line is left, and puts the sheet away when nothing is. */
let none = 0, soft = false
function tick(): void {
  if (!up) return; const l = [...document.querySelectorAll<HTMLElement>('.pkb,.pkc:not(.bye),.pkpl')], typed = l.some((e) => !e.classList.contains('pkpl'))
  shell?.rects(l.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }), hold)
  if (l.length) { had = true; none = 0; if (!typed && !soft) { soft = true; shell?.rest() } else if (typed) soft = false } else if (++none > (had ? 3 : 40)) { up = false; soft = false; shell?.hide() }
}
setInterval(tick, 90)
