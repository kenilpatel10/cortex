import { readDay, saveDay, ymd, fmt } from './dayapi'
import { prefs, pushLocal } from './notify'

/**
 * Task reminders and day nudges, from My Day.
 *  - A line can have its own reminder time (the bell on the line). When it passes and the line is not done, you are told once.
 *  - Nudges (can be turned off in the bell panel): plan your day in the morning, check what is still open after lunch and mid-afternoon,
 *    close your day at the end. Each fires once a day, and only near its time, so opening Cortex late does not replay the morning.
 */
const SLOTS: { kind: 'plan' | 'lunch' | 'late' | 'close'; h: number; m: number }[] = [{ kind: 'plan', h: 9, m: 30 }, { kind: 'lunch', h: 13, m: 30 }, { kind: 'late', h: 16, m: 0 }, { kind: 'close', h: 17, m: 45 }]
const WINDOW = 90 * 60 * 1000
const fired = (k: string) => { try { return localStorage.getItem('cortex.nudge.' + k) === '1' } catch { return true } }
const mark = (k: string) => { try { localStorage.setItem('cortex.nudge.' + k, '1') } catch { /* ignore */ } }

async function tick() {
  const now = new Date(), date = ymd(now), day = await readDay(date); if (!day) return // the bridge is away: the next tick tries again
  // 1. line reminders
  let changed = false
  for (const i of day.items) if (i.remindAt && !i.reminded && i.remindAt <= Date.now() && i.status !== 'done' && i.status !== 'dropped') {
    i.reminded = true; changed = true
    pushLocal({ type: 'reminder.task', tone: 'warn', title: 'Reminder: ' + i.title, body: `${i.cat} · ${fmt(i.h)}${i.status === 'doing' ? ' · in progress' : ''}. Open My Day to update it.` })
  }
  if (changed) { await saveDay(day); window.dispatchEvent(new CustomEvent('cortex:day', { detail: { date } })) }
  // 2. nudges
  if (!prefs().nudges || now.getDay() === 0 || now.getDay() === 6) return
  const open = day.items.filter((i) => i.status === 'planned' || i.status === 'doing'), done = day.items.filter((i) => i.status === 'done')
  const hoursLeft = open.reduce((s, i) => s + i.h, 0)
  for (const sl of SLOTS) {
    const at = new Date(now); at.setHours(sl.h, sl.m, 0, 0); const k = `${date}.${sl.kind}`
    if (now.getTime() < at.getTime() || now.getTime() - at.getTime() > WINDOW || fired(k)) continue
    mark(k)
    if (sl.kind === 'plan' && !day.items.some((i) => i.status !== 'dropped')) pushLocal({ type: 'reminder.plan', tone: 'info', title: 'Plan your day', body: 'Nothing is planned yet. Tell My Day what today is about, or press Plan my day.' })
    else if ((sl.kind === 'lunch' || sl.kind === 'late') && open.length) pushLocal({ type: 'reminder.check', tone: 'info', title: `${open.length} task${open.length === 1 ? '' : 's'} still open`, body: `${fmt(hoursLeft)} of work left${done.length ? `, ${done.length} done so far` : ''}. Log anything you finished with Log (L).` })
    else if (sl.kind === 'close' && !day.closed && day.items.length) pushLocal({ type: 'reminder.close', tone: 'warn', title: 'Time to close your day', body: `${done.length} done, ${open.length} still open. Close the day so Cadence has your hours and the rest moves to tomorrow.` })
  }
}

export function startReminders() {
  setTimeout(() => void tick(), 4000); setInterval(() => void tick(), 45000)
  addEventListener('cortex:day', () => { /* the next tick reads the fresh file */ })
}
