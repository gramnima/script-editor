# ARCHITECTURE

本文件定義 `script-editor` 的硬性架構邊界, 依賴方向與編碼規格.

## 1. 目標分層與單向依賴圖 (DAG)

依賴方向嚴格單向, 禁止反向或循環匯入:

```text
src/schema/  ->  src/core/  ->  src/io/  ->  bin/ & web/ & tools/
```

各層職責如下:

- `src/schema/` (`types.js`, `world.js`):
  - 唯一的資料結構定義源, 負責欄位建構, 路徑查表, 預設值與任意深度引用掃描.
  - 嚴禁依賴 `src/core/`, `src/io/`, Node 內建模組或瀏覽器全域物件.
- `src/core/` (`path.js`, `tags.js`, `refs.js`, `validate.js`, `ops.js`, `graph.js`, `prompt.js`, `export.js`):
  - 純邏輯層, 供 CLI 與網頁編輯器共用: 路徑解析, 統一 `Map<k, v>` 變數展開與重寫, 任意深度引用連動, 嚴格 schema 驗證, 狀態異動 op, 有向最短路徑, 離線對戲 prompt 組裝, 單向 ES module 匯出.
  - 嚴禁存取 Node 內建模組 (`node:*`, `process`) 或瀏覽器全域物件 (`window`, `document`, `localStorage`, `sessionStorage`, `location`, `fetch`, `EventSource`).
- `src/io/` (`store.js`, `server.js`):
  - Node 檔案與 HTTP 配接層. `store.js` 為 `data/world.json` 唯一寫入者, 負責讀取, 呼叫驗證後原子寫入與快照管理. `server.js` 提供 API, SSE 與靜態檔白名單 (僅放行 `web/`, `src/schema/`, `src/core/`, 阻擋 `src/io/`).
- `bin/` (`cast.js`):
  - CLI 入口, 只做參數解析並分派至 `src/io/` 與 `src/core/`. 不可引用 `web/`.
- `web/` (`core/`, `ui/`, `views/`, `app.js`):
  - 原生 ES module 網頁編輯器, 不經建置工具. 透過 View Registry (`web/views/registry.js`) 掛載各頁客製介面, 僅透過 HTTP API 與 `src/io/server.js` 溝通, 不可直接匯入 `src/io/` 或 `bin/`.

## 2. 硬性架構不變量 (Hard Invariants)

1. 嚴格讀寫, 禁止靜默遷移:
   - `read_world()` 與 `commit_op()` 不做執行期自動欄位補值 (`upgrade()`). Schema 變更一律透過一次性遷移腳本處理並交由 git 控管.
2. 單檔規模與職責上限:
   - 單一檔案上限為 `400` 行 (`web/theme.js` 為 `esbuild` 打包例外, 不列入檢查).
3. 全 ASCII 標點與風格對齊:
   - `.md`, `.js`, `.mjs` 檔案一律使用 `snake_case`, Allman 大括號, 分號 `;` 與 ASCII 標點 (`data/*.json` 為使用者資料, 不檢查標點).
4. 跨 Repo 單向匯出邊界:
   - 本 repo 透過 `cast export` 或 `GET /api/export` 產出帶 `// GENERATED - DO NOT EDIT` 檔頭的 ES module, 保留 `{{id}}` 變數原樣, 提供遊戲端 `ZPqkM4WA0s3D/data/` 唯讀匯入.

## 3. 地圖與區域

- `src/schema/world.js` 定義 `regions` 與 `routes`. 角色及場景的 `region` 引用區域 ID. 生物的 `region` 仍為出沒範圍描述.
- `src/core/graph.js` 計算入口到入口的時數, 每段加總起點區域的 `traversal` 和有向路線的 `dist`. 兩者可為 0 或引用數字變數. 終點區域的穿越時間留到離開時才計算.
- `cast migrate-regions` 僅供舊版 `places` 執行一次. `scripts/migrate_regions.mjs` 轉換資料, `store.js` 驗證並保留舊檔在 `.world.json.history/`. 新版復原使用獨立的 `.world.json.regions.history/`.
