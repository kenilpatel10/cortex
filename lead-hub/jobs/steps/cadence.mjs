import { D } from '../core.mjs'
export default {
  kind: 'cadence', stops: true, outside: 'Cadence: saves your day plan and its lines, as you',
  does: 'Sends one day of your plan to Cadence and keeps what Cadence answered for each line.',
  async run(j) {
    const r = await D.post('/api/cadence/sync', j.payload); j.result = r || { ok: false, error: 'Cadence did not answer.' }
    if (r?.configured === false) throw new Error('Cadence is not connected, so nothing was sent.')
    if (!r?.ok) throw new Error(r?.error || 'Cadence did not accept it.')
    const bad = (r.results || []).filter((x) => x.error).length, n = (r.results || []).length
    return bad ? `${n - bad} of ${n} lines saved. ${bad} had a problem.` : `${n} line${n === 1 ? '' : 's'} saved.`
  },
}
