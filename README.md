# BEEKEEPER : HIVE CONTROL (비키퍼 : 하이브 관제실)

> "당신은 하이브를 지키는 관리자다. 하지만 하이브를 지켜 주는 중앙 조직은 매일 당신의 주민들에게 대가를 요구한다."

설치·로그인 없이 PC 및 모바일 브라우저(360px 뷰포트 대응)에서 5~10분 내에 즐길 수 있는 14일 선택형 생존 관리 정적 웹 게임입니다.

- **라이브 플레이**: https://limkyungwan.github.io/beekeeper-hive-control/
- **QA 디버그 모드**: https://limkyungwan.github.io/beekeeper-hive-control/?debug=1

## 주요 특징 (v2.2.4)

- **5장면 세계관 오프닝 인트로 (`src/data/intro.json`)**: 최초 접속 시 외부 위협 → 비키퍼 보호 체계 → 하이브 계약 공동체 → HIVE-017 전임자 배제 → 중앙 관제국 권한 이관 및 `업무 시작`까지 약 25~30초 분량의 산업 관제 브리핑 인트로가 재생됩니다(클릭·`Space` 진행, `Esc` 건너뛰기, 메뉴의 `오프닝 인트로` 버튼 또는 `?intro=1`로 언제든 재시청 가능).

- **상황 가독성 강화 통제실 모니터 + 볼록 CRT 브라운관 선택 팝업**: 배경 메인 화면에 전체 관제 연대기와 하단 도착 보고 바를 유지하고, 사건 선택 팝업에 옛 브라운관 모니터의 볼록한 유리 곡면·반사광·비네팅·눈이 편안한 미세 아날로그 노이즈·완만한 형광 스윕 효과(설정에서 ON/OFF 가능)와 큰 활자(`16.5px`) 상황 브리핑을 적용했습니다(호버 시 수치 표시 모드 지원).
- **정기 자재 납부 열린 철제 컨테이너 박스 적재 UI**: 납부일(3·6·9·12·14일차) 팝업 상단에 양문이 활짝 열린 철제 보급 컨테이너(`CTR-017`)가 표시되며, 4단계 버튼(**많이 냄 150%** / **평균치 100%** / **적게 냄 50%** / **내지 않음 0%**)에 마우스를 올리거나 포커스하면 컨테이너 내부 크레이트(3단·2단·1단·빈 경고)와 내부 조명·예상 잔여 자재·예상 감시도가 실시간 반영됩니다.
- **읽기 편한 문단 가독성 & 자원 아이콘 관제 안내**: 아카이브(기밀 도감·업적·엔딩 에필로그), 게임 안내, 사건 브리핑, 연대기, 툴팁 전역에 한국어 어절 유지(`word-break: keep-all`)와 문장·문단 구분을 적용하고, 게임 안내 모달에 기존 5대 자원 아이콘을 활용한 2단 수입·지출 비교 카드와 4단계 납부 가이드를 제공합니다.
- **좌상단 HIVE-017 LIVE 도시 구역 모니터**: 식량창고(좌)·거주구역(중)·자재창고(우)가 직관적으로 보이는 도시 파노라마 5종 상태 이미지(`public/images/city-*.jpg` + 인력 고갈 정전 연출)가 자원·재앙·감시도 상태에 따라 실시간 전환됩니다.
- **14일 × 하루 3교대(오전·오후·야간) 고난도 생존 관리**: 5개 자원(`식량`, `자재`, `인력`, `주민 신뢰`, `감시도`)의 매일 얻는 자원(인력 생산·중앙 지원·자발 협력·모범 배당)과 쓰는 자원(식량 -11·시설 유지비 -4·교대 피로 -2·5일차 이후 감시 압박 +3)을 균형 있게 관리합니다.
- **정기 자재 납부 4단계 수량 선택 (3·6·9·12·14일차)**: 납부일마다 **많이 냄(150%, 감시도 -12)** / **평균치(100%, 감시도 -4)** / **적게 냄(50%, 감시도 +9, 미납 회피)** / **내지 않음(0%, 감시도 +22, 신뢰 -5, 미납 +1)** 중 전략적으로 선택합니다.
- **확률적 대재앙 & 조건부 특수 사건**: 4~13일차 6종 대재앙(`disasters.json`)과 선택 경로·보유 자원·감시도 구간에 반응하는 12종 특수 사건(`E041~E052`, 총 52사건)이 발동합니다.
- **종이 기밀문서 주간 보고서 & 통합 아카이브**: 1주차(7일차)·2주차(14일차) 마감 시 수입/지출·납부·대재앙 보고서와 등락 막대 그래프를 제공하며, 도감(8)·업적(12)·엔딩(6)을 통합 아카이브 탭에서 확인합니다.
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
├── public/
│   ├── favicon.svg                    # 육각형 심볼 파비콘
│   └── images/                        # 컨펌 완료된 HIVE-017 도시 구역 상태 이미지 5종 (800x450 최적화)
├── src/
│   ├── main.js                        # 부트스트랩, 팝업 제어, 실시간 동기화, 단축키
│   ├── core/                          # 순수 게임 로직 (constants, prng, state, conditions, disasters, engine, events, achievements)
│   ├── infra/                         # storage.js (LocalStorage v3 마이그레이션/복구), audio.js (Web Audio 신스)
│   ├── ui/                            # renderer.js, debugPanel.js, styles/main.css
│   └── data/                          # events.json (52), disasters.json (6), records.json (8), endings.json (6), achievements.json (12), intro.json (5)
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

# 3. 데이터 무결성 검증 (52사건 / 6대재앙 / 8도감 / 6엔딩 / 12업적)
npm run validate

# 4. 코어 엔진 단위 테스트 (T01~T13)
npm test

# 5. 300판 밸런스 시뮬레이션 및 6종 엔딩 도달 검증
npm run simulate

# 6. 프로덕션 빌드 및 로컬 프리뷰
npm run build
npm run preview
```

> **Windows PowerShell 실행 정책 오류(`npm.ps1` 로드 차단) 발생 시**: `npm` 대신 `npm.cmd` (예: `npm.cmd run dev`, `npm.cmd test`)를 사용하세요.
