// The gate: a step is done only when its evidence file passes these checks. The worker's word alone never moves an item.
// An evidence file is plain text:
//     result: pass | skip | blocked
//     principles: fix-root-causes, smallest-change
//     Cause: src/login.js:42 compares the count with > instead of >=
//     How I know: logged the count: 3 attempts, the branch was not taken
// What is checked here: the shape of the evidence, and what git itself says about the folder. Whether a pasted output is
// true cannot be checked by a rule: that is what the lead's review of a ready item is for.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Split an evidence file into its head lines and the text under each needed heading. */
export function read(text, needs) {
  const t = String(text || '').replace(/\r/g, ''), head = {}
  const lines = t.split('\n'); let i = 0
  for (; i < lines.length; i++) { const m = /^\s*(result|principles)\s*:\s*(.*)$/i.exec(lines[i]); if (m) head[m[1].toLowerCase()] = m[2].trim(); else if (lines[i].trim() && lines[i].trim() !== '---') break }
  const body = lines.slice(i).join('\n').trim(), found = {}
  const mark = needs.map((n) => ({ n, m: new RegExp(`^[ \\t]*(?:#{1,4}[ \\t]*|\\*\\*)?${esc(n)}\\b(?:\\*\\*)?[ \\t]*:?(?:\\*\\*)?[ \\t]*`, 'im').exec(body) })).filter((x) => x.m).sort((a, b) => a.m.index - b.m.index)
  mark.forEach((x, k) => { found[x.n] = body.slice(x.m.index + x.m[0].length, mark[k + 1] ? mark[k + 1].m.index : undefined).trim() })
  return { result: (head.result || '').toLowerCase().split(/\s/)[0], principles: (head.principles || '').split(',').map((x) => x.trim()).filter(Boolean), body, found }
}
const LATE = ['fix', 'prove', 'review']
const TEST = /(?:^|[/._-])(?:tests?|specs?|__tests__|e2e)(?:[/._-]|$)/i
/**
 * Judge one step. `git` is what the folder itself shows (null when the work has no folder of its own):
 *   { files: [names changed since the work started, committed or not], pushed: true|false }
 * Returns { state: 'done' | 'skipped' | 'blocked' | 'rejected', note }.
 */
export function judge(step, text, git, changes) {
  const e = read(text, step.needs)
  if (!e.result) return { state: 'rejected', note: 'The first line must be "result: pass", "result: skip" or "result: blocked".' }
  if (e.result === 'blocked') return e.body.length < 20 ? { state: 'rejected', note: 'A blocked step must say what you tried and exactly what you need.' } : { state: 'blocked', note: e.body.slice(0, 600) }
  if (e.result === 'skip') {
    if (step.must) return { state: 'rejected', note: 'This step cannot be skipped. Do it, or write "result: blocked" with what you need.' }
    return e.body.length < 20 ? { state: 'rejected', note: 'A skipped step must give its reason.' } : { state: 'skipped', note: e.body.slice(0, 600) }
  }
  if (e.result !== 'pass') return { state: 'rejected', note: `"result: ${e.result}" is not known. Use pass, skip or blocked.` }
  // "Left for you: Nothing" is a real answer; every other part needs more than a word
  const missing = step.needs.filter((n) => (e.found[n] || '').replace(/\s/g, '').length < (/^left for/i.test(n) ? 2 : 8))
  if (missing.length) return { state: 'rejected', note: `The evidence must hold ${missing.map((n) => `"${n}:"`).join(' and ')} with real content under ${missing.length > 1 ? 'each' : 'it'}.` }
  if (!e.principles.some((p) => step.principles.includes(p) || (step.house || []).includes(p))) return { state: 'rejected', note: `Name the principle that shaped this step on a "principles:" line. This step's are: ${step.principles.join(', ')}.` }
  if (git && changes) {
    // from the first step that changes code onwards; what was understood before stays accepted
    if (git.pushed && LATE.includes(step.stage)) return { state: 'rejected', note: 'The branch was pushed. Nothing may leave this computer before the lead presses for it.' }
    if (step.stage === 'fix' && !git.files.length) return { state: 'rejected', note: 'The step says code was changed, but git shows no changed file in this folder.' }
    if (step.id === 'tests' && !git.files.some((f) => TEST.test(f))) return { state: 'rejected', note: 'The step says a test was added, but git shows no changed test file in this folder.' }
  }
  return { state: 'done', note: '' }
}
/** The decision log the worker keeps: one line per decision, tab-separated: time, step, decision, reason, evidence, result. */
export const log = (text) => String(text || '').split('\n').map((l) => l.split('\t')).filter((c) => c.length >= 3 && c[2].trim() && !/^time$/i.test(c[0].trim())).slice(-60).map(([at, step, decision, reason = '', evidence = '', result = '']) => ({ at: at.trim().slice(0, 40), step: step.trim().slice(0, 40), decision: decision.trim().slice(0, 400), reason: reason.trim().slice(0, 400), evidence: evidence.trim().slice(0, 400), result: result.trim().slice(0, 200) }))
