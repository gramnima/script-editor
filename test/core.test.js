const test = require('node:test');
const assert = require('node:assert');
const Core = require('../js/core.js');
const sample = require('../js/sample.js');

function mini() {
  const p = Core.newProject('測試');
  const alice = Core.newEntity('character', '艾莉絲', { role: 'pc', player: '小明' });
  const bob = Core.newEntity('character', '鮑伯', { role: 'pc' });
  const king = Core.newEntity('character', '國王');
  const sword = Core.newEntity('item', '王者之劍');
  p.entities.push(alice, bob, king, sword);
  return { p, alice, bob, king, sword };
}

test('rename propagates to links, display links and block headers', () => {
  const { p, alice, king } = mini();
  king.body = '[[艾莉絲]] 是 [[艾莉絲|那個女孩]]\n:::only [[艾莉絲]]\n秘密\n:::\n:::not 艾莉絲, 鮑伯\nx\n:::';
  const n = Core.renameEntity(p, alice.id, '愛麗絲');
  assert.strictEqual(n, 1);
  assert.match(king.body, /\[\[愛麗絲\]\] 是 \[\[愛麗絲\|那個女孩\]\]/);
  assert.match(king.body, /:::only \[\[愛麗絲\]\]/);
  assert.match(king.body, /:::not 愛麗絲, 鮑伯/);
});

test('filterText respects gm/only/not and nesting', () => {
  const { p, alice, bob } = mini();
  const idx = Core.buildIndex(p);
  const t = 'A\n:::gm\nG\n:::\n:::only [[艾莉絲]]\nS\n:::gm\nN\n:::\n:::\n:::not [[艾莉絲]]\nX\n:::\nZ';
  const forA = Core.filterText(t, alice.id, idx);
  const forB = Core.filterText(t, bob.id, idx);
  assert.deepStrictEqual(forA.split('\n'), ['A', ':::secret', 'S', ':::', 'Z']);
  assert.deepStrictEqual(forB.split('\n'), ['A', 'X', 'Z']);
  assert.strictEqual(Core.filterText(t, 'gm', idx), t);
});

test('handout only includes visible entities and parts', () => {
  const { p, alice, bob, king, sword } = mini();
  king.visibility = { mode: 'public', who: [] };
  king.fields.push({ key: '真名', value: '暗影王', vis: { mode: 'gm' } });
  king.fields.push({ key: '頭銜', value: '北境之王', vis: { mode: 'inherit' } });
  sword.visibility = { mode: 'some', who: [alice.id] };
  bob.relations.push({ target: alice.id, label: '暗戀', note: '', vis: { mode: 'gm' } });
  bob.relations.push({ target: alice.id, label: '戰友', note: '', vis: { mode: 'some', who: [alice.id] } });
  const a = Core.handoutMarkdown(p, alice.id);
  assert.match(a, /王者之劍/);
  assert.match(a, /北境之王/);
  assert.doesNotMatch(a, /暗影王/);
  assert.doesNotMatch(a, /暗戀/);
  assert.match(a, /戰友/);
  const b = Core.handoutMarkdown(p, bob.id);
  assert.doesNotMatch(b, /王者之劍/);
});

test('setKnows syncs visibility', () => {
  const { alice, bob, sword } = mini();
  Core.setKnows(sword, alice.id, true);
  assert.deepStrictEqual(sword.visibility, { mode: 'some', who: [alice.id] });
  Core.setKnows(sword, alice.id, false);
  assert.strictEqual(sword.visibility.mode, 'gm');
  sword.visibility = { mode: 'public', who: [] };
  Core.setKnows(sword, alice.id, false, [alice.id, bob.id]);
  assert.deepStrictEqual(sword.visibility, { mode: 'some', who: [bob.id] });
});

test('delete cleans structured references', () => {
  const { p, alice, sword } = mini();
  sword.visibility = { mode: 'some', who: [alice.id] };
  sword.relations.push({ target: alice.id, label: 'owner' });
  Core.deleteEntity(p, alice.id);
  assert.deepStrictEqual(sword.visibility.who, []);
  assert.strictEqual(sword.relations.length, 0);
});

test('check finds broken links, duplicates and bad blocks', () => {
  const { p, king } = mini();
  king.body = '[[不存在]]\n:::only [[誰]]\nx';
  p.entities.push(Core.newEntity('item', '國王'));
  const msgs = Core.check(p).map((i) => i.msg).join('\n');
  assert.match(msgs, /不存在/);
  assert.match(msgs, /重複/);
  assert.match(msgs, /誰/);
  assert.match(msgs, /沒有用 ::: 結尾/);
});

test('rollTable respects weights and nests tables', () => {
  const p = Core.newProject();
  const loot = Core.newEntity('table', '寶物', { rows: [{ weight: 1, text: '{2d1+3} 金幣' }] });
  const room = Core.newEntity('table', '房間', { rows: [{ weight: 0, text: '不會出現' }, { weight: 5, text: '寶箱：[[寶物]]' }] });
  p.entities.push(loot, room);
  const r = Core.rollTable(p, room.id, () => 0.5);
  assert.strictEqual(r.text, '寶箱：〔5 金幣〕');
  assert.strictEqual(r.steps.length, 2);
  assert.deepStrictEqual(Core.tableRanges(room).map((x) => x[0]), ['—', '1–5']);
});

test('markdown renders blocks, links and escapes html', () => {
  const html = Core.renderMarkdown('# T\n:::gm\n<b>x</b> [[A]]\n:::\n- a\n- b', { link: (n, d) => `<a>${d}</a>` });
  assert.match(html, /<h1>T<\/h1>/);
  assert.match(html, /blk-gm/);
  assert.match(html, /&lt;b&gt;/);
  assert.match(html, /<a>A<\/a>/);
  assert.match(html, /<ul><li>a<\/li>|<ul>\n<li>a/);
});

test('sample project is consistent (no errors) and generates handouts', () => {
  const p = Core.normalizeProject(JSON.parse(JSON.stringify(sample.build(Core))));
  const errs = Core.check(p).filter((i) => i.level === 'error');
  assert.deepStrictEqual(errs, []);
  const PCs = Core.pcs(p);
  assert.ok(PCs.length >= 2);
  const hs = PCs.map((pc) => Core.handoutMarkdown(p, pc.id));
  assert.notStrictEqual(hs[0], hs[1]);
  // 每個 PC 都看不到 GM 區塊內容
  for (const h of hs) assert.doesNotMatch(h, /GM 備註/);
});

test('only-block in hidden entity reaches the named PC only', () => {
  const { p, alice, bob, king } = mini();
  king.visibility = { mode: 'gm', who: [] };
  king.summary = '國王摘要';
  king.body = '公開以外的文字\n:::only [[艾莉絲]]\n艾莉絲的秘密\n:::\n:::gm\n:::only [[艾莉絲]]\n不該出現\n:::\n:::';
  const idx = Core.buildIndex(p);
  assert.strictEqual(Core.partialText(king, bob.id, idx), '');
  const a = Core.handoutMarkdown(p, alice.id);
  assert.match(a, /艾莉絲的秘密/);
  assert.doesNotMatch(a, /國王摘要|公開以外|不該出現/);
  assert.doesNotMatch(Core.handoutMarkdown(p, bob.id), /國王/);
});

test('map: pins respect visibility, links, delete and normalize', () => {
  const { p, alice, bob, king } = mini();
  const m = Core.newEntity('map', '王城', { visibility: { mode: 'public', who: [] } });
  p.entities.push(m);
  Core.setCell(m, 0, 0, '#');
  assert.strictEqual(m.grid.cells[0], '#');
  m.pins.push({ x: 1, y: 1, target: king.id, label: '王座', vis: { mode: 'inherit' } });
  m.pins.push({ x: 2, y: 2, target: null, label: '密道', vis: { mode: 'some', who: [alice.id] } });
  const idx = Core.buildIndex(p);
  assert.strictEqual(Core.visiblePins(m, alice.id).length, 2);
  assert.strictEqual(Core.visiblePins(m, bob.id).length, 1);
  assert.ok(Core.outgoing(p, idx).get(m.id).has(king.id));
  assert.doesNotMatch(Core.entityToMarkdown(p, m, bob.id, idx), /密道/);
  assert.match(Core.handoutHtml(p, alice.id), /<svg class="map-svg"[\s\S]*密道/);
  Core.resizeGrid(m, 2, 2);
  assert.strictEqual(m.pins.length, 1);
  assert.strictEqual(m.grid.cells.length, 4);
  Core.deleteEntity(p, king.id);
  assert.strictEqual(m.pins[0].target, null);
  const n = Core.normalizeProject(JSON.parse(JSON.stringify({ entities: [{ type: 'map', name: 'x', grid: { w: 3, h: 2, cells: '#?' } }] })));
  assert.strictEqual(n.entities[0].grid.cells, '#.....');
});

test('map flow mode: node/edge visibility, markdown, normalize', () => {
  const { p, alice, bob, king } = mini();
  const m = Core.newEntity('map', '地城', { visibility: { mode: 'public', who: [] }, mode: 'flow' });
  p.entities.push(m);
  m.nodes.push({ id: 'a', x: 0, y: 0, label: '入口', vis: { mode: 'inherit' } });
  m.nodes.push({ id: 'b', x: 200, y: 0, target: king.id, label: '', vis: { mode: 'inherit' } });
  m.nodes.push({ id: 'c', x: 200, y: 100, label: '寶庫', vis: { mode: 'some', who: [alice.id] } });
  m.edges.push({ id: 'e1', from: 'a', to: 'b', label: '走廊' }, { id: 'e2', from: 'b', to: 'c', label: '暗門' });
  const idx = Core.buildIndex(p);
  assert.strictEqual(Core.visibleFlow(m, bob.id).edges.length, 1);
  const md = Core.entityToMarkdown(p, m, bob.id, idx);
  assert.match(md, /入口 → \[\[國王\]\]（走廊）/);
  assert.doesNotMatch(md, /寶庫|暗門/);
  assert.match(Core.handoutHtml(p, alice.id), /flow-svg[\s\S]*寶庫/);
  assert.ok(Core.outgoing(p, idx).get(m.id).has(king.id));
  const n = Core.normalizeProject(JSON.parse(JSON.stringify({ entities: [Object.assign({}, m, { edges: [...m.edges, { id: 'x', from: 'a', to: 'zz' }] })] })));
  assert.strictEqual(n.entities[0].edges.length, 2);
});
