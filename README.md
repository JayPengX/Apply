<p align="center">
  <img src="docs/icons/icon-192.png" width="96" height="96" alt="">
</p>

<h1 align="center">大學選系</h1>

<p align="center">
  <b>我的成績，能去哪些系？</b><br>
  <a href="https://jaypengx.com/apply/"><b>jaypengx.com/apply</b></a> · 116 學年度，個人申請＋分發入學
</p>

<p align="center">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-no_framework-F7DF1E?logo=javascript&logoColor=000"> <img alt="PWA" src="https://img.shields.io/badge/PWA-works_offline-5A0FC8?logo=pwa&logoColor=fff"> <img alt="Python" src="https://img.shields.io/badge/Python-official_data-3776AB?logo=python&logoColor=fff"> <img alt="Tests" src="https://img.shields.io/badge/Tests-node_--test_%2B_Playwright-339933?logo=nodedotjs&logoColor=fff"> <img alt="License" src="https://img.shields.io/badge/License-MIT-blue">
</p>

給 116 學年度（2027 年入學）考生的選系工具：填上學測或模考成績，就看得到 2,240 個申請校系和 1,777 個分發系組，哪些有把握、哪些差一點，還能排志願、練考古題。免費，不用帳號。

*In English: a free tool for Taiwan's 2027 university admissions. Enter your exam scores and see which of 2,240 programmes you can realistically get into, build your list of six, and practise with five years of past papers. The app is in Chinese.*

<p align="center">
  <img src="screenshots/apply-1.webp" width="30%" alt="校系：幾個系有把握、差一點、很難">
  <img src="screenshots/apply-2.webp" width="30%" alt="一個學群的系：去年幾分、你幾分、差多少">
  <img src="screenshots/apply-3.webp" width="30%" alt="練習：先練哪一科，讓最多系變得有機會">
</p>

## 功能

- **校系：我能去哪？** 每個系都說清楚決定它的那一關：去年幾分、你幾分、差多少。照學群、學校或全部看，可以用地區、面試、考科篩選。
- **兩條路都看得到：** 同一個系，個人申請和分發入學各自的機會，還有「哪條路適合我？」。
- **模考也能用：** 選翰林哪一次模考，五標自動帶入，換算成學測級分再比；每次模考的進退步也看得到。
- **志願：我要報哪 6 個？** 檢查撞期、同校限制和保底，列出二階要準備什麼、學習歷程還缺什麼，做成一張可以分享的報告。
- **練習：我該讀什麼？** 先告訴你哪一科多考幾級分最有用，再直接練。111–115 年學測和分科共 72 份考卷，可以選科出題或模擬考，錯題自動收進錯題本。用 iPad 可以**像真的考試**：真的題本和答題卷，用 Apple Pencil 寫，計時，交卷後連手寫一起批改。
- **興趣測驗：** 48 題、約 5 分鐘，算出 RIASEC 興趣代碼，符合的學群排前面。
- **Orbit AI：** 升學顧問讀你的報告回答問題，也能照大考中心的評分原則批改非選擇題（要登入 Orbit Pass，按了才送出）。
- **AI 助理也能用：** 在 Claude 等 AI 接上 Orbit Pass，就能問「我能上哪些南部公立的法律系」、記模考、排志願、出考古題考你。
- **不用網路也能用：** 打開一次之後，沒有網路也看得到校系；考古題打開過才下載。
- **資料留在你這裡：** 存在你自己的瀏覽器；想在別台裝置接著用，再登入 Orbit Pass。

## 落點怎麼算

每個系只回答一個問題：**一階過得了嗎？** 拿你的級分，一關一關跟 115 學年度的最低級分比。

| 組 | 意思 |
| --- | --- |
| **有把握** | 每一關都過去年的最低 |
| **差一點** | 剛好是去年最低，或只差一點 |
| **很難** | 差不少、檢定沒過，或沒考要用的科目 |
| **沒有去年資料** | 116 換了篩選科目，或是新的系，不猜 |

- 116 的倍率或名額變了，就照大考中心的級分人數表重新換算門檻。
- 這是一階能不能過的估計，不是錄取機率。

完整規則和每一種例外：**[GUIDE.md › 落點怎麼判斷](GUIDE.md#落點怎麼判斷)**。

## 資料來源

全部來自官方公開資料：大學甄選入學委員會（校系分則、一階篩選結果）、大學考試入學分發委員會（分發校系分則、最低錄取分數）、大學入學考試中心（五標、級分人數、歷屆試題）和教育部。

2026-12-01 重新下載逐欄核對，申請 2,240 頁和分發 1,777 系組都是 0 差異。每一筆的來源和檔案：**[GUIDE.md › 資料來源](GUIDE.md#資料來源)**。

## 技術

| 部分 | 用什麼 |
| --- | --- |
| 網頁 | 純 JavaScript、HTML、CSS，沒有框架；esbuild 壓縮，另外有一個檔案的離線版 [`docs/offline.html`](docs/offline.html) |
| 資料 | Python 把官方檔案整理成一份壓縮過的資料；考古題從 Word 轉成文字和 MathML，每份考卷打開才下載 |
| 登入、AI | [Orbit-Core](https://github.com/JayPengX/Orbit-Core) 的 Orbit Pass 和 Orbit AI（Cloudflare Workers） |
| 網站 | Cloudflare（靜態檔案），jaypengx.com/apply |
| 測試 | `node --test`（規則和資料）、Playwright（整個網頁，擋掉所有網路） |

## 專案結構

```
src/
├── logic.js             落點規則（瀏覽器和 Node 共用）
├── app.js, card.js      介面、報告圖
├── exam.js              考古題：練習、模擬考、計分、錯題本
├── find.js, papers.js   搜尋、成績、計分（網頁和 AI 助理共用）
├── paper.js, ink.js     像真的考試：題本、答題卷、手寫
└── index.html, styles.css
data/                    官方原始檔和整理後的資料
scripts/                 擷取、解析、核對資料，和 build
docs/                    build 好的網站（線上版就是這個資料夾）
moved/                   舊網址的轉址頁
tests/                   規則、資料、瀏覽器測試
GUIDE.md                 完整說明
RESEARCH.md              研究筆記：學生實際怎麼申請、常見的困難
```

## 開發

需要 Node.js 和 Python 3；瀏覽器測試另外需要 Playwright。

```bash
git clone https://github.com/JayPengX/Apply.git
cd Apply
npm ci
npm run build       # → dist/ 和 docs/
npm test            # 規則和資料
npm run test:e2e    # 瀏覽器
```

重做官方資料、加新一年的考古題、每年換屆：**[GUIDE.md › 開發](GUIDE.md#開發)**。

## 上線

推到 `main`，Orbit-Core 的 `apply-site.yml` 約一分鐘就把 `docs/` 放上 Cloudflare。沒有 PR，也沒有 release 分支。

## 授權

程式碼 MIT。資料來自政府與大考機構公開資訊，以各官方網站最新公告為準。考古題著作權屬大學入學考試中心，非營利使用並註明出處；興趣測驗題目和字型各有自己的授權，都不屬於本專案的 MIT 授權：**[GUIDE.md › 授權](GUIDE.md#授權)**。
