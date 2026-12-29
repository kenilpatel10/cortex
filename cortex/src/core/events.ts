/**
 * The one line from the bridge to this page: a single EventSource on /api/events, shared by everything that listens.
 * A browser allows six connections to one address over HTTP/1.1, and a stream holds one for as long as it is open. Five streams of our own
 * plus the live terminal used all six, and every other request then waited for ever. So nothing else may open /api/events: use onEvent.
 * The browser reconnects by itself (the bridge asks for 3 s); the bridge says `hello` on every connect, so a listener on `hello` catches up after a gap.
 */
type Fn = (e: MessageEvent<string>) => void
let es: EventSource | null = null, failed = false
const subs = new Map<string, Set<Fn>>(), wired = new Set<string>(), opens = new Set<() => void>(), errors = new Set<() => void>()

function wire(type: string): void {
  if (!es || wired.has(type)) return
  wired.add(type); es.addEventListener(type, (e) => { subs.get(type)?.forEach((f) => { try { f(e as MessageEvent<string>) } catch { /* one listener must not stop the others */ } }) })
}
function start(): void {
  if (es || failed) return
  try { es = new EventSource('/api/events') } catch { failed = true; errors.forEach((f) => f()); return }
  // The browser reconnects by itself only after a line that was open broke. When the answer was not a stream at all (the app says 502 while the bridge restarts),
  // it closes the line for good: this page then heard nothing more, and the microphone never opened again. So a line that is closed is opened anew, every 3 s until it holds.
  const mine = es; es.onopen = () => opens.forEach((f) => f())
  es.onerror = () => { errors.forEach((f) => f()); if (mine.readyState === 2 && es === mine) { es = null; wired.clear(); setTimeout(start, 3000) } }
  for (const t of subs.keys()) wire(t)
}
/** Hear one kind of event from the bridge. Returns a function that stops listening. */
export function onEvent(type: string, f: Fn): () => void {
  let set = subs.get(type); if (!set) subs.set(type, (set = new Set()))
  set.add(f); start(); wire(type); return () => { set!.delete(f) }
}
/** Told when the line is up, and when it drops (also when it could not be opened at all). */
export function onLine(open: () => void, error: () => void): () => void {
  opens.add(open); errors.add(error); start()
  if (failed) error(); else if (es?.readyState === 1) open()
  return () => { opens.delete(open); errors.delete(error) }
}
