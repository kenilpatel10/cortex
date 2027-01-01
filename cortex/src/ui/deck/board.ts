/** Where everything is on the open board of the Workspace: each terminal is a tile, each project a frame round its tiles. Plain data in, plain data out, so it can be saved and tested. */
export interface Box { x: number; y: number; w: number; h: number }
export type Places = Record<string, Box>
/** A project and its terminals. */
export interface Group { k: string; ids: string[] }
export const TILE = { w: 820, h: 520 }, MIN = { w: 380, h: 240 }, PAD = 20, HEAD = 48, GAP = 16, AWAY = 96, ROOM = 64
export const snap = (n: number) => Math.round(n / 8) * 8
const near = (a: Box, b: Box, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
export function union(l: Box[]): Box { if (!l.length) return { x: 0, y: 0, w: 0, h: 0 }; const x = Math.min(...l.map((b) => b.x)), y = Math.min(...l.map((b) => b.y)); return { x, y, w: Math.max(...l.map((b) => b.x + b.w)) - x, h: Math.max(...l.map((b) => b.y + b.h)) - y } }
export const around = (l: Box[]): Box => { const u = union(l); return { x: u.x - PAD, y: u.y - HEAD, w: u.w + PAD * 2, h: u.h + HEAD + PAD } }
export function frames(gs: Group[], at: Places): Map<string, Box> { const m = new Map<string, Box>(); for (const g of gs) { const l = g.ids.map((i) => at[i]).filter((b): b is Box => !!b); if (l.length) m.set(g.k, around(l)) } return m }
const across = (n: number) => (n < 2 ? 1 : n < 5 ? 2 : n < 10 ? 3 : 4)
/** The size new tiles get. */
export const sized = (w: number, h: number): void => { TILE.w = w; TILE.h = h }
/** One project's tiles in even rows, its frame's corner at x, y. */
const block = (ids: string[], x: number, y: number): Places => Object.fromEntries(ids.map((id, i) => { const c = across(ids.length); return [id, { x: x + PAD + (i % c) * (TILE.w + GAP), y: y + HEAD + Math.floor(i / c) * (TILE.h + GAP), ...TILE }] }))
const size = (n: number) => { const c = across(n), r = Math.ceil(n / c); return { w: c * TILE.w + (c - 1) * GAP + PAD * 2, h: r * TILE.h + (r - 1) * GAP + HEAD + PAD } }
/** Everything in its usual place: projects in rows, in the shape that shows them largest in a window of this ratio. */
export function tidy(gs: Group[], ratio = 1.6): Places {
  const l = gs.filter((g) => g.ids.length).map((g) => ({ g, ...size(g.ids.length) })); if (!l.length) return {}
  const rows = (most: number) => { let x = 0, y = 0, h = 0, w = 0; const at: { x: number; y: number }[] = []; for (const f of l) { if (x && x + f.w > most) { x = 0; y += h + AWAY; h = 0 } at.push({ x, y }); x += f.w + AWAY; h = Math.max(h, f.h); w = Math.max(w, x - AWAY) } return { at, cost: Math.max(w / ratio, y + h) } }
  const widest = Math.max(...l.map((f) => f.w)), all = l.reduce((n, f) => n + f.w + AWAY, 0); let best = rows(all); for (let i = 0; i < 24; i++) { const r = rows(widest + ((all - widest) * i) / 24); if (r.cost < best.cost) best = r }
  return Object.assign({}, ...l.map((f, i) => block(f.g.ids, best.at[i]!.x, best.at[i]!.y))) as Places
}
/** A free place for one more tile in a frame: beside or under one that is there, where the frame stays the most compact. */
export function slot(l: Box[], t: { w: number; h: number } = TILE): Box {
  if (!l.length) return { x: 0, y: 0, ...t }; let best: Box | null = null, cost = Infinity
  for (const b of l) for (const p of [{ x: b.x + b.w + GAP, y: b.y }, { x: b.x, y: b.y + b.h + GAP }]) { const c = { ...p, w: t.w, h: t.h }; if (l.some((o) => near(c, o, GAP - 1))) continue; const u = union([...l, c]), k = Math.max(u.w / 1.6, u.h) + (u.w * u.h) / 1e7; if (k < cost) { cost = k; best = c } }
  const u = union(l); return best ?? { x: u.x, y: u.y + u.h + GAP, ...t }
}
/** Moves the other frames out of the way of one. Each goes one way only, so this always ends. Gives how far each one moves. */
export function push(fs: Map<string, Box>, first: string): Map<string, { dx: number; dy: number }> {
  const a = fs.get(first), out = new Map<string, { dx: number; dy: number }>(); if (!a) return out; const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }), m = mid(a), done = [a]
  for (const [k, b] of [...fs].filter(([n]) => n !== first).sort((p, q) => Math.hypot(mid(p[1]).x - m.x, mid(p[1]).y - m.y) - Math.hypot(mid(q[1]).x - m.x, mid(q[1]).y - m.y))) {
    const r = { ...b }; let way: 'x' | 'y' | '' = '', s = 1
    for (let i = 0; i <= done.length; i++) { const o = done.find((d) => near(r, d, ROOM - 1)); if (!o) break; if (!way) { const ox = Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x), oy = Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y); way = ox < oy ? 'x' : 'y'; s = mid(r)[way] >= mid(o)[way] ? 1 : -1 } if (way === 'x') r.x = s > 0 ? o.x + o.w + ROOM : o.x - r.w - ROOM; else r.y = s > 0 ? o.y + o.h + ROOM : o.y - r.h - ROOM }
    done.push(r); if (r.x !== b.x || r.y !== b.y) out.set(k, { dx: r.x - b.x, dy: r.y - b.y })
  }
  return out
}
export function shift(gs: Group[], at: Places, by: Map<string, { dx: number; dy: number }>): Places { const n = { ...at }; for (const g of gs) { const d = by.get(g.k); if (d) for (const i of g.ids) if (n[i]) n[i] = { ...n[i]!, x: n[i]!.x + d.dx, y: n[i]!.y + d.dy } } return n }
/** Gives every terminal a place: the saved one, or a free one in its project's frame. What is already placed stays where you put it, unless a growing frame needs the room. */
export function fill(gs: Group[], saved: Places, ratio = 1.6): Places {
  const live = gs.filter((g) => g.ids.length); if (!live.some((g) => g.ids.some((i) => saved[i]))) return tidy(live, ratio)
  let at: Places = {}; for (const g of live) for (const i of g.ids) if (saved[i]) at[i] = saved[i]!
  for (const g of live) {
    const miss = g.ids.filter((i) => !at[i]); if (!miss.length) continue
    if (miss.length === g.ids.length) { const u = union([...frames(live, at).values()]), right = u.w / u.h < ratio; Object.assign(at, block(g.ids, right ? u.x + u.w + AWAY : u.x, right ? u.y : u.y + u.h + AWAY)) } else for (const i of miss) at[i] = slot(g.ids.map((x) => at[x]).filter((b): b is Box => !!b))
    at = shift(live, at, push(frames(live, at), g.k))
  }
  return at
}
/** Reads what was saved, and leaves out whatever is not a place. */
export function read(s: string): Places { const o: Places = {}; try { const j: unknown = JSON.parse(s || '{}'); if (j && typeof j === 'object') for (const [k, b] of Object.entries(j as Record<string, Partial<Box> | null>)) if (b && [b.x, b.y, b.w, b.h].every((n) => Number.isFinite(n) && Math.abs(n!) < 1e6)) o[k] = { x: b.x!, y: b.y!, w: Math.max(MIN.w, b.w!), h: Math.max(MIN.h, b.h!) } } catch { /* nothing saved */ } return o }
