export const shareUnavailable = 'Este navegador no permite compartir archivos. Descarga la foto para enviarla desde tu app o abre el enlace en Safari o Chrome.';

export function canSharePhoto(file) {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function sharePhoto(file, campaign) {
  const text = [campaign.shareText, campaign.hashtag].filter(Boolean).join(' ');
  return navigator.share({ files: [file], title: campaign.name, ...(text ? { text } : {}) });
}
