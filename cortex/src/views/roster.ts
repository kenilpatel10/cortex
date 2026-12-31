import { pload } from '../ui/pload'
import { patch } from '../ui/patch'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { openEntity } from '../ui/drawer'
import { avatar } from '../ui/avatar'
import { li } from '../ui/lucide'
import { owedPRs } from '../core/intel'
import { presenceText } from '../core/metrics'
import type { Member, OrgSnapshot } from '../core/models'

/** Roster: everyone on one calm screen. Availability and leave come from Keka (read only); work comes from the PRs and tickets. */
const DAY = 864e5
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const at = (s: string) => new Date(s + 'T12:00:00')
const fmt = (s: string) => at(s).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
const backOn = (to: string) => { const d = at(to); do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); return ymd(d) }

export function mountRoster(root: HTMLElement) {
  const el = h('div', 'ros'); root.appendChild(el)
  let q = '', team = ''
  const draw = () => {
    const o = store.get('org'); if (!o) { patch(el, pload('Getting your team’s data ready…', 'lg', { fill: true })); return }
    const now = new Date(), today = ymd(now), lv = (o.leaves ?? []).filter((l) => l.to >= today).sort((a, b) => a.from.localeCompare(b.from))
    const mine = (m: Member) => lv.find((l) => l.memberId === m.id && l.from <= today && today <= l.to)
    const members = o.members.filter((m) => (!team || m.teamId === team) && (!q || m.name.toLowerCase().includes(q)))
    const out = o.members.filter((m) => mine(m)), active = o.members.filter((m) => m.presence === 'online' || m.presence === 'busy')
    const week = new Set(lv.filter((l) => l.from <= ymd(new Date(+now + 7 * DAY)) && !(l.from <= today)).map((l) => l.memberId))
    const keka = o.sources?.find((s) => s.id === 'keka')
    const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(+now + i * DAY); return { s: ymd(d), wk: d.getDay() === 0 || d.getDay() === 6, n: d.getDate(), l: d.toLocaleDateString([], { weekday: 'narrow' }) } })
    const rows = o.members.map((m) => ({ m, ls: lv.filter((l) => l.memberId === m.id && l.from <= days[13]!.s) })).filter((r) => r.ls.length)
    const card = (m: Member, i: number) => {
      const l = mine(m), prs = o.prs.filter((p) => p.authorId === m.id), blocked = prs.filter((p) => p.status === 'blocked').length, owes = owedPRs(o, m).length, wi = o.items.filter((x) => x.assigneeId === m.id).length
      const nx = !l ? lv.find((x) => x.memberId === m.id) : undefined
      const status = l ? `On ${esc(l.type.toLowerCase())} · back ${esc(fmt(backOn(l.to)))}` : nx ? `${esc(presenceText(o, m.presence))} · off ${esc(fmt(nx.from))}` : esc(presenceText(o, m.presence))
      const team = o.teams.find((t) => t.id === m.teamId)
      return `<button class="rc${l ? ' out' : ''}${blocked ? ' hot' : ''}" data-m="${esc(m.id)}" style="--i:${Math.min(i, 20)};--ac:${team?.accent ?? 'var(--acc)'}">
        ${avatar(m.name, 46, l ? 'leave' : m.presence)}
        <span class="rt"><b>${esc(m.name)}</b><small>${esc(team?.name ?? '')}</small></span>
        <span class="rs">${status}</span>
        <span class="rn"><em title="Open PRs">${li('pr', 13)}${prs.length}</em><em title="Reviews they owe" class="${owes >= 3 ? 'w' : ''}">${li('eye', 13)}${owes}</em><em title="Work items">${li('check', 13)}${wi}</em>${blocked ? `<em class="b" title="Blocked PRs">${li('alert', 13)}${blocked}</em>` : ''}</span>
      </button>`
    }
    patch(el, `<header class="rh"><div><p class="rd">${now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h2><b>${o.members.length - out.length}</b> in <span>·</span> <b class="${out.length ? 'lv' : ''}">${out.length}</b> on leave${week.size ? ` <span>·</span> <b>${week.size}</b> off this week` : ''}</h2></div>
        <div class="rf"><label class="rsearch">${li('search', 14)}<input type="search" placeholder="Find someone" value="${esc(q)}" aria-label="Find someone" autocomplete="off"></label>
        <div class="chips"><button data-t="" aria-pressed="${team === ''}">All</button>${o.teams.filter((t) => t.memberIds.length).map((t) => `<button data-t="${t.id}" aria-pressed="${team === t.id}">${esc(t.name)}</button>`).join('')}</div></div></header>
      ${rows.length ? `<section class="rtl" aria-label="Leave in the next two weeks"><h3>Next two weeks</h3><div class="rg" style="--n:14"><span></span>${days.map((d) => `<i class="${d.wk ? 'rwk' : ''}${d.s === today ? ' rnow' : ''}">${d.n}<small>${d.l}</small></i>`).join('')}
        ${rows.map(({ m, ls }) => `<button class="rw" data-m="${esc(m.id)}">${avatar(m.name, 22)}<span>${esc(m.name.split(' ')[0]!)}</span></button><div class="rbar">${ls.map((l) => { const a = Math.max(0, Math.round((+at(l.from) - +at(today)) / DAY)), b = Math.min(13, Math.round((+at(l.to) - +at(today)) / DAY)); return `<u title="${esc(l.type)} · ${esc(fmt(l.from))}${l.to !== l.from ? ' to ' + esc(fmt(l.to)) : ''}" style="grid-column:${a + 1}/${b + 2}"></u>` }).join('')}</div>`).join('')}</div></section>` : ''}
      <section class="rgrid" aria-label="Team">${members.length ? members.map(card).join('') : '<p class="empty">Nobody matches.</p>'}</section>
      <footer class="rf2">${keka && (keka.state === 'ok' || /read from Keka/i.test(keka.detail)) ? `Leave from Keka · ${esc(keka.detail)}` : 'Leave not connected'} · Activity is inferred from pull requests; ${active.length} active now. Drop photos in ~/.cortex/avatars/first-last.jpg to replace the initials.</footer>`)
    const inp = el.querySelector<HTMLInputElement>('.rsearch input')!; if (document.activeElement === document.body && q) { inp.focus(); inp.setSelectionRange(q.length, q.length) }
  }
  const onClick = (e: Event) => {
    const t = e.target as HTMLElement, m = t.closest<HTMLElement>('[data-m]'), tb = t.closest<HTMLElement>('[data-t]')
    if (m) openEntity('member', m.dataset.m!); else if (tb) { team = tb.dataset.t!; draw() }
  }
  const onInput = (e: Event) => { const i = e.target as HTMLInputElement; if (i.type === 'search') { q = i.value.trim().toLowerCase(); const s = i.selectionStart; draw(); const n = el.querySelector<HTMLInputElement>('.rsearch input')!; n.focus(); n.setSelectionRange(s, s) } }
  el.addEventListener('click', onClick); el.addEventListener('input', onInput)
  draw(); const off = store.on('org', draw)
  return { unmount() { off(); el.remove() } }
}
export type { OrgSnapshot }
