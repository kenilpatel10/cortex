// Checks the link to DeskDive against a pretend one (fake-deskdive.mjs) that behaves like the official macOS build: node test/desk.mjs
// Nothing on this computer is looked at or touched.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const HERE = path.dirname(fileURLToPath(import.meta.url)), T = mkdtempSync(path.join(os.tmpdir(), 'cortex-desk-')), LOG = path.join(T, 'log'), PLAN = path.join(T, 'plan')
Object.assign(process.env, { DESKDIVE_BIN: path.join(HERE, 'fake-deskdive.mjs'), DESKDIVE_FAKE: '1', FAKE_DESK_LOG: LOG, FAKE_DESK_PLAN: PLAN }); writeFileSync(LOG, '')
const D = await import('../desk.mjs'), set = (o) => writeFileSync(PLAN, JSON.stringify(o)), log = () => readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
let mark = 0; const since = () => { const l = log(), r = l.slice(mark); mark = l.length; return r }, shots = (l) => l.filter((x) => x.name === 'desktop_observe').map((x) => x.a.monitor_id || 'all'), acts = (l) => l.filter((x) => x.name === 'desktop_act').map((x) => Object.keys(x.a.action)[0])
let bad = 0, n = 0; const ok = (name, cond, more) => { n++; if (cond) console.log('ok   ' + name); else { bad++; console.log('FAIL ' + name + (more ? '\n        ' + JSON.stringify(more).slice(0, 400) : '')) } }
const click = { do: 'click', x: 200, y: 200 }
try {
  set({}); let o = await D.deskOpen(); ok('it starts', o.ok, o); since()
  let p = await D.deskLook(); let s = shots(since()); ok('first look: one small picture of everything, then the screen with the window in front', p.ok && s.join() === 'all,right' && p.b.x === 1400, { s, p: { ...p, img: '' } })
  p = await D.deskLook({ settle: 0.5 }); s = shots(since()); ok('later looks ask for that screen alone', p.ok && s.length >= 2 && s.every((x) => x === 'right'), s)
  D.deskAnew(); let r = await D.deskAct(click), l = since(); ok('the first click of a request is not refused as stale', r.ok && acts(l).join() === 'move,click', { r, a: acts(l) })
  await D.deskAct({ do: 'move', x: 10, y: 10 }); since(); r = await D.deskAct(click); l = since(); ok('a click refused as stale is done again with a new picture, not failed', r.ok && acts(l).join() === 'click,click' && shots(l).join() === 'right', { r, a: acts(l), s: shots(l) })
  set({ timeout: 2 }); p = await D.deskLook(); ok('a capture that timed out twice is tried again', p.ok, { ...p, img: '' }); since()
  set({ timeout: 9 }); p = await D.deskLook(); ok('a capture that keeps failing is reported', !p.ok && /error 60/.test(p.why), { ...p, img: '' }); set({}); await D.deskLook(); since()
  set({ front: 'left' }); p = await D.deskLook(); s = shots(since()); ok('the window moved to the other screen: the look follows it', p.ok && p.b.x === 0 && s.join() === 'right,left', { s }); set({}); await D.deskLook(); since()
  set({ nothing: 1 }); r = await D.deskAct(click); let st = await D.deskState(); ok('a pause DeskDive made itself is told apart from you taking over', !r.ok && r.state === 'paused' && st === 'paused' && D.deskCause() === 'stuck', { r, st, c: D.deskCause() })
  const pid = log().at(-1).pid; set({}); since(); o = await D.deskResume(); st = await D.deskState(); l = since(); ok('resume really resumes, by starting DeskDive again', o.ok && st === 'ready' && l.some((x) => x.start !== undefined && x.pid !== pid), { o, st })
  r = await D.deskAct(click); ok('and the next click works without a new look', r.ok, r); since()
  set({ person: 1 }); r = await D.deskAct(click); await D.deskState(); ok('your hand on the mouse is reported as you', r.state === 'paused' && D.deskCause() === 'person', { r, c: D.deskCause() }); set({}); await D.deskResume()
  await D.deskHalt(); st = await D.deskState(); o = await D.deskOpen(); p = await D.deskLook(); ok('after Stop, the next task can see the screen again', st === 'terminated' && o.ok && p.ok, { st, o, why: p.why })
} catch (e) { bad++; console.log('FAIL the test itself: ' + (e.stack || e)) }
D.deskClose(); rmSync(T, { recursive: true, force: true }); console.log(`\n${n - bad} of ${n} passed.`); setTimeout(() => process.exit(bad ? 1 : 0), 600)
