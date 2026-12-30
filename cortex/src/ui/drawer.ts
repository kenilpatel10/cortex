import { patch } from './patch'
import { ymd } from '../core/dayapi'
import { avatar } from './avatar'
import { owedPRs } from '../core/intel'
import { store } from '../core/store'
import { li } from './lucide'
import { mountCadCard, mountTeamDay } from './cadcard'
import { esc, h } from './dom'
import { aosSlot, fillAos, openAosAdd } from './aosadd'
import { fillReview, reviewSlot } from './review'
import { myItems, openTicket } from '../core/triage'
import { agents, copy, focusTerminal, nudgeText, openUrl, reviewPrompt, sendToTerminal, spawnAgent } from '../core/actions'
import { presenceText } from '../core/metrics'
import { hi, teamsSend } from './quicksend'
import { entityBrief, type Kind } from '../core/intel'
import { applyItemPatch, canApply, itemChangeText, record, STATES } from '../core/proposals'
import type { Member, OrgSnapshot, PullRequest, Team, Terminal, WorkItem } from '../core/models'

export type EntityKind = Kind
let el: HTMLElement | null = null, cur: { kind: EntityKind; id: string } | null = null

export function mountDrawer(parent: HTMLElement) {
  el = h('aside', 'drawer glass'); el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Details'); parent.appendChild(el)
  el.addEventListener('click', onClick)
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur) closeDrawer() })
  addEventListener('cortex:review-open', () => closeDrawer()) // the same pull request opens on the Reviews screen, with room for the diff
  store.on('org', () => { if (cur && !composing) render() })
  // a link can open one pull request: /?pr=1649 (the first time it is in the list)
  { const u = new URLSearchParams(location.search), q = u.get('view') === 'reviews' ? null : u.get('pr'); if (q && /^\d{1,9}$/.test(q)) { const off = store.on('org', (o) => { if (o?.prs.some((x) => x.id === q)) { off?.(); openEntity('pr', q) } }) } }
}
export function openEntity(kind: EntityKind, id: string, then?: 'review') {
  if (kind === 'item' && !store.get('org')?.items.some((i) => i.id === id) && myItems().some((i) => i.id === id)) return openTicket(id) // assigned to you in TFS but with no PR yet: it lives in Triage
  cur = { kind, id }; composing = false; render(); el!.hidden = false; requestAnimationFrame(() => { if (cur) el!.classList.add('open') })
  if (then === 'review') el!.querySelector<HTMLElement>('[data-review]')?.click()
}
export function closeDrawer() { cur = null; composing = false; el?.classList.remove('open'); setTimeout(() => { if (!cur && el) el.hidden = true }, 350) }
let composing = false

const chip = (t: string, c = '') => `<span class="chip ${c}">${esc(t)}</span>`
const link = (label: string, icon: string, url?: string, off?: string) => url ? `<a class="lnk" href="${esc(url)}" target="_blank" rel="noopener">${li(icon, 14)}<span>${esc(label)}</span>${li('external', 12, 'li ext')}</a>` : `<span class="lnk off" title="${esc(off ?? 'Not available')}">${li(icon, 14)}<span>${esc(label)}</span></span>`
const voteTxt = (v: number) => (v >= 10 ? 'approved' : v >= 5 ? 'approved with suggestions' : v === 0 ? 'no vote' : v <= -10 ? 'rejected' : 'waiting for author')
const voteCls = (v: number) => (v >= 5 ? 'ok' : v < 0 ? 'bad' : 'mute')
const VERDICT: Record<string, string> = { APPROVE: 'Approved', APPROVE_WITH_COMMENTS: 'Approved w/ comments', WAIT_FOR_AUTHOR: 'Waiting for author', CHANGES_REQUESTED: 'Changes requested', REJECT: 'Rejected' }
const verdictCls = (v?: string) => (v === 'APPROVE' ? 'ok' : v && /CHANGE|REJECT/.test(v) ? 'bad' : 'warn')
/** A chip summarising this PR's AI review (running / verdict + finding count). */
const reviewChip = (r?: PullRequest['review']): string => {
  if (!r) return ''
  if (r.active) return chip('AI review running…', 'acc')
  if (!r.last) return ''
  const c = r.last.counts, n = c ? c.BLOCKER + c.MAJOR + c.MINOR : 0
  return chip(`AI: ${VERDICT[r.last.verdict ?? ''] ?? r.last.verdict ?? 'reviewed'}${n ? ` · ${n} finding${n === 1 ? '' : 's'}` : ''}`, verdictCls(r.last.verdict))
}
/** A short inline marker for list rows. */
const reviewMark = (r?: PullRequest['review']): string => !r ? '' : r.active ? ' · <em class="acc">AI reviewing…</em>' : r.last ? ` · <em class="${verdictCls(r.last.verdict)}">AI ${esc((VERDICT[r.last.verdict ?? ''] ?? r.last.verdict ?? 'done').toLowerCase())}</em>` : ''

function links(o: OrgSnapshot, p?: PullRequest, itemId?: string): string {
  const hubBase = o.hubUp ? o.hubUrl?.replace(/\/$/, '') : undefined
  const hub = p?.rid && hubBase ? `${hubBase}/pr/${encodeURIComponent(p.rid)}/${p.id}` : undefined
  const reviewUrl = hub && p?.review && (p.review.active || p.review.last) ? hub + '?tab=review' : undefined
  return `<div class="links">${p ? link('Azure PR', 'pr', p.url) + (o.sources && !o.sources.some((x) => x.id === 'hub') ? '' : link(reviewUrl ? 'Open review' : 'Review Hub', 'search-check', reviewUrl ?? hub, o.hubUp ? 'No hub id for this PR' : 'Review Hub not reachable')) : ''}${itemId ? link('TFS ' + itemId, 'items', o.tfsBase ? o.tfsBase + itemId : undefined, 'TFS address unknown') : ''}${link('Agentic-OS', 'zap', o.aosUrl ? o.aosUrl + '/squad' : undefined)}</div>`
}

const glance = (o: OrgSnapshot, k: EntityKind, id: string) => `<dl class="kv glance">${entityBrief(o, k, id).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`
/** Who "Ask…" goes to for the open entity. */
function askTarget(o: OrgSnapshot): Member | undefined {
  if (!cur) return
  if (cur.kind === 'member') return o.members.find((m) => m.id === cur!.id)
  if (cur.kind === 'pr') { const p = o.prs.find((x) => x.id === cur!.id); return p && o.members.find((m) => m.id === p.authorId) }
  if (cur.kind === 'item') { const it = o.items.find((x) => x.id === cur!.id); return it?.assigneeId ? o.members.find((m) => m.id === it.assigneeId) : undefined }
  if (cur.kind === 'team') return o.members.find((m) => m.id === o.teams.find((t) => t.id === cur!.id)?.leadId)
}
const askBtn = (o: OrgSnapshot) => { const t = askTarget(o); return t && t.name !== o.me ? `<button class="act" data-ask>Ask ${esc(t.name.split(' ')[0] ?? t.name)} for a status…</button>` : '' }

/** What the author still has to fix, from the PR's own facts. */
const fixes = (p: PullRequest): string[] => [p.ci === 'fail' ? 'the build is failing' : '', p.conflicts ? `there ${p.conflicts === 1 ? 'is 1 conflict' : `are ${p.conflicts} conflicts`}` : '', p.threadsActive ? `${p.threadsActive} comment${p.threadsActive === 1 ? ' is' : 's are'} still open` : ''].filter(Boolean)

function prView(o: OrgSnapshot, p: PullRequest): string {
  const au = o.members.find((m) => m.id === p.authorId)?.name ?? '?', pend = (p.votes ?? []).filter((v) => v.vote === 0 && !v.name.includes('[') && v.name !== o.me)
  const chips = [chip(p.status === 'healthy' ? 'Approved' : p.status === 'blocked' ? 'Blocked' : 'In review', p.status === 'healthy' ? 'ok' : p.status === 'blocked' ? 'bad' : 'warn'),
    reviewChip(p.review),
    p.ci !== 'none' ? chip('CI ' + p.ci, p.ci === 'fail' ? 'bad' : p.ci === 'pass' ? 'ok' : '') : '', p.conflicts ? chip(p.conflicts + ' conflicts', 'bad') : '', p.blockReason?.includes('rejected') ? chip(p.blockReason.match(/rejected by [^,]+/)![0], 'bad') : '', p.threadsActive ? chip(p.threadsActive + ' open threads', 'warn') : '', p.needsMe ? chip('Needs you', 'acc') : ''].join('')
  return `<h2>#${esc(p.id)} ${esc(p.title)}</h2><div class="chips">${chips}</div>
  ${glance(o, 'pr', p.id)}<dl class="kv"><dt>Author</dt><dd>${esc(au)}</dd><dt>Repo</dt><dd>${esc(p.repo)}</dd><dt>Branch</dt><dd>${esc(p.source ?? '—')} → ${esc(p.target ?? '—')}</dd><dt>Open for</dt><dd>${p.ageDays} d</dd>${p.files ? `<dt>Size</dt><dd>${p.files} files${p.add != null ? ` · +${p.add} −${p.del}` : ''}${p.behind ? ` · ${p.behind} behind` : ''}</dd>` : ''}</dl>
  <h3>Reviewers</h3><ul class="rv">${(p.votes ?? []).filter((v) => !v.name.includes('[')).map((v) => `<li><span class="dot ${voteCls(v.vote)}"></span>${esc(v.name)}${v.required ? ' <small>required</small>' : ''}<em class="${voteCls(v.vote)}">${voteTxt(v.vote)}</em>${v.vote === 0 && v.name !== o.me ? `<button class="mini" data-nudge="${esc(v.name)}" title="Send a polite nudge on Teams">Nudge</button>` : ''}</li>`).join('') || '<li class="none">No reviewers</li>'}</ul>
  ${links(o, p, p.workItemId)}
  ${p.rid ? reviewSlot(p.id) : ''}
  ${au !== '?' ? `<h3>${esc(au.split(' ')[0] ?? au)}'s day · Cadence</h3><div class="cadhost" data-cad="${esc(au)}"></div>` : ''}
  <div class="acts"><button class="act pri" data-review ${p.repoPath ? '' : 'disabled title="This repo is not checked out locally"'}>Ask Claude to review…</button><button class="act" data-reqrev>Request a review…</button>${askBtn(o)}${pend.length ? `<button class="act" data-nudgeall>Nudge all ${pend.length} pending</button>` : ''}${au !== '?' && au !== o.me && fixes(p).length ? `<button class="act" data-nudgeau>Tell ${esc(au.split(' ')[0] ?? au)} what to fix</button>` : ''}</div><div class="composer" hidden></div>`
}

function memberView(o: OrgSnapshot, m: Member): string {
  const mine = o.prs.filter((p) => p.authorId === m.id), waiting = owedPRs(o, m)
  const row = (p: PullRequest) => `<li><button data-open="pr:${p.id}"><code>#${esc(p.id)}</code> ${esc(p.title)}<small>${p.ageDays}d · ${p.status}${p.ci === 'fail' ? ' · CI failed' : ''}${reviewMark(p.review)}</small></button></li>`
  const lv = (o.leaves ?? []).find((l) => l.memberId === m.id && l.to >= ymd(new Date())), lvTxt = lv ? `<p class="mlv">${lv.from <= ymd(new Date()) ? 'On' : 'Upcoming'} ${esc(lv.type.toLowerCase())} · ${esc(new Date(lv.from + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' }))}${lv.to !== lv.from ? ' – ' + esc(new Date(lv.to + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' })) : ''}</p>` : ''
  return `<div class="mhead">${avatar(m.name, 52, m.presence)}<div><h2>${esc(m.name)}${m.name === o.me ? ' <small>(you)</small>' : ''}</h2>${lvTxt}</div></div><div class="acts" style="margin:0 0 8px"><button class="act pri" data-ws="${esc(m.id)}">Open workspace</button></div><div class="chips">${chip(o.teams.find((t) => t.id === m.teamId)?.name ?? '')}${chip(presenceText(o, m.presence), m.presence === 'online' ? 'ok' : '')}</div>${glance(o, 'member', m.id)}<div class="acts" style="margin:0 0 6px">${askBtn(o)}</div><div class="composer" hidden></div>
  <div class="cadhost" data-cad="${esc(m.name)}"></div>
  <h3>Their open PRs (${mine.length})</h3><ul class="plist">${mine.map(row).join('') || '<li class="none">None</li>'}</ul>
  <h3>Waiting on their review (${waiting.length})</h3><ul class="plist">${waiting.map(row).join('') || '<li class="none">Nothing</li>'}</ul>`
}

function teamView(o: OrgSnapshot, t: Team): string {
  const ms = o.members.filter((m) => m.teamId === t.id), ids = new Set(ms.map((m) => m.id)), prs = o.prs.filter((p) => ids.has(p.authorId)).sort((a, b) => (a.status === 'blocked' ? -1 : 0) - (b.status === 'blocked' ? -1 : 0) || b.ageDays - a.ageDays)
  return `<h2><span class="sw" style="background:${esc(t.accent)}"></span>${esc(t.name)}</h2>${glance(o, 'team', t.id)}<div class="acts" style="margin:0 0 6px">${askBtn(o)}</div><div class="composer" hidden></div>
  <h3>People (${ms.length})</h3><ul class="plist">${ms.map((m) => `<li><button data-open="member:${esc(m.id)}"><span class="dot ${m.presence === 'online' ? 'ok' : 'mute'}"></span>${esc(m.name)}<small>${m.id === t.leadId ? 'lead · ' : ''}${presenceText(o, m.presence)}</small></button></li>`).join('')}</ul>
  <h3>Today · Cadence</h3><div class="cadhost-team" data-cadteam="${esc(ms.map((m) => m.name).join('|'))}"></div>
  <h3>Pull requests (${prs.length})</h3><ul class="plist">${prs.slice(0, 12).map((p) => `<li><button data-open="pr:${esc(p.id)}"><code>#${esc(p.id)}</code> ${esc(p.title)}<small>${p.ageDays}d · ${p.status}${p.ci === 'fail' ? ' · CI failed' : ''}${reviewMark(p.review)}</small></button></li>`).join('') || '<li class="none">None</li>'}</ul>`
}

function termView(o: OrgSnapshot, t: Terminal): string {
  return `<h2>${esc(t.name ?? t.id)}</h2><div class="chips">${chip(t.state, t.state === 'working' ? 'acc' : t.state === 'failed' ? 'bad' : t.state === 'waiting' ? 'warn' : '')}${chip(t.agent ?? 'claude')}</div>
  <dl class="kv"><dt>Repo</dt><dd>${esc(t.repo)}</dd>${t.workItemId ? `<dt>Work item</dt><dd>${esc(t.workItemId)}</dd>` : ''}</dl>${links(o, undefined, t.workItemId)}
  <div class="acts"><button class="act pri" data-focus>Focus this terminal</button><button class="act" data-send>Send a message…</button></div><div class="composer" hidden></div>`
}

function itemView(o: OrgSnapshot, it: WorkItem): string {
  const prs = o.prs.filter((p) => p.workItemId === it.id), ts = o.terminals.filter((t) => t.workItemId === it.id), asg = o.members.find((m) => m.id === it.assigneeId)?.name
  return `<h2>${esc(it.id)} ${esc(it.title)}</h2><div class="chips">${chip(it.state === '—' ? 'State needs TFS token' : it.state)}</div>${links(o, undefined, it.id)}
  ${glance(o, 'item', it.id)}<div class="acts"><button class="act pri" data-itemchg>Propose a change…</button>${askBtn(o)}${aosSlot(it.id)}</div><div class="composer" hidden></div>
  ${asg ? `<h3>${esc(asg.split(' ')[0] ?? asg)}'s day · Cadence</h3><div class="cadhost" data-cad="${esc(asg)}"></div>` : ''}
  <h3>Pull requests (${prs.length})</h3><ul class="plist">${prs.map((p) => `<li><button data-open="pr:${p.id}"><code>#${esc(p.id)}</code> ${esc(p.title)}${p.review ? `<small>${reviewMark(p.review).replace(/^ · /, '')}</small>` : ''}</button></li>`).join('') || '<li class="none">None</li>'}</ul>
  <h3>Terminals (${ts.length})</h3><ul class="plist">${ts.map((t) => `<li><button data-open="terminal:${esc(t.id)}">${esc(t.name ?? t.id)}<small>${t.state}</small></button></li>`).join('') || '<li class="none">None</li>'}</ul>`
}

let shown = ''
function render() {
  const o = store.get('org'); if (!o || !cur || !el) return
  let body = '<p class="none">Not found (it may have closed).</p>'
  if (cur.kind === 'pr') { const p = o.prs.find((x) => x.id === cur!.id); if (p) body = prView(o, p) }
  else if (cur.kind === 'member') { const m = o.members.find((x) => x.id === cur!.id); if (m) body = memberView(o, m) }
  else if (cur.kind === 'team') { const t = o.teams.find((x) => x.id === cur!.id); if (t) body = teamView(o, t) }
  else if (cur.kind === 'terminal') { const t = o.terminals.find((x) => x.id === cur!.id); if (t) body = termView(o, t) }
  else { const it = o.items.find((x) => x.id === cur!.id); if (it) body = itemView(o, it) }
  const html = `<button class="x" data-close aria-label="Close">${li('x', 16)}</button>${body}<div class="toast" role="status"></div>`, key = cur.kind + ':' + cur.id
  if (key !== shown || el.hidden) { shown = key; el.replaceChildren(); el.scrollTop = 0 }
  patch(el, html); fillAos(el); fillReview(el)
  el.querySelectorAll<HTMLElement>('[data-cad]').forEach((h) => { if (!h.firstChild) mountCadCard(h, h.dataset.cad!) })
  el.querySelectorAll<HTMLElement>('[data-cadteam]').forEach((h) => { if (!h.firstChild) mountTeamDay(h, h.dataset.cadteam!.split('|').filter(Boolean)) })
}

const toast = (m: string, bad = false) => { const t = el?.querySelector<HTMLElement>('.toast'); if (!t) return; t.textContent = m; t.className = 'toast show' + (bad ? ' bad' : ''); setTimeout(() => t.classList.remove('show'), 3500) }

/** Propose first: show exactly what will be sent, then wait for a click on Run. */
async function compose(kind: 'review' | 'send' | 'reqrev' | 'item' | 'ask') {
  const o = store.get('org'); if (!o || !cur) return
  // onchange, not a listener: the same box is used for every form, and a listener of an earlier form would still run on this one
  const box = el!.querySelector<HTMLElement>('.composer')!; composing = true; box.onchange = null
  if (kind === 'review') {
    const p = o.prs.find((x) => x.id === cur!.id)!, ag = await agents(), pref = ag.includes('claude') ? 'claude' : ag[0] ?? ''
    box.innerHTML = `<label>Agent <select data-agent>${ag.map((a) => `<option ${a === pref ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label><label>Prompt (edit freely)<textarea data-text rows="6">${esc(reviewPrompt(p))}</textarea></label><p class="note">Opens a new Claude terminal in ${esc(p.repoPath ?? '')}. Nothing is posted to the PR.</p><div class="acts"><button class="act pri" data-run="review">Run</button><button class="act" data-cancel>Cancel</button></div>`
  } else if (kind === 'reqrev') {
    const p = o.prs.find((x) => x.id === cur!.id)!, have = new Set([p.authorId, ...(p.votes ?? []).map((v) => o.members.find((m) => m.name === v.name)?.id ?? '')])
    const cand = o.members.filter((m) => !have.has(m.id)).sort((a, b) => a.loadH - b.loadH)
    const msg = (n: string) => `Hi ${n.split(' ')[0]}, could you review PR #${p.id} (${p.title.slice(0, 70)})? It touches ${p.files || 'a few'} files.${p.url ? ' ' + p.url : ''} Thanks!`
    box.innerHTML = `<label>Ask<select data-who>${cand.map((m) => `<option value="${esc(m.name)}">${esc(m.name)}${m.presence !== 'online' ? ' (' + presenceText(o, m.presence) + ')' : ''}</option>`).join('')}</select></label><label>Message (edit freely)<textarea data-text rows="4">${esc(cand[0] ? msg(cand[0].name) : '')}</textarea></label><p class="note">Azure DevOps is not written to. The message goes to them on Teams, with a few seconds to cancel.</p><div class="acts"><button class="act pri" data-run="reqrev">Send on Teams</button><button class="act" data-cancel>Cancel</button></div>`
    box.querySelector('[data-who]')!.addEventListener('change', (e) => { box.querySelector<HTMLTextAreaElement>('[data-text]')!.value = msg((e.target as HTMLSelectElement).value) })
  } else if (kind === 'ask') {
    const to = askTarget(o); if (!to) return
    const subj = cur.kind === 'pr' ? `PR #${cur.id}` : cur.kind === 'item' ? 'work item ' + cur.id : ''
    const msgs: Record<string, string> = { status: `Hi ${to.name.split(' ')[0]}, could you share a quick status update${subj ? ' on ' + subj : ''}? Thanks!`, blocker: `Hi ${to.name.split(' ')[0]}, is anything blocking you${subj ? ' on ' + subj : ''}? Tell me what you need.`, eta: `Hi ${to.name.split(' ')[0]}, when do you expect${subj ? ' ' + subj : ' your current work'} to be ready?` }
    box.innerHTML = `<label>What to ask<select data-kind><option value="status">Status update</option><option value="blocker">Any blockers?</option><option value="eta">When will it be ready?</option></select></label><label>Message to ${esc(to.name)} (edit freely)<textarea data-text rows="3">${esc(msgs.status!)}</textarea></label><p class="note">It goes to them on Teams, with a few seconds to cancel.</p><div class="acts"><button class="act pri" data-run="ask">Send on Teams</button><button class="act" data-cancel>Cancel</button></div>`
    box.querySelector('[data-kind]')!.addEventListener('change', (e) => { box.querySelector<HTMLTextAreaElement>('[data-text]')!.value = msgs[(e.target as HTMLSelectElement).value]! })
  } else if (kind === 'item') {
    const it = o.items.find((x) => x.id === cur!.id)!, live = !canApply(o), owner = o.members.find((m) => m.id === it.assigneeId)?.name
    box.innerHTML = `<label>Assignee<select data-assignee><option value="">${it.assigneeId ? '(unchanged)' : '(unassigned)'}</option>${o.members.map((m) => `<option value="${esc(m.id)}" ${m.id === it.assigneeId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
    <label>State<select data-state><option value="">(unchanged)</option>${STATES.map((s) => `<option ${s === it.state ? 'selected' : ''}>${s}</option>`).join('')}</select></label><p class="note" data-diff></p>
    <p class="note">${live ? `TFS is not written to until a token is connected. ${owner && owner !== o.me ? `This asks ${esc(owner)} on Teams to make the change.` : 'Nobody else owns it, so this copies the request for you.'}` : 'Sample data: this is applied locally so you can try the flow.'}</p><div class="acts"><button class="act pri" data-run="item">${!live ? 'Apply' : owner && owner !== o.me ? `Send request to ${esc(owner.split(' ')[0] ?? owner)}` : 'Copy request'}</button><button class="act" data-cancel>Cancel</button></div>`
    const diff = () => { const a = box.querySelector<HTMLSelectElement>('[data-assignee]')!.value, st = box.querySelector<HTMLSelectElement>('[data-state]')!.value, bits: string[] = []
      if (a && a !== it.assigneeId) bits.push(`Assignee: ${o.members.find((m) => m.id === it.assigneeId)?.name ?? 'none'} → ${o.members.find((m) => m.id === a)?.name}`); if (st && st !== it.state) bits.push(`State: ${it.state} → ${st}`)
      box.querySelector('[data-diff]')!.textContent = bits.join(' · ') || 'No change selected yet.' }
    box.onchange = diff; diff()
  } else {
    box.innerHTML = `<label>Message<textarea data-text rows="4" placeholder="What should this terminal do?"></textarea></label><p class="note">Typed into the running terminal as if you had entered it.</p><div class="acts"><button class="act pri" data-run="send">Send</button><button class="act" data-cancel>Cancel</button></div>`
  }
  box.hidden = false; box.querySelector('textarea')?.focus()
}

async function onClick(e: Event) {
  const t = (e.target as HTMLElement).closest<HTMLElement>('button,a'); if (!t || !cur) return
  const d = t.dataset, o = store.get('org')!
  if (d.close !== undefined) return closeDrawer()
  if (d.ws) { closeDrawer(); return void dispatchEvent(new CustomEvent('cortex:open-workspace', { detail: d.ws })) }
  if (d.open) { const [k, ...r] = d.open.split(':'); return openEntity(k as EntityKind, r.join(':')) }
  if (d.cancel !== undefined) { composing = false; el!.querySelector<HTMLElement>('.composer')!.hidden = true; return }
  const p = cur.kind === 'pr' ? o.prs.find((x) => x.id === cur!.id) : undefined
  if (d.review !== undefined) return void compose('review')
  if (d.send !== undefined) return void compose('send')
  if (d.reqrev !== undefined) return void compose('reqrev')
  if (d.ask !== undefined) return void compose('ask')
  if (d.aosadd) { const it = store.get('org')?.items.find((x) => x.id === d.aosadd); return void openAosAdd(d.aosadd, it?.title ?? 'Ticket ' + d.aosadd, it?.kind ?? '', t) }
  if (d.itemchg !== undefined) return void compose('item')
  const nudge = (n: string) => ({ name: n, text: nudgeText(p!, n), done: (status: 'sent' | 'copied' | 'failed', detail: string) => { record({ kind: 'message', title: `Nudged ${n} on #${p!.id}`, detail, targetKind: 'pr', targetId: p!.id, subjectId: o.members.find((m) => m.name === n)?.id, status }) } })
  if (d.nudge && p) return teamsSend([nudge(d.nudge)])
  if (d.nudgeall !== undefined && p) return teamsSend((p.votes ?? []).filter((v) => v.vote === 0 && !v.name.includes('[') && v.name !== o.me).map((v) => nudge(v.name)))
  if (d.nudgeau !== undefined && p) { const au = o.members.find((m) => m.id === p.authorId), f = fixes(p); if (au && f.length) teamsSend([{ name: au.name, text: `${hi(au.name)}on PR #${p.id} (${p.title.slice(0, 70)}), ${f.length > 1 ? f.slice(0, -1).join(', ') + ' and ' + f.at(-1) : f[0]}. Could you take a look?${p.url ? ' ' + p.url : ''} Thanks!`, done: (status, detail) => { record({ kind: 'message', title: `Told ${au.name} what to fix on #${p.id}`, detail, targetKind: 'pr', targetId: p.id, subjectId: au.id, status }) } }]); return }
  if (d.focus !== undefined) { const r = await focusTerminal(cur.id); return toast(r.ok ? 'Terminal focused' : r.error ?? 'Failed', !r.ok) }
  if (d.run === 'ask') {
    const to = askTarget(o), text = el!.querySelector<HTMLTextAreaElement>('[data-text]')!.value.trim(); if (!to || !text) return toast('Write a message first', true)
    const c = { ...cur }; composing = false; el!.querySelector<HTMLElement>('.composer')!.hidden = true
    return teamsSend([{ name: to.name, text, done: (status, detail) => { record({ kind: 'message', title: `Asked ${to.name} about ${c.kind === 'pr' ? 'PR #' + c.id : c.kind === 'item' ? 'work item ' + c.id : c.kind === 'member' ? 'themselves' : c.kind}`, detail, targetKind: c.kind === 'team' ? 'member' : c.kind === 'pr' || c.kind === 'item' ? c.kind : 'member', targetId: c.kind === 'team' ? to.id : c.id, subjectId: to.id, status }) } }])
  }
  if (d.run === 'reqrev' && p) {
    const text = el!.querySelector<HTMLTextAreaElement>('[data-text]')!.value.trim(), who = el!.querySelector<HTMLSelectElement>('[data-who]')!.value; if (!text || !who) return toast('Pick someone and write a message', true)
    composing = false; el!.querySelector<HTMLElement>('.composer')!.hidden = true
    return teamsSend([{ name: who, text, done: (status, detail) => { record({ kind: 'review-request', title: `Ask ${who} to review #${p.id}`, detail, targetKind: 'pr', targetId: p.id, subjectId: o.members.find((m) => m.name === who)?.id, status }) } }])
  }
  if (d.run === 'item') {
    const it = o.items.find((x) => x.id === cur!.id)!, a = el!.querySelector<HTMLSelectElement>('[data-assignee]')!.value, st = el!.querySelector<HTMLSelectElement>('[data-state]')!.value
    const aName = o.members.find((m) => m.id === a)?.name, patch: Partial<WorkItem> = {}; if (a && a !== it.assigneeId) patch.assigneeId = a; if (st && st !== it.state) patch.state = st
    if (!Object.keys(patch).length) return toast('Nothing to change', true)
    const what = [aName && patch.assigneeId ? `assign to ${aName}` : '', patch.state ? `state → ${patch.state}` : ''].filter(Boolean).join(', ')
    const applied = applyItemPatch(it.id, patch), text = itemChangeText(it, undefined, patch.state, aName && patch.assigneeId ? aName : undefined)
    const owner = o.members.find((m) => m.id === it.assigneeId)?.name
    if (!applied && owner && owner !== o.me) { composing = false; render(); return teamsSend([{ name: owner, text: hi(owner) + text.replace(/^P/, 'p') + ' Thanks!', done: (status, detail) => { record({ kind: patch.state && !patch.assigneeId ? 'state' : 'assign', title: `${it.id}: ${what}`, detail, targetKind: 'item', targetId: it.id, subjectId: it.assigneeId, status }) } }]) }
    const ok = applied || (await copy(text)); record({ kind: patch.state && !patch.assigneeId ? 'state' : 'assign', title: `${it.id}: ${what}`, detail: text, targetKind: 'item', targetId: it.id, subjectId: patch.assigneeId ?? it.assigneeId, status: applied ? 'applied' : ok ? 'copied' : 'failed' })
    if (ok) { composing = false; render() }
    return toast(applied ? 'Applied to sample data' : ok ? 'Request copied. Send it to the owner or apply it in TFS.' : 'Copy failed', !ok)
  }
  if (d.run) {
    const text = el!.querySelector<HTMLTextAreaElement>('[data-text]')?.value.trim() ?? ''; if (!text) return toast('Write something first', true)
    // the drawer may show something else, or be closed, by the time the answer is here: the record is about what was open when you pressed Run
    t.setAttribute('disabled', ''); let r; const at = cur
    if (d.run === 'review' && p) r = await spawnAgent({ repo: p.repoPath!, agent: el!.querySelector<HTMLSelectElement>('[data-agent]')!.value, name: `Review #${p.id}`, prompt: text })
    else r = await sendToTerminal(at.id, text)
    t.removeAttribute('disabled'); record({ kind: d.run === 'review' ? 'agent' : 'message', title: d.run === 'review' ? `Claude review of #${p?.id}` : `Sent to terminal ${at.id}`, detail: text, targetKind: d.run === 'review' ? 'pr' : 'terminal', targetId: at.id, status: r.ok ? 'sent' : 'failed', note: r.error }); if (r.ok && cur === at) { composing = false; const c = el?.querySelector<HTMLElement>('.composer'); if (c) c.hidden = true }
    toast(r.ok ? (d.run === 'review' ? 'Claude terminal opened' : 'Sent') : r.error ?? 'Failed', !r.ok)
  }
  void openUrl
}
