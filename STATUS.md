# STATUS

跨 session 人機交接文件. 僅保留當前狀態, 待辦清單與關鍵決策.

## 1. 目前階段 (Current Stage)

- `script-editor` 已完成全專案架構重構: 分層為 `src/schema/ -> src/core/ -> src/io/ -> bin/ & web/`, 並套用 `snake_case` + Allman + ASCII 標點與靜態邊界檢查 (`pnpm test`).
- `data/world.json` 已完成 v2 遷移 (`stance_axes`, `dev_notes`, `no_avg`, `sys_min`, `sys_max`, 刪除 `chars.examples`, `CHAR.region` 可選且清除 `"不固定"`, `CHAR.sys` 改用單一負重上限 `max_weight`).

- 地圖已遷移為 12 個區域與 15 條有向路線. cast path 回傳 {dist, regions, routes}. 編輯器只匯出區域與路線定義. 單局節點由遊戲端持有.

## 2. 進行中與待辦清單 (Active Backlog)

1. 補齊 `data/world.json` 內容:
   - 由作者補齊其餘 13 條目前只有單條的反向有向路線 (`routes`).
   - 依需要填入 `numbers` 變數與 `scenes` 離線對戲場景.
   - 調整 `chars[].sys` 與 `mobs[].sys_min` / `sys_max` 的系統屬性實際平衡數值.
2. 跨 Repo 匯出:
   - 待遊戲端 `ZPqkM4WA0s3D` 完成 v1.1 資料表準備後, 執行 `node bin/cast.js export --out ../ZPqkM4WA0s3D/data/world_data.js`.

## 3. 關鍵架構決策紀錄 (ADR-lite)

- `2026-12-14` | 移除執行期 `upgrade()`, 改為嚴格 `validate_doc()` + 一次性遷移腳本 | 原因: 避免讀寫時靜默補值掩蓋檔案缺漏, 並清除半相容歷史快照.
- `2026-12-14` | `ROUTE` 全數改為單向邊 (`from -> to`) 並將 `dist` 改為支援 `{{id}}` 的字串 | 原因: 對齊順逆流等不對稱路線與地圖變數需求.
- `2026-12-14` | `CHAR.sys` 採單一 `max_weight` 負重上限 (不另設 `bag_slots`), `CHAR.region` 支援空值 | 原因: 簡化背包限制並移除假地點 `"不固定"`.
- `2026-12-14` | 統一採用 `scripts/arch_test.mjs` 靜態邊界測試 (`pnpm test`), 不建立單元測試 | 原因: 與 `ZPqkM4WA0s3D` 工程標準一致.
