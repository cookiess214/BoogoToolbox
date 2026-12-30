// 电脑端适配层：Electron 悬浮窗控制 + GitHub Releases 自动更新交互
import { icon } from './icons.js';
import { toast } from './store.js';

const root = document.documentElement;
const bridge = window.desktopBridge;
if (bridge) setupDesktopBridge();

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

function setupDesktopBridge() {
  const bar = document.createElement('div');
  bar.className = 'desktop-controls no-drag';
  bar.innerHTML = `
    <button class="icon-btn sm" type="button" data-d="float" title="切换悬浮窗 (Ctrl+Alt+G)" aria-label="切换悬浮窗"></button>
    <button class="icon-btn sm" type="button" data-d="top" title="置顶开关" aria-label="置顶开关"></button>
    <div class="opacity-pop" hidden>
      <label for="float-opacity">窗口透明度 <span class="num" id="opacity-val">100%</span></label>
      <input id="float-opacity" type="range" min="40" max="100" step="5" value="100" />
    </div>
    <button class="icon-btn sm" type="button" data-d="opacity" title="透明度" aria-label="透明度">${icon('sliders', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="update" title="版本更新" aria-label="版本更新">${icon('download', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="min" title="最小化" aria-label="最小化">${icon('minimize', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="close" title="关闭" aria-label="关闭">${icon('close', 15)}</button>
    <div class="update-pop" id="update-pop" hidden></div>`;
  const topbarInner = document.querySelector('.topbar-inner');
  if (topbarInner) topbarInner.appendChild(bar);

  const state = {
    mode: 'desktop', topmost: false, opacity: 1, popOpen: false,
    updateOpen: false, notified: false,
    version: '', latest: '', status: 'idle', percent: 0,
    transferred: 0, total: 0, error: '', autoInstall: false,
  };
  const floatBtn = bar.querySelector('[data-d="float"]');
  const topBtn = bar.querySelector('[data-d="top"]');
  const updateBtn = bar.querySelector('[data-d="update"]');
  const pop = bar.querySelector('.opacity-pop');
  const range = bar.querySelector('#float-opacity');
  const val = bar.querySelector('#opacity-val');
  const updPop = bar.querySelector('#update-pop');

  const STATUS_TEXT = {
    idle: '尚未检查更新',
    dev: '开发模式：打包安装后启用自动更新',
    checking: '正在检查 GitHub Releases…',
    available: '发现新版本，正在自动下载…',
    'not-available': '当前已是最新版本',
    downloading: '正在下载更新包…',
    downloaded: '下载完成，可立即安装并重启',
    error: '检查或下载更新失败',
  };

  function paintUpdate() {
    const hasNew = ['available', 'downloading', 'downloaded'].includes(state.status);
    updateBtn.classList.toggle('has-update', hasNew);
    updateBtn.title = hasNew ? `版本更新：${state.latest || '新版本'}` : '检查版本更新';
    updPop.hidden = !state.updateOpen;
    if (!state.updateOpen) return;

    const msg = STATUS_TEXT[state.status] || state.status;
    const progress = state.status === 'downloading'
      ? `<div class="update-bar"><span style="width:${Math.max(1, Math.min(100, state.percent))}%"></span></div>
         <div class="update-pop-line"><span>下载进度</span><strong class="num">${Math.round(state.percent)}% · ${formatBytes(state.transferred)} / ${formatBytes(state.total)}</strong></div>`
      : '';
    const primary = state.status === 'downloaded'
      ? `<button class="btn btn-primary btn-sm" type="button" data-u="install">${icon('refresh', 14)}立即更新并安装</button>`
      : `<button class="btn btn-primary btn-sm" type="button" data-u="check">${icon('refresh', 14)}${state.status === 'checking' ? '检查中…' : '检查更新'}</button>`;
    updPop.innerHTML = `
      <div class="update-pop-title"><span>版本更新</span><button class="icon-btn sm" type="button" data-u="close" aria-label="关闭">${icon('close', 14)}</button></div>
      <div class="update-pop-line"><span>当前版本</span><strong class="num">v${state.version || '—'}</strong></div>
      <div class="update-pop-line"><span>最新版本</span><strong class="num">${state.latest ? `v${state.latest}` : '—'}</strong></div>
      <p class="update-msg">${msg}${state.error && state.status === 'error' ? `：${state.error}` : ''}</p>
      ${progress}
      <label class="update-auto"><input type="checkbox" data-u="auto" ${state.autoInstall ? 'checked' : ''}>下载完成后自动安装并重启</label>
      <div class="update-actions">${primary}</div>`;
  }

  function applyUpdateState(patch) {
    Object.assign(state, patch || {});
    if ((state.status === 'available' || state.status === 'downloaded') && !state.notified) {
      state.notified = true;
      state.updateOpen = true;
      toast(state.status === 'downloaded' ? `新版本 v${state.latest} 已下载完成，可安装` : `发现新版本 v${state.latest}，正在自动下载`);
    }
    paintUpdate();
  }

  function paint() {
    root.dataset.mode = state.mode;
    floatBtn.innerHTML = icon(state.mode === 'floating' ? 'panel' : 'grid', 15);
    topBtn.innerHTML = icon('shield', 15);
    topBtn.classList.toggle('is-on', state.topmost);
    topBtn.title = state.topmost ? '已置顶：始终显示在其他窗口上方' : '未置顶：点击开启置顶';
    range.value = String(Math.round(state.opacity * 100));
    val.textContent = `${Math.round(state.opacity * 100)}%`;
    pop.hidden = !state.popOpen || state.mode !== 'floating';
    paintUpdate();
  }

  async function refresh() {
    const [mode, topmost, opacity, version, updatePrefs] = await Promise.all([
      bridge.getMode(), bridge.getAlwaysOnTop(), bridge.getOpacity(),
      bridge.getAppVersion?.() || Promise.resolve(''),
      bridge.getUpdatePrefs?.() || Promise.resolve({ autoInstall: false }),
    ]);
    state.mode = mode;
    state.topmost = topmost;
    state.opacity = opacity;
    state.version = version;
    state.autoInstall = Boolean(updatePrefs.autoInstall);
    paint();
  }

  bar.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-d], [data-u]');
    if (!btn) return;
    if (btn.dataset.u) {
      const action = btn.dataset.u;
      if (action === 'close') { state.updateOpen = false; paintUpdate(); return; }
      if (action === 'check') { await bridge.checkUpdate?.(); return; }
      if (action === 'install') { await bridge.installUpdate?.(); return; }
      return;
    }
    const action = btn.dataset.d;
    if (action === 'float') {
      await bridge.switchMode(state.mode === 'floating' ? 'desktop' : 'floating');
      toast(await bridge.getMode() === 'floating' ? '已进入悬浮窗模式' : '已返回桌面窗口');
    } else if (action === 'top') {
      const next = await bridge.setAlwaysOnTop(!state.topmost);
      state.topmost = next;
      paint();
      toast(next ? '已固定在所有窗口最上层' : '已取消置顶');
    } else if (action === 'opacity') {
      state.popOpen = !state.popOpen;
      state.updateOpen = false;
      paint();
    } else if (action === 'update') {
      state.updateOpen = !state.updateOpen;
      state.popOpen = false;
      paint();
      if (state.updateOpen && state.status === 'idle') await bridge.checkUpdate?.();
    } else if (action === 'min') {
      bridge.minimize();
    } else if (action === 'close') {
      bridge.close();
    }
  });

  updPop.addEventListener('change', async (e) => {
    const cb = e.target.closest('[data-u="auto"]');
    if (!cb) return;
    state.autoInstall = cb.checked;
    await bridge.setAutoInstall?.(cb.checked);
  });

  range.addEventListener('input', () => {
    const v = Number(range.value) / 100;
    state.opacity = v;
    val.textContent = `${range.value}%`;
    bridge.setOpacity(v);
  });

  bridge.onModeChange((mode) => { state.mode = mode; if (mode !== 'floating') state.popOpen = false; paint(); });
  bridge.onTopmostChange((v) => { state.topmost = v; paint(); });
  bridge.onOpacityChange((v) => { state.opacity = v; paint(); });
  bridge.onUpdateState?.(applyUpdateState);
  refresh();
}
