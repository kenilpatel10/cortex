// What every connection file shares: where its saved values are, and one careful way to ask a web address for JSON.
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DIR = process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex')
/** What was typed for this connection in Setup (~/.cortex/<id>.json). Read each time, so a change works at once. */
export const cfgOf = (id) => { try { const j = JSON.parse(readFileSync(path.join(DIR, id + '.json'), 'utf8')); return j && typeof j === 'object' ? j : {} } catch { return {} } }
/** GET (or POST) that answers JSON, with a time limit and a plain-words error. Never follows a redirect to another site with the sign-in. */
export async function getJson(url, { headers = {}, method = 'GET', body, ms = 10000 } = {}) {
  let r
  try { r = await fetch(url, { method, headers: { accept: 'application/json', 'user-agent': 'cortex', ...headers }, body, redirect: 'error', signal: AbortSignal.timeout(ms) }) } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'It did not answer in time.' : 'It could not be reached: ' + String(e.cause?.code || e.message || e).slice(0, 80)) }
  let j = null; try { j = await r.json() } catch { /* not JSON */ }
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'The sign-in was not accepted (' + r.status + '). Check the token.' : r.status === 404 ? 'Not found (404). Check the address and the names.' : 'It answered ' + r.status + (j?.message ? ': ' + String(j.message).slice(0, 120) : ''))
  return j
}
