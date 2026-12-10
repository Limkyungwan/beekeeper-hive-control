import {
  DAILY_BONUSES,
  DAILY_EXPENSES,
  ENDING_IDS,
  MAX_DAYS,
  PHASES,
  PRODUCTION_DIVISORS,
  PROTECTION_DAMAGED_MATERIAL_DELTA,
  PROTECTION_DAMAGED_WORKFORCE_DELTA,
  PROTECTION_SUPPORT,
  QUOTA_EFFECTS,
  QUOTA_TABLE,
  QUOTA_TIER_ORDER,
  QUOTA_TIERS,
  RESOURCE_KEYS,
  RESOURCE_META,
  SHIFTS_PER_DAY,
  STARVATION_PENALTY,
  UPKEEP_SHORTAGE_PENALTY,
  WEEKLY_REPORT_DAYS,
} from './constants.js';
import { describeUnmetConditions, evaluateConditions } from './conditions.js';
import { computeDisasterChance, rollDailyDisaster } from './disasters.js';
import { buildEventMap, selectNextEvent } from './events.js';
import { nextRandom } from './prng.js';
import { clampResource, cloneState, createInitialPlayStats, createWeeklyAccumulator } from './state.js';

/**
 * 주민 신뢰도에 따라 확률 분기 선택지(outcomeCheck)의 성공 확률(0..1)을 계산한다.
 */
export function computeOutcomeSuccessChance(state, outcomeCheck) {
  if (!outcomeCheck || typeof outcomeCheck !== 'object') return 1;
  const trust = state?.resources?.trust ?? 50;
  const base = typeof outcomeCheck.baseChance === 'number' ? outcomeCheck.baseChance : 0.55;
  const scale = typeof outcomeCheck.trustScale === 'number' ? outcomeCheck.trustScale : 0.008;
  const minC = typeof outcomeCheck.minChance === 'number' ? outcomeCheck.minChance : 0.15;
  const maxC = typeof outcomeCheck.maxChance === 'number' ? outcomeCheck.maxChance : 0.94;
  const raw = base + (trust - 50) * scale;
  return Math.max(minC, Math.min(maxC, raw));
}

export function startGame(state, events) {
  if (state.phase !== PHASES.MENU) {
    return state;
  }
  const next = cloneState(state);
  next.day = 1;
  next.shift = 1;
  next.todayEventIds = [];
  next.todayHadSpecial = false;
  next.pendingQuota = null;
  next.weeklyAccumulator = createWeeklyAccumulator(1, next.resources);
  const selection = selectNextEvent(next, events);
  next.currentEventId = selection.eventId;
  next.rngState = selection.rngState;
  next.queuedEvents = selection.queuedEvents;
  next.seenEvents = selection.seenEvents;
  next.eventLastSeenDay = selection.eventLastSeenDay;
  next.todayEventIds = selection.todayEventIds;
  next.todayHadSpecial = selection.todayHadSpecial;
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

/**
 * 현재 상태 기준 일일 예상 수입(얻는 자원) / 지출(쓰는 자원) 내역을 계산한다 (UI 표시용).
 */
export function estimateDailyBalance(state) {
  const r = state.resources;
  const foodProd = Math.floor(r.workforce / PRODUCTION_DIVISORS.food);
  const matProd = Math.floor(r.workforce / PRODUCTION_DIVISORS.material);
  const supportActive = r.scrutiny < PROTECTION_SUPPORT.scrutinyLimit;
  const foodSup = supportActive ? PROTECTION_SUPPORT.food : 0;
  const matSup = supportActive ? PROTECTION_SUPPORT.material : 0;

  const highTrustActive = r.trust >= DAILY_BONUSES.highTrustThreshold;
  const lowScrutinyActive = r.scrutiny <= DAILY_BONUSES.lowScrutinyThreshold;
  const bonusFood = highTrustActive ? DAILY_BONUSES.highTrustFood : 0;
  const bonusWorkforce = highTrustActive ? DAILY_BONUSES.highTrustWorkforce : 0;
  const bonusMaterial = lowScrutinyActive ? DAILY_BONUSES.lowScrutinyMaterial : 0;

  const foodCons = DAILY_EXPENSES.foodConsumption;
  const matUpkeep = DAILY_EXPENSES.materialUpkeep;
  const fatigue = DAILY_EXPENSES.workforceFatigue;
  const auditDrift = state.day >= DAILY_EXPENSES.auditPressureStartDay ? DAILY_EXPENSES.auditScrutinyDrift : 0;
  const damagedW = state.flags?.protectionDamaged ? PROTECTION_DAMAGED_WORKFORCE_DELTA : 0;
  const damagedM = state.flags?.protectionDamaged ? PROTECTION_DAMAGED_MATERIAL_DELTA : 0;

  return {
    income: {
      food: foodProd + foodSup + bonusFood,
      material: matProd + matSup + bonusMaterial,
      workforce: bonusWorkforce,
    },
    expense: {
      food: foodCons,
      material: matUpkeep + damagedM,
      workforce: fatigue + damagedW,
      scrutiny: auditDrift,
    },
    net: {
      food: foodProd + foodSup + bonusFood + foodCons,
      material: matProd + matSup + bonusMaterial + matUpkeep + damagedM,
      workforce: bonusWorkforce + fatigue + damagedW,
      scrutiny: auditDrift,
    },
    disasterChance: computeDisasterChance(state),
    supportActive,
    highTrustActive,
    lowScrutinyActive,
  };
}

/**
 * 정기 납부일 4단계 제출 옵션 목록과 현재 자재 기준 선택 가능 여부를 계산한다.
 */
export function getQuotaOptions(state) {
  const required = state.pendingQuota?.required ?? QUOTA_TABLE[state.day];
  if (typeof required !== 'number') return [];
  const currentMaterial = state.resources.material ?? 0;

  return QUOTA_TIER_ORDER.map((tierId) => {
    const tier = QUOTA_TIERS[tierId];
    const amount = tier.multiplier === 0 ? 0 : Math.ceil(required * tier.multiplier);
    const available = currentMaterial >= amount;
    return {
      id: tier.id,
      label: tier.label,
      sublabel: tier.sublabel,
      description: tier.description,
      required,
      amount,
      scrutinyDelta: tier.scrutinyDelta,
      trustDelta: tier.trustDelta,
      countsAsPaid: tier.countsAsPaid,
      countsAsMissed: tier.countsAsMissed,
      available,
      reason: available ? null : `자재 ${amount} 필요 (현재 ${currentMaterial})`,
    };
  });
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
 * 일일 정산 전반부 (납부 전):
 * 얻는 자원(생산·중앙 지원·운영 보너스) + 쓰는 자원(식량 소비·시설 유지비·교대 피로·감시 압박) + 기아/유지 부족 페널티.
 */
function applyPreQuotaDailyStep(next) {
  const settledDay = next.day;
  const beforeResources = { ...next.resources };

  if (!next.weeklyAccumulator) {
    next.weeklyAccumulator = createWeeklyAccumulator(settledDay, beforeResources);
  }
  const acc = next.weeklyAccumulator;

  // 1) 얻는 자원: 생산 · 보호 지원 · 운영 보너스
  const foodProd = Math.floor(next.resources.workforce / PRODUCTION_DIVISORS.food);
  const matProd = Math.floor(next.resources.workforce / PRODUCTION_DIVISORS.material);

  const supportActive = next.resources.scrutiny < PROTECTION_SUPPORT.scrutinyLimit;
  const foodSup = supportActive ? PROTECTION_SUPPORT.food : 0;
  const matSup = supportActive ? PROTECTION_SUPPORT.material : 0;

  const highTrustActive = next.resources.trust >= DAILY_BONUSES.highTrustThreshold;
  const bonusFood = highTrustActive ? DAILY_BONUSES.highTrustFood : 0;
  const bonusWorkforce = highTrustActive ? DAILY_BONUSES.highTrustWorkforce : 0;

  const lowScrutinyActive = next.resources.scrutiny <= DAILY_BONUSES.lowScrutinyThreshold;
  const bonusMaterial = lowScrutinyActive ? DAILY_BONUSES.lowScrutinyMaterial : 0;

  // 2) 쓰는 자원: 식량 소비 · 시설 유지비 · 3교대 피로 · 중앙 감시 압박
  const foodCons = DAILY_EXPENSES.foodConsumption;
  const matUpkeep = DAILY_EXPENSES.materialUpkeep;
  const fatigue = DAILY_EXPENSES.workforceFatigue;
  const auditDrift =
    settledDay >= DAILY_EXPENSES.auditPressureStartDay ? DAILY_EXPENSES.auditScrutinyDrift : 0;

  // 식량 합산 및 기아 판정
  next.resources.food = clampResource(next.resources.food + foodProd + foodSup + bonusFood + foodCons);

  // 자재 합산 및 시설 유지비 부족 판정
  const rawMaterialAfter = next.resources.material + matProd + matSup + bonusMaterial + matUpkeep;
  const hadUpkeepShortage = rawMaterialAfter < 0;
  next.resources.material = clampResource(rawMaterialAfter);

  // 인력(보너스 - 교대 피로) 및 자연 감시 압박 적용
  next.resources.workforce = clampResource(next.resources.workforce + bonusWorkforce + fatigue);
  if (auditDrift !== 0) {
    next.resources.scrutiny = clampResource(next.resources.scrutiny + auditDrift);
  }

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

  if (highTrustActive) {
    acc.bonuses.highTrustDays += 1;
    acc.bonuses.food += bonusFood;
    acc.bonuses.workforce += bonusWorkforce;
  }
  if (lowScrutinyActive) {
    acc.bonuses.lowScrutinyDays += 1;
    acc.bonuses.material += bonusMaterial;
  }

  acc.consumption.food += foodCons;
  acc.consumption.materialUpkeep += matUpkeep;
  acc.consumption.workforceFatigue += fatigue;
  acc.consumption.auditScrutiny += auditDrift;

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

  // 시설 유지 자재 부족 페널티: 자재가 0 미만으로 떨어졌을 때
  let upkeepShortage = null;
  if (hadUpkeepShortage) {
    next.resources.workforce = clampResource(
      next.resources.workforce + UPKEEP_SHORTAGE_PENALTY.workforce,
    );
    next.resources.trust = clampResource(next.resources.trust + UPKEEP_SHORTAGE_PENALTY.trust);
    upkeepShortage = {
      workforceDelta: UPKEEP_SHORTAGE_PENALTY.workforce,
      trustDelta: UPKEEP_SHORTAGE_PENALTY.trust,
    };
    acc.upkeepShortageDays += 1;
    acc.upkeepWorkforceDelta += UPKEEP_SHORTAGE_PENALTY.workforce;
    acc.upkeepTrustDelta += UPKEEP_SHORTAGE_PENALTY.trust;
  }

  return {
    beforeResources,
    foodProd,
    matProd,
    supportActive,
    foodSup,
    matSup,
    highTrustActive,
    lowScrutinyActive,
    bonusFood,
    bonusWorkforce,
    bonusMaterial,
    foodCons,
    matUpkeep,
    fatigue,
    auditDrift,
    starvation,
    upkeepShortage,
  };
}

/**
 * 선택한 납부 단계(overpay / standard / underpay / skip)를 적용하고 결과 객체를 반환한다.
 */
function applyQuotaChoiceOnState(next, required, tierId) {
  const tier = QUOTA_TIERS[tierId];
  if (!tier) return null;

  const amount = tier.multiplier === 0 ? 0 : Math.ceil(required * tier.multiplier);
  if (next.resources.material < amount) return null;

  const beforeM = next.resources.material;
  const beforeS = next.resources.scrutiny;
  const beforeT = next.resources.trust;

  next.resources.material = clampResource(next.resources.material - amount);
  next.resources.scrutiny = clampResource(next.resources.scrutiny + tier.scrutinyDelta);
  next.resources.trust = clampResource(next.resources.trust + tier.trustDelta);

  const actualMDelta = next.resources.material - beforeM;
  const actualSDelta = next.resources.scrutiny - beforeS;
  const actualTDelta = next.resources.trust - beforeT;

  if (tier.countsAsPaid) {
    next.paidCount += 1;
  }
  if (tier.countsAsMissed) {
    next.missedQuota += 1;
  }
  if (tier.id === 'overpay') {
    next.overpaidCount = (next.overpaidCount || 0) + 1;
    next.flags.overpaidFavor = true;
    next.flags.underpaidSuspicion = false;
    next.playStats.orgScore += 14;
    next.playStats.materialSpent += amount;
  } else if (tier.id === 'standard') {
    next.playStats.orgScore += 5;
    next.playStats.materialSpent += amount;
  } else if (tier.id === 'underpay') {
    next.underpaidCount = (next.underpaidCount || 0) + 1;
    next.flags.underpaidSuspicion = true;
    next.playStats.residentScore += 3;
    next.playStats.materialSpent += amount;
  } else if (tier.id === 'skip') {
    next.flags.underpaidSuspicion = true;
    next.playStats.orgScore -= 10;
  }

  const quota = {
    day: next.day,
    required,
    tier: tier.id,
    tierLabel: tier.label,
    tierSublabel: tier.sublabel,
    amountPaid: amount,
    paid: tier.countsAsPaid,
    missed: tier.countsAsMissed,
    materialDelta: actualMDelta,
    scrutinyDelta: actualSDelta,
    trustDelta: actualTDelta,
  };

  next.weeklyAccumulator.quotas.push({ ...quota });
  next.history.push({
    type: 'quota',
    day: next.day,
    required,
    tier: tier.id,
    tierLabel: tier.label,
    amountPaid: amount,
    paid: tier.countsAsPaid,
    missed: tier.countsAsMissed,
    deltas: {
      material: actualMDelta,
      scrutiny: actualSDelta,
      trust: actualTDelta,
    },
  });

  return quota;
}

/**
 * 일일 정산 후반부 (납부 이후):
 * 보호망 손상 페널티 -> 확률적 대재앙 추첨 -> 종료 판정 -> 연대기 기록 -> 다음 날 또는 주간 보고서 전이.
 */
function finalizeDailySettlement(next, events, disasters, { preQuotaSummary, quota }) {
  const settledDay = next.day;
  const acc = next.weeklyAccumulator;

  // Step 4: 보호망 손상 페널티
  let protectionPenalty = null;
  if (next.flags.protectionDamaged === true) {
    next.everDamaged = true;
    next.resources.workforce = clampResource(
      next.resources.workforce + PROTECTION_DAMAGED_WORKFORCE_DELTA,
    );
    next.resources.material = clampResource(
      next.resources.material + PROTECTION_DAMAGED_MATERIAL_DELTA,
    );
    protectionPenalty = {
      workforceDelta: PROTECTION_DAMAGED_WORKFORCE_DELTA,
      materialDelta: PROTECTION_DAMAGED_MATERIAL_DELTA,
    };
    acc.protectionDamagedDays += 1;
    acc.protectionWorkforceDelta += PROTECTION_DAMAGED_WORKFORCE_DELTA;
    acc.protectionMaterialDelta += PROTECTION_DAMAGED_MATERIAL_DELTA;
  }

  // Step 4.5: 확률적 대재앙 발생 판정 (4~13일차, 이미 실패한 상태가 아닐 때)
  let triggeredDisaster = null;
  const preDisasterFailure = evaluateEnding(next);
  if (!preDisasterFailure && Array.isArray(disasters) && disasters.length > 0) {
    const roll = rollDailyDisaster(next, disasters);
    next.rngState = roll.rngState;
    if (roll.disaster) {
      const dis = roll.disaster;
      const beforeDis = { ...next.resources };
      if (dis.effects && typeof dis.effects === 'object') {
        for (const [key, delta] of Object.entries(dis.effects)) {
          if (typeof delta === 'number' && key in next.resources) {
            next.resources[key] = clampResource(next.resources[key] + delta);
          }
        }
      }
      const appliedFlags = {};
      if (dis.setFlags && typeof dis.setFlags === 'object') {
        for (const [flagKey, flagVal] of Object.entries(dis.setFlags)) {
          if (flagKey in next.flags) {
            next.flags[flagKey] = Boolean(flagVal);
            appliedFlags[flagKey] = Boolean(flagVal);
          }
        }
      }
      if (next.flags.protectionDamaged) {
        next.everDamaged = true;
      }

      const disDeltas = {};
      for (const key of RESOURCE_KEYS) {
        const d = next.resources[key] - beforeDis[key];
        if (d !== 0) disDeltas[key] = d;
      }

      next.disasterCount = (next.disasterCount || 0) + 1;
      next.lastDisasterDay = settledDay;
      if (!next.seenDisasters.includes(dis.id)) {
        next.seenDisasters.push(dis.id);
      }

      triggeredDisaster = {
        day: settledDay,
        id: dis.id,
        code: dis.code,
        title: dis.title,
        severity: dis.severity,
        summary: dis.summary,
        deltas: disDeltas,
        setFlags: appliedFlags,
      };
      next.lastDisaster = triggeredDisaster;
      acc.disasters.push({ ...triggeredDisaster, deltas: { ...disDeltas } });
      next.history.push({
        type: 'disaster',
        day: settledDay,
        disasterId: dis.id,
        code: dis.code,
        title: dis.title,
        severity: dis.severity,
        summary: dis.summary,
        deltas: { ...disDeltas },
        setFlags: appliedFlags,
      });
    } else {
      next.lastDisaster = null;
    }
  } else {
    next.lastDisaster = null;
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
    foodProd: preQuotaSummary.foodProd,
    matProd: preQuotaSummary.matProd,
    supportActive: preQuotaSummary.supportActive,
    quota,
    starvation: Boolean(preQuotaSummary.starvation),
    upkeepShortage: Boolean(preQuotaSummary.upkeepShortage),
    protectionDamaged: Boolean(protectionPenalty),
    disaster: triggeredDisaster,
    endingId,
  };

  next.history.push({
    type: 'settlement',
    day: settledDay,
    quotaPaid: quota ? quota.paid : null,
    quotaTier: quota ? quota.tier : null,
    quotaTierLabel: quota ? quota.tierLabel : null,
    quotaRequired: quota ? quota.required : null,
    quotaAmountPaid: quota ? quota.amountPaid : null,
    starvation: Boolean(preQuotaSummary.starvation),
    upkeepShortage: Boolean(preQuotaSummary.upkeepShortage),
    protectionDamaged: Boolean(protectionPenalty),
    supportActive: preQuotaSummary.supportActive,
    disasterTitle: triggeredDisaster ? triggeredDisaster.title : null,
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
    next.todayHadSpecial = false;
    const selection = selectNextEvent(next, events);
    next.currentEventId = selection.eventId;
    next.rngState = selection.rngState;
    next.queuedEvents = selection.queuedEvents;
    next.seenEvents = selection.seenEvents;
    next.eventLastSeenDay = selection.eventLastSeenDay;
    next.todayEventIds = selection.todayEventIds;
    next.todayHadSpecial = selection.todayHadSpecial;
  } else {
    next.currentEventId = null;
  }

  const isWeeklyReportDay = WEEKLY_REPORT_DAYS.includes(settledDay);
  const shouldOpenReport = Boolean(endingId) || isWeeklyReportDay;

  if (shouldOpenReport) {
    const failedQuotas = acc.quotas.filter((q) => q.missed).length;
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
      bonuses: { ...acc.bonuses },
      consumption: { ...acc.consumption },
      starvation:
        acc.starvationDays > 0
          ? {
              days: acc.starvationDays,
              workforceDelta: acc.starvationWorkforceDelta,
              trustDelta: acc.starvationTrustDelta,
            }
          : null,
      upkeepShortage:
        acc.upkeepShortageDays > 0
          ? {
              days: acc.upkeepShortageDays,
              workforceDelta: acc.upkeepWorkforceDelta,
              trustDelta: acc.upkeepTrustDelta,
            }
          : null,
      quota: quota ? { ...quota } : null,
      quotas: acc.quotas.map((q) => ({ ...q })),
      failedQuotas,
      disasters: acc.disasters.map((d) => ({ ...d, deltas: { ...(d.deltas || {}) } })),
      protectionPenalty:
        acc.protectionDamagedDays > 0
          ? {
              days: acc.protectionDamagedDays,
              workforceDelta: acc.protectionWorkforceDelta,
              materialDelta: acc.protectionMaterialDelta,
            }
          : null,
      endingId,
    };

    if (!endingId) {
      next.weeklyAccumulator = createWeeklyAccumulator(nextDay, afterResources);
    }

    next.phase = PHASES.SETTLEMENT;
  } else {
    next.phase = PHASES.EVENT;
  }
}

/**
 * 사건 선택 처리 (논스톱 3교대 진행 + 납부일 수량 선택 + 주간 보고서).
 */
export function applyChoice(state, choiceId, events, disasters = []) {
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
  if (!next.playStats) {
    next.playStats = createInitialPlayStats();
  }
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

  // 2.5) 주민 신뢰도 기반 확률 분기 판정 (Mulberry32 결정론적 PRNG)
  let outcomeRecord = null;
  let resolvedResultText = choice.result;
  const extraFlagsToApply = [];
  const extraScheduleToApply = [];

  if (choice.outcomeCheck && typeof choice.outcomeCheck === 'object') {
    const chance = computeOutcomeSuccessChance(state, choice.outcomeCheck);
    const { value, nextState: nextRng } = nextRandom(next.rngState);
    next.rngState = nextRng;
    const succeeded = value < chance;

    next.playStats.trustChecksTotal += 1;
    if (succeeded) next.playStats.trustChecksPassed += 1;
    else next.playStats.trustChecksFailed += 1;

    const branchEffects = succeeded ? choice.outcomeCheck.successEffects : choice.outcomeCheck.failEffects;
    if (branchEffects && typeof branchEffects === 'object') {
      for (const [key, delta] of Object.entries(branchEffects)) {
        if (typeof delta === 'number' && key in next.resources) {
          next.resources[key] = clampResource(next.resources[key] + delta);
        }
      }
    }

    const branchFlags = succeeded ? choice.outcomeCheck.successSetFlags : choice.outcomeCheck.failSetFlags;
    if (branchFlags && typeof branchFlags === 'object') {
      extraFlagsToApply.push(branchFlags);
    }

    const branchSchedule = succeeded ? choice.outcomeCheck.successSchedule : choice.outcomeCheck.failSchedule;
    if (Array.isArray(branchSchedule)) {
      extraScheduleToApply.push(...branchSchedule);
    }

    const branchText = succeeded ? choice.outcomeCheck.successResult : choice.outcomeCheck.failResult;
    if (typeof branchText === 'string' && branchText.trim() !== '') {
      resolvedResultText = branchText;
    }

    const branchHeadline = succeeded
      ? choice.outcomeCheck.successHeadline
      : choice.outcomeCheck.failHeadline;

    outcomeRecord = {
      checked: true,
      succeeded,
      chance: Math.round(chance * 100),
      trustAtCheck: state.resources.trust,
      label: choice.outcomeCheck.label || '신뢰 판정',
      headline: typeof branchHeadline === 'string' && branchHeadline.trim() !== '' ? branchHeadline : null,
    };
  }

  // 3) 플래그 적용 (기본 + 확률 분기 플래그)
  const appliedFlags = {};
  const flagSets = [choice.setFlags, ...extraFlagsToApply];
  for (const flagObj of flagSets) {
    if (!flagObj || typeof flagObj !== 'object') continue;
    for (const [flagKey, flagValue] of Object.entries(flagObj)) {
      if (flagKey in next.flags) {
        next.flags[flagKey] = Boolean(flagValue);
        appliedFlags[flagKey] = Boolean(flagValue);
      }
    }
  }

  // 4) 후속 사건 예약 (기본 + 확률 분기 예약)
  const scheduledEvents = [];
  const allScheduleEntries = [
    ...(Array.isArray(choice.schedule) ? choice.schedule : []),
    ...extraScheduleToApply,
  ];
  for (const entry of allScheduleEntries) {
    if (!entry || !entry.eventId) continue;
    const delay = Number(entry.delayDays) || 1;
    const dueDay = next.day + delay;
    if (dueDay <= MAX_DAYS) {
      const queued = { eventId: entry.eventId, dueDay };
      next.queuedEvents.push(queued);
      scheduledEvents.push(queued);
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

  // 플레이 스타일 통계 누적 (엔딩 스타일 분석용)
  next.playStats.choicesMade += 1;
  if (currentEvent.special) next.playStats.specialEventsSeen += 1;
  if (currentEvent.arcLabel) next.playStats.chainedEventsSeen += 1;
  if (currentEvent.mission) {
    next.playStats.missionsTotal += 1;
    if (!outcomeRecord || outcomeRecord.succeeded) {
      next.playStats.missionsSucceeded += 1;
    }
  }
  if (deltas.trust > 0) next.playStats.residentScore += deltas.trust * 1.4;
  if (deltas.trust < 0) next.playStats.orgScore += Math.abs(deltas.trust) * 0.7;
  if (deltas.scrutiny < 0) next.playStats.orgScore += Math.abs(deltas.scrutiny) * 1.4;
  if (deltas.scrutiny > 0) next.playStats.residentScore += deltas.scrutiny * 0.6;
  if (appliedFlags.unionSupport || appliedFlags.escapedRefugees || appliedFlags.civicBrigade || appliedFlags.clinicExpanded) {
    next.playStats.residentScore += 10;
  }
  if (appliedFlags.propagandaInstalled || appliedFlags.refugeeRejected) {
    next.playStats.orgScore += 10;
  }
  if (deltas.food > 0) next.playStats.foodGained += deltas.food;
  if (deltas.food < 0) next.playStats.foodSpent += Math.abs(deltas.food);
  if (deltas.material > 0) next.playStats.materialGained += deltas.material;
  if (deltas.material < 0) next.playStats.materialSpent += Math.abs(deltas.material);
  if (deltas.workforce > 0) next.playStats.workforceGained += deltas.workforce;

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
    special: Boolean(currentEvent.special),
    mission: Boolean(currentEvent.mission),
    arcLabel: currentEvent.arcLabel || null,
    triggerHint: currentEvent.triggerHint || null,
    choiceId: choice.id,
    choiceLabel: choice.label,
    resultText: resolvedResultText,
    outcome: outcomeRecord,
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
    special: Boolean(currentEvent.special),
    mission: Boolean(currentEvent.mission),
    arcLabel: currentEvent.arcLabel || null,
    triggerHint: currentEvent.triggerHint || null,
    choiceId: choice.id,
    choiceLabel: choice.label,
    resultText: resolvedResultText,
    outcome: outcomeRecord,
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
    next.todayHadSpecial = selection.todayHadSpecial;
    next.phase = PHASES.EVENT;
    return next;
  }

  // 3교대(야간) 완료 -> 일일 수입/지출 정산
  const preQuotaSummary = applyPreQuotaDailyStep(next);
  const quotaRequired = QUOTA_TABLE[next.day];

  // 정기 납부일(3/6/9/12/14일차)이면 납부 수량 4단계 선택(phase='quota')으로 진입
  if (typeof quotaRequired === 'number') {
    next.pendingQuota = {
      day: next.day,
      required: quotaRequired,
      beforeResources: preQuotaSummary.beforeResources,
      preQuotaSummary,
    };
    next.phase = PHASES.QUOTA;
    return next;
  }

  // 평일 -> 일일 정산 마무리 (보호망 손상, 대재앙 추첨, 종료 판정)
  finalizeDailySettlement(next, events, disasters, { preQuotaSummary, quota: null });
  return next;
}

/**
 * 정기 납부일 수량 선택 처리 (overpay | standard | underpay | skip).
 * phase === 'quota' 에서 단 1회만 실행된다 (멱등성 보장).
 */
export function submitQuota(state, tierId, events, disasters = []) {
  if (state.phase !== PHASES.QUOTA || !state.pendingQuota) {
    return state;
  }
  const tier = QUOTA_TIERS[tierId];
  if (!tier) {
    return state;
  }

  const required = state.pendingQuota.required;
  const amount = tier.multiplier === 0 ? 0 : Math.ceil(required * tier.multiplier);
  if (state.resources.material < amount) {
    return state;
  }

  const next = cloneState(state);
  const preQuotaSummary = next.pendingQuota.preQuotaSummary;
  const quota = applyQuotaChoiceOnState(next, required, tierId);
  if (!quota) {
    return state;
  }
  next.pendingQuota = null;

  finalizeDailySettlement(next, events, disasters, { preQuotaSummary, quota });
  return next;
}

/**
 * 단위 테스트/직접 정산 호출 호환용 엔트리포인트 (phase === 'result'일 때 일일 정산 실행).
 * options: { disasters = [], quotaTier = 'auto' }
 */
export function runSettlement(state, events, options = {}) {
  if (state.phase !== PHASES.RESULT) {
    return state;
  }
  const disasters = Array.isArray(options.disasters) ? options.disasters : [];
  const requestedTier = options.quotaTier || 'auto';

  const next = cloneState(state);
  const preQuotaSummary = applyPreQuotaDailyStep(next);
  const quotaRequired = QUOTA_TABLE[next.day];

  let quota = null;
  if (typeof quotaRequired === 'number') {
    let resolvedTier = requestedTier;
    if (resolvedTier === 'auto') {
      resolvedTier = next.resources.material >= quotaRequired ? 'standard' : 'skip';
    }
    quota = applyQuotaChoiceOnState(next, quotaRequired, resolvedTier);
    if (!quota) {
      quota = applyQuotaChoiceOnState(next, quotaRequired, 'skip');
    }
  }

  finalizeDailySettlement(next, events, disasters, { preQuotaSummary, quota });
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
