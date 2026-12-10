const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tjdaddy', {
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: name => ipcRenderer.invoke('accounts:add', name),
  openAccount: id => ipcRenderer.invoke('accounts:open', id),
  checkinOne: id => ipcRenderer.invoke('checkin:one', id),
  checkinAll: () => ipcRenderer.invoke('checkin:all'),
  setSchedule: (enabled, expression) => ipcRenderer.invoke('schedule:set', enabled, expression),
  getSchedule: () => ipcRenderer.invoke('app:get-schedule'),
  openUrl: url => ipcRenderer.invoke('app:open-url', url),
  onAccountsUpdated: fn => ipcRenderer.on('accounts-updated', (_e, data) => fn(data)),
  onRunLog: fn => ipcRenderer.on('run-log', (_e, data) => fn(data)),
  onSchedulerState: fn => ipcRenderer.on('scheduler-state', (_e, data) => fn(data))
});
