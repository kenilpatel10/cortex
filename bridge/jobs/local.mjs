// What is on this computer: projects, their branches, and the Hivemind terminals. Reading only, except `send`, which types into a terminal.
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { D, ROOTS, TILE } from './core.mjs'

let PJ = { at: 0, v: [] }
export async function projects() {
  if (Date.now() - PJ.at < 60000) return PJ.v
  const m = new Map()
  for (const r of (await D.cached()).repos) m.set(r.path, { name: r.name, path: r.path })
  for (const root of ROOTS) for (const n of await readdir(root).catch(() => [])) { const p = path.join(root, n), g = await stat(path.join(p, '.git')).catch(() => null); if (g?.isDirectory() && !m.has(p)) m.set(p, { name: n, path: p }) }
  PJ = { at: Date.now(), v: [...m.values()] }; return PJ.v
}
/** The Hivemind workspace that holds your terminals: new ones go there, in the group of the right folder. */
export async function home() { const n = {}, s = await D.cached(); if (s.hiveLoose) return '*'; for (const x of s.sessions) n[x.repoPath] = (n[x.repoPath] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || s.repos[0]?.path }
/** Only the terminals, straight from Hivemind: cheap enough to ask every few seconds, unlike the full scan of every project. */
/** How `hive` is told which workspace: by its folder, or not at all when Hivemind keeps one workspace for everything ('*'). */
export const ws = (w) => (w && w !== '*' ? [`--repo=${w}`] : [])
export async function terms() { const w = await home(); if (!w) return null; const r = await D.sh('hive', ['ctl', 'agents', ...ws(w), '--json']); try { const l = JSON.parse(r.out).agents; if (l) return l } catch { /* the Hivemind app is closed */ } return D.deckSend ? (await D.cached()).sessions : null }
export async function groups() { const w = await home(); if (!w) return []; const r = await D.sh('hive', ['ctl', 'frames', ...ws(w), '--json']); try { return (JSON.parse(r.out).frames || []).map((f) => ({ id: f.id, name: f.name })) } catch { return [] } }
/** Where the pull requests of this project live, worked out from an open pull request's own address. Used when the folder's saved remotes are stale or point somewhere else. */
export async function prHome(repo) {
  if (process.env.CORTEX_PR_GIT) return [process.env.CORTEX_PR_GIT]
  const urls = (await g(repo, ['remote', '-v'])).out, names = new Set([path.basename(repo), ...[...urls.matchAll(/\/([\w.-]+?)(?:\.git)?\s+\(fetch\)/g)].map((m) => m[1])])
  const pr = ((await self('/api/azure'))?.prs || []).find((p) => names.has(p.repo) && /^https:\/\/dev\.azure\.com\/[\w.-]+\/[\w.%-]+\/_git\/[\w.-]+\//.test(p.url || '')); if (!pr) return []
  const [, org, proj, name] = /^https:\/\/dev\.azure\.com\/([\w.-]+)\/([\w.%-]+)\/_git\/([\w.-]+)\//.exec(pr.url), ssh = `git@ssh.dev.azure.com:v3/${org}/${proj}/${name}`, web = `https://dev.azure.com/${org}/${proj}/_git/${name}`
  return /https?:\/\/[^\s]*dev\.azure\.com/.test(urls) && !/ssh\.dev\.azure\.com/.test(urls) ? [web, ssh] : [ssh, web]
}
export const g = (repo, a, t = 15000) => D.sh('git', ['-C', repo, ...a], undefined, t)
export async function remotes(repo) { const r = (await g(repo, ['remote'])).out.split('\n').filter((x) => x && !/^old/i.test(x)); return r.sort((a, b) => (b === 'azure') - (a === 'azure') || (b === 'origin') - (a === 'origin')) }
/** Branches of a project whose name holds a number or a word from the request. */
export async function refs(repo, text) {
  const rs = await remotes(repo), out = new Map(), want = [...new Set((text.match(/\d{4,6}|[A-Za-z][\w.-]{3,}(?:\/[\w./-]+)?/g) || []).map((x) => x.toLowerCase()))].filter((x) => !/^(check|this|that|branch|server|with|from|start|bring|code|ticket|terminal|claude|agent|agents|details?|having|live|track|tracking|layout|correct|master|main)$/.test(x))
  if (!want.length) return []
  const all = (await g(repo, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)', 'refs/heads', 'refs/remotes'])).out.split('\n')
  for (const f of all) {
    let m = /^refs\/heads\/(.+)$/.exec(f), name = m?.[1], from = 'local'; if (!name) { m = /^refs\/remotes\/([^/]+)\/(.+)$/.exec(f); if (!m || !rs.includes(m[1]) || m[2] === 'HEAD') continue; name = m[2]; from = m[1] }
    const low = name.toLowerCase(), score = want.reduce((n, w) => n + (low === w ? 100 : /^\d+$/.test(w) ? (low.includes(w) ? 30 : 0) : low.includes(w) ? w.length : 0), 0); if (!score) continue
    const e = out.get(name) || { name, from: [], score }; e.from.push(from); out.set(name, e)
  }
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, 12)
}
/** Ask this bridge itself (the TFS and pull request reads live there). */
export async function self(p) { try { const r = await fetch(`http://127.0.0.1:${D.port}${p}`, { signal: AbortSignal.timeout(25000) }); return await r.json() } catch { return null } }
export const plain = (h) => String(h || '').replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

export const nice = (t) => String(t).replace(/[^\w .:#-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) || 'Work'
export const fail = (o) => /FORBIDDEN/.test(o.err || '') ? 'Hivemind did not allow it: this needs `hive grant create` once.' : (o.err || 'Hivemind did not answer').slice(0, 200)
/** Type a message into a terminal. Returns what went wrong, or nothing. */
export async function send(tile, text) { if (!TILE.test(tile || '')) return 'This work has no terminal.'; const o = await D.sh('hive', ['ctl', 'send', '--json', tile, String(text).replace(/^-+/, '')], undefined, 20000); if (o.ok) return ''; const r = await D.deckSend?.(tile, text).catch(() => null); return r?.ok ? '' : fail(o) }
export async function focus(j) { if (!TILE.test(j.tile || '')) return 'This work has no terminal.'; const o = await D.sh('hive', ['ctl', 'focus', j.tile, '--json']); return o.ok ? '' : fail(o) }
