# T08 · 尾号推算页：评分、排除数字、两页联动

## 目标

按 SPEC 第 10 节和 4.8 改造推算页。

## 前置

T07。

## 参考

SPEC 4.8、9、10、11（B8）；DECISIONS D12–D14、D21、D22、D24。

## 改动范围

新增 `scripts/generator.js`、`tests/generator.test.js`；修改 `index.html`（脚本放在 `scheduler.js` 之后、`app.js` 之前）、`styles/main.css`、`scripts/app.js`、`scripts/card-rules.js`、`tests/card-rules.test.js`

## 纯逻辑 `generator.js`

UMD，全局名 `BocGenerator`，Node 里 `require('./scoring.js')`。

```js
prepareRows(candidates, { preferences, excluded, hideNonCompliant, hideExcluded })
// candidates 来自 BocCardRules.generateCandidates
// → { rows, degreeCount, scored, hiddenByRules, hiddenByExcluded }
//   rows[i] = { candidate, excludedFound: [], score: scoreCard 的返回值 | null }
//   scored：任一偏好字段非空（在本模块内判断，不依赖 preferences.js）

buildCsv(rows, degreeCount)      // → 字符串（不含 BOM）

createTailController({ initial, setTimeout, clearTimeout, delayMs: 1000,
                       validate, onCommit, onPending })
```

### `prepareRows`

1. `excludedFound`：号码第 9–16 位里出现的排除数字。
2. 隐藏：`hideNonCompliant` 且 `!passedRules`；`hideExcluded` 且 `excludedFound` 非空。两个计数分别统计命中该条件的行（一行可同时计入两者）。
3. 排序（稳定）：不含排除数字的在前，其中有偏好时按 `score.key` 降序、同键保持原顺序，无偏好时保持原顺序；含排除数字的排最后，保持原顺序。中行违规本身不影响排序。
4. 无偏好时 `score` 为 `null`。

### CSV

列：`序号,完整卡号,格式化卡号,地区位,系统派发位,自选尾号,校验位,规则状态,说明,得分`。引号规则沿用现有 `exportCsv`。`规则状态` 只表示中行规则（`合规推荐` / `规则拦截`）。`说明` 为中行违规原因和 `含排除数字 X`，用 `；` 连接。`得分` 为 `formatScore`（带空格），无偏好时为空。

### `createTailController`

处理推算页尾号框。浏览器里传定时器的注意事项见 T05。`normalize`：去空格和连字符，`*` 换成 `?`。返回 `{ input(value), flush(), set(value), clear(), current() }`。

| 调用 | 行为 |
|---|---|
| `input(v)`（手动输入） | 取消计时。归一化后长度 < 5：立即 `onPending(v, 'short')`。否则 `onPending(v, 'waiting')` 并启动 `delayMs` 计时 |
| 计时到 | `validate(v)` 为真：`changed = v !== current`，`current = v`，`onCommit({ tail: v, manual: true, changed })`。为假：`onPending(v, 'invalid')`，`current` 不变 |
| `flush()` | 仅当有计时在等：取消计时；有效则 `current = v` 并 `onCommit({ tail: v, manual: false, changed })`，无效则 `onPending(v, 'invalid')` |
| `set(v)` | 取消计时，`current = v`，`onCommit({ tail: v, manual: false, changed })` |
| `clear()` | 取消计时，`onPending('', 'short')`，`current` 不变 |

`v` 指归一化后的值。应用传入的 `validate`：用 `generateCandidates` 按长度对应的模式试算（地区位固定传 `'00'`），返回 `ok`。

## 界面

| 元素 | 要求 |
|---|---|
| 排除数字控件 | 放在推算页尾号框下方：`排除数字：` `#excludeInput` `#excludeAddBtn`（+），标签容器 `#excludeTags`，每个标签 `4×` 可点删除。输入框只留数字，回车或点 + 时 `addExcluded` 并清空 |
| `#hideExcluded` | 规则面板内新增复选框“隐藏含排除数字号码”，类 `generator-only`，默认不勾，不持久化；添加排除数字**不**自动勾选 |
| `#ruleForbid4` | 删除；同时删除 `card-rules.js` 的 `forbidDigit4` 及相关代码 |
| 结果表 | 在“规则评估”前加列 `#thMatch`“偏好匹配”：第一行标签（` · ` 连接），第二行得分（`2项 100%` 或 `零分`）。无偏好时整列隐藏 |
| 状态列 | 中行违规：红色“规则拦截”及原因（现状）；含排除数字：红色“含排除数字”及“含排除数字 1、5”；两者都有时都写；都没有：“合规推荐” |

## 行为

- 推算页尾号框的 `input` 事件走控制器的 `input`；示例按钮和“查看全部”走 `set`；“清空”清空输入框后走 `clear`。
- `app.js` 维护“正在展示的尾号”：`onCommit`、`onPending(…, 'short' | 'invalid')` 时更新并渲染（后两者显示现有的错误提示）；`'waiting'` 时保持原结果。地区位、规则变化按正在展示的尾号立即重算。
- `onCommit` 且 `manual && changed`：`dispatch({type:'clearPreferences'})`。排除数字保留。
- 离开推算页时调用 `flush()`。
- 初始尾号 `001010` 作为控制器的 `initial`。
- 统计栏四项含义不变，“规则拦截”“符合规则可用”只按中行规则统计。
- `resultsSubtitle` 的“当前显示 N 条”用过滤后的行数。
- 尾号提示条成功文字改为：`自选尾号合规，以下 N 个完整卡号均通过 Luhn 校验与中行规则。`
- “复制合规卡号”：复制当前可见行中中行合规的号码，按显示顺序；两个开关都关时含排除数字的合规号码也复制。
- “导出 CSV”：导出当前可见行，按显示顺序。
- 行列表为空时的文字：
  - `hiddenByRules` 等于全部行数：T01 的中行规则文字。
  - 否则若全部由隐藏开关挡掉且 `hiddenByExcluded > 0`：`剩余号码含排除数字，已隐藏。取消勾选「隐藏含排除数字号码」查看。`
  - 其他：`暂无符合当前条件的卡号结果。`
- 排除数字改动写入同一状态；顾问页回到该页时才重算（T06 已保证）。

## 测试

`tests/generator.test.js`：

1. 地区位 01、尾号 `001010`、偏好为 `geek01` 预设、无排除：派发位顺序 `00,18,91,26,34,42,59,67,75,83`；得分依次 `3项 100%`、`1项 88%`×2、`1项 75%`×7。
2. 同上，排除 `9`：顺序 `00,18,26,34,42,67,75,83,59,91`，后两个 `零分`；`hideExcluded` 时只剩 8 行，`hiddenByExcluded === 2`。
3. 无偏好、排除 `9`：顺序 `00,18,26,34,42,67,75,83,59,91`，`score` 全为 `null`。
4. 无偏好无排除：保持 `00,18,26,34,42,59,67,75,83,91`。
5. 地区位 64、尾号 `686866`、排除 `0,1,2,3,4,5,7,9`：10 行全部有 `excludedFound`。
6. CSV：表头、行数、得分列、含逗号和引号的说明正确转义。
7. 控制器（假定时器），`initial: '776676'`：
   - 每隔 200 ms 依次输入 `0`、`00`、`001`、`0010`、`00101`、`001010`，再等 1 秒：只提交一次，`001010`，`manual`、`changed` 为真。
   - 输入 `00101` 后等 1 秒：提交 `00101`。
   - 输入与 `current` 相同的尾号：`changed` 为假。
   - 输入后立刻 `flush()`：`manual` 为假。
   - `set`、`clear` 后行为符合上表；`abcde` 为 `invalid`。
   - `2233?8` 算 6 位。

`card-rules.test.js`：删除或改写依赖 `forbidDigit4` 的内容。

## 验收

```bash
node --test tests/*.test.js
grep -rnE "forbidDigit4|ruleForbid4" scripts index.html tests   # 应无输出
```

浏览器：

| # | 操作 | 期望 |
|---|---|---|
| 1 | 顾问页选好偏好，查看全部某尾号 | 跳转后表格按得分排序并显示偏好列；偏好未清除 |
| 2 | 手动改成另一个尾号，停 1 秒 | 偏好清空（排除数字保留），偏好列消失；顾问页回去显示“请先选择偏好” |
| 3 | 连续不停顿输入一个 6 位尾号 | 途经 5 位时不触发 |
| 4 | 输入 5 位以上后 1 秒内切到顾问页 | 偏好保留 |
| 5 | 点示例按钮、清空 | 偏好保留 |
| 6 | 添加排除数字 `4` | 出现 `4×` 标签；开关未自动勾选；含 4 的行排最后并标原因（含派发位里的 4） |
| 7 | 勾选隐藏开关 | 这些行消失，顾问页结果不受该开关影响 |
| 8 | 推算页改排除数字后回顾问页 | 顾问页重新计算；顾问页数字按钮显示排除状态 |
| 9 | 复制、导出 CSV | 与当前显示一致，CSV 有得分列 |

## 不做

1–8 位匹配表达式、结果上限、按偏好隐藏号码（SPEC 与 DECISIONS 明确不做）。

## 完成清单

- [ ] 代码改动
- [ ] 测试通过
- [ ] 浏览器验收 1–9
- [ ] 状态表已更新

## 实现记录

（实现者填写）
