/* TRPG 劇本編輯器 — UI */
(function () {
  'use strict';
  const C = window.Core;
  const KEY = 'trpg-script-editor:project';
  const UI_KEY = 'trpg-script-editor:ui';
  const THEME_KEY = 'trpg-script-editor:theme';
  const SEED_KEY = 'trpg-script-editor:seed';
  const DEFAULT_SEED = '#a0612a';
  const SEED_PRESETS = [['琥珀', '#a0612a'], ['深紅', '#9c3b3b'], ['玫瑰', '#a8436f'], ['紫羅蘭', '#6b4fa0'], ['靛藍', '#3d5a9e'],
    ['海藍', '#1f7a8c'], ['森綠', '#3f7d4a'], ['橄欖', '#6f7a2e'], ['石墨', '#6b6b6b']];

  /* ================= 外觀 ================= */
  const isDark = () => document.documentElement.dataset.theme !== 'light';
  function setTheme(mode) {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem(THEME_KEY, mode);
    drawThemeBtn();
  }
  function drawThemeBtn() {
    const b = $('#btn-theme');
    if (b) { b.textContent = isDark() ? '☀️' : '🌙'; b.title = isDark() ? '切換為淺色模式' : '切換為深色模式'; }
  }
  const currentSeed = () => localStorage.getItem(SEED_KEY) || DEFAULT_SEED;
  function setSeed(hex) {
    if (!window.applySeed(hex)) return;
    if (hex.toLowerCase() === DEFAULT_SEED) localStorage.removeItem(SEED_KEY); else localStorage.setItem(SEED_KEY, hex);
  }

  /* ================= 狀態 ================= */
  const S = {
    project: null,
    sel: null,
    tab: 'edit',
    viewer: 'gm',
    filter: '',
    collapsed: {},
    handoutPc: null,
    graphViewer: 'gm',
    edTab: {},          // 每種類型上次停留的實體分頁
    pvTab: 'preview',   // 脈絡窗格分頁：preview | links
  };
  let idx = null;
  const undoStack = [];
  let lastJson = '';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const esc = C.escHtml;

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'class') n.className = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k === 'value') n.value = v;
      else if (k === 'checked') n.checked = !!v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(kid));
    return n;
  }

  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), ms || 2200);
  }

  const P = () => S.project;
  const cur = () => (S.sel ? idx.byId.get(S.sel) : null);
  const PCs = () => C.pcs(P());
  const reindex = () => { idx = C.buildIndex(P()); };

  /* ================= 儲存 / 復原 ================= */
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      S.project = raw ? C.normalizeProject(JSON.parse(raw)) : C.normalizeProject(window.Sample.build(C));
    } catch (err) {
      console.error(err);
      S.project = C.normalizeProject(window.Sample.build(C));
      toast('讀取存檔失敗，已載入範例劇本');
    }
    try { Object.assign(S, JSON.parse(localStorage.getItem(UI_KEY) || '{}')); } catch (_) { /* ignore */ }
    reindex();
    if (S.sel && !idx.byId.has(S.sel)) S.sel = null;
    if (!S.sel && P().entities.length) S.sel = P().entities[0].id;
    if (S.viewer !== 'gm' && !idx.byId.has(S.viewer)) S.viewer = 'gm';
    lastJson = JSON.stringify(P());
  }

  function persistUi() {
    const { sel, tab, viewer, collapsed, handoutPc, graphViewer, edTab, pvTab } = S;
    localStorage.setItem(UI_KEY, JSON.stringify({ sel, tab, viewer, collapsed, handoutPc, graphViewer, edTab, pvTab }));
  }

  let saveTimer = null;
  function changed(opts) {
    opts = opts || {};
    P().updatedAt = new Date().toISOString();
    reindex();
    $('#save-status').textContent = '編輯中…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, opts.immediate ? 0 : 500);
    if (opts.sidebar !== false) renderSidebar();
    schedulePreview();
    updateBadge();
  }

  function save() {
    const json = JSON.stringify(P());
    if (json === lastJson) { $('#save-status').textContent = '已儲存'; return; }
    undoStack.push(lastJson);
    if (undoStack.length > 100) undoStack.shift();
    lastJson = json;
    try {
      localStorage.setItem(KEY, json);
      $('#save-status').textContent = '已儲存 ' + new Date().toLocaleTimeString();
    } catch (err) {
      $('#save-status').textContent = '⚠ 儲存失敗（容量不足？請匯出備份）';
    }
  }

  function undo() {
    clearTimeout(saveTimer);
    const json = JSON.stringify(P());
    if (json !== lastJson) { // 還沒存的編輯先回到上次存檔點
      S.project = JSON.parse(lastJson);
    } else if (undoStack.length) {
      lastJson = undoStack.pop();
      S.project = JSON.parse(lastJson);
    } else { toast('沒有可以復原的步驟'); return; }
    localStorage.setItem(KEY, lastJson);
    reindex();
    if (S.sel && !idx.byId.has(S.sel)) S.sel = null;
    renderAll();
    toast('已復原');
  }

  function setProject(p, msg) {
    save();
    undoStack.push(lastJson);
    S.project = C.normalizeProject(p);
    reindex();
    S.sel = P().entities[0] ? P().entities[0].id : null;
    S.viewer = 'gm'; S.handoutPc = null;
    lastJson = JSON.stringify(P());
    localStorage.setItem(KEY, lastJson);
    renderAll();
    if (msg) toast(msg);
  }

  /* ================= 下載 ================= */
  const safeName = (s) => String(s || 'untitled').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'untitled';

  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'text/plain;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // 最小 ZIP（不壓縮），用來一次下載所有劇本
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true);
      parts.push(h, name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(c, name);
      offset += 30 + name.length + data.length;
    }
    const size = central.reduce((a, p) => a + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }

  function standaloneHtml(title, bodyHtml) {
    return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:"Noto Serif TC","Source Han Serif TC",serif;max-width:760px;margin:2em auto;padding:0 1em;line-height:1.75;color:#222}
h1,h2,h3{font-family:"Noto Sans TC",sans-serif}h2{border-bottom:2px solid #b8a27a;padding-bottom:.2em}
blockquote{border-left:4px solid #b8a27a;margin:0;padding:.2em 1em;color:#555;background:#faf6ee}
.blk{border:1px solid #c9b48a;border-radius:6px;padding:.4em .9em;margin:.8em 0;background:#fdf8ec}.blk-h{font-size:.8em;font-weight:bold;color:#8a6d2f}
a{color:#7a4b12}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.2em .6em}.dice{font-family:monospace}
.page{page-break-after:always}</style></head><body>${bodyHtml}</body></html>`;
  }

  /* ================= 連結 ================= */
  function editorLinker(viewer) {
    return (name, display) => {
      const t = C.resolve(idx, name);
      if (!t) return `<a class="wl broken" data-create="${esc(name)}" title="不存在，點擊建立">${esc(display)}</a>`;
      const hidden = viewer !== 'gm' && !C.entityVisible(t, viewer);
      return `<a class="wl t-${t.type}${hidden ? ' hidden-to-viewer' : ''}" data-id="${t.id}" title="${esc(C.TYPES[t.type].label + (hidden ? '（此視角看不到）' : ''))}">${esc(display)}</a>`;
    };
  }

  function onDocClick(ev) {
    const a = ev.target.closest('a.wl');
    if (!a) return;
    ev.preventDefault();
    if (a.dataset.id) { select(a.dataset.id); return; }
    if (a.dataset.create) createWithChooser(a.dataset.create);
  }

  /* ================= 建立 / 選取 ================= */
  function select(id, opts) {
    S.sel = id;
    if (S.tab !== 'edit' && !(opts && opts.stay)) setTab('edit');
    persistUi();
    renderSidebar();
    renderEditor();
    renderPreview();
    const item = $(`#entity-list [data-id="${id}"]`);
    if (item) item.scrollIntoView({ block: 'nearest' });
  }

  function uniqueName(base) {
    let n = base, i = 2;
    while (C.resolve(idx, n)) n = `${base} ${i++}`;
    return n;
  }

  function create(type, name, extra) {
    const e = C.newEntity(type, uniqueName(name || '新' + C.TYPES[type].label), extra);
    P().entities.push(e);
    S.collapsed[type] = false;
    changed({ immediate: true });
    select(e.id);
    const ni = $('#ed-name');
    if (ni && !name) { ni.focus(); ni.select(); }
    return e;
  }

  function createWithChooser(name) {
    modal('建立「' + name + '」', (box, close) => {
      box.append(el('p', {}, '選擇類型：'));
      const grid = el('div', { class: 'type-grid' });
      for (const t of C.TYPE_ORDER) {
        grid.append(el('button', { class: 'tonal', onclick: () => { close(); create(t, name); } }, C.TYPES[t].icon + ' ' + C.TYPES[t].label));
      }
      box.append(grid, el('div', { class: 'modal-actions' }, el('button', { class: 'text', onclick: close }, '取消')));
    });
  }

  function modal(title, build) {
    const back = el('div', { class: 'modal-back' });
    const box = el('div', { class: 'modal' }, el('h3', {}, title));
    const close = () => back.remove();
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.append(box);
    document.body.append(back);
    build(box, close);
    const k = (e) => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } };
    document.addEventListener('keydown', k);
  }

  /* ================= 分頁 ================= */
  function setTab(tab) {
    S.tab = tab;
    persistUi();
    $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
    renderTab();
  }

  function renderTab() {
    if (S.tab === 'edit') { renderSidebar(); renderEditor(); renderPreview(); }
    if (S.tab === 'handouts') renderHandouts();
    if (S.tab === 'matrix') renderMatrix();
    if (S.tab === 'graph') renderGraph();
    if (S.tab === 'check') renderCheck();
    if (S.tab === 'project') renderProject();
  }

  function renderAll() {
    $('#proj-title').textContent = P().meta.title;
    document.title = P().meta.title + ' — TRPG 劇本編輯器';
    setTab(S.tab);
    updateBadge();
  }

  function updateBadge() {
    const issues = C.check(P());
    const n = issues.filter((i) => i.level !== 'info').length;
    const b = $('#check-badge');
    b.textContent = n || '';
    b.className = 'badge' + (issues.some((i) => i.level === 'error') ? ' err' : n ? ' warn' : '');
  }

  /* ================= 側邊欄 ================= */
  /** MD3 選單：在 anchor 下方列出所有類型，選一個就建立 */
  function typeMenu(anchor, onPick) {
    closeMenu();
    const r = anchor.getBoundingClientRect();
    const menu = el('div', { class: 'menu', role: 'menu', style: `left:${r.left}px;top:${r.bottom + 4}px;min-width:${r.width}px` },
      C.TYPE_ORDER.map((t) => el('button', { class: 'menu-it', role: 'menuitem', onclick: () => { closeMenu(); onPick(t); } },
        el('span', { class: 'mi-ic' }, C.TYPES[t].icon), C.TYPES[t].label)));
    document.body.append(menu);
    const first = menu.querySelector('button'); if (first) first.focus();
    setTimeout(() => document.addEventListener('pointerdown', closeMenu._outside = (ev) => { if (!menu.contains(ev.target)) closeMenu(); }));
    menu.addEventListener('keydown', (ev) => {
      const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
      if (ev.key === 'Escape') { closeMenu(); anchor.focus(); }
      if (ev.key === 'ArrowDown') { ev.preventDefault(); items[(i + 1) % items.length].focus(); }
      if (ev.key === 'ArrowUp') { ev.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
  }
  function closeMenu() {
    $$('.menu').forEach((m) => m.remove());
    if (closeMenu._outside) { document.removeEventListener('pointerdown', closeMenu._outside); closeMenu._outside = null; }
  }

  function matches(e, q) {
    if (!q) return true;
    q = q.toLowerCase();
    return [e.name, ...(e.aliases || []), ...(e.tags || []), e.summary, e.body].some((s) => String(s || '').toLowerCase().includes(q));
  }

  function visBadge(e) {
    const v = e.visibility || {};
    if (e.type === 'character' && e.role === 'pc') return el('span', { class: 'vb pc', title: 'PC（會產生個人劇本）' }, 'PC');
    if (v.mode === 'public') return el('span', { class: 'vb pub', title: '公開' }, '公');
    if (v.mode === 'some') return el('span', { class: 'vb some', title: '限定：' + (v.who || []).map((w) => (idx.byId.get(w) || {}).name).join('、') }, (v.who || []).length);
    return el('span', { class: 'vb gm', title: 'GM 限定' }, 'GM');
  }

  function renderSidebar() {
    const list = $('#entity-list');
    if (!list) return;
    list.innerHTML = '';
    const q = S.filter.trim();
    for (const t of C.TYPE_ORDER) {
      const items = P().entities.filter((e) => e.type === t && matches(e, q))
        .sort((a, b) => (t === 'character' ? (a.role === 'pc' ? 0 : 1) - (b.role === 'pc' ? 0 : 1) : 0) || a.name.localeCompare(b.name, 'zh-Hant'));
      if (q && !items.length) continue;
      const collapsed = !q && S.collapsed[t];
      const head = el('div', { class: 'grp-h', onclick: () => { S.collapsed[t] = !S.collapsed[t]; persistUi(); renderSidebar(); } },
        el('span', { class: 'chev' }, collapsed ? '▸' : '▾'),
        el('span', { class: 'gt' }, C.TYPES[t].icon + ' ' + C.TYPES[t].plural),
        el('span', { class: 'cnt' }, String(items.length)),
        el('button', { class: 'mini', title: '新增' + C.TYPES[t].label, onclick: (ev) => { ev.stopPropagation(); create(t); } }, '＋'));
      list.append(head);
      if (collapsed) continue;
      for (const e of items) {
        list.append(el('div', {
          class: 'item' + (e.id === S.sel ? ' sel' : ''), 'data-id': e.id,
          onclick: () => select(e.id), title: e.summary || '',
        }, el('span', { class: 'nm' }, e.name), visBadge(e)));
      }
    }
  }

  /* ================= 可見性編輯元件 ================= */
  function visEditor(vis, onChange, opts) {
    opts = opts || {};
    const wrap = el('div', { class: 'vis' + (opts.compact ? ' compact' : '') });
    const sel = el('select', {
      onchange: () => {
        vis.mode = sel.value;
        if (vis.mode === 'some' && !vis.who) vis.who = [];
        draw(); onChange();
      },
    });
    const modes = opts.inherit ? ['inherit', 'public', 'some', 'gm'] : ['public', 'some', 'gm'];
    for (const m of modes) sel.append(el('option', { value: m }, { inherit: '↳ 跟隨實體', public: '📢 公開', some: '🔒 部分角色', gm: '🎲 GM 限定' }[m]));
    sel.value = vis.mode || (opts.inherit ? 'inherit' : 'gm');
    const who = el('div', { class: 'who' });
    function draw() {
      who.innerHTML = '';
      wrap.dataset.mode = vis.mode;
      if (vis.mode !== 'some') return;
      const pcs = PCs();
      if (!pcs.length) { who.append(el('span', { class: 'muted' }, '尚無 PC')); return; }
      for (const pc of pcs) {
        const on = (vis.who || []).includes(pc.id);
        who.append(el('label', { class: 'chip' + (on ? ' on' : '') },
          el('input', {
            type: 'checkbox', checked: on, onchange: (ev) => {
              const s = new Set(vis.who || []);
              ev.target.checked ? s.add(pc.id) : s.delete(pc.id);
              vis.who = [...s];
              draw(); onChange();
            },
          }), pc.name));
      }
    }
    draw();
    wrap.append(sel, who);
    return wrap;
  }

  /* ================= 編輯器 ================= */
  function field(label, input, hint) {
    return el('div', { class: 'fld' }, el('label', {}, label), input, hint ? el('div', { class: 'hint' }, hint) : null);
  }

  function touch(e) { e.updatedAt = new Date().toISOString(); }

  /** 實體頁的分頁：內容、欄位與關係、類型專屬 */
  function specialTab(e) {
    if (e.type === 'table') return '🎲 隨機表';
    if (e.type === 'map') return '🗺 地圖';
    if (e.type === 'character' && e.role === 'pc') return '📚 已知情報';
    return null;
  }

  /** Notion 式屬性列：左標籤、右值 */
  function prop(icon, label, control, hint) {
    return el('div', { class: 'prop' },
      el('div', { class: 'prop-k' }, el('span', { class: 'prop-ic' }, icon), label),
      el('div', { class: 'prop-v' }, control, hint ? el('div', { class: 'hint' }, hint) : null));
  }

  function renderEditor() {
    const box = $('#editor');
    if (!box) return;
    box.innerHTML = '';
    const e = cur();
    const page = el('div', { class: 'page' });
    box.append(page);
    if (!e) {
      page.append(el('div', { class: 'empty' },
        el('h2', {}, '開始建立你的劇本'),
        el('p', { class: 'muted' }, '從左側選擇或新增一個實體。用 [[名稱]] 互相連結，所有資訊都會自動同步。'),
        el('div', { class: 'type-grid' }, C.TYPE_ORDER.map((t) => el('button', { class: 'tonal', onclick: () => create(t) }, C.TYPES[t].icon + ' 新增' + C.TYPES[t].label)))));
      return;
    }

    // 1. 動作列：類型（左）｜複製、刪除（右）
    const typeSel = el('select', {
      class: 'type-sel', title: '類型', onchange: () => {
        const old = e.type;
        e.type = typeSel.value;
        if (e.type === 'character' && !e.role) { e.role = 'npc'; e.player = ''; }
        if (e.type === 'table' && !e.rows) { e.rows = []; e.dice = ''; }
        if (e.type === 'map' && !e.grid) { e.mode = 'grid'; e.grid = C.newGrid(16, 12); e.pins = []; e.nodes = []; e.edges = []; }
        if (old === 'character' && e.type !== 'character' && e.role === 'pc') e.role = 'npc';
        touch(e); changed(); renderEditor();
      },
    });
    for (const t of C.TYPE_ORDER) typeSel.append(el('option', { value: t }, C.TYPES[t].icon + ' ' + C.TYPES[t].label));
    typeSel.value = e.type;
    page.append(el('div', { class: 'ed-actions' }, typeSel, el('span', { class: 'push' }),
      el('button', { class: 'text', title: '複製這個實體', onclick: () => duplicate(e) }, '⧉ 複製'),
      el('button', { class: 'text danger', title: '刪除這個實體（可復原）', onclick: () => remove(e) }, '🗑️ 刪除')));

    // 2. 標題
    const nameIn = el('input', { id: 'ed-name', class: 'name-in', value: e.name, placeholder: '名稱', 'aria-label': '名稱' });
    nameIn.addEventListener('change', () => {
      const nv = nameIn.value.trim();
      if (!nv) { nameIn.value = e.name; return; }
      if (/[\[\]|]/.test(nv)) { toast('名稱不可包含 [ ] | 字元'); nameIn.value = e.name; return; }
      const clash = C.resolve(idx, nv);
      if (clash && clash.id !== e.id) { toast(`「${nv}」已被「${clash.name}」使用`); nameIn.value = e.name; return; }
      const n = C.renameEntity(P(), e.id, nv);
      changed();
      renderEditor();
      toast(n ? `已改名，並同步更新了 ${n} 個實體中的引用` : '已改名');
    });
    nameIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') nameIn.blur(); });

    // 3. 摘要（副標題）
    const sumIn = el('textarea', { class: 'sum-in', rows: 1, placeholder: '一句話摘要（可用 [[連結]]）', 'aria-label': '摘要' });
    sumIn.value = e.summary || '';
    sumIn.addEventListener('input', () => { e.summary = sumIn.value; touch(e); changed({ sidebar: false }); autoGrow(sumIn); });
    attachAutocomplete(sumIn);
    setTimeout(() => autoGrow(sumIn));
    page.append(nameIn, sumIn);

    // 4. 屬性列
    const csv = (arr) => (arr || []).join(', ');
    const parseCsv = (s) => s.split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
    const aliasIn = el('input', { value: csv(e.aliases), placeholder: '以逗號分隔，也可用來連結' });
    aliasIn.addEventListener('change', () => { e.aliases = parseCsv(aliasIn.value); touch(e); changed(); renderPreview(); });
    const tagIn = el('input', { value: csv(e.tags), placeholder: '以逗號分隔' });
    tagIn.addEventListener('change', () => { e.tags = parseCsv(tagIn.value); touch(e); changed(); });
    const props = el('div', { class: 'props' },
      prop('👁', '可見性', visEditor(e.visibility, () => { touch(e); changed(); }),
        e.type === 'character' && e.role === 'pc' ? '角色本人永遠看得到自己的角色卡；這裡設定其他 PC 能否看到。' : null),
      prop('🏷', '別名', aliasIn),
      prop('#', '標籤', tagIn));
    if (e.type === 'character') {
      const roleSel = el('select', {
        onchange: () => {
          e.role = roleSel.value;
          if (e.role === 'pc' && e.visibility.mode === 'gm') e.visibility = { mode: 'some', who: [e.id] };
          touch(e); changed(); renderAll();
        },
      }, el('option', { value: 'npc' }, 'NPC'), el('option', { value: 'pc' }, 'PC（玩家角色，產生個人劇本）'));
      roleSel.value = e.role || 'npc';
      const playerIn = el('input', { value: e.player || '', placeholder: '玩家名稱', disabled: e.role !== 'pc' });
      playerIn.addEventListener('input', () => { e.player = playerIn.value; touch(e); changed({ sidebar: false }); });
      props.append(prop('🎭', '身分', roleSel), prop('🎮', '玩家', playerIn));
    }
    page.append(props);

    // 5. 分頁
    const special = specialTab(e);
    let tab = S.edTab[e.type] || 'content';
    if (tab === 'special' && !special) tab = 'content';
    const linkCount = (e.fields || []).length + (e.relations || []).length;
    const tabs = [['content', '📝 內容'], ['links', '🔗 欄位與關係' + (linkCount ? ` (${linkCount})` : '')]];
    if (special) tabs.push(['special', special]);
    page.append(el('div', { class: 'sec-tabs', role: 'tablist' }, tabs.map(([k, label]) =>
      el('button', { role: 'tab', 'aria-selected': String(k === tab), class: k === tab ? 'active' : '', onclick: () => { S.edTab[e.type] = k; persistUi(); renderEditor(); } }, label))));
    const panel = el('div', { class: 'tab-panel', role: 'tabpanel' });
    page.append(panel);

    if (tab === 'content') {
      const bodyIn = el('textarea', { class: 'body-in', rows: 20, placeholder: '內文（Markdown）。輸入 [[ 會跳出連結選單。', 'aria-label': '內文' });
      bodyIn.value = e.body || '';
      bodyIn.addEventListener('input', () => { e.body = bodyIn.value; touch(e); changed({ sidebar: false }); });
      attachAutocomplete(bodyIn);
      bodyIn.addEventListener('keydown', (ev) => {
        if (ev.key === 'Tab' && !$('#ac').classList.contains('show')) { ev.preventDefault(); insertAt(bodyIn, '  ', ''); }
      });
      panel.append(el('div', { class: 'toolbar' },
        tbBtn('B', '粗體', () => wrapSel(bodyIn, '**', '**')),
        tbBtn('H', '標題', () => linePrefix(bodyIn, '# ')),
        tbBtn('•', '清單', () => linePrefix(bodyIn, '- ')),
        tbBtn('[[ ]]', '連結', () => { wrapSel(bodyIn, '[[', ']]'); showAc(bodyIn); }),
        el('span', { class: 'sep' }),
        tbBtn('🎲 GM', '插入 GM 限定區塊', () => blockInsert(bodyIn, ':::gm')),
        tbBtn('🔒 限定…', '插入只有特定角色看得到的區塊', () => pickPcs('只有這些角色看得到', (names) => blockInsert(bodyIn, ':::only ' + names))),
        tbBtn('🚫 除了…', '插入除了特定角色外都看得到的區塊', () => pickPcs('除了這些角色以外都看得到', (names) => blockInsert(bodyIn, ':::not ' + names))),
        tbBtn('📢 公開', '插入公開區塊', () => blockInsert(bodyIn, ':::public')),
        el('span', { class: 'sep' }),
        tbBtn('{1d6}', '插入骰子', () => insertAt(bodyIn, '{1d6}', ''))), bodyIn);
    } else if (tab === 'links') {
      panel.append(renderFields(e), renderRelations(e));
    } else if (e.type === 'table') {
      panel.append(renderTableRows(e));
    } else if (e.type === 'map') {
      const modeSel = el('select', { onchange: () => { e.mode = modeSel.value; touch(e); changed({ sidebar: false }); renderEditor(); } },
        el('option', { value: 'grid' }, '▦ 格子地圖'), el('option', { value: 'flow' }, '🔀 節點圖（房間與通道）'));
      modeSel.value = e.mode || 'grid';
      panel.append(field('地圖模式（兩種資料都會保留）', modeSel), e.mode === 'flow' ? renderFlowEditor(e) : renderMapEditor(e));
    } else {
      panel.append(renderKnowledge(e));
    }

    // 6. 頁尾
    page.append(el('div', { class: 'ed-foot' }, '最後更新：' + new Date(e.updatedAt).toLocaleString()));
  }

  function tbBtn(label, title, fn) {
    return el('button', { type: 'button', title, onclick: (ev) => { ev.preventDefault(); fn(); } }, label);
  }

  function emitInput(ta) { ta.dispatchEvent(new Event('input')); ta.focus(); }

  function insertAt(ta, before, after) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    const v = ta.value;
    ta.value = v.slice(0, s) + before + v.slice(s, e) + after + v.slice(e);
    ta.selectionStart = s + before.length;
    ta.selectionEnd = e + before.length;
    emitInput(ta);
  }
  const wrapSel = (ta, a, b) => insertAt(ta, a, b);
  function linePrefix(ta, prefix) {
    const s = ta.selectionStart;
    const ls = ta.value.lastIndexOf('\n', s - 1) + 1;
    ta.value = ta.value.slice(0, ls) + prefix + ta.value.slice(ls);
    ta.selectionStart = ta.selectionEnd = s + prefix.length;
    emitInput(ta);
  }
  function blockInsert(ta, header) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    const v = ta.value;
    const pre = s > 0 && v[s - 1] !== '\n' ? '\n' : '';
    const inner = v.slice(s, e) || '';
    const text = `${pre}${header}\n${inner}`;
    ta.value = v.slice(0, s) + text + `\n:::\n` + v.slice(e);
    ta.selectionStart = ta.selectionEnd = s + text.length;
    emitInput(ta);
  }

  function pickPcs(title, cb) {
    const pcs = PCs();
    const chars = P().entities.filter((x) => x.type === 'character');
    if (!chars.length) { toast('請先建立角色'); return; }
    modal(title, (box, close) => {
      const chosen = new Set();
      const list = el('div', { class: 'who' });
      for (const c of pcs.length ? pcs : chars) {
        list.append(el('label', { class: 'chip' }, el('input', {
          type: 'checkbox', onchange: (ev) => { ev.target.checked ? chosen.add(c.name) : chosen.delete(c.name); ev.target.parentNode.classList.toggle('on', ev.target.checked); },
        }), c.name));
      }
      box.append(list, el('div', { class: 'modal-actions' },
        el('button', { onclick: close }, '取消'),
        el('button', { class: 'primary', onclick: () => { if (!chosen.size) return; close(); cb([...chosen].map((n) => `[[${n}]]`).join(', ')); } }, '插入')));
    });
  }

  function renderFields(e) {
    const wrap = el('div', { class: 'fld' }, el('label', {}, '欄位（屬性、能力值、秘密設定…，可個別設定可見性）'));
    const tbl = el('div', { class: 'rows' });
    (e.fields || []).forEach((f, i) => {
      f.vis = f.vis || { mode: 'inherit' };
      const k = el('input', { class: 'k', value: f.key || '', placeholder: '欄位名' });
      k.addEventListener('input', () => { f.key = k.value; touch(e); changed({ sidebar: false }); });
      const v = el('textarea', { class: 'v', rows: 1, placeholder: '內容（可用 [[連結]]）' });
      v.value = f.value || '';
      v.addEventListener('input', () => { f.value = v.value; touch(e); changed({ sidebar: false }); autoGrow(v); });
      attachAutocomplete(v);
      setTimeout(() => autoGrow(v));
      tbl.append(el('div', { class: 'row-item' }, k, v,
        visEditor(f.vis, () => { touch(e); changed({ sidebar: false }); }, { inherit: true, compact: true }),
        moveBtns(e.fields, i, () => { touch(e); changed({ sidebar: false }); renderEditor(); })));
    });
    wrap.append(tbl, el('button', { class: 'add', onclick: () => { e.fields.push({ key: '', value: '', vis: { mode: 'inherit' } }); touch(e); changed({ sidebar: false }); renderEditor(); } }, '＋ 欄位'));
    return wrap;
  }

  function autoGrow(t) { t.style.height = 'auto'; t.style.height = Math.min(240, t.scrollHeight + 2) + 'px'; }

  function moveBtns(arr, i, after) {
    return el('span', { class: 'mv' },
      el('button', { class: 'mini', title: '上移', disabled: i === 0, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; after(); } }, '↑'),
      el('button', { class: 'mini danger', title: '刪除', onclick: () => { arr.splice(i, 1); after(); } }, '✕'));
  }

  function entityPicker(value, onPick, exclude) {
    const sel = el('select', { class: 'picker', onchange: () => onPick(sel.value) });
    sel.append(el('option', { value: '' }, '— 選擇 —'));
    for (const t of C.TYPE_ORDER) {
      const g = el('optgroup', { label: C.TYPES[t].icon + ' ' + C.TYPES[t].plural });
      for (const x of P().entities.filter((x) => x.type === t && x.id !== exclude)) g.append(el('option', { value: x.id }, x.name));
      if (g.children.length) sel.append(g);
    }
    sel.value = value || '';
    return sel;
  }

  function renderRelations(e) {
    const wrap = el('div', { class: 'fld' }, el('label', {}, '關係（會自動出現在對方頁面）'));
    const tbl = el('div', { class: 'rows' });
    (e.relations || []).forEach((r, i) => {
      r.vis = r.vis || { mode: 'inherit' };
      const lab = el('input', { class: 'k', value: r.label || '', placeholder: '關係（如：宿敵）' });
      lab.addEventListener('input', () => { r.label = lab.value; touch(e); changed({ sidebar: false }); });
      const note = el('input', { class: 'v', value: r.note || '', placeholder: '說明' });
      note.addEventListener('input', () => { r.note = note.value; touch(e); changed({ sidebar: false }); });
      tbl.append(el('div', { class: 'row-item' },
        entityPicker(r.target, (v) => { r.target = v; touch(e); changed(); }, e.id), lab, note,
        visEditor(r.vis, () => { touch(e); changed({ sidebar: false }); }, { inherit: true, compact: true }),
        moveBtns(e.relations, i, () => { touch(e); changed(); renderEditor(); })));
    });
    wrap.append(tbl, el('button', { class: 'add', onclick: () => { e.relations.push({ target: '', label: '', note: '', vis: { mode: 'inherit' } }); touch(e); changed({ sidebar: false }); renderEditor(); } }, '＋ 關係'));

    // 反向關係（別人指向我）
    const incoming = [];
    for (const x of P().entities) for (const r of x.relations || []) if (r.target === e.id) incoming.push({ x, r });
    if (incoming.length) {
      wrap.append(el('div', { class: 'incoming' }, el('div', { class: 'muted small' }, '← 其他實體對此的關係（在對方頁面編輯）'),
        incoming.map(({ x, r }) => el('div', { class: 'in-rel' },
          el('a', { class: 'wl', 'data-id': x.id, href: '#', onclick: (ev) => { ev.preventDefault(); select(x.id); } }, x.name),
          ` ${r.label ? '（' + r.label + '）' : ''}${r.note ? '：' + r.note : ''} `,
          el('span', { class: 'muted small' }, visText(r.vis, x))))));
    }
    return wrap;
  }

  function visText(vis, owner) {
    if (!vis || vis.mode === 'inherit') return '[跟隨' + (owner ? '：' + visText(owner.visibility) : '') + ']';
    if (vis.mode === 'some') return '[' + (vis.who || []).map((w) => (idx.byId.get(w) || {}).name).filter(Boolean).join('、') + ']';
    return '[' + C.VIS_LABEL[vis.mode] + ']';
  }

  function renderTableRows(e) {
    const wrap = el('div', { class: 'fld' }, el('label', {}, '隨機表（依權重抽選；可用 {2d6} 骰子，連結其他隨機表會自動連鎖擲骰）'));
    const diceIn = el('input', { value: e.dice || '', placeholder: '標示用骰子，如 1d10（選填）', class: 'short' });
    diceIn.addEventListener('input', () => { e.dice = diceIn.value; touch(e); changed({ sidebar: false }); });
    wrap.append(diceIn);
    const ranges = C.tableRanges(e);
    const tbl = el('div', { class: 'rows' });
    (e.rows || []).forEach((row, i) => {
      const w = el('input', { type: 'number', min: 0, class: 'w', value: row.weight == null ? 1 : row.weight, title: '權重' });
      w.addEventListener('input', () => { row.weight = Number(w.value); touch(e); changed({ sidebar: false }); });
      const t = el('input', { class: 'v', value: row.text || '', placeholder: '結果（可用 [[連結]] 與 {1d6}）' });
      t.addEventListener('input', () => { row.text = t.value; touch(e); changed({ sidebar: false }); });
      tbl.append(el('div', { class: 'row-item' }, el('span', { class: 'range' }, ranges[i] ? ranges[i][0] : ''), w, t,
        moveBtns(e.rows, i, () => { touch(e); changed({ sidebar: false }); renderEditor(); })));
    });
    const out = el('div', { class: 'roll-out doc' });
    wrap.append(tbl,
      el('div', { class: 'row-btns' },
        el('button', { class: 'add', onclick: () => { e.rows.push({ weight: 1, text: '' }); touch(e); changed({ sidebar: false }); renderEditor(); } }, '＋ 列'),
        el('button', { class: 'primary', onclick: () => {
          const r = C.rollTable(P(), e.id);
          const linker = editorLinker('gm');
          out.prepend(el('div', { class: 'roll' },
            el('div', { html: C.renderInline(r.text, { link: linker }) }),
            el('div', { class: 'muted small' }, r.steps.map((s) => `${s.table}：${s.roll}/${s.total}`).join(' → '))));
        } }, '🎲 擲一次'),
        el('button', { class: 'text', onclick: () => { out.innerHTML = ''; } }, '清除')),
      out);
    return wrap;
  }

  /* ---------- 地圖編輯器 ---------- */
  let mapTool = 'f';
  function renderMapEditor(e) {
    const wrap = el('div', { class: 'fld map-ed' }, el('label', {}, '▦ 格子地圖'));
    const save = (o) => { touch(e); changed(Object.assign({ sidebar: false }, o)); };

    // 大小
    const wIn = el('input', { type: 'number', min: 1, max: C.MAP_MAX, value: e.grid.w, title: '寬' });
    const hIn = el('input', { type: 'number', min: 1, max: C.MAP_MAX, value: e.grid.h, title: '高' });
    const resize = () => {
      const w = +wIn.value, h = +hIn.value;
      const lost = (e.pins || []).filter((p) => p.x >= w || p.y >= h).length;
      if (lost && !confirm(`縮小後會移除 ${lost} 個超出範圍的標記，確定？`)) { wIn.value = e.grid.w; hIn.value = e.grid.h; return; }
      C.resizeGrid(e, w, h); save(); renderEditor();
    };
    wIn.addEventListener('change', resize); hIn.addEventListener('change', resize);

    // 工具
    const tools = el('div', { class: 'map-tools' });
    const drawTools = () => {
      tools.innerHTML = '';
      for (const [ch, t] of Object.entries(C.TERRAIN)) {
        tools.append(el('button', { class: 'mini' + (mapTool === ch ? ' active' : ''), title: t.label, onclick: () => { mapTool = ch; drawTools(); } },
          el('span', { class: 'sw', style: `background:${t.color}` }), t.label));
      }
      tools.append(el('button', { class: 'mini' + (mapTool === 'pin' ? ' active' : ''), onclick: () => { mapTool = 'pin'; drawTools(); } }, '📍 標記'));
    };
    drawTools();
    wrap.append(el('div', { class: 'map-bar' }, tools, el('span', { class: 'sep' }),
      el('span', { class: 'muted small' }, '寬'), wIn, el('span', { class: 'muted small' }, '高'), hIn,
      el('button', { class: 'text danger push', onclick: () => { if (confirm('清空所有地形？（標記保留）')) { e.grid.cells = '.'.repeat(e.grid.w * e.grid.h); save(); renderEditor(); } } }, '清空地形')));

    // 畫布
    const canvas = el('div', { class: 'map-canvas' });
    let selPin = -1;
    const draw = () => { canvas.innerHTML = C.mapSvg(e, 'gm', idx, { cell: 24 }); const pe = canvas.querySelector(`[data-pin="${selPin}"] circle`); if (pe) pe.setAttribute('stroke', '#ffd54a'); };
    const cellAt = (ev) => {
      const r = canvas.querySelector('svg').getBoundingClientRect();
      return [Math.floor((ev.clientX - r.left) / r.width * e.grid.w), Math.floor((ev.clientY - r.top) / r.height * e.grid.h)];
    };
    let painting = false, dirty = false;
    canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      const [x, y] = cellAt(ev);
      if (mapTool === 'pin') {
        let i = e.pins.findIndex((p) => p.x === x && p.y === y);
        if (i < 0 && x >= 0 && y >= 0 && x < e.grid.w && y < e.grid.h) {
          e.pins.push({ x, y, target: '', label: '', vis: { mode: 'inherit' } });
          i = e.pins.length - 1; save();
        }
        selPin = i; drawPins(); draw();
        const row = pinList.children[i]; if (row) { row.scrollIntoView({ block: 'nearest' }); const inp = row.querySelector('input.v'); if (inp) inp.focus(); }
        return;
      }
      painting = true; canvas.setPointerCapture(ev.pointerId);
      if (C.setCell(e, x, y, mapTool)) { dirty = true; draw(); }
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!painting) return;
      const [x, y] = cellAt(ev);
      if (C.setCell(e, x, y, mapTool)) { dirty = true; draw(); }
    });
    const stop = () => { if (painting && dirty) save(); painting = false; dirty = false; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    wrap.append(canvas);

    // 標記清單
    const pinList = el('div', { class: 'rows' });
    const drawPins = () => {
      pinList.innerHTML = '';
      e.pins.forEach((p, i) => {
        p.vis = p.vis || { mode: 'inherit' };
        const lab = el('input', { class: 'v', value: p.label || '', placeholder: '說明（可用 [[連結]]）' });
        lab.addEventListener('input', () => { p.label = lab.value; save(); });
        attachAutocomplete(lab);
        pinList.append(el('div', { class: 'row-item' + (i === selPin ? ' sel' : ''), onfocusin: () => { if (selPin !== i) { selPin = i; draw(); } } },
          el('span', { class: 'range' }, `${i + 1}. ${C.coordLabel(p.x, p.y)}`),
          entityPicker(p.target, (v) => { p.target = v || null; save({ sidebar: true }); draw(); }, e.id), lab,
          visEditor(p.vis, () => save(), { inherit: true, compact: true }),
          moveBtns(e.pins, i, () => { selPin = -1; save(); renderEditor(); })));
      });
      if (!e.pins.length) pinList.append(el('div', { class: 'muted small' }, '尚無標記。選 📍 後點地圖上的格子。'));
    };
    drawPins(); draw();
    wrap.append(el('div', { class: 'hint' }, '拖曳刷地形；選 📍 標記後點格子放置，再點一次可選取。'),
      el('label', {}, '標記'), pinList, el('div', { class: 'hint' }, '每個標記可單獨設定可見性，玩家的劇本只會顯示他看得到的標記。'));
    return wrap;
  }

  /* ---------- 節點圖編輯器（Vue Flow 風格） ---------- */
  const flowView = {}; // 每張地圖的視窗 { x, y, k }，只存在記憶體
  function renderFlowEditor(e) {
    const wrap = el('div', { class: 'fld flow-ed' }, el('label', {}, '🔀 節點圖'));
    const save = (o) => { touch(e); changed(Object.assign({ sidebar: false }, o)); };
    const view = flowView[e.id] || (flowView[e.id] = { x: -40, y: -40, k: 1 });
    let sel = null, drag = null, pending = null, lastBg = null;

    const canvas = el('div', { class: 'flow-canvas', tabindex: 0 });
    const inspector = el('div', { class: 'flow-insp' });
    const size = () => { const r = canvas.getBoundingClientRect(); return [r.width || 600, r.height || 420]; };
    const vb = () => { const [w, h] = size(); return [view.x, view.y, w / view.k, h / view.k]; };
    const world = (ev) => {
      const r = canvas.getBoundingClientRect(), b = vb();
      return [b[0] + (ev.clientX - r.left) / view.k, b[1] + (ev.clientY - r.top) / view.k];
    };
    const node = (id) => e.nodes.find((n) => n.id === id);
    const draw = () => {
      canvas.innerHTML = C.mapSvg(e, 'gm', idx, { viewBox: vb(), editor: true, sel, pending });
      zoomLbl.textContent = Math.round(view.k * 100) + '%';
    };

    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      canvas.focus();
      const [wx, wy] = world(ev);
      const h = ev.target.closest('[data-handle]'), n = ev.target.closest('[data-node]'), g = ev.target.closest('[data-edge]');
      if (h) drag = { kind: 'link', from: h.dataset.handle };
      else if (n) { const nd = node(n.dataset.node); drag = { kind: 'node', n: nd, dx: wx - nd.x, dy: wy - nd.y, moved: false }; sel = nd.id; drawInsp(); }
      else if (g) { sel = g.dataset.edge; drag = null; drawInsp(); }
      else {
        // 自行判斷雙擊：每次點擊都會重繪 SVG，瀏覽器原生 dblclick 因目標元素被替換而不會觸發
        if (lastBg && ev.timeStamp - lastBg.t < 400 && Math.abs(ev.clientX - lastBg.x) < 6 && Math.abs(ev.clientY - lastBg.y) < 6) {
          lastBg = null; addNode(wx, wy); return;
        }
        lastBg = { t: ev.timeStamp, x: ev.clientX, y: ev.clientY };
        drag = { kind: 'pan', sx: ev.clientX, sy: ev.clientY, vx: view.x, vy: view.y };
        if (sel) { sel = null; drawInsp(); }
      }
      canvas.setPointerCapture(ev.pointerId);
      draw();
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const [wx, wy] = world(ev);
      if (drag.kind === 'pan') { view.x = drag.vx - (ev.clientX - drag.sx) / view.k; view.y = drag.vy - (ev.clientY - drag.sy) / view.k; }
      else if (drag.kind === 'node') { drag.n.x = Math.round((wx - drag.dx) / 10) * 10; drag.n.y = Math.round((wy - drag.dy) / 10) * 10; drag.moved = true; }
      else if (drag.kind === 'link') {
        const a = node(drag.from);
        pending = C.edgePath(a, { x: wx, y: wy - C.NODE_H / 2 }).d;
      }
      draw();
    });
    const end = (ev) => {
      if (!drag) return;
      if (drag.kind === 'node' && drag.moved) save();
      if (drag.kind === 'link') {
        const [wx, wy] = world(ev);
        const t = e.nodes.find((n) => wx >= n.x - 8 && wx <= n.x + C.NODE_W && wy >= n.y && wy <= n.y + C.NODE_H);
        if (t && t.id !== drag.from && !e.edges.some((g) => g.from === drag.from && g.to === t.id)) {
          const g = { id: C.uid(), from: drag.from, to: t.id, label: '', vis: { mode: 'inherit' } };
          e.edges.push(g); sel = g.id; save(); drawInsp();
        }
        pending = null;
      }
      drag = null; draw();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    const addNode = (wx, wy) => {
      const n = { id: C.uid(), x: Math.round((wx - C.NODE_W / 2) / 10) * 10, y: Math.round((wy - C.NODE_H / 2) / 10) * 10, label: '房間 ' + (e.nodes.length + 1), target: null, vis: { mode: 'inherit' } };
      e.nodes.push(n); sel = n.id; save(); draw(); drawInsp();
      const li = inspector.querySelector('input.v'); if (li) { li.focus(); li.select(); }
    };
    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const [wx, wy] = world(ev);
      const k = Math.max(0.25, Math.min(3, view.k * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)));
      const r = canvas.getBoundingClientRect();
      view.x = wx - (ev.clientX - r.left) / k; view.y = wy - (ev.clientY - r.top) / k; view.k = k;
      draw();
    }, { passive: false });
    const removeSel = () => {
      if (!sel) return;
      if (node(sel)) { e.nodes = e.nodes.filter((n) => n.id !== sel); e.edges = e.edges.filter((g) => g.from !== sel && g.to !== sel); }
      else e.edges = e.edges.filter((g) => g.id !== sel);
      sel = null; save(); draw(); drawInsp();
    };
    canvas.addEventListener('keydown', (ev) => { if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); removeSel(); } });

    const fit = () => {
      if (!e.nodes.length) { Object.assign(view, { x: -40, y: -40, k: 1 }); draw(); return; }
      const [w, h] = size();
      const xs = e.nodes.map((n) => n.x), ys = e.nodes.map((n) => n.y);
      const x0 = Math.min(...xs) - 40, y0 = Math.min(...ys) - 40, x1 = Math.max(...xs) + C.NODE_W + 40, y1 = Math.max(...ys) + C.NODE_H + 40;
      view.k = Math.max(0.25, Math.min(1.5, w / (x1 - x0), h / (y1 - y0)));
      view.x = (x0 + x1) / 2 - w / view.k / 2; view.y = (y0 + y1) / 2 - h / view.k / 2;
      draw();
    };
    const zoomBy = (f) => { const [w, h] = size(); const cx = view.x + w / view.k / 2, cy = view.y + h / view.k / 2; view.k = Math.max(0.25, Math.min(3, view.k * f)); view.x = cx - w / view.k / 2; view.y = cy - h / view.k / 2; draw(); };
    const zoomLbl = el('span', { class: 'muted small' });
    const controls = el('div', { class: 'map-bar' },
      el('button', { class: 'mini', title: '放大', onclick: () => zoomBy(1.2) }, '＋'),
      el('button', { class: 'mini', title: '縮小', onclick: () => zoomBy(1 / 1.2) }, '－'),
      el('button', { class: 'mini', title: '全部顯示', onclick: fit }, '⤢'), zoomLbl);

    // 選取項目的屬性
    function drawInsp() {
      inspector.innerHTML = '';
      const n = sel && node(sel), g = sel && !n && e.edges.find((x) => x.id === sel);
      if (!n && !g) { inspector.append(el('div', { class: 'muted small' }, `${e.nodes.length} 個節點、${e.edges.length} 條連線。點選節點或連線以編輯。`)); return; }
      const item = n || g;
      item.vis = item.vis || { mode: 'inherit' };
      const lab = el('input', { class: 'v', value: item.label || '', placeholder: n ? '名稱（空白則用連結實體的名稱，可用 [[連結]]）' : '通道說明（如：上鎖的門）' });
      lab.addEventListener('input', () => { item.label = lab.value; save(); draw(); });
      attachAutocomplete(lab);
      const title = n ? '節點' : `連線：${C.stripLinks((node(g.from) || {}).label || '')} → ${C.stripLinks((node(g.to) || {}).label || '')}`;
      inspector.append(el('div', { class: 'row-item' },
        el('span', { class: 'range' }, title),
        n ? entityPicker(n.target, (v) => { n.target = v || null; save({ sidebar: true }); draw(); }, e.id) : null,
        lab,
        visEditor(item.vis, () => { save(); }, { inherit: true, compact: true }),
        n && n.target ? el('button', { class: 'mini', title: '開啟連結的實體', onclick: () => select(n.target) }, '↗') : null,
        el('button', { class: 'mini danger', title: '刪除', onclick: removeSel }, '✕')));
    }

    wrap.append(controls, canvas,
      el('div', { class: 'hint' }, '雙擊空白處新增節點；拖曳節點移動；從右側把手拉線到另一個節點建立通道；拖曳空白處平移、滾輪縮放；Delete 刪除選取。'),
      el('label', {}, '選取項目'), inspector);
    drawInsp();
    requestAnimationFrame(() => { if (!flowView[e.id].fitted && e.nodes.length) { flowView[e.id].fitted = true; fit(); } else draw(); });
    return wrap;
  }

  function renderKnowledge(pc) {
    const wrap = el('div', { class: 'fld knowledge' }, el('label', {}, `📚 ${pc.name} 知道的事（與各實體的可見性雙向同步）`));
    const known = P().entities.filter((x) => x.id !== pc.id && C.knows(x, pc.id));
    const list = el('div', { class: 'who' });
    for (const x of known) {
      const pub = x.visibility.mode === 'public';
      list.append(el('span', { class: 'chip on' + (pub ? ' pub' : '') },
        el('a', { href: '#', onclick: (ev) => { ev.preventDefault(); select(x.id); } }, C.TYPES[x.type].icon + ' ' + x.name),
        pub ? el('span', { class: 'muted small', title: '公開資訊' }, ' 公') :
          el('button', { class: 'mini', title: '讓他不知道', onclick: () => { C.setKnows(x, pc.id, false); changed(); renderEditor(); } }, '✕')));
    }
    if (!known.length) list.append(el('span', { class: 'muted' }, '目前什麼都不知道'));
    const add = entityPicker('', (id) => {
      if (!id) return;
      C.setKnows(idx.byId.get(id), pc.id, true);
      changed(); renderEditor();
    }, pc.id);
    add.firstChild.textContent = '＋ 告訴他…';
    wrap.append(list, add);
    return wrap;
  }

  function duplicate(e) {
    const copy = JSON.parse(JSON.stringify(e));
    copy.id = C.uid();
    copy.name = uniqueName(e.name + ' 副本');
    copy.aliases = [];
    P().entities.push(copy);
    changed({ immediate: true });
    select(copy.id);
  }

  function remove(e) {
    const refs = C.backlinks(P(), e.id, idx);
    const msg = refs.length
      ? `「${e.name}」被 ${refs.length} 個實體引用：${refs.map((r) => idx.byId.get(r).name).join('、')}。\n刪除後文字中的連結會變成斷掉的連結（可在「檢查」頁看到）。確定刪除？`
      : `確定刪除「${e.name}」？`;
    if (!confirm(msg)) return;
    C.deleteEntity(P(), e.id);
    S.sel = null;
    if (S.viewer === e.id) S.viewer = 'gm';
    changed({ immediate: true });
    renderAll();
    toast('已刪除（可按「復原」還原）');
  }

  /* ================= 自動完成 [[ ================= */
  let acState = null;

  function attachAutocomplete(ta) {
    ta.addEventListener('input', () => showAc(ta));
    ta.addEventListener('keydown', (ev) => {
      if (!acState || acState.ta !== ta) return;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        acState.i = (acState.i + (ev.key === 'ArrowDown' ? 1 : -1) + acState.items.length) % acState.items.length;
        drawAc();
      } else if (ev.key === 'Enter' || ev.key === 'Tab') {
        if (acState.items.length) { ev.preventDefault(); pickAc(acState.items[acState.i]); }
      } else if (ev.key === 'Escape') { hideAc(); }
    });
    ta.addEventListener('blur', () => setTimeout(hideAc, 150));
  }

  function showAc(ta) {
    const pos = ta.selectionStart;
    const before = ta.value.slice(0, pos);
    const open = before.lastIndexOf('[[');
    if (open < 0 || before.slice(open).includes(']]') || before.slice(open).includes('\n')) { hideAc(); return; }
    const q = before.slice(open + 2).toLowerCase();
    if (q.includes('|')) { hideAc(); return; }
    const items = [];
    for (const e of P().entities) {
      const names = [e.name, ...(e.aliases || [])];
      const hit = names.find((n) => n.toLowerCase().includes(q));
      if (hit != null) items.push({ e, score: e.name.toLowerCase().startsWith(q) ? 0 : 1 });
    }
    items.sort((a, b) => a.score - b.score || a.e.name.localeCompare(b.e.name, 'zh-Hant'));
    const list = items.slice(0, 12).map((x) => x.e);
    const exact = list.some((e) => e.name.toLowerCase() === q);
    const opts = list.map((e) => ({ e }));
    if (q && !exact) opts.push({ create: before.slice(open + 2) });
    if (!opts.length) { hideAc(); return; }
    acState = { ta, start: open, end: pos, items: opts, i: 0 };
    drawAc();
    const c = caretCoords(ta, pos);
    const box = $('#ac');
    box.style.left = Math.min(window.innerWidth - 260, c.left) + 'px';
    box.style.top = c.top + 'px';
  }

  function drawAc() {
    const box = $('#ac');
    box.innerHTML = '';
    acState.items.forEach((it, i) => {
      box.append(el('div', {
        class: 'ac-it' + (i === acState.i ? ' on' : ''),
        onmousedown: (ev) => { ev.preventDefault(); pickAc(it); },
      }, it.create ? `＋ 建立「${it.create}」…` : `${C.TYPES[it.e.type].icon} ${it.e.name}`,
      it.e && it.e.summary ? el('span', { class: 'muted small' }, ' ' + it.e.summary.slice(0, 30)) : null));
    });
    box.classList.remove('hidden');
    box.classList.add('show');
  }

  function hideAc() { acState = null; const b = $('#ac'); b.classList.add('hidden'); b.classList.remove('show'); }

  function pickAc(it) {
    const { ta, start, end } = acState;
    const name = it.create ? it.create.trim() : it.e.name;
    const v = ta.value;
    const after = v.slice(end).startsWith(']]') ? v.slice(end + 2) : v.slice(end);
    ta.value = v.slice(0, start) + '[[' + name + ']]' + after;
    ta.selectionStart = ta.selectionEnd = start + name.length + 4;
    hideAc();
    ta.dispatchEvent(new Event('input'));
    hideAc();
    if (it.create) {
      const keepSel = S.sel;
      modal('建立「' + name + '」', (box, close) => {
        box.append(el('p', {}, '連結已插入。要現在建立這個實體嗎？'));
        const grid = el('div', { class: 'type-grid' });
        for (const t of C.TYPE_ORDER) grid.append(el('button', { class: 'tonal', onclick: () => {
          close();
          P().entities.push(C.newEntity(t, name));
          changed({ immediate: true });
          select(keepSel);
          toast(`已建立 ${C.TYPES[t].label}「${name}」`);
        } }, C.TYPES[t].icon + ' ' + C.TYPES[t].label));
        box.append(grid, el('div', { class: 'modal-actions' }, el('button', { class: 'text', onclick: close }, '稍後再說')));
      });
    }
  }

  function caretCoords(ta, pos) {
    const r = ta.getBoundingClientRect();
    const cs = getComputedStyle(ta);
    const m = el('div');
    for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'boxSizing', 'whiteSpace', 'wordWrap', 'tabSize'])
      m.style[p] = cs[p];
    Object.assign(m.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', wordWrap: 'break-word', width: r.width + 'px', top: '0', left: '0' });
    m.textContent = ta.value.slice(0, pos);
    const span = el('span', {}, '​');
    m.append(span);
    document.body.append(m);
    const top = r.top + span.offsetTop - ta.scrollTop + parseFloat(cs.lineHeight || 20) + 4;
    const left = r.left + span.offsetLeft;
    m.remove();
    return { top: Math.min(top, r.bottom), left };
  }

  /* ================= 預覽 ================= */
  let pvTimer = null;
  function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(renderPreview, 200); }

  function renderViewerSelect(sel, value) {
    sel.innerHTML = '';
    sel.append(el('option', { value: 'gm' }, '🎲 GM（全部）'));
    for (const pc of PCs()) sel.append(el('option', { value: pc.id }, '👤 ' + pc.name + (pc.player ? '（' + pc.player + '）' : '')));
    sel.value = idx.byId.has(value) ? value : 'gm';
    return sel.value;
  }

  function renderPreview() {
    if (S.tab !== 'edit') return;
    $$('#pv-tabs button').forEach((b) => { const on = b.dataset.pv === S.pvTab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    $('#pv-preview').hidden = S.pvTab !== 'preview';
    $('#pv-links').hidden = S.pvTab !== 'links';
    S.viewer = renderViewerSelect($('#viewer'), S.viewer);
    const body = $('#preview-body');
    const meta = $('#preview-meta');
    const e = cur();
    meta.innerHTML = '';
    if (!e) { body.innerHTML = ''; $('#pv-badge').textContent = ''; return; }
    const v = S.viewer;
    if (!C.entityVisible(e, v) && !C.partialText(e, v, idx)) {
      body.innerHTML = `<div class="hidden-note">🙈 <b>${esc(idx.byId.get(v).name)}</b> 看不到「${esc(e.name)}」。<br><span class="muted">可在可見性中加入此角色，或在內文用 <code>:::only [[${esc(idx.byId.get(v).name)}]]</code> 區塊單獨透露部分內容。</span></div>`;
    } else {
      const md = C.entityToMarkdown(P(), e, v, idx, { level: 2 });
      body.innerHTML = C.renderMarkdown(md, { link: editorLinker(v) });
      if (e.type === 'map' && C.entityVisible(e, v)) {
        const h = body.querySelector('h2');
        const m = el('div', { class: 'map-wrap', html: C.mapSvg(e, v, idx, { cell: 16, link: (t) => (v === 'gm' || C.entityVisible(t, v) || C.partialText(t, v, idx) ? { href: '#' } : null) }) });
        h ? h.after(m) : body.prepend(m);
      }
    }

    // 誰看得到
    const pcs = PCs();
    if (pcs.length) {
      meta.append(el('h4', {}, '出現在誰的劇本'), el('div', { class: 'who' }, pcs.map((pc) => {
        const full = C.entityVisible(e, pc.id);
        const partial = !full && hasOnlyFor(e, pc);
        return el('span', {
          class: 'chip' + (full ? ' on' : partial ? ' part' : ''),
          title: full ? '完整可見' : partial ? '只看得到點名他的 :::only 區塊' : '看不到',
          onclick: () => { S.viewer = pc.id; persistUi(); renderPreview(); },
        }, (full ? '✔ ' : partial ? '◐ ' : '✕ ') + pc.name);
      })));
    }
    // 反向連結
    const bl = C.backlinks(P(), e.id, idx);
    meta.append(el('h4', {}, `被引用（${bl.length}）`));
    meta.append(el('div', { class: 'bl' }, bl.length ? bl.map((id) => {
      const x = idx.byId.get(id);
      return el('div', {}, el('a', { class: 'wl', href: '#', 'data-id': id }, C.TYPES[x.type].icon + ' ' + x.name));
    }) : el('span', { class: 'muted' }, '無')));
    // 此實體的問題
    const issues = C.check(P()).filter((i) => i.id === e.id && i.level !== 'info');
    const pvb = $('#pv-badge');
    pvb.textContent = issues.length || '';
    pvb.className = 'badge' + (issues.some((i) => i.level === 'error') ? ' err' : issues.length ? ' warn' : '');
    if (issues.length) meta.append(el('h4', {}, '⚠ 問題'), el('ul', { class: 'issues' }, issues.map((i) => el('li', { class: i.level }, i.msg))));
  }

  const hasOnlyFor = (e, pc) => !!C.partialText(e, pc.id, idx);

  /* ================= 個人劇本 ================= */
  function renderHandouts() {
    const pcs = PCs();
    const list = $('#handout-list');
    list.innerHTML = '';
    list.append(el('h3', {}, '玩家角色'));
    if (!pcs.length) {
      list.append(el('p', { class: 'muted' }, '還沒有 PC。把角色的「身分」設為 PC 就會出現在這裡。'));
      $('#handout-doc').innerHTML = '';
      return;
    }
    if (!pcs.find((p) => p.id === S.handoutPc)) S.handoutPc = pcs[0].id;
    for (const pc of pcs) {
      const n = P().entities.filter((x) => x.id !== pc.id && (C.entityVisible(x, pc.id) || C.partialText(x, pc.id, idx))).length;
      list.append(el('div', { class: 'item' + (pc.id === S.handoutPc ? ' sel' : ''), onclick: () => { S.handoutPc = pc.id; persistUi(); renderHandouts(); } },
        el('span', { class: 'nm' }, '👤 ' + pc.name), el('span', { class: 'muted small' }, (pc.player || '未指定玩家') + ` · ${n} 項情報`)));
    }
    list.append(el('p', { class: 'muted small' }, '劇本是即時從資料產生的：修改任何實體都會立刻反映在這裡，不需要手動同步。'));
    const doc = $('#handout-doc');
    doc.innerHTML = C.handoutHtml(P(), S.handoutPc);
    doc.querySelectorAll('a.wl').forEach((a) => a.addEventListener('click', (ev) => {
      ev.preventDefault();
      const t = doc.querySelector('#e-' + a.dataset.id);
      if (t) t.scrollIntoView({ behavior: 'smooth' });
    }));
  }

  function handoutFileName(pc) { return safeName(`${P().meta.title}_${pc.name}${pc.player ? '_' + pc.player : ''}`); }

  function printHtml(html) {
    const area = $('#print-area');
    area.innerHTML = html;
    document.body.classList.add('printing');
    setTimeout(() => {
      window.print();
      document.body.classList.remove('printing');
      area.innerHTML = '';
    }, 50);
  }

  /* ================= 知識矩陣 ================= */
  function renderMatrix() {
    const box = $('#view-matrix');
    box.innerHTML = '';
    const pcs = PCs();
    box.append(el('h2', {}, '🧩 知識矩陣'),
      el('p', { class: 'muted' }, '一眼看出每位 PC 知道哪些情報。點格子即可切換——直接修改實體的可見性，所有地方同步更新。◐ 表示只透過內文 :::only 區塊知道部分內容。'));
    if (!pcs.length) { box.append(el('p', {}, '尚無 PC。')); return; }
    const filterIn = el('input', { type: 'search', placeholder: '篩選…', value: S.mxFilter || '', class: 'short' });
    filterIn.addEventListener('input', () => { S.mxFilter = filterIn.value; drawTable(); });
    box.append(filterIn);
    const tableBox = el('div', { class: 'mx-wrap' });
    box.append(tableBox);
    function drawTable() {
      tableBox.innerHTML = '';
      const t = el('table', { class: 'mx' });
      t.append(el('tr', {}, el('th', {}, '實體'), el('th', { class: 'c' }, '📢 公開'), pcs.map((pc) => el('th', { class: 'c' }, pc.name))));
      for (const type of C.TYPE_ORDER) {
        const ents = P().entities.filter((e) => e.type === type && matches(e, S.mxFilter || ''));
        if (!ents.length) continue;
        t.append(el('tr', { class: 'grp' }, el('td', { colspan: pcs.length + 2 }, C.TYPES[type].icon + ' ' + C.TYPES[type].plural)));
        for (const e of ents) {
          const pub = e.visibility.mode === 'public';
          const tr = el('tr', {},
            el('td', {}, el('a', { href: '#', onclick: (ev) => { ev.preventDefault(); select(e.id); } }, e.name)),
            el('td', { class: 'c cell' + (pub ? ' on' : ''), title: '切換公開', onclick: () => {
              if (pub) e.visibility.mode = (e.visibility.who || []).length ? 'some' : 'gm';
              else e.visibility.mode = 'public';
              touch(e); changed(); drawTable();
            } }, pub ? '●' : ''));
          for (const pc of pcs) {
            const self = e.id === pc.id;
            const k = self || C.knows(e, pc.id);
            const part = !k && hasOnlyFor(e, pc);
            tr.append(el('td', {
              class: 'c cell' + (k ? ' on' : '') + (part ? ' part' : '') + (self ? ' self' : ''),
              title: self ? '本人' : k ? `${pc.name} 知道（點擊取消）` : `${pc.name} 不知道（點擊讓他知道）`,
              onclick: () => {
                if (self) return;
                C.setKnows(e, pc.id, !k, pcs.map((x) => x.id));
                touch(e); changed(); drawTable();
              },
            }, self ? '★' : k ? (pub ? '○' : '●') : part ? '◐' : ''));
          }
          t.append(tr);
        }
      }
      tableBox.append(t);
    }
    drawTable();
  }

  /* ================= 關係圖 ================= */
  let graphAnim = null;
  function renderGraph() {
    const box = $('#view-graph');
    box.innerHTML = '';
    cancelAnimationFrame(graphAnim);
    const viewerSel = el('select', { onchange: () => { S.graphViewer = viewerSel.value; persistUi(); renderGraph(); } });
    S.graphViewer = renderViewerSelect(viewerSel, S.graphViewer);
    const hidden = S.graphHidden || (S.graphHidden = {});
    const legend = el('div', { class: 'legend' }, C.TYPE_ORDER.map((t) => el('label', { class: 'chip t-' + t + (hidden[t] ? '' : ' on') },
      el('input', { type: 'checkbox', checked: !hidden[t], onchange: (ev) => { hidden[t] = !ev.target.checked; renderGraph(); } }), C.TYPES[t].icon + ' ' + C.TYPES[t].label)));
    box.append(el('div', { class: 'graph-bar' }, el('label', {}, '視角 ', viewerSel), legend, el('span', { class: 'muted small' }, '拖曳節點、點擊開啟。')));

    const v = S.graphViewer;
    const ents = P().entities.filter((e) => !hidden[e.type] && (C.entityVisible(e, v) || C.partialText(e, v, idx)));
    const ids = new Set(ents.map((e) => e.id));
    const out = C.outgoing(P(), idx);
    const edges = [];
    const relLabel = new Map();
    for (const e of ents) for (const r of e.relations || []) if (ids.has(r.target) && C.partVisible(r, e, v)) relLabel.set(e.id + '>' + r.target, r.label || '');
    for (const e of ents) for (const t of out.get(e.id) || []) {
      if (!ids.has(t)) continue;
      if (v !== 'gm') {
        // 只算該視角看得到的文字中的連結 / 關係
        const visibleText = C.entityToMarkdown(P(), e, v, idx);
        const inText = C.parseLinks(visibleText).some((l) => { const x = C.resolve(idx, l.name); return x && x.id === t; });
        if (!inText && !relLabel.has(e.id + '>' + t)) continue;
      }
      edges.push({ s: e.id, t, label: relLabel.get(e.id + '>' + t) || '' });
    }

    const W = box.clientWidth || 1000, H = Math.max(400, (box.clientHeight || 700) - 50);
    const pos = S.graphPos || (S.graphPos = {});
    const nodes = ents.map((e, i) => {
      const p = pos[e.id] || { x: W / 2 + Math.cos(i * 2.4) * (50 + i * 6), y: H / 2 + Math.sin(i * 2.4) * (50 + i * 6) };
      return { e, x: p.x, y: p.y, vx: 0, vy: 0, deg: 0 };
    });
    const nmap = new Map(nodes.map((n) => [n.e.id, n]));
    for (const ed of edges) { nmap.get(ed.s).deg++; nmap.get(ed.t).deg++; }

    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'graph');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.height = H + 'px';
    const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
    const defs = mk('defs', {});
    const marker = mk('marker', { id: 'arr', viewBox: '0 0 10 10', refX: 22, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' });
    marker.append(mk('path', { d: 'M0,0 L10,5 L0,10 z', style: 'fill: var(--edge-rel)' }));
    defs.append(marker); svg.append(defs);
    const gE = mk('g', {}), gN = mk('g', {});
    svg.append(gE, gN);
    const eEls = edges.map((ed) => {
      const line = mk('line', { class: 'edge' + (ed.label ? ' rel' : ''), 'marker-end': 'url(#arr)' });
      const txt = mk('text', { class: 'elabel' }); txt.textContent = ed.label;
      gE.append(line, txt);
      return { ed, line, txt };
    });
    let drag = null, moved = false;
    const nEls = nodes.map((n) => {
      const g = mk('g', { class: 'node t-' + n.e.type + (n.e.id === S.sel ? ' sel' : '') });
      const r = 10 + Math.min(12, n.deg * 1.5);
      g.append(mk('circle', { r }));
      const t = mk('text', { y: r + 14 }); t.textContent = C.TYPES[n.e.type].icon + ' ' + n.e.name;
      g.append(t);
      const title = mk('title', {}); title.textContent = n.e.summary || n.e.name; g.append(title);
      g.addEventListener('pointerdown', (ev) => { drag = n; moved = false; g.setPointerCapture(ev.pointerId); alpha = Math.max(alpha, 0.3); tick(); });
      g.addEventListener('click', () => { if (!moved) select(n.e.id); });
      gN.append(g);
      return { n, g };
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      drag.x = p.x; drag.y = p.y; drag.vx = drag.vy = 0; moved = true;
      alpha = Math.max(alpha, 0.2);
    });
    svg.addEventListener('pointerup', () => { drag = null; });
    box.append(svg);
    if (!nodes.length) box.append(el('p', { class: 'muted pad' }, '此視角沒有可顯示的實體。'));

    let alpha = Object.keys(pos).length ? 0.3 : 1;
    function step() {
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y; let d2 = dx * dx + dy * dy + 0.01;
          const f = 7000 / d2; const d = Math.sqrt(d2);
          dx /= d; dy /= d;
          a.vx -= dx * f; a.vy -= dy * f; b.vx += dx * f; b.vy += dy * f;
        }
      }
      for (const ed of edges) {
        const a = nmap.get(ed.s), b = nmap.get(ed.t);
        const dx = b.x - a.x, dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - 150) * 0.015;
        a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
      }
      for (const n of nodes) {
        n.vx += (W / 2 - n.x) * 0.0015; n.vy += (H / 2 - n.y) * 0.0025;
        if (n === drag) continue;
        n.x += Math.max(-20, Math.min(20, n.vx * alpha)); n.y += Math.max(-20, Math.min(20, n.vy * alpha));
        n.vx *= 0.6; n.vy *= 0.6;
        n.x = Math.max(30, Math.min(W - 30, n.x)); n.y = Math.max(30, Math.min(H - 30, n.y));
      }
    }
    function draw() {
      for (const { ed, line, txt } of eEls) {
        const a = nmap.get(ed.s), b = nmap.get(ed.t);
        line.setAttribute('x1', a.x); line.setAttribute('y1', a.y); line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
        txt.setAttribute('x', (a.x + b.x) / 2); txt.setAttribute('y', (a.y + b.y) / 2 - 3);
      }
      for (const { n, g } of nEls) { g.setAttribute('transform', `translate(${n.x},${n.y})`); pos[n.e.id] = { x: n.x, y: n.y }; }
    }
    function tick() {
      cancelAnimationFrame(graphAnim);
      step(); draw();
      alpha *= 0.985;
      if (alpha > 0.02 || drag) graphAnim = requestAnimationFrame(tick);
    }
    for (let i = 0; i < (Object.keys(pos).length ? 0 : 150); i++) { step(); alpha *= 0.99; }
    draw(); tick();
  }

  /* ================= 檢查 ================= */
  function renderCheck() {
    const box = $('#view-check');
    box.innerHTML = '';
    const issues = C.check(P());
    box.append(el('h2', {}, '🩺 一致性檢查'),
      el('p', { class: 'muted' }, '自動找出斷掉的連結、重名、區塊錯誤、可見性設定問題等。點擊項目可跳到該實體。'));
    if (!issues.length) { box.append(el('p', { class: 'ok' }, '✔ 沒有發現問題')); return; }
    const label = { error: '❌ 錯誤', warn: '⚠ 警告', info: 'ℹ 提示' };
    for (const lv of ['error', 'warn', 'info']) {
      const list = issues.filter((i) => i.level === lv);
      if (!list.length) continue;
      box.append(el('h3', {}, `${label[lv]}（${list.length}）`));
      box.append(el('ul', { class: 'issues' }, list.map((i) => el('li', { class: lv },
        i.id ? el('a', { href: '#', onclick: (ev) => { ev.preventDefault(); select(i.id); } }, i.name) : null,
        i.id ? '：' : '', i.msg))));
    }
  }

  /* ================= 專案 ================= */
  function renderProject() {
    const box = $('#view-project');
    box.innerHTML = '';
    const m = P().meta;
    const inp = (k, label, ta) => {
      const n = ta ? el('textarea', { rows: 5 }) : el('input', {});
      n.value = m[k] || '';
      n.addEventListener('input', () => {
        m[k] = n.value; changed({ sidebar: false });
        if (k === 'title') { $('#proj-title').textContent = m.title; document.title = m.title + ' — TRPG 劇本編輯器'; }
      });
      return field(label, n);
    };
    const counts = C.TYPE_ORDER.map((t) => `${C.TYPES[t].icon} ${P().entities.filter((e) => e.type === t).length}`).join('　');
    box.append(el('h2', {}, '⚙️ 專案設定'),
      el('div', { class: 'proj-form' },
        inp('title', '劇本名稱'), inp('author', '作者'), inp('system', '規則系統'), inp('players', '人數 / 時長'), inp('synopsis', '簡介', true)),
      el('p', { class: 'muted' }, counts),
      el('h3', {}, '檔案'),
      el('p', { class: 'muted small' }, '資料自動存在瀏覽器（localStorage）。換電腦或分享給共同作者時請用匯出 / 匯入 JSON；JSON 也很適合放進 git 做版本控制。'),
      el('div', { class: 'row-btns' },
        el('button', { class: 'primary', onclick: exportJson }, '⬇ 匯出 JSON'),
        el('button', { class: 'tonal', onclick: () => $('#import-file').click() }, '⬆ 匯入 JSON'),
        el('button', { onclick: exportGmBook }, '⬇ 匯出 GM 完整手冊（HTML）')),
      el('p', { class: 'muted small' }, '以下會取代目前的劇本（可按復原返回）：'),
      el('div', { class: 'row-btns' },
        el('button', { class: 'text', onclick: () => { if (confirm('建立新的空白劇本？目前的劇本請先匯出備份。')) setProject(C.newProject(), '已建立新劇本（可按復原返回）'); } }, '＋ 新劇本'),
        el('button', { class: 'text', onclick: () => { if (confirm('載入範例劇本「沉沒之塔」？目前的劇本會被取代（可按復原返回）。')) setProject(window.Sample.build(C), '已載入範例'); } }, '📘 載入範例')),
      renderAppearance(),
      el('h3', {}, '語法速查'),
      el('div', { class: 'doc cheat', html: C.renderMarkdown(CHEAT, { link: (n, d) => `<a class="wl">${esc(d)}</a>` }) }));
  }

  function renderAppearance() {
    const wrap = el('div', { class: 'appearance' }, el('h3', {}, '外觀'));
    const seg = el('div', { class: 'segmented', role: 'group' },
      ['dark', 'light'].map((m) => el('button', { class: (isDark() ? 'dark' : 'light') === m ? 'active' : '', onclick: () => { setTheme(m); renderProject(); } },
        m === 'dark' ? '🌙 深色' : '☀️ 淺色')));
    const seed = currentSeed();
    const picker = el('input', { type: 'color', value: seed, title: '自訂種子色' });
    picker.addEventListener('input', () => setSeed(picker.value));
    picker.addEventListener('change', () => renderProject());
    const sw = el('div', { class: 'swatches' }, SEED_PRESETS.map(([name, hex]) =>
      el('button', { class: 'swatch' + (hex === seed.toLowerCase() ? ' on' : ''), title: name, 'aria-label': name, style: `--sw:${hex}`, onclick: () => { setSeed(hex); renderProject(); } })),
      el('label', { class: 'swatch custom', title: '自訂顏色' }, picker));
    wrap.append(field('模式', seg),
      field('主題色', sw, '選一個顏色，整個介面的配色（按鈕、背景層次、外框、捲軸）會依 Material Design 3 自動推導。可見性與實體類型的語意色不受影響。'),
      el('button', { class: 'text', disabled: seed.toLowerCase() === DEFAULT_SEED, onclick: () => { setSeed(DEFAULT_SEED); renderProject(); } }, '恢復預設配色'));
    return wrap;
  }

  const CHEAT = [
    '| 寫法 | 效果 |',
    '|---|---|',
    '| `[[名稱]]` | 連結到實體（也可用別名）；改名時全專案自動更新 |',
    '| `[[名稱|顯示文字]]` | 連結但顯示不同文字 |',
    '| `:::gm` … `:::` | 只有 GM 看得到 |',
    '| `:::only [[A]], [[B]]` … `:::` | 只有 A、B 的劇本會包含這段 |',
    '| `:::not [[A]]` … `:::` | 除了 A 以外的人看得到（適合隱瞞內鬼） |',
    '| `:::public` … `:::` | 所有看得到此實體的人都看得到 |',
    '| `{2d6+1}` | 骰子；在隨機表中會自動擲出 |',
    '| `# 標題`、`- 清單`、`**粗體**`、`> 引言`、表格 | Markdown |',
  ].join('\n');

  function exportJson() {
    save();
    download(safeName(P().meta.title) + '.json', JSON.stringify(P(), null, 2), 'application/json');
  }

  function exportGmBook() {
    const parts = [`<h1>${esc(P().meta.title)}</h1>`, `<p>${esc(P().meta.synopsis || '')}</p>`];
    const linker = (name, display) => { const t = C.resolve(idx, name); return t ? `<a href="#e-${t.id}">${esc(display)}</a>` : `<span style="color:red">${esc(display)}</span>`; };
    for (const t of C.TYPE_ORDER) {
      const list = P().entities.filter((e) => e.type === t);
      if (!list.length) continue;
      parts.push(`<h2>${C.TYPES[t].icon} ${C.TYPES[t].plural}</h2>`);
      for (const e of list) {
        let h = C.renderMarkdown(C.entityToMarkdown(P(), e, 'gm', idx, { level: 3 }), { link: linker });
        h = h.replace('<h3>', `<h3 id="e-${e.id}">`);
        parts.push(h + `<p style="color:#888;font-size:.85em">可見性：${esc(visText(e.visibility))}</p>`);
      }
    }
    download(safeName(P().meta.title) + '_GM手冊.html', standaloneHtml(P().meta.title + '（GM）', parts.join('\n')), 'text/html;charset=utf-8');
  }

  /* ================= 啟動 ================= */
  function bind() {
    $$('#tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    $('#btn-undo').addEventListener('click', undo);
    $('#btn-theme').addEventListener('click', () => { setTheme(isDark() ? 'light' : 'dark'); if (S.tab === 'project') renderProject(); });
    drawThemeBtn();
    $('#btn-export').addEventListener('click', exportJson);
    $('#btn-import').addEventListener('click', () => $('#import-file').click());
    $('#btn-new').addEventListener('click', (ev) => typeMenu(ev.currentTarget, (t) => create(t)));
    $$('#pv-tabs button').forEach((b) => b.addEventListener('click', () => { S.pvTab = b.dataset.pv; persistUi(); renderPreview(); }));
    $('#search').addEventListener('input', (ev) => { S.filter = ev.target.value; renderSidebar(); });
    $('#viewer').addEventListener('change', (ev) => { S.viewer = ev.target.value; persistUi(); renderPreview(); });
    $('#preview').addEventListener('click', onDocClick);
    $('#import-file').addEventListener('change', async (ev) => {
      const f = ev.target.files[0];
      ev.target.value = '';
      if (!f) return;
      try {
        const p = JSON.parse(await f.text());
        setProject(p, `已匯入「${p.meta && p.meta.title || f.name}」（可按復原返回）`);
      } catch (err) { alert('匯入失敗：' + err.message); }
    });

    $('#ho-md').addEventListener('click', () => {
      const pc = idx.byId.get(S.handoutPc); if (!pc) return;
      download(handoutFileName(pc) + '.md', C.stripLinks(C.handoutMarkdown(P(), pc.id)), 'text/markdown;charset=utf-8');
    });
    $('#ho-html').addEventListener('click', () => {
      const pc = idx.byId.get(S.handoutPc); if (!pc) return;
      download(handoutFileName(pc) + '.html', standaloneHtml(`${P().meta.title} — ${pc.name}`, C.handoutHtml(P(), pc.id)), 'text/html;charset=utf-8');
    });
    $('#ho-print').addEventListener('click', () => { if (S.handoutPc) printHtml(C.handoutHtml(P(), S.handoutPc)); });
    $('#ho-all').addEventListener('click', () => printHtml(PCs().map((pc) => `<div class="page">${C.handoutHtml(P(), pc.id)}</div>`).join('')));
    $('#ho-zip').addEventListener('click', () => {
      const files = PCs().map((pc) => ({ name: handoutFileName(pc) + '.md', data: C.stripLinks(C.handoutMarkdown(P(), pc.id)) }));
      if (!files.length) return;
      download(safeName(P().meta.title) + '_個人劇本.zip', makeZip(files));
    });

    document.addEventListener('keydown', (ev) => {
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && ev.key.toLowerCase() === 'k') { ev.preventDefault(); setTab('edit'); $('#search').focus(); $('#search').select(); }
      if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); save(); toast('已儲存到瀏覽器'); }
      if ((mod && ev.shiftKey && ev.key.toLowerCase() === 'z') || (ev.altKey && ev.key.toLowerCase() === 'z')) { ev.preventDefault(); undo(); }
    });
    window.addEventListener('beforeunload', save);
    window.addEventListener('storage', (ev) => {
      // 另一個分頁修改了專案 → 同步
      if (ev.key === KEY && ev.newValue && ev.newValue !== lastJson) {
        S.project = C.normalizeProject(JSON.parse(ev.newValue));
        lastJson = ev.newValue;
        reindex();
        renderAll();
        toast('已從其他分頁同步最新內容');
      }
    });
    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S.tab === 'graph') renderGraph(); }, 200); });
  }

  load();
  bind();
  renderAll();
  window.__app = { S, C, P, select, create }; // 除錯用
})();
