import { patch } from '../ui/patch'
import { dictate, type Dictation } from '../voice/voice'
import { store } from '../core/store'
import { itemsOf, owedPRs } from '../core/intel'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { register } from './registry'
import { cadenceSend, fmt, HDR, putDay, readDay, uid, WORKDAY, ymd } from '../core/dayapi'
import type { Day, Item, Status } from '../core/dayapi'

/**
 * My Day: say what today is about, plan it as time blocks with a category and an effort, change it any time as the day moves,
 * get suggestions from your real review/work queue, then close the day. "Submit to Cadence" creates and updates the real Cadence tasks
 * (category, effort, status, notes) through the local bridge, and Cadence changes come back into the plan. Categories are Cadence's own and you can type a new one.
 */
interface Cad { locked?: boolean; configured: boolean; ok?: boolean; user?: string | null; categories?: { id: string; name: string }[]; error?: string; hint?: string }
interface CTask { unplanned?: boolean; id: string; title: string; notes?: string | null; status: string; est?: number | null; actual?: number | null; categoryId?: string | null }

const DEFAULT_CATS = ['Development', 'Code review', 'Bug fixing', 'Meeting', 'Planning', 'Support', 'Learning', 'Admin']
const C2S = (s: string): Status => (s === 'DONE' ? 'done' : s === 'IN_PROGRESS' ? 'doing' : 'planned')

register({
  id: 'day', name: 'My Day', icon: 'activity', particleShape: 'board', minGPU: 0, supportsMobile: true, roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }) {
    const el = h('div', 'dy'); root.appendChild(el)
    let date = ymd(new Date()), day: Day = { date, goal: '', items: [], closed: false }, saveT = 0, toast = '', cad: Cad = { configured: false }, busy = false, lockAsk = false, overAsk = false, fresh = '', said = '', thinking = false, listening = false, undo: { goal: string; items: Item[] } | null = null, rec: Dictation | null = null, gone = false, readOk = true
    const org = () => store.get('org'), me = () => org()?.members.find((m) => m.id === org()?.me || m.name === org()?.me)
    const capacity = () => WORKDAY

    const cats = () => [...new Set([...(cad.categories?.map((c) => c.name) ?? DEFAULT_CATS), ...day.items.map((i) => i.cat).filter(Boolean)])]
    const touch = (i: Item) => { i.dirty = true; i.err = undefined }

    /** Cadence -> plan: tasks created or changed in Cadence come in; local edits not yet submitted are never overwritten. */
    const pull = async () => {
      if (!cad.ok || !readOk) return
      const asked = date
      try {
        const r = (await (await fetch('/api/cadence/day?date=' + asked)).json()) as { ok: boolean; tasks?: CTask[]; error?: string; plan?: { submittedAt?: string | null; goal?: string | null } | null }
        // the day on screen changed while Cadence answered: these tasks belong to another date and must never be merged into this one
        if (gone || asked !== date || !readOk) return
        if (!r.ok || !r.tasks) { if (r.error) cad.error = r.error; return }
        cad.locked = !!r.plan?.submittedAt; if (!day.goal && r.plan?.goal) { day.goal = r.plan.goal; save() } const byId = new Map(day.items.filter((i) => i.cid).map((i) => [i.cid!, i])), name = (id?: string | null) => cad.categories?.find((c) => c.id === id)?.name
        let changed = false
        for (const t of r.tasks) {
          const i = byId.get(t.id)
          if (!i) { if (day.moved?.includes(t.id)) continue; day.items.push({ id: uid(), title: t.title, cat: name(t.categoryId) ?? 'Uncategorised', h: t.est ?? t.actual ?? 0.5, act: t.status === 'DONE' ? t.actual ?? t.est ?? undefined : undefined, status: C2S(t.status), note: t.notes ?? undefined, cid: t.id, unplanned: t.unplanned || undefined }); changed = true; continue }
          if (i.dirty) continue
          const st = C2S(t.status), hrs = t.est ?? t.actual ?? i.h, act = t.status === 'DONE' ? t.actual ?? undefined : undefined, cn = name(t.categoryId) ?? i.cat
          if (i.status !== st || i.h !== hrs || i.act !== act || i.cat !== cn || i.title !== t.title) { Object.assign(i, { status: st, h: hrs, act, cat: cn, title: t.title }); changed = true }
        }
        const live = new Set(r.tasks.map((t) => t.id))
        for (const i of day.items) if (i.cid && !live.has(i.cid) && !i.dirty && i.status !== 'dropped') { i.status = 'dropped'; changed = true }
        if (changed) { save(); if (!(document.activeElement as HTMLElement | null)?.matches?.('input,select,textarea')) draw() }
      } catch { /* bridge offline */ }
    }
    const loadCad = async () => { try { cad = (await (await fetch('/api/cadence/status')).json()) as Cad } catch { cad = { configured: false, hint: 'The bridge is not running.' } } await pull(); draw() }
    /** Plan -> Cadence: creates new tasks, updates changed ones, removes dropped ones, and sets the day goal. */
    const submit = async (lock = false) => {
      if (busy) return; if (!readOk || day.date !== date) { say('This day could not be read yet, so nothing is sent to Cadence.'); return }
      if (!cad.ok) { say(cad.error || cad.hint || 'Cadence is not connected yet.'); return }
      if (totals().planned > capacity() + 0.01 && !overAsk) { overAsk = true; draw(); return }
      overAsk = false; busy = true; say('Sending to Cadence…'); draw()
      try {
        const r = (await cadenceSend<{ ok: boolean; error?: string }>({ date, goal: day.goal, lock, items: day.items.map(({ id, title, cat, h, status, note, cid, carry, unplanned, act }) => ({ id, title, cat, h, status, note, cid, carry, unplanned, act })) })) as { ok: boolean; error?: string; results?: { id: string; cid?: string | null; error?: string }[]; plan?: string; categories?: { id: string; name: string }[] }
        if (!r.ok) { say(r.error ?? 'Cadence did not accept it.'); busy = false; draw(); return }
        let bad = 0
        for (const x of r.results ?? []) { const i = day.items.find((y) => y.id === x.id); if (!i) continue; if (x.error) { i.err = x.error; bad++ } else { i.err = undefined; i.dirty = false; i.carry = undefined; if (x.cid) i.cid = x.cid; else if (i.status === 'dropped') i.cid = undefined } }
        if (r.categories) cad.categories = r.categories
        day.syncedAt = Date.now(); save(); busy = false
        say(bad ? `Sent, but ${bad} line(s) need attention (shown in red).` : `In Cadence: ${day.items.filter((i) => i.status !== 'dropped').length} task(s)${r.plan === 'saved' ? ' and the day goal' : ''}.`)
        await pull(); draw()
      } catch { busy = false; say('Could not reach the bridge.'); draw() }
    }

    /** Read the day on screen. A slow answer for a date you have already left is dropped, and a day that could not be read is never saved over. */
    const load = async () => {
      const asked = date, d = await readDay(asked); if (gone || asked !== date) return
      readOk = !!d; day = d ? { ...d, date: asked } : { date: asked, goal: '', items: [], closed: false }; draw()
      if (!d) { say('This day could not be read. Nothing is saved until it can be: check that Cortex is running.'); window.setTimeout(() => { if (!gone && !readOk && asked === date) void load() }, 5000) } else { if (toast.startsWith('This day could not be read')) say(''); void pull() }
    }
    const write = (d: string, v: Day) => void putDay(d, v).then((ok) => { if (!ok && !gone) say('Could not save your day on this computer. Check that Cortex is running.') })
    const save = () => { if (!readOk || day.date !== date) return; clearTimeout(saveT); const d = date; saveT = window.setTimeout(() => { saveT = 0; if (d === date && day.date === d) write(d, day) }, 350) }
    /** Write a waiting save now, under the date it belongs to. Called before the date changes and when the screen is left, so an edit is never lost or kept under another day. */
    const flush = () => { if (!saveT) return; clearTimeout(saveT); saveT = 0; if (readOk && day.date === date) write(date, day) }
    const say = (m: string) => { toast = m; const t = el.querySelector('.dytoast'); if (t) { t.textContent = m; setTimeout(() => { if (t.textContent === m && (readOk || !m.startsWith('This day could not be read'))) t.textContent = '' }, 3000) } }

    /** Suggestions come from your own queue: reviews you owe, blocked or in-progress work, PRs of yours that need action. */
    /** My Day's own words -> the closest category Cadence really has. */
    const ALIAS: Record<string, string> = { 'Code review': 'PR Review', 'Bug fixing': 'Bug', Support: 'Support Call', 'Stand-up': 'Scrum', Learning: 'Course' }
    const cc = (n: string) => { const a = ALIAS[n]; return a && cad.categories?.some((c) => c.name === a) ? a : n }
    const suggestions = (): Item[] => {
      const o = org(), m = me(); if (!o || !m) return []
      const have = new Set(day.items.map((i) => i.ref).filter(Boolean)), out: Item[] = []
      owedPRs(o, m).slice(0, 6).forEach((p) => out.push({ id: uid(), title: `Review: ${p.title}`, cat: cc('Code review'), h: p.files > 25 ? 1 : 0.5, status: 'planned', ref: 'pr:' + p.id }))
      o.prs.filter((p) => p.authorId === m.id && p.status !== 'healthy').slice(0, 3).forEach((p) => out.push({ id: uid(), title: `Move my PR: ${p.title}`, cat: 'Development', h: 1, status: 'planned', ref: 'mypr:' + p.id }))
      itemsOf(o, m).filter((i) => !/done|closed|resolved/i.test(i.state)).slice(0, 5).forEach((i) => out.push({ id: uid(), title: `${i.blocked ? 'Unblock' : 'Work on'} ${i.id}: ${i.title}`, cat: cc(i.blocked ? 'Planning' : /bug/i.test(i.title) ? 'Bug fixing' : 'Development'), h: i.blocked ? 0.5 : 2, status: 'planned', ref: 'wi:' + i.id }))
      out.push({ id: uid(), title: 'Team stand-up', cat: cc('Stand-up') === 'Stand-up' ? 'Meeting' : cc('Stand-up'), h: 0.25, status: 'planned', ref: 'std' })
      return out.filter((s) => !have.has(s.ref))
    }
    const totals = () => {
      const live = day.items.filter((i) => i.status !== 'dropped'), by = new Map<string, number>()
      live.forEach((i) => by.set(i.cat, (by.get(i.cat) ?? 0) + (i.status === 'done' ? i.act ?? i.h : i.h)))
      return { planned: live.reduce((s, i) => s + (i.status === 'done' ? i.act ?? i.h : i.h), 0), done: live.filter((i) => i.status === 'done').reduce((s, i) => s + (i.act ?? i.h), 0), by }
    }
    const cadenceText = () => {
      const rows = day.items.filter((i) => i.status === 'done')
      return `Cadence entry for ${date}\n` + (day.goal ? `Day: ${day.goal}\n` : '') + rows.map((i) => `${date} | ${i.cat} | ${fmt(i.h)} | ${i.title}${i.note ? ' - ' + i.note : ''}`).join('\n') + `\nTotal: ${fmt(rows.reduce((s, i) => s + i.h, 0))}`
    }

    const row = (i: Item) => `<li class="dyr ${i.status}${i.err ? ' bad' : ''}${fresh === i.id ? ' fresh' : ''}" data-id="${i.id}">
      <button class="dyc" data-st="${i.status === 'done' ? 'planned' : 'done'}" aria-label="${i.status === 'done' ? 'Mark not done' : 'Mark done'}">${i.status === 'done' ? li('check', 14) : ''}</button>
      <div class="dym"><input class="dyt" data-f="title" value="${esc(i.title)}" aria-label="Task"><input class="dyn" data-f="note" placeholder="Add a note for Cadence" value="${esc(i.note ?? '')}" aria-label="Note">${i.err ? `<small class="dyerr">${esc(i.err)}</small>` : ''}${i.status === 'done' ? '' : i.remindAt && !i.reminded ? `<span class="dyrem on">${li('clock', 13)} ${new Date(i.remindAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} <button data-rm="0" aria-label="Clear reminder">✕</button></span>` : `<details class="dyrem"><summary>${li('bell', 13)} Remind me</summary><div class="dyremm"><button data-rm="15">In 15 min</button><button data-rm="60">In 1 hour</button><button data-rm="lunch">Before lunch</button><button data-rm="eod">End of day</button><input type="time" data-rmt aria-label="Remind at a time"></div></details>`}</div>
      <input class="dycatin" data-f="cat" list="dycats" value="${esc(i.cat)}" aria-label="Category" placeholder="Category">
      <label class="dyh" title="${i.status === 'done' ? 'Actual hours spent (estimate was ' + fmt(i.h) + ')' : 'Estimate in hours'}"><input type="number" data-f="${i.status === 'done' ? 'act' : 'h'}" min="0.25" step="0.25" value="${i.status === 'done' ? i.act ?? i.h : i.h}" aria-label="${i.status === 'done' ? 'Actual hours' : 'Estimate hours'}"><span>${i.status === 'done' ? (i.act != null && i.act !== i.h ? 'of ' + fmt(i.h) : 'h') : 'h'}</span></label>
      <button class="dyb dyu ${i.unplanned ? 'on' : ''}" data-unp title="${i.unplanned ? 'Unplanned in Cadence (click to make it planned)' : 'Planned. Click to log as unplanned work in Cadence'}" aria-label="Unplanned" aria-pressed="${!!i.unplanned}">${li('zap', 15)}</button>
      <span class="dycl ${i.cid ? (i.dirty ? 'chg' : 'ok') : ''}" title="${i.cid ? (i.dirty ? 'Changed since last sent to Cadence' : 'In Cadence') : 'Not in Cadence yet'}">${i.cid ? (i.dirty ? li('cloud-up', 15) : li('cloud-ok', 15)) : li('cloud', 15)}</span>
      <button class="dyb ${i.status === 'doing' ? 'on' : ''}" data-st="${i.status === 'doing' ? 'planned' : 'doing'}" title="Mark in progress" aria-label="In progress">${i.status === 'doing' ? li('play-circle', 16) : li('play', 15)}</button>
      <button class="dyb" data-st="dropped" title="Drop from today" aria-label="Drop">${li('x', 15)}</button></li>`

    /** Speak or type your day in plain words; the plan is rebuilt from it (and can be undone). */
    const tell = async (replaceAll = false) => {
      const typed = said.trim(), text = replaceAll || !day.items.some((i) => i.status !== 'dropped') ? typed : `ADD to my existing plan. Keep every current line exactly as it is (return them with their ids) and only add what I describe now, or change the lines I name. ${typed}`; if (!typed || thinking) return; thinking = true; say(replaceAll ? 'Rebuilding your day…' : 'Adding to your day…'); draw()
      try {
        const r = (await (await fetch('/api/day/parse', { method: 'POST', headers: HDR, body: JSON.stringify({ text, date, now: new Date().toString().slice(0, 21), categories: cats(), items: day.items.filter((i) => i.status !== 'dropped').map(({ id, title, cat, h, status }) => ({ id, title, cat, h, status })) }) })).json()) as { ok: boolean; error?: string; goal?: string; items?: { id?: string; title: string; cat: string; h: number; status: Status; note?: string }[] }
        if (!r.ok || !r.items) { thinking = false; say(r.error ?? 'Could not understand that.'); draw(); return }
        undo = { goal: day.goal, items: JSON.parse(JSON.stringify(day.items)) as Item[] }
        const old = new Map(day.items.map((i) => [i.id, i])), kept = new Set<string>(), next: Item[] = []
        for (const n of r.items) { const o = n.id ? old.get(n.id) : undefined; if (o) { kept.add(o.id); next.push({ ...o, title: n.title, cat: n.cat, h: n.h, status: n.status, note: n.note ?? o.note, dirty: true, err: undefined }) } else next.push({ id: uid(), title: n.title, cat: n.cat, h: n.h, status: n.status, note: n.note, dirty: true }) }
        // Add: nothing already on the plan goes away. Replace: lines you did not mention are dropped (Undo brings them back).
        day.items.forEach((o) => { if (!kept.has(o.id)) { if (replaceAll) { if (o.cid || o.status === 'dropped') next.push({ ...o, status: 'dropped', dirty: !!o.cid }) } else next.push(o) } })
        const before = undo!.items.filter((i) => i.status !== 'dropped').length
        day.items = next; if (r.goal && (replaceAll || !day.goal)) day.goal = r.goal; said = ''; thinking = false; save(); draw()
        const after = next.filter((i) => i.status !== 'dropped').length
        say(replaceAll ? `Your day is rebuilt: ${r.items.length} line(s). Change anything, or Undo.` : `Added to your day: ${Math.max(0, after - before)} new line(s), ${before} kept. Change anything, or Undo.`)
      } catch { thinking = false; say('Could not reach the bridge.'); draw() }
    }
    const listen = () => {
      if (listening) { rec?.stop(); return }
      const d = dictate(), base = said; rec = d; listening = true; draw()
      void d.done.then((r) => { listening = false; rec = null; if (r.error) say(r.error); else if (r.text) said = (base ? base + ' ' : '') + r.text; draw() })
    }
    /** Cadence's "Submit & start my day": unchecked lines go to its queue, then the day's plan locks. It cannot be undone, so it asks first. */
    const startDay = async () => {
      if (!cad.ok) { say(cad.error || cad.hint || 'Cadence is not connected yet.'); return }
      if (!day.items.some((i) => i.status !== 'dropped')) { say('Keep at least one task in today’s plan before starting the day.'); return }
      if (!lockAsk) { lockAsk = true; draw(); return }
      if (totals().planned > capacity() + 0.01 && !overAsk) { overAsk = true; draw(); return }
      lockAsk = false; await submit(true); if (!day.items.some((i) => i.err)) { cad.locked = true; say('Day started. Cadence plan is locked; you can still update status, hours and notes.') } draw()
    }
    const cadPill = () => cad.ok ? `<span class="dypill ok" title="${esc(cad.user ?? '')}">${cad.locked ? 'Day started · plan locked' : 'Cadence connected'}${cad.user ? ' · ' + esc(cad.user) : ''}${day.syncedAt ? ' · sent ' + new Date(day.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>` : `<span class="dypill off" title="${esc(cad.error || cad.hint || '')}">Cadence not connected</span>`
    const draw = () => {
      const t = totals(), cap = capacity(), over = t.planned > cap, sug = suggestions(), closed = day.closed
      const ae = document.activeElement as HTMLInputElement | null, inEl = !!ae && el.contains(ae)
      const keep = inEl ? { sel: ae!.dataset.f ? `li[data-id="${ae!.closest('li')?.dataset.id}"] [data-f="${ae!.dataset.f}"]` : ae!.hasAttribute('data-said') ? '[data-said]' : ae!.hasAttribute('data-goal') ? '[data-goal]' : ae!.name ? `.dyadd [name="${ae!.name}"]` : '', pos: ae!.selectionStart } : null
      const add = { t: (el.querySelector<HTMLInputElement>('.dyadd [name=t]')?.value ?? ''), c: el.querySelector<HTMLInputElement>('.dyadd [name=c]')?.value, h: el.querySelector<HTMLInputElement>('.dyadd [name=h]')?.value }
      const live = day.items.filter((i) => i.status !== 'dropped'), drops = day.items.filter((i) => i.status === 'dropped')
      patch(el, `<header class="dytop"><div class="dyttl"><h2>${date === ymd(new Date()) ? 'Today' : 'Day'}</h2><small>${new Date(date + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</small><span class="dynav"><button data-prevday aria-label="Previous day">‹</button><button data-today>Today</button><button data-nextday aria-label="Next day">›</button></span></div>
        <div class="dymeter"><div class="dybar"><i style="width:${Math.min(100, (t.planned / cap) * 100)}%" class="${over ? 'over' : ''}"></i><b style="width:${Math.min(100, (t.done / cap) * 100)}%"></b></div>
          <span><b>${fmt(t.done)}</b> done · <b>${fmt(t.planned)}</b> planned · ${fmt(cap)} available${over ? ' · <em>over by ' + fmt(t.planned - cap) + '</em>' : ''}</span></div>
        <div class="dyact">${cadPill()}<button class="ic" data-submit title="${cad.locked ? 'Update Cadence' : 'Save to Cadence'}" aria-label="${cad.locked ? 'Update Cadence' : 'Save to Cadence'}" ${busy || closed ? 'disabled' : ''}>${li(busy ? 'refresh' : 'cloud-up', 17)}</button>${cad.locked ? '' : `<button class="go ${lockAsk ? 'danger' : ''}" data-start ${busy || closed ? 'disabled' : ''}>${lockAsk ? 'Lock the plan and start?' : 'Submit & start my day'}</button>${lockAsk ? '<button data-startno>Not yet</button>' : ''}`}</div></header>${overAsk ? `<div class="dywarnbar" role="alert">This plan is <b>${fmt(t.planned)}</b>, which is <b>${fmt(t.planned - cap)}</b> over a ${fmt(cap)} day. Send it anyway? <button data-overyes class="go">Yes, extend the day</button> <button data-overno>Trim it first</button></div>` : ''}${lockAsk ? '<div class="dywarnbar" role="alert">Starting the day sends this plan to Cadence and <b>locks it</b>: no new planned tasks, and titles and estimates can’t change (status, hours and notes still can). Lines you dropped go to your Cadence queue. This can’t be undone.</div>' : cad.locked ? '<div class="dyinfobar">Today’s plan is locked in Cadence. New lines can only be logged as done work; edits to status, hours and notes still go through.</div>' : ''}
      <div class="dybody"><main class="dymain">
        <section class="dycard dysay"><label for="dysaid">Tell me about your day</label>
          <textarea id="dysaid" data-said rows="2" placeholder="Say it the way you would to a colleague. With a plan already here, it is added to it. For example: “Clear my reviews first thing, stand-up at 11, then two hours on TFS-50595 and a quick sync with design.” Later you can change it: “move the sync after lunch, drop stand-up.”" ${closed ? 'disabled' : ''}>${esc(said)}</textarea>
          <div class="dysayb"><button class="ic ${listening ? 'rec' : ''}" data-mic title="${listening ? 'Stop listening' : 'Speak'}" aria-label="${listening ? 'Stop listening' : 'Speak'}" ${closed ? 'disabled' : ''} aria-pressed="${listening}">${li(listening ? 'mic-off' : 'mic', 17)}</button><button class="go" data-tell="${live.length ? 'add' : 'set'}" ${thinking || closed ? 'disabled' : ''}>${thinking ? 'Working…' : live.length ? 'Add to my day' : 'Set my day'}</button>${live.length && !thinking ? `<button data-tell="set" title="Rebuild the whole day from what you say. Lines you do not mention are dropped. Undo brings them back." ${closed ? 'disabled' : ''}>Start over</button>` : ''}${undo ? `<button class="ic" data-undo title="Undo" aria-label="Undo">${li('undo', 17)}</button>` : ''}<span class="dytoast" role="status">${esc(toast)}</span></div></section>
        <section class="dycard dygoalc"><label for="dygoal">Today is about</label><input id="dygoal" class="dygoal" data-goal placeholder="One line, e.g. Clear reviews in the morning, then finish TFS-50595" value="${esc(day.goal)}" ${closed ? 'disabled' : ''}></section>
        <section class="dycard dyplan"><div class="dyph"><h3>Plan <small>${live.length} line${live.length === 1 ? '' : 's'}</small></h3></div>
          <div class="dycols dyhd" aria-hidden="true"><span></span><span>Task</span><span>Category</span><span>Hours</span><span></span><span></span><span></span><span></span></div>
          <ul>${live.map((i) => row(i) + (closed ? '' : `<li class="dyins"><button data-ins="${day.items.indexOf(i) + 1}" title="Add a line here" aria-label="Add a line below">${li('plus', 13)}</button></li>`)).join('') || '<li class="dyempty">Nothing planned yet. Describe your day above, pick suggestions on the right, or add a line below.</li>'}</ul>
          ${closed ? '' : `<form class="dyadd dycols"><span class="dyplus">${li('plus', 15)}</span><input name="t" value="${esc(add.t)}" placeholder="Add a task and press Enter" aria-label="Add a task" autocomplete="off"><input name="c" list="dycats" class="dycatin" value="${esc(add.c ?? cats()[0] ?? 'Development')}" aria-label="Category"><label class="dyh"><input type="number" name="h" min="0.25" step="0.25" value="${esc(add.h ?? '1')}" aria-label="Hours"><span>h</span></label><span></span><span></span><button class="go" type="submit" style="grid-column:span 2">Add</button></form>`}
          ${drops.length ? `<details class="dydrop"><summary>${drops.length} dropped</summary>${drops.map((i) => `<div><span>${esc(i.title)}</span><button data-id="${i.id}" data-st="planned">Restore</button></div>`).join('')}</details>` : ''}
          <datalist id="dycats">${cats().map((c) => `<option value="${esc(c)}">`).join('')}</datalist></section></main>
      <aside class="dyside"><section class="dycard dysugc"><div class="dyph"><h3>Suggestions</h3><button class="ic" data-plan title="Plan my day from my reviews and work" aria-label="Plan my day" ${closed ? 'disabled' : ''}>${li('wand', 17)}</button></div><small class="dyhint">From your reviews and work</small>
        <ul class="dysug">${sug.map((s) => `<li><span><b>${esc(s.title)}</b><small>${esc(s.cat)} · ${fmt(s.h)}</small></span><button data-sug="${esc(s.ref ?? '')}" title="Add to my day" aria-label="Add" ${closed ? 'disabled' : ''}>${li('plus', 15)}</button></li>`).join('') || '<li class="dyempty">Nothing else is waiting on you.</li>'}</ul></section>
        <section class="dycard"><div class="dyph"><h3>By category</h3></div>${[...t.by].map(([c, v]) => `<div class="dycat"><span>${esc(c)}</span><i><u style="width:${(v / Math.max(t.planned, 0.01)) * 100}%"></u></i><b>${fmt(v)}</b></div>`).join('') || '<small class="dyhint">No hours planned yet.</small>'}</section>
        <section class="dycard"><div class="dyph"><h3>Close the day</h3></div>${closed ? `<p class="dyok">Day closed. ${fmt(t.done)} logged.</p><div class="dyrow"><button data-reopen>Reopen</button></div>` : `<p class="dysm">Sends everything to Cadence, then moves unfinished items to tomorrow.</p><div class="dyrow"><button class="go" data-close ${busy ? 'disabled' : ''}>Close day</button></div>`}
          ${cad.ok ? '' : `<p class="dysm dywarn">Cadence is not connected: ${esc(cad.error || cad.hint || 'no session')}</p><pre class="dycad">${esc(cadenceText())}</pre><div class="dyrow"><button data-copy ${t.done ? '' : 'disabled'}>Copy entry</button></div>`}
          <div class="dyrow"><button class="ic" data-cadence title="Open Cadence" aria-label="Open Cadence">${li('external', 16)}</button></div></section></aside></div>`)
      if (keep?.sel) { const n = el.querySelector<HTMLInputElement>(keep.sel); n?.focus(); if (keep.pos != null && n && 'setSelectionRange' in n && ['text', 'textarea', 'search'].includes(n.type)) n.setSelectionRange(keep.pos, keep.pos) }
    }
    /** Close: send everything to Cadence, then move unfinished work to tomorrow (Cadence carries it forward itself the next morning). */
    const closeDay = async () => {
      if (cad.ok) await submit(); if (cad.ok && day.items.some((i) => i.err)) { say('Fix the red lines first, or Reopen later.'); return }
      const open = day.items.filter((i) => i.status === 'planned' || i.status === 'doing'), nd = new Date(date + 'T12:00'); nd.setDate(nd.getDate() + 1); const next = ymd(nd)
      const tom = await readDay(next); if (!tom) { say('Tomorrow could not be read, so the day was not closed. Try again.'); return }
      const ex = new Set(tom.items.map((i) => i.ref ?? i.title)); open.forEach((i) => { if (!ex.has(i.ref ?? i.title)) tom.items.push({ ...i, id: uid(), cid: undefined, carry: i.cid, dirty: true, err: undefined, status: 'planned' }) })
      if (!(await putDay(next, tom))) { say('Tomorrow could not be saved, so the day was not closed. Try again.'); return }
      day.moved = [...(day.moved ?? []), ...open.map((i) => i.cid).filter((x): x is string => !!x)]; day.items = day.items.filter((i) => !open.includes(i)); day.closed = true; save(); draw()
      say(`Day closed. ${open.length} unfinished item(s) moved to tomorrow.`)
    }
    const find = (id?: string) => day.items.find((i) => i.id === id)
    const addSug = (ref: string) => { const s = suggestions().find((x) => x.ref === ref); if (s) day.items.push(s) }

    el.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.hasAttribute('data-rmt') && t.value) { const i = find(t.closest<HTMLElement>('li')?.dataset.id); if (i) { const [hh, mm] = t.value.split(':').map(Number), n = new Date(); n.setHours(hh!, mm!, 0, 0); if (n.getTime() <= Date.now()) n.setDate(n.getDate() + 1); i.remindAt = n.getTime(); i.reminded = false; save(); draw(); say('Reminder set for ' + n.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.') } return } const f = t.dataset.f; if (!f) return; const i = find(t.closest<HTMLElement>('li')?.dataset.id); if (!i) return; touch(i); if (f === 'h') i.h = Math.max(0.25, +t.value || 0.25); else if (f === 'act') i.act = Math.max(0.25, +t.value || 0.25); else (i as unknown as Record<string, string>)[f] = t.value; save(); draw() })
    el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.matches('[data-said]')) { said = (t as unknown as HTMLTextAreaElement).value; return } if (t.dataset.goal !== undefined) { day.goal = t.value; save(); return } const f = t.dataset.f; if (f === 'title' || f === 'note') { const i = find(t.closest<HTMLElement>('li')?.dataset.id); if (i) { (i as unknown as Record<string, string>)[f] = t.value; touch(i); save() } } })
    el.addEventListener('submit', (e) => { e.preventDefault(); const f = e.target as HTMLFormElement, fd = new FormData(f), title = String(fd.get('t') ?? '').trim(); if (!title) return; day.items.push({ id: uid(), title, cat: String(fd.get('c')), h: +String(fd.get('h')), status: 'planned', dirty: true, unplanned: cad.locked || undefined }); fresh = day.items[day.items.length - 1]!.id; (f.elements.namedItem('t') as HTMLInputElement).value = ''; save(); draw(); el.querySelector<HTMLElement>(`li[data-id="${fresh}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.querySelector<HTMLInputElement>('.dyadd input')?.focus() })
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; const d = b.dataset
      if (d.st) { const i = find(d.id ?? b.closest<HTMLElement>('li')?.dataset.id); if (i) { i.status = d.st as Status; if (i.status === 'done' && i.act == null) i.act = i.h; touch(i); save(); draw() } return }
      if (d.sug !== undefined) { addSug(d.sug); save(); draw(); return }
      if (d.plan !== undefined) { const cap = capacity(); let used = totals().planned; for (const s of suggestions()) { if (used + s.h > cap + 0.01) continue; day.items.push(s); used += s.h } save(); draw(); say(`Planned up to ${fmt(cap)}. Change anything you like.`); return }
      if (d.close !== undefined) { void closeDay(); return }
      if (d.tell !== undefined) { void tell(d.tell === 'set'); return }
      if (d.mic !== undefined) { listen(); return }
      if (d.undo !== undefined && undo) { day.goal = undo.goal; day.items = undo.items; undo = null; save(); draw(); say('Back to how it was.'); return }
      if (d.start !== undefined) { void startDay(); return }
      if (d.overyes !== undefined) { void (lockAsk ? startDay() : submit()); return }
      if (d.overno !== undefined) { overAsk = false; lockAsk = false; draw(); return }
      if (d.ins !== undefined) { const at = +d.ins; const it: Item = { id: uid(), title: '', cat: cats()[0] ?? 'Development', h: 0.5, status: 'planned', dirty: true, unplanned: cad.locked || undefined }; day.items.splice(Math.min(at, day.items.length), 0, it); fresh = it.id; save(); draw(); el.querySelector<HTMLInputElement>(`li[data-id="${it.id}"] .dyt`)?.focus(); return }
      if (d.rm !== undefined) { const i = find(b.closest<HTMLElement>('li')?.dataset.id); if (i) { const n = new Date(); if (d.rm === '0') { i.remindAt = undefined; i.reminded = undefined } else { if (d.rm === 'lunch') n.setHours(12, 30, 0, 0); else if (d.rm === 'eod') n.setHours(17, 30, 0, 0); else n.setMinutes(n.getMinutes() + +d.rm); if (n.getTime() <= Date.now()) n.setTime(Date.now() + 15 * 60000); i.remindAt = n.getTime(); i.reminded = false } save(); draw(); if (i.remindAt) say('Reminder set for ' + new Date(i.remindAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.') } return }
      if (d.unp !== undefined) { const i = find(b.closest<HTMLElement>('li')?.dataset.id); if (i) { i.unplanned = !i.unplanned; touch(i); save(); draw() } return }
      if (d.startno !== undefined) { lockAsk = false; draw(); return }
      if (d.submit !== undefined) { void submit(); return }
      if (d.reopen !== undefined) { day.closed = false; save(); draw(); return }
      if (d.copy !== undefined) { const txt = cadenceText(); navigator.clipboard?.writeText(txt).then(() => say('Copied. Paste it into Cadence.')).catch(() => { el.querySelector<HTMLElement>('.dycad')?.removeAttribute('hidden'); say('Select the text above and copy it.') }); return }
      if (d.cadence !== undefined) { const u = (org()?.sources?.find((s) => s.id === 'cadence') as { url?: string } | undefined)?.url; if (u) window.open(u, '_blank', 'noopener'); else dispatchEvent(new CustomEvent('cortex:setup', { detail: 'conn' })); return }
      if (d.prevday !== undefined || d.nextday !== undefined || d.today !== undefined) { if (busy) { say('Wait until Cadence has answered, then change the day.'); return } const x = new Date(date + 'T12:00'); if (d.today === undefined) x.setDate(x.getDate() + (d.nextday !== undefined ? 1 : -1)); flush(); date = d.today !== undefined ? ymd(new Date()) : ymd(x); void load() }
    })
    const onDay = (e: Event) => { if ((e as CustomEvent).detail?.date === date) void load() }; addEventListener('cortex:day', onDay); const cadPoll = window.setInterval(() => { if (!document.hidden) void pull() }, 60000); void load(); void loadCad(); const off = store.on('org', () => { if (!el.contains(document.activeElement) || !(document.activeElement as HTMLElement).matches('input,select,textarea')) draw() })
    return { unmount() { flush(); gone = true; rec?.cancel(); clearInterval(cadPoll); removeEventListener('cortex:day', onDay); if (typeof off === 'function') off(); el.remove() } }
  },
})
