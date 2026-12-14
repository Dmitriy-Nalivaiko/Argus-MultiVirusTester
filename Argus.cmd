@echo off
chcp 65001 >nul
title Argus
cd /d "%~dp0"
rem Двойной клик: при необходимости ставит Node.js, дальше всё делает scripts\launch.mjs

where node >nul 2>nul && goto run
rem Node.js только что поставили, а это окно ещё видит старый PATH
if exist "%ProgramFiles%\nodejs\node.exe" (set "PATH=%ProgramFiles%\nodejs;%PATH%" & goto run)

echo.
echo Для Argus нужен Node.js. Сейчас поставлю его через winget, это 1-2 минуты.
echo Если Windows спросит разрешение на установку, нажмите «Да».
echo.
where winget >nul 2>nul || goto manual
winget install --id OpenJS.NodeJS.LTS -e
if exist "%ProgramFiles%\nodejs\node.exe" (set "PATH=%ProgramFiles%\nodejs;%PATH%" & goto run)

:manual
echo.
echo Не получилось поставить Node.js автоматически.
echo Скачайте установщик LTS с https://nodejs.org/ , поставьте его и снова запустите Argus.cmd.
start "" https://nodejs.org/
pause
exit /b 1

:run
node scripts\launch.mjs
if errorlevel 1 pause
