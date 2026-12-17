/**
 * 試験用のローカル HTTP サーバー（外部のサイト・Google API の代わり）。
 * 127.0.0.1 のポート0（空きポート）で待ち受け、受けた要求を記録する。外部には一切つながない。
 * close() は開いている接続もすべて閉じてから終わる（試験のあとに待ち受け・接続を残さない）。
 */
import http from 'node:http';

/**
 * @param {(req: http.IncomingMessage & {body: string}, res: http.ServerResponse) => void | Promise<void>} handler
 */
export async function mockServer(handler) {
  /** @type {{method: string, url: string, headers: http.IncomingHttpHeaders, body: string}[]} */
  const requests = [];
  const sockets = new Set();
  const srv = http.createServer(async (req, res) => {
    let body = '';
    req.setEncoding('utf8');
    for await (const c of req) body += c;
    requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
    try {
      await handler(Object.assign(req, { body }), res);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(e));
    }
  });
  srv.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = /** @type {import('node:net').AddressInfo} */ (srv.address());
  return {
    origin: `http://127.0.0.1:${port}`,
    port,
    requests,
    async close() {
      srv.closeAllConnections?.();
      for (const s of sockets) s.destroy();
      await new Promise((r) => srv.close(() => r(undefined)));
    },
  };
}
