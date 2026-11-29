# 架构说明

> 整理日期：2026-11-29 · 代码基线：`d5b9ed9`

- 第 1–6 节：**现状**，即仓库中实际运行的代码。
- 第 7 节：**原设计方案**（实现现状时依据的思路）。
- 第 8–13 节：**目标架构**，实现 [SPEC.md](SPEC.md) 所需的改动，**尚未实现**。其中的技术选型除非注明“已确认”，均为建议。

---

## 1. 总览

| 项目 | 选择 |
|---|---|
| 形态 | 静态 HTML / CSS / JavaScript，无构建步骤、无运行时依赖 |
| 运行 | 直接打开 `index.html`，或任意静态服务器 |
| 数据 | 全部本地计算，不发网络请求 |
| 测试 | Node 内置测试器 `node --test tests/card-rules.test.js`（17 个用例，基线版本全部通过） |

```text
.
├── index.html                 # 页面语义结构
├── styles/main.css            # 样式与响应式布局
├── scripts/
│   ├── card-rules.js          # 纯逻辑：Luhn、规则、模式识别、推荐
│   └── app.js                 # DOM 控制器
├── tests/card-rules.test.js   # 单元测试
├── docs/
│   ├── SPEC.md
│   ├── ARCHITECTURE.md
│   ├── DECISIONS.md
│   └── brainstorm-strategy-advisor.md
├── AGENTS.md
└── README.md
```

```mermaid
flowchart LR
  H[index.html] --> A[app.js<br/>状态与渲染]
  H --> C[card-rules.js<br/>纯函数]
  A -- window.BocCardRules --> C
  T[tests] -- require --> C
  H --> S[main.css]
```

分层原则：`card-rules.js` 不访问 DOM，浏览器和 Node 共用（UMD 包装，浏览器挂到 `globalThis.BocCardRules`）；`app.js` 只做输入收集、调用和渲染。两个脚本以 `defer` 顺序加载。

---

## 2. 规则引擎 `card-rules.js`（现状）

### 2.1 常量

| 名称 | 值 |
|---|---|
| `BIN_PREFIX` / `CARD_LENGTH` | `'223300'` / `16` |
| `DEFAULT_RULES` | `forbidConsecutiveIdentical: true`、`minIdenticalRun: 3`、`forbidSequential: true`、`minSequentialRun: 4`、`ruleScope: 'tail-only'`、`forbidDigit4: false` |
| `REGION_PRESETS` | 10 个参考地区位（标签未核实，存在重叠） |

`ruleScope` 取值：`tail-only`、`tail-and-assigned`（第 9–16 位）、`from-region`（第 7–16 位）。

### 2.2 公开接口

| 函数 | 作用 |
|---|---|
| `sanitizeDigits(value)` | 去除空格和连字符 |
| `computeLuhnCheckDigit(prefix15)` | 由前 15 位算校验位；输入非法时抛错 |
| `isValidLuhn(card16)` | Luhn 校验 |
| `findConsecutiveIdentical(digits, minRun=3)` | 连续相同片段 `{digit,start,length,segment}` |
| `findSequentialRuns(digits, minRun=3)` | 递增/递减片段（步长 ±1，不循环） |
| `findMotifRuns(digits)` | `ABAB`（A≠B，≥4）、`AABB`（≥4）、`ABCABC`（≥6，三位不全同） |
| `findPalindromes(digits, minLen=4)` | 全部回文子串，带 `hasVariety` |
| `analyzeCardPatterns(card16, opts)` | 汇总后 8 / 后 10 位的密度、连号、组合、顺子、回文、子串 |
| `checkSegmentRules(segment, rules)` | 返回 `{passed, violations[]}` |
| `evaluateCard(card16, {customStartIndex, rules})` | 结构、BIN、Luhn、规则评估；返回分段、`passedRules`、`passedTailOnlyRules`、`violations` |
| `formatCardNumber(card16)` | 4-4-4-4 分组 |
| `expandPattern(pattern, len, maxWildcards=2)` | 展开 `?` / `*` |
| `generateCandidates({mode, region, tail, rules})` | 推算页数据源 |
| `recommendStrategies({region, preferredDigits, excludedDigits, requiredSubstring, patterns, rules, limit=15})` | 顾问页数据源，返回 `{ok, region, tail6[], tail5[]}` |

`generateCandidates` 的模式：

| `mode` | 输入 | 枚举 | 通配符上限 |
|---|---|---|---|
| `tail6` | 第 11–16 位 | 第 9–10 位 100 种，筛 Luhn | 2 |
| `tail5_last` | 第 12–16 位 | 第 9–11 位 1000 种，筛 Luhn | 1 |
| `tail5_prefix` | 第 11–15 位 | 第 9–10 位 100 种，计算校验位 | 2 |

`tail5_prefix` 目前没有界面入口（只有测试使用）。

### 2.3 内部函数

**`enumerateLuhnCardsFast(region, tail, tailLength)`**：不做试错，直接解出合法号码。`223300` 的加权和为常数 15；`DOUBLE_DIGIT = [0,2,4,6,8,1,3,5,7,9]` 是“乘 2 后数位和”表，`INV_DOUBLE_DIGIT` 是其反表。6 位时遍历第 9 位解出第 10 位（10 个）；5 位时遍历第 9、10 位解出第 11 位（100 个）。

**`generateCandidateTails`**：按偏好生成**有限的**候选尾号（上限 6 位 4096、5 位 1050），依次：

1. 有子串且不长于尾号：把子串嵌入各个位置，用偏好数字填充（组合过多时改用嵌入模板），结果只含尾号本身带子串的候选。子串比尾号长时跳过本步，退回下面两步。
2. 偏好数字的组合数不超上限：笛卡尔积全枚举。
3. 否则用结构模板：顺子衔接前缀（`89xxxx` 等）、`AABBAA`、`ABABAB`、`ABCABC`、`ABCCBA`、`AABBCC` 等。

生成时过滤排除数字和尾号规则。**局限：只覆盖部分尾号**，这是单一偏好数字得 0 结果、子串只匹配尾号等问题的根源。

### 2.4 现有评分

单卡分（可叠加）：

| 项 | 分值 |
|---|---|
| 偏好密度（勾选，或没选结构模式时） | `个数/8 × 34`；后 8 位全中 +22；后 10 位全中 +8 |
| 连号 | ≥5：58；4：46；3：36（目标为四连时 16） |
| 组合重复 | `18 + (长度−4) × 6`；延伸到第 7–8 位 +6 |
| 顺子 | ≥5：54；4：44；3：22 |
| 回文 | ≥6：36；4–5：22 |
| 子串 | 44；子串在尾号内 +10 |

尾号分：

```text
6 位 = 最高单卡分 × 0.65 + 平均分 × 0.35 + 全模式命中率 × 12
5 位 = 最高单卡分 × 0.45 + 平均分 × 0.55 + 全模式命中率 × 20
```

按尾号分降序，再按命中数降序。非 `tail-only` 范围下违规号码跳过，但平均值分母仍是全组数量。

---

## 3. 界面控制器 `app.js`（现状）

**状态**：`activeTab`（`advisor`/`generator`）、`activeSubTab`（`tail6`/`tail5`）、`lastStrategyResult`、`lastGenerationResult`。偏好直接从 DOM 读取，**没有独立状态模型，也不持久化**。

| 流程 | 函数 |
|---|---|
| 顾问计算 | 事件 → `runAdvisor()`（同步，`limit: 12`）→ `renderAdvisorResults()` |
| 预设 | `applyPreset(key)` 改数字、模式、**以及顺子规则** → `runAdvisor()` |
| 推算 | 事件 → `updateAll()` → `renderGeneratorResults()` → `generateCandidates()` |
| 跳转 | 卡片按钮写入 `tailInput`、`syncRegion()`、`switchTab('generator')` |
| 复制 / 导出 | `copyText()`（含 `execCommand` 回退）、`exportCsv()`（带 BOM） |
| 渲染辅助 | `buildSegmentedCardCell()` 分段着色、`updateCardPreview()`、`formatPoolSummary()` |

计算在主线程同步执行，没有防抖。

跨页行为：

- 两页各有一个地区位输入框，经 `syncRegion()` 双向同步。
- 规则面板只有一份，两页共用，修改同时影响顾问结果和推算结果。
- 卡面预览：顾问页显示当前子标签第 1 名的地区位、派发位和尾号（无结果时占位）；推算页显示输入中的尾号，派发位为 `??`。

CSV 导出：UTF-8 带 BOM，文件名 `boc-2233-<地区位>-<时间戳>.csv`，列为序号、完整卡号、格式化卡号、地区位、系统派发位、自选尾号、校验位、规则状态、说明；内容跟随“仅显示合规”开关。“复制合规卡号”始终只复制合规项。

---

## 4. 页面结构 `index.html`（现状）

| 区域 | 主要元素 |
|---|---|
| 页头 | 标题、卡面预览 `#previewRegion` `#previewAssigned` `#previewTail`、图例 |
| 顾问控制 | `.preset-chip`、`#advisorRegionInput`、`#digitPicker`、`#patDensity`、`#patIdentical(+Len)`、`#patMotif(+Type)`、`#patSequential`、`#patPalindrome`、`#patSubstring(+Input, maxlength 6)`、`#runAdvisorBtn` |
| 推算控制 | `#regionInput`、`#tailInput`（maxlength 6）、示例按钮、`#inputTailStatus` |
| 规则面板 | `#ruleIdentical`、`#ruleSequentialSelect`（默认 4）、`#ruleScopeSelect`、`#ruleForbid4`、`#showOnlyCompliant`（默认不勾） |
| 顾问结果 | 子标签、`#advisorStrategyTip`、`#advisorList`、空状态 |
| 推算结果 | 统计栏、`#resultsTbody`、复制与导出按钮 |
| 页尾 | 规则说明三卡片、本地计算声明 |

---

## 5. 样式 `main.css`（现状）

- CSS 变量：主色 `--primary #00a1d6`（B 站蓝）、强调色 `--accent #fb7299`（2233 粉）。
- 卡号分段色：`--bin-color` 蓝、`--region-color` 紫、`--assigned-color` 橙、`--tail-color` 绿；深色卡面预览用对应浅色。**配色含义固定，改版时保持。**
- 布局：页面最大宽 1240px；控制区与结果区两栏网格；断点 980px、540px。
- 等宽字体栈 `--font-mono`。

---

## 6. 测试（现状）

覆盖 Luhn、连号与顺子识别、三种推算模式、通配符、规则范围、组合与回文识别、推荐引擎场景 A–D 及五连标签。

---

## 7. 原设计方案：搜索与评分思路

摘自 [brainstorm-strategy-advisor.md](brainstorm-strategy-advisor.md) 第六节，是现状代码的依据。

- 目标：纯本地秒级响应，用“结构模板 + 偏好数字笛卡尔积 + 分层剪枝”，避免 100 万次盲目枚举。
- 6 位：偏好数字 ≤4 个时全量穷举；更多时生成高价值结构模板，控制在数千组，50–200ms。
- 5 位：从优选 6 位策略截断，或用偏好数字排列。
- 评分：单卡质量分按密度、连号、组合、顺子、回文、子串加权；尾号总分综合最高单卡分、命中率和平均密度。

**被新规格取代**：模板抽样改为全量计算（需求是“计算所有可能性”），加权分改为达标数 + 完成度。

---

## 8. 目标架构

```mermaid
flowchart TB
  subgraph UI[app.js 及视图]
    P[偏好面板] --> ST[偏好 Store<br/>唯一数据源]
    G[推算页] --> ST
    ST <--> LS[(localStorage)]
    ST --> CR[冲突处理]
    SCH[调度器<br/>防抖 · 取消 · 临时排名]
    ST --> SCH
  end
  subgraph Core[纯逻辑]
    RU[规则与 Luhn]
    SC[单卡评分]
    RK[尾号聚合与排名]
    SC --> RK
    RU --> RK
  end
  SCH <-->|消息| W[后台线程] --> Core
  G --> SC
```

建议模块划分（文件名可调整）：

| 模块 | 职责 |
|---|---|
| `card-rules.js` | Luhn、中行规则、推算（保留） |
| `preferences.js` | 偏好数据结构、归一化、冲突处理、模板可行性（纯函数） |
| `scoring.js` | 单卡评分、尾号聚合、比较函数（纯函数，顾问页与推算页共用） |
| `ranking-worker` | 全量计算与进度消息 |
| `app.js` | 状态、持久化、渲染 |

---

## 9. 数据模型（建议）

```js
preferences = {
  digits: ['6', '8'],
  singleRepeat: false,
  straight: false,
  palindrome: false,
  identical: 4,            // null | 3 | 4 | 5
  template: 'ABAB',        // null | /^[A-Z]{4,8}$/
  substring: '',           // /^\d{0,8}$/
}
excluded = { digits: [], preset: null }   // preset: null | 'card-head'
view     = { sort5: 'best' /* | 'group' */, limit: 20 }

cardScore = { zero: false /* 零分排在所有非零分之后 */, hits: 2, degree: [8] /* 各程度型项目的八分数 */, tags: [] }
tailResult = {
  tail, length, rank, tied,
  best: { cardNumber, score },
  distribution: [{ hits, completion, count }],   // 6 位展示用
  bestCount, sumHits, sumCompletion,             // 5 位展示与排序用
}
```

要点：

- 所有修改经过同一个入口，由冲突处理函数按“最新操作优先”归一化后写入。
- “沿用卡头”存预设标记，排除名单由地区位派生。
- 读写 `localStorage` 需 `try/catch`，读到的数据需校验，失败时回退默认值。

---

## 10. 全量计算

### 10.1 规模（地区位 64，默认规则）

| 类型 | 合法尾号 | 号码总数 |
|---|---|---|
| 6 位 | 963,090 | 约 963 万 |
| 5 位 | 97,200 | 972 万 |

现有基于字符串的分析约 4 µs/卡，全量约需 38 s（6 位）+ 33 s（5 位），不可直接复用。

### 10.2 建议算法

- **纯整数运算**：数位用数组或除余取得，不拼字符串；Luhn 用查表直接解出剩余一位。
- **按 5 位尾号外层遍历**：每个合法 5 位尾号算 100 个号码；按第 11 位分成 10 组，每组恰是一个 6 位尾号的全部 10 个号码。合法 6 位尾号的后 5 位必然合法，所以一遍即可覆盖两类，**且每个尾号处理完即得到最终分值**，可用于临时排名。
- 排名键编码成定长整数（TypedArray），6 位保存 10 个排序后的卡分键。
- 比较函数与展示数据来自同一份聚合结果。
- 模板匹配逐位置绑定字母与数字，是优先优化点（可预编译为相等/不等约束）。

### 10.3 原型实测

原型采用另一种遍历顺序（单循环遍历第 9–15 位后统一聚合），**上面建议的遍历顺序尚未实测**。

单次完成两类排名：Node 约 1.8 s，Chromium 约 1.7 s，CPU 限速 1/4 约 7.3 s。较重条件（秒）：

| 场景 | 1× | 限速 1/4 | 限速 1/6 |
|---|---|---|---|
| 只选三连 | 1.2 | 7.1 | 14.8 |
| 单项重复 | 2.3 | 14.8 | 21.8 |
| 偏好 + 四连 + ABAB | 4.5 | 26.6 | 32.0 |
| 多项检查与模板，无过滤 | 5.9 | 30.0 | 42.3 |

未做深度优化，限速为模拟值，没有真机数据，多线程未测。结论：**不能保证“算完再展示”**，因此采用异步方案（已确认）。

### 10.4 调度协议（建议）

```text
主线程 → 后台：start { jobId, region, rules, preferences, excluded, sort5, limit }
后台 → 主线程：progress { jobId, done, total, top6, top5 }   // 周期性，各含前 limit 个
后台 → 主线程：done { jobId, … }
```

- 变化时丢弃旧任务（终止线程或按 `jobId` 忽略），约 300ms 防抖后重启。
- 开始 3 秒内完成则只渲染最终结果；否则渲染一次临时前 N（默认 20），之后仅提示可更新，由用户点击替换。
- “加载更多”需要超过当前保留数量时，应能从完整结果中取，不重新计算。
- 排除数字在推算页变化时只标记顾问结果过期，回到顾问页再启动。

### 10.5 `file://` 限制

项目支持直接打开 `index.html`。Chromium 实测：`file://` 页面用 `new Worker('x.js')` 抛 `SecurityError`，用 **Blob URL** 创建的 Worker 可以运行。可选做法：

1. 由主线程把核心函数源码拼成 Blob（例如从 UMD 工厂函数序列化），保持无构建；
2. 主线程分片计算作为回退。

Firefox、Safari 和手机浏览器尚未验证。

---

## 11. 相对现状的改动清单

| 位置 | 改动 |
|---|---|
| `DEFAULT_RULES` | 顺子默认关闭；`forbidDigit4` 由排除名单取代；界面不再允许关闭 3 连规则；去掉 `ruleScope`，固定只检查自选尾号 |
| `recommendStrategies`、`generateCandidateTails`、现有加权评分 | 由全量计算和新评分取代 |
| `findMotifRuns` 与组合类型下拉 | 由字母模板匹配取代 |
| `analyzeCardPatterns` | 评分范围固定第 9–16 位；移除后 10 位统计 |
| `applyPreset` | 不再写中行规则 |
| `index.html` | 删除密度勾选框、“排除 4”、`#ruleScopeSelect` 和 `#ruleIdentical`（改为说明文字）；新增单项重复、五连、模板输入、排除数字控件、隐藏开关、5 位排序切换；子串 `maxlength` 改 8；合规开关默认勾选；顺子默认“不限制” |
| 推算页 | 评分排序、得分与标签、偏好联动与清除；手动输入 1 秒防抖（至少 5 位）；两个隐藏开关只作用于本页 |
| 顾问卡片 | 按 SPEC 第 7 节重做，移除综合分与号池表现 |
| 卡面预览 | 修正 5 位模式分段与图例 |
| 页面文案 | 副标题、字段提示、规则说明中与旧行为有关的描述同步更新 |

---

## 12. 测试策略（建议）

- 保留 Luhn、识别、推算类用例；`recommendStrategies` 场景用例需按新排名重写（号码事实断言可保留）。默认规则变化后检查依赖默认值的用例。
- 新增：单卡评分表驱动用例；冲突矩阵；模板匹配（含地区位无解）；快速算法与朴素实现对拍；排名并列与跳号。
- 参考基准（地区位 `64`，偏好 6、8，四连及以上 + ABAB，按 SPEC 第 6 节、顺子回文未选）：

| 断言 | 期望 |
|---|---|
| 最佳号码达标 ≥2 的尾号数 | 6 位 246，5 位 334 |
| `886868` | 6 位第 1，同分 10 个；分布 (2,100%)×1、(1,87.5%)×2、(1,75%)×7 |
| `686686` | 6 位第 11，同分 2 个；分布 (2,100%)×1、(0,87.5%)×2、(0,75%)×7 |
| `66868` 最佳优先 | 第 3，同分 2 个；整组均值 1.02 项、70% |
| `66868` 整组优先 | 第 1，同分 4 个 |

- 界面：浏览器脚本验证两页联动、持久化、异步提示和手机宽度布局。

---

## 13. 风险与未决项

- 低端手机上最慢场景可能超过 30 秒。
- `file://` 下后台线程方案在非 Chromium 浏览器上的行为未知。
- 长按在手机上可能触发系统菜单或误触，需要实测。
- 产品层面目前没有待确认事项（见 [SPEC.md 第 14 节](SPEC.md#14-待确认事项)）。
