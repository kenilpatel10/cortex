import type { OrgSnapshot } from '../core/models'
import { myItems } from '../core/triage'
import { esc } from './dom'
import { li } from './lucide'

/**
 * Turns an AI answer (plain text with headings and bullets) into components: sections with a title and count, PR / ticket / person rows
 * filled from the live data (title, owner, state, age) that open the detail drawer, label:value lines, and tables.
 * The AI's own words stay as the note under each row. Everything is escaped; only known ids become buttons.
 */
type Inline = (raw: string) => string
const ICON: [RegExp, string][] = [[/remind/i, 'bell'], [/\bprs?\b|pull request|review/i, 'pr'], [/work item|ticket|tfs|bug/i, 'items'], [/team|people|person|who/i, 'user'], [/source|sync|connection/i, 'settings'], [/terminal|session|agent/i, 'activity'], [/day|plan|today|calendar/i, 'calendar']]
const iconFor = (t: string) => ICON.find(([rx]) => rx.test(t))?.[1] ?? 'sparkles'
/** Text inside a row button: no nested buttons, so entity links there stay plain. */
const plain = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>')
const TONE: Record<string, string> = { blocked: 'bad', healthy: 'ok', review: 'warn', waiting: 'warn' }

interface Block { title?: string; items: string[]; paras: string[]; table?: string[][] }

export function renderAI(raw: string, o: OrgSnapshot, inline: Inline): string {
  const nm = (id?: string) => o.members.find((m) => m.id === id)?.name ?? 'unassigned'
  const blocks: Block[] = [{ items: [], paras: [] }]; const cur = () => blocks[blocks.length - 1]!
  const open = (title: string) => blocks.push({ title: title.replace(/[:*#]+$/g, '').replace(/^\*+|\*+$/g, '').trim(), items: [], paras: [] })
  for (const line0 of raw.split('\n')) {
    const line = line0.trim(); if (!line) continue
    const hd = /^#{1,4}\s+(.+)$/.exec(line) ?? /^\*\*([^*]{2,40})\*\*:?$/.exec(line); if (hd) { open(hd[1]!); continue }
    if (/^\|.*\|$/.test(line)) { if (/^\|[\s:|-]+\|$/.test(line)) continue; (cur().table ??= []).push(line.slice(1, -1).split('|').map((c) => c.trim())); continue }
    const bl = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line)
    if (bl) { const t = bl[1]!; if (/^[^:]{2,40}:$/.test(t.replace(/\*\*/g, ''))) open(t); else cur().items.push(t); continue } // "- Reminders:" starts a section
    if (/^[^:]{2,40}:$/.test(line)) { open(line); continue }
    cur().paras.push(line)
  }
  const item = (t: string): string => {
    const clean = t.replace(/^\*\*(.+?)\*\*/, '$1')
    const num = /^(?:PR\s*)?#?(\d{3,7})\b[\s:,.\-–—]*/i.exec(clean)
    if (num) {
      const id = num[1]!, rest = clean.slice(num[0].length).trim(), pr = o.prs.find((p) => p.id === id), it = pr ? undefined : o.items.find((i) => i.id === id)
      if (pr) return `<li><button class="airow ${TONE[pr.status] ?? ''}" data-e="pr:${esc(id)}"><i></i><span class="t">#${esc(id)} ${esc(pr.title)}</span><small>${esc(nm(pr.authorId))} · ${esc(pr.status)} · ${pr.ageDays}d${pr.conflicts ? ` · ${pr.conflicts} conflict${pr.conflicts > 1 ? 's' : ''}` : ''}${pr.ci === 'fail' ? ' · CI failed' : ''}</small>${rest ? `<span class="note">${plain(rest)}</span>` : ''}</button></li>`
      const tk = pr || it ? undefined : myItems().find((i) => i.id === id)
      if (tk) return `<li><button class="airow" data-e="item:${esc(id)}"><i></i><span class="t">${esc(id)} ${esc(tk.title)}</span><small>${esc(tk.type)} · ${esc(tk.state)} · assigned to you</small>${rest ? `<span class="note">${plain(rest)}</span>` : ''}</button></li>`
      if (it) return `<li><button class="airow ${/^(closed|done|resolved|removed)/i.test(it.state) ? 'ok' : it.blocked ? 'bad' : ''}" data-e="item:${esc(id)}"><i></i><span class="t">${esc(id)} ${esc(it.title)}</span><small>${esc(it.kind)} · ${esc(it.state)} · ${esc(nm(it.assigneeId))}</small>${rest ? `<span class="note">${plain(rest)}</span>` : ''}</button></li>`
    }
    const who = [...o.members].sort((a, b) => b.name.length - a.name.length).find((m) => clean.toLowerCase().startsWith(m.name.toLowerCase()))
    if (who) { const rest = clean.slice(who.name.length).replace(/^[\s:,.\-–—]+/, ''), n = o.prs.filter((p) => p.authorId === who.id && p.status !== 'healthy').length
      return `<li><button class="airow person" data-e="member:${esc(who.id)}"><b class="av">${esc(who.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</b><span class="t">${esc(who.name)}</span><small>${esc(who.presence)} · ${n} open PR${n === 1 ? '' : 's'}</small>${rest ? `<span class="note">${plain(rest)}</span>` : ''}</button></li>` }
    const kv = /^([A-Z][\w '/&-]{1,26}):\s+(.+)$/.exec(clean)
    if (kv) return `<li class="aikv"><b>${esc(kv[1]!)}</b><span>${inline(kv[2]!)}</span></li>`
    return `<li class="aipt"><span>${inline(t)}</span></li>`
  }
  return blocks.filter((b) => b.title || b.items.length || b.paras.length || b.table).map((b) => {
    const tbl = b.table?.length ? `<div class="aitblw"><table class="aitbl"><thead><tr>${b.table[0]!.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${b.table.slice(1).map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''
    const body = `${b.paras.map((p) => `<p>${inline(p)}</p>`).join('')}${b.items.length ? `<ul class="ailist">${b.items.map(item).join('')}</ul>` : ''}${tbl}`
    return b.title ? `<section class="aisec"><h4>${li(iconFor(b.title), 14)}<span>${esc(b.title)}</span>${b.items.length ? `<em>${b.items.length}</em>` : ''}</h4>${body}</section>` : body
  }).join('')
}
