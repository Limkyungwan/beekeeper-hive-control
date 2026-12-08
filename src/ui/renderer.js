import {
  FLAG_KEYS,
  FLAG_LABELS,
  MAX_DAYS,
  PHASES,
  QUOTA_EFFECTS,
  QUOTA_TABLE,
  RESOURCE_KEYS,
  RESOURCE_META,
  SHIFT_LABELS,
  SHIFTS_PER_DAY,
  WEEKLY_REPORT_DAYS,
} from '../core/constants.js';
import {
  estimateDailyBalance,
  getChoiceAvailability,
  getNextQuotaInfo,
  getQuotaOptions,
} from '../core/engine.js';
import { DEFAULT_MANAGER_TITLE } from '../infra/storage.js';

const CATEGORY_LABELS = {
  order: '중앙 지시',
  resident: '주민 문제',
  facility: '시설 점검',
  external: '외부 상황',
  info: '통신 기록',
  narrative: '주요 평가',
};

const PHASE_LABELS = {
  [PHASES.MENU]: '대기 중',
  [PHASES.EVENT]: '보고 대기',
  [PHASES.RESULT]: '처리 완료',
  [PHASES.QUOTA]: '자재 납부',
  [PHASES.SETTLEMENT]: '주간 보고서',
  [PHASES.ENDING]: '최종 결과',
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
    // 감시도: 붉은 네온 감시 렌즈 + 조준선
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
    title: '식량',
    desc: '매일 11씩 줄어듭니다. 0이 되면 굶주림 피해(인력 -11, 신뢰 -9)가 생깁니다.',
  }),
  material: Object.freeze({
    title: '자재',
    desc: '매일 시설 유지비 4씩 소모되며, 납부일(3·6·9·12·14일)에 4단계 제출량을 직접 선택합니다.',
  }),
  workforce: Object.freeze({
    title: '인력',
    desc: '매일 식량(인력÷15)과 자재(인력÷10)를 생산하고 교대 피로로 -2 소모됩니다. 0이면 붕괴합니다.',
  }),
  trust: Object.freeze({
    title: '주민 신뢰',
    desc: '76 이상이면 자발 협력(인력 +2, 식량 +2) 보너스가 켜집니다. 0이 되면 내부 봉기로 실패합니다.',
  }),
  scrutiny: Object.freeze({
    title: '감시도 · 위험 수치',
    desc: '20 이하면 모범 배당(자재 +3)! 5일차부터 매일 +3씩 압박하며, 60 이상은 지원 중단, 100은 즉시 접수입니다.',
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
    `[비키퍼 : 하이브 관제실 — HIVE-017 결과 기록${titleStr}]`,
    `결과: ${ending.title} (${ending.code} · ${resultType})`,
    `버틴 기간: ${survivedDays}일 / ${MAX_DAYS}일`,
    `정기 납부: 성공 ${state.paidCount}회 / 실패 ${state.missedQuota}회`,
    `최종 자원: 식량 ${food} | 자재 ${material} | 인력 ${workforce} | 신뢰 ${trust} | 감시도 ${scrutiny}`,
    `열린 도감: ${state.unlockedRecords.length} / ${recordsTotal} | 시드: ${state.seed}`,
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
        el('span', { className: 'bezel-unit-label', text: '상황실 모니터 01' }),
        el('span', { text: 'HIVE-017 구역' }),
      ]),
      el('div', { className: 'bezel-leds' }, [
        el('span', { className: 'bezel-led-item' }, [el('span', { className: 'led-dot is-green' }), '전원']),
        el('span', { className: 'bezel-led-item' }, [el('span', { className: linkLedClass }), isMenu ? '대기' : '연결']),
        el('span', { className: 'bezel-led-item' }, [el('span', { className: alertLedClass }), '경보']),
        el('span', { className: 'bezel-screw' }),
      ]),
    ]);

    const bottomBezel = el('div', { className: 'monitor-bezel-bottom', 'aria-hidden': 'true' }, [
      el('div', { className: 'bezel-left-meta' }, [
        el('span', { className: 'bezel-screw' }),
        el('span', { text: '비키퍼 관제 단말기' }),
      ]),
      el('div', { className: 'bezel-vent' }, [
        el('span'),
        el('span'),
        el('span'),
        el('span'),
        el('span'),
      ]),
      el('div', { className: 'bezel-left-meta' }, [
        el('span', { text: state?.seed ? `시드 #${state.seed}` : '준비 완료' }),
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
        ? `오늘 납부: 자재 ${nextQuota.amount}`
        : `${nextQuota.daysLeft}일 뒤 납부(${nextQuota.day}일차): 자재 ${nextQuota.amount}`
      : '최종 평가일';

    const currentShift = state.shift || 1;
    const shiftPills =
      state.phase === PHASES.EVENT
        ? el(
            'div',
            { className: 'shift-pips', 'aria-label': `오늘 일정 (${currentShift}/${SHIFTS_PER_DAY})` },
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
          el('span', { className: 'hud-day', text: `${displayDay}일차 / ${MAX_DAYS}일` }),
        ]),
        shiftPills,
        el('span', { className: 'manager-title-chip', text: `[${meta.selectedTitle || DEFAULT_MANAGER_TITLE}]` }),
        el('span', { className: 'hud-phase-pill', text: PHASE_LABELS[state.phase] || '진행 중' }),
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
          text: `기록 ${state.history.length}`,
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
          text: '안내',
          onClick: () => actions.openModal('tutorial'),
        }),
        el('button', {
          type: 'button',
          className: `icon-btn${meta.settings.muted ? '' : ' is-active'}`,
          text: meta.settings.muted ? '음소거' : '소리',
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
   * 14일 진행 표시줄 (정기 납부일 & 주간 보고서일 표시)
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
      if (quota) tipParts.push(`자재 납부 ${quota}`);
      if (isReportDay) tipParts.push(d === 7 ? '1주차 주간 보고서' : '2주차 최종 보고서');
      cells.push(
        el('div', {
          className: cls,
          title: tipParts.join(' · '),
          text: String(d).padStart(2, '0'),
        }),
      );
    }

    return el('div', { className: 'timeline-strip', 'aria-label': '14일 진행 상황' }, cells);
  }

  function renderResourceSidebar(state, memoryMode, recentResourceDeltas) {
    const stackNodes = RESOURCE_KEYS.map((key) => {
      const metaInfo = RESOURCE_META[key];
      const val = state.resources[key];
      const danger = isResourceDanger(key, val);
      const warn = isResourceWarn(key, val);
      const recentDelta = recentResourceDeltas?.[key] || 0;
      const isScrutinyRise = key === 'scrutiny' && recentDelta > 0;
      const favorable = recentDelta !== 0 ? isFavorableDelta(key, recentDelta) : false;

      const cls = [
        'res-card',
        `res-${key}`,
        danger ? 'is-danger' : '',
        warn ? 'is-warn' : '',
        recentDelta !== 0 ? (favorable ? 'is-changed-good' : 'is-changed-bad') : '',
      ]
        .filter(Boolean)
        .join(' ');

      const barFill = el('div', { className: 'res-bar-fill' });
      barFill.style.width = `${Math.max(0, Math.min(100, val))}%`;

      const tip = RESOURCE_TOOLTIPS[key];
      const tipId = `res-tip-${key}`;
      const subText = key === 'scrutiny' ? '위험 수치 · 낮을수록 안전' : null;

      let liveDeltaNode = null;
      if (recentDelta !== 0) {
        const deltaCls = isScrutinyRise
          ? 'res-live-delta is-scrutiny-danger'
          : `res-live-delta ${favorable ? 'is-gain' : 'is-loss'}`;
        const deltaStr = isScrutinyRise
          ? `⚠ +${Math.abs(recentDelta)}`
          : `${recentDelta > 0 ? '+' : '-'}${Math.abs(recentDelta)}`;
        liveDeltaNode = el('span', { className: deltaCls, text: deltaStr });
      }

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
              subText ? el('span', { className: 'res-code', text: subText }) : null,
            ]),
          ]),
          el('div', { className: 'res-val-group' }, [
            liveDeltaNode,
            el('span', { className: 'res-val', text: String(val) }),
            el('span', { className: 'res-max', text: '/100' }),
          ]),
        ]),
        el('div', { className: 'res-bar' }, [barFill]),
      ]);
    });

    const supportActive = state.resources.scrutiny < 60;
    const shieldDamaged = Boolean(state.flags.protectionDamaged);
    const balance = estimateDailyBalance(state);
    const disasterPct = Math.round(balance.disasterChance * 100);

    const badges = [];
    if (memoryMode) {
      badges.push(el('span', { className: 'badge badge-teal', text: '임시 저장' }));
    }
    if (!supportActive) {
      badges.push(el('span', { className: 'badge badge-amber', text: '중앙 지원 중단' }));
    }
    if (balance.highTrustActive) {
      badges.push(el('span', { className: 'badge badge-good', text: '자발 협력 (+2인력/+2식량)' }));
    }
    if (balance.lowScrutinyActive) {
      badges.push(el('span', { className: 'badge badge-good', text: '모범 배당 (+3자재)' }));
    }
    if (shieldDamaged) {
      badges.push(el('span', { className: 'badge badge-danger', text: '보호망 손상 (인력 -4/자재 -2)' }));
    }
    if (state.missedQuota > 0) {
      badges.push(
        el('span', {
          className: 'badge badge-danger',
          text: `납부 거부 ${state.missedQuota}/${QUOTA_EFFECTS.maxMissedBeforeTakeover}`,
        }),
      );
    }

    const activeFlags = FLAG_KEYS.filter((k) => Boolean(state.flags?.[k]));
    const traitNodes = activeFlags.map((flagKey) => {
      const cls =
        flagKey === 'protectionDamaged' ||
        flagKey === 'underpaidSuspicion' ||
        flagKey === 'disasterSurvived'
          ? 'trait-pill is-danger'
          : flagKey === 'independenceReady' ||
              flagKey === 'unionSupport' ||
              flagKey === 'archiveFound' ||
              flagKey === 'overpaidFavor'
            ? 'trait-pill is-good'
            : 'trait-pill';
      return el('span', { className: cls, text: FLAG_LABELS[flagKey] || flagKey });
    });

    const netPills = [
      { key: 'food', label: '식', val: balance.net.food },
      { key: 'material', label: '자', val: balance.net.material },
      { key: 'workforce', label: '인', val: balance.net.workforce },
      { key: 'scrutiny', label: '감', val: balance.net.scrutiny },
    ].map((item) => {
      const favorable = item.val === 0 ? null : isFavorableDelta(item.key, item.val);
      const cls =
        item.val === 0
          ? 'balance-pill is-flat'
          : favorable
            ? 'balance-pill is-gain'
            : 'balance-pill is-loss';
      return el('span', {
        className: cls,
        text: `${item.label}${item.val > 0 ? `+${item.val}` : item.val}`,
      });
    });

    const telemetrySection = el('div', { className: 'sidebar-telemetry' }, [
      el('div', { className: 'telemetry-mini-grid' }, [
        el('div', { className: 'tele-box' }, [
          el('div', { className: 'tele-k', text: '정기 납부' }),
          el('div', {
            className: `tele-v ${state.missedQuota > 0 ? 'is-danger' : 'is-good'}`,
            text: `인정 ${state.paidCount} / 거부 ${state.missedQuota}`,
          }),
        ]),
        el('div', { className: 'tele-box' }, [
          el('div', { className: 'tele-k', text: '재앙 위험' }),
          el('div', {
            className: `tele-v ${disasterPct >= 30 ? 'is-danger' : disasterPct > 0 ? 'is-warn' : 'is-good'}`,
            text: disasterPct > 0 ? `발생 ${disasterPct}%` : '안정 (0%)',
          }),
        ]),
      ]),
      el('div', { className: 'sidebar-balance-box', title: '매일 3교대 마감 시 자동 계산되는 수입·지출 합계' }, [
        el('span', { className: 'sidebar-sublabel', text: '일일 수지' }),
        el('div', { className: 'balance-pills' }, netPills),
      ]),
      badges.length > 0 ? el('div', { className: 'status-badges' }, badges) : null,
      el('div', { className: 'sidebar-traits' }, [
        el('span', { className: 'sidebar-sublabel', text: '현재 상태' }),
        traitNodes.length > 0
          ? el('div', { className: 'trait-pills' }, traitNodes)
          : el('span', { className: 'sidebar-sublabel', text: '특이 사항 없음' }),
      ]),
      el('div', { className: 'sidebar-seed-row' }, [
        el('span', { text: `시드 #${state.seed}` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '복사',
          onClick: () => actions.copySeed(state.seed),
        }),
      ]),
    ]);

    return el(
      'aside',
      { className: 'resource-sidebar', role: 'status', 'aria-label': '보유 자원 및 하이브 상태' },
      [
        el('div', { className: 'sidebar-header' }, [
          el('span', { className: 'sidebar-title', text: '보유 자원' }),
          el('span', { className: 'sidebar-live' }, [el('span', { className: 'led-dot is-green' }), '실시간']),
        ]),
        el('div', { className: 'resource-stack' }, stackNodes),
        telemetrySection,
      ],
    );
  }

  /**
   * 실시간 관제 연대기 로그 항목 생성 (선택한 지문 + 결과 서술 + 자원 변동 포함)
   */
  function buildChronicleEntries(
    history,
    { newestFirst = true, limit = null, showResult = true, highlightLatest = false } = {},
  ) {
    if (!Array.isArray(history) || history.length === 0) {
      return [
        el('div', { className: 'chronicle-entry is-empty' }, [
          el('span', {
            className: 'chronicle-text',
            text: '1일차 근무를 시작했습니다.',
          }),
          el('span', {
            className: 'chronicle-sub',
            text: '아래에 도착한 보고를 열어 선택하면, 선택한 내용과 결과가 이곳에 차곡차곡 기록됩니다.',
          }),
        ]),
      ];
    }

    let list = newestFirst ? [...history].reverse() : [...history];
    if (typeof limit === 'number' && limit > 0) {
      list = list.slice(0, limit);
    }

    return list.map((item, idx) => {
      const isLatest = highlightLatest && newestFirst && idx === 0;
      const dayTag = `${item.day}일차`;

      if (item.type === 'disaster') {
        const deltaBadges = item.deltas ? buildDeltaBadges(item.deltas) : [];
        if (item.setFlags?.protectionDamaged) {
          deltaBadges.push(el('span', { className: 'choice-delta is-loss', text: '보호망 손상' }));
        }
        return el(
          'div',
          { className: `chronicle-entry is-disaster${isLatest ? ' is-latest' : ''}` },
          [
            el('div', { className: 'chronicle-entry-top' }, [
              el('span', { className: 'chronicle-day is-disaster-title', text: `${dayTag} 대재앙 · ${item.title}` }),
              el('span', { className: 'disaster-tag', text: `${item.code || 'DIS'} · ${item.severity || '긴급'}` }),
            ]),
            item.summary ? el('p', { className: 'chronicle-result is-disaster-body', text: item.summary }) : null,
            deltaBadges.length > 0 ? el('div', { className: 'chronicle-deltas' }, deltaBadges) : null,
          ],
        );
      }

      if (item.type === 'quota') {
        const deltaBadges = item.deltas ? buildDeltaBadges(item.deltas) : [];
        const isWarnQuota = item.tier === 'skip' || item.tier === 'underpay';
        return el(
          'div',
          {
            className: `chronicle-entry is-quota${isWarnQuota ? ' is-alert' : ''}${isLatest ? ' is-latest' : ''}`,
          },
          [
            el('div', { className: 'chronicle-entry-top' }, [
              el('span', {
                className: 'chronicle-day',
                text: `${dayTag} 정기 납부 · ${item.tierLabel || item.tier}`,
              }),
              el('span', {
                className: 'chronicle-sub',
                text: `제출 자재 ${item.amountPaid} / 기준 ${item.required}`,
              }),
            ]),
            deltaBadges.length > 0 ? el('div', { className: 'chronicle-deltas' }, deltaBadges) : null,
          ],
        );
      }

      if (item.type === 'settlement') {
        const notes = [];
        if (item.quotaTierLabel) {
          notes.push(`정기 납부: ${item.quotaTierLabel} (자재 ${item.quotaAmountPaid ?? 0}/${item.quotaRequired})`);
        } else if (item.quotaPaid === true) {
          notes.push(`정기 납부 완료 (자재 ${item.quotaRequired})`);
        } else if (item.quotaPaid === false) {
          notes.push(`정기 납부 실패 (필요 자재 ${item.quotaRequired})`);
        }
        if (item.disasterTitle) notes.push(`대재앙: ${item.disasterTitle}`);
        if (item.starvation) notes.push('식량 바닥 피해 (인력 - 11, 신뢰 - 9)');
        if (item.upkeepShortage) notes.push('시설 유지 자재 부족 (인력 - 4, 신뢰 - 3)');
        if (item.protectionDamaged) notes.push('보호망 손상 피해 (인력 - 4, 자재 - 2)');
        if (!item.supportActive) notes.push('중앙 지원 중단');
        if (notes.length === 0) notes.push('일일 수입·지출 정산을 마쳤습니다.');

        const isAlert =
          item.quotaTier === 'skip' ||
          item.quotaPaid === false ||
          item.starvation ||
          item.upkeepShortage ||
          item.protectionDamaged ||
          Boolean(item.disasterTitle);
        const r = item.afterResources;
        const snapStr = r
          ? `마감 자원 · 식량 ${r.food} · 자재 ${r.material} · 인력 ${r.workforce} · 신뢰 ${r.trust} · 감시도 ${r.scrutiny}`
          : '';

        return el(
          'div',
          {
            className: `chronicle-entry is-settlement${isAlert ? ' is-alert' : ''}${isLatest ? ' is-latest' : ''}`,
          },
          [
            el('div', { className: 'chronicle-entry-top' }, [
              el('span', { className: 'chronicle-day', text: `${dayTag} 하루 마감` }),
              el('span', { className: 'chronicle-sub', text: snapStr }),
            ]),
            el('span', { className: 'chronicle-text', text: notes.join(' · ') }),
          ],
        );
      }

      const deltaBadges = item.deltas ? buildDeltaBadges(item.deltas) : [];
      const shiftStr = item.shift && SHIFT_LABELS[item.shift] ? ` ${SHIFT_LABELS[item.shift]}` : '';
      const resultBody = showResult && item.resultText ? item.resultText : null;

      return el('div', { className: `chronicle-entry${item.special ? ' is-special' : ''}${isLatest ? ' is-latest' : ''}` }, [
        el('div', { className: 'chronicle-entry-top' }, [
          el('div', { className: 'chronicle-title-wrap' }, [
            item.special ? el('span', { className: 'special-pill is-mini', text: '특수' }) : null,
            el('span', { className: 'chronicle-day', text: `${dayTag}${shiftStr} · ${item.eventTitle}` }),
          ]),
          item.sender ? el('span', { className: 'chronicle-sub', text: item.sender }) : null,
        ]),
        el('div', { className: 'chronicle-choice-line' }, [
          el('span', { className: 'chronicle-choice-tag', text: `선택 ${item.choiceId}` }),
          el('span', { className: 'chronicle-text', text: item.choiceLabel }),
        ]),
        resultBody ? el('p', { className: 'chronicle-result', text: resultBody }) : null,
        deltaBadges.length > 0
          ? el('div', { className: 'chronicle-deltas' }, deltaBadges)
          : el('div', { className: 'chronicle-deltas' }, [
              el('span', { className: 'chronicle-sub', text: '자원 변동 없음' }),
            ]),
      ]);
    });
  }

  function renderChroniclePanel(state) {
    return el('section', { className: 'chronicle-panel', 'aria-label': '관제 연대기 기록' }, [
      el('div', { className: 'chronicle-head' }, [
        el('span', { text: `관제 연대기 (${state.history.length}건)` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '전체 보기',
          onClick: () => actions.openModal('chronicle'),
        }),
      ]),
      el(
        'div',
        { className: 'chronicle-list' },
        buildChronicleEntries(state.history, { newestFirst: true, limit: 10, showResult: true }),
      ),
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
      placeholder: '시드 입력 (숫자·문자, 비우면 무작위)',
      'aria-label': '게임 시드 입력',
    });
    seedInput.value = seedInputValue || '';
    seedInput.addEventListener('input', () => {
      actions.setSeedInput(seedInput.value);
    });

    const seedBox = el('div', { className: 'seed-box' }, [
      el('span', { className: 'seed-box-label', text: '게임 시드 설정 (같은 번호로 같은 흐름 재도전 가능)' }),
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
          text: `이어서 하기 (${resumeDay}일차 / ${MAX_DAYS}일)`,
          onClick: () => actions.resumeGame(),
        }),
      );
    }

    btnNodes.push(
      el('button', {
        type: 'button',
        className: hasResumableSave ? 'btn btn-secondary' : 'btn btn-primary',
        text: hasResumableSave ? '새로 시작 (현재 기록 덮어쓰기)' : '14일 하이브 관리 시작',
        onClick: () => actions.startNewGame(),
      }),
    );

    const subGrid = el('div', { className: 'menu-sub-grid' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: '게임 안내',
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
      el('div', { className: 'menu-kicker', text: `HIVE-017 관리자 · [${meta.selectedTitle || DEFAULT_MANAGER_TITLE}]` }),
      el('h1', { className: 'menu-title', text: 'BEEKEEPER : HIVE CONTROL' }),
      el('p', { className: 'menu-subtitle', text: '비키퍼 : 하이브 관제실 — HIVE-017 상황실' }),
    ];

    if (memoryMode) {
      cardChildren.push(
        el('span', { className: 'badge badge-teal', text: '임시 세션 (브라우저 저장 제한 환경)' }),
      );
    }

    cardChildren.push(
      el('blockquote', {
        className: 'menu-quote',
        text: '"당신은 하이브를 지키는 관리자다. 하지만 하이브를 지켜 주는 중앙 조직은 매일 당신의 주민들에게 대가를 요구한다."',
      }),
      seedBox,
      el('div', { className: 'menu-buttons' }, btnNodes),
      subGrid,
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        style: 'width: 100%; max-width: 400px;',
        text: '화면 · 소리 설정',
        onClick: () => actions.openModal('settings'),
      }),
      el('div', { className: 'menu-stats' }, [
        el('span', { text: `완료 횟수: ${meta.completedRuns}회` }),
        el('span', { text: `엔딩: ${meta.unlockedEndings.length}/${endings.length}` }),
        el('span', { text: `업적: ${(meta.unlockedAchievements || []).length}/${achievements.length}` }),
        el('span', { text: `도감: ${meta.unlockedRecords.length}/${records.length}` }),
      ]),
    );

    return el('main', { className: 'main-stage is-centered' }, [
      el('section', { className: 'terminal-card menu-hero' }, cardChildren),
    ]);
  }

  /**
   * 메인 화면 (사건 대기/진행 중):
   * 스크롤 없이 한 화면에 [관제 연대기 로그(선택+결과)] + [하단 고정 보고 열기 바] 배치
   */
  function renderEventView(state) {
    const ev = eventMap.get(state.currentEventId);
    if (!ev) {
      return el('main', { className: 'main-stage' }, [
        el('section', { className: 'terminal-card' }, [
          el('p', { text: '사건 정보를 불러오지 못했습니다. 메뉴로 돌아가 새로 시작해 주세요.' }),
        ]),
      ]);
    }

    const shiftNum = state.shift || 1;
    const shiftLabel = SHIFT_LABELS[shiftNum] || `${shiftNum}교대`;
    const weekNum = state.day <= 7 ? 1 : 2;
    const unlockedIds = state.lastChoiceSnapshot?.newlyUnlockedRecords || [];

    let unlockStrip = null;
    if (unlockedIds.length > 0) {
      const recId = unlockedIds[0];
      const rec = recordMap.get(recId);
      unlockStrip = el('div', { className: 'feedback-unlock-row' }, [
        el('span', { text: `새 도감 기록이 열렸습니다: [${recId}] ${rec ? rec.title : ''}` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '도감 보기',
          onClick: () => actions.openModal('codex'),
        }),
      ]);
    }

    const mainLogBoard = el('section', { className: 'main-log-board', 'aria-label': '관제 연대기 기록' }, [
      el('div', { className: 'chronicle-head' }, [
        el('span', { text: `관제 연대기 · 선택 및 결과 기록 (${state.history.length}건)` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '전체 보기',
          onClick: () => actions.openModal('chronicle'),
        }),
      ]),
      unlockStrip,
      el(
        'div',
        { className: 'main-log-list', 'aria-live': 'polite' },
        buildChronicleEntries(state.history, {
          newestFirst: true,
          showResult: true,
          highlightLatest: true,
        }),
      ),
    ]);

    const actionDock = el(
      'section',
      {
        className: `event-action-dock${ev.special ? ' is-special' : ''}`,
        'aria-label': '도착한 보고 확인',
      },
      [
        el('div', { className: 'event-dock-info' }, [
          el('div', { className: 'event-dock-meta' }, [
            el('span', { className: ev.special ? 'led-dot is-red' : 'led-dot is-amber' }),
            el('span', {
              className: 'event-dock-slot',
              text: `${weekNum}주차 · ${state.day}일차 ${shiftLabel} (${shiftNum}/${SHIFTS_PER_DAY})`,
            }),
            ev.special ? el('span', { className: 'special-pill', text: '특수 사건' }) : null,
            ev.special && ev.triggerHint
              ? el('span', { className: 'trigger-hint-pill', text: ev.triggerHint })
              : null,
            el('span', { className: 'cat-pill', text: CATEGORY_LABELS[ev.category] || ev.category }),
            el('span', { className: 'event-dock-sender', text: `보낸 곳: ${ev.sender}` }),
          ]),
          el('div', { className: 'event-dock-title', text: ev.title }),
        ]),
        el('div', { className: 'event-dock-cta' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary event-open-btn',
            text: ev.special ? '특수 보고 확인하기' : '보고 확인 · 선택하기',
            onClick: () => actions.openEventPopup(),
          }),
          el('span', { className: 'event-dock-hint', text: '단축키 [Enter]' }),
        ]),
      ],
    );

    return el('main', { className: 'main-stage is-event-mode' }, [mainLogBoard, actionDock]);
  }

  /**
   * 정기 납부일(3·6·9·12·14일차) 메인 화면:
   * 연대기 보드 + 하단 납부 수량 선택 바
   */
  function renderQuotaView(state) {
    const pq = state.pendingQuota;
    if (!pq) return renderEventView(state);
    const weekNum = pq.day <= 7 ? 1 : 2;

    const mainLogBoard = el('section', { className: 'main-log-board', 'aria-label': '관제 연대기 기록' }, [
      el('div', { className: 'chronicle-head' }, [
        el('span', { text: `관제 연대기 · 선택 및 결과 기록 (${state.history.length}건)` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '전체 보기',
          onClick: () => actions.openModal('chronicle'),
        }),
      ]),
      el(
        'div',
        { className: 'main-log-list', 'aria-live': 'polite' },
        buildChronicleEntries(state.history, {
          newestFirst: true,
          showResult: true,
          highlightLatest: true,
        }),
      ),
    ]);

    const quotaDock = el(
      'section',
      { className: 'event-action-dock is-quota', 'aria-label': '정기 자재 납부 선택' },
      [
        el('div', { className: 'event-dock-info' }, [
          el('div', { className: 'event-dock-meta' }, [
            el('span', { className: 'led-dot is-amber' }),
            el('span', {
              className: 'event-dock-slot',
              text: `${weekNum}주차 · ${pq.day}일차 정기 납부 수송선 도킹`,
            }),
            el('span', { className: 'cat-pill', text: `보유 자재 ${state.resources.material}` }),
          ]),
          el('div', {
            className: 'event-dock-title',
            text: `정기 자재 납부 수량 결정 (기준 요구량: 자재 ${pq.required})`,
          }),
        ]),
        el('div', { className: 'event-dock-cta' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary event-open-btn',
            text: '납부 수량 선택하기',
            onClick: () => actions.openQuotaPopup(),
          }),
          el('span', { className: 'event-dock-hint', text: '단축키 [Enter]' }),
        ]),
      ],
    );

    return el('main', { className: 'main-stage is-event-mode' }, [mainLogBoard, quotaDock]);
  }

  /**
   * 정기 납부 수량 4단계 선택 팝업 (많이 냄 / 평균치 / 적게 냄 / 내지 않음)
   */
  function renderQuotaPopup(state) {
    const pq = state.pendingQuota;
    if (!pq) return;

    const weekNum = pq.day <= 7 ? 1 : 2;
    const options = getQuotaOptions(state);
    const pre = pq.preQuotaSummary;

    const preSummaryParts = [];
    if (pre) {
      preSummaryParts.push(`오늘 생산: 식량 +${pre.foodProd}, 자재 +${pre.matProd}`);
      if (pre.supportActive) {
        preSummaryParts.push(`중앙 지원: 식량 +${pre.foodSup}, 자재 +${pre.matSup}`);
      } else {
        preSummaryParts.push('중앙 지원 중단');
      }
      preSummaryParts.push(`유지·소비 반영 완료 (현재 보유 자재 ${state.resources.material})`);
    }

    const optionButtons = options.map((opt, idx) => {
      const chips = [];
      if (opt.amount > 0) {
        chips.push(el('span', { className: 'choice-delta is-loss', text: `자재 - ${opt.amount}` }));
      } else {
        chips.push(el('span', { className: 'choice-delta is-gain', text: '자재 보존 (0 소모)' }));
      }

      if (opt.scrutinyDelta < 0) {
        chips.push(
          el('span', {
            className: 'choice-delta is-gain',
            text: `감시도 - ${Math.abs(opt.scrutinyDelta)}`,
          }),
        );
      } else if (opt.scrutinyDelta > 0) {
        chips.push(
          el('span', {
            className: 'choice-delta is-scrutiny-danger',
            text: `⚠ 감시도 + ${opt.scrutinyDelta}`,
          }),
        );
      }

      if (opt.trustDelta < 0) {
        chips.push(
          el('span', {
            className: 'choice-delta is-loss',
            text: `주민 신뢰 - ${Math.abs(opt.trustDelta)}`,
          }),
        );
      }

      if (opt.countsAsPaid) {
        chips.push(el('span', { className: 'choice-delta is-gain', text: '정규 납부 인정' }));
      } else if (opt.countsAsMissed) {
        chips.push(
          el('span', {
            className: 'choice-delta is-loss',
            text: `미납 경고 +1 (${state.missedQuota + 1}/${QUOTA_EFFECTS.maxMissedBeforeTakeover})`,
          }),
        );
      } else {
        chips.push(el('span', { className: 'choice-delta is-neutral-tag', text: '미납 경고 회피 · 실적 미인정' }));
      }

      if (!opt.available && opt.reason) {
        chips.push(el('span', { className: 'lock-reason', text: `선택 불가: ${opt.reason}` }));
      }

      return el(
        'button',
        {
          type: 'button',
          className: `choice-btn quota-tier-btn is-tier-${opt.id}`,
          disabled: !opt.available,
          'data-quota-tier': opt.id,
          onMouseEnter: () => {
            if (opt.available) actions.onHover();
          },
          onClick: () => {
            if (!opt.available) return;
            withInputLock(() => actions.selectQuotaTier(opt.id));
          },
        },
        [
          el('div', { className: 'choice-top' }, [
            el('span', { className: 'key-cap', text: String(idx + 1) }),
            el('span', { className: 'choice-label', text: `${opt.label} — ${opt.sublabel}` }),
          ]),
          el('div', { className: 'quota-tier-desc', text: opt.description }),
          el('div', { className: 'choice-delta-group' }, chips),
        ],
      );
    });

    const backdrop = el(
      'div',
      {
        className: 'modal-backdrop is-event-popup',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${pq.day}일차 정기 자재 납부 수량 선택`,
        onClick: (e) => {
          if (e.target === backdrop) actions.closeQuotaPopup();
        },
      },
      [
        el('div', { className: 'modal-box event-popup-box quota-popup-box' }, [
          el('div', { className: 'modal-header event-popup-header' }, [
            el('div', { className: 'event-popup-slot-wrap' }, [
              el('span', { className: 'led-dot is-amber' }),
              el('h3', {
                className: 'modal-title',
                text: `${weekNum}주차 · ${pq.day}일차 정기 자재 납부`,
              }),
            ]),
            el('button', {
              type: 'button',
              className: 'icon-btn',
              text: '기록 보기 (Esc)',
              onClick: () => actions.closeQuotaPopup(),
            }),
          ]),
          el('div', { className: 'modal-body event-popup-body' }, [
            el('div', { className: 'quota-summary-bar' }, [
              el('div', { className: 'quota-summary-metrics' }, [
                el('span', { text: `기준 요구량: 자재 ${pq.required}` }),
                el('span', { text: `현재 보유 자재: ${state.resources.material}` }),
                el('span', { text: `현재 감시도: ${state.resources.scrutiny}/100` }),
                el('span', { text: `누적 납부 거부: ${state.missedQuota}/${QUOTA_EFFECTS.maxMissedBeforeTakeover}` }),
              ]),
              preSummaryParts.length > 0
                ? el('div', { className: 'quota-summary-sub', text: preSummaryParts.join(' · ') })
                : null,
            ]),
            el('p', {
              className: 'event-body',
              text: '중앙 수송선이 도킹했습니다. 이번 정기 납부에서 제출할 자재 수량을 결정하십시오. 자재를 더 내면 감시도를 크게 낮출 수 있고, 아끼면 감시도가 상승합니다.',
            }),
            el('div', { className: 'choice-list' }, optionButtons),
          ]),
          el('div', { className: 'modal-footer event-popup-footer' }, [
            el('span', {
              className: 'event-popup-hint',
              text: '단축키: [1] 많이 냄 · [2] 평균치 · [3] 적게 냄 · [4] 내지 않음 · [Esc] 닫기',
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: '잠시 닫기',
              onClick: () => actions.closeQuotaPopup(),
            }),
          ]),
        ]),
      ],
    );

    modalRoot.appendChild(backdrop);
  }

  /**
   * 별도 팝업으로 띄우는 사건 선택지 창
   */
  function renderEventPopup(state) {
    const ev = eventMap.get(state.currentEventId);
    if (!ev) return;

    const shiftNum = state.shift || 1;
    const shiftLabel = SHIFT_LABELS[shiftNum] || `${shiftNum}교대`;
    const weekNum = state.day <= 7 ? 1 : 2;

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
        deltaChips.push(el('span', { className: 'choice-delta is-gain', text: '자립 설비 준비' }));
      }

      if (!avail.available) {
        for (const reason of avail.reasons) {
          deltaChips.push(el('span', { className: 'lock-reason', text: `선택 불가: ${reason}` }));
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

    const backdrop = el(
      'div',
      {
        className: 'modal-backdrop is-event-popup',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${state.day}일차 ${shiftLabel} 보고 선택`,
        onClick: (e) => {
          if (e.target === backdrop) actions.closeEventPopup();
        },
      },
      [
        el('div', { className: `modal-box event-popup-box${ev.special ? ' is-special' : ''}` }, [
          el('div', { className: 'modal-header event-popup-header' }, [
            el('div', { className: 'event-popup-slot-wrap' }, [
              el('span', { className: ev.special ? 'led-dot is-red' : 'led-dot is-amber' }),
              el('h3', {
                className: 'modal-title',
                text: `${weekNum}주차 · ${state.day}일차 ${shiftLabel} (${shiftNum}/${SHIFTS_PER_DAY})`,
              }),
              ev.special ? el('span', { className: 'special-pill', text: '특수 사건' }) : null,
            ]),
            el('button', {
              type: 'button',
              className: 'icon-btn',
              text: '기록 보기 (Esc)',
              onClick: () => actions.closeEventPopup(),
            }),
          ]),
          el('div', { className: 'modal-body event-popup-body' }, [
            el('div', { className: 'event-meta' }, [
              el('span', { className: 'sender-tag', text: `보낸 곳: ${ev.sender}` }),
              el('div', { className: 'event-code-group' }, [
                ev.special && ev.triggerHint
                  ? el('span', { className: 'trigger-hint-pill', text: `발생 조건: ${ev.triggerHint}` })
                  : null,
                el('span', { className: 'cat-pill', text: CATEGORY_LABELS[ev.category] || ev.category }),
              ]),
            ]),
            el('h2', { className: 'event-title', text: ev.title }),
            el('p', { className: 'event-body', text: ev.body }),
            el('div', { className: 'choice-list' }, choiceNodes),
          ]),
          el('div', { className: 'modal-footer event-popup-footer' }, [
            el('span', {
              className: 'event-popup-hint',
              text: '단축키: [1] [2] [3] 선택 · [Esc] 닫고 기록 확인 · 7일/14일 마감 시 주간 보고서 발행',
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: '잠시 닫기',
              onClick: () => actions.closeEventPopup(),
            }),
          ]),
        ]),
      ],
    );

    modalRoot.appendChild(backdrop);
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
        el('span', { text: `${snap.day}일차 처리 결과` }),
        el('span', { text: `선택 ${snap.choiceId}` }),
      ]),
      el('div', { className: 'event-meta' }, [
        el('span', { className: 'sender-tag', text: `보낸 곳: ${snap.sender}` }),
        el('div', { className: 'event-code-group' }, [
          el('span', { className: 'cat-pill', text: `선택 ${snap.choiceId}` }),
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
              text: `새 도감 기록 해금: [${recId}] ${rec ? rec.title : ''}`,
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-secondary',
              text: '도감 보기',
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
          text: `${snap.day}일차 하루 마감 진행`,
          onClick: () => withInputLock(() => actions.proceedToSettlement()),
        }),
      ]),
      el('div', { className: 'keyboard-hint', text: '단축키: [Enter] 또는 [Space]' }),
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
    const rangeStr = startDay === endDay ? `${endDay}일차` : `${startDay}~${endDay}일차`;
    const docId = `BK-017-W${weekNum}-${String(state.seed).slice(-4)}`;

    const endingTriggered = Boolean(log.endingId);
    const endingData = log.endingId ? endingMap.get(log.endingId) : null;
    const isFailure = endingData?.type === 'failure';
    const weekQuotas =
      Array.isArray(log.quotas) && log.quotas.length > 0
        ? log.quotas
        : log.quota
          ? [log.quota]
          : [];
    const failedQuotaCount = weekQuotas.filter((q) => q.missed || !q.paid).length;
    const allQuotasPaid = weekQuotas.length > 0 && failedQuotaCount === 0;
    const weekDisasters = Array.isArray(log.disasters) ? log.disasters : [];
    const hasAlert = Boolean(
      isFailure ||
        log.starvation ||
        log.upkeepShortage ||
        failedQuotaCount > 0 ||
        weekDisasters.length > 0 ||
        log.protectionPenalty,
    );

    let stampMain = `${weekNum}주차 통과`;
    let stampSub = `확인 완료 · ${weekNum}주차`;
    let stampClass = 'dossier-stamp';
    if (isFailure) {
      stampMain = '긴급 종료';
      stampSub = `관리 중단 · ${endDay}일차`;
      stampClass = 'dossier-stamp is-danger';
    } else if (endingTriggered) {
      stampMain = '최종 완료';
      stampSub = `평가 종료 · ${weekNum}주차`;
      stampClass = 'dossier-stamp is-good';
    } else if (failedQuotaCount > 0) {
      stampMain = '납부 미달 경고';
      stampSub = `경고 기록 · ${weekNum}주차`;
      stampClass = 'dossier-stamp is-danger';
    } else if (log.starvation) {
      stampMain = '식량 부족 경고';
      stampSub = `위험 기록 · ${weekNum}주차`;
      stampClass = 'dossier-stamp is-danger';
    } else if (allQuotasPaid) {
      stampMain = `${weekNum}주차 완납`;
      stampSub = `정상 승인 · ${weekNum}주차`;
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
    const bonuses = log.bonuses || { highTrustDays: 0, food: 0, workforce: 0, lowScrutinyDays: 0, material: 0 };
    const bonusChips = [];
    if (bonuses.food > 0) bonusChips.push(paperChip(`식량 + ${bonuses.food}`, 'gain'));
    if (bonuses.material > 0) bonusChips.push(paperChip(`자재 + ${bonuses.material}`, 'gain'));
    if (bonuses.workforce > 0) bonusChips.push(paperChip(`인력 + ${bonuses.workforce}`, 'gain'));

    const expenseChips = [paperChip(`식량 - ${Math.abs(log.consumption.food || 0)}`, 'loss')];
    if (log.consumption.materialUpkeep) {
      expenseChips.push(paperChip(`자재 - ${Math.abs(log.consumption.materialUpkeep)}`, 'loss'));
    }
    if (log.consumption.workforceFatigue) {
      expenseChips.push(paperChip(`인력 - ${Math.abs(log.consumption.workforceFatigue)}`, 'loss'));
    }
    if (log.consumption.auditScrutiny > 0) {
      expenseChips.push(paperChip(`⚠ 감시도 + ${log.consumption.auditScrutiny}`, 'scrutiny-danger'));
    }

    const section1Rows = [
      el('tr', {}, [
        el('td', {}, [
          el('span', { className: 'dossier-item-title', text: `[얻는 자원] 주간 생산 합계 (${daysSpan}일간)` }),
          el('span', {
            className: 'dossier-item-sub',
            text: `${rangeStr} 동안 작업 인력이 생산한 식량(÷15)·자재(÷10) 합계`,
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
          el('span', { className: 'dossier-item-title', text: '[얻는 자원] 중앙 지원 & 운영 보너스' }),
          el('span', {
            className: 'dossier-item-sub',
            text:
              supportSuspendedDays === 0
                ? `중앙 지원 ${supportActiveDays}일 · 자발 협력 ${bonuses.highTrustDays}일 · 모범 배당 ${bonuses.lowScrutinyDays}일`
                : `지원 ${supportActiveDays}일 / 중단 ${supportSuspendedDays}일 · 자발 협력 ${bonuses.highTrustDays}일 · 모범 배당 ${bonuses.lowScrutinyDays}일`,
          }),
        ]),
        el('td', { className: 'col-val' }, [
          el(
            'div',
            { className: 'paper-chip-wrap' },
            log.support.food > 0 || log.support.material > 0 || bonusChips.length > 0
              ? [
                  ...(log.support.food > 0 ? [paperChip(`지원 식량 + ${log.support.food}`, 'gain')] : []),
                  ...(log.support.material > 0 ? [paperChip(`지원 자재 + ${log.support.material}`, 'gain')] : []),
                  ...bonusChips,
                ]
              : [paperChip('지원·보너스 없음 (0)', 'loss')],
          ),
        ]),
      ]),
      el('tr', {}, [
        el('td', {}, [
          el('span', { className: 'dossier-item-title', text: `[쓰는 자원] 주간 고정 지출 (${daysSpan}일간)` }),
          el('span', {
            className: 'dossier-item-sub',
            text: '매일 식량(-11) · 시설 유지비(-4) · 교대 피로(-2) · 5일차 이후 감시 압박(+3) 합계',
          }),
        ]),
        el('td', { className: 'col-val' }, [
          el('div', { className: 'paper-chip-wrap' }, expenseChips),
        ]),
      ]),
    ];

    const section2Rows = [];
    for (const q of weekQuotas) {
      const qDayText = q.day ? `${q.day}일차 ` : '';
      const tierLabel = q.tierLabel || (q.paid ? '평균치' : '내지 않음');
      const isGoodTier = q.tier === 'overpay' || q.tier === 'standard' || (q.paid && !q.tier);
      const isWarnTier = q.tier === 'underpay';
      const rowCls = isGoodTier ? 'row-success' : isWarnTier ? 'row-warn' : 'row-alert';

      const qChips = [];
      if (q.materialDelta < 0) {
        qChips.push(paperChip(`자재 - ${Math.abs(q.materialDelta)}`, 'loss'));
      } else {
        qChips.push(paperChip('자재 0 소모', 'neutral'));
      }
      if (q.scrutinyDelta < 0) {
        qChips.push(paperChip(`감시도 - ${Math.abs(q.scrutinyDelta)}`, 'gain'));
      } else if (q.scrutinyDelta > 0) {
        qChips.push(paperChip(`⚠ 감시도 + ${q.scrutinyDelta}`, 'scrutiny-danger'));
      }
      if (q.trustDelta < 0) {
        qChips.push(paperChip(`신뢰 - ${Math.abs(q.trustDelta)}`, 'loss'));
      }

      const subDesc =
        q.tier === 'overpay'
          ? '초과 납부 우수 실적 인정 · 감시도 대폭 하락'
          : q.tier === 'standard' || (q.paid && !q.tier)
            ? '정규 납부 통과 · 감시도 하락'
            : q.tier === 'underpay'
              ? '자재 절약 축소 납부 · 미납 경고는 회피했으나 회계 감찰 대상'
              : `납부 거부 · 누적 거부 ${state.missedQuota}/${QUOTA_EFFECTS.maxMissedBeforeTakeover}회`;

      section2Rows.push(
        el('tr', { className: rowCls }, [
          el('td', {}, [
            el('span', {
              className: 'dossier-item-title',
              text: `[${tierLabel}] ${qDayText}정기 자재 납부 (제출 ${q.amountPaid ?? 0} / 기준 ${q.required})`,
            }),
            el('span', {
              className: 'dossier-item-sub',
              text: subDesc,
            }),
          ]),
          el('td', { className: 'col-val' }, [el('div', { className: 'paper-chip-wrap' }, qChips)]),
        ]),
      );
    }

    for (const dis of weekDisasters) {
      const disChips = [];
      for (const key of RESOURCE_KEYS) {
        const val = dis.deltas?.[key];
        if (!val) continue;
        if (key === 'scrutiny' && val > 0) {
          disChips.push(paperChip(`⚠ 감시도 + ${val}`, 'scrutiny-danger'));
        } else {
          const fav = isFavorableDelta(key, val);
          disChips.push(paperChip(formatResourceChangeText(key, val), fav ? 'gain' : 'loss'));
        }
      }
      section2Rows.push(
        el('tr', { className: 'row-alert' }, [
          el('td', {}, [
            el('span', {
              className: 'dossier-item-title',
              text: `[대재앙 · ${dis.code || 'DIS'}] ${dis.day}일차 ${dis.title}`,
            }),
            el('span', {
              className: 'dossier-item-sub',
              text: dis.summary || '예기치 못한 대규모 재앙이 하이브를 강타했습니다.',
            }),
          ]),
          el('td', { className: 'col-val' }, [el('div', { className: 'paper-chip-wrap' }, disChips)]),
        ]),
      );
    }

    if (log.starvation) {
      const stDays = log.starvation.days || 1;
      section2Rows.push(
        el('tr', { className: 'row-alert' }, [
          el('td', {}, [
            el('span', { className: 'dossier-item-title', text: `[경고] 식량 바닥 피해 (${stDays}일 발생)` }),
            el('span', { className: 'dossier-item-sub', text: '식량이 0이 되어 인력과 주민 신뢰가 줄었습니다' }),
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

    if (log.upkeepShortage) {
      const upDays = log.upkeepShortage.days || 1;
      section2Rows.push(
        el('tr', { className: 'row-alert' }, [
          el('td', {}, [
            el('span', { className: 'dossier-item-title', text: `[설비 정비 부족] 유지 자재 고갈 (${upDays}일 발생)` }),
            el('span', { className: 'dossier-item-sub', text: '일일 유지 자재(-4)를 대지 못해 작업 효율과 신뢰가 하락했습니다' }),
          ]),
          el('td', { className: 'col-val' }, [
            el('div', { className: 'paper-chip-wrap' }, [
              paperChip(`인력 - ${Math.abs(log.upkeepShortage.workforceDelta)}`, 'loss'),
              paperChip(`신뢰 - ${Math.abs(log.upkeepShortage.trustDelta)}`, 'loss'),
            ]),
          ]),
        ]),
      );
    }

    if (log.protectionPenalty) {
      const dmgDays = log.protectionPenalty.days || 1;
      const protChips = [paperChip(`인력 - ${Math.abs(log.protectionPenalty.workforceDelta)}`, 'loss')];
      if (log.protectionPenalty.materialDelta) {
        protChips.push(paperChip(`자재 - ${Math.abs(log.protectionPenalty.materialDelta)}`, 'loss'));
      }
      section2Rows.push(
        el('tr', { className: 'row-alert' }, [
          el('td', {}, [
            el('span', { className: 'dossier-item-title', text: `[시설 피해] 보호망 손상 (${dmgDays}일 누적)` }),
            el('span', { className: 'dossier-item-sub', text: '손상된 보호망을 고치지 않아 인력과 자재 피해가 쌓였습니다' }),
          ]),
          el('td', { className: 'col-val' }, [el('div', { className: 'paper-chip-wrap' }, protChips)]),
        ]),
      );
    }

    if (endingTriggered && endingData) {
      section2Rows.push(
        el('tr', { className: isFailure ? 'row-alert' : 'row-success' }, [
          el('td', {}, [
            el('span', {
              className: 'dossier-item-title',
              text: isFailure ? '[긴급 통보] 하이브 관리 종료' : '[최종 평가] 14일 관리 평가 완료',
            }),
            el('span', {
              className: 'dossier-item-sub',
              text: `결과: ${endingData.title} (${endingData.code})`,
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
            el('span', { className: 'dossier-item-title', text: '특별한 문제 없음' }),
            el('span', { className: 'dossier-item-sub', text: '이번 주 시설과 배급이 모두 무난하게 유지되었습니다' }),
          ]),
          el('td', { className: 'col-val' }, [
            el('div', { className: 'paper-chip-wrap' }, [paperChip('정상', 'neutral')]),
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
        beforePin = el('div', { className: 'graph-before-pin', title: `이전: ${before}` });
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
          el('span', { text: metaInfo.label }),
        ]),
        el('div', { className: 'graph-track-wrap' }, [
          el(
            'div',
            {
              className: 'graph-track',
              role: 'img',
              'aria-label': `${metaInfo.label}: ${before}에서 ${after} (${diff === 0 ? '변동 없음' : formatSigned(diff)})`,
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
        el('span', { text: '0~100 자원 변화 폭 (감시도 60선 = 중앙 지원 중단)' }),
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
      ? `HIVE-017 긴급 종료 보고서 (${rangeStr})`
      : endingTriggered
        ? `HIVE-017 ${weekNum}주차 최종 보고서 (${rangeStr})`
        : `HIVE-017 ${weekNum}주차 주간 보고서 (${rangeStr})`;

    const nextBtnLabel = endingTriggered
      ? '보고서 확인 · 최종 결과 보기'
      : `${weekNum}주차 보고서 확인 · ${log.nextDay}일차 (${weekNum + 1}주차) 시작`;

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
        el('span', { text: `기밀 문서 · ${weekNum}주차 주간 보고서` }),
        el('span', { text: `문서 ${docId}` }),
      ]),
      el('div', { className: 'dossier-inner' }, [
        el('header', { className: 'dossier-header' }, [
          el('div', { className: 'dossier-title-group' }, [
            createDossierSealSvg(),
            el('div', { className: 'dossier-title-block' }, [
              el('span', { className: 'dossier-agency', text: '비키퍼 중앙 관리본부 · 주간 평가 문서' }),
              el('h2', { className: 'dossier-title', text: reportTitle }),
              el('div', { className: 'dossier-subject' }, [
                '보안 코드: ',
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
            el('span', { className: 'dossier-meta-k', text: '담당 구역' }),
            el('span', { className: 'dossier-meta-v', text: 'HIVE-017 (외곽 중계)' }),
          ]),
          el('div', { className: 'dossier-meta-cell' }, [
            el('span', { className: 'dossier-meta-k', text: '대상 기간' }),
            el('span', { className: 'dossier-meta-v', text: `${weekNum}주차 (${rangeStr})` }),
          ]),
          el('div', { className: 'dossier-meta-cell' }, [
            el('span', { className: 'dossier-meta-k', text: '담당 확인관' }),
            el('span', { className: 'dossier-meta-v' }, [
              '확인관-',
              el('span', { className: 'dossier-redacted', text: '0412' }),
            ]),
          ]),
        ]),

        el('section', { className: 'dossier-section' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: '01 · 주간 수입(얻는 자원) 및 지출(쓰는 자원)' }),
            el('span', { text: '주간 합계' }),
          ]),
          el('table', { className: 'dossier-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: '항목 및 설명' }),
                el('th', { className: 'col-val', text: '변동 합계' }),
              ]),
            ]),
            el('tbody', {}, section1Rows),
          ]),
        ]),

        el('section', { className: 'dossier-section' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: '02 · 정기 납부 · 대재앙 · 주요 사건' }),
            el('span', { text: `정규 납부 ${state.paidCount} · 거부 ${state.missedQuota} · 재앙 ${state.disasterCount || 0}` }),
          ]),
          el('table', { className: 'dossier-table' }, [
            el('tbody', {}, section2Rows),
          ]),
        ]),

        el('section', { className: 'dossier-section' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: `03 · ${weekNum}주차 자원 변화 그래프 (${rangeStr})` }),
            el('span', { text: '주간 그래프' }),
          ]),
          graphBox,
        ]),

        el('footer', { className: 'dossier-signoff' }, [
          el('div', { className: 'dossier-sig-block' }, [
            el('span', { text: '관리자 확인 서명 (HIVE-017)' }),
            el('div', { className: 'dossier-sig-row' }, [
              createSignatureSvg(),
              el('span', { className: 'dossier-sig-tag', text: '확인 대기' }),
            ]),
          ]),
          el('div', { className: 'dossier-barcode-block' }, [
            createBarcodeSvg(),
            el('span', { text: `기록 번호 #${state.seed}-W${weekNum}` }),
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
        el('div', { className: 'keyboard-hint', text: '단축키: [Enter] 또는 [Space]로 계속 진행' }),
      ]),
    ]);

    const folderWrap = el('div', { className: 'dossier-folder-wrap' }, [
      el('div', { className: 'dossier-folder-tab' }, [
        el('span', { text: '서류철 · HIVE-017' }),
        el('span', { style: 'opacity:0.55;', text: '|' }),
        el('span', { text: `${weekNum}주차 (${rangeStr})` }),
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
        el('div', { className: 'stat-label', text: '버틴 기간' }),
        el('div', { className: 'stat-value', text: `${survivedDays}일 / ${MAX_DAYS}일` }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '정기 납부 결과' }),
        el('div', { className: 'stat-value', text: `성공 ${state.paidCount}회 · 실패 ${state.missedQuota}회` }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '최종 자원 (식량/자재/인력/신뢰/감시도)' }),
        el('div', {
          className: 'stat-value',
          text: `${state.resources.food} / ${state.resources.material} / ${state.resources.workforce} / ${state.resources.trust} / ${state.resources.scrutiny}`,
        }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '모은 기록' }),
        el('div', {
          className: 'stat-value',
          text: `엔딩 ${meta.unlockedEndings.length}/${endings.length} · 업적 ${(meta.unlockedAchievements || []).length}/${achievements.length}`,
        }),
      ]),
    ]);

    const chronicleRecap = el('section', { className: 'chronicle-panel' }, [
      el('div', { className: 'chronicle-head' }, [
        el('span', { text: `이번 플레이 전체 기록 (시드 #${state.seed})` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '시드 복사',
          onClick: () => actions.copySeed(state.seed),
        }),
      ]),
      el(
        'div',
        { className: 'chronicle-list' },
        buildChronicleEntries(state.history, { newestFirst: false, showResult: true }),
      ),
    ]);

    return el('main', { className: 'main-stage' }, [
      el('section', { className: cardClass }, [
        el('div', { className: 'feed-header-strip' }, [
          el('span', { text: '최종 평가 결과' }),
          el('span', { text: ending.code }),
        ]),
        el('div', {
          className: `ending-code${isFailure ? ' is-failure' : ''}`,
          text: `${ending.code} · ${isFailure ? '관리 실패' : '생존 성공'}`,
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
            text: '결과 요약 복사',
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
            text: '처음 화면으로',
            onClick: () => actions.goToMenu(),
          }),
        ]),
      ]),
      chronicleRecap,
    ]);
  }

  function renderModal(activeModal, state, meta, corruptInfo, eventPopupOpen, quotaPopupOpen) {
    modalRoot.replaceChildren();

    // 일반 모달이 열려 있지 않고 납부 팝업 또는 사건 팝업이 켜져 있으면 표시
    if (!activeModal) {
      if (state?.phase === PHASES.QUOTA && quotaPopupOpen) {
        renderQuotaPopup(state);
      } else if (state?.phase === PHASES.EVENT && eventPopupOpen) {
        renderEventPopup(state);
      }
      return;
    }

    let title = '';
    const bodyChildren = [];
    const footerChildren = [];

    if (activeModal === 'restart') {
      const displayDay =
        state?.phase === PHASES.SETTLEMENT && state.lastSettlementLog
          ? state.lastSettlementLog.day
          : state?.day || 1;
      title = '다시시작 확인';
      bodyChildren.push(
        el('p', {
          className: 'record-body',
          text: `진행 중인 ${displayDay}일차 기록(시드 #${state?.seed || '-'})을 끝내고 1일차부터 새로 시작합니다. 이미 열어둔 도감·엔딩·업적은 그대로 남습니다.`,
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
          text: '취소',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'chronicle') {
      title = `전체 관제 연대기 (시드 #${state?.seed || '-'})`;
      bodyChildren.push(
        el(
          'div',
          { className: 'chronicle-list is-full' },
          buildChronicleEntries(state?.history || [], { newestFirst: false, showResult: true }),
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
      title = `업적 · 관리자 칭호 (${unlockedSet.size}/${achievements.length})`;

      bodyChildren.push(
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: `현재 칭호: [${currentTitle}]` }),
            el('div', { className: 'setting-sub', text: '업적을 달성하면 새 관리자 칭호를 골라 달 수 있습니다.' }),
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
                    text: equipped ? '사용 중' : '칭호 달기',
                    onClick: () => actions.selectTitle(ach.rewardTitle),
                  })
                : el('span', { text: '잠금' }),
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
      title = 'HIVE-017 게임 안내';
      bodyChildren.push(
        el('p', {
          className: 'record-body',
          text: '당신은 외곽 중계 하이브(HIVE-017)의 새 관리자입니다. 14일(2주) 동안 매일 3번(오전·오후·야간) 도착하는 보고를 팝업에서 확인하고 결정하세요. 선택한 내용과 결과는 메인 화면 기록에 바로 쌓이며, 7일차와 14일차 마감 시 주간 보고서가 도착합니다.',
        }),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '선택지 자원 표시 보는 법' }),
          el('p', {
            className: 'record-body',
            text: '초록색(예: 자재 + 6, 감시도 - 5)은 이득, 빨간색(예: 자재 - 6)은 손실입니다. 빨간 빗금 경고(⚠ 감시도 + 8)는 중앙 감시가 위험하게 올라간다는 뜻입니다.',
          }),
        ]),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '얻는 자원 vs 쓰는 자원 (매일 자동 정산)' }),
          el('p', {
            className: 'record-body',
            text: '얻는 자원: 인력 생산(식량 인력÷15, 자재 인력÷10), 중앙 지원(감시도 60 미만 시 식량 +2/자재 +2), 신뢰 76↑ 자발 협력(인력 +2/식량 +2), 감시도 20↓ 모범 배당(자재 +3). 쓰는 자원: 식량 -11, 시설 유지 자재 -4, 교대 피로 인력 -2, 5일차 이후 감시도 압박 +3. (보호망 손상 시 매일 인력 -4, 자재 -2 추가)',
          }),
        ]),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '정기 자재 납부 4단계 선택 (3·6·9·12·14일차)' }),
          el('p', {
            className: 'record-body',
            text: '납부일 야간 교대가 끝나면 제출량을 직접 고릅니다. [많이 냄(150%)] 감시도 -12 · 정규 인정 / [평균치(100%)] 감시도 -4 · 정규 인정 / [적게 냄(50%)] 감시도 +9 · 미납 경고 회피 / [내지 않음(0%)] 감시도 +22 · 신뢰 -5 · 미납 누적(3회 시 즉시 접수).',
          }),
          el('table', { className: 'quota-table-mini' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: '납부일' }),
                ...Object.keys(QUOTA_TABLE).map((d) => el('th', { text: `${d}일차` })),
              ]),
            ]),
            el('tbody', {}, [
              el('tr', {}, [
                el('td', { text: '기준 자재' }),
                ...Object.values(QUOTA_TABLE).map((amt) => el('td', { text: String(amt) })),
              ]),
            ]),
          ]),
        ]),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '확률적 대재앙 & 조건부 특수 사건' }),
          el('p', {
            className: 'record-body',
            text: '4~13일차 사이 하루 마감 시 확률적으로 큰 재앙(방사선 폭풍, 발전기 폭발, 곰팡이 대창궐 등)이 닥칠 수 있으며, 보호망 손상·높은 감시도일수록 확률이 올라갑니다. 또한 앞서 선택한 경로(초과·축소 납부, 암시장 거래, 명령 거부 등), 보유 자원 과잉/부족, 감시도 구간에 따라 [특수 사건]이 발동합니다.',
          }),
        ]),
        el('div', { className: 'record-item' }, [
          el('div', { className: 'record-title', text: '편의 기능 & 단축키' }),
          el('p', {
            className: 'record-body',
            text: '같은 시드 번호를 입력하면 같은 사건 순서로 다시 도전할 수 있습니다. [Enter]/[Space]로 도착한 보고 팝업을 열고, [1][2][3]으로 선택하며, [Esc]로 잠시 닫고 기록을 볼 수 있습니다.',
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
      title = `기밀 도감 (${meta.unlockedRecords.length}/${records.length})`;
      for (const rec of records) {
        const unlocked = meta.unlockedRecords.includes(rec.id);
        bodyChildren.push(
          el('article', { className: `record-item${unlocked ? '' : ' is-locked'}` }, [
            el('div', { className: 'record-head' }, [
              el('span', { className: 'record-title', text: unlocked ? `${rec.id} · ${rec.title}` : `${rec.id} · [잠긴 기록]` }),
              el('span', { className: 'record-code', text: unlocked ? rec.code : '잠금' }),
            ]),
            el('p', {
              className: 'record-body',
              text: unlocked ? rec.body : '관련 사건을 겪으면 이 기록을 읽을 수 있습니다.',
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
      title = `엔딩 기록 (${meta.unlockedEndings.length}/${endings.length})`;
      for (const end of endings) {
        const unlocked = meta.unlockedEndings.includes(end.id);
        bodyChildren.push(
          el('article', { className: `record-item${unlocked ? '' : ' is-locked'}` }, [
            el('div', { className: 'record-head' }, [
              el('span', {
                className: 'record-title',
                text: unlocked ? `${end.title} (${end.type === 'survival' ? '생존' : '실패'})` : '[아직 보지 못한 엔딩]',
              }),
              el('span', { className: 'record-code', text: end.code }),
            ]),
            el('p', {
              className: 'record-body',
              text: unlocked ? end.summary : '특정 조건으로 게임을 마치면 이 엔딩이 기록됩니다.',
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
      title = '화면 · 소리 설정';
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
            el('div', { className: 'setting-label', text: '효과음' }),
            el('div', { className: 'setting-sub', text: '버튼 클릭 및 경고 알림 소리 켜기/끄기' }),
          ]),
          el('button', {
            type: 'button',
            className: `btn btn-sm ${meta.settings.muted ? '' : 'btn-secondary'}`,
            text: meta.settings.muted ? '꺼짐' : '켜짐',
            onClick: () => actions.toggleMute(),
          }),
        ]),
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: `소리 크기 (${Math.round(meta.settings.volume * 100)}%)` }),
          ]),
          volSlider,
        ]),
        el('div', { className: 'setting-row' }, [
          el('div', {}, [
            el('div', { className: 'setting-label', text: '모니터 화면선 효과' }),
            el('div', { className: 'setting-sub', text: '상황실 옛 모니터 느낌의 얇은 가로줄 효과' }),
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
            el('div', { className: 'setting-label', text: '진행 중인 판 초기화' }),
            el('div', { className: 'setting-sub', text: '열어둔 도감·엔딩·업적은 남고 현재 진행만 지워집니다.' }),
          ]),
          el('button', {
            type: 'button',
            className: 'btn btn-sm btn-danger',
            text: '진행 지우기',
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
      title = '저장 기록 오류';
      bodyChildren.push(
        el('p', {
          className: 'record-body',
          text: corruptInfo?.reason || '저장된 진행 기록을 읽는 중 문제가 생겼습니다.',
        }),
        el('p', {
          className: 'record-body',
          text: '안전을 위해 기존 기록은 자동으로 지우지 않았습니다. 아래 버튼을 누르면 문제가 생긴 진행 기록만 비우고 새로 시작할 수 있습니다.',
        }),
      );
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: '그대로 닫기',
          onClick: () => actions.closeModal(),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-danger',
          text: '오류 기록 지우기',
          onClick: () => actions.confirmResetCorrupted(),
        }),
      );
    }

    const closeBtn = el('button', {
      type: 'button',
      className: 'icon-btn',
      text: '✕',
      'aria-label': '창 닫기',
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

  function render({
    state,
    savedRun,
    meta,
    memoryMode,
    activeModal,
    eventPopupOpen = false,
    quotaPopupOpen = false,
    corruptInfo,
    seedInputValue,
    recentResourceDeltas = null,
  }) {
    applyGlobalEffects(state, meta);
    appRoot.replaceChildren();

    let screenChildren;
    if (!state || state.phase === PHASES.MENU) {
      screenChildren = [renderMenu(savedRun, meta, memoryMode, seedInputValue)];
    } else {
      let mainView;
      if (state.phase === PHASES.EVENT) {
        mainView = renderEventView(state);
      } else if (state.phase === PHASES.QUOTA) {
        mainView = renderQuotaView(state);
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
          renderResourceSidebar(state, memoryMode, recentResourceDeltas),
          mainView,
        ]),
      ];
    }

    appRoot.appendChild(wrapInMonitorFrame(state, screenChildren));
    renderModal(activeModal, state, meta, corruptInfo, eventPopupOpen, quotaPopupOpen);
  }

  return {
    render,
    showToast,
    isLocked: () => inputLocked,
  };
}
