import { postJson } from '../../core/http'

/** A session as the service lists it. */
export interface Sess { id: string; tile: string; kind: 'agent' | 'shell'; agent: string; name: string; group: string; cwd: string; state: string; since: number; line: string; session: string; background: number; subagents: number; says: string; live: boolean; asleep?: boolean; wait?: { kind: string; tool: string; about: string } }
export interface Msg { t: string; id?: string; data?: string; replay?: string; cols?: number; rows?: number; error?: string; state?: string; since?: number; line?: string; title?: string; says?: string; background?: number; subagents?: number }
type Op = { t: 'attach' | 'detach' | 'resize' | 'write'; id: string; cols?: number; rows?: number; data?: string; paste?: boolean; view?: boolean }
export interface Line { on(id: string, f: (m: Msg) => void, cols: number, rows: number): void; off(id: string): void; size(id: string, cols: number, rows: number): void; write(id: string, data: string, paste?: boolean): void; stop(): void }

export const get = async <T>(path: string): Promise<T & { ok?: boolean; error?: string }> => { try { const r = await fetch('/api/deck' + path); return await r.json() as T & { ok?: boolean; error?: string } } catch { return { ok: false, error: 'Cortex could not reach its helper program.' } as T & { ok?: boolean; error?: string } } }
export const post = async <T = object>(path: string, body: unknown): Promise<T & { ok?: boolean; error?: string }> => { try { const r = await postJson('/api/deck' + path, body); return await r.json() as T & { ok?: boolean; error?: string } } catch { return { ok: false, error: 'Cortex could not reach its helper program.' } as T & { ok?: boolean; error?: string } } }

/** The one live connection of this window: every open terminal shares it, and news about every session arrives on it.
 *  When it drops (the helper program was restarted) it comes back by itself and asks for the open terminals again. */
export function openLine(news: (m: Msg) => void): Line {
  const c = 'w' + crypto.randomUUID(), subs = new Map<string, { f: (m: Msg) => void; cols: number; rows: number }>(); let es: EventSource | null = null, q: Op[] = [], busy = false, ready = false, over = false, retry = 0
  const pump = async () => {
    if (busy || !ready) return; busy = true
    while (q.length && ready) {
      const ops: Op[] = []; for (const o of q) { const l = ops[ops.length - 1]; if (o.t === 'write' && l?.t === 'write' && l.id === o.id && !o.paste && !l.paste) l.data! += o.data!; else if (o.t === 'resize' && l?.t === 'resize' && l.id === o.id) ops[ops.length - 1] = o; else ops.push({ ...o }) } q = []
      const r = await post<{ gone?: boolean }>('/do', { c, ops }); if (r.gone) { ready = false; open() }
    }
    busy = false
  }
  const add = (o: Op) => { q.push(o); void pump() }
  const open = () => {
    if (over) return; es?.close(); ready = false; clearTimeout(retry); es = new EventSource('/api/deck/stream?c=' + c)
    es.onmessage = (e) => {
      let m: Msg; try { m = JSON.parse(e.data as string) as Msg } catch { return }
      if (m.t === 'ready') { ready = true; q = [...[...subs].map(([id, s]): Op => ({ t: 'attach', id, cols: s.cols, rows: s.rows })), ...q.filter((o) => o.t === 'write')]; void pump(); news(m); return }
      if (m.t === 'down') { news(m); return }
      if (['attached', 'data', 'size', 'exit', 'resync'].includes(m.t)) subs.get(m.id ?? '')?.f(m); else news(m)
    }
    es.onerror = () => { ready = false; es?.close(); news({ t: 'lost' }); clearTimeout(retry); retry = window.setTimeout(open, 1500) }
  }
  open()
  return {
    on(id, f, cols, rows) { subs.set(id, { f, cols, rows }); if (ready) add({ t: 'attach', id, cols, rows }) },
    off(id) { if (subs.delete(id) && ready) add({ t: 'detach', id }) },
    size(id, cols, rows) { const s = subs.get(id); if (s) { s.cols = cols; s.rows = rows } if (ready) add({ t: 'resize', id, cols, rows }) },
    write(id, data, paste) { add({ t: 'write', id, data, paste }) },
    stop() { over = true; clearTimeout(retry); es?.close() },
  }
}
