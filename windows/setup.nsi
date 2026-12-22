Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!define MUI_ICON "studio.ico"
!define MUI_UNICON "studio.ico"
Name "Studio Player Pro"
OutFile "../build/StudioPlayerSetup.exe"
InstallDir "$LOCALAPPDATA\Programs\Studio Player Pro"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\StudioPlayerPro"
!define MUI_WELCOMEPAGE_TEXT "Install Studio Player Pro for your Windows account. Microsoft Edge WebView2 Runtime is required for playback and recording."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\StudioPlayer.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK "This version requires 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd
Section
  SetOutPath "$INSTDIR"
  File "../build/StudioPlayer.exe"
  File "../dist/NOTICE.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Studio Player Pro.lnk" "$INSTDIR\StudioPlayer.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "Studio Player Pro"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\StudioPlayer.exe"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "1.0.11"
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\Studio Player Pro.lnk"
  Delete "$INSTDIR\StudioPlayer.exe"
  Delete "$INSTDIR\NOTICE.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${APPKEY}"
SectionEnd
