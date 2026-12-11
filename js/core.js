/* TRPG / Roguelike 劇本編輯器 — 核心邏輯（可在瀏覽器與 Node 中使用）
 *
 * 資料模型：一個 project = 單一資料來源。
 *   - 實體（entity）之間以 [[名稱]] 或 [[名稱|顯示文字]] 互相引用，改名時全域同步更新。
 *   - 可見性（visibility）決定每位 PC 能看到什麼，用以自動切割出個人劇本。
 *   - 內文可用區塊控制可見性：
 *       :::gm               只有 GM 看得到
 *       :::only [[A]], [[B]] 只有 A、B 看得到
 *       :::not [[A]]        除了 A 以外的人都看得到
 *       :::public           所有人都看得到（即使實體本身未公開，也不會因此公開整個實體）
 *       :::                 區塊結束
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TYPES = {
    world:     { label: '世界觀',    icon: '🌍', plural: '世界觀' },
    location:  { label: '地點',      icon: '🏰', plural: '地點' },
    map:       { label: '地圖',      icon: '🗺', plural: '地圖' },
    faction:   { label: '勢力',      icon: '⚑',  plural: '勢力' },
    character: { label: '角色',      icon: '👤', plural: '角色' },
    item:      { label: '物品',      icon: '🗝', plural: '物品' },
    scene:     { label: '場景/事件', icon: '🎬', plural: '場景/事件' },
    clue:      { label: '線索/秘密', icon: '🔍', plural: '線索/秘密' },
    table:     { label: '隨機表',    icon: '🎲', plural: '隨機表' },
    note:      { label: '筆記',      icon: '📝', plural: '筆記' },
  };
  const TYPE_ORDER = Object.keys(TYPES);

  const uid = () =>
    Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);

  const now = () => new Date().toISOString();

  /* ---------------- 建立 ---------------- */

  function newProject(title) {
    return {
      version: 1,
      meta: { title: title || '未命名劇本', author: '', system: '', players: '', synopsis: '' },
      entities: [],
      createdAt: now(),
      updatedAt: now(),
    };
  }

  function newEntity(type, name, extra) {
    const e = {
      id: uid(),
      type,
      name: name || '未命名' + (TYPES[type] ? TYPES[type].label : ''),
      aliases: [],
      tags: [],
      summary: '',
      body: '',
      fields: [],      // { key, value, vis }
      relations: [],   // { target(id), label, note, vis }
      visibility: { mode: 'gm', who: [] }, // gm | public | some
      updatedAt: now(),
    };
    if (type === 'character') { e.role = 'npc'; e.player = ''; }
    if (type === 'table') { e.dice = ''; e.rows = []; }
    if (type === 'map') { e.mode = 'grid'; e.grid = newGrid(16, 12); e.pins = []; e.nodes = []; e.edges = []; }
    if (type === 'world') e.visibility = { mode: 'public', who: [] };
    return Object.assign(e, extra || {});
  }

  /* ---------------- 地圖 ---------------- */

  /** 地形：cells 是長度 w*h 的字串，每格一個字元 */
  const TERRAIN = {
    '.': { label: '空白', color: 'transparent' },
    'f': { label: '地板', color: '#b9a98a' },
    '#': { label: '牆',   color: '#4a4350' },
    'd': { label: '門',   color: '#8a5a2b' },
    'g': { label: '草地', color: '#6f9a56' },
    't': { label: '樹林', color: '#2f5e3a' },
    'w': { label: '水',   color: '#3d6f9e' },
    'r': { label: '道路', color: '#a08f70' },
    'm': { label: '山岩', color: '#7a7268' },
  };
  const MAP_MAX = 64;

  function newGrid(w, h) { return { w, h, cells: '.'.repeat(w * h) }; }

  /** 調整大小，保留左上角既有內容；標記超出範圍會被移除 */
  function resizeGrid(e, w, h) {
    w = Math.max(1, Math.min(MAP_MAX, w | 0)); h = Math.max(1, Math.min(MAP_MAX, h | 0));
    const g = e.grid;
    let cells = '';
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells += x < g.w && y < g.h ? g.cells[y * g.w + x] : '.';
    e.grid = { w, h, cells };
    e.pins = (e.pins || []).filter((p) => p.x < w && p.y < h);
  }

  function setCell(e, x, y, ch) {
    const g = e.grid;
    if (x < 0 || y < 0 || x >= g.w || y >= g.h || !TERRAIN[ch]) return false;
    const i = y * g.w + x;
    if (g.cells[i] === ch) return false;
    g.cells = g.cells.slice(0, i) + ch + g.cells.slice(i + 1);
    return true;
  }

  /** 座標標示：A1、B3…（欄用字母） */
  const coordLabel = (x, y) => (x < 26 ? String.fromCharCode(65 + x) : 'A' + String.fromCharCode(39 + x)) + (y + 1);

  /** 某視角看得到的標記：標記本身可見（跟隨地圖或單獨設定） */
  function visiblePins(e, viewer) {
    return (e.pins || []).filter((p) => partVisible(p, e, viewer));
  }

  /* ----- 節點圖模式：nodes { id, x, y, label, target, vis }、edges { id, from, to, label, vis } ----- */
  const NODE_W = 140, NODE_H = 40;

  function visibleFlow(e, viewer) {
    const nodes = (e.nodes || []).filter((n) => partVisible(n, e, viewer));
    const ids = new Set(nodes.map((n) => n.id));
    const edges = (e.edges || []).filter((g) => ids.has(g.from) && ids.has(g.to) && partVisible(g, e, viewer));
    return { nodes, edges };
  }

  const nodeText = (n, idx) => {
    const t = n.target && idx ? idx.byId.get(n.target) : null;
    return stripLinks(n.label || '') || (t ? t.name : '') || '（未命名）';
  };

  /** 連線路徑：從來源右側把手到目標左側把手的貝茲曲線 */
  function edgePath(a, b) {
    const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    return { d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
  }

  /**
   * 節點圖 SVG。opts.viewBox 指定視窗（編輯器用）；opts.editor 顯示把手；opts.sel 選取的節點/連線 id。
   */
  function flowSvg(e, viewer, idx, opts) {
    opts = opts || {};
    const { nodes, edges } = visibleFlow(e, viewer);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let vb = opts.viewBox;
    if (!vb) {
      if (!nodes.length) vb = [0, 0, 300, 120];
      else {
        const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
        const x0 = Math.min(...xs) - 30, y0 = Math.min(...ys) - 30;
        vb = [x0, y0, Math.max(...xs) + NODE_W + 30 - x0, Math.max(...ys) + NODE_H + 30 - y0];
      }
    }
    const size = opts.viewBox ? 'width="100%" height="100%"' : `width="${vb[2]}" height="${vb[3]}"`;
    const out = [`<svg class="map-svg flow-svg" xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" ${size}>`,
      `<defs><marker id="fa-${e.id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path class="flow-arrow" d="M0,0 L10,5 L0,10 z" fill="#8a7f70"/></marker>` +
      `<pattern id="fd-${e.id}" width="20" height="20" patternUnits="userSpaceOnUse"><circle class="flow-dot" cx="1" cy="1" r="1" fill="#c9c0b0"/></pattern></defs>`,
      `<rect class="map-bg" x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#f4efe4"/>`,
      `<rect class="flow-bg" x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="url(#fd-${e.id})"/>`];
    for (const g of edges) {
      const p = edgePath(byId.get(g.from), byId.get(g.to));
      const sel = opts.sel === g.id;
      out.push(`<g class="flow-edge${sel ? ' sel' : ''}" data-edge="${g.id}"><path d="${p.d}" fill="none" stroke="transparent" stroke-width="12"/>` +
        `<path class="flow-line" d="${p.d}" fill="none" stroke="#8a7f70" stroke-width="2" marker-end="url(#fa-${e.id})"/>` +
        (g.label ? `<text class="flow-elabel" x="${p.mx}" y="${p.my - 6}" text-anchor="middle" font-size="12" fill="#5a5048" paint-order="stroke" stroke="#f4efe4" stroke-width="4">${escHtml(stripLinks(g.label))}</text>` : '') + '</g>');
    }
    if (opts.pending) out.push(`<path class="flow-pending" d="${opts.pending}" fill="none" stroke="#9a5b1e" stroke-width="2" stroke-dasharray="5 4"/>`);
    for (const n of nodes) {
      const t = n.target && idx ? idx.byId.get(n.target) : null;
      const sel = opts.sel === n.id;
      let label = escHtml(nodeText(n, idx));
      const icon = t && TYPES[t.type] ? TYPES[t.type].icon + ' ' : '';
      let g = `<g class="flow-node${sel ? ' sel' : ''}${t ? ' t-' + t.type : ''}" data-node="${n.id}"><title>${label}</title>` +
        `<rect class="flow-box" x="${n.x}" y="${n.y}" width="${NODE_W}" height="${NODE_H}" rx="8" fill="#fffdf8" stroke="#8a7f70" stroke-width="1.5"/>` +
        `<rect class="flow-bar" x="${n.x}" y="${n.y + 8}" width="4" height="${NODE_H - 16}" rx="2" fill="${t ? '#9a5b1e' : 'transparent'}"/>` +
        `<text x="${n.x + NODE_W / 2}" y="${n.y + NODE_H / 2 + 5}" text-anchor="middle" font-size="13" fill="#2b2620">${escHtml(icon)}${label.length > 14 ? label.slice(0, 13) + '…' : label}</text>`;
      if (opts.editor) g += `<circle class="flow-handle in" cx="${n.x}" cy="${n.y + NODE_H / 2}" r="5" fill="#8a7f70"/>` +
        `<circle class="flow-handle out" data-handle="${n.id}" cx="${n.x + NODE_W}" cy="${n.y + NODE_H / 2}" r="6" fill="#9a5b1e" stroke="#fff" stroke-width="1.5"/>`;
      g += '</g>';
      const l = t && opts.link ? opts.link(t) : null;
      out.push(l ? `<a href="${l.href}" class="wl" data-id="${t.id}">${g}</a>` : g);
    }
    out.push('</svg>');
    return out.join('');
  }

  /**
   * 地圖 SVG。opts.link(target) -> { href, id } | null：決定標記是否可點。
   */
  function mapSvg(e, viewer, idx, opts) {
    opts = opts || {};
    if (e.mode === 'flow') return flowSvg(e, viewer, idx, opts);
    const g = e.grid, S = opts.cell || 24;
    const out = [`<svg class="map-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.w * S} ${g.h * S}" width="${g.w * S}" height="${g.h * S}">`];
    out.push(`<rect class="map-bg" width="${g.w * S}" height="${g.h * S}" fill="#f4efe4"/>`);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const t = TERRAIN[g.cells[y * g.w + x]];
      if (t && t.color !== 'transparent') out.push(`<rect x="${x * S}" y="${y * S}" width="${S}" height="${S}" fill="${t.color}"/>`);
    }
    out.push(`<g class="map-grid" stroke="rgba(0,0,0,.12)" stroke-width="1">`);
    for (let x = 1; x < g.w; x++) out.push(`<line x1="${x * S}" y1="0" x2="${x * S}" y2="${g.h * S}"/>`);
    for (let y = 1; y < g.h; y++) out.push(`<line x1="0" y1="${y * S}" x2="${g.w * S}" y2="${y * S}"/>`);
    out.push('</g>');
    visiblePins(e, viewer).forEach((p, i) => {
      const t = p.target && idx ? idx.byId.get(p.target) : null;
      const title = escHtml((p.label || (t ? t.name : '')) + ' (' + coordLabel(p.x, p.y) + ')');
      const cx = p.x * S + S / 2, cy = p.y * S + S / 2;
      let pin = `<g class="map-pin" data-pin="${i}"><title>${title}</title><circle cx="${cx}" cy="${cy}" r="${S * 0.42}" fill="#9a5b1e" stroke="#fff" stroke-width="2"/>` +
        `<text x="${cx}" y="${cy + S * 0.16}" text-anchor="middle" font-size="${S * 0.45}" font-weight="bold" fill="#fff">${(e.pins || []).indexOf(p) + 1}</text></g>`;
      const l = t && opts.link ? opts.link(t) : null;
      if (l) pin = `<a href="${l.href}" class="wl" data-id="${t.id}">${pin}</a>`;
      out.push(pin);
    });
    out.push('</svg>');
    return out.join('');
  }

  /* ---------------- 索引 ---------------- */

  const norm = (s) => String(s || '').trim().toLowerCase();

  function buildIndex(project) {
    const byId = new Map();
    const byName = new Map();
    for (const e of project.entities) {
      byId.set(e.id, e);
      for (const n of [e.name, ...(e.aliases || [])]) {
        const k = norm(n);
        if (k && !byName.has(k)) byName.set(k, e);
      }
    }
    return { byId, byName, project };
  }

  const resolve = (idx, name) => idx.byName.get(norm(name)) || null;

  /* ---------------- 連結解析 ---------------- */

  const LINK_RE = /\[\[([^\[\]\n]+?)\]\]/g;

  function parseLink(inner) {
    const bar = inner.indexOf('|');
    if (bar < 0) return { name: inner.trim(), display: inner.trim() };
    return { name: inner.slice(0, bar).trim(), display: inner.slice(bar + 1).trim() };
  }

  function parseLinks(text) {
    const out = [];
    String(text || '').replace(LINK_RE, (m, inner) => { out.push(parseLink(inner)); return m; });
    return out;
  }

  /** 收集一個實體上所有可含連結的文字 */
  function textsOf(e) {
    const t = [e.summary, e.body];
    for (const f of e.fields || []) t.push(f.key, f.value);
    for (const r of e.relations || []) t.push(r.label, r.note);
    for (const row of e.rows || []) t.push(row.text);
    for (const p of e.pins || []) t.push(p.label);
    for (const n of e.nodes || []) t.push(n.label);
    for (const g of e.edges || []) t.push(g.label);
    return t.filter(Boolean);
  }

  /** 每個實體連出去的 id（wiki 連結 + 結構化關係） */
  function outgoing(project, idx) {
    idx = idx || buildIndex(project);
    const map = new Map();
    for (const e of project.entities) {
      const set = new Set();
      for (const t of textsOf(e)) {
        for (const l of parseLinks(t)) {
          const tgt = resolve(idx, l.name);
          if (tgt && tgt.id !== e.id) set.add(tgt.id);
        }
      }
      for (const r of e.relations || []) if (r.target && idx.byId.has(r.target) && r.target !== e.id) set.add(r.target);
      for (const p of [...(e.pins || []), ...(e.nodes || [])]) if (p.target && idx.byId.has(p.target) && p.target !== e.id) set.add(p.target);
      map.set(e.id, set);
    }
    return map;
  }

  function backlinks(project, id, idx) {
    const out = outgoing(project, idx);
    const res = [];
    for (const [from, set] of out) if (set.has(id)) res.push(from);
    return res;
  }

  /* ---------------- 可見性 ---------------- */

  /** vis: {mode:'gm'|'public'|'some'|'inherit', who:[ids]} */
  function visAllows(vis, viewer) {
    if (viewer === 'gm') return true;
    if (!vis) return false;
    if (vis.mode === 'public') return true;
    if (vis.mode === 'some') return (vis.who || []).includes(viewer);
    return false;
  }

  function entityVisible(e, viewer) {
    if (viewer === 'gm') return true;
    if (e.id === viewer) return true; // 自己的角色卡永遠看得到
    return visAllows(e.visibility, viewer);
  }

  /** 欄位 / 關係的可見性：inherit 代表跟隨實體 */
  function partVisible(part, e, viewer) {
    if (viewer === 'gm') return true;
    const vis = part.vis || { mode: 'inherit' };
    if (vis.mode === 'inherit') return entityVisible(e, viewer);
    return visAllows(vis, viewer);
  }

  /** 實體不可見，但內文有 :::only 區塊點名 viewer → 回傳那些區塊（否則空字串） */
  function partialText(e, viewer, idx) {
    if (viewer === 'gm' || entityVisible(e, viewer)) return '';
    return filterText(e.body, viewer, idx, { strict: true }).trim();
  }

  /* ---------------- 區塊 ---------------- */

  const BLOCK_ALIASES = {
    gm: 'gm', 主持: 'gm', 主持人: 'gm', gm限定: 'gm',
    public: 'public', 公開: 'public',
    only: 'only', 限: 'only', 限定: 'only',
    not: 'not', 除: 'not', 除了: 'not',
    secret: 'secret',
  };
  const BLOCK_OPEN_RE = /^\s*:::\s*([^\s:]+)\s*(.*)$/;
  const BLOCK_CLOSE_RE = /^\s*:::\s*$/;

  function parseBlockOpen(line) {
    if (BLOCK_CLOSE_RE.test(line)) return null;
    const m = BLOCK_OPEN_RE.exec(line);
    if (!m) return null;
    const kind = BLOCK_ALIASES[m[1].toLowerCase()] || BLOCK_ALIASES[m[1]];
    if (!kind) return null;
    const args = m[2] || '';
    // 名單：可以是 [[A]], [[B]] 或 A, B
    let names = parseLinks(args).map((l) => l.name);
    if (!names.length) names = args.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
    return { kind, names, raw: args };
  }

  /**
   * 依觀看者過濾內文。
   * viewer === 'gm' 時保留所有區塊標記（交由 renderer 顯示為彩色框）。
   * 對 PC：移除看不到的區塊；看得到的 only 區塊轉為 :::secret（不洩漏還有誰知道）。
   */
  function filterText(text, viewer, idx, opts) {
    if (viewer === 'gm') return String(text || '');
    // strict：實體本身對 viewer 不可見，只輸出明確點名 viewer 的 :::only 區塊
    const base = !(opts && opts.strict);
    const lines = String(text || '').split('\n');
    const out = [];
    const stack = []; // { visible, emit }
    const cur = () => (stack.length ? stack[stack.length - 1].visible : base);
    for (const line of lines) {
      const open = parseBlockOpen(line);
      if (open) {
        let ok;
        const ids = open.names.map((n) => resolve(idx, n)).filter(Boolean).map((e) => e.id);
        if (open.kind === 'gm') ok = false;
        else if (open.kind === 'public') ok = true;
        else if (open.kind === 'only' || open.kind === 'secret') ok = open.kind === 'secret' || ids.includes(viewer);
        else if (open.kind === 'not') ok = !ids.includes(viewer);
        const visible = !stack.length && !base && open.kind === 'only' ? ok : cur() && ok;
        const emit = visible && (open.kind === 'only' || open.kind === 'secret');
        stack.push({ visible, emit });
        if (emit) out.push(':::secret');
        continue;
      }
      if (BLOCK_CLOSE_RE.test(line)) {
        if (stack.length) {
          const b = stack.pop();
          if (b.emit) out.push(':::');
        }
        continue;
      }
      if (cur()) out.push(line);
    }
    // 未關閉區塊：補上結尾
    while (stack.length) { const b = stack.pop(); if (b.emit) out.push(':::'); }
    return out.join('\n');
  }

  /** 檢查區塊結構，回傳問題 */
  function checkBlocks(text, idx) {
    const issues = [];
    let depth = 0;
    String(text || '').split('\n').forEach((line, i) => {
      const open = parseBlockOpen(line);
      if (open) {
        depth++;
        if ((open.kind === 'only' || open.kind === 'not') && !open.names.length)
          issues.push({ level: 'error', msg: `第 ${i + 1} 行：:::${open.kind} 沒有指定角色` });
        for (const n of open.names)
          if (!resolve(idx, n)) issues.push({ level: 'error', msg: `第 ${i + 1} 行：區塊指定了不存在的角色「${n}」` });
        return;
      }
      if (BLOCK_CLOSE_RE.test(line)) {
        if (depth === 0) issues.push({ level: 'warn', msg: `第 ${i + 1} 行：多餘的 ::: 結尾` });
        else depth--;
      } else if (/^\s*:::\s*\S/.test(line)) {
        issues.push({ level: 'warn', msg: `第 ${i + 1} 行：未知的區塊類型「${line.trim()}」` });
      }
    });
    if (depth > 0) issues.push({ level: 'warn', msg: `有 ${depth} 個區塊沒有用 ::: 結尾` });
    return issues;
  }

  /* ---------------- 改名同步 ---------------- */

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function replaceNameInText(text, oldName, newName) {
    if (!text) return text;
    const o = escRe(oldName);
    // [[Old]] 與 [[Old|顯示]]（大小寫不敏感）
    let t = text.replace(new RegExp('\\[\\[\\s*' + o + '\\s*(\\|[^\\]]*)?\\]\\]', 'gi'),
      (m, disp) => '[[' + newName + (disp || '') + ']]');
    // 區塊標頭中的裸名字：:::only A, B
    t = t.split('\n').map((line) => {
      const open = parseBlockOpen(line);
      if (!open || /\[\[/.test(open.raw)) return line;
      const parts = open.raw.split(/([,，、])/);
      const changed = parts.map((p) => (norm(p) === norm(oldName) ? p.replace(p.trim(), newName) : p));
      return line.slice(0, line.length - open.raw.length) + changed.join('');
    }).join('\n');
    return t;
  }

  /** 改名並更新全專案引用；回傳被修改的實體數 */
  function renameEntity(project, id, newName) {
    const e = project.entities.find((x) => x.id === id);
    if (!e) return 0;
    const oldName = e.name;
    newName = String(newName || '').trim();
    if (!newName || newName === oldName) return 0;
    e.name = newName;
    e.updatedAt = now();
    let count = 0;
    for (const x of project.entities) {
      let changed = false;
      const rep = (s) => { const r = replaceNameInText(s, oldName, newName); if (r !== s) changed = true; return r; };
      x.summary = rep(x.summary);
      x.body = rep(x.body);
      for (const f of x.fields || []) { f.key = rep(f.key); f.value = rep(f.value); }
      for (const r of x.relations || []) { r.label = rep(r.label); r.note = rep(r.note); }
      for (const row of x.rows || []) row.text = rep(row.text);
      if (changed) { x.updatedAt = now(); count++; }
    }
    project.updatedAt = now();
    return count;
  }

  /** 刪除實體，同時清掉結構化引用（關係、可見性名單）。文字中的連結保留，交由檢查器提示。 */
  function deleteEntity(project, id) {
    project.entities = project.entities.filter((e) => e.id !== id);
    for (const e of project.entities) {
      e.relations = (e.relations || []).filter((r) => r.target !== id);
      for (const p of [...(e.pins || []), ...(e.nodes || [])]) if (p.target === id) p.target = null;
      const strip = (vis) => { if (vis && vis.who) vis.who = vis.who.filter((w) => w !== id); };
      strip(e.visibility);
      for (const f of e.fields || []) strip(f.vis);
      for (const r of e.relations || []) strip(r.vis);
      for (const p of [...(e.pins || []), ...(e.nodes || []), ...(e.edges || [])]) strip(p.vis);
    }
    project.updatedAt = now();
  }

  /* ---------------- 知識（誰知道什麼）同步 ---------------- */

  function knows(e, pcId) {
    return e.id === pcId || visAllows(e.visibility, pcId);
  }

  /** 設定某 PC 是否知道某實體（雙向同步：角色頁與實體頁都讀同一份資料） */
  function setKnows(e, pcId, value, allPcIds) {
    const v = e.visibility || (e.visibility = { mode: 'gm', who: [] });
    if (v.mode === 'public') {
      if (value) return;
      // 公開 → 改為「除了此人以外的所有 PC」
      v.mode = 'some';
      v.who = (allPcIds || []).filter((x) => x !== pcId);
      if (!v.who.length) v.mode = 'gm';
      e.updatedAt = now();
      return;
    }
    e.updatedAt = now();
    const set = new Set(v.who || []);
    if (value) set.add(pcId); else set.delete(pcId);
    v.who = [...set];
    v.mode = v.who.length ? 'some' : 'gm';
  }

  const pcs = (project) => project.entities.filter((e) => e.type === 'character' && e.role === 'pc');

  /* ---------------- Markdown ---------------- */

  const escHtml = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const BLOCK_LABEL = {
    gm: '🎲 GM 限定', public: '📢 公開', only: '🔒 限定', not: '🚫 除了', secret: '🔒 秘密（只有你知道）',
  };

  /**
   * opts.link(name, display) -> html 字串，負責產生連結
   */
  function renderInline(text, opts) {
    const links = [];
    let s = String(text || '').replace(LINK_RE, (m, inner) => {
      const l = parseLink(inner);
      links.push(opts && opts.link ? opts.link(l.name, l.display) : escHtml(l.display));
      return '\u0000' + (links.length - 1) + '\u0000';
    });
    s = escHtml(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
      .replace(/\{(\d*)d(\d+)([+-]\d+)?\}/g, '<span class="dice">🎲$1d$2$3</span>');
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => links[+i]);
  }

  function renderMarkdown(text, opts) {
    opts = opts || {};
    const lines = String(text || '').split('\n');
    const html = [];
    let para = [];
    let list = null; // 'ul' | 'ol'
    let quote = [];
    let table = [];
    const flushPara = () => { if (para.length) { html.push('<p>' + para.map((l) => renderInline(l, opts)).join('<br>') + '</p>'); para = []; } };
    const flushList = () => { if (list) { html.push('</' + list + '>'); list = null; } };
    const flushQuote = () => { if (quote.length) { html.push('<blockquote>' + quote.map((l) => renderInline(l, opts)).join('<br>') + '</blockquote>'); quote = []; } };
    const flushTable = () => {
      if (!table.length) return;
      const rows = table.filter((r) => !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(r));
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      html.push('<table class="md-table">' + rows.map((r, i) =>
        '<tr>' + cells(r).map((c) => (i === 0 ? '<th>' : '<td>') + renderInline(c, opts) + (i === 0 ? '</th>' : '</td>')).join('') + '</tr>').join('') + '</table>');
      table = [];
    };
    const flushAll = () => { flushPara(); flushList(); flushQuote(); flushTable(); };

    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      const open = parseBlockOpen(line);
      if (open) {
        flushAll();
        let label = BLOCK_LABEL[open.kind];
        if ((open.kind === 'only' || open.kind === 'not') && open.names.length)
          label += '：' + open.names.map((n) => renderInline('[[' + n + ']]', opts)).join('、');
        html.push(`<div class="blk blk-${open.kind}"><div class="blk-h">${label}</div>`);
        continue;
      }
      if (BLOCK_CLOSE_RE.test(line)) { flushAll(); html.push('</div>'); continue; }
      let m;
      if (!line.trim()) { flushAll(); continue; }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
        flushAll();
        const lv = Math.min(6, m[1].length + (opts.headingOffset || 0));
        html.push(`<h${lv}>${renderInline(m[2], opts)}</h${lv}>`);
        continue;
      }
      if (/^(-{3,}|\*{3,})$/.test(line.trim())) { flushAll(); html.push('<hr>'); continue; }
      if (/^\s*\|.*\|\s*$/.test(line)) { flushPara(); flushList(); flushQuote(); table.push(line); continue; }
      if ((m = /^>\s?(.*)$/.exec(line))) { flushPara(); flushList(); flushTable(); quote.push(m[1]); continue; }
      if ((m = /^\s*[-*+]\s+(.*)$/.exec(line)) || (m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
        flushPara(); flushQuote(); flushTable();
        const kind = /^\s*\d/.test(line) ? 'ol' : 'ul';
        if (list !== kind) { flushList(); html.push('<' + kind + '>'); list = kind; }
        html.push('<li>' + renderInline(m[1], opts) + '</li>');
        continue;
      }
      flushList(); flushQuote(); flushTable();
      para.push(line);
    }
    flushAll();
    // 補齊未關閉的 div
    const opens = html.filter((h) => h.startsWith('<div class="blk')).length;
    const closes = html.filter((h) => h === '</div>').length;
    for (let i = closes; i < opens; i++) html.push('</div>');
    // 多餘的 </div> 移除
    let bal = 0;
    return html.filter((h) => {
      if (h.startsWith('<div class="blk')) { bal++; return true; }
      if (h === '</div>') { if (bal <= 0) return false; bal--; }
      return true;
    }).join('\n');
  }

  /* ---------------- 實體 → Markdown（依視角） ---------------- */

  const VIS_LABEL = { gm: 'GM 限定', public: '公開', some: '部分角色', inherit: '跟隨實體' };

  function entityToMarkdown(project, e, viewer, idx, opts) {
    opts = opts || {};
    idx = idx || buildIndex(project);
    const L = [];
    const h = opts.level || 2;
    const hashes = '#'.repeat(h);
    if (!opts.noTitle) L.push(`${hashes} ${TYPES[e.type] ? TYPES[e.type].icon + ' ' : ''}${e.name}`);
    if (viewer !== 'gm' && !entityVisible(e, viewer)) {
      const part = partialText(e, viewer, idx);
      if (part) L.push('', part.replace(/^(#{1,5})\s/gm, (m, s) => '#'.repeat(Math.min(6, s.length + h)) + ' '));
      return L.join('\n');
    }
    if (e.aliases && e.aliases.length) L.push(`*別名：${e.aliases.join('、')}*`);
    if (e.type === 'character' && e.role === 'pc' && e.player && !opts.noTitle) L.push(`*玩家：${e.player}*`);
    if (e.summary) L.push('', '> ' + filterText(e.summary, viewer, idx).split('\n').join('\n> '));
    const fields = (e.fields || []).filter((f) => (f.key || f.value) && partVisible(f, e, viewer));
    if (fields.length) {
      L.push('');
      for (const f of fields) L.push(`- **${f.key || '—'}**：${filterText(f.value || '', viewer, idx).replace(/\n/g, ' ')}`);
    }
    const body = filterText(e.body, viewer, idx).trim();
    if (body) {
      // 內文標題降級，避免與實體標題衝突
      L.push('', body.replace(/^(#{1,5})\s/gm, (m, s) => '#'.repeat(Math.min(6, s.length + h)) + ' '));
    }
    const rels = (e.relations || []).filter((r) => idx.byId.has(r.target) && partVisible(r, e, viewer));
    if (rels.length) {
      L.push('', `**關係**`);
      for (const r of rels) {
        const t = idx.byId.get(r.target);
        L.push(`- ${r.label ? r.label + '：' : ''}[[${t.name}]]${r.note ? ' — ' + filterText(r.note, viewer, idx).replace(/\n/g, ' ') : ''}`);
      }
    }
    if (e.type === 'table' && (e.rows || []).length) {
      L.push('', `| ${e.dice || '權重'} | 結果 |`, '|---|---|');
      for (const [range, row] of tableRanges(e)) L.push(`| ${range} | ${String(row.text || '').replace(/\|/g, '/')} |`);
    }
    if (e.type === 'map' && e.mode === 'flow') {
      const { nodes, edges } = visibleFlow(e, viewer);
      const name = (n) => {
        const t = n.target ? idx.byId.get(n.target) : null;
        const label = filterText(n.label || '', viewer, idx).replace(/\n/g, ' ');
        return [t ? `[[${t.name}]]` : '', label && label !== (t && t.name) ? label : ''].filter(Boolean).join('：') || '（未命名）';
      };
      const byId = new Map(nodes.map((n) => [n.id, n]));
      if (nodes.length) { L.push('', '**節點**'); for (const n of nodes) L.push(`- ${name(n)}`); }
      if (edges.length) {
        L.push('', '**連線**');
        for (const g of edges) L.push(`- ${name(byId.get(g.from))} → ${name(byId.get(g.to))}${g.label ? '（' + filterText(g.label, viewer, idx).replace(/\n/g, ' ') + '）' : ''}`);
      }
    } else if (e.type === 'map') {
      const pins = visiblePins(e, viewer);
      L.push('', `*地圖 ${e.grid.w}×${e.grid.h}*`);
      if (pins.length) {
        L.push('', '**地圖標記**');
        for (const p of pins) {
          const t = p.target ? idx.byId.get(p.target) : null;
          const label = filterText(p.label || '', viewer, idx).replace(/\n/g, ' ');
          L.push(`${e.pins.indexOf(p) + 1}. ${coordLabel(p.x, p.y)}　${[t ? `[[${t.name}]]` : '', label].filter(Boolean).join('：') || '—'}`);
        }
      }
    }
    return L.join('\n');
  }

  /* ---------------- 個人劇本（Handout） ---------------- */

  /**
   * 為某位 PC 產生個人劇本 markdown。
   * 內容 = 自己的角色卡 + 別人對自己的（可見）關係 + 所有該 PC 可見的實體（依類型分組）
   */
  function handoutMarkdown(project, pcId) {
    const idx = buildIndex(project);
    const pc = idx.byId.get(pcId);
    if (!pc) return '';
    const L = [];
    L.push(`# ${project.meta.title}`, '', `## 角色劇本：${pc.name}`);
    if (pc.player) L.push(`*玩家：${pc.player}*`);
    if (project.meta.system) L.push(`*系統：${project.meta.system}*`);
    L.push('', '---', '', '## 👤 你的角色');
    L.push(entityToMarkdown(project, pc, pcId, idx, { noTitle: true, level: 3 }));

    // 他人與你的關係（從對方的關係列表中，對你可見的）
    const incoming = [];
    for (const e of project.entities) {
      if (e.id === pcId) continue;
      for (const r of e.relations || []) {
        if (r.target === pcId && partVisible(r, e, pcId)) incoming.push({ e, r });
      }
    }
    if (incoming.length) {
      L.push('', '### 他人與你的關係');
      for (const { e, r } of incoming)
        L.push(`- [[${e.name}]]${r.label ? '（' + r.label + '）' : ''}${r.note ? '：' + filterText(r.note, pcId, idx).replace(/\n/g, ' ') : ''}`);
    }

    const known = project.entities.filter((e) => e.id !== pcId && (entityVisible(e, pcId) || partialText(e, pcId, idx)));
    for (const t of TYPE_ORDER) {
      const list = known.filter((e) => e.type === t);
      if (!list.length) continue;
      L.push('', '---', '', `## ${TYPES[t].icon} ${TYPES[t].plural}`);
      for (const e of list) {
        const secret = !entityVisible(e, pcId) || (e.visibility && e.visibility.mode === 'some');
        L.push('', entityToMarkdown(project, e, pcId, idx, { level: 3 }).replace(/^(### .*)$/m, `$1${secret ? ' 🔒' : ''}`));
      }
    }
    return L.join('\n');
  }

  /** 把 [[名稱|顯示]] 轉成純文字（給玩家的 Markdown 匯出用） */
  function stripLinks(text) {
    return String(text || '').replace(LINK_RE, (m, inner) => parseLink(inner).display);
  }

  /** 產生 handout 用的連結函式：只連到該 PC 看得到的實體 */
  function handoutLinker(project, viewer, idx, hrefFor) {
    idx = idx || buildIndex(project);
    return (name, display) => {
      const t = resolve(idx, name);
      if (t && (entityVisible(t, viewer) || partialText(t, viewer, idx))) return `<a class="wl" href="${hrefFor ? hrefFor(t) : '#e-' + t.id}" data-id="${t.id}">${escHtml(display)}</a>`;
      return `<span class="wl-plain">${escHtml(display)}</span>`;
    };
  }

  function handoutHtml(project, pcId) {
    const idx = buildIndex(project);
    const md = handoutMarkdown(project, pcId);
    // 給每個實體標題加 anchor
    let html = renderMarkdown(md, { link: handoutLinker(project, pcId, idx) });
    for (const e of project.entities) {
      const icon = TYPES[e.type] ? TYPES[e.type].icon + ' ' : '';
      const needle = `<h3>${escHtml(icon + e.name)}`;
      html = html.split(needle).join(`<h3 id="e-${e.id}">${escHtml(icon + e.name)}`);
    }
    return injectMaps(project, html, pcId, idx, (t) => ((entityVisible(t, pcId) || partialText(t, pcId, idx)) ? { href: '#e-' + t.id } : null));
  }

  /** 在每個（完整可見的）地圖實體標題後插入 SVG */
  function injectMaps(project, html, viewer, idx, link) {
    for (const e of project.entities) {
      if (e.type !== 'map' || !entityVisible(e, viewer)) continue;
      const i = html.indexOf(`id="e-${e.id}"`);
      if (i < 0) continue;
      const j = html.indexOf('</h3>', i);
      if (j < 0) continue;
      html = html.slice(0, j + 5) + '<div class="map-wrap">' + mapSvg(e, viewer, idx, { link }) + '</div>' + html.slice(j + 5);
    }
    return html;
  }

  /* ---------------- 隨機表 / 骰子 ---------------- */

  function rollDice(expr, rng) {
    rng = rng || Math.random;
    const m = /^\s*(\d*)d(\d+)\s*([+-]\s*\d+)?\s*$/i.exec(expr || '');
    if (!m) return null;
    const n = Math.min(100, parseInt(m[1] || '1', 10));
    const sides = parseInt(m[2], 10);
    const mod = m[3] ? parseInt(m[3].replace(/\s/g, ''), 10) : 0;
    const rolls = [];
    for (let i = 0; i < n; i++) rolls.push(1 + Math.floor(rng() * sides));
    return { total: rolls.reduce((a, b) => a + b, 0) + mod, rolls, mod };
  }

  /** 回傳 [[範圍字串, row], ...]，依權重累計 */
  function tableRanges(e) {
    const out = [];
    let acc = 0;
    for (const row of e.rows || []) {
      const w = Math.max(0, Number(row.weight) || 0);
      if (!w) { out.push(['—', row]); continue; }
      const a = acc + 1, b = acc + w;
      out.push([a === b ? String(a) : `${a}–${b}`, row]);
      acc = b;
    }
    return out;
  }

  /**
   * 擲一次隨機表：依權重挑一列，展開 {XdY+Z}，並遞迴展開連到其他隨機表的 [[表名]]。
   * 回傳 { text, steps: [{table, roll, row}] }
   */
  function rollTable(project, id, rng, depth, idx) {
    rng = rng || Math.random;
    depth = depth || 0;
    idx = idx || buildIndex(project);
    const e = idx.byId.get(id);
    const steps = [];
    if (!e || e.type !== 'table') return { text: '', steps };
    const rows = (e.rows || []).filter((r) => Number(r.weight) > 0);
    const total = rows.reduce((a, r) => a + Number(r.weight), 0);
    if (!total) return { text: '（空表）', steps };
    let roll = 1 + Math.floor(rng() * total);
    const shown = roll;
    let pick = rows[rows.length - 1];
    for (const r of rows) { roll -= Number(r.weight); if (roll <= 0) { pick = r; break; } }
    steps.push({ table: e.name, roll: shown, total, row: pick.text });
    let text = String(pick.text || '').replace(/\{(\d*d\d+(?:[+-]\d+)?)\}/gi, (m, ex) => {
      const r = rollDice(ex, rng);
      return r ? `${r.total}` : m;
    });
    if (depth < 8) {
      text = text.replace(LINK_RE, (m, inner) => {
        const l = parseLink(inner);
        const t = resolve(idx, l.name);
        if (t && t.type === 'table') {
          const sub = rollTable(project, t.id, rng, depth + 1, idx);
          steps.push(...sub.steps);
          return `〔${sub.text}〕`;
        }
        return m;
      });
    }
    return { text, steps };
  }

  /* ---------------- 一致性檢查 ---------------- */

  function check(project) {
    const idx = buildIndex(project);
    const issues = [];
    const add = (level, e, msg) => issues.push({ level, id: e ? e.id : null, name: e ? e.name : '', msg });

    // 重名
    const seen = new Map();
    for (const e of project.entities) {
      for (const n of [e.name, ...(e.aliases || [])]) {
        const k = norm(n);
        if (!k) continue;
        if (seen.has(k) && seen.get(k) !== e.id) add('error', e, `名稱／別名「${n}」與「${idx.byId.get(seen.get(k)).name}」重複，連結會無法分辨`);
        else seen.set(k, e.id);
      }
      if (/[\[\]|]/.test(e.name)) add('error', e, '名稱不可包含 [ ] | 字元');
    }

    const out = outgoing(project, idx);
    const incoming = new Map(project.entities.map((e) => [e.id, 0]));
    for (const [, set] of out) for (const t of set) incoming.set(t, (incoming.get(t) || 0) + 1);

    const PCs = pcs(project);
    for (const e of project.entities) {
      // 斷掉的連結
      const broken = new Set();
      for (const t of textsOf(e)) for (const l of parseLinks(t)) if (!resolve(idx, l.name)) broken.add(l.name);
      for (const b of broken) add('error', e, `連結到不存在的「[[${b}]]」`);
      // 區塊
      for (const i of checkBlocks(e.body, idx)) add(i.level, e, '內文 ' + i.msg);
      for (const f of e.fields || []) for (const i of checkBlocks(f.value, idx)) add(i.level, e, `欄位「${f.key}」` + i.msg);
      // 關係
      for (const r of e.relations || []) if (!idx.byId.has(r.target)) add('error', e, `關係「${r.label || ''}」指向已刪除的實體`);
      // 可見性
      if (e.visibility && e.visibility.mode === 'some' && !(e.visibility.who || []).length)
        add('warn', e, '可見性為「部分角色」但沒有勾選任何角色（等同 GM 限定）');
      if (e.type === 'map' && !(e.mode === 'flow' ? e.nodes : e.pins).length && !e.body) add('info', e, e.mode === 'flow' ? '節點圖沒有任何節點' : '地圖上沒有任何標記');
      // 洩漏風險：公開實體的公開文字中連到 GM 限定實體
      if (e.visibility && e.visibility.mode === 'public') {
        for (const l of parseLinks(filterText(e.body, '__public__', idx) + '\n' + (e.summary || ''))) {
          const t = resolve(idx, l.name);
          if (t && t.visibility && t.visibility.mode === 'gm' && !(t.type === 'character' && t.role === 'pc'))
            add('info', e, `公開內容提到了 GM 限定的「${t.name}」（玩家會看到名字但無法查看內容）`);
        }
      }
      // 角色
      if (e.type === 'character' && e.role === 'pc' && !e.player) add('info', e, 'PC 尚未指定玩家');
      if (e.type === 'table' && !(e.rows || []).some((r) => Number(r.weight) > 0)) add('warn', e, '隨機表沒有任何有效列（權重 > 0）');
      if (!incoming.get(e.id) && !out.get(e.id).size && e.type !== 'world' && !(e.type === 'character' && e.role === 'pc'))
        add('info', e, '孤立：沒有被引用，也沒有引用其他實體');
      if (!e.summary && !e.body && !(e.fields || []).length) add('info', e, '內容為空');
    }
    if (!PCs.length) add('info', null, '尚未建立任何 PC（角色的身分設為 PC 才會產生個人劇本）');
    const order = { error: 0, warn: 1, info: 2 };
    return issues.sort((a, b) => order[a.level] - order[b.level]);
  }

  /* ---------------- 匯入驗證 / 正規化 ---------------- */

  function normalizeProject(p) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.entities)) throw new Error('不是有效的劇本檔（缺少 entities）');
    const base = newProject();
    p.meta = Object.assign(base.meta, p.meta || {});
    p.version = p.version || 1;
    const ids = new Set();
    p.entities = p.entities.filter((e) => e && TYPES[e.type]).map((e) => {
      const d = newEntity(e.type, e.name);
      const out = Object.assign(d, e);
      if (!out.id || ids.has(out.id)) out.id = uid();
      ids.add(out.id);
      out.aliases = Array.isArray(out.aliases) ? out.aliases : [];
      out.tags = Array.isArray(out.tags) ? out.tags : [];
      out.fields = Array.isArray(out.fields) ? out.fields : [];
      out.relations = Array.isArray(out.relations) ? out.relations : [];
      if (!out.visibility || !out.visibility.mode) out.visibility = { mode: 'gm', who: [] };
      out.visibility.who = out.visibility.who || [];
      if (out.type === 'table') out.rows = Array.isArray(out.rows) ? out.rows : [];
      if (out.type === 'map') {
        const g = out.grid || {};
        const w = Math.max(1, Math.min(MAP_MAX, g.w | 0 || 16)), h = Math.max(1, Math.min(MAP_MAX, g.h | 0 || 12));
        const cells = String(g.cells || '').split('').map((c) => (TERRAIN[c] ? c : '.')).join('');
        out.grid = { w, h, cells: (cells + '.'.repeat(w * h)).slice(0, w * h) };
        out.pins = (Array.isArray(out.pins) ? out.pins : []).filter((p) => p && p.x >= 0 && p.y >= 0 && p.x < w && p.y < h);
        out.mode = out.mode === 'flow' ? 'flow' : 'grid';
        const num = (v) => (Number.isFinite(+v) ? +v : 0);
        out.nodes = (Array.isArray(out.nodes) ? out.nodes : []).filter((n) => n && n.id).map((n) => Object.assign(n, { x: num(n.x), y: num(n.y) }));
        const nid = new Set(out.nodes.map((n) => n.id));
        out.edges = (Array.isArray(out.edges) ? out.edges : []).filter((g) => g && nid.has(g.from) && nid.has(g.to));
      }
      return out;
    });
    return p;
  }

  return {
    TYPES, TYPE_ORDER, VIS_LABEL, uid,
    newProject, newEntity, normalizeProject,
    buildIndex, resolve, parseLinks, parseLink, outgoing, backlinks, textsOf,
    visAllows, entityVisible, partVisible, knows, setKnows, pcs,
    parseBlockOpen, filterText, partialText, checkBlocks,
    replaceNameInText, renameEntity, deleteEntity,
    escHtml, renderInline, renderMarkdown,
    entityToMarkdown, handoutMarkdown, handoutHtml, handoutLinker, stripLinks,
    rollDice, rollTable, tableRanges,
    TERRAIN, MAP_MAX, NODE_W, NODE_H, edgePath, visibleFlow, newGrid, resizeGrid, setCell, coordLabel, visiblePins, mapSvg, injectMaps,
    check,
  };
});
