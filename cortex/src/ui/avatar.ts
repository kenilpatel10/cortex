import { esc } from './dom'

/**
 * One avatar everywhere. A real photo is used when the bridge has one (~/.cortex/avatars/<first-last>.jpg);
 * otherwise a quiet generated face: initials on a soft two-tone gradient that is the same for the same person every time.
 * Presence is a small ring/dot, never a colour fill, so the avatar stays calm.
 */
export type Pres = 'online' | 'busy' | 'away' | 'leave'
export const hue = (s: string) => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) % 360; return x }
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase() || '?'
export function avatar(name: string, size = 36, pres?: Pres): string {
  const a = hue(name), b = (a + 48) % 360
  return `<span class="avt${pres ? ' p-' + pres : ''}" style="--s:${size}px;--ava:hsl(${a} 52% 46%);--avb:hsl(${b} 58% 32%)" aria-hidden="true"><i>${esc(initials(name))}</i><img src="/api/avatar?name=${encodeURIComponent(name)}" alt="" loading="lazy" decoding="async"></span>`
}
// A missing photo (404) simply removes the img, leaving the generated face.
document.addEventListener('error', (e) => { const t = e.target as HTMLElement; if (t?.tagName === 'IMG' && t.parentElement?.classList.contains('avt')) t.remove() }, true)
