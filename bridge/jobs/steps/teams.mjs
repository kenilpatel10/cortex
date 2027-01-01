import { D } from '../core.mjs'
const WHY = { nohelper: 'The Chrome helper is not connected.', notab: 'Teams is not open in Chrome.', reload: 'Reload your Teams tab once, then try again.', notlisted: 'That chat is not in the Teams list.', notfound: 'Teams did not open that chat, so nothing was sent. Press Open chat, then Try again.', wrongchat: 'Teams did not open the right chat, so nothing was sent.', nobox: 'I could not find the message box.', draft: 'You have an unfinished message in that chat. Nothing was sent.', typing: 'Teams did not accept the text. Nothing was sent.', nobutton: 'The send button did not appear. Nothing was sent.', notsent: 'Teams did not take the click. Nothing was sent, and I cleared the box.', unsure: 'I could not confirm it was sent. Check the chat in Teams before trying again.', unknownchat: 'I do not know that chat.', text: 'The message was empty or too long.' }
const sending = new Map()
export default {
  kind: 'teams', stops: true, outside: 'Teams: sends one message to one chat, as you, through your own Teams tab',
  does: 'Sends the message on the card through the Chrome helper. Run twice, it still sends once. When it cannot be sure it was sent, it says so and does not try again by itself.',
  async run(j) {
    if (j.sent) return 'Already sent.'
    if (!sending.has(j.id)) sending.set(j.id, D.teamsSend(j.to.id, j.make.text).finally(() => sending.delete(j.id)))
    const r = await sending.get(j.id); if (!r.ok) throw new Error(WHY[r.why] || `It did not work (${r.why || 'unknown'}).`)
    j.sent = Date.now(); return 'Sent.'
  },
}
