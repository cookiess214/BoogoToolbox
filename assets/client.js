// 电脑端适配层：无边框窗口自绘控制组件（最小化/最大化/关闭）+ 悬浮窗控制 + 手动更新交互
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

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

// 将更新说明（Markdown 文本）安全渲染为简洁的列表/段落，禁止执行任何 HTML
function renderNotes(raw) {
  const text = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '<p class="update-notes-empty">该版本未提供更新说明，可点击下方链接前往 GitHub Release 查看。</p>';
  let html = '';
  let inList = false;
  const closeList = () => { if (inList) { html += '</ul>'; inList = false; } };
  const clean = (line) => line
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1（$2）')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) { closeList(); continue; }
    if (/^#{1,6}\s/.test(line)) {
      closeList();
      html += `<div class="update-note-h">${escapeText(clean(line.replace(/^#{1,6}\s*/, '')))}</div>`;
      continue;
    }
    if (/^([-*·]|\d+\.)\s+/.test(line)) {
      if (!inList) { html += '<ul class="update-note-list">'; inList = true; }
      html += `<li>${escapeText(clean(line.replace(/^([-*·]|\d+\.)\s+/, '')))}</li>`;
      continue;
    }
    if (/^---+$/.test(line)) { closeList(); html += '<hr class="update-note-hr" />'; continue; }
    closeList();
    html += `<p>${escapeText(clean(line))}</p>`;
  }
  closeList();
  return html;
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
    <button class="icon-btn sm" type="button" data-d="max" title="最大化" aria-label="最大化">${icon('maximize', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="close" title="关闭" aria-label="关闭">${icon('close', 15)}</button>
    <div class="update-pop" id="update-pop" hidden></div>`;
  const topbarInner = document.querySelector('.topbar-inner');
  if (topbarInner) topbarInner.appendChild(bar);

  const state = {
    mode: 'desktop', topmost: false, opacity: 1, popOpen: false,
    updateOpen: false, notified: false, maximized: false,
    version: '', latest: '', status: 'idle', percent: 0,
    transferred: 0, total: 0, error: '', notes: '', releaseUrl: '',
  };
  const floatBtn = bar.querySelector('[data-d="float"]');
  const topBtn = bar.querySelector('[data-d="top"]');
  const updateBtn = bar.querySelector('[data-d="update"]');
  const maxBtn = bar.querySelector('[data-d="max"]');
  const pop = bar.querySelector('.opacity-pop');
  const range = bar.querySelector('#float-opacity');
  const val = bar.querySelector('#opacity-val');
  const updPop = bar.querySelector('#update-pop');

  const STATUS_TEXT = {
    idle: '尚未检查更新',
    dev: '开发模式：打包安装后启用更新检查',
    checking: '正在检查新版本…',
    available: '发现新版本，请查看更新内容后选择是否下载',
    'not-available': '当前已是最新版本',
    downloading: '正在下载更新包…',
    downloaded: '下载完成，可立即安装并重启',
    error: '检查或下载更新失败',
  };

  function paintMaxButton() {
    const isMax = Boolean(state.maximized);
    maxBtn.innerHTML = icon(isMax ? 'restore' : 'maximize', 15);
    const label = isMax ? '还原' : '最大化';
    maxBtn.title = label;
    maxBtn.setAttribute('aria-label', label);
  }

  function paintUpdate() {
    const hasNew = ['available', 'downloading', 'downloaded'].includes(state.status);
    updateBtn.classList.toggle('has-update', hasNew);
    updateBtn.title = hasNew ? `版本更新：v${state.latest || '新版本'}` : '检查版本更新';
    updPop.hidden = !state.updateOpen;
    if (!state.updateOpen) return;

    const msg = STATUS_TEXT[state.status] || state.status || '';
    const versionLines = `
      <div class="update-pop-line"><span>当前版本</span><strong class="num">v${escapeText(state.version || '—')}</strong></div>
      <div class="update-pop-line"><span>最新版本</span><strong class="num">${state.latest ? `v${escapeText(state.latest)}` : '—'}</strong></div>`;
    const releaseLink = state.releaseUrl
      ? `<a class="update-release-link" href="${escapeText(state.releaseUrl)}" target="_blank" rel="noopener noreferrer">在 GitHub 查看完整发布说明 ${icon('external', 13)}</a>`
      : '';

    let body = '';
    if (state.status === 'available') {
      body = `<div class="update-notes-head">更新内容</div>
        <div class="update-notes">${renderNotes(state.notes)}</div>
        ${releaseLink}
        <div class="update-actions">
          <button class="btn btn-primary btn-sm" type="button" data-u="download">${icon('download', 14)}下载更新</button>
          <button class="btn btn-sm" type="button" data-u="close">暂不更新</button>
        </div>`;
    } else if (state.status === 'downloading') {
      const percent = Math.max(0, Math.min(100, Number(state.percent) || 0));
      body = `<div class="update-bar"><span style="width:${Math.max(1, percent)}%"></span></div>
        <div class="update-pop-line"><span>下载进度</span><strong class="num">${Math.round(percent)}% · ${formatBytes(state.transferred)} / ${formatBytes(state.total)}</strong></div>
        <p class="update-hint">正在下载更新包，请保持网络连接；下载完成后由你决定是否立即安装。</p>`;
    } else if (state.status === 'downloaded') {
      body = `<div class="update-notes-head">更新内容</div>
        <div class="update-notes">${renderNotes(state.notes)}</div>
        ${releaseLink}
        <p class="update-hint">更新包已下载完成。点击「立即安装并重启」会关闭当前程序、静默安装新版本并重新启动。</p>
        <div class="update-actions">
          <button class="btn btn-primary btn-sm" type="button" data-u="install">${icon('refresh', 14)}立即安装并重启</button>
          <button class="btn btn-sm" type="button" data-u="close">稍后安装</button>
        </div>`;
    } else if (state.status === 'checking') {
      body = `<div class="update-actions"><button class="btn btn-primary btn-sm" type="button" data-u="check" disabled>${icon('refresh', 14)}检查中…</button></div>`;
    } else if (state.status === 'error') {
      body = `<div class="update-actions"><button class="btn btn-primary btn-sm" type="button" data-u="check">${icon('refresh', 14)}重新检查</button></div>`;
    } else {
      body = `<div class="update-actions"><button class="btn btn-primary btn-sm" type="button" data-u="check">${icon('refresh', 14)}检查更新</button></div>`;
    }

    updPop.innerHTML = `
      <div class="update-pop-title"><span>版本更新</span><button class="icon-btn sm" type="button" data-u="close" aria-label="关闭">${icon('close', 14)}</button></div>
      ${versionLines}
      <p class="update-msg">${escapeText(msg)}${state.error && state.status === 'error' ? `：${escapeText(state.error)}` : ''}</p>
      ${body}`;
  }

  function applyUpdateState(patch) {
    const prevStatus = state.status;
    Object.assign(state, patch || {});
    if (patch && patch.status === 'checking') state.notified = false;
    if ((state.status === 'available' || state.status === 'downloaded') && !state.notified) {
      state.notified = true;
      state.updateOpen = true;
      toast(state.status === 'downloaded' ? `新版本 v${state.latest} 已下载完成，可立即安装` : `发现新版本 v${state.latest}，请选择是否下载`);
    }
    paintUpdate();
    if (prevStatus !== state.status && state.status === 'available') paintUpdate();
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
    maxBtn.hidden = state.mode === 'floating';
    paintMaxButton();
    paintUpdate();
  }

  async function refresh() {
    const [mode, topmost, opacity, version, maximized] = await Promise.all([
      bridge.getMode(), bridge.getAlwaysOnTop(), bridge.getOpacity(),
      bridge.getAppVersion?.() || Promise.resolve(''),
      bridge.isMaximized?.() || Promise.resolve(false),
    ]);
    state.mode = mode;
    state.topmost = topmost;
    state.opacity = opacity;
    state.version = version;
    state.maximized = Boolean(maximized);
    paint();
  }

  bar.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-d], [data-u]');
    if (!btn) return;
    if (btn.dataset.u) {
      const action = btn.dataset.u;
      if (action === 'close') { state.updateOpen = false; paintUpdate(); return; }
      if (action === 'check') {
        state.notified = false;
        await bridge.checkUpdate?.();
        return;
      }
      if (action === 'download') {
        const res = await bridge.downloadUpdate?.();
        if (res && res.error) toast(`下载失败：${res.error}`);
        return;
      }
      if (action === 'install') {
        await bridge.installUpdate?.();
        return;
      }
      return;
    }
    const action = btn.dataset.d;
    if (action === 'float') {
      await bridge.switchMode(state.mode === 'floating' ? 'desktop' : 'floating');
      state.mode = await bridge.getMode();
      toast(state.mode === 'floating' ? '已进入悬浮窗模式' : '已返回桌面窗口');
      paint();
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
      if (state.updateOpen && state.status === 'idle') {
        state.notified = false;
        await bridge.checkUpdate?.();
      }
    } else if (action === 'min') {
      bridge.minimize();
    } else if (action === 'max') {
      const maximized = await bridge.toggleMaximize?.();
      if (typeof maximized === 'boolean') { state.maximized = maximized; paint(); }
    } else if (action === 'close') {
      bridge.close();
    }
  });

  // 桌面主窗口：双击顶部拖拽区域切换最大化/还原
  const topbar = document.querySelector('.topbar');
  if (topbar) {
    topbar.addEventListener('dblclick', async (e) => {
      if (state.mode !== 'desktop') return;
      if (e.target.closest('a, button, input, textarea, select, .search-wrap, .search-panel, .desktop-controls, .update-pop, .opacity-pop')) return;
      const maximized = await bridge.toggleMaximize?.();
      if (typeof maximized === 'boolean') { state.maximized = maximized; paint(); }
    });
  }

  range.addEventListener('input', () => {
    const v = Number(range.value) / 100;
    state.opacity = v;
    val.textContent = `${range.value}%`;
    bridge.setOpacity(v);
  });

  bridge.onModeChange((mode) => { state.mode = mode; if (mode !== 'floating') state.popOpen = false; paint(); });
  bridge.onTopmostChange((v) => { state.topmost = v; paint(); });
  bridge.onOpacityChange((v) => { state.opacity = v; paint(); });
  bridge.onMaximizedChange?.((v) => { state.maximized = Boolean(v); paintMaxButton(); });
  bridge.onUpdateState?.(applyUpdateState);
  refresh();
}

// Android 用户端：检查更新入口（仅在注入 XbgdAndroid 桥的安卓包中显示）
if (window.XbgdAndroid) setupAndroidUpdateButton();
function setupAndroidUpdateButton() {
  const bar = document.querySelector('.topbar-inner');
  if (!bar) return;
  const upd = document.createElement('button');
  upd.className = 'icon-btn';
  upd.type = 'button';
  upd.id = 'android-update-btn';
  upd.title = '检查更新';
  upd.setAttribute('aria-label', '检查更新');
  upd.innerHTML = icon('download', 18);
  upd.addEventListener('click', () => window.XbgdAndroid.checkUpdate?.());
  bar.appendChild(upd);
}
