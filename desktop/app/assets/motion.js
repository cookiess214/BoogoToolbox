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
