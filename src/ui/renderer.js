import {
  FLAG_KEYS,
  FLAG_LABELS,
  MAX_DAYS,
  PHASES,
  QUOTA_TABLE,
  RESOURCE_KEYS,
  RESOURCE_META,
  SHIFT_LABELS,
  SHIFTS_PER_DAY,
  WEEKLY_REPORT_DAYS,
} from '../core/constants.js';
import { getChoiceAvailability, getNextQuotaInfo } from '../core/engine.js';
import { DEFAULT_MANAGER_TITLE } from '../infra/storage.js';

const CATEGORY_LABELS = {
  order: '관제 명령',
  resident: '주민 사안',
  facility: '설비 점검',
  external: '외부 변수',
  info: '정보 통신',
  narrative: '핵심 평가',
};

const PHASE_LABELS = {
  [PHASES.MENU]: 'STANDBY',
  [PHASES.EVENT]: 'INCOMING FEED',
  [PHASES.RESULT]: 'ACTION LOG',
  [PHASES.SETTLEMENT]: 'AUDIT REPORT',
  [PHASES.ENDING]: 'FINAL VERDICT',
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

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function createHexEmblem(className) {
  const svg = svgEl('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true', class: className });
  svg.append(
    svgEl('polygon', {
      points: '32,4 56,18 56,46 32,60 8,46 8,18',
      fill: '#1A1D21',
      stroke: '#E5A93B',
      'stroke-width': '3',
    }),
    svgEl('polygon', {
      points: '32,14 47,23 47,41 32,50 17,41 17,23',
      fill: 'none',
      stroke: '#6B8E9B',
      'stroke-width': '2',
    }),
    svgEl('polygon', {
      points: '32,23 40,28 40,36 32,41 24,36 24,28',
      fill: '#E5A93B',
    }),
    svgEl('circle', { cx: '32', cy: '32', r: '2.6', fill: '#111315' }),
  );
  return svg;
}

function createResourceIcon(key) {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    class: 'res-svg',
  });

  if (key === 'food') {
    svg.append(
      svgEl('path', { d: 'M12 21V9' }),
      svgEl('path', { d: 'M12 13C8 13 5 10.5 5 6.5C9 6.5 12 9 12 13Z' }),
      svgEl('path', { d: 'M12 10C16 10 19 7.5 19 3.5C15 3.5 12 6 12 10Z' }),
      svgEl('path', { d: 'M8 21h8' }),
    );
  } else if (key === 'material') {
    svg.append(
      svgEl('polygon', { points: '12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5' }),
      svgEl('polyline', { points: '4,7.5 12,12 20,7.5' }),
      svgEl('line', { x1: '12', y1: '12', x2: '12', y2: '21' }),
    );
  } else if (key === 'workforce') {
    svg.append(
      svgEl('circle', { cx: '9', cy: '8', r: '3.2' }),
      svgEl('path', { d: 'M3.5 19.5c0-3.2 2.5-5.5 5.5-5.5s5.5 2.3 5.5 5.5' }),
      svgEl('circle', { cx: '16.5', cy: '9.5', r: '2.3' }),
      svgEl('path', { d: 'M16.5 14c2.2 0 4 1.6 4 4.2' }),
    );
  } else if (key === 'trust') {
    svg.append(
      svgEl('path', { d: 'M12 3l7 3v5.5c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.5V6l7-3z' }),
      svgEl('polyline', { points: '9,12 11.2,14.2 15.5,9.8' }),
    );
  } else if (key === 'scrutiny') {
    // 감시도: 붉은 네온 감시 렌즈 + 조준 십자 레티클
    svg.append(
      svgEl('path', { d: 'M2.5 12s3.6-5.8 9.5-5.8S21.5 12 21.5 12s-3.6 5.8-9.5 5.8S2.5 12 2.5 12z' }),
      svgEl('circle', { cx: '12', cy: '12', r: '3.2' }),
      svgEl('circle', { cx: '12', cy: '12', r: '1.2', fill: 'currentColor' }),
      svgEl('line', { x1: '12', y1: '2', x2: '12', y2: '4.3' }),
      svgEl('line', { x1: '12', y1: '19.7', x2: '12', y2: '22' }),
      svgEl('line', { x1: '1.5', y1: '12', x2: '3.4', y2: '12' }),
      svgEl('line', { x1: '20.6', y1: '12', x2: '22.5', y2: '12' }),
    );
  }
  return svg;
}

const RESOURCE_TOOLTIPS = Object.freeze({
  food: Object.freeze({
    title: '식량 (F)',
    desc: '매일 7씩 자동 소비됩니다. 0에 도달하면 기아 페널티(인력 -10, 신뢰 -8)가 발생합니다.',
  }),
  material: Object.freeze({
    title: '자재 (M)',
    desc: '정기 할당량 납부(3·6·9·12·14일)와 설비 보수에 쓰입니다. 3회 미납 시 중앙 접수됩니다.',
  }),
  workforce: Object.freeze({
    title: '인력 (W)',
    desc: '매일 식량(W/14)과 자재(W/9)를 생산합니다. 0에 도달하면 하이브가 붕괴합니다.',
  }),
  trust: Object.freeze({
    title: '주민 신뢰 (T)',
    desc: '거주민들의 지지와 결속력입니다. 0에 도달하면 내부 봉기가 일어나며, 독자 운용 엔딩에 필수입니다.',
  }),
  scrutiny: Object.freeze({
    title: '감시도 (S) · 위험 지표',
    desc: '낮을수록 유리! 60 이상이면 중앙 보호 지원이 중단되고, 100 도달 시 즉시 중앙 접수(패배)됩니다.',
  }),
});

function formatSigned(num) {
  return num > 0 ? `+${num}` : `${num}`;
}

/**
 * "자재 - 6" / "자재 + 6" 형태로 포맷하고 이득(녹색)/손실(적색) 분류
 */
function formatResourceChangeText(key, delta) {
  const meta = RESOURCE_META[key];
  const label = meta ? meta.label : key;
  const sign = delta > 0 ? '+' : '-';
  return `${label} ${sign} ${Math.abs(delta)}`;
}

function isFavorableDelta(key, delta) {
  const meta = RESOURCE_META[key];
  if (!meta) return delta > 0;
  return meta.higherIsBetter ? delta > 0 : delta < 0;
}

function buildDeltaBadges(deltasObj) {
  const gains = [];
  const losses = [];

  for (const key of RESOURCE_KEYS) {
    const val = deltasObj?.[key];
    if (!val) continue;
    const favorable = isFavorableDelta(key, val);
    const isScrutinyRise = key === 'scrutiny' && val > 0;
    const cls = isScrutinyRise
      ? 'choice-delta is-scrutiny-danger'
      : `choice-delta ${favorable ? 'is-gain' : 'is-loss'}`;
    const labelText = isScrutinyRise
      ? `⚠ ${formatResourceChangeText(key, val)}`
      : formatResourceChangeText(key, val);
    const chip = el('span', { className: cls, text: labelText });
    if (favorable) gains.push(chip);
    else losses.push(chip);
  }

  return [...gains, ...losses];
}

function getChoiceNetDeltas(choice) {
  const net = {};
  for (const key of RESOURCE_KEYS) {
    const cost = choice.costs?.[key] || 0;
    const eff = choice.effects?.[key] || 0;
    const total = eff - cost;
    if (total !== 0) {
      net[key] = total;
    }
  }
  return net;
}

function isResourceDanger(key, val) {
  if (key === 'scrutiny') return val >= 80;
  if (key === 'workforce' || key === 'trust') return val <= 20;
  if (key === 'food' || key === 'material') return val <= 10;
  return false;
}

function isResourceWarn(key, val) {
  if (key === 'scrutiny') return val >= 60 && val < 80;
  if (key === 'workforce' || key === 'trust') return val > 20 && val <= 35;
  if (key === 'food') return val > 10 && val <= 20;
  return false;
}

export function buildResultSummaryText(state, ending, recordsTotal, managerTitle) {
  const { food, material, workforce, trust, scrutiny } = state.resources;
  const survivedDays = state.lastSettlementLog?.day || state.day;
  const resultType = ending.type === 'survival' ? '생존 완료' : '관리 종료';
  const titleStr = managerTitle ? ` [${managerTitle}]` : '';
  return [
    `[BEEKEEPER : HIVE CONTROL — HIVE-017 평가 기록${titleStr}]`,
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
  achievements,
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
    }, 2800);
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

  function isDangerState(state) {
    const activeRun =
      state &&
      state.phase !== PHASES.MENU &&
      state.phase !== PHASES.ENDING;
    return Boolean(
      activeRun &&
        (state.resources.scrutiny >= 80 ||
          state.resources.workforce <= 20 ||
          state.resources.trust <= 20),
    );
  }

  function applyGlobalEffects(state, meta) {
    document.body.classList.toggle('crt-off', !meta.settings.crtEnabled);
    document.body.classList.toggle('danger-alert', isDangerState(state));
  }

  function wrapInMonitorFrame(state, screenChildren) {
    const danger = isDangerState(state);
    const isMenu = !state || state.phase === PHASES.MENU;
    const isEndingFail = state?.phase === PHASES.ENDING && endingMap.get(state.endingId)?.type === 'failure';
    const alertLedClass = danger || isEndingFail ? 'led-dot is-red' : 'led-dot';
    const linkLedClass = isMenu ? 'led-dot is-amber' : 'led-dot is-green';

    const topBezel = el('div', { className: 'monitor-bezel-top', 'aria-hidden': 'true' }, [
      el('div', { className: 'bezel-left-meta' }, [
        el('span', { className: 'bezel-screw' }),
        el('span', { className: 'bezel-unit-label', text: 'CONTROL ROOM // MONITOR-01' }),
        el('span', { text: 'SECTOR HIVE-017' }),
      ]),
      el('div', { className: 'bezel-leds' }, [
        el('span', { className: 'bezel-led-item' }, [el('span', { className: 'led-dot is-green' }), 'PWR']),
        el('span', { className: 'bezel-led-item' }, [el('span', { className: linkLedClass }), isMenu ? 'STBY' : 'UPLINK']),
        el('span', { className: 'bezel-led-item' }, [el('span', { className: alertLedClass }), 'ALERT']),
        el('span', { className: 'bezel-screw' }),
      ]),
    ]);

    const bottomBezel = el('div', { className: 'monitor-bezel-bottom', 'aria-hidden': 'true' }, [
      el('div', { className: 'bezel-left-meta' }, [
        el('span', { className: 'bezel-screw' }),
        el('span', { text: 'BEEKEEPER TERMINAL MK-IV' }),
      ]),
      el('div', { className: 'bezel-vent' }, [
        el('span'),
        el('span'),
        el('span'),
        el('span'),
        el('span'),
      ]),
      el('div', { className: 'bezel-left-meta' }, [
        el('span', { text: state?.seed ? `SEED #${state.seed}` : 'READY' }),
        el('span', { className: 'bezel-screw' }),
      ]),
    ]);

    return el('div', { className: 'monitor-chassis' }, [
      topBezel,
      el('div', { className: 'monitor-screen' }, screenChildren),
      bottomBezel,
    ]);
  }

  function renderTopBar(state, meta) {
    const displayDay =
      state.phase === PHASES.SETTLEMENT && state.lastSettlementLog
        ? state.lastSettlementLog.day
        : state.day;
    const nextQuota = getNextQuotaInfo(displayDay);

    const quotaText = nextQuota
      ? nextQuota.daysLeft === 0
        ? `오늘 납부: M ${nextQuota.amount}`
        : `D-${nextQuota.daysLeft} 납부(${nextQuota.day}일): M ${nextQuota.amount}`
      : '최종 평가일';

    const currentShift = state.shift || 1;
    const shiftPills =
      state.phase === PHASES.EVENT
        ? el(
            'div',
            { className: 'shift-pips', 'aria-label': `오늘 교대 진행 (${currentShift}/${SHIFTS_PER_DAY})` },
            [1, 2, 3].map((s) =>
              el('span', {
                className: `shift-pip${s < currentShift ? ' is-done' : ''}${s === currentShift ? ' is-active' : ''}`,
                text: SHIFT_LABELS[s],
              }),
            ),
          )
        : null;

    return el('header', { className: 'hud-topbar' }, [
      el('div', { className: 'hud-identity' }, [
        createHexEmblem('hud-logo'),
        el('div', { className: 'hud-day-block' }, [
          el('span', { className: 'hud-hive-code', text: 'HIVE-017' }),
          el('span', { className: 'hud-day', text: `DAY ${String(displayDay).padStart(2, '0')}/${MAX_DAYS}` }),
        ]),
        shiftPills,
        el('span', { className: 'manager-title-chip', text: `[${meta.selectedTitle || DEFAULT_MANAGER_TITLE}]` }),
        el('span', { className: 'hud-phase-pill', text: PHASE_LABELS[state.phase] || 'ACTIVE' }),
        el('span', {
          className: `hud-quota-chip${nextQuota && nextQuota.daysLeft === 0 ? ' is-today' : ''}`,
          text: quotaText,
        }),
      ]),
      el('div', { className: 'hud-actions' }, [
        el('button', {
          type: 'button',
          className: 'icon-btn is-restart',
          text: '다시시작',
          onClick: () => actions.openModal('restart'),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: `연대기 ${state.history.length}`,
          onClick: () => actions.openModal('chronicle'),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: `업적 ${(meta.unlockedAchievements || []).length}/${achievements.length}`,
          onClick: () => actions.openModal('achievements'),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: `도감 ${meta.unlockedRecords.length}/${records.length}`,
          onClick: () => actions.openModal('codex'),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: '지침',
          onClick: () => actions.openModal('tutorial'),
        }),
        el('button', {
          type: 'button',
          className: `icon-btn${meta.settings.muted ? '' : ' is-active'}`,
          text: meta.settings.muted ? '음소거' : '음성',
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
  }

  /**
   * 14일 진행 타임라인 바 (할당량 납부일 표시 포함)
   */
  function renderTimelineStrip(state) {
    const displayDay =
      state.phase === PHASES.SETTLEMENT && state.lastSettlementLog
        ? state.lastSettlementLog.day
        : state.day;

    const cells = [];
    for (let d = 1; d <= MAX_DAYS; d += 1) {
      const quota = QUOTA_TABLE[d];
      const isReportDay = WEEKLY_REPORT_DAYS.includes(d);
      const cls = [
        'tl-cell',
        d < displayDay ? 'is-past' : '',
        d === displayDay ? 'is-current' : '',
        quota ? 'is-quota' : '',
        isReportDay ? 'is-report-day' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const tipParts = [`${d}일차`];
      if (quota) tipParts.push(`할당량 자재 ${quota}`);
      if (isReportDay) tipParts.push(d === 7 ? '1주차 주간 보고서' : '2주차 최종 보고서');
      cells.push(
        el('div', {
          className: cls,
          title: tipParts.join(' · '),
          text: String(d).padStart(2, '0'),
        }),
      );
    }

    return el('div', { className: 'timeline-strip', 'aria-label': '14일 평가 진행 타임라인' }, cells);
  }

  function renderResourceSidebar(state, memoryMode) {
    const stackNodes = RESOURCE_KEYS.map((key) => {
      const metaInfo = RESOURCE_META[key];
      const val = state.resources[key];
      const danger = isResourceDanger(key, val);
      const warn = isResourceWarn(key, val);
      const cls = ['res-card', `res-${key}`, danger ? 'is-danger' : '', warn ? 'is-warn' : '']
        .filter(Boolean)
        .join(' ');

      const barFill = el('div', { className: 'res-bar-fill' });
      barFill.style.width = `${Math.max(0, Math.min(100, val))}%`;

      const tip = RESOURCE_TOOLTIPS[key];
      const tipId = `res-tip-${key}`;
      const codeText = key === 'scrutiny' ? 'SCRUTINY · 위험 지표' : `${key.toUpperCase()} · ${metaInfo.code}`;

      return el('div', { className: cls }, [
        el('div', { className: 'res-card-top' }, [
          el('div', { className: 'res-id-wrap' }, [
            el('div', { className: 'res-icon-wrap' }, [
              el(
                'span',
                {
                  className: 'res-icon-box',
                  tabindex: '0',
                  'aria-label': tip ? `${tip.title}: ${tip.desc}` : metaInfo.label,
                  'aria-describedby': tipId,
                },
                [createResourceIcon(key)],
              ),
              tip
                ? el('div', { id: tipId, className: 'res-tooltip', role: 'tooltip' }, [
                    el('span', { className: 'res-tooltip-title', text: tip.title }),
                    el('span', { className: 'res-tooltip-desc', text: tip.desc }),
                  ])
                : null,
            ]),
            el('div', { className: 'res-label-stack' }, [
              el('span', { className: 'res-name', text: metaInfo.label }),
              el('span', { className: 'res-code', text: codeText }),
            ]),
          ]),
          el('div', { className: 'res-val-group' }, [
            el('span', { className: 'res-val', text: String(val) }),
            el('span', { className: 'res-max', text: '/100' }),
          ]),
        ]),
        el('div', { className: 'res-bar' }, [barFill]),
      ]);
    });

    const supportActive = state.resources.scrutiny < 60;
    const shieldDamaged = Boolean(state.flags.protectionDamaged);

    const badges = [];
    if (memoryMode) {
      badges.push(el('span', { className: 'badge badge-teal', text: '[임시 세션]' }));
    }
    if (!supportActive) {
      badges.push(el('span', { className: 'badge badge-amber', text: '[보호 지원 중단]' }));
    }
    if (shieldDamaged) {
      badges.push(el('span', { className: 'badge badge-danger', text: '[보호망 손상 · W-3]' }));
    }
    if (state.missedQuota > 0) {
      badges.push(
        el('span', {
          className: 'badge badge-danger',
          text: `[할당량 미납 ${state.missedQuota}/3]`,
        }),
      );
    }

    // 활성 플래그/특성 (도시뮬 특성 태그 참고)
    const activeFlags = FLAG_KEYS.filter((k) => Boolean(state.flags?.[k]));
    const traitNodes = activeFlags.map((flagKey) => {
      const cls =
        flagKey === 'protectionDamaged'
          ? 'trait-pill is-danger'
          : flagKey === 'independenceReady' || flagKey === 'unionSupport' || flagKey === 'archiveFound'
            ? 'trait-pill is-good'
            : 'trait-pill';
      return el('span', { className: cls, text: FLAG_LABELS[flagKey] || flagKey });
    });

    const telemetrySection = el('div', { className: 'sidebar-telemetry' }, [
      el('div', { className: 'telemetry-mini-grid' }, [
        el('div', { className: 'tele-box' }, [
          el('div', { className: 'tele-k', text: '할당량 납부' }),
          el('div', {
            className: `tele-v ${state.missedQuota > 0 ? 'is-danger' : 'is-good'}`,
            text: `성공 ${state.paidCount} / 미납 ${state.missedQuota}`,
          }),
        ]),
        el('div', { className: 'tele-box' }, [
          el('div', { className: 'tele-k', text: '중앙 보호 지원' }),
          el('div', {
            className: `tele-v ${supportActive ? 'is-good' : 'is-warn'}`,
            text: supportActive ? 'ACTIVE (F+3 M+2)' : 'SUSPENDED',
          }),
        ]),
      ]),
      badges.length > 0 ? el('div', { className: 'status-badges' }, badges) : null,
      el('div', { className: 'sidebar-traits' }, [
        el('span', { className: 'sidebar-sublabel', text: '활성 상태 · 특성 (ACTIVE FLAGS)' }),
        traitNodes.length > 0
          ? el('div', { className: 'trait-pills' }, traitNodes)
          : el('span', { className: 'sidebar-sublabel', text: '특이 상태 없음' }),
      ]),
      el('div', { className: 'sidebar-seed-row' }, [
        el('span', { text: `SEED #${state.seed}` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '시드 복사',
          onClick: () => actions.copySeed(state.seed),
        }),
      ]),
    ]);

    return el(
      'aside',
      { className: 'resource-sidebar', role: 'status', 'aria-label': '보유 리소스 및 하이브 상태' },
      [
        el('div', { className: 'sidebar-header' }, [
          el('span', { className: 'sidebar-title', text: '보유 리소스 // TELEMETRY' }),
          el('span', { className: 'sidebar-live' }, [el('span', { className: 'led-dot is-green' }), 'LIVE']),
        ]),
        el('div', { className: 'resource-stack' }, stackNodes),
        telemetrySection,
      ],
    );
  }

  /**
   * 실시간 관제 연대기 로그 항목 생성 (도시뮬 연대기 참고)
   */
  function buildChronicleEntries(history, { newestFirst = true, limit = null } = {}) {
    if (!Array.isArray(history) || history.length === 0) {
      return [
        el('div', { className: 'chronicle-entry' }, [
          el('span', { className: 'chronicle-sub', text: '아직 기록된 관제 이력이 없습니다. 첫 명령을 선택하세요.' }),
        ]),
      ];
    }

    let list = newestFirst ? [...history].reverse() : [...history];
    if (typeof limit === 'number' && limit > 0) {
      list = list.slice(0, limit);
    }

    return list.map((item) => {
      const dayTag = `DAY ${String(item.day).padStart(2, '0')}`;
      if (item.type === 'settlement') {
        const notes = [];
        if (item.quotaPaid === true) notes.push(`할당량 납부 완료 (M ${item.quotaRequired})`);
        else if (item.quotaPaid === false) notes.push(`할당량 미납 경고 (M ${item.quotaRequired})`);
        if (item.starvation) notes.push('기아 페널티 발생');
        if (item.protectionDamaged) notes.push('보호망 손상 (인력 - 3)');
        if (!item.supportActive) notes.push('보호 지원 중단');
        if (notes.length === 0) notes.push('일일 정산 정상 완료');

        const isAlert = item.quotaPaid === false || item.starvation || item.protectionDamaged;
        const r = item.afterResources;
        const snapStr = r
          ? `잔고 F ${r.food} · M ${r.material} · W ${r.workforce} · T ${r.trust} · S ${r.scrutiny}`
          : '';

        return el('div', { className: `chronicle-entry is-settlement${isAlert ? ' is-alert' : ''}` }, [
          el('div', { className: 'chronicle-entry-top' }, [
            el('span', { className: 'chronicle-day', text: `${dayTag} // 정산 보고` }),
            el('span', { className: 'chronicle-sub', text: snapStr }),
          ]),
          el('span', { className: 'chronicle-text', text: notes.join(' · ') }),
        ]);
      }

      const deltaBadges = item.deltas ? buildDeltaBadges(item.deltas) : [];
      const shiftStr = item.shift && SHIFT_LABELS[item.shift] ? ` ${SHIFT_LABELS[item.shift]}` : '';
      return el('div', { className: 'chronicle-entry' }, [
        el('div', { className: 'chronicle-entry-top' }, [
          el('span', { className: 'chronicle-day', text: `${dayTag}${shiftStr} // ${item.eventId}` }),
          item.sender ? el('span', { className: 'chronicle-sub', text: item.sender }) : null,
        ]),
        el('span', {
          className: 'chronicle-text',
          text: `${item.eventTitle} → [${item.choiceId}] ${item.choiceLabel}`,
        }),
        deltaBadges.length > 0 ? el('div', { className: 'chronicle-deltas' }, deltaBadges) : null,
      ]);
    });
  }

  function renderChroniclePanel(state) {
    return el('section', { className: 'chronicle-panel', 'aria-label': '관제 연대기 로그' }, [
      el('div', { className: 'chronicle-head' }, [
        el('span', { text: `관제 연대기 // OPERATIONS LOG (${state.history.length}건)` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '전체 연대기',
          onClick: () => actions.openModal('chronicle'),
        }),
      ]),
      el('div', { className: 'chronicle-list' }, buildChronicleEntries(state.history, { newestFirst: true, limit: 8 })),
    ]);
  }

  function renderMenu(savedRun, meta, memoryMode, seedInputValue) {
    const hasResumableSave =
      savedRun &&
      savedRun.phase !== PHASES.MENU &&
      savedRun.phase !== PHASES.ENDING;

    const seedInput = el('input', {
      type: 'text',
      className: 'seed-input',
      placeholder: '시드 입력 (숫자/문자, 비우면 무작위)',
      'aria-label': '평가 시드 입력',
    });
    seedInput.value = seedInputValue || '';
    seedInput.addEventListener('input', () => {
      actions.setSeedInput(seedInput.value);
    });

    const seedBox = el('div', { className: 'seed-box' }, [
      el('span', { className: 'seed-box-label', text: '평가 시드 설정 // LIFE SEED (같은 시드로 동일 사건 재도전 가능)' }),
      el('div', { className: 'seed-input-row' }, [
        seedInput,
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-secondary',
          text: '랜덤 시드',
          onClick: () => actions.randomizeSeedInput(),
        }),
      ]),
    ]);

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
          text: `관제 세션 이어하기 (DAY ${resumeDay} / ${MAX_DAYS})`,
          onClick: () => actions.resumeGame(),
        }),
      );
    }

    btnNodes.push(
      el('button', {
        type: 'button',
        className: hasResumableSave ? 'btn btn-secondary' : 'btn btn-primary',
        text: hasResumableSave ? '새 평가 시작 (현재 기록 덮어쓰기)' : '14일 관제 평가 시작',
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
        text: `업적 · 칭호 (${(meta.unlockedAchievements || []).length}/${achievements.length})`,
        onClick: () => actions.openModal('achievements'),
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
    ]);

    const cardChildren = [
      createHexEmblem('menu-emblem'),
      el('div', { className: 'menu-kicker', text: `ADMIN-017 · [${meta.selectedTitle || DEFAULT_MANAGER_TITLE}]` }),
      el('h1', { className: 'menu-title', text: 'BEEKEEPER : HIVE CONTROL' }),
      el('p', { className: 'menu-subtitle', text: '비키퍼 : 하이브 관제실 — HIVE-017 상황실 단말기' }),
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
      seedBox,
      el('div', { className: 'menu-buttons' }, btnNodes),
      subGrid,
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        style: 'width: 100%; max-width: 400px;',
        text: '단말기 설정 (CRT · 사운드 · 초기화)',
        onClick: () => actions.openModal('settings'),
      }),
      el('div', { className: 'menu-stats' }, [
        el('span', { text: `완료 평가: ${meta.completedRuns}회` }),
        el('span', { text: `엔딩: ${meta.unlockedEndings.length}/${endings.length}` }),
        el('span', { text: `업적: ${(meta.unlockedAchievements || []).length}/${achievements.length}` }),
        el('span', { text: `도감: ${meta.unlockedRecords.length}/${records.length}` }),
      ]),
    );

    return el('main', { className: 'main-stage is-centered' }, [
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
      const netDeltas = getChoiceNetDeltas(choice);
      const deltaChips = buildDeltaBadges(netDeltas);

      if (choice.setFlags?.protectionDamaged === true) {
        deltaChips.push(el('span', { className: 'choice-delta is-loss', text: '보호망 손상' }));
      } else if (choice.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) {
        deltaChips.push(el('span', { className: 'choice-delta is-gain', text: '보호망 복구' }));
      }

      if (choice.setFlags?.independenceReady) {
        deltaChips.push(el('span', { className: 'choice-delta is-gain', text: '독립 설비 준비' }));
      }

      if (!avail.available) {
        for (const reason of avail.reasons) {
          deltaChips.push(el('span', { className: 'lock-reason', text: `불가: ${reason}` }));
        }
      }

      return el(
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
          deltaChips.length > 0 ? el('div', { className: 'choice-delta-group' }, deltaChips) : null,
        ],
      );
    });

    const shiftNum = state.shift || 1;
    const shiftLabel = SHIFT_LABELS[shiftNum] || `${shiftNum}교대`;
    const weekNum = state.day <= 7 ? 1 : 2;

    // 직전 선택 결과 비차단 피드백 배너 (별도 결과 화면 없이 즉시 확인)
    let feedbackStrip = null;
    if (state.lastChoiceSnapshot) {
      const snap = state.lastChoiceSnapshot;
      const snapShiftLabel = SHIFT_LABELS[snap.shift] || '';
      const snapDeltas = buildDeltaBadges(snap.deltas);
      const stripChildren = [
        el('div', { className: 'feedback-strip-top' }, [
          el('span', {
            className: 'feedback-strip-tag',
            text: `직전 집행 · DAY ${String(snap.day).padStart(2, '0')} ${snapShiftLabel} · ${snap.eventTitle} [${snap.choiceId}]`,
          }),
          snapDeltas.length > 0 ? el('div', { className: 'feedback-strip-deltas' }, snapDeltas) : null,
        ]),
        el('p', { className: 'feedback-strip-body', text: snap.resultText }),
      ];

      if (snap.newlyUnlockedRecords && snap.newlyUnlockedRecords.length > 0) {
        const recId = snap.newlyUnlockedRecords[0];
        const rec = recordMap.get(recId);
        stripChildren.push(
          el('div', { className: 'feedback-unlock-row' }, [
            el('span', { text: `기밀 도감 해금: [${recId}] ${rec ? rec.title : ''}` }),
            el('button', {
              type: 'button',
              className: 'sidebar-seed-copy',
              text: '기록 열람',
              onClick: () => actions.openModal('codex'),
            }),
          ]),
        );
      }

      if (state.lastDailySummary) {
        const ds = state.lastDailySummary;
        const autoParts = [`DAY ${String(ds.day).padStart(2, '0')} 자정 자동 정산`];
        autoParts.push(`생산 F+${ds.foodProd}/M+${ds.matProd}`);
        autoParts.push(ds.supportActive ? '지원 F+3/M+2' : '지원 중단');
        if (ds.quota) {
          autoParts.push(
            ds.quota.paid
              ? `할당량(M ${ds.quota.required}) 완납`
              : `할당량(M ${ds.quota.required}) 미납!`,
          );
        }
        if (ds.starvation) autoParts.push('기아 페널티 발생');
        if (ds.protectionDamaged) autoParts.push('보호망 손상 W-3');

        const isDailyWarn = ds.starvation || ds.protectionDamaged || (ds.quota && !ds.quota.paid);
        stripChildren.push(
          el('div', {
            className: `feedback-daily-pill${isDailyWarn ? ' is-warn' : ''}`,
            text: autoParts.join(' · '),
          }),
        );
      }

      feedbackStrip = el('section', { className: 'last-action-strip', 'aria-live': 'polite' }, stripChildren);
    }

    const card = el('section', { className: 'terminal-card' }, [
      el('div', { className: 'feed-header-strip' }, [
        el('span', {
          text: `WEEK ${weekNum} · DAY ${String(state.day).padStart(2, '0')} · ${shiftLabel} 교대 (${shiftNum}/${SHIFTS_PER_DAY})`,
        }),
        el('span', { text: `PKT-${ev.id}` }),
      ]),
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
      el('div', {
        className: 'keyboard-hint',
        text: '단축키: [1] [2] [3] 논스톱 선택 · 7일차/14일차 종료 시 주간 기밀 보고서 발행',
      }),
    ]);

    return el('main', { className: 'main-stage' }, [feedbackStrip, card, renderChroniclePanel(state)]);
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
      const isGood = isFavorableDelta(key, delta);
      const isScrutinyRise = key === 'scrutiny' && delta > 0;
      const cls = isScrutinyRise
        ? 'delta-chip is-scrutiny-danger'
        : `delta-chip ${isGood ? 'is-good' : 'is-bad'}`;
      const text = isScrutinyRise
        ? `⚠ ${formatResourceChangeText(key, delta)}`
        : formatResourceChangeText(key, delta);
      deltaNodes.push(el('span', { className: cls, text }));
    }
    if (deltaNodes.length === 0) {
      deltaNodes.push(el('span', { className: 'delta-chip is-neutral', text: '자원 변동 없음' }));
    }

    const bodyNodes = [
      el('div', { className: 'feed-header-strip' }, [
        el('span', { text: `COMMAND EXECUTED // DAY ${String(snap.day).padStart(2, '0')}` }),
        el('span', { text: `REF-${snap.eventId}-${snap.choiceId}` }),
      ]),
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
              text: `기밀 도감 해금: [${recId}] ${rec ? rec.title : ''}`,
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
          text: `DAY ${String(snap.day).padStart(2, '0')} 일일 정산 보고서 생성`,
          onClick: () => withInputLock(() => actions.proceedToSettlement()),
        }),
      ]),
      el('div', { className: 'keyboard-hint', text: '단축키: [Enter] 또는 [Space] 정산 보고서 열람' }),
    );

    return el('main', { className: 'main-stage' }, [
      el('section', { className: 'terminal-card' }, bodyNodes),
      renderChroniclePanel(state),
    ]);
  }

  function createPaperclipSvg() {
    const svg = svgEl('svg', {
      viewBox: '0 0 36 86',
      class: 'dossier-paperclip',
      'aria-hidden': 'true',
    });
    svg.append(
      svgEl('path', {
        d: 'M12 22 V66 C12 75 24 75 24 66 V14 C24 5 8 5 8 14 V62 C8 68 18 68 18 62 V24',
        fill: 'none',
        stroke: '#646d78',
        'stroke-width': '3.6',
        'stroke-linecap': 'round',
      }),
      svgEl('path', {
        d: 'M12 22 V66 C12 75 24 75 24 66 V14 C24 5 8 5 8 14 V62 C8 68 18 68 18 62 V24',
        fill: 'none',
        stroke: '#cfd6df',
        'stroke-width': '1.4',
        'stroke-linecap': 'round',
      }),
    );
    return svg;
  }

  function createDossierSealSvg() {
    const svg = svgEl('svg', {
      viewBox: '0 0 64 64',
      class: 'dossier-seal',
      'aria-hidden': 'true',
    });
    svg.append(
      svgEl('polygon', {
        points: '32,4 56,18 56,46 32,60 8,46 8,18',
        fill: 'none',
        stroke: '#23201b',
        'stroke-width': '3.5',
      }),
      svgEl('polygon', {
        points: '32,14 47,23 47,41 32,50 17,41 17,23',
        fill: 'none',
        stroke: '#5b4d38',
        'stroke-width': '2',
      }),
      svgEl('polygon', {
        points: '32,24 39,28 39,36 32,40 25,36 25,28',
        fill: '#23201b',
      }),
    );
    return svg;
  }

  function createDossierWatermark() {
    const svg = svgEl('svg', { viewBox: '0 0 200 200', 'aria-hidden': 'true' });
    svg.append(
      svgEl('polygon', {
        points: '100,12 178,56 178,144 100,188 22,144 22,56',
        fill: 'none',
        stroke: '#1c1e21',
        'stroke-width': '6',
      }),
      svgEl('polygon', {
        points: '100,38 154,69 154,131 100,162 46,131 46,69',
        fill: 'none',
        stroke: '#1c1e21',
        'stroke-width': '4',
      }),
      svgEl('polygon', {
        points: '100,66 130,83 130,117 100,134 70,117 70,83',
        fill: '#1c1e21',
      }),
    );
    return el('div', { className: 'dossier-watermark' }, [svg]);
  }

  function createSignatureSvg() {
    const svg = svgEl('svg', {
      viewBox: '0 0 150 38',
      class: 'dossier-sig-svg',
      'aria-hidden': 'true',
    });
    svg.append(
      svgEl('path', {
        d: 'M8 29 C18 9, 28 8, 30 24 C32 32, 44 10, 52 18 C58 24, 65 11, 74 22 C82 30, 95 15, 108 21 C120 26, 132 18, 142 16',
        fill: 'none',
        stroke: '#1e283a',
        'stroke-width': '2.2',
        'stroke-linecap': 'round',
      }),
    );
    return svg;
  }

  function createBarcodeSvg() {
    const svg = svgEl('svg', {
      viewBox: '0 0 132 24',
      class: 'dossier-barcode-svg',
      'aria-hidden': 'true',
    });
    const bars = [
      [0, 3], [5, 1.5], [9, 4], [16, 2], [21, 3], [27, 1.5], [31, 5], [39, 2],
      [44, 2], [49, 4], [56, 1.5], [61, 3], [67, 5], [75, 2], [80, 1.5], [85, 4],
      [92, 2], [97, 3], [103, 1.5], [108, 4], [115, 2], [120, 3], [126, 5],
    ];
    for (const [x, w] of bars) {
      svg.appendChild(svgEl('rect', { x, y: 0, width: w, height: 24, fill: '#201d19' }));
    }
    return svg;
  }

  function paperChip(text, tone = 'neutral') {
    const cls =
      tone === 'scrutiny-danger'
        ? 'is-scrutiny-danger'
        : tone === 'gain'
          ? 'is-gain'
          : tone === 'loss'
            ? 'is-loss'
            : 'is-neutral';
    return el('span', { className: `paper-chip ${cls}`, text });
  }

  function renderSettlementView(state) {
    const log = state.lastSettlementLog;
    if (!log) {
      return renderEventView(state);
    }

    const startDay = log.startDay || log.day;
    const endDay = log.endDay || log.day;
    const weekNum = log.weekNumber || (endDay <= 7 ? 1 : 2);
    const daysSpan = log.daysSettled || Math.max(1, endDay - startDay + 1);
    const startPad = String(startDay).padStart(2, '0');
    const endPad = String(endDay).padStart(2, '0');
    const rangeStr = startDay === endDay ? `DAY ${endPad}` : `DAY ${startPad}~${endPad}`;
    const docId = `BK-017-W${weekNum}-${String(state.seed).slice(-4)}`;

    const endingTriggered = Boolean(log.endingId);
    const endingData = log.endingId ? endingMap.get(log.endingId) : null;
    const isFailure = endingData?.type === 'failure';
    const weekQuotas = Array.isArray(log.quotas) && log.quotas.length > 0
      ? log.quotas
      : log.quota
        ? [log.quota]
        : [];
    const failedQuotaCount = weekQuotas.filter((q) => !q.paid).length;
    const allQuotasPaid = weekQuotas.length > 0 && failedQuotaCount === 0;
    const hasAlert = Boolean(
      isFailure || log.starvation || failedQuotaCount > 0 || log.protectionPenalty,
    );

    let stampMain = `${weekNum}주차 승인`;
    let stampSub = `VERIFIED · W${weekNum}`;
    let stampClass = 'dossier-stamp';
    if (isFailure) {
      stampMain = '긴급 종료';
      stampSub = `REVOKED · D${endPad}`;
      stampClass = 'dossier-stamp is-danger';
    } else if (endingTriggered) {
      stampMain = '최종 평가 완료';
      stampSub = `CLEARED · W${weekNum}`;
      stampClass = 'dossier-stamp is-good';
    } else if (failedQuotaCount > 0) {
      stampMain = '할당량 미달 경고';
      stampSub = `VIOLATION · W${weekNum}`;
      stampClass = 'dossier-stamp is-danger';
    } else if (log.starvation) {
      stampMain = '기아 경보 기록';
      stampSub = `CRITICAL · W${weekNum}`;
      stampClass = 'dossier-stamp is-danger';
    } else if (allQuotasPaid) {
      stampMain = `${weekNum}주차 완납 승인`;
      stampSub = `APPROVED · W${weekNum}`;
      stampClass = 'dossier-stamp is-good';
    }

    const dossierClass = [
      'dossier-card',
      hasAlert ? 'is-alert' : '',
      !hasAlert && (endingTriggered || allQuotasPaid) ? 'is-good' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const supportActiveDays = log.support?.activeDays ?? (log.support?.active ? 1 : 0);
    const supportSuspendedDays = log.support?.suspendedDays ?? (log.support?.active ? 0 : 1);

    const section1Rows = [
      el('tr', {}, [
        el('td', {}, [
          el('span', { className: 'dossier-item-title', text: `주간 기본 생산 누계 (${daysSpan}일간)` }),
          el('span', {
            className: 'dossier-item-sub',
            text: `${rangeStr} 기간 가동 인력 기준 일일 생산 합산 (식량 W/14 · 자재 W/9)`,
          }),
        ]),
        el('td', { className: 'col-val' }, [
          el('div', { className: 'paper-chip-wrap' }, [
            paperChip(`식량 + ${log.production.food}`, 'gain'),
            paperChip(`자재 + ${log.production.material}`, 'gain'),
          ]),
        ]),
      ]),
      el('tr', { className: supportSuspendedDays > 0 ? 'row-warn' : '' }, [
        el('td', {}, [
          el('span', { className: 'dossier-item-title', text: '중앙 보호 지원 보급 누계' }),
          el('span', {
            className: 'dossier-item-sub',
            text:
              supportSuspendedDays === 0
                ? `${supportActiveDays}일 전원 정상 수령 (감시도 60 미만 유지)`
                : `수령 ${supportActiveDays}일 / 지원 중단 ${supportSuspendedDays}일 (감시도 60 이상 구간 발생)`,
          }),
        ]),
        el('td', { className: 'col-val' }, [
          el(
            'div',
            { className: 'paper-chip-wrap' },
            log.support.food > 0 || log.support.material > 0
              ? [
                  paperChip(`식량 + ${log.support.food}`, 'gain'),
                  paperChip(`자재 + ${log.support.material}`, 'gain'),
                ]
              : [paperChip('전 기간 지원 중단 (0)', 'loss')],
          ),
        ]),
      ]),
      el('tr', {}, [
        el('td', {}, [
          el('span', { className: 'dossier-item-title', text: `거주민 주간 식량 소비 (${daysSpan}일간)` }),
          el('span', { className: 'dossier-item-sub', text: '기초 배급 기준 매일 식량 - 7 정액 차감 합계' }),
        ]),
        el('td', { className: 'col-val' }, [
          el('div', { className: 'paper-chip-wrap' }, [
            paperChip(`식량 - ${Math.abs(log.consumption.food)}`, 'loss'),
          ]),
        ]),
      ]),
    ];

    const section2Rows = [];
    for (const q of weekQuotas) {
      const qDayText = q.day ? `제${String(q.day).padStart(2, '0')}일차 ` : '';
      section2Rows.push(
        el('tr', { className: q.paid ? 'row-success' : 'row-alert' }, [
          el('td', {}, [
            el('span', {
              className: 'dossier-item-title',
              text: q.paid
                ? `[감사 통과] ${qDayText}정기 자재 할당량 완납 (요구 M ${q.required})`
                : `[감사 위반] ${qDayText}정기 자재 할당량 미납 (요구 M ${q.required})`,
            }),
            el('span', {
              className: 'dossier-item-sub',
              text: q.paid
                ? '정기 상납 기준 충족 · 감시 등급 하향 반영'
                : `보유 자재 전량 압수 · 누적 미납 ${state.missedQuota}/3회`,
            }),
          ]),
          el('td', { className: 'col-val' }, [
            el(
              'div',
              { className: 'paper-chip-wrap' },
              q.paid
                ? [
                    paperChip(`자재 - ${Math.abs(q.materialDelta)}`, 'loss'),
                    paperChip(`감시도 - ${Math.abs(q.scrutinyDelta)}`, 'gain'),
                  ]
                : [
                    paperChip('자재 0', 'loss'),
                    paperChip(`⚠ 감시도 + ${q.scrutinyDelta}`, 'scrutiny-danger'),
                    paperChip(`신뢰 - ${Math.abs(q.trustDelta)}`, 'loss'),
                  ],
            ),
          ]),
        ]),
      );
    }

    if (log.starvation) {
      const stDays = log.starvation.days || 1;
      section2Rows.push(
        el('tr', { className: 'row-alert' }, [
          el('td', {}, [
            el('span', { className: 'dossier-item-title', text: `[경보] 식량 고갈 · 기아 페널티 (${stDays}일 발생)` }),
            el('span', { className: 'dossier-item-sub', text: '주간 내 식량 잔고 0 도달에 따른 누적 인력 및 신뢰 손실' }),
          ]),
          el('td', { className: 'col-val' }, [
            el('div', { className: 'paper-chip-wrap' }, [
              paperChip(`인력 - ${Math.abs(log.starvation.workforceDelta)}`, 'loss'),
              paperChip(`신뢰 - ${Math.abs(log.starvation.trustDelta)}`, 'loss'),
            ]),
          ]),
        ]),
      );
    }

    if (log.protectionPenalty) {
      const dmgDays = log.protectionPenalty.days || 1;
      section2Rows.push(
        el('tr', { className: 'row-alert' }, [
          el('td', {}, [
            el('span', { className: 'dossier-item-title', text: `[설비 손상] 보호망 누수 피해 (${dmgDays}일 누적)` }),
            el('span', { className: 'dossier-item-sub', text: '미보수 외곽 차폐막 방치로 인한 누적 인력 소모' }),
          ]),
          el('td', { className: 'col-val' }, [
            el('div', { className: 'paper-chip-wrap' }, [
              paperChip(`인력 - ${Math.abs(log.protectionPenalty.workforceDelta)}`, 'loss'),
            ]),
          ]),
        ]),
      );
    }

    if (endingTriggered && endingData) {
      section2Rows.push(
        el('tr', { className: isFailure ? 'row-alert' : 'row-success' }, [
          el('td', {}, [
            el('span', {
              className: 'dossier-item-title',
              text: isFailure ? '[긴급 명령] 관리 권한 종료 조건 감지' : '[정기 평가] 2주(14일) 평가 최종 판정 수신',
            }),
            el('span', {
              className: 'dossier-item-sub',
              text: `판정 코드 ${endingData.code} — ${endingData.title}`,
            }),
          ]),
          el('td', { className: 'col-val' }, [
            el('div', { className: 'paper-chip-wrap' }, [
              paperChip(endingData.code, isFailure ? 'loss' : 'gain'),
            ]),
          ]),
        ]),
      );
    }

    if (section2Rows.length === 0) {
      section2Rows.push(
        el('tr', {}, [
          el('td', {}, [
            el('span', { className: 'dossier-item-title', text: '특이 사항 및 제재 없음' }),
            el('span', { className: 'dossier-item-sub', text: '해당 기간 설비 및 배급 정상 범위 내 유지' }),
          ]),
          el('td', { className: 'col-val' }, [
            el('div', { className: 'paper-chip-wrap' }, [paperChip('NOMINAL', 'neutral')]),
          ]),
        ]),
      );
    }

    const graphRows = RESOURCE_KEYS.map((key) => {
      const metaInfo = RESOURCE_META[key];
      const before = Math.max(0, Math.min(100, log.beforeResources[key]));
      const after = Math.max(0, Math.min(100, log.afterResources[key]));
      const diff = after - before;
      const isScrutiny = key === 'scrutiny';
      const baseEnd = Math.min(before, after);
      const deltaStart = baseEnd;
      const deltaWidth = Math.abs(diff);

      const baseBar = el('div', { className: 'graph-bar-base' });
      baseBar.style.width = `${baseEnd}%`;

      let deltaBar = null;
      if (deltaWidth > 0) {
        let deltaCls = 'graph-bar-delta ';
        if (isScrutiny) {
          deltaCls += diff > 0 ? 'is-scrutiny-rise' : 'is-scrutiny-drop';
        } else {
          deltaCls += diff > 0 ? 'is-gain' : 'is-loss';
        }
        deltaBar = el('div', { className: deltaCls });
        deltaBar.style.left = `${deltaStart}%`;
        deltaBar.style.width = `${deltaWidth}%`;
      }

      let beforePin = null;
      if (diff !== 0) {
        beforePin = el('div', { className: 'graph-before-pin', title: `정산 전: ${before}` });
        beforePin.style.left = `${before}%`;
      }

      let diffBadge;
      if (diff === 0) {
        diffBadge = paperChip('±0', 'neutral');
      } else if (isScrutiny && diff > 0) {
        diffBadge = paperChip(`⚠ + ${Math.abs(diff)}`, 'scrutiny-danger');
      } else {
        const favorable = isFavorableDelta(key, diff);
        diffBadge = paperChip(`${diff > 0 ? '+' : '-'} ${Math.abs(diff)}`, favorable ? 'gain' : 'loss');
      }

      return el('div', { className: `dossier-graph-row${isScrutiny ? ' is-scrutiny' : ''}` }, [
        el('div', { className: 'graph-res-label' }, [
          createResourceIcon(key),
          el('span', { text: `${metaInfo.label} (${metaInfo.code})` }),
        ]),
        el('div', { className: 'graph-track-wrap' }, [
          el(
            'div',
            {
              className: 'graph-track',
              role: 'img',
              'aria-label': `${metaInfo.label}: 정산 전 ${before}에서 정산 후 ${after} (${diff === 0 ? '변동 없음' : formatSigned(diff)})`,
            },
            [baseBar, deltaBar, beforePin],
          ),
        ]),
        el('div', { className: 'graph-readout' }, [
          el('span', { className: 'graph-nums', text: `${before}→${after}` }),
          diffBadge,
        ]),
      ]);
    });

    const graphBox = el('div', { className: 'dossier-graph-box' }, [
      el('div', { className: 'dossier-graph-legend' }, [
        el('span', { text: '0~100 자원 게이지 및 주간 등락폭 (감시도 60선 = 지원 중단)' }),
        el('div', { className: 'graph-legend-items' }, [
          el('span', { className: 'graph-legend-item' }, [el('span', { className: 'legend-swatch sw-base' }), '유지']),
          el('span', { className: 'graph-legend-item' }, [el('span', { className: 'legend-swatch sw-gain' }), '이득']),
          el('span', { className: 'graph-legend-item' }, [el('span', { className: 'legend-swatch sw-loss' }), '손실/위험']),
        ]),
      ]),
      el('div', { className: 'dossier-graph-rows' }, graphRows),
      el('div', { className: 'graph-scale-ticks', 'aria-hidden': 'true' }, [
        el('span', { text: '0' }),
        el('span', { text: '25' }),
        el('span', { text: '50' }),
        el('span', { text: '75' }),
        el('span', { text: '100' }),
      ]),
    ]);

    const reportTitle = isFailure
      ? `HIVE-017 긴급 관리 종료 감사 보고서 (${rangeStr})`
      : endingTriggered
        ? `HIVE-017 제${weekNum}주차 최종 정산 보고서 (${rangeStr})`
        : `HIVE-017 제${weekNum}주차 주간 정산 보고서 (${rangeStr})`;

    const nextBtnLabel = endingTriggered
      ? '보고서 결재 및 최종 판정서 열람'
      : `제${weekNum}주차 보고서 결재 및 DAY ${String(log.nextDay).padStart(2, '0')} (제${weekNum + 1}주차) 개시`;

    const punchCol = el('div', { className: 'dossier-punch-col', 'aria-hidden': 'true' }, [
      el('span', { className: 'dossier-punch-hole' }),
      el('span', { className: 'dossier-punch-hole' }),
      el('span', { className: 'dossier-punch-hole' }),
    ]);

    const dossier = el('article', { className: dossierClass, 'aria-label': reportTitle }, [
      el('div', { className: 'dossier-crease', 'aria-hidden': 'true' }),
      createDossierWatermark(),
      createPaperclipSvg(),
      punchCol,
      el('div', { className: 'dossier-class-bar' }, [
        el('span', { text: `CONFIDENTIAL // CLASS-II // 제${weekNum}주차 기밀 감사 보고서` }),
        el('span', { text: `FORM ${docId}` }),
      ]),
      el('div', { className: 'dossier-inner' }, [
        el('header', { className: 'dossier-header' }, [
          el('div', { className: 'dossier-title-group' }, [
            createDossierSealSvg(),
            el('div', { className: 'dossier-title-block' }, [
              el('span', { className: 'dossier-agency', text: 'BEEKEEPER CENTRAL CONTROL · 감사전산과 공식 문서' }),
              el('h2', { className: 'dossier-title', text: reportTitle }),
              el('div', { className: 'dossier-subject' }, [
                'SUBJECT: WEEKLY AUDIT // 검열 코드: ',
                el('span', { className: 'dossier-redacted', text: 'BK-994-X' }),
              ]),
            ]),
          ]),
          el('div', { className: stampClass }, [
            el('div', { text: stampMain }),
            el('div', { style: 'font-size: 10px; opacity: 0.9;', text: stampSub }),
          ]),
        ]),

        el('div', { className: 'dossier-meta-table' }, [
          el('div', { className: 'dossier-meta-cell' }, [
            el('span', { className: 'dossier-meta-k', text: '문서 번호' }),
            el('span', { className: 'dossier-meta-v', text: docId }),
          ]),
          el('div', { className: 'dossier-meta-cell' }, [
            el('span', { className: 'dossier-meta-k', text: '관할 구역' }),
            el('span', { className: 'dossier-meta-v', text: 'HIVE-017 (외곽 중계)' }),
          ]),
          el('div', { className: 'dossier-meta-cell' }, [
            el('span', { className: 'dossier-meta-k', text: '감사 기간' }),
            el('span', { className: 'dossier-meta-v', text: `제${weekNum}주차 (${rangeStr})` }),
          ]),
          el('div', { className: 'dossier-meta-cell' }, [
            el('span', { className: 'dossier-meta-k', text: '담당 감사관' }),
            el('span', { className: 'dossier-meta-v' }, [
              'AUD-',
              el('span', { className: 'dossier-redacted', text: '0412' }),
            ]),
          ]),
        ]),

        el('section', { className: 'dossier-section' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: 'SECTION 01 // 주간 수지 누계 명세 (생산 · 지원 · 소비)' }),
            el('span', { text: 'WEEKLY LEDGER' }),
          ]),
          el('table', { className: 'dossier-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: '정산 항목 및 산출 근거' }),
                el('th', { className: 'col-val', text: '누적 변동' }),
              ]),
            ]),
            el('tbody', {}, section1Rows),
          ]),
        ]),

        el('section', { className: 'dossier-section' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: 'SECTION 02 // 주간 할당량 감사 및 특이 사항' }),
            el('span', { text: `누적 납부 ${state.paidCount} · 미납 ${state.missedQuota}` }),
          ]),
          el('table', { className: 'dossier-table' }, [
            el('tbody', {}, section2Rows),
          ]),
        ]),

        el('section', { className: 'dossier-section' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: `SECTION 03 // 제${weekNum}주차 보유 자원 등락 그래프 (${rangeStr})` }),
            el('span', { text: 'WEEKLY GRAPH' }),
          ]),
          graphBox,
        ]),

        el('footer', { className: 'dossier-signoff' }, [
          el('div', { className: 'dossier-sig-block' }, [
            el('span', { text: '결재 책임자 서명 (ADMIN-017)' }),
            el('div', { className: 'dossier-sig-row' }, [
              createSignatureSvg(),
              el('span', { className: 'dossier-sig-tag', text: '서명 대기' }),
            ]),
          ]),
          el('div', { className: 'dossier-barcode-block' }, [
            createBarcodeSvg(),
            el('span', { text: `LOG-HASH #${state.seed}-W${weekNum}` }),
          ]),
        ]),

        el('div', { className: 'card-footer-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: nextBtnLabel,
            onClick: () => withInputLock(() => actions.proceedFromSettlement()),
          }),
        ]),
        el('div', { className: 'keyboard-hint', text: '단축키: [Enter] 또는 [Space] 주간 보고서 결재 및 계속 진행' }),
      ]),
    ]);

    const folderWrap = el('div', { className: 'dossier-folder-wrap' }, [
      el('div', { className: 'dossier-folder-tab' }, [
        el('span', { text: 'FILE // HIVE-017' }),
        el('span', { style: 'opacity:0.55;', text: '|' }),
        el('span', { text: `WEEK ${weekNum} (${rangeStr})` }),
      ]),
      el('div', { className: 'dossier-manila-folder' }, [
        el('div', { className: 'dossier-under-sheet', 'aria-hidden': 'true' }),
        dossier,
      ]),
    ]);

    return el('main', { className: 'main-stage' }, [folderWrap]);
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
        el('div', { className: 'stat-label', text: '엔딩 · 업적 · 도감' }),
        el('div', {
          className: 'stat-value',
          text: `엔딩 ${meta.unlockedEndings.length}/${endings.length} · 업적 ${(meta.unlockedAchievements || []).length}/${achievements.length}`,
        }),
      ]),
    ]);

    const chronicleRecap = el('section', { className: 'chronicle-panel' }, [
      el('div', { className: 'chronicle-head' }, [
        el('span', { text: `이번 평가 전체 관제 연대기 (SEED #${state.seed})` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '시드 복사',
          onClick: () => actions.copySeed(state.seed),
        }),
      ]),
      el('div', { className: 'chronicle-list' }, buildChronicleEntries(state.history, { newestFirst: false })),
    ]);

    return el('main', { className: 'main-stage' }, [
      el('section', { className: cardClass }, [
        el('div', { className: 'feed-header-strip' }, [
          el('span', { text: 'FINAL EVALUATION VERDICT // SESSION CLOSED' }),
          el('span', { text: ending.code }),
        ]),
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
            onClick: () =>
              actions.copySummary(
                buildResultSummaryText(state, ending, records.length, meta.selectedTitle),
              ),
          }),
          el('div', { className: 'ending-actions-row' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-primary',
              text: '새 시드로 다시시작',
              onClick: () => actions.restartNewSeed(),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-secondary',
              text: `같은 시드 재도전 (#${state.seed})`,
              onClick: () => actions.restartSameSeed(),
            }),
          ]),
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: '메인 단말기로 돌아가기',
            onClick: () => actions.goToMenu(),
          }),
        ]),
      ]),
      chronicleRecap,
    ]);
  }

  function renderModal(activeModal, state, meta, corruptInfo) {
    modalRoot.replaceChildren();
    if (!activeModal) return;

    let title = '';
    const bodyChildren = [];
    const footerChildren = [];

    if (activeModal === 'restart') {
      const displayDay =
        state?.phase === PHASES.SETTLEMENT && state.lastSettlementLog
          ? state.lastSettlementLog.day
          : state?.day || 1;
      title = '평가 다시시작 확인';
      bodyChildren.push(
        el('p', {
          className: 'record-body',
          text: `현재 진행 중인 DAY ${String(displayDay).padStart(2, '0')} 평가(시드 #${state?.seed || '-'})를 종료하고 DAY 01부터 새로 시작합니다. 해금된 도감·엔딩·업적은 유지됩니다.`,
        }),
        el('div', { className: 'restart-options' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: '새 시드로 다시시작 (새로운 사건 순서)',
            onClick: () => actions.restartNewSeed(),
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            text: `같은 시드로 다시시작 (#${state?.seed || '-'})`,
            onClick: () => actions.restartSameSeed(),
          }),
        ]),
      );
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: '취소 (계속 진행)',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'chronicle') {
      title = `전체 관제 연대기 (SEED #${state?.seed || '-'})`;
      bodyChildren.push(
        el(
          'div',
          { className: 'chronicle-list is-full' },
          buildChronicleEntries(state?.history || [], { newestFirst: false }),
        ),
      );
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-secondary',
          text: '시드 복사',
          onClick: () => actions.copySeed(state?.seed || ''),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: '닫기',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'achievements') {
      const unlockedSet = new Set(meta.unlockedAchievements || []);
      const currentTitle = meta.selectedTitle || DEFAULT_MANAGER_TITLE;
      title = `업적 & 관리자 칭호 (${unlockedSet.size}/${achievements.length})`;

      bodyChildren.push(
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: `현재 장착 칭호: [${currentTitle}]` }),
            el('div', { className: 'setting-sub', text: '업적을 달성하면 새로운 관리자 칭호를 단말기에 장착할 수 있습니다.' }),
          ]),
          currentTitle !== DEFAULT_MANAGER_TITLE
            ? el('button', {
                type: 'button',
                className: 'btn btn-sm',
                text: '기본 칭호',
                onClick: () => actions.selectTitle(DEFAULT_MANAGER_TITLE),
              })
            : null,
        ]),
      );

      for (const ach of achievements) {
        const unlocked = unlockedSet.has(ach.id);
        const equipped = currentTitle === ach.rewardTitle;
        bodyChildren.push(
          el('article', { className: `record-item${unlocked ? '' : ' is-locked'}` }, [
            el('div', { className: 'record-head' }, [
              el('span', {
                className: 'record-title',
                text: unlocked ? ach.title : `[미달성] ${ach.title}`,
              }),
              el('span', { className: `ach-tier tier-${ach.tier}`, text: ach.tierLabel }),
            ]),
            el('p', { className: 'record-body', text: ach.description }),
            el('div', { className: 'ach-footer' }, [
              el('span', { text: `보상 칭호: [${ach.rewardTitle}]` }),
              unlocked
                ? el('button', {
                    type: 'button',
                    className: `btn btn-sm ${equipped ? 'btn-primary' : 'btn-secondary'}`,
                    disabled: equipped,
                    text: equipped ? '장착 중' : '칭호 장착',
                    onClick: () => actions.selectTitle(ach.rewardTitle),
                  })
                : el('span', { text: '잠금됨' }),
            ]),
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
    } else if (activeModal === 'tutorial') {
      title = 'HIVE-017 관제 지침 (튜토리얼)';
      bodyChildren.push(
        el('p', {
          className: 'record-body',
          text: '당신은 외곽 중계 하이브(HIVE-017)의 신규 관리자입니다. 14일(2주)간 매일 3교대(오전·오후·야간) 사건을 논스톱으로 처리하며 5개 보유 자원을 관리하세요. 주간 기밀 보고서는 1주차(7일차)와 2주차(14일차) 종료 시 발행됩니다.',
        }),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '선택지 손익 표시 (녹색 이득 / 적색 손실 / 붉은 빗금 감시 경보)' }),
          el('p', {
            className: 'record-body',
            text: '각 명령 버튼 아래에는 예상 자원 변동이 표시됩니다. 녹색(예: 자재 + 6, 감시도 - 5)은 이득, 빨간색(예: 자재 - 6)은 손실, 붉은 폴리스라인 빗금(⚠ 감시도 + 8)은 감시도 위험 상승을 뜻합니다.',
          }),
        ]),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '5개 핵심 자원 (0~100)' }),
          el('p', {
            className: 'record-body',
            text: '식량(F): 매일 7 소모, 0 도달 시 기아 페널티(인력 -10, 신뢰 -8). 자재(M): 할당량 납부 및 설비 보수에 사용. 인력(W): 매일 식량(W/14)·자재(W/9) 생산, 0 도달 시 붕괴. 주민 신뢰(T): 0 도달 시 내부 봉기. 감시도(S): 낮을수록 유리. 60 이상 시 중앙 보호 지원 중단, 100 도달 시 중앙 접수.',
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
          el('div', { className: 'record-title', text: '시드 · 연대기 · 업적 & 단축키' }),
          el('p', {
            className: 'record-body',
            text: '같은 시드를 입력하면 동일한 사건 흐름으로 재도전할 수 있습니다. PC 키보드 [1][2][3]으로 선택, [Enter]/[Space]로 보고서 결재 및 다음 날 진행이 가능합니다.',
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
            el('div', { className: 'setting-sub', text: '상황실 모니터 미세 주사선 필터' }),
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
            el('div', { className: 'setting-sub', text: '도감·엔딩·업적 기록은 유지되고 현재 판만 초기화됩니다.' }),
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

  function render({ state, savedRun, meta, memoryMode, activeModal, corruptInfo, seedInputValue }) {
    applyGlobalEffects(state, meta);
    appRoot.replaceChildren();

    let screenChildren;
    if (!state || state.phase === PHASES.MENU) {
      screenChildren = [renderMenu(savedRun, meta, memoryMode, seedInputValue)];
    } else {
      let mainView;
      if (state.phase === PHASES.EVENT) {
        mainView = renderEventView(state);
      } else if (state.phase === PHASES.RESULT) {
        mainView = renderResultView(state);
      } else if (state.phase === PHASES.SETTLEMENT) {
        mainView = renderSettlementView(state);
      } else {
        mainView = renderEndingView(state, meta);
      }

      screenChildren = [
        renderTopBar(state, meta),
        renderTimelineStrip(state),
        el('div', { className: 'console-body' }, [
          renderResourceSidebar(state, memoryMode),
          mainView,
        ]),
      ];
    }

    appRoot.appendChild(wrapInMonitorFrame(state, screenChildren));
    renderModal(activeModal, state, meta, corruptInfo);
  }

  return {
    render,
    showToast,
    isLocked: () => inputLocked,
  };
}
