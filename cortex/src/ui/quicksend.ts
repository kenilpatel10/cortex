import { copy } from '../core/actions'
import { store } from '../core/store'
import { autoSend, chats, openChat, sendChat, teams } from '../core/teams'
import { esc, h } from './dom'
import { countActs, countLine } from './countdown'
import { runJob } from '../core/jobs'

/** One-click Teams messages. A click on Nudge, Ask, Request... shows the exact text for a few seconds, then sends it.
 *  Cancel, Esc or a click into the text stops the countdown. When a person cannot be reached through Teams, the text is copied instead and it says so. */
export interface Out { name: string; text: string; done?: (status: 'sent' | 'copied' | 'failed', text: string) => void }
type Row = Out & { id?: string; state: 'wait' | 'sending' | 'sent' | 'copied' | 'failed'; why?: string }
const WAIT = 5000, AGAIN = 30 * 60000, KEY = 'cortex.teams.out'
let host: HTMLElement | null = null, line: Promise<unknown> = Promise.resolve()
const held = new Set<() => void>()

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
/** Full name only, and only one match: a one-click send must never guess the person. */
const chatOf = (name: string): string | undefined => { const l = chats().filter((c) => c.direct && !c.id.startsWith('n:') && norm(c.name) === norm(name)); return l.length === 1 ? l[0]!.id : undefined }
const past = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number> } catch { return {} } }
const keyOf = (r: Out) => norm(r.name) + '|' + norm(r.text).slice(0, 400)
const remember = (r: Out) => { const now = Date.now(), p = Object.fromEntries(Object.entries(past()).filter(([, t]) => now - t < AGAIN)); p[keyOf(r)] = now; try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* private mode */ } }
const first = (n: string) => n.split(' ')[0] ?? n

addEventListener('keydown', (e) => { if (e.key === 'Escape' && held.size) { e.preventDefault(); e.stopImmediatePropagation(); for (const f of [...held]) f() } }, true)

export function teamsSend(list: Out[]): void {
  const me = norm(store.get('org')?.me ?? ''), rows: Row[] = list.filter((x) => x.text.trim() && norm(x.name) !== me).map((x) => ({ ...x, id: chatOf(x.name), state: 'wait' })); if (!rows.length) return
  if (!host) { host = h('div', 'tssend'); document.body.append(host) }
  const on = !!teams()?.helper, ready = rows.filter((r) => on && r.id), off = rows.filter((r) => !on || !r.id), p = past(), again = ready.filter((r) => Date.now() - (p[keyOf(r)] ?? 0) < AGAIN)
  const card = h('section', 'tscard'); card.setAttribute('role', 'status'); card.setAttribute('aria-label', 'Teams message'); host.append(card)
  let phase: 'count' | 'held' | 'run' | 'end' = !ready.length ? 'end' : again.length || !autoSend() ? 'held' : 'count', timer = 0, note = again.length ? `You already sent this to ${again.map((r) => first(r.name)).join(', ')} in the last 30 minutes.` : ''
  const until = Date.now() + WAIT
  const close = () => { clearTimeout(timer); held.delete(stop); card.classList.add('bye'); setTimeout(() => card.remove(), 260) }
  const LABEL: Record<Row['state'], string> = { wait: '', sending: 'Sending…', sent: 'Sent', copied: 'Copied', failed: 'Not sent' }
  const draw = () => {
    const who = rows.length === 1 ? rows[0]!.name : `${rows.length} people`, bad = rows.some((r) => r.state === 'failed'), allSent = rows.every((r) => r.state === 'sent')
    const title = phase === 'count' ? `Sending to ${who}` : phase === 'held' ? `Message to ${who}` : phase === 'run' ? `Sending to ${who}…` : allSent ? `Sent to ${who}` : bad ? 'Some messages were not sent' : rows.some((r) => r.state === 'sent') ? `${rows.filter((r) => r.state === 'sent').length} sent, ${rows.filter((r) => r.state === 'copied').length} copied for you to paste` : `Copied for ${who}`
    card.className = `tscard ${phase} ${phase === 'end' ? (bad ? 'bad' : allSent ? 'good' : 'warn') : ''}`
    card.innerHTML = `<header><b>${esc(rows.length === 1 && bad ? `Not sent to ${who}` : title)}</b>${phase === 'end' ? '<button class="mini" data-q="close">Close</button>' : ''}</header>${note ? `<p class="tsnote">${esc(note)}</p>` : ''}
      <div class="tsrows">${rows.map((r, i) => `<div class="tsrow ${r.state}">${rows.length > 1 || r.why ? `<small><b>${esc(rows.length > 1 ? r.name : '')}</b> ${esc([LABEL[r.state], r.why].filter(Boolean).join('. '))}</small>` : ''}<textarea data-qi="${i}" rows="${Math.min(rows.length > 1 ? 3 : 7, Math.max(2, r.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 58)), 0)))}" aria-label="Message to ${esc(r.name)}" ${phase === 'count' || phase === 'held' ? '' : 'readonly'}>${esc(r.text)}</textarea></div>`).join('')}</div>
      ${phase === 'count' ? `<footer>${countActs('Send now', { now: 'data-q="now"', wait: 'data-q="wait"', cancel: 'data-q="cancel"' })}${countLine('Sends', until, WAIT)}</footer>` : phase === 'held' ? `<footer>${countActs(again.length ? 'Send again' : 'Send now', { now: 'data-q="now"', cancel: 'data-q="cancel"' })}</footer>` : phase === 'end' && rows.some((r) => r.state !== 'sent' && chatOf(r.name)) ? '<footer><button class="act" data-q="open">Open chat</button></footer>' : ''}`
  }
  const finish = async () => { // whoever cannot be reached: their text goes to the clipboard, once, together
    phase = 'end'; held.delete(stop)
    if (off.length) { const ok = await copy(off.map((r) => r.text).join('\n\n')); for (const r of off) { r.state = ok ? 'copied' : 'failed'; r.why = !ok ? 'I could not reach them on Teams or copy the text, so select it here and copy it' : !on ? 'The Teams helper is not connected, so paste it yourself' : 'Not in your Teams chat list, so paste it yourself'; r.done?.(r.state, r.text) } }
    draw(); if (rows.every((r) => r.state === 'sent')) timer = window.setTimeout(close, 3500)
  }
  const run = () => {
    if (phase !== 'count' && phase !== 'held') return; clearTimeout(timer); phase = 'run'; note = ''; held.delete(stop); draw()
    line = line.then(async () => { // the helper does one chat at a time
      for (const r of ready) {
        if (!r.text.trim()) { r.state = 'failed'; r.why = 'The message was empty'; continue }
        r.state = 'sending'; draw(); const jr = await runJob({ kind: 'message', to: { id: r.id!, name: r.name, direct: true }, text: r.text.trim(), said: 'Button: message to ' + r.name }, { drop: true }), x = jr.job ? jr : await sendChat(r.id!, r.text.trim())
        // as a job; straight to Teams only when the bridge cannot make one
        r.state = x.ok ? 'sent' : 'failed'; r.why = x.ok ? undefined : x.why; if (x.ok) remember(r); r.done?.(r.state, r.text); draw()
      }
      await finish()
    }).catch(() => { phase = 'end'; note = 'Something went wrong. Check the chat in Teams before you try again.'; draw() })
  }
  const stop = () => close()
  const hold = () => { if (phase !== 'count') return; clearTimeout(timer); phase = 'held'; card.className = 'tscard held'; const f = card.querySelector('footer'); f?.querySelector('.cdn')?.remove(); f?.querySelector('[data-q="wait"]')?.remove(); const b = card.querySelector('header b'); if (b) b.textContent = 'Not sent yet. Edit it, then press Send now' }
  card.addEventListener('focusin', (e) => { if ((e.target as HTMLElement).dataset.qi) hold() }); card.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).dataset.qi) hold() })
  card.addEventListener('input', (e) => { const t = e.target as HTMLTextAreaElement; if (t.dataset.qi) { hold(); rows[+t.dataset.qi]!.text = t.value } })
  card.addEventListener('click', (e) => { e.stopPropagation(); const a = (e.target as HTMLElement).closest<HTMLElement>('[data-q]')?.dataset.q; if (a === 'now') run(); else if (a === 'wait') hold(); else if (a === 'cancel' || a === 'close') close(); else if (a === 'open') { const r = rows.find((x) => x.state !== 'sent' && chatOf(x.name)); if (r) void openChat(chatOf(r.name)!) } })
  if (phase === 'end') { void finish(); return }
  held.add(stop); draw(); if (phase === 'count') timer = window.setTimeout(run, WAIT)
}
/** "Hi Krinal, ..." */
export const hi = (name: string) => `Hi ${first(name)}, `
