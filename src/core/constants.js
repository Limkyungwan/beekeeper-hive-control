export const SAVE_SCHEMA_VERSION = 4;
export const MAX_DAYS = 14;
export const SHIFTS_PER_DAY = 3;

export const SHIFT_LABELS = Object.freeze({
  1: '오전',
  2: '오후',
  3: '야간',
});

export const WEEKLY_REPORT_DAYS = Object.freeze([7, 14]);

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

// v3.0 자재·인력·신뢰 밸런스 조정 초기 자원
export const INITIAL_RESOURCES = Object.freeze({
  food: 46,
  material: 38,
  workforce: 58,
  trust: 44,
  scrutiny: 28,
});

export const FLAG_KEYS = Object.freeze([
  'protectionDamaged',
  'archiveFound',
  'independenceReady',
  'unionSupport',
  'escapedRefugees',
  'refugeeRejected',
  'secretSignal',
  'refusedOrder',
  'overpaidFavor',
  'underpaidSuspicion',
  'blackMarketDeal',
  'smugglerDebt',
  'disasterSurvived',
  'strikeActive',
  'civicBrigade',
  'conduitPatched',
  'propagandaInstalled',
  'clinicExpanded',
]);

export const FLAG_LABELS = Object.freeze({
  protectionDamaged: '보호망 손상',
  archiveFound: '전임자 일지 확보',
  independenceReady: '자립 설비 준비',
  unionSupport: '주민 연대 확보',
  escapedRefugees: '피난민 수용',
  refugeeRejected: '피난민 거절',
  secretSignal: '외부 신호 보관',
  refusedOrder: '중앙 명령 거부',
  overpaidFavor: '초과 납부 우수 실적',
  underpaidSuspicion: '회계 감찰 대상',
  blackMarketDeal: '비공식 거래 전력',
  smugglerDebt: '밀수 조직 연계',
  disasterSurvived: '대재앙 피해 잔존',
  strikeActive: '현장 파업·동요',
  civicBrigade: '주민 자발 정비단',
  conduitPatched: '배관 응급 처치',
  propagandaInstalled: '중앙 선전 방송',
  clinicExpanded: '의무실 확충',
});

export const INITIAL_FLAGS = Object.freeze({
  protectionDamaged: false,
  archiveFound: false,
  independenceReady: false,
  unionSupport: false,
  escapedRefugees: false,
  refugeeRejected: false,
  secretSignal: false,
  refusedOrder: false,
  overpaidFavor: false,
  underpaidSuspicion: false,
  blackMarketDeal: false,
  smugglerDebt: false,
  disasterSurvived: false,
  strikeActive: false,
  civicBrigade: false,
  conduitPatched: false,
  propagandaInstalled: false,
  clinicExpanded: false,
});

export const STAT_LABELS = Object.freeze({
  paidCount: '정규 납부 횟수',
  missedQuota: '납부 거부(미납) 횟수',
  overpaidCount: '초과 납부 횟수',
  underpaidCount: '축소 납부 횟수',
  disasterCount: '대재앙 경험 횟수',
});

export const VALID_STAT_KEYS = Object.freeze(Object.keys(STAT_LABELS));

// 정기 자재 납부 기준 테이블 (v3.0 자재 압박 상향)
export const QUOTA_TABLE = Object.freeze({
  3: 15,
  6: 22,
  9: 26,
  12: 30,
  14: 26,
});

export const QUOTA_DAYS = Object.freeze([3, 6, 9, 12, 14]);

// 매 납부일 플레이어가 선택하는 4단계 자재 제출 옵션
export const QUOTA_TIER_ORDER = Object.freeze(['overpay', 'standard', 'underpay', 'skip']);

export const QUOTA_TIERS = Object.freeze({
  overpay: Object.freeze({
    id: 'overpay',
    label: '많이 냄',
    sublabel: '초과 납부 (150%)',
    description: '기준보다 자재를 50% 더 보내 중앙 감시도를 크게 낮춥니다.',
    multiplier: 1.5,
    scrutinyDelta: -12,
    trustDelta: 0,
    countsAsPaid: true,
    countsAsMissed: false,
  }),
  standard: Object.freeze({
    id: 'standard',
    label: '평균치',
    sublabel: '기준 납부 (100%)',
    description: '요구된 기준 자재를 정확히 납부해 정규 실적을 인정받습니다.',
    multiplier: 1.0,
    scrutinyDelta: -4,
    trustDelta: 0,
    countsAsPaid: true,
    countsAsMissed: false,
  }),
  underpay: Object.freeze({
    id: 'underpay',
    label: '적게 냄',
    sublabel: '축소 납부 (50%)',
    description: '자재 절반만 보내 비축을 아끼지만 감시도가 소폭 오르고 정규 실적은 인정되지 않습니다.',
    multiplier: 0.5,
    scrutinyDelta: 9,
    trustDelta: 0,
    countsAsPaid: false,
    countsAsMissed: false,
  }),
  skip: Object.freeze({
    id: 'skip',
    label: '내지 않음',
    sublabel: '납부 거부 (0%)',
    description: '자재를 전혀 보내지 않는 대신 감시도가 크게 치솟고 미납 경고가 1회 누적됩니다.',
    multiplier: 0,
    scrutinyDelta: 22,
    trustDelta: -5,
    countsAsPaid: false,
    countsAsMissed: true,
  }),
});

// 고정 서사 사건: (일차, 교대) 단위로 배치
export const FIXED_EVENTS_BY_SLOT = Object.freeze({
  '1:1': 'E019', // 1일차 오전: 임명 통지
  '7:3': 'E022', // 7일차 야간: 중간 감사 (1주차 주간 보고서 직전)
  '14:3': 'E024', // 14일차 야간: 최종 평가 (2주차 최종 보고서 직전)
});

export const LOW_RISK_ONLY_DAYS = Object.freeze([2, 3]);
export const FALLBACK_EVENT_ID = 'E001';

// 얻는 자원 (일일 수입 — v3.0 인력→자재 생산 너프: 자연 과잉 축적 차단)
export const PRODUCTION_DIVISORS = Object.freeze({
  food: 15,
  material: 12,
});

export const PROTECTION_SUPPORT = Object.freeze({
  scrutinyLimit: 60,
  food: 2,
  material: 2,
});

export const DAILY_BONUSES = Object.freeze({
  highTrustThreshold: 72,
  highTrustWorkforce: 2,
  highTrustFood: 2,
  lowScrutinyThreshold: 20,
  lowScrutinyMaterial: 3,
});

// 쓰는 자원 (일일 지출 · 유지비)
export const DAILY_FOOD_CONSUMPTION = -9;

export const DAILY_EXPENSES = Object.freeze({
  foodConsumption: DAILY_FOOD_CONSUMPTION,
  materialUpkeep: -4,
  workforceFatigue: -2,
  auditPressureStartDay: 5,
  auditScrutinyDrift: 3,
});

export const STARVATION_PENALTY = Object.freeze({
  workforce: -11,
  trust: -9,
});

export const UPKEEP_SHORTAGE_PENALTY = Object.freeze({
  workforce: -4,
  trust: -3,
});

export const QUOTA_EFFECTS = Object.freeze({
  successScrutinyDelta: -4,
  failScrutinyDelta: 22,
  failTrustDelta: -5,
  maxMissedBeforeTakeover: 3,
});

export const PROTECTION_DAMAGED_WORKFORCE_DELTA = -4;
export const PROTECTION_DAMAGED_MATERIAL_DELTA = -2;

// 확률적 대재앙 설정 (Mulberry32 결정론적 PRNG 사용)
export const DISASTER_CONFIG = Object.freeze({
  minDay: 4,
  maxDay: 13,
  baseChance: 0.20,
  damagedBonus: 0.14,
  highScrutinyBonus: 0.08,
  pityStepDays: 4,
  pityBonus: 0.10,
  maxChance: 0.42,
  cooldownDays: 3,
  maxPerRun: 3,
});

export const PHASES = Object.freeze({
  MENU: 'menu',
  EVENT: 'event',
  RESULT: 'result',
  QUOTA: 'quota',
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
