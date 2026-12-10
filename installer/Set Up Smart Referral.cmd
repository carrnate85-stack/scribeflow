@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\Programs\ScribeFlow\scripts\install-referral-parser.ps1"
if errorlevel 1 echo Install ScribeFlow first, then retry Smart Referral setup.
pause
