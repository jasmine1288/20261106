# Daylight 行程管理

一個以繁體中文製作的響應式行程管理網頁。前端為靜態 HTML、CSS、JavaScript，可部署在 GitHub Pages；Firebase 尚未設定時會使用瀏覽器本機儲存，方便先試用畫面與基本操作。

## 功能

- 月曆與行程清單，可新增、編輯、刪除、標記完成。
- 行程分類、地點、備註、搜尋與狀態篩選。
- Google 登入、依使用者隔離的 Firestore 行程資料。
- Gemini 行程小幫手：讀取目前行程提供建議，不會替使用者直接修改行程。
- 桌機與手機版排版。

## 本機試用

請用本機 HTTP 伺服器開啟網站，因為 JavaScript 使用 ES modules。進入此資料夾後執行：

```sh
npx serve .
```

再開啟終端機顯示的網址。沒有填入 Firebase 設定時，新增的資料會留在目前瀏覽器的 `localStorage`。初次啟動會放入幾筆當日示範行程，可編輯或刪除。

## 接上 Firebase

1. 在 Firebase Console 建立專案並新增 Web App。
2. 啟用 **Authentication > Sign-in method > Google**。
3. 建立 **Cloud Firestore** 資料庫，於 Authentication 的授權網域加入本機測試網址與 GitHub Pages 網域。
4. 將 Web App 的 `apiKey`、`authDomain`、`projectId`、`appId` 填入 `firebase-config.js`。Firebase Web config 會出現在瀏覽器，安全邊界應由 Firebase Authentication、Firestore Rules 與 App Check 建立；不要把服務帳戶私鑰或 Gemini API key 放在前端。
5. 將 `firestore.rules` 內容部署到 Firestore Rules。此規則只允許已登入使用者讀寫自己的 `users/{uid}/events` 路徑。
6. 在 Firebase AI Logic 啟用 Gemini Developer API，依 Firebase Console 指引設定 App Check，再把 reCAPTCHA Enterprise 網站金鑰填入 `firebase-config.js` 的 `appCheckSiteKey`，並重新載入網站。AI 小幫手會使用 Firebase AI Logic 的 `gemini-2.5-flash` 模型。`appCheckSiteKey` 留白時，AI 小幫手只使用本機行程提示，不會將行程送至雲端。

Firebase 官方 Web SDK 透過 CDN 載入，因此無需建置工具。此做法適合靜態展示和課堂專題；上線前請依 Firebase Console 中目前提供的模型與 App Check 設定檢查 AI 功能。

## 發佈至 GitHub Pages

將 `index.html`、`styles.css`、`app.js`、`firebase-config.js`、`firestore.rules` 與此說明提交至 GitHub repository，在 **Settings > Pages** 選擇部署分支與根目錄。部署後記得將該 Pages 網域加入 Firebase Authentication 授權網域。

## 專題對照

| 文件主題 | 本專案對應 |
| --- | --- |
| GitHub Pages 前端 | 靜態 `index.html`、`styles.css`、`app.js` |
| Google 登入 | Firebase Authentication Google Provider |
| Firestore 資料庫 | 每位使用者自己的 `users/{uid}/events` 集合 |
| AI API | Firebase AI Logic Gemini 行程小幫手 |
| 測試與微調 | 提供行動版版面、空狀態、錯誤提示與本機示範資料 |

LINE 登入在附件中列為可選，因此本版先完成主要的 Google 登入流程。
