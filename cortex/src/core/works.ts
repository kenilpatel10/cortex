import { pushLocal } from './notify'

/** The works: any bug, improvement or question, worked through a playbook of principles. The bridge (lead-hub/works) keeps the items and judges each step's evidence; this is its live state. */
export type StepState = 'todo' | 'done' | 'skipped' | 'blocked' | 'rejected' | 'waiting'
export interface WStep { id: string; stage: string; title: string; must: boolean; principles: string[]; skills: string[]; needs: string[]; /** The project's own rules that apply to this step. */ house?: string[]; state: StepState; note: string; evidence?: string; named?: string[]; at?: number }
export interface WLog { at: string; step: string; decision: string; reason: string; evidence: string; result: string }
export interface WItem {
  id: string; at: number; title: string; text: string; kind: string; why: string; /** The project its terminal opens in. */ project: string; /** Other projects it changes too, each on the same branch in its own folder. */ edits?: string[]; /** Other projects it is about: read where they are, never changed. */ also?: string[]; from: string; /** The project profile whose rules it carries. */ repo?: string; /** Every profile whose rules it carries, when it changes several projects. */ repos?: string[]
  /** The folders made for the other projects it changes. */ parts?: { name: string; folder: string }[]
  state: 'new' | 'working' | 'blocked' | 'ready' | 'done'; stage: string; steps: WStep[]; decisions?: number; log?: WLog[]
  job?: string; branch?: string; folder?: string; own?: boolean; tile?: string; fail?: string; /** What its terminal is waiting on, when it shows a question instead of working. */ asks?: string; startedAt?: number; readyAt?: number
  git?: { files: number; names: string[]; commits: number; pushed: boolean; each?: { name: string; files: number; commits: number; pushed: boolean }[] }
}
export interface Principle { name: string; when: string; check: string; rule: string }
export interface Playbook { name: string; title: string; for: string; changes: boolean; steps: Omit<WStep, 'state' | 'note'>[] }
export interface RepoRule extends Principle { stages: string[]; from: string }
export interface Repo { name: string; title: string; match: string; stack: string; commands: { name: string; run: string }[]; never: string[]; principles: RepoRule[] }
export interface Pack { stages: string[]; principles: Principle[]; playbooks: Playbook[]; repos: Repo[]; problems: string[] }
/** The profile a project gets, by its folder name. */
export const repoFor = (p: Pack | null, name: string): Repo | undefined => p?.repos.find((r) => r.name === name) ?? p?.repos.find((r) => { try { return !!r.match && new RegExp(r.match, 'i').test(name) } catch { return false } })

/** A project on this computer. `copies` is above one when two folders share the name: the one at `dir` is used. */
export interface Place { name: string; dir: string; rules: boolean; copies: number }
let all: WItem[] = [], projects: string[] = [], places: Place[] = [], pk: Pack | null = null, got = false
const ls = new Set<() => void>(), was = new Map<string, string>()
export const works = () => all
export const workProjects = () => projects
export const workPlaces = () => places
export const pack = () => pk
export const onWorks = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
/** The columns of the board. */
export const COLS: [string, string][] = [['intake', 'Intake'], ['understand', 'Understand'], ['reproduce', 'Reproduce'], ['fix', 'Fix'], ['prove', 'Prove'], ['review', 'Review'], ['ready', 'Ready']]

const asked = new Map<string, string>()
function take(v: WItem[]) {
  all = v
  for (const i of v) {
    const o = was.get(i.id); was.set(i.id, i.state); const oa = asked.get(i.id) ?? ''; asked.set(i.id, i.asks ?? '')
    if (got && i.asks && i.asks !== oa) pushLocal({ type: 'job.needs', tone: 'warn', title: i.title, body: ('Its terminal is asking, so nothing is being done: ' + i.asks).slice(0, 200), key: i.id + ':asks' })
    if (got && o && o !== i.state) {
      if (i.state === 'ready') pushLocal({ type: 'job.done', tone: 'good', title: i.title, body: 'Every step has accepted evidence. It is ready for your review.', key: i.id })
      if (i.state === 'blocked') pushLocal({ type: 'job.needs', tone: 'warn', title: i.title, body: (i.steps.find((s) => s.state === 'blocked')?.note ?? 'It needs you.').slice(0, 200), key: i.id })
    }
  }
  got = true; ls.forEach((f) => f())
}
export async function pullWorks(): Promise<void> { try { const r = (await (await fetch('/api/works', { cache: 'no-store' })).json()) as { items?: WItem[]; projects?: string[]; places?: Place[] }; if (r.projects) projects = r.projects; places = r.places ?? projects.map((name) => ({ name, dir: '', rules: false, copies: 1 })); if (r.items) take(r.items) } catch { /* the bridge is away: keep what is shown */ } }
export async function pullPack(): Promise<Pack | null> { if (pk) return pk; try { pk = (await (await fetch('/api/works?about=1', { cache: 'no-store' })).json()) as Pack; ls.forEach((f) => f()) } catch { /* later */ } return pk }
/** One item with its evidence and decision log. */
export async function workItem(id: string): Promise<WItem | null> { try { return ((await (await fetch('/api/works?id=' + encodeURIComponent(id), { cache: 'no-store' })).json()) as { item?: WItem }).item ?? null } catch { return null } }
export async function workDo(b: object): Promise<{ ok: boolean; why?: string; item?: WItem; made?: string[] }> {
  try { const r = (await (await fetch('/api/works', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(b) })).json()) as { ok: boolean; why?: string; item?: WItem; made?: string[] }; void pullWorks(); return r } catch { return { ok: false, why: 'The Cortex app is not running.' } }
}
/** What the words alone say: the playbook they choose, why, and the projects they name. Nothing is added. */
export async function workRoute(text: string): Promise<{ kind: string; why: string; list: boolean; named: string[] } | null> {
  try { const r = (await (await fetch('/api/works', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ do: 'route', text }) })).json()) as { ok: boolean; kind: string; why: string; list: boolean; named?: string[] }; return r.ok ? { kind: r.kind, why: r.why, list: r.list, named: r.named ?? [] } : null } catch { return null }
}
let started = false
export function startWorks(): void {
  if (started) return; started = true; void pullWorks()
  try { const es = new EventSource('/api/events'); es.addEventListener('works', (e) => { try { take((JSON.parse((e as MessageEvent<string>).data) as { items: WItem[] }).items) } catch { /* next one */ } }); es.addEventListener('hello', () => void pullWorks()) } catch { /* the first read stays */ }
}
