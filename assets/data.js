// 格连商店数据源与全站搜索索引
import { esc, safeUrl } from './store.js';

const BASE = 'https://xbgd.sanha2333.cn';
const SNAPSHOT_URL = './data/shop-snapshot.json';
let cached = null;

function normalizeShopPayload(raw, fallbackSource) {
  if (!raw || typeof raw !== 'object') throw new Error('数据源格式不正确');
  const shop = raw.shop || raw;
  const list = Array.isArray(shop.items) ? shop.items : [];
  const extraItems = Array.isArray(shop.extraItems) ? shop.extraItems.map((e) => ({
    itemName: String(e.itemName || e.item_name || e[0] || ''),
    starCode: String(e.starCode || e.star_code || e[1] || ''),
  })) : [];
  // 星空码兜底表：导出索引 / 热词复制榜中的 物品名 -> 星空码
  const codeByItem = new Map();
  for (const e of extraItems) if (e.itemName && e.starCode) codeByItem.set(e.itemName, e.starCode);
  for (const c of shop.hot?.copied || []) if (c.itemName && c.starCode && !codeByItem.has(c.itemName)) codeByItem.set(c.itemName, c.starCode);

  const items = list.map((it, idx) => ({
    id: String(it.id || `custom_${idx}`),
    itemName: String(it.itemName || it.item_name || it.name || ''),
    starCode: String(it.starCode || it.star_code || codeByItem.get(String(it.itemName || it.item_name || it.name || '')) || ''),
    authorName: String(it.authorName || it.author_name || '匿名'),
    itemCount: Number(it.itemCount ?? it.item_count ?? 0) || 0,
    price: it.price ?? null,
    catalogPrice: it.catalogPrice ?? it.catalog_price ?? null,
    category: String(it.category || it.catalog_category || '未分类'),
    subcategory: String(it.subcategory || it.catalog_subcategory || ''),
    itemType: String(it.itemType || it.catalog_item_type || ''),
    quality: String(it.quality || it.catalog_quality || ''),
    styles: Array.isArray(it.styles) ? it.styles : [],
    iconUrl: safeUrl(it.iconUrl || it.catalog_icon_url) || (it.catalog_icon_url ? `${BASE}${it.catalog_icon_url}` : ''),
    notes: String(it.notes || ''),
    createdAt: String(it.createdAt || it.created_at || ''),
  }));
  return {
    sourceName: String(raw.sourceName || '自定义数据源'),
    source: String(raw.source || fallbackSource),
    fetchedAt: String(raw.fetchedAt || raw.updatedAt || ''),
    notice: String(raw.notice || ''),
    items,
    extraItems,
    siteTotal: Number(shop.pagination?.total) || items.length + extraItems.length,
    facets: shop.facets || { total: items.length, categories: [], subcategories: [], qualities: [] },
    hot: shop.hot || { searched: [], copied: [] },
    rankings: Array.isArray(raw.rankings) ? raw.rankings : [],
    announcements: Array.isArray(raw.announcements) ? raw.announcements : [],
    isCustom: true,
    error: '',
  };
}

export async function loadShopData(config, { force = false } = {}) {
  if (!force && cached && cached.key === `${config.shopSource.mode}|${config.shopSource.url}`) {
    return cached.data;
  }
  let data;
  const customUrl = config.shopSource.mode === 'custom' ? safeUrl(config.shopSource.url) : '';
  try {
    const res = await fetch(customUrl || SNAPSHOT_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = normalizeShopPayload(await res.json(), config.shopSource.mode === 'custom' ? customUrl : `${BASE}/trade/shop`);
    if (!customUrl) data.isCustom = false;
  } catch (err) {
    if (customUrl) {
      try {
        const res = await fetch(SNAPSHOT_URL, { cache: 'no-store' });
        data = normalizeShopPayload(await res.json(), `${BASE}/trade/shop`);
        data.isCustom = false;
        data.error = `自定义数据源读取失败（${err.message}），已回退到内置快照`;
      } catch {
        data = normalizeShopPayload({ shop: { items: [] } }, customUrl);
        data.error = `自定义数据源读取失败（${err.message}）`;
      }
    } else {
      data = normalizeShopPayload({ shop: { items: [] } }, `${BASE}/trade/shop`);
      data.error = `快照加载失败（${err.message}）`;
    }
  }
  cached = { key: `${config.shopSource.mode}|${config.shopSource.url}`, data };
  return data;
}

export function buildSearchIndex(config, shop) {
  const index = [];
  const sections = config.sections || {};
  const sectionVisible = (id) => sections[id]?.visible !== false;

  if (sectionVisible('guides')) {
    for (const g of config.guides || []) {
      index.push({
        kind: 'guide',
        label: '攻略',
        title: g.title || '',
        subtitle: g.summary || '',
        body: String(g.body || ''),
        tags: (g.tags || []).join(' '),
        href: `#guide/${encodeURIComponent(g.id || '')}`,
        section: 'guides',
      });
    }
  }
  if (sectionVisible('links')) {
    for (const l of config.links || []) {
      index.push({
        kind: 'link',
        label: '外部站点',
        title: l.title || '',
        subtitle: l.description || '',
        body: `${l.category || ''} ${l.url || ''}`,
        tags: l.category || '',
        href: '#links',
        external: safeUrl(l.url),
        section: 'links',
      });
    }
  }
  if (sectionVisible('gallery')) {
    for (const im of config.images || []) {
      index.push({
        kind: 'image',
        label: '图片',
        title: im.title || '',
        subtitle: im.caption || '',
        body: '',
        tags: (im.tags || []).join(' '),
        href: '#gallery',
        section: 'gallery',
      });
    }
  }
  if (sectionVisible('shop') && shop) {
    for (const it of shop.items || []) {
      index.push({
        kind: 'item',
        label: '格连商店',
        title: it.itemName || '',
        subtitle: `${it.authorName || '匿名'} · ${it.starCode || '暂无星空码'}`,
        body: `${it.category} ${it.subcategory} ${it.itemType} ${it.quality} ${(it.styles || []).join(' ')}`,
        tags: it.starCode || '',
        href: `#shop?q=${encodeURIComponent(it.itemName || '')}`,
        section: 'shop',
      });
    }
    for (const e of shop.extraItems || []) {
      if (!e.itemName) continue;
      index.push({
        kind: 'item',
        label: '星空码索引',
        title: e.itemName,
        subtitle: `星空码 ${e.starCode || '暂无'}`,
        body: '',
        tags: e.starCode || '',
        href: `#shop?q=${encodeURIComponent(e.itemName)}`,
        section: 'shop',
      });
    }
    for (const c of shop.hot?.copied || []) {
      if (!c.itemName || !c.starCode) continue;
      index.push({
        kind: 'item',
        label: '热门星空码',
        title: c.itemName,
        subtitle: `星空码 ${c.starCode}`,
        body: '',
        tags: c.starCode,
        href: `#shop?q=${encodeURIComponent(c.starCode)}`,
        section: 'shop',
      });
    }
  }
  if (sectionVisible('notices') && shop) {
    for (const a of shop.announcements || []) {
      index.push({
        kind: 'notice',
        label: '公告',
        title: a.title || '',
        subtitle: a.summary || '',
        body: '',
        tags: '',
        href: '#notices',
        section: 'notices',
      });
    }
  }
  return index;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function searchIndex(index, rawQuery, limit = 24) {
  const q = String(rawQuery || '').trim();
  if (!q) return [];
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const phrase = q.toLowerCase();
  const scored = [];
  for (const entry of index) {
    const title = entry.title.toLowerCase();
    const subtitle = entry.subtitle.toLowerCase();
    const tags = entry.tags.toLowerCase();
    const body = entry.body.toLowerCase();
    const all = `${title} ${subtitle} ${tags} ${body}`;
    if (!tokens.every((t) => all.includes(t))) continue;
    let score = 0;
    for (const t of tokens) {
      if (title.includes(t)) score += 6;
      if (tags.includes(t)) score += 4;
      if (subtitle.includes(t)) score += 3;
      if (body.includes(t)) score += 1;
    }
    if (title.includes(phrase)) score += 8;
    if (entry.kind === 'guide') score += 2;
    scored.push({ ...entry, score });
  }
  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'zh-CN'));
  return scored.slice(0, limit);
}

const LIVE_CACHE = new Map();

// 电脑端 Electron 通过主进程直连源站公开搜索接口，补充快照之外的条目（网页端无 CORS 时自动跳过）
export async function searchShopLive(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return [];
  const bridge = window.desktopBridge;
  if (!bridge || typeof bridge.liveShopSearch !== 'function') return [];
  const key = q.toLowerCase();
  const hit = LIVE_CACHE.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.results;
  try {
    const res = await bridge.liveShopSearch(q);
    const results = (res?.items || []).map((it) => ({
      kind: 'item',
      label: '在线检索',
      live: true,
      title: it.itemName || '',
      subtitle: `${it.authorName || '匿名'} · ${it.starCode || '暂无星空码'}`,
      body: `${it.category || ''} ${it.subcategory || ''}`,
      tags: it.starCode || '',
      href: `#shop?q=${encodeURIComponent(it.starCode || it.itemName || '')}`,
      section: 'shop',
    }));
    if (LIVE_CACHE.size > 100) LIVE_CACHE.delete(LIVE_CACHE.keys().next().value);
    LIVE_CACHE.set(key, { at: Date.now(), results });
    return results;
  } catch (err) {
    console.warn('[data] 在线检索失败', err);
    return [];
  }
}

export function highlight(text, rawQuery) {
  const tokens = String(rawQuery || '').trim().split(/\s+/).filter(Boolean).map(escapeRe);
  if (!tokens.length) return esc(text);
  const re = new RegExp(`(${tokens.join('|')})`, 'gi');
  return String(text ?? '')
    .split(re)
    .map((part, i) => (i % 2 === 1 ? `<mark>${esc(part)}</mark>` : esc(part)))
    .join('');
}
