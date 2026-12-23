// Serves a built page and passes everything else to a (pretend) bridge.  node test/page/serve.mjs <dist> <bridge port> [port=5199]
// Use it only with the bridge that `node test/run.mjs --serve` in bridge starts: never with the real one on 4318.
import http from 'node:http'; import { createReadStream, existsSync, statSync } from 'node:fs'; import path from 'node:path'
const [dist0, bport, port = '5199'] = process.argv.slice(2), dist = dist0 ? path.resolve(dist0) : ''; // a relative folder would never match below, and the old page of the bridge would be shown instead
 if (!dist || !bport || bport === '4318') { console.error('usage: serve.mjs <dist> <pretend bridge port>'); process.exit(1) }
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' }
http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), f = path.join(dist, path.normalize(u.pathname === '/' ? '/index.html' : u.pathname))
  if (f.startsWith(path.resolve(dist)) && existsSync(f) && statSync(f).isFile()) { s.writeHead(200, { 'content-type': TYPE[path.extname(f)] ?? 'application/octet-stream' }); return void createReadStream(f).pipe(s) }
  const p = http.request({ host: '127.0.0.1', port: +bport, path: q.url, method: q.method, headers: { ...q.headers, host: '127.0.0.1:' + bport } }, (r) => { s.writeHead(r.statusCode ?? 502, r.headers); r.pipe(s) })
  p.on('error', () => { s.writeHead(502); s.end() }); q.pipe(p)
}).listen(+port, '127.0.0.1', () => console.log('PAGE ' + port))
