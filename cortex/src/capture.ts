import { addNote, addReminder, parseRemind } from './core/memory'

/** The small capture window: saves into the same storage as Cortex itself, so it shows up there at once. */
type K = 'note' | 'idea' | 'remind'
const f = document.querySelector('form')!, t = f.querySelector('textarea')!, p = f.querySelector('p')!; let chosen: K | null = null
const kind = (): K => chosen ?? (/^remind\b/i.test(t.value) && parseRemind(t.value) ? 'remind' : /^idea\b/i.test(t.value) ? 'idea' : 'note')
const draw = () => {
  const k = kind(), r = k === 'remind' ? parseRemind(t.value) : null; f.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)))
  p.textContent = k !== 'remind' || !t.value.trim() ? 'Enter saves · Shift+Enter new line · Esc closes' : r ? `I will remind you ${new Date(r.at).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: ${r.t}` : 'Add a time, for example “in 30 minutes”, “at 4pm” or “tomorrow at 10”.'
}
const save = () => {
  const v = t.value.trim(); if (!v) return; const k = kind()
  if (k === 'remind') { const r = parseRemind(v); if (!r) return draw(); addReminder(r) } else addNote(k === 'idea' ? v.replace(/^idea\s*[:,-]?\s*/i, '') : v, k === 'idea')
  t.value = ''; chosen = null; p.textContent = 'Saved in Cortex.'; setTimeout(() => close(), 700)
}
f.addEventListener('submit', (e) => { e.preventDefault(); save() })
f.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]'); if (b) { chosen = b.dataset.k as K; draw(); t.focus() } })
t.addEventListener('input', draw)
addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && !e.shiftKey && e.target === t) { e.preventDefault(); save() } })
draw()
