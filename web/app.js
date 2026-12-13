// 網頁編輯器。表單全部由 schema 產生；寫入一律送 op 給 server（與 CLI 同一條路），
// server 寫檔後經 SSE 推回，所以 agent 用 CLI 改的東西會即時出現在這裡。
import { ROOT, GRADES } from '/src/schema.js';
import { apply, validate, refsTo, get, idsOf, shortestPath, resolveNumber, tagOf } from '/src/model.js';
import { buildPrompt, loreHit, expandRefs } from '/src/prompt.js';
import { ICONS } from '/web/icons.js';

// ---------- DOM 小工具 ----------
const $ = s => document.querySelector(s);
const svg = n => { const t = document.createElement('template'); t.innerHTML = `<svg class="i" viewBox="0 -960 960 960" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`; return t.content.firstChild; };
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const iconBtn = (name, title, onclick, cls = '') => h('button', { class: `icon-btn st ${cls}`, title, 'aria-label': title, onclick }, svg(name));
let snackT;
function snack(msg) { const s = $('#snack'); s.textContent = msg; s.classList.add('show'); clearTimeout(snackT); snackT = setTimeout(() => s.classList.remove('show'), 4000); }

function dialog(title, body, actions) {
  const d = $('#dlg');
  d.replaceChildren(h('h2', {}, title), body ?? '', h('div', { class: 'actions' },
    actions.map(a => h('button', { class: `btn st ${a.cls ?? 'text'}`, onclick: () => d.close(a.value) }, a.label))));
  d.returnValue = '';
  d.showModal();
  return new Promise(r => { d.onclose = () => r(d.returnValue || null); });
}
async function askText(title, label, init = '') {
  const inp = h('input', { value: init, onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) $('#dlg').close('ok'); } });
  const p = dialog(title, h('label', { class: 'tf' }, h('span', { class: 'lab' }, label), inp), [{ label: '取消', value: '' }, { label: '確定', value: 'ok', cls: 'filled' }]);
  inp.focus(); inp.select();
  return (await p) === 'ok' ? inp.value.trim() : null;
}

// ---------- 狀態 ----------
const VIEWS = [
  ...Object.entries(ROOT.fields).filter(([, n]) => !n.group).map(([key, n]) => ({ key, label: n.label, icon: n.icon })),
  { key: 'settings', label: '設定', icon: 'tune' },
];
const S = { doc: null, rev: null, view: 'chars', sel: null, edge: null, trip: { from: null, to: null }, q: '', tab: 'card', ctx: '', scene: '', stale: false, errors: [], serverErrors: [] };
const pending = new Map(); // path → { timer, value }：尚未送出的輸入

// ---------- 與 server 溝通 ----------
async function send(op) {
  const r = await fetch('/api/op', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
  const j = await r.json();
  if (!r.ok) {
    S.serverErrors = j.errors ?? [];
    snack([j.error, ...(j.errors ?? []).slice(0, 4).map(e => `${e.path}：${e.msg}`)].join('\n'));
    await reload();
    return null;
  }
  S.serverErrors = [];
  S.rev = j.rev;
  return j;
}
async function reload() {
  const j = await (await fetch('/api/doc')).json();
  S.doc = j.doc; S.rev = j.rev;
  $('#file').textContent = j.file;
  for (const [path, p] of pending) try { apply(S.doc, { op: 'set', path, value: p.value }); } catch {}
}
// 欄位輸入：先改本地、延遲送出；change / blur 時立即送出
function save(path, value, delay = 400) {
  try { apply(S.doc, { op: 'set', path, value }); } catch {}
  const p = pending.get(path);
  if (p) clearTimeout(p.timer);
  const go = () => { pending.delete(path); send({ op: 'set', path, value }); };
  if (delay === 0) go(); else pending.set(path, { value, timer: setTimeout(go, delay) });
  renderList(); renderRail(); sideRefresh?.();
}
// 結構性 op（add / rm / mv）：等 server 回應再重新載入
async function structural(op) {
  const r = await send(op);
  if (r) await reload();
  return r;
}

// ---------- 路由 ----------
// 同一個 hash 不會觸發 hashchange（例如刪掉目標下的一條邊後回到目標），直接重畫
function nav(view, sel = null) {
  const to = sel ? `${view}/${sel}` : view;
  if (decodeURIComponent(location.hash.slice(1)) === to) render(true); else location.hash = to;
}
function readHash() {
  const [v, ...rest] = decodeURIComponent(location.hash.slice(1)).split('/');
  S.view = VIEWS.some(x => x.key === v) ? v : 'chars';
  S.sel = rest[0] || null;
  S.edge = rest[1] || null; // 關係 / 地圖頁：#rels/<目標>/<邊>
}
window.addEventListener('hashchange', () => {
  readHash(); S.tab = 'card'; render(true);
  if (S.edge) $(`#detail [data-edge="${CSS.escape(S.edge)}"]`)?.scrollIntoView({ block: 'nearest' });
});

// 邊類頁面：先選目標（角色 / 地點），再編輯與目標相連的邊
const EDGE = { rels: 'chars', routes: 'places' };
const UNIT = { rels: '關係', routes: '路線' };
const tidOf = x => (typeof x === 'string' ? x : x.id);
const edgesOf = (coll, id) => S.doc[coll].filter(e => e.from === id || e.to === id);
// 開一條邊：目標維持目前的（若這條邊連到它），否則用 from
function navEdge(coll, e, target = S.view === coll ? S.sel : null) {
  nav(coll, `${target === e.from || target === e.to ? target : e.from}/${e.id}`);
}

// ---------- 顯示用 ----------
const charName = id => S.doc.chars.find(c => c.id === id)?.name ?? id;
function titleOf(coll, x) {
  if (coll === 'rels') return `${charName(x.from)} ${x.dir === 'two' ? '⇄' : '→'} ${charName(x.to)}`;
  if (coll === 'routes') return `${x.from} → ${x.to}`;
  const t = ROOT.fields[coll].item.title;
  return (t && x[t]) || x.id;
}
function subOf(coll, x) {
  switch (coll) {
    case 'rels': return x.text || '（未填）';
    case 'routes': return `距離 ${x.dist}${x.note ? ` · ${x.note}` : ''}`;
    case 'lore': return x.keys.length ? `觸發：${x.keys.join('、')}` : '常駐';
    case 'secrets': return x.text;
    case 'numbers': return `{{${x.id}}} = ${x.value} ${x.unit}`;
    case 'chars': return `${x.role} · ${x.place}`;
    case 'items': return `${x.kind} · 重量 ${x.weight}${x.slot ? ` · ${x.slot}` : ''}`;
    case 'scenes': return `${x.place} · ${x.people.map(charName).join('、') || '尚未選人物'}`;
    default: { const s = ROOT.fields[coll].item.subtitle; return s ? x[s] : ''; }
  }
}
const avatarOf = (coll, x) => (x.code || titleOf(coll, x)).slice(0, 2);
const NO_AVATAR = new Set(['rels', 'routes']); // 標題本身就是「A → B」，不放頭像

// ---------- rail ----------
function renderRail() {
  S.errors = validate(S.doc);
  const rail = $('#rail');
  rail.replaceChildren(
    ...VIEWS.map(v => h('button', { class: 'rail-item', 'aria-current': String(S.view === v.key), onclick: () => nav(v.key) },
      h('span', { class: 'ind' }, svg(v.icon)), v.label)),
    h('span', { class: 'spacer' }),
    h('button', { class: 'rail-item', title: '驗證結果', onclick: showErrors },
      h('span', { class: 'ind' }, svg('visibility'), S.errors.length ? h('span', { class: 'badge' }, S.errors.length) : null), '檢查'),
  );
}
function showErrors() {
  const body = S.errors.length
    ? h('div', { class: 'err-list' }, S.errors.map(e => h('button', { class: 'st', onclick: () => { $('#dlg').close(); gotoPath(e.path); } }, h('code', {}, e.path), h('div', {}, e.msg))))
    : h('p', { class: 'muted' }, '沒有錯誤。');
  dialog(`驗證：${S.errors.length} 個問題`, body, [{ label: '關閉', value: '' }]);
}
function gotoPath(p) {
  const [coll, id] = p.split('/');
  const g = ROOT.fields[coll]?.group; // 沒有自己頁面的集合：跳到管理它的頁面
  const e = EDGE[coll] && S.doc[coll].find(x => x.id === id);
  if (e) navEdge(coll, e, null);
  else if (g === 'routes') nav('routes', id); // 地點：選為目標
  else if (g) nav(g); else nav(coll, id);
}

// ---------- list pane ----------
function renderList() {
  const pane = $('#list');
  $('#main').classList.toggle('single', S.view === 'settings');
  if (S.view === 'settings') { pane.replaceChildren(); return; }
  const coll = S.view, n = ROOT.fields[coll], T = EDGE[coll];
  const q = S.q.toLowerCase();
  // 邊類頁面的列表是目標（角色 / 地點），附上相連的邊數
  const rows = T
    ? S.doc[T].map(x => {
      const id = tidOf(x), k = edgesOf(coll, id).length;
      return { id, title: T === 'chars' ? x.name : x.id, sub: T === 'places' ? (x.description || (k ? `${k} 條${UNIT[coll]}` : `沒有${UNIT[coll]}`)) : (k ? `${k} 條${UNIT[coll]}` : `沒有${UNIT[coll]}`), avatar: T === 'chars' ? avatarOf('chars', x) : x.id.slice(0, 2), hay: JSON.stringify(x) };
    })
    : S.doc[coll].map(x => ({ id: x.id, title: titleOf(coll, x), sub: subOf(coll, x), avatar: NO_AVATAR.has(coll) ? null : avatarOf(coll, x), hay: JSON.stringify(x) }));
  const items = rows.filter(r => !q || r.hay.toLowerCase().includes(q) || r.title.toLowerCase().includes(q));
  const what = T ? ROOT.fields[T].label : n.label, fab = coll === 'routes' ? '新增地點' : `新增${n.label}`;
  let search = pane.querySelector('.search input');
  if (!search) {
    search = h('input', { placeholder: `搜尋${what}`, value: S.q, oninput: e => { S.q = e.target.value; renderList(); } });
    pane.replaceChildren(
      h('div', { class: 'search' }, svg('search'), search, h('kbd', {}, '/')),
      h('div', { class: 'items', role: 'listbox' }),
      h('button', { class: 'fab st', onclick: addItem }, svg('add'), fab),
    );
  }
  search.placeholder = `搜尋${what}`;
  pane.querySelector('.fab').lastChild.textContent = fab;
  const box = pane.querySelector('.items');
  box.replaceChildren(...(items.length ? items.map(x => h('div', {
    class: 'li st', role: 'option', tabindex: 0, 'aria-selected': String(x.id === S.sel),
    onclick: () => nav(coll, x.id), onkeydown: e => { if (e.key === 'Enter') nav(coll, x.id); },
  },
    x.avatar == null ? null : h('span', { class: 'avatar' }, x.avatar),
    h('div', { class: 'txt' }, h('div', { class: 'title-s' }, x.title), h('div', { class: 'sub body-s' }, x.sub)),
  )) : [h('div', { class: 'empty' }, q ? '沒有符合的項目' : '還沒有項目')]));
}

async function addItem() {
  const coll = S.view;
  const t = ROOT.fields[coll].item.title;
  if (coll === 'routes') return addPlace();
  if (EDGE[coll]) return addEdge(coll);
  const value = t ? { [t]: `新${ROOT.fields[coll].label}` } : {};
  const r = await structural({ op: 'add', path: coll, value });
  if (r) { nav(coll, r.id); requestAnimationFrame(() => document.querySelector('#detail input')?.focus()); }
}

// 從目前目標新增一條邊，另一端先填第一個不是自己的
async function addEdge(coll) {
  const T = EDGE[coll], ids = idsOf(S.doc, T), from = S.sel;
  if (!ids.includes(from)) return snack(`先從左側選一個${ROOT.fields[T].label}`);
  const to = ids.find(x => x !== from);
  if (to === undefined) return snack(`至少要有兩個${ROOT.fields[T].label}`);
  const r = await structural({ op: 'add', path: coll, value: coll === 'rels' ? { from, to, dir: 'two' } : { from, to, dist: '1' } });
  if (r) nav(coll, `${from}/${r.id}`);
}

// ---------- detail pane ----------
// 有欄位正在編輯（含輸入法組字中）時不重畫，等離開詳情區再畫
function renderDetail(force = false) {
  const d = $('#detail'), sp = $('#side');
  const a = document.activeElement;
  const inPanes = d.contains(a) || sp.contains(a);
  if (!force && inPanes && a.matches('input, textarea, select')) { S.stale = true; return; }
  S.stale = false;
  const fk = inPanes ? a.dataset.fk : null;
  const sel = fk && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  const y = d.scrollTop, ys = sp.scrollTop;
  sideRefresh = null;
  const side = sideView();
  $('#main').classList.toggle('has-side', !!side);
  sp.replaceChildren(...(side ?? []));
  d.replaceChildren(...detailView(!!side));
  d.scrollTop = y; sp.scrollTop = ys;
  markErrors();
  if (fk) {
    const el = document.querySelector(`#detail [data-fk="${CSS.escape(fk)}"], #side [data-fk="${CSS.escape(fk)}"]`);
    if (el) { el.focus(); if (sel && el.setSelectionRange) try { el.setSelectionRange(...sel); } catch {} }
  }
}
for (const id of ['#detail', '#side'])
  $(id).addEventListener('focusout', e => { if (S.stale && !$('#detail').contains(e.relatedTarget) && !$('#side').contains(e.relatedTarget)) setTimeout(() => S.stale && renderDetail(), 0); });

function markErrors() {
  const d = $('#detail');
  for (const e of [...S.errors, ...S.serverErrors]) {
    const segs = e.path.split('/');
    for (let i = segs.length; i > 1; i--) {
      const el = d.querySelector(`[data-path="${CSS.escape(segs.slice(0, i).join('/'))}"]`);
      if (el) { el.classList.add('err'); const sup = el.querySelector(':scope > .sup'); if (sup) sup.textContent = e.msg; else el.append(h('span', { class: 'sup' }, e.msg)); break; }
    }
  }
}

const GROUPS = {
  chars: [
    ['基本', ['code', 'name', 'role', 'place', 'summary']],
    ['角色卡（給 LLM）', ['persona', 'voice', 'examples']],
    ['立場', ['stance']],
    ['能力', ['stats', '@radar']],
    ['系統基礎屬性', ['sys']],
    ['秘密', ['knows', 'guard']],
    ['關係', ['@rels']],
    ['設計備註', ['devNotes']],
  ],
  mobs: [
    ['基本', ['name', 'cat', 'region', 'time', 'rarity', 'group', 'summary', 'notes']],
    ['能力範圍', ['@range', '@radar']],
    ['系統屬性範圍', ['sysMin', 'sysMax']],
    ['戰鬥', ['behavior', 'parts']],
  ],
};
const WIDE = new Set(['longtext', 'tags', 'lines', 'refs', 'stats', 'stance', 'list', 'object']);

// 最右側欄：預覽與不需要盯著看的東西（寬視窗才有）
// 邊類頁面：圖（沒選目標時也有）
const GRAPH_SIDES = {
  rels: () => [relGraph(S.edge, { focus: S.sel, onPick: id => nav('rels', id) }), relFocus()],
  routes: () => {
    // 改距離時即時重算路徑（.contents 不影響兩張卡片的版面）
    const box = h('div', { class: 'contents' });
    const draw = () => box.replaceChildren(mapGraph(), tripCard());
    draw();
    sideRefresh = draw;
    return [box];
  },
};
function sideView() {
  if (!WIDE_MQ.matches || S.view === 'settings') return null;
  const coll = S.view;
  if (GRAPH_SIDES[coll]) return GRAPH_SIDES[coll]();
  const item = S.doc[coll].find(x => x.id === S.sel);
  return item && SIDES[coll] ? [SIDES[coll](item)] : null;
}

// 中間：主要編輯區。hasSide = 右側欄已經放了預覽；否則窄視窗退回：角色用分頁、生物雷達留在卡片、其他預覽接在表單下方
function detailView(hasSide = false) {
  if (S.view === 'settings') return settingsView();
  const coll = S.view, n = ROOT.fields[coll];
  const item = S.doc[coll].find(x => x.id === S.sel);
  const empty = msg => [h('div', { class: 'empty' }, h('p', { class: 'title-m' }, n.label), h('p', {}, n.hint ?? ''), h('p', { class: 'body-s' }, msg))];
  if (EDGE[coll]) {
    const T = EDGE[coll];
    const out = S.doc[T].some(x => tidOf(x) === S.sel) ? edgeDetail(coll)
      : empty(`先從左側${hasSide ? '或右側圖' : ''}選一個${ROOT.fields[T].label}，再編輯和他相連的${UNIT[coll]}`);
    return hasSide ? out : [...out, ...GRAPH_SIDES[coll]()];
  }
  if (hasSide) {
    if (!item) return empty('從左側選一個項目，或按 Alt+N 新增');
    const out = itemCards(coll, n, item, true);
    if (coll === 'secrets') out.push(secretMatrix(item.id));
    return out;
  }
  if (!item && coll === 'secrets') return [secretMatrix(null)];
  if (!item) return empty('從左側選一個項目，或按 Alt+N 新增');
  if (SIDES[coll] && !['chars', 'mobs'].includes(coll)) return [...itemCards(coll, n, item), SIDES[coll](item)];
  return itemCards(coll, n, item);
}

// 目標 + 與它相連的每條邊（各一張可編輯的卡）
function edgeDetail(coll) {
  const T = EDGE[coll], n = ROOT.fields[coll], unit = UNIT[coll], id = S.sel;
  const tgt = S.doc[T].find(x => tidOf(x) === id);
  const edges = edgesOf(coll, id);
  const keys = Object.keys(n.item.fields).filter(k => k !== 'id');
  const head = h('div', { class: 'dhead' },
    h('span', { class: 'avatar' }, T === 'chars' ? avatarOf('chars', tgt) : id.slice(0, 2)),
    h('div', { class: 'grow' }, h('div', { class: 'headline-s' }, T === 'chars' ? tgt.name : id), h('div', { class: 'body-s muted' }, `${edges.length} 條${unit}`)),
    T === 'chars' ? iconBtn('person', '開啟角色卡', () => nav('chars', id))
      : [iconBtn('edit', '地點改名', () => renamePlace(id)), iconBtn('delete', '刪除地點', () => deletePlace(id))]);
  const place = T === 'places' ? tgt : null;
  const card = e => h('section', { class: `card edge ${e.id === S.edge ? 'sel' : ''}`, 'data-edge': e.id },
    h('div', { class: 'row edge-head' },
      h('span', { class: 'title-m', style: 'flex:1' }, titleOf(coll, e)),
      h('button', { class: 'id-chip st', title: '改 id（會更新所有引用）', onclick: () => renameItem(coll, e.id) }, e.id),
      iconBtn('delete', `刪除這條${unit}`, () => removeItem(coll, e))),
    h('div', { class: 'grid' }, keys.map(k => field(n.item.fields[k], `${coll}/${e.id}/${k}`, e[k]))));
  return [head, ...(place ? [h('section', { class: 'card place-description' }, h('h3', {}, '地點說明'), field(nForPlace(), `places/${id}/description`, place.description))] : []), ...edges.map(card),
    h('div', { class: 'stack', style: 'align-items:flex-start' },
      h('button', { class: 'btn tonal has-icon st', onclick: () => addEdge(coll) }, svg('add'), `新增${unit}`))];
}

function nForPlace() { return ROOT.fields.places.item.fields.description; }

function itemCards(coll, n, item, wide = false) {
  const base = `${coll}/${item.id}`;

  const head = h('div', { class: 'dhead' },
    NO_AVATAR.has(coll) ? null : h('span', { class: 'avatar' }, avatarOf(coll, item)),
    h('div', { class: 'grow' },
      h('div', { class: 'headline-s' }, titleOf(coll, item)),
      h('div', { class: 'row' }, h('button', { class: 'id-chip st', title: '改 id（會更新所有引用）', onclick: () => renameItem(coll, item.id) }, item.id), h('span', { class: 'body-s muted' }, subOf(coll, item)))),
    iconBtn('content_copy', '複製 CLI 路徑', () => { navigator.clipboard?.writeText(base); snack(`已複製：${base}`); }),
    iconBtn('delete', '刪除', () => removeItem(coll, item)),
  );
  const out = [head];
  if (coll === 'chars' && !wide) {
    out.push(h('div', { class: 'tabs', role: 'tablist' }, [['card', '角色卡'], ['prompt', '提示預覽']].map(([k, l]) =>
      h('button', { class: 'tab st', role: 'tab', 'aria-selected': String(S.tab === k), onclick: () => { S.tab = k; renderDetail(true); } }, l))));
    if (S.tab === 'prompt') return [...out, promptView(item)];
  }
  const groups = GROUPS[coll] ?? [['', Object.keys(n.item.fields).filter(k => k !== 'id')]];
  for (let [title, keys] of groups) {
    if (wide && coll === 'mobs') keys = keys.filter(k => k !== '@radar'); // 雷達移到側欄
    const cell = k => k === '@rels' ? relsOf(item) : k === '@radar' ? radarOf(n, item) : k === '@range' ? rangeSliders(n, base, item) : field(n.item.fields[k], `${base}/${k}`, item[k]);
    out.push(h('section', { class: 'card' }, title ? h('h3', {}, title) : null,
      h('div', { class: `grid ${keys.includes('@radar') ? 'radar-grid' : ''}` }, keys.map(cell))));
  }
  if (coll === 'secrets' && !wide) out.splice(1, 0, secretMatrix(item.id));
  return out;
}

async function renameItem(coll, id) {
  const to = await askText('改 id', `新的 id（英數、_、-）。所有引用 ${coll}/${id} 的地方會一起更新`, id);
  if (!to || to === id) return;
  if (await structural({ op: 'mv', path: `${coll}/${id}`, to })) nav(coll, EDGE[coll] ? `${S.sel}/${to}` : to);
}
async function removeItem(coll, item) {
  const used = refsTo(S.doc, coll, item.id);
  const body = h('div', {}, h('p', {}, `刪除「${titleOf(coll, item)}」？可用右上角復原。`),
    used.length ? h('div', {}, h('p', { class: 'muted' }, '以下引用會一併清除（關係整筆刪掉；文字裡的 {{…}} 換成純文字）：'), h('div', { class: 'err-list' }, used.map(u => h('code', {}, u.path)))) : null);
  if (await dialog('刪除', body, [{ label: '取消', value: '' }, { label: '刪除', value: 'ok', cls: 'filled' }]) !== 'ok') return;
  if (await structural({ op: 'rm', path: `${coll}/${item.id}`, cascade: true })) nav(coll, EDGE[coll] ? S.sel : null);
}

function relsOf(c) {
  const rows = S.doc.rels.filter(r => r.from === c.id || r.to === c.id).map(r => {
    const other = r.from === c.id ? r.to : r.from;
    const outgoing = r.from === c.id;
    const txt = outgoing ? r.text : (r.dir === 'two' ? (r.back || r.text) : r.text);
    const arrow = r.dir === 'two' ? '⇄' : outgoing ? '→' : '←';
    return h('div', { class: 'rel-row st', onclick: () => navEdge('rels', r, c.id) },
      h('span', { class: 'avatar' }, avatarOf('chars', S.doc.chars.find(x => x.id === other) ?? { id: other })),
      h('div', { class: 'grow' }, h('div', { class: 'title-s' }, `${arrow} ${charName(other)}`), h('div', { class: 'body-s muted' }, txt || '（未填）')));
  });
  return h('div', { class: 'wide stack' }, rows.length ? rows : h('span', { class: 'muted' }, '沒有關係'),
    h('div', {}, h('button', { class: 'btn tonal has-icon st', onclick: async () => {
      const r = await structural({ op: 'add', path: 'rels', value: { from: c.id, to: S.doc.chars.find(x => x.id !== c.id)?.id ?? c.id, dir: 'two' } });
      if (r) nav('rels', `${c.id}/${r.id}`);
    } }, svg('add'), '新增關係')));
}

// ---------- 欄位 ----------
function wrap(n, path, control, extraCls = '') {
  return h('label', { class: `tf ${WIDE.has(n.type) ? 'wide' : ''} ${extraCls}`, 'data-path': path },
    h('span', { class: 'lab' }, n.label), control, n.hint ? h('span', { class: 'sup' }, n.hint) : null);
}
const current = path => structuredClone(get(S.doc, path));

function field(n, path, value) {
  switch (n.type) {
    case 'text': case 'id':
      return wrap(n, path, h('input', { value, 'data-fk': path, 'data-tags': n.type === 'text', oninput: e => save(path, e.target.value), onchange: e => save(path, e.target.value, 0) }));
    case 'longtext':
      return wrap(n, path, h('textarea', { value, 'data-fk': path, 'data-tags': true, rows: 3, oninput: e => save(path, e.target.value), onchange: e => save(path, e.target.value, 0) }));
    case 'number': case 'int':
      return wrap(n, path, h('input', { type: 'number', value, min: n.min, max: n.max, step: n.type === 'int' ? 1 : 'any', 'data-fk': path,
        onchange: e => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) save(path, v, 0); } }));
    case 'select':
      return wrap(n, path, h('select', { 'data-fk': path, onchange: e => save(path, e.target.value, 0) },
        n.options.map(o => h('option', { value: o, selected: o === value }, n.labels?.[o] ?? o))));
    case 'ref': {
      const items = S.doc[n.to];
      return wrap(n, path, h('select', { 'data-fk': path, onchange: e => save(path, e.target.value, 0) },
        items.map(x => { const id = typeof x === 'object' ? x.id : x; return h('option', { value: id, selected: id === value }, typeof x === 'object' ? `${titleOf(n.to, x)}（${id}）` : x); })));
    }
    case 'bool':
      return h('label', { class: 'switch field', 'data-path': path }, h('span', { class: 'txt' }, h('span', {}, n.label), n.hint ? h('span', { class: 'body-s muted' }, n.hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: value, onchange: e => save(path, e.target.checked, 0) }));
    case 'tags': return wrap(n, path, tagsInput(path, value), 'wide');
    case 'lines': return wrap(n, path, linesInput(path, value), 'wide');
    case 'refs': return wrap(n, path, h('div', { class: 'chips' }, S.doc[n.to].map(t => {
      const on = value.includes(t.id);
      return h('button', { type: 'button', class: 'chip filter st', 'aria-pressed': String(on), title: t.text ?? t.note ?? '',
        onclick: e => { e.preventDefault(); save(path, on ? value.filter(x => x !== t.id) : [...value, t.id], 0); renderDetail(true); } },
      on ? svg('check') : null, titleOf(n.to, t));
    })), 'wide');
    case 'object':
      return h('div', { class: 'tf wide', 'data-path': path },
        n.label ? h('span', { class: 'lab' }, n.label) : null,
        h('div', { class: 'grid' }, Object.entries(n.fields).map(([k, f]) => field(f, `${path}/${k}`, value?.[k]))));
    case 'stats': return wrap(n, path, slidersStats(n, path, value), 'wide');
    case 'stance': return wrap(n, path, slidersStance(n, path, value), 'wide');
    case 'list': return wrap(n, path, subList(n, path, value), 'wide');
  }
  return h('span', {}, `未支援的欄位：${n.type}`);
}

function tagsInput(path, value) {
  const fk = `${path}:in`;
  const commit = (inp) => {
    const v = inp.value.trim();
    if (!v) return;
    const arr = current(path);
    if (!arr.includes(v)) save(path, [...arr, v], 0);
    inp.value = '';
    renderDetail(true);
  };
  const inp = h('input', { 'data-fk': fk, placeholder: '輸入後按 Enter',
    onkeydown: e => {
      if (e.isComposing) return;
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(e.target); }
      else if (e.key === 'Backspace' && !e.target.value && value.length) { save(path, value.slice(0, -1), 0); renderDetail(true); }
    },
    onchange: e => { if (e.target.value.trim()) commit(e.target); },
  });
  return h('div', { class: 'chipbox', onclick: e => { if (e.target.classList.contains('chipbox')) inp.focus(); } },
    value.map((t, i) => h('span', { class: 'chip' }, t, h('button', { type: 'button', class: 'x', title: '移除', onclick: e => { e.preventDefault(); save(path, value.filter((_, j) => j !== i), 0); renderDetail(true); } }, svg('close')))),
    inp);
}

function linesInput(path, value) {
  return h('div', { class: 'stack' },
    value.map((t, i) => h('div', { class: 'sub-item' },
      h('textarea', { class: 'grow', rows: 1, value: t, 'data-fk': `${path}:${i}`, 'data-tags': true,
        style: 'min-height:48px;border:1px solid var(--md-sys-color-outline);border-radius:4px;padding:12px 16px;background:none;color:inherit;font:inherit;font-size:16px;field-sizing:content;width:100%',
        oninput: e => { const a = current(path); a[i] = e.target.value; save(path, a); },
        onchange: e => { const a = current(path); a[i] = e.target.value; save(path, a, 0); } }),
      iconBtn('delete', '移除這行', e => { e.preventDefault(); save(path, current(path).filter((_, j) => j !== i), 0); renderDetail(true); }))),
    h('div', {}, h('button', { type: 'button', class: 'btn text has-icon st', onclick: e => {
      e.preventDefault(); save(path, [...current(path), ''], 0); renderDetail(true);
      requestAnimationFrame(() => document.querySelector(`[data-fk="${CSS.escape(`${path}:${value.length}`)}"]`)?.focus());
    } }, svg('add'), '新增一行')));
}

function slidersStats(n, path, value) {
  return h('div', { class: 'sliders' }, S.doc[n.keysFrom].flatMap(a => {
    const p = `${path}/${a.id}`;
    const val = h('span', { class: 'val' }, GRADES[value[a.id]] ?? '?');
    return [
      h('span', {}, a.name, a.noAvg ? h('span', { class: 'body-s muted' }, '（不計平均）') : null),
      h('input', { type: 'range', min: n.min, max: n.max, step: 1, value: value[a.id] ?? n.min, 'data-path': p, 'aria-label': a.name,
        oninput: e => { val.textContent = GRADES[+e.target.value]; try { apply(S.doc, { op: 'set', path: p, value: +e.target.value }); } catch {} radarRefresh?.(); },
        onchange: e => save(p, +e.target.value, 0) }),
      val,
    ];
  }));
}
// 生物：同一條軌道上兩個把手 = 下限 / 上限
function rangeSliders(n, base, item) {
  const { min: lo, max: hi } = n.item.fields;
  const fmt = (a, b) => `${GRADES[a] ?? '?'} ～ ${GRADES[b] ?? '?'}`;
  return h('div', { class: 'tf wide', 'data-path': `${base}/min` }, h('span', { class: 'lab' }, `${lo.label} ～ ${hi.label}`),
    h('div', { class: 'sliders' }, S.doc[lo.keysFrom].flatMap(a => {
      const pl = `${base}/min/${a.id}`, ph = `${base}/max/${a.id}`;
      let vl = item.min?.[a.id] ?? lo.min, vh = item.max?.[a.id] ?? hi.max;
      const val = h('span', { class: 'val' }, fmt(vl, vh));
      const fill = h('span', { class: 'fill' });
      const paint = () => { const pc = v => (v - lo.min) / (lo.max - lo.min) * 100; fill.style.left = `${pc(vl)}%`; fill.style.right = `${100 - pc(vh)}%`; val.textContent = fmt(vl, vh); };
      const local = (p, v) => { try { apply(S.doc, { op: 'set', path: p, value: v }); } catch {} radarRefresh?.(); };
      const inL = h('input', { type: 'range', min: lo.min, max: lo.max, step: 1, value: vl, 'data-path': pl, 'aria-label': `${a.name} ${lo.label}`,
        oninput: e => { vl = Math.min(+e.target.value, vh); e.target.value = vl; paint(); local(pl, vl); }, onchange: () => save(pl, vl, 0) });
      const inH = h('input', { type: 'range', min: hi.min, max: hi.max, step: 1, value: vh, 'data-path': ph, 'aria-label': `${a.name} ${hi.label}`,
        oninput: e => { vh = Math.max(+e.target.value, vl); e.target.value = vh; paint(); local(ph, vh); }, onchange: () => save(ph, vh, 0) });
      // 兩把手重疊時，靠右半段讓下限在上層，否則兩個都在最大值會卡住
      const paint2 = () => { paint(); inL.style.zIndex = vl === vh && vl > (lo.min + lo.max) / 2 ? 2 : ''; };
      inL.addEventListener('input', paint2); inH.addEventListener('input', paint2);
      paint2();
      return [h('span', {}, a.name, a.noAvg ? h('span', { class: 'body-s muted' }, '（不計平均）') : null), h('div', { class: 'dual' }, h('span', { class: 'track' }), fill, inL, inH), val];
    })));
}
function slidersStance(n, path, value) {
  const fmt = v => (v > 0 ? `+${v}` : String(v));
  return h('div', { class: 'sliders stance' }, S.doc[n.keysFrom].flatMap(a => {
    const p = `${path}/${a.id}`;
    const val = h('span', { class: 'val' }, fmt(value[a.id] ?? 0));
    return [
      h('span', { class: 'end' }, a.left),
      h('input', { type: 'range', min: n.min, max: n.max, step: 1, value: value[a.id] ?? 0, 'data-path': p, 'aria-label': `${a.left}／${a.right}`,
        oninput: e => { val.textContent = fmt(+e.target.value); },
        onchange: e => save(p, +e.target.value, 0) }),
      h('span', {}, a.right), val,
    ];
  }));
}
function subList(n, path, value) {
  const fields = Object.entries(n.item.fields).filter(([k]) => k !== 'id');
  return h('div', { class: 'stack' },
    value.length ? value.map(x => h('div', { class: 'sub-card' },
      h('div', { class: 'grid grow', style: 'flex:1' }, fields.map(([k, f]) => field(f, `${path}/${x.id}/${k}`, x[k]))),
      iconBtn('delete', '刪除', async e => { e.preventDefault(); if (await structural({ op: 'rm', path: `${path}/${x.id}` })) renderDetail(true); }))) : h('span', { class: 'muted' }, '尚無'),
    h('div', {}, h('button', { type: 'button', class: 'btn tonal has-icon st', onclick: async e => {
      e.preventDefault(); if (await structural({ op: 'add', path })) renderDetail(true);
    } }, svg('add'), `新增${n.label}`)));
}

// ---------- 圖 ----------
const SVGNS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

// 能力雷達圖：該物件所有 stats 欄位各畫一層（角色 1 層；生物 下限 / 上限 2 層）
let radarRefresh = null;
function radarOf(n, item) {
  const keys = Object.entries(n.item.fields).filter(([, f]) => f.type === 'stats');
  const box = h('div', { class: 'radar' });
  const W = 340, H = 300, C = W / 2, CY = H / 2, R = 100, MIN = keys[0]?.[1].min ?? 0, MAX = keys[0]?.[1].max ?? 18;
  const draw = () => {
    const axes = S.doc.axes;
    if (axes.length < 3) return box.replaceChildren(h('p', { class: 'body-s muted' }, '能力軸少於 3 條，無法畫雷達圖'));
    const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / axes.length, r = (v - MIN) / (MAX - MIN) * R; return [C + r * Math.cos(a), CY + r * Math.sin(a)]; };
    const poly = v => axes.map((_, i) => pt(i, v(i)).map(x => x.toFixed(1)).join(',')).join(' ');
    box.replaceChildren(s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '能力雷達圖' },
      [3, 6, 9, 12, 15, 18].map((v, k) => [s('polygon', { class: 'ring', points: poly(() => v) }),
        s('text', { class: 'gr', x: C + 3, y: CY - (v - MIN) / (MAX - MIN) * R - 2 }, 'EDCBAS'[k])]),
      axes.map((a, i) => {
        const [x, y] = pt(i, MAX), [lx, ly] = pt(i, MAX + (MAX - MIN) * 0.2);
        return [s('line', { class: 'spoke', x1: C, y1: CY, x2: x, y2: y }),
          s('text', { class: 'ax', x: lx, y: ly, 'text-anchor': Math.abs(lx - C) < 4 ? 'middle' : lx > C ? 'start' : 'end', 'dominant-baseline': 'central' }, a.name)];
      }),
      [...keys].reverse().map(([k], i) => {
        const j = keys.length - 1 - i; // 先畫上限，再畫下限，重疊時下限在上層
        return s('polygon', { class: `s${j}`, points: poly(i => item[k]?.[axes[i].id] ?? MIN) },
          s('title', {}, axes.map(a => `${a.name} ${GRADES[item[k]?.[a.id] ?? MIN]}`).join('、')));
      })),
      keys.length > 1 ? h('div', { class: 'legend body-s' }, keys.map(([, f], j) => h('span', {}, h('i', { class: `s${j}`, style: `background:var(--md-sys-color-${j ? 'tertiary' : 'primary'})` }), f.label))) : null);
  };
  draw();
  radarRefresh = draw;
  return box;
}

// 節點圖（關係圖、地圖共用）：節點可拖曳（位置存在瀏覽器），點線 = edge.onclick，點節點 = onPick，雙擊 = onOpen
// nodes: [{id, code, name, tip, hl}]；edges: [{id, from, to, dir: null|'one'|'two', sel, label, back, tip, onclick}]
// posKey = null：位置不存（focus 圖）
let graphSeq = 0;
const posCache = {};
const loadPos = key => (posCache[key] ??= JSON.parse(localStorage.getItem(key) ?? '{}'));
function graphCard({ W = 480, H = 480, nodes, edges: es, posKey = null, pos = loadPos(posKey), onPick = null, onOpen = null, title, hint }) {
  const NR = 22, mk = `arrow${++graphSeq}`;
  nodes.forEach((c, i) => {
    if (pos[c.id]) return;
    const a = -Math.PI / 2 + i * 2 * Math.PI / nodes.length;
    pos[c.id] = { x: W / 2 + (W / 2 - 50) * Math.cos(a), y: H / 2 + (H / 2 - 50) * Math.sin(a) };
  });
  for (const p of Object.values(pos)) { p.x = Math.max(NR, Math.min(W - NR, p.x)); p.y = Math.max(NR, Math.min(H - NR - 16, p.y)); }
  let hover = null;
  const svgEl = s('svg', { class: 'relgraph', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': title });
  const defs = s('defs', {}, s('marker', { id: mk, viewBox: '0 0 10 10', refX: 10 + NR * 10 / 8, refY: 5, markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, s('path', { d: 'M0,0 L10,5 L0,10 z' })));
  const edges = s('g'), nodeG = s('g');
  svgEl.append(defs, edges, nodeG);

  const draw = () => {
    // 同一對節點有多條邊時彎開
    const pairs = new Map();
    for (const r of es) { const k = [r.from, r.to].sort().join('\0'); pairs.set(k, [...(pairs.get(k) ?? []), r]); }
    edges.replaceChildren(...es.map(r => {
      const A = pos[r.from], B = pos[r.to];
      if (!A || !B) return null;
      const group = pairs.get([r.from, r.to].sort().join('\0'));
      const flip = r.from > r.to ? -1 : 1;
      const off = (group.indexOf(r) - (group.length - 1) / 2) * 50 * flip;
      const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1;
      const cx = (A.x + B.x) / 2 - dy / len * off, cy = (A.y + B.y) / 2 + dx / len * off;
      const d = r.from === r.to ? `M${A.x},${A.y - NR} c60,-70 -60,-70 0,0` : `M${A.x},${A.y} Q${cx},${cy} ${B.x},${B.y}`;
      const mx = (A.x + 2 * cx + B.x) / 4, my = (A.y + 2 * cy + B.y) / 4;
      const dim = hover && r.from !== hover && r.to !== hover;
      return s('g', { class: `e ${r.sel ? 'sel' : ''} ${dim ? 'dim' : ''}`, 'data-id': r.id, onclick: r.onclick },
        s('path', { class: 'hit', d }),
        s('path', { class: 'edge', d, 'marker-end': r.dir ? `url(#${mk})` : null, 'marker-start': r.dir === 'two' ? `url(#${mk})` : null }),
        r.label ? s('text', { class: 'elab', x: mx, y: r.back ? my - 8 : my, 'text-anchor': 'middle' }, r.label) : null,
        r.back ? s('text', { class: 'elab', x: mx, y: my + 16, 'text-anchor': 'middle' }, r.back) : null,
        s('title', {}, r.tip));
    }));
  };
  // 節點只建一次，拖曳時改 transform，避免換掉元素打斷 click / dblclick
  let drag = null;
  nodeG.append(...nodes.map(c => {
    const p = pos[c.id];
    return s('g', { class: `n ${c.hl ? 'hl' : ''}`, transform: `translate(${p.x},${p.y})`, 'data-id': c.id,
      onpointerenter: () => { if (!drag) { hover = c.id; draw(); } }, onpointerleave: () => { if (!drag) { hover = null; draw(); } },
      ondblclick: onOpen && (() => onOpen(c.id)) },
      s('circle', { r: NR }), s('text', {}, c.code), s('text', { class: 'nm', y: NR + 14 }, c.name), s('title', {}, c.tip));
  }));
  const toSvg = e => new DOMPoint(e.clientX, e.clientY).matrixTransform(svgEl.getScreenCTM().inverse());
  const move = e => {
    const q = toSvg(e);
    if (!drag.moved && Math.hypot(q.x + drag.dx - pos[drag.id].x, q.y + drag.dy - pos[drag.id].y) < 3) return;
    drag.moved = true;
    pos[drag.id] = { x: Math.max(NR, Math.min(W - NR, q.x + drag.dx)), y: Math.max(NR, Math.min(H - NR - 16, q.y + drag.dy)) };
    drag.g.setAttribute('transform', `translate(${pos[drag.id].x},${pos[drag.id].y})`);
    draw();
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    const d = drag; drag = null;
    if (d.moved) { if (posKey) localStorage.setItem(posKey, JSON.stringify(pos)); }
    else onPick?.(d.id);
  };
  svgEl.addEventListener('pointerdown', e => {
    const g = e.target.closest('g.n'); if (!g || e.button !== 0) return;
    e.preventDefault();
    const q = toSvg(e), id = g.dataset.id;
    drag = { id, g, dx: pos[id].x - q.x, dy: pos[id].y - q.y };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });

  draw();
  return h('section', { class: 'card' }, h('h3', {}, title), h('p', { class: 'hint body-s muted' }, hint), svgEl);
}

// 關係圖。opt：只畫部分角色 / 關係（focus 圖），位置另給且不存
function relGraph(selId, opt = {}) {
  const { chars = S.doc.chars, rels = S.doc.rels, labelLen = 14, full = false, focus = null, ...rest } = opt;
  const sel = S.doc.rels.find(r => r.id === selId);
  const cut = x => (x || '').slice(0, labelLen) + ((x || '').length > labelLen ? '…' : '');
  return graphCard({ posKey: 'cast.relgraph.pos', title: '人物關係圖', hint: '點角色編輯他的關係 · 拖曳調整位置 · 點線開啟該關係 · 雙擊角色開啟角色卡', ...rest,
    nodes: chars.map(c => ({ id: c.id, code: avatarOf('chars', c), name: c.name, hl: c.id === focus || (sel && (sel.from === c.id || sel.to === c.id)),
      tip: `${c.name}（${c.role}）\n點選看關係，拖曳移動，雙擊開啟角色` })),
    edges: rels.map(r => ({ id: r.id, from: r.from, to: r.to, dir: r.dir, sel: r.id === selId, label: cut(r.text),
      back: full && r.dir === 'two' && r.back ? `← ${cut(r.back)}` : '',
      tip: `${titleOf('rels', r)}\n${r.text || '（未填）'}${r.dir === 'two' && r.back ? `\n← ${r.back}` : ''}`, onclick: () => navEdge('rels', r) })),
    onOpen: id => nav('chars', id) });
}

// 地圖：地點 = 節點，路線 = 有向邊（from → to，標距離）。點地點 = 選為目標；最短路徑起點預設為目標
const trip = () => ({ from: S.trip.from ?? (idsOf(S.doc, 'places').includes(S.sel) ? S.sel : null), to: S.trip.to });
const tripPath = () => { const { from, to } = trip(); return from && to && from !== to ? shortestPath(S.doc, from, to) : null; };
function mapGraph() {
  const path = tripPath(), t = trip(), sel = S.doc.routes.find(r => r.id === S.edge);
  const onPath = new Set(path?.routes ?? []), stops = new Set(path?.places ?? [t.from, t.to].filter(Boolean));
  return graphCard({ posKey: 'cast.mapgraph.pos', title: '地圖', hint: '點地點編輯它的路線 · 拖曳調整位置 · 點線開啟該路線 · 雙擊地點改名',
    nodes: S.doc.places.map(p => ({ id: p.id, code: p.id.slice(0, 2), name: p.id, hl: stops.has(p.id) || (sel && (sel.from === p.id || sel.to === p.id)),
      tip: `${p.id}${p.description ? `\n${p.description}` : ''}\n點選編輯說明與路線，拖曳移動，雙擊改名` })),
    edges: S.doc.routes.map(r => {
      const w = resolveNumber(S.doc, r.dist);
      const raw = String(r.dist ?? '').trim();
      const lab = w !== null && String(w) !== raw ? String(w) : raw;
      return { id: r.id, from: r.from, to: r.to, dir: 'one', sel: path ? onPath.has(r.id) : r.id === S.edge, label: lab,
        tip: `${titleOf('routes', r)}：${raw}${w !== null && String(w) !== raw ? `（= ${w}）` : ''}${r.note ? `\n${r.note}` : ''}`, onclick: () => navEdge('routes', r) };
    }),
    onPick: id => nav('routes', id), onOpen: renamePlace });
}
function tripCard() {
  const t = trip(), { from, to } = t, path = tripPath();
  const pick = (lab, key) => h('label', { class: 'tf' }, h('span', { class: 'lab' }, lab),
    h('select', { 'data-fk': `trip-${key}`, onchange: e => { S.trip = { ...S.trip, [key]: e.target.value || null }; renderDetail(true); } },
      h('option', { value: '' }, '—'), S.doc.places.map(p => h('option', { value: p.id, selected: p.id === t[key] }, p.id))));
  const route = id => S.doc.routes.find(r => r.id === id);
  return sideCard('最短路徑',
    h('div', { class: 'grid trip' }, pick('起點', 'from'), pick('終點', 'to')),
    !from || !to ? h('p', { class: 'body-s muted' }, '起點預設為目前選的地點；選一個終點')
      : from === to ? h('p', { class: 'body-s muted' }, '起點與終點相同')
      : !path ? h('p', { class: 'body-s', style: 'color:var(--md-sys-color-error)' }, `${from} 到 ${to} 沒有路線相連`)
      : h('div', { class: 'stack' },
        h('div', { class: 'title-m' }, `總距離 ${+path.dist.toFixed(6)}`),
        path.routes.map((id, i) => {
          const r = route(id), w = resolveNumber(S.doc, r.dist), raw = String(r.dist ?? '').trim();
          return h('button', { class: 'rel-row st', onclick: () => navEdge('routes', r) },
            h('span', {}, `${path.places[i]} → ${path.places[i + 1]}`), h('span', { class: 'body-s muted' }, w !== null && String(w) !== raw ? `${w} (${raw})` : raw));
        }),
        h('code', { class: 'cmd' }, `cast path ${from} ${to}`)),
    S.trip.from || S.trip.to ? h('button', { class: 'btn text st', onclick: () => { S.trip = { from: null, to: null }; renderDetail(true); } }, '清除') : null);
}
// 右下：目標角色與直接相連的角色
function relFocus() {
  const me = S.doc.chars.find(c => c.id === S.sel);
  if (!me) return h('section', { class: 'card' }, h('h3', {}, '目標人物'), h('p', { class: 'body-s muted' }, '選一個角色，這裡只顯示他和直接相連的人'));
  const rels = S.doc.rels.filter(r => r.from === me.id || r.to === me.id);
  const others = [...new Set(rels.map(r => (r.from === me.id ? r.to : r.from)))].filter(id => id !== me.id);
  const W = 480, H = 260, cx = W / 2, cy = H / 2 - 8;
  const pos = { [me.id]: { x: cx, y: cy } };
  others.forEach((id, i) => {
    const a = Math.PI + i * 2 * Math.PI / others.length; // 從左邊開始排，兩人時一左一右
    pos[id] = { x: cx + 175 * Math.cos(a), y: cy + 85 * Math.sin(a) };
  });
  return relGraph(S.edge, { W, H, pos, posKey: null, full: true, labelLen: 16, focus: me.id, onPick: id => nav('rels', id),
    chars: [me.id, ...others].map(id => S.doc.chars.find(c => c.id === id)).filter(Boolean), rels,
    title: `目標人物：${me.name}`, hint: others.length ? `${me.name} 與 ${others.map(charName).join('、')}` : `${me.name} 沒有關係` });
}

// 秘密 × 角色 的 0/1 矩陣：格子 = 該角色 knows 是否包含該秘密
function secretMatrix(selId) {
  const chars = S.doc.chars, secrets = S.doc.secrets;
  const toggle = (c, sid) => {
    const on = c.knows.includes(sid);
    save(`chars/${c.id}/knows`, on ? c.knows.filter(x => x !== sid) : [...c.knows, sid], 0);
    renderDetail(true);
  };
  return h('section', { class: 'card' }, h('h3', {}, '誰知道哪些秘密'),
    h('p', { class: 'hint body-s muted' }, '勾選 = 該角色知道此秘密（寫入角色的 knows）'),
    secrets.length ? h('div', { class: 'matrix-wrap' }, h('table', { class: 'matrix', style: `width:${240 + chars.length * 72}px` },
      h('colgroup', {}, h('col', { style: 'width:240px' }), chars.map(() => h('col', { style: 'width:72px' }))),
      h('thead', {}, h('tr', {}, h('th', {}), chars.map(c => h('th', { title: `${c.name}（${c.id}）` }, c.name)))),
      h('tbody', {}, secrets.map(x => h('tr', { class: x.id === selId ? 'sel' : '' },
        h('th', { class: 'rh st', title: x.text, onclick: () => nav('secrets', x.id) }, titleOf('secrets', x)),
        chars.map(c => { const on = c.knows.includes(x.id); return h('td', {}, h('button', { class: 'st', role: 'switch', 'aria-checked': String(on), 'aria-label': `${c.name} 知道「${titleOf('secrets', x)}」`, onclick: () => toggle(c, x.id) }, on ? svg('check') : null)); })))))) : h('p', { class: 'muted' }, '還沒有秘密'));
}

// ---------- 提示預覽 ----------
const WIDE_MQ = matchMedia('(min-width: 1400px)');
WIDE_MQ.addEventListener('change', () => { S.tab = 'card'; renderDetail(true); });
let sideRefresh = null; // 欄位改動時即時更新側欄
const sideCard = (title, ...kids) => h('section', { class: 'card' }, h('h3', {}, title), ...kids);
const SIDES = {
  chars: c => sideCard('提示預覽', promptView(c)),
  mobs: m => sideCard('能力雷達', radarOf(ROOT.fields.mobs, m)),
  lore: loreSide,
  secrets: secretSide,
  numbers: numberSide,
};

// 世界觀：觸發測試 + 進提示時的樣子（數字已展開）
function loreSide(l) {
  const status = h('div', { class: 'row' }), pre = h('pre', { class: 'prompt' });
  const update = () => {
    const x = S.doc.lore.find(y => y.id === l.id) ?? l;
    const hit = loreHit(x, S.ctx);
    status.replaceChildren(h('span', { class: 'chip filter', 'aria-pressed': String(!!hit) }, hit === 'always' ? '常駐：每次都放進提示' : hit ? '命中：這段對話會放進提示' : '未命中：不會放進提示'));
    pre.textContent = `### ${x.title}\n${expandRefs(S.doc, x.text)}`;
  };
  update();
  sideRefresh = update;
  return sideCard('觸發測試',
    h('label', { class: 'tf' }, h('span', { class: 'lab' }, '模擬對話內容'),
      h('input', { value: S.ctx, 'data-fk': 'ctx', placeholder: l.keys.length ? `關鍵字：${l.keys.join('、')}` : '沒有關鍵字，永遠常駐', oninput: e => { S.ctx = e.target.value; update(); } })),
    status, h('div', { class: 'body-s muted' }, '放進提示時的樣子：'), pre);
}

// 秘密：誰知道（直接切換）+ 他們的守密方式
function secretSide(x) {
  const knowers = S.doc.chars.filter(c => c.knows.includes(x.id));
  const pre = h('pre', { class: 'prompt' });
  const update = () => { pre.textContent = expandRefs(S.doc, (S.doc.secrets.find(y => y.id === x.id) ?? x).text); };
  update();
  sideRefresh = update;
  return sideCard(`誰知道（${knowers.length}）`,
    h('div', { class: 'stack' }, S.doc.chars.map(c => {
      const on = c.knows.includes(x.id);
      return h('div', { class: 'side-row' },
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on,
          onchange: () => { save(`chars/${c.id}/knows`, on ? c.knows.filter(k => k !== x.id) : [...c.knows, x.id], 0); renderDetail(true); } }),
          h('span', { class: 'title-s' }, c.name)),
        on && c.guard ? h('div', { class: 'body-s muted' }, c.guard) : null);
    })),
    h('div', { class: 'body-s muted', style: 'margin-top:16px' }, '進提示時的樣子：'), pre);
}

// 數字：哪裡用到 {{id}}
function numberSide(x) {
  const tag = `{{${x.id}}}`, hits = [];
  const walk = (v, path) => {
    if (typeof v === 'string') { const i = v.indexOf(tag); if (i >= 0) hits.push({ path, snip: v.slice(Math.max(0, i - 24), i + tag.length + 24) }); }
    else if (Array.isArray(v)) v.forEach((y, i) => walk(y, `${path}/${y && typeof y === 'object' && y.id ? y.id : i}`));
    else if (v && typeof v === 'object') for (const [k, y] of Object.entries(v)) walk(y, path ? `${path}/${k}` : k);
  };
  walk(S.doc, '');
  return sideCard(`引用處（${hits.length}）`, h('p', { class: 'hint body-s muted' }, `文字中寫 ${tag} 會換成 ${x.value} ${x.unit}`),
    hits.length ? h('div', { class: 'stack' }, hits.map(u => h('button', { class: 'rel-row st', style: 'border:0;background:none;text-align:left;flex-direction:column;align-items:flex-start;font:inherit', onclick: () => gotoPath(u.path) },
      h('code', { class: 'body-s muted' }, u.path), h('span', {}, `…${u.snip.replace(tag, `${x.value}${x.unit}`)}…`)))) : h('p', { class: 'muted' }, '還沒有地方用到'));
}
function promptView(c) {
  const out = h('div', { class: 'stack' });
  const pre = h('pre', { class: 'prompt' });
  const meta = h('div', { class: 'row' });
  const cmd = h('code', { class: 'cmd' });
  const update = () => {
    const r = buildPrompt(S.doc, c.id, { context: S.ctx, sceneId: S.scene });
    pre.textContent = r.text;
    meta.replaceChildren(
      h('span', { class: 'label-l' }, `${r.text.length} 字`),
      h('span', { class: 'body-s muted' }, `lore ${r.used.lore.length}／${S.doc.lore.length}`),
      ...r.used.lore.filter(x => x.hit === 'keyed').map(x => h('span', { class: 'chip filter', 'aria-pressed': 'true' }, `觸發：${titleOf('lore', S.doc.lore.find(l => l.id === x.id))}`)),
      h('span', { class: 'body-s muted' }, `秘密 ${r.used.secrets.length}`),
      r.missing.length ? h('span', { class: 'body-s', style: 'color:var(--md-sys-color-error)' }, `未定義的引用：${r.missing.join(', ')}`) : '',
      h('span', { style: 'flex:1' }),
      h('button', { class: 'btn tonal has-icon st', onclick: () => { navigator.clipboard?.writeText(r.text); snack('已複製提示'); } }, svg('content_copy'), '複製'),
    );
    cmd.textContent = `cast prompt ${c.id}${S.ctx ? ` --context ${JSON.stringify(S.ctx)}` : ''}${S.scene ? ` --scene ${S.scene}` : ''}`;
  };
  update();
  sideRefresh = update;
  const keyed = S.doc.lore.filter(l => l.keys.length);
  out.append(
    h('label', { class: 'tf' }, h('span', { class: 'lab' }, '當下場景'),
      h('select', { value: S.scene, onchange: e => { S.scene = e.target.value; update(); } },
        h('option', { value: '' }, '不指定場景'), ...S.doc.scenes.map(x => h('option', { value: x.id }, x.title)))),
    h('label', { class: 'tf' }, h('span', { class: 'lab' }, '模擬對話內容（觸發有關鍵字的 lore）'),
      h('input', { value: S.ctx, 'data-fk': 'ctx', placeholder: keyed.length ? `關鍵字：${keyed.flatMap(l => l.keys).join('、')}` : '目前沒有設定關鍵字的 lore', oninput: e => { S.ctx = e.target.value; update(); } })),
    meta, pre, h('div', { class: 'body-s muted' }, 'agent / 遊戲端用同一個 builder：'), cmd,
  );
  return out;
}

// ---------- 文字引用挑選：在標了 data-tags 的欄位輸入 {{ 跳出數字／地點／角色 ----------
const TM = { el: null, at: 0, i: 0, opts: [] };
function tagOptions(q) {
  const d = S.doc, ql = q.trim().toLowerCase();
  return [
    ...d.places.map(p => ({ tag: tagOf('places', p.id), label: p.id, kind: '地點' })),
    ...d.chars.map(c => ({ tag: tagOf('chars', c.id), label: c.name, kind: '角色' })),
    ...d.mobs.map(m => ({ tag: tagOf('mobs', m.id), label: m.name, kind: '生物' })),
    ...d.numbers.map(n => ({ tag: tagOf('numbers', n.id), label: `${n.value} ${n.unit}`.trim(), kind: '數字' })),
  ].filter(o => !ql || (o.tag + o.label).toLowerCase().includes(ql)).slice(0, 8);
}
function tagMenu() { return $('#tagmenu') ?? document.body.appendChild(h('div', { id: 'tagmenu', class: 'tagmenu', role: 'listbox' })); }
function closeTags() { TM.el = null; $('#tagmenu')?.remove(); }
function paintTags() {
  const m = tagMenu();
  m.replaceChildren(...TM.opts.map((o, i) => h('button', { type: 'button', role: 'option', class: i === TM.i ? 'on' : '', 'aria-selected': String(i === TM.i),
    onmousedown: e => { e.preventDefault(); TM.i = i; pickTag(); } },
    h('span', { class: 'label-l' }, o.label), h('span', { class: 'body-s muted' }, `${o.kind} ${o.tag}`))));
  const r = TM.el.getBoundingClientRect();
  Object.assign(m.style, { left: `${r.left}px`, top: `${r.bottom + 4}px`, minWidth: `${Math.min(r.width, 320)}px` });
}
function pickTag() {
  const el = TM.el, o = TM.opts[TM.i];
  if (!el || !o) return closeTags();
  const end = el.selectionStart, v = el.value;
  el.value = v.slice(0, TM.at) + o.tag + v.slice(end);
  el.selectionStart = el.selectionEnd = TM.at + o.tag.length;
  closeTags();
  el.dispatchEvent(new Event('input', { bubbles: true })); // 走欄位原本的存檔
}
document.addEventListener('input', e => {
  const el = e.target;
  if (!el.matches?.('[data-tags]')) return;
  const m = /\{\{([^{}\n]*)$/.exec(el.value.slice(0, el.selectionStart));
  if (!m || !(TM.opts = tagOptions(m[1])).length) return closeTags();
  if (TM.el !== el || TM.at !== m.index) TM.i = 0;
  TM.el = el; TM.at = m.index; TM.i = Math.min(TM.i, TM.opts.length - 1);
  paintTags();
});
document.addEventListener('keydown', e => {
  if (!TM.el || e.target !== TM.el || e.isComposing) return;
  const k = e.key;
  if (k === 'ArrowDown' || k === 'ArrowUp') TM.i = (TM.i + (k === 'ArrowDown' ? 1 : -1) + TM.opts.length) % TM.opts.length, paintTags();
  else if (k === 'Enter' || k === 'Tab') pickTag();
  else if (k === 'Escape') closeTags();
  else return;
  e.preventDefault(); e.stopPropagation();
}, true);
document.addEventListener('focusout', e => { if (e.target === TM.el) closeTags(); });

// ---------- 地點（地圖節點，也是角色的所在地）----------
async function renamePlace(p) {
  const to = await askText('地點改名', '新名稱（角色所在地與路線會一起更新）', p);
  if (!to || to === p || !await structural({ op: 'mv', path: `places/${p}`, to })) return;
  const pos = loadPos('cast.mapgraph.pos'); // 地圖位置以地點名稱為鍵，跟著搬
  if (pos[p]) { pos[to] = pos[p]; delete pos[p]; localStorage.setItem('cast.mapgraph.pos', JSON.stringify(pos)); }
  S.trip = Object.fromEntries(Object.entries(S.trip).map(([k, v]) => [k, v === p ? to : v]));
  if (S.view === 'routes' && S.sel === p) nav('routes', S.edge ? `${to}/${S.edge}` : to); else render(true);
}
async function addPlace() {
  const v = await askText('新增地點', '名稱');
  if (v && await structural({ op: 'add', path: 'places', value: { id: v } })) nav('routes', v);
}
// 有角色住的地點不能刪；只被路線引用時連路線一起刪
async function deletePlace(p) {
  const used = refsTo(S.doc, 'places', p), chars = used.filter(u => u.coll === 'chars' && u.kind === 'ref');
  if (chars.length) return snack(`還有角色在「${p}」：${chars.map(u => charName(u.item)).join('、')}`);
  const routes = used.filter(u => u.coll === 'routes').length, texts = used.filter(u => u.kind === 'text').length;
  const body = h('p', {}, `刪除「${p}」${routes ? `和它的 ${routes} 條路線` : ''}？${texts ? `文字裡 ${texts} 處 ${tagOf('places', p)} 會換成純文字。` : ''}可用右上角復原。`);
  if (await dialog('刪除地點', body, [{ label: '取消', value: '' }, { label: '刪除', value: 'ok', cls: 'filled' }]) !== 'ok') return;
  if (await structural({ op: 'rm', path: `places/${p}`, cascade: true })) nav('routes');
}

// ---------- 設定頁 ----------
function settingsView() {
  // 表格式列：每欄跨列對齊（同一個 grid），表頭只寫一次
  const textCell = (path, value, label) => h('label', { class: 'tf', 'data-path': path },
    h('input', { value, 'data-fk': path, 'aria-label': label, oninput: e => save(path, e.target.value), onchange: e => save(path, e.target.value, 0) }));
  const table = (coll, cls, heads, cells) => {
    const n = ROOT.fields[coll];
    return h('section', { class: 'card' }, h('h3', {}, n.label), n.hint ? h('p', { class: 'hint body-s muted' }, n.hint) : null,
      h('div', { class: `stable ${cls}` },
        h('span', { class: 'label-m muted' }, 'id'), heads.map(t => h('span', { class: 'label-m muted' }, t)), h('span'),
        S.doc[coll].map(x => [
          h('button', { class: 'id-chip st', title: '改 id（會更新引用）', onclick: () => renameItem(coll, x.id) }, x.id),
          cells(x), iconBtn('delete', '刪除', () => removeItem(coll, x), 'sm'),
        ])),
      h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn tonal has-icon st', onclick: async () => {
        const id = await askText(`新增${n.label}`, 'id（英數、_、-）');
        if (id && await structural({ op: 'add', path: coll, value: { id } })) renderDetail(true);
      } }, svg('add'), `新增${n.label}`)));
  };
  const axes = table('axes', 'axes', ['名稱', '計入平均'], x => [
    textCell(`axes/${x.id}/name`, x.name, '名稱'),
    h('label', { class: 'switch', 'data-path': `axes/${x.id}/noAvg` },
      h('input', { type: 'checkbox', role: 'switch', 'aria-label': `${x.name} 計入平均`, checked: !x.noAvg, onchange: e => save(`axes/${x.id}/noAvg`, !e.target.checked, 0) })),
  ]);
  const stanceAxes = table('stanceAxes', 'stance', ['負向（左）', '正向（右）'], x => [
    textCell(`stanceAxes/${x.id}/left`, x.left, '負向'),
    textCell(`stanceAxes/${x.id}/right`, x.right, '正向'),
  ]);
  const rules = h('section', { class: 'card' }, h('h3', {}, ROOT.fields.rules.label), h('p', { class: 'hint body-s muted' }, ROOT.fields.rules.hint),
    linesInput('rules', S.doc.rules));
  return [h('div', { class: 'headline-s', style: 'margin-bottom:24px' }, '設定'),
    h('div', { class: 'settings' }, axes, stanceAxes, rules, themeCard())];
}

// ---------- 主題色 ----------
// 從種子色用 material-color-utilities 產生整組 MD3 色彩 token；只存在這個瀏覽器（不進 world.json）
const DEFAULT_SEED = '#D9822B';
const SEEDS = [['#D9822B', '火把'], ['#B3261E', '紅'], ['#C2185B', '洋紅'], ['#6750A4', '紫'], ['#3F51B5', '靛'], ['#1E88E5', '藍'], ['#00838F', '青'], ['#2E7D32', '綠'], ['#827717', '橄欖'], ['#6D4C41', '棕'], ['#607D8B', '灰藍']];
const seedNow = () => localStorage.getItem('cast.theme.seed') ?? DEFAULT_SEED;
async function setTheme(hex) {
  let st = document.getElementById('theme');
  if (!hex || hex.toLowerCase() === DEFAULT_SEED.toLowerCase()) {
    localStorage.removeItem('cast.theme.seed'); localStorage.removeItem('cast.theme.css'); st?.remove();
  } else {
    const css = (await import('/web/theme.js')).themeCss(hex);
    localStorage.setItem('cast.theme.seed', hex); localStorage.setItem('cast.theme.css', css);
    if (!st) { st = document.createElement('style'); st.id = 'theme'; document.head.append(st); }
    st.textContent = css;
  }
  renderDetail(true);
}
function themeCard() {
  const cur = seedNow().toLowerCase(), custom = !SEEDS.some(([x]) => x.toLowerCase() === cur);
  return h('section', { class: 'card' }, h('h3', {}, '主題色'), h('p', { class: 'hint body-s muted' }, '選一個種子色，整組 MD3 配色（深色 / 淺色）由它產生。只存在這個瀏覽器。'),
    h('div', { class: 'row' },
      SEEDS.map(([hex, name]) => h('button', { class: 'swatch st', style: `background:${hex}`, title: `${name} ${hex}`, 'aria-label': name, 'aria-pressed': String(hex.toLowerCase() === cur), onclick: () => setTheme(hex) },
        hex.toLowerCase() === cur ? svg('check') : null)),
      h('label', { class: 'swatch custom st', title: '自訂顏色', style: custom ? `background:${cur}` : null, 'aria-pressed': String(custom) },
        h('input', { type: 'color', value: cur, 'aria-label': '自訂主題色', onchange: e => setTheme(e.target.value) }), svg('add')),
      h('span', { class: 'file' }, cur),
      cur !== DEFAULT_SEED.toLowerCase() ? h('button', { class: 'btn text st', onclick: () => setTheme(null) }, '還原預設') : null));
}

// ---------- 啟動 ----------
function render(force = false) { renderRail(); renderList(); renderDetail(force); }

$('#export').onclick = exportWorld;
async function exportWorld() {
  const r = await fetch('/api/export');
  if (!r.ok) {
    const j = await r.json().catch(() => ({ error: '匯出失敗' }));
    return snack([j.error, ...(j.errors ?? []).slice(0, 4).map(e => `${e.path}：${e.msg}`)].join('\n'));
  }
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: 'world_data.js' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  snack('已匯出 world_data.js');
}
$('#undo').append(svg('undo'));
$('#undo').onclick = undo;
async function undo() {
  const r = await fetch('/api/undo', { method: 'POST' });
  const j = await r.json();
  if (!r.ok) return snack(j.error);
  await reload(); render(true); snack(`已復原（剩 ${j.left} 步）`);
}

document.addEventListener('keydown', e => {
  const typing = e.target.matches('input, textarea, select');
  if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key === 'k')) { e.preventDefault(); $('#list .search input')?.focus(); }
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !typing) { e.preventDefault(); undo(); }
  else if (e.altKey && e.key.toLowerCase() === 'n' && S.view !== 'settings') { e.preventDefault(); addItem(); }
  else if (e.key === 'Escape' && typing && e.target.closest('.search')) { e.target.value = ''; S.q = ''; renderList(); e.target.blur(); }
});

const es = new EventSource('/api/events');
es.onopen = () => $('#sync').classList.add('on');
es.onerror = () => $('#sync').classList.remove('on');
es.onmessage = e => {
  const { doc, rev } = JSON.parse(e.data);
  if (rev === S.rev) return;
  S.doc = doc; S.rev = rev;
  for (const [path, p] of pending) try { apply(S.doc, { op: 'set', path, value: p.value }); } catch {}
  render();
};

readHash();
await reload();
render(true);
