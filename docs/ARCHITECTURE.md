# 架构说明

> 更新日期：2026-11-30 · 代码基线：`f2bab7d`

## 1. 总览

| 项目 | 选择 |
|---|---|
| 形态 | 静态 HTML / CSS / JavaScript，无构建步骤、无运行时依赖 |
| 运行 | 直接打开 `index.html`（`file://`），或任意静态服务器 |
| 数据 | 全部本地计算，不发网络请求；状态存 `localStorage['boc2233.state']` |
| 测试 | `node --test tests/*.test.js`（43 个用例全部通过） |

```text
.
├── index.html                 # 页面语义结构
├── styles/main.css            # 样式与响应式布局
├── scripts/
│   ├── card-rules.js          # Luhn、尾号规则、地区清单、候选生成（BocCardRules）
│   ├── preferences.js         # 偏好状态、冲突求解器与序列化（BocPreferences）
│   ├── scoring.js             # 单卡评分与标签，自包含工厂（BocScoring）
│   ├── ranking.js             # 全量枚举排名引擎，自包含工厂（BocRanking）
│   ├── scheduler.js           # Blob Worker 与本地分片调度（BocScheduler）
│   ├── generator.js           # 推算页过滤、排序、摘要、CSV 与防抖（BocGenerator）
│   └── app.js                 # DOM 控制器
└── tests/
    ├── card-rules.test.js
    ├── preferences.test.js
    ├── scoring.test.js
    ├── ranking.test.js
    ├── scheduler.test.js
    ├── generator.test.js
    └── bench-ranking.js
```

所有核心模块采用 UMD 包装，不访问 DOM，浏览器按 `defer` 顺序加载，Node.js 直接 `require`。

## 2. 核心模块职责

- **`card-rules.js`（`BocCardRules`）**：`DEFAULT_RULES`（`forbidSequential: false, minSequentialRun: 4`）、35 项 `REGION_PRESETS`（与 `docs/REGION-CODES.md` 一致）、`computeLuhnCheckDigit`、`isValidLuhn`、`checkSegmentRules`（固定检查 3 连）、`evaluateCard`（只检自选尾号）、`generateCandidates`。
- **`preferences.js`（`BocPreferences`）**：不可变 `reduce(state, action)` 管理地区位、偏好、排除数字、沿用卡头和 5 位排序；基于并查集与回溯的 8 位约束求解器提供 `isCompatible`、`isSatisfiable`、`findConflicts`；`serialize`/`deserialize`（`v: 1` 严格校验，不兼容则重置为默认）。
- **`scoring.js`（`BocScoring`）**：`compileScorer` 预编译位掩码与模板偏移实现零分配 `scoreDigits(d)`；`scoreCard` 输出得分、零分标记、排除数字与偏好标签；提供 `factory` 供 Worker 序列化。
- **`ranking.js`（`BocRanking`）**：单重遍历 100,000 个 5 位尾号，按 Luhn 反查出 100 个 8 位后段并同步聚合 5 位与对应 10 个 6 位尾号到 TypedArray；`step(count)` 支持分片，`results(limit)` 按最高单卡键分桶排序并输出精确并列名次与分布。
- **`scheduler.js`（`BocScheduler`）**：`buildWorkerSource(scoringFactory, rankingFactory)` 拼接 Blob URL Worker 源码以兼容 `file://`；`createWorkerRunner` 与 `createLocalRunner` 实现分片执行、500ms 进度节流与取消；`createScheduler` 管理 300ms 防抖、3000ms 临时排名锁表、`updateAvailable` 检测、`finalReady` 提示、翻页与 Worker 出错回退。
- **`generator.js`（`BocGenerator`）**：`prepareRows` 结合 `BocScoring` 完成隐藏过滤与稳定排序（含排除数字置底）；`summarizePreferences` 生成只读摘要；`buildCsv` 导出含系统派发位与得分列的 CSV；`createTailController` 实现 500ms 输入防抖。

## 3. 性能实测（Node v18.20.4，`tests/bench-ranking.js`）

| 场景 | 全量计算 | `results(20)` | 参与尾号（6位 / 5位） |
|---|---|---|---|
| S1（偏好 6/8 + 四连 + ABAB） | 725 ms | 100 ms | 963,090 / 97,200 |
| S2（0/1 极客复合） | 810 ms | 79 ms | 963,090 / 97,200 |
| S7（顺子 + 对称回文） | 987 ms | 70 ms | 963,090 / 97,200 |
| S8（只选单项重复） | 652 ms | 83 ms | 963,090 / 97,200 |
| 重负载（9 数字 + 全模式） | 1899 ms | 61 ms | 963,090 / 97,200 |
