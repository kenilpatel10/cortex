/** Notifications on the phone while the app is closed (standard Web Push). The phone asks its own push service for an address and hands it to the computer;
 *  what the computer sends is encrypted for this phone alone. It needs the secure (https) address, and your yes to the phone's question. On an iPhone it also needs Cortex on the Home Screen. */
export type PushState = 'on' | 'off' | 'denied' | 'insecure' | 'unsupported'
type Post = (p: string, b: unknown) => Promise<Response>
const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const reg = () => navigator.serviceWorker.register('phone-sw.js')
const key = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
export async function pushState(): Promise<PushState> {
  if (!isSecureContext) return 'insecure'; if (!can()) return 'unsupported'; if (Notification.permission === 'denied') return 'denied'
  try { return (await (await reg()).pushManager.getSubscription()) && Notification.permission === 'granted' ? 'on' : 'off' } catch { return 'unsupported' }
}
/** Hands the address to the computer again (it may have been paired anew). */
export async function pushKeep(post: Post) { try { if ((await pushState()) !== 'on') return; const s = await (await reg()).pushManager.getSubscription(); if (s) await post('/p/push', { sub: s.toJSON() }) } catch { /* next time */ } }
/** Turns them on, and sends one to show it works. Returns what to say. */
export async function pushOn(post: Post): Promise<string> {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return 'Your phone did not allow notifications for Cortex. Allow them in its settings, then try again.'
    const r = await reg(); await navigator.serviceWorker.ready; const k = ((await (await post('/p/push', {})).json()) as { key?: string }).key; if (!k) return 'Your computer did not answer.'
    const s = (await r.pushManager.getSubscription()) ?? (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(k) }))
    const a = await post('/p/push', { sub: s.toJSON(), test: true }), j = (await a.json()) as { sent?: string; error?: string }
    if (!a.ok) { await s.unsubscribe(); return j.error ?? 'Your computer did not accept it.' }
    return j.sent === 'ok' ? 'On. A test notification is on its way.' : 'On, but the test could not be sent. Is your computer on the internet?'
  } catch { return 'That did not work on this phone.' }
}
export async function pushOff(post: Post): Promise<string> { try { await (await (await reg()).pushManager.getSubscription())?.unsubscribe(); await post('/p/push', { off: true }) } catch { /* already off */ } return 'Off.' }
