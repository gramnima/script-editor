# cast editor

角色卡與世界觀的編輯器。NPC 對話由「角色卡 + LLM」處理，這裡負責維護角色卡，並組出 system prompt。

```bash
node bin/cast.js serve        # http://127.0.0.1:4170
node bin/cast.js help         # CLI（給 agent，見 AGENTS.md）
```

需要 Node 20 以上，沒有任何相依套件。

## 結構
| 檔案 | 內容 |
|---|---|
| `src/schema.js` | 唯一的資料定義；表單、驗證、`cast schema` 都由它產生 |
| `src/model.js` | 路徑、驗證、op（set / patch / add / rm / mv / reorder）、引用維護 |
| `src/prompt.js` | 角色卡 → NPC system prompt；Lorebook 式關鍵字觸發；`{{數字}}` 展開 |
| `src/store.js` | 唯一的寫入者：讀最新檔 → 套 op → 驗證 → 快照 → atomic write |
| `src/server.js` | 靜態檔、`POST /api/op`、`POST /api/undo`、SSE `/api/events` |
| `web/` | MD3 介面（list-detail 版面）；色彩 token 由 `#D9822B` 產生 |

## 網頁操作
- `/` 或 `Ctrl+K`：搜尋（全文）
- `Alt+N`：新增
- `Ctrl+Z`（不在輸入框時）：復原
- 標題下的 id chip：改 id，所有引用一起更新
- 角色的「提示預覽」分頁：輸入模擬對話，可以看到哪些 lore 被觸發

## 提示組裝順序
演出規則 → 世界（常駐 lore，加上 keys 命中的 lore）→ 角色卡 → 說話方式與範例台詞 → 角色知道的秘密與守密方式 → 關係。
`devNotes` 不會放進提示。

## 快照
每次寫入前，舊版本會存到 `data/.world.json.history/`，最多保留 200 份。連續輸入同一個欄位、間隔在 3 秒內的，只留一份快照。
