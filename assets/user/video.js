// 视频区：检索星布谷地相关 B 站视频（公开元数据），点击后用 B 站官方授权嵌入播放器在软件内播放。
// 合规约定：不下载、不存储、不分发任何视频内容；仅收录星布谷地相关内容；保留原作者与原视频链接。
import { icon } from '../icons.js';
import { esc } from '../store.js';

const DEFAULT_Q = '全部';
const TAGS = ['全部', '攻略', '玩法', '兑换码', '剧情', '建筑', '同人', '直播回放', '官方'];
// 与 B 站搜索筛选一致的排序/日期/时长选项
const SORT_OPTS = [['综合排序', 'totalrank'], ['最多播放', 'click'], ['最新发布', 'pubdate'], ['最多弹幕', 'danmaku'], ['最多收藏', 'stow']];
const RANGE_OPTS = [['全部日期', '0'], ['最近一天', 'day'], ['最近一周', 'week'], ['最近半年', 'half']];
const DUR_OPTS = [['全部时长', '0'], ['10分钟以下', '1'], ['10-30分钟', '2'], ['30-60分钟', '3'], ['60分钟以上', '4']];
// 「全部」聚合多路关键词（每路按页追加加载），尽量收录全部星布谷地相关视频
const AGG_QUERIES = ['', '攻略', '直播', '同人', '玩法', '兑换码', '剧情', '建筑', '音乐', 'PV', '活动', '更新'];
const BILI_OFFICIAL_MID = '3546622923377024'; // 星布谷地官方 B 站账号（企业认证）
const BILI_OFFICIAL_NAME = '星布谷地'; // 官方账号昵称（企业认证）；空间接口被风控时按作者精确过滤兜底
// 合规过滤：标题或简介必须命中星布谷地相关词，其余内容一律不收录
const RELEVANT_RE = /星布谷地|布谷|xbgd/i;
const VIDEO_CACHE_TTL = 10 * 60 * 1000;

const vs = {
  q: DEFAULT_Q, items: [], loading: false, err: '', seq: 0, playing: '', cache: new Map(),
  filters: { order: 'totalrank', range: '0', dur: '0' }, filtersOpen: false,
  page: 1, hasMore: false, moreLoading: false,
  up: null, playFromUp: null,
};

function fmtPlay(n) {
  const v = Number(n) || 0;
  if (v >= 100000000) return (v / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (v >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(v);
}
function fmtDate(ts) {
  if (!ts) return '';
  try { return new Date(ts * 1000).toLocaleDateString('zh-CN'); } catch { return ''; }
}
function stripTags(s) { return String(s || '').replace(/<[^>]+>/g, ''); }

// ---------------- B 站检索数据层 ----------------
// 桌面端：主进程 IPC（node crypto 签名）；安卓端：原生端点 /api/bili/search（Java 签名+Cookie）。
// 签名与 Cookie 全部收敛在可信层，渲染层不做任何加密计算。
function isAndroidHost() {
  return Boolean(window.XbgdAndroid) || location.host.endsWith('appassets.androidplatform.net');
}

async function nativeBiliSearch(q, page, f) {
  const p = new URLSearchParams({ q, page: String(page) });
  if (f?.order && f.order !== 'totalrank') p.set('order', f.order);
  if (f?.dur && f.dur !== '0') p.set('duration', f.dur);
  if (Number(f?.pubtimeBegin) > 0) p.set('pubtime_begin_s', String(Math.floor(f.pubtimeBegin)));
  if (Number(f?.pubtimeEnd) > 0) p.set('pubtime_end_s', String(Math.floor(f.pubtimeEnd)));
  const url = '/api/bili/search?' + p.toString();
  const r = await fetch(url, { credentials: 'omit' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (j.code !== 0) throw new Error(j.message || ('code ' + j.code));
  return j.data;
}

async function directBiliSearch(q, page, f) {
  const p = new URLSearchParams({ keyword: q, page: String(page), search_type: 'video' });
  if (f?.order && f.order !== 'totalrank') p.set('order', f.order);
  if (f?.dur && f.dur !== '0') p.set('duration', f.dur);
  if (Number(f?.pubtimeBegin) > 0) p.set('pubtime_begin_s', String(Math.floor(f.pubtimeBegin)));
  if (Number(f?.pubtimeEnd) > 0) p.set('pubtime_end_s', String(Math.floor(f.pubtimeEnd)));
  const url = 'https://api.bilibili.com/x/web-interface/search/type?' + p.toString();
  const r = await fetch(url, { credentials: 'omit' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (j.code !== 0) throw new Error(j.message || ('code ' + j.code));
  return j.data;
}

function rangeTimestamps(range) {
  const now = Math.floor(Date.now() / 1000);
  if (range === 'day') return { begin: now - 86400, end: 0 };
  if (range === 'week') return { begin: now - 604800, end: 0 };
  if (range === 'half') return { begin: now - 15552000, end: 0 };
  return { begin: 0, end: 0 };
}

async function searchVideos(q, page = 1) {
  const f = vs.filters || {};
  const { begin, end } = rangeTimestamps(f.range);
  const key = `${q}|${page}|${f.order || ''}|${f.dur || ''}|${begin}|${end}`;
  const hit = vs.cache.get(key);
  if (hit && Date.now() - hit.at < VIDEO_CACHE_TTL) return hit.data;
  const extra = { order: f.order, duration: f.dur, pubtimeBegin: begin, pubtimeEnd: end };
  let data;
  if (window.desktopBridge?.videoSearch) {
    // 桌面主进程已按 items 结构返回（含星布谷地过滤），统一归一成 { result } 供下方处理
    const d = await window.desktopBridge.videoSearch(q, page, extra);
    data = { result: Array.isArray(d?.items) ? d.items : [] };
  } else if (isAndroidHost()) data = await nativeBiliSearch(q, page, extra);
  else data = await directBiliSearch(q, page, extra);
  const raw = Array.isArray(data?.result) ? data.result : [];
  // 合规过滤：仅保留标题/简介与星布谷地明确相关的结果（桥接 items 的简介字段为 desc）
  const items = raw
    .filter((v) => RELEVANT_RE.test(stripTags(v.title)) || RELEVANT_RE.test(v.description || v.desc || '') || RELEVANT_RE.test(String(v.tag || '')))
    .slice(0, 30)
    .map((v) => ({
      bvid: v.bvid || '',
      mid: String(v.mid || ''),
      title: stripTags(v.title),
      author: v.author || '',
      play: v.play,
      duration: v.duration || '',
      pic: String(v.pic || '').replace(/^http:/, 'https:'),
      pubdate: v.pubdate,
      // 桥接/主进程映射后的字段是 desc，B 站原生接口（安卓/直连）是 description，两者兼容
      desc: stripTags(v.desc ?? v.description ?? '').slice(0, 500),
    }));
  const out = { items, total: items.length };
  if (vs.cache.size > 160) vs.cache.delete(vs.cache.keys().next().value);
  vs.cache.set(key, { at: Date.now(), data: out });
  return out;
}

// 空间投稿结果映射（官方账号投稿：bvid/title/length/created 等字段与搜索结果略有差异）
function mapSpaceItems(rawList) {
  return (Array.isArray(rawList) ? rawList : []).slice(0, 30).map((v) => ({
    bvid: v.bvid || '',
    mid: String(v.mid || ''),
    title: stripTags(v.title),
    author: v.author || '星布谷地官方',
    play: v.play,
    duration: v.length || v.duration || '',
    pic: String(v.pic || '').replace(/^http:/, 'https:'),
    pubdate: v.created || v.pubdate,
    desc: stripTags(v.desc ?? v.description ?? '').slice(0, 500),
  }));
}

// 空间接口兜底：被风控时，用搜索结果按 UP 主昵称精确过滤（官方账号与任意 UP 通用）
async function upViaSearch(name) {
  const useName = name || BILI_OFFICIAL_NAME;
  const data = await searchVideos(useName, 1);
  return (data.items || []).filter((it) => it.author === useName);
}

// 空间投稿（官方账号与任意 UP 主通用）：mid+name 入参，失败按昵称搜索兜底
async function spaceVideos(mid, name, page = 1) {
  const useMid = mid || BILI_OFFICIAL_MID;
  const useName = name || BILI_OFFICIAL_NAME;
  if (window.desktopBridge?.videoSpace) {
    const d = await window.desktopBridge.videoSpace(page, useMid, useName);
    if (d?.error && !d.items?.length) throw new Error(d.error);
    return { items: d.items || [], total: d.total || 0 };
  }
  if (isAndroidHost()) {
    const url = '/api/bili/space?mid=' + encodeURIComponent(useMid) + '&page=' + encodeURIComponent(page)
      + '&name=' + encodeURIComponent(useName);
    try {
      const r = await fetch(url, { credentials: 'omit' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.code !== 0) throw new Error(j.message || ('code ' + j.code));
      return { items: mapSpaceItems(j.data?.list?.vlist), total: j.data?.list?.vlist?.length || 0 };
    } catch (err) {
      // 原生空间接口被风控：退化为搜索按 UP 主昵称过滤
      const items = await upViaSearch(useName);
      return { items, total: items.length };
    }
  }
  try {
    const url = 'https://api.bilibili.com/x/space/wbi/arc/search?mid=' + encodeURIComponent(useMid)
      + '&order=pubdate&pn=' + encodeURIComponent(page) + '&ps=30&tid=0';
    const j = await biliApiJson(url);
    if (j.code !== 0) throw new Error(j.message || ('code ' + j.code));
    return { items: mapSpaceItems(j.data?.list?.vlist), total: 0 };
  } catch (err) {
    const items = await upViaSearch(useName);
    return { items, total: items.length };
  }
}

// ---------------- 渲染 ----------------
export function renderVideoPage() {
  return `<div class="video-view" id="video-root">
    <div class="wk-loading-shell"><span class="wk-spinner"></span>正在打开视频区…</div>
  </div>`;
}

// ---------------- 视图驻留：切到其他页面不销毁视频区 DOM，回来原样恢复 ----------------
// 离开视频区时把 .video-view 移到 body 下的屏外驻留容器（iframe 不脱离文档 → 不重载、播放进度继续），
// 回到视频区时若路由视图与驻留时一致，直接把节点接回 #main 并还原滚动位置，不重新检索。
let parkedNode = null;   // 屏外驻留的 .video-view 元素
let parkedView = '';     // 驻留时的视图签名：'list' | 'play:<bvid>'
let parkedScroll = 0;    // 离开时 #main 的滚动位置
let parkingHost = null;

function viewSignature() {
  if (vs.playing) return `play:${vs.playing}`;
  if (vs.up) return `up:${vs.up.mid}`;
  return 'list';
}

function ensureParking() {
  if (parkingHost && parkingHost.isConnected) return parkingHost;
  parkingHost = document.createElement('div');
  parkingHost.id = 'video-parking';
  parkingHost.setAttribute('aria-hidden', 'true');
  document.body.appendChild(parkingHost);
  return parkingHost;
}

// 离开视频区前调用：驻留当前视图（在 render() 切到其他分区前触发）
export function parkVideoView() {
  const root = document.getElementById('video-root');
  if (!root || !root.classList.contains('video-view')) return;
  // 已驻留过：不要重复驻留，避免把已还原/清零的滚动位置覆盖进 parkedScroll
  if (parkedNode === root) return;
  parkedNode = root;
  parkedView = viewSignature();
  try { parkedScroll = Math.round(document.getElementById('main')?.scrollTop || 0); } catch { parkedScroll = 0; }
  ensureParking().appendChild(root);
}

function playerUrl(bvid) {
  // B 站官方授权嵌入播放器（player.bilibili.com），非网页内嵌
  return `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&page=1&high_quality=1&danmaku=0&autoplay=1&needKey=0`;
}

// 与 B 站一致的筛选条：排序 / 日期 / 时长（可折叠成单个「筛选」按钮）
function filterBarHtml() {
  const f = vs.filters || {};
  const activeCount = [
    f.order && f.order !== 'totalrank',
    f.range && f.range !== '0',
    f.dur && f.dur !== '0',
  ].filter(Boolean).length;
  const row = (label, cur, attr, opts) => `<div class="video-frow">
    <span class="video-flabel">${label}</span>
    <div class="video-fchips">${opts.map(([t, v]) => `<button type="button" class="video-fchip${cur === v ? ' is-on' : ''}" ${attr}="${esc(v)}">${esc(t)}</button>`).join('')}</div>
  </div>`;
  return `<div class="video-filters${vs.filtersOpen ? ' is-open' : ''}">
    <button type="button" class="video-fbtn${activeCount ? ' is-on' : ''}" data-video-fbtn title="展开/收起筛选">
      ${icon('sliders', 14)}<span>筛选${activeCount ? ` · ${activeCount}` : ''}</span><i class="video-fcaret">${icon('chevDown', 12)}</i>
    </button>
    <div class="video-fpanel">
      ${row('排序', f.order || 'totalrank', 'data-video-forder', SORT_OPTS)}
      ${row('日期', f.range || '0', 'data-video-frange', RANGE_OPTS)}
      ${row('时长', f.dur || '0', 'data-video-fdur', DUR_OPTS)}
    </div>
  </div>`;
}

// 视频卡片：作者带 mid 时可点击，进入该 UP 主的全部投稿视图
function cardHtml(v, i) {
  const mid = String(v.mid || '');
  const author = mid
    ? `<span class="video-author" data-video-up="${esc(mid)}" data-video-upname="${esc(v.author)}" title="查看该 UP 主的全部投稿">${esc(v.author)}</span>`
    : esc(v.author);
  return `
    <a class="video-card" style="--i:${i}" href="#video/play/${encodeURIComponent(v.bvid)}" data-video-bvid="${esc(v.bvid)}" title="${esc(v.title)}">
      <span class="video-cover">${v.pic ? `<img src="${esc(v.pic)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : icon('video', 22)}<b class="video-dur">${esc(v.duration)}</b></span>
      <span class="video-card-body">
        <strong class="video-title">${esc(v.title)}</strong>
        <span class="video-meta">${icon('play', 12)} ${fmtPlay(v.play)}<i>·</i>${author}</span>
      </span>
    </a>`;
}

function moreBtnHtml() {
  if (!vs.hasMore) return '';
  return `<div class="video-more-row"><button class="btn" type="button" data-video-more${vs.moreLoading ? ' disabled' : ''}>${vs.moreLoading ? '加载中…' : '加载更多视频'}</button></div>`;
}

function listHtml() {
  const items = vs.items;
  const cards = items.map((v, i) => cardHtml(v, i)).join('');
  return `
    <div class="video-head">
      <div class="video-search-row">
        <form class="video-search" data-video-search role="search">
          <span class="video-search-ico">${icon('search', 15)}</span>
          <input type="search" name="q" value="${esc(vs.q)}" placeholder="搜索星布谷地相关视频…" aria-label="搜索星布谷地相关视频" autocomplete="off">
          <button class="btn btn-sm" type="submit">${icon('search', 13)}搜索</button>
        </form>
      </div>
      <div class="video-tags">${TAGS.map((t) => `<button type="button" class="video-tag${t === vs.q ? ' is-on' : ''}" data-video-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      ${filterBarHtml()}
      <p class="video-note">${icon('shield', 13)}仅收录星布谷地相关内容 · 视频来自哔哩哔哩创作者，版权归作者与 B 站所有，播放使用 B 站官方播放器</p>
    </div>
    ${vs.loading ? '<div class="video-loading"><span class="wk-spinner sm"></span>正在检索星布谷地相关视频…</div>' : ''}
    ${vs.err && !items.length ? `<div class="video-error">${icon('warn', 15)}${esc(vs.err)}</div>` : ''}
    ${!vs.loading && !vs.err && !items.length ? '<div class="video-empty">没有找到与星布谷地相关的视频，换个关键词试试</div>' : ''}
    ${items.length ? `<div class="video-grid">${cards}</div>` : ''}
    ${vs.err && items.length ? `<div class="video-error">${icon('warn', 15)}${esc(vs.err)}</div>` : ''}
    ${moreBtnHtml()}`;
}

// UP 主投稿视图：点击卡片作者后展示该 UP 主发布的全部星布谷地相关视频
function upHtml() {
  const u = vs.up || {};
  const cards = vs.items.map((v, i) => cardHtml(v, i)).join('');
  return `
    <div class="video-head">
      <div class="video-up-bar">
        <button class="btn btn-sm" type="button" data-video-upback>${icon('arrowLeft', 14)}返回视频列表</button>
        <strong class="video-up-name">${icon('users', 14)} UP 主：${esc(u.name || u.mid || '')} 的全部投稿</strong>
      </div>
      <p class="video-note">${icon('shield', 13)}仅收录星布谷地相关内容 · 视频来自哔哩哔哩创作者，版权归作者与 B 站所有，播放使用 B 站官方播放器</p>
    </div>
    ${vs.loading ? '<div class="video-loading"><span class="wk-spinner sm"></span>正在加载该 UP 主的投稿…</div>' : ''}
    ${vs.err && !vs.items.length ? `<div class="video-error">${icon('warn', 15)}${esc(vs.err)}</div>` : ''}
    ${!vs.loading && !vs.err && !vs.items.length ? '<div class="video-empty">暂未找到该 UP 主的星布谷地相关投稿</div>' : ''}
    ${vs.items.length ? `<div class="video-grid">${cards}</div>` : ''}
    ${vs.err && vs.items.length ? `<div class="video-error">${icon('warn', 15)}${esc(vs.err)}</div>` : ''}
    ${moreBtnHtml()}`;
}

function playerHtml(v) {
  const hasDesc = !!v.desc;
  return `
    <div class="video-player-head">
      <button class="btn btn-sm" type="button" data-video-back>${icon('arrowLeft', 14)}返回列表</button>
      <span class="video-crumb">星谷视频</span>
      ${hasDesc ? `<button class="btn btn-sm video-desc-btn" type="button" data-video-desc-open title="查看视频简介">${icon('book', 14)}简介</button>` : ''}
      <button class="btn btn-sm" type="button" data-video-fs title="全屏播放${isAndroidHost() ? '（自动横屏）' : ''}">${icon('expandDiag', 14)}全屏</button>
    </div>
    <div class="video-player-wrap" data-video-wrap><iframe src="${esc(playerUrl(v.bvid))}" allowfullscreen allow="fullscreen; autoplay; encrypted-media" scrolling="no" frameborder="0" referrerpolicy="no-referrer" title="${esc(v.title)}"></iframe>${hasDesc ? `<button class="video-desc-fab" type="button" data-video-desc-open title="查看视频简介">${icon('book', 14)}简介</button>` : ''}<button class="video-fs-exit" type="button" data-video-fs-exit title="退出全屏" aria-label="退出全屏">${icon('minimize', 16)}</button></div>
    <div class="video-info">
      <strong class="video-info-title">${esc(v.title)}</strong>
      <div class="video-info-meta">
        <span>${icon('users', 13)} UP 主：${String(v.mid || '')
          ? `<span class="video-author" data-video-up="${esc(v.mid)}" data-video-upname="${esc(v.author)}" title="查看该 UP 主的全部投稿">${esc(v.author)}</span>`
          : esc(v.author)}</span>
        <span>${icon('play', 13)} ${fmtPlay(v.play)} 播放</span>
        ${v.pubdate ? `<span>${icon('bell', 13)} ${fmtDate(v.pubdate)} 发布</span>` : ''}
        <a class="video-origin" href="https://www.bilibili.com/video/${encodeURIComponent(v.bvid)}" target="_blank" rel="noopener noreferrer">${icon('external', 13)}在 B 站打开</a>
      </div>
      ${hasDesc ? `<div class="video-desc-wrap">
        <div class="video-desc-head"><strong>${icon('book', 13)} 视频简介</strong><button class="btn btn-sm" type="button" data-video-copy title="复制简介文本">${icon('copy', 13)}复制简介</button></div>
        <p class="video-desc" data-video-desc>${esc(v.desc)}</p>
      </div>` : ''}
      <p class="video-note">${icon('shield', 13)}视频来自哔哩哔哩创作者，版权归作者与 B 站所有；使用 B 站官方播放器播放，本软件不存储任何视频内容</p>
    </div>
    ${hasDesc ? `<div class="video-desc-sheet" data-video-desc-sheet hidden>
      <div class="video-desc-sheet-panel" role="dialog" aria-label="视频简介">
        <div class="video-desc-sheet-head">
          <strong>${icon('book', 14)} 视频简介</strong>
          <button class="video-desc-sheet-close" type="button" data-video-desc-close aria-label="关闭简介">${icon('close', 16)}</button>
        </div>
        <p class="video-desc" data-video-desc>${esc(v.desc)}</p>
        <div class="video-desc-sheet-foot">
          <button class="btn btn-sm" type="button" data-video-copy title="复制简介文本">${icon('copy', 13)}复制简介</button>
        </div>
      </div>
    </div>` : ''}`;
}

// 手机端播放器适配：安卓 WebView 内切桌面 UA，让 B 站官方播放器呈现电脑端界面（可拖动进度条）
let androidDesktopUa = false;
function syncPlayerUa(wantDesktop) {
  if (!isAndroidHost() || !window.XbgdAndroid?.setDesktopUa) return 'skip';
  if (androidDesktopUa === wantDesktop) return 'set';
  androidDesktopUa = wantDesktop;
  try { window.XbgdAndroid.setDesktopUa(wantDesktop); } catch { /* ignore */ }
  return 'changed';
}

// ---------------- 软件内全屏：安卓强制横屏全屏 / 电脑手机模式横向视频窗口 ----------------
let jsVideoFs = false;
function enterVideoFullscreen() {
  const wrap = document.querySelector('[data-video-wrap]');
  if (!wrap) return;
  // 安卓端：原生切横向（sensor landscape）+ CSS 全屏覆盖层，返回键可退出
  if (isAndroidHost() && window.XbgdAndroid?.forceLandscape) {
    jsVideoFs = true;
    window.__videoFsActive = true;
    try { window.XbgdAndroid.forceLandscape(); } catch { /* ignore */ }
    wrap.classList.add('is-forced-fs');
    return;
  }
  // 桌面端：优先元素全屏（Electron/浏览器支持），失败退化为 CSS 覆盖层
  const el = wrap.querySelector('iframe') || wrap;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) {
    try { req.call(el); return; } catch { /* fallthrough */ }
  }
  jsVideoFs = true;
  window.__videoFsActive = true;
  wrap.classList.add('is-forced-fs');
}

function exitVideoFullscreen() {
  jsVideoFs = false;
  window.__videoFsActive = false;
  document.querySelector('[data-video-wrap]')?.classList.remove('is-forced-fs');
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try { exit?.call(document); } catch { /* ignore */ }
  }
  if (isAndroidHost() && window.XbgdAndroid?.restoreOrientation) {
    try { window.XbgdAndroid.restoreOrientation(); } catch { /* ignore */ }
  }
}
window.exitVideoFullscreen = exitVideoFullscreen;

// 复制文本：优先 Clipboard API，退化 execCommand（安卓 WebView / 旧内核）
async function copyVideoText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fallthrough */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

function paint() {
  const root = document.getElementById('video-root');
  if (!root) return;
  const v = vs.playing ? vs.items.find((it) => it.bvid === vs.playing) : null;
  // 进播放页先切桌面 UA，生效后再渲染 iframe，保证播放器以电脑端界面加载
  if (v && syncPlayerUa(true) === 'changed') {
    setTimeout(() => { if (vs.playing) paint(); }, 300);
    return;
  }
  if (!v && !vs.playing && syncPlayerUa(false) === 'changed') {
    setTimeout(() => { if (!vs.playing) paint(); }, 120);
    return;
  }
  if (vs.playing && !v && !vs.loading) {
    // 直接打开播放链接时列表未加载：先拉列表找对应条目
    if (!vs.pendingPlayer) {
      vs.pendingPlayer = true;
      loadList().finally(() => {
        vs.pendingPlayer = false;
        paint();
      });
      root.innerHTML = '<div class="wk-loading-shell"><span class="wk-spinner"></span>正在准备播放…</div>';
      return;
    }
  }
  root.innerHTML = vs.playing && v
    ? playerHtml(v)
    : (vs.up ? upHtml() : listHtml());
}

let loadSeq = 0;
// 列表加载：append=false 全新检索（第 1 页 / 聚合前 2 页）；append=true 「加载更多」按下一页追加
async function loadList({ append = false } = {}) {
  const seq = ++loadSeq;
  const page = append ? (vs.page || 1) + 1 : 1;
  if (append) { vs.moreLoading = true; paint(); }
  else { vs.loading = true; vs.err = ''; vs.up = null; vs.playing = ''; vs.playFromUp = false; paint(); }
  // append 模式以现有条目初始化去重集合，避免翻页重叠
  const seen = new Set(append ? vs.items.map((it) => it.bvid) : []);
  const pushFresh = (list) => {
    const out = [];
    for (const it of list || []) {
      if (!it.bvid || seen.has(it.bvid)) continue;
      seen.add(it.bvid);
      out.push(it);
    }
    return out;
  };
  try {
    let fresh = [];
    if (vs.q === '官方') {
      // 官方分类：官方账号投稿（空间接口 → 搜索按官方昵称过滤兜底），支持翻页
      fresh = pushFresh((await spaceVideos(BILI_OFFICIAL_MID, BILI_OFFICIAL_NAME, page)).items);
    } else if (vs.q === '全部') {
      // 合规关键词约束：强制限定星布谷地；官方投稿 + 多路关键词检索聚合去重
      // 首次加载每路取前 2 页，「加载更多」按页递增追加全部 12 路（超级扩容）
      const pages = append ? [page] : [1, 2];
      const results = await Promise.allSettled([
        ...(append ? [] : [spaceVideos(BILI_OFFICIAL_MID, BILI_OFFICIAL_NAME, 1)]),
        ...AGG_QUERIES.flatMap((suffix) => pages.map((p) => searchVideos(`星布谷地 ${suffix}`.trim(), p))),
      ]);
      for (const r of results) {
        if (r.status !== 'fulfilled') continue;
        fresh.push(...pushFresh(r.value.items));
        if (fresh.length >= 120) break;
      }
    } else {
      const q = vs.q.trim().includes('星布谷地') ? vs.q.trim() : `星布谷地 ${vs.q.trim()}`.trim();
      fresh = pushFresh((await searchVideos(q, page)).items);
    }
    if (seq !== loadSeq || vs.up) return;
    vs.items = append ? [...vs.items, ...fresh] : fresh;
    vs.page = page;
    vs.hasMore = fresh.length >= 18;
    if (!vs.items.length) vs.err = '';
  } catch (err) {
    if (seq !== loadSeq || vs.up) return;
    if (!append) vs.items = [];
    vs.err = `检索失败：${err.message || '网络错误'}`;
  } finally {
    if (seq === loadSeq && !vs.up) { vs.loading = false; vs.moreLoading = false; paint(); }
  }
}

// UP 主投稿加载：进入 UP 视图或「加载更多」追加
let upSeq = 0;
async function loadUpList({ append = false } = {}) {
  const u = vs.up;
  if (!u) return;
  const seq = ++upSeq;
  const page = append ? (vs.page || 1) + 1 : 1;
  if (append) { vs.moreLoading = true; paint(); }
  else { vs.loading = true; vs.err = ''; paint(); }
  const seen = new Set(append ? vs.items.map((it) => it.bvid) : []);
  try {
    const d = await spaceVideos(u.mid, u.name, page);
    if (seq !== upSeq || vs.up !== u) return;
    const fresh = (d.items || []).filter((it) => it.bvid && !seen.has(it.bvid));
    vs.items = append ? [...vs.items, ...fresh] : fresh;
    vs.page = page;
    vs.hasMore = fresh.length >= 18;
  } catch (err) {
    if (seq !== upSeq || vs.up !== u) return;
    if (!append) vs.items = [];
    vs.err = `加载 UP 主投稿失败：${err.message || '网络错误'}`;
  } finally {
    if (seq === upSeq && vs.up === u) { vs.loading = false; vs.moreLoading = false; paint(); }
  }
}

export function mountVideoPage(main) {
  if (main && !main.dataset.videoBound) {
    main.dataset.videoBound = '1';
    bindVideoEvents(main, { toast: window.__xbgdToast });
  }
  vs.playing = window.__videoRouteBvid || '';
  window.__videoRouteBvid = '';
  const rawUp = window.__videoRouteUp;
  window.__videoRouteUp = null;
  // undefined = 保持当前 UP 视图不变（从 UP 投稿进入播放页时）；null = 普通列表；对象 = 切到该 UP 主
  const pendingUp = rawUp === undefined ? vs.up : rawUp;
  // UP 主路由是否变化（用于判断是否可命中驻留恢复）
  const upChanged = (pendingUp?.mid || '') !== (vs.up?.mid || '');
  // 命中驻留：路由视图与离开时一致 → 原样恢复，不重绘不重检索（保持播放画面与滚动位置）
  if (parkedNode && parkedView === viewSignature() && !upChanged && main) {
    const restored = parkedNode;
    parkedNode = null;
    [...main.children].forEach((c) => { if (c !== restored) c.remove(); });
    main.appendChild(restored);
    // transitionRender 会在渲染后把 main.scrollTop 归零（转场动画），分多次时机恢复到离开时的位置
    const wantScroll = parkedScroll || 0;
    const applyScroll = () => { try { main.scrollTop = wantScroll; } catch { /* ignore */ } };
    if (window.requestAnimationFrame) {
      requestAnimationFrame(() => requestAnimationFrame(applyScroll));
    } else setTimeout(applyScroll, 0);
    setTimeout(applyScroll, 160);
    return;
  }
  // 视图不匹配（播放↔列表↔UP 视图切换或首次进入）：丢弃驻留 DOM，走正常渲染（列表数据仍走 vs 缓存）
  if (parkedNode) { parkedNode.remove(); parkedNode = null; }
  // UP 主路由变化：切换到 UP 投稿视图或退回普通列表
  if (upChanged) {
    vs.up = pendingUp;
    vs.items = []; vs.err = ''; vs.page = 1; vs.hasMore = false; vs.moreLoading = false;
    vs.playing = ''; vs.playFromUp = false;
  }
  if (!main) return;
  let root = main.querySelector('#video-root');
  if (!root) { main.innerHTML = renderVideoPage(); root = main.querySelector('#video-root'); }
  if (!root) return;
  if (vs.playing) { paint(); return; }
  if (vs.up) {
    paint();
    if (upChanged || !vs.items.length) loadUpList();
    return;
  }
  if (!vs.items.length && !vs.loading && !vs.err) { loadList(); return; }
  paint();
}

export function setVideoRoute(bvid) { window.__videoRouteBvid = bvid || ''; }

// UP 主路由：#video/up/<mid>/<name> → UP 投稿视图；传 undefined 表示保持当前 UP 视图不变（播放页往返）
export function setVideoUpRoute(up) {
  if (up === undefined) { window.__videoRouteUp = undefined; return; }
  window.__videoRouteUp = up && up.mid ? { mid: String(up.mid), name: String(up.name || '') } : null;
}

export function bindVideoEvents(root, { toast } = {}) {
  root.addEventListener('submit', (event) => {
    const form = event.target.closest?.('[data-video-search]');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('input[name="q"]');
    vs.q = String(input?.value || '').trim().replace(/^星布谷地\s*/, '') || DEFAULT_Q;
    loadList();
  });
  root.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    // 播放来源标记：在 UP 主投稿视图里点卡片，返回时回到 UP 视图
    if (target.closest('[data-video-bvid]') && vs.up) vs.playFromUp = true;
    // 点击 UP 主：进入该 UP 主的全部投稿视图（阻止卡片链接默认跳转）
    const upEl = target.closest('[data-video-up]');
    if (upEl && upEl.dataset.videoUp) {
      event.preventDefault();
      location.hash = '#video/up/' + encodeURIComponent(upEl.dataset.videoUp)
        + '/' + encodeURIComponent(upEl.dataset.videoUpname || '');
      return;
    }
    const upBack = target.closest('[data-video-upback]');
    if (upBack) { event.preventDefault(); location.hash = '#video'; return; }
    // 加载更多（普通列表 / UP 主投稿通用）
    const moreBtn = target.closest('[data-video-more]');
    if (moreBtn) {
      event.preventDefault();
      if (vs.up) loadUpList({ append: true });
      else loadList({ append: true });
      return;
    }
    const tag = target.closest('[data-video-tag]');
    if (tag) { vs.q = tag.dataset.videoTag || DEFAULT_Q; loadList(); return; }
    // 与 B 站一致的筛选条：折叠按钮 + 排序 / 日期 / 时长
    const fBtn = target.closest('[data-video-fbtn]');
    if (fBtn) { vs.filtersOpen = !vs.filtersOpen; paint(); return; }
    const fo = target.closest('[data-video-forder]');
    if (fo) { vs.filters.order = fo.dataset.videoForder || 'totalrank'; loadList(); return; }
    const fr = target.closest('[data-video-frange]');
    if (fr) { vs.filters.range = fr.dataset.videoFrange || '0'; loadList(); return; }
    const fd = target.closest('[data-video-fdur]');
    if (fd) { vs.filters.dur = fd.dataset.videoFdur || '0'; loadList(); return; }
    // 简介面板：顶栏「简介」按钮 / 全屏视频窗口左上角悬浮「简介」按钮 打开，× 或点遮罩关闭
    const descOpen = target.closest('[data-video-desc-open]');
    if (descOpen) {
      event.preventDefault();
      const sheet = root.querySelector('.video-desc-sheet');
      if (sheet) sheet.hidden = false;
      return;
    }
    const descClose = target.closest('[data-video-desc-close]');
    if (descClose) {
      event.preventDefault();
      const sheet = descClose.closest('.video-desc-sheet');
      if (sheet) sheet.hidden = true;
      return;
    }
    if (target.classList?.contains('video-desc-sheet')) { target.hidden = true; return; }
    // 简介复制：长按选中或点按钮复制（页内简介卡片 / 简介弹出面板通用）
    const copyBtn = target.closest('[data-video-copy]');
    if (copyBtn) {
      event.preventDefault();
      const text = (copyBtn.closest('.video-desc-wrap, .video-desc-sheet')?.querySelector('[data-video-desc]')?.textContent || '').trim();
      if (!text) return;
      const ok = await copyVideoText(text);
      const t = toast || window.__xbgdToast;
      if (ok) t?.(`已复制简介`, 'ok'); else t?.('复制失败，请长按简介文本手动复制');
      return;
    }
    if (target.closest('[data-video-back]')) {
      event.preventDefault();
      // 从 UP 主投稿视图进入的播放页：返回 UP 视图（保留已加载列表）
      if (vs.up && vs.playFromUp) { vs.playing = ''; vs.playFromUp = false; paint(); return; }
      if (window.appGoBack) window.appGoBack();
      else location.hash = '#video';
      return;
    }
    const fsBtn = target.closest('[data-video-fs]');
    if (fsBtn) { event.preventDefault(); enterVideoFullscreen(); return; }
    const fsExit = target.closest('[data-video-fs-exit]');
    if (fsExit) {
      event.preventDefault();
      // 电脑端手机模式：横向视频窗口的关闭按钮直接返回列表
      if (!jsVideoFs && !(document.fullscreenElement || document.webkitFullscreenElement)
        && document.documentElement.dataset.phoneMode === '1' && !isAndroidHost()) {
        location.hash = '#video';
        return;
      }
      exitVideoFullscreen();
      return;
    }
  });
}

// ---------------- 主页视频条：主页上方展示最近星谷视频，未加载完成时等待补绘 ----------------
export function mountHomeVideoStrip(el) {
  if (!el || el.dataset.stripBound) return;
  const mobileHost = () => {
    const h = document.documentElement;
    return h.dataset.client === 'android' || h.dataset.phoneMode === '1';
  };
  if (mobileHost()) { el.innerHTML = ''; return; }
  el.dataset.stripBound = '1';
  const paintStrip = () => {
    if (!el.isConnected || !vs.items.length) return false;
    const items = vs.items.slice(0, 10);
    el.innerHTML = `
      <div class="hvs-head">
        <h2>${icon('video', 16)} 星谷视频</h2>
        <a class="hvs-more" href="#video">更多视频 ›</a>
      </div>
      <div class="hvs-track">${items.map((v, i) => `
        <a class="hvs-card" style="--i:${i}" href="#video/play/${encodeURIComponent(v.bvid)}" title="${esc(v.title)}">
          <span class="hvs-cover">${v.pic ? `<img src="${esc(v.pic)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : icon('video', 20)}<b class="video-dur">${esc(v.duration)}</b></span>
          <strong class="hvs-title">${esc(v.title)}</strong>
          <span class="hvs-meta">${fmtPlay(v.play)} 播放 · ${esc(v.author)}</span>
        </a>`).join('')}</div>`;
    return true;
  };
  // 视频区已在别处加载过：直接补绘；否则拉取一次（轮询等待进行中的检索）
  let tries = 0;
  const waitPaint = () => {
    // 已离开主页（元素脱离文档）：立即终止，避免在后台空转重渲染
    if (!el.isConnected) return;
    // 星谷视频仅保留电脑端：安卓端与手机模式不再拉取/绘制视频条
    if (mobileHost()) { el.innerHTML = ''; return; }
    if (paintStrip()) return;
    if (tries++ > 40 || (vs.err && !vs.loading)) { el.innerHTML = ''; return; }
    // 仅在完全没有数据时主动拉取；已有数据（或正在加载）时只等待 paintStrip 重试
    if (!vs.items.length && !vs.loading && !vs.up) { loadList().finally(waitPaint); return; }
    setTimeout(waitPaint, 300);
  };
  el.innerHTML = '<div class="hvs-skeleton"><span class="wk-spinner sm"></span>正在加载星谷视频…</div>';
  waitPaint();
}
