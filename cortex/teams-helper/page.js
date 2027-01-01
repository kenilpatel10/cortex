// Never two copies at work in one tab: a second load steps aside while the first is alive (otherwise a message could be sent twice).
if (!globalThis.__cortexTeams?.()) { const rt = chrome.runtime; globalThis.__cortexTeams = () => { try { return !!rt.id } catch { return false } }
// Runs inside your Teams tab. Reads the chat list you can see, opens a chat, or types and sends one message that you approved in Cortex.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), norm = (s) => (s || '').replace(/\s+/g, ' ').trim()
const ID = /(19:[^|~"]+|48:notes)/
const items = () => [...document.querySelectorAll('[role="treeitem"]')].filter((e) => !e.querySelector('[role="treeitem"]') && ID.test(e.getAttribute('data-fui-tree-item-value') || ''))
const idOf = (e) => ID.exec(e.getAttribute('data-fui-tree-item-value'))[1]
const title = () => norm(document.querySelector('[data-tid="chat-title"]')?.innerText)
const foot = () => document.querySelector('[data-tid="message-pane-footer"]') // only the box at the bottom: never a message you are editing
const box = () => foot()?.querySelector('[data-tid="ckeditor"][contenteditable="true"]')
const until = async (f, ms) => { const t = Date.now(); for (;;) { const v = f(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(120) } }

function list() {
  return items().map((e) => {
    const t = e.innerText.split('\n').map(norm).filter(Boolean), unread = /^unread$/i.test(t[0]); if (unread) t.shift()
    const k = t.findIndex((x, i) => i && /^(\d{1,2}:\d{2}(\s?[AP]M)?|\d{1,2}\/\d{1,2}(\/\d+)?|yesterday|(mon|tue|wed|thu|fri|sat|sun)\w*)$/i.test(x)); if (k < 1) return null
    const text = t.slice(k + 1).join(' ').slice(0, 300), tag = [...e.querySelectorAll('[data-tid],[aria-label],[title]')].some((x) => /mention/i.test((x.getAttribute('data-tid') || '') + (x.getAttribute('aria-label') || '') + (x.title || '')))
    return { id: idOf(e), name: t.slice(0, k).join(' ').slice(0, 120), when: t[k], text: /^\d{4,8}$/.test(text) ? '(number hidden)' : text, unread, tag }
  }).filter(Boolean).slice(0, 60)
}
let last = '', beat = 0
const report = () => { const c = list(), k = JSON.stringify(c); if (c.length && (k !== last || Date.now() - beat > 20000)) { last = k; beat = Date.now(); chrome.runtime.sendMessage({ chats: c }).catch(() => {}) } }
const tick = setInterval(() => { if (!chrome.runtime?.id) return clearInterval(tick); report() }, 4000); setTimeout(report, 1500) // stops by itself when a newer helper takes over

const at = (id) => items().find((x) => idOf(x) === id)
/** Teams draws only the part of the list that shows: look further down for an older chat, then put the list back where it was. */
async function look(id) {
  let p = items()[0]; while (p && !(p.scrollHeight > p.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement; if (!p) return null
  const was = p.scrollTop, t0 = Date.now(); let same = 0; p.scrollTop = 0
  while (Date.now() - t0 < 9000 && same < 4) { await sleep(220); const e = at(id); if (e) return e; const y = p.scrollTop; p.scrollTop = y + p.clientHeight * 0.8; same = p.scrollTop === y ? same + 1 : 0 } // the end of the list may still be loading more
  p.scrollTop = was; return null
}
/** `here`: the page was just sent to this chat by its own address, so it is not looked for in the list. */
async function open(id, name, here) {
  if (here) { // Teams may first ask whether to use the app or the browser
    const ok = await until(() => { if (title().toLowerCase() === norm(name).toLowerCase()) return true; [...document.querySelectorAll('button,a')].find((x) => /^(use the web app instead|continue on this browser)$/i.test(norm(x.innerText)))?.click(); return false }, 25000)
    return ok ? { ok: true } : { ok: false, why: 'notfound' }
  }
  const e = at(id) ?? (name ? await look(id) : null); if (!e) { if (name) return { ok: false, why: 'notlisted' }; location.assign('/l/chat/' + id + '/conversations'); return { ok: true } }
  e.scrollIntoView({ block: 'nearest' }); e.click(); if (!name) return { ok: true }
  return (await until(() => title().toLowerCase() === norm(name).toLowerCase(), 9000)) ? { ok: true } : { ok: false, why: 'wrongchat' }
}
async function send({ id, name, text, here }) {
  const o = await open(id, name, here); if (!o.ok) return o
  const b = await until(box, 8000); if (!b) return { ok: false, why: 'nobox' }
  await sleep(500); if (norm(box()?.innerText)) return { ok: false, why: 'draft' } // you have something half written there
  const same = () => norm(box()?.innerText) === norm(text), clear = () => { const x = box(); if (!x) return; x.focus(); getSelection().selectAllChildren(x); document.execCommand('delete') }
  box().focus(); const d = new DataTransfer(); d.setData('text/plain', text); box().dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))
  if (!(await until(same, 4000))) { clear(); return { ok: false, why: 'typing' } }
  await sleep(900); if (!same()) { clear(); return { ok: false, why: 'typing' } } // Teams needs a moment to take the text in; an instant click does nothing
  const mine = () => [...document.querySelectorAll('[data-tid="chat-pane-message"]')].slice(-4).filter((m) => norm(m.innerText).includes(norm(text))).length, before = mine(), gone = () => !norm(box()?.innerText), there = () => mine() > before
  const btn = () => [...foot().querySelectorAll('button[data-tid$="ommands-send"]')].find((x) => !x.disabled && x.getAttribute('aria-disabled') !== 'true' && x.getBoundingClientRect().width)
  const ways = [
    () => btn()?.click(),
    () => { const x = btn(); if (x) for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) x.dispatchEvent(new (t[0] === 'p' ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, composed: true, button: 0 })) },
    () => { box().focus(); for (const t of ['keydown', 'keyup']) box().dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true })) },
  ]
  if (!(await until(btn, 3000))) { clear(); return { ok: false, why: 'nobutton' } }
  for (const go of ways) {
    if (title().toLowerCase() !== norm(name).toLowerCase()) { clear(); return { ok: false, why: 'wrongchat' } } // the right person, checked again before every try
    if (!same()) break; go(); if (await until(() => gone() || there(), 3500)) break // tried again only while the text is still sitting there unsent
  }
  if (gone() || there()) { if (there() && same()) clear(); return { ok: true, why: (await until(there, 5000)) ? '' : 'unseen' } }
  clear(); return { ok: false, why: 'notsent' }
}
chrome.runtime.onMessage.addListener((c, _s, done) => { (c.type === 'open' ? open(c.id) : c.type === 'send' ? send(c) : c.type === 'find' ? open(c.id, c.name, c.here) : Promise.resolve({ ok: false, why: 'unknown' })).then(done, (e) => done({ ok: false, why: String(e.message || e).slice(0, 80) })); return true })
}
