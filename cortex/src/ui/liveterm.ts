import '@xterm/xterm/css/xterm.css'

/** One session's real terminal inside any panel: Hivemind's own screen and output stream, live. Keys typed here go straight to the session.
 *  It asks for 120 columns, as the Terminals screen does for its own width, and is scaled to the width of `box` so no part is cut off. */
export function liveTerm(box: HTMLElement, tile: string, onState: (s: 'live' | 'failed' | 'ended') => void): { stop(): void } {
  const COLS = 120, ROWS = 32
  const host = document.createElement('div'); box.replaceChildren(host)
  let es: EventSource | null = null, gone = false, ok = false, dispose = () => {}
  const fit = () => {
    const scr = host.querySelector<HTMLElement>('.xterm-screen'); if (!scr) return
    host.style.transform = 'none'; const w = scr.offsetWidth, h = scr.offsetHeight; if (!w || !h) return
    const k = Math.min(1.2, (box.clientWidth - 16) / w)
    host.style.transformOrigin = 'top left'; host.style.transform = `scale(${k})`; host.style.width = w + 'px'; host.style.height = h + 'px'; box.style.setProperty('--th', Math.round(h * k) + 'px')
  }
  const ro = new ResizeObserver(fit); ro.observe(box)
  void import('@xterm/xterm').then(({ Terminal }) => {
    if (gone) return
    const t = new Terminal({ cols: COLS, rows: ROWS, fontSize: 13, fontFamily: 'ui-monospace, "JetBrains Mono", "Cascadia Code", Menlo, monospace', scrollback: 4000, cursorBlink: true, allowProposedApi: true, theme: { background: '#0a0d14', foreground: '#d6e2f3', cursor: '#0a0d14' } })
    t.open(host); dispose = () => t.dispose()
    es = new EventSource(`/api/term/live?tile=${encodeURIComponent(tile)}&cols=${COLS}&rows=${ROWS}`)
    es.onmessage = (e) => {
      let m: { t: string; data?: string; replay?: string; cols?: number; rows?: number; error?: string }; try { m = JSON.parse(e.data as string) } catch { return }
      if (m.t === 'error' || (m.t === 'attached' && m.error)) { es?.close(); onState('failed'); return }
      if (m.t === 'attached' || m.t === 'resync') { if (!ok) { ok = true; onState('live') } if (m.cols && m.rows && (m.t === 'attached' || t.cols !== m.cols)) t.resize(m.cols, m.rows); t.write('\x1bc' + (m.replay ?? ''), () => { t.scrollToBottom(); fit() }) }
      else if (m.t === 'data' && m.data) t.write(m.data)
      else if (m.t === 'size' && m.cols && m.rows) { t.resize(m.cols, m.rows); fit() }
      else if (m.t === 'exit') { t.write('\r\n\x1b[2m[session ended]\x1b[0m\r\n'); onState('ended') }
    }
    es.onerror = () => { if (!ok) { es?.close(); onState('failed') } }
    // only what you type or paste goes to the session: the answers a terminal gives by itself to questions in the output are not yours and are dropped
    const AUTO = /^(?:\x1b\[[?>]?[\d;]*[cRn]|\x1b\[\d+(?:;\d+)*t|\x1b\[[IO]|\x1b\][\d;]+[^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\)+$/
    t.onData((d) => { if (ok && !AUTO.test(d)) void fetch('/api/term/write', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ tile, data: d }) }) })
  }).catch(() => onState('failed'))
  return { stop() { gone = true; es?.close(); ro.disconnect(); dispose(); box.replaceChildren() } }
}
