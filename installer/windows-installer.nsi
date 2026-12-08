!include "MUI2.nsh"

Name "Video Auto Design"
OutFile "VideoAutoDesign-Setup.exe"
InstallDir "$LOCALAPPDATA\VideoAutoDesign"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_FINISHPAGE_RUN "$INSTDIR\Mo_Video_Auto_Design_App.bat"
!insertmacro MUI_FINISHPAGE_RUN_TEXT "Mo Video Auto Design ngay bay gio (Tu dong bat Bridge)"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Video Auto Design Core" SecMain
  SetOutPath "$INSTDIR"

  ; Dừng Bridge cũ nếu đang chạy ngầm để ghi đè file mới sạch sẽ
  nsExec::ExecToLog 'cmd /c taskkill /f /im node.exe /fi "WINDOWTITLE eq Video*" >nul 2>nul'

  ; Bộ điều khiển cục bộ & script chạy ngầm
  File "staging\bebros-windows-bridge.mjs"
  File "staging\Chay_Trinh_Dieu_Khien.bat"
  File "staging\Chay_Bridge_An.vbs"
  File "staging\Mo_Video_Auto_Design_App.bat"
  File "staging\Huong_Dan_Cai_Dat_Offline.txt"

  ; Ứng dụng web Offline đã đóng gói từ dist/
  SetOutPath "$INSTDIR\app"
  File /r "staging\app\*.*"

  ; Node.js & FFmpeg portable (nếu đã đính kèm trong staging\runtime)
  IfFileExists "staging\runtime\node\node.exe" 0 +3
    SetOutPath "$INSTDIR\runtime\node"
    File /r "staging\runtime\node\*.*"

  IfFileExists "staging\runtime\ffmpeg\bin\ffmpeg.exe" 0 +3
    SetOutPath "$INSTDIR\runtime\ffmpeg"
    File /r "staging\runtime\ffmpeg\*.*"

  ; Tự động khởi động Bridge chạy ngầm khi mở Windows
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VideoAutoDesignBridge" 'wscript.exe //B "$INSTDIR\Chay_Bridge_An.vbs"'

  ; Đăng ký giao thức bebros:// để đánh thức Bridge từ trình duyệt
  WriteRegStr HKCU "Software\Classes\bebros" "" "URL:Video Auto Design Bridge Protocol"
  WriteRegStr HKCU "Software\Classes\bebros" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\bebros\shell\open\command" "" 'wscript.exe //B "$INSTDIR\Chay_Bridge_An.vbs"'

  ; Tạo Shortcut ngoài Desktop & Start Menu
  SetOutPath "$INSTDIR"
  CreateShortCut "$DESKTOP\Video Auto Design.lnk" "$INSTDIR\Mo_Video_Auto_Design_App.bat" "" "" 0 SW_SHOWMINIMIZED "" "Video Auto Design Offline & Auto Bridge"
  CreateShortCut "$SMPROGRAMS\Video Auto Design.lnk" "$INSTDIR\Mo_Video_Auto_Design_App.bat" "" "" 0 SW_SHOWMINIMIZED "" "Video Auto Design Offline & Auto Bridge"

  ; Ghi Uninstaller & thông tin gỡ cài đặt
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoAutoDesign" "DisplayName" "Video Auto Design"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoAutoDesign" "UninstallString" '"$INSTDIR\Uninstall.exe"'

  ; Khởi động Bridge ngầm ngay sau khi cài
  Exec '"wscript.exe" //B "$INSTDIR\Chay_Bridge_An.vbs"'
SectionEnd

Section "Uninstall"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VideoAutoDesignBridge"
  DeleteRegKey HKCU "Software\Classes\bebros"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoAutoDesign"
  Delete "$DESKTOP\Video Auto Design.lnk"
  Delete "$SMPROGRAMS\Video Auto Design.lnk"
  RMDir /r "$INSTDIR"
SectionEnd
