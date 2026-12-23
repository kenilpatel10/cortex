const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('over', {
  on: (f) => ipcRenderer.on('s', (_e, s) => f(s)), send: (b) => ipcRenderer.send('do', b), size: (n, w) => ipcRenderer.send('size', n, w),
  look: (f) => ipcRenderer.on('look', (_e, on) => f(on)), blank: () => ipcRenderer.send('blank'), box: (open) => ipcRenderer.send('box', open === true),
})
