import { isValidSaveState } from '../core/state.js';

export const SAVE_KEY = 'beekeeper.save.v1';
export const META_KEY = 'beekeeper.meta.v1';

const DEFAULT_META = Object.freeze({
  version: 1,
  unlockedEndings: [],
  unlockedRecords: [],
  completedRuns: 0,
  settings: {
    muted: false,
    volume: 0.65,
    crtEnabled: true,
  },
});

const memoryStore = new Map();
let memoryMode = false;

function probeLocalStorage() {
  try {
    const testKey = '__beekeeper_probe__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

export function initStorage() {
  memoryMode = !probeLocalStorage();
  return { memoryMode };
}

export function isMemoryMode() {
  return memoryMode;
}

function readRaw(key) {
  if (memoryMode) {
    return memoryStore.has(key) ? memoryStore.get(key) : null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    memoryMode = true;
    return memoryStore.has(key) ? memoryStore.get(key) : null;
  }
}

function writeRaw(key, value) {
  memoryStore.set(key, value);
  if (memoryMode) return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    memoryMode = true;
    return false;
  }
}

function removeRaw(key) {
  memoryStore.delete(key);
  if (memoryMode) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    memoryMode = true;
  }
}

/**
 * 현재 진행 저장 데이터 로드.
 * 파싱 오류/스키마 불일치 시 자동 삭제하지 않고 { status: 'corrupted' }를 반환한다.
 */
export function loadSaveState() {
  const raw = readRaw(SAVE_KEY);
  if (raw === null || raw === '') {
    return { status: 'empty', state: null };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!isValidSaveState(parsed)) {
      return { status: 'corrupted', state: null, reason: '저장 데이터 형식이 현재 버전과 일치하지 않습니다.' };
    }
    return { status: 'ok', state: parsed };
  } catch {
    return { status: 'corrupted', state: null, reason: '저장 데이터가 손상되어 해석할 수 없습니다.' };
  }
}

export function saveGameState(state) {
  if (!state) return false;
  try {
    return writeRaw(SAVE_KEY, JSON.stringify(state));
  } catch {
    return false;
  }
}

export function clearSaveState() {
  removeRaw(SAVE_KEY);
}

function createDefaultMeta() {
  return {
    version: DEFAULT_META.version,
    unlockedEndings: [],
    unlockedRecords: [],
    completedRuns: 0,
    settings: { ...DEFAULT_META.settings },
  };
}

export function loadMeta() {
  const raw = readRaw(META_KEY);
  if (!raw) return createDefaultMeta();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return createDefaultMeta();
    return {
      version: 1,
      unlockedEndings: Array.isArray(parsed.unlockedEndings) ? [...new Set(parsed.unlockedEndings)] : [],
      unlockedRecords: Array.isArray(parsed.unlockedRecords) ? [...new Set(parsed.unlockedRecords)] : [],
      completedRuns: Number.isInteger(parsed.completedRuns) && parsed.completedRuns >= 0 ? parsed.completedRuns : 0,
      settings: {
        muted: Boolean(parsed.settings?.muted ?? DEFAULT_META.settings.muted),
        volume:
          typeof parsed.settings?.volume === 'number' && Number.isFinite(parsed.settings.volume)
            ? Math.min(1, Math.max(0, parsed.settings.volume))
            : DEFAULT_META.settings.volume,
        crtEnabled:
          typeof parsed.settings?.crtEnabled === 'boolean'
            ? parsed.settings.crtEnabled
            : DEFAULT_META.settings.crtEnabled,
      },
    };
  } catch {
    return createDefaultMeta();
  }
}

export function saveMeta(meta) {
  try {
    return writeRaw(META_KEY, JSON.stringify(meta));
  } catch {
    return false;
  }
}

export function mergeMetaProgress(meta, { unlockedRecords = [], endingId = null, countCompletion = false }) {
  const next = {
    ...meta,
    unlockedEndings: [...meta.unlockedEndings],
    unlockedRecords: [...meta.unlockedRecords],
    settings: { ...meta.settings },
  };

  for (const r of unlockedRecords) {
    if (r && !next.unlockedRecords.includes(r)) {
      next.unlockedRecords.push(r);
    }
  }
  if (endingId && !next.unlockedEndings.includes(endingId)) {
    next.unlockedEndings.push(endingId);
  }
  if (countCompletion) {
    next.completedRuns += 1;
  }
  saveMeta(next);
  return next;
}
