# AGENTS.md — BEEKEEPER : HIVE CONTROL 개발 절대 규칙

본 문서는 `BEEKEEPER : HIVE CONTROL` 프로젝트의 단일 개발 규범이다. 모든 코드 변경과 기능 확장은 아래 7가지 규칙을 반드시 준수한다.

> **새 Antigravity 세션 인계 안내**: 작업을 시작하기 전에 `GEMINI.md`, `docs/ANTIGRAVITY_HANDOFF.md`, `docs/WORK_STATUS.txt`, `docs/beekeeper_hive_control_spec.txt`를 확인하여 최신 구현 상태와 대기 중인 기획을 파악한다.

## 1. 아키텍처 분리 (가장 중요)
- `src/core/*` 내부에서는 절대 `window`, `document`, `localStorage`, `Math.random()`을 호출하지 않는다.
- 모든 난수는 `state.rngState`를 갱신하는 결정론적 PRNG(`Mulberry32`, `src/core/prng.js`)만 사용한다.
- `src/core/*`는 순수 함수와 불변 상태 전이로만 구성하여 브라우저·Node.js 테스트·시뮬레이터 환경에서 동일하게 동작해야 한다.

## 2. 데이터 주도 설계
- 모든 사건 본문, 선택지, 결과 문구, 도감, 엔딩, 업적 텍스트는 `src/data/*.json`에만 저장한다.
- JavaScript 코드에 스토리 텍스트나 사건 데이터를 하드코딩하지 않는다.
- 데이터 수정 후 반드시 `npm run validate`로 무결성을 검증한다.

## 3. 보안 및 안전한 렌더링
- JSON에서 불러온 텍스트를 DOM에 삽입할 때 `innerHTML` 대신 반드시 `textContent`를 사용한다.
- JSON 내 문자열을 `eval()` 하거나 `new Function()` 등 동적 코드로 실행하지 않는다.

## 4. 상태 머신 멱등성 (Idempotency)
- v2.1 진행 흐름:
  - 1·2교대(오전·오후): 선택 즉시 `lastChoiceSnapshot`과 `history` 기록 후 다음 교대 `event`로 전이(팝업 닫힘 -> 메인 관제 연대기 로그 표시).
  - 3교대(야간) 완료:
    - 평일(납부일 아님): 일일 수입·지출 정산 + 확률적 대재앙 판정을 단 1회 실행 후 다음 날 오전 `event` 또는 주간 보고서 `settlement`(7일차·조기 실패)로 전이.
    - 정기 납부일(3·6·9·12·14일차): 납부 전 일일 수입·지출 정산을 단 1회 실행하고 `pendingQuota` 저장 후 `quota` 단계로 전이 -> 플레이어가 4단계 제출량(`overpay`/`standard`/`underpay`/`skip`)을 선택(`submitQuota`)하면 단 1회 납부·대재앙·종료 판정 실행 후 다음 날 또는 `settlement`로 전이.
  - 테스트/레거시 호환: `menu -> event -> result -> settlement -> event 또는 ending` 전이 경로(`runSettlement`)도 유지한다.
- 선택 버튼 클릭 즉시 입력을 잠그고(연타 방지), 새로고침 시 `phase`가 `quota`, `result`, `settlement`이면 저장된 스냅샷/로그/`pendingQuota`를 그대로 표시하며 절대 재계산하지 않는다.
- 세이브 스키마는 `SAVE_SCHEMA_VERSION = 3`을 유지하며, 버전 변경 시 `beekeeper.meta.v1`(도감·엔딩·업적·설정)을 보존하는 마이그레이션 경로를 제공한다.

## 5. 외부 의존 없는 자급 원칙 (Self-Contained Assets)
- 외부 이미지 URL, 폰트 CDN, 외부 MP3/WAV 다운로드에 절대 의존하지 않는다.
- 사용자 컨펌을 거쳐 최적화·내장한 로컬 구역 상태 이미지(`public/images/city-*.jpg`)만 상대 경로(`./images/...`)로 번들 포함하며, 아이콘·도장·클립·바코드는 인라인 SVG, 연출은 순수 CSS, 효과음은 Web Audio API(`src/infra/audio.js`)로 구현한다.

## 6. GitHub Pages 호환성
- 모든 내부 경로는 상대 경로(`./`)를 사용한다.
- `vite.config.js`에 반드시 `base: './'`를 명시하여 서브경로(`https://<user>.github.io/<repo>/`)에서도 에셋과 라우트가 깨지지 않도록 한다.

## 7. 인계 문서 동기화
- 새로운 기능 구현이나 기획 변경을 완료하고 푸시할 때는 `docs/ANTIGRAVITY_HANDOFF.md`, `docs/WORK_STATUS.txt`, 필요 시 `docs/beekeeper_hive_control_spec.txt`를 최신 상태로 유지한다.
