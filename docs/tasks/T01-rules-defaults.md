# T01 · 中行规则默认值与固定规则

## 目标

让现有页面的中行规则符合 SPEC 2.2：3 连规则固定、顺子默认不限、没有检测范围、合规开关默认开启、预设不改规则。

## 前置

无。

## 参考

SPEC 2.2、11（B1）；DECISIONS D19、D20、D25、D26。

## 改动范围

`scripts/card-rules.js`、`scripts/app.js`、`index.html`、`styles/main.css`、`tests/card-rules.test.js`

## 步骤

### `card-rules.js`

1. `DEFAULT_RULES` 改为 `{ forbidSequential: false, minSequentialRun: 4, forbidDigit4: false }`。`forbidDigit4` 留到 T08 删除。
2. `checkSegmentRules` 总是检查 3 个及以上连续相同数字（阈值是模块内常量 3），忽略传入的 `forbidConsecutiveIdentical`、`minIdenticalRun`。
3. `evaluateCard` 只检查自选尾号：删除 `ruleScope` 分支，返回值删除 `passedTailOnlyRules`、`tailViolations`。
4. **必须同时改旧推荐逻辑**：删除 `recommendStrategies` 里 `if (cfg.ruleScope !== 'tail-only') { … }` 整块（否则该字段变成 `undefined` 后这段会对整个第 9–16 位过滤）；删除 `generateCandidateTails` 里的 `ruleScope` 覆盖。

### `index.html`

5. `#ruleIdentical` 复选框所在行换成说明文字：`<p class="rule-note">固定规则：自选尾号不能出现 3 个及以上连续相同数字（如 <code>000</code>、<code>888</code>）。</p>`。
6. `#ruleSequentialSelect` 默认选中 `value="0"`（不限制顺子）。
7. 删除 `#ruleScopeSelect` 所在行。
8. `#showOnlyCompliant` 默认 `checked`。
9. 页尾“顺子号限制”一条改为：中行默认不限制顺子；如遇限制可在规则面板调整。

### `app.js`

10. 删除对 `ruleIdentical`、`ruleScopeSelect` 的引用。`getRuleOptions()` 只返回 `{ forbidSequential, minSequentialRun, forbidDigit4 }`（下拉为 0 时 `forbidSequential: false`、`minSequentialRun: 4`）。
11. `PRESETS` 删除 `seqRule`，`applyPreset` 不再写任何规则控件。
12. `renderInputTailAlert`：
    - 删除 `filteredOutCount > 0` 分支（规则只查尾号后不会再出现“尾号合规但部分号码被拦截”）。
    - 尾号违规时文字改为：`自选尾号本身触发规则拦截：<原因>。取消勾选「仅显示完全合规的卡号」可查看明细。`
13. 推算页结果因合规开关被全部隐藏时，`#emptyState` 里写：`当前尾号触发中行规则，所有号码已隐藏。取消勾选「仅显示完全合规的卡号」查看明细。` 其他空状态仍写原文字（每次渲染都要设置文字，避免残留）。

## 测试

- 删除用例 `strict tail-and-assigned scope catches …`（功能已删除）。
- 新增：
  - `DEFAULT_RULES` 的三个字段值，且没有 `ruleScope`、`forbidConsecutiveIdentical`。
  - `checkSegmentRules('000123', { forbidConsecutiveIdentical: false }).passed === false`。
  - `checkSegmentRules('123456').passed === true`；传 `{ forbidSequential: true, minSequentialRun: 4 }` 时为 `false`。
  - `generateCandidates({ mode: 'tail6', region: '01', tail: '123456' })` 的 `compliantCount === 10`；`tail: '000123'` 时为 `0`。
- 其余旧用例保留，应全部通过。

## 验收

```bash
node --test tests/*.test.js
grep -rnE "ruleScope|ruleIdentical|forbidConsecutiveIdentical|seqRule" scripts index.html   # 应无输出
```

浏览器：

| 操作 | 期望 |
|---|---|
| 打开页面、展开规则面板 | 顺子为“不限制顺子”；合规开关已勾选；无检测范围下拉；3 连只有文字 |
| 顺子改为“禁止 3 位及以上”，再点任一场景预设 | 顺子选择保持不变 |
| 推算页输入 `000123` | 表格为空并显示第 13 步文字 |
| 取消勾选合规开关 | 出现 10 行，标记“规则拦截”并有原因 |
| 推算页输入 `123456` | 10 行均合规 |

## 不做

偏好模型、评分、排除数字名单。

## 完成清单

- [x] 代码改动
- [x] 测试通过
- [x] 浏览器验收
- [x] 状态表已更新

## 实现记录

- 分支：按仓库所有者要求另用 `feat/v2-claude`（`feat/v2` 被其他测试代理占用，本实现未查看也未改动它）。
- 按步骤 1–13 实现。3 连阈值为 `card-rules.js` 内常量 `MIN_IDENTICAL_RUN`。空状态文字通过 `#emptyState p` 每次渲染时设置。
- `getRuleOptions()` 在下拉为 0 时返回 `minSequentialRun: 4`。
- 验证：`node --test tests/*.test.js` 19 项通过；grep 无输出；Playwright（Chromium，`file://`）逐条跑过验收表 5 项，控制台无错误。
