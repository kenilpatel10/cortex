/** Connections that are one file in the bridge (bridge/connections). Each says which lists it gives and how a row looks;
 *  the Connected screen draws them from that, so a new service needs no screen code. Only reads. */
export type ColType = 'text' | 'link' | 'ago' | 'date' | 'badge' | 'number'
export interface Col { k: string; label: string; type: ColType; href?: string }
export interface CList { id: string; title: string; empty: string; as: 'table' | 'cards'; columns: Col[] }
export interface CConn { id: string; name: string; what: string; icon: string; own: boolean; on: boolean; set: boolean; lists: CList[] }
export interface About { ok: boolean; conns: CConn[]; skipped: { file: string; why: string }[] }
export type Row = Record<string, string | number | boolean>
export interface Rows { ok: boolean; at?: number; rows?: Row[]; error?: string; off?: boolean; unset?: boolean }

const get = async <T>(p: string): Promise<T | null> => { try { const r = await fetch(p, { cache: 'no-store' }); return r.ok ? ((await r.json()) as T) : null } catch { return null } }
export const loadConnect = () => get<About>('/api/connect')
export const loadRows = async (conn: string, list: string, fresh = false): Promise<Rows> => (await get<Rows>(`/api/connect/${conn}/${list}${fresh ? '?fresh=1' : ''}`)) ?? { ok: false, error: 'Cortex cannot reach its helper program. Close Cortex and open it again.' }
