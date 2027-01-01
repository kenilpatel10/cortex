import type { Answer } from './intel'

/** The conversation with Cortex, kept on this computer. The Ask window and the bar at the notch are two windows on one page address, so both read and write it here: what you ask in one is in the other. */
export interface Line { me?: string; /** what you typed, when its spelling was put right */ typed?: string; a?: Answer; /** its own number, so a line taken over from the other window is taken once */ k?: string; via?: 'notch'; at?: number }
export interface Chat { id: string; at: number; title: string; log: Line[] }
export const CHATS = 'cortex.chats.v1', NOW = 'cortex.chat.now', LINES = 60
const SAME = 8 * 3600000 // a talk left alone for longer is over: the next question starts a new one
export const readChats = (): Chat[] => { try { const v = JSON.parse(localStorage.getItem(CHATS) ?? '[]') as Chat[]; return Array.isArray(v) ? v.filter((c) => c && Array.isArray(c.log)) : [] } catch { return [] } }
export const writeChats = (all: Chat[]): void => { for (let n = Math.min(all.length, 40); n >= 1; n = Math.floor(n / 2)) { try { localStorage.setItem(CHATS, JSON.stringify(all.slice(0, n))); return } catch { /* full: keep fewer */ } } try { if (!all.length) localStorage.setItem(CHATS, '[]') } catch { /* blocked */ } }
export const setNow = (id: string): void => { try { if (localStorage.getItem(NOW) !== id) localStorage.setItem(NOW, id) } catch { /* blocked */ } }
/** The talk that is going on, in whichever window. */
export const nowChat = (): Chat | undefined => { let id: string | null = ''; try { id = localStorage.getItem(NOW) ?? readChats()[0]?.id ?? '' } catch { /* blocked */ } const c = id ? readChats().find((x) => x.id === id) : undefined; return c && Date.now() - c.at < SAME ? c : undefined }
export const titleOf = (l: Line[]): string => (l.find((m) => m.me)?.me ?? 'Chat').replace(/\s+/g, ' ').slice(0, 90)
/** A question asked at the notch, with its answer: added to the talk that is going on, or the start of a new one. */
export function addAsked(q: string, a: Answer, typed?: string): void {
  const at = Date.now(), k = 'n' + at.toString(36) + Math.random().toString(36).slice(2, 6), all = readChats(), c = nowChat() ?? { id: 'c' + k.slice(1), at, title: '', log: [] }
  const log = [...c.log, { me: q, ...(typed ? { typed } : {}), k, via: 'notch' as const, at }, { a, k: k + 'a', via: 'notch' as const, at }].slice(-LINES); writeChats([{ ...c, at, title: c.title || titleOf(log), log }, ...all.filter((x) => x.id !== c.id)]); setNow(c.id)
}
/** What the notch added and this window does not have yet. */
export const newFrom = (c: Chat, had: Set<string>): Line[] => c.log.filter((m) => m.via === 'notch' && m.k && !had.has(m.k))
const words = (a?: Answer): string => (a?.text ?? '').replace(/\s+/g, ' ').trim()
/** The last lines, for the AI to know what "it" and "that" mean. */
export const tail = (n = 6): string => (nowChat()?.log ?? []).slice(-n).map((m) => m.me ?? words(m.a).slice(0, 300)).filter(Boolean).join('\n').slice(-1200)
/** The latest questions, newest first, each once. */
export function lastAsked(n = 4): { q: string; a?: Answer; at: number; via?: 'notch' }[] {
  const out: { q: string; a?: Answer; at: number; via?: 'notch' }[] = []
  for (const c of readChats().sort((x, y) => y.at - x.at)) for (let i = c.log.length - 1; i >= 0 && out.length < n; i--) { const m = c.log[i]!; if (m.me && !out.some((x) => x.q === m.me)) out.push({ q: m.me, a: c.log[i + 1]?.a, at: m.at ?? c.at, via: m.via }) }
  return out
}
