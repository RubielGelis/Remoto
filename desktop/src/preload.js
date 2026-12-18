const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('remotoAPI', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (partial) => ipcRenderer.invoke('config:save', partial),
  fetchTurnCredentials: (apiUrl) => ipcRenderer.invoke('turn:fetch-credentials', apiUrl),
  getScreens: () => ipcRenderer.invoke('screen:list'),
  selectScreenBounds: (bounds) => ipcRenderer.send('input:set-bounds', bounds),
  sendInputEvent: (evt) => ipcRenderer.send('input:event', evt),
  saveReceivedFile: (payload) => ipcRenderer.invoke('file:save', payload),
  openDownloadsFolder: () => ipcRenderer.invoke('file:open-folder'),
  bringToFront: () => ipcRenderer.send('window:focus'),

  // Señalización LAN P2P directa (sin servidor)
  lanGetInfo: () => ipcRenderer.invoke('lan:info'),
  lanGetPeers: () => ipcRenderer.invoke('lan:peers'),
  lanDiscover: () => ipcRenderer.invoke('lan:discover'),
  lanProbeAddress: (address) => ipcRenderer.invoke('lan:probe', address),
  lanSend: (targetId, payload) => ipcRenderer.invoke('lan:send', { targetId, payload }),
  getTailscaleStatus: () => ipcRenderer.invoke('tailscale:status'),
  connectTailscale: (authKey) => ipcRenderer.invoke('tailscale:connect', authKey),
  onLanMessage: (handler) => {
    const wrapped = (_event, msg) => handler(msg);
    ipcRenderer.on('lan:message', wrapped);
    return () => ipcRenderer.removeListener('lan:message', wrapped);
  },
  onLanPeersUpdated: (handler) => {
    const wrapped = (_event, peers) => handler(peers);
    ipcRenderer.on('lan:peers-updated', wrapped);
    return () => ipcRenderer.removeListener('lan:peers-updated', wrapped);
  }
});
