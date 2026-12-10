import { readFileSync } from 'node:fs';

import { ENDING_IDS, MAX_DAYS, PHASES, QUOTA_TABLE, SHIFTS_PER_DAY } from '../src/core/constants.js';
import {
  applyChoice,
  computeOutcomeSuccessChance,
  getChoiceAvailability,
  getQuotaOptions,
  proceedFromSettlement,
  startGame,
  submitQuota,
} from '../src/core/engine.js';
import { createInitialState } from '../src/core/state.js';

const events = JSON.parse(
  readFileSync(new URL('../src/data/events.json', import.meta.url), 'utf8'),
);
const disasters = JSON.parse(
  readFileSync(new URL('../src/data/disasters.json', import.meta.url), 'utf8'),
);
const eventMap = new Map(events.map((e) => [e.id, e]));

function netDelta(choice, key, state = null) {
  const cost = choice.costs?.[key] || 0;
  const eff = choice.effects?.[key] || 0;
  let expected = eff - cost;
  if (choice.outcomeCheck && state) {
    const p = computeOutcomeSuccessChance(state, choice.outcomeCheck);
    const sVal = choice.outcomeCheck.successEffects?.[key] || 0;
    const fVal = choice.outcomeCheck.failEffects?.[key] || 0;
    expected += p * sVal + (1 - p) * fVal;
  }
  return expected;
}

function chooseProOrg(state, ev, availableChoices) {
  if (ev.id === 'E024') {
    const a = availableChoices.find((c) => c.id === 'A');
    if (a) return a;
  }
  let best = availableChoices[0];
  let bestScore = -Infinity;
  for (const ch of availableChoices) {
    let score = 0;
    const r = state.resources;
    score -= netDelta(ch, 'scrutiny', state) * (r.scrutiny >= 35 ? 3.8 : 2.2);
    score += netDelta(ch, 'material', state) * (r.material < 36 ? 3.2 : 1.9);
    score += netDelta(ch, 'food', state) * (r.food < 30 ? 3.8 : 1.3);
    score += netDelta(ch, 'workforce', state) * (r.workforce < 42 ? 4.0 : 1.4);
    score += netDelta(ch, 'trust', state) * (r.trust < 34 ? 4.5 : 0.6);
    if (ch.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) score += 30;
    if (ch.setFlags?.refusedOrder) score -= 28;
    if (ch.finalStance === 'comply') score += 50;
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
}

function chooseProOrgQuota(state, opts) {
  const byId = Object.fromEntries(opts.map((o) => [o.id, o]));
  const r = state.resources;
  // 유지비 여유를 남기고 감시도를 낮춰야 하거나 자재가 넉넉할 때 초과 납부
  if (
    byId.overpay?.available &&
    r.material >= byId.overpay.amount + 12 &&
    (r.scrutiny >= 35 || r.material >= byId.overpay.amount + 18)
  ) {
    return 'overpay';
  }
  if (byId.standard?.available) return 'standard';
  if (byId.underpay?.available) return 'underpay';
  return 'skip';
}

function chooseProResident(state, ev, availableChoices) {
  if (ev.id === 'E020') {
    const a = availableChoices.find((c) => c.id === 'A');
    if (a) return a;
  }
  if (ev.id === 'E017') {
    const a = availableChoices.find((c) => c.id === 'A');
    if (a) return a;
  }
  if (ev.id === 'E023') {
    const a = availableChoices.find((c) => c.id === 'A');
    if (a) return a;
  }
  if (ev.id === 'E024') {
    const c = availableChoices.find((ch) => ch.id === 'C');
    if (c) return c;
    const b = availableChoices.find((ch) => ch.id === 'B');
    if (b) return b;
  }

  let best = availableChoices[0];
  let bestScore = -Infinity;
  for (const ch of availableChoices) {
    let score = 0;
    const r = state.resources;
    score += netDelta(ch, 'trust', state) * (r.trust < 65 ? 3.2 : 1.4);
    score += netDelta(ch, 'workforce', state) * (r.workforce < 45 ? 3.2 : 1.3);
    score += netDelta(ch, 'food', state) * (r.food < 28 ? 3.2 : 1.1);
    const upcomingQuota = QUOTA_TABLE[state.day] || QUOTA_TABLE[state.day + 1] || 0;
    const needMat = r.material < Math.max(28, upcomingQuota + 10);
    score += netDelta(ch, 'material', state) * (needMat ? 2.8 : 1.1);
    score -= netDelta(ch, 'scrutiny', state) * (r.scrutiny >= 68 ? 4.8 : r.scrutiny >= 52 ? 2.4 : 0.7);
    if (ch.setFlags?.archiveFound) score += 50;
    if (ch.setFlags?.unionSupport) score += 45;
    if (ch.setFlags?.independenceReady) score += 80;
    if (ch.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) score += 30;
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
}

function chooseProResidentQuota(state, opts) {
  const byId = Object.fromEntries(opts.map((o) => [o.id, o]));
  const r = state.resources;
  // 14일차 자립 엔딩 조건(M>=10, T>=65, S<100, missed<3) 보호
  if (state.day === 14 && state.finalStance === 'independent' && state.flags.independenceReady) {
    if (byId.standard?.available && r.material - byId.standard.amount >= 10) return 'standard';
    if (byId.underpay?.available && r.material - byId.underpay.amount >= 10 && r.scrutiny + 8 < 100) {
      return 'underpay';
    }
    if (r.scrutiny + 22 < 100 && state.missedQuota + 1 < 3 && r.trust - 4 >= 65) return 'skip';
  }
  if (r.scrutiny >= 72 && byId.overpay?.available && r.material >= byId.overpay.amount + 12) {
    return 'overpay';
  }
  // 9~12일차에 자립 설비(자재 18) 준비를 위해 자재가 빠듯하면 축소 납부 활용
  if (state.day >= 9 && !state.flags.independenceReady && byId.underpay?.available && r.material < byId.standard.amount + 16 && r.scrutiny <= 72) {
    return 'underpay';
  }
  if (byId.standard?.available && r.material >= byId.standard.amount + 6) return 'standard';
  if (byId.underpay?.available) return 'underpay';
  return 'skip';
}

function chooseBalanced(state, ev, availableChoices) {
  if (ev.id === 'E024') {
    const b = availableChoices.find((c) => c.id === 'B');
    if (b) return b;
  }
  let best = availableChoices[0];
  let bestScore = -Infinity;
  for (const ch of availableChoices) {
    let score = 0;
    const r = state.resources;
    const foodW = r.food < 28 ? 3.5 : 1.2;
    const matW = r.material < 30 ? 3.0 : 1.3;
    const workW = r.workforce < 40 ? 3.5 : 1.3;
    const trustW = r.trust < 36 ? 3.5 : 1.3;
    const scrW = r.scrutiny >= 55 ? 3.8 : 1.7;

    score += netDelta(ch, 'food', state) * foodW;
    score += netDelta(ch, 'material', state) * matW;
    score += netDelta(ch, 'workforce', state) * workW;
    score += netDelta(ch, 'trust', state) * trustW;
    score -= netDelta(ch, 'scrutiny', state) * scrW;

    if (ch.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) score += 28;
    if (ch.setFlags?.protectionDamaged === true) score -= 24;

    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
}

function chooseBalancedQuota(state, opts) {
  const byId = Object.fromEntries(opts.map((o) => [o.id, o]));
  const r = state.resources;
  if (r.scrutiny >= 56 && byId.overpay?.available && r.material >= byId.overpay.amount + 8) {
    return 'overpay';
  }
  if (byId.standard?.available && r.material >= byId.standard.amount + 6) return 'standard';
  if (byId.underpay?.available && r.scrutiny <= 78) return 'underpay';
  if (byId.standard?.available) return 'standard';
  return 'skip';
}

function chooseCollapseProbe(state, _ev, availableChoices) {
  let best = availableChoices[0];
  let bestScore = -Infinity;
  for (const ch of availableChoices) {
    let score = 0;
    score -= netDelta(ch, 'workforce') * 4.5;
    score -= netDelta(ch, 'food') * 3.0;
    score += netDelta(ch, 'trust') * (state.resources.trust < 35 ? 3.8 : 0.6);
    score -= netDelta(ch, 'scrutiny') * (state.resources.scrutiny > 55 ? 3.5 : 0.4);
    if (ch.setFlags?.protectionDamaged === true) score += 45;
    if (ch.setFlags?.protectionDamaged === false) score -= 25;
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
}

function chooseUprisingProbe(state, _ev, availableChoices) {
  let best = availableChoices[0];
  let bestScore = -Infinity;
  for (const ch of availableChoices) {
    let score = 0;
    score -= netDelta(ch, 'trust') * 5.0;
    score += netDelta(ch, 'workforce') * (state.resources.workforce < 35 ? 3.2 : 0.5);
    score -= netDelta(ch, 'scrutiny') * (state.resources.scrutiny > 60 ? 3.2 : 0.5);
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
}

function chooseTakeoverProbe(state, _ev, availableChoices) {
  let best = availableChoices[0];
  let bestScore = -Infinity;
  for (const ch of availableChoices) {
    let score = 0;
    score += netDelta(ch, 'scrutiny') * 5.5;
    score -= netDelta(ch, 'material') * 2.5;
    score += netDelta(ch, 'trust') * (state.resources.trust < 30 ? 3.5 : 0.4);
    score += netDelta(ch, 'workforce') * (state.resources.workforce < 30 ? 3.5 : 0.3);
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
}

function chooseSafeQuota(state, opts) {
  const byId = Object.fromEntries(opts.map((o) => [o.id, o]));
  if (byId.standard?.available) return 'standard';
  if (byId.underpay?.available) return 'underpay';
  return 'skip';
}

function simulateRun(seed, policyFn, quotaFn) {
  let state = createInitialState(seed, { phase: PHASES.MENU });
  state = startGame(state, events);

  let guard = 0;
  const maxTurns = MAX_DAYS * SHIFTS_PER_DAY + 25;
  while (state.phase !== PHASES.ENDING) {
    guard += 1;
    if (guard > maxTurns) {
      throw new Error(`Infinite loop detected on seed=${seed}, day=${state.day}, shift=${state.shift}, phase=${state.phase}`);
    }

    if (state.phase === PHASES.SETTLEMENT) {
      state = proceedFromSettlement(state);
      continue;
    }

    if (state.phase === PHASES.QUOTA) {
      const opts = getQuotaOptions(state);
      const chosenTier = quotaFn(state, opts);
      state = submitQuota(state, chosenTier, events, disasters);
      continue;
    }

    const ev = eventMap.get(state.currentEventId);
    if (!ev) {
      throw new Error(`Missing event "${state.currentEventId}" on seed=${seed}, day=${state.day}, shift=${state.shift}`);
    }

    const availableChoices = ev.choices.filter((c) => getChoiceAvailability(state, c).available);
    if (availableChoices.length === 0) {
      throw new Error(`Softlock: 0 available choices on ${ev.id} (seed=${seed}, day=${state.day})`);
    }

    const chosen = policyFn(state, ev, availableChoices);
    state = applyChoice(state, chosen.id, events, disasters);
  }

  return state;
}

const MAIN_POLICIES = [
  { id: 'pro-org', label: '친조직 (Pro-Org)', fn: chooseProOrg, quotaFn: chooseProOrgQuota, seeds: 100 },
  { id: 'pro-resident', label: '친주민 (Pro-Resident)', fn: chooseProResident, quotaFn: chooseProResidentQuota, seeds: 100 },
  { id: 'balanced', label: '균형 (Balanced)', fn: chooseBalanced, quotaFn: chooseBalancedQuota, seeds: 100 },
];

const allEndingIds = Object.values(ENDING_IDS);
const mainCounts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
const reachabilityCounts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
const globalQuotaTiers = { overpay: 0, standard: 0, underpay: 0, skip: 0 };
const specialEventsSeenSet = new Set();
let totalDisastersGlobal = 0;
let runsWithDisasterGlobal = 0;
let crashes = 0;

console.log('================================================================');
console.log('BEEKEEPER : HIVE CONTROL v3.0 — 300판 난이도·신뢰·연쇄·납부·재앙 시뮬레이션');
console.log('================================================================');

for (const policy of MAIN_POLICIES) {
  const counts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
  const tierCounts = { overpay: 0, standard: 0, underpay: 0, skip: 0 };
  let totalDays = 0;
  let totalPaid = 0;
  let totalMissed = 0;
  let totalDisasters = 0;
  let totalSpecialSeen = 0;
  let e023Seen = 0;
  let indReadyCount = 0;

  for (let i = 1; i <= policy.seeds; i += 1) {
    const seed = 10000 + i * 37;
    try {
      const finalState = simulateRun(seed, policy.fn, policy.quotaFn);
      counts[finalState.endingId] += 1;
      mainCounts[finalState.endingId] += 1;
      reachabilityCounts[finalState.endingId] += 1;
      totalDays += finalState.lastSettlementLog?.day || finalState.day;
      totalPaid += finalState.paidCount;
      totalMissed += finalState.missedQuota;
      totalDisasters += finalState.disasterCount || 0;
      totalDisastersGlobal += finalState.disasterCount || 0;
      if ((finalState.disasterCount || 0) > 0) runsWithDisasterGlobal += 1;

      for (const h of finalState.history) {
        if (h.type === 'quota' && h.tier in tierCounts) {
          tierCounts[h.tier] += 1;
          globalQuotaTiers[h.tier] += 1;
        }
        if (h.type === 'choice' && h.special) {
          totalSpecialSeen += 1;
          specialEventsSeenSet.add(h.eventId);
        }
      }
      if (finalState.seenEvents.includes('E023')) e023Seen += 1;
      if (finalState.flags.independenceReady) indReadyCount += 1;
    } catch (err) {
      crashes += 1;
      console.error(`[CRASH] policy=${policy.id} seed=${seed}:`, err.message);
    }
  }

  const survivalTotal =
    counts.INDEPENDENT_HIVE + counts.MODEL_HIVE + counts.CONDITIONAL_SURVIVAL;
  console.log(`\n[정책] ${policy.label} (${policy.seeds}판) — 생존율 ${survivalTotal}%`);
  console.log(
    `  평균 생존일: ${(totalDays / policy.seeds).toFixed(2)}일 | 정규납부: ${(totalPaid / policy.seeds).toFixed(2)} | 거부: ${(totalMissed / policy.seeds).toFixed(2)} | 평균 대재앙: ${(totalDisasters / policy.seeds).toFixed(2)}회 | 평균 특수사건: ${(totalSpecialSeen / policy.seeds).toFixed(2)}건`,
  );
  console.log(
    `  납부 선택 분포: 많이냄 ${tierCounts.overpay} / 평균 ${tierCounts.standard} / 적게냄 ${tierCounts.underpay} / 미납 ${tierCounts.skip} | E023: ${e023Seen}% | 자립준비: ${indReadyCount}%`,
  );
  for (const id of allEndingIds) {
    if (counts[id] > 0) {
      console.log(`  - ${id}: ${counts[id]}회 (${counts[id]}%)`);
    }
  }
}

console.log('\n----------------------------------------------------------------');
console.log('[도달성 검증] 실패 3종 엔딩 합법 경로 확인 (각 100시드)');
console.log('----------------------------------------------------------------');

const failureProbes = [
  { label: '초보/단순 선택 (100시드)', fn: (_s, _e, avail) => avail[0], quotaFn: chooseSafeQuota },
  { label: 'COLLAPSE 탐색 (100시드)', fn: chooseCollapseProbe, quotaFn: chooseSafeQuota },
  { label: 'UPRISING 탐색 (100시드)', fn: chooseUprisingProbe, quotaFn: chooseSafeQuota },
  { label: 'TAKEOVER 탐색 (100시드)', fn: chooseTakeoverProbe, quotaFn: () => 'skip' },
];

for (const probe of failureProbes) {
  const counts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
  for (let i = 1; i <= 100; i += 1) {
    const seed = 90000 + i * 53;
    try {
      const finalState = simulateRun(seed, probe.fn, probe.quotaFn);
      counts[finalState.endingId] += 1;
      reachabilityCounts[finalState.endingId] += 1;
    } catch (err) {
      crashes += 1;
      console.error(`[CRASH] probe=${probe.label} seed=${seed}:`, err.message);
    }
  }
  const summary = allEndingIds
    .filter((id) => counts[id] > 0)
    .map((id) => `${id}:${counts[id]}`)
    .join(', ');
  console.log(`  - ${probe.label}: ${summary}`);
}

console.log('\n================================================================');
console.log('[v3.0 종합 검증]');
const unreachable = [];
for (const id of allEndingIds) {
  const ok = reachabilityCounts[id] > 0;
  console.log(
    `  ${ok ? '✔' : '✘'} ${id}: 300판 기본 ${mainCounts[id]}회 / 전체 검증 ${reachabilityCounts[id]}회`,
  );
  if (!ok) unreachable.push(id);
}
console.log(
  `  대재앙 발생: 총 ${totalDisastersGlobal}회 (300판 중 ${runsWithDisasterGlobal}판 경험, ${(runsWithDisasterGlobal / 3).toFixed(1)}%)`,
);
console.log(
  `  4단계 납부 분포(300판): 많이냄 ${globalQuotaTiers.overpay} / 평균 ${globalQuotaTiers.standard} / 적게냄 ${globalQuotaTiers.underpay} / 미납 ${globalQuotaTiers.skip}`,
);
console.log(
  `  발동된 고유 특수 사건: ${specialEventsSeenSet.size}종 (${[...specialEventsSeenSet].sort().join(', ')})`,
);
console.log(`  크래시 / 소프트락: ${crashes}건`);
console.log('================================================================');

if (crashes > 0 || unreachable.length > 0 || totalDisastersGlobal === 0 || specialEventsSeenSet.size === 0) {
  console.error('[SIMULATE FAILED]');
  process.exit(1);
}

console.log('[SIMULATE OK] 크래시 0건, 6개 엔딩 도달 + 대재앙 + 4단계 납부 + 특수 사건 검증 완료.');
