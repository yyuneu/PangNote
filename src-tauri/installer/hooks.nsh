; 설치 파일에 끼워 넣는 매크로다. 시작 메뉴에 캘린더 위젯과 세네카 계산기를 바로 여는 바로가기를 만든다.
;
; 바로가기는 앱을 `--widget=종류`로 실행하고, 앱 사용자 모델 ID를 위젯 창과 같은 `식별자.종류`로 둔다.
; 그래서 시작 메뉴에서 검색해 열 수 있고, 시작 메뉴나 실행 중인 위젯 단추에서 작업 표시줄에 고정하면 위젯을 다시 연다.
; 이 파일은 UTF-8(BOM 포함)로 저장한다. 바로가기 이름에 한글이 있기 때문이다.

!macro PANGNOTE_SET_LINK_APP_ID shortcut appid
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("${shortcut}", ${STGM_READWRITE})'
      ${IUnknown::QueryInterface} $0 '("${IID_IPropertyStore}",.r2)'
      ${If} $2 P<> 0
        System::Call 'Oleaut32::SysAllocString(w "${appid}") p.r3'
        System::Call '*${SYSSTRUCT_PROPERTYKEY}(${PKEY_AppUserModel_ID})p.r4'
        System::Call '*${SYSSTRUCT_PROPVARIANT}(${VT_BSTR},,&i${NSIS_PTR_SIZE} $3)p.r5'
        ${IPropertyStore::SetValue} $2 '($4,$5)'
        System::Call 'Oleaut32::SysFreeString(p r3)'
        System::Free $4
        System::Free $5
        ${IPropertyStore::Commit} $2 ""
        ${IUnknown::Release} $2 ""
        ${IPersistFile::Save} $1 '("${shortcut}",1)'
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; 위젯 바로가기 하나를 만든다. 이미 있으면 덮어써서 처음 상태로 돌린다.
!macro PANGNOTE_CREATE_WIDGET_LINK dir name kind
  CreateShortcut "${dir}\${name}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "--widget=${kind}" "$INSTDIR\icons\widget-${kind}.ico" 0
  !insertmacro PANGNOTE_SET_LINK_APP_ID "${dir}\${name}.lnk" "${BUNDLEID}.${kind}"
!macroend

; 위젯 바로가기 하나를 지운다. 고정해 둔 것도 함께 푼다.
!macro PANGNOTE_DELETE_WIDGET_LINK dir name
  ${If} ${FileExists} "${dir}\${name}.lnk"
    !ifmacrodef UnpinShortcut
      Push $0
      Push $1
      !insertmacro UnpinShortcut "${dir}\${name}.lnk"
      Pop $1
      Pop $0
    !endif
    Delete "${dir}\${name}.lnk"
  ${EndIf}
!macroend

!macro PANGNOTE_CREATE_WIDGET_LINKS dir
  !insertmacro PANGNOTE_CREATE_WIDGET_LINK "${dir}" "pangnote 캘린더" "calendar"
  !insertmacro PANGNOTE_CREATE_WIDGET_LINK "${dir}" "pangnote 세네카 계산기" "seneca"
!macroend

!macro PANGNOTE_DELETE_WIDGET_LINKS dir
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote 캘린더"
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote 세네카 계산기"
!macroend

; 바로가기 없이 설치하라는 옵션(/NS)이면 만들지 않는다.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $NoShortcutMode <> 1
    !insertmacro PANGNOTE_CREATE_WIDGET_LINKS "$SMPROGRAMS"
  ${EndIf}
!macroend

; 업데이트 중에는 앱의 바로가기처럼 남겨 둔다.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro PANGNOTE_DELETE_WIDGET_LINKS "$SMPROGRAMS"
  ${EndIf}
!macroend
