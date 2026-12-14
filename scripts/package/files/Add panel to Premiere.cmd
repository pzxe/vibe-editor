@echo off
rem Adds the Vibe Editor panel to Premiere Pro for this Windows account.
rem Run it again whenever you like; it changes nothing else.
title Vibe Editor - add the panel to Premiere Pro
chcp 65001 >nul
"%~dp0node\node.exe" "%~dp0app\setup.mjs" panel on both
echo.
pause
