import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { evaluateNewAchievements } from '../src/core/achievements.js';
import { ENDING_IDS, PHASES } from '../src/core/constants.js';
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

test('T01: 1일 E019 A 정산 결과 정확히 F62, M59, W70, T48, S15', () => {
  let state = createInitialState(12345, { phase: PHASES.MENU });
  state = startGame(state, events);

  assert.equal(state.day, 1);
  assert.equal(state.currentEventId, 'E019');

  state = applyChoice(state, 'A', events);
  assert.equal(state.phase, PHASES.RESULT);
  assert.deepEqual(state.resources, {
    food: 60,
    material: 50,
    workforce: 70,
    trust: 48,
    scrutiny: 15,
  });
  assert.ok(state.unlockedRecords.includes('L001'));

  state = runSettlement(state, events);
  assert.equal(state.phase, PHASES.SETTLEMENT);
  assert.equal(state.endingId, null);
  assert.deepEqual(state.resources, {
    food: 62,
    material: 59,
    workforce: 70,
    trust: 48,
    scrutiny: 15,
  });
  assert.equal(state.day, 2);
});

test('T02: S=59 지원 O / S=60 지원 X / S>=100 TAKEOVER 실패', () => {
  // Case 1: S = 59 -> 보호 지원 O (F+3, M+2)
  let s59 = createInitialState(100, { phase: PHASES.EVENT });
  s59.day = 2;
  s59.currentEventId = 'E001';
  s59.resources = { food: 50, material: 50, workforce: 70, trust: 50, scrutiny: 59 };
  s59.phase = PHASES.RESULT; // 직접 정산 진입 테스트
  s59 = runSettlement(s59, events);
  assert.equal(s59.lastSettlementLog.support.active, true);
  assert.deepEqual(s59.lastSettlementLog.support, { active: true, food: 3, material: 2 });
  // F: 50 + 5(prod) + 3(sup) - 6(cons) = 52, M: 50 + 7(prod) + 2(sup) = 59
  assert.equal(s59.resources.food, 52);
  assert.equal(s59.resources.material, 59);
  assert.equal(s59.endingId, null);

  // Case 2: S = 60 -> 보호 지원 X (F+0, M+0)
  let s60 = createInitialState(100, { phase: PHASES.EVENT });
  s60.day = 2;
  s60.currentEventId = 'E001';
  s60.resources = { food: 50, material: 50, workforce: 70, trust: 50, scrutiny: 60 };
  s60.phase = PHASES.RESULT;
  s60 = runSettlement(s60, events);
  assert.equal(s60.lastSettlementLog.support.active, false);
  assert.deepEqual(s60.lastSettlementLog.support, { active: false, food: 0, material: 0 });
  // F: 50 + 5 - 6 = 49, M: 50 + 7 = 57
  assert.equal(s60.resources.food, 49);
  assert.equal(s60.resources.material, 57);
  assert.equal(s60.endingId, null);

  // Case 3: S >= 100 -> TAKEOVER 실패
  let s100 = createInitialState(100, { phase: PHASES.EVENT });
  s100.day = 4;
  s100.currentEventId = 'E001';
  s100.resources = { food: 50, material: 50, workforce: 70, trust: 50, scrutiny: 100 };
  s100.phase = PHASES.RESULT;
  s100 = runSettlement(s100, events);
  assert.equal(s100.endingId, ENDING_IDS.TAKEOVER);
  s100 = proceedFromSettlement(s100);
  assert.equal(s100.phase, PHASES.ENDING);
});

test('T03: 납부 자재 일치 시 성공(paidCount+1), 1 부족 시 실패(M=0, missedQuota+1)', () => {
  // 3일차 할당량: M 8. W=0으로 생산 차단 불가(실패 방지) -> W=9(matProd=1), S=60(sup=0)
  // 성공 케이스: 정산 전 M=7 -> 생산 후 M=8 === 요구량 8 -> 성공!
  let passState = createInitialState(200, { phase: PHASES.RESULT });
  passState.day = 3;
  passState.resources = { food: 50, material: 7, workforce: 9, trust: 50, scrutiny: 60 };
  passState = runSettlement(passState, events);
  assert.equal(passState.lastSettlementLog.quota.paid, true);
  assert.equal(passState.resources.material, 0);
  assert.equal(passState.resources.scrutiny, 56);
  assert.equal(passState.paidCount, 1);
  assert.equal(passState.missedQuota, 0);

  // 1 부족 실패 케이스: 정산 전 M=6 -> 생산 후 M=7 < 요구량 8 -> 실패!
  let failState = createInitialState(200, { phase: PHASES.RESULT });
  failState.day = 3;
  failState.resources = { food: 50, material: 6, workforce: 9, trust: 50, scrutiny: 60 };
  failState = runSettlement(failState, events);
  assert.equal(failState.lastSettlementLog.quota.paid, false);
  assert.equal(failState.resources.material, 0);
  assert.equal(failState.resources.scrutiny, 80);
  assert.equal(failState.resources.trust, 46);
  assert.equal(failState.paidCount, 0);
  assert.equal(failState.missedQuota, 1);
});

test('T04: 식량 0 기아 페널티(W-10, T-8) 적용 후 실패 우선순위(COLLAPSE > UPRISING > TAKEOVER)', () => {
  // 1) W=10, T=8, S=100, F=0(생산+지원+소비 합산 후 0) -> 기아로 W=0, T=0, S=100 동시 도달 -> COLLAPSE 우선
  let collapseState = createInitialState(300, { phase: PHASES.RESULT });
  collapseState.day = 5;
  collapseState.resources = { food: 0, material: 30, workforce: 10, trust: 8, scrutiny: 100 };
  collapseState = runSettlement(collapseState, events);
  assert.deepEqual(collapseState.lastSettlementLog.starvation, { workforceDelta: -10, trustDelta: -8 });
  assert.equal(collapseState.resources.workforce, 0);
  assert.equal(collapseState.resources.trust, 0);
  assert.equal(collapseState.endingId, ENDING_IDS.COLLAPSE);

  // 2) W=25, T=8, S=100, F=0 -> 기아로 W=15(>0), T=0, S=100 -> UPRISING 우선
  let uprisingState = createInitialState(300, { phase: PHASES.RESULT });
  uprisingState.day = 5;
  uprisingState.resources = { food: 0, material: 30, workforce: 25, trust: 8, scrutiny: 100 };
  uprisingState = runSettlement(uprisingState, events);
  assert.equal(uprisingState.resources.workforce, 15);
  assert.equal(uprisingState.resources.trust, 0);
  assert.equal(uprisingState.endingId, ENDING_IDS.UPRISING);

  // 3) W=25, T=20, S=100, F=0 -> 기아로 W=15, T=12, S=100 -> TAKEOVER
  let takeoverState = createInitialState(300, { phase: PHASES.RESULT });
  takeoverState.day = 5;
  takeoverState.resources = { food: 0, material: 30, workforce: 25, trust: 20, scrutiny: 100 };
  takeoverState = runSettlement(takeoverState, events);
  assert.equal(takeoverState.resources.workforce, 15);
  assert.equal(takeoverState.resources.trust, 12);
  assert.equal(takeoverState.endingId, ENDING_IDS.TAKEOVER);
});

test('T05: 동일 단계 중복 액션 호출 시 멱등성 검증', () => {
  let state = createInitialState(400, { phase: PHASES.MENU });
  const started1 = startGame(state, events);
  const started2 = startGame(started1, events);
  assert.deepEqual(started2, started1);

  const afterChoice1 = applyChoice(started1, 'A', events);
  const afterChoice2 = applyChoice(afterChoice1, 'A', events);
  const afterChoiceB = applyChoice(afterChoice1, 'B', events);
  assert.deepEqual(afterChoice2, afterChoice1);
  assert.deepEqual(afterChoiceB, afterChoice1);

  const afterSettle1 = runSettlement(afterChoice1, events);
  const afterSettle2 = runSettlement(afterSettle1, events);
  assert.deepEqual(afterSettle2, afterSettle1);

  const afterProceed1 = proceedFromSettlement(afterSettle1);
  const afterProceed2 = proceedFromSettlement(afterProceed1);
  assert.deepEqual(afterProceed2, afterProceed1);
  assert.equal(afterProceed1.phase, PHASES.EVENT);
});

test('T06: 1/7/14일 고정 서사와 예약 사건 충돌 시 이월 처리 검증', () => {
  // Day 1 충돌: E002(lowRisk:true)가 1일 예약 -> 1일은 E019 고정, E002는 큐에 남아 2일 출현
  let s1 = createInitialState(500, { phase: PHASES.EVENT });
  s1.day = 1;
  s1.seenEvents = [];
  s1.queuedEvents = [{ eventId: 'E002', dueDay: 1 }];
  const pick1 = selectNextEvent(s1, events);
  assert.equal(pick1.eventId, 'E019');
  assert.deepEqual(pick1.queuedEvents, [{ eventId: 'E002', dueDay: 1 }]);

  s1.day = 2;
  s1.seenEvents = pick1.seenEvents;
  s1.queuedEvents = pick1.queuedEvents;
  const pick2 = selectNextEvent(s1, events);
  assert.equal(pick2.eventId, 'E002');
  assert.deepEqual(pick2.queuedEvents, []);

  // Day 7 충돌: E005가 7일 예약 -> 7일은 E022 고정, E005는 8일로 이월
  let s7 = createInitialState(500, { phase: PHASES.EVENT });
  s7.day = 7;
  s7.flags.escapedRefugees = true;
  s7.seenEvents = ['E019', 'E004'];
  s7.queuedEvents = [{ eventId: 'E005', dueDay: 7 }];
  const pick7 = selectNextEvent(s7, events);
  assert.equal(pick7.eventId, 'E022');
  assert.deepEqual(pick7.queuedEvents, [{ eventId: 'E005', dueDay: 7 }]);

  s7.day = 8;
  s7.seenEvents = pick7.seenEvents;
  s7.queuedEvents = pick7.queuedEvents;
  const pick8 = selectNextEvent(s7, events);
  assert.equal(pick8.eventId, 'E005');
  assert.deepEqual(pick8.queuedEvents, []);

  // Day 14 충돌: 예약 사건이 있어도 14일은 E024 고정, 이후 큐 폐기
  let s14 = createInitialState(500, { phase: PHASES.EVENT });
  s14.day = 14;
  s14.flags.secretSignal = true;
  s14.queuedEvents = [{ eventId: 'E016', dueDay: 14 }];
  const pick14 = selectNextEvent(s14, events);
  assert.equal(pick14.eventId, 'E024');
  assert.deepEqual(pick14.queuedEvents, []);
});

test('T07: E023 조건 충족 시 10~13일 우선 등장 및 E024 C 해금 연계', () => {
  let state = createInitialState(600, { phase: PHASES.EVENT });
  state.day = 10;
  state.resources = { food: 40, material: 40, workforce: 60, trust: 60, scrutiny: 30 };
  state.flags.archiveFound = true;
  state.seenEvents = ['E019', 'E020', 'E022'];

  const pick10 = selectNextEvent(state, events);
  assert.equal(pick10.eventId, 'E023');

  // E023 A 선택 -> independenceReady = true
  state.currentEventId = pick10.eventId;
  state.seenEvents = pick10.seenEvents;
  state = applyChoice(state, 'A', events);
  assert.equal(state.flags.independenceReady, true);
  assert.equal(state.resources.material, 22); // 40 - 18
  assert.equal(state.resources.trust, 70); // 60 + 10

  // 14일차 E024 진입 시 C 선택지 해금 및 독자 운용 엔딩 도달 검증
  const e024 = events.find((e) => e.id === 'E024');
  const choiceC = e024.choices.find((c) => c.id === 'C');

  state.day = 14;
  state.phase = PHASES.EVENT;
  state.currentEventId = 'E024';
  state.resources = { food: 30, material: 35, workforce: 55, trust: 60, scrutiny: 35 };

  const avail = getChoiceAvailability(state, choiceC);
  assert.equal(avail.available, true);

  state = applyChoice(state, 'C', events);
  assert.equal(state.finalStance, 'independent');

  state = runSettlement(state, events);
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
  // 보호망 손상 W-3 + 3회 미납 TAKEOVER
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

  // MODEL_HIVE
  let model = createInitialState(701, { phase: PHASES.RESULT });
  model.day = 14;
  model.paidCount = 3; // 14일 납부 성공 시 4회 달성
  model.finalStance = 'comply';
  model.resources = { food: 40, material: 30, workforce: 60, trust: 40, scrutiny: 35 };
  model = runSettlement(model, events);
  assert.equal(model.paidCount, 4);
  assert.equal(model.endingId, ENDING_IDS.MODEL_HIVE);

  // CONDITIONAL_SURVIVAL
  let cond = createInitialState(702, { phase: PHASES.RESULT });
  cond.day = 14;
  cond.paidCount = 3;
  cond.finalStance = 'negotiate';
  cond.resources = { food: 40, material: 30, workforce: 60, trust: 50, scrutiny: 40 };
  cond = runSettlement(cond, events);
  assert.equal(cond.endingId, ENDING_IDS.CONDITIONAL_SURVIVAL);

  // 2~3일차 lowRisk:true 전용 강제 (비-lowRisk 예약 사건 포함)
  let d2 = createInitialState(703, { phase: PHASES.EVENT });
  d2.day = 2;
  d2.flags.escapedRefugees = true;
  d2.queuedEvents = [{ eventId: 'E005', dueDay: 2 }];
  const pickD2 = selectNextEvent(d2, events);
  const pickedEvent = events.find((e) => e.id === pickD2.eventId);
  assert.equal(pickedEvent.lowRisk, true);
});

test('T10: 관제 연대기(choice+settlement) 기록 및 업적 해금 평가 검증', () => {
  let s = startGame(createInitialState(888, { phase: PHASES.MENU }), events);
  s = applyChoice(s, 'B', events);
  s = runSettlement(s, events);
  assert.equal(s.history.length, 2);
  assert.equal(s.history[0].type, 'choice');
  assert.equal(s.history[1].type, 'settlement');

  // 14일 위기 극복 생존(독자 운용 + 무피해 + 5납부 + 신뢰90) 시 업적 일괄 판정
  const mockEnd = createInitialState(888, { phase: PHASES.ENDING });
  mockEnd.day = 14;
  mockEnd.endingId = ENDING_IDS.INDEPENDENT_HIVE;
  mockEnd.paidCount = 5;
  mockEnd.missedQuota = 0;
  mockEnd.everDamaged = false;
  mockEnd.hadCrisis = true;
  mockEnd.resources = { food: 40, material: 30, workforce: 60, trust: 92, scrutiny: 40 };

  const earned = evaluateNewAchievements(mockEnd, { unlockedAchievements: [], unlockedEndings: [], unlockedRecords: [] }, achievements);
  assert.ok(earned.includes('ACH_FIRST_SURVIVE'));
  assert.ok(earned.includes('ACH_PERFECT_QUOTA'));
  assert.ok(earned.includes('ACH_TRUST_90'));
  assert.ok(earned.includes('ACH_INDEPENDENT'));
  assert.ok(earned.includes('ACH_ZERO_DAMAGE_CLEAR'));
  assert.ok(earned.includes('ACH_IRON_NERVE'));
});


