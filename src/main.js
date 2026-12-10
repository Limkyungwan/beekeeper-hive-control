import eventsData from './data/events.json';
import disastersData from './data/disasters.json';
import recordsData from './data/records.json';
import endingsData from './data/endings.json';
import achievementsData from './data/achievements.json';
import introData from './data/intro.json';
import cityVisualsData from './data/cityVisuals.json';

import { evaluateNewAchievements } from './core/achievements.js';
import { PHASES, RESOURCE_KEYS } from './core/constants.js';
import {
  applyChoice,
  getChoiceAvailability,
  getQuotaOptions,
  proceedFromSettlement,
  runSettlement,
  startGame,
  submitQuota,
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
let archiveTab = 'codex';
let eventPopupOpen = false;
let quotaPopupOpen = false;
let outcomePopup = null;
let corruptInfo = null;
let lastCompletionSignature = null;
let seedInputValue = '';
let pendingMigrationToast = null;
let recentResourceDeltas = null;
let deltaFlashTimer = null;
let introOpen = false;
let introSceneIndex = 0;
let introAutoTimer = null;
let debugVisualOverrideId = null;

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
    savedRun.phase === PHASES.QUOTA ||
    savedRun.phase === PHASES.SETTLEMENT
  ) {
    state = savedRun;
    eventPopupOpen = savedRun.phase === PHASES.EVENT && savedRun.history.length === 0;
    quotaPopupOpen = savedRun.phase === PHASES.QUOTA;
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

const forceIntroParam =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('intro') === '1';

if (forceIntroParam) {
  introOpen = true;
  introSceneIndex = 0;
} else if (!meta.introSeen && !corruptInfo && state.phase === PHASES.MENU) {
  introOpen = true;
  introSceneIndex = 0;
}

let debugPanel = null;

function clearIntroTimer() {
  if (introAutoTimer) {
    clearTimeout(introAutoTimer);
    introAutoTimer = null;
  }
}

function markIntroSeen() {
  if (!meta.introSeen) {
    meta = { ...meta, introSeen: true };
    saveMeta(meta);
  }
}

function scheduleIntroAdvance() {
  clearIntroTimer();
  if (!introOpen) return;
  const scenes = introData?.scenes || [];
  const sc = scenes[introSceneIndex];
  if (!sc || !sc.durationMs || sc.durationMs <= 0 || introSceneIndex >= scenes.length - 1) {
    return;
  }
  introAutoTimer = setTimeout(() => {
    introAutoTimer = null;
    actions.nextIntroScene(true);
  }, sc.durationMs);
}

function renderAll() {
  renderer.render({
    state,
    savedRun,
    meta,
    memoryMode: isMemoryMode(),
    activeModal,
    archiveTab,
    eventPopupOpen,
    quotaPopupOpen,
    outcomePopup,
    introOpen,
    introSceneIndex,
    corruptInfo,
    seedInputValue,
    recentResourceDeltas,
    visualOverrideId: debugVisualOverrideId,
  });
  if (debugPanel) debugPanel.render();
}

function clearDeltaFlashTimer() {
  if (deltaFlashTimer) {
    clearTimeout(deltaFlashTimer);
    deltaFlashTimer = null;
  }
}

function triggerResourceDeltaFlash(beforeResources, afterResources) {
  clearDeltaFlashTimer();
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
  // v3.0: 다음 선택/행동이 일어날 때까지 직전 자원 변동 배지를 유지한다 (2.6초 자동 삭제 제거)
  recentResourceDeltas = hasAny ? diff : null;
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
      Boolean(log.upkeepShortage) ||
      (log.quota && log.quota.missed) ||
      (log.failedQuotas && log.failedQuotas > 0) ||
      (Array.isArray(log.disasters) && log.disasters.length > 0) ||
      Boolean(log.protectionPenalty));
  const failureEnding = nextState.endingId && endingMap.get(nextState.endingId)?.type === 'failure';
  return Boolean(dangerStats || badSettlement || failureEnding || nextState.lastDisaster);
}

function notifyPostSettlement(next, recordUnlocked) {
  if (next.phase === PHASES.SETTLEMENT) {
    if (checkAlertTrigger(next)) audio.playAlert();
    else audio.playSettlement();
    if (next.lastDisaster) {
      renderer.showToast(`[대재앙 발생] ${next.lastDisaster.title}! 주간 보고서를 확인하세요.`);
    }
    return;
  }

  if (next.lastDailySummary) {
    const ds = next.lastDailySummary;
    const hadDailyIssue =
      ds.starvation ||
      ds.upkeepShortage ||
      ds.protectionDamaged ||
      Boolean(ds.disaster) ||
      (ds.quota && (ds.quota.missed || ds.quota.tier === 'underpay'));

    if (hadDailyIssue) audio.playAlert();
    else if (recordUnlocked) audio.playRecordUnlock();
    else audio.playSettlement();

    if (ds.disaster) {
      renderer.showToast(`[대재앙 발생] ${ds.day}일차 · ${ds.disaster.title}!`);
    } else if (ds.quota) {
      const q = ds.quota;
      if (q.tier === 'overpay') {
        renderer.showToast(`${ds.day}일차 초과 납부 완료 (자재 ${q.amountPaid} 제출 · 감시도 대폭 하락)`);
      } else if (q.tier === 'standard') {
        renderer.showToast(`${ds.day}일차 기준 납부 완료 (자재 ${q.amountPaid} 제출)`);
      } else if (q.tier === 'underpay') {
        renderer.showToast(`${ds.day}일차 축소 납부 (자재 ${q.amountPaid} 제출 · 감시도 +${q.scrutinyDelta})`);
      } else {
        renderer.showToast(`${ds.day}일차 납부 거부 경고! (감시도 +${q.scrutinyDelta} · 미납 ${next.missedQuota}/3)`);
      }
    } else if (ds.starvation) {
      renderer.showToast(`${ds.day}일차 식량 바닥! (인력 -11, 신뢰 -9)`);
    } else if (ds.upkeepShortage) {
      renderer.showToast(`${ds.day}일차 시설 유지 자재 부족! (인력 -4, 신뢰 -3)`);
    } else {
      renderer.showToast(`${ds.day}일차 마감 완료 · ${next.day}일차 오전 시작`);
    }
  }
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

  openQuotaPopup() {
    if (!state || state.phase !== PHASES.QUOTA) return;
    audio.playHover();
    quotaPopupOpen = true;
    renderAll();
  },

  closeQuotaPopup() {
    if (!quotaPopupOpen) return;
    quotaPopupOpen = false;
    renderAll();
  },

  openIntro() {
    audio.playHover();
    clearIntroTimer();
    activeModal = null;
    introOpen = true;
    introSceneIndex = 0;
    renderAll();
    scheduleIntroAdvance();
  },

  goToIntroScene(idx) {
    if (!introOpen) return;
    const scenes = introData?.scenes || [];
    if (scenes.length === 0) return;
    const clamped = Math.max(0, Math.min(scenes.length - 1, idx));
    if (clamped === introSceneIndex) return;
    introSceneIndex = clamped;
    const updatedInPlace = renderer.updateIntroScene(introSceneIndex);
    if (!updatedInPlace) renderAll();
    scheduleIntroAdvance();
  },

  nextIntroScene(isAuto = false) {
    if (!introOpen) return;
    const scenes = introData?.scenes || [];
    if (introSceneIndex < scenes.length - 1) {
      if (!isAuto) audio.playHover();
      actions.goToIntroScene(introSceneIndex + 1);
    }
  },

  prevIntroScene() {
    if (!introOpen) return;
    if (introSceneIndex > 0) {
      audio.playHover();
      actions.goToIntroScene(introSceneIndex - 1);
    }
  },

  skipIntro() {
    if (!introOpen) return;
    clearIntroTimer();
    markIntroSeen();
    introOpen = false;
    audio.playHover();
    renderAll();
  },

  completeIntroAndStart() {
    clearIntroTimer();
    markIntroSeen();
    introOpen = false;
    const hasResumable =
      savedRun &&
      savedRun.phase !== PHASES.MENU &&
      savedRun.phase !== PHASES.ENDING;
    if (hasResumable) {
      actions.resumeGame();
      return;
    }
    actions.startNewGame();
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
    clearDeltaFlashTimer();
    lastCompletionSignature = null;
    activeModal = null;
    recentResourceDeltas = null;
    eventPopupOpen = true;
    quotaPopupOpen = false;
    outcomePopup = null;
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
    clearDeltaFlashTimer();
    state = savedRun;
    recentResourceDeltas = null;
    eventPopupOpen = savedRun.phase === PHASES.EVENT && savedRun.history.length === 0;
    quotaPopupOpen = savedRun.phase === PHASES.QUOTA;
    outcomePopup = null;
    renderAll();
  },

  goToMenu() {
    audio.playHover();
    clearDeltaFlashTimer();
    activeModal = null;
    eventPopupOpen = false;
    quotaPopupOpen = false;
    outcomePopup = null;
    recentResourceDeltas = null;
    state = createInitialState(state?.seed || generateNewSeed(), { phase: PHASES.MENU });
    renderAll();
  },

  selectChoice(choiceId) {
    if (!state || state.phase !== PHASES.EVENT) return;
    const prevResources = { ...state.resources };
    const prevUnlockedCount = state.unlockedRecords.length;
    const next = applyChoice(state, choiceId, eventsData, disastersData);
    if (next === state) return;

    eventPopupOpen = false;
    triggerResourceDeltaFlash(prevResources, next.resources);

    const recordUnlocked = next.unlockedRecords.length > prevUnlockedCount;
    if (recordUnlocked) {
      meta = mergeMetaProgress(meta, { unlockedRecords: next.unlockedRecords });
    }

    const hasTrustOutcome = Boolean(next.lastChoiceSnapshot?.outcome?.checked);
    if (hasTrustOutcome) {
      const oc = next.lastChoiceSnapshot.outcome;
      outcomePopup = next.lastChoiceSnapshot;
      if (oc.succeeded) {
        audio.playRecordUnlock();
      } else {
        audio.playAlert();
      }
      if (next.phase !== PHASES.QUOTA && (next.phase === PHASES.SETTLEMENT || next.lastDailySummary)) {
        notifyPostSettlement(next, recordUnlocked);
      }
    } else if (next.phase === PHASES.QUOTA) {
      quotaPopupOpen = true;
      audio.playSettlement();
      renderer.showToast(
        `${next.day}일차 정기 납부 도착 · 제출할 자재 수량을 선택하세요 (기준 ${next.pendingQuota?.required ?? 0})`,
      );
    } else if (next.phase === PHASES.SETTLEMENT || next.lastDailySummary) {
      notifyPostSettlement(next, recordUnlocked);
    } else if (recordUnlocked) {
      audio.playRecordUnlock();
      const newIds = next.lastChoiceSnapshot?.newlyUnlockedRecords || [];
      if (newIds.length > 0) {
        renderer.showToast(`새 도감 해금: [${newIds.join(', ')}]`);
      }
    } else {
      audio.playConfirm();
    }

    commitState(next);
  },

  closeOutcomePopup() {
    if (!outcomePopup) return;
    audio.playConfirm();
    outcomePopup = null;
    if (state?.phase === PHASES.QUOTA) {
      quotaPopupOpen = true;
      audio.playSettlement();
      renderer.showToast(
        `${state.day}일차 정기 납부 도착 · 제출할 자재 수량을 선택하세요 (기준 ${state.pendingQuota?.required ?? 0})`,
      );
    }
    renderAll();
  },

  selectQuotaTier(tierId) {
    if (!state || state.phase !== PHASES.QUOTA) return;
    const prevResources = { ...state.resources };
    const next = submitQuota(state, tierId, eventsData, disastersData);
    if (next === state) return;

    quotaPopupOpen = false;
    triggerResourceDeltaFlash(prevResources, next.resources);
    notifyPostSettlement(next, false);
    commitState(next);
  },

  proceedToSettlement() {
    if (!state || state.phase !== PHASES.RESULT) return;
    const prevResources = { ...state.resources };
    const next = runSettlement(state, eventsData, { disasters: disastersData });
    if (next === state) return;
    triggerResourceDeltaFlash(prevResources, next.resources);
    notifyPostSettlement(next, false);
    commitState(next);
  },

  proceedFromSettlement() {
    if (!state || state.phase !== PHASES.SETTLEMENT) return;
    const next = proceedFromSettlement(state);
    if (next === state) return;
    recentResourceDeltas = null;

    if (next.phase === PHASES.ENDING && next.endingId) {
      eventPopupOpen = false;
      quotaPopupOpen = false;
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
      quotaPopupOpen = false;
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

  openModal(modalName, tab = null) {
    audio.playHover();
    if (modalName === 'codex' || modalName === 'achievements' || modalName === 'endings') {
      activeModal = 'archive';
      archiveTab = modalName;
    } else {
      activeModal = modalName;
      if (tab) archiveTab = tab;
    }
    renderAll();
  },

  setArchiveTab(tabName) {
    audio.playHover();
    archiveTab = tabName;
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

  toggleHoverPreview() {
    meta = {
      ...meta,
      settings: {
        ...meta.settings,
        hoverPreviewOnly: !meta.settings.hoverPreviewOnly,
      },
    };
    saveMeta(meta);
    audio.playHover();
    renderer.showToast(
      meta.settings.hoverPreviewOnly
        ? '선택지 예상 변동: 마우스 올릴 때만 표시로 변경했습니다.'
        : '선택지 예상 변동: 항상 표시로 변경했습니다.',
    );
    renderAll();
  },

  resetCurrentSave() {
    clearSaveState();
    clearDeltaFlashTimer();
    savedRun = null;
    eventPopupOpen = false;
    quotaPopupOpen = false;
    outcomePopup = null;
    recentResourceDeltas = null;
    state = createInitialState(generateNewSeed(), { phase: PHASES.MENU });
    activeModal = null;
    audio.playConfirm();
    renderer.showToast('진행 중인 기록을 초기화했습니다.');
    renderAll();
  },

  confirmResetCorrupted() {
    clearSaveState();
    clearDeltaFlashTimer();
    savedRun = null;
    corruptInfo = null;
    activeModal = null;
    eventPopupOpen = false;
    quotaPopupOpen = false;
    outcomePopup = null;
    recentResourceDeltas = null;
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
  intro: introData,
  cityVisuals: cityVisualsData,
  actions,
});

debugPanel = createDebugPanel({
  root: debugRoot,
  events: eventsData,
  cityVisuals: cityVisualsData,
  getState: () => state,
  getVisualOverrideId: () => debugVisualOverrideId,
  onSetVisualOverride: (visualId) => {
    debugVisualOverrideId = visualId || null;
    renderAll();
    renderer.showToast(
      debugVisualOverrideId
        ? `CCTV 상황 미리보기: ${debugVisualOverrideId}`
        : 'CCTV 상황 미리보기를 자동 모드로 복원했습니다.',
    );
  },
  onMutateState: (mutated) => {
    const prevResources = state ? { ...state.resources } : null;
    if (prevResources) triggerResourceDeltaFlash(prevResources, mutated.resources);
    commitState(mutated);
    renderer.showToast('QA 디버그 상태를 반영했습니다.');
  },
  onReset: () => actions.resetCurrentSave(),
});

// PC 키보드 단축키: 팝업 열림 시 [1][2][3]([4]) 선택 · [Esc] 닫기 / 닫힘 시 [Enter]/[Space] 보고·납부 팝업 열기
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

  if (introOpen) {
    const scenes = introData?.scenes || [];
    if (e.key === 'Escape') {
      e.preventDefault();
      actions.skipIntro();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      actions.prevIntroScene();
    } else if (e.key === 'ArrowRight' || e.key === ' ') {
      if (introSceneIndex < scenes.length - 1) {
        e.preventDefault();
        actions.nextIntroScene(false);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (introSceneIndex < scenes.length - 1) {
        actions.nextIntroScene(false);
      } else {
        actions.completeIntroAndStart();
      }
    }
    return;
  }

  if (activeModal) {
    if (e.key === 'Escape') {
      e.preventDefault();
      actions.closeModal();
    }
    return;
  }

  if (outcomePopup) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
      e.preventDefault();
      actions.closeOutcomePopup();
    }
    return;
  }

  if (!state || renderer.isLocked()) return;

  if (state.phase === PHASES.QUOTA) {
    if (quotaPopupOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        actions.closeQuotaPopup();
        return;
      }
      if (['1', '2', '3', '4'].includes(e.key)) {
        const opts = getQuotaOptions(state);
        const opt = opts[Number(e.key) - 1];
        if (opt && opt.available) {
          e.preventDefault();
          actions.selectQuotaTier(opt.id);
        }
      }
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      actions.openQuotaPopup();
    }
    return;
  }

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
if (introOpen) {
  scheduleIntroAdvance();
}
if (pendingMigrationToast) {
  renderer.showToast(pendingMigrationToast);
}
