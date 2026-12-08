import { ENDING_IDS } from './constants.js';

const SURVIVAL_ENDINGS = [
  ENDING_IDS.INDEPENDENT_HIVE,
  ENDING_IDS.MODEL_HIVE,
  ENDING_IDS.CONDITIONAL_SURVIVAL,
];

const ALL_ENDINGS = Object.values(ENDING_IDS);

/**
 * 순수 업적 판정기: 현재 상태와 누적 메타 정보를 기준으로 새로 달성한 업적 ID 목록을 반환한다.
 */
export function evaluateNewAchievements(state, meta, achievements) {
  const already = new Set(meta?.unlockedAchievements || []);
  const unlockedEndings = new Set(meta?.unlockedEndings || []);
  if (state?.endingId) unlockedEndings.add(state.endingId);

  const unlockedRecords = new Set([
    ...(meta?.unlockedRecords || []),
    ...(state?.unlockedRecords || []),
  ]);

  const isSurvivalEnding = Boolean(state?.endingId && SURVIVAL_ENDINGS.includes(state.endingId));
  const newlyUnlocked = [];

  for (const ach of achievements) {
    if (already.has(ach.id)) continue;

    let earned = false;
    switch (ach.id) {
      case 'ACH_FIRST_SURVIVE':
        earned = isSurvivalEnding;
        break;
      case 'ACH_PERFECT_QUOTA':
        earned = Boolean(state && state.paidCount >= 5 && state.missedQuota === 0);
        break;
      case 'ACH_TRUST_90':
        earned = Boolean(state && state.resources?.trust >= 90);
        break;
      case 'ACH_INDEPENDENT':
        earned = state?.endingId === ENDING_IDS.INDEPENDENT_HIVE;
        break;
      case 'ACH_MODEL':
        earned = state?.endingId === ENDING_IDS.MODEL_HIVE;
        break;
      case 'ACH_ZERO_DAMAGE_CLEAR':
        earned = Boolean(isSurvivalEnding && !state.everDamaged && state.missedQuota === 0);
        break;
      case 'ACH_ALL_RECORDS':
        earned = unlockedRecords.size >= 8;
        break;
      case 'ACH_ALL_SURVIVAL':
        earned = SURVIVAL_ENDINGS.every((id) => unlockedEndings.has(id));
        break;
      case 'ACH_IRON_NERVE':
        earned = Boolean(isSurvivalEnding && state.hadCrisis);
        break;
      case 'ACH_ALL_ENDINGS':
        earned = ALL_ENDINGS.every((id) => unlockedEndings.has(id));
        break;
      case 'ACH_OVERPAY_PATRON':
        earned = Boolean(state && (state.overpaidCount || 0) >= 2);
        break;
      case 'ACH_DISASTER_SURVIVOR':
        earned = Boolean(isSurvivalEnding && (state.disasterCount || 0) >= 1);
        break;
      default:
        earned = false;
    }

    if (earned) {
      newlyUnlocked.push(ach.id);
    }
  }

  return newlyUnlocked;
}
