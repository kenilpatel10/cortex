import { copyFile, lstat, mkdir, readdir, readFile, symlink } from 'node:fs/promises'
import path from 'node:path'
import { exists, HOME, REF, WORK } from '../core.mjs'
import { g, prHome, remotes } from '../local.mjs'

/** Make a fresh folder able to run: link the packages of your main folder, entry by entry, so each folder keeps its own build cache, and copy the local settings files git ignores. */
async function ready(j, repo) {
  if (j.folder === repo) return ''; let note = ''
  for (const f of ['.env.local', '.env.development.local']) if (await exists(path.join(repo, f)) && !await exists(path.join(j.folder, f)) && (await g(repo, ['check-ignore', '-q', f])).ok) await copyFile(path.join(repo, f), path.join(j.folder, f))
  const from = path.join(repo, 'node_modules'), to = path.join(j.folder, 'node_modules'); if (!await exists(from) || await lstat(to).catch(() => null)) return note
  await mkdir(to)
  for (const n of await readdir(from)) {
    if (n[0] === '.' && n !== '.bin') continue
    if (n[0] === '@') { await mkdir(path.join(to, n)); for (const m of await readdir(path.join(from, n))) await symlink(path.join(from, n, m), path.join(to, n, m)) } else await symlink(path.join(from, n), path.join(to, n))
  }
  j.linked = true
  const deps = async (d) => { try { const p = JSON.parse(await readFile(path.join(d, 'package.json'), 'utf8')); return JSON.stringify([p.dependencies, p.devDependencies]) } catch { return '' } }
  if (await deps(repo) !== await deps(j.folder)) note = ' This branch lists different packages from your main folder, so something may be missing.'
  return note
}
export default {
  kind: 'folder', stops: true, outside: 'the shared git copy, reading only (fetch)',
  does: 'Gets the code of a branch. Work that changes code or needs a server gets its own folder in the common work folder; only looking makes no folder. The branch of a folder you have open is never changed.',
  async run(j) {
    const repo = j.project.path; if (!j.branch) { j.folder = repo; return 'No other branch asked, so this is your own folder.' }
    if (!REF.test(j.branch) || j.branch.includes('..')) throw new Error('That branch name is not valid.')
    const wt = (await g(repo, ['worktree', 'list', '--porcelain'])).out.split('\n\n').map((x) => ({ path: /^worktree (.+)$/m.exec(x)?.[1], branch: /^branch refs\/heads\/(.+)$/m.exec(x)?.[1] })).find((x) => x.branch === j.branch && x.path)
    if (wt && await exists(wt.path)) { j.folder = wt.path; j.reused = true; const n = (await g(wt.path, ['status', '--porcelain'])).out.split('\n').filter(Boolean).length; await ready(j, repo); return `Already open in ${path.basename(wt.path)}${n ? `, which has ${n} changed file${n > 1 ? 's' : ''} of its own` : ''}. I use it as it is.` }
    const rs = await remotes(repo), local = (await g(repo, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + j.branch])).ok
    const find = async (name) => { for (const m of rs) { const f = await g(repo, ['fetch', '--no-tags', m, `+refs/heads/${name}:refs/remotes/${m}/${name}`], 120000); if (f.ok || (await g(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/${m}/${name}`])).ok) return `${m}/${name}` }
      // no saved remote has it: ask the place the pull requests themselves live (reading only, kept under its own name)
      for (const u of await prHome(repo)) if ((await g(repo, ['-c', 'core.sshCommand=ssh -o BatchMode=yes', 'fetch', '--no-tags', u, `+refs/heads/${name}:refs/remotes/cortex/${name}`], 120000)).ok) return `cortex/${name}`
      return null }
    // only looking: no folder is made. Claude reads the branch with git from your own folder, which stays as it is
    if (!j.change && !j.wantServer && !j.fresh) { const ref = await find(j.branch) || (local ? j.branch : null); if (!ref) throw new Error(`The branch ${j.branch} could not be read from the server.`); j.folder = repo; j.view = ref; return `No new folder: this is only looking, so ${j.branch} is read from your ${path.basename(repo)} folder, which stays as it is.` }
    delete j.view
    let dir = path.join(WORK, path.basename(repo), j.branch.replace(/[^\w.-]+/g, '-')), n = 2; const d0 = dir; while (await exists(dir)) dir = d0 + '-' + n++
    await mkdir(path.dirname(dir), { recursive: true })
    let r, note = ''
    if (local) { r = await g(repo, ['worktree', 'add', dir, j.branch], 180000); const b = (await g(repo, ['rev-list', '--count', `${j.branch}..${j.branch}@{upstream}`])).out.trim(); if (+b) note = ` The shared copy has ${b} newer commit${b === '1' ? '' : 's'}; I did not pull them.` }
    else {
      const there = await find(j.branch)
      if (there) { r = await g(repo, ['worktree', 'add', there.startsWith('cortex/') ? '--no-track' : '--track', '-b', j.branch, dir, there], 180000); j.fresh = false }
      else { if (!j.fresh) throw new Error(`The branch ${j.branch} could not be read from the server.`); let from = null; for (const b of j.base ? [j.base] : ['master', 'main']) if (!from && (!j.base || REF.test(b))) from = await find(b); if (!from) throw new Error(j.base ? `I could not find ${j.base} to start from.` : 'I could not find master or main to start from.'); r = await g(repo, ['worktree', 'add', '--no-track', '-b', j.branch, dir, from], 180000); note = ` Started from ${from}.` }
    }
    if (!r.ok) throw new Error(r.err || 'git could not make the folder'); j.folder = dir
    return (dir.startsWith(HOME + path.sep) ? '~/' + path.relative(HOME, dir) : dir) + '.' + note + await ready(j, repo)
  },
}
