# Antigravity 작업 현황 및 세션 인계서 (BEEKEEPER : HIVE CONTROL)

- **최종 갱신일**: 2026-12-11
- **현재 버전**: v3.6 (상황별 도시 CCTV 15종 실물 이미지·19규칙 100% 완결 — 잔여 제작 대기열 0건)
- **GitHub 저장소**: https://github.com/Limkyungwan/beekeeper-hive-control (`main` 브랜치)
- **라이브 URL**: https://limkyungwan.github.io/beekeeper-hive-control/ (QA 치트: `?debug=1`)
- **동일 내용 평문 파일**: [WORK_STATUS.txt](./WORK_STATUS.txt)
- **최신 통합 기획서**: [beekeeper_hive_control_spec.txt](./beekeeper_hive_control_spec.txt)

---

## 1. 프로젝트 개요
`BEEKEEPER : HIVE CONTROL (비키퍼 : 하이브 관제실)`은 설치·로그인 없이 PC와 모바일 브라우저에서 5~10분 내에 즐길 수 있는 14일 생존 관리 정적 웹 게임입니다.

- **핵심 컨셉**: 외곽 중계 하이브(`HIVE-017`)의 관리자가 되어 14일(2주) 동안 매일 3교대(오전·오후·야간) 보고를 처리하며 5개 자원(`식량`, `자재`, `인력`, `주민 신뢰`, `감시도`)을 관리하고 6종 엔딩(생존 3, 실패 3) 중 하나에 도달합니다.
- **기술 스택**: Vite 6 + Vanilla ES Modules (프레임워크·외부 에셋 없음: 인라인 SVG + 순수 CSS + Web Audio API).

---

## 2. 지금까지 완료된 마일스톤 (커밋 이력)

| 커밋 | 내용 요약 |
| --- | --- |
| `4ff0503` | v1.0 초기 구현: 순수 코어 엔진(`src/core/`), 24사건/8도감/6엔딩, 저장소·Web Audio, QA 디버그 패널, `validate`/`test`/`simulate`, GitHub Pages CI |
| `a8c7fde` | 상황실 물리 모니터 하우징 프레임, 좌측 자원 아이콘 사이드바, 기밀 보고서 카드 UI |
| `54b0ec5` | 팬게임 "도시의 한 사람으로 태어나" 참고 기능 추가: 녹색/적색 이득·손실 태그(`자재 + 6`/`자재 - 6`), 다시시작 모달(새 시드/같은 시드), 시드 입력·복사, 관제 연대기 로그, 14일 타임라인, 10종 업적·관리자 칭호 |
| `bb95d5d` | 정산 보고서를 실물 크림색 종이 기밀문서 디자인(마닐라 서류철 탭, 클립, 3공 펀치, 워터마크, 고무 스탬프, 검열 바, 서명·바코드 SVG)으로 개편 |
| `5924561` | 감시도 붉은 네온 위험 테마, 5개 자원 아이콘 호버/포커스 설명 툴팁, 감시도 증가 시 붉은 폴리스라인 빗금 경고(`⚠ 감시도 + N`), 보고서 SECTION 03 자원 등락 막대 그래프 추가 |
| `ffb208a` | v2.0 핵심 리듬 개편: 하루 3교대(`오전/오후/야간`, `SHIFTS_PER_DAY = 3`) 논스톱 진행, 40개 사건(기존 24 + 교대 운영 사건 16) 및 쿨다운 재등장, 주간 보고서(7일/14일/조기 종료), `SAVE_SCHEMA_VERSION = 2` 마이그레이션, 밸런스 재조정(`QUOTA_TABLE: 3:12, 6:18, 9:24, 12:28, 14:24`, 식량 소비 `-7`) |
| `43cf024` | 한 화면(Single-Screen) 데스크톱 레이아웃(`100dvh`), 선택지 전용 팝업 모달 + 메인 화면 관제 연대기 로그(선택 지문 + 결과 서술 + 자원 증감), 좌측 자원 실시간 동기화 배지·플래시, 일상 한국어 UI 정리 |
| `52a7769` | Antigravity 세션 인계 문서(`GEMINI.md`, `ANTIGRAVITY_HANDOFF.md`, `WORK_STATUS.txt`) 및 v2.0 통합 기획서 추가 |
| `2e8965b` | v2.1: 정기 납부 4단계 수량 선택 시스템(`PHASES.QUOTA`), 일일 수입·지출 강화 및 난이도 상향, 확률적 대재앙 6종(`disasters.js`/`disasters.json`), 조건부 특수 사건 12종(`E041~E052`, 총 52사건), 신규 업적 2종, `SAVE_SCHEMA_VERSION = 3`, `T01~T13` 확장 |
| `de5b239` | v2.2: 통제실 모니터 UX 개편 — 좌상단 LIVE HIVE-017 도시 구역 상태 모니터(`public/images/city-*.jpg` 5종 + 인력 고갈 정전 연출), 상황 가독성 강화, 미니멀 상단 바 & 통합 아카이브 탭, 초슬림 5대 자원 계기판, 호버 전용 수치 토글 |
| `5ab5d35` | v2.2.1: 배경 전체 관제 연대기 + 하단 보고 열기 바 복원 및 옛 브라운관(CRT) 볼록 유리 사건·납부 선택 팝업 적용 |
| `fd8cc21` | v2.2.2: 선택 팝업 간헐적 깜빡임 버그 수정(`deltaFlashTimer` 전체 재렌더 제거 -> `clearResourceDeltaBadges()` 부분 갱신 + `lastAnimatedPopupKey` 최초 1회 점등 가드), 눈이 편안한 CRT 미세 노이즈·완만한 형광 스윕 추가(`crt-off`/`prefers-reduced-motion` 존중), 정기 납부 팝업에 트럭 vs 컨테이너 비교 후 선정된 **열린 철제 컨테이너 박스(`CTR-017`)** 실시간 4단계(150%/100%/50%/0%) 크레이트 적재 SVG 뷰포트 적용 |
| `d340e7d` | v2.2.3: 긴 줄글 가독성 전면 개선(`splitReadableSentences` / `renderReadableLines` / `renderReadableParagraphs` + `word-break: keep-all`): 아카이브 기밀 도감·엔딩(요약+에필로그 문단 구분)·업적, 사건 브리핑, 연대기, 엔딩 화면, 툴팁에 문장부호 기반 줄바꿈 및 문단 구분 적용; 게임 안내(`tutorial`) 모달을 기존 5대 자원 아이콘(`createResourceIcon`) 기반 카드·2단 수입/지출 비교·4단계 납부 칩 그리드로 전면 재구성 |
| `9476f83` | v2.2.4: 세계관 오프닝 인트로 도입(`src/data/intro.json` 5장면 + `validate-data.mjs` 검증 + `storage.js` `introSeen` 기록): 최초 방문 자동 재생(약 25~30초), 장면별 산업·관제 시각 연출, 클릭/키보드 진행·건너뛰기·메뉴 `오프닝 인트로` 재시청 및 `?intro=1` 지원 |
| `867afd3` | v3.0: 대규모 서사·신뢰·밸런스·UI 개편 (9대 개선) — 지속형 자원 변동 배지, `마우스 올릴 때만` 기본값, `city-low-workforce.jpg` 6종 완성, 신뢰 확률 분기(`outcomeCheck` 20건)·시위/파업/정비단, 자재·인력 재밸런싱, 총 78사건·플래그 18종, 엔딩 운영 스타일 분석, 주간 보고서 개편, `SAVE_SCHEMA_VERSION = 4`, `T01~T16` |
| `e803e11` | v3.1: 몰입 연출·가독성 4대 강화 — 전역 글씨 크기 상향, 긴급상황 20종 적색 점멸 경보, 은밀 이벤트 16종 암전+중앙 전등 스포트라이트, 화면 중앙 신뢰 판정 결과 팝업(`renderOutcomePopup`) |
| `dbf184e` | v3.2: 3분할 관제실 레이아웃 개편(`console-body.is-tri-split`): 좌상단(HIVE-017 현상태 LIVE 이미지) · 좌하단(현재 5대 자원·일일 수지·태그) · 우측화면(연대기·선택지·주간 보고서·엔딩) 3분할 구성 |
| `d6e82b4` | v3.3: 관제실 다중 모니터 3대 물리 워크스테이션 전면 재구성(`control-room-workstation` + `createHardwareMonitor`): MON-01 CITY CCTV · MON-02 RESOURCE TELEMETRY(~26.5% 콤팩트) · MON-03 LOG & COMMAND(~73.5% 대형), 데스크 스탠드·거치 암·케이블·720p 무겹침 보정 |
| `cb5fd6b` | v3.4: 상황별 도시 CCTV 이미지 분포 계획 수립 및 시스템 재구축(`cityVisuals.json` 19규칙 + `cityVisuals.js` + `CITY_VISUAL_PLAN.md` + `T17`) + Batch 1 P1 4종(`city-dome-breach`, `city-dome-collapse`, `city-rad-storm`, `city-reactor-surge`) 제작·적용 및 우선순위 제외 |
| `2620bc1` | v3.5: `MON-01` 대형 도시 CCTV 3배 확장 + 클릭/`[확대]` 광학 중계 확대 모달(`activeModal: 'cctv'`) + `MON-02` 저높이 2단 가로 계기판 비중 유지(`1280×720`~`1920×1080` 무겹침) |
| `v3.6` | 상황별 도시 CCTV 이미지 계획 100% 완결 (Batch 2 P2 3종 + Batch 3 P3 2종 제작·화풍 검수·`800×450` 최적화·적용 완료 및 우선순위 대기열 0건 해소): `city-storage-blight.jpg`(비축고 곰팡이 대창궐), `city-epidemic.jpg`(거주구 급성 열병 격리), `city-drone-raid.jpg`(폭주 채굴 기계군 습격), `city-strike-lockdown.jpg`(현장 파업·작업장 봉쇄), `city-independent.jpg`(자립 가동·독립 하이브) — `cityVisuals.json` `19 ready / 0 planned`, `T17` 5종 매핑·대기열 0건 검증 및 `MON-01` 실시간 전환 5장면 스크린샷 확인 완료 |

---

## 3. 현재 코드베이스 구조

```text
beekeeper-hive-control/
├── GEMINI.md                          # 새 Antigravity 세션 자동 로드 온보딩 지침
├── AGENTS.md                          # 아키텍처·보안·멱등성·무에셋 개발 절대 규칙
├── README.md                          # 프로젝트 소개, 실행·검증·배포 안내
├── docs/
│   ├── ANTIGRAVITY_HANDOFF.md         # (현재 파일) 상세 작업 현황 및 세션 인계서
│   ├── WORK_STATUS.txt                # 평문 작업 현황 요약 로그
│   └── beekeeper_hive_control_spec.txt # v2.0 현행 반영 + v0.3 원안 통합 기획서
├── .github/workflows/deploy.yml       # main 푸시 시 자동 validate -> test -> simulate -> build -> Pages 배포
├── index.html                         # 엔트리 HTML, OG 메타태그, 파비콘
├── vite.config.js                     # base: './' (GitHub Pages 서브경로 호환)
├── src/
│   ├── main.js                        # 상태 관리, 팝업 제어(eventPopupOpen), 실시간 델타 플래시, 키보드 단축키
│   ├── core/                          # 순수 게임 로직 (브라우저 전역·Math.random 금지)
│   │   ├── constants.js               # 상수, 3교대, 납부 4단계, v3.0 수입·지출 공식, 대재앙 설정, 플래그 18종
│   │   ├── prng.js                    # Mulberry32 결정론적 시드 난수 생성기
│   │   ├── state.js                   # 초기 상태 생성(v4), pendingQuota, playStats, 주간 누적기, clamp
│   │   ├── conditions.js              # 선언적 조건 평가기 (all/any, resource/flag/stat)
│   │   ├── disasters.js               # 확률적 대재앙 발생 확률 계산 및 결정론적 추첨
│   │   ├── events.js                  # 사건 우선순위, 특수/연쇄 사건(하루 1건), 쿨다운, 당일 중복 방지
│   │   ├── engine.js                  # 선택 적용, 신뢰 확률 판정(outcomeCheck), 4단계 납부, 정산, 6엔딩 판정
│   │   ├── achievements.js            # 12종 업적 달성 판정
│   │   └── playstyle.js               # 엔딩 관리자 운영 스타일 분석기 (순수 함수)
│   ├── data/
│   │   ├── events.json                # 78개 사건 (핵심 24 + 교대 16 + 특수/신뢰/연쇄/돌발미션 38)
│   │   ├── disasters.json             # 6개 확률적 대재앙 (DIS_RAD_STORM 등)
│   │   ├── records.json               # 8개 기밀 도감 (L001~L008)
│   │   ├── endings.json               # 6개 엔딩 (생존 3, 실패 3)
│   │   ├── achievements.json          # 12개 업적 및 관리자 칭호
│   │   └── intro.json                 # 5장면 세계관 오프닝 인트로 원고
│   ├── infra/
│   │   ├── storage.js                 # LocalStorage 저장/복원, v1~v3->v4 마이그레이션, settingsRev 2 기본값 갱신
│   │   └── audio.js                   # Web Audio API 5종 신스 효과음
│   └── ui/
│       ├── renderer.js                # 통제실 모니터, 6종 LIVE 도시 화면, 연대기, CRT/컨테이너 팝업, 개편 주간 보고서, 엔딩 스타일 분석
│       ├── debugPanel.js              # ?debug=1 QA 디버그 패널
│       └── styles/main.css            # 모니터 프레임, 한 화면 레이아웃, 돌발 미션·신뢰 판정·히어로 그래프·스타일 분석 UI
├── scripts/
│   ├── validate-data.mjs              # JSON 무결성 검증 (78사건 / 6재앙 / 8도감 / 6엔딩 / 12업적 / 5인트로)
│   └── simulate.mjs                   # 300판 밸런스 + 초보·실패 경로 + 신뢰/연쇄/재앙/납부 시뮬레이터
└── tests/
    └── engine.test.mjs                # Node 내장 테스트 러너(node --test) 단위 테스트 (T01~T16)
```

---

## 4. 다른 PC에서 작업 이어가기 (Quick Start)

```bash
git clone https://github.com/Limkyungwan/beekeeper-hive-control.git
cd beekeeper-hive-control
npm install
```

> **Windows PowerShell 참고**: 실행 정책으로 `npm.ps1`이 차단되면 `npm` 대신 `npm.cmd`를 사용하세요.

### 변경 후 필수 검증 명령어
```bash
npm run validate   # 78사건 / 6대재앙 / 8도감 / 6엔딩 / 12업적 / 5인트로 무결성 검증
npm test           # T01~T16 단위 테스트 (src/core 순수성 검사 T08 포함)
npm run simulate   # 300판 밸런스 + 300시드 실패 경로 (크래시 0건, 6엔딩 도달)
npm run build      # Vite 프로덕션 빌드 (dist/)
```
- **보안 체크**: `src/` 내 모든 `.js` 파일에서 `innerHTML`, `eval(`, `new Function`이 0건이어야 합니다.
- **배포**: `main` 브랜치에 `git push`하면 GitHub Actions `Deploy to GitHub Pages` 워크플로우가 자동 실행되어 https://limkyungwan.github.io/beekeeper-hive-control/ 에 반영됩니다.

---

## 5. 예정된 다음 작업 (Backlog — 사용자 추가 기획서 대기 중)

1. **랜덤 하이브 배정 & 하이브별 고유 업무 시스템 (보류 중)**
   - 현재 좌측 및 HUD는 `HIVE-017` 단일 구역으로 고정되어 있습니다.
   - 사용자가 "하이브를 랜덤으로 설정하고 각 하이브별 업무가 다르게 구성되면 좋겠으며, 추가 기획서를 줄 테니 나중에 수정하자"고 요청했습니다.
   - **주의**: 추가 기획서를 받기 전까지는 `HIVE-017` 구성을 유지합니다.
2. **선택 아이디어 (사용자가 원할 경우)**
   - 다른 기기 간 세이브 공유를 위한 세이브 코드 내보내기/불러오기 기능.
   - 필요 시 신규 하이브 전용 사건/업적/도감 데이터 확장.

---

## 6. 알려진 환경/제약 참고사항
- `beekeeper.save.v1`과 `beekeeper.meta.v1`은 각 브라우저의 `localStorage`에 저장되므로 PC 간 자동 동기화는 되지 않습니다.
- 이미지 생성 모델(`image-generator`)의 일시적 서버 과부하(`HTTP 503`) 이력이 있으나, 본 프로젝트는 `AGENTS.md`의 무에셋 원칙에 따라 인라인 SVG + CSS로 모든 그래픽(종이 기밀문서, 아이콘, 그래프 포함)을 완결 구현했습니다.
