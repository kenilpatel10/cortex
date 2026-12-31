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
/** An even grid, no more than three across. */
export function grid(l: string[], w = 1600, h = 900): Node | null {
  if (!l.length) return null; const n = l.length, cols = n === 1 ? 1 : n <= 4 ? (w / h < 1.05 && n === 2 ? 1 : 2) : 3, rows: Node[] = []; for (let i = 0; i < n; i += cols) rows.push(row(l.slice(i, i + cols).map((id) => ({ id })), 'r')); return row(rows, 'c')
}
export const main = (l: string[]): Node | null => (l.length < 2 ? grid(l) : { d: 'r', k: 0.62, a: { id: l[0]! }, b: row(l.slice(1).map((id) => ({ id })), 'c') })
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
export function roomy(n: Node | null, w: number, h: number): Node | null { if (!n || w <= 0 || h <= 0) return n; const l = [...place(n, { x: 0, y: 0, w, h }, 6).panes.values()]; return l.length > 1 && l.some((r) => r.w < MIN.r || r.h < MIN.c) ? grid(ids(n), w, h) : n }
/** Reads a saved layout; anything that is not one gives nothing. */
export function read(s: string): Node | null { const ok = (n: unknown, d = 0): n is Node => { const x = n as Partial<Split & Leaf>; return !!x && typeof x === 'object' && d < 12 && (typeof x.id === 'string' || ((x.d === 'r' || x.d === 'c') && typeof x.k === 'number' && ok(x.a, d + 1) && ok(x.b, d + 1))) }; try { const n: unknown = JSON.parse(s); return ok(n) ? n : null } catch { return null } }
