import { patch } from '../ui/patch'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { openEntity } from '../ui/drawer'
import { register } from './registry'
import type { OrgSnapshot, PullRequest } from '../core/models'

type Col = { id: string; name: string; tone: string; test: (p: PullRequest) => boolean }
const COLS: Col[] = [
  { id: 'me', name: 'Needs you', tone: 'acc', test: (p) => !!p.needsMe && p.status !== 'healthy' },
  { id: 'review', name: 'In review', tone: 'warn', test: (p) => p.status === 'review' && !p.needsMe },
  { id: 'blocked', name: 'Blocked', tone: 'bad', test: (p) => p.status === 'blocked' && !p.needsMe },
  { id: 'ok', name: 'Approved', tone: 'ok', test: (p) => p.status === 'healthy' },
]
/** PR board by review state, over the board-shaped particles. Cards open the same detail drawer; filters are local only. */
register({
  parked: 'reviews', id: 'cockpit', name: 'Board', icon: 'board', particleShape: 'board', minGPU: 0, supportsMobile: true, roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }) {
    const el = h('div', 'cockpit'); root.appendChild(el)
    let team = '', q = ''
    const card = (p: PullRequest, o: OrgSnapshot) => `<button class="kc glass" data-e="${esc(p.id)}"><span class="kt">${esc(p.title)}</span><span class="km"><code>#${esc(p.id)}</code>${esc(o.members.find((m) => m.id === p.authorId)?.name ?? '')}<em>${p.ageDays}d</em></span><span class="kb">${p.ci === 'fail' ? '<i class="bad">CI failed</i>' : ''}${p.conflicts ? `<i class="bad">${p.conflicts} conflict${p.conflicts === 1 ? '' : 's'}</i>` : ''}${p.threadsActive ? `<i class="warn">${p.threadsActive} thread${p.threadsActive === 1 ? '' : 's'}</i>` : ''}${p.repo ? `<i>${esc(p.repo.replace('motadata-itsm-', ''))}</i>` : ''}</span></button>`
    const draw = () => {
      const o = store.get('org'); if (!o) return
      const ids = team ? new Set(o.members.filter((m) => m.teamId === team).map((m) => m.id)) : null
      const prs = o.prs.filter((p) => (!ids || ids.has(p.authorId)) && (!q || (p.title + p.id + (o.members.find((m) => m.id === p.authorId)?.name ?? '')).toLowerCase().includes(q)))
      patch(el, `<div class="kbar"><b>PR board</b><input type="search" placeholder="Filter by title, #id or author" value="${esc(q)}" data-q aria-label="Filter"><div class="chips">${['', ...o.teams.map((t) => t.id)].map((id) => `<button class="chip${team === id ? ' acc' : ''}" data-t="${esc(id)}">${esc(id ? o.teams.find((t) => t.id === id)!.name : 'All teams')}</button>`).join('')}</div></div>` +
        `<div class="kcols">${COLS.map((c) => { const L = prs.filter(c.test).sort((a, b) => b.ageDays - a.ageDays); return `<section class="kcol ${c.tone}"><header><b>${c.name}</b><span>${L.length}</span></header><div class="kl">${L.slice(0, 30).map((p) => card(p, o)).join('') || '<p class="empty">Nothing here</p>'}${L.length > 30 ? `<p class="empty">+${L.length - 30} more</p>` : ''}</div></section>` }).join('')}</div>`)
      const inp = el.querySelector<HTMLInputElement>('[data-q]'); if (inp && document.activeElement?.tagName !== 'INPUT' && q) { inp.focus(); inp.setSelectionRange(q.length, q.length) }
    }
    const click = (e: Event) => {
      const t = e.target as HTMLElement, b = t.closest<HTMLElement>('[data-e],[data-t]'); if (!b) return
      if (b.dataset.e) openEntity('pr', b.dataset.e); else { team = b.dataset.t ?? ''; draw() }
    }
    const input = (e: Event) => { const t = e.target as HTMLInputElement; if (t.dataset.q !== undefined) { q = t.value.toLowerCase(); draw(); const i = el.querySelector<HTMLInputElement>('[data-q]'); i?.focus(); i?.setSelectionRange(q.length, q.length) } }
    el.addEventListener('click', click); el.addEventListener('input', input); draw(); const off = store.on('org', () => { if (document.activeElement?.tagName !== 'INPUT') draw() })
    return { unmount() { off(); el.remove() } }
  },
})
