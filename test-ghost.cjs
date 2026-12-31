#!/usr/bin/env node
// 生成幽灵像素测试图：白底 + 中央深色物体 + 黑色 alpha~20 幽灵点阵
const { deflateSync } = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const W = 64, H = 64;
const crcTable = [];
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y += 1) {
  const row = y * (1 + W * 4);
  raw[row] = 0;
  for (let x = 0; x < W; x += 1) {
    const o = row + 1 + x * 4;
    const inObj = x >= 20 && x < 44 && y >= 20 && y < 44;
    const ghost = (x % 5 === 2 && y % 5 === 2) && !inObj;
    if (inObj) { raw[o] = 60; raw[o + 1] = 40; raw[o + 2] = 20; raw[o + 3] = 255; }
    else if (ghost) { raw[o] = 0; raw[o + 1] = 0; raw[o + 2] = 0; raw[o + 3] = 20; }
    else { raw[o] = 250; raw[o + 1] = 248; raw[o + 2] = 244; raw[o + 3] = 255; }
  }
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = process.argv[2] || path.join(__dirname, 'desktop', 'app', 'test-ghost.png');
fs.writeFileSync(out, png);
console.log('written:', out, png.length, 'bytes');
