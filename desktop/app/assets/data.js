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

// ---------------- 星光小站实时数据（stale-while-revalidate） ----------------
const LIVE_BASE = BASE;
const LIVE_CACHE_NAME = 'xbgd-live-shop-v1';
const LIVE_CACHE_URL = 'https://xbgd.live/cache/shop-v1.json';
const LIVE_TTL = 5 * 60 * 1000;

// PC 走本地主进程代理，Android 走 WebView 拦截代理，Web 端直连
function liveProxyPrefix() {
  try {
    if (window.desktopBridge) return '/api/proxy?url=';
    if (window.XbgdAndroid) return 'https://appassets.androidplatform.net/api/proxy?url=';
  } catch { /* ignore */ }
  return '';
}

async function liveText(path) {
  const url = `${LIVE_BASE}${path}`;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    const pre = liveProxyPrefix();
    if (!pre) throw err;
    const res2 = await fetch(pre + encodeURIComponent(url), { cache: 'no-store' });
    if (!res2.ok) throw new Error(`HTTP ${res2.status}`);
    return await res2.text();
  }
}

async function liveJson(path) {
  const text = await liveText(path);
  const json = JSON.parse(text);
  if (!json || json.success !== true) throw new Error('API success !== true');
  return json.data;
}

async function liveStore() {
  try { return window.caches ? await window.caches.open(LIVE_CACHE_NAME) : null; } catch { return null; }
}

/**
 * 实时刷新商店数据：
 * - 星空码全量索引（export，单请求 5000 条）+ 最新详情前几页 + 分类/热词
 * - 与内置快照合并：快照提供全量条目元数据，实时层提供最新星空码与新增在售记录
 * - 结果缓存到 Cache Storage；失败时回退最近缓存；再失败由调用方保持快照不变
 */
export async function refreshLiveShop(config, baseData, { ttl = LIVE_TTL, force = false, pages = 3 } = {}) {
  const store = await liveStore();
  if (!force && store) {
    try {
      const hit = await store.match(LIVE_CACHE_URL);
      if (hit) {
        const payload = await hit.json();
        const data = normalizeShopPayload(payload, `${BASE}/trade/shop`);
        data.live = true;
        const age = Date.now() - new Date(data.fetchedAt || 0).getTime();
        if (age < ttl) return data;
        // 缓存过期：先返回旧数据，同时后台静默刷新
        refreshLiveShop(config, baseData, { force: true, pages }).catch(() => { });
        return data;
      }
    } catch { /* 缓存不可用时直接走网络 */ }
  }

  // 1) 星空码全量索引（文本行：物品名 | 星空码）
  const exportText = await liveText('/api/shop/shop/items/export?format=json');
  const nameToCodes = new Map();
  const exportPairs = [];
  for (const line of String(exportText || '').split(/\r?\n/)) {
    const m = line.trim().match(/^(.+?)\s*\|\s*([A-Z0-9]{6,12})$/);
    if (!m) continue;
    const name = m[1].trim();
    const code = m[2].trim();
    exportPairs.push([name, code]);
    if (!nameToCodes.has(name)) nameToCodes.set(name, []);
    if (!nameToCodes.get(name).includes(code)) nameToCodes.get(name).push(code);
  }
  if (!exportPairs.length) throw new Error('实时索引为空');

  // 2) 最新详情（前 N 页，每页 100 条）
  const rawItems = [];
  for (let p = 1; p <= pages; p += 1) {
    const j = await liveJson(`/api/shop/shop/items?limit=100&page=${p}`);
    const list = j?.items;
    if (!Array.isArray(list) || !list.length) break;
    rawItems.push(...list);
    if (j.pagination && p * 100 >= Number(j.pagination.total || 0)) break;
  }

  // 3) 分类聚合 + 热词（失败不影响主流程）
  const [facets, hot] = await Promise.all([
    liveJson('/api/shop/shop/catalog/facets').catch(() => null),
    liveJson('/api/shop/shop/items/hot?source=shop&limit=12').catch(() => null),
  ]);

  // 4) 组装：实时详情 + 快照未覆盖的星空码索引
  const covered = new Set();
  for (const it of baseData?.items || []) if (it.starCode) covered.add(`${it.itemName}||${it.starCode}`);
  const liveKeys = new Set();
  const liveItems = [];
  for (const r of rawItems) {
    const name = String(r.item_name || '');
    const code = String(r.star_code || (nameToCodes.get(name) || [])[0] || '');
    const key = `${name}||${code}`;
    if (liveKeys.has(key)) continue;
    liveKeys.add(key);
    liveItems.push({
      id: r.id,
      itemName: name,
      starCode: code,
      authorName: r.author_name || '匿名',
      itemCount: Number(r.item_count) || 0,
      price: r.price ?? null,
      catalogPrice: r.catalog_price ?? null,
      category: r.catalog_category || '未分类',
      subcategory: r.catalog_subcategory || '',
      itemType: r.catalog_item_type || '',
      quality: r.catalog_quality || '',
      styles: String(r.catalog_styles || '').split('|').filter(Boolean),
      iconUrl: r.catalog_icon_url ? `${BASE}${r.catalog_icon_url}` : '',
      notes: r.notes || '',
      createdAt: r.created_at || '',
    });
  }
  const extraItems = [];
  const seenExtra = new Set(liveKeys);
  for (const [name, code] of exportPairs) {
    const key = `${name}||${code}`;
    if (seenExtra.has(key) || covered.has(key)) continue;
    seenExtra.add(key);
    extraItems.push({ itemName: name, starCode: code });
  }
  for (const c of hot?.copied ?? []) {
    if (!c.itemName || !c.starCode) continue;
    const key = `${c.itemName}||${c.starCode}`;
    if (!seenExtra.has(key)) { seenExtra.add(key); extraItems.push({ itemName: c.itemName, starCode: c.starCode }); }
  }

  const payload = {
    sourceName: '星光小站 · 实时',
    source: `${BASE}/trade/shop`,
    fetchedAt: new Date().toISOString(),
    notice: '实时数据来自星光小站公开接口（玩家自建，非官方），仅用于查询参考。',
    shop: {
      items: liveItems,
      extraItems,
      pagination: { total: facets?.total ?? exportPairs.length },
      facets: {
        total: facets?.total ?? 0,
        categories: facets?.categories ?? [],
        subcategories: facets?.subcategories ?? [],
        qualities: facets?.qualities ?? [],
      },
      hot: {
        searched: (hot?.searched ?? []).slice(0, 10),
        copied: (hot?.copied ?? []).slice(0, 10),
      },
    },
  };
  if (store) {
    try { await store.put(LIVE_CACHE_URL, new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } })); } catch { /* ignore */ }
  }
  const data = normalizeShopPayload(payload, `${BASE}/trade/shop`);
  data.live = true;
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
        image: safeUrl(g.imageUrl, true) || '',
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
        image: safeUrl(im.url, true) || '',
        href: '#gallery',
        section: 'gallery',
      });
    }
  }
  if (sectionVisible('shop') && shop) {
    // 按物品类型聚合：同名物品只保留一条搜索结果，取出最新星空码展示，其余星空码进入检索匹配词
    const byItem = new Map();
    const addItem = (name, code, author, meta = {}) => {
      const key = String(name || '').trim();
      if (!key) return;
      let rec = byItem.get(key);
      if (!rec) {
        rec = { name: key, codes: new Set(), best: null, icon: '', body: new Set() };
        byItem.set(key, rec);
      }
      if (meta.iconUrl && !rec.icon) rec.icon = meta.iconUrl;
      if (meta.body) rec.body.add(meta.body);
      const c = String(code || '').trim();
      if (c) {
        rec.codes.add(c);
        const cand = { code: c, author: author || '匿名', at: meta.createdAt ? String(meta.createdAt) : '' };
        if (!rec.best) rec.best = cand;
        else if (cand.at && (!rec.best.at || cand.at > rec.best.at)) rec.best = cand;
      }
    };
    for (const it of shop.items || []) {
      addItem(it.itemName, it.starCode, it.authorName, {
        iconUrl: it.iconUrl,
        createdAt: it.createdAt,
        body: `${it.category || ''} ${it.subcategory || ''} ${it.itemType || ''} ${it.quality || ''} ${(it.styles || []).join(' ')}`,
      });
    }
    for (const e of shop.extraItems || []) {
      if (e.itemName) addItem(e.itemName, e.starCode, '', {});
    }
    for (const c of shop.hot?.copied || []) {
      if (c.itemName) addItem(c.itemName, c.starCode, '', {});
    }
    for (const rec of byItem.values()) {
      const best = rec.best || { code: '', author: '匿名' };
      const allCodes = [...rec.codes].join(' ');
      index.push({
        kind: 'item',
        label: '格连商店',
        title: rec.name,
        subtitle: `${best.author || '匿名'} · ${best.code || '暂无星空码'}`,
        body: `${[...rec.body].join(' ')} ${allCodes}`.trim(),
        tags: allCodes,
        image: rec.icon || '',
        href: `#shop?q=${encodeURIComponent(rec.name)}`,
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
