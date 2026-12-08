# BEEKEEPER : HIVE CONTROL (비키퍼 : 하이브 관제실)

> "당신은 하이브를 지키는 관리자다. 하지만 하이브를 지켜 주는 중앙 조직은 매일 당신의 주민들에게 대가를 요구한다."

설치·로그인 없이 PC 및 모바일 브라우저(360px 뷰포트 대응)에서 5~10분 내에 즐길 수 있는 14일 선택형 생존 관리 정적 웹 게임입니다.

- **라이브 플레이**: https://limkyungwan.github.io/beekeeper-hive-control/
- **QA 디버그 모드**: https://limkyungwan.github.io/beekeeper-hive-control/?debug=1

## 주요 특징 (v2.1)

- **14일 × 하루 3교대(오전·오후·야간) 고난도 생존 관리**: 5개 자원(`식량`, `자재`, `인력`, `주민 신뢰`, `감시도`)의 매일 얻는 자원(인력 생산·중앙 지원·자발 협력·모범 배당)과 쓰는 자원(식량 -11·시설 유지비 -4·교대 피로 -2·5일차 이후 감시 압박 +3)을 균형 있게 관리합니다.
- **정기 자재 납부 4단계 수량 선택 (3·6·9·12·14일차)**: 납부일마다 **많이 냄(150%, 감시도 -12)** / **평균치(100%, 감시도 -4)** / **적게 냄(50%, 감시도 +9, 미납 회피)** / **내지 않음(0%, 감시도 +22, 신뢰 -5, 미납 +1)** 중 전략적으로 선택합니다.
- **확률적 대재앙 시스템**: 4~13일차 마감 시 시드 기반 PRNG 확률(24%~48%, 보호망 손상·고감시도 시 증가)로 6종 대재앙(`disasters.json`)이 발생합니다.
- **경로·보유 자원·감시도 조건부 특수 사건**: 초과/축소 납부, 암시장 거래, 명령 거부, 대재앙 직후, 자원 과잉·위기, 감시도 경계(55+/75+)에 반응하는 12종 특수 사건(`E041~E052`)이 발동합니다.
- **한 화면 관제 UI + 선택지·납부 전용 팝업**: 데스크톱에서 바깥 스크롤 없이 관제 연대기와 일일 수지·재앙 위험도가 한 화면에 표시되며, 선택 즉시 좌측 보유 자원이 실시간 동기화됩니다.
- **종이 기밀문서 주간 보고서**: 1주차(7일차)와 2주차(14일차) 마감 시 수입/지출·납부 선택·대재앙 내역과 자원 등락 막대 그래프를 제공합니다.
- **데이터 주도 콘텐츠**: 52개 사건(`events.json`, 특수 12 포함), 6종 대재앙(`disasters.json`), 8개 도감(`records.json`), 6종 엔딩(`endings.json`), 12종 업적·칭호(`achievements.json`).
- **순수 코어 엔진 + 결정론적 시드**: `src/core/*`는 브라우저 전역·`Math.random()` 없이 Mulberry32 시드 PRNG로 동작하며, 같은 시드로 재도전할 수 있습니다.
- **무에셋(Asset-less) 자급 구조**: 인라인 SVG + 순수 CSS + Web Audio API 5종 효과음.

## Antigravity 인계 & 기획 문서 (다른 PC에서 이어서 작업할 때)

다른 PC에서 이 저장소를 클론해 Antigravity로 열면 아래 문서를 통해 현재 작업 현황과 규칙을 자동으로 이어받을 수 있습니다.

- [GEMINI.md](./GEMINI.md) — 새 Antigravity 세션 자동 로드 온보딩 지침
- [AGENTS.md](./AGENTS.md) — 아키텍처·보안·멱등성·무에셋 개발 절대 규칙
- [docs/ANTIGRAVITY_HANDOFF.md](./docs/ANTIGRAVITY_HANDOFF.md) — 상세 작업 현황, 커밋 이력, 예정 백로그
- [docs/WORK_STATUS.txt](./docs/WORK_STATUS.txt) — 평문 작업 현황 요약 로그
- [docs/beekeeper_hive_control_spec.txt](./docs/beekeeper_hive_control_spec.txt) — v2.0 현행 반영 통합 기획서

## 프로젝트 구조

```text
.
├── .github/workflows/deploy.yml       # GitHub Pages 자동 검증·빌드·배포
├── GEMINI.md                          # Antigravity 새 세션 자동 온보딩 규칙
├── AGENTS.md                          # 개발 절대 규칙
├── docs/
│   ├── ANTIGRAVITY_HANDOFF.md         # 상세 작업 현황 및 인계서
│   ├── WORK_STATUS.txt                # 평문 작업 현황 로그
│   └── beekeeper_hive_control_spec.txt # 통합 기획서 (v2.0 + v0.3 원안)
├── index.html                         # 엔트리 HTML 및 OG 메타태그
├── package.json
├── vite.config.js                     # base: './' (GitHub Pages 서브경로 호환)
├── public/favicon.svg                 # 육각형 심볼 파비콘
├── src/
│   ├── main.js                        # 부트스트랩, 팝업 제어, 실시간 동기화, 단축키
│   ├── core/                          # 순수 게임 로직 (constants, prng, state, conditions, disasters, engine, events, achievements)
│   ├── infra/                         # storage.js (LocalStorage v3 마이그레이션/복구), audio.js (Web Audio 신스)
│   ├── ui/                            # renderer.js, debugPanel.js, styles/main.css
│   └── data/                          # events.json (52), disasters.json (6), records.json (8), endings.json (6), achievements.json (12)
├── scripts/
│   ├── validate-data.mjs              # JSON 데이터 무결성 검증
│   └── simulate.mjs                   # 300판 밸런스·재앙·납부·특수사건 시뮬레이터 & 6엔딩 도달 검증
└── tests/
    └── engine.test.mjs                # Node 내장 테스트 러너(node --test) 단위 테스트 (T01~T13)
```

## 로컬 실행 및 검증 방법

사전 요구사항: **Node.js 20 이상**

```bash
# 1. 의존성 설치
npm install

# 2. 개발 서버 실행
npm run dev

# 3. 데이터 무결성 검증 (40사건 / 8도감 / 6엔딩 / 10업적)
npm run validate

# 4. 코어 엔진 단위 테스트 (T01~T10)
npm test

# 5. 300판 밸런스 시뮬레이션 및 6종 엔딩 도달 검증
npm run simulate

# 6. 프로덕션 빌드 및 로컬 프리뷰
npm run build
npm run preview
```

> **Windows PowerShell 실행 정책 오류(`npm.ps1` 로드 차단) 발생 시**: `npm` 대신 `npm.cmd` (예: `npm.cmd run dev`, `npm.cmd test`)를 사용하세요.
