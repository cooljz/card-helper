// Runs rankings off the main thread and handles debounce, cancellation, provisional
// results and paging (SPEC 8). Browser objects are injected so this runs in Node too.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BocScheduler = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LISTS = ['tail6', 'tail5best', 'tail5group'];

  // Steps a job to completion in slices. Shared by both runners; it is also copied
  // into the worker with toString(), so it must not use anything outside itself.
  function driveJob(job, limit, sliceMs, now, schedule, listener) {
    const STEP = 200;
    const PROGRESS_MS = 500;
    let lastProgress = now();

    function slice() {
      if (listener.stopped()) return;
      let finished = false;
      let results = null;
      try {
        const started = now();
        do {
          finished = job.step(STEP);
        } while (!finished && now() - started < sliceMs);
        if (finished || now() - lastProgress >= PROGRESS_MS) {
          results = job.results(limit);
        }
      } catch (error) {
        listener.error(String((error && error.message) || error));
        return;
      }
      if (finished) {
        listener.done(results);
        return;
      }
      if (results) {
        lastProgress = now();
        listener.progress(job.done, job.total, results);
      }
      schedule(slice);
    }

    schedule(slice);
  }

  // Entry point inside the worker. Self-contained apart from its arguments.
  function workerMain(scope, Ranking, drive) {
    let job = null;
    let schedule = (fn) => scope.setTimeout(fn, 0);
    if (typeof scope.MessageChannel === 'function') {
      // Unlike nested timeouts, messages are not clamped to several milliseconds.
      const channel = new scope.MessageChannel();
      let pending = null;
      channel.port1.onmessage = () => pending();
      schedule = (fn) => {
        pending = fn;
        channel.port2.postMessage(null);
      };
    }
    const fail = (message) => scope.postMessage({ type: 'error', message });

    scope.onmessage = (event) => {
      const message = event.data;
      try {
        if (message.type === 'start') {
          job = Ranking.createJob(message.input);
          drive(job, message.limit, 0, () => Date.now(), schedule, {
            stopped: () => false,
            progress: (done, total, results) =>
              scope.postMessage({ type: 'progress', done, total, results }),
            done: (results) => scope.postMessage({ type: 'done', results }),
            error: fail,
          });
        } else if (message.type === 'page') {
          scope.postMessage({ type: 'page', results: job.results(message.limit), limit: message.limit });
        }
      } catch (error) {
        fail(String((error && error.message) || error));
      }
    };
  }

  function buildWorkerSource(scoringFactory, rankingFactory) {
    return [
      "'use strict';",
      `const Scoring = (${scoringFactory.toString()})();`,
      `const Ranking = (${rankingFactory.toString()})(Scoring);`,
      `(${workerMain.toString()})(self, Ranking, ${driveJob.toString()});`,
    ].join('\n');
  }

  function createWorkerRunner({ source, WorkerCtor, BlobCtor, URLApi }) {
    let worker = null;
    let url = null;
    let cancelled = false;

    function cancel() {
      cancelled = true;
      if (worker) worker.terminate();
      if (url) URLApi.revokeObjectURL(url);
      worker = null;
      url = null;
    }

    return {
      start({ input, limit }, callbacks) {
        try {
          url = URLApi.createObjectURL(new BlobCtor([source], { type: 'text/javascript' }));
          worker = new WorkerCtor(url);
          worker.onmessage = (event) => {
            if (cancelled) return;
            const message = event.data;
            if (message.type === 'progress') {
              callbacks.onProgress({ done: message.done, total: message.total, results: message.results });
            } else if (message.type === 'done') {
              callbacks.onDone({ results: message.results });
            } else if (message.type === 'page') {
              callbacks.onPage({ results: message.results, limit: message.limit });
            } else if (message.type === 'error') {
              callbacks.onError(message.message);
            }
          };
          worker.onerror = (event) => {
            if (event && event.preventDefault) event.preventDefault();
            if (!cancelled) callbacks.onError((event && event.message) || '后台线程出错');
          };
          worker.postMessage({ type: 'start', input, limit });
        } catch (error) {
          callbacks.onError(String((error && error.message) || error));
        }
      },
      page(limit) {
        if (worker) worker.postMessage({ type: 'page', limit });
      },
      cancel,
    };
  }

  function createLocalRunner({ Ranking, setTimeout, clearTimeout, now }) {
    const SLICE_MS = 30;
    let job = null;
    let callbacks = null;
    let timer = null;
    let cancelled = false;

    const schedule = (fn) => {
      timer = setTimeout(fn, 0);
    };

    return {
      start({ input, limit }, handlers) {
        callbacks = handlers;
        schedule(() => {
          if (cancelled) return;
          try {
            job = Ranking.createJob(input);
          } catch (error) {
            callbacks.onError(String((error && error.message) || error));
            return;
          }
          driveJob(job, limit, SLICE_MS, now, schedule, {
            stopped: () => cancelled,
            progress: (done, total, results) => callbacks.onProgress({ done, total, results }),
            done: (results) => callbacks.onDone({ results }),
            error: (message) => callbacks.onError(message),
          });
        });
      },
      page(limit) {
        schedule(() => {
          if (cancelled || !job) return;
          let results;
          try {
            results = job.results(limit);
          } catch (error) {
            callbacks.onError(String((error && error.message) || error));
            return;
          }
          callbacks.onPage({ results, limit });
        });
      },
      cancel() {
        cancelled = true;
        job = null;
        if (timer !== null) clearTimeout(timer);
      },
    };
  }

  // True when the visible tail order of a list differs between two result sets.
  function orderChanged(shown, latest, list) {
    const a = shown[list].items;
    const b = latest[list].items;
    return a.length !== b.length || a.some((item, i) => item.tail !== b[i].tail);
  }

  function createScheduler({
    createRunner,
    createFallbackRunner,
    onChange,
    setTimeout,
    clearTimeout,
    debounceMs = 300,
    provisionalMs = 3000,
    limit = 20,
  }) {
    const noUpdates = () => ({ tail6: false, tail5best: false, tail5group: false });
    const view = {
      phase: 'idle',
      progress: null,
      results: null,
      limit,
      updateAvailable: noUpdates(),
      finalReady: false,
      pageBusy: false,
      error: null,
    };
    let inputKey = null;
    let runner = null;
    let latest = null;
    let debounceTimer = null;
    let provisionalTimer = null;
    let overdue = false;
    let fallbackUsed = false;
    let generation = 0; // callbacks from replaced runners are ignored

    const getView = () =>
      Object.assign({}, view, { updateAvailable: Object.assign({}, view.updateAvailable) });
    const emit = () => onChange(getView());

    function stop() {
      generation += 1;
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      if (provisionalTimer !== null) clearTimeout(provisionalTimer);
      debounceTimer = null;
      provisionalTimer = null;
      if (runner) runner.cancel();
      runner = null;
      latest = null;
    }

    function reset(phase) {
      Object.assign(view, {
        phase,
        progress: null,
        results: null,
        updateAvailable: noUpdates(),
        finalReady: false,
        pageBusy: false,
        error: null,
      });
    }

    function showProvisional() {
      view.phase = 'provisional';
      view.results = latest;
      view.updateAvailable = noUpdates();
    }

    function markUpdates() {
      LISTS.forEach((list) => {
        view.updateAvailable[list] = orderChanged(view.results, latest, list);
      });
    }

    function fail(message, input) {
      stop();
      if (createFallbackRunner && !fallbackUsed) {
        fallbackUsed = true;
        start(createFallbackRunner, input);
        return;
      }
      inputKey = null; // let the same request be retried
      reset('idle');
      view.error = message;
      emit();
    }

    function start(factory, input) {
      generation += 1;
      const token = generation;
      const current = () => token === generation;
      const failed = (error) => fail(String((error && error.message) || error), input);
      overdue = false;
      latest = null;
      reset('computing');
      try {
        runner = factory();
      } catch (error) {
        failed(error);
        return;
      }
      provisionalTimer = setTimeout(() => {
        provisionalTimer = null;
        if (!current()) return;
        overdue = true;
        if (view.phase === 'computing' && latest) {
          showProvisional();
          emit();
        }
      }, provisionalMs);
      emit();
      if (!current()) return;
      runner.start(
        { input, limit: view.limit },
        {
          onProgress({ done, total, results }) {
            if (!current()) return;
            latest = results;
            view.progress = { done, total };
            if (view.phase === 'provisional') markUpdates();
            else if (view.phase === 'computing' && overdue) showProvisional();
            emit();
          },
          onDone({ results }) {
            if (!current()) return;
            if (provisionalTimer !== null) clearTimeout(provisionalTimer);
            provisionalTimer = null;
            latest = results;
            if (view.phase === 'provisional') {
              view.finalReady = true;
              if (view.progress) view.progress = { done: view.progress.total, total: view.progress.total };
              markUpdates();
            } else {
              view.phase = 'final';
              view.results = results;
              view.progress = null;
            }
            emit();
          },
          onPage({ results, limit: pageLimit }) {
            if (!current() || view.phase !== 'final' || pageLimit !== view.limit) return;
            latest = results;
            view.results = results;
            view.pageBusy = false;
            emit();
          },
          onError(message) {
            if (current()) failed(message);
          },
        }
      );
    }

    function request(input) {
      if (input === null) {
        stop();
        inputKey = null;
        reset('idle');
        emit();
        return;
      }
      const key = JSON.stringify(input);
      if (key === inputKey) return;
      stop();
      inputKey = key;
      fallbackUsed = false;
      reset('waiting');
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        start(createRunner, JSON.parse(key));
      }, debounceMs);
      emit();
    }

    function applyLatest() {
      if (view.phase !== 'provisional') return;
      view.results = latest;
      view.updateAvailable = noUpdates();
      if (view.finalReady) {
        view.phase = 'final';
        view.finalReady = false;
        view.progress = null;
      }
      emit();
    }

    function setLimit(n) {
      if (view.phase === 'final') {
        if (n === view.limit) return;
        view.limit = n;
        view.pageBusy = true;
        emit();
        runner.page(n);
      } else if (view.phase === 'idle' || view.phase === 'waiting') {
        view.limit = n;
        emit();
      }
    }

    function dispose() {
      stop();
      inputKey = null;
      reset('idle');
    }

    return { request, applyLatest, setLimit, getView, dispose };
  }

  return { buildWorkerSource, createWorkerRunner, createLocalRunner, createScheduler };
});
