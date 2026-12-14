# 導演對戲

在 script-editor 執行. 導演是當前調度 agent, 使用宿主的 subagent 工具. cast 負責存檔與裁決, 不會啟動模型. 演出名稱限英數字, - 和 _.

## 開場

```bash
node bin/cast.js ls scenes
node bin/cast.js play start take_1 scene_id Codex
node bin/cast.js play status take_1
node bin/cast.js play actor take_1 a
```

- start 需要現有場景 id 和導演名稱. 導演先讀場景, 人物, 關係及設定. scene.background 和 dialogue 只供導演看. 不預寫台詞或保證情節達成.
- 導演用 event 交代可見開場和在場者, 用 brief 分發個別記憶. 正式演出先檢查各角色 prompt, 避免角色卡本身夾帶不應得知的資訊.
- 每人第一次被輪詢時才 spawn_agent, fork_turns="none". 只傳該次 play actor 的輸出, 指示角色不用工具, 僅回 JSON. 保留角色與 agent id 對應, 後續用 followup_task 喚醒同一人. 不提供整份場景, 導演紀錄, 世界檔或他人回覆.
- actor 會依據角色卡, 已知秘密, 關係和可感知歷史建立提示. history.self 是自己的提案, 以實際公開片段為準. 歷史含自己的心聲, 可用於中斷後重建角色. 角色可說謊, 猜錯或隱瞞. 不應把角色說法自動當成事實.

## 每次只處理一人

1. 導演依專注程度, stats, 關係, 談話內容及現場反應決定輪詢順序. 一次只索取一份回覆. 將角色回覆加上 type=reply 和 id, 可加 parts, audience 和 note 記錄導演決策. 用收到的 revision 送 step. 過期則重新輪詢.
2. SPEAK 只公布第一段, 預設依標點切割. 導演可指定 parts, 串接必須等於原話. 每段後重新決定詢問哪些人. 沒有人插話就送 next. 插話時停止舊輪詢, 舊台詞未公開部分作廢. 原角色下次收到 interrupted_after, 自行決定是否重提.
3. WAIT 可保持沉默, ACT 只做動作. behavior 可附在其他動作上. LEAVE 退出, BREAK 立即結束全場. 導演可以用 event 推進時間或引入事件.
4. finished 獨立於動作. 感知新事件會撤銷之前的同意. 沒有待續台詞與待審問題且所有在場者都同意才自然結束. 沉默不可代替同意. 若暫停, 保留未完狀態.
5. step 回傳的 status 只有導演能看. end 為 break 或 consensus 後停止. 用 script 取正式劇本, log 取導演紀錄.

PowerShell 範例, 每次以最新 revision 替換數字. stdin 使用 UTF-8.

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
'{"type":"event","text":"兩人在村口碰面."}' | node bin/cast.js play step take_1 0 -
'{"type":"reply","id":"a","action":"SPEAK","speech":"等等. 你看那邊.","parts":["等等. ","你看那邊."],"finished":false}' | node bin/cast.js play step take_1 1 -
'{"type":"next"}' | node bin/cast.js play step take_1 2 -
node bin/cast.js play script take_1
node bin/cast.js play log take_1
```

## 設定與歷史

- event 和 reply 的 audience 預設全場. 指定角色 id 陣列可限制感知, 發言者仍知道自己的行為. brief 和 condition 預設無人知道, 指定 audience 才加入其記憶. 兩者都不刊入劇本.
- 角色用 WAIT 加非空 request 暫停演出. 導演先查既有資料, 用 review 回覆. text 只給提問者. fact 可另記客觀事實, note 記審核理由. 需要其他人知道時另外 brief.
- decision 選 known (已有設定), detail (臨場細節), proposal (人物補充待合併), condition (遊戲開始後才可能成立的前提), deny (不採用). 核心世界規則和重大秘密交作者裁定, 未定前保留 request. 均不自動回寫世界檔.
- 預設 A. 用 condition 記錄前置條件後繼續當前演出. 有創作價值時才用 B. 導演評估人物關係, 新面向, 後續事件或世界觀揭露, 記錄理由. 從最早可能影響角色的事件之前分支, 保留前 N 筆事件. 在新分支加入另一條 condition 或重新 review. 每人另開無繼承的 agent, 只讀新分支 actor.
- 每場存於世界檔旁 plays/ 下, 包含世界快照與私人紀錄. 不對外分享. 預設 data/plays/ 已忽略 Git. 分享劇本只輸出 script.

```json
{"type":"reply","id":"a","action":"WAIT","finished":false,"request":"我上次見過他嗎?"}
{"type":"review","decision":"condition","fact":"兩人在村口見過","text":"你記得在村口見過他."}
{"type":"brief","audience":["a"],"text":"你只看過他的背影."}
```

```powershell
node bin/cast.js play fork take_1 take_2 0 "初次相遇會改變對方的信任"
'{"type":"condition","text":"兩人從未見面"}' | node bin/cast.js play step take_2 0 -
```
