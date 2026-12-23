import { spawn } from 'node:child_process'
import { mkdir, readdir, readFile, readlink } from 'node:fs/promises'
import { openSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { change, DIR, exists, HOME, jobs, MAXSERVERS } from '../core.mjs'

const busyPort = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(true)); s.listen(p, '127.0.0.1', () => s.close(() => r(false))) })
async function freePort() { for (let p = 3101; p < 3160; p++) if (!jobs.some((j) => j.server?.port === p) && !await busyPort(p)) return p; throw new Error('No free port.') }
export const answers = async (p) => { try { return (await fetch(`http://127.0.0.1:${p}/`, { signal: AbortSignal.timeout(4000), headers: { accept: 'text/html' } })).status < 500 } catch { return false } }
/** Is the recorded process really our server? Its number may have been given to another program since. */
export async function mine(j) { if (!j.server) return false; try { const p = '/proc/' + j.server.pid; return await readlink(p + '/cwd') === j.folder && (await readFile(p + '/cmdline', 'utf8')).includes('vite') } catch { return false } }
const kill = (pid) => { try { process.kill(-pid, 'SIGTERM') } catch { try { process.kill(pid, 'SIGTERM') } catch {} } }
export async function serverOff(j) { if (await mine(j)) kill(j.server.pid); delete j.server; j.steps = j.steps.filter((s) => s.kind !== 'server'); change() }
/** A server that answers is not ready yet: the first page stays blank until its packages are prepared. So ask for the first scripts, and wait for that to finish. */
async function prepared(dir, port, gone, j) {
  const u = `http://127.0.0.1:${port}`, get = (p) => fetch(u + p, { signal: AbortSignal.timeout(90000) }).then((r) => r.text(), () => ''), seen = new Set(), s = j.steps.find((x) => x.kind === 'server')
  if (s) { s.note = 'Started. Preparing the first page, so it does not open blank.'; change() }
  const list = (t) => [...t.matchAll(/(?:from\s*|import\s*\(?\s*|src=)["'](\/(?!@)[^"'?]+(?:\?[^"']*)?)["']/g)].map((m) => m[1]).filter((x) => !seen.has(x) && seen.add(x))
  for (let i = 0; i < 120 && !gone() && !await exists(path.join(dir, 'node_modules', '.vite', 'deps', '_metadata.json')); i++) { if (!i) void get('/').then((h) => Promise.all(list(h).map(get))); await new Promise((r) => setTimeout(r, 1000)) }
  seen.clear(); let next = list(await get('/')); const end = Date.now() + 30000
  while (next.length && seen.size < 4000 && Date.now() < end && !gone()) { const found = []; for (let i = 0; i < next.length; i += 24) for (const t of await Promise.all(next.slice(i, i + 24).map(get))) found.push(...list(t)); next = found }
}
export default {
  // a server takes a minute or two to be ready: the next step only needs its address, so the list does not wait for it
  kind: 'server', late: true, outside: 'nothing: it listens on this computer only',
  does: `Starts the project's local server (Vite) in the job's folder, on a free port. At most ${MAXSERVERS} run at once.`,
  async run(j) {
    const dir = j.folder; if (!dir) throw new Error('No folder to run it in.')
    if (j.server && await mine(j)) return 'Already running at ' + j.server.url
    const on = (await Promise.all(jobs.filter((x) => x !== j && x.server && x.state !== 'gone').map(async (x) => (await mine(x)) && x))).filter(Boolean); if (on.length >= MAXSERVERS) throw new Error(`${on.length} servers are already running (${on.map((x) => x.title).join('; ')}). Stop one first, so the computer stays usable.`)
    const bin = path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), cfg = (await readdir(dir)).some((f) => /^vite\.config\./.test(f))
    if (!cfg || !await exists(bin)) { if (j.steps.some((s) => s.kind === 'claude')) { j.askServer = true; return 'Not a project I can start myself, so Claude is asked to start it.' } throw new Error(cfg ? 'Its packages are not installed.' : 'I only know how to start Vite projects. Ask for a Claude terminal and it can start this one.') }
    const port = await freePort(); await mkdir(DIR, { recursive: true }); const log = path.join(DIR, j.id + '.log'), fd = openSync(log, 'w', 0o600)
    const c = spawn(process.execPath, [bin, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: dir, detached: true, stdio: ['ignore', fd, fd], env: { PATH: process.env.PATH, HOME, LANG: process.env.LANG || 'C.UTF-8', VUE_APP_DO_NOT_USE_CACHE: 'true' } })
    let gone = false; c.on('exit', () => { gone = true }); c.on('error', () => { gone = true }); c.unref()
    j.server = { port, pid: c.pid, url: `http://localhost:${port}/`, at: Date.now() }; change()
    for (let i = 0; i < 120; i++) { if (gone) break; if (await answers(port)) { await prepared(dir, port, () => gone, j); if (gone) break; return j.server.url } await new Promise((r) => setTimeout(r, 1000)) }
    const tail = (await readFile(log, 'utf8').catch(() => '')).replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').slice(-4).join(' ').slice(0, 220); if (!gone) kill(c.pid); delete j.server; throw new Error('It did not start. ' + tail)
  },
}
