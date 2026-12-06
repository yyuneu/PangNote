<p align="center">
  <img src=".github/assets/poster-01-cover.webp" alt="pangnote — 메모와 할 일을 한곳에서" width="100%">
</p>

# pangnote

**생각은 가볍게, 기록은 안전하게.**

pangnote(팡노트)는 메모와 할 일을 하나의 공간에서 관리할 수 있는 Windows용 로컬 데스크톱 애플리케이션입니다.

떠오르는 생각을 자유롭게 기록하고, 문단 단위로 할 일과 마감일을 설정할 수 있습니다. 자주 확인하는 메모는 바탕화면에 띄워 다른 작업 중에도 편리하게 확인할 수 있습니다.

복잡한 기능보다는 기록에 집중할 수 있는 환경, 가벼운 사용감, 안정적인 데이터 저장을 지향합니다.

별도의 계정이나 인터넷 연결 없이 사용할 수 있으며, 모든 기록은 사용자의 PC에 저장됩니다.

## 주요 기능

### 메인 앱

<img src=".github/assets/poster-02-main-app.webp" alt="메인 앱 — 메모, 할 일, 예정 항목을 한 화면에서 관리" width="100%">

- 문단(Block) 기반 WYSIWYG 편집기와 Markdown 입력 규칙
- 제목, 굵게, 기울임, 밑줄, 취소선, 글머리 기호, 번호 목록
- Enter와 Shift + Enter를 구분하는 문단 단위 편집
- 원하는 문단을 체크박스로 바꾸고 마감일과 D-Day 표시
- 할 일과 예정된 항목 모아보기
- 제목과 본문 통합 검색, 폴더 분류, 즐겨찾기와 정렬
- 키보드 단축키와 언제든 다시 볼 수 있는 사용법 안내

### 바탕화면 메모

<img src=".github/assets/poster-03-memo-widget.webp" alt="메모 위젯과 편집 — 바탕화면에서 확인하고 필요할 때 편집" width="100%">

- 여러 메모를 독립적인 창으로 실행
- 항상 위에 고정하여 작업 중에도 확인
- 편집하는 동안에만 나타나는 서식 도구
- 메모 창에서 고친 내용이 메인 앱에 바로 반영
- 메모마다 고를 수 있는 파스텔 색상
- Windows 작업 표시줄 알림 영역을 통한 빠른 접근

### 캘린더

<img src=".github/assets/poster-04-calendar.webp" alt="캘린더 — 메모와 할 일이 연결되는 일정 관리" width="100%">

- 월, 주, 일, 목록 보기
- 메모에 설정한 마감일과 할 일을 날짜별로 확인
- 일정 추가와 수정, 매일·매주·매월·매년 반복 일정
- 캘린더에서 완료한 할 일은 메모의 체크박스에도 반영

### 캘린더 위젯

<img src=".github/assets/poster-05-calendar-widget.webp" alt="독립 캘린더 위젯 — 기본형, 오늘 중심형, 미니형" width="100%">

- 메인 앱과 분리된 독립 창으로 바탕화면에서 확인
- 기본형, 오늘 중심형, 미니형 중에서 선택
- 항상 위에 고정, 창 위치와 크기 기억
- 메인 앱과 같은 일정과 할 일 데이터를 사용

### 파일·폴더 링크

<img src=".github/assets/poster-07-file-link.webp" alt="파일·폴더 링크 — 메모 안에서 바로 열고 참조" width="100%">

- 메모 안에 파일, 폴더, 네트워크 경로(NAS) 연결
- 찾아보기 또는 경로 직접 입력
- 클릭해서 열기, 경로 복사, 링크 수정과 제거
- 파일을 복사하지 않고 경로만 저장

### 세네카 계산기

<img src=".github/assets/poster-08-seneca.webp" alt="세네카 계산기 — 책등 두께와 작업 크기 계산" width="100%">

- 용지 종류와 평량을 골라 책등 두께 계산
- 용지 1장 두께(μm), 양면·단면 인쇄, 내지 페이지 수, 표지·제본 보정값 입력
- 판형, 도련, 날개를 반영한 표지 펼침면 작업 크기 계산
- 계산 기록과 즐겨찾기, 사용자 지정 용지 등록
- 계산 내역을 복사하거나 메모에 추가

### 테마와 사용자 지정

<img src=".github/assets/poster-06-theme.webp" alt="테마와 사용자 지정 — 테마, 색상, 글꼴 설정" width="100%">

- 라벤더, 로즈, 버터, 세이지, 스카이, 샌드, 화이트 블루 테마
- 바탕색, 강조색, 글자색을 직접 골라 나만의 색 만들기
- 기본 글꼴 변경
- 메인 앱의 테마를 바탕으로 캘린더 위젯과 계산기 위젯의 색 지정

### 안정적인 데이터 관리

- 변경 사항을 즉시 반영하는 자동 저장
- SQLite 기반 로컬 데이터 저장
- 자동 백업 및 데이터 복원
- 버전 히스토리를 통한 이전 기록 복원
- 지운 메모의 실행 취소와 되돌리기

계정 등록, 클라우드 동기화, 사용자 행동 수집 및 텔레메트리를 사용하지 않습니다.

## 설치

[최신 버전 다운로드](https://github.com/yyuneu/PangNote/releases/latest)

1. GitHub Releases에서 `pangnote_<버전>_x64-setup.exe`를 다운로드합니다.
2. 설치 파일을 실행하고 안내에 따라 설치합니다.
3. pangnote를 실행하여 메모를 작성합니다.

현재 사용자 계정에 설치되므로 관리자 권한이 필요하지 않습니다.

WebView2 Runtime이 설치되어 있지 않은 환경에서는 설치 과정에서 해당 구성 요소를 다운로드하기 위해 인터넷 연결이 필요할 수 있습니다. 설치가 완료된 이후에는 오프라인 환경에서도 사용할 수 있습니다.

> 현재 설치 파일에는 코드 서명이 적용되어 있지 않아 Windows SmartScreen 경고가 표시될 수 있습니다. 공식 GitHub Releases에서 다운로드한 파일인지 확인한 후, 필요한 경우 `추가 정보 → 실행`을 선택하여 설치를 진행해 주세요.

## 기술 스택

가벼운 데스크톱 실행 환경과 안정적인 데이터 관리를 위해 Tauri와 Rust를 기반으로 개발했습니다.

| 영역 | 기술 |
| --- | --- |
| Desktop Framework | Tauri 2 |
| Core / Backend | Rust |
| Frontend | Svelte 5, TypeScript, Vite |
| Editor | Tiptap Core / ProseMirror |
| Database | SQLite (rusqlite) |
| Target OS | Windows 10 / 11 x64 |

## 개발 환경

로컬 개발 및 빌드를 위해 다음 환경이 필요합니다.

| 도구 | 요구사항 |
| --- | --- |
| Node.js | 24 이상 |
| pnpm | 10 |
| Rust | 1.92 이상 (MSVC Toolchain) |
| Build Tools | MSVC C++ Build Tools, Windows SDK |
| Runtime | WebView2 Runtime |

## 개발 및 빌드

저장소를 복제한 후 프로젝트 디렉터리에서 다음 명령을 실행합니다.

```powershell
# 의존성 설치
pnpm install

# 개발 모드 실행
pnpm tauri dev

# 타입 검사
pnpm check

# 배포용 설치 파일(NSIS) 빌드
pnpm tauri build

# 외부 라이브러리 라이선스 고지 갱신
pnpm notices
```

빌드가 완료되면 다음 경로에서 Windows 설치 파일을 확인할 수 있습니다.

```text
src-tauri/target/release/bundle/nsis/
```

## 릴리스

GitHub Actions를 통해 Windows 설치 파일의 빌드 및 배포를 자동화합니다.

`v`로 시작하는 버전 태그(예: `v0.1.0`)를 푸시하면 GitHub Actions가 설치 파일을 빌드하고 해당 버전의 GitHub Release에 업로드합니다.

릴리스 태그의 버전 번호는 `src-tauri/tauri.conf.json`에 정의된 애플리케이션 버전과 일치해야 합니다.

## 피드백 및 기여

사용 중 발견한 오류, 불편한 점, 개선 아이디어는 [GitHub Issues](https://github.com/yyuneu/PangNote/issues)를 통해 자유롭게 남겨 주세요.

버그 수정, 기능 개선, 문서 보완 등 프로젝트에 대한 기여도 환영합니다.

## 라이선스

pangnote는 [MIT 라이선스](LICENSE)에 따라 배포되는 오픈소스 소프트웨어입니다.

함께 배포되는 외부 라이브러리 및 서체의 라이선스 정보는 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)에서 확인할 수 있습니다.

프로젝트의 의존성이 변경된 경우 `pnpm notices` 명령으로 라이선스 고지 문서를 갱신합니다.

---

<p align="center">
  작은 생각부터 중요한 기록까지, 나만의 공간에.
  <br>
  <strong>pangnote.</strong>
</p>
