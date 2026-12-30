#!/usr/bin/env node
/**
 * 低频采集「星光小站」公开 API，生成静态快照 data/shop-snapshot.json。
 *
 * 覆盖策略（解决旧版仅 48 条、大量物品与星空码缺失的问题）：
 * 1. /shop/shop/items/export 一次返回最多 5000 条「物品名 | 星空码」紧凑索引；
 * 2. /shop/shop/items?limit=100&page=N 串行分页采集详情（含分类、图标、时间），默认 50 页 5000 条；
 * 3. 合并两份数据：为详情条目补全星空码，并把仅在导出索引中出现的物品纳入 extraItems 供全站搜索。
 *
 * 合规边界：
 * - 仅访问 robots.txt 允许的公开 GET 接口，不触碰 /admin、登录态或用户私有数据。
 * - 默认约 56 个串行请求、每请求间隔 300ms，不影响源站运行。
 * - 快照不保留 author_uid 等个人标识字段。
 * - 数据来源：https://xbgd.sanha2333.cn/trade/shop（星光小站，玩家自建，非官方）。
 *
 * 用法：node scripts/fetch-shop.mjs   （可用 SHOP_PAGES 调整详情页数）
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'data/shop-snapshot.json');
const BASE = 'https://xbgd.sanha2333.cn';
const SOURCE_PAGE = `${BASE}/trade/shop`;
const DETAIL_PAGES = Math.min(200, Math.max(1, Number(process.env.SHOP_PAGES) || 50));
const PAGE_SIZE = 100;
const DELAY_MS = 300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(path, retries = 1) {
  const url = `${BASE}${path}`;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json, text/plain', 'User-Agent': 'xbgd-guide-toolbox/2.0 (+GitHub Pages static snapshot)' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt === retries) {
        console.warn(`[fetch-shop] 跳过 ${path}: ${err.message}`);
        return null;
      }
      await sleep(600);
    }
  }
  return null;
}

async function getJson(path, retries = 1) {
  const text = await getText(path, retries);
  if (!text) return null;
  try {
    const json = JSON.parse(text);
    if (!json || json.success !== true) throw new Error('API success !== true');
    return json.data;
  } catch (err) {
    console.warn(`[fetch-shop] 解析失败 ${path}: ${err.message}`);
    return null;
  }
}

function mapItem(raw, codeFallback) {
  return {
    id: raw.id,
    itemName: raw.item_name || '',
    starCode: raw.star_code || codeFallback || '',
    authorName: raw.author_name || '匿名',
    itemCount: Number(raw.item_count) || 0,
    price: raw.price ?? null,
    catalogPrice: raw.catalog_price ?? null,
    category: raw.catalog_category || '未分类',
    subcategory: raw.catalog_subcategory || '',
    itemType: raw.catalog_item_type || '',
    quality: raw.catalog_quality || '',
    styles: (raw.catalog_styles || '').split('|').filter(Boolean),
    iconUrl: raw.catalog_icon_url ? `${BASE}${raw.catalog_icon_url}` : '',
    notes: raw.notes || '',
    createdAt: raw.created_at || '',
  };
}

async function main() {
  let previous = {};
  try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch { previous = {}; }

  // 1. 紧凑星空码索引（单请求 5000 条）
  const exportText = await getText('/api/shop/shop/items/export?format=json');
  const exportPairs = [];
  const nameToCodes = new Map();
  if (exportText) {
    for (const line of exportText.split(/\r?\n/)) {
      const m = line.trim().match(/^(.+?)\s*\|\s*([A-Z0-9]{6,12})$/);
      if (!m) continue;
      const name = m[1].trim();
      const code = m[2].trim();
      exportPairs.push([name, code]);
      if (!nameToCodes.has(name)) nameToCodes.set(name, []);
      if (!nameToCodes.get(name).includes(code)) nameToCodes.get(name).push(code);
    }
    console.log(`[fetch-shop] 导出索引 ${exportPairs.length} 条，星空码 ${new Set(exportPairs.map((p) => p[1])).size} 个`);
  }
  await sleep(DELAY_MS);

  // 2. 详情分页
  const rawPages = [];
  let okPages = 0;
  let pagination = null;
  for (let page = 1; page <= DETAIL_PAGES; page += 1) {
    const data = await getJson(`/api/shop/shop/items?limit=${PAGE_SIZE}&page=${page}`);
    if (!data || !Array.isArray(data.items) || data.items.length === 0) break;
    rawPages.push(...data.items);
    pagination = data.pagination || pagination;
    okPages += 1;
    if (page % 10 === 0 || page === DETAIL_PAGES) console.log(`[fetch-shop] 详情 ${page}/${DETAIL_PAGES} 页，累计 ${rawPages.length} 条`);
    await sleep(DELAY_MS);
  }
  if (okPages === 0 && exportPairs.length === 0) {
    console.error('[fetch-shop] 所有数据源均失败，保留原快照');
    process.exitCode = 1;
    return;
  }

  // 3. 补充元数据（分类 / 热词 / 榜单 / 公告）
  const [facets, hot, rankings, announcements] = await Promise.all([
    getJson('/api/shop/shop/catalog/facets'),
    getJson('/api/shop/shop/items/hot?source=shop&limit=12'),
    getJson('/api/rankings/categories'),
    getJson('/api/announcements?limit=4'),
  ]);

  // 4. 合并详情与星空码索引
  const seenIds = new Set();
  const items = [];
  const covered = new Set();
  for (const raw of rawPages) {
    if (seenIds.has(raw.id)) continue;
    seenIds.add(raw.id);
    const name = raw.item_name || '';
    const code = raw.star_code || (nameToCodes.get(name) || [])[0] || '';
    if (code) covered.add(`${name}||${code}`);
    items.push(mapItem(raw, code));
  }
  // 导出索引中未被详情覆盖的条目，保留名称+星空码供全站搜索
  const extraItems = [];
  const seenExtra = new Set();
  for (const [name, code] of exportPairs) {
    const key = `${name}||${code}`;
    if (covered.has(key) || seenExtra.has(key)) continue;
    seenExtra.add(key);
    extraItems.push({ itemName: name, starCode: code });
  }
  // 热词复制榜中的星空码也补入索引
  for (const c of hot?.copied ?? []) {
    if (!c.itemName || !c.starCode) continue;
    const key = `${c.itemName}||${c.starCode}`;
    if (!covered.has(key) && !seenExtra.has(key)) {
      seenExtra.add(key);
      extraItems.push({ itemName: c.itemName, starCode: c.starCode });
    }
  }

  const snapshot = {
    schemaVersion: 2,
    source: SOURCE_PAGE,
    sourceName: '星光小站 · 格连商店',
    fetchedAt: new Date().toISOString(),
    notice: '玩家公开内容快照，仅用于《星布谷地》相关查询，非游戏官方数据。',
    shop: {
      items,
      extraItems,
      exportPairCount: exportPairs.length,
      pagination,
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
    rankings: (Array.isArray(rankings) ? rankings : []).map((c) => ({
      category: c.item_category,
      count: c.count,
      maxSize: c.max_size,
      totalCaptures: c.total_captures,
    })),
    announcements: (announcements?.items ?? []).slice(0, 4).map((a) => ({
      id: a.id,
      title: a.title,
      summary: String(a.content || '').replace(/\s+/g, ' ').slice(0, 140),
      publishAt: a.publishAt || a.publish_at || '',
      imageUrl: a.imageUrl ? `${BASE}${a.imageUrl}` : '',
    })),
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(snapshot) + '\n', 'utf8');
  const sizeMb = (Buffer.byteLength(JSON.stringify(snapshot)) / 1024 / 1024).toFixed(2);
  console.log(`[fetch-shop] 完成：详情 ${items.length} 条 + 索引补充 ${extraItems.length} 条，站点累计 ${pagination?.total ?? '?'} 条，快照 ${sizeMb} MB -> ${OUT}`);
}

main().catch((err) => {
  console.error('[fetch-shop] 失败:', err);
  process.exitCode = 1;
});
