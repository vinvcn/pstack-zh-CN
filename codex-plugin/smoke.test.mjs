// 使用真实本地 Codex，只查询技能目录，不开始对话或发送模型请求。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { list, selection } from './mode.mjs'
import { test } from 'node:test'
import { build } from './build.mjs'

test('隔离安装、同名技能并存、按路径停用、移除和重装', async t => {
  const home = mkdtempSync(join(tmpdir(), 'pstack-codex-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, 'project')
  const env = { PATH: process.env.PATH, HOME: home, CODEX_HOME: join(home, '.codex') }
  const options = { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] }
  mkdirSync(env.CODEX_HOME)
  mkdirSync(cwd)
  execFileSync('git', ['init', '-q'], options)
  const codex = (...args) => execFileSync('codex', args, { ...options, timeout: 15000 })
  const market = join(home, 'local market')
  const bundle = build(market)
  const id = 'pstack-zh@vinvcn-pstack'
  const names = ['tdd', 'teach']
  const originals = names.map(name => {
    const dir = join(cwd, '.agents', 'skills', name)
    mkdirSync(dir, { recursive: true })
    const path = join(dir, 'SKILL.md')
    const content = '---\nname: ' + name + '\ndescription: 现有项目技能\n---\n'
    writeFileSync(path, content)
    return { name, path, content }
  })
  codex('plugin', 'marketplace', 'add', market)
  codex('plugin', 'add', id)
  const both = await list(options)
  const installed = both.filter(s => s.pluginId === id && s.enabled)
  assert.equal(installed.length, 60)
  for (const { name, path } of originals) {
    assert.ok(both.some(s => s.enabled && s.name === name && s.path === path))
    const entry = installed.find(s => s.name === 'pstack-zh:' + name)
    assert.ok(entry && entry.path !== path)
    assert.ok(readFileSync(entry.path).equals(readFileSync(join(bundle, 'skills', name, 'SKILL.md'))))
    assert.equal(relative(cwd, entry.path).startsWith('..'), true)
  }
  const onlyMatt = await list(options, ['-c', selection(both, 'matt')])
  assert.equal(onlyMatt.filter(s => s.enabled && s.pluginId === id).length, 0)
  assert.equal(onlyMatt.filter(s => s.enabled && names.includes(s.name)).length, 2)
  const onlyPoteto = await list(options, ['-c', selection(both, 'poteto')])
  assert.equal(onlyPoteto.filter(s => s.enabled && names.includes(s.name)).length, 0)
  assert.equal(onlyPoteto.filter(s => s.enabled && s.pluginId === id).length, 60)
  codex('plugin', 'remove', id)
  const remaining = await list(options)
  assert.ok(!remaining.some(s => s.enabled && s.pluginId === id))
  for (const { path, content } of originals) assert.equal(readFileSync(path, 'utf8'), content)
  codex('plugin', 'add', id)
  assert.equal((await list(options)).filter(s => s.enabled && s.pluginId === id).length, 60)
})

test('按次选择保留原停用项和其他插件，不按任意后缀匹配', () => {
  const rows = [
    { pluginId: 'pstack-zh@vinvcn-pstack', enabled: true, name: 'pstack-zh:tdd', path: '/poteto' },
    { enabled: true, name: 'tdd', path: '/local copy' },
    { enabled: false, name: 'other', path: '/disabled' },
    { pluginId: 'other@market', enabled: true, name: 'other:tdd', path: '/other' },
  ]
  const override = selection(rows, 'poteto')
  assert.match(override, /local copy/)
  assert.match(override, /disabled/)
  assert.doesNotMatch(override, /poteto|other/)
  assert.throws(() => selection(rows, 'unknown'))
  assert.throws(() => selection([], 'matt'))
})
