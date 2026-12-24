// What runs on this computer. Cortex adapts to it: on a machine without Hivemind the Terminals and Works screens are hidden
// (they have nothing to run), while everything that only reads — pull requests, reviews, tickets, the team, your day — stays.
// The bridge answers /api/caps. Until it does we trust the last answer (kept in this browser) so a machine without a tool
// does not flash its screens on every launch; a brand-new machine starts optimistic and corrects itself a moment later.

export type Cap = 'node' | 'git' | 'claude' | 'hive' | 'deskdive'
export type Caps = Record<Cap, boolean>
const ALL: Caps = { node: true, git: true, claude: true, hive: true, deskdive: true }
const KEY = 'cortex.caps'

const read = (): Caps => { try { return { ...ALL, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...ALL } } }
let current: Caps = read()
const listeners = new Set<(c: Caps) => void>()

export const caps = (): Caps => current
export const hasCap = (c: Cap): boolean => current[c] !== false
/** Run now with the caps we have, and again whenever a fresh answer changes them. Returns an unsubscribe. */
export function onCaps(f: (c: Caps) => void): () => void { listeners.add(f); f(current); return () => { listeners.delete(f) } }

export async function loadCaps(): Promise<Caps> {
  try {
    const r = await fetch('/api/caps', { cache: 'no-store' })
    if (r.ok) {
      const j = (await r.json()) as Partial<Caps>, next = { ...ALL, ...j }
      const changed = (Object.keys(ALL) as Cap[]).some((k) => next[k] !== current[k])
      current = next
      try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* private window */ }
      if (changed) listeners.forEach((f) => f(current))
    }
  } catch { /* keep what we had: the bridge is briefly unreachable */ }
  return current
}

/** One line on what is limited here, or '' when everything is present. For Setup and empty states. */
export function capsNote(c: Caps = current): string {
  const off: string[] = []
  if (!c.hive) off.push('Terminals and Works are hidden (Hivemind is not installed)')
  if (!c.claude) off.push('Ask cannot answer with AI (Claude Code is not installed)')
  return off.join('. ')
}
