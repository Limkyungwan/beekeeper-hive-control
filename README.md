# BEEKEEPER : HIVE CONTROL (비키퍼 : 하이브 관제실)

> "당신은 하이브를 지키는 관리자다. 하지만 하이브를 지켜 주는 중앙 조직은 매일 당신의 주민들에게 대가를 요구한다."

설치·로그인 없이 PC 및 모바일 브라우저(360px 뷰포트 대응)에서 5~10분 내에 즐길 수 있는 14일 선택형 생존 관리 정적 웹 게임입니다.

- **라이브 플레이**: https://limkyungwan.github.io/beekeeper-hive-control/
- **QA 디버그 모드**: https://limkyungwan.github.io/beekeeper-hive-control/?debug=1

## 주요 특징 (v3.6)

- **상황별 도시 CCTV 이미지 15종(19규칙) 100% 완결 (`src/data/cityVisuals.json` · 19 ready / 0 planned)**: 기존 6종(`city-normal`, `city-starvation`, `city-low-material`, `city-unrest`, `city-low-workforce`, 감시·보안 봉쇄 전용 `city-danger-alert`)과 Batch 1 P1 4종(`city-dome-breach`, `city-dome-collapse`, `city-rad-storm`, `city-reactor-surge`)에 이어, 남은 5종(**비축고 곰팡이 대창궐** `city-storage-blight.jpg`, **거주구 급성 열병 격리** `city-epidemic.jpg`, **폭주 채굴 기계군 습격** `city-drone-raid.jpg`, **현장 파업·작업장 봉쇄** `city-strike-lockdown.jpg`, **자립 가동·독립 하이브** `city-independent.jpg`)까지 전원 제작·화풍 검증·적용을 마쳐 계획된 15종 도시 CCTV 이미지를 100% 완결했습니다([CITY_VISUAL_PLAN.md](./docs/CITY_VISUAL_PLAN.md)).

- **대형 `MON-01` 도시 CCTV (3배 확장 + 클릭 확대) & 콤팩트 2단 `MON-02` 자원 계기판**: 좌측 상단 `MON-01 CITY CCTV`의 폭과 면적을 약 3배 확대(`1366px` 기준 `~550×309px`, `1920px` 기준 `~710×399px`)해 보호망 균열·화재·방사선 번개·시민 대피 등 세부 변화를 색감만이 아니라 형태까지 즉각 읽을 수 있게 개선했으며, 화면 클릭 또는 `[확대]` 버튼으로 전체 해상도 광학 중계 모달을 열 수 있습니다. 좌측 하단 `MON-02 RESOURCE TELEMETRY`는 좌측 5대 자원 게이지 + 우측 일일 수지·재앙 위험·상태 태그·시드의 저높이 2단 가로 계기판으로 재구성해 자원 영역 비중이 불어나지 않도록 유지했습니다.

- **상황별 도시 CCTV 이미지 분포 시스템 (`src/data/cityVisuals.json` · 10종 이미지 실물 적용 + 5종 차기 대기열)**: 기존에 보호망 파손·6종 대재앙·감시 경계 등 모든 비상을 붉은 드론 경고 이미지 1장으로 표시하던 한계를 개선해, 데이터 주도 매니페스트(`cityVisuals.json` 19규칙)와 순수 판별기(`src/core/cityVisuals.js`)로 전면 재구축했습니다. 기존 6종(`city-normal`, `city-starvation`, `city-low-material`, `city-unrest`, `city-low-workforce`, 감시·보안 봉쇄 전용 `city-danger-alert`)에 더해 최우선 P1 4종(**보호망 부분 파손** `city-dome-breach.jpg`, **보호망 완전 붕괴** `city-dome-collapse.jpg`, **고농도 방사선 폭풍** `city-rad-storm.jpg`, **주 발전기 역류 폭발** `city-reactor-surge.jpg`)을 기존 도시 구도·화풍에 맞춰 제작·검증·적용하고 우선순위 대기열에서 제외했습니다([CITY_VISUAL_PLAN.md](./docs/CITY_VISUAL_PLAN.md)). `?debug=1` QA 패널에서 전 상황을 즉시 미리보기할 수 있습니다.

- **관제실 3대 독립 물리 모니터 워크스테이션 (`control-room-workstation`)**: 단일 화면 분할을 넘어 실제 통제실 데스크에 여러 대의 모니터를 띄워 관리하는 몰입감을 구현했습니다. 상단 물리 랙 제어 스트립, 후면 철제 다중 거치 암·브레이드 케이블, 브러시드 스틸 데스크 상판과 스탠드 위에 **MON-01 `CITY CCTV`**(좌상단 청록 보안 중계 모니터), **MON-02 `RESOURCE TELEMETRY`**(좌하단 약 26.5% 콤팩트 폭으로 한눈에 보는 5대 자원 계기판 모니터), **MON-03 `LOG & COMMAND`**(우측 약 73.5% 넓은 비중의 주 관제 연대기·선택지 보고 도크·주간 보고서·엔딩 터미널) 3대가 각자의 금속 베젤·코너 나사·상태 LED·통풍구·전원 스위치와 함께 독립 배치됩니다(`1280×720`~`1920×1080` 한 화면 겹침 0건 + 모바일 수직 스택 대응).

- **전역 가독성 폰트 상향 & 상황별 몰입 연출**: HUD·좌측 계기판·연대기·CRT 선택 팝업(`25px` 제목 / `18.5px` 본문 / `16px` 명령)·주간 보고서·엔딩·모달 전역의 글씨 크기를 상향했습니다. 긴급상황 20종(`atmosphere: "urgent"`)에서는 선택지 팝업 주변 화면이 붉게 점멸하며, 밀수 브로커·암시장·비밀 교신·야간 은닉 등 은밀 이벤트 16종(`atmosphere: "covert"`)에서는 주변이 어두워지고 천장 중앙 전등이 브리핑을 비추는 스포트라이트 연출이 펼쳐집니다.
- **화면 중앙 신뢰 판정 결과 팝업**: 신뢰도 기반 사건(`outcomeCheck` 20건)을 선택하면 하단 토스트 대신 화면 중앙에 전용 결과 팝업이 떠서 성공/실패 여부, 당시 신뢰·성공률, 상황 맞춤 헤드라인·서사, 실제 자원·상태 변동을 한눈에 알려 줍니다.

- **5장면 세계관 오프닝 인트로 (`src/data/intro.json`)**: 최초 접속 시 외부 위협 → 비키퍼 보호 체계 → 하이브 계약 공동체 → HIVE-017 전임자 배제 → 중앙 관제국 권한 이관 및 `업무 시작`까지 약 25~30초 분량의 산업 관제 브리핑 인트로가 재생됩니다(클릭·`Space` 진행, `Esc` 건너뛰기, 메뉴의 `오프닝 인트로` 버튼 또는 `?intro=1`로 언제든 재시청 가능).
- **서사 몰입 우선 CRT 선택 팝업 & 지속형 자원 변동 표시**: 기본값은 선택지에 **마우스를 올릴 때만** 예상 자원 변동과 신뢰 성공률이 표시되어 사건 서사에 집중할 수 있으며(`[화면 · 소리 설정]`에서 언제든 `항상 표시`로 전환 가능), 선택 직후 좌측 자원 계기판의 변동 배지(`+N`/`-N`)는 다음 선택을 내릴 때까지 유지됩니다.
- **주민 신뢰도 확률 판정 & 반응형 특수 사건**: 주민 신뢰가 주요 사건·돌발 미션의 성공 확률(`outcomeCheck`, Mulberry32 결정론적 PRNG)에 직접 반영되며, 신뢰가 낮으면 거주구 시위(`E053`)·작업반 전면 파업(`E054`)·창고 태업(`E055`)이, 높으면 주민 자발 정비단(`E056`)·주민 제보망(`E057`)이 발동합니다.
- **78종 사건 & 선택 연쇄·돌발 미션**: 피난민 수용/거절, 밀수 브로커 연계, 중앙 선전 방송, 냉각관 응급 처치, 의무실 확충 등 앞선 선택이 며칠 뒤 연쇄 사건과 8종 `[돌발 미션]`으로 이어져 한 편의 도시 경영 서사를 완성합니다(총 78사건 · 특수 17 · 돌발 미션 8 · 신뢰 판정 20).
- **엔딩 관리자 운영 스타일 분석 (`src/core/playstyle.js`)**: 게임 종료 시 주민 우선 vs 중앙(비키퍼) 순응 성향 바, 식량·자재·인력 집중도, 신뢰 작전 성적과 핵심 분기 하이라이트를 종합 분석해 대표 관리자 유형을 제시합니다.
- **가독성 개편 주간 보고서**: 01(계산식 제거한 통합 주간 총 수입/총 지출), 02(정규 납부 제외·납부 실패/대재앙/주요 피해만 간결 표시), 03(보고서 핵심 영역을 차지하는 대형 고가시성 0~100 자원 변화 그래프)로 한눈에 파악할 수 있습니다.
- **좌상단 HIVE-017 LIVE 도시 구역 모니터 (6종 완결 이미지)**: 식량창고(좌)·거주구역(중)·자재창고(우) 3구역 도시 파노라마 6종(`city-normal`, `city-starvation`, `city-low-material`, `city-unrest`, `city-danger-alert`, `city-low-workforce`)이 자원·재앙·감시도 상태에 따라 실시간 전환됩니다.
- **정기 자재 납부 열린 철제 컨테이너 박스 적재 UI & 자재·인력 밸런스**: 납부일(3·6·9·12·14일차) 열린 보급 컨테이너(`CTR-017`)에 4단계 제출량(**많이 냄 150%** / **평균치 100%** / **적게 냄 50%** / **내지 않음 0%**)을 실시간 적재하며, 인력 자재 생산(`÷12`)·식량 소비(`-9`)·유지비(`-4`)·납부 요구량(`15/22/26/30/26`) 재조정으로 긴장감 있는 자원 관리를 제공합니다.
- **순수 코어 엔진 + 결정론적 시드**: `src/core/*`는 브라우저 전역·`Math.random()` 없이 Mulberry32 시드 PRNG로 동작하며, 같은 시드로 재도전할 수 있습니다.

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
│   ├── CITY_VISUAL_PLAN.md            # 도시 CCTV 상황별 이미지 분포 계획 및 완료/대기 우선순위표
│   └── beekeeper_hive_control_spec.txt # 통합 기획서 (v2.0 + v0.3 원안)
├── index.html                         # 엔트리 HTML 및 OG 메타태그
├── package.json
├── vite.config.js                     # base: './' (GitHub Pages 서브경로 호환)
├── public/
│   ├── favicon.svg                    # 육각형 심볼 파비콘
│   └── images/                        # 컨펌 완료된 HIVE-017 도시 구역 상태 이미지 15종 100% 완결 (800x450 최적화: 기본 6종 + 비상·재앙·자립 9종)
├── src/
│   ├── main.js                        # 부트스트랩, 팝업 제어, 지속형 자원 변동 동기화, 단축키
│   ├── core/                          # 순수 게임 로직 (constants, prng, state, conditions, disasters, engine, events, achievements, playstyle, cityVisuals)
│   ├── infra/                         # storage.js (LocalStorage v4 마이그레이션/복구), audio.js (Web Audio 신스)
│   ├── ui/                            # renderer.js, debugPanel.js, styles/main.css
│   └── data/                          # events.json (78), disasters.json (6), records.json (8), endings.json (6), achievements.json (12), intro.json (5), cityVisuals.json (19)
├── scripts/
│   ├── validate-data.mjs              # JSON 데이터 무결성 검증
│   └── simulate.mjs                   # 300판 밸런스·신뢰·연쇄·재앙·납부 시뮬레이터 & 6엔딩 도달 검증
└── tests/
    └── engine.test.mjs                # Node 내장 테스트 러너(node --test) 단위 테스트 (T01~T16)
```

## 로컬 실행 및 검증 방법

사전 요구사항: **Node.js 20 이상**

```bash
# 1. 의존성 설치
npm install

# 2. 개발 서버 실행
npm run dev

# 3. 데이터 무결성 검증 (78사건 / 6대재앙 / 8도감 / 6엔딩 / 12업적 / 5인트로)
npm run validate

# 4. 코어 엔진 단위 테스트 (T01~T16)
npm test

# 5. 300판 밸런스 시뮬레이션 및 6종 엔딩 도달 검증
npm run simulate

# 6. 프로덕션 빌드 및 로컬 프리뷰
npm run build
npm run preview
```

> **Windows PowerShell 실행 정책 오류(`npm.ps1` 로드 차단) 발생 시**: `npm` 대신 `npm.cmd` (예: `npm.cmd run dev`, `npm.cmd test`)를 사용하세요.
