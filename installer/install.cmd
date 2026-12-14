@echo off
setlocal
title FarooqMD Hardware Setup
echo Downloading shop data...
set "DEST=%LOCALAPPDATA%\FarooqMD Hardware"
if not exist "%DEST%" mkdir "%DEST%"
copy /Y "%~dp0FarooqMDHardware.exe" "%DEST%\FarooqMD Hardware.exe" >nul
if errorlevel 1 (
  echo Could not copy FarooqMD Hardware.
  exit /b 1
)
copy /Y "%~dp0uninstall.cmd" "%DEST%\uninstall.cmd" >nul
powershell.exe -NoProfile -WindowStyle Hidden -Command "$shell = New-Object -ComObject WScript.Shell; $dest = Join-Path $env:LOCALAPPDATA 'FarooqMD Hardware'; $target = Join-Path $dest 'FarooqMD Hardware.exe'; foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { $link = $shell.CreateShortcut((Join-Path $folder 'FarooqMD Hardware.lnk')); $link.TargetPath = $target; $link.WorkingDirectory = $dest; $link.IconLocation = $target + ',0'; $link.Save() }; $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FarooqMDHardware'; New-Item -Force -Path $key | Out-Null; Set-ItemProperty $key DisplayName 'FarooqMD Hardware'; Set-ItemProperty $key Publisher 'FarooqMD Hardware'; Set-ItemProperty $key DisplayIcon $target; Set-ItemProperty $key InstallLocation $dest; Set-ItemProperty $key UninstallString ('""' + (Join-Path $dest 'uninstall.cmd') + '""'); Set-ItemProperty $key NoModify 1 -Type DWord; Set-ItemProperty $key NoRepair 1 -Type DWord"
"%DEST%\FarooqMD Hardware.exe" --install-sync
if errorlevel 1 (
  powershell.exe -NoProfile -WindowStyle Hidden -Command "(New-Object -ComObject WScript.Shell).Popup('Could not download the shop data. Check the internet connection and run Setup again.', 0, 'FarooqMD Hardware', 16) | Out-Null"
  exit /b 1
)
exit /b 0
