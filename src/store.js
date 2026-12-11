// 檔案層：讀、寫（atomic）、快照與 undo。CLI 與 server 都經過這裡，所以是唯一的寫入者。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { applyChecked, splitPath, upgrade } from './model.js';

const HISTORY_KEEP = 200;
const COALESCE_MS = 3000; // 同一路徑連續輸入只留一個快照

export const rev = raw => crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10);

export function read(file) {
  const raw = fs.readFileSync(file, 'utf8');
  return { doc: upgrade(JSON.parse(raw)), rev: rev(raw) };
}

const serialize = doc => JSON.stringify(doc, null, 2) + '\n';

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
  return rev(text);
}

const histDir = file => path.join(path.dirname(file), `.${path.basename(file)}.history`);

function snapshot(file, raw, opPath) {
  const dir = histDir(file);
  fs.mkdirSync(dir, { recursive: true });
  const lastFile = path.join(dir, 'last.json');
  let last = null;
  try { last = JSON.parse(fs.readFileSync(lastFile, 'utf8')); } catch {}
  const now = Date.now();
  if (!(last && last.path === opPath && now - last.t < COALESCE_MS))
    fs.writeFileSync(path.join(dir, `${now}.json`), raw);
  fs.writeFileSync(lastFile, JSON.stringify({ path: opPath, t: now }));
  const snaps = fs.readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).sort();
  for (const f of snaps.slice(0, Math.max(0, snaps.length - HISTORY_KEEP))) fs.unlinkSync(path.join(dir, f));
}

// 讀最新檔案 → 套 op → 驗證 → 快照 → 寫入
export function commit(file, op, opts) {
  const raw = fs.readFileSync(file, 'utf8');
  const res = applyChecked(upgrade(JSON.parse(raw)), op, opts);
  const coalesceKey = op.op === 'set' ? splitPath(op.path).join('/') : `${op.op}:${Date.now()}`;
  snapshot(file, raw, coalesceKey);
  return { ...res, rev: writeAtomic(file, serialize(res.doc)) };
}

export function undo(file) {
  const dir = histDir(file);
  const snaps = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).sort() : [];
  if (!snaps.length) throw new Error('沒有可以復原的紀錄');
  const p = path.join(dir, snaps.at(-1));
  const raw = fs.readFileSync(p, 'utf8');
  fs.unlinkSync(p);
  fs.rmSync(path.join(dir, 'last.json'), { force: true });
  return { rev: writeAtomic(file, raw), left: snaps.length - 1 };
}
