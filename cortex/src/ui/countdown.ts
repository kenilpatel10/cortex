// The one standard for anything Cortex goes ahead with by itself (a Teams message, a TFS item, an Agent OS task, work on code):
//  1. The card shows exactly what will go out, and text can be changed on it.
//  2. It counts down with this line, and the same three buttons in the same order: "<Do it> now", "Wait", "Cancel".
//  3. Esc, or a click into the text, is the same as Wait.
//  4. One switch turns going ahead by itself off for everything.
//  5. What reaches many people or cannot be undone never counts down: it waits for a press.
//  6. Afterwards the card says what happened in one line, with one button to open the result, or the reason and "Try again".
import { autoSend, setAutoSend } from '../core/teams'

/** "Sends in 5 s" with its bar. The number is kept current by one timer for the whole app (see ui/jobs.ts). */
export function countLine(verb: string, until: number, total: number): string {
  const left = Math.max(0, until - Date.now())
  return `<span class="cdn">${verb} in <em data-jcount="${until}">${Math.max(1, Math.ceil(left / 1000))}</em> s<i class="cdbar"><u style="animation-duration:${total}ms;animation-delay:${Math.round(left - total)}ms"></u></i></span>`
}
/** The three buttons of a card that is counting down or waiting. `d` gives each its data attribute. */
export const countActs = (now: string, d: { now: string; wait?: string; cancel: string }): string => `<button class="act pri" ${d.now}>${now}</button>${d.wait ? `<button class="act" ${d.wait}>Wait</button>` : ''}<button class="act" ${d.cancel}>Cancel</button>`
/** The one switch, shown on every card that may go ahead by itself. */
export const autoSwitch = (): string => `<label class="tmauto"><input type="checkbox" data-auto ${autoSend() ? 'checked' : ''}> Go ahead by itself after the countdown</label>`
export const goesAlone = autoSend
/** Call from a `change` listener: true when it was the switch (and it is now saved). */
export function tookSwitch(e: Event): boolean { const t = e.target as HTMLInputElement; if (t?.dataset?.auto === undefined) return false; setAutoSend(t.checked); document.querySelectorAll<HTMLInputElement>('[data-auto]').forEach((x) => { x.checked = t.checked }); return true }
