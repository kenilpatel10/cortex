import { aosSignIn } from '../core/aos'
import { ROUTES } from '../core/route'
import { boardAnswer, readBoardAsk } from '../core/boardask'
import { answer, findMember, type Answer, type Row } from '../core/intel'
import { drink, water } from '../core/water'
import { startScreen } from '../core/screen'
import { following, jobDo, jobs } from '../core/jobs'
import { media, startTimer, stopTimer, timer } from './hub'
import { openUrl } from '../core/actions'
import { chats, readMessage } from '../core/teams'
import { myItems } from '../core/triage'
import type { OrgSnapshot, PullRequest } from '../core/models'

/**
 * Ask commands: type "/" for a menu. Every command answers from your own data, instantly. /plan and /log go to My Day (they use the AI to read your sentence), and /log also sends the entry to Cadence.
 * A command returns an Answer (rendered like any other), or {ai} to hand a rewritten question to the AI, or {run} for a side effect on screen.
 */
export interface Command { name: string; args: string; desc: string; icon: string; needsArg?: boolean }
export const COMMANDS: Command[] = [
  { name: 'open', args: '#528 · name · ticket id', desc: 'Open a PR, person or ticket', icon: 'chevron', needsArg: true },
  { name: 'pr', args: 'blocked · ready · stale · ci · mine · <author>', desc: 'List pull requests', icon: 'pr' },
  { name: 'who', args: '<name> · free · online', desc: 'Status of a person, or who has room', icon: 'user' },
  { name: 'find', args: '<text>', desc: 'Search PRs, tickets and people', icon: 'search', needsArg: true },
  { name: 'go', args: 'home · office · terminals · people · day · team · triage · board', desc: 'Jump to a screen', icon: 'chevron', needsArg: true },
  { name: 'plan', args: '<what you will do>', desc: 'Add to your plan for today', icon: 'calendar' },
  { name: 'log', args: '<what you did, 2h>', desc: 'Record work you did (also sent to Cadence)', icon: 'mic' },
  { name: 'remind', args: 'in 30 minutes … · tomorrow at 10 …', desc: 'Set a reminder', icon: 'bell', needsArg: true },
  { name: 'note', args: '<text>', desc: 'Keep a note in your brief', icon: 'items', needsArg: true },
  { name: 'mode', args: 'reviews · triage · standup · focus', desc: 'Set up the screen for what you are doing', icon: 'sparkles', needsArg: true },
  { name: 'idea', args: '<text>', desc: 'Keep an idea', icon: 'idea', needsArg: true },
  { name: 'water', args: 'show', desc: 'Count a glass of water, or show the glass', icon: 'drop' },
  { name: 'timer', args: '25 · 10 tea · stop', desc: 'Start or stop a timer', icon: 'timer', needsArg: true },
  { name: 'chrome', args: 'github.com · how to…', desc: 'Open a site, or search the web', icon: 'globe', needsArg: true },
  { name: 'youtube', args: '<search>', desc: 'Search YouTube', icon: 'music', needsArg: true },
  { name: 'play', args: 'pause · next · back', desc: 'Control what is playing', icon: 'play' },
  { name: 'folder', args: 'frontend · chat-server', desc: 'Open a project folder', icon: 'folder', needsArg: true },
  { name: 'test', args: '<project>', desc: 'Run a project’s tests with Claude (you approve)', icon: 'test', needsArg: true },
  { name: 'status', args: '', desc: 'Health of this computer and connections', icon: 'activity' },
  { name: 'usage', args: '', desc: 'Your Claude usage', icon: 'gauge' },
  { name: 'suggest', args: '', desc: 'What you could automate', icon: 'idea' },
  { name: 'msg', args: 'krinal please check #730', desc: 'Write a Teams message (you press Send)', icon: 'send', needsArg: true },
  { name: 'do', args: 'scroll down · open Files · find …', desc: 'Do something on your screen, in any app', icon: 'zap', needsArg: true },
  { name: 'jobs', args: '', desc: 'What I can do by myself from one sentence', icon: 'activity' },
  { name: 'agentos', args: '8.7.10 arch review · mine running · sign in', desc: 'Tickets by their Agent OS stage', icon: 'activity' },
  { name: 'work', args: 'check ticket 51234 and fix it · list', desc: 'Branch, server and a Claude terminal, followed live', icon: 'term' },
  { name: 'teams', args: '', desc: 'Your Teams messages', icon: 'message' },
  { name: 'brief', args: '', desc: 'Open the morning brief', icon: 'sparkles' },
  { name: 'prefs', args: 'lean · 3d · full · reduced · off', desc: 'Change interface or motion', icon: 'settings' },
  { name: 'ask', args: '<question>', desc: 'Send a question straight to the AI', icon: 'message', needsArg: true },
  { name: 'clear', args: '', desc: 'Clear this conversation', icon: 'x' },
  { name: 'help', args: '', desc: 'What Ask can do', icon: 'help' },
]

export type Result = Answer | { ai: string } | { run: () => void; text: string } | { clear: true } | { wait: Promise<Answer>; text: string }

const VIEWS: Record<string, string> = { home: 'brain', brain: 'brain', office: 'office', terminals: 'terminals', term: 'terminals', people: 'people', cast: 'people', day: 'day', myday: 'day', team: 'teamday', teamday: 'teamday', triage: 'triage', tickets: 'triage', board: 'cockpit', prs: 'cockpit', cockpit: 'cockpit' }

/** Edit distance, for "did you mean". */
const dist = (a: string, b: string) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]); for (let j = 1; j <= b.length; j++) d[0]![j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length]![b.length]! }
export const closest = (w: string): Command | undefined => COMMANDS.map((c) => [c, c.name.startsWith(w) ? 0 : dist(w, c.name)] as const).sort((a, b) => a[1] - b[1]).find((x) => x[1] <= 2)?.[0]
export const matching = (partial: string): Command[] => { const p = partial.toLowerCase(); return COMMANDS.filter((c) => c.name.startsWith(p)).concat(p ? COMMANDS.filter((c) => !c.name.startsWith(p) && (c.name.includes(p) || c.desc.toLowerCase().includes(p))) : []) }

const nm = (o: OrgSnapshot, id: string) => o.members.find((m) => m.id === id)?.name ?? '?'
const prRow = (o: OrgSnapshot, p: PullRequest): Row => ({ kind: 'pr', id: p.id, title: `#${p.id} ${p.title}`, sub: `${nm(o, p.authorId)} · ${p.ageDays}d · ${p.status}${p.conflicts ? ` · ${p.conflicts} conflicts` : ''}${p.ci === 'fail' ? ' · CI failed' : ''}`, tone: p.status === 'blocked' ? 'bad' : p.status === 'healthy' ? 'ok' : p.ageDays >= 5 ? 'warn' : undefined })
const sec = (title: string, rows: Row[], empty: string, text: string): Answer => ({ kind: 'sections', text, sections: [{ id: 'a', title, rows, empty }] })

/** A Teams message card from "krinal please check 730", or null when no chat matches. */
export function messageCard(rest: string): Answer | null {
  const m = readMessage(rest); if (!m) return null; const t = m.text.replace(/^to\s+(?=\w)/i, 'Please ').replace(/^for\s+(?=\w)/i, 'Could you share ').replace(/^(?:if|whether)\s+(?=\w)/i, 'Can you tell me if ').replace(/^./, (c) => c.toUpperCase()).replace(/^((?:when|what|where|who|why|how|which|could|can|is|are|do|did|will)\b[^?]*?)[.\s]*$/i, '$1?')
  return { kind: 'tmsg', text: m.to.length > 1 ? 'Which one do you mean?' : `Message for ${m.to[0]!.name}. Nothing is sent until you press Send.`, to: m.to.map(({ id, name, direct }) => ({ id, name, direct })), message: t, sure: m.exact && m.to.length === 1 && m.to[0]!.direct }
}
export function runCommand(o: OrgSnapshot, name: string, arg: string): Result {
  const a = arg.trim(), low = a.toLowerCase()
  switch (name) {
    case 'help': return { kind: 'text', text: 'Type `/` to see commands. They answer instantly from your data:\n' + COMMANDS.filter((c) => c.name !== 'help').map((c) => `\`/${c.name}\`${c.args ? ' ' + c.args : ''} — ${c.desc}`).join('\n') + '\n\nAnything else, ask in plain words and the AI answers from your live data. It remembers this conversation, so you can follow up.' }
    case 'clear': return { clear: true }
    case 'do': return a ? { wait: startScreen(a).then((w) => ({ kind: 'text', text: w || 'Started. The brain sign at the top shows what I am doing, with Stop under it. If I need your OK, a bar asks at the bottom.' })), text: 'Starting…' } : { run: () => dispatchEvent(new CustomEvent('cortex:hub', { detail: 'screen' })), text: 'Opening Screen.' }
    case 'work': return { kind: 'job', text: following().length ? 'What I am following for you:' : 'Nothing is being followed. Say what to do, for example “check ticket 51234, bring up the server for its branch and fix the label”.', ids: jobs().map((j) => j.id) }
    case 'jobs': return { text: 'Reading what I can do.', wait: jobDo({ do: 'about' }).then((r): Answer => {
      const a = r as unknown as { ok: boolean; rules?: { kind: string; text: string }[]; kinds?: { name: string; does: string; wait: { typed: number } }[]; steps?: { kind: string; does: string; outside: string }[]; ways?: { name: string; for: string; skills: string[]; report: string }[] }
      if (!a.ok || !a.kinds) return { kind: 'text', text: 'I could not read the list. Restart Cortex and try again.' }
      return { kind: 'text', src: 'Read from the job files themselves', text: ['**What a sentence is taken as, first match wins**', ...ROUTES.map((r, i) => `${i + 1}. **${r.to}**: ${r.when}. Then: ${r.then}.`), '', '**Handled without AI**', 'A sentence that can only mean one thing. Anything else goes to the AI.', '', ...(a.rules ?? []).map((r: { kind: string; text: string }) => `- **${r.kind}**: ${r.text}`), '- **message**: text in quotes is sent exactly as written: tell jay "build is red".', '- **log**: one thing with its time: log 2h reviewed pr 722.', '', '**What one sentence can start**', ...a.kinds.map((k) => `- **${k.name}**: ${k.does} Starts by itself after ${k.wait.typed / 1000} s unless it reaches other people.`), '', '**The steps, and what each touches outside this computer**', ...(a.steps ?? []).map((s) => `- **${s.kind}**: ${s.does} Outside: ${s.outside}.`), '', '**How Claude works in a terminal**', ...(a.ways ?? []).map((w) => `- **${w.name}** (${w.for}): ${w.skills.length ? 'uses the skill ' + w.skills.join(' or ') + ' when it is installed' : 'no skill'}. ${w.report}`)].join('\n') }
    }) }
    case 'agentos': {
      if (/^(sign|log) ?in/.test(low)) return { text: 'Sign in to Agent OS in the window that opened. I wait here.', wait: aosSignIn().then((ok): Answer => ({ kind: 'text', text: ok ? 'You are signed in. Agent OS is live now.' : 'You are not signed in yet. Type `/agentos sign in` to open it again.' })) }
      return { text: 'Reading Agent OS…', wait: boardAnswer(readBoardAsk('list agent os items ' + a, o) ?? { want: [] }, o) }
    }
    case 'brief': return { run: () => dispatchEvent(new CustomEvent('cortex:brief')), text: 'Opening your brief.' }
    case 'ask': return a ? { ai: a } : { kind: 'text', text: 'Add your question, for example `/ask why is #528 stuck`.' }
    case 'msg': return a ? messageCard(a) ?? { kind: 'text', text: `I don't have a Teams chat that matches “${a.split(/\s+/)[0]}”. I know ${chats().length} chats; open that chat in Teams once so I can see it.` } : { kind: 'text', text: 'Say who and what, for example `/msg krinal please check #730`.' }
    case 'idea': return a ? { kind: 'remember', text: 'Idea kept. It is in your brief.', note: a, idea: true } : { kind: 'text', text: 'Add the idea, for example `/idea group the bell by PR`.' }
    case 'water': if (/^(show|remind|glass)/.test(low)) return { run: () => dispatchEvent(new CustomEvent('cortex:water')), text: 'Pouring a glass. Double-click it when you have finished.' }; return { run: () => drink(), text: `That makes ${water().n + 1} of ${water().goal} glasses today.` }
    case 'timer': {
      if (/^(stop|off|cancel)/.test(low)) { const t = timer(); stopTimer(); return { kind: 'text', text: t ? `Stopped “${t.label}”.` : 'No timer is running.' } }
      const m = /^(\d{1,3})\s*(?:m|min|mins|minutes?)?\b\s*(.*)$/i.exec(a), n = m ? +m[1]! : 0; return n >= 1 && n <= 600 ? { run: () => startTimer(n, m![2]!.trim() || (n >= 25 ? 'Focus' : 'Timer')), text: `Timer set for ${n} minute${n === 1 ? '' : 's'}. It counts down in the notch.` } : { kind: 'text', text: 'Say how many minutes, for example `/timer 25` or `/timer 10 tea`.' }
    }
    case 'chrome': { if (!a) return { kind: 'text', text: 'Say what to open, for example `/chrome github.com` or `/chrome vue 3 suspense`.' }; const site = /^(https?:\/\/\S+|[\w-]+(\.[\w-]+)+(\/\S*)?|localhost(:\d+)?(\/\S*)?)$/i.test(a), u = site ? (/^https?:/i.test(a) ? a : (/^localhost/i.test(a) ? 'http://' : 'https://') + a) : 'https://www.google.com/search?q=' + encodeURIComponent(a); return { run: () => openUrl(u), text: site ? `Opening ${a}.` : `Searching the web for “${a}”.` } }
    case 'youtube': return a ? { run: () => openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(a)), text: `Searching YouTube for “${a}”.` } : { kind: 'text', text: 'Say what to look for, for example `/youtube lofi`.' }
    case 'play': return { wait: media(/^next|skip/.test(low) ? 'Next' : /^(back|prev)/.test(low) ? 'Previous' : 'PlayPause', /^(pause|stop)/.test(low) ? 'pause' : /^(play|resume)/.test(low) ? 'play' : undefined).then((t): Answer => ({ kind: 'text', text: t })), text: 'One moment…' }
    case 'folder': return a ? { wait: fetch('/api/folder', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify({ repo: a }) }).then((r) => r.json()).then((r: { ok?: boolean; name?: string }): Answer => ({ kind: 'text', text: r.ok ? `Opened the ${r.name} folder.` : `I don't know a project called “${a}”. Type \`/status\` to see the names.` })).catch((): Answer => ({ kind: 'text', text: 'The bridge is not reachable.' })), text: 'Opening…' } : { kind: 'text', text: 'Say which project, for example `/folder frontend`.' }
    case 'test': return a ? { kind: 'text', text: 'This opens a new Claude terminal that runs the tests and reports what fails. It is told not to change files.', acts: [{ type: 'test', text: a }] } : { kind: 'text', text: 'Say which project, for example `/test frontend`.' }
    case 'status': return { text: 'Checking…', wait: fetch('/api/status').then((r) => r.json()).then((s: { disk: { free: number; total: number }; mem: { free: number; total: number }; load: number; cores: number; up: number; repos: string[] }): Answer => {
      const g = (n: number) => (n / 1e9).toFixed(0) + ' GB', bad = (o.sources ?? []).filter((x) => x.state !== 'ok')
      return { kind: 'text', src: 'Checked just now on this computer', text: `${s.disk.free / s.disk.total < 0.1 ? 'Disk space is low.' : s.load > s.cores ? 'The computer is busy.' : 'The computer looks healthy.'}\n## This computer\n- Disk: ${g(s.disk.free)} free of ${g(s.disk.total)}\n- Memory: ${g(s.mem.free)} available of ${g(s.mem.total)}\n- Processor: load ${s.load.toFixed(1)} on ${s.cores} cores\n- Running for: ${Math.floor(s.up / 86400)} days ${Math.floor((s.up % 86400) / 3600)} hours\n## Connections\n${(o.sources ?? []).filter((x) => x.state === 'ok').length} of ${(o.sources ?? []).length} are fine.\n${bad.map((x) => `- ${x.name.replace(/[():]/g, '')}: ${x.detail}`).join('\n')}\n## Projects\n${s.repos.join(', ')}` }
    }).catch((): Answer => ({ kind: 'text', text: 'The bridge is not reachable.' })) }
    case 'usage': case 'suggest': case 'teams': return { run: () => dispatchEvent(new CustomEvent('cortex:hub', { detail: { usage: 'claude', suggest: 'ideas', teams: 'teams' }[name] })), text: { usage: 'Opening your Claude usage.', suggest: 'Looking for work you repeat.', teams: 'Opening your Teams messages.' }[name]! }
    case 'note': return a ? answer(o, 'remember ' + a) : { kind: 'text', text: 'Add the note, for example `/note ask Viram about the release`.' }
    case 'remind': return answer(o, 'remind me ' + a.replace(/^me\s+/i, ''))
    case 'plan': case 'log': return { run: () => dispatchEvent(new CustomEvent('cortex:log', { detail: a ? { text: a, run: true, mode: name === 'plan' ? 'plan' : 'log' } : { mode: name === 'plan' ? 'plan' : 'log' } })), text: a ? (name === 'plan' ? 'Adding that to your plan…' : 'Recording that…') : name === 'plan' ? 'Opening the plan box.' : 'Opening the log box.' }
    case 'mode': {
      const go = (v: string) => dispatchEvent(new CustomEvent('cortex:view', { detail: v }))
      if (/^review/.test(low)) { const r = o.prs.filter((p) => !!p.needsMe && p.status !== 'healthy').sort((x, y) => y.ageDays - x.ageDays).map((p) => prRow(o, p)); go('cockpit'); return sec('Reviews waiting on you', r, 'Nothing waits on you.', `Reviews mode: ${r.length} waiting on you, oldest first. Board opened.`) }
      if (/^triage/.test(low)) return { run: () => go('triage'), text: 'Triage mode: opening the ticket inbox.' }
      if (/^(stand|brief|morning)/.test(low)) return { run: () => dispatchEvent(new CustomEvent('cortex:brief')), text: 'Standup mode: opening your brief.' }
      if (/^focus/.test(low)) return { run: () => { dispatchEvent(new CustomEvent('cortex:setpref', { detail: { key: 'anim', value: 'reduced' } })); go('day') }, text: 'Focus mode: calmer motion and your day plan.' }
      return { kind: 'text', text: 'Pick one: `/mode reviews`, `/mode triage`, `/mode standup`, `/mode focus`.' }
    }
    case 'go': {
      const v = VIEWS[low.replace(/\s+/g, '')]; if (!v) return { kind: 'text', text: `Which screen? ${[...new Set(Object.values(VIEWS))].map((x) => `\`${x}\``).join(', ')}. Short names work: home, office, terminals, people, day, team, triage, board.` }
      return { kind: 'go', text: `Opening ${low}.`, view: v }
    }
    case 'prefs': {
      const m: Record<string, ['home' | 'anim', string]> = { lean: ['home', 'lean'], '3d': ['home', '3d'], full: ['anim', 'full'], reduced: ['anim', 'reduced'], off: ['anim', 'off'] }, p = m[low]
      if (!a) return { run: () => dispatchEvent(new CustomEvent('cortex:prefs')), text: 'Opening preferences.' }
      if (/^(phone|pair)/.test(low)) return { run: () => dispatchEvent(new CustomEvent('cortex:pair')), text: 'Making a pairing code for your phone.' }
      return p ? { run: () => dispatchEvent(new CustomEvent('cortex:setpref', { detail: { key: p[0], value: p[1] } })), text: p[0] === 'home' ? `Switching the interface to ${p[1] === 'lean' ? 'Lean' : '3D'}.` : `Motion set to ${p[1]}.` } : { kind: 'text', text: 'Try `/prefs lean`, `/prefs 3d`, or motion: `/prefs full`, `/prefs reduced`, `/prefs off`.' }
    }
    case 'open': {
      if (!a) return { kind: 'text', text: 'Say what to open, for example `/open 528`, `/open Krinal` or a ticket number.' }
      const num = /^#?(\d{3,7})$/.exec(a)?.[1]
      if (num) { if (o.prs.some((p) => p.id === num)) return { kind: 'open', text: `Opening PR #${num}.`, target: { kind: 'pr', id: num } }; if (o.items.some((i) => i.id === num) || myItems().some((i) => i.id === num)) return { kind: 'open', text: `Opening ticket ${num}.`, target: { kind: 'item', id: num } }; return { kind: 'text', text: `I don't have a PR or ticket numbered ${num} in the synced data.` } }
      const m = findMember(o, a); return m ? { kind: 'open', text: `Opening ${m.name}.`, target: { kind: 'member', id: m.id } } : { kind: 'text', text: `I don't know "${a}". Try \`/find ${a}\`.` }
    }
    case 'pr': {
      const live = o.prs.filter((p) => p.status !== 'healthy'), by = (f: (p: PullRequest) => boolean) => o.prs.filter(f).sort((x, y) => y.ageDays - x.ageDays).map((p) => prRow(o, p))
      if (!low || low === 'open') { const r = by((p) => p.status !== 'healthy'); return sec('Open pull requests', r, 'None.', `${r.length} open (${live.filter((p) => p.status === 'blocked').length} blocked).`) }
      if (/^block/.test(low)) { const r = by((p) => p.status === 'blocked'); return sec('Blocked', r, 'No blocked PRs.', `${r.length} blocked.`) }
      if (/^(ready|approved|merge)/.test(low)) { const r = by((p) => p.status === 'healthy'); return sec('Ready to merge', r, 'None approved yet.', `${r.length} approved.`) }
      if (/^(stale|stuck|old)/.test(low)) { const r = by((p) => p.status !== 'healthy' && p.ageDays >= 5); return sec('Open 5+ days', r, 'None.', `${r.length} open five days or more.`) }
      if (/^(ci|fail)/.test(low)) { const r = by((p) => p.ci === 'fail'); return sec('Failing CI', r, 'CI is green.', `${r.length} with failing CI.`) }
      if (/^(mine|me|needs)/.test(low)) { const r = by((p) => !!p.needsMe && p.status !== 'healthy'); return sec('Needs you', r, 'Nothing waits on you.', `${r.length} waiting on you.`) }
      const m = findMember(o, a); if (m) { const r = by((p) => p.authorId === m.id && p.status !== 'healthy'); return sec(`${m.name}'s open PRs`, r, 'No open PRs.', `${r.length} open for ${m.name}.`) }
      const r = by((p) => (p.title + ' ' + p.id + ' ' + p.repo).toLowerCase().includes(low)); return sec(`PRs matching "${a}"`, r, 'No match.', `${r.length} match.`)
    }
    case 'who': {
      if (!a) return { kind: 'text', text: 'Say who: `/who Krinal`, `/who free` or `/who online`.' }
      if (/^(free|room|capacity)/.test(low)) {
        const r = o.members.filter((m) => m.presence !== 'leave').map((m) => ({ m, f: m.loadH / Math.max(1, m.capacityH) })).sort((x, y) => x.f - y.f), room = r.filter((x) => x.f < 0.5)
        return sec('Most room first', r.map(({ m, f }): Row => ({ kind: 'member', id: m.id, title: m.name, sub: `about ${Math.round(f * 100)}% loaded · ${o.prs.filter((p) => p.authorId === m.id && p.status !== 'healthy').length} open PRs`, tone: f < 0.5 ? 'ok' : f > 0.9 ? 'bad' : 'warn' })), 'Nobody.', `${room.length} of ${r.length} people look less than half loaded. This is estimated from PRs and reviews, not from their calendar.`)
      }
      if (/^(online|active|here)/.test(low)) return answer(o, 'who is online')
      const m = findMember(o, a); return m ? answer(o, 'status of ' + m.name) : { kind: 'text', text: `I don't know anyone called "${a}".` }
    }
    case 'find': {
      if (!a) return { kind: 'text', text: 'Say what to find, for example `/find storybook`.' }
      const mine = myItems().filter((i) => !o.items.some((x) => x.id === i.id) && (i.title + ' ' + i.id).toLowerCase().includes(low))
      const rows: Row[] = [
        ...o.members.filter((m) => m.name.toLowerCase().includes(low)).map((m): Row => ({ kind: 'member', id: m.id, title: m.name, sub: `${o.teams.find((t) => t.id === m.teamId)?.name ?? ''} · ${m.presence}` })),
        ...o.prs.filter((p) => (p.title + ' ' + p.id).toLowerCase().includes(low)).slice(0, 8).map((p) => prRow(o, p)),
        ...o.items.filter((i) => (i.title + ' ' + i.id).toLowerCase().includes(low)).slice(0, 8).map((i): Row => ({ kind: 'item', id: i.id, title: `${i.id} ${i.title}`, sub: `${i.kind} · ${i.state}${i.assigneeId ? ' · ' + nm(o, i.assigneeId) : ''}` })),
        ...mine.slice(0, 8).map((i): Row => ({ kind: 'item', id: i.id, title: `${i.id} ${i.title}`, sub: `${i.type} · ${i.state} · assigned to you` })),
      ]
      return sec(`Found "${a}"`, rows, 'Nothing matches.', rows.length ? `${rows.length} match${rows.length === 1 ? '' : 'es'}.` : `Nothing matches "${a}".`)
    }
  }
  const c = closest(name)
  return { kind: 'text', text: `I don't have \`/${name}\`.${c ? ` Did you mean \`/${c.name}\`?` : ''} Type \`/help\` for the list.` }
}
