# 架构说明

> 修订日期：2026-12-01 · 代码基线：`c886cbc`

- 第 1–6、8–11 节描述仓库中实际运行的代码。
- 第 7 节是修订前版本的原设计方案，仅作历史参考。
- 产品行为以 [SPEC.md](SPEC.md) 为准。

---

## 1. 总览

| 项目 | 选择 |
|---|---|
| 形态 | 静态 HTML / CSS / JavaScript，无构建步骤、无运行时依赖 |
| 运行 | 直接打开 `index.html`，或任意静态服务器 |
| 数据 | 全部本地计算，不发网络请求；`localStorage` 只保存偏好类状态 |
| 测试 | Node 内置测试器 `node --test tests/*.test.js` |

```text
.
├── index.html                 # 页面语义结构
├── styles/main.css            # 样式与响应式布局
├── scripts/
│   ├── card-rules.js          # Luhn、中行规则、推算、地区位清单
│   ├── preferences.js         # 偏好状态、预设、冲突检测、保存格式
│   ├── scoring.js             # 单卡评分与标签
│   ├── ranking.js             # 全部合法尾号排名
│   ├── scheduler.js           # 后台线程与调度
│   ├── generator.js           # 推算页纯逻辑
│   └── app.js                 # DOM 控制器
├── tests/                     # 单元测试与 bench-ranking.js
├── docs/
├── AGENTS.md
└── README.md
```

分层原则：只有 `app.js` 访问 DOM。其余模块是 UMD 写法的纯逻辑，浏览器挂到 `globalThis.Boc*`，Node 里直接 `require`；定时器、`Worker`、`Blob`、`URL` 等由参数注入。脚本按上面的依赖顺序以 `defer` 加载：`card-rules` → `preferences` → `scoring` → `ranking` → `scheduler` → `generator` → `app`。

---

## 2. 规则与推算 `card-rules.js`

| 常量 | 值 |
|---|---|
| `BIN_PREFIX` / `CARD_LENGTH` | `'223300'` / `16` |
| `DEFAULT_RULES` | `forbidSequential: false`、`minSequentialRun: 4` |
| `MIN_IDENTICAL_RUN`（内部） | `3`，固定生效，不可配置 |
| `REGION_PRESETS` | 与 [REGION-CODES.md](REGION-CODES.md) 逐行一致（单元测试读取该文件比对，解析的是制表符分隔格式） |

| 函数 | 作用 |
|---|---|
| `sanitizeDigits(value)` | 去除空格和连字符 |
| `computeLuhnCheckDigit(prefix15)` | 由前 15 位算校验位；输入非法时抛错 |
| `isValidLuhn(card16)` | Luhn 校验 |
| `findConsecutiveIdentical(digits, minRun=3)` | 连续相同片段 |
| `findSequentialRuns(digits, minRun=3)` | 递增 / 递减片段（步长 ±1，不循环） |
| `checkSegmentRules(segment, rules)` | `{passed, violations[]}` |
| `evaluateCard(card16, {customStartIndex, rules})` | 结构、BIN、Luhn 与规则评估；规则只检查自选尾号 |
| `formatCardNumber(card16)` | 4-4-4-4 分组 |
| `expandPattern(pattern, len, maxWildcards=2)` | 展开 `?` / `*` |
| `generateCandidates({mode, region, tail, rules})` | 推算页数据源 |

| `generateCandidates` 的 `mode` | 输入 | 枚举 | 通配符上限 |
|---|---|---|---|
| `tail6` | 第 11–16 位 | 第 9–10 位 100 种，筛 Luhn | 2 |
| `tail5_last` | 第 12–16 位 | 第 9–11 位 1000 种，筛 Luhn | 1 |
| `tail5_prefix` | 第 11–15 位 | 第 9–10 位 100 种，计算校验位 | 2 |

`tail5_prefix` 没有界面入口（只有测试使用）。

---

## 3. 界面控制器 `app.js`

**状态**：持久状态（地区位、偏好、排除数字、沿用卡头、5 位排序）全部在 `state` 中，唯一修改入口是 `dispatch(action)`：`BocPreferences.reduce` → 保存 → 重绘控件 → 当前页刷新。另有界面状态 `activeTab`、`activeSubTab`、`advisorView`（调度器给出的视图）、`runInput`（产生当前顾问结果的输入副本）、`lastGeneration`（推算表当前内容）、`shownTail`。中行规则和两个隐藏开关直接读 DOM，不保存。

| 流程 | 函数 |
|---|---|
| 顾问计算 | `refreshAdvisor()` 判断地区位、偏好、冲突 → `scheduler.request(input)` |
| 顾问渲染 | `describeAdvisor()` 决定空状态 / 提示条 / 列表 → `renderAdvisor()`；列表只在结果对象、子标签或排序变化时重绘 |
| 推算 | `tailController` 决定展示的尾号 → `renderGeneratorTab()` → `generateCandidates()` → `BocGenerator.prepareRows()` |
| 跳转 | “查看全部”写入尾号与地区位，`switchTab('generator')`，`tailController.set()` |
| 复制 / 导出 | `copyText()`（含 `execCommand` 回退）、`copyCompliant()`、`exportCsv()` |
| 渲染辅助 | `buildSegmentedCardCell()` 分段着色、`updateCardPreview()` |

控件细节：

- 数字按钮：单击 `toggleDigit`；右键或触摸 / 手写笔长按 500 ms（移动超过 10 px 取消）`toggleExcluded`。触摸时忽略 `contextmenu`，并吞掉长按后的 `click`。
- 子串与自定义模板输入：`delayedCommit`，停止输入 1 秒或失焦时提交（自定义模板框未编辑过就失焦且内容不合法时，也会清除模板）；输入法组合阶段不过滤。
- “加载更多”得到的数量不在 20 / 50 / 100 中时，`showLimit()` 在下拉里临时显示该数字（不可选）。
- 推算页手动输入与偏好修改的防抖均为 `BocGenerator.DEBOUNCE_MS`（500 ms）。

CSV：UTF-8 带 BOM，文件名 `boc-2233-<地区位>-<时间戳>.csv`，列为序号、完整卡号、格式化卡号、地区位、系统派发位、自选尾号、校验位、规则状态、说明、得分；行与顺序同当前表格。“复制合规卡号”只复制当前可见行中符合中行规则的号码。

---

## 4. 页面结构 `index.html`

| 区域 | 主要元素 |
|---|---|
| 页头 | 标题、卡面预览 `#previewRegion` `#previewAssigned` `#previewTail`、图例 `#legendAssigned` `#legendTail` |
| 顾问控制 | `.preset-chip`、`#advisorRegionInput`、`#cardHeadBtn`、`#clearDigitsBtn`、`#digitPicker`、`#patSingleRepeat`、`#patIdentical(+Len)`、`#patTemplate(+Type, +Input, +Hint)`、`#patSequential`、`#patPalindrome`、`#patSubstring(+Input)` |
| 推算控制 | `#regionInput`、`#tailInput`、示例按钮、`#inputTailStatus`、`#excludeInput` `#excludeAddBtn` `#excludeTags`、`#prefSummary`、`#clearPrefsBtn` |
| 规则面板 | 固定规则说明、`#ruleSequentialSelect`（默认不限制）；推算页另有 `#showOnlyCompliant`（默认勾选）和 `#hideExcluded` |
| 顾问结果 | `#advisorSubtitle`、子标签、`#advisorStrategyTip`、`#sort5Toggle`、`#advisorBanner`、`#advisorProvisional`、`#advisorList`、`#advisorEmptyState`、`#advisorLimitSelect`、`#advisorLoadMoreBtn` |
| 推算结果 | 统计栏、`#resultsTbody`（偏好匹配列 `#thMatch`）、复制与导出按钮 |
| 页尾 | 规则说明三卡片、本地计算声明 |

---

## 5. 样式 `main.css`

- CSS 变量：主色 `--primary #00a1d6`、强调色 `--accent #fb7299`、排除色 `--excluded`。
- 卡号分段色 `--bin-color` 蓝、`--region-color` 紫、`--assigned-color` 橙、`--tail-color` 绿；深色卡面预览用对应浅色。**配色含义固定。**
- 全局 `[hidden] { display: none !important }`（多个组件设置了 `display`）。
- 页面最大宽 1240px；两栏网格；断点 980px、540px。视觉规格见 [DESIGN.md](DESIGN.md)。

---

## 6. 测试

| 文件 | 覆盖 |
|---|---|
| `card-rules.test.js` | Luhn、连号与顺子识别、中行规则、三种推算模式、通配符、地区位清单、地区位 01 的号码事实 |
| `preferences.test.js` | [compat.json](tasks/fixtures/compat.json) 兼容矩阵、状态动作、预设、沿用卡头、保存格式 |
| `scoring.test.js` | [cards.json](tasks/fixtures/cards.json)、与朴素实现对拍、工厂自包含 |
| `ranking.test.js` | [ranking.json](tasks/fixtures/ranking.json) 场景、并列与跳号、分步与临时结果、尾号过滤对拍 |
| `scheduler.test.js` | 两种 runner、防抖、取消、临时排名、分页、回退 |
| `generator.test.js` | 排序与隐藏、CSV、偏好摘要、输入防抖 |

`app.js` 没有单元测试；界面行为用临时浏览器脚本验收（不入库），记录见各任务的实现记录。

---

## 7. 原设计方案：搜索与评分思路

摘自 [brainstorm-strategy-advisor.md](brainstorm-strategy-advisor.md) 第六节，是修订前版本（`d5b9ed9`）的依据，**仅作历史参考**。

- 目标：纯本地秒级响应，用“结构模板 + 偏好数字笛卡尔积 + 分层剪枝”，避免 100 万次盲目枚举。
- 6 位：偏好数字 ≤4 个时全量穷举；更多时生成高价值结构模板，控制在数千组，50–200ms。
- 5 位：从优选 6 位策略截断，或用偏好数字排列。
- 评分：单卡质量分按密度、连号、组合、顺子、回文、子串加权；尾号总分综合最高单卡分、命中率和平均密度。

**已被取代**：模板抽样改为全量计算（需求是“计算所有可能性”），加权分改为达标数 + 完成度。

---

## 8. 模块与数据流

```mermaid
flowchart TB
  subgraph UI[app.js]
    P[偏好控件] --> D[dispatch]
    G[推算页] --> D
    D --> ST[state]
    ST <--> LS[(localStorage)]
  end
  ST --> CF[preferences.findConflicts]
  ST --> SCH[scheduler<br/>防抖 · 取消 · 临时排名]
  SCH <-->|消息| W[后台线程 ranking + scoring]
  SCH -. 回退 .-> M[主线程分片 ranking]
  ST --> GEN[generator.prepareRows]
  CR[card-rules.generateCandidates] --> GEN --> SC[scoring.scoreCard]
```

| 模块 | 公开接口 |
|---|---|
| `preferences.js` | `TEMPLATES`、`PRESETS`、`emptyPreferences`、`createDefaultState`、`hasPreferences`、`normalizeTemplate`、`activePreset`、`reduce`、`isCompatible`、`isSatisfiable`、`findConflicts`、`serialize`、`deserialize` |
| `scoring.js` | `compileScorer`、`decodeKey`、`scoreCard`、`formatPercent`、`formatScore`、`factory` |
| `ranking.js` | `createJob({region, preferences, excluded, rules})` → `{total, done, step(n), results(limit)}`、`factory` |
| `scheduler.js` | `buildWorkerSource`、`createWorkerRunner`、`createLocalRunner`、`createScheduler` → `{request, applyLatest, setLimit, getView, dispose}` |
| `generator.js` | `DEBOUNCE_MS`、`prepareRows`、`summarizePreferences`、`buildCsv`、`createTailController` |

---

## 9. 数据模型

**状态**（`preferences.js`）：

```js
{ region: '01',
  preferences: { digits: [], singleRepeat, straight, palindrome,
                 identical: null | 3 | 4 | 5, template: null | 'ABAB', substring: '' },
  excluded: [], cardHead: false, sort5: 'best' | 'group' }
```

- `reduce` 只处理偏好数字与排除数字的互相覆盖；其他冲突由 `findConflicts` 检测后提示，不改状态。
- 冲突检测把每个结构项展开为在 8 个位置上的全部摆放约束（相等、不等、固定值、相邻差），用并查集预筛后回溯求解。`isSatisfiable` 对全部结构项一起求解。
- 保存键 `boc2233.state`，带版本号 `v: 1`；读写包在 `try/catch`；无法识别或非法的记录按首次打开处理。`cardHead` 为真时读取后按地区位重新推导名单。

**单卡得分**（`scoring.js`）：比较键为整数，零分为 `0`，否则 `1 + 达标数 × 100 + 完成度分子`；完成度分子以“八分之几”累加，分母为 `8 × degreeCount`。两页的评分与标签都出自这里。

**尾号结果**（`ranking.js`）：`results(limit)` → `{degreeCount, templateMatched, tail6, tail5best, tail5group}`，每个列表是 `{total, items}`；条目含 `rank`、`tied`、`tail`、`cardCount`、`bestCard`、`best`、`bestCount`、`sumHits`、`sumDegree`，6 位另有 `distribution`。

---

## 10. 全量计算

### 10.1 规模（默认规则，与地区位无关）

| 类型 | 合法尾号 | 号码总数 |
|---|---|---|
| 6 位 | 963,090 | 约 963 万 |
| 5 位 | 97,200 | 972 万 |

排除数字和顺子限制会进一步减少参与尾号；整组零分的尾号不列出。

### 10.2 算法

- 纯整数运算；`223300` 的 Luhn 加权和为常数 15，用查表直接解出剩余一位。
- 一重循环遍历 100,000 个 5 位尾号，每个合法尾号算 100 个号码；按第 11 位分成 10 组，每组恰是一个 6 位尾号的全部号码。合法 6 位尾号的后 5 位必然合法，所以一遍覆盖两类，且每个尾号处理完即得到最终分值。
- 聚合值存在按尾号数值索引的 TypedArray 里；6 位尾号的 10 个降序卡键每 5 个压进一个双精度数。
- 排名依据完全相同的尾号归入同一组，只对分组排序；6 位分组内按首位数字分桶，保证尾号升序。名次、同分数和展示数据来自同一份聚合结果。
- 组合模板预编译为每个偏移的“相等对 / 不等对”。

### 10.3 性能实测

2 核开发容器，单次计算两类排名。

T04 实测（Node 22）：S1 573 ms、S2 745 ms、S7 824 ms、S8 755 ms、重负载 2011 ms；取前 20 条 0.2–16.6 ms。

T09 复测（同类容器，数值随机器负载波动）：

| 环境 | S1（偏好 6、8 + 四连 + ABAB） | 重负载 |
|---|---|---|
| Node 22，`tests/bench-ranking.js` | 0.70 s | 2.94 s |
| Chromium 后台线程 | 约 0.8 s | 约 2.3 s |
| Chromium 主线程回退 | 约 0.8 s | 约 2.7 s |
| 主线程回退，CPU 限速 4 倍 | 约 4.0 s | 约 17 s |
| 主线程回退，CPU 限速 6 倍 | 约 6.1 s | 约 28 s |

浏览器数值已扣除 0.3 秒防抖。DevTools 的 CPU 限速对后台线程不生效，限速两行是慢速设备的模拟估计；没有真机数据。最慢场景不能保证很快算完，因此采用异步临时排名。

### 10.4 调度

- 条件变化时立即终止旧线程，防抖 300 ms 后启动新线程；输入相同的请求被忽略。
- 后台线程每处理一片让出事件循环，约每 500 ms 回传进度和当前前 N 个结果。
- 开始 3 秒内完成则只显示最终结果；否则显示一次临时前 N 个（默认 20），之后只提示可更新，由用户点击替换。
- 完成后线程保留结果，改数量或“加载更多”直接取，不重算。切换 5 位排序只换列表。
- 切到推算页不取消计算；在推算页改动条件后，回到顾问页才重新计算。偏好冲突时不启动计算。
- 线程出错时，同一请求用主线程回退重试一次。

### 10.5 `file://` 限制与后台线程

`file://` 页面上 `new Worker('x.js')` 在 Chromium 抛 `SecurityError`。因此用 **Blob URL**：`buildWorkerSource` 把 `Scoring.factory`、`Ranking.factory`、`driveJob`、`workerMain` 用 `toString()` 拼成源码，这些函数必须自包含。环境没有 `Worker` 时直接用主线程分片计算（每片约 30 ms）。

已验证后台线程在 `file://` 和 HTTP 下可用：Chromium 158、Firefox 153 ESR、WebKitGTK 2.52（均为 Linux）。Safari 与手机浏览器未验证。

---

## 11. 风险与未验证项

- 低端手机上最慢场景可能超过 30 秒，没有真机数据。
- 长按在手机上可能触发系统菜单或误触，只用 Chromium 触摸模拟验证过。
- Safari、手机浏览器未验证。
- 产品层面的结论记录见 [SPEC.md 第 14 节](SPEC.md#14-待确认事项)，目前没有待确认事项。
