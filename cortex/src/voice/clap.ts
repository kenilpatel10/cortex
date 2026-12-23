/**
 * Two claps in a row. A clap is a very short, sharp, broadband burst: it jumps far above the room's level and is gone within a tenth of a second.
 * Speech and music last longer, taps on a desk are duller. Asking for two, close together and with quiet around them, keeps false starts down.
 */
export class ClapDetector {
  private bg = 0.004; private t = 0; private cand: { t: number; peak: number } | null = null; private claps: number[] = []; private loud = 0; private block = 0
  constructor(private sr: number) {}
  /** Feed audio in blocks of about 5-12 ms. Returns true when the second clap has been followed by quiet. */
  push(x: Float32Array): boolean {
    let sum = 0, peak = 0, zc = 0, side = 0, first = -1; for (let i = 0; i < x.length; i++) { const v = x[i]!; sum += v * v; const a = Math.abs(v); if (a > peak) peak = a }
    for (let i = 0; i < x.length; i++) { const v = x[i]!; if (Math.abs(v) < peak * 0.12) continue; if (first < 0) first = i; const s = v > 0 ? 1 : -1; if (side && s !== side) zc++; side = s } // how often the loud part swings: high for a clap, low for a thud
    const rms = Math.sqrt(sum / x.length), dt = x.length / this.sr, rate = zc / Math.max(64, x.length - Math.max(0, first)); this.t += dt; const now = this.t
    const hot = peak > Math.max(0.12, this.bg * 9)
    if (this.cand) {
      if (peak < this.cand.peak * 0.3) { if (now - this.cand.t < 0.11) this.claps.push(this.cand.t); else this.claps = []; this.cand = null; this.block = now + 0.05 }
      else if (now - this.cand.t > 0.13) { this.cand = null; this.claps = []; this.loud = now } // lasted too long: a voice or music
      else if (peak > this.cand.peak) this.cand.peak = peak
    } else if (hot && now > this.block && now - this.loud > 0.3) { if (rate > 0.06) this.cand = { t: now, peak }; else { this.claps = []; this.loud = now } } else if (hot) this.loud = now
    if (!hot) this.bg += (rms - this.bg) * Math.min(1, dt * 1.5)
    const c = this.claps; if (c.length > 2) { this.claps = []; return false } // applause
    if (c.length === 2) { const g = c[1]! - c[0]!; if (g < 0.12 || g > 0.75) { this.claps = [c[1]!]; return false } if (now - c[1]! > 0.45) { this.claps = []; return !this.cand } }
    else if (c.length === 1 && now - c[0]! > 0.8) this.claps = []
    return false
  }
}
