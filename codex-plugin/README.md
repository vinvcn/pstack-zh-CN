# 在 Codex 中使用 pstack 中文版

在项目中使用 Poteto 的 60 个技能、22 份操作手册、两份角色说明、指南和脚本。Codex 给每个技能加上 `pstack-zh:` 命名空间。插件不写入项目的 `.agents/skills/`，也不替换 Matt 的文件。所有入口都要显式选择。

## 安装

需要 Node.js 22.19+、Git 和支持 `codex plugin add` 的 Codex CLI。以下命令在[源码仓库](https://github.com/vinvcn/pstack-zh-CN)根目录执行。首次安装会把本地市场和插件注册到当前 Codex 配置，保留生成的市场目录。无需 npm 包或额外的 MCP 服务。

```sh
node codex-plugin/build.mjs &&
codex plugin marketplace add "$PWD/codex-plugin/dist" &&
codex plugin add pstack-zh@vinvcn-pstack
```

新开一个会话。在桌面应用的技能选择器中搜 `poteto-help`，核对来源为 `pstack-zh`。如果列表没有刷新，重启应用。CLI 和 IDE 中输入 `$` 选择带前缀的技能。例如，在对话框里发送以下任意一条。

```text
$pstack-zh:setup-pstack 检查本插件的依赖是否齐全，先别改文件。
$pstack-zh:poteto-help 我想先看到回归测试失败再修复，该怎么做？
$pstack-zh:poteto-mode 帮我修复优惠券导致免邮判断错误的问题，先复现，别改海岛规则。
$pstack-zh:teach 从报价入口追到应收金额，解释现有规则的历史依据。只读。
```

## 同时安装 Matt

| 任务 | Matt 的独立技能 | 本插件 |
| --- | --- | --- |
| 先写失败测试 | `$tdd` | `$pstack-zh:tdd` |
| 讲解代码 | `$teach` | `$pstack-zh:teach` |

不要再将本仓库的 `skills/` 单独导入同一个技能目录。原来已有独立版 pstack 时，先核对来源，避免重复加载。插件中的其他技能会从本包读取依赖，裸名称仍由原有技能提供。

若希望 CLI 当前进程只出现一方的同名入口，在目标项目目录选择下列一种启动方式。先把 `PSTACK` 改成自己的本地源码路径。每次切换都新开会话。

```sh
PSTACK="$HOME/projects/pstack-zh-CN"
choice=$(node "$PSTACK/codex-plugin/mode.mjs" poteto) && codex -c "$choice"
```

```sh
choice=$(node "$PSTACK/codex-plugin/mode.mjs" matt) && codex -c "$choice"
```

`poteto` 仅停用没有插件前缀的 `tdd` 和 `teach`，不论这些副本来自哪个仓库。其他 Matt 技能仍可用。`matt` 停用本插件的全部技能。两者都保留已停用项。脚本通过本地 `skills/list` 获取目录，只生成本次启动参数，不更改持久配置。普通启动恢复原来的选择。该功能依赖 Codex 的实验性 app-server 接口，已在 CLI 0.178.0 验证。桌面应用直接选完整名称。

## 执行边界

先确认再改动、只读调查、技能依赖查找都通过插件说明引导。是否允许写入和使用其他工具仍由 Codex 的沙箱与审批决定。没有委派权限时按单会话流程执行，不模拟独立裁判。dsh 的事件拦截、自动补试和 Cursor 专有服务不会随插件加载。角色说明用于指导受托任务，不会注册新的模型。部分脚本仍需按其说明安装各自的运行依赖。

## 验证、更新和移除

从源码仓库根目录运行 `node --test codex-plugin/*.test.mjs`。测试在临时目录中构建并使用隔离配置检查安装、技能发现和同名项，不会调用模型。

卸载并移除本地市场时运行以下命令。仅卸载 pstack 时只用第一条。

```sh
codex plugin remove pstack-zh@vinvcn-pstack
codex plugin marketplace remove vinvcn-pstack
```

构建器拒绝覆盖已有目录。更新时先保留旧市场，使用 `node codex-plugin/build.mjs "$PWD/codex-plugin/dist-next"` 输出到未使用的新目录。构建成功后按上文移除旧注册，用新路径注册市场并安装新版。核对新会话的技能列表后再决定是否保留旧目录。

[Codex 插件说明](https://developers.openai.com/plugins/build/plugins) · [Codex 技能说明](https://developers.openai.com/codex/skills/)
