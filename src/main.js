import eventsData from './data/events.json';
import recordsData from './data/records.json';
import endingsData from './data/endings.json';
import achievementsData from './data/achievements.json';

import { evaluateNewAchievements } from './core/achievements.js';
import { PHASES, RESOURCE_KEYS } from './core/constants.js';
import {
  applyChoice,
  getChoiceAvailability,
  proceedFromSettlement,
  runSettlement,
  startGame,
} from './core/engine.js';
import { normalizeSeed } from './core/prng.js';
import { createInitialState } from './core/state.js';
import { audio } from './infra/audio.js';
import {
  clearSaveState,
  initStorage,
  isMemoryMode,
  loadMeta,
  loadSaveState,
  mergeMetaProgress,
  saveGameState,
  saveMeta,
} from './infra/storage.js';
import { createDebugPanel } from './ui/debugPanel.js';
import { createRenderer } from './ui/renderer.js';

const appRoot = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');
const debugRoot = document.getElementById('debug-root');

const eventMap = new Map(eventsData.map((e) => [e.id, e]));
const endingMap = new Map(endingsData.map((e) => [e.id, e]));
const achievementMap = new Map(achievementsData.map((a) => [a.id, a]));

initStorage();

let meta = loadMeta();
audio.configure(meta.settings);

let state = null;
let savedRun = null;
let activeModal = null;
let eventPopupOpen = false;
let corruptInfo = null;
let lastCompletionSignature = null;
let seedInputValue = '';
let pendingMigrationToast = null;
let recentResourceDeltas = null;
let deltaFlashTimer = null;

function generateNewSeed() {
  const timePart = Date.now() & 0xffffffff;
  const perfPart = typeof performance !== 'undefined' ? Math.trunc(performance.now() * 1000) : 0;
  return ((timePart ^ (perfPart * 2654435761)) >>> 0) || 20261208;
}

const initialSaveLoad = loadSaveState();
if (initialSaveLoad.status === 'ok' && initialSaveLoad.state) {
  savedRun = initialSaveLoad.state;
  if (
    savedRun.phase === PHASES.EVENT ||
    savedRun.phase === PHASES.RESULT ||
    savedRun.phase === PHASES.SETTLEMENT
  ) {
    state = savedRun;
    eventPopupOpen = savedRun.phase === PHASES.EVENT && savedRun.history.length === 0;
  } else {
    state = createInitialState(savedRun.seed, { phase: PHASES.MENU });
  }
} else {
  state = createInitialState(generateNewSeed(), { phase: PHASES.MENU });
  if (initialSaveLoad.status === 'migrated') {
    clearSaveState();
    pendingMigrationToast = initialSaveLoad.reason;
  } else if (initialSaveLoad.status === 'corrupted') {
    corruptInfo = initialSaveLoad;
    activeModal = 'corrupted';
  }
}

let debugPanel = null;

function renderAll() {
  renderer.render({
    state,
    savedRun,
    meta,
    memoryMode: isMemoryMode(),
    activeModal,
    eventPopupOpen,
    corruptInfo,
    seedInputValue,
    recentResourceDeltas,
  });
  if (debugPanel) debugPanel.render();
}

function triggerResourceDeltaFlash(beforeResources, afterResources) {
  if (!beforeResources || !afterResources) return;
  const diff = {};
  let hasAny = false;
  for (const key of RESOURCE_KEYS) {
    const d = (afterResources[key] ?? 0) - (beforeResources[key] ?? 0);
    if (d !== 0) {
      diff[key] = d;
      hasAny = true;
    }
  }
  if (!hasAny) {
    recentResourceDeltas = null;
    return;
  }
  recentResourceDeltas = diff;
  if (deltaFlashTimer) clearTimeout(deltaFlashTimer);
  deltaFlashTimer = setTimeout(() => {
    recentResourceDeltas = null;
    renderAll();
  }, 2600);
}

function awardAchievementsIfAny(nextState) {
  const newly = evaluateNewAchievements(nextState, meta, achievementsData);
  if (newly.length > 0) {
    meta = mergeMetaProgress(meta, { unlockedAchievements: newly });
    const first = achievementMap.get(newly[0]);
    const extra = newly.length > 1 ? ` 외 ${newly.length - 1}건` : '';
    if (first) {
      renderer.showToast(`업적 달성 [${first.tierLabel}]: ${first.title}${extra}`);
    }
    audio.playRecordUnlock();
  }
}

function commitState(nextState) {
  state = nextState;
  if (nextState.phase !== PHASES.MENU) {
    savedRun = nextState;
    saveGameState(nextState);
  }
  awardAchievementsIfAny(nextState);
  renderAll();
}

function checkAlertTrigger(nextState) {
  const log = nextState.lastSettlementLog;
  const dangerStats =
    nextState.resources.scrutiny >= 80 ||
    nextState.resources.workforce <= 20 ||
    nextState.resources.trust <= 20;
  const badSettlement =
    log &&
    (Boolean(log.starvation) ||
      (log.quota && !log.quota.paid) ||
      (log.failedQuotas && log.failedQuotas > 0) ||
      Boolean(log.protectionPenalty));
  const failureEnding = nextState.endingId && endingMap.get(nextState.endingId)?.type === 'failure';
  return Boolean(dangerStats || badSettlement || failureEnding);
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

const actions = {
  onHover() {
    audio.playHover();
  },

  setSeedInput(val) {
    seedInputValue = String(val ?? '');
  },

  randomizeSeedInput() {
    audio.playHover();
    seedInputValue = String(generateNewSeed());
    renderAll();
  },

  openEventPopup() {
    if (!state || state.phase !== PHASES.EVENT) return;
    audio.playHover();
    eventPopupOpen = true;
    renderAll();
  },

  closeEventPopup() {
    if (!eventPopupOpen) return;
    eventPopupOpen = false;
    renderAll();
  },

  startNewGame(explicitSeed = null) {
    audio.playConfirm();
    let chosenSeed;
    if (explicitSeed !== null && explicitSeed !== undefined && String(explicitSeed).trim() !== '') {
      chosenSeed = normalizeSeed(explicitSeed);
    } else if (state?.phase === PHASES.MENU && seedInputValue.trim() !== '') {
      chosenSeed = normalizeSeed(seedInputValue.trim());
    } else {
      chosenSeed = generateNewSeed();
    }
    const fresh = startGame(createInitialState(chosenSeed, { phase: PHASES.MENU }), eventsData);
    lastCompletionSignature = null;
    activeModal = null;
    recentResourceDeltas = null;
    eventPopupOpen = true;
    commitState(fresh);
  },

  restartSameSeed() {
    const targetSeed = state?.seed || savedRun?.seed || generateNewSeed();
    actions.startNewGame(targetSeed);
    renderer.showToast(`같은 시드(#${targetSeed})로 1일차부터 다시 시작합니다.`);
  },

  restartNewSeed() {
    const freshSeed = generateNewSeed();
    actions.startNewGame(freshSeed);
    renderer.showToast(`새 시드(#${freshSeed})로 다시 시작합니다.`);
  },

  resumeGame() {
    if (!savedRun) return;
    audio.playConfirm();
    state = savedRun;
    recentResourceDeltas = null;
    eventPopupOpen = savedRun.phase === PHASES.EVENT && savedRun.history.length === 0;
    renderAll();
  },

  goToMenu() {
    audio.playHover();
    eventPopupOpen = false;
    state = createInitialState(state?.seed || generateNewSeed(), { phase: PHASES.MENU });
    renderAll();
  },

  selectChoice(choiceId) {
    if (!state || state.phase !== PHASES.EVENT) return;
    const prevResources = { ...state.resources };
    const prevUnlockedCount = state.unlockedRecords.length;
    const next = applyChoice(state, choiceId, eventsData);
    if (next === state) return;

    // 선택 직후 팝업을 닫고 메인 운영 기록 + 좌측 리소스 실시간 변경점을 바로 보여준다
    eventPopupOpen = false;
    triggerResourceDeltaFlash(prevResources, next.resources);

    const recordUnlocked = next.unlockedRecords.length > prevUnlockedCount;
    if (recordUnlocked) {
      meta = mergeMetaProgress(meta, { unlockedRecords: next.unlockedRecords });
    }

    if (next.phase === PHASES.SETTLEMENT) {
      if (checkAlertTrigger(next)) audio.playAlert();
      else audio.playSettlement();
    } else if (next.lastDailySummary) {
      const ds = next.lastDailySummary;
      const hadDailyIssue = ds.starvation || ds.protectionDamaged || (ds.quota && !ds.quota.paid);
      if (hadDailyIssue) audio.playAlert();
      else if (recordUnlocked) audio.playRecordUnlock();
      else audio.playSettlement();

      if (ds.quota) {
        renderer.showToast(
          ds.quota.paid
            ? `${ds.day}일차 마감 · 자재 ${ds.quota.required} 납부 완료`
            : `${ds.day}일차 경고 · 자재 ${ds.quota.required} 납부 실패!`,
        );
      } else if (ds.starvation) {
        renderer.showToast(`${ds.day}일차 식량 바닥! (인력 -10, 신뢰 -8)`);
      } else {
        renderer.showToast(`${ds.day}일차 마감 완료 · ${next.day}일차 오전 시작`);
      }
    } else if (recordUnlocked) {
      audio.playRecordUnlock();
      const newIds = next.lastChoiceSnapshot?.newlyUnlockedRecords || [];
      if (newIds.length > 0) {
        renderer.showToast(`새 기록 해금: [${newIds.join(', ')}]`);
      }
    } else {
      audio.playConfirm();
    }

    commitState(next);
  },

  proceedToSettlement() {
    if (!state || state.phase !== PHASES.RESULT) return;
    const prevResources = { ...state.resources };
    const next = runSettlement(state, eventsData);
    if (next === state) return;
    triggerResourceDeltaFlash(prevResources, next.resources);

    if (checkAlertTrigger(next)) audio.playAlert();
    else audio.playSettlement();

    commitState(next);
  },

  proceedFromSettlement() {
    if (!state || state.phase !== PHASES.SETTLEMENT) return;
    const next = proceedFromSettlement(state);
    if (next === state) return;

    if (next.phase === PHASES.ENDING && next.endingId) {
      eventPopupOpen = false;
      const sig = `${next.seed}:${next.day}:${next.endingId}`;
      const isNewCompletion = lastCompletionSignature !== sig;
      if (isNewCompletion) {
        lastCompletionSignature = sig;
        meta = mergeMetaProgress(meta, {
          unlockedRecords: next.unlockedRecords,
          endingId: next.endingId,
          countCompletion: true,
        });
      }
      if (endingMap.get(next.endingId)?.type === 'failure') audio.playAlert();
      else audio.playRecordUnlock();
    } else {
      audio.playConfirm();
      eventPopupOpen = false;
    }

    commitState(next);
  },

  async copySummary(text) {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      audio.playConfirm();
      renderer.showToast('플레이 결과를 클립보드에 복사했습니다.');
    } else {
      renderer.showToast('복사에 실패했습니다.');
    }
  },

  async copySeed(seed) {
    const ok = await copyTextToClipboard(String(seed));
    if (ok) {
      audio.playConfirm();
      renderer.showToast(`시드 번호(#${seed})를 복사했습니다.`);
    } else {
      renderer.showToast('시드 복사에 실패했습니다.');
    }
  },

  selectTitle(title) {
    meta = { ...meta, selectedTitle: title };
    saveMeta(meta);
    audio.playConfirm();
    renderer.showToast(`관리자 칭호를 [${title}](으)로 바꿨습니다.`);
    renderAll();
  },

  openModal(modalName) {
    audio.playHover();
    activeModal = modalName;
    renderAll();
  },

  closeModal() {
    activeModal = null;
    renderAll();
  },

  toggleMute() {
    meta = {
      ...meta,
      settings: {
        ...meta.settings,
        muted: !meta.settings.muted,
      },
    };
    audio.configure(meta.settings);
    saveMeta(meta);
    if (!meta.settings.muted) audio.playHover();
    renderAll();
  },

  setVolume(vol) {
    meta = {
      ...meta,
      settings: {
        ...meta.settings,
        volume: Math.min(1, Math.max(0, vol)),
        muted: vol <= 0 ? true : meta.settings.muted,
      },
    };
    audio.configure(meta.settings);
    saveMeta(meta);
    renderAll();
  },

  toggleCrt() {
    meta = {
      ...meta,
      settings: {
        ...meta.settings,
        crtEnabled: !meta.settings.crtEnabled,
      },
    };
    saveMeta(meta);
    audio.playHover();
    renderAll();
  },

  resetCurrentSave() {
    clearSaveState();
    savedRun = null;
    eventPopupOpen = false;
    recentResourceDeltas = null;
    state = createInitialState(generateNewSeed(), { phase: PHASES.MENU });
    activeModal = null;
    audio.playConfirm();
    renderer.showToast('진행 중인 기록을 초기화했습니다.');
    renderAll();
  },

  confirmResetCorrupted() {
    clearSaveState();
    savedRun = null;
    corruptInfo = null;
    activeModal = null;
    eventPopupOpen = false;
    state = createInitialState(generateNewSeed(), { phase: PHASES.MENU });
    renderer.showToast('손상된 저장 기록을 초기화했습니다.');
    renderAll();
  },
};

const renderer = createRenderer({
  appRoot,
  modalRoot,
  toastRoot,
  events: eventsData,
  records: recordsData,
  endings: endingsData,
  achievements: achievementsData,
  actions,
});

debugPanel = createDebugPanel({
  root: debugRoot,
  events: eventsData,
  getState: () => state,
  onMutateState: (mutated) => {
    const prevResources = state ? { ...state.resources } : null;
    if (prevResources) triggerResourceDeltaFlash(prevResources, mutated.resources);
    commitState(mutated);
    renderer.showToast('QA 디버그 상태를 반영했습니다.');
  },
  onReset: () => actions.resetCurrentSave(),
});

// PC 키보드 단축키: 팝업 열림 시 [1][2][3] 선택 · [Esc] 닫기 / 닫힘 시 [Enter]/[Space] 보고 팝업 열기 또는 보고서 확인
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

  if (activeModal) {
    if (e.key === 'Escape') {
      e.preventDefault();
      actions.closeModal();
    }
    return;
  }

  if (!state || renderer.isLocked()) return;

  if (state.phase === PHASES.EVENT) {
    if (eventPopupOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        actions.closeEventPopup();
        return;
      }
      if (['1', '2', '3'].includes(e.key)) {
        const ev = eventMap.get(state.currentEventId);
        const idx = Number(e.key) - 1;
        const choice = ev?.choices?.[idx];
        if (choice && getChoiceAvailability(state, choice).available) {
          e.preventDefault();
          actions.selectChoice(choice.id);
        }
      }
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      actions.openEventPopup();
    }
    return;
  }

  if (e.key === 'Enter' || e.key === ' ') {
    if (state.phase === PHASES.RESULT) {
      e.preventDefault();
      actions.proceedToSettlement();
    } else if (state.phase === PHASES.SETTLEMENT) {
      e.preventDefault();
      actions.proceedFromSettlement();
    }
  }
});

renderAll();
if (pendingMigrationToast) {
  renderer.showToast(pendingMigrationToast);
}
