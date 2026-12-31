import { esc } from '../dom'

/** Markdown as the agents write it: code blocks, headings, lists, tables, quotes, links. Everything is escaped first. */
const inline = (s: string) => { const code: string[] = []; return esc(s).replace(/`([^`\n]+)`/g, (_m, c: string) => { code.push(c); return `\u0001${code.length - 1}\u0001` }).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*\n]*)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>').replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>').replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:])/g, '$1<a href="$2" target="_blank" rel="noreferrer">$2</a>').replace(/\u0001(\d+)\u0001/g, (_m, i: string) => `<code>${code[Number(i)]}</code>`) }
export function md(src: string): string {
  const ls = src.replace(/\r/g, '').split('\n'), out: string[] = []; let i = 0, p: string[] = []
  const flush = () => { if (p.length) out.push(`<p>${p.map(inline).join('<br>')}</p>`); p = [] }
  while (i < ls.length) {
    const l = ls[i]!, f = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(l)
    if (f) { flush(); const b: string[] = []; i++; while (i < ls.length && !ls[i]!.trim().startsWith(f[1]!)) b.push(ls[i++]!); i++; out.push(`<div class="dkcode"><button type="button" data-copy title="Copy">${f[2] ? esc(f[2]) + ' · ' : ''}Copy</button><pre>${esc(b.join('\n'))}</pre></div>`); continue }
    const h = /^(#{1,5})\s+(.+)$/.exec(l); if (h) { flush(); out.push(`<h${Math.min(6, h[1]!.length + 2)}>${inline(h[2]!.replace(/\s#+$/, ''))}</h${Math.min(6, h[1]!.length + 2)}>`); i++; continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>'); i++; continue }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(ls[i + 1] ?? '')) { flush(); const cells = (x: string) => x.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim())); const hd = cells(l); i += 2; const rows: string[] = []; while (i < ls.length && /^\s*\|.*\|\s*$/.test(ls[i]!)) rows.push(`<tr>${cells(ls[i++]!).map((c) => `<td>${c}</td>`).join('')}</tr>`); out.push(`<div class="dktbl"><table><thead><tr>${hd.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`); continue }
    if (/^\s*>/.test(l)) { flush(); const b: string[] = []; while (i < ls.length && /^\s*>/.test(ls[i]!)) b.push(ls[i++]!.replace(/^\s*>\s?/, '')); out.push(`<blockquote>${b.map(inline).join('<br>')}</blockquote>`); continue }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(l)
    if (li) { flush(); const b: string[] = []; while (i < ls.length) { const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(ls[i]!); if (m) { const n = /\d/.test(m[2]!), box = /^\[( |x)\]\s+(.*)$/i.exec(m[3]!); b.push(`<div class="li" style="--d:${Math.min(5, Math.floor(m[1]!.length / 2))}"><em>${n ? esc(m[2]!) : box ? (box[1] === ' ' ? '☐' : '☑') : '•'}</em><span>${inline(box ? box[2]! : m[3]!)}</span></div>`); i++ } else if (/^\s{2,}\S/.test(ls[i]!) && !/^\s*(```|~~~)/.test(ls[i]!)) { b[b.length - 1] = b[b.length - 1]!.replace(/<\/span><\/div>$/, ' ' + inline(ls[i]!.trim()) + '</span></div>'); i++ } else break } out.push(b.join('')); continue }
    if (!l.trim()) flush(); else p.push(l); i++
  }
  flush(); return out.join('')
}
