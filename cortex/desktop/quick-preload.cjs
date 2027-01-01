// The ask-from-anywhere island talks to Cortex through these calls and nothing else.
const { contextBridge, ipcRenderer } = require('electron')
const lay = (d) => ({ stay: d?.stay === true, at: ['top', 'center', 'bottom', 'free'].includes(d?.at) ? d.at : 'top', notch: d?.notch === true, nh: Number(d?.nh) || 0, nw: Number(d?.nw) || 0 })
const MODES = ['ask', 'log', 'remind', 'note', 'idea'], keys = (k) => Object.fromEntries([...MODES, 'voice', 'water'].map((m) => [m, String(k?.[m] ?? '').slice(0, 20)]))
contextBridge.exposeInMainWorld('cortexQuick', {
  peek: () => ipcRenderer.send('quick:peek'), hide: () => ipcRenderer.send('quick:hide'), rest: () => ipcRenderer.send('quick:rest'), focus: () => ipcRenderer.send('quick:focus'), rect: (r) => ipcRenderer.send('quick:rect', r ? { x: Number(r.x) || 0, y: Number(r.y) || 0, w: Number(r.w) || 0, h: Number(r.h) || 0 } : null),
  place: (where) => ipcRenderer.send('quick:place', String(where)), open: (turns) => ipcRenderer.send('quick:open', turns), main: (ev, detail) => ipcRenderer.send('quick:main', ev, detail), kept: () => ipcRenderer.send('quick:kept'),
  onShow: (f) => { ipcRenderer.on('quick:show', (_e, d) => f({ voice: d?.voice === true, again: d?.again === true, mini: d?.mini === true, mode: MODES.includes(d?.mode) ? d.mode : 'ask', keys: keys(d?.keys), ...lay(d) })) },
  onWater: (f) => { ipcRenderer.on('quick:water', (_e, d) => f({ asked: d?.asked === true, ...lay(d) })) },
  onLay: (f) => { ipcRenderer.on('quick:lay', (_e, d) => f(lay(d))) }, onOver: (f) => { ipcRenderer.on('quick:over', (_e, on, right) => f(on === true, Number.isFinite(right) ? right : undefined)) }, onBlur: (f) => { ipcRenderer.on('quick:blur', () => f()) },
})
