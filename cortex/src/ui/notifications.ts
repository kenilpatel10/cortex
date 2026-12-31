import { glowBorder } from './glow'
import { patch } from './patch'
import { KIND_LABEL, KIND_OF, askDesktop, clearAll, groups, desktop, desktopState, markRead, notes, onAlert, onNotes, prefs, setPref, unread } from '../core/notify'
import type { Group, Kind, Note } from '../core/notify'
import { store } from '../core/store'
import { openEntity } from './drawer'
import { esc, h } from './dom'
import { ping } from './sound'
import { li } from './lucide'
import { isleBusy } from './isle'
import { hi, teamsSend } from './quicksend'
import { nudgeText } from '../core/actions'
import { record } from '../core/proposals'
import { openChat } from '../core/teams'

/** The bell (top bar): what happened, what is waiting for you, and the switches for what you want to hear about. */
const ICON: Record<string, string> = { 'teams.msg': 'users', 'job.done': 'check-circle', 'job.needs': 'term', 'job.failed': 'alert', 'teams.more': 'users', away: 'bell-ring', 'tfs.assigned': 'inbox', 'review.requested': 'eye', 'reviewer.added': 'user-plus', 'pr.vote': 'vote', 'ci.failed': 'alert', 'lead.started': 'search', 'lead.done': 'check-circle', 'lead.failed': 'alert', 'reminder.task': 'clock', 'reminder.plan': 'calendar', 'reminder.check': 'list', 'reminder.close': 'moon' }
const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd' }

export function mountNotifications(app: HTMLElement): void {
  const panel = h('section', 'npanel glass'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Notifications')
  app.append(panel)
  let filter: Kind | '' = '', undoClear: (() => void) | null = null
  const expanded = new Set<string>()
  const openPrs = () => { const o = store.get('org'); return o?.source === 'bridge' && o.prs.length ? new Set(o.prs.map((p) => p.id)) : undefined }

  const go = (n: Note) => {
    panel.hidden = true
    if (n.type === 'tfs.assigned') { (document.querySelector('.dock button[data-v=triage]') as HTMLElement | null)?.click(); return }
    if (n.type.startsWith('teams.')) return void openChat(n.chat || n.key || '')
    if (n.type.startsWith('job.')) return void dispatchEvent(new CustomEvent('cortex:job', { detail: n.key ?? '' }))
    if (n.type === 'away') { document.querySelector<HTMLElement>('[data-bell]')?.click(); return }
    if (n.type.startsWith('reminder')) { (document.querySelector('.dock button[data-v=day]') as HTMLElement | null)?.click(); return }
    const pr = n.pr && store.get('org')?.prs.find((p) => p.id === String(n.pr!.id))
    if (pr) openEntity('pr', pr.id); else if (n.url) window.open(n.url, '_blank', 'noopener')
  }
  /** The one useful message for this event, sent on click: tell the author you are on it, or nudge whoever still owes your PR a review. */
  const quick = (n: Note): { label: string; send: () => void } | null => {
    if (n.type === 'teams.msg' && n.ask) return { label: 'Let Cortex handle it', send: () => { dispatchEvent(new CustomEvent('cortex:ask', { detail: n.ask })) } }
    const o = store.get('org'), p = n.pr && o?.prs.find((x) => x.id === String(n.pr!.id)); if (!o || !p) return null
    const au = o.members.find((m) => m.id === p.authorId)?.name, log = (title: string) => (status: 'sent' | 'copied' | 'failed', detail: string) => { record({ kind: 'message', title, detail, targetKind: 'pr', targetId: p.id, status }) }
    if (n.type === 'review.requested' && au && au !== o.me) return { label: `Tell ${au.split(' ')[0]} I will review it`, send: () => teamsSend([{ name: au, text: `${hi(au)}I have seen PR #${p.id} (${p.title.slice(0, 70)}) and will review it.`, done: log(`Told ${au} about the review of #${p.id}`) }]) }
    if (n.type === 'ci.failed' || n.type === 'pr.vote' || n.type === 'reviewer.added') { const l = (p.votes ?? []).filter((v) => v.vote === 0 && !v.name.includes('[') && v.name !== o.me && (n.type !== 'reviewer.added' || n.title.startsWith(v.name + ' '))); if (n.type !== 'ci.failed' && l.length) return { label: l.length === 1 ? `Nudge ${l[0]!.name.split(' ')[0]}` : `Nudge ${l.length} pending reviewers`, send: () => teamsSend(l.map((v) => ({ name: v.name, text: nudgeText(p, v.name), done: log(`Nudged ${v.name} on #${p.id}`) }))) } }
    return null
  }
  const badge = () => { const c = unread(openPrs()); document.querySelectorAll<HTMLElement>('[data-bell] .nbadge').forEach((b) => { b.textContent = c > 99 ? '99+' : String(c); b.hidden = !c }) }
  const draw = () => {
    badge(); if (panel.hidden) return
    const p = prefs(), list = groups(openPrs()).filter((g) => !filter || [g.top, ...g.older].some((n) => KIND_OF(n.type) === filter)), dk = desktopState()
    const line = (n: Note, cls = '') => `<li class="${n.tone} ${cls}" data-id="${esc(n.id)}" tabindex="0" role="button"><i>${li(ICON[n.type] ?? 'bell', 18)}</i><div><b>${esc(n.title)}</b><span>${esc(n.body)}</span>${cls !== 'nold' && quick(n) ? `<button class="mini tsqn" data-quick="${esc(n.id)}">${esc(quick(n)!.label)}</button>` : ''}</div><time>${ago(n.at)}</time></li>`
    const item = (g: Group) => line(g.top, g.fresh && g.mine ? 'nnew' : '') + (g.older.length ? expanded.has(g.key) ? g.older.map((n) => line(n, 'nold')).join('') + `<li class="nmore"><button data-grp="${esc(g.key)}">Hide earlier</button></li>` : `<li class="nmore"><button data-grp="${esc(g.key)}">${g.older.length} earlier ${g.top.type.startsWith('teams.') ? 'in this chat' : 'on this PR'}</button></li>` : '')
    const part = (title: string, a: Group[]) => (a.length ? `<li class="nhead">${title}<em>${a.length}</em></li>${a.map(item).join('')}` : '')
    patch(panel, `<header><b>Notifications</b><span class="sp"></span>${undoClear ? '<button data-unclear>Undo clear</button>' : list.length ? '<button data-clear title="Empty this list">Clear</button>' : ''}<button data-readall class="ic" title="Mark all read" aria-label="Mark all read">${li('check-all', 16)}</button><button data-x aria-label="Close">${li('x', 15)}</button></header>
      <div class="nfilter">${['', 'teams', 'review', 'mine', 'lead', 'remind'].map((k) => `<button data-f="${k}" aria-pressed="${filter === k}">${({ '': 'All', teams: 'Teams', review: 'Reviews', mine: 'My PRs', lead: 'Lead review', remind: 'Reminders' } as Record<string, string>)[k]}</button>`).join('')}</div>
      <ul>${part('For you', list.filter((g) => g.mine)) + part('Lead Review runs', list.filter((g) => !g.mine)) || '<li class="nempty">Nothing new. New PRs to review, reviewer changes, Lead Review runs and your task reminders show up here.</li>'}</ul>
      <details class="nset"><summary>What to notify me about</summary>${(Object.keys(KIND_LABEL) as Kind[]).map((k) => `<label><input type="checkbox" data-pref="${k}" ${p[k] ? 'checked' : ''}> ${KIND_LABEL[k]}</label>`).join('')}
        <label><input type="checkbox" data-pref="nudges" ${p.nudges ? 'checked' : ''}> Day nudges (plan, midday check, close day)</label><label><input type="checkbox" data-pref="sound" ${p.sound ? 'checked' : ''}> Chime</label><label><input type="checkbox" data-pref="glow" ${p.glow ? 'checked' : ''}> Glowing screen border</label>
        <label><input type="checkbox" data-pref="desktop" ${p.desktop ? 'checked' : ''}> Desktop alerts</label>${dk === 'default' ? '<button data-allow>Allow desktop alerts</button>' : dk === 'denied' ? '<small>Desktop alerts are blocked in this window’s settings.</small>' : ''}</details>`)
  }
  /** The notch: one pill at the top centre that swells open with the details, holds, then shrinks away. Alerts queue and play one after another. */
  const notch = h('div', 'notch'); notch.setAttribute('role', 'status'); notch.setAttribute('aria-live', 'polite'); app.append(notch)
  const queue: Note[] = []; let showing = false, endGlow: (() => void) | null = null, glowAt = 0, later = 0, hold = 0, hovered = false
  const detail = (n: Note): string => {
    const o = store.get('org'), pr = n.pr && o?.prs.find((p) => p.id === String(n.pr!.id))
    if (n.lines?.length) return `<ul>${n.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
    if (!pr) return ''
    const by = o?.members.find((m) => m.id === pr.authorId)?.name ?? ''
    return `<dl><dt>PR</dt><dd>#${esc(pr.id)} ${esc(pr.title)}</dd><dt>By</dt><dd>${esc(by)} · ${esc(pr.repo)}</dd><dt>Branch</dt><dd>${esc(pr.source ?? '')} → ${esc(pr.target ?? '')}</dd></dl>`
  }
  /** The open height, measured on an invisible copy at full width so long text is never cut. */
  const measure = (): number => {
    const c = notch.cloneNode(true) as HTMLElement; c.className = 'notch measure'; c.removeAttribute('style'); app.append(c); const hgt = Math.ceil(c.getBoundingClientRect().height); c.remove(); return Math.min(hgt + 2, Math.round(innerHeight * 0.6))
  }
  const close = () => { clearTimeout(hold); clearTimeout(glowAt); endGlow?.(); endGlow = null; notch.classList.remove('open'); setTimeout(() => { notch.classList.remove('show'); showing = false; next() }, 520) }
  const arm = (ms: number) => { clearTimeout(hold); hold = window.setTimeout(() => { if (hovered) arm(1500); else close() }, ms) }
  const next = () => {
    if (showing || !queue.length) return; if (isleBusy()) { clearTimeout(later); later = window.setTimeout(next, 1200); return } // you are reading something: it waits, the bell already counts it
    const n = queue.shift()!; showing = true
    notch.className = `notch show ${n.tone}`
    notch.innerHTML = `<div class="nh"><i>${li(ICON[n.type] ?? 'bell', 18)}</i><div class="nt"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></div>${queue.length ? `<em>+${queue.length}</em>` : ''}</div><div class="nd">${detail(n)}${quick(n) ? `<button class="mini tsqn">${esc(quick(n)!.label)}</button>` : ''}</div>`
    notch.style.setProperty('--nh', measure() + 'px'); notch.onclick = (e) => { if ((e.target as HTMLElement).closest('.tsqn')) quick(n)?.send(); else go(n); close() }
    void notch.offsetWidth; setTimeout(() => notch.classList.add('open'), 40); clearTimeout(glowAt); glowAt = window.setTimeout(() => { if (prefs().glow && !notch.classList.contains('isoff')) endGlow = glowBorder(n.tone, { w: notch.offsetWidth, h: notch.offsetHeight }) }, 420) // once the notch has opened, the light runs out of it
    arm(n.tone === 'bad' ? 9000 : 6000)
  }
  notch.onmouseenter = () => { hovered = true }; notch.onmouseleave = () => { hovered = false }
  const toast = (n: Note) => { queue.push(n); if (queue.length > 6) queue.shift(); next() }
  onAlert((n) => { toast(n); if (prefs().sound) void ping(n.tone === 'bad' ? 0.1 : n.tone === 'good' ? 0.9 : 0.5, 0); desktop(n) })
  onNotes(draw)
  // Coming back after being away: the notch sums up what you missed.
  let awayAt = 0
  const away = () => {
    const mins = (Date.now() - awayAt) / 60000; if (!awayAt || mins < 1) return
    const fresh = notes().filter((n) => n.at > awayAt && prefs()[KIND_OF(n.type)] && !n.type.startsWith('reminder.plan') && n.type !== 'lead.started'); awayAt = 0
    if (!fresh.length) return
    const hot = fresh.some((n) => n.tone === 'bad' || n.tone === 'warn')
    toast({ id: 'away' + Date.now(), at: Date.now(), type: 'away', tone: hot ? 'warn' : 'info', title: `While you were away · ${fresh.length} new`, body: fresh[0]!.title + (fresh.length > 1 ? ` and ${fresh.length - 1} more` : ''), lines: fresh.slice(0, 5).map((n) => `${n.title} — ${n.body}`.slice(0, 110)) })
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) awayAt = awayAt || Date.now(); else setTimeout(away, 600) })
  window.addEventListener('blur', () => { awayAt = awayAt || Date.now() }); window.addEventListener('focus', () => setTimeout(away, 600))

  panel.addEventListener('click', (e) => {
    const t = e.target as HTMLElement, b = t.closest<HTMLElement>('button'), li = t.closest<HTMLElement>('li[data-id]')
    if (b) { const d = b.dataset; if ('x' in d) panel.hidden = true; else if ('clear' in d) { undoClear = clearAll(); draw() } else if ('unclear' in d) { undoClear?.(); undoClear = null; draw() } else if (d.quick) { const n = notes().find((x) => x.id === d.quick); if (n) quick(n)?.send() } else if (d.grp) { if (!expanded.delete(d.grp)) expanded.add(d.grp); draw() } else if ('readall' in d) markRead(); else if (d.f !== undefined) { filter = d.f as Kind | ''; draw() } else if ('allow' in d) void askDesktop(); return }
    if (li) { const n = notes().find((x) => x.id === li.dataset.id); if (n) go(n) }
  })
  panel.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.pref) { setPref(t.dataset.pref as never, t.checked); draw() } })
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); panel.hidden = true } else if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).matches('li[data-id]')) { e.preventDefault(); (e.target as HTMLElement).click() } })
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t.closest('[data-bell]')) { panel.hidden = !panel.hidden; if (!panel.hidden) { undoClear = null; draw(); setTimeout(markRead, 1200) } return }
    if (!panel.hidden && !e.composedPath().includes(panel)) panel.hidden = true // composedPath: the button may already be gone after a redraw
  })
  setTimeout(badge, 400); setInterval(badge, 5000)
}
