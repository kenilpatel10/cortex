import type { Mark } from './map'

/** A small robot for every session: its colour, head and antenna come from the session's id, so it always looks the same. What it does is what the session does: it runs, waves, jumps, stands or sleeps (the moves are in deck.css). */
const SUIT = ['#6ea8ff', '#b892ff', '#4fd6c4', '#ff9ac1', '#ffb067', '#9fd86b', '#7fb8d8', '#e7c65a']
export const look = (id: string): { suit: string; head: number; top: number } => { let n = 2166136261; for (let i = 0; i < id.length; i++) n = Math.imul(n ^ id.charCodeAt(i), 16777619) >>> 0; n = (n ^ (n >>> 15)) >>> 0; return { suit: SUIT[n % SUIT.length]!, head: (n >>> 5) % 3, top: (n >>> 9) % 3 } }
/** How far up or down it stands on the stage, so a row of them is not a ruler. */
export const rise = (id: string): number => { const l = look(id); return ((l.head * 3 + l.top + SUIT.indexOf(l.suit)) % 5) * 9 - 18 }
const HEAD = ['<rect class="s" x="16" y="9" width="32" height="23" rx="10"/>', '<rect class="s" x="16" y="10" width="32" height="22" rx="6"/>', '<path class="s" d="M18 32a4 4 0 0 1-3-4C15 16 22 8 32 8s17 8 17 20a4 4 0 0 1-3 4z"/>']
const TOP = ['<path class="l" d="M32 9V4"/><circle class="s" cx="32" cy="3.4" r="2.6"/>', '<path class="l" d="M25 10l-3-6M39 10l3-6"/><circle class="s" cx="22" cy="3.6" r="2"/><circle class="s" cx="42" cy="3.6" r="2"/>', '<path class="l" d="M27 5h10M32 9V5"/>']
const EYES: Record<string, string> = {
  on: '<g class="eyes"><rect x="28" y="17.5" width="4" height="6.5" rx="2"/><rect x="38" y="17.5" width="4" height="6.5" rx="2"/></g>', wide: '<g class="eyes"><circle cx="27" cy="20.6" r="3"/><circle cx="37" cy="20.6" r="3"/></g>',
  glad: '<path class="e" d="M24 22.4q2.8-4.4 5.6 0M34.4 22.4q2.8-4.4 5.6 0"/>', shut: '<path class="e" d="M24 20.8q2.8 2.6 5.6 0M34.4 20.8q2.8 2.6 5.6 0"/>', out: '<path class="e" d="M25 18.6l4 4m0-4l-4 4M35 18.6l4 4m0-4l-4 4"/>', calm: '<g class="eyes"><rect x="25" y="18" width="3.6" height="5" rx="1.8"/><rect x="35.4" y="18" width="3.6" height="5" rx="1.8"/></g>', shell: '<path class="e" d="M24.5 17.8l3.2 3-3.2 3M31.5 24h6"/>',
}
const limb = (c: string, x: number, y: number, low: number) => `<g class="${c}"><path class="l" d="M${x} ${y}v${low}"/><g class="lo"><path class="l" d="M${x} ${y + low}v${low - 0.5}"/>${c.startsWith('leg') ? `<path class="l" d="M${x} ${y + low * 2 - 0.5}h3.4"/>` : ''}</g></g>`
const draw = (m: Mark, head: number, top: number) => {
  // it runs to the right, seen from the side; otherwise it stands and looks at you
  const run = m === 'work', [la, lb, aa, ab] = run ? [31, 33, 27, 36] : [28, 37, 22.5, 42.5], eyes = EYES[{ need: 'wide', work: 'on', fresh: 'glad', limit: 'out', sleep: 'shut', shell: 'shell', done: 'calm', idle: 'calm' }[m]]!
  return `<ellipse class="sh" cx="32" cy="60.5" rx="13" ry="2"/><g class="all">${limb('leg b', lb!, 47, 6)}${limb('arm b', ab!, 36, 5.5)}<g class="up"><rect class="s" x="24" y="33" width="17" height="16" rx="6"/><rect class="p" x="29" y="38" width="7" height="4.6" rx="2"/>${TOP[top]}${HEAD[head]}<rect class="v" x="${run ? 22 : 20.5}" y="14" width="23" height="13.4" rx="6"/>${eyes}</g>${limb('leg a', la!, 47, 6)}${limb('arm a', aa!, 36, 5.5)}</g>`
}
/** Its helpers: small ones running along, at most four. */
export const crew = (id: string, n: number): string => (n ? `<span class="kids bot work" title="${n} helper${n === 1 ? '' : 's'}">${Array.from({ length: Math.min(4, n) }, (_, i) => { const l = look(id + ':' + i); return `<svg viewBox="-4 0 70 64" style="--suit:${SUIT[(SUIT.indexOf(look(id).suit) + i + 1) % SUIT.length]}" aria-hidden="true">${draw('work', l.head, l.top)}</svg>` }).join('')}</span>` : '')
export function bot(id: string, m: Mark): string {
  const { suit, head, top } = look(id)
  const more = m === 'work' ? '<path class="wind" d="M1 25h9M-3 36h11M3 47h7"/>' : m === 'need' ? '<g class="say"><circle cx="54" cy="11" r="8"/><path d="M54 6.8v5M54 14.9v.1"/></g>' : m === 'fresh' ? '<g class="say"><circle cx="54" cy="11" r="8"/><path d="M50.4 11.2l2.6 2.5 4.6-5"/></g><path class="pop" d="M8 14l-4-4M4 26H0M60 30h4M12 5l-1-4"/>' : m === 'sleep' ? '<g class="zz"><path d="M50 14h5l-5 6h5"/><path d="M57 5h4l-4 5h4"/></g>' : ''
  return `<span class="bot ${m}" style="--suit:${suit};--d:-${(SUIT.indexOf(suit) * 0.7 + head * 1.3 + top * 0.4).toFixed(1)}s"><svg viewBox="-4 0 70 64" aria-hidden="true">${draw(m, head, top)}${more}</svg></span>`
}
