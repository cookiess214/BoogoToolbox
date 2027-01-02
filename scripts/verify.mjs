#!/usr/bin/env node
/**
 * 最小回归检查（零依赖，Node 内置模块）：npm test
 * 校验用户端构建产物、默认配置与 BWiki 图鉴集成代码是否完整。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmpRoot = join(ROOT, '.verify-tmp');
const out = join(tmpRoot, 'user-app');
rmSync(tmpRoot, { recursive: true, force: true });
mkdirSync(tmpRoot, { recursive: true });

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}\n      ${err.message}`);
  }
}
const read = (file) => readFileSync(file, 'utf8');

execFileSync(process.execPath, [join(ROOT, 'scripts', 'package.mjs'), `--out=${out}`], { stdio: 'pipe' });

check('1. 用户端构建成功且产物结构完整', () => {
  assert.ok(existsSync(join(out, 'index.html')));
  assert.ok(existsSync(join(out, 'assets', 'user', 'user.js')));
  assert.ok(existsSync(join(out, 'assets', 'client.js')));
  assert.ok(existsSync(join(out, 'data', 'config.json')));
  assert.ok(existsSync(join(out, 'data', 'shop-snapshot.json')));
  const entries = readdirSync(join(out, 'assets')).sort();
  assert.deepEqual(entries, ['client.js', 'data.js', 'icons-game.js', 'icons.js', 'img', 'img-white.js', 'motion.js', 'skin-boot.js', 'skin-game.css', 'store.js', 'styles.css', 'user', 'wiki.css']);
  const html = read(join(out, 'index.html'));
  assert.ok(html.includes('data-client="desktop"'));
  assert.ok(html.includes('data-build-target="user"'));
  assert.ok(html.includes('./assets/user/user.js'));
  assert.ok(html.includes('./assets/client.js'));
});

check('2. 默认配置包含格连商店与 BWiki 图鉴入口', () => {
  const cfg = JSON.parse(read(join(out, 'data', 'config.json')));
  assert.ok(cfg.nav.some((n) => n.id === 'shop'));
  assert.ok(cfg.nav.some((n) => n.id === 'wiki'));
  assert.ok(cfg.sections.wiki && cfg.sections.wiki.url.includes('wiki.biligame.com/xbgd/'));
  assert.ok(cfg.links.some((l) => l.url.includes('wiki.biligame.com/xbgd/')));
});

check('3. 只读 Wiki 页面系统（门户 / 搜索 / 文章 / 原站窗口）完整接入', () => {
  const html = read(join(out, 'index.html'));
  assert.ok(html.includes('./assets/wiki.css'));
  const userJs = read(join(out, 'assets', 'user', 'user.js'));
  assert.ok(userJs.includes("from './wiki.js'"));
  assert.ok(userJs.includes('parseWikiRoute(') && userJs.includes('mountWiki('));
  const wikiJs = read(join(out, 'assets', 'user', 'wiki.js'));
  assert.ok(wikiJs.includes('api.php') && wikiJs.includes("'origin', '*'") || wikiJs.includes('origin'));
  assert.ok(wikiJs.includes('attachShadow'));
  assert.ok(wikiJs.includes('data-wiki-search-form'));
  assert.ok(wikiJs.includes('wiki-site-frame'));
  assert.ok(wikiJs.includes('openLightbox'));
  assert.ok(wikiJs.includes('data-wiki-origin'));
  assert.ok(wikiJs.includes('data-wiki-back'), 'Wiki 顶部栏应提供返回按钮');
  assert.ok(wikiJs.includes('extractCodex') && wikiJs.includes('wk-codex'), '应将 BWiki 交互图鉴转为可点击筛选视图');
  assert.ok(wikiJs.includes('extractFriendCodex') && wikiJs.includes('renderIconCatalog') && wikiJs.includes('wiki-interactive-note'), '应支持友邻图鉴、图标网格与交互提示回退');
  assert.ok(wikiJs.includes('.xbgd-it') && wikiJs.includes('.xbgd-icon'), '应为无内联样式的原站物品模板提供样式');
  assert.ok(!/action=edit|veaction=edit/.test(wikiJs.replace(/action=\(edit\|history\|purge\)/g, '')));
  const wikiCss = read(join(out, 'assets', 'wiki.css'));
  assert.ok(wikiCss.includes('.wk-hero') && wikiCss.includes('@media (max-width: 720px)'));
  assert.ok(wikiCss.includes('.wk-back') && wikiCss.includes('--wk-bar-1'), 'Wiki 应使用 BWiki 棕金奶油主题并包含返回按钮样式');
});

check('4. 桌面宿主支持 BWiki 内嵌会话、无边框窗口与手动更新', () => {
  const mainSrc = read(join(ROOT, 'desktop', 'main.cjs'));
  assert.ok(mainSrc.includes('setupWikiEmbedSession'));
  assert.ok(mainSrc.includes('openWikiPopup'));
  assert.ok(mainSrc.includes('frame: false'), '桌面主窗口应使用无边框 + 自绘控制');
  assert.ok(mainSrc.includes('autoUpdater.autoDownload = false'), '更新应改为手动确认后下载');
  assert.ok(mainSrc.includes("ipcMain.handle('update:download'"));
  assert.ok(mainSrc.includes("ipcMain.handle('window:maximize-toggle'"));
  const preloadSrc = read(join(ROOT, 'desktop', 'preload.cjs'));
  assert.ok(preloadSrc.includes('onUpdateState'));
  assert.ok(preloadSrc.includes('getAppVersion'));
  assert.ok(preloadSrc.includes('toggleMaximize'));
  assert.ok(preloadSrc.includes('downloadUpdate'));
});

rmSync(tmpRoot, { recursive: true, force: true });

if (failed > 0) process.exitCode = 1;
console.log(failed === 0 ? '\nAll checks passed' : `\n${failed} check(s) failed`);
