# cast editor

導演與獨立角色 subagent 的對戲操作見 [DIRECTOR.md](DIRECTOR.md). 使用 `node bin/cast.js play` 管理演出, 劇本和歷史分支.

角色卡與世界觀編輯器. 開發期由 "導演 + 角色卡 + LLM" 離線對戲預生成劇情, 這裡負責維護世界資料, 組裝 NPC system prompt, 並單向匯出給遊戲端.

```bash
node bin/cast.js serve        # http://127.0.0.1:4170
node bin/cast.js help         # CLI (給 agent, 見 AGENTS.md)
pnpm test                     # 架構邊界檢查 (scripts/arch_test.mjs)
```

需要 Node 20 以上, 沒有任何執行期相依套件.

## 結構

| 檔案 / 目錄 | 內容 |
|---|---|
| `src/schema/` | 唯一的資料定義 (`types.js`, `world.js`); 表單, 驗證, `cast schema` 都由它產生 |
| `src/core/` | 純邏輯層 (`path.js`, `tags.js`, `refs.js`, `validate.js`, `ops.js`, `graph.js`, `prompt.js`, `export.js`) |
| `src/io/` | Node 檔案寫入與 HTTP/SSE 伺服器 (`store.js`, `server.js`) |
| `bin/cast.js` | CLI 入口 |
| `web/` | 原生 ES module MD3 介面 (View Registry 架構, 見 `web/views/registry.js`) |

## 網頁操作

- `/` 或 `Ctrl+K`: 搜尋 (全文)
- `Alt+N`: 新增
- `Ctrl+Z` (不在輸入框時): 復原
- 標題下的 id chip: 改 id, 所有引用一起更新
- 頂欄 "匯出" 按鈕: 下載帶 `// GENERATED - DO NOT EDIT` 檔頭的 `world_data.js`
- 角色的 "提示預覽" 分頁: 可選場景與輸入模擬對話, 預覽命中的 lore 與完整離線對戲 prompt

## 提示組裝順序

演出規則 -> 世界 (常駐 lore, 加上 keys 命中的 lore) -> 當下場景 (若有指定) -> 角色卡 -> 說話方式 -> 角色知道的秘密與守密方式 -> 關係.
`dev_notes`, `sys`, `sys_min`, `sys_max` 不會放進提示.

## 快照

每次寫入前, 舊版本會存到 `data/.world.json.history/`, 最多保留 200 份. 連續輸入同一個欄位, 間隔在 3 秒內的, 只留一份快照.
