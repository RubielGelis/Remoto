const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('remotoAPI', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (partial) => ipcRenderer.invoke('config:save', partial),
  getScreens: () => ipcRenderer.invoke('screen:list'),
  selectScreenBounds: (bounds) => ipcRenderer.send('input:set-bounds', bounds),
  sendInputEvent: (evt) => ipcRenderer.send('input:event', evt),
  saveReceivedFile: (payload) => ipcRenderer.invoke('file:save', payload),
  openDownloadsFolder: () => ipcRenderer.invoke('file:open-folder'),
  bringToFront: () => ipcRenderer.send('window:focus')
});
