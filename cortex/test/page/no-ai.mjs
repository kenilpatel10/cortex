// Ask: a sentence a rule understands must give its card at once, marked "no AI".
const last = `[...document.querySelectorAll('.jcard')].pop()`
export default [
  ['-ask', `await sleep(7000); const t0 = Date.now(); dispatchEvent(new CustomEvent('cortex:ask', { detail: 'add 37200 to agent os' })); for (let i = 0; i < 160 && !${last}; i++) await sleep(50); const ms = Date.now() - t0; await sleep(700); const c = ${last}; return c ? { ms, head: c.querySelector('header').innerText.replace(/\\n/g, ' '), mark: !!c.querySelector('.jhow'), btns: [...c.querySelectorAll('.acts button')].map((b) => b.innerText.trim()) } : { none: [...document.querySelectorAll('.msg.ai')].pop()?.innerText }`],
  ['no-ai-card', ``],
  ['-cancel', `${last}.querySelector('[data-jact="cancel"]').click(); await sleep(800); return 1`],
  ['-jobs', `dispatchEvent(new CustomEvent('cortex:ask', { detail: '/jobs' })); await sleep(2500); const t = [...document.querySelectorAll('.msg.ai')].pop()?.innerText ?? ''; return t.slice(0, 1500).replace(/\\n+/g, ' ¶ ')`],
]
