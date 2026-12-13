// 唯一的資料定義。CLI 驗證、網頁表單、`cast schema` 都從這裡讀。
// 純 JS，不依賴 Node，瀏覽器直接 import。

export const GRADES = ['F','E-','E','E+','D-','D','D+','C-','C','C+','B-','B','B+','A-','A','A+','S-','S','S+'];
export const STAT_MIN = 0, STAT_MAX = 18, STAT_DEFAULT = 8;
export const STANCE_MIN = -5, STANCE_MAX = 5;
export const ID_RE = /^[A-Za-z0-9_-]+$/;

// ---- 欄位建構 ----
// prompt: 該欄位是否進入 NPC 提示（文件用；實際組裝見 prompt.js）
const text = (label, o = {}) => ({ type: 'text', label, ...o });
const long = (label, o = {}) => ({ type: 'longtext', label, ...o });
const tags = (label, o = {}) => ({ type: 'tags', label, ...o });      // 短字串 chips
const lines = (label, o = {}) => ({ type: 'lines', label, ...o });    // 多行字串清單
const select = (label, options, o = {}) => ({ type: 'select', label, options, ...o });
const ref = (label, to, o = {}) => ({ type: 'ref', label, to, ...o });
const refs = (label, to, o = {}) => ({ type: 'refs', label, to, ...o });
const int = (label, min, max, o = {}) => ({ type: 'int', label, min, max, ...o });
const num = (label, o = {}) => ({ type: 'number', label, ...o });
const bool = (label, o = {}) => ({ type: 'bool', label, ...o });
const stats = (label, o = {}) => ({ type: 'stats', label, keysFrom: 'axes', min: STAT_MIN, max: STAT_MAX, ...o });
const stance = (label, o = {}) => ({ type: 'stance', label, keysFrom: 'stanceAxes', min: STANCE_MIN, max: STANCE_MAX, ...o });
const id = (o = {}) => ({ type: 'id', label: 'ID', ...o });
const obj = (fields, o = {}) => ({ type: 'object', fields, ...o });
const list = (label, item, o = {}) => ({ type: 'list', label, item, ...o });

const SYS_FIELDS = {
  max_stamina: num('最大精力', { default: 100 }),
  speed: num('速度', { default: 10 }),
  attack: num('攻擊', { default: 10 }),
  defense: num('防禦', { default: 5 }),
  lucky: num('幸運', { default: 5 }),
  knowledge: num('知識', { default: 5 }),
};

const CHAR = obj({
  id: id(),
  code: text('代號', { hint: '列表頭像用，1～2 字' }),
  name: text('名字'),
  role: text('身分'),
  place: ref('所在地', 'places'),
  summary: long('概要', { hint: '外人看得到的樣子' }),
  persona: long('個性', { hint: '當下的判斷習慣、反應方式、追求與弱點；不寫回憶或預設對話' }),
  voice: long('口吻', { hint: '說話習慣、用詞、語速、口頭禪' }),
  examples: lines('範例台詞', { hint: '一行一句，對應 mes_example' }),
  stance: stance('立場'),
  stats: stats('能力'),
  sys: obj(SYS_FIELDS, { label: '系統基礎屬性', prompt: false }),
  knows: refs('知道的秘密', 'secrets'),
  guard: long('守密方式', { hint: '對秘密的態度：何時、對誰、用什麼代價才會說' }),
  devNotes: long('設計備註（不進提示）', { prompt: false }),
}, { title: 'name', subtitle: 'role', avatar: 'code' });

const PART = obj({
  id: id(),
  name: text('部位'),
  hp: text('HP', { default: '100', hint: '可填數字或變數（例：100、{{id}}）' }),
  core: bool('核心部位', { hint: '摧毀即擊敗' }),
  actions: tags('對應行動'),
  loot: refs('戰利品', 'items'),
}, { title: 'name' });

const MOB = obj({
  id: id(),
  name: text('名稱'),
  cat: select('分類', ['敵對生物', '中立生物', '路人']),
  region: text('出沒區域'),
  time: select('時段', ['白晝', '黑夜', '不限']),
  rarity: select('稀有度', ['常見', '少見', '罕見']),
  group: text('群體數量', { hint: '例：3–6' }),
  summary: long('概要'),
  notes: long('備註'),
  min: stats('能力下限'),
  max: stats('能力上限'),
  sysMin: obj(SYS_FIELDS, { label: '系統屬性下限', prompt: false }),
  sysMax: obj(SYS_FIELDS, { label: '系統屬性上限', prompt: false }),
  behavior: long('行為邏輯', { hint: '無距離邏輯：依自身部位與目標部位決定目標偏好與撤退條件' }),
  parts: list('身體部位', PART),
}, { title: 'name', subtitle: 'cat' });

const ITEM = obj({
  id: id(),
  name: text('名稱'),
  kind: select('分類', ['素材', '裝備', '消耗']),
  weight: num('重量', { default: 1 }),
  slot: select('掛載部位', ['', 'head', 'body', 'mainhand', 'offhand', 'finger', 'legs'], {
    labels: { '': '不可裝備', head: 'head', body: 'body', mainhand: 'mainhand', offhand: 'offhand', finger: 'finger', legs: 'legs' },
  }),
  attack: num('攻擊加成', { default: 0 }),
  defense: num('防禦加成', { default: 0 }),
  speed: num('速度加成', { default: 0 }),
  stamina: num('精力回復', { default: 0 }),
  note: long('備註'),
}, { title: 'name', subtitle: 'kind' });

const REL = obj({
  id: id(),
  from: ref('從', 'chars'),
  to: ref('到', 'chars'),
  dir: select('方向', ['one', 'two'], { labels: { one: '單向', two: '雙向' } }),
  text: long('from 對 to'),
  back: long('to 對 from', { hint: '雙向且留空 = 同上' }),
});

const LORE = obj({
  id: id(),
  title: text('標題'),
  text: long('內容'),
  keys: tags('觸發關鍵字', { hint: '留空 = 每次都放進提示；有值 = 對話命中才放（Lorebook）' }),
}, { title: 'title' });

const SECRET = obj({
  id: id(),
  title: text('標題', { hint: '只給編輯器顯示' }),
  text: long('內容'),
}, { title: 'title' });

// 地圖：地點是節點，路線是有向邊（from → to），距離用來算最短路徑
const ROUTE = obj({
  id: id(),
  from: ref('起點', 'places'),
  to: ref('終點', 'places'),
  dist: text('距離', { default: '1', hint: '大於 0；可填數字或變數（例：1、{{id}}）' }),
  note: long('備註', { hint: '路況、交通方式等' }),
});

const PLACE = obj({
  id: id({ allowSpaces: true, hint: '地點名稱；角色、路線與文字引用以此為準' }),
  description: long('說明'),
}, { title: 'id' });

const SCENE = obj({
  id: id(),
  title: text('場景名稱'),
  place: ref('地點', 'places'),
  people: refs('參與人物', 'chars'),
  background: long('事發背景', { hint: '只記錄進入場景時已發生、會影響當下的事' }),
  dialogue: long('對話情境', { hint: '寫談話焦點、立場與張力，不預寫台詞；實際對戲交給 LLM，已發生對話由對話紀錄補入' }),
}, { title: 'title', subtitle: 'place' });

const NUMBER = obj({
  id: id(),
  label: text('說明'),
  value: num('值'),
  unit: text('單位'),
}, { title: 'label' });

const AXIS = obj({ id: id(), name: text('名稱'), noAvg: bool('不計入平均') }, { title: 'name' });
const STANCE_AXIS = obj({ id: id(), left: text('負向（左）'), right: text('正向（右）') }, { title: 'left' });

export const ROOT = obj({
  chars: list('角色', CHAR, { icon: 'person' }),
  mobs: list('生物', MOB, { icon: 'pets' }),
  items: list('物品', ITEM, { icon: 'tag', hint: '裝備、消耗品與戰利品；生物部位的 loot 引用這裡' }),
  rels: list('關係', REL, { icon: 'hub' }),
  routes: list('地圖', ROUTE, { icon: 'map', hint: '地點之間的路線與距離' }),
  scenes: list('場景', SCENE, { icon: 'menu_book', hint: '記錄地點、參與人物、事發背景與對話情境；不預寫台詞' }),
  lore: list('世界觀', LORE, { icon: 'menu_book', hint: '一般人知道的設定' }),
  secrets: list('秘密', SECRET, { icon: 'key', hint: '只有 knows 包含它的角色會拿到' }),
  numbers: list('數字', NUMBER, { icon: 'tag', hint: '文字中用 {{id}} 引用，地點 {{place:名稱}}、角色 {{char:id}}、生物 {{mob:id}}，輸入 {{ 可挑選；文件用 <!--n:id-->值<!--/n-->' }),
  axes: list('能力軸', AXIS, { group: 'settings' }),
  stanceAxes: list('立場軸', STANCE_AXIS, { group: 'settings' }),
  places: list('地點', PLACE, { group: 'routes' }), // 在地圖頁管理
  rules: list('演出規則', long('規則'), { group: 'settings', hint: '每條都放進所有 NPC 提示的最前面' }),
});

// 依路徑段取得 schema 節點。段可以是 id、index 或欄位名。
export function schemaAt(segs) {
  let n = ROOT;
  for (const s of segs) {
    if (!n) return null;
    if (n.type === 'object') n = n.fields[s];
    else if (n.type === 'list') n = n.item;
    else if (n.type === 'stats' || n.type === 'stance') n = { type: 'int', label: s, min: n.min, max: n.max };
    else if (n.type === 'tags' || n.type === 'lines' || n.type === 'refs') n = { type: 'text', label: s };
    else return null;
  }
  return n;
}

// 新項目的預設值。doc 用來補 stats / stance 的鍵。
export function defaultFor(n, doc) {
  switch (n.type) {
    case 'object': return Object.fromEntries(Object.entries(n.fields).map(([k, f]) => [k, defaultFor(f, doc)]));
    case 'list': case 'tags': case 'lines': case 'refs': return [];
    case 'int': return n.default ?? n.min ?? 0;
    case 'number': return n.default ?? 0;
    case 'bool': return false;
    case 'select': return n.options[0];
    case 'ref': { const x = doc?.[n.to]?.[0]; return (x && typeof x === 'object' ? x.id : x) ?? ''; }
    case 'stats': return Object.fromEntries((doc?.[n.keysFrom] ?? []).map(a => [a.id, STAT_DEFAULT]));
    case 'stance': return Object.fromEntries((doc?.[n.keysFrom] ?? []).map(a => [a.id, 0]));
    default: return n.default ?? '';
  }
}

// 哪些欄位引用哪個集合：rename / rm 時用來更新或檢查引用。
// 回傳 [{coll, sub?, field, kind}]，kind: ref | refs | keys
export function refFields(target) {
  const out = [];
  for (const [coll, ln] of Object.entries(ROOT.fields)) {
    if (ln.item.type !== 'object') continue;
    for (const [field, f] of Object.entries(ln.item.fields)) {
      if ((f.type === 'ref' || f.type === 'refs') && f.to === target) out.push({ coll, field, kind: f.type });
      if ((f.type === 'stats' || f.type === 'stance') && f.keysFrom === target) out.push({ coll, field, kind: 'keys' });
      if (f.type === 'list' && f.item.type === 'object') {
        for (const [sf, sfDef] of Object.entries(f.item.fields)) {
          if ((sfDef.type === 'ref' || sfDef.type === 'refs') && sfDef.to === target)
            out.push({ coll, sub: field, field: sf, kind: sfDef.type });
        }
      }
    }
  }
  return out;
}

// 給 `cast schema` 與 agent 看的精簡描述
export function describe(n = ROOT) {
  switch (n.type) {
    case 'object': return Object.fromEntries(Object.entries(n.fields).map(([k, f]) => [k, describe(f)]));
    case 'list': return [describe(n.item)];
    default: {
      let s = n.type;
      if (n.options) s += `(${n.options.join('|')})`;
      if (n.to) s += `→${n.to}`;
      if (n.keysFrom) s += `{${n.keysFrom}: ${n.min}..${n.max}}`;
      if (n.min !== undefined && n.type === 'int') s += ` ${n.min}..${n.max}`;
      if (n.prompt === false) s += ' [不進提示]';
      return `${s} — ${n.label}${n.hint ? '：' + n.hint : ''}`;
    }
  }
}
