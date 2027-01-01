import { Copy, NotebookPen, Users, Star, BellMinus, Radio, Droplet, Pause, SkipForward, SkipBack, Timer, Gauge, Lightbulb, Music, Folder, Globe, FlaskConical, Settings2, CircleHelp, Inbox, Sparkles, MessageCircle, SquarePen, ExternalLink, Undo2, CheckCheck, RefreshCw, MicOff, WandSparkles, Send, Save, Activity, AlarmClock, Bell, BellOff, BellRing, Brain, Building2, CalendarDays, Check, CircleCheck, CircleDot, CirclePlay, Circle, ClipboardList, Cloud, CloudCheck, CloudUpload, Eye, GitPullRequest, Kanban, LayoutGrid, Link, Mic, Moon, Network, Play, Plus, Search, SearchCheck, SquareCheck, Terminal, TriangleAlert, User, UserPlus, Vote, X, Zap, ChevronRight, FileCode2, GitMerge, ShieldCheck, ThumbsUp, ArrowUp, ArrowDown, Maximize2, MessagesSquare, Recycle, Clock3, Lock, Minimize2, GitCommitHorizontal, Layers, ChevronDown, ListFilter, Rows3 } from 'lucide'
import type { IconNode } from 'lucide'

/** One icon set for the whole app: Lucide (https://lucide.dev). `li('bell')` returns inline SVG that takes the text colour. */
const SET: Record<string, IconNode> = {
  copy: Copy, users: Users, star: Star, mute: BellMinus, live: Radio, drop: Droplet, pause: Pause, next: SkipForward, prev: SkipBack, timer: Timer, gauge: Gauge, idea: Lightbulb, music: Music, folder: Folder, globe: Globe, test: FlaskConical,
  inbox: Inbox, help: CircleHelp, settings: Settings2,
  brain: Brain, graph: Network, board: Kanban, grid: LayoutGrid, office: Building2, user: User, pr: GitPullRequest, items: SquareCheck, notes: NotebookPen, term: Terminal, link: Link, activity: Activity, search: Search,
  bell: Bell, 'bell-off': BellOff, 'bell-ring': BellRing, mic: Mic, zap: Zap, cloud: Cloud, 'cloud-ok': CloudCheck, 'cloud-up': CloudUpload, check: Check, x: X, plus: Plus, eye: Eye, 'user-plus': UserPlus, vote: Vote,
  sparkles: Sparkles, message: MessageCircle, edit: SquarePen, external: ExternalLink, undo: Undo2, 'check-all': CheckCheck, refresh: RefreshCw, 'mic-off': MicOff, wand: WandSparkles, send: Send, save: Save,
  alert: TriangleAlert, 'check-circle': CircleCheck, 'search-check': SearchCheck, list: ClipboardList, moon: Moon, calendar: CalendarDays, play: Play, 'play-circle': CirclePlay, clock: AlarmClock, dot: CircleDot, circle: Circle, chevron: ChevronRight,
  file: FileCode2, merge: GitMerge, shield: ShieldCheck, thumb: ThumbsUp, up: ArrowUp, down: ArrowDown, full: Maximize2, talk: MessagesSquare, reuse: Recycle, time: Clock3, lock: Lock, min: Minimize2, commit: GitCommitHorizontal, layers: Layers, caret: ChevronDown, filter: ListFilter, rows: Rows3,
}
const attr = (a: Record<string, string | number | undefined>) => Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}="${v}"`).join(" ")
export const li = (name: string, size = 16, cls = 'li'): string => {
  const node = SET[name]; if (!node) return ''
  return `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${node.map(([t, a]) => `<${t} ${attr(a)}/>`).join('')}</svg>`
}
export const hasIcon = (n: string) => n in SET
