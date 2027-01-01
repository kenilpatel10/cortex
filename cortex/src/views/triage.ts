import { shows } from '../core/hand'
import { pload } from '../ui/pload'
import { patch } from '../ui/patch'
import { teamsSend } from '../ui/quicksend'
import { record } from '../core/proposals'
import { avatar } from '../ui/avatar'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { safeHtml } from '../ui/safehtml'
import { register } from './registry'
import { detailOf, handoff, isOpen, loadDetail, loadMine, mineLoaded, myItems, myItemsError, natural, onTriage, sprintOf, suggest, suggestionOf, takeWanted } from '../core/triage'
import type { Cand, TItem } from '../core/triage'
import { loadAos, onAos } from '../core/aos'
import { aosAction, aosTag, openAosAdd } from '../ui/aosadd'
import { commentBox, stateTone, ticketBar } from '../ui/ticketbar'

/** Tickets (its id is still triage): the TFS work items assigned to you, newest first, with the full ticket beside the list and a suggested owner for each (module ownership, recent code changes, open PRs, similar earlier tickets). Who has it, its state, priority, sprint and fix version are changed right here (ui/ticketbar.ts). */
type Flt = 'open' | 'prog' | 'all' | 'bug' | 'urgent' | 'move'
type Srt = 'new' | 'pri'
const rel = (iso?: string) => { if (!iso) return ''; const m = Math.max(0, (Date.now() - Date.parse(iso)) / 6e4); return m < 60 ? Math.max(1, Math.round(m)) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : m < 43200 ? Math.round(m / 1440) + 'd ago' : m < 525600 ? Math.round(m / 43200) + ' mo ago' : (m / 525600).toFixed(1) + ' y ago' }
const full = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
register({
  id: 'triage', name: 'Tickets', icon: 'inbox', particleShape: 'board', minGPU: 0, supportsMobile: true, roles: ['admin', 'lead'],
  mount({ root }) {
    const el = h('div', 'tg'); root.appendChild(el)
    let sprint = '', fixv = '', flt: Flt = 'open', srt: Srt = (localStorage.getItem('cortex.tg.sort') as Srt) || 'new', sel = '', gone = false, more = false, stay: TItem | null = null
    const queued = new Set<string>(), me = () => store.get('org')?.me
    // What a suggestion is worked out from: the people and their open pull requests. The org is published again on every sync and every terminal change,
    // and only a change in these is a reason to ask git and TFS about every ticket again.
    const basis = () => { const o = store.get('org'); return o ? o.members.map((m) => m.id).join(',') + '|' + o.prs.map((p) => `${p.id}:${p.authorId}:${p.status}:${p.title}`).join(',') : '' }
    let based = basis(), pumping = false, again = false
    /** One run at a time, two requests wide. A call while it runs asks for one more pass when it ends. */
    const pump = async () => {
      if (pumping) { again = true; return } pumping = true
      try {
        do {
          again = false; const list = myItems().filter((x) => !queued.has(x.id)); for (const x of list) queued.add(x.id)
          let i = 0; const worker = async () => { while (i < list.length && !gone) await suggest(list[i++]!).catch(() => undefined) }
          await Promise.all([worker(), worker()])
        } while (again && !gone)
      } finally { pumping = false }
    }
    const me1 = () => store.get('org')?.me ?? ''
    const elsewhere = (x: TItem) => { const s = suggestionOf(x.id), t = s?.cands[0]; return !!t && t.memberId !== me() && s!.confidence === 'high' }
    const visible = (): TItem[] => {
      const all = myItems().filter((x) => (!sprint || sprintOf(x) === sprint) && (!fixv || (fixv === '-' ? !x.fixVersion : x.fixVersion === fixv))), f = all.filter((x) => flt === 'all' || (flt === 'open' && isOpen(x)) || (flt === 'prog' && !isOpen(x)) || (flt === 'bug' && /bug/i.test(x.type)) || (flt === 'urgent' && (x.priority ?? 9) <= 2) || (flt === 'move' && elsewhere(x)))
      return f.sort(srt === 'new' ? (a, b) => Date.parse(b.created ?? '0') - Date.parse(a.created ?? '0') : (a, b) => (a.priority ?? 9) - (b.priority ?? 9) || Date.parse(b.created ?? '0') - Date.parse(a.created ?? '0'))
    }
    const row = (x: TItem) => {
      const s = suggestionOf(x.id), t = s?.cands[0], el2 = elsewhere(x)
      return `<button class="tgr p${x.priority ?? 0} ${x.id === sel ? 'on' : ''}" data-sel="${esc(x.id)}"><span class="d"></span><div><b>${esc(x.title)}</b><small><span class="id">#${esc(x.id)}</span><span class="ty ${/bug/i.test(x.type) ? 'bug' : ''}">${esc(x.type)}</span><span class="tst ${stateTone(x.state)}">${esc(x.state)}</span><span title="${esc(full(x.created))}">opened ${rel(x.created)}</span>${x.fixVersion ? `<span class="fv">${esc(x.fixVersion)}</span>` : ''}${aosTag(x.id)}</small></div>${el2 && t ? `<i class="sg" title="Suggested: ${esc(t.name)}">${avatar(t.name, 22)}</i>` : ''}</button>`
    }
    /** The list in two groups, so it reads like a queue: what has not been started, then what is under way. */
    const grouped = (list: TItem[]): string => {
      if (!list.length) return '<p class="tgn">Nothing here.</p>'
      const gp = (t: string, ic: string, a: TItem[]) => (a.length ? `<h5 class="tgg">${li(ic, 13)}${t}<span>${a.length}</span></h5>${a.map(row).join('')}` : '')
      const open = list.filter(isOpen)
      return gp('Not started', 'clock', open) + gp('In progress', 'play-circle', list.filter((x) => !isOpen(x)))
    }
    const suggestion = (x: TItem) => {
      const s = suggestionOf(x.id), top = s?.cands[0], mine = top?.memberId === me()
      if (!s) return '<div class="tgs"><small>Checking who fits…</small></div>'
      if (!top) return '<div class="tgs"><small>No clear owner: no module match or history. Keep it or pick by hand.</small></div>'
      const cand = (c: Cand, i: number) => `<li class="${i === 0 ? 'top' : ''}">${avatar(c.name, 30)}<div><b>${esc(c.name)}${c.memberId === me() ? ' (you)' : ''}</b><ul>${c.reasons.filter((r) => r.pts > 0).slice(0, i === 0 ? 4 : 2).map((r) => `<li>${esc(r.text)}</li>`).join('')}${c.reasons.filter((r) => r.pts < 0).map((r) => `<li class="neg">${esc(r.text)}</li>`).join('')}</ul></div></li>`
      return `<div class="tgs ${s.confidence}"><div class="tgh"><span>${mine ? 'You are the best fit — keep it' : (s.confidence === 'low' ? 'Weak signal: ' : 'Suggested owner: ') + '<b>' + esc(top.name) + '</b>'}</span><em>${s.confidence} confidence${s.done ? '' : ' · still checking'}</em></div><ul class="tgc">${s.cands.slice(0, more ? 3 : 1).map(cand).join('')}</ul><div class="tga">${!mine && top.name !== x.assignee ? `<button class="give" data-tkgive="${esc(x.id + '|' + top.name)}">${li('user-plus', 14)} Assign to ${esc(top.name.split(' ')[0] ?? top.name)}</button><button data-draft="${esc(x.id)}">${li('message', 14)} Ask first</button>` : ''}${s.cands.length > 1 ? `<button data-more>${more ? 'Fewer' : 'Other candidates'}</button>` : ''}</div></div>`
    }
    const detail = (x?: TItem) => {
      if (!x) return '<div class="tgp"><p class="tgn">Pick a ticket to read it here.</p></div>'
      const d = detailOf(x.id), it = d && d !== 'err' ? d.item : undefined, o = store.get('org')
      const SI: Record<string, string> = { Description: 'list', 'Steps to reproduce': 'play', 'Acceptance criteria': 'check-circle', 'System info': 'term' }
      const sec = (t: string, html: string) => (html.trim() ? `<section><h4>${li(SI[t] ?? 'dot', 13)}${t}</h4><div class="rt">${safeHtml(html)}</div></section>` : '')
      // what people wrote belongs with the text; who moved it and when stands at the side
      const all = d && d !== 'err' ? d.history.slice().reverse() : [], talk = all.filter((hh) => !hh.state && !hh.assign).slice(0, 20).map((hh) => `<li>${avatar(hh.by || '?', 28)}<div><b>${esc(hh.by)}</b><small title="${esc(full(hh.at))}">${rel(hh.at)}</small><div class="rt">${safeHtml(hh.html ?? '')}</div></div></li>`)
      const hist = all.length ? all.filter((hh) => hh.state || hh.assign).slice(0, 14).map((hh) => `<li><b>${esc(hh.by)}</b> <small title="${esc(full(hh.at))}">${rel(hh.at)}</small>${hh.state ? `<span>moved ${esc(hh.state[0] ?? 'new')} → <b>${esc(hh.state[1])}</b></span>` : hh.assign ? `<span>assigned ${esc(hh.assign[0] || 'nobody')} → <b>${esc(hh.assign[1])}</b></span>` : `<div class="rt">${safeHtml(hh.html ?? '')}</div>`}</li>`).join('') : ''
      return `<div class="tgp"><header><span class="id">#${esc(x.id)}</span><span class="ty ${/bug/i.test(x.type) ? 'bug' : ''}">${esc(x.type)}</span>${x === stay ? '<span class="away2">No longer assigned to you</span>' : ''}${it?.severity ? `<span>${esc(it.severity.replace(/^\d\s*-\s*/, ''))}</span>` : ''}<span class="sp"></span>${aosAction(x.id)}${o?.tfsBase ? `<a class="ic" href="${esc(o.tfsBase + x.id)}" target="_blank" rel="noopener" title="Open in TFS" aria-label="Open in TFS">${li('external', 16)}</a>` : ''}</header>
        <h2>${esc(x.title)}</h2>
        ${ticketBar({ ...x, assignee: it ? it.assignee : x.assignee || (x === stay ? '' : me1()), state: it?.state ?? x.state, priority: it?.priority ?? x.priority, iteration: it?.iteration ?? x.iteration, fixVersion: it?.fixVersion ?? x.fixVersion })}
        <div class="tgb"><div class="tgside"><h4 class="tgh4">${li('calendar', 13)}Details</h4><dl class="tgk"><dt>Opened</dt><dd title="${esc(full(x.created))}">${rel(x.created)}<small>${esc(full(x.created))}${it?.createdBy ? ' · by ' + esc(it.createdBy) : ''}</small></dd><dt>Updated</dt><dd title="${esc(full(x.changed))}">${rel(x.changed)}</dd>${x.area ? `<dt>Area</dt><dd>${esc(x.area.split('\\').pop() ?? '')}</dd>` : ''}${x.tags ? `<dt>Tags</dt><dd>${esc(x.tags)}</dd>` : ''}</dl>
        ${suggestion(x)}
        ${hist ? `<section><h4>${li('activity', 13)}Activity</h4><ul class="tgact">${hist}</ul></section>` : ''}</div>
        <div class="tgmain">${d === undefined ? pload('Reading the ticket…', 'md', { fill: true }) : d === 'err' ? '<p class="tgn">Could not read this ticket from TFS.</p>' : (sec('Description', it!.description) + sec('Steps to reproduce', it!.repro) + sec('Acceptance criteria', it!.accept) + sec('System info', it!.sysinfo)) || '<p class="tgn">This ticket has no description.</p>'}<section><h4>${li('message', 13)}Comments${talk.length ? ` (${talk.length})` : ''}</h4>${commentBox(x.id)}${talk.length ? `<ul class="tktalk">${talk.join('')}</ul>` : ''}</section></div></div></div>`
    }
    const noSeen = shows(() => (sel ? { k: 'ticket', id: sel, name: myItems().find((x) => x.id === sel)?.title } : null))
    const draw = () => {
      const items = myItems(), err = myItemsError()
      if (!items.length) { patch(el, `<header class="tgtop"><h2>Tickets</h2></header><p class="tgn">${esc(err ?? (mineLoaded() ? 'Nothing is assigned to you in TFS right now.' : 'Loading your work items from TFS…'))}</p>`); return }
      const wanted = takeWanted(); if (wanted && items.some((x) => x.id === wanted)) { sel = wanted; flt = 'all'; sprint = ''; fixv = ''; void loadDetail(wanted) }
      // a ticket you have just given away stays open beside the list, so you can read what happened and undo it
      const here = items.find((x) => x.id === sel); if (here) stay = { ...here }; else if (stay?.id !== sel) stay = null
      const list = visible(); if (!sel || (!here && !stay)) sel = list[0]?.id ?? ''
      const count = (arr: string[]) => { const m = new Map<string, number>(); for (const v of arr) m.set(v, (m.get(v) ?? 0) + 1); return m }
      const sprints = count(items.map(sprintOf).filter(Boolean)), fixes = count(items.map((x) => x.fixVersion || '-'))
      const sel2 = (id: string, all: string, m: Map<string, number>, cur: string) => `<select data-sel2="${id}" aria-label="${all}"><option value="">${all}</option>${[...m.keys()].sort(natural).map((k) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${k === '-' ? 'No fix version' : esc(k)} (${m.get(k)})</option>`).join('')}</select>`
      const cnt = (f: Flt) => { const k = flt; flt = f; const n = visible().length; flt = k; return n }
      const keepL = el.querySelector('.tgl')?.scrollTop ?? 0, keepP = el.querySelector('.tgp')?.scrollTop ?? 0
      patch(el, `<header class="tgtop"><h2>Tickets</h2><small>${items.length} assigned to you · ${cnt('open')} not started</small><span class="sp"></span>${sel2('sprint', 'All sprints', sprints, sprint)}${sel2('fixv', 'All fix versions', fixes, fixv)}<button data-sort class="chip" title="Sort order">${srt === 'new' ? 'Newest first' : 'By priority'}</button><button data-refresh class="ic" aria-label="Refresh" title="Refresh">${li('refresh', 16)}</button></header>
        <div class="tgf">${([[['open', 'Open', 'clock'], ['prog', 'In progress', 'play-circle'], ['all', 'All', 'items']], [['bug', 'Bugs', 'alert'], ['urgent', 'P1–P2', 'zap'], ['move', 'Better elsewhere', 'user']]] as [Flt, string, string][][]).map((g, gi) => `<div class="tgfg" role="group" aria-label="${gi ? 'Focus' : 'Show'}"><small>${gi ? 'Focus' : 'Show'}</small>${g.map(([k, l, ic]) => `<button data-f="${k}" aria-pressed="${flt === k}">${li(ic, 13)}${l}<em>${cnt(k)}</em></button>`).join('')}</div>`).join('')}</div>
        <div class="tgw"><div class="tgl">${grouped(list)}</div>${detail(items.find((x) => x.id === sel) ?? (stay?.id === sel ? stay : undefined))}</div>`)
      const L = el.querySelector('.tgl'), P = el.querySelector('.tgp'); if (L) L.scrollTop = keepL; if (P) P.scrollTop = keepP
    }
    const pick = (id: string) => { sel = id; more = false; draw(); void loadDetail(id); el.querySelector('.tgp')?.scrollTo(0, 0) }
    el.addEventListener('change', (e) => { const t = e.target as HTMLSelectElement; if (t.dataset.sel2 === 'sprint') sprint = t.value; else if (t.dataset.sel2 === 'fixv') fixv = t.value; else return; sel = ''; draw(); if (sel) void loadDetail(sel) })
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; const d = b.dataset, o = store.get('org')
      if (d.aosadd) { const x = myItems().find((i) => i.id === d.aosadd); if (x) void openAosAdd(x.id, x.title, x.type, b); return }
      if (d.sel) pick(d.sel); else if (d.f) { flt = d.f as Flt; sel = ''; draw(); if (sel) void loadDetail(sel) }
      else if ('sort' in d) { srt = srt === 'new' ? 'pri' : 'new'; try { localStorage.setItem('cortex.tg.sort', srt) } catch { /* ignore */ } draw() }
      else if ('refresh' in d) { queued.clear(); void loadMine(true).then(() => pump()) }
      else if ('more' in d) { more = !more; draw() }
      else if (d.draft) { const x = myItems().find((i) => i.id === d.draft), c = suggestionOf(d.draft)?.cands[0]; if (x && c) teamsSend([{ name: c.name, text: handoff(x, c, o?.tfsBase), done: (status, detail) => { record({ kind: 'message', title: `Asked ${c.name} to take ${x.id}`, detail, targetKind: 'item', targetId: x.id, subjectId: c.memberId, status }) } }]) }
    })
    const keys = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return
      const l = visible(), i = l.findIndex((x) => x.id === sel)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const n = l[Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) { e.preventDefault(); pick(n.id); el.querySelector('.tgr.on')?.scrollIntoView({ block: 'nearest' }) } }
      else if ((e.key === 'o' || e.key === 'O') && sel && store.get('org')?.tfsBase) window.open(store.get('org')!.tfsBase! + sel, '_blank', 'noopener')
    }
    const onTk = () => { if (!gone) draw() }; addEventListener('cortex:ticket', onTk)
    addEventListener('keydown', keys)
    const off = onTriage(() => { if (!gone) draw() }), offS = store.on('org', () => { const b = basis(); if (b !== based) { based = b; queued.clear() } void pump() })
    const offA = onAos(() => { if (!gone) draw() }); void loadAos(); const aosT = window.setInterval(() => void loadAos(), 60000)
    draw(); void loadMine().then(() => { draw(); if (sel) void loadDetail(sel); void pump() })
    return { unmount() { noSeen(); gone = true; removeEventListener('keydown', keys); removeEventListener('cortex:ticket', onTk); off(); offS?.(); offA(); clearInterval(aosT); el.remove() } }
  },
})
