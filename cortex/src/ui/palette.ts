import { store } from '../core/store'
import { openEntity } from './drawer'
import { esc, h } from './dom'
import { li } from './lucide'

/** Ctrl/Cmd+K: jump to a view, a person, a PR, or an action by typing a few letters. */
interface Cmd { icon: string; label: string; hint: string; run: () => void }
export function mountPalette(app: HTMLElement): void {
  const back = h('div', 'pback'); back.hidden = true
  const box = h('div', 'pal', `<div class="pin">${li('search', 18)}<input placeholder="Jump to a view, person, PR or action…" aria-label="Command palette" autocomplete="off"><kbd>Esc</kbd></div><ul role="listbox"></ul>`); back.appendChild(box); app.appendChild(back)
  const input = box.querySelector('input')!, list = box.querySelector('ul')!
  let items: Cmd[] = [], sel = 0
  const click = (sel2: string) => (document.querySelector(sel2) as HTMLElement | null)?.click()
  const all = (): Cmd[] => {
    const o = store.get('org'), out: Cmd[] = []
    document.querySelectorAll<HTMLElement>('.dock button[data-v]').forEach((b) => out.push({ icon: 'chevron', label: b.textContent?.trim() || b.dataset.v!, hint: 'View', run: () => b.click() }))
    out.push({ icon: 'mic', label: 'Log what I just did', hint: 'Action · L', run: () => window.dispatchEvent(new CustomEvent('cortex:log')) }, { icon: 'calendar', label: 'Tell Cortex about my day', hint: 'Action', run: () => window.dispatchEvent(new CustomEvent('cortex:log', { detail: { mode: 'plan' } })) }, { icon: 'settings', label: 'Preferences: interface and motion', hint: 'Action · ,', run: () => window.dispatchEvent(new CustomEvent('cortex:prefs')) }, { icon: 'bell', label: 'Open notifications', hint: 'Action', run: () => click('[data-bell]') }, { icon: 'list', label: 'Morning brief', hint: 'Action · B', run: () => click('[data-open=brief]') }, { icon: 'search', label: 'Ask Cortex', hint: 'Action · /', run: () => click('[data-open=ask]') })
    if (o) {
      o.members.forEach((m) => out.push({ icon: 'user', label: m.name, hint: 'Person · ' + (o.teams.find((t) => t.id === m.teamId)?.name ?? ''), run: () => openEntity('member', m.id) }))
      o.prs.forEach((p) => out.push({ icon: 'pr', label: `#${p.id} ${p.title}`, hint: 'PR · ' + (o.members.find((m) => m.id === p.authorId)?.name ?? ''), run: () => openEntity('pr', p.id) }))
    }
    return out
  }
  const score = (c: Cmd, q: string) => {
    if (!q) return c.hint === 'View' ? 2 : c.hint.startsWith('Action') ? 1 : 0
    const l = c.label.toLowerCase(), i = l.indexOf(q); if (i >= 0) return 20 - Math.min(i, 10) + (l.startsWith(q) || l.includes(' ' + q) ? 8 : 0) + (c.hint.startsWith('Person') ? 6 : c.hint === 'View' ? 5 : 0)
    if (c.hint.toLowerCase().includes(q)) return 2
    let k = 0; for (const ch of l) if (ch === q[k]) k++; return k === q.length ? 1 : -1
  }
  const draw = () => {
    const q = input.value.trim().toLowerCase(); items = all().map((c) => [c, score(c, q)] as const).filter((x) => x[1] >= (q ? 1 : 1)).sort((a, b) => b[1] - a[1]).slice(0, 9).map((x) => x[0]); sel = Math.min(sel, Math.max(items.length - 1, 0))
    list.innerHTML = items.map((c, i) => `<li role="option" aria-selected="${i === sel}" data-i="${i}">${li(c.icon, 16)}<span>${esc(c.label)}</span><small>${esc(c.hint)}</small></li>`).join('') || '<li class="pnone">No match</li>'
  }
  const open = () => { back.hidden = false; input.value = ''; sel = 0; draw(); requestAnimationFrame(() => input.focus()) }
  const close = () => { back.hidden = true }
  const run = (i: number) => { const c = items[i]; if (c) { close(); c.run() } }
  input.addEventListener('input', () => { sel = 0; draw() })
  input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { sel = (sel + 1) % Math.max(items.length, 1); draw(); e.preventDefault() } else if (e.key === 'ArrowUp') { sel = (sel - 1 + items.length) % Math.max(items.length, 1); draw(); e.preventDefault() } else if (e.key === 'Enter') run(sel); else if (e.key === 'Escape') { close(); e.stopPropagation() } })
  list.addEventListener('click', (e) => { const l = (e.target as HTMLElement).closest<HTMLElement>('li[data-i]'); if (l) run(+l.dataset.i!) })
  back.addEventListener('mousedown', (e) => { if (e.target === back) close() })
  addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); back.hidden ? open() : close() } })
}
