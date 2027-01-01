import { water } from '../core/water'
import { li } from './lucide'

/** The day's water as a row of drops, one for each glass of the goal. Glasses past the goal are in the number beside it, not in the row. */
export const dropsHtml = (size = 18): string => {
  const w = water(); return `<span class="wdr${w.n >= w.goal ? ' full' : ''}" aria-hidden="true">${Array.from({ length: w.goal }, (_, i) => `<i${i < w.n ? ` class="on${i === w.n - 1 ? ' new' : ''}"` : ''}>${li('drop', size)}</i>`).join('')}</span>`
}
