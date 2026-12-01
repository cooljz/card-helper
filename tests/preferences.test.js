'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Prefs = require('../scripts/preferences.js');
const compat = require('../docs/tasks/fixtures/compat.json');

function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const key of Object.keys(obj)) {
      deepFreeze(obj[key]);
    }
  }
  return obj;
}

function itemsToPreferences(items) {
  const p = Prefs.emptyPreferences();
  for (const item of items) {
    if (item.kind === 'identical') p.identical = item.n;
    else if (item.kind === 'template') p.template = item.t;
    else if (item.kind === 'straight') p.straight = true;
    else if (item.kind === 'palindrome') p.palindrome = true;
    else if (item.kind === 'substring') p.substring = item.s;
  }
  return p;
}

test('compat.json pairwise compatibility matches isCompatible in both directions', () => {
  const t0 = Date.now();
  for (const entry of compat.pairs) {
    assert.equal(
      Prefs.isCompatible(entry.a, entry.b),
      entry.compatible,
      `Expected isCompatible(${JSON.stringify(entry.a)}, ${JSON.stringify(entry.b)}) === ${entry.compatible}`
    );
    assert.equal(
      Prefs.isCompatible(entry.b, entry.a),
      entry.compatible,
      `Expected isCompatible(${JSON.stringify(entry.b)}, ${JSON.stringify(entry.a)}) === ${entry.compatible}`
    );
  }
  const elapsed = Date.now() - t0;
  assert.equal(elapsed < 2000, true, `compat.json took ${elapsed}ms, expected < 2000ms`);
});

test('compat.json jointOnly items are pairwise compatible, findConflicts is empty, but isSatisfiable is false', () => {
  for (const entry of compat.jointOnly) {
    for (let i = 0; i < entry.items.length; i++) {
      for (let j = i + 1; j < entry.items.length; j++) {
        assert.equal(Prefs.isCompatible(entry.items[i], entry.items[j]), true);
      }
    }
    const prefs = itemsToPreferences(entry.items);
    assert.deepEqual(Prefs.findConflicts(prefs, []), []);
    assert.equal(Prefs.isSatisfiable(prefs), false);
  }
});

test('singleRepeat never produces conflicts with any template', () => {
  for (const t of ['ABCDABCD', 'AABBCCDD', 'ABABCDCD']) {
    const prefs = Object.assign(Prefs.emptyPreferences(), {
      singleRepeat: true,
      template: t,
    });
    assert.deepEqual(Prefs.findConflicts(prefs, []), []);
    assert.equal(Prefs.isSatisfiable(prefs), true);
  }
});

test('reducer handles all preference, excluded, preset, and cardHead transitions', () => {
  const base = {
    region: '01',
    preferences: Prefs.emptyPreferences(),
    excluded: [],
    cardHead: false,
    sort5: 'best',
  };

  // digits 6,8 -> toggleExcluded 6 -> digits ['8'], excluded ['6']
  let s = Prefs.reduce(base, { type: 'toggleDigit', digit: '6' });
  s = Prefs.reduce(s, { type: 'toggleDigit', digit: '8' });
  s = Prefs.reduce(s, { type: 'toggleExcluded', digit: '6' });
  assert.deepEqual(s.preferences.digits, ['8']);
  assert.deepEqual(s.excluded, ['6']);

  // toggleExcluded 6 again -> digits ['8'], excluded [] (6 not restored)
  s = Prefs.reduce(s, { type: 'toggleExcluded', digit: '6' });
  assert.deepEqual(s.preferences.digits, ['8']);
  assert.deepEqual(s.excluded, []);

  // excluded 5 -> toggleDigit 5 -> digits ['5'], excluded []
  s = Prefs.reduce(base, { type: 'toggleExcluded', digit: '5' });
  s = Prefs.reduce(s, { type: 'toggleDigit', digit: '5' });
  assert.deepEqual(s.preferences.digits, ['5']);
  assert.deepEqual(s.excluded, []);

  // digits 6 -> toggleDigit 6 -> digits []
  s = Prefs.reduce(base, { type: 'toggleDigit', digit: '6' });
  s = Prefs.reduce(s, { type: 'toggleDigit', digit: '6' });
  assert.deepEqual(s.preferences.digits, []);

  // digits 5, excluded 4 -> addExcluded '45' -> digits [], excluded ['4', '5']
  s = Prefs.reduce(base, { type: 'toggleDigit', digit: '5' });
  s = Prefs.reduce(s, { type: 'toggleExcluded', digit: '4' });
  s = Prefs.reduce(s, { type: 'addExcluded', digits: '45' });
  assert.deepEqual(s.preferences.digits, []);
  assert.deepEqual(s.excluded, ['4', '5']);

  // substring '520' -> toggleExcluded 2 -> substring '520', excluded ['2'], findConflicts non-empty
  s = Prefs.reduce(base, { type: 'setSubstring', value: '520' });
  s = Prefs.reduce(s, { type: 'toggleExcluded', digit: '2' });
  assert.equal(s.preferences.substring, '520');
  assert.deepEqual(s.excluded, ['2']);
  assert.equal(Prefs.findConflicts(s.preferences, s.excluded).length > 0, true);

  // excluded 5 -> setSubstring '520' -> excluded ['5'], substring '520', findConflicts non-empty
  s = Prefs.reduce(base, { type: 'toggleExcluded', digit: '5' });
  s = Prefs.reduce(s, { type: 'setSubstring', value: '520' });
  assert.deepEqual(s.excluded, ['5']);
  assert.equal(s.preferences.substring, '520');
  assert.equal(Prefs.findConflicts(s.preferences, s.excluded).length > 0, true);

  // identical 4, palindrome, singleRepeat, straight -> setTemplate 'ABCDABCD'
  s = Prefs.reduce(base, { type: 'setIdentical', value: 4 });
  s = Prefs.reduce(s, { type: 'setFlag', key: 'palindrome', value: true });
  s = Prefs.reduce(s, { type: 'setFlag', key: 'singleRepeat', value: true });
  s = Prefs.reduce(s, { type: 'setFlag', key: 'straight', value: true });
  s = Prefs.reduce(s, { type: 'setTemplate', value: 'ABCDABCD' });
  assert.equal(s.preferences.identical, 4);
  assert.equal(s.preferences.palindrome, true);
  assert.equal(s.preferences.singleRepeat, true);
  assert.equal(s.preferences.straight, true);
  assert.equal(s.preferences.template, 'ABCDABCD');
  const conflicts = Prefs.findConflicts(s.preferences, s.excluded);
  assert.equal(conflicts.some((c) => c.a.kind === 'identical' && c.b.kind === 'template'), true);
  assert.equal(conflicts.some((c) => c.a.kind === 'template' && c.b.kind === 'palindrome'), true);
  assert.equal(conflicts.some((c) => c.a.kind === 'straight' || c.b.kind === 'straight'), false);
  assert.equal(conflicts.length, 2);

  // template ABCABC -> setIdentical 5 -> both kept, conflicts non-empty
  s = Prefs.reduce(base, { type: 'setTemplate', value: 'ABCABC' });
  s = Prefs.reduce(s, { type: 'setIdentical', value: 5 });
  assert.equal(s.preferences.template, 'ABCABC');
  assert.equal(s.preferences.identical, 5);
  assert.equal(Prefs.findConflicts(s.preferences, s.excluded).length > 0, true);

  // template AABBCCDD -> setFlag straight true -> both kept, conflicts non-empty
  s = Prefs.reduce(base, { type: 'setTemplate', value: 'AABBCCDD' });
  s = Prefs.reduce(s, { type: 'setFlag', key: 'straight', value: true });
  assert.equal(s.preferences.template, 'AABBCCDD');
  assert.equal(s.preferences.straight, true);
  assert.equal(Prefs.findConflicts(s.preferences, s.excluded).length > 0, true);

  // excluded 0,5; substring 99 -> applyPreset 'geek01'
  s = Prefs.reduce(base, { type: 'addExcluded', digits: '05' });
  s = Prefs.reduce(s, { type: 'setSubstring', value: '99' });
  s = Prefs.reduce(s, { type: 'applyPreset', preset: 'geek01' });
  assert.deepEqual(s.preferences, Prefs.PRESETS.geek01);
  assert.deepEqual(s.excluded, ['5']);

  // excluded 5 -> applyPreset 'sub520'
  s = Prefs.reduce(base, { type: 'toggleExcluded', digit: '5' });
  s = Prefs.reduce(s, { type: 'applyPreset', preset: 'sub520' });
  assert.deepEqual(s.excluded, ['5']);
  assert.equal(Prefs.findConflicts(s.preferences, s.excluded).length > 0, true);

  // cardHead with region 01
  s = Prefs.reduce(base, { type: 'toggleCardHead' });
  assert.deepEqual(s.preferences.digits, ['0', '1', '2', '3']);
  assert.deepEqual(s.excluded, ['4', '5', '6', '7', '8', '9']);
  assert.equal(s.cardHead, true);

  // cardHead active -> setRegion '0'
  let sPartial = Prefs.reduce(s, { type: 'setRegion', region: '0' });
  assert.equal(sPartial.region, '0');
  assert.deepEqual(sPartial.preferences.digits, ['0', '1', '2', '3']);
  assert.deepEqual(sPartial.excluded, ['4', '5', '6', '7', '8', '9']);

  // region '00', cardHead active -> setRegion '01'
  let s00 = Prefs.reduce(s, { type: 'setRegion', region: '00' });
  assert.deepEqual(s00.preferences.digits, ['0', '2', '3']);
  let s01 = Prefs.reduce(s00, { type: 'setRegion', region: '01' });
  assert.deepEqual(s01.preferences.digits, ['0', '1', '2', '3']);
  assert.deepEqual(s01.excluded, ['4', '5', '6', '7', '8', '9']);

  // cardHead active -> removeExcluded '4' -> cardHead false, rest preserved
  let sRem = Prefs.reduce(s, { type: 'removeExcluded', digit: '4' });
  assert.equal(sRem.cardHead, false);
  assert.deepEqual(sRem.excluded, ['5', '6', '7', '8', '9']);
  assert.deepEqual(sRem.preferences.digits, ['0', '1', '2', '3']);

  // cardHead active -> setFlag straight true -> cardHead still true
  let sFlag = Prefs.reduce(s, { type: 'setFlag', key: 'straight', value: true });
  assert.equal(sFlag.cardHead, true);

  // region '0' -> toggleCardHead -> unchanged
  let sRegion0 = Prefs.reduce(base, { type: 'setRegion', region: '0' });
  let sNoChange = Prefs.reduce(sRegion0, { type: 'toggleCardHead' });
  assert.equal(sNoChange, sRegion0);

  // clearPreferences keeps excluded
  s = Prefs.reduce(base, { type: 'applyPreset', preset: 'lucky86' });
  s = Prefs.reduce(s, { type: 'toggleExcluded', digit: '4' });
  s = Prefs.reduce(s, { type: 'clearPreferences' });
  assert.equal(Prefs.hasPreferences(s.preferences), false);
  assert.deepEqual(s.excluded, ['4']);
});

test('reducer does not mutate deepFrozen state', () => {
  const frozen = deepFreeze(Prefs.createDefaultState());
  const actions = [
    { type: 'toggleDigit', digit: '2' },
    { type: 'toggleExcluded', digit: '4' },
    { type: 'clearDigits' },
    { type: 'addExcluded', digits: '57' },
    { type: 'removeExcluded', digit: '4' },
    { type: 'setFlag', key: 'straight', value: true },
    { type: 'setIdentical', value: 5 },
    { type: 'setTemplate', value: 'abab' },
    { type: 'setSubstring', value: '520' },
    { type: 'applyPreset', preset: 'geek01' },
    { type: 'toggleCardHead' },
    { type: 'setRegion', region: '02' },
    { type: 'setSort5', value: 'group' },
    { type: 'clearPreferences' },
  ];
  for (const act of actions) {
    assert.doesNotThrow(() => Prefs.reduce(frozen, act));
  }
});

test('serialize and deserialize round-trip and reject invalid payloads', () => {
  const conflicting = {
    region: '01',
    preferences: {
      digits: ['6', '8'],
      singleRepeat: true,
      straight: false,
      palindrome: true,
      identical: 4,
      template: 'ABCDABCD',
      substring: '520',
    },
    excluded: ['4'],
    cardHead: false,
    sort5: 'group',
  };
  assert.deepEqual(Prefs.deserialize(Prefs.serialize(conflicting)), conflicting);

  const emptyPrefState = {
    region: '01',
    preferences: Prefs.emptyPreferences(),
    excluded: ['4'],
    cardHead: false,
    sort5: 'best',
  };
  assert.deepEqual(Prefs.deserialize(Prefs.serialize(emptyPrefState)), emptyPrefState);

  const def = Prefs.createDefaultState();
  assert.deepEqual(Prefs.deserialize(null), def);
  assert.deepEqual(Prefs.deserialize('x'), def);
  assert.deepEqual(Prefs.deserialize('{"v":2}'), def);

  const overlapping = JSON.stringify({
    v: 1,
    region: '01',
    preferences: Object.assign(Prefs.emptyPreferences(), { digits: ['4'] }),
    excluded: ['4'],
    cardHead: false,
    sort5: 'best',
  });
  assert.deepEqual(Prefs.deserialize(overlapping), def);
});

test('all presets are conflict-free and createDefaultState has lucky86 active', () => {
  for (const key of Object.keys(Prefs.PRESETS)) {
    assert.deepEqual(Prefs.findConflicts(Prefs.PRESETS[key], []), []);
  }
  assert.equal(Prefs.activePreset(Prefs.createDefaultState()), 'lucky86');
});
