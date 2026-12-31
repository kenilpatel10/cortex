import '../ui/deck/deck.css'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { patch } from '../ui/patch'
import { pload } from '../ui/pload'
import { reserveKeys } from '../ui/keys'
import { register } from './registry'
import { get, openLine, post, type Msg, type Sess } from '../ui/deck/line'
import { openTerm, type Term } from '../ui/deck/term'
import { openChat, type Chat } from '../ui/deck/chat'
import { openSide, type SidePanel } from '../ui/deck/side'
import { drop, grid, ids, lines, main as mainSide, place, put, ratio, read, room, roomy, swap, type Node, type Side } from '../ui/deck/split'

/**
 * Terminals: the whole of Hivemind's work, inside Cortex. Hivemind only keeps the sessions running in the background.
 *   Left    every session by project, the ones that need you first; drag one into the workspace, or click it
 *   Middle  live panes you split, drag, resize and enlarge; each is a real terminal or the conversation, and a question can be answered with a click
 *   Right   the project of the pane you are in: changes and commits, files with an editor, search
 *   Also    Overview (every session's screen at once), a new agent or shell, one task for several agents, typing to all panes at once
 */
let wanted = ''
addEventListener('cortex:terminal', ((e: CustomEvent<string>) => { wanted = e.detail || ''; dispatchEvent(new CustomEvent('cortex:view', { detail: 'terminals' })) }) as EventListener)
const full = (id: string) => (/^tile-/.test(id) ? 'hm:' + id : id)
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ''; localStorage.setItem(k, v) } catch { /* private mode */ } return '' }
const ago = (t: number) => { if (!t) return ''; const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'now' : s < 5400 ? Math.round(s / 60) + 'm' : s < 172800 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd' }
type Look = 'need' | 'work' | 'done' | 'idle' | 'limit' | 'sleep' | 'shell'
const look = (s: Sess): Look => (s.kind === 'shell' ? 'shell' : /^(waiting|failed|blocked|error)$/.test(s.state) ? 'need' : s.state === 'working' ? 'work' : s.state === 'limited' ? 'limit' : s.state === 'asleep' ? 'sleep' : s.state === 'done' ? 'done' : 'idle')
const WORD: Record<Look, string> = { need: 'Needs you', work: 'Working', done: 'Finished', idle: 'Ready', limit: 'Limit reached', sleep: 'Asleep', shell: 'Shell' }, RANK: Record<Look, number> = { need: 0, work: 1, limit: 2, done: 3, idle: 4, shell: 5, sleep: 6 }
const MAC = /Mac/.test(navigator.platform), key = (k: string) => (MAC ? '⌘' : 'Ctrl Shift ') + k
interface Ask { q: string; sig: string; choices: { n: number; t: string }[] }
interface Pane { id: string; el: HTMLElement; body: HTMLElement; term: Term | null; chat: Chat | null; mode: 'term' | 'chat'; state: string; ask: Ask | null }
interface Opts { agents: string[]; folders: { name: string; path: string }[]; modes: { id: string; name: string }[]; models: { id: string; name: string }[] }

register({
  id: 'terminals', name: 'Terminals', icon: 'term', particleShape: 'board', minGPU: 0, supportsMobile: false, needs: ['hive'], roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }) {
    const el = h('div', 'dk', `<aside class="dkr"><header><b>Terminals</b><button data-a="new" title="New agent (${key('T')})">${li('plus', 15)}</button></header><label class="dkq">${li('search', 13)}<input placeholder="Find a session" aria-label="Find a session"></label><div class="dkl"></div></aside><section class="dkm0"><div class="dktop"></div><div class="dkbar" hidden></div><div class="dkw"><div class="dkps"></div><div class="dkov" hidden></div><div class="dkdrop" hidden></div></div></section><aside class="dkside" hidden><div class="dkgrip" title="Drag to resize"></div><div class="dksh"></div></aside><div class="dkmenu" hidden></div><div class="dkmodal" hidden></div><div class="dktoast" role="status" hidden></div>`)
    root.appendChild(el); const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!
    const rail = $('.dkl'), top = $('.dktop'), bar = $('.dkbar'), work = $('.dkw'), pbox = $('.dkps'), over = $('.dkov'), dz = $('.dkdrop'), sideEl = $('.dkside'), menu = $('.dkmenu'), modal = $('.dkmodal'), toast = $('.dktoast')
    let list: Sess[] = [], engine = true, app = true, canStart = false, loaded = false, err = '', gone = false, tree: Node | null = read(keep('dk.tree')), cur = keep('dk.cur'), max = '', view: 'work' | 'all' = 'work', query = '', all = false, font = Number(keep('dk.font')) || 13, opts: Opts | null = null, side: SidePanel | null = null, tt = 0, lost = false
    const panes = new Map<string, Pane>(), shut = new Set(keep('dk.shut').split('|').filter(Boolean)), modes = new Map<string, 'term' | 'chat'>(keep('dk.chat').split('|').filter(Boolean).map((x) => [x, 'chat'])), fresh = new Map<string, number>()
    const sess = (id: string) => list.find((s) => s.id === id), open = () => ids(tree), short = (n: string) => n.replace(/^motadata-itsm-/, '')
    const say = (m: string) => { toast.textContent = m; toast.hidden = !m; clearTimeout(tt); if (m) tt = window.setTimeout(() => { toast.hidden = true }, 4200) }
    const store = () => { keep('dk.tree', tree ? JSON.stringify(tree) : ''); keep('dk.cur', cur) }

    // ---------- news ----------
    let later = 0; const soon = () => { if (!later) later = window.setTimeout(() => { later = 0; if (!gone) { drawRail(); drawTop(); heads() } }, 120) }
    const line = openLine((m: Msg) => {
      if (m.t === 'lost' || m.t === 'down') { if (!lost) { lost = true; drawBar() } return } if (m.t === 'ready') { lost = false; drawBar(); return }
      const s = sess(m.id ?? ''); if (!s) { if (m.t === 'status') void load(); return }
      if (m.t === 'status' && m.state) { if (s.state === 'working' && m.state === 'done') fresh.set(s.id, Date.now()); if (s.state !== m.state) s.state = m.state; s.since = m.since ?? s.since; s.background = m.background ?? 0; s.subagents = m.subagents ?? 0; if (look(s) === 'need') void question(s.id) }
      else if (m.t === 'line') s.line = m.line ?? ''; else if (m.t === 'screen') { if (m.state === 'waiting' && s.state === 'working') { s.state = 'waiting'; void question(s.id) } else if (m.state === 'working' && s.state === 'waiting') { s.state = 'working'; void question(s.id) } else return } else if (m.t === 'title' && s.kind === 'shell') return
      soon()
    })
    const load = async () => {
      const j = await get<{ sessions?: Sess[]; engine?: boolean; app?: boolean; canStart?: boolean }>(''); if (gone) return
      if (!j.sessions) { err = j.error ?? 'The sessions could not be read.'; drawBar(); drawRail(); return }
      err = ''; for (const s of j.sessions) { const o = sess(s.id); if (o?.state === 'working' && s.state === 'done') fresh.set(s.id, Date.now()) } list = j.sessions; engine = !!j.engine; app = !!j.app; canStart = !!j.canStart
      if (engine && (list.length || loaded)) { const t0 = tree; for (const id of open()) if (!sess(id)) { tree = drop(tree, id); if (max === id) max = '' } if (t0 !== tree) store() }
      if (wanted) { const w = full(wanted); wanted = ''; view = 'work'; show(w) } else if (!loaded && !tree) { const f = [...list].filter((s) => s.kind === 'agent').sort((a, b) => RANK[look(a)] - RANK[look(b)] || b.since - a.since)[0]; if (f) { tree = { id: f.id }; cur = f.id } }
      loaded = true; if (!open().includes(cur)) cur = open()[0] ?? ''; drawBar(); drawRail(); drawTop(); lay(); if (view === 'all') void drawAll(); for (const s of list) if (look(s) === 'need' && panes.has(s.id)) void question(s.id)
    }

    // ---------- left: every session ----------
    const groups = () => { const g = new Map<string, Sess[]>(), w = query.toLowerCase(); for (const s of list) if (!w || `${s.name} ${s.group} ${s.agent}`.toLowerCase().includes(w)) g.set(s.group, [...(g.get(s.group) ?? []), s]); const r = (s: Sess) => RANK[look(s)]; return [...g].map(([n, l]) => ({ n, l: l.sort((a, b) => r(a) - r(b) || b.since - a.since || a.name.localeCompare(b.name)) })).sort((a, b) => Math.min(...a.l.map(r)) - Math.min(...b.l.map(r)) || a.n.localeCompare(b.n)) }
    const isFresh = (s: Sess) => look(s) === 'done' && Date.now() - (fresh.get(s.id) ?? 0) < 6e5 && !panes.has(s.id)
    const extra = (s: Sess) => [s.subagents ? `${s.subagents} helper${s.subagents === 1 ? '' : 's'}` : '', s.background ? `${s.background} in background` : ''].filter(Boolean).join(' · ')
    const row = (s: Sess) => { const k = look(s), on = panes.has(s.id); return `<div class="dki ${k}${on ? ' on' : ''}${s.id === cur && on ? ' cur' : ''}${isFresh(s) ? ' fresh' : ''}" data-s="${esc(s.id)}" draggable="true" role="button" tabindex="0" title="${esc(s.name)}"><i></i><div><b>${esc(s.name)}</b><small>${esc(k === 'need' ? s.wait?.tool ? `Asks to use ${s.wait.tool}` : 'Waiting for your answer' : k === 'limit' ? 'Usage limit reached' : k === 'sleep' ? 'Asleep' : s.line || (k === 'shell' ? short(s.cwd.split('/').pop() ?? '') : WORD[k]))}</small></div><em>${k === 'shell' ? '' : ago(s.since)}</em><button data-a="beside" title="Open beside the others">${li('layers', 13)}</button></div>` }
    const drawRail = () => {
      const g = groups(); patch(rail, g.map(({ n, l }) => { const c = shut.has(n) && !query, need = l.filter((s) => look(s) === 'need').length, w = l.filter((s) => look(s) === 'work').length; return `<section><header><button data-g="${esc(n)}" aria-expanded="${!c}">${li(c ? 'chevron' : 'caret', 12)}<b title="${esc(n)}">${esc(short(n))}</b>${need ? `<em class="need">${need}</em>` : ''}${w ? `<em class="work">${w}</em>` : ''}<span>${l.length}</span></button><button data-a="project" data-n="${esc(n)}" title="Open all of these side by side">${li('grid', 13)}</button><button data-a="shell" data-p="${esc(l.find((s) => s.cwd && s.cwd !== '/')?.cwd ?? '')}" title="New shell in this project">${li('term', 13)}</button></header>${c ? '' : l.map(row).join('')}</section>` }).join('') || (loaded || err ? `<p class="dkn">${esc(err || (query ? 'No session matches.' : 'No session is running.'))}</p>` : pload('Reading your sessions', 'sm', { col: true })))
    }

    // ---------- top ----------
    const drawTop = () => { const c = { need: 0, work: 0 }; for (const s of list) { const k = look(s); if (k === 'need') c.need++; else if (k === 'work') c.work++ } const n = open().length
      patch(top, `<div class="dkseg"><button data-a="work" aria-pressed="${view === 'work'}">${li('layers', 13)}Workspace${n ? `<em>${n}</em>` : ''}</button><button data-a="all" aria-pressed="${view === 'all'}">${li('grid', 13)}Overview<em>${list.length}</em></button></div>${c.need ? `<button class="need" data-a="next" title="Go to the next one that needs you">${li('bell-ring', 13)}${c.need} need${c.need === 1 ? 's' : ''} you</button>` : ''}${c.work ? `<span class="dkwk"><i></i>${c.work} working</span>` : ''}<span class="gapx"></span>${view === 'work' && n > 1 ? `<div class="dkseg lay"><button data-l="grid" title="Even grid">${li('grid', 14)}</button><button data-l="cols" title="Side by side">${li('pause', 14)}</button><button data-l="rows" title="One above another">${li('rows', 14)}</button><button data-l="main" title="One large, the rest small">${li('board', 14)}</button></div><button class="ib${all ? ' hot' : ''}" data-a="sync" aria-pressed="${all}" title="What you type goes to every open pane">${li('live', 14)}${all ? 'Typing to all' : ''}</button>` : ''}<button data-a="team" title="Give one task to several agents">${li('users', 14)}Team</button><button data-a="shell" title="New shell (${MAC ? '⌘⇧T' : 'from the menu'})">${li('term', 14)}Shell</button><button class="pri" data-a="new" title="New agent (${key('T')})">${li('plus', 14)}Agent</button><button class="ib" data-a="side" aria-pressed="${!sideEl.hidden}" title="Changes, files and search (${key('B')})">${li('commit', 14)}</button>`) }
    const drawBar = () => { const t = lost ? '<span>The live connection was lost. Connecting again…</span>' : err ? `<span>${esc(err)}</span>` : loaded && !engine ? `<span>The engine that runs your sessions is not started.</span>${canStart ? '<button data-a="engine">Start it</button>' : '<span>Hivemind is not installed on this computer.</span>'}` : loaded && !app ? `<span>Hivemind is closed. Your open sessions still run, and you can use them. New agents, sleep and connect need its engine.</span>${canStart ? '<button data-a="engine">Start it in the background</button>' : ''}` : ''; bar.hidden = !t; patch(bar, t) }

    // ---------- middle: panes ----------
    const typed = (from: string, d: string) => { if (all) { for (const p of panes.values()) line.write(p.id, d) } else line.write(from, d) }
    const make = (id: string): Pane => {
      const p: Pane = { id, el: h('section', 'dkp', `<header draggable="true"></header><div class="dkpb"></div><div class="dkask" hidden></div><div class="dkfind" hidden><input placeholder="Find in this terminal" aria-label="Find in this terminal"><button data-a="findprev" title="Earlier">${li('up', 13)}</button><button data-a="findnext" title="Later">${li('down', 13)}</button><button data-a="findx" title="Close">${li('x', 13)}</button></div>`), body: null as unknown as HTMLElement, term: null, chat: null, mode: modes.get(id) ?? 'term', state: '', ask: null }
      p.el.dataset.p = id; p.body = p.el.querySelector<HTMLElement>('.dkpb')!; p.el.addEventListener('pointerdown', () => focus(id, false), true); p.el.addEventListener('focusin', () => focus(id, false)); pbox.appendChild(p.el); panes.set(id, p); return p
    }
    const fill = (p: Pane) => {
      p.term?.stop(); p.chat?.stop(); p.term = null; p.chat = null; const s = sess(p.id), mode = p.mode; p.state = ''
      if (s?.asleep) { p.body.innerHTML = `<div class="dkz">${li('moon', 22)}<b>This session is asleep</b><p>Its conversation is kept. Wake it to go on.</p><button data-a="wake" class="pri">Wake it</button></div>`; return }
      if (mode === 'chat') { p.body.replaceChildren(); p.chat = openChat(p.body, p.id, { agent: s?.agent ?? '', key: (k) => line.write(p.id, k), send: async (t, now) => { if (app && s?.tile) { const r = await post('/act', { id: p.id, op: 'send', text: t, interrupt: now }); return r.ok ? '' : r.error ?? 'It was not sent.' } if (now) line.write(p.id, '\x1b'); line.write(p.id, t, true); window.setTimeout(() => line.write(p.id, '\r'), 180); return '' } }); return }
      p.body.innerHTML = '<p class="dkn">Connecting…</p>'
      void openTerm(p.body, p.id, line, { font, typed: (d) => typed(p.id, d), note: say, state: (st, why) => { p.state = st; if (st === 'ended') say(`${sess(p.id)?.name ?? 'The session'} has ended.`); if (st === 'none') { p.body.innerHTML = `<div class="dkz">${li('term', 22)}<b>This session is not running</b><p>${esc(why ?? '')}</p></div>` } if (st !== 'live') void load() } }).then((t) => { if (gone || panes.get(p.id) !== p || p.mode !== 'term' || p.term) { t.stop(); return } p.term = t; if (p.id === cur && !modal.innerHTML && (document.activeElement === document.body || p.el.contains(document.activeElement))) t.focus() }).catch(() => { p.body.innerHTML = '<p class="dkn">The terminal could not be opened.</p>' })
    }
    const head = (p: Pane) => { const s = sess(p.id), hd = p.el.querySelector<HTMLElement>('header')!; if (!s) return; const k = look(s), ex = extra(s); p.el.className = `dkp ${k}${p.id === cur ? ' cur' : ''}${all ? ' all' : ''}`
      patch(hd, `<i></i><b title="${esc(s.name)}">${esc(s.name)}</b><small>${esc([k === 'shell' ? short(s.group) : WORD[k], k === 'shell' ? '' : ex, k === 'shell' ? '' : short(s.group)].filter(Boolean).join(' · '))}</small><span class="gapx"></span>${s.kind === 'agent' ? `<button data-a="mode" title="${p.mode === 'term' ? 'Show it as a conversation' : 'Show the terminal'} (${key('I')})">${li(p.mode === 'term' ? 'talk' : 'term', 13)}</button>` : ''}<button data-a="split" title="Open another beside it (${key('D')})">${li('layers', 13)}</button><button data-a="max" title="${max === p.id ? 'Back to all panes' : 'Enlarge'} (${MAC ? '⌘⏎' : 'Ctrl Shift Enter'})">${li(max === p.id ? 'min' : 'full', 13)}</button><button data-a="more" title="More">${li('settings', 13)}</button><button data-a="hide" title="Take it off the workspace. The session goes on">${li('x', 13)}</button>`) }
    const heads = () => panes.forEach(head)
    /** Puts every pane in its place. Panes are moved, never rebuilt, so a terminal keeps its screen. */
    const lay = () => {
      const want = open(); for (const [id, p] of panes) if (!want.includes(id)) { p.term?.stop(); p.chat?.stop(); p.el.remove(); panes.delete(id) }
      for (const id of want) if (sess(id)) { let p = panes.get(id); if (!p) { p = make(id); fill(p); if (look(sess(id)!) === 'need') void question(id) } else if (!!p.el.querySelector('.dkz [data-a=wake]') !== !!sess(id)!.asleep) fill(p) }
      const w = pbox.clientWidth, ht = pbox.clientHeight, big = max && panes.has(max) ? max : '', at = place(tree, { x: 0, y: 0, w, h: ht }, 6)
      for (const [id, p] of panes) { const r = big ? { x: 0, y: 0, w, h: ht } : at.panes.get(id); p.el.hidden = !!big && id !== big; if (r) p.el.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` }
      pbox.querySelectorAll('.dkg').forEach((x) => x.remove()); if (!big) for (const b of at.bars) { const g = h('div', 'dkg ' + b.d); g.style.cssText = `left:${b.at.x}px;top:${b.at.y}px;width:${b.at.w}px;height:${b.at.h}px`; g.addEventListener('pointerdown', (e) => { e.preventDefault(); g.setPointerCapture(e.pointerId); const o = pbox.getBoundingClientRect(), mv = (q: PointerEvent) => { if (!tree) return; const k = b.d === 'r' ? (q.clientX - o.left - b.box.x) / b.box.w : (q.clientY - o.top - b.box.y) / b.box.h; tree = ratio(tree, b.path, room(tree, b.path, k, b.d === 'r' ? b.box.w : b.box.h)); const a2 = place(tree, { x: 0, y: 0, w, h: ht }, 6); for (const [id, p] of panes) { const r = a2.panes.get(id); if (r) p.el.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` } const nb = a2.bars.find((x) => x.path === b.path); if (nb) { g.style.left = nb.at.x + 'px'; g.style.top = nb.at.y + 'px' } }, up = () => { g.removeEventListener('pointermove', mv); store(); lay() }; g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up, { once: true }); g.addEventListener('pointercancel', up, { once: true }) }); pbox.appendChild(g) }
      let none = pbox.querySelector('.dknone'); if (!want.length && loaded) { if (!none) { none = h('div', 'dknone', `${li('term', 30)}<h3>Nothing is open here</h3><p>Click a session on the left, or start something new.</p><div><button class="pri" data-a="new">${li('plus', 14)}New agent</button><button data-a="shell">${li('term', 14)}New shell</button>${list.length ? `<button data-a="busy">${li('grid', 14)}Open what is active</button>` : ''}</div>`); pbox.appendChild(none) } } else none?.remove()
      heads(); aim()
    }
    const aim = () => { const s = sess(cur); if (side && !sideEl.hidden) side.root(s && s.cwd !== '/' ? s.cwd : '', short(s?.group ?? '')) }
    const focus = (id: string, take = true) => { if (id !== cur) { cur = id; store(); drawRail(); heads(); aim() } fresh.delete(id); if (take) { const p = panes.get(id); p?.term?.focus(); p?.chat?.focus() } }
    /** Opens a session: goes to its pane when it has one, else takes the place of the pane you are in, or goes beside it. */
    const show = (id: string, beside?: Side) => {
      if (!sess(id)) { void load(); return } view = 'work'; paintView(); if (!open().includes(id)) { if (!tree || !cur || !open().includes(cur)) tree = tree && !beside ? put(tree, id, open()[0]!, 'r') : tree ? put(tree, id, open()[0]!, beside!) : { id }; else if (beside) tree = put(tree, id, cur, beside); else tree = swapOut(tree, cur, id) } else if (max && max !== id) max = ''
      tree = roomy(tree, pbox.clientWidth, pbox.clientHeight)
      if (max && beside) max = ''; else if (max) max = id; cur = id; store(); lay(); drawRail(); drawTop(); window.setTimeout(() => focus(id), 30)
    }
    const swapOut = (n: Node, from: string, to: string): Node => ('id' in n ? { id: n.id === from ? to : n.id } : { ...n, a: swapOut(n.a, from, to), b: swapOut(n.b, from, to) })
    const hide = (id: string) => { const l = open(), i = l.indexOf(id); tree = drop(tree, id); if (max === id) max = ''; if (cur === id) cur = open()[Math.min(i, open().length - 1)] ?? ''; if (open().length < 2) all = false; store(); lay(); drawRail(); drawTop(); if (cur) focus(cur) }
    const openMany = (l: string[]) => { const m = l.slice(0, 9); if (!m.length) { say('There is nothing to open.'); return } max = ''; tree = grid(m, pbox.clientWidth || 1600, pbox.clientHeight || 900); cur = m[0]!; view = 'work'; paintView(); store(); lay(); drawRail(); drawTop(); if (l.length > 9) say(`The first 9 of ${l.length} are open.`) }
    const setMode = (p: Pane, m: 'term' | 'chat') => { p.mode = m; modes.set(p.id, m); keep('dk.chat', [...modes].filter(([k, v]) => v === 'chat' && sess(k)).map(([k]) => k).join('|')); fill(p); head(p); window.setTimeout(() => focus(p.id), 60) }

    // ---------- a question, answered with a click ----------
    const askHtml = (a: Ask) => `<pre>${esc(a.q)}</pre><div>${a.choices.map((c) => `<button data-n="${c.n}"${c.n === 1 ? ' class="pri"' : ''}><kbd>${c.n}</kbd>${esc(c.t)}</button>`).join('')}</div>`
    const question = async (id: string) => { const p = panes.get(id); if (!p) return; const s = sess(id), j = s && look(s) === 'need' ? await get<{ ask?: Ask | null }>(`/ask?id=${encodeURIComponent(id)}`) : { ask: null }; if (gone || panes.get(id) !== p) return; p.ask = j.ask ?? null; const box = p.el.querySelector<HTMLElement>('.dkask')!; box.hidden = !p.ask || p.mode === 'term' && !!p.el.querySelector('.dkpb')?.contains(document.activeElement); patch(box, p.ask ? askHtml(p.ask) : '') }
    const reply = async (id: string, a: Ask, n: number) => { const r = await post('/answer', { id, n, sig: a.sig }); say(r.ok ? 'Answered.' : r.error ?? 'It was not answered.'); window.setTimeout(() => void question(id), 500); if (view === 'all') window.setTimeout(() => void drawAll(), 700) }

    // ---------- overview ----------
    const asks = new Map<string, Ask>(); let ovBusy = false
    const drawAll = async () => {
      if (ovBusy) return; ovBusy = true; const l = groups().flatMap((g) => g.l).filter((s) => s.live), out: Record<string, string> = {}; asks.clear()
      for (let i = 0; i < l.length; i += 20) { const r = await get<{ screens?: Record<string, string>; asks?: Record<string, Ask> }>('/peek?ids=' + l.slice(i, i + 20).map((s) => encodeURIComponent(s.id)).join(',')); Object.assign(out, r.screens ?? {}); for (const [k, a] of Object.entries(r.asks ?? {})) if (sess(k)?.kind === 'agent') asks.set(k, a) }
      ovBusy = false; if (gone || view !== 'all') return
      patch(over, groups().map(({ n, l: ls }) => `<section><h3>${esc(short(n))}<em>${ls.length}</em><button data-a="project" data-n="${esc(n)}">Open side by side</button></h3><div>${ls.map((s) => { const a = asks.get(s.id), k = a ? 'need' : look(s); return `<article class="${k}${isFresh(s) ? ' fresh' : ''}" data-s="${esc(s.id)}" tabindex="0" role="button"><header><i></i><b title="${esc(s.name)}">${esc(s.name)}</b><small>${WORD[k]}${s.since && k !== 'shell' ? ' · ' + ago(s.since) : ''}</small></header><pre>${esc((out[s.id] ?? '').split('\n').filter((x) => !/^[\s─━╭╮╰╯│]*$/.test(x)).slice(-13).join('\n') || (k === 'sleep' ? 'Asleep' : ''))}</pre>${a ? `<div class="dkask">${askHtml(a)}</div>` : extra(s) ? `<footer>${esc(extra(s))}</footer>` : ''}</article>` }).join('')}</div></section>`).join('') || '<p class="dkn">No session is running.</p>')
    }
    const paintView = () => { over.hidden = view !== 'all'; pbox.style.visibility = view === 'all' ? 'hidden' : ''; if (view === 'all') { if (!over.innerHTML) over.innerHTML = pload('Reading every screen', 'md', { fill: true, col: true }); void drawAll() } }

    // ---------- small windows: new, team, switch ----------
    const shutModal = () => { modal.hidden = true; modal.innerHTML = ''; if (cur && view === 'work') focus(cur) }
    const dialog = (cls: string, html: string) => { menu.hidden = true; modal.className = 'dkmodal ' + cls; modal.innerHTML = html; modal.hidden = false; return modal.firstElementChild as HTMLElement }
    const getOpts = async () => { const j = await get<Opts>('/options'); if (j.folders) opts = j; return opts }
    const optn = (l: { id: string; name: string }[], v = '') => l.map((x) => `<option value="${esc(x.id)}"${x.id === v ? ' selected' : ''}>${esc(x.name)}</option>`).join('')
    const here = () => { const s = sess(cur); return s?.cwd && s.cwd !== '/' ? s.cwd : keep('dk.folder') }
    const form = async (kind: 'new' | 'team', beside = false) => {
      const f0 = dialog('', `<form class="dkform"><h3>${kind === 'new' ? 'New agent' : 'One task, several agents'}</h3>${pload('', 'sm')}</form>`); const o = await getOpts(); if (gone || modal.firstElementChild !== f0) return
      if (!o?.folders.length || !o.agents.length) { f0.innerHTML = `<h3>${o ? (o.agents.length ? 'No project was found' : 'No agent was found') : 'The projects could not be read'}</h3><p>${o && !o.agents.length ? 'Check that Claude Code is installed, then try again.' : 'Add your project folders in Setup, Projects.'}</p><footer><button type="button" data-a="close">Close</button></footer>`; return }
      const at = here(), common = `<label>Project<select name="folder">${optn(o.folders.map((f) => ({ id: f.path, name: f.name })), at)}</select></label><label>Agent<select name="agent">${optn(o.agents.map((a) => ({ id: a, name: a[0]!.toUpperCase() + a.slice(1) })), keep('dk.agent') || 'claude')}</select></label><label data-cl>What it may do<select name="mode">${optn(o.modes)}</select></label><label data-cl>Model<select name="model">${optn(o.models)}</select></label>`
      f0.dataset.kind = kind; if (beside) f0.dataset.beside = '1'
      f0.innerHTML = kind === 'new' ? `<h3>New agent</h3><label class="w">What should it do? <small>optional</small><textarea name="prompt" rows="3" maxlength="4000"></textarea></label>${common}<label class="w">Conversation<select name="resume"><option value="">Start a new one</option></select></label><label>Name <small>optional</small><input name="name" maxlength="80" autocomplete="off"></label><label>Own branch <small>optional</small><input name="branch" maxlength="120" autocomplete="off" placeholder="feature/my-change" title="Works in a separate copy of the project on this branch, so it does not touch your files"></label><p class="e" role="alert"></p><footer><button type="button" data-a="close">Cancel</button><button class="pri" type="submit">Start</button></footer>`
        : `<h3>One task, several agents</h3><p class="w">Each line below gets its own agent, all at the same time. Write {item} in the task where the line belongs.</p><label class="w">Task<textarea name="prompt" rows="3" maxlength="4000" placeholder="Review the {item} module and list real bugs"></textarea></label><label class="w">Split by, one a line <small>up to 8</small><textarea name="items" rows="4" placeholder="login\nbilling\nsearch"></textarea></label>${common}<label class="w">Send their finished replies to<select name="to"><option value="">Nobody</option>${optn(list.filter((s) => s.kind === 'agent' && s.tile && !s.asleep).map((s) => ({ id: s.id, name: s.name })))}</select></label><label class="w c"><input type="checkbox" name="apart"> Give each its own branch and copy of the project</label><p class="e" role="alert"></p><footer><button type="button" data-a="close">Cancel</button><button class="pri" type="submit">Start them</button></footer>`
      past(f0 as HTMLFormElement); f0.querySelector('textarea')?.focus()
    }
    const past = (f: HTMLFormElement) => { const d = new FormData(f), folder = String(d.get('folder')), agent = String(d.get('agent')), sl = f.querySelector<HTMLSelectElement>('[name=resume]'); f.querySelectorAll<HTMLElement>('[data-cl]').forEach((x) => { x.hidden = agent !== 'claude' }); if (!sl) return; sl.length = 1; void get<{ sessions?: { id: string; title: string; at: number }[] }>(`/sessions?agent=${encodeURIComponent(agent)}&folder=${encodeURIComponent(folder)}`).then((j) => { const n = new FormData(f); if (n.get('folder') !== folder || n.get('agent') !== agent) return; sl.length = 1; for (const s of j.sessions ?? []) sl.add(new Option(`Go on with: ${s.title.slice(0, 80)}${s.at ? ' · ' + ago(s.at < 1e11 ? s.at * 1000 : s.at) : ''}`, s.id)) }) }
    const submit = async (f: HTMLFormElement) => {
      const go = f.querySelector<HTMLButtonElement>('.pri')!, e = f.querySelector<HTMLElement>('.e')!, d = Object.fromEntries(new FormData(f)) as Record<string, string>; if (go.disabled) return; go.disabled = true; go.textContent = 'Starting…'; e.textContent = ''; keep('dk.folder', d.folder); keep('dk.agent', d.agent)
      if (f.dataset.kind === 'team') { const r = await post<{ ids?: string[] }>('/team', { ...d, apart: !!d.apart, items: (d.items ?? '').split('\n') }); if (r.ids?.length) { shutModal(); await load(); openMany(r.ids); if (r.error) say('Some did not start. ' + r.error); return } e.textContent = r.error ?? 'They could not be started.' }
      else { const r = await post<{ id?: string }>('/start', { ...d, kind: 'agent' }); if (r.id) { shutModal(); await load(); show(r.id, open().length && f.dataset.beside ? 'r' : undefined); return } e.textContent = r.error ?? 'It could not be started.' }
      go.disabled = false; go.textContent = 'Start'
    }
    const shell = async (folder?: string, beside: Side = 'b') => { let at = folder || here(); if (!at) { const o = await getOpts(); at = o?.folders[0]?.path ?? '' } if (!at) { say('Add a project folder first: Setup, Projects.'); return } const r = await post<{ id?: string }>('/start', { kind: 'shell', folder: at }); if (!r.id) { say(r.error ?? 'The shell could not be started.'); return } await load(); show(r.id, open().length ? beside : undefined) }
    /** The quick list: go to a session, or open it beside the pane you are in. */
    let pick: Side | '' = '', pi = 0
    const switcher = (beside: Side | '' = '') => { pick = beside; pi = 0; const b = dialog('', `<div class="dksw"><input placeholder="${beside ? 'Open beside this one' : 'Go to a session'}" aria-label="Find a session"><div></div></div>`); drawPick(); b.querySelector('input')!.focus() }
    const picks = () => { const w = (modal.querySelector<HTMLInputElement>('.dksw input')?.value ?? '').toLowerCase().split(/\s+/).filter(Boolean); return [...list.filter((s) => !(pick && s.id === cur) && w.every((x) => `${s.name} ${s.group} ${s.agent} ${WORD[look(s)]}`.toLowerCase().includes(x))).sort((a, b) => RANK[look(a)] - RANK[look(b)] || b.since - a.since).map((s) => ({ id: s.id, k: look(s) as string, t: s.name, d: `${WORD[look(s)]} · ${short(s.group)}` })), { id: '+agent', k: 'plus', t: 'New agent', d: '' }, { id: '+shell', k: 'plus', t: 'New shell here', d: '' }] }
    const drawPick = () => { const l = picks(); pi = Math.max(0, Math.min(pi, l.length - 1)); const b = modal.querySelector('.dksw>div'); if (b) { patch(b, l.map((x, i) => `<button data-pick="${esc(x.id)}" class="${x.k}${i === pi ? ' on' : ''}">${x.k === 'plus' ? li('plus', 12) : '<i></i>'}<b>${esc(x.t)}</b><small>${esc(x.d)}</small></button>`).join('')); b.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) } }
    const take = (id: string) => { const b = pick; shutModal(); if (id === '+agent') void form('new', !!b); else if (id === '+shell') void shell('', b || 'b'); else show(id, b || undefined) }
    const popup = (at: HTMLElement, id: string) => {
      const s = sess(id); if (!s) return; const ag = s.kind === 'agent' && !!s.tile, others = list.filter((x) => x.kind === 'agent' && x.tile && x.id !== id && !x.asleep)
      menu.dataset.s = id; menu.innerHTML = `<form data-f="name"><input name="name" value="${esc(s.name)}" maxlength="80" aria-label="Name" autocomplete="off"><button>Rename</button></form><hr><button data-m="shell">${li('term', 13)}New shell in its folder</button><button data-m="find">${li('search', 13)}Find in the terminal<kbd>${key('F')}</kbd></button><button data-m="files">${li('folder', 13)}Changes and files<kbd>${key('B')}</kbd></button><div class="fs"><span>Text size</span><button data-m="f-">A−</button><button data-m="f+">A+</button></div>${ag ? `<hr><button data-m="${s.asleep ? 'wake' : 'sleep'}">${li('moon', 13)}${s.asleep ? 'Wake' : 'Put to sleep'}</button>${others.length ? `<form data-f="to"><select name="to" aria-label="Another agent">${optn(others.map((x) => ({ id: x.id, name: x.name })))}</select><button data-o="connect" title="Its finished replies go to that agent">Send replies</button><button data-o="disconnect" title="Stop sending them">Stop</button></form>` : ''}` : ''}<hr><button class="bad" data-m="end">${li('x', 13)}End this session</button>`
      menu.hidden = false; const r = at.getBoundingClientRect(), o = el.getBoundingClientRect(); menu.style.left = Math.max(8, Math.min(o.width - menu.offsetWidth - 8, r.right - o.left - menu.offsetWidth)) + 'px'; menu.style.top = Math.max(8, Math.min(o.height - menu.offsetHeight - 8, r.bottom - o.top + 4)) + 'px'
    }
    const act = async (id: string, op: string, more: object = {}, good = '') => { const r = await post('/act', { id, op, ...more }); say(r.ok ? good : r.error ?? 'It did not work.'); await load(); return !!r.ok }
    const finder = (id: string, on: boolean) => { const p = panes.get(id), b = p?.el.querySelector<HTMLElement>('.dkfind'); if (!p || !b) return; if (on && p.mode !== 'term') setMode(p, 'term'); b.hidden = !on; if (on) b.querySelector('input')!.select(); else { p.term?.find(''); p.term?.focus() } }
    const sideShow = (on: boolean) => { sideEl.hidden = !on; keep('dk.side', on ? '1' : ''); if (on && !side) side = openSide($('.dksh'), { close: () => sideShow(false), give: (t) => { if (!panes.has(cur)) { say('Open a session first.'); return } line.write(cur, t + ' ', true); say('Added to the session.'); focus(cur) } }); drawTop(); lay() }
    const layout = (k: string) => { const l = open(); max = ''; tree = k === 'grid' ? grid(l, pbox.clientWidth, pbox.clientHeight) : k === 'main' ? mainSide([cur, ...l.filter((x) => x !== cur)]) : lines(l, k === 'cols' ? 'r' : 'c'); store(); lay() }
    const next = () => { const l = groups().flatMap((g) => g.l).filter((s) => look(s) === 'need'); if (!l.length) return; show(l[(l.findIndex((s) => s.id === cur) + 1) % l.length]!.id) }

    // ---------- events ----------
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement, b = t.closest<HTMLElement>('button'), pane = t.closest<HTMLElement>('.dkp')?.dataset.p ?? '', d = b?.dataset ?? {}; if (!menu.hidden && !t.closest('.dkmenu')) menu.hidden = true
      if (t === modal) { shutModal(); return }
      if (t.closest('.dkside')) return
      if (d.pick) { take(d.pick); return }
      if (d.n && t.closest('.dkask')) { const id = pane || t.closest<HTMLElement>('[data-s]')!.dataset.s!, a = pane ? panes.get(pane)?.ask : asks.get(id); if (a) void reply(id, a, Number(d.n)); return }
      if (d.m) { const id = menu.dataset.s!; if (d.m === 'f-' || d.m === 'f+') { font = Math.max(9, Math.min(22, font + (d.m === 'f+' ? 1 : -1))); keep('dk.font', String(font)); panes.forEach((p) => p.term?.font(font)); return } if (d.m === 'end' && !b!.classList.contains('sure')) { b!.classList.add('sure'); b!.lastChild!.textContent = 'End it? Its process stops'; return } menu.hidden = true; if (d.m === 'shell') void shell(sess(id)?.cwd); else if (d.m === 'find') finder(id, true); else if (d.m === 'files') { focus(id, false); sideShow(true) } else if (d.m === 'end') void act(id, 'close', {}, 'Ended.').then((ok) => { if (ok) { hide(id); void load() } }); else void act(id, d.m, {}, d.m === 'sleep' ? 'Asleep. Its conversation is kept.' : 'Awake.'); return }
      if (d.g) { if (!shut.delete(d.g)) shut.add(d.g); keep('dk.shut', [...shut].join('|')); drawRail(); return }
      if (d.l) { layout(d.l); return }
      switch (d.a) {
        case 'new': void form('new'); return
        case 'team': void form('team'); return
        case 'shell': void shell(d.p); return
        case 'close': shutModal(); return
        case 'work': view = 'work'; paintView(); drawTop(); return
        case 'all': view = 'all'; paintView(); drawTop(); return
        case 'next': next(); return
        case 'sync': all = !all; drawTop(); heads(); say(all ? 'What you type now goes to every open pane.' : 'You type to one pane again.'); if (cur) focus(cur); return
        case 'side': sideShow(sideEl.hidden); return
        case 'engine': b!.setAttribute('disabled', ''); void post('/engine', {}).then((r) => { say(r.ok ? 'Starting. This takes a few seconds.' : r.error ?? ''); window.setTimeout(() => void load(), 4000) }); return
        case 'project': openMany(groups().find((g) => g.n === d.n)?.l.filter((s) => !s.asleep).map((s) => s.id) ?? []); return
        case 'busy': openMany(list.filter((s) => RANK[look(s)] <= 1).map((s) => s.id).slice(0, 6)); return
        case 'beside': show(t.closest<HTMLElement>('[data-s]')!.dataset.s!, 'r'); return
        case 'mode': { const p = panes.get(pane)!; setMode(p, p.mode === 'term' ? 'chat' : 'term'); return }
        case 'split': focus(pane, false); switcher('r'); return
        case 'max': max = max === pane ? '' : pane; lay(); focus(pane); return
        case 'more': popup(b!, pane); return
        case 'hide': hide(pane); return
        case 'wake': void act(pane, 'wake', {}, 'Awake.'); return
        case 'findx': finder(pane, false); return
        case 'findnext': case 'findprev': panes.get(pane)?.term?.find(b!.parentElement!.querySelector('input')!.value, d.a === 'findprev'); return
      }
      const s = t.closest<HTMLElement>('[data-s]')?.dataset.s; if (s && !t.closest('.dkmenu') && !(t.closest('.dkask'))) show(s, e.metaKey || e.altKey ? 'r' : undefined)
    }
    const onSubmit = (e: SubmitEvent) => { const f = e.target as HTMLFormElement; if (f.closest('.dkp,.dkside')) return; e.preventDefault(); if (f.classList.contains('dkform')) { void submit(f); return } const id = menu.dataset.s!, d = new FormData(f); menu.hidden = true; if (f.dataset.f === 'name') void act(id, 'rename', { name: d.get('name') }, 'Renamed.'); else { const op = (e.submitter as HTMLElement | null)?.dataset.o ?? 'connect'; void act(id, op, { to: d.get('to') }, op === 'connect' ? 'Its finished replies now go there.' : 'Its replies no longer go there.') } }
    const onInput = (e: Event) => { const t = e.target as HTMLInputElement; if (t.closest('.dkq')) { query = t.value.trim(); drawRail(); if (view === 'all') void drawAll() } else if (t.closest('.dksw')) { pi = 0; drawPick() } else if (t.closest('.dkfind')) panes.get(t.closest<HTMLElement>('.dkp')!.dataset.p!)?.term?.find(t.value) }
    const onChange = (e: Event) => { const t = e.target as HTMLSelectElement, f = t.closest<HTMLFormElement>('.dkform'); if (f && /^(folder|agent)$/.test(t.name)) past(f) }
    const onKey = (e: KeyboardEvent) => {
      if (gone || el.offsetParent === null && !el.isConnected) return; const t = e.target as HTMLElement, mod = MAC ? e.metaKey && !e.ctrlKey && !e.altKey : e.ctrlKey && e.shiftKey, k = e.key.toLowerCase(), done = () => { e.preventDefault(); e.stopPropagation() }
      if (!modal.hidden) { if (e.key === 'Escape') { done(); shutModal() } else if (modal.querySelector('.dksw')) { if (k === 'arrowdown' || k === 'arrowup') { done(); pi += k === 'arrowdown' ? 1 : -1; drawPick() } else if (k === 'enter') { done(); const x = picks()[pi]; if (x) take(x.id) } } else if (k === 'enter' && e.metaKey) { done(); modal.querySelector('form')?.requestSubmit() } return }
      if (!menu.hidden && e.key === 'Escape') { done(); menu.hidden = true; return }
      if (t.closest?.('.dkfind')) { if (k === 'escape') { done(); finder(cur, false) } else if (k === 'enter') { done(); panes.get(cur)?.term?.find((t as HTMLInputElement).value, e.shiftKey) } return }
      if (t.closest?.('.dkq') && (k === 'enter' || k === 'escape')) { done(); const s = groups()[0]?.l[0]; if (k === 'enter' && s) show(s.id); query = ''; (t as HTMLInputElement).value = ''; t.blur(); drawRail(); return }
      if ((k === 'enter' || k === ' ') && t.matches?.('[data-s][tabindex]')) { done(); show(t.dataset.s!, e.metaKey ? 'r' : undefined); return }
      if (!mod) { if (!/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.isContentEditable && !e.metaKey && !e.ctrlKey && !e.altKey && k === 'n' && !t.closest?.('.dkside')) { done(); void form('new') } return }
      if (k === 't') { done(); if (e.shiftKey && MAC) void shell(); else void form('new', true) } else if (k === 'd') { done(); switcher(e.shiftKey && MAC ? 'b' : 'r') } else if (k === 'j') { done(); switcher() } else if (k === 'b') { done(); sideShow(sideEl.hidden) } else if (k === 'f' && !t.closest?.('.dkside')) { done(); if (cur) finder(cur, true) } else if (k === 'i') { done(); const p = panes.get(cur); if (p && sess(cur)?.kind === 'agent') setMode(p, p.mode === 'term' ? 'chat' : 'term') } else if (k === 'enter') { if (t.closest?.('.dkside,.dkin')) return; done(); if (cur) { max = max ? '' : cur; lay(); focus(cur) } } else if (/^[1-9]$/.test(k)) { const id = open()[Number(k) - 1]; if (id) { done(); if (max) { max = id; lay() } focus(id) } }
    }
    // ---------- dragging: a session from the list, or a pane by its header ----------
    let drag = '', to: { id: string; side: Side | 'c' } | null = null
    const onDragStart = (e: DragEvent) => { const t = e.target as HTMLElement, id = t.closest<HTMLElement>('.dkp')?.dataset.p ?? t.closest<HTMLElement>('.dkl [data-s]')?.dataset.s; if (!id) return; drag = id; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', id); if (view === 'all') { view = 'work'; paintView(); drawTop() } el.classList.add('drag') }
    const onDragOver = (e: DragEvent) => {
      if (!drag) return; const o = work.getBoundingClientRect(), x = e.clientX - o.left, y = e.clientY - o.top; if (x < 0 || y < 0 || x > o.width || y > o.height) { dz.hidden = true; to = null; return } e.preventDefault()
      const at = place(tree, { x: 0, y: 0, w: pbox.clientWidth, h: pbox.clientHeight }, 6).panes, hit = max ? undefined : [...at].find(([, r]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); let r = hit?.[1] ?? { x: 0, y: 0, w: o.width, h: o.height }; if (!hit) to = { id: cur, side: 'r' }
      else { const fx = (x - r.x) / r.w, fy = (y - r.y) / r.h, m = Math.min(fx, 1 - fx, fy, 1 - fy), sd: Side | 'c' = m > 0.26 ? 'c' : m === fx ? 'l' : m === 1 - fx ? 'r' : m === fy ? 't' : 'b'; to = { id: hit[0], side: sd }; r = sd === 'l' ? { ...r, w: r.w / 2 } : sd === 'r' ? { ...r, x: r.x + r.w / 2, w: r.w / 2 } : sd === 't' ? { ...r, h: r.h / 2 } : sd === 'b' ? { ...r, y: r.y + r.h / 2, h: r.h / 2 } : r }
      dz.hidden = to.id === drag; dz.style.cssText = `left:${r.x + pbox.offsetLeft}px;top:${r.y + pbox.offsetTop}px;width:${r.w}px;height:${r.h}px`
    }
    const onDrop = (e: DragEvent) => { if (!drag) return; const id = drag, w = to; onDragEnd(); if (!w || w.id === id || !work.contains(e.target as HTMLElement)) return; e.preventDefault(); max = ''; if (!tree || !w.id) tree = { id }; else if (w.side === 'c') tree = open().includes(id) ? swap(tree, id, w.id) : swapOut(tree, w.id, id); else tree = put(tree, id, w.id, w.side); tree = roomy(tree, pbox.clientWidth, pbox.clientHeight); cur = id; store(); lay(); drawRail(); drawTop(); focus(id) }
    const onDragEnd = () => { drag = ''; to = null; dz.hidden = true; el.classList.remove('drag') }
    $('.dkgrip').addEventListener('pointerdown', (e) => { const g = e.currentTarget as HTMLElement; e.preventDefault(); g.setPointerCapture(e.pointerId); const mv = (q: PointerEvent) => { const w = Math.max(280, Math.min(el.clientWidth * 0.62, el.getBoundingClientRect().right - q.clientX)); sideEl.style.width = w + 'px'; keep('dk.sidew', String(Math.round(w))) }; g.addEventListener('pointermove', mv); g.addEventListener('pointerup', () => g.removeEventListener('pointermove', mv), { once: true }) })
    const onWant = () => { if (wanted) { const w = full(wanted); wanted = ''; show(w) } }
    el.addEventListener('click', onClick); el.addEventListener('submit', onSubmit); el.addEventListener('input', onInput); el.addEventListener('change', onChange); addEventListener('keydown', onKey, true); addEventListener('cortex:terminal', onWant); el.addEventListener('dragstart', onDragStart); el.addEventListener('dragover', onDragOver); el.addEventListener('drop', onDrop); el.addEventListener('dragend', onDragEnd)
    rail.addEventListener('dblclick', (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('[data-s]'); if (r) popup(r, r.dataset.s!) })
    const ro = new ResizeObserver(() => { if (!gone) lay() }); ro.observe(work); const sw = Number(keep('dk.sidew')); if (sw) sideEl.style.width = sw + 'px'
    const free = reserveKeys(['n']); drawRail(); drawTop(); if (keep('dk.side')) sideShow(true); void load(); let n = 0
    const timer = window.setInterval(() => { if (document.visibilityState !== 'visible') return; n++; if (n % 2 === 0) void load(); else if (view === 'all') void drawAll() }, 2000)
    return { unmount() { gone = true; clearInterval(timer); clearTimeout(later); clearTimeout(tt); ro.disconnect(); free(); panes.forEach((p) => { p.term?.stop(); p.chat?.stop() }); side?.stop(); line.stop(); removeEventListener('keydown', onKey, true); removeEventListener('cortex:terminal', onWant); el.remove() } }
  },
})
