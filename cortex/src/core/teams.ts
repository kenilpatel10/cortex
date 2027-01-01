import { store } from './store'
import { myItems } from './triage'
import { pushLocal } from './notify'
import { openUrl } from './actions'
import { postJson } from './http'

/** Teams in Cortex: the chat list from the last snapshot, kept fresh by Teams' own desktop notifications. Read only. */
/** level, why, ask: how serious Cortex judged it (0 nothing, 1 later, 2 needs you, 3 urgent), in a few words, and what you could ask Cortex to do. */
interface Raw { id: string; at: number; title: string; text: string; cid?: string; tag?: boolean; level?: number; why?: string; ask?: string }
export interface Chat { id: string; name: string; at: number; text: string; who: string; unread: number; direct: boolean; tagged: boolean; star: boolean; mute: boolean; why: string[]; score: number; url: string; live: boolean }
interface State { ok: boolean; triage?: boolean; at: number; on: boolean; hearing: boolean; helper?: boolean; helperDir?: string; helperOld?: boolean; error?: string; chats: { id: string; name: string; at: number; text: string; unread: boolean; tag?: boolean }[]; live: Raw[] }
const rang = new Map<string, number>()
let st: State | null = null; const ls = new Set<() => void>()
export const teams = () => st
export const onTeams = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
const KEY = 'cortex.teams.prefs'; interface P { star: string[]; mute: string[]; seen: Record<string, number>; told: number }
const prefs = (): P => { try { return { star: [], mute: [], seen: {}, told: 0, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { star: [], mute: [], seen: {}, told: 0 } } }
const setP = (p: Partial<P>) => { try { localStorage.setItem(KEY, JSON.stringify({ ...prefs(), ...p })) } catch { /* private mode */ } ls.forEach((f) => f()) }
const flip = (a: string[], x: string) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x].slice(-60))
export const starChat = (k: string) => setP({ star: flip(prefs().star, k), mute: prefs().mute.filter((x) => x !== k) })
export const muteChat = (k: string) => setP({ mute: flip(prefs().mute, k), star: prefs().star.filter((x) => x !== k) })

const URGENT = /\b(urgent(ly)?|asap|immediate(ly)?|right away|blocker|blocked|stuck|outage|down|not working|escalat\w*|production|critical|deadline|today itself|eod|p1|sev ?1)\b/i
const ASKS = /\b(please|pls|plz|kindly|need you|can you|could you|waiting (for|on) you|approve|approval|confirm|your (input|view|review))\b/i
const CUSTOMER = /\b(bank|client|customer|outage)\b/i
/** Why a message matters, in plain words. Three points or more counts as important. */
/** A name inside a pattern, with its signs taken literally ("C++", "(QA)"). */
export const rxEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function weigh(chat: { name: string; direct: boolean; star: boolean }, text: string, tag = false): { score: number; why: string[]; tagged: boolean } {
  if (/^You:/.test(text)) return { score: 0, why: [], tagged: false }
  const o = store.get('org'), me = (o?.me ?? '').split(' ')[0] ?? '', why: string[] = []; let s = 0; const add = (n: number, w: string) => { s += n; why.push(w) }
  if (chat.star) add(3, 'Starred chat')
  const named = me.length > 2 && new RegExp(`\\b${rxEsc(me)}\\b`, 'i').test(text) && !chat.direct, tagged = tag || named || (!chat.direct && /\bmentioned you\b/i.test(chat.name + ' ' + text))
  if (tagged) add(4, tag ? 'Tagged you' : 'Mentions you'); else if (/\b(everyone|@all|@team)\b/i.test(text)) add(1, 'To everyone')
  if (chat.direct) { add(3, 'Sent to you'); if (/\?/.test(text)) add(1, 'A question') } else if (/\?/.test(text) && s) add(1, 'A question')
  if (URGENT.test(text)) add(2, 'Sounds urgent'); if (ASKS.test(text)) add(2, 'Needs something')
  for (const id of new Set([...text.matchAll(/\b(\d{3,6})\b/g)].map((m) => m[1]!))) { const p = o?.prs.find((x) => x.id === id); if (p && (p.needsMe || o?.members.find((m) => m.id === p.authorId)?.name === o?.me)) { add(2, `About PR #${id}`); break } if (myItems().some((x) => x.id === id)) { add(2, `About your ticket ${id}`); break } }
  if (CUSTOMER.test(chat.name)) add(1, 'Customer chat')
  return { score: s, why, tagged }
}
/** Words that earned the highlight, for marking in the text. */
export const HOT = () => { const me = rxEsc((store.get('org')?.me ?? '').split(' ')[0] || '\u0000'); return new RegExp(`\\b(${me}|everyone|${URGENT.source.slice(3, -3)}|please|pls|approve|approval|confirm)\\b`, 'gi') }
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** A notice's title is a person, a chat, or "person in chat" in some form: find the chat it belongs to. */
const match = (title: string) => { const t = norm(title), cs = st?.chats ?? []; return cs.find((c) => norm(c.name) === t) ?? cs.filter((c) => c.id.endsWith('@thread.v2') && norm(c.name).length > 4 && t.includes(norm(c.name))).sort((a, b) => b.name.length - a.name.length)[0] }
export const isImportant = (c: Chat) => c.score >= 3 && !c.mute
export function chats(): Chat[] {
  if (!st) return []; const p = prefs(), by = new Map<string, Chat>()
  const mk = (id: string, name: string): Chat => { const key = id || 'n:' + norm(name); return { id: key, name, at: 0, text: '', who: '', unread: 0, direct: id ? /@unq\.gbl/.test(id) : !/ in |,|\|/.test(name), tagged: false, star: p.star.includes(key), mute: p.mute.includes(key), why: [], score: 0, live: false, url: id ? `https://teams.cloud.microsoft/l/chat/${encodeURIComponent(id).replace(/%3A/g, ':').replace(/%40/g, '@')}/conversations` : 'https://teams.cloud.microsoft/' } }
  const weighIn = (c: Chat, text: string, tag = false) => { const w = weigh(c, text, tag); c.tagged ||= w.tagged; if (w.score >= c.score) { c.score = w.score; c.why = w.why } }
  for (const c of st.chats) { const x = mk(c.id, c.name); x.at = c.at; x.text = c.text; if (c.unread && c.at > (p.seen[x.id] ?? 0)) { x.unread = 1; weighIn(x, c.text, c.tag) } by.set(x.id, x) }
  const judged = new Set<string>()
  for (const m of [...st.live].reverse()) {
    const c = st.chats.find((z) => z.id === m.cid) ?? match(m.title), k = c?.id ?? 'n:' + norm(m.title), x = by.get(k) ?? mk('', m.title); by.set(k, x); if (m.at < x.at - 60000) continue
    x.at = m.at; x.live = true; x.who = c && norm(c.name) !== norm(m.title) ? m.title : ''; x.text = m.text; if (m.at > (p.seen[k] ?? 0)) { x.unread = x.unread && x.live ? x.unread + 1 : 1
      // a message the service judged carries its own weight: a greeting counts for nothing even when sent straight to you
      if (m.level === undefined) weighIn(x, m.text, m.tag); else { if (!judged.has(k)) { judged.add(k); x.score = x.star ? 3 : 0; x.why = x.star ? ['Starred chat'] : [] } const sc = m.level >= 2 ? m.level + 1 : 0; x.tagged ||= !!m.tag; if (sc > x.score) { x.score = sc; x.why = [m.level === 3 ? 'Urgent' : 'Needs you', m.why ?? ''].filter(Boolean) } }
    }
  }
  return [...by.values()].sort((a, b) => b.at - a.at)
}
export const teamsCount = () => chats().filter((c) => c.unread && isImportant(c)).length
export const seenChat = (id: string) => setP({ seen: Object.fromEntries(Object.entries({ ...prefs().seen, [id]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, 120)) })
/** Send by itself after the countdown? On unless you switch it off on a card. */
export const autoSend = () => localStorage.getItem('cortex.teams.auto') !== '0'
export const setAutoSend = (on: boolean) => { try { localStorage.setItem('cortex.teams.auto', on ? '1' : '0') } catch { /* private mode */ } }
export const seenAll = () => setP({ seen: { ...prefs().seen, ...Object.fromEntries(chats().map((c) => [c.id, Date.now()])) } })
const post = (b: unknown) => postJson('/api/teams', b).then((r) => r.json() as Promise<{ ok: boolean; why?: string }>).catch(() => ({ ok: false, why: 'bridge' }))
/** Go to a chat in the Teams tab that is already open; only when there is none (or no helper), open a new one. */
export async function openChat(id: string): Promise<void> { const c = chats().find((x) => x.id === id); if (c) seenChat(id); const k = c ?? chats()[0]; if (st?.helper && k && !k.id.startsWith('n:') && (await post({ do: 'open', id: k.id })).ok) return; openUrl(c?.url ?? 'https://teams.cloud.microsoft/') }
const WHY: Record<string, string> = { nohelper: 'The Chrome helper is not connected.', notab: 'Teams is not open in Chrome.', reload: 'Reload your Teams tab once, then try again.', notlisted: 'That chat is not in the Teams list.', notfound: 'Teams did not open that chat, so nothing was sent. Press Open chat, then Try again.', wrongchat: 'Teams did not open the right chat, so nothing was sent.', nobox: 'I could not find the message box.', draft: 'You have an unfinished message in that chat. Nothing was sent.', typing: 'Teams did not accept the text. Nothing was sent.', nobutton: 'The send button did not appear. Nothing was sent.', notsent: 'Teams did not take the click. Nothing was sent, and I cleared the box.', unsure: 'I could not confirm it was sent. Check the chat in Teams before trying again.', unknownchat: 'I do not know that chat.', bridge: 'The bridge is not reachable.' }
/** Send one message you have approved. The helper checks the chat's name again before it presses Send. */
export async function sendChat(id: string, text: string): Promise<{ ok: boolean; why: string }> { const r = await post({ do: 'send', id, text }); if (r.ok) seenChat(id); return { ok: r.ok, why: r.ok ? '' : WHY[r.why ?? ''] ?? `It did not work (${r.why ?? 'unknown'}).` } }
const near = (a: string, b: string): number => { const d = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { let p = d[0]!; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]!; d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t } } return d[b.length]! }
/** Is this a request to message someone? Returns the part after the verb. Forgives typing slips ("mesage rakshit on teams to ..."). */
export function messageIntent(said: string): string | null {
  const s = said.trim().replace(/^(?:hey |hi |ok |okay |please |pls |can you |could you |cortex[, ]+)+/i, '').replace(/\s*\b(?:on|in|via|over|through|thru)\s+(?:ms\s+|microsoft\s+)?teams?\b\s*/i, ' ').trim(), w = s.split(/\s+/), v = (w[0] ?? '').toLowerCase().replace(/[^a-z]/g, ''), isMsg = (x: string) => { const t = x.toLowerCase().replace(/[^a-z]/g, ''); return /^(msg|dm)$/.test(t) || (t.length >= 5 && t.length <= 9 && near(t, 'message') <= 2) }
  if (w.length < 2) return null; const rest = (n: number) => w.slice(n).join(' ')
  if (isMsg(v)) return rest(/^to$/i.test(w[1]!) ? 2 : 1)
  if (/^(tell+|ping|pign|text|inform|notify|nudge|update)$/.test(v)) return rest(1); if (/^(reply|write)$/.test(v) && /^to$/i.test(w[1]!)) return rest(2)
  const know = /^let\s+(.+?)\s+know\b[\s,:]*(?:that\b)?\s*(.*)$/i.exec(s); if (know) return `${know[1]} ${know[2]}`
  const say = /^say\s+(.+?)\s+to\s+([\p{L}]+(?:\s+[\p{L}]+)?)[.!]*$/iu.exec(s); if (say) return `${say[2]} : ${say[1]}`
  if (v === 'remind' && !/^me$/i.test(w[1]!)) return rest(1)
  if (v === 'ask' || v === 'aks' || v === 'askk') return rest(1) // only becomes a message when the next word is someone in your Teams chats
  if (v === 'send') { const k = w.findIndex((x, i) => i > 0 && i < 6 && isMsg(x)); if (k < 0) return null; const a = w.slice(k + 1); if (/^to$/i.test(a[0] ?? '')) return a.slice(1).join(' '); const who = w.slice(1, k).filter((x) => !/^(a|an|the|teams|this)$/i.test(x)); return who.length ? [...who, ...a].join(' ') : a.join(' ') } // "send a message to X ..." and "send X a message ..."
  return null
}
/** "krinal please check 730" → who, and what to say. More than one match is returned so you can choose. */
export function readMessage(rest: string): { to: Chat[]; text: string; exact: boolean } | null {
  const all = chats().filter((c) => !c.id.startsWith('n:')), r = rest.trim().replace(/^(?:to|in|the)\s+/i, ''), low = r.toLowerCase(), cut = (n: number) => r.slice(n).replace(/^\s*(?:(?:chat|group)\b)?\s*[:,-]?\s*(?:(?:that|saying|to say)\b)?\s*/i, '').trim()
  const edge = (n: string) => low.startsWith(n) && !/[\p{L}\p{N}'’]/u.test(low[n.length] ?? ' ')
  const full = all.filter((c) => edge(c.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0]; if (full) return { to: [full], text: cut(full.name.length), exact: true }
  const w = /^[\p{L}\p{N}&-]+/u.exec(low)?.[0] ?? ''; if (w.length < 2 || /['’]/.test(low[w.length] ?? '')) return null
  const first = all.filter((c) => c.direct && c.name.toLowerCase().split(/\s+/)[0] === w); if (first.length) return { to: first, text: cut(w.length), exact: first.length === 1 }
  if (w.length >= 5) { const c = all.filter((x) => x.direct).map((x) => [x, near(w, x.name.toLowerCase().split(/\s+/)[0]!)] as const).filter((x) => x[1] <= (w.length >= 7 ? 2 : 1) && w !== x[0].name.toLowerCase().split(/\s+/)[0]! + 's').sort((a, b) => a[1] - b[1]); if (c.length) return { to: c.filter((x) => x[1] === c[0]![1]).map((x) => x[0]), text: cut(w.length), exact: false } } // a slip in the name
  const two = all.filter((c) => !c.direct && c.name.toLowerCase().replace(/^the /, '').startsWith(w)); return two.length ? { to: two.slice(0, 4), text: cut(w.length), exact: false } : null
}

export async function pullTeams(b?: unknown): Promise<void> {
  try {
    const r = await (b ? postJson('/api/teams', b) : fetch('/api/teams', { cache: 'no-store' })); if (!r.ok) return
    const first = !st; st = (await r.json()) as State; const p = prefs(), top = Math.max(0, ...st.live.map((m) => m.at))
    if (!st.triage && (!first || p.told)) for (const m of st.live.filter((x) => x.at > Math.max(p.told, Date.now() - 6e5)).reverse()) { // important ones speak up in the notch; the rest wait quietly in the list
      const c = st.chats.find((z) => z.id === m.cid) ?? match(m.title), ch = chats().find((x) => x.id === (c?.id ?? 'n:' + norm(m.title))); if (!ch || ch.mute) continue; const w = weigh(ch, m.text, m.tag); if (w.score < 3) continue
      // a run of messages in one chat pops up once; the rest are counted quietly. A tag always pops up.
      const again = Date.now() - (rang.get(ch.id) ?? 0) < (ch.direct ? 45000 : 120000) && !w.tagged; if (!again) rang.set(ch.id, Date.now())
      pushLocal({ type: again ? 'teams.more' : 'teams.msg', tone: w.why.includes('Sounds urgent') ? 'bad' : 'warn', title: w.tagged ? `You were tagged in ${ch.name}` : ch.direct ? `${ch.name} sent you a message` : m.title, body: m.text, key: ch.id, lines: [w.why.join(' · '), 'Click to open this chat in Teams'] })
    }
    if (top > p.told) setP({ told: top }); else ls.forEach((f) => f())
  } catch { /* bridge offline */ }
}
export function startTeams() { void pullTeams(); addEventListener('cortex:teams', () => void pullTeams()); setInterval(() => void pullTeams(), 60000) }
