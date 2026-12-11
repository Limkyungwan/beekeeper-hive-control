import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { evaluateNewAchievements } from '../src/core/achievements.js';
import { ENDING_IDS, PHASES, QUOTA_TABLE } from '../src/core/constants.js';
import { computeDisasterChance, rollDailyDisaster } from '../src/core/disasters.js';
import {
  applyChoice,
  computeOutcomeSuccessChance,
  getChoiceAvailability,
  getQuotaOptions,
  proceedFromSettlement,
  runSettlement,
  startGame,
  submitQuota,
} from '../src/core/engine.js';
import { selectNextEvent } from '../src/core/events.js';
import { getPendingVisualQueue, resolveCityVisual } from '../src/core/cityVisuals.js';
import { analyzePlayStyle } from '../src/core/playstyle.js';
import { createInitialState } from '../src/core/state.js';

const events = JSON.parse(
  readFileSync(new URL('../src/data/events.json', import.meta.url), 'utf8'),
);
const disasters = JSON.parse(
  readFileSync(new URL('../src/data/disasters.json', import.meta.url), 'utf8'),
);
const achievements = JSON.parse(
  readFileSync(new URL('../src/data/achievements.json', import.meta.url), 'utf8'),
);
const cityVisuals = JSON.parse(
  readFileSync(new URL('../src/data/cityVisuals.json', import.meta.url), 'utf8'),
);

test('T01: 1일차 1교대 E019 A 선택 시 즉시 2교대 진입 및 v3.0 수입·지출 정산 공식 검증', () => {
  let state = createInitialState(12345, { phase: PHASES.MENU });
  state = startGame(state, events);

  assert.equal(state.day, 1);
  assert.equal(state.shift, 1);
  assert.equal(state.currentEventId, 'E019');

  // 초기 자원 46/38/58/44/28 -> E019 A (scrutiny -5, trust -2) => 46/38/58/42/23
  state = applyChoice(state, 'A', events);
  assert.equal(state.phase, PHASES.EVENT);
  assert.equal(state.day, 1);
  assert.equal(state.shift, 2);
  assert.deepEqual(state.resources, {
    food: 46,
    material: 38,
    workforce: 58,
    trust: 42,
    scrutiny: 23,
  });
  assert.ok(state.unlockedRecords.includes('L001'));

  // 직접 정산 검증 (W=58, S=23 -> foodProd=3(÷15), matProd=4(÷12), sup=+2/+2, foodCons=-9, matUpkeep=-4, fatigue=-2)
  // F: 46 + 3 + 2 - 9 = 42 | M: 38 + 4 + 2 - 4 = 40 | W: 58 - 2 = 56 | T: 42 | S: 23
  const settleTest = { ...state, phase: PHASES.RESULT };
  const afterDay1 = runSettlement(settleTest, events);
  assert.equal(afterDay1.phase, PHASES.EVENT);
  assert.equal(afterDay1.day, 2);
  assert.equal(afterDay1.shift, 1);
  assert.deepEqual(afterDay1.resources, {
    food: 42,
    material: 40,
    workforce: 56,
    trust: 42,
    scrutiny: 23,
  });
});

test('T02: S=59 지원 O / S=60 지원 X / 5일차+ 감시 압박(+3) / S>=100 TAKEOVER', () => {
  // Case 1: Day 2, S = 59 -> 보호 지원 O (F+2, M+2)
  let s59 = createInitialState(100, { phase: PHASES.RESULT });
  s59.day = 2;
  s59.resources = { food: 50, material: 50, workforce: 75, trust: 50, scrutiny: 59 };
  s59 = runSettlement(s59, events);
  assert.equal(s59.lastDailySummary.supportActive, true);
  // F: 50 + 5 + 2 - 9 = 48, M: 50 + 6(75/12) + 2 - 4 = 54, W: 75 - 2 = 73
  assert.equal(s59.resources.food, 48);
  assert.equal(s59.resources.material, 54);
  assert.equal(s59.resources.workforce, 73);
  assert.equal(s59.endingId, null);

  // Case 2: Day 5, S = 60 -> 보호 지원 X + 5일차 감시 압박(+3 -> S=63)
  let s60 = createInitialState(100, { phase: PHASES.RESULT });
  s60.day = 5;
  s60.resources = { food: 50, material: 50, workforce: 75, trust: 50, scrutiny: 60 };
  s60 = runSettlement(s60, events);
  assert.equal(s60.lastDailySummary.supportActive, false);
  // F: 50 + 5 - 9 = 46, M: 50 + 6 - 4 = 52, S: 60 + 3 = 63
  assert.equal(s60.resources.food, 46);
  assert.equal(s60.resources.material, 52);
  assert.equal(s60.resources.scrutiny, 63);
  assert.equal(s60.endingId, null);

  // Case 3: S >= 100 -> TAKEOVER 실패 및 긴급 보고서 진입
  let s100 = createInitialState(100, { phase: PHASES.RESULT });
  s100.day = 4;
  s100.resources = { food: 50, material: 50, workforce: 70, trust: 50, scrutiny: 100 };
  s100 = runSettlement(s100, events);
  assert.equal(s100.phase, PHASES.SETTLEMENT);
  assert.equal(s100.endingId, ENDING_IDS.TAKEOVER);
  s100 = proceedFromSettlement(s100);
  assert.equal(s100.phase, PHASES.ENDING);
});

test('T03: 납부 기준치 일치 시 standard 성공(paidCount+1), 부족 시 skip 처리(missedQuota+1, S+22)', () => {
  const req3 = QUOTA_TABLE[3]; // 15
  // W=48(matProd=4), S=60(sup=0), matUpkeep=-4 -> 자재 순변동 0!
  let passState = createInitialState(200, { phase: PHASES.RESULT });
  passState.day = 3;
  passState.resources = { food: 50, material: req3, workforce: 48, trust: 50, scrutiny: 60 };
  passState = runSettlement(passState, events);
  assert.equal(passState.lastDailySummary.quota.tier, 'standard');
  assert.equal(passState.lastDailySummary.quota.paid, true);
  assert.equal(passState.resources.material, 0);
  assert.equal(passState.resources.scrutiny, 56);
  assert.equal(passState.paidCount, 1);
  assert.equal(passState.missedQuota, 0);

  // 1 부족 -> auto에서 skip 처리 (자재 보존, S+22, T-5, missedQuota+1)
  let failState = createInitialState(200, { phase: PHASES.RESULT });
  failState.day = 3;
  failState.resources = { food: 50, material: req3 - 1, workforce: 48, trust: 50, scrutiny: 60 };
  failState = runSettlement(failState, events);
  assert.equal(failState.lastDailySummary.quota.tier, 'skip');
  assert.equal(failState.lastDailySummary.quota.missed, true);
  assert.equal(failState.resources.material, req3 - 1);
  assert.equal(failState.resources.scrutiny, 82);
  assert.equal(failState.resources.trust, 45);
  assert.equal(failState.paidCount, 0);
  assert.equal(failState.missedQuota, 1);
});

test('T04: 식량 0 기아 페널티(W-11, T-9) 적용 후 실패 우선순위(COLLAPSE > UPRISING > TAKEOVER)', () => {
  let collapseState = createInitialState(300, { phase: PHASES.RESULT });
  collapseState.day = 5;
  collapseState.resources = { food: 0, material: 30, workforce: 10, trust: 9, scrutiny: 100 };
  collapseState = runSettlement(collapseState, events);
  assert.equal(collapseState.lastDailySummary.starvation, true);
  assert.equal(collapseState.resources.workforce, 0);
  assert.equal(collapseState.resources.trust, 0);
  assert.equal(collapseState.endingId, ENDING_IDS.COLLAPSE);

  let uprisingState = createInitialState(300, { phase: PHASES.RESULT });
  uprisingState.day = 5;
  uprisingState.resources = { food: 0, material: 30, workforce: 25, trust: 9, scrutiny: 100 };
  uprisingState = runSettlement(uprisingState, events);
  assert.equal(uprisingState.resources.workforce, 12); // 25 - 2(fatigue) - 11(starvation)
  assert.equal(uprisingState.resources.trust, 0);
  assert.equal(uprisingState.endingId, ENDING_IDS.UPRISING);

  let takeoverState = createInitialState(300, { phase: PHASES.RESULT });
  takeoverState.day = 5;
  takeoverState.resources = { food: 0, material: 30, workforce: 25, trust: 20, scrutiny: 100 };
  takeoverState = runSettlement(takeoverState, events);
  assert.equal(takeoverState.resources.workforce, 12);
  assert.equal(takeoverState.resources.trust, 11);
  assert.equal(takeoverState.endingId, ENDING_IDS.TAKEOVER);
});

test('T05: 7일차 주간 보고서 진입 및 동일 단계 중복 액션 멱등성 검증', () => {
  let state = createInitialState(400, { phase: PHASES.MENU });
  const started1 = startGame(state, events);
  const started2 = startGame(started1, events);
  assert.deepEqual(started2, started1);

  const day7 = createInitialState(400, { phase: PHASES.EVENT });
  day7.day = 7;
  day7.shift = 3;
  day7.currentEventId = 'E022';
  const afterWeek1 = applyChoice(day7, 'B', events);
  assert.equal(afterWeek1.phase, PHASES.SETTLEMENT);
  assert.equal(afterWeek1.lastSettlementLog.weekNumber, 1);
  assert.equal(afterWeek1.day, 8);
  assert.equal(afterWeek1.shift, 1);

  assert.deepEqual(applyChoice(afterWeek1, 'A', events), afterWeek1);
  assert.deepEqual(runSettlement(afterWeek1, events), afterWeek1);

  const afterProceed1 = proceedFromSettlement(afterWeek1);
  const afterProceed2 = proceedFromSettlement(afterProceed1);
  assert.deepEqual(afterProceed2, afterProceed1);
  assert.equal(afterProceed1.phase, PHASES.EVENT);
});

test('T06: 고정 서사 슬롯(1:1, 7:3, 14:3)과 예약 사건 충돌 시 이월 처리 검증', () => {
  let s1 = createInitialState(500, { phase: PHASES.EVENT });
  s1.day = 1;
  s1.shift = 1;
  s1.seenEvents = [];
  s1.todayEventIds = [];
  s1.queuedEvents = [{ eventId: 'E002', dueDay: 1 }];
  const pick1 = selectNextEvent(s1, events);
  assert.equal(pick1.eventId, 'E019');
  assert.deepEqual(pick1.queuedEvents, [{ eventId: 'E002', dueDay: 1 }]);

  s1.shift = 2;
  s1.seenEvents = pick1.seenEvents;
  s1.queuedEvents = pick1.queuedEvents;
  s1.todayEventIds = pick1.todayEventIds;
  const pick2 = selectNextEvent(s1, events);
  assert.equal(pick2.eventId, 'E002');
  assert.deepEqual(pick2.queuedEvents, []);

  let s7 = createInitialState(500, { phase: PHASES.EVENT });
  s7.day = 7;
  s7.shift = 3;
  s7.flags.escapedRefugees = true;
  s7.seenEvents = ['E019', 'E004'];
  s7.todayEventIds = [];
  s7.queuedEvents = [{ eventId: 'E005', dueDay: 7 }];
  const pick7 = selectNextEvent(s7, events);
  assert.equal(pick7.eventId, 'E022');
  assert.deepEqual(pick7.queuedEvents, [{ eventId: 'E005', dueDay: 7 }]);

  s7.day = 8;
  s7.shift = 1;
  s7.seenEvents = pick7.seenEvents;
  s7.queuedEvents = pick7.queuedEvents;
  s7.todayEventIds = [];
  const pick8 = selectNextEvent(s7, events);
  assert.equal(pick8.eventId, 'E005');
  assert.deepEqual(pick8.queuedEvents, []);

  let s14 = createInitialState(500, { phase: PHASES.EVENT });
  s14.day = 14;
  s14.shift = 3;
  s14.flags.secretSignal = true;
  s14.queuedEvents = [{ eventId: 'E016', dueDay: 14 }];
  const pick14 = selectNextEvent(s14, events);
  assert.equal(pick14.eventId, 'E024');
  assert.deepEqual(pick14.queuedEvents, []);
});

test('T07: E023 조건 충족 시 10~13일 우선 등장 및 14일 E024 C -> 납부 선택 -> INDEPENDENT_HIVE', () => {
  let state = createInitialState(600, { phase: PHASES.EVENT });
  state.day = 10;
  state.shift = 1;
  state.resources = { food: 40, material: 40, workforce: 60, trust: 60, scrutiny: 30 };
  state.flags.archiveFound = true;
  state.seenEvents = ['E019', 'E020', 'E022'];
  state.todayEventIds = [];

  const pick10 = selectNextEvent(state, events);
  assert.equal(pick10.eventId, 'E023');

  state.currentEventId = pick10.eventId;
  state.seenEvents = pick10.seenEvents;
  state = applyChoice(state, 'A', events);
  assert.equal(state.flags.independenceReady, true);
  assert.equal(state.resources.material, 22);
  assert.equal(state.resources.trust, 70);

  // 14일차 3교대 E024 C 선택 -> 14일 정기 납부 단계(PHASES.QUOTA) 진입 -> underpay 선택 후 INDEPENDENT_HIVE
  const e024 = events.find((e) => e.id === 'E024');
  const choiceC = e024.choices.find((c) => c.id === 'C');

  state.day = 14;
  state.shift = 3;
  state.phase = PHASES.EVENT;
  state.currentEventId = 'E024';
  state.resources = { food: 35, material: 45, workforce: 55, trust: 65, scrutiny: 35 };

  const avail = getChoiceAvailability(state, choiceC);
  assert.equal(avail.available, true);

  state = applyChoice(state, 'C', events);
  assert.equal(state.finalStance, 'independent');
  assert.equal(state.phase, PHASES.QUOTA);

  state = submitQuota(state, 'underpay', events);
  assert.equal(state.phase, PHASES.SETTLEMENT);
  assert.equal(state.endingId, ENDING_IDS.INDEPENDENT_HIVE);
});

test('T08: src/core 순수성 검사 (브라우저 전역·Math.random 미사용)', () => {
  const coreDir = new URL('../src/core/', import.meta.url);
  const files = readdirSync(coreDir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 8);
  const forbidden = [/\bwindow\b/, /\bdocument\b/, /\blocalStorage\b/, /Math\.random\s*\(/];
  for (const file of files) {
    const content = readFileSync(new URL(file, coreDir), 'utf8');
    const stripped = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const pattern of forbidden) {
      assert.equal(pattern.test(stripped), false, `${file} must not match ${pattern}`);
    }
  }
});

test('T09: 보호망 손상(W-4, M-2), 할당량 3회 미납 TAKEOVER, 생존 엔딩 분기 및 2~3일 lowRisk 강제', () => {
  let s = createInitialState(700, { phase: PHASES.RESULT });
  s.day = 9;
  s.missedQuota = 2;
  s.flags.protectionDamaged = true;
  s.resources = { food: 40, material: 5, workforce: 30, trust: 40, scrutiny: 20 };
  s = runSettlement(s, events);
  assert.equal(s.lastSettlementLog.protectionPenalty.workforceDelta, -4);
  assert.equal(s.lastSettlementLog.protectionPenalty.materialDelta, -2);
  // W: 30 - 2(fatigue) - 4(protectionDamaged) = 24
  assert.equal(s.resources.workforce, 24);
  assert.equal(s.missedQuota, 3);
  assert.equal(s.endingId, ENDING_IDS.TAKEOVER);

  let model = createInitialState(701, { phase: PHASES.RESULT });
  model.day = 14;
  model.paidCount = 3;
  model.finalStance = 'comply';
  model.resources = { food: 40, material: 40, workforce: 60, trust: 40, scrutiny: 35 };
  model = runSettlement(model, events);
  assert.equal(model.paidCount, 4);
  assert.equal(model.endingId, ENDING_IDS.MODEL_HIVE);

  let cond = createInitialState(702, { phase: PHASES.RESULT });
  cond.day = 14;
  cond.paidCount = 3;
  cond.finalStance = 'negotiate';
  cond.resources = { food: 40, material: 40, workforce: 60, trust: 50, scrutiny: 40 };
  cond = runSettlement(cond, events);
  assert.equal(cond.endingId, ENDING_IDS.CONDITIONAL_SURVIVAL);

  let d2 = createInitialState(703, { phase: PHASES.EVENT });
  d2.day = 2;
  d2.shift = 1;
  d2.todayEventIds = [];
  d2.flags.escapedRefugees = true;
  d2.queuedEvents = [{ eventId: 'E005', dueDay: 2 }];
  const pickD2 = selectNextEvent(d2, events);
  const pickedEvent = events.find((e) => e.id === pickD2.eventId);
  assert.equal(pickedEvent.lowRisk, true);
});

test('T10: 3교대 관제 연대기 기록 및 업적 해금 평가 검증 (신규 업적 포함)', () => {
  let s = startGame(createInitialState(888, { phase: PHASES.MENU }), events);
  for (let i = 0; i < 3; i += 1) {
    const ev = events.find((e) => e.id === s.currentEventId);
    const ch = ev.choices.find((c) => getChoiceAvailability(s, c).available);
    s = applyChoice(s, ch.id, events);
  }
  assert.equal(s.day, 2);
  assert.equal(s.shift, 1);
  assert.equal(s.history.length, 4);
  assert.equal(s.history[3].type, 'settlement');

  const mockEnd = createInitialState(888, { phase: PHASES.ENDING });
  mockEnd.day = 14;
  mockEnd.endingId = ENDING_IDS.INDEPENDENT_HIVE;
  mockEnd.paidCount = 5;
  mockEnd.missedQuota = 0;
  mockEnd.overpaidCount = 2;
  mockEnd.disasterCount = 1;
  mockEnd.everDamaged = false;
  mockEnd.hadCrisis = true;
  mockEnd.resources = { food: 40, material: 30, workforce: 60, trust: 92, scrutiny: 40 };

  const earned = evaluateNewAchievements(
    mockEnd,
    { unlockedAchievements: [], unlockedEndings: [], unlockedRecords: [] },
    achievements,
  );
  assert.ok(earned.includes('ACH_FIRST_SURVIVE'));
  assert.ok(earned.includes('ACH_PERFECT_QUOTA'));
  assert.ok(earned.includes('ACH_TRUST_90'));
  assert.ok(earned.includes('ACH_INDEPENDENT'));
  assert.ok(earned.includes('ACH_ZERO_DAMAGE_CLEAR'));
  assert.ok(earned.includes('ACH_IRON_NERVE'));
  assert.ok(earned.includes('ACH_OVERPAY_PATRON'));
  assert.ok(earned.includes('ACH_DISASTER_SURVIVOR'));
});

test('T11: 매 납부일 자재 제출 4단계 선택(많이 냄/평균치/적게 냄/내지 않음) 및 멱등성 검증', () => {
  const base = createInitialState(1100, { phase: PHASES.EVENT });
  base.day = 3;
  base.shift = 3;
  base.currentEventId = 'E001';
  base.resources = { food: 50, material: 40, workforce: 60, trust: 50, scrutiny: 30 };

  // 3일차 야간 선택 -> PHASES.QUOTA 진입
  const quotaState = applyChoice(base, 'C', events);
  assert.equal(quotaState.phase, PHASES.QUOTA);
  assert.equal(quotaState.pendingQuota.required, QUOTA_TABLE[3]); // 15

  const opts = getQuotaOptions(quotaState);
  assert.deepEqual(
    opts.map((o) => [o.id, o.amount, o.available]),
    [
      ['overpay', 23, true],
      ['standard', 15, true],
      ['underpay', 8, true],
      ['skip', 0, true],
    ],
  );

  // 1) 많이 냄 (overpay): 자재 -23, 감시도 -12, paidCount +1, overpaidFavor=true
  const afterOver = submitQuota(quotaState, 'overpay', events);
  assert.equal(afterOver.phase, PHASES.EVENT);
  assert.equal(afterOver.day, 4);
  assert.equal(afterOver.resources.material, quotaState.resources.material - 23);
  assert.equal(afterOver.resources.scrutiny, quotaState.resources.scrutiny - 12);
  assert.equal(afterOver.paidCount, 1);
  assert.equal(afterOver.overpaidCount, 1);
  assert.equal(afterOver.flags.overpaidFavor, true);
  // 멱등성: 이미 완료된 상태에 submitQuota 재호출 무시
  assert.deepEqual(submitQuota(afterOver, 'overpay', events), afterOver);

  // 2) 적게 냄 (underpay): 자재 -8, 감시도 +9, paidCount 변화 X, missedQuota 변화 X, underpaidSuspicion=true
  const afterUnder = submitQuota(quotaState, 'underpay', events);
  assert.equal(afterUnder.resources.material, quotaState.resources.material - 8);
  assert.equal(afterUnder.resources.scrutiny, quotaState.resources.scrutiny + 9);
  assert.equal(afterUnder.paidCount, 0);
  assert.equal(afterUnder.missedQuota, 0);
  assert.equal(afterUnder.underpaidCount, 1);
  assert.equal(afterUnder.flags.underpaidSuspicion, true);

  // 3) 내지 않음 (skip): 자재 0 소모, 감시도 +22, 신뢰 -5, missedQuota +1
  const afterSkip = submitQuota(quotaState, 'skip', events);
  assert.equal(afterSkip.resources.material, quotaState.resources.material);
  assert.equal(afterSkip.resources.scrutiny, quotaState.resources.scrutiny + 22);
  assert.equal(afterSkip.resources.trust, quotaState.resources.trust - 5);
  assert.equal(afterSkip.missedQuota, 1);
});

test('T12: 확률적 대재앙 시스템 — 결정론성, 위험도 상승, 쿨다운, 피해 적용 검증', () => {
  const s = createInitialState(777, { phase: PHASES.EVENT });
  s.day = 3;
  assert.equal(computeDisasterChance(s), 0); // 1~3일차 대재앙 없음

  s.day = 4;
  const baseChance = computeDisasterChance(s);
  assert.ok(baseChance > 0);
  s.flags.protectionDamaged = true;
  assert.ok(computeDisasterChance(s) > baseChance);

  // 결정론적 시드 재현성: 같은 상태 -> 같은 재앙 추첨 결과
  let hitSeed = null;
  for (let seed = 1; seed <= 200; seed += 1) {
    const probe = createInitialState(seed, { phase: PHASES.RESULT });
    probe.day = 8;
    probe.flags.protectionDamaged = true;
    const r1 = rollDailyDisaster(probe, disasters);
    const r2 = rollDailyDisaster(probe, disasters);
    assert.deepEqual(r1, r2);
    if (r1.disaster) {
      hitSeed = seed;
      break;
    }
  }
  assert.ok(hitSeed !== null, '200시드 내 최소 1회 대재앙 발생 확인');

  // 실제 정산 중 대재앙 적용 및 쿨다운 확인
  const run = createInitialState(hitSeed, { phase: PHASES.RESULT });
  run.day = 8;
  run.flags.protectionDamaged = true;
  run.resources = { food: 60, material: 60, workforce: 70, trust: 60, scrutiny: 40 };
  const after = runSettlement(run, events, { disasters });
  assert.equal(after.disasterCount, 1);
  assert.equal(after.lastDisasterDay, 8);
  assert.equal(after.flags.disasterSurvived, true);
  assert.ok(after.history.some((h) => h.type === 'disaster'));
  // 9일차(쿨다운 3일 미경과)에는 대재앙 확률 0
  assert.equal(computeDisasterChance(after), 0);
});

test('T13: 경로·보유 자원·감시도 기반 특수 사건(E041~E052) 우선 출현 및 하루 1건 제한 검증', () => {
  // 1) 감시도 75+ -> E051 우선 출현
  const highScrutiny = createInitialState(901, { phase: PHASES.EVENT });
  highScrutiny.day = 6;
  highScrutiny.shift = 1;
  highScrutiny.todayEventIds = [];
  highScrutiny.resources = { food: 40, material: 30, workforce: 55, trust: 50, scrutiny: 78 };
  const pick1 = selectNextEvent(highScrutiny, events);
  assert.equal(pick1.eventId, 'E051');
  assert.equal(pick1.todayHadSpecial, true);

  // 같은 날 2교대에는 todayHadSpecial=true이므로 특수 사건 연속 출현 방지
  highScrutiny.shift = 2;
  highScrutiny.seenEvents = pick1.seenEvents;
  highScrutiny.todayEventIds = pick1.todayEventIds;
  highScrutiny.todayHadSpecial = pick1.todayHadSpecial;
  const pick2 = selectNextEvent(highScrutiny, events);
  const ev2 = events.find((e) => e.id === pick2.eventId);
  assert.notEqual(ev2.special, true);

  // 2) 초과 납부 경로(overpaidFavor) -> E042 출현
  const overPath = createInitialState(902, { phase: PHASES.EVENT });
  overPath.day = 5;
  overPath.shift = 1;
  overPath.todayEventIds = [];
  overPath.flags.overpaidFavor = true;
  overPath.resources = { food: 40, material: 30, workforce: 55, trust: 50, scrutiny: 25 };
  const pickOver = selectNextEvent(overPath, events);
  assert.equal(pickOver.eventId, 'E042');

  // 3) 보유 식량 부족(food <= 20) -> E048 출현
  const lowFood = createInitialState(903, { phase: PHASES.EVENT });
  lowFood.day = 5;
  lowFood.shift = 1;
  lowFood.todayEventIds = [];
  lowFood.resources = { food: 15, material: 30, workforce: 55, trust: 50, scrutiny: 30 };
  const pickFood = selectNextEvent(lowFood, events);
  assert.equal(pickFood.eventId, 'E048');
});

test('T14: 주민 신뢰도 기반 확률 분기(outcomeCheck) 계산, 결정론성 및 성공·실패 분기 검증', () => {
  const e055 = events.find((e) => e.id === 'E055');
  const checkSpec = e055.choices[0].outcomeCheck;

  const lowTrustState = createInitialState(1401, { phase: PHASES.EVENT });
  lowTrustState.resources.trust = 20;
  const highTrustState = createInitialState(1401, { phase: PHASES.EVENT });
  highTrustState.resources.trust = 85;

  const pLow = computeOutcomeSuccessChance(lowTrustState, checkSpec);
  const pHigh = computeOutcomeSuccessChance(highTrustState, checkSpec);
  assert.ok(pHigh > pLow, '주민 신뢰가 높을수록 성공 확률이 높아야 한다');
  assert.ok(pLow >= checkSpec.minChance && pHigh <= checkSpec.maxChance);

  // 결정론성: 동일 시드·상태에서 applyChoice 2회 결과가 완전히 동일
  const base = createInitialState(1402, { phase: PHASES.EVENT });
  base.day = 6;
  base.shift = 1;
  base.currentEventId = 'E055';
  base.flags.strikeActive = true;
  base.resources = { food: 40, material: 30, workforce: 55, trust: 50, scrutiny: 30 };
  const r1 = applyChoice(base, 'A', events);
  const r2 = applyChoice(base, 'A', events);
  assert.deepEqual(r1, r2);
  assert.equal(r1.lastChoiceSnapshot.outcome.checked, true);
  assert.equal(r1.lastChoiceSnapshot.outcome.trustAtCheck, 50);
  assert.equal(typeof r1.lastChoiceSnapshot.outcome.headline, 'string');
  assert.ok(r1.lastChoiceSnapshot.outcome.headline.length > 0);
  assert.equal(r1.playStats.trustChecksTotal, 1);

  // 여러 시드 중 성공과 실패가 모두 실제로 분기되는지 검증
  let sawSuccess = false;
  let sawFail = false;
  for (let seed = 1; seed <= 80; seed += 1) {
    const probe = createInitialState(seed, { phase: PHASES.EVENT });
    probe.day = 6;
    probe.shift = 1;
    probe.currentEventId = 'E055';
    probe.flags.strikeActive = true;
    probe.resources = { food: 40, material: 30, workforce: 55, trust: 50, scrutiny: 30 };
    const out = applyChoice(probe, 'A', events);
    if (out.lastChoiceSnapshot.outcome.succeeded) {
      sawSuccess = true;
      assert.equal(out.flags.strikeActive, false);
      assert.equal(out.playStats.trustChecksPassed, 1);
    } else {
      sawFail = true;
      assert.equal(out.playStats.trustChecksFailed, 1);
    }
    if (sawSuccess && sawFail) break;
  }
  assert.ok(sawSuccess && sawFail, '시드 변화에 따라 성공·실패 분기가 모두 발생해야 한다');
});

test('T15: 신뢰 반응 특수 사건(시위 E053 · 파업 E054 · 정비단 E056) 및 선택 연쇄 예약 검증', () => {
  // 1) 저신뢰(trust <= 32) -> E053 거주구 시위 우선 출현
  const lowTrust = createInitialState(1501, { phase: PHASES.EVENT });
  lowTrust.day = 5;
  lowTrust.shift = 1;
  lowTrust.todayEventIds = [];
  lowTrust.resources = { food: 45, material: 35, workforce: 55, trust: 28, scrutiny: 30 };
  const pickLow = selectNextEvent(lowTrust, events);
  assert.equal(pickLow.eventId, 'E053');

  // 2) 고신뢰(trust >= 70) -> E056 주민 자발 정비단 출현 -> A 선택 시 civicBrigade=true & E057 예약
  const highTrust = createInitialState(1502, { phase: PHASES.EVENT });
  highTrust.day = 6;
  highTrust.shift = 1;
  highTrust.todayEventIds = [];
  highTrust.resources = { food: 45, material: 35, workforce: 55, trust: 74, scrutiny: 30 };
  const pickHigh = selectNextEvent(highTrust, events);
  assert.equal(pickHigh.eventId, 'E056');

  highTrust.currentEventId = 'E056';
  highTrust.seenEvents = pickHigh.seenEvents;
  const afterBrigade = applyChoice(highTrust, 'A', events);
  assert.equal(afterBrigade.flags.civicBrigade, true);
  assert.ok(afterBrigade.queuedEvents.some((q) => q.eventId === 'E057' && q.dueDay === 8));

  // 3) 선택 연쇄: E004 B(피난민 거절) -> refugeeRejected=true & E058 후속 사건 예약
  const refRun = createInitialState(1503, { phase: PHASES.EVENT });
  refRun.day = 4;
  refRun.shift = 1;
  refRun.currentEventId = 'E004';
  const afterRef = applyChoice(refRun, 'B', events);
  assert.equal(afterRef.flags.refugeeRejected, true);
  assert.ok(afterRef.queuedEvents.some((q) => q.eventId === 'E058'));
});

test('T16: 엔딩 플레이 스타일 분석기(analyzePlayStyle) 성향별 요약 및 지표 검증', () => {
  // 친중앙 충성 성향
  const orgState = createInitialState(1601, { phase: PHASES.ENDING });
  orgState.endingId = ENDING_IDS.MODEL_HIVE;
  orgState.finalStance = 'comply';
  orgState.paidCount = 5;
  orgState.overpaidCount = 3;
  orgState.resources = { food: 35, material: 45, workforce: 55, trust: 38, scrutiny: 18 };
  orgState.playStats.orgScore = 90;
  orgState.playStats.residentScore = 20;
  orgState.playStats.materialGained = 60;
  const orgStyle = analyzePlayStyle(orgState);
  assert.equal(orgStyle.code, 'STYLE-ORG');
  assert.ok(orgStyle.orgLeanPct > orgStyle.residentLeanPct);
  assert.equal(orgStyle.orgLeanPct + orgStyle.residentLeanPct, 100);
  assert.ok(orgStyle.summaryLines.length >= 2);

  // 친주민 방패 성향
  const resState = createInitialState(1602, { phase: PHASES.ENDING });
  resState.endingId = ENDING_IDS.INDEPENDENT_HIVE;
  resState.finalStance = 'independent';
  resState.flags.civicBrigade = true;
  resState.flags.unionSupport = true;
  resState.resources = { food: 48, material: 28, workforce: 60, trust: 82, scrutiny: 54 };
  resState.playStats.residentScore = 110;
  resState.playStats.orgScore = 15;
  resState.playStats.trustChecksTotal = 4;
  resState.playStats.trustChecksPassed = 4;
  const resStyle = analyzePlayStyle(resState);
  assert.equal(resStyle.code, 'STYLE-RES');
  assert.ok(resStyle.residentLeanPct > resStyle.orgLeanPct);
  assert.ok(resStyle.highlights.some((h) => h.text.includes('신뢰 작전 4/4')));
  assert.equal(
    resStyle.resourceShares.food + resStyle.resourceShares.material + resStyle.resourceShares.workforce,
    100,
  );
});

test('T17: 상황별 도시 CCTV 이미지 분기(resolveCityVisual) 및 완료 항목 우선순위 제외 검증', () => {
  // 1) 평시 정상 가동
  const normal = createInitialState(1701, { phase: PHASES.EVENT });
  const vNormal = resolveCityVisual(normal, cityVisuals);
  assert.equal(vNormal.id, 'VIS_NORMAL');
  assert.equal(vNormal.src, './images/city-normal.jpg');

  // 2) 보호망 부분 파손 -> 중앙 드론(city-danger-alert)이 아닌 전용 VIS_DOME_BREACH 이미지 적용
  const breach = createInitialState(1702, { phase: PHASES.EVENT });
  breach.flags.protectionDamaged = true;
  const vBreach = resolveCityVisual(breach, cityVisuals);
  assert.equal(vBreach.id, 'VIS_DOME_BREACH');
  assert.equal(vBreach.src, './images/city-dome-breach.jpg');
  assert.equal(vBreach.isFallback, false);

  // 3) 보호망 완전 붕괴(COLLAPSE) -> 최우선 전용 VIS_DOME_COLLAPSE 이미지 적용
  const collapse = createInitialState(1703, { phase: PHASES.ENDING });
  collapse.endingId = ENDING_IDS.COLLAPSE;
  collapse.flags.protectionDamaged = true;
  const vCollapse = resolveCityVisual(collapse, cityVisuals);
  assert.equal(vCollapse.id, 'VIS_DOME_COLLAPSE');
  assert.equal(vCollapse.src, './images/city-dome-collapse.jpg');
  assert.equal(vCollapse.isFallback, false);

  // 4) 대재앙별 고유 비주얼 매핑 (방사선 폭풍 / 발전기 폭발 / 보안 봉쇄)
  const rad = createInitialState(1704, { phase: PHASES.EVENT });
  rad.flags.protectionDamaged = true;
  rad.lastDisaster = { id: 'DIS_RAD_STORM', title: '고농도 방사선 폭풍' };
  const vRad = resolveCityVisual(rad, cityVisuals);
  assert.equal(vRad.id, 'VIS_RAD_STORM');
  assert.equal(vRad.src, './images/city-rad-storm.jpg');
  assert.equal(vRad.isFallback, false);

  const surge = createInitialState(1705, { phase: PHASES.EVENT });
  surge.lastDisaster = { id: 'DIS_REACTOR_SURGE', title: '주 발전기 역류 폭발' };
  const vSurge = resolveCityVisual(surge, cityVisuals);
  assert.equal(vSurge.id, 'VIS_REACTOR_SURGE');
  assert.equal(vSurge.src, './images/city-reactor-surge.jpg');
  assert.equal(vSurge.isFallback, false);

  const audit = createInitialState(1706, { phase: PHASES.EVENT });
  audit.lastDisaster = { id: 'DIS_AUDIT_SWEEP', title: '중앙 불시 보안 봉쇄' };
  const vAudit = resolveCityVisual(audit, cityVisuals);
  assert.equal(vAudit.id, 'VIS_AUDIT_SWEEP');
  assert.equal(vAudit.src, './images/city-danger-alert.jpg');

  // 5) Batch 2 & 3 신규 5종 전용 이미지 매핑 검증 (곰팡이 / 열병 / 기계군 / 파업 / 자립)
  const blight = createInitialState(1707, { phase: PHASES.EVENT });
  blight.lastDisaster = { id: 'DIS_STORAGE_BLIGHT', title: '비축고 곰팡이 대창궐' };
  const vBlight = resolveCityVisual(blight, cityVisuals);
  assert.equal(vBlight.id, 'VIS_STORAGE_BLIGHT');
  assert.equal(vBlight.src, './images/city-storage-blight.jpg');
  assert.equal(vBlight.isFallback, false);

  const epidemic = createInitialState(1708, { phase: PHASES.EVENT });
  epidemic.lastDisaster = { id: 'DIS_EPIDEMIC', title: '거주구 급성 열병 확산' };
  const vEpidemic = resolveCityVisual(epidemic, cityVisuals);
  assert.equal(vEpidemic.id, 'VIS_EPIDEMIC');
  assert.equal(vEpidemic.src, './images/city-epidemic.jpg');
  assert.equal(vEpidemic.isFallback, false);

  const raid = createInitialState(1709, { phase: PHASES.EVENT });
  raid.lastDisaster = { id: 'DIS_DRONE_RAID', title: '폭주 채굴 기계군 습격' };
  const vRaid = resolveCityVisual(raid, cityVisuals);
  assert.equal(vRaid.id, 'VIS_DRONE_RAID');
  assert.equal(vRaid.src, './images/city-drone-raid.jpg');
  assert.equal(vRaid.isFallback, false);

  const strike = createInitialState(1710, { phase: PHASES.EVENT });
  strike.flags.strikeActive = true;
  const vStrike = resolveCityVisual(strike, cityVisuals);
  assert.equal(vStrike.id, 'VIS_STRIKE_LOCKDOWN');
  assert.equal(vStrike.src, './images/city-strike-lockdown.jpg');
  assert.equal(vStrike.isFallback, false);

  const indep = createInitialState(1711, { phase: PHASES.EVENT });
  indep.flags.independenceReady = true;
  const vIndep = resolveCityVisual(indep, cityVisuals);
  assert.equal(vIndep.id, 'VIS_INDEPENDENT');
  assert.equal(vIndep.src, './images/city-independent.jpg');
  assert.equal(vIndep.isFallback, false);

  // 6) 전체 19종(고유 15이미지) 완료 -> 제작 대기 우선순위 큐에서 전원 제외(0건)
  const pending = getPendingVisualQueue(cityVisuals);
  assert.equal(pending.length, 0);
});
