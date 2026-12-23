// Runs in the background of Chrome. Asks Cortex (127.0.0.1 only) for something to do and passes it to the Teams tab you already have open.
const URLS = ['https://teams.cloud.microsoft/*', 'https://teams.microsoft.com/*'], API = 'http://127.0.0.1:4318/api/teams/helper', HDR = { 'content-type': 'application/json', 'x-lead-hub': '1', 'x-helper': chrome.runtime.getManifest().version }
const tabs = async () => (await chrome.tabs.query({ url: URLS })).filter((t) => !t.discarded).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
const tell = (b) => fetch(API, { method: 'POST', headers: HDR, body: JSON.stringify(b) }).catch(() => {})
async function run(c) {
  const t = (await tabs())[0]; if (!t) return { ok: false, why: 'notab' }
  await chrome.tabs.update(t.id, { active: true }) // Teams only works properly in a tab that is showing
  if (c.type === 'open') { await chrome.windows.update(t.windowId, { focused: true }).catch(() => {}) }
  try { return await chrome.tabs.sendMessage(t.id, c) } catch { return { ok: false, why: 'reload' } } // the tab was open before the helper was installed
}
let busy = false
async function loop() {
  if (busy) return; busy = true
  try { while ((await tabs()).length) { const r = await fetch(API, { headers: HDR, cache: 'no-store' }); if (!r.ok) break; const c = await r.json(); if (c.n) tell({ n: c.n, ...(await run(c)) }) } } catch { /* Cortex is closed: the next alarm tries again */ }
  busy = false
}
chrome.runtime.onMessage.addListener((m) => { if (m.chats) tell({ chats: m.chats }); loop() })
chrome.alarms.create('cortex', { periodInMinutes: 0.5 }); chrome.alarms.onAlarm.addListener(loop); chrome.runtime.onInstalled.addListener(async () => { for (const t of await tabs()) await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['page.js'] }).catch(() => {}); loop() }); // an open Teams tab needs no reload
 chrome.runtime.onStartup.addListener(loop); loop()
