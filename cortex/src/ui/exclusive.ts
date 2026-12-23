import { closeDrawer } from './drawer'
import { close as closeAssistant } from './assistant'

/** One panel at a time: when the detail drawer, the bell, the assistant, the quick log, the palette or the connections popup opens, the others close. */
const PANELS: Record<string, (e: HTMLElement) => void> = {
  drawer: () => closeDrawer(),
  asst: () => closeAssistant(),
  npanel: (e) => { e.hidden = true },
  hubp: (e) => { e.hidden = true },
  qback: (e) => { e.hidden = true },
  pback: (e) => { e.hidden = true },
  conn: (e) => { e.hidden = true },
  hback: (e) => { e.hidden = true },
}
const kind = (e: Element) => Object.keys(PANELS).find((k) => e.classList.contains(k))
export function mountExclusive(): void {
  const seen = new WeakMap<Element, boolean>()
  const open = (e: Element) => !(e as HTMLElement).hidden
  new MutationObserver((muts) => {
    for (const m of muts) {
      const t = m.target as HTMLElement, k = kind(t); if (!k) continue
      const now = open(t), was = seen.get(t) ?? false; seen.set(t, now)
      if (now && !was) document.querySelectorAll<HTMLElement>(Object.keys(PANELS).map((c) => '.' + c).join(',')).forEach((o) => { const ok = kind(o); if (o !== t && ok && open(o)) PANELS[ok]!(o) })
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] })
}
