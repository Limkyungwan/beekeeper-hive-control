import { existsSync, readFileSync } from 'node:fs';
import {
  ENDING_IDS,
  FLAG_KEYS,
  RESOURCE_KEYS,
  VALID_CATEGORIES,
  VALID_OPERATORS,
  VALID_STANCES,
  VALID_STAT_KEYS,
} from '../src/core/constants.js';

function loadJson(relativePath) {
  const url = new URL(relativePath, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

const errors = [];

function fail(message) {
  errors.push(message);
}

function validateConditionTree(node, context) {
  if (!node || typeof node !== 'object') return;
  if (node.dayMin !== undefined && !Number.isInteger(node.dayMin)) {
    fail(`${context}: dayMin must be an integer`);
  }
  if (node.dayMax !== undefined && !Number.isInteger(node.dayMax)) {
    fail(`${context}: dayMax must be an integer`);
  }
  if (node.all !== undefined) {
    if (!Array.isArray(node.all)) {
      fail(`${context}: all must be an array`);
    } else {
      node.all.forEach((child, idx) => validateConditionTree(child, `${context}.all[${idx}]`));
    }
  }
  if (node.any !== undefined) {
    if (!Array.isArray(node.any)) {
      fail(`${context}: any must be an array`);
    } else {
      node.any.forEach((child, idx) => validateConditionTree(child, `${context}.any[${idx}]`));
    }
  }
  if (node.resource !== undefined) {
    if (!RESOURCE_KEYS.includes(node.resource)) {
      fail(`${context}: invalid resource key "${node.resource}"`);
    }
    if (!VALID_OPERATORS.includes(node.op)) {
      fail(`${context}: invalid operator "${node.op}"`);
    }
    if (typeof node.value !== 'number') {
      fail(`${context}: resource comparison value must be number`);
    }
  }
  if (node.flag !== undefined) {
    if (!FLAG_KEYS.includes(node.flag)) {
      fail(`${context}: invalid flag key "${node.flag}"`);
    }
    if (typeof node.value !== 'boolean') {
      fail(`${context}: flag comparison value must be boolean`);
    }
  }
  if (node.stat !== undefined) {
    if (!VALID_STAT_KEYS.includes(node.stat)) {
      fail(`${context}: invalid stat key "${node.stat}"`);
    }
    if (!VALID_OPERATORS.includes(node.op)) {
      fail(`${context}: invalid stat operator "${node.op}"`);
    }
    if (typeof node.value !== 'number') {
      fail(`${context}: stat comparison value must be number`);
    }
  }
}

const events = loadJson('../src/data/events.json');
const disasters = loadJson('../src/data/disasters.json');
const records = loadJson('../src/data/records.json');
const endings = loadJson('../src/data/endings.json');
const achievements = loadJson('../src/data/achievements.json');
const intro = loadJson('../src/data/intro.json');
const cityVisuals = loadJson('../src/data/cityVisuals.json');

// 1. Validate records.json
if (!Array.isArray(records) || records.length !== 8) {
  fail(`records.json must contain exactly 8 records (found ${records?.length})`);
}
const recordIds = new Set();
for (const rec of records) {
  if (!rec.id || typeof rec.id !== 'string') {
    fail('Record missing string id');
    continue;
  }
  if (recordIds.has(rec.id)) {
    fail(`Duplicate record id: ${rec.id}`);
  }
  recordIds.add(rec.id);
  if (!rec.title || !rec.body) {
    fail(`Record ${rec.id} missing title or body`);
  }
}

// 2. Validate endings.json
const expectedEndingIds = Object.values(ENDING_IDS);
if (!Array.isArray(endings) || endings.length !== expectedEndingIds.length) {
  fail(`endings.json must contain exactly ${expectedEndingIds.length} endings`);
}
const endingIds = new Set();
for (const end of endings) {
  if (!end.id || !expectedEndingIds.includes(end.id)) {
    fail(`Invalid ending id: ${end.id}`);
  }
  if (endingIds.has(end.id)) {
    fail(`Duplicate ending id: ${end.id}`);
  }
  endingIds.add(end.id);
  if (!end.title || !end.summary || !end.epilogue) {
    fail(`Ending ${end.id} missing title, summary, or epilogue`);
  }
}
for (const expectedId of expectedEndingIds) {
  if (!endingIds.has(expectedId)) {
    fail(`Missing required ending: ${expectedId}`);
  }
}

// 3. Validate events.json
if (!Array.isArray(events) || events.length < 24) {
  fail(`events.json must contain at least 24 events (found ${events?.length})`);
}

const eventIds = new Set();
for (const ev of events) {
  if (!ev.id || typeof ev.id !== 'string') {
    fail('Event missing string id');
    continue;
  }
  if (eventIds.has(ev.id)) {
    fail(`Duplicate event id: ${ev.id}`);
  }
  eventIds.add(ev.id);
}

const VALID_ATMOSPHERES = ['urgent', 'covert'];
let specialEventCount = 0;
let missionEventCount = 0;
let outcomeCheckCount = 0;
let urgentEventCount = 0;
let covertEventCount = 0;
for (const ev of events) {
  const ctx = `Event ${ev.id}`;
  if (ev.special) specialEventCount += 1;
  if (ev.mission) missionEventCount += 1;
  if (ev.atmosphere !== undefined) {
    if (!VALID_ATMOSPHERES.includes(ev.atmosphere)) {
      fail(`${ctx}: invalid atmosphere "${ev.atmosphere}"`);
    } else if (ev.atmosphere === 'urgent') {
      urgentEventCount += 1;
    } else if (ev.atmosphere === 'covert') {
      covertEventCount += 1;
    }
  }
  if (!ev.title || !ev.body || !ev.sender) {
    fail(`${ctx}: missing title, body, or sender`);
  }
  if (!VALID_CATEGORIES.includes(ev.category)) {
    fail(`${ctx}: invalid category "${ev.category}"`);
  }
  if (!Number.isInteger(ev.dayMin) || !Number.isInteger(ev.dayMax) || ev.dayMin < 1 || ev.dayMax > 14 || ev.dayMin > ev.dayMax) {
    fail(`${ctx}: invalid dayMin/dayMax (${ev.dayMin}..${ev.dayMax})`);
  }
  if (ev.conditions) {
    validateConditionTree(ev.conditions, `${ctx}.conditions`);
  }
  if (!Array.isArray(ev.choices) || ev.choices.length < 2 || ev.choices.length > 3) {
    fail(`${ctx}: choices must have 2~3 options`);
    continue;
  }

  const choiceIds = new Set();
  let hasFreeUnconditionalChoice = false;

  for (const ch of ev.choices) {
    const chCtx = `${ctx}.choice[${ch.id}]`;
    if (!ch.id || !ch.label || !ch.result) {
      fail(`${chCtx}: missing id, label, or result`);
    }
    if (choiceIds.has(ch.id)) {
      fail(`${chCtx}: duplicate choice id`);
    }
    choiceIds.add(ch.id);

    const hasCosts = ch.costs && Object.keys(ch.costs).length > 0;
    const hasConditions = Boolean(ch.conditions);
    if (!hasCosts && !hasConditions) {
      hasFreeUnconditionalChoice = true;
    }

    if (ch.costs) {
      for (const [k, v] of Object.entries(ch.costs)) {
        if (!RESOURCE_KEYS.includes(k)) {
          fail(`${chCtx}: invalid cost resource key "${k}"`);
        }
        if (typeof v !== 'number' || v <= 0) {
          fail(`${chCtx}: cost for "${k}" must be positive number`);
        }
        if (ch.effects && typeof ch.effects[k] === 'number' && ch.effects[k] < 0) {
          fail(`${chCtx}: duplicate deduction on resource "${k}" in both costs and negative effects`);
        }
      }
    }

    if (ch.effects) {
      for (const [k, v] of Object.entries(ch.effects)) {
        if (!RESOURCE_KEYS.includes(k)) {
          fail(`${chCtx}: invalid effect resource key "${k}"`);
        }
        if (typeof v !== 'number') {
          fail(`${chCtx}: effect for "${k}" must be number`);
        }
      }
    }

    if (ch.setFlags) {
      for (const [k, v] of Object.entries(ch.setFlags)) {
        if (!FLAG_KEYS.includes(k)) {
          fail(`${chCtx}: invalid flag key "${k}"`);
        }
        if (typeof v !== 'boolean') {
          fail(`${chCtx}: flag "${k}" value must be boolean`);
        }
      }
    }

    if (ch.schedule) {
      if (!Array.isArray(ch.schedule)) {
        fail(`${chCtx}: schedule must be array`);
      } else {
        for (const item of ch.schedule) {
          if (!eventIds.has(item.eventId)) {
            fail(`${chCtx}: broken schedule target "${item.eventId}"`);
          }
          if (!Number.isInteger(item.delayDays) || item.delayDays < 1) {
            fail(`${chCtx}: schedule delayDays must be positive integer`);
          }
        }
      }
    }

    if (ch.unlockRecords) {
      if (!Array.isArray(ch.unlockRecords)) {
        fail(`${chCtx}: unlockRecords must be array`);
      } else {
        for (const recId of ch.unlockRecords) {
          if (!recordIds.has(recId)) {
            fail(`${chCtx}: broken record reference "${recId}"`);
          }
        }
      }
    }

    if (ch.finalStance && !VALID_STANCES.includes(ch.finalStance)) {
      fail(`${chCtx}: invalid finalStance "${ch.finalStance}"`);
    }

    if (ch.conditions) {
      validateConditionTree(ch.conditions, `${chCtx}.conditions`);
    }

    if (ch.outcomeCheck) {
      outcomeCheckCount += 1;
      const oc = ch.outcomeCheck;
      const ocCtx = `${chCtx}.outcomeCheck`;
      if (typeof oc !== 'object') {
        fail(`${ocCtx}: must be an object`);
      } else {
        if (typeof oc.baseChance !== 'number' || oc.baseChance < 0 || oc.baseChance > 1) {
          fail(`${ocCtx}: baseChance must be number in [0, 1]`);
        }
        if (oc.trustScale !== undefined && typeof oc.trustScale !== 'number') {
          fail(`${ocCtx}: trustScale must be number`);
        }
        if (!oc.successResult || !oc.failResult) {
          fail(`${ocCtx}: missing successResult or failResult`);
        }
        if (oc.successHeadline !== undefined && typeof oc.successHeadline !== 'string') {
          fail(`${ocCtx}: successHeadline must be string`);
        }
        if (oc.failHeadline !== undefined && typeof oc.failHeadline !== 'string') {
          fail(`${ocCtx}: failHeadline must be string`);
        }
        for (const effKey of ['successEffects', 'failEffects']) {
          if (oc[effKey]) {
            for (const [k, v] of Object.entries(oc[effKey])) {
              if (!RESOURCE_KEYS.includes(k)) fail(`${ocCtx}.${effKey}: invalid resource key "${k}"`);
              if (typeof v !== 'number') fail(`${ocCtx}.${effKey}: "${k}" must be number`);
            }
          }
        }
        for (const flagGroup of ['successSetFlags', 'failSetFlags']) {
          if (oc[flagGroup]) {
            for (const [k, v] of Object.entries(oc[flagGroup])) {
              if (!FLAG_KEYS.includes(k)) fail(`${ocCtx}.${flagGroup}: invalid flag key "${k}"`);
              if (typeof v !== 'boolean') fail(`${ocCtx}.${flagGroup}: "${k}" must be boolean`);
            }
          }
        }
        for (const schedGroup of ['successSchedule', 'failSchedule']) {
          if (oc[schedGroup]) {
            if (!Array.isArray(oc[schedGroup])) {
              fail(`${ocCtx}.${schedGroup}: must be array`);
            } else {
              for (const item of oc[schedGroup]) {
                if (!eventIds.has(item.eventId)) fail(`${ocCtx}.${schedGroup}: broken target "${item.eventId}"`);
                if (!Number.isInteger(item.delayDays) || item.delayDays < 1) {
                  fail(`${ocCtx}.${schedGroup}: delayDays must be positive integer`);
                }
              }
            }
          }
        }
      }
    }
  }

  if (!hasFreeUnconditionalChoice) {
    fail(`${ctx}: must have at least one cost-free, unconditional choice`);
  }
}

// 4. Validate disasters.json
if (!Array.isArray(disasters) || disasters.length === 0) {
  fail('disasters.json must be a non-empty array');
} else {
  const disIds = new Set();
  for (const dis of disasters) {
    const ctx = `Disaster ${dis.id}`;
    if (!dis.id || typeof dis.id !== 'string') {
      fail('Disaster missing string id');
      continue;
    }
    if (disIds.has(dis.id)) fail(`Duplicate disaster id: ${dis.id}`);
    disIds.add(dis.id);
    if (!dis.code || !dis.title || !dis.severity || !dis.summary) {
      fail(`${ctx}: missing code, title, severity, or summary`);
    }
    if (!Number.isInteger(dis.minDay) || !Number.isInteger(dis.maxDay) || dis.minDay < 1 || dis.maxDay > 14 || dis.minDay > dis.maxDay) {
      fail(`${ctx}: invalid minDay/maxDay (${dis.minDay}..${dis.maxDay})`);
    }
    if (dis.conditions) {
      validateConditionTree(dis.conditions, `${ctx}.conditions`);
    }
    if (dis.effects) {
      for (const [k, v] of Object.entries(dis.effects)) {
        if (!RESOURCE_KEYS.includes(k)) {
          fail(`${ctx}: invalid effect resource key "${k}"`);
        }
        if (typeof v !== 'number') {
          fail(`${ctx}: effect for "${k}" must be number`);
        }
      }
    }
    if (dis.setFlags) {
      for (const [k, v] of Object.entries(dis.setFlags)) {
        if (!FLAG_KEYS.includes(k)) {
          fail(`${ctx}: invalid flag key "${k}"`);
        }
        if (typeof v !== 'boolean') {
          fail(`${ctx}: flag "${k}" value must be boolean`);
        }
      }
    }
  }
}

// 5. Verify every record is unlockable by at least one event
const referencedRecords = new Set();
for (const ev of events) {
  for (const ch of ev.choices) {
    for (const r of ch.unlockRecords || []) {
      referencedRecords.add(r);
    }
  }
}
for (const recId of recordIds) {
  if (!referencedRecords.has(recId)) {
    fail(`Record ${recId} is never unlocked by any event choice`);
  }
}

// 6. Validate achievements.json
if (!Array.isArray(achievements) || achievements.length === 0) {
  fail('achievements.json must be a non-empty array');
} else {
  const achIds = new Set();
  const validTiers = ['normal', 'rare', 'miracle'];
  for (const ach of achievements) {
    if (!ach.id || typeof ach.id !== 'string') {
      fail('Achievement missing string id');
      continue;
    }
    if (achIds.has(ach.id)) fail(`Duplicate achievement id: ${ach.id}`);
    achIds.add(ach.id);
    if (!validTiers.includes(ach.tier)) fail(`Achievement ${ach.id}: invalid tier "${ach.tier}"`);
    if (!ach.title || !ach.description || !ach.rewardTitle) {
      fail(`Achievement ${ach.id}: missing title, description, or rewardTitle`);
    }
  }
}

// 7. Validate intro.json
if (!intro || typeof intro !== 'object' || !Array.isArray(intro.scenes) || intro.scenes.length === 0) {
  fail('intro.json must contain a non-empty scenes array');
} else {
  if (!intro.title || !intro.ctaLabel) {
    fail('intro.json missing title or ctaLabel');
  }
  const sceneIds = new Set();
  for (const sc of intro.scenes) {
    if (!sc.id || typeof sc.id !== 'string') {
      fail('intro.json scene missing string id');
      continue;
    }
    if (sceneIds.has(sc.id)) fail(`Duplicate intro scene id: ${sc.id}`);
    sceneIds.add(sc.id);
    if (!sc.code || !Array.isArray(sc.lines) || sc.lines.length === 0) {
      fail(`Intro scene ${sc.id}: missing code or lines`);
    }
  }
}

// 8. Validate cityVisuals.json (상황별 도시 CCTV 이미지 분포 계획 & 파일 실존 검사)
let readyVisualCount = 0;
let plannedVisualCount = 0;
if (!Array.isArray(cityVisuals) || cityVisuals.length === 0) {
  fail('cityVisuals.json must be a non-empty array');
} else {
  const visIds = new Set();
  const validStatuses = ['ready', 'planned'];
  const validSeverities = ['critical', 'danger', 'warn', 'good', 'normal'];
  const disasterIdSet = new Set(disasters.map((d) => d.id));
  let hasDefaultVisual = false;

  for (const vis of cityVisuals) {
    const vCtx = `CityVisual ${vis.id || '(missing)'}`;
    if (!vis.id || typeof vis.id !== 'string') {
      fail('CityVisual missing string id');
      continue;
    }
    if (visIds.has(vis.id)) fail(`Duplicate cityVisual id: ${vis.id}`);
    visIds.add(vis.id);
    if (!Number.isFinite(vis.priority)) fail(`${vCtx}: priority must be number`);
    if (!validStatuses.includes(vis.status)) fail(`${vCtx}: invalid status "${vis.status}"`);
    if (!validSeverities.includes(vis.severity)) fail(`${vCtx}: invalid severity "${vis.severity}"`);
    if (!vis.badge || !vis.caption) fail(`${vCtx}: missing badge or caption`);
    if (!vis.image || !vis.image.startsWith('./images/')) {
      fail(`${vCtx}: image must use relative ./images/ path`);
    }
    if (!vis.fallbackImage || !vis.fallbackImage.startsWith('./images/')) {
      fail(`${vCtx}: fallbackImage must use relative ./images/ path`);
    } else {
      const fbUrl = new URL(`../public/${vis.fallbackImage.slice(2)}`, import.meta.url);
      if (!existsSync(fbUrl)) fail(`${vCtx}: fallbackImage file missing (${vis.fallbackImage})`);
    }
    if (vis.status === 'ready') {
      readyVisualCount += 1;
      const imgUrl = new URL(`../public/${vis.image.slice(2)}`, import.meta.url);
      if (!existsSync(imgUrl)) fail(`${vCtx}: ready image file missing (${vis.image})`);
    } else {
      plannedVisualCount += 1;
    }
    if (vis.match?.default === true) hasDefaultVisual = true;
    const checkMatch = (m, pathLabel) => {
      if (!m || typeof m !== 'object') return;
      if (Array.isArray(m.any)) m.any.forEach((s, i) => checkMatch(s, `${pathLabel}.any[${i}]`));
      if (Array.isArray(m.endingIds)) {
        for (const eid of m.endingIds) {
          if (!endingIds.has(eid)) fail(`${pathLabel}: unknown endingId "${eid}"`);
        }
      }
      if (Array.isArray(m.disasterIds)) {
        for (const did of m.disasterIds) {
          if (!disasterIdSet.has(did)) fail(`${pathLabel}: unknown disasterId "${did}"`);
        }
      }
      if (Array.isArray(m.allFlags)) {
        for (const fk of m.allFlags) {
          if (!FLAG_KEYS.includes(fk)) fail(`${pathLabel}: unknown flag "${fk}"`);
        }
      }
      if (m.resources && typeof m.resources === 'object') {
        for (const rk of Object.keys(m.resources)) {
          if (!RESOURCE_KEYS.includes(rk)) fail(`${pathLabel}: unknown resource "${rk}"`);
        }
      }
    };
    checkMatch(vis.match, `${vCtx}.match`);
  }
  if (!hasDefaultVisual) fail('cityVisuals.json must contain a default fallback visual');
}

if (errors.length > 0) {
  console.error(`[VALIDATE FAILED] ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[VALIDATE OK] ${events.length} events (${specialEventCount} special, ${missionEventCount} missions, ${outcomeCheckCount} trust checks, ${urgentEventCount} urgent, ${covertEventCount} covert), ${disasters.length} disasters, ${records.length} records, ${endings.length} endings, ${achievements.length} achievements, ${intro.scenes.length} intro scenes, ${cityVisuals.length} city visuals (${readyVisualCount} ready, ${plannedVisualCount} planned) verified with 0 errors.`,
);
