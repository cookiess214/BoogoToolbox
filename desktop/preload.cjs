const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel, cb) => {
  const fn = (_, value) => cb(value);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('desktopBridge', {
  fittingOrigin: (process.argv.find((a) => a.startsWith('--fitting-origin=')) || '').slice('--fitting-origin='.length) || null,
  liveShopSearch: (query) => ipcRenderer.invoke('shop:live-search', query),
  videoSearch: (query, page, opts) => ipcRenderer.invoke('video:search', query, page, opts || null),
  videoSpace: (page, mid, name) => ipcRenderer.invoke('video:space', page, mid || '', name || ''),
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
  onNavigateHash: (cb) => listen('navigate-hash', cb),
  onPhoneModeChange: (cb) => listen('phone-mode-changed', cb),
  setPhoneMode: (on) => ipcRenderer.invoke('window:set-phone-mode', Boolean(on)),
  getPhoneMode: () => ipcRenderer.invoke('window:get-phone-mode'),
  showDesktop: () => ipcRenderer.invoke('window:show-desktop'),
  onGameStatus: (cb) => listen('game:status', cb),
  gameInit: () => ipcRenderer.invoke('game:init'),
  gameGetPath: () => ipcRenderer.invoke('game:get-path'),
  gameScan: () => ipcRenderer.invoke('game:scan'),
  gameChoosePath: () => ipcRenderer.invoke('game:choose-path'),
  gameLaunch: () => ipcRenderer.invoke('game:launch'),
  onGameUpdateStatus: (cb) => listen('game-update:status', cb),
  gameUpdateCheck: () => ipcRenderer.invoke('game-update:check'),
  gameUpdateStatus: () => ipcRenderer.invoke('game-update:status'),
  gameUpdateRun: (opts) => ipcRenderer.invoke('game-update:run', opts),
  gameUpdateAuto: (flag) => ipcRenderer.invoke('game-update:auto', flag),
  gameUpdateDismiss: () => ipcRenderer.invoke('game-update:dismiss'),
  gameUpdateCancel: () => ipcRenderer.invoke('game-update:cancel'),
  copyText: (text) => ipcRenderer.invoke('clipboard:copy', text),
  getExpandPrefer: () => ipcRenderer.invoke('window:get-expand-prefer'),
  setExpandPrefer: (value) => ipcRenderer.invoke('window:set-expand-prefer', value),
  getFloatingShortcut: () => ipcRenderer.invoke('window:get-floating-shortcut'),
  setFloatingShortcut: (accel) => ipcRenderer.invoke('window:set-floating-shortcut', accel),
  showFloatingSearch: () => ipcRenderer.invoke('window:show-search'),
  expandFloating: (hash) => ipcRenderer.invoke('window:expand-floating', hash || ''),
  collapseToSearch: () => ipcRenderer.invoke('window:collapse-search'),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  getUpdatePrefs: () => ipcRenderer.invoke('update:get-prefs'),
  setAutoInstall: (flag) => ipcRenderer.invoke('update:set-auto-install', flag),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (cb) => listen('update:state', cb),

});

// 电脑端悬浮搜索框桥接（?floatsearch=1 页面使用，与安卓 XbgdSearch 接口保持一致）
contextBridge.exposeInMainWorld('XbgdSearch', {
  getHeight: () => ipcRenderer.invoke('search:get-height'),
  setHeight: (height) => ipcRenderer.invoke('search:set-height', height),
  dragBy: (dx, dy) => ipcRenderer.invoke('search:drag-by', dx, dy),
  searchExpand: (query) => ipcRenderer.invoke('search:expand', { query: query || '' }),
  expand: () => ipcRenderer.invoke('search:expand', { query: '' }),
  collapse: () => ipcRenderer.invoke('search:collapse'),
  close: () => ipcRenderer.invoke('search:close'),
  openResult: (href) => ipcRenderer.invoke('search:open-result', href),
  openUrl: (url) => ipcRenderer.invoke('search:open-url', url),
  getResultsTier: () => 4,
  getSearchOpacity: () => 100,
});
