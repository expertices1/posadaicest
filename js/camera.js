export function cameraMessage(error) {
  switch (error?.name) {
    case 'InsecureContextError':
      return 'La cámara requiere HTTPS. Abre el enlace seguro en Safari, Chrome u otro navegador compatible.';
    case 'UnsupportedError':
    case 'SecurityError':
      return 'La cámara no está disponible aquí. Si abriste el enlace dentro de otra app, usa su menú para abrirlo en Safari o Chrome.';
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'El acceso a la cámara está bloqueado. Revisa el permiso del sitio o abre el enlace en Safari o Chrome.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No se encontró una cámara disponible en este dispositivo.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'No se pudo acceder a la cámara. Cierra otras apps que la utilicen y vuelve a intentarlo.';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'La cámara no admite las opciones solicitadas. Puedes reintentar con la cámara inicial.';
    case 'SwitchUnavailableError':
      return 'El navegador no pudo cambiar a la otra cámara. Puedes reabrir la cámara inicial.';
    default:
      return 'La cámara no se pudo iniciar. Intenta de nuevo o elige una foto de la galería si está habilitada.';
  }
}

const errorWithName = (name) => new DOMException(name, name);
const isConstraintError = (error) => ['OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(error.name);
const isUnavailable = (error) => ['NotFoundError', 'DevicesNotFoundError'].includes(error.name);
const release = (stream) => stream?.getTracks().forEach(track => track.stop());

export function cameraConstraints(facing, exact = false, alternateDevice = '') {
  const device = alternateDevice ? { deviceId: { exact: alternateDevice } }
    : { facingMode: { [exact ? 'exact' : 'ideal']: facing } };
  return [
    { ...device, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30, max: 30 } },
    { ...device, width: { ideal: 1920 }, height: { ideal: 1080 } },
    device,
    ...(exact || alternateDevice ? [] : [true]),
  ].map(video => ({ video, audio: false }));
}

function waitForVideo(video, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(errorWithName('AbortError'));
      return;
    }
    let decoded = false;
    let playing = false;
    const finish = (error) => {
      clearTimeout(timeout);
      video.removeEventListener('loadeddata', onData);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const ready = () => {
      if (playing && decoded) finish();
    };
    const onData = () => {
      decoded = video.readyState >= 2 && !!video.videoWidth;
      ready();
    };
    const onPlaying = () => {
      playing = true;
      onData();
    };
    const onError = () => finish(errorWithName('InitializationError'));
    const onAbort = () => finish(errorWithName('AbortError'));
    const timeout = setTimeout(onError, 12000);
    video.addEventListener('loadeddata', onData);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(video.play()).then(onPlaying, finish);
  });
}

export function createCamera(video, onEnded) {
  let stream;
  let attempts;
  let lastDevice = '';
  let devices = [];

  function stop() {
    attempts?.abort();
    release(stream);
    stream = null;
    video.srcObject = null;
  }

  async function request(media, constraints, signal) {
    let lastError;
    for (const constraint of constraints) {
      if (signal.aborted) throw errorWithName('AbortError');
      try {
        const next = await media.getUserMedia(constraint);
        if (signal.aborted) {
          release(next);
          throw errorWithName('AbortError');
        }
        return next;
      } catch (error) {
        if (!isConstraintError(error) && !isUnavailable(error)) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }

  async function start(facing, switching = false) {
    stop();
    if (!globalThis.isSecureContext) throw errorWithName('InsecureContextError');
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) throw errorWithName('UnsupportedError');
    const { signal } = attempts = new AbortController();
    const alternate = devices.find(device => device.deviceId && device.deviceId !== lastDevice)?.deviceId;
    let candidate;
    try {
      if (!switching) {
        candidate = await request(media, cameraConstraints(facing), signal);
      } else {
        try {
          candidate = await request(media, cameraConstraints(facing, true), signal);
          const settings = candidate.getVideoTracks()[0]?.getSettings();
          if ((settings?.facingMode && settings.facingMode !== facing) ||
              (lastDevice && settings?.deviceId === lastDevice)) {
            release(candidate);
            candidate = null;
            throw errorWithName('SwitchUnavailableError');
          }
        } catch (error) {
          if (!alternate || !(isConstraintError(error) || isUnavailable(error) || error.name === 'SwitchUnavailableError')) {
            if (isConstraintError(error) || isUnavailable(error)) throw errorWithName('SwitchUnavailableError');
            throw error;
          }
          candidate = await request(media, cameraConstraints(facing, false, alternate), signal);
        }
      }

      const track = candidate.getVideoTracks()[0];
      if (!track) throw errorWithName('InitializationError');
      const settings = track.getSettings();
      if (signal.aborted) throw errorWithName('AbortError');
      stream = candidate;
      video.srcObject = stream;
      track.addEventListener('ended', () => {
        if (!signal.aborted && stream === candidate) {
          stop();
          onEnded();
        }
      }, { once: true });
      await waitForVideo(video, signal);
      let canSwitch = true;
      try {
        const available = (await media.enumerateDevices()).filter(device => device.kind === 'videoinput');
        if (!signal.aborted) {
          devices = available;
          if (devices.length === 1) canSwitch = false;
        }
      } catch {
        // Facing mode may still work when device enumeration is restricted.
      }
      if (signal.aborted) throw errorWithName('AbortError');
      lastDevice = settings.deviceId || '';
      const reportedFacing = settings.facingMode;
      const actualFacing = reportedFacing === 'environment' || reportedFacing === 'user' ? reportedFacing : facing;
      return { facing: actualFacing, mirrored: actualFacing === 'user', canSwitch };
    } catch (error) {
      release(candidate);
      if (!signal.aborted) stop();
      throw error;
    }
  }

  return { start, stop };
}
