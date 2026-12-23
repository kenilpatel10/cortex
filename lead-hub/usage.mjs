// Claude usage from the logs Claude Code keeps on this machine (~/.claude/projects). Run as its own process by the bridge, because reading them takes seconds.
// Only counts leave this file: tokens, replies, model and project names, skill and command names, and the opening words of prompts you repeat. No answers, no file contents.
import { createReadStream } from 'node:fs'
import { readdir, stat, readFile, writeFile, mkdir } from 'node:fs/promises'
import readline from 'node:readline'
import path from 'node:path'
import os from 'node:os'

const ROOT = path.join(os.homedir(), '.claude', 'projects'), CACHE = path.join(os.homedir(), '.cortex', 'usage-cache.json'), DAYS = 14, VER = 4
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

async function files() {
  const out = [], cut = Date.now() - DAYS * 864e5
  const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else if (e.name.endsWith('.jsonl')) { const s = await stat(p).catch(() => null); if (s && s.mtimeMs > cut) out.push({ p, size: s.size, m: s.mtimeMs }) } } }
  await walk(ROOT); return out
}
const projectOf = (cwd, p) => (cwd ? path.basename(cwd) : path.basename(path.dirname(p)).split('-').slice(-2).join('-'))
const opening = (t) => t.replace(/<[^>]+>/g, ' ').replace(/https?:\S+/g, ' ').replace(/[^a-zA-Z /-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().split(' ').slice(0, 5).join(' ')

async function one(f) {
  const r = { msgs: [], ev: [], project: '' }, seen = new Set()
  for await (const l of readline.createInterface({ input: createReadStream(f.p), crlfDelay: Infinity })) {
    if (!l.includes('"usage"') && !l.includes('"type":"user"')) continue
    let j; try { j = JSON.parse(l) } catch { continue }
    if (!r.project && j.cwd) r.project = projectOf(j.cwd, f.p)
    const m = j.message, t = Date.parse(j.timestamp || '') || 0; if (!m || t < Date.now() - DAYS * 864e5) continue
    if (j.type === 'assistant' && m.usage) {
      for (const c of Array.isArray(m.content) ? m.content : []) if (c?.type === 'tool_use') {
        if (c.name === 'Skill' && c.input?.skill) r.ev.push([c.id, 's', String(c.input.skill)])
        if (c.name === 'Bash') { const w = String(c.input?.command || '').replace(/^cd \S+\s*(&&|;)\s*/, '').split(/\s+/).slice(0, 2); if (/^(git|npm|pnpm|yarn|npx|docker|mvn|gradle|gh|node|make)$/.test(w[0]) && /^[a-z][a-z:-]{1,20}$/.test(w[1] || '')) r.ev.push([c.id, 'c', w.join(' ')]) }
      }
      if (seen.has(m.id)) continue; seen.add(m.id)
      const u = m.usage; if (m.model && m.model !== '<synthetic>') r.msgs.push([m.id, t, m.model, u.output_tokens || 0, (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), u.cache_read_input_tokens || 0])
    } else if (j.type === 'user' && !j.isMeta && !j.isSidechain && !f.p.includes('/subagents/')) {
      const tx = typeof m.content === 'string' ? m.content : (Array.isArray(m.content) ? m.content.filter((c) => c?.type === 'text').map((c) => c.text).join(' ') : '')
      const sl = /<command-name>\/?([\w:-]+)/.exec(tx); if (sl) { r.ev.push([j.uuid, 's', sl[1]]); continue }
      if (!tx || tx.startsWith('<') || tx.startsWith('[') || tx.length > 1500) continue
      const k = opening(tx); if (k.split(' ').length >= 3) r.ev.push([j.uuid, 'a', k])
    }
  }
  if (!r.project) r.project = projectOf('', f.p)
  return r
}

let cache = {}; try { const c = JSON.parse(await readFile(CACHE, 'utf8')); if (c.ver === VER) cache = c.files } catch { /* first run */ }
const next = {}, fl = await files()
for (const f of fl) { const c = cache[f.p]; next[f.p] = c && c.size === f.size && c.m === f.m ? c : { size: f.size, m: f.m, r: await one(f) } }
await mkdir(path.dirname(CACHE), { recursive: true }); await writeFile(CACHE, JSON.stringify({ ver: VER, files: next }), { mode: 0o600 })

const days = {}, models = {}, projects = {}, skills = {}, cmds = {}, asks = {}, ids = new Set(), now = Date.now(), week = now - 7 * 864e5, h5 = { out: 0, replies: 0 }
const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n }
for (const { r } of Object.values(next)) {
  for (const [id, t, model, out, inp, cr] of r.msgs) {
    if (ids.has(id)) continue; ids.add(id) // a resumed session repeats its history in a new file
    const d = (days[ymd(t)] ||= { out: 0, in: 0, cache: 0, replies: 0 }); d.out += out; d.in += inp; d.cache += cr; d.replies++
    if (t > now - 5 * 36e5) { h5.out += out; h5.replies++ }
    if (t > week) { const m = (models[model] ||= { out: 0, replies: 0 }); m.out += out; m.replies++; const p = (projects[r.project] ||= { out: 0, replies: 0 }); p.out += out; p.replies++ }
  }
  const mine = new Set()
  for (const [id, kind, k] of r.ev) { // each event once, even when a resumed session copied it; a repeated opening counts once per session
    if (ids.has(id)) continue; ids.add(id)
    if (kind === 's') { if (!/^(login|logout|clear|compact|model|config|help|exit|resume|status|usage|mcp|fast|effort|context)$/.test(k)) add(skills, k) } else if (kind === 'c') add(cmds, k); else if (!mine.has(k)) { mine.add(k); add(asks, k) }
  }
}
const top = (o, n, min = 1) => Object.entries(o).filter(([, v]) => v >= min).sort((a, b) => b[1] - a[1]).slice(0, n)
process.stdout.write(JSON.stringify({ ok: true, at: now, today: ymd(now), windowDays: DAYS, h5, days, models, projects: Object.fromEntries(Object.entries(projects).sort((a, b) => b[1].replies - a[1].replies).slice(0, 8)), skills: top(skills, 15) }))
