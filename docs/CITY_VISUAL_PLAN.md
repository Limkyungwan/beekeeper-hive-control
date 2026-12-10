# HIVE-017 도시 상황 CCTV 이미지 분포 계획 & 우선순위 관리표

- **관리 파일 (Single Source of Truth)**: `src/data/cityVisuals.json`
- **판별 엔진 (순수 함수)**: `src/core/cityVisuals.js` (`resolveCityVisual`, `getPendingVisualQueue`)
- **스타일 기준 앵커**: `public/images/city-normal.jpg` (`800×450`, 좌 식량창고/수경돔 · 중 거주아파트/중앙로 · 우 자재야적장/크레인/발전소, 다크 그래픽노블 잉크 선화, 고정 CCTV 시점)

---

## 1. 문제 진단 (v3.3 이전)
기존에는 `protectionDamaged`, 6종 대재앙(`DIS_RAD_STORM`~`DIS_AUDIT_SWEEP`), 감시도 경계/임계(`S>=60`/`75`)까지 **9개 서로 다른 비상상황이 모두 `city-danger-alert.jpg`(붉은 조명 + 중앙 드론)** 1장으로 통일되어 있어, 지금 터진 위기가 보호망 파손인지·방사선 폭풍인지·발전기 폭발인지·중앙 감찰인지 화면만 보고 구분하기 어려웠습니다.

---

## 2. 제작 완료(적용됨 — 우선순위 제외 목록)
> 최종 화풍 검증 및 인게임 적용이 끝난 이미지는 `src/data/cityVisuals.json`에서 `"status": "ready"`로 전환되며, 제작 우선순위 대기열에서 자동 제외됩니다.

| 상태 | ID | 대응 상황 | 파일명 | 비고 |
| --- | --- | --- | --- | --- |
| ✅ 완료 | `VIS_NORMAL` | 평시 정상 가동 | `city-normal.jpg` | 기준 앵커 |
| ✅ 완료 | `VIS_STARVATION` | 식량 고갈(`F ≤ 22`) | `city-starvation.jpg` | 배급 대기 행렬 |
| ✅ 완료 | `VIS_LOW_MATERIAL` | 자재 결핍(`M ≤ 18`) | `city-low-material.jpg` | 우측 야적장 고갈·노후 |
| ✅ 완료 | `VIS_UNREST` / `VIS_UPRISING_END` | 내부 동요(`T ≤ 28`) · 내부 봉기 엔딩 | `city-unrest.jpg` | 중앙 거주구 시위·화염 |
| ✅ 완료 | `VIS_LOW_WORKFORCE` | 인력 한계(`W ≤ 32`) | `city-low-workforce.jpg` | 저전력·작업장 정지 |
| ✅ 완료 | `VIS_AUDIT_SWEEP` / `VIS_SCRUTINY_*` / `VIS_TAKEOVER_END` | 중앙 보안 봉쇄 · 감시 경계/임계 · 중앙 접수 | `city-danger-alert.jpg` | 중앙 감찰 드론 전용으로 역할 정립 |
| ✅ 완료 (Batch 1) | `VIS_DOME_BREACH` | 보호망 돔 부분 파손 (`protectionDamaged`) | `city-dome-breach.jpg` | 벌집 돔 상단·우측 파열 + 스파크 + 독성 안개 유입 (우선순위 제외 완료) |
| ✅ 완료 (Batch 1) | `VIS_DOME_COLLAPSE` | 보호망 완전 붕괴 (`COLLAPSE` 또는 손상+인력 `≤15`) | `city-dome-collapse.jpg` | 벌집 돔 완전 소멸·잔해, 정전·화재·붕괴 폐허 (우선순위 제외 완료) |
| ✅ 완료 (Batch 1) | `VIS_RAD_STORM` | 대재앙: 고농도 방사선 폭풍 (`DIS_RAD_STORM`) | `city-rad-storm.jpg` | 황록 방사선 폭풍·번개 + 과부하 균열 돔 + 인적 끊긴 거리 (우선순위 제외 완료) |
| ✅ 완료 (Batch 1) | `VIS_REACTOR_SURGE` | 대재앙: 주 발전기 역류 폭발 (`DIS_REACTOR_SURGE`) | `city-reactor-surge.jpg` | 우측 발전소 주황·청백 플라즈마 폭발 + 검은 연기 + 고압 아크 (우선순위 제외 완료) |

---

## 3. 남은 신규 제작 우선순위 대기열 (총 5종 · 완료된 P1 4종은 우선순위에서 제외됨)

> 아래 5종은 시스템 매니페스트(`src/data/cityVisuals.json`)에 이미 연동되어 있으며, 전용 이미지 제작 전까지 중앙 드론이 아닌 상황 맞춤 대체 이미지 + 전용 CCTV 오버레이·색조 필터 + 정확한 상태 배지/캡션으로 안전하게 동작합니다.

### 차기 최우선 — Batch 2 (구 P2, 남은 대재앙 3종)
| 우선순위 | ID | 대응 상황 | 목표 파일명 | 핵심 시각 연출 |
| --- | --- | --- | --- | --- |
| 1순위 (`P2-1`) | `VIS_STORAGE_BLIGHT` | 대재앙: 비축고 곰팡이 대창궐 (`DIS_STORAGE_BLIGHT`) | `city-storage-blight.jpg` | 좌측 수경재배 돔·식량 창고를 뒤덮는 보라-황록 변이 곰팡이 포자 구름 + 오염 식량 소각 |
| 2순위 (`P2-2`) | `VIS_EPIDEMIC` | 대재앙: 거주구 급성 열병 확산 (`DIS_EPIDEMIC`) | `city-epidemic.jpg` | 중앙 거주구 도로에 백색-황색 격리 천막·방역 검문소·강렬한 의료 조명·방호복 인력 |
| 3순위 (`P2-3`) | `VIS_DRONE_RAID` | 대재앙: 폭주 채굴 기계군 습격 (`DIS_DRONE_RAID`) | `city-drone-raid.jpg` | 우측 외곽 돔 경계·자재 야적장을 부수고 돌입한 거대 다족 산업 채굴 드릴 기계들 + 불꽃 |

### 확장 대기 — Batch 3 (구 P3, 장기 플래그 & 자립 연출 2종)
| 우선순위 | ID | 대응 상황 | 목표 파일명 | 핵심 시각 연출 |
| --- | --- | --- | --- | --- |
| 4순위 (`P3-1`) | `VIS_STRIKE_LOCKDOWN` | 현장 파업·작업장 봉쇄 (`strikeActive`) | `city-strike-lockdown.jpg` | 우측 크레인·공장 소등, 작업장 정문 파업 바리케이드·현수막 대치(화재 시위와 구분) |
| 5순위 (`P3-2`) | `VIS_INDEPENDENT` | 자립 설비 가동 / 독립 하이브 (`independenceReady` / `INDEPENDENT_HIVE`) | `city-independent.jpg` | 중앙 통제 없이 자체 동력으로 따뜻한 에메랄드-골드 빛을 발하는 자립 보호망과 활기찬 광장 |
