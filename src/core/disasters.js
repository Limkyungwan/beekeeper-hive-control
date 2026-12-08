import { DISASTER_CONFIG, PROTECTION_SUPPORT } from './constants.js';
import { evaluateConditions } from './conditions.js';
import { nextRandom, pickWeighted } from './prng.js';

/**
 * 현재 날짜·보호망 상태·감시도·누적 경과일을 기준으로 당일 대재앙 발생 확률(0~maxChance)을 계산한다.
 */
export function computeDisasterChance(state) {
  const day = state.day;
  if (day < DISASTER_CONFIG.minDay || day > DISASTER_CONFIG.maxDay) {
    return 0;
  }
  if ((state.disasterCount || 0) >= DISASTER_CONFIG.maxPerRun) {
    return 0;
  }
  if (
    typeof state.lastDisasterDay === 'number' &&
    day - state.lastDisasterDay < DISASTER_CONFIG.cooldownDays
  ) {
    return 0;
  }

  let chance = DISASTER_CONFIG.baseChance;
  if (state.flags?.protectionDamaged) {
    chance += DISASTER_CONFIG.damagedBonus;
  }
  if ((state.resources?.scrutiny ?? 0) >= PROTECTION_SUPPORT.scrutinyLimit) {
    chance += DISASTER_CONFIG.highScrutinyBonus;
  }

  const lastDay = typeof state.lastDisasterDay === 'number' ? state.lastDisasterDay : DISASTER_CONFIG.minDay - 1;
  if (day - lastDay >= DISASTER_CONFIG.pityStepDays) {
    chance += DISASTER_CONFIG.pityBonus;
  }

  return Math.min(DISASTER_CONFIG.maxChance, Math.max(0, chance));
}

/**
 * 결정론적 PRNG(Mulberry32)를 사용하여 하루 마감 시 확률적 대재앙 발생 여부를 추첨한다.
 */
export function rollDailyDisaster(state, disasters) {
  if (!Array.isArray(disasters) || disasters.length === 0) {
    return { disaster: null, rngState: state.rngState, chance: 0 };
  }

  const chance = computeDisasterChance(state);
  if (chance <= 0) {
    return { disaster: null, rngState: state.rngState, chance: 0 };
  }

  const seenSet = new Set(state.seenDisasters || []);
  const eligible = disasters.filter((d) => {
    if (!d || !d.id) return false;
    if (seenSet.has(d.id)) return false;
    if (typeof d.minDay === 'number' && state.day < d.minDay) return false;
    if (typeof d.maxDay === 'number' && state.day > d.maxDay) return false;
    return evaluateConditions(d.conditions, state);
  });

  if (eligible.length === 0) {
    return { disaster: null, rngState: state.rngState, chance };
  }

  const roll = nextRandom(state.rngState);
  if (roll.value >= chance) {
    return { disaster: null, rngState: roll.nextState, chance };
  }

  const picked = pickWeighted(
    eligible,
    (d) => (typeof d.weight === 'number' ? d.weight : 1),
    roll.nextState,
  );

  return {
    disaster: picked.item || null,
    rngState: picked.nextState,
    chance,
  };
}
