import { EXTRA, extras, shownToo, spots, tools } from '../core/places'
import type { Settings } from '../core/store'
import { accentOf, baseOf, vars } from '../core/theme'
import { getView } from '../views/registry'
import { icon } from './dom'
import { li } from './lucide'

/** A small picture of Cortex, drawn from a set of settings: what is chosen now, or what a control would make of it. All sizes are in em, so it also works as a thumbnail. */
export function mock(s: Settings, work: boolean, ids: string[], o: { demo?: string; hi?: string } = {}): string {
  const top = s.top ?? 'hide', bars = s.bars ?? 'hover', topAway = top === 'hover' || (work && top !== 'show'), noBar = bars === 'off', sideAway = bars === 'hover' || (work && bars === 'hide'), side = s.side ?? 'right', lean = s.home === 'lean', hs = shownToo('handles', s), l = tools(s), sp = spots(ids, s)
  const plays = (d: string) => o.demo === d && (d === 'top' ? topAway : d === 'side' ? sideAway && !noBar : d === 'rail' ? work : d === 'panel' ? !topAway && s.hover !== 'off' : !work), cls = ['top', 'side', 'panel', 'rail', 'round'].filter(plays).map((d) => 'd-' + d)
  const ic = (id: string, svg: string) => `<i data-mk="${id}"${o.hi === id ? ' class="hi"' : ''}>${svg}</i>`, name = (id: string) => (id === 'brain' && lean ? 'grid' : getView(id)?.icon ?? 'grid')
  const icons = l.filter((t) => t.at === 'notch').map((t) => ic('tool:' + t.id, li(t.icon, 12))).join('') + (l.some((t) => t.at === 'more' && t.id !== 'brief') ? ic('more', li('grid', 12)) : '')
  const ring = [...sp.filter((x) => x.round).map((x) => icon(name(x.id))), ...EXTRA.filter(([id]) => extras(s).includes(id)).map((e) => li(e[2], 12))], n = ring.length
  return `<div class="mk ${work ? 'mk-work' : 'mk-home'} m-${s.anim} ${cls.join(' ')}" style="${Object.entries(vars(baseOf(s), accentOf(s))).map(([k, v]) => `${k}:${v}`).join(';')}">
    ${work ? `<div class="mkl"><u></u><u></u><u></u><u></u></div><div class="mkw"><div><u></u><u></u><u></u></div><div><u></u><u></u></div></div>` : `<div class="mkt"><u></u><u></u></div>${lean ? '<div class="mkq"><u></u><u></u><u></u><u></u></div>' : '<div class="mkb"></div>'}${shownToo('feed', s) ? `<div class="mkf${o.hi === 'feed' ? ' hi' : ''}"><u></u><u></u></div>` : ''}`}
    ${shownToo('sync', s) && !(work && top !== 'show') ? `<div class="mks${o.hi === 'sync' ? ' hi' : ''}"></div>` : ''}
    ${topAway && hs ? `<s class="t${o.hi === 'handles' ? ' hi' : ''}"></s>` : ''}${sideAway && !noBar && hs ? `<s class="${side}${o.hi === 'handles' ? ' hi' : ''}"></s>` : ''}
    ${icons ? `<div class="mkn${topAway ? ' away' : ''}">${shownToo('live', s) ? `<b${o.hi === 'live' ? ' class="hi"' : ''}></b>` : ''}${icons}</div>` : ''}${noBar ? '' : `<div class="mkd ${side}${sideAway ? ' away' : ''}">${sp.filter((x) => x.side).map((x) => ic('screen:' + x.id, icon(name(x.id)))).join('')}</div>`}
    ${cls.includes('d-panel') ? '<div class="mkp"><u></u><u></u><u></u></div>' : ''}${cls.includes('d-round') ? `<div class="mkr">${ring.map((g, i) => { const a = (i / n) * 2 * Math.PI; return `<i style="left:${(Math.sin(a) * 4.6).toFixed(2)}em;top:${(-Math.cos(a) * 4.6).toFixed(2)}em">${g}</i>` }).join('')}</div>` : ''}
    ${cls.length ? `<svg class="mkc ${side}" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L9.6 19z"/></svg>` : ''}</div>`
}
/** The home screen and a working screen, side by side: many choices differ between them. */
export const pair = (s: Settings, ids: string[], o: { demo?: string; hi?: string } = {}): string => `<figure>${mock(s, false, ids, o)}<figcaption>Home screen</figcaption></figure><figure>${mock(s, true, ids, o)}<figcaption>Terminals and Reviews</figcaption></figure>`
