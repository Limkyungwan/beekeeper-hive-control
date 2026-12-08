import {
  MAX_DAYS,
  PHASES,
  QUOTA_TABLE,
  RESOURCE_KEYS,
  RESOURCE_META,
} from '../core/constants.js';
import { getChoiceAvailability, getNextQuotaInfo } from '../core/engine.js';

const CATEGORY_LABELS = {
  order: '관제 명령',
  resident: '주민 사안',
  facility: '설비 점검',
  external: '외부 변수',
  info: '정보 통신',
  narrative: '핵심 평가',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'disabled') node.disabled = Boolean(v);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function createHexEmblem(className) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);

  const outer = document.createElementNS(SVG_NS, 'polygon');
  outer.setAttribute('points', '32,4 56,18 56,46 32,60 8,46 8,18');
  outer.setAttribute('fill', '#1A1D21');
  outer.setAttribute('stroke', '#E5A93B');
  outer.setAttribute('stroke-width', '3');

  const mid = document.createElementNS(SVG_NS, 'polygon');
  mid.setAttribute('points', '32,14 47,23 47,41 32,50 17,41 17,23');
  mid.setAttribute('fill', 'none');
  mid.setAttribute('stroke', '#6B8E9B');
  mid.setAttribute('stroke-width', '2');

  const core = document.createElementNS(SVG_NS, 'polygon');
  core.setAttribute('points', '32,23 40,28 40,36 32,41 24,36 24,28');
  core.setAttribute('fill', '#E5A93B');

  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', '32');
  dot.setAttribute('cy', '32');
  dot.setAttribute('r', '2.6');
  dot.setAttribute('fill', '#111315');

  svg.append(outer, mid, core, dot);
  return svg;
}

function formatSigned(num) {
  return num > 0 ? `+${num}` : `${num}`;
}

function isResourceDanger(key, val) {
  if (key === 'scrutiny') return val >= 80;
  if (key === 'workforce' || key === 'trust') return val <= 20;
  if (key === 'food') return val <= 10;
  if (key === 'material') return val <= 10;
  return false;
}

function isResourceWarn(key, val) {
  if (key === 'scrutiny') return val >= 60 && val < 80;
  if (key === 'workforce' || key === 'trust') return val > 20 && val <= 35;
  if (key === 'food') return val > 10 && val <= 20;
  return false;
}

export function buildResultSummaryText(state, ending, recordsTotal) {
  const { food, material, workforce, trust, scrutiny } = state.resources;
  const survivedDays = state.lastSettlementLog?.day || state.day;
  const resultType = ending.type === 'survival' ? '생존 완료' : '관리 종료';
  return [
    '[BEEKEEPER : HIVE CONTROL — HIVE-017 평가 기록]',
    `판정: ${ending.title} (${ending.code} · ${resultType})`,
    `생존 일수: ${survivedDays}일 / ${MAX_DAYS}일`,
    `할당량 납부: 성공 ${state.paidCount}회 / 미납 ${state.missedQuota}회`,
    `최종 자원: 식량 ${food} | 자재 ${material} | 인력 ${workforce} | 신뢰 ${trust} | 감시도 ${scrutiny}`,
    `해금 도감: ${state.unlockedRecords.length} / ${recordsTotal} | 시드: ${state.seed}`,
  ].join('\n');
}

export function createRenderer({
  appRoot,
  modalRoot,
  toastRoot,
  events,
  records,
  endings,
  actions,
}) {
  const eventMap = new Map(events.map((e) => [e.id, e]));
  const recordMap = new Map(records.map((r) => [r.id, r]));
  const endingMap = new Map(endings.map((e) => [e.id, e]));

  let inputLocked = false;
  let toastTimer = null;

  function showToast(message) {
    if (!toastRoot) return;
    toastRoot.replaceChildren(el('div', { className: 'toast', text: message }));
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastRoot.replaceChildren();
    }, 2400);
  }

  function withInputLock(fn) {
    if (inputLocked) return;
    inputLocked = true;
    try {
      fn();
    } finally {
      inputLocked = false;
    }
  }

  function applyGlobalEffects(state, meta) {
    document.body.classList.toggle('crt-off', !meta.settings.crtEnabled);

    const activeRun =
      state &&
      state.phase !== PHASES.MENU &&
      state.phase !== PHASES.ENDING;
    const isDanger =
      activeRun &&
      (state.resources.scrutiny >= 80 ||
        state.resources.workforce <= 20 ||
        state.resources.trust <= 20);
    document.body.classList.toggle('danger-alert', Boolean(isDanger));
  }

  function renderHud(state, meta, memoryMode) {
    const displayDay =
      state.phase === PHASES.SETTLEMENT && state.lastSettlementLog
        ? state.lastSettlementLog.day
        : state.day;
    const nextQuota = getNextQuotaInfo(displayDay);

    const quotaText = nextQuota
      ? nextQuota.daysLeft === 0
        ? `오늘 납부: 자재 ${nextQuota.amount}`
        : `D-${nextQuota.daysLeft} 납부(${nextQuota.day}일): M ${nextQuota.amount}`
      : '최종 평가일';

    const topRow = el('div', { className: 'hud-row-top' }, [
      el('div', { className: 'hud-identity' }, [
        createHexEmblem('hud-logo'),
        el('div', { className: 'hud-day-block' }, [
          el('span', { className: 'hud-hive-code', text: 'HIVE-017' }),
          el('span', { className: 'hud-day', text: `DAY ${String(displayDay).padStart(2, '0')}/${MAX_DAYS}` }),
        ]),
        el('span', {
          className: `hud-quota-chip${nextQuota && nextQuota.daysLeft === 0 ? ' is-today' : ''}`,
          text: quotaText,
        }),
      ]),
      el('div', { className: 'hud-actions' }, [
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: `도감 ${meta.unlockedRecords.length}/${records.length}`,
          onClick: () => actions.openModal('codex'),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: '안내',
          onClick: () => actions.openModal('tutorial'),
        }),
        el('button', {
          type: 'button',
          className: `icon-btn${meta.settings.muted ? '' : ' is-active'}`,
          text: meta.settings.muted ? '음소거' : '사운드',
          onClick: () => actions.toggleMute(),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: '설정',
          onClick: () => actions.openModal('settings'),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: '메뉴',
          onClick: () => actions.goToMenu(),
        }),
      ]),
    ]);

    // 상태 배지
    const badges = [];
    if (memoryMode) {
      badges.push(el('span', { className: 'badge badge-teal', text: '[임시 세션 — 브라우저 저장 불가]' }));
    }
    if (state.resources.scrutiny >= 60) {
      badges.push(el('span', { className: 'badge badge-amber', text: '[보호 지원 중단]' }));
    }
    if (state.flags.protectionDamaged) {
      badges.push(el('span', { className: 'badge badge-danger', text: '[보호망 손상 · 매일 인력 -3]' }));
    }
    if (state.flags.independenceReady) {
      badges.push(el('span', { className: 'badge badge-good', text: '[독립 설비 가동 준비]' }));
    }
    if (state.missedQuota > 0) {
      badges.push(
        el('span', {
          className: 'badge badge-danger',
          text: `[할당량 미납 ${state.missedQuota}/3]`,
        }),
      );
    }

    // 5개 자원 2단 바
    const resGrid = el('div', { className: 'resource-grid', role: 'status', 'aria-label': '하이브 자원 현황' });
    for (const key of RESOURCE_KEYS) {
      const metaInfo = RESOURCE_META[key];
      const val = state.resources[key];
      const danger = isResourceDanger(key, val);
      const warn = isResourceWarn(key, val);
      const cls = [
        'res-cell',
        `res-${key}`,
        danger ? 'is-danger' : '',
        warn ? 'is-warn' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const barFill = el('div', { className: 'res-bar-fill' });
      barFill.style.width = `${Math.max(0, Math.min(100, val))}%`;

      resGrid.appendChild(
        el('div', { className: cls }, [
          el('div', { className: 'res-head' }, [
            el('span', { className: 'res-name', text: metaInfo.label }),
            el('span', { className: 'res-code', text: metaInfo.code }),
          ]),
          el('div', { className: 'res-val-row' }, [
            el('span', { className: 'res-val', text: String(val) }),
          ]),
          el('div', { className: 'res-bar' }, [barFill]),
        ]),
      );
    }

    const hudChildren = [topRow];
    if (badges.length > 0) {
      hudChildren.push(el('div', { className: 'status-badges' }, badges));
    }
    hudChildren.push(resGrid);

    return el('header', { className: 'hud' }, hudChildren);
  }

  function renderMenu(savedRun, meta, memoryMode) {
    const hasResumableSave =
      savedRun &&
      savedRun.phase !== PHASES.MENU &&
      savedRun.phase !== PHASES.ENDING;

    const btnNodes = [];
    if (hasResumableSave) {
      const resumeDay =
        savedRun.phase === PHASES.SETTLEMENT && savedRun.lastSettlementLog
          ? savedRun.lastSettlementLog.day
          : savedRun.day;
      btnNodes.push(
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: `평가 이어하기 (DAY ${resumeDay} / ${MAX_DAYS})`,
          onClick: () => actions.resumeGame(),
        }),
      );
    }

    btnNodes.push(
      el('button', {
        type: 'button',
        className: hasResumableSave ? 'btn btn-secondary' : 'btn btn-primary',
        text: hasResumableSave ? '새 평가 시작 (현재 기록 덮어쓰기)' : '14일 평가 시작',
        onClick: () => actions.startNewGame(),
      }),
    );

    const subGrid = el('div', { className: 'menu-sub-grid' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: '관제 지침 (안내)',
        onClick: () => actions.openModal('tutorial'),
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: `도감 (${meta.unlockedRecords.length}/${records.length})`,
        onClick: () => actions.openModal('codex'),
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: `엔딩 기록 (${meta.unlockedEndings.length}/${endings.length})`,
        onClick: () => actions.openModal('endings'),
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: '단말기 설정',
        onClick: () => actions.openModal('settings'),
      }),
    ]);

    const cardChildren = [
      createHexEmblem('menu-emblem'),
      el('div', { className: 'menu-kicker', text: 'BEEKEEPER CENTRAL CONTROL · HIVE-017' }),
      el('h1', { className: 'menu-title', text: 'BEEKEEPER : HIVE CONTROL' }),
      el('p', { className: 'menu-subtitle', text: '비키퍼 : 하이브 관제실 — 14일 생존 관리 단말기' }),
    ];

    if (memoryMode) {
      cardChildren.push(
        el('span', { className: 'badge badge-teal', text: '[임시 세션 — 로컬 저장 미지원 환경]' }),
      );
    }

    cardChildren.push(
      el('blockquote', {
        className: 'menu-quote',
        text: '"당신은 하이브를 지키는 관리자다. 그러나 하이브를 지켜 주는 조직은 매일 당신의 보호 대상에게 대가를 요구한다."',
      }),
      el('div', { className: 'menu-buttons' }, btnNodes),
      subGrid,
      el('div', { className: 'menu-stats' }, [
        el('span', { text: `완료 평가: ${meta.completedRuns}회` }),
        el('span', { text: `엔딩 달성: ${meta.unlockedEndings.length}/${endings.length}` }),
        el('span', { text: `도감 해금: ${meta.unlockedRecords.length}/${records.length}` }),
      ]),
    );

    return el('main', { className: 'main-stage' }, [
      el('section', { className: 'terminal-card menu-hero' }, cardChildren),
    ]);
  }

  function renderEventView(state) {
    const ev = eventMap.get(state.currentEventId);
    if (!ev) {
      return el('main', { className: 'main-stage' }, [
        el('section', { className: 'terminal-card' }, [
          el('p', { text: '사건 데이터를 불러오지 못했습니다. 메뉴로 돌아가 새 평가를 시작하세요.' }),
        ]),
      ]);
    }

    const choiceNodes = ev.choices.map((choice, idx) => {
      const avail = getChoiceAvailability(state, choice);
      const tags = [];

      if (choice.costs && typeof choice.costs === 'object') {
        for (const [resKey, costVal] of Object.entries(choice.costs)) {
          if (costVal > 0) {
            const meta = RESOURCE_META[resKey];
            tags.push(
              el('span', {
                className: 'cost-tag',
                text: `비용: ${meta ? meta.label : resKey} ${costVal}`,
              }),
            );
          }
        }
      }

      if (!avail.available) {
        for (const reason of avail.reasons) {
          tags.push(el('span', { className: 'lock-reason', text: `불가: ${reason}` }));
        }
      }

      const btn = el(
        'button',
        {
          type: 'button',
          className: 'choice-btn',
          disabled: !avail.available,
          'data-choice-id': choice.id,
          onMouseEnter: () => {
            if (avail.available) actions.onHover();
          },
          onClick: () => {
            if (!avail.available) return;
            withInputLock(() => actions.selectChoice(choice.id));
          },
        },
        [
          el('div', { className: 'choice-top' }, [
            el('span', { className: 'key-cap', text: String(idx + 1) }),
            el('span', { className: 'choice-label', text: `${choice.id}. ${choice.label}` }),
          ]),
          tags.length > 0 ? el('div', { className: 'choice-tags' }, tags) : null,
        ],
      );
      return btn;
    });

    const card = el('section', { className: 'terminal-card' }, [
      el('div', { className: 'event-meta' }, [
        el('span', { className: 'sender-tag', text: `발신: ${ev.sender}` }),
        el('div', { className: 'event-code-group' }, [
          el('span', { className: 'cat-pill', text: CATEGORY_LABELS[ev.category] || ev.category }),
          el('span', { text: ev.id }),
        ]),
      ]),
      el('h2', { className: 'event-title', text: ev.title }),
      el('p', { className: 'event-body', text: ev.body }),
      el('div', { className: 'choice-list' }, choiceNodes),
      el('div', { className: 'keyboard-hint', text: '단축키: [1] [2] [3] 선택' }),
    ]);

    return el('main', { className: 'main-stage' }, [card]);
  }

  function renderResultView(state) {
    const snap = state.lastChoiceSnapshot;
    if (!snap) {
      return renderEventView(state);
    }

    const deltaNodes = [];
    for (const key of RESOURCE_KEYS) {
      const delta = snap.deltas[key];
      if (!delta) continue;
      const meta = RESOURCE_META[key];
      const isGood = meta.higherIsBetter ? delta > 0 : delta < 0;
      deltaNodes.push(
        el('span', {
          className: `delta-chip ${isGood ? 'is-good' : 'is-bad'}`,
          text: `${meta.label} ${formatSigned(delta)}`,
        }),
      );
    }
    if (deltaNodes.length === 0) {
      deltaNodes.push(el('span', { className: 'delta-chip is-neutral', text: '자원 변동 없음' }));
    }

    const bodyNodes = [
      el('div', { className: 'event-meta' }, [
        el('span', { className: 'sender-tag', text: `결정 집행 · ${snap.sender}` }),
        el('div', { className: 'event-code-group' }, [
          el('span', { className: 'cat-pill', text: `선택 ${snap.choiceId}` }),
          el('span', { text: snap.eventId }),
        ]),
      ]),
      el('h2', { className: 'event-title', text: `${snap.eventTitle} — ${snap.choiceLabel}` }),
      el('p', { className: 'event-body', text: snap.resultText }),
      el('div', { className: 'delta-strip' }, deltaNodes),
    ];

    if (snap.newlyUnlockedRecords && snap.newlyUnlockedRecords.length > 0) {
      for (const recId of snap.newlyUnlockedRecords) {
        const rec = recordMap.get(recId);
        bodyNodes.push(
          el('div', { className: 'unlock-banner' }, [
            el('span', {
              className: 'unlock-banner-text',
              text: `도감 기록 해금: [${recId}] ${rec ? rec.title : ''}`,
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-secondary',
              text: '기록 열람',
              onClick: () => actions.openModal('codex'),
            }),
          ]),
        );
      }
    }

    bodyNodes.push(
      el('div', { className: 'card-footer-actions' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: `DAY ${snap.day} 일일 정산 진행`,
          onClick: () => withInputLock(() => actions.proceedToSettlement()),
        }),
      ]),
      el('div', { className: 'keyboard-hint', text: '단축키: [Enter] 또는 [Space] 다음 단계' }),
    );

    return el('main', { className: 'main-stage' }, [
      el('section', { className: 'terminal-card' }, bodyNodes),
    ]);
  }

  function renderSettlementView(state) {
    const log = state.lastSettlementLog;
    if (!log) {
      return renderEventView(state);
    }

    const rows = [
      el('div', { className: 'ledger-row' }, [
        el('div', {}, [
          el('span', { className: 'ledger-label', text: '기본 생산' }),
          el('span', {
            className: 'ledger-sub',
            text: `가동 인력 ${log.beforeResources.workforce} 기준 (식량 W/14 · 자재 W/9)`,
          }),
        ]),
        el('span', {
          className: 'ledger-val',
          text: `식량 ${formatSigned(log.production.food)} · 자재 ${formatSigned(log.production.material)}`,
        }),
      ]),
      el('div', { className: `ledger-row${log.support.active ? '' : ' is-warn'}` }, [
        el('div', {}, [
          el('span', { className: 'ledger-label', text: '중앙 보호 지원' }),
          el('span', {
            className: 'ledger-sub',
            text: log.support.active
              ? '감시도 60 미만 유지 — 정기 보급 수령'
              : '감시도 60 이상 도달 — 보호 지원 중단',
          }),
        ]),
        el('span', {
          className: 'ledger-val',
          text: log.support.active
            ? `식량 +${log.support.food} · 자재 +${log.support.material}`
            : '지원 없음 (0)',
        }),
      ]),
      el('div', { className: 'ledger-row' }, [
        el('div', {}, [
          el('span', { className: 'ledger-label', text: '일일 식량 소비' }),
          el('span', { className: 'ledger-sub', text: '하이브 거주민 기초 배급 소모' }),
        ]),
        el('span', { className: 'ledger-val', text: `식량 ${log.consumption.food}` }),
      ]),
    ];

    if (log.starvation) {
      rows.push(
        el('div', { className: 'ledger-row is-alert' }, [
          el('div', {}, [
            el('span', { className: 'ledger-label', text: '기아 페널티 발생' }),
            el('span', { className: 'ledger-sub', text: '식량이 0에 도달하여 인력과 신뢰가 급락했습니다.' }),
          ]),
          el('span', {
            className: 'ledger-val',
            text: `인력 ${log.starvation.workforceDelta} · 신뢰 ${log.starvation.trustDelta}`,
          }),
        ]),
      );
    }

    if (log.quota) {
      rows.push(
        el('div', { className: `ledger-row ${log.quota.paid ? 'is-success' : 'is-alert'}` }, [
          el('div', {}, [
            el('span', {
              className: 'ledger-label',
              text: log.quota.paid
                ? `정기 할당량 납부 완료 (요구 자재 ${log.quota.required})`
                : `정기 할당량 납부 실패 (요구 자재 ${log.quota.required})`,
            }),
            el('span', {
              className: 'ledger-sub',
              text: log.quota.paid
                ? `누적 납부 성공 ${state.paidCount}회`
                : `자재 전량 압수 · 누적 미납 ${state.missedQuota}/3회`,
            }),
          ]),
          el('span', {
            className: 'ledger-val',
            text: log.quota.paid
              ? `자재 ${log.quota.materialDelta} · 감시도 ${log.quota.scrutinyDelta}`
              : `자재 0 · 감시도 +${log.quota.scrutinyDelta} · 신뢰 ${log.quota.trustDelta}`,
          }),
        ]),
      );
    }

    if (log.protectionPenalty) {
      rows.push(
        el('div', { className: 'ledger-row is-alert' }, [
          el('div', {}, [
            el('span', { className: 'ledger-label', text: '보호망 손상 피해' }),
            el('span', { className: 'ledger-sub', text: '손상된 외곽 차폐막으로 인해 지속 피해 발생' }),
          ]),
          el('span', { className: 'ledger-val', text: `인력 ${log.protectionPenalty.workforceDelta}` }),
        ]),
      );
    }

    const endingTriggered = Boolean(log.endingId);
    const endingData = log.endingId ? endingMap.get(log.endingId) : null;
    const isFailure = endingData?.type === 'failure';

    if (endingTriggered && endingData) {
      rows.push(
        el('div', { className: `ledger-row ${isFailure ? 'is-alert' : 'is-success'}` }, [
          el('div', {}, [
            el('span', {
              className: 'ledger-label',
              text: isFailure ? '긴급 종료 조건 감지' : '14일 정기 평가 완료',
            }),
            el('span', {
              className: 'ledger-sub',
              text: `최종 판정 수신됨: ${endingData.title}`,
            }),
          ]),
          el('span', { className: 'ledger-val', text: endingData.code }),
        ]),
      );
    }

    const nextBtnLabel = endingTriggered
      ? '최종 평가 판정 확인'
      : `DAY ${String(log.nextDay).padStart(2, '0')} 관제 시작`;

    const cardClass = endingTriggered
      ? isFailure
        ? 'terminal-card card-danger'
        : 'terminal-card card-good'
      : 'terminal-card';

    return el('main', { className: 'main-stage' }, [
      el('section', { className: cardClass }, [
        el('div', { className: 'event-meta' }, [
          el('span', { className: 'sender-tag', text: `DAY ${String(log.day).padStart(2, '0')} 일일 정산 보고서` }),
          el('div', { className: 'event-code-group' }, [
            el('span', { className: 'cat-pill', text: `납부 ${state.paidCount}회` }),
            el('span', { text: `미납 ${state.missedQuota}회` }),
          ]),
        ]),
        el('div', { className: 'ledger' }, rows),
        el('div', { className: 'card-footer-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: nextBtnLabel,
            onClick: () => withInputLock(() => actions.proceedFromSettlement()),
          }),
        ]),
        el('div', { className: 'keyboard-hint', text: '단축키: [Enter] 또는 [Space] 다음 날 진행' }),
      ]),
    ]);
  }

  function renderEndingView(state, meta) {
    const ending = endingMap.get(state.endingId) || endings[endings.length - 1];
    const isFailure = ending.type === 'failure';
    const survivedDays = state.lastSettlementLog?.day || state.day;

    const cardClass = isFailure ? 'terminal-card card-danger' : 'terminal-card card-good';

    const statsGrid = el('div', { className: 'summary-stats-grid' }, [
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '생존 / 평가 일수' }),
        el('div', { className: 'stat-value', text: `${survivedDays}일 / ${MAX_DAYS}일` }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '할당량 납부 실적' }),
        el('div', { className: 'stat-value', text: `성공 ${state.paidCount}회 · 미납 ${state.missedQuota}회` }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '최종 자원 (F/M/W/T/S)' }),
        el('div', {
          className: 'stat-value',
          text: `${state.resources.food} / ${state.resources.material} / ${state.resources.workforce} / ${state.resources.trust} / ${state.resources.scrutiny}`,
        }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '엔딩 수집 · 도감' }),
        el('div', {
          className: 'stat-value',
          text: `엔딩 ${meta.unlockedEndings.length}/${endings.length} · 도감 ${meta.unlockedRecords.length}/${records.length}`,
        }),
      ]),
    ]);

    return el('main', { className: 'main-stage' }, [
      el('section', { className: cardClass }, [
        el('div', {
          className: `ending-code${isFailure ? ' is-failure' : ''}`,
          text: `${ending.code} · ${isFailure ? '평가 실패' : '생존 달성'}`,
        }),
        el('h2', { className: 'ending-title', text: ending.title }),
        el('p', { className: 'ending-subtitle', text: ending.subtitle }),
        el('p', { className: 'ending-summary', text: ending.summary }),
        el('p', { className: 'ending-epilogue', text: ending.epilogue }),
        statsGrid,
        el('div', { className: 'card-footer-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            text: '플레이 결과 요약 복사',
            onClick: () => actions.copySummary(buildResultSummaryText(state, ending, records.length)),
          }),
          el('div', { className: 'ending-actions-row' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-primary',
              text: '새 평가 시작',
              onClick: () => actions.startNewGame(),
            }),
            el('button', {
              type: 'button',
              className: 'btn',
              text: '메인 단말기로',
              onClick: () => actions.goToMenu(),
            }),
          ]),
        ]),
      ]),
    ]);
  }

  function renderModal(activeModal, meta, corruptInfo) {
    modalRoot.replaceChildren();
    if (!activeModal) return;

    let title = '';
    const bodyChildren = [];
    const footerChildren = [];

    if (activeModal === 'tutorial') {
      title = 'HIVE-017 관제 지침 (튜토리얼)';
      bodyChildren.push(
        el('p', {
          className: 'record-body',
          text: '당신은 외곽 중계 하이브(HIVE-017)의 신규 관리자입니다. 14일간의 정기 평가 동안 5개 자원을 유지하고 정기 자재 할당량을 납부하여 하이브의 운명을 결정하세요.',
        }),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '5개 핵심 자원 (0~100)' }),
          el('p', {
            className: 'record-body',
            text: '식량(F): 매일 6 소모, 0 도달 시 기아 페널티(인력 -10, 신뢰 -8). 자재(M): 할당량 납부 및 설비 보수에 사용. 인력(W): 매일 식량(W/14)·자재(W/9) 생산, 0 도달 시 붕괴. 주민 신뢰(T): 0 도달 시 내부 봉기. 감시도(S): 낮을수록 유리. 60 이상 시 중앙 보호 지원 중단, 100 도달 시 중앙 접수.',
          }),
        ]),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '정기 자재 할당량 일정 (3회 미납 시 중앙 접수)' }),
          el('table', { className: 'quota-table-mini' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: '납부일' }),
                ...Object.keys(QUOTA_TABLE).map((d) => el('th', { text: `${d}일차` })),
              ]),
            ]),
            el('tbody', {}, [
              el('tr', {}, [
                el('td', { text: '요구 자재(M)' }),
                ...Object.values(QUOTA_TABLE).map((amt) => el('td', { text: String(amt) })),
              ]),
            ]),
          ]),
        ]),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '조작 안내' }),
          el('p', {
            className: 'record-body',
            text: '버튼 클릭/터치 또는 PC 키보드 [1][2][3]으로 선택하고, [Enter] 또는 [Space]로 정산과 다음 날을 진행합니다. 모든 진행 상태는 자동으로 로컬 저장됩니다.',
          }),
        ]),
      );
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: '확인',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'codex') {
      title = `기밀 도감 기록 (${meta.unlockedRecords.length}/${records.length})`;
      for (const rec of records) {
        const unlocked = meta.unlockedRecords.includes(rec.id);
        bodyChildren.push(
          el('article', { className: `record-item${unlocked ? '' : ' is-locked'}` }, [
            el('div', { className: 'record-head' }, [
              el('span', { className: 'record-title', text: unlocked ? `${rec.id} · ${rec.title}` : `${rec.id} · [기밀 잠금]` }),
              el('span', { className: 'record-code', text: unlocked ? rec.code : 'LOCKED' }),
            ]),
            el('p', {
              className: 'record-body',
              text: unlocked ? rec.body : '관련 사건을 경험하면 이 문서의 열람 권한이 해금됩니다.',
            }),
          ]),
        );
      }
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: '닫기',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'endings') {
      title = `엔딩 아카이브 (${meta.unlockedEndings.length}/${endings.length})`;
      for (const end of endings) {
        const unlocked = meta.unlockedEndings.includes(end.id);
        bodyChildren.push(
          el('article', { className: `record-item${unlocked ? '' : ' is-locked'}` }, [
            el('div', { className: 'record-head' }, [
              el('span', {
                className: 'record-title',
                text: unlocked ? `${end.title} (${end.type === 'survival' ? '생존' : '실패'})` : '[미발견 엔딩]',
              }),
              el('span', { className: 'record-code', text: end.code }),
            ]),
            el('p', {
              className: 'record-body',
              text: unlocked ? end.summary : '특정 조건으로 평가를 마치면 기록이 해금됩니다.',
            }),
          ]),
        );
      }
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: '닫기',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'settings') {
      title = '단말기 설정';
      const volSlider = el('input', {
        type: 'range',
        min: 0,
        max: 100,
        value: Math.round(meta.settings.volume * 100),
      });
      volSlider.value = String(Math.round(meta.settings.volume * 100));
      volSlider.addEventListener('input', () => {
        actions.setVolume(Number(volSlider.value) / 100);
      });

      bodyChildren.push(
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: '효과음 출력' }),
            el('div', { className: 'setting-sub', text: 'Web Audio API 신스 효과음 켜기/끄기' }),
          ]),
          el('button', {
            type: 'button',
            className: `btn btn-sm ${meta.settings.muted ? '' : 'btn-secondary'}`,
            text: meta.settings.muted ? '음소거됨' : '켜짐',
            onClick: () => actions.toggleMute(),
          }),
        ]),
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: `효과음 볼륨 (${Math.round(meta.settings.volume * 100)}%)` }),
          ]),
          volSlider,
        ]),
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: 'CRT 스캔라인 연출' }),
            el('div', { className: 'setting-sub', text: '화면 미세 주사선 필터' }),
          ]),
          el('button', {
            type: 'button',
            className: `btn btn-sm ${meta.settings.crtEnabled ? 'btn-secondary' : ''}`,
            text: meta.settings.crtEnabled ? '켜짐' : '꺼짐',
            onClick: () => actions.toggleCrt(),
          }),
        ]),
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: '진행 중인 평가 초기화' }),
            el('div', { className: 'setting-sub', text: '도감·엔딩 기록은 유지되고 현재 판만 초기화됩니다.' }),
          ]),
          el('button', {
            type: 'button',
            className: 'btn btn-sm btn-danger',
            text: '진행 초기화',
            onClick: () => actions.resetCurrentSave(),
          }),
        ]),
      );
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: '닫기',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'corrupted') {
      title = '저장 데이터 오류 감지';
      bodyChildren.push(
        el('p', {
          className: 'record-body',
          text: corruptInfo?.reason || '저장된 진행 데이터를 읽는 중 오류가 발생했습니다.',
        }),
        el('p', {
          className: 'record-body',
          text: '안전을 위해 손상된 데이터는 자동으로 삭제되지 않았습니다. 초기화를 확인하면 기존 진행 기록을 비우고 새로 시작할 수 있습니다.',
        }),
      );
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: '유지하고 닫기',
          onClick: () => actions.closeModal(),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-danger',
          text: '손상된 저장 초기화',
          onClick: () => actions.confirmResetCorrupted(),
        }),
      );
    }

    const closeBtn = el('button', {
      type: 'button',
      className: 'icon-btn',
      text: '✕',
      'aria-label': '모달 닫기',
      onClick: () => actions.closeModal(),
    });

    const backdrop = el(
      'div',
      {
        className: 'modal-backdrop',
        role: 'dialog',
        'aria-modal': 'true',
        onClick: (e) => {
          if (e.target === backdrop) actions.closeModal();
        },
      },
      [
        el('div', { className: 'modal-box' }, [
          el('div', { className: 'modal-header' }, [
            el('h3', { className: 'modal-title', text: title }),
            closeBtn,
          ]),
          el('div', { className: 'modal-body' }, bodyChildren),
          el('div', { className: 'modal-footer' }, footerChildren),
        ]),
      ],
    );

    modalRoot.appendChild(backdrop);
  }

  function render({ state, savedRun, meta, memoryMode, activeModal, corruptInfo }) {
    applyGlobalEffects(state, meta);
    appRoot.replaceChildren();

    if (!state || state.phase === PHASES.MENU) {
      appRoot.appendChild(renderMenu(savedRun, meta, memoryMode));
    } else {
      appRoot.appendChild(renderHud(state, meta, memoryMode));
      if (state.phase === PHASES.EVENT) {
        appRoot.appendChild(renderEventView(state));
      } else if (state.phase === PHASES.RESULT) {
        appRoot.appendChild(renderResultView(state));
      } else if (state.phase === PHASES.SETTLEMENT) {
        appRoot.appendChild(renderSettlementView(state));
      } else if (state.phase === PHASES.ENDING) {
        appRoot.appendChild(renderEndingView(state, meta));
      }
    }

    renderModal(activeModal, meta, corruptInfo);
  }

  return {
    render,
    showToast,
    isLocked: () => inputLocked,
  };
}
