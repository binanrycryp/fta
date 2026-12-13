'use strict';

/**
 * Desktop bridge. The renderer gets exactly these methods — no Node, no fs,
 * no child_process — and every call is validated again in the main process.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('freebuffDesktop', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  info: () => ipcRenderer.invoke('agent:info'),
  chooseWorkspace: () => ipcRenderer.invoke('agent:choose-workspace'),
  detectFreebuffToken: () => ipcRenderer.invoke('freebuff:detect-token'),
  tool: (name, args) => ipcRenderer.invoke('agent:tool', { name, args }),
});
