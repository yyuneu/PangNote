# pangnote

Windows용 로컬 메모 및 할 일 관리 데스크톱 애플리케이션이다.

바탕화면에 독립 메모 창을 띄워 빠르게 기록하고, 문단 단위로 체크박스와 마감일을 관리한다. 모든 데이터는 로컬 SQLite에 저장하며 인터넷 연결 없이 동작한다.

## 주요 특징

- 문단(Block) 기반 WYSIWYG 편집기와 Markdown 입력 규칙
- 문단 단위 체크박스, 마감일, D-Day 표시
- 여러 메모를 독립 창으로 열어 바탕화면에 배치
- 변경 즉시 저장, 자동 백업, 버전 히스토리, 휴지통
- 계정, 클라우드 동기화, 텔레메트리 없음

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
pnpm tauri build      # 배포용 빌드
```

## 개발 상태

Phase 1(기술 검증) 진행 중이다. 저장 안정성, 한글 IME, 문단 단위 편집, 실제 메모리 사용량을 먼저 검증한 뒤 기능과 디자인을 확대한다. 현재 화면은 프론트엔드와 Rust 코어의 연결을 확인하는 용도이며 메모 기능은 구현되어 있지 않다.
