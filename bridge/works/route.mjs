// Which playbook an item gets, from its own words. Rules only: no AI is asked. The first rule that fits wins, and the
// lead can change the playbook on the card before it starts. To add a rule: add a line, and a case to test/works.mjs.
const RULES = [
  ['look', /^(?:please )?(?:why|how|what|where|which|who|when|explain)\b/i, 'it is a question'],
  ['review', /^(?:please )?(?:lead[- ])?rev(?:iew|eiw|ew)\w*\b|\brev(?:iew|eiw|ew)\w* (?:the |this |that |my |his |her |their )?(?:pr|pull request|branch|changes)\b|\bpull request\b|\bpr ?#?\d{2,6}\b/i, 'it asks for a review'],
  ['tests', /^(?:please )?(?:write|add|create|generate|cover|repair)\b[^\n]{0,80}\b(?:tests?|specs?|e2e|coverage)\b|\b(?:unit tests? for|e2e (?:tests? )?for|test coverage|missing tests?|has no tests?)\b/i, 'it asks for tests'],
  ['docs', /^(?:please )?(?:document|write (?:up |the |a |an )*(?:docs?|documentation|readme|guide|changelog|release notes))\b|\b(?:update|add to|correct|rewrite) (?:the )?(?:readme|docs?|documentation|changelog)\b/i, 'it asks for documentation'],
  ['security', /\b(?:xss|csrf|ssrf|inject\w*|vulnerab\w*|vapt|secur\w*|sanit\w*|exploit\w*|cve-\d+|csp|unsafe|leak(?:s|ed|ing)? (?:token|password|secret)\w*)\b/i, 'it is about a weakness'],
  ['performance', /\b(?:slow\w*|lag\w*|perf\w*|speed\w*|takes? (?:too |so |very )?long|memory leak\w*|freez\w*|hangs?|lcp|inp|cls|tbt|fcp|bundle size|too heavy)\b/i, 'it is about speed or weight'],
  ['refactor', /\b(?:refactor\w*|clean ?up|restructur\w*|simplif\w*|renam\w*|extract\w*|split (?:up|the|this)|remove (?:unused|dead)\w*|dead code|dedup\w*|migrat\w*)\b/i, 'it changes structure, not behaviour'],
  ['task', /^(?:please )?(?:upgrade|bump|install|set ?up|configure|automate|backport|scaffold|bootstrap|generate|convert|(?:create|write|add) (?:a |an |the )?(?:script|job|pipeline|config\w*|workflow)|update (?:the |all |our )?(?:dependenc\w*|packages?|versions?|lock ?file))\b/i, 'it is a job to do, not behaviour to change'],
  ['bug', /\b(?:bug\w*|broken|not work\w*|(?:doesn'?t|does not|isn'?t|is not|won'?t|cannot|can'?t|not) (?:work|show|open|load|save|send|update|appear|close)\w*|fail\w*|errors?|crash\w*|wrong\w*|incorrect\w*|regress\w*|reject\w*|issue|defect|blank|fix\w*|missing|stays?|stuck|still|instead of|unable|no longer|never|disappear\w*|duplicat\w*|twice|overlap\w*|cut off|typos?|misalign\w*|gr[ae]yed)\b/i, 'it describes something that works wrongly'],
  ['look', /^(?:please )?(?:check|investigat\w*|analy[sz]e|look (?:at|into)|find out|tell me|is|are|does|do)\b/i, 'it asks to look, not to change'],
]
/** `type` is the TFS item type when the item came from a ticket: a Bug is a bug whatever its words say. */
export function route(text, type) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/^[\s#>*•-]+/, '').replace(/[*_`]+/g, '').trim()).filter(Boolean), t = lines.join('\n')
  if (/bug/i.test(type || '')) return { kind: 'bug', why: 'the ticket is a Bug' }
  // a long brief says what it wants in its first line; a word like "fix" or "missing" somewhere in its many lines does not make it a bug
  if (lines.length > 3 && /^(?:please )?(?:analy[sz]e|investigat\w*|audit|study|understand|explain|compare|map|trace|check|look (?:at|into)|find out|why|how|what|where|which)\b/i.test(lines[0])) return { kind: 'look', why: 'it is a long brief that opens by asking to look, not to change' }
  for (const [kind, re, why] of RULES) if (re.test(t)) return { kind, why }
  return { kind: 'improvement', why: 'nothing says it is broken, so it is taken as new or changed behaviour' }
}
/** A pasted list becomes one item per line that looks like an entry: "FE-12 title", "1. title", "- title", "#123 title". */
const ENTRY = /^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+|(?=[A-Z]{1,5}-\d{1,5}\b)|(?=#\d{2,7}\b))(.{8,400})$/
export function split(text) {
  const out = []
  for (const l of String(text || '').split('\n')) { const m = ENTRY.exec(l); if (m) out.push(m[1].trim()) }
  return out
}
/** Is this a list of separate items, or one piece of writing that happens to have bullets in it? A list is nothing but entries (one line above them, a heading, is allowed).
 *  A long prompt with paragraphs, headings and bullets is one item. The Works screen has the same rule in views/works.ts. */
export function isList(text) {
  const lines = String(text || '').split('\n').filter((l) => l.trim()), n = lines.filter((l) => ENTRY.test(l)).length
  return n >= 2 && n >= lines.length - 1
}

const HINT = { task: 'task', chore: 'task', test: 'tests', tests: 'tests', doc: 'docs', docs: 'docs', bug: 'bug', improvement: 'improvement', improve: 'improvement', feature: 'improvement', refactor: 'refactor', perf: 'performance', performance: 'performance', security: 'security', question: 'look', 'look into': 'look' }
/** Said in Ask: is this sentence meant for the works? "bug: ...", "improvement: ...", "works: ...", "add to works ...", "... through works". Ending with "and start" starts it at once. */
export function cue(text) {
  let t = String(text || '').trim(); const start = /[\s,]+(?:and start(?: it)?|start now|and go)[.!]*$/i.test(t); if (start) t = t.replace(/[\s,]+(?:and start(?: it)?|start now|and go)[.!]*$/i, '')
  let m = /^(works?|task|chore|tests?|docs?|bug|improvement|improve|feature|refactor|perf|performance|security|question|look into)\s*[:\u2013\u2014-]\s*(\S[\s\S]{7,})$/i.exec(t); if (m) return { text: m[2].trim(), kind: HINT[m[1].toLowerCase()], start }
  m = /^(?:please )?(?:add|put|send|take|run|do) (?:this |it |that )?(?:to|in|into|through|via) (?:the )?works\b[\s:,\u2013-]*(\S[\s\S]{7,})$/i.exec(t); if (m) return { text: m[1].trim(), start }
  m = /^([\s\S]{8,}?)[\s,.]+(?:through|via|into|to) (?:the )?works[.!]*$/i.exec(t); if (m) return { text: m[1].trim(), start }
  return null
}
