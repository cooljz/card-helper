# T08 · 尾号推算页：评分、排除数字、偏好摘要

## 目标

按 SPEC 第 10 节和 4.8 改造推算页。

## 前置

T07。

## 参考

SPEC 4.8、9、10、11（B8）；DESIGN 6.4、6.5；DECISIONS D12–D14、D21、D22、D24、D32、D34。

## 改动范围

新增 `scripts/generator.js`、`tests/generator.test.js`；修改 `index.html`（脚本放在 `scheduler.js` 之后、`app.js` 之前）、`styles/main.css`、`scripts/app.js`、`scripts/card-rules.js`、`tests/card-rules.test.js`

## 纯逻辑 `generator.js`

UMD，全局名 `BocGenerator`，Node 里 `require('./scoring.js')`。

```js
DEBOUNCE_MS                       // 500，手动输入与偏好修改共用

prepareRows(candidates, { preferences, excluded, hideNonCompliant, hideExcluded })
// candidates 来自 BocCardRules.generateCandidates
// → { rows, degreeCount, scored, hiddenByRules, hiddenByExcluded }
//   rows[i] = { candidate, excludedFound: [], score: scoreCard 的返回值 | null }
//   scored：任一偏好字段非空（在本模块内判断，不依赖 preferences.js）

summarizePreferences(preferences) // → 字符串，没有偏好时为 ''

buildCsv(rows, degreeCount)       // → 字符串（不含 BOM）

createTailController({ setTimeout, clearTimeout, delayMs: DEBOUNCE_MS,
                       validate, onCommit, onPending })
```

### `prepareRows`

1. `excludedFound`：号码第 9–16 位里出现的排除数字。
2. 隐藏：`hideNonCompliant` 且 `!passedRules`；`hideExcluded` 且 `excludedFound` 非空。两个计数分别统计命中该条件的行（一行可同时计入两者）。
3. 排序（稳定）：不含排除数字的在前，其中有偏好时按 `score.key` 降序、同键保持原顺序，无偏好时保持原顺序；含排除数字的排最后，保持原顺序。中行违规本身不影响排序。
4. 无偏好时 `score` 为 `null`。

### `summarizePreferences`

按顺序拼接已选项，用 ` · ` 连接：

| 项 | 写法 |
|---|---|
| 偏好数字 | `偏好数字 6、8` |
| 单项重复 | `单项重复` |
| 连号 | `三连及以上` / `四连及以上` / `五连及以上` |
| 组合重复 | 模板名 |
| 顺子 | `顺子` |
| 对称回文 | `对称回文` |
| 必含子串 | `必含 520` |

排除数字不写进摘要。

### CSV

列：`序号,完整卡号,格式化卡号,地区位,系统派发位,自选尾号,校验位,规则状态,说明,得分`。引号规则沿用现有 `exportCsv`。`规则状态` 只表示中行规则（`合规推荐` / `规则拦截`）。`说明` 为中行违规原因和 `含排除数字 X`，用 `；` 连接。`得分` 为 `formatScore`（带空格），无偏好时为空。

### `createTailController`

处理推算页尾号框。浏览器里传定时器的注意事项见 T05。归一化：去空格和连字符，`*` 换成 `?`。返回 `{ input(value), set(value), clear() }`，下表的 `v` 是归一化后的值。

| 调用 | 行为 |
|---|---|
| `input(v)`（手动输入） | 取消计时。长度 < 5：立即 `onPending(v, 'short')`。否则 `onPending(v, 'waiting')` 并启动 `delayMs` 计时 |
| 计时到 | `validate(v)` 为真：`onCommit(v)`；为假：`onPending(v, 'invalid')` |
| `set(v)` | 取消计时，`onCommit(v)` |
| `clear()` | 取消计时，`onPending('', 'short')` |

应用传入的 `validate`：用 `generateCandidates` 按长度对应的模式试算（地区位用默认值 `'01'`），返回 `ok`。

## 界面

| 元素 | 要求 |
|---|---|
| 排除数字控件 | 放在推算页尾号框下方：`排除数字：` `#excludeInput` `#excludeAddBtn`（+），标签容器 `#excludeTags`，每个标签 `4×` 可点删除。输入框只留数字，回车或点 + 时 `addExcluded` 并清空 |
| 偏好摘要 | 排除控件下方：`#prefSummary`（摘要文字，空时“当前没有偏好”）和 `#clearPrefsBtn`“清空偏好”（空时禁用） |
| `#hideExcluded` | 规则面板内新增复选框“隐藏含排除数字号码”，类 `generator-only`，默认不勾，不持久化；添加排除数字**不**自动勾选 |
| `#ruleForbid4` | 删除；同时删除 `card-rules.js` 的 `forbidDigit4` 及相关代码 |
| 结果表 | **删除“派发位”列**（表头和单元格）；在“规则评估”前加列 `#thMatch`“偏好匹配”：第一行标签（` · ` 连接，没有标签时省略该行），第二行得分（`2项 100%` 或 `零分`）。无偏好时整列隐藏 |
| 含排除数字的行 | 加类 `row-excluded`：卡号各段统一用 `--excluded` 灰色，派发位底色去掉 |
| 规则评估列 | 中行违规：现状的橙色“规则拦截”及原因；含排除数字：灰色胶囊 `.pill-excluded`“含排除数字 1、5”；两者都有时都显示；都没有：“合规推荐” |

## 行为

- 推算页尾号框的 `input` 事件走控制器的 `input`；示例按钮和“查看全部”走 `set`；“清空”清空输入框后走 `clear`。
- `app.js` 维护“正在展示的尾号”：`onCommit`、`onPending(…, 'short' | 'invalid')` 时更新并渲染（后两者显示现有的错误提示）；`'waiting'` 时保持原结果。地区位、规则、隐藏开关变化按正在展示的尾号立即重算。
- **任何尾号操作都不修改偏好。**
- 本页的偏好修改（清空偏好、增删排除数字）：立即 `dispatch` 并刷新摘要、排除标签和清空按钮状态；结果表在最后一次修改 `DEBOUNCE_MS` 后刷新。期间发生立即重算时取消这个待执行的刷新。
- “清空偏好”派发 `clearPreferences`，排除数字保留。
- 进入推算页时按当前状态立即渲染摘要和结果。
- 初始尾号 `001010`。
- 统计栏四项含义不变，“规则拦截”“符合规则可用”只按中行规则统计。
- `resultsSubtitle` 的“当前显示 N 条”用过滤后的行数。
- 尾号提示条成功文字改为：`自选尾号合规，以下 N 个完整卡号均通过 Luhn 校验与中行规则。`
- “复制合规卡号”：复制当前可见行中中行合规的号码，按显示顺序；两个开关都关时含排除数字的合规号码也复制。
- “导出 CSV”：导出当前可见行，按显示顺序。
- 行列表为空时的文字：
  - `hiddenByRules` 等于全部行数：T01 的中行规则文字。
  - 否则若全部由隐藏开关挡掉且 `hiddenByExcluded > 0`：`剩余号码含排除数字，已隐藏。取消勾选「隐藏含排除数字号码」查看。`
  - 其他：`暂无符合当前条件的卡号结果。`
- 排除数字和偏好的改动写入同一状态；顾问页回到该页时才重算（T06 已保证）。

## 测试

`tests/generator.test.js`：

1. 地区位 01、尾号 `001010`、偏好为 `geek01` 预设、无排除：派发位顺序 `00,18,91,26,34,42,59,67,75,83`；得分依次 `3项 100%`、`1项 88%`×2、`1项 75%`×7。
2. 同上，排除 `9`：顺序 `00,18,26,34,42,67,75,83,59,91`，后两个 `零分`；`hideExcluded` 时只剩 8 行，`hiddenByExcluded === 2`。
3. 无偏好、排除 `9`：顺序 `00,18,26,34,42,67,75,83,59,91`，`score` 全为 `null`。
4. 无偏好无排除：保持 `00,18,26,34,42,59,67,75,83,91`。
5. 地区位 01、尾号 `886868`、排除 `0,1,2,3,4,5,7,9`：10 行全部有 `excludedFound`。
6. CSV：表头（含系统派发位）、行数、得分列、含逗号和引号的说明正确转义。
7. 摘要：`lucky86` 预设为 `偏好数字 6、8 · 单项重复 · 四连及以上`；`sub520` 为 `偏好数字 7 · 四连及以上 · 必含 520`；空偏好为 `''`。
8. 控制器（假定时器），`DEBOUNCE_MS === 500`：
   - 每隔 200 ms 依次输入 `0`、`00`、`001`、`0010`、`00101`、`001010`，再等 500 ms：只提交一次 `001010`。
   - 输入 `00101` 后 499 ms 无提交，500 ms 时提交。
   - `set` 取消待提交的输入并立即提交；`clear` 取消计时。
   - `abcde` 为 `invalid`；`2233?8` 按 6 位提交。

`card-rules.test.js`：删除或改写依赖 `forbidDigit4` 的内容。

## 验收

```bash
node --test tests/*.test.js
grep -rnE "forbidDigit4|ruleForbid4|<th>派发位</th>" scripts index.html tests   # 应无输出
```

浏览器：

| # | 操作 | 期望 |
|---|---|---|
| 1 | 顾问页选好偏好，查看全部某尾号 | 跳转后表格按得分排序并显示偏好列和摘要；没有“派发位”列 |
| 2 | 手动改成另一个尾号，停 0.5 秒 | 结果更新，偏好不变 |
| 3 | 连续不停顿输入一个 6 位尾号 | 只在停下后计算一次 |
| 4 | 点“清空偏好” | 摘要立即变“当前没有偏好”、按钮禁用；约 0.5 秒后偏好列消失；排除数字保留；回顾问页显示“请先选择偏好…” |
| 5 | 点示例按钮、清空尾号、切换标签页 | 偏好不变 |
| 6 | 添加排除数字 `4` | 出现 `4×` 标签；开关未自动勾选；含 4 的行（含派发位里的 4）排最后、卡号变灰、有灰色标注 |
| 7 | 勾选隐藏开关 | 这些行消失，顾问页结果不受该开关影响 |
| 8 | 推算页改排除数字后回顾问页 | 顾问页重新计算；对应数字按钮为灰色 |
| 9 | 复制、导出 CSV | 与当前显示一致，CSV 有系统派发位和得分列 |
| 10 | 375 px 宽 | 整页无横向滚动 |

## 不做

1–8 位匹配表达式、结果上限、按偏好隐藏号码（SPEC 与 DECISIONS 明确不做）；在推算页逐项编辑偏好。

## 完成清单

- [x] 代码改动
- [x] 测试通过
- [x] 浏览器验收 1–10
- [x] 状态表已更新

## 实现记录

- `generator.js` 通过 UMD 注入 `BocScoring`。`app.js` 用 `shownTail` 记录正在展示的尾号，`lastGeneration` 记录表格当前内容，复制与导出都以它为准（防抖期间导出的是屏幕上仍显示的内容）。
- 超出任务的细节：“清空偏好”同时清空顾问页子串 / 自定义模板输入框并取消其待提交计时；排除输入框与 `+` 按钮整体换行。
- 验证：`node --test` 77 项通过；grep 无输出。Playwright（Chromium，`file://`）验收 1–10 全部符合期望（第 3 项：输入过程中只有少于 5 位时的提示刷新，停下后计算一次），另查了三种空状态文字和无效输入提示，控制台无错误。
