// 星布谷地大版本更新检测：读取游戏官网版本与公告，判断是否需要官方启动器更新
// 需要更新时自动拉起米哈游官方启动器，检测到游戏版本升级后自动关闭启动器
const fs = require('node:fs');
const nodePath = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const I18N_URL = 'https://fastcdn.mihoyo.com/mi18n/hyg_cn/m20260717hy2gujnke8/m20260717hy2gujnke8-zh-cn.json';
const NEWS_URL = (chan) => `https://act-api-takumi-static.mihoyo.com/content_v2_user/app/26702175a73c4f67/getContentList?isPreview=0&iChanId=${chan}&iPage=1&iPageSize=30&sLangKey=zh-cn`;
const CHECK_TTL = 6 * 60 * 60 * 1000;
const MONITOR_TTL = 45 * 60 * 1000;

let getGamePath = () => '';
let send = () => {};
let stateFile = '';
let status = {
  ok: false, phase: 'idle', autoUpdate: true, localVersion: '', officialVersion: '',
  releaseDate: '', needUpdate: false, major: false,
  notice: null, notices: [], launcherPath: '', error: '', checkedAt: 0,
};
let prefs = { autoUpdate: true, autoNotifiedVersion: '' };
let checkTimer = null;
let monitorTimer = null;
let monitor = null;
let checking = false;

function versionOf(v) {
  const m = String(v || '').match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return [0, 0, 0];
  return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0];
}
function cmpVer(a, b) {
  const x = versionOf(a), y = versionOf(b);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}
function loadPrefs() {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    prefs = {
      autoUpdate: raw?.autoUpdate !== false,
      autoNotifiedVersion: String(raw?.autoNotifiedVersion || ''),
    };
  } catch { prefs = { autoUpdate: true, autoNotifiedVersion: '' }; }
}
function savePrefs() {
  try { fs.writeFileSync(stateFile, JSON.stringify({ ...prefs, updatedAt: Date.now() }, null, 2), 'utf8'); } catch { /* ignore */ }
}
function stripTags(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();
}
function emit(patch = {}) {
  status = { ...status, autoUpdate: prefs.autoUpdate, ...patch };
  try { send('game-update:status', status); } catch { /* ignore */ }
  return status;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'BoogoToolbox/2.0', Accept: 'application/json, text/plain, */*' },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// 从游戏目录的 config.ini 读取 game_version
function readLocalGameVersion(exe) {
  if (!exe) return '';
  const dir = nodePath.dirname(exe);
  const candidates = [
    nodePath.join(dir, 'config.ini'),
    nodePath.join(dir, 'PetitPlanet_Data', 'config.ini'),
    nodePath.join(dir, '..', 'config.ini'),
  ];
  for (const p of candidates) {
    try {
      const txt = fs.readFileSync(p, 'utf8');
      const m = txt.match(/^\s*game_version\s*=\s*([0-9]+(?:\.[0-9]+)+)/im);
      if (m) return m[1];
    } catch { /* ignore */ }
  }
  return '';
}

// 在游戏 exe 的父目录中定位米哈游官方启动器
function findLauncher(exe) {
  const candidates = [];
  if (exe) {
    let dir = nodePath.dirname(exe);
    for (let i = 0; i < 6; i += 1) {
      candidates.push(nodePath.join(dir, 'launcher.exe'));
      try {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (ent.isDirectory() && /^\d+\.\d+\.\d+\.\d+$/.test(ent.name)) {
            candidates.push(nodePath.join(dir, ent.name, 'launcher.exe'));
          }
        }
      } catch { /* ignore */ }
      const parent = nodePath.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  const home = process.env.USERPROFILE || 'C:/Users';
  candidates.push(
    'C:/Program Files/miHoYo Launcher/launcher.exe',
    'C:/Program Files (x86)/miHoYo Launcher/launcher.exe',
    'D:/111AAAGAMES/miHoYo Launcher/launcher.exe',
    'C:/111AAAGAMES/miHoYo Launcher/launcher.exe',
    nodePath.join(home, 'AppData/Local/miHoYo Launcher/launcher.exe'),
  );
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return nodePath.resolve(p); } catch { /* ignore */ }
  }
  return '';
}

function parseVersionFromText(text) {
  const s = String(text || '');
  const patterns = [
    /(?:版本|Ver\.?|v)\s*([0-9]+\.[0-9]+(?:\.[0-9]+)?)/i,
    /([0-9]+\.[0-9]+(?:\.[0-9]+)?)\s*版本/,
    /([0-9]+\.[0-9]+(?:\.[0-9]+)?)\s*正式开启/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) return m[1];
  }
  return '';
}

function isMajorUpdateNotice(item) {
  const title = String(item?.sTitle || '');
  const body = stripTags(item?.sContent || '').slice(0, 800);
  if (/违规行为处理公示|概率公示|同人周边|创作指引|社区友好公约|防沉迷|FAQ|答疑|处理声明|充值返还/.test(title)) return null;
  const full = `${title} ${body}`;
  if (!/版本更新|大版本|停服更新|强制更新|客户端更新|预下载|更新公告|更新维护|新版本|版本预告|启动器更新|必须通过启动器|需要.*启动器/.test(full)) return null;
  // 只把明确要求通过官方启动器完成升级的公告标记为 requiresLauncher；
  // 普通「预下载开启 + 活动福利」等公告不计入大版本强制更新
  const requiresLauncher = !/大放送|福利|赠礼|活动奖励/.test(title) && (
    /强制更新|必须通过启动器|需通过启动器|使用启动器|请通过.*启动器|启动器.*更新|大版本更新|停服更新|客户端更新/.test(title) ||
    /米哈游启动器.*更新|必须通过.*启动器|需通过.*启动器|必须使用.*启动器|启动器内更新/.test(body)
  );
  return {
    id: item?.iInfoId,
    title,
    date: String(item?.dtStartTime || ''),
    version: parseVersionFromText(title) || parseVersionFromText(body),
    requiresLauncher,
    url: `https://planet.mihoyo.com/news?detail=${item?.iInfoId || ''}`,
  };
}

async function check({ force = false } = {}) {
  if (checking && !force) return status;
  checking = true;
  const exe = getGamePath();
  const localVersion = readLocalGameVersion(exe);
  const launcherPath = findLauncher(exe);
  let officialVersion = '';
  let releaseDate = '';
  const notices = [];
  let netError = '';

  const results = await Promise.allSettled([
    fetchJson(I18N_URL),
    fetchJson(NEWS_URL(1262)),
    fetchJson(NEWS_URL(1266)),
  ]);
  const [i18nRes, newsRes, noticeRes] = results;
  if (i18nRes.status === 'fulfilled') {
    const info = i18nRes.value?.data || i18nRes.value || {};
    const line = String(info['company-info-3'] || '');
    officialVersion = (line.match(/当前版本[：:]\s*([0-9]+\.[0-9]+(?:\.[0-9]+)?)/) || [])[1] || '';
    releaseDate = (line.match(/更新时间[：:]\s*([0-9.]+)/) || [])[1] || '';
  } else netError = `官网版本获取失败：${i18nRes.reason?.message || i18nRes.reason}`;
  const seen = new Set();
  for (const r of [newsRes, noticeRes]) {
    if (r.status !== 'fulfilled') continue;
    const list = r.value?.data?.list || [];
    for (const item of list) {
      const n = isMajorUpdateNotice(item);
      if (n && !seen.has(n.id)) { seen.add(n.id); notices.push(n); }
    }
  }
  // 公告中明确给出的更高版本也纳入判定
  for (const n of notices) {
    if (n.version && cmpVer(n.version, officialVersion) > 0) officialVersion = n.version;
  }
  notices.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const topNotice = notices[0] || null;

  const cmp = (officialVersion && localVersion) ? cmpVer(officialVersion, localVersion) : 0;
  const majorDiff = officialVersion && localVersion
    ? versionOf(officialVersion).slice(0, 2).join('.') !== versionOf(localVersion).slice(0, 2).join('.')
    : false;
  const needUpdate = cmp > 0 && Boolean(topNotice?.requiresLauncher || majorDiff || /强制更新|必须通过启动器|大版本/.test(topNotice?.title || ''));

  checking = false;
  const next = emit({
    ok: true, phase: needUpdate ? 'available' : 'up-to-date',
    localVersion, officialVersion, releaseDate,
    needUpdate,
    major: majorDiff || Boolean(topNotice?.requiresLauncher),
    notice: topNotice, notices: notices.slice(0, 8),
    launcherPath, error: netError,
    checkedAt: Date.now(),
  });

  if (needUpdate && prefs.autoUpdate && launcherPath && prefs.autoNotifiedVersion !== officialVersion) {
    prefs.autoNotifiedVersion = officialVersion;
    savePrefs();
    setTimeout(() => run({ targetVersion: officialVersion, auto: true }), 1200);
  }
  return next;
}

// 列出属于官方启动器目录的进程 PID
function launcherPids(dir) {
  if (!dir) return [];
  // 仅匹配官方启动器目录下的白名单进程，避免误杀其他程序
  const safe = `
$dir = ${JSON.stringify(dir)};
$names = @('launcher.exe','hyp.exe','hyphelper.exe','hypworker.exe','hyupdater.exe','hyupdaterplugin.exe','hylauncher.exe','hylauncherplugin.exe');
Get-CimInstance Win32_Process | Where-Object {
  $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [System.StringComparison]::OrdinalIgnoreCase) -and
  ($names -contains [System.IO.Path]::GetFileName($_.ExecutablePath).ToLower())
} | Select-Object -ExpandProperty ProcessId
`;
  try {
    const out = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', safe], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    return String(out.stdout || '').split(/\D+/).map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0);
  } catch { return []; }
}

function closeLauncher(dir) {
  const pids = launcherPids(dir);
  for (const pid of pids) {
    try { spawnSync('taskkill', ['/PID', String(pid), '/T'], { windowsHide: true, timeout: 5000 }); } catch { /* ignore */ }
  }
  const left = launcherPids(dir);
  for (const pid of left) {
    try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }); } catch { /* ignore */ }
  }
  return pids.length;
}

function stopMonitor() {
  if (monitorTimer) { clearInterval(monitorTimer); monitorTimer = null; }
  monitor = null;
}

function run({ force = false, targetVersion = '' } = {}) {
  if (monitor && !force) return status;
  const exe = getGamePath();
  const launcher = findLauncher(exe);
  if (!launcher) {
    return emit({ phase: 'no-launcher', error: '未找到米哈游官方启动器 launcher.exe，请确认启动器安装位置', needUpdate: Boolean(status.needUpdate) });
  }
  const target = targetVersion || status.officialVersion || '';
  const before = readLocalGameVersion(exe);
  const dir = nodePath.dirname(launcher);
  const started = Date.now();
  let child = null;
  try {
    child = spawn(launcher, [], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => { /* ignore */ });
    child.unref();
  } catch (err) {
    return emit({ phase: 'error', error: `启动官方启动器失败：${err?.message || err}` });
  }
  emit({ phase: 'updating', launcherPath: launcher, error: '', notice: status.notice });

  stopMonitor();
  monitor = { child, launcher, dir, target, before, started };
  monitorTimer = setInterval(() => {
    if (!monitor) return;
    const cur = readLocalGameVersion(getGamePath());
    if (cur && target && cmpVer(cur, target) >= 0) {
      const closed = closeLauncher(monitor.dir);
      stopMonitor();
      emit({ phase: 'done', localVersion: cur, needUpdate: false, error: '', message: `游戏已更新至 ${cur}，已自动关闭官方启动器（结束 ${closed} 个进程）` });
      return;
    }
    if (Date.now() - started > MONITOR_TTL) {
      stopMonitor();
      emit({ phase: 'timeout', message: '等待启动器更新超时，请检查启动器中的下载进度' });
      return;
    }
    // 启动器与所有子进程均已退出且版本未变化，视为取消
    const alive = launcherPids(monitor.dir).length > 0 || (child && child.exitCode === null);
    if (!alive && Date.now() - started > 12000) {
      stopMonitor();
      emit({ phase: 'cancelled', message: '官方启动器已退出，游戏版本尚未更新（可在启动器中继续更新）' });
    }
  }, 4000);
  return status;
}

function init(options) {
  getGamePath = options.getGamePath || (() => '');
  send = options.send || (() => {});
  stateFile = options.stateFile;
  loadPrefs();
  // 启动时先检查一次（使用缓存版本状态），之后每 6 小时检查
  setTimeout(() => check().catch(() => {}), 8000);
  clearInterval(checkTimer);
  checkTimer = setInterval(() => check().catch(() => {}), CHECK_TTL);
}

function registerIpc(ipcMain) {
  ipcMain.handle('game-update:check', () => check({ force: true }));
  ipcMain.handle('game-update:status', () => status);
  ipcMain.handle('game-update:run', (_e, opts) => run({ force: true, ...(opts || {}) }));
  ipcMain.handle('game-update:auto', (_e, flag) => { prefs.autoUpdate = Boolean(flag); savePrefs(); return emit({}); });
  ipcMain.handle('game-update:dismiss', () => {
    prefs.autoNotifiedVersion = status.officialVersion || prefs.autoNotifiedVersion;
    savePrefs();
    return emit({ phase: 'up-to-date', needUpdate: false });
  });
  ipcMain.handle('game-update:cancel', () => { stopMonitor(); return emit({ phase: 'idle' }); });
}

module.exports = { init, registerIpc, check, run, getStatus: () => status, readLocalGameVersion, findLauncher };
