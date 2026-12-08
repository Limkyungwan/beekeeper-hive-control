import { readFileSync } from 'node:fs';

import { ENDING_IDS, MAX_DAYS, PHASES, QUOTA_TABLE, SHIFTS_PER_DAY } from '../src/core/constants.js';
import {
  applyChoice,
  getChoiceAvailability,
  proceedFromSettlement,
  startGame,
} from '../src/core/engine.js';
import { createInitialState } from '../src/core/state.js';

const events = JSON.parse(
  readFileSync(new URL('../src/data/events.json', import.meta.url), 'utf8'),
);
const eventMap = new Map(events.map((e) => [e.id, e]));

function netDelta(choice, key) {
  const cost = choice.costs?.[key] || 0;
  const eff = choice.effects?.[key] || 0;
  return eff - cost;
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
    score -= netDelta(ch, 'scrutiny') * 3.5;
    score += netDelta(ch, 'material') * 2.2;
    score += netDelta(ch, 'food') * (state.resources.food < 25 ? 2.5 : 1.0);
    score += netDelta(ch, 'workforce') * (state.resources.workforce < 35 ? 2.8 : 0.8);
    score += netDelta(ch, 'trust') * (state.resources.trust < 25 ? 3.2 : 0.2);
    if (ch.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) score += 25;
    if (ch.setFlags?.refusedOrder) score -= 30;
    if (ch.finalStance === 'comply') score += 50;
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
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
    score += netDelta(ch, 'trust') * 2.8;
    score += netDelta(ch, 'workforce') * (state.resources.workforce < 45 ? 2.6 : 1.1);
    score += netDelta(ch, 'food') * (state.resources.food < 25 ? 2.6 : 0.9);
    const upcomingQuota = QUOTA_TABLE[state.day] || QUOTA_TABLE[state.day + 1] || 0;
    const needMat = state.resources.material < Math.max(28, upcomingQuota + 10);
    score += netDelta(ch, 'material') * (needMat ? 2.4 : 0.8);
    score -= netDelta(ch, 'scrutiny') * (state.resources.scrutiny >= 72 ? 4.2 : 0.5);
    if (ch.setFlags?.archiveFound) score += 45;
    if (ch.setFlags?.unionSupport) score += 45;
    if (ch.setFlags?.independenceReady) score += 70;
    if (ch.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) score += 22;
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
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
    const foodW = r.food < 28 ? 3.2 : 1.1;
    const matW = r.material < 28 ? 2.8 : 1.2;
    const workW = r.workforce < 38 ? 3.2 : 1.1;
    const trustW = r.trust < 38 ? 3.2 : 1.3;
    const scrW = r.scrutiny >= 50 ? 3.2 : 1.5;

    score += netDelta(ch, 'food') * foodW;
    score += netDelta(ch, 'material') * matW;
    score += netDelta(ch, 'workforce') * workW;
    score += netDelta(ch, 'trust') * trustW;
    score -= netDelta(ch, 'scrutiny') * scrW;

    if (ch.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) score += 25;
    if (ch.setFlags?.protectionDamaged === true) score -= 22;

    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return best;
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
    score += netDelta(ch, 'workforce') * (state.resources.workforce < 35 ? 3.0 : 0.4);
    score -= netDelta(ch, 'scrutiny') * (state.resources.scrutiny > 60 ? 3.0 : 0.5);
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

function simulateRun(seed, policyFn) {
  let state = createInitialState(seed, { phase: PHASES.MENU });
  state = startGame(state, events);

  let guard = 0;
  const maxTurns = MAX_DAYS * SHIFTS_PER_DAY + 10;
  while (state.phase !== PHASES.ENDING) {
    guard += 1;
    if (guard > maxTurns) {
      throw new Error(`Infinite loop detected on seed=${seed}, day=${state.day}, shift=${state.shift}, phase=${state.phase}`);
    }

    if (state.phase === PHASES.SETTLEMENT) {
      state = proceedFromSettlement(state);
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
    state = applyChoice(state, chosen.id, events);
  }

  return state;
}

const MAIN_POLICIES = [
  { id: 'pro-org', label: '친조직 (Pro-Org)', fn: chooseProOrg, seeds: 100 },
  { id: 'pro-resident', label: '친주민 (Pro-Resident)', fn: chooseProResident, seeds: 100 },
  { id: 'balanced', label: '균형 (Balanced)', fn: chooseBalanced, seeds: 100 },
];

const allEndingIds = Object.values(ENDING_IDS);
const mainCounts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
const reachabilityCounts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
let crashes = 0;

console.log('================================================================');
console.log('BEEKEEPER : HIVE CONTROL — 14일×3교대 300판 밸런스 시뮬레이션');
console.log('================================================================');

for (const policy of MAIN_POLICIES) {
  const counts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
  let totalDays = 0;
  let totalPaid = 0;
  let totalMissed = 0;
  let totalUniqueEvents = 0;
  let e023Seen = 0;
  let indReadyCount = 0;

  for (let i = 1; i <= policy.seeds; i += 1) {
    const seed = 10000 + i * 37;
    try {
      const finalState = simulateRun(seed, policy.fn);
      counts[finalState.endingId] += 1;
      mainCounts[finalState.endingId] += 1;
      reachabilityCounts[finalState.endingId] += 1;
      totalDays += finalState.lastSettlementLog?.day || finalState.day;
      totalPaid += finalState.paidCount;
      totalMissed += finalState.missedQuota;
      totalUniqueEvents += finalState.seenEvents.length;
      if (finalState.seenEvents.includes('E023')) e023Seen += 1;
      if (finalState.flags.independenceReady) indReadyCount += 1;
    } catch (err) {
      crashes += 1;
      console.error(`[CRASH] policy=${policy.id} seed=${seed}:`, err.message);
    }
  }

  console.log(`\n[정책] ${policy.label} (${policy.seeds}판)`);
  console.log(
    `  평균 생존일: ${(totalDays / policy.seeds).toFixed(2)}일 | 평균 납부: ${(totalPaid / policy.seeds).toFixed(2)}회 | 평균 미납: ${(totalMissed / policy.seeds).toFixed(2)}회 | 평균 고유사건: ${(totalUniqueEvents / policy.seeds).toFixed(1)}종 | E023: ${e023Seen}% | 자립준비: ${indReadyCount}%`,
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
  { label: 'COLLAPSE 탐색 (100시드)', fn: chooseCollapseProbe },
  { label: 'UPRISING 탐색 (100시드)', fn: chooseUprisingProbe },
  { label: 'TAKEOVER 탐색 (100시드)', fn: chooseTakeoverProbe },
];

for (const probe of failureProbes) {
  const counts = Object.fromEntries(allEndingIds.map((id) => [id, 0]));
  for (let i = 1; i <= 100; i += 1) {
    const seed = 90000 + i * 53;
    try {
      const finalState = simulateRun(seed, probe.fn);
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
console.log('[6개 엔딩 도달 최종 검증]');
const unreachable = [];
for (const id of allEndingIds) {
  const ok = reachabilityCounts[id] > 0;
  console.log(
    `  ${ok ? '✔' : '✘'} ${id}: 300판 기본 ${mainCounts[id]}회 / 전체 검증 ${reachabilityCounts[id]}회`,
  );
  if (!ok) unreachable.push(id);
}
console.log(`  크래시 / 소프트락: ${crashes}건`);
console.log('================================================================');

if (crashes > 0 || unreachable.length > 0) {
  console.error('[SIMULATE FAILED]');
  process.exit(1);
}

console.log('[SIMULATE OK] 크래시 0건, 6개 엔딩 모두 합법적 도달 확인 완료.');
