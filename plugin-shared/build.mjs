// 两个安装包只在构建时共用这些适配规则，不依赖对方的安装目录。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const template = name => readFileSync(new URL(name + '.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const checks = template('checks')
const checkedSkills = new Set(['poteto-mode', 'tdd', 'teach', 'how', 'why'])

export function executionChecks(name) {
  return checkedSkills.has(name) ? '\n' + checks + '\n' : ''
}

export function commandMapper(names, prefix) {
  const alternatives = [...names].sort((a, b) => b.length - a.length).join('|')
  const command = new RegExp(
    '(?<![A-Za-z0-9_./~}:=-])/(' + alternatives + ')(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9])', 'g',
  )
  return text => text.replace(command, (_, skill) => prefix + skill)
}

export function guide(text) {
  return '> 这份原版指南介绍 Cursor。这里的命令、模型和配置路径只适用于 Cursor。当前插件请按本包 README 安装和使用。\n\n' + text
}

export function writeResources(root, names, adapter, prefix) {
  const host = adapter === 'codex' ? 'Codex' : 'dsh'
  const render = name => template(name).replaceAll('{{host}}', host).replaceAll('{{adapter}}', adapter)
  const write = (path, data) => writeFileSync(join(root, path), data)
  write('skills/poteto-mode/worker.md', render('worker'))
  write('agents/poteto-agent.md', render('poteto-agent'))
  const comments = 'agents/comment-sicko.md'
  const role = readFileSync(join(root, comments), 'utf8').replaceAll('\r\n', '\n')
  write(comments, role.replace('# 删注释狂魔', '# 删注释狂魔\n\n只读评审时，下文所有删除和修改要求仅用于提出建议。不得改动文件。仅在用户明确授权清理时才执行删除。'))
  const playbooks = 'skills/poteto-mode/playbooks'
  const books = readdirSync(join(root, playbooks)).filter(f => f.endsWith('.md')).sort()
  if (books.length !== 22) throw Error('请核对 22 份操作手册是否完整')
  const index = ['# ' + host + ' 本包资源', '', '所有路径相对于本索引。根据需要打开文件阅读正文。', '',
    '[适配说明](docs/harness/' + adapter + '.md) · [工作说明](skills/poteto-mode/worker.md) · [主执行角色](agents/poteto-agent.md) · [注释审查角色](agents/comment-sicko.md)',
    '', '## 技能', '', ...names.map(n => '- [' + prefix + n + '](skills/' + n + '/SKILL.md)'),
    '', '## 操作手册', '', ...books.map(f => '- [' + f.slice(0, -3) + '](' + playbooks + '/' + f + ')'), '']
  write('RESOURCES.md', index.join('\n'))
  return books.map(file => file.slice(0, -3))
}
