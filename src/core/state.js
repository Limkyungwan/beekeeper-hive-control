import {
  FIXED_EVENTS_BY_SLOT,
  INITIAL_FLAGS,
  INITIAL_RESOURCES,
  MAX_DAYS,
  PHASES,
  RESOURCE_KEYS,
  RESOURCE_MAX,
  RESOURCE_MIN,
  SAVE_SCHEMA_VERSION,
  SHIFTS_PER_DAY,
} from './constants.js';
import { normalizeSeed } from './prng.js';

export function clampResource(value) {
  const num = Math.trunc(Number(value) || 0);
  if (num < RESOURCE_MIN) return RESOURCE_MIN;
  if (num > RESOURCE_MAX) return RESOURCE_MAX;
  return num;
}

export function clampResources(resources) {
  const clamped = {};
  for (const key of RESOURCE_KEYS) {
    clamped[key] = clampResource(resources[key]);
  }
  return clamped;
}

export function createWeeklyAccumulator(startDay, startResources) {
  const weekNumber = startDay <= 7 ? 1 : 2;
  return {
    weekNumber,
    startDay,
    endDay: startDay,
    daysSettled: 0,
    startResources: { ...startResources },
    production: { food: 0, material: 0 },
    support: { activeDays: 0, suspendedDays: 0, food: 0, material: 0 },
    bonuses: { highTrustDays: 0, food: 0, workforce: 0, lowScrutinyDays: 0, material: 0 },
    consumption: { food: 0, materialUpkeep: 0, workforceFatigue: 0, auditScrutiny: 0 },
    starvationDays: 0,
    starvationWorkforceDelta: 0,
    starvationTrustDelta: 0,
    upkeepShortageDays: 0,
    upkeepWorkforceDelta: 0,
    upkeepTrustDelta: 0,
    protectionDamagedDays: 0,
    protectionWorkforceDelta: 0,
    protectionMaterialDelta: 0,
    quotas: [], // [{ day, required, tier, tierLabel, amountPaid, paid, missed, materialDelta, scrutinyDelta, trustDelta }]
    disasters: [], // [{ day, id, code, title, severity, summary, deltas }]
  };
}

function cloneWeeklyAccumulator(acc) {
  if (!acc) return null;
  return {
    ...acc,
    startResources: { ...acc.startResources },
    production: { ...acc.production },
    support: { ...acc.support },
    bonuses: {
      highTrustDays: 0,
      food: 0,
      workforce: 0,
      lowScrutinyDays: 0,
      material: 0,
      ...(acc.bonuses || {}),
    },
    consumption: {
      food: 0,
      materialUpkeep: 0,
      workforceFatigue: 0,
      auditScrutiny: 0,
      ...(acc.consumption || {}),
    },
    quotas: Array.isArray(acc.quotas) ? acc.quotas.map((q) => ({ ...q })) : [],
    disasters: Array.isArray(acc.disasters)
      ? acc.disasters.map((d) => ({ ...d, deltas: { ...(d.deltas || {}) } }))
      : [],
  };
}

function cloneSettlementLog(log) {
  if (!log) return null;
  return {
    ...log,
    beforeResources: { ...log.beforeResources },
    afterResources: { ...log.afterResources },
    production: { ...log.production },
    support: { ...log.support },
    bonuses: log.bonuses ? { ...log.bonuses } : null,
    consumption: { ...log.consumption },
    starvation: log.starvation ? { ...log.starvation } : null,
    upkeepShortage: log.upkeepShortage ? { ...log.upkeepShortage } : null,
    quota: log.quota ? { ...log.quota } : null,
    quotas: Array.isArray(log.quotas) ? log.quotas.map((q) => ({ ...q })) : [],
    disasters: Array.isArray(log.disasters)
      ? log.disasters.map((d) => ({ ...d, deltas: { ...(d.deltas || {}) } }))
      : [],
    protectionPenalty: log.protectionPenalty ? { ...log.protectionPenalty } : null,
  };
}

function clonePendingQuota(pq) {
  if (!pq) return null;
  return {
    ...pq,
    beforeResources: pq.beforeResources ? { ...pq.beforeResources } : null,
    preQuotaSummary: pq.preQuotaSummary
      ? {
          ...pq.preQuotaSummary,
          starvation: pq.preQuotaSummary.starvation ? { ...pq.preQuotaSummary.starvation } : null,
          upkeepShortage: pq.preQuotaSummary.upkeepShortage
            ? { ...pq.preQuotaSummary.upkeepShortage }
            : null,
        }
      : null,
  };
}

export function createInitialPlayStats() {
  return {
    residentScore: 0,
    orgScore: 0,
    foodGained: 0,
    materialGained: 0,
    workforceGained: 0,
    foodSpent: 0,
    materialSpent: 0,
    trustChecksTotal: 0,
    trustChecksPassed: 0,
    trustChecksFailed: 0,
    missionsTotal: 0,
    missionsSucceeded: 0,
    specialEventsSeen: 0,
    chainedEventsSeen: 0,
    choicesMade: 0,
  };
}

function clonePlayStats(stats) {
  return {
    ...createInitialPlayStats(),
    ...(stats || {}),
  };
}

export function cloneState(state) {
  return {
    ...state,
    resources: { ...state.resources },
    flags: { ...state.flags },
    playStats: clonePlayStats(state.playStats),
    seenEvents: [...state.seenEvents],
    eventLastSeenDay: { ...(state.eventLastSeenDay || {}) },
    todayEventIds: [...(state.todayEventIds || [])],
    seenDisasters: [...(state.seenDisasters || [])],
    queuedEvents: state.queuedEvents.map((q) => ({ ...q })),
    unlockedRecords: [...state.unlockedRecords],
    history: state.history.map((h) => ({
      ...h,
      ...(h.deltas ? { deltas: { ...h.deltas } } : {}),
      ...(h.afterResources ? { afterResources: { ...h.afterResources } } : {}),
      ...(h.setFlags ? { setFlags: { ...h.setFlags } } : {}),
      ...(h.outcome ? { outcome: { ...h.outcome } } : {}),
    })),
    weeklyAccumulator: cloneWeeklyAccumulator(state.weeklyAccumulator),
    pendingQuota: clonePendingQuota(state.pendingQuota),
    lastDisaster: state.lastDisaster
      ? {
          ...state.lastDisaster,
          deltas: { ...(state.lastDisaster.deltas || {}) },
          setFlags: { ...(state.lastDisaster.setFlags || {}) },
        }
      : null,
    lastChoiceSnapshot: state.lastChoiceSnapshot
      ? {
          ...state.lastChoiceSnapshot,
          beforeResources: { ...state.lastChoiceSnapshot.beforeResources },
          afterResources: { ...state.lastChoiceSnapshot.afterResources },
          deltas: { ...state.lastChoiceSnapshot.deltas },
          setFlags: { ...(state.lastChoiceSnapshot.setFlags || {}) },
          newlyUnlockedRecords: [...(state.lastChoiceSnapshot.newlyUnlockedRecords || [])],
          scheduledEvents: (state.lastChoiceSnapshot.scheduledEvents || []).map((s) => ({ ...s })),
          outcome: state.lastChoiceSnapshot.outcome ? { ...state.lastChoiceSnapshot.outcome } : null,
        }
      : null,
    lastDailySummary: state.lastDailySummary
      ? {
          ...state.lastDailySummary,
          quota: state.lastDailySummary.quota ? { ...state.lastDailySummary.quota } : null,
          disaster: state.lastDailySummary.disaster
            ? {
                ...state.lastDailySummary.disaster,
                deltas: { ...(state.lastDailySummary.disaster.deltas || {}) },
              }
            : null,
        }
      : null,
    lastSettlementLog: cloneSettlementLog(state.lastSettlementLog),
  };
}

export function createInitialState(seed = 20261208, options = {}) {
  const normalizedSeed = normalizeSeed(seed);
  const initialPhase = options.phase || PHASES.EVENT;
  const firstEventId = FIXED_EVENTS_BY_SLOT['1:1'];
  const startsInEvent = initialPhase === PHASES.EVENT;

  return {
    version: SAVE_SCHEMA_VERSION,
    seed: normalizedSeed,
    rngState: normalizedSeed,
    day: 1,
    shift: 1,
    phase: initialPhase,
    resources: { ...INITIAL_RESOURCES },
    flags: { ...INITIAL_FLAGS },
    playStats: createInitialPlayStats(),
    paidCount: 0,
    missedQuota: 0,
    overpaidCount: 0,
    underpaidCount: 0,
    disasterCount: 0,
    lastDisasterDay: null,
    seenDisasters: [],
    lastDisaster: null,
    todayHadSpecial: false,
    finalStance: null,
    currentEventId: startsInEvent ? firstEventId : null,
    seenEvents: startsInEvent ? [firstEventId] : [],
    eventLastSeenDay: startsInEvent ? { [firstEventId]: 1 } : {},
    todayEventIds: startsInEvent ? [firstEventId] : [],
    queuedEvents: [],
    unlockedRecords: [],
    endingId: null,
    hadCrisis: false,
    everDamaged: false,
    weeklyAccumulator: createWeeklyAccumulator(1, INITIAL_RESOURCES),
    pendingQuota: null,
    lastChoiceSnapshot: null,
    lastDailySummary: null,
    lastSettlementLog: null,
    history: [],
  };
}

export function isValidSaveState(candidate) {
  if (!candidate || typeof candidate !== 'object') return false;
  if (candidate.version !== SAVE_SCHEMA_VERSION) return false;
  if (!Number.isInteger(candidate.day) || candidate.day < 1 || candidate.day > MAX_DAYS) return false;
  if (!Number.isInteger(candidate.shift) || candidate.shift < 1 || candidate.shift > SHIFTS_PER_DAY) {
    return false;
  }
  if (!Object.values(PHASES).includes(candidate.phase)) return false;
  if (candidate.phase === PHASES.QUOTA && (!candidate.pendingQuota || typeof candidate.pendingQuota !== 'object')) {
    return false;
  }
  if (typeof candidate.seed !== 'number' || typeof candidate.rngState !== 'number') return false;
  if (!candidate.resources || typeof candidate.resources !== 'object') return false;
  for (const key of RESOURCE_KEYS) {
    if (typeof candidate.resources[key] !== 'number' || !Number.isFinite(candidate.resources[key])) {
      return false;
    }
  }
  if (!candidate.flags || typeof candidate.flags !== 'object') return false;
  if (!Array.isArray(candidate.seenEvents)) return false;
  if (!Array.isArray(candidate.queuedEvents)) return false;
  if (!Array.isArray(candidate.unlockedRecords)) return false;
  if (!Array.isArray(candidate.history)) return false;
  if (typeof candidate.paidCount !== 'number' || typeof candidate.missedQuota !== 'number') {
    return false;
  }
  return true;
}
