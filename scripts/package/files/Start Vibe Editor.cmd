@echo off
rem Starts Vibe Editor and opens the chat in your browser. Keep this window open.
rem Run with the word "quiet" after it to start without opening the browser.
title Vibe Editor
if /i not "%~1"=="quiet" set "VIBE_OPEN_UI=1"
"%~dp0node\node.exe" "%~dp0app\bridge.mjs"
if errorlevel 1 pause
