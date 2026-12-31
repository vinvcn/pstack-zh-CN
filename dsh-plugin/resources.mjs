import { isAbsolute, join, relative, sep } from 'node:path'
import catalog from './dist/catalog.json' with { type: 'json' }
import books from './dist/playbooks.json' with { type: 'json' }

const names = new Set(catalog.map(item => item.directory))
const roles = ['poteto-agent', 'comment-sicko']

export function resourceGuide(dir) {
  const skills = join(dir, '..')
  return `
## dsh 本包资源索引

用 read 按下列实际地址读取所需文件。索引只用于定位，不代表已读正文。所有路径都以当前安装包为准，不去项目目录猜文件名。

- 适配说明为 ${join(dir, '../../docs/harness/dsh.md')}。
- 技能目录为 ${skills}。以下每个名称都对应 <技能目录>/<名称>/SKILL.md，包含以 principle- 开头的原则。命令前缀 zh-pstack- 不属于路径。
  ${[...names].join('、')}
- 操作手册只在 ${join(skills, 'poteto-mode/playbooks')} 下，文件名为 <名称>.md。只读代码审查与项目接手都用 investigation.md。why、unslop、architect、tdd、no-comments 均从技能目录读。每个阶段选一份手册，用户确认后转入实现时重新读取相应手册并更新待办。解释设计动机必须以历史证据为准，不能从当前代码推断动机。
  ${books.join('、')}
- 角色目录为 ${join(dir, '../../agents')}，其中有 ${roles.join('.md、')}.md。
`
}

// 只纠正本包内已知的错位引用。不替模型读取文件，也不把纠正记为已读。
export function resourceHint(dir, file) {
  if (!file || !isAbsolute(file)) return
  const base = join(dir, '../..')
  const path = relative(base, file).split(sep).join('/')
  if (!/^(skills|playbooks|principles)\//.test(path)) return
  const local = path.replace(/^skills\/(?:poteto-mode\/)?/, '')
  const match = /^(?:(playbooks|principles|agents|skills)\/)?(?:zh-pstack-)?([a-z0-9-]+)(?:\.md|\/SKILL\.md)$/.exec(local)
  if (!match) return
  const [, group, name] = match
  const principle = 'principle-' + name
  let target
  if (roles.includes(name)) target = 'agents/' + name + '.md'
  else if (names.has(name)) target = 'skills/' + name + '/SKILL.md'
  else if (group === 'principles' && names.has(principle)) target = 'skills/' + principle + '/SKILL.md'
  else if (books.includes(name)) target = 'skills/poteto-mode/playbooks/' + name + '.md'
  else if (name === 'code-review') target = 'skills/poteto-mode/playbooks/investigation.md'
  if (target && path !== target) return '路径与本包索引不符。请用 read 完整读取 ' + join(base, target)
}
