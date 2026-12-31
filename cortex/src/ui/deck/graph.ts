/** Where everything stands on the Map: Cortex in the middle, projects to its left and right, each with its terminals in a column beside it. Plain data in, plain data out; nothing ever lies over anything else. */
export interface Pt { x: number; y: number }
export interface At extends Pt { w: number; h: number }
export type Item = { k: string; big: boolean }
export interface Group { k: string; l: Item[] }
export const SIZE = { hub: { w: 190, h: 190 }, g: { w: 216, h: 62 }, big: { w: 316, h: 96 }, row: { w: 272, h: 34 } }
const PX = 320, CX = PX + SIZE.g.w / 2 + 72, GAP = 11, BETWEEN = 38
const size = (i: Item) => (i.big ? SIZE.big : SIZE.row), tall = (g: Group) => Math.max(SIZE.g.h, g.l.reduce((a, i) => a + size(i).h + GAP, -GAP))
/** `moved`: the projects you dragged, by their own place. Their terminals come along. `one`: everything on the right of the middle, for a narrow space. */
export function layout(groups: Group[], moved: Record<string, Pt> = {}, one = false): Map<string, At> {
  const at = new Map<string, At>([['hub', { x: 0, y: 0, ...SIZE.hub }]]), side: Record<1 | -1, { g: Group; y: number; x: number }[]> = { 1: [], [-1]: [] }, sum = { 1: 0, [-1]: 0 }
  // the tallest first, always to the emptier side; then each side in the order of the names
  for (const g of [...groups].filter((x) => !moved[x.k]).sort((a, b) => tall(b) - tall(a) || (a.k < b.k ? -1 : 1))) { const s = one || sum[1] <= sum[-1] ? 1 : -1; side[s].push({ g, x: s * PX, y: 0 }); sum[s] += tall(g) + BETWEEN }
  for (const s of [1, -1] as const) { side[s].sort((a, b) => (a.g.k < b.g.k ? -1 : 1)); let y = -(sum[s] - BETWEEN) / 2; for (const p of side[s]) { p.y = y + tall(p.g) / 2; y += tall(p.g) + BETWEEN } }
  for (const g of groups) { const m = moved[g.k]; if (m) side[m.x < 0 ? -1 : 1].push({ g, x: m.x, y: m.y }) }
  const done: { l: number; r: number; t: number; b: number }[] = [{ l: -95, r: 95, t: -95, b: 95 }]
  for (const s of [1, -1] as const) for (const p of side[s].sort((a, b) => a.y - b.y || (a.g.k < b.g.k ? -1 : 1))) {
    const h = tall(p.g), inner = p.x - (s * SIZE.g.w) / 2, outer = p.x + s * (CX - PX + (p.g.l.some((i) => i.big) ? SIZE.big.w : SIZE.row.w)), l = Math.min(inner, outer), r = Math.max(inner, outer)
    for (let again = true; again;) { again = false; for (const d of done) if (l < d.r + 14 && r > d.l - 14 && p.y - h / 2 < d.b + 14 && p.y + h / 2 > d.t - 14) { p.y = d.b + 15 + h / 2; again = true } }
    done.push({ l, r, t: p.y - h / 2, b: p.y + h / 2 }); at.set(p.g.k, { x: p.x, y: p.y, ...SIZE.g }); let y = p.y - p.g.l.reduce((a, i) => a + size(i).h + GAP, -GAP) / 2
    for (const i of p.g.l) { const z = size(i); at.set(i.k, { x: p.x + s * (CX - PX + z.w / 2), y: y + z.h / 2, ...z }); y += z.h + GAP }
  }
  return at
}
export const bounds = (at: Map<string, At>, keys = [...at.keys()]) => { const b = keys.flatMap((k) => at.get(k) ?? []); return { l: Math.min(...b.map((x) => x.x - x.w / 2)), t: Math.min(...b.map((x) => x.y - x.h / 2)), r: Math.max(...b.map((x) => x.x + x.w / 2)), b: Math.max(...b.map((x) => x.y + x.h / 2)) } }
