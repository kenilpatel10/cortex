import { pload } from '../ui/pload'
import { hasTeam, isMine, mineFirst } from '../core/myteam'
import { patch } from '../ui/patch'
import { avatar } from '../ui/avatar'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { register } from './registry'
import { WORK, fh, loadTeam, sum, today } from '../core/cadteam'
import type { CUser, Sum, Team } from '../core/cadteam'
import { dayBody } from '../ui/cadcard'
import { openEntity } from '../ui/drawer'
import { ymd } from '../core/dayapi'

/** Team Day: every teammate's Cadence plan for a day, from your own Cadence login (read only). Who has no plan, who is over the day, who is firefighting. */
type Flt = 'all' | 'mine' | 'none' | 'over' | 'unplanned' | 'open'
const shift = (d: string, n: number) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return ymd(x) }
register({
  id: 'teamday', name: 'Team Day', icon: 'calendar', particleShape: 'board', minGPU: 0, supportsMobile: true, roles: ['admin', 'lead'],
  mount({ root }) {
    const el = h('div', 'td'); root.appendChild(el)
    let date = today(), t: Team | null = null, flt: Flt = 'all', open = new Set<string>(), tm = 0, gone = false
    const names = () => new Map((store.get('org')?.members ?? []).map((m) => [m.name.toLowerCase().replace(/[^a-z]/g, ''), m.id]))
    const load = async (fresh = false) => { const asked = date, r = await loadTeam(asked, fresh); if (gone || asked !== date) return; t = r; draw() }
    const card = ({ u, s }: { u: CUser; s: Sum }, i: number) => { const nm = names(); const pid = nm.get(u.name.toLowerCase().replace(/[^a-z]/g, '')); return `<article class="tdc ${s.state}" style="animation-delay:${Math.min(i, 14) * 30}ms"><h3><span class="tdn">${avatar(u.name, 26)}${esc(u.name)}<small> ${esc(u.team ?? '')}</small></span>${pid ? `<button class="tdo" data-p="${esc(pid)}">Open</button>` : ''}</h3>${open.has(u.id) || s.count <= 3 ? dayBody(u) : dayBody(u, null, 3) + `<button class="tdo" data-more="${esc(u.id)}">Show all ${s.count} tasks</button>`}</article>` }
    /** Cards under headings so the people who need you come first: no plan, then over the day, then the ones on track. */
    const groups = (list: { u: CUser; s: Sum }[]): string => {
      const defs: [string, string, string, (x: { s: Sum }) => boolean][] = [['Over the day', 'zap', 'warn', (x) => x.s.state === 'over'], ['On track', 'check-circle', 'ok', (x) => x.s.state !== 'none' && x.s.state !== 'over'], ['No plan yet', 'alert', 'bad', (x) => x.s.state === 'none']]
      let n = 0; return defs.map(([t, ic, tone, f]) => { const a = list.filter(f); const nm = names(); return a.length ? `<section class="tdgrp ${tone}"><h4>${li(ic, 14)}${t}<span>${a.length}</span></h4>${tone === 'bad' ? `<div class="tdchips">${a.map(({ u }) => { const pid = nm.get(u.name.toLowerCase().replace(/[^a-z]/g, '')); return `<button class="tdchip" ${pid ? `data-p="${esc(pid)}"` : 'disabled'} title="${esc(u.name)} has nothing in Cadence for this day">${avatar(u.name, 22)}<b>${esc(u.name)}</b><small>${esc(u.team ?? '')}</small></button>` }).join('')}</div>` : `<div class="tdg">${a.map((x) => card(x, n++)).join('')}</div>`}</section>` : '' }).join('')
    }
    const draw = () => {
      if (!t) { patch(el, `<header><h2>Team Day</h2></header>${pload('Reading the team’s day from Cadence…', 'lg', { fill: true })}`); return }
      if (!t.ok) { patch(el, `<header><h2>Team Day</h2></header><p class="cnone">${esc(t.error || 'Cadence is not connected.')} Open My Day to reconnect.</p>`); return }
      const unread = t.users.filter((u) => !u.self && u.readable === false), all = t.users.filter((u) => !u.self && u.readable !== false).map((u) => ({ u, s: sum(u) })), none = all.filter((x) => x.s.state === 'none'), over = all.filter((x) => x.s.state === 'over'), unp = all.filter((x) => x.s.unplanned > 0), planned = all.filter((x) => x.s.count)
      const hrs = planned.reduce((a, x) => a + x.s.planned, 0)
      // my team first; "My team" shows only them
      const list = mineFirst(all, (x) => x.u.name).filter((x) => flt === 'all' || (flt === 'mine' && isMine(x.u.name)) || (flt === 'none' && x.s.state === 'none') || (flt === 'over' && x.s.state === 'over') || (flt === 'unplanned' && x.s.unplanned > 0) || (flt === 'open' && x.s.open > 0))
      patch(el, `<header><h2>Team Day</h2><div class="cnav"><button data-d="-1" aria-label="Previous day">${li('chevron', 14).replace('<svg ', '<svg style="transform:rotate(180deg)" ')}</button><button data-d="0" ${date === today() ? 'disabled' : ''}>${date === today() ? 'Today' : new Date(date + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</button><button data-d="1" aria-label="Next day">${li('chevron', 14)}</button></div><span class="sp"></span>
        <div class="tdk"><div><i>${li('calendar', 14)}</i><b>${planned.length}/${all.length}</b><span>have a plan</span></div><div class="${none.length ? 'bad' : ''}"><i>${li('alert', 14)}</i><b>${none.length}</b><span>no plan</span></div><div class="${over.length ? 'warn' : ''}"><i>${li('zap', 14)}</i><b>${over.length}</b><span>over ${WORK}h</span></div><div><i>${li('activity', 14)}</i><b>${unp.length}</b><span>unplanned work</span></div><div><i>${li('clock', 14)}</i><b>${planned.length ? fh(hrs / planned.length) : '0h'}</b><span>avg planned</span></div></div></header>
        <div class="tdf" style="margin-bottom:14px">${(['all', ...(hasTeam() ? ['mine'] : []), 'none', 'over', 'unplanned', 'open'] as Flt[]).map((k) => `<button data-f="${k}" aria-pressed="${flt === k}">${li({ all: 'user', mine: 'users', none: 'alert', over: 'zap', unplanned: 'activity', open: 'clock' }[k], 13)}${{ all: 'Everyone', mine: 'My team', none: 'No plan', over: 'Over ' + WORK + 'h', unplanned: 'Unplanned work', open: 'Still open' }[k]}</button>`).join('')}<button data-refresh class="ic" title="Reload from Cadence" aria-label="Reload">${li('refresh', 15)}</button></div>
        ${unread.length ? `<p class="cnone">Cadence did not answer for ${unread.map((u) => esc(u.name)).join(', ')}, so ${unread.length === 1 ? 'this person is' : 'these people are'} left out of the numbers.</p>` : ''}${groups(list) || '<p class="cnone">Nobody matches.</p>'}`)
    }
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return
      if (b.dataset.d !== undefined) { date = b.dataset.d === '0' ? today() : shift(date, +b.dataset.d); t = null; draw(); void load() }
      else if (b.dataset.f) { flt = b.dataset.f as Flt; draw() } else if ('refresh' in b.dataset) void load(true)
      else if (b.dataset.p) openEntity('member', b.dataset.p); else if (b.dataset.more) { open.add(b.dataset.more); draw() }
    })
    draw(); void load(); tm = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 60000)
    return { unmount() { gone = true; clearInterval(tm); el.remove() } }
  },
})
