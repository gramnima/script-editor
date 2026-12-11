/* 範例劇本：沉沒之塔（roguelike 爬塔 one-shot） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sample = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function build(Core) {
    const p = Core.newProject('沉沒之塔');
    Object.assign(p.meta, {
      author: '範例',
      system: '任意輕量規則（d20 / d6 皆可）',
      players: '3 人＋GM，約 4 小時',
      synopsis: '一座每晚沉入灰燼之海、每天清晨重新浮起的高塔。每次進入，塔內的房間都會重新排列。三位各懷鬼胎的冒險者必須在日落前登頂。',
    });
    const E = {};
    const add = (key, type, name, extra) => { E[key] = Core.newEntity(type, name, extra); p.entities.push(E[key]); return E[key]; };
    const pub = { mode: 'public', who: [] };
    const gm = { mode: 'gm', who: [] };
    const some = (...keys) => ({ mode: 'some', who: keys.map((k) => E[k].id) });

    // 先建立角色（後面的可見性需要 id）
    add('raven', 'character', '瑞文', { role: 'pc', player: '玩家 A', tags: ['盜賊'] });
    add('selene', 'character', '瑟琳', { role: 'pc', player: '玩家 B', tags: ['祭司'] });
    add('karl', 'character', '卡爾', { role: 'pc', player: '玩家 C', tags: ['傭兵'] });
    add('isa', 'character', '大主教伊薩', { aliases: ['伊薩'], tags: ['反派'] });
    add('mo', 'character', '老莫', { tags: ['嚮導'] });

    add('world', 'world', '灰燼紀元', {
      visibility: pub,
      summary: '太陽熄滅後的第三百年，世界被一片會流動的灰燼之海覆蓋。',
      body: [
        '# 概要',
        '三百年前，「最後的日出」之後太陽便不再升起。取而代之的是天頂一顆蒼白的**灰月**。',
        '大地被灰燼之海覆蓋，人們住在高地與浮橋上，以 [[灰燼教團]] 配給的「餘火」取暖。',
        '',
        '# 常識',
        '- 灰燼之海會吞噬生物的記憶，被淹沒超過一刻鐘的人會忘記自己的名字。',
        '- [[沉沒之塔]] 每晚沉沒、每天清晨浮起，傳說塔頂藏著 [[灰燼之心]]。',
        '',
        ':::gm',
        'GM 備註：太陽並沒有熄滅，而是被封印在 [[灰燼之心]] 之中。[[大主教伊薩]] 知道真相，並靠餘火的配給控制人民。',
        ':::',
      ].join('\n'),
    });
    add('magic', 'world', '餘火與記憶', {
      visibility: pub,
      summary: '這個世界的「魔法」：燃燒記憶換取力量。',
      body: [
        '施法者可以燃燒一段記憶，換取一次奇蹟。燃燒的記憶越珍貴，效果越強。',
        '',
        '| 燃燒的記憶 | 效果 |',
        '|---|---|',
        '| 昨天的午餐 | 點亮一根蠟燭 |',
        '| 一位朋友的長相 | 治癒重傷 |',
        '| 自己的名字 | 改變一個事實 |',
        '',
        ':::only [[瑟琳]]',
        '你曾經燒掉過「母親的聲音」。你不記得換來了什麼。',
        ':::',
      ].join('\n'),
    });

    add('tower', 'location', '沉沒之塔', {
      visibility: pub,
      summary: '每晚沉入灰燼之海的高塔，共七層，每次進入房間都會重新排列。',
      body: [
        '塔身由黑曜石砌成，表面布滿被灰燼磨平的浮雕。',
        '',
        '進入塔內時，每一層由 GM 擲 [[塔層房間]] 三次決定房間。',
        '',
        ':::not [[卡爾]]',
        '你注意到入口上方的浮雕：一個人捧著一顆發光的心臟——與教團的徽記一模一樣。',
        ':::',
        '',
        ':::gm',
        '日落時若 PC 還在塔中，所有人進行意志檢定，失敗者遺失一段記憶（由玩家選擇）。',
        ':::',
      ].join('\n'),
      fields: [
        { key: '層數', value: '7', vis: { mode: 'inherit' } },
        { key: '時限', value: '日出到日落（約 12 個「回合」）', vis: { mode: 'inherit' } },
        { key: '真相', value: '塔是一座巨大的封印裝置，[[灰燼之心]] 是它的鎖。', vis: gm },
      ],
    });
    add('camp', 'location', '塔下營地', {
      visibility: pub,
      summary: '塔腳下的浮橋營地，冒險者與拾荒者在此聚集。',
      body: '由 [[老莫]] 經營的帳篷是唯一的補給點。\n\n:::gm\n營地裡有兩名 [[灰燼教團]] 的密探在監視所有入塔者。\n:::',
    });
    add('sanctum', 'location', '塔頂聖所', {
      visibility: gm,
      summary: '第七層，[[灰燼之心]] 所在。',
      body: '圓形大廳，中央是一個漂浮的、冷卻中的心臟。[[大主教伊薩]] 會在這裡等待 PC。\n\n:::only [[瑟琳]]\n（這個地點對其他人仍是秘密，但你的劇本會收到這段）\n你在夢裡見過一個圓形大廳，中央懸浮著一顆跳動的金色心臟。\n:::',
    });

    add('order', 'faction', '灰燼教團', {
      visibility: pub,
      summary: '掌管餘火配給的宗教組織，實質上統治著所有聚落。',
      body: '教團的徽記是「捧著發光心臟的雙手」。\n\n:::gm\n教團高層知道太陽被封印的真相。他們需要有人把 [[灰燼之心]] 從塔中帶出——因為教團的人進不了塔。\n:::\n\n:::only [[卡爾]]\n你是教團秘密雇用的傭兵，任務是確保 [[灰燼之心]] 被交給 [[大主教伊薩]]。\n:::',
    });
    add('guild', 'faction', '拾荒者公會', {
      visibility: some('raven'),
      summary: '專門從灰燼之海打撈遺物的地下組織。',
      body: '公會懷疑教團在說謊，希望找到太陽的真相。[[瑞文]] 是公會成員。',
    });

    add('heart', 'item', '灰燼之心', {
      visibility: pub,
      summary: '傳說中藏在塔頂的寶物，據說能讓擁有者得到永恆的餘火。',
      fields: [
        { key: '外觀', value: '拳頭大小，摸起來是溫的', vis: { mode: 'inherit' } },
        { key: '真正的效果', value: '打碎它會讓太陽重新升起，但所有人都會失去最近一年的記憶。', vis: gm },
      ],
    });
    add('map', 'item', '褪色地圖', {
      visibility: some('raven'),
      summary: '公會給你的地圖，畫著塔的第一層——但房間位置似乎和你聽說的不同。',
      body: '地圖背面寫著：「**不要相信教團的人。**」',
    });

    add('dream', 'clue', '瑟琳的夢', {
      visibility: some('selene'),
      summary: '你連續七晚夢見同一個場景。',
      body: '一顆巨大的、金色的心臟在黑暗中跳動。有人在你耳邊說：「打碎它。」\n\n:::gm\n說話的是被封印的太陽本身。\n:::',
    });
    add('ledger', 'clue', '教團的帳本', {
      visibility: gm,
      summary: '可在第三層找到。記載了教團「回收」的記憶數量。',
      body: '帳本證明教團以餘火交換人民的記憶，並把記憶當作燃料儲存在塔中。',
    });

    add('s1', 'scene', '開場：塔下營地', {
      visibility: pub,
      summary: '清晨，塔從灰燼之海中浮起。三人在營地相遇。',
      body: [
        '[[老莫]] 告訴你們：今天是一百年來塔浮得最高的一天，是登頂的最好機會。',
        '',
        ':::gm',
        '- 讓每位玩家用一句話介紹自己的角色。',
        '- [[老莫]] 會免費給每個人一支火把，並偷偷提醒 [[瑞文]]：「小心穿灰袍的人。」',
        ':::',
      ].join('\n'),
      relations: [],
    });
    add('s2', 'scene', '塔內探索', {
      visibility: gm,
      summary: '核心 roguelike 迴圈：每層擲房間、遭遇、戰利品。',
      body: '1. 每層擲 [[塔層房間]] 三次，讓玩家選擇路線。\n2. 進入房間時擲 [[遭遇]]。\n3. 戰鬥或探索成功後擲 [[戰利品]]。\n4. 每過一層，時限推進 {1d2} 回合。',
    });
    add('s3', 'scene', '最終對決：塔頂', {
      visibility: gm,
      summary: '在 [[塔頂聖所]] 面對 [[大主教伊薩]]，決定 [[灰燼之心]] 的命運。',
      body: '可能的結局：\n- 交給伊薩：教團統治延續。[[卡爾]] 拿到報酬。\n- 打碎：太陽升起，所有人失去一年的記憶。\n- 帶走：成為新的「教團」。',
    });

    add('rooms', 'table', '塔層房間', {
      dice: '1d10', visibility: gm,
      rows: [
        { weight: 3, text: '淹水迴廊：灰燼及膝，移動減半' },
        { weight: 2, text: '記憶圖書館：書架上的書是別人的回憶' },
        { weight: 2, text: '倒懸禮拜堂：重力相反。藏有 [[戰利品]]' },
        { weight: 2, text: '守衛室：[[遭遇]]' },
        { weight: 1, text: '休息點：可恢復 {1d6} 點生命' },
      ],
    });
    add('enc', 'table', '遭遇', {
      dice: '1d6', visibility: gm,
      rows: [
        { weight: 2, text: '{1d4} 隻灰燼蟲' },
        { weight: 2, text: '失憶的冒險者（可能是前一批入塔者）' },
        { weight: 1, text: '教團密探 ×{1d2}' },
        { weight: 1, text: '記憶之影：模仿一位 PC 最珍貴的記憶' },
      ],
    });
    add('loot', 'table', '戰利品', {
      dice: '1d8', visibility: gm,
      rows: [
        { weight: 3, text: '{2d6} 枚餘火碎片' },
        { weight: 2, text: '一瓶「別人的記憶」' },
        { weight: 2, text: '火把 ×{1d3}' },
        { weight: 1, text: '[[教團的帳本]] 的其中一頁' },
      ],
    });

    add('flow', 'note', '跑團流程', {
      summary: '給 GM 的時間分配建議。',
      body: '1. [[開場：塔下營地]]（20 分鐘）\n2. [[塔內探索]]（2.5 小時）\n3. [[最終對決：塔頂]]（1 小時）\n\n:::gm\nGM 備註：如果時間不夠，直接讓第五層通往塔頂。\n:::',
    });

    // 角色卡
    Object.assign(E.raven, {
      summary: '拾荒者公會的盜賊，沉默寡言，左手是義肢。',
      body: [
        '# 背景',
        '你在灰燼之海上長大，十二歲時被 [[拾荒者公會]] 收留。你的左手在一次打撈中被灰燼「吃掉」了。',
        '',
        '# 你的目標',
        '- 找到太陽熄滅的真相，交給公會。',
        '- 不要讓 [[灰燼之心]] 落入 [[灰燼教團]] 手中。',
        '',
        ':::gm',
        'GM 備註：瑞文的義肢是用教團的技術做的，靠近 [[灰燼之心]] 時會發熱。',
        ':::',
      ].join('\n'),
      fields: [
        { key: '職業', value: '盜賊', vis: { mode: 'inherit' } },
        { key: '外貌', value: '灰色短髮、左手金屬義肢', vis: pub },
        { key: '持有物', value: '[[褪色地圖]]、撬鎖工具', vis: { mode: 'inherit' } },
      ],
      visibility: some('raven'),
    });
    Object.assign(E.selene, {
      summary: '流浪祭司，被夢境引導來到塔下。',
      body: '# 背景\n你曾是 [[灰燼教團]] 的見習祭司，因為質疑配給制度而被逐出。\n\n# 你的目標\n- 弄清楚 [[瑟琳的夢]] 的意義。\n- 保護其他人不被塔吞噬記憶。',
      fields: [
        { key: '職業', value: '祭司', vis: { mode: 'inherit' } },
        { key: '外貌', value: '白袍、眼睛蒙著布條', vis: pub },
      ],
      visibility: some('selene'),
    });
    Object.assign(E.karl, {
      summary: '經驗豐富的傭兵，笑容可掬，什麼都願意做——只要價錢對。',
      body: '# 背景\n你在北方戰線打過十年仗。現在你只為錢工作。\n\n# 你的目標\n- 把 [[灰燼之心]] 交給 [[大主教伊薩]]，拿到報酬（一年份的餘火）。\n- 不要讓其他人發現你的雇主。',
      fields: [
        { key: '職業', value: '傭兵', vis: { mode: 'inherit' } },
        { key: '外貌', value: '高大、臉上有燒傷疤痕', vis: pub },
        { key: '雇主', value: '[[大主教伊薩]]', vis: { mode: 'inherit' } },
      ],
      visibility: some('karl'),
    });
    Object.assign(E.isa, {
      visibility: some('karl'),
      summary: '灰燼教團的大主教，溫和而疲憊的老人。',
      body: '他看起來真心相信自己在拯救世界。\n\n:::gm\n伊薩已經燒掉了自己所有的記憶，只剩下「必須守住秘密」這一個念頭。\n:::',
    });
    Object.assign(E.mo, {
      visibility: pub,
      summary: '營地的嚮導，獨眼老人，據說進過塔十三次。',
      body: ':::gm\n老莫其實是三十年前唯一從塔頂生還的人，他燒掉了關於塔頂的記憶。\n:::',
    });

    // 結構化關係（會自動顯示在對方頁面，並依可見性進入劇本）
    const rel = (from, to, label, note, vis) => E[from].relations.push({ target: E[to].id, label, note: note || '', vis: vis || { mode: 'inherit' } });
    rel('raven', 'mo', '舊識', '老莫曾經救過你一命。');
    rel('raven', 'guild', '成員');
    rel('karl', 'isa', '雇主', '報酬：一年份的餘火。');
    rel('selene', 'order', '前成員', '被逐出教團。');
    rel('mo', 'raven', '照顧', '把瑞文當孫子看待。', some('raven'));
    rel('isa', 'karl', '雇用', '伊薩打算事成後滅口。', gm);
    rel('isa', 'order', '領袖', '', pub);
    rel('s1', 'camp', '地點', '', pub);
    rel('s3', 'sanctum', '地點');

    return p;
  }

  return { build };
});
