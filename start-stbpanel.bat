@echo off
title STBPanel Launcher
cd /d "%~dp0"
if not exist "client\dist\index.html" (
  echo [STBPanel] Build produksi belum ada, menjalankan build...
  call npm.cmd run build
)
start "" http://127.0.0.1:4100
npm.cmd run start
