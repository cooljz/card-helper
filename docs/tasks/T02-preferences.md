# T02 · 偏好状态模块 `preferences.js`

## 目标

用一个纯函数模块承载偏好、排除数字、预设、冲突检测和持久化格式。本任务**不改界面**。

## 前置

T01。

## 参考

SPEC 4、5；DECISIONS D11–D13、D16、D22、D28、D31–D33。

## 改动范围

新增 `scripts/preferences.js`、`tests/preferences.test.js`。

## 接口

UMD 写法同 `card-rules.js`，浏览器全局名 `BocPreferences`。不访问 DOM、`localStorage`，不依赖其他模块。

### 数据

```js
state = {
  region: '01',              // 0–2 位数字字符串
  preferences: {
    digits: [],              // 升序、不重复的单字符数字
    singleRepeat: false,
    straight: false,
    palindrome: false,
    identical: null,         // null | 3 | 4 | 5
    template: null,          // null | /^[A-Z]{4,8}$/
    substring: '',           // /^\d{0,8}$/
  },
  excluded: [],              // 升序、不重复
  cardHead: false,           // “沿用卡头”是否生效
  sort5: 'best',             // 'best' | 'group'
}
```

任何时刻成立的不变量：

1. `preferences.digits` 与 `excluded` 无交集。
2. `cardHead` 为真且 `region` 为 2 位时，`digits`、`excluded` 等于卡头推导结果。

偏好之间、子串与排除数字之间**允许冲突**：状态原样保存，由 `findConflicts` 检测，任何动作都不得为消除冲突而修改其他字段。

### 导出

| 名称 | 说明 |
|---|---|
| `TEMPLATES` | `['ABAB','AABB','ABCABC','ABCDABCD','ABABABAB','AABBAABB','ABABCDCD','AABBCCDD']` |
| `PRESETS` | 见下表，按顺序为 `lucky86`、`geek01`、`sub520` |
| `emptyPreferences()` | 全空的 `preferences` |
| `createDefaultState()` | 地区位 `01` + `lucky86` 预设，`excluded: []`、`cardHead: false`、`sort5: 'best'` |
| `hasPreferences(preferences)` | 任一偏好项非空返回 `true`；与排除数字无关 |
| `normalizeTemplate(text)` | 转大写后匹配 `/^[A-Z]{4,8}$/` 返回字符串，否则 `null` |
| `activePreset(state)` | `preferences` 与某预设完全相同时返回其键，否则 `null` |
| `reduce(state, action)` | 返回新状态，**不修改入参** |
| `isCompatible(a, b)` | 两个结构项能否在同一组 8 位数字里同时成立 |
| `isSatisfiable(preferences)` | 所选连号、模板、顺子、回文、子串能否**同时**成立（不考虑排除数字和单项重复；没选时为 `true`） |
| `findConflicts(preferences, excluded)` | 返回冲突对数组 `[{a, b}]`，无冲突为 `[]` |
| `serialize(state)` / `deserialize(text)` | 持久化格式 |

结构项写法：`{kind:'identical', n:4}`、`{kind:'template', t:'ABAB'}`、`{kind:'straight'}`、`{kind:'palindrome'}`、`{kind:'substring', s:'520'}`；`findConflicts` 里另用 `{kind:'excluded', digit:'5'}`。

`findConflicts` 的内容：所选结构项两两 `isCompatible` 为 `false` 的组合；子串含某个排除数字时，每个这样的数字给一对 `{a: 子串项, b: 排除项}`。偏好数字不参与。

### 预设

只列非空字段。

| 键 | 内容 |
|---|---|
| `lucky86` | `digits ['6','8']`、`singleRepeat true`、`identical 4` |
| `geek01` | `digits ['0','1']`、`identical 4`、`template 'ABAB'` |
| `sub520` | `digits ['7']`、`identical 4`、`substring '520'` |

### 动作

| 动作 | 效果 |
|---|---|
| `{type:'toggleDigit', digit}` | 已是偏好则移除；否则加入偏好，若在排除名单中先解除 |
| `{type:'toggleExcluded', digit}` | 已排除则解除（不恢复任何旧偏好）；否则加入排除名单，并从偏好数字移除 |
| `{type:'clearDigits'}` | `digits=[]`，`cardHead=false`，排除名单不变 |
| `{type:'addExcluded', digits:'45'}` | 把每个数字加入排除名单并从偏好数字移除；已排除的保持排除，忽略非数字 |
| `{type:'removeExcluded', digit}` | 解除；本来没有时返回原状态 |
| `{type:'setFlag', key, value}` | `key` 为 `singleRepeat`、`straight`、`palindrome` |
| `{type:'setIdentical', value}` | `null`、3、4、5 |
| `{type:'setTemplate', value}` | 经 `normalizeTemplate`，非法值视为 `null` |
| `{type:'setSubstring', value}` | 去掉非数字、截到 8 位；不动排除名单 |
| `{type:'applyPreset', preset}` | `preferences` 整体替换为预设；预设的偏好数字解除排除，其他排除保留；`cardHead=false` |
| `{type:'toggleCardHead'}` | 已生效则置 `false`（名单保留）；否则在 `region` 为 2 位时推导并置 `true`；未满 2 位时不变 |
| `{type:'setRegion', region}` | 保存（只留数字、最多 2 位）；`cardHead` 生效且满 2 位时重新推导 |
| `{type:'setSort5', value}` | `'best'` 或 `'group'` |
| `{type:'clearPreferences'}` | `preferences` 置空，`cardHead=false`，排除名单保留 |

数字类动作使 `digits` 或 `excluded` 发生变化时置 `cardHead=false`。模式和子串类动作只改自己的字段，不影响 `cardHead`。未知动作或非法参数返回原状态。

**卡头推导**：`head = '223300' + region`；`digits` = head 中出现的数字；`excluded` = 其余数字；其他偏好保留。

### 兼容判定

- 单项重复不是结构项，不参与冲突检测，可与任何偏好同时存在。
- 其余各项按“是否存在满足两者的 8 位数字串”判定：
  - 连号 n：某处连续 n 位相同。
  - 模板：相同字母同数字、不同字母不同数字；8 位模板占满整串，短模板在任意连续位置。
  - 顺子：某处连续 3 位按 +1 或 −1 变化，9 与 0 不相接。
  - 回文：某处长度 ≥4 的回文，且该片段内数字不全相同。
  - 子串：某处包含该串。

不能靠遍历 1 亿个串实现。建议做法：每个结构项列出它的所有“摆放方式”，每种摆放是一组约束（位置相等、位置不等、固定值、相邻差 ±1）；对各项各取一种摆放，用回溯给 8 个位置赋值，赋值时立即检查约束。回文的“不全相同”可写成“片段内某个指定位置与起点不等”，逐个位置尝试。实现方式不限。

要求：`compat.json` 全部用例合计运行时间 < 2 秒。

### 持久化格式

`serialize` 输出 `JSON.stringify({ v: 1, region, preferences, excluded, cardHead, sort5 })`。

`deserialize(text)`：文本为 `null`、解析失败、`v !== 1`、任一字段类型或取值非法、或违反不变量 1 时，丢弃记录并返回 `createDefaultState()`，**不做格式兼容或迁移**；`cardHead` 为真时按卡头重新推导。有效但偏好为空、或含冲突偏好的记录原样返回。

浏览器存储键名固定为 `boc2233.state`（读写由 T06 实现）。

## 测试

`tests/preferences.test.js` 至少覆盖：

1. [fixtures/compat.json](fixtures/compat.json) 的每个 `pairs`：`isCompatible(a, b)` 与 `isCompatible(b, a)` 都等于 `compatible`。
2. 每个 `jointOnly`：其中两两 `isCompatible` 为 `true`，合成 `preferences` 后 `isSatisfiable` 为 `false`。
3. 单项重复不产生冲突：`singleRepeat` 分别搭配 `ABCDABCD`、`AABBCCDD`、`ABABCDCD` 时 `findConflicts` 为 `[]`。
4. 动作序列（从空偏好开始，地区位 `01`）：

| 起始 | 动作 | 结果 |
|---|---|---|
| digits 6,8 | `toggleExcluded 6` | digits `['8']`，excluded `['6']` |
| 上一步之后 | `toggleExcluded 6` | digits `['8']`，excluded `[]`（6 不恢复为偏好） |
| excluded 5 | `toggleDigit 5` | digits `['5']`，excluded `[]` |
| digits 6 | `toggleDigit 6` | digits `[]` |
| digits 5、excluded 4 | `addExcluded '45'` | digits `[]`，excluded `['4','5']` |
| substring `520` | `toggleExcluded 2` | substring `'520'`，excluded `['2']`，`findConflicts` 非空 |
| excluded 5 | `setSubstring '520'` | excluded `['5']`，substring `'520'`，`findConflicts` 非空 |
| identical 4、palindrome、singleRepeat、straight | `setTemplate 'ABCDABCD'` | 其他字段全部保留；`findConflicts` 里模板分别与连号、回文成对，不与顺子、单项重复成对 |
| template `ABCABC` | `setIdentical 5` | 两项都保留，`findConflicts` 非空 |
| template `AABBCCDD` | `setFlag straight true` | 两项都保留，`findConflicts` 非空 |
| excluded 0,5；substring `99` | `applyPreset 'geek01'` | `preferences` 等于预设（子串清空）；excluded `['5']` |
| excluded 5 | `applyPreset 'sub520'` | excluded `['5']`，`findConflicts` 非空 |
| region `01` | `toggleCardHead` | digits `0,1,2,3`，excluded `4,5,6,7,8,9`，cardHead `true` |
| cardHead 生效 | `setRegion '0'` | digits、excluded 不变，region `'0'` |
| region `00`，cardHead 生效 | `setRegion '01'` | digits 由 `0,2,3` 变为 `0,1,2,3`，excluded `4,5,6,7,8,9` |
| cardHead 生效 | `removeExcluded` 任一已排除数字 | cardHead `false`，其余名单保留 |
| cardHead 生效 | `setFlag straight true` | cardHead 仍为 `true` |
| region `0` | `toggleCardHead` | 状态不变 |
| 任意偏好 + excluded 4 | `clearPreferences` | `hasPreferences` 为 `false`，excluded `['4']` |

5. 不可变性：对 `Object.freeze` 过（深冻结）的状态执行各动作不报错。
6. `deserialize(serialize(s))` 深等于 `s`（含一个带冲突偏好的状态）；`null`、`'x'`、`'{"v":2}'`、digits 与 excluded 重叠 → 默认状态；空偏好记录原样返回。
7. 三个预设的 `findConflicts(预设, [])` 为空；`activePreset(createDefaultState()) === 'lucky86'`。

另测：`compat.json` 每个 `jointOnly` 合成的 `preferences`，`findConflicts` 为空。

## 验收

```bash
node --test tests/*.test.js
```

## 不做

界面、`localStorage` 读写、评分。

## 完成清单

- [x] 模块与导出
- [x] 测试 1–7 通过
- [x] 状态表已更新

## 实现记录

- 兼容判定：每个结构项列出全部摆放方式（位置相等 / 不等 / 固定值 / 相邻差 ±1），选择摆放时用并查集提前排除矛盾，再对 8 个位置回溯赋值。`compat.json` 的 77 对与 4 组 `jointOnly` 全部一致，耗时远小于 2 秒。
- `clearDigits`、`clearPreferences`、`setRegion` 等在没有任何变化时返回原状态对象。
- `normalizeTemplate` 先按 ASCII 字母校验再转大写，避免个别非 ASCII 字符转大写后混入。
- 验证：`node --test tests/*.test.js` 30 项通过。本任务无界面改动。
