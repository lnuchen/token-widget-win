# 給 Codex 與其他 AI 助理

安裝、除錯與修改的規矩都寫在 [CLAUDE.md](CLAUDE.md)，同樣適用於你。**開始之前先把它完整讀過**，再照「安裝步驟」做到「裝完後確認」。

在沙箱裡執行時要注意：

- 下載（GitHub、npm、Electron）、寫入 `%LOCALAPPDATA%\Programs`、啟動 `TokenWidget.exe`，都要向使用者請求權限，並在沙箱外執行。
- `robocopy` 的結束代碼小於 8 是成功，不是失敗。
- 不要讀取任何帳號憑證、cookie 或 token；登入由使用者自己做。
