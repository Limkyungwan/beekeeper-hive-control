import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { evaluateNewAchievements } from '../src/core/achievements.js';
import { ENDING_IDS, PHASES, QUOTA_TABLE } from '../src/core/constants.js';
import {
  applyChoice,
  getChoiceAvailability,
  proceedFromSettlement,
  runSettlement,
  startGame,
} from '../src/core/engine.js';
import { selectNextEvent } from '../src/core/events.js';
import { createInitialState } from '../src/core/state.js';

const events = JSON.parse(
  readFileSync(new URL('../src/data/events.json', import.meta.url), 'utf8'),
);
const achievements = JSON.parse(
  readFileSync(new URL('../src/data/achievements.json', import.meta.url), 'utf8'),
);

test('T01: 1일차 1교대 E019 A 선택 시 즉시 2교대 진입 및 1일차 정산 공식 검증', () => {
  let state = createInitialState(12345, { phase: PHASES.MENU });
  state = startGame(state, events);

  assert.equal(state.day, 1);
  assert.equal(state.shift, 1);
  assert.equal(state.currentEventId, 'E019');

  // 1교대 선택 -> 결과 화면 중단 없이 즉시 2교대(phase='event') 진입
  state = applyChoice(state, 'A', events);
  assert.equal(state.phase, PHASES.EVENT);
  assert.equal(state.day, 1);
  assert.equal(state.shift, 2);
  assert.deepEqual(state.resources, {
    food: 60,
    material: 50,
    workforce: 70,
    trust: 48,
    scrutiny: 15,
  });
  assert.ok(state.unlockedRecords.includes('L001'));

  // 직접 정산 검증 (F: 60 + 5 + 3 - 7 = 61, M: 50 + 7 + 2 = 59)
  const settleTest = { ...state, phase: PHASES.RESULT };
  const afterDay1 = runSettlement(settleTest, events);
  assert.equal(afterDay1.phase, PHASES.EVENT); // 주중(1일차)이므로 보고서 없이 바로 2일차 오전 진입
  assert.equal(afterDay1.day, 2);
  assert.equal(afterDay1.shift, 1);
  assert.deepEqual(afterDay1.resources, {
    food: 61,
    material: 59,
    workforce: 70,
    trust: 48,
    scrutiny: 15,
  });
});

test('T02: S=59 지원 O / S=60 지원 X / S>=100 TAKEOVER 실패 및 긴급 보고서', () => {
  // Case 1: S = 59 -> 보호 지원 O (F+3, M+2)
  let s59 = createInitialState(100, { phase: PHASES.RESULT });
  s59.day = 2;
  s59.resources = { food: 50, material: 50, workforce: 70, trust: 50, scrutiny: 59 };
  s59 = runSettlement(s59, events);
  assert.equal(s59.lastDailySummary.supportActive, true);
  // F: 50 + 5(prod) + 3(sup) - 7(cons) = 51, M: 50 + 7(prod) + 2(sup) = 59
  assert.equal(s59.resources.food, 51);
  assert.equal(s59.resources.material, 59);
  assert.equal(s59.endingId, null);

  // Case 2: S = 60 -> 보호 지원 X (F+0, M+0)
  let s60 = createInitialState(100, { phase: PHASES.RESULT });
  s60.day = 2;
  s60.resources = { food: 50, material: 50, workforce: 70, trust: 50, scrutiny: 60 };
  s60 = runSettlement(s60, events);
  assert.equal(s60.lastDailySummary.supportActive, false);
  // F: 50 + 5 - 7 = 48, M: 50 + 7 = 57
  assert.equal(s60.resources.food, 48);
  assert.equal(s60.resources.material, 57);
  assert.equal(s60.endingId, null);

  // Case 3: S >= 100 -> TAKEOVER 실패 및 긴급 감사 보고서(settlement) 진입
  let s100 = createInitialState(100, { phase: PHASES.RESULT });
  s100.day = 4;
  s100.resources = { food: 50, material: 50, workforce: 70, trust: 50, scrutiny: 100 };
  s100 = runSettlement(s100, events);
  assert.equal(s100.phase, PHASES.SETTLEMENT);
  assert.equal(s100.endingId, ENDING_IDS.TAKEOVER);
  s100 = proceedFromSettlement(s100);
  assert.equal(s100.phase, PHASES.ENDING);
});

test('T03: 납부 자재 일치 시 성공(paidCount+1), 1 부족 시 실패(M=0, missedQuota+1)', () => {
  const req3 = QUOTA_TABLE[3]; // 12
  // W=9(matProd=1), S=60(sup=0) -> 정산 전 M = req3 - 1이면 생산 후 정확히 req3
  let passState = createInitialState(200, { phase: PHASES.RESULT });
  passState.day = 3;
  passState.resources = { food: 50, material: req3 - 1, workforce: 9, trust: 50, scrutiny: 60 };
  passState = runSettlement(passState, events);
  assert.equal(passState.lastDailySummary.quota.paid, true);
  assert.equal(passState.resources.material, 0);
  assert.equal(passState.resources.scrutiny, 56);
  assert.equal(passState.paidCount, 1);
  assert.equal(passState.missedQuota, 0);

  // 1 부족 실패 케이스
  let failState = createInitialState(200, { phase: PHASES.RESULT });
  failState.day = 3;
  failState.resources = { food: 50, material: req3 - 2, workforce: 9, trust: 50, scrutiny: 60 };
  failState = runSettlement(failState, events);
  assert.equal(failState.lastDailySummary.quota.paid, false);
  assert.equal(failState.resources.material, 0);
  assert.equal(failState.resources.scrutiny, 80);
  assert.equal(failState.resources.trust, 46);
  assert.equal(failState.paidCount, 0);
  assert.equal(failState.missedQuota, 1);
});

test('T04: 식량 0 기아 페널티(W-10, T-8) 적용 후 실패 우선순위(COLLAPSE > UPRISING > TAKEOVER)', () => {
  let collapseState = createInitialState(300, { phase: PHASES.RESULT });
  collapseState.day = 5;
  collapseState.resources = { food: 0, material: 30, workforce: 10, trust: 8, scrutiny: 100 };
  collapseState = runSettlement(collapseState, events);
  assert.equal(collapseState.lastDailySummary.starvation, true);
  assert.equal(collapseState.resources.workforce, 0);
  assert.equal(collapseState.resources.trust, 0);
  assert.equal(collapseState.endingId, ENDING_IDS.COLLAPSE);

  let uprisingState = createInitialState(300, { phase: PHASES.RESULT });
  uprisingState.day = 5;
  uprisingState.resources = { food: 0, material: 30, workforce: 25, trust: 8, scrutiny: 100 };
  uprisingState = runSettlement(uprisingState, events);
  assert.equal(uprisingState.resources.workforce, 15);
  assert.equal(uprisingState.resources.trust, 0);
  assert.equal(uprisingState.endingId, ENDING_IDS.UPRISING);

  let takeoverState = createInitialState(300, { phase: PHASES.RESULT });
  takeoverState.day = 5;
  takeoverState.resources = { food: 0, material: 30, workforce: 25, trust: 20, scrutiny: 100 };
  takeoverState = runSettlement(takeoverState, events);
  assert.equal(takeoverState.resources.workforce, 15);
  assert.equal(takeoverState.resources.trust, 12);
  assert.equal(takeoverState.endingId, ENDING_IDS.TAKEOVER);
});

test('T05: 7일차 주간 보고서 진입 및 동일 단계 중복 액션 멱등성 검증', () => {
  let state = createInitialState(400, { phase: PHASES.MENU });
  const started1 = startGame(state, events);
  const started2 = startGame(started1, events);
  assert.deepEqual(started2, started1);

  // 7일차 3교대(E022) 선택 -> 주간 기밀 보고서(settlement) 진입
  const day7 = createInitialState(400, { phase: PHASES.EVENT });
  day7.day = 7;
  day7.shift = 3;
  day7.currentEventId = 'E022';
  const afterWeek1 = applyChoice(day7, 'B', events);
  assert.equal(afterWeek1.phase, PHASES.SETTLEMENT);
  assert.equal(afterWeek1.lastSettlementLog.weekNumber, 1);
  assert.equal(afterWeek1.day, 8);
  assert.equal(afterWeek1.shift, 1);

  // settlement 단계에서 중복 applyChoice / runSettlement 호출 무시
  assert.deepEqual(applyChoice(afterWeek1, 'A', events), afterWeek1);
  assert.deepEqual(runSettlement(afterWeek1, events), afterWeek1);

  const afterProceed1 = proceedFromSettlement(afterWeek1);
  const afterProceed2 = proceedFromSettlement(afterProceed1);
  assert.deepEqual(afterProceed2, afterProceed1);
  assert.equal(afterProceed1.phase, PHASES.EVENT);
});

test('T06: 고정 서사 슬롯(1:1, 7:3, 14:3)과 예약 사건 충돌 시 이월 처리 검증', () => {
  // 1:1 충돌: E002 예약 -> 1:1은 E019 고정, 1:2에서 E002 출현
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

  // 7:3 충돌: E005가 7일 예약 -> 7:3은 E022 고정, 8:1로 이월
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

  // 14:3 충돌: E024 고정 및 잔여 큐 폐기
  let s14 = createInitialState(500, { phase: PHASES.EVENT });
  s14.day = 14;
  s14.shift = 3;
  s14.flags.secretSignal = true;
  s14.queuedEvents = [{ eventId: 'E016', dueDay: 14 }];
  const pick14 = selectNextEvent(s14, events);
  assert.equal(pick14.eventId, 'E024');
  assert.deepEqual(pick14.queuedEvents, []);
});

test('T07: E023 조건 충족 시 10~13일 우선 등장 및 E024 C 해금 연계', () => {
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

  // 14일차 3교대 E024 C 선택 -> 즉시 정산 및 INDEPENDENT_HIVE 엔딩 판정
  const e024 = events.find((e) => e.id === 'E024');
  const choiceC = e024.choices.find((c) => c.id === 'C');

  state.day = 14;
  state.shift = 3;
  state.phase = PHASES.EVENT;
  state.currentEventId = 'E024';
  state.resources = { food: 30, material: 45, workforce: 55, trust: 60, scrutiny: 35 };

  const avail = getChoiceAvailability(state, choiceC);
  assert.equal(avail.available, true);

  state = applyChoice(state, 'C', events);
  assert.equal(state.finalStance, 'independent');
  assert.equal(state.phase, PHASES.SETTLEMENT);
  assert.equal(state.endingId, ENDING_IDS.INDEPENDENT_HIVE);
});

test('T08: src/core 순수성 검사 (브라우저 전역·Math.random 미사용)', () => {
  const coreDir = new URL('../src/core/', import.meta.url);
  const files = readdirSync(coreDir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 6);
  const forbidden = [/\bwindow\b/, /\bdocument\b/, /\blocalStorage\b/, /Math\.random\s*\(/];
  for (const file of files) {
    const content = readFileSync(new URL(file, coreDir), 'utf8');
    const stripped = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const pattern of forbidden) {
      assert.equal(pattern.test(stripped), false, `${file} must not match ${pattern}`);
    }
  }
});

test('T09: 보호망 손상(W-3), 할당량 3회 미납 TAKEOVER, 생존 엔딩 분기 및 2~3일 lowRisk 강제', () => {
  let s = createInitialState(700, { phase: PHASES.RESULT });
  s.day = 9;
  s.missedQuota = 2;
  s.flags.protectionDamaged = true;
  s.resources = { food: 40, material: 0, workforce: 30, trust: 40, scrutiny: 20 };
  s = runSettlement(s, events);
  assert.equal(s.lastSettlementLog.protectionPenalty.workforceDelta, -3);
  assert.equal(s.resources.workforce, 27);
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

test('T10: 3교대 관제 연대기 기록 및 업적 해금 평가 검증', () => {
  let s = startGame(createInitialState(888, { phase: PHASES.MENU }), events);
  // 1일차 3교대 완료 -> choice 3건 + settlement 1건 = 4건 기록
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
});
