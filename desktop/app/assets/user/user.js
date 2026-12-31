// 用户端：只读浏览、即时搜索、配置变化实时同步
import { icon } from '../icons.js';
import {
  loadConfig, getConfig, subscribe, startSync, applyTheme,
  esc, safeUrl, formatTime, toast, copyText,
} from '../store.js';
import { loadShopData, refreshLiveShop, buildSearchIndex, searchIndex, searchShopLive, highlight } from '../data.js';
import { parseWikiRoute, renderWikiShell, mountWiki, searchWikiPages, WIKI_SEARCH_ENTRIES } from './wiki.js';
import { loadBwikiHome } from './bwiki-home.js';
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
  bwiki: null,
  bwikiFailed: false,
  homeNewsTab: '最新',
  tradeTab: 'gelian',
  tradeCrop: '',
  tradeSort: 'desc',
  bpKind: 'bp',
  bpPage: 1,
  bpSort: 'latest',
  bpQuery: '',
  mapZone: '',
  mapSel: 0,
  mapQuery: '',
  mutualTab: 'water',
  sanhaSeq: 0,
  heroIdx: 0,
};

const SHOP_PREFS_KEY = 'xbgd-toolbox-shop-prefs-v1';
const META_SECTIONS = ['search', 'settings', 'mutual', 'community', 'ranking', 'tools', 'blueprints', 'maps', 'friends', 'activities', 'planet', 'invite', 'team', 'hub'];
function loadShopPrefs() {
  try { return JSON.parse(localStorage.getItem(SHOP_PREFS_KEY) || '{}'); } catch { return {}; }
}
function saveShopPrefs(patch) {
  try { localStorage.setItem(SHOP_PREFS_KEY, JSON.stringify({ ...loadShopPrefs(), ...patch })); } catch { /* ignore */ }
}

// 外观：材质档位（标准/磨砂/通透）与强调色（取色思路：界面随所选色板着色）
const SURFACES = [['matte', '标准'], ['frost', '磨砂'], ['clear', '通透']];
const ACCENTS = [['cocoa', '可可'], ['amber', '琥珀'], ['teal', '青苔'], ['violet', '紫藤'], ['rose', '绯樱']];
function applyAppearance() {
  const rootEl = document.documentElement;
  if (state.surface === 'frost') delete rootEl.dataset.surface; else rootEl.dataset.surface = state.surface;
  if (state.accent === 'cocoa') delete rootEl.dataset.accent; else rootEl.dataset.accent = state.accent;
}
// 容器变换转场：分区切换用 View Transitions 平滑过渡（安卓 WebView 上交叉淡出会透出白底闪屏，直接切页）
function transitionRender(mutate) {
  const rootEl = document.documentElement;
  const reduced = rootEl.dataset.motionReduce === 'true' || rootEl.dataset.motionEnabled === 'false';
  const isAndroid = rootEl.dataset.client === 'android' || Boolean(window.XbgdAndroid);
  if (reduced || isAndroid || typeof document.startViewTransition !== 'function') { mutate(); return; }
  document.startViewTransition(mutate);
}

const $ = (sel) => document.querySelector(sel);
const SECTION_ICON = {
  home: 'home', shop: 'store', wiki: 'globe', guides: 'book', gallery: 'image', links: 'link', notices: 'bell',
  mutual: 'users', community: 'globe', ranking: 'star', tools: 'sliders', hub: 'sliders',
};

// 星谷板块导航项（插入到「星谷交易」之后；不依赖 config.nav，双端始终可用）
const SANHA_NAVS = [
  { id: 'mutual', label: '星谷互助', icon: 'users' },
  { id: 'community', label: '星谷社区', icon: 'globe' },
  { id: 'ranking', label: '巨物排行榜', icon: 'star' },
  { id: 'tools', label: '社区工具', icon: 'sliders' },
];

// 顶部导航悬停下拉菜单：星谷交易四分类、星谷社区五板块（不含星蓝图）
const NAV_DROPS = {
  shop: () => TRADE_TABS.map(([id, label, ic]) => ({ label, icon: ic, href: '#shop', tradeTab: id })),
  community: () => [
    { label: '星空好友', icon: 'users', href: '#friends' },
    { label: '社区活动', icon: 'bell', href: '#activities' },
    { label: '星球分享', icon: 'globe', href: '#planet' },
    { label: '邀请码', icon: 'tag', href: '#invite' },
    { label: '联机组队', icon: 'shuffle', href: '#team' },
  ],
};

// 完整导航列表：config.nav（去掉攻略库/图片图集）+ 布谷图鉴紧跟星谷交易 + 星谷板块 + 蓝图/地图
function navList(config) {
  const out = [];
  let inserted = false;
  for (const n of visibleNav(config)) {
    if (n.id === 'guides' || n.id === 'gallery' || n.id === 'wiki') continue;
    out.push(n.id === 'shop' ? { ...n, label: '星谷交易' } : n);
    if (n.id === 'shop') {
      out.push({ id: 'wiki', label: '布谷图鉴', icon: 'globe' });
      out.push(...SANHA_NAVS);
      inserted = true;
    }
  }
  if (!inserted) {
    out.push({ id: 'wiki', label: '布谷图鉴', icon: 'globe' });
    out.push(...SANHA_NAVS);
  }
  const at = out.findIndex((n) => n.id === 'tools');
  const embedNavs = [{ id: 'blueprints', label: '蓝图', icon: 'grid' }, { id: 'maps', label: '地图', icon: 'map' }];
  if (at >= 0) out.splice(at + 1, 0, ...embedNavs);
  else out.push(...embedNavs);
  return out;
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || 'home';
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
  return { section, guideId: '', itemQuery: section === 'search' ? '' : q, searchQ: section === 'search' ? q : undefined };
}

function visibleNav(config) {
  return (config.nav || []).filter((n) => n.visible !== false && config.sections?.[n.id]?.visible !== false);
}

function renderBrand() {
  const b = state.config.brand;
  $('#brand').innerHTML = `
    <span class="brand-mark">${icon('grid', 18)}</span>
    <span><span class="brand-title">${esc(b.name)}</span>${b.subtitle ? `<br><span class="brand-sub">${esc(b.subtitle)}</span>` : ''}</span>`;
  $('#theme-btn').innerHTML = icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', 18);
  $('#search-ico').innerHTML = icon('search', 16);
  $('#footer').innerHTML = `<div class="row">${esc(b.footer)}${state.shop?.source ? `<span class="muted">· 数据更新于 ${esc(formatTime(state.shop.fetchedAt))}</span>` : ''}</div>`;
}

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
  const navs = navList(state.config);
  const active = state.guideId ? 'guides' : state.section;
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
      ${slides.length ? `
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
  return `
    <div class="home-wrap">
      ${homeHeroHtml(bw?.events)}
      <div class="home-quick">${HOME_QUICK.map(([label, img, ic]) => `
        <a class="home-tile" href="#wiki/page/${encodeURIComponent(label)}" title="${esc(label)}">
          <span class="home-tile-ico">${icon(ic, 26)}${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>
          <span class="home-tile-label">${esc(label)}</span>
        </a>`).join('')}</div>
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

// 商店网格卡片（参考星布终端商店）：图标 + 名称 + 分类/码数 + 目录价 + 首个星空码色块
function shopCardHtml(g) {
  const first = g.codeList[0];
  const price = g.catalogPrice != null && g.catalogPrice !== '' ? esc(g.catalogPrice) : '';
  return `<button class="shop-item-card" type="button" data-group="${esc(g.name)}" title="${esc(g.name)}">
    <div class="sic-top">
      <div class="item-thumb">${g.iconUrl ? `<img src="${esc(g.iconUrl)}" alt="" loading="lazy">` : icon('tag', 20)}</div>
      <div class="sic-head">
        <div class="sic-name">${esc(g.name)}</div>
        <div class="sic-sub">${esc(g.category)} · <span class="num">${g.codeList.length}</span> 码${g.live ? ' · 在线' : ''}</div>
      </div>
    </div>
    ${price ? `<div class="sic-price"><span class="sic-price-num num">${price}</span><span class="sic-price-label">目录价</span></div>` : '<div class="sic-price sic-price-empty"><span class="sic-price-label">暂无目录价</span></div>'}
    ${first ? `<div class="sic-code"><span class="code-value">${esc(first.code)}</span><span class="sic-code-more num">${g.codeList.length > 1 ? `+${g.codeList.length - 1}` : ''}</span></div>` : '<div class="sic-code sic-code-none">暂无公开码</div>'}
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

// ---- 星空码收藏卡弹层：卡堆叠放 + 左右滑动切卡 ----
function deckCards(g) {
  const q = state.itemQuery.trim().toLowerCase();
  const isCode = /^[a-z0-9]{8}$/.test(q);
  const list = [...g.codeList];
  if (isCode) list.sort((a, b) => (a.code.toLowerCase() === q ? -1 : 0) - (b.code.toLowerCase() === q ? -1 : 0));
  return list;
}

function deckCardEl(g, c, i, total) {
  const el = document.createElement('div');
  el.className = 'deck-card';
  el.dataset.idx = String(i);
  el.innerHTML = `<div class="deck-card-top"><span class="deck-no">${i + 1} / ${total}</span>${c.live ? '<span class="tag tag-primary">在线</span>' : `<span class="deck-count">在售 ${c.count} 次</span>`}</div>
    <div class="deck-card-item">${g.iconUrl ? `<img src="${esc(g.iconUrl)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : icon('tag', 22)}<span class="deck-item-name">${esc(g.name)}</span></div>
    <div class="deck-code">${esc(c.code)}</div>
    <div class="deck-author">来源：${esc(c.author)}</div>
    <button class="btn btn-primary deck-copy" type="button" data-deck-copy="${esc(c.code)}">${icon('copy', 14)}复制星空码</button>
    <span class="deck-star" aria-hidden="true">${icon('star', 14)}</span>`;
  return el;
}

let deckMask = null;

function closeCodeDeck(immediate = false) {
  if (!deckMask) return;
  const el = deckMask;
  deckMask = null;
  state.deck = null;
  document.removeEventListener('keydown', deckKeydown, true);
  if (immediate) { el.remove(); return; }
  el.classList.add('is-closing');
  setTimeout(() => el.remove(), 220);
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

// 展开全部卡片：所有卡片依次排列成网格，鼠标靠近放大对应卡片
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
  if (d.all) deckMask.querySelector(`[data-deck-goto="${d.pos}"]`)?.scrollIntoView({ block: 'nearest' });
}

function openCodeDeck(g) {
  closeCodeDeck(true);
  const cards = deckCards(g);
  state.deck = { g, cards, pos: 0, all: false };
  const mask = document.createElement('div');
  mask.className = 'code-deck-mask';
  mask.innerHTML = `<div class="code-deck" role="dialog" aria-modal="true" aria-label="${esc(g.name)} 星空码卡片">
      <header class="deck-head">
        <div class="deck-head-info"><span class="tag tag-primary">${esc(g.category)}</span><strong class="deck-head-name">${esc(g.name)}</strong><span class="deck-head-count">${cards.length} 个星空码</span></div>
        <button class="deck-close" type="button" data-deck-close aria-label="关闭">${icon('close', 16)}</button>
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
  if (meta) meta.textContent = `${groups.length} 种 · 点击卡片打开星空码`;
  const list = document.getElementById('shop-grid');
  if (list) {
    list.innerHTML = shownGroups.map(shopCardHtml).join('') || '<div class="search-empty">没有匹配的物品类型</div>';
    list.querySelectorAll('img[src]').forEach((el) => { try { window.ImgWhite?.enhance(el); } catch { /* ignore */ } });
  }
  const more = document.getElementById('shop-more');
  if (more) more.innerHTML = groups.length > shownGroups.length
    ? `<button class="btn btn-sm" type="button" data-more-groups>加载更多类型（剩余 <span class="num">${groups.length - shownGroups.length}</span>）</button>` : '';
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
      <div class="shop-bar"><span class="shop-bar-title">格连商店</span><span class="shop-bar-meta num" id="shop-bar-meta">${groups.length} 种 · 点击卡片打开星空码</span>
        ${window.desktopBridge ? `<button class="btn btn-primary btn-sm" type="button" data-publish-open>${icon('upload', 14)}发布商品</button>` : ''}
      </div>
      <div class="shop-grid" id="shop-grid">${shownGroups.map(shopCardHtml).join('') || '<div class="search-empty">没有匹配的物品类型</div>'}</div>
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
  setTimeout(() => el.remove(), 220);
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
        <button class="deck-close" type="button" data-up-close aria-label="关闭">${icon('close', 16)}</button>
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

// 发布格连商店商品弹层：星空码必填（8 位）、昵称选填（≤15 字）、单件/批量两种方式；交互与提示与原站一致
let pubMask = null;
function closePublish(immediate = false) {
  if (!pubMask) return;
  const el = pubMask;
  pubMask = null;
  document.removeEventListener('keydown', pubKeydown, true);
  if (immediate) { el.remove(); return; }
  el.classList.add('is-closing');
  setTimeout(() => el.remove(), 220);
}

function pubKeydown(e) {
  if (pubMask && e.key === 'Escape') { e.preventDefault(); closePublish(); }
}

function openShopPublish() {
  closePublish(true);
  pubMask = document.createElement('div');
  pubMask.className = 'code-deck-mask';
  pubMask.dataset.mode = 'single';
  pubMask.innerHTML = `<div class="code-deck pub-deck" role="dialog" aria-modal="true" aria-label="发布格连商店商品">
      <header class="deck-head">
        <div class="deck-head-info"><span class="tag tag-primary">发布</span><strong class="deck-head-name">发布格连商店商品</strong></div>
        <button class="deck-close" type="button" data-pub-close aria-label="关闭">${icon('close', 16)}</button>
      </header>
      <div class="pub-body">
        <div class="field"><label>星空码 <i class="req">*</i></label>
          <input class="input pub-star" data-pub-star type="text" maxlength="8" placeholder="你的 8 位星空码，如 AB12CD34" autocomplete="off" spellcheck="false"></div>
        <div class="field"><label>昵称 <span class="muted">（选填，15 字以内）</span></label>
          <input class="input" data-pub-name type="text" maxlength="15" placeholder="留空则匿名发布" autocomplete="off"></div>
        <div class="field"><label>发布方式</label>
          <div class="chips">
            <button class="chip is-active" type="button" data-pub-mode="single">单个物品</button>
            <button class="chip" type="button" data-pub-mode="batch">批量（一行一个）</button>
          </div></div>
        <div class="field" data-pub-single><label>物品名称</label>
          <input class="input" data-pub-item type="text" placeholder="要发布的物品名称，如 小麦" autocomplete="off"></div>
        <div class="field" data-pub-count-field><label>数量</label>
          <input class="input" data-pub-count type="number" min="1" value="1"></div>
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
  pubMask.addEventListener('click', (e) => { if (e.target === pubMask) closePublish(); });
  document.addEventListener('keydown', pubKeydown, true);
  pubMask.querySelector('[data-pub-star]')?.focus();
}

async function submitPublish() {
  if (!pubMask || pubMask.dataset.busy === '1') return;
  const star = (pubMask.querySelector('[data-pub-star]')?.value || '').trim().toUpperCase();
  const name = (pubMask.querySelector('[data-pub-name]')?.value || '').trim();
  const mode = pubMask.dataset.mode || 'single';
  if (!/^[A-Z0-9]{8}$/.test(star)) { toast('发布失败：请填写 8 位星空码'); return; }
  if (name.length > 15) { toast('发布失败：昵称需在 15 字以内'); return; }
  const btn = pubMask.querySelector('[data-pub-submit]');
  try {
    pubMask.dataset.busy = '1';
    if (btn) btn.disabled = true;
    if (mode === 'batch') {
      const lines = (pubMask.querySelector('[data-pub-items]')?.value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (!lines.length) { toast('发布失败：请至少填写一个物品名称'); return; }
      await publishShopBatch({ starCode: star, authorName: name, itemNames: lines.slice(0, 30) });
    } else {
      const itemName = (pubMask.querySelector('[data-pub-item]')?.value || '').trim();
      const count = Math.max(1, Math.floor(Number(pubMask.querySelector('[data-pub-count]')?.value) || 1));
      const miyoushe = (pubMask.querySelector('[data-pub-miyoushe]')?.value || '').trim();
      if (!itemName) { toast('发布失败：请填写物品名称'); return; }
      await publishShopItem({ starCode: star, authorName: name, itemName, itemCount: count, miyoushePost: miyoushe });
    }
    toast('发布成功！', 'ok');
    toast('可到「格连商店」页直接联系对方');
    closePublish();
  } catch (err) {
    toast(`发布失败：${err?.message || err}`);
  } finally {
    pubMask.dataset.busy = '0';
    if (btn) btn.disabled = false;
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

// ===== 蓝图 / 地图（布谷终端公开接口，接入数据后自绘 UI，图片走代理直用原站素材） =====
const BP_SORTS = [['latest', '最新'], ['likes', '点赞最多'], ['copies', '使用最多']];
let bpItems = []; // 最近一次列表缓存，供详情弹层取数

function bpKindLabel(kind) { return kind === 'map' ? '地图' : '蓝图'; }

function bpCard(it, kind) {
  const tags = (it.tags || []).slice(0, 3);
  const img = xbgdImg(it.thumb || it.img);
  return `<button class="bp-card" type="button" data-bp-open="${esc(it.id)}" title="${esc(it.title)}">
    <span class="bp-cover"><img src="${esc(img)}" alt="${esc(it.title)}" loading="eager"><i class="bp-kind">${esc(bpKindLabel((it.pm || {}).kind) || bpKindLabel(kind))}</i></span>
    <span class="bp-body">
      <strong class="bp-title">${esc(it.title)}</strong>
      <span class="bp-author">${icon('users', 12)}${esc(it.author || '匿名种星人')}</span>
      ${tags.length ? `<span class="bp-tags">${tags.map((tg) => `<i>${esc(tg)}</i>`).join('')}</span>` : ''}
      <span class="bp-stats num">
        <span title="被使用次数">${icon('download', 12)}${Number(it.copies) || 0}</span>
        <span title="浏览">${icon('eye', 12)}${Number(it.views) || 0}</span>
        <span title="点赞">${icon('check', 12)}${Number(it.likes) || 0}</span>
      </span>
    </span>
  </button>`;
}

function renderBpShell(title, sub) {
  return `<div class="bp-view">
    <div class="page-head"><h1 class="page-title">${esc(title)}</h1><p class="page-sub">${esc(sub)}</p></div>
    <div class="row section" style="justify-content:space-between">
      <div class="chips chip-seg">${BP_SORTS.map(([id, label]) => `<button class="chip ${state.bpSort === id ? 'is-active' : ''}" type="button" data-bp-sort="${id}">${esc(label)}</button>`).join('')}</div>
      <div class="search-box" style="width:250px;height:34px">${icon('search', 15)}<input id="bp-query" type="search" value="${esc(state.bpQuery)}" placeholder="搜索标题 / 作者 / 标签" aria-label="搜索蓝图作品" style="font-size:12px"></div>
    </div>
    <div id="bp-panel">${tradeSkeleton('作品列表')}</div>
    ${tradeSourceBar('布谷终端 · 谷地工坊', 'https://xbgdtool.com/planet/')}
  </div>`;
}

// ===== 蓝图：改回内嵌网页（布谷终端 · 谷地工坊 planet 页；桌面端与安卓端均已放行内嵌头） =====
const PLANET_EMBED_URL = 'https://xbgdtool.com/planet/';
function renderBlueprintsPage() {
  return `<div class="embed-view">
    <div class="page-head"><h1 class="page-title">蓝图</h1><p class="page-sub">布谷终端 · 谷地工坊星球蓝图与作品地图（内嵌网页）</p></div>
    <div class="planet-embed"><iframe src="${PLANET_EMBED_URL}" title="布谷终端 · 谷地工坊" referrerpolicy="no-referrer" allow="clipboard-read; clipboard-write; fullscreen"></iframe></div>
    <div class="notice-bar">${icon('info', 16)}<span>内容由 <a href="${PLANET_EMBED_URL}" target="_blank" rel="noopener noreferrer" style="color:var(--primary-ink)">布谷终端 · 谷地工坊${icon('external', 12)}</a> 提供，可直接在内嵌页面浏览与检索蓝图，登录与实时联机功能请在终端内完成。</span></div>
  </div>`;
}

// ===== 地图页（星屿分布图 + 岛屿图鉴）：数据自布谷终端图鉴包提取的静态快照 =====
const ISLET_KIND = {
  seafish: ['海鱼', 'k-sea'], fish: ['河鱼', 'k-river'], mixfish: ['河海鱼', 'k-mix'], insect: ['昆虫', 'k-insect'],
  tide: ['拾潮', 'k-tide'], ore: ['矿石', 'k-ore'], crop: ['作物', 'k-crop'], special: ['特产', 'k-special'], tidal: ['潮汐星', 'k-tidal'],
};
const MAP_ART = (id) => xbgdImg(`https://xbgdtool.com/starsea-art/map-${id}.webp`);

function renderMapsPage() {
  return `<div class="starsea-view">
    <div class="page-head"><h1 class="page-title">地图</h1><p class="page-sub">星屿分布与岛屿图鉴 · 接入布谷终端数据自绘呈现</p></div>
    <div id="starsea-panel">${tradeSkeleton('星屿地图')}</div>
    ${tradeSourceBar('布谷终端 · 星布终端地图', 'https://xbgdtool.com/')}
  </div>`;
}

function isletCard(it, selected) {
  const kind = ISLET_KIND[it.kind] || [it.kind || '岛屿', ''];
  const goods = [...(it.specialties || []), ...(it.plants || [])].slice(0, 4);
  const flowers = (it.flowers || []).slice(0, 2);
  return `<button class="isle-card${selected ? ' is-active' : ''}${it.late ? ' is-late' : ''}" type="button" data-map-sel="${it.id}" data-zone-q="${esc([it.name, ...goods, ...flowers, ...(it.creatures || []), ...(it.specialties || [])].join(' '))}">
    <span class="isle-card-top"><b>${esc(it.name)}</b>${it.stars >= 3 ? '<i class="isle-star">★ 能量星屿</i>' : ''}${it.late ? '<i class="isle-late">探索解锁</i>' : ''}</span>
    <span class="isle-card-tags"><i class="isle-kind ${kind[1]}">${esc(kind[0])}</i>${it.skill ? `<i class="isle-skill">${esc(it.skill)}</i>` : ''}</span>
    ${goods.length ? `<span class="isle-card-goods">${goods.map((g) => `<i>${esc(g)}</i>`).join('')}${flowers.map((g) => `<i>${esc(g)}</i>`).join('')}</span>` : ''}
    ${(it.creatures || []).length ? `<span class="isle-card-meta num">${it.creatures.length} 种生物</span>` : ''}
  </button>`;
}

async function mountMapsPage() {
  const panel = document.getElementById('starsea-panel');
  if (!panel) return;
  const seq = ++state.sanhaSeq;
  let data;
  try {
    data = await (await fetch(new URL('starsea-map.json', import.meta.url))).json();
  } catch (err) {
    panel.innerHTML = tradeErrorHtml(err);
    return;
  }
  if (seq !== state.sanhaSeq) return;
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
    return;
  }
  const r = data.regions.find((x) => x.id === state.mapZone) || data.regions[0];
  const all = r.islets || [];
  const open = all.filter((it) => !it.late);
  const late = all.filter((it) => it.late);
  const sel = all.some((it) => it.id === state.mapSel) ? state.mapSel : 0;
  const marker = (it) => `
    <button class="isle-marker k-${esc(it.kind)}${it.id === sel ? ' is-active' : ''}${it.late ? ' is-late' : ''}" type="button"
      data-map-sel="${it.id}" style="left:${it.x}%;top:${it.y}%" title="${esc(it.name)}">
      <i>${esc(ISLET_KIND[it.kind]?.[0] || '')}</i><b>${esc(it.name)}</b>${it.stars >= 3 ? '<s>★</s>' : ''}
    </button>`;
  const gate = (g) => `<span class="isle-gate" style="left:${g.x}%;top:${g.y}%" title="${esc(g.label)}">${icon('arrowRight', 12)}<b>${esc(g.label)}</b></span>`;
  panel.innerHTML = `${tabs}
    <div class="starsea-meta section">
      <span>${icon('users', 14)}初遇友邻：${(r.firstEncounters || []).map((n) => `<b>${esc(n)}</b>`).join(' · ')}</span>
      <span>${icon('leaf', 14)}常见材料：${(r.common || []).map((n) => `<b>${esc(n)}</b>`).join(' · ')}</span>
      ${r.unlockNote ? `<span class="muted">${icon('info', 13)}${esc(r.unlockNote)}</span>` : ''}
    </div>
    <div class="starsea-layout section">
      <div class="starsea-map">
        <img src="${MAP_ART(r.id)}" alt="${esc(r.short || r.name)} 星图" draggable="false">
        <span class="isle-station" style="left:${(r.station || [50, 50])[0]}%;top:${(r.station || [50, 50])[1]}%" title="空间站">${icon('home', 12)}<b>空间站</b></span>
        ${(r.gates || []).map(gate).join('')}
        ${all.map(marker).join('')}
        <div class="starsea-legend">
          <span><i class="dot dot-open"></i>初始开放</span>
          <span><i class="dot dot-late"></i>探索解锁</span>
          <span><i class="dot dot-star"></i>★ 能量星屿</span>
        </div>
      </div>
      <div class="starsea-side">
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
    </div>
    <div class="notice-bar section">${icon('info', 14)}<span>岛屿数据与星图素材来自布谷终端（xbgdtool.com），共 ${all.length} 座岛屿；点击地图标记或卡片查看对应岛屿。</span></div>`;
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
}

function bpFiltered(list, kind) {
  const rows = list.filter((it) => ((it.pm || {}).kind || '') === kind);
  if (state.bpSort === 'likes') rows.sort((a, b) => (b.likes || 0) - (a.likes || 0));
  else if (state.bpSort === 'copies') rows.sort((a, b) => (b.copies || 0) - (a.copies || 0));
  else rows.sort((a, b) => (b.created || 0) - (a.created || 0));
  return rows;
}

async function mountBpPage() {
  const panel = document.getElementById('bp-panel');
  if (!panel) return;
  const kind = state.bpKind;
  const seq = ++state.sanhaSeq;
  const qInput = document.getElementById('bp-query');
  if (qInput) {
    qInput.addEventListener('input', () => {
      clearTimeout(qInput._t);
      qInput._t = setTimeout(() => { state.bpQuery = qInput.value; state.bpPage = 1; mountBpPage(); }, 380);
    });
  }
  try {
    const q = state.bpQuery.trim();
    const path = q ? `/v1/blueprints?q=${encodeURIComponent(q)}` : `/v1/blueprints?page=${state.bpPage}`;
    const d = await xbgdGetCached(path);
    if (seq !== state.sanhaSeq) return;
    bpItems = d?.l || [];
    const rows = bpFiltered(bpItems, kind);
    const pages = Number(d?.pages) || 1;
    panel.innerHTML = `
      <div class="shop-summary section">
        <span><b class="num">${rows.length}</b>个${esc(bpKindLabel(kind))}作品</span>
        ${q ? `<span>搜索「${esc(q)}」· 共 <span class="num">${Number(d?.total) || rows.length}</span> 条结果</span>` : `<span>第 <b class="num">${state.bpPage}</b> / <span class="num">${pages}</span> 页 · 站点累计 <span class="num">${Number(d?.total) || 0}</span> 个作品</span>`}
      </div>
      <div class="bp-grid">${rows.map((it) => bpCard(it, kind)).join('') || '<div class="empty">没有匹配的作品</div>'}</div>
      <div class="bp-pager section">
        <button class="btn btn-sm" type="button" data-bp-page="-1" ${state.bpPage <= 1 || q ? 'disabled' : ''}>上一页</button>
        <span class="num muted">第 ${state.bpPage} / ${pages} 页</span>
        <button class="btn btn-sm" type="button" data-bp-page="1" ${state.bpPage >= pages || q ? 'disabled' : ''}>下一页</button>
      </div>`;
    panel.querySelectorAll('img[src]').forEach((el) => {
      el.addEventListener('error', () => { try { el.src = `${el.src.split('&_r=')[0]}&_r=${Date.now() % 1000000}`; } catch { /* ignore */ } }, { once: true });
      try { window.ImgWhite?.enhance(el); } catch { /* ignore */ }
    });
  } catch (err) {
    if (seq !== state.sanhaSeq) return;
    panel.innerHTML = tradeErrorHtml(err);
  }
}

// 作品详情弹层：2D/3D 可交互地图（缩放/平移）、作品信息与链接、下载与导入、物品清单
// 布局数据为布谷终端私有格式，材料明细在其客户端解析；此处呈现服务端高清渲染图与列表元数据
let bpMask = null;
function closeBpDetail(immediate = false) {
  if (!bpMask) return;
  const el = bpMask;
  bpMask = null;
  document.removeEventListener('keydown', bpKeydown, true);
  if (immediate) { el.remove(); return; }
  el.classList.add('is-closing');
  setTimeout(() => el.remove(), 220);
}

function bpKeydown(e) {
  if (bpMask && e.key === 'Escape') { e.preventDefault(); closeBpDetail(); }
}

function bpAccordion(title, ic, body, open = false) {
  return `<details class="bp-acc"${open ? ' open' : ''}>
    <summary>${icon(ic, 14)}<span>${esc(title)}</span>${icon('chevDown', 13)}</summary>
    <div class="bp-acc-body">${body}</div>
  </details>`;
}

function wireBpViewer(mask) {
  const stage = mask.querySelector('.bp-stage');
  const img = mask.querySelector('.bp-stage img');
  if (!stage || !img) return;
  let scale = 1, tx = 0, ty = 0, panning = null;
  const apply = () => {
    const is3d = stage.dataset.view === '3d';
    const s = scale * (is3d ? 1.3 : 1);
    img.style.transform = is3d
      ? `translate(${tx}px, ${ty}px) scale(${s}) rotateX(46deg)`
      : `translate(${tx}px, ${ty}px) scale(${scale})`;
  };
  const zoom = (f, cx, cy) => {
    const prev = scale;
    scale = Math.min(8, Math.max(0.4, scale * f));
    const k = scale / prev;
    if (cx !== undefined) {
      const r = stage.getBoundingClientRect();
      const px = cx - r.left - r.width / 2;
      const py = cy - r.top - r.height / 2;
      tx = px - (px - tx) * k;
      ty = py - (py - ty) * k;
    }
    apply();
  };
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
  }, { passive: false });
  stage.addEventListener('pointerdown', (e) => {
    panning = { x: e.clientX, y: e.clientY, tx, ty };
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('is-grabbing');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!panning) return;
    tx = panning.tx + (e.clientX - panning.x);
    ty = panning.ty + (e.clientY - panning.y);
    apply();
  });
  const stop = () => { panning = null; stage.classList.remove('is-grabbing'); };
  stage.addEventListener('pointerup', stop);
  stage.addEventListener('pointercancel', stop);
  stage.querySelector('[data-bp-zoom="in"]').addEventListener('click', () => zoom(1.3));
  stage.querySelector('[data-bp-zoom="out"]').addEventListener('click', () => zoom(1 / 1.3));
  stage.querySelector('[data-bp-zoom="reset"]').addEventListener('click', () => { scale = 1; tx = 0; ty = 0; apply(); });
  stage.querySelectorAll('[data-bp-view]').forEach((btn) => btn.addEventListener('click', () => {
    const v = btn.dataset.bpView;
    stage.dataset.view = v;
    stage.querySelectorAll('[data-bp-view]').forEach((b) => b.classList.toggle('is-active', b === btn));
    scale = 1; tx = 0; ty = 0; apply();
  }));
}

function openBpDetail(id) {
  const it = bpItems.find((x) => x.id === id);
  if (!it) return;
  closeBpDetail(true);
  const pm = it.pm || {};
  const tags = it.tags || [];
  const links = pm.links || [];
  const kindText = esc(bpKindLabel(pm.kind) || '作品');
  const facts = [
    pm.w ? `${pm.w} × ${pm.h} 格` : '',
    pm.objs ? `${Number(pm.objs)} 物件` : '',
    pm.steps ? `${Number(pm.steps)} 步` : '',
    `${Number(it.copies) || 0} 人使用`,
    `${Number(it.views) || 0} 浏览`,
    `${Number(it.likes) || 0} 点赞`,
  ].filter(Boolean);
  const linksBody = links.length
    ? `<div class="bp-links">${links.map((l) => `<a class="btn btn-sm" href="${esc(l.u)}" target="_blank" rel="noopener noreferrer">${icon('external', 13)}${esc(l.t || '相关链接')}</a>`).join('')}</div>`
    : '<p class="bp-acc-empty">作者未附加外链</p>';
  const infoBody = `<div class="bp-facts num">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}
      ${pm.app ? `<span>客户端 ${esc(pm.app)}</span>` : ''}${pm.ver ? `<span>版本 ${esc(pm.ver)}</span>` : ''}</div>
    ${(tags.length ? `<div class="bp-tags">${tags.map((tg) => `<i>${esc(tg)}</i>`).join('')}</div>` : '')}
    ${linksBody}`;
  const downloadBody = `
    <div class="bp-links">
      <a class="btn btn-primary btn-sm" href="https://xbgdtool.com/planet/" target="_blank" rel="noopener noreferrer">${icon('external', 13)}到布谷终端导入该蓝图</a>
      ${it.title ? `<button class="btn btn-sm" type="button" data-copy="${esc(it.title)}">${icon('copy', 13)}复制作品标题</button>` : ''}
    </div>
    <p class="field-hint">蓝图的复制、联机搭建与晒图请在布谷终端客户端登录后完成，此处提供浏览与检索。</p>`;
  const cost = Number(pm.coins) || 0;
  bpMask = document.createElement('div');
  bpMask.className = 'code-deck-mask';
  bpMask.innerHTML = `<div class="code-deck bp-deck bp-deck-wide" role="dialog" aria-modal="true" aria-label="${esc(it.title)}">
      <header class="deck-head">
        <div class="deck-head-info"><span class="tag tag-primary">${kindText}</span><strong class="deck-head-name">${esc(it.title)}</strong></div>
        <button class="deck-close" type="button" data-bp-close aria-label="关闭">${icon('close', 16)}</button>
      </header>
      <div class="bp-detail-body">
        <div class="bp-detail-left">
          <div class="bp-stage" data-view="2d">
            <img src="${esc(xbgdImg(it.img || it.thumb))}" alt="${esc(it.title)}" draggable="false">
            <div class="bp-stage-bar">
              <div class="chips chip-seg">
                <button class="chip is-active" type="button" data-bp-view="2d">2D</button>
                <button class="chip" type="button" data-bp-view="3d">3D</button>
              </div>
              <div class="bp-stage-tools">
                <button class="bp-tool" type="button" data-bp-zoom="in" title="放大">${icon('plus', 14)}</button>
                <button class="bp-tool" type="button" data-bp-zoom="out" title="缩小">${icon('minimize', 14)}</button>
                <button class="bp-tool" type="button" data-bp-zoom="reset" title="重置视图">${icon('refresh', 14)}</button>
              </div>
            </div>
          </div>
          <div class="bp-cost num">${cost ? `<span>预计花费 <b>${cost}</b> 金币</span>` : ''}${pm.steps ? `<span>建造步骤 ${Number(pm.steps)} 步</span>` : ''}<span>共 ${Number(pm.objs) || 0} 个物件 · 点击地图可拖动，滚轮缩放</span></div>
          <div class="bp-acc-list">
            ${bpAccordion('作品信息与链接', 'info', infoBody, true)}
            ${bpAccordion('下载与导入', 'download', downloadBody, false)}
          </div>
        </div>
        <div class="bp-detail-info">
          <div class="bp-author">${icon('users', 12)}${esc(it.author || '匿名种星人')}${it.created ? ` · <span class="num">${esc(formatTime(new Date(it.created * 1000)))}</span>` : ''}</div>
          ${it.desc ? `<p class="bp-desc">${esc(it.desc)}</p>` : '<p class="bp-desc muted">作者没有填写描述。</p>'}
          <div class="bp-acc-list">
            ${bpAccordion('物品清单', 'grid', `<div class="bp-facts num">
                <span>物件 ${Number(pm.objs) || 0} 个</span>
                <span>占地 ${pm.w || '?'} × ${pm.h || '?'} 格</span>
                ${cost ? `<span>花费 ${cost} 金币</span>` : ''}
                ${pm.size ? `<span>蓝图体积 ${(Number(pm.size) / 1024).toFixed(1)} KB</span>` : ''}
              </div>
              <p class="field-hint">完整材料明细（每样物品与数量）由布谷终端客户端解析蓝图数据生成，可在其作品页「物品清单」查看。</p>`, true)}
          </div>
          <p class="field-hint">作品由 <a href="https://xbgdtool.com/planet/" target="_blank" rel="noopener noreferrer" style="color:var(--primary-ink)">布谷终端 · 谷地工坊${icon('external', 12)}</a> 提供。</p>
        </div>
      </div>
    </div>`;
  bpMask.addEventListener('click', (e) => { if (e.target === bpMask) closeBpDetail(); });
  document.body.appendChild(bpMask);
  document.addEventListener('keydown', bpKeydown, true);
  wireBpViewer(bpMask);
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
    <div class="page-head"><h1 class="page-title">星球分享</h1><p class="page-sub">布谷终端 · 玩家星球展示与蓝图分享</p></div>
    <div class="trade-state" style="padding:40px 16px">${icon('globe', 20)}<span>星球分享与蓝图浏览在布谷终端星球页提供</span>
      <a class="btn btn-primary btn-sm" href="https://xbgdtool.com/planet/" target="_blank" rel="noopener noreferrer">${icon('external', 14)}打开星球分享</a></div>
    <div class="trade-grid">${[
      ['蓝图（软件内浏览）', '在软件内直接打开布谷终端星球页', '#blueprints', 'grid'],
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
  // 六个布谷终端工具；谷地工坊等内置于布谷终端，此处提供入口（终端内打开）
  ['谷地工坊', '浏览器地图编辑器：先规划再进游戏搭建', 'https://xbgdtool.com/planet/', 'map'],
  ['布谷小调', '星布谷地音乐盒与乐曲工具', 'https://xbgdtool.com/desktop/', 'zap'],
  ['花果布局规划', '花田杂交布局推演助手', 'https://www.taptap.cn/tools/38524', 'leaf'],
  ['地砖画生成器', '用家具地砖拼出像素画', 'https://xbgdtool.com/desktop/', 'grid'],
  ['种星乐事', '种星日常趣事与玩法记录', 'https://xbgdtool.com/desktop/', 'star'],
  ['布谷终端', '星布谷地玩家全能终端（含全部工具）', 'https://xbgdtool.com/desktop/', 'sliders'],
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

// ===== 安卓端「工具」页：移动端工具聚合入口（星谷交易 / 星谷社区 / 布谷终端 / 图鉴实用工具） =====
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
    title: '布谷终端', note: '星布谷地玩家终端', icon: 'sliders',
    items: [
      ['蓝图', '谷地工坊内嵌网页', '#blueprints', 'grid', {}],
      ['地图', '星屿分布与岛屿图鉴', '#maps', 'map', {}],
      ['社区工具', '布谷终端六件工具', '#tools', 'sliders', {}],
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
    <div class="page-head"><h1 class="page-title">工具</h1><p class="page-sub">星谷交易、星谷社区、布谷终端与实用工具快捷入口</p></div>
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
      ${g ? renderGuideDetailBody(g) : '<div class="empty">从左侧选择一篇攻略查看详情。</div>'}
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
      <input class="fs-input" data-fs-input type="search" autocomplete="off" enterkeyhint="search" placeholder="搜索图鉴、攻略、物品、星空码…" aria-label="搜索" />
      <button class="fs-clear" type="button" data-fs-clear aria-label="清空" hidden>${icon('close', 13)}</button>
      <button class="fs-btn fs-search-btn" type="button" data-fs-search aria-label="搜索（长按拖动窗口）" title="点击搜索 · 长按拖动">${icon('search', 19)}</button>
      <button class="fs-btn" type="button" data-fs-expand aria-label="放大为大悬浮窗" title="放大">${icon('expandDiag', 17)}</button>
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

  // 搜索按钮：点击搜索；长按拖动整个搜索框（用屏幕坐标避免窗口移动反馈导致闪跳）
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
  searchBtn?.addEventListener('contextmenu', (e) => e.preventDefault());
  searchBtn?.addEventListener('click', () => { if (!suppressClick) performFloatSearch(); });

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
      <div class="settings-row"><span class="row-label">界面材质</span>
        <span class="chips">${SURFACES.map(([v, label]) => `<button class="chip ${state.surface === v ? 'is-active' : ''}" type="button" data-set-surface="${v}">${label}</button>`).join('')}</span></div>
      <div class="settings-row"><span class="row-label">强调色</span>
        <span class="chips">${ACCENTS.map(([v, label]) => `<button class="chip ${state.accent === v ? 'is-active' : ''}" type="button" data-set-accent="${v}">${label}</button>`).join('')}</span></div>
    </div>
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
      <div class="settings-row"><span class="row-label">放大化优先打开</span>
        <span class="chips">
          <button class="chip ${state.expandPrefer !== 'app' ? 'is-active' : ''}" type="button" data-expand-prefer="pinned">锁定置顶悬浮窗</button>
          <button class="chip ${state.expandPrefer === 'app' ? 'is-active' : ''}" type="button" data-expand-prefer="app">正常软件页面</button>
        </span></div>
      <p class="field-hint">快捷键支持单键（如 F8）与组合键（如 Ctrl+Alt+G、Ctrl+Shift+S）：点击“设置快捷键”后直接按下目标按键，Esc 取消。悬浮搜索框和大悬浮窗点击放大化时，按上方设置打开锁定置顶悬浮窗或正常软件页面；电脑端不设悬浮球。</p>` : ''}
    </div>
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

function render() {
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
  const sectionChanged = state.prevSection !== state.section;
  state.prevSection = state.section;
  renderBrand();
  renderNav();
  const navIds = navList(state.config).map((n) => n.id);
  if (!navIds.includes(state.section) && !META_SECTIONS.includes(state.section)) state.section = navIds[0] || 'home';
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
    case 'blueprints': html = renderBlueprintsPage(); break;
    case 'maps': html = renderMapsPage(); break;
    case 'friends': html = renderFriendsPage(); break;
    case 'activities': html = sanhaPageShell('社区活动', '星光小站 · 社区活动与报名'); break;
    case 'planet': html = renderPlanetPage(); break;
    case 'invite': html = sanhaPageShell('邀请码', '星光小站 · 组队邀请码'); break;
    case 'team': html = renderTeamPage(); break;
    default: html = renderHome();
  }
  $('#main').innerHTML = html;
  if (sectionChanged) {
    const main = $('#main');
    main.classList.remove('page-in');
    void main.offsetWidth;
    main.classList.add('page-in');
  }
  $('#footer').innerHTML += '';
  relocateSearch();
  if (state.section === 'wiki') mountWiki(document.getElementById('wiki-root'), state.wiki);
  if (state.section === 'search') paintSearchPageResults();
  if (state.section === 'settings') paintSettingsMotion();
  if (state.section === 'shop') mountTradeTab();
  if (state.section === 'maps') mountMapsPage();
  if (state.section === 'mutual') mountMutualPage();
  if (state.section === 'community') mountCommunityPage();
  if (state.section === 'ranking') mountRankingPage();
  if (state.section === 'activities') mountActivitiesPage();
  if (state.section === 'invite') mountInvitePage();
  if (state.section === 'team') mountTeamPage();
  if (state.section === 'friends') mountFriendsPage();
  if (state.section === 'home') { mountHomeFx(); mountHeroCarousel(); }
}

function paintSearchResults(q, results) {
  const panel = $('#search-panel');
  if (!panel || $('#search-input').value.trim() !== q) return;
  state.searchResults = results;
  state.activeResult = 0;
  panel.innerHTML = results.length
    ? results.map((r, idx) => searchCardHtml(r, idx, q, 'data-result', idx === 0 ? 'is-active' : '')).join('')
    : `<div class="search-empty">没有找到与「${esc(q)}」相关的内容</div>`;
  panel.hidden = false;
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
  if (!q) { panel.hidden = true; panel.innerHTML = ''; state.searchResults = []; return; }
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
  try {
    const savedPrio = localStorage.getItem('xbgd-search-priority');
    state.searchPriority = savedPrio === 'wiki' ? 'wiki' : 'recipe';
  } catch { /* ignore */ }
  try {
    if (new URLSearchParams(location.search).has('floatsearch')) {
      state.floatSearch = true;
      document.documentElement.dataset.floatsearch = '1';
      document.body.classList.add('floatsearch');
    }
  } catch { /* ignore */ }
  startSync();
  const prefs = loadShopPrefs();
  state.codeLimit = Math.min(200, Math.max(1, Number(prefs.codeLimit) || 12));
  state.sortBy = ['codes', 'name', 'recent'].includes(prefs.sortBy) ? prefs.sortBy : 'codes';
  state.viewStyle = prefs.viewStyle === 'grid' ? 'grid' : 'list';
  state.tradeTab = ['vegetable', 'gelian', 'consignment', 'wanted'].includes(prefs.tradeTab) ? prefs.tradeTab : 'gelian';
  state.surface = SURFACES.some(([v]) => v === prefs.surface) ? prefs.surface : 'frost';
  state.accent = ACCENTS.some(([v]) => v === prefs.accent) ? (prefs.accent === 'sky' ? 'cocoa' : prefs.accent) : 'cocoa';
  applyAppearance();
  const config = await loadConfig();
  state.config = config;
  state.shop = await loadShopData(config);
  state.index = buildFullSearchIndex(config,state.shop);
  const route = parseHash();
  state.section = route.section;
  if (route.searchQ !== undefined) state.searchPage.q = route.searchQ;
  state.wiki = route.wiki || { view: 'portal' };
  state.guideId = route.guideId || '';
  state.itemQuery = route.itemQuery || '';
  render();

  // 首页 BWiki 数据（公告/当期活动）：先渲染本地公告，拉取成功后静默重绘
  loadBwikiHome().then((data) => {
    state.bwiki = data;
    state.bwikiFailed = false;
    if (state.section === 'home') render();
  }).catch(() => {
    if (state.bwiki) return;
    state.bwikiFailed = true;
    if (state.section === 'home') render();
  });

  // 后台定时自动拉取最新 BWiki 首页数据（30 分钟；页面隐藏时跳过），保持当期动态时间同步
  setInterval(() => {
    if (document.hidden) return;
    loadBwikiHome({ force: true }).then((data) => {
      state.bwiki = data;
      state.bwikiFailed = false;
      if (state.section === 'home') render();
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
    const route = parseHash();
    state.section = route.section;
    if (route.searchQ !== undefined) state.searchPage.q = route.searchQ;
    state.wiki = route.wiki || { view: 'portal' };
    state.guideId = route.guideId || '';
    if (route.itemQuery !== undefined) { state.itemQuery = route.itemQuery || ''; state.visibleItems = 24; }
    state.liveItems = [];
    state.selectedGroup = '';
    state.expandedCodes = false;
    state.groupLimit = 60;
    state.filterOpen = false;
    state.category = '全部';
    transitionRender(() => render());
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
    // 蓝图 / 地图：排序、翻页、搜索、详情
    const bpSortEl = t.closest('[data-bp-sort]');
    if (bpSortEl) {
      state.bpSort = bpSortEl.dataset.bpSort;
      bpSortEl.parentElement.querySelectorAll('[data-bp-sort]').forEach((el) => el.classList.toggle('is-active', el === bpSortEl));
      mountBpPage();
      return;
    }
    const bpPageEl = t.closest('[data-bp-page]');
    if (bpPageEl && !bpPageEl.disabled) {
      state.bpPage = Math.max(1, state.bpPage + Number(bpPageEl.dataset.bpPage || 0));
      const panel = document.getElementById('bp-panel');
      if (panel) panel.scrollIntoView({ block: 'start' });
      mountBpPage();
      return;
    }
    const bpOpen = t.closest('[data-bp-open]');
    if (bpOpen) { openBpDetail(bpOpen.dataset.bpOpen); return; }
    if (bpMask && t.closest('[data-bp-close]')) { closeBpDetail(); return; }
    // 星屿地图：区域切换 / 标记与卡片选中
    const mapZoneEl = t.closest('[data-map-zone]');
    if (mapZoneEl) { state.mapZone = mapZoneEl.dataset.mapZone; state.mapSel = 0; mountMapsPage(); return; }
    const mapSelEl = t.closest('[data-map-sel]');
    if (mapSelEl) { state.mapSel = Number(mapSelEl.dataset.mapSel) || 0; mountMapsPage(); return; }
    const tradeRetry = t.closest('[data-trade-retry]');
    if (tradeRetry) { mountTradeTab(); mountMutualPage(); mountRankingPage(); mountCommunityPage(); return; }
    const mutualTabEl = t.closest('[data-mutual-tab]');
    if (mutualTabEl) { state.mutualTab = mutualTabEl.dataset.mutualTab; render(); return; }
    // 发布格连商店商品弹层
    const pubOpen = t.closest('[data-publish-open]');
    if (pubOpen) { openShopPublish(); return; }
    if (pubMask && t.closest('[data-pub-close]')) { closePublish(); return; }
    const pubMode = t.closest('[data-pub-mode]');
    if (pubMode && pubMask) {
      pubMask.dataset.mode = pubMode.dataset.pubMode;
      pubMask.querySelectorAll('[data-pub-mode]').forEach((el) => el.classList.toggle('is-active', el === pubMode));
      const single = pubMask.querySelector('[data-pub-single]');
      const countField = pubMask.querySelector('[data-pub-count-field]');
      const batch = pubMask.querySelector('[data-pub-batch]');
      if (single) single.hidden = pubMask.dataset.mode !== 'single';
      if (countField) countField.hidden = pubMask.dataset.mode !== 'single';
      if (batch) batch.hidden = pubMask.dataset.mode !== 'batch';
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
        toast('已拉取最新 BWiki 数据', 'ok');
      }).catch((err) => {
        if (state.section === 'home') render();
        toast(`刷新失败：${err?.message || err}`);
      });
      return;
    }
    // 设置页：主题 / 动态效果 / 悬浮窗 / 数据 / 关于
    const setTheme = t.closest('[data-set-theme]');
    if (setTheme) {
      const { saveConfig } = await import('./store.js');
      saveConfig({ ...state.config, theme: setTheme.dataset.setTheme });
      render();
      return;
    }
    const setSurface = t.closest('[data-set-surface]');
    if (setSurface) {
      state.surface = SURFACES.some(([v]) => v === setSurface.dataset.setSurface) ? setSurface.dataset.setSurface : 'frost';
      saveShopPrefs({ surface: state.surface });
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
      paintShopBrowser();
      const { groups: deckGroups } = buildGroups();
      const deckG = deckGroups.find((x) => x.name === state.selectedGroup);
      if (deckG) openCodeDeck(deckG);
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
