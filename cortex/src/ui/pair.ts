import { phone, pullPhone, type Phone } from '../core/phone'
import { esc, h } from './dom'
import { li } from './lucide'

/** Pair a phone: one click makes a code and shows it in the middle of the screen, with the address to open on the phone.
 *  It watches for the phone and says so when it connects. Opened from Preferences, or by `/prefs phone`. */
export function mountPair(app: HTMLElement): void {
  const box = h('section', 'pairov'); box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Pair your phone'); app.append(box)
  let ph: Phone | null = null, had = 0, madeAt = 0, t = 0, done = '', err = ''
  const left = () => { const s = Math.max(0, Math.round(((ph?.until ?? 0) - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
  const draw = () => {
    const url = ph?.away || ph?.urls[0] || '', live = !!ph?.code
    box.innerHTML = `<div class="pairc"><button class="pairx" data-x aria-label="Close">${li('x', 16)}</button><i class="pairi">${li(done ? 'check' : 'link', 22)}</i>
      <h3>${done ? 'Phone connected' : 'Pair your phone'}</h3>
      ${done ? `<p>${esc(done)} is now connected to Cortex.</p>` : err ? `<p class="paire">${esc(err)}</p>` : !ph ? '<p>Making a code…</p>' : `
      <ol><li><b>1</b><span>Open this in Chrome on your phone<code>${esc(url || 'No network found')}</code>${ph.away && ph.urls[0] ? `<small>On the same Wi-Fi this also works: ${esc(ph.urls[0])}</small>` : ph.away ? '' : `<small>Same Wi-Fi only. For anywhere, and for alerts while the app is closed: put Tailscale on this computer and on the phone, then run once in a terminal: sudo tailscale serve --bg --https=8443 http://127.0.0.1:${(ph as { port?: number }).port ?? 4320}</small>`}</span>${url ? `<button class="act" data-copy="${esc(url)}">Copy</button>` : ''}</li>
      <li><b>2</b><span>Type this code there</span></li></ol>
      <div class="paird${live ? '' : ' old'}" aria-label="Pairing code ${live ? ph.code!.split('').join(' ') : 'expired'}">${(live ? ph.code! : '------').split('').map((d) => `<span>${d}</span>`).join('')}</div>
      <p class="pairt">${live ? `Works once, for <b data-left>${left()}</b>` : 'This code has run out.'}</p>
      <div class="pairb"><button class="act${live ? '' : ' pri'}" data-new>New code</button><button class="act" data-x>Close</button></div>`}</div>`
  }
  const stop = () => { clearInterval(t); box.hidden = true; done = ''; err = '' }
  const tick = async () => {
    if (box.hidden || done) return; const n = box.querySelector('[data-left]'); if (n) n.textContent = left()
    const p = await pullPhone(); if (!p || box.hidden) return
    // the bridge keeps the last three phones, so a count cannot show the fourth: a code used up before its time, with a phone newer than the code, is a pairing too
    const used = !!ph?.code && !p.code && Date.now() < (ph.until ?? 0), last = p.phones[p.phones.length - 1]
    if (p.phones.length > had || (used && !!last && (last.seen ?? 0) >= madeAt)) { done = p.phones[p.phones.length - 1]?.name ?? 'Your phone'; draw(); setTimeout(stop, 2600); return }
    const was = !!ph?.code; ph = { ...p, code: p.code }; if (was !== !!p.code) draw()
  }
  const make = async () => {
    err = ''; let p = await pullPhone(); if (!p) { err = 'The Cortex bridge did not answer.'; return draw() }
    if (!p.on) p = await phone({ on: true }); if (!p?.on) { err = p?.error || 'The phone link could not be switched on.'; return draw() }
    had = p.phones.length; madeAt = Date.now() - 1000; ph = await phone({ code: true }); if (!ph) err = 'The Cortex bridge did not answer.'; draw()
  }
  const open = () => { if (!box.hidden) return; box.hidden = false; ph = null; done = ''; draw(); void make(); clearInterval(t); t = window.setInterval(() => void tick(), 1000) }
  box.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (e.target === box || (b && 'x' in b.dataset)) return stop(); if (!b) return
    if ('new' in b.dataset) { ph = null; draw(); void make() }
    if (b.dataset.copy) void navigator.clipboard.writeText(b.dataset.copy).then(() => { b.textContent = 'Copied' }, () => {})
  })
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); stop() } }, true)
  addEventListener('cortex:pair', open)
}
