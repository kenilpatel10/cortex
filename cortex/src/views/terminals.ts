import { shows } from '../core/hand'
import { shownToo } from '../core/places'
import '../ui/deck/deck.css'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { patch } from '../ui/patch'
import { pload } from '../ui/pload'
import { reserveKeys } from '../ui/keys'
import { register } from './registry'
import { get, openLine, post, type Msg, type Sess } from '../ui/deck/line'
import { openTerm, type Term } from '../ui/deck/term'
import { picking } from '../ui/deck/pick'
import { openChat, type Chat } from '../ui/deck/chat'
import { openSide, type SidePanel } from '../ui/deck/side'
import { doing, gist, tidy } from '../ui/deck/gist'
import { bot, crew, rise } from '../ui/deck/bot'
import { openMap, ring, type DeckMap, type Mark } from '../ui/deck/map'
import { alike, arrange, drop, FLIP, ids, KINDS, offers, only, place, put, ratio, read, room, roomy, rules, shape, swap, type Kind, type Node, type Side } from '../ui/deck/split'

/**
 * Terminals: the whole of Hivemind's work, inside Cortex. Hivemind only keeps the sessions running in the background.
 *   Left    every session by project, the ones that need you first; drag one into the workspace, or click it
 *   Middle  live panes you split, drag, resize and enlarge; each is a real terminal or the conversation, and a question can be answered with a click
 *   Right   the project of the pane you are in: changes and commits, files with an editor, search
 *   Map     a canvas of every project with its terminals around it; a click opens the terminal live beside it
 *   Also    Overview (every session's screen at once), a new agent or shell, one task for several agents, typing to all panes at once
 */
let wanted = '', wantPut: { id: string; text: string } | null = null
/** Text from another app, for the message box of a session. */
addEventListener('cortex:put', ((e: CustomEvent<{ id: string; text: string }>) => { wantPut = e.detail; dispatchEvent(new CustomEvent('cortex:terminal', { detail: e.detail.id })) }) as EventListener)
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
    const el = h('div', 'dk', `<aside class="dkr"><header><b>Terminals</b><button data-a="new" title="New agent (${key('T')})">${li('plus', 15)}</button></header><label class="dkq">${li('search', 13)}<input placeholder="Find a session" aria-label="Find a session"></label><div class="dkl"></div></aside><section class="dkm0"><div class="dktop"></div><div class="dkbar" hidden></div><div class="dkw"><div class="dkps"></div><div class="dkov" hidden></div><div class="dkgal" hidden></div><div class="dkmap" hidden></div><div class="dkdrop" hidden></div></div></section><aside class="dkside" hidden><div class="dkgrip" title="Drag to resize"></div><div class="dksh"></div></aside><div class="dkmenu" hidden></div><div class="dkmodal" hidden></div><div class="dktoast" role="status" hidden></div>`)
    root.appendChild(el); const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!
    const rail = $('.dkl'), top = $('.dktop'), bar = $('.dkbar'), work = $('.dkw'), pbox = $('.dkps'), over = $('.dkov'), gal = $('.dkgal'), mapEl = $('.dkmap'), dz = $('.dkdrop'), sideEl = $('.dkside'), menu = $('.dkmenu'), modal = $('.dkmodal'), toast = $('.dktoast')
    let list: Sess[] = [], engine = true, app = true, canStart = false, loaded = false, err = '', gone = false, tree: Node | null = read(keep('dk.tree')), cur = keep('dk.cur'), max = '', view: 'work' | 'map' | 'all' | 'lay' = (['work', 'all'] as const).find((v) => v === keep('dk.view')) ?? 'map', map: DeckMap | null = null, dock = '', before = '', was = keep('dk.was').split('|').filter(Boolean), query = '', all = false, font = Number(keep('dk.font')) || 13, opts: Opts | null = null, side: SidePanel | null = null, tt = 0, lost = false
    const panes = new Map<string, Pane>(), shut = new Set(keep('dk.shut').split('|').filter(Boolean)), modes = new Map<string, 'term' | 'chat'>(keep('dk.chat').split('|').filter(Boolean).map((x) => [x, 'chat'])), seen = new Map<string, number>(); try { for (const [k, v] of Object.entries(JSON.parse(keep('dk.seen') || '{}') as Record<string, number>)) seen.set(k, Number(v)) } catch { /* none */ }
    const sess = (id: string) => list.find((s) => s.id === id), open = () => ids(tree), short = (n: string) => n.replace(/^motadata-itsm-/, '')
    const say = (m: string) => { toast.textContent = m; toast.hidden = !m; clearTimeout(tt); if (m) tt = window.setTimeout(() => { toast.hidden = true }, 4200) }
    const store = () => { keep('dk.tree', tree ? JSON.stringify(tree) : ''); keep('dk.cur', cur) }

    // how panes are arranged: your choices, and the layouts you saved
    let lr = rules(keep('dk.rules')), saved: { name: string; tree: Node }[] = []; try { const j: unknown = JSON.parse(keep('dk.lays') || '[]'); if (Array.isArray(j)) saved = (j as { name?: unknown; tree?: unknown }[]).flatMap((x) => { const t = read(JSON.stringify(x?.tree ?? null)); return t && typeof x.name === 'string' ? [{ name: x.name, tree: t }] : [] }) } catch { /* none */ }
    const setRules = (x: Partial<typeof lr>) => { lr = { ...lr, ...x }; keep('dk.rules', JSON.stringify(lr)) }, keepSaved = () => keep('dk.lays', JSON.stringify(saved)), W = () => work.clientWidth - 12 || 1600, H = () => work.clientHeight - 12 || 900
    if (!keep('dk.auto')) { keep('dk.auto', '1'); setRules({ across: 0 }) }
    // the large pane stays the large one until you choose another
    let lead = keep('dk.lead'); const order = (l: string[], k: Kind, first: string) => (/^[lrtb]$/.test(k) && l.includes(first) ? [first, ...l.filter((x) => x !== first)] : l)
    const arr = (l: string[]) => { if (/^[lrtb]$/.test(lr.kind) && l.length && !l.includes(lead)) lead = l.includes(cur) ? cur : l[0]!; keep('dk.lead', lead); return roomy(arrange(order(l, lr.kind, lead), lr, W(), H()), W(), H(), lr.across) }, settle = () => { if (lr.keep && tree) tree = arr(open()); else tree = roomy(tree, W(), H(), lr.across) }
    /** What an arrangement would show: the open panes, and in its empty places the sessions that matter most now. */
    const back = () => { const l = open(), w = was.filter((x) => sess(x)); return l.length !== 1 || w.length < 2 ? l : w.includes(l[0]!) ? w : [l[0]!, ...w.slice(1)] }
    /** This many terminals: the ones that are open (or were, before Single), then the sessions that matter most now. */
    const awake = () => list.filter((x) => !x.asleep), few = () => Math.min(4, awake().length)
    const fillTo = (n: number) => { const l = back().filter((x) => sess(x)), f = l.includes(cur) ? [cur, ...l.filter((x) => x !== cur)] : l, more = awake().filter((x) => !l.includes(x.id)).sort((a, b) => rank(a) - rank(b) || b.since - a.since).map((x) => x.id); return n < l.length ? l.filter((x) => f.slice(0, n).includes(x)) : [...l, ...more].slice(0, n) }
    const usual = () => { const n = back().filter((x) => sess(x)).length; return n > 1 ? n : few() }
    const preview = (k: Kind, l: string[]) => { const c = l.includes(cur) ? cur : l[0] ?? ''; return arrange(order(l, k, c), { ...lr, kind: k }, W(), H()) }

    // ---------- news ----------
    let later = 0; const soon = () => { if (!later) later = window.setTimeout(() => { later = 0; if (!gone) { drawRail(); drawTop(); heads(); if (view === 'map') map?.draw() } }, 120) }
    const line = openLine((m: Msg) => {
      if (m.t === 'lost' || m.t === 'down') { if (!lost) { lost = true; drawBar() } return } if (m.t === 'ready') { lost = false; drawBar(); return }
      const s = sess(m.id ?? ''); if (!s) { if (m.t === 'status') void load(); return }
      if (m.t === 'status' && m.state) { if (s.state !== m.state) s.state = m.state; s.since = m.since ?? s.since; s.background = m.background ?? 0; s.subagents = m.subagents ?? 0; if (look(s) === 'need') void question(s.id) }
      else if (m.t === 'line') s.line = m.line ?? ''; else if (m.t === 'screen') { if (m.state === 'waiting' && s.state === 'working') { s.state = 'waiting'; void question(s.id) } else if (m.state === 'working' && s.state === 'waiting') { s.state = 'working'; void question(s.id) } else return } else if (m.t === 'title' && s.kind === 'shell') return
      soon()
    })
    const load = async () => {
      const j = await get<{ sessions?: Sess[]; engine?: boolean; app?: boolean; canStart?: boolean }>(''); if (gone) return
      if (!j.sessions) { err = j.error ?? 'The sessions could not be read.'; drawBar(); drawRail(); return }
      err = ''; list = j.sessions; engine = !!j.engine; app = !!j.app; canStart = !!j.canStart
      if (engine && (list.length || loaded)) { const t0 = tree; for (const id of open()) if (!sess(id)) { tree = drop(tree, id); if (max === id) max = '' } if (t0 !== tree) store() }
      if (wanted) { const w = full(wanted); wanted = ''; view = 'work'; show(w); givePut() } else if (!loaded && !tree) { const f = [...list].filter((s) => s.kind === 'agent').sort((a, b) => RANK[look(a)] - RANK[look(b)] || b.since - a.since)[0]; if (f) { tree = { id: f.id }; cur = f.id } }
      const first = !loaded; loaded = true; if (dock && !sess(dock)) undock(); if (!open().includes(cur) && cur !== dock) cur = open()[0] ?? ''; drawBar(); drawRail(); drawTop(); lay(); if (view === 'map') { map?.draw(); if (first && !dock) map?.fit() } if (view === 'all') paintAll(); for (const s of list) if (look(s) === 'need' && panes.has(s.id)) void question(s.id)
    }

    // ---------- left: every session ----------
    const groups = () => { const g = new Map<string, Sess[]>(), w = query.toLowerCase(); for (const s of list) if (!w || `${s.name} ${s.group} ${s.agent}`.toLowerCase().includes(w)) g.set(s.group, [...(g.get(s.group) ?? []), s]); const r = rank; return [...g].map(([n, l]) => ({ n, l: l.sort((a, b) => r(a) - r(b) || b.since - a.since || a.name.localeCompare(b.name)) })).sort((a, b) => Math.min(...a.l.map(r)) - Math.min(...b.l.map(r)) || a.n.localeCompare(b.n)) }
    /** Finished in the last hour, and not looked at since: this is what "Just finished" means everywhere. */
    const isFresh = (s: Sess) => look(s) === 'done' && s.since > 0 && Date.now() - s.since < 36e5 && seen.get(s.id) !== s.since
    const rank = (s: Sess) => (isFresh(s) ? 1.5 : RANK[look(s)]), mark = (s: Sess): Mark => (isFresh(s) ? 'fresh' : look(s)), word = (s: Sess) => (isFresh(s) ? 'Just finished' : WORD[look(s)])
    const said = new Map<string, string>(), steps = new Map<string, string>(), times = new Map<string, string>(), saying = (s: Sess) => said.get(s.id) || tidy(s.line, s.name); let sure = ''
    /** What the sessions that matter now last said, for the list and the Map. */
    const listen = async () => { const l = list.filter((s) => s.kind === 'agent' && s.live && /^(need|work|fresh|limit)$/.test(mark(s))).slice(0, 20); if (!l.length) return; const r = await get<{ screens?: Record<string, string> }>('/peek?ids=' + l.map((s) => encodeURIComponent(s.id)).join(',')); if (gone) return; let new1 = false; for (const [k, v] of Object.entries(r.screens ?? {})) { const g = gist(v), { step: d, time } = doing(v), tm = time.split(' · ')[0]!; if (tm !== (times.get(k) ?? '')) { times.set(k, tm); new1 = true } if (g && said.get(k) !== g) { said.set(k, g); new1 = true } if (d !== (steps.get(k) ?? '')) { steps.set(k, d); new1 = true } } if (new1) soon() }
    const see = (id: string) => { const s = sess(id); if (!s || !isFresh(s)) return; seen.set(id, s.since); keep('dk.seen', JSON.stringify(Object.fromEntries([...seen].filter(([k]) => sess(k))))); soon() }
    const extra = (s: Sess) => [s.subagents ? `${s.subagents} helper${s.subagents === 1 ? '' : 's'}` : '', s.background ? `${s.background} in background` : ''].filter(Boolean).join(' · ')
    /** The state, drawn: a ring for what matters now, a small dot for the rest. */
    const sign = (s: Sess) => { const m = mark(s); return `<span class="dkmk ${m}">${/^(need|work|fresh|limit)$/.test(m) ? ring(m) : '<i></i>'}</span>` }
    const row = (s: Sess) => { const k = look(s), on = panes.has(s.id); return `<div class="dki ${k}${on ? ' on' : ''}${s.id === cur && on ? ' cur' : ''}${isFresh(s) ? ' fresh' : ''}" data-s="${esc(s.id)}" draggable="true" role="button" tabindex="0" title="${esc(s.name)}">${sign(s)}<div><b>${esc(s.name)}</b>${/^(need|work|fresh|limit)$/.test(mark(s)) ? `<small>${esc(k === 'need' ? s.wait?.tool ? `Asks to use ${s.wait.tool}` : 'Waiting for your answer' : k === 'limit' ? 'Usage limit reached' : k === 'sleep' ? 'Asleep' : isFresh(s) ? saying(s) || 'Just finished' : steps.get(s.id) || saying(s) || WORD[k])}</small>` : ''}</div><em>${k === 'shell' ? '' : esc((k === 'work' && times.get(s.id)) || ago(s.since))}</em><button data-a="beside" title="Open beside the others">${li('layers', 13)}</button></div>` }
    const drawRail = () => {
      const g = groups(); patch(rail, g.map(({ n, l }) => { const c = shut.has(n) && !query, need = l.filter((s) => look(s) === 'need').length, w = l.filter((s) => look(s) === 'work').length; return `<section><header><button data-g="${esc(n)}" aria-expanded="${!c}">${li(c ? 'chevron' : 'caret', 12)}<b title="${esc(n)}">${esc(short(n))}</b>${need ? `<em class="need">${need}</em>` : ''}${w ? `<em class="work">${w}</em>` : ''}<span>${l.length}</span></button><button data-a="project" data-n="${esc(n)}" title="Open all of these side by side">${li('grid', 13)}</button><button data-a="shell" data-p="${esc(l.find((s) => s.cwd && s.cwd !== '/')?.cwd ?? '')}" title="New shell in this project">${li('term', 13)}</button></header>${c ? '' : l.map(row).join('')}</section>` }).join('') || (loaded || err ? `<p class="dkn">${esc(err || (query ? 'No session matches.' : 'No session is running.'))}</p>` : pload('Reading your sessions', 'sm', { col: true })))
    }

    // ---------- top ----------
    const pic = (t: Node | null, w = 44, ht = 28) => { const { panes: p } = place(t, { x: 1, y: 1, w: w - 2, h: ht - 2 }, 2); return `<svg viewBox="0 0 ${w} ${ht}" width="${w}" height="${ht}" aria-hidden="true">${[...p.values()].map((r) => `<rect x="${r.x}" y="${r.y}" width="${Math.max(1, r.w)}" height="${Math.max(1, r.h)}" rx="1.5"/>`).join('')}</svg>` }
    const sample = (k: Kind, n: number) => arrange(Array.from({ length: Math.min(n, 6) }, (_, i) => String(i)), { ...lr, kind: k, across: k === 'grid' && n < 5 ? 2 : 0, share: 62 }, 1600, 900), isKind = (k: Kind) => lr.kind === k && !max && open().length > 1 && alike(tree, arrange(open(), lr, W(), H()))
    const RAIL = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>'
    /** The Map and the Overview show every session themselves, so the list stays away there unless you ask for it. */
    // with the list put away, the pointer at the left edge brings it out over the panes for as long as it is there
    let railT = 0; const railPeek = (on: boolean, ms: number) => { clearTimeout(railT); railT = window.setTimeout(() => { railT = 0; el.classList.toggle('railpeek', on) }, ms) }
    el.addEventListener('pointermove', (e) => { const out = el.classList.contains('railpeek'), r = el.getBoundingClientRect(), x = e.clientX - r.left; if (!el.classList.contains('norail')) { if (out) el.classList.remove('railpeek'); return } if (document.documentElement.dataset.side === 'left' || !shownToo('rail')) return; if (!out && x < 7 && !e.buttons && e.clientY > r.top + 50) { if (!railT) railPeek(true, 130) } else if (out && x > 300) { if (!railT) railPeek(false, 300) } else if (railT) { clearTimeout(railT); railT = 0 } }, { passive: true })
    el.addEventListener('pointerleave', () => { if (el.classList.contains('railpeek')) railPeek(false, 700) })
    const railOff = () => (view === 'map' || view === 'all' ? keep('dk.railmap') !== 'on' : keep('dk.rail') === 'off')
    const isOne = () => open().length === 1 || !!max
    const drawTop = () => { const c = { need: 0, work: 0, fresh: 0 }; for (const s of list) { const k = mark(s); if (k === 'need' || k === 'work' || k === 'fresh') c[k]++ } const n = open().length, u = usual(), ks = offers(u, W(), H()); if (view === 'work' && n > 1 && isKind(lr.kind) && !ks.includes(lr.kind)) { const f = FLIP[lr.kind], i = f ? ks.indexOf(f) : -1; if (i >= 0) ks[i] = lr.kind; else ks.push(lr.kind) }
      patch(top, `<button class="ib" data-a="rail" aria-pressed="${!railOff()}" title="${railOff() ? 'Show' : 'Hide'} the list of sessions">${RAIL}</button><div class="dkseg"><button data-a="work" aria-pressed="${view === 'work'}">${li('layers', 13)}Workspace${n ? `<em>${n}</em>` : ''}</button><button data-a="map" aria-pressed="${view === 'map'}" title="Every project and its terminals on one canvas (${key('G')})">${li('graph', 13)}Map</button><button data-a="all" aria-pressed="${view === 'all'}">${li('grid', 13)}Overview<em>${list.length}</em></button><button data-a="lay" aria-pressed="${view === 'lay'}" title="Every layout at a glance (${key('L')})">${li('board', 13)}Layouts</button></div>${c.need ? `<button class="need" data-a="next" title="Go to the next one that needs you">${li('bell-ring', 13)}<u>${c.need}</u> need${c.need === 1 ? 's' : ''} you</button>` : ''}${c.work ? `<button class="dkwk" data-a="next" data-k="work" title="Go to the next one that is working"><i></i><u>${c.work}</u> working</button>` : ''}${c.fresh ? `<button class="dkfr" data-a="next" data-k="fresh" title="Go to the next one that just finished">${li('check', 13)}<u>${c.fresh}</u> finished</button>` : ''}<span class="gapx"></span>${view === 'work' && n > 1 ? `<button class="ib${all ? ' hot' : ''}" data-a="sync" aria-pressed="${all}" title="What you type goes to every open pane">${li('live', 14)}${all ? 'Typing to all' : ''}</button>` : ''}${view === 'lay' ? '' : `<div class="dkseg lystrip" role="group" aria-label="Layouts"><button data-ly="one" aria-pressed="${view === 'work' && isOne()}" title="Single: only the pane you are in (${MAC ? '⌘⇧⏎' : 'from here'})" aria-label="Single">${pic({ id: '1' }, 22, 15)}</button>${ks.map((k) => { const nm = KINDS.find((x) => x.id === k)!.name; return `<button data-ly="${k}" aria-pressed="${view === 'work' && isKind(k)}" title="${nm}: ${u} terminals" aria-label="${nm}">${pic(sample(k, u), 22, 15)}</button>` }).join('')}</div>`}<button data-a="team" title="Give one task to several agents">${li('users', 14)}Team</button><button data-a="shell" title="New shell (${MAC ? '⌘⇧T' : 'from the menu'})">${li('term', 14)}Shell</button><button class="pri" data-a="new" title="New agent (${key('T')})">${li('plus', 14)}Agent</button><button class="ib" data-a="side" aria-pressed="${!sideEl.hidden}" title="Changes, files and search (${key('B')})">${li('commit', 14)}</button>`) }
    const drawBar = () => { const t = lost ? '<span>The live connection was lost. Connecting again…</span>' : err ? `<span>${esc(err)}</span>` : loaded && !engine ? `<span>The engine that runs your sessions is not started.</span>${canStart ? '<button data-a="engine">Start it</button>' : '<span>Hivemind is not installed on this computer.</span>'}` : ''; bar.hidden = !t; patch(bar, t) }

    // ---------- middle: panes ----------
    const typed = (from: string, d: string) => { see(from); if (all && view === 'work') { for (const p of panes.values()) line.write(p.id, d) } else line.write(from, d) }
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
    const head = (p: Pane) => { const s = sess(p.id), hd = p.el.querySelector<HTMLElement>('header')!; if (!s) return; const k = look(s), ex = extra(s); p.el.className = `dkp ${k}${isFresh(s) ? ' fresh' : ''}${p.id === cur ? ' cur' : ''}${all ? ' all' : ''}`
      const m = mark(s), t = k === 'work' ? times.get(s.id) ?? '' : ''; p.el.setAttribute('aria-label', s.name)
      patch(hd, `${sign(s)}<b title="${esc(s.name)}">${esc(s.name)}</b><small>${esc([m === 'work' ? steps.get(s.id) || 'Working' : m === 'shell' ? '' : m === 'need' && s.wait?.tool ? `Asks to use ${s.wait.tool}` : word(s), ex].filter(Boolean).join(' · '))}</small><span class="gapx"></span><em>${esc([t, short(s.group)].filter(Boolean).join(' · '))}</em><nav>${s.kind === 'agent' ? `<button data-a="mode" title="${p.mode === 'term' ? 'Show it as a conversation' : 'Show the terminal'} (${key('I')})">${li(p.mode === 'term' ? 'talk' : 'term', 13)}</button>` : ''}<button data-a="split" title="Open another beside it (${key('D')})">${li('layers', 13)}</button><button data-a="max" title="${dock ? 'Open it large in the workspace' : max === p.id ? 'Back to all panes' : 'Enlarge'} (${MAC ? '⌘⏎' : 'Ctrl Shift Enter'})">${li(max === p.id ? 'min' : 'full', 13)}</button><button data-a="more" title="More">${li('settings', 13)}</button><button data-a="hide" title="${dock ? 'Close it here' : 'Take it off the workspace'}. The session goes on">${li('x', 13)}</button></nav>`) }
    const heads = () => panes.forEach(head)
    /** Puts every pane in its place. Panes are moved, never rebuilt, so a terminal keeps its screen. */
    const lay = () => {
      const want = open(); if (dock && !want.includes(dock)) want.push(dock); for (const [id, p] of panes) if (!want.includes(id)) { p.term?.stop(); p.chat?.stop(); p.el.remove(); panes.delete(id) }
      for (const id of want) if (sess(id)) { let p = panes.get(id); if (!p) { p = make(id); fill(p); if (look(sess(id)!) === 'need') void question(id) } else if (!!p.el.querySelector('.dkz [data-a=wake]') !== !!sess(id)!.asleep) fill(p) }
      const w = pbox.clientWidth, ht = pbox.clientHeight, big = dock && panes.has(dock) ? dock : max && panes.has(max) ? max : '', at = place(tree, { x: 0, y: 0, w, h: ht }, lr.gap)
      for (const [id, p] of panes) { const r = big ? { x: 0, y: 0, w, h: ht } : at.panes.get(id); p.el.hidden = !!big && id !== big; if (r) p.el.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` }
      pbox.querySelectorAll('.dkg').forEach((x) => x.remove()); if (!big) for (const b of at.bars) { const g = h('div', 'dkg ' + b.d); g.style.cssText = `left:${b.at.x}px;top:${b.at.y}px;width:${b.at.w}px;height:${b.at.h}px`; g.addEventListener('pointerdown', (e) => { e.preventDefault(); g.setPointerCapture(e.pointerId); const o = pbox.getBoundingClientRect(), mv = (q: PointerEvent) => { if (!tree) return; const k = b.d === 'r' ? (q.clientX - o.left - b.box.x) / b.box.w : (q.clientY - o.top - b.box.y) / b.box.h; tree = ratio(tree, b.path, room(tree, b.path, k, b.d === 'r' ? b.box.w : b.box.h)); const a2 = place(tree, { x: 0, y: 0, w, h: ht }, lr.gap); for (const [id, p] of panes) { const r = a2.panes.get(id); if (r) p.el.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` } const nb = a2.bars.find((x) => x.path === b.path); if (nb) { g.style.left = nb.at.x + 'px'; g.style.top = nb.at.y + 'px' } }, up = () => { g.removeEventListener('pointermove', mv); store(); lay() }; g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up, { once: true }); g.addEventListener('pointercancel', up, { once: true }) }); pbox.appendChild(g) }
      let none = pbox.querySelector('.dknone'); if (!want.length && loaded) { if (!none) { none = h('div', 'dknone', `${li('term', 30)}<h3>Nothing is open here</h3><p>Click a session on the left, or start something new.</p><div><button class="pri" data-a="new">${li('plus', 14)}New agent</button><button data-a="shell">${li('term', 14)}New shell</button>${list.length ? `<button data-a="busy">${li('grid', 14)}Open what is active</button>` : ''}</div>`); pbox.appendChild(none) } } else none?.remove()
      heads(); aim()
    }
    const aim = () => { const s = sess(cur); if (side && !sideEl.hidden) side.root(s && s.cwd !== '/' ? s.cwd : '', short(s?.group ?? '')) }
    const focus = (id: string, take = true) => { if (id !== cur) { cur = id; store(); drawRail(); heads(); aim() } see(id); if (take) { const p = panes.get(id); p?.term?.focus(); p?.chat?.focus() } }
    /** Opens a session: goes to its pane when it has one, else takes the place of the pane you are in, or goes beside it. */
    const show = (id: string, beside?: Side) => {
      if (!sess(id)) { void load(); return } if (view === 'map' && !beside) { dockTo(id); return } view = 'work'; paintView(); if (!open().includes(id)) { if (!tree || !cur || !open().includes(cur)) tree = tree && !beside ? put(tree, id, open()[0]!, 'r') : tree ? put(tree, id, open()[0]!, beside!) : { id }; else if (beside) tree = put(tree, id, cur, beside); else tree = swapOut(tree, cur, id) } else if (max && max !== id) max = ''
      settle()
      if (max && beside) max = ''; else if (max) max = id; cur = id; store(); lay(); drawRail(); drawTop(); window.setTimeout(() => focus(id), 30)
    }
    // ---------- map: a terminal opened beside it. The workspace keeps its own panes ----------
    const dockTo = (id: string) => { const opened = !dock; if (opened) before = cur; dock = id; cur = id; work.classList.add('mapdock'); pbox.style.visibility = ''; lay(); drawRail(); drawTop(); map?.draw(); if (opened) map?.fit(); window.setTimeout(() => focus(id), 30) }
    const undock = () => { if (!dock) return; dock = ''; work.classList.remove('mapdock'); if (view === 'map') pbox.style.visibility = 'hidden'; if (!open().includes(cur)) cur = open().includes(before) ? before : open()[0] ?? ''; store(); lay(); drawRail(); if (view === 'map') { map?.draw(); map?.fit() } }
    /** Only this one on the workspace. The others go on running, and the next layout you choose brings them back. */
    const solo = (id: string) => { if (!sess(id)) { say('Start or open a session first.'); return } if (open().length > 1) { was = open(); keep('dk.was', was.join('|')) } goWork(); max = ''; tree = { id }; cur = id; store(); glide(lay); drawRail(); drawTop(); focus(id); say(was.length > 1 ? 'Only this pane. Choose any layout to bring the others back.' : '') }
    const branches = new Map<string, string>(); let gitAt = 0
    const loadMap = async () => {
      map?.draw(); if (Date.now() - gitAt < 6e4) return; gitAt = Date.now()
      for (const p of new Set(list.map((s) => s.cwd).filter((x) => x && x !== '/'))) { const j = await get<{ branch?: string; staged?: { f: string }[]; open?: { f: string }[] }>('/changes?root=' + encodeURIComponent(p)); if (gone || view !== 'map') return; const n = new Set([...(j.staged ?? []), ...(j.open ?? [])].map((x) => x.f)).size; branches.set(p, j.branch ? `${n ? n + ' changed' : 'No changes'} · ${j.branch.replace(/^HEAD.*/, 'no branch')}` : '') } map?.draw()
    }
    const showMap = () => { map ??= openMap(mapEl, () => { const w = query.toLowerCase(); return { list: w ? list.filter((s) => `${s.name} ${s.group} ${s.agent}`.toLowerCase().includes(w)) : list, sel: dock, mark, word, ago: (s) => ago(s.since), note: extra, short, on: (id) => open().includes(id), git: (p) => branches.get(p) ?? '', text: (s) => (mark(s) === 'work' && steps.get(s.id)) || saying(s), sure } }); map.rest(false); map.draw(); if (!dock) map.fit(); void loadMap() }
    const swapOut = (n: Node, from: string, to: string): Node => ('id' in n ? { id: n.id === from ? to : n.id } : { ...n, a: swapOut(n.a, from, to), b: swapOut(n.b, from, to) })
    const hide = (id: string) => { if (dock === id) undock(); const l = open(); if (!l.includes(id)) return; const i = l.indexOf(id); tree = drop(tree, id); if (max === id) max = ''; if (cur === id) cur = open()[Math.min(i, open().length - 1)] ?? ''; if (open().length < 2) all = false; if (lr.keep) settle(); store(); lay(); drawRail(); drawTop(); if (cur) focus(cur) }
    const openMany = (l: string[]) => { const m = l.slice(0, 9); if (!m.length) { say('There is nothing to open.'); return } max = ''; view = 'work'; paintView(); tree = arr(m); cur = m[0]!; store(); lay(); drawRail(); drawTop(); if (l.length > 9) say(`The first 9 of ${l.length} are open.`) }
    const setMode = (p: Pane, m: 'term' | 'chat') => { p.mode = m; modes.set(p.id, m); keep('dk.chat', [...modes].filter(([k, v]) => v === 'chat' && sess(k)).map(([k]) => k).join('|')); fill(p); head(p); window.setTimeout(() => focus(p.id), 60) }

    // ---------- a question, answered with a click ----------
    const askHtml = (a: Ask) => `<pre>${esc(a.q)}</pre><div>${a.choices.map((c) => `<button data-n="${c.n}"${c.n === 1 ? ' class="pri"' : ''}><kbd>${c.n}</kbd>${esc(c.t)}</button>`).join('')}</div>`
    const question = async (id: string) => { const p = panes.get(id); if (!p) return; const s = sess(id), j = s && look(s) === 'need' ? await get<{ ask?: Ask | null }>(`/ask?id=${encodeURIComponent(id)}`) : { ask: null }; if (gone || panes.get(id) !== p) return; p.ask = j.ask ?? null; const box = p.el.querySelector<HTMLElement>('.dkask')!; box.hidden = !p.ask || p.mode === 'term' && !!p.el.querySelector('.dkpb')?.contains(document.activeElement); patch(box, p.ask ? askHtml(p.ask) : '') }
    const reply = async (id: string, a: Ask, n: number) => { const r = await post('/answer', { id, n, sig: a.sig }); say(r.ok ? 'Answered.' : r.error ?? 'It was not answered.'); window.setTimeout(() => void question(id), 500); if (view === 'all') window.setTimeout(() => void drawAll(), 700) }

    // ---------- overview ----------
    const asks = new Map<string, Ask>(), screens = new Map<string, string>(); let ovBusy = false, ovRead = false
    const drawAll = async () => {
      if (ovBusy) return; ovBusy = true; const l = list.filter((s) => s.live)
      for (let i = 0; i < l.length; i += 20) { const part = l.slice(i, i + 20), r = await get<{ screens?: Record<string, string>; asks?: Record<string, Ask> }>('/peek?ids=' + part.map((s) => encodeURIComponent(s.id)).join(',')); if (!r.screens) continue; for (const s of part) asks.delete(s.id); for (const [k, v] of Object.entries(r.screens)) { screens.set(k, v); const g = gist(v); if (g) said.set(k, g) } for (const [k, a] of Object.entries(r.asks ?? {})) if (sess(k)?.kind === 'agent') asks.set(k, a) }
      ovBusy = false; ovRead = true; if (!gone) paintAll()
    }
    /** A stage, not a list: whoever waits for you, works or just finished stands there large and says what it is about; the others rest in front of it, small. */
    const paintAll = () => {
      if (view !== 'all' || !ovRead && list.some((s) => s.live)) return
      const l = groups().flatMap((g) => g.l), of = (s: Sess): Mark => (asks.has(s.id) ? 'need' : mark(s)), by = (...k: Mark[]) => l.filter((s) => k.includes(of(s))).sort((a, b) => k.indexOf(of(a)) - k.indexOf(of(b)) || b.since - a.since || (a.id < b.id ? -1 : 1))
      const bye = (s: Sess) => (sure === s.id ? '<button class="bye sure" data-a="kill">End it?</button>' : `<button class="bye" data-a="kill" title="End this terminal" aria-label="End ${esc(s.name)}">${li('x', 14)}</button>`), at = (s: Sess) => `data-s="${esc(s.id)}" tabindex="0" role="button"`
      const large = (s: Sess) => { const m = of(s), a = asks.get(s.id), d = m === 'work' ? doing(screens.get(s.id) ?? '') : { time: '', step: '' }, text = m === 'work' ? d.step || saying(s) || 'Working on it…' : m === 'need' ? (s.wait?.tool ? `May I use ${s.wait.tool}?` : saying(s) || 'I need your answer.') : m === 'limit' ? 'I reached the usage limit.' : saying(s) || 'Done!', crewed = m === 'work' && s.subagents > 0
        return `<article class="dkfig ${m}${crewed ? ' crewed' : ''}${a ? ' asks' : ''}" ${at(s)} style="--y:${rise(s.id)}px" title="${esc(s.name)}"><div class="dkbub">${a ? askHtml(a) : `<p>${esc(text)}</p>`}</div><div class="dkact">${crewed ? crew(s.id, s.subagents) : ''}${bot(s.id, m)}</div><b>${esc(s.name)}</b><small><em>${esc(m === 'work' ? d.time || ago(s.since) : word(s) + ' · ' + ago(s.since))}</em>${esc([short(s.group), extra(s)].filter(Boolean).join(' · '))}</small>${bye(s)}</article>` }
      const small = (s: Sess) => { const m = of(s); return `<article class="dkmini ${m}" ${at(s)} title="${esc(s.name + (saying(s) ? '\n' + saying(s) : ''))}">${bot(s.id, m)}<b>${esc(s.name)}</b><small>${esc([short(s.group), m === 'shell' ? 'shell' : m === 'sleep' ? 'asleep' : ago(s.since)].join(' · '))}</small>${bye(s)}</article>` }
      const front = by('need', 'work', 'fresh', 'limit'), rest = by('done', 'idle', 'shell', 'sleep'), many = ([['work', 'working'], ['fresh', 'finished'], ['need', 'waiting']] as const).filter(([k]) => by(k).length > 1)
      patch(over, l.length ? `<div class="dkstage n${front.length > 8 ? 9 : front.length > 5 ? 6 : front.length > 3 ? 4 : 1}">${front.map(large).join('') || '<p class="dkcalm">Everyone is resting. Nothing is working at the moment.</p>'}</div>${many.length ? `<nav class="dkmany">Side by side ${many.map(([k, n]) => `<button data-a="many" data-k="${k}">${by(k).length} ${n}</button>`).join('')}</nav>` : ''}${rest.length ? `<div class="dkcrowd">${rest.map(small).join('')}</div>` : ''}` : `<p class="dkn">${query ? 'No session has that name.' : 'No session is running.'}</p>`)
    }
    /** The view you chose last is the one Terminals opens with. The very first time it is the map. */
    const paintView = () => { if (view !== 'lay') keep('dk.view', view); over.hidden = view !== 'all'; gal.hidden = view !== 'lay'; mapEl.hidden = view !== 'map'; el.classList.toggle('norail', railOff()); if (view !== 'map') { undock(); map?.rest(true) } else showMap(); pbox.style.visibility = view === 'work' || dock ? '' : 'hidden'; if (view === 'lay') { chosen = []; drawGal() } if (view === 'all') { if (!over.innerHTML) over.innerHTML = pload('Reading every screen', 'md', { fill: true, col: true }); void drawAll() } }

    // ---------- small windows: new, team, switch ----------
    const shutModal = () => { modal.hidden = true; modal.innerHTML = ''; if (cur && (view === 'work' || dock)) focus(cur) }
    const dialog = (cls: string, html: string) => { menu.hidden = true; modal.className = 'dkmodal ' + cls; modal.innerHTML = html; modal.hidden = false; return modal.firstElementChild as HTMLElement }
    const getOpts = async () => { const j = await get<Opts>('/options'); if (j.folders) opts = j; return opts }
    const optn = (l: { id: string; name: string }[], v = '') => l.map((x) => `<option value="${esc(x.id)}"${x.id === v ? ' selected' : ''}>${esc(x.name)}</option>`).join('')
    const here = () => { const s = sess(cur); return s?.cwd && s.cwd !== '/' ? s.cwd : keep('dk.folder') }
    const form = async (kind: 'new' | 'team', beside = false, folder = '') => {
      const f0 = dialog('', `<form class="dkform"><h3>${kind === 'new' ? 'New agent' : 'One task, several agents'}</h3>${pload('', 'sm')}</form>`); const o = await getOpts(); if (gone || modal.firstElementChild !== f0) return
      if (!o?.folders.length || !o.agents.length) { f0.innerHTML = `<h3>${o ? (o.agents.length ? 'No project was found' : 'No agent was found') : 'The projects could not be read'}</h3><p>${o && !o.agents.length ? 'Check that Claude Code is installed, then try again.' : 'Add your project folders in Settings, Projects.'}</p><footer><button type="button" data-a="close">Close</button></footer>`; return }
      const at = folder || here(), common = `<label>Project<select name="folder">${optn(o.folders.map((f) => ({ id: f.path, name: f.name })), at)}</select></label><label>Agent<select name="agent">${optn(o.agents.map((a) => ({ id: a, name: a[0]!.toUpperCase() + a.slice(1) })), keep('dk.agent') || 'claude')}</select></label><label data-cl>What it may do<select name="mode">${optn(o.modes)}</select></label><label data-cl>Model<select name="model">${optn(o.models)}</select></label>`
      const chips = (() => { const top = [...new Set([at, ...groups().flatMap((g) => g.l.map((s) => s.cwd)), ...o.folders.map((f) => f.path)])].filter((p) => o.folders.some((f) => f.path === p)).slice(0, 6); return `<div class="w dkchips" role="group" aria-label="Project">${top.map((p) => `<button type="button" data-chip="${esc(p)}" aria-pressed="${p === at}">${li('folder', 13)}${esc(short(o.folders.find((f) => f.path === p)!.name))}</button>`).join('')}</div>` })()
      f0.dataset.kind = kind; if (beside) f0.dataset.beside = '1'
      f0.innerHTML = kind === 'new' ? `<h3>New agent</h3><textarea class="w big" name="prompt" rows="4" maxlength="4000" aria-label="What should it do?" placeholder="What should it do? Leave it empty to start and talk to it there."></textarea>${chips}<details class="w dkmore"><summary>${li('caret', 12)}Options<small></small></summary><div>${common}<label class="w">Conversation<select name="resume"><option value="">Start a new one</option></select></label><label>Name <small>optional</small><input name="name" maxlength="80" autocomplete="off"></label><label>Own branch <small>optional</small><input name="branch" maxlength="120" autocomplete="off" placeholder="feature/my-change" title="Works in a separate copy of the project on this branch, so it does not touch your files"></label></div></details><p class="e" role="alert"></p><footer><small>${MAC ? '⌘⏎ starts it' : ''}</small><button type="button" data-a="close">Cancel</button><button class="pri" type="submit">Start</button></footer>`
        : `<h3>One task, several agents</h3><p class="w">Each line below gets its own agent, all at the same time. Write {item} in the task where the line belongs.</p><label class="w">Task<textarea name="prompt" rows="3" maxlength="4000" placeholder="Review the {item} module and list real bugs"></textarea></label><label class="w">Split by, one a line <small>up to 8</small><textarea name="items" rows="4" placeholder="login\nbilling\nsearch"></textarea></label>${common}<label class="w">Send their finished replies to${app ? '' : ' <small>needs the Hivemind app open</small>'}<select name="to"><option value="">Nobody</option>${optn(list.filter((s) => app && s.kind === 'agent' && s.tile && !s.asleep).map((s) => ({ id: s.id, name: s.name })))}</select></label><label class="w c"><input type="checkbox" name="apart"> Give each its own branch and copy of the project</label><p class="e" role="alert"></p><footer><button type="button" data-a="close">Cancel</button><button class="pri" type="submit">Start them</button></footer>`
      past(f0 as HTMLFormElement); brief(f0 as HTMLFormElement); f0.querySelector('textarea')?.focus()
    }
    /** The folded options in a few words, and the project button that matches the choice. */
    const brief = (f: HTMLFormElement) => { const x = f.querySelector<HTMLElement>('.dkmore summary small'), v = (n: string) => { const e = f.querySelector<HTMLSelectElement>(`select[name=${n}]`); return e && !e.closest<HTMLElement>('[data-cl]')?.hidden ? e.selectedOptions[0]?.text.replace(/ \(default\)$/, '') ?? '' : '' }, folder = String(new FormData(f).get('folder')), chip = [...f.querySelectorAll<HTMLElement>('[data-chip]')]; for (const c of chip) c.setAttribute('aria-pressed', String(c.dataset.chip === folder)); if (x) x.textContent = [chip.some((c) => c.dataset.chip === folder) ? '' : v('folder'), v('agent'), v('mode'), v('model'), f.querySelector<HTMLSelectElement>('[name=resume]')?.value ? 'an earlier conversation' : ''].filter(Boolean).join(' · ') }
    const past = (f: HTMLFormElement) => { const d = new FormData(f), folder = String(d.get('folder')), agent = String(d.get('agent')), sl = f.querySelector<HTMLSelectElement>('[name=resume]'); f.querySelectorAll<HTMLElement>('[data-cl]').forEach((x) => { x.hidden = agent !== 'claude' }); if (!sl) return; sl.length = 1; void get<{ sessions?: { id: string; title: string; at: number }[] }>(`/sessions?agent=${encodeURIComponent(agent)}&folder=${encodeURIComponent(folder)}`).then((j) => { const n = new FormData(f); if (n.get('folder') !== folder || n.get('agent') !== agent) return; sl.length = 1; for (const s of j.sessions ?? []) sl.add(new Option(`Go on with: ${s.title.slice(0, 80)}${s.at ? ' · ' + ago(s.at < 1e11 ? s.at * 1000 : s.at) : ''}`, s.id)) }) }
    const submit = async (f: HTMLFormElement) => {
      const go = f.querySelector<HTMLButtonElement>('.pri')!, e = f.querySelector<HTMLElement>('.e')!, d = Object.fromEntries(new FormData(f)) as Record<string, string>; if (go.disabled) return; go.disabled = true; go.textContent = 'Starting…'; e.textContent = ''; keep('dk.folder', d.folder); keep('dk.agent', d.agent)
      if (f.dataset.kind === 'team') { const r = await post<{ ids?: string[] }>('/team', { ...d, apart: !!d.apart, items: (d.items ?? '').split('\n') }); if (r.ids?.length) { shutModal(); await load(); openMany(r.ids); if (r.error) say('Some did not start. ' + r.error); return } e.textContent = r.error ?? 'They could not be started.' }
      else { const r = await post<{ id?: string }>('/start', { ...d, kind: 'agent' }); if (r.id) { shutModal(); await load(); show(r.id, open().length && f.dataset.beside ? 'r' : undefined); return } e.textContent = r.error ?? 'It could not be started.' }
      go.disabled = false; go.textContent = 'Start'
    }
    const shell = async (folder?: string, beside: Side = 'b') => { let at = folder || here(); if (!at) { const o = await getOpts(); at = o?.folders[0]?.path ?? '' } if (!at) { say('Add a project folder first: Settings, Projects.'); return } const r = await post<{ id?: string }>('/start', { kind: 'shell', folder: at }); if (!r.id) { say(r.error ?? 'The shell could not be started.'); return } await load(); show(r.id, open().length ? beside : undefined) }
    /** The quick list: go to a session, or open it beside the pane you are in. */
    let pick: Side | '' = '', pi = 0
    const switcher = (beside: Side | '' = '') => { pick = beside; pi = 0; const b = dialog('', `<div class="dksw"><input placeholder="${beside ? 'Open beside this one' : 'Go to a session'}" aria-label="Find a session"><div></div></div>`); drawPick(); b.querySelector('input')!.focus() }
    const picks = () => { const w = (modal.querySelector<HTMLInputElement>('.dksw input')?.value ?? '').toLowerCase().split(/\s+/).filter(Boolean); return [...list.filter((s) => !(pick && s.id === cur) && w.every((x) => `${s.name} ${s.group} ${s.agent} ${WORD[look(s)]}`.toLowerCase().includes(x))).sort((a, b) => rank(a) - rank(b) || b.since - a.since).map((s) => ({ id: s.id, k: look(s) + (isFresh(s) ? ' fresh' : ''), t: s.name, d: `${word(s)} · ${short(s.group)}` })), { id: '+agent', k: 'plus', t: 'New agent', d: '' }, { id: '+shell', k: 'plus', t: 'New shell here', d: '' }] }
    const drawPick = () => { const l = picks(); pi = Math.max(0, Math.min(pi, l.length - 1)); const b = modal.querySelector('.dksw>div'); if (b) { patch(b, l.map((x, i) => `<button data-pick="${esc(x.id)}" class="${x.k}${i === pi ? ' on' : ''}">${x.k === 'plus' ? li('plus', 12) : '<i></i>'}<b>${esc(x.t)}</b><small>${esc(x.d)}</small></button>`).join('')); b.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) } }
    const take = (id: string) => { const b = pick; shutModal(); if (id === '+agent') void form('new', !!b); else if (id === '+shell') void shell('', b || 'b'); else show(id, b || undefined) }
    const popup = (at: HTMLElement, id: string) => {
      const s = sess(id); if (!s) return; const ag = s.kind === 'agent', others = !s.tile || !app ? [] : list.filter((x) => x.kind === 'agent' && x.tile && x.id !== id && !x.asleep)
      menu.dataset.s = id; menu.innerHTML = `<form data-f="name"><input name="name" value="${esc(s.name)}" maxlength="80" aria-label="Name" autocomplete="off"><button>Rename</button></form><hr><button data-m="shell">${li('term', 13)}New shell in its folder</button><button data-m="find">${li('search', 13)}Find in the terminal<kbd>${key('F')}</kbd></button><button data-m="files">${li('folder', 13)}Changes and files<kbd>${key('B')}</kbd></button><div class="fs"><span>Text size</span><button data-m="f-">A−</button><button data-m="f+">A+</button></div>${ag ? `<hr><button data-m="${s.asleep ? 'wake' : 'sleep'}">${li('moon', 13)}${s.asleep ? 'Wake' : 'Put to sleep'}</button>${others.length ? `<form data-f="to"><select name="to" aria-label="Another agent">${optn(others.map((x) => ({ id: x.id, name: x.name })))}</select><button data-o="connect" title="Its finished replies go to that agent">Send replies</button><button data-o="disconnect" title="Stop sending them">Stop</button></form>` : ''}` : ''}<hr><button class="bad" data-m="end">${li('x', 13)}End this session</button>`
      putMenu(at)
    }
    const putMenu = (at: HTMLElement) => { menu.hidden = false; const r = at.getBoundingClientRect(), o = el.getBoundingClientRect(); menu.style.left = Math.max(8, Math.min(o.width - menu.offsetWidth - 8, r.right - o.left - menu.offsetWidth)) + 'px'; menu.style.top = Math.max(8, Math.min(o.height - menu.offsetHeight - 8, r.bottom - o.top + 4)) + 'px' }
    // ---------- Layouts: how many terminals, which ones, and only the arrangements that suit them ----------
    let chosen: string[] = []
    const mini = (t: Node | null, clear = false) => { const p = place(t, { x: 0, y: 0, w: 1000, h: 1000 }, 0).panes; return `<div class="lyv" style="aspect-ratio:${W()}/${H()}">${[...p].map(([id, r]) => { const s = sess(id); return `<div class="${s ? mark(s) : 'gone'}${clear || open().includes(id) ? '' : ' add'}" style="left:${r.x / 10}%;top:${r.y / 10}%;width:${r.w / 10}%;height:${r.h / 10}%"><section><b>${esc(s?.name ?? 'Ended')}</b><small><i></i>${esc(s ? word(s) : '')}</small></section></div>` }).join('')}</div>` }
    const step = (k: string, t: string, v: string) => `<div class="lystep"><span>${t}</span><button data-ly="${k}-" aria-label="Less">−</button><b>${v}</b><button data-ly="${k}+" aria-label="More">+</button></div>`
    const drawGal = () => {
      if (view !== 'lay') return; chosen = chosen.filter((x) => sess(x) && !sess(x)!.asleep); if (!chosen.length) chosen = fillTo(usual())
      const n = chosen.length, top0 = Math.min(9, awake().length), nums = Array.from({ length: top0 }, (_, i) => i + 1), l = [...awake()].sort((a, b) => rank(a) - rank(b) || b.since - a.since), same = n === open().length && chosen.every((x) => open().includes(x)), kinds = n < 2 ? [] : offers(n, W(), H()).map((k) => (lr.kind === FLIP[k] ? lr.kind : k))
      const card = (k: Kind | 'one', name: string, t: Node | null, used: boolean) => `<div class="lycard" aria-current="${used}"><button data-ly="${k}">${mini(t, true)}</button><span><b>${name}</b>${used ? '<small>In use</small>' : ''}${k !== 'one' && FLIP[k] ? `<button data-ly="flip:${k}" title="Put the large one on the other side">Other side</button>` : ''}</span></div>`
      patch(gal, `<div class="lyhow"><h3>How many terminals?</h3><div class="dkseg">${nums.map((i) => `<button data-ly="n:${i}" aria-pressed="${i === n}">${i}</button>`).join('')}</div></div>
        <div class="lywho">${l.map((s) => { const i = chosen.indexOf(s.id); return `<button class="${mark(s)}" data-ly="who:${esc(s.id)}" aria-pressed="${i >= 0}" title="${esc(s.name)} · ${esc(word(s))}"><i></i><b>${esc(s.name)}</b></button>` }).join('')}</div>
        <div class="lygrid">${n < 2 ? card('one', 'Single', chosen[0] ? { id: chosen[0] } : null, isOne() && same) : kinds.map((k) => card(k, KINDS.find((x) => x.id === k)!.name, preview(k, chosen), same && isKind(k))).join('')}</div>
        ${saved.length || n > 1 ? `<h3>Your layouts</h3><div class="lygrid sm">${saved.map((s, i) => { const l2 = ids(s.tree), live = l2.filter((x) => sess(x)).length; return `<div class="lycard"><button data-ly="open:${i}" title="Opens the same sessions in the same places">${mini(s.tree, true)}</button><span><b>${esc(s.name)}</b>${live === l2.length ? '' : `<small>${live} of ${l2.length} still there</small>`}<button data-ly="shape:${i}" title="Arrange the terminals chosen above in this shape">Use shape</button><button data-ly="del:${i}" title="Delete this layout" aria-label="Delete ${esc(s.name)}">${li('x', 13)}</button></span></div>` }).join('')}
        ${open().length > 1 ? '<form data-f="lay" class="lysave"><label>Save the workspace as it is now<input name="name" maxlength="40" placeholder="Name" autocomplete="off" required></label><button>Save</button></form>' : ''}</div>` : ''}
        <div class="lyset"><label class="lytog"><input type="checkbox" data-r="keep"${lr.keep ? ' checked' : ''}><span>Rearrange by itself when a terminal opens or closes</span></label>${step('across', 'Side by side in a grid', lr.across ? 'up to ' + lr.across : 'Auto')}${step('share', 'Size of the large one', lr.share + '%')}${step('gap', 'Space between', String(lr.gap))}</div>`)
    }
    const layMenu = () => { view = view === 'lay' ? 'work' : 'lay'; paintView(); drawTop(); if (view === 'work' && cur) focus(cur) }
    /** Moves the panes to their new places. Only the picture glides: each terminal takes its new size once. */
    const glide = (f: () => void) => { const was = new Map([...panes].filter(([, p]) => !p.el.hidden).map(([id, p]) => [id, { x: p.el.offsetLeft, y: p.el.offsetTop, w: p.el.offsetWidth, h: p.el.offsetHeight }])); f(); if (matchMedia('(prefers-reduced-motion:reduce)').matches) return; for (const [id, p] of panes) { const a = was.get(id), w = p.el.offsetWidth, ht = p.el.offsetHeight; if (!w || !ht) continue; p.el.animate(a ? [{ transformOrigin: '0 0', transform: `translate(${a.x - p.el.offsetLeft}px,${a.y - p.el.offsetTop}px) scale(${a.w / w},${a.h / ht})` }, { transformOrigin: '0 0', transform: 'none' }] : [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }) } }
    const goWork = () => { if (view !== 'work') { view = 'work'; paintView() } }
    const enlarge = () => { const id = dock; goWork(); show(id); if (open().length > 1) { max = id; lay() } drawTop() }
    const redo = () => { max = ''; tree = arr(open()); store(); lay() }
    const layDo = (k: string) => {
      const [w, i] = k.split(':'), s = saved[Number(i)]
      if (k === 'one') { solo(view === 'lay' ? chosen[0] ?? cur : max || cur); return } if (w === 'flip') { layDo(FLIP[i as Kind]!); return }
      if (w === 'n') { chosen = fillTo(Number(i)); drawGal(); return } if (w === 'who') { const id = k.slice(4); chosen = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-9); if (!chosen.length) chosen = [id]; drawGal(); return }
      if (KINDS.some((x) => x.id === k)) {
        const l = view === 'lay' && chosen.length ? chosen : fillTo(usual()); if (!l.length) { say('Start a session first, then choose how to arrange it.'); return } const add = view === 'lay' ? 0 : l.filter((x) => !back().includes(x)).length
        setRules({ kind: k as Kind }); lead = l.includes(cur) ? cur : l[0]!; cur = lead; max = ''; goWork(); tree = arr(l); store(); glide(lay); drawRail(); drawTop(); focus(cur); say(add ? `${KINDS.find((x) => x.id === k)!.name}: ${add} more session${add === 1 ? '' : 's'} opened to fill it.` : ''); return
      }
      if (/^(across|share|gap)[+-]$/.test(k)) { const f = k.slice(0, -1) as 'across' | 'share' | 'gap', u = k.endsWith('+') ? 1 : -1, v = lr[f] + u * (f === 'share' ? 4 : f === 'gap' ? 2 : 1), [lo, hi] = f === 'across' ? [0, 5] : f === 'share' ? [42, 78] : [0, 16], on = isKind(lr.kind); setRules({ [f]: Math.max(lo!, Math.min(hi!, v)) }); if (f === 'gap') lay(); else if (on) redo() }
      else if (w === 'open' && s) { const t = only(s.tree, (x) => !!sess(x)); if (!t) { say('None of its sessions are there any more. Use “Shape only” to reuse its shape.'); return } max = ''; goWork(); tree = roomy(t, W(), H(), lr.across); cur = ids(t)[0]!; store(); glide(lay); drawRail(); drawTop(); focus(cur); return }
      else if (w === 'shape' && s) { max = ''; goWork(); tree = roomy(shape(s.tree, chosen.length > 1 ? chosen : open()), W(), H(), lr.across); store(); glide(lay); drawTop(); return }
      else if (w === 'del' && s) { saved.splice(Number(i), 1); keepSaved(); say(`“${s.name}” was deleted. Its sessions go on.`) }
      drawGal(); drawTop()
    }
    const act = async (id: string, op: string, more: object = {}, good = '') => { const r = await post('/act', { id, op, ...more }); say(r.ok ? good : r.error ?? 'It did not work.'); await load(); return !!r.ok }
    /** Ending one takes two clicks on the same button; the second within a few seconds. */
    let sureT = 0; const again = () => { if (view === 'map') map?.draw(); else paintAll() }
    const kill = (id: string) => { clearTimeout(sureT); if (sure !== id) { sure = id; sureT = window.setTimeout(() => { sure = ''; again() }, 3500); again(); return } sure = ''; void act(id, 'close', {}, 'Ended.').then((ok) => { if (ok) { hide(id); void load() } else again() }) }
    // on the Map a double click closes the terminal that is open beside it: on its own card, or on the empty canvas
    let first = { id: '', dock: '', bare: false }
    mapEl.addEventListener('click', (e) => { if (e.detail !== 1) return; const t = e.target as HTMLElement; first = { id: t.closest<HTMLElement>('[data-s]')?.dataset.s ?? '', dock, bare: !t.closest('[data-s],button') } }, true)
    mapEl.addEventListener('dblclick', (e) => { if (dock && first.dock === dock && (first.bare || first.id === dock) && !(e.target as HTMLElement).closest('button')) undock() })
    const finder = (id: string, on: boolean) => { const p = panes.get(id), b = p?.el.querySelector<HTMLElement>('.dkfind'); if (!p || !b) return; if (on && p.mode !== 'term') setMode(p, 'term'); b.hidden = !on; if (on) b.querySelector('input')!.select(); else { p.term?.find(''); p.term?.focus() } }
    const sideShow = (on: boolean) => { sideEl.hidden = !on; keep('dk.side', on ? '1' : ''); if (on && !side) side = openSide($('.dksh'), { close: () => sideShow(false), give: (t) => { if (!panes.has(cur)) { say('Open a session first.'); return } line.write(cur, t + ' ', true); say('Added to the session.'); focus(cur) } }); drawTop(); lay() }
    const next = (k: Mark = 'need') => { const l = groups().flatMap((g) => g.l).filter((s) => mark(s) === k); if (!l.length) return; show(l[(l.findIndex((s) => s.id === cur) + 1) % l.length]!.id) }

    // ---------- events ----------
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement; if (!t.isConnected) return; const b = t.closest<HTMLElement>('button'), pane = t.closest<HTMLElement>('.dkp')?.dataset.p ?? '', d = b?.dataset ?? {}; if (!menu.hidden && !t.closest('.dkmenu')) menu.hidden = true
      if (t === modal) { shutModal(); return }
      if (t.closest('.dkside')) return
      if (d.pick) { take(d.pick); return }
      if (d.chip) { const f = t.closest<HTMLFormElement>('.dkform')!, e2 = f.querySelector<HTMLSelectElement>('[name=folder]')!; e2.value = d.chip; past(f); brief(f); return }
      if (d.n && t.closest('.dkask')) { const id = pane || t.closest<HTMLElement>('[data-s]')!.dataset.s!, a = pane ? panes.get(pane)?.ask : asks.get(id); if (a) void reply(id, a, Number(d.n)); return }
      if (d.m) { const id = menu.dataset.s!; if (d.m === 'f-' || d.m === 'f+') { font = Math.max(9, Math.min(22, font + (d.m === 'f+' ? 1 : -1))); keep('dk.font', String(font)); panes.forEach((p) => p.term?.font(font)); return } if (d.m === 'end' && !b!.classList.contains('sure')) { b!.classList.add('sure'); b!.lastChild!.textContent = 'End it? Its process stops'; return } menu.hidden = true; if (d.m === 'shell') void shell(sess(id)?.cwd); else if (d.m === 'find') finder(id, true); else if (d.m === 'files') { focus(id, false); sideShow(true) } else if (d.m === 'end') void act(id, 'close', {}, 'Ended.').then((ok) => { if (ok) { hide(id); void load() } }); else void act(id, d.m, {}, d.m === 'sleep' ? 'Asleep. Its conversation is kept.' : 'Awake.'); return }
      if (d.g) { if (!shut.delete(d.g)) shut.add(d.g); keep('dk.shut', [...shut].join('|')); drawRail(); return }
      if (d.ly) { layDo(d.ly); return }
      switch (d.a) {
        case 'new': void form('new', false, d.p); return
        case 'team': void form('team'); return
        case 'shell': void shell(d.p); return
        case 'close': shutModal(); return
        case 'work': view = 'work'; paintView(); drawTop(); return
        case 'map': view = 'map'; paintView(); drawTop(); return
        case 'all': view = 'all'; paintView(); drawTop(); return
        case 'next': next(d.k as Mark | undefined); return
        case 'rail': { const k = view === 'map' || view === 'all' ? 'dk.railmap' : 'dk.rail'; keep(k, railOff() ? 'on' : 'off'); el.classList.toggle('norail', railOff()); drawTop(); return }
        case 'lay': if (view !== 'lay') layMenu(); return
        case 'sync': all = !all; drawTop(); heads(); say(all ? 'What you type now goes to every open pane.' : 'You type to one pane again.'); if (cur) focus(cur); return
        case 'side': sideShow(sideEl.hidden); return
        case 'engine': b!.setAttribute('disabled', ''); void post('/engine', {}).then((r) => { say(r.ok ? '' : r.error ?? ''); void load() }); return
        case 'project': openMany(groups().find((g) => g.n === d.n)?.l.filter((s) => !s.asleep).map((s) => s.id) ?? []); return
        case 'many': { const k = d.k; openMany(list.filter((s) => (asks.has(s.id) ? 'need' : mark(s)) === k).map((s) => s.id)); return }
        case 'kill': kill(t.closest<HTMLElement>('[data-s]')!.dataset.s!); return
        case 'busy': openMany(list.filter((s) => rank(s) <= 1.5).map((s) => s.id).slice(0, 6)); return
        case 'beside': show(t.closest<HTMLElement>('[data-s]')!.dataset.s!, 'r'); return
        case 'mode': { const p = panes.get(pane)!; setMode(p, p.mode === 'term' ? 'chat' : 'term'); return }
        case 'split': if (dock) { const id = dock; goWork(); show(id); drawTop() } focus(pane, false); switcher('r'); return
        case 'max': if (dock) { enlarge(); return } max = max === pane ? '' : pane; lay(); drawTop(); focus(pane); return
        case 'more': popup(b!, pane); return
        case 'hide': if (dock) undock(); else hide(pane); return
        case 'wake': void act(pane, 'wake', {}, 'Awake.'); return
        case 'findx': finder(pane, false); return
        case 'findnext': case 'findprev': panes.get(pane)?.term?.find(b!.parentElement!.querySelector('input')!.value, d.a === 'findprev'); return
      }
      const s = t.closest<HTMLElement>('[data-s]')?.dataset.s; if (s && !t.closest('.dkmenu') && !(t.closest('.dkask'))) show(s, e.metaKey || e.altKey ? 'r' : undefined)
    }
    const onSubmit = (e: SubmitEvent) => { const f = e.target as HTMLFormElement; if (f.closest('.dkp,.dkside')) return; e.preventDefault(); if (f.classList.contains('dkform')) { void submit(f); return } const id = menu.dataset.s!, d = new FormData(f); if (f.dataset.f === 'lay') { const n = String(d.get('name') ?? '').trim(), o = saved.find((x) => x.name.toLowerCase() === n.toLowerCase()); if (!n || !tree) return; if (o) o.tree = tree; else saved.push({ name: n, tree }); keepSaved(); f.reset(); drawGal(); say(o ? `“${n}” was updated.` : `“${n}” was saved.`); return } menu.hidden = true; if (f.dataset.f === 'name') void act(id, 'rename', { name: d.get('name') }, 'Renamed.'); else { const op = (e.submitter as HTMLElement | null)?.dataset.o ?? 'connect'; void act(id, op, { to: d.get('to') }, op === 'connect' ? 'Its finished replies now go there.' : 'Its replies no longer go there.') } }
    const onInput = (e: Event) => { const t = e.target as HTMLInputElement; if (t.closest('.dkq')) { query = t.value.trim(); drawRail(); if (view === 'all') paintAll(); if (view === 'map') map?.draw() } else if (t.closest('.dksw')) { pi = 0; drawPick() } else if (t.closest('.dkfind')) panes.get(t.closest<HTMLElement>('.dkp')!.dataset.p!)?.term?.find(t.value) }
    const onChange = (e: Event) => { const t = e.target as HTMLSelectElement, f = t.closest<HTMLFormElement>('.dkform'); if (t.dataset.r) { setRules({ [t.dataset.r]: (e.target as HTMLInputElement).checked }); drawGal(); return } if (f && /^(folder|agent)$/.test(t.name)) past(f); if (f) brief(f) }
    const putIn = (id: string, t: string) => { if (!panes.has(id)) show(id, open().length ? 'r' : undefined); const p = panes.get(id); if (p?.chat) p.chat.put(t); else { line.write(id, t, true); focus(id); p?.term?.focus() } say('Added to the message box. Nothing is sent yet.') }
    const givePut = () => { const p = wantPut; wantPut = null; if (p) window.setTimeout(() => { if (!gone) putIn(p.id, p.text) }, 500) }
    /** What you can do with text you select in a pane. */
    const asSrc = (s: Sess) => ({ id: s.id, name: s.name, agent: s.kind === 'agent', cwd: s.cwd })
    const sel = picking(el, {
      src: (id) => { const s = sess(id); return s ? asSrc(s) : null }, text: (id) => panes.get(id)?.term?.text() ?? '', agents: () => list.filter((s) => s.kind === 'agent' && !s.asleep && s.live !== false).map(asSrc),
      put: (id, t) => putIn(id, t),
      folders: async () => (await getOpts())?.folders ?? [],
      start: async (d) => { const r = await post<{ id?: string }>('/start', { kind: 'agent', agent: keep('dk.agent') || 'claude', mode: '', model: '', ...d }); if (!r.id) return r.error ?? 'It could not be started.'; await load(); show(r.id, open().length ? 'r' : undefined); return '' },
      back: () => { if (cur && (view === 'work' || dock)) focus(cur) },
    })
    // the shortcut for selected text asks the page; a terminal's selection is not one the browser knows
    ;(window as unknown as { cortexPicked?: () => string }).cortexPicked = () => panes.get(cur)?.term?.text() ?? ''
    const onKey = (e: KeyboardEvent) => {
      if (sel.key(e)) return
      if (gone || el.offsetParent === null && !el.isConnected) return; const t = e.target as HTMLElement, mod = MAC ? e.metaKey && !e.ctrlKey && !e.altKey : e.ctrlKey && e.shiftKey, k = e.key.toLowerCase(), done = () => { e.preventDefault(); e.stopPropagation() }
      if (!modal.hidden) { if (e.key === 'Escape') { done(); shutModal() } else if (modal.querySelector('.dksw')) { if (k === 'arrowdown' || k === 'arrowup') { done(); pi += k === 'arrowdown' ? 1 : -1; drawPick() } else if (k === 'enter') { done(); const x = picks()[pi]; if (x) take(x.id) } } else if (k === 'enter' && e.metaKey) { done(); modal.querySelector('form')?.requestSubmit() } return }
      if (e.key === 'Escape' && view !== 'work' && menu.hidden && !t.closest?.('.dkp,.dkq,.dkside')) { done(); if (dock) { undock(); return } goWork(); drawTop(); if (cur) focus(cur); return }
      if (!menu.hidden && e.key === 'Escape') { done(); menu.hidden = true; return }
      if (t.closest?.('.dkfind')) { if (k === 'escape') { done(); finder(cur, false) } else if (k === 'enter') { done(); panes.get(cur)?.term?.find((t as HTMLInputElement).value, e.shiftKey) } return }
      if (t.closest?.('.dkq') && (k === 'enter' || k === 'escape')) { done(); const s = groups()[0]?.l[0]; if (k === 'enter' && s) show(s.id); query = ''; (t as HTMLInputElement).value = ''; t.blur(); drawRail(); return }
      if ((k === 'enter' || k === ' ') && t.matches?.('[data-s][tabindex]')) { done(); show(t.dataset.s!, e.metaKey ? 'r' : undefined); return }
      if (!mod) { if (!/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.isContentEditable && !e.metaKey && !e.ctrlKey && !e.altKey && k === 'n' && !t.closest?.('.dkside')) { done(); void form('new') } return }
      if (k === 't') { done(); if (e.shiftKey && MAC) void shell(); else void form('new', true) } else if (k === 'd') { done(); switcher(e.shiftKey && MAC ? 'b' : 'r') } else if (k === 'j') { done(); switcher() } else if (k === 'l') { done(); layMenu() } else if (k === 'g' && !e.shiftKey) { done(); view = view === 'map' ? 'work' : 'map'; paintView(); drawTop(); if (view === 'work' && cur) focus(cur) } else if (k === 'b') { done(); sideShow(sideEl.hidden) } else if (k === 'f' && !t.closest?.('.dkside')) { done(); if (cur) finder(cur, true) } else if (k === 'i') { done(); const p = panes.get(cur); if (p && sess(cur)?.kind === 'agent') setMode(p, p.mode === 'term' ? 'chat' : 'term') } else if (k === 'enter') { if (t.closest?.('.dkside,.dkin')) return; done(); if (e.shiftKey && MAC) solo(cur); else if (dock) enlarge(); else if (cur) { max = max ? '' : cur; lay(); drawTop(); focus(cur) } } else if (/^[1-9]$/.test(k)) { const id = open()[Number(k) - 1]; if (id) { done(); if (max) { max = id; lay() } focus(id) } }
    }
    // ---------- dragging: a session from the list, or a pane by its header ----------
    let drag = '', to: { id: string; side: Side | 'c' } | null = null
    const onDragStart = (e: DragEvent) => { const t = e.target as HTMLElement, id = t.closest<HTMLElement>('.dkp')?.dataset.p ?? t.closest<HTMLElement>('.dkl [data-s]')?.dataset.s; if (!id) return; if (dock && t.closest('.dkp')) { e.preventDefault(); return } drag = id; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', id); if (view !== 'work') { view = 'work'; paintView(); drawTop() } el.classList.add('drag') }
    const onDragOver = (e: DragEvent) => {
      if (!drag) return; const o = work.getBoundingClientRect(), x = e.clientX - o.left, y = e.clientY - o.top; if (x < 0 || y < 0 || x > o.width || y > o.height) { dz.hidden = true; to = null; return } e.preventDefault()
      const at = place(tree, { x: 0, y: 0, w: pbox.clientWidth, h: pbox.clientHeight }, lr.gap).panes, hit = max ? undefined : [...at].find(([, r]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); let r = hit?.[1] ?? { x: 0, y: 0, w: o.width, h: o.height }; if (!hit) to = { id: cur, side: 'r' }
      else { const fx = (x - r.x) / r.w, fy = (y - r.y) / r.h, m = Math.min(fx, 1 - fx, fy, 1 - fy), sd: Side | 'c' = m > 0.26 ? 'c' : m === fx ? 'l' : m === 1 - fx ? 'r' : m === fy ? 't' : 'b'; to = { id: hit[0], side: sd }; r = sd === 'l' ? { ...r, w: r.w / 2 } : sd === 'r' ? { ...r, x: r.x + r.w / 2, w: r.w / 2 } : sd === 't' ? { ...r, h: r.h / 2 } : sd === 'b' ? { ...r, y: r.y + r.h / 2, h: r.h / 2 } : r }
      dz.hidden = to.id === drag; dz.style.cssText = `left:${r.x + pbox.offsetLeft}px;top:${r.y + pbox.offsetTop}px;width:${r.w}px;height:${r.h}px`
    }
    const onDrop = (e: DragEvent) => { if (!drag) return; const id = drag, w = to; onDragEnd(); if (!w || w.id === id || !work.contains(e.target as HTMLElement)) return; e.preventDefault(); max = ''; if (!tree || !w.id) tree = { id }; else if (w.side === 'c') tree = open().includes(id) ? swap(tree, id, w.id) : swapOut(tree, w.id, id); else tree = put(tree, id, w.id, w.side); tree = roomy(tree, W(), H(), lr.across); cur = id; store(); lay(); drawRail(); drawTop(); focus(id) }
    const onDragEnd = () => { drag = ''; to = null; dz.hidden = true; el.classList.remove('drag') }
    $('.dkgrip').addEventListener('pointerdown', (e) => { const g = e.currentTarget as HTMLElement; e.preventDefault(); g.setPointerCapture(e.pointerId); const mv = (q: PointerEvent) => { const w = Math.max(280, Math.min(el.clientWidth * 0.62, el.getBoundingClientRect().right - q.clientX)); sideEl.style.width = w + 'px'; keep('dk.sidew', String(Math.round(w))) }; g.addEventListener('pointermove', mv); g.addEventListener('pointerup', () => g.removeEventListener('pointermove', mv), { once: true }) })
    const onWant = () => { if (wanted) { const w = full(wanted); wanted = ''; show(w); givePut() } }
    el.addEventListener('click', onClick); el.addEventListener('submit', onSubmit); el.addEventListener('input', onInput); el.addEventListener('change', onChange); addEventListener('keydown', onKey, true); addEventListener('cortex:terminal', onWant); el.addEventListener('dragstart', onDragStart); el.addEventListener('dragover', onDragOver); el.addEventListener('drop', onDrop); el.addEventListener('dragend', onDragEnd)
    rail.addEventListener('dblclick', (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('[data-s]'); if (r) popup(r, r.dataset.s!) })
    const ro = new ResizeObserver(() => { if (!gone) lay() }); ro.observe(work); const sw = Number(keep('dk.sidew')); if (sw) sideEl.style.width = sw + 'px'
    const free = reserveKeys(['n']); if (view !== 'work') paintView(); drawRail(); drawTop(); if (keep('dk.side')) sideShow(true); void load(); let n = 0
    const timer = window.setInterval(() => { if (document.visibilityState !== 'visible') return; n++; if (n % 2 === 0) { void load(); if (n % 4 === 0 || n === 2) void listen() } else if (view === 'all') void drawAll(); else if (view === 'lay') drawGal(); else if (view === 'map') void loadMap() }, 2000)
    const noSeen = shows(() => { const s = list.find((x) => x.id === cur); return s ? { k: 'terminal', id: s.id, name: s.name } : null })
    return { unmount() { noSeen(); sel.stop(); delete (window as unknown as { cortexPicked?: unknown }).cortexPicked; gone = true; clearInterval(timer); clearTimeout(later); clearTimeout(tt); ro.disconnect(); free(); panes.forEach((p) => { p.term?.stop(); p.chat?.stop() }); side?.stop(); map?.stop(); line.stop(); removeEventListener('keydown', onKey, true); removeEventListener('cortex:terminal', onWant); el.remove() } }
  },
})
