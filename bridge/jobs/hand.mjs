// What the service and the Cortex window hand to each other for the Ask AI.
//   give / take   notes, reminders and day lines the AI makes: the window files them in its own lists. Kept in a file until it took them, so none is lost
//   seen          what is open in Cortex right now, told by the window: what "this" means
//   lessons       sentences Cortex got wrong and what was meant; misses: what it could not do. Both stay on this computer
//   copied, page  what you copied last, and the page open in Chrome. Read only when the AI asks for it because your sentence points at it
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { D, DIR, str } from './core.mjs'
const load = (f) => { try { const l = JSON.parse(readFileSync(path.join(DIR, f), 'utf8')); return Array.isArray(l) ? l : [] } catch { return [] } }
const save = (f, l) => { try { mkdirSync(DIR, { recursive: true }); writeFileSync(path.join(DIR, f), JSON.stringify(l, null, 1), { mode: 0o600 }) } catch { /* kept while Cortex runs */ } }
let queue = load('hand.json')
export function give(x) { queue = [...queue, x].slice(-200); save('hand.json', queue); D.emit?.('hand', { n: queue.length }) }
/** Everything waiting, once: whoever takes it files it. */
export function take() { const l = queue; if (l.length) { queue = []; save('hand.json', queue) } return { ok: true, items: l } }

let here = null
export function saw(b) { const k = ['ticket', 'pr', 'person', 'terminal', 'screen'], open = (Array.isArray(b.open) ? b.open : []).filter((x) => k.includes(x?.k) && str(x.id)).slice(0, 6).map((x) => ({ k: x.k, id: str(x.id, 80), name: str(x.name, 120) })); here = { at: Date.now(), open }; return { ok: true } }
export const seen = () => (here && Date.now() - here.at < 3600000 ? here : null)

let lessons = load('lessons.json'), misses = load('misses.json')
export const learned = () => lessons
export function learn(said, meant) { const x = { said: str(said, 300), meant: str(meant, 300), at: Date.now() }; if (x.said.length < 3 || x.meant.length < 3) return false; lessons = [...lessons.filter((l) => l.said !== x.said), x].slice(-40); save('lessons.json', lessons); return true }
export function unlearn(i) { if (lessons[i]) { lessons = lessons.filter((_, n) => n !== i); save('lessons.json', lessons) } return lessons }
export function miss(said, why) { misses = [...misses.filter((m) => m.said !== said), { said: str(said, 600), why: str(why, 300), at: Date.now() }].slice(-100); save('misses.json', misses) }

const osa = (js, ms = 4000) => new Promise((done) => execFile('osascript', ['-l', 'JavaScript', '-e', js], { timeout: ms, maxBuffer: 2e6 }, (e, out) => done(e ? null : String(out).trim())))
// one long word with letters and digits mixed, or a key file: it may be a password, so it is not read out to anyone
const secret = (t) => /PRIVATE KEY|^(gh[pousr]_|sk-|xox|eyJ)/.test(t) || (!/\s/.test(t) && t.length >= 8 && t.length <= 200 && !/^(https?:|\/|~|#)/.test(t) && /[A-Za-z]/.test(t) && /\d/.test(t) && !/^[\w-]+\.[a-z]{2,5}$/i.test(t))
export async function copied() {
  let t = process.env.CORTEX_COPIED
  if (t === undefined) {
    if (process.env.CORTEX_TEST === '1' || process.platform !== 'darwin') return { ok: false, error: 'What was copied cannot be read here. Ask the lead to paste it.' }
    const r = await osa('ObjC.import("AppKit");const p=$.NSPasteboard.generalPasteboard,ty=ObjC.deepUnwrap(p.types)||[];ty.some(x=>/Concealed|Transient/.test(x))?"SECRET":"T"+(ObjC.unwrap(p.stringForType("public.utf8-plain-text"))||"")'); if (r === 'SECRET') return { ok: false, error: 'What was copied is marked as a password, so it was not read.' }; t = (r || '').slice(1)
  }
  t = t.trim(); if (!t) return { ok: false, error: 'Nothing is copied as text. Ask the lead to paste it.' }
  return secret(t) ? { ok: false, error: 'What was copied looks like a password or a key, so it was not read. Ask the lead to paste the text.' } : { ok: true, copied: t.slice(0, 4000), ...(t.length > 4000 ? { note: 'cut at 4000 characters' } : {}) }
}
export async function page() {
  if (process.env.CORTEX_TEST === '1' || process.platform !== 'darwin') return { ok: false, error: 'The browser cannot be read here.' }
  // the first time, macOS asks whether Cortex may do this
  const r = await osa('const c=Application("Google Chrome");if(!c.running())"";else{const t=c.windows[0].activeTab;JSON.stringify({title:t.title(),url:t.url()})}', 25000); let p = null; try { p = JSON.parse(r) } catch { /* not there, or not allowed */ }
  return p?.url ? { ok: true, title: str(p.title, 200), url: str(String(p.url).replace(/([?&#][^=&]*(?:token|code|key|secret|sig|session)[^=&]*=)[^&]*/gi, '$1…'), 500) } : { ok: false, error: 'Chrome is not open, or macOS has not allowed Cortex to read it (System Settings, Privacy and Security, Automation).' }
}
