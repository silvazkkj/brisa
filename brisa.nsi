; Instalador do Brisa 1.0.9 — NSIS 3.09, compilado no Linux com makensis
; Instalacao por usuario em %LOCALAPPDATA%\Programs\Brisa (sem admin),
; compativel com o electron-updater (atualizacao automatica do Brisa).

!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APP_NAME "Brisa"
!define APP_VERSION "1.0.9"
!define APP_PUBLISHER "silvazkkj"
!define APP_URL "https://github.com/silvazkkj/brisa"
!define APP_EXE "Brisa.exe"
!define INSTALL_DIR "$LOCALAPPDATA\Programs\Brisa"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Brisa"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "dist\Brisa Setup 1.0.9.exe"
InstallDir "${INSTALL_DIR}"
InstallDirRegKey HKCU "${UNINSTALL_KEY}" "InstallLocation"
RequestExecutionLevel user

VIProductVersion "1.0.9.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "FileDescription" "Instalador do ${APP_NAME}"
VIAddVersionKey "LegalCopyright" "© 2026 ${APP_PUBLISHER}"

; NOTA (v1.0.6): o compressor original era "/SOLID lzma" com dicionário
; de 64 MB, mas o makensis 3.09 desta VM morre com SIGBUS (bus error)
; ao comprimir o pacote 1.0.6 — testado com dicionário 64 e 32, e o LZMA
; sem /SOLID leva mais de 6 minutos. O instalador 1.0.6 foi gerado com
; zlib (funciona; só fica maior, ~160 MB em vez de ~107 MB). Se o ambiente
; mudar, dá para voltar ao "/SOLID lzma" — o resto do script não muda.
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

; --- Brisa em execução? (v1.0.4) -------------------------------------------
; Sem esta verificação, instalar com o navegador aberto falha com "Erro ao
; abrir o arquivo pra gravação: Brisa.exe", porque o Windows trava o .exe
; em execução. Detecta o processo com Toolhelp32Snapshot (kernel32, sem
; plugins externos) e pede para fechar, com tentar de novo / cancelar.
; Retorna 1 em $0 se houver um processo Brisa.exe rodando, senão 0.
Function IsBrisaRunning
  Push $1
  Push $2
  Push $3
  Push $4
  StrCpy $0 0
  System::Call 'kernel32::CreateToolhelp32Snapshot(i 2, i 0) i .r1'
  StrCmp $1 -1 done
  ; PROCESSENTRY32W (NSIS Unicode): 556 bytes, szExeFile (WCHAR[260]) no offset 36.
  System::Call '*(&l556) i .r2'
  System::Call '*$2(i 556)'
  System::Call 'kernel32::Process32FirstW(i r1, i r2) i .r3'
  StrCmp $3 0 close
  loop:
    System::Call '*$2(&i4, &i4, &i4, &i4, &i4, &i4, &i4, &i4, &i4, &t260 .r4)'
    StrCmp $4 "${APP_EXE}" found
    System::Call 'kernel32::Process32NextW(i r1, i r2) i .r3'
    StrCmp $3 0 close
    Goto loop
  found:
    StrCpy $0 1
  close:
    System::Call 'kernel32::CloseHandle(i r1)'
  done:
    System::Free $2
    Pop $4
    Pop $3
    Pop $2
    Pop $1
FunctionEnd

; Pede para fechar o Brisa se estiver aberto; tentar de novo volta a
; verificar, cancelar aborta a instalação.
Function CheckBrisaNotRunning
  checkRunning:
    Call IsBrisaRunning
    StrCmp $0 0 notRunning
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "O Brisa está em execução.$\r$\n$\r$\nFeche o navegador antes de continuar (feche todas as janelas do Brisa) e clique em Tentar de novo." IDRETRY checkRunning
    Abort "Instalação cancelada: o Brisa estava em execução."
  notRunning:
FunctionEnd

Function .onInit
  Call CheckBrisaNotRunning
FunctionEnd

Section "Brisa" SecBrisa
  SectionIn RO
  ; Verifica de novo aqui: o usuário pode ter aberto o Brisa enquanto
  ; passava pelas páginas do assistente.
  Call CheckBrisaNotRunning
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

  ; Tarefa agendada de atualização (v1.0.6, item 9d): verifica e baixa
  ; atualizações todo dia às 9h, mesmo com o navegador fechado (estilo
  ; Google Update). Tarefa por usuário, sem precisar de administrador.
  ; Best-effort: se o schtasks falhar, a instalação continua — o próprio
  ; Brisa recria/remove a tarefa ao abrir, conforme a opção "Atualizar o
  ; Brisa automaticamente" em Configurações.
  ExecWait `"$WINDIR\System32\schtasks.exe" /create /tn "BrisaUpdate" /tr "\"$INSTDIR\${APP_EXE}\" --check-update" /sc daily /st 09:00 /f`
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Brisa\Brisa.lnk"
  Delete "$SMPROGRAMS\Brisa\Desinstalar Brisa.lnk"
  Delete "$DESKTOP\Brisa.lnk"
  RMDir "$SMPROGRAMS\Brisa"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  ; Remove a tarefa agendada de atualização (v1.0.6, item 9d).
  ExecWait `"$WINDIR\System32\schtasks.exe" /delete /tn "BrisaUpdate" /f`
SectionEnd
