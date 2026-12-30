// 只读 Wiki 页面系统：实时读取星布谷地 BWiki（MediaWiki API，origin=* 支持跨域），
// 以 Wiki 风格重绘门户/搜索/文章页；页面 HTML 在影子 DOM 中安全净化渲染并保留原站内联样式；
// 无法直接转换的交互内容通过「原站窗口」内嵌 BWiki 原始页面展示。不含任何登录、注册或编辑功能。
import { icon } from '../icons.js';
import { getConfig, esc, formatTime, toast, copyText } from '../store.js';

const WIKI_ORIGIN = 'https://wiki.biligame.com';
const WIKI_PATH = '/xbgd';
const WIKI_API = `${WIKI_ORIGIN}${WIKI_PATH}/api.php`;
const WIKI_HOME_TITLE = '首页';
const API_TIMEOUT = 15000;
const TTL_PORTAL = 10 * 60 * 1000;
const TTL_ARTICLE = 5 * 60 * 1000;
const TTL_SEARCH = 2 * 60 * 1000;

const PORTAL_GROUPS = [
  {
    title: '核心图鉴',
    desc: '条目列表、图鉴属性与图片均实时读取自 BWiki',
    items: [
      { title: '植物', desc: '作物、花卉与果实图鉴', icon: 'leaf' },
      { title: '生物', desc: '鱼类、昆虫与海岸生物', icon: 'fish' },
      { title: '菜肴', desc: '食谱、食材与厨具', icon: 'bowl' },
      { title: '家具', desc: '室内外家具与套组', icon: 'chair' },
      { title: '服饰', desc: '套装、发型与配饰', icon: 'shirt' },
      { title: '友邻图鉴', desc: '入住友邻、职业与档案', icon: 'users' },
    ],
  },
  {
    title: '探索与指南',
    desc: '星球建设、季节玩法与 Wiki 专题页',
    items: [
      { title: '新手指南', desc: '入门操作与基础玩法', icon: 'book' },
      { title: '星球建设', desc: '区域规划与设施布置', icon: 'map' },
      { title: '星海旅行', desc: '航线、岛屿与旅行玩法', icon: 'globe' },
      { title: '动作', desc: '表情动作与获取方式', icon: 'star' },
      { title: '创想卡集', desc: '家具制作材料与配方', icon: 'grid' },
      { title: '交换日记背景', desc: '友邻交换日记与插图', icon: 'image' },
      { title: '万象馆', desc: '馆藏与收集图鉴', icon: 'book' },
      { title: '友邻档案', desc: '友邻详细信息总览', icon: 'users' },
    ],
  },
];

// BWiki XbgdCodex 各图鉴页字段与筛选维度（与 MediaWiki:Gadget-XbgdCodex.js 的 CFG 顺序一致）
const CODEX_CFG = {
  '植物': {
    x: ['产地', '果实类型', '类型'],
    filters: [{ key: 'x1', label: '产地' }, { key: 'x2', label: '果实' }, { key: 'x3', label: '类型' }, { key: 'group', label: '分组' }],
  },
  '生物': {
    x: ['活跃季节', '出没时间', '产地', '活跃天气', '出没地', '体型'],
    filters: [{ key: 'x1', label: '季节' }, { key: 'x2', label: '时间' }, { key: 'x3', label: '地区' }, { key: 'x4', label: '天气' }, { key: 'x5', label: '出没地' }, { key: 'x6', label: '尺寸' }, { key: 'group', label: '分组' }],
  },
  '菜肴': {
    x: ['难度', '厨具'],
    filters: [{ key: 'x1', label: '难度' }, { key: 'x2', label: '厨具' }, { key: 'group', label: '分组' }],
  },
  '家具': {
    x: ['细分', '所属套组'],
    filters: [{ key: 'x1', label: '细分' }, { key: 'x2', label: '套组' }, { key: 'group', label: '分组' }],
  },
  '服饰': {
    x: ['风格', '细分', '所属套组'],
    filters: [{ key: 'x1', label: '风格' }, { key: 'x2', label: '细分' }, { key: 'x3', label: '套装' }, { key: 'group', label: '分组' }],
  },
  '杂物': { x: [], filters: [] },
};

const cache = new Map();
let mountSeq = 0;
let pendingAnchor = '';
let activeRoot = null;
let activeRoute = { view: 'portal' };

function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function configuredHomeUrl() {
  try {
    const url = getConfig()?.sections?.wiki?.url;
    if (typeof url === 'string' && /^https:\/\/wiki\.biligame\.com\/xbgd\//.test(url)) return url;
  } catch { /* ignore */ }
  return wikiPageUrl(WIKI_HOME_TITLE);
}

function configuredHomeTitle() {
  try {
    const url = new URL(configuredHomeUrl());
    const prefix = `${WIKI_PATH}/`;
    if (!url.pathname.startsWith(prefix)) return WIKI_HOME_TITLE;
    const title = safeDecode(url.pathname.slice(prefix.length)).replace(/\/+$/, '');
    return title || WIKI_HOME_TITLE;
  } catch { return WIKI_HOME_TITLE; }
}

function wikiPageUrl(title) {
  return `${WIKI_ORIGIN}${WIKI_PATH}/${encodeURIComponent(title || WIKI_HOME_TITLE)}`;
}

function stripTags(html) {
  try {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    return (tpl.content.textContent || '').replace(/\s+/g, ' ').trim();
  } catch { return String(html || ''); }
}

function cached(key, ttl, loader, force = false) {
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.t < ttl) return hit.p;
  const p = loader().catch((err) => { cache.delete(key); throw err; });
  cache.set(key, { t: Date.now(), p });
  return p;
}

async function api(params, { ttl = TTL_PORTAL, force = false } = {}) {
  const key = `api:${JSON.stringify(params)}`;
  return cached(key, ttl, async () => {
    const url = new URL(WIKI_API);
    url.searchParams.set('format', 'json');
    url.searchParams.set('origin', '*');
    url.searchParams.set('utf8', '1');
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT);
    try {
      const res = await fetch(url.toString(), {
        signal: controller.signal,
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`BWiki 接口返回 HTTP ${res.status}`);
      const data = await res.json();
      if (data && data.error) {
        const err = new Error(data.error.info || data.error.code || 'BWiki 接口错误');
        err.code = data.error.code || 'api_error';
        throw err;
      }
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('BWiki 接口请求超时，请检查网络后重试');
      throw err;
    } finally { clearTimeout(timer); }
  }, force);
}

// ---------------- 路由 ----------------
export function parseWikiRoute(rawHash) {
  const raw = String(rawHash || '').replace(/^#/, '');
  if (!raw.startsWith('wiki')) return { view: 'portal' };
  if (raw === 'wiki' || raw === 'wiki/') return { view: 'portal' };
  if (raw.startsWith('wiki/page/')) {
    const title = safeDecode(raw.slice('wiki/page/'.length)).replace(/\/+$/, '');
    return title ? { view: 'page', title } : { view: 'portal' };
  }
  if (raw.startsWith('wiki/search/')) {
    const query = safeDecode(raw.slice('wiki/search/'.length));
    return { view: 'search', query };
  }
  if (raw === 'wiki/search') return { view: 'search', query: '' };
  if (raw.startsWith('wiki/site')) {
    const rest = raw.slice('wiki/site'.length).replace(/^\//, '');
    const title = rest ? safeDecode(rest).replace(/\/+$/, '') : '';
    return { view: 'site', title };
  }
  return { view: 'portal' };
}

export function renderWikiShell() {
  return '<div class="wiki-view" id="wiki-root"><div class="wk-loading-shell"><span class="wk-spinner"></span>正在打开星布谷地 WIKI…</div></div>';
}

// ---------------- 顶部栏与通用部件 ----------------
function topbar({ breadcrumb = '', showSearch = true, searchQuery = '', actions = '' } = {}) {
  return `<div class="wk-topbar">
    <div class="wk-topbar-inner">
      <button class="wk-back" type="button" data-wiki-back aria-label="返回上一页" title="返回上一页">${icon('arrowLeft', 16)}<span>返回</span></button>
      <a class="wk-brand" href="#wiki" aria-label="返回 Wiki 首页">
        <span class="wk-brand-mark">${icon('globe', 16)}</span>
        <span class="wk-brand-text"><strong>星布谷地 WIKI</strong><small>只读浏览</small></span>
      </a>
      <nav class="wk-breadcrumb" aria-label="面包屑导航">${breadcrumb || '<span class="wk-crumb-current">Wiki 首页</span>'}</nav>
      <div class="wk-topbar-spacer"></div>
      ${showSearch ? `<form class="wk-search-mini" data-wiki-search-form role="search">
        <span class="wk-search-ico">${icon('search', 15)}</span>
        <input type="search" name="q" value="${esc(searchQuery)}" placeholder="搜索 BWiki 页面…" aria-label="搜索 BWiki 页面" autocomplete="off" />
        <button class="btn btn-sm" type="submit">搜索</button>
      </form>` : ''}
      ${actions ? `<div class="wk-topbar-actions">${actions}</div>` : ''}
    </div>
  </div>`;
}

function crumb(items) {
  return items.map((item, index) => {
    const sep = index > 0 ? '<span class="wk-sep">›</span>' : '';
    if (item.href) return `${sep}<a href="${esc(item.href)}">${esc(item.label)}</a>`;
    return `${sep}<span class="wk-crumb-current">${esc(item.label)}</span>`;
  }).join('');
}

function statsHtml(stats, error) {
  if (error) return `<span class="wk-stats-error">实时统计暂不可用：${esc(error.message || '网络错误')}</span>`;
  if (!stats) return '<span class="wk-stats-loading"><span class="wk-spinner sm"></span>正在读取 WIKI 统计…</span>';
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v).toLocaleString('zh-CN') : '—');
  return `<span><b>${n(stats.articles)}</b> 条目</span><span><b>${n(stats.images)}</b> 图片</span><span><b>${n(stats.pages)}</b> 页面</span>`;
}

// ---------------- 门户页 ----------------
function portalHtml() {
  const homeTitle = configuredHomeTitle();
  const groupHtml = PORTAL_GROUPS.map((group) => `<section class="wk-portal-section">
    <div class="wk-portal-head"><h2>${esc(group.title)}</h2><span>${esc(group.desc)}</span></div>
    <div class="wk-portal-grid">${group.items.map((item) => `<a class="wk-portal-card" href="#wiki/page/${encodeURIComponent(item.title)}">
      <span class="wk-portal-ico">${icon(item.icon, 20)}</span>
      <span class="wk-portal-body"><strong>${esc(item.title)}</strong><small>${esc(item.desc)}</small></span>
      ${icon('chevronRight', 15)}
    </a>`).join('')}</div>
  </section>`).join('');

  return `${topbar({
    showSearch: false,
    actions: `<a class="btn btn-sm" href="#wiki/site/${encodeURIComponent(homeTitle)}">${icon('browser', 14)}<span>原站窗口</span></a>`,
  })}
  <section class="wk-hero">
    <div class="wk-hero-inner">
      <div class="wk-hero-kicker">星布谷地 WIKI · 只读页面系统</div>
      <h1>星布谷地 WIKI</h1>
      <p>完整读取 BWiki 原站的文字、表格、图鉴与图片内容；只读浏览，无登录与编辑。交互式小工具无法直接转换时，可在「原站窗口」中加载 BWiki 原始页面。</p>
      <form class="wk-hero-search" data-wiki-search-form role="search">
        <span class="wk-hero-search-ico">${icon('search', 18)}</span>
        <input type="search" name="q" placeholder="搜索植物、生物、菜肴、家具、友邻、攻略…" aria-label="搜索 BWiki 页面" autocomplete="off" />
        <button class="btn btn-primary" type="submit">${icon('search', 15)}搜索 WIKI</button>
      </form>
      <div class="wk-hero-stats" data-wiki-stats><span class="wk-stats-loading"><span class="wk-spinner sm"></span>正在读取 WIKI 统计…</span></div>
      <div class="wk-hero-actions">
        <button class="btn wk-btn-ghost" type="button" data-wiki-random>${icon('shuffle', 15)}随机条目</button>
        <a class="btn wk-btn-ghost" href="${esc(configuredHomeUrl())}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}在浏览器打开 BWiki</a>
      </div>
    </div>
  </section>
  <div class="wk-portal-body">
    ${groupHtml}
    <section class="wk-portal-origin">
      <div class="wk-portal-origin-copy">
        <h2>${icon('browser', 18)}BWiki 原站窗口</h2>
        <p>部分页面包含筛选器、轮播、选项卡或登录后才能使用的小工具，只读页面无法完全转换；点击即可在工具箱内绘制的窗口中加载 BWiki 原始页面，保持与原站一致的交互。</p>
      </div>
      <div class="wk-portal-origin-actions">
        <a class="btn btn-primary" href="#wiki/site/${encodeURIComponent(homeTitle)}">${icon('browser', 15)}打开原站窗口</a>
        <a class="btn" href="${esc(configuredHomeUrl())}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}浏览器打开</a>
      </div>
    </section>
    <p class="wk-attribution">文字与图片内容实时读取自 <a href="#wiki/site/${encodeURIComponent(homeTitle)}">星布谷地 BWiki</a>（wiki.biligame.com/xbgd），版权归原站及作者所有；本页面仅提供只读浏览。</p>
  </div>`;
}

async function mountPortal(root, isCurrent) {
  root.innerHTML = portalHtml();
  try {
    const info = await api({ action: 'query', meta: 'siteinfo', siprop: 'statistics' }, { ttl: TTL_PORTAL });
    if (!isCurrent()) return;
    const stats = info?.query?.statistics || null;
    const el = root.querySelector('[data-wiki-stats]');
    if (el) el.innerHTML = statsHtml(stats, null);
  } catch (err) {
    if (!isCurrent()) return;
    const el = root.querySelector('[data-wiki-stats]');
    if (el) el.innerHTML = statsHtml(null, err);
  }
}

// ---------------- 内容净化（影子 DOM 内渲染） ----------------
const DROP_TAGS = new Set(['SCRIPT', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'APPLET', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'META', 'LINK', 'BASE', 'CANVAS', 'SVG', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'MAP', 'AREA', 'FRAME', 'FRAMESET', 'TEMPLATE']);
const ALLOWED_TAGS = new Set(['ARTICLE', 'SECTION', 'DIV', 'SPAN', 'P', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS', 'SUB', 'SUP', 'SMALL', 'BIG', 'MARK', 'UL', 'OL', 'LI', 'DL', 'DT', 'DD', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'COLGROUP', 'COL', 'A', 'IMG', 'FIGURE', 'FIGCAPTION', 'DETAILS', 'SUMMARY', 'BLOCKQUOTE', 'CODE', 'PRE', 'RUBY', 'RT', 'RP', 'CENTER', 'STYLE', 'WBR', 'ABBR', 'CITE', 'Q', 'TIME', 'FONT']);
const REMOVE_CLASS_RE = /(^|\s)(bread-edit|xbgd-crumb-act|xbgd-crumb|mw-editsection|xbgd-tip|printfooter|noprint|mw-jump-link|bwiki-edit|edit-section)(\s|$)/i;

function absoluteUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s.startsWith('data:') || s.startsWith('javascript:')) return '';
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) return `${WIKI_ORIGIN}${s}`;
  try {
    const url = new URL(s, `${WIKI_ORIGIN}${WIKI_PATH}/`);
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function sanitizeCss(css) {
  let out = String(css || '');
  out = out.replace(/@import[^;]*;?/gi, '');
  out = out.replace(/expression\s*\([^)]*\)/gi, '');
  out = out.replace(/javascript\s*:/gi, '');
  out = out.replace(/(behavior|-moz-binding)\s*:[^;}]*;?/gi, '');
  out = out.replace(/(^|[;{])\s*position\s*:\s*(?:fixed|sticky)[^;}]*;?/gi, '$1');
  out = out.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, quote, inner) => {
    const url = absoluteUrl(inner);
    return url ? `url("${url.replace(/"/g, '\\"')}")` : 'none';
  });
  return out;
}

function unwrapElement(el) {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

function rewriteHref(rawHref) {
  const href = String(rawHref || '').trim();
  if (!href || /^javascript:/i.test(href)) return { remove: true };
  if (href.startsWith('#')) return { kind: 'anchor', anchor: safeDecode(href.slice(1)) };
  let url;
  try { url = new URL(href, `${WIKI_ORIGIN}${WIKI_PATH}/`); } catch { return { remove: true }; }
  if (!/^https?:$/.test(url.protocol)) return { remove: true };
  const isWiki = /(^|\.)wiki\.biligame\.com$/i.test(url.hostname);
  if (isWiki) {
    if (/action=(edit|history|purge)|veaction=|action=submit/i.test(url.search)) return { remove: true };
    const path = url.pathname;
    let title = '';
    if (path.startsWith(`${WIKI_PATH}/`)) title = safeDecode(path.slice(WIKI_PATH.length + 1)).replace(/\/+$/, '');
    if (path.endsWith('/index.php')) title = safeDecode(url.searchParams.get('title') || '');
    if (!title) return { kind: 'external', href: url.href };
    if (/^(分类|Category):/.test(title)) return { kind: 'page', title };
    if (/^(文件|File):/.test(title)) return { kind: 'origin', title };
    if (/^(特殊|Special|用户|User|User talk|用户讨论|模板|Template|MediaWiki|模块|Module|讨论|Talk|帮助|Help|分类讨论|Category talk):/i.test(title)) return { kind: 'origin', title };
    return { kind: 'page', title, anchor: url.hash ? safeDecode(url.hash.slice(1)) : '' };
  }
  return { kind: 'external', href: url.href };
}

function rewriteAnchor(a) {
  if (a.querySelector('img')) {
    a.setAttribute('href', '#');
    a.classList.add('wiki-image-link');
    return;
  }
  const res = rewriteHref(a.getAttribute('href'));
  if (res.remove) { unwrapElement(a); return; }
  a.classList.add('wiki-link');
  if (res.kind === 'anchor') {
    a.setAttribute('href', '#');
    a.setAttribute('data-wiki-anchor', res.anchor);
  } else if (res.kind === 'page') {
    a.setAttribute('href', `#wiki/page/${encodeURIComponent(res.title)}`);
    a.setAttribute('data-wiki-page', res.title);
    if (res.anchor) a.setAttribute('data-wiki-anchor', res.anchor);
  } else if (res.kind === 'origin') {
    a.setAttribute('href', '#');
    a.setAttribute('data-wiki-origin', res.title);
    a.classList.add('wiki-link-origin');
  } else {
    a.setAttribute('href', res.href);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
    a.classList.add('external');
  }
  a.removeAttribute('data-wiki-anchor-link');
}

function rewriteImage(img) {
  const src = absoluteUrl(img.getAttribute('src') || img.getAttribute('data-src') || '');
  img.removeAttribute('data-src');
  img.removeAttribute('srcset');
  img.removeAttribute('data-srcset');
  if (!src) {
    const span = document.createElement('span');
    span.className = 'wiki-img-missing';
    span.textContent = img.getAttribute('alt') || '[图片]';
    img.replaceWith(span);
    return;
  }
  img.setAttribute('src', src);
  img.setAttribute('loading', 'lazy');
  img.setAttribute('decoding', 'async');
  img.setAttribute('referrerpolicy', 'no-referrer');
  img.classList.add('wiki-img');
}

function sanitizeElement(el, tag) {
  for (const attr of [...el.attributes]) {
    const name = attr.name.toLowerCase();
    const value = attr.value;
    if (name.startsWith('on')) { el.removeAttribute(attr.name); continue; }
    if (name === 'style') {
      const safe = sanitizeCss(value);
      if (safe.trim()) el.setAttribute('style', safe); else el.removeAttribute('style');
      continue;
    }
    if (['href', 'src', 'data-src', 'srcset', 'data-srcset', 'target', 'rel', 'loading', 'decoding', 'referrerpolicy'].includes(name)) continue;
    if (name === 'class' || name === 'id') {
      const safe = value.replace(/[^\p{L}\p{N}_\s\-:.·]/gu, '');
      if (safe.trim()) el.setAttribute(name, safe); else el.removeAttribute(name);
    } else if (name === 'width' || name === 'height') {
      el.setAttribute(name, String(value).replace(/[^\d.%]/g, ''));
    } else if (name === 'colspan' || name === 'rowspan' || name === 'start') {
      const n = parseInt(value, 10);
      if (Number.isFinite(n)) el.setAttribute(name, String(n)); else el.removeAttribute(name);
    } else if (['title', 'alt', 'align', 'valign', 'lang', 'dir', 'open', 'scope'].includes(name)) {
      el.setAttribute(name, value);
    } else if (name === 'type' && tag === 'OL') {
      if (/^[1aAiI]$/.test(value)) el.setAttribute(name, value);
    } else {
      el.removeAttribute(attr.name);
    }
  }
  if (tag === 'IMG') rewriteImage(el);
  else if (tag === 'A') rewriteAnchor(el);
  else if (tag === 'FONT') {
    const span = document.createElement('span');
    for (const child of [...el.childNodes]) span.appendChild(child);
    const cls = el.getAttribute('class');
    const style = el.getAttribute('style');
    if (cls) span.setAttribute('class', cls);
    if (style) span.setAttribute('style', style);
    el.replaceWith(span);
  }
}

function sanitizeNode(parent) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.COMMENT_NODE) { node.remove(); continue; }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = node.tagName;
    if (tag === 'STYLE') { node.textContent = sanitizeCss(node.textContent || ''); continue; }
    if (DROP_TAGS.has(tag)) { node.remove(); continue; }
    const cls = String(node.getAttribute('class') || '');
    if (REMOVE_CLASS_RE.test(cls) || node.id === 'toc' || /(^|\s)toc(\s|$)/.test(cls)) { node.remove(); continue; }
    if (!ALLOWED_TAGS.has(tag)) {
      sanitizeNode(node);
      unwrapElement(node);
      continue;
    }
    sanitizeNode(node);
    if (!node.isConnected && !parent.contains(node)) continue;
    sanitizeElement(node, tag);
  }
}

function sanitizeWikiHtml(rawHtml) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(rawHtml || '');
  sanitizeNode(tpl.content);
  return tpl.innerHTML;
}

const ARTICLE_BASE_CSS = `
:host {
  --xb-font: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, sans-serif;
  --xb-ink: #202122; --xb-ink-2: #54595d; --xb-ink-3: #72777d;
  --xb-line: #c8ccd1; --xb-line-2: #eaecf0;
  --xb-paper: #ffffff; --xb-paper-2: #f8f9fa;
  --xb-shadow: 0 1px 3px rgba(0, 0, 0, .06);
  display: block; color: #202122; background: #ffffff;
  font-family: var(--xb-font); font-size: 15px; line-height: 1.85;
  overflow-wrap: anywhere; -webkit-text-size-adjust: 100%;
}
* { box-sizing: border-box; }
.mw-parser-output { max-width: 100%; }
a { color: #3366cc; text-decoration: none; }
a:hover { text-decoration: underline; }
a.new { color: #ba0000; }
h1, h2, h3, h4, h5, h6 {
  font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, "Microsoft YaHei", serif;
  color: #000000; line-height: 1.4; margin: 1.25em 0 .55em; font-weight: 600; scroll-margin-top: 16px;
}
h2 { font-size: 22px; border-bottom: 1px solid #a2a9b1; padding-bottom: 6px; }
h3 { font-size: 18px; border-bottom: 1px solid #eaecf0; padding-bottom: 4px; }
h4 { font-size: 16px; }
.mw-headline { scroll-margin-top: 16px; }
p { margin: .7em 0; }
ul, ol { padding-left: 1.6em; margin: .6em 0; }
li { margin: .25em 0; }
img { max-width: 100%; height: auto; }
img.wiki-img { cursor: zoom-in; border-radius: 2px; background: #f8f9fa; }
img.wiki-img:hover { outline: 2px solid #a2c1f0; }
.wiki-img-missing { display: inline-block; padding: 2px 6px; border: 1px dashed #c8ccd1; color: #72777d; font-size: 12px; }
table { border-collapse: collapse; max-width: 100%; }
td, th { word-break: break-word; }
.wikitable { margin: .9em 0; border: 1px solid #a2a9b1; background: #f8f9fa; font-size: 14px; }
.wikitable > tbody > tr > th, .wikitable > tr > th { background: #eaecf0; text-align: center; padding: 6px 10px; border: 1px solid #a2a9b1; }
.wikitable > tbody > tr > td, .wikitable > tr > td { padding: 6px 10px; border: 1px solid #a2a9b1; vertical-align: top; }
table.infobox, .infobox { float: right; clear: right; width: 320px; max-width: 100%; margin: 0 0 16px 20px; background: #f8f9fa; border: 1px solid #a2a9b1; border-radius: 6px; font-size: 14px; line-height: 1.65; }
.infobox th, .infobox td { padding: 6px 10px; border-top: 1px solid #eaecf0; vertical-align: top; }
.infobox th { background: #eaecf0; text-align: left; }
figure, .thumb, .thumbinner { max-width: 100%; }
.thumb { margin: .6em 0; }
.thumbinner { border: 1px solid #c8ccd1; background: #f8f9fa; padding: 3px; border-radius: 4px; width: auto !important; }
.thumbcaption { font-size: 13px; color: #54595d; padding: 4px 6px; line-height: 1.5; }
.gallery { display: flex; flex-wrap: wrap; gap: 10px; }
.gallerybox { max-width: 100%; }
blockquote { margin: .8em 0; padding: 6px 1em; border-left: 3px solid #c8ccd1; background: #f8f9fa; color: #54595d; }
code, pre { background: #f8f9fa; border: 1px solid #eaecf0; border-radius: 4px; font-family: Consolas, "Courier New", monospace; font-size: 13px; }
pre { padding: 10px 12px; overflow: auto; }
hr { border: 0; border-top: 1px solid #a2a9b1; margin: 1em 0; }
details { margin: .5em 0; }
.mw-editsection, .printfooter, .noprint, .mw-jump-link, .xbgd-tip, .bread-edit, .xbgd-crumb-act, .xbgd-crumb { display: none !important; }
#toc, .toc, .tocnumber { display: none !important; }
.xbgd-fa-panel, .xbgd-fbtn, .xbgd-fa-limit, .xbgd-filter-panel { display: none !important; }
.xbgd-nav { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 14px; padding: 10px 12px; background: #f8f9fa; border: 1px solid #eaecf0; border-radius: 8px; }
.xbgd-nav-label { font-weight: 600; color: #202122; }
.xbgd-nav-list { display: flex; flex-wrap: wrap; gap: 6px; }
.xbgd-nav-btn { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #ffffff; border: 1px solid #c8ccd1; font-size: 13px; }
.mw-collapsible-toggle { display: none !important; }
@media (max-width: 720px) {
  :host { font-size: 16px; }
  table.infobox, .infobox { float: none; width: 100%; margin: 0 0 14px; }
  h2 { font-size: 20px; }
  .wikitable { display: block; overflow-x: auto; white-space: nowrap; }
  .wikitable td, .wikitable th { white-space: normal; min-width: 80px; }
}
/* ===== BWiki 棕金奶油主题（对齐原站视觉）===== */
:host { background: #fffdf7; color: #3f2c18; }
a { color: #3366b8; }
h1, h2, h3, h4, h5, h6 { color: #5a3517; }
h2 { border-bottom-color: #c9ad82; }
h3 { border-bottom-color: #e6d5b7; }
.wikitable { border-color: #c9ad82; background: #f9f1e2; }
.wikitable > tbody > tr > th, .wikitable > tr > th { background: #efdfc4; border-color: #c9ad82; }
.wikitable > tbody > tr > td, .wikitable > tr > td { border-color: #d8c19c; }
table.infobox, .infobox { background: #f9f1e2; border-color: #c9ad82; }
.infobox th, .infobox td { border-top-color: #e6d5b7; }
.infobox th { background: #efdfc4; }
.thumbinner { border-color: #d3b98f; background: #f9f1e2; }
.thumbcaption { color: #7a6548; }
blockquote { background: #f9f1e2; border-left-color: #d8b97f; color: #6b5235; }
code, pre { background: #f8efe0; border-color: #ead9bd; }
hr { border-top-color: #c9ad82; }
/* 物品图鉴模板（.xbgd-it），对应原站棕金卡片布局 */
.xbgd-it { margin: 10px 0 18px; border-radius: 16px; overflow: hidden; background: #fbf5e9; border: 1px solid #e2cfa9; box-shadow: 0 6px 18px rgba(101, 64, 25, .08); }
.xbgd-it-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin: 0; padding: 10px 16px; color: #fff7e8; background: repeating-linear-gradient(135deg, rgba(255,255,255,.04) 0 8px, transparent 8px 16px), linear-gradient(135deg, #6f431f 0%, #8b5a2c 55%, #7a4a22 100%); border-radius: 14px 14px 0 0; }
.xbgd-it-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; font-weight: 700; line-height: 1.2; }
.xbgd-it-no { font-size: 15px; font-weight: 800; letter-spacing: .04em; color: #ffe1a8; font-variant-numeric: tabular-nums; }
.xbgd-it-q { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 26px; flex: none; vertical-align: middle; border-radius: 6px; }
.xbgd-it-q-bg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.xbgd-it-q-bg img { width: 100%; height: 100%; object-fit: contain; max-width: none; }
.xbgd-it-q-star { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.xbgd-it-q-star img { width: 15px; height: 15px; object-fit: contain; max-width: none; }
.xbgd-it-q--r1 { background: linear-gradient(180deg, #e6e8ea, #b9c0c6); }
.xbgd-it-q--r2 { background: linear-gradient(180deg, #c9ecb8, #7fbd6a); }
.xbgd-it-q--r3 { background: linear-gradient(180deg, #bfe0ff, #6da9e8); }
.xbgd-it-q--r4 { background: linear-gradient(180deg, #e2ccff, #a47be0); }
.xbgd-it-q--r5 { background: linear-gradient(180deg, #ffe9a8, #e7a937); }
.xbgd-it-name { font-size: 19px; font-weight: 700; color: #fffdf7; letter-spacing: .02em; }
.xbgd-it-kind { display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; color: #ffe9c4; background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.22); }
.xbgd-it-badges { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.xbgd-it-badge { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 700; line-height: 1.3; white-space: nowrap; }
.xbgd-it-badge.xbgd-it-score, .xbgd-it-score { color: #5b3415; background: linear-gradient(180deg, #ffd771, #f0aa2f); box-shadow: inset 0 0 0 1px rgba(255,255,255,.45), 0 1px 2px rgba(0,0,0,.18); }
.xbgd-it-score img { width: 14px; height: 15px; max-width: none; }
.xbgd-it-body { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 18px; align-items: start; padding: 18px 18px 14px; background: linear-gradient(180deg, #fdf8ee, #faf3e4); }
.xbgd-it-pic { display: flex; align-items: flex-start; justify-content: center; padding: 4px 0; }
.xbgd-item-art { max-width: 100%; }
.xbgd-item-art img { max-width: none; }
.xbgd-it-main { min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.xbgd-it-desc { border: 1px solid #e4d3b2; border-radius: 12px; background: #f6ead4; padding: 12px 14px; color: #4c3a26; font-size: 13.5px; line-height: 1.75; }
.xbgd-it-power { font-size: 14.5px; font-weight: 700; color: #4a2d12; margin-bottom: 4px; }
.xbgd-it-rows { display: flex; flex-direction: column; gap: 6px; }
.xbgd-it-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 10px; align-items: center; min-height: 36px; padding: 6px 14px; border-radius: 10px; background: #f4e9d5; }
.xbgd-it-k { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 13px; font-weight: 600; color: #6a4c2c; }
.xbgd-it-v { min-width: 0; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 13.5px; color: #3f2a15; word-break: break-word; }
.xbgd-it-sec { display: flex; align-items: center; gap: 8px; margin: 12px 0 6px; font-size: 13.5px; font-weight: 700; color: #6a4c2c; letter-spacing: .02em; }
.xbgd-it-sec::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #d99a2b; flex: none; }
.xbgd-it-ways { display: flex; flex-wrap: wrap; gap: 8px; }
.xbgd-it-way { display: inline-flex; align-items: center; gap: 7px; padding: 6px 14px; border-radius: 10px; border: 1px solid #e0c79a; background: linear-gradient(180deg, #f6e8cb, #eedcb8); color: #5b3b18; font-size: 13px; font-weight: 600; }
.xbgd-it-way::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: #c98a25; flex: none; }
.xbgd-it-tag { display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 999px; background: #fffaf0; border: 1px solid #d9c19a; color: #5b3b18; font-size: 12px; font-weight: 600; }
.xbgd-it-price { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; color: #4a3218; }
.xbgd-it-price img { width: 18px; height: 18px; border-radius: 50%; max-width: none; }
.xbgd-it-notes { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
.xbgd-it-note { padding: 10px 14px; border-radius: 12px; border: 1px dashed #d8bf95; background: #f6ead4; color: #55412a; font-size: 13.5px; line-height: 1.75; }
.xbgd-it-note-t { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; font-weight: 700; color: #6a4c2c; }
.xbgd-it-note-t::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #d99a2b; }
/* 物品/生长阶段小图标模板（.xbgd-icon） */
.xbgd-icon { display: inline-flex; align-items: center; gap: 6px; vertical-align: middle; margin: 2px 3px; max-width: 100%; }
.xbgd-icon-disc { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: none; border-radius: 50%; overflow: hidden; border: 1.5px solid #d2b384; background: #fffaf0; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.xbgd-icon-disc img { width: 100%; height: 100%; object-fit: contain; max-width: none; }
.xbgd-icon-name { font-size: 12.5px; line-height: 1.35; word-break: break-word; }
.xbgd-icon--xs .xbgd-icon-disc { width: 22px; height: 22px; }
.xbgd-icon--s .xbgd-icon-disc { width: 28px; height: 28px; }
.xbgd-icon--m .xbgd-icon-disc { width: 40px; height: 40px; }
.xbgd-icon--l .xbgd-icon-disc { width: 52px; height: 52px; }
.xbgd-r1 .xbgd-icon-disc { border-color: #a9b0b6; background: #f3f4f5; }
.xbgd-r2 .xbgd-icon-disc { border-color: #7cb46a; background: #f0f8ec; }
.xbgd-r3 .xbgd-icon-disc { border-color: #6b9fd8; background: #eef5fc; }
.xbgd-r4 .xbgd-icon-disc { border-color: #9a78d2; background: #f4effb; }
.xbgd-r5 .xbgd-icon-disc { border-color: #d99a2b; background: #fdf2d6; }
@media (max-width: 720px) {
  .xbgd-it-body { grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 14px 12px 12px; }
  .xbgd-it-pic { justify-content: center; }
  .xbgd-it-head { padding: 9px 12px; border-radius: 12px 12px 0 0; }
  .xbgd-it-name { font-size: 17px; }
  .xbgd-it-badges { width: 100%; margin-left: 0; }
  .xbgd-it-row { grid-template-columns: 88px minmax(0, 1fr); padding: 6px 10px; gap: 8px; }
  .xbgd-it-k { font-size: 12.5px; }
  .xbgd-it-v { font-size: 13px; }
}
/* 清理原站白色占位图标/坏图，改用统一的棕金图标表达，避免出现破图与白色方块 */
img.wiki-img.is-broken { display: none !important; }
.xbgd-it-q-bg img, .xbgd-it-q-star img { display: none !important; }
.xbgd-it-q::after { content: "★"; position: relative; z-index: 1; color: #fff9ea; font-size: 14px; line-height: 1; text-shadow: 0 1px 1px rgba(92, 53, 22, .4); }
.xbgd-it-score img { display: none !important; }
.xbgd-it-score::before { content: "★"; font-size: 12px; line-height: 1; color: #6b3a0e; }
.xbgd-it-k .xbgd-icon, .xbgd-it-k img { display: none !important; }
.xbgd-it-pic .xbgd-item-art { border-radius: 50%; background: radial-gradient(circle at 50% 48%, #fff8e6 0 38%, #f7e0ae 39% 48%, #ecc27a 49% 56%, rgba(236, 194, 122, 0) 57%); }
/* 交互式图鉴组件回退提示 */
.xbgd-widget-fallback { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 10px 0 18px; padding: 26px 20px; border: 1px dashed #d8bf95; border-radius: 14px; background: #fbf3e2; text-align: center; }
.xbgd-widget-fallback-ico { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: linear-gradient(160deg, #f8e3bb, #edcd96); color: #74491f; border: 1px solid #e2c183; }
.xbgd-widget-fallback h3 { margin: 0; color: #5a3517; }
.xbgd-widget-fallback p { margin: 0; max-width: 480px; color: #6b5235; line-height: 1.7; }
.xbgd-widget-fallback-btn { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; padding: 8px 16px; border-radius: 999px; background: linear-gradient(180deg, #96612f, #7a4a22); color: #fff8ec !important; font-weight: 600; font-size: 13px; text-decoration: none !important; }
.xbgd-widget-fallback-btn:hover { background: #6f431f; }
/* 通用交互提示与图标网格 */
.wiki-interactive-note { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 0 14px; padding: 9px 12px; border-radius: 10px; border: 1px dashed #d8bf95; background: #fbf3e2; color: #6b5235; font-size: 12.5px; line-height: 1.6; }
.wiki-interactive-note .ico { color: #8a5a2c; flex: none; }
.wiki-interactive-note a { margin-left: auto; color: #7a4a22 !important; font-weight: 700; white-space: nowrap; }
.wk-icon-catalog { display: flex; flex-direction: column; gap: 10px; }
.wk-icon-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; background: #fbf3e2; border: 1px solid #e2cfa9; border-radius: 12px; padding: 9px 11px; }
.wk-icon-search { display: flex; align-items: center; gap: 6px; flex: 1 1 180px; min-width: 0; background: #fffaf0; border: 1px solid #e2cfa9; border-radius: 9px; padding: 5px 9px; color: #9a7e5b; }
.wk-icon-search input { border: 0; outline: 0; background: transparent; width: 100%; color: #3f2c18; font-size: 13px; }
.wk-icon-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.wk-icon-chip { border: 1px solid #e2cfa9; background: #fffaf0; color: #6b5235; border-radius: 999px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
.wk-icon-chip.is-on { background: linear-gradient(180deg, #f8e2b6, #edcd96); color: #6f431f; border-color: #dfbd82; font-weight: 700; }
.wk-icon-count { font-size: 12px; color: #8a6e4c; white-space: nowrap; font-variant-numeric: tabular-nums; }
.wk-icon-note { margin: 0; font-size: 12px; color: #8a6e4c; line-height: 1.6; }
.wk-icon-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 9px; }
.wk-icon-card { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 6px; border-radius: 12px; border: 1px solid #e2cfa9; background: #fbf5e9; text-align: center; text-decoration: none !important; color: #3f2c18 !important; transition: transform .12s ease, box-shadow .12s ease; }
.wk-icon-card:hover { transform: translateY(-2px); box-shadow: 0 6px 16px rgba(101, 64, 25, .12); border-color: #cfa768; }
.wk-icon-card-img { width: 60px; height: 60px; display: flex; align-items: center; justify-content: center; border-radius: 50%; background: radial-gradient(circle, #fff8e6, #f7e0ae 72%, #ecc27a 100%); border: 1.5px solid #d99a2b; overflow: hidden; }
.wk-icon-card-img img { width: 100%; height: 100%; object-fit: contain; max-width: none; }
.wk-icon-card-name { font-size: 12.5px; font-weight: 600; line-height: 1.35; word-break: break-word; }
.wk-icon-card-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; justify-content: center; }
.wk-icon-stars { color: #d99a2b; font-size: 11px; }
.wk-icon-qty { font-size: 11px; color: #8a6e4c; font-variant-numeric: tabular-nums; }
.wk-icon-empty { grid-column: 1 / -1; padding: 22px; text-align: center; color: #8a6e4c; border: 1px dashed #d8bf95; border-radius: 10px; background: #fbf3e2; }
@media (max-width: 720px) { .wk-icon-grid { grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); } }
`;

function buildToc(shadow) {
  const headings = [...shadow.querySelectorAll('h2, h3, h4')].map((h) => {
    const span = h.querySelector('.mw-headline');
    const id = h.id || (span && span.id) || '';
    const text = ((span || h).textContent || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
    return { id, text, level: Number(h.tagName.slice(1)) };
  }).filter((h) => h.id && h.text);
  if (!headings.length) return '<span class="wk-toc-empty">本页暂无目录</span>';
  return `<ol class="wk-toc-list">${headings.map((h) => `<li class="wk-toc-item lv-${h.level}"><button type="button" class="wk-toc-link" data-wiki-toc="${esc(h.id)}">${esc(h.text)}</button></li>`).join('')}</ol>`;
}

function articleActions(title) {
  return `<button class="btn btn-sm" type="button" data-wiki-random title="随机条目">${icon('shuffle', 14)}<span>随机</span></button>
    <a class="btn btn-sm" href="#wiki/site/${encodeURIComponent(title)}">${icon('browser', 14)}<span>原站窗口</span></a>
    <a class="btn btn-sm" href="${esc(wikiPageUrl(title))}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}<span>在浏览器打开</span></a>
    <button class="btn btn-sm" type="button" data-wiki-refresh>${icon('refresh', 14)}<span>刷新</span></button>`;
}

function extractCodex(html) {
  if (!/xbgd-cx/.test(html) || !/xbgd-cx-data/.test(html)) return null;
  const pageMatch = html.match(/class="xbgd-cx"[^>]*\bdata-page="([^"]+)"/)
    || html.match(/data-page="([^"]+)"[^>]*class="xbgd-cx"/);
  const page = pageMatch ? String(pageMatch[1]).replace(/&amp;/g, '&') : '';
  const entries = [];
  const re = /<span\s+([^>]*?)><\/span>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = {};
    for (const a of m[1].matchAll(/(data-[a-z0-9]+)="([^"]*)"/g)) {
      attrs[a[1]] = String(a[2]).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    }
    if (!attrs['data-p']) continue;
    const entry = {
      name: attrs['data-p'],
      rarity: attrs['data-r'] || '',
      cat: attrs['data-s'] || '',
      no: attrs['data-no'] || '',
      group: attrs['data-g'] || '',
      img: attrs['data-i'] ? `https://patchwiki.biligame.com/images/xbgd/${attrs['data-i']}` : '',
    };
    for (let k = 1; k <= 6; k += 1) entry[`x${k}`] = attrs[`data-x${k}`] || '';
    entries.push(entry);
  }
  return entries.length ? { page, entries } : null;
}

function renderCodexCatalog(root, { title, displayTitle, codex, actions }) {
  const entries = codex.entries;
  const tabs = [...new Set(entries.map((e) => e.cat).filter(Boolean))];
  const cfg = CODEX_CFG[codex.page] || null;
  const xKeys = cfg?.x || ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'];
  const DIMS = cfg?.filters || [
    ...xKeys.map((k, i) => ({ key: k, label: `条件${i + 1}` })),
    { key: 'group', label: '分组' },
  ];
  const state = { tab: tabs[0] || '', filter: {}, q: '', sort: 'no', expanded: {} };
  const CHIP_COLLAPSE = 8;

  function val(e, key) { return key === 'group' ? e.group : e[key]; }
  const inTab = (e) => tabs.length <= 1 || e.cat === state.tab;
  function valuesFor(dim) {
    const set = new Set();
    for (const e of entries) if (inTab(e) && val(e, dim.key)) set.add(val(e, dim.key));
    return [...set].sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
  }
  const dimsForTab = () => DIMS.filter((d) => valuesFor(d).length > 0);
  function matchesFilter(e) {
    for (const key of Object.keys(state.filter)) {
      const want = state.filter[key];
      if (want && val(e, key) !== want) return false;
    }
    return true;
  }
  function matchesSearch(e) {
    const q = state.q.trim().toLowerCase();
    if (!q) return true;
    return e.name.toLowerCase().includes(q) || String(e.no).toLowerCase().includes(q);
  }
  function sortList(list) {
    const arr = [...list];
    if (state.sort === 'name') return arr.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    if (state.sort === 'rarity') return arr.sort((a, b) => (Number(b.rarity) || 0) - (Number(a.rarity) || 0) || (Number(a.no) || 0) - (Number(b.no) || 0));
    return arr.sort((a, b) => (Number(a.no) || 0) - (Number(b.no) || 0));
  }
  function stars(n) {
    const c = Math.max(0, Math.min(6, Number(n) || 0));
    return c ? `<span class="wk-codex-stars" aria-label="稀有度 ${n}">${'★'.repeat(c)}</span>` : '';
  }
  function cardHtml(e) {
    const meta = [e.group, ...xKeys.map((k) => e[k])].filter(Boolean).slice(0, 3).join(' · ');
    return `<a class="wk-codex-card" href="#wiki/page/${encodeURIComponent(e.name)}">
      <div class="wk-codex-thumb">${e.img ? `<img src="${esc(e.img)}" alt="${esc(e.name)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="wk-codex-noimg">${icon('image', 18)}</span>`}</div>
      <div class="wk-codex-info">
        <div class="wk-codex-name">${esc(e.name)}</div>
        ${e.no ? `<div class="wk-codex-no">#${esc(e.no)}</div>` : ''}
        <div class="wk-codex-meta">${esc(meta)}</div>
        ${stars(e.rarity)}
      </div>
    </a>`;
  }

  root.innerHTML = `${topbar({ breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: title }]), showSearch: true, actions })}
    <article class="wk-article">
      <header class="wk-article-head">
        <div class="wk-readonly-line"><span class="wk-badge">只读图鉴</span><span>已转换为可筛选视图 · 数据来自 BWiki 原站</span></div>
        <h1 class="wk-article-title">${esc(displayTitle || title)}</h1>
        <div class="wk-article-meta">点击分类与筛选条件即可过滤条目，点击卡片查看详情；更多交互请点击顶部「原站窗口」。</div>
      </header>
      <div class="wk-codex" id="wk-codex-root"></div>
      <footer class="wk-article-foot">条目数据来自 <a href="#wiki/site/${encodeURIComponent(title)}">星布谷地 BWiki</a> 页面内的图鉴组件；仅作只读浏览。</footer>
    </article>`;

  const box = root.querySelector('#wk-codex-root');
  function results() {
    return sortList(entries.filter(inTab).filter(matchesFilter).filter(matchesSearch));
  }
  function paintResults() {
    const list = results();
    const grid = box.querySelector('.wk-codex-grid');
    if (grid) grid.innerHTML = list.map(cardHtml).join('') || '<div class="wk-codex-empty">没有符合条件的条目</div>';
    const count = box.querySelector('.wk-codex-count');
    if (count) count.textContent = `${list.length} / ${entries.length}`;
  }
  function paint() {
    const dims = dimsForTab();
    const list = results();
    const tabHtml = tabs.map((t) => `<button type="button" class="wk-codex-tab ${t === state.tab ? 'is-on' : ''}" data-codex-tab="${esc(t)}">${esc(t)}</button>`).join('');
    const dimHtml = dims.map((d) => {
      const vals = valuesFor(d);
      const active = state.filter[d.key] || '';
      const expanded = state.expanded[d.key] || vals.length <= CHIP_COLLAPSE;
      const shown = expanded ? vals : vals.slice(0, CHIP_COLLAPSE);
      const moreBtn = !expanded
        ? `<button type="button" class="wk-codex-chip wk-codex-more" data-codex-more="${esc(d.key)}">更多 ${vals.length - CHIP_COLLAPSE} ›</button>`
        : '';
      return `<div class="wk-codex-filter">
        <span class="wk-codex-filter-label">${esc(d.label)}</span>
        <div class="wk-codex-chips">
          <button type="button" class="wk-codex-chip ${!active ? 'is-on' : ''}" data-codex-chip="${esc(d.key)}" data-val="">全部</button>
          ${shown.map((v) => `<button type="button" class="wk-codex-chip ${active === v ? 'is-on' : ''}" data-codex-chip="${esc(d.key)}" data-val="${esc(v)}">${esc(v)}</button>`).join('')}
          ${moreBtn}
        </div>
      </div>`;
    }).join('');
    box.innerHTML = `<div class="wk-codex-toolbar">
        <div class="wk-codex-search">${icon('search', 15)}<input type="search" placeholder="搜索名称或编号…" value="${esc(state.q)}" data-codex-q aria-label="搜索条目"></div>
        <select class="wk-codex-sort" data-codex-sort aria-label="排序方式">
          <option value="no" ${state.sort === 'no' ? 'selected' : ''}>按编号</option>
          <option value="rarity" ${state.sort === 'rarity' ? 'selected' : ''}>按稀有度</option>
          <option value="name" ${state.sort === 'name' ? 'selected' : ''}>按名称</option>
        </select>
        <span class="wk-codex-count">${list.length} / ${entries.length}</span>
        <button type="button" class="btn btn-sm" data-codex-reset>重置</button>
      </div>
      ${tabs.length > 1 ? `<div class="wk-codex-tabs">${tabHtml}</div>` : ''}
      ${dimHtml ? `<div class="wk-codex-filters">${dimHtml}</div>` : ''}
      <div class="wk-codex-grid">${list.map(cardHtml).join('') || '<div class="wk-codex-empty">没有符合条件的条目</div>'}</div>`;
  }
  box.addEventListener('input', (e) => {
    if (e.target.matches('[data-codex-q]')) { state.q = e.target.value; paintResults(); }
  });
  box.addEventListener('change', (e) => {
    if (e.target.matches('[data-codex-sort]')) { state.sort = e.target.value; paintResults(); }
  });
  box.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-codex-tab]');
    if (tab) { state.tab = tab.dataset.codexTab; state.filter = {}; paint(); return; }
    const chip = e.target.closest('[data-codex-chip]');
    if (chip) {
      const key = chip.dataset.codexChip;
      const val = chip.dataset.val;
      if (state.filter[key] === val || !val) delete state.filter[key];
      else state.filter[key] = val;
      paint();
      return;
    }
    if (e.target.closest('[data-codex-reset]')) { state.filter = {}; state.q = ''; state.sort = 'no'; state.expanded = {}; paint(); return; }
    const more = e.target.closest('[data-codex-more]');
    if (more) { state.expanded[more.dataset.codexMore] = true; paint(); return; }
  });
  paint();
}

// 通用图标网格适配：当页面以 .xbgd-icon 图标为主体时，转为可搜索/按稀有度筛选的卡片网格
// 友邻图鉴（.xbgd-fa-row）数据提取与原生筛选视图
function extractFriendCodex(html) {
  if (!/class="xbgd-fa-row"/.test(html)) return null;
  const entries = [];
  const rowRe = /<tr\s+class="xbgd-fa-row"([^>]*)>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = rowRe.exec(html))) {
    const attrs = {};
    for (const a of m[1].matchAll(/(data-[a-z0-9]+)="([^"]*)"/g)) {
      attrs[a[1]] = String(a[2]).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    }
    const body = m[2];
    const name = ((body.match(/class="xbgd-fa-name"[\s\S]*?<span>([^<]+)<\/span>/) || [])[1] || '').trim();
    const en = ((body.match(/class="xbgd-fa-en"[^>]*>([^<]*)</) || [])[1] || '').trim();
    const job = ((body.match(/class="xbgd-fa-job"[^>]*>([^<]*)</) || [])[1] || '').trim();
    const birthday = ((body.match(/class="xbgd-fa-k">生日<\/span><span>([^<]*)</) || [])[1] || '').trim();
    const stamp = ((body.match(/class="xbgd-fa-stamp"[^>]*>[\s\S]*?<\/small>([^<]*)</) || [])[1] || '').trim();
    const img = ((body.match(/class="xbgd-fa-photo"[\s\S]*?<img[^>]*\bsrc="([^"]+)"/) || [])[1] || '').trim();
    const href = ((body.match(/class="xbgd-fa-photo"[\s\S]*?<a\s+href="([^"]+)"/) || [])[1] || '').trim();
    const titleMatch = href.match(/\/xbgd\/([^?\#]+)/);
    const page = titleMatch ? safeDecode(titleMatch[1]) : name;
    if (!name) continue;
    entries.push({
      name, page, en, job, birthday, stamp, img,
      galaxy: attrs['data-param1'] || '', version: attrs['data-param2'] || '',
      limited: attrs['data-param3'] || '', gender: attrs['data-param4'] || '',
      search: attrs['data-name'] || `${name} ${en} ${job}`,
    });
  }
  return entries.length ? entries : null;
}

function renderFriendCodex(root, { title, displayTitle, entries, actions }) {
  const dims = [
    { key: 'galaxy', label: '星系' },
    { key: 'version', label: '实装版本' },
    { key: 'limited', label: '活动限定' },
    { key: 'gender', label: '性别' },
  ];
  const state = { filter: {}, q: '', expanded: {} };
  const CHIP_COLLAPSE = 8;
  function valuesFor(dim) {
    return [...new Set(entries.map((e) => e[dim.key]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
  }
  function results() {
    const q = state.q.trim().toLowerCase();
    return entries.filter((e) => {
      if (Object.entries(state.filter).some(([k, v]) => v && e[k] !== v)) return false;
      return !q || String(e.search).toLowerCase().includes(q);
    });
  }
  function cardHtml(e) {
    return `<a class="wk-codex-card wk-friend-card" href="#wiki/page/${encodeURIComponent(e.page)}">
      <div class="wk-codex-thumb wk-friend-thumb">${e.img ? `<img src="${esc(e.img)}" alt="${esc(e.name)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="wk-codex-noimg">${icon('image', 18)}</span>`}${e.stamp ? `<span class="wk-friend-stamp">${esc(e.stamp)}</span>` : ''}</div>
      <div class="wk-codex-info">
        <div class="wk-codex-name">${esc(e.name)}${e.en ? ` <small>${esc(e.en)}</small>` : ''}</div>
        <div class="wk-codex-meta">${esc([e.galaxy, e.job, e.birthday].filter(Boolean).join(' · '))}</div>
      </div>
    </a>`;
  }
  root.innerHTML = `${topbar({ breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: title }]), showSearch: true, actions })}
    <article class="wk-article">
      <header class="wk-article-head">
        <div class="wk-readonly-line"><span class="wk-badge">只读图鉴</span><span>已转换为可筛选视图 · 数据来自 BWiki 原站</span></div>
        <h1 class="wk-article-title">${esc(displayTitle || title)}</h1>
        <div class="wk-article-meta">点击筛选条件可过滤友邻，点击卡片查看档案；完整交互请点击顶部「原站窗口」。</div>
      </header>
      <div class="wk-codex" id="wk-friend-root"></div>
      <footer class="wk-article-foot">条目数据来自 <a href="#wiki/site/${encodeURIComponent(title)}">星布谷地 BWiki</a> 页面内的友邻卡片；仅作只读浏览。</footer>
    </article>`;
  const box = root.querySelector('#wk-friend-root');
  function paintResults() {
    const list = results();
    const grid = box.querySelector('.wk-codex-grid');
    if (grid) grid.innerHTML = list.map(cardHtml).join('') || '<div class="wk-codex-empty">没有符合条件的友邻</div>';
    const count = box.querySelector('.wk-codex-count');
    if (count) count.textContent = `${list.length} / ${entries.length}`;
  }
  function paint() {
    const list = results();
    const dimHtml = dims.map((d) => {
      const vals = valuesFor(d);
      const active = state.filter[d.key] || '';
      const expanded = state.expanded[d.key] || vals.length <= CHIP_COLLAPSE;
      const shown = expanded ? vals : vals.slice(0, CHIP_COLLAPSE);
      const moreBtn = !expanded ? `<button type="button" class="wk-codex-chip wk-codex-more" data-friend-more="${esc(d.key)}">更多 ${vals.length - CHIP_COLLAPSE} ›</button>` : '';
      return `<div class="wk-codex-filter"><span class="wk-codex-filter-label">${esc(d.label)}</span><div class="wk-codex-chips">
        <button type="button" class="wk-codex-chip ${!active ? 'is-on' : ''}" data-friend-chip="${esc(d.key)}" data-val="">全部</button>
        ${shown.map((v) => `<button type="button" class="wk-codex-chip ${active === v ? 'is-on' : ''}" data-friend-chip="${esc(d.key)}" data-val="${esc(v)}">${esc(v)}</button>`).join('')}
        ${moreBtn}</div></div>`;
    }).join('');
    box.innerHTML = `<div class="wk-codex-toolbar">
        <div class="wk-codex-search">${icon('search', 15)}<input type="search" placeholder="搜索名称、英文名或职业…" value="${esc(state.q)}" data-friend-q aria-label="搜索友邻"></div>
        <span class="wk-codex-count">${list.length} / ${entries.length}</span>
        <button type="button" class="btn btn-sm" data-friend-reset>重置</button>
      </div>
      <div class="wk-codex-filters">${dimHtml}</div>
      <div class="wk-codex-grid">${list.map(cardHtml).join('') || '<div class="wk-codex-empty">没有符合条件的友邻</div>'}</div>`;
  }
  box.addEventListener('input', (e) => { if (e.target.matches('[data-friend-q]')) { state.q = e.target.value; paintResults(); } });
  box.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-friend-chip]');
    if (chip) {
      const k = chip.dataset.friendChip;
      const v = chip.dataset.val;
      if (state.filter[k] === v || !v) delete state.filter[k]; else state.filter[k] = v;
      paint(); return;
    }
    if (e.target.closest('[data-friend-reset]')) { state.filter = {}; state.q = ''; state.expanded = {}; paint(); return; }
    const more = e.target.closest('[data-friend-more]');
    if (more) { state.expanded[more.dataset.friendMore] = true; paint(); return; }
  });
  paint();
}

function renderIconCatalog(shadow, title, iconNodes) {
  const entries = [];
  const seen = new Set();
  for (const node of iconNodes) {
    const name = ((node.querySelector('.xbgd-icon-name')?.textContent || node.textContent || '')).replace(/\s+/g, ' ').trim();
    const anchor = node.querySelector('a[data-wiki-page], a[href^="#wiki/page/"]') || node.querySelector('a');
    const page = anchor?.dataset?.wikiPage || (anchor?.getAttribute('href')?.startsWith('#wiki/page/') ? safeDecode(anchor.getAttribute('href').slice(10)) : (anchor?.getAttribute('title') || name));
    if (!name || !page || seen.has(`${name}|${page}`)) continue;
    seen.add(`${name}|${page}`);
    const img = node.querySelector('img')?.getAttribute('src') || '';
    const rarity = ((node.className.match(/xbgd-r([1-6])/) || [])[1]) || '';
    const qty = ((node.querySelector('.xbgd-icon-qty')?.textContent || '')).replace(/\s+/g, ' ').trim();
    entries.push({ name, page, img, rarity, qty });
  }
  const rarities = [...new Set(entries.map((e) => e.rarity).filter(Boolean))].sort();
  const state = { q: '', rarity: '' };
  function results() {
    const q = state.q.trim().toLowerCase();
    return entries.filter((e) => {
      if (state.rarity && e.rarity !== state.rarity) return false;
      return !q || e.name.toLowerCase().includes(q);
    });
  }
  function stars(n) {
    const c = Math.max(0, Math.min(6, Number(n) || 0));
    return c ? `<span class="wk-icon-stars">${'★'.repeat(c)}</span>` : '';
  }
  function cards() {
    const list = results();
    return list.map((e) => `<a class="wk-icon-card" href="#wiki/page/${encodeURIComponent(e.page)}" data-wiki-page="${esc(e.page)}">
      <div class="wk-icon-card-img">${e.img ? `<img src="${esc(e.img)}" alt="${esc(e.name)}" loading="lazy" referrerpolicy="no-referrer">` : `<span>?</span>`}</div>
      <div class="wk-icon-card-name">${esc(e.name)}</div>
      <div class="wk-icon-card-meta">${stars(e.rarity)}${e.qty ? `<span class="wk-icon-qty">×${esc(e.qty)}</span>` : ''}</div>
    </a>`).join('') || '<div class="wk-icon-empty">没有符合条件的条目</div>';
  }
  const rarityHtml = rarities.map((r) => `<button type="button" class="wk-icon-chip ${state.rarity === r ? 'is-on' : ''}" data-icon-rarity="${esc(r)}">稀有度 ${esc(r)}</button>`).join('');
  shadow.innerHTML = `<style>${ARTICLE_BASE_CSS}</style>
    <div class="wk-icon-catalog">
      <div class="wk-icon-toolbar">
        <div class="wk-icon-search">${icon('search', 15)}<input type="search" placeholder="搜索名称…" value="" data-icon-q aria-label="搜索条目"></div>
        <div class="wk-icon-chips"><button type="button" class="wk-icon-chip is-on" data-icon-rarity="">全部</button>${rarityHtml}</div>
        <span class="wk-icon-count">${entries.length} 项</span>
      </div>
      <p class="wk-icon-note">本页已转换为可搜索的图标网格；点击卡片查看详情，或点击顶部「原站窗口」使用原站筛选与收集功能。</p>
      <div class="wk-icon-grid" data-icon-grid>${cards()}</div>
    </div>`;
  const update = () => {
    const grid = shadow.querySelector('[data-icon-grid]');
    if (grid) grid.innerHTML = cards();
    const count = shadow.querySelector('.wk-icon-count');
    if (count) count.textContent = `${results().length} / ${entries.length}`;
  };
  shadow.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-icon-rarity]');
    if (!chip) return;
    state.rarity = chip.dataset.iconRarity || '';
    shadow.querySelectorAll('[data-icon-rarity]').forEach((c) => c.classList.toggle('is-on', c === chip));
    update();
  });
  shadow.addEventListener('input', (e) => {
    if (!e.target.matches('[data-icon-q]')) return;
    state.q = e.target.value;
    update();
  });
}

function articleSkeleton(title) {
  return `${topbar({ breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: title }]), showSearch: true, actions: articleActions(title) })}
    <div class="wk-loading-card"><span class="wk-spinner"></span>正在读取 BWiki 页面「${esc(title)}」…</div>`;
}

function renderArticle(root, data) {
  const title = data.title || data.routeTitle;
  const displayTitle = stripTags(data.displayTitle) || title;
  const codex = extractCodex(data.html);
  if (codex && codex.entries.length) {
    renderCodexCatalog(root, { title, displayTitle, codex, actions: articleActions(title) });
    return;
  }
  const friendEntries = extractFriendCodex(data.html);
  if (friendEntries) {
    renderFriendCodex(root, { title, displayTitle, entries: friendEntries, actions: articleActions(title) });
    return;
  }
  root.innerHTML = `${topbar({ breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: title }]), showSearch: true, actions: articleActions(title) })}
    <article class="wk-article">
      <header class="wk-article-head">
        <div class="wk-readonly-line"><span class="wk-badge">只读</span><span>内容实时读取自星布谷地 BWiki · 无登录与编辑功能</span></div>
        <h1 class="wk-article-title">${esc(displayTitle)}</h1>
        <div class="wk-article-meta">${data.revid ? `修订版本 ${esc(String(data.revid))} · ` : ''}交互式筛选、选项卡等小工具若无法操作，请点击「原站窗口」加载原站页面。</div>
      </header>
      <div class="wk-article-layout">
        <div class="wk-content-host" data-wiki-shadow-host></div>
        <aside class="wk-side">
          <details class="wk-toc-card" open>
            <summary>${icon('book', 15)}目录</summary>
            <nav class="wk-toc" data-wiki-toc aria-label="页面目录"></nav>
          </details>
          <div class="wk-tools-card">
            <div class="wk-tools-title">页面工具</div>
            <button type="button" class="wk-tool-btn" data-wiki-copy-link>${icon('copy', 15)}复制页面链接</button>
            <a class="wk-tool-btn" href="#wiki/site/${encodeURIComponent(title)}">${icon('browser', 15)}在原站窗口打开</a>
            <a class="wk-tool-btn" href="${esc(wikiPageUrl(title))}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}在浏览器打开</a>
          </div>
        </aside>
      </div>
      <footer class="wk-article-foot">本页文字与图片来自 <a href="#wiki/site/${encodeURIComponent(title)}">星布谷地 BWiki</a>，仅作只读浏览；版权归原站及作者所有。</footer>
    </article>`;

  const host = root.querySelector('[data-wiki-shadow-host]');
  if (!host) return;
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${ARTICLE_BASE_CSS}</style>${sanitizeWikiHtml(data.html)}`;
  // BWiki 交互式图鉴（XbgdCodex Gadget）由原站脚本动态渲染，只读页面无法复现筛选/搜索/列表，改为提示回退原站窗口
  if (/ext\.gadget\.XbgdCodex/i.test(data.html) || shadow.querySelector('.xbgd-cx')) {
    const cx = shadow.querySelector('.xbgd-cx');
    const fallback = document.createElement('div');
    fallback.className = 'xbgd-widget-fallback';
    fallback.innerHTML = `<div class="xbgd-widget-fallback-ico">${icon('browser', 22)}</div>
      <h3>本页为 BWiki 交互式图鉴</h3>
      <p>筛选、搜索与条目列表由原站脚本（XbgdCodex 组件）动态生成，只读页面无法直接复现；请在原站窗口查看完整图鉴。</p>
      <a class="xbgd-widget-fallback-btn" href="#wiki/site/${encodeURIComponent(title)}" data-wiki-origin="${esc(title)}">${icon('browser', 15)}在原站窗口打开完整图鉴</a>`;
    if (cx) cx.replaceWith(fallback);
    else (shadow.querySelector('.mw-parser-output') || shadow).appendChild(fallback);
  } else {
    const iconNodes = [...shadow.querySelectorAll('.xbgd-icon')].filter((s) => s.querySelector('.xbgd-icon-name') || s.querySelector('img'));
    if (iconNodes.length >= 40 && !shadow.querySelector('.xbgd-it, .xbgd-fk, .xbgd-fa-card')) {
      renderIconCatalog(shadow, title, iconNodes);
    } else if (/XbgdCodex|xbgd-fbtn|data-is-module|<input|<button/i.test(data.html)) {
      const note = document.createElement('div');
      note.className = 'wiki-interactive-note';
      note.innerHTML = `${icon('browser', 15)}<span>本页含原站交互控件，只读页已隐藏无效按钮；如需完整筛选与交互，请打开原站窗口。</span><a href="#wiki/site/${encodeURIComponent(title)}" data-wiki-origin="${esc(title)}">原站窗口</a>`;
      const output = shadow.querySelector('.mw-parser-output') || shadow;
      output.insertBefore(note, output.firstChild);
    }
  }
  const tocEl = root.querySelector('[data-wiki-toc]');
  if (tocEl) tocEl.innerHTML = buildToc(shadow);
  // 图片加载失败时替换为提示
  shadow.addEventListener('error', (event) => {
    const target = event.target;
    if (target && target.tagName === 'IMG') {
      target.classList.add('is-broken');
      target.setAttribute('title', '图片加载失败');
    }
  }, true);
}

function renderArticleError(root, title, err) {
  const missing = err && (err.code === 'missingtitle' || /does not exist|不存在|noarticletext/i.test(String(err.message || '')));
  const message = missing ? `BWiki 上未找到「${title}」页面，可能标题有误或页面已被移动。` : (err?.message || '读取 BWiki 页面失败');
  root.innerHTML = `${topbar({ breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: title }]), showSearch: true, actions: articleActions(title) })}
    <div class="wk-error-card" role="alert">
      <div class="wk-error-ico">${icon(missing ? 'search' : 'info', 26)}</div>
      <h1>${missing ? '页面不存在' : '暂时无法读取该页面'}</h1>
      <p>${esc(message)}</p>
      <div class="wk-error-actions">
        <button class="btn btn-primary" type="button" data-wiki-retry>${icon('refresh', 15)}重试</button>
        <a class="btn" href="#wiki/site/${encodeURIComponent(title)}">${icon('browser', 15)}在原站窗口打开</a>
        <a class="btn" href="${esc(wikiPageUrl(title))}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}在浏览器打开</a>
      </div>
      <p class="wk-error-hint">只读接口不可用或页面为特殊页面时，可通过「原站窗口」直接加载 BWiki 原始页面。</p>
    </div>`;
}

async function mountArticle(root, route, { isCurrent, force = false }) {
  const title = route.title || WIKI_HOME_TITLE;
  root.innerHTML = articleSkeleton(title);
  try {
    const data = await api({
      action: 'parse', page: title, prop: 'text|displaytitle|revid', redirects: '1', disableeditsection: '1',
    }, { ttl: TTL_ARTICLE, force });
    if (!isCurrent()) return;
    const parse = data?.parse;
    if (!parse || parse.text === undefined) throw new Error('BWiki 未返回页面内容');
    renderArticle(root, {
      title: parse.title || title,
      displayTitle: parse.displaytitle || parse.title || title,
      revid: parse.revid,
      html: parse.text['*'] || '',
      routeTitle: title,
    });
    if (pendingAnchor) {
      const anchor = pendingAnchor;
      pendingAnchor = '';
      setTimeout(() => scrollWithin(root, anchor), 60);
    }
  } catch (err) {
    if (!isCurrent()) return;
    renderArticleError(root, title, err);
  }
}

// ---------------- 搜索页 ----------------
function searchResultItem(r) {
  const snippet = sanitizeWikiHtml(r.snippet || '');
  const time = r.timestamp ? formatTime(r.timestamp) : '';
  const kb = r.size ? `${(Number(r.size) / 1024).toFixed(1)} KB` : '';
  return `<a class="wk-result" href="#wiki/page/${encodeURIComponent(r.title)}">
    <div class="wk-result-title">${esc(r.title)}</div>
    <div class="wk-result-snippet">${snippet || '<span class="muted">（无摘要）</span>'}</div>
    <div class="wk-result-meta">${esc([time, kb].filter(Boolean).join(' · '))}</div>
  </a>`;
}

async function mountSearch(root, route, { isCurrent, force = false }) {
  const q = String(route.query || '').trim();
  root.innerHTML = `${topbar({
    breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: q ? `搜索：${q}` : '搜索' }]),
    showSearch: true, searchQuery: q,
  })}
    <div class="wk-search-view">
      <div class="wk-search-head">
        <h1>Wiki 搜索</h1>
        <p>${q ? `关于「${esc(q)}」的搜索结果` : '输入关键词搜索星布谷地 BWiki 条目'}</p>
      </div>
      <div class="wk-search-results" data-wiki-search-results>
        ${q ? '<div class="wk-loading-card"><span class="wk-spinner"></span>正在搜索 BWiki…</div>' : '<div class="wk-empty-card">请输入要搜索的关键词。</div>'}
      </div>
    </div>`;
  if (!q) return;
  const resultsEl = root.querySelector('[data-wiki-search-results]');
  try {
    const data = await api({
      action: 'query', list: 'search', srsearch: q, srlimit: '20', srprop: 'snippet|timestamp|size', srnamespace: '0|14',
    }, { ttl: TTL_SEARCH, force });
    if (!isCurrent() || !resultsEl) return;
    const results = data?.query?.search || [];
    const total = data?.query?.searchinfo?.totalhits;
    const browserSearch = `https://wiki.biligame.com/xbgd/特殊:搜索?search=${encodeURIComponent(q)}`;
    if (!results.length) {
      resultsEl.innerHTML = `<div class="wk-empty-card">
        <div class="wk-error-ico">${icon('search', 24)}</div>
        <h2>没有找到相关条目</h2>
        <p>可以尝试更简短的关键词，或在 BWiki 原站中搜索。</p>
        <div class="wk-error-actions"><a class="btn" href="${esc(browserSearch)}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}在原站搜索</a></div>
      </div>`;
      return;
    }
    resultsEl.innerHTML = `<div class="wk-result-summary">找到 ${Number.isFinite(Number(total)) ? Number(total).toLocaleString('zh-CN') : results.length} 个结果，显示前 ${results.length} 条</div>
      <div class="wk-result-list">${results.map(searchResultItem).join('')}</div>
      <div class="wk-search-more"><a class="btn" href="${esc(browserSearch)}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}在 BWiki 原站查看更多结果</a></div>`;
  } catch (err) {
    if (!isCurrent() || !resultsEl) return;
    resultsEl.innerHTML = `<div class="wk-error-card" role="alert">
      <h2>搜索失败</h2><p>${esc(err?.message || '网络错误')}</p>
      <div class="wk-error-actions"><button class="btn btn-primary" type="button" data-wiki-retry>${icon('refresh', 15)}重试</button>
      <a class="btn" href="https://wiki.biligame.com/xbgd/特殊:搜索?search=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}在 BWiki 搜索</a></div>
    </div>`;
  }
}

// ---------------- 原站窗口 ----------------
function mountSite(root, route) {
  const title = route.title || configuredHomeTitle();
  const url = title === configuredHomeTitle() ? configuredHomeUrl() : wikiPageUrl(title);
  const readerRoute = route.title ? `#wiki/page/${encodeURIComponent(route.title)}` : '#wiki';
  root.innerHTML = `${topbar({
    breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: '原站窗口' }, { label: title }]),
    showSearch: false,
    actions: `<button class="btn btn-sm" type="button" data-wiki-random title="随机条目">${icon('shuffle', 14)}<span>随机</span></button>
      <a class="btn btn-sm" href="${esc(readerRoute)}">${icon('arrowLeft', 14)}<span>常规阅读</span></a>`,
  })}
    <div class="wk-site-view">
      <div class="wk-origin-window">
        <div class="wk-origin-bar">
          <span class="wk-origin-icon">${icon('browser', 16)}</span>
          <span class="wk-origin-title">BWiki 原站窗口</span>
          <div class="wk-origin-address" title="${esc(url)}">${icon('globe', 14)}<span>${esc(url)}</span></div>
          <div class="wk-origin-actions">
            <button class="btn btn-sm" type="button" data-wiki-site-reload>${icon('refresh', 14)}<span>刷新</span></button>
            <a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}<span>在浏览器打开</span></a>
          </div>
        </div>
        <div class="wk-origin-body">
          <iframe class="wk-origin-frame" id="wiki-site-frame" src="${esc(url)}" title="星布谷地 BWiki 原站页面：${esc(title)}" loading="eager" allowfullscreen referrerpolicy="no-referrer-when-downgrade" allow="fullscreen; clipboard-read; clipboard-write"></iframe>
          <div class="wk-origin-loading" id="wiki-origin-loading"><span class="wk-spinner"></span>正在加载 BWiki 原站页面…</div>
        </div>
      </div>
      <p class="wk-origin-note">${icon('info', 14)}此窗口直接加载 BWiki 原始网页，用于展示只读页面无法直接转换的交互式内容（筛选器、轮播、选项卡等）；登录、编辑、评论等原站功能仅由原站提供。</p>
    </div>`;
  const frame = root.querySelector('#wiki-site-frame');
  if (frame) {
    frame.addEventListener('load', () => document.getElementById('wiki-origin-loading')?.remove(), { once: true });
    setTimeout(() => document.getElementById('wiki-origin-loading')?.remove(), 12000);
  }
}

// ---------------- 交互 ----------------
let lightboxEl = null;

function onLightboxKey(event) {
  if (event.key === 'Escape') closeLightbox();
}

function closeLightbox() {
  if (lightboxEl) { lightboxEl.remove(); lightboxEl = null; }
  document.body.classList.remove('wk-lightbox-open');
  document.removeEventListener('keydown', onLightboxKey);
}

function originalImageUrl(src) {
  const match = String(src || '').match(/^(https?:\/\/patchwiki\.biligame\.com\/images\/xbgd)\/thumb\/(.+?)\/[^/]+$/);
  return match ? `${match[1]}/${match[2]}` : src;
}

function openLightbox(thumbUrl, alt) {
  if (!thumbUrl) return;
  closeLightbox();
  const fullUrl = originalImageUrl(thumbUrl);
  lightboxEl = document.createElement('div');
  lightboxEl.className = 'wk-lightbox';
  lightboxEl.setAttribute('role', 'dialog');
  lightboxEl.setAttribute('aria-modal', 'true');
  lightboxEl.innerHTML = `<button class="wk-lightbox-close" type="button" aria-label="关闭图片预览">${icon('close', 20)}</button>
    <div class="wk-lightbox-inner">
      <img class="wk-lightbox-img" src="${esc(fullUrl)}" data-fallback="${esc(thumbUrl)}" alt="${esc(alt || '图片预览')}">
      <div class="wk-lightbox-bar">
        <span class="wk-lightbox-cap">${esc(alt || '图片预览')}</span>
        <a class="wk-lightbox-link" href="${esc(fullUrl)}" target="_blank" rel="noopener noreferrer">在新窗口查看原图</a>
      </div>
    </div>`;
  document.body.appendChild(lightboxEl);
  document.body.classList.add('wk-lightbox-open');
  document.addEventListener('keydown', onLightboxKey);
  lightboxEl.addEventListener('click', (event) => {
    if (event.target === lightboxEl || event.target.closest('.wk-lightbox-close')) closeLightbox();
  });
  const img = lightboxEl.querySelector('.wk-lightbox-img');
  img.addEventListener('error', () => {
    const fallback = img.dataset.fallback;
    if (fallback && img.getAttribute('src') !== fallback) img.setAttribute('src', fallback);
  });
}

function scrollWithin(root, anchor) {
  if (!anchor) return;
  const host = root.querySelector('[data-wiki-shadow-host]');
  const shadow = host && host.shadowRoot;
  let target = null;
  if (shadow) {
    target = shadow.getElementById(anchor) || shadow.querySelector(`[id="${String(anchor).replace(/"/g, '\\"')}"]`);
  }
  if (!target) target = root.querySelector(`[id="${String(anchor).replace(/"/g, '\\"')}"]`);
  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function goRandom() {
  try {
    const data = await api({ action: 'query', list: 'random', rnnamespace: '0', rnlimit: '1' }, { ttl: 0, force: true });
    const title = data?.query?.random?.[0]?.title;
    if (title) location.hash = `#wiki/page/${encodeURIComponent(title)}`;
    else toast('未能获取随机条目');
  } catch (err) {
    toast(err?.message || '随机条目读取失败');
  }
}

function bindRootEvents(root, route, reload) {
  root.addEventListener('submit', (event) => {
    const form = event.target.closest?.('[data-wiki-search-form]');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('input[name="q"]');
    const q = String(input?.value || '').trim();
    if (!q) { input?.focus(); return; }
    location.hash = `#wiki/search/${encodeURIComponent(q)}`;
  });

  root.addEventListener('click', (event) => {
    const path = event.composedPath ? event.composedPath() : [];
    // 1) 图片灯箱（影子 DOM 内图片）
    const img = path.find((el) => el && el.tagName === 'IMG' && el.classList && el.classList.contains('wiki-img'));
    if (img) {
      event.preventDefault();
      event.stopPropagation();
      openLightbox(img.currentSrc || img.getAttribute('src') || '', img.getAttribute('alt') || '');
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    // 2) 目录跳转
    const tocBtn = target.closest('[data-wiki-toc]');
    if (tocBtn) {
      event.preventDefault();
      scrollWithin(root, tocBtn.dataset.wikiToc);
      return;
    }
    // 3) 工具按钮
    if (target.closest('[data-wiki-back]')) {
      event.preventDefault();
      const isPortal = (route?.view || 'portal') === 'portal';
      if (window.history.length > 1) window.history.back();
      else location.hash = isPortal ? '#home' : '#wiki';
      return;
    }
    if (target.closest('[data-wiki-random]')) { event.preventDefault(); goRandom(); return; }
    if (target.closest('[data-wiki-refresh]')) { event.preventDefault(); reload(true); return; }
    if (target.closest('[data-wiki-retry]')) { event.preventDefault(); reload(true); return; }
    if (target.closest('[data-wiki-copy-link]')) {
      event.preventDefault();
      const title = route?.title || WIKI_HOME_TITLE;
      Promise.resolve(copyText(wikiPageUrl(title))).then(() => toast('已复制 BWiki 页面链接', 'ok')).catch(() => toast('复制失败'));
      return;
    }
    if (target.closest('[data-wiki-site-reload]')) {
      event.preventDefault();
      const frame = root.querySelector('#wiki-site-frame');
      if (frame) {
        const src = frame.getAttribute('src') || '';
        frame.setAttribute('src', src);
        if (!document.getElementById('wiki-origin-loading')) {
          const body = frame.parentElement;
          const loading = document.createElement('div');
          loading.className = 'wk-origin-loading';
          loading.id = 'wiki-origin-loading';
          loading.innerHTML = '<span class="wk-spinner"></span>正在加载 BWiki 原站页面…';
          body.appendChild(loading);
          frame.addEventListener('load', () => loading.remove(), { once: true });
        }
      }
      return;
    }
    // 4) 影子 DOM / 普通区域内的链接（使用 composedPath 兼容 shadow DOM）
    const anchor = path.find((el) => el && el.tagName === 'A');
    if (!anchor) return;
    if (anchor.dataset.wikiAnchor) {
      const page = anchor.dataset.wikiPage;
      if (page) {
        event.preventDefault();
        pendingAnchor = anchor.dataset.wikiAnchor;
        location.hash = `#wiki/page/${encodeURIComponent(page)}`;
        return;
      }
      event.preventDefault();
      scrollWithin(root, anchor.dataset.wikiAnchor);
      return;
    }
    if (anchor.dataset.wikiOrigin) {
      event.preventDefault();
      location.hash = `#wiki/site/${encodeURIComponent(anchor.dataset.wikiOrigin)}`;
      return;
    }
    if (anchor.dataset.wikiPage) {
      event.preventDefault();
      location.hash = `#wiki/page/${encodeURIComponent(anchor.dataset.wikiPage)}`;
      return;
    }
  }, true);
}

async function loadView(root, route, { force = false } = {}) {
  const view = route?.view || 'portal';
  if (view === 'page') return mountArticle(root, route, { isCurrent: () => activeRoot === root, force });
  if (view === 'search') return mountSearch(root, route, { isCurrent: () => activeRoot === root, force });
  if (view === 'site') return mountSite(root, route);
  return mountPortal(root, () => activeRoot === root);
}

export function mountWiki(root, route) {
  if (!root) return;
  const currentRoot = root;
  activeRoot = currentRoot;
  const seq = ++mountSeq;
  const currentRoute = route || { view: 'portal' };
  activeRoute = currentRoute;
  const reload = (force = false) => {
    if (activeRoot === currentRoot) loadView(currentRoot, currentRoute, { force });
  };
  bindRootEvents(currentRoot, currentRoute, reload);
  loadView(currentRoot, currentRoute, { force: false }).catch((err) => {
    if (activeRoot !== currentRoot) return;
    currentRoot.innerHTML = `<div class="wk-error-card" role="alert"><h2>Wiki 页面加载失败</h2><p>${esc(err?.message || '未知错误')}</p>
      <div class="wk-error-actions"><button class="btn btn-primary" type="button" data-wiki-retry>${icon('refresh', 15)}重试</button></div></div>`;
  });
  // 防止并发挂载串台
  if (seq !== mountSeq) return;
}
