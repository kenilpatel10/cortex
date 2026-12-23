import { patch } from '../ui/patch'
import gsap from 'gsap'
import { store } from '../core/store'
import { metrics, presenceText } from '../core/metrics'
import { esc, h } from '../ui/dom'
import { register, type ViewCtx } from './registry'
import type { ShapeName } from '../particles/shapes'
import type { OrgSnapshot } from '../core/models'
import { REGIONS } from '../particles/shapes'
import { openEntity, type EntityKind } from '../ui/drawer'
import { anchorsFor } from './cosmos'
import { cosmosHtml, drawLinks, wireCosmos } from './cosmos'
import { headline, hotPeople, needsYou, reviewLinks, owedPRs } from '../core/intel'

const regionOf = (org: OrgSnapshot, teamId: string) => Math.max(0, org.teams.findIndex((t) => t.id === teamId)) % REGIONS

/**
 * Brain home: team lobes, member neurons, live synapses, hover label, click-to-zoom.
 * Graph and Cockpit reuse the HUD only (their own scenes land in Phases 6-7).
 */
function hudView(id: string, name: string, icon: string, shape: ShapeName, title: string, interactive: boolean) {
  register({
    id, name, icon, particleShape: shape, minGPU: 0, supportsMobile: true, roles: ['admin', 'lead', 'member', 'viewer'],
    mount({ root, engine }: ViewCtx) {
      const hud = h('div', 'hud'), tip = h('div', 'glass tip'), labels = h('div', 'nlabels'), focusUi = h('div', 'focusui')
      tip.hidden = true; root.append(hud, tip, labels, focusUi)
      let focused = -1, hover = -1, lastTeamsKey = ''
      const org = () => store.get('org')

      let placed = ''
      const placeNeurons = () => {
        const o = org(); if (!o || !interactive) return
        const key = o.members.map((m) => m.id + m.presence).join() + o.prs.map((p) => p.id + p.status).join()
        if (key === lastTeamsKey) return; lastTeamsKey = key
        const team = new Map(o.teams.map((t) => [t.id, t])), hot = new Map(hotPeople(o, 99).map((x) => [x.id, x]))
        // dot colour = how they are doing: red has a blocked PR, amber owes many reviews, green active, grey quiet
        const state = (m: OrgSnapshot['members'][number]) => { const h = hot.get(m.id); return h ? (h.blocked ? '#ff5d6c' : '#ffb454') : m.presence === 'away' || m.presence === 'leave' ? '#8a96b8' : '#3ddc97' }
        const sg = JSON.stringify([o.members.map((m) => [m.id, m.teamId, m.role, m.presence, m.loadH, m.capacityH, state(m)]), o.teams.map((t) => t.accent), reviewLinks(o)]); if (sg === placed) return paintHot(); placed = sg
        engine.neurons.setMembers(o.members, (m) => regionOf(o, m.teamId), (m) => team.get(m.teamId)?.accent ?? '#6aa9ff', state)
        engine.neurons.setLinks(reviewLinks(o).map((l) => ({ a: l.a, b: l.b, color: l.tone === 'bad' ? '#ff5d6c' : '#ffb454', w: l.n })))
        paintHot()
      }

      const hotUi = h('div', 'nlabels'), cap = h('div', 'glass tourcap'); cap.hidden = true; root.append(hotUi, cap)
      let playing = false, tourTok = 0
      const paintHot = () => {
        const o = org(); if (!o) return
        patch(hotUi, hotPeople(o).map((x) => `<button class="nl hot ${x.tone}" data-m="${x.id}" data-hot="${x.id}" title="${esc(x.name + ': ' + x.reason)}"><i></i>${esc(x.name.split(' ')[0] ?? x.name)}<em>${x.blocked ? x.blocked + ' blocked' : x.owes + ' reviews'}</em></button>`).join(''))
      }
      const stopTour = () => { tourTok++; playing = false; cap.hidden = true; try { speechSynthesis.cancel() } catch { /* none */ } hotUi.querySelectorAll('.tour').forEach((e) => e.classList.remove('tour')); draw() }
      const say = (t: string) => new Promise<void>((res) => {
        cap.textContent = t; cap.hidden = false; let done = false; const fin = () => { if (!done) { done = true; res() } }
        setTimeout(fin, Math.max(3200, t.length * 62))
        try { const u = new SpeechSynthesisUtterance(t); u.onend = () => setTimeout(fin, 400); speechSynthesis.speak(u) } catch { /* silent tour */ }
      })
      const play = async () => {
        const o = org(); if (!o) return; if (playing) return stopTour()
        const tok = ++tourTok; playing = true; leave(); draw()
        const me = o.members.find((m) => m.name === o.me)?.id, steps = hotPeople(o, 5)
        await say(headline(o)); if (tok !== tourTok) return
        for (const x of steps) {
          hotUi.querySelectorAll('.tour').forEach((e) => e.classList.remove('tour')); hotUi.querySelector(`[data-hot="${x.id}"]`)?.classList.add('tour')
          if (me) engine.neurons.synapse(me, x.id, x.tone === 'bad' ? '#ff5d6c' : '#ffb454')
          await say(`${x.name}: ${x.reason}.`); if (tok !== tourTok) return
        }
        await say('That is where things stand. Open the full brief for every PR.'); if (tok === tourTok) stopTour()
      }
      const teamMembers = (o: OrgSnapshot, r: number) => o.members.filter((m) => regionOf(o, m.teamId) === r)
      const teamOwed = (o: OrgSnapshot, r: number) => teamMembers(o, r).reduce((n, m) => n + owedPRs(o, m).length, 0)
      const teamHelp = (o: OrgSnapshot, r: number) => { const ids = new Set(teamMembers(o, r).map((m) => m.id)), x = hotPeople(o, 99).find((q) => ids.has(q.id)); return x ? `${x.name.split(' ')[0]} (${x.reason})` : '' }
      const draw = () => {
        const o = org(); if (!o) return
        const m = metrics(o)
        engine.setActivity(m.teams.map((t) => t.activity))
        engine.setUrgency(Math.min(1, (m.blocked + m.failedBuilds) / 12))
        engine.setTeamColors(o.teams.map((t) => t.accent))
        placeNeurons()
        const keep = hud.querySelector<HTMLInputElement>('#hin'), kv = keep?.value ?? '', had = keep && document.activeElement === keep
        patch(hud, focused >= 0 ? '' : cosmosHtml(o))
        const hin = hud.querySelector<HTMLInputElement>('#hin'); if (hin && kv) hin.value = kv; if (hin && had) hin.focus({ preventScroll: true })

      }

      // --- hover label + click to zoom (brain only) ---
      const showTip = (r: number, x: number, y: number) => {
        const o = org(); if (!o || r < 0) { tip.hidden = true; return }
        const t = o.teams[r], tm = metrics(o).teams[r]; if (!t || !tm) { tip.hidden = true; return }
        tip.style.setProperty('--ac', t.accent)
        tip.innerHTML = `<b><i></i>${esc(t.name)}</b><div class="ring" style="--h:${Math.round(tm.health * 100)}"><em>${Math.round(tm.health * 100)}</em></div><dl><dt>Sprint health</dt><dd>${Math.round(tm.health * 100)}%</dd><dt>Open PRs</dt><dd>${tm.openPRs}</dd><dt>Blockers</dt><dd class="${tm.blocked ? 'bad' : ''}">${tm.blocked}</dd><dt>Active</dt><dd>${tm.online}/${tm.members}</dd></dl>`
        tip.hidden = false; tip.style.transform = `translate(${Math.min(x + 18, innerWidth - 230)}px,${Math.min(y + 14, innerHeight - 160)}px)`
      }
      const hitNeuron = (x: number, y: number): string => { let best = '', bd = 14; for (const n of engine.neurons.list) { const p = engine.project(n.pos); if (!p.front) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = n.id } } return best }
      const showMember = (id: string, x: number, y: number) => {
        const o = org(), m = o?.members.find((q) => q.id === id); if (!o || !m) { tip.hidden = true; return }
        const t = o.teams.find((q) => q.id === m.teamId)
        tip.style.setProperty('--ac', t?.accent ?? '#6aa9ff'); tip.innerHTML = `<b><i></i>${esc(m.name)}</b><dl><dt>Team</dt><dd>${esc(t?.name ?? '')}</dd><dt>Activity</dt><dd>${presenceText(o, m.presence)}</dd><dt>Open PRs</dt><dd>${o.prs.filter((p) => p.authorId === id).length}</dd></dl><p class="note">Click to open</p>`
        tip.hidden = false; tip.style.transform = `translate(${Math.min(x + 18, innerWidth - 230)}px,${Math.min(y + 14, innerHeight - 150)}px)`
      }
      let hoverN = ''
      const setHover = (r: number, x = 0, y = 0) => { if (r !== hover) { hover = r; engine.hoverRegion(r); engine.canvas.style.cursor = r >= 0 ? 'pointer' : 'grab' } showTip(r, x, y) }
      let down = { x: 0, y: 0 }
      const onMove = (e: PointerEvent) => {
        if (focused >= 0 || e.buttons) { if (e.buttons) { setHover(-1); hoverN = '' } return }
        const n = hitNeuron(e.clientX, e.clientY)
        if (n) { hoverN = n; setHover(-1); showMember(n, e.clientX, e.clientY); engine.canvas.style.cursor = 'pointer'; return }
        hoverN = ''; setHover(engine.pickRegion(e.clientX, e.clientY), e.clientX, e.clientY)
      }
      const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY } }
      const onUp = (e: PointerEvent) => { if (focused >= 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return; const n = hitNeuron(e.clientX, e.clientY); if (n) { const o = org(), mm = o?.members.find((q) => q.id === n); if (mm && o) { const r = regionOf(o, mm.teamId); tip.hidden = true; enter(r); openMember(n) } return } const r = engine.pickRegion(e.clientX, e.clientY); if (r >= 0) enter(r) }
      const onLeave = () => { hoverN = ''; setHover(-1); tip.hidden = true }

      // --- focus mode: team zoomed, members as labelled neurons ---
      const enter = (r: number) => {
        const o = org(); if (!o || !interactive) return
        focused = r; setHover(-1); engine.focusRegion(r); draw()
        const t = o.teams[r]!, ms = o.members.filter((m) => regionOf(o, m.teamId) === r)
        focusUi.innerHTML = `<div class="glass fpanel boot" style="--ac:${t.accent}"><button class="back" data-back>← All teams <kbd>Esc</kbd></button><h2><i></i>${esc(t.name)}</h2><button class="teamlink" data-team="${esc(t.id)}">Team health, PRs and people →</button>${teamCommand(o, r)}<h4>People</h4><ul>${ms.map((m) => `<li><button data-m="${m.id}"><span class="pr ${m.presence}"></span>${esc(m.name)}<small>${m.role === 'lead' ? 'lead · ' : ''}${presenceText(o, m.presence)}</small></button></li>`).join('')}</ul></div><div class="glass mcard" hidden></div>`
        labels.innerHTML = ms.map((m) => `<button class="nl ${m.presence}" data-m="${m.id}" style="--ac:${t.accent}">${esc(m.name)}</button>`).join('')
      }
      /** What a lead needs about one team: the numbers, who needs help and why, and the PRs that are stuck. All counts come from the same helpers as the brief. */
      const teamCommand = (o: OrgSnapshot, r: number) => {
        const tm = metrics(o).teams[r]!, ids = new Set(teamMembers(o, r).map((m) => m.id)), hot = hotPeople(o, 99).filter((x) => ids.has(x.id)).slice(0, 4)
        const blocked = o.prs.filter((p) => ids.has(p.authorId) && p.status === 'blocked').sort((a, b) => b.ageDays - a.ageDays).slice(0, 4)
        const k = (l: string, v: number, c = '') => `<div class="k ${c}"><b>${v}</b><span>${l}</span></div>`
        return `<div class="kp">${k('Open PRs', tm.openPRs)}${k('Blocked', tm.blocked, tm.blocked ? 'bad' : '')}${k('Reviews owed', teamOwed(o, r), teamOwed(o, r) >= 6 ? 'warn' : '')}${k('Active', tm.online)}</div>` +
          `<h4>Needs help</h4>${hot.length ? `<ul class="need">${hot.map((x) => `<li><button data-m="${x.id}" class="${x.tone}"><i></i>${esc(x.name)}<small>${esc(x.reason)}</small></button></li>`).join('')}</ul>` : '<p class="ok">Nobody needs help right now.</p>'}` +
          (blocked.length ? `<h4>Blocked PRs</h4><ul class="need">${blocked.map((p) => `<li><button data-ev="pr:${esc(p.id)}" class="bad"><i></i>#${esc(p.id)} ${esc(p.title.slice(0, 44))}<small>${esc(p.blockReason ?? 'blocked')} · ${p.ageDays}d</small></button></li>`).join('')}</ul>` : '')
      }
      const leave = () => { if (focused < 0) return; focused = -1; engine.focusRegion(-1); focusUi.innerHTML = ''; labels.innerHTML = ''; draw() }
      const openMember = (id: string) => {
        const o = org(), m = o?.members.find((x) => x.id === id); if (!o || !m) return
        store.set('selection', { kind: 'member', id })
        const card = focusUi.querySelector<HTMLElement>('.mcard'); if (!card) return
        const prs = o.prs.filter((p) => p.authorId === id), its = o.items.filter((i) => i.assigneeId === id)
        card.innerHTML = `<b>${esc(m.name)}</b><span class="role">${m.role} · ${presenceText(o, m.presence)}</span><dl><dt>Open PRs</dt><dd>${prs.length}</dd><dt>Work items</dt><dd>${its.length}</dd><dt>Load</dt><dd>${m.loadH.toFixed(1)}h / ${m.capacityH}h</dd></dl><button class="go" data-ws="${id}">Open workspace</button><button class="go ghost" data-det="${id}">Details</button>`
        card.hidden = false
      }
hud.addEventListener('submit', (e) => { e.preventDefault(); const i = hud.querySelector<HTMLInputElement>('#hin'); if (i?.value.trim()) { dispatchEvent(new CustomEvent('cortex:ask', { detail: i.value })); i.value = '' } })
      let hotCard = -1; wireCosmos(hud, (k) => { hotCard = k; const o = org(), me = o?.members.find((m) => m.name === o.me)?.id; if (k >= 0 && o && me) { const ids = anchorsFor(o)[k] ?? []; ids.filter((x) => x !== me).slice(0, 3).forEach((x) => engine.neurons.synapse(me, x, '#6aa9ff')) } })
            const onClick = (e: Event) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>('[data-hx],[data-r],[data-back],[data-m],[data-det],[data-ws],[data-card],[data-team],[data-ev],[data-brief],[data-play]'); if (!t) return
        if (t.dataset.hx) return openEntity('member', t.dataset.hx)
        if (t.dataset.brief !== undefined) return void dispatchEvent(new CustomEvent('cortex:brief'))
        if (t.dataset.play !== undefined) return void play()
        if (t.dataset.hot) { const o = org(), mm = o?.members.find((q) => q.id === t.dataset.hot); if (mm && o) { enter(regionOf(o, mm.teamId)); openMember(mm.id); return } }
        if (t.dataset.card) { const [k, ...r] = t.dataset.card.split(':'); return void dispatchEvent(new CustomEvent(k === 'view' ? 'cortex:view' : 'cortex:ask', { detail: r.join(':') })) }
        if (t.dataset.team) return openEntity('team', t.dataset.team)
        if (t.dataset.ev) { const [k, ...r] = t.dataset.ev.split(':'); return openEntity(k as EntityKind, r.join(':')) }
        if (t.dataset.r !== undefined) enter(+t.dataset.r)
        else if (t.dataset.back !== undefined) leave()
        else if (t.dataset.m) openMember(t.dataset.m)
        else if (t.dataset.det) openEntity('member', t.dataset.det)
        else if (t.dataset.ws) dispatchEvent(new CustomEvent('cortex:open-workspace', { detail: t.dataset.ws }))
      }
      const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (playing) stopTour(); else leave() } }

      // --- neuron label positions follow the rotating brain ---
      engine.onFrame = () => {
        hotUi.style.display = focused < 0 ? '' : 'none'
        if (focused < 0) drawLinks(hud, org() ?? undefined, (id) => { const n = engine.neurons.get(id); if (!n) return null; const p = engine.project(n.pos); return p }, hotCard)
        if (focused < 0) { hotUi.querySelectorAll<HTMLElement>('.nl').forEach((el) => { const n = engine.neurons.get(el.dataset.m!); if (!n) return; const p = engine.project(n.pos); el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,16px)`; el.style.opacity = p.front ? '1' : '0.15'; el.style.pointerEvents = p.front ? 'auto' : 'none' }); return }
        labels.querySelectorAll<HTMLElement>('.nl').forEach((el) => {
          const n = engine.neurons.get(el.dataset.m!); if (!n) return
          const p = engine.project(n.pos); el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,14px)`; el.style.opacity = p.front ? '1' : '0'
        })
      }

      // --- live events: synapse between people, ripple through the team region ---
      const offAct = store.on('activity', (list) => {
        const e = list[0]; const o = org(); if (!e || !o || !interactive || store.get('view') !== id) return
        const reg = e.teamId ? regionOf(o, e.teamId) : -1
        if (e.type === 'pr.merged') { if (reg >= 0) engine.pulse(reg, 1) }
        else if (e.actorId && e.peerId) engine.neurons.synapse(e.actorId, e.peerId, e.type === 'build.failed' ? '#ff5d6c' : '#6aa9ff')
        const feed = hud.querySelector('.feed') ?? hud.appendChild(h('div', 'feed'))
        const o2 = org(); feed.innerHTML = list.slice(0, 4).map((x) => { const pr = x.targetId && o2?.prs.some((p) => p.id === x.targetId) ? 'pr:' + x.targetId : x.actorId ? 'member:' + x.actorId : ''; return `<button class="glass ev ${x.type}" ${pr ? `data-ev="${esc(pr)}"` : ''}>${esc(x.text)}</button>` }).join('')
      })

      // after the wake-up: numbers count up and the headline types itself in
      const flourish = () => {
        if (store.get('view') !== id || store.get('settings').anim === 'off') return
        hud.querySelectorAll<HTMLElement>('.sat b').forEach((b) => { const to = +(b.textContent ?? 0); if (!to) return; const o = { v: 0 }; gsap.to(o, { v: to, duration: 1.1, ease: 'power2.out', onUpdate: () => { b.textContent = String(Math.round(o.v)) } }) })
        const p = hud.querySelector<HTMLElement>('.verdict'); if (p) { const full = p.textContent ?? ''; let i = 0; p.textContent = ''; const t = setInterval(() => { i += 2; p.textContent = full.slice(0, i); if (i >= full.length) clearInterval(t) }, 16) }
      }
      addEventListener('cortex:flourish', flourish)
      draw(); const offOrg = store.on('org', draw)
      if (interactive) { engine.canvas.addEventListener('pointermove', onMove); engine.canvas.addEventListener('pointerdown', onDown); engine.canvas.addEventListener('pointerup', onUp); engine.canvas.addEventListener('pointerleave', onLeave); addEventListener('keydown', onKey) }
      root.addEventListener('click', onClick)
      return {
        unmount() {
          offOrg(); offAct(); removeEventListener('cortex:flourish', flourish); root.removeEventListener('click', onClick); removeEventListener('keydown', onKey)
          engine.canvas.removeEventListener('pointermove', onMove); engine.canvas.removeEventListener('pointerdown', onDown); engine.canvas.removeEventListener('pointerup', onUp); engine.canvas.removeEventListener('pointerleave', onLeave)
          engine.onFrame = undefined; engine.hoverRegion(-1); if (focused >= 0) engine.focusRegion(-1); engine.canvas.style.cursor = ''
          stopTour(); hud.remove(); tip.remove(); labels.remove(); focusUi.remove(); hotUi.remove(); cap.remove()
        },
      }
    },
  })
}
hudView('brain', 'Brain', 'brain', 'brain', 'Engineering org', true)
