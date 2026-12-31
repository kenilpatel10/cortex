/** What an agent last said, read from its screen: the words, without the frame, the prompt, the hints and the tool output around them. */
const NOISE = /^(?:[\s─━═│╭╮╰╯▔▁–—-]*$|[❯>›]|⏵|▸|►|\?|new task\?|jump to bottom|tip:|ctrl[+ ]|esc |bypass permissions|⎿|└|├|│|…|\d+ tokens|\(ctrl)/i, TOOL = /^(?:[A-Z]\w*(?: \w+)?\(|\$ )/
export function gist(screen: string, max = 170): string {
  const ls = screen.split('\n').map((x) => x.trim()); let best = ''
  for (let i = ls.length - 1; i >= 0 && !best; i--) {
    const m = /^(?:[●⏺•]|[※❋✻*✱]\s*recap:)\s*(.+)$/i.exec(ls[i]!); if (!m || TOOL.test(m[1]!) || /^[⎿└]/.test(ls[i + 1] ?? '') || /^(main|general-purpose)\b/.test(m[1]!)) continue
    const out = [m[1]!]; for (let j = i + 1; j < ls.length && out.join(' ').length < max; j++) { const l = ls[j]!; if (!l || NOISE.test(l) || /^[●⏺•※❋✻✢✳✶✽*]/.test(l)) break; out.push(l) } best = out.join(' ')
  }
  best = best.replace(/\s+/g, ' ').replace(/[*`]{1,2}/g, '').trim(); return best.length > max ? best.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : best
}
/** One line the session list already has, or nothing when it is only frame or hint. */
export const tidy = (line: string, name = ''): string => { const t = line.replace(/[─━═]{2,}/g, ' ').replace(/\s+/g, ' ').trim(); return !t || NOISE.test(t) || /^https?:\S+$/.test(t) || /^recaps in \/config/.test(t) || (name.length > 5 && t.startsWith(name.slice(0, 18))) ? '' : t }
/** What a working agent shows about itself: how long this has taken and how much it wrote, and the step it is on. */
export function doing(screen: string): { time: string; step: string } {
  const ls = screen.split('\n').map((x) => x.trim()); let time = '', step = ''
  for (let i = ls.length - 1; i >= 0 && !(time && step); i--) {
    const l = ls[i]!; if (!time) { const m = /^[^\w\s]\s*[A-Z][\w-]+(?: [\w-]+)*…\s*\((.+?)\)?$/.exec(l); if (m) time = m[1]!.split(' · ').filter((x) => /^(\d+[hms]\s*)+$|tokens/.test(x)).join(' · ').replace(/[↓↑]\s*/, '') } if (!step) { const m = /^[●⏺]\s*(.+)$/.exec(l); if (m) step = m[1]!.length > 130 ? m[1]!.slice(0, 129) + '…' : m[1]! }
  }
  return { time, step }
}
