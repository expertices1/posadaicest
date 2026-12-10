import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

export function serve(port = 4173, mount = '/posadaicest/', beforeRequest) {
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (beforeRequest?.(path, request, response)) return;
      if (path === '/' && mount !== '/') {
        response.writeHead(302, { Location: mount }).end();
        return;
      }
      if (!path.startsWith(mount) || !['GET', 'HEAD'].includes(request.method)) {
        response.writeHead(404).end();
        return;
      }
      const filename = resolve(root, path.slice(mount.length) || 'index.html');
      const type = mime[extname(filename)];
      if (!filename.startsWith(root.endsWith(sep) ? root : root + sep) || !type) {
        response.writeHead(404).end();
        return;
      }
      const { size } = await stat(filename);
      response.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Cache-Control': 'no-store' });
      if (request.method === 'HEAD') response.end();
      else createReadStream(filename).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = await serve(Number(process.argv[2] || 4173));
  console.log('http://localhost:' + server.address().port + '/posadaicest/');
}
