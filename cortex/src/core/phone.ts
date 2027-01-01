import { addNote, addReminder, onMemory, reminders } from './memory'
import { onAlert } from './notify'
import { onWater, setWater, water } from './water'
import { postJson } from './http'
/** The computer's side of the phone link: keeps water equal on both, and files what you captured on the phone. Only talks to the bridge, and only while the link is on. */
export interface Phone { /** How many phones get notifications while their app is closed. */ push?: number; on: boolean; work?: boolean; /** What was asked on the phone and here, newest last. */ talk?: { at: number; by: string; you: string; say: string }[]; /** May a phone start and steer a task on this computer's screen. */ desk?: boolean; /** The secure address that works away from home, when Tailscale is set up. */ away?: string; /** Tailscale on this computer: none, off (there, not serving the phone page) or on. */ ts?: 'none' | 'off' | 'on'; port?: number; error?: string; code: string | null; until?: number; phones: { id: string; name: string; at: number; seen: number }[]; water: { n: number; date: string; goal: number; last: number } | null; seq: number; inbox: { id: string; kind: 'note' | 'idea' | 'remind' | 'log' | 'plan'; t: string; at?: number }[] }
const call = async (b?: unknown): Promise<Phone | null> => { try { const r = await (b ? postJson('/api/phone', b) : fetch('/api/phone', { cache: 'no-store' })); return r.ok ? ((await r.json()) as Phone) : null } catch { return null } }
let seq = -1, on = false, work = false, mine = ''
const key = () => { const w = water(); return `${w.date}|${w.n}|${w.goal}` }
const push = async () => { if (!on || key() === mine) return; mine = key(); const w = water(), p = await call({ water: { n: w.n, date: w.date, goal: w.goal, last: w.last } }); if (p) seq = p.seq }
/** Your reminders go to the bridge, so they can ring on the phone while its app is closed. Sent only when the list changed. */
let remKey = ''
const pushRem = async () => { if (!on) { remKey = ''; return } const l = reminders().map(({ id, at, t }) => ({ id, at, t })), k = JSON.stringify(l); if (k === remKey) return; remKey = k; await call({ reminders: l }) }
export const phone = call
export async function pullPhone(): Promise<Phone | null> {
  const p = await call(); if (!p) return null; const was = on; on = p.on; work = on && !!p.work; if (!on) return p
  if (!was || !p.water || p.water.date !== water().date) { mine = ''; await push() } else if (p.seq !== seq) { seq = p.seq; if (p.water.n !== water().n) { mine = `${p.water.date}|${p.water.n}|${water().goal}`; setWater({ n: p.water.n, last: p.water.last }) } }
  if (p.inbox.length) { for (const x of p.inbox) { if (x.kind === 'log' || x.kind === 'plan') dispatchEvent(new CustomEvent('cortex:log', { detail: { text: x.t, run: true, mode: x.kind } })); else if (x.kind === 'remind' && x.at) addReminder({ id: x.id, at: x.at, t: x.t }); else addNote(x.t, x.kind === 'idea') } await call({ took: p.inbox.map((x) => x.id) }) }
  void pushRem(); return p
}
/** What you say on the phone is turned into text here, by the speech engine of this computer. The recording is held in memory, used once and dropped. */
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function hear(buf: ArrayBuffer): Promise<{ text?: string; error?: string }> {
  let a: Float32Array
  try { const b = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(buf); a = new Float32Array(b.getChannelData(0)); for (let c = 1; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < a.length; i++) a[i]! += d[i]! } if (b.numberOfChannels > 1) for (let i = 0; i < a.length; i++) a[i]! /= b.numberOfChannels } catch { return { error: 'Your computer could not read that recording.' } }
  if (a.length < 4000) return { error: 'I did not hear anything.' }
  return (await import('../voice/voice')).transcribe(a)
}
async function ear() {
  for (;;) {
    if (!work) { await nap(4000); continue }
    try {
      const r = await fetch('/api/phone/voice', { headers: { 'x-lead-hub': '1' }, cache: 'no-store' }); if (r.status !== 200) { if (r.status !== 204) await nap(5000); continue }
      const id = r.headers.get('x-voice-id'), o = await hear(await r.arrayBuffer()).catch(() => ({ error: 'The speech engine did not start.' } as { text?: string; error?: string }))
      await call({ heard: { id, text: (o.text ?? '').trim(), error: o.error ?? '' } })
    } catch { await nap(5000) }
  }
}
export function startPhone() { void ear(); onWater(() => void push()); onMemory(() => void pushRem()); onAlert((n) => { if (on) void call({ notify: { title: n.title, body: n.body, tag: n.id } }) }) // what rings here also goes to the phone
  void pullPhone(); let n = 0; setInterval(() => { if (on || ++n % 6 === 0) void pullPhone() }, 5000) }
