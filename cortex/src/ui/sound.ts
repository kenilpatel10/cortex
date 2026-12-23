/** Tiny synthesised sounds (no files). Audio only starts after a click or key, as browsers require; one switch mutes it and is remembered. */
const KEY = 'cortex.sound'
let ctx: AudioContext | null = null, on = (() => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } })()
const ls = new Set<() => void>()
export const soundOn = () => on
export const onSound = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
export function setSound(v: boolean) { on = v; try { localStorage.setItem(KEY, v ? 'on' : 'off') } catch { /* private mode */ } ls.forEach((f) => f()); if (v) void ping(0.5, 0) }
const wake = () => { try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume() } catch { ctx = null } }
addEventListener('pointerdown', wake, { once: false, passive: true }); addEventListener('keydown', wake, { passive: true })

/** A soft two-note chime. `tone` 0..1 varies the pitch per person; `pan` -1..1 places it where they sit. Returns false if it could not play. */
export async function ping(tone = 0.5, pan = 0): Promise<boolean> {
  if (!on || !ctx || ctx.state !== 'running') return false
  const t0 = ctx.currentTime + 0.01, base = 660 * Math.pow(2, (Math.round(tone * 4) - 2) / 12), out = ctx.createGain(), p = ctx.createStereoPanner()
  p.pan.value = Math.max(-1, Math.min(1, pan)); out.gain.value = 0.9; out.connect(p).connect(ctx.destination)
  ;[[base, 0], [base * 1.5, 0.11]].forEach(([f, d]) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain(); o.type = 'sine'; o.frequency.value = f!
    g.gain.setValueAtTime(0, t0 + d!); g.gain.linearRampToValueAtTime(0.07, t0 + d! + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d! + 0.55)
    o.connect(g).connect(out); o.start(t0 + d!); o.stop(t0 + d! + 0.6)
  })
  return true
}
