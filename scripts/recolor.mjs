#!/usr/bin/env node
// 暖棕/金色系 → 冷蓝灰系 程序化色相迁移（保持明度/明暗结构；绿=成功、红=危险 语义色保留）
// 用法: node recolor.mjs <file...>
import fs from 'node:fs';

function hexToRgb(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return [h, s, l];
}
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
}
const HUE_TARGET = 217;   // 冷蓝
const HUE_LO = 15, HUE_HI = 75; // 暖橙/金/棕区间
const WARM_RGB_LO = 15, WARM_RGB_HI = 75;
function isWarmHue(h) { return h >= HUE_LO && h <= HUE_HI; }
function isWarmRgb(r, g, b) {
  const [h] = rgbToHsl(r, g, b);
  if (!isWarmHue(h)) return false;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return mx - mn > 8; // 有明显色度才迁移
}
function mapHex(h) {
  const [r, g, b] = hexToRgb(h);
  if (!isWarmRgb(r, g, b)) return null;
  const [hh, s, l] = rgbToHsl(r, g, b);
  const ns = Math.min(s * 0.62, 0.85);
  const [nr, ng, nb] = hslToRgb(HUE_TARGET, ns, l);
  return '#' + [nr, ng, nb].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function mapRgba(m) {
  const inner = m.match(/rgba?\(([^)]+)\)/)[1];
  const parts = inner.split(',').map((x) => x.trim());
  const r = +parts[0], g = +parts[1], b = +parts[2], a = parts[3];
  if (!isWarmRgb(r, g, b)) return null;
  const [hh, s, l] = rgbToHsl(r, g, b);
  const ns = Math.min(s * 0.62, 0.85);
  const [nr, ng, nb] = hslToRgb(HUE_TARGET, ns, l);
  return `rgba(${nr}, ${ng}, ${nb}, ${a})`;
}

let total = 0;
for (const file of process.argv.slice(2)) {
  let t = fs.readFileSync(file, 'utf8');
  t = t.replace(/#[0-9a-fA-F]{6}\b/g, (m) => { const out = mapHex(m.toLowerCase()); if (out) { total += 1; return out; } return m; });
  t = t.replace(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*[\d.]+\s*\)/g, (m) => { const out = mapRgba(m); if (out) { total += 1; return out; } return m; });
  fs.writeFileSync(file, t, 'utf8');
}
console.log('recolored tokens:', total);
