@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   HE THONG NHAP THONG TIN SINH VIEN (EXCEL DB TRUC TIEP)
echo ============================================================
echo Dang khoi dong may chu cuc bo tai http://127.0.0.1:5000 ...
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://127.0.0.1:5000"
python server.py
pause
