export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => image.naturalWidth ? resolve(image) : reject(new Error('Imagen vacía'));
    image.onerror = () => reject(new Error('No se pudo cargar la imagen'));
    image.src = url;
  });
}

export function limitSize(width, height, maxPixels, maxSide) {
  const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)), maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.floor(width * scale + 1e-8)),
    height: Math.max(1, Math.floor(height * scale + 1e-8)),
  };
}

export function simpleRatio(width, height) {
  let a = width;
  let b = height;
  while (b) [a, b] = [b, a % b];
  return width / a > 100 || height / a > 100 ? width + ' × ' + height : width / a + ':' + height / a;
}

export function prefersSmallCanvases() {
  return globalThis.matchMedia('(pointer: coarse)').matches ||
    (navigator.deviceMemory !== undefined && navigator.deviceMemory <= 4);
}

export function clearCanvas(canvas) {
  canvas.width = 1;
  canvas.height = 1;
}

export function contrastColor(hex) {
  const rgb = /^#([a-f\d]{6})$/i.exec(hex)?.[1];
  if (!rgb) return '#14213d';
  const linear = [0, 2, 4].map(offset => {
    const value = parseInt(rgb.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
  return luminance > .179 ? '#000000' : '#ffffff';
}
