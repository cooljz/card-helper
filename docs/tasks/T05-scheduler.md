# T05 · 后台线程与调度 `scheduler.js`

## 目标

让全量计算不阻塞界面，并实现防抖、取消、临时排名和翻页的状态机。本任务不改顾问页界面。

## 前置

T04。

## 参考

SPEC 8；ARCHITECTURE 10.4、10.5。

## 改动范围

新增 `scripts/scheduler.js`、`tests/scheduler.test.js`；`index.html` 增加脚本标签。

## 背景

页面要支持直接打开 `index.html`。Chromium 在 `file://` 下用 `new Worker('x.js')` 会抛 `SecurityError`，**Blob URL** 创建的 Worker 可以运行。所以后台线程的源码由两个模块工厂的 `toString()` 拼出来；Worker 不可用时在主线程分片计算。

## 接口

UMD，浏览器全局名 `BocScheduler`。模块本身不直接引用 `window`、`Worker`、`Blob`、`URL`、定时器，全部从参数传入，便于在 Node 测试（Worker 源码内部除外）。浏览器里传定时器要包一层，如 `setTimeout: (fn, ms) => window.setTimeout(fn, ms)`，直接传 `window.setTimeout` 再作为对象方法调用会抛 `Illegal invocation`。

```js
BocScheduler.buildWorkerSource(scoringFactory, rankingFactory)   // → string
BocScheduler.createWorkerRunner({ source, WorkerCtor, BlobCtor, URLApi })
BocScheduler.createLocalRunner({ Ranking, setTimeout, clearTimeout, now })
BocScheduler.createScheduler({
  createRunner,            // () => runner
  createFallbackRunner,    // () => runner，可省略
  onChange,                // (view) => void
  setTimeout, clearTimeout,
  debounceMs: 300, provisionalMs: 3000, limit: 20,
})
```

### 输入

```js
input = { region, preferences, excluded, rules: { forbidSequential, minSequentialRun } }
```

不带 `sort5`：每次结果同时含 5 位的两种排序，切换排序只是换一个列表显示。

### runner

```js
runner.start({ input, limit }, { onProgress, onDone, onPage, onError })
//   onProgress({ done, total, results })   results 为 T04 的 results(limit)
//   onDone({ results })
//   onPage({ results, limit })
//   onError(message)
runner.page(limit)     // 完成后请求更大的 limit
runner.cancel()        // 之后不再回调
```

行为（两种 runner 一致）：

- 分片执行：反复 `job.step(200)`；Worker 内每片后让出一次事件循环；本地 runner 每片累计约 30 毫秒后用 `setTimeout(…, 0)` 让出。
- `onProgress` 间隔不小于 500 毫秒；`createJob` 抛错或计算异常时 `onError`。
- 完成后保留 job，以便响应 `page`。
- Worker runner 的 `cancel` 直接 `terminate()` 并释放 Blob URL。构造 Worker 抛错时在 `start` 里调用 `onError`。`worker.onerror` 也走 `onError`。

### Worker 消息

```text
主 → 后台  { type: 'start', input, limit }
           { type: 'page', limit }
后台 → 主  { type: 'progress', done, total, results }
           { type: 'done', results }
           { type: 'page', results, limit }
           { type: 'error', message }
```

每个任务用一个新 Worker，所以消息不需要任务编号。

### 调度器

方法：`request(input | null)`、`applyLatest()`、`setLimit(n)`、`getView()`、`dispose()`。

```js
view = {
  phase: 'idle' | 'waiting' | 'computing' | 'provisional' | 'final',
  progress: null | { done, total },
  results: null | results,          // 当前应显示的结果
  limit: 20,
  updateAvailable: { tail6: false, tail5best: false, tail5group: false },
  finalReady: false,
  pageBusy: false,
  error: null,
}
```

- `request` 用 `JSON.stringify(input)` 比较；与当前输入相同时什么都不做（计算继续、结果保留）。
- 状态每次变化都调用 `onChange(view)`。

| 事件 | 当前阶段 | 处理 |
|---|---|---|
| `request(新输入)` | 任意 | 取消 runner 和定时器，清空结果，进 `waiting`，开始防抖计时 |
| `request(null)` | 任意 | 取消，进 `idle`，清空结果 |
| 防抖到时 | `waiting` | 新建 runner 并启动，进 `computing`，开始 3 秒计时 |
| 进度 | `computing`，未满 3 秒 | 记为最新结果，更新 `progress` |
| 3 秒到时 | `computing` | 有最新结果则显示它并进 `provisional`；没有则等下一次进度 |
| 进度 | `computing`，已满 3 秒 | 显示该结果，进 `provisional` |
| 进度 | `provisional` | 更新 `progress` 和最新结果，**不换显示内容**；重算 `updateAvailable` |
| 完成 | `computing` | 显示最终结果，进 `final` |
| 完成 | `provisional` | 记为最新结果，`finalReady=true`，仍是 `provisional` |
| `applyLatest()` | `provisional` | 显示最新结果，清 `updateAvailable`；若 `finalReady` 则进 `final` 并清 `finalReady` |
| `setLimit(n)` | `final` | `limit=n`，`pageBusy=true`，`runner.page(n)`；收到 `onPage` 后替换结果 |
| `setLimit(n)` | `idle`、`waiting` | 只保存 `limit` |
| `setLimit(n)` | `computing`、`provisional` | 忽略 |
| runner 出错 | 任意 | 若有 fallback 且尚未用过：用 fallback 按同一输入重新开始（回到 `computing`）；否则进 `idle` 并设置 `error` |

`updateAvailable[列表]`：最新结果与当前显示结果的该列表**尾号序列**（含长度）不同。

3 秒从 runner 启动时起算。过期 runner 的回调必须被忽略。出错后进入 `idle` 时清掉已记录的输入，使同样的 `request` 可以重试。

## 页面接线

`index.html` 按此顺序引入（都带 `defer`）：`card-rules.js`、`preferences.js`、`scoring.js`、`ranking.js`、`scheduler.js`、`app.js`。

## 测试

1. 用 `node:vm` 在只含 `self`、`setTimeout`、`Date`、基本内建对象的上下文里执行 `buildWorkerSource(...)` 的结果，发送 S4（见 `ranking.json`）的 `start`，收到的 `done` 与直接调用 `BocRanking` 的结果深度相等（比较前做一次 JSON 往返：`vm` 里对象的原型不同，直接 `deepStrictEqual` 会失败）；再发 `page` 能收到对应消息。
2. 本地 runner 跑 S4，结果相同；`cancel` 后不再回调。
3. 调度器用假 runner 和假定时器覆盖上表每一行，另测：快速连续 5 次 `request` 只启动 1 个 runner；相同输入不重启；过期回调被忽略；fallback 只用一次。

## 验收

```bash
node --test tests/*.test.js
```

浏览器（临时脚本，`file://` 打开页面后在页面内执行）：

- 控制台无错误。
- 用 `createWorkerRunner`（传入 `window.Worker`、`Blob`、`URL`）跑 S1，能收到进度和完成回调，且期间页面的 `setInterval` 仍按时触发。

## 不做

顾问页界面。

## 完成清单

- [x] 模块与导出
- [x] 测试 1–3 通过
- [x] 浏览器验收
- [x] 状态表已更新

## 实现记录

- 两种 runner 共用 `driveJob`（它和 Worker 入口 `workerMain` 一起用 `toString()` 拼进后台线程源码）。Worker 内每片后让出事件循环：有 `MessageChannel` 时用消息（避免嵌套 `setTimeout` 的最小间隔拖慢约 500 个分片），否则 `setTimeout`。
- “fallback 只用一次”按**每个请求**计：新请求重新先试 Worker，否则在 Worker 不可用的浏览器里第二次请求会直接报错。
- `setLimit` 传入与当前相同的数量时忽略。
- 验证：`node --test tests/*.test.js` 68 项通过。Playwright（Chromium，`file://`）用 `createWorkerRunner` 跑 S1：约 0.55 秒收到进度和完成回调，期间 50 ms 的 `setInterval` 最大间隔 54 ms，控制台无错误。DevTools 的 CPU 限速对该后台线程不生效。
