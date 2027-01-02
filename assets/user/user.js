// 用户端：只读浏览、即时搜索、配置变化实时同步
import { icon, syncIconsForSkin } from '../icons.js';
import {
  loadConfig, getConfig, subscribe, startSync, applyTheme,
  esc, safeUrl, formatTime, toast, copyText,
} from '../store.js';
import { loadShopData, refreshLiveShop, buildSearchIndex, searchIndex, searchShopLive, highlight } from '../data.js';
import { parseWikiRoute, renderWikiShell, mountWiki, searchWikiPages, WIKI_SEARCH_ENTRIES, fetchWikiFileImages } from './wiki.js';
import { renderVideoPage, mountVideoPage, bindVideoEvents, setVideoRoute, setVideoUpRoute, parkVideoView, mountHomeVideoStrip } from './video.js';
import { loadBwikiHome } from './bwiki-home.js';
import { mountSidePane, refreshSidePane, mountAutoSidePane, getAutoSidePrefs, applyAutoSidePrefs } from './side-pane.js';
import { mountGameUpdateUi, updateSettingsHtml, handleGameUpdateClick } from './game-update-ui.js';
import { mountMapPanZoom } from './map-panzoom.js';
import { renderFittingShell, mountFitting } from './fitting.js';
import { renderRedeemPage, mountRedeemPage } from './redeem-mobile.js';
import { sanhaGetCached, publishShopItem, publishShopBatch, xbgdGetCached, xbgdImg } from './sanha-api.js';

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
  topWiki: null,
  searchPriority: 'recipe',
  desktopShortcut: 'Ctrl+Alt+G',
  expandPrefer: 'pinned',
  recordingShortcut: false,
  codeLimit: 12,
  expandedCodes: false,
  selectedGroup: '',
  groupLimit: 60,
  sortBy: 'codes',
  viewStyle: 'list',
  filterOpen: false,
  wiki: { view: 'portal' },
  searchPage: { q: '', kind: 'all', results: [], wiki: null, wikiSeq: 0 },
  floatSearch: false,
  floatSearchQuery: '',
  floatSearchWiki: null,
  floatSearchWikiSeq: 0,
  floatSearchResults: [],
  floatSearchSeq: 0,
  floatSearchTier: 4,
  floatSearchHeightOverride: null,
  appVersion: '',
  gamePath: '',
  bwiki: null,
  bwikiFailed: false,
  sidePane: 'fixed', // 'fixed' | 'auto' | 'hide'
  homeNewsTab: '最新',
  tradeTab: 'gelian',
  tradeCrop: '',
  tradeSort: 'desc',
  mapZone: '',
  mapSel: 0,
  mapQuery: '',
  mapItem: '',
  mutualTab: 'water',
  sanhaSeq: 0,
  heroIdx: 0,
  lastHash: '',
  backStack: [],
  goingBack: false,
};

const SHOP_PREFS_KEY = 'xbgd-toolbox-shop-prefs-v1';
const META_SECTIONS = ['search', 'settings', 'mutual', 'community', 'ranking', 'tools', 'maps', 'friends', 'activities', 'planet', 'invite', 'team', 'hub', 'redeem'];
function loadShopPrefs() {
  try { return JSON.parse(localStorage.getItem(SHOP_PREFS_KEY) || '{}'); } catch { return {}; }
}
function saveShopPrefs(patch) {
  try { localStorage.setItem(SHOP_PREFS_KEY, JSON.stringify({ ...loadShopPrefs(), ...patch })); } catch { /* ignore */ }
}

// 外观：界面风格（原版 / 游戏风格复刻）与强调色（原版下生效）
const UI_STYLES = [['classic', '原版'], ['game', '游戏风格']];
const ACCENTS = [['cocoa', '可可'], ['amber', '琥珀'], ['teal', '青苔'], ['violet', '紫藤'], ['rose', '绯樱']];
function applyAppearance() {
  const rootEl = document.documentElement;
  rootEl.dataset.uiStyle = state.uiStyle === 'game' ? 'game' : 'classic';
  if (state.uiStyle === 'game' || state.accent === 'cocoa') delete rootEl.dataset.accent; else rootEl.dataset.accent = state.accent;
  syncIconsForSkin();
}
// ===== 统一页面转场：旧页退出 + 新页进入，双端一致、节点移动不克隆、可随时打断 =====
let pageTrans = null;
let pageNavSeq = 0;
function motionEnabled() {
  const rootEl = document.documentElement;
  return rootEl.dataset.motionReduce !== 'true' && rootEl.dataset.motionEnabled !== 'false';
}
function motionDuration(base) {
  const speed = Number(document.documentElement.style.getPropertyValue('--motion-speed')) || 1;
  return Math.round(base * Math.max(0.5, Math.min(2, speed)));
}
function clearPageTrans() {
  if (pageTrans?.timer) clearTimeout(pageTrans.timer);
  pageTrans?.layer?.remove();
  pageTrans = null;
}
function transitionRender(mutate, dir = 'forward') {
  const main = $('#main');
  clearPageTrans();
  main?.classList.remove('page-enter', 'from-back', 'from-forward', 'content-refresh');
  if (!main || !motionEnabled()) { mutate(); return; }
  const dirCls = dir === 'back' ? 'is-back' : 'is-forward';
  const rect = main.getBoundingClientRect();
  const nodes = [...main.childNodes];
  let outLayer = null;
  if (nodes.length) {
    outLayer = document.createElement('div');
    outLayer.className = `page-stage-out ${dirCls}`;
    outLayer.setAttribute('aria-hidden', 'true');
    outLayer.style.left = `${rect.left}px`;
    outLayer.style.top = `${rect.top}px`;
    outLayer.style.width = `${rect.width}px`;
    outLayer.style.height = `${rect.height}px`;
    outLayer.append(...nodes);
    outLayer.scrollTop = main.scrollTop;
  }
  mutate();
  if (outLayer) {
    document.body.appendChild(outLayer);
    main.scrollTop = 0;
    const seq = ++pageNavSeq;
    const timer = setTimeout(() => {
      if (pageTrans?.seq === seq) clearPageTrans();
    }, motionDuration(180) + 60);
    pageTrans = { layer: outLayer, timer, seq };
  }
  void main.offsetWidth;
  main.classList.add('page-enter', dir === 'back' ? 'from-back' : 'from-forward');
}

// 弹层/面板配对开合：关闭播放退场动画，重复触发可打断（不会残留半透明层）
let searchPanelTimer = null;
let filterPopTimer = null;
function setSearchPanel(show) {
  const panel = $('#search-panel');
  if (!panel) return;
  if (show) {
    if (searchPanelTimer) { clearTimeout(searchPanelTimer); searchPanelTimer = null; }
    panel.classList.remove('is-closing');
    panel.hidden = false;
    panel.classList.remove('is-pop-in');
    void panel.offsetWidth;
    panel.classList.add('is-pop-in');
  } else if (!panel.hidden) {
    if (searchPanelTimer) clearTimeout(searchPanelTimer);
    if (!motionEnabled()) { panel.hidden = true; panel.classList.remove('is-closing', 'is-pop-in'); return; }
    panel.classList.remove('is-pop-in');
    void panel.offsetWidth;
    panel.classList.add('is-closing');
    searchPanelTimer = setTimeout(() => {
      panel.hidden = true;
      panel.classList.remove('is-closing');
      searchPanelTimer = null;
    }, motionDuration(130) + 20);
  }
}
function setFilterPop(show) {
  const pop = document.getElementById('filter-pop');
  if (!pop) return;
  state.filterOpen = show;
  if (show) {
    if (filterPopTimer) { clearTimeout(filterPopTimer); filterPopTimer = null; }
    pop.classList.remove('is-closing');
    pop.hidden = false;
    pop.classList.remove('is-pop-in');
    void pop.offsetWidth;
    pop.classList.add('is-pop-in');
  } else if (!pop.hidden) {
    if (filterPopTimer) clearTimeout(filterPopTimer);
    if (!motionEnabled()) { pop.hidden = true; pop.classList.remove('is-closing', 'is-pop-in'); return; }
    pop.classList.remove('is-pop-in');
    void pop.offsetWidth;
    pop.classList.add('is-closing');
    filterPopTimer = setTimeout(() => {
      pop.hidden = true;
      pop.classList.remove('is-closing');
      filterPopTimer = null;
    }, motionDuration(130) + 20);
  }
}

const $ = (sel) => document.querySelector(sel);
const SECTION_ICON = {
  home: 'home', shop: 'store', wiki: 'globe', guides: 'book', gallery: 'image', links: 'link', notices: 'bell',
  mutual: 'users', community: 'globe', ranking: 'star', tools: 'sliders', hub: 'sliders', video: 'video', redeem: 'tag',
};

// 星谷视频仅保留在电脑端：安卓端与电脑端手机模式不提供视频入口与页面
function videoEnabled() {
  const h = document.documentElement;
  return h.dataset.client !== 'android' && h.dataset.phoneMode !== '1';
}

// 顶部精简为五个胶囊控件；星谷视频独立成胶囊，原有其他入口归类到「星谷社区 / 星谷交易 / 布谷图鉴」下拉中
const TOP_NAVS = [
  { id: 'home', label: '首页', icon: 'home', href: '#home' },
  { id: 'community', label: '星谷社区', icon: 'globe', href: '#community' },
  { id: 'shop', label: '星谷交易', icon: 'store', href: '#shop' },
  { id: 'video', label: '星谷视频', icon: 'video', href: '#video' },
  { id: 'wiki', label: '布谷图鉴', icon: 'book', href: '#wiki' },
];

// 子页归属胶囊：保证任何页面都有且仅有一个高亮胶囊
const NAV_GROUP_OF = {
  home: 'home', links: 'home', notices: 'home', video: 'video',
  community: 'community', mutual: 'community', ranking: 'community',
  friends: 'community', activities: 'community', planet: 'community',
  invite: 'community', team: 'community', tools: 'community', hub: 'community', redeem: 'community',
  shop: 'shop',
  wiki: 'wiki', guides: 'wiki', gallery: 'wiki', maps: 'wiki', search: 'wiki', settings: 'wiki', fitting: 'wiki',
};

// 模块下拉：星谷社区（社区与工具）、星谷交易（四分类）、布谷图鉴（图鉴分类 + 扩展阅读）
const NAV_DROPS = {
  community: () => [
    { label: '星谷社区', icon: 'globe', href: '#community' },
    { label: '星谷互助', icon: 'users', href: '#mutual' },
    { label: '巨物排行榜', icon: 'star', href: '#ranking' },
    { label: '星空好友', icon: 'users', href: '#friends' },
    { label: '社区活动', icon: 'bell', href: '#activities' },
    { label: '邀请码', icon: 'tag', href: '#invite' },
    { label: '联机组队', icon: 'shuffle', href: '#team' },
    { label: '星球分享', icon: 'globe', href: '#planet' },
    { label: '社区工具', icon: 'sliders', href: '#tools' },
    { label: '工具总览', icon: 'grid', href: '#hub' },
  ],
  shop: () => TRADE_TABS.map(([id, label, ic]) => ({ label, icon: ic, href: '#shop', tradeTab: id })),
  wiki: () => [
    { label: '布谷图鉴', icon: 'book', href: '#wiki' },
    { label: '植物', icon: 'leaf', href: '#wiki/page/' + encodeURIComponent('植物') },
    { label: '生物', icon: 'fish', href: '#wiki/page/' + encodeURIComponent('生物') },
    { label: '菜肴', icon: 'bowl', href: '#wiki/page/' + encodeURIComponent('菜肴') },
    { label: '家具', icon: 'chair', href: '#wiki/page/' + encodeURIComponent('家具') },
    { label: '服饰', icon: 'shirt', href: '#wiki/page/' + encodeURIComponent('服饰') },
    { label: '友邻图鉴', icon: 'users', href: '#wiki/page/' + encodeURIComponent('友邻图鉴') },
    { label: '扩展阅读', icon: 'globe', href: '#wiki/group/' + encodeURIComponent('扩展阅读') },
    { label: '服装试穿', icon: 'shirt', href: '#fitting' },
    { label: '星海地图', icon: 'map', href: '#maps' },
    { label: '攻略库', icon: 'book', href: '#guides' },
    { label: '图片图集', icon: 'image', href: '#gallery' },
    { label: '全站搜索', icon: 'search', href: '#search' },
  ],
};

// 合法分区全集（不再依赖 config.nav，避免从首页移走的公告/外链页被强制重定向）
const ALL_SECTIONS = new Set([
  'home', 'shop', 'wiki', 'guides', 'gallery', 'links', 'notices',
  'search', 'settings', 'mutual', 'community', 'ranking', 'tools', 'hub', 'redeem',
  'maps', 'friends', 'activities', 'planet', 'invite', 'team', 'fitting', 'video',
]);

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || 'home';
  if (raw.startsWith('video')) {
    // 视频区路由：#video（列表/检索）、#video/play/<bvid>（软件内播放）、#video/up/<mid>/<name>（UP 主投稿）
    // play 路由的 videoUp 为 undefined：表示保持当前 UP 视图（从 UP 投稿进播放页再返回时不丢 UP 上下文）
    const parts = raw.split('/');
    let bvid = '';
    let videoUp = null;
    if (parts[1] === 'play') {
      bvid = decodeURIComponent(parts[2] || '');
      videoUp = undefined;
    } else if (parts[1] === 'up') {
      videoUp = { mid: decodeURIComponent(parts[2] || ''), name: decodeURIComponent(parts[3] || '') };
    }
    return { section: 'video', videoId: bvid, videoUp, guideId: '', itemQuery: '' };
  }
  if (raw.startsWith('wiki')) {
    return { section: 'wiki', wiki: parseWikiRoute(raw), guideId: '', itemQuery: '' };
  }
  if (raw.startsWith('guide/')) {
    try { return { section: 'guides', guideId: decodeURIComponent(raw.slice(6)) }; }
    catch { return { section: 'guides', guideId: '' }; }
  }
  if (raw.startsWith('shop')) {
    const q = raw.includes('?') ? new URLSearchParams(raw.slice(raw.indexOf('?') + 1)).get('q') || '' : '';
    return { section: 'shop', itemQuery: q };
  }
  const q = raw.includes('?') ? new URLSearchParams(raw.slice(raw.indexOf('?') + 1)).get('q') || '' : '';
  const section = raw.split('?')[0];
  return {
    section, guideId: '', itemQuery: section === 'search' ? '' : q,
    searchQ: section === 'search' ? q : undefined,
    lookQuery: section === 'fitting' && raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : undefined,
  };
}

function visibleNav(config) {
  return (config.nav || []).filter((n) => n.visible !== false && config.sections?.[n.id]?.visible !== false);
}

function renderBrand() {
  const b = state.config.brand;
  $('#brand').innerHTML = `
    <span class="brand-mark">${icon('grid', 18)}</span>
    <span><span class="brand-title">${esc(b.name)}</span></span>`;
  $('#theme-btn').innerHTML = icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', 18);
  $('#search-ico').innerHTML = icon('search', 16);
  $('#footer').innerHTML = `<div class="row">${esc(b.footer)}${state.shop?.source ? `<span class="muted">· 数据更新于 ${esc(formatTime(state.shop.fetchedAt))}</span>` : ''}</div>`;
  paintAppBack();
}

// ===== 全站返回：每页与子页共用的返回栈，按「弹层 → 子页 → 分区」逐级回退 =====
const currentHash = () => location.hash || '#home';
function hasBackTarget() {
  if (deckMask || pubMask || pubSuggest || updateDeck) return true;
  const panel = $('#search-panel');
  if (panel && !panel.hidden) return true;
  const stage = document.querySelector('.starsea-stage');
  if (stage && (stage.dataset.view === 'island' || stage.dataset.view === 'codex')) return true;
  if (state.section === 'wiki' && state.wiki?.view && state.wiki.view !== 'portal') return true;
  if (state.section === 'guides' && state.guideId) return true;
  if (state.section === 'video' && (state.videoId || state.videoUp)) return true;
  return state.backStack.length > 0 || currentHash() !== '#home';
}
function paintAppBack() {
  const btn = $('#app-back');
  if (!btn) return;
  if (!btn.innerHTML) btn.innerHTML = `${icon('arrowLeft', 16)}<span>返回</span>`;
  const canBack = hasBackTarget();
  btn.classList.toggle('is-root', !canBack);
  btn.title = canBack ? '返回上一页' : '当前已在首页';
  btn.setAttribute('aria-label', canBack ? '返回上一页' : '当前已在首页');
}
function trackHashNav(routeHash) {
  const prev = state.lastHash || currentHash();
  if (!state.goingBack && routeHash && routeHash !== prev) {
    if (state.backStack[state.backStack.length - 1] !== prev && prev !== routeHash) {
      state.backStack.push(prev);
      if (state.backStack.length > 80) state.backStack.shift();
    }
  }
  state.goingBack = false;
  state.lastHash = routeHash || currentHash();
  paintAppBack();
}
function appGoBack({ outer = false } = {}) {
  // 1) 发布物品的文字筛选候选窗口
  if (pubSuggest) { closePubSuggest(); paintAppBack(); return; }
  // 2) 发布模板命名编辑
  const tplEditor = pubMask?.querySelector('[data-pub-tpl-editor]');
  if (tplEditor && !tplEditor.hidden) { pubMask.querySelector('[data-pub-tpl-cancel]')?.click(); return; }
  // 3) 版本更新弹层
  if (updateDeck) { closeUpdateDeck(); paintAppBack(); return; }
  // 4) 星空码卡片：展开全部 → 卡堆 → 关闭
  if (deckMask) {
    if (state.deck?.all) { toggleDeckAll(); paintAppBack(); return; }
    closeCodeDeck(); paintAppBack(); return;
  }
  // 5) 发布弹层
  if (pubMask) { closePublish(); paintAppBack(); return; }
  // 6) 顶栏搜索面板
  const panel = $('#search-panel');
  if (panel && !panel.hidden) {
    setSearchPanel(false);
    const input = $('#search-input');
    if (input) input.value = '';
    state.searchResults = [];
    paintAppBack();
    return;
  }
  // 7) 星海地图三态：图鉴 → 岛屿 → 地图
  const stage = document.querySelector('.starsea-stage');
  if (stage && state.section === 'maps') {
    if (stage.dataset.view === 'codex') { stageView('island'); paintAppBack(); return; }
    if (stage.dataset.view === 'island') { stageView('list'); paintAppBack(); return; }
  }
  // 8) 内页返回（左上角外层返回按钮跳过此步，直接按历史栈回到刚才的页面）
  if (!outer) {
    // 图鉴双栏详情先返回该分类主页，并记录图鉴首页为下一级回退目标
    if (state.section === 'wiki' && window.wikiBackToCatalog?.()) {
      state.backStack.push('#wiki');
      return;
    }
    if (state.section === 'wiki' && state.wiki?.view && state.wiki.view !== 'portal') {
      state.goingBack = true;
      location.hash = '#wiki';
      return;
    }
    // 攻略详情子页
    if (state.section === 'guides' && state.guideId) {
      state.goingBack = true;
      location.hash = '#guides';
      return;
    }
    // 视频区播放页/UP 主投稿页返回列表
    if (state.section === 'video' && (state.videoId || state.videoUp)) {
      state.goingBack = true;
      location.hash = '#video';
      return;
    }
  }
  // 10) 应用内历史栈
  while (state.backStack.length) {
    const prev = state.backStack.pop();
    if (prev && prev !== currentHash() && prev !== state.lastHash) {
      state.goingBack = true;
      location.hash = prev;
      paintAppBack();
      return;
    }
  }
  // 11) 兜底回首页
  if (currentHash() !== '#home') {
    state.goingBack = true;
    location.hash = '#home';
    paintAppBack();
  } else {
    toast('已在首页');
  }
}
window.appGoBack = appGoBack;

let navBuildSig = '';
function navItemHtml(n) {
  const inner = `${icon(n.icon || SECTION_ICON[n.id] || 'info', 18)}<span>${esc(n.label)}</span>`;
  const drop = NAV_DROPS[n.id];
  if (!drop) return `<a class="nav-item" href="#${esc(n.id)}">${inner}</a>`;
  return `<div class="nav-drop">
    <a class="nav-item" href="#${esc(n.id)}">${inner}<span class="nav-caret" aria-hidden="true">${icon('chevDown', 13)}</span></a>
    <div class="nav-drop-panel">${drop().map((it) => `
      <a class="nav-drop-item" href="${esc(it.href)}" ${it.tradeTab ? `data-trade-tab="${esc(it.tradeTab)}"` : ''}>${icon(it.icon, 15)}<span>${esc(it.label)}</span></a>`).join('')}</div>
  </div>`;
}

function renderNav() {
  const navs = TOP_NAVS;
  const activeSection = state.guideId ? 'guides' : state.section;
  const active = NAV_GROUP_OF[activeSection] || 'home';
  const sig = navs.map((n) => n.id).join('|');
  const host = $('#nav');
  // 导航 DOM 持久化：只有分区列表变化才重建，避免高亮胶囊动画/滑动被重置
  if (!host.querySelector('.topnav-track') || sig !== navBuildSig) {
    navBuildSig = sig;
    host.innerHTML = `<div class="topnav-track"><span class="topnav-pill" aria-hidden="true"></span>${navs.map(navItemHtml).join('')}</div>`;
  }
  const items = [...host.querySelectorAll('.nav-item')];
  items.forEach((el) => el.classList.toggle('is-active', el.getAttribute('href') === `#${active}`));
  moveNavPill(items.find((el) => el.classList.contains('is-active')));
  bindNavDropClicks();
}

let navDropBound = false;
function bindNavDropClicks() {
  if (navDropBound) return;
  navDropBound = true;
  const host = $('#nav');
  let openDrop = null;
  let openTimer = 0;
  let closeTimer = 0;
  const clearTimers = () => { clearTimeout(openTimer); clearTimeout(closeTimer); };
  const setOpen = (drop) => {
    clearTimers();
    // 单开互斥：切到另一个胶囊时先收起旧菜单，避免两个下拉菜单叠在一起
    host.querySelectorAll('.nav-drop.is-open').forEach((d) => { if (d !== drop) d.classList.remove('is-open'); });
    openDrop = drop || null;
    if (openDrop) openDrop.classList.add('is-open');
  };
  const openSoon = (drop) => {
    clearTimeout(closeTimer);
    if (openDrop === drop) return;
    clearTimeout(openTimer);
    if (openDrop) setOpen(null);
    openTimer = setTimeout(() => setOpen(drop), 130);
  };
  const closeSoon = (drop) => {
    clearTimeout(openTimer);
    if (openDrop !== drop) return;
    clearTimeout(closeTimer);
    // 离开胶囊/面板后保留短暂缓冲，鼠标轻微移开或跨越间隙不会立刻消失
    closeTimer = setTimeout(() => { if (openDrop === drop) setOpen(null); }, 260);
  };
  host.addEventListener('pointerover', (e) => {
    const drop = e.target.closest?.('.nav-drop');
    if (drop && host.contains(drop)) openSoon(drop);
  });
  host.addEventListener('pointerout', (e) => {
    const drop = e.target.closest?.('.nav-drop');
    if (!drop) return;
    const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (next && drop.contains(next)) return;
    closeSoon(drop);
  });
  host.addEventListener('focusin', (e) => {
    const drop = e.target.closest?.('.nav-drop');
    if (drop) setOpen(drop);
  });
  host.addEventListener('focusout', (e) => {
    const drop = e.target.closest?.('.nav-drop');
    const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (drop && !(next && drop.contains(next))) closeSoon(drop);
  });
  host.addEventListener('click', (e) => {
    const caret = e.target.closest?.('.nav-caret');
    if (caret) {
      const drop = caret.closest('.nav-drop');
      e.preventDefault();
      e.stopPropagation();
      setOpen(openDrop === drop ? null : drop);
      return;
    }
    if (e.target.closest?.('.nav-item, .nav-drop-item')) setOpen(null);
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('#nav .nav-drop')) return;
    setOpen(null);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(null); });
}

// 高亮胶囊滑动：从旧分区位置平滑滑到新分区；按距离分级——
// 近距：轻微回弹；远距：快速滑到位后小幅越冲，再被「反方向拉住」收束回文字范围内（橡皮筋手感，不滑出内容）
// 用相对轨道的矩形定位，兼容下拉菜单等嵌套结构
function moveNavPill(el, instant = false) {
  const pill = document.querySelector('#nav .topnav-pill');
  const track = document.querySelector('#nav .topnav-track');
  if (!pill || !track) return;
  if (!el) { pill.style.opacity = '0'; return; }
  pill.style.opacity = '1';
  const tr = track.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const x = r.left - tr.left;
  const w = r.width;
  const height = `${r.height}px`;
  const top = `${r.top - tr.top}px`;
  if (instant || !pill.dataset.placed) {
    // 直接落位：初次放置或窗口尺寸变化后的重定位，不播放滑动动画
    pill.style.transition = 'none';
    pill.style.transform = `translateX(${x}px)`;
    pill.style.width = `${w}px`;
    pill.style.height = height;
    pill.style.top = top;
    pill.dataset.placed = '1';
    pill.dataset.x = String(x);
    void pill.offsetWidth;
    pill.style.transition = '';
    return;
  }
  const prevX = Number(pill.dataset.x || x);
  const dist = Math.abs(x - prevX);
  pill.dataset.x = String(x);
  const apply = (px) => {
    pill.style.transform = `translateX(${px}px)`;
    pill.style.width = `${w}px`;
    pill.style.height = height;
    pill.style.top = top;
  };
  if (dist < 24) { apply(x); return; }
  clearTimeout(pill._catchTimer);
  if (dist <= 240) {
    // 近距：轻回弹（幅度受控，不会越过目标文字）
    pill.style.transitionDuration = '480ms, 480ms, 480ms, 480ms, 200ms';
    pill.style.transitionTimingFunction = 'cubic-bezier(.3, 1.32, .42, 1)';
    apply(x);
    return;
  }
  // 远距：两段式——主滑（快，无越冲）+ 收束（越冲一点点再被反向拉回）
  const dir = x > prevX ? 1 : -1;
  const catchX = x + dir * Math.min(10, dist * 0.035);
  pill.style.transitionDuration = '300ms, 300ms, 300ms, 300ms, 200ms';
  pill.style.transitionTimingFunction = 'cubic-bezier(.22, .7, .3, 1)';
  apply(x);
  pill._catchTimer = setTimeout(() => {
    pill.style.transitionDuration = '260ms, 260ms, 260ms, 260ms, 200ms';
    pill.style.transitionTimingFunction = 'cubic-bezier(.3, 1.6, .5, 1)';
    apply(catchX);
    setTimeout(() => {
      pill.style.transitionDuration = '200ms, 200ms, 200ms, 200ms, 200ms';
      pill.style.transitionTimingFunction = 'cubic-bezier(.3, .8, .4, 1)';
      apply(x);
    }, 150);
  }, 240);
}

// 窗口拖拽缩放 / 旋转后，导航轨道布局变化会让高亮胶囊错位——resize 时直接落位修正
window.addEventListener('resize', () => {
  const active = document.querySelector('#nav .nav-item.is-active');
  if (active) moveNavPill(active, true);
});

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

// ===== 首页（BWiki 版式）：顶部常用分类瓦片（BWiki 手绘图标）+ 当期动态 + 公告资讯/攻略侧栏 =====
// 手绘图标直连 BWiki 首页同款素材（patchwiki 128px），加载失败时回退自绘线性图标
const HOME_QUICK = [
  ['新手指南', 'https://patchwiki.biligame.com/images/xbgd/thumb/e/e1/2l2ua2cj4d2mik3ws9jppjcigysf05z.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E6%96%B0%E6%89%8B%E6%8C%87%E5%8D%97.png', 'book'],
  ['植物', 'https://patchwiki.biligame.com/images/xbgd/thumb/0/0d/c8hrn4j7vx7y7rzr2qyxvrl1phwpdef.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E6%A4%8D%E7%89%A9.png', 'leaf'],
  ['生物', 'https://patchwiki.biligame.com/images/xbgd/thumb/3/30/79mb2sstrgvod0sbqrbyy9w5pqadq1l.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E7%94%9F%E7%89%A9.png', 'fish'],
  ['食物', 'https://patchwiki.biligame.com/images/xbgd/thumb/7/7b/9eijnui8ggxau4ysky1xvzmmyw58tf1.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E9%A3%9F%E7%89%A9.png', 'bowl'],
  ['家具', 'https://patchwiki.biligame.com/images/xbgd/thumb/8/88/birxlice9puopcgl2h4x21skzznpac9.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E5%AE%B6%E5%85%B7.png', 'chair'],
  ['服饰', 'https://patchwiki.biligame.com/images/xbgd/thumb/a/a7/gzudss90jp1mxg5ihi73s20bad8689m.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E6%9C%8D%E9%A5%B0.png', 'shirt'],
  ['友邻', 'https://patchwiki.biligame.com/images/xbgd/thumb/e/e1/72f8bwmkp4lr7q8wtsb0021rehljmk4.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E5%8F%8B%E9%82%BB.png', 'users'],
  ['星球建设', 'https://patchwiki.biligame.com/images/xbgd/thumb/8/81/m6y5j0bqce1o6mj2qv7m8oymzvfwu1k.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E6%98%9F%E7%90%83%E5%BB%BA%E8%AE%BE.png', 'map'],
  ['星海旅行', 'https://patchwiki.biligame.com/images/xbgd/thumb/7/7f/nl2fkc6cntmvd7vljbm1pw3v04k782z.png/128px-%E9%A6%96%E9%A1%B5%E5%9B%BE%E6%A0%87-%E6%98%9F%E6%B5%B7%E6%97%85%E8%A1%8C.png', 'star'],
];
// 首页瓦片文案沿用 BWiki 首页图标名，跳转到 BWiki 实际存在的图鉴分类页
const HOME_QUICK_ROUTE = { 食物: '菜肴', 友邻: '友邻图鉴' };
const HERO_BG = 'https://patchwiki.biligame.com/images/xbgd/d/de/olrnhj09v94ohmirg62nusur2o8pizg.jpg';
const HOME_NEWS_TABS = ['最新', '公告', '视频'];

// 图鉴入口配图（复用 BWiki 首页手绘图标）
const WIKI_TITLE_IMG = Object.fromEntries(HOME_QUICK.map(([label, img]) => [label, img]));
WIKI_TITLE_IMG['菜肴'] = WIKI_TITLE_IMG['食物'];
WIKI_TITLE_IMG['友邻图鉴'] = WIKI_TITLE_IMG['友邻'];
function buildFullSearchIndex(config, shop) {
  const base = buildSearchIndex(config, shop);
  const wiki = WIKI_SEARCH_ENTRIES.map((it) => ({ ...it, image: WIKI_TITLE_IMG[it.title] || '' }));
  return [...wiki, ...base];
}

function homeWeekBar() {
  const now = new Date();
  const offset = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
  const names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  return names.map((name, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return `<div class="home-day ${d.toDateString() === now.toDateString() ? 'is-today' : ''}">${name}<b>${d.getDate()}</b></div>`;
  }).join('');
}

function homeNewsRows(rows) {
  if (!rows?.length) return '<div class="home-flat-empty">暂无数据</div>';
  return rows.slice(0, 9).map((n) => `
    <a class="home-news-row" href="${esc(n.href || '#notices')}" ${n.external ? 'target="_blank" rel="noopener noreferrer"' : ''}>
      <span class="home-news-tag" data-tag="${esc(n.tag)}">${esc(n.tag)}</span>
      <span class="home-news-title">${esc(n.title)}</span>
      <span class="home-news-date num">${esc(n.date)}</span>
    </a>`).join('');
}

function homeEventsHtml(events) {
  if (!events?.length) {
    return `<div class="home-flat-empty">${state.bwikiFailed ? 'BWiki 活动数据暂不可用，可点击右上角前往查看。' : '正在加载当期活动…'}</div>`;
  }
  return events.slice(0, 3).map((ev) => {
    // 剩余天数与 BWiki 口径一致（向下取整，至少 1 天）
    const days = ev.end ? Math.max(1, Math.floor((ev.end - Date.now()) / 86400000)) : null;
    const stateHtml = days == null ? ''
      : ev.end < Date.now() ? '<span class="home-event-state is-over">已结束</span>'
      : `<span class="home-event-state">剩余 ${days} 天</span>`;
    return `
    <a class="home-event" href="${esc(ev.href)}" target="_blank" rel="noopener noreferrer">
      <span class="home-event-band" style="${ev.color ? `background:${esc(ev.color)}` : ''}">
        ${ev.banner ? `<img src="${esc(ev.banner)}" alt="" loading="lazy">` : ''}
        ${ev.badge ? `<span class="home-event-badge">${esc(ev.badge)}</span>` : ''}
      </span>
      <span class="home-event-body">
        <span class="home-event-title">${esc(ev.title)}</span>
        ${ev.dates ? `<span class="home-event-dates">${esc(ev.dates)}</span>` : ''}
        ${stateHtml}
      </span>
    </a>`;
  }).join('');
}

function homeGuideRow(g) {
  const img = guideImage(g);
  const thumb = img.url
    ? `<span class="home-guide-thumb"><img src="${esc(img.url)}" alt="" loading="lazy"></span>`
    : `<span class="home-guide-thumb">${icon('book', 16)}</span>`;
  return `<a class="home-guide-row" href="#guide/${encodeURIComponent(g.id || '')}">
    ${thumb}
    <span class="home-guide-main">
      <span class="home-guide-title">${esc(g.title)}</span>
      <span class="home-guide-meta">${esc(g.category || '攻略')}</span>
    </span>
    ${icon('chevronRight', 14)}
  </a>`;
}

// 首页 hero：BWiki 大背景图 + 渐变遮罩 + 右侧「本期焦点」木框嵌套小图轮换
function homeHeroHtml(events) {
  const slides = (events || []).filter((ev) => ev.banner).slice(0, 5);
  return `
  <section class="home-hero">
    <div class="home-hero-bg"><img src="${HERO_BG}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>
    <div class="home-hero-shade"></div>
    <div class="home-hero-inner">
      <div class="home-hero-text">
        <span class="home-hero-kicker">布谷工具箱 · BoogoToolbox</span>
        <strong class="home-hero-title">居谷地，见繁星</strong>
        <span class="home-hero-sub">玩家自制工具 · 数据来自星光小站与 BWiki · 非游戏官方</span>
        <div class="home-hero-actions">
          <a class="btn btn-primary" href="#shop">进入星谷交易</a>
          <a class="btn home-hero-ghost" href="#wiki">浏览 WIKI</a>
        </div>
      </div>
      ${videoEnabled() && slides.length ? `
      <div class="home-hero-car">
        <span class="home-hero-car-tab">本期焦点</span>
        <div class="home-hero-frame">
          <div class="home-hero-stitch">
            <div class="home-hero-slides" data-hero-slides>
              ${slides.map((ev, i) => `<a class="home-hero-slide${i === 0 ? ' is-on' : ''}" href="${esc(ev.href)}" target="_blank" rel="noopener noreferrer" title="${esc(ev.title)}">
                <img src="${esc(ev.banner)}" alt="${esc(ev.title)}" loading="lazy" referrerpolicy="no-referrer">
                <span class="home-hero-slide-title">${esc(ev.title)}</span>
              </a>`).join('')}
            </div>
          </div>
        </div>
        <div class="home-hero-dots" data-hero-dots>${slides.map((_, i) => `<button class="home-hero-dot${i === 0 ? ' is-on' : ''}" type="button" data-hero-dot="${i}" aria-label="切换到第 ${i + 1} 张"></button>`).join('')}</div>
      </div>` : ''}
    </div>
  </section>`;
}

let heroTimer = null;
function mountHeroCarousel() {
  clearInterval(heroTimer);
  heroTimer = null;
  const slidesEl = document.querySelector('[data-hero-slides]');
  if (!slidesEl) return;
  const slides = [...slidesEl.children];
  if (slides.length < 2) return;
  const apply = () => {
    if (!slidesEl.isConnected) { clearInterval(heroTimer); heroTimer = null; return; }
    const idx = state.heroIdx % slides.length;
    slides.forEach((el, i) => el.classList.toggle('is-on', i === idx));
    document.querySelectorAll('[data-hero-dot]').forEach((d, i) => d.classList.toggle('is-on', i === idx));
  };
  state.heroIdx = state.heroIdx % slides.length;
  apply();
  heroTimer = setInterval(() => {
    state.heroIdx = (state.heroIdx + 1) % slides.length;
    apply();
  }, 4200);
}

// 快捷瓦片贴近动效：鼠标进入瓦片区后按距离平滑放大图标，并叠加贴合图标形状的 drop-shadow（无断层）
function mountHomeFx() {
  const wrap = document.querySelector('.home-quick');
  if (!wrap || wrap.dataset.fxBound) return;
  wrap.dataset.fxBound = '1';
  let raf = 0;
  const paint = (cx, cy) => {
    wrap.querySelectorAll('.home-tile-ico').forEach((el) => {
      const r = el.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2);
      const dy = cy - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy);
      const t = Math.max(0, 1 - dist / 120);
      el.style.setProperty('--lift', (t * t * (3 - 2 * t)).toFixed(3));
    });
  };
  wrap.addEventListener('pointermove', (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; paint(e.clientX, e.clientY); });
  });
  wrap.addEventListener('pointerleave', () => {
    wrap.querySelectorAll('.home-tile-ico').forEach((el) => el.style.setProperty('--lift', '0'));
  });
}

// 悬浮窗窄幅：搜索框移入导航容器内（导航轨道正下方，随导航栏高度实时跟随），避免被多行导航遮挡
function relocateSearch() {
  const wrap = document.getElementById('search-wrap');
  const nav = document.getElementById('nav');
  const headerInner = document.querySelector('.topbar-inner');
  if (!wrap || !nav || !headerInner) return;
  const floating = document.documentElement.dataset.mode === 'floating';
  const inNav = wrap.parentElement === nav;
  if (floating && !inNav) {
    const track = nav.querySelector('.topnav-track');
    if (track) nav.insertBefore(wrap, track.nextSibling);
  } else if (!floating && inNav) {
    headerInner.insertBefore(wrap, document.getElementById('theme-btn'));
  }
}

function renderHome() {
  const bw = state.bwiki;
  const tab = HOME_NEWS_TABS.includes(state.homeNewsTab) ? state.homeNewsTab : '最新';
  const activeRows = bw ? (tab === '公告' ? bw.announce : tab === '视频' ? bw.video : bw.news) : null;
  const fallbackNews = (state.shop?.announcements || []).slice(0, 9).map((a) => ({
    tag: '公告', title: a.title, date: formatTime(a.publishAt).slice(5, 10), href: '#notices', external: false,
  }));
  const newsRows = bw ? activeRows : fallbackNews;
  const guides = (state.config.guides || []);
  const featured = guides.filter((g) => g.featured);
  const guideRows = (featured.length ? featured : guides).slice(0, 5);
  const hot = (state.shop?.hot?.searched || []).slice(0, 8);
  // 站点公告与外部站点已从导航移入首页集中展示
  const noticeRows = (bw?.announce?.length ? bw.announce : (state.shop?.announcements || []).map((a) => ({
    tag: '公告', title: a.title, date: formatTime(a.publishAt).slice(5, 10), href: '#notices', external: false,
  }))).slice(0, 5);
  const extLinks = [...(state.config.links || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  return `
    <div class="home-wrap">
      ${homeHeroHtml(bw?.events)}
      <div class="home-quick">${HOME_QUICK.map(([label, img, ic]) => `
        <a class="home-tile" href="#wiki/page/${encodeURIComponent(HOME_QUICK_ROUTE[label] || label)}" title="${esc(label)}">
          <span class="home-tile-ico">${icon(ic, 26)}${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>
          <span class="home-tile-label">${esc(label)}</span>
        </a>`).join('')}</div>
      ${videoEnabled() ? '<div class="home-video-strip" id="home-video-strip"></div>' : ''}
      <div class="home-grid">
        <div class="home-main">
          <section class="home-panel">
            <div class="home-panel-head">
              <h2>当期动态</h2><span class="home-panel-note">NOW · CALENDAR</span>
              <button class="home-refresh" type="button" data-bwiki-refresh title="拉取最新 BWiki 数据">${icon('refresh', 14)}</button>
              <a class="home-panel-more" href="https://wiki.biligame.com/xbgd/%E6%B4%BB%E5%8A%A8%E4%B8%80%E8%A7%88" target="_blank" rel="noopener noreferrer">全部活动 ${icon('external', 13)}</a>
            </div>
            <div class="home-week">${homeWeekBar()}</div>
            <div class="home-events">${homeEventsHtml(bw?.events)}</div>
          </section>
          <section class="home-panel">
            <div class="home-panel-head"><h2>近期热搜</h2><span class="home-panel-note">星光小站</span></div>
            <div class="chips">${hot.length ? hot.map((h) => `<button class="chip" type="button" data-search-term="${esc(h.keyword)}">${esc(h.keyword)} <span class="num muted">${h.count}</span></button>`).join('') : '<span class="muted">暂无热词数据</span>'}</div>
          </section>
        </div>
        <aside class="home-aside">
          <section class="home-panel">
            <div class="home-panel-head">
              <h2>公告资讯</h2>
              <span class="home-news-tabs">${HOME_NEWS_TABS.map((t) => `
                <button class="home-news-tab ${tab === t ? 'is-active' : ''}" type="button" data-home-news-tab="${esc(t)}">${esc(t)}</button>`).join('')}</span>
            </div>
            <div class="home-news">${newsRows?.length ? homeNewsRows(newsRows) : '<div class="home-flat-empty">暂无公告数据</div>'}</div>
            <div class="home-panel-foot">数据来自 <a href="https://wiki.biligame.com/xbgd/%E9%A6%96%E9%A1%B5" target="_blank" rel="noopener noreferrer">BWIKI</a>${bw ? '' : state.bwikiFailed ? '（离线，展示本地公告）' : '（加载中）'}</div>
          </section>
          <section class="home-panel">
            <div class="home-panel-head">
              <h2>攻略精选</h2>
              <a class="home-panel-more" href="#guides">全部文章 ${icon('arrowRight', 13)}</a>
            </div>
            <div class="home-guides">${guideRows.length ? guideRows.map(homeGuideRow).join('') : '<div class="home-flat-empty">暂无攻略</div>'}</div>
          </section>
        </aside>
      </div>
      <div class="home-extra-grid">
        <section class="home-panel">
          <div class="home-panel-head">
            <h2>站点公告</h2><span class="home-panel-note">ANNOUNCEMENTS</span>
            <a class="home-panel-more" href="#notices">全部公告 ${icon('arrowRight', 13)}</a>
          </div>
          <div class="home-news">${homeNewsRows(noticeRows)}</div>
        </section>
        <section class="home-panel">
          <div class="home-panel-head">
            <h2>外部站点</h2><span class="home-panel-note">EXTERNAL LINKS</span>
            <a class="home-panel-more" href="#links">全部站点 ${icon('arrowRight', 13)}</a>
          </div>
          <div class="home-link-grid">${extLinks.length ? extLinks.map((l) => `
            <a class="home-link-card" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer" title="${esc(l.description || l.title)}">
              <span class="home-link-title">${esc(l.title)}</span>
              <span class="home-link-domain">${esc(domainOf(l.url))}</span>
              ${icon('external', 13)}
            </a>`).join('') : '<div class="home-flat-empty">暂无外部站点</div>'}</div>
        </section>
      </div>
    </div>`;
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

// 网格呈现：多列卡片，图标为主
function typeCardHtml(g) {
  const active = g.name === state.selectedGroup;
  return `<button class="type-row type-card ${active ? 'is-active' : ''}" type="button" data-group="${esc(g.name)}" title="${esc(g.name)}">
    <div class="item-thumb">${g.iconUrl ? `<img src="${esc(g.iconUrl)}" alt="" loading="lazy">` : icon('tag', 18)}</div>
    <div class="type-row-name">${esc(g.name)}</div>
    <span class="type-row-count num">${g.codeList.length} 码</span>
  </button>`;
}

// 商店主页：与卡堆、展开视图共用同一张卡片；隐藏星空码，提示点击查看
function shopCardHtml(g) {
  const total = g.codeList.length;
  return `<div class="deck-card shop-star-card is-home" role="button" tabindex="0" data-group="${esc(g.name)}" title="${esc(g.name)} · 点击查看星空码卡片">
    ${starCardInner(g, null, 0, total, true)}
  </div>`;
}

// 商店物品图片：优先目录图，缺失时回退到 BWiki 图鉴同名图片（文件:<名称>.png 缩略图）
const shopWikiImg = new Map();
const shopIconTried = new Set();
let shopIconSeq = 0;
async function ensureShopIcons(groups) {
  const missing = groups.filter((g) => !g.iconUrl && !shopWikiImg.has(g.name) && !shopIconTried.has(g.name)).map((g) => g.name);
  if (!missing.length) return;
  missing.forEach((n) => shopIconTried.add(n));
  const seq = ++shopIconSeq;
  // 当前可见卡片优先补齐，其余按 4 批并发，避免种子等物品长时间只有占位图标
  const visible = new Set(groups.slice(0, state.groupLimit).map((g) => g.name));
  missing.sort((a, b) => Number(visible.has(b)) - Number(visible.has(a)));
  const chunks = [];
  for (let i = 0; i < missing.length; i += 40) chunks.push(missing.slice(i, i + 40));
  for (let i = 0; i < chunks.length; i += 4) {
    const maps = await Promise.all(chunks.slice(i, i + 4).map((c) => fetchWikiFileImages(c).catch(() => new Map())));
    if (seq !== shopIconSeq) return;
    for (const map of maps) for (const [name, url] of map) shopWikiImg.set(name, url);
    if (state.section === 'shop' && state.tradeTab === 'gelian') paintShopBrowser();
  }
}
function shopIconUrl(g) {
  return g.iconUrl || shopWikiImg.get(g.name) || '';
}

// 搜索结果行：名称在左，右侧为物品图片 + 碎钱（目录价），点击弹卡堆
function shopResultRow(g) {
  const img = shopIconUrl(g);
  const price = g.catalogPrice != null && g.catalogPrice !== '' ? String(g.catalogPrice) : '';
  return `<button class="shop-result-row" type="button" data-group="${esc(g.name)}" title="${esc(g.name)}">
    <span class="srr-main">
      <b class="srr-name">${esc(g.name)}</b>
      <i class="srr-sub">${esc(g.category)}${g.live ? ' · 在线' : ''} · <span class="num">${g.codeList.length}</span> 码</i>
    </span>
    <span class="srr-side">
      <span class="srr-thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : icon('tag', 18)}</span>
      ${price ? `<span class="srr-price num">${icon('coin', 13)}${price}</span>` : '<span class="srr-price srr-price-none num">暂无碎钱</span>'}
    </span>
    ${icon('chevronRight', 14)}
  </button>`;
}
function shopGroupEl(g) {
  return state.itemQuery.trim() ? shopResultRow(g) : shopCardHtml(g);
}
function shopGridClass() {
  return state.itemQuery.trim() ? 'shop-grid shop-grid-results' : 'shop-grid';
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

// ---- 星空码收藏卡弹层：卡堆叠放 + 左右滑动切卡 ----
function deckCards(g) {
  const q = state.itemQuery.trim().toLowerCase();
  const isCode = /^[a-z0-9]{8}$/.test(q);
  const list = [...g.codeList];
  if (isCode) list.sort((a, b) => (a.code.toLowerCase() === q ? -1 : 0) - (b.code.toLowerCase() === q ? -1 : 0));
  return list;
}

// 统一卡片内容：主页在原星空码位显示数量；打开/展开后该位显示真实星空码，数量移到顶部
function starCardInner(g, c, i, total, home = false) {
  const img = shopIconUrl(g);
  const rightTop = home
    ? `<span class="deck-count">${g.live ? '在线' : '点击打开'}</span>`
    : (c.live ? '<span class="tag tag-primary">在线</span>' : `<span class="deck-count">在售 ${c.count} 次</span>`);
  return `<div class="deck-card-top"><span class="deck-no">${home ? esc(g.category) : `<span class="num">${total}</span> 个星空码`}</span>${rightTop}</div>
    <div class="deck-card-item"><span class="deck-img-wrap">${img ? `<img src="${esc(img)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : icon('tag', 22)}</span><span class="deck-item-name">${esc(g.name)}</span></div>
    ${home
      ? `<div class="deck-code deck-code-count"><b class="num">${total}</b><span>个星空码</span></div>`
      : `<div class="deck-code">${esc(c.code)}</div>`}
    <div class="deck-author">${home ? `${g.offers || 0} 条在售记录` : `来源：${esc(c.author)}`}</div>
    ${home
      ? `<button class="btn btn-primary deck-copy deck-open-btn" type="button">${icon('star', 14)}点击查看星空码卡片</button>`
      : `<button class="btn btn-primary deck-copy" type="button" data-deck-copy="${esc(c.code)}">${icon('copy', 14)}复制星空码</button>`}
    <span class="deck-star" aria-hidden="true">${icon('star', 14)}</span>`;
}

function deckCardEl(g, c, i, total) {
  const el = document.createElement('div');
  el.className = 'deck-card';
  el.dataset.idx = String(i);
  el.innerHTML = starCardInner(g, c, i, total, false);
  return el;
}

let deckMask = null;

// 关闭动画：底层卡收回卡堆 → 顶卡旋转飞回主页卡片原位 → 遮罩淡出（与打开动画严格互逆）
function closeCodeDeck(immediate = false) {
  if (!deckMask) return;
  const el = deckMask;
  const d = state.deck;
  const originEl = d?.originEl;
  deckMask = null;
  state.deck = null;
  document.removeEventListener('keydown', deckKeydown, true);
  const finish = () => { originEl?.classList.remove('is-picked'); el.remove(); };
  if (immediate) { originEl?.classList.remove('is-picked'); el.remove(); return; }

  const stage = el.querySelector('[data-deck-stage]');
  const grid = el.querySelector('[data-deck-all-grid]');
  const from = originEl?.isConnected ? originEl.getBoundingClientRect() : null;
  const pos = d?.pos || 0;
  const top = stage?.querySelector(`.deck-card[data-idx="${pos}"]`);
  const under = [1, 2].map((rel) => stage?.querySelector(`.deck-card[data-idx="${pos + rel}"]`)).filter(Boolean);

  if (!stage || !top || !from?.width) {
    el.classList.add('is-closing');
    setTimeout(finish, motionDuration(180) + 40);
    return;
  }

  el.classList.add('is-deal-close');

  const runReverse = () => {
    if (!el.isConnected) return;
    if (grid) grid.hidden = true;
    stage.hidden = false;
    const to = top.getBoundingClientRect();
    if (!to.width) { el.classList.add('is-closing'); setTimeout(finish, 200); return; }
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const scale = Math.max(0.96, Math.min(1.04, from.width / to.width));
    const rot = dx < 0 ? -9 : 9;
    top.style.setProperty('--deal-x', `${Math.round(dx)}px`);
    top.style.setProperty('--deal-y', `${Math.round(dy)}px`);
    top.style.setProperty('--deal-scale', scale.toFixed(3));
    top.style.setProperty('--deal-rot', `${rot}deg`);
    under.forEach((c, k) => {
      c.style.setProperty('--back-delay', `${k * 55}ms`);
      c.classList.add('is-deal-back');
    });
    void top.offsetWidth;
    requestAnimationFrame(() => {
      if (!el.isConnected) return;
      top.classList.add('is-deal-home');
      el.classList.add('is-closing');
    });
    setTimeout(finish, 440);
  };

  // 展开视图关闭时先把网格卡片快速非线性收拢，再反向发牌（保持容器宽度避免跳动）
  if (d?.all && grid && !grid.hidden) {
    el.classList.add('is-deal-close-wide');
    const cards = [...grid.querySelectorAll('.deck-card')];
    const stagger = Math.min(6, 130 / Math.max(1, cards.length));
    cards.forEach((c, i) => {
      c.style.setProperty('--gather-delay', `${Math.round(i * stagger)}ms`);
      c.classList.add('is-gather-all');
    });
    setTimeout(runReverse, 170);
  } else {
    runReverse();
  }
}

function deckKeydown(e) {
  if (!deckMask) return;
  if (e.key === 'Escape') { e.preventDefault(); closeCodeDeck(); }
  else if (e.key === 'ArrowLeft') deckPrev();
  else if (e.key === 'ArrowRight') deckNext();
}

// 按索引惰性创建卡片元素（持久 DOM：翻卡动画不重建节点）
function deckEl(i) {
  const d = state.deck;
  const stage = deckMask?.querySelector('[data-deck-stage]');
  if (!d || !stage || i < 0 || i >= d.cards.length) return null;
  let el = stage.querySelector(`.deck-card[data-idx="${i}"]`);
  if (!el) {
    el = deckCardEl(d.g, d.cards[i], i, d.cards.length);
    el.classList.add('is-fresh');
    stage.appendChild(el);
  }
  return el;
}

function deckApply() {
  const d = state.deck;
  const stage = deckMask?.querySelector('[data-deck-stage]');
  if (!d || !stage) return;
  const total = d.cards.length;
  if (!total && !stage.querySelector('.deck-empty')) {
    stage.innerHTML = '<div class="deck-empty">该物品暂无公开星空码</div>';
  }
  // 先确保 pos..pos+2 的卡片存在，再统一应用 depth/hidden 状态（首次打开也能正确显形）
  for (let rel = 0; rel <= 2 && d.pos + rel < total; rel += 1) deckEl(d.pos + rel);
  stage.querySelectorAll('.deck-card').forEach((el) => {
    const rel = Number(el.dataset.idx) - d.pos;
    if (rel < 0 || rel > 2) {
      // 飞出动画期间保留节点，动画结束后再隐藏
      if (!el.classList.contains('is-out-left')) el.classList.add('is-hidden');
      return;
    }
    el.classList.remove('deck-depth-0', 'deck-depth-1', 'deck-depth-2');
    el.classList.add(`deck-depth-${rel}`);
    el.classList.remove('is-hidden');
    if (el.classList.contains('is-fresh')) {
      const fresh = el;
      requestAnimationFrame(() => requestAnimationFrame(() => fresh.classList.remove('is-fresh')));
    }
  });
  const posEl = deckMask.querySelector('[data-deck-pos]');
  if (posEl) posEl.textContent = `${total ? d.pos + 1 : 0} / ${total}`;
}

function deckBounce(dir, msg) {
  const top = deckMask?.querySelector('.deck-card.deck-depth-0:not(.is-hidden)');
  if (top) {
    const cls = dir === 'left' ? 'deck-bounce-left' : 'deck-bounce-right';
    top.classList.remove('deck-bounce-left', 'deck-bounce-right');
    void top.offsetWidth;
    top.classList.add(cls);
    setTimeout(() => top.classList.remove(cls), 420);
  }
  toast(msg);
}

function deckNext() {
  const d = state.deck;
  if (!d || d.animating) return;
  if (d.all) {
    if (d.pos < d.cards.length - 1) d.pos += 1;
    deckMask?.querySelector(`[data-deck-goto="${d.pos}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  if (d.pos >= d.cards.length - 1) { deckBounce('left', '已是最早的星空码'); return; }
  d.animating = true;
  const stage = deckMask?.querySelector('[data-deck-stage]');
  const top = stage?.querySelector(`.deck-card[data-idx="${d.pos}"]`);
  if (top) { top.classList.remove('is-dragging'); top.style.transform = ''; top.classList.add('is-out-left'); }
  d.pos += 1;
  deckApply();
  // 顶卡由 depth-1 平滑过渡到 depth-0（持久 DOM transition），无整层重建、无二次弹起
  window.setTimeout(() => {
    d.animating = false;
    if (state.deck !== d) return;
    const flying = stage?.querySelector('.deck-card.is-out-left');
    if (flying) { flying.classList.remove('is-out-left'); flying.classList.add('is-hidden'); }
  }, 320);
}

function deckPrev() {
  const d = state.deck;
  if (!d || d.animating) return;
  if (d.all) {
    if (d.pos > 0) d.pos -= 1;
    deckMask?.querySelector(`[data-deck-goto="${d.pos}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  if (d.pos <= 0) { deckBounce('right', '已是最新的星空码'); return; }
  d.animating = true;
  const newTop = deckEl(d.pos - 1);
  d.pos -= 1;
  deckApply();
  if (newTop) {
    newTop.classList.remove('is-fresh');
    newTop.classList.add('is-in-left');
    setTimeout(() => newTop.classList.remove('is-in-left'), 320);
  }
  window.setTimeout(() => { d.animating = false; }, 320);
}

// 从主页收藏卡点击进入：最新卡旋转推移到中间，其余卡从最新卡底部依次推出，成为一叠
function dealCardsFromOrigin(originEl) {
  const d = state.deck;
  const stage = deckMask?.querySelector('[data-deck-stage]');
  if (!d || !stage || !originEl) return;
  const from = originEl.getBoundingClientRect();
  const top = stage.querySelector('.deck-card[data-idx="0"]');
  if (!top || !from.width) return;
  const to = top.getBoundingClientRect();
  if (!to.width) return;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  // 主页 / 卡堆 / 展开三处卡片尺寸一致，位移即可对齐，无需大幅缩放
  const scale = Math.max(0.96, Math.min(1.04, from.width / to.width));
  const rot = dx < 0 ? -9 : 9;
  originEl.classList.add('is-picked');
  top.style.setProperty('--deal-x', `${Math.round(dx)}px`);
  top.style.setProperty('--deal-y', `${Math.round(dy)}px`);
  top.style.setProperty('--deal-scale', scale.toFixed(3));
  top.style.setProperty('--deal-rot', `${rot}deg`);
  top.classList.add('is-deal-origin');
  const under = [1, 2].map((rel) => stage.querySelector(`.deck-card[data-idx="${rel}"]`)).filter(Boolean);
  under.forEach((el) => el.classList.add('is-deal-under'));
  void top.offsetWidth;
  requestAnimationFrame(() => {
    if (state.deck !== d) return;
    top.classList.remove('is-deal-origin');
    top.classList.add('is-deal-fly');
    under.forEach((el, k) => {
      setTimeout(() => {
        if (state.deck !== d) return;
        el.classList.remove('is-deal-under');
        el.classList.add('is-deal-squeeze');
        setTimeout(() => el.classList.remove('is-deal-squeeze'), 340);
      }, 110 + k * 75);
    });
    setTimeout(() => top.classList.remove('is-deal-fly'), 420);
  });
}

// 展开全部卡片：每张卡在自身网格位快速非线性弹出，逐张排列，互不重叠
function clearGridDeal(grid) {
  grid?.querySelectorAll('.deck-card').forEach((el) => {
    el.classList.remove('is-dealing-all');
    el.style.removeProperty('animation-delay');
    el.style.removeProperty('--deal-card-tilt');
  });
}

function toggleDeckAll() {
  const d = state.deck;
  if (!d || !deckMask) return;
  d.all = !d.all;
  const stage = deckMask.querySelector('[data-deck-stage]');
  const grid = deckMask.querySelector('[data-deck-all-grid]');
  const allBar = deckMask.querySelector('[data-deck-all-bar]');
  const foot = deckMask.querySelector('.deck-foot');
  if (!stage || !grid) return;
  if (d.all && !grid.childElementCount) {
    d.cards.forEach((c, i) => {
      const el = deckCardEl(d.g, c, i, d.cards.length);
      el.dataset.deckGoto = String(i);
      grid.appendChild(el);
    });
  }
  stage.hidden = d.all;
  grid.hidden = !d.all;
  if (foot) foot.hidden = d.all;
  const btn = allBar?.querySelector('[data-deck-all]');
  if (btn) btn.innerHTML = `${icon(d.all ? 'filter' : 'grid', 14)}${d.all ? '收起卡片视图' : `展开全部卡片 (${d.cards.length})`}`;
  if (d.all) {
    clearGridDeal(grid);
    deckMask.querySelector(`[data-deck-goto="${d.pos}"]`)?.scrollIntoView({ block: 'nearest' });
    dealGridCards(grid);
  } else {
    clearGridDeal(grid);
  }
}

function dealGridCards(grid) {
  const cards = [...grid.querySelectorAll('.deck-card')];
  if (!cards.length) return;
  // 总交错 ≤ 240ms，单卡 240ms 弹簧缓动：快速、非线性、错位不堆叠
  const stagger = Math.min(9, 240 / cards.length);
  cards.forEach((el, i) => {
    el.style.setProperty('--deal-card-tilt', `${i % 2 ? -2.5 : 2.5}deg`);
    el.style.animationDelay = `${Math.round(i * stagger)}ms`;
    el.classList.add('is-dealing-all');
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      el.classList.remove('is-dealing-all');
      el.style.removeProperty('animation-delay');
      el.style.removeProperty('--deal-card-tilt');
    };
    el.addEventListener('animationend', done, { once: true });
    setTimeout(done, 900 + Math.round(i * stagger));
  });
}

function openCodeDeck(g, originEl = null) {
  closeCodeDeck(true);
  const cards = deckCards(g);
  state.deck = { g, cards, pos: 0, all: false, originEl };
  const mask = document.createElement('div');
  mask.className = `code-deck-mask${originEl ? ' is-deal-open' : ''}`;
  mask.innerHTML = `<div class="code-deck" role="dialog" aria-modal="true" aria-label="${esc(g.name)} 星空码卡片">
      <header class="deck-head">
        <div class="deck-head-info"><span class="tag tag-primary">${esc(g.category)}</span><strong class="deck-head-name">${esc(g.name)}</strong><span class="deck-head-count">${cards.length} 个星空码</span></div>
        <button class="deck-close" type="button" data-deck-close aria-label="返回">${icon('arrowLeft', 16)}<span>返回</span></button>
      </header>
      <div class="deck-stage" data-deck-stage></div>
      <div class="deck-all" data-deck-all-grid hidden></div>
      <div class="deck-all-bar" data-deck-all-bar><button class="btn btn-sm deck-all-btn" type="button" data-deck-all>${icon('grid', 14)}展开全部卡片 (${cards.length})</button></div>
      <footer class="deck-foot">
        <button class="deck-nav" type="button" data-deck-prev aria-label="上一张">${icon('arrowLeft', 16)}</button>
        <span class="deck-pos" data-deck-pos></span>
        <button class="deck-nav" type="button" data-deck-next aria-label="下一张">${icon('arrowRight', 16)}</button>
      </footer>
    </div>`;
  document.body.appendChild(mask);
  deckMask = mask;
  deckApply();
  if (originEl) dealCardsFromOrigin(originEl);

  mask.addEventListener('click', (e) => {
    const cp = e.target.closest('[data-deck-copy]');
    if (cp) { copyText(cp.dataset.deckCopy).then(() => toast('已复制星空码', 'ok')); return; }
    if (e.target.closest('[data-deck-close]')) { closeCodeDeck(); return; }
    if (e.target.closest('[data-deck-all]')) { toggleDeckAll(); return; }
    const gotoEl = e.target.closest('[data-deck-goto]');
    if (gotoEl) {
      const d = state.deck;
      if (d) { d.pos = Math.max(0, Math.min(Number(gotoEl.dataset.deckGoto), d.cards.length - 1)); toggleDeckAll(); deckApply(); }
      return;
    }
    if (e.target.closest('[data-deck-prev]')) { deckPrev(); return; }
    if (e.target.closest('[data-deck-next]')) { deckNext(); return; }
    if (e.target === mask) closeCodeDeck();
  });

  // 顶部卡片左右拖动：跟随位移 + 轻微倾斜缩放，松手按阈值切换或回弹
  const stage = mask.querySelector('[data-deck-stage]');
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-deck-copy],[data-deck-close],button')) return;
    if (!state.deck || !state.deck.cards.length) return;
    const top = stage.querySelector('.deck-card.deck-depth-0:not(.is-hidden)');
    if (!top) return;
    drag = { id: e.pointerId, x0: e.clientX, dx: 0, top };
    top.classList.add('is-dragging');
    try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    let dx = e.clientX - drag.x0;
    const d = state.deck;
    if (d) {
      if (d.pos <= 0 && dx > 0) dx *= 0.3;
      if (d.pos >= d.cards.length - 1 && dx < 0) dx *= 0.3;
    }
    drag.dx = dx;
    drag.top.style.transform = `translateX(${dx}px) rotate(${dx * 0.06}deg) scale(${1 - Math.min(Math.abs(dx) / 1600, 0.05)})`;
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { dx, top } = drag;
    drag = null;
    if (!top) return;
    top.classList.remove('is-dragging');
    top.style.transform = '';
    const d = state.deck;
    if (!d) return;
    const threshold = Math.max(56, stage.clientWidth * 0.22);
    if (dx < -threshold) deckNext();
    else if (dx > threshold) deckPrev();
    else if (Math.abs(dx) > 6) {
      top.style.transition = 'transform var(--motion-base) var(--ease-spring)';
      requestAnimationFrame(() => { top.style.transform = ''; });
      setTimeout(() => { top.style.transition = ''; }, 400);
    }
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  document.addEventListener('keydown', deckKeydown, true);
}

function fabFilterHtml() {
  return `<button class="fab-filter" type="button" data-filter-toggle title="筛选与显示设置">${icon('sliders', 18)}筛选</button>
    <div class="filter-pop" id="filter-pop" ${state.filterOpen ? '' : 'hidden'}>
      <h3 class="filter-pop-title">星空码显示设置</h3>
      <div class="field"><label>卡片弹层默认显示数量</label>
        <div class="filter-options">${[8, 12, 20, 40, 60].map((n) => `<button class="filter-opt ${state.codeLimit === n ? 'is-active' : ''}" type="button" data-code-limit="${n}">${n}</button>`).join('')}</div>
        <input class="input" id="custom-code-limit" type="number" min="1" max="200" value="${state.codeLimit}" placeholder="自定义数量（1-200）" aria-label="自定义默认显示数量">
      </div>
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
  const { groups } = buildGroups();
  const shownGroups = groups.slice(0, state.groupLimit);
  const meta = document.getElementById('shop-bar-meta');
  if (meta) meta.textContent = `${groups.length} 种 · 点击查看星空码卡片`;
  const list = document.getElementById('shop-grid');
  if (list) {
    list.className = shopGridClass();
    list.innerHTML = shownGroups.map(shopGroupEl).join('') || '<div class="search-empty">没有匹配的物品类型</div>';
    list.querySelectorAll('img[src]').forEach((el) => { try { window.ImgWhite?.enhance(el); } catch { /* ignore */ } });
  }
  const more = document.getElementById('shop-more');
  if (more) more.innerHTML = groups.length > shownGroups.length
    ? `<button class="btn btn-sm" type="button" data-more-groups>加载更多类型（剩余 <span class="num">${groups.length - shownGroups.length}</span>）</button>` : '';
  ensureShopIcons(groups);
}

// ===== 星谷交易（接入星光小站）：今日菜价 / 格连商店 / 寄售物品 / 求购物品 =====
const TRADE_TABS = [
  ['vegetable', '今日菜价', 'leaf'],
  ['gelian', '格连商店', 'store'],
  ['consignment', '寄售物品', 'upload'],
  ['wanted', '求购物品', 'download'],
];

function tradeSkeleton(label) {
  return `<div class="trade-state"><span class="wk-spinner"></span>正在加载${esc(label)}…</div>`;
}

function tradeErrorHtml(err) {
  return `<div class="trade-state is-error">${icon('info', 18)}<span>${esc(err?.message || '加载失败')}</span>
    <button class="btn btn-sm" type="button" data-trade-retry>${icon('refresh', 14)}重试</button></div>`;
}

function tradeSourceBar(label, url) {
  return `<div class="notice-bar">${icon('info', 16)}<span>数据来自 <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary-ink)">星光小站 · ${esc(label)}${icon('external', 12)}</a></span></div>`;
}

function renderTrade() {
  const tab = TRADE_TABS.some(([id]) => id === state.tradeTab) ? state.tradeTab : 'gelian';
  state.tradeTab = tab;
  const current = TRADE_TABS.find(([id]) => id === tab);
  return `<div class="shop-view">
    <div class="page-head"><h1 class="page-title">星谷交易</h1><p class="page-sub">接入星光小站：菜价、格连商店、寄售与求购</p></div>
    <div class="chips chip-seg trade-tabs section">${TRADE_TABS.map(([id, label, ic]) => `
      <button class="chip ${tab === id ? 'is-active' : ''}" type="button" data-trade-tab="${id}">${icon(ic, 15)}${esc(label)}</button>`).join('')}</div>
    <div id="trade-panel">${tab === 'gelian' ? renderShopBrowser() : tradeSkeleton(current[1])}</div>
  </div>`;
}

function renderShopBrowser() {
  const cfg = state.config.sections?.shop || {};
  const src = state.config.shopSource || {};
  const shop = state.shop || { items: [], facets: {}, hot: {}, rankings: [], announcements: [] };
  const categories = ['全部', ...((shop.facets?.categories || []).map((c) => c.value))];
  if (!categories.includes(state.category)) state.category = '全部';
  const hot = cfg.showHot !== false ? (shop.hot?.searched || []).slice(0, 8) : [];
  const { groups } = buildGroups();
  const shownGroups = groups.slice(0, state.groupLimit);
  const codeCount = new Set((shop.items || []).map((i) => i.starCode).filter(Boolean)).size;
  const liveReady = Boolean(window.desktopBridge?.liveShopSearch);
  return `
    ${shop.error ? `<div class="notice-bar section" style="margin-bottom:16px">${icon('info', 16)}<span>${esc(shop.error)}</span></div>` : ''}
    <div class="shop-summary section">
      <span><b class="num">${groups.length}</b>物品类型${shop.siteTotal && shop.siteTotal > shop.items.length ? ` / 站点累计 <span class="num">${shop.siteTotal}</span> 条` : ''}</span>
      <span><b class="num">${codeCount}</b>收录星空码</span>
      <span>快照更新 <span class="num">${esc(formatTime(shop.fetchedAt))}</span></span>
    </div>
    ${hot.length ? `<div class="chips shop-hot section">${hot.map((h) => `<button class="chip" type="button" data-shop-term="${esc(h.keyword)}">${esc(h.keyword)} <span class="num muted">${h.count}</span></button>`).join('')}</div>` : ''}
    <div class="row section" style="justify-content:space-between">
      <div class="chips chip-seg">${categories.map((c) => `<button class="chip ${state.category === c ? 'is-active' : ''}" type="button" data-shop-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="search-box" style="width:240px;height:34px">${icon('filter', 15)}<input id="shop-filter" type="search" value="${esc(state.itemQuery)}" placeholder="筛选物品 / 星空码" aria-label="筛选商店条目" style="font-size:12px"></div>
    </div>
    <div class="shop-grid-wrap">
      <div class="shop-bar"><span class="shop-bar-title">格连商店</span><span class="shop-bar-meta num" id="shop-bar-meta">${groups.length} 种 · 点击查看星空码卡片</span>
        ${(window.desktopBridge || window.XbgdAndroid) ? `<button class="btn btn-primary btn-sm" type="button" data-publish-open>${icon('upload', 14)}发布商品</button>` : ''}
      </div>
      <div class="${shopGridClass()}" id="shop-grid">${shownGroups.map(shopGroupEl).join('') || '<div class="search-empty">没有匹配的物品类型</div>'}</div>
      <div class="type-more" id="shop-more">${groups.length > shownGroups.length ? `<button class="btn btn-sm" type="button" data-more-groups>加载更多类型（剩余 <span class="num">${groups.length - shownGroups.length}</span>）</button>` : ''}</div>
    </div>
    ${liveReady ? '<p class="field-hint section" style="margin-top:8px">电脑端已启用在线检索：输入物品名或 8 位星空码将实时向星光小站查询快照之外的条目。</p>' : ''}
    ${tradeSourceBar('格连商店', 'https://xbgd.sanha2333.cn/trade/shop')}
    ${fabFilterHtml()}
  </div>`;
}

function tradeMetaRow({ author, authorLabel = '', code, time, extra = '' }) {
  return `<div class="tc-meta">
    ${author !== undefined ? `<span class="tc-author">${authorLabel ? esc(authorLabel) + ' ' : ''}${esc(author || '匿名玩家')}</span>` : ''}
    ${code ? `<button class="code-chip" type="button" data-copy="${esc(code)}" title="复制星空码"><span class="code-value">${esc(code)}</span>${icon('copy', 12)}</button>` : ''}
    ${time ? `<time class="num">${esc(time)}</time>` : ''}
    ${extra}
  </div>`;
}

// 今日菜价：对齐星光小站原站的信息结构——按作物分列、每列标注最高价与条数、支持价格排序、刷新倒计时
function parseTicket(t) {
  const raw = String(t.crops_data || '');
  return {
    crop: raw.split(':')[0] || t.related_name || '',
    price: Number(raw.includes(':') ? raw.split(':').slice(1).join(':') : (t.related_value ?? 0)) || 0,
    author: t.author_name || '匿名玩家',
    code: t.star_code || '',
    time: t.published_at || '',
    likes: Number(t.likes) || 0,
  };
}

// 原站菜价每日 0 点与 12 点刷新
function vegCountdownText() {
  const now = new Date();
  const candidates = [0, 12].map((h) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h)).filter((d) => d > now);
  if (!candidates.length) candidates.push(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const ms = candidates[0] - now;
  const m = Math.max(1, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} 时 ${m % 60} 分后刷新` : `${m} 分后刷新`;
}

function vegRow(r) {
  return `<div class="veg-row">
    <div class="veg-row-main">
      <span class="veg-author" title="${esc(r.author)}">${esc(r.author)}</span>
      ${r.code ? `<button class="code-chip" type="button" data-copy="${esc(r.code)}" title="复制星空码"><span class="code-value">${esc(r.code)}</span>${icon('copy', 12)}</button>` : '<span class="veg-author muted">未公开星空码</span>'}
    </div>
    <div class="veg-row-side">
      <span class="veg-price num"><b>${r.price}</b><i>金币</i></span>
      <span class="tc-likes num">♥ ${r.likes}</span>
    </div>
    <time class="veg-time num">${esc(formatTime(r.time))}</time>
  </div>`;
}

function paintVegetable(panel, tickets) {
  const rows = tickets.map(parseTicket).filter((r) => r.crop);
  const crops = [];
  for (const r of rows) {
    let c = crops.find((x) => x.name === r.crop);
    if (!c) { c = { name: r.crop, rows: [] }; crops.push(c); }
    c.rows.push(r);
  }
  for (const c of crops) {
    c.top = c.rows.reduce((m, r) => Math.max(m, r.price), 0);
    c.rows.sort((a, b) => (state.tradeSort === 'asc' ? a.price - b.price : b.price - a.price) || b.likes - a.likes);
  }
  crops.sort((a, b) => b.rows.length - a.rows.length);
  if (!crops.some((c) => c.name === state.tradeCrop)) state.tradeCrop = '';
  if (!['desc', 'asc'].includes(state.tradeSort)) state.tradeSort = 'desc';
  const shown = state.tradeCrop ? crops.filter((c) => c.name === state.tradeCrop) : crops;
  const latest = tickets.reduce((m, t) => Math.max(m, +new Date(t.published_at) || 0), 0);
  panel.innerHTML = `
    <div class="veg-head section">
      <div class="veg-title">${icon('leaf', 16)}<strong>今日菜价</strong>
        <span class="veg-countdown">${icon('clock', 13)}<span class="num" id="veg-countdown">${esc(vegCountdownText())}</span></span>
        ${latest ? `<span class="muted num">更新于 ${esc(formatTime(new Date(latest)))}</span>` : ''}
      </div>
      <div class="chips chip-seg">
        <button class="chip ${state.tradeSort === 'desc' ? 'is-active' : ''}" type="button" data-veg-sort="desc">${icon('download', 13)}价格 高-低</button>
        <button class="chip ${state.tradeSort === 'asc' ? 'is-active' : ''}" type="button" data-veg-sort="asc">${icon('upload', 13)}价格 低-高</button>
      </div>
    </div>
    ${crops.length > 1 ? `<div class="chips chip-seg section">${['', ...crops.map((c) => c.name)].map((c) => `
      <button class="chip ${state.tradeCrop === c ? 'is-active' : ''}" type="button" data-trade-crop="${esc(c)}">${c ? esc(c) : '全部作物'}${c ? ` <span class="num muted">${esc(String(crops.find((x) => x.name === c).top))}</span>` : ''}</button>`).join('')}</div>` : ''}
    <div class="veg-cols">${shown.map((c) => `
      <section class="veg-col">
        <header class="veg-col-head">
          <span class="veg-crop-name">${icon('leaf', 14)}<b>${esc(c.name)}</b></span>
          <span class="veg-col-meta num">最高 <b class="veg-top">${c.top}</b> 金币 · ${c.rows.length} 条报价</span>
        </header>
        <div class="veg-col-body">${c.rows.map(vegRow).join('') || '<div class="empty">暂无报价</div>'}</div>
      </section>`).join('') || '<div class="empty">暂无菜价数据</div>'}
    </div>
    ${tradeSourceBar('今日菜价', 'https://xbgd.sanha2333.cn/trade/vegetable-price')}`;
  panel.querySelectorAll('img[src]').forEach((el) => { try { window.ImgWhite?.enhance(el); } catch { /* ignore */ } });
}

// 菜价刷新倒计时兜底心跳（页面元素存在时每 30 秒校正一次）
setInterval(() => {
  const el = document.getElementById('veg-countdown');
  if (el) el.textContent = vegCountdownText();
}, 30000);

function tradeConsignCard(it) {
  return `<div class="trade-card">
    <div class="tc-top"><span class="tc-name">${esc(it.item_name)}</span><span class="tc-count num">×${Number(it.item_count) || 1}</span></div>
    ${it.notes ? `<div class="tc-note">${esc(it.notes)}</div>` : ''}
    ${tradeMetaRow({ authorLabel: '卖家', author: it.author_name || '', code: it.star_code || '', time: formatTime(it.created_at) })}
  </div>`;
}

function tradeWantedCard(it) {
  const pub = it.star_code_visibility === 'public' && it.star_code;
  return `<div class="trade-card">
    <div class="tc-top"><span class="tc-name">${esc(it.item_name)}</span><span class="tc-count num">×${Number(it.item_count) || 1}</span></div>
    ${it.description ? `<div class="tc-note">${esc(it.description)}</div>` : ''}
    ${tradeMetaRow({ authorLabel: '求购', author: it.author_name || '', code: pub ? it.star_code : '', time: formatTime(it.created_at), extra: `<span class="tc-likes num">${Number(it.offer_count) || 0} 报价</span>` })}
  </div>`;
}

function paintConsignment(panel, items) {
  panel.innerHTML = `
    <div class="trade-grid">${items.map(tradeConsignCard).join('') || '<div class="empty">暂无寄售物品</div>'}</div>
    ${tradeSourceBar('寄售物品', 'https://xbgd.sanha2333.cn/trade/consignment')}`;
}

function paintWanted(panel, items) {
  panel.innerHTML = `
    <div class="trade-grid">${items.map(tradeWantedCard).join('') || '<div class="empty">暂无求购信息</div>'}</div>
    ${tradeSourceBar('求购物品', 'https://xbgd.sanha2333.cn/trade/wanted')}`;
}

async function mountTradeTab() {
  const panel = document.getElementById('trade-panel');
  const tab = state.tradeTab;
  if (!panel || tab === 'gelian') return;
  const seq = ++state.sanhaSeq;
  try {
    if (tab === 'vegetable') {
      const d = await sanhaGetCached('/api/tickets?type=vegetable_price&limit=200');
      if (seq !== state.sanhaSeq) return;
      paintVegetable(panel, d?.tickets || []);
    } else if (tab === 'consignment') {
      const d = await sanhaGetCached('/api/shop/consignment/items?limit=24&page=1');
      if (seq !== state.sanhaSeq) return;
      paintConsignment(panel, d?.items || []);
    } else if (tab === 'wanted') {
      const d = await sanhaGetCached('/api/shop/wanted/items?limit=24&page=1');
      if (seq !== state.sanhaSeq) return;
      paintWanted(panel, d?.items || []);
    }
    panel.querySelectorAll('img[src]').forEach((el) => { try { window.ImgWhite?.enhance(el); } catch { /* ignore */ } });
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

// 新版本提示弹层：展示版本号与更新内容（纯文本、排版正常），内含下载进度与安装按钮
let updateDeck = null;
function closeUpdateDeck(immediate = false) {
  if (!updateDeck) return;
  const el = updateDeck;
  updateDeck = null;
  if (immediate) { el.remove(); return; }
  el.classList.add('is-closing');
  setTimeout(() => el.remove(), motionDuration(180) + 40);
}

function syncUpdateDeck(st) {
  if (!updateDeck || !st) return;
  const prog = updateDeck.querySelector('[data-up-progress]');
  const bar = updateDeck.querySelector('[data-up-progress] i');
  const text = updateDeck.querySelector('[data-up-progress-text]');
  const downloadBtn = updateDeck.querySelector('[data-up-download]');
  const installBtn = updateDeck.querySelector('[data-up-install]');
  const hint = updateDeck.querySelector('[data-up-hint]');
  if (st.status === 'downloading') {
    if (prog) prog.hidden = false;
    if (bar) bar.style.width = `${Math.min(100, Math.round(st.percent || 0))}%`;
    if (text) text.textContent = `下载中 ${Math.round(st.percent || 0)}%（${((st.transferred || 0) / 1048576).toFixed(1)} / ${((st.total || 0) / 1048576).toFixed(1)} MB）`;
    if (downloadBtn) downloadBtn.disabled = true;
  } else if (st.status === 'downloaded') {
    if (prog) prog.hidden = true;
    if (downloadBtn) downloadBtn.hidden = true;
    if (installBtn) installBtn.hidden = false;
    if (hint) hint.textContent = `新版本 v${st.latest} 已下载完成，安装后会自动重启应用。`;
  } else if (st.status === 'error' && hint) {
    hint.textContent = st.error ? `更新出错：${st.error}` : '';
  }
}

function openUpdateDeck(st) {
  closeUpdateDeck(true);
  const notes = String(st.notes || '').trim() || '发现新版本，可在设置页查看更新详情。';
  updateDeck = document.createElement('div');
  updateDeck.className = 'code-deck-mask';
  updateDeck.innerHTML = `<div class="code-deck up-deck" role="dialog" aria-modal="true" aria-label="发现新版本">
      <header class="deck-head">
        <div class="deck-head-info"><span class="tag tag-primary">新版本</span><strong class="deck-head-name">布谷工具箱 v${esc(st.latest)} 发布</strong></div>
        <button class="deck-close" type="button" data-up-close aria-label="返回">${icon('arrowLeft', 16)}<span>返回</span></button>
      </header>
      <div class="up-body">
        <p class="up-sub">当前版本 v${esc(st.version || state.appVersion || '')}</p>
        <div class="up-notes">${esc(notes).replace(/\n/g, '<br>')}</div>
        <div class="up-progress" data-up-progress hidden><div class="up-progress-bar"><i></i></div><span class="up-progress-text num" data-up-progress-text>准备下载…</span></div>
        <p class="field-hint" data-up-hint></p>
      </div>
      <footer class="pub-foot">
        <button class="btn" type="button" data-up-close>稍后提醒</button>
        <button class="btn btn-primary" type="button" data-up-download>${icon('download', 14)}下载更新</button>
        <button class="btn btn-primary" type="button" data-up-install hidden>${icon('check', 14)}立即安装</button>
      </footer>
    </div>`;
  updateDeck.querySelector('[data-up-close]').addEventListener('click', () => closeUpdateDeck());
  updateDeck.querySelector('[data-up-download]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try { await window.desktopBridge.downloadUpdate(); } catch (err) { const hint = updateDeck?.querySelector('[data-up-hint]'); if (hint) hint.textContent = `下载失败：${err?.message || err}`; }
  });
  updateDeck.querySelector('[data-up-install]').addEventListener('click', async () => {
    try { await window.desktopBridge.installUpdate(); } catch (err) { const hint = updateDeck?.querySelector('[data-up-hint]'); if (hint) hint.textContent = `安装失败：${err?.message || err}`; }
  });
  updateDeck.addEventListener('click', (e) => { if (e.target === updateDeck) closeUpdateDeck(); });
  document.body.appendChild(updateDeck);
  syncUpdateDeck(st);
}

function maybePromptUpdate(st) {
  if (!st || st.status !== 'available' || !st.latest || window !== window.top) return;
  let done = {};
  try { done = JSON.parse(localStorage.getItem('xbgd-update-prompted') || '{}'); } catch { done = {}; }
  if (done[st.latest]) return;
  done[st.latest] = Date.now();
  try { localStorage.setItem('xbgd-update-prompted', JSON.stringify(done)); } catch { /* ignore */ }
  openUpdateDeck(st);
}

// ===== 发布格连商店商品弹层：模板套用 + 数量驱动物品输入框 + 候选物品筛选 =====
const PUB_TPL_KEY = 'xbgd-toolbox-publish-templates-v1';
const PUB_MAX_ITEMS = 30;
let pubMask = null;
let pubSuggest = null;
let pubCatalog = null;

function loadPubTemplates() {
  try { return JSON.parse(localStorage.getItem(PUB_TPL_KEY) || '{}'); } catch { return {}; }
}
function savePubTemplates(data) {
  try { localStorage.setItem(PUB_TPL_KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

function pubFormData() {
  const q = (sel) => pubMask?.querySelector(sel);
  return {
    star: (q('[data-pub-star]')?.value || '').trim().toUpperCase(),
    name: (q('[data-pub-name]')?.value || '').trim(),
    miyoushe: (q('[data-pub-miyoushe]')?.value || '').trim(),
    mode: pubMask?.dataset.mode || 'single',
    count: Math.max(1, Math.min(PUB_MAX_ITEMS, Math.floor(Number(q('[data-pub-count]')?.value) || 1))),
    items: [...(pubMask?.querySelectorAll('[data-pub-item-input]') || [])].map((el) => el.value.trim()).filter(Boolean),
    batch: (q('[data-pub-items]')?.value || ''),
  };
}

// 候选物品目录：商店快照目录（含原站物品图）+ 已拉取的 BWiki 图鉴图片
function getPubCatalog() {
  if (pubCatalog) return pubCatalog;
  const map = new Map();
  const add = (name, iconUrl = '', category = '') => {
    if (!name) return;
    const cur = map.get(name) || { name, iconUrl: '', category: '' };
    if (!cur.iconUrl && iconUrl) cur.iconUrl = iconUrl;
    if (!cur.category && category) cur.category = category;
    map.set(name, cur);
  };
  for (const it of state.shop?.items || []) add(it.itemName, it.iconUrl, it.category);
  for (const it of state.shop?.extraItems || []) add(it.itemName, it.iconUrl, it.category);
  for (const g of buildGroups().groups) add(g.name, shopIconUrl(g), g.category);
  for (const [name, url] of shopWikiImg) add(name, url);
  pubCatalog = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return pubCatalog;
}

function closePubSuggest(immediate = false) {
  const cur = pubSuggest;
  pubSuggest = null;
  if (!cur?.el) return;
  if (cur.el._closeTimer) { clearTimeout(cur.el._closeTimer); cur.el._closeTimer = null; }
  if (immediate || !motionEnabled()) { cur.el.remove(); return; }
  cur.el.classList.remove('is-pop-in');
  void cur.el.offsetWidth;
  cur.el.classList.add('is-closing');
  cur.el._closeTimer = setTimeout(() => cur.el.remove(), motionDuration(110) + 20);
}

// 依据窗口与输入框位置决定候选窗口尺寸、行列数与上下方向；最左侧显示物品图片
function renderPubSuggest(input) {
  closePubSuggest(true);
  if (!pubMask || !input) return;
  const q = input.value.trim().toLowerCase();
  if (!q) return;
  const hits = getPubCatalog()
    .filter((it) => it.name.toLowerCase().includes(q))
    .sort((a, b) => (Number(a.name.toLowerCase().startsWith(q)) - Number(b.name.toLowerCase().startsWith(q)))
      || (a.name.length - b.name.length) || a.name.localeCompare(b.name, 'zh-CN'));
  if (!hits.length) return;

  const rect = input.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxW = Math.min(Math.max(Math.min(rect.width, 460), Math.min(280, vw - 24)), vw - 24);
  const spaceBelow = vh - rect.bottom - 14;
  const spaceAbove = rect.top - 14;
  const above = spaceAbove > spaceBelow;
  const maxH = Math.min(380, Math.max(150, (above ? spaceAbove : spaceBelow) - 8));
  const cols = Math.max(1, Math.min(4, Math.floor((maxW + 8) / (152 + 8))));
  const shown = hits.slice(0, 400);

  const pop = document.createElement('div');
  pop.className = 'pub-suggest';
  pop.style.width = `${maxW}px`;
  pop.style.maxHeight = `${maxH}px`;
  pop.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  if (above) pop.style.bottom = `${Math.round(vh - rect.top + 6)}px`;
  else pop.style.top = `${Math.round(rect.bottom + 6)}px`;
  pop.style.left = `${Math.round(Math.max(12, Math.min(rect.left, vw - maxW - 12)))}px`;
  pop.innerHTML = shown.map((it, i) => `<button class="pub-suggest-item" type="button" data-pub-suggest="${i}" title="${esc(it.name)}">
      <span class="ps-thumb">${it.iconUrl ? `<img src="${esc(it.iconUrl)}" alt="" referrerpolicy="no-referrer">` : icon('tag', 16)}</span>
      <span class="ps-body"><b class="ps-name">${esc(it.name)}</b>${it.category ? `<i class="ps-cat">${esc(it.category)}</i>` : ''}</span>
    </button>`).join('');
  pubMask.appendChild(pop);
  pubSuggest = { el: pop, input, items: shown };

  const missing = shown.filter((it) => !it.iconUrl).map((it) => it.name);
  if (missing.length) {
    fetchWikiFileImages(missing.slice(0, 40)).then((map) => {
      if (pubSuggest?.el !== pop) return;
      for (const it of shown) if (!it.iconUrl && map.has(it.name)) it.iconUrl = map.get(it.name);
      pop.querySelectorAll('.pub-suggest-item').forEach((el, i) => {
        const it = shown[i];
        const thumb = el.querySelector('.ps-thumb');
        if (it.iconUrl && thumb && !thumb.querySelector('img')) thumb.innerHTML = `<img src="${esc(it.iconUrl)}" alt="" referrerpolicy="no-referrer">`;
      });
    }).catch(() => { /* 忽略补图失败 */ });
  }
}

// 数量 = 要卖几样东西，按数量生成同个数物品输入框；删除某个框会同步回数量
function syncPubSlots(count) {
  const wrap = pubMask?.querySelector('[data-pub-items-wrap]');
  const countEl = pubMask?.querySelector('[data-pub-count]');
  if (!wrap) return;
  const n = Math.max(1, Math.min(PUB_MAX_ITEMS, Math.floor(Number(count) || 1)));
  if (countEl) countEl.value = String(n);
  const existing = [...wrap.querySelectorAll('[data-pub-item-input]')].map((el) => el.value);
  if (wrap.childElementCount === n) return;
  closePubSuggest();
  wrap.innerHTML = Array.from({ length: n }, (_, i) => `<div class="pub-item-slot">
      <label>物品 <span class="num">${i + 1}</span></label>
      <div class="pub-item-row">
        <input class="input pub-item-input" data-pub-item-input type="text" value="${esc(existing[i] || '')}" placeholder="输入名称自动匹配物品" autocomplete="off">
        <button class="pub-item-del" type="button" data-pub-item-del="${i}" title="移除该输入框" ${n <= 1 ? 'disabled' : ''}>${icon('close', 14)}</button>
      </div>
    </div>`).join('');
}

function renderPubTemplates() {
  const list = pubMask?.querySelector('[data-pub-tpl-list]');
  if (!list) return;
  const data = loadPubTemplates();
  const chips = [];
  if (data.last?.star) {
    chips.push(`<span class="pub-tpl-chip"><button class="chip" type="button" data-pub-tpl-apply="last" title="套用上次使用的星空码 ${esc(data.last.star)}">最近 · ${esc(data.last.star)}</button></span>`);
  }
  for (const t of (data.list || [])) {
    const id = esc(t.id);
    chips.push(`<span class="pub-tpl-chip"><button class="chip" type="button" data-pub-tpl-apply="${id}" title="套用模板：${esc(t.title)}">${esc(t.title)}</button><button class="pub-tpl-x" type="button" data-pub-tpl-del="${id}" aria-label="删除模板">${icon('close', 11)}</button></span>`);
  }
  list.innerHTML = chips.length ? chips.join('') : '<span class="pub-tpl-empty muted">保存一次后即可一键套用星空码等信息</span>';
}

function applyPubTemplate(key) {
  if (!pubMask) return;
  const data = loadPubTemplates();
  const t = key === 'last' ? data.last : (data.list || []).find((x) => x.id === key);
  if (!t) return;
  closePubSuggest();
  const set = (sel, v) => { const el = pubMask.querySelector(sel); if (el) el.value = v || ''; };
  set('[data-pub-star]', t.star);
  set('[data-pub-name]', t.name);
  set('[data-pub-miyoushe]', t.miyoushe);
  set('[data-pub-items]', t.batch);
  const n = Math.max(1, Math.min(PUB_MAX_ITEMS, Number(t.count) || (t.items || []).length || 1));
  syncPubSlots(n);
  pubMask.querySelectorAll('[data-pub-item-input]').forEach((el, i) => { el.value = t.items?.[i] || ''; });
  toast(`已套用模板${t.title ? '：' + t.title : ''}`, 'ok');
}

function savePubTemplate(title) {
  if (!pubMask) return;
  const form = pubFormData();
  if (!form.star) { toast('请先填写 8 位星空码再保存模板'); return; }
  const name = String(title || form.name || form.star).trim().slice(0, 16) || form.star;
  const data = loadPubTemplates();
  const tpl = { id: `t${Date.now().toString(36)}`, title: name, star: form.star, name: form.name, miyoushe: form.miyoushe, count: form.count, items: form.items, batch: form.batch, at: Date.now() };
  data.list = [tpl, ...(data.list || []).filter((x) => !(x.star === form.star && x.title === name))].slice(0, 12);
  data.last = { star: form.star, name: form.name, miyoushe: form.miyoushe, count: form.count, items: form.items, batch: form.batch };
  savePubTemplates(data);
  renderPubTemplates();
  toast(`已保存模板「${name}」`, 'ok');
}

function closePublish(immediate = false) {
  if (!pubMask) return;
  closePubSuggest(true);
  const el = pubMask;
  pubMask = null;
  document.removeEventListener('keydown', pubKeydown, true);
  if (immediate) { el.remove(); return; }
  el.classList.add('is-closing');
  setTimeout(() => el.remove(), motionDuration(180) + 40);
}

function pubKeydown(e) {
  if (pubMask && e.key === 'Escape') {
    if (pubSuggest) { e.preventDefault(); closePubSuggest(); return; }
    e.preventDefault(); closePublish();
  }
}

function openShopPublish() {
  closePublish(true);
  pubMask = document.createElement('div');
  pubMask.className = 'code-deck-mask';
  pubMask.dataset.mode = 'single';
  pubMask.innerHTML = `<div class="code-deck pub-deck" role="dialog" aria-modal="true" aria-label="发布格连商店商品">
      <header class="deck-head">
        <div class="deck-head-info"><span class="tag tag-primary">发布</span><strong class="deck-head-name">发布格连商店商品</strong></div>
        <button class="deck-close" type="button" data-pub-close aria-label="返回">${icon('arrowLeft', 16)}<span>返回</span></button>
      </header>
      <div class="pub-body">
        <div class="pub-tpl-bar">
          <span class="pub-tpl-label">${icon('star', 13)}模板</span>
          <div class="pub-tpl-list" data-pub-tpl-list></div>
          <button class="btn btn-sm" type="button" data-pub-tpl-save>${icon('check', 13)}存为模板</button>
        </div>
        <div class="pub-tpl-editor" data-pub-tpl-editor hidden>
          <input class="input" data-pub-tpl-name type="text" maxlength="16" placeholder="模板名称，如 我的星空码" autocomplete="off">
          <button class="btn btn-sm btn-primary" type="button" data-pub-tpl-confirm>保存</button>
          <button class="btn btn-sm" type="button" data-pub-tpl-cancel>取消</button>
        </div>
        <div class="field"><label>星空码 <i class="req">*</i></label>
          <input class="input pub-star" data-pub-star type="text" maxlength="8" placeholder="你的 8 位星空码，如 AB12CD34" autocomplete="off" spellcheck="false"></div>
        <div class="field"><label>昵称 <span class="muted">（选填，15 字以内）</span></label>
          <input class="input" data-pub-name type="text" maxlength="15" placeholder="留空则匿名发布" autocomplete="off"></div>
        <div class="field"><label>发布方式</label>
          <div class="chips">
            <button class="chip is-active" type="button" data-pub-mode="single">单个物品</button>
            <button class="chip" type="button" data-pub-mode="batch">批量（一行一个）</button>
          </div></div>
        <div data-pub-single>
          <div class="field"><label>数量 <span class="muted">（要卖几样东西）</span></label>
            <input class="input" data-pub-count type="number" min="1" max="${PUB_MAX_ITEMS}" value="1"></div>
          <div class="pub-items-wrap" data-pub-items-wrap></div>
        </div>
        <div class="field" data-pub-batch hidden><label>物品列表 <span class="muted">（每行一个，最多 30 个）</span></label>
          <textarea class="input" data-pub-items rows="5" placeholder="小麦&#10;玉米&#10;草莓"></textarea></div>
        <div class="field"><label>米游社帖子链接 <span class="muted">（选填）</span></label>
          <input class="input" data-pub-miyoushe type="text" placeholder="https://www.miyoushe.com/…" autocomplete="off" spellcheck="false"></div>
        <p class="field-hint">发布成功后可到「格连商店」页直接联系对方。</p>
      </div>
      <footer class="pub-foot">
        <button class="btn" type="button" data-pub-close>取消</button>
        <button class="btn btn-primary" type="button" data-pub-submit>${icon('upload', 14)}发布</button>
      </footer>
    </div>`;
  document.body.appendChild(pubMask);
  syncPubSlots(1);
  renderPubTemplates();
  pubMask.addEventListener('click', (e) => { if (e.target === pubMask) closePublish(); });
  // 弹层滚动时让候选窗口跟随输入框，而不是误关（点输入框触发的自动滚动也会走这里）
  pubMask.addEventListener('scroll', () => {
    if (!pubSuggest?.input?.isConnected) return;
    const pop = pubSuggest.el;
    const rect = pubSuggest.input.getBoundingClientRect();
    const vh = window.innerHeight;
    if (pop.style.bottom !== '') pop.style.bottom = `${Math.round(vh - rect.top + 6)}px`;
    else pop.style.top = `${Math.round(rect.bottom + 6)}px`;
  }, true);
  document.addEventListener('keydown', pubKeydown, true);
  pubMask.querySelector('[data-pub-star]')?.focus();
}

async function submitPublish() {
  if (!pubMask || pubMask.dataset.busy === '1') return;
  const form = pubFormData();
  if (!/^[A-Z0-9]{8}$/.test(form.star)) { toast('发布失败：请填写 8 位星空码'); return; }
  if (form.name.length > 15) { toast('发布失败：昵称需在 15 字以内'); return; }
  const btn = pubMask.querySelector('[data-pub-submit]');
  try {
    pubMask.dataset.busy = '1';
    if (btn) btn.disabled = true;
    if (form.mode === 'batch') {
      const lines = form.batch.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 30);
      if (!lines.length) { toast('发布失败：请至少填写一个物品名称'); return; }
      for (const itemName of lines) {
        await publishShopItem({ starCode: form.star, authorName: form.name, itemName, itemCount: 1, miyoushePost: form.miyoushe });
      }
    } else {
      if (!form.items.length) { toast('发布失败：请至少填写一个物品名称'); return; }
      for (let i = 0; i < form.items.length; i += 1) {
        await publishShopItem({ starCode: form.star, authorName: form.name, itemName: form.items[i], itemCount: 1, miyoushePost: i === 0 ? form.miyoushe : '' });
      }
    }
    // 发布成功即记住本次星空码等信息，下次打开可直接套用
    const data = loadPubTemplates();
    data.last = { star: form.star, name: form.name, miyoushe: form.miyoushe, count: form.count, items: form.items, batch: form.batch };
    savePubTemplates(data);
    toast('发布成功！', 'ok');
    toast('可到「格连商店」页直接联系对方');
    closePublish();
  } catch (err) {
    toast(`发布失败：${err?.message || err}`);
  } finally {
    if (pubMask) { pubMask.dataset.busy = '0'; const b = pubMask.querySelector('[data-pub-submit]'); if (b) b.disabled = false; }
  }
}

// ===== 星光小站板块页：互助 / 社区 / 排行榜 / 工具 =====
function sanhaPageShell(title, sub) {
  return `<div class="shop-view">
    <div class="page-head"><h1 class="page-title">${esc(title)}</h1><p class="page-sub">${esc(sub)}</p></div>
    <div class="trade-panel" id="sanha-panel">${tradeSkeleton('数据')}</div>
  </div>`;
}

const MUTUAL_TABS = [['water', '浇水互助', 'leaf'], ['team', '组队小队', 'users']];

function renderMutualPage() {
  if (!MUTUAL_TABS.some(([id]) => id === state.mutualTab)) state.mutualTab = 'water';
  const cur = MUTUAL_TABS.find(([id]) => id === state.mutualTab);
  return `<div class="shop-view">
    <div class="page-head"><h1 class="page-title">星谷互助</h1><p class="page-sub">星光小站 · 浇水互助与组队信息</p></div>
    <div class="chips chip-seg section">${MUTUAL_TABS.map(([id, label, ic]) => `
      <button class="chip ${state.mutualTab === id ? 'is-active' : ''}" type="button" data-mutual-tab="${id}">${icon(ic, 15)}${esc(label)}</button>`).join('')}</div>
    <div class="trade-panel" id="sanha-panel">${tradeSkeleton(cur[1])}</div>
  </div>`;
}

function waterCard(c) {
  const pct = c.flowers ? Math.min(100, Math.round(((c.done || 0) / c.flowers) * 100)) : 0;
  return `<div class="trade-card">
    <div class="tc-top"><span class="tc-crop">浇水互助</span>
      <button class="code-chip" type="button" data-copy="${esc(c.code)}" title="复制星空码"><span class="code-value">${esc(c.code)}</span>${icon('copy', 12)}</button></div>
    ${c.note ? `<div class="tc-note">${esc(c.note)}</div>` : ''}
    <div class="tc-meta"><span class="num">进度 ${Number(c.done) || 0}/${c.flowers ?? '—'}</span>${c.closed ? '<span class="tag">已满</span>' : ''}<time class="num">${esc(formatTime(c.at))}</time></div>
    <div class="tc-bar"><i style="width:${pct}%"></i></div>
  </div>`;
}

function teamCard(it) {
  return `<div class="trade-card">
    <div class="tc-top"><span class="tc-name">${esc(it.title)}</span><span class="tc-count num">${Number(it.memberCount) || 1}/${Number(it.maxPlayers) || 1}</span></div>
    ${tradeMetaRow({ authorLabel: '房主', author: it.authorName || '', code: it.starCode || '', time: formatTime(it.startAt), extra: `${it.isFull ? '<span class="tag">已满员</span>' : ''}<span class="tc-likes">${esc(it.game || '')}</span>` })}
  </div>`;
}

async function mountMutualPage() {
  const panel = document.getElementById('sanha-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  try {
    if (state.mutualTab === 'water') {
      const d = await sanhaGetCached('/api/water?limit=24');
      if (seq !== state.sanhaSeq) return;
      panel.innerHTML = `
        <div class="trade-head num">游戏日 ${esc(d?.gameDay || '—')} · 今日已互助 <b>${Number(d?.today?.helped) || 0}</b> 次 · 共 ${Number(d?.total) || 0} 张卡片</div>
        <div class="trade-grid">${(d?.cards || []).map(waterCard).join('') || '<div class="empty">暂无浇水卡片</div>'}</div>
        ${tradeSourceBar('星谷互助', 'https://xbgd.sanha2333.cn/help')}`;
    } else {
      const d = await sanhaGetCached('/api/team-up?limit=20');
      if (seq !== state.sanhaSeq) return;
      panel.innerHTML = `
        <div class="trade-grid">${(d?.items || []).map(teamCard).join('') || '<div class="empty">暂无组队信息</div>'}</div>
        ${tradeSourceBar('组队小队', 'https://xbgd.sanha2333.cn')}`;
    }
    panel.querySelectorAll('img[src]').forEach((el) => { try { window.ImgWhite?.enhance(el); } catch { /* ignore */ } });
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

function renderRankingPage() {
  return sanhaPageShell('巨物排行榜', '星光小站 · 各分类最大体型捕获记录');
}

// 星光小站图片直链会被浏览器跨域 Origin 头触发 500，桌面/安卓走本地代理加载
function sanhaImgUrl(url) {
  if (!url) return '';
  const full = String(url).startsWith('http') ? String(url) : `https://xbgd.sanha2333.cn${String(url)}`;
  try {
    if (window.desktopBridge) return `/api/proxy?url=${encodeURIComponent(full)}`;
    if (window.XbgdAndroid) return `https://appassets.androidplatform.net/api/proxy?url=${encodeURIComponent(full)}`;
  } catch { /* ignore */ }
  return full;
}

function rankCard(r, idx) {
  const img = sanhaImgUrl(r.image_url);
  return `<div class="rank-card${r.is_iridescent ? ' is-iri' : ''}">
    <span class="rank-no num">${Number(r.rank) || idx + 1}</span>
    <div class="rank-thumb">${img ? `<img src="${esc(img)}" alt="" referrerpolicy="no-referrer">` : icon('star', 22)}</div>
    <div class="rank-body">
      <div class="rank-name">${esc(r.item_name)}</div>
      <div class="rank-meta"><span class="tag">${esc(r.item_category || '')}</span><span class="num">${esc(String(r.size_value ?? '—'))} ${esc(r.unit || '')}</span></div>
      <div class="rank-sub">捕获者 ${esc(r.uploader_name || '匿名')}${r.is_iridescent ? ' · <b>五彩斑斓</b>' : ''}</div>
    </div>
  </div>`;
}

async function mountRankingPage() {
  const panel = document.getElementById('sanha-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  try {
    const d = await sanhaGetCached('/api/rankings');
    if (seq !== state.sanhaSeq) return;
    const list = d?.rankings || [];
    panel.innerHTML = `
      <div class="trade-grid trade-grid-rank">${list.map(rankCard).join('') || '<div class="empty">暂无排行数据</div>'}</div>
      ${tradeSourceBar('巨物排行榜', 'https://xbgd.sanha2333.cn/ranking')}`;
    // 缩略图首次并发加载可能失败：失败后带缓存穿透参数重试一次
    panel.querySelectorAll('.rank-thumb img').forEach((im, i) => {
      im.addEventListener('error', () => {
        setTimeout(() => {
          if (!im.isConnected) return;
          const sep = im.src.includes('?') ? '&' : '?';
          im.src = `${im.src.split('&r=')[0]}${sep}r=${i}`;
        }, 500);
      }, { once: true });
    });
    panel.querySelectorAll('img[src]').forEach((el) => { try { window.ImgWhite?.enhance(el); } catch { /* ignore */ } });
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

// ===== 星海地图（BWiki 星海地图图标 + 推拉双栏岛屿/图鉴详情 + 稀有度与特产标注） =====
const ISLET_KIND = {
  seafish: ['海鱼', 'k-sea', 'seafish'], fish: ['河鱼', 'k-river', 'fish'], mixfish: ['河海鱼', 'k-mix', 'spfish'],
  insect: ['昆虫', 'k-insect', 'insect'], tide: ['拾潮', 'k-tide', 'tide'], ore: ['矿石', 'k-ore', 'ore'],
  crop: ['作物', 'k-crop', 'crop'], special: ['特产', 'k-special', 'special'], tidal: ['潮汐星', 'k-tidal', 'tidal'],
};
const MAP_ART = (id) => xbgdImg(`https://xbgdtool.com/starsea-art/map-${id}.webp`);
const STARSEA_ICON = (key) => new URL(`../img/starsea/${key}.png`, import.meta.url).href;
const NEIGHBOR_AVATAR = (name) => new URL(`../img/neighbors/${name}.png`, import.meta.url).href;
const RARITY_NAMES = { 1: '白色', 3: '蓝色', 4: '紫色', 5: '金色', 6: '奇迹' };
const SHOP_QUALITY_R = { 白色: 1, 蓝色: 3, 紫色: 4, 金色: 5 };
const RARITY_RANK = (r) => ({ 1: 1, 3: 3, 4: 4, 5: 5, 6: 6 }[r] || 0);

let starseaData = null;
let codexData = null;
let starseaIcons = null;
let neighborsData = null;
let itemImagesData = null;
let shopQualityIndex = null;
let rarObserver = null;

async function ensureMapExtras() {
  const load = async (file, cur) => cur ?? (await (await fetch(new URL(file, import.meta.url))).json());
  const [c, ic, nb, imgs] = await Promise.all([
    load('codex.json', codexData), load('starsea-icons.json', starseaIcons),
    load('neighbors.json', neighborsData), load('item-images.json', itemImagesData),
  ]);
  codexData = c; starseaIcons = ic; neighborsData = nb; itemImagesData = imgs;
  for (const [name, url] of Object.entries(imgs || {})) if (!shopWikiImg.has(name)) shopWikiImg.set(name, url);
  document.querySelectorAll('[data-rarDone]').forEach((el) => { delete el.dataset.rarDone; delete el.dataset.rarity; });
  paintRarityMarks();
  return { codex: c, icons: ic, neighbors: nb, images: imgs };
}

// 稀有度仅标注材料类物品：植物 / 食物（菜肴）/ 生物（鱼、昆虫、海岸生物）与采集材料；
// 服饰、家具、饰品、装饰等不显示稀有度标识
const MATERIAL_CATS = new Set([
  '植株', '绿植', '环境植物', '花', '作物', '种子', '采集物', '采摘材料',
  '菜肴', '水生生物', '海岸生物', '陆生生物',
]);
let shopCatIndex = null;
let shopCatIndexSize = -1;
function shopCategoryOf(name) {
  const total = (state.shop?.items?.length || 0) + (state.shop?.extraItems?.length || 0);
  if (!shopCatIndex || shopCatIndexSize !== total) {
    shopCatIndex = {};
    shopCatIndexSize = total;
    for (const it of [...(state.shop?.items || []), ...(state.shop?.extraItems || [])]) {
      if (it.category && !shopCatIndex[it.itemName]) shopCatIndex[it.itemName] = it.category;
    }
  }
  return shopCatIndex[name] || '';
}
function isMaterialItem(name) {
  if (!name) return false;
  return MATERIAL_CATS.has(codexData?.c?.[name] || shopCategoryOf(name));
}

function itemRarity(name) {
  if (!name || !isMaterialItem(name)) return 0;
  if (codexData?.r?.[name]) return codexData.r[name];
  if (!shopQualityIndex) {
    shopQualityIndex = {};
    for (const it of [...(state.shop?.items || []), ...(state.shop?.extraItems || [])]) {
      if (it.quality && !shopQualityIndex[it.itemName]) shopQualityIndex[it.itemName] = SHOP_QUALITY_R[it.quality] || 0;
    }
  }
  return shopQualityIndex[name] || 0;
}
function itemSpecials(name) { return codexData?.s?.[name] || []; }
function rarityPill(name) {
  const r = itemRarity(name);
  return r ? `<span class="rarity-pill r${r}" data-rarity="${r}">${RARITY_NAMES[r]}</span>` : '';
}
function specialPill(name, islands = null) {
  const list = islands || itemSpecials(name);
  return list.length ? `<span class="special-pill" title="特产星屿：${esc(list.join('、'))}">特产</span>` : '';
}
// 稀有度统一用彩色背景 + 文字呈现，不再生成任何彩色圆点
function rarityAttr(name) {
  const r = itemRarity(name);
  return r ? ` data-rarity="${r}"` : '';
}

// 全站通用：为带稀有度/特产标记的物品图标套稀有度背景色与特产角标
function markRarityIcon(el, name, opts = {}) {
  if (!el || !name) return;
  if (el.dataset.rarDone) return;
  el.dataset.rarDone = name;
  el.querySelector(':scope > .rarity-dot')?.remove();
  el.querySelector(':scope > .special-flag')?.remove();
  const r = itemRarity(name);
  if (r) {
    el.dataset.rarity = String(r);
    if (!opts.skipTitle) el.title = [name, RARITY_NAMES[r]].join(' · ');
  }
  const sp = itemSpecials(name);
  if (sp.length && !opts.noFlag) {
    const flag = document.createElement('em');
    flag.className = 'special-flag';
    flag.textContent = '特产';
    flag.title = `特产星屿：${sp.join('、')}`;
    el.appendChild(flag);
    if (!opts.skipTitle) el.title = [el.title || name, `特产：${sp.join('、')}`].join(' · ');
  }
}
function paintRarityMarks(root = document) {
  const sels = '.item-thumb, .ps-thumb, .ic-img, .deck-img-wrap, .sr-fact-item';
  root.querySelectorAll(sels).forEach((el) => {
    const host = el.closest('[data-group], [data-map-item], .pub-suggest-item');
    let name = el.dataset.rarityName || host?.dataset.group || host?.dataset.mapItem || '';
    if (!name) name = el.querySelector('.ps-name, .deck-item-name, .type-row-name, em:not(.special-flag)')?.textContent?.trim()
      || host?.querySelector('.ps-name, .deck-item-name, .type-row-name, em:not(.special-flag)')?.textContent?.trim() || '';
    if (!name || el.dataset.rarDone) return;
    markRarityIcon(el, name, { noFlag: el.classList.contains('ic-img') });
  });
}
function startRarityObserver() {
  if (rarObserver) return;
  rarObserver = new MutationObserver(() => paintRarityMarks());
  rarObserver.observe(document.body, { childList: true, subtree: true });
}

// ---- 星屿物品图片（BWiki 图鉴同名图回退） ----
async function ensureMapImgs(names) {
  const missing = [...new Set((names || []).filter((n) => n && !shopWikiImg.has(n) && !shopIconTried.has(n)))];
  if (!missing.length) return;
  missing.forEach((n) => shopIconTried.add(n));
  try {
    const map = await fetchWikiFileImages(missing);
    for (const [name, url] of map) shopWikiImg.set(name, url);
    for (const n of missing) if (!shopWikiImg.has(n)) shopIconTried.delete(n);
  } catch {
    for (const n of missing) shopIconTried.delete(n);
  }
  if (state.section === 'maps') paintMapItems();
}
function mapItemImg(name) { return shopWikiImg.get(name) || itemImagesData?.[name] || ''; }
function paintMapItems() {
  document.querySelectorAll('[data-map-item]').forEach((el) => {
    const name = el.getAttribute('data-map-item');
    const box = el.querySelector('.ic-img') || el;
    const url = mapItemImg(name);
    if (url && !box.querySelector('img')) {
      box.querySelector('.isle-chip-ico')?.remove();
      const im = document.createElement('img');
      im.src = url; im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer';
      box.prepend(im);
    }
    markRarityIcon(box, name, { noFlag: box.classList.contains('ic-img') });
  });
}
function isletItemChip(name, island) {
  const img = mapItemImg(name);
  const sp = itemSpecials(name);
  const isSpecial = island ? sp.includes(island) : sp.length > 0;
  return `<button class="isle-chip" type="button" data-map-item="${esc(name)}" title="${esc(name)}">
    <span class="ic-img"${rarityAttr(name)}>${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="isle-chip-ico">${icon('tag', 16)}</span>`}</span>
    <em>${esc(name)}</em>
    ${isSpecial ? '<span class="special-pill">特产</span>' : ''}
  </button>`;
}

// ---- 推荐随行友邻：按岛屿玩法匹配，初遇友邻优先 ----
function recommendedNeighbors(it, region) {
  const all = Object.entries(neighborsData || {}).map(([name, skills]) => ({ name, skills }));
  const first = new Set(region?.firstEncounters || []);
  const want = it?.skill || '';
  return all.map((n) => {
    const match = n.skills.find((s) => s.skill === want);
    const score = (first.has(n.name) ? 2 : 0) + (match ? (match.expert ? 3 : 1) : 0) + n.skills.filter((s) => s.expert).length * 0.2;
    return { ...n, match, score };
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'zh-CN')).slice(0, 6);
}
function neighborCardHtml(n) {
  return `<div class="neighbor-card${n.match?.expert ? ' is-expert' : ''}">
    <span class="neighbor-avatar"><img src="${NEIGHBOR_AVATAR(encodeURIComponent(n.name))}" alt="${esc(n.name)}" loading="lazy" referrerpolicy="no-referrer"></span>
    <span class="neighbor-body"><b>${esc(n.name)}</b><small>${esc(n.match ? (n.match.expert ? `${n.match.skill} · 专家` : n.match.skill) : (n.skills[0]?.skill || '随行'))}</small></span>
  </div>`;
}

// ---- 推拉双栏：岛屿详情（左推）与图鉴详情（右侧弹出） ----
function isletIconKey(it) { return starseaIcons?.[it.name]?.icon || ISLET_KIND[it.kind]?.[2] || 'special'; }
function isletKindClass(it) { return ISLET_KIND[it.kind]?.[1] || 'k-special'; }

function renderIslandColumn(it, region) {
  const kind = ISLET_KIND[it.kind] || [it.kind || '岛屿', '', 'special'];
  const groups = [
    ['特产', it.specialties || []],
    ['花木与果实', [...(it.plants || []), ...(it.flowers || [])]],
    ['可捕获生物', it.creatures || []],
  ].filter(([, arr]) => arr.length);
  const tiers = (it.tiers || []).map((t) => `<span class="isle-tier"><b>${esc(t.label)}</b><i>${Number(t.pct)}%${t.pity ? ` · 保底 ${t.pity}` : ''}</i></span>`).join('');
  const neighbors = recommendedNeighbors(it, region);
  return `<div class="starsea-col-head">
      <button class="col-back" type="button" data-island-back>${icon('arrowLeft', 15)}返回地图</button>
      <div class="col-title-wrap">
        <span class="island-icon-badge ${isletKindClass(it)}"><img src="${STARSEA_ICON(isletIconKey(it))}" alt="" referrerpolicy="no-referrer"></span>
        <span class="col-title-text"><strong>${esc(it.name)}</strong><small>${esc(region?.short || region?.name || '')} · ${esc(kind[0])}${it.skill ? ` · ${esc(it.skill)}` : ''}${it.stars >= 3 ? ' · ★ 能量星屿' : ''}${it.late ? ' · 探索解锁' : ''}</small></span>
      </div>
    </div>
    <div class="starsea-col-body">
      ${tiers ? `<section class="islet-group"><h3>宝箱丰饶度</h3><div class="isle-tiers">${tiers}</div></section>` : ''}
      ${groups.map(([label, arr]) => `<section class="islet-group"><h3>${esc(label)} <span class="num muted">${arr.length}</span></h3><div class="isle-chips isle-chips-lg">${arr.map((n) => isletItemChip(n, it.name)).join('')}</div></section>`).join('')}
      <section class="islet-group"><h3>推荐随行友邻 <span class="num muted">${esc(it.skill || '星海')}加成</span></h3>
        <div class="neighbor-grid">${neighbors.map(neighborCardHtml).join('')}</div></section>
      <p class="islet-hint">点击任意物品可在右侧展开详细图鉴</p>
    </div>`;
}

function islandOccurrences(name) {
  const out = [];
  for (const r of starseaData?.regions || []) {
    for (const it of r.islets || []) {
      if ([...(it.specialties || []), ...(it.plants || []), ...(it.flowers || []), ...(it.creatures || [])].includes(name)) out.push({ name: it.name, id: it.id, zone: r.id });
    }
  }
  return out;
}
function renderCodexColumn(name, island) {
  const img = mapItemImg(name);
  const sp = itemSpecials(name);
  const cat = codexData?.c?.[name] || '';
  const obtain = codexData?.g?.[name] || '';
  const places = islandOccurrences(name);
  const related = island ? [...(island.plants || []), ...(island.flowers || [])].filter((n) => n !== name).slice(0, 8) : [];
  return `<div class="starsea-col-head">
      <button class="col-back" type="button" data-codex-back>${icon('arrowLeft', 15)}返回${esc(island?.name || '星屿')}</button>
      <span class="codex-head-tag">详细图鉴</span>
    </div>
    <div class="starsea-col-body">
      <div class="codex-hero">
        <div class="codex-hero-img"${rarityAttr(name)}>${img ? `<img src="${esc(img)}" alt="${esc(name)}" referrerpolicy="no-referrer">` : `<span>${icon('tag', 42)}</span>`}</div>
        <div class="codex-hero-main">
          <h2>${esc(name)}</h2>
          <div class="codex-badges">${rarityPill(name)}${sp.length ? specialPill(name) : ''}${cat ? `<span class="codex-cat">${esc(cat)}</span>` : ''}</div>
          ${sp.length ? `<p class="codex-spec-line">特产星屿：${esc(sp.join('、'))}</p>` : ''}
        </div>
      </div>
      <section class="codex-section"><h3>获取与用途</h3><p>${esc(obtain || (places.length ? `星海旅行产出：${places.slice(0, 6).map((p) => p.name).join('、')}` : '详细获取方式请查看 BWiki 图鉴'))}</p></section>
      ${places.length ? `<section class="codex-section"><h3>出没星屿 <span class="num muted">${places.length}</span></h3><div class="chips">${places.slice(0, 18).map((p) => `<button class="chip" type="button" data-codex-island="${esc(p.id)}" data-codex-zone="${esc(p.zone)}">${esc(p.name)}</button>`).join('')}</div></section>` : ''}
      ${related.length ? `<section class="codex-section"><h3>同岛产出</h3><div class="isle-chips isle-chips-lg">${related.map((n) => isletItemChip(n, island?.name)).join('')}</div></section>` : ''}
      <a class="btn btn-sm codex-wiki-link" href="https://wiki.biligame.com/xbgd/${encodeURIComponent(name)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}查看 BWiki 完整图鉴</a>
    </div>`;
}

let stageViewSeq = 0;
let stageViewTimer = null;
function stageView(view) {
  const stage = document.querySelector('.starsea-stage');
  if (!stage) return;
  const order = ['list', 'island', 'codex'];
  const from = order.indexOf(stage.dataset.view || 'list');
  const to = order.indexOf(view);
  const changed = from !== to;
  const forward = to >= from;
  const seq = ++stageViewSeq;
  if (stageViewTimer) { clearTimeout(stageViewTimer); stageViewTimer = null; }
  stage.dataset.view = view;
  const visible = {
    list: ['map', 'list'],
    island: ['map', 'island'],
    codex: ['island', 'codex'],
  }[view] || ['map', 'list'];
  stage.querySelectorAll('.st-pane').forEach((pane) => {
    const show = visible.includes(pane.dataset.pane);
    pane.classList.remove('st-pane-in', 'st-pane-out', 'to-right', 'to-left');
    if (show) {
      pane.hidden = false;
      if (changed && motionEnabled()) {
        void pane.offsetWidth;
        pane.classList.add('st-pane-in', forward ? 'to-right' : 'to-left');
      }
    } else if (changed && motionEnabled() && !pane.hidden) {
      pane.classList.add('st-pane-out', forward ? 'to-left' : 'to-right');
      const onEnd = (e) => {
        if (e.target !== pane || seq !== stageViewSeq) return;
        pane.removeEventListener('animationend', onEnd);
        pane.hidden = true;
        pane.classList.remove('st-pane-out', 'to-left', 'to-right');
      };
      pane.addEventListener('animationend', onEnd);
    } else {
      pane.hidden = true;
    }
  });
  if (changed && motionEnabled()) {
    stageViewTimer = setTimeout(() => {
      stage.querySelectorAll('.st-pane').forEach((pane) => {
        pane.classList.remove('st-pane-in', 'st-pane-out', 'to-left', 'to-right');
        if (!visible.includes(pane.dataset.pane)) pane.hidden = true;
      });
      stageViewTimer = null;
    }, motionDuration(170) + 50);
  }
  if (window.innerWidth <= 900) {
    const key = view === 'list' ? 'map' : view;
    stage.querySelector(`[data-pane="${key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function selectMapIsland(id) {
  const stage = document.querySelector('.starsea-stage');
  const r = (starseaData?.regions || []).find((x) => x.id === state.mapZone) || starseaData?.regions?.[0];
  const it = (r?.islets || []).find((x) => x.id === id);
  if (!stage || !it) return;
  state.mapSel = id;
  state.mapItem = '';
  document.querySelectorAll('[data-map-sel]').forEach((el) => el.classList.toggle('is-active', Number(el.dataset.mapSel) === Number(id)));
  const col = stage.querySelector('[data-pane="island"]');
  if (col) {
    col.innerHTML = renderIslandColumn(it, r);
  }
  stageView('island');
  const names = [...(it.specialties || []), ...(it.plants || []), ...(it.flowers || []), ...(it.creatures || [])];
  paintMapItems();
  ensureMapImgs(names.slice(0, 40));
}

function selectMapCodex(name) {
  const stage = document.querySelector('.starsea-stage');
  const r = (starseaData?.regions || []).find((x) => x.id === state.mapZone) || starseaData?.regions?.[0];
  const it = (r?.islets || []).find((x) => x.id === state.mapSel);
  if (!stage || !name) return;
  state.mapItem = name;
  const col = stage.querySelector('[data-pane="codex"]');
  if (col) {
    col.innerHTML = renderCodexColumn(name, it);
  }
  stageView('codex');
  paintMapItems();
  ensureMapImgs([name]);
}

function renderMapsPage() {
  return `<div class="starsea-view">
    <div class="page-head"><h1 class="page-title">星海地图</h1><p class="page-sub">星屿分布与岛屿图鉴 · 图标取自 BWiki 星海地图，数据接入星布终端</p></div>
    <div id="starsea-panel">${tradeSkeleton('星海地图')}</div>
    ${tradeSourceBar('星布终端 · 星海地图', 'https://xbgdtool.com/')}
  </div>`;
}

function isletCard(it, selected) {
  const kind = ISLET_KIND[it.kind] || [it.kind || '岛屿', ''];
  const goods = [...(it.specialties || []), ...(it.plants || [])];
  const flowers = (it.flowers || []).slice(0, 2);
  const chips = [...goods, ...flowers].slice(0, 5).map((n) => isletItemChip(n, it.name)).join('');
  return `<div class="isle-card${selected ? ' is-active' : ''}${it.late ? ' is-late' : ''}" role="button" tabindex="0" data-map-sel="${it.id}" data-zone-q="${esc([it.name, ...goods, ...flowers, ...(it.creatures || []), ...(it.specialties || [])].join(' '))}">
    <span class="isle-card-top"><span class="isle-card-ico ${isletKindClass(it)}"><img src="${STARSEA_ICON(isletIconKey(it))}" alt="" referrerpolicy="no-referrer"></span><b>${esc(it.name)}</b>${it.stars >= 3 ? '<i class="isle-star">★ 能量星屿</i>' : ''}${it.late ? '<i class="isle-late">探索解锁</i>' : ''}</span>
    <span class="isle-card-tags"><i class="isle-kind ${kind[1]}">${esc(kind[0])}</i>${it.skill ? `<i class="isle-skill">${esc(it.skill)}</i>` : ''}</span>
    ${chips ? `<span class="isle-card-goods">${chips}</span>` : ''}
    ${(it.creatures || []).length ? `<span class="isle-card-meta num">${it.creatures.length} 种生物</span>` : ''}
  </div>`;
}

async function mountMapsPage() {
  const panel = document.getElementById('starsea-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  let data;
  try {
    [data] = await Promise.all([
      (await fetch(new URL('starsea-map.json', import.meta.url))).json(),
      ensureMapExtras(),
    ]);
  } catch (err) {
    panel.innerHTML = tradeErrorHtml(err);
    return;
  }
  if (seq !== state.sanhaSeq) return;
  startRarityObserver();
  starseaData = data;
  if (!state.mapZone || (!data.regions.some((r) => r.id === state.mapZone) && state.mapZone !== 'meet')) state.mapZone = data.regions[0]?.id || '';
  const meet = state.mapZone === 'meet';
  const tabs = `<div class="chips chip-seg section">${data.regions.map((r) => `
    <button class="chip ${state.mapZone === r.id ? 'is-active' : ''}" type="button" data-map-zone="${esc(r.id)}">${icon('map', 14)}${esc(r.short || r.name)}</button>`).join('')}
    <button class="chip ${meet ? 'is-active' : ''}" type="button" data-map-zone="meet">${icon('star', 14)}邂逅星屿</button></div>`;
  if (meet) {
    const groups = {};
    for (const e of data.encounters || []) (groups[e.galaxy] = groups[e.galaxy] || []).push(e);
    panel.innerHTML = `${tabs}
      <div class="shop-summary section"><span><b class="num">${(data.encounters || []).length}</b>座邂逅星屿</span><span>限时活动星屿 · 带专属友邻与玩法</span></div>
      ${Object.entries(groups).map(([galaxy, list]) => `
        <section class="starsea-group section">
          <h3 class="starsea-group-title">${icon('star', 14)}${esc(galaxy)}</h3>
          <div class="isle-grid">${list.map((e) => `
            <div class="isle-card is-encounter">
              <span class="isle-card-top"><b>${esc(e.shortName || e.name)}</b></span>
              <span class="isle-card-tags"><i class="isle-kind k-encounter">邂逅</i></span>
              ${(e.neighbors || []).length ? `<span class="isle-card-goods">${e.neighbors.map((n) => `<i>${esc(n.name)}${n.skills?.some((s) => s.expert) ? ' ★' : ''}</i>`).join('')}</span>` : ''}
            </div>`).join('')}</div>
        </section>`).join('')}`;
    paintRarityMarks(panel);
    return;
  }
  const r = data.regions.find((x) => x.id === state.mapZone) || data.regions[0];
  const all = r.islets || [];
  const open = all.filter((it) => !it.late);
  const late = all.filter((it) => it.late);
  const sel = all.some((it) => it.id === state.mapSel) ? state.mapSel : 0;
  const marker = (it) => {
    const ic = isletIconKey(it);
    // 岛屿坐标以 BWiki 原版星海地图标注为准（starsea-icons.json）
    const pos = starseaIcons?.[it.name] || it;
    return `<button class="isle-marker ${isletKindClass(it)}${it.id === sel ? ' is-active' : ''}${it.late ? ' is-late' : ''}" type="button"
      data-map-sel="${it.id}" style="left:${pos.x}%;top:${pos.y}%" title="${esc(it.name)}">
      <i><img src="${STARSEA_ICON(ic)}" alt="" referrerpolicy="no-referrer"></i><b>${esc(it.name)}</b>${it.stars >= 3 ? '<s>★</s>' : ''}
    </button>`;
  };
  const gate = (g) => `<span class="isle-gate" style="left:${g.x}%;top:${g.y}%" title="${esc(g.label)}"><img src="${STARSEA_ICON('gate')}" alt="" referrerpolicy="no-referrer"><b>${esc(g.label)}</b></span>`;
  const station = r.station || [50, 50];
  panel.innerHTML = `${tabs}
    <div class="starsea-meta section">
      <span>${icon('users', 14)}初遇友邻：${(r.firstEncounters || []).map((n) => `<b>${esc(n)}</b>`).join(' · ')}</span>
      <span>${icon('leaf', 14)}常见材料：${(r.common || []).map((n) => `<b>${esc(n)}</b>`).join(' · ')}</span>
      ${r.unlockNote ? `<span class="muted">${icon('info', 13)}${esc(r.unlockNote)}</span>` : ''}
    </div>
    <div class="starsea-stage section" data-view="list">
      <div class="starsea-map st-pane" data-pane="map" style="aspect-ratio:${Number(r.ratio) || (r.width && r.height ? r.width / r.height : 1.05)}">
        <div class="starsea-map-canvas" data-map-canvas>
          <img src="${MAP_ART(r.id)}" alt="${esc(r.short || r.name)} 星图" draggable="false">
          <span class="isle-station" style="left:${station[0]}%;top:${station[1]}%" title="空间站"><img src="${STARSEA_ICON('station')}" alt="月亮空间站" referrerpolicy="no-referrer"></span>
          ${(r.gates || []).map(gate).join('')}
          ${all.map(marker).join('')}
        </div>
        <div class="starsea-legend">
          <span><i class="dot dot-open"></i>初始开放</span>
          <span><i class="dot dot-late"></i>探索解锁</span>
          <span><i class="dot dot-star"></i>★ 能量星屿</span>
        </div>
        <div class="starsea-zoom" aria-label="星图缩放">
          <button type="button" data-map-zoom="in" title="放大" aria-label="放大">+</button>
          <button type="button" data-map-zoom="out" title="缩小" aria-label="缩小">−</button>
          <button type="button" data-map-zoom="reset" title="重置视图" aria-label="重置视图">${icon('refresh', 13)}</button>
        </div>
      </div>
      <div class="starsea-side st-pane" data-pane="list">
        <div class="search-box" style="height:34px;margin-bottom:10px">${icon('search', 15)}<input id="map-query" type="search" value="${esc(state.mapQuery || '')}" placeholder="搜星屿、产出或生物" aria-label="搜索岛屿" style="font-size:12px"></div>
        <section class="starsea-group">
          <h3 class="starsea-group-title">${icon('check', 14)}初始开放 <span class="num muted">${open.length} 座</span></h3>
          <div class="isle-grid">${open.map((it) => isletCard(it, it.id === sel)).join('') || '<div class="empty">没有匹配的岛屿</div>'}</div>
        </section>
        <section class="starsea-group">
          <h3 class="starsea-group-title">${icon('lock', 14)}探索后解锁 <span class="num muted">${late.length} 座</span></h3>
          <div class="isle-grid">${late.map((it) => isletCard(it, it.id === sel)).join('') || '<div class="empty">没有匹配的岛屿</div>'}</div>
        </section>
      </div>
      <div class="starsea-detail-col st-pane" data-pane="island" hidden></div>
      <div class="starsea-codex-col st-pane" data-pane="codex" hidden></div>
    </div>
    <div class="notice-bar section">${icon('info', 14)}<span>岛屿图标与月亮空间站取自 BWiki 星海地图，星图与产出数据来自星布终端（xbgdtool.com）；点击岛屿右侧推出详情，点击物品继续展开图鉴。</span></div>`;
  const qInput = panel.querySelector('#map-query');
  if (qInput) {
    qInput.addEventListener('input', () => {
      state.mapQuery = qInput.value;
      const v = qInput.value.trim().toLowerCase();
      panel.querySelectorAll('.isle-card').forEach((c) => { c.hidden = Boolean(v) && !(c.getAttribute('data-zone-q') || '').toLowerCase().includes(v); });
    });
  }
  panel.querySelectorAll('img[src]').forEach((el) => {
    el.addEventListener('error', () => { try { const base = el.src.split(/_r=\d+/)[0]; el.src = `${base}${base.includes('?') ? '&' : '?'}_r=${Date.now() % 1000000}`; } catch { /* ignore */ } }, { once: true });
  });
  paintRarityMarks(panel);
  mountMapPanZoom(panel.querySelector('.starsea-map'));
  const imgNames = [];
  for (const it of (r?.islets || [])) imgNames.push(...(it.specialties || []), ...(it.plants || []), ...(it.flowers || []));
  ensureMapImgs(imgNames);
}

// ===== 星谷社区子板块：星空好友 / 社区活动 / 星球分享 / 邀请码 / 联机组队 =====
function renderFriendsPage() {
  return sanhaPageShell('星空好友', '友邻申请与好友互动入口');
}

function mountFriendsPage() {
  const panel = document.getElementById('sanha-panel');
  if (!panel) return;
  panel.innerHTML = `
    <div class="trade-grid">${[
      ['友邻申请大厅', '发布与浏览友邻申请信息', 'https://xbgd.sanha2333.cn/friend-request', 'users'],
      ['BWiki 友邻图鉴', '友邻资料、喜好与档案总览', 'https://wiki.biligame.com/xbgd/%E5%8F%8B%E9%82%BB%E5%9B%BE%E9%89%B4', 'book'],
      ['星谷互助 · 浇水', '与好友互相浇水领奖励', '#mutual', 'leaf'],
      ['联机组队', '查看当前组队房间', '#team', 'shuffle'],
    ].map(([name, desc, url, ic]) => `
      <a class="tool-card" href="${esc(url)}" ${String(url).startsWith('#') ? '' : 'target="_blank" rel="noopener noreferrer"'}>
        <span class="tool-ico">${icon(ic, 20)}</span>
        <span class="tool-body"><strong>${esc(name)}</strong><small>${esc(desc)}</small></span>
        ${icon(String(url).startsWith('#') ? 'arrowRight' : 'external', 15)}
      </a>`).join('')}</div>
    ${tradeSourceBar('星空好友', 'https://xbgd.sanha2333.cn/friend-request')}`;
}

function activityCard(it) {
  return `<div class="trade-card">
    <div class="tc-top"><span class="tc-name">${esc(it.title || '')}</span>
      ${it.link ? `<a class="btn btn-sm" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">${icon('external', 13)}前往</a>` : ''}</div>
    <div class="tc-meta">
      ${it.signup_time ? `<span>报名：${esc(it.signup_time)}</span>` : ''}
      ${it.start_time ? `<span>开始：${esc(it.start_time)}</span>` : ''}
      ${it.end_time ? `<span>结束：${esc(it.end_time)}</span>` : ''}
    </div>
  </div>`;
}

async function mountActivitiesPage() {
  const panel = document.getElementById('sanha-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  try {
    const d = await sanhaGetCached('/api/activities?limit=20');
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = `
      <div class="trade-grid">${(d?.items || []).map(activityCard).join('') || '<div class="empty">暂无社区活动</div>'}</div>
      ${tradeSourceBar('社区活动', 'https://xbgd.sanha2333.cn')}`;
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

function inviteCard(it) {
  const names = { team_up: '联机组队' };
  return `<div class="trade-card">
    <div class="tc-top"><span class="tc-crop">${esc(names[it.activity] || it.activity || '邀请码')}</span>
      ${it.url ? `<a class="btn btn-sm" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${icon('external', 13)}打开</a>` : ''}</div>
    ${it.code ? `<div class="tc-code"><button class="code-chip" type="button" data-copy="${esc(it.code)}" title="复制邀请码"><span class="code-value">${esc(it.code)}</span>${icon('copy', 12)}</button></div>` : ''}
    <div class="tc-meta"><time class="num">${esc(formatTime(it.created_at))}</time></div>
  </div>`;
}

async function mountInvitePage() {
  const panel = document.getElementById('sanha-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  try {
    const d = await sanhaGetCached('/api/invites?limit=20');
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = `
      <div class="trade-grid">${(d?.items || []).map(inviteCard).join('') || '<div class="empty">暂无邀请码</div>'}</div>
      ${tradeSourceBar('邀请码', 'https://xbgd.sanha2333.cn')}`;
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

function renderPlanetPage() {
  return `<div class="shop-view">
    <div class="page-head"><h1 class="page-title">星球分享</h1><p class="page-sub">星布终端 · 玩家星球展示与社区分享</p></div>
    <div class="trade-state" style="padding:40px 16px">${icon('globe', 20)}<span>星球分享在星布终端星球页提供</span>
      <a class="btn btn-primary btn-sm" href="https://xbgdtool.com/planet/" target="_blank" rel="noopener noreferrer">${icon('external', 14)}打开星球分享</a></div>
    <div class="trade-grid">${[
      ['星谷社区动态', '查看玩家分享的菜价与动态', '#community', 'globe'],
    ].map(([name, desc, url, ic]) => `
      <a class="tool-card" href="${esc(url)}">
        <span class="tool-ico">${icon(ic, 20)}</span>
        <span class="tool-body"><strong>${esc(name)}</strong><small>${esc(desc)}</small></span>
        ${icon('arrowRight', 15)}
      </a>`).join('')}</div>
  </div>`;
}

function renderTeamPage() {
  return sanhaPageShell('联机组队', '星光小站 · 当前组队房间');
}

async function mountTeamPage() {
  const panel = document.getElementById('sanha-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  try {
    const d = await sanhaGetCached('/api/team-up?limit=20');
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = `
      <div class="trade-grid">${(d?.items || []).map(teamCard).join('') || '<div class="empty">暂无组队房间</div>'}</div>
      ${tradeSourceBar('联机组队', 'https://xbgd.sanha2333.cn')}`;
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

const FEED_NAMES = {  vegetable_price: '今日菜价', consignment: '格连商店', wanted: '求购物品', ranking: '巨物排行',
  announcement: '公告', team_up: '组队', water: '互助', capture: '捕获', guide: '攻略',
};

function feedCard(it) {
  return `<a class="trade-card is-link" href="https://xbgd.sanha2333.cn/community" target="_blank" rel="noopener noreferrer">
    <div class="tc-top"><span class="tc-name">${esc(it.title || '')}</span>${it.related_value != null ? `<span class="tc-price"><b class="num">${esc(String(it.related_value))}</b><i>${esc(it.related_name || '')}</i></span>` : ''}</div>
    ${tradeMetaRow({ author: it.author_name || '', code: it.star_code || '', time: formatTime(it.published_at), extra: `<span class="tc-likes num">♥ ${Number(it.likes) || 0}</span>` })}
  </a>`;
}

async function mountCommunityPage() {
  const panel = document.getElementById('sanha-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  try {
    const d = await sanhaGetCached('/api/home/feed?limit=8');
    if (seq !== state.sanhaSeq) return;
    const sections = d?.sections || {};
    const html = Object.entries(sections).map(([key, sec]) => {
      const items = (sec?.items || []).slice(0, 8);
      if (!items.length) return '';
      return `<section class="section"><h2 class="panel-title" style="margin-bottom:12px">${esc(FEED_NAMES[key] || key)}</h2>
        <div class="trade-grid">${items.map(feedCard).join('')}</div></section>`;
    }).join('');
    panel.innerHTML = html || '<div class="empty">暂无社区动态</div>';
    panel.querySelectorAll('img[src]').forEach((el) => { try { window.ImgWhite?.enhance(el); } catch { /* ignore */ } });
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

const TOOLS_LIST = [
  // 六个星布终端工具；谷地工坊等内置于星布终端，此处提供入口（终端内打开）
  ['谷地工坊', '浏览器地图编辑器：先规划再进游戏搭建', 'https://xbgdtool.com/planet/', 'map'],
  ['布谷小调', '星布谷地音乐盒与乐曲工具', 'https://xbgdtool.com/desktop/', 'zap'],
  ['花果布局规划', '花田杂交布局推演助手', 'https://www.taptap.cn/tools/38524', 'leaf'],
  ['地砖画生成器', '用家具地砖拼出像素画', 'https://xbgdtool.com/desktop/', 'grid'],
  ['种星乐事', '种星日常趣事与玩法记录', 'https://xbgdtool.com/desktop/', 'star'],
  ['星布终端', '星布谷地玩家全能终端（含全部工具）', 'https://xbgdtool.com/desktop/', 'sliders'],
];

function renderToolsPage() {
  return `<div class="shop-view">
    <div class="page-head"><h1 class="page-title">社区工具</h1><p class="page-sub">星光小站与 BWiki 的在线工具入口</p></div>
    <div class="trade-grid">${TOOLS_LIST.map(([name, desc, url, ic]) => `
      <a class="tool-card" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
        <span class="tool-ico">${icon(ic, 20)}</span>
        <span class="tool-body"><strong>${esc(name)}</strong><small>${esc(desc)}</small></span>
        ${icon('external', 15)}
      </a>`).join('')}</div>
  </div>`;
}

// ===== 安卓端「工具」页：移动端工具聚合入口（星谷交易 / 星谷社区 / 星布终端 / 图鉴实用工具） =====
const HUB_GROUPS = [
  {
    title: '星谷交易', note: '星光小站 · 公开数据', icon: 'store',
    items: [
      ['今日菜价', '按作物分列的最高价与报价', '#shop', 'leaf', { tradeTab: 'vegetable' }],
      ['格连商店', '物品目录与星空码', '#shop', 'store', { tradeTab: 'gelian' }],
      ['寄售物品', '玩家寄售列表', '#shop', 'tag', { tradeTab: 'consignment' }],
      ['求购物品', '玩家求购需求', '#shop', 'search', { tradeTab: 'wanted' }],
    ],
  },
  {
    title: '星谷社区', note: '星光小站 · 互助与社交', icon: 'globe',
    items: [
      ['星谷互助', '浇水互助与组队进度', '#mutual', 'users', {}],
      ['星谷社区', '玩家社区动态', '#community', 'globe', {}],
      ['巨物排行榜', '本周巨物捕获排行', '#ranking', 'star', {}],
      ['星空好友', '友邻申请与好友入口', '#friends', 'users', {}],
      ['社区活动', '活动报名与时间表', '#activities', 'bell', {}],
      ['邀请码', '联机邀请码一键复制', '#invite', 'tag', {}],
      ['联机组队', '当前组队房间', '#team', 'shuffle', {}],
      ['星球分享', '星布谷地星球展示', '#planet', 'globe', {}],
    ],
  },
  {
    title: '星布终端', note: '星布谷地玩家终端', icon: 'sliders',
    items: [
      ['兑换码', '国服 / 国际服福利码一键复制', '#redeem', 'tag', {}],
      ['星海地图', '星屿分布与岛屿图鉴', '#maps', 'map', {}],
      ['服装试穿', '672 件服饰 / 43 套套装自绘试穿', '#fitting', 'shirt', {}],
      ['社区工具', '星布终端六件工具', '#tools', 'sliders', {}],
    ],
  },
  {
    title: '实用工具', note: '东挽枝工具站', icon: 'leaf',
    items: [
      ['种花规划器', '五大金花杂交最优摆阵', '#wiki/page/' + encodeURIComponent('种花规划器'), 'leaf', {}],
      ['焕彩果王', '围花摆阵与成果图库', '#wiki/page/' + encodeURIComponent('焕彩果王'), 'star', {}],
    ],
  },
  {
    title: '更多', note: '攻略与站点', icon: 'book',
    items: [
      ['攻略库', '玩法攻略与图文指南', '#guides', 'book', {}],
      ['外部站点', '常用外部站点导航', '#links', 'link', {}],
      ['站点公告', '官方公告与维护信息', '#notices', 'bell', {}],
    ],
  },
];

function renderHubPage() {
  return `<div class="hub-view">
    <div class="page-head"><h1 class="page-title">工具</h1><p class="page-sub">星谷交易、星谷社区、星布终端与实用工具快捷入口</p></div>
    ${HUB_GROUPS.map((g) => `<section class="hub-group">
      <div class="hub-group-head"><h2>${icon(g.icon, 16)}${esc(g.title)}</h2><span>${esc(g.note)}</span></div>
      <div class="hub-grid">${g.items.map(([name, desc, href, ic, extra]) => `<a class="hub-card" href="${esc(href)}" ${extra?.tradeTab ? `data-trade-tab="${esc(extra.tradeTab)}"` : ''}>
        <span class="hub-ico">${icon(ic, 20)}</span>
        <span class="hub-body"><strong>${esc(name)}</strong><small>${esc(desc)}</small></span>
        ${icon('chevronRight', 14)}
      </a>`).join('')}</div>
    </section>`).join('')}
  </div>`;
}

function renderGuides() {
  const cats = ['全部', ...new Set((state.config.guides || []).map((g) => g.category || '攻略'))];
  if (!cats.includes(state.guideCategory)) state.guideCategory = '全部';
  let list = state.config.guides || [];
  if (state.guideCategory !== '全部') list = list.filter((g) => (g.category || '攻略') === state.guideCategory);
  list = [...list].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  return `${pageHead('guides')}
    <div class="chips chip-seg section">${cats.map((c) => `<button class="chip ${state.guideCategory === c ? 'is-active' : ''}" type="button" data-guide-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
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

function renderGuideDetailBody(g) {
  const img = guideImage(g);
  return `<article class="article">
      <div class="row"><span class="tag tag-primary">${esc(g.category || '攻略')}</span><time class="muted num" style="font-size:12px">更新于 ${esc(formatTime(g.updatedAt))}</time></div>
      <h1 style="margin-top:16px">${esc(g.title)}</h1>
      ${g.summary ? `<p class="article-lead">${esc(g.summary)}</p>` : ''}
      ${img.url ? `<div class="article-cover"><img src="${esc(img.url)}" alt="${esc(g.title)}"></div>${img.caption ? `<p class="article-caption">${esc(img.caption)}</p>` : ''}` : ''}
      <div class="prose">${renderProse(g.body)}</div>
      ${(g.tags || []).length ? `<div class="chips" style="margin-top:24px">${g.tags.map((t) => `<button class="chip" type="button" data-search-term="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
    </article>`;
}

// 攻略主从分栏：列表收窄居左，点击左侧条目右侧详情同步切换
function renderGuidesSplit(id) {
  const guides = state.config.guides || [];
  const g = guides.find((x) => x.id === id) || null;
  const cats = ['全部', ...new Set(guides.map((x) => x.category || '攻略'))];
  if (!cats.includes(state.guideCategory)) state.guideCategory = '全部';
  let list = guides;
  if (state.guideCategory !== '全部') list = list.filter((x) => (x.category || '攻略') === state.guideCategory);
  return `<div class="guides-split">
    <aside class="guides-side">
      <div class="chips chip-seg guides-cats">${cats.map((c) => `<button class="chip ${state.guideCategory === c ? 'is-active' : ''}" type="button" data-guide-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="guides-list">${list.map((x) => `
        <a class="guides-item ${x.id === g?.id ? 'is-active' : ''}" href="#guide/${encodeURIComponent(x.id || '')}">
          <span class="guides-item-title">${esc(x.title)}</span>
          <span class="guides-item-meta">${esc(x.category || '攻略')}${x.featured ? ' · 精选' : ''}</span>
        </a>`).join('') || '<div class="home-flat-empty">暂无攻略。</div>'}</div>
    </aside>
    <section class="guides-detail">
      ${g ? `<div class="sub-back-row"><button class="back-btn" type="button" data-app-back>${icon('arrowLeft', 15)}返回攻略列表</button></div>${renderGuideDetailBody(g)}` : '<div class="empty">从左侧选择一篇攻略查看详情。</div>'}
    </section>
  </div>`;
}

function renderGallery() {
  const images = [...(state.config.images || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  return `${pageHead('gallery')}${images.length ? `<div class="grid grid-2">${images.map((im) => `
    <div class="gallery-card"><div class="gallery-media"><img src="${esc(safeUrl(im.url, true))}" alt="${esc(im.title)}" loading="lazy"></div>
    <div class="gallery-info"><div class="gallery-title">${esc(im.title)}</div>${im.caption ? `<div class="gallery-caption">${esc(im.caption)}</div>` : ''}</div></div>`).join('')}</div>` : '<div class="empty">暂无配图。</div>'}`;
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

// ===== 搜索：本地索引（图鉴入口 / 攻略 / 商店 / 站点 / 公告）+ BWiki 图鉴实时检索 =====
const SEARCH_KINDS = [
  { id: 'all', label: '全部' },
  { id: 'wiki', label: '图鉴' },
  { id: 'guide', label: '攻略' },
  { id: 'item', label: '物品 / 星空码' },
  { id: 'link', label: '站点' },
  { id: 'image', label: '图集' },
  { id: 'notice', label: '公告' },
];
const wikiSearchMemo = new Map();
function fetchWikiResults(rawQuery, cb) {
  const key = String(rawQuery || '').trim();
  if (!key) { cb([]); return; }
  if (wikiSearchMemo.has(key)) { cb(wikiSearchMemo.get(key)); return; }
  searchWikiPages(key, 8).then((list) => {
    wikiSearchMemo.set(key, list);
    if (wikiSearchMemo.size > 80) wikiSearchMemo.delete(wikiSearchMemo.keys().next().value);
    cb(list);
  }).catch(() => cb([]));
}
function resultKindIcon(kind) {
  return kind === 'wiki' ? 'book' : kind === 'item' ? 'tag' : kind === 'guide' ? 'book' : kind === 'link' ? 'link' : kind === 'image' ? 'image' : 'bell';
}
function searchCardHtml(r, idx, q, openAttr, extraClass = '') {
  const img = r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentElement.classList.add('no-img');this.remove()">` : '';
  const prio = state.searchPriority === 'wiki' ? 'wiki' : 'recipe';
  const isRecipeResult = r.kind === 'wiki' && r.isRecipe;
  const label = isRecipeResult ? (prio === 'recipe' ? '菜谱' : '图鉴') : (r.label || '结果');
  let factList;
  if (isRecipeResult) factList = prio === 'recipe' ? (r.recipeExtra || []) : (r.wikiExtra || r.extra || []);
  else factList = r.extra || [];
  const facts = factList.map((f) => {
    if (Array.isArray(f.items)) {
      const items = f.items.map((it) => `<span class="sr-fact-item">${it.img
        ? `<img src="${esc(it.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
        : icon(r.icon || 'tag', 12)}<em>${esc(it.name)}${it.count ? `×${esc(it.count)}` : ''}</em></span>`).join('');
      return `<span class="sr-fact sr-fact-rich"><i>${esc(f.label)}</i><span class="sr-fact-items">${items}</span></span>`;
    }
    return `<span class="sr-fact"><i>${esc(f.label)}</i>${esc(f.value)}</span>`;
  }).join('');
  return `<button type="button" class="search-result${extraClass ? ` ${extraClass}` : ''}" ${openAttr}="${idx}">
    <span class="sr-thumb">${img || icon(r.icon || resultKindIcon(r.kind), 20)}</span>
    <span class="sr-body">
      <span class="sr-line"><span class="sr-title">${highlight(r.title, q)}</span><span class="sr-tag">${esc(label)}</span></span>
      ${r.subtitle ? `<span class="sr-sub">${highlight(r.subtitle, q)}</span>` : ''}
      ${facts ? `<span class="sr-facts">${facts}</span>` : ''}
    </span>
    ${r.external ? icon('external', 14) : icon('chevronRight', 14)}
  </button>`;
}
function mergeSearchResults(local, wiki) {
  const imgByTitle = new Map();
  for (const r of local) if (r.image && !imgByTitle.has(r.title)) imgByTitle.set(r.title, r.image);
  const enrichedWiki = wiki.map((r) => (r.image || !imgByTitle.has(r.title) ? r : { ...r, image: imgByTitle.get(r.title) }));
  const seen = new Set();
  const merged = [...local, ...enrichedWiki].filter((r) => {
    const k = `${r.kind}|${r.href}|${r.title}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // 搜索优先级：优先菜谱时菜谱结果置顶，优先图鉴时图鉴结果置顶
  const prio = state.searchPriority === 'wiki' ? 'wiki' : 'recipe';
  const rank = (r) => {
    if (r.kind === 'wiki') {
      if (r.isRecipe) return prio === 'recipe' ? 0 : 2;
      return prio === 'wiki' ? 0 : 2;
    }
    return 1;
  };
  return merged.map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map((x) => x.r);
}
function enhanceSearchImgs(scope) {
  if (!window.ImgWhite || !scope) return;
  scope.querySelectorAll('.sr-thumb img, .sr-fact-item img').forEach((el) => {
    try { window.ImgWhite.enhance(el); } catch { /* ignore */ }
  });
}
function computeSearchPageResults() {
  const q = state.searchPage.q.trim();
  if (!q) return [];
  const local = searchIndex(state.index, q, 60);
  const wiki = state.searchPage.wiki && state.searchPage.wiki.q === q ? state.searchPage.wiki.list || [] : [];
  const merged = mergeSearchResults(local, wiki);
  return state.searchPage.kind === 'all' ? merged : merged.filter((r) => r.kind === state.searchPage.kind);
}

function paintSearchPageResults() {
  const host = document.getElementById('search-page-results');
  if (!host) return;
  const q = state.searchPage.q.trim();
  const results = computeSearchPageResults();
  state.searchPage.results = results;
  if (!q) {
    host.innerHTML = '<div class="empty">输入关键词开始搜索，支持图鉴、攻略、物品、星空码、站点与公告。</div>';
    return;
  }
  const wikiKnown = state.searchPage.wiki && state.searchPage.wiki.q === q;
  if (!results.length) {
    host.innerHTML = wikiKnown
      ? '<div class="empty">没有匹配的结果，试试其他关键词或更换分类。</div>'
      : '<div class="empty">正在搜索图鉴与全站内容…</div>';
  } else {
    host.innerHTML = results.map((r, idx) => searchCardHtml(r, idx, q, 'data-search-open')).join('');
    enhanceSearchImgs(host);
  }
  if (!wikiKnown) {
    const seq = ++state.searchPage.wikiSeq;
    fetchWikiResults(q, (list) => {
      if (seq !== state.searchPage.wikiSeq || state.searchPage.q.trim() !== q) return;
      state.searchPage.wiki = { q, list };
      if (state.section === 'search' && !state.floatSearch) paintSearchPageResults();
    });
  }
}

function renderSearchPage() {
  const chips = SEARCH_KINDS.map((k) => `<button class="chip ${state.searchPage.kind === k.id ? 'is-active' : ''}" type="button" data-search-page-kind="${k.id}">${k.label}</button>`).join('');
  return `
    <div class="page-head"><h1 class="page-title">搜索</h1><p class="page-sub">全站内容检索：布谷图鉴、攻略、物品、星空码、站点与公告</p></div>
    <div class="search-box section" style="width:100%;height:44px">
      ${icon('search', 16)}
      <input data-search-page-q type="search" autocomplete="off" value="${esc(state.searchPage.q)}" placeholder="搜索图鉴、攻略、物品、星空码…" aria-label="搜索内容" />
    </div>
    <div class="chips section" id="search-page-kinds">${chips}</div>
    <div class="stack" id="search-page-results"></div>`;
}

// ===== 安卓悬浮窗搜索面板（?floatsearch=1）：搜索框 + 实时结果，长按放大镜拖动整个搜索框 =====
function renderFloatSearchShell() {
  return `<div class="fs-root" data-fs-root>
    <div class="fs-bar">
      <button class="fs-btn fs-drag" type="button" data-fs-drag aria-label="拖动移动搜索框" title="按住拖动移动搜索框">${icon('move', 17)}</button>
      <input class="fs-input" data-fs-input type="search" autocomplete="off" enterkeyhint="search" placeholder="搜索图鉴、攻略、物品、星空码…" aria-label="搜索" />
      <button class="fs-clear" type="button" data-fs-clear aria-label="清空" hidden>${icon('close', 13)}</button>
      <button class="fs-btn fs-search-btn" type="button" data-fs-search aria-label="搜索（长按拖动窗口）" title="点击搜索 · 长按拖动">${icon('search', 19)}</button>
      <button class="fs-btn" type="button" data-fs-expand aria-label="切换为手机模式" title="切换为手机模式">${icon('expandDiag', 17)}</button>
      <button class="fs-btn" type="button" data-fs-collapse aria-label="缩小为悬浮球" title="缩小">${icon('collapseDiag', 17)}</button>
      <button class="fs-btn" type="button" data-fs-close aria-label="关闭悬浮窗" title="关闭">${icon('close', 17)}</button>
    </div>
    <div class="fs-results" data-fs-results hidden></div>
    <div class="fs-resize" data-fs-resize hidden aria-hidden="true"><span></span></div>
  </div>`;
}

function computeFloatResults(q) {
  if (!q) return [];
  const local = searchIndex(state.index, q, 30);
  const wiki = state.floatSearchWiki && state.floatSearchWiki.q === q ? state.floatSearchWiki.list || [] : [];
  return mergeSearchResults(local, wiki).slice(0, 36);
}

function paintFloatSearchResults() {
  const host = document.querySelector('[data-fs-results]');
  const root = document.querySelector('[data-fs-root]');
  const resize = document.querySelector('[data-fs-resize]');
  if (!host || !root) return;
  const q = state.floatSearchQuery.trim();
  const clearBtn = document.querySelector('[data-fs-clear]');
  if (clearBtn) clearBtn.hidden = !q;
  if (!q) {
    host.hidden = true;
    if (resize) resize.hidden = true;
    host.innerHTML = '';
    state.floatSearchResults = [];
    state.floatSearchHeightOverride = null;
    requestAnimationFrame(() => window.XbgdSearch?.setHeight?.(62));
    return;
  }
  const results = computeFloatResults(q);
  state.floatSearchResults = results;
  host.hidden = false;
  if (resize) resize.hidden = false;
  host.innerHTML = results.length
    ? results.map((r, idx) => searchCardHtml(r, idx, q, 'data-fs-open', 'fs-result')).join('')
    : '<div class="fs-empty">没有找到相关内容，试试其他关键词</div>';
  enhanceSearchImgs(host);
  // 默认展开高度按档位（2/4/6 个词条）估算；用户拖动后以拖动值为准；超出部分在结果区内上下滚动
  requestAnimationFrame(() => {
    let target;
    if (state.floatSearchHeightOverride != null) {
      target = state.floatSearchHeightOverride;
    } else {
      const tier = state.floatSearchTier || 4;
      const CARD_H = 86;
      target = 62 + Math.max(1, Math.min(results.length || 1, tier)) * CARD_H + 14;
    }
    window.XbgdSearch?.setHeight?.(Math.round(Math.min(Math.max(target, 84), 560)));
  });
  if (!(state.floatSearchWiki && state.floatSearchWiki.q === q)) {
    const seq = ++state.floatSearchWikiSeq;
    fetchWikiResults(q, (list) => {
      if (seq !== state.floatSearchWikiSeq || state.floatSearchQuery.trim() !== q) return;
      state.floatSearchWiki = { q, list };
      paintFloatSearchResults();
    });
  }
}

function mountFloatSearch() {
  const input = document.querySelector('[data-fs-input]');
  if (!input) return;
  const root = document.querySelector('[data-fs-root]');
  const clearBtn = document.querySelector('[data-fs-clear]');
  const searchBtn = document.querySelector('[data-fs-search]');
  const resize = document.querySelector('[data-fs-resize]');
  try { state.floatSearchTier = Number(window.XbgdSearch?.getResultsTier?.()) || 4; } catch { /* ignore */ }
  state.floatSearchHeightOverride = null;
  setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 180);

  let inputTimer = 0;
  input.addEventListener('input', () => {
    state.floatSearchQuery = input.value || '';
    state.floatSearchHeightOverride = null;
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => paintFloatSearchResults(), 160);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); performFloatSearch(); }
  });
  clearBtn?.addEventListener('click', () => {
    input.value = '';
    state.floatSearchQuery = '';
    paintFloatSearchResults();
    input.focus();
  });

  // 电脑端：搜索框旁四向箭头按钮按住拖动，直接移动悬浮搜索窗口
  const dragBtn = document.querySelector('[data-fs-drag]');
  if (dragBtn) {
    let dragging = false, lastSX = 0, lastSY = 0, pendX = 0, pendY = 0, rafId = 0;
    const flushDrag = () => {
      rafId = 0;
      const dx = pendX;
      const dy = pendY;
      pendX = 0; pendY = 0;
      if (dx || dy) window.XbgdSearch?.dragBy?.(dx, dy);
    };
    dragBtn.addEventListener('pointerdown', (e) => {
      if (!window.XbgdSearch?.dragBy) return;
      e.preventDefault();
      dragging = true;
      pendX = 0; pendY = 0;
      lastSX = e.screenX !== undefined ? e.screenX : e.clientX;
      lastSY = e.screenY !== undefined ? e.screenY : e.clientY;
      dragBtn.classList.add('is-dragging');
      try { dragBtn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    dragBtn.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const sx = e.screenX !== undefined ? e.screenX : e.clientX;
      const sy = e.screenY !== undefined ? e.screenY : e.clientY;
      const dx = sx - lastSX;
      const dy = sy - lastSY;
      if (dx || dy) {
        lastSX = sx; lastSY = sy;
        pendX += dx; pendY += dy;
        if (!rafId) rafId = requestAnimationFrame(flushDrag);
      }
      e.preventDefault();
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      if (rafId) cancelAnimationFrame(rafId);
      flushDrag();
      dragBtn.classList.remove('is-dragging');
    };
    dragBtn.addEventListener('pointerup', endDrag);
    dragBtn.addEventListener('pointercancel', endDrag);
    dragBtn.addEventListener('lostpointercapture', endDrag);
    dragBtn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // 搜索按钮：点击搜索；移动端长按拖动整个搜索框（电脑端改用搜索框左侧四向箭头按钮拖动窗口）
  searchBtn?.addEventListener('click', () => performFloatSearch());
  searchBtn?.addEventListener('contextmenu', (e) => e.preventDefault());
  if (!window.desktopBridge) {
    let pressTimer = 0, longPressed = false, dragging = false, lastSX = 0, lastSY = 0, suppressClick = false;
    const stopDrag = () => {
      clearTimeout(pressTimer);
      if (dragging) {
        dragging = false;
        searchBtn.classList.remove('is-dragging');
      }
      longPressed = false;
    };
    searchBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      longPressed = false; dragging = false;
      lastSX = e.screenX !== undefined ? e.screenX : e.clientX;
      lastSY = e.screenY !== undefined ? e.screenY : e.clientY;
      try { searchBtn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      pressTimer = setTimeout(() => {
        longPressed = true; dragging = true;
        searchBtn.classList.add('is-dragging');
        try { navigator.vibrate?.(15); } catch { /* ignore */ }
      }, 300);
    });
    searchBtn?.addEventListener('pointermove', (e) => {
      if (!longPressed) return;
      const sx = e.screenX !== undefined ? e.screenX : e.clientX;
      const sy = e.screenY !== undefined ? e.screenY : e.clientY;
      const dx = sx - lastSX;
      const dy = sy - lastSY;
      if (dx || dy) {
        lastSX = sx; lastSY = sy;
        window.XbgdSearch?.dragBy?.(dx, dy);
      }
      e.preventDefault();
    });
    const endPointer = () => {
      clearTimeout(pressTimer);
      if (longPressed) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 60);
      }
      stopDrag();
    };
    searchBtn?.addEventListener('pointerup', endPointer);
    searchBtn?.addEventListener('pointercancel', endPointer);
    searchBtn._suppressClick = () => suppressClick;
  }

  // 结果区底部把手：拖动调节展开高度
  let rStartSY = 0, rStartH = 0, rDragging = false;
  resize?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    rDragging = true;
    rStartSY = e.screenY !== undefined ? e.screenY : e.clientY;
    rStartH = Number(window.XbgdSearch?.getHeight?.()) || root.offsetHeight || 84;
    try { resize.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  resize?.addEventListener('pointermove', (e) => {
    if (!rDragging) return;
    const sy = e.screenY !== undefined ? e.screenY : e.clientY;
    const h = Math.round(Math.min(560, Math.max(84, rStartH + (sy - rStartSY))));
    state.floatSearchHeightOverride = h;
    window.XbgdSearch?.setHeight?.(h);
    e.preventDefault();
  });
  const endResize = () => { rDragging = false; };
  resize?.addEventListener('pointerup', endResize);
  resize?.addEventListener('pointercancel', endResize);

  document.querySelector('[data-fs-expand]')?.addEventListener('click', () => {
    if (window.desktopBridge) {
      const q = (input.value || '').trim();
      if (q) window.XbgdSearch?.searchExpand?.(q); else window.XbgdSearch?.expand?.();
      return;
    }
    window.XbgdSearch?.expand?.();
  });
  document.querySelector('[data-fs-collapse]')?.addEventListener('click', () => {
    if (window.desktopBridge) {
      // 电脑端无悬浮球：缩小即收起结果列表，回到搜索栏
      input.value = '';
      state.floatSearchQuery = '';
      state.floatSearchHeightOverride = null;
      paintFloatSearchResults();
      input.focus();
      return;
    }
    window.XbgdSearch?.collapse?.();
  });
  document.querySelector('[data-fs-close]')?.addEventListener('click', () => window.XbgdSearch?.close?.());
  document.querySelector('[data-fs-results]')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-fs-open]');
    if (!btn) return;
    const r = state.floatSearchResults[Number(btn.dataset.fsOpen)];
    if (!r) return;
    if (r.external) window.XbgdSearch?.openUrl?.(r.external);
    else window.XbgdSearch?.openResult?.(r.href || '#home');
  });
  requestAnimationFrame(() => window.XbgdSearch?.setHeight?.(62));
}

function performFloatSearch() {
  const input = document.querySelector('[data-fs-input]');
  const q = (input?.value || '').trim();
  state.floatSearchQuery = input?.value || '';
  paintFloatSearchResults();
  if (q) window.XbgdSearch?.searchExpand?.(q);
  else input?.focus();
}

// ===== 设置页（Dock 入口）：分组列表，无多层卡片 =====
function paintSettingsMotion() {
  const host = document.getElementById('settings-motion');
  if (!host || !window.MotionPrefs) return;
  const p = MotionPrefs.get();
  host.innerHTML = `
    <div class="settings-row"><span class="row-label">${icon('zap', 16)}动画总开关</span>
      <button class="switch ${p.enabled && !p.reduceEffective ? 'is-on' : ''}" type="button" data-motion-toggle aria-label="动画总开关"></button></div>
    <div class="settings-row"><span class="row-label">动态强度</span>
      <span class="chips">${['simple', 'standard', 'rich'].map((v) => `<button class="chip ${p.intensity === v ? 'is-active' : ''}" type="button" data-motion-intensity="${v}">${v === 'simple' ? '简洁' : v === 'standard' ? '标准' : '丰富'}</button>`).join('')}</span></div>
    <div class="settings-row"><span class="row-label">动画速度 <span class="num muted">${p.speed.toFixed(1)}x</span></span>
      <input data-motion-speed type="range" min="0.5" max="2" step="0.1" value="${p.speed}" style="width:140px;accent-color:var(--primary)" /></div>
    <div class="settings-row"><span class="row-label">${icon('accessibility', 16)}减弱动态效果</span>
      <button class="switch ${p.reduceEffective ? 'is-on' : ''}" type="button" data-motion-reduce aria-label="减弱动态效果"></button></div>
    <div class="settings-row"><span class="row-label">预览</span>
      <button class="btn btn-sm" type="button" data-motion-preview>播放示例动画</button></div>`;
}

function normalizeShortcutKey(e) {
  const k = String(e.key || '');
  if (/^[a-zA-Z]$/.test(k)) return k.toUpperCase();
  if (/^[0-9]$/.test(k)) return k;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(k)) return k;
  const named = {
    ' ': 'Space', Spacebar: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace',
    Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  };
  if (named[k]) return named[k];
  const sym = { '`': '`', '-': '-', '=': '=', '[': '[', ']': ']', '\\': '\\', ';': ';', "'": "'", ',': ',', '.': '.', '/': '/', '+': 'Plus' };
  return sym[k] || '';
}

function renderSettingsPage() {
  const theme = state.config.theme || 'light';
  const isAndroid = Boolean(window.XbgdAndroid);
  const isDesktop = Boolean(window.desktopBridge);
  const releaseUrl = 'https://github.com/cookiess214/BoogoToolbox/releases';
  let ballSize = 48, ballOpacity = 100, overlayOpacity = 100, searchOpacity = 100, resultsTier = 4;
  if (isAndroid) {
    try {
      const s = Number(window.XbgdAndroid.getBallSize?.());
      const o = Number(window.XbgdAndroid.getBallOpacity?.());
      const oo = Number(window.XbgdAndroid.getOverlayOpacity?.());
      const so = Number(window.XbgdAndroid.getSearchOpacity?.());
      const t = Number(window.XbgdAndroid.getResultsTier?.());
      if (Number.isFinite(s) && s > 0) ballSize = s;
      if (Number.isFinite(o) && o > 0) ballOpacity = o;
      if (Number.isFinite(oo) && oo > 0) overlayOpacity = oo;
      if (Number.isFinite(so) && so > 0) searchOpacity = so;
      if (t === 2 || t === 4 || t === 6) resultsTier = t;
    } catch { /* ignore */ }
  }
  return `
    <div class="page-head"><h1 class="page-title">设置</h1><p class="page-sub">外观、动画、悬浮窗与数据偏好</p></div>
    <div class="settings-group"><div class="settings-group-title">${icon('palette', 15)}外观</div>
      <div class="settings-row"><span class="row-label">主题</span>
        <span class="chips">
          <button class="chip ${theme === 'light' ? 'is-active' : ''}" type="button" data-set-theme="light">浅色</button>
          <button class="chip ${theme === 'dark' ? 'is-active' : ''}" type="button" data-set-theme="dark">深色</button>
          <button class="chip ${theme === 'auto' ? 'is-active' : ''}" type="button" data-set-theme="auto">跟随系统</button>
        </span></div>
      <div class="settings-row"><span class="row-label">界面风格</span>
        <span class="chips">${UI_STYLES.map(([v, label]) => `<button class="chip ${state.uiStyle === v ? 'is-active' : ''}" type="button" data-set-ui-style="${v}">${label}</button>`).join('')}</span></div>
      ${state.uiStyle === 'game' ? '' : `<div class="settings-row"><span class="row-label">强调色</span>
        <span class="chips">${ACCENTS.map(([v, label]) => `<button class="chip ${state.accent === v ? 'is-active' : ''}" type="button" data-set-accent="${v}">${label}</button>`).join('')}</span></div>`}
      <p class="field-hint">界面风格：原版为当前棕金界面（支持主题与强调色）；游戏风格复刻《星布谷地》游戏内手绘奶油配色、深棕胶囊按钮、粗描边图标与星星底纹，并随主题切换浅色 / 夜间配色。</p>
    </div>
    ${isDesktop ? `
    <div class="settings-group"><div class="settings-group-title">${icon('panel', 15)}界面布局</div>
      <div class="settings-row"><span class="row-label">右侧固定栏</span>
        <span class="chips">
          <button class="chip ${state.sidePane === 'fixed' ? 'is-active' : ''}" type="button" data-set-side-pane="fixed">固定显示</button>
          <button class="chip ${state.sidePane === 'auto' ? 'is-active' : ''}" type="button" data-set-side-pane="auto">自动隐藏（小白线唤出）</button>
          <button class="chip ${state.sidePane === 'hide' ? 'is-active' : ''}" type="button" data-set-side-pane="hide">隐藏（游戏按钮悬浮）</button>
        </span></div>
      ${(() => { const ap = getAutoSidePrefs(); return `
      <div class="settings-row"><span class="row-label">自动隐藏 · 弹出停留时间</span>
        <span class="inline-range"><input data-side-auto-hold type="range" min="150" max="2500" step="50" value="${ap.hold}" aria-label="自动隐藏弹出停留时间" style="width:150px;accent-color:var(--primary)" /><b class="num" data-side-auto-hold-val>${(ap.hold / 1000).toFixed(2)} 秒</b></span></div>
      <div class="settings-row"><span class="row-label">自动隐藏 · 弹出速度</span>
        <span class="inline-range"><input data-side-auto-speed type="range" min="180" max="1000" step="20" value="${ap.speed}" aria-label="自动隐藏弹出速度" style="width:150px;accent-color:var(--primary)" /><b class="num" data-side-auto-speed-val>${(ap.speed / 1000).toFixed(2)} 秒</b></span></div>`; })()}
      <p class="field-hint">固定显示时软件分为可滚动左栏与固定右栏；自动隐藏时右栏默认收成右边缘一条小白线，鼠标靠近自动弹性展开、离开按设定停留时间后收起；完全隐藏时「开始游戏」悬浮在软件下方。右栏包含游戏官方公告、最新兑换码（点击直接复制）与「开始游戏」按钮，手机模式与安卓端始终隐藏右栏。</p>
    </div>
    ${updateSettingsHtml()}` : ''}
    <div class="settings-group"><div class="settings-group-title">${icon('zap', 15)}动态效果</div><div id="settings-motion"></div></div>
    <div class="settings-group"><div class="settings-group-title">${icon('search', 15)}搜索结果</div>
      <div class="settings-row"><span class="row-label">菜谱 / 图鉴优先级</span>
        <span class="chips">
          <button class="chip ${state.searchPriority !== 'wiki' ? 'is-active' : ''}" type="button" data-search-priority="recipe">优先菜谱</button>
          <button class="chip ${state.searchPriority === 'wiki' ? 'is-active' : ''}" type="button" data-search-priority="wiki">优先图鉴</button>
        </span></div>
      <p class="field-hint">同时出现在图鉴与菜谱里的物品：优先菜谱时按菜谱展示（带厨具与所需食材图片并置顶）；优先图鉴时按图鉴展示并置顶。</p>
    </div>
    <div class="settings-group"><div class="settings-group-title">${icon('panel', 15)}悬浮窗模式</div>
      <div class="settings-row"><span class="row-label">悬浮窗速查</span>
        ${isAndroid ? `<span class="row-actions">
          <button class="btn btn-sm btn-primary" type="button" data-toggle-float>${window.XbgdAndroid?.isFloating?.() ? '关闭悬浮窗' : '开启悬浮窗'}</button>
          <button class="btn btn-sm" type="button" data-float-perm>权限设置</button>
        </span>` : ''}
        ${isDesktop ? '<button class="btn btn-sm btn-primary" type="button" data-show-search>打开悬浮搜索框</button>' : ''}
        ${!isAndroid && !isDesktop ? '<span class="muted">当前环境不支持</span>' : ''}</div>
      ${isAndroid ? `
      <div class="settings-row"><span class="row-label">悬浮球大小 <span class="num muted" data-ball-size-val>${ballSize}dp</span></span>
        <input data-ball-size type="range" min="36" max="80" step="4" value="${ballSize}" style="width:150px;accent-color:var(--primary)" aria-label="悬浮球大小" /></div>
      <div class="settings-row"><span class="row-label">悬浮球透明度 <span class="num muted" data-ball-opacity-val>${ballOpacity}%</span></span>
        <input data-ball-opacity type="range" min="20" max="100" step="5" value="${ballOpacity}" style="width:150px;accent-color:var(--primary)" aria-label="悬浮球透明度" /></div>
      <div class="settings-row"><span class="row-label">大悬浮窗透明度 <span class="num muted" data-overlay-opacity-val>${overlayOpacity}%</span></span>
        <input data-overlay-opacity type="range" min="20" max="100" step="5" value="${overlayOpacity}" style="width:150px;accent-color:var(--primary)" aria-label="大悬浮窗透明度" /></div>
      <div class="settings-row"><span class="row-label">悬浮搜索框透明度 <span class="num muted" data-search-opacity-val>${searchOpacity}%</span></span>
        <input data-search-opacity type="range" min="20" max="100" step="5" value="${searchOpacity}" style="width:150px;accent-color:var(--primary)" aria-label="悬浮搜索框透明度" /></div>
      <div class="settings-row"><span class="row-label">搜索结果默认展开</span>
        <span class="chips">${[2, 4, 6].map((t) => `<button class="chip ${resultsTier === t ? 'is-active' : ''}" type="button" data-results-tier="${t}">${t} 个词条</button>`).join('')}</span></div>
      <p class="field-hint">开启悬浮窗后先显示悬浮球：点击悬浮球弹出搜索框，输入后下方实时显示搜索结果，拖动结果区底部把手可调节展开高度；点击结果进入详情，搜索框右侧的展开按钮可直接展开大悬浮窗。大悬浮窗可拖动标题栏移动、拖动任意边缘或右下角 ◢ 调整大小；悬浮球可拖动并自动吸附屏幕边缘。首次使用需授予「显示在其他应用上层」权限。</p>` : ''}
      ${isDesktop ? `
      <div class="settings-row"><span class="row-label">悬浮窗快捷键</span>
        <span class="row-actions">
          <span class="kbd" data-shortcut-display>${esc(state.desktopShortcut || 'Ctrl+Alt+G')}</span>
          <button class="btn btn-sm ${state.recordingShortcut ? 'btn-primary' : ''}" type="button" data-record-shortcut>${state.recordingShortcut ? '请按下快捷键…' : '设置快捷键'}</button>
          ${state.recordingShortcut ? '<button class="btn btn-sm" type="button" data-cancel-shortcut>取消</button>' : ''}
        </span></div>
      <p class="field-hint">快捷键支持单键（如 F8）与组合键（如 Ctrl+Alt+G、Ctrl+Shift+S）：点击“设置快捷键”后直接按下目标按键，Esc 取消。呼出或点击悬浮搜索框时会自动隐藏软件窗口；点击搜索框的放大按钮进入手机模式，点击「电脑模式」即可切回软件原 UI；原大悬浮窗已由手机模式替代。</p>` : ''}
    </div>
    ${isDesktop ? `
    <div class="settings-group"><div class="settings-group-title">${icon('play', 15)}游戏启动</div>
      <div class="settings-row"><span class="row-label">星布谷地路径</span>
        <span class="row-actions">
          <button class="btn btn-sm btn-primary" type="button" data-game-choose>选择游戏 exe</button>
          <button class="btn btn-sm" type="button" data-game-scan>重新扫描</button>
          <button class="btn btn-sm" type="button" data-game-launch>启动游戏</button>
        </span></div>
      <p class="field-hint">${state.gamePath ? `当前路径：${esc(state.gamePath)}` : '首次启动时会自动扫描星布谷地所在文件夹；若未找到，可手动选择 PetitPlanet.exe。'}</p>
    </div>` : ''}
    <div class="settings-group"><div class="settings-group-title">${icon('download', 15)}数据与缓存</div>
      <div class="settings-row"><span class="row-label">商店实时数据</span>
        <button class="btn btn-sm" type="button" data-refresh-shop>立即刷新</button></div>
      <div class="settings-row"><span class="row-label">去白底图片缓存</span>
        <button class="btn btn-sm" type="button" data-clear-img-cache>清除缓存</button></div>
    </div>
    <div class="settings-group"><div class="settings-group-title">${icon('info', 15)}关于</div>
      <div class="prop-row"><span class="prop-label">当前版本</span><span class="prop-value">v${esc(state.appVersion || '—')}</span></div>
      <div class="settings-row"><span class="row-label">检查更新</span>
        <button class="btn btn-sm" type="button" data-check-update>${isAndroid || isDesktop ? '检查更新' : '前往发布页'}</button></div>
      <div class="settings-row"><span class="row-label">GitHub 发布页</span>
        <a class="btn btn-sm" href="${releaseUrl}" target="_blank" rel="noopener noreferrer">前往 ${icon('external', 13)}</a></div>
    </div>`;
}

function render(opts = {}) {
  if (!state.config) return;
  // 悬浮窗搜索面板模式：只渲染搜索框与实时结果，不构建常规页面
  if (state.floatSearch) {
    const main = document.getElementById('main');
    if (main && !main.querySelector('.fs-root')) {
      main.innerHTML = renderFloatSearchShell();
      mountFloatSearch();
    }
    return;
  }
  state.prevSection = state.section;
  if (opts.silent) paintAppBack(); else renderBrand();
  renderNav();
  if (!ALL_SECTIONS.has(state.section) && !META_SECTIONS.includes(state.section)) state.section = 'home';
  let html = '';
  switch (state.section) {
    case 'shop': html = renderTrade(); break;
    case 'wiki': html = renderWikiShell(); break;
    case 'guides': html = state.guideId ? renderGuidesSplit(state.guideId) : renderGuides(); break;
    case 'gallery': html = renderGallery(); break;
    case 'links': html = renderLinks(); break;
    case 'notices': html = renderNotices(); break;
    case 'search': html = renderSearchPage(); break;
    case 'settings': html = renderSettingsPage(); break;
    case 'mutual': html = renderMutualPage(); break;
    case 'community': html = sanhaPageShell('星谷社区', '星光小站 · 社区动态一览'); break;
    case 'ranking': html = renderRankingPage(); break;
    case 'tools': html = renderToolsPage(); break;
    case 'hub': html = renderHubPage(); break;
    case 'redeem': html = renderRedeemPage(); break;
    case 'maps': html = renderMapsPage(); break;
    case 'fitting': html = renderFittingShell(); break;
    case 'friends': html = renderFriendsPage(); break;
    case 'activities': html = sanhaPageShell('社区活动', '星光小站 · 社区活动与报名'); break;
    case 'planet': html = renderPlanetPage(); break;
    case 'invite': html = sanhaPageShell('邀请码', '星光小站 · 组队邀请码'); break;
    case 'team': html = renderTeamPage(); break;
    case 'video': html = renderVideoPage(); break;
    default: html = renderHome();
  }
  const main = $('#main');
  main.classList.toggle('is-fitting', state.section === 'fitting');
  // Wiki 内部交互：保留现有 #wiki-root DOM，由 wiki.js 只更新发生变化的栏位
  const wikiInPlace = Boolean(opts.silent && state.section === 'wiki' && main.querySelector('#wiki-root')?.dataset.wikiReady === '1');
  // 离开视频区前把视频视图移入屏外驻留容器：切回来不刷新、保持画面/滚动/播放进度
  if (!wikiInPlace) {
    if (state.section !== 'video') parkVideoView();
    main.innerHTML = html;
  }
  if (!opts.nav && !opts.silent && !main.classList.contains('page-enter')) {
    main.classList.remove('content-refresh');
    void main.offsetWidth;
    main.classList.add('content-refresh');
  }
  $('#footer').innerHTML += '';
  relocateSearch();
  if (state.section === 'wiki') mountWiki(document.getElementById('wiki-root'), state.wiki);
  if (state.section === 'search') paintSearchPageResults();
  if (state.section === 'settings') paintSettingsMotion();
  if (state.section === 'shop') { mountTradeTab(); if (state.tradeTab === 'gelian') ensureShopIcons(buildGroups().groups); }
  if (state.section === 'maps') mountMapsPage();
  if (state.section === 'fitting') mountFitting(document.getElementById('fit-root'), { toast, lookQuery: state.lookQuery });
  if (state.section === 'mutual') mountMutualPage();
  if (state.section === 'community') mountCommunityPage();
  if (state.section === 'ranking') mountRankingPage();
  if (state.section === 'activities') mountActivitiesPage();
  if (state.section === 'invite') mountInvitePage();
  if (state.section === 'team') mountTeamPage();
  if (state.section === 'friends') mountFriendsPage();
  if (state.section === 'redeem') mountRedeemPage(main, { toast });
  if (state.section === 'video') mountVideoPage($('#main'));
  if (state.section === 'home') { mountHomeFx(); mountHeroCarousel(); if (videoEnabled()) mountHomeVideoStrip(document.getElementById('home-video-strip')); }
}

function paintSearchResults(q, results) {
  const panel = $('#search-panel');
  if (!panel || $('#search-input').value.trim() !== q) return;
  state.searchResults = results;
  state.activeResult = 0;
  panel.innerHTML = results.length
    ? results.map((r, idx) => searchCardHtml(r, idx, q, 'data-result', idx === 0 ? 'is-active' : '')).join('')
    : `<div class="search-empty">没有找到与「${esc(q)}」相关的内容</div>`;
  setSearchPanel(true);
  enhanceSearchImgs(panel);
}

function mergeTopResults(local, wiki, live = []) {
  const base = mergeSearchResults(local || [], wiki || []);
  if (!live.length) return base.slice(0, 40);
  const seen = new Set(base.map((r) => `${r.kind === 'item' ? 'item' : r.kind}|${r.title}`));
  const out = [...base];
  for (const r of live) {
    const k = `item|${r.title}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out.slice(0, 40);
}

async function updateSearchPanel(raw) {
  const panel = $('#search-panel');
  const q = String(raw || '').trim();
  const seq = ++state.liveSeq;
  if (!q) { setSearchPanel(false); panel.innerHTML = ''; state.searchResults = []; return; }
  const local = searchIndex(state.index, q, 30);
  paintSearchResults(q, local);
  // 图鉴（BWiki 实时搜索）并入顶栏搜索框
  fetchWikiResults(q, (list) => {
    if (seq !== state.liveSeq || $('#search-input').value.trim() !== q) return;
    state.topWiki = { q, list };
    paintSearchResults(q, mergeTopResults(local, list, []));
  });
  if (!window.desktopBridge?.liveShopSearch) return;
  const live = await searchShopLive(q);
  if (seq !== state.liveSeq || !live.length) return;
  const wikiList = state.topWiki && state.topWiki.q === q ? state.topWiki.list : [];
  paintSearchResults(q, mergeTopResults(local, wikiList, live));
}

function openResult(idx) {
  const r = state.searchResults[idx];
  if (!r) return;
  const panel = $('#search-panel');
  setSearchPanel(false);
  $('#search-input').value = '';
  if (r.external) window.open(r.external, '_blank', 'noopener,noreferrer');
  else location.hash = r.href || '#home';
}

function setSection(section, extra = '') {
  state.itemQuery = '';
  state.visibleItems = 24;
  location.hash = `#${section}${extra}`;
}

// 窗口缩窄时临时切到隐藏模式（启动游戏按钮自动悬浮），拉宽后恢复用户原本的设置；
// 只改运行态 dataset，不改写 state.sidePane 与 localStorage。
const SIDE_NARROW_HIDE = 1000;
const SIDE_NARROW_RESTORE = 1040;
let sideNarrowActive = false;
function applyResponsiveSidePane() {
  const w = window.innerWidth;
  if (!sideNarrowActive && w < SIDE_NARROW_HIDE) sideNarrowActive = true;
  else if (sideNarrowActive && w > SIDE_NARROW_RESTORE) sideNarrowActive = false;
  const effective = sideNarrowActive ? 'hide' : state.sidePane;
  document.documentElement.dataset.sidePane = effective;
  document.documentElement.dataset.sideAutoOpen = effective === 'auto' ? '0' : '1';
  document.documentElement.dataset.sideNarrow = sideNarrowActive ? '1' : '0';
}
window.addEventListener('resize', applyResponsiveSidePane);

async function init() {
  try {
    const savedPrio = localStorage.getItem('xbgd-search-priority');
    state.searchPriority = savedPrio === 'wiki' ? 'wiki' : 'recipe';
  } catch { /* ignore */ }
  try {
    const savedSide = localStorage.getItem('xbgd-side-pane');
    state.sidePane = savedSide === '0' ? 'hide' : savedSide === 'auto' ? 'auto' : 'fixed';
  } catch { /* ignore */ }
  applyResponsiveSidePane();
  try {
    if (new URLSearchParams(location.search).has('floatsearch')) {
      state.floatSearch = true;
      document.documentElement.dataset.floatsearch = '1';
      document.body.classList.add('floatsearch');
    }
  } catch { /* ignore */ }
  startSync();
  // 预载稀有度/特产/BWiki 图标映射，并开启全站物品角标
  ensureMapExtras().then(() => { startRarityObserver(); paintRarityMarks(); }).catch(() => {});
  const prefs = loadShopPrefs();
  state.codeLimit = Math.min(200, Math.max(1, Number(prefs.codeLimit) || 12));
  state.sortBy = ['codes', 'name', 'recent'].includes(prefs.sortBy) ? prefs.sortBy : 'codes';
  state.viewStyle = prefs.viewStyle === 'grid' ? 'grid' : 'list';
  state.tradeTab = ['vegetable', 'gelian', 'consignment', 'wanted'].includes(prefs.tradeTab) ? prefs.tradeTab : 'gelian';
  state.uiStyle = UI_STYLES.some(([v]) => v === prefs.uiStyle) ? prefs.uiStyle : 'classic';
  state.accent = ACCENTS.some(([v]) => v === prefs.accent) ? (prefs.accent === 'sky' ? 'cocoa' : prefs.accent) : 'cocoa';
  applyAppearance();
  const config = await loadConfig();
  state.config = config;
  state.shop = await loadShopData(config);
  state.index = buildFullSearchIndex(config,state.shop);
  // 安卓端 / 手机模式不提供星谷视频：若带着视频路由打开，直接回到首页
  if (!videoEnabled() && /^#video(\/|$)/.test(location.hash)) {
    try { location.replace('#home'); } catch { /* ignore */ }
  }
  const route = parseHash();
  state.section = route.section;
  state.lastHash = currentHash();
  state.lastVideoHash = route.section === 'video' ? currentHash() : '';
  state.backStack = [];
  if (route.searchQ !== undefined) state.searchPage.q = route.searchQ;
  state.wiki = route.wiki || { view: 'portal' };
  state.guideId = route.guideId || '';
  state.videoId = route.videoId || '';
  if (route.section === 'video') {
    setVideoRoute(route.videoId || '');
    setVideoUpRoute(route.videoUp);
    if (route.videoUp !== undefined) state.videoUp = route.videoUp;
  } else {
    state.videoUp = null;
  }
  state.itemQuery = route.itemQuery || '';
  state.lookQuery = route.lookQuery || '';
  render();

  // 大版本更新状态（官网/公告检测 + 官方启动器更新提示）
  mountGameUpdateUi({
    toast,
    onChange: () => {
      refreshSidePane();
      if (state.section === 'settings') render();
    },
  });

  // 固定右栏：官方公告 + BWiki 福利兑换码（点击复制）+ 开始游戏
  mountSidePane({
    getBwiki: () => state.bwiki,
    getShop: () => state.shop,
    toast,
    refreshBwiki: async (opts = {}) => {
      const data = await loadBwikiHome(opts);
      state.bwiki = data;
      state.bwikiFailed = false;
      if (state.section === 'home') render();
      refreshSidePane();
      return data;
    },
    launchGame: async () => {
      const res = await window.desktopBridge?.gameLaunch?.();
      if (res && res.error) toast(`启动失败：${res.error}`);
    },
  });
  mountAutoSidePane();

  // 首页 BWiki 数据（公告/当期活动）：先渲染本地公告，拉取成功后静默重绘
  loadBwikiHome().then((data) => {
    state.bwiki = data;
    state.bwikiFailed = false;
    if (state.section === 'home') render();
    refreshSidePane();
  }).catch(() => {
    if (state.bwiki) return;
    state.bwikiFailed = true;
    if (state.section === 'home') render();
    refreshSidePane();
  });

  // 后台定时自动拉取最新 BWiki 首页数据（30 分钟；页面隐藏时跳过），保持当期动态时间同步
  setInterval(() => {
    if (document.hidden) return;
    loadBwikiHome({ force: true }).then((data) => {
      state.bwiki = data;
      state.bwikiFailed = false;
      if (state.section === 'home') render();
      refreshSidePane();
    }).catch(() => { /* 后台刷新失败时保持现有数据 */ });
  }, 30 * 60 * 1000);

  // 悬浮窗 / 桌面模式切换时，把搜索框移到导航栏下方（窄幅防遮挡）或还原到顶栏
  try {
    new MutationObserver(relocateSearch).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
  } catch { /* ignore */ }

  // 实时数据：快照先行渲染，后台拉取星光小站实时层（SWR），成功后静默重绘
  refreshLiveShop(config, state.shop).then((live) => {
    if (!live || !live.live || live.fetchedAt === state.shop?.fetchedAt) return;
    state.shop = live;
    state.index = buildFullSearchIndex(config,live);
    render();
    toast('商店实时数据已更新', 'ok');
  }).catch(() => { /* 实时层不可用时保持快照数据 */ });

  subscribe(async ({ config: next, source }) => {
    const sourceChanged = next.shopSource.mode !== state.config?.shopSource?.mode || next.shopSource.url !== state.config?.shopSource?.url;
    state.config = next;
    if (sourceChanged) state.shop = await loadShopData(next, { force: true });
    state.index = buildFullSearchIndex(next,state.shop);
    render();
    if (source !== 'same-tab') toast('内容配置已更新');
  });

  window.addEventListener('hashchange', () => {
    const dir = state.goingBack ? 'back' : 'forward';
    const wasWiki = state.section === 'wiki';
    const wasVideo = state.section === 'video';
    const preRoute = parseHash();
    // 安卓端 / 手机模式禁用星谷视频：任何视频路由一律回首页
    if (preRoute.section === 'video' && !videoEnabled()) {
      location.replace('#home');
      return;
    }
    // 从其他页面点「星谷视频」胶囊回来：若上次离开时视频区停在播放页 / UP 主投稿页，
    // 自动跳回该内路由（而不是裸 #video 列表），这样驻留的播放器/UP 视图可原样恢复、不重开
    if (!wasVideo && preRoute.section === 'video' && !preRoute.videoId && !preRoute.videoUp
      && state.lastVideoHash && state.lastVideoHash !== currentHash()) {
      state.section = 'video';
      state.goingBack = true;
      location.hash = state.lastVideoHash;
      return;
    }
    trackHashNav(currentHash());
    const route = preRoute;
    state.section = route.section;
    // 记录视频区最后停留的内路由（播放页 / UP 主页），供离开后再点胶囊回来时恢复
    if (route.section === 'video') state.lastVideoHash = currentHash();
    if (route.searchQ !== undefined) state.searchPage.q = route.searchQ;
    state.wiki = route.wiki || { view: 'portal' };
    state.guideId = route.guideId || '';
    state.videoId = route.videoId || '';
    if (route.section === 'video') {
      setVideoRoute(route.videoId || '');
      setVideoUpRoute(route.videoUp);
      if (route.videoUp !== undefined) state.videoUp = route.videoUp;
    } else {
      state.videoUp = null;
    }
    state.lookQuery = route.lookQuery || '';
    if (route.itemQuery !== undefined) { state.itemQuery = route.itemQuery || ''; state.visibleItems = 24; }
    state.liveItems = [];
    state.selectedGroup = '';
    state.expandedCodes = false;
    state.groupLimit = 60;
    state.filterOpen = false;
    state.category = '全部';
    // 离开视频区：必须在转场动画搬运 DOM 之前驻留视频视图（transitionRender 会先把节点移入离屏动画层，
    // 那时 parkVideoView 在 render() 里已找不到 #video-root），否则驻留失效、回来会重载
    if (wasVideo && route.section !== 'video') parkVideoView();
    // Wiki 内部切换（左侧条目、顶部图鉴分类、目录卡片）不做整页转场：
    // 顶栏、导航与未变化的栏位保持静止，仅由 wiki.js 对发生变化的详情栏做局部动画。
    if (wasWiki && route.section === 'wiki') render({ nav: true, silent: true });
    else transitionRender(() => render({ nav: true }), dir);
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

  // 搜索页输入 + 动画速度滑块 + 安卓悬浮球大小/透明度滑块
  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-search-page-q]')) {
      state.searchPage.q = e.target.value;
      paintSearchPageResults();
    }
    if (e.target.matches('[data-side-auto-hold]')) {
      const v = Number(e.target.value) || 420;
      applyAutoSidePrefs(v, getAutoSidePrefs().speed);
      const label = document.querySelector('[data-side-auto-hold-val]');
      if (label) label.textContent = `${(v / 1000).toFixed(2)} 秒`;
    }
    if (e.target.matches('[data-side-auto-speed]')) {
      const v = Number(e.target.value) || 460;
      applyAutoSidePrefs(getAutoSidePrefs().hold, v);
      const label = document.querySelector('[data-side-auto-speed-val]');
      if (label) label.textContent = `${(v / 1000).toFixed(2)} 秒`;
    }
    if (e.target.matches('[data-motion-speed]') && window.MotionPrefs) {
      MotionPrefs.set({ speed: Number(e.target.value) });
      const label = e.target.parentElement?.querySelector('.num');
      if (label) label.textContent = `${Number(e.target.value).toFixed(1)}x`;
    }
    if (e.target.matches('[data-ball-size]')) {
      const v = Math.max(36, Math.min(80, Number(e.target.value) || 48));
      window.XbgdAndroid?.setBallSize?.(v);
      const label = document.querySelector('[data-ball-size-val]');
      if (label) label.textContent = `${v}dp`;
    }
    if (e.target.matches('[data-ball-opacity]')) {
      const v = Math.max(20, Math.min(100, Number(e.target.value) || 100));
      window.XbgdAndroid?.setBallOpacity?.(v);
      const label = document.querySelector('[data-ball-opacity-val]');
      if (label) label.textContent = `${v}%`;
    }
    if (e.target.matches('[data-overlay-opacity]')) {
      const v = Math.max(20, Math.min(100, Number(e.target.value) || 100));
      window.XbgdAndroid?.setOverlayOpacity?.(v);
      const label = document.querySelector('[data-overlay-opacity-val]');
      if (label) label.textContent = `${v}%`;
    }
    if (e.target.matches('[data-search-opacity]')) {
      const v = Math.max(20, Math.min(100, Number(e.target.value) || 100));
      window.XbgdAndroid?.setSearchOpacity?.(v);
      const label = document.querySelector('[data-search-opacity-val]');
      if (label) label.textContent = `${v}%`;
    }
  });

  // 动画配置变化时刷新设置页动效组
  document.addEventListener('motionprefschange', () => {
    if (state.section === 'settings') paintSettingsMotion();
  });

  // 版本号（桌面桥异步获取；安卓端由桥接注入 XbgdAndroid.version）
  try {
    if (window.desktopBridge) {
      Promise.all([
        window.desktopBridge.getFloatingShortcut?.(),
        window.desktopBridge.getExpandPrefer?.(),
      ]).then(([sc, pref]) => {
        if (typeof sc === 'string' && sc.trim()) state.desktopShortcut = sc.trim();
        state.expandPrefer = pref === 'app' ? 'app' : 'pinned';
        if (state.section === 'settings') render();
      }).catch(() => {});
      window.addEventListener('keydown', (e) => {
        if (!state.recordingShortcut) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
          state.recordingShortcut = false;
          if (state.section === 'settings') render();
          return;
        }
        if (['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(e.key)) return;
        const mainKey = normalizeShortcutKey(e);
        if (!mainKey) return;
        const mods = [];
        if (e.ctrlKey) mods.push('Ctrl');
        if (e.altKey) mods.push('Alt');
        if (e.shiftKey) mods.push('Shift');
        if (e.metaKey) mods.push('Meta');
        const accel = [...mods, mainKey].join('+');
        state.recordingShortcut = false;
        window.desktopBridge?.setFloatingShortcut?.(accel).then((res) => {
          if (res && res.ok) {
            state.desktopShortcut = res.shortcut || accel;
            toast(`快捷键已设为 ${state.desktopShortcut}`, 'ok');
          } else {
            toast(`快捷键设置失败：${res?.error || '不可用'}`, 'error');
          }
          if (state.section === 'settings') render();
        }).catch(() => { if (state.section === 'settings') render(); });
      }, true);
    }
    if (window.desktopBridge?.getAppVersion) {
      window.desktopBridge.getAppVersion().then((v) => {
        if (v && state.section === 'settings') { state.appVersion = v; render(); }
        else if (v) state.appVersion = v;
      }).catch(() => {});
    }
    if (window.XbgdAndroid?.version) state.appVersion = String(window.XbgdAndroid.version);
  } catch { /* ignore */ }

  // 新版本提示：桌面端订阅更新状态，发现可用更新时弹出与软件风格一致的弹窗（每版本只弹一次）
  if (window.desktopBridge?.onUpdateState) {
    try {
      window.desktopBridge.getUpdateState?.().then((st) => maybePromptUpdate(st)).catch(() => {});
      window.desktopBridge.onUpdateState((st) => { maybePromptUpdate(st); syncUpdateDeck(st); });
    } catch { /* ignore */ }
  }

  document.addEventListener('click', async (e) => {
    const t = e.target;
    // 全站统一返回按钮（顶栏与各子页）
    const backBtn = t.closest?.('[data-app-back]');
    if (backBtn) { e.preventDefault(); appGoBack({ outer: backBtn.id === 'app-back' }); return; }
    // 独立搜索页
    const spKind = t.closest('[data-search-page-kind]');
    if (spKind) { state.searchPage.kind = spKind.dataset.searchPageKind; render(); return; }
    const spOpen = t.closest('[data-search-open]');
    if (spOpen) {
      const r = state.searchPage.results[Number(spOpen.dataset.searchOpen)];
      if (r) { if (r.external) window.open(r.external, '_blank', 'noopener,noreferrer'); else location.hash = r.href || '#home'; }
      return;
    }
    // 星谷交易子页 / 作物筛选 / 互助子页
    const tradeTabEl = t.closest('[data-trade-tab]');
    if (tradeTabEl) {
      state.tradeTab = tradeTabEl.dataset.tradeTab;
      saveShopPrefs({ tradeTab: state.tradeTab });
      if (state.section !== 'shop') location.hash = '#shop';
      else render();
      return;
    }
    const tradeCropEl = t.closest('[data-trade-crop]');
    if (tradeCropEl) { state.tradeCrop = tradeCropEl.dataset.tradeCrop; mountTradeTab(); return; }
    const vegSortEl = t.closest('[data-veg-sort]');
    if (vegSortEl) {
      state.tradeSort = vegSortEl.dataset.vegSort === 'asc' ? 'asc' : 'desc';
      vegSortEl.parentElement.querySelectorAll('[data-veg-sort]').forEach((el) => el.classList.toggle('is-active', el === vegSortEl));
      mountTradeTab();
      return;
    }
    // 星海地图：物品展开右侧详细图鉴、区域切换、标记与卡片右推岛屿栏
    const codexBackEl = t.closest('[data-codex-back]');
    if (codexBackEl) { state.mapItem = ''; stageView('island'); return; }
    const islandBackEl = t.closest('[data-island-back]');
    if (islandBackEl) { state.mapSel = 0; state.mapItem = ''; stageView('list'); return; }
    const codexIslandEl = t.closest('[data-codex-island]');
    if (codexIslandEl) {
      if (codexIslandEl.dataset.codexZone && codexIslandEl.dataset.codexZone !== state.mapZone) {
        state.mapZone = codexIslandEl.dataset.codexZone; state.mapSel = 0; state.mapItem = ''; mountMapsPage();
        setTimeout(() => selectMapIsland(Number(codexIslandEl.dataset.codexIsland)), 0);
      } else selectMapIsland(Number(codexIslandEl.dataset.codexIsland));
      return;
    }
    const mapItemEl = t.closest('[data-map-item]');
    if (mapItemEl) { selectMapCodex(mapItemEl.dataset.mapItem); return; }
    const mapZoneEl = t.closest('[data-map-zone]');
    if (mapZoneEl) { state.mapZone = mapZoneEl.dataset.mapZone; state.mapSel = 0; state.mapItem = ''; mountMapsPage(); return; }
    const mapSelEl = t.closest('[data-map-sel]');
    if (mapSelEl) { const sid = Number(mapSelEl.dataset.mapSel) || 0; selectMapIsland(sid); return; }
    const tradeRetry = t.closest('[data-trade-retry]');
    if (tradeRetry) { mountTradeTab(); mountMutualPage(); mountRankingPage(); mountCommunityPage(); return; }
    const mutualTabEl = t.closest('[data-mutual-tab]');
    if (mutualTabEl) { state.mutualTab = mutualTabEl.dataset.mutualTab; render(); return; }
    // 发布格连商店商品弹层：候选物品只填入输入框，不触发跳转
    const sugEl = t.closest('[data-pub-suggest]');
    if (sugEl && pubSuggest) {
      e.preventDefault(); e.stopPropagation();
      const item = pubSuggest.items[Number(sugEl.dataset.pubSuggest)];
      const activeInput = pubSuggest.input;
      if (item && activeInput.isConnected) activeInput.value = item.name;
      closePubSuggest();
      activeInput?.blur();
      return;
    }
    const pubOpen = t.closest('[data-publish-open]');
    if (pubOpen) { openShopPublish(); return; }
    if (pubMask && t.closest('[data-pub-close]')) { closePublish(); return; }
    const pubMode = t.closest('[data-pub-mode]');
    if (pubMode && pubMask) {
      closePubSuggest();
      pubMask.dataset.mode = pubMode.dataset.pubMode;
      pubMask.querySelectorAll('[data-pub-mode]').forEach((el) => el.classList.toggle('is-active', el === pubMode));
      const single = pubMask.querySelector('[data-pub-single]');
      const batch = pubMask.querySelector('[data-pub-batch]');
      if (single) single.hidden = pubMask.dataset.mode !== 'single';
      if (batch) batch.hidden = pubMask.dataset.mode !== 'batch';
      return;
    }
    const tplApply = t.closest('[data-pub-tpl-apply]');
    if (tplApply && pubMask) { applyPubTemplate(tplApply.dataset.pubTplApply); return; }
    const tplDel = t.closest('[data-pub-tpl-del]');
    if (tplDel && pubMask) {
      const data = loadPubTemplates();
      data.list = (data.list || []).filter((x) => x.id !== tplDel.dataset.pubTplDel);
      savePubTemplates(data);
      renderPubTemplates();
      toast('已删除模板');
      return;
    }
    if (pubMask && t.closest('[data-pub-tpl-save]')) {
      const editor = pubMask.querySelector('[data-pub-tpl-editor]');
      if (editor) { editor.hidden = false; pubMask.querySelector('[data-pub-tpl-name]')?.focus(); }
      return;
    }
    if (pubMask && t.closest('[data-pub-tpl-cancel]')) {
      const editor = pubMask.querySelector('[data-pub-tpl-editor]');
      if (editor) editor.hidden = true;
      return;
    }
    if (pubMask && t.closest('[data-pub-tpl-confirm]')) {
      const nameEl = pubMask.querySelector('[data-pub-tpl-name]');
      savePubTemplate(nameEl?.value);
      if (nameEl) nameEl.value = '';
      const editor = pubMask.querySelector('[data-pub-tpl-editor]');
      if (editor) editor.hidden = true;
      return;
    }
    const itemDel = t.closest('[data-pub-item-del]');
    if (itemDel && pubMask) {
      const countEl = pubMask.querySelector('[data-pub-count]');
      syncPubSlots(Math.max(1, (Number(countEl?.value) || 1) - 1));
      return;
    }
    if (pubMask && t.closest('[data-pub-submit]')) { submitPublish(); return; }
    // 首页 hero 轮播圆点
    const heroDot = t.closest('[data-hero-dot]');
    if (heroDot) {
      state.heroIdx = Number(heroDot.dataset.heroDot) || 0;
      document.querySelectorAll('[data-hero-slides] > a').forEach((el, i) => el.classList.toggle('is-on', i === state.heroIdx));
      document.querySelectorAll('[data-hero-dot]').forEach((d, i) => d.classList.toggle('is-on', i === state.heroIdx));
      return;
    }
    // 当期动态/公告刷新：强制绕过缓存拉取最新 BWiki 数据
    const bwikiRefresh = t.closest('[data-bwiki-refresh]');
    if (bwikiRefresh) {
      bwikiRefresh.classList.add('is-spinning');
      loadBwikiHome({ force: true }).then((data) => {
        state.bwiki = data;
        state.bwikiFailed = false;
        if (state.section === 'home') render();
        refreshSidePane();
        toast('已拉取最新 BWiki 数据', 'ok');
      }).catch((err) => {
        if (state.section === 'home') render();
        refreshSidePane();
        toast(`刷新失败：${err?.message || err}`);
      });
      return;
    }
    // 设置页：主题 / 动态效果 / 悬浮窗 / 数据 / 关于
    if (await handleGameUpdateClick(e)) return;
    const setTheme = t.closest('[data-set-theme]');
    if (setTheme) {
      const { saveConfig } = await import('./store.js');
      saveConfig({ ...state.config, theme: setTheme.dataset.setTheme });
      render();
      return;
    }
    const setUiStyle = t.closest('[data-set-ui-style]');
    if (setUiStyle) {
      state.uiStyle = UI_STYLES.some(([v]) => v === setUiStyle.dataset.setUiStyle) ? setUiStyle.dataset.setUiStyle : 'classic';
      saveShopPrefs({ uiStyle: state.uiStyle });
      applyAppearance();
      render();
      return;
    }
    const setAccent = t.closest('[data-set-accent]');
    if (setAccent) {
      state.accent = ACCENTS.some(([v]) => v === setAccent.dataset.setAccent) ? setAccent.dataset.setAccent : 'cocoa';
      saveShopPrefs({ accent: state.accent });
      applyAppearance();
      render();
      return;
    }
    const setSidePane = t.closest('[data-set-side-pane]');
    if (setSidePane) {
      const mode = setSidePane.dataset.setSidePane;
      state.sidePane = mode === 'auto' ? 'auto' : mode === 'hide' ? 'hide' : 'fixed';
      try { localStorage.setItem('xbgd-side-pane', state.sidePane); } catch { /* ignore */ }
      applyResponsiveSidePane();
      window.dispatchEvent(new Event('resize'));
      render();
      return;
    }
    if (window.MotionPrefs) {
      // 注意：motion.js 会把 data-motion-intensity / data-motion-reduce 写到 <html> 上，
      // closest 会匹配到根元素导致全站点击被此处吞掉，必须排除 <html> 本身
      const mToggle = t.closest('[data-motion-toggle]');
      if (mToggle) { MotionPrefs.set({ enabled: !MotionPrefs.get().enabled }); paintSettingsMotion(); return; }
      const mIntensity = t.closest('[data-motion-intensity]');
      if (mIntensity && mIntensity !== document.documentElement) { MotionPrefs.set({ intensity: mIntensity.dataset.motionIntensity }); paintSettingsMotion(); return; }
      const mReduce = t.closest('[data-motion-reduce]');
      if (mReduce && mReduce !== document.documentElement) { MotionPrefs.set({ reduce: !MotionPrefs.get().reduceEffective }); paintSettingsMotion(); return; }
      const mPreview = t.closest('[data-motion-preview]');
      if (mPreview) {
        const card = document.getElementById('motion-preview-card');
        if (card) { card.classList.remove('is-playing'); void card.offsetWidth; card.classList.add('is-playing'); }
        return;
      }
    }
    const toggleFloat = t.closest('[data-toggle-float]');
    if (toggleFloat) { window.XbgdAndroid?.toggleFloating?.(); setTimeout(() => { if (state.section === 'settings') render(); }, 350); return; }
    const floatPerm = t.closest('[data-float-perm]');
    if (floatPerm) { window.XbgdAndroid?.openFloatSettings?.(); return; }
    const gameChoose = t.closest('[data-game-choose]');
    if (gameChoose) {
      const p = await window.desktopBridge?.gameChoosePath?.();
      if (p) { state.gamePath = p; if (state.section === 'settings') render(); }
      return;
    }
    const gameScan = t.closest('[data-game-scan]');
    if (gameScan) {
      toast('正在扫描星布谷地游戏路径…');
      const p = await window.desktopBridge?.gameScan?.();
      state.gamePath = p || '';
      if (state.section === 'settings') render();
      return;
    }
    const gameLaunch = t.closest('[data-game-launch]');
    if (gameLaunch) {
      const res = await window.desktopBridge?.gameLaunch?.();
      if (res && !res.ok) toast(`启动失败：${res.error || '未找到游戏路径'}`);
      return;
    }
    const switchMode = t.closest('[data-switch-mode]');
    if (switchMode && window.desktopBridge) {
      const mode = await window.desktopBridge.getMode();
      await window.desktopBridge.switchMode(mode === 'floating' ? 'desktop' : 'floating');
      toast(mode === 'floating' ? '已返回桌面窗口' : '已进入悬浮窗模式');
      return;
    }
    const refreshShop = t.closest('[data-refresh-shop]');
    if (refreshShop) {
      refreshShop.disabled = true;
      toast('正在拉取商店实时数据…');
      try {
        const base = await loadShopData(state.config, { force: true });
        let data = base;
        try {
          const live = await refreshLiveShop(state.config, base, { force: true });
          if (live && live.live) data = live;
        } catch { /* 实时层失败时保留快照结果 */ }
        state.shop = data;
        state.index = buildFullSearchIndex(state.config,data);
        render();
        toast(data.live ? '商店实时数据已更新' : '商店数据已更新（快照）', 'ok');
      } catch (err) {
        toast(`刷新失败：${err?.message || err}`);
      }
      refreshShop.disabled = false;
      return;
    }
    const clearImg = t.closest('[data-clear-img-cache]');
    if (clearImg) {
      const cleared = await window.ImgWhite?.clearCache?.();
      toast(cleared === false ? '当前环境不支持缓存清理' : '图片缓存已清除', cleared === false ? undefined : 'ok');
      return;
    }
    const checkUpd = t.closest('[data-check-update]');
    if (checkUpd) {
      if (window.XbgdAndroid) window.XbgdAndroid.checkUpdate?.();
      else if (window.desktopBridge?.checkUpdate) await window.desktopBridge.checkUpdate();
      else window.open('https://github.com/cookiess214/BoogoToolbox/releases', '_blank', 'noopener,noreferrer');
      return;
    }
    const copy = t.closest('[data-copy]');
    if (copy) { await copyText(copy.dataset.copy); toast('已复制星空码', 'ok'); return; }
    const hit = t.closest('[data-result]');
    if (hit) { openResult(Number(hit.dataset.result)); return; }
    const tierBtn = t.closest('[data-results-tier]');
    if (tierBtn) {
      const v = Number(tierBtn.dataset.resultsTier);
      if (v === 2 || v === 4 || v === 6) {
        window.XbgdAndroid?.setResultsTier?.(v);
        if (state.section === 'settings') render();
      }
      return;
    }
    const prioBtn = t.closest('[data-search-priority]');
    if (prioBtn) {
      const v = prioBtn.dataset.searchPriority === 'wiki' ? 'wiki' : 'recipe';
      state.searchPriority = v;
      try { localStorage.setItem('xbgd-search-priority', v); } catch { /* ignore */ }
      if (state.section === 'settings') render();
      if (state.floatSearch) { paintFloatSearchResults(); return; }
      if (state.section === 'search') paintSearchPageResults();
      const topInput = $('#search-input');
      if (topInput && topInput.value.trim()) updateSearchPanel(topInput.value);
      return;
    }
    const showSearchBtn = t.closest('[data-show-search]');
    if (showSearchBtn) {
      await window.desktopBridge?.showFloatingSearch?.();
      toast('已打开悬浮搜索框');
      return;
    }
    const recordShortcutBtn = t.closest('[data-record-shortcut]');
    if (recordShortcutBtn) {
      state.recordingShortcut = true;
      if (state.section === 'settings') render();
      return;
    }
    const cancelShortcutBtn = t.closest('[data-cancel-shortcut]');
    if (cancelShortcutBtn) {
      state.recordingShortcut = false;
      if (state.section === 'settings') render();
      return;
    }
    const expandPrefBtn = t.closest('[data-expand-prefer]');
    if (expandPrefBtn) {
      const v = expandPrefBtn.dataset.expandPrefer === 'app' ? 'app' : 'pinned';
      state.expandPrefer = v;
      await window.desktopBridge?.setExpandPrefer?.(v);
      if (state.section === 'settings') render();
      toast(v === 'app' ? '放大化将优先打开正常软件页面' : '放大化将优先打开锁定置顶悬浮窗');
      return;
    }
    const term = t.closest('[data-search-term]');
    if (term) { input.value = term.dataset.searchTerm; updateSearchPanel(input.value); input.focus(); return; }
    const shopTerm = t.closest('[data-shop-term]');
    if (shopTerm) { state.itemQuery = shopTerm.dataset.shopTerm; state.selectedGroup = ''; state.groupLimit = 60; render(); return; }
    const cat = t.closest('[data-shop-cat]');
    if (cat) { state.category = cat.dataset.shopCat; state.selectedGroup = ''; state.groupLimit = 60; render(); return; }
    const gcat = t.closest('[data-guide-cat]');
    if (gcat) { state.guideCategory = gcat.dataset.guideCat; render(); return; }
    const newsTab = t.closest('[data-home-news-tab]');
    if (newsTab) { state.homeNewsTab = newsTab.dataset.homeNewsTab; render(); return; }
    const grp = t.closest('[data-group]');
    if (grp) {
      state.selectedGroup = grp.dataset.group;
      state.expandedCodes = false;
      document.querySelectorAll('.type-row').forEach((el) => el.classList.toggle('is-active', el.dataset.group === state.selectedGroup));
      // 主页收藏卡作为动画起点需保留在文档中，避免立即重绘导致位移测量失效
      if (!grp.classList.contains('shop-star-card')) paintShopBrowser();
      const { groups: deckGroups } = buildGroups();
      const deckG = deckGroups.find((x) => x.name === state.selectedGroup);
      if (deckG) openCodeDeck(deckG, grp.classList.contains('shop-star-card') ? grp : null);
      return;
    }
    if (t.closest('[data-expand-codes]')) {
      state.expandedCodes = !state.expandedCodes;
      const { groups, isCode } = buildGroups();
      const win = document.getElementById('code-window');
      if (win) win.innerHTML = codeWindowHtml(selectedGroup(groups), isCode);
      const browser = win?.closest('.shop-browser');
      if (browser) browser.classList.toggle('is-expanded', state.expandedCodes);
      const popBtn = document.querySelector('#filter-pop [data-expand-codes]');
      if (popBtn) popBtn.innerHTML = `${icon('grid', 14)}${state.expandedCodes ? '收起当前物品全部星空码' : '展开当前物品全部星空码'}`;
      return;
    }
    if (t.closest('[data-filter-toggle]')) {
      setFilterPop(!state.filterOpen);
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
    const vs = t.closest('[data-view-style]');
    if (vs) {
      state.viewStyle = vs.dataset.viewStyle === 'grid' ? 'grid' : 'list';
      saveShopPrefs({ viewStyle: state.viewStyle });
      document.querySelectorAll('#filter-pop [data-view-style]').forEach((el) => el.classList.toggle('is-active', el.dataset.viewStyle === state.viewStyle));
      paintShopBrowser();
      return;
    }
    if (t.closest('#theme-btn')) {
      const next = { ...state.config, theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' };
      applyTheme(next.theme);
      const { saveConfig } = await import('./store.js');
      saveConfig(next);
      return;
    }
    if (!t.closest('#search-panel')) setSearchPanel(false);
    if (state.filterOpen && !t.closest('#filter-pop')) setFilterPop(false);
    if (pubSuggest && !t.closest('.pub-suggest') && !t.matches('[data-pub-item-input]')) closePubSuggest();
  });
  document.addEventListener('mousedown', (e) => {
    if (pubSuggest && e.target.closest('[data-pub-suggest]')) e.preventDefault();
  });
  let lastViewport = `${window.innerWidth}x${window.innerHeight}`;
  window.addEventListener('resize', () => {
    const cur = `${window.innerWidth}x${window.innerHeight}`;
    if (cur === lastViewport) return;
    const widthChanged = cur.split('x')[0] !== lastViewport.split('x')[0];
    lastViewport = cur;
    const input = pubSuggest?.input;
    // 手机软键盘弹出只改变高度：重算候选窗口位置而不是直接关闭
    if (input?.isConnected && document.activeElement === input && !widthChanged) {
      requestAnimationFrame(() => { if (pubSuggest?.input === input) renderPubSuggest(input); });
    } else {
      closePubSuggest();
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
    } else if (e.target.matches('[data-pub-count]') && pubMask) {
      const n = Number(e.target.value);
      if (n >= 1) syncPubSlots(n);
    } else if (e.target.matches('[data-pub-item-input]') && pubMask) {
      renderPubSuggest(e.target);
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'shop-sort') {
      state.sortBy = e.target.value;
      saveShopPrefs({ sortBy: state.sortBy });
      paintShopBrowser();
    } else if (e.target.matches('[data-pub-count]') && pubMask) {
      syncPubSlots(Number(e.target.value) || 1);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('[data-pub-tpl-name]') && e.key === 'Enter' && pubMask) {
      e.preventDefault();
      savePubTemplate(e.target.value);
      e.target.value = '';
      const editor = pubMask.querySelector('[data-pub-tpl-editor]');
      if (editor) editor.hidden = true;
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('shop-star-card')) {
      e.preventDefault(); e.target.click(); return;
    }
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
      e.preventDefault(); input.focus();
    }
  });
  window.addEventListener('xbgd:game-status', (e) => {
    state.gamePath = e.detail?.path || '';
    if (state.section === 'settings') render();
  });
  window.desktopBridge?.gameGetPath?.().then((p) => {
    if (p && p !== state.gamePath) { state.gamePath = p; if (state.section === 'settings') render(); }
  }).catch(() => {});
}

init().catch((err) => {
  console.error(err);
  $('#main').innerHTML = `<div class="empty">页面加载失败：${esc(err.message)}</div>`;
});
