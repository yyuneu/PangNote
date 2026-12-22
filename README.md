<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
  <img src=".github/assets/logo-light.svg" alt="pangnote" width="236">
</picture>

<h3>메모와 할 일을 한곳에서</h3>

생각은 가볍게, 기록은 안전하게.

**한국어** &nbsp;|&nbsp; [English](README.en.md)

[![Release](https://img.shields.io/github/v/release/yyuneu/PangNote?style=flat-square&label=release&labelColor=4F4F55&color=9B72D2)](https://github.com/yyuneu/PangNote/releases/latest) [![Platform](https://img.shields.io/badge/platform-Windows-4B7FBD?style=flat-square&labelColor=4F4F55)](#설치) [![License](https://img.shields.io/badge/license-MIT-5F9E78?style=flat-square&labelColor=4F4F55)](LICENSE) [![Storage](https://img.shields.io/badge/storage-Local-9B72D2?style=flat-square&labelColor=4F4F55)](#데이터와-개인정보)

<a href="https://github.com/yyuneu/PangNote/releases/latest">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/download-dark.svg">
    <img src=".github/assets/download-light.svg" alt="Windows용 다운로드" width="702">
  </picture>
</a>

Windows 10 / 11 x64 · 무료 · 오픈소스

[주요 기능](#주요-기능) &nbsp;·&nbsp; [설치](#설치) &nbsp;·&nbsp; [기술 스택](#기술-스택) &nbsp;·&nbsp; [개발 환경](#개발-환경) &nbsp;·&nbsp; [라이선스](#라이선스)

</div>

---

pangnote(팡노트)는 메모, 할 일, 일정을 함께 관리하는 Windows용 데스크톱 애플리케이션입니다. 메모의 문단을 할 일로 바꾸고 마감일을 정하면 캘린더에 표시됩니다. 자주 보는 메모와 달력은 바탕화면에 별도 창으로 띄울 수 있습니다.

계정 없이 오프라인에서 사용할 수 있으며, 모든 기록은 사용자의 PC에 저장됩니다.

## 주요 기능

### 메모와 할 일

<img src=".github/assets/poster-02-main-app.webp" alt="메인 앱. 사이드바, 메모 목록, 편집기로 구성된 화면. 열린 메모에 할 일과 마감일, 파일 링크, 눌러서 복사하는 글자가 있음" width="100%">

- 제목, 목록, 인용문, 코드 블록 등의 서식과 Markdown 입력 규칙 지원
- 문단 단위로 체크박스를 켜고 마감일과 D-Day 표시
- 폴더, 즐겨찾기, 정렬, 색상 필터로 메모 분류

### 바탕화면 메모

<img src=".github/assets/poster-03-memo-widget.webp" alt="바탕화면 메모. 색이 다른 여러 메모를 각각 독립된 창으로 표시" width="100%">

- 메모마다 독립된 창으로 열고, 필요한 창만 항상 위에 고정
- 열어 둔 메모 창은 앱을 다시 실행할 때 같은 위치에 복원
- 시작 메뉴의 **pangnote 새 메모** 바로가기로 새 메모 창 열기

### 캘린더

<img src=".github/assets/poster-04-calendar.webp" alt="캘린더. 월간 달력에서 일정과 메모의 할 일을 날짜별로 확인" width="100%">

- 메모의 마감일과 일정을 월간, 주간, 일간, 목록 보기로 확인
- 캘린더에서 할 일을 완료하면 메모에도 반영
- 매일, 매주, 매월, 매년 반복 일정 지원

### 위젯과 부가 기능

항목을 펼치면 화면과 설명을 볼 수 있습니다.

<details>
<summary><strong>캘린더 위젯</strong> · 바탕화면에서 일정 확인</summary>
<br>

<img src=".github/assets/poster-05-calendar-widget.webp" alt="캘린더 위젯의 미니형, 기본형, 오늘 중심형" width="100%">

| 유형 | 표시 내용 |
|---|---|
| 기본형 | 월간 달력과 선택한 날짜의 일정과 할 일 |
| 오늘 중심형 | 오늘의 일정과 할 일 |
| 미니형 | 작은 크기의 월간 달력 |

위젯의 색상과 투명도를 설정할 수 있으며, 창의 위치와 크기는 다음 실행 때 복원됩니다.

</details>

<details>
<summary><strong>파일·폴더 링크</strong> · 메모에서 작업 자료 열기</summary>
<br>

<img src=".github/assets/poster-07-file-link.webp" alt="파일, 폴더, 네트워크 경로를 연결한 메모와 링크를 추가하고 여는 순서" width="100%">

로컬 파일과 폴더, NAS 등의 네트워크 경로를 메모에 연결합니다. 원본 파일은 복사하지 않고 경로만 저장합니다.

</details>

<details>
<summary><strong>세네카 계산기</strong> · 책등 두께와 표지 작업 크기 계산</summary>
<br>

<img src=".github/assets/poster-08-seneca.webp" alt="세네카 계산기. 용지와 페이지 수로 책등 두께와 표지 작업 크기를 계산" width="100%">

용지 종류와 평량, 페이지 수, 인쇄 방식으로 책등 두께를 계산하고 판형, 도련, 날개를 반영한 표지 펼침면 크기를 구합니다. 계산 결과는 복사하거나 메모에 추가할 수 있습니다.

> 용지 두께와 제본 조건은 제작 환경에 따라 달라집니다. 계산 결과는 참고용이며, 제작 전에 인쇄업체의 규격을 확인해야 합니다.

</details>

<details>
<summary><strong>테마와 사용자 지정</strong> · 색상과 글꼴 설정</summary>
<br>

<img src=".github/assets/poster-06-theme.webp" alt="여러 색상 테마를 적용한 메인 앱" width="100%">

7가지 기본 색상 중에서 고르거나 배경색, 강조색, 글자색을 HEX 코드로 직접 지정할 수 있습니다. 글꼴은 PC에 설치된 글꼴을 사용하며 메모별로 다르게 설정할 수 있습니다.

화면은 한국어와 영어로 표시할 수 있습니다. 처음에는 Windows의 언어를 따르며 **설정 > 일반 > 언어**에서 바꿀 수 있습니다.

</details>

## 설치

1. [최신 릴리스](https://github.com/yyuneu/PangNote/releases/latest)에서 `pangnote_<버전>_x64-setup.exe`를 다운로드합니다.
2. 설치 파일을 실행하고 안내에 따라 설치합니다.

현재 사용자 계정에 설치되므로 관리자 권한이 필요하지 않습니다.

> [!NOTE]
> 설치 파일에 코드 서명이 적용되어 있지 않아 Windows SmartScreen 경고가 표시될 수 있습니다. 이 저장소의 릴리스에서 받은 파일인지 확인한 후 **추가 정보 → 실행**을 선택합니다.
>
> WebView2 Runtime이 없는 PC에서는 설치 중에 인터넷 연결이 필요합니다. 설치 후에는 오프라인에서 사용할 수 있습니다.

새 버전이 나오면 열려 있는 모든 창에 알림이 표시됩니다. 알림은 닫을 때까지 남고, 한 창에서 닫으면 모두 닫힙니다. 알림이나 **설정 > 일반 > 업데이트**에서 **업데이트**를 누르면 앱이 새 버전을 받아 설치한 뒤 다시 열립니다. 메모와 설정, 띄워 둔 창은 그대로 유지됩니다. Microsoft Store 버전은 Microsoft Store를 통해 설치합니다.

설치 파일을 직접 실행해 업데이트할 때 이전 버전의 제거 여부를 묻는 화면이 나오면 **제거하지 않기**를 선택합니다. 제거한 뒤 설치하면 작업 표시줄에 고정한 아이콘과 바로가기가 사라집니다.

## 데이터와 개인정보

계정 등록, 클라우드 동기화, 사용 기록 수집 기능이 없습니다. 메모와 설정은 모두 PC의 SQLite 데이터베이스에 저장됩니다.

| 사용하는 버전 | 데이터 위치 |
|---|---|
| 설치 파일 | `%LOCALAPPDATA%\com.pangnote.desktop` |
| Microsoft Store 버전을 한 번이라도 실행한 경우 | `%USERPROFILE%\.pangnote` |

Microsoft Store 버전은 처음 실행할 때 기존 데이터를 복사합니다. 원본은 지우지 않으며, 이후에는 두 버전이 같은 데이터를 사용합니다. 어느 한쪽을 제거해도 이 폴더는 삭제되지 않습니다.

> [!IMPORTANT]
> 설치 파일 버전에서 Microsoft Store 버전으로 바꿀 때는 알림 영역의 pangnote를 종료하고 Microsoft Store 버전을 실행합니다. 메모를 옮긴 뒤 이전 버전을 제거할지 묻는 창이 나오며, **예**를 누르면 설치 파일 버전을 제거합니다. 설치 파일 버전을 계속 사용하려면 0.5.0 이상으로 업데이트합니다. 이전 버전은 옮긴 데이터를 열지 않습니다.

### 개인정보 처리방침

pangnote는 개인정보를 수집하거나 판매하거나 제3자에게 제공하지 않습니다.

- **저장하는 정보**: 메모, 이미지, 일정, 계산 기록, 설정은 위 표의 폴더에만 저장합니다.
- **인터넷 사용**: 새 버전을 확인하고 내려받을 때와 패치노트를 열 때만 사용합니다. 메모를 비롯한 앱의 데이터는 전송하지 않습니다.
- **접속하는 곳**: 설치 파일 버전은 GitHub에서, Microsoft Store 버전은 Microsoft Store에서 새 버전을 확인하고 받습니다. 패치노트의 글과 이미지는 두 버전 모두 GitHub에서 받습니다. 접속할 때 IP 주소와 같은 통신 정보가 해당 서비스에 전달되며, 각 서비스의 개인정보 처리방침을 따릅니다.
- **자동 확인 끄기**: 새 버전은 앱을 실행할 때와 그 뒤 하루에 한 번 확인합니다. 설정의 **일반 → 새 버전 알림**에서 끌 수 있습니다.
- **데이터 삭제**: 앱에서 지운 메모는 30일 동안 보관하며, 백업에는 그 백업이 정리될 때까지 남습니다. 모두 삭제하려면 앱을 제거한 뒤 위 표의 폴더를 삭제합니다. 설치 파일 버전에서 Microsoft Store 버전으로 바꾼 경우 옮기기 전의 데이터가 남아 있으므로 두 폴더를 모두 삭제합니다. 폴더를 삭제하면 백업도 함께 사라지며 되돌릴 수 없습니다.
- **문의**: [GitHub Issues](https://github.com/yyuneu/PangNote/issues)

### 저장과 복구

| 항목 | 동작 |
|---|---|
| 자동 저장 | 수정한 내용을 자동으로 저장하고, 실패하면 내용을 유지한 채 재시도 |
| 자동 백업 | 하루 한 번 PC에 백업하고 최근 7개 이상 보관 |
| 백업 복원 | 설정에서 백업을 선택해 복원. 복원 직전의 데이터도 별도로 백업 |
| 변경 이력 | 메모마다 최근 50개의 이전 버전을 보관하고 복원 지원 |
| 삭제 복구 | 삭제한 메모를 30일 동안 보관. 설정의 **지운 메모**에서 복구 |

## 기술 스택

| 영역 | 기술 |
|---|---|
| 데스크톱 프레임워크 | Tauri 2 |
| 백엔드 | Rust |
| 프론트엔드 | Svelte 5, TypeScript, Vite |
| 편집기 | Tiptap 3 (ProseMirror) |
| 데이터베이스 | SQLite (rusqlite) |
| 테스트 | Vitest, Cargo test |

### 구조

```text
src/                    Svelte 화면
├─ lib/editor/          편집기 확장
├─ lib/save/            자동 저장과 재시도
├─ lib/ipc/             Rust 명령 호출
└─ lib/windows/         메인, 메모, 위젯 창
src-tauri/
├─ src/commands/        화면에서 호출하는 명령
├─ src/storage/         저장, 검색, 백업, 변경 이력
├─ migrations/          데이터베이스 마이그레이션
└─ tests/               저장소 통합 테스트
```

화면은 Tauri IPC로 Rust 명령을 호출하며 데이터베이스에 직접 접근하지 않습니다. 쓰기는 전용 스레드 하나가 순서대로 처리하고 조회는 읽기 전용 연결을 사용합니다. SQLite는 WAL 모드와 `synchronous=FULL`로 동작합니다.

## 개발 환경

| 도구 | 요구사항 |
|---|---|
| Node.js | 24 이상 |
| pnpm | 10 |
| Rust | 1.92 이상 (MSVC 툴체인) |
| 빌드 도구 | MSVC C++ Build Tools, Windows SDK |
| 런타임 | WebView2 Runtime |

```bash
# 의존성 설치
pnpm install

# 개발 모드 실행
pnpm tauri dev

# 설치 파일(NSIS) 빌드
pnpm tauri build
```

설치 파일은 `src-tauri/target/release/bundle/nsis/`에 생성됩니다.

> [!IMPORTANT]
> 개발 모드는 설치된 pangnote와 같은 데이터 폴더를 사용합니다. 기존 메모가 있다면 실행하기 전에 백업합니다.

### 검사와 테스트

```bash
# 타입 검사와 프론트엔드 테스트
pnpm check
pnpm test

# Rust 테스트와 정적 검사
cd src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
```

### 릴리스

`v`로 시작하는 태그를 푸시하면 GitHub Actions가 Windows 설치 파일을 빌드해 릴리스 노트와 함께 GitHub Releases에 올립니다. 저장소에 Partner Center 정보가 등록되어 있으면 MSIX 패키지를 만들어 Microsoft Store에도 제출합니다. 태그는 `src-tauri/tauri.conf.json`의 버전과 일치해야 합니다.

## 피드백 및 기여

버그 제보와 개선 제안은 [GitHub Issues](https://github.com/yyuneu/PangNote/issues)에 등록해 주세요. 버그 수정, 기능 개선, 문서 보완을 위한 Pull Request도 환영합니다.

## 라이선스

[MIT License](LICENSE)에 따라 배포됩니다. 함께 배포되는 외부 라이브러리와 글꼴의 라이선스는 [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt)에 있으며, 의존성을 변경하면 `pnpm notices`로 갱신합니다.
