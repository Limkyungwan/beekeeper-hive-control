import {
  DAILY_FOOD_CONSUMPTION,
  ENDING_IDS,
  MAX_DAYS,
  PHASES,
  PRODUCTION_DIVISORS,
  PROTECTION_DAMAGED_WORKFORCE_DELTA,
  PROTECTION_SUPPORT,
  QUOTA_EFFECTS,
  QUOTA_TABLE,
  RESOURCE_KEYS,
  RESOURCE_META,
  SHIFTS_PER_DAY,
  STARVATION_PENALTY,
  WEEKLY_REPORT_DAYS,
} from './constants.js';
import { describeUnmetConditions, evaluateConditions } from './conditions.js';
import { buildEventMap, selectNextEvent } from './events.js';
import { clampResource, cloneState, createWeeklyAccumulator } from './state.js';

export function startGame(state, events) {
  if (state.phase !== PHASES.MENU) {
    return state;
  }
  const next = cloneState(state);
  next.day = 1;
  next.shift = 1;
  next.todayEventIds = [];
  next.weeklyAccumulator = createWeeklyAccumulator(1, next.resources);
  const selection = selectNextEvent(next, events);
  next.currentEventId = selection.eventId;
  next.rngState = selection.rngState;
  next.queuedEvents = selection.queuedEvents;
  next.seenEvents = selection.seenEvents;
  next.eventLastSeenDay = selection.eventLastSeenDay;
  next.todayEventIds = selection.todayEventIds;
  next.phase = PHASES.EVENT;
  return next;
}

export function getChoiceAvailability(state, choice) {
  const reasons = [];

  if (choice.costs && typeof choice.costs === 'object') {
    for (const [key, cost] of Object.entries(choice.costs)) {
      if (typeof cost === 'number' && cost > 0) {
        const current = state.resources[key] ?? 0;
        if (current < cost) {
          const meta = RESOURCE_META[key];
          const label = meta ? meta.label : key;
          reasons.push(`${label} ${cost} 필요`);
        }
      }
    }
  }

  if (choice.conditions && !evaluateConditions(choice.conditions, state)) {
    reasons.push(...describeUnmetConditions(choice.conditions, state));
  }

  return {
    available: reasons.length === 0,
    reasons,
  };
}

export function evaluateEnding(state) {
  const { food, material, workforce, trust, scrutiny } = state.resources;

  // 실패 판정 (날짜 무관, 우선순위 엄수: COLLAPSE > UPRISING > TAKEOVER)
  if (workforce <= 0) {
    return ENDING_IDS.COLLAPSE;
  }
  if (trust <= 0) {
    return ENDING_IDS.UPRISING;
  }
  if (scrutiny >= 100 || state.missedQuota >= QUOTA_EFFECTS.maxMissedBeforeTakeover) {
    return ENDING_IDS.TAKEOVER;
  }

  // 생존 판정 (day === 14이고 실패 미해당 시, 우선순위 엄수)
  if (state.day >= MAX_DAYS) {
    if (
      state.finalStance === 'independent' &&
      state.flags.independenceReady === true &&
      trust >= 65 &&
      food >= 10 &&
      material >= 10 &&
      workforce >= 40
    ) {
      return ENDING_IDS.INDEPENDENT_HIVE;
    }

    if (
      state.finalStance === 'comply' &&
      state.paidCount >= 4 &&
      scrutiny <= 35
    ) {
      return ENDING_IDS.MODEL_HIVE;
    }

    return ENDING_IDS.CONDITIONAL_SURVIVAL;
  }

  return null;
}

/**
 * 일일 정산 내부 실행 (매일 3교대 종료 시 호출).
 * 누적 주간 보고서(weeklyAccumulator)에 집계하고,
 * 7일차/14일차 또는 조기 종료 시에만 phase='settlement'로 주간 기밀 보고서를 연다.
 */
function settleDayOnState(next, events) {
  const settledDay = next.day;
  const beforeResources = { ...next.resources };

  if (!next.weeklyAccumulator) {
    next.weeklyAccumulator = createWeeklyAccumulator(settledDay, beforeResources);
  }
  const acc = next.weeklyAccumulator;

  // Step 2: 생산 · 보호 지원 · 식량 소비 합산
  const foodProd = Math.floor(next.resources.workforce / PRODUCTION_DIVISORS.food);
  const matProd = Math.floor(next.resources.workforce / PRODUCTION_DIVISORS.material);

  const supportActive = next.resources.scrutiny < PROTECTION_SUPPORT.scrutinyLimit;
  const foodSup = supportActive ? PROTECTION_SUPPORT.food : 0;
  const matSup = supportActive ? PROTECTION_SUPPORT.material : 0;
  const foodCons = DAILY_FOOD_CONSUMPTION;

  next.resources.food = clampResource(next.resources.food + foodProd + foodSup + foodCons);
  next.resources.material = clampResource(next.resources.material + matProd + matSup);

  acc.daysSettled += 1;
  acc.endDay = settledDay;
  acc.production.food += foodProd;
  acc.production.material += matProd;
  if (supportActive) {
    acc.support.activeDays += 1;
    acc.support.food += foodSup;
    acc.support.material += matSup;
  } else {
    acc.support.suspendedDays += 1;
  }
  acc.consumption.food += foodCons;

  // 기아 페널티: 합산 직후 F === 0이면 W -10, T -8
  let starvation = null;
  if (next.resources.food === 0) {
    next.resources.workforce = clampResource(next.resources.workforce + STARVATION_PENALTY.workforce);
    next.resources.trust = clampResource(next.resources.trust + STARVATION_PENALTY.trust);
    starvation = {
      workforceDelta: STARVATION_PENALTY.workforce,
      trustDelta: STARVATION_PENALTY.trust,
    };
    acc.starvationDays += 1;
    acc.starvationWorkforceDelta += STARVATION_PENALTY.workforce;
    acc.starvationTrustDelta += STARVATION_PENALTY.trust;
  }

  // Step 3: 할당량 납부 (3, 6, 9, 12, 14일)
  let quota = null;
  const quotaRequired = QUOTA_TABLE[settledDay];
  if (typeof quotaRequired === 'number') {
    if (next.resources.material >= quotaRequired) {
      next.resources.material = clampResource(next.resources.material - quotaRequired);
      next.resources.scrutiny = clampResource(
        next.resources.scrutiny + QUOTA_EFFECTS.successScrutinyDelta,
      );
      next.paidCount += 1;
      quota = {
        day: settledDay,
        required: quotaRequired,
        paid: true,
        materialDelta: -quotaRequired,
        scrutinyDelta: QUOTA_EFFECTS.successScrutinyDelta,
        trustDelta: 0,
      };
    } else {
      const materialLost = -next.resources.material;
      next.resources.material = 0;
      next.resources.scrutiny = clampResource(
        next.resources.scrutiny + QUOTA_EFFECTS.failScrutinyDelta,
      );
      next.resources.trust = clampResource(
        next.resources.trust + QUOTA_EFFECTS.failTrustDelta,
      );
      next.missedQuota += 1;
      quota = {
        day: settledDay,
        required: quotaRequired,
        paid: false,
        materialDelta: materialLost,
        scrutinyDelta: QUOTA_EFFECTS.failScrutinyDelta,
        trustDelta: QUOTA_EFFECTS.failTrustDelta,
      };
    }
    acc.quotas.push({ ...quota });
  }

  // Step 4: 보호망 손상 페널티
  let protectionPenalty = null;
  if (next.flags.protectionDamaged === true) {
    next.everDamaged = true;
    next.resources.workforce = clampResource(
      next.resources.workforce + PROTECTION_DAMAGED_WORKFORCE_DELTA,
    );
    protectionPenalty = {
      workforceDelta: PROTECTION_DAMAGED_WORKFORCE_DELTA,
    };
    acc.protectionDamagedDays += 1;
    acc.protectionWorkforceDelta += PROTECTION_DAMAGED_WORKFORCE_DELTA;
  }

  if (
    next.resources.scrutiny >= 80 ||
    next.resources.workforce <= 20 ||
    next.resources.trust <= 20
  ) {
    next.hadCrisis = true;
  }

  // Step 5: 종료 조건 판정
  const endingId = evaluateEnding(next);
  next.endingId = endingId;

  const afterResources = { ...next.resources };

  next.lastDailySummary = {
    day: settledDay,
    foodProd,
    matProd,
    supportActive,
    quota,
    starvation: Boolean(starvation),
    protectionDamaged: Boolean(protectionPenalty),
    endingId,
  };

  next.history.push({
    type: 'settlement',
    day: settledDay,
    quotaPaid: quota ? quota.paid : null,
    quotaRequired: quota ? quota.required : null,
    starvation: Boolean(starvation),
    protectionDamaged: Boolean(protectionPenalty),
    supportActive,
    endingId,
    afterResources: { ...afterResources },
  });

  // 다음 날 준비 (종료 미해당 시)
  let nextDay = settledDay;
  if (!endingId) {
    nextDay = settledDay + 1;
    next.day = nextDay;
    next.shift = 1;
    next.todayEventIds = [];
    const selection = selectNextEvent(next, events);
    next.currentEventId = selection.eventId;
    next.rngState = selection.rngState;
    next.queuedEvents = selection.queuedEvents;
    next.seenEvents = selection.seenEvents;
    next.eventLastSeenDay = selection.eventLastSeenDay;
    next.todayEventIds = selection.todayEventIds;
  } else {
    next.currentEventId = null;
  }

  const isWeeklyReportDay = WEEKLY_REPORT_DAYS.includes(settledDay);
  const shouldOpenReport = Boolean(endingId) || isWeeklyReportDay;

  if (shouldOpenReport) {
    const failedQuotas = acc.quotas.filter((q) => !q.paid).length;
    next.lastSettlementLog = {
      isWeekly: true,
      weekNumber: acc.weekNumber,
      startDay: acc.startDay,
      endDay: acc.endDay,
      day: settledDay,
      daysSettled: acc.daysSettled,
      nextDay: endingId ? null : nextDay,
      beforeResources: { ...acc.startResources },
      afterResources: { ...afterResources },
      production: { ...acc.production },
      support: { ...acc.support },
      consumption: { ...acc.consumption },
      starvation:
        acc.starvationDays > 0
          ? {
              days: acc.starvationDays,
              workforceDelta: acc.starvationWorkforceDelta,
              trustDelta: acc.starvationTrustDelta,
            }
          : null,
      quota: quota ? { ...quota } : null,
      quotas: acc.quotas.map((q) => ({ ...q })),
      failedQuotas,
      protectionPenalty:
        acc.protectionDamagedDays > 0
          ? {
              days: acc.protectionDamagedDays,
              workforceDelta: acc.protectionWorkforceDelta,
            }
          : null,
      endingId,
    };

    // 다음 주차를 위해 누적기 초기화
    if (!endingId) {
      next.weeklyAccumulator = createWeeklyAccumulator(nextDay, afterResources);
    }

    next.phase = PHASES.SETTLEMENT;
  } else {
    // 주중 평일 정산은 논스톱으로 다음 날 오전 사건으로 바로 이어짐
    next.phase = PHASES.EVENT;
  }
}

/**
 * 사건 선택 처리 (논스톱 3교대 진행 + 주간 보고서).
 * - 선택 즉시 비용/효과/플래그/예약/도감 반영 및 lastChoiceSnapshot 기록
 * - 1·2교대: 결과 화면 중단 없이 즉시 다음 교대 사건으로 이동
 * - 3교대: 일일 자동 정산 수행 -> 7/14일차 또는 조기 종료 시에만 주간 기밀 보고서(settlement) 진입
 */
export function applyChoice(state, choiceId, events) {
  if (state.phase !== PHASES.EVENT) {
    return state;
  }

  const eventMap = buildEventMap(events);
  const currentEvent = eventMap.get(state.currentEventId);
  if (!currentEvent) {
    return state;
  }

  const choice = currentEvent.choices.find((c) => c.id === choiceId);
  if (!choice) {
    return state;
  }

  const availability = getChoiceAvailability(state, choice);
  if (!availability.available) {
    return state;
  }

  const next = cloneState(state);
  const beforeResources = { ...next.resources };

  // 1) 비용(costs) 차감 후 clamp
  if (choice.costs && typeof choice.costs === 'object') {
    for (const [key, cost] of Object.entries(choice.costs)) {
      if (typeof cost === 'number' && cost > 0 && key in next.resources) {
        next.resources[key] = clampResource(next.resources[key] - cost);
      }
    }
  }

  // 2) 즉시 효과(effects) 적용 후 clamp
  if (choice.effects && typeof choice.effects === 'object') {
    for (const [key, delta] of Object.entries(choice.effects)) {
      if (typeof delta === 'number' && key in next.resources) {
        next.resources[key] = clampResource(next.resources[key] + delta);
      }
    }
  }

  // 3) 플래그 적용
  const appliedFlags = {};
  if (choice.setFlags && typeof choice.setFlags === 'object') {
    for (const [flagKey, flagValue] of Object.entries(choice.setFlags)) {
      if (flagKey in next.flags) {
        next.flags[flagKey] = Boolean(flagValue);
        appliedFlags[flagKey] = Boolean(flagValue);
      }
    }
  }

  // 4) 후속 사건 예약
  const scheduledEvents = [];
  if (Array.isArray(choice.schedule)) {
    for (const entry of choice.schedule) {
      if (!entry || !entry.eventId) continue;
      const delay = Number(entry.delayDays) || 1;
      const dueDay = next.day + delay;
      if (dueDay <= MAX_DAYS) {
        const queued = { eventId: entry.eventId, dueDay };
        next.queuedEvents.push(queued);
        scheduledEvents.push(queued);
      }
    }
  }

  // 5) 도감 해금
  const newlyUnlockedRecords = [];
  if (Array.isArray(choice.unlockRecords)) {
    for (const recordId of choice.unlockRecords) {
      if (recordId && !next.unlockedRecords.includes(recordId)) {
        next.unlockedRecords.push(recordId);
        newlyUnlockedRecords.push(recordId);
      }
    }
  }

  // 6) 최종 입장 적용
  if (choice.finalStance) {
    next.finalStance = choice.finalStance;
  }

  // 7) seenEvents 보장
  if (!next.seenEvents.includes(currentEvent.id)) {
    next.seenEvents.push(currentEvent.id);
  }
  next.eventLastSeenDay[currentEvent.id] = next.day;

  const afterResources = { ...next.resources };
  const deltas = {};
  for (const key of RESOURCE_KEYS) {
    deltas[key] = afterResources[key] - beforeResources[key];
  }

  if (next.flags.protectionDamaged) {
    next.everDamaged = true;
  }
  if (
    next.resources.scrutiny >= 80 ||
    next.resources.workforce <= 20 ||
    next.resources.trust <= 20
  ) {
    next.hadCrisis = true;
  }

  next.lastChoiceSnapshot = {
    day: next.day,
    shift: next.shift,
    eventId: currentEvent.id,
    eventTitle: currentEvent.title,
    sender: currentEvent.sender,
    choiceId: choice.id,
    choiceLabel: choice.label,
    resultText: choice.result,
    beforeResources,
    afterResources,
    deltas,
    setFlags: appliedFlags,
    newlyUnlockedRecords,
    scheduledEvents,
    finalStance: choice.finalStance || null,
  };

  next.history.push({
    type: 'choice',
    day: next.day,
    shift: next.shift,
    eventId: currentEvent.id,
    eventTitle: currentEvent.title,
    sender: currentEvent.sender,
    choiceId: choice.id,
    choiceLabel: choice.label,
    resultText: choice.result,
    deltas: { ...deltas },
  });

  // 1·2교대는 결과 중단 없이 즉시 다음 교대 사건으로 이동
  if (next.shift < SHIFTS_PER_DAY) {
    next.lastDailySummary = null;
    next.shift += 1;
    const selection = selectNextEvent(next, events);
    next.currentEventId = selection.eventId;
    next.rngState = selection.rngState;
    next.queuedEvents = selection.queuedEvents;
    next.seenEvents = selection.seenEvents;
    next.eventLastSeenDay = selection.eventLastSeenDay;
    next.todayEventIds = selection.todayEventIds;
    next.phase = PHASES.EVENT;
    return next;
  }

  // 3교대(야간) 완료 -> 일일 정산 실행 (7/14일차 또는 조기 종료 시 주간 기밀 보고서 표시)
  settleDayOnState(next, events);
  return next;
}

/**
 * 단위 테스트/직접 정산 호출 호환용 엔트리포인트 (phase === 'result'일 때 일일 정산 실행)
 */
export function runSettlement(state, events) {
  if (state.phase !== PHASES.RESULT) {
    return state;
  }
  const next = cloneState(state);
  settleDayOnState(next, events);
  return next;
}

export function proceedFromSettlement(state) {
  if (state.phase !== PHASES.SETTLEMENT) {
    return state;
  }
  const next = cloneState(state);
  next.phase = next.endingId ? PHASES.ENDING : PHASES.EVENT;
  return next;
}

export function getNextQuotaInfo(day) {
  const quotaDays = Object.keys(QUOTA_TABLE)
    .map(Number)
    .sort((a, b) => a - b);
  for (const qDay of quotaDays) {
    if (qDay >= day) {
      return { day: qDay, amount: QUOTA_TABLE[qDay], daysLeft: qDay - day };
    }
  }
  return null;
}
