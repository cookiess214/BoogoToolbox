// BWiki 首页数据层：拉取 wiki.biligame.com 首页渲染 HTML，解析公告资讯与当期活动
// 仅读取公开数据的结构（标题/链接/日期/活动时间戳），全部界面均使用本项目自绘图标与样式
const CACHE_KEY = 'xbgd-bwiki-home-v1';
const TTL = 60 * 60 * 1000;
const API = 'https://wiki.biligame.com/xbgd/api.php?action=parse&page=%E9%A6%96%E9%A1%B5&prop=text&format=json&formatversion=2&origin=*';

function absUrl(href) {
  if (!href) return '';
  try { return new URL(href, 'https://wiki.biligame.com/xbgd/').href; } catch { return ''; }
}

// BWiki 的外链经过 bilibili linkfilter 跳转包装，还原真实地址
function unwrapLink(href) {
  const url = absUrl(href);
  try {
    const u = new URL(url);
    if (u.hostname === 'game.bilibili.com' && u.pathname.startsWith('/linkfilter/')) {
      const target = u.searchParams.get('url');
      if (target) return target;
    }
  } catch { /* ignore */ }
  return url;
}

function isInternal(href) {
  return String(href || '').startsWith('https://wiki.biligame.com/xbgd/');
}

export function parseBwikiHome(htmlText) {
  const doc = new DOMParser().parseFromString(String(htmlText || ''), 'text/html');
  const seen = new Set();
  const news = [];
  for (const row of doc.querySelectorAll('.xbgd-news-row')) {
    const tag = row.querySelector('.xbgd-tag')?.textContent.trim() || '资讯';
    const a = row.querySelector('.xbgd-news-title a');
    const title = a?.textContent.trim() || '';
    const date = row.querySelector('.xbgd-muted')?.textContent.trim() || '';
    const key = `${title}|${date}`;
    if (!title || seen.has(key)) continue;
    seen.add(key);
    const href = unwrapLink(a?.getAttribute('href'));
    news.push({ tag, title, date, href, external: !isInternal(href) });
  }
  const evSeen = new Set();
  const events = [];
  for (const el of doc.querySelectorAll('.xbgd-event')) {
    const a = el.querySelector('.xbgd-event-title a');
    const title = a?.textContent.trim() || '';
    if (!title || evSeen.has(title)) continue;
    evSeen.add(title);
    const band = el.querySelector('.xbgd-event-band');
    const img = band?.querySelector('img');
    const end = Number(el.dataset.end) * 1000 || 0;
    events.push({
      title,
      href: unwrapLink(a?.getAttribute('href')),
      banner: img ? absUrl(img.getAttribute('src')) : '',
      color: (band?.style?.background || '').trim(),
      badge: el.querySelector('.xbgd-badge')?.textContent.trim() || '',
      dates: el.querySelector('.xbgd-event-body .xbgd-muted')?.textContent.trim() || '',
      end,
    });
  }
  const announce = news.filter((n) => n.tag === '公告');
  const video = news.filter((n) => n.tag === '视频');
  return { news, announce, video, events, fetchedAt: Date.now() };
}

export async function loadBwikiHome({ force = false } = {}) {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (!force && cached?.data && Date.now() - cached.ts < TTL && Array.isArray(cached.data.news)) return cached.data;
  } catch { /* ignore */ }
  const res = await fetch(API, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`BWiki 响应异常 ${res.status}`);
  const payload = await res.json();
  const data = parseBwikiHome(payload?.parse?.text || '');
  if (!data.news.length && !data.events.length) throw new Error('BWiki 首页结构解析为空');
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch { /* ignore */ }
  return data;
}
