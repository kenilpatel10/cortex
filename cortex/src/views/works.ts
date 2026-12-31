import { patch } from '../ui/patch'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { register } from './registry'
import { liveTerm } from '../ui/liveterm'
import { job, onJobs } from '../core/jobs'
import { onWorks, pack, pullPack, pullWorks, repoFor, startWorks, workDo, workItem, workPlaces, workRoute, works } from '../core/works'
import type { Repo, StepState, WItem, WStep } from '../core/works'

/** Works: any piece of work (a bug, an improvement, a question, tests, docs, any other job) as one row, grouped by what you must do next. The track on a row has one segment per stage, and a segment fills only when the evidence for that stage was accepted. Opening a row shows its steps as a rail: the principles behind each, the evidence, the decisions and its terminal. */
const ICON: Record<StepState, string> = { todo: 'circle', done: 'check-circle', skipped: 'next', blocked: 'help', rejected: 'alert', waiting: 'clock' }
const WORD: Record<StepState, string> = { todo: 'Not done yet', done: 'Accepted', skipped: 'Skipped, with a reason', blocked: 'Needs you', rejected: 'Not accepted', waiting: 'Written, waiting for the step before it' }
const STAGES: [string, string][] = [['understand', 'Understand'], ['reproduce', 'Reproduce'], ['fix', 'Change'], ['prove', 'Prove'], ['review', 'Review']]
const ago = (t?: number) => { if (!t) return ''; const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago` }
const LISTY = /^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+|[A-Z]{1,5}-\d{1,5}\b|#\d{2,7}\b)/
/** How many separate items a paste holds. A list is nothing but entries (one heading line above them is allowed); a long prompt with paragraphs and bullets in it is one item. The bridge has the same rule in works/route.mjs. */
const entries = (t: string) => { const lines = t.split('\n').filter((l) => l.trim()), n = lines.filter((l) => LISTY.test(l) && l.trim().length > 8).length; return n >= 2 && n >= lines.length - 1 ? n : 1 }
/** One project of an item, in order: the first is where its terminal opens. `change` gives it a branch folder of its own, `read` leaves it as it is. */
type Pick = { name: string; mode: 'change' | 'read' }
const picksOf = (i: WItem): Pick[] => i.project ? [{ name: i.project, mode: 'change' }, ...(i.edits ?? []).map((name): Pick => ({ name, mode: 'change' })), ...(i.also ?? []).map((name): Pick => ({ name, mode: 'read' }))] : []
const bodyOf = (p: Pick[]) => ({ project: p[0]?.name ?? '', edits: p.slice(1).filter((x) => x.mode === 'change').map((x) => x.name), also: p.slice(1).filter((x) => x.mode === 'read').map((x) => x.name) })
const others = (i: WItem) => (i.edits?.length ?? 0) + (i.also?.length ?? 0)
const where = (i: WItem) => i.project + (others(i) ? ` + ${others(i)} more` : '')
const changes = (kind: string) => pack()?.playbooks.find((p) => p.name === kind)?.changes ?? true
const place = (n: string) => workPlaces().find((p) => p.name === n)
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const title = (k: string) => pack()?.playbooks.find((p) => p.name === k)?.title ?? k[0]!.toUpperCase() + k.slice(1)
const ok = (s: WStep) => s.state === 'done' || s.state === 'skipped'
const current = (i: WItem) => i.steps.find((s) => !ok(s))
const count = (i: WItem) => i.steps.filter(ok).length
const own = (n: number) => `${n} rule${n === 1 ? '' : 's'} of its own`
/** Where it stands, in plain words. */
function line(i: WItem): string {
  if (i.fail) return 'Could not start: ' + i.fail
  if (i.state === 'new') return i.project ? 'Waiting for Start' : 'Choose its project, then start'
  if (i.state === 'ready') return 'Every step has accepted evidence'
  if (i.state === 'done') return 'Accepted ' + ago(i.readyAt)
  if (i.asks) return 'Its terminal is asking: ' + i.asks
  const s = current(i); if (!s) return ''
  if (s.state === 'blocked') return s.note
  if (s.state === 'rejected') return 'Evidence not accepted: ' + s.note
  return s.title
}
/** The sign-off track: one segment per stage. Filled when every step of the stage is accepted. */
function track(i: WItem): string {
  const used = STAGES.filter(([k]) => i.steps.some((s) => s.stage === k)), cur = current(i)
  const seg = used.map(([k, name]) => { const ss = i.steps.filter((s) => s.stage === k), c = ss.every(ok) ? 'done' : ss.some((s) => s.state === 'rejected') ? 'bad' : ss.some((s) => s.state === 'blocked') ? 'warn' : cur?.stage === k && i.state !== 'new' ? 'now' : ''; return `<i class="${c}" title="${name}: ${ss.filter(ok).length} of ${ss.length} accepted"></i>` }).join('')
  const label = i.state === 'new' ? 'Not started' : i.state === 'ready' || i.state === 'done' ? 'Signed off' : STAGES.find(([k]) => k === cur?.stage)?.[1] ?? ''
  return `<span class="wktrack"><span class="wktl"><b>${label}</b><em>${count(i)}/${i.steps.length}</em></span><span class="wkseg">${seg}</span></span>`
}
type Group = 'needs' | 'ready' | 'going' | 'new' | 'done'
const GROUPS: [Group, string, string][] = [['needs', 'Needs you', 'Nothing moves on these until you answer'], ['ready', 'Ready for your review', 'Every step has accepted evidence'], ['going', 'Under way', 'A Claude terminal is working these'], ['new', 'Waiting to start', 'Nothing is opened until you press Start'], ['done', 'Accepted', '']]
const groupOf = (i: WItem): Group => i.state === 'blocked' || (i.asks && i.state === 'working') ? 'needs' : i.state === 'ready' ? 'ready' : i.state === 'working' ? 'going' : i.state === 'done' ? 'done' : 'new'
function row(i: WItem, sel: string): string {
  const g = groupOf(i), rej = current(i)?.state === 'rejected', tone = i.fail || rej ? 'bad' : g === 'needs' ? 'warn' : g === 'ready' || g === 'done' ? 'ok' : g === 'going' ? 'now' : ''
  const act = g === 'new' ? (i.project ? `<button class="wkb pri" data-start="${i.id}">Start</button>` : '<span class="wkb ghost">Choose project</span>') : g === 'ready' ? '<span class="wkb pri">Review</span>' : g === 'needs' ? (i.asks ? `<button class="wkb pri" data-term="${i.id}">Open terminal</button>` : '<span class="wkb pri">Answer</span>') : ''
  return `<li><div class="wkrow${i.id === sel ? ' on' : ''}" data-id="${i.id}" role="button" tabindex="0"><i class="wkdot ${tone}"></i><span class="wkmain"><b>${esc(i.title)}</b><small><span>${esc(title(i.kind))}</span>${i.project ? `<span${others(i) ? ` title="${esc(picksOf(i).map((p, n) => p.name + (n === 0 ? '' : p.mode === 'change' && changes(i.kind) ? ' (changed too)' : ' (read only)')).join('\n'))}"` : ''}>${esc(where(i))}</span>` : ''}<span class="${tone === 'bad' || tone === 'warn' ? tone : ''}">${esc(line(i))}</span></small></span>${track(i)}<span class="wkact">${act}</span></div></li>`
}

function stepHtml(s: WStep, n: number, open: boolean, reps: Repo[]): string {
  const pr = pack()?.principles ?? [], hr = reps.flatMap((r) => r.principles)
  const tags = (names: string[], from: { name: string; rule: string }[]) => names.map((p) => `<span class="${s.named?.includes(p) ? 'used' : ''}" title="${esc(from.find((x) => x.name === p)?.rule ?? '')}">${esc(p)}</span>`).join('')
  const state = s.state === 'todo' ? (s.must ? '' : 'May be skipped') : WORD[s.state] + (s.at && s.state === 'done' ? ' · ' + ago(s.at) : '')
  return `<details class="wks ${s.state}"${open ? ' open' : ''}><summary><i>${li(ICON[s.state], 16)}</i><b>${n}. ${esc(s.title)}</b><span>${esc(state)}</span></summary><div class="wksb">`
    + (s.note && s.state !== 'rejected' && s.state !== 'blocked' ? `<p class="wkn">${esc(s.note)}</p>` : '')
    + `<dl><dt>Principles</dt><dd class="wktags">${tags(s.principles, pr)}</dd>`
    + (s.house?.length ? `<dt>${esc(reps.length === 1 ? reps[0]!.title : 'Project rules')}</dt><dd class="wktags">${tags(s.house, hr)}</dd>` : '')
    + (s.skills.length ? `<dt>Skills</dt><dd>${s.skills.map(esc).join(', ')}</dd>` : '')
    + `<dt>Must show</dt><dd>${s.needs.map(esc).join(', ')}</dd></dl>`
    + (s.evidence ? `<pre>${esc(s.evidence)}</pre>` : '') + '</div></details>'
}
/** The chosen projects as chips, for the box where a new item is written. */
function chipsHtml(p: Pick[], ch: boolean): string {
  return p.map((x, n) => `<span class="wkpc"><b title="${esc(place(x.name)?.dir ?? '')}">${esc(x.name)}</b>${n === 0 ? `<em>${ch ? 'Works here' : 'Opens here'}</em>` : ch ? `<button type="button" class="wkpm" data-pm="${esc(x.name)}" data-mode="${x.mode === 'change' ? 'read' : 'change'}" title="${x.mode === 'change' ? 'It gets its own branch folder here too. Press to only read it' : 'Read where it is, nothing is changed. Press to change it too'}">${x.mode === 'change' ? 'Changes' : 'Read only'}</button>` : '<em>Read only</em>'}<button type="button" class="wkpx" data-px="${esc(x.name)}" aria-label="Remove ${esc(x.name)}">${li('x', 12)}</button></span>`).join('')
    + `<button type="button" class="wkb ghost wkpa" data-pa aria-haspopup="listbox">${li('folder', 16)}${p.length ? 'Add project' : 'Choose projects'}</button>`
}
/** The projects of an item, one row each: what happens there, the rules it brings, and what git says once it runs. */
function projHtml(i: WItem): string {
  const p = picksOf(i), ch = changes(i.kind), fresh = i.state === 'new'
  const rows = p.map((x, n) => {
    const pl = place(x.name), rp = repoFor(pack(), x.name), g = i.git?.each?.find((e) => e.name === x.name)
    const at = fresh ? '' : n === 0 ? (i.own ? i.folder : '') : i.parts?.find((q) => q.name === x.name)?.folder
    const sub = [at || pl?.dir, rp ? own(rp.principles.length) : 'common principles only', pl && pl.copies > 1 ? `${pl.copies} folders have this name, this one is used` : ''].filter(Boolean).map((s) => esc(s!)).join(' · ')
    const did = n === 0 ? (i.own ? 'Changed on its branch' : 'Terminal opened here') : i.parts?.some((q) => q.name === x.name) ? 'Changed on the same branch' : 'Read only'
    const side = fresh
      ? (n === 0 ? `<em>${ch ? 'Terminal opens here' : 'Terminal opens here, read only'}</em>` : (ch ? `<span class="wkseg2" role="group" aria-label="What happens in ${esc(x.name)}"><button data-pm="${esc(x.name)}" data-mode="change" aria-pressed="${x.mode === 'change'}">Changes</button><button data-pm="${esc(x.name)}" data-mode="read" aria-pressed="${x.mode === 'read'}">Read only</button></span>` : '<em>Read only</em>') + `<button class="wkb ghost sm" data-pu="${esc(x.name)}" title="Open the terminal in this project">Open here</button>`) + `<button class="wkx sm" data-px="${esc(x.name)}" aria-label="Remove ${esc(x.name)}">${li('x', 14)}</button>`
      : `<em>${did}</em>` + (g ? `<span class="wkmono${g.pushed ? ' bad' : ''}">${plural(g.files, 'file')}, ${plural(g.commits, 'commit')}${g.pushed ? ', pushed' : ''}</span>` : '')
    return `<div class="wkpr"><b>${esc(x.name)}</b><div class="wkprs">${side}</div><small>${sub}</small></div>`
  }).join('')
  return `<section><h4>Projects<em>${p.length || ''}</em></h4>${p.length ? `<div class="wkprl">${rows}</div>` : ''}`
    + (fresh ? `<div class="wkpadd"><button class="wkb" data-pa aria-haspopup="listbox">${li('folder', 16)}${p.length ? 'Add project' : 'Choose projects'}</button><small>${p.length ? (ch ? 'The terminal opens in the first one. A project set to Changes gets the same branch in its own folder; one set to Read only is read where it is.' : 'This playbook changes nothing: every project is read where it is.') : 'It cannot start without a project.'}</small></div>` : '') + '</section>'
}
function detailHtml(i: WItem, st: { drop: boolean; back: boolean; msg: string; term: boolean }): string {
  const j = i.job ? job(i.job) : undefined, t = j?.live.term?.state, cur = current(i), pb = pack()?.playbooks ?? [], f: [string, string][] = []
  const reps = (i.repos ?? (i.repo ? [i.repo] : [])).map((n) => pack()?.repos.find((r) => r.name === n)).filter((r): r is Repo => !!r)
  if (i.branch) f.push(['Branch', `<span class="wkmono" title="${esc([i.folder ?? '', ...(i.parts ?? []).map((p) => p.folder)].join('\n'))}">${esc(i.branch)}</span>`])
  if (i.git) f.push(['Changes', `<span title="${esc(i.git.names.join('\n'))}">${plural(i.git.files, 'file')}, ${plural(i.git.commits, 'commit')}</span>`], ['Pushed', i.git.pushed ? '<span class="bad">Yes, a branch left this computer</span>' : 'No, nothing left this computer'])
  if (t) f.push(['Terminal', i.asks ? '<span class="warn">Waiting on a question</span>' : t === 'working' ? 'Claude is working' : t === 'waiting' ? 'Waiting for you' : t === 'closed' ? 'Closed' : 'Idle'])
  const acts: string[] = []
  if (i.state === 'new') acts.push(`<button class="wkb pri" data-a="start"${i.project ? '' : ' disabled'}>${li('play', 16)}Start</button>`)
  if (i.state === 'ready') acts.push(`<button class="wkb pri" data-a="accept">${li('check', 16)}Accept</button>`)
  if (i.state === 'ready' || i.state === 'done') acts.push(`<button class="wkb" data-a="back">${li('undo', 16)}Send back</button>`)
  if (i.tile) acts.push(`<button class="wkb" data-a="focus" aria-pressed="${st.term}">${li('term', 16)}${st.term ? 'Hide terminal' : 'Show terminal'}</button>`)
  acts.push(`<span class="wksp"></span><button class="wkb ghost${st.drop ? ' bad' : ''}" data-a="drop">${st.drop ? 'Press again to drop' : 'Drop'}</button>`)
  return `<header><div><h3>${esc(i.title)}</h3><p>${esc(title(i.kind))}${i.project ? ' · ' + esc(where(i)) : ''} · added ${ago(i.at)}</p></div><button class="wkx" data-a="close" aria-label="Close">${li('x', 16)}</button></header><div class="wksc">`
    + `<div class="wka">${acts.join('')}</div>` + (cur && (cur.state === 'rejected' || cur.state === 'blocked') && cur.note ? `<div class="wknow ${cur.state === 'rejected' ? 'bad' : 'warn'}"><b>${cur.state === 'rejected' ? 'Evidence not accepted' : 'Waiting for your answer'} · step ${i.steps.indexOf(cur) + 1}, ${esc(cur.title.toLowerCase())}</b><span>${esc(cur.note)}</span><small>${cur.state === 'rejected' ? 'The worker was told and will write it again' : 'Answer in the box below and the worker carries on'}</small></div>` : '')
    + (i.asks ? `<div class="wknow warn"><b>Its terminal is asking a question</b><span>${esc(i.asks)}</span><small>Nothing is being done until you answer it there. Cortex does not answer such questions for you.</small></div>` : '')
    + (st.msg ? `<p class="wkn bad">${esc(st.msg)}</p>` : '') + (i.fail ? `<p class="wkn bad">${esc(i.fail)}</p>` : '')
    + (st.back ? `<form class="wksay" data-f="back"><input name="t" placeholder="What is wrong with it" autocomplete="off" aria-label="Reason for sending back"><button class="wkb">Send back</button></form>` : i.tile && i.state !== 'done' ? `<form class="wksay" data-f="say"><input name="t" placeholder="Tell the worker" autocomplete="off" aria-label="Message for the worker"><button class="wkb">Send</button></form>` : '')
    + `<section><h4>What was asked</h4><p class="wktext">${esc(i.text)}</p></section>`
    + (i.state === 'new' ? `<section><h4>Playbook</h4><div class="wkset"><select data-set="kind" aria-label="Playbook">${pb.map((p) => `<option value="${esc(p.name)}"${p.name === i.kind ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</select><small>${esc(pb.find((p) => p.name === i.kind)?.for ?? '')} · ${changes(i.kind) ? 'works on its own branch' : 'changes nothing'}</small></div><p class="wkwhy">${i.why === 'you chose it' ? 'Chosen by you' : 'Chosen because ' + esc(i.why)}</p></section>` : '')
    + (i.state === 'new' || i.project ? projHtml(i) : '')
    + (f.length ? `<section><dl class="wkfacts">${f.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></section>` : '')
    + `<section><h4>Steps<em>${count(i)} of ${i.steps.length} accepted</em></h4><div class="wkrail">${i.steps.map((s, n) => stepHtml(s, n + 1, s === cur || s.state === 'rejected' || s.state === 'blocked', reps)).join('')}</div></section>`
    + (i.log?.length ? `<section><h4>Decisions<em>${i.log.length}</em></h4><div class="wklog">${i.log.map((l) => `<div><small>${esc(l.at)} · ${esc(l.step)}${l.result ? ' · ' + esc(l.result) : ''}</small><b>${esc(l.decision)}</b>${l.reason ? `<span>${esc(l.reason)}</span>` : ''}${l.evidence ? `<code>${esc(l.evidence)}</code>` : ''}</div>`).join('')}</div></section>` : '')
    + (j?.live.reply ? `<section><h4>Last words from the terminal</h4><p class="wktext">${esc(j.live.reply)}</p></section>` : '') + '</div>'
}
type Tab = 'playbooks' | 'principles' | 'projects'
/** The library: what the works are made of. Three shelves: the playbooks, the principles every project shares, and each project's own rules. */
function libHtml(tab: Tab, repo: string): string {
  const p = pack(); if (!p) return '<div class="wklh"><h3>Library</h3></div><p class="wklead">Loading</p>'
  const none = workPlaces().map((x) => x.name).filter((n) => !repoFor(p, n)), tabs: [Tab, string, number][] = [['playbooks', 'Playbooks', p.playbooks.length], ['principles', 'Common principles', p.principles.length], ['projects', 'Project rules', p.repos.length]]
  const head = `<div class="wklh"><h3>Library</h3><div class="wktabs" role="tablist">${tabs.map(([k, n, c]) => `<button role="tab" aria-selected="${k === tab}" data-tab="${k}">${n}<em>${c}</em></button>`).join('')}</div><span class="wksp"></span><button class="wkx" data-a="close" aria-label="Close">${li('x', 16)}</button></div>`
    + (p.problems.length ? `<p class="wkn bad">The pack has problems: ${esc(p.problems.join('; '))}</p>` : '')
  const rule = (x: { name: string; when: string; rule: string; check: string }, foot = '') => `<article class="wkcard"><h5>${esc(x.name)}</h5><p class="wkwhen">When ${esc(x.when)}</p><p>${esc(x.rule).replace(/\n/g, '<br>')}</p><dl><dt>Checked by</dt><dd>${esc(x.check)}</dd>${foot}</dl></article>`
  if (tab === 'playbooks') return head + '<p class="wklead">One playbook per kind of work. There are no roles: one worker does every step. Each step names the principles that decide how it is done and what its evidence must show before the item moves on.</p>'
    + `<div class="wkgrid">${p.playbooks.map((b) => `<article class="wkcard"><h5>${esc(b.title)}</h5><p class="wkwhen">For ${esc(b.for)} · ${b.changes ? 'works on its own branch' : 'changes nothing'}</p><ol class="wkol">${b.steps.map((s) => `<li><b>${esc(s.title)}</b><small>${esc(s.stage)}${s.must ? '' : ', may be skipped'} · must show ${esc(s.needs.join(', ').toLowerCase())}</small><small class="wktags">${s.principles.map((x) => `<span>${esc(x)}</span>`).join('')}</small></li>`).join('')}</ol></article>`).join('')}</div>`
  if (tab === 'principles') return head + '<p class="wklead">These hold in every project. Each says when it applies and how a reviewer can see it was followed. A step is accepted only when its evidence names the principle that shaped it.</p>'
    + `<div class="wkgrid three">${p.principles.map((x) => rule(x)).join('')}</div>`
  const r = p.repos.find((x) => x.name === repo) ?? p.repos[0]
  return head + '<p class="wklead">Each project adds its own rules on top of the common ones, taken from that project\'s own instruction files. The worker gets them when an item starts there, and the last step must go through them one by one.</p>'
    + (p.repos.length > 1 ? `<div class="wktabs wrap">${p.repos.map((x) => `<button aria-selected="${x.name === r?.name}" data-repo="${esc(x.name)}">${esc(x.title)}<em>${x.principles.length}</em></button>`).join('')}</div>` : '')
    + (r ? `<section class="wkrepo"><header><h4>${esc(r.title)}</h4><p>${esc(r.name)}${r.stack ? ' · ' + esc(r.stack) : ''}</p></header><div class="wkrtop">${r.commands.length ? `<div><h5>Commands</h5><dl>${r.commands.map((c) => `<dt>${esc(c.name)}</dt><dd class="wkmono">${esc(c.run)}</dd>`).join('')}</dl></div>` : ''}${r.never.length ? `<div><h5>Never here</h5><ul>${r.never.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}</div><div class="wkgrid three">${r.principles.map((x) => rule(x, `<dt>Applies in</dt><dd>${esc(x.stages.join(', '))}</dd><dt>From</dt><dd class="wkmono">${esc(x.from)}</dd>`)).join('')}</div></section>` : '<p class="wklead">No project has rules of its own yet.</p>')
    + (none.length ? `<p class="wklead">Without rules of their own (common principles and the project's own CLAUDE.md only): ${none.map(esc).join(', ')}</p>` : '')
}
const EXAMPLES = ['the save button stays grey after editing a note', 'add a copy button next to the ticket id', 'why does the ticket list reload twice when a filter changes', 'write unit tests for the date helper', 'upgrade the build tool to its newest version']
const emptyHtml = () => `<div class="wkempty"><h3>Send any piece of work through here</h3><ol><li><b>Describe it</b><span>A bug, an improvement, a question, tests, docs or any other job. The words choose the playbook, and you can change it.</span></li><li><b>Choose its projects</b><span>One or several, such as frontend and backend. Each is changed on its own branch or only read, as you set it.</span></li><li><b>Start, then review</b><span>One Claude terminal works it step by step, by the common principles and each project's own rules. A step counts only when its evidence was accepted, and nothing is pushed before you say so.</span></li></ol><p>Try one of these</p><div class="wkex">${EXAMPLES.map((e) => `<button class="wkb" data-ex="${esc(e)}">${esc(e)}</button>`).join('')}</div></div>`

register({
  parked: 'brain', id: 'works', name: 'Works', icon: 'list', particleShape: 'board', minGPU: 0, supportsMobile: true, needs: ['hive'], roles: ['admin', 'lead'],
  mount({ root }) {
    const el = h('div', 'wkv'); root.appendChild(el)
    el.innerHTML = `<div class="wktop"><h2>Works</h2><p></p><span class="wksp"></span><button class="wkb" data-a="pack">${li('list', 16)}Library</button></div>`
      + `<form class="wkin"><textarea name="t" rows="1" placeholder="Describe the work: a bug, an improvement, a question, tests, docs or any other job" aria-label="New item"></textarea><div class="wkinf"><select name="k" aria-label="Playbook"><option value="">Playbook from the words</option></select><div class="wkpicks"></div><span class="wksp"></span><button type="button" class="wkb ghost wkone" hidden>Add as one item</button><button class="wkb pri">${li('plus', 16)}<span>Add</span></button></div></form><p class="wkhint">Enter adds it · Shift and Enter for a new line · a pasted prompt stays one item · a plain list adds one item per line</p>`
      + `<div class="wkpick" hidden><input type="text" placeholder="Find a project" aria-label="Find a project" autocomplete="off" spellcheck="false"><ul role="listbox" aria-multiselectable="true" aria-label="Projects"></ul><footer><span></span><button type="button" class="wkb" data-pd>Done</button></footer></div>`
      + `<div class="wkbody"><div class="wklist"></div><aside class="wkside" hidden><div class="wkdet"></div><div class="wktermbox" hidden><div class="wktbar"><b>Terminal</b><span>Connecting</span><span class="wksp"></span><button class="wkb ghost" data-a="termfull">Open in Terminals</button><button class="wkx" data-a="focus" aria-label="Hide terminal">${li('x', 16)}</button></div><div class="wkterm"></div></div></aside><div class="wklib" hidden></div></div>`
    const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!, list = q('.wklist'), side = q('.wkside'), detEl = q('.wkdet'), tbox = q('.wktermbox'), thost = q('.wkterm'), tsay = q('.wktbar span'), lib = q('.wklib'), sum = q('.wktop p'), hint = q<HTMLParagraphElement>('.wkhint'), form = q<HTMLFormElement>('.wkin'), ta = q<HTMLTextAreaElement>('.wkin textarea'), ksel = q<HTMLSelectElement>('.wkin select'), pbox = q('.wkpicks'), pick1 = q('.wkpick'), pin = q<HTMLInputElement>('.wkpick input'), pul = q('.wkpick ul'), pfoot = q('.wkpick footer span'), addTxt = q('.wkin .pri span'), oneBtn = q<HTMLButtonElement>('.wkone')
    const HINT = hint.textContent ?? ''
    let adding = false, asOne = false, sel = localStorage.getItem('cortex.wk.sel') ?? '', showPack = false, tab: Tab = 'playbooks', repoSel = '', det: WItem | null = null, stamp = '', gone = false, kn = '', allDone = false
    // the projects of the item being written: taken from its words until you choose them yourself, and from your last item when the words name none
    let picks: Pick[] = [], touched = false, pv: Awaited<ReturnType<typeof workRoute>> = null, pvT = 0, pvN = 0, note = '', noteBad = false
    const known = (p: Pick[]) => { const seen = new Set<string>(); return p.filter((x) => !!place(x.name) && !seen.has(x.name) && !!seen.add(x.name)) }
    const sticky = (): Pick[] => { try { const v = JSON.parse(localStorage.getItem('cortex.wk.picks') ?? 'null') as Pick[] | null; if (Array.isArray(v)) return known(v.map((x) => ({ name: String(x.name), mode: x.mode === 'change' ? 'change' : 'read' }))) } catch { /* none kept */ } const old = localStorage.getItem('cortex.wk.project'); return old ? known([{ name: old, mode: 'change' }]) : [] }
    const fromWords = () => { if (touched) return; const n = pv?.named ?? []; picks = n.length ? known(n.map((name, k): Pick => ({ name, mode: k === 0 ? 'change' : 'read' }))) : sticky() }
    // the project picker: one list for the item being written and for an item that has not started
    let pk: { item: boolean; at: number; from: HTMLElement } | null = null
    const getP = () => pk?.item ? (det ? picksOf(det) : []) : picks
    const setP = (item: boolean, p: Pick[]) => { if (p[0]) p[0] = { name: p[0].name, mode: 'change' }; if (item) void act({ do: 'set', ...bodyOf(p) }); else { picks = p; touched = true; drawIn() } }
    const shown = () => { const f = pin.value.trim().toLowerCase(); return workPlaces().filter((p) => !f || p.name.toLowerCase().includes(f) || p.dir.toLowerCase().includes(f)) }
    function drawPick() {
      if (!pk) return; const cur = getP(), l = shown(); pk.at = Math.max(0, Math.min(pk.at, l.length - 1))
      patch(pul, l.length ? l.map((p, n) => `<li role="option" aria-selected="${cur.some((x) => x.name === p.name)}" class="${n === pk!.at ? 'at' : ''}" data-pk="${esc(p.name)}"><i>${li('check', 12)}</i><span><b>${esc(p.name)}</b><small>${esc(p.dir)}${p.copies > 1 ? ` · ${p.copies} folders have this name` : ''}</small></span>${p.rules ? '<em>Own rules</em>' : ''}</li>`).join('') : '<li class="none">No project has that in its name</li>')
      pfoot.textContent = cur.length ? `${cur.length} chosen · the first is where the terminal opens` : 'None chosen'
      pul.querySelector('.at')?.scrollIntoView({ block: 'nearest' })
    }
    const closePick = (back = false) => { if (!pk) return; const f = pk.from; pk = null; pick1.hidden = true; document.removeEventListener('pointerdown', away, true); if (back && f.isConnected) f.focus() }
    const away = (e: Event) => { const t = e.target as HTMLElement; if (!pick1.contains(t) && !t.closest?.('[data-pa]')) closePick() }
    function openPick(from: HTMLElement) {
      const item = !!from.closest('.wkdet'); if (pk && pk.from === from) { closePick(); return }
      closePick(); pk = { item, at: 0, from }; pin.value = ''; pick1.hidden = false; drawPick()
      const a = from.getBoundingClientRect(), b = el.getBoundingClientRect(), w = pick1.offsetWidth, hh = pick1.offsetHeight
      pick1.style.left = Math.max(0, Math.min(a.left - b.left, b.width - w)) + 'px'
      pick1.style.top = (a.bottom - b.top + 4 + hh > b.height && a.top - b.top - 4 - hh > 0 ? a.top - b.top - 4 - hh : a.bottom - b.top + 4) + 'px'
      document.addEventListener('pointerdown', away, true); pin.focus()
    }
    const toggle = (name: string) => { if (!pk) return; const cur = getP(), has = cur.some((x) => x.name === name); setP(pk.item, has ? cur.filter((x) => x.name !== name) : [...cur, { name, mode: cur.length ? 'read' : 'change' }]); drawPick() }
    pin.addEventListener('input', () => { if (pk) pk.at = 0; drawPick() })
    pick1.addEventListener('keydown', (e) => {
      if (!pk) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pk.at += e.key === 'ArrowDown' ? 1 : -1; drawPick() }
      else if (e.key === 'Enter') { e.preventDefault(); const p = shown()[pk.at]; if (p) toggle(p.name) }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePick(true) }
    })
    /** The box where a new item is written: its playbook, its projects, and what the words were taken as. */
    function drawIn() {
      const pbs = pack()?.playbooks ?? [], names = pbs.map((p) => p.name).join('|')
      if (names !== kn) { kn = names; const keep = ksel.value; ksel.innerHTML = `<option value="">Playbook from the words</option>${pbs.map((p) => `<option value="${esc(p.name)}"${p.name === keep ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}` }
      const kind = ksel.value || pv?.kind || '', n = entries(ta.value), text = ta.value.trim()
      patch(pbox, chipsHtml(picks, kind ? changes(kind) : true))
      addTxt.textContent = n > 1 ? `Add ${n} items` : 'Add'; oneBtn.hidden = n < 2
      const pb = pbs.find((p) => p.name === kind)
      const t = note || (text.length < 8 ? HINT : n > 1 ? `${n} entries found: each becomes its own item, with the projects chosen here. "Add as one item" keeps them together`
        : (ksel.value && pb ? `${pb.title}: ${pb.for}` : pv ? `Playbook ${title(pv.kind)}: ${pv.why}` : '') + (picks.length ? (!touched && pv?.named.length ? ' · projects found in the words' : '') : ' · no project yet: choose one, or it waits without one'))
      hint.textContent = t.replace(/^ · /, '') || HINT; hint.classList.toggle('bad', noteBad && !!note)
    }
    const preview = () => {
      clearTimeout(pvT); const text = ta.value.trim(); if (text.length < 8) { pvN++; pv = null; fromWords(); drawIn(); return }
      pvT = window.setTimeout(() => { const n = ++pvN; void workRoute(text).then((r) => { if (n !== pvN || gone) return; pv = r; fromWords(); drawIn() }) }, 220)
    }
    const st = { drop: false, back: false, msg: '', term: localStorage.getItem('cortex.wk.term') === '1' }
    // the item's own terminal, live, under its steps. It is kept apart from the redrawn part so typing is never interrupted
    let lt: { stop(): void } | null = null, ltTile = ''
    const TSAY = { live: 'Live · what you type here goes to the session', failed: 'Could not attach here. Use Open in Terminals', ended: 'The session has ended' }
    const syncTerm = () => {
      const tile = !showPack && st.term && det?.tile ? det.tile : ''
      tbox.hidden = !tile; el.classList.toggle('term', !!tile)
      if (tile === ltTile) return
      lt?.stop(); lt = null; ltTile = tile
      if (tile) { tsay.textContent = 'Connecting'; lt = liveTerm(thost, tile, (s) => { if (ltTile === tile) tsay.textContent = TSAY[s] }) }
    }
    const say = (t: string, bad = false) => { note = t; noteBad = bad; drawIn() }
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px' }
    const load = async () => { if (!sel) { det = null; return } const id = sel, v = await workItem(id); if (gone || sel !== id) return; det = v; if (!v) { sel = ''; localStorage.removeItem('cortex.wk.sel') } draw() }
    function draw() {
      const all = works(), n = (g: Group) => all.filter((i) => groupOf(i) === g).length, parts = [n('needs') ? `${n('needs')} need${n('needs') === 1 ? 's' : ''} you` : '', n('ready') ? `${n('ready')} ready for review` : '', n('going') ? `${n('going')} under way` : '', n('new') ? `${n('new')} waiting to start` : ''].filter(Boolean)
      sum.textContent = parts.join(' · ')
      if (!touched && !picks.length) fromWords()
      drawIn()
      patch(list, !all.length ? emptyHtml() : GROUPS.map(([g, name, sub]) => {
        const l = all.filter((i) => groupOf(i) === g).sort((a, b) => b.at - a.at); if (!l.length) return ''
        const show = g === 'done' && !allDone ? l.slice(0, 3) : l
        return `<section class="wkgroup g-${g}"><h3>${name}<em>${l.length}</em>${sub ? `<span>${sub}</span>` : ''}</h3><ul>${show.map((i) => row(i, sel)).join('')}</ul>${show.length < l.length ? `<button class="wkb ghost" data-a="more">Show all ${l.length}</button>` : ''}</section>`
      }).join(''))
      // the open item is read again whenever its entry in the list changes
      const mine = all.find((i) => i.id === sel), s = mine ? JSON.stringify(mine) : ''; if (sel && s !== stamp) { stamp = s; void load() }
      lib.hidden = !showPack; if (showPack) patch(lib, libHtml(tab, repoSel))
      side.hidden = showPack || !det; el.classList.toggle('open', !side.hidden)
      if (!showPack && det) patch(detEl, detailHtml(det, st))
      syncTerm()
      if (pk) { if (pk.item && (!det || det.state !== 'new' || showPack)) closePick(); else drawPick() }
    }
    const pick = (id: string) => { showPack = false; sel = id; st.drop = st.back = false; st.msg = ''; stamp = ''; det = works().find((i) => i.id === id) ?? null; if (id) localStorage.setItem('cortex.wk.sel', id); else localStorage.removeItem('cortex.wk.sel'); draw() }
    const act = async (b: object) => { const r = await workDo({ id: sel, ...b }); st.msg = r.ok ? '' : r.why ?? 'That did not work'; if (r.item) det = r.item; draw(); return r }
    ta.addEventListener('input', () => { grow(); note = ''; drawIn(); preview() })
    ksel.addEventListener('change', drawIn)
    oneBtn.addEventListener('click', () => { asOne = true; form.requestSubmit() })
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat) form.requestSubmit() } })
    form.addEventListener('submit', (e) => {
      e.preventDefault(); const text = ta.value.trim(), one = asOne; asOne = false; if (!text) { ta.focus(); return }
      if (adding) return; adding = true // one press, one item, however long the key is held
      void (async () => {
        const n = one ? 1 : entries(text), b = { text, ...(ksel.value ? { kind: ksel.value } : {}), ...bodyOf(picks) }, r = await workDo({ do: n > 1 ? 'import' : 'add', ...b })
        adding = false
        if (!r.ok) { say(r.why ?? 'That did not work', true); return }
        if (touched) localStorage.setItem('cortex.wk.picks', JSON.stringify(picks))
        ta.value = ''; ksel.value = ''; grow(); touched = false; pv = null; pvN++; fromWords(); say(r.made ? `${r.made.length} items added, each waits for its Start` : ''); await pullWorks(); if (r.item) pick(r.item.id)
      })()
    })
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement, a = t.closest<HTMLElement>('[data-a]')?.dataset.a, go = t.closest<HTMLElement>('[data-start]')?.dataset.start
      const tb = t.closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined, ex = t.closest<HTMLElement>('[data-ex]')?.dataset.ex, rp = t.closest<HTMLElement>('[data-repo]')?.dataset.repo
      if (tb) { tab = tb; draw(); return }
      if (rp) { repoSel = rp; draw(); return }
      if (ex) { ta.value = ex; ta.dispatchEvent(new Event('input')); ta.focus(); return }
      // projects: the same presses in the box for a new item and on an item that has not started
      const pa = t.closest<HTMLElement>('[data-pa]'); if (pa) { openPick(pa); return }
      if (t.closest('[data-pd]')) { closePick(true); return }
      const pkn = t.closest<HTMLElement>('[data-pk]')?.dataset.pk; if (pkn) { const l = shown(); if (pk) pk.at = l.findIndex((p) => p.name === pkn); toggle(pkn); return }
      if (pick1.contains(t)) return
      const inItem = !!t.closest('.wkdet'), cur = inItem ? (det ? picksOf(det) : []) : picks
      const px = t.closest<HTMLElement>('[data-px]')?.dataset.px; if (px) { setP(inItem, cur.filter((x) => x.name !== px)); return }
      const pm = t.closest<HTMLElement>('[data-pm]'); if (pm) { setP(inItem, cur.map((x) => x.name === pm.dataset.pm ? { name: x.name, mode: pm.dataset.mode === 'change' ? 'change' : 'read' } : x)); return }
      const pu = t.closest<HTMLElement>('[data-pu]')?.dataset.pu; if (pu) { setP(inItem, [...cur.filter((x) => x.name === pu), ...cur.filter((x) => x.name !== pu)]); return }
      const tm = t.closest<HTMLElement>('[data-term]')?.dataset.term
      if (tm) { st.term = true; localStorage.setItem('cortex.wk.term', '1'); pick(tm); return } // its live terminal, here in the panel
      if (go) { void workDo({ do: 'start', id: go }).then((r) => { if (!r.ok) say(r.why ?? 'It did not start', true); pick(go) }); return }
      const c = t.closest<HTMLElement>('[data-id]'); if (c) { pick(c.dataset.id === sel && !showPack ? '' : c.dataset.id!); return }
      if (a === 'pack') { showPack = !showPack; void pullPack(); draw() }
      else if (a === 'more') { allDone = true; draw() }
      else if (a === 'close') { if (showPack) { showPack = false; draw() } else pick('') }
      else if (a === 'focus') { st.term = !st.term; localStorage.setItem('cortex.wk.term', st.term ? '1' : '0'); draw() } // its live terminal, here in the panel, where keys can be typed
      else if (a === 'termfull') { if (det?.tile) dispatchEvent(new CustomEvent('cortex:terminal', { detail: det.tile })) }
      else if (a === 'start' || a === 'accept') void act({ do: a })
      else if (a === 'back') { st.back = !st.back; draw() }
      else if (a === 'drop') { if (!st.drop) { st.drop = true; draw(); return } void workDo({ do: 'drop', id: sel }).then(() => pick('')) }
    })
    el.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement
      if ((e.key === 'Enter' || e.key === ' ') && t.classList.contains('wkrow')) { e.preventDefault(); pick(t.dataset.id === sel ? '' : t.dataset.id!) }
      if (e.key === 'Escape' && t !== ta && !thost.contains(t)) { if (showPack) { showPack = false; draw() } else if (sel) pick('') }
    })
    el.addEventListener('change', (e) => { const t = e.target as HTMLSelectElement, k = t.dataset.set; if (k) void act({ do: 'set', [k]: t.value }) })
    el.addEventListener('submit', (e) => {
      const f = (e.target as HTMLElement).closest<HTMLFormElement>('form[data-f]'); if (!f) return; e.preventDefault()
      const inp = f.elements.namedItem('t') as HTMLInputElement, text = inp.value.trim(); if (!text && f.dataset.f === 'say') return
      inp.value = ''; if (f.dataset.f === 'back') { st.back = false; void act({ do: 'reopen', text }) } else void act({ do: 'say', text })
    })
    const off = onWorks(draw), offJ = onJobs(() => { if (det) draw() })
    startWorks(); void pullPack(); void pullWorks(); draw()
    return { unmount() { gone = true; clearTimeout(pvT); closePick(); lt?.stop(); off(); offJ(); el.remove() } }
  },
})
