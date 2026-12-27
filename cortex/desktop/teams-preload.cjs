// Runs inside the Teams window of Cortex, in its own world beside the page (as the helper does in Chrome). It is sandboxed: it can only talk to Cortex itself.
// It gives teams-helper/page.js the two calls it uses from the browser, and passes them to Cortex. The page script itself is put into this same world by teams.cjs, on Teams pages only.
const { ipcRenderer } = require('electron')
let handler = null
globalThis.chrome = { runtime: { id: 'cortex', sendMessage: (m) => { ipcRenderer.send('teams:say', m); return Promise.resolve() }, onMessage: { addListener: (f) => { handler = f } } } }
ipcRenderer.on('teams:do', (_e, n, c) => { const done = (r) => ipcRenderer.send('teams:done', n, r); if (!handler) return done({ ok: false, why: 'reload' }); try { handler(c, null, done) } catch (e) { done({ ok: false, why: String(e.message || e).slice(0, 80) }) } })
