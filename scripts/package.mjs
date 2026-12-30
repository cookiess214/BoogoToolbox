#!/usr/bin/env node
/**
 * 用户端资源同步与图标生成脚本。
 *
 * 将 assets/ 与 data/ 同步到 desktop/app/，为 index.html 注入桌面端标记与适配脚本，
 * 并生成托盘与应用图标。仅构建只读用户端。
 *
 * 用法：node scripts/package.mjs [--out=<dir>]
 */

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = join(ROOT, 'desktop', 'app');
const DESKTOP_ICONS = join(ROOT, 'desktop', 'icons');

// ---------- 纯 Node PNG 编码（应用与托盘图标，无三方依赖） ----------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = 1 + w * 4;
  const raw = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y += 1) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function makeIcon(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  const bg = [19, 19, 22];
  const accent = [182, 120, 69];
  const outerR = maskable ? size * 0.5 : size * 0.22;
  const gap = size * 0.055;
  const tile = maskable ? size * 0.19 : size * 0.22;
  const step = tile + gap;
  const center = size / 2;
  const opacities = [0.28, 0.55, 0.55, 1.0];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const baseA = Math.max(0, Math.min(1, 0.5 - sdRoundRect(px, py, center, center, size / 2, size / 2, outerR)));
      let r = bg[0], g = bg[1], b = bg[2];
      for (let i = 0; i < 4; i += 1) {
        const cx = center + (i % 2 === 0 ? -step / 2 : step / 2);
        const cy = center + (i < 2 ? -step / 2 : step / 2);
        const a = Math.max(0, Math.min(1, 0.5 - sdRoundRect(px, py, cx, cy, tile / 2, tile / 2, size * 0.04))) * opacities[i];
        r = r * (1 - a) + accent[0] * a;
        g = g * (1 - a) + accent[1] * a;
        b = b * (1 - a) + accent[2] * a;
      }
      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(r);
      buf[idx + 1] = Math.round(g);
      buf[idx + 2] = Math.round(b);
      buf[idx + 3] = Math.round(baseA * 255);
    }
  }
  return encodePng(size, size, buf);
}

function transformHtml(html) {
  let out = html.replace(/<html([^>]*)>/, (match, attrs) => {
    const cleaned = attrs
      .replace(/\s*data-client="[^"]*"/g, '')
      .replace(/\s*data-build-target="[^"]*"/g, '');
    return `<html${cleaned} data-client="desktop" data-build-target="user">`;
  });
  const scriptTag = out.match(/<script type="module" src="\.\/assets\/[^"]+"><\/script>/);
  if (scriptTag) {
    out = out.replace(scriptTag[0], `${scriptTag[0]}\n  <script type="module" src="./assets/client.js"></script>`);
  }
  return out;
}

function parseArgs(argv) {
  let out = DEFAULT_OUT;
  for (const arg of argv) {
    if (arg.startsWith('--out=')) out = resolve(arg.slice('--out='.length));
    else throw new Error(`未知参数：${arg}`);
  }
  return { out };
}

async function main() {
  const { out } = parseArgs(process.argv.slice(2));
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await cp(join(ROOT, 'assets'), join(out, 'assets'), { recursive: true, force: true });
  await cp(join(ROOT, 'data'), join(out, 'data'), { recursive: true, force: true });

  const indexHtml = await readFile(join(ROOT, 'index.html'), 'utf8');
  await writeFile(join(out, 'index.html'), transformHtml(indexHtml), 'utf8');

  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  await writeFile(join(out, 'build-meta.json'), `${JSON.stringify({ version: pkg.version, builtAt: new Date().toISOString() }, null, 2)}\n`, 'utf8');

  await mkdir(DESKTOP_ICONS, { recursive: true });
  await writeFile(join(DESKTOP_ICONS, 'tray.png'), makeIcon(64));
  await writeFile(join(DESKTOP_ICONS, 'app-icon.png'), makeIcon(512));

  console.log(`[package] 用户端 -> ${out}`);
}

main().catch((err) => {
  console.error('[package] 失败:', err);
  process.exitCode = 1;
});
