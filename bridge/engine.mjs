// The program that keeps terminal sessions running, without the Hivemind window. It ships inside Hivemind, has no window and no Dock icon, and outlives whoever started it.
// Cortex starts it when nothing else has. Opening the Hivemind app later is fine: it finds this same program, of its own version, and uses it.
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, unlinkSync } from 'node:fs'

const HOME = os.homedir(), MAC = process.platform === 'darwin'
export const APP = [path.join(HOME, '.hivemind-app', 'hivemind.app'), '/Applications/hivemind.app'].find((p) => existsSync(p)) || ''
const BIN = APP && path.join(APP, 'Contents', 'MacOS', 'hivemind'), JS = APP && path.join(APP, 'Contents', 'Resources', 'app.asar', 'out', 'main', 'pty-daemon.js')
export const canStart = () => (MAC ? !!APP : true)
/** The settings of this program that must not reach a session or the engine. */
export const cleanEnv = (more = {}) => { const e = {}; for (const [k, v] of Object.entries(process.env)) if (!/^(CLAUDE|HIVEMIND|HIVE_|CORTEX|npm_|ELECTRON|VSCODE|NODE_OPTIONS$|GIT_|PORT$|AI_AGENT$)/i.test(k)) e[k] = v; return { ...e, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: e.LANG || 'en_US.UTF-8', ...more } }
/** 'up' answers, 'gone' nobody listens there, 'busy' somebody may: only 'gone' allows a new one. */
export const engineState = (sock) => new Promise((r) => { const s = net.connect(sock), end = (v) => { clearTimeout(t); s.destroy(); r(v) }, t = setTimeout(() => end('busy'), 2500); s.once('connect', () => end('up')); s.once('error', (e) => end(/ENOENT|ECONNREFUSED/.test(e.code || '') ? 'gone' : 'busy')) })
/** Its version mark, worked out as the app does. The app replaces an engine with another mark, so a wrong one would restart your sessions. */
const mark = () => new Promise((r) => execFile(BIN, ['-e', "process.stdout.write(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).update(process.versions.electron).digest('hex').slice(0,16))", JS], { env: cleanEnv({ ELECTRON_RUN_AS_NODE: '1' }), timeout: 15000 }, (e, o) => r(!e && /^[0-9a-f]{16}$/.test(o) ? o : '')))
let going = null, last = 0
export function startEngine(sock, sh) {
  return (going ??= (async () => {
    const st = await engineState(sock); if (st === 'up') return { ok: true, was: true }; if (st === 'busy') return { ok: false, error: 'The engine is there but does not answer yet. Try again in a moment.' }
    if (!canStart()) return { ok: false, error: 'Hivemind is not installed where Cortex looks for it. Its engine runs the sessions, its window is not needed.' }
    last = Date.now()
    if (MAC) {
      const b = await mark(), hn = path.join(HOME, '.hivemind-app', 'hive-net'); mkdirSync(path.dirname(sock), { recursive: true })
      // a socket file nobody listens on is left by an engine that was ended hard
      if (await engineState(sock) === 'gone' && existsSync(sock)) try { unlinkSync(sock) } catch { /* the engine says so itself */ }
      const p = spawn(BIN, [JS, sock], { detached: true, stdio: 'ignore', cwd: HOME, env: cleanEnv({ ELECTRON_RUN_AS_NODE: '1', ...(b ? { HIVEMIND_DAEMON_BUILD: b } : {}), ...(existsSync(hn) ? { HIVEMIND_HIVE_NET: hn } : {}) }) }); p.on('error', () => { /* seen below: it does not answer */ }); p.unref()
    } else await sh('hive', ['daemon', 'start'], undefined, 15000)
    for (let i = 0; i < 60; i++) { if (await engineState(sock) === 'up') return { ok: true }; await new Promise((r) => setTimeout(r, 100)) }
    return { ok: false, error: 'The engine did not start.' }
  })().finally(() => { going = null }))
}
/** For the quiet checks: no more than one try in 15 seconds. */
export const keepEngine = async (sock, sh) => (Date.now() - last < 15000 ? { ok: false } : startEngine(sock, sh))
