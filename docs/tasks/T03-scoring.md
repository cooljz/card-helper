# T03 · 评分模块 `scoring.js`

## 目标

实现单个号码的评分与标签。顾问页的全量计算和推算页都用它，是评分规则的**唯一实现**。

## 前置

T02。

## 参考

SPEC 4.2–4.8、6.1、9；DECISIONS D1–D5、D10、D15、D27。

## 改动范围

新增 `scripts/scoring.js`、`tests/scoring.test.js`。

## 接口

UMD，浏览器全局名 `BocScoring`。**工厂函数必须自包含**：不引用工厂外部的任何变量（T05 会用 `factory.toString()` 把它送进后台线程）。包装代码把工厂挂到导出对象上：

```js
(function (root, factory) {
  const api = factory();
  api.factory = factory;
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BocScoring = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // ...
  return { compileScorer, decodeKey, scoreCard, formatPercent, formatScore };
});
```

`preferences` 的结构见 T02；缺省字段按未选处理。

| 函数 | 返回 |
|---|---|
| `compileScorer(preferences, excluded)` | `{ degreeCount, matchesTemplate(d), scoreDigits(d) }`。`d` 是长度 8、元素 0–9 的数组或 TypedArray（卡号第 9–16 位） |
| `decodeKey(key)` | `{ zero, hits, degreeSum }` |
| `scoreCard(cardNumber16, preferences, excluded)` | `{ zero, excludedFound, missingSubstring, hits, degreeSum, degreeCount, key, tags }` |
| `formatPercent(degreeSum, degreeCount)` | `degreeCount === 0` 时 `null`，否则 `Math.round(degreeSum * 100 / (8 * degreeCount))` |
| `formatScore(score, degreeCount, options)` | `score` 为 `{zero, hits, degreeSum}`。零分返回 `'零分'`；否则 `'2项 100%'`；`options.compact` 为真时 `'2项100%'`；没有程度型项时 `'2项'` |

字段说明：

- `degreeCount`：已选程度型项目数（偏好数字、单项重复、顺子、回文），0–4。
- `degreeSum`：各程度型项目分子之和，分母都是 8。
- `matchesTemplate(d)`：是否匹配所选模板（不看零分）；没选模板返回 `false`。
- `excludedFound`：号码后 8 位里出现的排除数字，升序。
- `missingSubstring`：选了子串且后 8 位不含它。
- `tags`：字符串数组，顺序固定。

### 单卡比较键

```text
key = 零分 ? 0 : 1 + hits * 100 + degreeSum
```

键越大越好，直接比较整数即可。零分时 `scoreCard` 返回 `hits: 0`、`degreeSum: 0`，`degreeCount` 照常，`tags` 照常计算。

### 各项规则

| 项 | 达标数 +1 | 分子（程度型） | 标签（仅匹配到时） |
|---|---|---|---|
| 偏好数字 | 8 位全是偏好数字 | 偏好数字个数 | 个数 ≥1：`${个数}位偏好数字` |
| 单项重复 | — | 某一数字最多出现次数；选了偏好数字时只看偏好数字 | 次数 ≥2：`5个6`；并列按数字升序用 `、` 连接 |
| 连号 n | 任意数字连续 ≥ n | — | 达标：`三连`/`四连`/`五连` |
| 模板 | 匹配 | — | 匹配：模板名 |
| 顺子 | 最长 ≥3 | 最长长度，<3 记 0 | ≥3：`顺子4` |
| 回文 | 最长 ≥4 | 最长长度，<4 记 0；片段内数字全相同不算 | ≥4：`回文6` |

未匹配的项**不产生任何标签**，`tags` 可能是空数组。标签顺序：偏好数字、单项重复、连号、模板、顺子、回文。子串和排除数字没有标签。

模板匹配：相同字母同数字、不同字母不同数字；长度 8 的模板匹配整串，短模板匹配任意连续位置。顺子：连续按 +1 或 −1，9 与 0 不相接。

### 性能

`scoreDigits` 会被调用约 2000 万次：不分配对象、数组或字符串，不用正则。模板在 `compileScorer` 里预编译成每个偏移位置的“相等对 / 不等对”。`compileScorer` 之后修改传入的 `preferences` 不应影响已编译结果。

## 测试

1. [fixtures/cards.json](fixtures/cards.json) 全部用例。卡号用 `'22330001' + digits` 构造（评分不校验 Luhn）。逐一断言 `zero`、`hits`、`degreeSum`、`degreeCount`、`key`、`tags.join(' · ') === tags`、`formatScore(...) === scoreText`。
2. 取 10000 个固定种子的随机 8 位串和若干偏好组合：`scoreDigits(d) === scoreCard(...).key`。
3. `formatPercent(7, 1) === 88`，`formatPercent(6, 2) === 38`，`formatPercent(0, 0) === null`；`formatScore` 的四种形式。
4. 自包含检查：`new Function('return (' + BocScoring.factory.toString() + ')')()()` 能运行并对一个用例给出相同结果。

## 验收

```bash
node --test tests/*.test.js
```

## 不做

尾号聚合与排名（T04）、界面。

## 完成清单

- [x] 模块与导出
- [x] 测试 1–4 通过
- [x] 状态表已更新

## 实现记录

- `scoreDigits` 只用预先分配的缓冲区和数字运算；模板预编译为每个偏移的“相等对 / 不等对”。标签在 `buildTags` 里单独生成，只有 `scoreCard` 使用。
- 除任务要求外，10000 个随机串同时与测试内独立的字符串朴素实现对拍。
- 验证：`node --test tests/*.test.js` 36 项通过（`cards.json` 全部一致）。本任务无界面改动。
