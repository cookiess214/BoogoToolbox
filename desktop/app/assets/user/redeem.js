// 星布谷地福利兑换码数据层：星布终端攻略站（starnook.ccslemon.com/codes）+ BWiki「福利兑换码」
// 每 12 小时同步官方公告 / B 站官方账号 / 官网；页面结构与文案均来自公开 WIKI，仅提取兑换码 / 奖励 / 有效期，界面由本工具箱自绘
const CACHE_KEY = 'xbgd-redeem-codes-v2';
const TTL = 6 * 60 * 60 * 1000;
const STARNOOK_PAGE = 'https://starnook.ccslemon.com/codes?lang=cn';
const BWIKI_API = 'https://wiki.biligame.com/xbgd/api.php?action=parse&page=' + encodeURIComponent('福利兑换码') + '&prop=text&format=json&formatversion=2&origin=*';
export const REDEEM_SOURCE_URL = 'https://starnook.ccslemon.com/codes';
export const REDEEM_SOURCE_URLS = [
  { label: '星布终端兑换码', url: REDEEM_SOURCE_URL },
  { label: 'BWiki 福利兑换码', url: 'https://wiki.biligame.com/xbgd/' + encodeURIComponent('福利兑换码') },
];

function proxyUrl(url) {
  try {
    if (window.desktopBridge) return '/api/proxy?url=' + encodeURIComponent(url);
    if (window.XbgdAndroid) return 'https://appassets.androidplatform.net/api/proxy?url=' + encodeURIComponent(url);
  } catch { /* ignore */ }
  return url;
}

// 离线兜底快照（2027-01-01 同步自 starnook.ccslemon.com/codes · 中国大陆服可用列表）
const FALLBACK_CODES = [
  ['MA65JGBZNEDA', '「露芽」×100', '未公布', '国服'],
  ['ABP43HSNWSGE', '「露芽」×60', '2027-12-31 23:59', '国服'],
  ['XBGDGOGO', '「奇物海哨」×5', '2027-01-05 23:59', '国服'],
  ['XBGD1204CC', '「石英」×1、「石头」×10、「碎钱」×100', '2027-02-24 23:59', '国服'],
  ['MWDX1204', '「小海哨」×1、「露芽」×60', '未公布', '国服'],
  ['HANVT5WDAL86', '「碎钱」×300、「足迹」×200', '未公布', '国服'],
  ['XBGD666', '「碎钱」×50、「碎木」×3', '未公布', '国服'],
  ['XBGDYYDS', '「碎钱」×50、「石头」×3', '未公布', '国服'],
  ['XBGDtapHP', '专属头像', '未公布', '国服'],
  ['XBGDbzYY', '专属头像', '未公布', '国服'],
  ['XBGDhykbFX', '专属头像', '未公布', '国服'],
  ['XBGD4399ICON', '专属头像', '未公布', '国服'],
  ['XBGDwbTT', '专属头像', '未公布', '国服'],
  ['XBGDmysGZ', '专属头像', '未公布', '国服'],
  ['XBGDKLxhs', '专属头像', '未公布', '国服'],
  ['XBGDdyHAO', '专属头像', '未公布', '国服'],
  ['PTPL2027GIFT', '「露芽」×40', '2027-03-31 23:59', '国际服'],
  ['9ANAGW395R5Z', '「露芽」×60', '2027-02-14 23:59', '国际服'],
  ['PTPLCOZYGIFT', '「奇物海哨」×5', '2027-01-05 23:59', '国际服'],
  ['PTPL1204LIFE3', '「石英」×3', '2027-02-24 23:59', '国际服'],
  ['PTPL1204MIRALA', '「碎钱」×100、「碎木」×10', '2027-02-24 23:59', '国际服'],
  ['PTPL1204WINX', '「碎钱」×100、「原木」×10', '2027-02-24 23:59', '国际服'],
  ['PTPL1204SMURFS', '「碎钱」×100、「热木」×10', '2027-02-24 23:59', '国际服'],
  ['EB6BZW2FK4YV', '「小海哨」×1、「露芽」×60', '2027-02-24 23:59', '国际服'],
].map(([code, reward, expiry, server]) => ({ code, reward, expiry, server }));

function normalizeExpiry(text) {
  if (!text) return '未公布';
  const s = String(text).replace(/\s+/g, ' ').trim();
  const m = s.match(/(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return '未公布';
  const date = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  return m[4] ? `${date} ${m[4].padStart(2, '0')}:${m[5]}` : date;
}

function parseExpiry(text) {
  const m = String(text || '').match(/(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return 0;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 23), Number(m[5] || 59), 59, 999).getTime();
}

function serverOf(text) {
  const s = String(text || '');
  if (/国际|海外|global|国际服/i.test(s)) return '国际服';
  if (/中国大陆|国服|中国服|简中/i.test(s)) return '国服';
  return '';
}

// 解析星布终端攻略站预渲染的 <dl><dt>兑换码</dt><dd>...</dd> 列表
export function parseStarnookHtml(htmlText) {
  const doc = new DOMParser().parseFromString(String(htmlText || ''), 'text/html');
  const out = [];
  for (const dl of doc.querySelectorAll('dl')) {
    const fields = {};
    const dts = dl.querySelectorAll(':scope > dt');
    const dds = dl.querySelectorAll(':scope > dd');
    for (let i = 0; i < dts.length; i += 1) {
      const k = (dts[i].textContent || '').replace(/\s+/g, '').trim();
      const v = (dds[i]?.textContent || '').replace(/\s+/g, ' ').trim();
      if (k && v) fields[k] = v;
    }
    const code = fields['兑换码'] || fields['兌換碼'] || '';
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(code)) continue;
    const reward = fields['奖励'] || fields['獎勵'] || '游戏内兑换奖励';
    const expiry = normalizeExpiry(fields['期间'] || fields['期間'] || fields['使用期限'] || '');
    const server = serverOf(fields['服务器'] || fields['伺服器'] || '') || (/^XBGD/i.test(code) ? '国服' : '');
    out.push({ code, reward, expiry, server });
  }
  if (!out.length) throw new Error('starnook codes 结构解析为空');
  return out;
}

function tableRows(table) {
  const out = [];
  if (!table) return out;
  for (const tr of table.querySelectorAll('tr')) {
    const cells = [...tr.querySelectorAll(':scope > th, :scope > td')];
    if (cells.length < 2) continue;
    const code = (cells[0].querySelector('code')?.textContent || cells[0].textContent || '').trim();
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(code)) continue;
    out.push({
      code,
      reward: (cells[1].textContent || '').replace(/\s+/g, ' ').trim(),
      expiry: normalizeExpiry(cells[2]?.textContent || ''),
      server: serverOf(cells.map((c) => c.textContent || '').join(' ')) || (/^XBGD/i.test(code) ? '国服' : ''),
    });
  }
  return out;
}

export function parseRedeemHtml(htmlText) {
  const doc = new DOMParser().parseFromString(String(htmlText || ''), 'text/html');
  let activeTable = null;
  for (const h of doc.querySelectorAll('.mw-headline')) {
    if ((h.textContent || '').trim() !== '国服') continue;
    let node = h.parentElement?.nextElementSibling;
    while (node && !activeTable) {
      if (node.classList?.contains('mw-heading') || node.tagName === 'H2' || node.tagName === 'H3' || node.tagName === 'H4') break;
      if (node.tagName === 'TABLE' && node.classList?.contains('wikitable')) activeTable = node;
      node = node.nextElementSibling;
    }
    break;
  }
  if (!activeTable) activeTable = doc.querySelector('table.wikitable.sortable');
  const codes = tableRows(activeTable);
  if (!codes.length) throw new Error('BWiki 福利兑换码结构解析为空');
  return codes;
}

function mergeCodes(...groups) {
  const map = new Map();
  for (const list of groups) {
    for (const item of list || []) {
      if (!item?.code) continue;
      const key = item.code.toUpperCase();
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { ...item, code: item.code, expiry: item.expiry || '未公布', server: item.server || '' });
      } else {
        // 优先保留服务器标注与更明确的有效期
        map.set(key, {
          ...prev,
          reward: prev.reward && prev.reward !== '游戏内兑换奖励' ? prev.reward : item.reward,
          expiry: prev.expiry !== '未公布' ? prev.expiry : (item.expiry || '未公布'),
          server: prev.server || item.server || '',
        });
      }
    }
  }
  return [...map.values()].sort((a, b) => {
    const rank = (c) => (c.server === '国服' || /^XBGD/i.test(c.code) || /^(MWDX|HANVT)/i.test(c.code) ? 0 : 1);
    return rank(a) - rank(b);
  });
}

function alive(codes) {
  const now = Date.now();
  return codes.filter((c) => !parseExpiry(c.expiry) || parseExpiry(c.expiry) >= now);
}

async function fetchText(url) {
  const res = await fetch(proxyUrl(url), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`响应异常 ${res.status}`);
  return res.text();
}

export async function loadRedeemCodes({ force = false } = {}) {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (!force && cached?.codes?.length && Date.now() - cached.ts < TTL) {
      return { codes: alive(cached.codes), fetchedAt: cached.ts, offline: false };
    }
  } catch { /* ignore */ }
  const sources = [];
  const results = await Promise.allSettled([
    fetchText(STARNOOK_PAGE).then(parseStarnookHtml),
    fetchText(BWIKI_API).then((t) => parseRedeemHtml(JSON.parse(t)?.parse?.text || '')),
  ]);
  if (results[0].status === 'fulfilled') sources.push(results[0].value);
  if (results[1].status === 'fulfilled') sources.push(results[1].value);
  if (sources.length) {
    const codes = alive(mergeCodes(...sources));
    const ts = Date.now();
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts, codes })); } catch { /* ignore */ }
    return { codes, fetchedAt: ts, offline: false, source: results[0].status === 'fulfilled' ? 'starnook+bwiki' : 'bwiki' };
  }
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (cached?.codes?.length) return { codes: alive(cached.codes), fetchedAt: cached.ts, offline: true };
  } catch { /* ignore */ }
  return { codes: alive(FALLBACK_CODES), fetchedAt: 0, offline: true };
}

export async function copyCode(code) {
  const text = String(code || '').trim();
  if (!text) return false;
  try {
    if (window.desktopBridge?.copyText) {
      await window.desktopBridge.copyText(text);
      return true;
    }
  } catch { /* 回退到浏览器剪贴板 */ }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 回退到 execCommand */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}
