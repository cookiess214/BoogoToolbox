/**
 * 布谷工具箱（BoogoToolbox） · 电脑端 Electron 宿主
 *
 * 关键能力：
 * - 本地 HTTP 服务加载 app/，保证 ES Modules / fetch / localStorage 与浏览器行为一致
 * - 桌面完整窗口（用户端）与 BWiki 图鉴内嵌弹窗
 * - 置顶悬浮窗：frame:false、alwaysOnTop('screen-saver')、可自由拖动与八向缩放、
 *   透明度调节、记住位置尺寸、托盘与全局快捷键 Ctrl+Alt+G 随时呼出
 * - 内置自动更新：electron-updater 对接 GitHub Releases 做版本检测，下载环节为自研
 *   多线程分片下载器（8 并发 Range + 重试 + SHA-512 校验 + 单流回退），安装为静默 NSIS，
 *   可手动或自动安装并重启，
 */
const { app, BrowserWindow, ipcMain, Menu, Tray, globalShortcut, shell, nativeImage, session } = require('electron');
const { autoUpdater } = require('electron-updater');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const nodePath = require('node:path');

// 发布自动化验证：--smoke-test 会使用隔离的临时 userData，加载页面完成自检后退出；正常启动不受影响
const SMOKE_TEST = process.argv.includes('--smoke-test');
const SMOKE_REPORT = (process.argv.find((a) => a.startsWith('--smoke-report=')) || '').slice('--smoke-report='.length);
if (SMOKE_TEST) {
  try { app.setPath('userData', nodePath.join(app.getPath('temp'), `xbgd-smoke-${process.pid}`)); } catch { /* ignore */ }
}
// QA 联调：--qa-port 表示与开发调试实例并行启动（隔离临时 userData，不占用正式单实例锁），保持窗口存活供 CDP 截屏
const QA_PORT = Number((process.argv.find((a) => a.startsWith('--qa-port=')) || '').slice('--qa-port='.length)) || 0;
if (QA_PORT) {
  try { app.setPath('userData', nodePath.join(app.getPath('temp'), `xbgd-qa-${process.pid}`)); } catch { /* ignore */ }
}
// 2.0.0 改名后 userData 目录由「星布谷地工具箱」变为「布谷工具箱」：首次启动迁移旧配置与本地存储
if (!SMOKE_TEST && !QA_PORT) {
  try {
    const newDir = app.getPath('userData');
    const legacyDir = nodePath.join(nodePath.dirname(newDir), '星布谷地工具箱');
    if (legacyDir !== newDir && !fs.existsSync(newDir) && fs.existsSync(legacyDir)) {
      fs.cpSync(legacyDir, newDir, { recursive: true });
    }
  } catch { /* 迁移失败不阻断启动 */ }
}

const APP_DIR = nodePath.join(__dirname, 'app');
const STATE_FILE = nodePath.join(app.getPath('userData'), 'window-state.json');
const UPDATE_PREFS_FILE = nodePath.join(app.getPath('userData'), 'update-prefs.json');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

let serverUrl = '';
let desktopWin = null;
let floatingWin = null;
let searchWin = null;
let wikiPopupWin = null;
let tray = null;
let currentMode = 'desktop';
let topmost = true;
let opacity = 1;
let expandPrefer = 'pinned';
let floatingShortcut = 'Ctrl+Alt+G';
let searchBounds = null;
let saveTimer = null;
let autoInstallAfterDownload = false;
let updateState = { status: 'idle', version: '', latest: '', percent: 0, transferred: 0, total: 0, error: '', notes: '', releaseUrl: '' };
let updateTimer = null;
const LIVE_SEARCH_CACHE = new Map();

function loadUpdatePrefs() {
  try {
    const s = JSON.parse(fs.readFileSync(UPDATE_PREFS_FILE, 'utf8'));
    autoInstallAfterDownload = Boolean(s.autoInstallAfterDownload);
  } catch { autoInstallAfterDownload = false; }
}
function saveUpdatePrefs() {
  try { fs.writeFileSync(UPDATE_PREFS_FILE, JSON.stringify({ autoInstallAfterDownload }, null, 2)); } catch { /* ignore */ }
}
function emitUpdateState(patch) {
  updateState = { ...updateState, ...patch, version: app.getVersion() };
  notifyRenderers('update:state', updateState);
  updateTrayMenu();
}
// GitHub release notes 常为 Markdown/HTML：剥掉标签与锚点、解码常见实体，只留纯文本行，
// 避免弹窗里出现乱码、错乱符号或大段 HTML 标记
function decodeReleaseNotesHtml(text) {
  let t = String(text || '');
  t = t.replace(/<a\s+href="[^"]*"[^>]*>([\s\S]*?)<\/a>/gi, '$1');
  t = t.replace(/<(strong|b|em|i|code|h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi, '$2');
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div|h[1-6])>/gi, '\n').replace(/<li[^>]*>/gi, '· ');
  t = t.replace(/<[^>]+>/g, '');
  const entities = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ',
    '&mdash;': '—', '&ndash;': '–', '&hellip;': '…', '&middot;': '·', '&ldquo;': '“', '&rdquo;': '”', '&lsquo;': '‘', '&rsquo;': '’',
  };
  t = t.replace(/&#(\d+);/g, (m, d) => { const n = Number(d); return n >= 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : ''; });
  t = t.replace(/&#x([0-9a-f]+);/gi, (m, h) => { const n = parseInt(h, 16); return n >= 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : ''; });
  t = t.replace(/&(amp|lt|gt|quot|#39|apos|nbsp|mdash|ndash|hellip|middot|ldquo|rdquo|lsquo|rsquo);/g, (m) => entities[m] || m);
  t = t.replace(/\u00a0/g, ' ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFEFF]/g, '');
  t = t.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return t.trim();
}
function normalizeReleaseNotes(info, fallback = '') {
  let raw = info && info.releaseNotes;
  if (Array.isArray(raw)) raw = raw.map((x) => (typeof x === 'string' ? x : (x && x.note) || '')).filter(Boolean).join('\n\n');
  if (typeof raw !== 'string' || !raw.trim()) raw = fallback || '';
  return decodeReleaseNotesHtml(raw).slice(0, 8000);
}
async function fetchGithubReleaseNotes(version) {
  if (!version) return '';
  try {
    const res = await fetch(`https://api.github.com/repos/cookiess214/BoogoToolbox/releases/tags/v${encodeURIComponent(version)}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BoogoToolbox' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return '';
    const data = await res.json();
    if (typeof data.body !== 'string') return '';
    // 轻量 Markdown 清理：去标题井号、加粗星号与行内代码反引号，保留列表与换行
    return decodeReleaseNotesHtml(
      data.body.replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1'),
    );
  } catch { return ''; }
}
async function checkUpdate() {
  if (!app.isPackaged) {
    emitUpdateState({ status: 'dev', error: '' });
    return { skipped: true, reason: 'dev' };
  }
  if (updateState.status === 'downloading') return { skipped: true, reason: 'downloading' };
  emitUpdateState({ status: 'checking', error: '', notes: '', releaseUrl: '' });
  try {
    return await autoUpdater.checkForUpdates();
  } catch (err) {
    emitUpdateState({ status: 'error', error: String(err?.message || err) });
    return { error: String(err?.message || err) };
  }
}

// ===== 更新包多线程分片下载器 =====
// 仅替换 electron-updater 的下载环节；版本检测与元数据（URL/SHA-512/大小）仍由 electron-updater 提供。
// 对 GitHub 资产 CDN 发起多个 Range 请求并发下载，分片失败自动重试，完成后做 SHA-512 完整性校验。
const DL_CONCURRENCY = 6;        // 并发分片数
const DL_CHUNK_RETRY = 5;        // 单分片最大重试次数
const DL_REDIRECT_LIMIT = 5;     // 跟随重定向上限
const DL_TIMEOUT = 60000;        // 单请求空闲超时
let pendingUpdateFile = null;    // { url, sha512, size, fileName, version, installerPath }

function httpRequest(url, headers = {}, redirectsLeft = DL_REDIRECT_LIMIT) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) { reject(new Error('重定向次数过多')); return; }
        httpRequest(new URL(res.headers.location, url).toString(), headers, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      resolve(res);
    });
    req.on('error', reject);
    req.setTimeout(DL_TIMEOUT, () => req.destroy(new Error('连接超时')));
  });
}

// 探测：文件大小、是否支持 Range 分片（GitHub 资产 CDN 支持）
async function probeDownload(url) {
  const res = await httpRequest(url, { Range: 'bytes=0-0' });
  try {
    const status = res.statusCode || 0;
    if (status === 206) {
      const cr = String(res.headers['content-range'] || '');
      const total = Number((cr.split('/')[1] || '').trim()) || 0;
      return { url, size: total, acceptRanges: true };
    }
    if (status === 200) {
      res.resume();
      return { url, size: Number(res.headers['content-length'] || 0) || 0, acceptRanges: false };
    }
    res.resume();
    throw new Error(`探测下载地址失败（HTTP ${status}）`);
  } finally {
    res.resume();
  }
}

function sha512File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    fs.createReadStream(filePath)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolve(hash.digest('base64')))
      .on('error', reject);
  });
}

// 单个分片：Range 请求并顺序写入文件句柄的绝对偏移位置；失败由调用方重试
async function downloadChunk(handle, url, start, end, onDelta) {
  const res = await httpRequest(url, { Range: `bytes=${start}-${end}` });
  if ((res.statusCode || 0) !== 206) {
    res.resume();
    throw new Error(`分片请求被拒绝（HTTP ${res.statusCode}）`);
  }
  let received = 0;
  for await (const buf of res) {
    await handle.write(buf, 0, buf.length, start + received);
    received += buf.length;
    onDelta(buf.length);
  }
  if (received !== end - start + 1) throw new Error('分片数据不完整');
}

// 单流回退下载（服务器不支持 Range 时）
async function downloadSingleStream(handle, url, onDelta) {
  const res = await httpRequest(url, {});
  if ((res.statusCode || 0) !== 200) {
    res.resume();
    throw new Error(`下载地址返回异常（HTTP ${res.statusCode}）`);
  }
  let received = 0;
  for await (const buf of res) {
    await handle.write(buf, 0, buf.length, received);
    received += buf.length;
    onDelta(buf.length);
  }
}

async function downloadUpdateMultiThread(url, destPath, expectedSize, expectedSha512, onProgress) {
  const probe = await probeDownload(url);
  const total = probe.size || expectedSize || 0;
  await fs.promises.mkdir(nodePath.dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;
  const handle = await fs.promises.open(partPath, 'w+');
  try {
    let received = 0;
    let lastEmit = 0;
    const onDelta = (delta) => {
      received += delta;
      const now = Date.now();
      if (now - lastEmit >= 250) {
        lastEmit = now;
        onProgress(received, total);
      }
    };
    const multithread = probe.acceptRanges && total > 1024 * 1024;
    if (multithread) {
      try {
        const chunkSize = Math.max(1, Math.ceil(total / DL_CONCURRENCY));
        const workers = [];
        for (let i = 0; i < DL_CONCURRENCY; i += 1) {
          const start = i * chunkSize;
          const end = Math.min(total, start + chunkSize) - 1;
          if (start > end) break;
          workers.push((async () => {
            let chunkReceived = 0;
            for (let attempt = 1; attempt <= DL_CHUNK_RETRY; attempt += 1) {
              try {
                await downloadChunk(handle, probe.url, start + chunkReceived, end, onDelta);
                return;
              } catch (err) {
                onDelta(-chunkReceived);
                chunkReceived = 0;
                if (attempt >= DL_CHUNK_RETRY) throw err;
                await new Promise((r) => setTimeout(r, 800 * attempt));
              }
            }
          })());
        }
        await Promise.all(workers);
      } catch (err) {
        // 分片并发整体失败（链路长时间无响应等）：清空重写，整段回退单流下载
        onDelta(-received);
        await handle.truncate(0);
        await downloadSingleStream(handle, probe.url, onDelta);
      }
    } else {
      await downloadSingleStream(handle, probe.url, onDelta);
    }
    onProgress(received, received);
  } finally {
    await handle.close().catch(() => {});
  }
  // 完整性校验：electron-updater 元数据中的 SHA-512 为 base64 编码
  if (expectedSha512) {
    const actual = await sha512File(partPath);
    if (actual !== expectedSha512) {
      await fs.promises.unlink(partPath).catch(() => {});
      throw new Error('下载文件校验失败（SHA-512 不匹配），已丢弃，请重试');
    }
  }
  await fs.promises.rename(partPath, destPath);
  return destPath;
}

// 仅由用户点击“下载更新”后才会真正下载（autoDownload = false）
async function downloadUpdate() {
  if (!app.isPackaged) return { error: '开发模式不下载更新' };
  if (updateState.status === 'downloading') return { skipped: true, reason: 'downloading' };
  if (updateState.status === 'downloaded') return { skipped: true, reason: 'downloaded' };
  if (updateState.status !== 'available') return { error: '当前没有可下载的新版本' };
  emitUpdateState({ status: 'downloading', percent: 0, transferred: 0, total: 0, error: '' });
  try {
    if (pendingUpdateFile?.url) {
      const destPath = nodePath.join(app.getPath('temp'), 'xbgd-update', pendingUpdateFile.fileName);
      const size = pendingUpdateFile.size || 0;
      await downloadUpdateMultiThread(
        pendingUpdateFile.url, destPath, size, pendingUpdateFile.sha512,
        (transferred, total) => emitUpdateState({
          status: 'downloading',
          percent: total ? Math.min(100, (transferred / total) * 100) : 0,
          transferred,
          total: total || size,
        }),
      );
      pendingUpdateFile.installerPath = destPath;
      emitUpdateState({
        status: 'downloaded', latest: updateState.latest, percent: 100,
        transferred: size || undefined, total: size || undefined,
      });
      return { ok: true };
    }
    // 元数据缺失时回退 electron-updater 原生单线程下载
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    emitUpdateState({ status: 'error', error: String(err?.message || err) });
    return { error: String(err?.message || err) };
  }
}
function installUpdate() {
  if (updateState.status !== 'downloaded') {
    return { error: '更新尚未下载完成' };
  }
  app.isQuitting = true;
  if (pendingUpdateFile?.installerPath && fs.existsSync(pendingUpdateFile.installerPath)) {
    // 自研下载路径：直接静默运行安装包（/S 静默安装，/run 安装完成后自动重启应用）
    try {
      spawn(pendingUpdateFile.installerPath, ['/S', '/run'], { detached: true, stdio: 'ignore' }).unref();
    } catch { /* 安装器启动失败则直接退出，用户可手动运行安装包 */ }
    app.quit();
    return true;
  }
  autoUpdater.quitAndInstall(true, true);
  return true;
}
function setupAutoUpdater() {
  // 不在检测到新版本时自动下载；由用户在更新面板确认后点击下载
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () => emitUpdateState({ status: 'checking', error: '' }));
  autoUpdater.on('update-available', async (info) => {
    const latest = info.version;
    const releaseUrl = `https://github.com/cookiess214/BoogoToolbox/releases/tag/v${latest}`;
    // 记录安装包元数据，供多线程下载器使用（GitHub Provider 的 files[].url 为绝对地址）
    const fileMeta = (info.files || []).find((f) => /\.exe$/i.test(String(f.url || f.name || ''))) || (info.files || [])[0];
    if (fileMeta) {
      let fileUrl = String(fileMeta.url || '');
      if (fileUrl && !/^https?:/i.test(fileUrl)) {
        fileUrl = `https://github.com/cookiess214/BoogoToolbox/releases/download/v${latest}/${fileUrl}`;
      }
      pendingUpdateFile = {
        url: fileUrl || '',
        sha512: fileMeta.sha512 || info.sha512 || '',
        size: fileMeta.size || 0,
        version: latest,
        fileName: decodeURIComponent(fileUrl.split('/').pop() || `xbgd-setup-${latest}.exe`),
        installerPath: '',
      };
    } else {
      pendingUpdateFile = null;
    }
    emitUpdateState({ status: 'available', latest, error: '', percent: 0, transferred: 0, total: 0, notes: normalizeReleaseNotes(info), releaseUrl });
    let notes = normalizeReleaseNotes(info);
    if (!notes) {
      notes = normalizeReleaseNotes(null, await fetchGithubReleaseNotes(latest));
      if (notes && updateState.status === 'available' && updateState.latest === latest) emitUpdateState({ notes });
    }
  });
  autoUpdater.on('update-not-available', (info) => emitUpdateState({ status: 'not-available', latest: info.version, error: '', notes: '', releaseUrl: '' }));
  autoUpdater.on('download-progress', (p) => emitUpdateState({
    status: 'downloading', percent: p.percent || 0, transferred: p.transferred || 0, total: p.total || 0,
  }));
  autoUpdater.on('update-downloaded', (info) => emitUpdateState({
    status: 'downloaded', latest: info.version, percent: 100,
    transferred: info.transferred || updateState.total, total: info.total || updateState.total,
  }));
  autoUpdater.on('error', (err) => emitUpdateState({ status: 'error', error: String(err?.message || err) }));
  if (app.isPackaged) {
    setTimeout(() => { checkUpdate(); }, 3000);
    updateTimer = setInterval(() => { checkUpdate(); }, 6 * 60 * 60 * 1000);
    updateTimer.unref?.();
  } else {
    emitUpdateState({ status: 'dev' });
  }
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    topmost = typeof s.topmost === 'boolean' ? s.topmost : true;
    opacity = Math.min(1, Math.max(0.4, Number(s.opacity) || 1));
    expandPrefer = s.expandPrefer === 'app' ? 'app' : 'pinned';
    if (typeof s.floatingShortcut === 'string' && s.floatingShortcut.trim()) floatingShortcut = s.floatingShortcut.trim();
    if (s.searchBounds && typeof s.searchBounds === 'object') searchBounds = s.searchBounds;
    return s;
  } catch {
    return {};
  }
}

function writeState() {
  const data = { mode: currentMode, topmost, opacity, expandPrefer, floatingShortcut };
  if (floatingWin && !floatingWin.isDestroyed()) data.floatingBounds = floatingWin.getBounds();
  if (desktopWin && !desktopWin.isDestroyed()) data.desktopBounds = desktopWin.getBounds();
  if (searchWin && !searchWin.isDestroyed()) searchBounds = searchWin.getBounds();
  if (searchBounds) data.searchBounds = searchBounds;
  try { fs.writeFileSync(STATE_FILE, JSON.stringify(data, null, 2)); } catch { /* ignore */ }
}

function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeState, 250);
}

function startServer(root) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let reqPath;
      try { reqPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
      catch { res.writeHead(400); res.end('Bad request'); return; }
      if (reqPath.endsWith('/')) reqPath += 'index.html';
      // 星光小站实时数据代理：绕过浏览器 CORS 限制，仅允许白名单主机；支持 GET 与 JSON POST
      if ((req.method === 'GET' || req.method === 'POST') && reqPath === '/api/proxy') {
        let target = null;
        try { target = new URL(new URL(req.url, 'http://127.0.0.1').searchParams.get('url') || ''); } catch { target = null; }
        const allowed = target && target.protocol === 'https:'
          && (target.hostname === 'xbgd.sanha2333.cn' || target.hostname.endsWith('.xbgd.sanha2333.cn')
            || target.hostname === 'xbgdtool.com' || target.hostname.endsWith('.xbgdtool.com'));
        if (!allowed) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('proxy target not allowed');
          return;
        }
        const chunks = [];
        let bodySize = 0;
        req.on('data', (c) => {
          bodySize += c.length;
          if (bodySize > 1024 * 1024) { req.destroy(); return; }
          chunks.push(c);
        });
        req.on('end', () => {
          const body = Buffer.concat(chunks);
          const upstream = https.request(target, {
            method: req.method,
            headers: {
              Accept: 'application/json, text/plain',
              'User-Agent': 'BoogoToolbox/2.0',
              ...(req.method === 'POST' && body.length ? { 'Content-Type': req.headers['content-type'] || 'application/json', 'Content-Length': body.length } : {}),
            },
            timeout: 20000,
          }, (u) => {
            res.writeHead(u.statusCode || 502, {
              'Content-Type': u.headers['content-type'] || 'application/json; charset=utf-8',
              'Cache-Control': 'no-cache',
            });
            u.pipe(res);
          });
          upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
          upstream.on('error', () => {
            if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('upstream error');
          });
          if (req.method === 'POST' && body.length) upstream.write(body);
          upstream.end();
        });
        return;
      }
      const full = nodePath.resolve(root, '.' + reqPath);
      if (full !== root && !full.startsWith(root + nodePath.sep)) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      fs.readFile(full, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, {
          'Content-Type': MIME[nodePath.extname(full).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  });
}

function isBiligameHost(url) {
  try { return /(^|\.)biligame\.com$/i.test(new URL(url).hostname); } catch { return false; }
}

// BWiki（wiki.biligame.com）：允许页面内嵌在工具箱中，并在站内 _blank 链接、登录跳转时使用应用内弹窗，
// 保持与原始网站一致的按钮功能、图片加载与交互体验（共享默认 session 的 Cookie）。
function setupWikiEmbedSession() {
  try {
    session.defaultSession.webRequest.onHeadersReceived({ urls: ['https://*.biligame.com/*', 'https://xbgdtool.com/*', 'https://*.xbgdtool.com/*', 'https://dongwanzhi.com/*', 'https://*.dongwanzhi.com/*'] }, (details, callback) => {
      if (details.resourceType !== 'subFrame') { callback({}); return; }
      const headers = { ...details.responseHeaders };
      for (const key of Object.keys(headers)) {
        const lower = key.toLowerCase();
        if (lower === 'x-frame-options' || lower === 'content-security-policy' || lower === 'content-security-policy-report-only') {
          delete headers[key];
        }
      }
      callback({ responseHeaders: headers });
    });
  } catch (err) {
    console.warn('[desktop] 配置 BWiki 内嵌会话失败:', err.message);
  }
}

function openWikiPopup(url) {
  if (wikiPopupWin && !wikiPopupWin.isDestroyed()) {
    wikiPopupWin.loadURL(url);
    wikiPopupWin.show();
    wikiPopupWin.focus();
    return wikiPopupWin;
  }
  wikiPopupWin = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    title: '星布谷地 BWiki（布谷图鉴）',
    backgroundColor: '#FFFFFF',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  wikiPopupWin.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  wikiPopupWin.on('closed', () => { wikiPopupWin = null; });
  wikiPopupWin.loadURL(url);
  return wikiPopupWin;
}

function bindWindow(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(serverUrl)) {
      if (currentMode === 'floating') switchMode('desktop');
      if (desktopWin && !desktopWin.isDestroyed()) desktopWin.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) {
      if (isBiligameHost(url)) openWikiPopup(url);
      else shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(serverUrl)) {
      e.preventDefault();
      // BWiki 登录等按钮可能通过 top.location 跳转，改为应用内弹窗承接，避免主界面被替换
      if (isBiligameHost(url)) openWikiPopup(url);
    }
  });
  const notifyMaximized = () => {
    if (!win.isDestroyed()) win.webContents.send('maximized-changed', win.isMaximized());
  };
  win.on('maximize', notifyMaximized);
  win.on('unmaximize', notifyMaximized);
}

function notifyRenderers(channel, value) {
  for (const win of [desktopWin, floatingWin]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, value);
  }
}

function createDesktopWindow(state) {
  const bounds = state.desktopBounds || {};
  desktopWin = new BrowserWindow({
    width: bounds.width || 1280,
    height: bounds.height || 820,
    x: bounds.x,
    y: bounds.y,
    minWidth: 900,
    minHeight: 600,
    title: '布谷工具箱',
    frame: false,
    backgroundColor: '#F5ECD9',
    autoHideMenuBar: true,
    show: currentMode === 'desktop',
    webPreferences: {
      preload: nodePath.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  bindWindow(desktopWin);
  desktopWin.loadURL(`${serverUrl}/index.html`);
  desktopWin.on('close', saveState);
  desktopWin.on('resized', saveState);
  desktopWin.on('moved', saveState);
  return desktopWin;
}

function clampBounds(bounds) {
  const display = screenWorkArea();
  const minW = 300, minH = 240;
  const w = Math.min(Math.max(Number(bounds.width) || 420, minW), display.width);
  const h = Math.min(Math.max(Number(bounds.height) || 560, minH), display.height);
  const x = Math.min(Math.max(Number(bounds.x) || display.x + 80, display.x), display.x + display.width - w);
  const y = Math.min(Math.max(Number(bounds.y) || display.y + 60, display.y), display.y + display.height - h);
  return { x, y, width: w, height: h };
}

function screenWorkArea() {
  const { screen } = require('electron');
  const win = floatingWin || desktopWin;
  const display = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  return display.workArea;
}

function createFloatingWindow(state) {
  const bounds = clampBounds(state.floatingBounds || {});
  floatingWin = new BrowserWindow({
    ...bounds,
    minWidth: 300,
    minHeight: 240,
    frame: false,
    transparent: false,
    alwaysOnTop: topmost,
    resizable: true,
    movable: true,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: true,
    title: '布谷工具箱 · 悬浮窗',
    backgroundColor: '#F5ECD9',
    webPreferences: {
      preload: nodePath.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  // Windows: screen-saver 级可保持在全屏窗口（含窗口化全屏游戏）之上
  floatingWin.setAlwaysOnTop(topmost, 'screen-saver');
  try { floatingWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch { /* ignore */ }
  floatingWin.setOpacity(opacity);
  bindWindow(floatingWin);
  floatingWin.loadURL(`${serverUrl}/index.html`);
  floatingWin.webContents.on('did-finish-load', () => {
    floatingWin.webContents.send('mode-changed', 'floating');
    floatingWin.webContents.send('topmost-changed', topmost);
    floatingWin.webContents.send('opacity-changed', opacity);
  });
  floatingWin.on('resized', saveState);
  floatingWin.on('moved', saveState);
  floatingWin.on('close', (e) => {
    // 允许通过系统菜单关闭悬浮窗时退回桌面窗口而非退出程序
    if (!app.isQuitting) {
      e.preventDefault();
      switchMode('desktop');
    }
  });
  return floatingWin;
}

function switchMode(mode) {
  if (mode !== 'desktop' && mode !== 'floating') return currentMode;
  if (mode === 'floating') {
    if (desktopWin && !desktopWin.isDestroyed()) desktopWin.hide();
    if (!floatingWin || floatingWin.isDestroyed()) createFloatingWindow(loadState());
    floatingWin.show();
    floatingWin.setAlwaysOnTop(topmost, 'screen-saver');
    floatingWin.focus();
  } else {
    if (floatingWin && !floatingWin.isDestroyed()) floatingWin.hide();
    if (!desktopWin || desktopWin.isDestroyed()) createDesktopWindow(loadState());
    desktopWin.show();
    desktopWin.focus();
  }
  currentMode = mode;
  notifyRenderers('mode-changed', mode);
  saveState();
  updateTrayMenu();
  return currentMode;
}

function setTopmost(flag) {
  topmost = Boolean(flag);
  if (currentMode !== 'floating' && topmost) switchMode('floating');
  if (floatingWin && !floatingWin.isDestroyed()) floatingWin.setAlwaysOnTop(topmost, 'screen-saver');
  notifyRenderers('topmost-changed', topmost);
  saveState();
  updateTrayMenu();
  return topmost;
}

function setWindowOpacity(value) {
  opacity = Math.min(1, Math.max(0.4, Number(value) || 1));
  if (floatingWin && !floatingWin.isDestroyed()) floatingWin.setOpacity(opacity);
  notifyRenderers('opacity-changed', opacity);
  saveState();
  return opacity;
}

// ---------------- 电脑端悬浮搜索框（无悬浮球：搜索框 + 大悬浮窗） ----------------
function searchWorkArea() {
  const { screen } = require('electron');
  const display = searchWin && !searchWin.isDestroyed()
    ? screen.getDisplayMatching(searchWin.getBounds())
    : screen.getPrimaryDisplay();
  return display.workArea;
}

function createSearchWindow() {
  if (searchWin && !searchWin.isDestroyed()) return searchWin;
  const wa = searchWorkArea();
  const width = Math.min(440, Math.max(320, Number(searchBounds?.width) || 420));
  const height = 64;
  let x = Number.isFinite(Number(searchBounds?.x)) ? Number(searchBounds.x) : wa.x + Math.round((wa.width - width) / 2);
  let y = Number.isFinite(Number(searchBounds?.y)) ? Number(searchBounds.y) : wa.y + Math.round(wa.height * 0.16);
  x = Math.min(Math.max(x, wa.x), wa.x + wa.width - width);
  y = Math.min(Math.max(y, wa.y), wa.y + wa.height - height);
  searchWin = new BrowserWindow({
    x, y, width, height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: '布谷工具箱 · 悬浮搜索',
    webPreferences: {
      preload: nodePath.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  searchWin.setAlwaysOnTop(true, 'screen-saver');
  try { searchWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch { /* ignore */ }
  searchWin.loadURL(`${serverUrl}/index.html?floatsearch=1&desktopsearch=1`);
  searchWin.once('ready-to-show', () => {
    if (searchWin && !searchWin.isDestroyed()) { searchWin.show(); searchWin.focus(); }
  });
  searchWin.on('moved', saveState);
  searchWin.on('close', (e) => {
    if (!app.isQuitting) { e.preventDefault(); searchWin.hide(); }
  });
  return searchWin;
}

function showFloatingSearch() {
  if (!searchWin || searchWin.isDestroyed()) createSearchWindow();
  else { searchWin.show(); searchWin.focus(); }
  if (searchWin && !searchWin.isDestroyed()) {
    try { searchWin.webContents.executeJavaScript('document.querySelector("[data-fs-input]")?.focus();').catch(() => {}); } catch { /* ignore */ }
  }
  return true;
}

function navigateWindow(win, hash) {
  if (!win || win.isDestroyed()) return;
  const target = hash && /^#/.test(hash) ? hash : '#home';
  const send = () => { try { win.webContents.send('navigate-hash', target); } catch { /* ignore */ } };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(send, 120));
  else send();
}

// 放大化：默认打开锁定置顶悬浮窗；可在设置中改为优先打开正常软件页面
function expandFloating(hash) {
  const target = hash && /^#/.test(hash) ? hash : '#home';
  if (searchWin && !searchWin.isDestroyed()) searchWin.hide();
  if (expandPrefer === 'app') {
    if (floatingWin && !floatingWin.isDestroyed()) floatingWin.hide();
    if (!desktopWin || desktopWin.isDestroyed()) createDesktopWindow(loadState());
    currentMode = 'desktop';
    desktopWin.show();
    desktopWin.focus();
    navigateWindow(desktopWin, target);
    notifyRenderers('mode-changed', 'desktop');
    saveState();
    updateTrayMenu();
    return 'app';
  }
  if (desktopWin && !desktopWin.isDestroyed()) desktopWin.hide();
  if (!floatingWin || floatingWin.isDestroyed()) createFloatingWindow(loadState());
  topmost = true;
  floatingWin.setAlwaysOnTop(true, 'screen-saver');
  floatingWin.show();
  floatingWin.focus();
  currentMode = 'floating';
  navigateWindow(floatingWin, target);
  notifyRenderers('mode-changed', 'floating');
  notifyRenderers('topmost-changed', true);
  saveState();
  updateTrayMenu();
  return 'floating';
}

function collapseFloatingToSearch() {
  if (floatingWin && !floatingWin.isDestroyed()) floatingWin.hide();
  if (currentMode === 'floating') {
    currentMode = 'desktop';
    notifyRenderers('mode-changed', 'desktop');
  }
  showFloatingSearch();
  saveState();
  updateTrayMenu();
  return true;
}

function closeFloatingSearch() {
  if (searchWin && !searchWin.isDestroyed()) searchWin.hide();
  const desktopVisible = desktopWin && !desktopWin.isDestroyed() && desktopWin.isVisible();
  const floatingVisible = floatingWin && !floatingWin.isDestroyed() && floatingWin.isVisible();
  if (!desktopVisible && !floatingVisible) switchMode('desktop');
  saveState();
  return true;
}

function registerFloatingShortcut(accel) {
  const value = String(accel || '').trim();
  if (!value) return { ok: false, error: '快捷键不能为空' };
  const prev = floatingShortcut;
  try { globalShortcut.unregister(prev); } catch { /* ignore */ }
  let ok = false;
  try { ok = globalShortcut.register(value, () => showFloatingSearch()); } catch { ok = false; }
  if (!ok) {
    // 注册失败恢复原快捷键
    try { if (prev) globalShortcut.register(prev, () => showFloatingSearch()); } catch { /* ignore */ }
    return { ok: false, error: '快捷键注册失败（可能已被其他程序占用或格式无效）' };
  }
  floatingShortcut = value;
  saveState();
  updateTrayMenu();
  return { ok: true, shortcut: floatingShortcut };
}

function updateTrayMenu() {
  if (!tray) return;
  const updateItem = updateState.status === 'downloaded'
    ? { label: `新版本 v${updateState.latest} 已就绪 · 点击安装`, click: () => installUpdate() }
    : { label: '检查版本更新', click: () => { checkUpdate(); } };
  tray.setContextMenu(Menu.buildFromTemplate([
    updateItem,
    { type: 'separator' },
    { label: '显示桌面窗口', click: () => switchMode('desktop') },
    { label: `打开悬浮搜索框（${floatingShortcut}）`, click: () => showFloatingSearch() },
    { label: '开启锁定置顶悬浮窗', click: () => expandFloating('#home') },
    { type: 'separator' },
    { label: topmost ? '取消悬浮窗置顶' : '固定悬浮窗在最上层', click: () => setTopmost(!topmost) },
    { label: `透明度 ${Math.round(opacity * 100)}%（每档 +10%）`, click: () => setWindowOpacity(opacity >= 1 ? 0.6 : Math.min(1, opacity + 0.1)) },
    { type: 'separator' },
    { label: '退出', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function createTray() {
  const iconPath = nodePath.join(__dirname, 'icons', 'tray.png');
  const img = nativeImage.createFromPath(iconPath);
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
  tray.setToolTip(`布谷工具箱 · ${floatingShortcut} 呼出悬浮搜索框`);
  tray.on('double-click', () => switchMode(currentMode === 'floating' ? 'desktop' : 'floating'));
  updateTrayMenu();
}

function registerIpc() {
  // 电脑端主进程直连源站公开搜索接口，补齐静态快照之外的物品与星空码（单次按需请求 + 10 分钟缓存）
  ipcMain.handle('shop:live-search', async (_, rawQuery) => {
    const q = String(rawQuery || '').trim().slice(0, 60);
    if (!q) return { items: [], total: 0 };
    const key = q.toLowerCase();
    const hit = LIVE_SEARCH_CACHE.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
    try {
      const url = `https://xbgd.sanha2333.cn/api/shop/shop/items?search=${encodeURIComponent(q)}&limit=100`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'BoogoToolbox/2.0 (+Electron live lookup)' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const items = (json?.data?.items || []).map((it) => ({
        id: it.id,
        itemName: it.item_name || '',
        starCode: it.star_code || '',
        authorName: it.author_name || '匿名',
        category: it.catalog_category || '未分类',
        subcategory: it.catalog_subcategory || '',
        catalogPrice: it.catalog_price ?? null,
        iconUrl: it.catalog_icon_url ? `https://xbgd.sanha2333.cn${it.catalog_icon_url}` : '',
        createdAt: it.created_at || '',
      }));
      const data = { items, total: Number(json?.data?.pagination?.total) || items.length };
      if (LIVE_SEARCH_CACHE.size > 80) LIVE_SEARCH_CACHE.delete(LIVE_SEARCH_CACHE.keys().next().value);
      LIVE_SEARCH_CACHE.set(key, { at: Date.now(), data });
      return data;
    } catch (err) {
      console.warn('[desktop] 在线检索失败:', err.message);
      return { items: [], total: 0, error: err.message };
    }
  });
  ipcMain.handle('window:get-mode', () => currentMode);
  ipcMain.handle('window:switch-mode', (_, mode) => switchMode(mode));
  ipcMain.handle('window:get-topmost', () => topmost);
  ipcMain.handle('window:set-topmost', (_, flag) => setTopmost(flag));
  ipcMain.handle('window:get-opacity', () => opacity);
  ipcMain.handle('window:set-opacity', (_, value) => setWindowOpacity(value));
  ipcMain.handle('window:maximize-toggle', () => {
    if (currentMode === 'floating') return false;
    const win = desktopWin;
    if (!win || win.isDestroyed()) return false;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:is-maximized', () => {
    const win = currentMode === 'floating' ? floatingWin : desktopWin;
    return Boolean(win && !win.isDestroyed() && win.isMaximized());
  });
  ipcMain.handle('window:get-expand-prefer', () => expandPrefer);
  ipcMain.handle('window:set-expand-prefer', (_, value) => {
    expandPrefer = value === 'app' ? 'app' : 'pinned';
    saveState();
    return expandPrefer;
  });
  ipcMain.handle('window:get-floating-shortcut', () => floatingShortcut);
  ipcMain.handle('window:set-floating-shortcut', (_, accel) => registerFloatingShortcut(accel));
  ipcMain.handle('window:show-search', () => showFloatingSearch());
  ipcMain.handle('window:expand-floating', (_, hash) => expandFloating(hash || '#home'));
  ipcMain.handle('window:collapse-search', () => collapseFloatingToSearch());

  // 悬浮搜索框窗口专用 IPC
  ipcMain.handle('search:get-height', () => {
    if (!searchWin || searchWin.isDestroyed()) return 64;
    return searchWin.getBounds().height;
  });
  ipcMain.handle('search:set-height', (_, cssHeight) => {
    if (!searchWin || searchWin.isDestroyed()) return 64;
    const wa = searchWorkArea();
    const b = searchWin.getBounds();
    const h = Math.max(64, Math.min(Math.round(Number(cssHeight) || 64), wa.height));
    const y = Math.min(Math.max(b.y, wa.y), Math.max(wa.y, wa.y + wa.height - h));
    searchWin.setBounds({ x: b.x, y, width: b.width, height: h });
    searchBounds = { x: b.x, y, width: b.width, height: h };
    saveState();
    return h;
  });
  ipcMain.handle('search:drag-by', (_, dxCss, dyCss) => {
    if (!searchWin || searchWin.isDestroyed()) return null;
    const wa = searchWorkArea();
    const b = searchWin.getBounds();
    const nx = Math.min(Math.max(b.x + Math.round(Number(dxCss) || 0), wa.x), Math.max(wa.x, wa.x + wa.width - b.width));
    const ny = Math.min(Math.max(b.y + Math.round(Number(dyCss) || 0), wa.y), Math.max(wa.y, wa.y + wa.height - b.height));
    if (nx !== b.x || ny !== b.y) {
      searchWin.setBounds({ x: nx, y: ny, width: b.width, height: b.height });
      searchBounds = { x: nx, y: ny, width: b.width, height: b.height };
      saveState();
    }
    return { x: nx, y: ny };
  });
  ipcMain.handle('search:expand', (_, payload) => {
    const q = String(payload?.query || '').trim();
    const hash = q ? `#search?q=${encodeURIComponent(q)}` : '#home';
    return expandFloating(hash);
  });
  ipcMain.handle('search:collapse', () => {
    if (searchWin && !searchWin.isDestroyed()) searchWin.hide();
    return true;
  });
  ipcMain.handle('search:close', () => closeFloatingSearch());
  ipcMain.handle('search:open-result', (_, href) => expandFloating(href || '#home'));
  ipcMain.handle('search:open-url', (_, url) => {
    const target = String(url || '');
    if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    return true;
  });
  ipcMain.on('window:minimize', () => {
    const win = currentMode === 'floating' ? floatingWin : desktopWin;
    if (win && !win.isDestroyed()) win.minimize();
  });
  ipcMain.on('window:close', () => {
    app.isQuitting = true;
    app.quit();
  });
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('update:get-state', () => updateState);
  ipcMain.handle('update:get-prefs', () => ({ autoInstall: false }));
  ipcMain.handle('update:set-auto-install', () => false);
  ipcMain.handle('update:check', () => checkUpdate());
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:install', () => installUpdate());
}

// 自动化冒烟自检：真实打包后的主进程启动 → 创建窗口 → 加载用户端页面 → 检查桌面桥、导航与 BWiki 容器 → 写报告并退出
function runSmokeTest(win) {
  const reportPath = SMOKE_REPORT ? nodePath.resolve(SMOKE_REPORT) : '';
  const finish = (report, code) => {
    try {
      if (reportPath) {
        fs.mkdirSync(nodePath.dirname(reportPath), { recursive: true });
        fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
      } else {
        console.log(JSON.stringify(report));
      }
    } catch { /* ignore */ }
    setTimeout(() => app.exit(code), 150);
  };
  const timer = setTimeout(() => finish({ ok: false, error: 'smoke-timeout', appVersion: app.getVersion() }, 1), 25000);
  win.webContents.once('did-fail-load', (_e, code, desc) => {
    clearTimeout(timer);
    finish({ ok: false, error: `did-fail-load ${code} ${desc}`, appVersion: app.getVersion() }, 1);
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      const info = await win.webContents.executeJavaScript(`(async () => {
        const waitFor = async (fn, timeout = 8000) => {
          const start = Date.now();
          while (Date.now() - start < timeout) {
            const v = fn();
            if (v) return v;
            await new Promise((r) => setTimeout(r, 100));
          }
          return null;
        };
        await waitFor(() => document.querySelectorAll('#nav .nav-item').length >= 3);
        const navs = [...document.querySelectorAll('#nav .nav-item')].map((a) => a.textContent.trim());
        location.hash = '#wiki';
        await waitFor(() => document.querySelector('.wk-hero'));
        const wikiPortal = Boolean(document.querySelector('.wk-hero') && document.querySelector('[data-wiki-search-form]'));
        return {
          title: document.title,
          navs,
          hasBridge: Boolean(window.desktopBridge),
          version: window.desktopBridge ? await window.desktopBridge.getAppVersion() : '',
          wikiPortal,
          viewport: { w: innerWidth, h: innerHeight },
        };
      })()`);
      clearTimeout(timer);
      const ok = Boolean(info && info.hasBridge)
        && info.navs.includes('首页') && info.navs.includes('星谷交易') && info.navs.includes('布谷图鉴')
        && info.wikiPortal === true
        && info.version === app.getVersion();
      finish({ ok, appVersion: app.getVersion(), ...info }, ok ? 0 : 1);
    } catch (err) {
      clearTimeout(timer);
      finish({ ok: false, error: String((err && err.message) || err), appVersion: app.getVersion() }, 1);
    }
  });
}

async function main() {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  const state = loadState();
  loadUpdatePrefs();
  setupWikiEmbedSession();
  serverUrl = await startServer(APP_DIR);
  registerIpc();
  createDesktopWindow(state);
  if (SMOKE_TEST) {
    runSmokeTest(desktopWin);
    return;
  }
  createTray();
  setupAutoUpdater();
  const registered = registerFloatingShortcut(floatingShortcut);
  if (!registered.ok && floatingShortcut !== 'Ctrl+Alt+G') registerFloatingShortcut('Ctrl+Alt+G');
  app.on('second-instance', () => switchMode('desktop'));
}

app.whenReady().then(main).catch((err) => {
  console.error('[desktop] 启动失败', err);
  app.quit();
});

app.on('before-quit', () => {
  app.isQuitting = true;
  clearInterval(updateTimer);
  globalShortcut.unregisterAll();
  writeState();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
