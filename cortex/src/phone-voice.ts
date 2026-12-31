/** Talk to Cortex from the phone. The phone only records; your computer turns the sound into text with its own speech engine.
 *  The microphone is open only while you talk, and the recording goes to your computer alone (/p/voice), never to a speech service on the internet. */
export type VoiceCan = 'ok' | 'insecure' | 'unsupported'
/** An iPhone or iPad (an iPad says it is a Mac, but has a touch screen). Some words and steps differ there. */
export const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
export const voiceCan = (): VoiceCan => !isSecureContext ? 'insecure' : !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' ? 'unsupported' : 'ok'
export const VOICE_WHY: Record<Exclude<VoiceCan, 'ok'>, string> = { insecure: 'Talking needs the secure address. Open the https address from Settings, Phone, on your computer and pair there.', unsupported: IOS ? 'This browser cannot record. Open Cortex in Safari, or update iOS.' : 'This browser cannot record. Use Chrome.' }
export interface Listening { stop: () => void; cancel: () => void; done: Promise<{ text?: string; error?: string }> }
const why = (e: unknown) => { const n = (e as DOMException)?.name; return n === 'NotAllowedError' ? (IOS ? 'The microphone is blocked for Cortex. Allow it in Settings, under Safari, Microphone, or tap “aA” in the address bar, then Website Settings.' : 'The microphone is blocked for Cortex. Allow it in the site settings of this page.') : n === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be opened.' }
/** What the speech engine writes for noise, and the "hey Cortex" people say first. */
export const tidy = (said: string) => { const s = said.replace(/^\s*(hey |ok |okay )?cortex[,.! ]+/i, '').replace(/[.!\s]+$/, '').trim(); return !s || /^[[(].*[\])]$/.test(s) || /^(you|thank you|thanks for watching|bye)$/i.test(s) ? '' : s }

/** Record until you stop talking (about 1.4 s of quiet), press stop, or 30 s pass; then your computer turns it into text. */
export function listen(token: string, onLevel: (v: number) => void, onState: (s: 'listening' | 'thinking') => void, onPart?: (t: string) => void): Listening {
  let finish = (_: boolean) => {}
  const done = new Promise<{ text?: string; error?: string }>((res) => {
    let partAt = 0, partBusy = false; let over = false, stream: MediaStream | null = null, ctx: AudioContext | null = null, rec: MediaRecorder | null = null, raf = 0, keep = true, spoke = 0, quiet = 0, t = 0, bg = 0.01, last = 0
    // the timing below runs on animation frames, which stop when the page is hidden, while the microphone would go on: so leaving the page ends the recording with what was said
    const hid = () => { if (document.hidden) finish(true) }; document.addEventListener('visibilitychange', hid)
    const parts: Blob[] = [], close = () => { document.removeEventListener('visibilitychange', hid); cancelAnimationFrame(raf); stream?.getTracks().forEach((x) => x.stop()); void ctx?.close().catch(() => {}); onLevel(0) }
    finish = (k) => { if (over) return; over = true; keep = k; if (rec && rec.state !== 'inactive') rec.stop(); else { close(); res(k ? { error: 'I did not hear anything.' } : { text: '' }) } }
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((s) => {
      stream = s; if (over) { close(); return res({ text: '' }) }
      try {
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported(m)); rec = new MediaRecorder(s, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 })
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
      rec.onstop = () => {
        close(); if (!keep) return res({ text: '' }); if (spoke < 0.15) return res({ error: 'I did not hear anything.' })
        const b = new Blob(parts, { type: (rec!.mimeType || mime || 'audio/webm').split(';')[0]! }); onState('thinking')
        fetch('/p/voice', { method: 'POST', headers: { 'content-type': b.type, authorization: 'Bearer ' + token }, body: b }).then(async (r) => res((await r.json()) as { text?: string; error?: string })).catch(() => res({ error: 'Your computer did not answer. Is the phone connected to it?' }))
      }
      ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(s).connect(an); const buf = new Float32Array(an.fftSize)
      const tick = (now: number) => {
        if (over) return; raf = requestAnimationFrame(tick); const d = last ? Math.min(0.25, (now - last) / 1000) : 0; last = now; an.getFloatTimeDomainData(buf); let q = 0; for (const v of buf) q += v * v; const r = Math.sqrt(q / buf.length); t += d; onLevel(Math.min(1, r * 9))
        if (r > Math.max(0.012, bg * 2.6)) { spoke += d; quiet = 0 } else { quiet += d; bg += (r - bg) * 0.04 }
        if ((spoke > 0.25 && quiet > 1.4) || t > 30 || (!spoke && t > 8)) finish(true)
        // words while you talk: what was said so far goes to the computer now and then; it never holds up the real one
        if (onPart && !over && spoke > 0.4 && now - partAt > 2300 && !partBusy && parts.length) { partAt = now; partBusy = true
          fetch('/p/voice', { method: 'POST', headers: { 'content-type': (rec!.mimeType || mime || 'audio/webm').split(';')[0]!, 'x-part': '1', authorization: 'Bearer ' + token }, body: new Blob(parts) }).then((r) => r.json()).then((j: { text?: string }) => { if (!over && j.text) onPart(j.text) }).catch(() => {}).finally(() => { partBusy = false }) }
      }
      rec.start(900); onState('listening'); raf = requestAnimationFrame(tick)
      } catch { over = true; close(); res({ error: 'The microphone could not be started on this phone.' }) }
    }, (e) => { over = true; close(); res({ error: why(e) }) })
  })
  return { stop: () => finish(true), cancel: () => finish(false), done }
}
