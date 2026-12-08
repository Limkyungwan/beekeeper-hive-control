import {
  FIXED_EVENTS_BY_DAY,
  INITIAL_FLAGS,
  INITIAL_RESOURCES,
  PHASES,
  RESOURCE_KEYS,
  RESOURCE_MAX,
  RESOURCE_MIN,
  SAVE_SCHEMA_VERSION,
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

export function cloneState(state) {
  return {
    ...state,
    resources: { ...state.resources },
    flags: { ...state.flags },
    seenEvents: [...state.seenEvents],
    queuedEvents: state.queuedEvents.map((q) => ({ ...q })),
    unlockedRecords: [...state.unlockedRecords],
    history: state.history.map((h) => ({
      ...h,
      ...(h.deltas ? { deltas: { ...h.deltas } } : {}),
      ...(h.afterResources ? { afterResources: { ...h.afterResources } } : {}),
    })),
    lastChoiceSnapshot: state.lastChoiceSnapshot
      ? {
          ...state.lastChoiceSnapshot,
          beforeResources: { ...state.lastChoiceSnapshot.beforeResources },
          afterResources: { ...state.lastChoiceSnapshot.afterResources },
          deltas: { ...state.lastChoiceSnapshot.deltas },
          setFlags: { ...(state.lastChoiceSnapshot.setFlags || {}) },
          newlyUnlockedRecords: [...(state.lastChoiceSnapshot.newlyUnlockedRecords || [])],
          scheduledEvents: (state.lastChoiceSnapshot.scheduledEvents || []).map((s) => ({ ...s })),
        }
      : null,
    lastSettlementLog: state.lastSettlementLog
      ? {
          ...state.lastSettlementLog,
          beforeResources: { ...state.lastSettlementLog.beforeResources },
          afterResources: { ...state.lastSettlementLog.afterResources },
          production: { ...state.lastSettlementLog.production },
          support: { ...state.lastSettlementLog.support },
          consumption: { ...state.lastSettlementLog.consumption },
          starvation: state.lastSettlementLog.starvation
            ? { ...state.lastSettlementLog.starvation }
            : null,
          quota: state.lastSettlementLog.quota ? { ...state.lastSettlementLog.quota } : null,
          protectionPenalty: state.lastSettlementLog.protectionPenalty
            ? { ...state.lastSettlementLog.protectionPenalty }
            : null,
        }
      : null,
  };
}

export function createInitialState(seed = 20261208, options = {}) {
  const normalizedSeed = normalizeSeed(seed);
  const initialPhase = options.phase || PHASES.EVENT;
  const firstEventId = FIXED_EVENTS_BY_DAY[1];
  const startsInEvent = initialPhase === PHASES.EVENT;

  return {
    version: SAVE_SCHEMA_VERSION,
    seed: normalizedSeed,
    rngState: normalizedSeed,
    day: 1,
    phase: initialPhase,
    resources: { ...INITIAL_RESOURCES },
    flags: { ...INITIAL_FLAGS },
    paidCount: 0,
    missedQuota: 0,
    finalStance: null,
    currentEventId: startsInEvent ? firstEventId : null,
    seenEvents: startsInEvent ? [firstEventId] : [],
    queuedEvents: [],
    unlockedRecords: [],
    endingId: null,
    hadCrisis: false,
    everDamaged: false,
    lastChoiceSnapshot: null,
    lastSettlementLog: null,
    history: [],
  };
}

export function isValidSaveState(candidate) {
  if (!candidate || typeof candidate !== 'object') return false;
  if (candidate.version !== SAVE_SCHEMA_VERSION) return false;
  if (!Number.isInteger(candidate.day) || candidate.day < 1 || candidate.day > 14) return false;
  if (!Object.values(PHASES).includes(candidate.phase)) return false;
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
