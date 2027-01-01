/** The one button on an important Teams message: it says what will happen, and does only that. Used by the bell, the notch in Cortex and the Mac's notch. Checked by test/split.mjs. */
export interface AlertAct { do: 'reply' | 'ask'; label: string; text: string; /** it starts only after you press Start on its card */ wait?: boolean }
export function alertAct(n: { ask?: string; act?: string; body?: string }): AlertAct | null {
  const ask = n.ask?.trim(); if (!ask) return null
  const pr = /\b(?:pr|pull request)\s*#?\s*(\d{2,6})\b/i.exec(ask)?.[1] ?? /pullrequest\/(\d{1,6})/i.exec(n.body ?? '')?.[1] ?? /\b(?:pr|pull request)\s*#?\s*(\d{2,6})\b/i.exec(n.body ?? '')?.[1], tk = /\b(?:bug|ticket|task|story|tfs)\s*#?\s*(\d{1,7})\b/i.exec(ask)?.[1]
  const reply: AlertAct = { do: 'reply', label: 'Write a reply', text: ask }
  // what people do in other apps (leave, approvals) Cortex cannot do: it helps you answer
  if (/^(reply|ask|tell|confirm|approve|answer|let|thank|say|inform)\b/i.test(ask) || /\b(keka|leave|wfh)\b/i.test(ask)) return reply
  if (pr && /\b(review|check|look)\b/i.test(ask)) return { do: 'ask', label: `Review PR ${pr}`, text: `review pr ${pr}` }
  if (/^(create|raise|add|log|make|open)\b.*\b(ticket|bug|task|story|tfs|item)\b/i.test(ask)) return { do: 'ask', label: 'Create the ticket', text: ask, wait: true }
  if (tk) return { do: 'ask', label: `Work on ${tk}`, text: ask, wait: true }
  return n.act === 'work' || n.act === 'ticket' ? { do: 'ask', label: 'Plan the work', text: ask, wait: true } : reply
}
