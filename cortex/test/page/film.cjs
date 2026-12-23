// Clicks through a page in a hidden window and takes pictures.  electron test/page/film.cjs --no-sandbox <url> <steps.mjs> <out dir>
// steps.mjs default-exports [[name, "js body, may await, sleep(ms) is there"], ...]. A name starting with "-" prints what the body returns; the name "@reload" loads the page again (what was saved in it stays); any other name saves <name>.png.
const { app, BrowserWindow } = require('electron'); const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), { pathToFileURL } = require('node:url')
const [url, stepsFile, out] = process.argv.filter((a) => !a.startsWith('--')).slice(2)
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-film-')))
app.whenReady().then(async () => {
  let code = 0; const errs = []
  try {
    const steps = (await import(pathToFileURL(path.resolve(stepsFile)).href)).default; fs.mkdirSync(out, { recursive: true })
    const w = new BrowserWindow({ show: false, width: +(process.env.FILM_W || 1440), height: +(process.env.FILM_H || 900), webPreferences: { offscreen: true, backgroundThrottling: false } })
    w.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errs.push(String(msg).slice(0, 200)) })
    await w.loadURL(url)
    for (const [name, body] of steps) {
      if (name === '@reload') await new Promise((r) => { w.webContents.once('did-finish-load', r); w.webContents.reload() })
      else if (name.startsWith('-')) console.log(name, JSON.stringify(await w.webContents.executeJavaScript(`(async () => { const sleep = (m) => new Promise((r) => setTimeout(r, m)); ${body} })()`, true), null, 1))
      else fs.writeFileSync(path.join(out, name + '.png'), (await w.webContents.capturePage()).toPNG())
    }
  } catch (e) { console.log('driver error', String(e && e.message || e).slice(0, 400)); code = 1 }
  console.log('PAGE ERRORS:', JSON.stringify(errs.slice(0, 8))); app.exit(code)
})
