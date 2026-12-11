// 角色卡 → NPC system prompt。純函式，CLI / 瀏覽器共用。
// 結構參考 Character Card V2/V3 + Lorebook：
//   規則 → 世界（常駐 lore + 命中 keys 的 lore）→ 角色卡 → 口吻與範例 → 秘密 → 關係
import { GRADES } from './schema.js';
import { mapTags, idsOf, plainOf } from './model.js';

const grade = v => GRADES[v - 1] ?? String(v);

// {{id}} → 數字的值，{{place:名稱}} → 地點名，{{char:id}} → 角色名；未定義的引用原樣保留並記入 missing
export function expandRefs(doc, s, missing = new Set()) {
  return mapTags(s, (coll, id, m) => {
    const i = idsOf(doc, coll).indexOf(id);
    if (i < 0) { missing.add(m); return m; }
    return plainOf(coll, doc[coll][i]);
  });
}

// Lorebook 觸發：keys 為空 = 常駐；否則 context 包含任一 key（不分大小寫）
export function loreHit(entry, context) {
  if (!entry.keys.length) return 'always';
  const c = context.toLowerCase();
  return entry.keys.some(k => k && c.includes(k.toLowerCase())) ? 'keyed' : null;
}

function stanceText(doc, stance) {
  return doc.stanceAxes.map(a => {
    const v = stance[a.id] ?? 0;
    if (v === 0) return `${a.left}／${a.right}：中間`;
    return `${a.left}／${a.right}：偏${v < 0 ? a.left : a.right} ${Math.abs(v)}/5`;
  }).join('；');
}

function relLines(doc, c) {
  const name = id => { const x = doc.chars.find(y => y.id === id); return x ? `${x.name}（${x.role}）` : id; };
  const out = [];
  for (const r of doc.rels) {
    if (r.from === c.id && r.text) out.push(`對 ${name(r.to)}：${r.text}`);
    else if (r.from === c.id) out.push(`與 ${name(r.to)} 相識`);
    else if (r.to === c.id && r.dir === 'two') out.push((r.back || r.text) ? `對 ${name(r.from)}：${r.back || r.text}` : `與 ${name(r.from)} 相識`);
  }
  return out;
}

// 回傳 { text, sections, used: { lore, secrets }, missing }
export function buildPrompt(doc, charId, { context = '' } = {}) {
  const c = doc.chars.find(x => x.id === charId);
  if (!c) throw new Error(`找不到角色 ${charId}`);
  const sections = [];
  const add = (title, lines) => { const b = lines.filter(Boolean); if (b.length) sections.push({ title, body: b.join('\n') }); };
  const used = { lore: [], secrets: [] };

  add('演出規則', doc.rules.map(r => `- ${r}`));

  const lore = [];
  for (const l of doc.lore) {
    const hit = loreHit(l, context);
    if (!hit) continue;
    used.lore.push({ id: l.id, hit });
    lore.push(`### ${l.title}\n${l.text}`);
  }
  add('世界（一般人都知道）', lore);

  const counted = doc.axes.filter(a => !a.noAvg);
  const avg = counted.length ? counted.reduce((s, a) => s + (c.stats[a.id] ?? 0), 0) / counted.length : 0;
  add(`你是 ${c.name}`, [
    `身分：${c.role}；目前在：${c.place}`,
    c.summary && `概要：${c.summary}`,
    c.persona && `性格與內在：${c.persona}`,
    c.stanceLabel && `立場：${c.stanceLabel}`,
    `立場傾向：${stanceText(doc, c.stance)}`,
    c.goal && `目標：${c.goal}`,
    c.flaw && `弱點：${c.flaw}`,
    c.likes.length && `喜歡：${c.likes.join('、')}`,
    c.dislikes.length && `討厭：${c.dislikes.join('、')}`,
    `能力（E- 最低 … C 普通 … S+ 超凡）：${doc.axes.map(a => `${a.name} ${grade(c.stats[a.id])}`).join('、')}；平均約 ${grade(Math.round(avg))}`,
    c.notes && `補充：${c.notes}`,
  ]);

  add('說話方式', [
    c.voice,
    c.examples.length && `範例台詞：\n${c.examples.map(e => `「${e}」`).join('\n')}`,
  ]);

  const secrets = c.knows.map(id => doc.secrets.find(s => s.id === id)).filter(Boolean);
  used.secrets = secrets.map(s => s.id);
  add('只有你和少數人知道的事', [
    ...secrets.map(s => `- ${s.text}`),
    secrets.length && c.guard && `守密方式：${c.guard}`,
  ]);

  add('你與其他人的關係', relLines(doc, c).map(l => `- ${l}`));

  const missing = new Set();
  for (const s of sections) s.body = expandRefs(doc, s.body, missing);
  const text = sections.map(s => `## ${s.title}\n${s.body}`).join('\n\n');
  return { text, sections, used, missing: [...missing] };
}

// 文件同步：<!--n:id-->舊值<!--/n--> → 新值
export function syncNumbers(doc, md) {
  const missing = new Set();
  const out = md.replace(/<!--n:([A-Za-z0-9_-]+)-->([\s\S]*?)<!--\/n-->/g, (m, id) => {
    const n = doc.numbers.find(x => x.id === id);
    if (!n) { missing.add(id); return m; }
    return `<!--n:${id}-->${n.value}<!--/n-->`;
  });
  return { out, missing: [...missing] };
}
