import { esc, h } from '../dom'
import { li } from '../lucide'
import { patch } from '../patch'
import { fill, frames, MIN, push, read, shift, snap, tidy, union, type Box, type Group, type Places } from './board'

/**
 * The open board of the Workspace. Every terminal is a live tile you move by its header and resize at its edges; each project is a frame round its tiles, and frames make room for each other.
 * Scroll moves the board, a pinch (or Command + scroll) zooms at the pointer, a drag on the empty board moves it too. Scrolling inside the tile you are in scrolls that terminal.
 * It only knows places; the tiles themselves belong to the Terminals screen.
 */
export interface Tile { id: string; g: string; name: string; mark: string; word: string; line: string }
export interface Project { k: string; name: string; path: string; note: string }
export interface BoardHooks { tiles(): Tile[]; projects(): Project[]; cur(): string; pane(id: string): HTMLElement | undefined; /** these can be seen and read now */ seen(ids: string[]): void; focus(id: string): void; /** your choices */ set(): { scroll: 'move' | 'zoom'; mini: boolean }; mini(on: boolean): void }
export interface Board { on(): void; off(): void; draw(): void; go(id: string, always?: boolean): void; near(ids: string[]): void; fit(): void; tidy(): void; zoom(k: number): void; full(): void; drop(id: string, x: number, y: number): void; resize(): void; stop(): void }
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ''; localStorage.setItem(k, v) } catch { /* private mode */ } return '' }
const LOW = 0.1, HIGH = 2, FAR = 0.5, READ = FAR, clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
const ICON = { focus: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="7" cy="7" r="3.2"/><path d="M7 1v2.2M7 10.8V13M1 7h2.2M10.8 7H13" stroke-linecap="round"/></svg>', map: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="1.5" y="2.5" width="11" height="9" rx="1.8"/><rect x="7" y="7" width="3.6" height="2.6" rx=".6" fill="currentColor" stroke="none"/></svg>' }

export function openBoard(work: HTMLElement, world: HTMLElement, o: BoardHooks): Board {
  let at: Places = read(keep('dk.board')), groups: Group[] = [], live = false, first = true, raf = 0, rest = 0, cam = { x: 60, y: 60, z: 1 }, to = { ...cam }, back: typeof cam | null = null, moved = false, fr = new Map<string, Box>(), view: Box = { x: 0, y: 0, w: 1, h: 1 }
  try { const c = JSON.parse(keep('dk.cam') || 'null') as typeof cam | null; if (c && [c.x, c.y, c.z].every(Number.isFinite)) { cam = { x: c.x, y: c.y, z: clamp(c.z, LOW, HIGH) }; to = { ...cam }; first = false } } catch { /* the usual start */ }
  const under = h('div', 'bdfs'), ctl = h('div', 'bdc'), map = h('div', 'bdm'); world.prepend(under); work.append(ctl, map); ctl.hidden = map.hidden = true; ctl.setAttribute('role', 'toolbar'); ctl.setAttribute('aria-label', 'Board')
  const W = () => work.clientWidth || 1200, H = () => work.clientHeight || 800, still = matchMedia('(prefers-reduced-motion:reduce)'), cssBox = (b: Box) => `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`
  const save = () => keep('dk.board', JSON.stringify(Object.fromEntries(Object.entries(at).slice(-300)))), ids = () => groups.flatMap((g) => g.ids)

  // ---------- the camera ----------
  const paint = () => {
    world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`; const s = work.style; s.setProperty('--z', String(cam.z)); s.setProperty('--gx', cam.x + 'px'); s.setProperty('--gy', cam.y + 'px'); s.setProperty('--gs', 24 * cam.z * (cam.z < 0.3 ? 4 : cam.z < 0.6 ? 2 : 1) + 'px'); work.classList.toggle('far', cam.z < FAR)
    const p = ctl.querySelector('b'); if (p) p.textContent = Math.round(cam.z * 100) + '%'; port(); work.classList.add('moving'); clearTimeout(rest); rest = window.setTimeout(settled, 140)
  }
  /** The board stands still: letters are drawn sharp again, and what can be read now becomes a live terminal. */
  const settled = () => { if (!live) return; work.classList.remove('moving'); keep('dk.cam', JSON.stringify(cam)); look() }
  const look = () => { if (live && cam.z >= READ) { const v = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: W() / cam.z, h: H() / cam.z }, m = { x: v.x + v.w / 2, y: v.y + v.h / 2 }, far = (b: Box) => Math.hypot(b.x + b.w / 2 - m.x, b.y + b.h / 2 - m.y); o.seen(ids().filter((i) => { const b = at[i]; return b && b.x < v.x + v.w && b.x + b.w > v.x && b.y < v.y + v.h && b.y + b.h > v.y }).sort((a, b) => far(at[a]!) - far(at[b]!))) } }
  const step = () => { raf = 0; const f = still.matches ? 1 : 0.24, dx = to.x - cam.x, dy = to.y - cam.y, dz = to.z - cam.z; if (Math.abs(dx) + Math.abs(dy) < 0.5 && Math.abs(dz) < 0.0008) { cam = { ...to }; paint(); return } cam = { x: cam.x + dx * f, y: cam.y + dy * f, z: cam.z + dz * f }; paint(); raf = requestAnimationFrame(step) }
  const fly = (c: typeof cam) => { to = c; if (!raf) raf = requestAnimationFrame(step) }, set = (c: typeof cam) => { cancelAnimationFrame(raf); raf = 0; cam = c; to = { ...c }; paint() }
  const frame = (b: Box, most = 1): typeof cam => { const z = clamp(Math.min(most, (W() - 72) / b.w, (H() - 72) / b.h), LOW, HIGH); return { z, x: W() / 2 - (b.x + b.w / 2) * z, y: H() / 2 - (b.y + b.h / 2) * z } }
  const zoomAt = (k: number, x = W() / 2, y = H() / 2, glide = false) => { const c = glide ? to : cam, z = clamp(c.z * k, LOW, HIGH), r = z / c.z, n = { z, x: x - (x - c.x) * r, y: y - (y - c.y) * r }; back = null; if (glide) fly(n); else set(n) }
  const fit = () => { const l = [...fr.values()]; if (l.length) { back = null; fly(frame(union(l))) } }
  const go = (id: string, always = false) => {
    const b = at[id]; if (!b) return; const x = b.x * cam.z + cam.x, y = b.y * cam.z + cam.y, w = b.w * cam.z, ht = b.h * cam.z; if (!always && cam.z >= 0.6 && x >= 0 && y >= 0 && x + w <= W() && y + ht <= H()) return
    const z = !always && cam.z >= 0.6 && w <= W() - 40 && ht <= H() - 40 ? cam.z : 0; fly(z ? { z, x: W() / 2 - (b.x + b.w / 2) * z, y: H() / 2 - (b.y + b.h / 2) * z } : frame(b, always ? 1.25 : 1))
  }
  /** Close to one tile, and with the same again back to where you were. */
  const close = (id: string) => { if (back) { const b = back; back = null; fly(b); return } const b = { ...cam }; go(id, true); back = b }

  // ---------- drawing ----------
  const places = () => { for (const i of ids()) { const e = o.pane(i), b = at[i]; if (e && b) { e.hidden = false; e.style.cssText = cssBox(b) } } fr = frames(groups, at); under.querySelectorAll<HTMLElement>('.bdf').forEach((e) => { const b = fr.get(e.dataset.fr!); if (b) e.style.cssText = cssBox(b) }); chart() }
  const draw = () => {
    if (!live) return; const mini = o.set().mini, t = o.tiles(), ps = o.projects(); groups = ps.map((p) => ({ k: p.k, ids: t.filter((x) => x.g === p.k).map((x) => x.id) })).filter((g) => g.ids.length)
    const n = fill(groups, at, W() / H()); if (ids().some((i) => { const a = at[i], b = n[i]; return !a || !b || a.x !== b.x || a.y !== b.y })) { at = { ...at, ...n }; save() }
    fr = frames(groups, at)
    patch(under, ps.filter((p) => fr.has(p.k)).map((p) => { const l = t.filter((x) => x.g === p.k), c = (m: string) => l.filter((x) => x.mark === m).length, state = c('need') ? 'need' : c('work') ? 'work' : c('fresh') ? 'fresh' : ''; return `<section class="bdf ${state}" data-fr="${esc(p.k)}" style="${cssBox(fr.get(p.k)!)}"><header title="Drag to move the project, double-click to see all of it"><i></i><b>${esc(p.name)}</b><small>${esc(p.note || `${l.length} session${l.length === 1 ? '' : 's'}`)}</small><nav><button data-a="shell" data-p="${esc(p.path)}" title="New shell in this project" aria-label="New shell in ${esc(p.name)}">${li('term', 14)}</button><button data-a="new" data-p="${esc(p.path)}" title="New agent in this project" aria-label="New agent in ${esc(p.name)}">${li('plus', 15)}</button></nav></header></section>` }).join(''))
    for (const x of t) { const e = o.pane(x.id); if (!e) continue; let v = e.querySelector<HTMLElement>(':scope>.bdv'); if (!v) { v = h('div', 'bdv'); e.append(v, ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((d) => h('i', 'bdr ' + d))) } patch(v, `<b>${esc(x.name)}</b><span><i></i>${esc(x.word)}</span>${x.line ? `<p>${esc(x.line)}</p>` : ''}`) }
    patch(ctl, `<div><button data-bd="out" title="Zoom out" aria-label="Zoom out">−</button><button data-bd="one" title="Back to 100%"><b>${Math.round(cam.z * 100)}%</b></button><button data-bd="in" title="Zoom in" aria-label="Zoom in">+</button></div><div><button data-bd="fit" title="Show everything" aria-label="Show everything">${li('full', 14)}</button><button data-bd="focus" title="Go to the one you are in ( . )" aria-label="Go to the one you are in">${ICON.focus}</button><button data-bd="tidy" title="Tidy up: put every tile back in even rows" aria-label="Tidy up">${li('grid', 14)}</button><button data-bd="mini" aria-pressed="${mini}" title="${mini ? 'Hide' : 'Show'} the small map" aria-label="Small map">${ICON.map}</button></div>`)
    places(); if (first) { first = false; const c = at[o.cur()] ? o.cur() : ids()[0]; if (c) set(frame(at[c]!, 1)) } else paint()
  }
  // ---------- the small map ----------
  let mk = 1, mo = { x: 0, y: 0 }
  const chart = () => { map.hidden = !live || !o.set().mini || !groups.length; if (map.hidden) return; const u = union([...fr.values()]), M = 400, a = { x: u.x - M, y: u.y - M, w: u.w + 2 * M, h: u.h + 2 * M }, w = 190, ht = 118; mk = Math.min(w / a.w, ht / a.h); mo = { x: a.x - (w / mk - a.w) / 2, y: a.y - (ht / mk - a.h) / 2 }; const r = (b: Box, c: string) => `<rect class="${c}" x="${((b.x - mo.x) * mk).toFixed(1)}" y="${((b.y - mo.y) * mk).toFixed(1)}" width="${Math.max(1, b.w * mk).toFixed(1)}" height="${Math.max(1, b.h * mk).toFixed(1)}" rx="1.5"/>`
    const t = o.tiles(), c = o.cur(); patch(map, `<svg width="${w}" height="${ht}" viewBox="0 0 ${w} ${ht}" aria-hidden="true">${[...fr.values()].map((b) => r(b, 'f')).join('')}${t.map((x) => (at[x.id] ? r(at[x.id]!, 't ' + x.mark + (x.id === c ? ' cur' : '')) : '')).join('')}</svg><i></i>`); port() }
  const port = () => { const e = map.querySelector<HTMLElement>(':scope>i'); if (!e) return; view = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: W() / cam.z, h: H() / cam.z }; const x = clamp((view.x - mo.x) * mk, 0, 188), y = clamp((view.y - mo.y) * mk, 0, 116); e.style.cssText = `left:${x}px;top:${y}px;width:${clamp((view.x + view.w - mo.x) * mk, x + 3, 190) - x}px;height:${clamp((view.y + view.h - mo.y) * mk, y + 3, 118) - y}px` }

  // ---------- the pointer ----------
  const follow = (e: PointerEvent, mv: (dx: number, dy: number) => void, end: () => void, cls: string) => {
    const x = e.clientX, y = e.clientY; let on = false
    const m = (q: PointerEvent) => { if (q.pointerId !== e.pointerId) return; if (!on) { if (Math.hypot(q.clientX - x, q.clientY - y) < 4) return; on = true; moved = true; try { work.setPointerCapture(e.pointerId) } catch { /* it has left already */ } work.classList.add(cls) } mv(q.clientX - x, q.clientY - y) }
    const u = (q: PointerEvent) => { if (q.pointerId !== e.pointerId) return; removeEventListener('pointermove', m, true); removeEventListener('pointerup', u, true); removeEventListener('pointercancel', u, true); work.classList.remove(cls); if (on) { end(); window.setTimeout(() => { moved = false }, 0) } }
    addEventListener('pointermove', m, true); addEventListener('pointerup', u, true); addEventListener('pointercancel', u, true)
  }
  /** Puts tiles down on the fine grid; the frames that are in the way glide aside. */
  const land = (k: string) => { for (const i of groups.find((g) => g.k === k)?.ids ?? []) { const b = at[i]; if (b) at[i] = { x: snap(b.x), y: snap(b.y), w: snap(b.w), h: snap(b.h) } } at = shift(groups, at, push(frames(groups, at), k)); work.classList.add('glide'); places(); save(); window.setTimeout(() => work.classList.remove('glide'), 260); look() }
  const group = (id: string) => groups.find((g) => g.ids.includes(id))?.k ?? ''
  /** The edge or corner of a tile just at the pointer: round corners and the last few points outside count too, so you need not aim. */
  const rim = (x: number, y: number): { id: string; d: string } | null => { const r = work.getBoundingClientRect(), n = 7 / cam.z, px = (x - r.left - cam.x) / cam.z, py = (y - r.top - cam.y) / cam.z; for (const i of ids()) { const b = at[i]; if (!b || px < b.x - n || py < b.y - n || px > b.x + b.w + n || py > b.y + b.h + n) continue; const c = 2 * n, d = (py < b.y + c ? 'n' : py > b.y + b.h - c ? 's' : '') + (px < b.x + c ? 'w' : px > b.x + b.w - c ? 'e' : ''); if (d) return { id: i, d } } return null }
  const over = (e: PointerEvent) => { if (!live || e.buttons) return; const t = e.target as HTMLElement, r = t.closest('.dkp,.bdc,.bdm,button') ? null : rim(e.clientX, e.clientY), c = r ? ({ n: 'ns', s: 'ns', e: 'ew', w: 'ew', ne: 'nesw', sw: 'nesw', nw: 'nwse', se: 'nwse' } as Record<string, string>)[r.d] + '-resize' : ''; if (work.style.cursor !== c) work.style.cursor = c }
  const down = (e: PointerEvent) => {
    if (!live) return; const t = e.target as HTMLElement; if (t.closest('.bdc')) return
    if (t.closest('.bdm')) { e.preventDefault(); const r = map.getBoundingClientRect(), mv = (x: number, y: number) => set({ z: cam.z, x: W() / 2 - ((x - r.left) / mk + mo.x) * cam.z, y: H() / 2 - ((y - r.top) / mk + mo.y) * cam.z }); mv(e.clientX, e.clientY); follow(e, (dx, dy) => mv(e.clientX + dx, e.clientY + dy), () => {}, 'pan'); return }
    const pane = t.closest<HTMLElement>('.dkp'), head = t.closest('.dkp>header,.bdv'), edge = t.closest<HTMLElement>('.bdr'), near = e.button === 0 && !t.closest('button') ? (edge && pane ? { id: pane.dataset.p!, d: edge.className.slice(4) } : pane ? null : rim(e.clientX, e.clientY)) : null, fh = t.closest<HTMLElement>('.bdf>header'), c = { ...cam }
    if (near) { const { id, d } = near, b = { ...at[id]! }, k = group(id); e.preventDefault(); e.stopPropagation(); follow(e, (dx, dy) => { const x = dx / cam.z, y = dy / cam.z, w = Math.max(MIN.w, b.w + (d.includes('e') ? x : d.includes('w') ? -x : 0)), ht = Math.max(MIN.h, b.h + (d.includes('s') ? y : d.includes('n') ? -y : 0)); at[id] = { x: d.includes('w') ? b.x + b.w - w : b.x, y: d.includes('n') ? b.y + b.h - ht : b.y, w, h: ht }; places() }, () => land(k), 'sizing'); return }
    if (e.button === 1 || ((e.button === 0 || e.button === 2) && !pane && !fh && !t.closest('button'))) { if (e.button !== 0) e.preventDefault(); back = null; follow(e, (dx, dy) => set({ z: c.z, x: c.x + dx, y: c.y + dy }), () => {}, 'pan'); return }
    if (e.button !== 0 || t.closest('button,input,a,select')) return
    const mine = head && pane ? [pane.dataset.p!] : fh ? groups.find((g) => g.k === fh.parentElement!.dataset.fr)?.ids ?? [] : []; if (!mine.length) return
    const was = mine.map((i) => [i, { ...at[i]! }] as const), k = fh ? fh.parentElement!.dataset.fr! : group(mine[0]!); follow(e, (dx, dy) => { for (const [i, b] of was) at[i] = { ...b, x: b.x + dx / cam.z, y: b.y + dy / cam.z }; places() }, () => land(k), 'moveit')
  }
  const wheel = (e: WheelEvent) => {
    if (!live) return; const t = e.target as HTMLElement, pane = t.closest<HTMLElement>('.dkp'), held = e.ctrlKey || e.metaKey, zoom = held || (o.set().scroll === 'zoom' && !e.shiftKey); if (!held && pane && pane.dataset.p === o.cur() && cam.z >= FAR && !t.closest('header')) return
    e.preventDefault(); e.stopPropagation(); const k = e.deltaMode === 1 ? 16 : 1, r = work.getBoundingClientRect(); if (zoom) { zoomAt(Math.exp(-clamp(e.deltaY * k, -60, 60) * (e.ctrlKey ? 0.01 : 0.004)), e.clientX - r.left, e.clientY - r.top); return } back = null; const side = e.shiftKey && !e.deltaX
    set({ z: cam.z, x: cam.x - (side ? e.deltaY : e.deltaX) * k, y: cam.y - (side ? 0 : e.deltaY) * k })
  }
  const click = (e: MouseEvent) => {
    if (!live) return; if (moved) { e.stopPropagation(); e.preventDefault(); return } const t = e.target as HTMLElement, b = t.closest<HTMLElement>('[data-bd]')?.dataset.bd
    if (b) { e.stopPropagation(); if (b === 'out' || b === 'in') zoomAt(b === 'in' ? 1.25 : 0.8, undefined, undefined, true); else if (b === 'one') zoomAt(1 / to.z, undefined, undefined, true); else if (b === 'fit') fit(); else if (b === 'focus') go(o.cur(), true); else if (b === 'tidy') all(); else { o.mini(!o.set().mini); draw() } return }
    const v = t.closest<HTMLElement>('.bdv')?.parentElement; if (v) { e.stopPropagation(); go(v.dataset.p!); o.focus(v.dataset.p!) } // from far away a click goes to the tile
  }
  const twice = (e: MouseEvent) => { if (!live) return; const t = e.target as HTMLElement; if (t.closest('button,input,.bdc,.bdm')) return; const p = t.closest('.dkp>header')?.parentElement, f = t.closest<HTMLElement>('.bdf>header')?.parentElement; if (p) close(p.dataset.p!); else if (f) { back = null; fly(frame(fr.get(f.dataset.fr!)!)) } else if (!t.closest('.dkp')) fit() }
  const menu = (e: MouseEvent) => { if (live && !(e.target as HTMLElement).closest('.dkp')) e.preventDefault() }
  work.addEventListener('pointerdown', down, true); work.addEventListener('pointermove', over, { passive: true }); work.addEventListener('wheel', wheel, { capture: true, passive: false }); work.addEventListener('click', click, true); work.addEventListener('dblclick', twice); work.addEventListener('contextmenu', menu)
  const all = () => { at = { ...at, ...tidy(groups, W() / H()) }; work.classList.add('glide'); places(); save(); window.setTimeout(() => work.classList.remove('glide'), 260); fit() }
  return {
    on() { if (live) return; live = true; ctl.hidden = false; work.classList.add('free') }, draw, go, fit, tidy: all,
    off() { if (!live) return; live = false; cancelAnimationFrame(raf); raf = 0; clearTimeout(rest); ctl.hidden = map.hidden = true; work.classList.remove('free', 'far', 'moving', 'glide'); world.style.transform = '' },
    near(l) { const b = l.map((i) => at[i]).filter((x): x is Box => !!x); if (b.length) { back = null; fly(frame(union(b))) } }, zoom(k) { zoomAt(k, undefined, undefined, true) }, full() { zoomAt(1 / to.z, undefined, undefined, true) },
    drop(id, x, y) { const r = work.getBoundingClientRect(), b = at[id], w = b?.w ?? 820, ht = b?.h ?? 520; at[id] = { x: snap((x - r.left - cam.x) / cam.z - w / 2), y: snap((y - r.top - cam.y) / cam.z - 20), w, h: ht }; draw(); land(group(id)) },
    resize() { if (live) { paint(); chart() } },
    stop() { clearTimeout(rest); cancelAnimationFrame(raf); live = false },
  }
}
