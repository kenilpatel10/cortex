/** Work-item text arrives as HTML from TFS. Only plain structure is kept: no scripts, styles, images or event handlers; links open in a new tab. */
const OK = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'UL', 'OL', 'LI', 'CODE', 'PRE', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'SPAN', 'DIV', 'A', 'HR', 'SUB', 'SUP'])
export function safeHtml(src: string): string {
  const doc = new DOMParser().parseFromString('<body>' + src + '</body>', 'text/html'), out = document.createElement('div')
  const walk = (from: Node, to: Node) => {
    from.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) { to.appendChild(document.createTextNode(n.textContent ?? '')); return }
      if (n.nodeType !== Node.ELEMENT_NODE) return
      const e = n as HTMLElement, tag = e.tagName
      if (tag === 'IMG') { const s = document.createElement('em'); s.className = 'img'; s.textContent = '[image attached in TFS]'; to.appendChild(s); return }
      if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'SVG'].includes(tag)) return
      if (!OK.has(tag)) { walk(e, to); return }
      const c = document.createElement(tag.toLowerCase())
      if (tag === 'A') { const href = e.getAttribute('href') ?? ''; if (/^https?:\/\//i.test(href)) { c.setAttribute('href', href); c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer') } }
      walk(e, c); to.appendChild(c)
    })
  }
  walk(doc.body, out); return out.innerHTML
}
