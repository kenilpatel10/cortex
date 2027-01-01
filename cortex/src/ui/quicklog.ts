import { dictate, type Dictation } from '../voice/voice'
import { store } from '../core/store'
import { fmt, knownWork } from '../core/dayapi'
import { logDay, type Row } from '../core/logday'
import { esc, h } from './dom'
import { li } from './lucide'

/**
 * Log: available from every view (button in the top pill, or press L). It opens in the centre of the screen.
 * Say or type what you just did: "finished TFS-50595, took 3 hours" or "just had a discussion with Dev about the chat UI, half an hour".
 *   - If it is a line already on your plan (same ticket, or clearly the same work) that line is CLOSED with the actual hours (the estimate stays, so you see 2h planned -> 3h actual).
 *   - Otherwise it is added as done, unplanned work.
 * It is saved in My Day and sent to Cadence straight away.
 */

const EXAMPLES = ['Finished TFS-50595, took 3 hours', 'Discussion with Dev about the AI chat UI, half an hour', 'Reviewed two PRs, 1 hour', 'Quick call with a client, 20 minutes']
const PLAN_EX = ['Clear my reviews first, stand-up at 11, then two hours on TFS-50595', 'Also a 30 minute sync with design after lunch', 'Spend the afternoon on the SLA timer bug', 'Add a one hour 1:1 with Dev at 4']
const STEPS = ['Reading what you said', 'Matching it to your plan and tickets', 'Writing it to Cadence']

export function mountQuickLog(app: HTMLElement): void {
  const back = h('div', 'qback'); back.hidden = true
  const panel = h('section', 'qlog'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Log work')
  back.appendChild(panel); app.appendChild(back)
  let kind: 'log' | 'plan' = 'log', busy = false, listening = false, rec: Dictation | null = null, last: (() => Promise<boolean>) | null = null, results: Row[] = [], note = '', text = '', step = 0, stepT = 0, cadOk: boolean | null = null, err = ''

  const row = (r: Row, n: number) => {
    const i = r.item, delta = r.est != null && i.act != null ? Math.round((i.act - r.est) * 100) / 100 : 0
    const tag = r.kind === 'closed' ? `<b class="qt ok">Closed</b>` : r.kind === 'added' ? `<b class="qt new">${kind === 'plan' ? 'Planned' : 'Logged'}${i.unplanned && kind === 'log' ? ' · unplanned' : ''}</b>` : `<b class="qt up">Updated</b>`
    const hrs = r.kind === 'closed' && r.est != null ? `<span class="qh">${fmt(r.est)} planned <i>→</i> <strong>${fmt(i.act ?? r.est)}</strong> actual${delta ? ` <em class="${delta > 0 ? 'over' : 'under'}">${delta > 0 ? '+' : ''}${fmt(delta).replace('h', '')}h</em>` : ''}</span>` : `<span class="qh"><strong>${fmt(i.act ?? i.h)}</strong></span>`
    return `<li style="--n:${n}"><svg class="qck" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7 12.5l3.3 3.3L17 9"/></svg><div><div class="qtop">${tag}<span class="qcat">${esc(i.cat)}</span></div><div class="qtitle">${esc(i.title)}</div>${hrs}</div></li>`
  }
  const draw = () => {
    const wave = listening ? '<span class="qwave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>' : ''
    panel.innerHTML = `<div class="qglow" aria-hidden="true"></div><header><span class="qdot"></span><nav class="qseg" role="tablist"><button data-kind="log" role="tab" aria-selected="${kind === 'log'}">${li('check-circle', 14)}Log what I did</button><button data-kind="plan" role="tab" aria-selected="${kind === 'plan'}">${li('calendar', 14)}Plan my day</button></nav><span class="sp"></span><kbd>Esc</kbd><button data-x aria-label="Close">${li('x', 16)}</button></header>
      <textarea rows="3" placeholder="${kind === 'plan' ? 'Tell me about your day: “review PRs first, stand-up at 11, then 2 hours on TFS-50595”. It is added to what is already planned.' : 'Say it like you would to a colleague…'}" aria-label="What did you do" ${busy ? 'disabled' : ''}>${esc(text)}</textarea>
      ${!text && !results.length && !busy ? `<div class="qchips">${(kind === 'plan' ? PLAN_EX : EXAMPLES).map((e) => `<button data-ex="${esc(e)}">${esc(e)}</button>`).join('')}</div>` : ''}
      <div class="qrow"><button data-mic class="ic ${listening ? 'rec' : ''}" title="${listening ? 'Stop listening' : 'Speak'}" aria-label="${listening ? 'Stop listening' : 'Speak'}" ${busy ? 'disabled' : ''} aria-pressed="${listening}">${listening ? wave : li('mic', 17)}</button>${last ? '<button data-undo ' + (busy ? 'disabled' : '') + '>Undo</button>' : ''}<span class="sp"></span><button class="go" data-go ${busy ? 'disabled' : ''}><span>${busy ? 'Working…' : kind === 'plan' ? 'Add to my day' : 'Add to my day & Cadence'}</span><kbd>Enter</kbd></button></div>
      ${busy ? `<div class="qbusy"><div class="qbar"><i></i></div><ol>${STEPS.map((t, k) => `<li class="${k < step ? 'done' : k === step ? 'now' : ''}">${t}</li>`).join('')}</ol></div>` : ''}
      ${err ? `<p class="qerr" role="alert">${esc(err)}</p>` : ''}
      ${results.length ? `<ul class="qres">${results.map(row).join('')}</ul><p class="qnote ${cadOk === false ? 'warn' : ''}">${note}</p>` : ''}`
    if (!back.hidden && !busy) { const t = panel.querySelector('textarea')!; t.focus(); t.setSelectionRange(t.value.length, t.value.length) }
  }
  const open = () => { back.classList.remove('out'); back.hidden = false; err = ''; draw() }
  const close = () => { rec?.cancel(); back.classList.add('out'); setTimeout(() => { if (back.classList.contains('out')) { back.hidden = true; back.classList.remove('out') } }, 190) }

  /** Requests from Ask wait their turn: two approved quickly are both saved, one after the other, and each caller hears whether it worked. */
  const queue: { text: string; mode: 'log' | 'plan'; done?: (ok: boolean) => void }[] = []
  const pump = async () => {
    if (busy || !queue.length) return
    const q = queue.shift()!; kind = q.mode; text = q.text; let ok = false
    try { ok = await run() } catch { fail() }
    q.done?.(ok); void pump()
  }
  const fail = () => { busy = false; clearInterval(stepT); err = 'That did not work. Nothing more was sent.'; draw() }
  /** A log you start yourself. Whatever happens the box is usable again, and requests that waited behind it go on. */
  const go = () => { void run().catch(fail).then(() => void pump()) }
  const run = async (): Promise<boolean> => {
    const say = text.trim(); if (!say || busy) return false
    busy = true; err = ''; results = []; step = 0; draw(); clearInterval(stepT); stepT = window.setInterval(() => { if (step < 1) { step++; draw() } }, 1500)
    const r = await logDay(say, kind, knownWork(store.get('org')), () => { step = 2; draw() }); clearInterval(stepT); busy = false
    if (!r.ok) { err = r.error ?? 'That did not work.'; draw(); return false }
    results = r.rows; note = esc(r.note); cadOk = r.sent; last = r.undo ?? null; text = ''; step = 3; draw(); return true
  }
  const undo = async () => {
    if (!last || busy) return; const back = last; busy = true; results = []; note = ''; draw()
    try { if (!(await back())) { fail(); void pump(); return } last = null; busy = false; err = ''; draw(); panel.insertAdjacentHTML('beforeend', '<p class="qnote">Undone. Your day is back as it was.</p>'); void pump() } catch { fail(); void pump() }
  }
  const listen = () => {
    if (listening) { rec?.stop(); return }
    const d = dictate(), base = text; rec = d; listening = true; err = ''; draw()
    void d.done.then((r) => { listening = false; rec = null; if (r.error) err = r.error; else if (r.text) text = (base ? base + ' ' : '') + r.text; if (!back.hidden) draw() })
  }

  panel.addEventListener('input', (e) => { const t = e.target as HTMLTextAreaElement; if (t.tagName === 'TEXTAREA') text = t.value })
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } else if (e.key === 'Enter' && !e.shiftKey && (e.target as HTMLElement).tagName === 'TEXTAREA') { e.preventDefault(); go() } })
  panel.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.kind) { if (!busy) { kind = b.dataset.kind as 'log' | 'plan'; results = []; err = ''; draw() } } else if ('x' in b.dataset) close(); else if ('go' in b.dataset) go(); else if ('mic' in b.dataset) listen(); else if ('undo' in b.dataset) void undo(); else if (b.dataset.ex) { text = b.dataset.ex; draw() } })
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close() })
  document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-quick]')) { back.hidden ? open() : close() } })
  // Any time, from anywhere: the L key, the command palette, "log …" typed in Chat, or Ctrl+Alt+L in the desktop app (works even when the window is hidden).
  addEventListener('cortex:log', ((e: CustomEvent<{ text?: string; run?: boolean; mode?: 'log' | 'plan'; done?: (ok: boolean) => void } | undefined>) => { if (e.detail?.text && e.detail.run) { queue.push({ text: e.detail.text, mode: e.detail.mode ?? 'log', done: e.detail.done }); open(); void pump(); return } if (e.detail?.mode && !busy) { kind = e.detail.mode; results = [] } if (e.detail?.text && !busy) text = e.detail.text; open() }) as EventListener)
  addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if ((e.key === 'l' || e.key === 'L') && !e.metaKey && !e.ctrlKey && !e.altKey && !t.matches?.('input,textarea,select') && !t.isContentEditable) { e.preventDefault(); open() } })
}
