// The Terminals workspace. Hivemind's own terminal service keeps every session running; Cortex is the window onto it:
//   live screens   one connection per Cortex window carries every open pane (a browser allows only a few at once), typing and sizes go back the same way
//   sessions       agents and plain shells, their state the moment it changes, start / close / rename / sleep / connect
//   the project    files, a small editor, changes with staging and commits, and search, for the folder a session works in
// Only folders that are your projects, or that a running session is in, can be read or written. Nothing here goes through a shell except the shells you open yourself.
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { mkdir, open, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { HIVE_DIR } from './hive-dir.mjs'
import { canStart, cleanEnv, keepEngine, startEngine } from './engine.mjs'
import { projects } from './jobs/local.mjs'
import { MODELS, DECKMODES, cleanName, termNew, termSessions } from './terms.mjs'

const CDIR = process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex'), SOCK = process.env.CORTEX_PTY_SOCK || path.join(HIVE_DIR, 'pty-daemon.sock'), STORE = path.join(CDIR, 'deck.json')
const ID = /^(?:hm:tile-[a-z0-9-]+|cx-[a-z0-9-]+)$/i, OWN = /^cx-/, UUID = /^[0-9a-f-]{36}$/i
// tests bring their own pretend service: nothing real is started for them
const AUTO = process.env.CORTEX_ENGINE === '1' || (!process.env.CORTEX_PTY_SOCK && !process.env.CORTEX_TEST)
const parse = (r) => { try { return JSON.parse(r.out) } catch { return {} } }
const num = (v, lo, hi, d) => { const n = Math.round(Number(v)); return n >= lo && n <= hi ? n : d }
let own = {}; try { own = JSON.parse(readFileSync(STORE, 'utf8')) || {} } catch { /* none yet */ }
// what the Hivemind app last said about its own sessions, so they keep their names and projects while it is closed
const SEEN = path.join(CDIR, 'deck-seen.json'); let seen = {}, seenAs = ''; try { seenAs = readFileSync(SEEN, 'utf8'); seen = JSON.parse(seenAs) || {} } catch { /* none yet */ }
const keepSeen = () => { const t = JSON.stringify(seen); if (t === seenAs) return; seenAs = t; try { mkdirSync(CDIR, { recursive: true }); writeFileSync(SEEN, t, { mode: 0o600 }) } catch { /* only names */ } }
const keepOwn = () => { try { mkdirSync(CDIR, { recursive: true }); writeFileSync(STORE, JSON.stringify(own, null, 1), { mode: 0o600 }) } catch { /* names are lost, sessions are not */ } }

// ---------- the terminal service ----------
/** A connection to the terminal service: one JSON message a line, both ways. */
function wire(onMsg, onEnd) {
  const s = net.connect(SOCK); let buf = '', up = false; const q = []
  const w = (m) => { const l = JSON.stringify(m) + '\n'; if (up) s.write(l); else q.push(l) }
  s.setEncoding('utf8'); s.on('connect', () => { up = true; for (const l of q.splice(0)) s.write(l) })
  s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let m; try { m = JSON.parse(l) } catch { continue } onMsg(m) } })
  s.on('error', () => { /* close follows */ }); s.on('close', () => onEnd())
  return { w, end: () => s.destroy() }
}
/** The one connection that listens for what every session is doing. */
const mon = { c: null, st: new Map(), title: new Map(), line: new Map(), says: new Map(), wait: new Map(), n: 0 }
const clients = new Map()
const tell = (m) => { for (const c of clients.values()) c.out(m) }
function monitor() {
  if (mon.c) return mon.c
  mon.c = wire((m) => {
    if (m.reqId && mon.wait.has(m.reqId)) { const f = mon.wait.get(m.reqId); mon.wait.delete(m.reqId); f(m); return }
    if (m.t !== 'event' || !m.data?.tileId) return
    const id = m.data.tileId, d = m.data
    if (m.topic === 'agent.title') { mon.title.set(id, d.title); tell({ t: 'title', id, title: clean(d.title) }) }
    else if (m.topic === 'tile.line') { mon.line.set(id, d.line); tell({ t: 'line', id, line: String(d.line || '').slice(0, 300) }) }
    else if (m.topic === 'agent.screen') { if (d.says) mon.says.set(id, d.says); else mon.says.delete(id); mon.st.set(id, { ...(mon.st.get(id) || {}), screen: d.state }); tell({ t: 'screen', id, state: d.state, says: d.says || '' }) }
    else if (m.topic === 'agent.status' && d.status) { const s = d.status; mon.st.set(id, { ...(mon.st.get(id) || {}), ...s }); tell({ t: 'status', id, state: s.state, since: s.since, background: s.background || 0, subagents: (s.subagents || []).length, compacting: !!s.compacting }) }
  }, () => { mon.c = null; for (const f of mon.wait.values()) f(null); mon.wait.clear(); mon.st.clear() })
  mon.c.w({ t: 'hello', caps: ['events'] }); return mon.c
}
const ask = (m, ms = 4000) => new Promise((r) => { const reqId = 'q' + ++mon.n, t = setTimeout(() => { mon.wait.delete(reqId); r(null) }, ms); mon.wait.set(reqId, (x) => { clearTimeout(t); r(x) }); monitor().w({ ...m, reqId }) })
/** Agents put a spinner in front of their title: not part of the name. */
const clean = (t) => String(t || '').replace(/^[^\p{L}\p{N}/#@"'(\[<]+/u, '').trim().slice(0, 160)

// ---------- the list ----------
let app = { at: 0, up: false, tiles: [], agents: [], frames: [], busy: null }
/** What the Hivemind app says. When it is closed the sessions still run, and the terminal service still lists them. */
async function fromApp(sh) {
  if (Date.now() - app.at < 2500) return app
  return (app.busy ??= Promise.all(['tiles', 'agents', 'frames'].map((x) => sh('hive', ['ctl', x, '--json'], undefined, 8000))).then(([t, a, f]) => { app = { at: Date.now(), up: t.ok, tiles: parse(t).tiles || [], agents: parse(a).agents || [], frames: parse(f).frames || [], busy: null }; return app }, () => { app = { ...app, at: Date.now(), up: false, busy: null }; return app }))
}
const screenState = { working: 'working', waiting: 'waiting', idle: 'idle' }
/** What an agent is doing, read from its own screen: for the ones Cortex started, which report to nobody. */
export function stateOf(text) {
  const t = String(text || '').split('\n').filter((l) => l.trim()).slice(-14).join('\n')
  return choicesOf(text) || /enter to (confirm|select|submit|continue)|\(y\/n\)|do you want to (proceed|make this edit)/i.test(t) ? 'waiting' : /(esc|ctrl\+c) to interrupt/i.test(t) ? 'working' : 'idle'
}
const was = new Map()
async function ownStates(ids) {
  await Promise.all(ids.map(async (id) => { const n = stateOf(await screenOf(id)), o = was.get(id); if (!o) was.set(id, { s: n, at: own[id]?.at || Date.now() }); else if (n !== o.s && !(n === 'idle' && o.s === 'done')) { was.set(id, { s: n === 'idle' && o.s === 'working' ? 'done' : n, at: Date.now() }) } }))
  for (const k of was.keys()) if (!ids.includes(k)) was.delete(k)
}
export async function deckList(sh) {
  let [a, l] = await Promise.all([fromApp(sh), ask({ t: 'list', detail: true })])
  if (!l && AUTO && (await keepEngine(SOCK, sh)).ok) l = await ask({ t: 'list', detail: true })
  await ownStates((l?.detail || []).filter((x) => own[x.id]?.agent && x.state === 'live').map((x) => x.id))
  const live = new Map((l?.detail || []).map((x) => [x.id, x])), out = [], fr = new Map(a.frames.map((f) => [f.id, f.name])), ag = new Map(a.agents.map((x) => [x.tile, x]))
  const row = (id, x) => { const p = live.get(id), s = mon.st.get(id) || {}, line = mon.line.get(id); return { id, cwd: p?.cwd || '', background: s.background || 0, subagents: (s.subagents || []).length, compacting: !!s.compacting, says: mon.says.get(id) || '', live: !!p, ...x, line: String(x.line || line || '').slice(0, 300) } }
  for (const t of a.up ? a.tiles : []) { if (t.kind === 'tool') continue; const id = 'hm:' + t.tile, g = ag.get(t.tile) || {}; out.push(row(id, { tile: t.tile, kind: t.kind === 'agent' ? 'agent' : 'shell', agent: t.agent || g.agent || '', name: g.name || t.name || t.tile, frame: t.frame, group: fr.get(t.frame) || '', state: g.state || t.state || 'idle', since: g.since || 0, session: g.session || '', wait: g.waiting ? { kind: g.waiting.kind || '', tool: g.waiting.tool?.name || '', about: String(g.waiting.tool?.about || g.waiting.asks || '').slice(0, 600) } : undefined, line: g.line, asleep: (g.state || t.state) === 'asleep' })) }
  // the screen can already be asking while the last status still says it works: the question counts
  for (const x of out) if (x.state === 'working' && mon.st.get(x.id)?.screen === 'waiting') x.state = 'waiting'
  const have = new Set(out.map((x) => x.id)); if (a.up && l) { seen = Object.fromEntries(out.filter((x) => x.tile).map((x) => [x.id, { name: x.name, group: x.group, agent: x.agent, kind: x.kind, session: x.session }])); keepSeen() }
  for (const p of live.values()) {
    if (have.has(p.id) || !ID.test(p.id) || p.state === 'exited') continue
    const k = seen[p.id], o = own[p.id] || k, s = mon.st.get(p.id) || {}, cmd = path.basename(p.cmd || ''), isAgent = OWN.test(p.id) ? !!o?.agent : k ? k.kind === 'agent' : true, zz = p.state === 'frozen' || !!p.asleep, w = was.get(p.id)
    out.push(row(p.id, { tile: OWN.test(p.id) ? '' : p.id.slice(3), kind: isAgent ? 'agent' : 'shell', agent: o?.agent || (isAgent ? cmd : ''), name: o?.name || clean(p.title) || (isAgent ? cmd : path.basename(p.cwd || '') || 'Shell'), frame: '', group: k?.group || '', ...(zz ? { asleep: true, live: false } : {}), state: zz ? 'asleep' : !isAgent ? 'shell' : w ? w.s : s.state || screenState[s.screen] || 'idle', since: (w ? w.at : s.since) || o?.at || 0, session: s.session || o?.session || '' }))
  }
  // a session's group: its folder's name, so shells sit beside the agents of the same project
  const byCwd = new Map(); for (const x of out) if (x.group && x.cwd && !byCwd.has(x.cwd)) byCwd.set(x.cwd, x.group)
  for (const x of out) x.group ||= byCwd.get(x.cwd) || path.basename(x.cwd || '') || 'Other'
  if (l) { let gone = false; for (const k of Object.keys(own)) if (!live.has(k) && Date.now() - own[k].at > 60000) { delete own[k]; gone = true } if (gone) keepOwn() }
  return { ok: true, engine: !!l, app: a.up, canStart: canStart(), sessions: out, frames: a.frames.map((f) => ({ id: f.id, name: f.name })) }
}

// ---------- live panes ----------
/** One Cortex window: everything its panes show arrives on this one line. */
function stream(req, res, c) {
  clients.get(c)?.close()
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
  let done = false
  const out = (m) => { if (done) return; try { res.write('data: ' + JSON.stringify(m) + '\n\n'); if (res.writableLength > 12e6) close() } catch { close() } }
  const link = wire((m) => { if (ID.test(m.id || '') && ['attached', 'data', 'size', 'exit', 'resync'].includes(m.t)) out(m) }, () => { out({ t: 'down' }); close() })
  const ping = setInterval(() => { try { res.write(': ping\n\n') } catch { close() } }, 15000)
  const close = () => { if (done) return; done = true; clearInterval(ping); if (clients.get(c)?.out === out) clients.delete(c); link.end(); try { res.end() } catch { /* gone */ } }
  link.w({ t: 'hello', caps: ['resync'] }); clients.set(c, { out, close, w: link.w }); req.on('close', close); res.on('error', close); monitor(); out({ t: 'ready' })
}
/** What a window asks of its panes, in order: show, stop showing, resize, type. */
function doOps(j) {
  const c = clients.get(String(j.c || '')); if (!c) return { ok: false, gone: true, error: 'The live line is not open.' }
  for (const o of (Array.isArray(j.ops) ? j.ops : []).slice(0, 200)) {
    if (!ID.test(o.id || '')) continue; const cols = num(o.cols, 20, 400, 100), rows = num(o.rows, 5, 200, 30)
    if (o.t === 'attach') c.w({ t: 'attach', reqId: 'a' + o.id, id: o.id, noSpawn: true, liveOnly: true, view: !!o.view, spec: { cols, rows }, lines: 1500 })
    else if (o.t === 'detach') c.w({ t: 'detach', id: o.id })
    else if (o.t === 'resize') c.w({ t: 'resize', id: o.id, cols, rows })
    else if (o.t === 'write' && typeof o.data === 'string' && o.data && o.data.length <= 200000) c.w({ t: 'write', id: o.id, data: o.data, ...(o.paste ? { paste: true } : {}) })
  }
  return { ok: true }
}
/** The last lines on the screen of several sessions, as plain text: for the overview. */
const peek = async (ids) => Object.fromEntries(await Promise.all(ids.filter((x) => ID.test(x)).slice(0, 40).map(async (id) => [id, String((await ask({ t: 'viewport', id }, 2500))?.text ?? '').replace(/[ \t]+$/gm, '').replace(/\n+$/, '').split('\n').slice(-40).join('\n').slice(0, 6000)])))

/** The question a session has stopped at, with the numbered choices its own screen shows. `sig` names exactly this question. */
export function choicesOf(text) {
  const ls = String(text || '').split('\n'), rx = /^[\s│|]*([❯›>])?\s*(\d)[.)]\s+(\S.*?)[\s│|]*$/; let end = ls.length - 1
  for (; end >= 0 && !rx.test(ls[end]); end--) if (ls.length - end > 14) return null
  let from = end; const got = []; for (let i = end, gap = 0; i >= 0 && gap < 3; i--) { const m = rx.exec(ls[i]); if (!m) { gap++; continue } gap = 0; from = i; got.unshift({ n: Number(m[2]), t: m[3].slice(0, 140), on: !!m[1] }); if (m[2] === '1') break }
  if (got.length < 2 || got[0].n !== 1 || got.some((g, i) => g.n !== i + 1) || !got.some((g) => g.on)) return null
  const q = ls.slice(Math.max(0, from - 14), from).map((l) => l.replace(/^[\s│|]+|[\s│|]+$/g, '')).filter((l) => l && !/^[─━╭╮╰╯═▔▁-]+$/.test(l)).slice(-9).join('\n').slice(0, 1200)
  return { q, choices: got.map(({ n, t }) => ({ n, t })), sig: createHash('sha256').update(q + '\n' + got.map((g) => g.n + g.t).join('\n')).digest('hex').slice(0, 24) }
}
const screenOf = async (id) => (await ask({ t: 'viewport', id }, 2500))?.text ?? ''
/** Presses a choice, only if the screen still asks the same question you were shown. */
async function answer(id, n, sig) {
  const c = choicesOf(await screenOf(id)); if (!c || c.sig !== sig || !c.choices.some((x) => x.n === Number(n))) return { ok: false, changed: true, error: 'It is asking something else now. Look again before you answer.' }
  const m = monitor(); m.w({ t: 'write', id, data: String(Number(n)) }); return { ok: true }
}

// ---------- start and steer ----------
/** Starts a shell in the terminal service. It keeps running when Cortex is closed, like every other session. */
async function startShell(cwd, name) {
  const id = 'cx-' + Date.now().toString(36) + randomBytes(3).toString('hex'), cmd = process.env.SHELL && existsSync(process.env.SHELL) ? process.env.SHELL : '/bin/sh'
  const r = await ask({ t: 'attach', id, spec: { cwd, cmd, args: ['-l'], cols: 110, rows: 30, env: cleanEnv() } }, 8000)
  if (!r || r.error || !(r.pid > 0)) return { ok: false, error: r?.error || 'The terminal service did not answer.' }
  own[id] = { name: cleanName(name) || '', at: Date.now(), cwd }; keepOwn(); monitor().w({ t: 'detach', id }); return { ok: true, id }
}
/** What an agent may do without asking, in the words of its own program. Codex knows two of these. */
const may = (agent, mode) => agent === 'claude' ? (mode ? ['--permission-mode', mode === 'bypass' ? 'bypassPermissions' : mode] : []) : mode === 'bypass' ? ['--dangerously-bypass-approvals-and-sandbox'] : mode === 'auto' ? ['--approve-for-me'] : []
/** Starts an agent straight in the engine, for when the Hivemind app is closed. Its program is run directly, with its words as separate arguments: no shell reads them. */
const onPath = (c) => String(process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, c)).find((f) => path.isAbsolute(f) && existsSync(f)) || ''
async function startAgent(sh, j, folder) {
  const agent = String(j.agent || ''), mode = String(j.mode || ''), model = String(j.model || ''), resume = String(j.resume || ''), prompt = String(j.prompt || '').trim().slice(0, 12000), id = 'cx-' + Date.now().toString(36) + randomBytes(3).toString('hex')
  if (agent !== 'claude' && agent !== 'codex') return { ok: false, error: 'Cortex can start Claude and Codex by itself. Open Hivemind once for other agents.' }
  if (!DECKMODES.some((m) => m.id === mode) || !MODELS.some((m) => m.id === model)) return { ok: false, error: 'That mode or model is not known.' }
  if (resume && !UUID.test(resume)) return { ok: false, error: 'That past session is not known.' }
  const cmd = onPath(agent); if (!cmd) return { ok: false, error: `${agent === 'claude' ? 'Claude Code' : 'Codex'} was not found on this computer.` }
  const session = resume || (agent === 'claude' ? randomUUID() : ''), args = agent === 'claude' ? [...(resume ? ['--resume', resume] : ['--session-id', session]), ...may(agent, mode), ...(model ? ['--model', model] : [])] : [...may(agent, mode), ...(resume ? ['resume', resume] : [])]; if (prompt && !resume) args.push('--', prompt)
  if (AUTO) { const e = await startEngine(SOCK, sh); if (!e.ok) return e }
  const r = await ask({ t: 'attach', id, spec: { cwd: folder, cmd, args, cols: 110, rows: 30, env: cleanEnv() } }, 8000); if (!r || r.error || !(r.pid > 0)) return { ok: false, error: r?.error || 'The engine did not answer.' }
  own[id] = { name: cleanName(j.name) || cleanName(prompt.split('\n')[0]).slice(0, 60) || '', at: Date.now(), cwd: folder, agent, session }; keepOwn(); monitor().w({ t: 'detach', id }); return { ok: true, id }
}
const git = (root, args, ms = 20000, input) => new Promise((r) => { const p = execFile('git', ['--no-pager', '-c', 'core.quotepath=off', '-C', root, ...args], { timeout: ms, maxBuffer: 24 * 1024 * 1024, env: { ...process.env, GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GIT_EXTERNAL_DIFF: undefined, GIT_OPTIONAL_LOCKS: args[0] === 'status' || args[0] === 'diff' ? '0' : '1' } }, (e, o, x) => r({ ok: !e, code: e?.code ?? 0, out: String(o || ''), err: String(x || (e && e.message) || '').trim().slice(0, 1200) })); if (input !== undefined) p.stdin.end(input) })
const BRANCH = /^(?!-)(?!.*(?:\.\.|@\{|\/\/|\.lock$|[/.]$))[\w./#-]{1,120}$/
/** A separate working copy of a project on its own branch, beside the project folder: two agents can then work at once without touching each other's files. */
async function worktree(folder, branch) {
  if (!BRANCH.test(branch)) return { ok: false, error: 'That branch name cannot be used.' }
  const dir = path.join(path.dirname(folder), `${path.basename(folder)}--${branch.replace(/[^\w.-]+/g, '-')}`); if (existsSync(dir)) return { ok: true, dir }
  const has = (await git(folder, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch])).ok, r = await git(folder, ['worktree', 'add', ...(has ? [dir, branch] : ['-b', branch, dir])], 120000)
  return r.ok ? { ok: true, dir } : { ok: false, error: r.err.split('\n').pop() }
}
async function start(sh, j) {
  const known = await folders(); let folder = String(j.folder || ''); if (!known.has(folder)) return { ok: false, error: 'That folder is not one of your projects.' }
  if (j.branch) { const w = await worktree(folder, String(j.branch).trim()); if (!w.ok) return w; folder = w.dir; extra.add(folder) }
  if (j.kind === 'shell') { if (AUTO) { const e = await startEngine(SOCK, sh); if (!e.ok) return e } return startShell(folder, j.name) }
  app.at = 0; if (!(await fromApp(sh)).up) return startAgent(sh, j, folder)
  const r = await termNew(sh, { ...j, folder }, [{ path: folder }], DECKMODES); app.at = 0
  return r.ok ? { ok: true, id: 'hm:' + r.tile } : r
}
/** The same task given to several agents at once, one for each line. Their finished replies can go to one session you pick. */
async function team(sh, j) {
  const items = (Array.isArray(j.items) ? j.items : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 8), prompt = String(j.prompt || '').trim(); if (!items.length || !prompt) return { ok: false, error: 'Write the task, and at least one line to split it by.' }
  const ids = [], errs = []
  for (const it of items) { const r = await start(sh, { ...j, kind: 'agent', resume: '', branch: j.apart ? 'team/' + it.toLowerCase().replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) : '', name: it.slice(0, 60), prompt: prompt.includes('{item}') ? prompt.replaceAll('{item}', it) : `${prompt}\n\n${it}` }); if (r.ok) { ids.push(r.id); if (/^hm:tile-/.test(j.to || '') && app.up && /^hm:/.test(r.id)) await sh('hive', ['ctl', 'connect', r.id.slice(3), j.to.slice(3), '--json'], undefined, 15000) } else errs.push(`${it}: ${r.error}`) }
  if (j.to && !app.up) errs.push('Their replies are not passed on: that needs the Hivemind app open')
  return { ok: !!ids.length, ids, error: errs.join(' · ') }
}
const said = (r) => (/UNAVAILABLE/.test(r.err || '') ? 'This one needs the Hivemind app open.' : (() => { try { return JSON.parse(r.err).error.message } catch { return r.err || 'Hivemind did not answer.' } })())
async function act(sh, j) {
  const id = String(j.id || ''); if (!ID.test(id)) return { ok: false, error: 'That session is not known.' }
  const list = (await deckList(sh)).sessions, s = list.find((x) => x.id === id); if (!s) return { ok: false, error: 'That session is not there any more.' }
  const tile = s.tile, ctl = async (...a) => { const r = await sh('hive', ['ctl', ...a, '--json'], undefined, 20000); app.at = 0; return r.ok ? { ok: true, r: parse(r) } : { ok: false, error: said(r) } }
  if (j.op === 'rename') { const n = cleanName(j.name); if (!n) return { ok: false, error: 'Write a name.' }; if (OWN.test(id)) { own[id] = { ...(own[id] || { at: Date.now() }), name: n }; keepOwn(); return { ok: true } } if (!app.up) { seen[id] = { ...(seen[id] || { group: s.group, agent: s.agent, kind: s.kind, session: s.session }), name: n }; keepSeen(); return { ok: true } } return ctl('rename', tile, n) }
  if (j.op === 'close') { if (OWN.test(id) || !app.up) { monitor().w({ t: 'kill', id }); delete own[id]; keepOwn(); return { ok: true } } return ctl('close', tile) }
  if (s.kind === 'shell' && j.op !== 'wake') return { ok: false, error: 'A plain shell cannot do that.' }
  // without the app, or for an agent it does not know, the engine and the terminal itself do it
  if (OWN.test(id) || !app.up) {
    if (j.op === 'sleep') { if (/^(waiting|working)$/.test(s.state)) return { ok: false, error: 'It is busy or waiting for you, so it was left as it is.' }; const r = await ask({ t: 'sleep', id }, 10000); return r && !r.error ? { ok: true } : { ok: false, error: r?.error || 'The engine did not answer.' } }
    if (j.op === 'wake') { const r = await ask({ t: 'attach', id, wake: true, spec: { cwd: s.cwd, cmd: s.agent || 'claude', args: [], cols: 110, rows: 30, env: cleanEnv() } }, 12000); monitor().w({ t: 'detach', id }); return r?.pid > 0 ? { ok: true } : { ok: false, error: r?.error || 'It did not wake.' } }
    if (j.op === 'send') { const t = String(j.text || '').trim().slice(0, 20000); if (!t) return { ok: false, error: 'Write a message.' }; const w = monitor(); if (j.interrupt) { w.w({ t: 'write', id, data: '\x1b' }); await new Promise((r) => setTimeout(r, 250)) } w.w({ t: 'write', id, data: t, paste: true }); await new Promise((r) => setTimeout(r, 200)); w.w({ t: 'write', id, data: '\r' }); return { ok: true } }
    return { ok: false, error: OWN.test(id) ? 'Passing replies on works for agents started while the Hivemind app is open.' : 'Passing replies on needs the Hivemind app open.' }
  }
  if (j.op === 'sleep' || j.op === 'wake') { const r = await ctl(j.op, tile), k = r.r?.skipped?.[0]; return k && !k.already ? { ok: false, error: /^(waiting|working)/.test(k.why || '') ? 'It is busy or waiting for you, so it was left as it is.' : String(k.why || 'Hivemind left it as it is.') } : r }
  if (j.op === 'connect' || j.op === 'disconnect') { const to = list.find((x) => x.id === j.to && x.kind === 'agent' && x.tile && x.id !== id); return to ? ctl(j.op, tile, to.tile) : { ok: false, error: 'Choose another agent.' } }
  if (j.op === 'send') { const t = String(j.text || '').trim().slice(0, 20000); return t ? ctl('send', ...(j.interrupt ? ['--interrupt'] : []), tile, t.replace(/^-+/, '')) : { ok: false, error: 'Write a message.' } }
  return { ok: false, error: 'That is not something a session can do.' }
}

// ---------- the project of a session ----------
const extra = new Set()
let FC = { at: 0, v: new Set() }
/** The folders that may be read and written: your projects, their other working copies, and the folders running sessions are in. Never the whole disk or the home folder. */
async function folders() {
  if (Date.now() - FC.at < 5000) return new Set([...FC.v, ...extra])
  const v = new Set((await projects()).map((p) => p.path)), l = await ask({ t: 'list', detail: true }); for (const x of l?.detail || []) if (x.cwd) v.add(x.cwd)
  v.delete('/'); v.delete(os.homedir()); FC = { at: Date.now(), v }; return new Set([...v, ...extra])
}
/** The real path of something inside a project, or an error: a link that leads out of the project is refused. */
async function inside(root, rel, make) {
  if (!(await folders()).has(root)) throw new Error('That folder is not one of your projects.')
  const base = await realpath(root), p = path.resolve(base, String(rel || '')), real = await realpath(p).catch(async (e) => { if (!make) throw new Error('That file is not there.'); return path.join(await realpath(path.dirname(p)), path.basename(p)) })
  if (real !== base && !real.startsWith(base + path.sep)) throw new Error('That is outside the project.')
  if (make && path.relative(base, real).split(path.sep).includes('.git')) throw new Error('Files of git itself are not edited here.')
  return real
}
const top = async (root) => { await inside(root, ''); const r = await git(root, ['rev-parse', '--show-toplevel']); return r.ok ? r.out.trim() : '' }
async function tree(root, dir) {
  const d = await inside(root, dir), ls = await readdir(d, { withFileTypes: true }), rows = ls.filter((e) => e.name !== '.git' && e.name !== '.DS_Store').map((e) => ({ n: e.name, d: e.isDirectory() })).sort((a, b) => b.d - a.d || a.n.localeCompare(b.n, undefined, { numeric: true })).slice(0, 2000)
  const ig = rows.length ? await git(d, ['check-ignore', '--stdin'], 6000, rows.map((x) => x.n).join('\n')) : { out: '' }, off = new Set(ig.out.split('\n')); for (const r of rows) if (off.has(r.n)) r.i = true
  return { ok: true, rows }
}
const MAX = 2e6
async function readOne(root, rel) {
  const f = await inside(root, rel), s = await stat(f); if (!s.isFile()) throw new Error('That is not a file.'); if (s.size > MAX) return { ok: true, big: true, size: s.size }
  const b = await readFile(f); if (b.subarray(0, 8000).includes(0)) return { ok: true, binary: true, size: s.size }
  return { ok: true, text: b.toString('utf8'), at: s.mtimeMs, size: s.size }
}
async function saveOne(j) {
  if (typeof j.text !== 'string') throw new Error('Nothing to save.'); const f = await inside(j.root, j.path, true), s = await stat(f).catch(() => null)
  if (s && Math.abs(s.mtimeMs - Number(j.at || 0)) > 2 && !j.force) return { ok: false, changed: true, error: 'The file was changed by something else after you opened it.' }
  await writeFile(f, j.text); return { ok: true, at: (await stat(f)).mtimeMs }
}
/** What git says has changed, split into what is staged and what is not. */
async function changes(root) {
  const t = await top(root); if (!t) return { ok: true, repo: false }
  const [st, ad] = await Promise.all([git(t, ['status', '--porcelain=v1', '-z', '--branch', '--untracked-files=all']), git(t, ['diff', '--numstat', '-z', 'HEAD'])]); if (!st.ok) return { ok: false, error: st.err }
  const parts = st.out.split('\0'), head = parts.shift() || '', staged = [], open = [], n = new Map(); for (const l of ad.out.split('\0')) { const m = /^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(l); if (m) n.set(m[3], [Number(m[1]) || 0, Number(m[2]) || 0]) }
  for (let i = 0; i < parts.length; i++) { const p = parts[i]; if (!p) continue; const x = p[0], y = p[1], f = p.slice(3), from = x === 'R' || x === 'C' ? parts[++i] : ''; const [a, d] = n.get(f) || [0, 0]; if (x === '?') { open.push({ f, s: 'U', a: 0, d: 0 }); continue } if (x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D')) { open.push({ f, s: '!', a, d }); continue } if (x !== ' ') staged.push({ f, s: x, from, a, d }); if (y !== ' ') open.push({ f, s: y, a, d }) }
  const b = /^## (?:No commits yet on )?(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/.exec(head) || [], ab = b[3] || ''
  return { ok: true, repo: true, top: t, branch: b[1] || '', upstream: b[2] || '', ahead: Number(/ahead (\d+)/.exec(ab)?.[1] || 0), behind: Number(/behind (\d+)/.exec(ab)?.[1] || 0), staged: staged.slice(0, 1500), open: open.slice(0, 1500) }
}
async function diff(root, f, how) {
  const t = await top(root); if (!t) throw new Error('This folder is not a git project.'); const p = path.relative(t, path.resolve(t, f)); if (p.startsWith('..')) throw new Error('That is outside the project.')
  const r = how === 'new' ? await git(t, ['diff', '--no-index', '--no-color', '--no-ext-diff', '--', '/dev/null', p]) : await git(t, ['diff', '--no-color', '--no-ext-diff', ...(how === 'staged' ? ['--cached'] : []), '--', p])
  return { ok: true, text: r.out.slice(0, 600000), cut: r.out.length > 600000 }
}
async function gitDo(j) {
  const t = await top(j.root); if (!t) return { ok: false, error: 'This folder is not a git project.' }
  const paths = (Array.isArray(j.paths) ? j.paths : []).map(String).filter((p) => p && !path.relative(t, path.resolve(t, p)).startsWith('..')).slice(0, 1500), end = (r) => (r.ok ? { ok: true, say: (r.out || r.err).trim().slice(0, 600) } : { ok: false, error: (r.err || r.out).slice(0, 900) }), lit = ['--literal-pathspecs']
  if (['stage', 'unstage', 'discard'].includes(j.op) && !paths.length) return { ok: false, error: 'Choose a file.' }
  if (j.op === 'stage') return end(await git(t, [...lit, 'add', '-A', '--', ...paths]))
  if (j.op === 'unstage') return end(await git(t, [...lit, 'reset', '-q', '--', ...paths]))
  if (j.op === 'discard') {
    // what is thrown away is kept as a patch first, so it can be brought back with `git apply`
    const d = await git(t, [...lit, 'diff', '--binary', '--no-ext-diff', '--no-color', '--', ...paths]); if (!d.ok || !d.out) return { ok: false, error: d.err || 'There is nothing to discard in that file.' }
    const dir = path.join(CDIR, 'discarded'), f = path.join(dir, `${path.basename(t)}-${new Date().toISOString().replace(/[:.]/g, '-')}.patch`); await mkdir(dir, { recursive: true }); await writeFile(f, d.out, { mode: 0o600 })
    const r = await git(t, [...lit, 'restore', '--', ...paths]); return r.ok ? { ok: true, say: `Discarded. A copy is kept in ${f}` } : end(r)
  }
  if (j.op === 'commit') { const m = String(j.message || '').trim(); if (!m) return { ok: false, error: 'Write a commit message.' }; return end(await git(t, ['commit', '-q', '-F', '-'], 300000, m)) }
  if (j.op === 'pull') return end(await git(t, ['pull', '--ff-only'], 120000))
  if (j.op === 'push') { const c = await changes(j.root); if (!c.branch || /^HEAD/.test(c.branch)) return { ok: false, error: 'There is no branch to push.' }; if (c.upstream) return end(await git(t, ['push'], 180000)); const rs = (await git(t, ['remote'])).out.split('\n').filter(Boolean); if (!rs.length) return { ok: false, error: 'This project has no remote to push to.' }; return end(await git(t, ['push', '-u', rs.includes('origin') ? 'origin' : rs[0], c.branch], 180000)) }
  return { ok: false, error: 'That is not known.' }
}
async function find(root, q, inText) {
  await inside(root, ''); q = String(q || '').slice(0, 200); if (!q.trim()) return { ok: true, rows: [] }
  if (inText) { const r = await git(root, ['grep', '-n', '-I', '-i', '-F', '--untracked', '--max-count=20', '-z', '-e', q, '--', '.'], 20000); if (!r.ok && r.code !== 1) return { ok: false, error: /not a git/i.test(r.err) ? 'Search inside files needs a git project.' : r.err }; const rows = []; for (const l of r.out.split('\n')) { const m = /^([^\0]+)\0(\d+)[\0:](.*)$/.exec(l); if (m) rows.push({ f: m[1], n: Number(m[2]), t: m[3].slice(0, 300) }); if (rows.length >= 400) break } return { ok: true, rows } }
  const r = await git(root, ['ls-files', '-co', '--exclude-standard', '-z'], 15000), w = q.toLowerCase().split(/\s+/), hit = []; for (const f of new Set(r.out.split('\0'))) { const l = f.toLowerCase(); if (f && w.every((x) => l.includes(x))) hit.push(f) }
  const base = (f) => f.slice(f.lastIndexOf('/') + 1).toLowerCase(); hit.sort((a, b) => base(b).includes(w[0]) - base(a).includes(w[0]) || a.length - b.length); return { ok: true, rows: hit.slice(0, 200).map((f) => ({ f })) }
}

// ---------- the conversation ----------
/** A Claude conversation, read from Claude's own file: instant, and with its whole recent history. */
/** Earlier Claude conversations of a folder, from Claude's own files: for when the Hivemind app is closed. */
async function pastOf(folder) {
  const dir = path.join(os.homedir(), '.claude', 'projects', folder.replace(/[^A-Za-z0-9]/g, '-')), fs = await Promise.all((await readdir(dir).catch(() => [])).filter((f) => UUID.test(f.slice(0, -6)) && f.endsWith('.jsonl')).map(async (f) => ({ id: f.slice(0, -6), f: path.join(dir, f), at: (await stat(path.join(dir, f))).mtimeMs })))
  const rows = await Promise.all(fs.sort((a, b) => b.at - a.at).slice(0, 20).map(async ({ id, f, at }) => {
    const fh = await open(f, 'r'), b = Buffer.alloc(200000), { bytesRead } = await fh.read(b, 0, b.length, 0); await fh.close(); let title = ''
    for (const l of b.toString('utf8', 0, bytesRead).split('\n')) { let j; try { j = JSON.parse(l) } catch { continue } const c = j.type === 'user' && !j.isMeta ? j.message?.content : '', t = typeof c === 'string' ? c : Array.isArray(c) ? c.find((x) => x.type === 'text')?.text || '' : ''; if (t && !t.startsWith('<')) { title = t.replace(/\s+/g, ' ').slice(0, 120); break } }
    return title ? { id, title, at } : null }))
  return { ok: true, resumable: true, sessions: rows.filter(Boolean) }
}
async function chat(sh, id, since, most = 1500000) {
  const s = (await deckList(sh)).sessions.find((x) => x.id === id); if (!s) return { items: [], note: 'That session is not there any more.' }; let sid = s.session
  if (!UUID.test(sid || '')) try { sid = JSON.parse(await readFile(path.join(HIVE_DIR, 'tile-sessions', Buffer.from(id).toString('base64url') + '.json'), 'utf8')).session_id } catch { /* none */ }
  if (!UUID.test(sid || '')) return { items: [], note: 'This session has no conversation to show. Use its terminal.' }
  const base = path.join(os.homedir(), '.claude', 'projects'); let f = ''; for (const d of await readdir(base).catch(() => [])) { const p = path.join(base, d, sid + '.jsonl'); if (existsSync(p)) { f = p; break } }
  if (!f) return { items: [], note: s.agent === 'claude' ? 'Nothing has been said yet.' : 'The conversation view reads Claude sessions. Use the terminal for this one.' }
  const st = await stat(f); if (since && st.mtimeMs === since) return { unchanged: true, at: since }
  const len = Math.min(st.size, most), fh = await open(f, 'r'), buf = Buffer.alloc(len); await fh.read(buf, 0, len, st.size - len); await fh.close(); const ls = buf.toString('utf8').split('\n'); if (len < st.size) ls.shift()
  const cut = (x, n) => { x = String(x ?? ''); return x.length > n ? x.slice(0, n) + '…' : x }, items = [], tools = new Map(), meta = /^<(command|local-command|system|task-notification)/; let model = '', ctx = 0
  for (const l of ls) {
    let j; try { j = JSON.parse(l) } catch { continue } const m = j.message, at = j.timestamp ? Date.parse(j.timestamp) : 0; if (!m || j.isMeta || j.isSidechain || (j.type !== 'user' && j.type !== 'assistant')) continue
    if (j.type === 'assistant') { if (m.model && !/synthetic/.test(m.model)) model = m.model; const u = m.usage; if (u) ctx = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) }
    for (const b of typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content || []) {
      if (b.type === 'text' && b.text?.trim() && !(j.type === 'user' && meta.test(b.text))) items.push({ r: j.type === 'user' ? 'user' : 'ai', t: cut(b.text, 20000), at })
      else if (b.type === 'tool_use') { const i = b.input || {}, x = { r: 'tool', name: b.name, t: cut(i.command || i.file_path || i.pattern || i.url || i.query || i.description || i.prompt || i.skill || '', 1200), d: cut(i.description || '', 160), old: typeof i.old_string === 'string' ? cut(i.old_string, 3000) : undefined, neu: typeof i.new_string === 'string' ? cut(i.new_string, 3000) : undefined, todo: Array.isArray(i.todos) ? i.todos.slice(0, 30).map((q) => ({ s: q.status, t: cut(q.content, 200) })) : undefined, at }; tools.set(b.id, x); items.push(x) }
      else if (b.type === 'tool_result') { const x = tools.get(b.tool_use_id), o = Array.isArray(b.content) ? b.content.map((q) => q.text || '').join('\n') : b.content; if (x) { x.out = cut(o, 3000); x.err = !!b.is_error; x.done = true } }
    }
  }
  // pictures make some files huge: read further back when the end holds only a few messages
  if (items.length < 60 && len < st.size && most < 2e7) return chat(sh, id, since, most * 4)
  return { at: st.mtimeMs, items: items.slice(-160), model, ctx }
}

// ---------- requests ----------
const body = async (req, max) => { const a = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Error('That is too large.'); a.push(c) } return Buffer.concat(a) }
const IMG = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
/** Answers /api/deck…; false when the address is not one of these. */
export async function deck(req, res, { sh, send }) {
  const u = new URL(req.url, 'http://127.0.0.1'), p = u.pathname, q = (k) => u.searchParams.get(k) || ''; if (p !== '/api/deck' && !p.startsWith('/api/deck/')) return false
  const at = p.slice(10), ok = (x) => (send(res, 200, x), true)
  try {
    if (req.method === 'GET') {
      if (!at) return ok(await deckList(sh))
      if (at === 'stream') { const c = q('c'); if (!/^[\w-]{8,60}$/.test(c)) return send(res, 400, { error: 'bad window' }), true; stream(req, res, c); return true }
      if (at === 'peek') return ok(await (async () => { const screens = await peek(q('ids').split(',')), asks = {}; for (const [k, v] of Object.entries(screens)) { const a = choicesOf(v); if (a) asks[k] = a } return { ok: true, screens, asks } })())
      if (at === 'ask') return ok({ ok: true, ask: ID.test(q('id')) ? choicesOf(await screenOf(q('id'))) : null })
      if (at === 'chat') return ok(ID.test(q('id')) ? await chat(sh, q('id'), Number(q('since')) || 0) : { items: [], note: 'That session is not known.' })
      if (at === 'options') { const [a, ps] = await Promise.all([sh('hive', ['agents', 'list', '--found', '--json']), projects()]), f = await folders(), names = new Map(ps.map((x) => [x.path, x.name])); return ok({ ok: true, agents: (parse(a).agents || []).filter((x) => x.id && !x.error && !x.disabled).map((x) => x.id), folders: [...f].map((x) => ({ path: x, name: names.get(x) || path.basename(x) })).sort((x, y) => x.name.localeCompare(y.name)), modes: DECKMODES, models: MODELS }) }
      if (at === 'sessions') { const f = await folders(), r = await termSessions(sh, q('agent'), q('folder'), [...f].map((x) => ({ path: x }))); return ok(!r.ok && q('agent') === 'claude' && f.has(q('folder')) ? await pastOf(q('folder')) : r) }
      if (at === 'tree') return ok(await tree(q('root'), q('dir')))
      if (at === 'file') return ok(await readOne(q('root'), q('path')))
      if (at === 'changes') return ok(await changes(q('root')))
      if (at === 'diff') return ok(await diff(q('root'), q('path'), q('how')))
      if (at === 'log') { const t = await top(q('root')); return ok({ ok: true, rows: t ? (await git(t, ['log', '-n', '30', '--format=%h%x1f%s%x1f%an%x1f%ct'])).out.split('\n').filter(Boolean).map((l) => { const [h, s, a, c] = l.split('\x1f'); return { h, s, a, at: Number(c) * 1000 } }) : [] }) }
      if (at === 'find') return ok(await find(q('root'), q('q'), q('text') === '1'))
    } else if (req.method === 'POST') {
      if (req.headers['x-lead-hub'] !== '1') return send(res, 403, { error: 'missing header' }), true
      if (at === 'paste') { const ext = IMG[req.headers['content-type']]; if (!ext) return ok({ ok: false, error: 'Only pictures can be pasted.' }); const b = await body(req, 20e6), dir = path.join(CDIR, 'pasted'), f = path.join(dir, randomUUID() + '.' + ext); await mkdir(dir, { recursive: true }); await writeFile(f, b, { mode: 0o600 }); return ok({ ok: true, path: f }) }
      const j = JSON.parse((await body(req, 5e6)).toString('utf8') || '{}')
      if (at === 'do') return ok(doOps(j))
      if (at === 'start') return ok(await start(sh, j))
      if (at === 'team') return ok(await team(sh, j))
      if (at === 'answer') return ok(ID.test(j.id || '') ? await answer(j.id, j.n, String(j.sig || '')) : { ok: false, error: 'That session is not known.' })
      if (at === 'act') return ok(await act(sh, j))
      if (at === 'engine') return ok(await startEngine(SOCK, sh))
      if (at === 'save') return ok(await saveOne(j))
      if (at === 'git') return ok(await gitDo(j))
    }
    return send(res, 404, { error: 'not found' }), true
  } catch (e) { if (!res.headersSent) send(res, 200, { ok: false, error: String(e.message || e) }); return true }
}
/** Called once when Cortex starts: the sessions are ready before the screen is opened. */
export const deckReady = (sh) => { if (AUTO) void keepEngine(SOCK, sh).catch(() => {}) }

// ---- for the rest of Cortex when the Hivemind app is closed: the same sessions, seen and worked through the engine itself
const asTile = (x) => x.tile || 'tile-own-' + x.id.replace(/^[a-z]+:/i, '').toLowerCase().replace(/[^a-z0-9-]/g, '-')
/** `repos`: the projects already known. They are handed in, never asked for here: the list of projects itself waits for this answer. */
export async function deckAgents(sh, repos = []) { const r = await deckList(sh), by = new Map(repos.map((p) => [p.path, p.name])); return r.app ? [] : r.sessions.filter((x) => x.kind === 'agent').map((x) => ({ tile: asTile(x), name: x.name, agent: x.agent, state: x.state, since: x.since, session: x.session || null, repo: by.get(x.cwd) || x.group || path.basename(x.cwd || ''), repoPath: x.cwd || '', supervised: false, line: String(x.line || x.says || '').slice(0, 200) })) }
export async function deckSend(sh, tile, text) { const s = (await deckList(sh)).sessions.find((x) => asTile(x) === tile); return s ? act(sh, { op: 'send', id: s.id, text }) : { ok: false, error: 'That terminal is not there any more.' } }
/** A Claude for a job, in the job's own folder. */
export async function deckStart(sh, folder, name, prompt) { extra.add(folder); const r = await start(sh, { kind: 'agent', agent: 'claude', folder, name, prompt }); return r.ok ? { ok: true, tile: asTile({ tile: OWN.test(r.id) ? '' : r.id.slice(3), id: r.id }) } : r }
