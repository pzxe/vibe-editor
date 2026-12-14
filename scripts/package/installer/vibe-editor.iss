; Vibe Editor's installer (Inno Setup 6). Built by scripts/package/build.mjs, which passes:
;   AppVersion   the version number
;   Payload      the finished program folder
;   OutDir       where to put the installer
;   WithPanel    defined only when the Premiere panel is included (pnpm package --with-panel)
;
; For the current Windows account only: no administrator rights, nothing downloaded. With the
; panel, its folder is copied to where Premiere looks for this account's panels, and nothing else there changes. Chats, settings and downloads live in %LOCALAPPDATA%\VibeEditor and are
; not touched by installing or updating.

#define Name "Vibe Editor"

[Setup]
AppId={{7C1B0C1E-5B0B-4B62-9C8B-6C0F2B6E3A51}
AppName={#Name}
AppVersion={#AppVersion}
AppVerName={#Name} {#AppVersion}
AppPublisher=Vibe Editor contributors
DefaultDirName={localappdata}\Programs\VibeEditor
PrivilegesRequired=lowest
MinVersion=10.0.17763
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
ShowLanguageDialog=auto
OutputDir={#OutDir}
#ifdef WithPanel
OutputBaseFilename=VibeEditor-{#AppVersion}-with-panel-setup
#else
OutputBaseFilename=VibeEditor-{#AppVersion}-setup
#endif
SetupIconFile={#Payload}\icon.ico
UninstallDisplayIcon={app}\icon.ico
LicenseFile={#Payload}\LICENSE
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
WizardSmallImageFile=corner.bmp
WizardImageFile=side.bmp
VersionInfoVersion={#AppVersion}
VersionInfoDescription={#Name} setup
; Whether it is running is checked below, with a message that says what to close.
CloseApplications=no

[Languages]
#ifdef WithPanel
#define Before "before-panel"
#else
#define Before "before"
#endif
Name: "en"; MessagesFile: "compiler:Default.isl"; InfoBeforeFile: "{#Before}-en.txt"
Name: "ar"; MessagesFile: "compiler:Languages\Arabic.isl"; InfoBeforeFile: "{#Before}-ar.txt"

[CustomMessages]
en.TaskAutoStart=Start Vibe Editor (without opening the browser) when I sign in to Windows
en.TaskClaudeCode=Also let my own Claude Code use Vibe Editor's tools. This adds an entry named "vibe-editor" to Claude Code; uninstalling removes it
en.TaskPanel=Add the panel to Premiere Pro (Window > Extensions > Vibe Editor)
en.TaskDesktop=Put a shortcut on the desktop
en.AddPanel=add the panel to Premiere
en.GroupExtras=Optional:
en.FoundTitle=What was found on this computer
en.FoundText=Vibe Editor works together with these programs. Nothing here was changed.
en.StartNow=Start Vibe Editor
en.StillRunning=Vibe Editor is running. Close Premiere Pro, Vibe Editor's windows and any Claude Code session that uses it, wait ten seconds, then try again.
en.NotOurs=This folder already contains something that is not Vibe Editor. Choose another folder.
en.RemoveData=Also delete your chats, settings, saved API key, graphics and asset library?%n%n%1%n%nThis cannot be undone. Choose No to keep them.
ar.TaskAutoStart=تشغيل Vibe Editor (دون فتح المتصفح) عند تسجيل الدخول إلى Windows
ar.TaskClaudeCode=السماح أيضًا لبرنامج Claude Code الخاص بي باستخدام أدوات Vibe Editor. يضيف هذا عنصرًا باسم "vibe-editor" إلى Claude Code، وتزيله إزالة التثبيت
ar.TaskPanel=إضافة اللوحة إلى Premiere Pro ‏(Window > Extensions > Vibe Editor)
ar.TaskDesktop=إضافة اختصار على سطح المكتب
ar.AddPanel=إضافة اللوحة إلى Premiere
ar.GroupExtras=اختياري:
ar.FoundTitle=ما وُجد على هذا الكمبيوتر
ar.FoundText=يعمل Vibe Editor مع هذه البرامج. لم يتغيّر أي شيء هنا.
ar.StartNow=تشغيل Vibe Editor
ar.StillRunning=برنامج Vibe Editor قيد التشغيل. أغلق Premiere Pro ونوافذ Vibe Editor وأي جلسة Claude Code تستخدمه، وانتظر عشر ثوانٍ، ثم حاول مرة أخرى.
ar.NotOurs=يحتوي هذا المجلد على شيء ليس Vibe Editor. اختر مجلدًا آخر.
ar.RemoveData=هل تريد أيضًا حذف محادثاتك وإعداداتك ومفتاح API المحفوظ والرسومات ومكتبة الملفات؟%n%n%1%n%nلا يمكن التراجع عن ذلك. اختر «لا» للاحتفاظ بها.

[Tasks]
Name: "desktop"; Description: "{cm:TaskDesktop}"; GroupDescription: "{cm:GroupExtras}"
#ifndef WithPanel
; With the panel, Vibe Editor runs only while Premiere does.
Name: "autostart"; Description: "{cm:TaskAutoStart}"; GroupDescription: "{cm:GroupExtras}"; Flags: unchecked
#endif
Name: "claudecode"; Description: "{cm:TaskClaudeCode}"; GroupDescription: "{cm:GroupExtras}"; Flags: unchecked; Check: ClaudeCodeFound
#ifdef WithPanel
Name: "panel"; Description: "{cm:TaskPanel}"; GroupDescription: "{cm:GroupExtras}"
#endif

; An update replaces the program completely, so no file of an older version stays behind.
; Reached only for an empty folder or an existing Vibe Editor (see FolderProblem).
[InstallDelete]
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\ui"
Type: filesandordirs; Name: "{app}\node"
Type: filesandordirs; Name: "{app}\ffmpeg"
Type: filesandordirs; Name: "{app}\panel"
Type: filesandordirs; Name: "{app}\templates"
Type: filesandordirs; Name: "{app}\tool-packs"
Type: filesandordirs; Name: "{app}\services"
Type: files; Name: "{app}\Add panel to Premiere.cmd"
Type: files; Name: "{app}\install.ps1"
Type: files; Name: "{app}\uninstall.ps1"
Type: files; Name: "{app}\Install.cmd"
Type: files; Name: "{app}\setup-result.txt"
Type: files; Name: "{app}\setup-check.txt"

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

#ifdef WithPanel
#define Main "Vibe Editor.exe"
#else
#define Main "Start Vibe Editor.cmd"
#endif

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\{#Main}"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
Name: "{userdesktop}\{#Name}"; Filename: "{app}\{#Main}"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Tasks: desktop
Name: "{autoprograms}\{#Name} (try without Premiere)"; Filename: "{app}\Try without Premiere.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
#ifdef WithPanel
Name: "{autoprograms}\{#Name} ({cm:AddPanel})"; Filename: "{app}\Add panel to Premiere.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
#endif
#ifndef WithPanel
Name: "{userstartup}\{#Name}"; Filename: "{app}\Start Vibe Editor.cmd"; Parameters: "quiet"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Flags: runminimized; Tasks: autostart
#endif

[Run]
Filename: "{app}\{#Main}"; Description: "{cm:StartNow}"; Flags: postinstall nowait skipifsilent shellexec

[UninstallDelete]
Type: files; Name: "{userdesktop}\{#Name}.lnk"
Type: files; Name: "{app}\setup-result.txt"
Type: files; Name: "{app}\setup-check.txt"

[Code]
var
  FoundPage: TOutputMsgMemoWizardPage;

{ Shown after the files are in place. What it says is filled in by CurStepChanged. }
procedure InitializeWizard;
begin
  FoundPage := CreateOutputMsgMemoPage(wpInstalling, CustomMessage('FoundTitle'), '', CustomMessage('FoundText'), '');
end;

function ClaudeCodeFound: Boolean;
begin
  Result := (FileSearch('claude.exe', GetEnv('PATH')) <> '') or (FileSearch('claude.cmd', GetEnv('PATH')) <> '') or FileExists(GetEnv('USERPROFILE') + '\.local\bin\claude.exe');
end;

function DataDir: String;
begin
  Result := GetEnv('VIBE_DATA_DIR');
  if Result = '' then Result := ExpandConstant('{localappdata}\VibeEditor');
end;

{ Windows does not allow writing to a program that is running. }
function IsRunning(const Dir: String): Boolean;
var
  Stream: TFileStream;
begin
  Result := False;
  if not FileExists(Dir + '\node\node.exe') then Exit;
  try
    Stream := TFileStream.Create(Dir + '\node\node.exe', fmOpenReadWrite);
    Stream.Free;
  except
    Result := True;
  end;
end;

{ '' when Dir is new, empty, or an earlier Vibe Editor. Anything else in it is never replaced. }
function FolderProblem(const Dir: String): String;
var
  Found: TFindRec;
  Lines: TArrayOfString;
begin
  Result := '';
  if not DirExists(Dir) then Exit;
  if LoadStringsFromFile(Dir + '\VERSION', Lines) and (GetArrayLength(Lines) > 0) and (Pos('VibeEditor ', Lines[0]) = 1) and FileExists(Dir + '\app\bridge.mjs') then Exit;
  if FindFirst(Dir + '\*', Found) then
  try
    repeat
      if (Found.Name <> '.') and (Found.Name <> '..') then Result := CustomMessage('NotOurs');
    until (Result <> '') or not FindNext(Found);
  finally
    FindClose(Found);
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Problem: String;
begin
  Result := True;
  if CurPageID <> wpSelectDir then Exit;
  Problem := FolderProblem(WizardDirValue);
  if Problem = '' then Exit;
  SuppressibleMsgBox(Problem, mbError, MB_OK, IDOK);
  Result := False;
end;

{ Also runs for silent installs, where no page is shown. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := FolderProblem(ExpandConstant('{app}'));
  if (Result = '') and IsRunning(ExpandConstant('{app}')) then Result := CustomMessage('StillRunning');
end;

function RunSetup(const What: String): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{app}\node\node.exe'), '"' + ExpandConstant('{app}\app\setup.mjs') + '" ' + What, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Failed: Boolean;
  Text: AnsiString;
begin
  if CurStep <> ssPostInstall then Exit;
  Failed := False;
  if WizardIsTaskSelected('claudecode') then begin
    if not RunSetup('claude-code on') then Failed := True;
  end else if FileExists(DataDir + '\outside-access.json') then
    RunSetup('claude-code off'); { ticked last time, not this time }
#ifndef WithPanel
  if not WizardIsTaskSelected('autostart') then
#endif
    DeleteFile(ExpandConstant('{userstartup}\{#Name}.lnk'));
#ifdef WithPanel
  if WizardIsTaskSelected('panel') and not RunSetup('panel on ' + ActiveLanguage) then Failed := True;
#endif
  if Failed and LoadStringFromFile(ExpandConstant('{app}\setup-result.txt'), Text) then
    SuppressibleMsgBox(UTF8Decode(Text), mbInformation, MB_OK, IDOK);
  if RunSetup('check ' + ActiveLanguage) and LoadStringFromFile(ExpandConstant('{app}\setup-check.txt'), Text) then
    FoundPage.RichEditViewer.Lines.Text := UTF8Decode(Text);
end;

function InitializeUninstall: Boolean;
begin
  Result := True;
  while Result and IsRunning(ExpandConstant('{app}')) do
    Result := SuppressibleMsgBox(CustomMessage('StillRunning'), mbError, MB_RETRYCANCEL, IDCANCEL) = IDRETRY;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Data, Demo: String;
begin
  if CurUninstallStep <> usUninstall then Exit;
  if FileExists(DataDir + '\outside-access.json') then RunSetup('claude-code off');
  if FileExists(ExpandConstant('{app}\panel\com.vibeeditor.cep\CSXS\manifest.xml')) then RunSetup('panel off');
  { Downloads are part of the program and can be fetched again; what the person made is not. }
  DelTree(DataDir + '\helpers', True, True, True);
  { Only the usual place, never a folder someone pointed VIBE_DATA_DIR at. }
  Data := ExpandConstant('{localappdata}\VibeEditor');
  Demo := ExpandConstant('{localappdata}\VibeEditor-demo');
  if not (DirExists(Data) or DirExists(Demo)) then Exit;
  if SuppressibleMsgBox(FmtMessage(CustomMessage('RemoveData'), [Data]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then begin
    DelTree(Data, True, True, True);
    DelTree(Demo, True, True, True);
  end;
end;
