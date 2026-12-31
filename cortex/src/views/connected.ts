import { pload } from '../ui/pload'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { register } from './registry'
import { openUrl } from '../core/actions'
import { loadConnect, loadRows } from '../core/connect'
import type { About, CConn, CList, Col, Row, Rows } from '../core/connect'

/** Connected: every list a connection file gives, drawn from what the file says about its columns. Nothing here knows GitHub or Keka by name. */
const KEY = 'cortex.cn.sel'
const time = (v: unknown) => { const t = typeof v === 'number' ? v : Date.parse(String(v)); return Number.isFinite(t) ? t : 0 }
const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : s < 86400 * 30 ? `${Math.round(s / 86400)} d ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) }
const safe = (u: unknown) => { const s = String(u ?? ''); return /^https?:\/\//i.test(s) ? s : '' }
const cell = (c: Col, r: Row) => {
  const v = r[c.k]; if (v === '' || v === undefined) return '<span class="cnnil">—</span>'
  if (c.type === 'link') { const u = safe(c.href ? r[c.href] : v); return u ? `<button class="cnlink" data-u="${esc(u)}">${esc(String(v))}</button>` : esc(String(v)) }
  if (c.type === 'ago') { const t = time(v); return t ? `<span title="${esc(new Date(t).toLocaleString())}">${ago(t)}</span>` : esc(String(v)) }
  if (c.type === 'date') { const t = time(v); return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : esc(String(v)) }
  if (c.type === 'badge') return `<em class="cnbadge">${esc(String(v))}</em>`
  return esc(String(v))
}
const tableHtml = (l: CList, rows: Row[]) => `<table class="cntab"><thead><tr>${l.columns.map((c) => `<th class="${c.type === 'number' ? 'num' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${l.columns.map((c, i) => `<td class="${c.type === 'number' ? 'num' : ''}${i === 0 ? ' first' : ''}">${cell(c, r)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
const cardsHtml = (l: CList, rows: Row[]) => `<div class="cncards">${rows.map((r) => `<article class="cncard"><b>${cell(l.columns[0]!, r)}</b><dl>${l.columns.slice(1).map((c) => `<div><dt>${esc(c.label)}</dt><dd>${cell(c, r)}</dd></div>`).join('')}</dl></article>`).join('')}</div>`

register({
  id: 'connected', name: 'Connected', icon: 'link', particleShape: 'board', minGPU: 0, supportsMobile: true, roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }) {
    const el = h('div', 'wkv cnv'); root.appendChild(el)
    el.innerHTML = `<div class="wktop"><h2>Connected</h2><p></p><span class="wksp"></span><button class="wkb" data-a="fresh">${li('refresh', 16)}Refresh</button><button class="wkb" data-a="setup">${li('plus', 16)}Add a connection</button></div><div class="cnbody"><nav class="cnnav" aria-label="Lists"></nav><section class="cnmain" aria-live="polite"></section></div>`
    const nav = el.querySelector<HTMLElement>('.cnnav')!, main = el.querySelector<HTMLElement>('.cnmain')!, sum = el.querySelector<HTMLElement>('.wktop p')!
    let about: About | null = null, sel = localStorage.getItem(KEY) ?? '', data: Rows | null = null, loading = false, find = '', gone = false, down = false
    const got = new Map<string, number>()
    const pick = (): [CConn, CList] | null => { if (!about) return null; for (const c of about.conns) for (const l of c.lists) if (`${c.id}/${l.id}` === sel) return [c, l]; return null }
    const usable = (c: CConn) => c.on && c.set

    const drawNav = () => {
      if (!about) { nav.innerHTML = ''; return }
      const live = about.conns.filter(usable)
      sum.textContent = live.length ? `${live.reduce((n, c) => n + c.lists.length, 0)} lists from ${live.length} of ${about.conns.length} connections` : ''
      nav.innerHTML = about.conns.map((c) => `<div class="cngrp${usable(c) ? '' : ' off'}"><header><i>${li(c.icon, 16)}</i><b>${esc(c.name)}</b>${c.own ? '<em class="cnown" title="A file of your own in ~/.cortex/connections">yours</em>' : ''}</header>`
        + (usable(c) ? c.lists.map((l) => { const k = `${c.id}/${l.id}`, n = got.get(k); return `<button class="cnitem" data-s="${k}" aria-current="${k === sel}"><span>${esc(l.title)}</span>${n === undefined ? '' : `<em>${n}</em>`}</button>` }).join('')
          : `<p>${c.on ? 'Not set up yet' : 'Switched off'}</p><button class="wkb sm" data-a="setup">${c.on ? 'Set up' : 'Open Settings'}</button>`) + '</div>').join('')
        + (about.skipped.length ? `<div class="cnskip">${li('alert', 14)}<span>${about.skipped.map((s) => `${esc(s.file)} was skipped: ${esc(s.why)}`).join('<br>')}</span></div>` : '')
        + `<p class="cnhelp">A connection is one file in <code>bridge/connections</code>. Your own go in <code>~/.cortex/connections</code>.</p>`
    }
    const drawMain = () => {
      const p = pick()
      if (!about) { main.innerHTML = down ? `<div class="cnmsg"><h3>Cortex cannot reach its helper program</h3><p>Close Cortex and open it again.</p><button class="wkb" data-a="fresh">Try again</button></div>` : pload('Reading what is connected…', 'lg', { fill: true }); return }
      if (!p) { main.innerHTML = `<div class="cnmsg"><h3>${about.conns.some(usable) ? 'Choose a list' : 'Nothing is connected here yet'}</h3><p>${about.conns.some(usable) ? 'Each connection on the left gives one or more lists.' : 'Connect a service in Settings and its lists appear here by themselves. No screen has to be built for it.'}</p>${about.conns.some(usable) ? '' : `<button class="wkb pri" data-a="setup">${li('plus', 16)}Open Settings</button>`}</div>`; return }
      const [c, l] = p, all = data?.rows ?? [], q = find.trim().toLowerCase(), rows = q ? all.filter((r) => l.columns.some((x) => String(r[x.k] ?? '').toLowerCase().includes(q))) : all
      const head = `<header class="cnhead"><div><h3>${esc(l.title)}</h3><p>${esc(c.name)}${data?.ok && data.at ? ` · read ${ago(data.at)}` : ''}${data?.ok ? ` · ${q ? `${rows.length} of ${all.length}` : all.length} ${all.length === 1 && !q ? 'row' : 'rows'}` : ''}</p></div>${data?.ok && all.length > 6 ? `<input class="cnfind" type="search" placeholder="Find in this list" aria-label="Find in this list" value="${esc(find)}">` : ''}</header>`
      const body = loading && !data ? pload('Reading…', 'md', { fill: true })
        : !data?.ok ? `<div class="cnmsg bad"><h3>${data?.off ? 'This connection is switched off' : data?.unset ? 'Not set up yet' : 'This list could not be read'}</h3><p>${esc(data?.error ?? '')}</p><div><button class="wkb" data-a="fresh">Try again</button><button class="wkb ghost" data-a="setup">Open Settings</button></div></div>`
          : !all.length ? `<p class="cnempty">${esc(l.empty)}</p>` : !rows.length ? `<p class="cnempty">Nothing in this list matches “${esc(find)}”</p>` : l.as === 'cards' ? cardsHtml(l, rows) : `<div class="cnscroll">${tableHtml(l, rows)}</div>`
      const had = main.querySelector<HTMLInputElement>('.cnfind'), at = document.activeElement === had ? had?.selectionStart ?? null : null
      main.innerHTML = head + body
      if (at !== null) { const f = main.querySelector<HTMLInputElement>('.cnfind'); f?.focus(); f?.setSelectionRange(at, at) }
    }
    const read = async (fresh = false) => {
      const p = pick(); if (!p) { data = null; drawMain(); return }
      const k = sel; loading = true; if (fresh) data = null; drawMain()
      const r = await loadRows(p[0].id, p[1].id, fresh); if (gone || k !== sel) return
      loading = false; data = r; if (r.ok) got.set(k, r.rows?.length ?? 0); drawNav(); drawMain()
    }
    const start = async (fresh = false) => {
      const a = await loadConnect(); if (gone) return
      about = a; down = !a
      if (a && !pick()) { const c = a.conns.find(usable); sel = c ? `${c.id}/${c.lists[0]!.id}` : '' }
      drawNav(); await read(fresh)
    }
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-s],[data-a],[data-u]'); if (!t) return
      if (t.dataset.u) return openUrl(t.dataset.u)
      if (t.dataset.s) { sel = t.dataset.s; localStorage.setItem(KEY, sel); data = null; find = ''; drawNav(); void read(); return }
      if (t.dataset.a === 'setup') return void dispatchEvent(new CustomEvent('cortex:setup', { detail: 'conn' }))
      if (t.dataset.a === 'fresh') return void start(true)
    })
    el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.classList.contains('cnfind')) { find = t.value; drawMain() } })
    el.addEventListener('keydown', (e) => { if (e.target instanceof HTMLInputElement) e.stopPropagation() })
    const changed = () => void start(true); addEventListener('cortex:setup-changed', changed)
    const tick = window.setInterval(() => { if (!document.hidden) void read() }, 120000)
    drawMain(); void start()
    return { unmount() { gone = true; clearInterval(tick); removeEventListener('cortex:setup-changed', changed); el.remove() } }
  },
})
