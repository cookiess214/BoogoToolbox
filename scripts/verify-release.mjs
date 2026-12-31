#!/usr/bin/env node
/**
 * 发布版本自动化验证（仅使用 Node 内置模块，无第三方依赖）。
 *
 * 能力：
 *   1) 校验 latest.yml、安装包大小与 SHA-512、blockmap 是否一致；
 *   2) 检查 app.asar 是否包含主进程所需运行时依赖（防止 electron-updater 等依赖漏打包）；
 *   3) 启动真实打包后的程序执行 --smoke-test 冒烟自检（窗口加载、桌面桥、导航、BWiki 容器、版本号）；
 *   4) 可选：静默安装安装包后对已安装程序做同样检查；
 *   5) 远程模式：校验 GitHub Release 元数据、资源完整性，可下载后做静默安装 + 启动冒烟。
 *
 * 用法：
 *   node scripts/verify-release.mjs --dist desktop/dist --smoke
 *   node scripts/verify-release.mjs --dist desktop/dist --install-smoke
 *   node scripts/verify-release.mjs --tag v1.2.2
 *   node scripts/verify-release.mjs --tag v1.2.2 --download --install-smoke
 *
 * 可选参数：--keep（保留临时目录）、--repo <owner/repo>（默认 cookiess214/xbgd-toolbox）
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { version: ROOT_VERSION } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const DESKTOP_PKG = JSON.parse(readFileSync(join(ROOT, 'desktop', 'package.json'), 'utf8'));
const PRODUCT_NAME = DESKTOP_PKG.build?.productName || DESKTOP_PKG.productName || '布谷工具箱';
const EXECUTABLE_NAME = DESKTOP_PKG.build?.executableName || PRODUCT_NAME;

const args = process.argv.slice(2);
function flag(name) { return args.includes(name); }
function option(name, fallback = '') {
  const hit = args.find((a) => a.startsWith(`${name}=`));
  if (hit) return hit.slice(name.length + 1);
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const DIST = resolve(ROOT, option('--dist', 'desktop/dist'));
const TAG = option('--tag', '');
const REPO = option('--repo', 'cookiess214/xbgd-toolbox');
let WANT_SMOKE = flag('--smoke');
const WANT_INSTALL_SMOKE = flag('--install-smoke');
const WANT_DOWNLOAD = flag('--download');
const KEEP = flag('--keep');
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const TMP = join(tmpdir(), `xbgd-verify-${process.pid}`);

if (!TAG && !existsSync(DIST)) {
  console.error(`未找到构建目录：${DIST}`);
  process.exit(1);
}
if (!TAG && !WANT_SMOKE && !WANT_INSTALL_SMOKE) {
  WANT_SMOKE = true;
}

let failed = 0;
let passed = 0;
function check(name, fn) {
  try {
    const detail = fn();
    passed += 1;
    console.log(`PASS  ${name}${detail ? ` —— ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}\n      ${err.message}`);
  }
}
async function checkAsync(name, fn) {
  try {
    const detail = await fn();
    passed += 1;
    console.log(`PASS  ${name}${detail ? ` —— ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}\n      ${err.message}`);
  }
}
function assert(cond, message) { if (!cond) throw new Error(message); }

function sha512File(file) {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha512');
    const stream = require('node:fs').createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolveHash(hash.digest('base64')));
  });
}

function parseLatest(text) {
  const version = (text.match(/^version:\s*(.+)$/m) || [])[1] || '';
  const url = (text.match(/^\s*- url:\s*(.+)$/m) || [])[1] || (text.match(/^path:\s*(.+)$/m) || [])[1] || '';
  const sha512 = (text.match(/^sha512:\s*(.+)$/m) || [])[1] || '';
  const size = Number((text.match(/^\s*size:\s*(\d+)$/m) || [])[1]);
  return { version: version.trim(), url: url.trim(), sha512: sha512.trim(), size };
}

const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
function externalRequires(file) {
  const text = readFileSync(file, 'utf8');
  const mods = new Set();
  const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(text))) {
    const name = m[1];
    if (name.startsWith('.') || BUILTINS.has(name) || name === 'electron') continue;
    mods.add(name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0]);
  }
  return [...mods];
}

function requiredRuntimePackages() {
  return [...new Set([
    ...externalRequires(join(ROOT, 'desktop', 'main.cjs')),
    ...externalRequires(join(ROOT, 'desktop', 'preload.cjs')),
  ])];
}

function checkAsar(asarPath) {
  assert(existsSync(asarPath), `缺少 app.asar：${asarPath}`);
  const size = statSync(asarPath).size;
  const buf = Buffer.alloc(Math.min(size, 8 * 1024 * 1024));
  const fd = openSync(asarPath, 'r');
  try { readSync(fd, buf, 0, buf.length, 0); } finally { closeSync(fd); }
  const head = buf.toString('utf8');
  assert(head.includes('main.cjs') && head.includes('preload.cjs') && head.includes('index.html'), 'app.asar 缺少主进程/页面入口文件');
  assert(head.includes('user.js') && head.includes('store.js') && head.includes('client.js'), 'app.asar 缺少用户端静态资源');
  const deps = [...new Set([...requiredRuntimePackages(), 'electron-updater', 'builder-util-runtime'])];
  assert(deps.includes('electron-updater'), '主进程依赖解析异常：未检测到 electron-updater');
  const missing = deps.filter((pkg) => !head.includes(pkg));
  assert(missing.length === 0, `app.asar 缺少运行时依赖：${missing.join(', ')}（请检查是否误放入 devDependencies）`);
  return `已打包依赖 ${deps.join(', ')}；asar ${(size / 1024 / 1024).toFixed(1)} MiB`;
}

function runSmoke(exePath, expectedVersion) {
  assert(existsSync(exePath), `缺少可执行文件：${exePath}`);
  mkdirSync(TMP, { recursive: true });
  const reportPath = join(TMP, `smoke-${Date.now()}.json`);
  const res = spawnSync(exePath, ['--smoke-test', `--smoke-report=${reportPath}`], {
    timeout: 60000, encoding: 'utf8', windowsHide: true,
  });
  if (res.error) throw new Error(`启动冒烟测试失败：${res.error.message}`);
  if (!existsSync(reportPath)) {
    throw new Error(`程序未生成冒烟报告（退出码 ${res.status}）。stdout: ${(res.stdout || '').slice(0, 300)} stderr: ${(res.stderr || '').slice(0, 300)}`);
  }
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  assert(report.ok === true, `冒烟自检报告失败：${JSON.stringify(report).slice(0, 400)}`);
  assert(report.appVersion === expectedVersion, `程序版本不匹配：${report.appVersion} != ${expectedVersion}`);
  assert(report.hasBridge === true, '桌面桥未注入');
  for (const nav of ['首页', '星谷交易', '布谷图鉴']) {
    assert(Array.isArray(report.navs) && report.navs.includes(nav), `导航缺少「${nav}」`);
  }
  assert(report.wikiPortal === true, 'BWiki 只读 Wiki 门户未渲染');
  return `v${report.appVersion}，导航 ${report.navs.length} 项，窗口 ${report.viewport.w}×${report.viewport.h}`;
}

function findInstalledExe(installDir) {
  const direct = join(installDir, `${EXECUTABLE_NAME}.exe`);
  if (existsSync(direct)) return direct;
  const stack = [[installDir, 0]];
  while (stack.length) {
    const [dir, depth] = stack.pop();
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory() && depth < 2) { stack.push([full, depth + 1]); continue; }
      if (e.isFile() && e.name.toLowerCase().endsWith('.exe') && !/^uninstall/i.test(e.name)) return full;
    }
  }
  return '';
}

async function installAndSmoke(installerPath, expectedVersion) {
  assert(existsSync(installerPath), `缺少安装包：${installerPath}`);
  const installDir = join(TMP, `install-${Date.now()}`);
  mkdirSync(installDir, { recursive: true });
  const res = spawnSync(installerPath, ['/S', `/D=${installDir}`], { timeout: 240000, encoding: 'utf8', windowsHide: true });
  if (res.error) throw new Error(`静默安装启动失败：${res.error.message}`);
  assert(res.status === 0, `静默安装失败，退出码 ${res.status}`);
  let exe = '';
  for (let i = 0; i < 25 && !exe; i += 1) {
    exe = findInstalledExe(installDir);
    if (!exe) await new Promise((r) => setTimeout(r, 300));
  }
  assert(exe, `安装目录中未找到可执行文件：${installDir}`);
  const asarDetail = checkAsar(join(dirname(exe), 'resources', 'app.asar'));
  const smokeDetail = runSmoke(exe, expectedVersion);
  try { rmSync(installDir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* 清理失败不影响结果 */ }
  return `${asarDetail}；${smokeDetail}`;
}

async function downloadTo(url, dest) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'xbgd-release-verifier' } });
  assert(res.ok && res.body, `下载失败 HTTP ${res.status}：${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
  return statSync(dest).size;
}

async function ghApi(path) {
  const headers = { 'User-Agent': 'xbgd-release-verifier', Accept: 'application/vnd.github+json' };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) throw new Error(`GitHub API ${path} -> HTTP ${res.status}`);
  return res.json();
}

async function verifyRemote() {
  const version = TAG.replace(/^v/, '');
  const release = await ghApi(`/repos/${REPO}/releases/tags/${encodeURIComponent(TAG)}`);
  const assets = release.assets || [];
  const exeName = `boogo-toolbox-setup-${version}.exe`;
  const exeAsset = assets.find((a) => a.name === exeName);
  const ymlAsset = assets.find((a) => a.name === 'latest.yml');
  const blockmapAsset = assets.find((a) => a.name === `${exeName}.blockmap`);
  assert(!release.draft, 'Release 仍为草稿状态');
  assert(release.tag_name === TAG, `Release 标签不匹配：${release.tag_name}`);
  assert(Boolean(exeAsset) && Boolean(ymlAsset) && Boolean(blockmapAsset), `Release 资源不完整：${assets.map((a) => a.name).join(', ')}`);

  check('Release 元数据与资源列表', () => {
    assert(release.name && release.name.includes(version), `Release 标题未包含版本号：${release.name}`);
    assert(exeAsset.state === 'uploaded' && exeAsset.size > 0, `安装包状态异常：${exeAsset.state}`);
    return `tag=${release.tag_name}，资源 ${exeName} / latest.yml / blockmap`;
  });

  let latest = null;
  await checkAsync('latest.yml 与安装包资源一致', async () => {
    const res = await fetch(ymlAsset.browser_download_url, { redirect: 'follow', headers: { 'User-Agent': 'xbgd-release-verifier' } });
    assert(res.ok, `下载 latest.yml 失败 HTTP ${res.status}`);
    latest = parseLatest(await res.text());
    assert(latest.version === version, `latest.yml 版本不匹配：${latest.version} != ${version}`);
    assert(latest.url === exeName, `latest.yml 文件名不匹配：${latest.url} != ${exeName}`);
    assert(latest.size === exeAsset.size, `latest.yml 大小与资源不一致：${latest.size} != ${exeAsset.size}`);
    const head = await fetch(exeAsset.browser_download_url, { method: 'HEAD', redirect: 'follow', headers: { 'User-Agent': 'xbgd-release-verifier' } });
    assert([200, 206].includes(head.status), `安装包下载地址不可用：HTTP ${head.status}`);
    return `version=${latest.version}，size=${latest.size}，sha512=${latest.sha512.slice(0, 16)}…`;
  });

  if (!WANT_DOWNLOAD && !WANT_INSTALL_SMOKE) return;

  mkdirSync(TMP, { recursive: true });
  const localLatest = join(TMP, 'latest.yml');
  const localExe = join(TMP, exeName);
  await checkAsync('下载安装包并校验 SHA-512', async () => {
    const res = await fetch(ymlAsset.browser_download_url, { redirect: 'follow', headers: { 'User-Agent': 'xbgd-release-verifier' } });
    const text = await res.text();
    writeFileSync(localLatest, text, 'utf8');
    latest = parseLatest(text);
    const size = await downloadTo(exeAsset.browser_download_url, localExe);
    assert(size === latest.size, `下载大小不一致：${size} != ${latest.size}`);
    const sha = await sha512File(localExe);
    assert(sha === latest.sha512, `SHA-512 校验失败：${sha} != ${latest.sha512}`);
    return `${size} 字节，SHA-512 校验通过`;
  });

  if (WANT_INSTALL_SMOKE) {
    await checkAsync('静默安装 GitHub 下载的安装包并启动冒烟', async () => installAndSmoke(localExe, version));
  }
}

async function verifyDist() {
  assert(!TAG, '同时指定了 --dist 与 --tag');
  assert(ROOT_VERSION === DESKTOP_PKG.version, `根 package.json (${ROOT_VERSION}) 与 desktop/package.json (${DESKTOP_PKG.version}) 版本不一致`);
  const version = ROOT_VERSION;
  const exeName = `boogo-toolbox-setup-${version}.exe`;
  const ymlPath = join(DIST, 'latest.yml');
  let latest = null;

  await checkAsync('构建产物与 latest.yml / SHA-512 一致', async () => {
    assert(existsSync(ymlPath), `缺少 latest.yml：${ymlPath}`);
    latest = parseLatest(readFileSync(ymlPath, 'utf8'));
    assert(latest.version === version, `latest.yml 版本不匹配：${latest.version} != ${version}`);
    assert(latest.url === exeName, `latest.yml 文件名不匹配：${latest.url} != ${exeName}`);
    const exePath = join(DIST, exeName);
    assert(existsSync(exePath), `缺少安装包：${exePath}`);
    const stat = statSync(exePath);
    assert(stat.size === latest.size, `安装包大小不匹配：${stat.size} != ${latest.size}`);
    const sha = await sha512File(exePath);
    assert(sha === latest.sha512, `SHA-512 校验失败：${sha} != ${latest.sha512}`);
    assert(existsSync(join(DIST, `${exeName}.blockmap`)), '缺少 blockmap 差量更新索引');
    return `v${version}，${exeName}，${stat.size} 字节`;
  });

  const asarPath = join(DIST, 'win-unpacked', 'resources', 'app.asar');
  check('app.asar 运行时依赖打包检查', () => checkAsar(asarPath));

  if (WANT_SMOKE) {
    const exePath = join(DIST, 'win-unpacked', `${EXECUTABLE_NAME}.exe`);
    check('打包程序启动冒烟（window 加载 / 桌面桥 / 导航 / BWiki / 版本号）', () => runSmoke(exePath, version));
  }
  if (WANT_INSTALL_SMOKE) {
    await checkAsync('静默安装安装包并启动冒烟', async () => installAndSmoke(join(DIST, exeName), version));
  }
}

async function main() {
  console.log(`[verify-release] ${TAG ? `远程标签 ${TAG}（${REPO}）` : `本地构建目录 ${DIST}`}`);
  if (TAG) await verifyRemote();
  else await verifyDist();
}

main().catch((err) => {
  failed += 1;
  console.error('FAIL  ' + err.message);
}).finally(() => {
  if (!KEEP) { try { rmSync(TMP, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ } }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
});
