'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tjdaddySetup', {
  chooseWorkBuddy: () => ipcRenderer.invoke('setup:choose'),
  save: exe => ipcRenderer.invoke('setup:save', exe),
  current: () => ipcRenderer.invoke('setup:current'),
  openFolder: () => ipcRenderer.invoke('setup:open-folder')
});
