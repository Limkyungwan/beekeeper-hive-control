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
  computeOutcomeSuccessChance,
  estimateDailyBalance,
  getChoiceAvailability,
  getNextQuotaInfo,
  getQuotaOptions,
} from '../core/engine.js';
import { resolveCityVisual } from '../core/cityVisuals.js';
import { analyzePlayStyle } from '../core/playstyle.js';
import { DEFAULT_MANAGER_TITLE } from '../infra/storage.js';

const CATEGORY_LABELS = {
  order: '중앙 지시',
  resident: '주민 문제',
  facility: '시설 점검',
  external: '외부 상황',
  info: '통신 기록',
  narrative: '주요 평가',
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

/**
 * 긴 한국어 줄글을 문장부호(. ? ! …) 기준으로 자연스럽게 분리한다.
 * 닫는 따옴표/괄호는 직전 문장에 유지하며 숫자·버전 표기(v2.2 등)는 분리하지 않는다.
 */
function splitReadableSentences(rawText) {
  const text = String(rawText ?? '').trim();
  if (!text) return [];

  const blocks = text.split(/\n+/).map((b) => b.trim()).filter(Boolean);
  const sentences = [];

  for (const block of blocks) {
    let start = 0;
    for (let i = 0; i < block.length; i += 1) {
      const ch = block[i];
      if (ch !== '.' && ch !== '?' && ch !== '!' && ch !== '…') continue;

      // 소수점/버전 번호(예: v2.2, 1.5) 예외 처리
      if (ch === '.' && i > 0 && i + 1 < block.length && /\d/.test(block[i - 1]) && /\d/.test(block[i + 1])) {
        continue;
      }

      // 연속 문장부호 및 닫는 따옴표/괄호까지 문장 끝에 포함
      let end = i;
      while (end + 1 < block.length && /[.?!…"”’'"\])}]/.test(block[end + 1])) {
        end += 1;
      }

      const nextIdx = end + 1;
      if (nextIdx >= block.length || /\s/.test(block[nextIdx])) {
        const piece = block.slice(start, nextIdx).trim();
        if (piece) sentences.push(piece);
        start = nextIdx;
        while (start < block.length && /\s/.test(block[start])) start += 1;
        i = start - 1;
      }
    }

    if (start < block.length) {
      const tail = block.slice(start).trim();
      if (tail) sentences.push(tail);
    }
  }

  return sentences;
}

/**
 * 짧은~중간 줄글용: 문장 단위로 깔끔하게 줄바꿈(행간 유지)해 DOM 노드로 반환한다.
 */
function renderReadableLines(text, className = 'readable-prose', tag = 'div') {
  const sentences = splitReadableSentences(text);
  if (sentences.length <= 1) {
    return el(tag, { className, text: sentences[0] || String(text ?? '') });
  }
  return el(
    tag,
    { className: `${className} is-multiline` },
    sentences.map((sent) => el('span', { className: 'prose-line', text: sent })),
  );
}

/**
 * 긴 서사/도감/에필로그용: 문장 분리 + 적정 길이·문장 수 기준으로 문단 나눔(<p>)을 적용한다.
 */
function renderReadableParagraphs(text, className = 'readable-prose is-paragraphs', { maxCharsPerPara = 110, maxSentencesPerPara = 2 } = {}) {
  const sentences = splitReadableSentences(text);
  if (sentences.length <= 1) {
    return el('div', { className }, [
      el('p', { className: 'prose-para', text: sentences[0] || String(text ?? '') }),
    ]);
  }

  const groups = [];
  let current = [];
  let charCount = 0;

  for (const sent of sentences) {
    const wouldExceedChars = current.length > 0 && charCount + sent.length > maxCharsPerPara;
    const wouldExceedCount = current.length >= maxSentencesPerPara;
    if (wouldExceedChars || wouldExceedCount) {
      groups.push(current);
      current = [];
      charCount = 0;
    }
    current.push(sent);
    charCount += sent.length;
  }
  if (current.length > 0) groups.push(current);

  return el(
    'div',
    { className },
    groups.map((group) =>
      el(
        'p',
        { className: 'prose-para' },
        group.map((sent) => el('span', { className: 'prose-line', text: sent })),
      ),
    ),
  );
}

/**
 * 게임 안내 등 설명 UI에서 기존 자원 아이콘(식량/자재/인력/신뢰/감시도)을 인라인 칩으로 재사용한다.
 */
function createInlineResChip(key, labelText, tone = '') {
  const cls = ['guide-res-chip', `is-res-${key}`, tone ? `is-tone-${tone}` : ''].filter(Boolean).join(' ');
  return el('span', { className: cls }, [
    el('span', { className: 'guide-res-chip-icon', 'aria-hidden': 'true' }, [createResourceIcon(key)]),
    el('span', { className: 'guide-res-chip-text', text: labelText }),
  ]);
}

function createHexEmblem(className) {
  const svg = svgEl('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true', class: className });
  svg.append(
    svgEl('polygon', {
      points: '32,4 56,18 56,46 32,60 8,46 8,18',
      fill: '#14181d',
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
    svgEl('circle', { cx: '32', cy: '32', r: '2.6', fill: '#0e1115' }),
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
    title: '식량 (좌측 창고)',
    desc: '매일 9씩 소모됩니다. 0이 되면 굶주림 피해(인력 -11, 신뢰 -9)가 발생합니다.',
  }),
  material: Object.freeze({
    title: '자재 (우측 야적장)',
    desc: '매일 시설 유지비 4씩 소모되며, 납부일(3·6·9·12·14일)에 4단계 제출량을 직접 선택합니다.',
  }),
  workforce: Object.freeze({
    title: '인력 (가동 인원)',
    desc: '매일 식량(인력÷15)과 자재(인력÷12)를 생산하며 교대 피로로 -2 소모됩니다. 0이면 붕괴합니다.',
  }),
  trust: Object.freeze({
    title: '주민 신뢰 (중앙 거주구)',
    desc: '주요 사건과 돌발 미션의 성공 확률에 직접 영향을 줍니다. 72 이상이면 자발 협력(인력 +2, 식량 +2)과 시민 지원 사건이 열리고, 낮아지면 시위·파업·태업이 발생합니다. 0이면 내부 봉기로 실패합니다.',
  }),
  scrutiny: Object.freeze({
    title: '감시도 · 위험 수치',
    desc: '20 이하면 모범 배당(자재 +3)! 5일차부터 매일 +3씩 압박하며 60 이상은 지원 중단, 100은 즉시 접수입니다.',
  }),
});

/**
 * 제작 대기(status: "planned") 도시 상황용 임시 CCTV 시각 오버레이.
 * 전용 이미지가 적용되어 status: "ready"가 되면 자동 비활성화된다.
 */
function renderPlannedVisualOverlay(visual) {
  if (!visual?.isFallback) return null;
  const svg = svgEl('svg', {
    viewBox: '0 0 800 450',
    preserveAspectRatio: 'none',
    class: `sector-planned-overlay is-${visual.id.toLowerCase()}`,
    'aria-hidden': 'true',
  });

  if (visual.id === 'VIS_STORAGE_BLIGHT') {
    svg.append(
      svgEl('ellipse', { cx: '190', cy: '265', rx: '165', ry: '115', fill: 'rgba(138, 62, 185, 0.34)' }),
      svgEl('ellipse', { cx: '145', cy: '295', rx: '95', ry: '68', fill: 'rgba(148, 210, 62, 0.24)' }),
      svgEl('circle', { cx: '122', cy: '250', r: '18', fill: 'rgba(182, 108, 232, 0.32)' }),
      svgEl('circle', { cx: '215', cy: '290', r: '26', fill: 'rgba(162, 224, 72, 0.25)' }),
    );
  } else if (visual.id === 'VIS_EPIDEMIC') {
    svg.append(
      svgEl('rect', { x: '310', y: '250', width: '175', height: '130', rx: '8', fill: 'rgba(245, 206, 72, 0.22)', stroke: 'rgba(255, 214, 74, 0.72)', 'stroke-width': '3', 'stroke-dasharray': '10 6' }),
      svgEl('line', { x1: '398', y1: '295', x2: '398', y2: '335', stroke: 'rgba(255, 236, 148, 0.85)', 'stroke-width': '6' }),
      svgEl('line', { x1: '378', y1: '315', x2: '418', y2: '315', stroke: 'rgba(255, 236, 148, 0.85)', 'stroke-width': '6' }),
    );
  } else if (visual.id === 'VIS_DRONE_RAID') {
    svg.append(
      svgEl('ellipse', { cx: '645', cy: '285', rx: '145', ry: '105', fill: 'rgba(255, 92, 40, 0.28)' }),
      svgEl('polyline', { points: '590,195 628,240 605,270 658,315', fill: 'none', stroke: 'rgba(255, 198, 86, 0.85)', 'stroke-width': '3.5' }),
      svgEl('polyline', { points: '695,215 660,255 688,285 645,330', fill: 'none', stroke: 'rgba(255, 118, 56, 0.82)', 'stroke-width': '3.5' }),
    );
  } else if (visual.id === 'VIS_STRIKE_LOCKDOWN') {
    svg.append(
      svgEl('rect', { x: '500', y: '205', width: '255', height: '165', rx: '6', fill: 'rgba(229, 169, 59, 0.16)', stroke: 'rgba(229, 169, 59, 0.72)', 'stroke-width': '3', 'stroke-dasharray': '12 8' }),
    );
  } else if (visual.id === 'VIS_INDEPENDENT') {
    svg.append(
      svgEl('ellipse', { cx: '400', cy: '220', rx: '370', ry: '195', fill: 'none', stroke: 'rgba(235, 206, 108, 0.42)', 'stroke-width': '5' }),
    );
  } else {
    return null;
  }

  return svg;
}

function formatSigned(num) {
  return num > 0 ? `+${num}` : `${num}`;
}

function formatResourceChangeText(key, delta) {
  const meta = RESOURCE_META[key];
  const label = meta ? meta.label : key;
  const sign = delta > 0 ? '+' : '-';
  return `${label} ${sign}${Math.abs(delta)}`;
}

function isFavorableDelta(key, delta) {
  const meta = RESOURCE_META[key];
  if (!meta) return delta > 0;
  return meta.higherIsBetter ? delta > 0 : delta < 0;
}

/**
 * 연대기 / 모달용 배지 빌더
 */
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

/**
 * 메인 통제실 선택지용 절제된 소형 모노스페이스 지표 빌더 (시각 잡음 최소화)
 */
function buildCompactMetricItems(deltasObj) {
  const gains = [];
  const losses = [];

  for (const key of RESOURCE_KEYS) {
    const val = deltasObj?.[key];
    if (!val) continue;
    const favorable = isFavorableDelta(key, val);
    const isScrutinyRise = key === 'scrutiny' && val > 0;
    const cls = isScrutinyRise
      ? 'cmd-metric is-scrutiny-alert'
      : `cmd-metric ${favorable ? 'is-gain' : 'is-loss'}`;
    const text = isScrutinyRise
      ? `⚠ ${formatResourceChangeText(key, val)}`
      : formatResourceChangeText(key, val);
    const node = el('span', { className: cls, text });
    if (favorable) gains.push(node);
    else losses.push(node);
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
  if (key === 'food') return val > 10 && val <= 22;
  if (key === 'material') return val > 10 && val <= 18;
  return false;
}

export function buildResultSummaryText(state, ending, recordsTotal, managerTitle) {
  const { food, material, workforce, trust, scrutiny } = state.resources;
  const survivedDays = state.lastSettlementLog?.day || state.day;
  const resultType = ending.type === 'survival' ? '생존 완료' : '관리 종료';
  const titleStr = managerTitle ? ` [${managerTitle}]` : '';
  const style = analyzePlayStyle(state);
  return [
    `[비키퍼 : 하이브 관제실 — HIVE-017 결과 기록${titleStr}]`,
    `결과: ${ending.title} (${ending.code} · ${resultType})`,
    `운영 스타일: ${style.archetype} (${style.code} · 주민 ${style.residentLeanPct}% / 중앙 ${style.orgLeanPct}%)`,
    `버틴 기간: ${survivedDays}일 / ${MAX_DAYS}일`,
    `정기 납부: 인정 ${state.paidCount}회 / 거부 ${state.missedQuota}회 / 대재앙 ${state.disasterCount || 0}회`,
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
  intro,
  cityVisuals = [],
  actions,
}) {
  const eventMap = new Map(events.map((e) => [e.id, e]));
  const recordMap = new Map(records.map((r) => [r.id, r]));
  const endingMap = new Map(endings.map((e) => [e.id, e]));

  let inputLocked = false;
  let toastTimer = null;
  let lastAnimatedPopupKey = null;
  let activeIntroUpdater = null;

  function updateIntroScene(sceneIndex) {
    if (typeof activeIntroUpdater === 'function') {
      activeIntroUpdater(sceneIndex);
      return true;
    }
    return false;
  }

  function clearResourceDeltaBadges() {
    if (!appRoot) return;
    appRoot.querySelectorAll('.res-live-delta').forEach((node) => node.remove());
    appRoot.querySelectorAll('.res-row.is-changed-good, .res-row.is-changed-bad').forEach((row) => {
      row.classList.remove('is-changed-good', 'is-changed-bad');
    });
  }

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

  function getEventAtmosphere(ev) {
    if (!ev) return null;
    if (ev.atmosphere === 'urgent') return 'urgent';
    if (ev.atmosphere === 'covert') return 'covert';
    return null;
  }

  function applyGlobalEffects(state, meta, { eventPopupOpen = false, activeModal = null, outcomePopup = null, introOpen = false } = {}) {
    document.body.classList.toggle('crt-off', !meta.settings.crtEnabled);
    document.body.classList.toggle('danger-alert', isDangerState(state));

    const showAtmo =
      !introOpen &&
      !activeModal &&
      !outcomePopup &&
      state?.phase === PHASES.EVENT &&
      eventPopupOpen;
    const atmo = showAtmo ? getEventAtmosphere(eventMap.get(state.currentEventId)) : null;
    document.body.classList.toggle('atmo-urgent-popup', atmo === 'urgent');
    document.body.classList.toggle('atmo-covert-popup', atmo === 'covert');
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
        el('span', { className: 'bezel-unit-label', text: 'CONTROL MONITOR 01' }),
        el('span', { text: 'HIVE-017 SECTOR' }),
      ]),
      el('div', { className: 'bezel-leds' }, [
        el('span', { className: 'bezel-led-item' }, [el('span', { className: 'led-dot is-green' }), 'PWR']),
        el('span', { className: 'bezel-led-item' }, [el('span', { className: linkLedClass }), isMenu ? 'STBY' : 'LINK']),
        el('span', { className: 'bezel-led-item' }, [el('span', { className: alertLedClass }), 'ALRT']),
        el('span', { className: 'bezel-screw' }),
      ]),
    ]);

    const bottomBezel = el('div', { className: 'monitor-bezel-bottom', 'aria-hidden': 'true' }, [
      el('div', { className: 'bezel-left-meta' }, [
        el('span', { className: 'bezel-screw' }),
        el('span', { text: 'BEEKEEPER TERMINAL v3.6' }),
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

  /**
   * 미니멀 상단 커맨드 바 (핵심 일정 정보 + 정돈된 5개 유틸 버튼)
   */
  function renderTopBar(state, meta) {
    const displayDay =
      state.phase === PHASES.SETTLEMENT && state.lastSettlementLog
        ? state.lastSettlementLog.day
        : state.day;
    const nextQuota = getNextQuotaInfo(displayDay);

    const quotaText = nextQuota
      ? nextQuota.daysLeft === 0
        ? `오늘 납부 · 자재 ${nextQuota.amount}`
        : `D-${nextQuota.daysLeft} 납부(${nextQuota.day}일) · 자재 ${nextQuota.amount}`
      : '최종 평가일';

    const currentShift = state.shift || 1;
    const shiftPills =
      state.phase === PHASES.EVENT || state.phase === PHASES.QUOTA
        ? el(
            'div',
            { className: 'shift-pips', 'aria-label': `오늘 교대 (${currentShift}/${SHIFTS_PER_DAY})` },
            [1, 2, 3].map((s) =>
              el('span', {
                className: `shift-pip${s < currentShift ? ' is-done' : ''}${s === currentShift ? ' is-active' : ''}`,
                text: SHIFT_LABELS[s],
              }),
            ),
          )
        : null;

    return el('header', { className: 'hud-topbar is-clean' }, [
      el('div', { className: 'hud-identity' }, [
        createHexEmblem('hud-logo'),
        el('div', { className: 'hud-day-block' }, [
          el('span', { className: 'hud-hive-code', text: 'HIVE-017' }),
          el('span', { className: 'hud-day', text: `${displayDay}일차 / ${MAX_DAYS}일` }),
        ]),
        shiftPills,
        el('span', {
          className: `hud-quota-chip${nextQuota && nextQuota.daysLeft === 0 ? ' is-today' : ''}`,
          text: quotaText,
        }),
      ]),
      el('nav', { className: 'hud-actions is-clean', 'aria-label': '관제실 메뉴' }, [
        el('button', {
          type: 'button',
          className: 'term-nav-btn',
          text: `연대기 (${state.history.length})`,
          onClick: () => actions.openModal('chronicle'),
        }),
        el('button', {
          type: 'button',
          className: 'term-nav-btn',
          text: '아카이브',
          onClick: () => actions.openModal('archive'),
        }),
        el('button', {
          type: 'button',
          className: 'term-nav-btn',
          text: '안내',
          onClick: () => actions.openModal('tutorial'),
        }),
        el('button', {
          type: 'button',
          className: 'term-nav-btn',
          text: meta.settings.muted ? '설정 · 음소거' : '설정',
          onClick: () => actions.openModal('settings'),
        }),
        el('button', {
          type: 'button',
          className: 'term-nav-btn is-accent',
          text: '다시시작',
          onClick: () => actions.openModal('restart'),
        }),
      ]),
    ]);
  }

  /**
   * 초슬림 14일 진행 표시줄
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
      if (quota) tipParts.push(`자재 납부 기준 ${quota}`);
      if (isReportDay) tipParts.push(d === 7 ? '1주차 주간 보고서' : '2주차 최종 보고서');
      cells.push(
        el('div', {
          className: cls,
          title: tipParts.join(' · '),
          text: String(d).padStart(2, '0'),
        }),
      );
    }

    return el('div', { className: 'timeline-strip is-slim', 'aria-label': '14일 진행 상황' }, cells);
  }

  /**
   * 독립 물리 모니터 하우징 빌더 (다중 모니터 관제실 연출용)
   */
  function createHardwareMonitor({
    tag = 'section',
    unitCode,
    unitSub = '',
    bottomLabel,
    bottomRight = '',
    leds = [],
    extraClass = '',
    glassClass = '',
    ariaLabel = '',
    role = null,
    stand = false,
    standWide = false,
    screenChildren = [],
  }) {
    const ledNodes = leds.map((l) =>
      el('span', { className: 'hw-led-item' }, [
        el('span', { className: `led-dot ${l.cls || ''}`.trim() }),
        l.label,
      ]),
    );

    const topBezel = el('div', { className: 'hw-bezel-top', 'aria-hidden': 'true' }, [
      el('div', { className: 'hw-bezel-left' }, [
        el('span', { className: 'bezel-screw' }),
        el('span', { className: 'hw-unit-code', text: unitCode }),
        unitSub ? el('span', { className: 'hw-unit-sub', text: unitSub }) : null,
      ]),
      el('div', { className: 'hw-bezel-leds' }, [
        ...ledNodes,
        el('span', { className: 'bezel-screw' }),
      ]),
    ]);

    const bottomBezel = el('div', { className: 'hw-bezel-bottom', 'aria-hidden': 'true' }, [
      el('div', { className: 'hw-bezel-left' }, [
        el('span', { className: 'bezel-screw' }),
        el('span', { className: 'hw-model-label', text: bottomLabel }),
      ]),
      el('div', { className: 'hw-vent-slots' }, [
        el('span'),
        el('span'),
        el('span'),
        el('span'),
        el('span'),
      ]),
      el('div', { className: 'hw-bezel-right' }, [
        bottomRight ? el('span', { className: 'hw-bottom-right', text: bottomRight }) : null,
        el('span', { className: 'hw-micro-keys' }, [
          el('span', { className: 'hw-key-pip' }),
          el('span', { className: 'hw-key-pip' }),
          el('span', { className: 'hw-pwr-switch' }),
        ]),
        el('span', { className: 'bezel-screw' }),
      ]),
    ]);

    const standNode = stand
      ? el('div', { className: `hw-monitor-stand${standWide ? ' is-wide' : ''}`, 'aria-hidden': 'true' }, [
          el('div', { className: 'hw-stand-collar' }),
          el('div', { className: 'hw-stand-neck' }),
          el('div', { className: 'hw-stand-foot' }),
        ])
      : null;

    const props = {
      className: `hw-monitor ${extraClass}`.trim(),
    };
    if (ariaLabel) props['aria-label'] = ariaLabel;
    if (role) props.role = role;

    return el(tag, props, [
      el('div', { className: 'hw-monitor-shell' }, [
        topBezel,
        el('div', { className: `hw-monitor-glass ${glassClass}`.trim() }, [
          el('div', { className: 'hw-glass-glare', 'aria-hidden': 'true' }),
          ...screenChildren,
        ]),
        bottomBezel,
      ]),
      standNode,
    ]);
  }

  /**
   * [모니터 01 · 좌상단] 독립 CCTV 도시 중계 모니터 (데이터 주도 cityVisuals.json 연동)
   */
  function renderHiveStatusPane(state, visualOverrideId = null) {
    const visual = resolveCityVisual(state, cityVisuals, visualOverrideId);
    const imgCls = [
      'sector-feed-img',
      visual.blackout ? 'is-blackout' : '',
      visual.filterClass || '',
    ]
      .filter(Boolean)
      .join(' ');
    const isNormal = visual.severity === 'normal' || visual.severity === 'good';

    return createHardwareMonitor({
      tag: 'section',
      unitCode: 'MON-01',
      unitSub: 'CITY CCTV',
      bottomLabel: 'BK-OPTIC-017',
      bottomRight: visual.badge,
      leds: [
        { label: 'REC', cls: isNormal ? 'is-green' : 'is-red' },
        { label: 'SIG', cls: isNormal ? 'is-green' : 'is-amber' },
      ],
      extraClass: `mon-cctv sector-monitor is-${visual.severity}`,
      glassClass: 'is-cctv-glass',
      ariaLabel: `모니터 01 — HIVE-017 도시 중계 화면: ${visual.badge}, ${visual.caption}`,
      screenChildren: [
        el(
          'div',
          {
            className: 'sector-viewport is-pane-viewport is-clickable',
            role: 'button',
            tabindex: '0',
            title: '클릭하여 도시 CCTV 화면 크게 보기',
            'aria-label': `도시 CCTV 화면 확대 보기 (${visual.badge})`,
            onClick: () => actions.openModal('cctv'),
            onKeydown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                actions.openModal('cctv');
              }
            },
          },
          [
            el('img', {
              src: visual.src,
              alt: `HIVE-017 구역 현황 (${visual.badge}: ${visual.caption})`,
              className: imgCls,
              loading: 'eager',
            }),
            renderPlannedVisualOverlay(visual),
            el('div', { className: 'sector-scanlines', 'aria-hidden': 'true' }),
            el('div', { className: 'sector-reticle', 'aria-hidden': 'true' }),
            el('div', { className: 'sector-hud-top' }, [
              el('span', { className: 'sector-cam-id' }, [
                el('span', { className: isNormal ? 'led-dot is-green' : 'led-dot is-red' }),
                'LIVE · CAM-01',
              ]),
              el('span', { className: `sector-status-pill is-${visual.severity}`, text: visual.badge }),
            ]),
            el('div', { className: 'sector-zone-legend', 'aria-hidden': 'true' }, [
              el('span', { text: '좌 식량창고' }),
              el('span', { text: '중 거주구역' }),
              el('span', { text: '우 자재창고' }),
            ]),
          ],
        ),
        el('div', { className: 'sector-caption-bar' }, [
          el('span', { className: 'sector-caption-text', text: visual.caption }),
          el('button', {
            type: 'button',
            className: 'sector-zoom-btn',
            text: '확대',
            title: '도시 CCTV 전체 해상도로 확대',
            onClick: () => actions.openModal('cctv'),
          }),
        ]),
      ],
    });
  }

  /**
   * [모니터 02 · 좌하단] 콤팩트 자원 계기판 모니터 (한눈에 확인 가능한 기존 컴팩트 비중)
   */
  function renderResourceStatusPane(state, memoryMode, recentResourceDeltas) {
    const danger = isDangerState(state);
    const gaugeNodes = RESOURCE_KEYS.map((key) => {
      const metaInfo = RESOURCE_META[key];
      const val = state.resources[key];
      const isDanger = isResourceDanger(key, val);
      const warn = isResourceWarn(key, val);
      const recentDelta = recentResourceDeltas?.[key] || 0;
      const isScrutinyRise = key === 'scrutiny' && recentDelta > 0;
      const favorable = recentDelta !== 0 ? isFavorableDelta(key, recentDelta) : false;

      const cls = [
        'res-row',
        `res-${key}`,
        isDanger ? 'is-danger' : '',
        warn ? 'is-warn' : '',
        recentDelta !== 0 ? (favorable ? 'is-changed-good' : 'is-changed-bad') : '',
      ]
        .filter(Boolean)
        .join(' ');

      const barFill = el('div', { className: 'res-bar-fill' });
      barFill.style.width = `${Math.max(0, Math.min(100, val))}%`;

      const tip = RESOURCE_TOOLTIPS[key];
      const tipId = `res-tip-${key}`;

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
        el('div', { className: 'res-row-top' }, [
          el('div', { className: 'res-id-wrap' }, [
            el('div', { className: 'res-icon-wrap' }, [
              el(
                'span',
                {
                  className: 'res-icon-box is-compact',
                  tabindex: '0',
                  'aria-label': tip ? `${tip.title}: ${tip.desc}` : metaInfo.label,
                  'aria-describedby': tipId,
                },
                [createResourceIcon(key)],
              ),
              tip
                ? el('div', { id: tipId, className: 'res-tooltip', role: 'tooltip' }, [
                    el('span', { className: 'res-tooltip-title', text: tip.title }),
                    renderReadableLines(tip.desc, 'res-tooltip-desc'),
                  ])
                : null,
            ]),
            el('span', { className: 'res-name', text: metaInfo.label }),
            key === 'scrutiny' ? el('span', { className: 'res-warn-tag', text: '위험' }) : null,
          ]),
          el('div', { className: 'res-val-group' }, [
            liveDeltaNode,
            el('span', { className: 'res-val is-compact', text: String(val) }),
          ]),
        ]),
        el('div', { className: 'res-bar is-slim' }, [barFill]),
      ]);
    });

    const supportActive = state.resources.scrutiny < 60;
    const shieldDamaged = Boolean(state.flags.protectionDamaged);
    const balance = estimateDailyBalance(state);
    const disasterPct = Math.round(balance.disasterChance * 100);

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

    const activeAlerts = [];
    if (memoryMode) activeAlerts.push(el('span', { className: 'mini-status-tag is-info', text: '임시 저장' }));
    if (shieldDamaged) activeAlerts.push(el('span', { className: 'mini-status-tag is-danger', text: '보호망 손상' }));
    if (!supportActive) activeAlerts.push(el('span', { className: 'mini-status-tag is-warn', text: '지원 중단' }));
    if (state.missedQuota > 0) {
      activeAlerts.push(
        el('span', {
          className: 'mini-status-tag is-danger',
          text: `미납 ${state.missedQuota}/${QUOTA_EFFECTS.maxMissedBeforeTakeover}`,
        }),
      );
    }
    if (balance.highTrustActive) {
      activeAlerts.push(el('span', { className: 'mini-status-tag is-good', text: '자발 협력' }));
    }
    if (balance.lowScrutinyActive) {
      activeAlerts.push(el('span', { className: 'mini-status-tag is-good', text: '모범 배당' }));
    }

    const activeFlags = FLAG_KEYS.filter((k) => Boolean(state.flags?.[k]) && k !== 'protectionDamaged');
    for (const fk of activeFlags.slice(0, 3)) {
      const cls =
        fk === 'underpaidSuspicion' ||
        fk === 'disasterSurvived' ||
        fk === 'strikeActive' ||
        fk === 'smugglerDebt' ||
        fk === 'conduitPatched'
          ? 'mini-status-tag is-danger'
          : fk === 'independenceReady' ||
              fk === 'unionSupport' ||
              fk === 'archiveFound' ||
              fk === 'overpaidFavor' ||
              fk === 'civicBrigade' ||
              fk === 'clinicExpanded'
            ? 'mini-status-tag is-good'
            : 'mini-status-tag';
      activeAlerts.push(el('span', { className: cls, text: FLAG_LABELS[fk] || fk }));
    }

    const footerTelemetry = el('div', { className: 'sidebar-compact-footer is-pane-footer' }, [
      el('div', { className: 'sidebar-metric-line', title: '매일 3교대 마감 시 자동 정산되는 일일 수입·지출 합계' }, [
        el('span', { className: 'sidebar-sublabel', text: '일일 수지' }),
        el('div', { className: 'balance-pills' }, netPills),
      ]),
      el('div', { className: 'sidebar-metric-line' }, [
        el('span', {
          className: `sidebar-stat-inline ${disasterPct >= 30 ? 'is-danger' : disasterPct > 0 ? 'is-warn' : 'is-good'}`,
          text: `재앙 위험 ${disasterPct}%`,
        }),
        el('span', {
          className: 'sidebar-stat-inline',
          text: `납부 ${state.paidCount}인정 · ${state.missedQuota}거부`,
        }),
      ]),
      activeAlerts.length > 0 ? el('div', { className: 'mini-status-wrap' }, activeAlerts) : null,
      el('div', { className: 'sidebar-seed-row is-minimal' }, [
        el('span', { text: `시드 #${state.seed}` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '복사',
          onClick: () => actions.copySeed(state.seed),
        }),
      ]),
    ]);

    return createHardwareMonitor({
      tag: 'aside',
      role: 'status',
      unitCode: 'MON-02',
      unitSub: 'RESOURCE TELEMETRY',
      bottomLabel: 'BK-GAUGE-05',
      bottomRight: danger ? 'ALERT' : 'SYNC',
      leds: [
        { label: 'PWR', cls: 'is-green' },
        { label: 'ALRT', cls: danger ? 'is-red' : '' },
      ],
      extraClass: 'mon-telemetry resource-sidebar',
      glassClass: 'is-telemetry-glass',
      ariaLabel: '모니터 02 — 현재 자원 상태 계기판',
      stand: true,
      screenChildren: [
        el('div', { className: 'resource-gauge-list is-pane-gauges' }, gaugeNodes),
        footerTelemetry,
      ],
    });
  }

  /**
   * [모니터 03 · 우측 대형] 메인 관제 연대기 · 선택지 · 보고서 터미널 모니터
   */
  function renderMainLogMonitor(state, mainView) {
    const danger = isDangerState(state);
    const isEndingFail = state?.phase === PHASES.ENDING && endingMap.get(state.endingId)?.type === 'failure';
    const unitSub =
      state.phase === PHASES.SETTLEMENT
        ? 'WEEKLY DOSSIER'
        : state.phase === PHASES.ENDING
          ? 'EVALUATION SUMMARY'
          : 'LOG & COMMAND';

    return createHardwareMonitor({
      tag: 'section',
      unitCode: 'MON-03',
      unitSub,
      bottomLabel: 'BEEKEEPER MULTI-CONSOLE v3.6',
      bottomRight: state?.seed ? `SEED #${state.seed}` : 'LINKED',
      leds: [
        { label: 'PWR', cls: 'is-green' },
        { label: 'LINK', cls: 'is-green' },
        { label: 'ALRT', cls: danger || isEndingFail ? 'is-red' : '' },
      ],
      extraClass: 'mon-main-log',
      glassClass: 'is-log-glass',
      ariaLabel: '모니터 03 — 관제 연대기 및 상황 대응 터미널',
      stand: true,
      standWide: true,
      screenChildren: [mainView],
    });
  }

  /**
   * 배경 메인 관제 연대기 보드 (전체 연대기 로그 표시)
   */
  function renderMainChronicleBoard(state) {
    const unlockedIds = state.lastChoiceSnapshot?.newlyUnlockedRecords || [];
    let unlockStrip = null;
    if (unlockedIds.length > 0) {
      const recId = unlockedIds[0];
      const rec = recordMap.get(recId);
      unlockStrip = el('div', { className: 'feedback-unlock-row' }, [
        el('span', { text: `새 도감 기록 해금: [${recId}] ${rec ? rec.title : ''}` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '아카이브 보기',
          onClick: () => actions.openModal('codex'),
        }),
      ]);
    }

    return el('section', { className: 'main-log-board is-clean-board', 'aria-label': '전체 관제 연대기 기록' }, [
      el('div', { className: 'chronicle-head' }, [
        el('span', { text: `관제 연대기 · 전체 처리 기록 (${state.history.length}건)` }),
        el('button', {
          type: 'button',
          className: 'sidebar-seed-copy',
          text: '크게 보기',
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
  }

  /**
   * 메인 통제 화면 (사건 진행 중):
   * 배경에 전체 관제 연대기를 표시하고, 하단 고정 바에서 브라운관(CRT) 선택 팝업을 연다.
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
    const atmo = getEventAtmosphere(ev);

    const actionDock = el(
      'section',
      {
        className: `event-action-dock is-clean-dock${ev.special ? ' is-special' : ''}${ev.mission ? ' is-mission' : ''}${atmo ? ` is-atmo-${atmo}` : ''}`,
        'aria-label': '도착한 보고 확인',
      },
      [
        el('div', { className: 'event-dock-info' }, [
          el('div', { className: 'event-dock-meta' }, [
            el('span', {
              className: atmo === 'urgent' || ev.mission || ev.special ? 'led-dot is-red' : 'led-dot is-amber',
            }),
            el('span', {
              className: 'event-dock-slot',
              text: `${weekNum}주차 · ${state.day}일차 ${shiftLabel} (${shiftNum}/${SHIFTS_PER_DAY})`,
            }),
            atmo === 'urgent' && !ev.mission ? el('span', { className: 'urgent-pill', text: '긴급 상황' }) : null,
            atmo === 'covert' ? el('span', { className: 'covert-pill', text: '은밀 접촉' }) : null,
            ev.mission ? el('span', { className: 'mission-pill', text: '돌발 미션' }) : null,
            ev.special ? el('span', { className: 'special-pill', text: '특수 사건' }) : null,
            ev.arcLabel ? el('span', { className: 'arc-pill', text: ev.arcLabel }) : null,
            ev.special && ev.triggerHint
              ? el('span', { className: 'trigger-hint-pill', text: ev.triggerHint })
              : null,
            el('span', { className: 'briefing-cat', text: CATEGORY_LABELS[ev.category] || ev.category }),
            el('span', { className: 'event-dock-sender', text: `발신 · ${ev.sender}` }),
          ]),
          el('div', { className: 'event-dock-title', text: ev.title }),
        ]),
        el('div', { className: 'event-dock-cta' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary event-open-btn',
            text: ev.mission ? '돌발 미션 대응하기' : ev.special ? '특수 보고 확인하기' : '보고 확인 · 선택하기',
            onClick: () => actions.openEventPopup(),
          }),
          el('span', { className: 'event-dock-hint', text: '단축키 [Enter]' }),
        ]),
      ],
    );

    return el('main', { className: 'main-stage is-event-mode' }, [
      renderMainChronicleBoard(state),
      actionDock,
    ]);
  }

  /**
   * 옛 브라운관(CRT) 볼록 모니터 스타일의 고가독성 사건 선택 팝업
   */
  function renderEventPopup(state, meta, shouldAnimateOpen = false) {
    const ev = eventMap.get(state.currentEventId);
    if (!ev) return;

    const shiftNum = state.shift || 1;
    const shiftLabel = SHIFT_LABELS[shiftNum] || `${shiftNum}교대`;
    const weekNum = state.day <= 7 ? 1 : 2;
    const hoverOnly = Boolean(meta?.settings?.hoverPreviewOnly);

    const commandNodes = ev.choices.map((choice, idx) => {
      const avail = getChoiceAvailability(state, choice);
      const netDeltas = getChoiceNetDeltas(choice);
      const metricItems = buildCompactMetricItems(netDeltas);

      if (choice.outcomeCheck) {
        const pct = Math.round(computeOutcomeSuccessChance(state, choice.outcomeCheck) * 100);
        const probTone = pct >= 70 ? 'is-prob-high' : pct >= 45 ? 'is-prob-mid' : 'is-prob-low';
        metricItems.push(
          el('span', {
            className: `cmd-metric is-prob ${probTone}`,
            text: `신뢰 성공률 ${pct}%`,
          }),
        );
      }

      if (choice.setFlags?.protectionDamaged === true) {
        metricItems.push(el('span', { className: 'cmd-metric is-loss', text: '보호망 손상' }));
      } else if (choice.setFlags?.protectionDamaged === false && state.flags.protectionDamaged) {
        metricItems.push(el('span', { className: 'cmd-metric is-gain', text: '보호망 복구' }));
      }
      if (choice.setFlags?.independenceReady) {
        metricItems.push(el('span', { className: 'cmd-metric is-gain', text: '자립 설비 준비' }));
      }
      if (choice.setFlags?.civicBrigade) {
        metricItems.push(el('span', { className: 'cmd-metric is-gain', text: '정비단 결성' }));
      }
      if (choice.setFlags?.clinicExpanded) {
        metricItems.push(el('span', { className: 'cmd-metric is-gain', text: '의무실 확충' }));
      }
      if (choice.setFlags?.strikeActive === false && state.flags.strikeActive) {
        metricItems.push(el('span', { className: 'cmd-metric is-gain', text: '파업 해소' }));
      }

      if (!avail.available) {
        for (const reason of avail.reasons) {
          metricItems.push(el('span', { className: 'cmd-lock-tag', text: reason }));
        }
      }

      return el(
        'button',
        {
          type: 'button',
          className: `command-btn${hoverOnly ? ' is-hover-metrics' : ''}`,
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
          el('div', { className: 'command-main' }, [
            el('span', { className: 'command-key', text: String(idx + 1) }),
            el('span', { className: 'command-label', text: `${choice.id}. ${choice.label}` }),
            choice.outcomeCheck
              ? el('span', { className: 'cmd-trust-flag', text: '신뢰 판정' })
              : null,
          ]),
          metricItems.length > 0 ? el('div', { className: 'cmd-metrics' }, metricItems) : null,
        ],
      );
    });

    const atmo = getEventAtmosphere(ev);
    const isUrgent = atmo === 'urgent';
    const isCovert = atmo === 'covert';

    const urgentPerimeterNode = isUrgent
      ? el('div', { className: 'urgent-perimeter-flash', 'aria-hidden': 'true' }, [
          el('div', { className: 'urgent-beacon-bar is-top' }),
          el('div', { className: 'urgent-beacon-bar is-bottom' }),
          el('div', { className: 'urgent-corner-tag', text: 'EMERGENCY ALERT // 긴급 상황' }),
        ])
      : null;

    const covertSpotlightNode = isCovert
      ? el('div', { className: 'covert-spotlight-rig', 'aria-hidden': 'true' }, [
          el('div', { className: 'covert-lamp-cord' }),
          el('div', { className: 'covert-lamp-fixture' }, [
            el('div', { className: 'covert-lamp-shade' }),
            el('div', { className: 'covert-lamp-bulb' }),
          ]),
          el('div', { className: 'covert-light-cone' }),
          el('div', { className: 'covert-ambient-vignette' }),
        ])
      : null;

    const brandLabel = isCovert
      ? 'CRT-017 // ENCRYPTED LOW-LIGHT CHANNEL'
      : isUrgent
        ? 'CRT-017 // EMERGENCY OVERRIDE TERMINAL'
        : 'CRT-017 // DISPATCH TERMINAL';

    const brandStatus = isUrgent
      ? 'URGENT ALERT'
      : isCovert
        ? 'COVERT LINK'
        : ev.mission
          ? 'URGENT MISSION'
          : ev.special
            ? 'SPECIAL'
            : 'INCOMING';

    const backdrop = el(
      'div',
      {
        className: `modal-backdrop is-event-popup is-crt-backdrop${isUrgent ? ' is-atmo-urgent' : ''}${isCovert ? ' is-atmo-covert' : ''}`,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${state.day}일차 ${shiftLabel} 상황 브리핑`,
        onClick: (e) => {
          if (e.target === backdrop) actions.closeEventPopup();
        },
      },
      [
        urgentPerimeterNode,
        covertSpotlightNode,
        el('div', { className: `crt-popup-bezel${ev.special ? ' is-special' : ''}${ev.mission ? ' is-mission' : ''}${isUrgent ? ' is-atmo-urgent' : ''}${isCovert ? ' is-atmo-covert' : ''}${shouldAnimateOpen ? ' is-opening' : ''}` }, [
          el('div', { className: 'crt-bezel-brand', 'aria-hidden': 'true' }, [
            el('span', { text: brandLabel }),
            el('span', { className: 'crt-bezel-leds' }, [
              el('span', { className: isUrgent || ev.mission || ev.special ? 'led-dot is-red' : 'led-dot is-amber' }),
              el('span', { text: brandStatus }),
            ]),
          ]),
          el('div', { className: 'crt-popup-glass' }, [
            el('div', { className: 'crt-glass-noise', 'aria-hidden': 'true' }),
            el('div', { className: 'crt-glass-sweep', 'aria-hidden': 'true' }),
            el('div', { className: 'crt-glass-glare', 'aria-hidden': 'true' }),
            el('div', { className: 'crt-glass-vignette', 'aria-hidden': 'true' }),
            el('header', { className: 'briefing-header crt-popup-header' }, [
              el('div', { className: 'briefing-channel' }, [
                el('span', { className: isUrgent || ev.mission || ev.special ? 'led-dot is-red' : 'led-dot is-amber' }),
                el('span', { className: 'briefing-sender', text: `발신 · ${ev.sender}` }),
                el('span', { className: 'briefing-cat', text: CATEGORY_LABELS[ev.category] || ev.category }),
                isUrgent && !ev.mission ? el('span', { className: 'urgent-pill', text: '긴급 상황' }) : null,
                isCovert ? el('span', { className: 'covert-pill', text: '은밀 접촉' }) : null,
                ev.mission ? el('span', { className: 'mission-pill', text: '돌발 미션' }) : null,
                ev.special ? el('span', { className: 'special-pill', text: '특수 사건' }) : null,
                ev.arcLabel ? el('span', { className: 'arc-pill', text: ev.arcLabel }) : null,
                ev.special && ev.triggerHint
                  ? el('span', { className: 'trigger-hint-pill', text: ev.triggerHint })
                  : null,
              ]),
              el('div', { className: 'crt-header-right' }, [
                el('span', {
                  className: 'briefing-slot',
                  text: `${weekNum}주차 · ${state.day}일차 ${shiftLabel} (${shiftNum}/${SHIFTS_PER_DAY})`,
                }),
                el('button', {
                  type: 'button',
                  className: 'term-nav-btn crt-close-btn',
                  text: '연대기 보기 (Esc)',
                  onClick: () => actions.closeEventPopup(),
                }),
              ]),
            ]),
            el('div', { className: 'crt-popup-scroll' }, [
              el('div', { className: 'briefing-content crt-briefing-content' }, [
                el('h2', { className: 'briefing-title', text: ev.title }),
                renderReadableLines(ev.body, 'briefing-body'),
              ]),
              el('div', { className: 'command-panel crt-command-panel' }, [
                el('div', { className: 'command-panel-head' }, [
                  el('span', { text: '대응 지시 선택' }),
                  el('span', {
                    text: hoverOnly
                      ? '선택지에 마우스를 올리면 예상 변동 표시 · [설정]에서 변경 가능'
                      : '단축키 [1] [2] [3] 선택 · [설정]에서 표시 방식 변경 가능',
                  }),
                ]),
                el('div', { className: 'command-list' }, commandNodes),
              ]),
            ]),
          ]),
        ]),
      ],
    );

    modalRoot.appendChild(backdrop);
  }

  /**
   * 정기 자재 납부일(3·6·9·12·14일차) 배경 메인 화면: 전체 연대기 + 하단 납부 열기 바
   */
  function renderQuotaView(state) {
    const pq = state.pendingQuota;
    if (!pq) return renderEventView(state);
    const weekNum = pq.day <= 7 ? 1 : 2;

    const quotaDock = el(
      'section',
      { className: 'event-action-dock is-clean-dock is-quota', 'aria-label': '정기 자재 납부 선택' },
      [
        el('div', { className: 'event-dock-info' }, [
          el('div', { className: 'event-dock-meta' }, [
            el('span', { className: 'led-dot is-amber' }),
            el('span', {
              className: 'event-dock-slot',
              text: `${weekNum}주차 · ${pq.day}일차 중앙 보급 수송선 도킹`,
            }),
            el('span', { className: 'briefing-cat', text: `보유 자재 ${state.resources.material}` }),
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

    return el('main', { className: 'main-stage is-event-mode' }, [
      renderMainChronicleBoard(state),
      quotaDock,
    ]);
  }

  /**
   * 열린 철제 컨테이너 박스 적재 뷰포트 생성 (SVG DOM 전용 · hover/focus 실시간 적재 반영)
   */
  function createQuotaContainerStage(pq, state, options) {
    const optionMap = new Map(options.map((o) => [o.id, o]));
    const defaultOpt =
      options.find((o) => o.id === 'standard' && o.available) ||
      options.find((o) => o.id === 'underpay' && o.available) ||
      options.find((o) => o.available) ||
      options[options.length - 1];

    const svg = svgEl('svg', {
      viewBox: '0 0 640 192',
      class: 'quota-container-svg',
      role: 'img',
      'aria-label': '열린 철제 보급 컨테이너 적재 현황',
    });

    const defs = svgEl('defs');

    const hazardPat = svgEl('pattern', {
      id: 'quota-hazard-pat',
      width: '16',
      height: '10',
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(-35)',
    });
    hazardPat.append(
      svgEl('rect', { width: '16', height: '10', fill: '#151a21' }),
      svgEl('rect', { width: '8', height: '10', fill: '#d99e32' }),
    );
    defs.append(hazardPat);

    const makeLightGrad = (id, colorHex, peakOpacity) => {
      const grad = svgEl('linearGradient', { id, x1: '0', y1: '0', x2: '0', y2: '1' });
      grad.append(
        svgEl('stop', { offset: '0%', 'stop-color': colorHex, 'stop-opacity': String(peakOpacity) }),
        svgEl('stop', { offset: '55%', 'stop-color': colorHex, 'stop-opacity': String((peakOpacity * 0.35).toFixed(2)) }),
        svgEl('stop', { offset: '100%', 'stop-color': colorHex, 'stop-opacity': '0' }),
      );
      return grad;
    };

    defs.append(
      makeLightGrad('ctr-cone-overpay', '#6fb88a', 0.34),
      makeLightGrad('ctr-cone-standard', '#8bc0d4', 0.28),
      makeLightGrad('ctr-cone-underpay', '#e5a93b', 0.28),
      makeLightGrad('ctr-cone-skip', '#ef5350', 0.32),
    );
    svg.append(defs);

    // 1. 도크 배경 & 바닥
    svg.append(
      svgEl('rect', { x: '0', y: '0', width: '640', height: '192', fill: '#090d12' }),
      svgEl('rect', { x: '0', y: '172', width: '640', height: '20', fill: '#0e1319' }),
      svgEl('line', { x1: '0', y1: '172', x2: '640', y2: '172', stroke: '#222c37', 'stroke-width': '1' }),
    );

    // 2. 컨테이너 내부 원근 벽면/천장/바닥 (x=114..526, y=30..162)
    svg.append(
      svgEl('rect', { x: '114', y: '30', width: '412', height: '132', fill: '#0c1218' }),
      // 안쪽 뒷벽 주름 철판
      svgEl('rect', { x: '154', y: '48', width: '332', height: '94', fill: '#121a22', stroke: '#24313f', 'stroke-width': '1' }),
    );
    for (let rx = 176; rx < 486; rx += 22) {
      svg.append(
        svgEl('line', { x1: rx, y1: '48', x2: rx, y2: '142', stroke: '#1b2632', 'stroke-width': '4' }),
      );
    }

    // 원근 천장 / 좌우 측벽 / 슬랫 철판 바닥
    svg.append(
      svgEl('polygon', { points: '114,30 526,30 486,48 154,48', fill: '#151e27', stroke: '#263443', 'stroke-width': '1' }),
      svgEl('polygon', { points: '114,30 154,48 154,142 114,162', fill: '#17212b', stroke: '#293848', 'stroke-width': '1' }),
      svgEl('polygon', { points: '526,30 486,48 486,142 526,162', fill: '#17212b', stroke: '#293848', 'stroke-width': '1' }),
      svgEl('polygon', { points: '114,162 154,142 486,142 526,162', fill: '#1b242e', stroke: '#334354', 'stroke-width': '1' }),
    );
    // 바닥 적재 가이드 레일
    for (const [xTop, xBot] of [
      [212, 192],
      [286, 278],
      [354, 362],
      [428, 448],
    ]) {
      svg.append(
        svgEl('line', { x1: xTop, y1: '142', x2: xBot, y2: '162', stroke: '#283645', 'stroke-width': '1.2' }),
      );
    }

    // 3. 천장 내부 작업등 빛 원뿔 & 램프 바 (동적 색상 갱신)
    const lampCone = svgEl('polygon', {
      points: '274,39 366,39 486,158 154,158',
      fill: 'url(#ctr-cone-standard)',
      class: 'ctr-lamp-cone',
    });
    const lampHousing = svgEl('rect', {
      x: '278',
      y: '34',
      width: '84',
      height: '8',
      rx: '2',
      fill: '#202b36',
      stroke: '#3a4b5c',
      'stroke-width': '1',
    });
    const lampBulb = svgEl('rect', {
      x: '286',
      y: '36',
      width: '68',
      height: '4',
      rx: '2',
      fill: '#8bc0d4',
      class: 'ctr-lamp-bulb',
    });
    svg.append(lampCone, lampHousing, lampBulb);

    // 4. 100% 기준 적재선 (크레이트 뒤쪽 뒷벽 + 우측 벽면 눈금 마커 — 절대 겹치지 않음!)
    const targetGuide = svgEl('g', { class: 'ctr-target-guide' });
    targetGuide.append(
      svgEl('line', {
        x1: '156',
        y1: '89',
        x2: '484',
        y2: '89',
        stroke: '#e5a93b',
        'stroke-width': '1.2',
        'stroke-dasharray': '5 4',
        opacity: '0.68',
      }),
      // 우측 내벽 100% / 50% 눈금 라벨
      svgEl('line', { x1: '486', y1: '89', x2: '496', y2: '89', stroke: '#e5a93b', 'stroke-width': '1.5' }),
      svgEl('rect', { x: '490', y: '79', width: '32', height: '14', rx: '2', fill: '#0e141b', stroke: '#b5842c', 'stroke-width': '0.9' }),
    );
    const tick100Text = svgEl('text', {
      x: '506',
      y: '89',
      'text-anchor': 'middle',
      fill: '#f0be59',
      'font-size': '8.5',
      'font-family': 'monospace',
      'font-weight': '700',
    });
    tick100Text.textContent = '100%';
    targetGuide.append(tick100Text);

    targetGuide.append(
      svgEl('line', { x1: '486', y1: '117', x2: '495', y2: '117', stroke: '#6c8296', 'stroke-width': '1.1' }),
    );
    const tick50Text = svgEl('text', {
      x: '506',
      y: '120',
      'text-anchor': 'middle',
      fill: '#7d92a5',
      'font-size': '8',
      'font-family': 'monospace',
    });
    tick50Text.textContent = '50%';
    targetGuide.append(tick50Text);
    svg.append(targetGuide);

    // 5. 컨테이너 바닥 화물 파렛트 (빈 상태에서도 바닥에 놓여 있음)
    const palletGroup = svgEl('g', { class: 'ctr-pallets' });
    for (const px of [166, 326]) {
      palletGroup.append(
        svgEl('rect', { x: px, y: '146', width: '148', height: '5', rx: '1', fill: '#4b3b29', stroke: '#2c2217', 'stroke-width': '0.9' }),
        svgEl('rect', { x: px + 8, y: '151', width: '18', height: '4', fill: '#35291c' }),
        svgEl('rect', { x: px + 65, y: '151', width: '18', height: '4', fill: '#35291c' }),
        svgEl('rect', { x: px + 122, y: '151', width: '18', height: '4', fill: '#35291c' }),
      );
    }
    svg.append(palletGroup);

    // 6. 3단 자재 크레이트 (각 단 4박스, 총 12박스)
    function buildCrateRow(rowIdx, y, tierClass) {
      const g = svgEl('g', { class: `ctr-crate-row ctr-row-${rowIdx} ${tierClass}` });
      const cols = [166, 244, 322, 400];
      for (const cx of cols) {
        const isTopOverload = rowIdx === 3;
        const fillBody = isTopOverload ? '#264f3e' : '#253948';
        const fillTop = isTopOverload ? '#3a7259' : '#355064';
        const strokeMain = isTopOverload ? '#7dd4a1' : '#7eb0c6';
        const handleStroke = isTopOverload ? '#a6ebc0' : '#b2d5e6';
        const stripeFill = isTopOverload ? '#e5a93b' : '#588298';

        const crate = svgEl('g', { class: 'ctr-crate' });
        crate.append(
          svgEl('rect', { x: cx, y, width: '72', height: '24', rx: '2', fill: fillBody, stroke: strokeMain, 'stroke-width': '1.3' }),
          svgEl('rect', { x: cx + 1, y: y + 1, width: '70', height: '4.5', fill: fillTop, opacity: '0.88' }),
          svgEl('rect', { x: cx + 5, y: y + 8, width: '4', height: '11', rx: '1', fill: stripeFill, opacity: '0.9' }),
          svgEl('rect', { x: cx + 25, y: y + 9, width: '22', height: '7', rx: '1.5', fill: '#121c24', stroke: handleStroke, 'stroke-width': '1' }),
          svgEl('line', { x1: cx + 55, y1: y + 10, x2: cx + 65, y2: y + 10, stroke: handleStroke, 'stroke-width': '1', opacity: '0.65' }),
          svgEl('line', { x1: cx + 55, y1: y + 14, x2: cx + 62, y2: y + 14, stroke: handleStroke, 'stroke-width': '1', opacity: '0.45' }),
        );
        g.append(crate);
      }

      if (rowIdx === 3) {
        // 초과 적재 고정 결속 스트랩
        g.append(
          svgEl('line', { x1: '162', y1: y + 12, x2: '476', y2: y + 12, stroke: '#f0be59', 'stroke-width': '1.8', 'stroke-dasharray': '9 5', opacity: '0.92' }),
          svgEl('rect', { x: '313', y: y + 8, width: '14', height: '8', rx: '1', fill: '#e5a93b', stroke: '#191c20', 'stroke-width': '1' }),
        );
      }
      return g;
    }

    const row1 = buildCrateRow(1, 120, 'is-row-base');
    const row2 = buildCrateRow(2, 92, 'is-row-standard');
    const row3 = buildCrateRow(3, 64, 'is-row-overload');
    svg.append(row1, row2, row3);

    // 7. 미납(0%) 빈 컨테이너 경고 스탬프
    const emptyOverlay = svgEl('g', { class: 'ctr-empty-overlay' });
    emptyOverlay.append(
      svgEl('rect', {
        x: '204',
        y: '74',
        width: '232',
        height: '46',
        rx: '4',
        fill: 'rgba(32, 10, 12, 0.9)',
        stroke: '#ef5350',
        'stroke-width': '1.6',
      }),
      svgEl('rect', {
        x: '208',
        y: '78',
        width: '224',
        height: '38',
        rx: '2',
        fill: 'none',
        stroke: 'rgba(239, 83, 80, 0.35)',
        'stroke-width': '1',
        'stroke-dasharray': '4 3',
      }),
    );
    const emptyTitle = svgEl('text', {
      x: '320',
      y: '95',
      'text-anchor': 'middle',
      fill: '#ff8a80',
      'font-size': '13',
      'font-family': 'monospace',
      'font-weight': '800',
      'letter-spacing': '1.4',
    });
    emptyTitle.textContent = 'EMPTY CONTAINER';
    const emptySub = svgEl('text', {
      x: '320',
      y: '110',
      'text-anchor': 'middle',
      fill: '#f0b2b0',
      'font-size': '9.5',
      'font-family': 'sans-serif',
    });
    emptySub.textContent = '적재 자재 없음 · 중앙 미납 경고 누적';
    emptyOverlay.append(emptyTitle, emptySub);
    svg.append(emptyOverlay);

    // 8. 컨테이너 외곽 철제 프레임 + 상단 스텐실 + 하단 황흑 위험 턱 + ISO 코너 캐스팅
    svg.append(
      // 상단 빔
      svgEl('rect', { x: '96', y: '10', width: '448', height: '20', fill: '#222c37', stroke: '#4b5f73', 'stroke-width': '1.5' }),
      // 좌/우 기둥
      svgEl('rect', { x: '96', y: '30', width: '18', height: '132', fill: '#1f2832', stroke: '#46586a', 'stroke-width': '1.4' }),
      svgEl('rect', { x: '526', y: '30', width: '18', height: '132', fill: '#1f2832', stroke: '#46586a', 'stroke-width': '1.4' }),
      // 하단 턱 (황흑 위험 줄무늬 + 철판 하단 빔)
      svgEl('rect', { x: '114', y: '162', width: '412', height: '10', fill: 'url(#quota-hazard-pat)', stroke: '#3f4f5e', 'stroke-width': '1' }),
      svgEl('rect', { x: '96', y: '172', width: '448', height: '7', fill: '#25303b', stroke: '#485b6e', 'stroke-width': '1.2' }),
      // ISO 코너 잠금 캐스팅 4개
      svgEl('rect', { x: '94', y: '8', width: '22', height: '22', rx: '1', fill: '#2d3946', stroke: '#60758a', 'stroke-width': '1.4' }),
      svgEl('rect', { x: '524', y: '8', width: '22', height: '22', rx: '1', fill: '#2d3946', stroke: '#60758a', 'stroke-width': '1.4' }),
      svgEl('rect', { x: '94', y: '158', width: '22', height: '22', rx: '1', fill: '#2d3946', stroke: '#60758a', 'stroke-width': '1.4' }),
      svgEl('rect', { x: '524', y: '158', width: '22', height: '22', rx: '1', fill: '#2d3946', stroke: '#60758a', 'stroke-width': '1.4' }),
      // 코너 잠금홀
      svgEl('ellipse', { cx: '105', cy: '19', rx: '4.5', ry: '3', fill: '#0b0f14' }),
      svgEl('ellipse', { cx: '535', cy: '19', rx: '4.5', ry: '3', fill: '#0b0f14' }),
      svgEl('ellipse', { cx: '105', cy: '169', rx: '4.5', ry: '3', fill: '#0b0f14' }),
      svgEl('ellipse', { cx: '535', cy: '169', rx: '4.5', ry: '3', fill: '#0b0f14' }),
    );

    const stencilText = svgEl('text', {
      x: '124',
      y: '23.5',
      fill: '#9ab0c4',
      'font-size': '9.5',
      'font-family': 'monospace',
      'font-weight': '700',
      'letter-spacing': '0.9',
    });
    stencilText.textContent = `CTR-017 // DAY-${String(pq.day).padStart(2, '0')} CENTRAL LOGISTICS`;
    svg.append(stencilText);

    // 상단 우측 동적 상태 배지
    const headerPillRect = svgEl('rect', {
      x: '404',
      y: '13',
      width: '112',
      height: '14',
      rx: '2',
      fill: '#101820',
      stroke: '#7eb0c6',
      'stroke-width': '1',
    });
    const headerPillText = svgEl('text', {
      x: '460',
      y: '23',
      'text-anchor': 'middle',
      fill: '#9bd2e8',
      'font-size': '8.5',
      'font-family': 'monospace',
      'font-weight': '800',
    });
    headerPillText.textContent = 'STANDARD 100%';
    svg.append(headerPillRect, headerPillText);

    // 9. 양쪽으로 활짝 열린 주름 철제 컨테이너 문짝 (수직 잠금 로드 + 경첩 포함)
    // 좌측 열린 문짝
    svg.append(
      svgEl('polygon', {
        points: '96,12 20,2 20,186 96,176',
        fill: '#1b242e',
        stroke: '#52677c',
        'stroke-width': '1.6',
      }),
      svgEl('line', { x1: '78', y1: '10', x2: '78', y2: '178', stroke: '#2c3a49', 'stroke-width': '4' }),
      svgEl('line', { x1: '58', y1: '7', x2: '58', y2: '181', stroke: '#2c3a49', 'stroke-width': '4' }),
      svgEl('line', { x1: '38', y1: '5', x2: '38', y2: '184', stroke: '#2c3a49', 'stroke-width': '4' }),
      // 좌측 수직 잠금 로드 & 손잡이
      svgEl('line', { x1: '47', y1: '12', x2: '47', y2: '176', stroke: '#869bb0', 'stroke-width': '2' }),
      svgEl('rect', { x: '41', y: '104', width: '10', height: '14', rx: '1.5', fill: '#354556', stroke: '#9ab0c4', 'stroke-width': '1' }),
      // 경첩
      svgEl('rect', { x: '90', y: '34', width: '10', height: '8', rx: '1', fill: '#556a7e' }),
      svgEl('rect', { x: '90', y: '92', width: '10', height: '8', rx: '1', fill: '#556a7e' }),
      svgEl('rect', { x: '90', y: '146', width: '10', height: '8', rx: '1', fill: '#556a7e' }),
    );
    // 우측 열린 문짝
    svg.append(
      svgEl('polygon', {
        points: '544,12 620,2 620,186 544,176',
        fill: '#1b242e',
        stroke: '#52677c',
        'stroke-width': '1.6',
      }),
      svgEl('line', { x1: '562', y1: '10', x2: '562', y2: '178', stroke: '#2c3a49', 'stroke-width': '4' }),
      svgEl('line', { x1: '582', y1: '7', x2: '582', y2: '181', stroke: '#2c3a49', 'stroke-width': '4' }),
      svgEl('line', { x1: '602', y1: '5', x2: '602', y2: '184', stroke: '#2c3a49', 'stroke-width': '4' }),
      // 우측 수직 잠금 로드 & 손잡이
      svgEl('line', { x1: '593', y1: '12', x2: '593', y2: '176', stroke: '#869bb0', 'stroke-width': '2' }),
      svgEl('rect', { x: '589', y: '104', width: '10', height: '14', rx: '1.5', fill: '#354556', stroke: '#9ab0c4', 'stroke-width': '1' }),
      // 경첩
      svgEl('rect', { x: '540', y: '34', width: '10', height: '8', rx: '1', fill: '#556a7e' }),
      svgEl('rect', { x: '540', y: '92', width: '10', height: '8', rx: '1', fill: '#556a7e' }),
      svgEl('rect', { x: '540', y: '146', width: '10', height: '8', rx: '1', fill: '#556a7e' }),
    );

    const statusBadgeNode = el('span', { className: 'quota-bay-tier-pill', text: '' });
    const loadSpecNode = el('span', { className: 'quota-bay-stat', text: '' });
    const remainMatNode = el('span', { className: 'quota-bay-stat', text: '' });
    const nextScrutinyNode = el('span', { className: 'quota-bay-stat', text: '' });

    const stageEl = el('div', { className: 'quota-container-stage', 'data-tier': defaultOpt.id }, [
      el('div', { className: 'quota-container-viewport' }, [svg]),
      el('div', { className: 'quota-bay-telemetry' }, [
        statusBadgeNode,
        loadSpecNode,
        remainMatNode,
        nextScrutinyNode,
      ]),
    ]);

    const TIER_VISUALS = {
      overpay: {
        pill: 'OVERLOAD 150%',
        color: '#86d8aa',
        lamp: '#6fb88a',
        cone: 'url(#ctr-cone-overpay)',
        rows: 3,
      },
      standard: {
        pill: 'STANDARD 100%',
        color: '#9bd2e8',
        lamp: '#8bc0d4',
        cone: 'url(#ctr-cone-standard)',
        rows: 2,
      },
      underpay: {
        pill: 'SHORTFALL 50%',
        color: '#f0be59',
        lamp: '#e5a93b',
        cone: 'url(#ctr-cone-underpay)',
        rows: 1,
      },
      skip: {
        pill: 'EMPTY 0% // WARN',
        color: '#ff8a80',
        lamp: '#ef5350',
        cone: 'url(#ctr-cone-skip)',
        rows: 0,
      },
    };

    function updatePreview(tierId) {
      const opt = optionMap.get(tierId) || defaultOpt;
      const vis = TIER_VISUALS[opt.id] || TIER_VISUALS.standard;

      stageEl.setAttribute('data-tier', opt.id);
      lampCone.setAttribute('fill', vis.cone);
      lampBulb.setAttribute('fill', vis.lamp);
      headerPillRect.setAttribute('stroke', vis.color);
      headerPillText.setAttribute('fill', vis.color);
      headerPillText.textContent = vis.pill;

      row1.classList.toggle('is-loaded', vis.rows >= 1);
      row2.classList.toggle('is-loaded', vis.rows >= 2);
      row3.classList.toggle('is-loaded', vis.rows >= 3);
      emptyOverlay.classList.toggle('is-visible', vis.rows === 0);

      const afterMat = Math.max(0, state.resources.material - opt.amount);
      const afterScrutiny = Math.max(0, Math.min(100, state.resources.scrutiny + opt.scrutinyDelta));

      statusBadgeNode.className = `quota-bay-tier-pill is-tier-${opt.id}`;
      statusBadgeNode.textContent = `${opt.label} · ${opt.sublabel}`;
      loadSpecNode.textContent = `적재 자재 ${opt.amount} / 기준 ${pq.required}`;
      remainMatNode.textContent = `잔여 자재 ${state.resources.material} → ${afterMat}`;
      nextScrutinyNode.className = `quota-bay-stat ${
        opt.scrutinyDelta < 0 ? 'is-good' : opt.scrutinyDelta > 0 ? 'is-danger' : ''
      }`;
      nextScrutinyNode.textContent = `예상 감시도 ${state.resources.scrutiny} → ${afterScrutiny}`;
    }

    updatePreview(defaultOpt.id);

    return {
      element: stageEl,
      defaultTierId: defaultOpt.id,
      updatePreview,
    };
  }

  /**
   * 열린 철제 컨테이너 적재 콘솔 스타일의 정기 자재 납부 4단계 선택 팝업
   */
  function renderQuotaPopup(state, shouldAnimateOpen = false) {
    const pq = state.pendingQuota;
    if (!pq) return;

    const weekNum = pq.day <= 7 ? 1 : 2;
    const options = getQuotaOptions(state);
    const pre = pq.preQuotaSummary;
    const containerStage = createQuotaContainerStage(pq, state, options);

    const preLine = pre
      ? `오늘 정산 반영 · 생산(식량 +${pre.foodProd}, 자재 +${pre.matProd}) · ${pre.supportActive ? `중앙 지원(+${pre.foodSup}/+${pre.matSup})` : '중앙 지원 중단'} · 보유 자재 ${state.resources.material}`
      : `현재 보유 자재: ${state.resources.material}`;

    const buttonNodes = [];

    function setPreviewTier(tierId) {
      containerStage.updatePreview(tierId);
      for (const btn of buttonNodes) {
        btn.classList.toggle('is-previewing', btn.getAttribute('data-quota-tier') === tierId);
      }
    }

    const optionNodes = options.map((opt, idx) => {
      const metrics = [];
      if (opt.amount > 0) {
        metrics.push(el('span', { className: 'cmd-metric is-loss', text: `자재 -${opt.amount}` }));
      } else {
        metrics.push(el('span', { className: 'cmd-metric is-gain', text: '자재 보존' }));
      }

      if (opt.scrutinyDelta < 0) {
        metrics.push(
          el('span', { className: 'cmd-metric is-gain', text: `감시도 -${Math.abs(opt.scrutinyDelta)}` }),
        );
      } else if (opt.scrutinyDelta > 0) {
        metrics.push(
          el('span', { className: 'cmd-metric is-scrutiny-alert', text: `⚠ 감시도 +${opt.scrutinyDelta}` }),
        );
      }

      if (opt.trustDelta < 0) {
        metrics.push(
          el('span', { className: 'cmd-metric is-loss', text: `신뢰 -${Math.abs(opt.trustDelta)}` }),
        );
      }

      if (opt.countsAsPaid) {
        metrics.push(el('span', { className: 'cmd-metric is-gain', text: '정규 인정' }));
      } else if (opt.countsAsMissed) {
        metrics.push(
          el('span', {
            className: 'cmd-metric is-loss',
            text: `미납 ${state.missedQuota + 1}/${QUOTA_EFFECTS.maxMissedBeforeTakeover}`,
          }),
        );
      } else {
        metrics.push(el('span', { className: 'cmd-metric is-muted', text: '미납 회피' }));
      }

      if (!opt.available && opt.reason) {
        metrics.push(el('span', { className: 'cmd-lock-tag', text: opt.reason }));
      }

      const btn = el(
        'button',
        {
          type: 'button',
          className: `command-btn is-quota-cmd is-tier-${opt.id}${opt.id === containerStage.defaultTierId ? ' is-previewing' : ''}`,
          disabled: !opt.available,
          'data-quota-tier': opt.id,
          onMouseEnter: () => {
            if (opt.available) {
              actions.onHover();
              setPreviewTier(opt.id);
            }
          },
          onFocus: () => {
            if (opt.available) setPreviewTier(opt.id);
          },
          onClick: () => {
            if (!opt.available) return;
            withInputLock(() => actions.selectQuotaTier(opt.id));
          },
        },
        [
          el('div', { className: 'command-main-stack' }, [
            el('div', { className: 'command-main' }, [
              el('span', { className: 'command-key', text: String(idx + 1) }),
              el('span', { className: 'command-label', text: `${opt.label} · ${opt.sublabel}` }),
            ]),
            el('span', { className: 'command-desc', text: opt.description }),
          ]),
          el('div', { className: 'cmd-metrics' }, metrics),
        ],
      );
      buttonNodes.push(btn);
      return btn;
    });

    const backdrop = el(
      'div',
      {
        className: 'modal-backdrop is-event-popup is-crt-backdrop',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${pq.day}일차 정기 자재 납부 컨테이너 적재 선택`,
        onClick: (e) => {
          if (e.target === backdrop) actions.closeQuotaPopup();
        },
      },
      [
        el('div', { className: `crt-popup-bezel is-quota is-container-bay${shouldAnimateOpen ? ' is-opening' : ''}` }, [
          el('div', { className: 'crt-bezel-brand', 'aria-hidden': 'true' }, [
            el('span', { text: 'CRT-017 // CARGO CONTAINER LOADING TERMINAL' }),
            el('span', { className: 'crt-bezel-leds' }, [
              el('span', { className: 'led-dot is-amber' }),
              el('span', { text: 'BAY DOORS OPEN' }),
            ]),
          ]),
          el('div', { className: 'crt-popup-glass' }, [
            el('div', { className: 'crt-glass-noise', 'aria-hidden': 'true' }),
            el('div', { className: 'crt-glass-sweep', 'aria-hidden': 'true' }),
            el('div', { className: 'crt-glass-glare', 'aria-hidden': 'true' }),
            el('div', { className: 'crt-glass-vignette', 'aria-hidden': 'true' }),
            el('header', { className: 'briefing-header crt-popup-header' }, [
              el('div', { className: 'briefing-channel' }, [
                el('span', { className: 'led-dot is-amber' }),
                el('span', { className: 'briefing-sender', text: '발신 · 중앙 보급 수송선 도크' }),
                el('span', { className: 'briefing-cat', text: '정기 자재 적재' }),
              ]),
              el('div', { className: 'crt-header-right' }, [
                el('span', {
                  className: 'briefing-slot',
                  text: `${weekNum}주차 · ${pq.day}일차 납부 컨테이너`,
                }),
                el('button', {
                  type: 'button',
                  className: 'term-nav-btn crt-close-btn',
                  text: '연대기 보기 (Esc)',
                  onClick: () => actions.closeQuotaPopup(),
                }),
              ]),
            ]),
            el('div', { className: 'crt-popup-scroll' }, [
              el('div', { className: 'briefing-content is-quota-content crt-briefing-content' }, [
                containerStage.element,
                el('div', { className: 'quota-brief-head-row' }, [
                  el('h2', {
                    className: 'briefing-title is-quota-title',
                    text: `정기 납부 컨테이너 적재량 결정 (기준: 자재 ${pq.required})`,
                  }),
                  el('span', {
                    className: 'quota-brief-hint',
                    text: '버튼에 마우스를 올리면 컨테이너 적재 상태가 미리 표시됩니다',
                  }),
                ]),
                el('div', { className: 'quota-brief-metrics' }, [
                  el('span', { text: `기준 요구량 ${pq.required}` }),
                  el('span', { text: `보유 자재 ${state.resources.material}` }),
                  el('span', { text: `감시도 ${state.resources.scrutiny}/100` }),
                  el('span', { text: `누적 미납 ${state.missedQuota}/${QUOTA_EFFECTS.maxMissedBeforeTakeover}` }),
                ]),
                el('div', { className: 'quota-brief-sub', text: preLine }),
              ]),
              el('div', { className: 'command-panel crt-command-panel' }, [
                el('div', { className: 'command-panel-head' }, [
                  el('span', { text: '컨테이너 적재 지시 (4단계)' }),
                  el('span', { text: '단축키 [1] [2] [3] [4] · [Esc] 연대기 확인' }),
                ]),
                el('div', { className: 'command-list' }, optionNodes),
              ]),
            ]),
          ]),
        ]),
      ],
    );

    modalRoot.appendChild(backdrop);
  }

  /**
   * 관제 연대기 로그 항목 생성 (연대기 모달 & 엔딩 전체 기록용)
   */
  function buildChronicleEntries(
    history,
    { newestFirst = true, limit = null, showResult = true, highlightLatest = false } = {},
  ) {
    if (!Array.isArray(history) || history.length === 0) {
      return [
        el('div', { className: 'chronicle-entry is-empty' }, [
          el('span', { className: 'chronicle-text', text: '아직 처리된 기록이 없습니다.' }),
          el('span', {
            className: 'chronicle-sub',
            text: '상황에 대응하면 선택한 지시와 결과가 이곳에 순서대로 기록됩니다.',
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
            item.summary ? renderReadableLines(item.summary, 'chronicle-result is-disaster-body') : null,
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
        if (item.starvation) notes.push('식량 바닥 피해 (인력 -11, 신뢰 -9)');
        if (item.upkeepShortage) notes.push('시설 유지 자재 부족 (인력 -4, 신뢰 -3)');
        if (item.protectionDamaged) notes.push('보호망 손상 피해 (인력 -4, 자재 -2)');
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
      const outcomeNode = item.outcome?.checked
        ? el('div', {
            className: `outcome-tag ${item.outcome.succeeded ? 'is-success' : 'is-fail'}`,
            text: `${item.outcome.label || '신뢰 판정'} ${item.outcome.succeeded ? '성공' : '실패'} (성공률 ${item.outcome.chance}%)`,
          })
        : null;

      return el(
        'div',
        {
          className: `chronicle-entry${item.special ? ' is-special' : ''}${item.mission ? ' is-mission' : ''}${isLatest ? ' is-latest' : ''}`,
        },
        [
          el('div', { className: 'chronicle-entry-top' }, [
            el('div', { className: 'chronicle-title-wrap' }, [
              item.mission ? el('span', { className: 'mission-pill is-mini', text: '미션' }) : null,
              item.special ? el('span', { className: 'special-pill is-mini', text: '특수' }) : null,
              item.arcLabel ? el('span', { className: 'arc-pill is-mini', text: item.arcLabel }) : null,
              el('span', { className: 'chronicle-day', text: `${dayTag}${shiftStr} · ${item.eventTitle}` }),
            ]),
            item.sender ? el('span', { className: 'chronicle-sub', text: item.sender }) : null,
          ]),
          el('div', { className: 'chronicle-choice-line' }, [
            el('span', { className: 'chronicle-choice-tag', text: `선택 ${item.choiceId}` }),
            el('span', { className: 'chronicle-text', text: item.choiceLabel }),
          ]),
          outcomeNode,
          resultBody ? renderReadableLines(resultBody, 'chronicle-result') : null,
          deltaBadges.length > 0
            ? el('div', { className: 'chronicle-deltas' }, deltaBadges)
            : el('div', { className: 'chronicle-deltas' }, [
                el('span', { className: 'chronicle-sub', text: '자원 변동 없음' }),
              ]),
        ],
      );
    });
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
      el('span', { className: 'seed-box-label', text: '게임 시드 (같은 번호로 같은 흐름 재도전)' }),
      el('div', { className: 'seed-input-row' }, [
        seedInput,
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-secondary',
          text: '랜덤',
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
          text: `이어서 관제 (${resumeDay}일차 / ${MAX_DAYS}일)`,
          onClick: () => actions.resumeGame(),
        }),
      );
    }

    btnNodes.push(
      el('button', {
        type: 'button',
        className: hasResumableSave ? 'btn btn-secondary' : 'btn btn-primary',
        text: hasResumableSave ? '새로 시작 (현재 기록 덮어쓰기)' : 'HIVE-017 관제 시작',
        onClick: () => actions.startNewGame(),
      }),
    );

    const subGrid = el('div', { className: 'menu-sub-grid' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: '오프닝 인트로',
        onClick: () => actions.openIntro(),
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: '게임 안내',
        onClick: () => actions.openModal('tutorial'),
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: `아카이브 (${meta.unlockedRecords.length}/${records.length})`,
        onClick: () => actions.openModal('archive'),
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: '화면 · 소리 설정',
        onClick: () => actions.openModal('settings'),
      }),
    ]);

    const previewBanner = el('div', { className: 'menu-city-banner' }, [
      el('img', {
        src: './images/city-normal.jpg',
        alt: 'HIVE-017 도시 구역 관제 화면',
        className: 'menu-city-img',
      }),
      el('div', { className: 'sector-scanlines', 'aria-hidden': 'true' }),
      el('div', { className: 'menu-city-overlay' }, [
        el('span', { className: 'sector-cam-id' }, [
          el('span', { className: 'led-dot is-green' }),
          'HIVE-017 SECTOR // STANDBY',
        ]),
        el('span', {
          className: 'menu-title-badge',
          text: `[${meta.selectedTitle || DEFAULT_MANAGER_TITLE}]`,
        }),
      ]),
    ]);

    const cardChildren = [
      previewBanner,
      el('div', { className: 'menu-head-block' }, [
        el('h1', { className: 'menu-title', text: 'BEEKEEPER : HIVE CONTROL' }),
        el('p', { className: 'menu-subtitle', text: '비키퍼 : 하이브 관제실 — 14일 생존 관리 단말기' }),
      ]),
    ];

    if (memoryMode) {
      cardChildren.push(
        el('span', { className: 'badge badge-teal', text: '임시 세션 (브라우저 저장 제한 환경)' }),
      );
    }

    cardChildren.push(
      renderReadableLines(
        '"당신은 하이브를 지키는 관리자다. 하지만 하이브를 지켜 주는 중앙 조직은 매일 당신의 주민들에게 대가를 요구한다."',
        'menu-quote',
        'blockquote',
      ),
      seedBox,
      el('div', { className: 'menu-buttons' }, btnNodes),
      subGrid,
      el('div', { className: 'menu-settings-tip' }, [
        el('span', {
          text: '※ 선택지 예상 변동 표시(마우스 올릴 때만 / 항상 표시)·화면 효과·효과음은 [화면 · 소리 설정]에서 언제든 변경할 수 있습니다.',
        }),
      ]),
      el('div', { className: 'menu-stats' }, [
        el('span', { text: `완료 ${meta.completedRuns}회` }),
        el('span', { text: `엔딩 ${meta.unlockedEndings.length}/${endings.length}` }),
        el('span', { text: `업적 ${(meta.unlockedAchievements || []).length}/${achievements.length}` }),
        el('span', { text: `도감 ${meta.unlockedRecords.length}/${records.length}` }),
      ]),
    );

    return el('main', { className: 'main-stage is-centered' }, [
      el('section', { className: 'terminal-card menu-hero is-sleek' }, cardChildren),
    ]);
  }

  function renderResultView(state) {
    const snap = state.lastChoiceSnapshot;
    if (!snap) return renderEventView(state, { settings: {} });

    const deltaNodes = buildDeltaBadges(snap.deltas);
    if (deltaNodes.length === 0) {
      deltaNodes.push(el('span', { className: 'delta-chip is-neutral', text: '자원 변동 없음' }));
    }

    return el('main', { className: 'main-stage is-control-briefing' }, [
      el('section', { className: 'briefing-card' }, [
        el('header', { className: 'briefing-header' }, [
          el('div', { className: 'briefing-channel' }, [
            el('span', { className: 'led-dot is-green' }),
            el('span', { className: 'briefing-sender', text: `처리 완료 · ${snap.sender}` }),
          ]),
          el('span', { className: 'briefing-slot', text: `${snap.day}일차 선택 ${snap.choiceId}` }),
        ]),
        el('div', { className: 'briefing-content' }, [
          el('h2', { className: 'briefing-title', text: `${snap.eventTitle} — ${snap.choiceLabel}` }),
          renderReadableLines(snap.resultText, 'briefing-body'),
          el('div', { className: 'chronicle-deltas' }, deltaNodes),
        ]),
        el('div', { className: 'card-footer-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: `${snap.day}일차 하루 마감 진행`,
            onClick: () => withInputLock(() => actions.proceedToSettlement()),
          }),
        ]),
      ]),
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
    if (!log) return renderEventView(state, { settings: {} });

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
    const isQuotaFailed = (q) => Boolean(q.missed) || (q.paid === false && q.tier !== 'underpay');
    const failedQuotaCount = weekQuotas.filter(isQuotaFailed).length;
    const allQuotasPaid = weekQuotas.length > 0 && weekQuotas.every((q) => q.paid);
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

    const bonuses = log.bonuses || { highTrustDays: 0, food: 0, workforce: 0, lowScrutinyDays: 0, material: 0 };

    // 9-1: 주간 생산 + 중앙 지원 + 운영 보너스를 단일 '주간 총 수입'으로 통합 (계산식·세부 부가설명 제거)
    const totalIncomeFood = (log.production?.food || 0) + (log.support?.food || 0) + (bonuses.food || 0);
    const totalIncomeMaterial =
      (log.production?.material || 0) + (log.support?.material || 0) + (bonuses.material || 0);
    const totalIncomeWorkforce = bonuses.workforce || 0;

    const incomeChips = [];
    if (totalIncomeFood > 0) incomeChips.push(paperChip(`식량 + ${totalIncomeFood}`, 'gain'));
    if (totalIncomeMaterial > 0) incomeChips.push(paperChip(`자재 + ${totalIncomeMaterial}`, 'gain'));
    if (totalIncomeWorkforce > 0) incomeChips.push(paperChip(`인력 + ${totalIncomeWorkforce}`, 'gain'));
    if (incomeChips.length === 0) incomeChips.push(paperChip('수입 없음 (0)', 'neutral'));

    const expenseChips = [];
    if (log.consumption?.food) {
      expenseChips.push(paperChip(`식량 - ${Math.abs(log.consumption.food)}`, 'loss'));
    }
    if (log.consumption?.materialUpkeep) {
      expenseChips.push(paperChip(`자재 - ${Math.abs(log.consumption.materialUpkeep)}`, 'loss'));
    }
    if (log.consumption?.workforceFatigue) {
      expenseChips.push(paperChip(`인력 - ${Math.abs(log.consumption.workforceFatigue)}`, 'loss'));
    }
    if (log.consumption?.auditScrutiny > 0) {
      expenseChips.push(paperChip(`⚠ 감시도 + ${log.consumption.auditScrutiny}`, 'scrutiny-danger'));
    }
    if (expenseChips.length === 0) expenseChips.push(paperChip('지출 없음 (0)', 'neutral'));

    const section1Rows = [
      el('tr', {}, [
        el('td', { className: 'col-label' }, [
          el('span', { className: 'dossier-item-title', text: '주간 총 수입' }),
        ]),
        el('td', { className: 'col-val' }, [el('div', { className: 'paper-chip-wrap' }, incomeChips)]),
      ]),
      el('tr', {}, [
        el('td', { className: 'col-label' }, [
          el('span', { className: 'dossier-item-title', text: '주간 총 지출' }),
        ]),
        el('td', { className: 'col-val' }, [el('div', { className: 'paper-chip-wrap' }, expenseChips)]),
      ]),
    ];

    // 9-2: 정기 납부는 '납부 실패(미납)' 시에만 주요 사건으로 표시하고, 대재앙·피해 위주로 간결하게 정리
    const section2Rows = [];
    for (const q of weekQuotas) {
      const isFailedQuota = Boolean(q.missed) || (q.paid === false && q.tier !== 'underpay');
      if (!isFailedQuota) continue;
      const qDayText = q.day ? `${q.day}일차 ` : '';
      const qChips = [];
      if (q.scrutinyDelta > 0) {
        qChips.push(paperChip(`⚠ 감시도 + ${q.scrutinyDelta}`, 'scrutiny-danger'));
      }
      if (q.trustDelta < 0) {
        qChips.push(paperChip(`신뢰 - ${Math.abs(q.trustDelta)}`, 'loss'));
      }
      qChips.push(paperChip(`미납 ${state.missedQuota}/${QUOTA_EFFECTS.maxMissedBeforeTakeover}`, 'loss'));

      section2Rows.push(
        el('tr', { className: 'row-alert' }, [
          el('td', {}, [
            el('span', {
              className: 'dossier-item-title',
              text: `[납부 실패] ${qDayText}정기 자재 미납`,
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
              text: `[대재앙] ${dis.day}일차 ${dis.title}`,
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
            el('span', { className: 'dossier-item-title', text: `[기아 피해] 식량 고갈 (${stDays}일)` }),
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
            el('span', { className: 'dossier-item-title', text: `[정비 부족] 유지 자재 고갈 (${upDays}일)` }),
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
            el('span', { className: 'dossier-item-title', text: `[시설 피해] 보호망 손상 (${dmgDays}일)` }),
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
              text: isFailure ? `[긴급 종료] ${endingData.title}` : `[최종 평가] ${endingData.title}`,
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

    const majorIncidentCount = section2Rows.length;
    if (section2Rows.length === 0) {
      section2Rows.push(
        el('tr', {}, [
          el('td', {}, [
            el('span', { className: 'dossier-item-title', text: '특이 피해 없음' }),
          ]),
          el('td', { className: 'col-val' }, [
            el('div', { className: 'paper-chip-wrap' }, [paperChip('정상', 'neutral')]),
          ]),
        ]),
      );
    }

    // 9-3: 보고서 핵심 영역 — 대형 고가시성 자원 변화 그래프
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

      const afterPin = el('div', {
        className: `graph-after-pin${diff === 0 ? ' is-flat' : isFavorableDelta(key, diff) ? ' is-good' : ' is-bad'}`,
        title: `현재: ${after}`,
      });
      afterPin.style.left = `${after}%`;

      const cutoffLabel = isScrutiny
        ? el('span', { className: 'graph-cutoff-tag', text: '60 지원중단' })
        : null;

      let diffBadge;
      if (diff === 0) {
        diffBadge = paperChip('±0', 'neutral');
      } else if (isScrutiny && diff > 0) {
        diffBadge = paperChip(`⚠ + ${Math.abs(diff)}`, 'scrutiny-danger');
      } else {
        const favorable = isFavorableDelta(key, diff);
        diffBadge = paperChip(`${diff > 0 ? '+' : '-'} ${Math.abs(diff)}`, favorable ? 'gain' : 'loss');
      }

      return el('div', { className: `dossier-graph-row is-hero-row${isScrutiny ? ' is-scrutiny' : ''}` }, [
        el('div', { className: 'graph-res-label' }, [
          createResourceIcon(key),
          el('span', { text: metaInfo.label }),
        ]),
        el('div', { className: 'graph-track-wrap' }, [
          el(
            'div',
            {
              className: 'graph-track is-hero-track',
              role: 'img',
              'aria-label': `${metaInfo.label}: ${before}에서 ${after} (${diff === 0 ? '변동 없음' : formatSigned(diff)})`,
            },
            [baseBar, deltaBar, beforePin, afterPin],
          ),
          cutoffLabel,
        ]),
        el('div', { className: 'graph-readout' }, [
          el('span', { className: 'graph-nums', text: `${before} → ${after}` }),
          diffBadge,
        ]),
      ]);
    });

    const graphBox = el('div', { className: 'dossier-graph-box is-hero' }, [
      el('div', { className: 'dossier-graph-legend' }, [
        el('span', { className: 'graph-legend-title', text: '0~100 자원 변동 추이' }),
        el('div', { className: 'graph-legend-items' }, [
          el('span', { className: 'graph-legend-item' }, [el('span', { className: 'legend-swatch sw-base' }), '유지']),
          el('span', { className: 'graph-legend-item' }, [el('span', { className: 'legend-swatch sw-gain' }), '증가(이득)']),
          el('span', { className: 'graph-legend-item' }, [el('span', { className: 'legend-swatch sw-loss' }), '감소·위험']),
        ]),
      ]),
      el('div', { className: 'dossier-graph-rows is-hero-rows' }, graphRows),
      el('div', { className: 'graph-scale-ticks is-hero-ticks', 'aria-hidden': 'true' }, [
        el('span', { text: '0' }),
        el('span', { text: '25' }),
        el('span', { text: '50' }),
        el('span', { text: '75' }),
        el('span', { text: '100' }),
      ]),
    ]);

    const sec2RightText =
      majorIncidentCount === 0
        ? '이상 없음'
        : [
            weekDisasters.length > 0 ? `대재앙 ${weekDisasters.length}` : null,
            failedQuotaCount > 0 ? `납부 실패 ${failedQuotaCount}` : null,
            `총 ${majorIncidentCount}건`,
          ]
            .filter(Boolean)
            .join(' · ');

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

        el('section', { className: 'dossier-section is-compact-sec' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: '01 · 주간 수입 및 지출' }),
            el('span', { text: `${daysSpan}일 합계` }),
          ]),
          el('table', { className: 'dossier-table is-slim' }, [
            el('tbody', {}, section1Rows),
          ]),
        ]),

        el('section', { className: 'dossier-section is-compact-sec' }, [
          el('div', { className: 'dossier-sec-heading' }, [
            el('span', { text: '02 · 주요 사건 및 피해' }),
            el('span', { text: sec2RightText }),
          ]),
          el('table', { className: 'dossier-table is-slim' }, [
            el('tbody', {}, section2Rows),
          ]),
        ]),

        el('section', { className: 'dossier-section is-hero-graph' }, [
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

    const playStyle = analyzePlayStyle(state);

    const govResFill = el('div', { className: 'playstyle-gov-seg is-resident' });
    govResFill.style.width = `${playStyle.residentLeanPct}%`;
    const govOrgFill = el('div', { className: 'playstyle-gov-seg is-org' });
    govOrgFill.style.width = `${playStyle.orgLeanPct}%`;

    const resFoodSeg = el('div', { className: 'playstyle-res-seg is-food' });
    resFoodSeg.style.width = `${playStyle.resourceShares.food}%`;
    const resMatSeg = el('div', { className: 'playstyle-res-seg is-material' });
    resMatSeg.style.width = `${playStyle.resourceShares.material}%`;
    const resWorkSeg = el('div', { className: 'playstyle-res-seg is-workforce' });
    resWorkSeg.style.width = `${playStyle.resourceShares.workforce}%`;

    const playStyleCard = el('section', { className: 'playstyle-card', 'aria-label': '관리자 운영 스타일 분석' }, [
      el('div', { className: 'playstyle-top' }, [
        el('span', { className: 'playstyle-section-label', text: 'MANAGEMENT PROFILE // 관리자 운영 스타일 분석' }),
        el('span', { className: 'playstyle-code-pill', text: playStyle.code }),
      ]),
      el('div', { className: 'playstyle-head' }, [
        el('h3', { className: 'playstyle-archetype', text: playStyle.archetype }),
        el('p', { className: 'playstyle-tagline', text: playStyle.tagline }),
      ]),
      el('div', { className: 'playstyle-meters' }, [
        el('div', { className: 'playstyle-meter-block' }, [
          el('div', { className: 'playstyle-meter-labels' }, [
            el('span', { className: 'is-resident', text: `주민 우선 ${playStyle.residentLeanPct}%` }),
            el('span', { className: 'playstyle-meter-mid', text: '통치 성향' }),
            el('span', { className: 'is-org', text: `중앙(비키퍼) 순응 ${playStyle.orgLeanPct}%` }),
          ]),
          el('div', { className: 'playstyle-bar-track' }, [govResFill, govOrgFill]),
        ]),
        el('div', { className: 'playstyle-meter-block' }, [
          el('div', { className: 'playstyle-meter-labels' }, [
            el('span', { className: 'is-food', text: `식량 ${playStyle.resourceShares.food}%` }),
            el('span', { className: 'is-material', text: `자재 ${playStyle.resourceShares.material}%` }),
            el('span', { className: 'is-workforce', text: `인력 ${playStyle.resourceShares.workforce}%` }),
          ]),
          el('div', { className: 'playstyle-bar-track' }, [resFoodSeg, resMatSeg, resWorkSeg]),
        ]),
      ]),
      el(
        'div',
        { className: 'playstyle-summary' },
        playStyle.summaryLines.map((line) => el('span', { className: 'prose-line', text: line })),
      ),
      playStyle.highlights.length > 0
        ? el(
            'div',
            { className: 'playstyle-highlights' },
            playStyle.highlights.map((h) =>
              el('span', { className: `playstyle-tag is-${h.tone}`, text: h.text }),
            ),
          )
        : null,
    ]);

    const statsGrid = el('div', { className: 'summary-stats-grid' }, [
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '버틴 기간' }),
        el('div', { className: 'stat-value', text: `${survivedDays}일 / ${MAX_DAYS}일` }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '정기 납부 · 대재앙' }),
        el('div', { className: 'stat-value', text: `인정 ${state.paidCount} · 거부 ${state.missedQuota} · 재앙 ${state.disasterCount || 0}` }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '최종 자원 (식량/자재/인력/신뢰/감시도)' }),
        el('div', {
          className: 'stat-value',
          text: `${state.resources.food} / ${state.resources.material} / ${state.resources.workforce} / ${state.resources.trust} / ${state.resources.scrutiny}`,
        }),
      ]),
      el('div', { className: 'stat-box' }, [
        el('div', { className: 'stat-label', text: '수집 기록' }),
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
        renderReadableLines(ending.summary, 'ending-summary'),
        renderReadableParagraphs(ending.epilogue, 'ending-epilogue'),
        playStyleCard,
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

  /**
   * 화면 중앙 신뢰 판정 결과 팝업 (성공/실패 여부 + 상황 맞춤 결과 문장 + 실제 자원·상태 변동)
   */
  function renderOutcomePopup(snap, state, shouldAnimateOpen = false) {
    const oc = snap?.outcome;
    if (!oc?.checked) return;

    const succeeded = Boolean(oc.succeeded);
    const shiftStr = snap.shift && SHIFT_LABELS[snap.shift] ? ` ${SHIFT_LABELS[snap.shift]}` : '';
    const headline =
      oc.headline ||
      (succeeded
        ? '주민들의 신뢰가 현장을 움직여 작전을 완수했습니다!'
        : '현장의 신뢰 부족으로 작전이 끝내 차질을 빚었습니다.');

    const deltaChips = snap.deltas ? buildDeltaBadges(snap.deltas) : [];
    const flagEntries = Object.entries(snap.setFlags || {});
    for (const [fk, fv] of flagEntries) {
      if (fk === 'strikeActive' && fv === false) {
        deltaChips.push(el('span', { className: 'choice-delta is-gain', text: '파업·동요 해소' }));
      } else if (fk === 'protectionDamaged' && fv === false) {
        deltaChips.push(el('span', { className: 'choice-delta is-gain', text: '보호망 복구' }));
      } else if (fk === 'protectionDamaged' && fv === true) {
        deltaChips.push(el('span', { className: 'choice-delta is-loss', text: '보호망 손상' }));
      } else if (fv === true && FLAG_LABELS[fk]) {
        const isWarnFlag = ['strikeActive', 'smugglerDebt', 'underpaidSuspicion', 'conduitPatched'].includes(fk);
        deltaChips.push(
          el('span', {
            className: `choice-delta ${isWarnFlag ? 'is-loss' : 'is-gain'}`,
            text: FLAG_LABELS[fk],
          }),
        );
      }
    }

    const ctaText =
      state?.phase === PHASES.QUOTA
        ? '결과 확인 · 정기 납부로 이동'
        : state?.phase === PHASES.SETTLEMENT
          ? '결과 확인 · 주간 보고서 보기'
          : '결과 확인 · 다음 보고로';

    const trustNote =
      typeof oc.trustAtCheck === 'number'
        ? `신뢰 ${oc.trustAtCheck} · 성공률 ${oc.chance}%`
        : `성공률 ${oc.chance}%`;

    const backdrop = el(
      'div',
      {
        className: `modal-backdrop is-outcome-popup ${succeeded ? 'is-success' : 'is-fail'}`,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `신뢰 판정 ${succeeded ? '성공' : '실패'} 결과`,
        onClick: (e) => {
          if (e.target === backdrop) actions.closeOutcomePopup();
        },
      },
      [
        el(
          'div',
          {
            className: `outcome-modal-card ${succeeded ? 'is-success' : 'is-fail'}${shouldAnimateOpen ? ' is-opening' : ''}`,
          },
          [
            el('div', { className: 'outcome-modal-top' }, [
              el('div', { className: 'outcome-modal-verdict' }, [
                el('span', { className: succeeded ? 'led-dot is-green' : 'led-dot is-red' }),
                el('span', {
                  className: 'outcome-modal-badge',
                  text: succeeded ? '신뢰 판정 성공' : '신뢰 판정 실패',
                }),
                el('span', { className: 'outcome-modal-op', text: oc.label || '현장 작전' }),
              ]),
              el('span', { className: 'outcome-modal-chance', text: trustNote }),
            ]),
            el('div', { className: 'outcome-modal-main' }, [
              el('div', {
                className: 'outcome-modal-context',
                text: `${snap.day}일차${shiftStr} · ${snap.eventTitle} — 선택 ${snap.choiceId}. ${snap.choiceLabel}`,
              }),
              el('h2', { className: 'outcome-modal-headline', text: headline }),
              renderReadableLines(snap.resultText, 'outcome-modal-body'),
              deltaChips.length > 0
                ? el('div', { className: 'outcome-modal-deltas' }, deltaChips)
                : null,
            ]),
            el('div', { className: 'outcome-modal-footer' }, [
              el('span', { className: 'outcome-modal-hint', text: '단축키 [Enter] · [Space] · [Esc]' }),
              el('button', {
                type: 'button',
                className: `btn ${succeeded ? 'btn-primary' : 'btn-danger'} outcome-confirm-btn`,
                text: ctaText,
                onClick: () => actions.closeOutcomePopup(),
              }),
            ]),
          ],
        ),
      ],
    );

    modalRoot.appendChild(backdrop);
  }

  function renderModal(
    activeModal,
    archiveTab,
    state,
    meta,
    corruptInfo,
    eventPopupOpen,
    quotaPopupOpen,
    outcomePopup,
    visualOverrideId = null,
  ) {
    modalRoot.replaceChildren();
    if (!activeModal) {
      let nextPopupKey = null;
      if (outcomePopup?.outcome?.checked) {
        nextPopupKey = `outcome:${outcomePopup.day}:${outcomePopup.shift}:${outcomePopup.eventId}:${outcomePopup.choiceId}`;
      } else if (state?.phase === PHASES.QUOTA && quotaPopupOpen) {
        nextPopupKey = `quota:${state.day}:${state.pendingQuota?.required ?? 0}`;
      } else if (state?.phase === PHASES.EVENT && eventPopupOpen) {
        nextPopupKey = `event:${state.day}:${state.shift}:${state.currentEventId}`;
      }
      const shouldAnimateOpen = Boolean(nextPopupKey && nextPopupKey !== lastAnimatedPopupKey);
      lastAnimatedPopupKey = nextPopupKey;

      if (outcomePopup?.outcome?.checked) {
        renderOutcomePopup(outcomePopup, state, shouldAnimateOpen);
      } else if (state?.phase === PHASES.QUOTA && quotaPopupOpen) {
        renderQuotaPopup(state, shouldAnimateOpen);
      } else if (state?.phase === PHASES.EVENT && eventPopupOpen) {
        renderEventPopup(state, meta, shouldAnimateOpen);
      }
      return;
    }
    lastAnimatedPopupKey = null;

    let title = '';
    const bodyChildren = [];
    const footerChildren = [];

    if (activeModal === 'restart') {
      const displayDay =
        state?.phase === PHASES.SETTLEMENT && state.lastSettlementLog
          ? state.lastSettlementLog.day
          : state?.day || 1;
      title = '다시시작 · 메뉴 이동';
      bodyChildren.push(
        renderReadableLines(
          `진행 중인 ${displayDay}일차 기록(시드 #${state?.seed || '-'})을 정리합니다. 이미 해금한 도감·엔딩·업적은 그대로 보존됩니다.`,
          'record-body',
        ),
        el('div', { className: 'restart-options' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: '새 시드로 다시시작 (새로운 사건·재앙 흐름)',
            onClick: () => actions.restartNewSeed(),
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            text: `같은 시드로 다시시작 (#${state?.seed || '-'})`,
            onClick: () => actions.restartSameSeed(),
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: '처음 타이틀 화면으로 나가기',
            onClick: () => actions.goToMenu(),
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
      title = `관제 연대기 (${state?.history?.length || 0}건 · 시드 #${state?.seed || '-'})`;
      bodyChildren.push(
        el(
          'div',
          { className: 'chronicle-list is-full' },
          buildChronicleEntries(state?.history || [], { newestFirst: true, showResult: true }),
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
    } else if (activeModal === 'archive') {
      title = 'HIVE-017 통합 아카이브';
      const unlockedAchSet = new Set(meta.unlockedAchievements || []);
      const tabs = el('div', { className: 'archive-tabs', role: 'tablist' }, [
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': archiveTab === 'codex' ? 'true' : 'false',
          className: `archive-tab-btn${archiveTab === 'codex' ? ' is-active' : ''}`,
          text: `기밀 도감 (${meta.unlockedRecords.length}/${records.length})`,
          onClick: () => actions.setArchiveTab('codex'),
        }),
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': archiveTab === 'achievements' ? 'true' : 'false',
          className: `archive-tab-btn${archiveTab === 'achievements' ? ' is-active' : ''}`,
          text: `업적 · 칭호 (${unlockedAchSet.size}/${achievements.length})`,
          onClick: () => actions.setArchiveTab('achievements'),
        }),
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': archiveTab === 'endings' ? 'true' : 'false',
          className: `archive-tab-btn${archiveTab === 'endings' ? ' is-active' : ''}`,
          text: `엔딩 (${meta.unlockedEndings.length}/${endings.length})`,
          onClick: () => actions.setArchiveTab('endings'),
        }),
      ]);
      bodyChildren.push(tabs);

      if (archiveTab === 'codex') {
        for (const rec of records) {
          const unlocked = meta.unlockedRecords.includes(rec.id);
          bodyChildren.push(
            el('article', { className: `record-item is-archive-card${unlocked ? '' : ' is-locked'}` }, [
              el('div', { className: 'record-head' }, [
                el('span', { className: 'record-title', text: unlocked ? `${rec.id} · ${rec.title}` : `${rec.id} · [잠긴 기록]` }),
                el('div', { className: 'record-meta-right' }, [
                  unlocked && rec.classification
                    ? el('span', { className: 'record-class-tag', text: rec.classification })
                    : null,
                  el('span', { className: 'record-code', text: unlocked ? rec.code : '잠금' }),
                ]),
              ]),
              unlocked
                ? renderReadableParagraphs(rec.body, 'record-body is-archive-prose', {
                    maxCharsPerPara: 112,
                    maxSentencesPerPara: 2,
                  })
                : el('p', {
                    className: 'record-body is-locked-note',
                    text: '관련 사건을 겪으면 이 기록을 읽을 수 있습니다.',
                  }),
            ]),
          );
        }
      } else if (archiveTab === 'achievements') {
        const currentTitle = meta.selectedTitle || DEFAULT_MANAGER_TITLE;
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
          const unlocked = unlockedAchSet.has(ach.id);
          const equipped = currentTitle === ach.rewardTitle;
          bodyChildren.push(
            el('article', { className: `record-item is-archive-card${unlocked ? '' : ' is-locked'}` }, [
              el('div', { className: 'record-head' }, [
                el('span', {
                  className: 'record-title',
                  text: unlocked ? ach.title : `[미달성] ${ach.title}`,
                }),
                el('span', { className: `ach-tier tier-${ach.tier}`, text: ach.tierLabel }),
              ]),
              renderReadableLines(ach.description, 'record-body'),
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
      } else {
        for (const end of endings) {
          const unlocked = meta.unlockedEndings.includes(end.id);
          bodyChildren.push(
            el('article', { className: `record-item is-archive-card${unlocked ? '' : ' is-locked'}` }, [
              el('div', { className: 'record-head' }, [
                el('span', {
                  className: 'record-title',
                  text: unlocked ? `${end.title} (${end.type === 'survival' ? '생존' : '실패'})` : '[아직 보지 못한 엔딩]',
                }),
                el('span', { className: 'record-code', text: end.code }),
              ]),
              unlocked && end.subtitle
                ? el('div', { className: 'record-subtitle', text: end.subtitle })
                : null,
              unlocked
                ? renderReadableLines(end.summary, 'record-lead')
                : el('p', {
                    className: 'record-body is-locked-note',
                    text: '특정 조건으로 게임을 마치면 이 엔딩이 기록됩니다.',
                  }),
              unlocked && end.epilogue
                ? renderReadableParagraphs(end.epilogue, 'record-body is-archive-prose is-ending-epilogue', {
                    maxCharsPerPara: 112,
                    maxSentencesPerPara: 2,
                  })
                : null,
            ]),
          );
        }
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
      title = 'HIVE-017 관제 안내';

      const resourceGuideData = [
        {
          key: 'food',
          name: '식량',
          zone: '좌측 창고',
          summary: '매일 9씩 자동 소모됩니다.',
          warn: '0에 도달하면 기아 피해(인력 -11, 신뢰 -9)가 발생합니다.',
        },
        {
          key: 'material',
          name: '자재',
          zone: '우측 야적장',
          summary: '매일 시설 유지비로 4씩 소모됩니다.',
          warn: '정기 납부일(3·6·9·12·14일차) 컨테이너에 실어 보내는 핵심 자원입니다.',
        },
        {
          key: 'workforce',
          name: '인력',
          zone: '가동 인원',
          summary: '매일 식량(인력÷15)과 자재(인력÷12)를 생산하고 피로로 -2 소모됩니다.',
          warn: '0에 도달하면 하이브가 즉시 붕괴(패배)합니다.',
        },
        {
          key: 'trust',
          name: '주민 신뢰',
          zone: '중앙 거주구',
          summary: '주요 사건·돌발 미션의 성공 확률에 직접 영향을 주며, 72 이상이면 자발 협력(인력 +2, 식량 +2)과 시민 정비단이 열립니다.',
          warn: '낮아지면 거주구 시위·파업·태업이 발생하며, 0에 도달하면 내부 봉기(패배)로 실패합니다.',
        },
        {
          key: 'scrutiny',
          name: '감시도',
          zone: '위험 지표',
          summary: '20 이하면 모범 배당(자재 +3), 5일차부터 매일 +3씩 압박합니다.',
          warn: '60 이상이면 중앙 지원이 끊기고, 100에 도달하면 즉시 중앙 접수(패배)됩니다.',
        },
      ];

      const quotaTiersGuide = [
        {
          id: 'overpay',
          label: '많이 냄 (150%)',
          chips: [
            createInlineResChip('material', '자재 1.5배', 'loss'),
            createInlineResChip('scrutiny', '감시도 -12', 'gain'),
          ],
          note: '정규 실적 인정 · 감시도를 크게 낮춤',
        },
        {
          id: 'standard',
          label: '평균치 (100%)',
          chips: [
            createInlineResChip('material', '기준 자재', 'loss'),
            createInlineResChip('scrutiny', '감시도 -4', 'gain'),
          ],
          note: '정규 실적 인정 · 가장 안정적인 납부',
        },
        {
          id: 'underpay',
          label: '적게 냄 (50%)',
          chips: [
            createInlineResChip('material', '자재 절반', 'warn'),
            createInlineResChip('scrutiny', '감시도 +9', 'danger'),
          ],
          note: '미납 경고 회피 · 정규 실적은 미인정',
        },
        {
          id: 'skip',
          label: '내지 않음 (0%)',
          chips: [
            createInlineResChip('material', '자재 보존', 'gain'),
            createInlineResChip('scrutiny', '감시도 +22', 'danger'),
            createInlineResChip('trust', '신뢰 -5', 'loss'),
          ],
          note: '미납 +1 누적 · 총 3회 누적 시 즉시 접수',
        },
      ];

      bodyChildren.push(
        // 1. 관제 임무 요약
        el('section', { className: 'guide-hero-box' }, [
          renderReadableLines(
            '당신은 외곽 중계 하이브(HIVE-017)의 관리자입니다. 좌상단 LIVE 도시 모니터로 식량·거주·자재 구역의 이상 징후를 살피며 14일간 생존 평가를 통과하십시오.',
            'guide-intro-text',
          ),
          el('div', { className: 'guide-pill-strip' }, [
            el('span', { className: 'guide-pill', text: '총 14일 평가 (2주)' }),
            el('span', { className: 'guide-pill', text: '하루 3교대 · 오전 / 오후 / 야간' }),
            el('span', { className: 'guide-pill', text: '단축키 [1]~[4] 선택 · [Esc] 연대기' }),
          ]),
        ]),

        // 2. 5대 핵심 자원 아이콘 안내
        el('section', { className: 'record-item guide-section' }, [
          el('div', { className: 'guide-sec-title', text: '1. 5대 핵심 자원 (아이콘 안내)' }),
          el(
            'div',
            { className: 'guide-res-grid' },
            resourceGuideData.map((r) =>
              el('div', { className: `guide-res-card is-res-${r.key}` }, [
                el('div', { className: 'guide-res-icon-badge', 'aria-hidden': 'true' }, [
                  createResourceIcon(r.key),
                ]),
                el('div', { className: 'guide-res-copy' }, [
                  el('div', { className: 'guide-res-head' }, [
                    el('span', { className: 'guide-res-name', text: r.name }),
                    el('span', { className: 'guide-res-zone', text: r.zone }),
                  ]),
                  el('div', { className: 'guide-res-desc' }, [
                    el('span', { className: 'prose-line', text: r.summary }),
                    el('span', { className: 'prose-line is-warn-line', text: r.warn }),
                  ]),
                ]),
              ]),
            ),
          ),
        ]),

        // 3. 매일 자동 정산: 얻는 자원 vs 쓰는 자원
        el('section', { className: 'record-item guide-section' }, [
          el('div', { className: 'guide-sec-title', text: '2. 매일 야간 마감 시 자동 정산 (수입 vs 지출)' }),
          el('div', { className: 'guide-balance-cols' }, [
            el('div', { className: 'guide-col-card is-income' }, [
              el('div', { className: 'guide-col-head', text: '얻는 자원 (일일 수입)' }),
              el('ul', { className: 'guide-bullet-list' }, [
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '인력 생산' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('food', '+인력÷15', 'gain'),
                    createInlineResChip('material', '+인력÷12', 'gain'),
                  ]),
                ]),
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '중앙 지원 (감시도 60↓)' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('food', '+2', 'gain'),
                    createInlineResChip('material', '+2', 'gain'),
                  ]),
                ]),
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '자발 협력 (신뢰 72↑)' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('workforce', '+2', 'gain'),
                    createInlineResChip('food', '+2', 'gain'),
                  ]),
                ]),
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '모범 배당 (감시도 20↓)' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('material', '+3', 'gain'),
                  ]),
                ]),
              ]),
            ]),
            el('div', { className: 'guide-col-card is-expense' }, [
              el('div', { className: 'guide-col-head', text: '쓰는 자원 (일일 지출)' }),
              el('ul', { className: 'guide-bullet-list' }, [
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '일일 식량 소비' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('food', '-9', 'loss'),
                  ]),
                ]),
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '시설 유지 보수' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('material', '-4', 'loss'),
                  ]),
                ]),
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '3교대 피로 누적' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('workforce', '-2', 'loss'),
                  ]),
                ]),
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '감시 압박 (5일차~)' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('scrutiny', '+3', 'danger'),
                  ]),
                ]),
                el('li', {}, [
                  el('span', { className: 'guide-row-label', text: '보호망 손상 시 추가' }),
                  el('div', { className: 'guide-chip-group' }, [
                    createInlineResChip('workforce', '-4', 'loss'),
                    createInlineResChip('material', '-2', 'loss'),
                  ]),
                ]),
              ]),
            ]),
          ]),
        ]),

        // 4. 정기 자재 납부 4단계 선택
        el('section', { className: 'record-item guide-section' }, [
          el('div', { className: 'guide-sec-title', text: '3. 정기 자재 납부 4단계 선택 (3·6·9·12·14일차)' }),
          el('p', {
            className: 'guide-sub-caption',
            text: '납부일 야간 교대가 끝나면 열린 보급 컨테이너에 실을 자재 수량을 직접 결정합니다.',
          }),
          el(
            'div',
            { className: 'guide-quota-grid' },
            quotaTiersGuide.map((tier) =>
              el('div', { className: `guide-quota-card is-tier-${tier.id}` }, [
                el('div', { className: 'guide-quota-label', text: tier.label }),
                el('div', { className: 'guide-chip-group' }, tier.chips),
                el('div', { className: 'guide-quota-note', text: tier.note }),
              ]),
            ),
          ),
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

        // 5. 대재앙 · 특수 사건 · 돌발 미션 · 설정 안내
        el('section', { className: 'record-item guide-section' }, [
          el('div', { className: 'guide-sec-title', text: '4. 대재앙 · 조건부 특수 사건 · 돌발 미션' }),
          el('div', { className: 'guide-event-notes' }, [
            el('div', { className: 'guide-note-card is-disaster' }, [
              el('div', { className: 'guide-note-head' }, [
                el('span', { className: 'disaster-tag', text: '대재앙' }),
                el('span', { className: 'guide-note-title', text: '4~13일차 마감 시 확률 발동' }),
              ]),
              renderReadableLines(
                '방사선 폭풍·발전기 폭발·곰팡이 대창궐 등 6종 재앙이 닥칩니다. 보호망이 손상되거나 감시도가 높을수록 발생 확률이 올라갑니다.',
                'record-body',
              ),
            ]),
            el('div', { className: 'guide-note-card is-special' }, [
              el('div', { className: 'guide-note-head' }, [
                el('span', { className: 'special-pill is-mini', text: '특수 사건' }),
                el('span', { className: 'guide-note-title', text: '신뢰도 · 선택 경로 · 보유 자원 연동' }),
              ]),
              renderReadableLines(
                '주민 신뢰가 낮으면 시위·파업·태업이 발생하고, 높으면 시민 정비단과 주민 제보망이 열립니다. 앞서 내린 피난민 수용·암시장 거래·설비 응급 처치 등 모든 선택이 며칠 뒤 연쇄 사건으로 돌아옵니다.',
                'record-body',
              ),
            ]),
            el('div', { className: 'guide-note-card is-mission' }, [
              el('div', { className: 'guide-note-head' }, [
                el('span', { className: 'mission-pill is-mini', text: '돌발 미션' }),
                el('span', { className: 'guide-note-title', text: '신뢰 기반 현장 작전 · 긴급 보수' }),
              ]),
              renderReadableLines(
                '냉각관 파열, 크레인 단선, 밀수 브로커 의뢰 등 긴급 미션이 발생합니다. [신뢰 판정]이 붙은 지시는 현재 주민 신뢰도에 따라 성공 확률이 달라집니다.',
                'record-body',
              ),
            ]),
          ]),
          el('div', { className: 'guide-settings-tip' }, [
            el('strong', { text: '화면 · 선택지 표시 설정 안내' }),
            renderReadableLines(
              '사건 서사에 집중할 수 있도록 기본값은 선택지에 마우스를 올릴 때만 예상 자원 변동이 보이도록 설정되어 있습니다. 상단 [설정] 메뉴에서 ‘항상 표시’ 전환, 브라운관 화면선, 효과음을 언제든 원하는 대로 바꿀 수 있습니다.',
              'record-body',
            ),
          ]),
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
            el('div', { className: 'setting-label', text: '선택지 예상 변동 표시' }),
            el('div', {
              className: 'setting-sub',
              text: '‘마우스 올릴 때만’이 기본값입니다. 사건 문구에 집중하다가 선택지에 마우스를 올릴 때만 자원 변동과 성공률을 확인할 수 있습니다.',
            }),
          ]),
          el('button', {
            type: 'button',
            className: `btn btn-sm ${meta.settings.hoverPreviewOnly ? 'btn-secondary' : ''}`,
            text: meta.settings.hoverPreviewOnly ? '마우스 올릴 때만' : '항상 표시',
            onClick: () => actions.toggleHoverPreview(),
          }),
        ]),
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
            el('div', { className: 'setting-label', text: '모니터 화면선 · 노이즈 효과' }),
            el('div', { className: 'setting-sub', text: '상황실 모니터와 선택 팝업의 가로줄·은은한 브라운관 노이즈 효과' }),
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
    } else if (activeModal === 'cctv' && state) {
      const visual = resolveCityVisual(state, cityVisuals, visualOverrideId);
      const imgCls = [
        'sector-feed-img',
        visual.blackout ? 'is-blackout' : '',
        visual.filterClass || '',
      ]
        .filter(Boolean)
        .join(' ');
      const isNormal = visual.severity === 'normal' || visual.severity === 'good';
      title = `MON-01 광학 중계 확대 · ${visual.badge}`;
      bodyChildren.push(
        el('div', { className: `cctv-zoom-frame is-${visual.severity}` }, [
          el('div', { className: 'sector-viewport cctv-zoom-viewport' }, [
            el('img', {
              src: visual.src,
              alt: `HIVE-017 도시 확대 화면 (${visual.badge}: ${visual.caption})`,
              className: imgCls,
            }),
            renderPlannedVisualOverlay(visual),
            el('div', { className: 'sector-scanlines', 'aria-hidden': 'true' }),
            el('div', { className: 'sector-reticle', 'aria-hidden': 'true' }),
            el('div', { className: 'sector-hud-top' }, [
              el('span', { className: 'sector-cam-id' }, [
                el('span', { className: isNormal ? 'led-dot is-green' : 'led-dot is-red' }),
                `LIVE · CAM-01 · ${state.day}일차 ${SHIFT_LABELS[state.shift] || ''}`,
              ]),
              el('span', { className: `sector-status-pill is-${visual.severity}`, text: visual.badge }),
            ]),
            el('div', { className: 'sector-zone-legend', 'aria-hidden': 'true' }, [
              el('span', { text: '좌 · 식량창고 · 수경재배 돔' }),
              el('span', { text: '중 · 거주구역 · 중앙 광장' }),
              el('span', { text: '우 · 자재창고 · 발전소 · 크레인' }),
            ]),
          ]),
          el('div', { className: 'cctv-zoom-caption' }, [
            el('strong', { text: visual.badge }),
            el('span', { text: visual.caption }),
          ]),
        ]),
      );
      footerChildren.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: '관제실로 돌아가기 (Esc)',
          onClick: () => actions.closeModal(),
        }),
      );
    } else if (activeModal === 'corrupted') {
      title = '저장 기록 오류';
      bodyChildren.push(
        renderReadableLines(
          corruptInfo?.reason || '저장된 진행 기록을 읽는 중 문제가 생겼습니다.',
          'record-body',
        ),
        renderReadableLines(
          '안전을 위해 기존 기록은 자동으로 지우지 않았습니다. 아래 버튼을 누르면 문제가 생긴 진행 기록만 비우고 새로 시작할 수 있습니다.',
          'record-body',
        ),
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

    const isWideModal =
      activeModal === 'tutorial' ||
      activeModal === 'archive' ||
      activeModal === 'chronicle' ||
      activeModal === 'cctv';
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
        el('div', { className: `modal-box${isWideModal ? ' is-wide' : ''}` }, [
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

  /**
   * 오프닝 인트로 장면별 산업·관제 시각 패널 생성 (순수 SVG DOM + 기존 로컬 이미지)
   */
  function createIntroVisual(visualKey) {
    if (visualKey === 'exterior') {
      const svg = svgEl('svg', {
        viewBox: '0 0 640 210',
        class: 'intro-svg',
        role: 'img',
        'aria-label': '외부 위협 경계 레이더 스캔',
      });
      const defs = svgEl('defs');
      const sky = svgEl('linearGradient', { id: 'intro-ext-sky', x1: '0', y1: '0', x2: '0', y2: '1' });
      sky.append(
        svgEl('stop', { offset: '0%', 'stop-color': '#090e13' }),
        svgEl('stop', { offset: '68%', 'stop-color': '#111a21' }),
        svgEl('stop', { offset: '100%', 'stop-color': '#0c1116' }),
      );
      defs.append(sky);
      svg.append(defs);

      svg.append(
        svgEl('rect', { x: '0', y: '0', width: '640', height: '210', fill: 'url(#intro-ext-sky)' }),
        // 레이더 그리드 & 동심원
        svgEl('circle', { cx: '320', cy: '215', r: '90', fill: 'none', stroke: '#233544', 'stroke-width': '1', 'stroke-dasharray': '4 5' }),
        svgEl('circle', { cx: '320', cy: '215', r: '150', fill: 'none', stroke: '#253949', 'stroke-width': '1', 'stroke-dasharray': '4 6' }),
        svgEl('circle', { cx: '320', cy: '215', r: '210', fill: 'none', stroke: '#203240', 'stroke-width': '1' }),
        svgEl('line', { x1: '0', y1: '152', x2: '640', y2: '152', stroke: '#1d2d3a', 'stroke-width': '1' }),
        svgEl('line', { x1: '320', y1: '10', x2: '320', y2: '210', stroke: '#1b2935', 'stroke-width': '1', 'stroke-dasharray': '3 6' }),
        // 폐허 및 오염 지평선 실루엣
        svgEl('polygon', {
          points: '0,210 0,158 58,154 74,132 94,132 104,152 162,148 184,120 198,120 206,144 268,146 312,138 352,144 410,126 426,126 436,146 492,140 524,114 544,118 556,148 640,142 640,210',
          fill: '#0b1015',
          stroke: '#2b3d4c',
          'stroke-width': '1',
        }),
      );

      // 3개 외부 위협 신호 블립
      const blips = [
        { x: 148, y: 92, label: 'CONTAMINATION' },
        { x: 382, y: 66, label: 'BIO-ANOMALY' },
        { x: 504, y: 102, label: 'ROGUE UNIT' },
      ];
      for (const b of blips) {
        svg.append(
          svgEl('circle', { cx: b.x, cy: b.y, r: '10', fill: 'none', stroke: 'rgba(217, 83, 79, 0.35)', 'stroke-width': '1' }),
          svgEl('circle', { cx: b.x, cy: b.y, r: '3.2', fill: '#d9534f' }),
          svgEl('line', { x1: b.x + 10, y1: b.y, x2: b.x + 22, y2: b.y - 8, stroke: 'rgba(217, 83, 79, 0.45)', 'stroke-width': '1' }),
        );
        const t = svgEl('text', {
          x: b.x + 25,
          y: b.y - 5,
          fill: '#c98886',
          'font-size': '8.5',
          'font-family': 'monospace',
          'letter-spacing': '0.8',
        });
        t.textContent = b.label;
        svg.append(t);
      }

      const status = svgEl('text', {
        x: '18',
        y: '24',
        fill: '#6f8ea1',
        'font-size': '9',
        'font-family': 'monospace',
        'letter-spacing': '1.2',
      });
      status.textContent = 'PERIMETER RADAR // EXTERIOR HAZARD DETECTED';
      svg.append(status);

      return el('div', { className: 'intro-visual-frame' }, [svg]);
    }

    if (visualKey === 'beekeeper') {
      const svg = svgEl('svg', {
        viewBox: '0 0 640 210',
        class: 'intro-svg',
        role: 'img',
        'aria-label': 'BEEKEEPER 중앙 보호망 체계 도식',
      });
      svg.append(
        svgEl('rect', { x: '0', y: '0', width: '640', height: '210', fill: '#0a0f14' }),
        // 보호 돔 아치
        svgEl('path', {
          d: 'M 96 184 A 224 142 0 0 1 544 184',
          fill: 'rgba(107, 142, 155, 0.08)',
          stroke: '#6b8e9b',
          'stroke-width': '1.6',
        }),
        svgEl('path', {
          d: 'M 134 184 A 186 116 0 0 1 506 184',
          fill: 'none',
          stroke: 'rgba(229, 169, 59, 0.36)',
          'stroke-width': '1',
          'stroke-dasharray': '5 5',
        }),
        // 보호 아래 정돈된 거주·시설 도식
        svgEl('line', { x1: '64', y1: '184', x2: '576', y2: '184', stroke: '#314454', 'stroke-width': '1.4' }),
        svgEl('rect', { x: '218', y: '148', width: '28', height: '36', fill: '#17222c', stroke: '#4d6a7d', 'stroke-width': '1' }),
        svgEl('rect', { x: '256', y: '132', width: '36', height: '52', fill: '#1b2833', stroke: '#5f8296', 'stroke-width': '1' }),
        svgEl('rect', { x: '302', y: '122', width: '36', height: '62', fill: '#1f2e3a', stroke: '#7ca3b8', 'stroke-width': '1.1' }),
        svgEl('rect', { x: '348', y: '138', width: '32', height: '46', fill: '#1b2833', stroke: '#5f8296', 'stroke-width': '1' }),
        svgEl('rect', { x: '390', y: '152', width: '32', height: '32', fill: '#17222c', stroke: '#4d6a7d', 'stroke-width': '1' }),
        // 중앙 육각 BEEKEEPER 심볼
        svgEl('polygon', {
          points: '320,24 352,42 352,78 320,96 288,78 288,42',
          fill: '#141a21',
          stroke: '#e5a93b',
          'stroke-width': '2',
        }),
        svgEl('polygon', {
          points: '320,36 341,48 341,72 320,84 299,72 299,48',
          fill: 'none',
          stroke: '#6b8e9b',
          'stroke-width': '1.4',
        }),
        svgEl('polygon', {
          points: '320,48 330,54 330,66 320,72 310,66 310,54',
          fill: '#e5a93b',
        }),
        svgEl('line', { x1: '320', y1: '96', x2: '320', y2: '122', stroke: '#e5a93b', 'stroke-width': '1.2', 'stroke-dasharray': '3 3' }),
      );

      const leftTag = svgEl('text', { x: '24', y: '30', fill: '#88b4c4', 'font-size': '9', 'font-family': 'monospace', 'letter-spacing': '0.9' });
      leftTag.textContent = 'SHIELD PROVISION: ACTIVE';
      const rightTag = svgEl('text', { x: '616', y: '30', 'text-anchor': 'end', fill: '#d8ab55', 'font-size': '9', 'font-family': 'monospace', 'letter-spacing': '0.9' });
      rightTag.textContent = 'RESOURCE QUOTA: REQUIRED';
      svg.append(leftTag, rightTag);

      return el('div', { className: 'intro-visual-frame' }, [svg]);
    }

    if (visualKey === 'hive') {
      return el('div', { className: 'intro-visual-frame is-photo' }, [
        el('img', {
          src: './images/city-normal.jpg',
          alt: '보호망 아래 유지되는 하이브 공동체',
          className: 'intro-photo-img is-cool',
        }),
        el('div', { className: 'sector-scanlines', 'aria-hidden': 'true' }),
        el('div', { className: 'intro-photo-hud', 'aria-hidden': 'true' }, [
          el('span', { text: 'PERIMETER DOME // INTEGRITY 100%' }),
          el('span', { text: 'STATUS: CONTRACTED HIVE' }),
        ]),
      ]);
    }

    if (visualKey === 'sector017') {
      return el('div', { className: 'intro-visual-frame is-photo' }, [
        el('img', {
          src: './images/city-low-material.jpg',
          alt: '외곽 자원 회수 및 중계 거점 HIVE-017',
          className: 'intro-photo-img is-steel',
        }),
        el('div', { className: 'sector-scanlines', 'aria-hidden': 'true' }),
        el('div', { className: 'intro-photo-hud', 'aria-hidden': 'true' }, [
          el('span', { text: 'SECTOR: HIVE-017 // OUTER RELAY' }),
          el('span', { className: 'is-redacted-tag', text: 'PREVIOUS MANAGER: REMOVED [REDACTED]' }),
        ]),
      ]);
    }

    // terminal (SCENE 05)
    return el('div', { className: 'intro-visual-frame is-terminal-panel' }, [
      el('div', { className: 'intro-term-top' }, [
        el('span', { className: 'intro-term-id' }, [
          el('span', { className: 'led-dot is-green' }),
          'LINK ESTABLISHED // MANAGER 017',
        ]),
        el('span', { className: 'intro-term-code', text: 'AUTH: VERIFIED' }),
      ]),
      el('div', { className: 'intro-term-grid' }, [
        el('div', { className: 'intro-term-cell' }, [
          el('span', { className: 'intro-term-k', text: 'ASSIGNED SECTOR' }),
          el('span', { className: 'intro-term-v', text: 'HIVE-017' }),
        ]),
        el('div', { className: 'intro-term-cell' }, [
          el('span', { className: 'intro-term-k', text: 'EVALUATION' }),
          el('span', { className: 'intro-term-v is-accent', text: '14 DAYS' }),
        ]),
        el('div', { className: 'intro-term-cell' }, [
          el('span', { className: 'intro-term-k', text: 'PROTECTION' }),
          el('span', { className: 'intro-term-v is-good', text: 'CONTRACT VALID' }),
        ]),
        el('div', { className: 'intro-term-cell' }, [
          el('span', { className: 'intro-term-k', text: 'DIRECTIVE' }),
          el('span', { className: 'intro-term-v', text: 'QUOTA MANDATORY' }),
        ]),
      ]),
    ]);
  }

  /**
   * 5장면 오프닝 인트로 화면 (클릭/키보드 진행 · 자동 전환 · 건너뛰기 · 장면 재탐색 지원)
   */
  function renderIntroScreen(initialIndex, savedRun) {
    const scenes = intro?.scenes || [];
    const hasResumable =
      savedRun &&
      savedRun.phase !== PHASES.MENU &&
      savedRun.phase !== PHASES.ENDING;

    const topMetaEl = el('span', { className: 'intro-scene-code', text: '' });
    const topTagEl = el('span', { className: 'intro-scene-tag', text: '' });
    const stageMount = el('div', { className: 'intro-stage-mount' });
    const progressWrap = el('div', { className: 'intro-progress-bars', role: 'tablist', 'aria-label': '인트로 장면 이동' });
    const hintTextEl = el('span', { className: 'intro-footer-hint', text: '' });
    const prevBtn = el('button', {
      type: 'button',
      className: 'term-nav-btn',
      text: '이전',
      onClick: (e) => {
        e.stopPropagation();
        actions.prevIntroScene();
      },
    });
    const nextBtn = el('button', {
      type: 'button',
      className: 'term-nav-btn is-accent',
      text: '다음',
      onClick: (e) => {
        e.stopPropagation();
        if (currentIdx < scenes.length - 1) {
          actions.nextIntroScene(false);
        }
      },
    });

    let currentIdx = initialIndex;

    function buildSceneContent(idx) {
      const sc = scenes[idx] || scenes[0];
      if (!sc) return el('div');

      const lineNodes = sc.lines.map((line, i) => {
        const cls = [
          'intro-line',
          sc.accentFirstLine && i === 0 ? 'is-brand-lead' : '',
          sc.emphasisLastLine && i === sc.lines.length - 1 ? 'is-emphasis' : '',
          sc.isFinal ? 'is-terminal-line' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const node = el('p', { className: cls, text: line });
        node.style.animationDelay = `${140 + i * 180}ms`;
        return node;
      });

      const children = [
        createIntroVisual(sc.visual),
        el('div', { className: `intro-copy-box${sc.isFinal ? ' is-terminal-copy' : ''}` }, [
          sc.terminalHeader
            ? el('div', { className: 'intro-terminal-header', text: sc.terminalHeader })
            : null,
          el('div', { className: 'intro-lines' }, lineNodes),
        ]),
      ];

      if (sc.isFinal) {
        children.push(
          el('div', { className: 'intro-final-cta' }, [
            el('div', { className: 'intro-final-title-wrap' }, [
              createHexEmblem('intro-final-emblem'),
              el('div', { className: 'intro-final-titles' }, [
                el('h1', { className: 'intro-final-title', text: intro.title || 'BEEKEEPER : HIVE CONTROL' }),
                intro.subtitle ? el('span', { className: 'intro-final-sub', text: intro.subtitle }) : null,
              ]),
            ]),
            el('div', { className: 'intro-final-actions' }, [
              el('button', {
                type: 'button',
                className: 'btn btn-primary intro-start-btn',
                text: hasResumable ? '업무 복귀' : intro.ctaLabel || '업무 시작',
                onClick: (e) => {
                  e.stopPropagation();
                  actions.completeIntroAndStart();
                },
              }),
              el('button', {
                type: 'button',
                className: 'btn btn-sm intro-menu-btn',
                text: intro.menuCtaLabel || '대기 화면',
                onClick: (e) => {
                  e.stopPropagation();
                  actions.skipIntro();
                },
              }),
            ]),
          ]),
        );
      }

      return el('div', { className: `intro-scene-inner${sc.isFinal ? ' is-final' : ''}` }, children);
    }

    function applyScene(idx) {
      currentIdx = Math.max(0, Math.min(scenes.length - 1, idx));
      const sc = scenes[currentIdx];
      if (!sc) return;

      topMetaEl.textContent = sc.code;
      topTagEl.textContent = sc.tag || '';
      stageMount.replaceChildren(buildSceneContent(currentIdx));

      progressWrap.replaceChildren(
        ...scenes.map((item, sIdx) => {
          const isPast = sIdx < currentIdx;
          const isActive = sIdx === currentIdx;
          const fill = el('span', { className: 'intro-step-fill' });
          if (isActive && item.durationMs > 0) {
            fill.style.setProperty('--scene-ms', `${item.durationMs}ms`);
          }
          return el(
            'button',
            {
              type: 'button',
              role: 'tab',
              'aria-selected': isActive ? 'true' : 'false',
              'aria-label': item.code,
              className: `intro-step-bar${isPast ? ' is-past' : ''}${isActive ? ' is-active' : ''}${isActive && item.durationMs === 0 ? ' is-static-full' : ''}`,
              onClick: (e) => {
                e.stopPropagation();
                actions.goToIntroScene(sIdx);
              },
            },
            [fill],
          );
        }),
      );

      hintTextEl.textContent = sc.isFinal
        ? '[Enter] 업무 시작 · [Esc] 대기 화면'
        : '화면 클릭 또는 [Space] 다음 · [Esc] 건너뛰기';
      prevBtn.disabled = currentIdx === 0;
      nextBtn.style.display = sc.isFinal ? 'none' : '';
    }

    const introCard = el(
      'section',
      {
        className: 'intro-shell',
        'aria-label': '오프닝 인트로 브리핑',
        onClick: () => {
          if (currentIdx < scenes.length - 1) {
            actions.nextIntroScene(false);
          }
        },
      },
      [
        el('div', { className: 'crt-glass-noise intro-crt-noise', 'aria-hidden': 'true' }),
        el('div', { className: 'crt-glass-sweep intro-crt-sweep', 'aria-hidden': 'true' }),
        el('header', { className: 'intro-topbar' }, [
          el('div', { className: 'intro-topbar-left' }, [
            topMetaEl,
            topTagEl,
          ]),
          el('button', {
            type: 'button',
            className: 'term-nav-btn intro-skip-btn',
            text: `${intro?.skipLabel || '건너뛰기'} (Esc)`,
            onClick: (e) => {
              e.stopPropagation();
              actions.skipIntro();
            },
          }),
        ]),
        stageMount,
        el('footer', { className: 'intro-footer' }, [
          progressWrap,
          el('div', { className: 'intro-footer-row' }, [
            hintTextEl,
            el('div', { className: 'intro-nav-controls' }, [prevBtn, nextBtn]),
          ]),
        ]),
      ],
    );

    applyScene(initialIndex);
    activeIntroUpdater = applyScene;

    return el('main', { className: 'main-stage is-centered is-intro-stage' }, [introCard]);
  }

  function render({
    state,
    savedRun,
    meta,
    memoryMode,
    activeModal,
    archiveTab = 'codex',
    eventPopupOpen = false,
    quotaPopupOpen = false,
    outcomePopup = null,
    introOpen = false,
    introSceneIndex = 0,
    corruptInfo,
    seedInputValue,
    recentResourceDeltas = null,
    visualOverrideId = null,
  }) {
    applyGlobalEffects(state, meta, { eventPopupOpen, activeModal, outcomePopup, introOpen });
    activeIntroUpdater = null;
    appRoot.replaceChildren();

    if (introOpen && intro?.scenes?.length > 0) {
      appRoot.appendChild(wrapInMonitorFrame(state, [renderIntroScreen(introSceneIndex, savedRun)]));
    } else if (!state || state.phase === PHASES.MENU) {
      appRoot.appendChild(wrapInMonitorFrame(state, [renderMenu(savedRun, meta, memoryMode, seedInputValue)]));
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

      const workstation = el('div', { className: 'control-room-workstation' }, [
        el('div', { className: 'console-rack-strip' }, [
          renderTopBar(state, meta),
          renderTimelineStrip(state),
        ]),
        el('div', { className: 'monitor-bank-grid' }, [
          el('div', { className: 'mount-arm-h', 'aria-hidden': 'true' }, [
            el('span', { className: 'mount-joint' }),
          ]),
          el('div', { className: 'mount-arm-v', 'aria-hidden': 'true' }, [
            el('span', { className: 'mount-joint' }),
          ]),
          el('div', { className: 'mount-cable-conduit', 'aria-hidden': 'true' }),
          renderHiveStatusPane(state, visualOverrideId),
          renderResourceStatusPane(state, memoryMode, recentResourceDeltas),
          renderMainLogMonitor(state, mainView),
        ]),
        el('div', { className: 'control-desk-surface', 'aria-hidden': 'true' }, [
          el('span', { className: 'desk-plate', text: 'HIVE-017 CONTROL ROOM // DESK STATION 01' }),
          el('span', { className: 'desk-status-tag', text: 'MON-01 CCTV  |  MON-02 TELEMETRY  |  MON-03 COMMAND' }),
        ]),
      ]);

      appRoot.appendChild(workstation);
    }
    if (introOpen) {
      modalRoot.replaceChildren();
      lastAnimatedPopupKey = null;
    } else {
      renderModal(
        activeModal,
        archiveTab,
        state,
        meta,
        corruptInfo,
        eventPopupOpen,
        quotaPopupOpen,
        outcomePopup,
        visualOverrideId,
      );
    }
  }

  return {
    render,
    showToast,
    clearResourceDeltaBadges,
    updateIntroScene,
    isLocked: () => inputLocked,
  };
}
