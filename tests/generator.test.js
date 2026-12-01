'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../scripts/card-rules.js');
const Prefs = require('../scripts/preferences.js');
const Scoring = require('../scripts/scoring.js');
const Generator = require('../scripts/generator.js');

function createFakeTimers() {
  let currentTime = 0;
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimeout: (fn, ms) => {
      const id = nextId++;
      tasks.set(id, { id, at: currentTime + (ms || 0), fn });
      return id;
    },
    clearTimeout: (id) => {
      tasks.delete(id);
    },
    advanceBy: (ms) => {
      const target = currentTime + ms;
      while (true) {
        let earliest = null;
        for (const t of tasks.values()) {
          if (t.at <= target && (!earliest || t.at < earliest.at || (t.at === earliest.at && t.id < earliest.id))) {
            earliest = t;
          }
        }
        if (!earliest) break;
        tasks.delete(earliest.id);
        currentTime = earliest.at;
        earliest.fn();
      }
      currentTime = target;
    },
  };
}

test('prepareRows sorts by score with geek01 preset on 001010', () => {
  const gen = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '001010' });
  const res = Generator.prepareRows(gen.candidates, {
    preferences: Prefs.PRESETS.geek01,
    excluded: [],
    hideNonCompliant: true,
    hideExcluded: false,
  });

  assert.equal(res.scored, true);
  assert.deepEqual(
    res.rows.map((r) => r.candidate.segments.assigned),
    ['00', '18', '91', '26', '34', '42', '59', '67', '75', '83']
  );
  const scoreTexts = res.rows.map((r) => Scoring.formatScore(r.score, res.degreeCount));
  assert.deepEqual(scoreTexts, [
    '3项 100%',
    '1项 88%',
    '1项 88%',
    '1项 75%',
    '1项 75%',
    '1项 75%',
    '1项 75%',
    '1项 75%',
    '1项 75%',
    '1项 75%',
  ]);
});

test('prepareRows places excluded rows last and hides them when hideExcluded is true', () => {
  const gen = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '001010' });
  const visibleRes = Generator.prepareRows(gen.candidates, {
    preferences: Prefs.PRESETS.geek01,
    excluded: ['9'],
    hideNonCompliant: true,
    hideExcluded: false,
  });
  assert.deepEqual(
    visibleRes.rows.map((r) => r.candidate.segments.assigned),
    ['00', '18', '26', '34', '42', '67', '75', '83', '59', '91']
  );
  assert.equal(Scoring.formatScore(visibleRes.rows[8].score, visibleRes.degreeCount), '零分');
  assert.equal(Scoring.formatScore(visibleRes.rows[9].score, visibleRes.degreeCount), '零分');

  const hiddenRes = Generator.prepareRows(gen.candidates, {
    preferences: Prefs.PRESETS.geek01,
    excluded: ['9'],
    hideNonCompliant: true,
    hideExcluded: true,
  });
  assert.equal(hiddenRes.rows.length, 8);
  assert.equal(hiddenRes.hiddenByExcluded, 2);
});

test('prepareRows with no preferences but excluded places excluded last with null score', () => {
  const gen = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '001010' });
  const res = Generator.prepareRows(gen.candidates, {
    preferences: Prefs.emptyPreferences(),
    excluded: ['9'],
    hideNonCompliant: true,
    hideExcluded: false,
  });
  assert.equal(res.scored, false);
  assert.deepEqual(
    res.rows.map((r) => r.candidate.segments.assigned),
    ['00', '18', '26', '34', '42', '67', '75', '83', '59', '91']
  );
  assert.equal(res.rows.every((r) => r.score === null), true);
});

test('prepareRows with no preferences and no excluded keeps original order', () => {
  const gen = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '001010' });
  const res = Generator.prepareRows(gen.candidates, {
    preferences: Prefs.emptyPreferences(),
    excluded: [],
    hideNonCompliant: true,
    hideExcluded: false,
  });
  assert.deepEqual(
    res.rows.map((r) => r.candidate.segments.assigned),
    ['00', '18', '26', '34', '42', '59', '67', '75', '83', '91']
  );
});

test('prepareRows marks all 10 cards of 886868 as excluded when only 6,8 allowed', () => {
  const gen = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '886868' });
  const res = Generator.prepareRows(gen.candidates, {
    preferences: Prefs.emptyPreferences(),
    excluded: ['0', '1', '2', '3', '4', '5', '7', '9'],
    hideNonCompliant: false,
    hideExcluded: false,
  });
  assert.equal(res.rows.length, 10);
  assert.equal(res.rows.every((r) => r.excludedFound.length > 0), true);
});

test('buildCsv outputs header with assigned column, score column, and escaped notes', () => {
  const gen = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '000123' });
  const prep = Generator.prepareRows(gen.candidates, {
    preferences: Prefs.PRESETS.lucky86,
    excluded: ['4'],
    hideNonCompliant: false,
    hideExcluded: false,
  });
  // Inject a comma/quote in a violation message to verify escaping
  prep.rows[0].candidate.violations.push({ type: 'test', message: '含"测试",逗号' });
  const csv = Generator.buildCsv(prep.rows, prep.degreeCount);
  const lines = csv.split('\n');
  assert.equal(
    lines[0],
    '序号,完整卡号,格式化卡号,地区位,系统派发位,自选尾号,校验位,规则状态,说明,得分'
  );
  assert.equal(lines.length, 11);
  assert.equal(lines[1].includes('"含""测试"",逗号"'), false);
  assert.equal(lines[1].includes('含""测试"",逗号'), true);
});

test('summarizePreferences formats presets and empty preferences', () => {
  assert.equal(
    Generator.summarizePreferences(Prefs.PRESETS.lucky86),
    '偏好数字 6、8 · 单项重复 · 四连及以上'
  );
  assert.equal(
    Generator.summarizePreferences(Prefs.PRESETS.sub520),
    '偏好数字 7 · 四连及以上 · 必含 520'
  );
  assert.equal(Generator.summarizePreferences(Prefs.emptyPreferences()), '');
});

test('createTailController debounces manual input at 500ms and handles set/clear/invalid', () => {
  assert.equal(Generator.DEBOUNCE_MS, 500);
  const timers = createFakeTimers();
  const commits = [];
  const pendings = [];

  const ctrl = Generator.createTailController({
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    delayMs: Generator.DEBOUNCE_MS,
    validate: (v) => {
      const mode = v.length === 5 ? 'tail5_last' : v.length === 6 ? 'tail6' : null;
      if (!mode) return false;
      return Rules.generateCandidates({ mode, region: '01', tail: v }).ok;
    },
    onCommit: (v) => commits.push(v),
    onPending: (v, reason) => pendings.push({ v, reason }),
  });

  // Type every 200ms -> only final 001010 committed after 500ms
  const seq = ['0', '00', '001', '0010', '00101', '001010'];
  for (let i = 0; i < seq.length; i++) {
    ctrl.input(seq[i]);
    if (i < seq.length - 1) timers.advanceBy(200);
  }
  assert.equal(commits.length, 0);
  timers.advanceBy(499);
  assert.equal(commits.length, 0);
  timers.advanceBy(1);
  assert.deepEqual(commits, ['001010']);

  // 00101: 499ms no commit, 500ms commit
  ctrl.input('00101');
  timers.advanceBy(499);
  assert.equal(commits.length, 1);
  timers.advanceBy(1);
  assert.deepEqual(commits, ['001010', '00101']);

  // set cancels pending and commits immediately
  ctrl.input('123456');
  ctrl.set('2233?8');
  assert.deepEqual(commits, ['001010', '00101', '2233?8']);
  timers.advanceBy(600);
  assert.equal(commits.length, 3);

  // clear cancels pending
  ctrl.input('123456');
  ctrl.clear();
  assert.deepEqual(pendings[pendings.length - 1], { v: '', reason: 'short' });
  timers.advanceBy(600);
  assert.equal(commits.length, 3);

  // abcde -> invalid
  ctrl.input('abcde');
  timers.advanceBy(500);
  assert.deepEqual(pendings[pendings.length - 1], { v: 'abcde', reason: 'invalid' });
  assert.equal(commits.length, 3);
});
