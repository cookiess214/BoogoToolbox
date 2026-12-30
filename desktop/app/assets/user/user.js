// 用户端：只读浏览、即时搜索、配置变化实时同步
import { icon } from '../icons.js';
import {
  loadConfig, getConfig, subscribe, startSync, applyTheme,
  esc, safeUrl, formatTime, toast, copyText,
} from '../store.js';
import { loadShopData, buildSearchIndex, searchIndex, searchShopLive, highlight } from '../data.js';

const state = {
  config: null,
  shop: null,
  index: [],
  section: 'home',
  guideId: '',
  itemQuery: '',
  category: '全部',
  guideCategory: '全部',
  visibleItems: 24,
  liveItems: [],
  liveSeq: 0,
  searchResults: [],
  activeResult: 0,
  codeLimit: 12,
  expandedCodes: false,
  selectedGroup: '',
  groupLimit: 60,
  sortBy: 'codes',
  filterOpen: false,
};

const SHOP_PREFS_KEY = 'xbgd-toolbox-shop-prefs-v1';
function loadShopPrefs() {
  try { return JSON.parse(localStorage.getItem(SHOP_PREFS_KEY) || '{}'); } catch { return {}; }
}
function saveShopPrefs(patch) {
  try { localStorage.setItem(SHOP_PREFS_KEY, JSON.stringify({ ...loadShopPrefs(), ...patch })); } catch { /* ignore */ }
}

const $ = (sel) => document.querySelector(sel);
const SECTION_ICON = {
  home: 'home', shop: 'store', wiki: 'globe', guides: 'book', gallery: 'image', links: 'link', notices: 'bell',
};
const BKWIKI_HOME = 'https://wiki.biligame.com/xbgd/首页';

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || 'home';
  if (raw.startsWith('guide/')) {
    try { return { section: 'guides', guideId: decodeURIComponent(raw.slice(6)) }; }
    catch { return { section: 'guides', guideId: '' }; }
  }
  if (raw.startsWith('shop')) {
    const q = raw.includes('?') ? new URLSearchParams(raw.slice(raw.indexOf('?') + 1)).get('q') || '' : '';
    return { section: 'shop', itemQuery: q };
  }
  return { section: raw.split('?')[0], guideId: '', itemQuery: '' };
}

function visibleNav(config) {
  return (config.nav || []).filter((n) => n.visible !== false && config.sections?.[n.id]?.visible !== false);
}

function renderBrand() {
  const b = state.config.brand;
  $('#brand').innerHTML = `
    <span class="brand-mark">${icon('grid', 18)}</span>
    <span><span class="brand-title">${esc(b.name)}</span>${b.subtitle ? `<br><span class="brand-sub">${esc(b.subtitle)}</span>` : ''}</span>`;
  $('#theme-btn').innerHTML = icon(state.config.theme === 'dark' ? 'sun' : 'moon', 18);
  $('#search-ico').innerHTML = icon('search', 16);
  $('#footer').innerHTML = `<div class="row">${esc(b.footer)}${state.shop?.source ? `<span class="muted">· 数据更新于 ${esc(formatTime(state.shop.fetchedAt))}</span>` : ''}</div>`;
}

function renderNav() {
  const navs = visibleNav(state.config);
  const active = state.guideId ? 'guides' : state.section;
  $('#nav').innerHTML = navs.map((n) => `
    <a class="nav-item ${n.id === active ? 'is-active' : ''}" href="#${esc(n.id)}">
      ${icon(n.icon || SECTION_ICON[n.id] || 'info', 18)}<span>${esc(n.label)}</span>
    </a>`).join('') + `<div class="sidebar-foot">内容更新后此页面自动同步，无需刷新。</div>`;
}

function resolveHighlight(value) {
  if (!String(value || '').startsWith('auto:')) return String(value ?? '');
  const key = String(value).slice(5);
  if (key === 'shopItems') return `${(state.shop?.items || []).length} 条`;
  if (key === 'guides') return `${(state.config.guides || []).length} 篇`;
  if (key === 'links') return `${(state.config.links || []).length} 个`;
  return String(value);
}

function guideImage(guide) {
  const direct = safeUrl(guide.imageUrl, true);
  if (direct) return { url: direct, caption: guide.imageCaption || '' };
  const asset = (state.config.images || []).find((im) => im.id === guide.imageId);
  return { url: asset ? safeUrl(asset.url, true) : '', caption: guide.imageCaption || asset?.caption || '' };
}

function pageHead(id) {
  const sec = state.config.sections?.[id] || {};
  return `<div class="page-head"><h1 class="page-title">${esc(sec.title || id)}</h1>${sec.subtitle ? `<p class="page-sub">${esc(sec.subtitle)}</p>` : ''}</div>`;
}

function renderHome() {
  const home = state.config.home || {};
  const highlights = (home.highlights || []).map((h) => `
    <div class="card card-tight"><div class="stat-value num">${esc(resolveHighlight(h.value))}</div><div class="stat-label">${esc(h.label)}</div></div>`).join('');
  const navs = visibleNav(state.config).filter((n) => n.id !== 'home');
  const links = navs.slice(0, 4).map((n) => `
    <a class="quick-link" href="#${esc(n.id)}"><span class="row">${icon(n.icon || SECTION_ICON[n.id] || 'info', 18)}${esc(n.label)}</span>${icon('chevronRight', 16)}</a>`).join('');
  const featured = (state.config.guides || []).filter((g) => g.featured).slice(0, 2);
  const hot = (state.shop?.hot?.searched || []).slice(0, 6);
  return `
    <section class="hero">
      <div class="hero-eyebrow">${esc(state.config.brand.subtitle || '攻略工具箱')}</div>
      <h1>${esc(home.title || state.config.brand.name)}</h1>
      <p>${esc(home.description || '')}</p>
      <div class="hero-actions row">
        <a class="btn btn-primary" href="#guides">${icon('book', 16)}浏览攻略</a>
        <a class="btn" href="#shop">${icon('store', 16)}格连商店</a>
      </div>
    </section>
    ${highlights ? `<div class="grid grid-3 section" style="margin-top:16px">${highlights}</div>` : ''}
    ${home.notice ? `<div class="notice-bar section">${icon('info', 16)}<span>${esc(home.notice)}</span></div>` : ''}
    <div class="grid grid-2 section">
      <div class="card"><h2 class="panel-title">快捷入口</h2><p class="panel-sub">按分区直达常用内容</p><div class="quick-list">${links}</div></div>
      <div class="card"><h2 class="panel-title">近期热搜</h2><p class="panel-sub">来自星光小站格连商店公开热词</p>
        <div class="chips">${hot.length ? hot.map((h) => `<button class="chip" type="button" data-search-term="${esc(h.keyword)}">${esc(h.keyword)} <span class="num muted">${h.count}</span></button>`).join('') : '<span class="muted">暂无热词数据</span>'}</div>
      </div>
    </div>
    ${featured.length ? `<div class="section"><h2 class="panel-title" style="margin-bottom:16px">精选攻略</h2><div class="grid grid-2">${featured.map(guideCard).join('')}</div></div>` : ''}`;
}

function guideCard(g) {
  const img = guideImage(g);
  return `<a class="guide-card" href="#guide/${encodeURIComponent(g.id || '')}" data-guide="${esc(g.id || '')}">
    ${img.url ? `<div class="guide-cover"><img src="${esc(img.url)}" alt="${esc(g.title)}" loading="lazy"></div>` : ''}
    <div class="guide-body">
      <div class="row"><span class="tag tag-primary">${esc(g.category || '攻略')}</span>${g.featured ? '<span class="tag">精选</span>' : ''}</div>
      <h3 class="guide-title">${esc(g.title)}</h3>
      <p class="guide-summary">${esc(g.summary || '')}</p>
      <div class="guide-meta"><span>${(g.tags || []).slice(0, 3).map((t) => `#${esc(t)}`).join(' ')}</span><time>${esc(formatTime(g.updatedAt).slice(0, 10))}</time></div>
    </div>
  </a>`;
}

// 按物品名聚合相同类型，收集该类型下所有店铺星空码
function buildGroups() {
  const map = new Map();
  const push = (name, code, info = {}) => {
    if (!name) return;
    if (!map.has(name)) map.set(name, {
      name, category: info.category || '未分类', iconUrl: '', catalogPrice: null,
      createdAt: '', offers: 0, codes: new Map(), live: false,
    });
    const g = map.get(name);
    if (info.iconUrl && !g.iconUrl) g.iconUrl = info.iconUrl;
    if (info.category && info.category !== '未分类' && g.category === '未分类') g.category = info.category;
    if (info.catalogPrice != null && g.catalogPrice == null) g.catalogPrice = info.catalogPrice;
    if (info.createdAt > g.createdAt) g.createdAt = info.createdAt;
    if (info.live) g.live = true;
    g.offers += 1;
    if (!code) return;
    if (!g.codes.has(code)) g.codes.set(code, { code, author: info.authorName || '匿名', count: 0, live: Boolean(info.live) });
    g.codes.get(code).count += 1;
  };
  for (const it of state.shop?.items || []) push(it.itemName, it.starCode, it);
  for (const e of state.shop?.extraItems || []) push(e.itemName, e.starCode, { category: '未分类' });
  for (const c of state.shop?.hot?.copied || []) push(c.itemName, c.starCode, { authorName: '热词' });
  for (const it of state.liveItems || []) push(it.itemName, it.starCode, { ...it, live: true });

  const q = state.itemQuery.trim().toLowerCase();
  const isCode = /^[a-z0-9]{8}$/.test(q);
  let groups = [...map.values()].map((g) => ({ ...g, codeList: [...g.codes.values()] }));
  if (state.category && state.category !== '全部') groups = groups.filter((g) => g.category === state.category);
  if (q) {
    groups = groups.filter((g) => g.name.toLowerCase().includes(q) || g.codeList.some((c) =>
      isCode ? c.code.toLowerCase() === q : c.code.toLowerCase().includes(q)));
  }
  groups.sort((a, b) => {
    if (state.sortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
    if (state.sortBy === 'recent') return (b.createdAt || '').localeCompare(a.createdAt || '');
    return b.codeList.length - a.codeList.length || a.name.localeCompare(b.name, 'zh-CN');
  });
  return { groups, isCode };
}

function selectedGroup(groups) {
  let g = groups.find((x) => x.name === state.selectedGroup);
  if (!g) { g = groups[0] || null; state.selectedGroup = g?.name || ''; }
  return g;
}

function typeRowHtml(g) {
  const active = g.name === state.selectedGroup;
  return `<button class="type-row ${active ? 'is-active' : ''}" type="button" data-group="${esc(g.name)}" title="${esc(g.name)}">
    <div class="item-thumb">${g.iconUrl ? `<img src="${esc(g.iconUrl)}" alt="" loading="lazy">` : icon('tag', 18)}</div>
    <div class="type-row-main"><div class="type-row-name">${esc(g.name)}</div><div class="type-row-sub">${esc(g.category)}${g.live ? ' · 含在线结果' : ''}</div></div>
    <span class="type-row-count num">${g.codeList.length} 码</span>
    ${icon('chevronRight', 14)}
  </button>`;
}

function codeWindowHtml(g, isCode) {
  if (!g) return '<div class="empty">没有匹配的物品类型，试试更换关键词或分类。</div>';
  const q = state.itemQuery.trim().toLowerCase();
  let codes = [...g.codeList];
  if (isCode) codes.sort((a, b) => (a.code.toLowerCase() === q ? -1 : 0) - (b.code.toLowerCase() === q ? -1 : 0));
  const total = codes.length;
  const limit = state.expandedCodes ? total : Math.max(1, state.codeLimit);
  const shown = codes.slice(0, limit);
  const chips = shown.length
    ? shown.map((c) => `<button class="code-chip ${isCode && c.code.toLowerCase() === q ? 'is-hit' : ''}" type="button" data-copy="${esc(c.code)}" title="复制星空码 · ${esc(c.author)}">
        <span class="code-value">${esc(c.code)}</span>${c.live ? '<span class="tag tag-primary">在线</span>' : icon('copy', 14)}
      </button>`).join('')
    : '<div class="search-empty">该物品暂无公开星空码，可切换其他类型或在电脑端在线检索。</div>';
  return `<div class="code-window-head">
      <div class="code-window-title"><span class="tag tag-primary">${esc(g.category)}</span><span class="code-window-name">${esc(g.name)}</span><span class="tag num">${total} 码</span></div>
      <button class="btn btn-sm" type="button" data-expand-codes>${icon(state.expandedCodes ? 'filter' : 'grid', 14)}${state.expandedCodes ? '收起' : `展开全部 (${total})`}</button>
    </div>
    <div class="code-grid" id="code-grid">${chips}</div>
    <div class="code-window-foot"><span class="num">${g.offers} 条在售记录 · ${total} 个星空码</span><span class="num">显示 ${shown.length} / ${total}${state.expandedCodes ? ' · 已展开全部' : ` · 默认 ${state.codeLimit}`}</span></div>`;
}

function fabFilterHtml() {
  return `<button class="fab-filter" type="button" data-filter-toggle title="筛选与显示设置">${icon('sliders', 18)}筛选</button>
    <div class="filter-pop" id="filter-pop" ${state.filterOpen ? '' : 'hidden'}>
      <h3 class="filter-pop-title">星空码显示设置</h3>
      <div class="field"><label>小窗口默认显示数量</label>
        <div class="filter-options">${[8, 12, 20, 40, 60].map((n) => `<button class="filter-opt ${state.codeLimit === n ? 'is-active' : ''}" type="button" data-code-limit="${n}">${n}</button>`).join('')}</div>
        <input class="input" id="custom-code-limit" type="number" min="1" max="200" value="${state.codeLimit}" placeholder="自定义数量（1-200）" aria-label="自定义默认显示数量">
      </div>
      <button class="btn btn-primary btn-sm" type="button" data-expand-codes style="width:100%">${icon('grid', 14)}${state.expandedCodes ? '收起当前物品全部星空码' : '展开当前物品全部星空码'}</button>
      <div class="field" style="margin-top:12px"><label>物品类型排序</label>
        <select class="select" id="shop-sort">
          <option value="codes" ${state.sortBy === 'codes' ? 'selected' : ''}>按星空码数量</option>
          <option value="name" ${state.sortBy === 'name' ? 'selected' : ''}>按名称</option>
          <option value="recent" ${state.sortBy === 'recent' ? 'selected' : ''}>按最近更新</option>
        </select>
      </div>
    </div>`;
}

function paintShopBrowser() {
  const { groups, isCode } = buildGroups();
  const g = selectedGroup(groups);
  const shownGroups = groups.slice(0, state.groupLimit);
  const meta = document.getElementById('shop-bar-meta');
  if (meta) meta.textContent = `${groups.length} 种 · 点击切换下方星空码`;
  const list = document.getElementById('type-list');
  if (list) list.innerHTML = shownGroups.map(typeRowHtml).join('') || '<div class="search-empty">没有匹配的物品类型</div>';
  const more = document.getElementById('shop-more');
  if (more) more.innerHTML = groups.length > shownGroups.length
    ? `<button class="btn btn-sm" type="button" data-more-groups>加载更多类型（剩余 <span class="num">${groups.length - shownGroups.length}</span>）</button>` : '';
  const win = document.getElementById('code-window');
  if (win) win.innerHTML = codeWindowHtml(g, isCode);
  return g;
}

function renderShop() {
  const cfg = state.config.sections?.shop || {};
  const src = state.config.shopSource || {};
  const shop = state.shop || { items: [], facets: {}, hot: {}, rankings: [], announcements: [] };
  const categories = ['全部', ...((shop.facets?.categories || []).map((c) => c.value))];
  if (!categories.includes(state.category)) state.category = '全部';
  const hot = cfg.showHot !== false ? (shop.hot?.searched || []).slice(0, 8) : [];
  const { groups, isCode } = buildGroups();
  const g = selectedGroup(groups);
  const shownGroups = groups.slice(0, state.groupLimit);
  const rankings = cfg.showRankings !== false ? (shop.rankings || []) : [];
  const codeCount = new Set((shop.items || []).map((i) => i.starCode).filter(Boolean)).size;
  const liveReady = Boolean(window.desktopBridge?.liveShopSearch);
  return `<div class="shop-view">
    ${pageHead('shop')}
    ${shop.error ? `<div class="notice-bar section" style="margin-bottom:16px">${icon('info', 16)}<span>${esc(shop.error)}</span></div>` : ''}
    <div class="shop-summary section">
      <span><b class="num">${groups.length}</b>物品类型${shop.siteTotal && shop.siteTotal > shop.items.length ? ` / 站点累计 <span class="num">${shop.siteTotal}</span> 条` : ''}</span>
      <span><b class="num">${codeCount}</b>收录星空码</span>
      <span>快照更新 <span class="num">${esc(formatTime(shop.fetchedAt))}</span></span>
    </div>
    ${hot.length ? `<div class="chips shop-hot section">${hot.map((h) => `<button class="chip" type="button" data-shop-term="${esc(h.keyword)}">${esc(h.keyword)} <span class="num muted">${h.count}</span></button>`).join('')}</div>` : ''}
    <div class="row section" style="justify-content:space-between">
      <div class="chips">${categories.map((c) => `<button class="chip ${state.category === c ? 'is-active' : ''}" type="button" data-shop-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="search-box" style="width:240px;height:34px">${icon('filter', 15)}<input id="shop-filter" type="search" value="${esc(state.itemQuery)}" placeholder="筛选物品 / 星空码" aria-label="筛选商店条目" style="font-size:12px"></div>
    </div>
    <div class="shop-browser">
      <div class="shop-types">
        <div class="shop-bar"><span class="shop-bar-title">物品类型</span><span class="shop-bar-meta num" id="shop-bar-meta">${groups.length} 种 · 点击切换下方星空码</span></div>
        <div class="type-list" id="type-list">${shownGroups.map(typeRowHtml).join('') || '<div class="search-empty">没有匹配的物品类型</div>'}</div>
        <div class="type-more" id="shop-more">${groups.length > shownGroups.length ? `<button class="btn btn-sm" type="button" data-more-groups>加载更多类型（剩余 <span class="num">${groups.length - shownGroups.length}</span>）</button>` : ''}</div>
      </div>
      <div class="code-window" id="code-window">${codeWindowHtml(g, isCode)}</div>
    </div>
    ${liveReady ? '<p class="field-hint section" style="margin-top:8px">电脑端已启用在线检索：输入物品名或 8 位星空码将实时向星光小站查询快照之外的条目。</p>' : ''}
    ${rankings.length ? `<div class="section" style="margin-top:24px"><h2 class="panel-title" style="margin-bottom:16px">巨物分类概览</h2><div class="grid grid-3">${rankings.map((r) => `
      <div class="card card-tight"><div class="stat-label">${esc(r.category)}</div><div class="stat-value num">${esc(r.maxSize)}</div><div class="item-meta num">${esc(r.count)} 种 · ${esc(r.totalCaptures)} 次捕获</div></div>`).join('')}</div></div>` : ''}
    <div class="notice-bar">${icon('info', 16)}<span>${esc(src.subtitle || shop.notice || '公开玩家内容快照，仅用于查询核对。')} 来源：<a href="${esc(shop.source || 'https://xbgd.sanha2333.cn/trade/shop')}" target="_blank" rel="noopener noreferrer" style="color:var(--primary-ink)">${esc(shop.sourceName || '星光小站')}${icon('external', 12)}</a></span></div>
    ${fabFilterHtml()}
  </div>`;
}

function renderGuides() {
  const cats = ['全部', ...new Set((state.config.guides || []).map((g) => g.category || '攻略'))];
  if (!cats.includes(state.guideCategory)) state.guideCategory = '全部';
  let list = state.config.guides || [];
  if (state.guideCategory !== '全部') list = list.filter((g) => (g.category || '攻略') === state.guideCategory);
  list = [...list].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  return `${pageHead('guides')}
    <div class="chips section">${cats.map((c) => `<button class="chip ${state.guideCategory === c ? 'is-active' : ''}" type="button" data-guide-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    ${list.length ? `<div class="grid grid-2">${list.map(guideCard).join('')}</div>` : '<div class="empty">当前还没有攻略条目。</div>'}`;
}

function renderProse(body) {
  const lines = String(body || '').split(/\r?\n/);
  const out = [];
  let list = [];
  const flush = () => {
    if (list.length) { out.push(`<ul>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`); list = []; }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith('## ')) { flush(); out.push(`<h2>${esc(line.slice(3))}</h2>`); continue; }
    if (/^[-·]\s+/.test(line)) { list.push(line.replace(/^[-·]\s+/, '')); continue; }
    flush();
    out.push(`<p>${esc(line)}</p>`);
  }
  flush();
  return out.join('');
}

function renderGuideDetail(id) {
  const g = (state.config.guides || []).find((x) => x.id === id);
  if (!g) return `${pageHead('guides')}<div class="empty">没有找到这篇攻略。<div style="margin-top:16px"><a class="btn" href="#guides">返回攻略库</a></div></div>`;
  const img = guideImage(g);
  const related = (state.config.guides || []).filter((x) => x.id !== id && x.category === g.category).slice(0, 2);
  return `<div style="margin-bottom:16px"><a class="btn btn-quiet btn-sm" href="#guides">${icon('arrowRight', 14)}返回攻略库</a></div>
    <article class="article">
      <div class="row"><span class="tag tag-primary">${esc(g.category || '攻略')}</span><time class="muted num" style="font-size:12px">更新于 ${esc(formatTime(g.updatedAt))}</time></div>
      <h1 style="margin-top:16px">${esc(g.title)}</h1>
      ${g.summary ? `<p class="article-lead">${esc(g.summary)}</p>` : ''}
      ${img.url ? `<div class="article-cover"><img src="${esc(img.url)}" alt="${esc(g.title)}"></div>${img.caption ? `<p class="article-caption">${esc(img.caption)}</p>` : ''}` : ''}
      <div class="prose">${renderProse(g.body)}</div>
      ${(g.tags || []).length ? `<div class="chips" style="margin-top:24px">${g.tags.map((t) => `<button class="chip" type="button" data-search-term="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
    </article>
    ${related.length ? `<div class="section" style="margin-top:24px"><h2 class="panel-title" style="margin-bottom:16px">同类攻略</h2><div class="grid grid-2">${related.map(guideCard).join('')}</div></div>` : ''}`;
}

function renderGallery() {
  const images = [...(state.config.images || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  return `${pageHead('gallery')}${images.length ? `<div class="grid grid-2">${images.map((im) => `
    <div class="gallery-card"><div class="gallery-media"><img src="${esc(safeUrl(im.url, true))}" alt="${esc(im.title)}" loading="lazy"></div>
    <div class="gallery-info"><div class="gallery-title">${esc(im.title)}</div>${im.caption ? `<div class="gallery-caption">${esc(im.caption)}</div>` : ''}</div></div>`).join('')}</div>` : '<div class="empty">暂无配图。</div>'}`;
}

function renderWiki() {
  const sec = state.config.sections?.wiki || {};
  const url = safeUrl(sec.url) || BKWIKI_HOME;
  const showToolbar = sec.showToolbar !== false;
  return `<div class="wiki-view">
    ${pageHead('wiki')}
    <div class="wiki-shell">
      ${showToolbar ? `<div class="wiki-toolbar">
        <div class="wiki-status"><span class="status-dot"></span><span>实时内嵌 BWiki 原站 · 按钮、图鉴与图片均由 wiki.biligame.com 直接加载</span></div>
        <div class="wiki-actions">
          <button class="btn btn-sm" type="button" data-wiki-action="reload">${icon('refresh', 14)}刷新</button>
          <a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}在浏览器打开</a>
        </div>
      </div>` : ''}
      <div class="wiki-frame-wrap">
        <iframe id="wiki-frame" class="wiki-frame" src="${esc(url)}" data-home="${esc(url)}" title="星布谷地 BWiki" loading="eager" allowfullscreen referrerpolicy="no-referrer-when-downgrade" allow="fullscreen; clipboard-read; clipboard-write"></iframe>
        <div class="wiki-loading" id="wiki-loading"><span class="status-dot"></span>正在加载星布谷地 BWiki…</div>
      </div>
      <p class="wiki-note">页面内容、按钮交互与图片资源实时来自 BWiki 原站；如登录弹窗或新窗口链接被系统浏览器接管，请在新窗口完成操作后回到此处刷新。</p>
    </div>
  </div>`;
}

function domainOf(url) {
  try { return new URL(url).hostname; } catch { return url; }
}

function renderLinks() {
  const links = [...(state.config.links || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  const groups = new Map();
  for (const l of links) {
    const cat = l.category || '站点';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(l);
  }
  const embeds = links.filter((l) => l.embed && safeUrl(l.url));
  return `${pageHead('links')}
    ${[...groups].map(([cat, items]) => `<div class="section"><h2 class="panel-title" style="margin-bottom:16px">${esc(cat)}</h2><div class="grid grid-2">${items.map((l) => `
      <a class="link-card" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">
        <div class="link-head"><span class="link-title">${esc(l.title)}</span>${icon('external', 16)}</div>
        <p class="link-desc">${esc(l.description || '')}</p><span class="link-domain">${esc(domainOf(l.url))}</span>
      </a>`).join('')}</div></div>`).join('') || '<div class="empty">暂无外部站点。</div>'}
    ${embeds.map((l) => `<div class="section"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 class="panel-title">内嵌视图 · ${esc(l.title)}</h2><a class="btn btn-sm" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}新窗口打开</a></div>
      <iframe class="embed-frame" src="${esc(safeUrl(l.url))}" title="${esc(l.title)}" loading="lazy" referrerpolicy="no-referrer"></iframe>
      <p class="field-hint" style="margin-top:8px">若目标站点设置了禁止内嵌，请使用右上角「新窗口打开」。</p></div>`).join('')}`;
}

function renderNotices() {
  const items = state.shop?.announcements || [];
  return `${pageHead('notices')}${items.length ? `<div class="stack">${items.map((a) => `
    <div class="notice-card"><div class="row" style="justify-content:space-between"><h2 class="notice-title">${esc(a.title)}</h2><time class="muted num" style="font-size:12px">${esc(formatTime(a.publishAt).slice(0, 10))}</time></div>
    <p class="notice-summary">${esc(a.summary)}</p></div>`).join('')}</div>
    <div class="row" style="margin-top:20px"><a class="btn" href="https://xbgd.sanha2333.cn/announcements" target="_blank" rel="noopener noreferrer">查看全部公告${icon('external', 15)}</a></div>` : '<div class="empty">暂无公告数据。</div>'}`;
}

function render() {
  if (!state.config) return;
  renderBrand();
  renderNav();
  const navs = visibleNav(state.config);
  if (!navs.some((n) => n.id === state.section)) state.section = navs[0]?.id || 'home';
  let html = '';
  switch (state.section) {
    case 'shop': html = renderShop(); break;
    case 'wiki': html = renderWiki(); break;
    case 'guides': html = state.guideId ? renderGuideDetail(state.guideId) : renderGuides(); break;
    case 'gallery': html = renderGallery(); break;
    case 'links': html = renderLinks(); break;
    case 'notices': html = renderNotices(); break;
    default: html = renderHome();
  }
  $('#main').innerHTML = html;
  $('#footer').innerHTML += '';
  const wikiFrame = $('#wiki-frame');
  if (wikiFrame) {
    wikiFrame.addEventListener('load', () => document.getElementById('wiki-loading')?.remove(), { once: true });
  }
}

function paintSearchResults(q, results) {
  const panel = $('#search-panel');
  if (!panel || $('#search-input').value.trim() !== q) return;
  state.searchResults = results;
  state.activeResult = 0;
  panel.innerHTML = results.length
    ? results.map((r, idx) => `
      <div class="search-result ${idx === 0 ? 'is-active' : ''}" data-result="${idx}">
        <span class="tag">${esc(r.label)}</span>
        <div class="sr-body"><div class="sr-title">${highlight(r.title, q)}</div>${r.subtitle ? `<div class="sr-sub">${highlight(r.subtitle, q)}</div>` : ''}</div>
        ${icon(r.external ? 'external' : 'arrowRight', 15)}
      </div>`).join('')
    : `<div class="search-empty">没有找到与「${esc(q)}」相关的内容</div>`;
  panel.hidden = false;
}

async function updateSearchPanel(raw) {
  const panel = $('#search-panel');
  const q = String(raw || '').trim();
  const seq = ++state.liveSeq;
  if (!q) { panel.hidden = true; panel.innerHTML = ''; state.searchResults = []; return; }
  const local = searchIndex(state.index, q, 30);
  paintSearchResults(q, local);
  if (!window.desktopBridge?.liveShopSearch) return;
  const live = await searchShopLive(q);
  if (seq !== state.liveSeq || !live.length) return;
  const seen = new Set(local.map((r) => `${r.title}||${r.tags}`));
  const merged = [...local];
  for (const r of live) {
    const key = `${r.title}||${r.tags}`;
    if (!seen.has(key)) { seen.add(key); merged.push(r); }
  }
  paintSearchResults(q, merged.slice(0, 40));
}

function openResult(idx) {
  const r = state.searchResults[idx];
  if (!r) return;
  const panel = $('#search-panel');
  panel.hidden = true;
  $('#search-input').value = '';
  if (r.external) window.open(r.external, '_blank', 'noopener,noreferrer');
  else location.hash = r.href || '#home';
}

function setSection(section, extra = '') {
  state.itemQuery = '';
  state.visibleItems = 24;
  location.hash = `#${section}${extra}`;
}

async function init() {
  startSync();
  const prefs = loadShopPrefs();
  state.codeLimit = Math.min(200, Math.max(1, Number(prefs.codeLimit) || 12));
  state.sortBy = ['codes', 'name', 'recent'].includes(prefs.sortBy) ? prefs.sortBy : 'codes';
  const config = await loadConfig();
  state.config = config;
  state.shop = await loadShopData(config);
  state.index = buildSearchIndex(config, state.shop);
  const route = parseHash();
  state.section = route.section;
  state.guideId = route.guideId || '';
  state.itemQuery = route.itemQuery || '';
  render();

  subscribe(async ({ config: next, source }) => {
    const sourceChanged = next.shopSource.mode !== state.config?.shopSource?.mode || next.shopSource.url !== state.config?.shopSource?.url;
    state.config = next;
    if (sourceChanged) state.shop = await loadShopData(next, { force: true });
    state.index = buildSearchIndex(next, state.shop);
    render();
    if (source !== 'same-tab') toast('内容配置已更新');
  });

  window.addEventListener('hashchange', () => {
    const route = parseHash();
    state.section = route.section;
    state.guideId = route.guideId || '';
    if (route.itemQuery !== undefined) { state.itemQuery = route.itemQuery || ''; state.visibleItems = 24; }
    state.liveItems = [];
    state.selectedGroup = '';
    state.expandedCodes = false;
    state.groupLimit = 60;
    state.filterOpen = false;
    state.category = '全部';
    render();
  });

  const input = $('#search-input');
  input.addEventListener('input', (e) => updateSearchPanel(e.target.value));
  input.addEventListener('keydown', (e) => {
    const n = state.searchResults.length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); state.activeResult = (state.activeResult + 1) % n; }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); state.activeResult = (state.activeResult - 1 + n) % n; }
    else if (e.key === 'Enter' && n) { e.preventDefault(); openResult(state.activeResult); return; }
    else if (e.key === 'Escape') { input.value = ''; updateSearchPanel(''); input.blur(); return; }
    $('#search-panel').querySelectorAll('.search-result').forEach((el, i) => el.classList.toggle('is-active', i === state.activeResult));
  });

  document.addEventListener('click', async (e) => {
    const t = e.target;
    const wikiBtn = t.closest('[data-wiki-action]');
    if (wikiBtn) {
      const frame = $('#wiki-frame');
      if (frame && wikiBtn.dataset.wikiAction === 'reload') {
        let loading = document.getElementById('wiki-loading');
        if (!loading) {
          loading = document.createElement('div');
          loading.id = 'wiki-loading';
          loading.className = 'wiki-loading';
          loading.innerHTML = '<span class="status-dot"></span>正在加载星布谷地 BWiki…';
          frame.parentElement.appendChild(loading);
        }
        frame.addEventListener('load', () => loading.remove(), { once: true });
        frame.src = frame.dataset.home || BKWIKI_HOME;
      }
      return;
    }
    const copy = t.closest('[data-copy]');
    if (copy) { await copyText(copy.dataset.copy); toast('已复制星空码', 'ok'); return; }
    const hit = t.closest('[data-result]');
    if (hit) { openResult(Number(hit.dataset.result)); return; }
    const term = t.closest('[data-search-term]');
    if (term) { input.value = term.dataset.searchTerm; updateSearchPanel(input.value); input.focus(); return; }
    const shopTerm = t.closest('[data-shop-term]');
    if (shopTerm) { state.itemQuery = shopTerm.dataset.shopTerm; state.selectedGroup = ''; state.groupLimit = 60; render(); return; }
    const cat = t.closest('[data-shop-cat]');
    if (cat) { state.category = cat.dataset.shopCat; state.selectedGroup = ''; state.groupLimit = 60; render(); return; }
    const gcat = t.closest('[data-guide-cat]');
    if (gcat) { state.guideCategory = gcat.dataset.guideCat; render(); return; }
    const grp = t.closest('[data-group]');
    if (grp) {
      state.selectedGroup = grp.dataset.group;
      state.expandedCodes = false;
      document.querySelectorAll('.type-row').forEach((el) => el.classList.toggle('is-active', el.dataset.group === state.selectedGroup));
      paintShopBrowser();
      return;
    }
    if (t.closest('[data-expand-codes]')) {
      state.expandedCodes = !state.expandedCodes;
      const { groups, isCode } = buildGroups();
      const win = document.getElementById('code-window');
      if (win) win.innerHTML = codeWindowHtml(selectedGroup(groups), isCode);
      const popBtn = document.querySelector('#filter-pop [data-expand-codes]');
      if (popBtn) popBtn.innerHTML = `${icon('grid', 14)}${state.expandedCodes ? '收起当前物品全部星空码' : '展开当前物品全部星空码'}`;
      return;
    }
    if (t.closest('[data-filter-toggle]')) {
      state.filterOpen = !state.filterOpen;
      const pop = document.getElementById('filter-pop');
      if (pop) pop.hidden = !state.filterOpen;
      return;
    }
    const lim = t.closest('[data-code-limit]');
    if (lim) {
      state.codeLimit = Number(lim.dataset.codeLimit);
      state.expandedCodes = false;
      saveShopPrefs({ codeLimit: state.codeLimit });
      document.querySelectorAll('.filter-opt').forEach((el) => el.classList.toggle('is-active', Number(el.dataset.codeLimit) === state.codeLimit));
      const custom = document.getElementById('custom-code-limit');
      if (custom) custom.value = String(state.codeLimit);
      paintShopBrowser();
      return;
    }
    if (t.closest('[data-more-groups]')) { state.groupLimit += 60; paintShopBrowser(); return; }
    if (t.closest('#theme-btn')) {
      const next = { ...state.config, theme: state.config.theme === 'dark' ? 'light' : 'dark' };
      applyTheme(next.theme);
      const { saveConfig } = await import('./store.js');
      saveConfig(next);
      return;
    }
    if (!t.closest('#search-panel')) { $('#search-panel').hidden = true; }
    if (state.filterOpen && !t.closest('#filter-pop')) {
      state.filterOpen = false;
      const pop = document.getElementById('filter-pop');
      if (pop) pop.hidden = true;
    }
  });

  let shopLiveTimer = null;
  let shopLiveSeq = 0;
  document.addEventListener('input', (e) => {
    if (e.target.id === 'shop-filter') {
      state.itemQuery = e.target.value;
      state.selectedGroup = '';
      state.groupLimit = 60;
      state.liveItems = [];
      paintShopBrowser();
      const q = e.target.value.trim();
      const seq = ++shopLiveSeq;
      clearTimeout(shopLiveTimer);
      if (q && window.desktopBridge?.liveShopSearch) {
        shopLiveTimer = setTimeout(async () => {
          const live = await searchShopLive(q);
          if (seq !== shopLiveSeq || $('#shop-filter')?.value.trim() !== q) return;
          state.liveItems = live.map((r) => ({
            id: `live_${r.tags}_${r.title}`,
            itemName: r.title,
            starCode: r.tags || '',
            authorName: '',
            category: '在线查询',
            subcategory: '',
            catalogPrice: null,
            iconUrl: '',
            live: true,
          }));
          paintShopBrowser();
        }, 350);
      }
    } else if (e.target.id === 'custom-code-limit') {
      const n = Math.min(200, Math.max(1, Number(e.target.value) || 12));
      state.codeLimit = n;
      state.expandedCodes = false;
      saveShopPrefs({ codeLimit: n });
      document.querySelectorAll('.filter-opt').forEach((el) => el.classList.toggle('is-active', Number(el.dataset.codeLimit) === n));
      paintShopBrowser();
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'shop-sort') {
      state.sortBy = e.target.value;
      saveShopPrefs({ sortBy: state.sortBy });
      paintShopBrowser();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
      e.preventDefault(); input.focus();
    }
  });
}

init().catch((err) => {
  console.error(err);
  $('#main').innerHTML = `<div class="empty">页面加载失败：${esc(err.message)}</div>`;
});
