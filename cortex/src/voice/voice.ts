import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { screenState, startScreen } from '../core/screen'
import { mountEar, toggleLive } from './ear'
import { desktop } from '../core/notify'
import { ping } from '../ui/sound'
import { ClapDetector } from './clap'

/** Talk to Cortex. The microphone is open only while you talk (or all the time if you turn on "clap twice"). Audio stays in memory and is dropped after it is turned into text. */
let worker: Worker | null = null, seq = 0, idle = 0; const wait = new Map<number, (r: { text?: string; error?: string }) => void>()
// The speech engine takes some 850 MB for as long as it is there, and one second to load. So it comes when you start to talk, and goes again when nobody has talked for a while
const REST = 180000, rest = () => { clearTimeout(idle); idle = window.setTimeout(() => { if (wait.size) return rest(); worker?.terminate(); worker = null }, REST) }
const call = (audio?: Float32Array) => new Promise<{ text?: string; error?: string }>((res) => {
  if (!worker) { worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); worker.onmessage = (e) => { wait.get(e.data.id)?.(e.data); wait.delete(e.data.id); rest() }; worker.onerror = (e) => { wait.forEach((f) => f({ error: e.message || 'The speech engine did not start.' })); wait.clear(); worker?.terminate(); worker = null } }
  const id = ++seq; wait.set(id, res); rest(); worker.postMessage({ id, audio }, audio ? [audio.buffer] : [])
  // an engine that never answers must not leave "Working out what you said" on the screen for ever: give up, and start a fresh engine next time
  if (audio) setTimeout(() => { if (!wait.has(id)) return; worker?.terminate(); worker = null; wait.forEach((f) => f({ error: 'The speech engine did not answer. Try again.' })); wait.clear() }, 40000)
})
export const transcribe = (audio?: Float32Array) => call(audio)

const TAP = 'class T extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(512);this.n=0}process(i){const c=i[0][0];if(c){for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===512){this.port.postMessage(this.b.slice());this.n=0}}}return true}}registerProcessor("cx-tap",T)'
/** Open the microphone and get its sound in small blocks. Returns a function that closes it again. */
export async function mic(rate: number | undefined, on: (b: Float32Array, sr: number) => void): Promise<() => void> {
  const s = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: !!rate, noiseSuppression: !!rate, autoGainControl: !!rate } })
  const ctx = new AudioContext(rate ? { sampleRate: rate } : {}), url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' })), shut = () => { s.getTracks().forEach((t) => t.stop()); void ctx.close().catch(() => {}) }
  try {
    await ctx.audioWorklet.addModule(url); if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    const n = new AudioWorkletNode(ctx, 'cx-tap'); n.port.onmessage = (e) => on(e.data as Float32Array, ctx.sampleRate); ctx.createMediaStreamSource(s).connect(n)
    return () => { n.port.onmessage = null; shut() }
  } catch (e) { shut(); throw e } finally { URL.revokeObjectURL(url) }
}
export const why = (e: unknown) => { const n = (e as DOMException)?.name; return n === 'NotAllowedError' ? (/Mac/.test(navigator.platform) ? 'The microphone is not allowed for Cortex. Open System Settings, Privacy & Security, Microphone, switch Cortex on, then open Cortex again.' : 'The microphone is blocked for Cortex.') : n === 'NotFoundError' ? 'No microphone was found.' : e instanceof DOMException ? 'The microphone could not be opened.' : 'The speech engine did not start.' }

export interface Dictation { stop: () => void; cancel: () => void; done: Promise<{ text?: string; error?: string }> }
/** Record until you stop talking (about 1.4 s of quiet), press stop, or 30 s pass; then turn it into text. */
/** `onPart`: the words so far, while you are still talking, so they can be shown as they come. */
export function dictate(onLevel?: (v: number) => void, onState?: (s: 'listening' | 'thinking') => void, onPart?: (text: string) => void): Dictation {
  let finish = (_: boolean) => {}; void call() // start loading the model while you talk
  const done = new Promise<{ text?: string; error?: string }>((res) => {
    const chunks: Float32Array[] = []; let off: (() => void) | null = null, over = false, spoke = 0, quiet = 0, t = 0, bg = 0.01, part = false, partAt = 0
    const join = () => { const a = new Float32Array(chunks.reduce((n, c) => n + c.length, 0)); let i = 0; for (const c of chunks) { a.set(c, i); i += c.length } return a }
    finish = (keep) => {
      // Cancel still closes it while the words are being worked out
      if (over) { if (!keep) res({ text: '' }); return } over = true; off?.(); if (!keep) return res({ text: '' }); if (spoke < 0.15) return res({ error: 'I did not hear anything.' })
      const a = new Float32Array(chunks.reduce((n, c) => n + c.length, 0)); let i = 0; for (const c of chunks) { a.set(c, i); i += c.length } onState?.('thinking'); void call(a).then(res)
    }
    mic(16000, (b, sr) => {
      if (over) return; chunks.push(b); let s = 0; for (const v of b) s += v * v; const r = Math.sqrt(s / b.length), d = b.length / sr; t += d; onLevel?.(Math.min(1, r * 9))
      const talk = r > Math.max(0.012, bg * 2.6); if (talk) { spoke += d; quiet = 0 } else { quiet += d; bg += (r - bg) * 0.04 }
      // what was said so far is worked out about once a second, one at a time, and shown; the last word is the full pass after you stop
      if (onPart && !part && spoke > 0.5 && t - partAt > 0.9 && t < 24) { part = true; partAt = t; void call(join()).then((r) => { part = false; if (!over && r.text) onPart(r.text) }) }
      if ((spoke > 0.25 && quiet > 1.4) || t > 30 || (!spoke && t > 8)) finish(true)
    }).then((f) => { off = f; if (over) return f(); onState?.('listening'); setTimeout(() => { if (!over && !t) { over = true; f(); res({ error: 'The microphone gave no sound. Check which microphone is chosen in your sound settings.' }) } }, 4000) }, (e) => { over = true; res({ error: why(e) }) })
  })
  return { stop: () => finish(true), cancel: () => finish(false), done }
}

/** What you said, as a command when it clearly is one; otherwise a question for Ask. Anything that would record work only fills the box: you press the button. */
export function route(said: string): { ask: string } | { log: string; mode: 'log' | 'plan' } | { none: true } {
  const s = said.replace(/^\s*(hey |ok |okay )?cortex[,.! ]+/i, '').replace(/[.!\s]+$/, '').trim(), l = s.toLowerCase(); let m: RegExpExecArray | null
  if (!s || /^[[(].*[\])]$/.test(s) || /^(you|thank you|thanks for watching|bye)$/.test(l)) return { none: true } // what the model writes for noise
  if ((m = /^(?:log|i (?:just )?(?:finished|did|completed))\b[:, ]*(.+)$/i.exec(s))) return { log: /^log/i.test(s) ? m[1]! : s, mode: 'log' }
  if ((m = /^(?:add to (?:my )?(?:day|plan)|plan to)\b[:, ]*(.+)$/i.exec(s))) return { log: m[1]!, mode: 'plan' }
  if (/^remind me\b/i.test(s)) return { ask: s.replace(/,/g, '') }
  if ((m = /^(?:set |start )?(?:a |an )?(?:timer (?:for )?)?(\d+)[ -]?(?:minutes?|min)(?: timer)?(?: for (.+))?$/i.exec(s)) && /timer|^\d/.test(l)) return { ask: `/timer ${m[1]} ${m[2] ?? ''}`.trim() }
  if (/^(stop|cancel) (the )?timer$/.test(l)) return { ask: '/timer stop' }
  if (/^(pause|play|resume|stop)( the)?( music| video| song)?$/.test(l)) return { ask: /^(pause|stop)/.test(l) ? '/play pause' : '/play resume' }
  if (/^(next|skip)( the)?( song| video| track)?$/.test(l)) return { ask: '/play next' }
  if (/^(i (just )?)?(drank|had)( a| some| one)?( glass of)? ?(water|one)?$/.test(l)) return { ask: '/water' }
  if ((m = /^(?:search )?youtube (?:for )?(.+)$/i.exec(s) ?? /^(?:play|search) (.+) on youtube$/i.exec(s))) return { ask: '/youtube ' + m[1] }
  if ((m = /^(?:search (?:the web |google )?(?:for )?|google )(.+)$/i.exec(s))) return { ask: '/chrome ' + m[1] }
  if ((m = /^open (?:the )?([\w-]+(?:\.[\w-]+)+)$/i.exec(s))) return { ask: '/chrome ' + m[1] }
  if ((m = /^(?:open|go to|show)(?: the| my)? (home|brain|office|terminals?|people|team|my day|day|triage|board|tickets|brief)(?: (?:screen|page|view))?$/i.exec(l))) return { ask: m[1] === 'brief' ? '/brief' : '/go ' + (m[1]!.startsWith('terminal') ? 'terminals' : m[1]!.replace('my ', '')) }
  if ((m = /^(?:open|show)(?: me)? (?:pr|pull request|ticket)(?: number)? #?([\d ]+)$/i.exec(s))) return { ask: '/open ' + m[1]!.replace(/ /g, '') }
  if ((m = /^(?:note|make a note|take a note)(?: that)?[:, ]+(.+)$/i.exec(s))) return { ask: '/note ' + m[1] }
  if ((m = /^(?:new )?idea[:, ]+(.+)$/i.exec(s))) return { ask: '/idea ' + m[1] }
  return { ask: s }
}

const KEY = 'cortex.clap'
export const clapOn = () => localStorage.getItem(KEY) === '1'
let closeClap: (() => void) | null = null, live: Dictation | null = null
const flag = () => document.documentElement.toggleAttribute('data-ears', !!closeClap)
export async function setClap(on: boolean): Promise<string | null> {
  if (!on) { localStorage.removeItem(KEY); closeClap?.(); closeClap = null; flag(); return null }
  if (closeClap) return null
  try { let d: ClapDetector | null = null; closeClap = await mic(undefined, (b, sr) => { d ??= new ClapDetector(sr); if (d.push(b) && !live) void talk() }); localStorage.setItem(KEY, '1'); flag(); return null } catch (e) { localStorage.removeItem(KEY); return why(e) }
}
/** Listen, show what was heard, and act on it. Calling it again while listening means "done". */
export async function talk(): Promise<void> {
  if (live) return live.stop(); if (screenState()?.live) return // it is already listening
  const el = h('div', 'vox glass', `<button class="vorb" aria-label="Done talking"><i></i>${li('mic', 22)}</button><div><b>Starting…</b><span>Say a command or a question</span></div><button class="act" data-x>Cancel</button>`); el.setAttribute('role', 'status'); document.querySelector('.vox')?.remove(); document.body.append(el)
  const b = el.querySelector('b')!, sp = el.querySelector('span')!, orb = el.querySelector<HTMLElement>('.vorb')!
  const d = live = dictate((v) => orb.style.setProperty('--v', v.toFixed(2)), (s) => { b.textContent = s === 'listening' ? 'Listening…' : 'Working out what you said…'; el.classList.toggle('busy', s === 'thinking') })
  orb.onclick = () => d.stop(); el.querySelector<HTMLElement>('[data-x]')!.onclick = () => d.cancel(); const esc2 = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); d.cancel() } }; addEventListener('keydown', esc2, true)
  const r = await d.done; live = null; removeEventListener('keydown', esc2, true)
  const end = (t: string, s: string) => { el.classList.remove('busy'); b.textContent = t; sp.innerHTML = s; setTimeout(() => el.remove(), 3200) }
  if (r.error) return end('That did not work', esc(r.error)); if (!r.text) return el.remove()
  const go = route(r.text); if ('none' in go) return end('I did not catch that', 'Try again, a little closer to the microphone.')
  el.remove(); if ('log' in go) dispatchEvent(new CustomEvent('cortex:log', { detail: { text: go.log, mode: go.mode } })); else { document.documentElement.dataset.spoken = '1'; dispatchEvent(new CustomEvent('cortex:ask', { detail: go.ask })) } // a misheard message must never go out by itself
}
/** One request for the screen, said after the shortcut. No listening before or after it, so the talk of the room is never taken for a request. Calling it again while it listens means "done". */
let one: Dictation | null = null
async function sayScreen(): Promise<void> {
  if (one) return one.stop(); if (live || screenState()?.live) return; const note = (title: string, body: string) => desktop({ id: 'say' + Date.now(), at: Date.now(), type: 'screen', tone: 'warn', title, body })
  void ping(0.7, 0); const d = one = dictate(), r = await d.done; one = null; void ping(0.4, 0)
  const t = (r.text ?? '').replace(/^\s*(hey |ok |okay )?cortex[,.! ]+/i, '').replace(/[.!\s]+$/, '').trim()
  if (r.error || !t || /^[[(].*[\])]$/.test(t) || /^(you|thank you|thanks for watching|bye|okay|ok|so|uh|um)$/i.test(t)) return note('I did not catch that', r.error || 'Press the shortcut and say it again, a little closer to the microphone.')
  const w = await startScreen(t, 'voice'); if (w) note('That did not start', w)
}
export function mountVoice(): void {
  const bar = document.querySelector('.topact.isl [data-open=ask]')!, b = h('button', 'vbtn', li('mic', 17)); b.dataset.talk = ''; b.title = 'Talk to Cortex (V)'; b.setAttribute('aria-label', 'Talk to Cortex'); bar.after(b)
  document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest?.('[data-talk]')) void talk() }); addEventListener('cortex:talk', () => void talk()); addEventListener('cortex:say-screen', () => void sayScreen()); addEventListener('cortex:talk-screen', () => { void ping(0.6, 0); void toggleLive().then((w) => { if (w) desktop({ id: 'scr' + Date.now(), at: Date.now(), type: 'screen', tone: 'warn', title: 'Live control did not start', body: w }) }) }); mountEar()
  addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if ((e.key === 'v' || e.key === 'V') && !e.metaKey && !e.ctrlKey && !e.altKey && !t.matches?.('input,textarea,select') && !t.isContentEditable && !document.querySelector('.ws.booted')) { e.preventDefault(); void talk() } })
  if (clapOn()) void setClap(true)
}
