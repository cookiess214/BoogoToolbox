// 星海地图：鼠标/触屏拖动、滚轮与双指缩放、非线性回弹动画
const MIN_SCALE = 0.85;
const MAX_SCALE = 3.4;
const SETTLE_EASE = 'cubic-bezier(.22, 1.22, .36, 1)';

export function mountMapPanZoom(mapEl) {
  if (!mapEl) return () => {};
  const canvas = mapEl.querySelector('[data-map-canvas]');
  if (!canvas) return () => {};

  let scale = 1, tx = 0, ty = 0;
  let dragging = false, moved = false;
  let startX = 0, startY = 0, startTx = 0, startTy = 0;
  let lastDragAt = 0;
  const pointers = new Map();
  let pinch = null;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function constrain() {
    const w = mapEl.clientWidth || 1, h = mapEl.clientHeight || 1;
    const maxX = w * Math.max(0, scale - 1) / 2 + w * 0.22;
    const maxY = h * Math.max(0, scale - 1) / 2 + h * 0.22;
    tx = clamp(tx, -maxX, maxX);
    ty = clamp(ty, -maxY, maxY);
  }

  function apply(animate = false, duration = 380) {
    constrain();
    canvas.style.transition = animate
      ? `transform ${duration}ms ${SETTLE_EASE}`
      : 'none';
    canvas.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    mapEl.dataset.zoom = String(Math.round(scale * 100) / 100);
  }

  function zoomAt(nextScale, clientX, clientY, animate = true) {
    const rect = mapEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const px = (clientX ?? cx) - cx;
    const py = (clientY ?? cy) - cy;
    const target = clamp(nextScale, MIN_SCALE, MAX_SCALE);
    if (Math.abs(target - scale) < 0.001) return;
    tx += (scale - target) * px;
    ty += (scale - target) * py;
    scale = target;
    apply(animate, 300);
  }

  function reset(animate = true) {
    scale = 1; tx = 0; ty = 0;
    apply(animate, 460);
  }

  function pinchSnapshot() {
    const pts = [...pointers.values()];
    if (pts.length < 2) return null;
    const [a, b] = pts;
    const rect = mapEl.getBoundingClientRect();
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      scale, tx, ty,
      midX: (a.x + b.x) / 2 - (rect.left + rect.width / 2),
      midY: (a.y + b.y) / 2 - (rect.top + rect.height / 2),
    };
  }

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest('[data-map-zoom]')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { mapEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (pointers.size === 2) {
      dragging = false;
      pinch = pinchSnapshot();
      mapEl.classList.remove('is-panning');
      return;
    }
    if (pointers.size !== 1) return;
    dragging = true;
    moved = false;
    startX = e.clientX; startY = e.clientY;
    startTx = tx; startTy = ty;
    canvas.style.transition = 'none';
  }

  function onPointerMove(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size >= 2) {
      const snap = pinch || pinchSnapshot();
      const cur = pinchSnapshot();
      if (snap && cur) {
        const nextScale = clamp(snap.scale * (cur.dist / snap.dist), MIN_SCALE, MAX_SCALE);
        // 以双指中点为锚点同步缩放与平移
        tx = snap.tx + (snap.scale - nextScale) * snap.midX + (cur.midX - snap.midX);
        ty = snap.ty + (snap.scale - nextScale) * snap.midY + (cur.midY - snap.midY);
        scale = nextScale;
        apply(false);
      }
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) > 4) {
      moved = true;
      mapEl.classList.add('is-panning');
    }
    if (moved) {
      tx = startTx + dx;
      ty = startTy + dy;
      apply(false);
    }
  }

  function onPointerUp(e) {
    pointers.delete(e.pointerId);
    try { mapEl.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (pointers.size < 2) pinch = null;
    if (moved) lastDragAt = Date.now();
    dragging = false;
    mapEl.classList.remove('is-panning');
    if (pointers.size === 1) {
      const [rest] = [...pointers.values()];
      startX = rest.x; startY = rest.y; startTx = tx; startTy = ty;
      dragging = true;
    }
    if (moved) apply(true, 260);
    moved = false;
  }

  // 拖动结束后抑制合成 click，避免松手误选岛屿
  function onClickCapture(e) {
    if (Date.now() - lastDragAt < 260) {
      e.preventDefault();
      e.stopPropagation();
      lastDragAt = 0;
    }
  }

  function onWheel(e) {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.035 : 0.0016));
    zoomAt(scale * factor, e.clientX, e.clientY, true);
  }

  function onDblClick(e) {
    if (e.target.closest('[data-map-zoom]')) return;
    if (scale > 1.35) reset(true);
    else zoomAt(2, e.clientX, e.clientY, true);
  }

  function onControlClick(e) {
    const btn = e.target.closest('[data-map-zoom]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const act = btn.dataset.mapZoom;
    if (act === 'in') zoomAt(scale * 1.28, undefined, undefined, true);
    else if (act === 'out') zoomAt(scale / 1.28, undefined, undefined, true);
    else if (act === 'reset') reset(true);
  }

  mapEl.addEventListener('pointerdown', onPointerDown);
  mapEl.addEventListener('pointermove', onPointerMove);
  mapEl.addEventListener('pointerup', onPointerUp);
  mapEl.addEventListener('pointercancel', onPointerUp);
  mapEl.addEventListener('click', onClickCapture, true);
  mapEl.addEventListener('wheel', onWheel, { passive: false });
  mapEl.addEventListener('dblclick', onDblClick);
  mapEl.addEventListener('click', onControlClick);

  apply(false);

  return () => {
    mapEl.removeEventListener('pointerdown', onPointerDown);
    mapEl.removeEventListener('pointermove', onPointerMove);
    mapEl.removeEventListener('pointerup', onPointerUp);
    mapEl.removeEventListener('pointercancel', onPointerUp);
    mapEl.removeEventListener('click', onClickCapture, true);
    mapEl.removeEventListener('wheel', onWheel);
    mapEl.removeEventListener('dblclick', onDblClick);
    mapEl.removeEventListener('click', onControlClick);
  };
}
