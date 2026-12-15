# 給 agent

收到導演對戲要求時先讀 [DIRECTOR.md](DIRECTOR.md). 由導演使用 cast play 調度, 每個角色使用獨立且不繼承導演上下文的 subagent. 角色只取得自己的 play actor 輸出.

資料在 `data/world.json`, **只透過 `cast` CLI 修改**, 不要直接編輯 JSON: CLI 會驗證, 維護引用, 留快照 (可 `undo`), 開著的網頁編輯器也會即時收到變更.

```bash
node bin/cast.js schema            # 先看欄位定義
node bin/cast.js ls chars          # id 與名字
node bin/cast.js get chars/a       # 一律輸出 JSON
node bin/cast.js set chars/a/voice "話少, 句尾常停頓"
node bin/cast.js patch chars/a '{"summary":"...","guard":"..."}'
node bin/cast.js add rels '{"from":"a","to":"g","dir":"one","text":"..."}'
node bin/cast.js mv secrets/s1 sunDecay    # 改 id, 引用一起改
node bin/cast.js check                     # exit 1 = 有錯
node bin/cast.js prompt a --context "晚上有狼嗎"
node bin/cast.js add regions '{"id":"村莊","description":"河谷旁的小聚落"}' # 區域與說明
node bin/cast.js add routes '{"from":"村莊","to":"城市","dist":"10"}' # 有向路線 (from -> to)
node bin/cast.js path 村莊 城市            # 最短路徑 {dist, regions, routes}
node bin/cast.js export --out ../ZPqkM4WA0s3D/data/world_data.js # 匯出 ES module (GENERATED - DO NOT EDIT)
node bin/cast.js set chars/a/dev_notes "常去 {{region:城市}} 找 {{char:g}}" # 文字引用; 改名自動跟著改, 刪除時換成純文字
```

- 寫入失敗會輸出 `{"ok":false,"error":...,"errors":[{path,msg}]}` 並以 exit 1 結束, 檔案不會被改動.
- 路徑用 `/` 分隔, 清單項目用 id 定位: `mobs/m1/parts/<id>/loot`.
- 距離與部位 HP 支援 `{{id}}` 引用 (`numbers` 集合).
- 程式碼規範: 寫碼前先讀 [ARCHITECTURE.md](ARCHITECTURE.md) 與 [STATUS.md](STATUS.md), 維持 Allman 大括號, `snake_case`, 分號 `;` 與 ASCII 標點; 修改程式後執行 `pnpm test` (`node scripts/arch_test.mjs`) 驗證架構邊界.
