import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, createProvider } from './index.js'

async function fixture(t, depth = 0) {
  const base = mkdtempSync(join(tmpdir(), 'poteto-test-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const cwd = join(base, 'project')
  mkdirSync(cwd)
  const hooks = {}, events = [], steered = []
  const session = { header: { cwd, delegationDepth: depth }, get seq() { return events.length }, eventAt: i => events[i] }
  const agent = { session, steer: msg => steered.push(msg) }
  const skill = await createProvider().get({ name: 'zh-pstack-poteto-mode' })
  const dir = skill.resourceBase.path
  apply({ skills: { registerProvider() {} }, on: (key, fn) => { hooks[key] = fn } })
  const push = (type, data) => events.push({ type, data })
  const message = (kind, text, name) => push('user/message', { source: { kind, name }, content: [{ type: 'text', text }] })
  function result(name, args, isError = false) {
    const callId = String(events.length)
    push('tool/call', { name, arguments: JSON.stringify(args), callId })
    push('tool/result', { message: { toolCallId: callId, isError } })
  }
  const read = (path, error) => result('read', { file_path: join(dir, path) }, error)
  const pre = (name, args) => hooks['tools/pre-execute']({ agent, name, arguments: args }, () => 'allowed')
  const intent = (path, action = 'write') => hooks['fs/' + action + '-intent'](
    { displayPath: join(cwd, path) }, { agent }, () => 'allowed')
  const prompt = 'Read ' + dir + '/worker.md before anything else.\nRead ' +
    join(dir, '../../agents/poteto-agent.md') + ' and ' + dir + '/SKILL.md'
  return {
    cwd, base, skill, steered, pre, intent, read, prompt, message,
    stop: () => hooks['agent/turn-stopping']({ agent, turn: 1 }),
    activate: () => message('skill-invocation', skill.content, skill.name),
    plan: (...items) => result('todo_write', { todos: (items.length ? items : ['先锁定基线']).map(content => ({ content })) }),
  }
}

test('普通会话、引用命令与切换到 Matt 后均不拦截', async t => {
  const f = await fixture(t)
  f.message('user', '解释 /zh-pstack-poteto-mode')
  assert.equal(await f.intent('../sample'), 'allowed')
  f.activate()
  f.message('skill-invocation', '', 'zh-tdd')
  assert.equal(await f.intent('../sample'), 'allowed')
})

test('拒绝项目外写入、编辑、删除、符号链接跳转及常见临时文件命令', async t => {
  const f = await fixture(t)
  f.activate()
  symlinkSync(f.base, join(f.cwd, 'link'))
  symlinkSync(join(f.base, 'absent'), join(f.cwd, 'dangling'))
  for (const action of ['write', 'edit', 'delete']) {
    for (const path of ['../other/file', 'link/new/file', 'dangling/file']) {
      await assert.rejects(async () => f.intent(path, action), /工作区/)
    }
  }
  for (const command of ['mktemp -d', 'cat file 2>/tmp/dsh_err', 'mkdir -p ../scratch', 'touch $TMPDIR/a', 'echo hi > "/tmp/out"']) {
    assert.equal((await f.pre('bash', { command })).kind, 'deny', command)
  }
  for (const command of ['node --test 2>&1', 'git status 2>/dev/null', 'cat /tmp/sample', 'node -e "console.log(x => x)"']) {
    assert.equal(await f.pre('bash', { command }), 'allowed')
  }
})

test('重构必须读到手册、建立待办、按角色派发，主会话不能代写', async t => {
  const f = await fixture(t)
  f.activate()
  const launch = prompt => f.pre('subagent', { prompt })
  f.read('playbooks/refactoring.md', true)
  f.plan()
  assert.equal((await launch(f.prompt)).kind, 'deny')
  f.read('playbooks/refactoring.md')
  assert.equal((await launch(f.prompt)).kind, 'deny')
  f.plan()
  assert.equal((await launch('直接改代码')).kind, 'deny')
  assert.equal(await launch(f.prompt), 'allowed')
  await assert.rejects(async () => f.intent('src/price.js'), /委派/)
  f.message('user', '可以继续')
  await assert.rejects(async () => f.intent('test/price.js', 'edit'), /委派/)
})

test('子会话需先成功读取 worker、角色和模式说明，不能递归转派', async t => {
  const f = await fixture(t, 1)
  f.message('agent-message', 'Agent lead sent a message: \n' + f.prompt)
  f.read('worker.md')
  f.read('SKILL.md')
  await assert.rejects(async () => f.intent('src/price.js'), /poteto-agent/)
  f.read('../../agents/poteto-agent.md')
  assert.equal(await f.intent('src/price.js'), 'allowed')
  await assert.rejects(async () => f.intent('../other.js'), /工作区/)
  assert.equal((await f.pre('subagent', { prompt: f.prompt })).kind, 'deny')
})

test('仅核对本次专属目录，提醒有上限，保留已有文件', async t => {
  const f = await fixture(t)
  f.activate()
  const scratch = f.skill.content.match(/\.scratch\/poteto-[a-f0-9-]+/)[0]
  mkdirSync(join(f.cwd, '.scratch'))
  writeFileSync(join(f.cwd, '.scratch/KEEP'), 'keep')
  f.read('playbooks/refactoring.md')
  f.plan()
  await f.stop()
  assert.equal(f.steered.length, 0)
  assert.equal(await f.intent(scratch + '/check.js'), 'allowed')
  mkdirSync(join(f.cwd, scratch))
  await f.stop()
  await f.stop()
  assert.equal(f.steered.length, 1)
  assert.ok(f.steered[0].content[0].text.includes(scratch))
  await assert.rejects(async () => f.intent('.scratch/KEEP', 'delete'), /临时/)
})

test('流重定向可用，文件重定向、越界创建和清空共享目录会被拒绝', async t => {
  const f = await fixture(t)
  f.activate()
  for (const command of ['printf x >/dev/stdout', 'node cli.js 2> >(cat >&2)', 'node cli.js 2> /dev/stderr', 'git diff --stat']) {
    assert.equal(await f.pre('bash', { command }), 'allowed', command)
  }
  for (const command of ['printf check > probe.tmp', 'echo x>/tmp/err', 'mktemp', 'touch ../file', 'mkdir /tmp/proof', 'rm -rf .scratch', 'rm .scratch/KEEP']) {
    assert.equal((await f.pre('bash', { command })).kind, 'deny', command)
  }
})

test('只读调查须先记录检查点，禁止修改文件，其他操作手册可以按计划编辑', async t => {
  const f = await fixture(t)
  f.activate()
  f.read('playbooks/investigation.md')
  f.plan()
  const launch = () => f.pre('subagent', { prompt: f.prompt + '\n只读任务' })
  assert.match((await launch()).reason, /throughput checkpoint/)
  f.plan('throughput checkpoint: n/a, read-only investigation')
  assert.equal(await launch(), 'allowed')
  await assert.rejects(async () => f.intent('src/app.js'), /只读/)
  f.read('playbooks/prototype.md')
  f.plan()
  assert.equal(await f.intent('src/app.js'), 'allowed')
})

test('子会话不能跳过角色说明先动手，重开主工作流不能复用旧清单', async t => {
  const child = await fixture(t, 1)
  child.message('agent-message', child.prompt)
  assert.equal((await child.pre('read', { file_path: 'src/app.js' })).kind, 'deny')
  const f = await fixture(t)
  for (const book of ['feature', 'bug-fix']) {
    f.activate()
    assert.equal((await f.pre('subagent', { prompt: f.prompt })).kind, 'deny')
    f.read('playbooks/' + book + '.md')
    f.plan()
    await assert.rejects(async () => f.intent('src/app.js', 'delete'), /委派/)
  }
})

test('功能实现派发前核对架构说明和吞吐量待办', async t => {
  const f = await fixture(t)
  f.activate()
  f.read('playbooks/feature.md')
  f.plan()
  const launch = () => f.pre('subagent', { prompt: f.prompt })
  assert.match((await launch()).reason, /architect/)
  f.read('../architect/SKILL.md')
  assert.match((await launch()).reason, /四项/)
  f.plan('必须先完成的步骤 核对合同', '独立工作流 测试和文档', '共享可变状态 无', '最小安全拆分 按文件分工')
  assert.equal(await launch(), 'allowed')
})

test('只允许清理本次新建的空父目录，不影响原有目录', async t => {
  for (const existed of [true, false]) {
    const f = await fixture(t)
    const parent = join(f.cwd, '.scratch')
    if (existed) mkdirSync(parent)
    f.activate()
    f.read('playbooks/refactoring.md')
    f.plan()
    const scratch = f.skill.content.match(/\.scratch\/poteto-[a-f0-9-]+/)[0]
    assert.equal(await f.intent(scratch + '/check.js'), 'allowed')
    if (!existed) mkdirSync(parent)
    const cleanup = () => f.pre('bash', { command: 'rmdir .scratch' })
    if (existed) assert.equal((await cleanup()).kind, 'deny')
    else assert.equal(await cleanup(), 'allowed')
    assert.equal((await f.pre('bash', { command: 'rm -rf .scratch' })).kind, 'deny')
    await f.stop()
    assert.equal(f.steered.length, existed ? 0 : 1)
    writeFileSync(join(parent, 'KEEP'), 'preserve')
    assert.equal((await cleanup()).kind, 'deny')
  }
})

test('项目位于系统临时目录时，专属文件和空目录也可用绝对路径清理', async t => {
  const f = await fixture(t)
  f.activate()
  const path = f.skill.content.match(/\.scratch\/poteto-[a-f0-9-]+/)[0]
  const dir = join(f.cwd, path)
  assert.equal(await f.intent(path + '/check.js'), 'allowed')
  mkdirSync(dir, { recursive: true })
  const command = "rm -- '" + dir + "/check.js' && rmdir -- '" + dir + "/' && rmdir '" + join(f.cwd, '.scratch') + "'"
  assert.equal(await f.pre('bash', { command }), 'allowed')
  assert.equal((await f.pre('bash', { command: 'rm ' + join(f.cwd, '.scratch/other') })).kind, 'deny')
  assert.equal((await f.pre('bash', { command: 'rm ' + join(f.base, 'other') })).kind, 'deny')
})

test('用户要求等待确认时，不能提前派发、运行测试或写入临时目录，只有用户能继续', async t => {
  const f = await fixture(t)
  f.message('user', '/zh-pstack-poteto-mode 先列疑问，等我确认再改。不要先写测试。')
  f.activate()
  f.read('playbooks/feature.md')
  f.read('../architect/SKILL.md')
  f.plan('必须先完成的步骤 核对合同', '独立工作流 测试和文档', '共享可变状态 无', '最小安全拆分 按文件分工')
  const launch = () => f.pre('subagent', { prompt: f.prompt })
  const scratch = f.skill.content.match(/\.scratch\/poteto-[a-f0-9-]{36}/)[0]
  assert.match((await launch()).reason, /确认/)
  await assert.rejects(async () => f.intent(scratch + '/test.js'), /确认/)
  assert.equal((await f.pre('bash', { command: 'node --test' })).kind, 'deny')
  assert.equal(await f.pre('read', { file_path: 'src/app.js' }), 'allowed')
  for (const [kind, text] of [['agent-message', '确认执行'], ['pstack-recovery', '可以继续'], ['user','能解释一下吗？'], ['user', '现在可以实现吗？'],
    ['user', '例如，确认执行。这只是一个示例。'], ['user', '用户回复示例\n现在可以实现。']]) {
    f.message(kind, text)
    assert.equal((await launch()).kind, 'deny')
  }
  f.message('user', '确定采用这套规则，现在可以实现。')
  assert.equal(await launch(), 'allowed')
})

test('待确认规则不影响普通聊天、Matt、测试失败确认或直接授权的任务', async t => {
  const f = await fixture(t)
  const bash = () => f.pre('bash', { command: 'node --test' })
  f.message('user', '等我确认再改')
  assert.equal(await bash(), 'allowed')
  f.message('skill-invocation', '', 'zh-tdd')
  assert.equal(await bash(), 'allowed')
  f.message('user', '先确认测试失败再改生产代码')
  f.activate()
  assert.equal(await bash(), 'allowed')
  f.message('user', '在我答复之前不要改文件')
  assert.equal((await bash()).kind, 'deny')
  f.message('skill-invocation', '', 'zh-teach')
  assert.equal(await bash(), 'allowed')
})

test('只读调查禁止写入专属目录，普通和注释子任务都要保留只读范围', async t => {
  const f = await fixture(t)
  f.activate()
  f.read('playbooks/investigation.md')
  f.plan('throughput checkpoint: n/a, read-only investigation')
  const scratch = f.skill.content.match(/\.scratch\/poteto-[a-f0-9-]{36}/)[0]
  await assert.rejects(async () => f.intent(scratch + '/check'), /只读/)
  assert.match((await f.pre('subagent', { prompt: f.prompt })).reason, /只读/)
  for (const comments of [false, true]) {
    const worker = await fixture(t, 1)
    const prompt = (comments ? f.prompt.replace(/poteto-agent\.md.*/, 'comment-sicko.md') : f.prompt) + '\n只读任务'
    assert.equal(await f.pre('subagent', { prompt }), 'allowed')
    worker.message('agent-message', prompt)
    worker.read('worker.md')
    worker.read(comments ? '../../agents/comment-sicko.md' : '../../agents/poteto-agent.md')
    if (!comments) worker.read('SKILL.md')
    for (const action of ['write','edit','delete']) await assert.rejects(async () => worker.intent('app.js', action), /只读/)
  }
})

test('功能待办核对四个不同的检查点，四条普通任务或混在一项里均无效', async t => {
  const f = await fixture(t)
  f.activate()
  f.read('playbooks/feature.md')
  f.read('../architect/SKILL.md')
  const launch = () => f.pre('subagent', { prompt: f.prompt })
  f.plan('必须先完成的步骤', '独立工作流', '共享可变状态', '最小安全拆分')
  assert.match((await launch()).reason, /四项/)
  f.plan('需求','分析','实现','测试')
  assert.match((await launch()).reason, /四项/)
  f.plan('必须先完成的步骤 独立工作流 共享可变状态 最小安全拆分', '分析','实现','测试')
  assert.match((await launch()).reason, /四项/)
  f.plan('1. 必须先完成的步骤 核对合同','2. 独立工作流 测试和文档','3. 共享可变状态 无','4. 最小安全拆分 按文件分工')
  assert.equal(await launch(), 'allowed')
})

test('设置检查只读且不影响之后调用的独立技能', async t => {
  const f = await fixture(t)
  f.message('skill-invocation', '', 'zh-pstack-setup-pstack')
  assert.equal(await f.pre('read', { file_path: 'README.md' }), 'allowed')
  assert.equal((await f.pre('bash', { command: 'node --test' })).kind, 'deny')
  await assert.rejects(async () => f.intent('settings.json'), /设置检查/)
  f.message('skill-invocation', '', 'zh-pstack-tdd')
  assert.equal(await f.intent('sample.test.js'), 'allowed')
})

test('咨询阶段的先别改文件不阻止另行调用，已有的任务暂停也不能被咨询解除', async t => {
  const f = await fixture(t)
  const invoke = (name, text) => {
    f.message('user', '/' + name + ' ' + text)
    f.message('skill-invocation', '', name)
  }
  const bash = () => f.pre('bash', { command: 'node --test' })
  invoke('zh-pstack-poteto-help', '该用哪个技能？先别改文件。')
  assert.match((await bash()).reason, /帮助/)
  invoke('zh-pstack-tdd', '先运行回归测试并确认失败，再做最小修复。')
  assert.equal(await bash(), 'allowed')
  invoke('zh-pstack-tdd', '等我确认再改。')
  invoke('zh-pstack-poteto-help', '告诉我怎样执行。')
  invoke('zh-pstack-tdd', '请继续解释步骤。')
  assert.match((await bash()).reason, /确认/)
  f.message('user', '确认执行。先别改生产代码，只写失败测试并运行。')
  assert.equal(await f.intent('sample.test.js'), 'allowed')
  assert.equal(await bash(), 'allowed')
})

test('限定先写测试、暂不改生产代码的请求仍可运行测试', async t => {
  const f = await fixture(t)
  f.message('user', '/zh-pstack-tdd 先别改生产代码，请只写失败测试并运行。')
  f.message('skill-invocation', '', 'zh-pstack-tdd')
  assert.equal(await f.intent('sample.test.js'), 'allowed')
  assert.equal(await f.pre('bash', { command: 'node --test' }), 'allowed')
})

test('直接调用独立技能后用户可追加暂停，举例或追问不代表批准', async t => {
  const f = await fixture(t)
  f.message('user', '/zh-pstack-tdd 修好这个问题')
  f.message('skill-invocation', '', 'zh-pstack-tdd')
  f.message('user', '请暂停，等我确认再改。')
  f.message('user', '这是回复示例，确认执行。请继续解释步骤。')
  assert.match((await f.pre('bash', { command: 'node --test' })).reason, /确认/)
  assert.throws(() => f.intent('src/app.js', 'edit'), /确认/)
  f.message('user', '确认执行。')
  assert.equal(await f.intent('src/app.js', 'edit'), 'allowed')
})
