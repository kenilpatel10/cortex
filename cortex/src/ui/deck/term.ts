import '@xterm/xterm/css/xterm.css'
import type { Terminal } from '@xterm/xterm'
import { plain } from '../../core/theme'
import type { SearchAddon } from '@xterm/addon-search'
import { HDR } from '../../core/http'
import { grab } from './grab'
import type { Line, Msg } from './line'

/** A real terminal in a pane: it takes the size of its pane, and what you type goes to the session. */
export interface Term { fit(): void; focus(): void; find(q: string, back?: boolean): void; font(px: number): void; claim(): void; text(): string; stop(): void }
/** Answers a terminal gives by itself to questions in the output (its type, colours, cursor place). They are not typed by you, so they are not sent. */
const AUTO = /^(?:\x1b\[[?>]?[\d;]*[cRn]|\x1b\[\d+(?:;\d+)*t|\x1b\[[IO]|\x1b\][\d;]+[^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\)+$/
const THEME = { background: '#0b0f18', foreground: '#dbe3f0', cursor: '#6ea8ff', cursorAccent: '#0b0f18', selectionBackground: 'rgba(110,168,255,.32)', black: '#1b2230', red: '#f2686f', green: '#4ade9a', yellow: '#f5b04a', blue: '#6ea8ff', magenta: '#b892ff', cyan: '#56cfe0', white: '#c9d3e3', brightBlack: '#667389', brightRed: '#ff8a90', brightGreen: '#7af0b8', brightYellow: '#ffc979', brightBlue: '#94c0ff', brightMagenta: '#cdb2ff', brightCyan: '#86e4f0', brightWhite: '#f3f7ff' }
/** The terminal's own colours, with the ground and the cursor of the theme you chose. */
const colours = () => { const g = plain('var(--term)'), a = plain('var(--acc)'); return { ...THEME, background: g, cursorAccent: g, cursor: a } }

/** A link goes straight to your browser. Agents often print links whose address is hidden behind their text: without this the terminal asks first and then opens nothing. */
export const openLink = (url: string) => { if (/^(https?|mailto):/i.test(url)) window.open(url, '_blank') }
export const linkHandler = { activate: (_e: MouseEvent, url: string) => openLink(url) }

export async function openTerm(host: HTMLElement, id: string, line: Line, o: { font: number; typed(d: string): void; state(s: 'live' | 'ended' | 'none', why?: string): void; note(m: string): void; /** something can be read on it for the first time */ drawn?(): void; /** how long to go on asking for a session the engine does not have yet: a new one is often announced before it really runs */ patience?: number }): Promise<Term> {
  const [{ Terminal: T }, { FitAddon }, { SearchAddon: S }, { WebLinksAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/addon-search'), import('@xterm/addon-web-links')])
  await Promise.race([Promise.all(['13px', 'bold 13px'].map((f) => document.fonts.load(`${f} "JetBrains Mono"`))), new Promise((r) => setTimeout(r, 900))]).catch(() => []) // the letters are measured once, so their font has to be there first
  const wrap = document.createElement('div'); wrap.className = 'dkx'; host.replaceChildren(wrap)
  const t: Terminal = new T({ fontSize: o.font, lineHeight: 1.12, fontFamily: '"JetBrains Mono", "SF Mono", ui-monospace, "Cascadia Code", Menlo, monospace', scrollback: 8000, cursorBlink: false, allowProposedApi: true, macOptionIsMeta: true, macOptionClickForcesSelection: true, linkHandler, theme: colours() })
  const fa = new FitAddon(), se: SearchAddon = new S(); t.loadAddon(fa); t.loadAddon(se); t.loadAddon(new WebLinksAddon((_e, url) => openLink(url))); t.open(wrap)
  let live = false, over = false, mine = { cols: 80, rows: 24 }, timer = 0
  const want = () => { const d = host.clientWidth > 40 && host.clientHeight > 30 ? fa.proposeDimensions() : undefined; return d && d.cols > 0 ? { cols: Math.max(20, Math.min(400, d.cols)), rows: Math.max(5, Math.min(200, d.rows)) } : null }
  // when another window holds the session at its own size, the whole screen is drawn at that size and scaled to fit, so no part is cut off
  const scale = () => { const s = wrap.querySelector<HTMLElement>('.xterm-screen'); wrap.style.transform = ''; if (!s || (t.cols === mine.cols && t.rows === mine.rows)) return; const k = Math.min(2.6, host.clientWidth / (s.offsetWidth || 1), host.clientHeight / (s.offsetHeight || 1)); if (k < 0.995 || k > 1.03) wrap.style.transform = `scale(${k})` }
  const claim = () => { const d = want(); if (!d || over) return; mine = d; if (t.cols !== d.cols || t.rows !== d.rows) { t.resize(d.cols, d.rows); if (live) line.size(id, d.cols, d.rows) } scale() }
  // the window you are working in decides the size: another one that shows the same session (Hivemind) only borrows it. A few tries, so two windows never fight over it
  let tries: number[] = [], back = 0; const mineAgain = (ms = 220) => { clearTimeout(back); back = window.setTimeout(() => { if (over || !live || !document.hasFocus() || !host.clientWidth) return; const d = want(), t0 = Date.now(); if (!d || (t.cols === d.cols && t.rows === d.rows)) return; tries = tries.filter((x) => t0 - x < 15000); if (tries.length > 3) return; tries.push(t0); claim() }, ms) }
  const onFocus = () => { tries = []; mineAgain(120) }; addEventListener('focus', onFocus)
  const fit = () => { clearTimeout(timer); timer = window.setTimeout(claim, 70) }
  const since = Date.now(); let again = 0
  let seen = false; const look = () => { if (seen || over || !o.drawn) return; const b = t.buffer.active; for (let i = b.length - 1; i >= 0; i--) if (b.getLine(i)?.translateToString(true).trim()) { seen = true; o.drawn(); return } }
  const on = (m: Msg) => {
    if (over) return
    if (m.t === 'attached' && m.error) { live = false; if (Date.now() - since < (o.patience ?? 0)) { clearTimeout(again); again = window.setTimeout(() => { if (!over) line.on(id, on, mine.cols, mine.rows) }, 350) } else o.state('none', m.error); return }
    if (m.t === 'attached' || m.t === 'resync') { live = true; o.state('live'); if (m.cols && m.rows) t.resize(m.cols, m.rows); t.write('\x1bc' + (m.replay ?? ''), () => { t.scrollToBottom(); scale(); mineAgain(); look() }) }
    else if (m.t === 'data' && m.data) { if (seen || !o.drawn) t.write(m.data); else t.write(m.data, look) }
    else if (m.t === 'size' && m.cols && m.rows) { if (t.cols !== m.cols || t.rows !== m.rows) t.resize(m.cols, m.rows); scale(); mineAgain() }
    else if (m.t === 'exit') { live = false; o.state('ended') }
  }
  mine = want() ?? mine; t.resize(mine.cols, mine.rows); line.on(id, on, mine.cols, mine.rows)
  t.onData((d) => { if (live && !AUTO.test(d)) { if (t.cols !== mine.cols || t.rows !== mine.rows) claim(); o.typed(d) } })
  // Shift + Enter starts a new line in the agents instead of sending. The app's own shortcuts are left alone
  t.attachCustomKeyEventHandler((e) => { if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey) { if (e.type === 'keydown') { e.preventDefault(); o.typed('\x1b\r') } return false } return !(e.metaKey && /^[a-z0-9]$|^Enter$/i.test(e.key) && !/^[cva]$/i.test(e.key)) })
  /** A picture cannot be typed into a terminal: it is saved, and its path is what the agent is given. */
  const picture = async (f: File) => { o.note('Adding the picture…'); try { const r = await (await fetch('/api/deck/paste', { method: 'POST', headers: { ...HDR, 'content-type': f.type }, body: f })).json() as { path?: string; error?: string }; if (r.path) { line.write(id, r.path + ' ', true); o.note('Picture added.') } else o.note(r.error ?? 'The picture could not be added.') } catch { o.note('The picture could not be added.') } }
  const onPaste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith('image/')); if (!f.length) return; e.preventDefault(); e.stopPropagation(); f.forEach((x) => void picture(x)) }
  const onDrop = (e: DragEvent) => { const f = [...(e.dataTransfer?.files ?? [])]; if (!f.length) return; e.preventDefault(); e.stopPropagation(); f.forEach((x) => (x.type.startsWith('image/') ? void picture(x) : o.note('Only pictures can be dropped here. Use the Files panel to add a project file.'))) }
  const onOver = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
  wrap.addEventListener('paste', onPaste, true); wrap.addEventListener('drop', onDrop); wrap.addEventListener('dragover', onOver)
  const free = grab(wrap, t)
  // drawn larger or smaller (the board's zoom, a borrowed size), the terminal would take the pointer for another cell: the place is counted back to its own size first
  type At = (e: { clientX: number; clientY: number }, el: HTMLElement, ...r: unknown[]) => unknown
  const core = (t as unknown as { _core?: { _mouseService?: Record<string, At> } })._core?._mouseService
  if (core) for (const k of ['getCoords', 'getMouseReportCoords']) { const f = core[k]?.bind(core); if (f) core[k] = (e, el, ...r) => { const b = el.getBoundingClientRect(), z = el.offsetWidth ? b.width / el.offsetWidth : 1; return f(Math.abs(z - 1) < 0.002 || !z ? e : { clientX: b.left + (e.clientX - b.left) / z, clientY: b.top + (e.clientY - b.top) / z }, el, ...r) } }
  const ro = new ResizeObserver(fit); ro.observe(host); void document.fonts?.ready.then(fit)
  return { fit, claim, focus: () => t.focus(), find: (q, back) => { if (!q) se.clearDecorations(); else if (back) se.findPrevious(q); else se.findNext(q) }, font(px) { t.options.fontSize = px; claim() }, text: () => t.getSelection(), stop() { over = true; clearTimeout(again); clearTimeout(timer); clearTimeout(back); removeEventListener('focus', onFocus); ro.disconnect(); free(); line.off(id); t.dispose(); wrap.remove() } }
}
