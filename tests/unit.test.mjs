import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraConstraints, cameraMessage } from '../js/camera.js';
import { coverPlacement, drawPhoto } from '../js/compositor.js';
import { zoomAround } from '../js/image-editor.js';
import { disposeResult, makeResult } from '../js/download.js';
import { limitSize, simpleRatio } from '../js/utils.js';

test('cover centra una imagen 16:9 en un marco 9:16 sin estirarla', () => {
  const area = coverPlacement(1920, 1080, 9 / 16);
  assert.equal(area.width, (1920 / 1080) / (9 / 16));
  assert.deepEqual({ ...area, width: 0 }, { width: 0, height: 1, x: 0, y: 0 });
});

test('cover preserva la relación de aspecto con marcos horizontal, cuadrado y personalizado', () => {
  for (const ratio of [16 / 9, 1, 4 / 5, 143 / 251]) {
    const area = coverPlacement(600, 900, ratio, { x: 99, y: -99, zoom: 1.7 });
    assert.ok(Math.abs((area.width * ratio) / area.height - 2 / 3) < 1e-8);
    assert.ok(.5 + area.x - area.width / 2 <= 1e-8);
    assert.ok(.5 + area.y + area.height / 2 >= 1 - 1e-8);
  }
});

test('el espejo sólo se aplica al origen y el contexto se restaura', () => {
  const calls = [];
  const ctx = Object.fromEntries(['save', 'translate', 'scale', 'drawImage', 'restore']
    .map(method => [method, (...args) => calls.push([method, ...args])]));
  const source = { videoWidth: 200, videoHeight: 100 };
  drawPhoto(ctx, source, 100, 100, 1, undefined, true);
  assert.deepEqual(calls, [
    ['save'], ['translate', 100, 0], ['scale', -1, 1],
    ['drawImage', source, -50, 0, 200, 100], ['restore'],
  ]);
});

test('el zoom conserva el punto de anclaje y admite desplazamiento durante el gesto', () => {
  const actual = zoomAround({ x: 0, y: 0, zoom: 1 }, 2, { x: .125, y: -.25 }, { x: .25, y: -.25 });
  assert.deepEqual(actual, { x: 0, y: .25, zoom: 2 });
});

test('los límites conservan el tamaño desktop y reducen proporcionalmente en móvil', () => {
  assert.deepEqual(limitSize(4500, 8000, 40_000_000, 8192), { width: 4500, height: 8000 });
  assert.deepEqual(limitSize(4500, 8000, 9_000_000, 4096), { width: 2250, height: 4000 });
  assert.equal(simpleRatio(4500, 8000), '9:16');
  assert.equal(simpleRatio(960, 540), '16:9');
});

test('la cámara degrada restricciones de resolución y mantiene el micrófono deshabilitado', () => {
  const front = cameraConstraints('user');
  const back = cameraConstraints('environment', true);
  assert.ok(front.concat(back).every(item => item.audio === false));
  assert.deepEqual(front.map(item => item.video.width?.ideal), [3840, 1920, undefined, undefined]);
  assert.deepEqual(back.map(item => item.video.facingMode.exact), ['environment', 'environment', 'environment']);
  assert.match(cameraMessage({ name: 'NotAllowedError' }), /permiso/);
  assert.match(cameraMessage({ name: 'InsecureContextError' }), /HTTPS/);
});

test('la descarga prepara un archivo del tipo correcto con un nombre distinto por milisegundo', () => {
  const blobs = { jpeg: new Blob(['jpg'], { type: 'image/jpeg' }), png: new Blob(['png'], { type: 'image/png' }) };
  const firstDate = new Date(2026, 11, 9, 18, 5, 0, 124);
  const first = makeResult(blobs, 'posada / icest', firstDate);
  const second = makeResult(blobs, 'posada / icest', new Date(firstDate.getTime() + 1));
  try {
    assert.equal(first.jpeg.file.name, 'posada-icest-20261209-180500-124.jpg');
    assert.equal(first.png.file.type, 'image/png');
    assert.notEqual(first.png.name, second.png.name);
  } finally {
    disposeResult(first);
    disposeResult(second);
  }
});
