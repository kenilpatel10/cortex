// The text you select in a terminal: cleaned of the screen's own marks, with passwords covered. node test/pick.mjs
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url'
const dir = mkdtempSync(path.join(os.tmpdir(), 'pick-')), out = path.join(dir, 'p.mjs')
await build({ entryPoints: ['src/core/pick.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' })
const { tidy, cover, greet, quoted, linkIn, bare } = await import(pathToFileURL(out)); rmSync(dir, { recursive: true, force: true })
let n = 0, bad = 0; const is = (name, got, want) => { n++; const ok = got === want; if (!ok) bad++; if (!ok) console.log(`FAIL  ${name}\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`) }
is('frame', tidy('╭──────╮\n│ one   │\n│ two   │\n╰──────╯'), 'one\ntwo')
is('agent mark and indent', tidy('⏺ The build fails:\n  - a\n    - b   \n\n'), 'The build fails:\n- a\n  - b')
is('starts in the middle', tidy('fails here\n    x = 1\n    y = 2'), 'fails here\nx = 1\ny = 2')
is('a table row keeps its inner bars', tidy('│ a │ b │'), 'a │ b')
is('plain text stays', tidy('npm run build'), 'npm run build')
for (const [t, secret] of [['DB_PASSWORD=hunter2hunter', 'hunter2'], ['Authorization: Bearer abcdef123456', 'abcdef'], ['"api_key": "zzz-999-yyy"', 'zzz'], ['postgres://me:topsecret@db/x', 'topsecret'], ['key ghp_abcdefghijklmnopqrstuvwxyz12', 'ghp_'], ['-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----', 'MII'], ['eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abc', 'eyJ']]) { const r = cover(t); is('covered: ' + secret, r.text.includes(secret) || !r.hid, false) }
for (const t of ['token: undefined', 'the token expired after 3 tries', 'https://dev.azure.com/a/b?x=1', 'password: string']) is('left alone: ' + t, cover(t).text, t)
is('one person', greet('The build is red.', ['Asha Rao']), 'Hi Asha, the build is red.')
is('a list starts on its own line', greet('- one\n- two', ['Asha Rao']), 'Hi Asha,\n- one\n- two')
is('the text as it is', greet('\nFAIL x', ['Asha Rao']), 'Hi Asha,\nFAIL x')
is('another person', greet('Hi Asha, The build is red.', ['Ravi Shah']), 'Hi Ravi, the build is red.')
is('two people', greet('Hi Asha, The build is red.', ['a b', 'c d']), 'Hi, the build is red.')
is('a word that starts like a greeting', greet('History is lost, sorry', ['Asha Rao']), 'Hi Asha, History is lost, sorry')
is('covered lines are kept from the AI', bare(cover('a\nDB_PASSWORD=hunter2hunter\nb').text), 'a\nb')
is('quoted', quoted('a\n\nb'), '> a\n>\n> b\n\n')
is('link', linkIn('see (https://x.dev/a/1).'), 'https://x.dev/a/1')
// only the main page may load the app's style files: a second page that does changes the order they load in, and the whole app looks and clicks wrong
import { readFileSync, readdirSync } from 'node:fs'
for (const f of readdirSync('src').filter((x) => x.endsWith('.ts') && x !== 'main.ts')) is('styles of ' + f, /import '\.\/ui\/[\w/]+\.css'/.test(readFileSync('src/' + f, 'utf8')), false)
{ const m = readFileSync('src/main.ts', 'utf8'); is('base styles before the theme', m.indexOf("'./ui/style.css'") < m.indexOf("'./ui/theme.css'"), true) }
{ const { allowHow } = (await import('../../bridge/mac-allow.cjs')).default // macOS moved this permission in 27.3
  for (const [v, page] of [['26.5', 'Accessibility'], ['27.2.1', 'Accessibility'], ['27.3', 'Override'], ['27.3.1', 'Override'], ['28.0', 'Override'], ['', 'Accessibility']]) is('where macOS ' + (v || 'unknown') + ' asks', allowHow(v).includes(page), true) }
// Electron gives the clipboard as a promise: used as text at once, the menu never came up
{ const m = readFileSync('desktop/pick.cjs', 'utf8').split('\n').filter((l) => /clipboard\.(selection\??\.)?readText/.test(l)); is('the clipboard is read in one place, and waited for', m.length === 1 && /await \(kind/.test(m[0]), true) }
{ const v = readFileSync('src/voice/voice.ts', 'utf8'); is('the speech engine is not loaded before you talk', /setTimeout\([^\n]*call\(\)/.test(v.slice(v.indexOf('export function mountVoice'))), false); is('and it is let go when nobody talks', /worker\?\.terminate\(\); worker = null \}, REST\)/.test(v), true) }
is('the app lifts the limit of six connections, or typing waits for ever', /^app\.commandLine\.appendSwitch\('ignore-connections-limit', '127\.0\.0\.1'\)/m.test(readFileSync(new URL('../desktop/main.cjs', import.meta.url), 'utf8')), true)
console.log(`pick: ${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0)
