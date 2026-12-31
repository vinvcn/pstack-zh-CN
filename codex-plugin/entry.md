# Poteto 模式

复述目标和最小改动。用户指定先确认时只做只读调查，列出未定事项后停下。确认后重新读取相应手册，按步骤列计划。先确认未提交的内容，保留用户改动。根据[适配说明](../../docs/harness/codex.md)决定是否可以委派。按任务选择以下路径。

| 任务 | 先读手册 | 依赖和验收 |
| --- | --- | --- |
| 修缺陷 | [bug-fix](playbooks/bug-fix.md) | 先实际复现，读 [why](../why/SKILL.md) 追因。有廉价测试时读 [tdd](../tdd/SKILL.md)，先看到针对该问题的失败，再改实现。重跑复现步骤与相关测试。 |
| 新功能 | [feature](playbooks/feature.md) | 读 [architect](../architect/SKILL.md)，比较备选结构，记录四项吞吐量检查点，验证兼容性与边界。 |
| 重构 | [refactoring](playbooks/refactoring.md) | 用可执行检查锁定原行为。跨函数先读 [architect](../architect/SKILL.md)。改后回放基线，核对返回值、报错顺序和调用者。 |
| 只读评审 | [investigation](playbooks/investigation.md) | 读 [no-comments](../no-comments/SKILL.md)，只检查、不改代码。先复现，按影响排序，给出位置、输入、预期、实测和是否建议合并。 |
| 接手项目 | [investigation](playbooks/investigation.md) | 读 [how](../how/SKILL.md) 和 [why](../why/SKILL.md)。从入口追踪实际行为，按历史说明动机。资料没写的理由明确标为未知。 |

其他任务在[索引](../../RESOURCES.md)里选择相应手册和技能。遇到设计争议读 interrogate，需要并行方案时读 arena，按权限与能力处理。读 [unslop](../unslop/SKILL.md) 润色结果。需要写文档时读 technical-writing。列出实际影响决策的原则及依据。所有路径相对于本技能目录。

## 子智能体

按本包适配说明委派，使用全新的上下文窗口。不自行指定其他平台的角色模型或读取其他客户端的配置。以下规则提及的控制工具、评估和操作手册仅在宿主支持且用户授权时适用。未完成的检查要明确说明。
