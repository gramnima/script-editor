#!/usr/bin/env node
// cast — 給 agent 與人用的 CLI。所有寫入都經過 store.commit（驗證 + 快照 + atomic write）。
import fs from 'node:fs';
import path from 'node:path';
import { read, commit, undo } from '../src/store.js';
import { get, validate, refsTo, splitPath, shortestPath, OpError, idsOf } from '../src/model.js';
import { ROOT, describe, schemaAt } from '../src/schema.js';
import { buildPrompt, syncNumbers } from '../src/prompt.js';
import { exportWorldModule } from '../src/export.js';
import { serve } from '../src/server.js';

const HELP = `cast <指令> [參數] [--file 路徑]   資料檔預設 $CAST_FILE 或 ./data/world.json

讀取
  ls [集合]                    列出集合（無參數 = 各集合數量）
  get <路徑>                   輸出 JSON。路徑用 / 分隔，清單項目用 id：chars/a/stats/kn
  find <文字>                  全文搜尋，輸出命中的路徑
  refs <集合>/<id>             誰引用了它
  check                        驗證整份資料（有錯誤時 exit 1）
  path <地點> <地點>           地圖上的最短路徑：{dist, places, routes}；到不了 exit 1
  schema [集合]                欄位定義
  prompt <角色id> [--context 文字] [--scene 場景id] [--json]
                               組出該 NPC 的 system prompt；context 用來觸發有 keys 的 lore

寫入（成功時輸出 {"ok":true,...}；驗證失敗不寫入，exit 1）
  set <路徑> <值>              值先試 JSON.parse，失敗就當字串；--str 強制字串
  patch <路徑> <JSON物件>      淺層合併
  add <清單路徑> [JSON]        新增項目，缺的欄位補預設值，輸出新 id
  rm <路徑> [--cascade]        刪除；被引用時需要 --cascade（會清掉引用，ref 持有者一併刪）
  mv <集合>/<id> <新id>        改 id 並更新所有引用
  reorder <路徑> <index>       移動清單項目
  undo                         回到上一個快照
  --force                      略過驗證（寫入仍會快照）

其他
  export [--out 路徑] [--force] 匯出為含 GENERATED - DO NOT EDIT 檔頭的 ES module
  sync-docs <md檔...>          把 <!--n:id-->值<!--/n--> 更新成 numbers 的值
  serve [--port 4170] [--host 127.0.0.1]   開網頁編輯器`;

const argv = process.argv.slice(2);
const flags = {}; const args = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) { args.push(a); continue; }
  const k = a.slice(2);
  if (['file', 'context', 'scene', 'port', 'host', 'out'].includes(k)) flags[k] = argv[++i];
  else flags[k] = true;
}
const file = path.resolve(flags.file ?? process.env.CAST_FILE ?? 'data/world.json');
const out = v => process.stdout.write((typeof v === 'string' ? v : JSON.stringify(v, null, 2)) + '\n');
const fail = (msg, errors) => { out({ ok: false, error: msg, ...(errors?.length ? { errors } : {}) }); process.exit(1); };
const parseVal = s => { if (flags.str) return s; try { return JSON.parse(s); } catch { return s; } };
const need = (n, usage) => { if (args.length < n) fail(`用法：cast ${usage}`); };
const write = op => { const r = commit(file, op, { force: !!flags.force }); out({ ok: true, path: r.path, ...(r.id ? { id: r.id } : {}), ...(r.errors.length ? { warnings: r.errors } : {}) }); };

function find(v, q, p, hits) {
  if (typeof v === 'string' || typeof v === 'number') { if (String(v).toLowerCase().includes(q)) hits.push({ path: p, value: v }); return; }
  if (Array.isArray(v)) v.forEach((x, i) => find(x, q, `${p}/${x && typeof x === 'object' && x.id ? x.id : typeof x === 'string' ? i : i}`, hits));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) find(x, q, p ? `${p}/${k}` : k, hits);
}

try {
  const [cmd, ...rest] = args;
  args.splice(0, args.length, ...rest);
  switch (cmd) {
    case undefined: case 'help': out(HELP); break;
    case 'ls': {
      const { doc } = read(file);
      if (!args[0]) { out(Object.fromEntries(Object.keys(ROOT.fields).map(k => [k, doc[k].length]))); break; }
      const n = ROOT.fields[args[0]]; if (!n) fail(`沒有集合 ${args[0]}`);
      if (n.item.type !== 'object') { out(doc[args[0]]); break; }
      const t = n.item.title ?? 'id', s = n.item.subtitle;
      out(doc[args[0]].map(x => args[0] === 'rels' ? `${x.id}\t${x.from} ${x.dir === 'two' ? '<->' : '->'} ${x.to}\t${x.text}` : `${x.id}\t${x[t] ?? ''}${s ? '\t' + x[s] : ''}`).join('\n'));
      break;
    }
    case 'get': need(1, 'get <路徑>'); out(JSON.stringify(get(read(file).doc, args[0]), null, 2)); break;
    case 'find': { need(1, 'find <文字>'); const hits = []; find(read(file).doc, args[0].toLowerCase(), '', hits); out(hits); break; }
    case 'refs': { need(1, 'refs <集合>/<id>'); const [c, id] = splitPath(args[0]); out(refsTo(read(file).doc, c, id)); break; }
    case 'check': { const e = validate(read(file).doc); out({ ok: !e.length, errors: e }); if (e.length) process.exit(1); break; }
    case 'path': {
      need(2, 'path <地點> <地點>');
      const doc = read(file).doc;
      for (const p of args.slice(0, 2)) if (!idsOf(doc, 'places').includes(p)) fail(`沒有地點 ${p}`);
      const r = shortestPath(doc, args[0], args[1]);
      if (!r) fail(`${args[0]} 到 ${args[1]} 沒有路線相連`);
      out(r); break;
    }
    case 'schema': out(args[0] ? describe(schemaAt(splitPath(args[0])) ?? fail(`沒有 ${args[0]}`)) : describe()); break;
    case 'prompt': {
      need(1, 'prompt <角色id>');
      const r = buildPrompt(read(file).doc, args[0], { context: flags.context ?? '', sceneId: flags.scene ?? '' });
      if (flags.json) out(r);
      else { out(r.text); if (r.missing.length) process.stderr.write(`未定義的引用：${r.missing.join(', ')}\n`); }
      break;
    }
    case 'set': need(2, 'set <路徑> <值>'); write({ op: 'set', path: args[0], value: parseVal(args[1]) }); break;
    case 'patch': need(2, 'patch <路徑> <JSON>'); write({ op: 'patch', path: args[0], value: JSON.parse(args[1]) }); break;
    case 'add': need(1, 'add <清單路徑> [JSON]'); write({ op: 'add', path: args[0], value: args[1] === undefined ? undefined : parseVal(args[1]) }); break;
    case 'rm': need(1, 'rm <路徑>'); write({ op: 'rm', path: args[0], cascade: !!flags.cascade }); break;
    case 'mv': need(2, 'mv <集合>/<id> <新id>'); write({ op: 'mv', path: args[0], to: args[1] }); break;
    case 'reorder': need(2, 'reorder <路徑> <index>'); write({ op: 'reorder', path: args[0], to: +args[1] }); break;
    case 'undo': out({ ok: true, ...undo(file) }); break;
    case 'export': {
      const { doc } = read(file);
      const errs = validate(doc).filter(e => !e.warn);
      if (errs.length && !flags.force) fail('驗證失敗，無法匯出（加 --force 略過）', errs);
      const code = exportWorldModule(doc);
      if (flags.out) {
        const dest = path.resolve(flags.out);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const tmp = `${dest}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, code);
        fs.renameSync(tmp, dest);
        out({ ok: true, out: dest });
      } else {
        process.stdout.write(code);
      }
      break;
    }
    case 'sync-docs': {
      need(1, 'sync-docs <md檔...>');
      const { doc } = read(file);
      out(args.map(f => {
        const src = fs.readFileSync(f, 'utf8'); const { out: o, missing } = syncNumbers(doc, src);
        if (o !== src) fs.writeFileSync(f, o);
        return { file: f, changed: o !== src, missing };
      }));
      break;
    }
    case 'serve': serve(file, { port: +(flags.port ?? 4170), host: flags.host ?? '127.0.0.1' }); break;
    default: fail(`未知指令 ${cmd}；cast help 看用法`);
  }
} catch (e) {
  if (e instanceof OpError) fail(e.message, e.errors);
  if (e.code === 'ENOENT') fail(`找不到檔案 ${e.path}`);
  throw e;
}
