'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const Scoring = require('../scripts/scoring.js');
const Ranking = require('../scripts/ranking.js');
const Scheduler = require('../scripts/scheduler.js');
const { scenarios } = require('../docs/tasks/fixtures/ranking.json');

const S4 = scenarios.find((s) => s.id === 'S4');
const input = {
  region: S4.region,
  preferences: S4.preferences,
  excluded: S4.excluded,
  rules: { forbidSequential: false, minSequentialRun: 4 },
};
const plain = (value) => JSON.parse(JSON.stringify(value));

function direct(limit) {
  const job = Ranking.createJob(input);
  job.step(job.total);
  return job.results(limit);
}

test('the generated worker source computes S4 and answers page requests', async () => {
  const messages = [];
  let notify = () => {};
  const self = {
    setTimeout,
    postMessage(message) {
      messages.push(message);
      notify();
    },
  };
  const context = vm.createContext({ self, setTimeout, Date });
  vm.runInContext(Scheduler.buildWorkerSource(Scoring.factory, Ranking.factory), context);
  const wait = (type) =>
    new Promise((resolve, reject) => {
      notify = () => {
        const last = messages[messages.length - 1];
        if (last.type === 'error') reject(new Error(last.message));
        if (last.type === type) resolve(last);
      };
    });

  const done = wait('done');
  self.onmessage({ data: { type: 'start', input, limit: 5 } });
  assert.deepEqual(plain((await done).results), plain(direct(5)));

  const page = wait('page');
  self.onmessage({ data: { type: 'page', limit: 8 } });
  const reply = await page;
  assert.equal(reply.limit, 8);
  assert.deepEqual(plain(reply.results), plain(direct(8)));
});

function localRunner() {
  return Scheduler.createLocalRunner({ Ranking, setTimeout, clearTimeout, now: Date.now });
}

test('the local runner computes S4 and pages', async () => {
  const runner = localRunner();
  let onPage;
  const results = await new Promise((resolve, reject) => {
    runner.start(
      { input, limit: 5 },
      {
        onProgress() {},
        onDone: ({ results }) => resolve(results),
        onPage: (page) => onPage(page),
        onError: reject,
      }
    );
  });
  assert.deepEqual(results, direct(5));
  const page = await new Promise((resolve) => {
    onPage = resolve;
    runner.page(7);
  });
  assert.deepEqual(page, { results: direct(7), limit: 7 });
});

test('a cancelled local runner stays silent', async () => {
  const runner = localRunner();
  let calls = 0;
  const count = () => (calls += 1);
  runner.start({ input, limit: 5 }, { onProgress: count, onDone: count, onPage: count, onError: count });
  runner.cancel();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(calls, 0);
});

test('worker runner reports construction failures and releases its URL', () => {
  const revoked = [];
  const URLApi = { createObjectURL: () => 'blob:x', revokeObjectURL: (url) => revoked.push(url) };
  const errors = [];
  const runner = Scheduler.createWorkerRunner({
    source: '',
    BlobCtor: class {},
    URLApi,
    WorkerCtor: class {
      constructor() {
        throw new Error('blocked');
      }
    },
  });
  runner.start({ input, limit: 1 }, { onError: (message) => errors.push(message) });
  runner.cancel();
  assert.deepEqual(errors, ['blocked']);
  assert.deepEqual(revoked, ['blob:x']);
});

// ---------------------------------------------------------------------------
// State machine with fake timers and runners
// ---------------------------------------------------------------------------

function fakeClock() {
  let time = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    setTimeout(fn, ms) {
      timers.set(nextId, { fn, at: time + ms });
      return nextId++;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        time = due[1].at;
        due[1].fn();
      }
      time = end;
    },
  };
}

function results(tails) {
  const list = () => ({ total: tails.length, items: tails.map((tail) => ({ tail })) });
  return { tail6: list(), tail5best: list(), tail5group: list() };
}

function harness({ fallback = false } = {}) {
  const clock = fakeClock();
  const runners = [];
  const fallbacks = [];
  const views = [];
  const make = (bucket) => () => {
    const runner = {
      cancelled: false,
      pages: [],
      start(args, callbacks) {
        runner.args = args;
        runner.on = callbacks;
      },
      page: (limit) => runner.pages.push(limit),
      cancel() {
        runner.cancelled = true;
      },
    };
    bucket.push(runner);
    return runner;
  };
  const scheduler = Scheduler.createScheduler({
    createRunner: make(runners),
    createFallbackRunner: fallback ? make(fallbacks) : undefined,
    onChange: (view) => views.push(view),
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  return { clock, runners, fallbacks, views, scheduler, view: () => scheduler.getView() };
}

const progress = (done, tails) => ({ done, total: 100, results: results(tails) });

test('debounce starts a single runner for rapid requests and ignores repeats', () => {
  const h = harness();
  for (let i = 1; i <= 5; i++) {
    h.scheduler.request({ n: i });
    assert.equal(h.view().phase, 'waiting');
    h.clock.advance(100);
  }
  h.clock.advance(300);
  assert.equal(h.runners.length, 1);
  assert.deepEqual(h.runners[0].args, { input: { n: 5 }, limit: 20 });
  assert.equal(h.view().phase, 'computing');
  h.scheduler.request({ n: 5 });
  h.clock.advance(1000);
  assert.equal(h.runners.length, 1);
  assert.equal(h.runners[0].cancelled, false);
});

test('a new or null request cancels the run and ignores stale callbacks', () => {
  const h = harness();
  h.scheduler.request({ n: 1 });
  h.clock.advance(300);
  const stale = h.runners[0];
  h.scheduler.request({ n: 2 });
  assert.equal(stale.cancelled, true);
  assert.equal(h.view().results, null);
  h.clock.advance(300);
  stale.on.onDone({ results: results(['old']) });
  assert.equal(h.view().phase, 'computing');
  h.scheduler.request(null);
  assert.equal(h.view().phase, 'idle');
  assert.equal(h.runners[1].cancelled, true);
  h.scheduler.request({ n: 2 });
  assert.equal(h.view().phase, 'waiting');
});

test('finishing within 3 seconds shows only the final ranking', () => {
  const h = harness();
  h.scheduler.request({});
  h.clock.advance(300);
  h.runners[0].on.onProgress(progress(10, ['a']));
  assert.equal(h.view().phase, 'computing');
  assert.equal(h.view().results, null);
  assert.deepEqual(h.view().progress, { done: 10, total: 100 });
  h.runners[0].on.onDone({ results: results(['b']) });
  assert.equal(h.view().phase, 'final');
  assert.equal(h.view().results.tail6.items[0].tail, 'b');
  h.clock.advance(5000);
  assert.equal(h.view().phase, 'final');
});

test('after 3 seconds a provisional list stays put until applied', () => {
  const h = harness();
  h.scheduler.request({});
  h.clock.advance(300);
  const run = h.runners[0];
  run.on.onProgress(progress(10, ['a']));
  h.clock.advance(2999);
  assert.equal(h.view().phase, 'computing');
  h.clock.advance(1);
  assert.equal(h.view().phase, 'provisional');
  const shown = h.view().results;

  run.on.onProgress(progress(20, ['a']));
  assert.deepEqual(h.view().updateAvailable, { tail6: false, tail5best: false, tail5group: false });
  run.on.onProgress(progress(30, ['b', 'a']));
  assert.equal(h.view().results, shown);
  assert.equal(h.view().updateAvailable.tail6, true);
  assert.deepEqual(h.view().progress, { done: 30, total: 100 });
  h.scheduler.setLimit(50);
  assert.equal(h.view().limit, 20);

  h.scheduler.applyLatest();
  assert.equal(h.view().phase, 'provisional');
  assert.equal(h.view().results.tail6.items.length, 2);
  assert.equal(h.view().updateAvailable.tail6, false);

  run.on.onDone({ results: results(['c', 'b']) });
  assert.equal(h.view().phase, 'provisional');
  assert.equal(h.view().finalReady, true);
  assert.equal(h.view().updateAvailable.tail5group, true);
  h.scheduler.applyLatest();
  assert.equal(h.view().phase, 'final');
  assert.equal(h.view().finalReady, false);
  assert.equal(h.view().results.tail6.items[0].tail, 'c');
});

test('without progress at 3 seconds the next progress becomes provisional', () => {
  const h = harness();
  h.scheduler.request({});
  h.clock.advance(300);
  h.scheduler.setLimit(50);
  assert.equal(h.view().limit, 20);
  h.clock.advance(3000);
  assert.equal(h.view().phase, 'computing');
  h.runners[0].on.onProgress(progress(5, ['a']));
  assert.equal(h.view().phase, 'provisional');
});

test('setLimit stores while idle or waiting and pages once final', () => {
  const h = harness();
  h.scheduler.setLimit(50);
  h.scheduler.request({});
  h.scheduler.setLimit(100);
  h.clock.advance(300);
  assert.equal(h.runners[0].args.limit, 100);
  h.runners[0].on.onDone({ results: results(['a']) });
  h.scheduler.setLimit(120);
  assert.equal(h.view().pageBusy, true);
  assert.deepEqual(h.runners[0].pages, [120]);
  h.runners[0].on.onPage({ results: results(['a', 'b']), limit: 120 });
  assert.equal(h.view().pageBusy, false);
  assert.equal(h.view().results.tail6.items.length, 2);
});

test('errors without a fallback end idle and allow a retry', () => {
  const h = harness();
  h.scheduler.request({ n: 1 });
  h.clock.advance(300);
  h.runners[0].on.onError('boom');
  assert.equal(h.view().phase, 'idle');
  assert.equal(h.view().error, 'boom');
  h.scheduler.request({ n: 1 });
  h.clock.advance(300);
  assert.equal(h.runners.length, 2);
  assert.equal(h.view().error, null);
});

test('the fallback is used once per request', () => {
  const h = harness({ fallback: true });
  h.scheduler.request({ n: 1 });
  h.clock.advance(300);
  h.runners[0].on.onError('no worker');
  assert.equal(h.runners[0].cancelled, true);
  assert.equal(h.fallbacks.length, 1);
  assert.deepEqual(h.fallbacks[0].args.input, { n: 1 });
  assert.equal(h.view().phase, 'computing');
  h.fallbacks[0].on.onError('still broken');
  assert.equal(h.fallbacks.length, 1);
  assert.equal(h.view().phase, 'idle');
  assert.equal(h.view().error, 'still broken');
  h.scheduler.request({ n: 2 });
  h.clock.advance(300);
  h.runners[1].on.onError('no worker');
  assert.equal(h.fallbacks.length, 2);
});

test('dispose cancels everything', () => {
  const h = harness();
  h.scheduler.request({});
  h.clock.advance(300);
  h.scheduler.dispose();
  assert.equal(h.runners[0].cancelled, true);
  assert.equal(h.view().phase, 'idle');
});
