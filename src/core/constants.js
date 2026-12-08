export const SAVE_SCHEMA_VERSION = 1;
export const MAX_DAYS = 14;

export const RESOURCE_MIN = 0;
export const RESOURCE_MAX = 100;

export const RESOURCE_KEYS = Object.freeze([
  'food',
  'material',
  'workforce',
  'trust',
  'scrutiny',
]);

export const RESOURCE_META = Object.freeze({
  food: Object.freeze({ key: 'food', code: 'F', label: '식량', higherIsBetter: true }),
  material: Object.freeze({ key: 'material', code: 'M', label: '자재', higherIsBetter: true }),
  workforce: Object.freeze({ key: 'workforce', code: 'W', label: '인력', higherIsBetter: true }),
  trust: Object.freeze({ key: 'trust', code: 'T', label: '주민 신뢰', higherIsBetter: true }),
  scrutiny: Object.freeze({ key: 'scrutiny', code: 'S', label: '감시도', higherIsBetter: false }),
});

export const INITIAL_RESOURCES = Object.freeze({
  food: 60,
  material: 50,
  workforce: 70,
  trust: 50,
  scrutiny: 20,
});

export const FLAG_KEYS = Object.freeze([
  'protectionDamaged',
  'archiveFound',
  'independenceReady',
  'unionSupport',
  'escapedRefugees',
  'secretSignal',
  'refusedOrder',
]);

export const FLAG_LABELS = Object.freeze({
  protectionDamaged: '보호망 손상',
  archiveFound: '전임자 일지 확보',
  independenceReady: '자립 설비 준비',
  unionSupport: '주민 연대 확보',
  escapedRefugees: '피난민 수용',
  secretSignal: '외부 신호 보관',
  refusedOrder: '중앙 명령 거부',
});

export const INITIAL_FLAGS = Object.freeze({
  protectionDamaged: false,
  archiveFound: false,
  independenceReady: false,
  unionSupport: false,
  escapedRefugees: false,
  secretSignal: false,
  refusedOrder: false,
});

export const QUOTA_TABLE = Object.freeze({
  3: 8,
  6: 12,
  9: 16,
  12: 20,
  14: 16,
});

export const QUOTA_DAYS = Object.freeze([3, 6, 9, 12, 14]);

export const FIXED_EVENTS_BY_DAY = Object.freeze({
  1: 'E019',
  7: 'E022',
  14: 'E024',
});

export const LOW_RISK_ONLY_DAYS = Object.freeze([2, 3]);
export const FALLBACK_EVENT_ID = 'E001';

export const PRODUCTION_DIVISORS = Object.freeze({
  food: 14,
  material: 9,
});

export const PROTECTION_SUPPORT = Object.freeze({
  scrutinyLimit: 60,
  food: 3,
  material: 2,
});

export const DAILY_FOOD_CONSUMPTION = -6;

export const STARVATION_PENALTY = Object.freeze({
  workforce: -10,
  trust: -8,
});

export const QUOTA_EFFECTS = Object.freeze({
  successScrutinyDelta: -4,
  failScrutinyDelta: 20,
  failTrustDelta: -4,
  maxMissedBeforeTakeover: 3,
});

export const PROTECTION_DAMAGED_WORKFORCE_DELTA = -3;

export const PHASES = Object.freeze({
  MENU: 'menu',
  EVENT: 'event',
  RESULT: 'result',
  SETTLEMENT: 'settlement',
  ENDING: 'ending',
});

export const ENDING_IDS = Object.freeze({
  COLLAPSE: 'COLLAPSE',
  UPRISING: 'UPRISING',
  TAKEOVER: 'TAKEOVER',
  INDEPENDENT_HIVE: 'INDEPENDENT_HIVE',
  MODEL_HIVE: 'MODEL_HIVE',
  CONDITIONAL_SURVIVAL: 'CONDITIONAL_SURVIVAL',
});

export const VALID_STANCES = Object.freeze(['comply', 'negotiate', 'independent']);
export const VALID_CATEGORIES = Object.freeze(['order', 'resident', 'facility', 'external', 'info', 'narrative']);
export const VALID_OPERATORS = Object.freeze(['>=', '<=', '>', '<', '===']);
