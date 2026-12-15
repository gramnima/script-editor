// Single source of truth for world.json schema. Shared by CLI, server, and web UI.
import {
    text, long, tags, select, ref, refs, num, bool, stats, stance, id, obj, list,
    schema_at, default_for, ref_fields, describe_schema
} from "./types.js";

export const GRADES = [
    "F", "E-", "E", "E+", "D-", "D", "D+", "C-", "C", "C+",
    "B-", "B", "B+", "A-", "A", "A+", "S-", "S", "S+"
];
export const STAT_MIN = 0;
export const STAT_MAX = 18;
export const STAT_DEFAULT = 8;
export const STANCE_MIN = -5;
export const STANCE_MAX = 5;
export const ID_RE = /^[A-Za-z0-9_-]+$/;

const SYS_FIELDS = {
    max_stamina: num("最大精力", { default: 100 }),
    speed: num("速度", { default: 10 }),
    attack: num("攻擊", { default: 10 }),
    defense: num("防禦", { default: 5 }),
    lucky: num("幸運", { default: 5 }),
    knowledge: num("知識", { default: 5 }),
};

const CHAR_SYS_FIELDS = {
    ...SYS_FIELDS,
    max_weight: num("負重上限", { default: 20 }),
};

const CHAR = obj({
    id: id(),
    code: text("代號", { hint: "列表頭像用, 1~2 字" }),
    name: text("名字"),
    role: text("身分"),
    region: ref("所在區域", "regions", { optional: true, hint: "留空代表無固定所在區域" }),
    summary: long("概要", { hint: "外人看得到的樣子" }),
    persona: long("個性", { hint: "當下的判斷習慣, 反應方式, 追求與弱點; 不寫回憶或預設對話" }),
    voice: long("口吻", { hint: "說話習慣, 用詞, 語速, 口頭禪" }),
    stance: stance("立場", { keys_from: "stance_axes", min: STANCE_MIN, max: STANCE_MAX }),
    stats: stats("能力", { keys_from: "axes", min: STAT_MIN, max: STAT_MAX }),
    sys: obj(CHAR_SYS_FIELDS, { label: "系統基礎屬性", prompt: false }),
    knows: refs("知道的秘密", "secrets"),
    guard: long("守密方式", { hint: "對秘密的態度: 何時, 對誰, 用什麼代價才會說" }),
    dev_notes: long("設計備註 (不進提示)", { prompt: false }),
}, { title: "name", subtitle: "role", avatar: "code" });

const PART = obj({
    id: id(),
    name: text("部位"),
    hp: text("HP", { default: "100", hint: "可填數字或變數 (例: 100, {{id}})" }),
    core: bool("核心部位", { hint: "摧毀即擊敗" }),
    actions: tags("對應行動"),
    loot: refs("戰利品", "items"),
}, { title: "name" });

const MOB = obj({
    id: id(),
    name: text("名稱"),
    cat: select("分類", ["敵對生物", "中立生物", "路人"]),
    region: text("出沒區域"),
    time: select("時段", ["白晝", "黑夜", "不限"]),
    rarity: select("稀有度", ["常見", "少見", "罕見"]),
    group: text("群體數量", { hint: "例: 3-6" }),
    summary: long("概要"),
    notes: long("備註"),
    min: stats("能力下限", { keys_from: "axes", min: STAT_MIN, max: STAT_MAX }),
    max: stats("能力上限", { keys_from: "axes", min: STAT_MIN, max: STAT_MAX }),
    sys_min: obj(SYS_FIELDS, { label: "系統屬性下限", prompt: false }),
    sys_max: obj(SYS_FIELDS, { label: "系統屬性上限", prompt: false }),
    behavior: long("行為邏輯", { hint: "無距離邏輯: 依自身部位與目標部位決定目標偏好與撤退條件" }),
    parts: list("身體部位", PART),
}, { title: "name", subtitle: "cat" });

const ITEM = obj({
    id: id(),
    name: text("名稱"),
    kind: select("分類", ["素材", "裝備", "消耗"]),
    weight: num("重量", { default: 1 }),
    slot: select("掛載部位", ["", "head", "body", "mainhand", "offhand", "finger", "legs"], {
        labels: { "": "不可裝備", head: "head", body: "body", mainhand: "mainhand", offhand: "offhand", finger: "finger", legs: "legs" },
    }),
    attack: num("攻擊加成", { default: 0 }),
    defense: num("防禦加成", { default: 0 }),
    speed: num("速度加成", { default: 0 }),
    stamina: num("精力回復", { default: 0 }),
    note: long("備註"),
}, { title: "name", subtitle: "kind" });

const REL = obj({
    id: id(),
    from: ref("從", "chars"),
    to: ref("到", "chars"),
    dir: select("方向", ["one", "two"], { labels: { one: "單向", two: "雙向" } }),
    text: long("from 對 to"),
    back: long("to 對 from", { hint: "雙向且留空 = 同上" }),
});

const LORE = obj({
    id: id(),
    title: text("標題"),
    text: long("內容"),
    keys: tags("觸發關鍵字", { hint: "留空 = 每次都放進提示; 有值 = 對話命中才放 (Lorebook)" }),
}, { title: "title" });

const SECRET = obj({
    id: id(),
    title: text("標題", { hint: "只給編輯器顯示" }),
    text: long("內容"),
}, { title: "title" });

// Directed map edge (from -> to); dist accepts numeric strings or {{id}}.
const ROUTE = obj({
    id: id(),
    from: ref("起點", "regions"),
    to: ref("終點", "regions"),
    dist: text("跨區耗時 (hr)", { default: "1", hint: "可為 0; 可填數字或變數 (例: 1, {{id}})" }),
    note: long("備註", { hint: "路況, 交通方式等" }),
});

const REGION = obj({
    id: id({ allow_spaces: true, hint: "區域名稱; 角色, 路線與文字引用以此為準" }),
    traversal: text("區內穿越耗時 (hr)", { default: "0", hint: "單點填 0. 可填非負數或 {{id}}. 從入口到出口的基準耗時." }),
    description: long("說明"),
}, { title: "id" });

const SCENE = obj({
    id: id(),
    title: text("場景名稱"),
    region: ref("區域", "regions"),
    people: refs("參與人物", "chars"),
    background: long("事發背景", { hint: "只記錄進入場景時已發生, 會影響當下的事" }),
    dialogue: long("對話情境", { hint: "寫談話焦點, 立場與張力, 不預寫台詞; 實際對戲交給 LLM, 已發生對話由對話紀錄補入" }),
}, { title: "title", subtitle: "region" });

const NUMBER = obj({
    id: id(),
    label: text("說明"),
    value: num("值"),
    unit: text("單位"),
}, { title: "label" });

const AXIS = obj({ id: id(), name: text("名稱"), no_avg: bool("不計入平均") }, { title: "name" });
const STANCE_AXIS = obj({ id: id(), left: text("負向 (左)"), right: text("正向 (右)") }, { title: "left" });

export const ROOT = obj({
    chars: list("角色", CHAR, { icon: "person" }),
    mobs: list("生物", MOB, { icon: "pets" }),
    items: list("物品", ITEM, { icon: "tag", hint: "裝備, 消耗品與戰利品; 生物部位的 loot 引用這裡" }),
    rels: list("關係", REL, { icon: "hub" }),
    routes: list("地圖", ROUTE, { icon: "map", hint: "區域穿越與跨區路線" }),
    scenes: list("場景", SCENE, { icon: "menu_book", hint: "記錄區域, 參與人物, 事發背景與對話情境; 不預寫台詞" }),
    lore: list("世界觀", LORE, { icon: "menu_book", hint: "一般人知道的設定" }),
    secrets: list("秘密", SECRET, { icon: "key", hint: "只有 knows 包含它的角色會拿到" }),
    numbers: list("數字", NUMBER, { icon: "tag", hint: "文字中用 {{id}} 引用, 區域 {{region:名稱}}, 角色 {{char:id}}, 生物 {{mob:id}}, 輸入 {{ 可挑選" }),
    axes: list("能力軸", AXIS, { group: "settings" }),
    stance_axes: list("立場軸", STANCE_AXIS, { group: "settings" }),
    regions: list("區域", REGION, { group: "routes" }),
    rules: list("演出規則", long("規則"), { group: "settings", hint: "每條都放進所有 NPC 提示的最前面" }),
});

export function world_schema_at(segs)
{
    return schema_at(ROOT, segs);
}

export function world_default_for(node, doc)
{
    return default_for(node, doc, STAT_DEFAULT);
}

export function world_ref_fields(target)
{
    return ref_fields(ROOT, target);
}

export function describe_world(node = ROOT)
{
    return describe_schema(node);
}
