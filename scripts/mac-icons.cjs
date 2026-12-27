// macOS icons, drawn here. Run: cortex/node_modules/.bin/electron scripts/mac-icons.cjs
//   trayTemplate.png (+@2x)  a line brain in one colour on a clear background, which the menu bar tints for light and dark
//   icon-mac.png             the same brain in the Cortex colours on a dark rounded tile, for the Dock and ~/Applications
// The particle brain of icon.png has too many points to read at these sizes: small, it is only a dot.
const { app, BrowserWindow } = require('electron'), fs = require('node:fs'), path = require('node:path')
const D = path.join(__dirname, '..', 'cortex', 'desktop')
// the brain glyph of Lucide (ISC licence, lucide.dev), on a 24 by 24 grid
const BRAIN = ['M12 18V5', 'M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4', 'M17.598 6.5A3 3 0 1 0 12 5a3 3 0 1 0-5.598 1.5', 'M17.997 5.125a4 4 0 0 1 2.526 5.77', 'M18 18a4 4 0 0 0 2-7.464', 'M19.967 17.483A4 4 0 1 1 12 18a4 4 0 1 1-7.967-.517', 'M6 18a4 4 0 0 1-2-7.464', 'M6.003 5.125a4 4 0 0 0-2.526 5.77'].map((d) => `<path d="${d}"/>`).join('')
const tray = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 28 28" width="220" height="220" fill="none" stroke="#000" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${BRAIN}</svg>`
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
 <defs>
  <radialGradient id="bg" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="#222b55"/><stop offset="1" stop-color="#070a17"/></radialGradient>
  <linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="3" y1="4" x2="21" y2="21"><stop offset="0" stop-color="#ffcf8a"/><stop offset=".4" stop-color="#86b8ff"/><stop offset=".72" stop-color="#bba8ff"/><stop offset="1" stop-color="#ff9fd8"/></linearGradient>
  <filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.1"/></filter>
 </defs>
 <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#bg)"/>
 <g transform="translate(512 518) scale(25) translate(-12 -11.75)" fill="none" stroke="url(#ink)" stroke-linecap="round" stroke-linejoin="round">
  <g stroke-width="2.2" opacity=".55" filter="url(#glow)">${BRAIN}</g><g stroke-width="1.55">${BRAIN}</g>
 </g></svg>`
const shot = async (svg, w, h) => {
  const win = new BrowserWindow({ show: false, width: w, height: h, frame: false, transparent: true, webPreferences: { offscreen: true } })
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${svg}</body>`))
  await new Promise((r) => setTimeout(r, 400)); const im = await win.webContents.capturePage(); win.destroy(); return im
}
app.on('window-all-closed', () => {}) // stay until both pictures are taken
app.whenReady().then(async () => {
  const t = await shot(tray, 220, 220), i = await shot(icon, 1024, 1024)
  fs.writeFileSync(path.join(D, 'trayTemplate.png'), t.resize({ width: 22, height: 22, quality: 'best' }).toPNG())
  fs.writeFileSync(path.join(D, 'trayTemplate@2x.png'), t.resize({ width: 44, height: 44, quality: 'best' }).toPNG())
  fs.writeFileSync(path.join(D, 'icon-mac.png'), i.resize({ width: 1024, height: 1024, quality: 'best' }).toPNG())
  console.log('made trayTemplate.png, trayTemplate@2x.png, icon-mac.png', t.getSize(), i.getSize()); app.quit()
})
