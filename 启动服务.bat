@echo off
chcp 65001 >nul
title 海鲸电竞 · 服务端
cd /d "%~dp0"
set "PORT=8899"
set "PYCMD="

py -3 --version >nul 2>nul && set "PYCMD=py -3"
if not defined PYCMD python --version >nul 2>nul && set "PYCMD=python"

if not defined PYCMD (
  echo.
  echo   [!] 没有检测到 Python。
  echo       请先安装 Python 3.9 或更高版本，安装第一步记得勾选 "Add Python to PATH"。
  echo       下载地址：https://www.python.org/downloads/
  echo.
  pause
  exit /b 1
)

echo.
echo   海鲸电竞 正在启动，端口 %PORT% ...
echo   关闭这个窗口 = 关闭服务。
echo.

start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:%PORT%/?portal=boss"
%PYCMD% server.py

echo.
echo   服务已停止。按任意键关闭窗口。
pause >nul