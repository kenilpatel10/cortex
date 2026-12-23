import { aosDo, aosIsLive, aosKnown, aosNewest, aosOf, aosSignIn, loadAos, onAos, stageText } from '../core/aos'
import { detailOf, loadDetail } from '../core/triage'
import { copy, openUrl } from '../core/actions'
import { record } from '../core/proposals'
import { store } from '../core/store'
import { runJob } from '../core/jobs'
import { esc, h } from './dom'
import { li } from './lucide'

/** Small tag for lists: shown only when the ticket already has a squad task in Agent OS. */
export const aosTag = (id: string): string => { const t = aosOf(id); return t ? `<span class="aostag" title="Already in Agent OS: ${esc(t.title)}">${li('activity', 11)}Agent OS · ${esc(stageText(t.status))}</span>` : '' }
const taskUrl = (id: string | number) => `${(store.get('org')?.aosUrl ?? '').replace(/\/$/, '')}/squad/${id}`
/** For a ticket's detail: where it stands when it is already there, otherwise the Add button. */
/** For a panel that does not redraw itself when Agent OS changes: an empty holder, filled in and kept current here. */
export const aosSlot = (id: string): string => `<span class="aosslot" data-aosslot="${esc(id)}"></span>`
export const fillAos = (root: ParentNode = document): void => root.querySelectorAll<HTMLElement>('[data-aosslot]').forEach((e) => { if (!e.querySelector('[disabled]')) { const n = aosAction(e.dataset.aosslot!); if (e.innerHTML !== n) e.innerHTML = n } })
onAos(() => fillAos())
export function aosAction(id: string): string {
  void loadAos() // keeps the mapping fresh (at most one read every 30 seconds)
  const t = aosOf(id), old = !aosIsLive() && aosNewest() ? ` Seen in the copy on this computer, last changed ${new Date(aosNewest()).toLocaleDateString([], { day: 'numeric', month: 'short' })}` : ''
  if (t) return `<button class="aostag big" data-aosopen="${esc(String(t.id))}" title="Open in Agent OS: ${esc(t.title)}.${old}">${li('activity', 13)}Agent OS · ${esc(stageText(t.status))}${t.awaiting ? ' · has a question' : ''}${t.assignee ? ' · ' + esc(t.assignee) : ''}</button>${t.status === 'backlog' && aosIsLive() ? startBtn(t.id) : ''}`
  return `<button class="act aosbtn" data-aosadd="${esc(id)}" title="${aosIsLive() ? 'Adds it to the Agent OS backlog with its full description. Nothing runs until you start it' : 'Checks the live board first, then adds it to the backlog'}">${li('activity', 14)}Add to Agent OS</button>`
}
/** Starting runs AI stages that cost money, so it is always its own press. */
export const startBtn = (id: string | number): string => `<button class="act aosbtn" data-aosstart="${esc(String(id))}" title="Starts the first AI stage in Agent OS. This uses paid AI time">${li('play', 14)}Start in Agent OS</button>`
addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest?.<HTMLElement>('[data-aosopen],[data-aosstart]'); if (!b) return; e.stopPropagation()
  if (b.dataset.aosopen) return openUrl(taskUrl(b.dataset.aosopen))
  if (b.hasAttribute('disabled')) return; b.setAttribute('disabled', ''); const r = await runJob({ kind: 'agent-os-start', task: b.dataset.aosstart!, }, { drop: true }); b.removeAttribute('disabled')
  if (r.ok) { record({ kind: 'message', title: 'Started a task in Agent OS', detail: taskUrl(b.dataset.aosstart!), targetKind: 'item', targetId: '', status: 'sent' }); toast('Started in Agent OS. Its stages show here as they change.'); await loadAos(true) }
  else if (r.job?.need === 'signin') { toast('Sign in to Agent OS in the window that opened, then press Start again.', 'warn'); void aosSignIn() } else toast(r.why || 'Agent OS did not start it.', 'warn')
}, true)

const toText = (html: string): string => { const d = new DOMParser().parseFromString(html.replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\s*\/?>/gi, '$&\n').replace(/<li[^>]*>/gi, '- '), 'text/html'); return (d.body.textContent ?? '').replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() }

const toast = (text: string, tone: 'ok' | 'warn' = 'ok') => { document.querySelector('.aostoast')?.remove(); const t = h('div', 'aostoast glass ' + tone, `${li(tone === 'ok' ? 'check-circle' : 'alert', 16)}<span>${esc(text)}</span>`); t.setAttribute('role', 'status'); document.body.append(t); setTimeout(() => t.remove(), 9000); t.onclick = () => t.remove() }

/**
 * Add a ticket to Agent OS through its API. The live board is read first, so a ticket is never added twice, and the new task
 * waits in the backlog. Not signed in yet: its sign-in page opens and the ticket is added once you are in.
 */
export async function openAosAdd(id: string, title: string, type = '', btn?: HTMLElement): Promise<void> {
  const label = btn?.innerHTML, put = (t: string) => { if (btn) btn.textContent = t }
  btn?.setAttribute('disabled', ''); put('Adding…')
  try {
    const add = () => runJob({ kind: 'agent-os', ticket: id }, { drop: true }); let r = await add()
    if (r.job?.need === 'signin') {
      put('Waiting for your sign-in…'); toast(`Sign in to Agent OS in the window that opened. Ticket ${id} is added right after.`)
      if (!await aosSignIn()) return toast(`You are not signed in to Agent OS, so ticket ${id} was not added.`, 'warn')
      put('Adding…'); r = await add()
    }
    const t = r.job?.aos; if (r.job?.need === 'noshell') return await byHand(id, title, type)
    if (!r.ok || !t) return toast(`Ticket ${id} was not added. ${r.why || 'Agent OS did not answer.'}`, 'warn')
    if (t.existed) return toast(`Ticket ${id} is already in Agent OS (${stageText(t.status)}), so I did not add it again.`, 'warn')
    record({ kind: 'message', title: `Added ticket ${id} to Agent OS`, detail: `${title}\n${t.url ?? ''}`, targetKind: 'item', targetId: id, status: 'sent' })
    toast(`Ticket ${id} is in the Agent OS backlog. Press Start in Agent OS when you want it to run.`)
  } finally { if (btn && label) { btn.removeAttribute('disabled'); btn.innerHTML = label } void loadAos(true) }
}
/** Without the Cortex app there is no signed-in line to Agent OS: its empty form opens and the ticket text is on the clipboard. */
async function byHand(id: string, title: string, type: string): Promise<void> {
  const o = store.get('org'), aosUrl = (o?.aosUrl ?? '').replace(/\/$/, ''); if (!aosUrl) return toast('Agent OS address is not known, so I cannot open it.', 'warn')
  if (detailOf(id) === undefined || detailOf(id) === 'err') await loadDetail(id)
  const d = detailOf(id), it = d && d !== 'err' ? d.item : undefined, part = (name: string, html?: string) => { const t = html ? toText(html) : ''; return t ? `## ${name}\n${t}\n\n` : '' }
  const copied = await copy(`${it?.type ?? type} ${id}: ${title}\n${o?.tfsBase ? o.tfsBase + id : ''}\n\n${it ? part('Description', it.description) + part('Steps to reproduce', it.repro) + part('Acceptance criteria', it.accept) + part('System info', it.sysinfo) : ''}`.trim())
  openUrl(`${aosUrl}/squad?new=1`); toast(`The Cortex app is not running, so I opened the Agent OS form instead.${copied ? ' The ticket text is on your clipboard: paste it there.' : ''}${aosKnown() ? '' : ' I could not check whether it was already there.'}`, 'warn')
}
