import { isValidSaveState } from '../core/state.js';

export const SAVE_KEY = 'beekeeper.save.v1';
export const META_KEY = 'beekeeper.meta.v1';
export const DEFAULT_MANAGER_TITLE = '신임 관리자';

const DEFAULT_META = Object.freeze({
  version: 1,
  introSeen: false,
  unlockedEndings: [],
  unlockedRecords: [],
  unlockedAchievements: [],
  selectedTitle: DEFAULT_MANAGER_TITLE,
  completedRuns: 0,
  settings: {
    settingsRev: 2,
    muted: false,
    volume: 0.65,
    crtEnabled: true,
    hoverPreviewOnly: true,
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
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed.version === 1 || parsed.version === 2 || parsed.version === 3)
    ) {
      return {
        status: 'migrated',
        state: null,
        reason:
          'v3.0(신뢰 확률 분기·연쇄 돌발 미션·밸런스 개편) 업데이트로 이전 진행 기록을 새로 초기화했습니다. (도감·엔딩·업적은 유지됩니다.)',
      };
    }
    if (!isValidSaveState(parsed)) {
      return {
        status: 'corrupted',
        state: null,
        reason: '저장 데이터 형식이 현재 버전과 일치하지 않습니다.',
      };
    }
    return { status: 'ok', state: parsed };
  } catch {
    return {
      status: 'corrupted',
      state: null,
      reason: '저장 데이터가 손상되어 해석할 수 없습니다.',
    };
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
    introSeen: false,
    unlockedEndings: [],
    unlockedRecords: [],
    unlockedAchievements: [],
    selectedTitle: DEFAULT_MANAGER_TITLE,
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
      introSeen: Boolean(parsed.introSeen),
      unlockedEndings: Array.isArray(parsed.unlockedEndings)
        ? [...new Set(parsed.unlockedEndings)]
        : [],
      unlockedRecords: Array.isArray(parsed.unlockedRecords)
        ? [...new Set(parsed.unlockedRecords)]
        : [],
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements)
        ? [...new Set(parsed.unlockedAchievements)]
        : [],
      selectedTitle:
        typeof parsed.selectedTitle === 'string' && parsed.selectedTitle.trim() !== ''
          ? parsed.selectedTitle
          : DEFAULT_MANAGER_TITLE,
      completedRuns:
        Number.isInteger(parsed.completedRuns) && parsed.completedRuns >= 0
          ? parsed.completedRuns
          : 0,
      settings: {
        settingsRev: 2,
        muted: Boolean(parsed.settings?.muted ?? DEFAULT_META.settings.muted),
        volume:
          typeof parsed.settings?.volume === 'number' && Number.isFinite(parsed.settings.volume)
            ? Math.min(1, Math.max(0, parsed.settings.volume))
            : DEFAULT_META.settings.volume,
        crtEnabled:
          typeof parsed.settings?.crtEnabled === 'boolean'
            ? parsed.settings.crtEnabled
            : DEFAULT_META.settings.crtEnabled,
        // v3.0(settingsRev >= 2) 기본값: '마우스 올릴 때만'(true). 기존 v1 설정은 1회 기본값 전환 후 사용자 변경 유지
        hoverPreviewOnly:
          (parsed.settings?.settingsRev ?? 1) >= 2 && typeof parsed.settings?.hoverPreviewOnly === 'boolean'
            ? parsed.settings.hoverPreviewOnly
            : DEFAULT_META.settings.hoverPreviewOnly,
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

export function mergeMetaProgress(
  meta,
  { unlockedRecords = [], unlockedAchievements = [], endingId = null, countCompletion = false },
) {
  const next = {
    ...meta,
    unlockedEndings: [...meta.unlockedEndings],
    unlockedRecords: [...meta.unlockedRecords],
    unlockedAchievements: [...(meta.unlockedAchievements || [])],
    settings: { ...meta.settings },
  };

  for (const r of unlockedRecords) {
    if (r && !next.unlockedRecords.includes(r)) {
      next.unlockedRecords.push(r);
    }
  }
  for (const a of unlockedAchievements) {
    if (a && !next.unlockedAchievements.includes(a)) {
      next.unlockedAchievements.push(a);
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
