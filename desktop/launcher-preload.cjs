'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ftrLauncher', {
  info: () => ipcRenderer.invoke('launcher:info'),
  openData: () => ipcRenderer.invoke('launcher:open-data'),
  start: () => ipcRenderer.invoke('launcher:start'),
  quit: () => ipcRenderer.invoke('launcher:quit'),
  onStatus: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('launcher:status', handler);
    return () => ipcRenderer.removeListener('launcher:status', handler);
  },
});
