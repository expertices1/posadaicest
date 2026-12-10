import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile, readFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from './serve.mjs';

function browserPath() {
  return [process.env.PHOTO_BOOTH_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium'].find(path => path && existsSync(path));
}

async function launch() {
  const executable = browserPath();
  assert.ok(executable, 'Indica Chrome o Edge con PHOTO_BOOTH_CHROME');
  const profile = await mkdtemp(join(tmpdir(), 'photo-booth-'));
  const downloadDir = join(profile, 'downloads');
  await mkdir(downloadDir);
  const browser = spawn(executable, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const pending = new Map();
  const messages = [];
  let id = 0;
  let buffered = '';
  browser.stdio[4].setEncoding('utf8').on('data', data => {
    buffered += data;
    let boundary;
    while ((boundary = buffered.indexOf('\0')) !== -1) {
      const raw = buffered.slice(0, boundary);
      buffered = buffered.slice(boundary + 1);
      const message = JSON.parse(raw);
      const request = pending.get(message.id);
      if (!request) {
        messages.push(message);
        continue;
      }
      pending.delete(message.id);
      clearTimeout(request.timeout);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
  });
  const closed = new Promise(resolve => browser.once('close', resolve));
  let launchError;
  browser.on('error', error => { launchError = error; });
  function send(method, params = {}, sessionId) {
    if (launchError) throw launchError;
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error('Chrome no respondió a ' + method));
      }, 15000);
      pending.set(requestId, { resolve, reject, timeout });
      browser.stdio[3].write(JSON.stringify({ id: requestId, method, params, sessionId }) + '\0', () => {});
    });
  }
  return {
    send, messages, downloadDir,
    async close() {
      browser.kill();
      await closed;
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

function installMocks() {
  window.testMedia = { requests: [], streams: [], behavior: 'allow', share: 'unsupported', shares: [] };
  const test = window.testMedia;
  Object.defineProperty(navigator, 'deviceMemory', { configurable: true, value: 8 });
  const nativeMatch = window.matchMedia.bind(window);
  window.matchMedia = query => query === '(pointer: coarse)' && test.coarse !== undefined
    ? { matches: test.coarse } : nativeMatch(query);

  navigator.mediaDevices.enumerateDevices = async () => [
    { kind: 'videoinput', deviceId: 'user' }, { kind: 'videoinput', deviceId: 'environment' },
  ];
  navigator.mediaDevices.getUserMedia = async options => {
    test.requests.push(options);
    if (test.behavior === 'denied') throw new DOMException('', 'NotAllowedError');
    if (test.behavior === 'busy') throw new DOMException('', 'NotReadableError');
    if (options.video.width?.ideal === 3840) throw new DOMException('', 'OverconstrainedError');
    const facing = options.video.facingMode?.exact || options.video.facingMode?.ideal || 'user';
    const pattern = document.createElement('canvas');
    pattern.width = 320;
    pattern.height = 160;
    const ctx = pattern.getContext('2d');
    const paint = () => {
      ctx.fillStyle = '#e00000';
      ctx.fillRect(0, 0, 160, 160);
      ctx.fillStyle = '#0000e0';
      ctx.fillRect(160, 0, 160, 160);
    };
    paint();
    const stream = pattern.captureStream(25);
    const track = stream.getVideoTracks()[0];
    const repaint = setInterval(paint, 40);
    const stop = track.stop.bind(track);
    track.stop = () => { clearInterval(repaint); stop(); };
    track.getSettings = () => ({ facingMode: facing, deviceId: facing });
    test.streams.push(stream);
    return stream;
  };
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: ({ files }) =>
    test.share !== 'unsupported' && files.length === 1 && files[0] instanceof File });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async data => {
    test.shares.push({ name: data.files[0].name, mime: data.files[0].type, text: data.text });
    if (test.share === 'cancel') throw new DOMException('', 'AbortError');
  } });
  window.choosePhoto = async (invalid = false) => {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#df00a8';
    ctx.fillRect(0, 0, 180, 240);
    ctx.fillStyle = '#009c15';
    ctx.fillRect(180, 0, 180, 240);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const transfer = new DataTransfer();
    transfer.items.add(new File([invalid ? 'invalid photo' : blob], invalid ? 'photo.heic' : 'photo.png',
      { type: invalid ? 'image/heic' : blob.type }));
    const input = document.getElementById('file-input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
}

test('Chromium verifica campaña, edición, exportación, cámara y recuperación', { timeout: 150000 }, async t => {
  const requests = [];
  let fixture;
  const server = await serve(0, '/posadaicest/', (path, request, response) => {
    requests.push({ path, method: request.method });
    if (!fixture || !/\/assets\/frames\/frame(?:-mobile|-preview)?\.png$/.test(path)) return false;
    if (fixture === 'missing') response.writeHead(404).end();
    else response.writeHead(200, { 'Content-Type': 'image/png' }).end(fixture);
    return true;
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await launch();
  t.after(() => browser.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/posadaicest/';
  const { targetInfos } = await browser.send('Target.getTargets');
  const { sessionId } = await browser.send('Target.attachToTarget', {
    targetId: targetInfos.find(target => target.type === 'page').targetId, flatten: true,
  });
  const send = (method, params) => browser.send(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: browser.downloadDir });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installMocks + ')()' });

  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }

  async function until(expression, timeout = 12000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error('No se alcanzó el estado: ' + expression + '\n' + await evaluate('document.body.innerText'));
  }

  const click = id => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
  const visible = id => 'document.getElementById("' + id + '")?.getBoundingClientRect().height > 0';
  const select = (id, value) => evaluate(`(() => {
    const element = document.getElementById('${id}');
    element.value = '${value}';
    element.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const viewport = (width, height, mobile) => send('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile });
  const open = async () => {
    await send('Page.navigate', { url });
    await until(visible('work-frame'));
  };

  async function resultInfo() {
    await until(`!document.getElementById('result-img').hidden && document.getElementById('result-img').complete && document.getElementById('result-img').naturalWidth > 0`);
    return evaluate(`(async () => {
      const image = document.getElementById('result-img');
      const blob = await (await fetch(image.src)).blob();
      const dimensions = [image.naturalWidth, image.naturalHeight];
      const sample = document.createElement('canvas');
      sample.width = sample.height = 100;
      const ctx = sample.getContext('2d');
      ctx.drawImage(image, 0, 0, 100, 100);
      const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
      const filename = document.getElementById('download').download;
      return { dimensions, mime: blob.type, filename, left: pixel(24, 51),
        right: pixel(75, 51), overlay: pixel(5, 5), blobUrl: image.src };
    })()`);
  }

  async function framePng(width, height) {
    const encoded = await evaluate(`(() => {
      const canvas = document.createElement('canvas');
      canvas.width = ${width}; canvas.height = ${height};
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffee00';
      ctx.fillRect(0, 0, ${width / 5}, ${height / 5});
      return canvas.toDataURL().split(',')[1];
    })()`);
    return Buffer.from(encoded, 'base64');
  }

  await t.test('bienvenida oficial y rutas relativas en pantalla pequeña', async () => {
    await viewport(360, 780, true);
    await open();
    assert.equal(await evaluate('testMedia.requests.length'), 0);
    assert.equal(await evaluate('document.getElementById("work-frame").naturalWidth / document.getElementById("work-frame").naturalHeight'), 9 / 16);
    assert.equal(await evaluate('document.documentElement.scrollWidth'), 360);
    assert.ok(requests.some(item => item.path.endsWith('frame-preview.png')));
    assert.ok(!requests.some(item => /frame(-mobile)?\.png$/.test(item.path)));
  });

  await t.test('galería, botones, gesto táctil, JPEG, PNG y archivos preparados', async () => {
    await evaluate('testMedia.coarse = true; choosePhoto(true)');
    await until('document.getElementById("work-notice").textContent.includes("HEIC")');
    await evaluate('choosePhoto()');
    await until(visible('editor-panel'));
    await until('document.getElementById("editor-preview").width > 1');
    const editor = await evaluate(`(() => {
      const rect = document.getElementById('viewfinder').getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
      { x: editor.x - 15, y: editor.y, id: 1 }, { x: editor.x + 15, y: editor.y, id: 2 },
    ] });
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
      { x: editor.x - 35, y: editor.y, id: 1 }, { x: editor.x + 35, y: editor.y, id: 2 },
    ] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.ok(await evaluate('Number(document.getElementById("zoom").value) > 1'));
    await evaluate('document.querySelector("#editor-panel summary").click()');
    await click('reset');
    assert.equal(await evaluate('document.getElementById("zoom-value").value'), '100%');
    await evaluate(`(() => {
      const zoom = document.getElementById('zoom');
      zoom.value = 2;
      zoom.dispatchEvent(new Event('input'));
      document.querySelector('[data-move="1,0"]').click();
    })()`);
    await delay(100);
    const preview = await evaluate(`(() => {
      const canvas = document.getElementById('editor-preview');
      return [...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
    })()`);
    await evaluate('document.querySelector("#editor-panel details").open = false');
    await click('confirm');
    await until(visible('result-panel'), 30000);
    const jpeg = await resultInfo();
    assert.deepEqual(jpeg.dimensions, [2250, 4000]);
    assert.equal(jpeg.mime, 'image/jpeg');
    assert.match(jpeg.filename, /^posada-icest-2026-\d{8}-\d{6}-\d{3}\.jpg$/);
    await evaluate('document.querySelector("#result-panel details").open = true');
    await select('format', 'png');
    const png = await resultInfo();
    assert.equal(png.mime, 'image/png');
    assert.match(png.filename, /\.png$/);
    const center = await evaluate(`(() => {
      const image = document.getElementById('result-img');
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d');
      ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    })()`);
    assert.deepEqual(center, preview);
    assert.equal(await evaluate('document.getElementById("open-image").href'), png.blobUrl);
    await click('download');
    const savedPath = join(browser.downloadDir, png.filename);
    let saved;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        saved = await readFile(savedPath);
        break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await delay(50);
      }
    }
    assert.ok(saved, 'La descarga debe crear un archivo');
    assert.deepEqual([...saved.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    await click('share');
    assert.ok(await evaluate('document.getElementById("work-notice").textContent.includes("no permite")'));
    await evaluate('testMedia.share = "cancel"');
    await click('share');
    await until('testMedia.shares.length === 1 && !document.getElementById("share").disabled');
    assert.equal(await evaluate('testMedia.shares[0].mime'), 'image/png');
    assert.ok(await evaluate('document.getElementById("work-notice").hidden'));
    assert.equal((await resultInfo()).blobUrl, png.blobUrl);
    await click('back');
    assert.equal(await evaluate(`fetch("${png.blobUrl}").then(() => false, () => true)`), true);
  });

  await t.test('PNG oficial a 4500 × 8000 en perfil de escritorio', async () => {
    await viewport(1440, 900, false);
    await open();
    await evaluate('testMedia.coarse = false; choosePhoto()');
    await until(visible('editor-panel'));
    await click('confirm');
    await until(visible('result-panel'), 35000);
    const shot = await resultInfo();
    assert.deepEqual(shot.dimensions, [4500, 8000]);
    await select('format', 'png');
    assert.deepEqual((await resultInfo()).dimensions, [4500, 8000]);
    await click('back');
  });

  await t.test('cambio de cámara, temporizador, espejo, recurso fijo y pistas liberadas', async () => {
    fixture = await framePng(120, 120);
    await viewport(360, 640, true);
    await open();
    await click('open-camera');
    await until('!document.getElementById("shutter").disabled');
    assert.ok(await evaluate('document.getElementById("shutter").getBoundingClientRect().bottom <= innerHeight'));
    assert.deepEqual(await evaluate('testMedia.requests.map(request => request.video.width?.ideal)'), [3840, 1920]);
    assert.equal(await evaluate('testMedia.requests.every(request => request.audio === false)'), true);
    assert.ok(await evaluate('document.getElementById("video").classList.contains("mirrored")'));
    await select('timer', '3');
    await click('shutter');
    await until(visible('countdown'));
    await click('cancel-timer');
    await until('document.getElementById("countdown").hidden');
    await click('shutter');
    await until(visible('result-panel'));
    assert.ok(await evaluate('document.getElementById("download").getBoundingClientRect().bottom <= innerHeight'));
    await select('format', 'png');
    const front = await resultInfo();
    assert.deepEqual(front.dimensions, [120, 120]);
    assert.deepEqual(front.left, [0, 0, 224]);
    assert.deepEqual(front.right, [224, 0, 0]);
    assert.deepEqual(front.overlay, [255, 238, 0]);
    assert.equal(await evaluate('testMedia.streams[0].getVideoTracks()[0].readyState'), 'ended');
    await click('again');
    await until('!document.getElementById("switch-camera").disabled');
    await click('switch-camera');
    await until('!document.getElementById("shutter").disabled && testMedia.streams.length === 3');
    assert.equal(await evaluate('testMedia.streams[1].getVideoTracks()[0].readyState'), 'ended');
    assert.equal(await evaluate('document.getElementById("video").classList.contains("mirrored")'), false);
    await select('timer', '0');
    await click('shutter');
    await until(visible('result-panel'));
    await select('format', 'png');
    const back = await resultInfo();
    assert.deepEqual(back.left, [224, 0, 0]);
    assert.deepEqual(back.right, [0, 0, 224]);
    assert.deepEqual(back.overlay, front.overlay);
    assert.equal(await evaluate('testMedia.streams.every(stream => stream.getVideoTracks()[0].readyState === "ended")'), true);
  });

  await t.test('errores de cámara, marcos horizontales y bloqueo por marco ausente', async () => {
    fixture = await framePng(160, 90);
    await viewport(780, 360, true);
    await open();
    assert.equal(await evaluate('document.getElementById("work-frame").naturalWidth / document.getElementById("work-frame").naturalHeight'), 16 / 9);
    await evaluate('testMedia.behavior = "denied"');
    await click('open-camera');
    await until('document.getElementById("work-notice").textContent.includes("permiso")');
    assert.ok(await evaluate(visible('camera-recovery')));
    await evaluate('testMedia.behavior = "busy"');
    await click('retry-camera');
    await until('document.getElementById("work-notice").textContent.includes("otras apps")');
    await evaluate('choosePhoto()');
    await until(visible('editor-panel'));
    await click('confirm');
    await until(visible('result-panel'));
    assert.deepEqual((await resultInfo()).dimensions, [160, 90]);
    fixture = 'missing';
    await send('Page.navigate', { url });
    await until('document.getElementById("work-notice")?.textContent.includes("no se pudo cargar")');
    assert.equal(await evaluate('document.getElementById("open-camera").disabled'), true);
  });

  assert.ok(requests.every(item => item.method === 'GET' && !item.path.includes('blob:')));
  const exceptions = browser.messages.filter(event => event.method === 'Runtime.exceptionThrown');
  assert.deepEqual(exceptions, []);

  if (process.env.PHOTO_BOOTH_SCREENSHOT) {
    fixture = null;
    await viewport(1440, 900, false);
    await open();
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(process.env.PHOTO_BOOTH_SCREENSHOT, Buffer.from(data, 'base64'));
  }
});
