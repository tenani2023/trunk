// Tiny static file server for local review captures: node scripts/serve-static.mjs <dir> <port>  (start it via scripts/proc.mjs)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [dir, port] = process.argv.slice(2);
const types = { '.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.woff2':'font/woff2','.json':'application/json','.xml':'application/xml','.txt':'text/plain' };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(dir, p);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
  if (!fs.existsSync(f)) { res.writeHead(404, {'content-type':'text/html'}); const nf = path.join(dir,'404.html'); return res.end(fs.existsSync(nf)?fs.readFileSync(nf):'404'); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'access-control-allow-origin':'*' });
  fs.createReadStream(f).pipe(res);
}).listen(+port, () => console.log('serving', dir, port));
