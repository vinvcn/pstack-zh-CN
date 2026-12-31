import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { apply, createProvider } from './index.js'

const mode = 'zh-pstack-poteto-mode'
const help = 'zh-pstack-poteto-help'
const provider = createProvider()
const dir = (await provider.get({ name: mode })).resourceBase.path

function session(depth = 0) {
  const hooks = {}, events = []
  const log = {
    header: { cwd: '/project', delegationDepth: depth },
    get seq() { return events.length },
    eventAt: index => events[index],
    append(type, data, op) { events.push({ type, data, op }) },
  }
  const agent = { session: log }
  apply({ skills: { registerProvider() {} }, on(key, fn) { hooks[key] = fn } })
  function message(kind, text, name) {
    log.append('user/message', { source: { kind, name }, content: [{ type: 'text', text }] })
  }
  return {
    events, message, invoke: name => message('skill-invocation', '', name),
    pre: (name, file_path) => hooks['tools/pre-execute']({ agent, name, arguments: { file_path } }, () => 'allow'),
    finish: (extra = {}, action) => hooks['agent/request-finish']({
      agent, reason: { kind: 'max-tokens' }, turn: 1, step: 1, signal: new AbortController().signal, ...extra,
    }, async () => action),
  }
}

test('仅在 pstack 中按请求恢复，先记录中断，再附加简短提示，不改额度', async () => {
  const s = session()
  s.message('user', '解释 /zh-pstack-poteto-mode')
  assert.equal(await s.finish(), undefined)
  s.invoke(mode)
  const action = await s.finish()
  assert.equal(action.kind, 'retry')
  assert.equal(s.events.length, 2)
  await action.beforeResend()
  const entry = s.events.at(-1)
  assert.equal(entry.data.source.kind, 'pstack-recovery')
  assert.equal(entry.op.surfaceOp, 'append')
  assert.match(entry.data.content[0].text, /最小|小步/)
  assert.equal(await s.finish(), undefined)
  assert.equal((await s.finish({ step: 2 })).kind, 'retry')
  assert.equal(await s.finish({ step: 3 }), undefined)
  assert.equal((await s.finish({ turn: 2, step: 4 })).kind, 'retry')
  s.invoke('zh-tdd')
  assert.equal(await s.finish({ turn: 3 }), undefined)
})

test('上下文压缩、原生重试、取消与普通结束优先，子会话有独立上限', async () => {
  const s = session(1)
  s.message('agent-message', 'Read ' + dir + '/worker.md before anything else.\n只读检查')
  for (const kind of ['stop', 'error', 'aborted', 'tool-calls']) {
    assert.equal(await s.finish({ reason: { kind } }), undefined)
  }
  assert.equal(await s.finish({ reason: { kind: 'max-tokens', maxTokens: 32 } }), undefined)
  const native = { kind: 'retry' }
  assert.equal(await s.finish({}, native), native)
  assert.equal(await s.finish({ signal: AbortSignal.abort() }), undefined)
  const res = await s.finish()
  await res.beforeResend()
  assert.match(s.events.at(-1).data.content[0].text, /子任务/)
  assert.equal(await s.finish(), undefined)
})

test('dsh 中文帮助的推荐、链接和写入风险一致，不执行示例，换入口后解除限制', async () => {
  const skill = await provider.get({ name: help })
  assert.match(skill.content, /zh-pstack-tdd/)
  assert.match(skill.content, /只查阅了插件说明，未修改项目文件/)
  assert.match(skill.content, /修改测试.*生产代码/)
  assert.doesNotMatch(skill.content, /\/zh-tdd|\/add-plugin|~\/.cursor\/rules|cursor\/plugins\/blob/)
  const s = session()
  s.invoke(help)
  assert.equal(await s.pre('read', join(dir, '../tdd/SKILL.md')), 'allow')
  for (const tool of ['write','edit','apply_patch','bash','subagent','skill']) {
    assert.equal((await s.pre(tool)).kind, 'deny')
  }
  s.invoke('zh-pstack-tdd')
  assert.equal(await s.pre('edit'), 'allow')
})

test('资源索引覆盖实际技能、手册和角色，错误路径给出唯一可读的包内地址', async () => {
  const s = session()
  const guide = (await provider.get({ name: mode })).content
  for (const { name } of await provider.list()) assert.ok(guide.includes(name.slice('zh-pstack-'.length)), name)
  for (const [wrong, correct] of [
    ['playbooks/why.md','../why/SKILL.md'], ['playbooks/unslop.md','../unslop/SKILL.md'],
    ['playbooks/code-review.md','playbooks/investigation.md'],
    ['../../playbooks/investigation.md','playbooks/investigation.md'],
    ['../../principles/laziness-protocol.md','../principle-laziness-protocol/SKILL.md'],
    ['principles/laziness-protocol.md','../principle-laziness-protocol/SKILL.md'],
    ['../zh-pstack-tdd/SKILL.md','../tdd/SKILL.md'], ['../agents/poteto-agent.md','../../agents/poteto-agent.md'],
  ]) {
    s.invoke(mode)
    const target = join(dir, correct)
    await access(target)
    const issue = await s.pre('read', join(dir, wrong))
    assert.equal(issue.kind, 'deny')
    assert.ok(issue.reason.includes(target))
    assert.equal(await s.pre('read', target), 'allow')
  }
  assert.equal(await s.pre('read','/project/playbooks/why.md'), 'allow')
  assert.equal(await s.pre('read',join(dir,'../why/SKILL.md')), 'allow')
  assert.ok((await readFile(join(dir, '../../docs/harness/dsh.md'), 'utf8')).includes('investigation.md'))
})

test('普通聊天和其他技能不接管 Poteto 工作流，取消后不向会话追加补试提示', async () => {
  const s = session()
  s.invoke(help)
  const controller = new AbortController()
  const action = await s.finish({ signal: controller.signal })
  controller.abort()
  await assert.rejects(action.beforeResend(), { name: 'AbortError' })
  assert.equal(s.events.length, 1)
  s.message('user', '新问题')
  assert.equal(await s.pre('bash'), 'allow')
  s.invoke('zh-pstack-why')
  assert.equal(await s.pre('subagent'), 'allow')
  assert.equal(await s.pre('read', join(dir, 'playbooks/investigation.md')), 'allow')
})

test('子会话误从安装包根目录找手册时，先给出纠正路径，再要求完成角色读取', async () => {
  const s = session(1)
  s.message('agent-message', 'Read ' + dir + '/worker.md before anything else.\n只读调查')
  const book = join(dir, 'playbooks/investigation.md')
  const issue = await s.pre('read', join(dir, '../../playbooks/investigation.md'))
  assert.equal(issue.kind, 'deny')
  assert.ok(issue.reason.includes(book))
  assert.match((await s.pre('read', book)).reason, /worker\.md/)
})

test('资源提示不拦截真实存在的说明，手册索引与文件一致', async () => {
  const { readdir } = await import('node:fs/promises')
  const s = session()
  s.invoke(mode)
  const catalog = JSON.parse(await readFile(join(dir, '../../playbooks.json'), 'utf8'))
  assert.deepEqual(catalog, (await readdir(join(dir, 'playbooks'))).filter(n => n.endsWith('.md')).map(n => n.slice(0,-3)).sort())
  for (const item of await readdir(join(dir, '..'), { recursive: true })) {
    if (item.endsWith('.md')) assert.equal(await s.pre('read', join(dir, '..', item)), 'allow', item)
  }
})

test('帮助补试给出实际用量，压缩答复并保留只读限制', async () => {
  const s = session()
  s.invoke(help)
  const action = await s.finish({ usage: { outputTokens: 768 } })
  await action.beforeResend()
  const notice = s.events.at(-1).data.content[0].text
  assert.match(notice, /768 token/)
  assert.match(notice, /一句中文.*命令和修改影响/)
  assert.equal((await s.pre('bash')).kind, 'deny')
  assert.equal(await s.finish(), undefined)
})
