import type { PullRequest } from './models'

/** Every outward action goes through here. Bridge writes carry the required header; nothing runs without an explicit confirm in the UI. */
async function post(path: string, body: unknown): Promise<{ ok: boolean; tile?: string; error?: string }> {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(body) })
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; tile?: string; error?: string }
    return r.ok ? { ok: true, tile: j.tile } : { ok: false, error: j.error ?? `bridge ${r.status}` }
  } catch { return { ok: false, error: 'Bridge not reachable' } }
}
export const focusTerminal = (tile: string) => post('/api/focus', { tile })
export const sendToTerminal = (tile: string, text: string) => post('/api/send', { tile, text })
export const spawnAgent = (a: { repo: string; agent: string; name: string; prompt: string }) => post('/api/agent', a)
export const openUrl = (u: string) => { window.open(u, '_blank', 'noopener') }
/** Real AI answer (read-only): the bridge runs the local Claude CLI over the snapshot we pass. */
export async function askAI(question: string, context: string, signal?: AbortSignal, fast = false): Promise<{ ok: boolean; text?: string; error?: string; stopped?: boolean }> {
  try {
    const r = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ question, context, ...(fast ? { fast } : {}) }), signal })
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; text?: string; error?: string }
    return r.ok && j.ok ? { ok: true, text: j.text } : { ok: false, error: j.error ?? `bridge ${r.status}` }
  } catch { return signal?.aborted ? { ok: false, stopped: true } : { ok: false, error: 'Bridge not reachable' } }
}
export async function agents(): Promise<string[]> {
  try { return ((await (await fetch('/api/local', { cache: 'no-store' })).json()) as { agents?: string[] }).agents ?? [] } catch { return [] }
}
export async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch {
    const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok
  }
}

export const reviewPrompt = (p: PullRequest) =>
  `Lead review of PR #${p.id} in ${p.repo}: "${p.title}".\nBranch ${p.source ?? '(unknown)'} into ${p.target ?? 'master'}${p.url ? `\nPR: ${p.url}` : ''}\nUse the lead-review skill. Report findings only; do not push or comment on the PR.`
export const nudgeText = (p: PullRequest, reviewer: string) =>
  `Hi ${reviewer.split(' ')[0]}, could you take a look at PR #${p.id} (${p.title.slice(0, 70)})? It has been open ${p.ageDays} day${p.ageDays === 1 ? '' : 's'}.${p.url ? ' ' + p.url : ''} Thanks!`
