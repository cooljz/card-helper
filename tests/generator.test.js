'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../scripts/generator.js');
const Rules = require('../scripts/card-rules.js');
const Scoring = require('../scripts/scoring.js');
const P = require('../scripts/preferences.js');

const candidates = (tail) =>
  Rules.generateCandidates({ mode: tail.length === 6 ? 'tail6' : 'tail5_last', region: '01', tail })
    .candidates;
const assigned = (result) => result.rows.map((r) => r.candidate.segments.assigned).join(',');
const scores = (result) =>
  result.rows.map((r) => (r.score ? Scoring.formatScore(r.score, result.degreeCount) : null));
const geek = { preferences: P.PRESETS.geek01, excluded: [] };

test('rows are ordered by score', () => {
  const result = G.prepareRows(candidates('001010'), geek);
  assert.equal(assigned(result), '00,18,91,26,34,42,59,67,75,83');
  assert.deepEqual(scores(result), ['3项 100%', ...Array(2).fill('1项 88%'), ...Array(7).fill('1项 75%')]);
  assert.equal(result.scored, true);
});

test('excluded cards go last as zero cards and can be hidden', () => {
  const options = { preferences: P.PRESETS.geek01, excluded: ['9'] };
  const shown = G.prepareRows(candidates('001010'), options);
  assert.equal(assigned(shown), '00,18,26,34,42,67,75,83,59,91');
  assert.deepEqual(scores(shown).slice(-2), ['零分', '零分']);
  const hidden = G.prepareRows(candidates('001010'), Object.assign({ hideExcluded: true }, options));
  assert.equal(hidden.rows.length, 8);
  assert.equal(hidden.hiddenByExcluded, 2);
});

test('without preferences the original order is kept', () => {
  const preferences = P.emptyPreferences();
  const excluded = G.prepareRows(candidates('001010'), { preferences, excluded: ['9'] });
  assert.equal(assigned(excluded), '00,18,26,34,42,67,75,83,59,91');
  assert.ok(excluded.rows.every((r) => r.score === null));
  assert.equal(excluded.scored, false);
  const plain = G.prepareRows(candidates('001010'), { preferences, excluded: [] });
  assert.equal(assigned(plain), '00,18,26,34,42,59,67,75,83,91');
});

test('a tail can have every card excluded', () => {
  const result = G.prepareRows(candidates('886868'), {
    preferences: P.emptyPreferences(),
    excluded: ['0', '1', '2', '3', '4', '5', '7', '9'],
  });
  assert.equal(result.rows.length, 10);
  assert.ok(result.rows.every((r) => r.excludedFound.length > 0));
});

test('rule-blocked rows are counted and hidden independently', () => {
  const result = G.prepareRows(candidates('000123'), {
    preferences: P.emptyPreferences(),
    excluded: ['0'],
    hideNonCompliant: true,
    hideExcluded: true,
  });
  assert.deepEqual([result.rows.length, result.hiddenByRules, result.hiddenByExcluded], [0, 10, 10]);
});

test('CSV carries assigned digits and scores and escapes text', () => {
  const result = G.prepareRows(candidates('001010'), { preferences: P.PRESETS.geek01, excluded: ['9'] });
  result.rows[0].candidate.violations = [{ message: 'a,"b"' }];
  const lines = G.buildCsv(result.rows, result.degreeCount).split('\n');
  assert.equal(lines.length, 11);
  assert.equal(lines[0], '序号,完整卡号,格式化卡号,地区位,系统派发位,自选尾号,校验位,规则状态,说明,得分');
  assert.equal(
    lines[1],
    '1,"2233000100001010","2233 0001 0000 1010","01","00","001010",0,合规推荐,"a,""b""","3项 100%"'
  );
  assert.ok(lines[10].endsWith('"含排除数字 9","零分"'));
  const unscored = G.prepareRows(candidates('001010'), { preferences: P.emptyPreferences() });
  assert.ok(G.buildCsv(unscored.rows, 0).split('\n')[1].endsWith('"",""'));
});

test('preference summaries list the selected items in order', () => {
  assert.equal(G.summarizePreferences(P.PRESETS.lucky86), '偏好数字 6、8 · 单项重复 · 四连及以上');
  assert.equal(G.summarizePreferences(P.PRESETS.sub520), '偏好数字 7 · 四连及以上 · 必含 520');
  assert.equal(G.summarizePreferences(P.emptyPreferences()), '');
});

function controllerHarness() {
  let time = 0;
  let timer = null;
  const log = [];
  const controller = G.createTailController({
    setTimeout(fn, ms) {
      timer = { fn, at: time + ms };
      return timer;
    },
    clearTimeout(handle) {
      if (timer === handle) timer = null;
    },
    validate: (v) =>
      Rules.generateCandidates({ mode: v.length === 5 ? 'tail5_last' : 'tail6', region: '01', tail: v }).ok,
    onCommit: (v) => log.push(['commit', v]),
    onPending: (v, reason) => log.push([reason, v]),
  });
  const advance = (ms) => {
    time += ms;
    if (timer && timer.at <= time) {
      const { fn } = timer;
      timer = null;
      fn();
    }
  };
  const commits = () => log.filter(([kind]) => kind === 'commit').map(([, v]) => v);
  return { controller, advance, commits, log };
}

test('continuous typing commits once', () => {
  assert.equal(G.DEBOUNCE_MS, 500);
  const h = controllerHarness();
  for (const value of ['0', '00', '001', '0010', '00101', '001010']) {
    h.controller.input(value);
    h.advance(200);
  }
  h.advance(500);
  assert.deepEqual(h.commits(), ['001010']);
});

test('commit happens exactly after the delay', () => {
  const h = controllerHarness();
  h.controller.input('00101');
  h.advance(499);
  assert.deepEqual(h.commits(), []);
  h.advance(1);
  assert.deepEqual(h.commits(), ['00101']);
});

test('set and clear cancel pending input', () => {
  const h = controllerHarness();
  h.controller.input('00101');
  h.controller.set('2233 *8');
  h.advance(1000);
  assert.deepEqual(h.commits(), ['2233?8']);
  h.controller.input('00101');
  h.controller.clear();
  h.advance(1000);
  assert.deepEqual(h.commits(), ['2233?8']);
  assert.deepEqual(h.log[h.log.length - 1], ['short', '']);
});

test('invalid input is reported and wildcards commit as 6 digits', () => {
  const h = controllerHarness();
  h.controller.input('abcde');
  h.advance(500);
  assert.deepEqual(h.log[h.log.length - 1], ['invalid', 'abcde']);
  h.controller.input('2233?8');
  h.advance(500);
  assert.deepEqual(h.commits(), ['2233?8']);
});
