/**
 * The AI review of one pull request, inside its drawer: start one, watch it, read what it found, keep or drop each finding, and post the ones you chose to Azure as you.
 * The review is done by Cortex itself with your Azure DevOps token (bridge/review.mjs), or by a review hub when one is switched on in Setup: this panel is the same for both.
 * Nothing is written to Azure until you open "Post to Azure…", see exactly what would be posted, and press the button there.
 */
import { esc } from './dom'
import { li } from './lucide'
import { postJson } from '../core/http'

type Finding = { id: string; sev: string; title: string; file: string; line: number; failure: string; fix: string; state: string; posted: boolean; mine: boolean; outdated: boolean }
type Suggestion = { id: string; kind: string; title: string; file: string; line: number; existing: string; detail: string; effort: string }
type Review = { active: { id: number; status: string; mode: string; phase: string; at: number } | null; last: { id: number; counts: Record<string, number> | null; mode: string; at: number; verdict: string; summary?: string; findings: Finding[] | null; suggestions: Suggestion[] } | null }
type Plan = { stale: boolean; vote: number; suggested: number | null; me: string; items: { key: string; sev: string; title: string; where: string; inline: boolean; outdated: boolean; posted: boolean; state: string; text: string }[] }
type Row = { t: string; o?: number; n?: number; s: string }
type FileCh = { path: string; was: string; kind: string; added: number; removed: number; cut: boolean; lines: Row[] }
type Thread = { id: number; status: string; open: boolean; file: string; line: number; by: string; text: string; at: number; replies: number; last: { by: string; text: string } | null }
type St = { rv: Review | null | undefined; err: string; busy: string; note: string; plan: Plan | null; pick: Set<string>; vote: string; at: number; tab: 'review' | 'changes' | 'threads'; ch: { files: FileCh[]; left: string[] } | null | undefined; chErr: string; open: Set<string>; at2: string; draft: string; threads: Thread[]; reply: Record<string, string> }

const all = new Map<string, St>(), VERDICT: Record<string, [string, string]> = { APPROVE: ['Nothing found', 'ok'], APPROVE_WITH_COMMENTS: ['Fine, with comments', 'ok'], WAIT_FOR_AUTHOR: ['Needs changes', 'warn'], CHANGES_REQUESTED: ['Must not merge yet', 'bad'], REJECT: ['Rejected', 'bad'] }
const VOTE: [string, string][] = [['', 'Leave my vote as it is'], ['10', 'Approve'], ['5', 'Approve with suggestions'], ['-5', 'Wait for the author'], ['-10', 'Reject']], MODE: Record<string, string> = { full: 'Full review', quick: 'Quick review', recheck: 'Recheck' }
// a link can open the drawer on one tab: /?pr=1641&rv=changes
const START = ((): St['tab'] => { const q = new URLSearchParams(location.search).get('rv'); return q === 'changes' || q === 'threads' ? q : 'review' })()
const of = (id: string): St => { let s = all.get(id); if (!s) all.set(id, (s = { rv: undefined, err: '', busy: '', note: '', plan: null, pick: new Set(), vote: '', at: 0, tab: START, ch: undefined, chErr: '', open: new Set(), at2: '', draft: '', threads: [], reply: {} })); return s }
const since = (t: number) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago` }
const where = (f: { file: string; line: number }) => f.file ? `<code title="${esc(f.file)}">${esc(f.file.split('/').slice(-2).join('/'))}${f.line ? ':' + f.line : ''}</code>` : ''

/** The change itself, file by file. A click on a line opens a box to write a comment there; what you write is a draft until you post it. */
function changes(id: string): string {
  const s = of(id), dis = s.busy ? ' disabled' : '', mine = (s.rv?.last?.findings ?? []).filter((f) => f.mine && f.sev === 'COMMENT')
  if (s.ch === undefined) return '<p class="none">Reading the change from Azure DevOps…</p>'
  if (!s.ch) return `<p class="rvmsg bad">${esc(s.chErr || 'The change could not be read.')}</p><div class="acts"><button class="act" data-rvdo="rechanges">Try again</button></div>`
  const box = (key: string, what: string) => s.at2 === key ? `<div class="rvbox"><textarea data-rvdraft rows="3" placeholder="${esc(what)}">${esc(s.draft)}</textarea><div class="acts"><button class="act pri" data-rvdo="note"${dis}>${s.busy === 'note' ? 'Adding…' : 'Add comment'}</button><button class="act" data-rvdo="nonote">Cancel</button><small>Kept as a draft. It goes to Azure when you post.</small></div></div>` : ''
  const note = (f: Finding) => `<div class="rvnote"><b>${f.posted ? 'Your comment (posted)' : 'Your comment (draft)'}</b><p>${esc(f.fix)}</p>${f.posted ? '' : `<button class="mini" data-rvunnote="${esc(f.id)}"${dis}>Remove</button>`}</div>`
  const file = (f: FileCh) => {
    const on = s.open.has(f.path), here = mine.filter((m) => m.file === f.path)
    return `<li class="rvfile${on ? ' on' : ''}"><button class="rvfh" data-rvfile="${esc(f.path)}"><i>${li('chevron', 14)}</i><code title="${esc(f.path)}">${esc(f.path)}</code>${f.kind !== 'changed' ? `<em>${esc(f.kind)}</em>` : ''}${here.length ? `<em class="acc">${here.length} of yours</em>` : ''}<small><b class="add">+${f.added}</b> <b class="del">−${f.removed}</b></small></button>
      ${on ? `<div class="rvdiff">${f.lines.map((l) => l.t === '@' ? `<div class="dl hunk"><span></span><span></span><code>${esc(l.s || '···')}</code></div>` : `<div class="dl ${l.t === '+' ? 'add' : l.t === '-' ? 'del' : ''}"${l.n ? ` data-rvline="${esc(f.path)}:${l.n}" title="Comment on line ${l.n}"` : ''}><span>${l.o ?? ''}</span><span>${l.n ?? ''}</span><code>${esc(l.s) || ' '}</code></div>${l.n ? here.filter((m) => m.line === l.n).map(note).join('') + box(f.path + ':' + l.n, 'Your comment on line ' + l.n) : ''}`).join('')}${f.cut ? '<p class="none">The rest of this file is too long to show here. Open it in Azure.</p>' : ''}</div>${here.filter((m) => !m.line).map(note).join('')}` : ''}</li>`
  }
  const gen = mine.filter((m) => !m.file)
  return `<p class="rvsum"><small>${s.ch.files.length} file${s.ch.files.length === 1 ? '' : 's'} · <b class="add">+${s.ch.files.reduce((n, f) => n + f.added, 0)}</b> <b class="del">−${s.ch.files.reduce((n, f) => n + f.removed, 0)}</b> · click a line to comment on it</small><button class="mini" data-rvdo="general">Comment on the pull request</button></p>${box(':0', 'Your comment on the pull request as a whole')}${gen.map(note).join('')}
    <ul class="rvl rvfiles">${s.ch.files.map(file).join('')}</ul>${s.ch.left.length ? `<p class="none">Not shown (built, binary or very large): ${esc(s.ch.left.slice(0, 12).join(', '))}${s.ch.left.length > 12 ? ' and more' : ''}</p>` : ''}
    ${s.err ? `<p class="rvmsg bad">${esc(s.err)}</p>` : ''}${mine.some((m) => !m.posted) ? `<div class="acts"><button class="act pri" data-rvdo="preview"${dis}>Post to Azure…</button></div>` : ''}`
}
/** The comment threads already on the pull request: read, reply, resolve. A reply and a resolve go to Azure at once, on your press. */
function threads(id: string): string {
  const s = of(id), dis = s.busy ? ' disabled' : ''
  if (!s.threads.length) return '<p class="none">No comments on this pull request yet.</p>'
  return `<ul class="rvl">${s.threads.map((t) => `<li class="rvf${t.open ? '' : ' shut'}"><p><b>${esc(t.by)}</b> <small>${since(t.at)} · ${t.open ? 'open' : esc(t.status || 'closed')}</small> ${where(t)}</p><p class="why">${esc(t.text)}</p>${t.last ? `<p class="why"><small>${t.replies} repl${t.replies === 1 ? 'y' : 'ies'}, the last by ${esc(t.last.by)}:</small> ${esc(t.last.text)}</p>` : ''}
    ${t.id ? `<div class="rvbox"><textarea data-rvreply="${t.id}" rows="2" placeholder="Reply as you">${esc(s.reply[t.id] ?? '')}</textarea><div class="acts"><button class="act" data-rvsend="${t.id}"${dis}>${s.busy === 'reply' + t.id ? 'Sending…' : 'Reply on Azure'}</button><button class="act" data-rvresolve="${t.id}:${t.open ? '' : 'open'}"${dis}>${t.open ? 'Resolve' : 'Open again'}</button></div></div>` : ''}</li>`).join('')}</ul>${s.err ? `<p class="rvmsg bad">${esc(s.err)}</p>` : ''}${s.note ? `<p class="rvmsg ok">${esc(s.note)}</p>` : ''}`
}
function html(id: string): string {
  const s = of(id), mineN = (s.rv?.last?.findings ?? []).filter((f) => f.mine && f.sev === 'COMMENT' && !f.posted).length, openN = s.threads.filter((t) => t.open).length
  const tabs = `<h3>Review</h3><div class="rvtabs">${([['review', 'AI review', 0], ['changes', 'Changes', mineN], ['threads', 'Comments', openN]] as const).map(([k, t, n]) => `<button class="${s.tab === k ? 'on' : ''}" data-rvtab="${k}">${t}${n ? `<em>${n}</em>` : ''}</button>`).join('')}</div>`
  return tabs + (s.plan || s.tab === 'review' ? ai(id) : s.tab === 'changes' ? changes(id) : threads(id))
}
function ai(id: string): string {
  const s = of(id), r = s.rv, head = ''
  if (r === undefined) return head + '<p class="none">Reading…</p>'
  const msg = (s.err ? `<p class="rvmsg bad">${esc(s.err)}</p>` : '') + (s.note ? `<p class="rvmsg ok">${esc(s.note)}</p>` : ''), dis = s.busy ? ' disabled' : ''
  if (r?.active) return `${head}<p class="rvrun"><i class="rvspin">${li('refresh', 14)}</i><span><b>${esc(MODE[r.active.mode] ?? 'Review')} is running</b><small>${esc(r.active.phase || 'Working')}${r.active.at ? ' · started ' + since(r.active.at) : ''}</small></span><button class="mini" data-rvdo="cancel"${dis}>Stop</button></p>${msg}`
  const l = r?.last
  const none = `<p class="none">Not reviewed by AI yet. Cortex reads the change from Azure DevOps and reviews it with Claude on this computer. Nothing is posted. To review by hand, open Changes.</p>${msg}<div class="acts"><button class="act pri" data-rvstart="full"${dis}>${s.busy === 'start' ? 'Starting…' : 'Review with AI'}</button><button class="act" data-rvstart="quick"${dis} title="Blockers and major problems only; faster">Quick review</button><button class="act" data-rvdo="preview"${dis} title="Your vote, and any comments you wrote under Changes">Vote or post…</button></div>`
  if (!l) return head + none
  const v = VERDICT[l.verdict] ?? [l.verdict || 'Done', ''], fs = l.findings ?? [], left = fs.filter((f) => f.state !== 'drop'), hand = l.mode === 'manual'
  // what would be posted, shown before anything is written
  if (s.plan) {
    const can = s.plan.items.filter((i) => !i.posted), n = can.filter((i) => s.pick.has(i.key)).length
    return `${head}<div class="rvpost"><p><b>Post to Azure as ${esc(s.plan.me || 'you')}</b></p>${s.plan.stale ? '<p class="rvmsg bad">The pull request has new commits since this review. Lines may have moved: recheck first, or post knowing that.</p>' : ''}
      ${can.length ? `<ul class="rvl">${can.map((i) => `<li class="rvf"><label><input type="checkbox" data-rvpick="${esc(i.key)}"${s.pick.has(i.key) ? ' checked' : ''}><span><b class="sev ${esc(i.sev.toLowerCase())}">${esc(i.sev)}</b> ${esc(i.title)}<small>${i.inline ? 'On the line: ' + esc(i.where) : i.where ? 'As a comment on the pull request, naming ' + esc(i.where) : 'As a comment on the pull request'}</small></span></label><pre>${esc(i.text)}</pre></li>`).join('')}</ul>` : '<p class="none">No comment is waiting to be posted. You can still give your vote.</p>'}
      <label class="rvvote"><span>Your vote</span><select data-rvvote>${VOTE.map(([k, t]) => `<option value="${k}"${s.vote === k ? ' selected' : ''}>${esc(t)}${k && s.plan!.suggested === Number(k) ? ' (fits this review)' : ''}${k && s.plan!.vote === Number(k) ? ' (your vote now)' : ''}</option>`).join('')}</select></label>
      ${msg}<div class="acts"><button class="act pri" data-rvdo="post"${dis || (!n && !s.vote ? ' disabled' : '')}>${s.busy === 'post' ? 'Posting…' : `Post ${n ? n + ' comment' + (n === 1 ? '' : 's') : ''}${n && s.vote ? ' and ' : ''}${s.vote ? 'my vote' : ''}${!n && !s.vote ? 'nothing chosen' : ''}`}</button><button class="act" data-rvdo="back"${dis}>Back</button></div></div>`
  }
  const row = (f: Finding) => f.sev === 'COMMENT' ? `<li class="rvf"><p><b class="sev">YOURS</b> ${where(f)}</p><p class="why">${esc(f.fix)}</p><span class="rva">${f.posted ? '<em class="ok">Posted to Azure</em>' : `<button class="mini" data-rvunnote="${esc(f.id)}"${dis}>Remove</button>`}</span></li>` : `<li class="rvf${f.state === 'drop' ? ' drop' : ''}"><p><b class="sev ${esc(f.sev.toLowerCase())}">${esc(f.sev)}</b> ${esc(f.title)} ${where(f)}</p>${f.failure ? `<p class="why">${esc(f.failure)}</p>` : ''}${f.fix ? `<p class="fix"><i>Fix:</i> ${esc(f.fix)}</p>` : ''}
    <span class="rva">${f.posted ? '<em class="ok">Posted to Azure</em>' : `<button class="mini${f.state === 'keep' ? ' on' : ''}" data-rvmark="${esc(f.id)}:${f.state === 'keep' ? '' : 'keep'}"${dis}>Keep</button><button class="mini${f.state === 'drop' ? ' on' : ''}" data-rvmark="${esc(f.id)}:${f.state === 'drop' ? '' : 'drop'}"${dis}>Drop</button>`}</span></li>`
  if (hand && !fs.length) return head + none
  return `${head}<p class="rvsum">${hand ? '<em class="chip">Your own comments</em>' : `<em class="chip ${v[1]}">${esc(v[0])}</em>`}<small>${esc(MODE[l.mode] ?? '')}${l.at ? ' · ' + since(l.at) : ''}${left.length ? ` · ${left.length} finding${left.length === 1 ? '' : 's'}` : ''}</small></p>${l.summary ? `<p class="why">${esc(l.summary)}</p>` : ''}
    ${fs.length ? `<ul class="rvl">${fs.map(row).join('')}</ul>` : '<p class="none">It found nothing wrong with this change.</p>'}
    ${l.suggestions.length ? `<h4>Could be better (not defects)</h4><ul class="rvl">${l.suggestions.map((x) => `<li class="rvf"><p>${esc(x.title)} ${where(x)}${x.effort ? ` <small>effort ${esc(x.effort)}</small>` : ''}</p>${x.detail ? `<p class="why">${esc(x.detail)}</p>` : ''}<span class="rva"><button class="mini" data-rvadopt="${esc(x.id)}"${dis}>Make it a comment</button></span></li>`).join('')}</ul>` : ''}
    ${msg}<div class="acts"><button class="act pri" data-rvdo="preview"${dis}>${s.busy === 'preview' ? 'Reading…' : 'Post to Azure…'}</button>${hand ? `<button class="act" data-rvstart="full"${dis}>Review with AI</button>` : `<button class="act" data-rvstart="recheck"${dis} title="Reviews the newest commits and says which findings are fixed">Recheck</button><button class="act" data-rvstart="full"${dis}>Review again</button>`}</div>`
}

const hosts = () => [...document.querySelectorAll<HTMLElement>('[data-rvhost]')]
const paint = (id: string) => { for (const e of hosts()) if (e.dataset.rvhost === id && !e.querySelector('select:focus, textarea:focus')) { const n = html(id); if (e.dataset.sig !== n) { e.dataset.sig = n; e.innerHTML = n } } }
async function load(id: string): Promise<void> {
  const s = of(id); s.at = Date.now()
  try { const r = await fetch('/api/azure/pr/' + encodeURIComponent(id), { cache: 'no-store' }), j = (await r.json()) as { ok: boolean; error?: string; pr?: { review: Review | null; threadList?: Thread[] | null } }; if (j.ok) { s.rv = j.pr!.review ?? null; s.threads = j.pr!.threadList ?? []; if (s.err === 'The pull request could not be read.') s.err = '' } else { s.rv ??= null; s.err = j.error || 'The pull request could not be read.' } } catch { s.rv ??= null }
  paint(id)
}
async function call(id: string, what: string, b: Record<string, unknown>): Promise<{ ok: boolean; why?: string; rid?: number; plan?: Plan; files?: FileCh[]; left?: string[]; results?: { key: string; ok: boolean; why: string }[] }> {
  const s = of(id); s.busy = what; s.err = ''; s.note = ''; paint(id)
  try { const r = await postJson('/api/review', { rid: s.rv?.active?.id ?? s.rv?.last?.id, ...b, do: what.replace(/^reply\d+$/, 'reply'), pr: id }); const j = await r.json(); if (!j.ok) s.err = j.why || 'That did not work.'; return j } catch { s.err = 'Cortex did not answer.'; return { ok: false } } finally { s.busy = ''; paint(id) }
}
/** Fill every review slot on the page (the drawer calls this after it draws), and keep one that is running up to date. */
export function fillReview(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-rvhost]').forEach((e) => { const id = e.dataset.rvhost!, s = of(id); const n = html(id); if (e.dataset.sig !== n || !e.innerHTML) { e.dataset.sig = n; e.innerHTML = n } if (Date.now() - s.at > 4000) void load(id); if (s.tab === 'changes' && s.ch === undefined && !s.busy) void readChanges(id) })
}
export const reviewSlot = (id: string): string => `<div class="rvhost" data-rvhost="${esc(id)}"></div>`
setInterval(() => { for (const e of hosts()) { const id = e.dataset.rvhost!, s = of(id); if (!s.busy && Date.now() - s.at > (s.rv?.active ? 2500 : 20000)) void load(id) } }, 1500)

document.addEventListener('change', (e) => {
  const t = e.target as HTMLElement, host = t.closest<HTMLElement>('[data-rvhost]'); if (!host) return; const id = host.dataset.rvhost!, s = of(id)
  if (t.dataset.rvpick !== undefined) { if ((t as HTMLInputElement).checked) s.pick.add(t.dataset.rvpick); else s.pick.delete(t.dataset.rvpick); paint(id) }
  if (t.dataset.rvvote !== undefined) { s.vote = (t as HTMLSelectElement).value; host.dataset.sig = ''; paint(id) }
})
// what you are writing is kept as you type, so drawing again never loses it
document.addEventListener('input', (e) => {
  const t = e.target as HTMLTextAreaElement, host = t.closest?.<HTMLElement>('[data-rvhost]'); if (!host) return; const s = of(host.dataset.rvhost!)
  if (t.dataset.rvdraft !== undefined) s.draft = t.value; else if (t.dataset.rvreply) s.reply[t.dataset.rvreply] = t.value
})
async function readChanges(id: string): Promise<void> { const s = of(id); s.ch = undefined; s.chErr = ''; paint(id); const r = await call(id, 'changes', {}); if (r.ok && r.files) { s.ch = { files: r.files, left: r.left ?? [] }; if (r.files.length <= 3) r.files.forEach((f) => s.open.add(f.path)) } else { s.ch = null; s.chErr = r.why || '' } s.err = ''; paint(id) }
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement, host = t.closest<HTMLElement>('[data-rvhost]'); if (!host || t.closest('button, textarea, .rvbox, .rvnote')) return
  const l = t.closest<HTMLElement>('[data-rvline]'); if (!l) return; const s = of(host.dataset.rvhost!); if (s.at2 !== l.dataset.rvline) { s.at2 = l.dataset.rvline!; s.draft = '' } host.dataset.sig = ''; paint(host.dataset.rvhost!); host.querySelector<HTMLTextAreaElement>('[data-rvdraft]')?.focus()
})
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rvhost] button'); if (!b) return; const id = b.closest<HTMLElement>('[data-rvhost]')!.dataset.rvhost!, s = of(id), d = b.dataset
  const force = () => { b.closest<HTMLElement>('[data-rvhost]')!.dataset.sig = ''; paint(id) }
  if (d.rvtab) { s.tab = d.rvtab as St['tab']; s.plan = null; s.err = ''; s.note = ''; force(); if (s.tab === 'changes' && s.ch === undefined) void readChanges(id); return }
  if (d.rvfile) { if (s.open.has(d.rvfile)) s.open.delete(d.rvfile); else s.open.add(d.rvfile); return force() }
  if (d.rvdo === 'rechanges') return void readChanges(id)
  if (d.rvdo === 'general') { s.at2 = ':0'; s.draft = ''; force(); return void b.closest<HTMLElement>('[data-rvhost]')!.querySelector<HTMLTextAreaElement>('[data-rvdraft]')?.focus() }
  if (d.rvdo === 'nonote') { s.at2 = ''; s.draft = ''; return force() }
  if (d.rvdo === 'note') { const i = s.at2.lastIndexOf(':'), file = s.at2.slice(0, i), line = Number(s.at2.slice(i + 1)); return void call(id, 'note', { file, line, text: s.draft }).then((r) => { if (r.ok) { s.at2 = ''; s.draft = '' } return load(id) }) }
  if (d.rvunnote) return void call(id, 'unnote', { fid: d.rvunnote }).then(() => load(id))
  // these two write to Azure at once, on this press: a reply in a thread, and resolving or reopening it
  if (d.rvsend) { const tid = d.rvsend; return void call(id, 'reply' + tid, { tid: Number(tid), text: s.reply[tid] ?? '' }).then((r) => { if (r.ok) { delete s.reply[tid]; s.note = 'Your reply is on Azure.' } s.at = 0; return load(id) }) }
  if (d.rvresolve !== undefined) { const [tid, open] = d.rvresolve.split(':'); return void call(id, 'resolve', { tid: Number(tid), open: open === 'open' }).then((r) => { if (r.ok) s.note = open === 'open' ? 'The thread is open again.' : 'The thread is resolved.'; return load(id) }) }
  if (d.rvstart) return void call(id, 'start', { mode: d.rvstart }).then(() => { s.plan = null; s.tab = 'review'; return load(id) })
  if (d.rvmark !== undefined) { const [fid, state] = d.rvmark.split(':'); return void call(id, 'mark', { fid, state }).then(() => load(id)) }
  if (d.rvadopt) return void call(id, 'adopt', { sid: d.rvadopt }).then((r) => { if (r.ok) s.note = 'Added to the findings as a comment of yours, marked as not blocking.'; return load(id) })
  if (d.rvdo === 'cancel') return void call(id, 'cancel', {}).then(() => load(id))
  if (d.rvdo === 'back') { s.plan = null; s.err = ''; return paint(id) }
  if (d.rvdo === 'preview') return void (async () => { let rid = s.rv?.last?.id; if (!rid) { const m = await call(id, 'manual', {}); if (!m.ok) return m; rid = m.rid; await load(id) } return call(id, 'preview', { rid }) })().then((r) => { if (r.ok && r.plan) { s.plan = r.plan; s.pick = new Set(r.plan.items.filter((i) => !i.posted && !i.outdated).map((i) => i.key)); s.vote = '' } paint(id) })
  // the one thing here that writes to Azure: only what is ticked on the screen you are looking at, and only on this press
  if (d.rvdo === 'post') return void call(id, 'post', { keys: [...s.pick], vote: s.vote ? Number(s.vote) : null, confirm: true }).then((r) => {
    if (!r.ok || !r.results) return; const bad = r.results.filter((x) => !x.ok), good = r.results.length - bad.length
    s.note = good ? `Posted to Azure: ${good} of ${r.results.length}.` : ''; s.err = bad.length ? `Not posted: ${bad.map((x) => (x.key === 'vote' ? 'your vote' : x.key) + (x.why ? ' (' + x.why + ')' : '')).join('; ')}` : ''; s.plan = null; return load(id)
  })
})
