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
    source: '星布谷地 BWiki · wiki.biligame.com/xbgd',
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
    source: '星布谷地 BWiki · wiki.biligame.com/xbgd',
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
  {
    title: '扩展阅读',
    source: '星布谷地 BWiki · wiki.biligame.com/xbgd',
    desc: '世界观设定、官方影音与公告之外的原站专题资料',
    subGroups: [
      { title: '世界观', items: [
        { title: '星系介绍', desc: '世界观 · 各星系生态与作物分布', icon: 'globe', sub: '世界观' },
        { title: '飞件箱', desc: '世界观 · 星联通讯与剪报档案', icon: 'book', sub: '世界观' },
        { title: '过场提示', desc: '世界观 · 过场文字与提示语收录', icon: 'star', sub: '世界观' },
        { title: '交互文本', desc: '世界观 · 文献、读物与交互文本', icon: 'book', sub: '世界观' },
        { title: '超短波趣闻', desc: '世界观 · 奇迹花车与星海趣闻', icon: 'star', sub: '世界观' },
        { title: '编年史', desc: '世界观 · 发展历程与版本奇季', icon: 'globe', sub: '世界观' },
        { title: '发展历程', desc: '世界观 · 制作与发行资料', icon: 'book', sub: '世界观' },
      ] },
      { title: '官方影音', items: [
        { title: '官方视频', desc: '官方影音 · 公测与版本 PV 合集', icon: 'star', sub: '官方影音' },
        { title: '社媒图文', desc: '官方影音 · 社交媒体图文收录', icon: 'image', sub: '官方影音' },
      ] },
    ],
    items: [
      { title: '星系介绍', desc: '世界观 · 各星系生态与作物分布', icon: 'globe', sub: '世界观' },
      { title: '飞件箱', desc: '世界观 · 星联通讯与剪报档案', icon: 'book', sub: '世界观' },
      { title: '过场提示', desc: '世界观 · 过场文字与提示语收录', icon: 'star', sub: '世界观' },
      { title: '交互文本', desc: '世界观 · 文献、读物与交互文本', icon: 'book', sub: '世界观' },
      { title: '超短波趣闻', desc: '世界观 · 奇迹花车与星海趣闻', icon: 'star', sub: '世界观' },
      { title: '编年史', desc: '世界观 · 发展历程与版本奇季', icon: 'globe', sub: '世界观' },
      { title: '发展历程', desc: '世界观 · 制作与发行资料', icon: 'book', sub: '世界观' },
      { title: '官方视频', desc: '官方影音 · 公测与版本 PV 合集', icon: 'star', sub: '官方影音' },
      { title: '社媒图文', desc: '官方影音 · 社交媒体图文收录', icon: 'image', sub: '官方影音' },
    ],
  },
  {
    title: '实用工具',
    source: '东挽枝工具站 · dongwanzhi.com',
    desc: '来自东挽枝工具站（dongwanzhi.com）的种植与果王工具，站内直接操作',
    items: [
      { title: '种花规划器', desc: '冰凌花等五大金花杂交最优摆阵与进度保存 · 来自东挽枝工具站 dongwanzhi.com', icon: 'leaf', embed: 'https://dongwanzhi.com/#flowers', source: '东挽枝工具站 · dongwanzhi.com' },
      { title: '焕彩果王', desc: '焕彩果王围花摆阵与历期成果图库 · 来自东挽枝工具站 dongwanzhi.com', icon: 'star', embed: 'https://dongwanzhi.com/#guowang', source: '东挽枝工具站 · dongwanzhi.com' },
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

// 显示稀有度的图鉴范围：材料类（植物、生物含鱼类昆虫、菜肴）与家具；服饰、杂物不显示
const RARITY_CODEX_PAGES = new Set(['植物', '生物', '菜肴', '家具']);
const RARITY_NAMES = { 1: '白色', 3: '蓝色', 4: '紫色', 5: '金色', 6: '奇迹' };
// 稀有度一律以彩色背景与同色文字呈现，不使用圆点、星级等离散符号
function rarityBadgeHtml(r) {
  const n = Math.max(0, Math.min(6, Number(r) || 0));
  return RARITY_NAMES[n] ? `<span class="wk-codex-rarity r${n}" data-rarity="${n}">${esc(RARITY_NAMES[n])}</span>` : '';
}
function rarityAttr(r) {
  const n = Math.max(0, Math.min(6, Number(r) || 0));
  return RARITY_NAMES[n] ? ` data-rarity="${n}"` : '';
}
function rarityClass(r) {
  const n = Math.max(0, Math.min(6, Number(r) || 0));
  return RARITY_NAMES[n] ? ` r${n}` : '';
}
const CORE_CODEX_PAGES = new Set(['植物', '生物', '菜肴', '家具', '服饰']);
// 家具筛选完整属性（颜色/材质/占地尺寸/获得途径/创想卡获取等）取自 BWiki「家具筛选」页
const FURN_FILTER_KEYS = ['r', 'cat', 'sub', 'color', 'mat', 'size', 'set', 'acquire', 'card', 'activity', 'dye'];
const FURN_DIMS = [
  { key: 'r', label: '稀有度', multi: false },
  { key: 'x1', label: '细分', multi: false },
  { key: 'color', label: '颜色', multi: true },
  { key: 'mat', label: '材质', multi: true },
  { key: 'size', label: '占地尺寸', multi: false },
  { key: 'x2', label: '所属套组', multi: false },
  { key: 'acquire', label: '获得途径', multi: true },
  { key: 'card', label: '创想卡获取', multi: true },
];

const cache = new Map();
const codexStore = new Map();
let furnitureFilterData = null;
let mountSeq = 0;
let pendingAnchor = '';
let activeRoot = null;
let activeRoute = { view: 'portal' };

async function getFurnitureFilter() {
  if (furnitureFilterData) return furnitureFilterData;
  try {
    furnitureFilterData = await (await fetch(new URL('furniture-filter.json', import.meta.url))).json();
  } catch { furnitureFilterData = {}; }
  return furnitureFilterData;
}

function splitList(v) {
  return String(v || '').split(/[,，、;；]+/).map((s) => s.trim()).filter(Boolean);
}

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

// 门户分组条目导出为搜索索引（用户端全站搜索会合并这些图鉴入口）
export const WIKI_SEARCH_ENTRIES = PORTAL_GROUPS.flatMap((g) => g.items.map((it) => ({
  kind: 'wiki',
  label: '布谷图鉴',
  source: 'portal',
  title: it.title,
  subtitle: it.desc || g.title,
  body: `${g.title} ${g.desc || ''} ${it.title} ${it.desc || ''}`,
  tags: g.title || '图鉴',
  href: `#wiki/page/${encodeURIComponent(it.title)}`,
  section: 'wiki',
})));

// 清理 BWiki 搜索摘要中的站点通用头部文字
function cleanWikiSnippet(raw) {
  let t = stripTags(raw || '');
  t = t.replace(/^.*?即可修改页面内容[。.!]?\s*/s, '');
  t = t.replace(/^.*?即可修改页面内容[。.!]?\s*/s, '');
  t = t.replace(/^第[一二三四五六七八九十\d]+次来.*?收藏随时查看更新[~～]?\s*/s, '');
  t = t.replace(/^首页\S*\s*编刷历\s*/, '');
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length > 110) t = `${t.slice(0, 110)}…`;
  return t;
}

// 从 BWiki 搜索摘要中提取结构化字段（类别/厨具/食材/获得途径/卖价等）
function parseWikiExtra(text) {
  const keys = ['类别', '厨具', '食材', '获得途径', '获得方式', '卖价', '售价', '碎钱', '出售价格', '成熟周期', '原产星系'];
  const positions = keys.map((k) => ({ k, p: text.indexOf(k) })).filter((x) => x.p >= 0).sort((a, b) => a.p - b.p);
  const out = [];
  for (let n = 0; n < positions.length; n += 1) {
    const { k, p } = positions[n];
    const end = n + 1 < positions.length ? positions[n + 1].p : text.length;
    let v = text.slice(p + k.length, end).replace(/^[:：\s]+/, '').replace(/\s+/g, ' ').trim();
    v = v.replace(/\s*(标签|来源|资料|烹饪时间|成熟周期|原产星系|调味)\s*.*$/, '').replace(/[\s.]*$/, '');
    if (!v || /^[。.·、\s]+$/.test(v)) continue;
    out.push({ label: k, value: v.slice(0, 46) });
    if (out.length >= 4) break;
  }
  return out;
}

function wikiIconFor(extra) {
  const cat = (extra.find((x) => x.label === '类别')?.value || '').toString();
  if (/菜肴|菜谱|食物|料理/.test(cat)) return 'bowl';
  if (/生物|鱼类|虫|动物|甲壳|两栖/.test(cat)) return 'fish';
  if (/家具/.test(cat)) return 'chair';
  if (/服饰|服装|套装/.test(cat)) return 'shirt';
  if (/植物|材料|作物|种子|植株|花/.test(cat)) return 'leaf';
  return 'book';
}

function wikiSplitNames(v) {
  return String(v || '').split(/[\s、,，/]+/).map((s) => s.trim()).filter(Boolean);
}

function wikiParseIngredients(v) {
  const out = [];
  const re = /([^\s×xX]+)\s*[×xX]\s*(\d+)/g;
  let m;
  while ((m = re.exec(v))) out.push({ name: m[1], count: m[2] });
  if (!out.length) wikiSplitNames(v).forEach((n) => out.push({ name: n, count: '' }));
  return out;
}

// 批量获取原站文件图片（文件:<名称>.png 的缩略图地址）
export async function fetchWikiFileImages(names) {
  const map = new Map();
  const uniq = [...new Set(names.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 40) {
    const chunk = uniq.slice(i, i + 40);
    try {
      const info = await api({
        action: 'query',
        titles: chunk.map((t) => `文件:${t}.png`).join('|'),
        prop: 'imageinfo',
        iiprop: 'url',
        iiurlwidth: '120',
      }, { ttl: 10 * 60 * 1000 });
      for (const p of Object.values(info?.query?.pages || {})) {
        const url = p.imageinfo?.[0]?.thumburl || p.imageinfo?.[0]?.url || '';
        if (!url) continue;
        const name = String(p.title || '').replace(/^(文件|File):/, '').replace(/\.png$/i, '');
        if (name) map.set(name, url);
      }
    } catch { /* 忽略单批查询失败 */ }
  }
  return map;
}

// 实时搜索 BWiki 图鉴条目（返回标题、摘要、原站图片、菜谱厨具/食材等信息）
export async function searchWikiPages(rawQuery, limit = 8) {
  const q = String(rawQuery || '').trim();
  if (!q) return [];
  try {
    const data = await api({
      action: 'query',
      list: 'search',
      srsearch: q,
      srlimit: String(limit),
      srnamespace: '0|14',
      srprop: 'snippet',
    }, { ttl: 2 * 60 * 1000 });
    const list = data?.query?.search || [];
    const rawList = list.map((item) => {
      const title = item.title || '';
      const fullSubtitle = cleanWikiSnippet(item.snippet || '');
      const extra = parseWikiExtra(fullSubtitle);
      const cat = extra.find((x) => x.label === '类别')?.value || '';
      const hasRecipeFields = extra.some((x) => x.label === '厨具' || x.label === '食材');
      const isRecipe = hasRecipeFields || /\u83dc\u80b4|\u83dc\u8c31/.test(cat);
      // 摘要只保留正文描述，类别/厨具/食材/获得途径等结构化字段交给下方事实行展示
      let subtitle = fullSubtitle;
      const cut = fullSubtitle.search(/\s*(?:\u7c7b\u522b|\u53a8\u5177|\u98df\u6750|\u83b7\u5f97\u9014\u5f84|\u83b7\u5f97\u65b9\u5f0f)\s*/);
      if (cut > 4) subtitle = fullSubtitle.slice(0, cut).trim();
      return { title, subtitle, extra, isRecipe };
    });
    const needNames = [];
    for (const r of rawList) {
      if (!r.title) continue;
      needNames.push(r.title);
      if (!r.isRecipe) continue;
      const pot = r.extra.find((x) => x.label === '厨具');
      if (pot) wikiSplitNames(pot.value).forEach((n) => needNames.push(n));
      const ing = r.extra.find((x) => x.label === '食材');
      if (ing) wikiParseIngredients(ing.value).forEach((it) => needNames.push(it.name));
    }
    const imgMap = await fetchWikiFileImages(needNames);
    return rawList.map((r) => {
      const title = r.title;
      const wikiExtra = r.extra.filter((x) => x.label !== '厨具' && x.label !== '食材');
      const recipeExtra = [];
      const pot = r.extra.find((x) => x.label === '厨具');
      if (pot) {
        recipeExtra.push({
          label: '厨具',
          items: wikiSplitNames(pot.value).map((n) => ({ name: n, img: imgMap.get(n) || '' })),
        });
      }
      const ing = r.extra.find((x) => x.label === '食材');
      if (ing) {
        recipeExtra.push({
          label: '食材',
          items: wikiParseIngredients(ing.value).map((it) => ({ name: it.name, count: it.count, img: imgMap.get(it.name) || '' })),
        });
      }
      return {
        kind: 'wiki',
        label: '图鉴',
        source: 'bwiki',
        title,
        subtitle: r.subtitle,
        body: '',
        tags: 'BWiki 图鉴',
        href: `#wiki/page/${encodeURIComponent(title)}`,
        image: imgMap.get(title) || '',
        icon: wikiIconFor(r.extra),
        extra: wikiExtra,
        wikiExtra,
        recipeExtra,
        isRecipe: r.isRecipe,
        section: 'wiki',
      };
    }).filter((x) => x.title);
  } catch {
    return [];
  }
}

// ---------------- 路由 ----------------
export function parseWikiRoute(rawHash) {
  const raw = String(rawHash || '').replace(/^#/, '');
  if (!raw.startsWith('wiki')) return { view: 'portal' };
  if (raw === 'wiki' || raw === 'wiki/') return { view: 'portal' };
  if (raw.startsWith('wiki/group/')) {
    return { view: 'portal', group: safeDecode(raw.slice('wiki/group/'.length)).replace(/\/+$/, '') };
  }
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
      <button class="wk-back" type="button" data-wiki-back aria-label="返回上一级" title="返回上一级">${icon('arrowLeft', 16)}<span>上一级</span></button>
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

// 同板块快速切换条：当前页面属于某个分组（核心图鉴 / 探索与指南 / 实用工具）时，在顶栏下方渲染同组快捷入口
function groupBarFor(pageTitle) {
  const title = String(pageTitle || '');
  const group = PORTAL_GROUPS.find((g) => g.items.some((it) => it.title === title));
  if (!group) return '';
  const items = group.items.map((it, i) => `
    <a class="wk-gb-item${it.title === title ? ' is-active' : ''}" style="--i:${i}" href="#wiki/page/${encodeURIComponent(it.title)}" title="${esc(it.desc)}">
      ${icon(it.icon, 14)}<span>${esc(it.title)}</span>
    </a>`).join('');
  return `<div class="wk-groupbar" role="navigation" aria-label="${esc(group.title)}快速切换">
    <span class="wk-gb-label" title="${esc(group.source || '')}">${icon('grid', 13)}${esc(group.title)}</span>
    <div class="wk-gb-items">${items}</div>
  </div>`;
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
  const cardHtml = (item) => `<a class="wk-portal-card" href="#wiki/page/${encodeURIComponent(item.title)}">
      <span class="wk-portal-ico">${icon(item.icon, 20)}</span>
      <span class="wk-portal-body"><strong>${esc(item.title)}</strong><small>${esc(item.desc)}</small></span>
      ${icon('chevronRight', 15)}
    </a>`;
  const groupHtml = PORTAL_GROUPS.map((group) => `<section class="wk-portal-section" data-wiki-group="${esc(group.title)}">
    <div class="wk-portal-head"><div class="wk-portal-heading"><h2>${esc(group.title)}</h2>${group.source ? `<span class="wk-portal-source">${icon('globe', 12)}来自 ${esc(group.source)}</span>` : ''}</div><span>${esc(group.desc)}</span></div>
    ${group.subGroups
      ? group.subGroups.map((sg) => `<div class="wk-portal-subhead">${esc(sg.title)}</div><div class="wk-portal-grid">${sg.items.map(cardHtml).join('')}</div>`).join('')
      : `<div class="wk-portal-grid">${group.items.map(cardHtml).join('')}</div>`}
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
  // 图片外层链接一律拆掉，避免点击图片跳转或弹出图片预览（桌面端与安卓端一致）
  if (a.querySelector('img')) {
    unwrapElement(a);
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
  container-type: inline-size;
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
/* 图片不带灰白底色块：透明 PNG 直接融入纸面底色（xbgdtool 同款做法） */
img.wiki-img { cursor: default; border-radius: 2px; background: transparent; outline: none !important; }
img.wiki-img:hover, img.wiki-img:focus, img.wiki-img:focus-visible { outline: none !important; box-shadow: none; }
.wiki-image-link { cursor: default; }
.wiki-image-link:hover, .wiki-image-link:focus, .wiki-image-link:focus-visible { outline: none !important; }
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
.thumbinner { border: 1px solid #c8ccd1; background: transparent; padding: 3px; border-radius: 4px; width: auto !important; }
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
@keyframes gbIn { from { opacity: 0; transform: translateY(calc(var(--amp-y) / 2)); } }
.wk-icon-empty { grid-column: 1 / -1; padding: 22px; text-align: center; color: #8a6e4c; border: 1px dashed #d8bf95; border-radius: 10px; background: #fbf3e2; }
@media (max-width: 720px) { .wk-icon-grid { grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); } }
/* ===== 原站资料（.xbgd-it）扁平统一：与软件暖金扁平 UI 对齐（压过原站内嵌深棕卡头与厚重阴影）===== */
.xbgd-it { background: #FFFBF2 !important; border: 1px solid #E2CFA9 !important; border-radius: 14px !important; box-shadow: none !important; }
.xbgd-it-head { padding: 10px 14px !important; color: #5a3517 !important; background: linear-gradient(180deg, #F6EAD4, #F2E2C4) !important; border-bottom: 1px solid #E6D5B7 !important; border-radius: 13px 13px 0 0 !important; }
.xbgd-it-name { color: #4a2d12 !important; }
.xbgd-it-no { color: #a5732d !important; }
.xbgd-it-kind { color: #6b4a24 !important; background: rgba(255, 255, 255, .6) !important; border-color: #dcc79d !important; }
.xbgd-it-body { background: #FFFBF2 !important; }
.xbgd-it-desc { background: #FFFDF7 !important; }
.xbgd-it-rows { gap: 0 !important; }
.xbgd-it-row { background: transparent !important; border-radius: 0 !important; border-bottom: 1px dashed #E4D2AC !important; padding: 8px 4px !important; }
.xbgd-it-row:last-child { border-bottom: 0 !important; }
.xbgd-it-way { background: #F8EFD9 !important; }
.xbgd-it-note { background: #FFFDF7 !important; }
.xbgd-it-badge.xbgd-it-score, .xbgd-it-score { color: #5b3415 !important; background: linear-gradient(180deg, #ffd771, #f0aa2f) !important; box-shadow: none !important; }
`;

// 窄栏排版覆盖：远程友邻卡片自带 @media (max-width:760px) 以窗口宽度为断点，
// 在双栏详情区中会失效导致资料卡被挤没；这里改成以宿主列宽为断点的容器查询。
const SHADOW_NARROW_CSS = `
@container (max-width: 800px) {
  .xbgd-fk-grid2,
  .xbgd-fk-basic,
  .xbgd-fk-grid2.is-talk .xbgd-fk-about { grid-template-columns: minmax(0, 1fr); }
  .xbgd-fk-facts { min-width: 0; width: 100%; }
  .xbgd-fk-hero { grid-template-columns: minmax(0, 1fr); min-height: 0; }
  .xbgd-fk-hero-art { order: -1; padding-top: 16px; }
  .xbgd-fk-hero-art img { max-height: 400px; }
  .xbgd-fk-hero-text { padding: 16px 20px 24px; }
  .xbgd-fk-name { font-size: 32px; }
  .xbgd-fk-about-head { flex-wrap: wrap; }
  .xbgd-fk-lock { height: auto; min-height: 24px; padding: 3px 10px; white-space: normal; line-height: 1.4; }
  .xbgd-fk-pref { flex-direction: column; gap: 6px; }
  .xbgd-fk-story-text { padding: 12px 14px; }
  .xbgd-fk-story-text .floatleft,
  .xbgd-fk-story-text .floatright { float: none; margin: 4px 0 10px; text-align: center; }
  .xbgd-fk-slogan { font-size: 20px; }
  .xbgd-fk-diary { padding: 24px 12px 12px; }
  .xbgd-fk-diary.has-art { padding-bottom: 76px; }
  .xbgd-fk-diary-art { width: 130px; }
  .xbgd-fk-diary--single.has-art { padding: 24px 12px 76px; }
  .xbgd-fk[lang] .xbgd-fk-prow { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .xbgd-fk[lang] .xbgd-fk-prow > .xbgd-fk-plabel { justify-self: start; min-width: 96px; margin-top: 0; }
  .xbgd-fk[lang] .xbgd-fk-pref { flex-direction: row; }
  .xbgd-fk[lang] .xbgd-fk-journey-table th,
  .xbgd-fk[lang] .xbgd-fk-journey-table td { padding: 8px 4px; font-size: 12px; line-height: 1.45; white-space: normal; }
}
@container (max-width: 560px) {
  .xbgd-fk-card { padding: 12px 14px; }
  .xbgd-fk-name { font-size: 28px; }
  .xbgd-fk-hero-art img { max-height: 300px; }
  .xbgd-fk-facts-head { gap: 8px; }
  .xbgd-fk-scroll { padding-right: 0; }
}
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

// 图鉴字段定义：cfg.x 存的是标签名，数据实际落在 x1..xN 键上
function codexFieldsFor(page) {
  const cfg = CODEX_CFG[page] || null;
  if (!cfg || !Array.isArray(cfg.x) || !cfg.x.length) return [];
  return cfg.x.map((label, i) => ({ key: `x${i + 1}`, label }));
}

// 图鉴目录数据暂存（内存 + sessionStorage）：按页独立保存，供详情页命中后渲染结构化卡片与主从分栏列表
function saveCodexCache(page, entries) {
  const byName = {};
  const byCat = {};
  for (const e of entries) {
    byName[e.name] = e;
    if (e.cat) { if (!byCat[e.cat]) byCat[e.cat] = []; byCat[e.cat].push(e.name); }
  }
  const data = {
    page, fields: codexFieldsFor(page), byName,
    names: entries.map((e) => e.name),
    cats: Object.keys(byCat), byCat,
  };
  codexStore.set(page, data);
  try { sessionStorage.setItem('wk-codex-cache', JSON.stringify(data)); } catch { /* 空间不足或不可用时静默跳过 */ }
}
function readCodexCache(page = '') {
  if (page && codexStore.has(page)) return codexStore.get(page);
  try {
    const data = JSON.parse(sessionStorage.getItem('wk-codex-cache') || 'null');
    if (!data || !data.byName || !Array.isArray(data.fields)) return null;
    if (!page || data.page === page) { codexStore.set(data.page, data); return data; }
  } catch { /* ignore */ }
  return null;
}

// 友邻图鉴目录缓存：供友邻详情页双栏列表复用
let friendCache = null;
function saveFriendCache(entries) {
  const byName = {};
  for (const e of entries) byName[e.name] = e;
  friendCache = { byName, entries };
  return friendCache;
}
function readFriendCache() { return friendCache; }

// 家具筛选静态表（套组详情成员展示用）
function furnitureSetMembers(setName) {
  if (!furnitureFilterData || !setName) return [];
  const furn = readCodexCache('家具');
  return Object.entries(furnitureFilterData)
    .filter(([, v]) => (v[6] || '') === setName)
    .map(([name, v]) => ({
      name, cat: v[1] || '', sub: v[2] || '', rarity: Number(v[0]) || 0,
      size: v[5] || '', color: v[3] || '', mat: v[4] || '',
      img: furn?.byName?.[name]?.img || '',
    }));
}
function codexDetailFor(title, html) {
  for (const data of codexStore.values()) {
    if (data.byName[title]) return { entry: data.byName[title], fields: data.fields, page: data.page };
  }
  const fallback = readCodexCache();
  if (fallback && fallback.byName[title]) return { entry: fallback.byName[title], fields: fallback.fields, page: fallback.page };
  const codex = extractCodex(html);
  if (codex && codex.entries.length) {
    const hit = codex.entries.find((e) => e.name === title);
    if (hit) return { entry: hit, fields: codexFieldsFor(codex.page), page: codex.page };
  }
  return null;
}

// 外部图片接入去白底处理（img-white.js 提供；未加载时静默跳过）
function enhanceCodexImgs(scope) {
  if (!window.ImgWhite || !scope) return;
  scope.querySelectorAll('.wk-codex-thumb img, .wk-friend-card img, .wk-detail-visual img').forEach((el) => {
    try { window.ImgWhite.enhance(el); } catch { /* ignore */ }
  });
}

async function renderCodexCatalog(root, { title, displayTitle, codex, actions }) {
  const isFurn = title === '家具';
  const entries = codex.entries.map((e) => ({ ...e }));
  if (isFurn) {
    const filter = await getFurnitureFilter();
    for (const e of entries) {
      const f = filter[e.name];
      if (!f) continue;
      e.rarity = f[0] || e.rarity;
      e.color = f[3] || '';
      e.mat = f[4] || '';
      e.size = f[5] || '';
      e.acquire = f[7] || '';
      e.card = f[8] || '';
      e.activity = f[9] || '';
      e.dye = f[10] || '';
    }
  }
  const tabs = [...new Set(entries.map((e) => e.cat).filter(Boolean))];
  const cfg = CODEX_CFG[codex.page] || null;
  const xKeys = cfg?.x?.length ? cfg.x.map((_, i) => `x${i + 1}`) : ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'];
  const xLabels = cfg?.x?.length ? cfg.x : xKeys.map((k, i) => `条件${i + 1}`);
  const fieldDefs = xKeys.map((k, i) => ({ key: k, label: xLabels[i] }));
  saveCodexCache(codex.page, entries);
  const DIMS = isFurn ? FURN_DIMS : (cfg?.filters?.length ? cfg.filters : [...fieldDefs, { key: 'group', label: '分组' }]);
  const state = { tab: tabs[0] || '', filter: {}, q: '', sort: 'no', expanded: {} };
  const CHIP_COLLAPSE = 8;

  function val(e, key) {
    if (key === 'r') return e.rarity ? (RARITY_NAMES[e.rarity] || '') : '';
    if (key === 'color' || key === 'mat' || key === 'acquire' || key === 'card') return splitList(e[key]);
    return key === 'group' ? e.group : e[key];
  }
  const inTab = (e) => tabs.length <= 1 || e.cat === state.tab;
  function valuesFor(dim) {
    const set = new Set();
    for (const e of entries) {
      if (!inTab(e)) continue;
      const v = val(e, dim.key);
      if (Array.isArray(v)) v.forEach((x) => x && set.add(x));
      else if (v) set.add(v);
    }
    return [...set].sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
  }
  const dimsForTab = () => DIMS.filter((d) => valuesFor(d).length > 0);
  function matchesFilter(e) {
    for (const key of Object.keys(state.filter)) {
      const want = state.filter[key];
      if (!want) continue;
      const got = val(e, key);
      if (Array.isArray(want)) { if (!Array.isArray(got) || !got.includes(want)) return false; }
      else if (Array.isArray(got) ? !got.includes(want) : got !== want) return false;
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
  function cardHtml(e) {
    const meta = [e.group, ...xKeys.map((k) => e[k])].filter(Boolean).slice(0, 3).join(' · ');
    const showRarity = RARITY_CODEX_PAGES.has(title) && RARITY_NAMES[Number(e.rarity)];
    const isSet = isFurn && e.cat === '套组';
    const rAttr = showRarity ? rarityAttr(e.rarity) : '';
    return `<a class="wk-codex-card${isFurn ? ' is-furn' : ''}${isSet ? ' is-furn-set' : ''}" href="#wiki/page/${encodeURIComponent(e.name)}"${rAttr}>
      <div class="wk-codex-thumb">${e.img ? `<img src="${esc(e.img)}" alt="${esc(e.name)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="wk-codex-noimg">${icon('image', 18)}</span>`}</div>
      <div class="wk-codex-info">
        <div class="wk-codex-name">${esc(e.name)}</div>
        ${e.no ? `<div class="wk-codex-no">#${esc(e.no)}</div>` : ''}
        <div class="wk-codex-meta">${esc(meta)}</div>
        ${showRarity ? rarityBadgeHtml(e.rarity) : ''}
      </div>
    </a>`;
  }

  root.innerHTML = `${topbar({ breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: title }]), showSearch: true, actions })}
    ${groupBarFor(title)}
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
    if (grid) {
      grid.innerHTML = list.map(cardHtml).join('') || '<div class="wk-codex-empty">没有符合条件的条目</div>';
      enhanceCodexImgs(grid);
    }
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
          ${RARITY_CODEX_PAGES.has(title) ? `<option value="rarity" ${state.sort === 'rarity' ? 'selected' : ''}>按稀有度</option>` : ''}
          <option value="name" ${state.sort === 'name' ? 'selected' : ''}>按名称</option>
        </select>
        <span class="wk-codex-count">${list.length} / ${entries.length}</span>
        <button type="button" class="btn btn-sm" data-codex-reset>重置</button>
      </div>
      ${tabs.length > 1 ? `<div class="wk-codex-tabs">${tabHtml}</div>` : ''}
      ${dimHtml ? `<div class="wk-codex-filters">${dimHtml}</div>` : ''}
      <div class="wk-codex-grid${isFurn ? ' is-furn-grid' : ''}"${isFurn ? ` data-tab="${esc(state.tab)}"` : ''}>${list.map(cardHtml).join('') || '<div class="wk-codex-empty">没有符合条件的条目</div>'}</div>`;
    enhanceCodexImgs(box);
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

// 解析 BWiki 条目详情页中的 .xbgd-it 结构，转换为本软件统一 UI 所需的数据
function parseCodexOrigin(html) {
  if (!html) return null;
  try {
    const tpl = document.createElement('template');
    tpl.innerHTML = sanitizeWikiHtml(html);
    const frag = tpl.content;
    const it = frag.querySelector('.xbgd-it');
    if (!it) return null;
    const head = it.querySelector('.xbgd-it-head');
    const no = head?.querySelector('.xbgd-it-no')?.textContent?.trim() || '';
    const kind = head?.querySelector('.xbgd-it-kind')?.textContent?.trim() || '';
    const badges = [...(head?.querySelectorAll('.xbgd-it-badge') || [])]
      .map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const descEl = it.querySelector('.xbgd-it-desc');
    let power = '';
    let descHtml = '';
    if (descEl) {
      const clone = descEl.cloneNode(true);
      const p = clone.querySelector('.xbgd-it-power');
      if (p) { power = (p.textContent || '').trim(); p.remove(); }
      descHtml = clone.innerHTML.trim();
    }
    let mainImg = '';
    it.querySelectorAll('.xbgd-it-pic img').forEach((im) => {
      const alt = im.getAttribute('alt') || '';
      if (/Bg Quality|背景|品质/i.test(alt)) return;
      if (!mainImg) mainImg = im.getAttribute('src') || '';
    });
    const rows = [];
    it.querySelectorAll('.xbgd-it-row').forEach((row) => {
      const kEl = row.querySelector('.xbgd-it-k');
      const vEl = row.querySelector('.xbgd-it-v');
      if (!kEl || !vEl) return;
      const kClone = kEl.cloneNode(true);
      kClone.querySelectorAll('img, .ico').forEach((x) => x.remove());
      const label = (kClone.textContent || '').replace(/\s+/g, ' ').trim();
      const tokens = [];
      const walk = (node) => {
        if (node.nodeType === 3) {
          const t = (node.textContent || '').replace(/\s+/g, ' ').trim();
          if (!t) return;
          if (/^[→\-–—>]+$/.test(t)) tokens.push({ t: 'arrow' });
          else tokens.push({ t: 'text', v: t });
          return;
        }
        if (node.nodeType !== 1) return;
        const el = node;
        if (el.classList.contains('xbgd-icon')) {
          const a = el.querySelector('a');
          const img = el.querySelector('img');
          const nm = (el.querySelector('.xbgd-icon-name')?.textContent || a?.getAttribute('title') || '').trim();
          const rm = String(el.className).match(/\bxbgd-r([1-6])\b/);
          tokens.push({ t: 'icon', name: nm, href: a?.getAttribute('href') || '', img: img?.getAttribute('src') || '', r: rm ? Number(rm[1]) : 0 });
          return;
        }
        if (el.classList.contains('xbgd-it-tag')) {
          const rm = String(el.className).match(/--r([1-6])\b/) || String(el.className).match(/\bxbgd-r([1-6])\b/);
          const tagImg = el.querySelector('img');
          tokens.push({ t: 'chip', v: (el.textContent || '').trim(), r: rm ? Number(rm[1]) : 0, img: tagImg?.getAttribute('src') || '' });
          return;
        }
        if (el.tagName === 'BR') { tokens.push({ t: 'break' }); return; }
        el.childNodes.forEach(walk);
      };
      vEl.childNodes.forEach(walk);
      const clean = [];
      for (const tk of tokens) {
        if (tk.t === 'text') {
          const prev = clean[clean.length - 1];
          if (prev && prev.t === 'text') prev.v = `${prev.v} ${tk.v}`.replace(/\s+/g, ' ');
          else clean.push({ ...tk });
        } else clean.push(tk);
      }
      if (label || clean.length) rows.push({ label, tokens: clean });
    });
    it.remove();
    frag.querySelectorAll('h2, h3').forEach((h) => {
      const txt = (h.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt === '基本信息' || txt === '基本数据') h.remove();
    });
    frag.querySelectorAll('.xbgd-crumb, .xbgd-tip, #bread-edit, .bread-edit, .mw-editsection, .toc, #toc, .mw-jump-link').forEach((x) => x.remove());
    const holder = document.createElement('div');
    holder.appendChild(frag);
    return { no, kind, badges, power, descHtml, mainImg, rows, remaining: holder.innerHTML.trim() };
  } catch { return null; }
}

const CD_ORIGIN_CSS = `
:host { display: block; background: transparent !important; }
.mw-parser-output { margin: 0; font-size: 13px; line-height: 1.8; color: var(--wk-ink-2); }
.mw-parser-output * { background-color: transparent !important; box-shadow: none !important; }
.mw-parser-output img { background: transparent !important; }
.mw-parser-output h2, .mw-parser-output h3, .mw-parser-output h4 {
  margin: 14px 0 8px; padding: 0; font-size: 13.5px; font-weight: 700;
  color: var(--wk-brown-deep); background: none; border: 0;
}
.mw-parser-output h2:first-child, .mw-parser-output h3:first-child { margin-top: 0; }
.mw-parser-output p { margin: 0 0 8px; }
.mw-parser-output ul, .mw-parser-output ol { margin: 0 0 10px; padding-left: 18px; }
.mw-parser-output li { margin-bottom: 4px; }
.mw-parser-output a { color: var(--wk-brown) !important; text-decoration: none; }
.mw-parser-output a:hover { text-decoration: underline; }
.mw-parser-output table { width: 100%; border-collapse: collapse; margin: 8px 0; background: transparent; }
.mw-parser-output th, .mw-parser-output td { padding: 7px 8px; border: 0; border-bottom: 1px dashed var(--wk-line-2) !important; text-align: left; font-size: 12.5px; }
.mw-parser-output th { color: var(--wk-ink-2); font-weight: 600; }
.mw-parser-output div, .mw-parser-output table, .mw-parser-output .thumbinner { border-color: var(--wk-line-2) !important; border-radius: 12px; }
.mw-parser-output .xbgd-it, .mw-parser-output .xbgd-crumb, .mw-parser-output .xbgd-tip, .mw-parser-output .toc, .mw-parser-output .mw-editsection { display: none !important; }
.mw-parser-output img { vertical-align: middle; max-width: 100%; height: auto; }
.mw-parser-output .xbgd-icon-name a { color: var(--wk-ink-2) !important; }
.mw-parser-output .xbgd-icon-disc img { width: 28px; height: 28px; }
`;

function cdTokensHtml(tokens) {
  return tokens.map((tk) => {
    if (tk.t === 'icon') {
      const rawHref = tk.href && tk.href !== '#' ? tk.href : '';
      const href = rawHref || (tk.name ? `#wiki/page/${encodeURIComponent(tk.name)}` : '#wiki');
      const r = Number(tk.r) || 0;
      return `<a class="cd-entity${rarityClass(r)}" href="${esc(href)}" title="${esc(tk.name)}${RARITY_NAMES[r] ? ` · ${RARITY_NAMES[r]}` : ''}"${rarityAttr(r)}>
        <span class="cd-entity-thumb">${tk.img ? `<img src="${esc(tk.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : icon('image', 14)}</span>
        <span class="cd-entity-name">${esc(tk.name)}</span>
      </a>`;
    }
    if (tk.t === 'arrow') return `<span class="cd-arrow">${icon('arrowRight', 12)}</span>`;
    if (tk.t === 'chip') {
      const r = Number(tk.r) || 0;
      return `<span class="cd-chip${rarityClass(r)}"${rarityAttr(r)}>${tk.img ? `<img class="cd-chip-img" src="${esc(tk.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span>${esc(tk.v)}</span></span>`;
    }
    if (tk.t === 'break') return '<br>';
    return `<span class="cd-text">${esc(tk.v)}</span>`;
  }).join('');
}

// 双栏左栏当前家具分类（套组 / 起居 / 功能家具 / 硬装 / 装饰物 / 绿植 / 户外布设 / 其他）
let splitFurnCat = '';
function defaultFurnCat(cache) {
  const cats = cache?.cats || [];
  if (!cats.length) return '';
  return cats.includes('起居') ? '起居' : (cats.find((c) => c !== '套组') || cats[0]);
}
function buildSplitHead(page, showFilter = true) {
  return `<div class="wk-split-head">
    <a class="wk-split-back" data-wiki-home href="#wiki" title="返回上一页">${icon('arrowLeft', 14)}<span>返回</span></a>
    ${showFilter ? `<input class="wk-split-filter" data-split-filter type="search" placeholder="筛选本页条目…" aria-label="筛选本页条目" autocomplete="off">` : ''}
    <a class="wk-split-page" data-wiki-catalog="${esc(page)}" href="#wiki/page/${encodeURIComponent(page)}" title="打开${esc(page)}完整目录">${esc(page)}</a>
  </div>`;
}

// 双栏左栏维度筛选：弹出面板的筛选维度与总图鉴目录页一致（CODEX_CFG / FURN_DIMS / 友邻维度）
let splitDimFilter = { page: '', sel: {} };

function splitDimDefs(page, cache) {
  if (page === '友邻图鉴') {
    return [
      { key: 'galaxy', label: '星系' },
      { key: 'version', label: '实装版本' },
      { key: 'limited', label: '活动限定' },
      { key: 'gender', label: '性别' },
    ];
  }
  if (page === '家具') return FURN_DIMS;
  const cfg = CODEX_CFG[page] || null;
  const base = cfg?.filters?.length ? cfg.filters : [...codexFieldsFor(page), { key: 'group', label: '分组' }];
  // 与总图鉴目录页顶部的类别标签页（作物/花/环境植物/采摘材料等）保持一致：类别也作为筛选维度
  return [{ key: 'cat', label: '类别' }, ...base];
}

function splitDimVal(e, key) {
  if (key === 'r') return e.rarity ? (RARITY_NAMES[Number(e.rarity)] || '') : '';
  if (key === 'cat') return e.cat || '';
  const raw = key === 'group' ? e.group : e[key];
  // 产地/套组等维度存在逗号拼接的多值（如「禾夏H83区星屿特产,冰雪季·禾夏H84区星屿特产」）：
  // 拆分成独立取值再聚合，避免同一星球在筛选面板里重复出现
  return splitList(raw);
}

function splitDimEntries(cache, names) {
  return (names || []).map((n) => cache?.byName?.[n]).filter(Boolean);
}

function splitDimValues(entries, dim) {
  const set = new Set();
  for (const e of entries) {
    const v = splitDimVal(e, dim.key);
    if (Array.isArray(v)) v.forEach((x) => x && set.add(x));
    else if (v) set.add(v);
  }
  return [...set].sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
}

function splitDimActiveSel(page) {
  return splitDimFilter.page === page ? splitDimFilter.sel : {};
}

function splitDimPass(e, sel) {
  for (const k of Object.keys(sel)) {
    const want = sel[k];
    if (!want) continue;
    const got = splitDimVal(e, k);
    const gotList = Array.isArray(got) ? got : [got];
    if (!gotList.includes(want)) return false;
  }
  return true;
}

// 手机/安卓端双栏底部展开按钮的状态（同分类内切换条目保持展开，换分类后默认收起）
let splitPanelState = { page: '', open: false };
function splitPanelIsOpen(page) {
  if (splitPanelState.page !== page) splitPanelState = { page, open: false };
  return splitPanelState.open;
}
function splitToggleHtml(page) {
  const open = splitPanelIsOpen(page);
  return `<button type="button" class="wk-split-toggle" data-split-toggle aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起分类卡片' : '展开全部分类卡片'}">${icon('chevDown', 14)}<span>${open ? '收起分类' : '展开分类'}</span></button>`;
}

// 列表右侧的小胶囊标签：按图鉴分类展示关键信息（鱼类=产地+出没地，植物=产地+类型，菜谱=厨具+分组，友邻=星系等）
function splitItemTags(page, e) {
  if (!e) return [];
  if (page === '友邻图鉴') {
    const g = String(e.galaxy || '').trim();
    return g ? [g.endsWith('星系') ? g : `${g}星系`] : [];
  }
  if (page === '生物') return [e.x3, e.x5].filter(Boolean);       // 产地 / 出没地
  if (page === '植物') return [e.x1, e.x3].filter(Boolean);       // 产地 / 类型（谷类·蔬菜·水果等）
  if (page === '菜肴') return [e.x2, e.group].filter(Boolean);     // 厨具 / 分组
  if (page === '家具') return [e.x1, e.x2].filter(Boolean);        // 细分 / 所属套组
  if (page === '服饰') return [e.x1, e.x3].filter(Boolean);        // 风格 / 套装
  return [e.group || e.cat].filter(Boolean);
}
function splitTagsHtml(tags) {
  const list = (tags || []).filter(Boolean).slice(0, 2);
  if (!list.length) return '';
  return `<span class="wk-split-tags">${list.map((t) => `<span class="wk-split-tag" title="${esc(t)}">${esc(t)}</span>`).join('')}</span>`;
}

function splitDimPanelHtml(page, cache, names) {
  const entries = splitDimEntries(cache, names);
  const dims = splitDimDefs(page, cache).filter((d) => splitDimValues(entries, d).length > 0);
  if (!entries.length || !dims.length) return '';
  const sel = splitDimActiveSel(page);
  const hasSel = Object.values(sel).some(Boolean);
  const chips = dims.map((d) => {
    const vals = splitDimValues(entries, d);
    const active = sel[d.key] || '';
    return `<div class="wk-split-dim-row">
      <span class="wk-split-dim-label">${esc(d.label)}</span>
      <div class="wk-split-dim-chips">
        <button type="button" class="wk-split-chip${!active ? ' is-on' : ''}" data-split-dim="${esc(d.key)}" data-val="">全部</button>
        ${vals.map((v) => `<button type="button" class="wk-split-chip${active === v ? ' is-on' : ''}" data-split-dim="${esc(d.key)}" data-val="${esc(v)}">${esc(v)}</button>`).join('')}
      </div>
    </div>`;
  }).join('');
  return `<div class="wk-split-dim" data-split-dim-host>
    <button type="button" class="wk-split-dim-btn${hasSel ? ' is-on' : ''}" data-split-dim-btn title="按${esc(page)}维度筛选条目">${icon('sliders', 14)}<span>筛选${hasSel ? ' · 开启' : ''}</span></button>
    <div class="wk-split-dim-panel" data-split-dim-panel hidden>${chips}</div>
  </div>`;
}

// 主从分栏左侧列表：按图鉴页独立缓存，切换条目时保持原列表与滚动位置不重绘
function buildSplitSide(page, activeName, cat = '') {
  const cache = readCodexCache(page);
  const allNames = cache && cache.names ? cache.names : [];
  const isFurn = page === '家具';
  const chosenCat = isFurn && cache?.cats?.length ? (cat || splitFurnCat || defaultFurnCat(cache)) : '';
  if (isFurn) splitFurnCat = chosenCat;
  const names = isFurn && chosenCat && cache?.byCat?.[chosenCat] ? cache.byCat[chosenCat] : allNames;
  if (names.length <= 1) return '';
  // 维度筛选（与总图鉴目录页一致）：仅显示命中所选维度的条目
  const dimSel = splitDimActiveSel(page);
  const dimOn = Object.values(dimSel).some(Boolean);
  const shownNames = dimOn ? names.filter((n) => { const e = cache.byName[n]; return e && splitDimPass(e, dimSel); }) : names;
  const items = shownNames.map((n) => {
    const e = cache.byName[n];
    if (!e) return '';
    const active = n === activeName;
    const showRarity = RARITY_CODEX_PAGES.has(page) && RARITY_NAMES[Number(e.rarity)];
    const rCls = showRarity ? rarityClass(e.rarity) : '';
    const rAttr = showRarity ? rarityAttr(e.rarity) : '';
    return `<a class="wk-split-item${active ? ' is-active' : ''}${rCls}" href="#wiki/page/${encodeURIComponent(n)}" title="${esc(n)}${showRarity ? ` · ${RARITY_NAMES[Number(e.rarity)]}` : ''}"${rAttr}>
      <span class="wk-split-thumb${rCls}">${e.img ? `<img src="${esc(e.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : icon('image', 14)}</span>
      <span class="wk-split-name">${esc(n)}</span>
      ${splitTagsHtml(splitItemTags(page, e))}
    </a>`;
  }).join('');
  const catBar = isFurn && cache?.cats?.length
    ? `<label class="wk-split-cat-pick"><span>家具分类</span><select data-split-cat aria-label="切换家具分类">${cache.cats.map((c) => `<option value="${esc(c)}"${c === chosenCat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`
    : '';
  const pageOpen = splitPanelIsOpen(page);
  return `<aside class="wk-split-side${pageOpen ? ' is-expanded' : ''}" data-page="${esc(page)}">
    ${buildSplitHead(page, !(isFurn && cache?.cats?.length))}
    ${splitDimPanelHtml(page, cache, names)}
    ${catBar}
    <div class="wk-split-list">${items || `<div class="wk-split-empty">没有符合筛选条件的条目</div>`}</div>
    ${splitToggleHtml(page)}
  </aside>`;
}

// 友邻双栏左栏：与图鉴双栏共用交互语言，右栏展示友邻详情
function buildFriendSplitSide(activeName) {
  const entries = readFriendCache()?.entries || [];
  if (entries.length <= 1) return '';
  const dimSel = splitDimActiveSel('友邻图鉴');
  const dimOn = Object.values(dimSel).some(Boolean);
  const shown = dimOn ? entries.filter((e) => splitDimPass(e, dimSel)) : entries;
  const items = shown.map((e) => {
    const active = e.name === activeName;
    return `<a class="wk-split-item${active ? ' is-active' : ''}" href="#wiki/page/${encodeURIComponent(e.page)}" title="${esc(e.name)}${e.job ? ` · ${esc(e.job)}` : ''}">
      <span class="wk-split-thumb">${e.img ? `<img src="${esc(e.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : icon('users', 14)}</span>
      <span class="wk-split-name">${esc(e.name)}</span>
      ${splitTagsHtml(splitItemTags('友邻图鉴', e))}
    </a>`;
  }).join('');
  const cacheLike = { byName: Object.fromEntries(entries.map((e) => [e.name, e])) };
  const pageOpen = splitPanelIsOpen('友邻图鉴');
  return `<aside class="wk-split-side wk-split-side-friend${pageOpen ? ' is-expanded' : ''}" data-page="友邻图鉴">
    ${buildSplitHead('友邻图鉴')}
    ${splitDimPanelHtml('友邻图鉴', cacheLike, entries.map((e) => e.name))}
    <div class="wk-split-list">${items || `<div class="wk-split-empty">没有符合筛选条件的友邻</div>`}</div>
    ${splitToggleHtml('友邻图鉴')}
  </aside>`;
}

// 家具套组详情：BWiki 套组页无属性表，补上套组包含的家具清单与图片
function furnitureSetHtml(title, entry) {
  const members = furnitureSetMembers(title);
  if (!members.length) return '';
  const cards = members.map((m) => {
    const showRarity = RARITY_NAMES[m.rarity];
    const rAttr = showRarity ? rarityAttr(m.rarity) : '';
    const badge = showRarity ? rarityBadgeHtml(m.rarity) : '';
    return `<a class="cd-set-item" href="#wiki/page/${encodeURIComponent(m.name)}"${rAttr}>
      <span class="cd-set-thumb">${m.img ? `<img src="${esc(m.img)}" alt="${esc(m.name)}" loading="lazy" referrerpolicy="no-referrer">` : icon('image', 16)}</span>
      <span class="cd-set-info"><strong>${esc(m.name)}</strong><small>${esc([m.cat, m.sub, m.size].filter(Boolean).join(' · '))}</small>${badge}</span>
    </a>`;
  }).join('');
  return `<section class="cd-card cd-set-card">
    <div class="cd-card-title">${icon('chair', 15)}<span>套组包含 ${members.length} 件家具</span></div>
    <div class="cd-set-grid">${cards}</div>
  </section>`;
}

// 结构化图鉴详情：统一软件 UI 风格（hero + 属性面板 + 获取与资料），不再直接堆叠原站样式
function codexDetailArticle({ title, displayTitle, entry, fields, page, html }) {
  const origin = parseCodexOrigin(html);
  const fieldList = (fields || []).filter((f) => f && entry[f.key]);
  const rNum = Math.max(0, Math.min(6, Number(entry.rarity) || 0));
  const showRarity = RARITY_CODEX_PAGES.has(title) && Boolean(RARITY_NAMES[rNum]);
  const rCls = showRarity ? rarityClass(rNum) : '';
  const rAttr = showRarity ? rarityAttr(rNum) : '';
  const rBadge = showRarity ? rarityBadgeHtml(rNum) : '';
  const chips = [entry.cat, entry.group].filter(Boolean);
  if (origin?.kind && !chips.includes(origin.kind)) chips.unshift(origin.kind);
  const name = entry.name || origin?.name || displayTitle || title;
  const imgSrc = entry.img || origin?.mainImg || '';
  const noText = entry.no || origin?.no || '';

  const originRows = origin?.rows || [];
  const covered = new Set(originRows.map((r) => r.label));
  const extraFields = fieldList.filter((f) => !covered.has(f.label));
  const originRowsHtml = originRows.map((r) => {
    const rich = r.tokens.some((tk) => tk.t === 'icon');
    return `<div class="cd-row${rich ? ' is-rich' : ''}">
      <span class="cd-row-k">${esc(r.label)}</span>
      <span class="cd-row-v">${cdTokensHtml(r.tokens)}</span>
    </div>`;
  }).join('');
  const extraRowsHtml = extraFields.map((f) => `<div class="cd-row">
      <span class="cd-row-k">${esc(f.label)}</span>
      <span class="cd-row-v"><span class="cd-text">${esc(entry[f.key])}</span></span>
    </div>`).join('');
  const rowsHtml = originRowsHtml || extraRowsHtml;
  const hasMore = origin?.remaining && stripTags(origin.remaining).length > 12;

  return `<article class="wk-article wk-detail cd-detail">
      <header class="cd-hero"${rAttr}>
        <div class="cd-visual${rCls}">${imgSrc
          ? `<img src="${esc(imgSrc)}" alt="${esc(name)}" referrerpolicy="no-referrer">`
          : `<span class="cd-noimg">${icon('image', 34)}</span>`}</div>
        <div class="cd-info">
          <div class="cd-badges">
            <span class="cd-badge">${icon('book', 13)}图鉴详情</span>
            ${chips.map((c) => `<span class="cd-chip">${esc(c)}</span>`).join('')}
            ${(origin?.badges || []).map((b) => `<span class="cd-score">${esc(b)}</span>`).join('')}
          </div>
          <h1 class="cd-title">${esc(displayTitle || name)}</h1>
          <div class="cd-meta">
            ${noText ? `<span class="cd-no">#${esc(noText)}</span>` : ''}
            ${rBadge}
          </div>
          ${origin?.power ? `<div class="cd-power">${esc(origin.power)}</div>` : ''}
          ${origin?.descHtml ? `<div class="cd-desc">${origin.descHtml}</div>` : ''}
        </div>
      </header>
      <section class="cd-card">
        <div class="cd-card-title">${icon('grid', 15)}<span>基础属性</span></div>
        <div class="cd-rows">${rowsHtml || '<div class="cd-empty">暂无更多属性数据</div>'}</div>
        ${originRowsHtml && extraRowsHtml ? `<div class="cd-rows cd-rows-extra">${extraRowsHtml}</div>` : ''}
      </section>
      ${hasMore ? `<section class="cd-card cd-origin-card">
        <div class="cd-card-title">${icon('book', 15)}<span>获取与补充资料</span></div>
        <div class="cd-origin-host" data-wiki-origin-host></div>
      </section>` : ''}
      ${furnitureSetHtml(title, entry)}
      <footer class="cd-foot">数据与图片来自 <a href="#wiki/page/${encodeURIComponent(page || title)}">星布谷地 BWiki · ${esc(page || title)}</a> · <a href="#wiki/site/${encodeURIComponent(title)}">原站页面</a> · 仅作只读浏览</footer>
    </article>`;
}

function hydrateCodexDetail(scope, html) {
  const origin = parseCodexOrigin(html);
  const originHost = scope.querySelector('[data-wiki-origin-host]');
  if (originHost && origin?.remaining) {
    const originShadow = originHost.attachShadow({ mode: 'open' });
    originShadow.innerHTML = `<style>${ARTICLE_BASE_CSS}${CD_ORIGIN_CSS}</style>${origin.remaining}<style>${SHADOW_NARROW_CSS}</style>`;
    if (window.ImgWhite && typeof window.ImgWhite.enhance === 'function') {
      originShadow.querySelectorAll('img').forEach((im) => { try { window.ImgWhite.enhance(im); } catch { /* ignore */ } });
    }
  }
  scope.querySelectorAll('.cd-visual img, .wk-split-thumb img, .cd-entity-thumb img').forEach((im) => {
    try { window.ImgWhite?.enhance(im); } catch { /* ignore */ }
  });
}

function renderCodexDetail(root, opts) {
  const { title, page, actions, html } = opts;
  const crumbTrail = [{ label: '布谷图鉴', href: '#wiki' }];
  if (page) crumbTrail.push({ label: page, href: `#wiki/page/${encodeURIComponent(page)}` });
  crumbTrail.push({ label: title });
  const splitSide = buildSplitSide(page || '', title);
  const articleHtml = codexDetailArticle(opts);
  root.innerHTML = `${topbar({ breadcrumb: crumb(crumbTrail), showSearch: true, actions })}
    ${groupBarFor(page || title)}
    ${splitSide ? `<div class="wk-split">${splitSide}<section class="wk-split-detail">${articleHtml}</section></div>` : articleHtml}`;
  hydrateCodexDetail(root, html);
}

// 友邻详情双栏右栏：沿用 BWiki 友邻卡片视觉，去掉右侧目录/工具叠栏
function paintFriendDetail(detail, data) {
  detail.innerHTML = `<div class="wk-article wk-detail wk-friend-detail"><div class="wk-content-host" data-wiki-shadow-host></div></div>`;
  const host = detail.querySelector('[data-wiki-shadow-host]');
  if (!host) return;
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${ARTICLE_BASE_CSS}</style>${sanitizeWikiHtml(data.html)}<style>${SHADOW_NARROW_CSS}</style>`;
  try { window.ImgWhite?.enhance?.(shadow); } catch { /* ignore */ }
  shadow.addEventListener('error', (event) => {
    const target = event.target;
    if (target && target.tagName === 'IMG') {
      target.classList.add('is-broken');
      target.setAttribute('title', '图片加载失败');
    }
  }, true);
}
async function loadFriendCache() {
  if (readFriendCache()) return readFriendCache();
  try {
    const d = await fetchDetailPage('友邻图鉴');
    const es = extractFriendCodex(d.html);
    if (es) return saveFriendCache(es);
  } catch { /* 目录暂不可用时仍渲染友邻详情，后台再重试 */ }
  return null;
}
function friendSplitFallbackSide() {
  return `<aside class="wk-split-side wk-split-side-friend" data-page="友邻图鉴">
    ${buildSplitHead('友邻图鉴')}
    <div class="wk-split-list"><div class="wk-split-side-empty">正在读取友邻列表…</div></div>
  </aside>`;
}
async function renderFriendDetailSplit(root, data) {
  const title = data.title || data.routeTitle;
  const displayTitle = stripTags(data.displayTitle) || title;
  // 首次直达友邻详情时目录缓存为空：先拉取目录，绝不能让双栏与详情宿主一起缺席
  if (!readFriendCache()) await loadFriendCache();
  const side = buildFriendSplitSide(title) || friendSplitFallbackSide();
  const crumbTrail = [
    { label: '布谷图鉴', href: '#wiki' },
    { label: '友邻图鉴', href: '#wiki/page/' + encodeURIComponent('友邻图鉴') },
    { label: displayTitle },
  ];
  root.innerHTML = `${topbar({ breadcrumb: crumb(crumbTrail), showSearch: true, actions: articleActions(title) })}
    ${groupBarFor('友邻图鉴')}
    <div class="wk-split wk-split-friend">${side}<section class="wk-split-detail"></section></div>`;
  const detail = root.querySelector('.wk-split-detail');
  if (detail) paintFriendDetail(detail, data);
  if (!readFriendCache()) {
    loadFriendCache().then(() => {
      const es = readFriendCache();
      if (!es || activeRoot !== root) return;
      const oldSide = root.querySelector('.wk-split-side-friend');
      const wrap = document.createElement('div');
      wrap.innerHTML = buildFriendSplitSide(title) || '';
      if (wrap.firstElementChild && oldSide) oldSide.replaceWith(wrap.firstElementChild);
    }).catch(() => { /* ignore */ });
  }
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
  saveFriendCache(entries);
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
    ${groupBarFor(title)}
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
    enhanceCodexImgs(box);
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

async function renderArticle(root, data) {
  const title = data.title || data.routeTitle;
  const displayTitle = stripTags(data.displayTitle) || title;
  const codex = extractCodex(data.html);
  if (codex && codex.entries.length) {
    await renderCodexCatalog(root, { title, displayTitle, codex, actions: articleActions(title) });
    return;
  }
  const friendEntries = extractFriendCodex(data.html);
  if (friendEntries) {
    renderFriendCodex(root, { title, displayTitle, entries: friendEntries, actions: articleActions(title) });
    return;
  }
  if (/xbgd-fk-hero/.test(data.html)) {
    await renderFriendDetailSplit(root, data);
    return;
  }
  await getFurnitureFilter();
  const detail = codexDetailFor(data.routeTitle || title, data.html);
  if (detail && (detail.fields.some((f) => detail.entry[f.key]) || detail.entry.img)) {
    renderCodexDetail(root, {
      title, displayTitle, entry: detail.entry, fields: detail.fields, page: detail.page, actions: articleActions(title), html: data.html,
    });
    return;
  }
  root.innerHTML = `${topbar({ breadcrumb: crumb([{ label: 'Wiki 首页', href: '#wiki' }, { label: title }]), showSearch: true, actions: articleActions(title) })}
    ${groupBarFor(title)}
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
  shadow.innerHTML = `<style>${ARTICLE_BASE_CSS}</style>${sanitizeWikiHtml(data.html)}<style>${SHADOW_NARROW_CSS}</style>`;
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

// 外部工具嵌入页：PORTAL_GROUPS 中带 embed 的条目（如东挽枝工具站的种花规划器 / 焕彩果王）
// 站点未设置 X-Frame-Options，主进程对 subFrame 剥离防护头后可直接内嵌操作
function mountWikiEmbed(root, route, item) {
  const title = route.title || item.title;
  root.innerHTML = `${topbar({
    breadcrumb: crumb([{ label: '布谷图鉴首页', href: '#wiki' }, { label: title }]),
    showSearch: false,
  })}
    ${groupBarFor(title)}
    <div class="wk-embed-view">
      <div class="wk-embed-head">
        <div><h1>${esc(item.title)}</h1><p>${esc(item.desc || '')}</p></div>
        <span class="wk-embed-source">${icon('globe', 13)}来自 ${esc(item.source || '外部工具站')}</span>
      </div>
      <div class="wk-embed-frame"><iframe src="${esc(item.embed)}" title="${esc(item.title)}" referrerpolicy="no-referrer"></iframe></div>
      <div class="wk-embed-note">${icon('info', 14)}<span>工具内容由 ${esc(item.source || '外部工具站')} 提供，可在上方区域直接操作；工具数据保存在该站点本地。</span></div>
    </div>`;
}

async function mountArticle(root, route, { isCurrent, force = false }) {
  const embedItem = PORTAL_GROUPS.flatMap((g) => g.items).find((it) => it.embed && it.title === (route.title || ''));
  if (embedItem) { mountWikiEmbed(root, route, embedItem); return; }
  const title = route.title || WIKI_HOME_TITLE;
  root.innerHTML = articleSkeleton(title);
  try {
    const data = await api({
      action: 'parse', page: title, prop: 'text|displaytitle|revid', redirects: '1', disableeditsection: '1',
    }, { ttl: TTL_ARTICLE, force });
    if (!isCurrent()) return;
    const parse = data?.parse;
    if (!parse || parse.text === undefined) throw new Error('BWiki 未返回页面内容');
    await renderArticle(root, {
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

// 已取消图片点击预览：Wiki 正文图片仅作静态展示
function openLightbox() { /* no-op */ }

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

let catalogIntent = '';

function bindRootEvents(root) {
  if (root.dataset.wikiBound === '1') return;
  root.dataset.wikiBound = '1';
  const reload = (force = false) => {
    if (activeRoot === root) loadView(root, activeRoute, { force });
  };
  root.addEventListener('submit', (event) => {
    const form = event.target.closest?.('[data-wiki-search-form]');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('input[name="q"]');
    const q = String(input?.value || '').trim();
    if (!q) { input?.focus(); return; }
    location.hash = `#wiki/search/${encodeURIComponent(q)}`;
  });
  root.addEventListener('change', (event) => {
    const sel = event.target.closest?.('[data-split-cat]');
    if (!sel) return;
    event.preventDefault();
    splitFurnCat = sel.value;
    const cache = readCodexCache('家具');
    const first = (cache?.byCat?.[splitFurnCat] || [])[0];
    if (first) location.hash = `#wiki/page/${encodeURIComponent(first)}`;
  });
  // 左栏筛选框：按名称过滤当前列表条目（手机端与手机模式显示）
  root.addEventListener('input', (event) => {
    const inp = event.target.closest?.('[data-split-filter]');
    if (!inp) return;
    const side = inp.closest('.wk-split-side');
    if (!side) return;
    const q = String(inp.value || '').trim().toLowerCase();
    side.querySelectorAll('.wk-split-item').forEach((it) => {
      const name = (it.querySelector('.wk-split-name')?.textContent || '').trim().toLowerCase();
      it.classList.toggle('is-filtered', !!q && !name.includes(q));
    });
    const list = side.querySelector('.wk-split-list');
    if (list) list.scrollTop = 0;
  });

  root.addEventListener('click', (event) => {
    const path = event.composedPath ? event.composedPath() : [];
    // 图片只允许静态展示：不弹灯箱、不跳转原图（桌面端与安卓端一致）
    if (path.some((el) => el && el.tagName === 'IMG' && el.classList && el.classList.contains('wiki-img'))) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    // 双栏左栏筛选面板：面板外点击时收起
    if (!target.closest('[data-split-dim-host]')) {
      root.querySelectorAll('[data-split-dim-panel]:not([hidden])').forEach((p) => { p.hidden = true; });
    }
    // 双栏左栏筛选按钮：弹出 / 收起筛选小窗口（维度与总图鉴目录页一致）
    const dimBtn = target.closest('[data-split-dim-btn]');
    if (dimBtn) {
      event.preventDefault();
      const panel = dimBtn.closest('[data-split-dim-host]')?.querySelector('[data-split-dim-panel]');
      if (panel) panel.hidden = !panel.hidden;
      return;
    }
    // 双栏左栏底部展开/收起按钮：展开后单列可滑动浏览全部分类卡片，再次点击收起继续阅读
    const toggleBtn = target.closest('[data-split-toggle]');
    if (toggleBtn) {
      event.preventDefault();
      const side = toggleBtn.closest('.wk-split-side');
      if (!side) return;
      const page = side.dataset.page || '';
      const open = !(splitPanelState.page === page && splitPanelState.open);
      splitPanelState = { page, open };
      side.classList.toggle('is-expanded', open);
      toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggleBtn.title = open ? '收起分类卡片' : '展开全部分类卡片';
      const label = toggleBtn.querySelector('span');
      if (label) label.textContent = open ? '收起分类' : '展开分类';
      const list = side.querySelector('.wk-split-list');
      if (list && open) {
        const active = list.querySelector('.wk-split-item.is-active');
        if (active) list.scrollTop = Math.max(0, active.offsetTop - (list.clientHeight - active.offsetHeight) / 2);
      }
      return;
    }
    // 双栏左栏筛选 chip：单选切换后原地重建左栏（保持当前激活条目）
    const dimChip = target.closest('[data-split-dim]');
    if (dimChip) {
      event.preventDefault();
      const side = dimChip.closest('.wk-split-side');
      if (!side) return;
      const page = side.dataset.page || '';
      const k = dimChip.dataset.splitDim || '';
      const v = dimChip.dataset.val || '';
      if (splitDimFilter.page !== page) splitDimFilter = { page, sel: {} };
      if (!v || splitDimFilter.sel[k] === v) delete splitDimFilter.sel[k];
      else splitDimFilter.sel[k] = v;
      const activeItem = side.querySelector('.wk-split-item.is-active');
      const activeName = activeItem
        ? ((activeItem.getAttribute('title') || '').split(' · ')[0] || safeDecode((activeItem.getAttribute('href') || '').slice('#wiki/page/'.length)))
        : '';
      const wrap = document.createElement('div');
      wrap.innerHTML = page === '友邻图鉴' ? buildFriendSplitSide(activeName) : buildSplitSide(page, activeName, splitFurnCat);
      if (wrap.firstElementChild) side.replaceWith(wrap.firstElementChild);
      return;
    }
    // 左栏「返回」：手机端/手机模式只保留返回上一页；桌面端保持回到图鉴主页
    if (target.closest('[data-wiki-home]')) {
      event.preventDefault();
      splitFurnCat = '';
      const html = document.documentElement;
      const isMobileUi = html.dataset.client === 'android' || html.dataset.phoneMode === '1';
      if (isMobileUi) {
        if (window.appGoBack) window.appGoBack();
        else if (window.history.length > 1) window.history.back();
        else location.hash = '#wiki';
        return;
      }
      location.hash = '#wiki';
      return;
    }
    // 左栏「返回分类」：明确要求打开完整分类筛选目录，而不是继续保持双栏
    const catalogLink = target.closest('[data-wiki-catalog]');
    if (catalogLink) catalogIntent = catalogLink.dataset.wikiCatalog || '';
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
      if (window.appGoBack) window.appGoBack();
      else if (window.history.length > 1) window.history.back();
      else location.hash = '#home';
      return;
    }
    if (target.closest('[data-wiki-random]')) { event.preventDefault(); goRandom(); return; }
    if (target.closest('[data-wiki-refresh]')) { event.preventDefault(); reload(true); return; }
    if (target.closest('[data-wiki-retry]')) { event.preventDefault(); reload(true); return; }
    if (target.closest('[data-wiki-copy-link]')) {
      event.preventDefault();
      const title = activeRoute?.title || WIKI_HOME_TITLE;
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
  await mountPortal(root, () => activeRoot === root);
  if (route?.group) {
    const section = [...root.querySelectorAll('.wk-portal-section')]
      .find((s) => s.dataset.wikiGroup === route.group);
    if (section) {
      requestAnimationFrame(() => section.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }
  }
}

async function fetchDetailPage(title) {
  const data = await api({
    action: 'parse', page: title, prop: 'text|displaytitle|revid', redirects: '1', disableeditsection: '1',
  });
  const parse = data?.parse;
  if (!parse || parse.text === undefined) throw new Error('BWiki 未返回页面内容');
  return {
    title: parse.title || title,
    displayTitle: parse.displaytitle || parse.title || title,
    revid: parse.revid,
    html: parse.text['*'] || '',
    routeTitle: title,
  };
}

function updateBreadcrumb(root, items) {
  const nav = root.querySelector('.wk-breadcrumb');
  if (nav) nav.innerHTML = crumb(items);
}

function setGroupBarActive(root, title) {
  root.querySelectorAll('.wk-gb-item').forEach((a) => {
    const href = a.getAttribute('href') || '';
    const name = safeDecode(href.slice('#wiki/page/'.length));
    a.classList.toggle('is-active', name === title);
  });
}

// 只替换双栏右栏详情，并仅给该栏播放局部动画；顶栏、导航与左栏保持静止
async function swapSplitDetail(root, title, seq, { page, animate = true, actions = '' } = {}) {
  const detail = root.querySelector('.wk-split-detail');
  if (!detail) return false;
  detail.classList.add('is-loading');
  try {
    const data = await fetchDetailPage(title);
    if (seq !== mountSeq || activeRoot !== root || !root.isConnected) return true;
    const isFriend = page === '友邻图鉴' || Boolean(root.querySelector('.wk-split-side-friend'));
    if (isFriend) {
      paintFriendDetail(detail, data);
    } else {
      await getFurnitureFilter();
      const found = codexDetailFor(title, data.html);
      if (found) {
        detail.innerHTML = codexDetailArticle({
          title, displayTitle: data.displayTitle, entry: found.entry,
          fields: found.fields, page: found.page || page, html: data.html,
        });
        hydrateCodexDetail(detail, data.html);
      } else {
        detail.innerHTML = '<div class="wk-article wk-detail"><div class="wk-content-host" data-wiki-shadow-host></div></div>';
        const host = detail.querySelector('[data-wiki-shadow-host]');
        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = `<style>${ARTICLE_BASE_CSS}</style>${sanitizeWikiHtml(data.html)}<style>${SHADOW_NARROW_CSS}</style>`;
      }
    }
    detail.classList.remove('is-loading');
    if (animate) {
      detail.classList.remove('detail-swap');
      void detail.offsetWidth;
      detail.classList.add('detail-swap');
    }
    return true;
  } catch (err) {
    if (seq !== mountSeq || activeRoot !== root) return true;
    detail.classList.remove('is-loading');
    detail.innerHTML = `<div class="wk-error-card" role="alert"><h2>暂时无法读取该条目</h2><p>${esc(err?.message || '未知错误')}</p></div>`;
    return true;
  }
}

// 在离屏节点加载分类目录，仅用于建立/更新该页图鉴缓存，不闪现完整目录页
async function ensureCodexCache(title) {
  if (readCodexCache(title)) return readCodexCache(title);
  const data = await fetchDetailPage(title);
  const codex = extractCodex(data.html);
  if (!codex || !codex.entries.length) return null;
  const off = document.createElement('div');
  await renderCodexCatalog(off, { title, displayTitle: data.displayTitle, codex, actions: '' });
  return readCodexCache(title);
}

// Wiki 内原地更新：只动发生交互/变化的区域，绝不整页重载或播放整页动画
async function updateWikiInPlace(root, next, seq) {
  const view = next?.view || 'portal';
  if (view !== 'page') {
    await loadView(root, next);
    return;
  }
  const title = next.title || WIKI_HOME_TITLE;
  const split = root.querySelector('.wk-split');
  const side = root.querySelector('.wk-split-side');
  const sidePage = side?.dataset?.page || '';

  if (catalogIntent === title) {
    catalogIntent = '';
    await loadView(root, next);
    return;
  }

  // 同一双栏内点击左侧条目：左栏保持原样（仅切换高亮），只给右栏详情播放动画
  if (split && sidePage) {
    const items = [...root.querySelectorAll('.wk-split-item')];
    const hit = items.find((a) => {
      const pageName = safeDecode((a.getAttribute('href') || '').slice('#wiki/page/'.length));
      return pageName === title || (a.getAttribute('title') || '').split(' · ')[0] === title;
    });
    if (hit) {
      const same = hit.classList.contains('is-active');
      items.forEach((a) => a.classList.toggle('is-active', a === hit));
      if (!same) {
        updateBreadcrumb(root, sidePage === '友邻图鉴'
          ? [{ label: '布谷图鉴', href: '#wiki' }, { label: '友邻图鉴', href: '#wiki/page/' + encodeURIComponent('友邻图鉴') }, { label: title }]
          : [{ label: '布谷图鉴', href: '#wiki' }, { label: sidePage, href: `#wiki/page/${encodeURIComponent(sidePage)}` }, { label: title }]);
        await swapSplitDetail(root, title, seq, { page: sidePage, animate: true, actions: articleActions(title) });
      }
      return;
    }
    // 家具双栏切换分类下拉：仅当目标确实是家具条目或家具分类本身时才走此分支，
    // 否则顶部切换到「友邻图鉴 / 植物」等其他分类会被误当成家具条目导致左栏不切换
    const furnCache = readCodexCache('家具');
    const isFurnItem = Boolean(furnCache?.names?.includes(title));
    if (sidePage === '家具' && splitFurnCat && (title === '家具' || isFurnItem)) {
      const sideEl = root.querySelector('.wk-split-side');
      const wrap = document.createElement('div');
      wrap.innerHTML = buildSplitSide('家具', title, splitFurnCat);
      if (wrap.firstElementChild && sideEl) sideEl.replaceWith(wrap.firstElementChild);
      updateBreadcrumb(root, [
        { label: '布谷图鉴', href: '#wiki' },
        { label: '家具', href: '#wiki/page/' + encodeURIComponent('家具') },
        { label: title },
      ]);
      await swapSplitDetail(root, title, seq, { page: '家具', animate: true, actions: articleActions(title) });
      return;
    }
  }

  // 顶部快速切换条点击图鉴分类：双栏内保持双栏界面（左栏该分类条目 + 右栏首个条目详情）；
  // 从门户/目录页（总图鉴）进入时保持总图鉴形态，加载该分类的完整目录页
  const inSplitView = Boolean(split && sidePage);
  const isTab = Boolean(root.querySelector(`.wk-gb-item[href="#wiki/page/${encodeURIComponent(title)}"]`));
  if (isTab && inSplitView && (CORE_CODEX_PAGES.has(title) || title === '友邻图鉴')) {
    if (title === '友邻图鉴') {
      splitFurnCat = '';
      // 切换分类：清空上一分类的维度筛选，避免新列表被旧筛选清空
      if (splitDimFilter.page && splitDimFilter.page !== '友邻图鉴') splitDimFilter = { page: '', sel: {} };
      let cache = readFriendCache();
      if (!cache) {
        try {
          const d = await fetchDetailPage('友邻图鉴');
          const es = extractFriendCodex(d.html);
          if (es) cache = saveFriendCache(es);
        } catch { /* ignore */ }
      }
      const first = cache?.entries?.[0];
      if (seq !== mountSeq || activeRoot !== root) return;
      // 友邻目录暂不可用时回退到常规目录页，避免停留在旧分类
      if (!first) { await loadView(root, next); return; }
      const firstPage = first.page || first.name;
      const itemHash = `#wiki/page/${encodeURIComponent(firstPage)}`;
      if (location.hash !== itemHash) {
        try { history.replaceState(null, '', itemHash); } catch { /* ignore */ }
      }
      setGroupBarActive(root, title);
      updateBreadcrumb(root, [
        { label: '布谷图鉴', href: '#wiki' },
        { label: '友邻图鉴', href: '#wiki/page/' + encodeURIComponent('友邻图鉴') },
        { label: first.name },
      ]);
      const sideWrap = document.createElement('div');
      sideWrap.innerHTML = buildFriendSplitSide(first.name);
      const side = sideWrap.firstElementChild;
      const splitEl = root.querySelector('.wk-split');
      if (!splitEl) {
        const detailEl = document.createElement('section');
        detailEl.className = 'wk-split-detail';
        const nextSplit = document.createElement('div');
        nextSplit.className = 'wk-split wk-split-friend';
        nextSplit.append(side, detailEl);
        const host = root.querySelector('#wk-friend-root')?.closest('.wk-article')
          || root.querySelector('#wk-codex-root')?.closest('.wk-article')
          || root.querySelector('.wk-article');
        if (host) host.replaceWith(nextSplit); else root.appendChild(nextSplit);
      } else {
        splitEl.classList.add('wk-split-friend');
        const oldSide = splitEl.querySelector('.wk-split-side');
        if (oldSide) oldSide.replaceWith(side); else splitEl.insertBefore(side, splitEl.firstChild);
      }
      await swapSplitDetail(root, firstPage, seq, { page: '友邻图鉴', animate: true, actions: articleActions(first.name) });
      return;
    }
    let cat = null;
    try { cat = await ensureCodexCache(title); } catch { /* 回退到常规目录页 */ }
    if (seq !== mountSeq || activeRoot !== root) return;
    // 目录数据未就绪时不要留在友邻双栏并误亮新分类，直接加载目标分类页
    if (!cat) { await loadView(root, next); return; }
    setGroupBarActive(root, title);
    if (title === '家具') splitFurnCat = defaultFurnCat(cat);
    else splitFurnCat = '';
    // 切换分类：清空上一分类的维度筛选，避免新列表被旧筛选清空
    if (splitDimFilter.page && splitDimFilter.page !== title) splitDimFilter = { page: '', sel: {} };
    const first = (title === '家具' && splitFurnCat && cat.byCat?.[splitFurnCat]?.[0]) || cat.names[0] || title;
    const firstHash = `#wiki/page/${encodeURIComponent(first)}`;
    if (location.hash !== firstHash) {
      try { history.replaceState(null, '', firstHash); } catch { /* ignore */ }
    }
    updateBreadcrumb(root, [
      { label: '布谷图鉴', href: '#wiki' },
      { label: title, href: `#wiki/page/${encodeURIComponent(title)}` },
      { label: first },
    ]);
    const sideHtml = buildSplitSide(title, first);
    let splitEl = root.querySelector('.wk-split');
    if (!splitEl) {
      splitEl = document.createElement('div');
      splitEl.className = 'wk-split';
      splitEl.innerHTML = `${sideHtml}<section class="wk-split-detail"></section>`;
      const catalogHost = root.querySelector('#wk-codex-root')?.closest('.wk-article')
        || root.querySelector('#wk-codex-root')
        || root.querySelector('.wk-article');
      if (catalogHost) catalogHost.replaceWith(splitEl); else root.appendChild(splitEl);
    } else {
      // 从友邻双栏切回其他图鉴分类：移除友邻专属样式类，重建左栏与右栏
      splitEl.className = 'wk-split';
      splitEl.innerHTML = `${sideHtml}<section class="wk-split-detail"></section>`;
    }
    await swapSplitDetail(root, first, seq, { page: title, animate: true, actions: articleActions(first) });
    return;
  }

  // 其他页面：顶栏与导航不动，仅更新面包屑与内容区
  await loadView(root, next);
}

export function mountWiki(root, route) {
  if (!root) return;
  const currentRoot = root;
  const seq = ++mountSeq;
  const prevRoute = activeRoute;
  const currentRoute = route || { view: 'portal' };
  activeRoot = currentRoot;
  activeRoute = currentRoute;
  bindRootEvents(currentRoot);
  const hasWikiContent = Boolean(currentRoot.querySelector('.wk-topbar')) && currentRoot.dataset.wikiReady === '1';
  const isWikiToWiki = hasWikiContent && prevRoute && (prevRoute.view === 'portal' || prevRoute.view === 'page' || prevRoute.view === 'search' || prevRoute.view === 'site');
  const task = isWikiToWiki
    ? updateWikiInPlace(currentRoot, currentRoute, seq)
    : loadView(currentRoot, currentRoute, { force: false });
  currentRoot.dataset.wikiReady = '1';
  task.catch((err) => {
    if (activeRoot !== currentRoot) return;
    currentRoot.innerHTML = `<div class="wk-error-card" role="alert"><h2>Wiki 页面加载失败</h2><p>${esc(err?.message || '未知错误')}</p>
      <div class="wk-error-actions"><button class="btn btn-primary" type="button" data-wiki-retry>${icon('refresh', 15)}重试</button></div></div>`;
  });
}

// 内页返回第一级：双栏详情 → 该分类完整目录页；再点一次由外层 appGoBack 回到图鉴首页
export function wikiBackToCatalog() {
  const root = activeRoot;
  const sidePage = root?.querySelector('.wk-split-side')?.dataset?.page || '';
  if (!root || !root.isConnected || !sidePage) return false;
  catalogIntent = sidePage;
  const target = `#wiki/page/${encodeURIComponent(sidePage)}`;
  if (location.hash === target) {
    loadView(root, parseWikiRoute(target)).catch(() => {});
  } else {
    location.hash = target;
  }
  return true;
}
window.wikiBackToCatalog = wikiBackToCatalog;
