// The one place that decides what a sentence typed or spoken in Ask is. The first rule that fits wins, in the order of ROUTES.
// Nothing is done here: `route` only names the rule; ui/assistant.ts then does it. Checked by test/route.mjs.
import { messageIntent } from './teams'
import { readBoardAsk } from './boardask'
import { soundsLikeWork } from './jobs'
import type { OrgSnapshot } from './models'

/** What Cortex reasons about with its tools, also when it is a question: work items, pull requests, the day, the team, terminals, and what it remembers or should undo. */
const REASON = /\b(tfs|tickets?|bugs?|tasks?|stor(?:y|ies)|work ?items?|backlog|sprint|fix ?version|assign\w*|team(?:'s)? day|undo|revert that|remember that|forget that|from now on)\b|#\d{2,7}\b/i
/** It points at something outside the sentence ("about this", "what I copied", "the link"): the AI finds out what. */
const POINTS = /\b(this|these|those|above|same|copied|clipboard|link|screenshot)\b|\b(?:about|send|share|with|on) (?:that|it)\b|\bthat[.!]*$/i
/** More than one person or more than one wish ("ask Krinal and Aditya", "tell Jay and comment on 1690"): never taken for one message to the first name. */
const MORE = /\b(and|then|also|both|plus)\b|&|^\s*\S+\s+\S+(?:\s+\S+)?\s*,/i
export type Route =
  | { to: 'screen'; text: string } | { to: 'message'; rest: string } | { to: 'board'; ask: NonNullable<ReturnType<typeof readBoardAsk>> }
  | { to: 'work'; text: string; forced: boolean } | { to: 'planday' } | { to: 'day'; text: string } | { to: 'log'; text: string }
  | { to: 'command'; name: string; args: string } | { to: 'think'; text: string } | { to: 'answer' }

/** The rules, in the order they are tried. `/jobs` shows this list. */
export const ROUTES: { to: Route['to']; when: string; then: string }[] = [
  { to: 'screen', when: 'It starts with "on my screen" or ends with it, and is not a question', then: 'Works on your screen (the same as /do)' },
  { to: 'screen', when: 'It plainly asks for an app or a site: open YouTube, play the first video, search for something on Google, scroll down', then: 'Works on your screen (the same as /do)' },
  { to: 'message', when: 'It opens with tell, ask, message, ping, remind or the like, followed by someone in your Teams chats, and says all of it itself (not "tell Jay about this"), to one person, with nothing else asked', then: 'Writes the message properly and shows it as a job: it counts down for one sure person, otherwise it waits' },
  { to: 'board', when: 'It names a fix version (8.7.10) or Agent OS stages and asks which tickets are where', then: 'Reads TFS and Agent OS and lists the tickets. Nothing is changed' },
  { to: 'work', when: 'It names a thing (ticket, number, branch, TFS, Agent OS, server, terminal, repo) and an action (check, fix, create, add, start, tell...), and is not a plain question. Or it starts with /work', then: 'The AI fills in the job form. A job card is shown; if the AI says it is not work, it is answered as a question instead' },
  { to: 'planday', when: 'Exactly "plan my day"', then: 'Asks for a plan of your day' },
  { to: 'day', when: 'It starts with day, plan or my day and then a task, and is not a question', then: 'Adds it to your day plan' },
  { to: 'log', when: 'It starts with log and then what you did, and is not a question', then: 'Logs it to your day' },
  { to: 'command', when: 'It starts with a slash', then: 'Runs that command' },
  { to: 'think', when: 'Everything else, in whatever words and order', then: 'The AI works out what you mean, looks things up with its tools, does it or prepares a card, and answers. Going to a screen and setting a plain reminder happen at once, without the AI' },
  { to: 'answer', when: 'An answer is still being written', then: 'You are asked to wait' },
]

/** Said plainly, with no cue: "open youtube", "play the first video", "search for cats on google". Never a question. The same rule, word for word, as bridge/phone-work.mjs. */
const PLAIN = new RegExp("^(?:please\\s+|can you\\s+|could you\\s+)?(?:(?:open|launch|start|go to|visit|switch to)\\s+(?:up\\s+)?(?:my\\s+)?(?:you\\s?tube|google|gmail|chrome|firefox|(?:the\\s+)?browser|spotify|vs\\s?code|calculator|maps|github|whatsapp|netflix|linkedin|twitter|instagram|facebook|amazon|flipkart|chat\\s?gpt|text editor|(?:a\\s+)?new tab|incognito|(?:the\\s+)?downloads(?: folder)?|(?:the\\s+)?file manager|system settings|[a-z0-9-]+\\.(?:com|in|org|net|io|dev|ai|co)\\b|https?:\\/\\/\\S+)|(?:play|pause|resume)\\s+(?:the\\s+|this\\s+|that\\s+|a\\s+)?(?:first|second|third|next|previous|last|video|song|music|playlist|movie)\\b|.{2,}\\s(?:on|in)\\s(?:you\\s?tube|spotify|netflix|google|the web)[.!]*$|search (?:the web|google|youtube) for\\s+\\S|google\\s+\\S|scroll (?:up|down|to)\\b|click (?:on )?\\S|close (?:the|this|that|current) (?:tab|window)|(?:go|navigate) back\\b|(?:refresh|reload) (?:the |this )?page|take a screenshot|(?:maximi[sz]e|minimi[sz]e) (?:the |this )?window|(?:go |enter |exit )?full\\s?screen\\b)", 'i'), NOTQ = new RegExp("\\?\\s*$|^(?:what|why|how|who|when|where|which|is|are|does|do|did|can i|should)\\b", 'i')
export const screenish = (t: string) => !NOTQ.test(t.trim()) && PLAIN.test(t.trim())

/** `busy`: an answer is still being written. `hasChat`: is there a Teams chat for what follows the verb? */
export function route(text: string, o: OrgSnapshot, x: { busy: boolean; hasChat: (rest: string) => boolean }): Route {
  const t = text.trim(), slash = t.startsWith('/'), isQ = /\?\s*$/.test(text)
  const sc = /^(?:on|in) (?:my|the) screen[,:]?\s+(.+)$/i.exec(t) ?? /^(.+?)\s+on my screen[.!]*$/i.exec(t); if (sc && !isQ) return { to: 'screen', text: sc[1]! }
  if (!slash && screenish(t)) return { to: 'screen', text: t }
  if (!slash) { const tm = messageIntent(text); if (tm && !/^(me|us|him|her|them|everyone)\b/i.test(tm) && x.hasChat(tm) && !POINTS.test(text) && !MORE.test(text)) return { to: 'message', rest: tm } }
  if (!slash && !x.busy) { const bq = readBoardAsk(text, o); if (bq) return { to: 'board', ask: bq } }
  const wk = /^\/work\s+(?!list\s*$)([\s\S]+)$/i.exec(t)?.[1]
  if (!x.busy && (wk || soundsLikeWork(text))) return { to: 'work', text: wk ?? text, forced: !!wk }
  if (/^\/?plan\s+(?:my|the|out my)\s+(?:day|today)\s*[.!?]*$/i.test(t)) return { to: 'planday' }
  const pl = /^\/?(?:day|plan|my day)(?:\s*[:\-]\s*|\s+)(.+)$/i.exec(t); if (pl && !isQ) return { to: 'day', text: pl[1]! }
  const lg = /^\/?log(?:\s*[:\-]\s*|\s+)(.+)$/i.exec(t); if (lg && !isQ && (slash || !/^(in|out|into|on|off|file|files|level)\b/i.test(lg[1]!))) return { to: 'log', text: lg[1]! }
  const sl = /^\/([a-z]+)\s*([\s\S]*)$/i.exec(t); if (sl) return { to: 'command', name: sl[1]!.toLowerCase(), args: sl[2]! }
  if (!x.busy && !sl && REASON.test(text)) return { to: 'work', text, forced: false }
  return x.busy || sl ? { to: 'answer' } : { to: 'think', text }
}
