// Gives the page one safe handle on the desktop shell: bring the window forward (when a notification is clicked).
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('cortexDesktop', { show: () => ipcRenderer.send('cortex:show'), isDesktop: true, aside: () => ipcRenderer.send('cortex:aside'), water: () => ipcRenderer.send('cortex:water'),
  // what the tray menu can switch, for the Settings page: read it, or change one
  desk: (key, value) => ipcRenderer.invoke('cortex:desk', key === undefined ? null : String(key), value) })
