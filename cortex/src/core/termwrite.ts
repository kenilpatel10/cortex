import { postJson } from './http'

/** Sends what you type to one session, in the order you typed it. One request at a time: keys pressed while a request is on its way wait and go together in the next one,
 *  so a slow answer can never let a later key overtake an earlier one. */
export function termWriter(tile: string): (data: string) => void {
  let buf = '', busy = false
  const pump = async () => {
    if (busy) return; busy = true
    // a failed request loses those keys only (the session is gone or the bridge is restarting); the next ones still go
    while (buf) { const data = buf; buf = ''; try { await postJson('/api/term/write', { tile, data }) } catch { /* see above */ } }
    busy = false
  }
  return (data) => { buf += data; void pump() }
}
