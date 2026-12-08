/**
 * Mulberry32 결정론적 PRNG (순수 함수).
 * Math.random()을 사용하지 않고 uint32 rngState를 갱신하여 반환한다.
 */

const DEFAULT_SEED = 0x9e3779b9;

export function normalizeSeed(seed) {
  if (typeof seed === 'string' && seed.trim() !== '') {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) || DEFAULT_SEED;
  }
  const numeric = Number(seed);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_SEED;
  }
  return (Math.trunc(numeric) >>> 0) || DEFAULT_SEED;
}

export function nextRandom(rngState) {
  const current = (Number(rngState) >>> 0);
  let t = (current + 0x6d2b79f5) | 0;
  const nextState = t >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export function pickWeighted(items, weightFn, rngState) {
  if (!Array.isArray(items) || items.length === 0) {
    return { item: null, nextState: (Number(rngState) >>> 0) };
  }
  let totalWeight = 0;
  for (const item of items) {
    const w = Math.max(0, Number(weightFn(item)) || 0);
    totalWeight += w;
  }
  const { value, nextState } = nextRandom(rngState);
  if (totalWeight <= 0) {
    const idx = Math.min(items.length - 1, Math.floor(value * items.length));
    return { item: items[idx], nextState };
  }
  let threshold = value * totalWeight;
  for (const item of items) {
    const w = Math.max(0, Number(weightFn(item)) || 0);
    threshold -= w;
    if (threshold < 0) {
      return { item, nextState };
    }
  }
  return { item: items[items.length - 1], nextState };
}
