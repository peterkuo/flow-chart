# flow-chart 專案規則

此為獨立的 GitHub Pages Web App（9 人陪審團公投榜 #058：**流程圖繪製器 Flow Chart**），位於 `C:\projects\webApp\flow-chart`。先讀相鄰的 `../webapp-kit/AGENTS.md` 及其共用章節；無法存取時，讀 [完整規則快照](docs/WEBAPP-RULES.md)。用繁體中文溝通。

- 每次施工先依共用開工流程檢查規範更新，再依序讀本專案的 `README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`（必先讀完第一、二層且不擅改真人原話與憲法）、`docs/RIGHTS.md` 與 Git 工作區；預設嚴格隔離不讀其他專案。
- 版號格式維持 `version.js` 為 `const RELEASE = 'v001';`，頁首顯示 **`v001 · Beta`**（純文字不帶可點擊連結，緊接 `by TaiOne`）。
- 100% 純前端靜態網頁（零後端、免登入、零廣告、無外部執行期 CDN、無大型 WASM/AI 模型），所有資料僅存於本機 `localStorage`（`flow-chart.diagrams.v1`、`flow-chart.language`）並提供一鍵 JSON 備份／匯入。
- 開發期與 Beta 期提供完整英文（`en`）與繁體中文（`zh-TW`）雙語 UI，其餘 16 語系共用說明外殼已齊全、並已填妥 `tools/directory-names.json` 18 語系公開名稱；正式轉正移除 `Beta` 標記前須補齊全 18 語系畫布 UI 字串並通過 Persona QA。
- App 交付內容修改後執行 `node tools/prepare-preview.mjs` 準備版號與 `offline.html`，跑 `node --test tools/verify.mjs` 與共用庫 `stability-lint.mjs` / `stability-smoke.mjs` 驗證。
- 本專案為新 App 首發 GH 單線解耦交付：本機驗收與首次 `git commit` 後，由常駐窗口「GH 發布員」單線排隊建倉、啟用 Pages 與投遞 `directory-queue`。
