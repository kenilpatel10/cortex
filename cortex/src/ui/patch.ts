/**
 * Redraw without a blink. `el.innerHTML = html` throws every element away, so entrance animations replay, pictures decode again and scroll, focus and
 * typing are lost. `patch(el, html)` compares the new HTML with the HTML it drew last time and changes only what is different in the page.
 * It compares HTML with HTML, not with the page, so anything added while running (a class, a style, a filled-in card) stays until its own HTML changes.
 */
const drawn = new WeakMap<Element, { html: string; tree: DocumentFragment }>()
const str = (n: Node) => (n.nodeType === 1 ? (n as Element).outerHTML : n.nodeType + ':' + n.nodeValue)
const kind = (n: Node) => (n.nodeType === 1 ? n.nodeName + '.' + (((n as Element).getAttribute('class') ?? '').split(' ')[0] ?? '') : n.nodeName)

export function patch(el: Element, html: string): void {
  const was = drawn.get(el); if (was && was.html === html && el.firstChild) return fields(el, was.tree)
  const t = document.createElement('template'); if (el instanceof SVGElement) { t.innerHTML = `<svg>${html}</svg>`; const s = t.content.firstChild!; t.content.replaceChildren(...s.childNodes) } else t.innerHTML = html
  const tree = t.content.cloneNode(true) as DocumentFragment
  if (!was || !el.firstChild) el.replaceChildren(t.content); else kids(el, was.tree, t.content)
  drawn.set(el, { html, tree }); if (was) fields(el, tree)
}
/** Boxes the app fills itself must show what the app says (an "add" box is empty again after Enter), exactly as a full redraw did. */
function fields(el: Element, tree: DocumentFragment): void {
  const Q = 'input,textarea,select', L = el.querySelectorAll<HTMLInputElement>(Q), T = tree.querySelectorAll<HTMLInputElement>(Q); if (L.length !== T.length) return
  T.forEach((t, i) => {
    const x = L[i]!; if (x.nodeName !== t.nodeName) return
    if (t.type === 'checkbox' || t.type === 'radio') { const c = t.hasAttribute('checked'); if (x.checked !== c) x.checked = c }
    else if ((t.nodeName !== 'INPUT' || t.hasAttribute('value')) && x.value !== t.value) x.value = t.value
  })
}

function kids(live: Node, from: Node, to: Node): void {
  const L = [...live.childNodes], A = [...from.childNodes], B = [...to.childNodes]
  if (A.some((a, i) => L[i]?.nodeName !== a.nodeName)) { (live as Element).replaceChildren(...B); return } // something else changed this part: draw it fresh
  const sa = A.map(str), sb = B.map(str), pair = new Array<number>(B.length).fill(-1)
  let lo = 0, ea = A.length, eb = B.length
  while (lo < ea && lo < eb && sa[lo] === sb[lo]) { pair[lo] = lo; lo++ }
  while (ea > lo && eb > lo && sa[ea - 1] === sb[eb - 1]) pair[--eb] = --ea
  const n = ea - lo, m = eb - lo, same: [number, number][] = []
  if (n && m && n * m <= 160000) { // the longest run of untouched neighbours in the middle: they stay exactly where they are
    const w = m + 1, T = new Uint16Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i * w + j] = sa[lo + i] === sb[lo + j] ? T[(i + 1) * w + j + 1]! + 1 : Math.max(T[(i + 1) * w + j]!, T[i * w + j + 1]!)
    for (let i = 0, j = 0; i < n && j < m;) if (sa[lo + i] === sb[lo + j]) same.push([lo + i++, lo + j++]); else if (T[(i + 1) * w + j]! >= T[i * w + j + 1]!) i++; else j++
  }
  same.push([ea, eb]); let a0 = lo, b0 = lo
  for (const [a1, b1] of same) { // between them, the same kind of element in the same order is updated in place
    let a = a0; for (let b = b0; b < b1; b++) { let k = a; while (k < a1 && kind(A[k]!) !== kind(B[b]!)) k++; if (k < a1) { pair[b] = k; a = k + 1 } }
    if (b1 < eb) pair[b1] = a1; a0 = a1 + 1; b0 = b1 + 1
  }
  const kept = new Set(pair); let at: Node | null = L[A.length] ?? null
  A.forEach((_, i) => { if (!kept.has(i)) L[i]!.parentNode?.removeChild(L[i]!) })
  for (let b = B.length - 1; b >= 0; b--) { const i = pair[b]!; if (i < 0) { live.insertBefore(B[b]!, at); at = B[b]!; continue } const x = L[i]!; if (sa[i] !== sb[b]) one(x, A[i]!, B[b]!); at = x }
}

function one(x: Node, a: Node, b: Node): void {
  if (x.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) x.nodeValue = b.nodeValue; return }
  const el = x as HTMLElement, A = a as Element, B = b as Element
  for (const k of B.getAttributeNames()) { const v = B.getAttribute(k)!; if (A.getAttribute(k) === v) continue; el.setAttribute(k, v); if (k === 'value' && 'value' in el && el.nodeName !== 'LI') (el as HTMLInputElement).value = v; else if (k === 'checked') (el as HTMLInputElement).checked = true; else if (k === 'selected') (el as HTMLOptionElement).selected = true }
  for (const k of A.getAttributeNames()) if (!B.hasAttribute(k)) { el.removeAttribute(k); if (k === 'value' && el.nodeName === 'INPUT') (el as HTMLInputElement).value = ''; else if (k === 'checked') (el as HTMLInputElement).checked = false }
  if (A.innerHTML !== B.innerHTML) { kids(el, A, B); if (el.nodeName === 'TEXTAREA') (el as HTMLTextAreaElement).value = el.textContent ?? '' }
}
