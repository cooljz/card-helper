'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../scripts/scoring.js');
const { cases } = require('../docs/tasks/fixtures/cards.json');

test('cards.json cases score and label as expected', () => {
  for (const c of cases) {
    const result = S.scoreCard('22330001' + c.digits, c.preferences, c.excluded);
    const label = JSON.stringify([c.digits, c.preferences, c.excluded]);
    for (const field of ['zero', 'hits', 'degreeSum', 'degreeCount', 'key']) {
      assert.equal(result[field], c[field], `${field} ${label}`);
    }
    assert.equal(result.tags.join(' · '), c.tags, label);
    assert.equal(S.formatScore(result, result.degreeCount), c.scoreText, label);
  }
});

// Independent string-based reference for the fast scorer.
function naiveKey(text, p, excluded) {
  if (excluded.some((d) => text.includes(d))) return 0;
  if (p.substring && !text.includes(p.substring)) return 0;
  const slices = [];
  for (let i = 0; i < 8; i++) for (let j = i + 1; j <= 8; j++) slices.push(text.slice(i, j));
  const longest = (ok) => slices.filter(ok).reduce((m, s) => Math.max(m, s.length), 0);
  const preferred = p.digits || [];
  let hits = 0;
  let sum = 0;
  if (preferred.length) {
    const n = [...text].filter((d) => preferred.includes(d)).length;
    sum += n;
    if (n === 8) hits += 1;
  }
  if (p.singleRepeat) {
    const pool = preferred.length ? preferred : [...'0123456789'];
    sum += Math.max(...pool.map((d) => text.split(d).length - 1));
  }
  if (p.identical && longest((s) => new Set(s).size === 1) >= p.identical) hits += 1;
  if (p.template) {
    const matched = slices.some(
      (s) =>
        s.length === p.template.length &&
        [...s].every((d, i) => [...s].every((e, j) => (d === e) === (p.template[i] === p.template[j])))
    );
    if (matched) hits += 1;
  }
  if (p.straight) {
    const n = longest((s) =>
      [1, -1].some((by) => [...s].every((d, i) => i === 0 || Number(d) - Number(s[i - 1]) === by))
    );
    if (n >= 3) {
      hits += 1;
      sum += n;
    }
  }
  if (p.palindrome) {
    const n = longest((s) => s === [...s].reverse().join('') && new Set(s).size > 1);
    if (n >= 4) {
      hits += 1;
      sum += n;
    }
  }
  return 1 + hits * 100 + sum;
}

test('scoreDigits agrees with scoreCard and a naive reference on 10000 seeded strings', () => {
  const settings = [
    [{ digits: ['6', '8'], identical: 4, template: 'ABAB' }, []],
    [{ singleRepeat: true, straight: true, palindrome: true }, []],
    [{ digits: ['0', '1', '2'], singleRepeat: true, identical: 3, template: 'ABCABC' }, ['9']],
    [{ template: 'AABBCCDD', palindrome: true }, []],
    [{ substring: '12', straight: true, identical: 5, template: 'AABB' }, ['0']],
  ];
  const compiled = settings.map(([p, x]) => S.compileScorer(p, x));
  let seed = 20261201;
  const random = (n) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let i = 0; i < 10000; i++) {
    // A small alphabet on half of the strings makes patterns common.
    const alphabet = i % 2 ? 10 : 3;
    const text = Array.from({ length: 8 }, () => random(alphabet)).join('');
    const index = i % settings.length;
    const [p, x] = settings[index];
    const key = compiled[index].scoreDigits(Uint8Array.from(text, Number));
    assert.equal(key, S.scoreCard('22330001' + text, p, x).key, text);
    assert.equal(key, naiveKey(text, p, x), `${text} ${JSON.stringify(p)}`);
  }
});

test('compiled scorers ignore later changes to their input', () => {
  const preferences = { digits: ['1'] };
  const scorer = S.compileScorer(preferences, []);
  preferences.digits.push('2');
  preferences.straight = true;
  assert.equal(scorer.scoreDigits([2, 2, 2, 2, 2, 2, 2, 2]), 1);
});

test('zero cards keep tags and report why', () => {
  const result = S.scoreCard('2233000166668686', { digits: ['6', '8'], substring: '99' }, ['8']);
  assert.equal(result.zero, true);
  assert.deepEqual(result.excludedFound, ['8']);
  assert.equal(result.missingSubstring, true);
  assert.deepEqual(result.tags, ['8位偏好数字']);
});

test('formatting rounds only for display', () => {
  assert.equal(S.formatPercent(7, 1), 88);
  assert.equal(S.formatPercent(6, 2), 38);
  assert.equal(S.formatPercent(0, 0), null);
  const score = { zero: false, hits: 2, degreeSum: 8 };
  assert.equal(S.formatScore(score, 1), '2项 100%');
  assert.equal(S.formatScore(score, 1, { compact: true }), '2项100%');
  assert.equal(S.formatScore(score, 0), '2项');
  assert.equal(S.formatScore({ zero: true, hits: 0, degreeSum: 0 }, 1), '零分');
});

test('the factory is self-contained', () => {
  const rebuilt = new Function('return (' + S.factory.toString() + ')')()();
  const args = ['2233000100001010', { digits: ['0', '1'], identical: 4, template: 'ABAB' }, []];
  assert.deepEqual(rebuilt.scoreCard(...args), S.scoreCard(...args));
});
