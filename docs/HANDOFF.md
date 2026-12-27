# 專案交接（flow-chart）

> **狀態：本機已驗收提交，待 GH 發布員單線建倉與 Pages 發布**

## 目標與使用情境
- **產品名稱**：流程圖繪製器 Flow Chart（9 人陪審團公投榜 #058｜生產力與商業辦公）
- **對標與 80/20 核心**：針對 Lucidchart / Visio / Whimsical 免費版限 60 物件與高價訂閱痛點，提供無物件上限、拖拉標準流程圖節點、自動正交／平滑／直線連線、即時雙向 Mermaid 同步（`flowchart TD` / `LR`）及匯出 SVG / PNG / `.mmd` / JSON 備份。
- **平台與裝置**：全裝置純前端靜態網頁（桌面 `1280×800` 三欄作業區；手機 `390×844` 畫布＋底部 4 鍵大拇指熱區工具列與抽屜）。
- **目前版號**：`v001 · Beta`（`version.js` 為 `const RELEASE = 'v001';`，頁首低調顯示 `v001 · Beta` 並緊接純文字 `by TaiOne`）。

## 檔案分工、資料保存、版本與快取機制
- `index.html`、`style.css`：完整介面與無外部 URL 樣式（點狀格線以 CSS `radial-gradient` 繪製）。
- `mermaid.js`：零依賴雙向 Mermaid `flowchart` 解析／序列化、字元跳脫、3 套預設範本與階層式自動排版（支援循環圖與斷開子圖）。
- `app.js`：畫布狀態、50 步復原／重做、SVG 節點與正交／貝茲／直線路由、拖曳連線、觸控友善「連線模式」、雙擊行內文字編輯（原生 `<textarea>`，避開 iOS Safari SVG `foreignObject` 坑）、Mermaid 即時雙向同步、SVG / 2× PNG / `.mmd` / JSON 匯出匯入。
- `locales.js`：共用外殼保留 18 語系；Beta 期 UI 語系提供完整 `en` 與 `zh-TW`（選單顯示自動偵測／English／繁體中文）。
- `site.js`、`download.js`、`versions.js`、`sw.js`：依 webapp-kit 範本接好瀏覽器自動查版、安裝版手動更新（文字編輯中不強制重載）、`Ctrl+S`/`⌘S` 離線單檔下載、歷史版本按需讀取與 `/flow-chart/` GoatCounter 統計。
- 本機儲存鍵：`flow-chart.diagrams.v1`（含損毀自動修復）、`flow-chart.language`。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/icons.mjs` 產生純 Node SDF 反鋸齒自製流程圖圖示（`icons/app-180.png`、`192`、`512`）。
- `node tools/prepare-preview.mjs` 產生 `v001` 與 `offline.html`（內嵌 `version.js`、`locales.js`、`mermaid.js`、`app.js`、`style.css` 與 MIT `LICENSE`，保留意見箱連結白名單）。
- 授權：MIT License（`© 2026 TaiOne`），零第三方執行期套件或外部 CDN。

## 共用 webApps.html 與 GitHub 公開目錄狀態
- `tools/directory-names.json`：已填妥 18 語系當地自然名稱並通過 `validateDirectoryNames`。
- **Local 測試清單**：已完成 `catalog.mjs --add flow-chart` 與 `--refresh` 登記。
- **GitHub 公開目錄（webApps）與遠端倉**：**尚未建立、尚未推送、尚未投遞 `directory-queue`**（嚴守新 App 首發 GH 單線解耦規範，交由「GH 發布員」單線建倉 `peterkuo/flow-chart`、啟用 `main` 根目錄 Pages 並同步 `webApps`）。

## 預定發布規格（供 GH 發布員使用）
- **Repo / Pages 名稱**：`flow-chart`（公開 Public，分支 `main`，Pages 來源 `main` 根目錄）
- **正式網址**：`https://peterkuo.github.io/flow-chart/`
- **英文 About**：`Free offline flowchart editor with drag-and-drop shapes, smart connectors, two-way Mermaid sync, and SVG export.`
- **GoatCounter 路徑**：`/flow-chart/`（`https://taione.goatcounter.com/count`，固定標題 `flow-chart`）
- **Beta 標記**：公開清單同步加上 `Beta` 標籤。

## 本機預覽、測試與建置指令
```sh
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## 已測項目與結果、已知限制與下一步
- **自動測試（`node --test tools/verify.mjs`）**：19/19 PASS（含 18 語系外殼／雙語 `data-ui`、18 語系 `directory-names.json`、單檔 `offline.html` 與 MIT LICENSE、離線白名單、GoatCounter `/flow-chart/` 隔離、SW 更新隔離、`isEditingText` 防強制重載、零孤兒控件、`FlowMermaid` 雙向往返與循環圖解析）。
- **靜態與煙霧檢查**：`stability-lint.mjs flow-chart` 0 error(s), 0 warn(s)；`stability-smoke.mjs flow-chart` 5/5 gates PASS。
- **Edge 無頭瀏覽器 E2E 與排版 Hit-Test 驗收（已測完刪除暫存腳本）**：
  - 桌面 `1280×800`（24 控件）、手機直向 `390×844` `zh-TW`（13 控件）、手機 Mermaid 抽屜（4 控件）、手機橫向 `844×390`（13 控件）、阿拉伯文 RTL `ar`（13 控件）、德文長字 `de`（13 控件）全數 0 水平溢位、0 遮擋、0 runtime error。
  - 核心互動流程全通：7/7 預設範例（雙分支正交折線）渲染、`v001 · Beta` 與 `by TaiOne` 頁首顯示、新增節點、即時編輯節點同步 Mermaid、編輯 Mermaid 新增節點即時反映至畫布、`TD` ↔ `LR` 切換與復原、重整還原、繁中切換、SVG 實體下載、手機抽屜切換、`file://` 直開 `offline.html` 互動正常。
- **已知限制（Beta 期）**：畫布操作介面目前完整支援英文與繁體中文（其餘 16 語系共用說明外殼已齊全，轉正移除 Beta 標記前再一次補齊）；iOS/Android 實機手勢、主畫面安裝與雙指縮放待正式上線後實機複驗；`history/index.json` 為首版空陣列 `[]`。
- **下一步**：由常駐「GH 發布員」單線排隊建倉 `flow-chart`、推送 `main`、啟用 Pages、線上驗收與投遞 `directory-queue`（建議公開清單一句簡介：「免登入無物件上限的流程圖工具，拖拉節點自動連線，即時雙向同步 Mermaid 並匯出 SVG / PNG。」）。

## GitHub 發布紀錄（GH 發布員）
- **發布時間**：2026-12-26T13:52:14.008Z
- **GitHub 儲存庫**：https://github.com/peterkuo/flow-chart（Public，分支 `main`）
- **Pages 來源**：`main` 根目錄（`/`）
- **正式網址**：https://peterkuo.github.io/flow-chart/
- **發布版號**：v001
- **公關佇列**：已透過 `publish-app.mjs flow-chart --sync --queue` 投遞至 `webApps` 待合批收錄。

- 2026-12-27 (v002): 依 R105/R154 補齊 `[hidden] { display: none !important; }` / `#toast:not(:popover-open):not(.show)` 防護，`stability-lint` 0 錯誤與 `stability-smoke` 8/8 通過。
