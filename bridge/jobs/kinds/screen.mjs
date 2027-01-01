import { D, str } from '../core.mjs'
/** Words that ask for something to be done by hand on the screen. */
export const ONSCREEN = /\b(screen|open|launch|click|tap|play|pause|scroll|type|search|google|youtube|tab|window|browser|chrome|safari|app|site|website|desktop|mouse)\b/i
export default {
  name: 'screen', wait: { typed: 0, spoken: 0 }, answers: true,
  does: 'Does something on your own screen with the mouse and keyboard: open, click, play, scroll, type or search in an app or a website. It is handed to screen control, with its own checks before anything that matters.',
  fields: '"screen":"what to do in the apps or websites on the lead\'s own screen, in their words; empty for anything else"',
  rules: ['screen is filled only when the lead asks for something to be done by hand in an app or a website on their own computer: open, click, play, pause, scroll, type, search the web, switch a tab or a window. Then act is "none" and every other field is empty or false. It stays empty for everything the other fields cover: tickets, pull requests, reviews, Agent OS, code work in a Claude terminal, servers, messages to people, and updates on work.'],
  match: (f) => !!str(f.screen) && !f.claude && !f.change_code && !f.server && !f.tfs_new && !f.aos_task && !f.update && !f.agent_os && !f.hub_review && !str(f.to),
  async plan(f, c) {
    // from the phone, the screen has a switch and a press of its own (phone-work.mjs): a sentence alone never starts it
    if (c.ctx?.phone) return { ok: true, none: true }
    // the Ask AI may not choose this way by itself: only when the lead's own sentence is about something on the screen
    if (c.ctx?.noScreen) return { ok: false, why: 'Not done: the lead did not ask for something on their screen. Use another tool, or say what you cannot do.' }
    if (!D.screen) return c.say('Screen control is not available here.')
    const r = await D.screen(str(f.screen, 500), c.ctx?.spoken ? 'voice' : 'you'); return { ok: true, screen: true, say: r?.ok === false ? r.why || 'Screen control did not start.' : 'Doing that on your screen.' }
  },
}
