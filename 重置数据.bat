@echo off
chcp 65001 >nul
title 重置数据
cd /d "%~dp0"
echo.
echo   这个操作会删除全部数据：账号、订单、音卡、上传的图片，全部恢复到初始演示状态。
echo   删掉的数据库下次启动会自动重建。
echo.
choice /c YN /m "确定要重置吗"
if errorlevel 2 exit /b
if exist "data\haijing.db" del /q "data\haijing.db"
if exist "data\haijing.db-wal" del /q "data\haijing.db-wal"
if exist "data\haijing.db-shm" del /q "data\haijing.db-shm"
if exist "web\uploads\*" del /q "web\uploads\*"
echo.
echo   已重置完成，现在双击 启动服务.bat 就是全新的演示数据。
echo.
pause