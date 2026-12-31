# pstack 中文版 dsh 插件

将 Poteto 的 pstack 工程技能集注册到 DeepSeek Harness（dsh），共 60 个技能。用 `/zh-pstack-poteto-mode` 开始任务，用 `/zh-pstack-poteto-help` 选择技能。已有 [Matt 中文版](https://github.com/vinvcn/mattpocock-skills-zh-CN)时，可以保留两套安装，[启动时选择一套](#选择和切换工作流)。

## 30 秒安装

在已安装 Node.js、npm 和 dsh 的环境中，从中文版仓库根目录执行以下命令。使用本地包，无需先向 npm 发布。

```sh
cd dsh-plugin
npm ci
npm pack
dsh plugin --profile web add "$PWD/vinvcn-dsh-pstack-zh-$(node -p "require('./package.json').version").tgz"
dsh --profile web --dump-config | grep 'id: pstack-zh'
```

只装了 pstack 时，运行 `dsh web`。两套都装了，先按下一节选择工作流。选择 Poteto 后，新建会话并试试下面的问题。

```text
/zh-pstack-how 这个项目从哪里读取用户设置？
```

要从 web 配置移除插件，请运行 `dsh plugin --profile web remove @vinvcn/dsh-pstack-zh`。

## 选择和切换工作流

**先选你希望怎样推进这次任务。** 两套插件都能做工程任务。以下是一个选择起点。

| 目的 | Matt | Poteto（pstack） |
| --- | --- | --- |
| 推进一项改动 | 用 `/zh-ask-matt` 选择下一步，自己决定何时写规格、拆分任务或开始实现 | 用 `/zh-pstack-poteto-mode` 给出目标和验收条件，让它选择操作手册、组织调查并验证结果 |
| 学习 | `/zh-teach` 围绕学习目标逐步安排课程并记录进度 | `/zh-pstack-teach` 结合代码和历史，讲清这项实现怎么工作、为何这样设计 |
| 先写失败测试 | `/zh-tdd` 先和你确定要测试的公开接口，再逐步实现行为 | `/zh-pstack-tdd` 针对有明确测试路径的缺陷，先写最小回归测试，再修复和复验 |

例如，学习如何为结算系统设计测试，可以用 Matt。要追溯线上订单为什么多收了运费，并拿到修复前后的证据，可以用 Poteto。

### 同时安装，按次启用

只需要一套时，直接安装所选插件即可。以下命令适用于**同一个 dsh 配置已经安装并启用两套插件**的情况。前缀区分同名命令，但直接启动时两套插件都能向模型提供技能。通过 dsh 的 `--patch` 选一套，另一套在该进程中不注册技能，既不出现在命令菜单里，也不会被模型自动调用。

从实际安装的 web 配置中找到补丁目录。在同一终端切回项目后启动。

```sh
modules=$(dsh plugin --profile web root) && modes="$modules/@vinvcn/dsh-pstack-zh/modes"
```

**选 Matt**，新建会话后输入 `/zh-ask-matt`。

```sh
dsh web --patch "$modes/matt.yml"
```

**选 Poteto**，新建会话后输入 `/zh-pstack-poteto-help`。

```sh
dsh web --patch "$modes/poteto.yml"
```

在命令菜单中搜索 `tdd`。选 Matt 时两者中应只显示 `/zh-tdd`，选 Poteto 时应只显示 `/zh-pstack-tdd`。`teach` 同理。选错模式时先切换，直接输入未加载的命令可能会被当成普通文本。

### 切换与交接

1. 记下目标、已确认的决策、改动文件、验证结果和待办事项。
2. 停止当前 dsh 进程，用另一个配置启动，**新建会话**。只交接上述事实，别把另一套技能的指令带进来。
3. 用所选插件的入口继续。退出后直接运行 `dsh web`，会恢复原有加载方式，无需卸载或修改用户配置。

启动选择只影响该进程中的两个插件。原来的会话历史、项目文件和项目指令仍然共享。另行放在项目或用户技能目录里的副本不受这些配置控制。不要同时传入两个补丁，否则两套都会停用。

命令行使用相同的补丁。先确认 `headless` 配置也安装了两套插件。切换时省略 `--session-id`，避免恢复另一套工作流的上下文。

```sh
modules=$(dsh plugin --profile headless root) && modes="$modules/@vinvcn/dsh-pstack-zh/modes"
dsh headless --patch "$modes/poteto.yml" '/zh-pstack-how 运费从哪里读取？'
```

## 中文帮助与依赖定位

想先问用法，可以输入以下命令。

```text
/zh-pstack-poteto-help 我想先写一个会失败的单元测试，再修复缺陷。该用哪个技能？先别改文件。
```

本次帮助只允许查询说明和记录待办。另行发送推荐的 `/zh-pstack-tdd` 命令后，智能体通常会修改测试和生产代码。命令、链接文字和示例均使用本包的 `/zh-pstack-` 前缀。

帮助与 Poteto 主入口在加载时附带本包的技能、手册和角色索引。误把技能当作手册等常见错误会得到正确的包内路径。仍要用 `read` 成功读取正文，目录列表和路径提示不能替代阅读。

## 输出上限与续跑

显式调用本包技能或按 Poteto 规则派发子任务后，如果模型请求因输出上限而被截断，插件会让 dsh 丢弃该次不完整输出，从已经记录的工具结果继续。每个会话每步最多补试一次，每轮最多两次。补试可能增加模型用量，不提升额度，不修改用户配置。取消、网络错误和上下文空间不足交给 dsh 处理。

子任务达到输出上限时，主会话应先核对工作树和已完成的结果。需要重新派发时缩小范围，不能把中断的任务计为通过。若主会话仍以 `max-tokens` 结束，请在原会话中要求先核对已完成步骤，再缩小任务范围。使用 headless 时保留原项目、配置与会话 ID。例如在同一项目中运行

```sh
modules=$(dsh plugin --profile headless root) && modes="$modules/@vinvcn/dsh-pstack-zh/modes"
dsh headless --patch "$modes/poteto.yml" --session-id "$session_id" '先检查待办、git status 和已有执行结果。不要重复已经完成的写入。只继续下一个最小步骤。'
```

`session_id` 取自上次运行的 `session` 事件。自动化应核对结束状态，按顺序保存可见的 `text` 事件，不能只依赖 `final` 中的文本。

## 确认与只读任务

需要先讨论时，在调用命令的同一条消息中写「等我确认再改」或「在我答复之前不要改文件」。这时只查阅文件、列待办和提问，不运行命令、不派发。确认后可回复「确认执行。具体要求……」或「现在可以实现。」并写清允许改动的范围。只想看失败测试时要明确说明，测试失败后应停下。

这项额外检查只识别部分明确的中文表达，不能判断任意自然语言中的批准范围。严格只读时请同时启用宿主的只读权限。调用 `/zh-pstack-setup-pstack` 时只核对插件与会话能力，不修改持久配置。

## Poteto 会话中的工作流检查

使用 `/zh-pstack-poteto-mode` 后，dsh 按当前会话记录核对委派与工作区操作。恢复同一会话会延续检查。切换其他工作流时请新建会话。普通聊天、仅引用命令或直接调用其他技能不会启用这些检查。

- 主会话用 `read` 读取操作手册，用 `todo_write` 建立待办，再通过 `subagent` 派发。只读调查要记录吞吐量检查点。派发时在角色路径后单独写一行「只读任务」。调查期间主会话和这些子任务都不能用文件工具修改文件，包括注释和临时文件。开发功能派发前还需读取 `architect` 并列出四项吞吐量待办。工具缺失时说明限制。
- 修复缺陷、开发功能和重构时，主会话负责规划与复验。项目修改交给全新子会话。子会话先读 `worker.md` 与指定角色说明，普通执行角色还需读 `poteto-mode/SKILL.md`。步骤缺失时按工具提示补齐，禁止改用 shell 代写。
- 文件工具只允许写入会话启动目录内的普通路径。请从项目根目录启动。验证优先用标准输入和内存。需要临时文件时，主会话使用本次分配的 `.scratch/poteto-<UUID>/`，结束前只清理自己创建的内容。若首次写入临时文件时还没有 `.scratch`，清空后可用 `rmdir .scratch` 移除空目录。保留原有目录。仍有残留时插件最多提醒一次，不会代删文件。任务中断后请检查该目录。
- 这些检查依据 dsh 的会话、文件操作和工具事件。Bash 只检查常见的临时目录命令和重定向，无法覆盖任意脚本、外部进程或强制中断。请保留 dsh 沙箱和权限审批。插件不会提高会话权限，也不能替代对实现和验证结果的复核。

## 关于这个包

`npm test` 会重新构建并核对公开命令、调用权限和资源。`npm pack` 会在打包前自动执行这些检查。构建脚本只更新本目录的 `dist/`，不修改上游布局的中文源文件。修改技能后重新打包安装即可。

- `name` 和内部斜杠命令在构建时加上 `zh-pstack-` 前缀。技能目录保留原名，方便读取操作手册、参考文档和脚本。
- 保留 59 个 User-invoked 技能的显式调用限制。`/zh-pstack-setup-pstack` 同时允许模型按任务调用。Benny 自动化包不注册为 dsh 命令。
- 使用 dsh 本身提供的工具与模型。插件附带角色说明，不会自动安装 Cursor 的专有服务。模型设置、脚本依赖与功能边界见[适配说明](https://github.com/vinvcn/pstack-zh-CN/blob/main/docs/harness/dsh.md)。安装包内也可离线阅读 `dist/docs/harness/dsh.md`。
- 中文版来源为 [vinvcn/pstack-zh-CN](https://github.com/vinvcn/pstack-zh-CN)。本包独立于 Matt 插件，采用 [MIT 许可](./LICENSE)。
