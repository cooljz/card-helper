'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Scoring = require('../scripts/scoring.js');
const cardsFixture = require('../docs/tasks/fixtures/cards.json');

test('cards.json fixture cases match scoreCard and formatScore', () => {
  for (const c of cardsFixture.cases) {
    const card16 = '22330001' + c.digits;
    const res = Scoring.scoreCard(card16, c.preferences, c.excluded);
    assert.equal(res.zero, c.zero, `zero mismatch for ${c.digits}`);
    assert.equal(res.hits, c.hits, `hits mismatch for ${c.digits}`);
    assert.equal(res.degreeSum, c.degreeSum, `degreeSum mismatch for ${c.digits}`);
    assert.equal(res.degreeCount, c.degreeCount, `degreeCount mismatch for ${c.digits}`);
    assert.equal(res.key, c.key, `key mismatch for ${c.digits}`);
    assert.equal(res.tags.join(' · '), c.tags, `tags mismatch for ${c.digits}`);
    assert.equal(
      Scoring.formatScore(res, res.degreeCount),
      c.scoreText,
      `scoreText mismatch for ${c.digits}`
    );
  }
});

test('compileScorer.scoreDigits matches scoreCard.key on 10000 seeded random 8-digit strings', () => {
  let seed = 123456789;
  function nextRand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  }

  const prefSets = [
    {
      prefs: { digits: ['6', '8'], singleRepeat: true, identical: 4, template: 'ABAB' },
      excl: ['4'],
    },
    {
      prefs: { straight: true, palindrome: true, substring: '52' },
      excl: [],
    },
    {
      prefs: { digits: ['0', '1', '2'], singleRepeat: true, identical: 5, template: 'AABBCCDD' },
      excl: ['9'],
    },
  ];

  const samples = [];
  for (let i = 0; i < 10000; i++) {
    const arr = new Uint8Array(8);
    let str = '';
    for (let k = 0; k < 8; k++) {
      const d = nextRand() % 10;
      arr[k] = d;
      str += String(d);
    }
    samples.push({ arr, str });
  }

  for (const { prefs, excl } of prefSets) {
    const scorer = Scoring.compileScorer(prefs, excl);
    for (let i = 0; i < samples.length; i++) {
      const { arr, str } = samples[i];
      const fastKey = scorer.scoreDigits(arr);
      const cardRes = Scoring.scoreCard('22330001' + str, prefs, excl);
      assert.equal(fastKey, cardRes.key);
    }
  }
});

test('formatPercent and formatScore handle rounding and all four formats', () => {
  assert.equal(Scoring.formatPercent(7, 1), 88);
  assert.equal(Scoring.formatPercent(6, 2), 38);
  assert.equal(Scoring.formatPercent(0, 0), null);

  assert.equal(Scoring.formatScore({ zero: true, hits: 0, degreeSum: 0 }, 1), '零分');
  assert.equal(Scoring.formatScore({ zero: false, hits: 2, degreeSum: 16 }, 2), '2项 100%');
  assert.equal(
    Scoring.formatScore({ zero: false, hits: 2, degreeSum: 16 }, 2, { compact: true }),
    '2项100%'
  );
  assert.equal(Scoring.formatScore({ zero: false, hits: 2, degreeSum: 0 }, 0), '2项');
});

test('BocScoring.factory is self-contained and runnable via new Function', () => {
  const rebuilt = new Function('return (' + Scoring.factory.toString() + ')')()();
  const c = cardsFixture.cases[0];
  const res = rebuilt.scoreCard('22330001' + c.digits, c.preferences, c.excluded);
  assert.equal(res.key, c.key);
  assert.equal(res.tags.join(' · '), c.tags);
});
