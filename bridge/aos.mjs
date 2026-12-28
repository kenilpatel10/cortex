// Agent OS through its own API (POST/GET /api/squad/tasks), as you: the signed-in call itself is made by the Cortex app (cortex/desktop/aos.cjs). Here is only the mapping between a TFS ticket and a squad task.
const SHELL = `http://127.0.0.1:${process.env.CORTEX_PORT || 5181}/shell/aos`
async function ask(op, body = {}, ms = 35000) {
  try { const r = await fetch(SHELL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ op, ...body }), signal: AbortSignal.timeout(ms) }); const j = r.ok ? await r.json().catch(() => null) : null; return j && 'ok' in j ? j : { ok: false, noshell: true, error: 'The Cortex app is not running, so Agent OS cannot be reached directly.' } } catch { return { ok: false, noshell: true, error: 'The Cortex app is not running, so Agent OS cannot be reached directly.' } }
}
const rx = /(?:TFS|workitems?\/edit|Improvement|Bug|Task|Feature|Issue|Story)[\s\-_#:\/]*(\d{4,6})/i
/** The ticket a squad task is about: its linked work item, else the number its branch or title carries. */
export const ticketOf = (t) => Number(t.work_item_id) || +(/(?:^|[/_-])tfs-(\d{3,7})(?!\d)/i.exec(t.branch || '')?.[1] || rx.exec(t.title || '')?.[1] || rx.exec(t.branch || '')?.[1] || 0)
let live = { at: 0, v: null, busy: null }
/** Every task you may see, from the live board. Kept 20 seconds. */
export function aosLive(force) {
  if (!force && live.v && Date.now() - live.at < (live.v.ok ? 20000 : live.v.away ? 30000 : 4000)) return Promise.resolve(live.v)
  return (live.busy ??= ask('list', {}, 12000).then((r) => { const v = r.ok && Array.isArray(r.data?.tasks) ? { ok: true, tasks: r.data.tasks } : { ...r, ok: false }; live = { at: Date.now(), v, busy: null }; return v }))
}
/** Ticket to task. Folders, stages, frontend or backend, and the base branch (unless you named one) are left to Agent OS. */
export function mapTask(t) {
  const type = /bug/i.test(t.type || '') ? 'Bug' : /improve/i.test(t.type || '') ? 'Improvement' : /task/i.test(t.type || '') ? 'Task' : 'Feature'
  return {
    title: `${type} ${t.id}: ${t.title}`.slice(0, 300), branch: t.branch || `${type === 'Bug' ? 'bugfix' : 'feature'}/TFS-${t.id}`, ...(t.base ? { base_branch: t.base } : {}),
    description: [`TFS ticket ${t.id}${t.url ? `: ${t.url}${t.id}` : ''}`, [t.type, t.state, t.priority && 'priority ' + t.priority, t.fixVersion && 'fix version ' + t.fixVersion].filter(Boolean).join(', '), t.text].filter(Boolean).join('\n\n').slice(0, 40000),
  }
}
const short = (t) => ({ id: t.id, title: String(t.title || '').slice(0, 120), status: t.status, branch: t.branch || '', updated: t.updated_at })
let making = new Map()
/** Add a ticket. The live board is read first, so the same ticket is never added twice. The task waits in the backlog until you start it. */
export function aosCreate(t) {
  const k = String(t.id); if (!making.has(k)) making.set(k, create(t).finally(() => making.delete(k))); return making.get(k)
}
async function create(t) {
  const l = await aosLive(true); if (!l.ok) return l
  const has = l.tasks.find((x) => x.status !== 'cancelled' && ticketOf(x) === Number(t.id)); if (has) return { ok: true, existed: true, task: short(has) }
  const r = await ask('create', { task: mapTask(t) }); live.at = 0; return r.ok && r.data?.task ? { ok: true, task: short(r.data.task) } : { ...r, ok: false, error: r.error || (r.signin ? undefined : 'Agent OS gave no task back') }
}
/** A task that is not a ticket: an investigation, or work described in words. The live board is read first, so the same title is never added twice. It waits in the backlog until you start it. */
export function aosCreateTask(t) {
  const k = 'free:' + String(t.title).trim().toLowerCase(); if (!making.has(k)) making.set(k, (async () => {
    const l = await aosLive(true); if (!l.ok) return l
    const has = l.tasks.find((x) => x.status !== 'cancelled' && String(x.title || '').trim().toLowerCase() === k.slice(5)); if (has) return { ok: true, existed: true, task: short(has) }
    const r = await ask('create', { task: { title: String(t.title).slice(0, 300), branch: String(t.branch || '').slice(0, 120), description: String(t.description || '').slice(0, 40000) } }); live.at = 0
    return r.ok && r.data?.task ? { ok: true, task: short(r.data.task) } : { ...r, ok: false, error: r.error || (r.signin ? undefined : 'Agent OS gave no task back') }
  })().finally(() => making.delete(k))); return making.get(k)
}
export async function aosStart(id) { const r = await ask('start', { id }); live.at = 0; return r.ok ? { ok: true } : r }
export const aosSignin = () => ask('signin')
export const aosSignout = () => { live.at = 0; return ask('signout') }
