# GEMINI.md — Antigravity 새 세션 자동 온보딩 & 작업 인계 지침

이 저장소를 새로 연 **Antigravity 에이전트**는 사용자 요청을 처리하기 전에 아래 문서를 먼저 확인해 프로젝트 현재 상태와 규칙을 파악해야 합니다.

## 1. 필독 인계 문서 (우선순위순)
1. `AGENTS.md` — 아키텍처 분리, 데이터 주도, 보안(`innerHTML`/`eval` 금지), 멱등성, 무에셋, GitHub Pages 호환성 절대 규칙
2. `docs/ANTIGRAVITY_HANDOFF.md` — 현재 구현 현황, 커밋 이력, 파일 구조, 검증·배포 방법, 예정된 다음 작업
3. `docs/WORK_STATUS.txt` — 현재 작업 현황 요약 텍스트 로그 (사람·AI 공용)
4. `docs/beekeeper_hive_control_spec.txt` — 최신 통합 기획서(v2.0 반영본 + 초기 v0.3 원안)

## 2. 프로젝트 한눈에 보기
- **프로젝트명**: `BEEKEEPER : HIVE CONTROL (비키퍼 : 하이브 관제실)`
- **기술 스택**: Vite + Vanilla ES Modules (무에셋: 인라인 SVG + 순수 CSS + Web Audio API)
- **GitHub 저장소**: https://github.com/Limkyungwan/beekeeper-hive-control (`main` 브랜치)
- **라이브 URL**: https://limkyungwan.github.io/beekeeper-hive-control/ (QA 디버그: `?debug=1`)
- **현재 버전**: v3.4 (**상황별 도시 CCTV 이미지 분포 시스템 재구축 + P1 4종 신규 제작 적용**[`src/data/cityVisuals.json`, `src/core/cityVisuals.js`, `docs/CITY_VISUAL_PLAN.md`]: 기존 `city-danger-alert.jpg` 단일 의존에서 탈피해 19개 상황 규칙·10종 실물 이미지[기존 6종 + 신규 P1 4종 `city-dome-breach`·`city-dome-collapse`·`city-rad-storm`·`city-reactor-surge` 완료 및 우선순위 제외, 차기 P2 3종·P3 2종 폴백/오버레이 연동 및 대기열 관리, `?debug=1` CCTV 미리보기, `T01~T17`], 관제실 3대 독립 물리 모니터 워크스테이션, 78사건·신뢰 판정 중앙 팝업·긴급/은밀 연출·5장면 인트로, `SAVE_SCHEMA_VERSION = 4`)

## 3. 새 세션 작업 규칙
- 코드 수정 후 푸시 전에 반드시 아래 4종 검증을 모두 통과해야 합니다:
  - `npm run validate` (Windows PowerShell 차단 시 `npm.cmd run validate`)
  - `npm test` (`T01~T16` 전원 통과)
  - `npm run simulate` (300판 밸런스 + 초보·실패 경로, 크래시 0건, 6엔딩 도달, 대재앙·특수사건·4단계 납부 확인)
  - `npm run build`
  - 보안 검사: `src/` 내 `innerHTML`, `eval(`, `new Function` 0건 유지
- `main` 브랜치에 `git push`하면 `.github/workflows/deploy.yml`이 자동 검증·빌드·GitHub Pages 배포를 수행합니다.
- **작업 완료 후 인계 갱신 의무**: 의미 있는 기능 추가·수정을 마쳤을 때 `docs/ANTIGRAVITY_HANDOFF.md`, `docs/WORK_STATUS.txt`, 그리고 규칙/기획 변경 시 `docs/beekeeper_hive_control_spec.txt`도 함께 최신화해 커밋하세요.

## 4. 대기 중인 다음 기획 (임의 착수 금지)
- 사용자가 **"좌측 하이브(HIVE-017)를 랜덤으로 배정하고 각 하이브별 고유 업무를 다르게 구성하는 기능"**을 예고했으며, **추가 기획서를 별도로 제공한 뒤 수정하자**고 명시했습니다.
- 추가 기획서를 받기 전까지는 `HIVE-017` 구성을 임의로 변경하지 마세요.
