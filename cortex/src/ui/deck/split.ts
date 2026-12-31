/** How the panes share the workspace: a tree of splits, as in a tiling window manager. Only plain data and plain functions, so it can be saved and tested. */
export type Leaf = { id: string }
export type Split = { d: 'r' | 'c'; k: number; a: Node; b: Node }
export type Node = Leaf | Split
export type Side = 'l' | 'r' | 't' | 'b'
export interface Rect { x: number; y: number; w: number; h: number }
export interface Bar { path: string; d: 'r' | 'c'; at: Rect; box: Rect }
const leaf = (n: Node): n is Leaf => 'id' in n
export const ids = (n: Node | null): string[] => (!n ? [] : leaf(n) ? [n.id] : [...ids(n.a), ...ids(n.b)])
export const swap = (n: Node, from: string, to: string): Node => (leaf(n) ? { id: n.id === from ? to : n.id === to ? from : n.id } : { ...n, a: swap(n.a, from, to), b: swap(n.b, from, to) })
export function drop(n: Node | null, id: string): Node | null { if (!n) return null; if (leaf(n)) return n.id === id ? null : n; const a = drop(n.a, id), b = drop(n.b, id); return a && b ? { ...n, a, b } : a ?? b }
/** Puts `id` beside `at`. When it is open somewhere else it moves. */
export function put(n: Node | null, id: string, at: string, side: Side): Node {
  if (id === at && n) return n; const t = drop(n, id); if (!t) return { id }; const d = side === 'l' || side === 'r' ? 'r' : 'c', first = side === 'l' || side === 't'
  const go = (x: Node): Node => (leaf(x) ? (x.id === at ? { d, k: 0.5, a: first ? { id } : x, b: first ? x : { id } } : x) : { ...x, a: go(x.a), b: go(x.b) })
  return ids(t).includes(at) ? go(t) : { d, k: 0.5, a: t, b: { id } }
}
const row = (l: Node[], d: 'r' | 'c'): Node => (l.length === 1 ? l[0]! : { d, k: 1 / l.length, a: l[0]!, b: row(l.slice(1), d) })
/** How many side by side leaves each terminal the easiest to read: near 80 columns wide and 24 rows high. */
export function best(n: number, w: number, h: number): number { let c = 1, top = -1; for (let i = 1; i <= Math.min(n, 6); i++) { const r = Math.ceil(n / i), s = Math.min(1, w / i / 640) * Math.min(1, h / r / 400) - (i * r - n) * 0.02 - Math.abs(Math.log((w / i / (h / r)) / 1.5)) * 0.03; if (s > top + 1e-6) { top = s; c = i } } return c }
/** An even grid, no more than `most` across; 0 finds the best number itself. */
export function grid(l: string[], w = 1600, h = 900, most = 0): Node | null {
  if (!l.length) return null; const n = l.length, cols = n === 1 ? 1 : !most ? best(n, w, h) : most <= 3 && n <= 4 ? Math.min(most, w / h < 1.05 && n === 2 ? 1 : 2) : Math.min(most, n), rows: Node[] = []; for (let i = 0; i < n; i += cols) rows.push(row(l.slice(i, i + cols).map((id) => ({ id })), 'r')); return row(rows, 'c')
}
/** The first one large on that side, the rest small beside it. */
export function big(l: string[], at: Side, k = 0.62): Node | null { if (l.length < 2) return grid(l); const d = at === 'l' || at === 'r' ? 'r' : 'c', a: Node = { id: l[0]! }, b = row(l.slice(1).map((id) => ({ id })), d === 'r' ? 'c' : 'r'); return at === 'l' || at === 't' ? { d, k, a, b } : { d, k: 1 - k, a: b, b: a } }
/** What the Layout menu can be set to. */
export interface Rules { kind: Kind; keep: boolean; across: number; share: number; gap: number }
export type Kind = 'grid' | 'cols' | 'rows' | Side
export const KINDS: { id: Kind; name: string }[] = [{ id: 'grid', name: 'Grid' }, { id: 'cols', name: 'Columns' }, { id: 'rows', name: 'Rows' }, { id: 'l', name: 'Large left' }, { id: 'r', name: 'Large right' }, { id: 't', name: 'Large top' }, { id: 'b', name: 'Large bottom' }]
/** The arrangements that make sense for this many terminals in this much room: different from each other, and every pane large enough to work in. */
export function offers(n: number, w: number, h: number): Kind[] { const o: Kind[] = []; if (n < 2) return o; if (n > 3) o.push('grid'); if (w / n >= 400 || n === 2) o.push('cols'); if (n < 4 && h / n >= 200) o.push('rows'); if (h / (n - 1) >= 150) o.push('l'); if (n > 2 && w / (n - 1) >= 330) o.push('t'); return o.length ? o : ['grid'] }
/** The same arrangement with the large pane on the other side. */
export const FLIP: Partial<Record<Kind, Kind>> = { l: 'r', r: 'l', t: 'b', b: 't' }
/** The same places, whatever is in them and however wide they are. */
export const alike = (a: Node | null, b: Node | null): boolean => (!a || !b ? a === b : leaf(a) || leaf(b) ? leaf(a) && leaf(b) : a.d === b.d && alike(a.a, b.a) && alike(a.b, b.b))
export function rules(s: string): Rules { let j: Partial<Rules> = {}; try { j = JSON.parse(s) as Partial<Rules> ?? {} } catch { /* the usual ones */ } const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : d); return { kind: KINDS.some((k) => k.id === j.kind) ? j.kind! : 'grid', keep: j.keep === true, across: n(j.across, 0, 5, 0), share: n(j.share, 40, 80, 62), gap: n(j.gap, 0, 16, 6) } }
export const arrange = (l: string[], r: Rules, w = 1600, h = 900): Node | null => (r.kind === 'grid' ? grid(l, w, h, r.across) : r.kind === 'cols' ? lines(l, 'r') : r.kind === 'rows' ? lines(l, 'c') : big(l, r.kind, r.share / 100))
/** Puts these panes into the shape of a saved layout, in order. Places left over go away; panes left over are added at the end. */
export function shape(n: Node, l: string[]): Node | null {
  if (!l.length) return null; const q = [...l], go = (x: Node): Node | null => { if (leaf(x)) { const id = q.shift(); return id ? { id } : null } const a = go(x.a), b = go(x.b); return a && b ? { ...x, a, b } : a ?? b }
  let t = go(n)!; for (const id of q) t = put(t, id, ids(t).at(-1)!, 'b'); return t
}
/** A saved layout without the sessions that are gone. */
export const only = (n: Node | null, ok: (id: string) => boolean): Node | null => { let t = n; for (const id of ids(n)) if (!ok(id)) t = drop(t, id); return t }
export const lines = (l: string[], d: 'r' | 'c'): Node | null => (l.length ? row(l.map((id) => ({ id })), d) : null)
/** Where every pane and every divider goes. */
export function place(n: Node | null, box: Rect, gap: number): { panes: Map<string, Rect>; bars: Bar[] } {
  const panes = new Map<string, Rect>(), bars: Bar[] = []
  const go = (x: Node, r: Rect, path: string) => {
    if (leaf(x)) { panes.set(x.id, r); return }
    if (x.d === 'r') { const w = Math.round((r.w - gap) * x.k); bars.push({ path, d: 'r', at: { x: r.x + w, y: r.y, w: gap, h: r.h }, box: r }); go(x.a, { ...r, w }, path + 'a'); go(x.b, { ...r, x: r.x + w + gap, w: r.w - gap - w }, path + 'b') }
    else { const h = Math.round((r.h - gap) * x.k); bars.push({ path, d: 'c', at: { x: r.x, y: r.y + h, w: r.w, h: gap }, box: r }); go(x.a, { ...r, h }, path + 'a'); go(x.b, { ...r, y: r.y + h + gap, h: r.h - gap - h }, path + 'b') }
  }
  if (n) go(n, box, ''); return { panes, bars }
}
export const ratio = (n: Node, path: string, k: number): Node => (leaf(n) ? n : path ? { ...n, [path[0]!]: ratio(path[0] === 'a' ? n.a : n.b, path.slice(1), k) } : { ...n, k: Math.min(0.88, Math.max(0.12, k)) })
/** How many panes stand beside each other (r) or above each other (c): a divider leaves room for all of them. */
export const span = (n: Node, d: 'r' | 'c'): number => (leaf(n) ? 1 : n.d === d ? span(n.a, d) + span(n.b, d) : Math.max(span(n.a, d), span(n.b, d)))
export const at = (n: Node, path: string): Node => (leaf(n) || !path ? n : at(path[0] === 'a' ? n.a : n.b, path.slice(1)))
export const MIN = { r: 230, c: 120 }
/** A share for the first side that leaves every pane on both sides usable. */
export function room(n: Node, path: string, k: number, size: number): number { const x = at(n, path); if (leaf(x) || size <= 0) return k; const a = (span(x.a, x.d) * MIN[x.d]) / size, b = 1 - (span(x.b, x.d) * MIN[x.d]) / size; return a < b ? Math.min(b, Math.max(a, k)) : 0.5 }
/** Evens the panes out when one has become too small to work in. */
export function roomy(n: Node | null, w: number, h: number, most = 0): Node | null { if (!n || w <= 0 || h <= 0) return n; const l = [...place(n, { x: 0, y: 0, w, h }, 6).panes.values()]; return l.length > 1 && l.some((r) => r.w < MIN.r || r.h < MIN.c) ? grid(ids(n), w, h, most) : n }
/** Reads a saved layout; anything that is not one gives nothing. */
export function read(s: string): Node | null { const ok = (n: unknown, d = 0): n is Node => { const x = n as Partial<Split & Leaf>; return !!x && typeof x === 'object' && d < 12 && (typeof x.id === 'string' || ((x.d === 'r' || x.d === 'c') && typeof x.k === 'number' && ok(x.a, d + 1) && ok(x.b, d + 1))) }; try { const n: unknown = JSON.parse(s); return ok(n) ? n : null } catch { return null } }
