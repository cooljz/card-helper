'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const Scoring = require('../scripts/scoring.js');
const Ranking = require('../scripts/ranking.js');
const Scheduler = require('../scripts/scheduler.js');
const rankingFixture = require('../docs/tasks/fixtures/ranking.json');

function createFakeTimers() {
  let currentTime = 0;
  let nextId = 1;
  const tasks = new Map();

  return {
    now: () => currentTime,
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

test('buildWorkerSource runs inside isolated vm context and matches Ranking for S4 and page', async () => {
  const s4 = rankingFixture.scenarios.find((s) => s.id === 'S4');
  const directJob = Ranking.createJob({
    region: s4.region,
    preferences: s4.preferences,
    excluded: s4.excluded,
  });
  directJob.step(directJob.total);
  const expected = JSON.parse(JSON.stringify(directJob.results(20)));
  const expectedPage = JSON.parse(JSON.stringify(directJob.results(40)));

  const source = Scheduler.buildWorkerSource(Scoring.factory, Ranking.factory);
  const messages = [];
  const sandbox = {
    self: {
      onmessage: null,
      postMessage: (msg) => messages.push(msg),
    },
    setTimeout,
    clearTimeout,
    Date,
    Int32Array,
    Uint8Array,
    Uint16Array,
    Float64Array,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    Set,
    Map,
    JSON,
    Error,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  sandbox.self.onmessage({
    data: {
      type: 'start',
      input: {
        region: s4.region,
        preferences: s4.preferences,
        excluded: s4.excluded,
        rules: { forbidSequential: false, minSequentialRun: 4 },
      },
      limit: 20,
    },
  });

  await new Promise((resolve) => {
    const check = () => {
      if (messages.some((m) => m.type === 'done' || m.type === 'error')) {
        resolve();
      } else {
        setTimeout(check, 10);
      }
    };
    setTimeout(check, 10);
  });

  const doneMsg = messages.find((m) => m.type === 'done');
  assert.ok(doneMsg, 'Worker should post done message');
  assert.deepEqual(JSON.parse(JSON.stringify(doneMsg.results)), expected);

  sandbox.self.onmessage({ data: { type: 'page', limit: 40 } });
  const pageMsg = messages.find((m) => m.type === 'page');
  assert.ok(pageMsg, 'Worker should post page message');
  assert.equal(pageMsg.limit, 40);
  assert.deepEqual(JSON.parse(JSON.stringify(pageMsg.results)), expectedPage);
});

test('createLocalRunner runs S4 accurately and stops callbacks after cancel', async () => {
  const s4 = rankingFixture.scenarios.find((s) => s.id === 'S4');
  const directJob = Ranking.createJob({
    region: s4.region,
    preferences: s4.preferences,
    excluded: s4.excluded,
  });
  directJob.step(directJob.total);
  const expected = directJob.results(20);

  const runner = Scheduler.createLocalRunner({
    Ranking,
    setTimeout,
    clearTimeout,
    now: () => Date.now(),
  });

  const res = await new Promise((resolve, reject) => {
    runner.start(
      {
        input: {
          region: s4.region,
          preferences: s4.preferences,
          excluded: s4.excluded,
          rules: { forbidSequential: false, minSequentialRun: 4 },
        },
        limit: 20,
      },
      {
        onDone: ({ results }) => resolve(results),
        onError: (err) => reject(new Error(err)),
      }
    );
  });
  assert.deepEqual(res, expected);

  // Cancel test
  const runner2 = Scheduler.createLocalRunner({
    Ranking,
    setTimeout,
    clearTimeout,
    now: () => Date.now(),
  });
  let calledAfterCancel = false;
  runner2.start(
    {
      input: {
        region: s4.region,
        preferences: s4.preferences,
        excluded: s4.excluded,
        rules: { forbidSequential: false, minSequentialRun: 4 },
      },
      limit: 20,
    },
    {
      onProgress: () => {
        calledAfterCancel = true;
      },
      onDone: () => {
        calledAfterCancel = true;
      },
      onError: () => {
        calledAfterCancel = true;
      },
    }
  );
  runner2.cancel();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(calledAfterCancel, false);
});

test('createScheduler covers debounce, provisional, updateAvailable, finalReady, paging, stale callbacks, and fallback', () => {
  const timers = createFakeTimers();
  const runners = [];
  const fallbackRunners = [];
  const views = [];

  function makeFakeRunner() {
    const r = {
      started: false,
      cancelled: false,
      callbacks: null,
      pagedLimits: [],
      start(opts, cb) {
        r.started = true;
        r.opts = opts;
        r.callbacks = cb;
      },
      page(lim) {
        r.pagedLimits.push(lim);
      },
      cancel() {
        r.cancelled = true;
      },
    };
    return r;
  }

  const scheduler = Scheduler.createScheduler({
    createRunner: () => {
      const r = makeFakeRunner();
      runners.push(r);
      return r;
    },
    createFallbackRunner: () => {
      const r = makeFakeRunner();
      fallbackRunners.push(r);
      return r;
    },
    onChange: (v) => views.push(v),
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    debounceMs: 300,
    provisionalMs: 3000,
    limit: 20,
  });

  // 1. Rapid 5 requests -> only 1 runner started
  for (let i = 1; i <= 5; i++) {
    scheduler.request({ region: '0' + i, preferences: {}, excluded: [], rules: {} });
  }
  assert.equal(scheduler.getView().phase, 'waiting');
  assert.equal(runners.length, 0);
  timers.advanceBy(300);
  assert.equal(runners.length, 1);
  assert.equal(scheduler.getView().phase, 'computing');

  // 2. Identical input does not restart
  scheduler.request({ region: '05', preferences: {}, excluded: [], rules: {} });
  assert.equal(runners.length, 1);
  assert.equal(scheduler.getView().phase, 'computing');

  // 3. Progress before 3s updates progress only
  const r1 = runners[0];
  const resA = {
    tail6: { total: 10, items: [{ tail: '111111' }] },
    tail5best: { total: 10, items: [{ tail: '11111' }] },
    tail5group: { total: 10, items: [{ tail: '11111' }] },
  };
  timers.advanceBy(1000);
  r1.callbacks.onProgress({ done: 20000, total: 100000, results: resA });
  assert.equal(scheduler.getView().phase, 'computing');
  assert.equal(scheduler.getView().results, null);
  assert.deepEqual(scheduler.getView().progress, { done: 20000, total: 100000 });

  // 4. 3s timer fires -> enters provisional with resA
  timers.advanceBy(2000);
  assert.equal(scheduler.getView().phase, 'provisional');
  assert.equal(scheduler.getView().results, resA);

  // 5. Progress in provisional updates progress & updateAvailable without changing results
  const resB = {
    tail6: { total: 10, items: [{ tail: '222222' }] },
    tail5best: { total: 10, items: [{ tail: '11111' }] },
    tail5group: { total: 10, items: [{ tail: '11111' }] },
  };
  r1.callbacks.onProgress({ done: 50000, total: 100000, results: resB });
  assert.equal(scheduler.getView().phase, 'provisional');
  assert.equal(scheduler.getView().results, resA);
  assert.deepEqual(scheduler.getView().updateAvailable, {
    tail6: true,
    tail5best: false,
    tail5group: false,
  });

  // 6. Done in provisional sets finalReady = true, stays provisional
  const resFinal = {
    tail6: { total: 10, items: [{ tail: '333333' }] },
    tail5best: { total: 10, items: [{ tail: '33333' }] },
    tail5group: { total: 10, items: [{ tail: '33333' }] },
  };
  r1.callbacks.onDone({ results: resFinal });
  assert.equal(scheduler.getView().phase, 'provisional');
  assert.equal(scheduler.getView().finalReady, true);

  // 7. setLimit ignored during provisional
  scheduler.setLimit(40);
  assert.equal(scheduler.getView().limit, 20);

  // 8. applyLatest moves to final
  scheduler.applyLatest();
  assert.equal(scheduler.getView().phase, 'final');
  assert.equal(scheduler.getView().results, resFinal);
  assert.equal(scheduler.getView().finalReady, false);

  // 9. setLimit in final triggers runner.page and pageBusy
  scheduler.setLimit(40);
  assert.equal(scheduler.getView().pageBusy, true);
  assert.deepEqual(r1.pagedLimits, [40]);
  r1.callbacks.onPage({ results: resFinal, limit: 40 });
  assert.equal(scheduler.getView().pageBusy, false);
  assert.equal(scheduler.getView().limit, 40);

  // 10. New request cancels r1; stale r1 callback ignored; fallback used once on error
  scheduler.request({ region: '06', preferences: {}, excluded: [], rules: {} });
  assert.equal(r1.cancelled, true);
  r1.callbacks.onPage({ results: resA, limit: 99 }); // stale
  assert.equal(scheduler.getView().limit, 40);

  timers.advanceBy(300);
  const r2 = runners[1];
  r2.callbacks.onError('worker failed');
  assert.equal(fallbackRunners.length, 1);
  assert.equal(scheduler.getView().phase, 'computing');

  // Fallback errors too -> goes to idle with error, clears lastInputKey so retry works
  fallbackRunners[0].callbacks.onError('fallback failed');
  assert.equal(scheduler.getView().phase, 'idle');
  assert.equal(scheduler.getView().error, 'fallback failed');

  scheduler.request({ region: '06', preferences: {}, excluded: [], rules: {} });
  assert.equal(scheduler.getView().phase, 'waiting');

  // 11. request(null) goes to idle
  scheduler.request(null);
  assert.equal(scheduler.getView().phase, 'idle');

  scheduler.dispose();
});
