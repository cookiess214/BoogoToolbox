// 兑换码页（安卓端 / 电脑端手机模式）：国服 / 国际服福利兑换码，一键复制
import { icon } from '../icons.js';
import { loadRedeemCodes, copyCode, REDEEM_SOURCE_URL } from './redeem.js';

const SERVER_KEY = 'xbgd-redeem-server';

let ctxRef = null;
let panelState = { codes: [], fetchedAt: 0, offline: false, loading: false, loaded: false };
let codeServer = 'cn';
try { codeServer = localStorage.getItem(SERVER_KEY) === 'global' ? 'global' : 'cn'; } catch { /* ignore */ }

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function serverCodes() {
  const list = panelState.codes || [];
  if (codeServer === 'global') return list.filter((c) => c.server === '国际服');
  return list.filter((c) => c.server !== '国际服');
}

function cardHtml(c, idx) {
  return `<button class="redeem-card" type="button" data-rd-copy="${esc(c.code)}" title="点击复制兑换码 ${esc(c.code)}">
    <span class="redeem-idx num">${String(idx + 1).padStart(2, '0')}</span>
    <span class="redeem-body">
      <span class="redeem-code">${esc(c.code)}${c.server ? `<em class="redeem-srv">${esc(c.server)}</em>` : ''}</span>
      <span class="redeem-reward">${esc(c.reward || '游戏内兑换奖励')}</span>
      ${c.expiry && c.expiry !== '未公布' ? `<span class="redeem-exp">有效期至 ${esc(c.expiry)}</span>` : ''}
    </span>
    <span class="redeem-copy" data-rd-copy-ico>${icon('copy', 15)}</span>
  </button>`;
}

function panelHtml() {
  const list = serverCodes();
  const total = (panelState.codes || []).length;
  const note = panelState.loading && !panelState.loaded
    ? '正在同步最新兑换码…'
    : panelState.offline
      ? '离线快照 · 点击刷新尝试同步星布终端 / BWiki'
      : `星布终端攻略站 + BWiki${panelState.fetchedAt ? ` · ${new Date(panelState.fetchedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 更新` : ''}`;
  return `<div class="redeem-bar">
      <div class="redeem-seg" role="tablist" aria-label="兑换码服务器">
        <button class="redeem-seg-btn${codeServer === 'cn' ? ' is-on' : ''}" type="button" role="tab" aria-selected="${codeServer === 'cn'}" data-rd-server="cn">国服</button>
        <button class="redeem-seg-btn${codeServer === 'global' ? ' is-on' : ''}" type="button" role="tab" aria-selected="${codeServer === 'global'}" data-rd-server="global">国际服</button>
      </div>
      <span class="redeem-count">${list.length} / ${total} 个可用</span>
      <span class="redeem-bar-spacer"></span>
      <button class="redeem-icon-btn${panelState.loading ? ' is-loading' : ''}" type="button" data-rd-refresh title="刷新兑换码" aria-label="刷新兑换码">${icon('refresh', 15)}</button>
      <a class="redeem-icon-btn" href="${esc(REDEEM_SOURCE_URL)}" target="_blank" rel="noopener noreferrer" title="查看星布终端最新兑换码" aria-label="查看星布终端最新兑换码">${icon('external', 15)}</a>
    </div>
    <div class="redeem-list">${list.length
      ? list.map(cardHtml).join('')
      : `<div class="redeem-empty">${panelState.loading ? '正在加载兑换码…' : `暂无可用的${codeServer === 'global' ? '国际服' : '国服'}兑换码`}</div>`}</div>
    <p class="redeem-note">${esc(note)}。点击任意兑换码即可复制，前往游戏内「设置 - 兑换码」粘贴使用；兑换码来自公开攻略站与 WIKI，实际以游戏内为准。${panelState.offline ? '' : ` <a href="${esc(REDEEM_SOURCE_URL)}" target="_blank" rel="noopener noreferrer">查看来源</a>`}</p>`;
}

function paint() {
  const panel = document.querySelector('[data-redeem-panel]');
  if (panel) panel.innerHTML = panelHtml();
}

async function load({ force = false } = {}) {
  panelState.loading = true;
  paint();
  try {
    const res = await loadRedeemCodes({ force });
    panelState = {
      codes: res?.codes || [],
      fetchedAt: res?.fetchedAt || 0,
      offline: Boolean(res?.offline),
      loading: false,
      loaded: true,
    };
  } catch {
    panelState = { ...panelState, loading: false, loaded: true };
  }
  paint();
}

export function renderRedeemPage() {
  return `<div class="redeem-view">
    <div class="page-head"><h1 class="page-title">兑换码</h1><p class="page-sub">星布谷地国服 / 国际服福利兑换码 · 点击一键复制</p></div>
    <div class="redeem-panel" data-redeem-panel></div>
  </div>`;
}

export function mountRedeemPage(root, ctx) {
  ctxRef = ctx || null;
  const view = root?.querySelector('.redeem-view');
  if (!view) return;
  if (!view.dataset.bound) {
    view.dataset.bound = '1';
    view.addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('[data-rd-copy]');
      if (copyBtn && view.contains(copyBtn)) {
        const code = copyBtn.dataset.rdCopy;
        const ok = await copyCode(code);
        if (ok) {
          ctxRef?.toast?.(`已复制兑换码：${code}`, 'ok');
          copyBtn.classList.add('is-copied');
          const ico = copyBtn.querySelector('[data-rd-copy-ico]');
          if (ico) ico.innerHTML = icon('check', 15);
          clearTimeout(copyBtn._rdTimer);
          copyBtn._rdTimer = setTimeout(() => {
            copyBtn.classList.remove('is-copied');
            if (ico) ico.innerHTML = icon('copy', 15);
          }, 1400);
        } else {
          ctxRef?.toast?.('复制失败，请手动选中兑换码复制');
        }
        return;
      }
      const serverBtn = e.target.closest('[data-rd-server]');
      if (serverBtn && view.contains(serverBtn)) {
        const next = serverBtn.dataset.rdServer === 'global' ? 'global' : 'cn';
        if (next !== codeServer) {
          codeServer = next;
          try { localStorage.setItem(SERVER_KEY, next); } catch { /* ignore */ }
          paint();
        }
        return;
      }
      if (e.target.closest('[data-rd-refresh]')) {
        load({ force: true }).catch(() => {});
      }
    });
  }
  paint();
  load().catch(() => {});
}
