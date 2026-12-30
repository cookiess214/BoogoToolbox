/**
 * 星布谷地工具箱 · 电脑端 Electron 宿主
 *
 * 关键能力：
 * - 本地 HTTP 服务加载 app/，保证 ES Modules / fetch / localStorage 与浏览器行为一致
 * - 桌面完整窗口（用户端）与 BWiki 图鉴内嵌弹窗
 * - 置顶悬浮窗：frame:false、alwaysOnTop('screen-saver')、可自由拖动与八向缩放、
 *   透明度调节、记住位置尺寸、托盘与全局快捷键 Ctrl+Alt+G 随时呼出
 * - 内置自动更新：electron-updater 对接 GitHub Releases，启动定期检测、自动下载，
 *   可手动或自动安装并重启
 */
const { app, BrowserWindow, ipcMain, Menu, Tray, globalShortcut, shell, nativeImage, session } = require('electron');
const { autoUpdater } = require('electron-updater');
const http = require('node:http');
const fs = require('node:fs');
const nodePath = require('node:path');

// 发布自动化验证：--smoke-test 会使用隔离的临时 userData，加载页面完成自检后退出；正常启动不受影响
const SMOKE_TEST = process.argv.includes('--smoke-test');
const SMOKE_REPORT = (process.argv.find((a) => a.startsWith('--smoke-report=')) || '').slice('--smoke-report='.length);
if (SMOKE_TEST) {
  try { app.setPath('userData', nodePath.join(app.getPath('temp'), `xbgd-smoke-${process.pid}`)); } catch { /* ignore */ }
}

const APP_DIR = nodePath.join(__dirname, 'app');
const STATE_FILE = nodePath.join(app.getPath('userData'), 'window-state.json');
const UPDATE_PREFS_FILE = nodePath.join(app.getPath('userData'), 'update-prefs.json');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

let serverUrl = '';
let desktopWin = null;
let floatingWin = null;
let wikiPopupWin = null;
let tray = null;
let currentMode = 'desktop';
let topmost = true;
let opacity = 1;
let saveTimer = null;
let autoInstallAfterDownload = false;
let updateState = { status: 'idle', version: '', latest: '', percent: 0, transferred: 0, total: 0, error: '', notes: '', releaseUrl: '' };
let updateTimer = null;
const LIVE_SEARCH_CACHE = new Map();

function loadUpdatePrefs() {
  try {
    const s = JSON.parse(fs.readFileSync(UPDATE_PREFS_FILE, 'utf8'));
    autoInstallAfterDownload = Boolean(s.autoInstallAfterDownload);
  } catch { autoInstallAfterDownload = false; }
}
function saveUpdatePrefs() {
  try { fs.writeFileSync(UPDATE_PREFS_FILE, JSON.stringify({ autoInstallAfterDownload }, null, 2)); } catch { /* ignore */ }
}
function emitUpdateState(patch) {
  updateState = { ...updateState, ...patch, version: app.getVersion() };
  notifyRenderers('update:state', updateState);
  updateTrayMenu();
}
function normalizeReleaseNotes(info, fallback = '') {
  let raw = info && info.releaseNotes;
  if (Array.isArray(raw)) raw = raw.map((x) => (typeof x === 'string' ? x : (x && x.note) || '')).filter(Boolean).join('\n\n');
  if (typeof raw !== 'string' || !raw.trim()) raw = fallback || '';
  return raw.replace(/\r\n/g, '\n').trim().slice(0, 8000);
}
async function fetchGithubReleaseNotes(version) {
  if (!version) return '';
  try {
    const res = await fetch(`https://api.github.com/repos/cookiess214/xbgd-toolbox/releases/tags/v${encodeURIComponent(version)}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'xbgd-guide-toolbox' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return '';
    const data = await res.json();
    return typeof data.body === 'string' ? data.body : '';
  } catch { return ''; }
}
async function checkUpdate() {
  if (!app.isPackaged) {
    emitUpdateState({ status: 'dev', error: '' });
    return { skipped: true, reason: 'dev' };
  }
  if (updateState.status === 'downloading') return { skipped: true, reason: 'downloading' };
  emitUpdateState({ status: 'checking', error: '', notes: '', releaseUrl: '' });
  try {
    return await autoUpdater.checkForUpdates();
  } catch (err) {
    emitUpdateState({ status: 'error', error: String(err?.message || err) });
    return { error: String(err?.message || err) };
  }
}
// 仅由用户点击“下载更新”后才会真正下载（autoDownload = false）
async function downloadUpdate() {
  if (!app.isPackaged) return { error: '开发模式不下载更新' };
  if (updateState.status === 'downloading') return { skipped: true, reason: 'downloading' };
  if (updateState.status === 'downloaded') return { skipped: true, reason: 'downloaded' };
  if (updateState.status !== 'available') return { error: '当前没有可下载的新版本' };
  emitUpdateState({ status: 'downloading', percent: 0, transferred: 0, total: 0, error: '' });
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    emitUpdateState({ status: 'error', error: String(err?.message || err) });
    return { error: String(err?.message || err) };
  }
}
function installUpdate() {
  if (updateState.status !== 'downloaded') {
    return { error: '更新尚未下载完成' };
  }
  app.isQuitting = true;
  autoUpdater.quitAndInstall(true, true);
  return true;
}
function setupAutoUpdater() {
  // 不在检测到新版本时自动下载；由用户在更新面板确认后点击下载
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () => emitUpdateState({ status: 'checking', error: '' }));
  autoUpdater.on('update-available', async (info) => {
    const latest = info.version;
    const releaseUrl = `https://github.com/cookiess214/xbgd-toolbox/releases/tag/v${latest}`;
    emitUpdateState({ status: 'available', latest, error: '', percent: 0, transferred: 0, total: 0, notes: normalizeReleaseNotes(info), releaseUrl });
    let notes = normalizeReleaseNotes(info);
    if (!notes) {
      notes = normalizeReleaseNotes(null, await fetchGithubReleaseNotes(latest));
      if (notes && updateState.status === 'available' && updateState.latest === latest) emitUpdateState({ notes });
    }
  });
  autoUpdater.on('update-not-available', (info) => emitUpdateState({ status: 'not-available', latest: info.version, error: '', notes: '', releaseUrl: '' }));
  autoUpdater.on('download-progress', (p) => emitUpdateState({
    status: 'downloading', percent: p.percent || 0, transferred: p.transferred || 0, total: p.total || 0,
  }));
  autoUpdater.on('update-downloaded', (info) => emitUpdateState({
    status: 'downloaded', latest: info.version, percent: 100,
    transferred: info.transferred || updateState.total, total: info.total || updateState.total,
  }));
  autoUpdater.on('error', (err) => emitUpdateState({ status: 'error', error: String(err?.message || err) }));
  if (app.isPackaged) {
    setTimeout(() => { checkUpdate(); }, 3000);
    updateTimer = setInterval(() => { checkUpdate(); }, 6 * 60 * 60 * 1000);
    updateTimer.unref?.();
  } else {
    emitUpdateState({ status: 'dev' });
  }
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    topmost = typeof s.topmost === 'boolean' ? s.topmost : true;
    opacity = Math.min(1, Math.max(0.4, Number(s.opacity) || 1));
    return s;
  } catch {
    return {};
  }
}

function writeState() {
  const data = { mode: currentMode, topmost, opacity };
  if (floatingWin && !floatingWin.isDestroyed()) data.floatingBounds = floatingWin.getBounds();
  if (desktopWin && !desktopWin.isDestroyed()) data.desktopBounds = desktopWin.getBounds();
  try { fs.writeFileSync(STATE_FILE, JSON.stringify(data, null, 2)); } catch { /* ignore */ }
}

function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeState, 250);
}

function startServer(root) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let reqPath;
      try { reqPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
      catch { res.writeHead(400); res.end('Bad request'); return; }
      if (reqPath.endsWith('/')) reqPath += 'index.html';
      const full = nodePath.resolve(root, '.' + reqPath);
      if (full !== root && !full.startsWith(root + nodePath.sep)) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      fs.readFile(full, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, {
          'Content-Type': MIME[nodePath.extname(full).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  });
}

function isBiligameHost(url) {
  try { return /(^|\.)biligame\.com$/i.test(new URL(url).hostname); } catch { return false; }
}

// BWiki（wiki.biligame.com）：允许页面内嵌在工具箱中，并在站内 _blank 链接、登录跳转时使用应用内弹窗，
// 保持与原始网站一致的按钮功能、图片加载与交互体验（共享默认 session 的 Cookie）。
function setupWikiEmbedSession() {
  try {
    session.defaultSession.webRequest.onHeadersReceived({ urls: ['https://*.biligame.com/*'] }, (details, callback) => {
      if (details.resourceType !== 'subFrame') { callback({}); return; }
      const headers = { ...details.responseHeaders };
      for (const key of Object.keys(headers)) {
        const lower = key.toLowerCase();
        if (lower === 'x-frame-options' || lower === 'content-security-policy' || lower === 'content-security-policy-report-only') {
          delete headers[key];
        }
      }
      callback({ responseHeaders: headers });
    });
  } catch (err) {
    console.warn('[desktop] 配置 BWiki 内嵌会话失败:', err.message);
  }
}

function openWikiPopup(url) {
  if (wikiPopupWin && !wikiPopupWin.isDestroyed()) {
    wikiPopupWin.loadURL(url);
    wikiPopupWin.show();
    wikiPopupWin.focus();
    return wikiPopupWin;
  }
  wikiPopupWin = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    title: '星布谷地 BWiki',
    backgroundColor: '#FFFFFF',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  wikiPopupWin.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  wikiPopupWin.on('closed', () => { wikiPopupWin = null; });
  wikiPopupWin.loadURL(url);
  return wikiPopupWin;
}

function bindWindow(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(serverUrl)) {
      if (currentMode === 'floating') switchMode('desktop');
      if (desktopWin && !desktopWin.isDestroyed()) desktopWin.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) {
      if (isBiligameHost(url)) openWikiPopup(url);
      else shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(serverUrl)) {
      e.preventDefault();
      // BWiki 登录等按钮可能通过 top.location 跳转，改为应用内弹窗承接，避免主界面被替换
      if (isBiligameHost(url)) openWikiPopup(url);
    }
  });
  const notifyMaximized = () => {
    if (!win.isDestroyed()) win.webContents.send('maximized-changed', win.isMaximized());
  };
  win.on('maximize', notifyMaximized);
  win.on('unmaximize', notifyMaximized);
}

function notifyRenderers(channel, value) {
  for (const win of [desktopWin, floatingWin]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, value);
  }
}

function createDesktopWindow(state) {
  const bounds = state.desktopBounds || {};
  desktopWin = new BrowserWindow({
    width: bounds.width || 1280,
    height: bounds.height || 820,
    x: bounds.x,
    y: bounds.y,
    minWidth: 900,
    minHeight: 600,
    title: '星布谷地工具箱',
    frame: false,
    backgroundColor: '#F5ECD9',
    autoHideMenuBar: true,
    show: currentMode === 'desktop',
    webPreferences: {
      preload: nodePath.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  bindWindow(desktopWin);
  desktopWin.loadURL(`${serverUrl}/index.html`);
  desktopWin.on('close', saveState);
  desktopWin.on('resized', saveState);
  desktopWin.on('moved', saveState);
  return desktopWin;
}

function clampBounds(bounds) {
  const display = screenWorkArea();
  const minW = 300, minH = 240;
  const w = Math.min(Math.max(Number(bounds.width) || 420, minW), display.width);
  const h = Math.min(Math.max(Number(bounds.height) || 560, minH), display.height);
  const x = Math.min(Math.max(Number(bounds.x) || display.x + 80, display.x), display.x + display.width - w);
  const y = Math.min(Math.max(Number(bounds.y) || display.y + 60, display.y), display.y + display.height - h);
  return { x, y, width: w, height: h };
}

function screenWorkArea() {
  const { screen } = require('electron');
  const win = floatingWin || desktopWin;
  const display = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  return display.workArea;
}

function createFloatingWindow(state) {
  const bounds = clampBounds(state.floatingBounds || {});
  floatingWin = new BrowserWindow({
    ...bounds,
    minWidth: 300,
    minHeight: 240,
    frame: false,
    transparent: false,
    alwaysOnTop: topmost,
    resizable: true,
    movable: true,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: true,
    title: '星布谷地攻略 · 悬浮窗',
    backgroundColor: '#F5ECD9',
    webPreferences: {
      preload: nodePath.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  // Windows: screen-saver 级可保持在全屏窗口（含窗口化全屏游戏）之上
  floatingWin.setAlwaysOnTop(topmost, 'screen-saver');
  try { floatingWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch { /* ignore */ }
  floatingWin.setOpacity(opacity);
  bindWindow(floatingWin);
  floatingWin.loadURL(`${serverUrl}/index.html`);
  floatingWin.webContents.on('did-finish-load', () => {
    floatingWin.webContents.send('mode-changed', 'floating');
    floatingWin.webContents.send('topmost-changed', topmost);
    floatingWin.webContents.send('opacity-changed', opacity);
  });
  floatingWin.on('resized', saveState);
  floatingWin.on('moved', saveState);
  floatingWin.on('close', (e) => {
    // 允许通过系统菜单关闭悬浮窗时退回桌面窗口而非退出程序
    if (!app.isQuitting) {
      e.preventDefault();
      switchMode('desktop');
    }
  });
  return floatingWin;
}

function switchMode(mode) {
  if (mode !== 'desktop' && mode !== 'floating') return currentMode;
  if (mode === 'floating') {
    if (desktopWin && !desktopWin.isDestroyed()) desktopWin.hide();
    if (!floatingWin || floatingWin.isDestroyed()) createFloatingWindow(loadState());
    floatingWin.show();
    floatingWin.setAlwaysOnTop(topmost, 'screen-saver');
    floatingWin.focus();
  } else {
    if (floatingWin && !floatingWin.isDestroyed()) floatingWin.hide();
    if (!desktopWin || desktopWin.isDestroyed()) createDesktopWindow(loadState());
    desktopWin.show();
    desktopWin.focus();
  }
  currentMode = mode;
  notifyRenderers('mode-changed', mode);
  saveState();
  updateTrayMenu();
  return currentMode;
}

function setTopmost(flag) {
  topmost = Boolean(flag);
  if (currentMode !== 'floating' && topmost) switchMode('floating');
  if (floatingWin && !floatingWin.isDestroyed()) floatingWin.setAlwaysOnTop(topmost, 'screen-saver');
  notifyRenderers('topmost-changed', topmost);
  saveState();
  updateTrayMenu();
  return topmost;
}

function setWindowOpacity(value) {
  opacity = Math.min(1, Math.max(0.4, Number(value) || 1));
  if (floatingWin && !floatingWin.isDestroyed()) floatingWin.setOpacity(opacity);
  notifyRenderers('opacity-changed', opacity);
  saveState();
  return opacity;
}

function updateTrayMenu() {
  if (!tray) return;
  const updateItem = updateState.status === 'downloaded'
    ? { label: `新版本 v${updateState.latest} 已就绪 · 点击安装`, click: () => installUpdate() }
    : { label: '检查版本更新', click: () => { checkUpdate(); } };
  tray.setContextMenu(Menu.buildFromTemplate([
    updateItem,
    { type: 'separator' },
    { label: '显示桌面窗口', click: () => switchMode('desktop') },
    { label: '开启置顶悬浮窗', click: () => { setTopmost(true); switchMode('floating'); } },
    { type: 'separator' },
    { label: topmost ? '取消悬浮窗置顶' : '固定悬浮窗在最上层', click: () => setTopmost(!topmost) },
    { label: `透明度 ${Math.round(opacity * 100)}%（每档 +10%）`, click: () => setWindowOpacity(opacity >= 1 ? 0.6 : Math.min(1, opacity + 0.1)) },
    { type: 'separator' },
    { label: '退出', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function createTray() {
  const iconPath = nodePath.join(__dirname, 'icons', 'tray.png');
  const img = nativeImage.createFromPath(iconPath);
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
  tray.setToolTip('星布谷地工具箱 · Ctrl+Alt+G 呼出悬浮窗');
  tray.on('double-click', () => switchMode(currentMode === 'floating' ? 'desktop' : 'floating'));
  updateTrayMenu();
}

function registerIpc() {
  // 电脑端主进程直连源站公开搜索接口，补齐静态快照之外的物品与星空码（单次按需请求 + 10 分钟缓存）
  ipcMain.handle('shop:live-search', async (_, rawQuery) => {
    const q = String(rawQuery || '').trim().slice(0, 60);
    if (!q) return { items: [], total: 0 };
    const key = q.toLowerCase();
    const hit = LIVE_SEARCH_CACHE.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
    try {
      const url = `https://xbgd.sanha2333.cn/api/shop/shop/items?search=${encodeURIComponent(q)}&limit=100`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'xbgd-guide-toolbox/2.0 (+Electron live lookup)' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const items = (json?.data?.items || []).map((it) => ({
        id: it.id,
        itemName: it.item_name || '',
        starCode: it.star_code || '',
        authorName: it.author_name || '匿名',
        category: it.catalog_category || '未分类',
        subcategory: it.catalog_subcategory || '',
        catalogPrice: it.catalog_price ?? null,
        iconUrl: it.catalog_icon_url ? `https://xbgd.sanha2333.cn${it.catalog_icon_url}` : '',
        createdAt: it.created_at || '',
      }));
      const data = { items, total: Number(json?.data?.pagination?.total) || items.length };
      if (LIVE_SEARCH_CACHE.size > 80) LIVE_SEARCH_CACHE.delete(LIVE_SEARCH_CACHE.keys().next().value);
      LIVE_SEARCH_CACHE.set(key, { at: Date.now(), data });
      return data;
    } catch (err) {
      console.warn('[desktop] 在线检索失败:', err.message);
      return { items: [], total: 0, error: err.message };
    }
  });
  ipcMain.handle('window:get-mode', () => currentMode);
  ipcMain.handle('window:switch-mode', (_, mode) => switchMode(mode));
  ipcMain.handle('window:get-topmost', () => topmost);
  ipcMain.handle('window:set-topmost', (_, flag) => setTopmost(flag));
  ipcMain.handle('window:get-opacity', () => opacity);
  ipcMain.handle('window:set-opacity', (_, value) => setWindowOpacity(value));
  ipcMain.handle('window:maximize-toggle', () => {
    if (currentMode === 'floating') return false;
    const win = desktopWin;
    if (!win || win.isDestroyed()) return false;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:is-maximized', () => {
    const win = currentMode === 'floating' ? floatingWin : desktopWin;
    return Boolean(win && !win.isDestroyed() && win.isMaximized());
  });
  ipcMain.on('window:minimize', () => {
    const win = currentMode === 'floating' ? floatingWin : desktopWin;
    if (win && !win.isDestroyed()) win.minimize();
  });
  ipcMain.on('window:close', () => {
    app.isQuitting = true;
    app.quit();
  });
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('update:get-state', () => updateState);
  ipcMain.handle('update:get-prefs', () => ({ autoInstall: false }));
  ipcMain.handle('update:set-auto-install', () => false);
  ipcMain.handle('update:check', () => checkUpdate());
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:install', () => installUpdate());
}

// 自动化冒烟自检：真实打包后的主进程启动 → 创建窗口 → 加载用户端页面 → 检查桌面桥、导航与 BWiki 容器 → 写报告并退出
function runSmokeTest(win) {
  const reportPath = SMOKE_REPORT ? nodePath.resolve(SMOKE_REPORT) : '';
  const finish = (report, code) => {
    try {
      if (reportPath) {
        fs.mkdirSync(nodePath.dirname(reportPath), { recursive: true });
        fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
      } else {
        console.log(JSON.stringify(report));
      }
    } catch { /* ignore */ }
    setTimeout(() => app.exit(code), 150);
  };
  const timer = setTimeout(() => finish({ ok: false, error: 'smoke-timeout', appVersion: app.getVersion() }, 1), 25000);
  win.webContents.once('did-fail-load', (_e, code, desc) => {
    clearTimeout(timer);
    finish({ ok: false, error: `did-fail-load ${code} ${desc}`, appVersion: app.getVersion() }, 1);
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      const info = await win.webContents.executeJavaScript(`(async () => {
        const waitFor = async (fn, timeout = 8000) => {
          const start = Date.now();
          while (Date.now() - start < timeout) {
            const v = fn();
            if (v) return v;
            await new Promise((r) => setTimeout(r, 100));
          }
          return null;
        };
        await waitFor(() => document.querySelectorAll('#nav .nav-item').length >= 3);
        const navs = [...document.querySelectorAll('#nav .nav-item')].map((a) => a.textContent.trim());
        location.hash = '#wiki';
        await waitFor(() => document.querySelector('.wk-hero'));
        const wikiPortal = Boolean(document.querySelector('.wk-hero') && document.querySelector('[data-wiki-search-form]'));
        return {
          title: document.title,
          navs,
          hasBridge: Boolean(window.desktopBridge),
          version: window.desktopBridge ? await window.desktopBridge.getAppVersion() : '',
          wikiPortal,
          viewport: { w: innerWidth, h: innerHeight },
        };
      })()`);
      clearTimeout(timer);
      const ok = Boolean(info && info.hasBridge)
        && info.navs.includes('首页') && info.navs.includes('格连商店') && info.navs.includes('BWiki 图鉴')
        && info.wikiPortal === true
        && info.version === app.getVersion();
      finish({ ok, appVersion: app.getVersion(), ...info }, ok ? 0 : 1);
    } catch (err) {
      clearTimeout(timer);
      finish({ ok: false, error: String((err && err.message) || err), appVersion: app.getVersion() }, 1);
    }
  });
}

async function main() {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  const state = loadState();
  loadUpdatePrefs();
  setupWikiEmbedSession();
  serverUrl = await startServer(APP_DIR);
  registerIpc();
  createDesktopWindow(state);
  if (SMOKE_TEST) {
    runSmokeTest(desktopWin);
    return;
  }
  createTray();
  setupAutoUpdater();
  globalShortcut.register('Ctrl+Alt+G', () => switchMode(currentMode === 'floating' ? 'desktop' : 'floating'));
  app.on('second-instance', () => switchMode('desktop'));
}

app.whenReady().then(main).catch((err) => {
  console.error('[desktop] 启动失败', err);
  app.quit();
});

app.on('before-quit', () => {
  app.isQuitting = true;
  clearInterval(updateTimer);
  globalShortcut.unregisterAll();
  writeState();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
