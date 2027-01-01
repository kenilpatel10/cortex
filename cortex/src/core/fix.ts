/** What you type in Ask is corrected while you type (bridge/fix.mjs): each pause sends the draft, so the corrected sentence is mostly ready when you press Enter. Enter never waits longer than MAX; then it goes as typed. */
export interface FixAsk { text?: string; draft?: boolean; warm?: boolean; /** nobody waits for it: it may take its time */ late?: boolean; recent?: string }
const PAUSE = 300, MAX = 1500
/** One word alone, and a command that takes no sentence, go at once. The bridge has the full rule (`part`). */
export const fixable = (t: string): boolean => t.length >= 4 && t.length <= 2000 && /\S\s+\S/.test(t) && (!t.startsWith('/') || /^\/(?:ask|work|do|plan|log|note|idea|remind|msg)\s+\S/i.test(t))
/** `send` asks the bridge; `on` says whether there is a Claude here; `recent` is the last answer, to work out which word was meant. */
export function watchFix(el: HTMLInputElement, send: (b: FixAsk) => Promise<{ ok?: boolean; text?: string }>, on: () => boolean, recent: () => string = () => ''): { warm: () => void; take: (text: string, late?: (fixed: string) => void, max?: number) => Promise<string> } {
  let t = 0, taking = false, warmed = 0
  const quiet = (b: FixAsk) => send(b).catch(() => ({ ok: false }) as { ok?: boolean; text?: string })
  const warm = () => { if (on() && Date.now() - warmed > 60000) { warmed = Date.now(); void quiet({ warm: true }) } }
  el.addEventListener('input', () => { warm(); clearTimeout(t); t = window.setTimeout(() => { const text = el.value.trim(); if (!taking && on() && fixable(text)) void quiet({ text, draft: true, recent: recent().slice(-400) }) }, PAUSE) })
  return {
    warm,
    /** The finished sentence, corrected. What you typed stays in the box until then. `late` gets a correction that came after `max`. */
    take: async (raw, late, max = MAX) => {
      clearTimeout(t); const text = raw.trim(); if (!on() || !fixable(text)) return text
      taking = true; el.readOnly = true; el.setAttribute('aria-busy', 'true'); let w = 0
      try { const q = quiet({ text, recent: recent().slice(-400) }), r = await Promise.race([q, new Promise<{ late: true; text?: string }>((d) => { w = window.setTimeout(() => d({ late: true }), max) })]); if ('late' in r) void q.then((x) => { const f = x.text?.trim(); if (f && f !== text) late?.(f) }); return r.text?.trim() || text } finally { clearTimeout(w); taking = false; el.readOnly = false; el.removeAttribute('aria-busy') }
    },
  }
}
