// The pack: every principle and every playbook, read from their own files. Nothing here is specific to one kind of work.
//   principles/<name>.md   name, when it applies, how it is checked, then the rule in a few lines
//   playbooks/<name>.md    name, title, what it is for, whether it changes code, then its steps:
//       ## <id> | <stage> | <title>     must: true  (cannot be skipped)     principles: a, b     skills: x, y (tried in this order)
//       needs: Label, Label             (the headings its evidence must hold)                  then what to do, in plain words
//   repos/<name>.md        the house rules of one project (or of every project whose name fits `match`): its commands,
//       what must never be done there, and its own principles, each with the stages it applies to and the file it comes from
// The common principles hold everywhere; a project's own are added on top when an item is started in it.
// To add one: write the file. `problems()` says what is wrong with the pack; the tests fail while it says anything.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** The columns of the board, in order. Every step belongs to one. */
export const STAGES = ['understand', 'reproduce', 'fix', 'prove', 'review']
const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean)
function front(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r/g, '')); if (!m) return { head: {}, body: text }
  return { head: Object.fromEntries(m[1].split('\n').map((l) => /^([\w-]+):\s*(.*)$/.exec(l)).filter(Boolean).map((x) => [x[1], x[2].trim()])), body: m[2].trim() }
}
const files = (d) => readdirSync(path.join(HERE, d)).filter((f) => f.endsWith('.md')).sort().map((f) => ({ file: `${d}/${f}`, ...front(readFileSync(path.join(HERE, d, f), 'utf8')) }))

export const PRINCIPLES = Object.fromEntries(files('principles').map((p) => [p.head.name, { name: p.head.name, when: p.head.when || '', check: p.head.check || '', rule: p.body, file: p.file }]))
function steps(body) {
  return body.split(/^## /m).slice(1).map((part) => {
    const [first, ...rest] = part.split('\n'), [id, stage, title] = first.split('|').map((x) => x.trim()), meta = {}, text = []
    for (const l of rest) { const m = text.length ? null : /^(must|principles|skills|needs):\s*(.*)$/.exec(l); if (m) meta[m[1]] = m[2]; else text.push(l) }
    return { id, stage, title, must: meta.must === 'true', principles: list(meta.principles), skills: list(meta.skills), needs: list(meta.needs), text: text.join('\n').trim() }
  })
}
export const PLAYBOOKS = Object.fromEntries(files('playbooks').map((p) => [p.head.name, { name: p.head.name, title: p.head.title || p.head.name, for: p.head.for || '', changes: p.head.changes === 'true', steps: steps(p.body), file: p.file }]))

/** One project's profile, from its file. */
function profile(p) {
  const sec = Object.fromEntries(p.body.split(/^## /m).slice(1).map((s) => { const [h, ...r] = s.split('\n'); return [h.trim().toLowerCase(), r.join('\n').trim()] }))
  const principles = (sec.principles || '').split(/^### /m).slice(1).map((part) => {
    const [name, ...rest] = part.split('\n'), meta = {}, text = []
    for (const l of rest) { const m = text.length ? null : /^(when|stages|check|from):\s*(.*)$/.exec(l); if (m) meta[m[1]] = m[2].trim(); else text.push(l) }
    return { name: name.trim(), when: (meta.when || '').replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase()).replace(/\.$/, ''), stages: list(meta.stages), check: meta.check || '', from: meta.from || '', rule: text.join('\n').trim() }
  })
  return { name: p.head.name, title: p.head.title || p.head.name, match: p.head.match || '', stack: p.head.stack || '', file: p.file,
    commands: (sec.commands || '').split('\n').map((l) => /^([^:]{2,30}):\s*(.+)$/.exec(l)).filter(Boolean).map((m) => ({ name: m[1].trim(), run: m[2].trim() })),
    never: (sec.never || '').split('\n').map((l) => l.replace(/^[-*]\s*/, '').trim()).filter(Boolean), principles }
}
const extra = process.env.CORTEX_WORKS_REPOS
export const REPOS = [...files('repos'), ...(extra ? readdirSync(extra).filter((f) => f.endsWith('.md')).sort().map((f) => ({ file: 'repos/' + f, ...front(readFileSync(path.join(extra, f), 'utf8')) })) : [])].map(profile)
const fits = (r, name) => { try { return new RegExp(r.match, 'i').test(name) } catch { return false } }
/** The profile of a project, by its folder name. Null when it has none: then its own CLAUDE.md is all there is. */
export const repoOf = (name) => REPOS.find((r) => r.name === name) || REPOS.find((r) => r.match && fits(r, String(name || ''))) || null

/** Everything wrong with the pack, in plain words. Empty when it is sound. */
export function problems() {
  const out = [], used = new Set()
  for (const [k, p] of Object.entries(PRINCIPLES)) { if (!k || k === 'undefined') out.push(`${p.file}: has no name`); if (!p.when) out.push(`${p.file}: does not say when it applies`); if (!p.check) out.push(`${p.file}: does not say how it is checked`); if (p.rule.length < 60) out.push(`${p.file}: the rule is missing`); if (p.file !== `principles/${k}.md`) out.push(`${p.file}: the file name and the name differ`) }
  for (const [k, b] of Object.entries(PLAYBOOKS)) {
    if (b.file !== `playbooks/${k}.md`) out.push(`${b.file}: the file name and the name differ`); if (!b.for) out.push(`${b.file}: does not say what it is for`); if (b.steps.length < 2) out.push(`${b.file}: has fewer than two steps`)
    const ids = new Set()
    for (const s of b.steps) {
      const at = `${b.file} step "${s.id}"`; if (!/^[a-z][a-z-]*$/.test(s.id || '')) out.push(`${at}: its id must be lower-case letters`); if (ids.has(s.id)) out.push(`${at}: the id is used twice`); ids.add(s.id)
      if (!STAGES.includes(s.stage)) out.push(`${at}: unknown stage "${s.stage}"`); if (!s.title) out.push(`${at}: has no title`); if (!s.needs.length) out.push(`${at}: does not say what its evidence must hold`); if (!s.principles.length) out.push(`${at}: names no principle`); if (s.text.length < 30) out.push(`${at}: does not say what to do`)
      for (const p of s.principles) { used.add(p); if (!PRINCIPLES[p]) out.push(`${at}: names a principle that does not exist: ${p}`) }
    }
    if (!b.steps.at(-1)?.must) out.push(`${b.file}: the last step must be one that cannot be skipped`)
    if (b.changes && !b.steps.some((s) => s.stage === 'fix')) out.push(`${b.file}: changes code but has no step in the fix stage`)
  }
  for (const r of REPOS) {
    if (!r.name) out.push(`${r.file}: has no name`); if (!r.match) out.push(`${r.file}: does not say which projects it is for (match)`); else try { new RegExp(r.match) } catch { out.push(`${r.file}: its match is not a valid pattern`) }
    if (!r.principles.length) out.push(`${r.file}: has no principle of its own`); const seen = new Set()
    for (const p of r.principles) {
      const at = `${r.file} principle "${p.name}"`; if (!/^[a-z][a-z0-9-]*$/.test(p.name)) out.push(`${at}: its name must be lower-case words joined by dashes`); if (PRINCIPLES[p.name]) out.push(`${at}: a common principle already has this name`); if (seen.has(p.name)) out.push(`${at}: the name is used twice`); seen.add(p.name)
      if (!p.when) out.push(`${at}: does not say when it applies`); if (!p.check) out.push(`${at}: does not say how it is checked`); if (!p.from) out.push(`${at}: does not say which file of the project it comes from`); if (p.rule.length < 40) out.push(`${at}: the rule is missing`)
      if (!p.stages.length || p.stages.some((s) => !STAGES.includes(s))) out.push(`${at}: its stages must be from ${STAGES.join(', ')}`)
    }
  }
  for (const k of Object.keys(PRINCIPLES)) if (!used.has(k)) out.push(`principles/${k}.md: no playbook uses it`)
  return out
}
/** What the screen shows of the pack. */
export const about = () => ({ stages: STAGES, principles: Object.values(PRINCIPLES).map(({ file: _f, ...p }) => p), repos: REPOS.map(({ file: _f, ...r }) => r), playbooks: Object.values(PLAYBOOKS).map((b) => ({ name: b.name, title: b.title, for: b.for, changes: b.changes, steps: b.steps.map(({ text: _t, ...s }) => s) })) })
