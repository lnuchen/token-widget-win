# 給 Claude：在這台 Windows 電腦上安裝 Token Widget

這個倉庫是 Token Widget 的 Windows 版：貼在螢幕右側的小工具，顯示 Claude 與 GPT 訂閱額度的百分比。使用者請你安裝時，照下面做。功能與設計說明在 [README.md](README.md)。

## 先知道三件事

1. **這個版本是在 Mac 上寫和測試的，還沒有在任何 Windows 電腦上跑過。** 邏輯測試全過，但視窗行為（全螢幕時隱藏、不在工作列、點穿、透明）只有在這裡才能確認。裝完後的確認與回報是這次工作的一部分，不是可有可無。
2. **使用者的兩個硬性要求**：玩全螢幕遊戲時它不能出現；它要像工具而不是 app（沒有工作列按鈕、不在 Alt+Tab、不搶鍵盤焦點）。任何修改都不能破壞這兩點。
3. **不要讀取任何帳號憑證、cookie 或 token。** 額度只透過官方的 `claude` 與 `codex` 指令取得（見 `src/quota.js`），不要改成別的來源，也不要自己發明 API。

## 安裝步驟（PowerShell）

以下指令還沒有在 Windows 上實際跑過，遇到錯誤就照錯誤訊息處理，不要硬重試。

### 1. 檢查需要的東西

```powershell
git --version
node --version     # 需要 22 以上
claude --version
codex --version
```

- 沒有 Node.js：先問使用者，同意後用 `winget install OpenJS.NodeJS.LTS` 安裝，再開新的終端機。
- 沒有 `claude` 或 `codex`，或還沒登入：小工具仍可安裝，只是那個服務會顯示「未安裝 CLI」或「未登入」。登入要使用者自己做（`claude auth login`、`codex login`），你不要代為輸入帳號密碼。

### 2. 取得原始碼並建置

如果目前的資料夾已經是這個倉庫，跳過 `git clone`。

```powershell
git clone https://github.com/lnuchen/token-widget-win.git
cd token-widget-win
npm ci
npm test
npm run build -- --no-zip
```

- 倉庫是私人的，`git clone` 時 Git 會開瀏覽器請使用者登入 GitHub，這一步由使用者完成。
- `npm test` 應該是 38 項全過。有失敗就先停下來回報，不要帶著失敗繼續安裝。
- 建置結果在 `dist\TokenWidget\`，裡面有 `TokenWidget.exe`。

### 3. 放到固定位置並啟動

```powershell
$dest = "$env:LOCALAPPDATA\Programs\TokenWidget"
Get-Process TokenWidget -ErrorAction SilentlyContinue | Stop-Process   # 只在更新舊版時需要
robocopy dist\TokenWidget $dest /MIR /NFL /NDL /NJH /NJS
Start-Process "$dest\TokenWidget.exe"
```

- `robocopy` 的結束代碼小於 8 都算成功（1 表示有複製檔案）。
- 第一次啟動會自己登記開機自動啟動，不需要另外設定。
- 執行檔沒有數位簽章。如果 Windows 跳出「Windows 已保護您的電腦」，請使用者按「其他資訊」→「仍要執行」。

## 裝完後確認

### 你自己能查的

```powershell
Get-Process TokenWidget                                    # 有在執行
Get-Content "$env:APPDATA\Token Widget\settings.json"      # 設定檔已建立
Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"   # 有一項指向 TokenWidget.exe
```

想看程式自己的回報，可以在倉庫資料夾執行 `npx electron scripts/smoke.js`：它不顯示視窗，實際跑一輪後印出一份 JSON（視窗屬性、讀到的額度、錯誤訊息）。這會透過官方 CLI 讀使用者的真實額度，屬於正常用途。

### 要請使用者親眼看的

請使用者照 README「還沒在 Windows 上驗證的部分」的清單逐項看，並把結果記下來。最重要的兩項：

- 進入全螢幕遊戲後小工具消失，離開後回來（獨佔全螢幕與無邊框視窗各試一次）。
- 工作列上沒有它的按鈕，Alt+Tab 裡沒有它，點它的時候原本的視窗不會失去焦點。

## 有問題時先看哪裡

| 現象 | 先看 |
| --- | --- |
| 小工具周圍是黑色方塊而不是透明，或動畫不順 | 用 `TokenWidget.exe --gpu` 啟動試試（預設關閉顯示卡加速，見 `src/main.js`） |
| 全螢幕時沒有隱藏，或不該隱藏時隱藏了 | `src/fullscreen.js` 的 `isFullscreen` 與 `watcher`；規則的測試在 `test/core.test.js` |
| 系統匣選單出現「無法偵測全螢幕」 | koffi 沒載入：確認 `dist\TokenWidget\resources\app\node_modules\@koromix\koffi-win32-x64` 存在 |
| 數字讀不到，或讀取時閃出黑色命令視窗 | `src/quota.js` 的 `locate`（找指令）與 `ask`（執行指令） |
| 展開後點不到後面的視窗，或展開收起會閃 | `src/main.js` 的 `expand`／`shrink` 與 `interactive` 處理 |

要看執行時的錯誤訊息，在倉庫資料夾用 `npm start` 直接執行（先結束已安裝的那一份，程式只允許同時執行一個）。

## 修改時的規矩

- 先寫會失敗的測試，再改程式；改完 `npm test` 要全過。
- 改完要重新建置並重做「放到固定位置並啟動」，使用者用的是 `%LOCALAPPDATA%\Programs\TokenWidget` 那一份。
- 提交或推送到 GitHub 之前先問使用者。
- 回報時把「實際在這台電腦上看到的」和「推測的」分開寫。
