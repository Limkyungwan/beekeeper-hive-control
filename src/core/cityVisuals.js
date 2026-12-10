/**
 * 순수 도시 상황 CCTV 비주얼 판별 모듈 (브라우저 전역·난수 미사용).
 * src/data/cityVisuals.json의 우선순위 분포 계획에 따라 현재 상태에 가장 직관적인
 * 도시 중계 이미지를 선택하며, 아직 제작 대기(status: "planned")인 항목은
 * 깨진 이미지 없이 대체 이미지 + 전용 CCTV 색조 필터 클래스로 안전하게 표시한다.
 */

function matchesRule(state, rule) {
  if (!rule || typeof rule !== 'object') return false;
  if (rule.default === true) return true;

  if (Array.isArray(rule.any)) {
    return rule.any.some((sub) => matchesRule(state, sub));
  }

  if (Array.isArray(rule.endingIds)) {
    if (!state?.endingId || !rule.endingIds.includes(state.endingId)) return false;
  }

  if (Array.isArray(rule.disasterIds)) {
    const activeDisasterId = state?.lastDisaster?.id || null;
    if (!activeDisasterId || !rule.disasterIds.includes(activeDisasterId)) return false;
  }

  if (Array.isArray(rule.allFlags)) {
    const flags = state?.flags || {};
    for (const fk of rule.allFlags) {
      if (!flags[fk]) return false;
    }
  }

  if (rule.resources && typeof rule.resources === 'object') {
    const res = state?.resources || {};
    for (const [k, cond] of Object.entries(rule.resources)) {
      const val = Number(res[k]);
      if (!Number.isFinite(val)) return false;
      if (typeof cond.lte === 'number' && val > cond.lte) return false;
      if (typeof cond.gte === 'number' && val < cond.gte) return false;
      if (typeof cond.lt === 'number' && val >= cond.lt) return false;
      if (typeof cond.gt === 'number' && val <= cond.gt) return false;
    }
  }

  return true;
}

/**
 * 우선순위 오름차순으로 정렬된 매니페스트에서 현재 게임 상태와 일치하는
 * 최우선 도시 CCTV 비주얼 상태를 반환한다.
 */
export function resolveCityVisual(state, visualManifest, overrideId = null) {
  const list = Array.isArray(visualManifest)
    ? [...visualManifest].sort((a, b) => a.priority - b.priority)
    : [];

  let matched = null;
  if (overrideId) {
    matched = list.find((entry) => entry.id === overrideId) || null;
  }
  if (!matched) {
    matched = list.find((entry) => matchesRule(state, entry.match)) || null;
  }

  if (!matched) {
    return {
      id: 'VIS_NORMAL',
      src: './images/city-normal.jpg',
      severity: 'normal',
      badge: '정상 가동',
      caption: '식량 · 거주 · 자재 구역 정상 운영',
      filterClass: '',
      isFallback: false,
      blackout: false,
    };
  }

  const isReady = matched.status === 'ready';
  const src = isReady ? matched.image : matched.fallbackImage || './images/city-normal.jpg';
  const filterClass = isReady ? '' : matched.plannedFilterClass || '';

  return {
    id: matched.id,
    tier: matched.tier || 'base',
    status: matched.status || 'ready',
    src,
    severity: matched.severity || 'normal',
    badge: matched.badge || '정상 가동',
    caption: matched.caption || '식량 · 거주 · 자재 구역 정상 운영',
    filterClass,
    isFallback: !isReady,
    blackout: false,
  };
}

/**
 * 제작이 완료되지 않은(status !== 'ready') 신규 제작 우선순위 목록만 반환한다.
 * 적용 완료된 이미지는 자동으로 우선순위 대기열에서 제외된다.
 */
export function getPendingVisualQueue(visualManifest) {
  if (!Array.isArray(visualManifest)) return [];
  return visualManifest
    .filter((entry) => entry.status !== 'ready')
    .sort((a, b) => a.priority - b.priority);
}
