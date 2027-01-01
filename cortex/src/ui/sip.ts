import { later, laterWater, drink, water } from '../core/water'

/**
 * The drink reminder, the same in Cortex and at the notch over any other app: a small drop sips from its glass and waits.
 * "I drank one": it drinks the glass empty and fills up itself. "Later": it flies back into the notch, where a small drop stays until it asks again.
 */
const CSS = `
.h2oc{position:relative;display:flex;flex-direction:column;align-items:center;gap:10px}.h2os{position:relative;width:170px;height:132px}.h2os svg{display:block;width:170px;height:132px;overflow:visible}
.h2ox{text-align:center;display:grid;gap:2px;font-family:Inter,system-ui,sans-serif}.h2ox b{font-size:17px;font-weight:600;color:#fff}.h2ox span{font-size:13px;color:#b9cdea}
.h2ob{display:flex;gap:8px;margin-top:4px;transition:opacity .2s}.h2ob button{all:unset;cursor:pointer;border-radius:99px;padding:8px 18px;font:500 13.5px Inter,system-ui,sans-serif;color:#dfe9fb;background:rgba(255,255,255,.1)}.h2ob button:hover{background:rgba(255,255,255,.18)}.h2ob .h2od{background:#4aa8ff;color:#04162e;font-weight:600}.h2ob .h2od:hover{background:#74bdff}.h2ob button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.h2oc.gulp .h2ob,.h2oc.away .h2ob{opacity:0;pointer-events:none}
.h2os svg *{transform-box:view-box}
.h2of{transform-origin:78px 112px;animation:h2of .9s .1s cubic-bezier(.35,0,.4,1) both}@keyframes h2of{from{transform:translateY(-150px) scale(.6,1.25)}55%{transform:translateY(0) scale(.92,1.1)}70%{transform:scale(1.14,.84)}85%{transform:scale(.96,1.05)}to{transform:none}}
.h2ow{transform-origin:78px 112px;animation:h2ow 3.2s 1.1s ease-in-out infinite}@keyframes h2ow{0%,100%{transform:rotate(-2.5deg)}50%{transform:rotate(2.5deg) translateY(-2px)}}
.h2ol{transition:transform 1s cubic-bezier(.3,1.3,.5,1)}.h2ov{animation:h2ov 2.6s linear infinite}@keyframes h2ov{to{transform:translateX(-40px)}}
.h2og{transform-origin:128px 82px;animation:h2og 5s 1.3s cubic-bezier(.5,0,.3,1) infinite}.h2oh{transform-origin:128px 82px;animation:h2oh 5s 1.3s cubic-bezier(.5,0,.3,1) infinite}
@keyframes h2og{0%,26%,78%,100%{transform:none}38%,66%{transform:translate(-20px,-6px) rotate(-58deg)}}@keyframes h2oh{0%,26%,78%,100%{transform:none}38%,66%{transform:rotate(58deg)}}
.h2oe{transform-origin:78px 74px;animation:h2oe 5s 1.3s infinite}@keyframes h2oe{0%,30%,74%,100%{transform:none}14%{transform:none}16%{transform:scaleY(.1)}18%{transform:none}37%,68%{transform:scaleY(.12)}}
.h2op{transform-origin:78px 112px}.h2op{animation:h2op 5s 1.3s ease-in-out infinite}@keyframes h2op{0%,40%,50%,60%,100%{transform:none}45%,55%{transform:scale(1.035,.97)}}
.h2oj{opacity:0}.h2oq{opacity:0}
.gulp .h2og{animation:h2oG 2.3s cubic-bezier(.5,0,.3,1) both}.gulp .h2oh{animation:h2oH 2.3s cubic-bezier(.5,0,.3,1) both}@keyframes h2oG{0%,100%{transform:none}14%{transform:translate(-20px,-6px) rotate(-58deg)}82%{transform:translate(-20px,-10px) rotate(-84deg)}}@keyframes h2oH{0%,100%{transform:none}14%{transform:rotate(58deg)}82%{transform:rotate(84deg)}}
.gulp .h2od2{animation:h2oD 1.7s .3s cubic-bezier(.4,0,.5,1) both}@keyframes h2oD{0%{transform:none}28%,36%{transform:translateY(10px)}60%,68%{transform:translateY(20px)}to{transform:translateY(40px)}}
.gulp .h2oe{animation:none;transform:scaleY(.12)}.gulp .h2op{animation:h2oP .55s .3s ease-in-out 3}@keyframes h2oP{50%{transform:scale(1.07,.94)}}
.glad .h2oe{opacity:0}.glad .h2oj{opacity:1}.glad .h2om{opacity:0}.glad .h2of{animation:h2oJ .8s cubic-bezier(.3,0,.4,1)}@keyframes h2oJ{0%{transform:none}18%{transform:scale(1.12,.86)}48%{transform:translateY(-16px) scale(.94,1.08)}76%{transform:scale(1.1,.9)}to{transform:none}}
.glad .h2oq{animation:h2oq 1s cubic-bezier(.2,.7,.4,1) both;animation-delay:var(--d)}@keyframes h2oq{0%{opacity:0;transform:none}25%{opacity:1}to{opacity:0;transform:translate(var(--x),var(--y)) scale(.5)}}
.away .h2of{animation:h2oA .5s cubic-bezier(.5,0,.8,.4) both}@keyframes h2oA{0%{transform:none;opacity:1}28%{transform:scale(1.14,.84)}90%{opacity:1}to{transform:translateY(-190px) scale(.45,1.3);opacity:0}}.away .h2ox{opacity:0;transition:opacity .25s}
@media(prefers-reduced-motion:reduce){.h2oc *{animation:none!important;transition:none!important}}html[data-motion=off] .h2oc *{animation:none!important;transition:none!important}`
const DROP = 'M78 14C85 32 112 52 112 78a34 34 0 0 1-68 0C44 52 71 32 78 14Z', GLASS = 'M116 65h24l-3 34h-18Z'
const art = (): string => `<svg viewBox="0 0 170 132"><defs><clipPath id="h2oc1"><path d="${DROP}"/></clipPath><clipPath id="h2oc2"><path d="${GLASS}"/></clipPath><linearGradient id="h2og1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6cc6ff"/><stop offset="1" stop-color="#2478ea"/></linearGradient></defs>
<ellipse cx="82" cy="118" rx="48" ry="6" fill="#3a8fff" opacity=".18"/>
<g class="h2of"><g class="h2ow"><g class="h2op"><path d="${DROP}" fill="#d3efff"/><g clip-path="url(#h2oc1)"><g class="h2ol"><path class="h2ov" d="M0 20q10-7 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0V140H0Z" fill="url(#h2og1)"/></g></g><path d="M54 76c1-10 6-18 13-26" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="5" stroke-linecap="round"/>
<g class="h2oe" fill="#08224a"><ellipse cx="67" cy="74" rx="4.2" ry="5.6"/><ellipse cx="90" cy="74" rx="4.2" ry="5.6"/><circle cx="68.5" cy="72" r="1.5" fill="#fff"/><circle cx="91.5" cy="72" r="1.5" fill="#fff"/></g><g class="h2oj" fill="none" stroke="#08224a" stroke-width="3.2" stroke-linecap="round"><path d="M62 75q5-7 10 0M85 75q5-7 10 0M70 85q8.500 9 17 0"/></g><path class="h2om" d="M74 86q5 4 10 0" fill="none" stroke="#08224a" stroke-width="3" stroke-linecap="round"/><g fill="#ff9dbb" opacity=".65"><ellipse cx="58" cy="84" rx="4.600" ry="2.700"/><ellipse cx="99" cy="84" rx="4.600" ry="2.700"/></g></g>
<g class="h2og"><path d="${GLASS}" fill="#fff" fill-opacity=".16"/><g clip-path="url(#h2oc2)"><g class="h2oh"><rect class="h2od2" x="90" y="73" width="76" height="60" fill="#4aa8ff"/></g></g><path d="${GLASS}" fill="none" stroke="#eaf6ff" stroke-width="2.4" stroke-linejoin="round"/><circle cx="117" cy="86" r="6.500" fill="#4ba3f7" stroke="#d3efff" stroke-width="2"/></g></g></g>
${[[-46, -30], [-26, -52], [0, -60], [28, -50], [48, -26]].map(([x, y], i) => `<path class="h2oq" style="--x:${x}px;--y:${y}px;--d:${i * 0.05}s" d="M${78 + x! * 0.5} 30c2 5 5 7 5 11a5 5 0 0 1-10 0c0-4 3-6 5-11Z" fill="#8fd2ff"/>`).join('')}</svg>`
/** How far the drop is filled: more with every glass of the day. */
const fill = () => { const w = water(); return `translateY(${Math.round(84 - 72 * Math.min(1, w.n / w.goal))}px)` }, count = () => { const w = water(); return `${w.n} of ${w.goal} glasses today` }
export interface WaterCard { busy: () => boolean; later: () => void }
/** Puts the card into `el`. `gone` is called when it has finished and the place can close. */
export function waterCard(el: HTMLElement, gone: () => void): WaterCard {
  if (!document.getElementById('h2ocss')) { const s = document.createElement('style'); s.id = 'h2ocss'; s.textContent = CSS; document.head.append(s) }
  const c = document.createElement('div'); c.className = 'h2oc'; c.innerHTML = `<div class="h2os" aria-hidden="true">${art()}</div><div class="h2ox" role="status"><b>Time for some water</b><span>${count()}</span></div><div class="h2ob"><button type="button" class="h2od">I drank one</button><button type="button" class="h2or">Later</button></div>`
  const q = <T extends Element = HTMLElement>(s: string) => c.querySelector<T>(s)!, body = q<SVGGElement>('.h2ol'), still = document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches; body.style.transform = fill(); let busy = false
  const put = () => { if (busy) return; busy = true; laterWater(); c.classList.add('away'); setTimeout(gone, still ? 0 : 430) }
  q('.h2or').onclick = put
  q('.h2od').onclick = () => {
    if (busy) return; busy = true; c.classList.add('gulp'); drink(); const w = water()
    setTimeout(() => { body.style.transform = fill() }, still ? 0 : 900)
    setTimeout(() => { c.classList.add('glad'); q('b').textContent = w.n >= w.goal ? 'Goal reached, well done' : 'Ahh, that is better'; q('span').textContent = count() }, still ? 0 : 2250); setTimeout(gone, still ? 1600 : 4100)
  }
  el.replaceChildren(c); return { busy: () => busy, later: put }
}
/** After "Later": a small drop that stays at the notch with the minutes until it asks again. Press it to drink now. Empty when nothing was put off. */
export const waitDrop = (): string => { const t = later(); return t ? `<button type="button" class="h2on" data-water title="Water again in ${Math.ceil((t - Date.now()) / 60000)} min. Press to open it now" aria-label="Water, put off. Open it now"><svg viewBox="0 0 24 24" width="13" height="13" fill="#62b6ff" aria-hidden="true"><path d="M12 2c2 5 7 8.500 7 13a7 7 0 0 1-14 0c0-4.500 5-8 7-13Z"/></svg><b>${Math.ceil((t - Date.now()) / 60000)}m</b></button>` : '' }
