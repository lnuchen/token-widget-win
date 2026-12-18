'use strict';
// The only door between the page and the system. The page never gets Node or file access.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tw', {
  state: () => ipcRenderer.invoke('state'),
  saveSettings: (change) => ipcRenderer.invoke('settings:save', change),
  readQuota: () => ipcRenderer.invoke('quota:read'),
  expand: () => ipcRenderer.invoke('expand'),
  shrink: () => ipcRenderer.invoke('shrink'),
  interactive: (on) => ipcRenderer.send('interactive', on === true),
  setAutostart: (on) => ipcRenderer.invoke('autostart:set', on === true),
  copy: (id) => ipcRenderer.invoke('copy', id),
  quit: () => ipcRenderer.send('quit'),
  onReset: (f) => { ipcRenderer.on('reset', () => f()); },
  onAutostart: (f) => { ipcRenderer.on('autostart', (_, on) => f(on)); },
});
