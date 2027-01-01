import { h } from './dom'
import { li } from './lucide'

/** Keyboard: go to any screen with "g" then a letter, the places with 1–4, and "?" for the cheat sheet. Keys never fire while you are typing. */
export const GO: [string, string, string][] = [['h', 'brain', 'Home'], ['t', 'triage', 'Tickets'], ['d', 'day', 'My Day'], ['p', 'people', 'People'], ['y', 'teamday', 'Team Day'], ['o', 'office', 'Office'], ['a', 'terminals', 'Agents (Claude sessions)']]
const SHEET: [string, [string, string][]][] = [
  ['Go to', [['G then H', 'Home'], ['G then T', 'Tickets'], ['G then B', 'Board'], ['G then D', 'My Day'], ['G then P', 'People'], ['G then Y', 'Team Day'], ['G then O', 'Office'], ['G then A', 'Agents'], ['1 – 8', 'Screens, left to right'], ['[  ]', 'Previous / next screen']]],
  ['Anywhere', [[/Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K', 'Search everything'], ['J or /', 'Ask the assistant'], ['B', 'Morning brief'], ['L', 'Log what I just did'], ['N', 'Notifications'], ['R', 'Refresh the data'], ['Esc', 'Close whatever is open'], [',', 'Settings'], ['Space or right-click', 'The round menu, at the pointer'], ['?', 'This sheet']]],
  ...(/Mac/.test(navigator.platform) ? [['From any app', [['⌥ Space', 'Ask Cortex'], ['⌥ ⇧ Space', 'Talk to Cortex'], ['⌥ L', 'Log work'], ['⌥ R', 'Set a reminder'], ['⌥ N', 'Write a note'], ['⌥ I', 'Keep an idea'], ['⌥ ⇧ T', 'Terminals']]] as [string, [string, string][]]] : []),
  ['Terminals', [['⌘ T', 'New agent'], ['⌘ ⇧ T', 'New shell in this project'], ['⌘ D', 'Open another beside this one'], ['⌘ ⇧ D', 'Open another below'], ['⌘ J', 'Go to a session'], ['⌘ ⏎', 'Enlarge this pane, and back'], ['⌘ ⇧ ⏎', 'Only this pane'], ['⌘ G', 'The map of projects and terminals'], ['⌘ L', 'Every layout at a glance'], ['⌘ 1 – 9', 'Go to a pane'], ['⌘ I', 'Terminal or conversation'], ['⌘ B', 'Changes, files and search'], ['⌘ F', 'Find in the terminal'], ['⇧ ⏎', 'New line in a message']]],
  ['Tickets', [['↑ ↓', 'Previous / next ticket'], ['O', 'Open the ticket in TFS']]],
]
/** Keys the screen you are on uses for itself (J and K in Terminals). While it holds them, the app-wide meaning of the same key stays quiet. */
const taken = new Map<string, number>()
let armed = 0
export function reserveKeys(keys: string[]): () => void { for (const k of keys) taken.set(k, (taken.get(k) ?? 0) + 1); return () => { for (const k of keys) { const n = (taken.get(k) ?? 1) - 1; if (n > 0) taken.set(k, n); else taken.delete(k) } } }
/** True when this key press already means something else: the second key of "G then a letter", or a key the open screen reserved. */
export const keyTaken = (e: KeyboardEvent): boolean => !!armed || taken.has(e.key.toLowerCase())
const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement; return /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable }

export function mountKeys(app: HTMLElement, go: (view: string) => void, order: () => string[], current: () => string): void {
  const back = h('div', 'hback'); back.hidden = true
  back.innerHTML = `<div class="hsheet" role="dialog" aria-label="Keyboard shortcuts"><header><b>Keyboard shortcuts</b><button data-x aria-label="Close">${li('x', 16)}</button></header><div class="hcols">${SHEET.map(([t, rows]) => `<section><h4>${t}</h4>${rows.map(([k, d]) => `<div><kbd>${k}</kbd><span>${d}</span></div>`).join('')}</section>`).join('')}</div></div>`
  app.appendChild(back)
  back.addEventListener('click', (e) => { if (e.target === back || (e.target as HTMLElement).closest('[data-x]')) back.hidden = true })
  const hint = h('div', 'ghint glass', ''); hint.hidden = true; app.appendChild(hint)
  const disarm = () => { armed = 0; hint.hidden = true }
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e)) return
    if (e.key === 'Escape') { if (!back.hidden) { back.hidden = true; e.stopPropagation() } disarm(); return }
    if (armed) { const k = e.key.toLowerCase(), hit = GO.find((g) => g[0] === k); disarm(); e.stopImmediatePropagation(); if (hit) { e.preventDefault(); go(hit[1]) } return }
    if (e.key === 'g' || e.key === 'G') { armed = window.setTimeout(disarm, 1500); hint.innerHTML = `<b>Go to</b> ${GO.map(([k, , n]) => `<span><kbd>${k.toUpperCase()}</kbd>${n.split(' ')[0]}</span>`).join('')}`; hint.hidden = false; return }
    if (e.key === '?') { e.preventDefault(); back.hidden = !back.hidden; return }
    if (taken.has(e.key.toLowerCase())) return
    if (e.key === 'n' || e.key === 'N') { document.querySelector<HTMLElement>('[data-bell]')?.click(); return }
    if (e.key === 'r' || e.key === 'R') { (window as unknown as { cortex?: { refresh?: () => void } }).cortex?.refresh?.(); return }
    if ((e.key === '[' || e.key === ']') && current() !== 'terminals') { const o = order(), i = o.indexOf(current()); if (i >= 0 && o.length > 1) go(o[(i + (e.key === ']' ? 1 : -1) + o.length) % o.length]!) }
  })
}
