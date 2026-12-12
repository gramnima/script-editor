# 給 agent

資料在 `data/world.json`，**只透過 `cast` CLI 修改**，不要直接編輯 JSON：CLI 會驗證、維護引用、留快照（可 `undo`），開著的網頁編輯器也會即時收到變更。

```bash
node bin/cast.js schema            # 先看欄位定義
node bin/cast.js ls chars          # id 與名字
node bin/cast.js get chars/a       # 一律輸出 JSON
node bin/cast.js set chars/a/voice "話少，句尾常停頓"
node bin/cast.js patch chars/a '{"goal":"…","flaw":"…"}'
node bin/cast.js add rels '{"from":"a","to":"g","dir":"one","text":"…"}'
node bin/cast.js mv secrets/s1 sunDecay    # 改 id，引用一起改
node bin/cast.js check                     # exit 1 = 有錯
node bin/cast.js prompt a --context "晚上有狼嗎"
node bin/cast.js add places '{"id":"村莊","description":"河谷旁的小聚落"}' # 地點與說明
node bin/cast.js add routes '{"from":"村莊","to":"城市","dist":10}'   # 地圖路線（地點在 places）
node bin/cast.js path 村莊 城市            # 最短路徑 {dist, places, routes}
node bin/cast.js set chars/a/notes "常去 {{place:城市}} 找 {{char:g}}"   # 文字引用；改名自動跟著改，刪除時換成純文字
```

- 寫入失敗會輸出 `{"ok":false,"error":…,"errors":[{path,msg}]}` 並以 exit 1 結束，檔案不會被改動。
- 路徑用 `/` 分隔，清單項目用 id 定位：`mobs/m1/parts/<id>/actions`。
- 數字用 `{{id}}` 引用（`numbers` 集合）；改 md 文件裡的數字用 `sync-docs`。

## 工作方式

Work in three stages, and stop for approval after each:
1. Reference: read every relevant file in full (docs, code, `src/schema.js`). Report facts with file:line, and list what was not read or is unclear. No recommendations yet.
2. Plan: write plans/<topic>.md: goal, non-goals, options with trade-offs, recommendation, extension check (for each likely future addition, how many places must change; more than one means hardcoded), behaviour that must stay unchanged, risks.
3. Act: follow the approved plan in small commits. If the plan proves wrong, stop and report.
Mark facts, judgements and guesses separately. Count and quote with tools, not memory.
