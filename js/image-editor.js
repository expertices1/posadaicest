import { centered, coverPlacement, drawPhoto } from './compositor.js';
import { clamp, clearCanvas, limitSize, loadImage, prefersSmallCanvases } from './utils.js';

export async function decodeLocalImage(file) {
  const url = URL.createObjectURL(file);
  let image;
  let canvas;
  try {
    image = await loadImage(url);
    const small = prefersSmallCanvases();
    const { width, height } = limitSize(image.naturalWidth, image.naturalHeight,
      small ? 9_000_000 : 16_000_000, small ? 4096 : 6000);
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas no disponible');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    return canvas;
  } catch (error) {
    if (canvas) clearCanvas(canvas);
    throw error;
  } finally {
    image?.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

export function zoomAround(transform, zoom, from, to = from) {
  const factor = zoom / transform.zoom;
  return {
    zoom,
    x: to.x + (transform.x - from.x) * factor,
    y: to.y + (transform.y - from.y) * factor,
  };
}

export function createEditor({ preview, viewfinder, source, ratio, onZoom }) {
  let transform = centered();
  let repaint = 0;
  let pendingGesture = null;
  const pointers = new Map();
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const context = preview.getContext('2d');
  if (!context) throw new Error('Canvas no disponible');

  function paint() {
    repaint = 0;
    if (!viewfinder.clientWidth || !viewfinder.clientHeight) return;
    const density = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(viewfinder.clientWidth * density);
    const height = Math.round(viewfinder.clientHeight * density);
    if (preview.width !== width) preview.width = width;
    if (preview.height !== height) preview.height = height;
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    drawPhoto(context, source, width, height, ratio, transform);
  }

  function schedule() {
    if (!repaint) repaint = requestAnimationFrame(paint);
  }

  function set(next) {
    const { x, y } = coverPlacement(source.width, source.height, ratio, next);
    transform = { x, y, zoom: next.zoom };
    onZoom(next.zoom);
    schedule();
  }

  function snapshot() {
    const [a, b] = pointers.values();
    if (!a) return null;
    if (!b) return { center: a, distance: 0, transform };
    const rect = viewfinder.getBoundingClientRect();
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.hypot((a.x - b.x) * rect.width, (a.y - b.y) * rect.height),
      transform,
    };
  }

  function point(event) {
    const rect = viewfinder.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width - .5, y: (event.clientY - rect.top) / rect.height - .5 };
  }

  viewfinder.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    viewfinder.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point(event));
    pendingGesture = snapshot();
  }, options);

  viewfinder.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId) || !pendingGesture) return;
    pointers.set(event.pointerId, point(event));
    const current = snapshot();
    const start = pendingGesture;
    const zoom = start.distance ? clamp(start.transform.zoom * current.distance / start.distance, 1, 4) : start.transform.zoom;
    set(zoomAround(start.transform, zoom, start.center, current.center));
  }, options);

  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    viewfinder.addEventListener(name, event => {
      if (pointers.delete(event.pointerId)) pendingGesture = snapshot();
    }, options);
  }

  const observer = new ResizeObserver(schedule);
  observer.observe(viewfinder);
  schedule();

  return {
    source,
    get transform() { return transform; },
    move(x, y) { set({ ...transform, x: transform.x + x * .06, y: transform.y + y * .06 }); },
    zoom(zoom) { set(zoomAround(transform, clamp(zoom, 1, 4), { x: 0, y: 0 })); },
    reset() { set(centered()); },
    close() {
      controller.abort();
      for (const id of pointers.keys()) {
        if (viewfinder.hasPointerCapture(id)) viewfinder.releasePointerCapture(id);
      }
      pointers.clear();
      observer.disconnect();
      cancelAnimationFrame(repaint);
      clearCanvas(preview);
    },
  };
}
