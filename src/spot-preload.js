const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('spotApi', {
  init: call('spot-init'),
  query: call('spot-query'),
  thumb: call('thumb'),
  thumbCancel: call('thumb-cancel'),
  fileIcon: call('file-icon'),
  open: call('open'),
  showInExplorer: call('show-in-explorer'),
  copyPath: call('copy-path'),
  openInApp: call('spot-open-in-app'),
  startDrag: (paths, iconUrl) => ipcRenderer.send('start-drag', paths, iconUrl),
  resize: (h) => ipcRenderer.send('spot-resize', h),
  hide: () => ipcRenderer.send('spot-hide'),
  onShow: (cb) => ipcRenderer.on('spot-show', (_e, look) => cb(look)),
  onHidden: (cb) => ipcRenderer.on('spot-hidden', () => cb()),
  onIndexState: (cb) => ipcRenderer.on('index-state', (_e, s) => cb(s)),
});
