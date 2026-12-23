import { liveScreen, onScreen, screenDo, screenState } from '../core/screen'
import { mic, transcribe, why } from './voice'

/** The ears of live control. While it is on, the microphone stays open, each thing you say is cut out at the pauses, turned into text on this computer, and handed to the bridge, which decides if it was a request. */
let close: (() => void) | null = null, opening = false, mine = false
const shell = () => !!(window as unknown as { cortexDesktop?: unknown }).cortexDesktop
const say = (b: object) => void screenDo(b)
const END = 0.7, PRE = 0.4, MAX = 18
function hear(): (b: Float32Array, sr: number) => void {
  let pre: Float32Array[] = [], seg: Float32Array[] | null = null, spoke = 0, quiet = 0, len = 0, loud = 0, bg = 0.006
  return (b, sr) => {
    let s = 0; for (const v of b) s += v * v; const r = Math.sqrt(s / b.length), d = b.length / sr, talk = r > Math.max(0.01, bg * 2.8)
    if (!talk) bg += (r - bg) * (seg ? 0.01 : 0.05)
    if (!seg) { pre.push(b); while (pre.length * d > PRE) pre.shift(); loud = talk ? loud + d : 0; if (loud < 0.09) return; seg = pre; pre = []; spoke = loud; quiet = 0; len = seg.length * d; loud = 0; say({ do: 'ear', ear: 'hear' }); return }
    seg.push(b); len += d; if (talk) { spoke += d; quiet = 0 } else quiet += d; if (quiet < END && len < MAX) return
    const parts = seg, ok = spoke > 0.22; seg = null; if (len >= MAX) bg = Math.max(bg, r * 0.6) // steady noise, not speech
    if (!ok) { say({ do: 'ear', ear: 'on' }); return }
    const a = new Float32Array(parts.reduce((n, c) => n + c.length, 0)); let i = 0; for (const c of parts) { a.set(c, i); i += c.length }
    say({ do: 'ear', ear: 'text' }); void transcribe(a).then((t) => { if (!screenState()?.live) return; if (t.error) say({ do: 'ear', ear: 'off', why: 'The speech engine did not start.' }); else say({ do: 'say', text: t.text ?? '' }) })
  }
}
async function sync(): Promise<void> {
  const l = screenState()?.live, want = !!l && !l.mute && (shell() || mine); if (!l) mine = false
  if (!want) { close?.(); close = null; return } if (close || opening) return
  opening = true // the speech model loads first, so "Listening" is only shown when it can hear you
  try { const m = await transcribe(); if (m.error) throw new Error(m.error); const f = await mic(16000, hear()); close = f; say({ do: 'ear', ear: 'on' }) } catch (e) { say({ do: 'ear', ear: 'off', why: why(e) }) } finally { opening = false }
  const n = screenState()?.live; if (close && (!n || n.mute)) void sync()
}
/** Start or end live control. The shortcut Ctrl+Alt+S does the same. */
export async function toggleLive(on = !screenState()?.live): Promise<string> { mine = on; const w = await liveScreen(on); if (!w) void sync(); return w }
export function mountEar(): void { onScreen(() => void sync()) }
