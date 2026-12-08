# BEEKEEPER : HIVE CONTROL (비키퍼 : 하이브 관제실)

> "당신은 하이브를 지키는 관리자다. 그러나 하이브를 지켜 주는 조직은 매일 당신의 보호 대상에게 대가를 요구한다."

설치·로그인 없이 PC 및 모바일 브라우저(360px 뷰포트 대응)에서 5~10분 내에 즐길 수 있는 14일 선택형 생존 관리 정적 웹 게임입니다.

## 주요 특징

- **단일 하이브(HIVE-017) 14일 생존 평가**: 5개 자원(`식량 F`, `자재 M`, `인력 W`, `주민 신뢰 T`, `감시도 S`) 관리 및 3일 주기 자재 할당량 납부(`3/6/9/12/14일`)
- **데이터 주도 콘텐츠**: 24개 사건(`events.json`), 8개 기밀 도감(`records.json`), 6종 엔딩(`endings.json`, 생존 3 + 실패 3)
- **순수 코어 엔진 + 결정론적 PRNG**: `src/core/*`는 DOM·스토리지·`Math.random()`에 의존하지 않고 Mulberry32(`rngState`)로 동작
- **상태 머신 멱등성 & 자동 저장**: `menu -> event -> result -> settlement -> event / ending` 흐름 유지, 새로고침 시 중복 정산 없이 복원
- **무에셋(Asset-less) 단말기 UI**: 인라인 SVG, 순수 CSS CRT 스캔라인(설정 토글) 및 위험 경보 펄스, Web Audio API 프로시저럴 5종 효과음
- **PC 단축키 & 모바일 최적화**: 키보드 `1`/`2`/`3` 선택 및 `Enter`/`Space` 진행, 360px 모바일 상단 2단 바 고정, 결과 요약 클립보드 복사
- **QA 디버그 패널**: URL 뒤에 `?debug=1`을 붙여 접속하면 자원/날짜/플래그/강제 사건 출현 패널 활성화

## 프로젝트 구조

```text
.
├── .github/workflows/deploy.yml   # GitHub Pages 자동 검증·빌드·배포
├── AGENTS.md                      # 아키텍처·보안·멱등성 개발 규칙
├── index.html                     # 엔트리 HTML 및 OG 메타태그
├── package.json
├── vite.config.js                 # base: './' (GitHub Pages 서브경로 호환)
├── public/favicon.svg             # 육각형 심볼 파비콘
├── src/
│   ├── main.js                    # 부트스트랩 및 이벤트/키보드 바인딩
│   ├── core/                      # 순수 게임 로직 (constants, prng, state, conditions, engine, events)
│   ├── infra/                     # storage.js (LocalStorage/복구), audio.js (Web Audio 신스)
│   ├── ui/                        # renderer.js, debugPanel.js, styles/main.css
│   └── data/                      # events.json (24), records.json (8), endings.json (6)
├── scripts/
│   ├── validate-data.mjs          # JSON 데이터 무결성 검증
│   └── simulate.mjs               # 300판 자동 밸런스 시뮬레이터 & 6엔딩 도달 검증
└── tests/
    └── engine.test.mjs            # Node 내장 테스트 러너(node --test) 단위 테스트
```

## 로컬 실행 및 검증 방법

사전 요구사항: **Node.js 20 이상**

```bash
# 1. 의존성 설치
npm install

# 2. 개발 서버 실행
npm run dev

# 3. 데이터 무결성 검증 (24사건 / 8도감 / 6엔딩)
npm run validate

# 4. 코어 엔진 단위 테스트 (T01~T09)
npm test

# 5. 300판 밸런스 시뮬레이션 및 6종 엔딩 도달 검증
npm run simulate

# 6. 프로덕션 빌드 및 로컬 프리뷰
npm run build
npm run preview
```

> **Windows PowerShell 실행 정책 오류(`npm.ps1` 로드 차단) 발생 시**: `npm` 대신 `npm.cmd` (예: `npm.cmd run dev`, `npm.cmd test`)를 사용하세요.

## GitHub 저장소 등록 및 GitHub Pages 배포 가이드

### 1단계: GitHub에 새 저장소 생성
1. [GitHub](https://github.com/new)에서 새 공개(Public) 저장소를 생성합니다 (예: `beekeeper-hive-control`).
2. `Add a README file` / `.gitignore` 옵션은 체크하지 않고 빈 저장소로 만듭니다.

### 2단계: 프로젝트 업로드 (Git CLI 사용 시)

```bash
git init -b main
git add .
git commit -m "feat: implement BEEKEEPER HIVE CONTROL v1.0 with GitHub Pages CI"
git remote add origin https://github.com/<본인_아이디>/beekeeper-hive-control.git
git push -u origin main
```

> Git CLI가 설치되어 있지 않다면 **GitHub Desktop**에서 본 폴더를 추가해 Publish하거나, GitHub 웹 저장소에서 `node_modules`와 `dist`를 제외한 모든 파일(숨김 폴더 `.github/` 포함)을 업로드할 수 있습니다.

### 3단계: GitHub Pages 활성화
1. GitHub 저장소 상단 탭에서 **Settings** → 좌측 메뉴 **Pages**로 이동합니다.
2. **Build and deployment** → **Source**를 **`GitHub Actions`**로 선택합니다.
3. `main` 브랜치에 푸시가 완료되면 **Actions** 탭의 `Deploy to GitHub Pages` 워크플로가 자동으로 다음을 실행합니다:
   - `npm ci` → `npm run validate` → `npm test` → `npm run simulate` → `npm run build` → GitHub Pages 자동 배포
4. 배포 완료 후 `https://<본인_아이디>.github.io/<저장소_이름>/` 주소에서 바로 플레이할 수 있습니다.

### QA 디버그 모드 접속
배포된 주소 또는 로컬 주소 뒤에 `?debug=1`을 추가하세요:
- 예: `https://<본인_아이디>.github.io/beekeeper-hive-control/?debug=1`
