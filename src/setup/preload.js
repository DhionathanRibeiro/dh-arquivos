const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('setup', {
  info: call('setup-info'),
  pick: call('setup-pick'),
  install: call('setup-install'),
  launch: call('setup-launch'),
  close: call('setup-close'),
  minimize: call('setup-minimize'),
  uninstall: call('uninstall-run'),
  uninstallFinish: call('uninstall-finish'),
  onProgress: (cb) => ipcRenderer.on('setup-progress', (_e, p) => cb(p)),
});
