import { esc, h } from '../dom'
import { li } from '../lucide'
import { patch } from '../patch'
import { get, post } from './line'

type Tab = 'changes' | 'files' | 'search'
interface Row { n: string; d: boolean; i?: boolean }
interface Chg { f: string; s: string; a: number; d: number }
interface Changes { repo?: boolean; top?: string; branch?: string; upstream?: string; ahead?: number; behind?: number; staged?: Chg[]; open?: Chg[] }
export interface SidePanel { root(path: string, name: string): void; show(t: Tab): void; stop(): void }
const WORD: Record<string, string> = { M: 'changed', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'new', '!': 'conflict', T: 'type' }, E = encodeURIComponent
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ''; localStorage.setItem(k, v) } catch { /* private mode */ } return '' }
const cut = (f: string) => { const i = f.lastIndexOf('/'); return `<b>${esc(f.slice(i + 1))}</b>${i > 0 ? `<small>${esc(f.slice(0, i))}</small>` : ''}` }
/** One file's diff with its line numbers. */
function diffHtml(t: string): string {
  let a = 0, b = 0; const out: string[] = []
  for (const l of t.split('\n')) {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(l); if (m) { a = Number(m[1]); b = Number(m[2]); out.push(`<div class="h"><i></i><i></i><span>${esc(m[3]!.trim() || 'Line ' + b)}</span></div>`); continue }
    if (!a && !b && !l.startsWith('Binary')) continue; const c = l[0]
    if (l.startsWith('Binary')) out.push('<div class="h"><i></i><i></i><span>This is not a text file.</span></div>'); else if (c === '+') out.push(`<div class="add"><i></i><i>${b++}</i><span>${esc(l.slice(1)) || ' '}</span></div>`); else if (c === '-') out.push(`<div class="del"><i>${a++}</i><i></i><span>${esc(l.slice(1)) || ' '}</span></div>`); else if (c === ' ') out.push(`<div><i>${a++}</i><i>${b++}</i><span>${esc(l.slice(1)) || ' '}</span></div>`)
  }
  return out.join('') || '<p class="dkn">There is nothing to show for this file.</p>'
}

/** The project beside its agents: what changed, its files with an editor, and search. */
export function openSide(host: HTMLElement, o: { give(text: string): void; close(): void; count?(n: number): void }): SidePanel {
  let root = '', name = '', tab: Tab = (keep('dk.tab') as Tab) || 'changes', over = false, timer = 0, chg: Changes = {}, err = '', busy = false, say = '', msg = '', sure = '', q = '', inText = true, sq = 0
  let file: { path: string; how: 'edit' | 'new' | 'staged' | 'open'; dirty?: boolean; at?: number } | null = null, ed: { text(): string; stop(): void } | null = null
  const dirs = new Map<string, Row[]>(), openDirs = new Set<string>()
  const el = h('div', 'dks', `<header><div class="dkst" role="tablist"></div><button data-x title="Hide this panel">${li('x', 14)}</button></header><div class="dksb"></div>`); host.replaceChildren(el)
  const tabs = el.querySelector<HTMLElement>('.dkst')!, body = el.querySelector<HTMLElement>('.dksb')!
  const n = () => (chg.staged?.length ?? 0) + (chg.open?.length ?? 0)
  const drawTabs = () => (o.count?.(n()), patch(tabs, ([['changes', 'Changes', 'commit'], ['files', 'Files', 'folder'], ['search', 'Search', 'search']] as [Tab, string, string][]).map(([k, t, i]) => `<button role="tab" data-t="${k}" aria-selected="${tab === k}">${li(i, 13)}${t}${k === 'changes' && n() ? `<em>${n()}</em>` : ''}</button>`).join('')))
  const shut = () => { ed?.stop(); ed = null; file = null }
  /** Leaving a file with unsaved typing asks once. */
  const leave = (go: () => void) => { if (file?.dirty && sure !== 'leave') { sure = 'leave'; flag('You have not saved this file. Press again to leave it as it was.'); return } sure = ''; shut(); go() }
  const flag = (t: string) => { say = t; const e = el.querySelector('.dksay'); if (e) e.textContent = t }
  const rowC = (c: Chg, st: boolean) => `<div class="dkf"><button data-d="${esc(c.f)}" data-h="${st ? 'staged' : c.s === 'U' ? 'new' : 'open'}" title="${esc(c.f)}"><i class="s${c.s === '!' ? 'x' : c.s}" title="${WORD[c.s] ?? c.s}">${c.s}</i><span>${cut(c.f)}</span>${c.a || c.d ? `<em><u>+${c.a}</u> <s>−${c.d}</s></em>` : ''}</button>${st ? `<button data-g="unstage" data-p="${esc(c.f)}" title="Take out of the commit">−</button>` : `${c.s !== 'U' && c.s !== '!' ? `<button data-g="discard" data-p="${esc(c.f)}" class="${sure === c.f ? 'sure' : ''}" title="Throw this change away. A copy is kept">${sure === c.f ? 'Sure?' : li('undo', 12)}</button>` : ''}<button data-g="stage" data-p="${esc(c.f)}" title="Add to the commit">+</button>`}</div>`
  const drawChanges = () => {
    if (chg.repo === false) { patch(body, '<p class="dkn">This folder is not a git project.</p>'); return } if (!chg.top) { patch(body, `<p class="dkn">${esc(err || 'Reading the changes…')}</p>`); return }
    const s = chg.staged ?? [], u = chg.open ?? []
    patch(body, `<div class="dkbr">${li('merge', 13)}<b>${esc(chg.branch ?? '')}</b><span>${chg.behind ? `<button data-g="pull"${busy ? ' disabled' : ''} title="Bring in the ${chg.behind} newer commit${chg.behind === 1 ? '' : 's'}">${li('down', 12)}${chg.behind} Pull</button>` : ''}${chg.ahead || !chg.upstream ? `<button data-g="push" class="${sure === 'push' ? 'sure' : ''}"${busy ? ' disabled' : ''} title="Send your commits to the server">${li('up', 12)}${chg.ahead || ''} ${sure === 'push' ? 'Really push?' : chg.upstream ? 'Push' : 'Publish branch'}</button>` : ''}</span></div>
      <form class="dkcm"><textarea rows="2" placeholder="Commit message" aria-label="Commit message">${esc(msg)}</textarea><button type="submit"${busy || !s.length ? ' disabled' : ''}>${busy ? 'Working…' : s.length ? `Commit ${s.length} file${s.length === 1 ? '' : 's'}` : 'Add files with + to commit'}</button></form><p class="dksay" role="status">${esc(say || err)}</p>
      ${s.length ? `<h4>In the commit<em>${s.length}</em><button data-g="unstage" data-all="staged">Take all out</button></h4>${s.map((c) => rowC(c, true)).join('')}` : ''}<h4>Not in the commit<em>${u.length}</em>${u.length ? '<button data-g="stage" data-all="open">Add all</button>' : ''}</h4>${u.map((c) => rowC(c, false)).join('') || '<p class="dkn">No other changes.</p>'}`)
  }
  const kids = (d: string, lv: number): string => (dirs.get(d) ?? []).map((r) => { const p = d ? d + '/' + r.n : r.n, op = openDirs.has(p); return `<button class="dkt${r.i ? ' ig' : ''}" style="--l:${lv}" ${r.d ? `data-dir="${esc(p)}" aria-expanded="${op}"` : `data-f="${esc(p)}"`} title="${esc(p)}">${r.d ? li(op ? 'caret' : 'chevron', 12) : '<i></i>'}<span>${esc(r.n)}</span></button>${r.d && op ? kids(p, lv + 1) : ''}` }).join('')
  const load = async (d: string) => { const at = root, j = await get<{ rows?: Row[] }>(`/tree?root=${E(root)}&dir=${E(d)}`); if (over || at !== root) return; if (j.rows) dirs.set(d, j.rows); else err = j.error ?? ''; if (tab === 'files' && !file) drawFiles() }
  const drawFiles = () => patch(body, dirs.has('') ? `<div class="dktree">${kids('', 0)}</div>` : `<p class="dkn">${esc(err || 'Reading the files…')}</p>`)
  const hits = (rows: { f: string; n?: number; t?: string }[], e?: string) => { const box = body.querySelector('.dkhits'); if (!box) return; const by = new Map<string, typeof rows>(); for (const r of rows) by.set(r.f, [...(by.get(r.f) ?? []), r]); patch(box, e ? `<p class="dkn">${esc(e)}</p>` : !q ? `<p class="dkn">Search ${esc(name)}.</p>` : [...by].map(([f, l]) => (inText ? `<div class="dkh"><button data-f="${esc(f)}">${cut(f)}<em>${l.length}</em></button>${l.map((r) => `<button class="ln" data-f="${esc(f)}" data-n="${r.n}"><i>${r.n}</i><code>${esc(r.t!.trim())}</code></button>`).join('')}</div>` : `<div class="dkh"><button data-f="${esc(f)}">${cut(f)}</button></div>`)).join('') || '<p class="dkn">Nothing was found.</p>') }
  const search = async () => { const me = ++sq; if (!q.trim()) { hits([]); return } const j = await get<{ rows?: { f: string; n?: number; t?: string }[] }>(`/find?root=${E(root)}&q=${E(q)}&text=${inText ? 1 : 0}`); if (!over && me === sq && tab === 'search' && !file) hits(j.rows ?? [], j.error) }
  const drawSearch = () => { body.innerHTML = `<div class="dksq"><input placeholder="Search" aria-label="Search the project" value="${esc(q)}"><button data-in="1" aria-pressed="${inText}">In files</button><button data-in="0" aria-pressed="${!inText}">File names</button></div><div class="dkhits"></div>`; hits([]); void search() }
  const draw = () => { drawTabs(); if (file) return; body.replaceChildren(); if (tab === 'changes') drawChanges(); else if (tab === 'files') { drawFiles(); if (!dirs.has('')) void load('') } else drawSearch() }
  const pull = async () => { if (!root || busy) return; const at = root, j = await get<Changes>(`/changes?root=${E(root)}`); if (over || at !== root) return; err = j.error ?? ''; if (!j.error) chg = j; drawTabs(); if (tab === 'changes' && !file) drawChanges() }
  const frame = (path: string, extra: string) => { body.innerHTML = `<div class="dkfh"><button data-back>${li('chevron', 13)}Back</button><span title="${esc(path)}">${cut(path)}</span>${extra}<button data-give="${esc(path)}" title="Put this file's path into the open session">${li('send', 12)}To session</button></div><p class="dksay" role="status"></p><div class="dkfb"></div>`; return body.querySelector<HTMLElement>('.dkfb')! }
  const openFile = async (path: string, at?: number) => {
    shut(); const me: typeof file = { path, how: 'edit' }; file = me; say = ''; const box = frame(path, `<button data-save disabled>${li('save', 12)}Saved</button>`); box.innerHTML = '<p class="dkn">Opening…</p>'
    const j = await get<{ text?: string; at?: number; big?: boolean; binary?: boolean }>(`/file?root=${E(root)}&path=${E(path)}`); if (over || file !== me) return
    if (j.text === undefined) { box.innerHTML = `<p class="dkn">${esc(j.error ?? (j.big ? 'This file is too large to open here.' : 'This is not a text file.'))}</p>`; return }
    me.at = j.at; const { edit } = await import('./edit'); if (over || file !== me) return; box.replaceChildren()
    const v = await edit(box, path, j.text, { line: at, save: () => void save(), dirty: () => { if (!me.dirty) { me.dirty = true; const b = body.querySelector<HTMLButtonElement>('[data-save]'); if (b) { b.disabled = false; b.innerHTML = li('save', 12) + 'Save' } } } }); if (over || file !== me) { v.stop(); return } ed = v
  }
  const save = async () => { if (!file || !ed) return; const f = file, text = ed.text(), j = await post<{ at?: number; changed?: boolean }>('/save', { root, path: f.path, text, at: f.at, force: sure === 'save' }); if (file !== f) return; if (j.ok) { sure = ''; f.at = j.at; f.dirty = ed.text() !== text; const b = body.querySelector<HTMLButtonElement>('[data-save]'); if (b) { b.disabled = !f.dirty; b.innerHTML = li('save', 12) + (f.dirty ? 'Save' : 'Saved') } flag(''); void pull() } else { if (j.changed) sure = 'save'; flag((j.error ?? 'It was not saved.') + (j.changed ? ' Press Save again to write yours over it.' : '')) } }
  const openDiff = async (path: string, how: 'new' | 'staged' | 'open') => { shut(); const me: typeof file = { path, how }; file = me; say = ''; const box = frame(path, how === 'staged' ? '' : `<button data-edit="${esc(path)}">${li('edit', 12)}Edit</button>`), j = await get<{ text?: string; cut?: boolean }>(`/diff?root=${E(root)}&path=${E(path)}&how=${how}`); if (over || file !== me) return; box.innerHTML = j.text === undefined ? `<p class="dkn">${esc(j.error ?? '')}</p>` : `<div class="dkdiff">${diffHtml(j.text)}</div>${j.cut ? '<p class="dkn">Only the first part is shown.</p>' : ''}` }
  const git = async (op: string, paths: string[] = [], message = '') => { busy = true; say = op === 'push' ? 'Pushing…' : op === 'pull' ? 'Pulling…' : op === 'commit' ? 'Committing…' : ''; drawChanges(); const j = await post<{ say?: string }>('/git', { root, op, paths, message }); busy = false; if (over) return; say = j.ok ? (op === 'commit' ? 'Committed.' : op === 'push' ? 'Pushed.' : op === 'pull' ? 'Up to date.' : op === 'discard' ? j.say ?? '' : '') : j.error ?? 'It did not work.'; if (j.ok && op === 'commit') msg = ''; await pull(); if (tab === 'changes' && !file) drawChanges() }
  // git paths are counted from the top of the project; the panel's folder may be deeper
  const fromTop = (p: string) => { const t = chg.top ?? root; return t === root || !root.startsWith(t + '/') ? p : p.startsWith(root.slice(t.length + 1) + '/') ? p.slice(root.length - t.length) : '../'.repeat(root.slice(t.length + 1).split('/').length) + p }
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; const d = b.dataset
    if ('x' in d) { leave(() => o.close()); return } if (d.t) { leave(() => { tab = d.t as Tab; keep('dk.tab', tab); say = ''; draw() }); return } if ('back' in d) { leave(draw); return }
    if ('save' in d) { void save(); return } if (d.give) { o.give(d.give); return } if (d.edit) { void openFile(fromTop(d.edit)); return } if (d.d) { void openDiff(d.d, d.h as 'new'); return } if (d.f) { void openFile(d.f, Number(d.n) || undefined); return }
    if (d.dir) { if (!openDirs.delete(d.dir)) { openDirs.add(d.dir); void load(d.dir) } drawFiles(); return } if (d.in) { inText = d.in === '1'; drawSearch(); return }
    if (d.g) { const ps = d.all ? (d.all === 'staged' ? chg.staged : chg.open)?.map((c) => c.f) ?? [] : d.p ? [d.p] : [], key = d.g === 'push' ? 'push' : d.p ?? ''; if ((d.g === 'discard' || d.g === 'push') && sure !== key) { sure = key; drawChanges(); window.setTimeout(() => { if (sure === key) { sure = ''; if (!over && tab === 'changes' && !file) drawChanges() } }, 4000); return } sure = ''; void git(d.g, ps) }
  })
  el.addEventListener('submit', (e) => { e.preventDefault(); if (msg.trim()) void git('commit', [], msg); else flag('Write a commit message.') })
  el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.closest('.dkcm')) msg = t.value; else if (t.closest('.dksq')) { q = t.value; clearTimeout(timer); timer = window.setTimeout(() => void search(), 220) } })
  const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void pull() }, 5000)
  return {
    root(p, nm) { if (p === root) return; const go = () => { root = p; name = nm; dirs.clear(); openDirs.clear(); chg = {}; err = ''; say = ''; msg = ''; if (!p) { drawTabs(); patch(body, '<p class="dkn">This session is not inside a project folder.</p>'); return } draw(); void pull() }; if (file?.dirty) { flag('Save or leave this file first: the panel then moves to the other project.'); return } shut(); go() },
    show(t) { leave(() => { tab = t; keep('dk.tab', t); draw() }); if (t === 'search') body.querySelector<HTMLInputElement>('.dksq input')?.focus() },
    stop() { over = true; clearInterval(poll); clearTimeout(timer); ed?.stop(); el.remove() },
  }
}
