@echo off
rem Runs Vibe Editor against a SIMULATED Premiere, to try the chat on a made-up timeline.
title Vibe Editor (simulated Premiere)
"%~dp0node\node.exe" "%~dp0app\demo.mjs"
if errorlevel 1 pause
