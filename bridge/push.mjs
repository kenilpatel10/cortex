// Notifications to the phone while the app is closed: standard Web Push (RFC 8291 encryption, RFC 8292 VAPID), with Node's own crypto and no package.
// The text is encrypted for the phone alone; the push service (Google's for Chrome on Android) only passes on bytes it cannot read.
import { createCipheriv, createECDH, createPrivateKey, createSign, hkdfSync, randomBytes } from 'node:crypto'

const b64 = (b) => Buffer.from(b).toString('base64url'), un = (s) => Buffer.from(String(s), 'base64url')
/** Only real push services are written to, never an address a phone made up. Tests set CORTEX_PUSH_ANY=1 to use a pretend one. */
const HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/
export const pushOk = (endpoint) => { try { const u = new URL(endpoint); return process.env.CORTEX_PUSH_ANY === '1' ? /^https?:$/.test(u.protocol) : u.protocol === 'https:' && HOSTS.test(u.hostname) } catch { return false } }

/** A new identity for this computer as a sender: { pub, key } (base64url). Made once and kept. */
export function vapidNew() { const e = createECDH('prime256v1'); e.generateKeys(); return { pub: b64(e.getPublicKey()), key: b64(e.getPrivateKey()) } }

function vapidAuth(endpoint, v) {
  const pub = un(v.pub), jwk = { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)), d: v.key }
  const head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), claims = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:cortex@localhost.invalid' }))
  const sig = createSign('SHA256').update(`${head}.${claims}`).sign({ key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' })
  return `vapid t=${head}.${claims}.${b64(sig)}, k=${v.pub}`
}

/** Encrypts `text` for one subscription: the body of the request (aes128gcm, one record). */
export function pushSeal(sub, text) {
  const ua = un(sub.p256dh), auth = un(sub.auth), salt = randomBytes(16), e = createECDH('prime256v1'); e.generateKeys(); const as = e.getPublicKey()
  const ikm = Buffer.from(hkdfSync('sha256', e.computeSecret(ua), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)), nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const c = createCipheriv('aes-128-gcm', cek, nonce), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()])
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096)
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, body])
}

/** Sends one notification. Returns 'ok', 'gone' (the phone dropped the subscription: forget it) or 'failed'. */
export async function pushSend(sub, v, note) {
  if (!sub?.endpoint || !pushOk(sub.endpoint)) return 'gone'
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high', authorization: vapidAuth(sub.endpoint, v) }, body: pushSeal(sub, JSON.stringify(note).slice(0, 3000)), signal: AbortSignal.timeout(10000) })
    return r.ok ? 'ok' : r.status === 404 || r.status === 410 ? 'gone' : 'failed'
  } catch { return 'failed' }
}
