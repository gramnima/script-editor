// 純邏輯：路徑解析、驗證、op 套用。CLI、server、瀏覽器共用。
import { ROOT, schemaAt, defaultFor, refFields, ID_RE, STAT_DEFAULT } from './schema.js';

export class OpError extends Error {
  constructor(msg, errors) { super(msg); this.errors = errors; }
}

export const splitPath = p => (Array.isArray(p) ? p : String(p).split('/').filter(Boolean));
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// 陣列元素的鍵：物件用 id，字串用值本身，否則用 index
function indexIn(arr, seg) {
  let i = arr.findIndex(x => (isObj(x) ? x.id === seg : x === seg));
  if (i < 0 && /^\d+$/.test(seg) && +seg < arr.length) i = +seg;
  return i;
}

// 回傳 { parent, key, value }；key 在陣列時是 index
export function locate(doc, path) {
  const segs = splitPath(path);
  if (!segs.length) throw new OpError('路徑不可為空');
  let cur = doc;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    let key;
    if (Array.isArray(cur)) {
      key = indexIn(cur, s);
      if (key < 0) throw new OpError(`找不到 ${segs.slice(0, i + 1).join('/')}`);
    } else if (isObj(cur)) {
      key = s;
      if (!(s in cur) && i < segs.length - 1) throw new OpError(`找不到 ${segs.slice(0, i + 1).join('/')}`);
    } else throw new OpError(`${segs.slice(0, i).join('/')} 不是容器`);
    if (i === segs.length - 1) return { parent: cur, key, value: cur[key], segs };
    cur = cur[key];
  }
}

export const get = (doc, path) => (splitPath(path).length ? locate(doc, path).value : doc);

// 以 id 集合列出某集合的可引用值
export function idsOf(doc, coll) {
  return (doc[coll] ?? []).map(x => (isObj(x) ? x.id : x));
}

// ---- 文字引用 ----
// 數字 {{id}}、地點 {{place:名稱}}、角色 {{char:id}}、生物 {{mob:id}}
const TAG = { numbers: '', places: 'place', chars: 'char', mobs: 'mob' };
const KIND = { place: 'places', char: 'chars', mob: 'mobs' };
const TAG_RE = /\{\{\s*(?:(place|char|mob)\s*:\s*([^{}]+?)|([A-Za-z0-9_-]+))\s*\}\}/g;
export const tagOf = (coll, id) => `{{${TAG[coll] ? TAG[coll] + ':' : ''}${id}}}`;
// 對字串裡每個引用呼叫 fn(coll, id, match)；fn 回傳字串就取代，否則保留原文
export const mapTags = (s, fn) => s.replace(TAG_RE, (m, k, name, num) => fn(k ? KIND[k] : 'numbers', k ? name : num, m) ?? m);
// 引用的純文字：地點是名稱，角色與生物是名字，數字是值
export function plainOf(coll, item) {
  return coll === 'chars' || coll === 'mobs' ? item.name : coll === 'places' ? item.id : coll === 'numbers' ? String(item.value) : String(item);
}
// 走訪所有字串；fn(s, path) 回傳不同的字串就寫回
function eachString(doc, fn) {
  const visit = (obj, key, path) => {
    const v = obj[key];
    if (typeof v === 'string') { const r = fn(v, path); if (r !== v) obj[key] = r; }
    else if (Array.isArray(v)) v.forEach((x, i) => visit(v, i, `${path}/${isObj(x) && typeof x.id === 'string' ? x.id : i}`));
    else if (isObj(v)) for (const k of Object.keys(v)) if (k !== 'id') visit(v, k, `${path}/${k}`);
  };
  for (const k of Object.keys(ROOT.fields)) if (k in doc) visit(doc, k, k);
}
const retag = (doc, coll, id, fn) => eachString(doc, s => mapTags(s, (c, x) => (c === coll && x === id ? fn() : undefined)));

// 舊檔案缺少後來新增的頂層集合時補上空清單
export function upgrade(doc) {
  for (const [k, n] of Object.entries(ROOT.fields)) if (isObj(doc) && !(k in doc)) doc[k] = defaultFor(n, doc);
  if (Array.isArray(doc.places)) doc.places = doc.places.map(p => typeof p === 'string' ? { id: p, description: '' } : { description: '', ...p });
  for (const c of doc.chars ?? []) {
    const parts = [c.persona].filter(Boolean);
    for (const [key, label] of [['goal', '目標'], ['flaw', '弱點'], ['likes', '喜歡'], ['dislikes', '討厭'], ['stanceLabel', '立場'], ['notes', '補充']]) {
      const value = c[key];
      if (Array.isArray(value) ? value.length : value) parts.push(`${label}：${Array.isArray(value) ? value.join('、') : value}`);
      delete c[key];
    }
    c.persona = parts.join('\n');
  }
  const sysDef = defaultFor(ROOT.fields.chars.item.fields.sys, doc);
  for (const c of doc.chars ?? []) {
    c.sys = { ...sysDef, ...(isObj(c.sys) ? c.sys : {}) };
  }
  for (const m of doc.mobs ?? []) {
    m.sysMin = { ...sysDef, ...(isObj(m.sysMin) ? m.sysMin : {}) };
    m.sysMax = { ...sysDef, ...(isObj(m.sysMax) ? m.sysMax : {}) };
    for (const p of m.parts ?? []) {
      if (p.hp === undefined) p.hp = '100';
      else if (typeof p.hp === 'number') p.hp = String(p.hp);
    }
  }
  for (const r of doc.routes ?? []) {
    if (r.dist === undefined) r.dist = '1';
    else if (typeof r.dist === 'number') r.dist = String(r.dist);
  }
  return doc;
}

// 解析可含 {{id}} 數字變數的字串為有限數字；失敗回傳 null
export function resolveNumber(doc, raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  let invalid = false;
  const expanded = mapTags(s, (coll, id) => {
    if (coll !== 'numbers') { invalid = true; return ''; }
    const item = (doc.numbers ?? []).find(n => n.id === id);
    if (!item) { invalid = true; return ''; }
    return String(item.value);
  });
  if (invalid || /\{\{|\}\}/.test(expanded)) return null;
  const n = Number(expanded);
  return Number.isFinite(n) ? n : null;
}

// 地圖最短路徑（Dijkstra，路線為有向邊 from → to）。到不了回傳 null
export function shortestPath(doc, from, to) {
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
  for (;;) {
    let u = null;
    for (const [k, d] of dist) if (!done.has(k) && (u === null || d < dist.get(u))) u = k;
    if (u === null) return null;
    if (u === to) break;
    done.add(u);
    for (const r of doc.routes ?? []) {
      if (r.from !== u || done.has(r.to)) continue;
      const w = resolveNumber(doc, r.dist);
      if (w === null || !(w > 0)) continue;
      const nd = dist.get(u) + w;
      if (!dist.has(r.to) || nd < dist.get(r.to)) { dist.set(r.to, nd); prev.set(r.to, r); }
    }
  }
  const places = [to], routes = [];
  for (let x = to; x !== from;) { const r = prev.get(x); routes.unshift(r.id); x = r.from; places.unshift(x); }
  return { dist: dist.get(to), places, routes };
}

// ---- 驗證 ----
export function validate(doc) {
  const errs = [];
  // warn：只提示、不擋寫入（例如打字中還沒寫完的 {{…}}）
  const err = (path, msg, warn) => errs.push(warn ? { path, msg, warn } : { path, msg });
  walk(ROOT, doc, '', doc, err);
  // 跨欄位規則
  const checkSys = (prefix, s) => {
    if (!isObj(s)) return;
    for (const [k, v] of Object.entries(s)) {
      if (typeof v !== 'number') continue;
      if ((k === 'max_stamina' || k === 'speed') && !(v > 0)) err(`${prefix}/${k}`, '應大於 0');
      else if (v < 0) err(`${prefix}/${k}`, '不可小於 0');
    }
  };
  for (const c of doc.chars ?? []) checkSys(`chars/${c.id}/sys`, c.sys);
  for (const m of doc.mobs ?? []) {
    for (const k of Object.keys(m.min ?? {}))
      if (m.max?.[k] !== undefined && m.min[k] > m.max[k]) err(`mobs/${m.id}/min/${k}`, `下限 ${m.min[k]} 大於上限 ${m.max[k]}`);
    checkSys(`mobs/${m.id}/sysMin`, m.sysMin);
    checkSys(`mobs/${m.id}/sysMax`, m.sysMax);
    for (const k of Object.keys(m.sysMin ?? {}))
      if (m.sysMax?.[k] !== undefined && m.sysMin[k] > m.sysMax[k]) err(`mobs/${m.id}/sysMin/${k}`, `下限 ${m.sysMin[k]} 大於上限 ${m.sysMax[k]}`);
  }
  for (const it of doc.items ?? []) {
    if (typeof it.weight === 'number' && it.weight < 0) err(`items/${it.id}/weight`, '重量不可小於 0');
  }
  for (const r of doc.routes ?? []) {
    if (r.from === r.to) err(`routes/${r.id}/to`, '起點與終點相同');
    if (typeof r.dist === 'string') {
      const w = resolveNumber(doc, r.dist);
      if (w !== null) {
        if (!(w > 0)) err(`routes/${r.id}/dist`, '距離應大於 0');
      } else if (/\{\{\s*(?:place|char|mob)\s*:/.test(r.dist)) {
        err(`routes/${r.id}/dist`, '距離只能引用數字變數');
      } else if (!/\{\{/.test(r.dist)) {
        err(`routes/${r.id}/dist`, '距離應為大於 0 的數字或 {{變數}}');
      }
    }
  }
  return errs;
}

function walk(n, v, path, doc, err) {
  const t = n.type;
  const bad = msg => err(path, msg);
  const warn = msg => err(path, msg, true);
  switch (t) {
    case 'object': {
      if (!isObj(v)) return bad('應為物件');
      for (const k of Object.keys(v)) if (!(k in n.fields)) err(`${path}/${k}`.replace(/^\//, ''), '未定義的欄位');
      for (const [k, f] of Object.entries(n.fields)) {
        if (!(k in v)) err(`${path ? path + '/' : ''}${k}`, '缺少欄位');
        else walk(f, v[k], `${path ? path + '/' : ''}${k}`, doc, err);
      }
      return;
    }
    case 'list': {
      if (!Array.isArray(v)) return bad('應為陣列');
      const seen = new Set();
      v.forEach((x, i) => {
        const key = isObj(x) && typeof x.id === 'string' ? x.id : (typeof x === 'string' ? x : i);
        if (seen.has(key)) err(`${path}/${key}`, '重複的 id');
        seen.add(key);
        walk(n.item, x, `${path}/${key}`, doc, err);
      });
      return;
    }
    case 'id': if (typeof v !== 'string' || (n.allowSpaces ? !v.trim() || /[\/]/.test(v) : !ID_RE.test(v))) bad(n.allowSpaces ? '地點名稱不可為空或含 /' : 'id 只能用英數、_、-'); return;
    case 'text': case 'longtext': if (typeof v !== 'string') bad('應為字串'); else badTags(doc, v, warn); return;
    case 'tags': case 'lines':
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) bad('應為字串陣列'); else for (const x of v) badTags(doc, x, warn); return;
    case 'select': if (!n.options.includes(v)) bad(`應為 ${n.options.join(' / ')}`); return;
    case 'ref': if (!idsOf(doc, n.to).includes(v)) bad(`引用不存在：${n.to}/${v}`); return;
    case 'refs': {
      if (!Array.isArray(v)) return bad('應為陣列');
      const ids = idsOf(doc, n.to);
      for (const x of v) if (!ids.includes(x)) bad(`引用不存在：${n.to}/${x}`);
      if (new Set(v).size !== v.length) bad('有重複引用');
      return;
    }
    case 'int': if (!Number.isInteger(v) || v < n.min || v > n.max) bad(`應為 ${n.min}..${n.max} 的整數`); return;
    case 'number': if (typeof v !== 'number' || !Number.isFinite(v)) bad('應為數字'); return;
    case 'bool': if (typeof v !== 'boolean') bad('應為 true / false'); return;
    case 'stats': case 'stance': {
      if (!isObj(v)) return bad('應為物件');
      const keys = idsOf(doc, n.keysFrom);
      for (const k of keys) {
        if (!(k in v)) err(`${path}/${k}`, '缺少');
        else if (!Number.isInteger(v[k]) || v[k] < n.min || v[k] > n.max) err(`${path}/${k}`, `應為 ${n.min}..${n.max} 的整數`);
      }
      for (const k of Object.keys(v)) if (!keys.includes(k)) err(`${path}/${k}`, `${n.keysFrom} 沒有這個軸`);
      return;
    }
  }
}

function badTags(doc, s, bad) {
  mapTags(s, (c, id, m) => { if (!idsOf(doc, c).includes(id)) bad(`引用不存在：${m}`); });
}

// ---- 引用 ----
// 找出所有引用 coll/id 的位置；文字裡的 {{…}} 是 kind 'text'（自己內文引用自己不算）
export function refsTo(doc, coll, id) {
  const out = [];
  if (coll in TAG) {
    const own = `${coll}/${id}/`;
    eachString(doc, (s, path) => {
      let hit = false;
      mapTags(s, (c, x) => { if (c === coll && x === id) hit = true; });
      if (hit && !path.startsWith(own)) { const [rc, item] = path.split('/'); out.push({ coll: rc, field: path.split('/').slice(2).join('/'), kind: 'text', item, path }); }
      return s;
    });
  }
  for (const rf of refFields(coll)) for (const item of doc[rf.coll] ?? []) {
    if (rf.sub) {
      for (const sub of item[rf.sub] ?? []) {
        const v = sub[rf.field];
        const hit = rf.kind === 'ref' ? v === id : v?.includes(id);
        if (hit) out.push({ ...rf, item: item.id, subItem: sub.id, path: `${rf.coll}/${item.id}/${rf.sub}/${sub.id}/${rf.field}` });
      }
      continue;
    }
    const v = item[rf.field];
    const hit = rf.kind === 'ref' ? v === id : rf.kind === 'refs' ? v?.includes(id) : v && id in v;
    if (hit) out.push({ ...rf, item: item.id, path: `${rf.coll}/${item.id}/${rf.field}` });
  }
  return out;
}

function renameRefs(doc, coll, from, to) {
  for (const rf of refFields(coll)) for (const item of doc[rf.coll] ?? []) {
    if (rf.sub) {
      for (const sub of item[rf.sub] ?? []) {
        const v = sub[rf.field];
        if (rf.kind === 'ref' && v === from) sub[rf.field] = to;
        else if (rf.kind === 'refs') sub[rf.field] = v.map(x => (x === from ? to : x));
      }
      continue;
    }
    const v = item[rf.field];
    if (rf.kind === 'ref' && v === from) item[rf.field] = to;
    else if (rf.kind === 'refs') item[rf.field] = v.map(x => (x === from ? to : x));
    else if (rf.kind === 'keys' && v && from in v)
      item[rf.field] = Object.fromEntries(Object.entries(v).map(([k, x]) => [k === from ? to : k, x]));
  }
  if (coll in TAG) retag(doc, coll, from, () => tagOf(coll, to));
}

// 刪除引用。ref（單值、必填）的持有者連同刪除：例如刪角色會刪掉它的關係；文字引用換成純文字
function dropRefs(doc, coll, id, item) {
  if (coll in TAG) retag(doc, coll, id, () => plainOf(coll, item));
  for (const rf of refFields(coll)) {
    if (rf.sub) {
      for (const owner of doc[rf.coll] ?? []) {
        if (rf.kind === 'ref') owner[rf.sub] = (owner[rf.sub] ?? []).filter(x => x[rf.field] !== id);
        else for (const sub of owner[rf.sub] ?? []) sub[rf.field] = (sub[rf.field] ?? []).filter(x => x !== id);
      }
      continue;
    }
    if (rf.kind === 'ref') doc[rf.coll] = doc[rf.coll].filter(x => x[rf.field] !== id);
    else for (const item of doc[rf.coll]) {
      if (rf.kind === 'refs') item[rf.field] = item[rf.field].filter(x => x !== id);
      else if (item[rf.field]) delete item[rf.field][id];
    }
  }
}

// 新增一個軸時，補上所有 stats / stance 的鍵
function fillAxisKey(doc, coll, id) {
  for (const rf of refFields(coll)) if (rf.kind === 'keys')
    for (const item of doc[rf.coll]) {
      const t = ROOT.fields[rf.coll].item.fields[rf.field].type;
      item[rf.field][id] = t === 'stats' ? STAT_DEFAULT : 0;
    }
}

export function newId() {
  return Math.random().toString(36).slice(2, 9);
}

// ---- op ----
// op: { op: set|patch|add|rm|mv|reorder, path, value?, to?, cascade? }
// 在 doc 上就地修改；回傳 { path }（add / mv 後的新路徑）
export function apply(doc, op) {
  const segs = splitPath(op.path);
  switch (op.op) {
    case 'set': {
      const { parent, key } = locate(doc, segs);
      if (segs.length === 1) throw new OpError('不能整個覆蓋集合；用 add / rm');
      if (isObj(parent[key]) && 'id' in parent[key] && isObj(op.value) && op.value.id !== parent[key].id)
        throw new OpError('改 id 請用 mv（會更新引用）');
      if (key === 'id' && op.value !== parent.id) throw new OpError('改 id 請用 mv（會更新引用）');
      parent[key] = op.value;
      return { path: segs.join('/') };
    }
    case 'patch': {
      const { value } = locate(doc, segs);
      if (!isObj(value) || !isObj(op.value)) throw new OpError('patch 的目標與值都要是物件');
      if ('id' in op.value && op.value.id !== value.id) throw new OpError('改 id 請用 mv（會更新引用）');
      Object.assign(value, op.value);
      return { path: segs.join('/') };
    }
    case 'add': {
      const arr = get(doc, segs);
      const n = schemaAt(segs);
      if (!Array.isArray(arr) || !n || n.type !== 'list') throw new OpError(`${segs.join('/')} 不是清單`);
      let item;
      if (n.item.type === 'object') {
        const value = segs[0] === 'places' && typeof op.value === 'string' ? { id: op.value } : op.value;
        item = { ...defaultFor(n.item, doc), ...(isObj(value) ? value : {}) };
        if (!item.id) { do item.id = newId(); while (idsOf({ x: arr }, 'x').includes(item.id)); }
      } else item = op.value ?? defaultFor(n.item, doc);
      const at = Number.isInteger(op.at) ? op.at : arr.length;
      arr.splice(at, 0, item);
      if (segs.length === 1 && isObj(item)) fillAxisKey(doc, segs[0], item.id);
      return { path: `${segs.join('/')}/${isObj(item) ? item.id : item}`, id: isObj(item) ? item.id : item };
    }
    case 'rm': {
      const { parent, key, value } = locate(doc, segs);
      if (Array.isArray(parent)) {
        if (segs.length === 2) {
          const id = isObj(value) ? value.id : value;
          const used = refsTo(doc, segs[0], id);
          if (used.length && !op.cascade)
            throw new OpError(`仍被引用（加 cascade 一併清除）`, used.map(u => ({ path: u.path, msg: '引用中' })));
          parent.splice(key, 1);
          dropRefs(doc, segs[0], id, value);
        } else parent.splice(key, 1);
      } else {
        if (schemaAt(segs.slice(0, -1))?.type === 'object') throw new OpError('欄位不能刪；用 set 清空');
        delete parent[key];
      }
      return { path: segs.slice(0, -1).join('/') };
    }
    case 'mv': {
      if (segs.length !== 2) throw new OpError('mv 只用在頂層集合的項目：<集合>/<id>');
      const to = String(op.to ?? '');
      if (!to) throw new OpError('缺少新 id');
      const { parent, key, value } = locate(doc, segs);
      if (idsOf(doc, segs[0]).includes(to)) throw new OpError(`${segs[0]}/${to} 已存在`);
      const from = isObj(value) ? value.id : value;
      if (isObj(value)) {
        if (segs[0] === 'places' ? (!to.trim() || /[\/]/.test(to)) : !ID_RE.test(to)) throw new OpError(segs[0] === 'places' ? '地點名稱不可為空或含 /' : 'id 只能用英數、_、-');
        value.id = to;
      } else parent[key] = to;
      renameRefs(doc, segs[0], from, to);
      return { path: `${segs[0]}/${to}` };
    }
    case 'reorder': {
      const { parent, key } = locate(doc, segs);
      if (!Array.isArray(parent)) throw new OpError('只能排序清單項目');
      const to = Math.max(0, Math.min(parent.length - 1, op.to | 0));
      parent.splice(to, 0, ...parent.splice(key, 1));
      return { path: segs.join('/') };
    }
    default: throw new OpError(`未知的 op：${op.op}`);
  }
}

// 套用 op 並驗證；不改動傳入的 doc
export function applyChecked(doc, op, { force = false } = {}) {
  const next = structuredClone(doc);
  const res = apply(next, op);
  const errors = validate(next);
  if (errors.length && !force) {
    // 只擋這個 op 新造成的錯誤，既有錯誤不阻擋編輯
    const before = new Set(validate(doc).map(e => e.path + e.msg));
    const fresh = errors.filter(e => !e.warn && !before.has(e.path + e.msg));
    if (fresh.length) throw new OpError('驗證失敗', fresh);
  }
  return { doc: next, ...res, errors };
}
