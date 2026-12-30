// 共享配置内核：默认配置 + 本地覆盖 + 跨窗口实时同步
export const STORAGE_KEY = 'xbgd-toolbox-config-v1';
export const SYNC_EVENT = 'xbgd-toolbox:config';
export const BASE_CONFIG_URL = './data/config.json';

const TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
const channel = 'BroadcastChannel' in window ? new BroadcastChannel(SYNC_EVENT) : null;
const listeners = new Set();
let baseConfig = null;
let currentConfig = null;

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

export function safeUrl(url, allowImageData = false) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(\.\/|\.\.\/|#)/.test(s)) return s;
  if (allowImageData && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  return '';
}

export function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function isPlainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(base, override) {
  if (Array.isArray(override)) return structuredClone(override);
  if (!isPlainObject(base) || !isPlainObject(override)) return structuredClone(override ?? base);
  const out = structuredClone(base);
  for (const [key, value] of Object.entries(override)) {
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? deepMerge(out[key], value) : structuredClone(value);
  }
  return out;
}

export function normalizeConfig(raw) {
  const cfg = isPlainObject(raw) ? structuredClone(raw) : {};
  cfg.schemaVersion = 1;
  cfg.updatedAt = cfg.updatedAt || new Date().toISOString();
  cfg.brand = isPlainObject(cfg.brand) ? cfg.brand : {};
  cfg.brand.name = String(cfg.brand.name || '星布谷地攻略工具箱');
  cfg.brand.subtitle = String(cfg.brand.subtitle || '');
  cfg.brand.footer = String(cfg.brand.footer || '');
  cfg.theme = ['light', 'dark', 'auto'].includes(cfg.theme) ? cfg.theme : 'light';
  cfg.nav = Array.isArray(cfg.nav) ? cfg.nav.filter((n) => n && n.id) : [];
  cfg.home = isPlainObject(cfg.home) ? cfg.home : {};
  cfg.sections = isPlainObject(cfg.sections) ? cfg.sections : {};
  cfg.guides = Array.isArray(cfg.guides) ? cfg.guides : [];
  cfg.images = Array.isArray(cfg.images) ? cfg.images : [];
  cfg.links = Array.isArray(cfg.links) ? cfg.links : [];
  cfg.shopSource = isPlainObject(cfg.shopSource) ? cfg.shopSource : {};
  cfg.shopSource.mode = cfg.shopSource.mode === 'custom' ? 'custom' : 'snapshot';
  cfg.shopSource.url = safeUrl(cfg.shopSource.url) || '';
  return cfg;
}

export function applyTheme(theme) {
  const resolved = theme === 'auto'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export async function loadConfig() {
  try {
    const res = await fetch(BASE_CONFIG_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    baseConfig = normalizeConfig(await res.json());
  } catch (err) {
    console.warn('[store] 默认配置加载失败，使用内置最小配置', err);
    baseConfig = normalizeConfig({});
  }
  let local = null;
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (text) local = JSON.parse(text);
  } catch (err) {
    console.warn('[store] 本地配置读取失败', err);
  }
  currentConfig = local ? normalizeConfig(deepMerge(baseConfig, local)) : baseConfig;
  applyTheme(currentConfig.theme);
  return currentConfig;
}

export function getConfig() {
  return currentConfig;
}

export function getBaseConfig() {
  return baseConfig;
}

export function hasLocalOverride() {
  try {
    return Boolean(localStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

function emit(config, source) {
  currentConfig = config;
  for (const fn of listeners) {
    try { fn({ config, source }); } catch (err) { console.error('[store] 订阅回调异常', err); }
  }
}

export function saveConfig(next, { source = 'local' } = {}) {
  const config = normalizeConfig({ ...next, updatedAt: new Date().toISOString() });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    console.error('[store] 保存失败，可能超出浏览器存储配额', err);
    throw new Error('保存失败：本地存储空间不足，请压缩图片或减少内容');
  }
  applyTheme(config.theme);
  emit(config, source);
  if (channel) {
    try { channel.postMessage({ type: 'config', sender: TAB_ID, config }); } catch { /* ignore */ }
  }
  return config;
}

export function resetConfig() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  const config = normalizeConfig(baseConfig);
  applyTheme(config.theme);
  emit(config, 'reset');
  if (channel) {
    try { channel.postMessage({ type: 'reset', sender: TAB_ID }); } catch { /* ignore */ }
  }
  return config;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function startSync() {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue) {
      if (e.key === STORAGE_KEY && !e.newValue) {
        emit(normalizeConfig(baseConfig), 'reset');
      }
      return;
    }
    try {
      emit(normalizeConfig(JSON.parse(e.newValue)), 'storage');
    } catch { /* ignore */ }
  });

  window.addEventListener(SYNC_EVENT, (e) => {
    if (e.detail && e.detail.config) emit(normalizeConfig(e.detail.config), 'same-tab');
  });

  if (channel) {
    channel.onmessage = (e) => {
      const msg = e.data || {};
      if (msg.sender === TAB_ID) return;
      if (msg.type === 'reset') emit(normalizeConfig(baseConfig), 'reset');
      else if (msg.type === 'config' && msg.config) emit(normalizeConfig(msg.config), 'channel');
    };
  }
}

export function exportConfigText(config = currentConfig) {
  return JSON.stringify(config, null, 2);
}

export function parseConfigText(text) {
  const parsed = JSON.parse(text);
  if (!isPlainObject(parsed)) throw new Error('配置必须是 JSON 对象');
  return normalizeConfig(parsed);
}

export function toast(message, tone = 'neutral') {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-host';
    host.className = 'toast-host';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${tone}`;
  el.textContent = message;
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  setTimeout(() => {
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 220);
  }, 2400);
}

export function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return Promise.resolve(ok);
}
