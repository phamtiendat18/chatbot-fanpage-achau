@echo off
chcp 65001 >nul
title Link HTTPS Webhook Facebook (Cloudflare Tunnel)
cd /d "%~dp0"
echo =========================================================
echo   DANG TAO DUONG DAN HTTPS CHO FACEBOOK WEBHOOK...
echo   Copy duong dan https://....trycloudflare.com hien ra ben duoi
echo   va them /webhook vao cuoi (VD: https://xxxx.trycloudflare.com/webhook)
echo =========================================================
echo.
.\tools\cloudflared.exe tunnel --url http://localhost:3456 --no-autoupdate
pause
