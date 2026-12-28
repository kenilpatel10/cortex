#!/usr/bin/env node
// A pretend DeskDive for test/desk.mjs: it speaks the same pipe and behaves like the official macOS build where that matters.
// Two screens; a capture of everything, or the first capture after a start, can time out; "resume" only reports and never clears a pause;
// it forgets the caller's picture when the picture changes from one screen to another, and after a move. Every call is written to FAKE_DESK_LOG.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import readline from 'node:readline'
const LOG = process.env.FAKE_DESK_LOG, PLAN = process.env.FAKE_DESK_PLAN, plan = () => (existsSync(PLAN) ? JSON.parse(readFileSync(PLAN, 'utf8')) : {}), use = (k) => { const j = plan(); if (!j[k]) return false; j[k]--; writeFileSync(PLAN, JSON.stringify(j)); return true }
const note = (o) => appendFileSync(LOG, JSON.stringify({ pid: process.pid, ...o }) + '\n')
const MON = [{ id: 'left', primary: true, bounds: { x: 0, y: 0, width: 1400, height: 900 } }, { id: 'right', bounds: { x: 1400, y: 0, width: 1400, height: 900 } }]
let state = 'ready', cause = null, obs = 0, src = '', known = new Set(), pic = 0
const out = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'), err = (id, message, data) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message, ...(data ? { data } : {}) } }) + '\n')
const text = (id, d, img) => out(id, { content: [{ type: 'text', text: JSON.stringify(d) }, ...(img ? [{ type: 'image', data: img }] : [])] })
const blocked = (id) => err(id, `Action rejected: session is currently ${state}.`, { state })
note({ start: process.argv.slice(2).join(' ') })
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  const j = JSON.parse(l); if (j.method === 'initialize') return out(j.id, {}); if (j.method !== 'tools/call') return
  const { name, arguments: a } = j.params; note({ name, a, state })
  if (name === 'session_status') return text(j.id, { state, pause_cause: cause })
  if (name === 'session_stop') { state = 'terminated'; return text(j.id, { state }) }
  // the official build: a read-only check
  if (name === 'session_resume') return state === 'paused' || state === 'terminated' ? blocked(j.id) : text(j.id, { state })
  if (name === 'desktop_observe') {
    if (state !== 'ready') return blocked(j.id)
    if (use('timeout')) return err(j.id, 'Desktop operation failed: ScreenCaptureKit capture (error 60)')
    const m = MON.find((x) => x.id === a.monitor_id), key = a.monitor_id || 'all'; if (a.monitor_id && !m) return err(j.id, 'Unknown monitor')
    if (key !== src) known.clear(); src = key; known.add(++obs); const b = m ? m.bounds : { x: 0, y: 0, width: 2800, height: 900 }, w = (a.max_size || [2800, 1800])[0]
    const front = plan().front || 'right', fm = MON.find((x) => x.id === front)
    return text(j.id, { observation_id: obs, width: w, height: Math.round(w * b.height / b.width), bounds: b, monitors: MON, pointer: { point: { x: 0.1, y: 0.1 } }, active_window: { id: 'w1', title: 'A window', bounds: { x: fm.bounds.x + 100, y: 100, width: 800, height: 600 } } }, 'pic' + (plan().moving ? ++pic : 0) + key + w)
  }
  if (name === 'desktop_act') {
    if (state !== 'ready') return blocked(j.id)
    if (use('nothing')) { state = 'paused'; cause = 'no_progress'; return blocked(j.id) }
    if (use('person')) { state = 'paused'; cause = 'physical_takeover'; return blocked(j.id) }
    if (!known.has(obs)) return out(j.id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ status: 'failed', reason: 'Stale observation' }) }] })
    // it takes a picture of its own after a move, and with that forgets the caller's
    if (a.action.move) known.clear()
    return text(j.id, { status: 'done' })
  }
  err(j.id, 'no such tool')
})
