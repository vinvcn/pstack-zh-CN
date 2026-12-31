import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { execFileSync } from 'node:child_process'
import { accessSync, constants, cpSync, existsSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { build, commandMapper } from './build.mjs'

const temp = mkdtempSync(join(tmpdir(), 'pstack-test-'))
after(() => rmSync(temp, { recursive: true, force: true }))
const market = join(temp, 'market place')
const dir = build(market)
const read = file => readFileSync(join(dir, file), 'utf8')
const dirs = readdirSync(join(dir, 'skills')).sort()
const raw = name => read('skills/' + name + '/SKILL.md')

test('本地市场和独立插件指向同一发行版本，不接受已有的目标目录', () => {
  const catalog = JSON.parse(readFileSync(join(market, '.agents/plugins/marketplace.json')))
  const pkg = JSON.parse(read('plugin.json'))
  assert.equal(catalog.name, 'vinvcn-pstack')
  assert.equal(pkg.name, 'pstack-zh')
  assert.equal(pkg.version, JSON.parse(readFileSync(join(import.meta.dirname, '../plugin.json'))).version)
  assert.equal(catalog.plugins[0].name, pkg.name)
  assert.equal(resolve(market, catalog.plugins[0].source.path), dir)
  assert.throws(() => build(market), /EEXIST/)
  assert.equal(JSON.parse(read('plugin.json')).name, pkg.name)
})

test('60 个显式技能保留目录名，由 Codex 添加一层命名空间', () => {
  assert.equal(dirs.length, 60)
  for (const name of dirs) {
    assert.ok(raw(name).startsWith('---\nname: ' + name + '\n'), name)
    assert.match(raw(name), /docs\/harness\/codex\.md/)
    assert.match(raw(name), /RESOURCES\.md/)
    assert.match(read('skills/' + name + '/agents/openai.yaml'), /allow_implicit_invocation: false/)
    assert.ok(read('RESOURCES.md').includes('](skills/' + name + '/SKILL.md)'))
    assert.doesNotMatch(raw(name), /\$pstack-zh:pstack-zh:/)
  }
})

test('保留同级依赖、手册、角色和可执行脚本，索引与实体一致', () => {
  const books = readdirSync(join(dir, 'skills/poteto-mode/playbooks')).filter(f => f.endsWith('.md'))
  assert.equal(books.length, 22)
  for (const file of books) assert.ok(read('RESOURCES.md').includes('](skills/poteto-mode/playbooks/' + file + ')'))
  for (const role of ['comment-sicko', 'poteto-agent']) assert.ok(read('agents/' + role + '.md'))
  for (const path of ['poteto-mode/scripts/watch-pr/watch-pr','show-me-your-work/scripts/log.sh','statechart/scripts/statechart']) {
    accessSync(join(dir, 'skills', path), constants.X_OK)
  }
  for (const item of readdirSync(dir, { recursive: true })) {
    assert.doesNotMatch(item, /(^|\/)(node_modules|\.git|\.env|\.codex|test)(\/|$)/)
    if (!item.endsWith('.md')) continue
    for (const [, href] of read(item).replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|#)/.test(href)) continue
      const target = resolve(dir, dirname(item), href.split('#')[0])
      assert.ok(!relative(dir, target).split(sep).includes('..'), item + ' ' + href)
      accessSync(target)
    }
  }
})

test('帮助、模型配置和工作流使用 Codex 语义，技能引用不串到 Matt', () => {
  for (const name of ['tdd','teach','poteto-mode']) {
    assert.ok(raw('poteto-help').includes('[`$pstack-zh:' + name + '`](../' + name + '/SKILL.md)'))
  }
  for (const name of ['setup-pstack','poteto-help','poteto-mode']) {
    assert.doesNotMatch(raw(name), /~\/\.cursor|claude-opus|\/add-plugin|\/zh-pstack-|\$tdd\b|\$teach\b/)
  }
  const guide = read('docs/harness/codex.md')
  assert.match(guide, /全新.*上下文/)
  assert.match(guide, /单会话/)
  assert.match(guide, /不得.*Matt/)
  assert.match(raw('poteto-mode'), /playbooks\/bug-fix\.md/)
  assert.match(raw('teach'), /\.\.\/how\/SKILL.md/)
  assert.match(raw('teach'), /\.\.\/why\/SKILL.md/)
  assert.match(raw('setup-pstack'), /只读/)
})

test('构建不依赖当前项目或其他平台的安装结果', () => {
  const out = join(temp, 'outside')
  execFileSync(process.execPath, [join(import.meta.dirname, 'build.mjs'), out], { cwd: temp })
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
  for (const f of files) {
    const src = join(f.parentPath, f.name)
    assert.ok(readFileSync(src).equals(readFileSync(join(out, relative(market, src)))), src)
  }
})

test('Codex 帮助不引导用户写入其他平台的模型规则', () => {
  assert.doesNotMatch(raw('poteto-help'), /为每个角色选择模型|下文的原则部分/)
  assert.match(raw('poteto-help'), /只读检查.*setup-pstack/)
})

test('仅转换独立命令，保留 URL、相对路径、文件名与外部命令', () => {
  const rewrite = commandMapper(['tdd', 'teach', 'why'])
  const paths = 'https://example.org/why ../tdd/SKILL.md /why.md /teach-more /deslop /loop'
  assert.equal(rewrite(paths), paths)
  const example = '使用 /tdd 或 /teach。'
  assert.equal(rewrite(example), '使用 $pstack-zh:tdd 或 $pstack-zh:teach。')
  assert.equal(rewrite(rewrite(example)), rewrite(example))
})

test('构建后必备依赖齐全，资源索引里的引用一一可达', () => {
  for (const name of ['tdd', 'teach', 'how', 'why', 'architect', 'no-comments', 'unslop']) {
    assert.ok(raw(name).includes('Codex 入口'))
  }
  assert.equal((read('RESOURCES.md').match(/\]\(skills\/[^/]+\/SKILL\.md\)/g) || []).length, 60)
  assert.match(read('RESOURCES.md'), /principle-laziness-protocol/)
  assert.ok(read('skills/poteto-mode/worker.md').includes('全新的上下文'))
})

test('委派前读到的工作说明和角色不回退到其他客户端，也不扩大授权', () => {
  const worker = read('skills/poteto-mode/worker.md')
  const agent = read('agents/poteto-agent.md')
  assert.doesNotMatch(worker + agent, /~\/\.cursor|claude-opus|generalPurpose|所有 PR 创建时都设为/)
  assert.match(worker, /全新的上下文窗口/)
  assert.match(worker, /只读/)
  assert.match(worker, /禁止再次委派/)
  assert.match(agent, /poteto-mode\/SKILL.md/)
  assert.match(agent, /原则索引/)
  assert.match(agent, /缺少.*停止/)
})

test('保留触发条件和宿主边界，原版指南不误标插件命令', () => {
  assert.match(raw('poteto-mode'), /必须遵守的规则/)
  assert.match(raw('poteto-mode'), /benchmark-checklist/)
  assert.doesNotMatch(read('docs/guide/01-setup.md'), /pstack-zh:setup-pstack/)
  for (const skill of ['poteto-mode','tdd','teach','how','why']) {
    assert.match(raw(skill), /最小计量单位/)
    assert.match(raw(skill), /确认前/)
    assert.match(raw(skill), /未运行/)
  }
})

test('缺入口时不留下半成品，补回 CRLF 文件后可在原路径重试', () => {
  const source = join(temp, 'source')
  const out = join(temp, 'retry')
  for (const path of ['codex-plugin', 'plugin-shared', 'skills', 'docs', 'agents', 'LICENSE', 'plugin.json']) {
    cpSync(join(import.meta.dirname, '..', path), join(source, path), {
      recursive: true,
      filter: file => !['node_modules', 'dist', 'dist-next'].includes(basename(file)),
    })
  }
  const run = () => execFileSync(process.execPath, [join(source, 'codex-plugin/build.mjs'), out], { stdio: 'pipe' })
  const skill = name => join(source, 'skills', name, 'SKILL.md')
  const crlf = name => readFileSync(skill(name), 'utf8').replace(/\r?\n/g, '\r\n')
  const tdd = crlf('tdd')
  rmSync(skill('tdd'))
  assert.throws(run, /ENOENT/)
  assert.equal(existsSync(out), false)
  writeFileSync(skill('tdd'), tdd)
  writeFileSync(skill('poteto-mode'), crlf('poteto-mode'))
  const book = join(source, 'skills/poteto-mode/playbooks/bug-fix.md')
  const original = readFileSync(book)
  rmSync(book)
  assert.throws(run, /22 份操作手册/)
  assert.equal(existsSync(out), false)
  writeFileSync(book, original)
  run()
  const installed = join(out, 'plugins/pstack-zh/skills')
  assert.equal(readdirSync(installed).filter(name => existsSync(join(installed, name, 'SKILL.md'))).length, 60)
  assert.match(readFileSync(join(installed, 'poteto-mode/SKILL.md'), 'utf8'), /benchmark-checklist/)
})
