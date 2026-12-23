// Triage: press Add to Agent OS on a ticket twice. The second press must say it is already there.
const tri = `[...document.querySelectorAll('nav button')].find((x) => /Triage/.test(x.title + x.innerText))`
const toast = `for (let i = 0; i < 120 && !document.querySelector('.aostoast'); i++) await sleep(250);`
export default [
  ['-load', `await sleep(7000); ${tri}.click(); for (let i = 0; i < 60 && !document.querySelector('[data-aosadd]'); i++) await sleep(500); return { add: [...document.querySelectorAll('[data-aosadd]')].map((b) => b.dataset.aosadd).slice(0, 6), text: document.body.innerText.replace(/\\n+/g, ' | ').slice(0, 260) }`],
  ['triage', ``],
  ['-add', `const b = document.querySelector('[data-aosadd]'); if (!b) return 'no button'; const id = b.dataset.aosadd; b.click(); ${toast} const first = document.querySelector('.aostoast')?.innerText; document.querySelector('.aostoast')?.remove(); await sleep(1500); const c = document.querySelector('[data-aosadd="' + id + '"]'); if (!c) return { id, first, second: 'the button is gone: ' + [...document.querySelectorAll('.aostag')].map((x) => x.innerText).join(' / ') }; c.click(); ${toast} return { id, first, second: document.querySelector('.aostoast')?.innerText }`],
  ['after-add', ``],
  ['-strip', `return { followed: document.querySelectorAll('.jcard').length, body: document.body.innerText.includes('Add to Agent OS') }`],
]
