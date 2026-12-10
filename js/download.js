function timestamp(date) {
  const pad = (value, digits = 2) => String(value).padStart(digits, '0');
  return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) + '-' +
    pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds()) + '-' + pad(date.getMilliseconds(), 3);
}

export function makeResult(blobs, prefix, date = new Date()) {
  const safePrefix = prefix.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'foto';
  const base = safePrefix + '-' + timestamp(date);
  return Object.fromEntries(['jpeg', 'png'].map(format => {
    const blob = blobs[format];
    const name = base + (format === 'jpeg' ? '.jpg' : '.png');
    return [format, { name, url: URL.createObjectURL(blob), file: new File([blob], name, { type: blob.type }) }];
  }));
}

export function configureDownload(shot, download, open) {
  download.href = shot.url;
  download.download = shot.name;
  open.href = shot.url;
}

export function disposeResult(result) {
  if (result) Object.values(result).forEach(shot => URL.revokeObjectURL(shot.url));
}
