// 星光小站（xbgd.sanha2333.cn）数据层：菜价 / 寄售 / 求购 / 排行榜 / 社区 / 互助 / 组队 + 发布格连商店商品。
// 站点不支持 CORS（带 Origin 头会返回 500），桌面端走主进程 /api/proxy、安卓端走 WebView 拦截代理、Web 端直连。
// 发布接口与原站一致：客户端自生成 authorClientToken，返回 ownerToken 存本地用于关闭/删除自己的商品。
const BASE = 'https://xbgd.sanha2333.cn';

function proxyPrefix() {
  try {
    if (window.desktopBridge) return '/api/proxy?url=';
    if (window.XbgdAndroid) return 'https://appassets.androidplatform.net/api/proxy?url=';
  } catch { /* ignore */ }
  return '';
}

async function errMessage(res) {
  try {
    const j = await res.json();
    return j?.message || j?.error || '';
  } catch { return ''; }
}

// 状态码友好文案（与原站提示语对齐：发布失败：xxx）
function statusHint(status, apiMsg) {
  if (apiMsg) return apiMsg;
  if (status === 400) return '请求参数有误，请检查星空码与物品名称';
  if (status === 401 || status === 403) return '没有权限执行该操作';
  if (status === 404) return '接口不存在，可能是版本过旧，请更新软件';
  if (status === 429) return '操作过于频繁，请稍后再试';
  if (status >= 500) return '星光小站服务暂时不可用，请稍后再试';
  return `HTTP ${status}`;
}

async function raw(path, { method = 'GET', body } = {}) {
  const url = `${BASE}${path}`;
  const pre = proxyPrefix();
  const init = { cache: 'no-store' };
  if (method === 'POST') {
    init.method = 'POST';
    init.headers = { 'Content-Type': 'application/json' };
    if (body !== undefined) init.body = JSON.stringify(body);
  }
  let res;
  if (pre) res = await fetch(pre + encodeURIComponent(url), init);
  else res = await fetch(url, init);
  if (!res.ok) throw new Error(statusHint(res.status, await errMessage(res)));
  return res.json();
}

function unwrap(json) {
  if (!json || json.success !== true) throw new Error(json?.message || '接口返回异常');
  return json.data;
}

export async function sanhaGet(path) {
  return unwrap(await raw(path));
}

export async function sanhaPost(path, payload) {
  return unwrap(await raw(path, { method: 'POST', body: payload }));
}

// 列表类 GET 带内存级 SWR 缓存（3 分钟），切换子页/重绘不重复请求
const memCache = new Map();
export async function sanhaGetCached(path, ttl = 3 * 60 * 1000) {
  const hit = memCache.get(path);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = sanhaGet(path).catch((err) => { memCache.delete(path); throw err; });
  memCache.set(path, { t: Date.now(), p });
  return p;
}

// ---------------- 发布格连商店商品（与原站交互一致） ----------------
const CLIENT_TOKEN_KEY = 'xbgd-sanha-client-token';

// 客户端匿名标识：本地随机 ≥16 字符并持久化（原站 function K() 同思路）
export function clientToken() {
  let token = null;
  try { token = localStorage.getItem(CLIENT_TOKEN_KEY); } catch { /* ignore */ }
  if (!token) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    token = Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    try { localStorage.setItem(CLIENT_TOKEN_KEY, token); } catch { /* ignore */ }
  }
  return token;
}

const OWNER_KEY = 'xbgd-sanha-owner-tokens';

export function readOwnerTokens() {
  try { return JSON.parse(localStorage.getItem(OWNER_KEY) || '{}'); } catch { return {}; }
}

export function saveOwnerToken(itemId, ownerToken) {
  if (!itemId || !ownerToken) return;
  try {
    localStorage.setItem(OWNER_KEY, JSON.stringify({ ...readOwnerTokens(), [itemId]: ownerToken }));
  } catch { /* ignore */ }
}

// 单件发布：POST /api/shop/shop/items
export async function publishShopItem({ starCode, authorName = '', itemName, itemCount = 1, miyoushePost = '' }) {
  const data = await sanhaPost('/api/shop/shop/items', {
    starCode,
    authorName,
    authorUid: '',
    itemName,
    itemCount,
    miyoushePost,
    authorClientToken: clientToken(),
  });
  if (data?.item?.id && data?.ownerToken) saveOwnerToken(data.item.id, data.ownerToken);
  return data;
}

// 批量发布：POST /api/shop/shop/items/batch
export async function publishShopBatch({ starCode, authorName = '', itemNames = [] }) {
  return sanhaPost('/api/shop/shop/items/batch', {
    starCode,
    authorName,
    authorUid: '',
    itemNames,
    authorClientToken: clientToken(),
  });
}

// ---------------- 星布终端（xbgdtool.com）蓝图 / 地图公开接口 ----------------
// 浏览器访问路径前缀（站点 SPA 内置的 API 前缀，GET 无需登录）
const XBGD_BASE = 'https://xbgdtool.com/9QOGpLQP5SxypD4W';

async function xbgdRaw(path) {
  const url = `${XBGD_BASE}${path}`;
  const pre = proxyPrefix();
  const res = pre
    ? await fetch(pre + encodeURIComponent(url), { cache: 'no-store' })
    : await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json())?.error || ''; } catch { /* ignore */ }
    throw new Error(msg || `星布终端接口返回 ${res.status}`);
  }
  return res.json();
}

const xbgdCache = new Map();
export async function xbgdGetCached(path, ttl = 5 * 60 * 1000) {
  const hit = xbgdCache.get(path);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = xbgdRaw(path).catch((err) => { xbgdCache.delete(path); throw err; });
  xbgdCache.set(path, { t: Date.now(), p });
  return p;
}

// 蓝图封面图（相对路径拼基地址；一切走代理绕过站点 CORS 限制）
export function xbgdImg(path) {
  if (!path) return '';
  const url = /^https?:\/\//.test(path) ? path : `${XBGD_BASE}${path}`;
  const pre = proxyPrefix();
  return pre ? pre + encodeURIComponent(url) : url;
}
