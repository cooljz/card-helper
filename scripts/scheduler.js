(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BocScheduler = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function buildWorkerSource(scoringFactory, rankingFactory) {
    return (
      "'use strict';\n" +
      'var Scoring = (' + scoringFactory.toString() + ')();\n' +
      'var Ranking = (' + rankingFactory.toString() + ')(Scoring);\n' +
      'var currentJob = null;\n' +
      'var activeRunId = 0;\n' +
      'self.onmessage = function (e) {\n' +
      '  var msg = e && e.data ? e.data : {};\n' +
      '  if (msg.type === "start") {\n' +
      '    activeRunId += 1;\n' +
      '    var runId = activeRunId;\n' +
      '    var limit = msg.limit || 20;\n' +
      '    try {\n' +
      '      currentJob = Ranking.createJob(msg.input);\n' +
      '    } catch (err) {\n' +
      '      self.postMessage({ type: "error", message: err && err.message ? err.message : String(err) });\n' +
      '      return;\n' +
      '    }\n' +
      '    var lastProgress = Date.now();\n' +
      '    function tick() {\n' +
      '      if (runId !== activeRunId) return;\n' +
      '      try {\n' +
      '        var finished = currentJob.step(200);\n' +
      '        if (finished) {\n' +
      '          self.postMessage({ type: "done", results: currentJob.results(limit) });\n' +
      '          return;\n' +
      '        }\n' +
      '        var now = Date.now();\n' +
      '        if (now - lastProgress >= 500) {\n' +
      '          lastProgress = now;\n' +
      '          self.postMessage({\n' +
      '            type: "progress",\n' +
      '            done: currentJob.done,\n' +
      '            total: currentJob.total,\n' +
      '            results: currentJob.results(limit)\n' +
      '          });\n' +
      '        }\n' +
      '        setTimeout(tick, 0);\n' +
      '      } catch (err) {\n' +
      '        self.postMessage({ type: "error", message: err && err.message ? err.message : String(err) });\n' +
      '      }\n' +
      '    }\n' +
      '    setTimeout(tick, 0);\n' +
      '  } else if (msg.type === "page") {\n' +
      '    if (!currentJob) return;\n' +
      '    try {\n' +
      '      var lim = msg.limit || 20;\n' +
      '      self.postMessage({ type: "page", results: currentJob.results(lim), limit: lim });\n' +
      '    } catch (err) {\n' +
      '      self.postMessage({ type: "error", message: err && err.message ? err.message : String(err) });\n' +
      '    }\n' +
      '  }\n' +
      '};\n'
    );
  }

  function createWorkerRunner({ source, WorkerCtor, BlobCtor, URLApi }) {
    let worker = null;
    let blobUrl = null;
    let cancelled = false;

    function cleanupUrl() {
      if (blobUrl && URLApi && typeof URLApi.revokeObjectURL === 'function') {
        try {
          URLApi.revokeObjectURL(blobUrl);
        } catch (_e) {
          // ignore
        }
        blobUrl = null;
      }
    }

    function cancel() {
      cancelled = true;
      if (worker) {
        try {
          worker.terminate();
        } catch (_e) {
          // ignore
        }
        worker = null;
      }
      cleanupUrl();
    }

    function start({ input, limit }, callbacks) {
      cancelled = false;
      try {
        const blob = new BlobCtor([source], { type: 'application/javascript' });
        blobUrl = URLApi.createObjectURL(blob);
        worker = new WorkerCtor(blobUrl);
      } catch (err) {
        cleanupUrl();
        if (callbacks && callbacks.onError) {
          callbacks.onError(err && err.message ? err.message : String(err));
        }
        return;
      }

      worker.onmessage = function (e) {
        if (cancelled) return;
        const msg = e && e.data ? e.data : {};
        if (msg.type === 'progress' && callbacks && callbacks.onProgress) {
          callbacks.onProgress({ done: msg.done, total: msg.total, results: msg.results });
        } else if (msg.type === 'done' && callbacks && callbacks.onDone) {
          callbacks.onDone({ results: msg.results });
        } else if (msg.type === 'page' && callbacks && callbacks.onPage) {
          callbacks.onPage({ results: msg.results, limit: msg.limit });
        } else if (msg.type === 'error' && callbacks && callbacks.onError) {
          callbacks.onError(msg.message);
        }
      };

      worker.onerror = function (err) {
        if (cancelled) return;
        if (callbacks && callbacks.onError) {
          callbacks.onError(err && err.message ? err.message : 'Worker execution error');
        }
      };

      worker.postMessage({ type: 'start', input, limit });
    }

    function page(limit) {
      if (cancelled || !worker) return;
      worker.postMessage({ type: 'page', limit });
    }

    return { start, page, cancel };
  }

  function createLocalRunner({ Ranking, setTimeout, clearTimeout, now }) {
    let job = null;
    let timer = null;
    let cancelled = false;
    let currentLimit = 20;

    function cancel() {
      cancelled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function start({ input, limit }, callbacks) {
      cancelled = false;
      currentLimit = limit || 20;
      try {
        job = Ranking.createJob(input);
      } catch (err) {
        if (callbacks && callbacks.onError) {
          callbacks.onError(err && err.message ? err.message : String(err));
        }
        return;
      }

      let lastProgress = now();

      function tick() {
        timer = null;
        if (cancelled) return;
        try {
          const sliceStart = now();
          let finished = false;
          while (!cancelled) {
            finished = job.step(200);
            if (finished) break;
            if (now() - sliceStart >= 30) break;
          }
          if (cancelled) return;
          if (finished) {
            if (callbacks && callbacks.onDone) {
              callbacks.onDone({ results: job.results(currentLimit) });
            }
            return;
          }
          const t = now();
          if (t - lastProgress >= 500) {
            lastProgress = t;
            if (callbacks && callbacks.onProgress) {
              callbacks.onProgress({
                done: job.done,
                total: job.total,
                results: job.results(currentLimit),
              });
            }
          }
          timer = setTimeout(tick, 0);
        } catch (err) {
          if (callbacks && callbacks.onError) {
            callbacks.onError(err && err.message ? err.message : String(err));
          }
        }
      }

      timer = setTimeout(tick, 0);
    }

    function page(limit) {
      if (cancelled || !job) return;
      currentLimit = limit || 20;
      // Call synchronously or next tick? Either works; synchronous or microtask.
      // Let's use setTimeout(0) or synchronous? Wait: in scheduler, pageBusy is set before calling runner.page(n).
      // Calling synchronously inside page() would fire onPage before runner.page returns, which is still fine,
      // or via setTimeout(..., 0) to match async worker behavior. Let's use setTimeout(..., 0).
    }

    // Wrap page with callback reference stored in start:
    let activeCallbacks = null;
    function startWithCallbacks(opts, callbacks) {
      activeCallbacks = callbacks;
      start(opts, callbacks);
    }
    function pageWithCallbacks(limit) {
      if (cancelled || !job) return;
      const lim = limit || 20;
      currentLimit = lim;
      const runCallbacks = activeCallbacks;
      setTimeout(() => {
        if (cancelled || !job) return;
        try {
          const res = job.results(lim);
          if (runCallbacks && runCallbacks.onPage) {
            runCallbacks.onPage({ results: res, limit: lim });
          }
        } catch (err) {
          if (runCallbacks && runCallbacks.onError) {
            runCallbacks.onError(err && err.message ? err.message : String(err));
          }
        }
      }, 0);
    }

    return {
      start: startWithCallbacks,
      page: pageWithCallbacks,
      cancel,
    };
  }

  function emptyUpdates() {
    return { tail6: false, tail5best: false, tail5group: false };
  }

  function tailsDiffer(listA, listB) {
    const itemsA = listA && listA.items ? listA.items : [];
    const itemsB = listB && listB.items ? listB.items : [];
    if (itemsA.length !== itemsB.length) return true;
    for (let i = 0; i < itemsA.length; i++) {
      if (itemsA[i].tail !== itemsB[i].tail) return true;
    }
    return false;
  }

  function computeUpdateAvailable(displayed, latest) {
    if (!displayed || !latest) return emptyUpdates();
    return {
      tail6: tailsDiffer(displayed.tail6, latest.tail6),
      tail5best: tailsDiffer(displayed.tail5best, latest.tail5best),
      tail5group: tailsDiffer(displayed.tail5group, latest.tail5group),
    };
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
    let view = {
      phase: 'idle',
      progress: null,
      results: null,
      limit,
      updateAvailable: emptyUpdates(),
      finalReady: false,
      pageBusy: false,
      error: null,
    };

    let runSeq = 0;
    let activeRunner = null;
    let debounceTimer = null;
    let provisionalTimer = null;
    let lastInputKey = null;
    let currentInput = null;
    let latestResults = null;
    let provisionalReached = false;
    let usedFallback = false;
    let disposed = false;

    function emit() {
      if (!disposed && typeof onChange === 'function') {
        onChange(view);
      }
    }

    function clearTimersAndRunner() {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (provisionalTimer !== null) {
        clearTimeout(provisionalTimer);
        provisionalTimer = null;
      }
      if (activeRunner) {
        activeRunner.cancel();
        activeRunner = null;
      }
    }

    function launchRunner(isFallback) {
      if (disposed) return;
      const mySeq = ++runSeq;
      latestResults = null;
      provisionalReached = false;

      const runner = isFallback ? createFallbackRunner() : createRunner();
      activeRunner = runner;

      view = Object.assign({}, view, {
        phase: 'computing',
        progress: null,
        results: null,
        updateAvailable: emptyUpdates(),
        finalReady: false,
        pageBusy: false,
        error: null,
      });
      emit();

      provisionalTimer = setTimeout(() => {
        provisionalTimer = null;
        if (disposed || mySeq !== runSeq || view.phase !== 'computing') return;
        provisionalReached = true;
        if (latestResults !== null) {
          view = Object.assign({}, view, {
            phase: 'provisional',
            results: latestResults,
            updateAvailable: emptyUpdates(),
          });
          emit();
        }
      }, provisionalMs);

      runner.start(
        { input: currentInput, limit: view.limit },
        {
          onProgress({ done, total, results }) {
            if (disposed || mySeq !== runSeq) return;
            latestResults = results;
            if (view.phase === 'computing') {
              if (provisionalReached) {
                view = Object.assign({}, view, {
                  phase: 'provisional',
                  progress: { done, total },
                  results,
                  updateAvailable: emptyUpdates(),
                });
              } else {
                view = Object.assign({}, view, {
                  progress: { done, total },
                });
              }
              emit();
            } else if (view.phase === 'provisional') {
              view = Object.assign({}, view, {
                progress: { done, total },
                updateAvailable: computeUpdateAvailable(view.results, latestResults),
              });
              emit();
            }
          },
          onDone({ results }) {
            if (disposed || mySeq !== runSeq) return;
            if (provisionalTimer !== null) {
              clearTimeout(provisionalTimer);
              provisionalTimer = null;
            }
            latestResults = results;
            if (view.phase === 'computing') {
              view = Object.assign({}, view, {
                phase: 'final',
                progress: null,
                results,
                updateAvailable: emptyUpdates(),
                finalReady: false,
              });
              emit();
            } else if (view.phase === 'provisional') {
              view = Object.assign({}, view, {
                finalReady: true,
                updateAvailable: computeUpdateAvailable(view.results, latestResults),
              });
              emit();
            }
          },
          onPage({ results, limit: newLimit }) {
            if (disposed || mySeq !== runSeq) return;
            view = Object.assign({}, view, {
              results,
              limit: newLimit,
              pageBusy: false,
            });
            emit();
          },
          onError(message) {
            if (disposed || mySeq !== runSeq) return;
            clearTimersAndRunner();
            if (!usedFallback && typeof createFallbackRunner === 'function') {
              usedFallback = true;
              launchRunner(true);
              return;
            }
            lastInputKey = null;
            currentInput = null;
            view = Object.assign({}, view, {
              phase: 'idle',
              progress: null,
              results: null,
              updateAvailable: emptyUpdates(),
              finalReady: false,
              pageBusy: false,
              error: String(message || '计算出错'),
            });
            emit();
          },
        }
      );
    }

    function request(input) {
      if (disposed) return;
      if (input === null || input === undefined) {
        if (lastInputKey === null && view.phase === 'idle' && view.error === null && view.results === null) {
          return;
        }
        runSeq += 1;
        clearTimersAndRunner();
        lastInputKey = null;
        currentInput = null;
        latestResults = null;
        usedFallback = false;
        view = Object.assign({}, view, {
          phase: 'idle',
          progress: null,
          results: null,
          updateAvailable: emptyUpdates(),
          finalReady: false,
          pageBusy: false,
          error: null,
        });
        emit();
        return;
      }

      const key = JSON.stringify(input);
      if (key === lastInputKey) {
        return;
      }

      runSeq += 1;
      clearTimersAndRunner();
      lastInputKey = key;
      currentInput = input;
      latestResults = null;
      usedFallback = false;

      view = Object.assign({}, view, {
        phase: 'waiting',
        progress: null,
        results: null,
        updateAvailable: emptyUpdates(),
        finalReady: false,
        pageBusy: false,
        error: null,
      });
      emit();

      const waitSeq = runSeq;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (disposed || waitSeq !== runSeq || view.phase !== 'waiting') return;
        launchRunner(false);
      }, debounceMs);
    }

    function applyLatest() {
      if (disposed || view.phase !== 'provisional' || latestResults === null) return;
      if (view.finalReady) {
        view = Object.assign({}, view, {
          phase: 'final',
          progress: null,
          results: latestResults,
          updateAvailable: emptyUpdates(),
          finalReady: false,
        });
      } else {
        view = Object.assign({}, view, {
          results: latestResults,
          updateAvailable: emptyUpdates(),
        });
      }
      emit();
    }

    function setLimit(n) {
      if (disposed) return;
      if (view.phase === 'computing' || view.phase === 'provisional') return;
      if (view.phase === 'idle' || view.phase === 'waiting') {
        if (view.limit !== n) {
          view = Object.assign({}, view, { limit: n });
          emit();
        }
        return;
      }
      if (view.phase === 'final') {
        view = Object.assign({}, view, { limit: n, pageBusy: true });
        emit();
        if (activeRunner) {
          activeRunner.page(n);
        }
      }
    }

    function getView() {
      return view;
    }

    function dispose() {
      disposed = true;
      runSeq += 1;
      clearTimersAndRunner();
    }

    return {
      request,
      applyLatest,
      setLimit,
      getView,
      dispose,
    };
  }

  return {
    buildWorkerSource,
    createWorkerRunner,
    createLocalRunner,
    createScheduler,
  };
});
