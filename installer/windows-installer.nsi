!include "MUI2.nsh"

Name "Video Auto Design"
OutFile "VideoAutoDesign-Setup.exe"
InstallDir "$LOCALAPPDATA\VideoAutoDesign"
RequestExecutionLevel user
SetCompressor zlib

!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Mo_Video_Auto_Design_App.bat"
!define MUI_FINISHPAGE_RUN_TEXT "Mo Video Auto Design ngay bay gio (Tu dong bat Bridge)"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Video Auto Design Core" SecMain
  SetOutPath "$INSTDIR"

  ; Dung Bridge cu neu dang chay ngam de ghi de file moi
  nsExec::Exec 'cmd /c taskkill /f /im node.exe /fi "WINDOWTITLE eq Video*" >nul 2>nul'
  Pop $0

  ; Bo dieu khien cuc bo & script chay ngam
  File "staging\bebros-windows-bridge.mjs"
  File "staging\Chay_Trinh_Dieu_Khien.bat"
  File "staging\Chay_Bridge_An.vbs"
  File "staging\Mo_Video_Auto_Design_App.bat"
  File "staging\Huong_Dan_Cai_Dat_Offline.txt"

  ; Ung dung web Offline da dong goi tu dist/
  SetOutPath "$INSTDIR\app"
  File /r "staging\app\*.*"

  ; Node.js & FFmpeg portable (kiem tra luc bien dich bang !if /FileExists)
  !if /FileExists "staging\runtime\node\node.exe"
    SetOutPath "$INSTDIR\runtime\node"
    File "staging\runtime\node\node.exe"
  !endif

  !if /FileExists "staging\runtime\ffmpeg\bin\ffmpeg.exe"
    SetOutPath "$INSTDIR\runtime\ffmpeg\bin"
    File "staging\runtime\ffmpeg\bin\ffmpeg.exe"
    !if /FileExists "staging\runtime\ffmpeg\bin\ffprobe.exe"
      File "staging\runtime\ffmpeg\bin\ffprobe.exe"
    !endif
  !endif

  ; Tu dong khoi dong Bridge chay ngam khi mo Windows
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VideoAutoDesignBridge" 'wscript.exe //B "$INSTDIR\Chay_Bridge_An.vbs"'

  ; Dang ky giao thuc bebros:// de danh thuc Bridge tu trinh duyet
  WriteRegStr HKCU "Software\Classes\bebros" "" "URL:Video Auto Design Bridge Protocol"
  WriteRegStr HKCU "Software\Classes\bebros" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\bebros\shell\open\command" "" 'wscript.exe //B "$INSTDIR\Chay_Bridge_An.vbs"'

  ; Tao Shortcut ngoai Desktop & Start Menu
  SetOutPath "$INSTDIR"
  CreateShortCut "$DESKTOP\Video Auto Design.lnk" "$INSTDIR\Mo_Video_Auto_Design_App.bat" "" "" 0 SW_SHOWMINIMIZED "" "Video Auto Design Offline & Auto Bridge"
  CreateShortCut "$SMPROGRAMS\Video Auto Design.lnk" "$INSTDIR\Mo_Video_Auto_Design_App.bat" "" "" 0 SW_SHOWMINIMIZED "" "Video Auto Design Offline & Auto Bridge"

  ; Ghi Uninstaller & thong tin go cai dat
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoAutoDesign" "DisplayName" "Video Auto Design"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoAutoDesign" "UninstallString" '"$INSTDIR\Uninstall.exe"'

  ; Khoi dong Bridge ngam ngay sau khi cai
  Exec '"$SYSDIR\wscript.exe" //B "$INSTDIR\Chay_Bridge_An.vbs"'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'cmd /c taskkill /f /im node.exe /fi "WINDOWTITLE eq Video*" >nul 2>nul'
  Pop $0
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VideoAutoDesignBridge"
  DeleteRegKey HKCU "Software\Classes\bebros"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoAutoDesign"
  Delete "$DESKTOP\Video Auto Design.lnk"
  Delete "$SMPROGRAMS\Video Auto Design.lnk"
  RMDir /r "$INSTDIR"
SectionEnd
