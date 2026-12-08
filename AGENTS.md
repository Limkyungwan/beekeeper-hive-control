# AGENTS.md — BEEKEEPER : HIVE CONTROL 개발 절대 규칙

본 문서는 `BEEKEEPER : HIVE CONTROL` 프로젝트의 단일 개발 규범이다. 모든 코드 변경과 기능 확장은 아래 6가지 규칙을 반드시 준수한다.

## 1. 아키텍처 분리 (가장 중요)
- `src/core/*` 내부에서는 절대 `window`, `document`, `localStorage`, `Math.random()`을 호출하지 않는다.
- 모든 난수는 `state.rngState`를 갱신하는 결정론적 PRNG(`Mulberry32`, `src/core/prng.js`)만 사용한다.
- `src/core/*`는 순수 함수와 불변 상태 전이로만 구성하여 브라우저·Node.js 테스트·시뮬레이터 환경에서 동일하게 동작해야 한다.

## 2. 데이터 주도 설계
- 모든 사건 본문, 선택지, 결과 문구, 도감, 엔딩 텍스트는 `src/data/*.json`에만 저장한다.
- JavaScript 코드에 스토리 텍스트나 사건 데이터를 하드코딩하지 않는다.
- 데이터 수정 후 반드시 `npm run validate`로 무결성을 검증한다.

## 3. 보안 및 안전한 렌더링
- JSON에서 불러온 텍스트를 DOM에 삽입할 때 `innerHTML` 대신 반드시 `textContent`를 사용한다.
- JSON 내 문자열을 `eval()` 하거나 `new Function()` 등 동적 코드로 실행하지 않는다.

## 4. 상태 머신 멱등성 (Idempotency)
- 상태 흐름: `menu -> event -> result -> settlement -> event 또는 ending`.
- 선택 버튼 클릭 즉시 입력을 잠그고(연타 방지), `result` 스냅샷(`lastChoiceSnapshot`) 저장 후 UI를 갱신한다.
- `settlement` 진입 시 정산을 단 1회만 수행하고 `lastSettlementLog`를 저장한다.
- 새로고침 시 `phase`가 `result` 또는 `settlement`이면 저장된 스냅샷/로그를 그대로 표시하며 절대 재계산하지 않는다.

## 5. 무에셋(Asset-less) 자급 원칙
- 외부 이미지, 폰트 CDN, MP3/WAV 파일 다운로드에 의존하지 않는다.
- 아이콘은 인라인 SVG, 배경/CRT/경보 연출은 순수 CSS, 효과음은 Web Audio API(`src/infra/audio.js`)로 구현한다.

## 6. GitHub Pages 호환성
- 모든 내부 경로는 상대 경로(`./`)를 사용한다.
- `vite.config.js`에 반드시 `base: './'`를 명시하여 서브경로(`https://<user>.github.io/<repo>/`)에서도 에셋과 라우트가 깨지지 않도록 한다.
