Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
AllowSkipFiles off
Name "CodePaw"
OutFile "..\build\CodePaw-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\CodePaw"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\CodePaw"
InstallDirRegKey HKCU "${APPKEY}" "InstallLocation"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "CodePaw"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "CodePaw 安装程序"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "CodePaw"

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"
!include "Win\COM.nsh"
Var DataDir
Var OriginalDataDir
Var DataError
!define MUI_ICON "..\build\CodePaw.ico"
!define MUI_UNICON "..\build\CodePaw.ico"
!define MUI_DIRECTORYPAGE_TEXT_TOP "选择 CodePaw 的安装位置，建议使用当前用户有写入权限的目录，方便自动更新。$\r$\n$\r$\n下一步可单独选择数据目录。卸载或重装不会删除用户数据。"
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "程序安装目录"
!insertmacro MUI_PAGE_DIRECTORY
!define MUI_PAGE_HEADER_TEXT "选择数据目录"
!define MUI_PAGE_HEADER_SUBTEXT "这里保存工作区数据库、草稿、附件、任务、技能和缓存。"
!define MUI_DIRECTORYPAGE_VARIABLE $DataDir
!define MUI_DIRECTORYPAGE_TEXT_TOP "可沿用当前路径，或选择空文件夹、输入新路径。数据目录与程序安装目录需分开。$\r$\n$\r$\n已有数据时，更换目录会在下次启动 CodePaw 时迁移数据，原目录会保留。"
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "数据目录"
!define MUI_PAGE_CUSTOMFUNCTION_PRE ReadDataDirectory
!define MUI_PAGE_CUSTOMFUNCTION_SHOW DataPageShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DataPageLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\CodePaw.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "创建桌面快捷方式"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateDesktopLink
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将卸载 CodePaw。当前用户的设置、工作区、草稿和待办会保留，重新安装后可以继续使用。$\r$\n$\r$\n请先从系统托盘退出 CodePaw。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro Fail message
  MessageBox MB_OK|MB_ICONSTOP "${message}" /SD IDOK
  SetErrorLevel 1
  Abort
!macroend

; Shell links expand 8.3 names such as RUNNER~1. Use the same spelling in
; the registry and when checking which shortcuts belong to this installation.
!macro ExpandInstallDir
  System::Call 'kernel32::GetLongPathNameW(w "$INSTDIR", w .r1, i ${NSIS_MAX_STRLEN}) i.r2'
  ${If} $2 > 0
  ${AndIf} $2 < ${NSIS_MAX_STRLEN}
    StrCpy $INSTDIR $1
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    !insertmacro Fail "CodePaw 需要 64 位 Windows。"
  ${EndIf}
  SetRegView 64
  SetShellVarContext current
  ${GetParameters} $0
  ${GetOptions} $0 "/DATA=" $DataDir
  ${If} ${Errors}
    StrCpy $DataDir ""
  ${EndIf}
FunctionEnd

; The bundled application reads the same location and takes the same workspace
; lease as a normal launch. Never run an existing installation as a helper.
Function ReadDataDirectory
  ${If} $OriginalDataDir != ""
    Return
  ${EndIf}
  InitPluginsDir
  File "/oname=$PLUGINSDIR\CodePaw.exe" "..\build\CodePaw.exe"
  nsExec::ExecToStack '"$PLUGINSDIR\CodePaw.exe" --setup-workspace'
  Pop $0
  Pop $1
  StrCpy $2 $1 8
  ${If} $2 == "CodePaw:"
    StrCpy $OriginalDataDir $1 "" 8
  ${Else}
    StrCpy $0 1
    StrCpy $OriginalDataDir "无法读取数据目录，请重新运行安装程序。"
  ${EndIf}
  ${If} $0 != 0
    ; Abort in a page pre-callback would silently skip the page.
    MessageBox MB_OK|MB_ICONSTOP "$OriginalDataDir" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  ${If} $DataDir == ""
    StrCpy $DataDir $OriginalDataDir
  ${EndIf}
FunctionEnd

Function DataPageShow
  ; The program size is already shown on the installation directory page.
  ShowWindow $mui.DirectoryPage.SpaceRequired ${SW_HIDE}
FunctionEnd

!macro CheckDataDirectory action
  StrCpy $DataError ""
  nsExec::ExecToStack '"$PLUGINSDIR\CodePaw.exe" --setup-workspace ${action} "$OriginalDataDir\." "$DataDir\." "$INSTDIR\."'
  Pop $0
  Pop $1
  ${If} $0 != 0
    StrCpy $DataError $1 "" 8
    ${If} $DataError == ""
      StrCpy $DataError "无法设置数据目录，请检查路径和写入权限。"
    ${EndIf}
  ${EndIf}
!macroend

Function DataPageLeave
  !insertmacro CheckDataDirectory check
  ${If} $DataError != ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "$DataError"
    Abort
  ${EndIf}
FunctionEnd

Function CreateDesktopLink
  IfFileExists "$DESKTOP\CodePaw.lnk" done
  CreateShortcut "$DESKTOP\CodePaw.lnk" "$INSTDIR\CodePaw.exe"
  done:
FunctionEnd

Section "CodePaw"
  SetShellVarContext current
  ; Silent reinstall without /DATA= must leave the existing workspace alone.
  ${If} $DataDir != ""
  ${AndIf} $OriginalDataDir == ""
    Call ReadDataDirectory
    !insertmacro CheckDataDirectory check
    ${If} $DataError != ""
      !insertmacro Fail "$DataError"
    ${EndIf}
  ${EndIf}
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  ${If} $0 != ""
    !insertmacro ExpandInstallDir
  ${EndIf}
  ${If} $0 != "$INSTDIR"
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\CodePaw-Uninstall.exe"
      !insertmacro Fail "已安装到 $0。更换目录前请先卸载原程序，用户数据会保留。"
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\CodePaw.exe"
    ${OrIf} ${FileExists} "$INSTDIR\CodePaw-Uninstall.exe"
      !insertmacro Fail "该目录中已有同名文件，请选择其他安装目录。"
    ${EndIf}
  ${EndIf}
  ClearErrors
  SetOutPath "$INSTDIR"
  ${If} ${Errors}
    !insertmacro Fail "无法创建安装目录，请选择当前用户可写的目录。"
  ${EndIf}
  !insertmacro ExpandInstallDir
  ${If} ${FileExists} "$INSTDIR\CodePaw.exe"
    ClearErrors
    FileOpen $0 "$INSTDIR\CodePaw.exe" a
    ${If} ${Errors}
      !insertmacro Fail "无法更新程序。请从系统托盘退出 CodePaw，并检查安装目录的写入权限。"
    ${EndIf}
    FileClose $0
  ${EndIf}
  ClearErrors
  File "..\build\CodePaw.exe"
  WriteUninstaller "$INSTDIR\CodePaw-Uninstall.exe"
  ${If} ${Errors}
    !insertmacro Fail "无法写入程序文件，请检查权限和磁盘空间。"
  ${EndIf}
  ClearErrors
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "CodePaw"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\CodePaw.exe"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\CodePaw-Uninstall.exe"'
  WriteRegStr HKCU "${APPKEY}" "QuietUninstallString" '"$INSTDIR\CodePaw-Uninstall.exe" /S'
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
  ${If} ${Errors}
    !insertmacro Fail "无法为当前用户注册卸载信息。"
  ${EndIf}
  IfFileExists "$SMPROGRAMS\CodePaw.lnk" done
  CreateShortcut "$SMPROGRAMS\CodePaw.lnk" "$INSTDIR\CodePaw.exe"
  done:
  ${If} $DataDir != $OriginalDataDir
    !insertmacro CheckDataDirectory apply
    ${If} $DataError != ""
      !insertmacro Fail "$DataError"
    ${EndIf}
  ${EndIf}
SectionEnd

; A user may have replaced a shortcut with a link to a different copy.
Function un.RemoveLink
  Pop $9
  IfFileExists "$9" 0 done
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("$9",0).r2'
      ${If} $2 = 0
        ${IShellLink::GetPath} $0 '(.r3,${NSIS_MAX_STRLEN},0,4).r2'
        ${If} $2 = 0
        ${AndIf} $3 == "$INSTDIR\CodePaw.exe"
          Delete "$9"
        ${EndIf}
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  done:
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  !insertmacro ExpandInstallDir
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  ${If} $0 != "$INSTDIR"
    !insertmacro Fail "当前目录与已注册的 CodePaw 安装目录不一致，已取消卸载。"
  ${EndIf}
  SetOutPath "$TEMP"
  ClearErrors
  Delete "$INSTDIR\CodePaw.exe"
  ${If} ${Errors}
    !insertmacro Fail "请从系统托盘退出 CodePaw，并检查文件权限后重试。"
  ${EndIf}
  Push "$SMPROGRAMS\CodePaw.lnk"
  Call un.RemoveLink
  Push "$DESKTOP\CodePaw.lnk"
  Call un.RemoveLink
  Delete "$INSTDIR\CodePaw.exe.codepaw.bak"
  Delete "$INSTDIR\CodePaw-Uninstall.exe"
  DeleteRegKey HKCU "${APPKEY}"
  RMDir "$INSTDIR"
SectionEnd
