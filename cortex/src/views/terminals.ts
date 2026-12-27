import '@xterm/xterm/css/xterm.css'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { patch } from '../ui/patch'
import { register } from './registry'
import { reserveKeys } from '../ui/keys'
import { postJson } from '../core/http'
import { termWriter } from '../core/termwrite'
import type { Terminal as XTerm } from '@xterm/xterm'

/**
 * Terminals: every session on the left, grouped by its folder with the ones that need you first, and the live terminal of the one you pick on the right.
 *   List:  search, state filters, folders you can fold, arrow keys to move. What each session last said is shown under its name.
 *   Right: the real terminal (Hive's own screen and output, live; typing goes to the session), its conversation, and a box to send it a message.
 *   Map:   the older picture of folders and sessions, behind the Map button.
 *   New:   the New button (or the n key) starts an agent in one of your projects, or goes on with a past session. Rename, Sleep and More act on the open one.
 * Everything goes through the local bridge.
 */
/** A session to open, asked for from elsewhere (the Show terminal button of a job in Ask). */
let wanted = ''
addEventListener('cortex:terminal', ((e: CustomEvent<string>) => { wanted = e.detail || ''; dispatchEvent(new CustomEvent('cortex:view', { detail: 'terminals' })) }) as EventListener)
const RANK: Record<string, number> = { attention: 0, working: 1, fresh: 2, done: 3, idle: 4 }
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ''; localStorage.setItem(k, v) } catch { /* private mode */ } return '' }
interface GTile { tile: string; name: string; frame: string; kind: string; agent?: string; state: string }
interface GFrame { id: string; name: string }
interface Pick { id: string; name: string }
/** What the New terminal form offers: read from the bridge, so only what is really on this computer. */
interface Opts { agents: string[]; folders: { name: string; path: string }[]; modes: Pick[]; models: Pick[]; tools: Pick[] }
interface N { id: string; kind: 'frame' | 'tile'; x: number; y: number; vx: number; vy: number; r: number; fx?: number; fy?: number }
const POST = (path: string, body: unknown) => postJson(path, body).then(async (r) => ({ ok: r.ok, j: (await r.json().catch(() => ({}))) as { error?: string } }), () => ({ ok: false, j: { error: 'Cortex could not reach its helper program.' } as { error?: string } }))
const bucket = (s: string) => (s === 'waiting' || s === 'failed' || s === 'blocked' ? 'attention' : s === 'working' ? 'working' : s === 'done' ? 'done' : 'idle')
const COL: Record<string, string> = { attention: '#ffb454', working: '#6aa9ff', fresh: '#3ddc97', done: '#b08cff', idle: '#7b8fa5' }
const LABEL: Record<string, string> = { attention: 'needs you', working: 'working', fresh: 'just finished', done: 'done earlier', idle: 'idle' }
/** When each session last stopped working. Remembered for the life of the page so "just finished" can glow for a while. */
const finishedAt = new Map<string, number>(), lastState = new Map<string, string>(), FRESH_MS = 10 * 60 * 1000
const kindOf = (t: { tile: string; state: string }) => { const b = bucket(t.state); if (b === 'working' || b === 'attention') return b; const f = finishedAt.get(t.tile); return f && Date.now() - f < FRESH_MS ? 'fresh' : b }
const PAL = ['#6aa9ff', '#b08cff', '#3ddc97', '#ffb454', '#ff7aa8', '#4fd1c5', '#f6e05e', '#9aa9ff', '#ff8a65']
const hash = (s: string) => { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return Math.abs(x) }
const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 90 ? Math.round(s) + 's' : s < 5400 ? Math.round(s / 60) + 'm' : s < 172800 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd' }

register({
  id: 'terminals', name: 'Terminals', icon: 'term', particleShape: 'board', minGPU: 0, supportsMobile: false, needs: ['hive'], roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }) {
    const el = h('div', 'cc'); root.appendChild(el)
    const tip = h('div', 'cctip glass'); tip.hidden = true; root.appendChild(tip)
    let mode: 'map' | 'full' = 'full', filter = '', query = '', colorBy: 'status' | 'agent' | 'folder' = 'status', folder = '', sel = wanted || keep('cortex.cc.sel'), picked = !!sel; wanted = ''
    const folded = new Set(keep('cortex.cc.folded').split('|').filter(Boolean)), said = new Map<string, { line?: string; since?: number }>(); let saidAt = 0
    let tiles: GTile[] = [], frames: GFrame[] = [], nodes: N[] = [], view = { x: 0, y: 0, k: 0.9 }, alpha = 1, raf = 0, timer = 0, screenTimer = 0, fitted = false
    let drag: N | null = null, pan: { x: number; y: number } | null = null, moved = false, svg: SVGSVGElement | null = null, world: SVGGElement | null = null, mini: HTMLCanvasElement | null = null
    const gEl = new Map<string, SVGGElement>(), lEl: { a: N; b: N; p: SVGLineElement }[] = []
    const lean = store.get('settings').home === 'lean'
    let term: XTerm | null = null, lastShot = '', note = '', closeAsk = false
    let making = false, opts: Opts | null = null, panel: '' | 'rename' | 'more' = ''
    // gone: this screen was left, and an answer still on its way must not draw or open a stream. loadErr: Hivemind's list could not be read (not the same as an empty list)
    let gone = false, loadErr = false, sending = false

    const info = (t: GTile) => store.get('org')?.terminals.find((x) => x.id === t.tile)
    const colorOf = (t: GTile) => colorBy === 'agent' ? PAL[hash(t.agent ?? t.kind) % PAL.length]! : colorBy === 'folder' ? PAL[hash(t.frame) % PAL.length]! : COL[kindOf(t)]!
    const visible = (t: GTile) => (!filter || kindOf(t) === filter) && (!folder || t.frame === folder) && (!query || (t.name + ' ' + (frames.find((f) => f.id === t.frame)?.name ?? '')).toLowerCase().includes(query))
    const frameName = (id: string) => frames.find((f) => f.id === id)?.name ?? 'folder'

    const load = async () => {
      try {
        const res = await fetch('/api/hive/graph'), g = (res.ok ? await res.json() : null) as { frames: GFrame[]; tiles: GTile[] } | null; if (gone) return
        if (!g) { loadErr = true; if (mode === 'full' && !tiles.length) { if (!el.querySelector('.tb')) drawBench(); else drawSide() } return }
        loadErr = false
        frames = g.frames ?? []; tiles = (g.tiles ?? []).filter((t) => t.kind !== 'tool').map((t) => ({ ...t, name: t.name || t.tile, state: t.state || 'idle' }))
        for (const t of tiles) { const prev = lastState.get(t.tile), i = info(t); if (prev === 'working' && bucket(t.state) !== 'working') finishedAt.set(t.tile, Date.now()); else if (prev === undefined && t.state === 'done' && i?.since) { const ms = i.since < 1e11 ? i.since * 1000 : i.since; if (Date.now() - ms < FRESH_MS) finishedAt.set(t.tile, ms) } lastState.set(t.tile, t.state) }
        const old = new Map(nodes.map((n) => [n.id, n])), next: N[] = []
        const used = frames.filter((f) => tiles.some((t) => t.frame === f.id))
        used.forEach((f, i) => { const o = old.get(f.id); next.push(o ?? { id: f.id, kind: 'frame', x: Math.cos(i * 2.4) * 260, y: Math.sin(i * 2.4) * 260, vx: 0, vy: 0, r: 24 }) })
        tiles.forEach((t) => { const o = old.get(t.tile), fn = old.get(t.frame) ?? next.find((n) => n.id === t.frame); next.push(o ?? { id: t.tile, kind: 'tile', x: (fn?.x ?? 0) + (Math.random() - 0.5) * 90, y: (fn?.y ?? 0) + (Math.random() - 0.5) * 90, vx: 0, vy: 0, r: 11 }) })
        const changed = next.length !== nodes.length || next.some((n, i) => nodes[i]?.id !== n.id); nodes = next
        if (!picked && !making && tiles.length) { picked = true; const first = [...tiles].sort((a, b) => RANK[kindOf(a)]! - RANK[kindOf(b)]!)[0]!; if (RANK[kindOf(first)]! <= 2) { open(first.tile); return } }
        if (mode === 'map') { if (changed || !svg) { drawMap(); kick(changed ? 0.6 : 0.1) } else restyle() } else { if (!el.querySelector('.tb')) drawBench(); else { drawSide(); drawHead() } if (making) return; if (sel && !tiles.some((t) => t.tile === sel) && el.querySelector('#ccterm')) { sel = ''; drawMain() } else if (sel && tiles.some((t) => t.tile === sel) && !el.querySelector('#ccterm')) drawMain() }
        if (Date.now() - saidAt > 6000) { saidAt = Date.now(); void fetch('/api/local').then((x) => x.json()).then((j: { sessions?: { tile: string; line?: string; since?: number }[] }) => { for (const x of j.sessions ?? []) said.set(x.tile, { line: x.line, since: x.since }); if (mode === 'full') drawSide() }).catch(() => { /* names and states still show */ }) }
      } catch (e) { console.error("cc load", e); if (gone) return; loadErr = true; if (mode === 'full' && !tiles.length) { if (!el.querySelector('.tb')) drawBench(); else drawSide() } }
    }
    /** State changes (idle -> working) repaint colours without rebuilding or re-laying out the map. */
    const restyle = () => {
      lEl.forEach((l, i) => { const t = tiles[i]; if (t) l.p.setAttribute('class', `cce ${kindOf(t)}${visible(t) ? '' : ' dim'}`) })
      for (const t of tiles) { const g = gEl.get(t.tile); if (!g) continue; const k = kindOf(t), was = g.dataset.k; g.setAttribute('class', `ccn-t ${k}${visible(t) ? '' : ' dim'}`); g.style.setProperty('--c', colorOf(t))
        if (was !== k) { g.dataset.k = k; g.querySelectorAll('.pulse,.spin,.burst,.blink').forEach((x) => x.remove()); const core = g.querySelector('.core'); core?.insertAdjacentHTML('beforebegin', k === 'working' ? '<circle class="pulse" r="15"/><circle class="spin" r="17"/>' : k === 'fresh' ? '<circle class="burst" r="14"/><circle class="burst b2" r="14"/>' : k === 'attention' ? '<circle class="blink" r="16"/>' : '') } }
      const c = counts(); el.querySelectorAll<HTMLElement>('.ccf').forEach((b) => { const k = b.dataset.f as keyof typeof c; const n = b.querySelector('b'); if (n) n.textContent = String(c[k]) })
    }

    // ---------- map ----------
    const tick = () => {
      raf = 0; const ns = nodes, n = ns.length
      if (alpha > 0.015 || drag) {
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const a = ns[i]!, b = ns[j]!; let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy || 0.01, d = Math.sqrt(d2), rep = (a.kind === 'frame' && b.kind === 'frame' ? 60000 : 2400) / d2, min = a.r + b.r + 10
          let f = rep * alpha; if (d < min) f += (min - d) * 0.5; dx = (dx / d) * f; dy = (dy / d) * f; a.vx -= dx; a.vy -= dy; b.vx += dx; b.vy += dy
        }
        const byId = new Map(ns.map((x) => [x.id, x]))
        for (const t of tiles) { const a = byId.get(t.tile), b = byId.get(t.frame); if (!a || !b) continue; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 78) * 0.08 * alpha; a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f * 0.25; b.vy -= (dy / d) * f * 0.25 }
        for (const a of ns) { a.vx -= a.x * 0.0016 * alpha; a.vy -= a.y * 0.0016 * alpha; if (a.fx !== undefined) { a.x = a.fx; a.y = a.fy!; a.vx = a.vy = 0 } else { a.vx *= 0.6; a.vy *= 0.6; a.x += a.vx; a.y += a.vy } }
        alpha *= drag ? 0.999 : 0.987
      }
      paintMap(); if (alpha > 0.015 || drag) raf = requestAnimationFrame(tick)
    }
    const kick = (a = 1) => { alpha = Math.max(alpha, a); if (!lean && !raf && mode === 'map') raf = requestAnimationFrame(tick) }
    const paintMap = () => {
      for (const n of nodes) gEl.get(n.id)?.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`)
      for (const l of lEl) { l.p.setAttribute('x1', l.a.x.toFixed(1)); l.p.setAttribute('y1', l.a.y.toFixed(1)); l.p.setAttribute('x2', l.b.x.toFixed(1)); l.p.setAttribute('y2', l.b.y.toFixed(1)) }
      world?.setAttribute('transform', `translate(${view.x.toFixed(1)} ${view.y.toFixed(1)}) scale(${view.k.toFixed(3)})`); paintMini()
    }
    const fit = () => { if (!svg || !nodes.length) return; const r = svg.getBoundingClientRect(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; nodes.forEach((n) => { x0 = Math.min(x0, n.x - 40); x1 = Math.max(x1, n.x + 40); y0 = Math.min(y0, n.y - 40); y1 = Math.max(y1, n.y + 50) }); const k = Math.min(1.5, 0.9 * Math.min(r.width / (x1 - x0), r.height / (y1 - y0))); view = { k, x: r.width / 2 - ((x0 + x1) / 2) * k, y: r.height / 2 - ((y0 + y1) / 2) * k }; paintMap() }
    const paintMini = () => {
      if (!mini || !svg) return; const c = mini.getContext('2d')!, W = mini.width, H = mini.height; c.clearRect(0, 0, W, H); if (!nodes.length) return
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; nodes.forEach((n) => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y) }); const pad = 40, s = Math.min((W - 8) / (x1 - x0 + pad * 2), (H - 8) / (y1 - y0 + pad * 2))
      const px = (x: number) => 4 + (x - x0 + pad) * s, py = (y: number) => 4 + (y - y0 + pad) * s, byT = new Map(tiles.map((t) => [t.tile, t]))
      for (const n of nodes) { const t = byT.get(n.id); c.fillStyle = n.kind === 'frame' ? '#cad3e2' : t ? colorOf(t) : '#7b8fa5'; c.globalAlpha = 0.85; c.beginPath(); c.arc(px(n.x), py(n.y), n.kind === 'frame' ? 3 : 1.8, 0, 7); c.fill() }
      const r = svg.getBoundingClientRect(); c.globalAlpha = 1; c.strokeStyle = '#6aa9ff'; c.lineWidth = 1; c.strokeRect(px((0 - view.x) / view.k), py((0 - view.y) / view.k), (r.width / view.k) * s, (r.height / view.k) * s)
    }
    const counts = () => { const c = { attention: 0, working: 0, fresh: 0, done: 0, idle: 0 }; tiles.forEach((t) => { c[kindOf(t) as keyof typeof c]++ }); return c }
    const drawMap = () => {
      const c = counts(), fl = ['attention', 'working', 'fresh', 'done', 'idle']
      el.innerHTML = `<div class="ccbar"><button class="cct2" data-back>← List</button><span class="cct">Map</span>${fl.map((k) => `<button class="ccf ${k}" data-f="${k}" aria-pressed="${filter === k}"><i></i><b>${c[k as keyof typeof c]}</b> ${k === 'attention' ? 'need you' : LABEL[k]}</button>`).join('')}<input class="ccq" placeholder="Search sessions or folders" aria-label="Search" value="${esc(query)}"><button class="cct2" data-color>Color: ${colorBy}</button><button class="cct2" data-relayout>Re-layout</button>${folder ? `<button class="cct2 on" data-clearfolder>Folder: ${esc(frameName(folder))} ✕</button>` : ''}</div>
      <svg class="ccsvg" role="group" aria-label="Map of sessions and folders"><defs><pattern id="ccgrid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#14213a" stroke-width="1"/></pattern></defs><rect width="100%" height="100%" fill="url(#ccgrid)"/><g class="ccw"><g class="ccl"></g><g class="ccn"></g></g></svg>
      <div class="cczoom"><button data-z="1.3" aria-label="Zoom in">+</button><button data-z="0.77" aria-label="Zoom out">−</button><button data-fit aria-label="Fit all">⤢</button></div>
      <div class="ccmini glass"><canvas width="180" height="120" aria-label="Minimap"></canvas></div>
      <div class="cclegend">${colorBy === 'status' ? fl.map((k) => `<span><i style="background:${COL[k]}"></i>${LABEL[k]}</span>`).join('') : colorBy === 'agent' ? [...new Set(tiles.map((t) => t.agent ?? t.kind))].slice(0, 8).map((a) => `<span><i style="background:${PAL[hash(a) % PAL.length]}"></i>${esc(a)}</span>`).join('') : '<span>Colour = folder</span>'}<span class="hint">drag nodes · scroll to zoom · click a session for its terminal</span></div>`
      svg = el.querySelector('.ccsvg'); world = el.querySelector('.ccw'); mini = el.querySelector('.ccmini canvas'); gEl.clear(); lEl.length = 0
      const byId = new Map(nodes.map((n) => [n.id, n])), vis = new Set(tiles.filter(visible).map((t) => t.tile)), fvis = new Set(tiles.filter(visible).map((t) => t.frame))
      const lines = el.querySelector('.ccl')!, ns = el.querySelector('.ccn')!
      lines.innerHTML = tiles.map((t) => `<line class="cce ${kindOf(t)}${vis.has(t.tile) ? '' : ' dim'}"/>`).join('')
      lines.querySelectorAll('line').forEach((p, i) => { const t = tiles[i]!, a = byId.get(t.tile), b = byId.get(t.frame); if (a && b) lEl.push({ a, b, p: p as SVGLineElement }) })
      ns.innerHTML = nodes.map((n) => {
        if (n.kind === 'frame') { const f = frames.find((x) => x.id === n.id); return `<g class="ccn-f${fvis.has(n.id) ? '' : ' dim'}" data-id="${esc(n.id)}" tabindex="0" role="button" aria-label="Folder ${esc(f?.name ?? '')}"><circle r="${n.r}"/><svg x="-10" y="-10" width="20" height="20" viewBox="0 0 24 24" class="ico"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><text y="${n.r + 15}">${esc((f?.name ?? '').replace('motadata-itsm-', '').slice(0, 22))}</text></g>` }
        const t = tiles.find((x) => x.tile === n.id); if (!t) return ''; const b = kindOf(t)
        return `<g class="ccn-t ${b}${vis.has(n.id) ? '' : ' dim'}" data-k="${b}" data-id="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(t.name)}: ${esc(t.state)}" style="--c:${colorOf(t)}">${b === 'working' ? '<circle class="pulse" r="15"/><circle class="spin" r="17"/>' : b === 'fresh' ? '<circle class="burst" r="14"/><circle class="burst b2" r="14"/>' : b === 'attention' ? '<circle class="blink" r="16"/>' : ''}<circle class="core" r="${n.r}"/><svg x="-6" y="-6" width="12" height="12" viewBox="0 0 24 24" class="ico"><path d="M4 17l6-6-6-6M12 19h8"/></svg><text y="${n.r + 12}">${esc(t.name.slice(0, 20))}</text></g>`
      }).join('')
      nodes.forEach((n) => gEl.set(n.id, ns.querySelector(`[data-id="${CSS.escape(n.id)}"]`) as SVGGElement))
      if (!fitted) { const r = svg!.getBoundingClientRect(); view = { x: (r.width || 1000) / 2, y: (r.height || 600) / 2, k: 0.8 }; setTimeout(() => { fit(); fitted = true }, 1400) }
      paintMap()
    }
    const toWorld = (e: PointerEvent) => { const r = svg!.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k } }
    const nodeOf = (t: EventTarget | null) => { const g = (t as Element | null)?.closest?.('.ccn-f,.ccn-t') as SVGGElement | null; return g ? nodes.find((n) => n.id === g.dataset.id) : undefined }

    // ---------- full-screen terminal ----------
    const fl = ['attention', 'working', 'fresh', 'done', 'idle']
    const short = (n: string) => n.replace('motadata-itsm-', '')
    const sinceOf = (t: GTile) => { const v = said.get(t.tile)?.since ?? info(t)?.since; return v ? (v < 1e11 ? v * 1000 : v) : 0 }
    /** The list: folders with something happening first, and inside a folder the sessions that need you first. */
    const shownTiles = () => { const g = new Map<string, GTile[]>(); for (const t of tiles.filter(visible)) g.set(t.frame, [...(g.get(t.frame) ?? []), t]); const rank = (t: GTile) => RANK[kindOf(t)]!; return [...g.entries()].map(([id, ts]) => ({ id, ts: ts.sort((a, b) => rank(a) - rank(b) || sinceOf(b) - sinceOf(a) || a.name.localeCompare(b.name)) })).sort((a, b) => rank(a.ts[0]!) - rank(b.ts[0]!) || frameName(a.id).localeCompare(frameName(b.id))) }
    const order = () => shownTiles().flatMap((g) => (folded.has(g.id) && !query ? [] : g.ts))
    const drawSide = () => {
      const side = el.querySelector<HTMLElement>('.tbl'), chips = el.querySelector<HTMLElement>('.tbf'); if (!side || !chips) return; const c = counts()
      patch(chips, fl.map((k) => `<button class="ccf ${k}" data-f="${k}" aria-pressed="${filter === k}" title="Show only: ${k === 'attention' ? 'need you' : LABEL[k]}"><i style="background:${COL[k]}"></i><b>${c[k as keyof typeof c]}</b> ${k === 'attention' ? 'need you' : k === 'fresh' ? 'finished' : k === 'done' ? 'done' : LABEL[k]}</button>`).join(''))
      const gs = shownTiles()
      patch(side, gs.map((g) => { const shut = folded.has(g.id) && !query, hot = g.ts.filter((t) => RANK[kindOf(t)]! <= 1).length
        return `<section class="tbg"><button class="tbgh" data-fold="${esc(g.id)}" aria-expanded="${!shut}"><i class="car"></i><b>${esc(short(frameName(g.id)))}</b>${hot ? `<em class="hot">${hot} active</em>` : ''}<span>${g.ts.length}</span></button>${shut ? '' : g.ts.map((t) => { const k = kindOf(t), s = said.get(t.tile), at = sinceOf(t), line = (s?.line ?? '').trim()
          return `<button class="tbr ${k}${t.tile === sel ? ' on' : ''}" data-open="${esc(t.tile)}" style="--c:${COL[k]}" role="option" aria-selected="${t.tile === sel}"><i class="d"></i><span><b>${esc(t.name)}</b><small>${esc(line || `${LABEL[k]} · ${t.agent ?? t.kind}`)}</small></span>${at ? `<em>${ago(at)}</em>` : ''}</button>` }).join('')}</section>` }).join('') || `<p class="tbnone">${tiles.length ? 'No session matches. Clear the search or the filter.' : loadErr ? 'Cortex could not read the sessions from Hivemind. It tries again by itself.' : 'No sessions are open in Hivemind.'}</p>`)
    }
    const drawBench = () => {
      svg = null; el.innerHTML = `<div class="tb"><aside class="tbs"><div class="tbh"><span class="cct">Terminals</span><span class="sp"></span><button class="cct2 tbnew" data-new title="Start a new terminal (n)">+ New</button>${lean ? '' : '<button class="cct2" data-map title="Picture of folders and sessions">Map</button>'}</div><input class="ccq" placeholder="Search sessions or folders" aria-label="Search sessions" value="${esc(query)}"><div class="tbf"></div><div class="tbl" role="listbox" aria-label="Sessions"></div><p class="tbk"><kbd>↑</kbd><kbd>↓</kbd> move between sessions <kbd>n</kbd> new</p></aside><section class="tbm"></section></div>`
      drawSide(); drawMain()
    }
    const headHtml = (t: GTile) => { const at = sinceOf(t), k = kindOf(t); return `<b>${esc(t.name)}</b><span class="st ${k}"><i style="background:${COL[k]}"></i>${k === 'attention' ? 'needs you' : LABEL[k]}</span><small>${esc(frameName(t.frame))} · ${esc(t.agent ?? t.kind)}${at ? ' · ' + ago(at) + ' in this state' : ''}</small>` }
    const drawHead = () => { const t = tiles.find((x) => x.tile === sel), hd = el.querySelector<HTMLElement>('.ccfid'); if (t && hd) patch(hd, headHtml(t)); const nap = el.querySelector<HTMLElement>('[data-nap]'); if (t && nap) { const z = t.state === 'asleep'; nap.dataset.op = z ? 'wake' : 'sleep'; nap.textContent = z ? 'Wake' : 'Sleep' } }
    const drawMain = () => {
      const main = el.querySelector<HTMLElement>('.tbm'); if (!main) return; stopLive(); clearInterval(chatTimer); term?.dispose(); term = null; closeAsk = false; note = ''; panel = ''
      if (making) { void drawNew(main); return }
      const t = tiles.find((x) => x.tile === sel)
      if (!t) { const c = counts(); main.innerHTML = `<div class="tbempty">${li('term', 30)}<h3>${tiles.length ? 'Pick a session on the left' : 'No terminals are open'}</h3><p>${tiles.length ? `${tiles.length} open: ${c.attention} need you, ${c.working} working.` : 'Start one here, or open one in Hivemind.'} Its live terminal opens here, and you can type into it.</p><button class="cct2 tbnew" data-new>+ New terminal</button></div>`; return }
      main.innerHTML = `<div class="ccftop"><div class="ccfid">${headHtml(t)}</div><span class="sp"></span><span class="ccage" id="ccage"></span><button class="cct2" data-op="focus" title="Bring this session forward inside the Hivemind app">Show in Hivemind</button><button class="cct2" data-panel="rename">Rename</button>${t.kind === 'agent' ? `<button class="cct2" data-nap data-op="${t.state === 'asleep' ? 'wake' : 'sleep'}" title="Sleep ends its process and keeps the conversation. Wake goes on from there">${t.state === 'asleep' ? 'Wake' : 'Sleep'}</button><button class="cct2" data-panel="more" title="Panels in Hivemind, and sending its replies to another session">More</button>` : ''}<button class="cct2" data-op="close" title="Close this session in Hivemind">Close</button></div><div class="tbx" hidden></div>
      <div class="ccstage"><div class="cctabs"><button data-tab="screen">Live terminal</button><button data-tab="chat">Conversation</button></div><div class="ccterm" id="ccterm"></div><div class="cchat" id="cchat" hidden></div><div class="ccnote" id="ccnote" role="status"></div></div>
      <form class="ccprompt"><span class="ps">›</span><input autocomplete="off" placeholder="Send this session a message (Enter). You can also type straight into the terminal." aria-label="Message for this session"><label title="Stop what it is doing first"><input type="checkbox" data-int> interrupt</label><button class="go" type="submit">Send</button></form>`
      void mountTerm().then(() => setTab(tab))
    }
    // ---------- new terminal ----------
    const optList = (l: Pick[], v = '') => l.map((x) => `<option value="${esc(x.id)}"${x.id === v ? ' selected' : ''}>${esc(x.name)}</option>`).join('')
    const getOpts = async () => { if (opts?.folders.length && opts.agents.length) return opts; try { const r = await fetch('/api/term/options'); if (r.ok) opts = (await r.json()) as Opts } catch { /* the form says so */ } return opts }
    const drawNew = async (main: HTMLElement) => {
      main.innerHTML = '<div class="tbempty"><p>Reading your projects…</p></div>'; const o = await getOpts(); if (!making || !el.contains(main)) return
      if (!o || !o.folders.length || !o.agents.length) { main.innerHTML = `<div class="tbempty"><h3>${!o ? 'The bridge did not answer' : !o.agents.length ? 'No agent was found' : 'No projects were found'}</h3><p>${!o ? 'Close Cortex and open it again.' : !o.agents.length ? 'Open Hivemind, and check that Claude Code is installed.' : 'Add your project folders in Setup, Projects.'}</p><button class="cct2" data-cancel>Back</button></div>`; return }
      const last = keep('cortex.cc.newFolder')
      main.innerHTML = `<form class="tbn"><h3>New terminal</h3>
        <label>Project<select name="folder">${o.folders.map((f) => `<option value="${esc(f.path)}" title="${esc(f.path)}"${f.path === last ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
        <label>Agent<select name="agent">${optList(o.agents.map((a) => ({ id: a, name: a })))}</select></label>
        <label class="wide">Session<select name="resume"><option value="">Start a new one</option></select></label>
        <label data-claude>What it may do<select name="mode">${optList(o.modes)}</select></label>
        <label data-claude>Model<select name="model">${optList(o.models)}</select></label>
        <label class="wide">Name <small>optional</small><input name="name" maxlength="80" autocomplete="off"></label>
        <label class="wide" data-first>First message <small>optional</small><textarea name="prompt" rows="4" maxlength="4000"></textarea></label>
        <p class="tbe" role="alert"></p><div class="tbna"><button type="button" class="cct2" data-cancel>Cancel</button><button type="submit" class="go">Start</button></div></form>`
      onPick(); main.querySelector<HTMLElement>('select')?.focus()
    }
    /** The past sessions belong to one project and one agent, so they are read again when either changes. */
    const onPick = () => {
      const f = el.querySelector<HTMLFormElement>('.tbn'); if (!f) return; const d = new FormData(f), folder = String(d.get('folder')), agent = String(d.get('agent')), sl = f.querySelector<HTMLSelectElement>('[name=resume]')!
      f.querySelectorAll<HTMLElement>('[data-claude]').forEach((x) => { x.hidden = agent !== 'claude' }); sl.length = 1; onResume()
      void fetch(`/api/term/sessions?agent=${encodeURIComponent(agent)}&folder=${encodeURIComponent(folder)}`).then((r) => r.json()).then((j: { resumable?: boolean; sessions?: { id: string; title: string; at: number }[] }) => {
        const now = new FormData(f); if (now.get('folder') !== folder || now.get('agent') !== agent || j.resumable === false) return
        sl.length = 1; for (const s of j.sessions ?? []) sl.add(new Option(`Go on with: ${s.title.slice(0, 80)}${s.at ? ' · ' + ago(s.at < 1e11 ? s.at * 1000 : s.at) + ' ago' : ''}`, s.id))
      }).catch(() => { /* a new one can still be started */ })
    }
    const onResume = () => { const f = el.querySelector<HTMLFormElement>('.tbn'), first = f?.querySelector<HTMLElement>('[data-first]'); if (f && first) first.hidden = !!f.querySelector<HTMLSelectElement>('[name=resume]')?.value }
    const startNew = async (f: HTMLFormElement) => {
      const go = f.querySelector<HTMLButtonElement>('.go')!, err = f.querySelector<HTMLElement>('.tbe')!; if (go.disabled) return
      const body = Object.fromEntries(new FormData(f)) as Record<string, string>; go.disabled = true; go.textContent = 'Starting…'; err.textContent = ''
      const r = await POST('/api/term/new', body).catch(() => ({ ok: false, j: { error: 'The bridge did not answer.' } })), tile = (r.j as { tile?: string }).tile
      if (!r.ok || !tile) { go.disabled = false; go.textContent = 'Start'; err.textContent = 'Could not start it: ' + (r.j.error ?? 'Hivemind did not answer.'); return }
      keep('cortex.cc.newFolder', body.folder); if (!el.isConnected) return
      if (making) { making = false; filter = ''; query = ''; sel = ''; picked = true; await load(); open(tile) } else void load()
    }
    const openNew = () => { if (mode === 'map') { cancelAnimationFrame(raf); raf = 0; tip.hidden = true; mode = 'full' } making = true; picked = true; sel = ''; drawBench() }
    // ---------- rename, and more ----------
    const drawPanel = async (p: typeof panel) => {
      const box = el.querySelector<HTMLElement>('.tbx'), t = tiles.find((x) => x.tile === sel); if (!box || !t) return; panel = panel === p ? '' : p; box.hidden = !panel; if (!panel) { box.innerHTML = ''; fitTerm(); return }
      if (p === 'rename') box.innerHTML = `<form data-form="rename"><label>Name <input name="name" maxlength="80" autocomplete="off" value="${esc(t.name)}"></label><button class="cct2" type="submit">Save</button></form>`
      else { const o = await getOpts(), others = tiles.filter((x) => x.kind === 'agent' && x.tile !== sel); if (panel !== 'more' || !el.contains(box)) return
        box.innerHTML = `<div class="tbxr"><span>Open in Hivemind:</span>${(o?.tools ?? []).map((x) => `<button class="cct2" data-tool="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div><div class="tbxr">${others.length ? `<label>Send its finished replies to <select data-to>${optList(others.map((x) => ({ id: x.tile, name: x.name })))}</select></label><button class="cct2" data-op="connect">Connect</button><button class="cct2" data-op="disconnect">Disconnect</button>` : '<span>Open a second session to send this one’s replies to it.</span>'}</div>` }
      box.querySelector<HTMLInputElement>('input')?.select(); fitTerm()
    }
    const mountTerm = async () => {
      const host = el.querySelector<HTMLElement>('#ccterm'); if (!host) return
      const { Terminal } = await import('@xterm/xterm'); if (gone || mode !== 'full' || !el.contains(host)) return
      term?.dispose(); lastShot = ''
      term = new Terminal({ cols: 120, rows: 30, fontSize: 13, fontFamily: 'ui-monospace, "JetBrains Mono", "Cascadia Code", Menlo, monospace', scrollback: 4000, cursorBlink: true, disableStdin: false, allowProposedApi: true, theme: { background: '#0b0f17', foreground: '#d6e2f3', cursor: '#0b0f17' } })
      term.open(host); startLive()
    }
    /** The real terminal: Hive's own screen + output stream, live; keys typed here go straight to the session. Falls back to 1-2s snapshots if the stream is unavailable. */
    let es: EventSource | null = null, liveOk = false
    const stopLive = () => { es?.close(); es = null; clearInterval(screenTimer) }
    const startLive = () => {
      stopLive(); liveOk = false; const id = sel; if (!id || !term) return
      const t = term; const stage = el.querySelector<HTMLElement>('.ccstage'), cols = Math.max(60, Math.floor(((stage?.clientWidth ?? 1000) - 28) / 7.9)), rows = Math.max(15, Math.floor(((stage?.clientHeight ?? 600) - 50) / 17.5))
      es = new EventSource(`/api/term/live?tile=${encodeURIComponent(id)}&cols=${cols}&rows=${rows}`)
      const fallback = () => { stopLive(); void pollScreen(true); screenTimer = window.setInterval(() => { if (document.visibilityState === 'visible') void pollScreen(false) }, 700) }
      es.onmessage = (e) => {
        let m: { t: string; data?: string; replay?: string; cols?: number; rows?: number; error?: string }; try { m = JSON.parse(e.data) } catch { return }
        if (m.t === 'error' || (m.t === 'attached' && m.error)) { fallback(); return }
        if (m.t === 'attached' || m.t === 'resync') { liveOk = true; if (m.cols && m.rows && (m.t === 'attached' || t.cols !== m.cols)) t.resize(m.cols, m.rows); t.write('\x1bc' + (m.replay ?? ''), () => { t.scrollToBottom(); fitTerm() }) }
        else if (m.t === 'data' && m.data) t.write(m.data)
        else if (m.t === 'size' && m.cols && m.rows) { t.resize(m.cols, m.rows); fitTerm() }
        else if (m.t === 'exit') t.write('\r\n\x1b[2m[session ended]\x1b[0m\r\n')
      }
      es.onerror = () => { if (!liveOk) fallback() }
      // only what you type or paste goes to the session: the answers a terminal gives by itself to questions in the output (its type, cursor place, colours, focus) are not yours and are dropped
      const AUTO = /^(?:\x1b\[[?>]?[\d;]*[cRn]|\x1b\[\d+(?:;\d+)*t|\x1b\[[IO]|\x1b\][\d;]+[^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\)+$/
      const write = termWriter(id); t.onData((d) => { if (liveOk && !AUTO.test(d)) write(d) })
    }
    /** Draw the terminal at its real size (e.g. 208 columns) and scale the whole thing to fit the panel, so no part is ever cut off. */
    const fitTerm = () => {
      const stage = el.querySelector<HTMLElement>('.ccstage'), host = el.querySelector<HTMLElement>('#ccterm'), scr = host?.querySelector<HTMLElement>('.xterm-screen'); if (!stage || !host || !scr) return
      host.style.transform = 'none'; const w = scr.offsetWidth, h = scr.offsetHeight; if (!w || !h) return
      const k = Math.min(1.35, (stage.clientWidth - 24) / w, (stage.clientHeight - 54) / h)
      host.style.transformOrigin = 'top left'; host.style.transform = `scale(${k})`; host.style.width = w + 'px'; host.style.height = h + 'px'
      stage.style.setProperty('--ccw', Math.round(w * k) + 'px'); stage.style.setProperty('--cch', Math.round(h * k) + 'px')
    }
    let tab: 'screen' | 'chat' = (localStorage.getItem('cortex.cc.tab2') as 'screen' | 'chat') || 'screen', chatAt = 0, chatTimer = 0
    const setTab = (t: 'screen' | 'chat') => {
      tab = t; try { localStorage.setItem('cortex.cc.tab2', t) } catch { /* ignore */ }
      el.querySelectorAll<HTMLElement>('.cctabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === t)))
      const a = el.querySelector<HTMLElement>('#ccterm'), c = el.querySelector<HTMLElement>('#cchat'); if (a) a.hidden = t !== 'screen'; if (c) c.hidden = t !== 'chat'
      clearInterval(chatTimer); if (t === 'chat') { chatAt = 0; void pollChat(); chatTimer = window.setInterval(() => { if (document.visibilityState === 'visible') void pollChat() }, 1000) } else fitTerm()
    }
    const pollChat = async () => {
      const id = sel, box = el.querySelector<HTMLElement>('#cchat'); if (!id || !box) return
      try {
        const j = (await (await fetch(`/api/term/history?tile=${encodeURIComponent(id)}&since=${chatAt}`)).json()) as { unchanged?: boolean; at?: number; note?: string; items?: { r: string; t: string; name?: string; err?: boolean; ts?: number }[] }
        if (id !== sel || j.unchanged) return; chatAt = j.at ?? 0
        const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80
        box.innerHTML = (j.items ?? []).map((m) => m.r === 'user' ? `<div class="cm u">${esc(m.t)}</div>` : m.r === 'claude' ? `<div class="cm a">${esc(m.t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')}</div>` : m.r === 'tool' ? `<div class="cm t"><b>${esc(m.name ?? '')}</b> ${esc(m.t)}</div>` : `<div class="cm r${m.err ? ' e' : ''}">${esc(m.t.split('\n')[0] ?? '')}</div>`).join('') || `<p class="cm n">${esc(j.note ?? 'Nothing yet.')}</p>`
        if (stick) box.scrollTop = box.scrollHeight
        const age = document.getElementById('ccage'); if (age && tab === 'chat') age.textContent = 'live · from the conversation'
      } catch { /* offline */ }
    }
    const pollScreen = async (first: boolean) => {
      const id = sel; if (!id || !term) return
      try {
        const j = (await (await fetch('/api/term/screen?tile=' + encodeURIComponent(id))).json()) as { replay: string; cols: number; rows: number; savedAt: number; note?: string }
        if (id !== sel || !term) return
        const age = document.getElementById('ccage'); if (age) age.textContent = j.savedAt ? `screen saved ${ago(j.savedAt)} ago` : ''
        const nt = document.getElementById('ccnote'); if (nt) nt.textContent = j.replay || note ? note : (j.note ?? 'No screen has been saved for this session yet.')
        const sig = j.savedAt + ':' + j.replay.length; if (!first && sig === lastShot) return; lastShot = sig
        if (term.cols !== j.cols || term.rows !== j.rows) term.resize(j.cols, j.rows)
        // one write that clears and paints together, so nothing blank is ever shown between frames
        term.write('\x1b[?1049l\x1bc' + j.replay.replace(/\r?\n/g, '\r\n'), () => { term?.scrollToBottom(); fitTerm() })
      } catch { /* offline */ }
    }
    const onResize = () => { if (mode === 'full') fitTerm() }; addEventListener('resize', onResize)
    const enterMap = () => { stopLive(); clearInterval(chatTimer); term?.dispose(); term = null; mode = 'map'; svg = null; fitted = false; drawMap(); kick(0.05) }
    const open = (id: string) => {
      making = false; const same = id === sel && mode === 'full' && !!el.querySelector('#ccterm'); sel = id; picked = true; keep('cortex.cc.sel', id); cancelAnimationFrame(raf); raf = 0; tip.hidden = true
      const t = tiles.find((x) => x.tile === id); if (t && folded.delete(t.frame)) keep('cortex.cc.folded', [...folded].join('|'))
      if (mode !== 'full' || !el.querySelector('.tb')) { mode = 'full'; drawBench() } else if (!same) { drawSide(); drawMain() }
      el.querySelector<HTMLElement>('.tbr.on')?.scrollIntoView({ block: 'nearest' })
    }
    const step = (d: number) => { const ls = order(); if (!ls.length) return; const i = ls.findIndex((x) => x.tile === sel); const n = ls[i < 0 ? 0 : (i + d + ls.length) % ls.length]; if (n) open(n.tile) }
    const onWant = () => { if (wanted) { const id = wanted; wanted = ''; filter = ''; query = ''; open(id) } }; addEventListener('cortex:terminal', onWant)

    // ---------- events ----------
    const say = (m: string) => { note = m; const n = document.getElementById('ccnote'); if (n) n.textContent = m }
    const onClick = async (e: Event) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!t) return; const d = t.dataset
      if (d.f !== undefined) { filter = filter === d.f ? '' : d.f; if (mode === 'full') drawSide(); else { drawMap(); kick(0.02) } return }
      if (d.new !== undefined) { openNew(); return }
      if (d.cancel !== undefined) { making = false; drawBench(); return }
      if (d.panel) { void drawPanel(d.panel as 'rename' | 'more'); return }
      if (d.tool) { const r = await POST('/api/term', { op: 'tool', tile: sel, tool: d.tool }); say(r.ok ? `${t.textContent} is open in the Hivemind window.` : 'Failed: ' + (r.j.error ?? '')); return }
      if (d.op === 'connect' || d.op === 'disconnect') { const to = el.querySelector<HTMLSelectElement>('[data-to]'); if (!to) return; const r = await POST('/api/term', { op: d.op, tile: sel, to: to.value }), who = to.selectedOptions[0]?.text ?? 'it'; say(r.ok ? (d.op === 'connect' ? `Its finished replies now go to ${who}.` : `Its replies no longer go to ${who}.`) : 'Failed: ' + (r.j.error ?? '')); return }
      if (d.map !== undefined) { making = false; enterMap(); return }
      if (d.fold) { if (!folded.delete(d.fold)) folded.add(d.fold); keep('cortex.cc.folded', [...folded].join('|')); drawSide(); return }
      if (d.color !== undefined) { colorBy = colorBy === 'status' ? 'agent' : colorBy === 'agent' ? 'folder' : 'status'; drawMap(); return }
      if (d.relayout !== undefined) { nodes.forEach((n) => { n.x += (Math.random() - 0.5) * 200; n.y += (Math.random() - 0.5) * 200 }); kick(1); setTimeout(fit, 1500); return }
      if (d.clearfolder !== undefined) { folder = ''; drawMap(); return }
      if (d.z && svg) { const r = svg.getBoundingClientRect(), k = Math.min(3, Math.max(0.2, view.k * +d.z)), cx = r.width / 2, cy = r.height / 2; view.x = cx - ((cx - view.x) / view.k) * k; view.y = cy - ((cy - view.y) / view.k) * k; view.k = k; paintMap(); return }
      if (d.fit !== undefined) { fit(); return }
      if (d.tab) { setTab(d.tab as 'screen' | 'chat'); return }
      if (d.back !== undefined) { mode = 'full'; cancelAnimationFrame(raf); raf = 0; tip.hidden = true; drawBench(); return }
      if (d.prev !== undefined) { step(-1); return }
      if (d.next !== undefined) { step(1); return }
      if (d.open) { open(d.open); return }
      if (d.k) { const r = await POST('/api/term', { op: 'keys', tile: sel, keys: d.k }); say(r.ok ? `Sent ${d.k}.` : 'Failed: ' + (r.j.error ?? '')); return }
      if (d.op === 'focus') { const r = await POST('/api/focus', { tile: sel }); say(r.ok ? 'It is in front inside Hivemind. Switch to the Hivemind window to see it.' : 'Failed: ' + (r.j.error ?? '')); return }
      if (d.op === 'close') { if (!closeAsk) { closeAsk = true; t.textContent = 'Really close?'; t.classList.add('danger'); return } closeAsk = false; const r = await POST('/api/term', { op: 'close', tile: sel }); if (r.ok) { sel = ''; keep('cortex.cc.sel', ''); drawMain(); void load() } else say('Failed: ' + (r.j.error ?? '')); return }
      if (d.op === 'sleep' || d.op === 'wake') { const r = await POST('/api/term', { op: d.op, tile: sel }); say(r.ok ? (d.op === 'sleep' ? 'Put to sleep.' : 'Woken.') : 'Failed: ' + (r.j.error ?? '')); void load() }
    }
    const onSubmit = async (e: Event) => { e.preventDefault(); const f = e.target as HTMLFormElement
      if (f.classList.contains('tbn')) { await startNew(f); return }
      if (f.dataset.form === 'rename') { const name = String(new FormData(f).get('name') ?? '').trim(); if (!name) return; const r = await POST('/api/term', { op: 'rename', tile: sel, name }); if (r.ok) { panel = 'rename'; void drawPanel('rename'); await load(); say('Renamed.') } else say('Failed: ' + (r.j.error ?? '')); return }
      // one at a time: a second Enter while the first is on its way would send the same text twice
      const inp = f.querySelector<HTMLInputElement>('input:not([type])'), text = inp?.value.trim(); if (!inp || !text || sending) return; sending = true
      const r = await POST('/api/send', { tile: sel, text, interrupt: f.querySelector<HTMLInputElement>('[data-int]')?.checked }); sending = false
      if (r.ok) { if (inp.value.trim() === text) inp.value = ''; say('Sent.') } else say('Could not send: ' + (r.j.error ?? 'bridge error')) }
    const onInput = (e: Event) => { const t = e.target as HTMLInputElement; if (t.classList.contains('ccq')) { query = t.value.toLowerCase(); if (mode === 'full') return drawSide(); const pos = t.selectionStart; drawMap(); const q = el.querySelector<HTMLInputElement>('.ccq'); q?.focus(); q?.setSelectionRange(pos, pos) } }
    const onChange = (e: Event) => { const n = (e.target as HTMLSelectElement).name; if (n === 'folder' || n === 'agent') onPick(); else if (n === 'resume') onResume() }
    const tipFor = (n: N) => { if (n.kind === 'frame') { const f = frames.find((x) => x.id === n.id), k = tiles.filter((t) => t.frame === n.id); return `<b>${esc(f?.name ?? '')}</b><span>${k.length} sessions · click to show only this folder</span>` } const t = tiles.find((x) => x.tile === n.id); if (!t) return ''; const i = info(t); return `<b>${esc(t.name)}</b><span>${esc(t.state)} · ${esc(frameName(t.frame))} · ${esc(t.agent ?? t.kind)}${i?.since ? ' · up ' + ago(i.since < 1e11 ? i.since * 1000 : i.since) : ''}</span><em>Click to open its terminal</em>` }
    const onMove = (e: PointerEvent) => {
      if (mode !== 'map' || !svg) return
      if (drag) { const w = toWorld(e); drag.fx = w.x; drag.fy = w.y; moved = true; kick(0.3); return }
      if (pan) { view.x += e.clientX - pan.x; view.y += e.clientY - pan.y; pan = { x: e.clientX, y: e.clientY }; moved = true; paintMap(); return }
      const n = nodeOf(e.target); if (!n) { tip.hidden = true; return }
      tip.innerHTML = tipFor(n); tip.hidden = false; const r = root.getBoundingClientRect(), nb = gEl.get(n.id)!.getBoundingClientRect(); tip.style.left = Math.min(r.width - 300, Math.max(8, nb.left - r.left + nb.width / 2 - 140)) + 'px'; tip.style.top = Math.max(8, nb.top - r.top - tip.offsetHeight - 10) + 'px'
    }
    const onDown = (e: PointerEvent) => { if (mode !== 'map' || !svg || !(e.target as Element).closest('.ccsvg')) return; moved = false; const n = nodeOf(e.target); (svg as Element).setPointerCapture?.(e.pointerId); if (n) { drag = n; const w = toWorld(e); n.fx = w.x; n.fy = w.y; tip.hidden = true; kick(0.3) } else pan = { x: e.clientX, y: e.clientY } }
    const onUp = () => { if (drag) { const n = drag; n.fx = n.fy = undefined; drag = null; if (!moved) { if (n.kind === 'tile') open(n.id); else { folder = folder === n.id ? '' : n.id; drawMap() } } kick(0.15) } pan = null }
    const onWheel = (e: WheelEvent) => { if (mode !== 'map' || !svg || !(e.target as Element).closest('.ccsvg')) return; e.preventDefault(); const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, k = Math.min(3, Math.max(0.2, view.k * Math.exp(-e.deltaY * 0.0015))); view.x = mx - ((mx - view.x) / view.k) * k; view.y = my - ((my - view.y) / view.k) * k; view.k = k; paintMap() }
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement, typing = !!tg.matches?.('input,textarea,select')
      if (e.key === 'Escape' && tg.classList?.contains('ccq')) { tg.blur(); if (query) { query = ''; (tg as HTMLInputElement).value = ''; drawSide() } return }
      if (mode === 'full' && tg.classList?.contains('ccq') && (e.key === 'ArrowDown' || e.key === 'Enter')) { e.preventDefault(); const f = order()[0]; if (f) open(f.tile); if (e.key === 'ArrowDown') tg.blur(); return }
      if (e.key === 'Escape' && making && el.isConnected) { e.preventDefault(); making = false; drawBench(); return }
      if (e.key === 'Escape' && mode === 'map' && !typing) { mode = 'full'; drawBench(); return }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || !el.isConnected || el.offsetParent === null) return
      if (e.key === 'n') { e.preventDefault(); openNew(); return }
      if (mode === 'full' && (e.key === '[' || e.key === 'ArrowUp' || e.key === 'k')) { e.preventDefault(); step(-1) } else if (mode === 'full' && (e.key === ']' || e.key === 'ArrowDown' || e.key === 'j')) { e.preventDefault(); step(1) }
      else if (mode === 'map' && (e.key === 'Enter' || e.key === ' ')) { const n = nodeOf(tg); if (n?.kind === 'tile') { e.preventDefault(); open(n.id) } }
    }
    el.addEventListener('click', onClick); el.addEventListener('submit', onSubmit); el.addEventListener('input', onInput); el.addEventListener('change', onChange); addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); el.addEventListener('pointerdown', onDown); el.addEventListener('wheel', onWheel, { passive: false }); addEventListener('keydown', onKey, true)
    const ro = new ResizeObserver(() => { if (mode === 'full') fitTerm() }); ro.observe(el)
    const freeKeys = reserveKeys(['n', 'j', 'k'])
    drawBench(); void load(); timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 3000)
    return { unmount() { gone = true; clearInterval(timer); stopLive(); cancelAnimationFrame(raf); term?.dispose(); tip.remove(); removeEventListener('resize', onResize); removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('keydown', onKey, true); removeEventListener('cortex:terminal', onWant); freeKeys(); ro.disconnect(); clearInterval(chatTimer); el.remove() } }
  },
})
