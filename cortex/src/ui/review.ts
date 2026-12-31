/**
 * The review of one pull request: the AI review, the change file by file, and the discussion.
 * It is done by Cortex itself with your Azure DevOps token (bridge/review.mjs), or by a review hub when one is switched on in Setup: this panel is the same for both.
 * It is drawn in two places: narrow in the pull request drawer (with its own tabs), and wide on the Reviews screen (which owns the tabs and adds an Overview).
 * Nothing is written to Azure except on a press: Post (after a screen that shows exactly what goes out), Reply, and Resolve.
 */
import { pload } from './pload'
import { esc } from './dom'
import { li } from './lucide'
import { postJson } from '../core/http'
import { hl, langOf } from './hl'

type Finding = { id: string; sev: string; title: string; file: string; line: number; failure: string; fix: string; state: string; posted: boolean; mine: boolean; outdated: boolean; why?: string; edited?: boolean }
type Cf = { id: string; text: string; by: string; at: number; paths: string[] }
type Suggestion = { id: string; kind: string; title: string; file: string; line: number; existing: string; detail: string; effort: string }
type Review = { auto?: boolean; stale?: boolean; failed?: string; active: { id: number; status: string; mode: string; phase: string; at: number; log?: { at: number; text: string }[] } | null; last: { id: number; counts: Record<string, number> | null; mode: string; at: number; verdict: string; summary?: string; by?: string; resolved?: { title: string; file: string; line: number }[]; findings: Finding[] | null; suggestions: Suggestion[] } | null }
type Plan = { stale: boolean; vote: number; suggested: number | null; me: string; items: { key: string; sev: string; title: string; where: string; inline: boolean; outdated: boolean; posted: boolean; state: string; text: string }[] }
type Row = { t: string; o?: number; n?: number; s: string }
type FileCh = { path: string; was: string; kind: string; added: number; removed: number; cut: boolean; lines: Row[] }
type Thread = { id: number; status: string; open: boolean; file: string; line: number; by: string; text: string; at: number; replies: number; last: { by: string; text: string } | null }
type Act = { kind: string; by: string; text: string; at: number }
export type Tab = 'review' | 'changes' | 'threads'
type St = { rv: Review | null | undefined; err: string; busy: string; note: string; plan: Plan | null; pick: Set<string>; vote: string; at: number; tab: Tab; ch: { files: FileCh[]; left: string[] } | null | undefined; chErr: string; open: Set<string>; seen: Set<string>; ff: string; at2: string; draft: string; more: Set<string>; threads: Thread[]; reply: Record<string, string>; replyAt: string; tf: string; hideTests: boolean; withNotes: boolean; grp: string; full: boolean; priv: Record<string, string>; activity: Act[]; gen: string; editing: string; ed: Record<string, string>; dropAt: string; cf: Cf[] | null | undefined; last: Record<string, { name: string; at: number; n: number }> }

const all = new Map<string, St>()
export const VERDICT: Record<string, [string, string, string]> = { APPROVE: ['Nothing found', 'ok', 'check-circle'], APPROVE_WITH_COMMENTS: ['Fine, with comments', 'ok', 'thumb'], WAIT_FOR_AUTHOR: ['Needs changes', 'warn', 'alert'], CHANGES_REQUESTED: ['Must not merge yet', 'bad', 'alert'], REJECT: ['Rejected', 'bad', 'x'] }
const VOTE: [string, string, string][] = [['10', 'Approve', 'ok'], ['5', 'Approve with suggestions', 'ok'], ['-5', 'Wait for the author', 'warn'], ['-10', 'Reject', 'bad'], ['', 'Leave my vote', '']], MODE: Record<string, string> = { full: 'Full review', quick: 'Quick review', recheck: 'Recheck', manual: 'By hand' }
const KIND: Record<string, [string, string]> = { reuse: ['Reuse existing', 'reuse'], simplify: ['Simplify', 'wand'], test: ['Add a test', 'test'], perf: ['Performance', 'gauge'] }, EFFORT: Record<string, string> = { S: 'Small', M: 'Medium', L: 'Large' }
// a link can open the panel on one tab: /?pr=1641&rv=changes
const START = ((): Tab => { const q = new URLSearchParams(location.search).get('rv'); return q === 'changes' || q === 'threads' ? q : 'review' })()
// what you ticked as viewed and your private notes stay on this computer, so they are still there tomorrow. They are never sent anywhere.
const KEEP = 'cortex.rv.'
const kept = (id: string): { seen: string[]; priv: Record<string, string> } => { try { const j = JSON.parse(localStorage.getItem(KEEP + id) || '{}'); return { seen: Array.isArray(j.seen) ? j.seen.map(String) : [], priv: j.priv && typeof j.priv === 'object' ? Object.fromEntries(Object.entries(j.priv).map(([k, v]) => [k, String(v)])) : {} } } catch { return { seen: [], priv: {} } } }
const keep = (id: string): void => { const s = of(id); try { if (s.seen.size || Object.keys(s.priv).length) localStorage.setItem(KEEP + id, JSON.stringify({ seen: [...s.seen], priv: s.priv })); else localStorage.removeItem(KEEP + id) } catch { /* no room, or not allowed: kept for this visit only */ } }
const of = (id: string): St => { let s = all.get(id); if (!s) all.set(id, (s = { rv: undefined, err: '', busy: '', note: '', plan: null, pick: new Set(), vote: '', at: 0, tab: START, ch: undefined, chErr: '', open: new Set(), seen: new Set(kept(id).seen), ff: '', at2: '', draft: '', more: new Set(), threads: [], reply: {}, replyAt: '', tf: 'open', hideTests: false, withNotes: false, grp: 'flat', full: false, priv: kept(id).priv, activity: [], gen: '', editing: '', ed: {}, dropAt: '', cf: undefined, last: {} })); return s }
const since = (t: number) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago` }
const short = (f: string) => f.split('/').slice(-2).join('/')
const where = (_id: string, f: { file: string; line: number }) => f.file ? `<button class="rvat" data-rvgoto="${esc(f.file)}:${f.line || 0}" title="Show ${esc(f.file)}${f.line ? ' at line ' + f.line : ''} in the changes">${li('file', 12)}${esc(short(f.file))}${f.line ? ':' + f.line : ''}</button>` : ''

/** A test, by where it lives or how it is named. */
export const isTest = (p: string) => /(^|\/)(__tests__|__mocks__|tests?|specs?|e2e|cypress)\//i.test(p) || /\.(test|spec|cy)\.[a-z]+$/i.test(p)
// the layers a change is read in: what the user sees first, then what it stands on, the tests last
const LAYERS = ['Screens', 'Components', 'Data and API', 'Code', 'Styles', 'Config', 'Docs', 'Tests']
const layerOf = (p: string) => isTest(p) ? 'Tests' : /\.(css|scss|sass|less|styl)$/i.test(p) ? 'Styles' : /\.(md|mdx|txt|adoc)$/i.test(p) ? 'Docs' : /(^|\/)(package(-lock)?\.json|[^/]*\.config\.[a-z]+|[^/]*\.ya?ml|[^/]*\.toml|[^/]*\.xml|[^/]*\.properties|\.env[^/]*|Dockerfile|[^/]*\.gradle)$/i.test(p) || /\.json$/i.test(p) ? 'Config'
  : /(^|\/)components?\//i.test(p) ? 'Components' : /(^|\/)(views?|pages?|screens?|layouts?)\//i.test(p) ? 'Screens' : /(^|\/)(api|apis|services?|stores?|store|data|repositor(y|ies)|controllers?|models?|dao|helpers?)\//i.test(p) || /-api\.[a-z]+$/i.test(p) ? 'Data and API' : 'Code'
/** A file passes the filter above the list. */
const pass = (s: St, f: FileCh) => (!s.ff || f.path.toLowerCase().includes(s.ff)) && (!s.hideTests || !isTest(f.path))
const REASONS = ['Not a real problem', 'Already handled elsewhere', 'Out of scope for this change', 'Will be fixed later']
const VOTED: Record<string, string> = { '10': 'approved', '5': 'approved with suggestions', '0': 'took the vote back', '-5': 'is waiting for the author', '-10': 'rejected' }

/** Text written in Markdown (a comment, a description), shown as such: bold, `code`, headings, bullets and links as their text. Escaped first; only these marks are added. */
export const md = (t: string): string => esc(t).split('\n').map((l) => {
  const h = /^#{1,4}\s+(.*)$/.exec(l); let x = h ? h[1]! : l.replace(/^(\s*)[-*]\s+/, '$1• ')
  x = x.replace(/`([^`]+)`/g, '<code class="mdc">$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\((?:[^)\s]+)\)/g, '$1')
  return h ? `<b class="mdh">${x}</b>` : x
}).join('\n')
// ---- what is shown while something loads, and when there is nothing ----
const sk = (n: number, cls = '') => `<div class="rvsk ${cls}" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i style="width:${[92, 78, 85, 64, 88, 71][i % 6]}%"></i>`).join('')}</div>`
const ART: Record<string, string> = {
  // a document under a magnifier: nothing reviewed yet
  review: '<rect x="34" y="18" width="64" height="84" rx="9" class="a1"/><path d="M48 40h36M48 54h36M48 68h22" class="a2"/><circle cx="96" cy="88" r="19" class="a3"/><path d="m110 102 13 13" class="a4"/><path d="m88 88 6 6 11-12" class="a5"/>',
  // a shield with a tick: nothing wrong was found
  clean: '<path d="M70 14 30 30v30c0 26 17 42 40 50 23-8 40-24 40-50V30Z" class="a1"/><path d="m52 62 13 13 24-27" class="a5"/><circle cx="112" cy="26" r="4" class="a6"/><circle cx="24" cy="92" r="3" class="a6"/><circle cx="118" cy="84" r="2.5" class="a6"/>',
  // two speech bubbles: no discussion
  talk: '<rect x="18" y="26" width="72" height="50" rx="12" class="a1"/><path d="M34 76v16l18-16" class="a1"/><path d="M34 44h40M34 58h26" class="a2"/><rect x="62" y="58" width="60" height="42" rx="11" class="a3"/><path d="M104 100v13l-15-13" class="a3"/><path d="M76 74h32M76 86h20" class="a2"/>',
  // stacked cards: choose one
  pick: '<rect x="30" y="34" width="80" height="54" rx="10" class="a1" transform="rotate(-7 70 61)"/><rect x="30" y="34" width="80" height="54" rx="10" class="a3"/><path d="M44 52h34M44 64h52M44 76h26" class="a2"/><circle cx="98" cy="52" r="5" class="a6"/>',
  // an empty tray: nothing in this list
  none: '<path d="M22 66 38 30h64l16 36v30a8 8 0 0 1-8 8H30a8 8 0 0 1-8-8Z" class="a1"/><path d="M22 66h28a8 8 0 0 1 8 8 12 12 0 0 0 24 0 8 8 0 0 1 8-8h28" class="a4"/><path d="M58 20v-8M82 20v-8M70 22V8" class="a2"/>',
  // a broken link: it could not be read
  error: '<circle cx="70" cy="60" r="42" class="a1"/><path d="M70 38v28" class="a4"/><circle cx="70" cy="80" r="3.5" class="a6"/><path d="M26 26 14 14M114 26l12-12" class="a2"/>',
}
/** A drawing, a line that says what is (not) here, a line that says what to do, and the buttons to do it. */
export const blank = (art: string, title: string, text: string, acts = '', tone = '') => `<div class="rvblank ${tone}"><svg viewBox="0 0 140 120" aria-hidden="true">${ART[art] ?? ART.none}</svg><b>${esc(title)}</b><p>${esc(text)}</p>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`

// ---- the AI review ----
function ai(id: string): string {
  const s = of(id), r = s.rv
  if (r === undefined) return sk(5, 'ovc')
  const msg = (s.err ? `<p class="rvmsg bad">${li('alert', 14)}${esc(s.err)}</p>` : '') + (s.note ? `<p class="rvmsg ok">${li('check', 14)}${esc(s.note)}</p>` : ''), dis = s.busy ? ' disabled' : ''
  if (r?.active) {
    // three stages, taken from what the review says it is doing
    const ph = r.active.phase || '', at = /Reading|Starting|queued/i.test(ph) ? 0 : /Review/i.test(ph) ? 1 : 2, steps = ['Reading the change', 'Reviewing the code', 'Writing it up']
    return `<div class="rvrun2"><div class="rvorb"><i></i><i></i><i></i>${li('sparkles', 22)}</div><b>${esc(MODE[r.active.mode] ?? 'Review')} is running</b><p>${esc(ph || 'Working')}${r.active.at ? ' · started ' + since(r.active.at) : ''}</p>
      <ol class="rvsteps">${steps.map((t, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"><i>${i < at ? li('check', 12) : i + 1}</i><span>${t}</span></li>`).join('')}</ol><div class="rvbar"><i></i></div>${r.active.log?.length ? `<details class="rvlog" open><summary>${li('term', 12)}Live log<em>${r.active.log.length}</em></summary><ol>${r.active.log.map((x) => `<li><time>${new Date(x.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time><span>${esc(x.text)}</span></li>`).join('')}</ol></details>` : ''}
      <div class="acts"><button class="act" data-rvdo="cancel"${dis}>Stop the review</button></div><small>You can leave this screen. Nothing is posted to Azure.</small></div>${msg}`
  }
  const auto = `<label class="rvauto" title="Cortex reviews this pull request again by itself whenever new commits are pushed. Nothing is posted by that."><input type="checkbox" data-rvauto${r?.auto ? ' checked' : ''}${dis}>${li('refresh', 13)}Review again on every push</label>`
  const l = r?.last, start = `<button class="act pri" data-rvstart="full"${dis}>${li('sparkles', 14)}${s.busy === 'start' ? 'Starting…' : 'Review with AI'}</button><button class="act" data-rvstart="quick"${dis} title="Blockers and major problems only; faster">${li('zap', 14)}Quick review</button><button class="act" data-rvdo="preview"${dis} title="Your vote, and any comments you wrote on the changes">${li('vote', 14)}Vote or post…</button>`
  if (!l || (l.mode === 'manual' && !(l.findings ?? []).length && !s.plan)) return blank('review', 'Not reviewed yet', 'Cortex reads the change from Azure DevOps and reviews it with Claude on this computer. Nothing is posted until you choose what and press Post. To review by hand, open the files.', start) + (r?.failed ? `<p class="rvmsg bad">${li('alert', 14)}The last review did not finish: ${esc(r.failed)}</p>` : '') + auto + msg
  const v = VERDICT[l.verdict] ?? [l.verdict || 'Done', '', 'check-circle'], fs = l.findings ?? [], left = fs.filter((f) => f.state !== 'drop'), hand = l.mode === 'manual', c = l.counts ?? {}
  // what would be posted, shown before anything is written
  if (s.plan) {
    const can = s.plan.items.filter((i) => !i.posted), n = can.filter((i) => s.pick.has(i.key)).length
    return `<div class="rvpost"><header><i>${li('send', 18)}</i><span><b>Post to Azure as ${esc(s.plan.me || 'you')}</b><small>Only what is ticked below is sent, on your press.</small></span></header>
      ${s.plan.stale ? `<p class="rvmsg bad">${li('alert', 14)}The pull request has new commits since this review. Lines may have moved: recheck first, or post knowing that.</p>` : ''}
      ${can.length ? `<ul class="rvl">${can.map((i) => `<li class="rvc pick${s.pick.has(i.key) ? ' on' : ''}"><label><input type="checkbox" data-rvpick="${esc(i.key)}"${s.pick.has(i.key) ? ' checked' : ''}><span><b class="sev ${esc(i.sev.toLowerCase())}">${esc(i.sev === 'COMMENT' ? 'YOURS' : i.sev)}</b>${esc(i.title)}<small>${li(i.inline ? 'file' : 'message', 11)}${i.inline ? 'On the line ' + esc(i.where) : i.where ? 'On the pull request, naming ' + esc(i.where) : 'On the pull request'}</small></span></label><details><summary>What will be posted</summary><pre>${esc(i.text)}</pre></details></li>`).join('')}</ul>` : `<p class="rvhint">${li('check-circle', 14)}No comment is waiting to be posted. You can still give your vote.</p>`}
      <div class="rvvotes"><span>Your vote${s.plan.vote ? ` <small>(now: ${esc(VOTE.find(([k]) => Number(k) === s.plan!.vote)?.[1] ?? '')})</small>` : ''}</span><div>${VOTE.map(([k, t, tone]) => `<button class="${s.vote === k ? 'on ' : ''}${tone}" data-rvvote2="${k}"${dis}>${esc(t)}${k && s.plan!.suggested === Number(k) ? '<em>fits</em>' : ''}</button>`).join('')}</div></div>
      ${msg}<div class="rvfoot"><button class="act pri" data-rvdo="post"${dis || (!n && !s.vote ? ' disabled' : '')}>${li('send', 14)}${s.busy === 'post' ? 'Posting…' : !n && !s.vote ? 'Choose a comment or a vote' : `Post ${n ? n + ' comment' + (n === 1 ? '' : 's') : ''}${n && s.vote ? ' and ' : ''}${s.vote ? 'my vote' : ''}`}</button><button class="act" data-rvdo="back"${dis}>Back</button></div></div>`
  }
  const row = (f: Finding) => {
    const yours = f.sev === 'COMMENT' || f.sev === 'SUGGESTION', drop = f.state === 'drop'
    return `<li class="rvc ${esc(f.sev.toLowerCase())}${drop ? ' drop' : ''}"><div class="h"><b class="sev ${esc(f.sev.toLowerCase())}">${f.sev === 'COMMENT' ? 'YOURS' : esc(f.sev)}</b><span class="rt">${esc(f.sev === 'COMMENT' ? f.fix.split('\n')[0]!.slice(0, 140) : f.title)}</span>${f.edited ? '<em class="edited" title="You changed its words">edited</em>' : ''}${where(id, f)}</div>
      ${s.editing === f.id ? `<div class="rved"><label>Title<input type="text" data-rved="title" value="${esc(s.ed.title ?? '')}"></label><label>What goes wrong<textarea data-rved="failure" rows="3">${esc(s.ed.failure ?? '')}</textarea></label><label>Fix<textarea data-rved="fix" rows="3">${esc(s.ed.fix ?? '')}</textarea></label><div class="acts"><button class="act pri" data-rvdo="saveedit"${dis}>${s.busy === 'edit' ? 'Saving…' : 'Save'}</button><button class="act" data-rvdo="noedit">Cancel</button><small>What you post is what you see here.</small></div></div>` : drop ? (f.why ? `<p class="why"><i>Dropped because</i>${esc(f.why)}</p>` : '') : (f.failure ? `<p class="why"><i>What goes wrong</i>${md(f.failure)}</p>` : '') + (f.fix && f.sev !== 'COMMENT' ? `<p class="fix"><i>${f.sev === 'SUGGESTION' ? 'Suggestion' : 'Fix'}</i>${md(f.fix)}</p>` : f.sev === 'COMMENT' && f.fix.includes('\n') ? `<p class="fix">${esc(f.fix)}</p>` : '')}
      <div class="f">${f.posted ? `<em class="posted">${li('check-all', 13)}Posted to Azure</em>` : yours ? `<em class="draft">${li('edit', 12)}Draft, not posted</em><button class="mini" data-rvunnote="${esc(f.id)}"${dis}>Remove</button>` : `<div class="rvseg"><button class="${f.state === 'keep' ? 'on keep' : ''}" data-rvmark="${esc(f.id)}:${f.state === 'keep' ? '' : 'keep'}"${dis}>${li('check', 12)}Keep</button><button class="${drop ? 'on dropb' : ''}" ${drop ? `data-rvmark="${esc(f.id)}:"` : `data-rvdropat="${esc(f.id)}"`}${dis}>${li('x', 12)}${drop ? 'Dropped' : 'Drop'}</button></div>${drop || s.editing === f.id ? '' : `<button class="mini" data-rvedit="${esc(f.id)}"${dis}>${li('edit', 11)}Edit</button>`}`}</div>${s.dropAt === f.id && !drop ? `<div class="rvwhy"><span>Why drop it?</span>${REASONS.map((x) => `<button class="mini" data-rvdropwhy="${esc(f.id)}:${esc(x)}"${dis}>${esc(x)}</button>`).join('')}<button class="mini" data-rvdropwhy="${esc(f.id)}:"${dis}>No reason</button><button class="mini" data-rvdo="nodrop">Cancel</button></div>` : ''}</li>`
  }
  const sug = (x: Suggestion) => {
    const k = KIND[x.kind] ?? ['Suggestion', 'idea'], inPost = fs.find((f) => f.mine && f.sev === 'SUGGESTION' && f.title === x.title)
    return `<li class="rvc sug"><div class="h"><b class="kind">${li(k[1], 12)}${esc(k[0])}</b><span class="rt">${esc(x.title)}</span>${where(id, x)}${x.effort ? `<em class="eff" title="How much work it is">${esc(EFFORT[x.effort] ?? x.effort)}</em>` : ''}</div>${x.detail ? `<p class="why">${md(x.detail)}</p>` : ''}${x.existing ? `<pre class="code">${esc(x.existing)}</pre>` : ''}
      <div class="f">${inPost ? `<em class="posted">${li('check', 13)}${inPost.posted ? 'Posted to Azure' : 'In your review post'}</em>${inPost.posted ? '' : `<button class="mini" data-rvunnote="${esc(inPost.id)}"${dis}>Take out</button>`}` : `<button class="mini add" data-rvadopt="${esc(x.id)}"${dis}>${li('plus', 12)}Add to review post</button>`}</div></li>`
  }
  const ai2 = fs.filter((f) => !f.mine), own = fs.filter((f) => f.mine), pend = left.filter((f) => !f.posted).length
  return `${hand ? '' : `<div class="rvverdict ${v[1]}"><i>${li(v[2], 22)}</i><span><b>${esc(v[0])}</b><small>${esc(MODE[l.mode] ?? '')}${l.at ? ' · ' + since(l.at) : ''}</small></span><div class="rvcount">${(['BLOCKER', 'MAJOR', 'MINOR'] as const).map((k) => `<em class="${k.toLowerCase()}${c[k] ? '' : ' zero'}"><b>${c[k] ?? 0}</b>${k[0] + k.slice(1).toLowerCase()}</em>`).join('')}<em class="sugc${l.suggestions.length ? '' : ' zero'}"><b>${l.suggestions.length}</b>Suggestions</em></div></div>${l.summary ? `<p class="rvsummary">${esc(l.summary)}</p>` : ''}`}
    ${r?.stale ? `<p class="rvmsg bad">${li('alert', 14)}<span>New commits were pushed after this review, so it may no longer match the code.</span><button class="mini" data-rvstart="recheck"${dis}>${li('refresh', 12)}Recheck now</button></p>` : ''}${r?.failed ? `<p class="rvmsg bad">${li('alert', 14)}The newest review did not finish: ${esc(r.failed)}</p>` : ''}
    ${l.resolved?.length ? `<h4>${li('check-all', 13)}Fixed since the last review<em>${l.resolved.length}</em></h4><ul class="rvfixed">${l.resolved.map((x) => `<li>${li('check', 13)}<span>${esc(x.title)}</span>${where(id, x)}</li>`).join('')}</ul>` : ''}
    ${hand ? '' : ai2.length ? `<h4>${li('alert', 13)}Findings<em>${ai2.filter((f) => f.state !== 'drop').length}</em></h4><ul class="rvl">${ai2.map(row).join('')}</ul>` : blank('clean', 'Nothing wrong found', 'The review read every changed line and found no defect in this change.', '', 'slim')}
    ${own.length ? `<h4>${li('edit', 13)}Your comments<em>${own.length}</em></h4><ul class="rvl">${own.map(row).join('')}</ul>` : ''}
    ${l.suggestions.length ? `<h4>${li('idea', 13)}Suggestions<em>${l.suggestions.length}</em><small>Not defects. Add the ones worth raising to your review post.</small></h4><ul class="rvl">${l.suggestions.map(sug).join('')}</ul>` : ''}
    ${msg}<div class="rvfoot"><button class="act pri" data-rvdo="preview"${dis}>${li('send', 14)}${s.busy === 'preview' ? 'Reading…' : `Post to Azure…${pend ? ` <em>${pend}</em>` : ''}`}</button>${hand ? `<button class="act" data-rvstart="full"${dis}>${li('sparkles', 14)}Review with AI</button>` : `<button class="act" data-rvstart="recheck"${dis} title="Reviews the newest commits and says which findings are fixed">${li('refresh', 14)}Recheck</button><button class="act" data-rvstart="full"${dis}>Review again</button>`}${auto}</div>`
}

// ---- the change itself, file by file. A click on a line opens a box to write a comment there; what you write is a draft until you post it ----
function changes(id: string, wide = false): string {
  const s = of(id), dis = s.busy ? ' disabled' : '', mine = (s.rv?.last?.findings ?? []).filter((f) => f.mine && f.sev === 'COMMENT')
  if (s.ch === undefined) return `<div class="rvload">${pload('Reading the change from Azure DevOps…', 'sm')}</div>${sk(3, 'file')}${sk(8, 'diff')}`
  if (!s.ch) return blank('error', 'The change could not be read', s.chErr || 'Azure DevOps did not answer.', '<button class="act" data-rvdo="rechanges">Try again</button>')
  if (!s.ch.files.length) return blank('none', 'Nothing to show as text', s.ch.left.length ? 'Only built, binary or very large files changed. Open the pull request in Azure to see them.' : 'This pull request changes no file.')
  const box = (key: string, what: string) => s.at2 === key ? `<div class="rvbox"><textarea data-rvdraft rows="3" placeholder="${esc(what)}">${esc(s.draft)}</textarea><div class="acts"><button class="act pri" data-rvdo="note"${dis}>${s.busy === 'note' ? 'Adding…' : 'Add comment'}</button>${key === ':0' ? '' : `<button class="act" data-rvdo="priv" title="For yourself. Kept on this computer and never posted.">${li('lock', 13)}Private note</button>`}<button class="act" data-rvdo="nonote">Cancel</button><small>A comment is kept as a draft and goes to Azure when you post.</small></div></div>` : ''
  const pnote = (key: string) => s.priv[key] ? `<div class="rvnote priv"><b>${li('lock', 12)}Private note, only on this computer</b><p>${esc(s.priv[key]!)}</p><button class="mini" data-rvunpriv="${esc(key)}">Remove</button></div>` : ''
  const privIn = (p: string) => Object.keys(s.priv).filter((k) => k.startsWith(p + ':')).length
  const note = (f: Finding) => `<div class="rvnote${f.posted ? ' sent' : ''}"><b>${li(f.posted ? 'check-all' : 'edit', 12)}${f.posted ? 'Your comment, posted' : 'Your comment, draft'}</b><p>${esc(f.fix)}</p>${f.posted ? '' : `<button class="mini" data-rvunnote="${esc(f.id)}"${dis}>Remove</button>`}</div>`
  const notes = (s.rv?.last?.findings ?? []).filter((f) => !f.mine && f.state !== 'drop' && f.line)
  const marked = (f: FileCh) => mine.some((m) => m.file === f.path) || notes.some((m) => m.file === f.path) || privIn(f.path) > 0
  const list = s.ch.files.filter((f) => pass(s, f) && (!s.withNotes || marked(f))), tot = (k: 'added' | 'removed') => list.reduce((n, f) => n + f[k], 0), tests = s.ch.files.filter((f) => isTest(f.path)).length
  const file = (f: FileCh) => {
    const on = s.open.has(f.path), lang = on ? langOf(f.path) : null, here = mine.filter((m) => m.file === f.path), ai2 = notes.filter((m) => m.file === f.path), sum = f.added + f.removed || 1
    return `<li class="rvfile${on ? ' on' : ''}${s.seen.has(f.path) ? ' seen' : ''}" data-rvf="${esc(f.path)}"><div class="rvfh"><button class="tog" data-rvfile="${esc(f.path)}" aria-expanded="${on}"><i>${li('chevron', 14)}</i><code title="${esc(f.path)}">${esc(f.path)}</code></button>${f.kind !== 'changed' ? `<em>${esc(f.kind)}</em>` : ''}${isTest(f.path) ? '<em class="tst">test</em>' : ''}${privIn(f.path) ? `<em title="Your private notes in this file">${li('lock', 10)}${privIn(f.path)}</em>` : ''}${ai2.length ? `<em class="warn" title="Findings of the AI review in this file">${ai2.length} finding${ai2.length === 1 ? '' : 's'}</em>` : ''}${here.length ? `<em class="acc">${here.length} of yours</em>` : ''}
      ${who(s.last[f.path])}<span class="fst"><b class="add">+${f.added}</b><b class="del">−${f.removed}</b><i class="bar"><u style="width:${Math.round(f.added / sum * 100)}%"></u></i></span><label class="seenb" title="Tick when you have read this file"><input type="checkbox" data-rvseen="${esc(f.path)}"${s.seen.has(f.path) ? ' checked' : ''}>Viewed</label></div>
      ${on ? `<div class="rvdiff">${f.lines.map((l) => l.t === '@' ? `<div class="dl hunk"><span></span><span></span><code>${esc(l.s || '···')}</code></div>` : `<div class="dl ${l.t === '+' ? 'add' : l.t === '-' ? 'del' : ''}"${l.n ? ` data-rvline="${esc(f.path)}:${l.n}" title="Comment on line ${l.n}"` : ''}><span>${l.o ?? ''}</span><span>${l.n ?? ''}</span><code>${hl(l.s, lang) || ' '}</code></div>${l.n ? ai2.filter((m) => m.line === l.n).map((m) => `<div class="rvnote ai"><b>${li('sparkles', 12)}${esc(m.sev[0] + m.sev.slice(1).toLowerCase())}, from the AI review</b><p>${esc(m.title)}</p></div>`).join('') + here.filter((m) => m.line === l.n).map(note).join('') + pnote(f.path + ':' + l.n) + box(f.path + ':' + l.n, 'Your comment or note on line ' + l.n) : ''}`).join('')}${f.cut ? '<p class="rvhint">The rest of this file is too long to show here. Open it in Azure.</p>' : ''}</div>${here.filter((m) => !m.line).map(note).join('')}` : ''}</li>`
  }
  const gen = mine.filter((m) => !m.file), seenN = s.ch.files.filter((f) => s.seen.has(f.path)).length
  const find = `<label class="find">${li('search', 13)}<input type="search" data-rvff placeholder="Filter files" value="${esc(s.ff)}" aria-label="Filter files"></label>`
  // on the full page the files are listed beside the change, to jump between them, narrow them down and see how far you are
  const item = (f: FileCh) => { const parts = f.path.split('/'), name = parts.pop() ?? f.path, dir = parts.at(-1); return `<li><button class="${s.open.has(f.path) ? 'on' : ''}${s.seen.has(f.path) ? ' seen' : ''}" data-rvgoto="${esc(f.path)}:0" title="${esc(f.path)}"><b class="k ${esc(f.kind)}">${f.kind === 'added' ? 'A' : f.kind === 'deleted' ? 'D' : f.kind === 'renamed' ? 'R' : 'M'}</b><span>${dir ? `<var>${esc(dir)}/</var>` : ''}${esc(name)}</span>${marked(f) ? '<i></i>' : ''}<small><u class="add">+${f.added}</u><u class="del">−${f.removed}</u></small></button></li>` }
  const used = new Set<string>(), byCommit = (): [string, FileCh[]][] => { const g = (s.cf ?? []).map((c): [string, FileCh[]] => [`${c.id} ${c.text}`, list.filter((f) => c.paths.includes(f.path) && !used.has(f.path) && !!used.add(f.path))]), rest = list.filter((f) => !used.has(f.path)); return rest.length ? [...g, ['Not in a commit read here', rest]] : g }
  const groups: [string, FileCh[]][] = s.grp === 'layer' ? LAYERS.map((n): [string, FileCh[]] => [n, list.filter((f) => layerOf(f.path) === n)]).filter(([, l]) => l.length) : s.grp === 'commit' && s.cf ? byCommit().filter(([, l]) => l.length) : [['', list]], pct = Math.round(seenN / (s.ch.files.length || 1) * 100)
  const tree = wide ? `<aside class="rvtree">${find}<div class="rvopts"><label title="Only files with a finding, a comment of yours or a private note"><input type="checkbox" data-rvopt="withNotes"${s.withNotes ? ' checked' : ''}>With notes</label><label title="Leave the test files out of the list"><input type="checkbox" data-rvopt="hideTests"${s.hideTests ? ' checked' : ''}${tests ? '' : ' disabled'}>Hide tests${tests ? `<em>${tests}</em>` : ''}</label></div>
      <div class="rvprog" title="Files you ticked as viewed"><span>${seenN} of ${s.ch.files.length} viewed</span><b>${pct}%</b><i><u style="width:${pct}%"></u></i></div>
      <div class="rvseg sm"><button class="${s.grp === 'flat' ? 'on' : ''}" data-rvgrp="flat">Files</button><button class="${s.grp === 'layer' ? 'on' : ''}" data-rvgrp="layer" title="Screens first, then what they stand on, the tests last">Layer</button><button class="${s.grp === 'commit' ? 'on' : ''}" data-rvgrp="commit" title="The files under the commit that changed them last, newest commit first">Commit</button></div>${s.grp === 'commit' && !s.cf ? `<p>${s.cf === null ? 'The commits could not be read from Azure DevOps.' : pload('Reading the commits…', 'xs')}</p>` : ''}
      ${groups.map(([n, l]) => `${n ? `<h6 title="${esc(n)}"><span>${esc(n)}</span><em>${l.filter((f) => s.seen.has(f.path)).length}/${l.length}</em></h6>` : ''}<ul>${l.map(item).join('')}</ul>`).join('') || '<p>No file matches.</p>'}</aside>` : ''
  const unread = s.ch.files.some((f) => pass(s, f) && !s.seen.has(f.path))
  return `${wide ? `<div class="rvsplit">${tree}<div class="rvpane">` : ''}<div class="rvtool">${wide ? '' : find}<span class="tot">${list.length === s.ch.files.length ? `${list.length} file${list.length === 1 ? '' : 's'}` : `Showing ${list.length} of ${s.ch.files.length} files`}<b class="add">+${tot('added')}</b><b class="del">−${tot('removed')}</b>${!wide && seenN ? `<em>${seenN} viewed</em>` : ''}</span>
      ${wide ? '' : `<button class="mini${s.hideTests ? ' on' : ''}" data-rvdo="hidetests"${tests ? '' : ' disabled'}>${s.hideTests ? 'Show tests' : 'Hide tests'}</button>`}<button class="mini" data-rvdo="nextun"${unread ? '' : ' disabled'} title="Open the next file you have not ticked as viewed">${li('down', 12)}Next unread</button>${wide ? `<button class="mini" data-rvdo="full" title="Give the changes the whole window (Esc to leave)">${li(s.full ? 'min' : 'full', 12)}${s.full ? 'Leave full screen' : 'Full screen'}</button>` : ''}<button class="mini" data-rvdo="expand">Expand all</button><button class="mini" data-rvdo="collapse">Collapse all</button><button class="mini" data-rvdo="general">${li('message', 12)}Comment on the pull request</button></div>
    ${box(':0', 'Your comment on the pull request as a whole')}${gen.map(note).join('')}
    ${list.length ? `<ul class="rvfiles">${list.map(file).join('')}</ul>` : blank('none', 'No file matches', 'Clear the filter, or untick “With notes” and “Hide tests”, to see every changed file.', '', 'slim')}${s.ch.left.length ? `<p class="rvhint">${li('eye', 13)}Not shown (built, binary or very large): ${esc(s.ch.left.slice(0, 12).join(', '))}${s.ch.left.length > 12 ? ' and more' : ''}</p>` : ''}
    ${s.err ? `<p class="rvmsg bad">${li('alert', 14)}${esc(s.err)}</p>` : ''}${mine.some((m) => !m.posted) ? `<div class="rvfoot"><button class="act pri" data-rvdo="preview"${dis}>${li('send', 14)}Post to Azure… <em>${mine.filter((m) => !m.posted).length}</em></button><small>Your draft comments wait here until you post them.</small></div>` : ''}${wide ? '</div></div>' : ''}`
}

// ---- the comment threads already on the pull request: read, reply, resolve. A reply and a resolve go to Azure at once, on your press ----
function threads(id: string, wide = false): string {
  const s = of(id), dis = s.busy ? ' disabled' : ''
  if (s.rv === undefined) return sk(4, 'ovc')
  const open = s.threads.filter((t) => t.open), shut = s.threads.filter((t) => !t.open), list = s.tf === 'all' ? s.threads : s.tf === 'shut' ? shut : open
  const mine = (s.rv?.last?.findings ?? []).filter((f) => f.mine && !f.posted), pv = Object.entries(s.priv)
  const card = (t: Thread) => `<li class="rvc th${t.open ? '' : ' shut'}"><div class="h"><b class="thby">${esc(t.by)}</b><em class="state ${t.open ? 'open' : ''}">${t.open ? 'Open' : esc((t.status || 'closed')[0]!.toUpperCase() + (t.status || 'closed').slice(1))}</em>${where(id, t)}<small>${since(t.at)}</small></div><p class="say${t.text.length > 700 && !s.more.has(String(t.id)) ? ' long' : ''}">${md(t.text)}</p>${t.text.length > 700 ? `<button class="mini morer" data-rvmore="${t.id}">${s.more.has(String(t.id)) ? 'Show less' : 'Show all of it'}</button>` : ''}${t.last ? `<p class="last"><i>${t.replies} repl${t.replies === 1 ? 'y' : 'ies'} · last by ${esc(t.last.by)}</i>${md(t.last.text)}</p>` : ''}
      ${!t.id ? '' : s.replyAt === String(t.id) ? `<div class="rvbox"><textarea data-rvreply="${t.id}" rows="2" placeholder="Reply as you">${esc(s.reply[t.id] ?? '')}</textarea><div class="acts"><button class="act pri" data-rvsend="${t.id}"${dis}>${li('send', 13)}${s.busy === 'reply' + t.id ? 'Sending…' : 'Reply on Azure'}</button><button class="act" data-rvdo="noreply">Cancel</button></div></div>` : `<div class="f"><button class="mini" data-rvreplyat="${t.id}">${li('message', 12)}Reply</button><button class="mini" data-rvresolve="${t.id}:${t.open ? '' : 'open'}"${dis}>${li(t.open ? 'check' : 'undo', 12)}${t.open ? 'Resolve' : 'Open again'}</button></div>`}</li>`
  const none = !s.threads.length ? blank('talk', 'No comments yet', 'Nobody has commented on this pull request. Write to the author above, or click a line in Files.', '', 'slim') : s.tf === 'open' ? blank('clean', 'Every comment is resolved', 'Nothing is waiting for an answer. Choose “Resolved” or “All” to read the closed ones.', '', 'slim') : blank('none', 'No resolved comment', 'Every comment on this pull request is still open.', '', 'slim')
  // what Azure wrote down by itself: who voted, who pushed, who was asked
  const say = (a: Act) => esc(a.text).replace(/voted (-?\d+)/, (_, v: string) => VOTED[v] ?? 'voted ' + v)
  const acts = s.activity.length ? `<details class="rvact"><summary>${li('time', 13)}<b>Activity</b><span>${s.activity.length} event${s.activity.length === 1 ? '' : 's'} (votes, pushes, rules)</span></summary><ul>${s.activity.map((a) => `<li><i class="${/vote/i.test(a.kind) ? 'v' : /ref/i.test(a.kind) ? 'p' : ''}"></i><span>${say(a)}</span><small>${a.at ? since(a.at) : ''}</small></li>`).join('')}</ul></details>` : ''
  const side = wide ? `<aside class="rvmine"><h4>${li('edit', 13)}Your comments<em>${mine.length}</em></h4><p>Drafts wait on this computer until you post them. Write to the author here, or click any line in <b>Files</b>.</p>
      ${mine.length ? `<ul>${mine.map((f) => `<li><div>${f.file ? where(id, f) : '<em>On the pull request</em>'}<button class="mini" data-rvunnote="${esc(f.id)}"${dis}>Remove</button></div><p>${esc(f.sev === 'COMMENT' ? f.fix : f.title)}</p></li>`).join('')}</ul>` : '<p class="none">No draft yet.</p>'}
      <button class="act pri" data-rvdo="preview"${dis}>${li('send', 13)}${mine.length ? `Post ${mine.length} draft${mine.length === 1 ? '' : 's'} to Azure…` : 'Vote on Azure…'}</button>
      ${pv.length ? `<h4 class="sec">${li('lock', 13)}Private notes<em>${pv.length}</em></h4><ul>${pv.map(([k, v]) => { const i = k.lastIndexOf(':'); return `<li><div>${where(id, { file: k.slice(0, i), line: Number(k.slice(i + 1)) })}<button class="mini" data-rvunpriv="${esc(k)}">Remove</button></div><p>${esc(v)}</p></li>` }).join('')}</ul>` : ''}</aside>` : ''
  return `<div class="${wide ? 'rvdisc' : ''}"><div class="col"><div class="rvtool"><div class="rvseg"><button class="${s.tf === 'open' ? 'on' : ''}" data-rvtf="open">Active <em>${open.length}</em></button><button class="${s.tf === 'shut' ? 'on' : ''}" data-rvtf="shut">Resolved <em>${shut.length}</em></button><button class="${s.tf === 'all' ? 'on' : ''}" data-rvtf="all">All <em>${s.threads.length}</em></button></div><button class="mini" data-rvdo="reload" title="Read the comments from Azure again"${dis}>${li('refresh', 12)}Refresh</button></div>
    <div class="rvwrite"><textarea data-rvgen rows="2" placeholder="Write a comment to the author…">${esc(s.gen)}</textarea><div class="acts"><small>Kept as a draft and posted with your review. For one line, click the line in Files.</small><button class="act pri" data-rvdo="gen"${dis}>${li('plus', 13)}${s.busy === 'note' ? 'Adding…' : 'Add to my drafts'}</button></div></div>
    ${s.err ? `<p class="rvmsg bad">${li('alert', 14)}${esc(s.err)}</p>` : ''}${s.note ? `<p class="rvmsg ok">${li('check', 14)}${esc(s.note)}</p>` : ''}
    ${list.length ? `<ul class="rvl">${list.map(card).join('')}</ul>` : none}${acts}</div>${side}</div>`
}
function html(id: string, wide: boolean): string {
  const s = of(id), i = reviewInfo(id), body = s.plan || s.tab === 'review' ? ai(id) : s.tab === 'changes' ? changes(id, wide) : threads(id, wide)
  // on the Reviews screen the tabs belong to the screen; in the drawer they are here
  if (wide) return `<div class="rvbody">${body}</div>`
  return `<h3>Review<button class="mini rvfull" data-rvfull title="Open this pull request on the Reviews screen, with room for the changes">${li('full', 11)}Open full screen</button></h3><div class="rvtabs">${([['review', 'AI review', i.findings], ['changes', 'Files', i.drafts], ['threads', 'Discussion', i.open]] as const).map(([k, t, n]) => `<button class="${s.tab === k ? 'on' : ''}" data-rvtab="${k}">${t}${n ? `<em>${n}</em>` : ''}</button>`).join('')}</div><div class="rvbody">${body}</div>`
}

// ---- for the Reviews screen: what it shows around the panel ----
const subs = new Set<(id: string) => void>()
/** Told whenever something about a pull request's review changed (it loaded, a review finished, a tab was switched). */
export const onReview = (f: (id: string) => void): (() => void) => { subs.add(f); return () => { subs.delete(f) } }
const tell = (id: string) => subs.forEach((f) => { try { f(id) } catch { /* one listener must not stop the others */ } })
export function reviewInfo(id: string) {
  const s = of(id), l = s.rv?.last, fs = l?.findings ?? []
  return { tab: s.plan ? 'review' as Tab : s.tab, loaded: s.rv !== undefined, auto: !!s.rv?.auto, stale: !!s.rv?.stale, running: s.rv?.active ?? null, verdict: l && l.mode !== 'manual' ? l.verdict : '', mode: l?.mode ?? '', at: l?.at ?? 0, summary: l?.summary ?? '', counts: l?.counts ?? null, suggestions: l?.suggestions.length ?? 0,
    findings: fs.filter((f) => !f.mine && f.state !== 'drop').length, drafts: fs.filter((f) => f.mine && !f.posted).length, open: s.threads.filter((t) => t.open).length, threads: s.threads.length,
    must: fs.filter((f) => !f.mine && f.state !== 'drop' && (f.sev === 'BLOCKER' || f.sev === 'MAJOR')).slice(0, 5).map((f) => ({ sev: f.sev, title: f.title, file: f.file, line: f.line })), priv: Object.keys(s.priv).length, activity: s.activity.length,
    files: s.ch ? s.ch.files.map((f) => ({ path: f.path, added: f.added, removed: f.removed, kind: f.kind, test: isTest(f.path) })) : null, filesState: s.ch === undefined ? 'loading' : s.ch ? 'ok' : 'failed', seen: s.seen.size }
}
export function setReviewTab(id: string, tab: Tab, file?: string, line?: number): void {
  const s = of(id); s.tab = tab; s.plan = null; s.err = ''; s.note = ''; if (tab === 'changes' && s.ch === undefined) void readChanges(id)
  if (file) { s.open.add(file); s.ff = '' } paint(id, true); tell(id)
  if (file) requestAnimationFrame(() => { const e = document.querySelector<HTMLElement>(line ? `[data-rvhost="${CSS.escape(id)}"] [data-rvline="${CSS.escape(file + ':' + line)}"]` : `[data-rvhost="${CSS.escape(id)}"] [data-rvf="${CSS.escape(file)}"]`); e?.scrollIntoView({ block: 'center', behavior: 'smooth' }); e?.classList.add('flash'); setTimeout(() => e?.classList.remove('flash'), 1600) })
}
/** The files of a pull request, read once, for the Overview ("where to look first"). */
export const needChanges = (id: string): void => { const s = of(id); if (s.ch === undefined && s.busy !== 'changes') void readChanges(id) }
export const reviewAct = (id: string, what: 'full' | 'quick' | 'preview'): void => { const s = of(id); s.tab = 'review'; if (what === 'preview') void preview(id); else void call(id, 'start', { mode: what }).then(() => { s.plan = null; return load(id) }) }

const s0 = (id: string) => { const s = of(id); return s.full && s.tab === 'changes' && !s.plan }
const hosts = () => [...document.querySelectorAll<HTMLElement>('[data-rvhost]')].filter((e) => e.dataset.rvhost)
function paint(id: string, force = false): void { for (const e of hosts()) if (e.dataset.rvhost === id && (force || !e.querySelector('textarea:focus, input[type=search]:focus, input[type=text]:focus'))) { const n = html(id, e.classList.contains('wide')); e.classList.toggle('full', s0(id)); if (e.dataset.sig !== n) { const y = e.querySelector<HTMLInputElement>('[data-rvff]') === document.activeElement; e.dataset.sig = n; e.innerHTML = n; if (y) { const i = e.querySelector<HTMLInputElement>('[data-rvff]'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length) } } } }
async function load(id: string): Promise<void> {
  const s = of(id); s.at = Date.now()
  try { const r = await fetch('/api/azure/pr/' + encodeURIComponent(id), { cache: 'no-store' }), j = (await r.json()) as { ok: boolean; error?: string; pr?: { review: Review | null; threadList?: Thread[] | null; activity?: Act[] | null } }; if (j.ok) { s.rv = j.pr!.review ?? null; s.threads = j.pr!.threadList ?? []; s.activity = j.pr!.activity ?? []; if (s.err === 'The pull request could not be read.') s.err = '' } else { s.rv ??= null; s.err = j.error || 'The pull request could not be read.' } } catch { s.rv ??= null }
  paint(id); tell(id)
}
async function call(id: string, what: string, b: Record<string, unknown>): Promise<{ ok: boolean; why?: string; rid?: number; plan?: Plan; files?: FileCh[]; left?: string[]; results?: { key: string; ok: boolean; why: string }[] }> {
  const s = of(id); s.busy = what; s.err = ''; s.note = ''; paint(id, true)
  try { const r = await postJson('/api/review', { rid: s.rv?.active?.id ?? s.rv?.last?.id, ...b, do: what.replace(/^reply\d+$/, 'reply'), pr: id }); const j = await r.json(); if (!j.ok) s.err = j.why || 'That did not work.'; return j } catch { s.err = 'Cortex did not answer.'; return { ok: false } } finally { s.busy = ''; paint(id, true) }
}
const who = (w?: { name: string; at: number; n: number }) => (w ? `<em class="who" title="Changed this file last on the target branch${w.at ? ', ' + new Date(w.at).toLocaleDateString() : ''}. ${w.n} ${w.n === 1 ? 'person has' : 'people have'} changed it before.">${li('time', 10)}${esc(w.name.split(' ')[0] ?? w.name)}</em>` : '')
/** Who changed each of these files last on the target branch, for the chip on a file. Read only; a file that is new there has none. */
async function whoLast(id: string, paths: string[]): Promise<void> {
  const s = of(id); try { const j = await (await postJson('/api/pr', { do: 'owners', pr: id, paths: paths.slice(0, 24) })).json() as { ok: boolean; files?: { path: string; people?: { name: string; at?: number; n?: number }[] }[] }; if (!j.ok) return
    for (const f of j.files ?? []) { const top = [...(f.people ?? [])].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]; if (top?.name) s.last[f.path] = { name: top.name, at: top.at ?? 0, n: (f.people ?? []).length } } paint(id) } catch { /* the chip is then left out */ }
}
async function readChanges(id: string): Promise<void> { const s = of(id); s.ch = undefined; s.chErr = ''; paint(id); const r = await call(id, 'changes', {}); if (r.ok && r.files) { s.ch = { files: r.files, left: r.left ?? [] }; if (r.files.length <= 3) r.files.forEach((f) => s.open.add(f.path)); void whoLast(id, r.files.map((f) => f.path)) } else { s.ch = null; s.chErr = r.why || '' } s.err = ''; paint(id, true); tell(id) }
async function preview(id: string): Promise<void> {
  const s = of(id); let rid = s.rv?.last?.id; if (!rid) { const m = await call(id, 'manual', {}); if (!m.ok) return; rid = m.rid; await load(id) }
  const r = await call(id, 'preview', { rid }); if (r.ok && r.plan) { s.plan = r.plan; s.pick = new Set(r.plan.items.filter((i) => !i.posted && !i.outdated).map((i) => i.key)); s.vote = '' } paint(id, true); tell(id)
}
/** Fill every review slot on the page (the drawer and the Reviews screen call this after they draw), and keep one that is running up to date. */
export function fillReview(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-rvhost]').forEach((e) => { const id = e.dataset.rvhost; if (!id) return; const s = of(id), n = html(id, e.classList.contains('wide')); e.classList.toggle('full', s0(id)); if (e.dataset.sig !== n || !e.innerHTML) { e.dataset.sig = n; e.innerHTML = n } if (Date.now() - s.at > 4000) void load(id); if (s.tab === 'changes' && s.ch === undefined && !s.busy) void readChanges(id) })
}
export const reviewSlot = (id: string): string => `<div class="rvhost" data-rvhost="${esc(id)}"></div>`
// Escape leaves the full screen of the changes, before anything else hears it
addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; for (const [id, s] of all) if (s.full) { s.full = false; paint(id, true); tell(id); e.stopImmediatePropagation() } }, true)
setInterval(() => { for (const e of hosts()) { const id = e.dataset.rvhost!, s = of(id); if (!s.busy && Date.now() - s.at > (s.rv?.active ? 2500 : 20000)) void load(id) } }, 1500)

document.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement, host = t.closest?.<HTMLElement>('[data-rvhost]'); if (!host) return; const id = host.dataset.rvhost!, s = of(id)
  if (t.dataset.rvpick !== undefined) { if (t.checked) s.pick.add(t.dataset.rvpick); else s.pick.delete(t.dataset.rvpick); paint(id, true) }
  if (t.dataset.rvauto !== undefined) { s.busy = 'auto'; void postJson('/api/pr', { do: 'auto', pr: id, on: t.checked }).then((r) => r.json()).then((j: { ok: boolean; why?: string }) => { s.err = j.ok ? '' : j.why || 'That did not work.'; s.note = j.ok ? (t.checked ? 'Cortex will review this again on every push.' : 'Switched off.') : '' }).catch(() => { s.err = 'Cortex did not answer.' }).finally(() => { s.busy = ''; s.at = 0; void load(id) }) }
  if (t.dataset.rvseen !== undefined) { if (t.checked) { s.seen.add(t.dataset.rvseen); s.open.delete(t.dataset.rvseen) } else s.seen.delete(t.dataset.rvseen); keep(id); paint(id, true); tell(id) }
  if (t.dataset.rvopt === 'withNotes' || t.dataset.rvopt === 'hideTests') { s[t.dataset.rvopt] = t.checked; paint(id, true) }
})
// what you are writing is kept as you type, so drawing again never loses it
document.addEventListener('input', (e) => {
  const t = e.target as HTMLTextAreaElement, host = t.closest?.<HTMLElement>('[data-rvhost]'); if (!host) return; const id = host.dataset.rvhost!, s = of(id)
  if (t.dataset.rvdraft !== undefined) s.draft = t.value; else if (t.dataset.rvgen !== undefined) s.gen = t.value; else if (t.dataset.rved) s.ed[t.dataset.rved] = t.value; else if (t.dataset.rvreply) s.reply[t.dataset.rvreply] = t.value; else if (t.dataset.rvff !== undefined) { s.ff = t.value.trim().toLowerCase(); paint(id, true) }
})
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement, host = t.closest<HTMLElement>('[data-rvhost]'); if (!host || t.closest('button, textarea, input, label, .rvbox, .rvnote')) return
  const l = t.closest<HTMLElement>('[data-rvline]'); if (!l) return; const id = host.dataset.rvhost!, s = of(id); if (s.at2 !== l.dataset.rvline) { s.at2 = l.dataset.rvline!; s.draft = '' } paint(id, true); host.querySelector<HTMLTextAreaElement>('[data-rvdraft]')?.focus()
})
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rvhost] button'); if (!b) return; const host = b.closest<HTMLElement>('[data-rvhost]')!, id = host.dataset.rvhost!, s = of(id), d = b.dataset
  const force = () => { paint(id, true); tell(id) }
  if (d.rvfull !== undefined) return void dispatchEvent(new CustomEvent('cortex:review-open', { detail: id }))
  if (d.rvtab) return setReviewTab(id, d.rvtab as Tab)
  if (d.rvgoto) { const i = d.rvgoto.lastIndexOf(':'); return setReviewTab(id, 'changes', d.rvgoto.slice(0, i), Number(d.rvgoto.slice(i + 1)) || undefined) }
  if (d.rvfile) { if (s.open.has(d.rvfile)) s.open.delete(d.rvfile); else s.open.add(d.rvfile); return force() }
  if (d.rvdo === 'expand' || d.rvdo === 'collapse') { for (const f of (s.ch?.files ?? []).filter((f) => pass(s, f))) { if (d.rvdo === 'expand') s.open.add(f.path); else s.open.delete(f.path) } return force() }
  if (d.rvdo === 'hidetests') { s.hideTests = !s.hideTests; return force() }
  if (d.rvdo === 'full') { s.full = !s.full; return force() }
  if (d.rvgrp) { s.grp = d.rvgrp; if (s.grp === 'commit' && !s.cf) { s.cf = undefined; void postJson('/api/pr', { do: 'commitfiles', pr: id }).then((r) => r.json()).then((j: { ok: boolean; commits?: Cf[] }) => { s.cf = j.ok && j.commits ? j.commits : null }).catch(() => { s.cf = null }).finally(() => paint(id, true)) } return force() }
  if (d.rvedit) { const f = (s.rv?.last?.findings ?? []).find((x) => x.id === d.rvedit); if (!f) return; s.editing = f.id; s.dropAt = ''; s.ed = { title: f.title, failure: f.failure, fix: f.fix }; return force() }
  if (d.rvdo === 'noedit') { s.editing = ''; return force() }
  if (d.rvdo === 'saveedit') return void call(id, 'edit', { fid: s.editing, title: s.ed.title ?? '', failure: s.ed.failure ?? '', fix: s.ed.fix ?? '' }).then((r) => { if (r.ok) s.editing = ''; return load(id) })
  if (d.rvdropat) { s.dropAt = s.dropAt === d.rvdropat ? '' : d.rvdropat; return force() }
  if (d.rvdo === 'nodrop') { s.dropAt = ''; return force() }
  if (d.rvdropwhy !== undefined) { const i = d.rvdropwhy.indexOf(':'), fid = d.rvdropwhy.slice(0, i), why = d.rvdropwhy.slice(i + 1); s.dropAt = ''; return void call(id, 'mark', { fid, state: 'drop', why }).then(() => load(id)) }
  if (d.rvdo === 'nextun') { const n = (s.ch?.files ?? []).find((f) => pass(s, f) && !s.seen.has(f.path)); if (n) { const ff = s.ff; setReviewTab(id, 'changes', n.path); s.ff = ff } return }
  // a private note never leaves this computer
  if (d.rvdo === 'priv') { const t = s.draft.trim(); if (t && s.at2 && s.at2 !== ':0') { s.priv[s.at2] = t.slice(0, 2000); keep(id); s.at2 = ''; s.draft = '' } return force() }
  if (d.rvunpriv) { delete s.priv[d.rvunpriv]; keep(id); return force() }
  if (d.rvtf) { s.tf = d.rvtf; return force() }
  if (d.rvdo === 'reload') { s.at = 0; s.busy = 'reload'; paint(id, true); return void load(id).finally(() => { s.busy = ''; paint(id, true) }) }
  if (d.rvdo === 'gen') { const t = s.gen.trim(); if (!t) return void host.querySelector<HTMLTextAreaElement>('[data-rvgen]')?.focus(); return void call(id, 'note', { file: '', line: 0, text: t }).then((r) => { if (r.ok) { s.gen = ''; s.note = 'Added to your drafts. It is posted when you press Post.' } return load(id) }) }
  if (d.rvdo === 'rechanges') return void readChanges(id)
  if (d.rvdo === 'general') { s.at2 = ':0'; s.draft = ''; force(); return void host.querySelector<HTMLTextAreaElement>('[data-rvdraft]')?.focus() }
  if (d.rvdo === 'nonote') { s.at2 = ''; s.draft = ''; return force() }
  if (d.rvdo === 'note') { const i = s.at2.lastIndexOf(':'), file = s.at2.slice(0, i), line = Number(s.at2.slice(i + 1)); return void call(id, 'note', { file, line, text: s.draft }).then((r) => { if (r.ok) { s.at2 = ''; s.draft = '' } return load(id) }) }
  if (d.rvunnote) return void call(id, 'unnote', { fid: d.rvunnote }).then(() => load(id))
  if (d.rvmore) { if (s.more.has(d.rvmore)) s.more.delete(d.rvmore); else s.more.add(d.rvmore); return force() }
  if (d.rvreplyat) { s.replyAt = d.rvreplyat; force(); return void host.querySelector<HTMLTextAreaElement>('[data-rvreply]')?.focus() }
  if (d.rvdo === 'noreply') { s.replyAt = ''; return force() }
  // these two write to Azure at once, on this press: a reply in a thread, and resolving or reopening it
  if (d.rvsend) { const tid = d.rvsend; return void call(id, 'reply' + tid, { tid: Number(tid), text: s.reply[tid] ?? '' }).then((r) => { if (r.ok) { delete s.reply[tid]; s.replyAt = ''; s.note = 'Your reply is on Azure.' } s.at = 0; return load(id) }) }
  if (d.rvresolve !== undefined) { const [tid, open] = d.rvresolve.split(':'); return void call(id, 'resolve', { tid: Number(tid), open: open === 'open' }).then((r) => { if (r.ok) s.note = open === 'open' ? 'The thread is open again.' : 'The thread is resolved.'; return load(id) }) }
  if (d.rvstart) return void call(id, 'start', { mode: d.rvstart }).then(() => { s.plan = null; s.tab = 'review'; return load(id) })
  if (d.rvmark !== undefined) { const [fid, state] = d.rvmark.split(':'); return void call(id, 'mark', { fid, state }).then(() => load(id)) }
  if (d.rvadopt) return void call(id, 'adopt', { sid: d.rvadopt }).then((r) => { if (r.ok) s.note = 'Added to your review post as a comment that does not block.'; return load(id) })
  if (d.rvdo === 'cancel') return void call(id, 'cancel', {}).then(() => load(id))
  if (d.rvdo === 'back') { s.plan = null; s.err = ''; return force() }
  if (d.rvvote2 !== undefined) { s.vote = d.rvvote2; return force() }
  if (d.rvdo === 'preview') return void preview(id)
  // the one thing here that writes comments and a vote to Azure: only what is ticked on the screen you are looking at, and only on this press
  if (d.rvdo === 'post') return void call(id, 'post', { keys: [...s.pick], vote: s.vote ? Number(s.vote) : null, confirm: true }).then((r) => {
    if (!r.ok || !r.results) return; const bad = r.results.filter((x) => !x.ok), good = r.results.length - bad.length
    s.note = good ? `Posted to Azure: ${good} of ${r.results.length}.` : ''; s.err = bad.length ? `Not posted: ${bad.map((x) => (x.key === 'vote' ? 'your vote' : x.key) + (x.why ? ' (' + x.why + ')' : '')).join('; ')}` : ''; s.plan = null; return load(id)
  })
})
