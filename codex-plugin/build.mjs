import { cpSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = import.meta.dirname
const source = dirname(here)
const plugin = 'pstack-zh'
const text = path => readFileSync(path, 'utf8')
const template = name => text(join(here, name + '.md'))
const json = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n')

// 只改写独立命令，不触碰磁盘路径、URL、外部命令和文件扩展名。
export function commandMapper(names) {
  const pattern = new RegExp('(?<![A-Za-z0-9_./~}:=-])/(' + names.join('|') +
    ')(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9])', 'g')
  return value => value.replace(pattern, (_, name) => '$' + plugin + ':' + name)
}

function adapt(name, original) {
  const match = /^(---\n[\s\S]*?\n---\n)([\s\S]*)$/.exec(original)
  if (!match || !match[1].includes('\nname: ' + name + '\n')) throw Error('技能名称不一致 ' + name)
  let [, header, body] = match
  if (name === 'poteto-mode') {
    const principles = body.match(/^## 原则（Principles）[\s\S]*?(?=^## 自主执行)/m)
    if (!principles) throw Error('找不到 Poteto 原则索引')
    body = template('entry') + '\n' + principles[0]
  } else if (name === 'poteto-help') {
    const table = body.match(/^\| 用户想做的事 \| 技能 \|[\s\S]*?(?=^$)/m)
    if (!table) throw Error('找不到技能选择表')
    body = template('help') + '\n\n' + table[0]
      .replace('为每个角色选择模型并设置推理预算', '只读检查插件依赖和会话能力')
  } else if (name === 'setup-pstack') {
    header = '---\nname: setup-pstack\ndescription: 只读核对 Codex 插件资源、可用能力和技能选择方式。\ndisable-model-invocation: true\n---\n'
    body = template('setup')
  } else if (name === 'teach') {
    body = '本包依赖为 [how](../how/SKILL.md) 和 [why](../why/SKILL.md)。\n' + body
  }
  const note = '> Codex 入口。先完整阅读[适配说明](../../docs/harness/codex.md)，按[本包索引](../../RESOURCES.md)加载依赖。文中的 Cursor 工具、委派、权限和外部操作都按适配说明处理。'
  return header + '\n' + note + '\n\n' + body.trim() + '\n'
}

function copyAsset(path) {
  if (['node_modules', 'test', '.DS_Store', '.git'].includes(basename(path)) || /\.(log|test\.ts)$/.test(path)) return false
  if (basename(path).startsWith('.')) return false
  const stat = lstatSync(path)
  if (stat.isSymbolicLink()) throw Error('不打包符号链接 ' + path)
  return stat.isDirectory() || /\.(md|ts|sh|json|yaml|lean|lock|jpg|tsv)$/.test(path) ||
    ['LICENSE', 'statechart', 'watch-pr'].includes(basename(path))
}

export function build(destination) {
  const market = resolve(destination)
  const root = join(market, 'plugins', plugin)
  const asset = path => join(root, path)
  const manifest = JSON.parse(text(join(source, 'plugin.json')))
  const names = readdirSync(join(source, 'skills'), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  if (!names.length || names.some(name => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))) throw Error('无效技能目录')
  const rewrite = commandMapper(names)
  if (names.length !== 60) throw Error('请核对 60 个技能是否完整')
  for (const folder of ['skills', 'agents', 'docs']) {
    if (market.startsWith(join(source, folder) + '/')) throw Error('请在资源目录外构建')
  }
  mkdirSync(market)
  mkdirSync(root, { recursive: true })
  for (const path of ['skills', 'agents', 'docs/guide', 'docs/harness/claude-code.md', 'LICENSE']) {
    cpSync(join(source, path), asset(path), { recursive: true, filter: copyAsset })
  }
  for (const file of readdirSync(root, { recursive: true })) {
    if (!file.endsWith('.md')) continue
    const skill = /^skills\/([^/]+)\/SKILL\.md$/.exec(file.replaceAll('\\', '/'))
    const content = text(asset(file))
    const body = skill ? adapt(skill[1], content) : content
    writeFileSync(asset(file), rewrite(body).replaceAll('](../../automations/benny/',
      '](https://github.com/vinvcn/pstack-zh-CN/blob/main/automations/benny/'))
  }
  // 子会话在读取适配说明前就会看到工作说明和角色，不能保留 Cursor 的查找和授权规则。
  writeFileSync(asset('skills/poteto-mode/worker.md'), template('worker'))
  writeFileSync(asset('agents/poteto-agent.md'), template('poteto-agent'))
  const setup = asset('skills/setup-pstack/agents/openai.yaml')
  writeFileSync(setup, 'interface:\n  display_name: pstack · setup-pstack\n  short_description: 只读检查 Codex 插件与当前会话能力\npolicy:\n  allow_implicit_invocation: false\n')
  const playbooks = 'skills/poteto-mode/playbooks'
  const books = readdirSync(asset(playbooks)).filter(f => f.endsWith('.md')).sort()
  if (books.length !== 22) throw Error('请核对 22 份操作手册是否完整')
  const index = ['# Codex 本包资源', '', '所有路径相对于本索引。根据需要打开文件阅读正文。', '',
    '[适配说明](docs/harness/codex.md) · [工作说明](skills/poteto-mode/worker.md) · [主执行角色](agents/poteto-agent.md) · [注释审查角色](agents/comment-sicko.md)',
    '', '## 技能', '', ...names.map(n => '- [$' + plugin + ':' + n + '](skills/' + n + '/SKILL.md)'),
    '', '## 操作手册', '', ...books.map(f => '- [' + f.slice(0, -3) + '](' + playbooks + '/' + f + ')'), '']
  writeFileSync(asset('RESOURCES.md'), index.join('\n'))
  writeFileSync(asset('docs/harness/codex.md'), template('adapter'))
  writeFileSync(asset('README.md'), template('README'))
  const repo = 'https://github.com/vinvcn/pstack-zh-CN'
  json(asset('plugin.json'), { ...manifest, name: plugin, homepage: repo, repository: repo })
  const catalog = join(market, '.agents/plugins')
  mkdirSync(catalog, { recursive: true })
  json(join(catalog, 'marketplace.json'), {
    name: 'vinvcn-pstack', interface: { displayName: 'pstack 简体中文版' },
    plugins: [{ name: plugin, source: { source: 'local', path: './plugins/' + plugin },
      policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' }],
  })
  return root
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(build(process.argv[2] ?? join(here, 'dist')))
}
