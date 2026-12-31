import { store, type Settings } from '../core/store'
import { views } from '../views/registry'
import { h } from './dom'
import { li } from './lucide'
import { phone, pullPhone, type Phone } from '../core/phone'
import { clapOn, setClap } from '../voice/voice'

/** Preferences: a small panel from the gear at the top right (or the "," key). Stored in this browser only. */
export function mountPrefs(app: HTMLElement, onChange: (key: 'home' | 'anim' | 'hide' | 'bars' | 'side', s: Settings) => void): void {
  const btn = h('button', 'preftop', li('settings', 18)); btn.title = 'Preferences ( , )'; btn.setAttribute('aria-label', 'Preferences')
  const panel = h('section', 'prefs'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Preferences')
  app.append(btn, panel)
  const opt = (key: 'home' | 'anim', value: string, title: string, sub: string, ic: string) => {
    const on = (store.get('settings')[key] ?? (key === 'home' ? '3d' : 'full')) === value
    return `<button class="popt" role="radio" aria-checked="${on}" data-key="${key}" data-val="${value}"><i>${li(ic, 18)}</i><span><b>${title}</b><small>${sub}</small></span><em>${on ? li('check', 15) : ''}</em></button>`
  }
  let clapErr = '', ph: Phone | null = null, phT = 0
  const phoneHtml = () => `<h4>Phone</h4><button class="popt" role="switch" aria-checked="${!!ph?.on}" data-ph="on"><i>${li('link', 18)}</i><span><b>Connect my phone</b><small>${ph?.error ? ph.error : 'Ask Cortex, steer jobs and Claude sessions, tickets, pull requests, your day, water and notes'}</small></span><em>${ph?.on ? li('check', 15) : ''}</em></button>${ph?.on ? `<div class="phx"><button class="act pri" data-ph="pair">Pair a phone</button><button class="act" data-ph="steps">Connection steps</button>${ph.phones.length ? `<p>Connected: ${ph.phones.map((x) => x.name).join(', ')}</p><button class="act" data-ph="forget">Disconnect phones</button>` : ''}</div><button class="popt" role="switch" aria-checked="${!!ph.desk}" data-ph="desk"><i>${li('zap', 18)}</i><span><b>Use the screen from the phone</b><small>A connected phone can start a task on this computer's screen, see its steps in words, stop it, and answer when it asks. One picture of the screen is sent only when you tap “Show me” there, and is not kept. Passwords and codes stay refused, and sending, deleting and paying wait for your answer</small></span><em>${ph.desk ? li('check', 15) : ''}</em></button>` : ''}`
  const phTick = async () => { const was = ph?.phones.length; ph = await pullPhone(); if (!panel.hidden && was !== ph?.phones.length) draw() }
  const draw = () => {
    panel.innerHTML = `<header><b>Preferences</b><button data-x aria-label="Close">${li('x', 15)}</button></header>
      <button class="popt psetup" data-setup><i>${li('link', 18)}</i><span><b>Setup and connections</b><small>Your name, TFS, Cadence, Agent OS, projects, team areas</small></span><em>${li('chevron', 15)}</em></button>
      <h4>Interface</h4><div role="radiogroup" aria-label="Interface">${opt('home', '3d', '3D', 'The living brain and particle effects', 'brain')}${opt('home', 'lean', 'Lean', 'Flat, calm screens with a welcome home. Light on the computer', 'grid')}</div>
      <h4>Working screens</h4>${((on: boolean) => `<button class="popt" role="switch" aria-checked="${on}" data-bars><i>${li('full', 18)}</i><span><b>Use the whole window</b><small>${on ? 'The bars slide away. Move the pointer to the side for the navigation, to the top for the rest' : 'The bars always stay on screen'}</small></span><em>${on ? li('check', 15) : ''}</em></button>`)(store.get('settings').bars !== 'show')}${((r: boolean) => `<button class="popt" role="switch" aria-checked="${r}" data-side><i>${li('full', 18)}</i><span><b>Navigation at the right</b><small>${r ? 'Turn this off to have it at the left' : 'It stands at the left now'}</small></span><em>${r ? li('check', 15) : ''}</em></button>`)(store.get('settings').side !== 'left')}
      <h4>3D screens</h4>${views().filter((v) => v.own3d && !v.fallback && !v.parked).map((v) => { const on = !(store.get('settings').hide ?? []).includes(v.id); return `<button class="popt" role="switch" aria-checked="${on}" data-hide="${v.id}"><i>${li('layers', 18)}</i><span><b>${v.name}</b><small>${on ? 'In the navigation. Drawn in 3D while you are on it' : 'Off: not in the navigation, never drawn'}</small></span><em>${on ? li('check', 15) : ''}</em></button>` }).join('')}
      <h4>Motion</h4><div role="radiogroup" aria-label="Motion">${opt('anim', 'full', 'Full', 'All transitions', 'sparkles')}${opt('anim', 'reduced', 'Reduced', 'Calmer, shorter', 'activity')}${opt('anim', 'off', 'Off', 'Nothing moves on its own', 'moon')}</div>
      <h4>Voice</h4><button class="popt" role="switch" aria-checked="${clapOn()}" data-clap><i>${li('mic', 18)}</i><span><b>Clap twice to talk</b><small>${clapErr || 'Keeps the microphone on. Sound is checked on this computer, never saved or sent'}</small></span><em>${clapOn() ? li('check', 15) : ''}</em></button>${phoneHtml()}`
  }
  const toggle = (show = panel.hidden) => { panel.hidden = !show; clearInterval(phT); if (show) { draw(); void pullPhone().then((p) => { ph = p; draw() }); phT = window.setInterval(() => void phTick(), 3000) } }
  btn.onclick = () => toggle()
  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return
    if ('x' in b.dataset) return toggle(false)
    if ('setup' in b.dataset) { toggle(false); dispatchEvent(new CustomEvent('cortex:setup')); return }
    if (b.dataset.ph === 'steps') { toggle(false); dispatchEvent(new CustomEvent('cortex:setup', { detail: 'phone' })); return }
    if (b.dataset.ph === 'pair') { toggle(false); dispatchEvent(new CustomEvent('cortex:pair')); return }
    if (b.dataset.ph) { const k = b.dataset.ph; void phone(k === 'on' ? { on: !ph?.on } : k === 'work' ? { work: !ph?.work } : k === 'desk' ? { desk: !ph?.desk } : { forget: true }).then((p) => { ph = p; draw(); void pullPhone() }); return }
    if ('clap' in b.dataset) { void setClap(!clapOn()).then((e2) => { clapErr = e2 ?? ''; draw() }); return }
    if ('side' in b.dataset) { const s: Settings = { ...store.get('settings'), side: store.get('settings').side === 'left' ? 'right' : 'left' }; store.set('settings', s); draw(); onChange('side', s); return }
    if ('bars' in b.dataset) { const s: Settings = { ...store.get('settings'), bars: store.get('settings').bars === 'show' ? 'hide' : 'show' }; store.set('settings', s); draw(); onChange('bars', s); return }
    if (b.dataset.hide) { const id = b.dataset.hide, was = store.get('settings').hide ?? [], s = { ...store.get('settings'), hide: was.includes(id) ? was.filter((x) => x !== id) : [...was, id] }; store.set('settings', s); draw(); onChange('hide', s); return }
    const key = b.dataset.key as 'home' | 'anim'; if (!key) return
    const s = { ...store.get('settings'), [key]: b.dataset.val } as Settings
    store.set('settings', s); draw(); onChange(key, s)
  })
  addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement
    if (e.key === 'Escape' && !panel.hidden) return toggle(false)
    if (e.key === ',' && !e.metaKey && !e.ctrlKey && !e.altKey && !t.matches?.('input,textarea,select') && !t.isContentEditable) { e.preventDefault(); toggle() }
  })
  addEventListener('cortex:prefs', () => toggle(true))
  addEventListener('cortex:setpref', ((e: CustomEvent<{ key: 'home' | 'anim'; value: string }>) => { const { key, value } = e.detail; const s = { ...store.get('settings'), [key]: value } as Settings; store.set('settings', s); if (!panel.hidden) draw(); onChange(key, s) }) as EventListener)
  document.addEventListener('pointerdown', (e) => { const t = e.target as HTMLElement; if (!panel.hidden && !e.composedPath().includes(panel) && !t.closest('.preftop')) toggle(false) })
}
