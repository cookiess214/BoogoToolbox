// 桌面端固定右栏：游戏官方公告（可滚动）+ 最新兑换码（可滚动、点击复制）+ 底部开始游戏
import { icon } from '../icons.js';
import { loadRedeemCodes, copyCode, REDEEM_SOURCE_URL } from './redeem.js';
import { updateBannerHtml, handleGameUpdateClick } from './game-update-ui.js';

let ctx = null;
let codeState = { codes: [], fetchedAt: 0, offline: false };
let loadTimer = null;
const SERVER_KEY = 'xbgd-redeem-server';
let codeServer = 'cn';
try { codeServer = localStorage.getItem(SERVER_KEY) === 'global' ? 'global' : 'cn'; } catch { /* ignore */ }

function serverCodes() {
  const list = codeState.codes || [];
  if (codeServer === 'global') return list.filter((c) => c.server === '国际服');
  return list.filter((c) => c.server !== '国际服');
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function announceRows() {
  const bw = ctx.getBwiki();
  if (bw?.announce?.length) {
    return bw.announce.slice(0, 20).map((a) => ({
      tag: a.tag || '公告', title: a.title || '', date: a.date || '', href: a.href || '', external: a.external,
    }));
  }
  const shop = ctx.getShop();
  return (shop?.announcements || []).slice(0, 20).map((a) => ({
    tag: '公告', title: a.title || '', date: String(a.publishAt || '').slice(5, 10), href: '#notices', external: false,
  }));
}

function codeRowsHtml() {
  const list = serverCodes();
  if (!list.length) return `<div class="side-empty">暂无可用${codeServer === 'global' ? '国际服' : '国服'}兑换码</div>`;
  return list.map((c, idx) => `
    <button class="side-code" type="button" data-copy-code="${esc(c.code)}" title="点击复制兑换码 ${esc(c.code)}">
      <span class="side-code-idx num">${String(idx + 1).padStart(2, '0')}</span>
      <span class="side-code-body">
        <span class="side-code-value mono">${esc(c.code)}${c.server ? `<em class="side-code-server">${esc(c.server)}</em>` : ''}</span>
        <span class="side-code-reward">${esc(c.reward || '游戏内兑换奖励')}</span>
        ${c.expiry && c.expiry !== '未公布' ? `<span class="side-code-exp">有效期至 ${esc(c.expiry)}</span>` : ''}
      </span>
      <span class="side-code-copy">${icon('copy', 15)}</span>
    </button>`).join('');
}

function announceHtml() {
  const rows = announceRows();
  return rows.length ? rows.map((a) => {
    const href = a.href || '#notices';
    const ext = a.external || /^https?:\/\//i.test(href);
    return `<a class="side-news" href="${esc(href)}" ${ext ? 'target="_blank" rel="noopener noreferrer"' : ''} title="${esc(a.title)}">
      <span class="side-news-tag">${esc(a.tag)}</span>
      <span class="side-news-body"><span class="side-news-title">${esc(a.title)}</span>
        ${a.date ? `<span class="side-news-date">${esc(a.date)}</span>` : ''}</span>
      ${icon(ext ? 'external' : 'arrowRight', 13)}
    </a>`;
  }).join('') : '<div class="side-empty">公告加载中，请稍候…</div>';
}

function render() {
  const root = document.getElementById('side-pane');
  if (!root || !ctx) return;
  const sourceNote = codeState.offline
    ? '离线快照 · 点击刷新尝试同步星布终端 / BWiki'
    : `星布终端攻略站 + BWiki · 每 12 小时同步官方${codeState.fetchedAt ? ` · ${new Date(codeState.fetchedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 更新` : ''}`;
  root.innerHTML = `
    ${updateBannerHtml()}
    <section class="side-block side-block-news">
      <div class="side-head">
        <span class="side-head-title">${icon('bell', 15)}<span>游戏官方公告</span></span>
        <span class="side-head-actions">
          <button class="side-icon-btn" type="button" data-side-refresh="bwiki" title="刷新官方公告" aria-label="刷新官方公告">${icon('refresh', 14)}</button>
          <a class="side-icon-btn" href="https://planet.mihoyo.com/news" target="_blank" rel="noopener noreferrer" title="前往星布谷地官网" aria-label="前往星布谷地官网">${icon('external', 14)}</a>
        </span>
      </div>
      <div class="side-scroll side-news-list">${announceHtml()}</div>
    </section>
    <section class="side-block side-block-codes">
      <div class="side-head">
        <span class="side-head-title">${icon('tag', 15)}<span>最新兑换码</span></span>
        <span class="side-head-actions">
          <button class="side-icon-btn" type="button" data-side-refresh="codes" title="刷新兑换码" aria-label="刷新兑换码">${icon('refresh', 14)}</button>
          <a class="side-icon-btn" href="${esc(REDEEM_SOURCE_URL)}" target="_blank" rel="noopener noreferrer" title="查看星布终端最新兑换码" aria-label="查看星布终端最新兑换码">${icon('external', 14)}</a>
        </span>
      </div>
      <div class="side-server-switch" data-server="${codeServer}" role="tablist" aria-label="兑换码服务器">
        <span class="side-server-thumb" data-server-thumb aria-hidden="true"></span>
        <button class="side-server-btn${codeServer === 'cn' ? ' is-on' : ''}" type="button" role="tab" aria-selected="${codeServer === 'cn'}" data-code-server="cn">国服</button>
        <button class="side-server-btn${codeServer === 'global' ? ' is-on' : ''}" type="button" role="tab" aria-selected="${codeServer === 'global'}" data-code-server="global">国际服</button>
      </div>
      <div class="side-scroll side-code-list">${codeRowsHtml()}</div>
      <div class="side-foot">${esc(sourceNote)}</div>
    </section>
    <div class="side-launch">
      <button class="game-start-btn side-start-btn" type="button" data-side-game-launch>
        <span class="game-start-play" aria-hidden="true">${icon('play', 20)}</span>
        <span class="game-start-label">开始游戏</span>
        <span class="game-start-gameico"><img src="./assets/img/game-icon.png" alt="" /></span>
      </button>
    </div>`;
}

async function loadCodes({ force = false } = {}) {
  codeState = await loadRedeemCodes({ force });
  render();
}

export function mountSidePane(options) {
  ctx = options;
  const root = document.getElementById('side-pane');
  if (!root) return;
  render();
  loadCodes().catch(() => {});
  clearInterval(loadTimer);
  loadTimer = setInterval(() => {
    if (!document.hidden) loadCodes({ force: true }).catch(() => {});
  }, 30 * 60 * 1000);

  root.addEventListener('click', async (e) => {
    if (await handleGameUpdateClick(e)) return;
    const copyBtn = e.target.closest('[data-copy-code]');
    if (copyBtn) {
      const code = copyBtn.dataset.copyCode;
      const ok = await copyCode(code);
      if (ok) {
        ctx.toast(`已复制兑换码：${code}`, 'ok');
        copyBtn.classList.add('is-copied');
        const label = copyBtn.querySelector('.side-code-copy');
        if (label) label.innerHTML = icon('check', 15);
        setTimeout(() => {
          copyBtn.classList.remove('is-copied');
          if (label) label.innerHTML = icon('copy', 15);
        }, 1400);
      } else ctx.toast('复制失败，请手动选中兑换码复制');
      return;
    }
    const serverBtn = e.target.closest('[data-code-server]');
    if (serverBtn) {
      const next = serverBtn.dataset.codeServer === 'global' ? 'global' : 'cn';
      if (next !== codeServer) {
        codeServer = next;
        try { localStorage.setItem(SERVER_KEY, next); } catch { /* ignore */ }
        render();
      }
      return;
    }
    const refreshBtn = e.target.closest('[data-side-refresh]');
    if (refreshBtn) {
      refreshBtn.classList.add('is-spinning');
      const kind = refreshBtn.dataset.sideRefresh;
      if (kind === 'codes') await loadCodes({ force: true }).catch(() => {});
      else {
        await ctx.refreshBwiki?.({ force: true });
        render();
      }
      setTimeout(() => refreshBtn.classList.remove('is-spinning'), 700);
      return;
    }
    if (e.target.closest('[data-side-game-launch]')) {
      await ctx.launchGame?.();
    }
  });
}

export function refreshSidePane() {
  render();
}

// 自动隐藏模式：右栏收成右侧小白线，鼠标靠近右边缘以非线性弹性展开，离开后收起
const HOLD_KEY = 'xbgd-side-auto-hold';
const SPEED_KEY = 'xbgd-side-auto-speed';
let autoHoldMs = 420;
let autoSpeedMs = 460;

export function applyAutoSidePrefs(hold, speed) {
  if (Number.isFinite(Number(hold))) autoHoldMs = Math.max(120, Math.min(3000, Number(hold)));
  if (Number.isFinite(Number(speed))) autoSpeedMs = Math.max(160, Math.min(1200, Number(speed)));
  document.documentElement.style.setProperty('--side-auto-speed', `${autoSpeedMs}ms`);
  try {
    localStorage.setItem(HOLD_KEY, String(autoHoldMs));
    localStorage.setItem(SPEED_KEY, String(autoSpeedMs));
  } catch { /* ignore */ }
}

export function getAutoSidePrefs() {
  return { hold: autoHoldMs, speed: autoSpeedMs };
}

export function mountAutoSidePane() {
  const hotzone = document.getElementById('side-auto-hotzone');
  const pane = document.getElementById('side-pane');
  if (!hotzone || !pane) return;
  let closeTimer = null;
  let lastMove = 0;
  try {
    autoHoldMs = Math.max(120, Math.min(3000, Number(localStorage.getItem(HOLD_KEY)) || 420));
    autoSpeedMs = Math.max(160, Math.min(1200, Number(localStorage.getItem(SPEED_KEY)) || 460));
  } catch { /* ignore */ }
  document.documentElement.style.setProperty('--side-auto-speed', `${autoSpeedMs}ms`);

  const isAuto = () => document.documentElement.dataset.sidePane === 'auto';
  const setOpen = (open) => {
    clearTimeout(closeTimer);
    document.documentElement.dataset.sideAutoOpen = open ? '1' : '0';
  };
  const scheduleClose = (delay = autoHoldMs) => {
    if (!isAuto()) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (isAuto()) setOpen(false);
    }, delay);
  };

  hotzone.addEventListener('pointerenter', () => { if (isAuto()) setOpen(true); });
  hotzone.addEventListener('click', () => { if (isAuto()) setOpen(true); });
  pane.addEventListener('pointerenter', () => { if (isAuto()) setOpen(true); });
  pane.addEventListener('pointerleave', () => scheduleClose());
  hotzone.addEventListener('pointerleave', (e) => {
    if (pane.contains(e.relatedTarget)) return;
    scheduleClose();
  });
  // 鼠标在右边缘附近移动即唤出，比单纯 pointerenter 更可靠（含窗口边缘/白线区域）
  window.addEventListener('pointermove', (e) => {
    if (!isAuto() || e.pointerType === 'touch') return;
    const now = Date.now();
    if (now - lastMove < 50) return;
    lastMove = now;
    const paneWidth = pane.getBoundingClientRect().width;
    if (e.clientX >= window.innerWidth - 46) {
      setOpen(true);
    } else if (document.documentElement.dataset.sideAutoOpen === '1'
      && e.clientX < window.innerWidth - paneWidth - 16) {
      scheduleClose();
    }
  }, { passive: true });
  window.addEventListener('blur', () => scheduleClose(180));
}
