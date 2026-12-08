import { FLAG_LABELS, RESOURCE_META, STAT_LABELS } from './constants.js';

export function compareOp(actual, op, expected) {
  switch (op) {
    case '>=':
      return actual >= expected;
    case '<=':
      return actual <= expected;
    case '>':
      return actual > expected;
    case '<':
      return actual < expected;
    case '===':
      return actual === expected;
    default:
      return false;
  }
}

export function evaluateConditionNode(node, state) {
  if (!node || typeof node !== 'object') {
    return true;
  }

  if (typeof node.dayMin === 'number' && state.day < node.dayMin) {
    return false;
  }
  if (typeof node.dayMax === 'number' && state.day > node.dayMax) {
    return false;
  }

  if (Array.isArray(node.all)) {
    for (const child of node.all) {
      if (!evaluateConditionNode(child, state)) {
        return false;
      }
    }
  }

  if (Array.isArray(node.any)) {
    const matched = node.any.some((child) => evaluateConditionNode(child, state));
    if (!matched) {
      return false;
    }
  }

  if (typeof node.resource === 'string') {
    const actual = state.resources?.[node.resource];
    if (typeof actual !== 'number') return false;
    const op = node.op || '===';
    if (!compareOp(actual, op, node.value)) {
      return false;
    }
  }

  if (typeof node.flag === 'string') {
    const actual = Boolean(state.flags?.[node.flag]);
    const expected = Boolean(node.value);
    if (actual !== expected) {
      return false;
    }
  }

  if (typeof node.stat === 'string') {
    const actual = state[node.stat];
    if (typeof actual !== 'number') return false;
    const op = node.op || '===';
    if (!compareOp(actual, op, node.value)) {
      return false;
    }
  }

  return true;
}

export function evaluateConditions(conditions, state) {
  if (!conditions) return true;
  return evaluateConditionNode(conditions, state);
}

function formatOpKorean(op, value) {
  switch (op) {
    case '>=':
      return `${value} 이상 필요`;
    case '<=':
      return `${value} 이하 필요`;
    case '>':
      return `${value} 초과 필요`;
    case '<':
      return `${value} 미만 필요`;
    case '===':
      return `${value} 일치 필요`;
    default:
      return `${op} ${value}`;
  }
}

export function describeUnmetConditions(conditions, state) {
  if (!conditions || evaluateConditionNode(conditions, state)) {
    return [];
  }

  const reasons = [];

  if (typeof conditions.dayMin === 'number' && state.day < conditions.dayMin) {
    reasons.push(`${conditions.dayMin}일차 이후 가능`);
  }
  if (typeof conditions.dayMax === 'number' && state.day > conditions.dayMax) {
    reasons.push(`${conditions.dayMax}일차까지 가능`);
  }

  if (Array.isArray(conditions.all)) {
    for (const child of conditions.all) {
      reasons.push(...describeUnmetConditions(child, state));
    }
  }

  if (Array.isArray(conditions.any)) {
    const matched = conditions.any.some((child) => evaluateConditionNode(child, state));
    if (!matched) {
      const subLabels = conditions.any
        .flatMap((child) => describeUnmetConditions(child, state))
        .filter(Boolean);
      if (subLabels.length > 0) {
        reasons.push(subLabels.join(' 또는 '));
      }
    }
  }

  if (typeof conditions.resource === 'string') {
    const actual = state.resources?.[conditions.resource];
    const op = conditions.op || '===';
    if (typeof actual !== 'number' || !compareOp(actual, op, conditions.value)) {
      const meta = RESOURCE_META[conditions.resource];
      const name = meta ? meta.label : conditions.resource;
      reasons.push(`${name} ${formatOpKorean(op, conditions.value)}`);
    }
  }

  if (typeof conditions.flag === 'string') {
    const actual = Boolean(state.flags?.[conditions.flag]);
    const expected = Boolean(conditions.value);
    if (actual !== expected) {
      const label = FLAG_LABELS[conditions.flag] || conditions.flag;
      reasons.push(expected ? `${label} 필요` : `${label} 해제 필요`);
    }
  }

  if (typeof conditions.stat === 'string') {
    const actual = state[conditions.stat];
    const op = conditions.op || '===';
    if (typeof actual !== 'number' || !compareOp(actual, op, conditions.value)) {
      const label = STAT_LABELS[conditions.stat] || conditions.stat;
      reasons.push(`${label} ${formatOpKorean(op, conditions.value)}`);
    }
  }

  return reasons;
}
