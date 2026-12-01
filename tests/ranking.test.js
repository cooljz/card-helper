'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Ranking = require('../scripts/ranking.js');
const Scoring = require('../scripts/scoring.js');
const Rules = require('../scripts/card-rules.js');
const { scenarios } = require('../docs/tasks/fixtures/ranking.json');

const DEFAULT_RULES = { forbidSequential: false, minSequentialRun: 4 };
const cache = new Map();

function input(scenario) {
  return {
    region: scenario.region,
    preferences: scenario.preferences,
    excluded: scenario.excluded,
    rules: DEFAULT_RULES,
  };
}

// Full computation per scenario, shared between tests.
function compute(id) {
  if (!cache.has(id)) {
    const job = Ranking.createJob(input(scenarios.find((s) => s.id === id)));
    assert.equal(job.step(job.total), true);
    cache.set(id, job.results(20000));
  }
  return cache.get(id);
}

function assertItem(actual, expected, scenario, label) {
  assert.ok(actual, `${label}: missing`);
  for (const [field, value] of Object.entries(expected)) {
    if (field === 'bestTags') {
      const tags = Scoring.scoreCard(actual.bestCard, scenario.preferences, scenario.excluded).tags;
      assert.equal(tags.join(' · '), value, `${label} bestTags`);
    } else {
      assert.deepEqual(actual[field], value, `${label} ${field}`);
    }
  }
}

for (const scenario of scenarios) {
  test(`ranking.json ${scenario.id} ${scenario.name}`, () => {
    const results = compute(scenario.id);
    assert.equal(results.degreeCount, scenario.degreeCount);
    assert.equal(results.tail6.total, scenario.total6);
    assert.equal(results.tail5best.total, scenario.total5);
    assert.equal(results.tail5group.total, scenario.total5);
    assert.equal(results.templateMatched, 'templateMatched' in scenario ? scenario.templateMatched : null);
    for (const list of ['tail6', 'tail5best', 'tail5group']) {
      const expected = scenario[list];
      const items = results[list].items;
      (expected.top || []).forEach((item, i) => assertItem(items[i], item, scenario, `${list} top ${i}`));
      for (const named of expected.named || []) {
        const found = items.find((item) => item.tail === named.tail);
        if (named.listed === false) assert.equal(found, undefined, `${list} ${named.tail}`);
        else assertItem(found, named, scenario, `${list} ${named.tail}`);
      }
    }
  });
}

test('S1 counts of tails whose best card reaches 2 hits', () => {
  const job = Ranking.createJob(input(scenarios[0]));
  job.step(job.total);
  const all = job.results(Infinity);
  const count = (list) => all[list].items.filter((item) => item.best.hits >= 2).length;
  assert.equal(count('tail6'), 245);
  assert.equal(count('tail5best'), 333);
});

test('bank straight rules reduce the number of ranked tails', () => {
  for (const [run, total6, total5] of [
    [4, 959158, 96932],
    [3, 904728, 92728],
  ]) {
    const job = Ranking.createJob({
      region: '01',
      preferences: { digits: ['6'] },
      excluded: [],
      rules: { forbidSequential: true, minSequentialRun: run },
    });
    job.step(job.total);
    const results = job.results(1);
    assert.equal(results.tail6.total, total6);
    assert.equal(results.tail5best.total, total5);
  }
});

test('stepping in pieces matches a single pass', () => {
  const job = Ranking.createJob(input(scenarios.find((s) => s.id === 'S4')));
  while (!job.step(777)) job.results(5);
  assert.equal(job.done, job.total);
  assert.deepEqual(job.results(20000), compute('S4'));
});

test('provisional results only cover processed tails and keep tie ranks', () => {
  const job = Ranking.createJob(input(scenarios[0]));
  assert.equal(job.step(5000), false);
  const results = job.results(20);
  for (const list of ['tail6', 'tail5best', 'tail5group']) {
    const { items, total } = results[list];
    assert.ok(items.length <= 20 && total > 0);
    assert.equal(items[0].rank, 1);
    items.forEach((item, i) => {
      assert.ok(Number(item.tail.slice(-5)) < 5000, item.tail);
      assert.ok(item.tied >= 1);
      if (i === 0) return;
      const previous = items[i - 1];
      if (item.rank === previous.rank) {
        assert.equal(item.tied, previous.tied);
        assert.ok(item.tail > previous.tail);
      } else {
        assert.equal(item.rank, previous.rank + previous.tied);
      }
    });
  }
});

test('aggregates agree with a card-by-card recount of the S1 leaders', () => {
  const scenario = scenarios[0];
  const results = compute('S1');
  const leaders = ['tail6', 'tail5best', 'tail5group'].flatMap((list) => results[list].items.slice(0, 3));
  for (const item of leaders) {
    const mode = item.tail.length === 6 ? 'tail6' : 'tail5_last';
    const cards = Rules.generateCandidates({ mode, region: '01', tail: item.tail }).candidates;
    const scores = cards.map((c) => Scoring.scoreCard(c.cardNumber, scenario.preferences, []));
    const best = Math.max(...scores.map((s) => s.key));
    assert.equal(cards.length, item.cardCount);
    assert.equal(item.bestCount, scores.filter((s) => s.key === best).length);
    assert.equal(item.sumHits, scores.reduce((sum, s) => sum + s.hits, 0));
    assert.equal(item.sumDegree, scores.reduce((sum, s) => sum + s.degreeSum, 0));
    assert.equal(item.bestCard, cards[scores.findIndex((s) => s.key === best)].cardNumber);
    if (item.distribution) {
      const counts = new Map();
      scores
        .map((s) => s.key)
        .sort((a, b) => b - a)
        .forEach((key) => counts.set(key, (counts.get(key) || 0) + 1));
      assert.deepEqual(
        item.distribution,
        [...counts].map(([key, count]) => Object.assign(Scoring.decodeKey(key), { count }))
      );
    }
  }
});

test('tail filter matches checkSegmentRules', () => {
  const rules = { forbidSequential: true, minSequentialRun: 3 };
  const job = Ranking.createJob({ region: '01', preferences: { digits: ['1'] }, excluded: [], rules });
  job.step(3000);
  const all = job.results(Infinity);
  const listed5 = new Set(all.tail5best.items.map((item) => item.tail));
  const listed6 = new Set(all.tail6.items.map((item) => item.tail));
  for (let s = 0; s < 3000; s++) {
    const tail = String(s).padStart(5, '0');
    assert.equal(listed5.has(tail), Rules.checkSegmentRules(tail, rules).passed, tail);
    for (let d = 0; d <= 9; d++) {
      assert.equal(listed6.has(d + tail), Rules.checkSegmentRules(d + tail, rules).passed, d + tail);
    }
  }
});

test('createJob rejects an incomplete region', () => {
  assert.throws(() => Ranking.createJob({ region: '1', preferences: {} }));
});

test('both factories are self-contained', () => {
  const rebuild = (factory) => new Function('return (' + factory.toString() + ')')();
  const scoring = rebuild(Scoring.factory)();
  const ranking = rebuild(Ranking.factory)(scoring);
  const job = ranking.createJob(input(scenarios.find((s) => s.id === 'S4')));
  job.step(job.total);
  assert.deepEqual(job.results(20), (() => {
    const original = Ranking.createJob(input(scenarios.find((s) => s.id === 'S4')));
    original.step(original.total);
    return original.results(20);
  })());
});
