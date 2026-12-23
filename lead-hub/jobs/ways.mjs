// How Claude does each sort of work in a terminal: which skill it should use, and how it must report at the end.
// The first way whose `when` fits is taken. A skill is only named when it is really installed for that terminal:
// in the project's .claude/skills, in your own ~/.claude/skills, or in a plugin. Otherwise Claude works without one.
// To add a way: add a line here, and a case to test/cases.mjs.
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { exists, HOME } from './core.mjs'

const backend = (j) => /itsm-server/i.test(j.project?.name || ''), bug = (j) => /bug/i.test(j.tfs?.type || '')
const CHANGE = 'Finish with a short report under exactly these headings: Cause, Changed, Checked, Left for you.'
const LOOK = 'Finish with a short report under exactly these headings: Found, What I would do, Not sure about.'
export const WAYS = [
  { name: 'review', for: 'reviewing a branch or pull request, without changing it', when: (j) => !j.change && /\brev(?:iew|eiw|ew)\w*/i.test(j.brief || ''), skills: (j) => backend(j) ? ['lead-review-server'] : ['lead-review', 'review-pr', 'review'], report: 'Finish with the verdict, then the findings, most serious first, each with its file and line.' },
  { name: 'tests', for: 'writing or adding tests', when: (j) => j.change && /\b(?:write|add|creat\w*|cover\w*|missing)\b.{0,40}\btests?\b/i.test(j.brief || ''), skills: () => ['write-tests', 'test-module'], report: CHANGE },
  { name: 'bugfix', for: 'fixing a bug ticket', when: (j) => j.change && bug(j), skills: (j) => backend(j) ? ['serviceops-dev'] : ['bugfix'], report: CHANGE },
  { name: 'feature', for: 'building what a ticket asks for', when: (j) => j.change && !!j.tfs, skills: (j) => backend(j) ? ['serviceops-dev'] : ['build-feature'], report: CHANGE },
  { name: 'change', for: 'any other change to code', when: (j) => !!j.change, skills: (j) => backend(j) ? ['serviceops-dev'] : [], report: CHANGE },
  { name: 'look', for: 'only looking and explaining', when: () => true, skills: (j) => backend(j) ? ['serviceops-dev'] : [], report: LOOK },
]
const ROOT = process.env.CORTEX_SKILLS || path.join(HOME, '.claude')
let plug = { at: 0, v: new Set() }
/** Skill names that come with your installed plugins. Looked up at most every five minutes. */
async function plugins() {
  if (Date.now() - plug.at < 300000) return plug.v
  const v = new Set(), ls = (d) => readdir(d).catch(() => []), c = path.join(ROOT, 'plugins', 'cache')
  for (const m of await ls(c)) for (const p of await ls(path.join(c, m))) for (const ver of await ls(path.join(c, m, p))) for (const s of await ls(path.join(c, m, p, ver, 'skills'))) v.add(s)
  plug = { at: Date.now(), v }; return v
}
/** Is this skill really there for a terminal opened in `dir`: in the project, in your own skills, or in a plugin? */
export const hasSkill = async (s, dir) => (dir && await exists(path.join(dir, '.claude', 'skills', s))) || await exists(path.join(ROOT, 'skills', s)) || (await plugins()).has(s)
/** The way for this job, and the first of its skills that the terminal will really have. */
export async function wayOf(j, dir) {
  const w = WAYS.find((x) => x.when(j)); let skill = ''
  for (const s of w.skills(j)) if (await hasSkill(s, dir)) { skill = s; break }
  return { name: w.name, skill, report: w.report }
}
