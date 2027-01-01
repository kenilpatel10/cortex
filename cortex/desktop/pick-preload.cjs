// The menu for selected text talks to Cortex through these calls and nothing else.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('cortexPick', {
  onShow: (f) => { ipcRenderer.on('pick:show', (_e, d) => f({ text: String(d?.text ?? ''), app: String(d?.app ?? ''), why: String(d?.why ?? ''), how: String(d?.how ?? ''), x: Number(d?.x) || 0, y: Number(d?.y) || 0 })) }, onLeft: (f) => { ipcRenderer.on('pick:left', () => f()) },
  rects: (l, hold) => ipcRenderer.send('pick:rects', l, hold === true), hide: () => ipcRenderer.send('pick:hide'), rest: () => ipcRenderer.send('pick:rest'), allow: () => ipcRenderer.send('pick:allow'), main: (ev, d) => ipcRenderer.send('pick:main', ev, d),
})
