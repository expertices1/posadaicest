import { clamp, clearCanvas, limitSize, loadImage, prefersSmallCanvases } from './utils.js';

export const centered = () => ({ x: 0, y: 0, zoom: 1 });

export function coverPlacement(sourceWidth, sourceHeight, ratio, transform = centered()) {
  const baseWidth = Math.max(1, sourceWidth / sourceHeight / ratio);
  const baseHeight = Math.max(1, ratio * sourceHeight / sourceWidth);
  const width = baseWidth * transform.zoom;
  const height = baseHeight * transform.zoom;
  const x = clamp(transform.x, (1 - width) / 2, (width - 1) / 2);
  const y = clamp(transform.y, (1 - height) / 2, (height - 1) / 2);
  return { width, height, x, y };
}

export function drawPhoto(context, source, width, height, ratio, transform = centered(), mirrored = false) {
  const sourceWidth = source.videoWidth || source.naturalWidth || source.width;
  const sourceHeight = source.videoHeight || source.naturalHeight || source.height;
  const area = coverPlacement(sourceWidth, sourceHeight, ratio, transform);
  context.save();
  if (mirrored) {
    context.translate(width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(source, (0.5 + area.x - area.width / 2) * width,
    (0.5 + area.y - area.height / 2) * height, area.width * width, area.height * height);
  context.restore();
}

export function freezeVideo(video) {
  const canvas = document.createElement('canvas');
  const size = limitSize(video.videoWidth, video.videoHeight, 8_500_000, 4096);
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', { alpha: false });
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch (error) {
    clearCanvas(canvas);
    throw error;
  }
}

function toBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob?.size && blob.type === mime) resolve(blob);
      else reject(new Error('No se pudo exportar la fotografía'));
    }, mime, quality);
  });
}

export async function composePhoto({ source, frame, originalUrl, mobileUrl, transform, mirrored, quality, firstFormat, isActive = () => true }) {
  const small = prefersSmallCanvases();
  let artwork = frame;
  const releaseArtwork = () => {
    if (artwork !== frame) artwork.removeAttribute('src');
    artwork = frame;
  };

  async function loadArtwork(url) {
    if (!url || new URL(url, location.href).href === frame.src) return;
    try {
      artwork = await loadImage(url);
      const previewRatio = frame.naturalWidth / frame.naturalHeight;
      const originalRatio = artwork.naturalWidth / artwork.naturalHeight;
      if (Math.abs(originalRatio / previewRatio - 1) > .001) releaseArtwork();
    } catch {
      // The already displayed frame is available as a local export fallback.
    }
  }

  const ratio = frame.naturalWidth / frame.naturalHeight;
  const mobileLimit = [9_000_000, 4096, mobileUrl || (small ? originalUrl : null)];
  const limits = small ? [mobileLimit, [4_000_000, 3200]]
    : [[40_000_000, 8192, originalUrl], mobileLimit, [4_000_000, 3200]];
  try {
    for (const [maxPixels, maxSide, url] of limits) {
      if (url) await loadArtwork(url);
      if (!small && maxPixels > 9_000_000 && artwork === frame && mobileUrl) await loadArtwork(mobileUrl);
      if (!isActive()) throw new DOMException('Exportación cancelada', 'AbortError');
      const { width, height } = limitSize(artwork.naturalWidth, artwork.naturalHeight, maxPixels, maxSide);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      try {
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Canvas no disponible');
        context.imageSmoothingQuality = 'high';
        drawPhoto(context, source, width, height, ratio, transform, mirrored);
        context.drawImage(artwork, 0, 0, width, height);
        const secondFormat = firstFormat === 'jpeg' ? 'png' : 'jpeg';
        const first = await toBlob(canvas, 'image/' + firstFormat, quality);
        if (!isActive()) throw new DOMException('Exportación cancelada', 'AbortError');
        const second = await toBlob(canvas, 'image/' + secondFormat, quality);
        return { [firstFormat]: first, [secondFormat]: second, width, height };
      } catch (error) {
        if (error.name === 'AbortError' || maxPixels === limits.at(-1)[0]) throw error;
      } finally {
        clearCanvas(canvas);
        if (maxPixels > 9_000_000) releaseArtwork();
      }
    }
  } finally {
    releaseArtwork();
  }
}
