# 場地預約系統

查看場地空檔、預約、登記鑰匙的網站。畫面放在 GitHub Pages，資料存在 Supabase，用公司的 Google 帳號登入。

## 規則

- 有空檔就能預約，不需審核，也不限制時長與提前天數。
- 同一場地的時段不會重疊，由資料庫保證；兩人同時送出只有一人成功。
- 所有預約都公開：登入的同仁看得到主題、說明、受邀者與預約人的姓名和信箱，方便協調場地。
- 預約時可以邀請與會人員：挑選登入過的同仁，或直接輸入信箱。受邀的會議會出現在對方的「我受邀的」。
- 預約會自動出現在預約人與受邀者的 Google 日曆，改時間、換場地或取消時一起更新。活動建立在寄信帳號下獨立的「場地預約」日曆，再邀請相關的人；程式看不到任何人原有的日曆。只同步啟用後建立的預約，從舊站搬來的不同步。沒有啟用時，改由預約人開啟預先填好的 Google 日曆或 Gmail 寄出邀請。
- 公告、管理辦法與通訊錄由管理員在「管理中心」維護。通訊錄可匯入 Google 通訊錄匯出的 CSV。內容只存在資料庫，不要放進這個公開的程式庫。
- 鑰匙由使用者自己登記拿走與歸還。前一位忘記歸還時，下一位登記會記為「轉交」。

## 兩種模式

`src/config.ts` 的兩個值留空時是**試用模式**：資料只存在自己的瀏覽器。填入 Supabase 的網址與 key 後就是**正式模式**。

## 啟用網站

在程式庫的 Settings → Pages，把 Source 改為「GitHub Actions」。之後每次更新 `main` 都會自動測試並發布。

## 啟用正式模式

1. 在 [Supabase](https://supabase.com/dashboard) 建立新專案。
2. 開啟 SQL Editor，執行 `supabase/schema.sql` 全部內容。
3. 指定第一位管理員（信箱用小寫，須在本人第一次登入前執行）：

   ```sql
   insert into public.initial_admins values ('您的信箱@公司網域');
   ```

4. 在 [Google Cloud](https://console.cloud.google.com/auth/clients) 建立「網頁應用程式」OAuth 用戶端，已授權的重新導向 URI 填 `https://<專案代號>.supabase.co/auth/v1/callback`。
5. 在 Supabase 的 Authentication 設定：
   - Google：啟用並填入用戶端 ID 與密鑰。
   - Email：關閉。
   - URL Configuration：Site URL 與 Redirect URLs 填網站網址。
6. 把專案網址與 publishable key 填入 `src/config.ts`，更新 `main`。

`service_role` key 與 Google 用戶端密鑰不可放進這個程式庫。

允許登入的網域在資料表 `allowed_domains`。

已經啟用的資料庫要更新時，依日期順序執行 `supabase/upgrades/` 裡還沒執行過的檔案，再更新網站。

## 自動通知信與日曆同步

預約成立、變更、取消時，由公司信箱自動寄信給預約人與與會人員。寄信程式在 `mail/`，用 Google Apps Script 執行，讀不到信箱內容。同一支程式也負責同步 Google 日曆，權限只及於它自己建立的日曆。

1. 用要寄信的 Google 帳號開啟 [Apps Script](https://script.google.com/) 新增專案，貼上 `mail/Code.gs`，並把 `mail/appsscript.json` 的內容放進專案的資訊清單。
2. 執行一次 `setup` 並同意授權，這時會建立「場地預約」日曆。執行紀錄會顯示一組驗證碼。
3. 到「管理中心 → 通知信」貼上驗證碼，按「儲存並開始寄信」。
4. 約一分鐘後，在同一頁的「Google 日曆同步」按「開始同步」。

更新 `mail/` 後要重新貼到 Apps Script；權限有增加時，要再執行一次 `setup` 並同意授權，在那之前寄信會暫停。

驗證碼是連線碼的雜湊值，外流也不能用來領信。連線碼只存在 Apps Script 的指令碼屬性。

## 開發

```sh
npm ci
npm run dev     # 本機預覽
npm test        # 資料庫規則與日期邏輯測試
npm run build
```
