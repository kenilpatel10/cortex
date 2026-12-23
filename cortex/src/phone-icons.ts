import { Search, Monitor, AlarmClock, ArrowUp, BellRing, Bot, Brain, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Gauge, History, RefreshCw, Users, Circle, CirclePlay, Droplet, GitPullRequest, Hand, Lightbulb, LoaderCircle, MessageCircle, Mic, Plus, Square, SquareCheck, StickyNote, Terminal, TriangleAlert, User, Wrench, X, Zap } from 'lucide'
import type { IconNode } from 'lucide'

/** The phone's icons: the same Lucide set as on the computer, only the few the phone uses. `pi('brain')` returns inline SVG in the text colour. */
const SET: Record<string, IconNode> = {
  brain: Brain, zap: Zap, term: Terminal, day: CalendarDays, user: User, check: Check, x: X, warn: TriangleAlert, dot: Circle, spin: LoaderCircle, pr: GitPullRequest, items: SquareCheck, ring: BellRing, msg: MessageCircle,
  bot: Bot, up: ArrowUp, back: ChevronLeft, plus: Plus, drop: Droplet, play: CirclePlay, hand: Hand, idea: Lightbulb, note: StickyNote, alarm: AlarmClock, tool: Wrench, mic: Mic, stop: Square, down: ChevronDown, users: Users, gauge: Gauge, again: RefreshCw, hist: History, screen: Monitor, find: Search, next: ChevronRight, out: ExternalLink,
}
export function pi(name: string, size = 18): string {
  const n = SET[name]; if (!n) return ''
  return `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${n.map(([tag, at]) => `<${tag} ${Object.entries(at).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('')}</svg>`
}
/** Fills every `<i data-i="name">` in the page with its icon. */
export const icons = (root: ParentNode = document) => root.querySelectorAll<HTMLElement>('[data-i]').forEach((e) => { e.innerHTML = pi(e.dataset.i!, Number(e.dataset.s) || 18) })
