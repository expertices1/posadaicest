import { campaign } from '../config/campaign.js';
import { cameraMessage, createCamera } from './camera.js';
import { composePhoto, freezeVideo } from './compositor.js';
import { configureDownload, disposeResult, makeResult } from './download.js';
import { createEditor, decodeLocalImage } from './image-editor.js';
import { canSharePhoto, sharePhoto, shareUnavailable } from './sharing.js';
import { beginOperation, isCurrent, state } from './state.js';
import { clearCanvas, contrastColor, loadImage, simpleRatio } from './utils.js';

const byId = (id) => document.getElementById(id);
const ids = [
  'welcome', 'workspace', 'brand-logo', 'app-name', 'event-name', 'welcome-title', 'welcome-text',
  'footer-event', 'institution', 'welcome-frame', 'frame-label', 'frame-ratio', 'open-camera',
  'welcome-notice', 'work-notice', 'work-title', 'back', 'camera-state', 'camera-label',
  'viewfinder', 'video', 'editor-preview', 'work-frame', 'result-img', 'view-message',
  'view-message-text', 'countdown', 'flash', 'camera-panel', 'camera-options', 'timer-control',
  'timer', 'switch-camera', 'shutter', 'cancel-timer', 'camera-recovery',
  'retry-camera', 'editor-panel', 'zoom', 'zoom-value', 'reset', 'confirm', 'file-input',
  'result-panel', 'format', 'download', 'share', 'again', 'open-image',
];
const ui = Object.fromEntries(ids.map(id => [id.replace(/-([a-z])/g, (_, char) => char.toUpperCase()), byId(id)]));
const galleries = [...document.querySelectorAll('[data-gallery]')];
const moves = [...document.querySelectorAll('[data-move]')];
const titles = { camera: 'Cámara', editor: 'Ajustar fotografía', result: 'Tu fotografía' };
const cameraLabels = { opening: 'Abriendo', ready: 'Activa', error: 'No disponible', paused: 'En pausa', stopped: 'Capturada' };
const preferredFormat = campaign.exportFormat === 'png' ? 'png' : 'jpeg';
const camera = createCamera(ui.video, () => pauseCamera('Se interrumpió la cámara. Puedes volver a abrirla.'));
let timerId = 0;

function applyCampaign() {
  document.title = campaign.appName + ' · ' + campaign.name;
  ui.brandLogo.src = campaign.logo;
  document.querySelector('link[rel="icon"]').href = campaign.logo;
  ui.appName.textContent = campaign.appName;
  ui.eventName.textContent = campaign.name;
  ui.footerEvent.textContent = campaign.name;
  ui.welcomeTitle.querySelector('em').textContent = campaign.headingLead || campaign.name;
  const focus = ui.welcomeTitle.querySelector('strong');
  focus.firstChild.textContent = campaign.headingFocus || '';
  focus.hidden = !campaign.headingFocus;
  ui.welcomeText.textContent = campaign.welcome;

  const root = document.documentElement;
  for (const token of ['primary', 'secondary', 'background', 'text']) {
    root.style.setProperty('--' + token, campaign[token]);
  }
  root.style.setProperty('--on-primary', contrastColor(campaign.primary));
  document.querySelector('meta[name="theme-color"]').content = campaign.background;

  if (campaign.institution) {
    const institution = new URL(campaign.institution.href, location.href);
    if (['https:', 'http:'].includes(institution.protocol)) {
      ui.institution.href = institution.href;
      ui.institution.textContent = campaign.institution.label;
      ui.institution.hidden = false;
    }
  }
  ui.timerControl.hidden = !campaign.timerEnabled;
}

function showNotice(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

function render() {
  const welcome = state.screen === 'welcome';
  const taking = state.screen === 'camera';
  const editing = state.screen === 'editor';
  const result = state.screen === 'result';
  const cameraReady = taking && state.cameraStatus === 'ready';
  const loadingCamera = taking && state.cameraStatus === 'opening';
  const cameraProblem = taking && ['error', 'paused'].includes(state.cameraStatus);
  const locked = state.busy || state.countdown > 0;
  const canCapture = cameraReady && state.frameReady && !locked;
  ui.welcome.hidden = !welcome;
  ui.workspace.hidden = welcome;
  if (!welcome) ui.workTitle.textContent = titles[state.screen];
  ui.back.setAttribute('aria-label', 'Volver a inicio');
  ui.cameraState.hidden = !taking;
  ui.cameraState.dataset.ready = cameraReady;
  ui.cameraLabel.textContent = cameraLabels[state.cameraStatus] || '';

  ui.openCamera.disabled = state.frameError || state.busy;
  for (const button of galleries) {
    button.hidden = !campaign.galleryEnabled;
    button.disabled = state.frameError || locked || loadingCamera;
  }

  ui.video.hidden = !taking || cameraProblem || state.cameraStatus === 'stopped';
  ui.video.classList.toggle('mirrored', state.videoMirrored);
  ui.editorPreview.hidden = !editing;
  ui.workFrame.hidden = !state.frameReady || result;
  ui.resultImg.hidden = !result;
  ui.viewfinder.classList.toggle('is-editing', editing && !state.busy);
  const viewMessage = loadingCamera ? 'Abriendo cámara…'
    : state.busy ? 'Preparando fotografía…'
    : cameraProblem ? (state.cameraStatus === 'paused' ? 'Cámara en pausa' : 'Cámara no disponible')
    : cameraReady && !state.frameReady ? 'Cargando marco…'
    : '';
  ui.viewMessageText.textContent = viewMessage;
  ui.viewMessage.hidden = !viewMessage;

  ui.cameraPanel.hidden = !taking;
  ui.cameraOptions.hidden = cameraProblem;
  ui.shutter.parentElement.hidden = cameraProblem;
  ui.cameraRecovery.hidden = !cameraProblem;
  ui.switchCamera.disabled = !cameraReady || !state.cameraCanSwitch || locked;
  ui.timer.disabled = !canCapture;
  ui.shutter.disabled = !canCapture;
  ui.cancelTimer.hidden = !state.countdown;
  ui.countdown.hidden = !state.countdown;

  ui.editorPanel.hidden = !editing;
  for (const button of [...moves, ui.zoom, ui.reset, ui.confirm]) button.disabled = locked || !state.frameReady;
  ui.resultPanel.hidden = !result;
  showNotice(ui.welcomeNotice, welcome ? state.notice : '');
  showNotice(ui.workNotice, welcome ? '' : state.notice);
}

function changeScreen(screen) {
  state.screen = screen;
  render();
  window.scrollTo(0, 0);
  (screen === 'welcome' ? ui.welcomeTitle : ui.workTitle).focus({ preventScroll: true });
}

async function initializeFrame() {
  try {
    let frame;
    if (campaign.framePreview) {
      try {
        frame = await loadImage(campaign.framePreview);
      } catch {
        frame = await loadImage(campaign.frame);
      }
    } else {
      frame = await loadImage(campaign.frame);
    }
    const { naturalWidth: width, naturalHeight: height } = frame;
    state.frame = frame;
    document.documentElement.style.setProperty('--ratio', width / height);
    const loaded = [ui.welcomeFrame, ui.workFrame].map(async image => {
      image.src = frame.src;
      if (typeof image.decode === 'function') await image.decode();
    });
    await Promise.all(loaded);
    ui.welcomeFrame.hidden = false;
    ui.frameRatio.textContent = simpleRatio(width, height);
    ui.frameLabel.textContent = campaign.frameLabel || 'Vista previa del marco';
    state.frameReady = true;
  } catch {
    state.frameError = true;
    ui.frameLabel.textContent = 'Marco no disponible';
    if (state.screen === 'camera') goHome();
    state.notice = 'El marco no se pudo cargar. Recarga esta página para intentarlo de nuevo.';
  }
  render();
}

function cancelCountdown() {
  clearTimeout(timerId);
  state.countdown = 0;
  state.notice = '';
}

function removeEditor() {
  if (!state.editor) return;
  state.editor.close();
  clearCanvas(state.editor.source);
  state.editor = null;
}

function clearResult() {
  ui.resultImg.removeAttribute('src');
  ui.download.removeAttribute('href');
  ui.openImage.removeAttribute('href');
  disposeResult(state.result);
  state.result = null;
}

function goHome() {
  beginOperation();
  cancelCountdown();
  camera.stop();
  removeEditor();
  clearResult();
  state.busy = false;
  state.cameraStatus = 'idle';
  state.notice = state.frameError ? 'El marco no se pudo cargar. Recarga la página.' : '';
  changeScreen('welcome');
}

async function openCamera(facing = 'user', switching = false) {
  if (state.frameError) return;
  const revision = beginOperation();
  clearResult();
  cancelCountdown();
  state.busy = false;
  state.cameraStatus = 'opening';
  if (state.screen !== 'camera') changeScreen('camera');
  else render();
  try {
    const result = await camera.start(facing, switching);
    if (!isCurrent(revision)) return;
    if (document.hidden) {
      pauseCamera('La cámara está en pausa. Vuelve a abrirla para tomar una foto.');
      return;
    }
    state.facing = result.facing;
    state.videoMirrored = result.mirrored;
    state.cameraCanSwitch = result.canSwitch;
    state.cameraStatus = 'ready';
  } catch (error) {
    if (!isCurrent(revision)) return;
    state.cameraStatus = 'error';
    state.notice = cameraMessage(error);
  }
  render();
}

function pauseCamera(message) {
  if (state.screen !== 'camera' || !['opening', 'ready'].includes(state.cameraStatus)) return;
  if (!state.busy) beginOperation();
  cancelCountdown();
  camera.stop();
  state.cameraStatus = 'paused';
  state.notice = message;
  render();
}

function setZoomLabel(value) {
  const label = Math.round(value * 100) + '%';
  ui.zoom.value = value;
  ui.zoom.setAttribute('aria-valuetext', label);
  ui.zoomValue.value = label;
}

async function importPhoto(file) {
  if (!file || state.busy || state.frameError) return;
  const revision = beginOperation();
  const originalScreen = state.screen;
  state.busy = true;
  state.notice = 'Abriendo fotografía…';
  render();
  let source;
  try {
    await frameInitialization;
    if (!isCurrent(revision)) return;
    if (!state.frameReady) {
      state.busy = false;
      render();
      return;
    }
    if (file.size > 48 * 1024 * 1024) throw new RangeError('Archivo demasiado grande');
    source = await decodeLocalImage(file);
    if (!isCurrent(revision)) {
      clearCanvas(source);
      return;
    }
    const ratio = state.frame.naturalWidth / state.frame.naturalHeight;
    const editor = createEditor({ source, ratio, preview: ui.editorPreview, viewfinder: ui.viewfinder, onZoom: setZoomLabel });
    camera.stop();
    cancelCountdown();
    if (state.editor) {
      // The replacement shares the preview canvas, which is redrawn on its next frame.
      removeEditor();
    }
    clearResult();
    state.editor = editor;
    setZoomLabel(1);
    state.busy = false;
    if (originalScreen === 'editor') render();
    else changeScreen('editor');
  } catch (error) {
    if (source) clearCanvas(source);
    if (!isCurrent(revision)) return;
    state.busy = false;
    state.notice = error instanceof RangeError ? 'El archivo supera los 48 MB. Elige una foto más ligera.'
      : 'Este navegador no pudo abrir la imagen. Si el archivo es HEIC, intenta con una copia en JPEG o PNG.';
    render();
  }
}

function setResultFormat(format) {
  const shot = state.result?.[format];
  if (!shot) return;
  state.format = format;
  ui.format.value = format;
  ui.resultImg.src = shot.url;
  configureDownload(shot, ui.download, ui.openImage);
  state.notice = '';
  render();
}

async function finishPhoto(source, { transform, mirrored, capture = false } = {}) {
  const revision = beginOperation();
  state.busy = true;
  state.notice = '';
  if (capture) state.cameraStatus = 'stopped';
  render();
  try {
    const blobs = await composePhoto({
      source, frame: state.frame, transform, mirrored,
      originalUrl: campaign.frame,
      mobileUrl: campaign.frameMobile,
      quality: campaign.jpegQuality, firstFormat: preferredFormat,
      isActive: () => isCurrent(revision),
    });
    if (!isCurrent(revision)) return;
    state.result = makeResult(blobs, campaign.filename);
    removeEditor();
    state.busy = false;
    setResultFormat(preferredFormat);
    changeScreen('result');
  } catch {
    if (!isCurrent(revision)) return;
    state.busy = false;
    if (capture) state.cameraStatus = 'error';
    state.notice = 'No se pudo preparar la foto. Intenta de nuevo.';
    render();
  } finally {
    if (capture) clearCanvas(source);
  }
}

function capturePhoto() {
  if (state.screen !== 'camera' || state.cameraStatus !== 'ready' || state.busy || !state.frameReady) return;
  cancelCountdown();
  let snapshot;
  try {
    snapshot = freezeVideo(ui.video);
  } catch {
    pauseCamera('No se pudo capturar la imagen. Intenta abrir la cámara otra vez.');
    return;
  }
  ui.flash.classList.remove('is-active');
  void ui.flash.offsetWidth;
  ui.flash.classList.add('is-active');
  const mirrored = state.videoMirrored;
  camera.stop();
  void finishPhoto(snapshot, { capture: true, mirrored });
}

function startCountdown() {
  if (state.cameraStatus !== 'ready' || state.busy || state.countdown || !state.frameReady) return;
  const seconds = campaign.timerEnabled ? Number(ui.timer.value) : 0;
  if (!seconds) {
    capturePhoto();
    return;
  }
  const deadline = performance.now() + seconds * 1000;
  function tick() {
    const remaining = deadline - performance.now();
    if (remaining <= 0) {
      capturePhoto();
      return;
    }
    const count = Math.ceil(remaining / 1000);
    state.countdown = count;
    const number = document.createElement('span');
    number.textContent = count;
    ui.countdown.replaceChildren(number);
    state.notice = count === seconds ? 'Temporizador activado: ' + seconds + ' segundos.' : state.notice;
    render();
    timerId = setTimeout(tick, remaining - (count - 1) * 1000 + 12);
  }
  tick();
}

async function shareResult() {
  const shot = state.result?.[state.format];
  if (!shot || state.busy) return;
  const revision = state.revision;
  if (!canSharePhoto(shot.file)) {
    state.notice = shareUnavailable;
    render();
    return;
  }
  state.notice = '';
  ui.share.disabled = true;
  try {
    // Invoke the native sheet in the click task so it retains user activation.
    await sharePhoto(shot.file, campaign);
  } catch (error) {
    if (error.name !== 'AbortError' && isCurrent(revision)) {
      state.notice = 'No se pudo compartir la foto. Puedes descargarla y enviarla desde tu app.';
    }
  } finally {
    ui.share.disabled = false;
    render();
  }
}

applyCampaign();
render();
const frameInitialization = initializeFrame();

ui.openCamera.addEventListener('click', () => openCamera());
ui.back.addEventListener('click', goHome);
ui.again.addEventListener('click', () => openCamera());
ui.retryCamera.addEventListener('click', () => openCamera(state.facing));
ui.switchCamera.addEventListener('click', () => openCamera(state.facing === 'user' ? 'environment' : 'user', true));
ui.shutter.addEventListener('click', startCountdown);
ui.cancelTimer.addEventListener('click', () => {
  cancelCountdown();
  state.notice = 'Temporizador cancelado.';
  render();
  ui.shutter.focus();
});
for (const button of galleries) {
  button.addEventListener('click', () => ui.fileInput.click());
}
ui.fileInput.addEventListener('change', () => {
  const [file] = ui.fileInput.files;
  ui.fileInput.value = '';
  void importPhoto(file);
});
ui.zoom.addEventListener('input', () => state.editor?.zoom(Number(ui.zoom.value)));
ui.reset.addEventListener('click', () => state.editor?.reset());
for (const control of moves) {
  control.addEventListener('click', () => state.editor?.move(...control.dataset.move.split(',').map(Number)));
}
ui.confirm.addEventListener('click', () => {
  if (!state.busy && state.editor) void finishPhoto(state.editor.source, { transform: state.editor.transform });
});
ui.format.addEventListener('change', () => setResultFormat(ui.format.value));
ui.share.addEventListener('click', shareResult);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.cameraStatus === 'ready') {
    pauseCamera('La cámara está en pausa. Vuelve a abrirla para tomar una foto.');
  }
});
window.addEventListener('pagehide', event => {
  if (event.persisted) {
    pauseCamera('La cámara está en pausa. Vuelve a abrirla para tomar una foto.');
    return;
  }
  beginOperation();
  cancelCountdown();
  camera.stop();
  removeEditor();
  clearResult();
});
