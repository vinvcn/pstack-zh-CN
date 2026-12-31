import { executionChecks, guide, writeResources } from '../plugin-shared/build.mjs'
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parse } from 'yaml'
import { commandMapper, prefix } from './commands.mjs'

const source = join(import.meta.dirname, '..')
const dist = join(import.meta.dirname, 'dist')
const directories = readdirSync(join(source, 'skills'), { withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
if (directories.length !== 60 || directories.some(dir => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(dir))) {
  throw new Error('请核对 60 个 pstack 技能目录和名称')
}
const rewrite = commandMapper(directories)
const catalog = []
rmSync(dist, { recursive: true, force: true })
for (const folder of ['skills', 'agents', 'docs']) {
  cpSync(join(source, folder), join(dist, folder), {
    recursive: true,
    filter: path => !['node_modules', 'test', '.DS_Store'].includes(basename(path)) &&
      !path.endsWith('.log') && !path.endsWith('.test.ts'),
  })
}

for (const relative of readdirSync(dist, { recursive: true })) {
  if (!relative.endsWith('.md')) continue
  const file = join(dist, relative)
  // 这几份说明位于源码树的其他目录。安装后用包的 README 和中文版的 Benny 文档。
  const original = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  const path = relative.replaceAll('\\', '/')
  let adapted = original
  if (path.startsWith('docs/guide/')) adapted = guide(original)
  else if (!path.startsWith('docs/harness/')) adapted = rewrite(original)
  const text = adapted
    .replaceAll('](../../README.md)', '](../../../README.md)')
    .replaceAll('](../../dsh-plugin/README.md)', '](../../../README.md)')
    .replaceAll('](../../automations/benny/', '](https://github.com/vinvcn/pstack-zh-CN/blob/main/automations/benny/')
  writeFileSync(file, text)
}

const books = writeResources(dist, directories, 'dsh', '/' + prefix)
writeFileSync(join(dist, 'playbooks.json'), JSON.stringify(books, null, 2) + '\n')

for (const directory of directories) {
  const file = join(dist, 'skills', directory, 'SKILL.md')
  const text = readFileSync(file, 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)
  if (!match) throw new Error(file + ' 缺少 frontmatter')
  const data = parse(match[1])
  if (data.name !== directory || !data.description?.trim()) {
    throw new Error(file + ' 的 name 或 description 无效')
  }
  const name = prefix + directory
  let header = match[0].replace(/^name: .+$/m, 'name: ' + name)
  if (header === match[0]) throw new Error(file + ' 命令名改写失败')
  const note = '\n> 当前环境是 DeepSeek Harness（dsh）。先阅读 [dsh 适配说明](../../docs/harness/dsh.md)，再按当前环境支持的能力执行本技能。\n'
  let body = text.slice(match[0].length)
  if (directory === 'setup-pstack') {
    data.description = '只读核对 dsh 的可用能力、当前会话的模型选择与本包依赖。'
    header = header.replace(/^description: .+$/m, 'description: ' + data.description)
    body = '\n' + readFileSync(join(import.meta.dirname, 'setup.md'), 'utf8')
  } else if (directory === 'poteto-mode') {
    const rules = /^## 自主执行[\s\S]*?(?=^## 撰写回复)/m
    if (!rules.test(body)) throw Error('找不到 Poteto 执行和委派说明')
    body = body.replace(rules, '## 子智能体\n\n按本包适配说明和本次 dsh 执行顺序派发。使用全新的上下文窗口，遵守用户限制和宿主的权限。其他客户端的模型和控制工具仅供参考。可用 /zh-pstack-setup-pstack 检查当前会话的能力。\n\n')
  } else if (directory === 'poteto-help') {
    const selection = body.match(/^## 选择技能$[\s\S]*?(?=^以下内容不属于 pstack。)/m)
    if (!selection) throw new Error('poteto-help 缺少技能选择表')
    const help = readFileSync(join(import.meta.dirname, 'help.md'), 'utf8')
      .replaceAll('](../skills/', '](../')
      .replaceAll('](../docs/', '](../../docs/')
      .replaceAll('](./README.md)', '](../../../README.md)')
    body = '\n' + help + '\n' + selection[0].replace('为每个角色选择模型并设置推理预算', '只读检查 dsh 会话能力和本包依赖')
  }
  writeFileSync(file, header + note + executionChecks(directory) + body)
  catalog.push({
    directory, name, description: data.description,
    invocation: {
      modelInvocable: data['disable-model-invocation'] !== true,
      userInvocable: data['user-invocable'] !== false,
    },
  })
}
writeFileSync(join(dist, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n')
console.log('已打包 ' + catalog.length + ' 个 pstack 技能')
