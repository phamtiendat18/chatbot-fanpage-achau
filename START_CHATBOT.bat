@echo off
chcp 65001 >nul
title Chatbot Fanpage Phu Tung May A Chau
cd /d "%~dp0"
echo =========================================================
echo   KHOI DONG CHATBOT FANPAGE PHU TUNG MAY A CHAU
echo =========================================================
echo.
start "" "http://localhost:3456"
node src/server.js
pause
