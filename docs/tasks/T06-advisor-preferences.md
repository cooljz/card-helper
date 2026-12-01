# T06 · 顾问页偏好面板，切换到新计算流程

## 目标

偏好改由 `BocPreferences` 管理并持久化，顾问页改用 `BocScheduler` + `BocRanking` 计算。结果区本任务只做**最简列表**（名次、尾号、最佳号码），完整卡片在 T07。

## 前置

T05。

## 参考

SPEC 3、4、5、8；DESIGN 2、6.2；DECISIONS D11、D32、D33；ARCHITECTURE 3、4。

## 改动范围

`index.html`、`styles/main.css`、`scripts/app.js`

## 页面结构

| 元素 | 要求 |
|---|---|
| 预设按钮 | 三个，按顺序：`lucky86`“🍀 吉利86”、`geek01`“💻 0/1 极客复合”、`sub520`“💝 520 纪念子串”；删除 `lucky67`、`straight`。高亮由 `activePreset(state)` 决定 |
| `#advisorRegionInput`、下拉 | 保留 |
| 数字区标题 | “1. 你偏爱哪些数字？” |
| `#cardHeadBtn` | 新增“沿用卡头”按钮，放在数字区；生效时带 `active`、`aria-pressed="true"` |
| `#digitPicker .digit-btn` | 偏好带 `active`；排除带 `excluded`（灰色实底，样式见 DESIGN 6.2，**不加划线或 `×`**）。`aria-label` 写明状态 |
| `#clearDigitsBtn` | 保留，只清偏好数字 |
| 数字区说明 | “左键偏好，右键排除（触摸设备可长按），再次操作取消。偏好数字在后 8 位出现越多排名越靠前。” |
| `styles/main.css` 变量 | 增加 `--excluded: #64748b`、`--excluded-bg: #e2e8f0` |
| `#patSingleRepeat` | 新增“单项重复” |
| `#patIdentical`、`#patIdenticalLen` | 文字“连号”；选项 3、4、5：三连及以上、四连及以上、五连及以上 |
| `#patTemplate`、`#patTemplateType`、`#patTemplateInput` | “组合重复”。下拉为 `TEMPLATES` 八项加 `custom`（自定义）；仅选自定义时显示输入框（`maxlength=8`）和提示 `#patTemplateHint` |
| `#patSequential`、`#patPalindrome` | 文字“顺子”“对称回文（如 7667、0110）” |
| `#patSubstring`、`#patSubstringInput` | “必含子串”，`maxlength=8` |
| 删除 | `#patDensity`、`#patMotif`、`#patMotifType`、`#runAdvisorBtn` |

`#showOnlyCompliant` 所在行加类 `generator-only`，只在推算页显示。`#ruleForbid4` 暂时保留（T08 删除），同样加 `generator-only`；它对顾问页**没有影响**。

## 行为

### 状态

- 启动：`state = deserialize(读取 localStorage['boc2233.state'])`。
- 唯一修改入口 `dispatch(action)`：`reduce` → 保存 → 按状态重绘控件 → `refreshAdvisor()`。
- 读写 `localStorage` 都包在 `try/catch`；失败时仅内存生效。
- 地区位两个输入框都走 `setRegion`。

### 控件

| 操作 | 动作 |
|---|---|
| 数字左键（触摸为轻触） | `toggleDigit` |
| 数字右键（`contextmenu`，阻止默认菜单） | `toggleExcluded` |
| 数字长按 500 毫秒（仅触摸、手写笔） | `toggleExcluded` |
| 复选框开关 | 对应 `setFlag` / `setIdentical` / `setTemplate` / `setSubstring`；复选框的勾选状态始终由状态决定 |
| 连号长度下拉 | 勾选时 `setIdentical`；未勾选时改下拉即勾选 |
| 模板下拉 | 选常用模板即 `setTemplate`（并勾选）；选“自定义”显示输入框，输入合法前不改状态 |
| 自定义模板输入 | 停止输入 1 秒或失焦时 `setTemplate`；非法时置空并显示“需 4–8 个字母” |
| 子串输入 | 只留数字；停止输入 1 秒或失焦时 `setSubstring`（并勾选）。取消勾选时 `setSubstring('')`，输入框文字保留，重新勾选时再应用 |
| 预设、沿用卡头、清空数字 | `applyPreset`、`toggleCardHead`、`clearDigits` |

任何控件都不得为了消除冲突而改动其他偏好。

不绑定任何双击行为，单击立即生效。

**长按与右键**：长按只是触摸设备上的可选交互，鼠标按住不触发。Android 长按同时会触发 `contextmenu`，抬手后还会有 `click`。一次长按只能切换一次：记录最近一次 `pointerType`（键盘操作时重置），触摸时由计时器处理、忽略 `contextmenu`，并吞掉随后的 `click`；移动超过 10 px、`pointercancel`、提前抬手时取消计时。

数字按钮样式加 `user-select: none; -webkit-touch-callout: none; touch-action: manipulation`。

重绘控件时，不要覆盖正在输入、尚未提交的输入框。预设改变了子串 / 模板时，要同步到输入框并取消其待提交计时。

### 计算

```text
refreshAdvisor():
  若当前不在顾问页：什么都不做
  若地区位不足 2 位：scheduler.request(null)，提示“请输入 2 位地区位”
  否则若没有偏好：scheduler.request(null)，提示“请先选择偏好（偏好数字、排列模式或必含子串）”
  否则若 findConflicts(preferences, excluded) 非空：scheduler.request(null)，提示“无可用组合，请更改偏好”
  否则：scheduler.request({ region, preferences, excluded, rules })
```

- `dispatch`、规则控件变化、切换到顾问页时调用。输入没变时调度器自己忽略。
- 切到推算页不取消计算。`setSort5` 不触发重算（输入里没有 `sort5`）。
- 推算页上改地区位、规则时不启动顾问计算，回到顾问页时才算。
- `createRunner` 用 Worker runner，`createFallbackRunner` 用本地 runner；环境没有 `Worker` 时直接用本地 runner。

### 最简结果列表

- `waiting`、`computing`：显示“计算中…（百分比）”。
- `provisional`：列表上方标“临时排名”和百分比；`finalReady` 或当前列表有更新时显示一个按钮调用 `applyLatest()`。
- 列表每行：`#名次`、尾号、最佳号码（沿用 `buildSegmentedCardCell`，派发位长度 = 8 − 尾号长度）。5 位子标签按 `state.sort5` 取列表。
- 卡面预览取当前列表第一项。
- 提示文字显示在 `#advisorEmptyState`，此时列表和卡面预览清空。
- 删除 `app.js` 里的 `PRESETS`、`applyPreset`、`getSelectedDigits`、`runAdvisor`、`formatPoolSummary` 和旧结果渲染。`card-rules.js` 里的旧推荐函数本任务不删。

## 验收

```bash
node --test tests/*.test.js
grep -nE "recommendStrategies|patDensity|runAdvisor" scripts/app.js index.html   # 应无输出
```

浏览器（`file://`）：

| # | 操作 | 期望 |
|---|---|---|
| 1 | 清空存储后打开 | “吉利86”高亮（偏好 6、8，单项重复，四连及以上），地区位 01；6 位第 1 为 `668686`（`2233 0001 6666 8686`，同分 3 个），5 位第 1 为 `88688`（`2233 0001 6888 8688`） |
| 2 | 点“0/1 极客复合” | 6 位第 1 为 `001010`（`2233 0001 0000 1010`），5 位第 1 为 `00101` |
| 3 | 单击未选的 `2`，再单击一次 | `2` 立即变偏好，再变未选 |
| 4 | 右键偏好中的 `0`，再右键一次；右键 `1` 后单击 `1` | `0` 变灰色排除，再变未选且不恢复偏好；`1` 先变灰色排除，再变偏好 |
| 5 | 手机模拟：长按偏好中的数字，再长按一次；桌面用鼠标按住数字超过 500 毫秒后松开 | 每次长按只切换一次排除，不弹系统菜单；鼠标按住按普通单击处理 |
| 6 | 点“沿用卡头”（地区位 01），再把地区位改为 00 | 先偏好 0、1、2、3，排除 4–9；改后偏好 0、2、3，排除 1、4–9 |
| 7 | 清空存储后勾选回文（单项重复、连号默认已勾选），再选 `ABCDABCD` | 单项重复、连号、回文、组合重复都保持勾选，显示“无可用组合，请更改偏好”，不计算；取消 `ABCDABCD` 后恢复结果 |
| 8 | 清空存储后子串输入 `520`，等结果出现再右键 `2` | 子串与排除都保留，显示“无可用组合，请更改偏好” |
| 9 | 刷新页面 | 偏好、排除、地区位恢复；规则设置回默认 |
| 10 | 在存储里写入 `{"v":2}` 后刷新 | 回到首次打开状态，控制台无错误 |
| 11 | 清掉所有偏好 | 出现“请先选择偏好…”，不计算 |
| 12 | 地区位删到 1 位 | 出现“请输入 2 位地区位” |
| 13 | 1 秒内连续点 5 个数字 | 只启动一次计算 |
| 14 | 计算进行中点击其他控件 | 立即响应 |
| 15 | 点任一预设 | 规则面板的值不变 |

推算页行为本任务应与之前一致。

## 不做

完整结果卡片、加载更多、提示条文案（T07）；推算页改动（T08）。

## 完成清单

- [x] 代码改动
- [x] 测试通过
- [x] 浏览器验收 1–15
- [x] 状态表已更新

## 实现记录

- `dispatch` 为唯一状态修改入口。文本框用 `delayedCommit`（1 秒或失焦，仅在用户编辑过时提交）；按住“必含子串 / 组合重复”复选框时阻止默认的焦点转移，避免失焦提交与点击切换相互抵消。
- 输入框过滤跳过输入法组合阶段（`compositionend` 后再过滤）。
- 选“自定义”且框内已有合法模板时立即应用；已保存的非常用模板在刷新后回填到自定义框。
- 增加全局 `[hidden] { display: none !important }`（多个组件设置了 `display`），窄屏工作区列改为 `minmax(0, 1fr)`。
- 验证：`node --test` 68 项通过；grep 无输出。Playwright（Chromium，`file://`）跑过验收 1–15：1–4、6–12、15 按期望；5 用 CDP 触摸事件模拟长按（每次只切换一次）与桌面按住鼠标（按单击处理）；13 通过统计 Worker 构造次数为 1；14 计算中点击在 0.1 秒内响应；控制台无错误。
- 未验证：真机上的长按与系统菜单。
