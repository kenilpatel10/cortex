/** Colour themes: a base (the dark surfaces) and an accent. They are a few numbers on the page's root; the styles follow them (theme-css.mjs). Kept with the other settings in this browser. */
export interface Base { id: string; name: string; sub: string; /** hue turn, strength and lightness of the dark tones */ sh: number; sc: number; sl: number }
export interface Accent { id: string; name: string; ah: number; ac: number }
export const BASES: Base[] = [
  { id: 'midnight', name: 'Midnight', sub: 'Deep blue', sh: 0, sc: 1, sl: 1 },
  { id: 'black', name: 'Black', sub: 'Darkest', sh: 0, sc: 0.35, sl: 0.62 },
  { id: 'graphite', name: 'Graphite', sub: 'Neutral grey', sh: 0, sc: 0.12, sl: 1.12 },
  { id: 'nebula', name: 'Nebula', sub: 'Violet night', sh: 38, sc: 1.25, sl: 1.06 },
  { id: 'ocean', name: 'Ocean', sub: 'Deep teal', sh: -58, sc: 0.95, sl: 1.06 },
  { id: 'ember', name: 'Ember', sub: 'Warm brown', sh: 150, sc: 0.62, sl: 1.08 },
]
// no green, amber or red: those three say "finished", "needs you" and "failed"
export const ACCENTS: Accent[] = [
  { id: 'blue', name: 'Blue', ah: 0, ac: 1 }, { id: 'indigo', name: 'Indigo', ah: 22, ac: 1.1 }, { id: 'violet', name: 'Violet', ah: 46, ac: 1.1 }, { id: 'pink', name: 'Pink', ah: 92, ac: 1.1 }, { id: 'cyan', name: 'Cyan', ah: -42, ac: 0.85 }, { id: 'silver', name: 'Silver', ah: 0, ac: 0.12 },
]
type T = { theme?: string; tint?: string }
export const baseOf = (s: T): Base => BASES.find((b) => b.id === s.theme) ?? BASES[0]!
export const accentOf = (s: T): Accent => ACCENTS.find((a) => a.id === s.tint) ?? ACCENTS[0]!
export const vars = (b: Base, a: Accent): Record<string, string> => ({ '--th-sh': String(b.sh), '--th-sc': String(b.sc), '--th-sl': String(b.sl), '--th-ah': String(a.ah), '--th-ac': String(a.ac) })
export function applyTheme(s: T, el: HTMLElement = document.documentElement): void { for (const [k, v] of Object.entries(vars(baseOf(s), accentOf(s)))) el.style.setProperty(k, v); if (el === document.documentElement) dispatchEvent(new CustomEvent('cortex:theme')) }
/** For a page of its own (the ask bar at the notch): what is chosen now, and again whenever it changes in the main window. */
export function followTheme(): void {
  const read = () => { try { applyTheme(JSON.parse(localStorage.getItem('cortex.settings.v1') || '{}') as T) } catch { /* the usual colours */ } }
  read(); addEventListener('storage', (e) => { if (e.key === 'cortex.settings.v1') read() })
}
/** A colour of the page as plain #rrggbb, for what draws by itself (the terminal). */
export function plain(css: string): string { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true })!; const e = document.createElement('i'); e.style.cssText = `position:absolute;color:${css}`; document.body.append(e); g.fillStyle = getComputedStyle(e).color; e.remove(); g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return '#' + [d[0]!, d[1]!, d[2]!].map((n) => n.toString(16).padStart(2, '0')).join('') }
