<p align="center">
  <img src=".github/assets/poster-1.png" alt="pangnote — 메모와 할 일을 한곳에서" width="100%">
</p>
<p align="center">
  <img src=".github/assets/poster-2.png" alt="메인 화면 한눈에 보기" width="49%">
  <img src=".github/assets/poster-3.png" alt="바탕화면 메모로 바로 보기" width="49%">
</p>
<p align="center">
  <img src=".github/assets/poster-4.png" alt="작성과 편집은 빠르게" width="49%">
  <img src=".github/assets/poster-5.png" alt="설정과 저장은 단순하게" width="49%">
</p>

# pangnote

Windows용 로컬 메모 및 할 일 관리 데스크톱 애플리케이션이다.

바탕화면에 독립 메모 창을 띄워 빠르게 기록하고, 문단 단위로 체크박스와 마감일을 관리한다. 모든 데이터는 로컬 SQLite에 저장하며 인터넷 연결 없이 동작한다.

## 주요 특징

- 문단(Block) 기반 WYSIWYG 편집기와 Markdown 입력 규칙
- 문단 단위 체크박스, 마감일, D-Day 표시
- 여러 메모를 독립 창으로 열어 바탕화면에 배치
- 제목과 본문 검색, 폴더, 작업 표시줄 알림 영역 아이콘
- 변경 즉시 저장, 자동 백업, 버전 히스토리, 휴지통
- 계정, 클라우드 동기화, 텔레메트리 없음

## 설치

[Releases](https://github.com/yyuneu/PangNote/releases/latest)에서 `pangnote_<버전>_x64-setup.exe`를 내려받아 실행한다. 현재 사용자 계정에 설치되며 관리자 권한이 필요 없다. WebView2 Runtime이 없는 PC에서는 설치 중에 인터넷으로 내려받는다.

설치 파일은 코드 서명이 되어 있지 않아 Windows SmartScreen 경고가 나타날 수 있다. "추가 정보 → 실행"으로 설치한다.

## 기술 스택

| 영역 | 기술 |
|---|---|
| Desktop Framework | Tauri 2 |
| Core / Backend | Rust |
| Frontend | Svelte 5, TypeScript, Vite |
| Editor | Tiptap Core / ProseMirror |
| Database | SQLite (rusqlite) |
| Target OS | Windows 10 / 11 x64 |

## 개발 환경

| 도구 | 버전 |
|---|---|
| Node.js | 24 이상 |
| pnpm | 10 |
| Rust | 1.92 이상 (MSVC toolchain) |
| 기타 | MSVC C++ 빌드 도구, Windows SDK, WebView2 Runtime |

## 개발 명령

```powershell
pnpm install          # 의존성 설치
pnpm tauri dev        # 개발 모드 실행
pnpm check            # 타입 검사
pnpm tauri build      # 배포용 설치 파일(NSIS) 빌드
pnpm notices          # 외부 라이브러리 라이선스 고지 갱신
```

설치 파일은 `src-tauri/target/release/bundle/nsis/`에 만들어진다. `v`로 시작하는 태그(예: `v0.1.0`)를 올리면 GitHub Actions가 설치 파일을 만들어 같은 이름의 릴리스에 올린다. 태그는 `src-tauri/tauri.conf.json`의 `version`과 같아야 한다. 현재 사용자 계정에 설치하며, WebView2 Runtime이 없는 PC에서는 설치 중에 인터넷으로 내려받는다.

## 라이선스

[MIT 라이선스](LICENSE)로 배포한다. 함께 배포하는 외부 라이브러리와 서체의 라이선스는 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)에 있다. 의존성을 바꾸면 `pnpm notices`로 갱신한다.
