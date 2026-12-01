# 开发任务

把 [SPEC.md](../SPEC.md) 的新设计分成 9 个可独立完成、独立验收的任务。编码代理按本页的流程执行即可。

## 任务与状态

| 任务 | 内容 | 依赖 | 状态 |
|---|---|---|---|
| [T01](T01-rules-defaults.md) | 中行规则默认值与固定规则 | 无 | 完成（待人工验证） |
| [T02](T02-preferences.md) | 偏好状态模块 `preferences.js` | T01 | 完成 |
| [T03](T03-scoring.md) | 评分模块 `scoring.js` | T02 | 完成 |
| [T04](T04-ranking-engine.md) | 全量排名引擎 `ranking.js` | T03 | 完成 |
| [T05](T05-scheduler.md) | 后台线程与调度 `scheduler.js` | T04 | 完成（待人工验证） |
| [T06](T06-advisor-preferences.md) | 顾问页偏好面板，切换到新计算流程 | T05 | 完成（待人工验证） |
| [T07](T07-advisor-results.md) | 顾问页结果展示，删除旧推荐逻辑 | T06 | 完成（待人工验证） |
| [T08](T08-generator.md) | 尾号推算页：评分、排除数字、两页联动 | T07 | 完成（待人工验证） |
| [T09](T09-wrap-up.md) | 卡面预览、文案、清理、文档与整体验收 | T08 | 完成（待人工验证） |

状态取值：`未开始`、`进行中`、`完成`、`完成（待人工验证）`、`阻塞`。

按编号顺序做。每个任务完成后页面都应能正常打开和使用。

## 执行流程

每次执行一个任务：

1. 读 [AGENTS.md](../../AGENTS.md) 和本页。
2. 在上表中取**编号最小**、状态不是“完成”且依赖已完成的任务。`完成（待人工验证）`视同完成。
3. 读该任务文件和它列出的 SPEC 章节；涉及界面的任务（T01、T06–T09）同时读 [DESIGN.md](../DESIGN.md)。
4. 运行 `node --test tests/*.test.js`，确认开始前全部通过。
5. 把状态改为“进行中”，按步骤实现。
6. 逐条执行“验收”。全部通过后勾选完成清单，在“实现记录”写下实际做法、偏离之处和未能验证的项目。
7. 把状态改为“完成”，提交。
8. 还有任务就回到第 2 步。

## 自行决定的边界

可以自行决定并继续，同时记到“实现记录”：

- 文档没写的实现细节（内部函数划分、样式细节、性能优化手段）。
- SPEC 没写的行为：选最简单、最容易撤销的做法。
- 任务文件与 SPEC 冲突：以 SPEC 为准。

必须停下来，把状态改为“阻塞”并向仓库所有者说明：

- 需要改变 SPEC 写明的行为。
- 需要引入第三方运行时依赖或构建步骤。
- 验收基准经独立验算确认有误（见下节），且修正会改变 SPEC 中的示例。

无法做浏览器验证时（环境里没有浏览器），完成其余部分，状态写“完成（待人工验证）”，并列出需要人工检查的步骤。

## 验收基准

`fixtures/` 里的数值由一份与产品代码无关的朴素参考实现和穷举程序算出。

| 文件 | 内容 | 用于 |
|---|---|---|
| [fixtures/compat.json](fixtures/compat.json) | 偏好两两兼容关系、两两兼容但合起来无解的组合 | T02 |
| [fixtures/cards.json](fixtures/cards.json) | 单个号码的得分与标签 | T03 |
| [fixtures/ranking.json](fixtures/ranking.json) | 11 个场景的尾号总数、前 3 名和指定尾号 | T04、T07 |

- 示例和用例统一使用地区位 `01`。只有验证“更换地区位”这类必须用到第二个地区位的行为时例外，且尽量不用 `00`（已写入的用例保留）。
- 结果对不上时，先假定实现有误。
- 只有用另一段独立的朴素代码（直接拼字符串、逐号计算）证明基准错误时才能改基准，并在实现记录写明依据。
- 不要为了让测试通过而删用例或放宽断言。

## 提交与分支

- 在功能分支 `feat/v2` 上开发（不存在就从最新 `main` 创建）。
- 每个任务一个提交（需要时可多个），提交信息用英文，前缀 `feat:`、`refactor:`、`fix:`、`test:`、`docs:`，正文写任务编号。
- 提交作者是**仓库所有者本人**（`cooljz <cooljz@users.noreply.github.com>`）；编码代理只能以 `Co-Authored-By` 出现。
- 可以推送功能分支。**不要合并到 `main`**，由仓库所有者决定。

## 模块一览（目标状态）

浏览器按此顺序用 `defer` 加载；纯逻辑模块用与 `card-rules.js` 相同的 UMD 写法，Node 里直接 `require`。

| 文件 | 全局名 | 依赖 | 任务 |
|---|---|---|---|
| `scripts/card-rules.js` | `BocCardRules` | 无 | 现有；T01、T07–T09 修改 |
| `scripts/preferences.js` | `BocPreferences` | 无 | T02 |
| `scripts/scoring.js` | `BocScoring` | 无 | T03 |
| `scripts/ranking.js` | `BocRanking` | `BocScoring`（作为参数注入） | T04 |
| `scripts/scheduler.js` | `BocScheduler` | 无（环境对象注入） | T05 |
| `scripts/generator.js` | `BocGenerator` | `BocScoring` | T08 |
| `scripts/app.js` | — | 以上全部 | T06–T09 |

`app.js` 过大时可以把渲染拆成额外的界面脚本。

## 浏览器验证方法

优先用 Playwright 写**临时脚本**（不提交到仓库，不加入项目依赖）打开 `file://…/index.html`：

- 监听 `console` 的 error 和 `pageerror`，应为零。
- 手机宽度用 375×812，开启触摸。
- 用 `localStorage.clear()` 后刷新来模拟首次打开。

## 复核结论

历次复核的结论已写入 [SPEC.md](../SPEC.md) 正文，记录见 [SPEC 第 14 节](../SPEC.md#14-待确认事项) 和 [DECISIONS.md](../DECISIONS.md)。
