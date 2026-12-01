'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Scoring = require('../scripts/scoring.js');
const Ranking = require('../scripts/ranking.js');
const Rules = require('../scripts/card-rules.js');
const rankingFixture = require('../docs/tasks/fixtures/ranking.json');

const scenarioCache = new Map();

function runScenario(s) {
  const key = s.id;
  if (scenarioCache.has(key)) return scenarioCache.get(key);
  const job = Ranking.createJob({
    region: s.region,
    preferences: s.preferences,
    excluded: s.excluded,
  });
  const finished = job.step(job.total);
  assert.equal(finished, true);
  const res = job.results(20000);
  scenarioCache.set(key, res);
  return res;
}

function assertItemMatchesFixture(actual, expected, preferences, excluded) {
  for (const field of Object.keys(expected)) {
    if (field === 'bestTags') {
      const tags = Scoring.scoreCard(actual.bestCard, preferences, excluded).tags.join(' · ');
      assert.equal(tags, expected.bestTags, `bestTags mismatch for tail ${expected.tail}`);
    } else {
      assert.deepEqual(
        actual[field],
        expected[field],
        `field ${field} mismatch for tail ${expected.tail}`
      );
    }
  }
}

test('ranking.json all 11 scenarios match totals, top items, named items, and bestTags', () => {
  for (const s of rankingFixture.scenarios) {
    const res = runScenario(s);
    assert.equal(res.degreeCount, s.degreeCount, `${s.id} degreeCount`);
    assert.equal(res.tail6.total, s.total6, `${s.id} total6`);
    assert.equal(res.tail5best.total, s.total5, `${s.id} total5`);
    assert.equal(res.tail5group.total, s.total5, `${s.id} total5 group`);
    const expectedTm = 'templateMatched' in s ? s.templateMatched : null;
    assert.equal(res.templateMatched, expectedTm, `${s.id} templateMatched`);

    for (const listKey of ['tail6', 'tail5best', 'tail5group']) {
      const fxList = s[listKey];
      const actItems = res[listKey].items;
      for (let i = 0; i < fxList.top.length; i++) {
        assertItemMatchesFixture(actItems[i], fxList.top[i], s.preferences, s.excluded);
      }
      for (const named of fxList.named) {
        const found = actItems.find((x) => x.tail === named.tail);
        if (named.listed === false) {
          assert.equal(found, undefined, `${s.id} ${listKey} ${named.tail} should not be listed`);
        } else {
          assert.ok(found, `${s.id} ${listKey} ${named.tail} should be found`);
          assertItemMatchesFixture(found, named, s.preferences, s.excluded);
        }
      }
    }
  }
});

test('S1 counts tails with best.hits >= 2 accurately', () => {
  const s1 = rankingFixture.scenarios.find((s) => s.id === 'S1');
  const job = Ranking.createJob({
    region: s1.region,
    preferences: s1.preferences,
    excluded: s1.excluded,
  });
  job.step(job.total);
  const full = job.results(1000000);
  const count6 = full.tail6.items.filter((x) => x.best.hits >= 2).length;
  const count5 = full.tail5best.items.filter((x) => x.best.hits >= 2).length;
  assert.equal(count6, s1.tails6WithBestHits2);
  assert.equal(count5, s1.tails5WithBestHits2);
});

test('BOC sequential rule filtering reduces tail6 and tail5 totals accurately', () => {
  const baseOpts = {
    region: '01',
    preferences: { digits: ['6'] },
    excluded: [],
  };
  const job4 = Ranking.createJob(
    Object.assign({}, baseOpts, { rules: { forbidSequential: true, minSequentialRun: 4 } })
  );
  job4.step(job4.total);
  const res4 = job4.results(1);
  assert.equal(res4.tail6.total, 959158);
  assert.equal(res4.tail5best.total, 96932);

  const job3 = Ranking.createJob(
    Object.assign({}, baseOpts, { rules: { forbidSequential: true, minSequentialRun: 3 } })
  );
  job3.step(job3.total);
  const res3 = job3.results(1);
  assert.equal(res3.tail6.total, 904728);
  assert.equal(res3.tail5best.total, 92728);
});

test('stepped execution with step(777) produces identical results to single step(100000)', () => {
  const s4 = rankingFixture.scenarios.find((s) => s.id === 'S4');
  const expected = runScenario(s4);

  const job = Ranking.createJob({
    region: s4.region,
    preferences: s4.preferences,
    excluded: s4.excluded,
  });
  while (!job.step(777)) {
    // continue
  }
  assert.equal(job.done, job.total);
  const actual = job.results(20000);
  assert.deepEqual(actual, expected);
});

test('partial step(5000) returns valid interim rankings', () => {
  const s1 = rankingFixture.scenarios.find((s) => s.id === 'S1');
  const job = Ranking.createJob({
    region: s1.region,
    preferences: s1.preferences,
    excluded: s1.excluded,
  });
  const done = job.step(5000);
  assert.equal(done, false);
  assert.equal(job.done, 5000);
  const interim = job.results(15);
  assert.equal(interim.tail5best.items.length <= 15, true);
  assert.equal(interim.tail5best.items[0].rank, 1);
  for (const item of interim.tail5best.items) {
    assert.equal(Number(item.tail) < 5000, true);
  }
});

test('S1 top 3 tails match independent BocCardRules.generateCandidates + scoreCard aggregation', () => {
  const s1 = rankingFixture.scenarios.find((s) => s.id === 'S1');
  const res = runScenario(s1);

  for (let i = 0; i < 3; i++) {
    const item = res.tail6.items[i];
    const gen = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: item.tail });
    assert.equal(gen.candidates.length, 10);
    let sumHits = 0;
    let sumDeg = 0;
    let bestKey = -1;
    let bestCount = 0;
    const distMap = new Map();

    for (const c of gen.candidates) {
      const sc = Scoring.scoreCard(c.cardNumber, s1.preferences, s1.excluded);
      sumHits += sc.hits;
      sumDeg += sc.degreeSum;
      if (sc.key > bestKey) {
        bestKey = sc.key;
        bestCount = 1;
      } else if (sc.key === bestKey) {
        bestCount += 1;
      }
      distMap.set(sc.key, (distMap.get(sc.key) || 0) + 1);
    }

    assert.equal(item.sumHits, sumHits);
    assert.equal(item.sumDegree, sumDeg);
    assert.equal(item.bestCount, bestCount);
    const expectedDist = Array.from(distMap.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([k, count]) => Object.assign(Scoring.decodeKey(k), { count }));
    assert.deepEqual(item.distribution, expectedDist);
  }
});

test('self-contained factory reconstruction produces identical S4 results', () => {
  const s4 = rankingFixture.scenarios.find((s) => s.id === 'S4');
  const expected = runScenario(s4);

  const rebuiltScoring = new Function('return (' + Scoring.factory.toString() + ')')()();
  const rebuiltRanking = new Function('return (' + Ranking.factory.toString() + ')')()(
    rebuiltScoring
  );
  const job = rebuiltRanking.createJob({
    region: s4.region,
    preferences: s4.preferences,
    excluded: s4.excluded,
  });
  job.step(job.total);
  assert.deepEqual(job.results(20000), expected);
});
