@echo off
setlocal
set "DEST=%LOCALAPPDATA%\FarooqMD Hardware"
del /F "%USERPROFILE%\Desktop\FarooqMD Hardware.lnk" 2>nul
del /F "%APPDATA%\Microsoft\Windows\Start Menu\Programs\FarooqMD Hardware.lnk" 2>nul
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\FarooqMDHardware" /f >nul 2>nul
del /F "%DEST%\FarooqMD Hardware.exe" 2>nul
echo FarooqMD Hardware was removed. Your shop data is still in:
echo %DEST%\data
del /F "%~f0" 2>nul
