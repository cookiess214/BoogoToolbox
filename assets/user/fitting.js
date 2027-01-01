// 服装试穿：左侧内嵌 starnook.ccslemon.com/fitting 的原生 3D 视图，右侧控件按软件 UI 自绘
// 手机端 / 安卓端为「3D 预览 / 挑选服饰」双页内嵌，左 3D 与右控件分开
const CATALOG_URL = './assets/user/fitting/catalog.json';
const SOURCE_URL = 'https://starnook.ccslemon.com/fitting';
const STORE_KEY = 'xbgd-fitting-look-v2';

const SKINS = [
  ['#fbe4d2', '#f3cdb4'], ['#f6d5bd', '#e7b797'], ['#eec4a4', '#dca57f'],
  ['#d9a57c', '#bf8760'], ['#b77d5b', '#966246'],
];
const HAIR_COLORS = ['#3c2b25', '#6b4634', '#b6784b', '#e3b873', '#d98aa1', '#7e6ab8', '#5a8fc4', '#e6e2dc'];
const EYE_COLORS = ['#3b2b26', '#6b4a36', '#4b79b8', '#4e9b82', '#9a6fc7', '#c46b7d'];

const SOURCE_CN = {
  'loomix-mart': '罗米克斯商店', shop: '商店', 'glenns-goods': '格连商店',
  gacha: '星海唤舟', quest: '任务奖励', 'prize-kiosk': '奖品摊',
  reward: '活动奖励', other: '其他途径',
};

let catalog = null;
let viewState = null;
let toastFn = () => {};
let rootEl = null;
let viewerReady = false;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function colorCount(item) {
  if (item?.hairVariants?.length) return item.hairVariants.length;
  if (item?.dye) return Math.max(5, (item.on?.length || 1) * 5);
  if (item?.on?.length) return item.on.length * 5;
  return 0;
}

function defaultState() {
  return {
    worn: {}, skin: 1, hairColor: '', eyeColor: '',
    main: 'clothes', tab: 'top',
    q: '', src: 'all', page: 'stage',
  };
}

function loadState() {
  const s = defaultState();
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw && typeof raw === 'object') Object.assign(s, raw);
  } catch { /* ignore */ }
  return s;
}

function saveState() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(viewState)); } catch { /* ignore */ }
}

export function renderFittingShell() {
  return `
  <div class="fit-root" id="fit-root" data-page="stage">
    <div class="page-head fit-head">
      <div>
        <h1 class="page-title">服装试穿</h1>
        <p class="page-sub">星布终端 3D 试穿 · 672 件服饰 / 43 套套装，3D 视图与控件分页内嵌</p>
      </div>
      <a class="btn btn-sm" href="${SOURCE_URL}" target="_blank" rel="noopener noreferrer">数据站点</a>
    </div>
    <div class="fit-split" id="fit-split"><div class="fit-loading">正在载入 3D 试穿视图…</div></div>
  </div>`;
}

function itemById(id) {
  return catalog?.byId?.get(String(id)) || null;
}

function wornItems() {
  if (!viewState) return [];
  return Object.values(viewState.worn).map(itemById).filter(Boolean);
}

// 内嵌 3D 视图地址：电脑端走本地独立端口反代（保留 /fitting 原站路径以匹配 SPA 路由），
// 安卓端由原生代理剥离 X-Frame-Options 后直接内嵌原站
function viewerUrl(lookIds = null) {
  const p = new URLSearchParams({ lang: 'cn' });
  const ids = (lookIds || wornItems().map((i) => i.id)).filter(Boolean);
  if (ids.length) p.set('look', ids.join('.'));
  p.set('skin', String(viewState.skin || 1));
  if (viewState.hairColor) p.set('hc', String(viewState.hairColor));
  if (viewState.eyeColor) p.set('ec', String(viewState.eyeColor));
  const android = document.documentElement.dataset.client === 'android';
  const base = android ? SOURCE_URL : `${window.desktopBridge?.fittingOrigin || location.origin}/fitting`;
  return `${base}?${p.toString()}`;
}

function postToViewer(msg) {
  const frame = rootEl?.querySelector('#fit-viewer');
  frame?.contentWindow?.postMessage({ type: 'xbgd-fitting', ...msg }, '*');
}

function reloadViewer(lookIds = null) {
  viewerReady = false;
  const frame = rootEl?.querySelector('#fit-viewer');
  if (frame) frame.src = viewerUrl(lookIds);
}

function syncCurrentLook() {
  if (!viewerReady) return;
  const tabOf = (it) => catalog.tabs.find((t) => t.slots.includes(it.slot))?.name?.zh || '';
  postToViewer({ action: 'clear' });
  wornItems().forEach((it) => postToViewer({ action: 'select', id: it.id, tab: tabOf(it) }));
}

function gridHtml() {
  if (!catalog || !viewState) return '';
  if (viewState.main === 'sets') {
    return `<div class="fit-set-grid">${catalog.sets.map((set) => {
      const icons = (set.items || []).slice(0, 4).map((id) => itemById(id)).filter(Boolean);
      return `<button class="fit-set-card" type="button" data-fit-set="${esc(set.id)}">
        <span class="fit-set-icons">${icons.map((it) => `<img src="${esc(it.icon)}" alt="" loading="lazy" />`).join('')}</span>
        <span class="fit-set-name">${esc(set.label || set.name?.cn || set.id)}</span>
        <span class="fit-set-count">${(set.items || []).length} 件 · 一键换上</span>
      </button>`;
    }).join('')}</div>`;
  }
  const tab = catalog.tabs.find((t) => t.key === viewState.tab) || catalog.tabs[0];
  const q = viewState.q.trim().toLowerCase();
  const src = viewState.src || 'all';
  const items = catalog.bySlot[tab.key] || [];
  const list = items.filter((it) => {
    if (src !== 'all' && !(it.src || []).includes(src)) return false;
    if (q && !((it.cn || '').toLowerCase().includes(q) || (it.slug || '').toLowerCase().includes(q) || (it.setName || '').toLowerCase().includes(q))) return false;
    return true;
  });
  return `<div class="fit-item-grid">${list.map((it) => {
    const on = tab.slots.some((s) => String(viewState.worn[s]) === String(it.id));
    const rar = Number(it.rarity) || 0;
    const nc = colorCount(it);
    return `<button class="fit-item-card${on ? ' is-on' : ''}" type="button" data-fit-item="${esc(it.id)}" title="${esc(it.cn)}">
      <span class="fit-item-img"${rar ? ` data-rarity="${rar}"` : ''}><img src="${esc(it.icon)}" alt="" loading="lazy" /></span>
      <span class="fit-item-name">${esc(it.cn || it.slug)}</span>
      ${nc ? `<span class="fit-item-colors">${nc} 色</span>` : ''}
      ${on ? '<span class="fit-item-worn">穿着中</span>' : ''}
    </button>`;
  }).join('') || '<div class="side-empty">没有匹配的服饰</div>'}</div>`;
}

function controlHeadHtml() {
  const tabs = [['sets', '套装'], ['clothes', '服装'], ['look', '外观'], ['worn', '穿着中']];
  const worn = wornItems();
  const isClothes = viewState.main === 'clothes';
  const sourceOptions = [['all', '取得方式：全部'], ...Object.entries(SOURCE_CN)];
  return `
    <div class="fit-main-tabs" role="tablist">
      ${tabs.map(([k, label]) => `<button type="button" class="fit-main-tab${viewState.main === k ? ' is-on' : ''}" data-fit-main="${k}">${label}${k === 'worn' && worn.length ? ` · ${worn.length}` : ''}</button>`).join('')}
      <button type="button" class="fit-back-stage" data-fit-page="stage" aria-label="返回 3D 预览">← 预览</button>
    </div>
    <div class="fit-control-head">
      ${isClothes ? `<div class="fit-tabs">${catalog.tabs.map((t) => `<button class="fit-tab${t.key === viewState.tab ? ' is-on' : ''}" type="button" data-fit-tab="${esc(t.key)}">${esc(t.label)}</button>`).join('')}</div>
      <div class="fit-search-row">
        <div class="fit-search"><input type="search" value="${esc(viewState.q)}" placeholder="搜寻服装名称…" data-fit-q aria-label="搜索服饰" /></div>
        <select class="fit-src-select" data-fit-src aria-label="按取得方式筛选">${sourceOptions.map(([k, label]) => `<option value="${esc(k)}"${viewState.src === k ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>
      </div>` : ''}
      ${viewState.main === 'look' ? `<div class="fit-look-panel">
        <div class="fit-palette">
          <div class="fit-palette-row"><span>肤色</span>${SKINS.map((s, i) => `<button class="fit-swatch${String(viewState.skin) === String(i + 1) ? ' is-on' : ''}" type="button" data-fit-skin="${i + 1}" style="--sw:${s[0]}" aria-label="肤色 ${i + 1}"></button>`).join('')}</div>
          <div class="fit-palette-row"><span>发色</span>${HAIR_COLORS.map((c, i) => `<button class="fit-swatch${viewState.hairColor === c ? ' is-on' : ''}" type="button" data-fit-hc="${esc(c)}" style="--sw:${c}" aria-label="发色 ${i + 1}"></button>`).join('')}</div>
          <div class="fit-palette-row"><span>瞳色</span>${EYE_COLORS.map((c, i) => `<button class="fit-swatch${viewState.eyeColor === c ? ' is-on' : ''}" type="button" data-fit-ec="${esc(c)}" style="--sw:${c}" aria-label="瞳色 ${i + 1}"></button>`).join('')}</div>
        </div>
        <p class="field-hint">视角旋转、全身/半身/脸部切换与保存图片可直接使用左侧 3D 视图自带的胶囊控件。</p>
      </div>` : ''}
    </div>`;
}

function wornPanelHtml() {
  const worn = wornItems();
  if (!worn.length) return '<div class="side-empty">还没有穿戴服饰，切到「服装」或「套装」挑选吧</div>';
  return `<div class="fit-worn-list">${worn.map((it) => `<button class="fit-worn-row" type="button" data-fit-remove="${esc(it.slot)}" title="点击脱下 ${esc(it.cn)}">
    <img src="${esc(it.icon)}" alt="" />
    <span>${esc(it.cn)}</span>
    <em>脱下</em>
  </button>`).join('')}</div>`;
}

function paint() {
  if (!rootEl || !catalog || !viewState) return;
  const host = rootEl.querySelector('#fit-split');
  if (!host) return;
  rootEl.dataset.page = viewState.page || 'stage';
  const worn = wornItems();
  host.innerHTML = `
    <section class="fit-stage-pane" aria-label="3D 服装试穿视图">
      <iframe class="fit-viewer" id="fit-viewer" src="${esc(viewerUrl())}" title="星布谷地 3D 服装试穿" referrerpolicy="no-referrer" allow="fullscreen"></iframe>
      <button type="button" class="fit-open-picker" data-fit-page="controls">挑选服饰 →</button>
    </section>
    <section class="fit-control-pane" aria-label="服饰控件">
      ${controlHeadHtml()}
      <div class="fit-picker-list">${viewState.main === 'worn' ? wornPanelHtml() : gridHtml()}</div>
    </section>`;
}

function wear(id) {
  const it = itemById(id);
  if (!it || !viewState) return;
  const tab = catalog.tabs.find((t) => t.slots.includes(it.slot)) || { slots: [it.slot] };
  const already = tab.slots.some((s) => String(viewState.worn[s]) === String(it.id));
  for (const s of tab.slots) delete viewState.worn[s];
  if (!already) {
    if (['dress', 'suit'].includes(it.slot)) { delete viewState.worn.top; delete viewState.worn.bottom; }
    if (['top', 'bottom'].includes(it.slot)) { delete viewState.worn.dress; delete viewState.worn.suit; }
    viewState.worn[it.slot] = String(it.id);
  }
  saveState();
  paint();
  if (!already) {
    const siteTab = tab.name?.zh || '';
    postToViewer({ action: 'select', id: it.id, tab: siteTab });
  } else {
    reloadViewer();
  }
}

function randomWear() {
  if (!catalog) return;
  const pick = (slot) => {
    const arr = (catalog.bySlot[slot] || []).filter((i) => !i.of);
    return arr.length ? arr[Math.floor(Math.random() * arr.length)].id : null;
  };
  const next = {};
  for (const s of ['hair', 'hat', 'top', 'bottom', 'dress', 'suit', 'shoes', 'socks', 'gloves', 'back', 'face', 'ear']) {
    if (s === 'dress' || s === 'suit') continue;
    const id = pick(s);
    if (id) next[s] = String(id);
  }
  if (Math.random() < 0.28) {
    const id = pick('dress') || pick('suit');
    if (id) { const it = itemById(id); next[it.slot] = String(id); delete next.top; delete next.bottom; }
  }
  viewState.worn = next;
  viewState.skin = 1 + Math.floor(Math.random() * SKINS.length);
  saveState();
  paint();
  reloadViewer();
  toastFn('已随机生成一套 3D 搭配', 'ok');
}

function shareLink() {
  if (!viewState) return '';
  const ids = wornItems().map((i) => i.id).join('.');
  const p = new URLSearchParams({ look: ids, skin: String(viewState.skin || 1) });
  if (viewState.hairColor) p.set('hc', String(viewState.hairColor));
  if (viewState.eyeColor) p.set('ec', String(viewState.eyeColor));
  return `${location.href.split('#')[0]}#fitting?${p.toString()}`;
}

function applyLookQuery(query) {
  if (!query || !viewState || !catalog) return;
  const p = new URLSearchParams(query);
  const ids = (p.get('look') || '').split('.').filter((id) => catalog.byId.has(id));
  if (ids.length) {
    viewState.worn = {};
    for (const id of ids) { const it = catalog.byId.get(id); if (it) viewState.worn[it.slot] = String(id); }
  }
  if (p.has('skin')) viewState.skin = Math.max(1, Math.min(SKINS.length, Number(p.get('skin')) || 1));
  if (p.has('hc')) viewState.hairColor = p.get('hc');
  if (p.has('ec')) viewState.eyeColor = p.get('ec');
  saveState();
}

export async function mountFitting(root, opts = {}) {
  toastFn = opts.toast || (() => {});
  rootEl = root;
  viewState = loadState();
  try {
    const res = await fetch(CATALOG_URL, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.json();
    catalog = {
      tabs: raw.tabs || [],
      sets: raw.sets || [],
      items: raw.items || [],
      byId: new Map((raw.items || []).map((it) => [String(it.id), it])),
      bySlot: {},
    };
    for (const t of catalog.tabs) catalog.bySlot[t.key] = (catalog.items || []).filter((it) => t.slots.includes(it.slot));
  } catch (e) {
    const body = root.querySelector('#fit-split');
    if (body) body.innerHTML = `<div class="side-empty">服装目录加载失败：${esc(e.message)}</div>`;
    return;
  }
  if (opts.lookQuery) applyLookQuery(opts.lookQuery);
  paint();

  window.addEventListener('message', (e) => {
    if (e.data?.type === 'xbgd-fitting-ready') {
      viewerReady = true;
      syncCurrentLook();
    }
  });

  root.addEventListener('click', async (e) => {
    const itemBtn = e.target.closest('[data-fit-item]');
    if (itemBtn) return wear(itemBtn.dataset.fitItem);
    const setBtn = e.target.closest('[data-fit-set]');
    if (setBtn) {
      const set = catalog.sets.find((s) => s.id === setBtn.dataset.fitSet);
      if (!set) return;
      const next = {};
      for (const id of set.items || []) { const it = itemById(id); if (it) next[it.slot] = String(id); }
      viewState.worn = next;
      saveState(); paint(); reloadViewer();
      toastFn(`已换上整套「${set.label || set.id}」`, 'ok');
      return;
    }
    const removeBtn = e.target.closest('[data-fit-remove]');
    if (removeBtn) { delete viewState.worn[removeBtn.dataset.fitRemove]; saveState(); paint(); reloadViewer(); return; }
    const pageBtn = e.target.closest('[data-fit-page]');
    if (pageBtn) { viewState.page = pageBtn.dataset.fitPage; rootEl.dataset.page = viewState.page; saveState(); return; }
    const mainBtn = e.target.closest('[data-fit-main]');
    if (mainBtn) { viewState.main = mainBtn.dataset.fitMain; paint(); return; }
    const tabBtn = e.target.closest('[data-fit-tab]');
    if (tabBtn) { viewState.tab = tabBtn.dataset.fitTab; viewState.q = ''; viewState.main = 'clothes'; paint(); return; }
    const sw = e.target.closest('[data-fit-skin],[data-fit-hc],[data-fit-ec]');
    if (sw) {
      if (sw.dataset.fitSkin !== undefined) viewState.skin = Number(sw.dataset.fitSkin);
      else if (sw.dataset.fitHc !== undefined) viewState.hairColor = sw.dataset.fitHc;
      else viewState.eyeColor = sw.dataset.fitEc;
      saveState(); paint(); reloadViewer(); return;
    }
    const act = e.target.closest('[data-fit]')?.dataset.fit;
    if (!act) return;
    if (act === 'random') return randomWear();
    if (act === 'clear') { viewState.worn = {}; saveState(); paint(); postToViewer({ action: 'clear' }); toastFn('已清空搭配'); return; }
    if (act === 'share') {
      const url = shareLink();
      try {
        if (window.desktopBridge?.copyText) await window.desktopBridge.copyText(url);
        else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
        else throw new Error('no clipboard');
        toastFn('搭配码已复制，打开即可还原这套穿搭', 'ok');
      } catch { toastFn(url); }
      return;
    }
  });

  root.addEventListener('input', (e) => {
    if (e.target.matches('[data-fit-q]')) {
      viewState.q = e.target.value;
      const pos = e.target.selectionStart;
      const list = rootEl.querySelector('.fit-picker-list');
      if (list) list.innerHTML = gridHtml();
      e.target.focus();
      try { e.target.setSelectionRange(pos, pos); } catch { /* ignore */ }
    }
  });

  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-fit-src]')) { viewState.src = e.target.value; paint(); }
  });
}
