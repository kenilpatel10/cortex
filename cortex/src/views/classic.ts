import { patch } from '../ui/patch'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { openEntity } from '../ui/drawer'
import { register } from './registry'
import type { PullRequest } from '../core/models'

const dot = (s: string) => `<i class="st ${s}"></i>`
/** The working view: what needs you first, then each team's PRs, then your terminals. 2D only, so it is also the no-WebGL / low-power path. */
register({
  fallback: true, id: 'classic', name: 'Work', icon: 'grid', particleShape: null, minGPU: 0, supportsMobile: true, roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }) {
    const el = h('div', 'classic'); root.appendChild(el)
    const row = (p: PullRequest, who: string) => `<li><button data-e="pr:${esc(p.id)}">${dot(p.status)}<code>#${esc(p.id)}</code><span class="t">${esc(p.title)}</span><small>${esc(who)} · ${p.ageDays}d${p.ci === 'fail' ? ' · CI failed' : ''}${p.conflicts ? ' · conflicts' : ''}</small></button></li>`
    const draw = () => {
      const o = store.get('org'); if (!o) return
      const who = new Map(o.members.map((m) => [m.id, m.name])), needs = o.prs.filter((p) => p.needsMe).sort((a, b) => b.ageDays - a.ageDays)
      const mine = o.terminals.filter((t) => t.state === 'working' || t.state === 'waiting' || t.state === 'failed')
      patch(el, `<div class="wtop">${o.source === 'mock' ? '<div class="glass banner">Sample data: the bridge is not reachable. Click the pill at the bottom right.</div>' : ''}` +
        `<section class="glass need"><header><b>Needs you</b><span>${needs.length} review${needs.length === 1 ? '' : 's'} waiting</span></header><ul>${needs.slice(0, 8).map((p) => row(p, who.get(p.authorId) ?? '')).join('') || '<li class="none">Nothing is waiting on your review.</li>'}</ul>${needs.length > 8 ? `<footer>+${needs.length - 8} more below</footer>` : ''}</section>` +
        `<section class="glass need"><header><b>Your terminals</b><span>${o.terminals.length} total · ${mine.length} active</span></header><ul>${(mine.length ? mine : o.terminals.slice(0, 5)).slice(0, 8).map((t) => `<li><button data-e="terminal:${esc(t.id)}">${dot(t.state === 'working' ? 'review' : t.state === 'failed' ? 'blocked' : 'idle')}<span class="t">${esc(t.name ?? t.id)}</span><small>${t.state}${t.workItemId ? ' · TFS ' + esc(t.workItemId) : ''}</small></button></li>`).join('') || '<li class="none">No terminals</li>'}</ul></section></div>` +
        `<div class="tgrid">${o.teams.map((t) => {
          const ids = new Set(o.members.filter((m) => m.teamId === t.id).map((m) => m.id)), prs = o.prs.filter((p) => ids.has(p.authorId)).sort((a, b) => (a.status === 'blocked' ? -1 : 0) - (b.status === 'blocked' ? -1 : 0) || b.ageDays - a.ageDays)
          return `<section class="glass tcard" style="--ac:${t.accent}"><header><i></i><b>${esc(t.name)}</b><span>${ids.size} people · ${prs.length} PRs</span></header><ul>${prs.slice(0, 7).map((p) => row(p, who.get(p.authorId) ?? '')).join('') || '<li class="none">No open PRs</li>'}</ul>${prs.length > 7 ? `<footer>+${prs.length - 7} more</footer>` : ''}</section>`
        }).join('')}</div>`)
    }
    const click = (e: Event) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-e]'); if (b) { const [k, ...r] = b.dataset.e!.split(':'); openEntity(k as 'pr', r.join(':')) } }
    el.addEventListener('click', click); draw(); const off = store.on('org', draw)
    return { unmount() { off(); el.remove() } }
  },
})
