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
- **현재 버전**: v3.3 (**관제실 3대 독립 물리 모니터 워크스테이션**[`control-room-workstation` + `createHardwareMonitor`]: 단일 모니터 분할에서 탈피해 상단 랙 제어 스트립 + 철제 거치대 암/케이블 + 데스크 상판 위에 **MON-01 CITY CCTV**[좌상단, 청록 베젤] · **MON-02 RESOURCE TELEMETRY**[좌하단, 콤팩트 ~26.5% 폭 앰버/건메탈 계기판] · **MON-03 LOG & COMMAND**[우측 ~73.5% 대형 주 관제 연대기·선택지/주간 보고서/엔딩 디스플레이] 3대의 물리 모니터를 독립 배치하고 `720p~1080p`/모바일 대응 완결; 전역 폰트 상향, 긴급 20종 적색 점멸, 은밀 16종 중앙 전등 암전, 신뢰 판정 20건 중앙 결과 팝업, 78사건·6종 도시 이미지·지속형 변동 배지·`마우스 올릴 때만` 기본 전환·엔딩 운영 스타일 분석·개편 주간 보고서·5장면 인트로, `SAVE_SCHEMA_VERSION = 4`)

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
