/**
 * 플레이 스타일 분석기 (순수 코어 모듈 — 브라우저 전역·Math.random 미사용).
 * 엔딩 화면에서 플레이어의 14일(또는 조기 종료) 운영 방향, 통치 노선, 자원 운용 비중,
 * 주요 결정 하이라이트를 종합 요약한다.
 */

export function analyzePlayStyle(state) {
  const ps = state?.playStats || {};
  const r = state?.resources || { food: 0, material: 0, workforce: 0, trust: 0, scrutiny: 0 };
  const f = state?.flags || {};

  const residentRaw = (ps.residentScore || 0) + (r.trust >= 65 ? 18 : 0) + (state.finalStance === 'independent' ? 24 : 0);
  const orgRaw =
    (ps.orgScore || 0) +
    (r.scrutiny <= 35 ? 18 : 0) +
    (state.overpaidCount || 0) * 14 +
    (state.finalStance === 'comply' ? 24 : 0);

  const govTotal = Math.max(1, residentRaw + orgRaw);
  // 0 = 완전 주민 우선, 50 = 중립/균형, 100 = 완전 중앙(비키퍼) 순응
  const orgLeanPct = Math.max(6, Math.min(94, Math.round((orgRaw / govTotal) * 100)));
  const residentLeanPct = 100 - orgLeanPct;

  const foodWeight = Math.max(1, (ps.foodGained || 0) + Math.round(r.food * 0.45));
  const matWeight = Math.max(1, (ps.materialGained || 0) + Math.round(r.material * 0.45) + (state.paidCount || 0) * 8);
  const workWeight = Math.max(1, (ps.workforceGained || 0) + Math.round(r.workforce * 0.35));
  const resSum = foodWeight + matWeight + workWeight;

  const foodPct = Math.round((foodWeight / resSum) * 100);
  const materialPct = Math.round((matWeight / resSum) * 100);
  const workforcePct = Math.max(0, 100 - foodPct - materialPct);

  // 대표 관리자 유형 결정
  let code = 'STYLE-BAL';
  let archetype = '아슬아슬한 줄타기 중재자';
  let tagline = '주민의 생존과 중앙의 압박 사이에서 실리적 균형을 찾아낸 현실주의 관제사';

  if (f.blackMarketDeal && (state.missedQuota >= 1 || f.refusedOrder)) {
    code = 'STYLE-SHD';
    archetype = '지하 거래 · 불복종 반항가';
    tagline = '규정보다 하이브의 생존을 앞세우며 비공식 수단과 저항을 서슴지 않은 이단 관리자';
  } else if (orgLeanPct >= 62 && (state.overpaidCount >= 1 || state.paidCount >= 3)) {
    code = 'STYLE-ORG';
    archetype = '냉철한 중앙 충성관';
    tagline = '비키퍼 중앙 관제국의 할당량과 질서를 최우선으로 관철한 철두철미한 관료';
  } else if (residentLeanPct >= 62 && (r.trust >= 55 || f.unionSupport || f.civicBrigade)) {
    code = 'STYLE-RES';
    archetype = '주민의 방패형 관리자';
    tagline = '감시와 압박을 감수하고서라도 하이브 거주민의 신뢰와 연대를 끝까지 지켜낸 지도자';
  } else if (materialPct >= 44 && (state.paidCount >= 3 || (ps.materialGained || 0) >= 45)) {
    code = 'STYLE-LOG';
    archetype = '철저한 비축형 물류관리자';
    tagline = '자재 수급과 설비 보강, 정기 컨테이너 납부에 역량을 집중한 산업 운영 전문가';
  } else if (foodPct >= 42) {
    code = 'STYLE-PRO';
    archetype = '민생 최우선 보급관';
    tagline = '배급 안정과 식량 비축을 최우선으로 삼아 기아 없는 도시를 꾸려낸 보급 책임자';
  } else if ((state.disasterCount || 0) >= 2 || (ps.missionsTotal || 0) >= 3) {
    code = 'STYLE-TAC';
    archetype = '위기 돌파 현장 지휘관';
    tagline = '연이은 돌발 미션과 대재앙 속에서도 현장을 직접 지휘하며 버텨낸 야전 관제사';
  }

  // 플레이 성향 서사 요약 생성 (2~3문장)
  const summaryLines = [];

  if (orgLeanPct >= 60) {
    summaryLines.push(
      `이번 평가에서 당신은 주민 요구보다 중앙 관제국(BEEKEEPER)의 질서와 할당량 준수를 우선하는 통제 노선(중앙 순응 ${orgLeanPct}%)을 선택했습니다.`,
    );
  } else if (residentLeanPct >= 60) {
    summaryLines.push(
      `이번 평가에서 당신은 중앙 감시 상승을 감수하면서까지 주민의 처우와 신뢰 확보를 최우선에 둔 친주민 노선(주민 우선 ${residentLeanPct}%)을 걸었습니다.`,
    );
  } else {
    summaryLines.push(
      `이번 평가에서 당신은 주민 신뢰(${residentLeanPct}%)와 중앙 순응(${orgLeanPct}%) 어느 한쪽으로 치우치지 않고 상황에 따라 유연하게 타협하는 중재 노선을 택했습니다.`,
    );
  }

  const topRes =
    materialPct >= foodPct && materialPct >= workforcePct
      ? `자재 확보와 설비·납부 대응(${materialPct}%)`
      : foodPct >= workforcePct
        ? `식량 비축과 배급 안정(${foodPct}%)`
        : `작업 인력 보존과 현장 가동률 유지(${workforcePct}%)`;

  const quotaNote =
    (state.overpaidCount || 0) >= 2
      ? `정기 납부에서 초과 납부를 ${state.overpaidCount}회 단행해 중앙의 신뢰를 강하게 끌어당겼습니다.`
      : state.missedQuota >= 2
        ? `정기 납부를 ${state.missedQuota}회 거부하며 자재를 지키는 강수를 두었습니다.`
        : state.paidCount >= 3
          ? `정기 납부 ${state.paidCount}회를 정규 인정받으며 안정적인 물류 운영을 유지했습니다.`
          : (state.underpaidCount || 0) >= 2
            ? `축소 납부를 ${state.underpaidCount}회 활용해 자재 소모를 아끼는 전략을 펼쳤습니다.`
            : '제한된 자재 속에서 매 납부일마다 치열한 수량 결정을 이어갔습니다.';

  summaryLines.push(`자원 운용에서는 ${topRes}에 가장 큰 비중을 두었으며, ${quotaNote}`);

  if ((ps.trustChecksTotal || 0) > 0) {
    const rate = Math.round(((ps.trustChecksPassed || 0) / ps.trustChecksTotal) * 100);
    summaryLines.push(
      `주민 신뢰가 걸린 현장 작전 ${ps.trustChecksTotal}건 중 ${ps.trustChecksPassed}건(${rate}%)을 성공시키며 도시의 신뢰 관리가 실제 결과로 이어졌습니다.`,
    );
  } else if ((state.disasterCount || 0) > 0) {
    summaryLines.push(
      `평가 기간 중 발생한 대재앙 ${state.disasterCount}회를 온몸으로 맞닥뜨리며 하이브의 존속을 놓고 끝까지 분투했습니다.`,
    );
  }

  // 핵심 플레이 하이라이트 태그 (최대 6개)
  const highlights = [];
  if ((state.overpaidCount || 0) > 0) highlights.push({ text: `초과 납부 ${state.overpaidCount}회`, tone: 'org' });
  if (state.missedQuota > 0) highlights.push({ text: `납부 거부 ${state.missedQuota}회`, tone: 'warn' });
  if ((ps.trustChecksTotal || 0) > 0) {
    highlights.push({
      text: `신뢰 작전 ${ps.trustChecksPassed}/${ps.trustChecksTotal} 성공`,
      tone: ps.trustChecksPassed >= ps.trustChecksFailed ? 'good' : 'warn',
    });
  }
  if ((ps.missionsTotal || 0) > 0) {
    highlights.push({ text: `돌발 미션 ${ps.missionsTotal}건 대응`, tone: 'accent' });
  }
  if (f.civicBrigade) highlights.push({ text: '주민 자발 정비단 결성', tone: 'good' });
  if (f.escapedRefugees) highlights.push({ text: '외곽 피난민 수용', tone: 'good' });
  if (f.refugeeRejected) highlights.push({ text: '피난민 수용 거절', tone: 'org' });
  if (f.blackMarketDeal) highlights.push({ text: '암시장 비공식 거래', tone: 'warn' });
  if (f.propagandaInstalled) highlights.push({ text: '중앙 선전 방송 수용', tone: 'org' });
  if (f.clinicExpanded) highlights.push({ text: '의무실 확충', tone: 'good' });
  if (f.strikeActive) highlights.push({ text: '파업·시위 진통', tone: 'warn' });
  if ((state.disasterCount || 0) > 0) highlights.push({ text: `대재앙 ${state.disasterCount}회 경험`, tone: 'warn' });

  return {
    code,
    archetype,
    tagline,
    orgLeanPct,
    residentLeanPct,
    resourceShares: {
      food: foodPct,
      material: materialPct,
      workforce: workforcePct,
    },
    summaryLines,
    highlights: highlights.slice(0, 6),
  };
}
