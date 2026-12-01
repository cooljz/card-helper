# T04 · 全量排名引擎 `ranking.js`

## 目标

给定地区位、偏好、排除数字和中行规则，检查**全部合法尾号**，得到 6 位、5 位（两种排序）的排名。可分步执行，中途能取临时结果。

## 前置

T03。

## 参考

SPEC 2.1、2.2、4.7、4.8、6.2、7、8.1；DECISIONS D6、D7、D18、D29；ARCHITECTURE 10。

## 改动范围

新增 `scripts/ranking.js`、`tests/ranking.test.js`、`tests/bench-ranking.js`。

## 接口

UMD，浏览器全局名 `BocRanking`。写法与 T03 相同（导出带 `factory`，工厂自包含），但工厂接收评分模块作参数：

```js
const api = factory(Scoring);   // Node: require('./scoring.js')；浏览器: root.BocScoring
api.factory = factory;
```

```js
const job = BocRanking.createJob({
  region: '01',                 // 恰好 2 位数字，否则抛错
  preferences,                  // 见 T02
  excluded: [],
  rules: { forbidSequential: false, minSequentialRun: 4 },
});
job.total;                      // 100000（5 位尾号的外层循环数）
job.done;                       // 已处理的个数
job.step(count);                // 再处理 count 个；全部完成返回 true
job.results(limit);             // 当前结果，可在任意时刻调用
```

`results(limit)`：

```js
{
  degreeCount: 1,
  templateMatched: true,        // 没选模板时 null
  tail6:      { total: 963090, items: [] },
  tail5best:  { total: 97200,  items: [] },
  tail5group: { total: 97200,  items: [] },
}
```

- `total`：当前参与排名的尾号数。
- `items`：按名次取前 `min(limit, total)` 个。
- `templateMatched`：已检查的号码（尾号通过中行规则且不含排除数字）中是否有任意一个匹配模板，不看是否零分。

每个 `item`（返回普通对象）：

```js
{
  rank: 1, tied: 1, tail: '668686', cardCount: 10,
  bestCard: '2233000166668686',            // 同为最佳时取派发位最小者
  best: { zero: false, hits: 3, degreeSum: 8 },
  bestCount: 1,                            // 与最佳同分的号码数
  sumHits: 12, sumDegree: 64,              // 全组合计，零分号码计 0
  distribution: [                          // 仅 6 位：按得分从高到低
    { zero: false, hits: 3, degreeSum: 8, count: 1 },
  ],
}
```

## 尾号过滤

按顺序：

1. 尾号含 3 个及以上连续相同数字 → 丢弃。
2. `forbidSequential` 且尾号含长度 ≥ `minSequentialRun` 的顺子 → 丢弃。
3. 尾号含排除数字 → 丢弃。
4. 该尾号的号码**全部零分** → 不列出（涵盖“整组都含排除数字”和“整组都不含子串”）。得分全是 0 项的尾号不丢弃。

规则 1、2 只看尾号，结果必须与 `BocCardRules.checkSegmentRules` 一致。

## 排名

单卡键见 T03，越大越好。

| 列表 | 依次比较（都是大者优先） |
|---|---|
| `tail6` | 10 个号码的键降序排列后逐个比较 |
| `tail5best` | 最佳键；最佳同分个数；`sumHits`；`sumDegree` |
| `tail5group` | `sumHits`；`sumDegree`；最佳键 |

以上全部相同则并列：同一 `rank`，按尾号字符串升序，下一名次跳号。`tied` 是并列组的大小（单独时为 1）。临时结果里的 `rank`、`tied`、`total` 只统计已处理的尾号。

5 位尾号的卡数固定 100，比较合计值等同比较均值。

## 建议算法

只需一重外层循环遍历 5 位尾号 `s0…s4`（卡号第 12–16 位）：

```text
D     = [0,2,4,6,8,1,3,5,7,9]     // 乘 2 后数位和
INV_D = [0,5,1,6,2,7,3,8,4,9]
fixed = 15 + D[r0] + r1 + s0 + D[s1] + s2 + D[s3] + s4     // 15 是 223300 的加权和
for d9 in 0..9:
  for d10 in 0..9:
    x   = (fixed + D[d9] + d10) % 10
    d11 = INV_D[(10 - x) % 10]
    后 8 位 = d9 d10 d11 s0 s1 s2 s3 s4
```

- 这 100 个号码就是该 5 位尾号的全部号码。
- 按 `d11` 分成 10 组，每组 10 个号码正好是 6 位尾号 `d11 + s` 的全部号码。每个 `d11 + s` 还要单独过一遍尾号过滤。
- 5 位尾号被过滤时，对应的 6 位尾号必然也被过滤，可整个跳过。
- 按 `d9`、`d10` 升序遍历时，第一个达到最高键的号码就是 `bestCard`。
- 每处理完一个 `s`，它涉及的尾号分值即为最终值。

数据结构建议：

- 用按尾号数值索引的 TypedArray 保存聚合值（6 位的 10 个排序键约 20 MB，可接受），不要保存约百万个对象。
- 把比较依据编码成一两个安全整数（卡键 < 1024，6 位的 5 个键可放进一个 Number；用乘法，不用位运算），按编码值分组：只需对**组**排序，组数远少于尾号数。
- 循环内不分配字符串和对象。

## 性能

`tests/bench-ranking.js`（不是 `.test.js`，不进测试命令）依次对 `ranking.json` 的 S1、S2、S7、S8 以及下面的重负载场景做完整计算，打印每个场景的计算耗时和 `results(20)` 耗时：

```js
{ region: '01', preferences: { digits: ['0','1','2','3','5','6','7','8','9'],
  singleRepeat: true, straight: true, palindrome: true, identical: 4, template: 'ABAB', substring: '' },
  excluded: [] }
```

目标（开发机上的 Node）：每个场景计算 ≤ 8 秒，`results(20)` ≤ 200 毫秒。超过 10 秒就继续优化。把实测值写进实现记录。性能不写成会随机器波动而失败的断言。

## 测试

1. [fixtures/ranking.json](fixtures/ranking.json) 全部 11 个场景。对每个场景完整计算后取 `results(20000)`（足以覆盖基准里最靠后的指定尾号）：
   - `degreeCount`、`total6`、`total5`、`templateMatched`（基准里没有该字段时应为 `null`）。
   - `tail6.top`、`tail5best.top`、`tail5group.top` 与返回的前几项逐字段一致（只比较基准里出现的字段）。
   - `named` 里的尾号：按 `tail` 查找后比较；`{ "listed": false }` 表示列表中不存在。
   - `bestTags` 用 `BocScoring.scoreCard(bestCard, …).tags.join(' · ')` 核对。
   - 场景之间复用计算结果，避免重复计算。
2. S1 中 `best.hits >= 2` 的尾号数：6 位 245，5 位 333。
3. 中行规则：偏好只选数字 `6`、地区位 `01`——禁 4 位顺子时 `total6 = 959158`、`total5 = 96932`；禁 3 位顺子时 `904728`、`92728`。
4. 分步一致：S4 用 `step(777)` 循环与一次 `step(100000)` 结果深度相等。
5. 临时结果：只 `step(5000)` 后，所有 5 位尾号数值都 < 5000，`items.length <= limit`，名次从 1 开始且并列规则成立。
6. 抽查一致性：S1 的前 3 名，用 `BocCardRules.generateCandidates` 生成号码、`scoreCard` 逐个评分，聚合结果与 `distribution`、`bestCount`、`sumHits`、`sumDegree` 一致。
7. 自包含检查：仿 T03 测试 4，用两个工厂的 `toString()` 重建引擎，跑 S4 结果相同。

## 验收

```bash
node --test tests/*.test.js
node tests/bench-ranking.js
```

## 不做

线程、防抖、界面。

## 完成清单

- [x] 模块与导出
- [x] 测试 1–7 通过
- [x] 基准测试结果记入实现记录
- [x] 状态表已更新

## 实现记录

- 实际做法：新增自包含 UMD 模块 `scripts/ranking.js`（导出 `BocRanking` 及 `factory`）、`tests/ranking.test.js`、`tests/bench-ranking.js`。使用 TypedArray 存储 6 位（1,000,000）与 5 位（100,000）聚合值，`results` 按最高单卡键分桶后仅对必要桶排序，循环内零字符串与对象分配。
- 基准测试实测（Node v18.20.4）：
  - S1：compute=725ms, results(20)=100ms
  - S2：compute=810ms, results(20)=79ms
  - S7：compute=987ms, results(20)=70ms
  - S8：compute=652ms, results(20)=83ms
  - 重负载场景：compute=1899ms, results(20)=61ms
