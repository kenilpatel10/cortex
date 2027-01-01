// The key of a run (key.mjs), against a service of its own with nothing real behind it:  node test/key.mjs
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'
const HERE = path.dirname(fileURLToPath(import.meta.url)), T = mkdtempSync(path.join(os.tmpdir(), 'key-')), K = randomBytes(32).toString('hex'), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const free = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const start = async (first) => { const port = await free(), p = spawn(process.execPath, [path.join(HERE, '..', 'bridge.mjs'), '--port', String(port)], { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, CORTEX_KEYED: '1', CORTEX_TEST: '1', CORTEX_DRIVE_FAKE: '1', CORTEX_DIR: T, CORTEX_CAPS: '', CORTEX_PHONE_PORT: String(await free()), CORTEX_TEAMS_FILE: path.join(T, 'teams.json'), LRH_URL: 'http://127.0.0.1:9' } }); p.stdin.on('error', () => {}); p.stdin.write(first + '\n'); return { p, B: `http://127.0.0.1:${port}` } }
let n = 0, bad = 0; const is = (name, got, want) => { n++; if (got !== want) { bad++; console.log(`FAIL  ${name}: got ${got}, want ${want}`) } }
const a = await start(K), ask = (p, o = {}) => { const c = new AbortController(); return fetch(a.B + p, { ...o, signal: AbortSignal.any([c.signal, AbortSignal.timeout(20000)]) }).then((r) => { c.abort(); return r.status }) }
try {
  for (let i = 0; i < 80; i++) { try { await ask('/api/conn'); break } catch { await sleep(200) } }
  const H = { 'content-type': 'application/json', 'x-lead-hub': '1' }, P = (h) => ({ method: 'POST', headers: { ...H, ...h }, body: '{}' })
  for (const p of ['/api/picked', '/api/drive', '/api/phone', '/api/jobs', '/api/term/write', '/api/deck/start', '/api/setup', '/api/ask']) { is('no key, POST ' + p, await ask(p, P()), 403); is('wrong key, POST ' + p, await ask(p, P({ 'x-cortex-key': K.replace(/^./, (c) => (c === '0' ? '1' : '0')) })), 403) }
  for (const p of ['/api/drive', '/api/phone', '/api/phone/health', '/api/events']) { is('no key, GET ' + p, await ask(p, { headers: H }), 403); is('key, GET ' + p, await ask(p, { headers: { ...H, 'x-cortex-key': K } }), 200) }
  for (const p of ['/api/picked', '/api/drive', '/api/phone']) is('key, POST ' + p, await ask(p, P({ 'x-cortex-key': K })), 200)
  is('the key alone does not let a web page in', await ask('/api/drive', { method: 'POST', headers: { 'x-cortex-key': K }, body: '{}' }), 403)
  is('ordinary reading', await ask('/api/setup'), 200)
  is('the helper in Chrome', await ask('/api/signin/pending', { headers: { ...H, 'x-helper': '1.0.0' } }), 200)
  const env = await new Promise((r) => { let o = ''; const q = spawn('ps', ['-E', '-ww', '-o', 'command=', '-p', String(a.p.pid)]); q.stdout.on('data', (c) => (o += c)); q.on('close', () => r(o)); q.on('error', () => r('')) }); is('the key is not in the process list', env.includes(K), false)
  const b = await start('not a key'); is('no good key: it does not open', await new Promise((r) => { b.p.on('exit', r); setTimeout(() => { b.p.kill(); r('still open') }, 8000) }), 1)
} finally { a.p.kill(); await sleep(300); rmSync(T, { recursive: true, force: true }) }
console.log(`key: ${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0)
