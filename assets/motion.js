/**
 * 全局动画配置层（motion tokens 注入）
 * - animationsEnabled：动画总开关
 * - motionIntensity：动态强度 simple | standard | rich（控制位移/缩放/回弹幅度）
 * - animationSpeed：速度倍率 0.5 ~ 2（缩放所有 duration）
 * - reduceMotion：减弱动态（默认跟随系统 prefers-reduced-motion，可手动覆盖）
 * 配置持久化 localStorage，全站动画统一读取 CSS 变量，禁止组件写死时长。
 */
(function () {
  'use strict';
  var STORE_KEY = 'xbgd-motion-prefs';
  var DEFAULTS = { enabled: true, intensity: 'standard', speed: 1, reduce: null };

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return Object.assign({}, DEFAULTS, raw);
    } catch (e) { return Object.assign({}, DEFAULTS); }
  }

  var prefs = load();
  var root = document.documentElement;

  function systemReduce() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  function clampSpeed(v) {
    var n = Number(v);
    if (!isFinite(n)) return 1;
    return Math.min(2, Math.max(0.5, n));
  }

  function apply() {
    var reduce = prefs.reduce === null ? systemReduce() : !!prefs.reduce;
    var enabled = prefs.enabled && !reduce;
    root.dataset.motionEnabled = String(enabled);
    root.dataset.motionIntensity = prefs.intensity;
    root.dataset.motionReduce = String(reduce);
    root.style.setProperty('--motion-speed', String(clampSpeed(prefs.speed)));
  }

  window.MotionPrefs = {
    get: function () { return Object.assign({}, prefs, { reduceEffective: prefs.reduce === null ? systemReduce() : !!prefs.reduce }); },
    set: function (patch) {
      Object.assign(prefs, patch);
      if (patch.speed !== undefined) prefs.speed = clampSpeed(patch.speed);
      try { localStorage.setItem(STORE_KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ }
      apply();
      document.dispatchEvent(new CustomEvent('motionprefschange', { detail: this.get() }));
    },
    reset: function () { this.set({ enabled: true, intensity: 'standard', speed: 1, reduce: null }); },
  };

  // 跟随系统减少动态偏好（未手动设置时）
  try {
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', function () {
      if (prefs.reduce === null) apply();
    });
  } catch (e) { /* ignore */ }

  apply();
})();

/**
 * 细线滑动条弹簧加粗：默认 3.5px 细线常显，鼠标贴近滚动边缘（12px 内）或滚动该容器时
 * 由阻尼弹簧逐帧驱动 --sb-border / --sb-alpha / --sb-glow-spread，出现超调与回弹，
 * 而不是线性 or 单次 ease 过渡；仅作用于真正溢出的滚动容器。
 */
(function () {
  'use strict';
  var NEAR_PX = 12;
  var K = 300, C = 15; // 欠阻尼弹簧：约 20% 超调，0.5s 左右收束
  var active = null;
  var springs = new Map();
  var raf = 0, lastFrame = 0;
  var scrollTimer = null;
  var pointerInside = false;
  var pointerScroller = null;
  var lastX = -9999, lastY = -9999;

  function paint(el, x) {
    var t = Math.max(-0.05, Math.min(1.3, x));
    var border = Math.max(0, 3.5 * (1 - t));
    var alpha = Math.max(0.42, Math.min(0.86, 0.42 + 0.36 * t));
    var glow = Math.max(0, (t - 0.35) * 3.2);
    el.style.setProperty('--sb-border', border.toFixed(2) + 'px');
    el.style.setProperty('--sb-alpha', alpha.toFixed(3));
    el.style.setProperty('--sb-glow-spread', glow.toFixed(2) + 'px');
  }
  function tick(now) {
    var dt = lastFrame ? Math.min(0.032, (now - lastFrame) / 1000) : 0.016;
    lastFrame = now;
    var moving = false;
    springs.forEach(function (s, el) {
      var accel = K * (s.target - s.x) - C * s.v;
      s.v += accel * dt;
      s.x += s.v * dt;
      paint(el, s.x);
      if (Math.abs(s.target - s.x) < 0.002 && Math.abs(s.v) < 0.01) {
        s.x = s.target; s.v = 0;
        paint(el, s.target);
        el.dataset.sbX = String(s.target);
        springs.delete(el);
      } else moving = true;
    });
    raf = moving ? requestAnimationFrame(tick) : 0;
    if (!moving) lastFrame = 0;
  }
  function springTo(el, target) {
    if (!el) return;
    var s = springs.get(el) || { x: Number(el.dataset.sbX || 0), v: 0, target: target };
    s.target = target;
    springs.set(el, s);
    if (!raf) { lastFrame = 0; raf = requestAnimationFrame(tick); }
  }
  function fadeOut(el) {
    if (!el) return;
    el.classList.remove('sb-near');
    springTo(el, 0);
  }
  function clearNear() {
    if (active) fadeOut(active);
    active = null;
  }
  function setNear(el) {
    if (active === el) return;
    var prev = active;
    active = el || null;
    if (prev && prev !== active) fadeOut(prev);
    if (active) {
      active.classList.add('sb-near');
      springTo(active, 1);
    }
  }
  function axes(el) {
    if (!el || el.nodeType !== 1) return null;
    // 表单控件与极小容器不参与弹簧滑动条，避免窄栏/胶囊出现错位滚动条
    if (el.matches('input, textarea, select, button, option')) return null;
    if (el.clientWidth < 80 || el.clientHeight < 60) return null;
    var st = getComputedStyle(el);
    var oy = st.overflowY, ox = st.overflowX;
    var y = (oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 8;
    var x = (ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 8;
    return y || x ? { y: y, x: x } : null;
  }
  function findScroller(target) {
    var el = target && target.nodeType === 1 ? target : null;
    while (el && el !== document.documentElement && el !== document.body) {
      if (axes(el)) return el;
      el = el.parentElement;
    }
    return null;
  }
  function nearEdge(el, x, y) {
    var a = axes(el);
    if (!a) return false;
    var r = el.getBoundingClientRect();
    return (a.y && r.right - x >= -6 && r.right - x <= NEAR_PX) ||
           (a.x && r.bottom - y >= -6 && r.bottom - y <= NEAR_PX);
  }

  window.addEventListener('pointermove', function (e) {
    lastX = e.clientX; lastY = e.clientY;
    if (e.pointerType === 'touch') { pointerInside = false; pointerScroller = null; clearNear(); return; }
    pointerInside = true;
    var el = findScroller(e.target);
    pointerScroller = el;
    setNear(el && nearEdge(el, e.clientX, e.clientY) ? el : null);
  }, { passive: true });

  document.addEventListener('mouseleave', function () { pointerInside = false; pointerScroller = null; clearNear(); });

  window.addEventListener('scroll', function (e) {
    var el = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!el || !axes(el) || !pointerInside || pointerScroller !== el) return;
    setNear(el);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      if (active === el && !nearEdge(el, lastX, lastY)) clearNear();
    }, 220);
  }, { passive: true, capture: true });
})();

/**
 * 手机/安卓图鉴双栏：小窗口使用窄竖列侧栏，向下滚动时进一步收紧可见高度，
 * 仍可纵向滚动切换条目，不弹出横向横幅（桌面宽屏双栏不受影响）。
 */
(function () {
  'use strict';
  var THRESHOLD = 72;
  var last = false;
  function paintCompact(compact) {
    document.querySelectorAll('.wk-split-side').forEach(function (side) {
      side.classList.toggle('is-compact', compact);
      var list = side.querySelector('.wk-split-list');
      if (!list) return;
      if (compact) {
        var active = side.querySelector('.wk-split-item.is-active');
        if (active) {
          list.scrollTop = Math.max(0, active.offsetTop - (list.clientHeight - active.offsetHeight) / 2);
        }
      } else list.scrollTop = 0;
    });
  }
  function syncCompact() {
    var main = document.querySelector('#main') || document.querySelector('.main');
    var compact = Boolean(main && main.scrollTop > THRESHOLD);
    if (compact === last) return;
    last = compact;
    paintCompact(compact);
  }
  window.addEventListener('scroll', syncCompact, { passive: true, capture: true });
  document.addEventListener('hashchange', function () {
    last = false;
    paintCompact(false);
    setTimeout(syncCompact, 280);
  });
})();
