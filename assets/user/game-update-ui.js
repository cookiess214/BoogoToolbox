// 桌面端大版本更新提示 UI（与 desktop/game-update.cjs 配合）
let state = { ok: false, phase: 'idle', localVersion: '', officialVersion: '', needUpdate: false, notice: null, error: '', message: '', launcherPath: '' };
let autoUpdate = true;
let toastFn = () => {};
let onChange = () => {};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function getGameUpdateState() { return state; }
export function getGameUpdateAuto() { return autoUpdate; }

export function mountGameUpdateUi(options = {}) {
  toastFn = options.toast || (() => {});
  onChange = options.onChange || (() => {});
  const bridge = window.desktopBridge;
  if (!bridge) return;
  const apply = (next) => {
    if (!next) return;
    state = next;
    if (typeof next.autoUpdate === 'boolean') autoUpdate = next.autoUpdate;
    onChange(state);
  };
  bridge.onGameUpdateStatus?.(apply);
  bridge.gameUpdateStatus?.().then(apply).catch(() => {});
}

export function updateBannerHtml() {
  if (!window.desktopBridge?.gameUpdateStatus) return '';
  const s = state;
  const show = s.needUpdate || ['updating', 'done', 'no-launcher', 'timeout', 'cancelled', 'error'].includes(s.phase);
  if (!show) return '';
  let cls = 'is-info';
  let title = '检测到游戏大版本更新';
  let desc = s.notice?.title || `官网版本 ${esc(s.officialVersion || '?')} · 本地版本 ${esc(s.localVersion || '?')}`;
  let actions = `<button class="side-upd-btn is-primary" type="button" data-game-upd="run">启动官方启动器更新</button>
    <button class="side-upd-btn" type="button" data-game-upd="dismiss">稍后</button>`;
  if (s.phase === 'updating') {
    cls = 'is-working';
    title = '正在通过官方启动器更新';
    desc = '检测到新版本后将自动关闭米哈游官方启动器…';
    actions = `<button class="side-upd-btn" type="button" data-game-upd="cancel">停止监测</button>`;
  } else if (s.phase === 'done') {
    cls = 'is-done';
    title = '游戏已更新完成';
    desc = s.message || `当前版本 ${s.localVersion}`;
    actions = '';
  } else if (['no-launcher', 'error', 'timeout', 'cancelled'].includes(s.phase)) {
    cls = 'is-warn';
    title = '更新未完成';
    desc = s.message || s.error || '请检查米哈游官方启动器';
    actions = `<button class="side-upd-btn is-primary" type="button" data-game-upd="run">重试</button>`;
  }
  return `<section class="side-upd ${cls}" aria-live="polite">
    <div class="side-upd-title">${title}</div>
    <div class="side-upd-desc">${desc}</div>
    ${actions ? `<div class="side-upd-actions">${actions}</div>` : ''}
  </section>`;
}

export function updateSettingsHtml() {
  const bridge = window.desktopBridge;
  if (!bridge?.gameUpdateStatus) return '';
  const s = state;
  const phaseText = {
    idle: '尚未检查', upToDate: '已是最新', 'up-to-date': '已是最新',
    available: '需要启动器更新', updating: '官方启动器更新中', done: '更新完成',
    'no-launcher': '未找到启动器', timeout: '等待更新超时', cancelled: '已取消', error: '检查失败',
  }[s.phase] || s.phase || '尚未检查';
  return `
    <div class="settings-group"><div class="settings-group-title">游戏大版本更新</div>
      <div class="settings-row"><span class="row-label">自动启动器更新</span>
        <span class="chips">
          <button class="chip ${autoUpdate ? 'is-active' : ''}" type="button" data-game-upd="auto-on">开启</button>
          <button class="chip ${!autoUpdate ? 'is-active' : ''}" type="button" data-game-upd="auto-off">关闭</button>
        </span></div>
      <div class="settings-row"><span class="row-label">版本状态</span>
        <span class="muted">本地 ${esc(s.localVersion || '未读取')} · 官网 ${esc(s.officialVersion || '未获取')} · ${esc(phaseText)}</span></div>
      ${s.notice?.title ? `<div class="settings-row"><span class="row-label">更新公告</span><span class="muted">${esc(s.notice.title)}</span></div>` : ''}
      ${s.launcherPath ? `<div class="settings-row"><span class="row-label">官方启动器</span><span class="muted mono">${esc(s.launcherPath)}</span></div>` : ''}
      ${s.message || s.error ? `<p class="field-hint">${esc(s.message || s.error)}</p>` : ''}
      <div class="settings-row"><span class="row-label">手动操作</span>
        <span class="row-actions">
          <button class="btn btn-sm" type="button" data-game-upd="check">检查更新</button>
          <button class="btn btn-sm btn-primary" type="button" data-game-upd="run">启动官方启动器更新</button>
        </span></div>
      <p class="field-hint">从游戏官网与公告检测需要米哈游官方启动器才能完成的大版本更新；检测到后自动启动启动器，游戏版本升级后自动关闭启动器。</p>
    </div>`;
}

export async function handleGameUpdateClick(e) {
  const btn = e.target.closest('[data-game-upd]');
  if (!btn) return false;
  const bridge = window.desktopBridge;
  if (!bridge?.gameUpdateStatus) return true;
  const act = btn.dataset.gameUpd;
  try {
    if (act === 'auto-on' || act === 'auto-off') {
      state = await bridge.gameUpdateAuto(act === 'auto-on');
      toastFn(act === 'auto-on' ? '已开启自动启动器更新' : '已关闭自动启动器更新', 'ok');
    } else if (act === 'check') {
      toastFn('正在从游戏官网与公告检查大版本更新…');
      state = await bridge.gameUpdateCheck();
      toastFn(state.needUpdate ? `检测到新版本 ${state.officialVersion}，需要官方启动器更新` : `当前已是最新版本 ${state.localVersion || state.officialVersion || ''}`, 'ok');
    } else if (act === 'run') {
      toastFn('正在启动米哈游官方启动器，更新完成后会自动关闭…');
      state = await bridge.gameUpdateRun({ force: true });
    } else if (act === 'dismiss') {
      state = await bridge.gameUpdateDismiss();
    } else if (act === 'cancel') {
      state = await bridge.gameUpdateCancel();
      toastFn('已停止监测启动器更新');
    }
    if (typeof state?.autoUpdate === 'boolean') autoUpdate = state.autoUpdate;
    onChange(state);
  } catch (err) {
    toastFn(`操作失败：${err?.message || err}`);
  }
  return true;
}
