[Setup]
AppId={{8F4E2B1A-6C0D-4E7A-9B3F-1A2C5D7E9F01}
AppName=FarooqMD Hardware
AppVersion=1.0.0
AppPublisher=FarooqMD Hardware
DefaultDirName={localappdata}\FarooqMD Hardware
DefaultGroupName=FarooqMD Hardware
DisableProgramGroupPage=yes
OutputDir=..\release
OutputBaseFilename=FarooqMD Hardware Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
UninstallDisplayIcon={app}\FarooqMD Hardware.exe
UninstallDisplayName=FarooqMD Hardware
SetupLogging=yes

[Files]
Source: "..\release\FarooqMD Hardware.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autodesktop}\FarooqMD Hardware"; Filename: "{app}\FarooqMD Hardware.exe"
Name: "{autoprograms}\FarooqMD Hardware"; Filename: "{app}\FarooqMD Hardware.exe"

[Code]
procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    WizardForm.StatusLabel.Caption := 'Downloading shop data...';
    if not Exec(ExpandConstant('{app}\FarooqMD Hardware.exe'), '--install-sync', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
    begin
      MsgBox('Could not start the shop setup.', mbError, MB_OK);
      Abort;
    end;
    if ResultCode <> 0 then
    begin
      MsgBox('Could not download the shop data. Check the internet connection and run Setup again.', mbError, MB_OK);
      Abort;
    end;
  end;
end;
