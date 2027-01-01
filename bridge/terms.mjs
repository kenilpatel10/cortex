// Starting and steering Hivemind sessions from the Terminals screen: what can be started, past sessions to go on with, and opening one.
// Every value from the page is checked against what is really there (known folders, installed agents, fixed lists) before `hive` is called, and nothing goes through a shell.
import { projects } from './jobs/local.mjs'

/** How much a session may do by itself. The modes that skip every question are left out here on purpose: only the Terminals screen has those, below. */
export const MODES = [{ id: '', name: 'Ask me first (default)' }, { id: 'plan', name: 'Plan only, change nothing' }, { id: 'acceptEdits', name: 'Edit files without asking' }]
/** What the Terminals screen of the app itself can choose. There you asked for agents that go ahead without questions. */
export const DECKMODES = [{ id: '', name: 'As set in Claude or Codex' }, { id: 'bypass', name: 'Bypass: never ask' }, { id: 'auto', name: 'Auto: ask only when it is risky' }, ...MODES.slice(1)]
export const MODELS = [{ id: '', name: 'Default model' }, { id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'haiku', name: 'Haiku' }]
/** Panels Hivemind can open beside a session. They open in the Hivemind window. */
export const TOOLS = [{ id: '@hivemind/code/files', name: 'Files' }, { id: '@hivemind/code/changes', name: 'Changes' }, { id: '@hivemind/code/editor', name: 'Code editor' }, { id: '@hivemind/code/search', name: 'Search' }, { id: '@hivemind/issues/issues', name: 'Issues' }]
const TILE = /^tile-[a-z0-9-]+$/i, SESSION = /^[A-Za-z0-9][\w-]{7,79}$/
const json = (r) => { try { return JSON.parse(r.out) } catch { return {} } }
const why = (r) => (/UNAVAILABLE/.test(r.err || '') ? 'Hivemind is not running. Open it, then try again.' : /FORBIDDEN/.test(r.err || '') ? 'Hivemind did not allow it for this workspace. Run `hive grant create` for it once.' : r.err || 'Hivemind did not answer.')
export const cleanName = (s) => String(s || '').replace(/[^\w .:#-]/g, '').replace(/^-+/, '').trim().slice(0, 80)

const agents = async (sh) => (json(await sh('hive', ['agents', 'list', '--found', '--json'])).agents || []).filter((a) => a.id && !a.error && !a.disabled).map((a) => a.id)
const frames = async (sh) => json(await sh('hive', ['ctl', 'frames', '--json'])).frames || []

/** What the New terminal form offers. */
export async function termOptions(sh) {
  const [a, p] = await Promise.all([agents(sh), projects()])
  return { ok: true, agents: a, folders: p.map(({ name, path }) => ({ name, path })).sort((x, y) => x.name.localeCompare(y.name)), modes: MODES, models: MODELS, tools: TOOLS }
}
/** Earlier sessions of an agent in a project, newest first. */
export async function termSessions(sh, agent, folder, known) {
  if (!(known || await projects()).some((p) => p.path === folder)) return { ok: false, error: 'That folder is not one of your projects.' }
  if (!(await agents(sh)).includes(agent)) return { ok: false, error: 'That agent is not installed.' }
  const r = await sh('hive', ['ctl', 'sessions', agent, `--cwd=${folder}`, '--limit=20', '--json'], undefined, 15000), j = json(r)
  return r.ok ? { ok: true, resumable: j.resumable !== false, sessions: (j.sessions || []).filter((s) => SESSION.test(s.id || '')).map((s) => ({ id: s.id, title: String(s.title || s.prompt || s.id).replace(/\s+/g, ' ').slice(0, 120), at: Number(s.updated) || 0 })) } : { ok: false, error: why(r) }
}
/** Opens the project's folder in Hivemind (or uses the one that is open) and starts the agent in it. */
export async function termNew(sh, j, more = [], modes = MODES) {
  const folder = String(j.folder || ''), agent = String(j.agent || ''), mode = String(j.mode || ''), model = String(j.model || ''), resume = String(j.resume || ''), prompt = String(j.prompt || '').trim().slice(0, 12000)
  const known = [...await projects(), ...more], p = known.find((x) => x.path === folder)
  if (!p) return { ok: false, error: 'That folder is not one of your projects.' }
  if (!(await agents(sh)).includes(agent)) return { ok: false, error: 'That agent is not installed.' }
  if (!modes.some((m) => m.id === mode) || !MODELS.some((m) => m.id === model)) return { ok: false, error: 'That mode or model is not known.' }
  if (resume && !SESSION.test(resume)) return { ok: false, error: 'That past session is not known.' }
  const f = await sh('hive', ['ctl', 'frame', 'add', `--folder=${p.path}`, '--json'], undefined, 20000), frame = json(f).frame
  if (!f.ok || !frame) return { ok: false, error: why(f) }
  const a = ['ctl', 'spawn', `--frame=${frame}`, `--agent=${agent}`, '--no-report', '--json'], name = cleanName(j.name)
  if (name) a.push(`--name=${name}`)
  if (mode === 'bypass') a.push('--mode=yolo') // Hivemind's word for it, for every agent
  if (agent === 'claude') { if (mode && mode !== 'bypass') a.push(`--mode=${mode}`); if (model) a.push(`--model=${model}`) }
  if (resume) a.push(`--resume=${resume}`); else if (prompt) a.push(`--prompt=${prompt}`)
  const o = await sh('hive', a, undefined, 30000), tile = json(o).tile
  return o.ok && TILE.test(tile || '') ? { ok: true, tile } : { ok: false, error: why(o) }
}
/** Operations on one known session that need more than its id. Gives the arguments for `hive`, or what is wrong. */
export async function termArgs(sh, j, knows) {
  if (j.op === 'connect' || j.op === 'disconnect') return knows(j.to) && j.to !== j.tile ? { args: ['ctl', j.op, j.tile, j.to, '--json'] } : { error: 'Choose another session.' }
  if (j.op === 'tool') {
    if (!TOOLS.some((t) => t.id === j.tool)) return { error: 'That panel is not known.' }
    const t = (json(await sh('hive', ['ctl', 'tiles', '--json'])).tiles || []).find((x) => x.tile === j.tile), f = t && (await frames(sh)).find((x) => x.id === t.frame)
    return f ? { args: ['ctl', 'open-tool', j.tool, `--frame=${f.id}`, '--json'] } : { error: 'The folder of this session is not open in Hivemind.' }
  }
  return null
}
