; Instalador do Brisa 1.0.2 — NSIS 3.09, compilado no Linux com makensis
; Instalacao por usuario em %LOCALAPPDATA%\Programs\Brisa (sem admin),
; compativel com o electron-updater (atualizacao automatica do Brisa).

!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APP_NAME "Brisa"
!define APP_VERSION "1.0.2"
!define APP_PUBLISHER "silvazkkj"
!define APP_URL "https://github.com/silvazkkj/brisa"
!define APP_EXE "Brisa.exe"
!define INSTALL_DIR "$LOCALAPPDATA\Programs\Brisa"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Brisa"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "dist\Brisa Setup 1.0.2.exe"
InstallDir "${INSTALL_DIR}"
InstallDirRegKey HKCU "${UNINSTALL_KEY}" "InstallLocation"
RequestExecutionLevel user

VIProductVersion "1.0.2.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "FileDescription" "Instalador do ${APP_NAME}"
VIAddVersionKey "LegalCopyright" "© 2026 ${APP_PUBLISHER}"

SetCompressor /SOLID lzma
SetCompressorDictSize 64
SetDatablockOptimize on

!define MUI_ICON "assets\icon.ico"
!define MUI_UNICON "assets\icon.ico"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "assets\installer-header.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "assets\installer-sidebar.bmp"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Executar o Brisa agora"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "Brisa" SecBrisa
  SectionIn RO
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Uninstall Brisa.exe"

  ; Atalhos no Menu Iniciar e na Area de Trabalho
  CreateDirectory "$SMPROGRAMS\Brisa"
  CreateShortcut "$SMPROGRAMS\Brisa\Brisa.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortcut "$SMPROGRAMS\Brisa\Desinstalar Brisa.lnk" "$INSTDIR\Uninstall Brisa.exe" "" "$INSTDIR\Uninstall Brisa.exe" 0
  CreateShortcut "$DESKTOP\Brisa.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  ; Registro em "Adicionar ou Remover Programas" e para o electron-updater
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME} ${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "URLInfoAbout" "${APP_URL}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall Brisa.exe"'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Brisa.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Brisa\Brisa.lnk"
  Delete "$SMPROGRAMS\Brisa\Desinstalar Brisa.lnk"
  Delete "$DESKTOP\Brisa.lnk"
  RMDir "$SMPROGRAMS\Brisa"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
SectionEnd
