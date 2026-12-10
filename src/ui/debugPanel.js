import { FLAG_KEYS, FLAG_LABELS, PHASES, RESOURCE_KEYS, RESOURCE_META } from '../core/constants.js';
import { computeDisasterChance } from '../core/disasters.js';
import { clampResource, cloneState } from '../core/state.js';

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function isDebugModeEnabled() {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('debug') === '1';
  } catch {
    return false;
  }
}

export function createDebugPanel({
  root,
  events,
  cityVisuals = [],
  getState,
  getVisualOverrideId = () => null,
  onSetVisualOverride = () => {},
  onMutateState,
  onReset,
}) {
  if (!isDebugModeEnabled() || !root) {
    return { render() {} };
  }

  let open = false;
  let selectedEventId = events[0]?.id || 'E001';

  function updateState(mutator) {
    const current = getState();
    if (!current) return;
    const next = cloneState(current);
    mutator(next);
    onMutateState(next);
  }

  function render() {
    root.replaceChildren();
    const state = getState();

    const toggleBtn = el('button', {
      type: 'button',
      className: 'debug-toggle-btn',
      text: open ? '[QA DEBUG 닫기]' : '[QA DEBUG]',
      onClick: () => {
        open = !open;
        render();
      },
    });
    root.appendChild(toggleBtn);

    if (!open || !state) return;

    const drawer = el('aside', { className: 'debug-drawer', 'aria-label': 'QA 디버그 패널' });

    // 1. 메타 / 시드 정보
    const infoSec = el('div', {}, [
      el('div', { className: 'debug-section-title', text: 'STATE & SEED' }),
      el('div', {
        text: `phase: ${state.phase} | day: ${state.day} (shift ${state.shift || 1}/3) | seed: ${state.seed}`,
      }),
      el('div', {
        text: `event: ${state.currentEventId || '-'} | paid: ${state.paidCount} | missed: ${state.missedQuota} | over: ${state.overpaidCount || 0} | under: ${state.underpaidCount || 0}`,
      }),
      el('div', {
        text: `disasters: ${state.disasterCount || 0} | risk: ${Math.round(computeDisasterChance(state) * 100)}% | queue: ${state.queuedEvents.map((q) => `${q.eventId}@D${q.dueDay}`).join(', ') || '없음'}`,
      }),
    ]);
    drawer.appendChild(infoSec);

    // 2. 자원 ±10 및 직접 수정
    const resSec = el('div', {}, [el('div', { className: 'debug-section-title', text: '자원 수정 (0~100)' })]);
    for (const key of RESOURCE_KEYS) {
      const meta = RESOURCE_META[key];
      const input = el('input', {
        type: 'number',
        min: 0,
        max: 100,
        className: 'debug-input',
        value: state.resources[key],
      });
      input.value = String(state.resources[key]);
      input.addEventListener('change', () => {
        updateState((s) => {
          s.resources[key] = clampResource(input.value);
        });
      });

      const row = el('div', { className: 'debug-res-row' }, [
        el('span', { text: `${meta.code} ${meta.label}` }),
        el('button', {
          type: 'button',
          className: 'debug-mini-btn',
          text: '-10',
          onClick: () =>
            updateState((s) => {
              s.resources[key] = clampResource(s.resources[key] - 10);
            }),
        }),
        input,
        el('button', {
          type: 'button',
          className: 'debug-mini-btn',
          text: '+10',
          onClick: () =>
            updateState((s) => {
              s.resources[key] = clampResource(s.resources[key] + 10);
            }),
        }),
      ]);
      resSec.appendChild(row);
    }
    drawer.appendChild(resSec);

    // 3. 날짜 & 납부 카운터 변경
    const dayInput = el('input', {
      type: 'number',
      min: 1,
      max: 14,
      className: 'debug-input',
      style: 'width: 64px',
    });
    dayInput.value = String(state.day);

    const paidInput = el('input', {
      type: 'number',
      min: 0,
      max: 5,
      className: 'debug-input',
      style: 'width: 54px',
    });
    paidInput.value = String(state.paidCount);

    const daySec = el('div', {}, [
      el('div', { className: 'debug-section-title', text: '날짜 / 납부 횟수' }),
      el('div', { style: 'display:flex; gap:6px; align-items:center; flex-wrap:wrap;' }, [
        el('span', { text: 'Day:' }),
        dayInput,
        el('button', {
          type: 'button',
          className: 'debug-mini-btn',
          text: '적용',
          onClick: () =>
            updateState((s) => {
              const d = Math.min(14, Math.max(1, Math.trunc(Number(dayInput.value) || 1)));
              s.day = d;
            }),
        }),
        el('span', { text: '납부:' }),
        paidInput,
        el('button', {
          type: 'button',
          className: 'debug-mini-btn',
          text: '적용',
          onClick: () =>
            updateState((s) => {
              s.paidCount = Math.max(0, Math.trunc(Number(paidInput.value) || 0));
            }),
        }),
      ]),
    ]);
    drawer.appendChild(daySec);

    // 4. 7개 플래그 토글
    const flagGrid = el('div', { className: 'debug-flags-grid' });
    for (const flagKey of FLAG_KEYS) {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = Boolean(state.flags[flagKey]);
      cb.addEventListener('change', () => {
        updateState((s) => {
          s.flags[flagKey] = cb.checked;
        });
      });
      flagGrid.appendChild(
        el('label', { className: 'debug-flag-label' }, [
          cb,
          el('span', { text: `${flagKey} (${FLAG_LABELS[flagKey]})` }),
        ]),
      );
    }
    drawer.appendChild(
      el('div', {}, [el('div', { className: 'debug-section-title', text: `플래그 토글 (${FLAG_KEYS.length}종)` }), flagGrid]),
    );

    // 5. 특정 사건 강제 출현
    const eventSelect = el('select', { className: 'debug-select', style: 'flex:1; min-width:0;' });
    for (const ev of events) {
      const opt = el('option', { value: ev.id, text: `${ev.id} — ${ev.title}` });
      if (ev.id === selectedEventId) opt.selected = true;
      eventSelect.appendChild(opt);
    }
    eventSelect.addEventListener('change', () => {
      selectedEventId = eventSelect.value;
    });

    const forceSec = el('div', {}, [
      el('div', { className: 'debug-section-title', text: '특정 사건 강제 출현' }),
      el('div', { style: 'display:flex; gap:6px;' }, [
        eventSelect,
        el('button', {
          type: 'button',
          className: 'debug-mini-btn',
          text: '출현',
          onClick: () =>
            updateState((s) => {
              s.currentEventId = selectedEventId;
              s.phase = PHASES.EVENT;
              s.endingId = null;
            }),
        }),
      ]),
    ]);
    drawer.appendChild(forceSec);

    // 5-2. 도시 CCTV 상황 이미지 미리보기 (cityVisuals.json 기반 QA)
    if (Array.isArray(cityVisuals) && cityVisuals.length > 0) {
      const currentOverride = getVisualOverrideId() || '';
      const visSelect = el('select', { className: 'debug-select', style: 'flex:1; min-width:0;' }, [
        el('option', { value: '', text: '자동 (현재 상태 연동)' }),
        ...cityVisuals.map((v) => {
          const tag = v.status === 'ready' ? '완성' : `대기·${v.tier}`;
          const opt = el('option', { value: v.id, text: `[${tag}] ${v.badge} (${v.id})` });
          if (v.id === currentOverride) opt.selected = true;
          return opt;
        }),
      ]);
      visSelect.addEventListener('change', () => {
        onSetVisualOverride(visSelect.value || null);
      });
      drawer.appendChild(
        el('div', {}, [
          el('div', { className: 'debug-section-title', text: 'MON-01 도시 CCTV 미리보기' }),
          el('div', { style: 'display:flex; gap:6px;' }, [
            visSelect,
            el('button', {
              type: 'button',
              className: 'debug-mini-btn',
              text: '자동',
              onClick: () => onSetVisualOverride(null),
            }),
          ]),
        ]),
      );
    }

    // 6. 유틸리티
    drawer.appendChild(
      el('div', { style: 'display:flex; gap:6px; justify-content:flex-end;' }, [
        el('button', {
          type: 'button',
          className: 'debug-mini-btn',
          text: '현재 판 초기화',
          onClick: () => onReset(),
        }),
      ]),
    );

    root.appendChild(drawer);
  }

  return { render };
}
