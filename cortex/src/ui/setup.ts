import { pload } from './pload'
import { store } from '../core/store'
import { pullAlerts, saveAlerts, type Alerts } from '../core/myteam'
import { esc as escText, h } from './dom'
import { li } from './lucide'
import { FIND, LIVE_TABS, PREF_TABS, alertsHere, prefBody, prefChange, prefClick, prefDrawn, prefPicture, prefSort, prefState, pullDesk } from './prefs'
import { patch } from './patch'
import { setModules } from '../core/triage'
import { postJson } from '../core/http'
import { onLine } from '../core/events'
import { phone, pullPhone, type Phone } from '../core/phone'

/** Setup: who you are, what Cortex is connected to, which parts are on, your project folders and who owns which area.
 *  Everything is kept on this computer by the bridge. A token typed here is sent once and never comes back: the page is only told that one is set. */
interface Field { k: string; label: string; ph: string; help: string; secret: boolean; check?: boolean; has?: boolean; value?: string }
interface Conn { icon?: string; id: string; name: string; what: string; note: string; sw: boolean; on: boolean; fields: Field[]; ok?: boolean; idle?: boolean; text?: string; open?: { label: string; url?: string; hint?: string } | null; capture?: boolean }
interface Area { who: string; area: string; words: string }
type Ai = { review: string; quick: string; names: string }
interface State { ai?: Ai; ok: boolean; fresh: boolean; done: boolean; profile: { name: string; org: string }; conns: Conn[]; repos: { path: string; ok: boolean }[]; areas: Area[]; notes?: string; folders?: { roots: { path: string; ok: boolean }[]; work: string; own: boolean; fixed: boolean }; tools?: { name: string; what: string; ok: boolean; text: string; optional?: boolean; fix?: string }[]; why?: string; restart?: boolean }

const esc = (s: unknown) => escText(String(s ?? ''))
/** Where a home folder is on this kind of computer, for the examples in the path boxes. */
const HOME_EG = /Win/.test(navigator.platform) ? 'C:\\Users\\you' : /Mac/.test(navigator.platform) ? '/Users/you' : '/home/you', SEP = HOME_EG.startsWith('/') ? '/' : '\\'
const call = async (b?: unknown, check = false): Promise<State | null> => { try { const r = await (b ? postJson('/api/setup' + (check ? '?check=1' : ''), b) : fetch('/api/setup' + (check ? '?check=1' : ''), { cache: 'no-store' })); return r.ok ? ((await r.json()) as State) : null } catch { return null } }
const ICON: Record<string, string> = { azure: 'pr', tfs: 'items', cadence: 'calendar', aos: 'board', keka: 'users', teams: 'message', deskdive: 'eye', phone: 'link' }
/** "asset, ci:0.7" to the words the suggestions use. */
const toModules = (l: Area[]) => l.map((a) => ({ owner: a.who, name: a.area || a.who, kw: a.words.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const m = /^(.*?):\s*(0?\.\d+|1)$/.exec(x); return m ? { w: m[1]!.trim().toLowerCase(), wt: Number(m[2]) } : { w: x.toLowerCase(), wt: 1 } }) }))

/** What /api/health says: is everything that has to run, running. */
type Health = { now: number; service: { pid: number; started: number; code: number; stale: boolean; node: string }; pages: number; screen: { engine: string; running: boolean; built: boolean; ready: string; why: string; shot: { at: number; ms: number; ok: boolean; why: string } | null }; voice: { ear: string; why: string; heard: string; mute: boolean; last: number } | null; busy: boolean; last: { at: number; task: string; phase: string; say: string; took: number } | null; ai: { ok: boolean; version?: string; why?: string } | null }
const ago = (t: number, now: number) => { const s = Math.max(0, Math.round((now - t) / 1000)); return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago` }
const EAR: Record<string, string> = { on: 'Listening', hear: 'Hearing you', text: 'Writing what it heard', off: 'Microphone is closed', load: 'Loading the speech engine' }

export function mountSetup(app: HTMLElement): void {
  const box = h('section', 'setov'); box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Settings'); box.tabIndex = -1; app.append(box)
  let st: State | null = null, tab = 'you', open = '', busy = '', note = '', bad = '', restart = false, checking = false, down = false, sure = '', areas: Area[] = [], dirtyAreas = false
  let hl: Health | null = null, hlBad = false, hlTimer = 0, connected = true // the health view: what the service said last, and whether this page's own event line is open
  // reviews that start by themselves: the rules as saved, what you changed and did not save yet, and what was learned from dropped findings
  type Rules = { on: boolean; type: string; backlog: boolean; recheck: boolean; mineOnly: boolean; from: number; until: number; weekdays: boolean; maxLines: number; skipBackports: boolean; perDay: number; learn: boolean; repos: string[] }
  type RR = { ok: boolean; why?: string; hub?: boolean; rules: Rules; today: number; repos?: string[]; drops: { rid: number; fid: string; pr: number; sev: string; title: string; file: string; why: string }[]; recent: { pr: number; title: string; mode: string; status: string; verdict: string; at: number }[] }
  let rr: RR | null = null, rrEdit: Rules | null = null, rrBusy = false, rrNote = '', rrAsked = false
  const rrDo = async (b: Record<string, unknown>) => { rrBusy = true; try { const j = await (await postJson('/api/pr', b)).json() as RR; if (j.ok) { rr = { ...rr, ...j }; if (b.do !== 'rules') { rrEdit = null; rrNote = 'Saved' } } else rrNote = j.why || 'That did not work.' } catch { rrNote = 'Cortex did not answer.' } rrBusy = false; if (!box.hidden && tab === 'ai') draw() }
  const rrView = (): string => {
    if (!rr) { if (!rrAsked) { rrAsked = true; void rrDo({ do: 'rules' }) } return rrNote ? `<h4 class="sh4">Automatic reviews</h4><p class="snote">${esc(rrNote)}</p>` : `<h4 class="sh4">Automatic reviews</h4>${pload('Reading the rules…', 'sm')}` }
    const r = rrEdit ?? rr.rules, tick = (k: keyof Rules, t: string, sub = '') => `<label class="sck"><input type="checkbox" data-rr="${k}"${r[k] ? ' checked' : ''}${rr!.hub ? ' disabled' : ''}><span>${t}${sub ? `<small>${sub}</small>` : ''}</span></label>`, hrs = (k: 'from' | 'until', lo: number, hi: number) => `<select data-rr="${k}">${Array.from({ length: hi - lo + 1 }, (_, i) => i + lo).map((n) => `<option value="${n}"${r[k] === n ? ' selected' : ''}>${String(n).padStart(2, '0')}:00</option>`).join('')}</select>`
    return `<h4 class="sh4">Automatic reviews</h4><p class="slead">Reviews that Cortex starts by itself, checked each time the pull requests are read. One at a time, inside the hours and the daily limit below. Nothing is ever posted to Azure by these: you still choose and press Post.</p>
      ${rr.hub ? '<p class="snote">A review hub is switched on, so automatic reviews are set on the hub\'s own Settings page. Switch the hub off in Connections to use these.</p>' : ''}
      ${tick('on', 'Review new pull requests', 'It starts as soon as this is on, one at a time, by the rules below. It uses your Claude plan')}
      <label class="sf"><span>Kind of review</span><select data-rr="type"><option value="quick"${r.type === 'quick' ? ' selected' : ''}>Quick: blockers and major problems only</option><option value="full"${r.type === 'full' ? ' selected' : ''}>Full review</option></select></label>
      ${tick('backlog', 'Include pull requests that are already open', 'Off: only those opened after you switch this on')}
      ${tick('recheck', 'Check again when the author pushes', 'Only while the last review still has open findings')}
      ${tick('mineOnly', 'Only pull requests where I am a reviewer')}
      <div class="srow rrh"><label class="sf"><span>From</span>${hrs('from', 0, 23)}</label><label class="sf"><span>Until</span>${hrs('until', 1, 24)}</label><label class="sf"><span>At most a day</span><input type="number" min="1" max="200" data-rr="perDay" value="${r.perDay}"></label><label class="sf"><span>Skip over (lines)</span><input type="number" min="0" max="100000" step="500" data-rr="maxLines" value="${r.maxLines}"></label></div>
      <small class="shelp">${rr.today} of ${r.perDay} started today. “Skip over” 0 means no limit; a size is known once Cortex has read the change.</small>
      ${tick('weekdays', 'Weekdays only')}${tick('skipBackports', 'Skip pull requests into a release branch', 'Those whose target starts with release/ or releases/')}
      ${rr.repos?.length ? `<label class="sf"><span>Only in these repositories</span><div class="rrrepos">${rr.repos.map((n) => `<label class="sck sm"><input type="checkbox" data-rrrepo="${esc(n)}"${r.repos.includes(n) ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div><small>None ticked means all of them.</small></label>` : ''}
${rrNote && rrNote !== 'Saved' ? `<p class="serr">${esc(rrNote)}</p>` : ''}
      ${rr.recent.length ? `<h4 class="sh4">Recent automatic reviews</h4><ul class="rrl">${rr.recent.map((x) => `<li><b>#${x.pr}</b><span>${esc(x.title)}</span><em>${esc(x.status === 'done' ? x.verdict || 'done' : x.status)} · ${esc(x.mode)}${x.at ? ' · ' + ago(x.at, Date.now()) : ''}</em></li>`).join('')}</ul>` : ''}
      <h4 class="sh4">Learned from dropped findings</h4><p class="slead">A finding you drop is told to the next reviews in that repository (the newest 30), so the same false alarm is not raised again. Give a reason when you drop to make it stick. Forget one you dropped by mistake.</p>
      ${tick('learn', 'Tell reviews about the findings I dropped')}
      ${rr.drops.length ? `<ul class="rrl">${rr.drops.map((x) => `<li><b class="sev ${esc(x.sev.toLowerCase())}">${esc(x.sev[0] + x.sev.slice(1).toLowerCase())}</b><span>${esc(x.title)}<small>#${x.pr} · ${esc(x.file)}${x.why ? ' · ' + esc(x.why) : ''}</small></span><button class="act" data-rrforget="${x.rid}:${esc(x.fid)}"${rrBusy ? ' disabled' : ''}>Forget</button></li>`).join('')}</ul>` : '<p class="sempty">Nothing dropped yet.</p>'}`
  }
  let capId = '', capMsg = '' // the connection being connected through the browser, and what to tell the user while we wait for its sign-in
  const TABS = [['start', 'Start here', 'wand'], ['look', 'Appearance', 'sparkles'], ['notch', 'Notch', 'min'], ['nav', 'Navigation', 'grid'], ['deck', 'Terminals', 'term'], ['desk', 'Desktop and voice', 'mic'], ['you', 'You', 'user'], ['conn', 'Connections', 'link'], ['repos', 'Projects', 'folder'], ['areas', 'Team areas', 'users'], ['ai', 'Reviews', 'search-check'], ['brain', 'Assistant', 'zap'], ['alerts', 'Alerts and my team', 'bell'], ['phone', 'Phone', 'link'], ['pc', 'This computer', 'gauge']] as const
  let ai: Ai | null = null // what you changed on the Reviews and voice tab and did not save yet
  // First run walks these steps in order, one at a time, with Back/Next; team areas are left for later. Once setup is finished the five tabs above are shown instead.
  /** The sections, by what they are about. */
  const GROUPS: [string, string[]][] = [['', ['start']], ['Look and feel', ['look', 'notch', 'nav', 'deck', 'desk']], ['Your work', ['you', 'conn', 'repos', 'areas']], ['Cortex', ['ai', 'brain', 'alerts']], ['Devices', ['phone', 'pc']]]
  let find = ''
  const WIZ = ['you', 'conn', 'repos', 'pc', 'finish'] as const
  const WIZ_META: Record<string, string> = { you: 'You', conn: 'Connect', repos: 'Projects', pc: 'This computer', finish: 'All set' }
  const REC = ['azure', 'cadence', 'aos'] // the connections a lead sets up first; everything else is offered as optional
  const wizard = () => !!st && !st.done
  const stepAt = () => Math.max(0, (WIZ as readonly string[]).indexOf(tab))

  /** For the first page: each section, what it is for, and how it stands now. A '!' first means it needs you. */
  const cards = (): [string, string, string, string, string][] => {
    const WHAT: Record<string, string> = { look: 'Theme, accent colour and motion', notch: 'The bar at the top: which tools, in which order', nav: 'Side bar, round menu, and your screens', deck: 'Workspace, Map and Overview: tabs, board, text size', desk: 'Ask from any app, wallpaper, talking', you: 'Your name and team', conn: 'Azure DevOps, tickets, Teams and the rest', repos: 'The folders of your code', areas: 'Who owns what, to suggest an owner for a ticket', ai: 'Which model reviews, and reviews that start by themselves', brain: 'Morning brief, and what it remembers', alerts: 'What may ring, and for whom', phone: 'Use Cortex from your phone', pc: 'Is everything running' }
    const now = (id: string): string => { const s = st; if (PREF_TABS.includes(id)) return prefState(id); if (!s) return ''
      if (id === 'you') return s.profile.name; if (id === 'conn') { const bad = s.conns.filter((c) => c.ok === false && !c.idle && (!c.sw || c.on) && c.fields.some((f) => f.has || f.value)).length; return checking ? 'Checking…' : bad ? `!${bad} need${bad === 1 ? 's' : ''} attention` : `${s.conns.filter((c) => c.ok).length} connected` }
      if (id === 'repos') { const bad = s.repos.filter((r) => !r.ok).length; return bad ? `!${bad} not found` : `${s.repos.length} ${s.repos.length === 1 ? 'folder' : 'folders'}` } if (id === 'areas') return s.areas.length ? `${s.areas.length} ${s.areas.length === 1 ? 'area' : 'areas'}` : 'Optional'; if (id === 'pc') { const n = (s.tools ?? []).filter((t) => !t.ok && !t.optional).length; return n ? `!${n} missing` : s.tools ? 'All there' : '' }
      return '' }
    return TABS.filter((t) => t[0] !== 'start').map(([id, n, ic]) => [id, ic, n, WHAT[id] ?? '', esc(now(id))])
  }
  // groups that are folded to one line until you open them
  const folds = new Set<string>()
  const fold = (id: string, name: string, sub: string, inner: string) => `<div class="fo${folds.has(id) ? ' open' : ''}"><button class="foh" data-fold="${id}" aria-expanded="${folds.has(id)}">${li('chevron', 15)}<b>${name}</b><small>${sub}</small></button>${folds.has(id) ? `<div class="fob">${inner}</div>` : ''}</div>`
  const pill = (c: Conn) => {
    if (c.sw && !c.on) return '<em class="sp soff">Off</em>'
    const need = c.fields.length > 0 && !c.fields.some((f) => f.has || f.value)
    if (c.ok === true) return '<em class="sp ok">Connected</em>'
    if (checking && c.ok === undefined) return '<em class="sp wait">Checking…</em>'
    if (need || c.idle) return `<em class="sp">${c.fields.length ? 'Not set up' : 'Not connected'}</em>`
    return c.ok === false ? '<em class="sp bad">Needs attention</em>' : '<em class="sp">Not checked</em>'
  }
  const connHtml = (c: Conn) => {
    const isOpen = open === c.id
    return `<div class="sc${isOpen ? ' open' : ''}${c.sw && !c.on ? ' scoff' : ''}" data-c="${c.id}">
      <button class="sch" data-open="${c.id}" aria-expanded="${isOpen}"><i>${li(ICON[c.id] ?? (c.icon || 'link'), 18)}</i><span><b>${esc(c.name)}</b><small>${esc(c.what)}</small></span>${pill(c)}<s>${li('chevron', 15)}</s></button>
      ${isOpen ? `<div class="scb">
        ${c.text && !(c.sw && !c.on) ? `<p class="sst ${c.ok ? 'ok' : c.idle ? 'idle' : 'bad'}">${li(c.ok ? 'check-circle' : 'alert', 14)}<span>${esc(c.text)}</span></p>` : ''}
        ${c.note ? `<p class="snote">${esc(c.note)}</p>` : ''}
        ${c.fields.map((f) => f.check ? `<label class="sf sfc"><span><input data-f="${f.k}" type="checkbox" ${f.value ? 'checked' : ''}> ${esc(f.label)}</span>${f.help ? `<small>${esc(f.help)}</small>` : ''}</label>` : `<label class="sf"><span>${esc(f.label)}</span><input data-f="${f.k}" type="${f.secret ? 'password' : 'text'}" autocomplete="off" spellcheck="false" placeholder="${esc(f.secret ? (f.has ? 'Saved. Type a new one to replace it' : 'Not set') : f.ph)}" value="${f.secret ? '' : esc(f.value)}">${f.help ? `<small>${esc(f.help)}</small>` : ''}</label>`).join('')}
        <div class="sa">
          ${c.capture ? `<button class="act brow" data-capture="${c.id}" ${capId === c.id ? 'disabled' : ''}>${li('external', 14)} ${capId === c.id ? 'Waiting for sign-in…' : 'Connect in Chrome'}</button>` : c.open && c.open.url ? `<button class="act brow" data-weburl="${esc(c.open.url)}">${li('external', 14)} ${esc(c.open.label)}</button>` : ''}
          ${c.fields.length ? `<button class="act pri" data-save="${c.id}" ${busy === c.id ? 'disabled' : ''}>${busy === c.id ? 'Saving…' : 'Save and check'}</button>` : `<button class="act" data-check>Check again</button>`}
          ${c.sw ? `<button class="act" data-sw="${c.id}">${c.on ? 'Turn off' : 'Turn on'}</button>` : ''}
          ${c.fields.some((f) => f.has || f.value) ? `<button class="act sdanger" data-forget="${c.id}">${sure === c.id ? 'Yes, remove what is saved' : 'Disconnect'}</button>` : ''}</div>
        ${c.open && !c.open.url && c.open.hint ? `<p class="shint">${li('external', 13)} ${esc(c.open.label)} — ${esc(c.open.hint)}</p>` : ''}
        ${capId === c.id ? `<p class="sst idle">${li('alert', 14)}<span>${esc(capMsg || 'Opening the browser…')}</span></p>` : ''}
        ${bad && busy === '' && open === c.id ? `<p class="serr">${esc(bad)}</p>` : ''}
      </div>` : ''}</div>`
  }
  const connGroup = (title: string, hint: string, list: Conn[]) => (list.length ? `<h4 class="sh4">${title}</h4><p class="ghint">${hint}</p><div class="scl">${list.map(connHtml).join('')}</div>` : '')
  const finishBody = () => {
    const cs = st!.conns, live = cs.filter((c) => c.ok === true)
    const off = cs.filter((c) => c.sw && !c.on), rest = cs.filter((c) => c.ok !== true && !(c.sw && !c.on))
    const need = (st!.tools ?? []).filter((t) => !t.optional && !t.ok), repos = st!.repos
    const line = (cls: string, icon: string, title: string, sub: string) => `<div class="wri ${cls}"><i>${li(icon, 15)}</i><span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></div>`
    return `<h3>You’re all set${st!.profile.name ? `, ${esc(st!.profile.name.trim().split(/\s+/)[0])}` : ''}</h3>
      <p class="slead">Here is what Cortex can reach on this computer. Change any of it later from the gear at the top right.</p>
      ${restart ? `<div class="wri warn"><i>${li('refresh', 15)}</i><span><b>A restart will finish applying some changes</b><small>The Agent OS address and your project folders are read when Cortex starts. Restart now, or finish and restart later from the gear.</small></span><button class="act" data-restart>${busy === 'restart' ? 'Restarting…' : 'Restart now'}</button></div>` : ''}
      <div class="wrev">
        <div class="wrg"><h4 class="sh4">Connected</h4>${live.length ? live.map((c) => line('ok', 'check-circle', c.name, c.text || '')).join('') : '<p class="sempty">Nothing is connected yet. That is fine — connect things when you need them.</p>'}</div>
        ${need.length ? `<div class="wrg"><h4 class="sh4">Needs attention on this computer</h4>${need.map((t) => line('bad', 'alert', t.name, t.fix || t.text)).join('')}</div>` : ''}
        ${rest.length || off.length ? `<div class="wrg"><h4 class="sh4">Not connected — add any time</h4>${[...rest, ...off].map((c) => line('', 'circle', c.name, c.sw && !c.on ? 'Switched off' : c.fields.length ? 'Not set up' : 'Not connected')).join('')}</div>` : ''}
        <div class="wrg"><h4 class="sh4">Projects</h4>${repos.length ? repos.map((r) => line(r.ok ? 'ok' : 'bad', r.ok ? 'folder' : 'alert', r.path, r.ok ? '' : 'Folder not found on this computer')).join('') : '<p class="sempty">No project folder added. Go Back to Projects to add one, so Works and Terminals have something to open.</p>'}</div>
      </div>${bad ? `<p class="serr">${esc(bad)}</p>` : ''}`
  }
  // ---- Assistant: what it tells you by itself, what it remembers about the team, and what you can say to it
  interface Brief { ok: boolean; brief: boolean; nudges: boolean; teams: 'important' | 'urgent' | 'off'; at: string; weekdays: boolean; last: string }
  let bf: Brief | null = null, memo: string[] | null = null, less: { said: string; meant: string }[] = [], asAsked = false, asNote = '', asBusy = false
  const asLoad = async () => { try { bf = (await (await fetch('/api/brief', { cache: 'no-store', headers: { 'x-lead-hub': '1' } })).json()) as Brief } catch { bf = null } try { const j = (await (await postJson('/api/jobs', { do: 'notes' })).json()) as { notes?: string[]; lessons?: typeof less }; memo = j.notes ?? []; less = j.lessons ?? [] } catch { memo = [] } if (!box.hidden && tab === 'brain') draw() }
  const bfSet = async (b: Record<string, unknown>) => { asBusy = true; asNote = ''; draw(); try { const j = (await (await postJson('/api/brief', b)).json()) as Brief & { why?: string; text?: string }; if (j.ok && 'brief' in j) bf = j; asNote = j.ok ? (b.now ? 'Sent. It is in your alerts, and on a connected phone.' : 'Saved') : (j.why ?? 'That did not work.') } catch { asNote = 'Cortex did not answer.' } asBusy = false; draw() }
  const asView = () => {
    if (!asAsked) { asAsked = true; void asLoad() }
    const SAY: [string, string[]][] = [['Tickets', ['create a bug: export button stays grey, assign it to Pankaj', 'which tickets of Viram are still open', 'move it to Active and set priority 2', 'move all my open bugs to 8.8.0', 'undo that']], ['Across things', ['create a bug for this, start a Claude terminal on it and tell Pankaj', 'what did the frontend terminal find on 26, and put that as a comment on the ticket', 'who has nothing planned today']], ['Teaching it', ['remember that VAPT bugs are always priority 1', 'remember that Pankaj owns the SLA module', 'forget the SLA rule']]]
    return `<h3>Assistant</h3><p class="slead">Ask Cortex in plain words, typed, spoken or from your phone. It thinks the request through, reads TFS, pull requests, your day and your terminals itself, and makes the ticket changes you ask for. “Undo that” puts the last change back.</p>
      <h4 class="phh">What it tells you by itself</h4>${bf ? `
      <label class="sck"><input type="checkbox" data-bf="brief" ${bf.brief ? 'checked' : ''}><span>Morning brief<small class="shelp">Once a day: reviews waiting on you, answers waiting for you, your pull requests that need you, your tickets, and who has nothing planned.</small></span></label>
      <div style="display:flex;gap:18px;align-items:flex-end;flex-wrap:wrap"><label class="sf"><span>At</span><input type="time" data-bfat value="${esc(bf.at)}"></label><label class="sck" style="margin:0 0 12px"><input type="checkbox" data-bf="weekdays" ${bf.weekdays ? 'checked' : ''}><span>Weekdays only</span></label></div>
      <label class="sck"><input type="checkbox" data-bf="nudges" ${bf.nudges ? 'checked' : ''}><span>Nudges<small class="shelp">An author pushed after you asked for changes. Someone answered you on a pull request. A new priority 1 ticket is yours.</small></span></label>
      <label class="sf" style="max-width:420px"><span>Teams messages</span><select data-bfteams><option value="important"${bf.teams === 'important' ? ' selected' : ''}>Tell me when one needs me or is urgent</option><option value="urgent"${bf.teams === 'urgent' ? ' selected' : ''}>Only when it is urgent</option><option value="off"${bf.teams === 'off' ? ' selected' : ''}>Never</option></select><small class="shelp">Each new message is judged first. A greeting, thanks, “ok” or small talk never alerts you. One that asks you something or needs work does, with what you can tell Cortex to do about it.</small></label>
      <div class="sa"><button class="act" data-bfnow ${asBusy ? 'disabled' : ''}>Send the brief now</button>${asNote ? `<span class="sok">${esc(asNote)}</span>` : ''}</div>` : pload('Reading the settings…', 'sm')}
      <h4 class="phh">What it remembers about your team</h4>${memo === null ? pload('Reading…', 'sm') : memo.length ? `<ul class="phones">${memo.map((m, i) => `<li><b style="font-weight:400">${esc(m)}</b><small><button class="mini" data-memo="${i}">Forget</button></small></li>`).join('')}</ul>` : '<p class="shelp">Nothing yet. Tell it a standing rule, like “remember that VAPT bugs are always priority 1”, and it uses that from then on.</p>'}
      <h4 class="phh">What it learned from mistakes</h4>${less.length ? `<ul class="phones">${less.map((m, i) => `<li><b style="font-weight:400">“${esc(m.said)}” means: ${esc(m.meant)}</b><small><button class="mini" data-less="${i}">Forget</button></small></li>`).join('')}</ul>` : '<p class="shelp">Nothing yet. When it gets you wrong, just say so, like “no, I meant the backend one”. It does that and keeps the lesson here.</p>'}
      <h4 class="phh">Things you can say</h4><div class="saylist">${SAY.map(([t, l]) => `<div><b>${t}</b>${l.map((x) => `<span>${esc(x)}</span>`).join('')}</div>`).join('')}</div>`
  }
  // ---- Alerts and my team: who your team is, which repositories' pull requests ring, and a switch for every kind of alert. Each change is saved at once
  let al: Alerts | null = null, alAsked = false, alNote = ''
  const alLoad = async () => { al = await pullAlerts(); if (!box.hidden && tab === 'alerts') draw() }
  const alSave = async (b: Parameters<typeof saveAlerts>[0]) => { if (!al) return; al = await saveAlerts(b, al); alNote = al.ok ? 'Saved' : (al.error ?? 'That did not save.'); draw() }
  const alView = () => {
    if (!alAsked) { alAsked = true; void alLoad() }
    if (!al) return `<h3>Alerts and my team</h3>${pload('Reading the settings…', 'sm')}`
    const a = al, groups = [...new Set(a.kinds.map((k) => k.group))], more = a.known.people.filter((p) => !a.team.some((t) => t.toLowerCase() === p.name.toLowerCase())), names = [...new Set([...more.map((p) => p.name), ...(store.get('org')?.members ?? []).map((m) => m.name)])].filter((n) => n !== a.me && !a.team.includes(n)).sort()
    const repos = [...a.known.repos, ...a.repos.filter((r) => !a.known.repos.some((k) => k.name === r)).map((name) => ({ name, n: 0 }))]
    const FYI = ['reviewer.added', 'lead.started', 'aos.stage', 'aos.done'], all = a.kinds.map((k) => k.id), same = (x: string[]) => all.filter((k) => a.off.includes(k)).sort().join() === all.filter((k) => x.includes(k)).sort().join(), lv = same([]) ? 'all' : same(FYI) ? 'need' : same(all) ? 'none' : ''
    return `<h3>Alerts and my team</h3><p class="slead">What may ring on this computer, at the notch and on your phone. Nothing is hidden by this: every screen still shows everything.</p>
      <h4 class="sh4">How much reaches you</h4><div class="lvs" role="radiogroup" aria-label="How much reaches you">${([['all', 'Everything', 'Also news: a review started, a task moved on'], ['need', 'What needs me', 'Only when you have to look, answer or decide'], ['none', 'Nothing', 'Silent. The bell still lists reminders']] as const).map(([v, n, t]) => `<button class="lv" role="radio" aria-checked="${lv === v}" data-allevel="${v}"><b>${n}</b><small>${t}</small></button>`).join('')}</div>${lv ? '' : '<p class="shelp">You chose the kinds yourself, further down.</p>'}
      <h4 class="phh">My team</h4><p class="shelp" style="margin:0 0 8px">These people come first on People, Team Day and the other screens, and Team Day gets a “My team” filter.</p>
      <div class="alchips">${a.team.length ? a.team.map((t) => `<span class="alchip">${esc(t)}<button data-alrm="${esc(t)}" aria-label="Remove ${esc(t)}">×</button></span>`).join('') : '<span class="shelp">Nobody yet.</span>'}</div>
      <div class="aladd"><input type="text" data-aladd list="al-people" placeholder="Add a person: type a name" autocomplete="off"><datalist id="al-people">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist><button class="act" data-aladdgo>Add</button></div>
      ${a.known.teams?.length ? `<p class="shelp" style="margin:10px 0 6px">Or add a whole Azure team. Press it again to take it off.</p><div class="alchips">${a.known.teams.map((t) => `<button class="alrepo" data-alteamadd="${esc(t.name)}" aria-pressed="${t.people.every((p) => a.team.includes(p))}" title="${esc(t.people.join(', '))}">${esc(t.name)}<small>${t.people.length}</small></button>`).join('')}</div>` : ''}
      <label class="sck"><input type="checkbox" data-alteam ${a.teamOnly ? 'checked' : ''} ${a.team.length ? '' : 'disabled'}><span>Alerts about people: only my team<small class="shelp">A pull request to review, a push after your review or a direct Teams message rings only when it is from someone on your team. Your own pull requests, your tickets and urgent Teams messages always ring.</small></span></label>
      <h4 class="phh">Pull request alerts</h4><p class="shelp" style="margin:0 0 8px">${a.repos.length ? `Only pull requests in ${a.repos.length === 1 ? 'this repository' : 'these ' + a.repos.length + ' repositories'} ring. The Reviews screen still lists all of them.` : 'Pull requests in every repository ring. Pick one or more to hear only about those.'}</p>
      <div class="alchips">${repos.length ? repos.map((r) => `<button class="alrepo" data-alrepo="${esc(r.name)}" aria-pressed="${a.repos.includes(r.name)}">${esc(r.name)}${r.n ? `<small>${r.n}</small>` : ''}</button>`).join('') : '<span class="shelp">No repository is known yet. Connect Azure DevOps first.</span>'}</div>
      <h4 class="sh4">Each kind of alert</h4>${groups.map((g) => { const l = a.kinds.filter((k) => k.group === g), n = l.filter((k) => !a.off.includes(k.id)).length; return fold('al' + g, esc(g), n === l.length ? 'all on' : n ? `${n} of ${l.length} on` : 'off', l.map((k) => `<label class="sck"><input type="checkbox" data-alkind="${esc(k.id)}" ${a.off.includes(k.id) ? '' : 'checked'}><span>${esc(k.name)}</span></label>`).join('')) }).join('')}
      ${alNote ? `<div class="sa"><span class="${al.ok ? 'sok' : 'serr'}">${esc(alNote)}</span></div>` : ''}`
  }
  const alAdd = () => { const i = box.querySelector<HTMLInputElement>('[data-aladd]'), v = i?.value.trim(); if (v && al && !al.team.some((t) => t.toLowerCase() === v.toLowerCase())) void alSave({ team: [...al.team, v] }) }
  box.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-alrm],[data-alrepo],[data-aladdgo],[data-allevel],[data-alteamadd]'); if (!b || !al) return
    if (b.dataset.alteamadd) { const p = al.known.teams?.find((t) => t.name === b.dataset.alteamadd)?.people ?? [], on = p.every((n) => al!.team.includes(n)); void alSave({ team: on ? al.team.filter((n) => !p.includes(n)) : [...new Set([...al.team, ...p])] }); return }
    if (b.dataset.allevel) { const ids = al.kinds.map((k) => k.id), keep = al.off.filter((x) => !ids.includes(x)); void alSave({ off: [...keep, ...(b.dataset.allevel === 'all' ? [] : b.dataset.allevel === 'none' ? ids : ids.filter((x) => ['reviewer.added', 'lead.started', 'aos.stage', 'aos.done'].includes(x)))] }); return }
    if (b.dataset.alrm !== undefined) void alSave({ team: al.team.filter((t) => t !== b.dataset.alrm) }); else if (b.dataset.alrepo !== undefined) { const r = b.dataset.alrepo; void alSave({ repos: al.repos.includes(r) ? al.repos.filter((x) => x !== r) : [...al.repos, r] }) } else alAdd()
  })
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target as HTMLElement).matches('[data-aladd]')) { e.preventDefault(); alAdd() } })
  box.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement; if (!al) return
    if (t.dataset.alteam !== undefined) void alSave({ teamOnly: t.checked }); else if (t.dataset.alkind) void alSave({ off: t.checked ? al.off.filter((x) => x !== t.dataset.alkind) : [...al.off, t.dataset.alkind] })
    // a name picked from the list is added at once
    else if (t.dataset.aladd !== undefined && al.known.people.some((p) => p.name === t.value.trim())) alAdd()
  })
  // ---- Phone: the steps to connect one, in order, each with its state. It asks the bridge while it is on screen.
  let ph: Phone | null = null, phBusy = '', phAsked = false
  const phPull = async () => { if (box.hidden || tab !== 'phone') return; const p = await pullPhone(); if (!p) return; const was = JSON.stringify([ph?.on, ph?.ts, ph?.away, ph?.phones.length, ph?.push, ph?.work, ph?.desk, ph?.error]); ph = p; if (!box.hidden && tab === 'phone' && was !== JSON.stringify([p.on, p.ts, p.away, p.phones.length, p.push, p.work, p.desk, p.error])) draw() }
  const phDo = async (b: Record<string, unknown>, k: string) => { phBusy = k; draw(); const p = await phone(b); if (p) ph = p; phBusy = ''; draw() }
  const cmd = (t: string) => `<span class="phcmd"><code>${esc(t)}</code><button class="mini" data-phcopy="${esc(t)}">Copy</button></span>`
  const phView = () => {
    if (!phAsked) { phAsked = true; void pullPhone().then((p) => { ph = p; draw() }) }
    const p = ph; if (!p) return `<h3>Phone</h3><p class="slead">Reading the phone link…</p>`
    const port = p.port ?? 4320, mac = /Mac/.test(navigator.platform), n = p.phones.length
    const step = (no: number, ok: boolean, title: string, bodyHtml: string) => `<li class="phs${ok ? ' ok' : ''}"><b>${ok ? li('check', 14) : no}</b><div><h4>${title}</h4>${bodyHtml}</div></li>`
    const ts = p.ts === 'on' ? `<p class="phok">${li('check', 14)}Ready. Secure address: <code>${esc(p.away ?? '')}</code></p><p class="shelp">It answers only devices signed in to your Tailscale account, on any network.</p>`
      : p.ts === 'off' ? `<p>Tailscale is on this computer. Two things are left:</p><ol class="phl"><li>In the Tailscale admin page, under DNS, switch on <b>MagicDNS</b> and <b>HTTPS Certificates</b>.</li><li>Run this once in a terminal:${cmd(`${mac ? '' : 'sudo '}tailscale serve --bg --https=8443 http://127.0.0.1:${port}`)}</li><li>On the phone, install the Tailscale app, sign in with the same account, and leave it switched on.</li></ol><p class="shelp">This page notices by itself when it is done.</p>`
        : `<p>The phone reaches this computer only through Tailscale: encrypted, and for your own devices. Nothing on the Wi-Fi or office network can.</p><ol class="phl"><li>Install Tailscale on this computer and sign in:${cmd(mac ? 'brew install --cask tailscale-app' : 'curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up')}${mac ? '<span class="shelp">Then open Tailscale, and in its Settings press “Install CLI”.</span>' : ''}</li><li>In the Tailscale admin page, under DNS, switch on <b>MagicDNS</b> and <b>HTTPS Certificates</b>.</li><li>Run this once in a terminal:${cmd(`${mac ? '' : 'sudo '}tailscale serve --bg --https=8443 http://127.0.0.1:${port}`)}</li><li>On the phone, install the Tailscale app, sign in with the same account, and leave it switched on.</li></ol>`
    return `<h3>Phone</h3><p class="slead">Cortex on your phone: ask it things, create and change tickets, steer jobs and Claude sessions, read pull requests, log your day. The phone talks only to this computer, which must be on with Cortex open.</p>${p.error ? `<p class="serr">${esc(p.error)}</p>` : ''}
      <ol class="phsteps">
      ${step(1, p.on, 'Switch the phone link on', p.on ? `<p class="phok">${li('check', 14)}On.</p><div class="sa"><button class="act" data-phs="off" ${phBusy ? 'disabled' : ''}>Switch off</button></div>` : `<p>Nothing can reach this computer from a phone until this is on.</p><div class="sa"><button class="act pri" data-phs="on" ${phBusy ? 'disabled' : ''}>${phBusy === 'on' ? 'Switching on…' : 'Switch on'}</button></div>`)}
      ${step(2, p.ts === 'on', 'Give the phone a secure address', ts)}
      ${step(3, n > 0, 'Pair the phone', `<ol class="phl"><li>Press <b>Pair a phone</b> here. It shows the address and a 6-digit code.</li><li>On the phone, open that address in Chrome (Safari on an iPhone), with Tailscale switched on.</li><li>Type the code. It works once, for 10 minutes.</li></ol><div class="sa"><button class="act pri" data-phs="pair" ${p.on && p.ts === 'on' ? '' : 'disabled'}>Pair a phone</button></div>${p.on && p.ts === 'on' ? '' : '<p class="shelp">Do steps 1 and 2 first.</p>'}`)}
      ${step(4, n > 0 && (p.push ?? 0) > 0, 'Finish on the phone', `<ol class="phl"><li><b>Keep it as an app:</b> Chrome menu, then “Add to Home screen”. On an iPhone: Share, then “Add to Home Screen”, and open it from that icon.</li><li><b>Notifications:</b> in Cortex on the phone open Me, switch notifications on, and tap Allow. ${n ? `<em>${p.push ?? 0} of ${n} connected ${n === 1 ? 'phone gets' : 'phones get'} them now.</em>` : ''}</li><li><b>Talking:</b> hold the orb and tap Allow for the microphone the first time.</li></ol>`)}
      </ol>
      <h4 class="phh">Connected phones</h4>${n ? `<ul class="phones">${p.phones.map((x) => `<li>${li('link', 14)}<b>${esc(x.name)}</b><small>${x.seen ? 'last seen ' + esc(new Date(x.seen).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) : ''} <button class="mini" data-phone="${esc(x.id)}" aria-label="Disconnect ${esc(x.name)}" ${phBusy ? 'disabled' : ''}>${sure === 'ph' + x.id ? 'Press again' : 'Disconnect'}</button></small></li>`).join('')}</ul><p class="shelp">A phone not used for 30 days is disconnected by itself.</p><div class="sa"><button class="act" data-phs="forget" ${phBusy ? 'disabled' : ''}>${sure === 'phforget' ? 'Press again to disconnect all' : 'Disconnect all phones'}</button></div>` : '<p class="shelp">None yet. Up to three stay connected; a fourth replaces the oldest.</p>'}
      <h4 class="phh">What a connected phone may do</h4>
      <p class="shelp">Always: water, notes, ideas and reminders.</p>
      <label class="sck"><input type="checkbox" data-phwork ${p.work ? 'checked' : ''} ${p.on ? '' : 'disabled'}><span>Let it work for you<small class="shelp">Ask Cortex, create and change tickets, steer jobs and Claude sessions, read pull requests, log time. Anything others would see (a Teams message, a post on a pull request) waits for a second press on the phone.</small></span></label>
      <label class="sck"><input type="checkbox" data-phdesk ${p.desk ? 'checked' : ''} ${p.on && p.work ? '' : 'disabled'}><span>Also let it use this computer’s screen<small class="shelp">Start, watch and stop a task on the screen from the phone. Passwords and codes stay refused; sending, deleting and paying wait for your answer.</small></span></label>`
  }
  const body = () => {
    if (find.trim() && !wizard()) { const w = find.toLowerCase().split(/\s+/).filter(Boolean), l = FIND.filter(([n, k]) => w.every((x) => (n + ' ' + k).toLowerCase().includes(x))), nm = (id: string) => TABS.find((t) => t[0] === id)?.[1] ?? ''; return `<h3>Search</h3><p class="slead">${l.length ? `${l.length} ${l.length === 1 ? 'place' : 'places'} for “${esc(find.trim())}”` : `Nothing is called “${esc(find.trim())}”.`}</p><div class="cfl">${l.map(([n, , t]) => `<button class="cfr cfgo" data-goto="${t}" data-to="${esc(n)}"><span><b>${esc(n)}</b><small>${esc(nm(t))}</small></span>${li('chevron', 15)}</button>`).join('')}</div>` }
    if (PREF_TABS.includes(tab) && !wizard()) return prefBody(tab, tab === 'start' ? cards() : []) + (tab === 'desk' && st ? `<label class="sf"><span>Names to get right when you speak</span><textarea data-ainames rows="6" spellcheck="false" placeholder="One per line, for example:&#10;ServiceNow&#10;CMDB">${esc((ai ?? st.ai)?.names ?? '')}</textarea><small>Products, projects and people. A word that sounds like one of these becomes it (“cmdv” becomes CMDB). Saved when you click outside the box.</small></label>` : '')
    if (!st) return `<div class="sload">${down ? `<p class="serr">Cortex cannot reach its helper program on this computer. Close Cortex and open it again.</p><button class="act" data-check>Try again</button>` : pload('Reading your setup…', 'lg', { fill: true })}</div>`
    if (tab === 'you') return `<h3>${st.done ? 'You' : 'Welcome to Cortex'}</h3><p class="slead">${st.done ? 'Cortex uses this when it writes for you and when it talks to you.' : 'Cortex shows your team’s pull requests, tickets, day plans and Claude terminals in one place. Follow the steps on the left — everything you enter stays on this computer.'}</p>
      <label class="sf"><span>Your name</span><input data-p="name" autocomplete="off" placeholder="As your team writes it, for example Asha Rao" value="${esc(st.profile.name)}"></label>
      <label class="sf"><span>Company or team</span><input data-p="org" autocomplete="off" placeholder="For example Acme Engineering" value="${esc(st.profile.org)}"></label>
      ${bad ? `<p class="serr">${esc(bad)}</p>` : ''}`
    if (tab === 'finish') return finishBody()
    if (tab === 'conn') {
      const live = st.conns.filter((c) => c.ok === true).length
      const lead = `<h3>${wizard() ? 'Connect what your team uses' : 'Connections'}</h3><p class="slead">Connect only what you use. A part that is off is never contacted. ${checking ? 'Checking each one now…' : `${live} of ${st.conns.length} connected.`}${wizard() ? ' You can skip anything here and add it later.' : ''}</p>`
      if (wizard()) { const rec = REC.flatMap((id) => st!.conns.filter((c) => c.id === id)), opt = st.conns.filter((c) => !REC.includes(c.id)); return `${lead}${connGroup('Recommended', 'The core of Cortex: pull requests and tickets from Azure DevOps, your day, the task board.', rec)}${connGroup('Optional', 'Handy extras — add them whenever you want.', opt)}` }
      return `${lead}<div class="scl">${st.conns.map(connHtml).join('')}</div><div class="sa"><button class="act" data-check ${checking ? 'disabled' : ''}>${li('refresh', 14)} ${checking ? 'Checking…' : 'Check all again'}</button></div>` }
    if (tab === 'repos') return `<h3>Projects</h3><p class="slead">The folders of the code you work on. Cortex reads their branches and commits, and opens Claude terminals in them. Nothing in them is changed by adding them here.</p>
      <div class="srl">${st.repos.length ? st.repos.map((r) => `<div class="sr${r.ok ? '' : ' bad'}"><i>${li('folder', 16)}</i><code>${esc(r.path)}</code>${r.ok ? '' : '<em class="sp bad">Folder not found</em>'}<button class="sx" data-rm="${esc(r.path)}" aria-label="Remove ${esc(r.path)}">${li('x', 14)}</button></div>`).join('') : '<p class="sempty">No folder added yet.</p>'}</div>
      <label class="sf"><span>Add a folder</span><div class="srow"><input data-newrepo autocomplete="off" spellcheck="false" placeholder="${HOME_EG}${SEP}projects${SEP}app"><button class="act pri" data-addrepo>${li('plus', 14)} Add</button></div><small>The full path, starting with /</small></label>
      <label class="sf"><span>What Cortex should know about your projects</span><div class="srow"><input data-notes autocomplete="off" maxlength="600" placeholder="For example: web is the Vue app, api is the Java backend" value="${esc(st.notes)}"><button class="act" data-savenotes>Save</button></div><small>Used when you ask for work in plain words, to pick the right project</small></label>
      ${st.folders ? `<h4 class="sh4">Where Cortex looks and works</h4><p class="slead">When you name a project that is not in the list above, Cortex looks for a folder of that name here. Every branch it works on gets its own folder in the work folder, so your own copies stay as they are.</p>
      <div class="srl">${st.folders.roots.map((r) => `<div class="sr${r.ok ? '' : ' bad'}"><i>${li('search', 16)}</i><code>${esc(r.path)}</code>${r.ok ? '' : '<em class="sp">Not on this computer</em>'}${st!.folders!.fixed ? '' : `<button class="sx" data-rmroot="${esc(r.path)}" aria-label="Remove ${esc(r.path)}">${li('x', 14)}</button>`}</div>`).join('')}</div>
      ${st.folders.fixed ? '<p class="snote">These are set by an environment variable (CORTEX_ROOTS, CORTEX_WORK) on this computer, so they cannot be changed here.</p>' : `<label class="sf"><span>Add a folder to look in</span><div class="srow"><input data-newroot autocomplete="off" spellcheck="false" placeholder="${HOME_EG}${SEP}projects"><button class="act" data-addroot>${li('plus', 14)} Add</button></div><small>The folder that holds your project folders</small></label>
      <label class="sf"><span>Work folder</span><div class="srow"><input data-work autocomplete="off" spellcheck="false" placeholder="${HOME_EG}${SEP}cortex-work" value="${esc(st.folders.work)}"><button class="act" data-savework>Save</button></div><small>Cortex makes it when it is first needed</small></label>`}` : ''}${bad ? `<p class="serr">${esc(bad)}</p>` : ''}`
    if (tab === 'areas') return `<h3>Team areas</h3><p class="slead">Who owns which part of the product. When a new ticket comes in, Cortex suggests the owner whose words appear in it, and shows that as the reason. Leave it empty and suggestions use code history and past tickets only. A word that should count less gets a number after it, like widget:0.6.</p>
      <div class="sal">${areas.length ? `<div class="sar head"><span>Person</span><span>Area</span><span>Words in a ticket, with commas</span><span></span></div>` : '<p class="sempty">No area added yet.</p>'}${areas.map((a, i) => `<div class="sar" data-i="${i}"><input data-a="who" aria-label="Person" placeholder="Name" value="${esc(a.who)}"><input data-a="area" aria-label="Area" placeholder="Reports" value="${esc(a.area)}"><input data-a="words" aria-label="Words" placeholder="report, dashboard, widget" value="${esc(a.words)}"><button class="sx" data-rma="${i}" aria-label="Remove this row">${li('x', 14)}</button></div>`).join('')}</div>
      <div class="sa"><button class="act" data-adda>${li('plus', 14)} Add an area</button><button class="act pri" data-savea ${dirtyAreas ? '' : 'disabled'}>${busy === 'areas' ? 'Saving…' : 'Save'}</button></div>${bad ? `<p class="serr">${esc(bad)}</p>` : ''}`
    if (tab === 'phone') return phView()
    if (tab === 'brain') return asView()
    if (tab === 'alerts') return alView() + alertsHere(fold)
    if (tab === 'ai') {
      const a = ai ?? st.ai ?? { review: 'opus', quick: 'sonnet', names: '' }, pick = (k: 'review' | 'quick') => `<select data-ai="${k}">${[['opus', 'Opus: the most careful, slower'], ['sonnet', 'Sonnet: fast, good for most changes'], ['haiku', 'Haiku: the fastest, for a first look']].map(([v, t]) => `<option value="${v}"${a[k] === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`
      return `<h3>Reviews</h3><p class="slead">How Cortex reviews pull requests. Claude does it on this computer, and nothing is posted until you choose what and press Post.</p>
        <label class="sf"><span>A full review is done by</span>${pick('review')}<small>Used for “Review this pull request” and for a recheck.</small></label>
        <label class="sf"><span>A quick review is done by</span>${pick('quick')}<small>Blockers and major problems only.</small></label>${rrView()}`
    }
    const tool = (n: string) => st!.tools?.find((t) => t.name === n), limits: string[] = []
    if (st.tools && tool('Hivemind') && !tool('Hivemind')!.ok) limits.push('Terminals and Works are hidden')
    if (st.tools && tool('Claude Code') && !tool('Claude Code')!.ok) limits.push('Ask cannot answer with AI')
    // one row of the health view: a name, what is true now in plain words, and a short state
    const row = (ok: boolean | null, name: string, text: string, pill: string, extra = '') => `<div class="sr${ok === false ? ' bad' : ''}"><i>${li(ok === false ? 'alert' : ok === null ? 'circle' : 'check-circle', 16)}</i><span class="st"><b>${esc(name)}</b><small>${esc(text)}</small></span>${extra}<em class="sp ${ok === false ? 'bad' : ok ? 'ok' : ''}">${esc(pill)}</em></div>`
    const health = () => {
      if (!hl) return hlBad ? row(false, 'Cortex service', 'The helper program on this computer does not answer. Close Cortex and open it again.', 'Not answering') : '<p class="sempty">Checking…</p>'
      const v = hl.service, sc = hl.screen, sh = sc.shot, vo = hl.voice, n = hl.now
      return [
        v.stale ? row(false, 'Cortex service', `It started ${ago(v.started, n)}, and its code was changed ${ago(v.code, n)}: it is still running the older code. Restart it to load the changes.`, 'Old code', `<button class="act" data-restart>${busy === 'restart' ? 'Restarting…' : 'Restart'}</button>`) : row(true, 'Cortex service', `Started ${ago(v.started, n)}, running the current code.`, 'Running'),
        row(connected && hl.pages > 0, 'Live updates to this window', connected ? `Connected. ${hl.pages === 1 ? 'This is the only window' : hl.pages + ' windows are'} listening.` : 'This window lost its line to the service, so it does not hear about changes, and the microphone will not open. Close Cortex and open it again.', connected ? 'Connected' : 'Lost'),
        row(sc.ready === 'ok' ? true : sc.ready === 'off' ? null : false, 'Seeing and working the screen', sc.ready === 'ok' ? `${sc.engine}.${sh ? sh.ok ? ` The last picture of the screen took ${sh.ms < 1000 ? sh.ms + ' ms' : (sh.ms / 1000).toFixed(1) + ' s'}, ${ago(sh.at, n)}.` : ` The last picture failed ${ago(sh.at, n)}: ${sh.why}` : ' No picture taken since the service started.'}` : sc.why || 'Screen control is switched off.', sc.ready === 'ok' ? sh && !sh.ok ? 'Picture failed' : sh && sh.ms > 1500 ? 'Slow' : 'Ready' : sc.ready === 'off' ? 'Off' : 'Needs attention'),
        row(vo ? vo.ear !== 'off' || vo.mute : null, 'Voice control', vo ? `${vo.mute ? 'Paused by you' : EAR[vo.ear] || vo.ear}${vo.ear === 'off' && vo.why ? ': ' + vo.why : ''}.${vo.heard ? ` Last heard: “${vo.heard.slice(0, 80)}”.` : ''}` : 'Live control is off. Turn it on from the screen button to speak to Cortex.', vo ? vo.mute ? 'Paused' : vo.ear === 'off' ? 'Mic closed' : 'On' : 'Off'),
        row(hl.ai ? hl.ai.ok : null, 'Claude on this computer', hl.ai ? hl.ai.ok ? `Claude Code ${hl.ai.version || ''} answers.` : hl.ai.why || 'It did not answer.' : 'Not checked yet.', hl.ai ? hl.ai.ok ? 'Ready' : 'Missing' : '…'),
        hl.last ? row(/^(done|idle)$/.test(hl.last.phase) ? true : hl.last.phase === 'failed' ? false : null, 'Last request on the screen', `“${hl.last.task}” ${ago(hl.last.at, n)}: ${hl.last.phase}${hl.last.took ? ` in ${(hl.last.took / 1000).toFixed(1)} s` : ''}.`, hl.busy ? 'Working now' : hl.last.phase) : '',
      ].join('')
    }
    return `<h3>This computer</h3><h4 class="sh4">Is everything running</h4><p class="slead">What Cortex needs to be running right now, checked every few seconds while this is open.</p><div class="srl" data-health>${health()}</div>
      <h4 class="sh4">Programs</h4><p class="slead">The programs Cortex uses here. One that is missing only switches off the part that needs it.</p>
      ${limits.length ? `<p class="snote">${li('alert', 14)} Without them on this computer: ${esc(limits.join('; '))}. Everything else — pull requests and reviews, tickets, the team, your day — works as usual.</p>` : ''}
      <div class="srl">${st.tools ? st.tools.map((t) => `<div class="sr${t.ok || t.optional ? '' : ' bad'}"><i>${li(t.ok ? 'check-circle' : t.optional ? 'circle' : 'alert', 16)}</i><span class="st"><b>${esc(t.name)}${t.optional && !t.ok ? ' <u class="sopt">optional</u>' : ''}</b><small>${esc(t.fix || t.what)}</small></span><em class="sp ${t.ok ? 'ok' : t.optional ? '' : 'bad'}">${esc(t.text)}</em></div>`).join('') : '<p class="sempty">Checking…</p>'}</div>`
  }
  // What you typed and did not save yet, by the place of its box. Setup is drawn again on its own (a check that came back, a browser sign-in that moved on),
  // and without this every such moment would empty the box you are typing in.
  const typed = new Map<string, string>()
  const selOf = (t: HTMLElement): string => { const d = t.dataset, c = t.closest<HTMLElement>('[data-c]')?.dataset.c; return d.f && c ? `[data-c="${c}"] [data-f="${d.f}"]` : d.p ? `[data-p="${d.p}"]` : d.newrepo !== undefined ? '[data-newrepo]' : d.newroot !== undefined ? '[data-newroot]' : d.work !== undefined ? '[data-work]' : d.notes !== undefined ? '[data-notes]' : d.find !== undefined ? '[data-find]' : '' }
  const draw = (fresh = false) => {
    const act = document.activeElement as HTMLInputElement | null, at = act && box.contains(act) && act.tagName === 'INPUT' ? selOf(act) : '', caret = at ? [act!.selectionStart, act!.selectionEnd] as const : null
    const i = stepAt(), last = i === WIZ.length - 1
    const nav = wizard()
      ? WIZ.map((id, n) => `<button role="tab" aria-selected="${tab === id}" data-tab="${id}" class="wstep${n < i ? ' wdone' : ''}${tab === id ? ' won' : ''}"><b>${n < i ? li('check', 13) : n + 1}</b><span>${WIZ_META[id]}</span></button>`).join('')
      : GROUPS.map(([g, ids]) => (g ? `<h5>${g}</h5>` : '') + TABS.filter((t) => ids.includes(t[0])).map(([id, name, ic]) => `<button role="tab" aria-selected="${tab === id && !find.trim()}" data-tab="${id}">${li(ic, 16)}<span>${name}</span>${id === 'conn' && st?.conns.some((c) => c.ok === false && !c.idle && (!c.sw || c.on) && c.fields.some((f) => f.has || f.value)) ? '<u></u>' : ''}</button>`).join('')).join('')
    // In the wizard Back/Next stay put even when a restart is pending — the restart is offered on the last step instead, so a mid-setup change never traps the user.
    const foot = wizard()
      ? `<span class="sok">${note ? li('check', 14) + esc(note) : `Step ${i + 1} of ${WIZ.length} · kept on this computer only.`}</span>${i > 0 ? `<button class="act" data-back>Back</button>` : ''}${last ? `<button class="act pri" data-done>${busy === 'done' ? 'Finishing…' : 'Finish setup'}</button>` : `<button class="act pri" data-next>${tab === 'you' ? (busy === 'prof' ? 'Saving…' : 'Save and continue') : 'Next'} ${li('chevron', 14)}</button>`}`
      : restart
        ? `<span class="sre">${li('refresh', 14)} Some changes start working after Cortex restarts its helper.</span><button class="act pri" data-restart>${busy === 'restart' ? 'Restarting…' : 'Restart it now'}</button>`
        : note ? `<span class="sok">${li('check', 14)}${esc(note)}</span>` : ''
    // sections made of buttons are changed in place: a switch slides, the pointer and the keyboard stay where they are
    const inn = box.querySelector<HTMLElement>('.setb>.setin'), live = !wizard() && LIVE_TABS.includes(tab) && !find.trim()
    if (live && !fresh && inn && box.querySelector<HTMLElement>('.setb')?.dataset.t === tab && !restart) { patch(inn, body()); prefDrawn(box); return }
    const was = box.querySelector<HTMLElement>('.setb'), y = was && was.dataset.t === tab + (find.trim() ? '?' : '') ? was.scrollTop : 0
    box.classList.toggle('setpg', !wizard()); box.innerHTML = `<div class="setc"><header>${wizard() ? '' : `<button class="setback" data-x>${li('chevron', 16)}Back to Cortex</button>`}<span>${li('settings', 17)}<b>${wizard() ? 'Setup' : 'Settings'}</b></span>${wizard() ? '' : `<label class="setfind">${li('search', 15)}<input type="search" data-find placeholder="Find a setting" aria-label="Find a setting" value="${esc(find)}" autocomplete="off"></label>`}<button class="pairx" data-x aria-label="Close">${li('x', 16)}</button></header>
      <nav role="tablist" aria-label="Sections">${nav}</nav>
      <div class="setb" role="tabpanel" data-t="${tab + (find.trim() ? '?' : '')}"><div class="setin">${live ? '' : body()}</div></div>
      ${foot ? `<footer>${foot}</footer>` : ''}</div>`
    if (live) { patch(box.querySelector('.setb>.setin')!, body()); prefDrawn(box) }
    { const n = box.querySelector<HTMLElement>('.setb'); if (n && y) n.scrollTop = y }
    for (const [sel, v] of typed) { const i = box.querySelector<HTMLInputElement>(sel); if (i) i.value = v }
    if (at) { const i = box.querySelector<HTMLInputElement>(at); if (i) { i.focus(); try { if (caret) i.setSelectionRange(caret[0], caret[1]) } catch { /* this kind of box has no caret to set */ } } }
  }
  const take = (s: State | null, keepChecks = true) => {
    if (!s) { down = !st; return false }
    down = false
    if (keepChecks && st) for (const c of s.conns) { const o = st.conns.find((x) => x.id === c.id); if (o && c.ok === undefined && o.on === c.on) { c.ok = o.ok; c.idle = o.idle; c.text = o.text } }
    if (!s.tools && st?.tools) s.tools = st.tools
    st = s; if (!dirtyAreas) areas = (s.areas ?? []).map((a) => ({ ...a })); setModules(toModules(s.areas ?? [])); return true
  }
  const check = async () => { if (checking) return; checking = true; if (st) for (const c of st.conns) { delete c.ok; delete c.idle; delete c.text } draw(); const s = await call(undefined, true); checking = false; take(s, false); draw() }
  const conn = (p: string): Promise<{ ok?: boolean; url?: string; host?: string; why?: string; armed?: boolean; done?: boolean; error?: string; helper?: boolean } | null> =>
    fetch('/api/signin' + p, p.startsWith('?') ? { cache: 'no-store', headers: { 'x-lead-hub': '1' } } : { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: p }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  // Connect in Chrome: arm the bridge for this service, open its sign-in in the browser, then wait while the Chrome helper reads its cookie and brings it back.
  const connect = async (id: string) => {
    capId = id; capMsg = 'Opening the browser…'; bad = ''; note = ''; draw()
    const r = await conn(JSON.stringify({ id }))
    if (!r?.ok || !r.url) { capId = ''; capMsg = ''; bad = r?.why || 'Cortex could not start the browser connect.'; return draw() }
    window.open(r.url, '_blank', 'noopener')
    const desk = !!(window as unknown as { cortexDesktop?: unknown }).cortexDesktop, here = `Sign in to ${r.host} in the window that opened — Cortex connects it by itself.` // the desktop app opens its own sign-in window: no helper in Chrome needed
    capMsg = desk ? here : `Opened ${r.host}. Sign in there and leave the tab open — Cortex connects it by itself.`; draw()
    for (let n = 0; n < 60; n++) {
      await new Promise((f) => setTimeout(f, 2000)); if (capId !== id) return // the user closed Setup or started another
      const s = await conn('?id=' + encodeURIComponent(id)); if (!s) continue
      if (s.done) { capId = ''; capMsg = ''; note = `${st?.conns.find((c) => c.id === id)?.name ?? 'It'} is connected`; take(await call()); draw(); return void check() }
      if (s.error) { capId = ''; capMsg = ''; bad = s.error; return draw() }
      capMsg = desk ? here : s.helper === false && n > 1 ? 'Waiting for the Cortex helper in Chrome. Install it and sign in to the service.' : `Opened ${r.host}. Sign in there and leave the tab open — Cortex connects it by itself.`
      if (capId === id) draw()
    }
    capId = ''; capMsg = ''; bad = desk ? 'No sign-in came through. Press the button again and sign in in the window that opens.' : 'No sign-in came through. Check that the Cortex helper is installed in Chrome and that you signed in.'; draw()
  }
  const save = async (b: unknown, key: string, done = 'Saved'): Promise<boolean> => {
    busy = key; bad = ''; note = ''; draw(); const s = await call(b); busy = ''
    if (!s) { bad = 'Cortex could not save that. Its helper program did not answer.'; draw(); return false }
    if (s.ok === false) { bad = s.why ?? 'That could not be saved.'; draw(); return false }
    if (s.restart) restart = true
    take(s); note = done; typed.clear(); draw(); return true
  }
  const show = async (to?: string) => { box.hidden = false; ret.hidden = true; find = ''; void pullDesk().then(() => { if (!box.hidden && tab === 'desk') draw() }); if (to) tab = to; else if (tab === 'you') tab = 'start'; box.focus(); bad = ''; note = ''; sure = ''; draw(); if (take(await call())) { if (!st!.done && !(WIZ as readonly string[]).includes(tab)) tab = 'you'; draw(); void check() } else draw() }
  // a pending browser connect stops when Setup is closed
  const hide = () => { box.hidden = true; capId = ''; capMsg = ''; typed.clear(); find = '' }

  prefSort(box, () => draw(true)); prefPicture(box)
  const hit = (el: HTMLElement | null | undefined) => { el?.scrollIntoView({ block: 'center' }); el?.classList.add('cfhit') }
  box.addEventListener('pref:go', (e) => { const { tab: t, id } = (e as CustomEvent<{ tab: string; id?: string }>).detail; if (tab !== t) { tab = t; draw() } if (id) hit(box.querySelector<HTMLElement>(`.cfr[data-id="${id}"]`)) })
  // "See it in Cortex": the page steps aside, and a button brings you back to the same place
  const ret = h('button', 'setret', `${li('settings', 15)}Back to Settings`); ret.hidden = true; app.append(ret); ret.onclick = () => { void show(tab) }
  const away = () => { hide(); ret.hidden = false }
  box.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement, row = t.closest<HTMLElement>('.sar'), sel = selOf(t); if (t.dataset.find !== undefined) { find = t.value; return draw() } if (sel) typed.set(sel, t.value)
    if (row && t.dataset.a) { const a = areas[Number(row.dataset.i)]; if (a) { a[t.dataset.a as keyof Area] = t.value; if (!dirtyAreas) { dirtyAreas = true; box.querySelector<HTMLButtonElement>('[data-savea]')?.removeAttribute('disabled') } } }
  })
  box.addEventListener('keydown', (e) => {
    e.stopPropagation() // the app's one-key shortcuts must not fire while typing here
    if (e.key === 'Escape') { if (find) { find = ''; draw(); box.focus(); return } hide(); return }
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
    const t = e.target; (t.dataset.newrepo !== undefined ? box.querySelector<HTMLElement>('[data-addrepo]') : t.dataset.newroot !== undefined ? box.querySelector<HTMLElement>('[data-addroot]') : t.dataset.work !== undefined ? box.querySelector<HTMLElement>('[data-savework]') : t.dataset.notes !== undefined ? box.querySelector<HTMLElement>('[data-savenotes]') : t.dataset.p ? box.querySelector<HTMLElement>('[data-prof]') : t.dataset.f ? box.querySelector<HTMLElement>('[data-save]') : null)?.click()
  })
  box.addEventListener('click', (e) => {
    if (e.target === box) return hide()
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return
    const d = b.dataset
    if (d.fold) { if (!folds.delete(d.fold)) folds.add(d.fold); return draw() }
    if (prefClick(b, () => draw(), away)) return
    if (d.goto) { const to = d.to; find = ''; tab = d.goto; draw(); void pulse(); const el = [...box.querySelectorAll<HTMLElement>('.setb h4,.setb b,.setb h3')].find((x) => x.textContent?.trim() === to), at = el?.closest<HTMLElement>('.cfr') ?? el; hit(at); return }
    if ('x' in d) return hide()
    if ('next' in d) {
      if (tab === 'you') { const v = (k: string) => box.querySelector<HTMLInputElement>(`[data-p="${k}"]`)?.value ?? ''; void save({ profile: { name: v('name'), org: v('org') } }, 'prof').then((ok) => { if (ok) { tab = 'conn'; note = ''; draw() } }); return }
      tab = WIZ[Math.min(stepAt() + 1, WIZ.length - 1)]!; bad = ''; note = ''; sure = ''; return draw()
    }
    if ('back' in d) { tab = WIZ[Math.max(stepAt() - 1, 0)]!; bad = ''; note = ''; sure = ''; return draw() }
    if (d.tab) { find = ''; tab = d.tab; bad = ''; note = ''; sure = ''; draw(); return void pulse() }
    if (d.open) { open = open === d.open ? '' : d.open; bad = ''; sure = ''; return draw() }
    if (d.weburl) { window.open(d.weburl, '_blank', 'noopener'); return }
    if (d.capture) { if (capId !== d.capture) void connect(d.capture); return }
    if ('check' in d) { if (st) void check(); else void show(); return }
    if ('prof' in d) { const v = (k: string) => box.querySelector<HTMLInputElement>(`[data-p="${k}"]`)?.value ?? ''; const first = !st?.done; void save({ profile: { name: v('name'), org: v('org') } }, 'prof').then((ok) => { if (ok && first) { tab = 'conn'; note = ''; draw() } }); return }
    if (d.save) { const values: Record<string, string> = {}; box.querySelectorAll<HTMLInputElement>(`[data-c="${d.save}"] [data-f]`).forEach((i) => { values[i.dataset.f!] = i.type === 'checkbox' ? (i.checked ? 'on' : '') : i.value }); void save({ id: d.save, values }, d.save).then((ok) => { if (ok) void check() }); return }
    if (d.sw) { const c = st?.conns.find((x) => x.id === d.sw); if (c) void save({ id: c.id, on: !c.on }, c.id, c.on ? `${c.name} is off` : `${c.name} is on`).then((ok) => { if (ok) { dispatchEvent(new CustomEvent('cortex:setup-changed')); void check() } }); return }
    if (d.forget) { if (sure !== d.forget) { sure = d.forget; return draw() } sure = ''; void save({ id: d.forget, forget: true }, d.forget, 'Disconnected').then((ok) => { if (ok) void check() }); return }
    if ('addrepo' in d) { const v = box.querySelector<HTMLInputElement>('[data-newrepo]')?.value.trim() ?? ''; if (!v) { bad = 'Type the full path of a folder first.'; return draw() } void save({ repos: [...(st?.repos.map((r) => r.path) ?? []), v] }, 'repos', 'Folder added'); return }
    if ('addroot' in d) { const v = box.querySelector<HTMLInputElement>('[data-newroot]')?.value.trim() ?? ''; if (!v) { bad = 'Type the full path of a folder first.'; return draw() } void save({ roots: [...(st?.folders?.roots.map((r) => r.path) ?? []), v] }, 'roots', 'Folder added'); return }
    if (d.rmroot) { void save({ roots: (st?.folders?.roots ?? []).map((r) => r.path).filter((p) => p !== d.rmroot) }, 'roots', 'Folder removed'); return }
    if ('savework' in d) { void save({ work: box.querySelector<HTMLInputElement>('[data-work]')?.value ?? '' }, 'work'); return }
    if (d.rrforget) { const i = d.rrforget.indexOf(':'); void rrDo({ do: 'forget', rid: Number(d.rrforget.slice(0, i)), fid: d.rrforget.slice(i + 1) }); return }
    if ('savenotes' in d) { void save({ notes: box.querySelector<HTMLInputElement>('[data-notes]')?.value ?? '' }, 'notes'); return }
    if (d.rm) { void save({ repos: (st?.repos ?? []).map((r) => r.path).filter((p) => p !== d.rm) }, 'repos', 'Folder removed'); return }
    if ('adda' in d) { areas.push({ who: '', area: '', words: '' }); dirtyAreas = true; draw(); box.querySelector<HTMLInputElement>('.sar:last-child input')?.focus(); return }
    if (d.rma) { areas.splice(Number(d.rma), 1); dirtyAreas = true; return draw() }
    if ('savea' in d) { const half = areas.find((a) => (a.who.trim() || a.area.trim() || a.words.trim()) && !(a.who.trim() && a.words.trim())); if (half) { bad = 'Every row needs a person and at least one word.'; return draw() } dirtyAreas = false; void save({ areas: areas.filter((a) => a.who.trim()) }, 'areas').then((ok) => { if (!ok) dirtyAreas = true }); return }
    if ('done' in d) { void save({ done: true }, 'done', 'Setup is finished').then((ok) => { if (ok && !restart) hide() }); return }
    if ('bfnow' in d) return void bfSet({ now: true })
    if (d.less !== undefined) { void postJson('/api/jobs', { do: 'notes', unlearn: Number(d.less) }).then(async (r) => { less = ((await r.json()) as { lessons?: typeof less }).lessons ?? []; draw() }); return }
    if (d.memo !== undefined) { void postJson('/api/jobs', { do: 'notes', forget: Number(d.memo) }).then(async (r) => { memo = ((await r.json()) as { notes?: string[] }).notes ?? []; draw() }); return }
    if (d.phcopy) { void navigator.clipboard.writeText(d.phcopy).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy' }, 1500) }, () => {}); return }
    if (d.phs === 'on') return void phDo({ on: true }, 'on'); if (d.phs === 'off') return void phDo({ on: false }, 'off')
    if (d.phs === 'pair') { hide(); dispatchEvent(new CustomEvent('cortex:pair')); return }
    if (d.phone) { if (sure !== 'ph' + d.phone) { sure = 'ph' + d.phone; draw(); return } sure = ''; return void phDo({ forget: d.phone }, 'forget') }
    if (d.phs === 'forget') { if (sure !== 'phforget') { sure = 'phforget'; draw(); return } sure = ''; return void phDo({ forget: true }, 'forget') }
    if ('restart' in d) { busy = 'restart'; draw(); void call({ restart: true }).then(async () => { for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 1000)); const s = i > 1 ? await call() : null; if (s) { restart = false; busy = ''; take(s, false); note = 'Restarted'; draw(); dispatchEvent(new CustomEvent('cortex:setup-changed')); void check(); return } } busy = ''; bad = 'It has not come back yet. Close Cortex and open it again.'; draw() }); return }
  })
  // the health view asks while it is on screen, and only then
  const pulse = async () => { if (box.hidden || tab !== 'pc') return; try { const r = await fetch('/api/health', { cache: 'no-store' }); hl = r.ok ? ((await r.json()) as Health) : null; hlBad = !r.ok } catch { hl = null; hlBad = true } if (!box.hidden && tab === 'pc' && !box.querySelector('input:focus')) draw() }
  hlTimer = window.setInterval(() => void pulse(), 5000); void hlTimer
  window.setInterval(() => void phPull(), 3000)
  box.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.p && st?.done) { setTimeout(() => { const v = (k: string) => box.querySelector<HTMLInputElement>(`[data-p="${k}"]`)?.value ?? ''; if (tab === 'you' && !box.hidden) void save({ profile: { name: v('name'), org: v('org') } }, 'prof') }, 0); return } if (prefChange(t as unknown as HTMLSelectElement, () => draw())) return; if (t.dataset.phwork !== undefined) void phDo({ work: t.checked }, 'work'); else if (t.dataset.phdesk !== undefined) void phDo({ desk: t.checked }, 'desk'); else if (t.dataset.bf) void bfSet({ [t.dataset.bf]: t.checked }); else if (t.dataset.bfat !== undefined && t.value) void bfSet({ at: t.value }); else if (t.dataset.bfteams !== undefined) void bfSet({ teams: t.value }) })
  onLine(() => { connected = true }, () => { connected = false })
  // the Reviews and voice tab keeps what you change until you save it, so a redraw never loses it
  const aiEdit = (e: Event) => { const t = e.target as HTMLElement; if (t.dataset.ai === undefined && t.dataset.ainames === undefined) return; ai = { ...(ai ?? st?.ai ?? { review: 'opus', quick: 'sonnet', names: '' }) }; if (t.dataset.ai) ai[t.dataset.ai as 'review' | 'quick'] = (t as HTMLSelectElement).value; else ai.names = (t as HTMLTextAreaElement).value; if (e.type === 'change') { const mine = ai; setTimeout(() => void save({ ai: mine }, 'ai').then((ok) => { if (ok && ai === mine) { ai = null; draw() } }), 0) } }
  const rrChange = (e: Event) => { const t = e.target as HTMLInputElement, k = t.dataset.rr as keyof Rules | undefined, repo = t.dataset.rrrepo; if ((!k && repo === undefined) || !rr) return; const first = !rrEdit; rrEdit ??= { ...rr.rules, repos: [...rr.rules.repos] }; rrNote = ''
    if (repo !== undefined) rrEdit.repos = t.checked ? [...new Set([...rrEdit.repos, repo])] : rrEdit.repos.filter((x) => x !== repo); else if (t.type === 'checkbox') (rrEdit[k!] as boolean) = t.checked; else if (k === 'type') rrEdit.type = t.value; else (rrEdit[k!] as number) = Number(t.value) || 0
    if (first || e.type === 'change') { if (t.type === 'number' && e.type !== 'change') void 0; else draw() } if (e.type === 'change' && !rr.hub) { const rules = { ...rrEdit, repos: [...rrEdit.repos] }; setTimeout(() => void rrDo({ do: 'setrules', rules }), 0) } }
  box.addEventListener('change', rrChange)
  box.addEventListener('input', aiEdit); box.addEventListener('change', aiEdit)
  addEventListener('cortex:health', () => void pulse())
  // a link can open Setup at one tab: /?setup=pc is the health view
  { const q = new URLSearchParams(location.search).get('settings') ?? new URLSearchParams(location.search).get('setup'); if (q !== null) { void show(TABS.some((t) => t[0] === q) ? q : undefined).then(pulse); setTimeout(() => void pulse(), 300) } }
  addEventListener('cortex:setup', (e) => { void show((e as CustomEvent<string | undefined>).detail || undefined).then(pulse); void pulse() })
  // at the start: the team areas for suggestions, and the welcome on a computer that was never set up
  void call().then((s) => { if (!s) return; setModules(toModules(s.areas ?? [])); if (!s.done) void show('you') })
}
