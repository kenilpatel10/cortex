import { patch } from './patch'
import { store } from '../core/store'
import { copy } from '../core/actions'
import { esc, h } from './dom'

/** Source health: what is live, what is stale, what is off, and the exact fix. Opened from the sync pill. */
export function mountConnections(parent: HTMLElement, pill: HTMLElement, refresh: () => Promise<void>) {
  const pop = h('div', 'conn glass'); pop.hidden = true; parent.appendChild(pop)
  const draw = () => {
    const o = store.get('org'), s = o?.sources ?? []
    patch(pop, `<header><b>Connections</b><button data-refresh>Refresh now</button></header>` + (o?.source === 'mock' ? '<p class="warn">Cortex cannot reach its helper program, so this is sample data. Close Cortex and open it again.</p>' : '') +
      s.map((x) => `<div class="src ${x.state}"><i></i><div><b>${esc(x.name)}</b><span>${esc(x.detail)}</span>${x.fix ? `<code data-copy="${esc(x.fix)}" title="Click to copy">${esc(x.fix)}</code>` : ''}</div>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">open ↗</a>` : ''}</div>`).join(''))
  }
  pill.addEventListener('click', () => { pop.hidden = !pop.hidden; draw() })
  pop.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement
    if (t.dataset.refresh !== undefined) { t.textContent = 'Refreshing…'; await refresh(); draw() }
    else if (t.dataset.copy) { await copy(t.dataset.copy); t.classList.add('copied') }
  })
  addEventListener('keydown', (e) => { if (e.key === 'Escape') pop.hidden = true })
  store.on('org', () => { if (!pop.hidden) draw() })
}
