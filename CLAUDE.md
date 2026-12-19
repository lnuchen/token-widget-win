# 給 AI 助理（Claude Code、Codex 等）：在這台 Windows 電腦上安裝 Token Widget

這個倉庫是 Token Widget 的 Windows 版：貼在螢幕右側的小工具，顯示 Claude 與 GPT 訂閱額度的百分比。使用者請你安裝時，照下面做。功能與設計說明在 [README.md](README.md)。

## 先知道三件事

1. **目前只在一台 Windows 11（x64）電腦上實際安裝過。** 建置、啟動、顯示、讀取額度在那台上可用；全螢幕遊戲時隱藏、不在 Alt+Tab 等視窗行為還沒有逐項確認。裝完後的確認與回報是這次工作的一部分，不是可有可無。
2. **使用者的兩個硬性要求**：玩全螢幕遊戲時它不能出現；它要像工具而不是 app（沒有工作列按鈕、不在 Alt+Tab、不搶鍵盤焦點）。任何修改都不能破壞這兩點。
3. **不要讀取任何帳號憑證、cookie 或 token。** 額度只透過官方的 `claude` 與 `codex` 指令取得（見 `src/quota.js`），不要改成別的來源，也不要自己發明 API。

## 安裝步驟（PowerShell）

遇到錯誤就照錯誤訊息處理，不要硬重試。

**權限**：`git clone`、`npm.cmd ci`、`npm.cmd run build` 都會下載東西，需要連網；第 3 步會寫入 `%LOCALAPPDATA%\Programs` 並啟動程式。如果你在沙箱裡執行，這些步驟要向使用者請求權限，並在沙箱外執行；尤其是啟動小工具，在沙箱裡啟動可能無法登記開機自動啟動，也可能讀不到額度。「你自己能查的」那幾項檢查同樣在沙箱外執行，否則看到的可能是另一個使用者的登錄檔。

**`npm` 被擋**：若出現「因為這個系統上已停用指令碼執行」，改用 `npm.cmd`（下面已經這樣寫）；`claude`、`codex`、`npx` 遇到同樣情況也是加上 `.cmd`。不要為此更改系統的執行原則。

### 1. 檢查需要的東西

```powershell
git --version
node --version     # 需要 22.12 以上
claude --version
codex --version
```

- 沒有 Git 或 Node.js（或 Node.js 低於 22.12）：先問使用者，並說明安裝等於接受 winget 與該套件的授權條款、過程中 Windows 可能跳出系統管理員確認。同意後只裝缺少的：

  ```powershell
  winget install -e --id Git.Git --source winget --accept-source-agreements --accept-package-agreements
  winget install -e --id OpenJS.NodeJS.LTS --source winget --accept-source-agreements --accept-package-agreements
  ```

  剛裝好時，已經開著的終端機還找不到 `git`、`node`。開新的終端機，或在之後的每個指令前先執行：

  ```powershell
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  ```
- 沒有 `claude` 或 `codex`，或還沒登入：小工具仍可安裝，只是那個服務會顯示「未安裝 CLI」或「未登入」。登入要使用者自己做（`claude auth login`、`codex login`），你不要代為輸入帳號密碼。
- 使用者只用其中一個服務時，另一個不必安裝；它的圓環會一直顯示「—」，這是正常的。
- 只裝了 Claude 或 ChatGPT／Codex 的桌面版、沒有對應的指令時，小工具讀不到額度，需要另外安裝指令版並登入。

### 2. 取得原始碼並建置

如果目前的資料夾已經是這個倉庫，跳過 `git clone`。

```powershell
git clone https://github.com/lnuchen/token-widget-win.git
cd token-widget-win
npm.cmd ci
npm.cmd test
npm.cmd run build -- --no-zip
```

- `npm test` 應該是 38 項全過。有失敗就先停下來回報，不要帶著失敗繼續安裝。
- 建置結果在 `dist\TokenWidget\`，裡面有 `TokenWidget.exe`。
- ARM 處理器的電腦（`$env:PROCESSOR_ARCHITECTURE` 是 `ARM64`）把最後一行改成 `npm.cmd run build -- arm64 --no-zip`（還沒有人試過）。

### 3. 放到固定位置並啟動

在倉庫資料夾裡，把整段當成一個指令執行：

```powershell
$dest = "$env:LOCALAPPDATA\Programs\TokenWidget"
Get-Process TokenWidget -ErrorAction SilentlyContinue | Stop-Process   # 只在更新舊版時需要
Start-Sleep 2                                                          # 等檔案解除鎖定
robocopy dist\TokenWidget $dest /MIR /NFL /NDL /NJH /NJS
if ($LASTEXITCODE -ge 8) { throw "robocopy failed: $LASTEXITCODE" }
Start-Process "$dest\TokenWidget.exe"
```

- `robocopy` 的結束代碼小於 8 都算成功（1 表示有複製檔案）。
- 第一次啟動會自己登記開機自動啟動，不需要另外設定。
- 執行檔沒有數位簽章。如果 Windows 跳出「Windows 已保護您的電腦」，請使用者按「其他資訊」→「仍要執行」。

## 裝完後確認

### 你自己能查的

啟動後等 5 秒再查：

```powershell
Get-Process TokenWidget                                    # 有在執行
Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"   # 有一項指向 TokenWidget.exe
```

`%APPDATA%\Token Widget\settings.json` 在使用者第一次改設定時才會建立，剛裝好沒有是正常的。

想看程式自己的回報，可以在倉庫資料夾執行 `npx.cmd electron scripts/smoke.js`（第一次會下載 Electron）：它不顯示視窗，實際跑一輪後印出一份 JSON（視窗屬性、讀到的額度、錯誤訊息）。這會透過官方 CLI 讀使用者的真實額度，屬於正常用途。

### 要請使用者親眼看的

請使用者照 README「還沒在 Windows 上驗證的部分」的清單逐項看，並把結果記下來。最重要的兩項：

- 進入全螢幕遊戲後小工具消失，離開後回來（獨佔全螢幕與無邊框視窗各試一次）。
- 工作列上沒有它的按鈕，Alt+Tab 裡沒有它，點它的時候原本的視窗不會失去焦點。

## 有問題時先看哪裡

| 現象 | 先看 |
| --- | --- |
| 程式在執行，但螢幕右側沒有小白點 | 是否正有視窗佔滿主螢幕，或系統匣的「暫時隱藏」被勾選 |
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
