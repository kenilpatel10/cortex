// Runs in the background of Chrome. Asks Cortex (127.0.0.1 only) for something to do and passes it to the Teams tab you already have open.
const URLS = ['https://teams.cloud.microsoft/*', 'https://teams.microsoft.com/*'], HOST = 'http://127.0.0.1:4318', API = HOST + '/api/teams/helper', HDR = { 'content-type': 'application/json', 'x-lead-hub': '1', 'x-helper': chrome.runtime.getManifest().version }
// Connect in Chrome: only when Cortex has armed a service (because you pressed the button), read that one service's cookie and hand it back. Nothing else is read, and it goes only to this computer.
const PENDING = HOST + '/api/signin/pending', COOKIE = HOST + '/api/signin/cookie'
let capturing = false
async function capture() {
  if (capturing) return; capturing = true
  try {
    for (let i = 0; i < 24; i++) { // keep offering the cookie for ~a minute while you sign in; Cortex stops asking once it works
      let p; try { p = await (await fetch(PENDING, { headers: HDR, cache: 'no-store' })).json() } catch { return }
      if (!p || !p.url) return // nothing armed, or the sign-in already worked
      let cookie
      try { cookie = (await chrome.cookies.getAll({ url: p.url })).map((c) => c.name + '=' + c.value).join('; ') } catch (e) { await fetch(COOKIE, { method: 'POST', headers: HDR, body: JSON.stringify({ token: p.token, error: String((e && e.message) || e).slice(0, 120) }) }).catch(() => {}); return }
      await fetch(COOKIE, { method: 'POST', headers: HDR, body: JSON.stringify({ token: p.token, cookie }) }).catch(() => {})
      await new Promise((r) => setTimeout(r, 2500))
    }
  } finally { capturing = false }
}
const tabs = async () => (await chrome.tabs.query({ url: URLS })).filter((t) => !t.discarded).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
const tell = (b) => fetch(API, { method: 'POST', headers: HDR, body: JSON.stringify(b) }).catch(() => {})
async function run(c) {
  const t = (await tabs())[0]; if (!t) return { ok: false, why: 'notab' }
  await chrome.tabs.update(t.id, { active: true }) // Teams only works properly in a tab that is showing
  if (c.type === 'open') { await chrome.windows.update(t.windowId, { focused: true }).catch(() => {}) }
  let r; try { r = await chrome.tabs.sendMessage(t.id, c) } catch { return { ok: false, why: 'reload' } } // the tab was open before the helper was installed
  if (r?.why !== 'notlisted') return r
  // not in the list: nothing was typed yet. Go to the chat by its own address, and do it there
  await chrome.tabs.update(t.id, { url: new URL(t.url).origin + '/l/chat/' + encodeURIComponent(c.id) + '/conversations' })
  for (let i = 0; i < 40; i++) { await new Promise((w) => setTimeout(w, 500)); if (i < 3 || (await chrome.tabs.get(t.id)).status !== 'complete') continue; try { return await chrome.tabs.sendMessage(t.id, { ...c, here: true }) } catch (e) { if (!/Receiving end does not exist/i.test(String(e?.message))) return { ok: false, why: c.type === 'send' ? 'unsure' : 'notfound' } } } // only "its script is not in the page yet" is tried again: anything else may already have sent
  return { ok: false, why: 'notfound' }
}
let busy = false
async function loop() {
  if (busy) return; busy = true
  try { while ((await tabs()).length) { const r = await fetch(API, { headers: HDR, cache: 'no-store' }); if (!r.ok) break; const c = await r.json(); if (c.n) tell({ n: c.n, ...(await run(c)) }) } } catch { /* Cortex is closed: the next alarm tries again */ }
  busy = false
}
const tick = () => { loop(); capture() } // Teams needs an open tab; the browser connect does not, so capture runs either way
chrome.runtime.onMessage.addListener((m) => { if (m.chats) tell({ chats: m.chats }); tick() })
chrome.alarms.create('cortex', { periodInMinutes: 0.5 }); chrome.alarms.onAlarm.addListener(tick); chrome.runtime.onInstalled.addListener(async () => { for (const t of await tabs()) await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['page.js'] }).catch(() => {}); tick() }); // an open Teams tab needs no reload
 chrome.runtime.onStartup.addListener(tick); tick()
