@echo off
rem Double-click to run LevelUp from this folder. Installs and builds on the first run.
setlocal
title LevelUp
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   LevelUp needs Node.js 22 or newer to run from source.
  echo   Install the LTS version from https://nodejs.org , then double-click this file again.
  echo.
  pause
  exit /b 1
)
node scripts\start.mjs %*
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)
