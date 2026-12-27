// Cortex on the phone: shows a notification when the computer sends one, also while the app is closed. It keeps no copy of anything.
// A notification can carry up to two buttons (Allow / No, Send it / Do not send): a press is sent to your computer with this phone's own key, the same press as on the card.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  let n = {}; try { n = e.data ? e.data.json() : {} } catch { /* not ours */ }
  const acts = Array.isArray(n.acts) ? n.acts.slice(0, 2) : []
  e.waitUntil(self.registration.showNotification(n.title || 'Cortex', { body: n.body || '', tag: n.tag || undefined, renotify: !!n.tag, icon: 'brain-192.png', badge: 'brain-192.png', vibrate: acts.length ? [220, 90, 220, 90, 320] : [180, 100, 180], requireInteraction: !!acts.length, actions: acts.map((x) => ({ action: String(x.a), title: String(x.t) })), data: { tab: n.tab || 'brain', acts, title: n.title || 'Cortex', tag: n.tag || '' } }))
})
const open = (tab) => self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const c = l[0]; if (c) { c.postMessage({ tab }); return c.focus() } return self.clients.openWindow('./#' + tab) })
async function press(d, a) {
  const say = (body) => self.registration.showNotification(d.title, { body, tag: d.tag || undefined, icon: 'brain-192.png', badge: 'brain-192.png', silent: true, data: { tab: d.tab } })
  try {
    const k = await (await caches.open('cx-key')).match('/_k'), key = k ? await k.text() : ''; if (!/^[0-9a-f]{64}$/.test(key) || !/^\/p\/work\/(do|desk)$/.test(a.p)) return open(d.tab)
    const r = await fetch(a.p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify(a.b || {}) }), j = await r.json().catch(() => ({}))
    return say(r.ok && j.ok !== false ? a.t + ': done.' : (j.why || j.say || j.error || 'That did not work.') + ' Open Cortex to see.')
  } catch { return say('Your computer did not answer. Open Cortex to try again.') }
}
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const d = e.notification.data || {}, a = e.action && (d.acts || []).find((x) => String(x.a) === e.action)
  e.waitUntil(a ? press(d, a) : open(d.tab || 'brain'))
})
// The page itself (never anything under /p/, and never this phone's key) is kept after each successful load, so Cortex still opens when your computer cannot be reached:
// what you write then waits on the phone and is sent when the computer answers again. The network is always asked first; the copy is only for when it fails.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== self.location.origin || u.pathname.startsWith('/p/') || u.pathname === '/_k') return
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && r.type === 'basic') { const copy = r.clone(); e.waitUntil(caches.open('cx-shell').then(async (c) => { await c.delete(u.pathname); await c.put(u.pathname, copy); const k = await c.keys(); for (const old of k.slice(0, Math.max(0, k.length - 30))) await c.delete(old) })) }
    return r
  }, () => caches.open('cx-shell').then((c) => c.match(u.pathname)).then((r) => r || Response.error())))
})
