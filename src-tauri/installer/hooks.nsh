; 설치 파일에 끼워 넣는 매크로다. 시작 메뉴에 캘린더 위젯, 세네카 계산기, 새 메모를 바로 여는 바로가기를 만든다.
;
; 위젯 바로가기는 앱을 `--widget=종류`로, 새 메모 바로가기는 `--new-note`로 실행한다. 앱 사용자 모델 ID는 창과 같은
; `식별자.종류`로 둔다. 그래서 시작 메뉴에서 검색해 열 수 있고, 시작 메뉴나 실행 중인 창의 단추에서 작업 표시줄에
; 고정하면 그 창을 다시 연다.
; 바로가기의 이름은 설치 언어(Windows의 언어)를 따른다. 1042는 한국어다.
; 이 파일은 UTF-8(BOM 포함)로 저장한다. 바로가기 이름에 한글이 있기 때문이다.

; 라이선스 화면에 동의 체크박스를 둔다. 체크하기 전에는 "다음" 단추가 눌리지 않는다.
; 이 파일은 설치 페이지 선언보다 먼저 포함되므로 여기의 정의가 MUI_PAGE_LICENSE에 적용된다.
; 체크박스 문구는 NSIS가 설치 언어(한국어, 영어)에 맞게 넣는다.
!define MUI_LICENSEPAGE_CHECKBOX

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

; 바로가기 하나를 만든다. 이미 있으면 덮어써서 처음 상태로 돌린다.
!macro PANGNOTE_WRITE_WIDGET_LINK dir name kind args
  CreateShortcut "${dir}\${name}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "${args}" "$INSTDIR\icons\widget-${kind}.ico" 0
  !insertmacro PANGNOTE_SET_LINK_APP_ID "${dir}\${name}.lnk" "${BUNDLEID}.${kind}"
!macroend

; 바로가기 하나를 지운다. 고정해 둔 것도 함께 푼다.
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

; 설치 언어의 이름으로 바로가기를 만들고 다른 언어의 이름으로 만든 것은 지운다.
; 이름만 바꾸는 것이므로 작업표시줄에 고정한 것은 풀지 않는다. 고정한 것까지 푸는 매크로는 앱을 지울 때만 쓴다.
; 앱 안에서 업데이트하는 중(/UPDATE)이면 있는 바로가기만 고친다. 사용자가 지운 바로가기를 되살리지 않는다.
!macro PANGNOTE_CREATE_WIDGET_LINK dir korean english kind args
  ${If} $UpdateMode = 1
    ${If} ${FileExists} "${dir}\${korean}.lnk"
      !insertmacro PANGNOTE_WRITE_WIDGET_LINK "${dir}" "${korean}" "${kind}" "${args}"
    ${EndIf}
    ${If} ${FileExists} "${dir}\${english}.lnk"
      !insertmacro PANGNOTE_WRITE_WIDGET_LINK "${dir}" "${english}" "${kind}" "${args}"
    ${EndIf}
  ${ElseIf} $LANGUAGE = 1042
    Delete "${dir}\${english}.lnk"
    !insertmacro PANGNOTE_WRITE_WIDGET_LINK "${dir}" "${korean}" "${kind}" "${args}"
  ${Else}
    Delete "${dir}\${korean}.lnk"
    !insertmacro PANGNOTE_WRITE_WIDGET_LINK "${dir}" "${english}" "${kind}" "${args}"
  ${EndIf}
!macroend

!macro PANGNOTE_CREATE_WIDGET_LINKS dir
  !insertmacro PANGNOTE_CREATE_WIDGET_LINK "${dir}" "pangnote 캘린더" "pangnote Calendar" "calendar" "--widget=calendar"
  !insertmacro PANGNOTE_CREATE_WIDGET_LINK "${dir}" "pangnote 세네카 계산기" "pangnote Spine Calculator" "seneca" "--widget=seneca"
  !insertmacro PANGNOTE_CREATE_WIDGET_LINK "${dir}" "pangnote 새 메모" "pangnote New Note" "note" "--new-note"
!macroend

!macro PANGNOTE_DELETE_WIDGET_LINKS dir
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote 캘린더"
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote 세네카 계산기"
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote 새 메모"
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote Calendar"
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote Spine Calculator"
  !insertmacro PANGNOTE_DELETE_WIDGET_LINK "${dir}" "pangnote New Note"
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
