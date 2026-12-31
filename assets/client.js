// 电脑端适配层：无边框窗口自绘控制组件（最小化/最大化/关闭）+ 悬浮窗控制 + 手动更新交互
import { icon } from './icons.js';
import { toast } from './store.js';

const root = document.documentElement;
root.dataset.client = window.desktopBridge ? 'desktop' : (window.XbgdAndroid ? 'android' : 'web');
// 安卓系统悬浮窗内打开的页面（FloatingWindowService 追加 ?float=1）：隐藏顶栏并紧凑化底部导航
try { if (new URLSearchParams(location.search).has('float')) root.dataset.float = '1'; } catch { /* ignore */ }
if (window.desktopBridge) {
  try { if (new URLSearchParams(location.search).has('floatsearch')) root.dataset.desktopsearch = '1'; } catch { /* ignore */ }
}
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
    <button class="icon-btn sm" type="button" data-d="settings" title="设置" aria-label="设置">${icon('sliders', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="update" title="版本更新" aria-label="版本更新">${icon('download', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="min" title="最小化" aria-label="最小化">${icon('minimize', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="max" title="最大化" aria-label="最大化">${icon('maximize', 15)}</button>
    <button class="icon-btn sm" type="button" data-d="close" title="关闭" aria-label="关闭">${icon('close', 15)}</button>
    <div class="update-pop" id="update-pop" hidden></div>`;
  const topbarInner = document.querySelector('.topbar-inner');
  if (topbarInner) topbarInner.appendChild(bar);

  const state = {
    mode: 'desktop', topmost: false, opacity: 1,
    updateOpen: false, notified: false, maximized: false,
    version: '', latest: '', status: 'idle', percent: 0,
    transferred: 0, total: 0, error: '', notes: '', releaseUrl: '',
  };
  const floatBtn = bar.querySelector('[data-d="float"]');
  const topBtn = bar.querySelector('[data-d="top"]');
  const updateBtn = bar.querySelector('[data-d="update"]');
  const maxBtn = bar.querySelector('[data-d="max"]');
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
    if (state.mode === 'floating') {
      maxBtn.innerHTML = icon('expandDiag', 15);
      maxBtn.title = '放大化';
      maxBtn.setAttribute('aria-label', '放大化');
      return;
    }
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
    const isFloat = state.mode === 'floating';
    floatBtn.innerHTML = icon(isFloat ? 'panel' : 'search', 15);
    floatBtn.title = isFloat ? '收起为悬浮搜索框' : '打开悬浮搜索框';
    floatBtn.setAttribute('aria-label', isFloat ? '收起为悬浮搜索框' : '打开悬浮搜索框');
    topBtn.innerHTML = icon('pin', 15);
    topBtn.classList.toggle('is-on', state.topmost);
    topBtn.title = state.topmost ? '已置顶：始终显示在其他窗口上方' : '未置顶：点击开启置顶';
    maxBtn.hidden = false;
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
      if (state.mode === 'floating') {
        await bridge.collapseToSearch?.();
        state.mode = await bridge.getMode();
        paint();
      } else {
        await bridge.showFloatingSearch?.();
      }
    } else if (action === 'top') {
      const next = await bridge.setAlwaysOnTop(!state.topmost);
      state.topmost = next;
      paint();
      toast(next ? '已固定在所有窗口最上层' : '已取消置顶');
    } else if (action === 'settings') {
      location.hash = '#settings';
    } else if (action === 'update') {
      state.updateOpen = !state.updateOpen;
      paint();
      if (state.updateOpen && state.status === 'idle') {
        state.notified = false;
        await bridge.checkUpdate?.();
      }
    } else if (action === 'min') {
      bridge.minimize();
    } else if (action === 'max') {
      if (state.mode === 'floating') {
        // 大悬浮窗的「放大化」：按设置打开锁定置顶悬浮窗或正常软件页面
        await bridge.expandFloating?.('');
        state.mode = await bridge.getMode();
        paint();
        return;
      }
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
      if (e.target.closest('a, button, input, textarea, select, .search-wrap, .search-panel, .desktop-controls, .update-pop')) return;
      const maximized = await bridge.toggleMaximize?.();
      if (typeof maximized === 'boolean') { state.maximized = maximized; paint(); }
    });
  }

  bridge.onModeChange((mode) => { state.mode = mode; paint(); });
  bridge.onTopmostChange((v) => { state.topmost = v; paint(); });
  bridge.onOpacityChange((v) => { state.opacity = v; paint(); });
  bridge.onMaximizedChange?.((v) => { state.maximized = Boolean(v); paintMaxButton(); });
  bridge.onNavigateHash?.((hash) => {
    if (typeof hash === 'string' && hash.startsWith('#')) location.hash = hash;
  });
  bridge.onUpdateState?.(applyUpdateState);
  refresh();
}

// Android 用户端：悬浮窗快捷开关 + 检查更新入口（仅在注入 XbgdAndroid 桥的安卓包中显示）
if (window.XbgdAndroid) setupAndroidUpdateButton();
function setupAndroidUpdateButton() {
  const bar = document.querySelector('.topbar-inner');
  if (!bar) return;
  const floatBtn = document.createElement('button');
  floatBtn.className = 'icon-btn';
  floatBtn.type = 'button';
  floatBtn.id = 'android-float-btn';
  floatBtn.title = '悬浮窗模式（可拖动、可调大小）';
  floatBtn.setAttribute('aria-label', '悬浮窗模式');
  floatBtn.innerHTML = icon('panel', 18);
  floatBtn.addEventListener('click', () => window.XbgdAndroid.toggleFloating?.());
  const upd = document.createElement('button');
  upd.className = 'icon-btn';
  upd.type = 'button';
  upd.id = 'android-update-btn';
  upd.title = '检查更新';
  upd.setAttribute('aria-label', '检查更新');
  upd.innerHTML = icon('download', 18);
  upd.addEventListener('click', () => window.XbgdAndroid.checkUpdate?.());
  bar.appendChild(floatBtn);
  bar.appendChild(upd);
}

// ===== Android 底部缩减版胶囊导航（首页/图鉴/搜索/工具/设置，固定顺序：首页最左、搜索居中、设置最右） =====
const DOCK_ITEMS = [
  { id: 'home', icon: 'home', label: '首页', href: '#home' },
  { id: 'wiki', icon: 'book', label: '图鉴', href: '#wiki' },
  { id: 'search', icon: 'search', label: '搜索', href: '#search' },
  { id: 'hub', icon: 'sliders', label: '工具', href: '#hub' },
  { id: 'settings', icon: 'settings', label: '设置', href: '#settings' },
];
const DOCK_HUB_SECTIONS = ['hub', 'tools', 'shop', 'mutual', 'community', 'ranking', 'blueprints', 'maps', 'friends', 'activities', 'planet', 'invite', 'team', 'guides', 'gallery', 'links', 'notices'];

function dockSection() {
  const raw = location.hash.replace(/^#/, '') || 'home';
  if (raw.startsWith('wiki')) return 'wiki';
  if (raw.startsWith('guide/')) return 'hub';
  const section = raw.split('?')[0];
  if (section === 'home') return 'home';
  if (section === 'search') return 'search';
  if (section === 'settings') return 'settings';
  if (DOCK_HUB_SECTIONS.includes(section)) return 'hub';
  return 'home';
}

function setupDock() {
  if (root.dataset.client !== 'android') return;
  const dock = document.getElementById('dock');
  if (!dock) return;
  dock.innerHTML = `<span class="dock-pill" aria-hidden="true"></span>${DOCK_ITEMS.map((it) => `
    <button class="dock-item" type="button" data-dock="${it.id}" aria-label="${it.label}">
      ${icon(it.icon, 20)}<span>${it.label}</span>
    </button>`).join('')}`;
  dock.hidden = false;
  document.body.classList.add('has-dock');

  const pill = dock.querySelector('.dock-pill');
  const paint = (active) => {
    dock.querySelectorAll('.dock-item').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.dock === active));
    const btn = dock.querySelector('.dock-item.is-active');
    if (!btn || !pill) { if (pill) pill.style.opacity = '0'; return; }
    const dr = dock.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    pill.style.opacity = '1';
    pill.style.transform = `translateX(${Math.round(br.left - dr.left)}px)`;
    pill.style.width = `${Math.round(br.width)}px`;
  };
  paint(dockSection());

  dock.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dock]');
    if (!btn) return;
    const item = DOCK_ITEMS.find((x) => x.id === btn.dataset.dock);
    if (!item) return;
    if (dockSection() === item.id && location.hash === item.href) {
      document.getElementById('main')?.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    location.hash = item.href;
  });

  let raf = 0;
  const refresh = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { raf = 0; paint(dockSection()); });
  };
  window.addEventListener('hashchange', refresh);
  window.addEventListener('resize', refresh);
  try { new ResizeObserver(refresh).observe(dock); } catch { /* ignore */ }
  requestAnimationFrame(() => paint(dockSection()));
}

// ===== Android 边缘滑动返回：左缘右滑返回上一页，带进度光条反馈 =====
if (root.dataset.client === 'android') {
  let sx = 0, sy = 0, tracking = false, veil = null;
  const ensureVeil = () => {
    if (!veil) { veil = document.createElement('div'); veil.className = 'back-veil'; document.body.appendChild(veil); }
    return veil;
  };
  document.addEventListener('touchstart', (e) => {
    const t0 = e.touches[0];
    const blocked = e.target.closest?.('.code-deck-mask, .dock, input, textarea, select, .deck-stage');
    tracking = !blocked && t0.clientX <= 28 && window.history.length > 1;
    sx = t0.clientX; sy = t0.clientY;
    if (tracking) ensureVeil().classList.add('is-active');
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!tracking || !veil) return;
    const dx = Math.max(0, e.touches[0].clientX - sx);
    veil.style.setProperty('--back-progress', String(Math.min(dx / 160, 1)));
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.changedTouches[0].clientX - sx;
    const dyAbs = Math.abs(e.changedTouches[0].clientY - sy);
    if (veil) { veil.classList.remove('is-active'); veil.style.setProperty('--back-progress', '0'); }
    if (dx > 96 && dyAbs < 72) window.history.back();
  }, { passive: true });
}

setupDock();
