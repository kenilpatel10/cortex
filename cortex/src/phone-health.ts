/** How the app runs on this phone: speed of the animation, errors, screen, and how long speech took. Sent to your own computer once a minute while the app is open, kept there in memory only, so a change can be checked on the real phone. */
export function startHealth(token: () => string, info: () => { view: string; lite: boolean }): void {
  const errs: string[] = []; let frames = 0, span = 0, slow = 0, last = 0, secN = 0, secAt = 0, low = 999, voice = 0
  const send = () => {
    if (!token() || document.hidden || (span < 2000 && !errs.length)) return
    const b = { fps: span ? frames * 1000 / span : 0, low: low === 999 ? null : low, slow, errs: errs.splice(0), w: innerWidth, h: innerHeight, dpr: devicePixelRatio, ua: navigator.userAgent.replace(/\s+/g, ' ').slice(0, 160), app: matchMedia('(display-mode: standalone)').matches, ...info(), voice }
    frames = 0; span = 0; slow = 0; low = 999; voice = 0
    void fetch('/p/health', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token() }, body: JSON.stringify(b) }).catch(() => {})
  }
  const note = (m: string) => { m = m.slice(0, 200); if (errs.length < 5 && !errs.includes(m)) { errs.push(m); if (errs.length === 1) setTimeout(send, 3000) } }
  addEventListener('error', (e) => note(`${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}`)); addEventListener('unhandledrejection', (e) => note('promise: ' + String((e.reason as Error)?.message ?? e.reason)))
  addEventListener('cx:voice', (e) => { voice = Number((e as CustomEvent).detail) || 0 })
  const frame = (t: number) => {
    requestAnimationFrame(frame); if (document.hidden) { last = 0; return }
    if (last && t - last < 1000) { const d = t - last; frames++; span += d; if (d > 50) slow++; secN++; if (t - secAt >= 1000) { low = Math.min(low, secN * 1000 / (t - secAt)); secN = 0; secAt = t } } else { secAt = t; secN = 0 }
    last = t
  }
  requestAnimationFrame(frame); setTimeout(send, 12000); setInterval(send, 60000)
}
