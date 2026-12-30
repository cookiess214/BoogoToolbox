const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel, cb) => {
  const fn = (_, value) => cb(value);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('desktopBridge', {
  liveShopSearch: (query) => ipcRenderer.invoke('shop:live-search', query),
  getMode: () => ipcRenderer.invoke('window:get-mode'),
  switchMode: (mode) => ipcRenderer.invoke('window:switch-mode', mode),
  getAlwaysOnTop: () => ipcRenderer.invoke('window:get-topmost'),
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('window:set-topmost', flag),
  getOpacity: () => ipcRenderer.invoke('window:get-opacity'),
  setOpacity: (value) => ipcRenderer.invoke('window:set-opacity', value),
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),
  toggleMaximize: () => ipcRenderer.invoke('window:maximize-toggle'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onModeChange: (cb) => listen('mode-changed', cb),
  onTopmostChange: (cb) => listen('topmost-changed', cb),
  onOpacityChange: (cb) => listen('opacity-changed', cb),
  onMaximizedChange: (cb) => listen('maximized-changed', cb),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  getUpdatePrefs: () => ipcRenderer.invoke('update:get-prefs'),
  setAutoInstall: (flag) => ipcRenderer.invoke('update:set-auto-install', flag),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (cb) => listen('update:state', cb),

});
