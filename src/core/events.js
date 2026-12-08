import {
  FALLBACK_EVENT_ID,
  FIXED_EVENTS_BY_DAY,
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

/**
 * B02 사건 결정 우선순위:
 * 1. 고정 서사 사건 (1일 E019, 7일 E022, 14일 E024) — 예약으로 덮어쓰지 않고 이월
 * 2. 예약된 후속 사건 (dueDay <= currentDay) — 등록 순 검사, 1일 최대 1건, 조건 불충족 시 폐기
 *    (2~3일은 lowRisk: true 태그 사건만 허용)
 * 3. 우선 조건부 서사 (10~13일 E023 미등장 + 조건 충족 시)
 * 4. 일반/서사 후보 가중치 추첨 (2~3일은 lowRisk: true만 허용, 예약 대기 중 사건 조기 추첨 방지)
 * 5. 폴백 사건 (E001)
 */
export function selectNextEvent(state, events) {
  const eventMap = buildEventMap(events);
  const currentDay = state.day;
  const lowRiskOnly = isLowRiskOnlyDay(currentDay);

  // 14일 이후로 예약된 항목은 폐기
  const prunedQueue = state.queuedEvents
    .filter((entry) => entry && entry.dueDay <= MAX_DAYS)
    .map((entry) => ({ ...entry }));

  // 1. 고정 서사 사건
  const fixedId = FIXED_EVENTS_BY_DAY[currentDay];
  if (fixedId && eventMap.has(fixedId)) {
    return {
      eventId: fixedId,
      rngState: state.rngState,
      // 고정 서사일과 충돌한 예약 사건은 덮어쓰지 않고 이월 (14일 이후는 종료/폐기)
      queuedEvents: currentDay >= MAX_DAYS ? [] : prunedQueue,
      seenEvents: addSeen(state.seenEvents, fixedId),
    };
  }

  // 2. 예약된 후속 사건
  let selectedQueuedId = null;
  const remainingQueue = [];

  for (const entry of prunedQueue) {
    if (entry.dueDay > currentDay) {
      remainingQueue.push(entry);
      continue;
    }

    // 같은 날 여러 개가 도래하면 1개만 처리하고 나머지는 다음 날로 이월
    if (selectedQueuedId !== null) {
      remainingQueue.push(entry);
      continue;
    }

    const ev = eventMap.get(entry.eventId);
    if (!ev) {
      continue;
    }

    // 이미 등장한 비반복 사건이거나 날짜 상한을 넘었으면 폐기
    if (!ev.repeatable && state.seenEvents.includes(ev.id)) {
      continue;
    }
    if (typeof ev.dayMax === 'number' && currentDay > ev.dayMax) {
      continue;
    }

    // 조건 불충족 시 폐기
    if (!evaluateConditions(ev.conditions, state)) {
      continue;
    }

    // 2~3일은 lowRisk: true 사건만 허용(예약 사건 포함) — 불허 시 이월
    if (lowRiskOnly && !ev.lowRisk) {
      remainingQueue.push(entry);
      continue;
    }

    // 최소 날짜 전이면 이월
    if (typeof ev.dayMin === 'number' && currentDay < ev.dayMin) {
      remainingQueue.push(entry);
      continue;
    }

    selectedQueuedId = ev.id;
  }

  if (selectedQueuedId !== null) {
    return {
      eventId: selectedQueuedId,
      rngState: state.rngState,
      queuedEvents: remainingQueue,
      seenEvents: addSeen(state.seenEvents, selectedQueuedId),
    };
  }

  // 3. 우선 조건부 서사 (priority: true, 예: 10~13일 E023)
  const priorityCandidate = events.find((ev) => {
    if (!ev.priority || ev.fixedDay != null) return false;
    if (!ev.repeatable && state.seenEvents.includes(ev.id)) return false;
    if (!isWithinDayRange(ev, currentDay)) return false;
    if (lowRiskOnly && !ev.lowRisk) return false;
    return evaluateConditions(ev.conditions, state);
  });

  if (priorityCandidate) {
    return {
      eventId: priorityCandidate.id,
      rngState: state.rngState,
      queuedEvents: remainingQueue,
      seenEvents: addSeen(state.seenEvents, priorityCandidate.id),
    };
  }

  // 4. 일반/서사 후보 가중치 추첨
  const pendingQueuedIds = new Set(remainingQueue.map((q) => q.eventId));
  const candidates = events.filter((ev) => {
    if (ev.fixedDay != null || ev.priority) return false;
    if (!ev.repeatable && state.seenEvents.includes(ev.id)) return false;
    if (pendingQueuedIds.has(ev.id)) return false;
    if (!isWithinDayRange(ev, currentDay)) return false;
    if (lowRiskOnly && !ev.lowRisk) return false;
    return evaluateConditions(ev.conditions, state);
  });

  if (candidates.length > 0) {
    const { item, nextState } = pickWeighted(
      candidates,
      (ev) => (typeof ev.weight === 'number' ? ev.weight : 1),
      state.rngState,
    );
    if (item) {
      return {
        eventId: item.id,
        rngState: nextState,
        queuedEvents: remainingQueue,
        seenEvents: addSeen(state.seenEvents, item.id),
      };
    }
  }

  // 5. 폴백 사건 (E001)
  return {
    eventId: FALLBACK_EVENT_ID,
    rngState: state.rngState,
    queuedEvents: remainingQueue,
    seenEvents: addSeen(state.seenEvents, FALLBACK_EVENT_ID),
  };
}
