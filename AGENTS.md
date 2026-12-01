# AGENTS.md

给在本仓库工作的编码代理。

## 项目

中国银行 × B站 2233 联名万事达借记卡（BIN `223300`）的选号策略顾问与尾号推算器。静态网页，无构建、无运行时依赖，界面与文档用简体中文。

## 先读

| 文档 | 内容 |
|---|---|
| [docs/SPEC.md](docs/SPEC.md) | 产品行为的**唯一依据** |
| [docs/DESIGN.md](docs/DESIGN.md) | 视觉与界面设计；改界面前必读 |
| [docs/REGION-CODES.md](docs/REGION-CODES.md) | 地区位参考清单（仓库所有者维护） |
| [docs/tasks/README.md](docs/tasks/README.md) | **开发任务与执行流程**；做开发时从这里开始 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 现状代码与目标架构 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 决策原因与已废弃方案 |
| [docs/brainstorm-strategy-advisor.md](docs/brainstorm-strategy-advisor.md) | 原始设计稿，**历史参考**；与 SPEC 冲突时以 SPEC 为准 |

**当前状态：SPEC 中的新设计尚未实现。** 代码仍是旧行为（见 ARCHITECTURE 第 2–5 节、SPEC 第 11 节）。

## 运行与测试

```bash
python3 -m http.server 8080            # 或直接打开 index.html
node --test tests/*.test.js
```

## 代码约定

- `scripts/card-rules.js` 及新增的核心模块只放纯逻辑，不访问 DOM；保持浏览器与 Node 通用。
- DOM 操作只在界面脚本中；用 `textContent` 写入动态内容。
- 两空格缩进、单引号、语句末尾分号，沿用现有风格。
- 不设计需要与单击区分的双击交互（会拖慢单击响应）。
- 不引入框架、打包器或第三方依赖，除非得到明确同意。
- 保持直接打开 `index.html` 可用（注意 `file://` 对 Worker 的限制，见 ARCHITECTURE 10.5）。

## 领域不变量

- 卡号 16 位：`223300` + 地区位 2 位 + 系统派发位 + 自选尾号（末位为 Luhn 校验位）。
- 6 位尾号对应 10 个号码，5 位对应 100 个；两类不混合排名。
- 中行尾号规则只作用于自选尾号；偏好评分作用于第 9–16 位。
- 预设和偏好操作不得修改中行规则。
- 全部本地计算，不发任何网络请求，不上传输入。
- 卡号分段配色含义固定；唯一例外是推算页含排除数字的号码整号显示为灰色。
- 系统不自动取消任何偏好模式；只有偏好数字与排除数字互相覆盖。

## 工作方式

- 开发按 [docs/tasks/README.md](docs/tasks/README.md) 的流程逐个任务进行，在功能分支上提交，不直接合并到 `main`。
- 改行为时同步更新 SPEC / ARCHITECTURE / README 和测试。
- 文档与示例里的卡号、命中数必须用代码验算过。
- 文档与测试示例统一使用北京的地区位 `01`，不用其他地区作例子。
- 不要恢复 DECISIONS 第 2 节中废弃的方案。
