// Serves the built game (`dist/`) as a host would, for `npm run load` (M6.7a): text and WebAssembly gzipped,
// `.wasm` as `application/wasm`, hashed files kept by the browser. Node's own modules only, no package.
// `/__served` says what has been sent since it was last asked with `?reset=1` (bytes, requests, and each path's
// count, and `missing`, the paths asked for and not found), so `npm run load` counts the workers' downloads too, which
// the browser's own events leave out. With a base (M6.9b: `/Random-Racing/`, GitHub Pages' address for the game) the
// folder is served under it only, as Pages does, and anything asked for outside it is missing.
// Usage: node tools/serve.mjs <folder> <port> [base]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 4173);
const base = `/${(process.argv[4] ?? '/').replace(/^\/+|\/+$/g, '')}/`.replace('//', '/');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8',
};
const squeezed = new Set(['.html', '.js', '.css', '.json', '.wasm', '.svg', '.md']);
const gzipped = new Map();
const fresh = () => ({ bytes: 0, requests: 0, paths: {}, missing: [] });
let served = fresh();

createServer(async (request, response) => {
  let asked = null;
  try {
    const url = new URL(request.url ?? '/', 'http://host');
    if (url.pathname === '/__served') {
      const said = JSON.stringify(served);
      if (url.searchParams.has('reset')) served = fresh();
      response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(said);
      return;
    }
    // The base without its last slash is sent on to it, as a host does.
    if (base !== '/' && url.pathname === base.slice(0, -1)) {
      response.writeHead(301, { location: base + url.search });
      response.end();
      return;
    }
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    asked = path;
    if (!path.startsWith(base)) throw new Error('outside the base');
    const file = normalize(join(root, path.slice(base.length - 1)));
    if (!file.startsWith(root)) {
      response.writeHead(403);
      response.end();
      return;
    }
    await stat(file);
    const kind = extname(file);
    let body = await readFile(file);
    // Vite names built files by their content (`assets/`, and Rapier's engine), so those may be kept; the rest are asked for again.
    const hashed = /[-.][A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(file) && !file.endsWith('index.html');
    const headers = { 'content-type': types[kind] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' };
    if (squeezed.has(kind) && /\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''))) {
      if (!gzipped.has(file)) gzipped.set(file, gzipSync(body, { level: 9 }));
      body = gzipped.get(file);
      headers['content-encoding'] = 'gzip';
    }
    headers['content-length'] = String(body.length);
    served.bytes += body.length;
    served.requests++;
    served.paths[path] = (served.paths[path] ?? 0) + 1;
    response.writeHead(200, headers);
    response.end(body);
  } catch {
    if (asked) served.missing.push(asked);
    response.writeHead(404);
    response.end();
  }
}).listen(port, '127.0.0.1', () => console.log(`Serving ${root} at http://127.0.0.1:${port}${base}`));
