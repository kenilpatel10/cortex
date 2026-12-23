import { esc } from '../ui/dom'
/** Your Claude plan limits, as Claude Code reports them to its status line: how much of the week and of the 5-hour window is used, and when each resets. */
interface Win { pct: number; resets: number }
export interface Account { at: number; where: string; h5: Win | null; d7: Win | null }
/** One entry per Claude account in use on this computer, most recent first. */
export interface Limits { ok: boolean; accounts?: Account[] }
let lim: Limits = { ok: false }; const ls = new Set<() => void>()
export const limits = () => lim
export const onLimits = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
export async function pullLimits() { try { const j = (await (await fetch('/api/limits', { cache: 'no-store' })).json()) as Limits; const ch = JSON.stringify(j) !== JSON.stringify(lim); lim = j; if (ch) ls.forEach((f) => f()) } catch { /* bridge offline */ } }
const span = (ms: number) => { const m = Math.max(0, Math.round(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m` }
const when = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
/** Steady use would be at `even` percent by now. Well above it, the window runs out before it resets. */
export function pace(w: Win, len: number, now = Date.now()) {
  const gone = Math.max(0.02, Math.min(1, 1 - (w.resets - now) / len)), even = gone * 100, end = w.pct / gone, runsOut = end > 100 && w.pct > 5 && gone > 0.05 ? now + ((100 - w.pct) / w.pct) * gone * len : 0
  return { even, end, runsOut, tone: w.pct >= 90 || (runsOut && w.pct >= 50) ? 'bad' : runsOut || w.pct >= 75 ? 'warn' : 'ok' }
}
const W7 = 7 * 864e5, W5 = 5 * 36e5
const row = (w: Win | null | undefined, name: string, len: number, big: boolean) => {
  if (!w) return `<div class="clr idle"><div class="clt"><b>${name}</b><span>not started</span></div><div class="clb"></div></div>`
  const p = pace(w, len); return `<div class="clr ${p.tone} ${big ? 'big' : ''}"><div class="clt"><b>${name}</b><strong>${Math.round(w.pct)}<i>%</i></strong></div><div class="clb" role="img" aria-label="${Math.round(w.pct)} percent of the ${name.toLowerCase()} used. Steady use would be at ${Math.round(p.even)} percent"><u style="--p:${Math.min(100, w.pct)}%"></u><em style="left:${p.even.toFixed(1)}%"></em></div><span class="cls">${p.runsOut ? `Runs out ${when(p.runsOut)} at this rate` : `${Math.round(100 - w.pct)}% left`} · resets ${when(w.resets)} (${span(w.resets - Date.now())})</span></div>`
}
const steady = '<span class="clk"><em></em>Where steady use would be now</span>'
export const limitsHtml = (): string => {
  const a = [...(lim.accounts ?? [])].sort((x, y) => (y.d7?.pct ?? 0) - (x.d7?.pct ?? 0)); if (!lim.ok || !a.length) return '<p class="hnil">Your limits appear here after the next reply in any Claude Code session.</p>'
  const many = a.length > 1
  return a.map((x, i) => `<div class="clacc ${i ? 'old' : ''}">${many ? `<span class="clw">Account ${i + 1}${x.where ? ` · ${esc(x.where.replace('motadata-itsm-', ''))}` : ''}${Date.now() - x.at > 6e5 ? `, ${span(Date.now() - x.at)} ago` : ''}</span>` : ''}${row(x.d7, 'Weekly limit', W7, true)}${many && !x.h5 ? '' : row(x.h5, '5-hour limit', W5, false)}</div>`).join('') + steady
}
/** The fullest week among the accounts, for the warning in the notch. */
export const weekMax = (): number => Math.max(0, ...(lim.accounts ?? []).map((x) => x.d7?.pct ?? 0))
/** For the main screens. */
export const limitsCard = (): string => `<button class="clcard" data-hubtab="claude" title="Open Claude usage">${limitsHtml()}</button>`
