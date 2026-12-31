// Keka (HR): who is on approved leave, read only. Signs in to Keka's own addresses with what was typed in Setup.
// Without an API key it uses the team-leave list read from your own signed-in Keka page (~/.cortex/leave.json), clearly dated.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { DIR, cfgOf } from './_lib.mjs'

const K = { at: 0, v: null, tok: null, tokAt: 0 }
const full = (c) => !!(c?.subdomain && c.clientId && c.clientSecret && c.apiKey)
const snapshot = () => { try { const sn = JSON.parse(readFileSync(path.join(DIR, 'leave.json'), 'utf8')); return Array.isArray(sn.leaves) ? sn : null } catch { return null } }
/** The answer the people screens use: { configured, ok, leaves, snapshot?, at?, error?, hint? }. Kept for two minutes. */
export async function kekaLeave() {
  if (K.v && Date.now() - K.at < 120000) return K.v
  const keep = (v) => { K.v = v; K.at = Date.now(); return v }, cfg = cfgOf('keka')
  if (!full(cfg)) { const sn = snapshot(); return keep(sn ? { configured: true, ok: true, snapshot: true, at: sn.at || 0, range: [sn.from, sn.to], leaves: sn.leaves } : { configured: false, ok: false, leaves: [], hint: 'Keka is not connected yet. Add it in Settings, Connections, Keka.' }) }
  try {
    if (!K.tok || Date.now() - K.tokAt > 50 * 60000) {
      const r = await fetch('https://login.keka.com/connect/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'kekaapi', scope: 'kekaapi', client_id: cfg.clientId, client_secret: cfg.clientSecret, api_key: cfg.apiKey }), signal: AbortSignal.timeout(8000) })
      const j = await r.json(); if (!r.ok || !j.access_token) throw new Error('token: ' + (j.error_description || j.error || r.status))
      K.tok = j.access_token; K.tokAt = Date.now()
    }
    const d = (x) => new Date(x).toISOString().slice(0, 10), from = d(Date.now() - 86400000), to = d(Date.now() + 14 * 86400000)
    const r = await fetch(`https://${cfg.subdomain}.keka.com/api/v1/time/leaverequests?from=${from}&to=${to}&pageSize=200`, { headers: { authorization: 'Bearer ' + K.tok }, signal: AbortSignal.timeout(10000) })
    const j = await r.json(); if (!r.ok) throw new Error('leave: ' + (j.message || r.status))
    const leaves = (j.data || []).filter((x) => /approved/i.test(String(x.status ?? ''))).map((x) => ({ name: x.employeeName || x.employee?.displayName || '', from: String(x.fromDate || '').slice(0, 10), to: String(x.toDate || '').slice(0, 10), type: x.selection?.[0]?.leaveTypeName || x.leaveTypeName || 'Leave' })).filter((x) => x.name)
    return keep({ configured: true, ok: true, leaves, at: Date.now() })
  } catch (e) { K.tok = null; return keep({ configured: true, ok: false, leaves: [], error: String(e.message || e) }) }
}
export const kekaForget = () => { K.v = null; K.tok = null }

export default {
  id: 'keka', name: 'Keka (leave)', icon: 'users', what: 'Who is on leave, read only',
  open: (cfg) => (cfg.subdomain ? { label: 'Open Keka', url: `https://${String(cfg.subdomain).replace(/[^\w-]/g, '')}.keka.com/#/me/apikeys` } : { label: 'Open Keka', hint: 'Enter the subdomain first.' }),
  fields: [{ k: 'subdomain', label: 'Keka subdomain', ph: 'company' }, { k: 'clientId', label: 'Client ID' }, { k: 'clientSecret', label: 'Client secret', secret: true }, { k: 'apiKey', label: 'API key', secret: true }],
  ready: (cfg) => full(cfg) || !!snapshot(),
  async check() { const r = await kekaLeave(); return { ok: !!r.ok, idle: r.configured === false, text: r.ok ? (r.snapshot ? 'Using the leave list read from your Keka page' : 'Signed in') : r.error || 'Keka did not answer.' } },
  lists: [{ id: 'leave', title: 'On leave', empty: 'Nobody is on approved leave in the next two weeks',
    columns: [{ k: 'name', label: 'Person' }, { k: 'from', label: 'From', type: 'date' }, { k: 'to', label: 'To', type: 'date' }, { k: 'type', label: 'Kind', type: 'badge' }],
    async rows() { const r = await kekaLeave(); if (!r.ok) throw new Error(r.error || r.hint || 'Keka did not answer.'); return r.leaves } }],
}
