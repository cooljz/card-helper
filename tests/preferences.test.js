'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../scripts/preferences.js');
const compat = require('../docs/tasks/fixtures/compat.json');

function state(preferences = {}, extra = {}) {
  return Object.assign(
    {
      region: '01',
      preferences: Object.assign(P.emptyPreferences(), preferences),
      excluded: [],
      cardHead: false,
      sort5: 'best',
    },
    extra
  );
}

function run(start, ...actions) {
  return actions.reduce(P.reduce, start);
}

function combine(items) {
  const preferences = P.emptyPreferences();
  items.forEach((item) => {
    if (item.kind === 'identical') preferences.identical = item.n;
    else if (item.kind === 'template') preferences.template = item.t;
    else if (item.kind === 'substring') preferences.substring = item.s;
    else preferences[item.kind] = true;
  });
  return preferences;
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test('compat.json pairs match in both directions within 2 seconds', () => {
  const started = Date.now();
  for (const { a, b, compatible } of compat.pairs) {
    assert.equal(P.isCompatible(a, b), compatible, JSON.stringify([a, b]));
    assert.equal(P.isCompatible(b, a), compatible, JSON.stringify([b, a]));
  }
  const jointOnly = compat.jointOnly.map((entry) => entry.items);
  for (const items of jointOnly) {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        assert.equal(P.isCompatible(items[i], items[j]), true, JSON.stringify(items));
      }
    }
    const preferences = combine(items);
    assert.equal(P.isSatisfiable(preferences), false, JSON.stringify(items));
    assert.deepEqual(P.findConflicts(preferences, []), []);
  }
  assert.ok(Date.now() - started < 2000);
});

test('single repeat never conflicts', () => {
  for (const template of ['ABCDABCD', 'AABBCCDD', 'ABABCDCD']) {
    assert.deepEqual(P.findConflicts(combine([{ kind: 'singleRepeat' }, { kind: 'template', t: template }]), []), []);
  }
});

test('digit and exclusion actions override each other', () => {
  let s = run(state({ digits: ['6', '8'] }), { type: 'toggleExcluded', digit: '6' });
  assert.deepEqual([s.preferences.digits, s.excluded], [['8'], ['6']]);
  s = run(s, { type: 'toggleExcluded', digit: '6' });
  assert.deepEqual([s.preferences.digits, s.excluded], [['8'], []]);

  s = run(state({}, { excluded: ['5'] }), { type: 'toggleDigit', digit: '5' });
  assert.deepEqual([s.preferences.digits, s.excluded], [['5'], []]);
  s = run(state({ digits: ['6'] }), { type: 'toggleDigit', digit: '6' });
  assert.deepEqual(s.preferences.digits, []);
  s = run(state({ digits: ['5'] }, { excluded: ['4'] }), { type: 'addExcluded', digits: '45' });
  assert.deepEqual([s.preferences.digits, s.excluded], [[], ['4', '5']]);
});

test('substring and exclusion conflicts are reported, never auto-resolved', () => {
  let s = run(state({ substring: '520' }), { type: 'toggleExcluded', digit: '2' });
  assert.equal(s.preferences.substring, '520');
  assert.deepEqual(s.excluded, ['2']);
  assert.ok(P.findConflicts(s.preferences, s.excluded).length > 0);

  s = run(state({}, { excluded: ['5'] }), { type: 'setSubstring', value: '520' });
  assert.deepEqual([s.excluded, s.preferences.substring], [['5'], '520']);
  assert.ok(P.findConflicts(s.preferences, s.excluded).length > 0);
});

test('pattern actions keep every other choice', () => {
  const start = state({ identical: 4, palindrome: true, singleRepeat: true, straight: true });
  const s = run(start, { type: 'setTemplate', value: 'ABCDABCD' });
  assert.deepEqual(s.preferences, Object.assign({}, start.preferences, { template: 'ABCDABCD' }));
  const others = P.findConflicts(s.preferences, [])
    .filter((c) => c.a.kind === 'template' || c.b.kind === 'template')
    .map((c) => (c.a.kind === 'template' ? c.b.kind : c.a.kind))
    .sort();
  assert.deepEqual(others, ['identical', 'palindrome']);

  const five = run(state({ template: 'ABCABC' }), { type: 'setIdentical', value: 5 });
  assert.deepEqual([five.preferences.template, five.preferences.identical], ['ABCABC', 5]);
  assert.ok(P.findConflicts(five.preferences, []).length > 0);

  const straight = run(state({ template: 'AABBCCDD' }), { type: 'setFlag', key: 'straight', value: true });
  assert.deepEqual([straight.preferences.template, straight.preferences.straight], ['AABBCCDD', true]);
  assert.ok(P.findConflicts(straight.preferences, []).length > 0);
});

test('presets replace preferences and release only their own digits', () => {
  const geek = run(state({ substring: '99' }, { excluded: ['0', '5'] }), { type: 'applyPreset', preset: 'geek01' });
  assert.deepEqual(geek.preferences, P.PRESETS.geek01);
  assert.deepEqual(geek.excluded, ['5']);

  const sub = run(state({}, { excluded: ['5'] }), { type: 'applyPreset', preset: 'sub520' });
  assert.deepEqual(sub.excluded, ['5']);
  assert.ok(P.findConflicts(sub.preferences, sub.excluded).length > 0);

  for (const key of Object.keys(P.PRESETS)) assert.deepEqual(P.findConflicts(P.PRESETS[key], []), []);
  assert.deepEqual(Object.keys(P.PRESETS), ['lucky86', 'geek01', 'sub520']);
  assert.equal(P.activePreset(P.createDefaultState()), 'lucky86');
  assert.equal(P.activePreset(state()), null);
});

test('card head derives lists, follows the region and exits on manual digit edits', () => {
  const on = run(state(), { type: 'toggleCardHead' });
  assert.deepEqual(on.preferences.digits, ['0', '1', '2', '3']);
  assert.deepEqual(on.excluded, ['4', '5', '6', '7', '8', '9']);
  assert.equal(on.cardHead, true);

  const partial = run(on, { type: 'setRegion', region: '0' });
  assert.deepEqual(
    [partial.preferences.digits, partial.excluded, partial.region],
    [on.preferences.digits, on.excluded, '0']
  );

  const zero = run(state({}, { region: '00' }), { type: 'toggleCardHead' });
  assert.deepEqual(zero.preferences.digits, ['0', '2', '3']);
  const moved = run(zero, { type: 'setRegion', region: '01' });
  assert.deepEqual(moved.preferences.digits, ['0', '1', '2', '3']);
  assert.deepEqual(moved.excluded, ['4', '5', '6', '7', '8', '9']);

  const removed = run(on, { type: 'removeExcluded', digit: '7' });
  assert.equal(removed.cardHead, false);
  assert.deepEqual(removed.excluded, ['4', '5', '6', '8', '9']);
  assert.deepEqual(removed.preferences.digits, on.preferences.digits);

  assert.equal(run(on, { type: 'setFlag', key: 'straight', value: true }).cardHead, true);
  const short = state({}, { region: '0' });
  assert.equal(run(short, { type: 'toggleCardHead' }), short);
  assert.equal(run(on, { type: 'clearDigits' }).cardHead, false);
  assert.deepEqual(run(on, { type: 'clearDigits' }).excluded, on.excluded);
});

test('clearPreferences keeps exclusions; no-ops and bad input return the same state', () => {
  const cleared = run(state({ digits: ['1'], substring: '11' }, { excluded: ['4'] }), { type: 'clearPreferences' });
  assert.equal(P.hasPreferences(cleared.preferences), false);
  assert.deepEqual(cleared.excluded, ['4']);

  const s = state();
  for (const action of [
    { type: 'nope' },
    { type: 'toggleDigit', digit: '12' },
    { type: 'removeExcluded', digit: '3' },
    { type: 'setFlag', key: 'digits', value: true },
    { type: 'setIdentical', value: 6 },
    { type: 'setSort5', value: 'x' },
    { type: 'applyPreset', preset: 'toString' },
  ]) {
    assert.equal(P.reduce(s, action), s, action.type);
  }
});

test('templates and substrings are normalised', () => {
  assert.equal(P.normalizeTemplate('abab'), 'ABAB');
  for (const bad of ['ABC', 'ABABABABA', 'AB1B', '', 'ſſſſ', null]) assert.equal(P.normalizeTemplate(bad), null);
  assert.equal(run(state(), { type: 'setSubstring', value: '5a2 0123456789' }).preferences.substring, '52012345');
});

test('actions never mutate their input', () => {
  const frozen = deepFreeze(run(P.createDefaultState(), { type: 'addExcluded', digits: '4' }));
  const actions = [
    { type: 'toggleDigit', digit: '6' },
    { type: 'toggleExcluded', digit: '8' },
    { type: 'clearDigits' },
    { type: 'addExcluded', digits: '45' },
    { type: 'removeExcluded', digit: '4' },
    { type: 'setFlag', key: 'palindrome', value: true },
    { type: 'setIdentical', value: null },
    { type: 'setTemplate', value: 'abab' },
    { type: 'setSubstring', value: '12' },
    { type: 'applyPreset', preset: 'geek01' },
    { type: 'toggleCardHead' },
    { type: 'setRegion', region: '02' },
    { type: 'setSort5', value: 'group' },
    { type: 'clearPreferences' },
  ];
  actions.forEach((action) => P.reduce(frozen, action));
});

test('serialisation round-trips valid records and resets invalid ones', () => {
  const conflicting = state(
    { substring: '520', identical: 5, template: 'ABCDABCD' },
    { excluded: ['5'], sort5: 'group', region: '1' }
  );
  for (const s of [P.createDefaultState(), conflicting, state()]) {
    assert.deepEqual(P.deserialize(P.serialize(s)), s);
  }
  const overlap = JSON.stringify(Object.assign({ v: 1 }, state({ digits: ['5'] }, { excluded: ['5'] })));
  for (const text of [null, 'x', 'null', '{"v":2}', '{"v":1}', overlap]) {
    assert.deepEqual(P.deserialize(text), P.createDefaultState(), String(text));
  }
});
