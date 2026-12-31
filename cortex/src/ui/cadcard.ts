import { pload } from './pload'
import { esc, h } from './dom'
import { li } from './lucide'
import { WORK, fh, findUser, loadExtra, loadTeam, sum, today } from '../core/cadteam'
import type { CUser, Extra } from '../core/cadteam'
import { ymd } from '../core/dayapi'

const STI: Record<string, string> = { DONE: 'check-circle', IN_PROGRESS: 'play-circle', TODO: 'circle' }
const shift = (d: string, n: number) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return ymd(x) }
const label = (d: string) => (d === today() ? 'Today' : d === shift(today(), -1) ? 'Yesterday' : new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }))

/** The task list + totals of one Cadence user for one day. `max` limits the rows shown, never the totals. Used in the person drawer and the Team Day view. */
export function dayBody(u: CUser, extra?: Extra | null, max = Infinity): string {
  const s = sum(u), pct = Math.min(100, (s.planned / WORK) * 100), dpct = Math.min(100, (s.actual / WORK) * 100)
  const chips = `<span class="cchip ${s.state}">${{ none: 'No plan', light: 'Light day', full: 'Full day', over: 'Over ' + WORK + 'h' }[s.state]}</span>`
  const rows = u.tasks.slice(0, max).map((t) => `<li class="ct ${t.status.toLowerCase()}"><i>${li(STI[t.status] ?? 'circle', 16)}</i><div><b>${esc(t.title)}</b><small>${esc(t.cat || 'No category')}${t.unplanned ? ' · unplanned' : ''}${t.notes ? ' · ' + esc(t.notes.slice(0, 80)) : ''}</small></div><span class="ch">${t.status === 'DONE' && t.actual != null && t.est != null && t.actual !== t.est ? `${fh(t.actual)} <s>${fh(t.est)}</s>` : fh((t.status === 'DONE' ? t.actual : t.est) ?? t.est ?? 0)}</span>${t.unplanned ? `<i class="cz" title="Unplanned">${li('zap', 14)}</i>` : ''}</li>`).join('')
  const sd = extra?.standup, grp = (k: string, name: string) => { const xs = sd?.items.filter((i) => i.type === k) ?? []; return xs.length ? `<h4>${name}</h4><ul class="csd">${xs.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul>` : '' }
  const od = extra?.overdue ?? []
  return `<div class="cbar"><div class="cmeter" role="img" aria-label="${fh(s.planned)} planned of ${WORK} hours"><i style="width:${pct}%" class="${s.state}"></i><b style="width:${dpct}%"></b></div><div class="cnum">${chips}<span><b>${fh(s.planned)}</b> planned</span><span><b>${s.done}</b>/${s.count} done${s.actual ? ` · ${fh(s.actual)} spent` : ''}</span>${s.unplanned ? `<span class="cz">${li('zap', 13)} ${s.unplanned} unplanned</span>` : ''}</div></div>
  <ul class="ctl">${rows || '<li class="cnone">Nothing in Cadence for this day.</li>'}</ul>
  ${sd ? `<div class="cstand"><h3>Stand-up</h3>${grp('YESTERDAY', 'Yesterday')}${grp('TODAY', 'Today')}${grp('BLOCKER', 'Blockers')}</div>` : ''}
  ${od.length ? `<details class="cover"><summary>${li('alert', 14)} ${od.length} overdue task${od.length === 1 ? '' : 's'} not done</summary><ul>${od.map((o) => `<li><span>${esc(o.title)}</span><small>${esc(o.date)}${o.est ? ' · ' + fh(o.est) : ''}</small></li>`).join('')}</ul></details>` : ''}`
}

/** A live card for one person: day switcher, Cadence tasks, stand-up. */
const kept = new Map<string, { box: HTMLElement; at: number; redraw: () => void }>()
export function mountCadCard(host: HTMLElement, name: string): void {
  // the drawer re-renders whenever live data changes: keep the card (and the day you are looking at) instead of rebuilding it
  const old = kept.get(name); if (old) { host.replaceChildren(old.box); if (Date.now() - old.at > 60000) { old.at = Date.now(); old.redraw() } return }
  let date = today(), token = 0
  const box = h('section', 'cadcard'); host.replaceChildren(box)
  const draw = async () => {
    const my = ++token
    box.innerHTML = `<header><h3>Cadence plan</h3><div class="cnav"><button data-d="-1" aria-label="Previous day">${li('chevron', 14).replace('<svg ', '<svg style="transform:rotate(180deg)" ')}</button><button data-d="0" ${date === today() ? 'disabled' : ''}>${esc(label(date))}</button><button data-d="1" aria-label="Next day">${li('chevron', 14)}</button></div></header><div class="cbody">${pload('Reading from Cadence…', 'sm')}</div>`
    const t = await loadTeam(date); if (my !== token) return
    const body = box.querySelector<HTMLElement>('.cbody')!
    if (!t.ok) { body.innerHTML = `<p class="cnone">${esc(t.error || 'Cadence is not connected.')}</p>`; return }
    const u = findUser(t, name)
    if (!u) { body.innerHTML = `<p class="cnone">${t.manager ? 'No Cadence user matches this name.' : 'Your Cadence login can only see your own plan.'}</p>`; return }
    body.innerHTML = dayBody(u); const ex = await loadExtra(u.id, date); if (my !== token) return; body.innerHTML = dayBody(u, ex)
  }
  box.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-d]'); if (!b) return; const d = b.dataset.d; date = d === '0' ? today() : shift(date, +d!); void draw() })
  kept.set(name, { box, at: Date.now(), redraw: () => void draw() }); void draw()
}

/** Compact today-at-a-glance list for a team drawer: one row per member with planned/done from Cadence. */
export function mountTeamDay(host: HTMLElement, names: string[]): void {
  const box = h('section', 'cadteam'); host.replaceChildren(box)
  box.innerHTML = `<p class="cnone">Loading Cadence…</p>`
  void loadTeam(today()).then((t) => {
    if (!t.ok) { box.innerHTML = `<p class="cnone">${esc(t.error || 'Cadence is not connected.')}</p>`; return }
    const rows = names.map((n) => {
      const u = findUser(t, n)
      if (!u) return `<li class="tdrow"><span>${esc(n)}</span><small class="cnone">no Cadence plan</small></li>`
      const s = sum(u)
      return `<li class="tdrow ${s.state}"><span>${esc(n)}</span><small><b>${fh(s.planned)}</b> planned · ${s.done}/${s.count} done${s.unplanned ? ` · ${s.unplanned} unplanned` : ''}</small></li>`
    }).join('')
    box.innerHTML = `<ul class="tdlist">${rows || '<li class="cnone">Nobody matches.</li>'}</ul>`
  })
}
