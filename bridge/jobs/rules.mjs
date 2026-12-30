// Rules first: a sentence that can only mean one thing is turned into the form here, with no AI and no tokens.
// A rule must be sure. Anything with two wishes, a question, or a word it does not know goes to the AI as before.
// Each kind owns its rule (`quick(text, c)` in jobs/kinds); this file holds what they share and picks the one that fits.
import { KINDS } from './kinds/index.mjs'

const TYPO = { sver: 'server', servr: 'server', sever: 'server', srever: 'server', termianl: 'terminal', terminl: 'terminal', treminal: 'terminal', chekc: 'check', cehck: 'check', chek: 'check', cret: 'create', creat: 'create', crete: 'create', craete: 'create', ad: 'add', tiket: 'ticket', tikcet: 'ticket', agnet: 'agent', agents: 'agent', revew: 'review', reveiw: 'review', pls: 'please', plz: 'please' }
/** The sentence in lower case, with the usual slips put right, so a rule is written once. */
export const tidy = (t) => t.toLowerCase().replace(/[.!,;]+(\s|$)/g, ' ').replace(/[a-z]+/g, (w) => TYPO[w] || w).replace(/\s+/g, ' ').trim()
/** Two wishes in one sentence, a question, or something long: not for a rule. */
export const simple = (t) => t.length <= 110 && !/\?|\b(and|then|also|after|before|but|if|when|unless|instead|plus)\b|[\n:]/.test(t)
/** The ticket numbers that were said. */
/** A ticket number of any length is taken when it is given as one: in a work item link, or after the word for it ("ticket 26", "bug #520"). */
export const named = (t) => [...new Set([...String(t).matchAll(/_workitems\/edit\/(\d{1,7})\b|\b(?:ticket|bug|task|story|issue|work ?item|improvement|feature|tfs)\s*(?:no\.?|number|id)?\s*[#:-]?\s*(\d{1,7})\b/gi)].map((m) => m[1] || m[2]))]
/** What was said without the links in it: a link's own words say nothing about the code. */
export const bare = (t) => String(t || '').replace(/https?:\/\/\S+/gi, ' ')
export const numbers = (t) => [...new Set([...named(t), ...(bare(t).match(/\b\d{4,6}\b/g) || [])])]
export const AOS = /\b(agent ?os?|agent o s|squad( board)?)\b/

/** The form for this sentence, or null when no rule is sure. Two rules that both fit are not sure either. */
export function rules(text, c) {
  const t = tidy(text); if (!simple(t)) return null
  const hits = KINDS.map((k) => ({ kind: k.name, form: k.quick?.(t, c) })).filter((x) => x.form)
  return hits.length === 1 ? { ...hits[0].form, rule: hits[0].kind } : null
}
/** For /jobs: what is handled without AI. */
export const rulesHelp = () => KINDS.filter((k) => k.quick).map((k) => ({ kind: k.name, text: k.quickDoes }))
