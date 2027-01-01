import { esc, h } from '../dom'
import { li } from '../lucide'
import { patch } from '../patch'
import { get } from './line'
import { md } from './md'

interface Item { r: 'user' | 'ai' | 'tool'; t: string; at: number; name?: string; d?: string; out?: string; err?: boolean; done?: boolean; old?: string; neu?: string; todo?: { s: string; t: string }[] }
export interface Chat { stop(): void; focus(): void; /** Adds text to the message box. */ put(t: string): void }
const base = (p: string) => p.split('/').slice(-2).join('/')
const VERB: Record<string, [string, string]> = { Bash: ['Ran', 'term'], Read: ['Read', 'file'], Edit: ['Edited', 'edit'], Write: ['Wrote', 'edit'], MultiEdit: ['Edited', 'edit'], Grep: ['Searched', 'search'], Glob: ['Looked for', 'search'], WebFetch: ['Opened', 'globe'], WebSearch: ['Searched the web', 'globe'], Task: ['Started an agent', 'users'], Agent: ['Started an agent', 'users'], TodoWrite: ['Updated the plan', 'list'], Skill: ['Used a skill', 'sparkles'] }
const chunk = (s: string, c: string, sign: string) => s.split('\n').slice(0, 40).map((l) => `<span class="${c}">${sign} ${esc(l)}</span>`).join('')
const tool = (m: Item, i: number) => {
  const [v, ic] = VERB[m.name ?? ''] ?? [(m.name ?? '').replace(/^mcp__/, '').replace(/__/g, ' · '), 'zap'], file = /^(Read|Edit|Write|MultiEdit)$/.test(m.name ?? '')
  if (m.todo) return `<div class="dkplan">${m.todo.map((x) => `<div class="${esc(x.s)}">${li(x.s === 'completed' ? 'check-circle' : x.s === 'in_progress' ? 'dot' : 'circle', 13)}<span>${esc(x.t)}</span></div>`).join('')}</div>`
  return `<details class="dktool${m.err ? ' err' : ''}${m.done ? '' : ' run'}" data-i="${i}"><summary>${li(ic, 13)}<b>${esc(v)}</b><span>${esc(file ? base(m.t) : m.d || m.t.split('\n')[0]!)}</span>${m.err ? '<em>failed</em>' : m.done ? '' : '<em>running</em>'}</summary>${m.old !== undefined || m.neu !== undefined ? `<pre class="dkd">${m.old ? chunk(m.old, 'del', '-') : ''}${m.neu ? chunk(m.neu, 'add', '+') : ''}</pre>` : m.t && !file ? `<pre>${esc(m.t)}</pre>` : ''}${m.out ? `<pre class="o">${esc(m.out)}</pre>` : ''}</details>`
}
const SLASH: [string, string][] = [['/compact', 'Shorten the conversation to free up room'], ['/clear', 'Start over with an empty conversation'], ['/model', 'Choose the model'], ['/review', 'Review the current changes'], ['/usage', 'See your limits'], ['/resume', 'Go back to an earlier conversation'], ['/init', 'Write a CLAUDE.md for this project'], ['/mcp', 'See the connected tools']]
const nice = (m: string) => m.replace(/^claude-/, '').replace(/-(\d+)-(\d+).*$/, ' $1.$2').replace(/^\w/, (c) => c.toUpperCase())

/** The conversation of a session as messages, with a box to answer in. */
export function openChat(host: HTMLElement, id: string, o: { send(text: string, interrupt: boolean): Promise<string>; key(k: string): void; agent: string }): Chat {
  const root = h('div', 'dkc', `<div class="dkcl" tabindex="0" aria-label="Conversation"><p class="dkn">Reading the conversation…</p></div><form class="dkin"><div class="dksl" hidden></div><textarea rows="1" placeholder="Message this agent. Enter sends, Shift + Enter starts a new line, / lists commands" aria-label="Message"></textarea><div class="dkib"><button type="button" data-k="mode" title="Change how much it may do by itself (Shift + Tab)">${li('shield', 13)} Mode</button><button type="button" data-k="stop" title="Stop what it is doing (Esc)">${li('pause', 13)} Stop</button><label title="Stop its current work and read this now"><input type="checkbox"> Interrupt</label><small></small><button class="dkgo" type="submit">${li('send', 13)} Send</button></div></form>`)
  host.replaceChildren(root)
  const list = root.querySelector<HTMLElement>('.dkcl')!, box = root.querySelector('textarea')!, form = root.querySelector('form')!, sl = root.querySelector<HTMLElement>('.dksl')!, meta = root.querySelector('small')!; let at = 0, over = false, timer = 0, note = '', info = ''
  const say = () => { meta.textContent = note || info }
  const draw = async () => {
    const j = await get<{ items?: Item[]; note?: string; at?: number; unchanged?: boolean; model?: string; ctx?: number }>(`/chat?id=${encodeURIComponent(id)}&since=${at}`); if (over || j.unchanged) return
    if (j.error) { if (!at) list.innerHTML = `<p class="dkn">${esc(j.error)}</p>`; return }
    at = j.at ?? 0; const end = list.scrollHeight - list.scrollTop - list.clientHeight < 90, opened = new Set([...list.querySelectorAll<HTMLElement>('details[open]')].map((d) => d.dataset.i)), it = j.items ?? []
    // items are numbered from the end's own time, so an opened step stays open while new ones arrive
    patch(list, it.map((m) => (m.r === 'user' ? `<div class="dkm u"><div>${md(m.t)}</div></div>` : m.r === 'ai' ? `<div class="dkm a">${md(m.t)}</div>` : tool(m, m.at))).join('') || `<p class="dkn">${esc(j.note ?? 'Nothing has been said yet.')}</p>`)
    list.querySelectorAll<HTMLDetailsElement>('details').forEach((d) => { if (opened.has(d.dataset.i)) d.open = true }); if (end) list.scrollTop = list.scrollHeight
    info = [j.model ? nice(j.model) : '', j.ctx ? `${Math.round(j.ctx / 1000)}k tokens in use` : ''].filter(Boolean).join(' · '); say()
  }
  const grow = () => { box.style.height = 'auto'; box.style.height = Math.min(180, box.scrollHeight) + 'px'; const m = /^\/(\w*)$/.exec(box.value), hit = m && o.agent === 'claude' ? SLASH.filter(([c]) => c.startsWith('/' + m[1]!)) : []; sl.hidden = !hit.length; sl.innerHTML = hit.map(([c, d], i) => `<button type="button" data-c="${c}"${i ? '' : ' class="on"'}><b>${c}</b><span>${d}</span></button>`).join('') }
  const send = async () => { const v = box.value.trim(); if (!v) return; const cb = form.querySelector<HTMLInputElement>('input')!; note = 'Sending…'; say(); const e = await o.send(v, cb.checked); if (over) return; note = e || 'Sent'; say(); if (!e) { if (box.value.trim() === v) box.value = ''; cb.checked = false; grow(); list.scrollTop = list.scrollHeight; window.setTimeout(() => { note = ''; say() }, 2500) } }
  form.addEventListener('submit', (e) => { e.preventDefault(); void send() }); box.addEventListener('input', grow)
  box.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !sl.hidden) { e.preventDefault(); box.value = sl.querySelector<HTMLElement>('.on')?.dataset.c + ' '; grow() } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.metaKey) { e.preventDefault(); void send() } else if (e.key === 'Escape') { e.stopPropagation(); if (!sl.hidden) sl.hidden = true; else box.blur() } })
  root.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.c) { box.value = b.dataset.c + ' '; grow(); box.focus() } else if (b.dataset.k) o.key(b.dataset.k === 'stop' ? '\x1b' : '\x1b[Z'); else if ('copy' in b.dataset) { void navigator.clipboard.writeText(b.nextElementSibling?.textContent ?? ''); b.textContent = 'Copied' } })
  void draw().then(() => { list.scrollTop = list.scrollHeight }); timer = window.setInterval(() => { if (document.visibilityState === 'visible') void draw() }, 1200)
  return { stop() { over = true; clearInterval(timer); root.remove() }, focus: () => box.focus(), put(t) { box.value = (box.value.trim() ? box.value.trimEnd() + '\n\n' : '') + t; grow(); box.focus(); box.scrollTop = box.scrollHeight } }
}
