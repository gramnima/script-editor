// 網頁編輯器的 server。只做三件事：送靜態檔、把 op 交給 store、檔案變動時用 SSE 推送。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { read, commit, undo } from './store.js';
import { OpError, validate } from './model.js';
import { exportWorldModule } from './export.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const STATIC = { '/': 'web/index.html' };

export function serve(file, { port = 4170, host = '127.0.0.1' } = {}) {
  const clients = new Set();
  let lastRev = read(file).rev;

  const broadcast = () => {
    let cur;
    try { cur = read(file); } catch { return; } // 寫入中途讀到半檔就等下一次事件
    if (cur.rev === lastRev) return;
    lastRev = cur.rev;
    const msg = `data: ${JSON.stringify(cur)}\n\n`;
    for (const c of clients) c.write(msg);
  };
  // 監看資料夾而非檔案：atomic rename 會換掉 inode
  let t;
  fs.watch(path.dirname(file), (_, name) => {
    if (name !== path.basename(file)) return;
    clearTimeout(t); t = setTimeout(broadcast, 30);
  });

  const json = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  const body = req => new Promise((ok, no) => {
    let s = ''; req.on('data', d => (s += d)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { no(e); } });
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/api/doc') return json(res, 200, { ...read(file), file: path.basename(file) });
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write(': hi\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (url.pathname === '/api/op' && req.method === 'POST') {
        const op = await body(req);
        const r = commit(file, op, { force: !!op.force });
        return json(res, 200, { rev: r.rev, path: r.path, id: r.id, errors: r.errors });
      }
      if (url.pathname === '/api/undo' && req.method === 'POST') return json(res, 200, undo(file));
      if (url.pathname === '/api/export' && req.method === 'GET') {
        const { doc } = read(file);
        const errs = validate(doc).filter(e => !e.warn);
        if (errs.length) return json(res, 422, { error: '驗證失敗，無法匯出', errors: errs });
        res.writeHead(200, {
          'content-type': 'text/javascript; charset=utf-8',
          'content-disposition': 'attachment; filename="world_data.js"',
          'cache-control': 'no-cache',
        });
        return res.end(exportWorldModule(doc));
      }

      const rel = STATIC[url.pathname] ?? url.pathname.slice(1);
      if (!/^(web|src)\/[\w.-]+\.(html|js|css|svg)$/.test(rel) || rel === 'src/server.js' || rel === 'src/store.js')
        return json(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(rel)] + '; charset=utf-8', 'cache-control': 'no-cache' });
      fs.createReadStream(path.join(ROOT, rel)).pipe(res);
    } catch (e) {
      json(res, e instanceof OpError ? 422 : 500, { error: e.message, errors: e.errors ?? [] });
    }
  });
  server.listen(port, host, () => console.log(`cast editor: http://${host}:${port}  (${file})`));
  return server;
}
