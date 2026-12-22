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
!include "x64.nsh"
!include "Win\COM.nsh"
!define MUI_ICON "..\build\CodePaw.ico"
!define MUI_UNICON "..\build\CodePaw.ico"
!define MUI_DIRECTORYPAGE_TEXT_TOP "选择 CodePaw 的安装位置，建议使用当前用户有写入权限的目录，方便自动更新。$\r$\n$\r$\n设置和工作区保存在当前 Windows 用户的 AppData 文件夹中。卸载或重装不会删除这些数据。"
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
FunctionEnd

Function CreateDesktopLink
  IfFileExists "$DESKTOP\CodePaw.lnk" done
  CreateShortcut "$DESKTOP\CodePaw.lnk" "$INSTDIR\CodePaw.exe"
  done:
FunctionEnd

Section "CodePaw"
  SetShellVarContext current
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
