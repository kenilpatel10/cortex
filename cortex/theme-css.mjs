/**
 * Themes. The styles were written with fixed colours; while they are built, every blue and every dark or grey tone in them is turned into one that follows the theme:
 *   strong blues  → the accent      (--th-ah: hue turn, --th-ac: strength)
 *   quiet tones   → the surfaces    (--th-sh: hue turn, --th-sc: strength, --th-sl: lightness of the dark ones)
 * The names start with --th- because the app has its own --sh (a shadow, and a height in the ask bar) and --ac (a team's colour): one name for two things leaves a colour empty, so see-through.
 * Green, amber, red and the colours of teams and robots mean something, so they stay as they are.
 */
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** sRGB 0-255 to OKLCH. */
export function oklch(R, G, B) {
  const r = lin(R / 255), g = lin(G / 255), b = lin(B / 255), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: L, c: Math.hypot(a, c), h: ((Math.atan2(c, a) * 180) / Math.PI + 360) % 360 }
}
const f = (n) => String(+n.toFixed(4))
/** One colour as it should be written, or null when it stays. `alpha` is the text of the see-through part, or ''. */
export function themed(R, G, B, alpha = '') {
  const { l, c, h } = oklch(R, G, B), cold = h > 225 && h < 290; if (c < 0.004 || !cold) return null
  const a = alpha ? ` / ${alpha}` : ''
  if (c >= 0.085 && l > 0.42) return `oklch(${f(l)} calc(${f(c)}*var(--th-ac,1)) calc(${f(h)} + var(--th-ah,0))${a})`
  return `oklch(${l < 0.4 ? `calc(${f(l)}*var(--th-sl,1))` : f(l)} calc(${f(c)}*var(--th-sc,1)) calc(${f(h)} + var(--th-sh,0))${a})`
}
export function themeCss(css) {
  // addresses (pictures inside the file) and registered start values must keep plain colours
  return css.split(/(url\((?:"[^"]*"|'[^']*'|[^)]*)\)|@property[^}]*\}|\/\*[\s\S]*?\*\/)/).map((part, i) => i % 2 ? part : part
    .replace(/(?<![\w&-])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])(?=[^{}]*[;}])/g, (all, x) => { const w = x.length < 6 ? [...x].map((q) => q + q).join('') : x, n = (k) => parseInt(w.slice(k, k + 2), 16); return themed(n(0), n(2), n(4), w.length === 8 ? f(n(6) / 255) : '') ?? all })
    .replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/g, (all, r, g, b, a) => themed(+r, +g, +b, a ?? '') ?? all)).join('')
}
export const themePlugin = () => ({
  name: 'cortex-themes', enforce: 'pre',
  transform(code, id) { const p = id.split('?')[0]; return p.endsWith('.css') && p.includes('/src/') ? { code: themeCss(code), map: null } : null },
  transformIndexHtml: { order: 'pre', handler: (html, c) => /(quick|capture)\.html$/.test(c.filename) ? html.replace(/(<style>)([\s\S]*?)(<\/style>)/g, (_, a, b, d) => a + themeCss(b) + d) : html },
})
