// 统一 1.5px 线性图标集 + 游戏风格实心手绘图标集，零 Emoji、零外部依赖
import { GAME_ICONS, gameIconSvg } from './icons-game.js';

const PATHS = {
  home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5"/>',
  store: '<path d="M4 9.5V20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9.5"/><path d="M3 9.5 4.8 4h14.4L21 9.5a2.5 2.5 0 0 1-4.5 1.5 2.5 2.5 0 0 1-4.5 0 2.5 2.5 0 0 1-4.5 0A2.5 2.5 0 0 1 3 9.5Z"/><path d="M10 21v-6h4v6"/>',
  book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H19v16H5.5A1.5 1.5 0 0 0 4 21.5Z"/><path d="M4 18.5A1.5 1.5 0 0 1 5.5 17H19"/><path d="M8 8h7M8 11.5h5"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4.5 17 4.5-4.5 3.5 3.5 3-3 4 4"/>',
  link: '<path d="M10 13.5a4 4 0 0 0 5.66 0l2.83-2.83a4 4 0 0 0-5.66-5.66L11.5 6.34"/><path d="M14 10.5a4 4 0 0 0-5.66 0L5.51 13.33a4 4 0 0 0 5.66 5.66l1.33-1.33"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6.5H4c.5-1 2-2.5 2-6.5Z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4.5 4.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4l11-11a2.12 2.12 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4.5 6.5h15M9 6.5V4.5h6v2M6.5 6.5l1 14h9l1-14"/><path d="M10.5 10v7M13.5 10v7"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  external: '<path d="M13.5 4.5H19v5.5M19 4.5l-8 8"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18.5V7.5A1.5 1.5 0 0 1 5.5 6H10"/>',
  upload: '<path d="M12 16V4.5M7.5 9 12 4.5 16.5 9"/><path d="M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3"/>',
  download: '<path d="M12 4.5v11.5M7.5 11.5 12 16l4.5-4.5"/><path d="M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3"/>',
  refresh: '<path d="M19.5 11a7.5 7.5 0 1 0-1.9 6.2"/><path d="M19.5 5.5V11H14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  arrowRight: '<path d="M4.5 12h15M13.5 6l6 6-6 6"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  chevDown: '<path d="m6 9 6 6 6-6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  minimize: '<path d="M5 15.5h14"/>',
  eye: '<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.5"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 6.7A9.6 9.6 0 0 1 12 6.5c6 0 9.5 5.5 9.5 5.5a15 15 0 0 1-3.2 3.8M6.2 8.2A15 15 0 0 0 2.5 12S6 17.5 12 17.5c1.1 0 2.1-.2 3-.6"/>',
  filter: '<path d="M4 6h16l-6 6.5V19l-4 2v-8.5L4 6Z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  tag: '<path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="8" cy="8" r="1.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.5l3.5 2"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>',
  zap: '<path d="M13 3 5.5 13.5H11l-1 7.5 8-11H12l1-7.5Z"/>',
  palette: '<circle cx="12" cy="12" r="8.5"/><circle cx="8.8" cy="10" r="1"/><circle cx="12" cy="7.8" r="1"/><circle cx="15.2" cy="10" r="1"/><path d="M12 20.5c-1.8 0-2.7-1.2-2.1-2.3.5-1-.2-2.2-1.8-2.2H7A3.5 3.5 0 0 1 3.5 12"/>',
  accessibility: '<circle cx="12" cy="5.5" r="1.8"/><path d="M4.5 9.5c2.5.8 5 1.2 7.5 1.2s5-.4 7.5-1.2M12 10.7V14m0 0-3 6.5m3-6.5 3 6.5"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  shield: '<path d="M12 3 5 5.8v5.4c0 4.5 3 7.6 7 9.8 4-2.2 7-5.3 7-9.8V5.8Z"/><path d="m9 12 2 2 4-4"/>',
  video: '<rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="m15.5 10 6-3.5v11l-6-3.5"/>',
  warn: '<path d="M12 4.5 3.5 19h17L12 4.5Z"/><path d="M12 10v3.5M12 16.2h.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/>',
  code: '<path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 5l-3 14"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5Z"/>',
  leaf: '<path d="M5 19c0-7 4-13 14-14 1 9-3 15-11 15"/><path d="M5 19c2.5-4.5 5.5-7.5 9-9.5"/>',
  fish: '<path d="M3.5 12c2.5-4 5.5-6 9-6 3.5 0 6 2.2 8 6-2 3.8-4.5 6-8 6-3.5 0-6.5-2-9-6Z"/><circle cx="15.5" cy="10.6" r="0.9"/><path d="M5.5 9.5 3 7.5M5.5 14.5 3 16.5"/>',
  bowl: '<path d="M4 11h16a8 8 0 0 1-16 0Z"/><path d="M9 7c0-1.5 1-2 1-3M13 7c0-1.5 1-2 1-3"/><path d="M8 20h8"/>',
  chair: '<path d="M6 11V5.5A1.5 1.5 0 0 1 7.5 4h9A1.5 1.5 0 0 1 18 5.5V11"/><path d="M4 11h16v5H4z"/><path d="M6 16v4M18 16v4"/>',
  shirt: '<path d="M8.5 4 4 6.5l2 4 2.5-1.2V20h7V9.3l2.5 1.2 2-4L15.5 4a3.5 3.5 0 0 1-7 0Z"/>',
  users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 5.5a3.5 3.5 0 0 1 0 6.8M18 14.7c2 .7 3.2 2.5 3.5 5.3"/>',
  map: '<path d="m3.5 6 5.5-2 6 2 5.5-2v14l-5.5 2-6-2-5.5 2Z"/><path d="M9 4v14M15 6v14"/>',
  star: '<path d="m12 3.5 2.7 5.5 6 .9-4.35 4.25 1 6L12 17.3l-5.35 2.85 1-6L3.3 9.9l6-.9Z"/>',
  shuffle: '<path d="M4 7h3.5c4.5 0 4.5 10 9 10H20M4 17h3.5c1.5 0 2.5-1 3.3-2.4M13.2 9.4C14 8 15 7 16.5 7H20"/><path d="m17.5 4.5 2.5 2.5-2.5 2.5M17.5 14.5l2.5 2.5-2.5 2.5"/>',
  arrowLeft: '<path d="M19.5 12h-15M10.5 6l-6 6 6 6"/>',
  browser: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 8.5h18"/><circle cx="6.3" cy="6.5" r="0.4"/><circle cx="8.6" cy="6.5" r="0.4"/>',
  maximize: '<rect x="5" y="5" width="14" height="14" rx="1.8"/>',
  restore: '<rect x="4.5" y="8.5" width="11" height="11" rx="1.6"/><path d="M8.5 8.5V6.2A1.7 1.7 0 0 1 10.2 4.5h7.1A1.7 1.7 0 0 1 19 6.2v7.1a1.7 1.7 0 0 1-1.7 1.7h-2.3"/>',
  expandDiag: '<path d="M14 4.5h5.5V10M19.5 4.5 13 11M10 19.5H4.5V14M4.5 19.5 11 13"/>',
  collapseDiag: '<path d="M4.5 4.5 10 10M10 10H5M10 10V5M19.5 19.5 14 14M14 14h5M14 14v5"/>',
  pin: '<path d="M12 17.5V21.5"/><path d="M7.8 3.5h8.4l-1.2 5 2.7 2.6v1.7H6.3v-1.7L9 8.5Z"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2v9.6M14.8 8.4c-.8-.7-1.8-1.1-2.8-1.1-1.8 0-3.2 1.1-3.2 2.6s1.4 2.4 3.2 2.8c1.7.4 3.2 1.1 3.2 2.6s-1.4 2.6-3.2 2.6c-1 0-2-.4-2.8-1.1"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path d="M10.5 18.5h3"/>',
  play: '<path d="M8 5.5 19 12 8 18.5Z"/>',
  move: '<path d="M12 3v18M3 12h18"/><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
};

export function icon(name, size = 18, cls = '') {
  const isGame = typeof document !== 'undefined' && document.documentElement &&
    document.documentElement.dataset.uiStyle === 'game';
  if (isGame && GAME_ICONS[name]) return gameIconSvg(name, size, cls);
  const body = PATHS[name] || PATHS.info;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-ico-name="${name}">${body}</svg>`;
}

// 切换「原版 / 游戏风格」后，把已渲染在页面上的图标同步替换，无需等待整页重绘
export function syncIconsForSkin() {
  const isGame = typeof document !== 'undefined' && document.documentElement &&
    document.documentElement.dataset.uiStyle === 'game';
  document.querySelectorAll('.ico[data-ico-name]').forEach(el => {
    const name = el.dataset.icoName;
    const body = isGame ? GAME_ICONS[name] : null;
    if (body) {
      el.innerHTML = body;
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', 'none');
      el.removeAttribute('stroke-width');
      el.classList.add('ico-solid');
    } else {
      el.innerHTML = PATHS[name] || PATHS.info;
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', 'currentColor');
      el.setAttribute('stroke-width', '1.5');
      el.classList.remove('ico-solid');
    }
  });
}

export const ICON_NAMES = Object.keys(PATHS);
