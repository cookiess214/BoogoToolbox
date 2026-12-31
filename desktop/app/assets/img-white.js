/**
 * 外部图片去白底（融入暖米色 UI）
 * - 优先 Canvas 泛洪填充：仅移除与图片边缘连通的近白像素，保留角色内部高光；边缘轻微羽化
 * - 处理结果按 URL 缓存到 Cache Storage，跨会话复用；设置页可一键清理
 * - CORS 受限 / 不支持 Canvas / 解码失败时，自动回退 CSS mix-blend-mode: multiply
 * - IntersectionObserver 惰性处理：只有滚动进入视口的图片才做像素运算，避免长列表卡顿
 */
(function () {
  'use strict';
  var CACHE_NAME = 'xbgd-img-white-v2';
  var WHITE_THRESHOLD = 242;
  var MAX_DIM = 800;
  var MAX_CONCURRENT = 2;
  var io = null;
  var running = 0;
  var queue = [];

  function cacheStore() {
    try { return window.caches ? window.caches.open(CACHE_NAME) : null; } catch (e) { return null; }
  }

  function markCss(img) {
    img.dataset.imgWhite = 'css';
    img.classList.remove('img-white-pending');
    img.classList.add('img-white-css');
  }

  function markDone(img, objectUrl) {
    img.dataset.imgWhite = 'done';
    img.classList.remove('img-white-pending');
    img.classList.add('img-white-done');
    img.src = objectUrl;
  }

  function fetchBlob(url) {
    return fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer', credentials: 'omit' })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.blob(); });
  }

  function decodeBlob(blob) {
    if (window.createImageBitmap) {
      return createImageBitmap(blob).then(function (bmp) { return { source: bmp, w: bmp.width, h: bmp.height, revoke: null }; });
    }
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () { resolve({ source: img, w: img.naturalWidth, h: img.naturalHeight, revoke: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
      img.src = url;
    });
  }

  // 泛洪填充：从四边出发移除与边缘连通的近白像素，边缘半透明羽化
  function whiten(canvas) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return false;
    var w = canvas.width;
    var h = canvas.height;
    var data = ctx.getImageData(0, 0, w, h);
    var px = data.data;
    // 快速路径：源图四角大多已透明（真透明 PNG），无需任何处理
    var corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + w - 1) * 4];
    var transparentCorners = 0;
    for (var ci = 0; ci < 4; ci += 1) if (px[corners[ci] + 3] < 40) transparentCorners += 1;
    if (transparentCorners >= 3) return true;
    var visited = new Uint8Array(w * h);
    var stack = [];
    function nearWhite(i) {
      var o = i * 4;
      return px[o] >= WHITE_THRESHOLD && px[o + 1] >= WHITE_THRESHOLD && px[o + 2] >= WHITE_THRESHOLD;
    }
    var x, y;
    for (x = 0; x < w; x += 1) { stack.push(x); stack.push((h - 1) * w + x); }
    for (y = 0; y < h; y += 1) { stack.push(y * w); stack.push(y * w + w - 1); }
    while (stack.length) {
      var i = stack.pop();
      if (i < 0 || i >= w * h || visited[i] || !nearWhite(i)) continue;
      visited[i] = 1;
      px[i * 4 + 3] = 0;
      var ix = i % w;
      if (ix > 0) stack.push(i - 1);
      if (ix < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w);
      if (i < w * (h - 1)) stack.push(i + w);
    }
    var out = ctx.createImageData(w, h);
    out.data.set(px);
    for (var j = 0; j < w * h; j += 1) {
      if (visited[j] || px[j * 4 + 3] === 0) continue;
      // 幽灵像素（不可见的黑点、alpha 极低）不羽化，避免被显形为噪点
      if (px[j * 4 + 3] < 100) continue;
      var jx = j % w;
      var edge = (jx > 0 && px[(j - 1) * 4 + 3] === 0)
        || (jx < w - 1 && px[(j + 1) * 4 + 3] === 0)
        || (j >= w && px[(j - w) * 4 + 3] === 0)
        || (j < w * (h - 1) && px[(j + w) * 4 + 3] === 0);
      if (edge) out.data[j * 4 + 3] = 190;
    }
    ctx.putImageData(out, 0, 0);
    return true;
  }

  function canvasBlob(canvas) {
    return new Promise(function (resolve, reject) {
      try {
        canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('toBlob failed')); }, 'image/png');
      } catch (e) { reject(e); }
    });
  }

  function pump() {
    while (running < MAX_CONCURRENT && queue.length) {
      var job = queue.shift();
      running += 1;
      process(job.img, job.src).catch(function () { }).then(function () {
        running -= 1;
        pump();
      });
    }
  }

  function enqueue(img, src) {
    if (!src) { markCss(img); return; }
    queue.push({ img: img, src: src });
    pump();
  }

  function process(img, src) {
    var store = cacheStore();
    var cached = store ? store.then(function (c) { return c.match(src); }) : Promise.resolve(null);
    return cached.catch(function () { return null; }).then(function (hit) {
      if (hit) return hit.blob();
      return fetchBlob(src).then(function (blob) {
        return decodeBlob(blob).then(function (dec) {
          var scale = Math.min(1, MAX_DIM / Math.max(dec.w, dec.h));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(dec.w * scale));
          canvas.height = Math.max(1, Math.round(dec.h * scale));
          var ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('no 2d context');
          ctx.drawImage(dec.source, 0, 0, canvas.width, canvas.height);
          if (dec.revoke) URL.revokeObjectURL(dec.revoke);
          if (!whiten(canvas)) throw new Error('whiten failed');
          return canvasBlob(canvas).then(function (outBlob) {
            if (store && outBlob) {
              try { store.then(function (c) { c.put(src, new Response(outBlob.slice(0), { headers: { 'Content-Type': 'image/png' } })); }); } catch (e) { /* ignore */ }
            }
            return outBlob;
          });
        });
      });
    }).then(function (blob) {
      if (!document.contains(img)) return;
      markDone(img, URL.createObjectURL(blob));
    }).catch(function () {
      if (document.contains(img)) markCss(img);
    });
  }

  function enhance(img) {
    if (!img || img.dataset.imgWhite) return;
    var src = img.currentSrc || img.getAttribute('src') || '';
    if (!/^https?:/i.test(src)) { markCss(img); return; }
    img.dataset.imgWhite = 'pending';
    img.classList.add('img-white-pending');
    if (!('IntersectionObserver' in window)) { enqueue(img, src); return; }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          io.unobserve(en.target);
          enqueue(en.target, en.target.currentSrc || en.target.getAttribute('src') || '');
        });
      }, { rootMargin: '160px' });
    }
    io.observe(img);
  }

  function clearCache() {
    try {
      if (!window.caches) return Promise.resolve(false);
      return window.caches.delete(CACHE_NAME).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  window.ImgWhite = { enhance: enhance, clearCache: clearCache };
})();
