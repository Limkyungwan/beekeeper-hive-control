import {
  FALLBACK_EVENT_ID,
  FIXED_EVENTS_BY_SLOT,
  LOW_RISK_ONLY_DAYS,
  MAX_DAYS,
} from './constants.js';
import { evaluateConditions } from './conditions.js';
import { pickWeighted } from './prng.js';

export function buildEventMap(events) {
  const map = new Map();
  for (const ev of events) {
    map.set(ev.id, ev);
  }
  return map;
}

export function isLowRiskOnlyDay(day) {
  return LOW_RISK_ONLY_DAYS.includes(day);
}

export function isWithinDayRange(event, day) {
  if (typeof event.dayMin === 'number' && day < event.dayMin) {
    return false;
  }
  if (typeof event.dayMax === 'number' && day > event.dayMax) {
    return false;
  }
  return true;
}

function addSeen(seenEvents, eventId) {
  if (!eventId) return [...seenEvents];
  return seenEvents.includes(eventId) ? [...seenEvents] : [...seenEvents, eventId];
}

function isCooldownSatisfied(event, state) {
  const todayIds = state.todayEventIds || [];
  if (todayIds.includes(event.id)) {
    return false; // 같은 날 중복 출현 금지
  }
  const seen = state.seenEvents.includes(event.id);
  if (!seen) return true;
  if (!event.repeatable) return false;

  const cooldown = typeof event.cooldownDays === 'number' ? event.cooldownDays : 3;
  const lastDay = state.eventLastSeenDay?.[event.id];
  if (typeof lastDay !== 'number') return true;
  return state.day - lastDay >= cooldown;
}

function finalizeSelection(eventId, rngState, queuedEvents, state, eventMap) {
  const ev = eventMap.get(eventId);
  return {
    eventId,
    rngState,
    queuedEvents,
    seenEvents: addSeen(state.seenEvents, eventId),
    eventLastSeenDay: { ...(state.eventLastSeenDay || {}), [eventId]: state.day },
    todayEventIds: [...(state.todayEventIds || []), eventId],
    todayHadSpecial: Boolean(state.todayHadSpecial || ev?.special || ev?.mission),
  };
}

/**
 * 사건 결정 우선순위 (14일 × 3교대 + 조건부 특수 사건 대응):
 * 1. 고정 서사 슬롯: 1:1(E019), 7:3(E022), 14:3(E024) — 예약으로 덮어쓰지 않고 이월
 * 2. 예약된 후속 사건(queuedEvents): dueDay <= currentDay 중 등록 순 검사
 * 3. 우선 조건부 서사: 10~13일 E023 미등장 + 조건 충족 시
 * 4. 조건부 특수 사건(special: true): 선택한 경로·보유 자원·감시도 조건 충족 시 하루 최대 1건 우선 출현
 * 5. 일반/서사 후보 가중치 추첨 (미등장 사건 우선, 쿨다운 지난 반복 사건 포함, 같은 날 중복 금지)
 *    - 2~3일은 lowRisk: true 태그 사건만 허용
 * 6. 폴백 사건(E001)
 */
export function selectNextEvent(state, events) {
  const eventMap = buildEventMap(events);
  const currentDay = state.day;
  const currentShift = state.shift || 1;
  const slotKey = `${currentDay}:${currentShift}`;
  const lowRiskOnly = isLowRiskOnlyDay(currentDay);

  const prunedQueue = state.queuedEvents
    .filter((entry) => entry && entry.dueDay <= MAX_DAYS)
    .map((entry) => ({ ...entry }));

  // 1. 고정 서사 슬롯
  const fixedId = FIXED_EVENTS_BY_SLOT[slotKey];
  if (fixedId && eventMap.has(fixedId)) {
    return finalizeSelection(
      fixedId,
      state.rngState,
      currentDay >= MAX_DAYS && currentShift >= 3 ? [] : prunedQueue,
      state,
      eventMap,
    );
  }

  // 2. 예약된 후속 사건
  let selectedQueuedId = null;
  const remainingQueue = [];

  for (const entry of prunedQueue) {
    if (entry.dueDay > currentDay) {
      remainingQueue.push(entry);
      continue;
    }

    if (selectedQueuedId !== null) {
      remainingQueue.push(entry);
      continue;
    }

    const ev = eventMap.get(entry.eventId);
    if (!ev) continue;

    if (!ev.repeatable && state.seenEvents.includes(ev.id)) {
      continue;
    }
    if (typeof ev.dayMax === 'number' && currentDay > ev.dayMax) {
      continue;
    }
    if (!evaluateConditions(ev.conditions, state)) {
      continue;
    }
    if (lowRiskOnly && !ev.lowRisk) {
      remainingQueue.push(entry);
      continue;
    }
    if (typeof ev.dayMin === 'number' && currentDay < ev.dayMin) {
      remainingQueue.push(entry);
      continue;
    }

    selectedQueuedId = ev.id;
  }

  if (selectedQueuedId !== null) {
    return finalizeSelection(selectedQueuedId, state.rngState, remainingQueue, state, eventMap);
  }

  // 3. 우선 조건부 서사 (E023)
  const priorityCandidate = events.find((ev) => {
    if (!ev.priority || ev.fixedDay != null) return false;
    if (!ev.repeatable && state.seenEvents.includes(ev.id)) return false;
    if (!isWithinDayRange(ev, currentDay)) return false;
    if (lowRiskOnly && !ev.lowRisk) return false;
    return evaluateConditions(ev.conditions, state);
  });

  if (priorityCandidate) {
    return finalizeSelection(priorityCandidate.id, state.rngState, remainingQueue, state, eventMap);
  }

  const pendingQueuedIds = new Set(remainingQueue.map((q) => q.eventId));

  // 4. 경로 · 보유 자원 · 감시도 · 신뢰도 조건부 특수 사건 (하루 최대 1건)
  if (!state.todayHadSpecial && !lowRiskOnly) {
    const specialCandidates = events.filter((ev) => {
      if (!ev.special || ev.fixedDay != null || ev.priority) return false;
      if (!isCooldownSatisfied(ev, state)) return false;
      if (pendingQueuedIds.has(ev.id)) return false;
      if (!isWithinDayRange(ev, currentDay)) return false;
      return evaluateConditions(ev.conditions, state);
    });

    if (specialCandidates.length > 0) {
      const unseenSpecial = specialCandidates.filter((ev) => !state.seenEvents.includes(ev.id));
      const specialPool = unseenSpecial.length > 0 ? unseenSpecial : specialCandidates;
      const { item, nextState } = pickWeighted(
        specialPool,
        (ev) => (typeof ev.weight === 'number' ? ev.weight : 1),
        state.rngState,
      );
      if (item) {
        return finalizeSelection(item.id, nextState, remainingQueue, state, eventMap);
      }
    }
  }

  // 5. 일반/서사/돌발 미션 후보 가중치 추첨 (아직 보지 못한 신규 사건 우선, 연계 조건 사건 가중치 우대)
  const candidates = events.filter((ev) => {
    if (ev.fixedDay != null || ev.priority || ev.special) return false;
    if (!isCooldownSatisfied(ev, state)) return false;
    if (pendingQueuedIds.has(ev.id)) return false;
    if (!isWithinDayRange(ev, currentDay)) return false;
    if (lowRiskOnly && !ev.lowRisk) return false;
    return evaluateConditions(ev.conditions, state);
  });

  if (candidates.length > 0) {
    const unseenCandidates = candidates.filter((ev) => !state.seenEvents.includes(ev.id));
    const pool = unseenCandidates.length > 0 ? unseenCandidates : candidates;

    const { item, nextState } = pickWeighted(
      pool,
      (ev) => {
        const baseW = typeof ev.weight === 'number' ? ev.weight : 1;
        return ev.conditions ? baseW * 1.35 : baseW;
      },
      state.rngState,
    );
    if (item) {
      return finalizeSelection(item.id, nextState, remainingQueue, state, eventMap);
    }
  }

  // 6. 폴백 사건 (오늘 이미 나왔더라도 마지막 안전망으로 E001 반환)
  return finalizeSelection(FALLBACK_EVENT_ID, state.rngState, remainingQueue, state, eventMap);
}
