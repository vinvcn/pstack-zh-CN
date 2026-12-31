import { checkpoints, hasCheckpoints, readOnlyTask, waitingForUser } from './stages.mjs'
import { registerRecovery } from './recovery.mjs'
import { resourceHint } from './resources.mjs'
import { randomUUID } from 'node:crypto'
import { lstatSync, readdirSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

const routes = new Set(['feature', 'refactoring', 'bug-fix'])
const checkpoint = 'throughput checkpoint: n/a, read-only investigation'
const firstLine = dir => 'Read ' + join(dir, 'worker.md') + ' before anything else.'

export function workflowNote(dir) {
  return `
## dsh 执行顺序（仅主会话）

1. 首条回复复述目标和最小改动。先用 read 完整读取 ${join(dir, '../../docs/harness/dsh.md')} 和选定的 ${dir}/playbooks/*.md，随即用 todo_write 按手册逐步建清单，然后再调查项目。列目录不算读取。缺工具时说明限制，不得越权补做。用户要求等其确认时，按只读调查列出问题后停下。确认前不用 shell，也不写文件或派发。获得明确授权后再读实施手册。
2. 修缺陷选 bug-fix。亲自复现，派独立子任务调查根因，读 why 核对历史。能低成本复现时读 tdd，再另派实现，保留先失败再通过的输出。开发功能选 feature，读 architect，在四条独立的待办中分别写出完整标签和内容（${checkpoints.join('、')}），交付时列出吞吐量和设计备选对比表。重构选 refactoring，先锁定基线，跨函数读 architect，再派发机械性编辑，自己回放基线。以上三类的代码、测试、文档修改都交给子会话，主会话只规划、核验和汇报，不用 shell 代写。
3. 只读任务选 investigation，把「${checkpoint}」原样写入待办。接手项目或问及动机时读 why，查历史并区分证据和推断。每个调查子任务的 prompt 在角色路径后另起一行原样写「只读任务」。仅在代码审查时读 no-comments，单独派 comment-sicko 只读检查，禁止改动。核对结果，读 unslop 再交付。
4. 每次派发用 subagent 开全新上下文。prompt 第一行原样写
${firstLine(dir)}
第二行提供角色绝对路径 ${join(dir, '../../agents/poteto-agent.md')}（注释检查换成 comment-sicko.md），普通子任务再附 ${join(dir, 'SKILL.md')}。要求依次用 read 读完这些文件。写清目标、范围、验证方式和用户限制，禁止二次派发。每次只委派一个小目标。候选设计只要求简短的方案、取舍和验证点，避免同时索要完整实现、测试和文档。子任务达到 max-tokens 时只报告输出触顶，不推断上下文耗尽。先核对工作树，再缩小范围派发。交付时说明中断、后续验证和仍未完成的项目。
5. 临时验证首选标准输入和内存，不用系统临时目录、项目外路径或重定向落盘。确需落盘，只允许主会话在确认不存在后使用本次专属目录 .scratch/poteto-${randomUUID()}。用 write 创建，清理时用 rm 删除具体文件并用 rmdir 删除本次空目录。只清理自己新建的文件和空目录。不要让子会话创建临时文件。交付前复查专属目录已不存在。仅当 .scratch 是本次新建且已经为空时，用 rmdir .scratch 清理。保留原有父目录，禁止递归删除，最后检查 git status。清理受阻时报告具体残留。
`
}

function update(cursor, event, dir, child) {
  const { state } = cursor
  const { type, data } = event
  if (type === 'user/message') {
    const { kind, name } = data.source
    const text = () => data.content.map(block => block.text ?? '').join('\n')
    if (!child && kind === 'user') {
      cursor.wasWaiting = state?.waiting ?? false
      cursor.waiting = waitingForUser(cursor.wasWaiting, text())
    }
    if (!child && kind === 'skill-invocation') {
      if (!name?.startsWith('zh-pstack-')) return
      const waiting = cursor.waiting
      if (name !== 'zh-pstack-poteto-mode') {
        const help = name === 'zh-pstack-poteto-help'
        const setup = name === 'zh-pstack-setup-pstack'
        // 只读咨询不设置或解除其他任务的暂停状态。
        return { standalone: true, help, setup, waiting: help || setup ? cursor.wasWaiting : waiting }
      }
      const scratch = text().match(/\.scratch\/poteto-[a-f0-9-]{36}/)?.[0]
      return { scratch, waiting, pending: new Map() }
    }
    if (child && !state && kind === 'agent-message' && text().split('\n').includes(firstLine(dir))) {
      return { required: roleFiles(dir, text()), readOnly: readOnlyTask(text()), pending: new Map() }
    }
    if (state && kind === 'user') {
      if (state.standalone && !state.waiting && !cursor.waiting) return
      state.waiting = cursor.waiting
      state.reminded = false
    }
  }
  if (!state || state.standalone) return state
  if (type === 'assistant/message' && state.book === 'investigation' &&
      data.message.content.some(block => block.type === 'text' && block.text.includes(checkpoint))) {
    state.checkpoint = true
  }
  if (type === 'tool/call' && ['read', 'todo_write'].includes(data.name)) {
    state.pending.set(data.callId, data)
  }
  if (type === 'tool/result') {
    const { toolCallId, isError } = data.message
    const call = state.pending.get(toolCallId)
    state.pending.delete(toolCallId)
    if (!call || isError) return state
    let args = call.arguments
    try {
      if (typeof args === 'string') args = JSON.parse(args)
    } catch { return state }
    if (call.name === 'read' && typeof args?.file_path === 'string' && (args.offset ?? 1) === 1) {
      if (args.limit && !data.message.content?.some(block => block.text?.includes('(End of file'))) return state
      const file = resolve(args.file_path)
      if (child) state.required.delete(file)
      else if (file === join(dir, '../architect/SKILL.md')) state.architect = true
      else {
        const book = /^([a-z-]+)\.md$/.exec(relative(join(dir, 'playbooks'), file))?.[1]
        if (book && book !== state.book) {
          state.book = book
          state.planned = state.checkpoint = state.throughput = false
        }
      }
    }
    if (state.book && call.name === 'todo_write' && Array.isArray(args?.todos) && args.todos.length) {
      if (state.book === 'feature') state.throughput = hasCheckpoints(args.todos)
      state.planned = true
      if (args.todos.some(item => item.content?.includes(checkpoint))) state.checkpoint = true
    }
  }
  return state
}

function roleFiles(dir, prompt) {
  const required = new Set([join(dir, 'worker.md')])
  const comments = join(dir, '../../agents/comment-sicko.md')
  if (prompt.includes(comments)) required.add(comments)
  else {
    required.add(join(dir, '../../agents/poteto-agent.md'))
    required.add(join(dir, 'SKILL.md'))
  }
  return required
}

function planIssue(state) {
  if (!state.book) return '先用 read 完整读取本包选定的 playbooks/*.md。'
  if (state.noTodo) return
  if (!state.planned) return '先按已读的操作手册用 todo_write 建立待办。'
  if (state.book === 'investigation' && !state.checkpoint) return '只读调查待办中须包含 ' + checkpoint
}

function toolIssue(state, dir, name, args, cwd) {
  if (name === 'subagent') {
    if (state.required) return '子任务不可再次派发，请向主会话汇报。'
    const issue = planIssue(state)
    if (issue) return issue
    if (state.book === 'feature') {
      if (!state.architect) return '派发实现前先用 read 读取 ' + join(dir, '../architect/SKILL.md')
      if (!state.noTodo && !state.throughput) return '按 feature 手册拆成四项待办，每条写一个完整标签和内容。' + checkpoints.join('、')
    }
    const prompt = args.prompt ?? ''
    if (prompt.split('\n')[0] !== firstLine(dir)) return '请在新上下文派发，首行原样写 ' + firstLine(dir)
    if (state.book === 'investigation' && !readOnlyTask(prompt)) {
      return '只读调查的子任务须在角色路径后另起一行原样写「只读任务」，再说明范围。'
    }
    for (const file of roleFiles(dir, prompt)) {
      if (!prompt.includes(file)) return '子任务提示中缺少绝对路径 ' + file
    }
  }
  if (state.required?.size) {
    if (name === 'read' && args.file_path && state.required.has(resolve(args.file_path))) return
    if (!['send_message', 'todo_write'].includes(name)) return missingReads(state)
  }
  if (name === 'bash' && unsafeShell(args.command ?? '', state, cwd)) {
    return '临时验证请用标准输入或内存。仅可用文件工具在本次专属目录创建临时文件，禁止批量清理。'
  }
}

function missingReads(state) {
  return '请先用 read 完整读取 ' + [...state.required].join('、')
}

// 识别常见误写，不解释任意 shell 代码。命令权限和隔离仍由 dsh 负责。
function unsafeShell(command, state, cwd) {
  const { scratch } = state
  if (/\bmktemp\b/.test(command)) return true
  // 保留文件描述符、进程替换和标准流。忽略 JS 箭头及比较运算符。
  for (const [, dest] of command.matchAll(/(?<![=>])>>?\s*([^\s;|&()<>]+)/g)) {
    if (/^(?:=|\/dev\/(?:null|stdout|stderr)$)/.test(dest)) continue
    if (/^(?:["']?(?:[./~$]|[\w-]+\.[\w-]))/.test(dest)) return true
  }
  for (const [, op, args] of command.matchAll(/\b(mkdir|touch|tee|cp|mv|rm|rmdir)\s+([^\n;&|]+)/g)) {
    for (const [token] of args.matchAll(/'[^']*'|"[^"]*"|\S+/g)) {
      const raw = token.replace(/^["']|["']$/g, '').replace(/\/+$/, '')
      if (/^(?:~\/|\$\{?TMPDIR)/.test(raw) || raw.split('/').includes('..')) return true
      // 工作区本身也可能位于 /tmp 内。绝对路径与相对路径使用同一边界。
      const path = isAbsolute(raw) ? cwd && inside(cwd, raw) : raw.replace(/^\.\//, '')
      if (!path) return true
      if (path !== '.scratch' && !path.startsWith('.scratch/')) continue
      if (!scratch || /(?:^|\/)\.\.(?:\/|$)|[*?]/.test(path)) return true
      if (op === 'rmdir' && path === scratch) continue
      if (op === 'rmdir' && path === '.scratch' && canRemoveParent(state, cwd, true)) continue
      if (!path.startsWith(scratch + '/')) return true
    }
  }
  return false
}

// 对不存在的新文件检查各层父目录，悬空链接也不能放行。
function inside(cwd, path) {
  const rel = relative(cwd, resolve(cwd, path))
  if (!rel || isAbsolute(rel) || rel.split(sep)[0] === '..') return
  let current = cwd
  for (const part of rel.split(sep)) {
    current = join(current, part)
    const stat = lstatSync(current, { throwIfNoEntry: false })
    if (!stat) break
    if (stat.isSymbolicLink()) return
  }
  return rel.split(sep).join('/')
}

// 只允许 rmdir。合并清理命令执行前，目录内可能仍有本次专属子目录。
function canRemoveParent(state, cwd, includeOwn = false) {
  if (!state.newParent || !cwd || !state.scratch) return false
  const parent = join(cwd, '.scratch')
  if (!lstatSync(parent, { throwIfNoEntry: false })?.isDirectory()) return false
  return readdirSync(parent).every(name => includeOwn && '.scratch/' + name === state.scratch)
}

function checkWrite(state, cwd, path) {
  const file = cwd && inside(cwd, path)
  if (!file) throw new Error('Poteto 仅允许写入当前工作区内的普通路径，禁止经符号链接写入。')
  if (file === '.scratch' || file.startsWith('.scratch/')) {
    if (state.scratch && file.startsWith(state.scratch + '/')) {
      state.newParent ??= !lstatSync(join(cwd, '.scratch'), { throwIfNoEntry: false })
      return
    }
    throw new Error('禁止修改其他临时文件。请用内存验证或主会话本次专属目录。')
  }
  if (state.required) {
    if (state.required.size) throw new Error(missingReads(state))
    return
  }
  const issue = planIssue(state)
  if (issue) throw new Error(issue)
  if (routes.has(state.book)) throw new Error('请用 subagent 委派修改，主会话负责复核。')
}

export function registerWorkflow(ctx, dir) {
  // 从 dsh 已接受的会话事件恢复状态。每个事件只处理一次，恢复会话时重放。
  const sessions = new WeakMap()
  function current(session) {
    if (!session?.eventAt) return
    let cursor = sessions.get(session)
    if (!cursor || cursor.index > session.seq) {
      cursor = { index: 0 }
      sessions.set(session, cursor)
    }
    while (cursor.index < session.seq) {
      const event = session.eventAt(cursor.index++)
      if (event) cursor.state = update(cursor, event, dir, session.header.delegationDepth > 0)
    }
    return cursor.state
  }
  registerRecovery(ctx, current)
  ctx.on('tools/pre-execute', (exec, next) => {
    const state = current(exec.agent?.session)
    if (!state) return next()
    if ((state.waiting || state.help || state.setup) && !['read', 'glob', 'grep', 'todo_write', 'ask_user'].includes(exec.name)) {
      if (state.waiting) return { kind: 'deny', reason: '等待用户确认。当前只查阅文件、列出待确认问题，不运行命令或派发任务。' }
      if (state.setup) return { kind: 'deny', reason: 'dsh 设置检查只查阅本包说明，不改配置。' }
      return { kind: 'deny', reason: '中文帮助仅查询说明。给出可复制的命令和执行影响，等待用户另行调用。' }
    }
    if (exec.name === 'read') {
      const reason = resourceHint(dir, exec.arguments?.file_path)
      if (reason) return { kind: 'deny', reason }
    }
    if (state.standalone) return next()
    if (exec.toolStep?.declarations) state.noTodo = !exec.toolStep.declarations.some(tool => tool.name === 'todo_write')
    const reason = toolIssue(state, dir, exec.name, exec.arguments, exec.agent.session.header.cwd)
    return reason ? { kind: 'deny', reason } : next()
  }, { prepend: true })
  for (const action of ['write', 'edit', 'delete']) {
    ctx.on('fs/' + action + '-intent', (target, actor, next) => {
      const session = actor?.agent?.session
      const state = current(session)
      if (state?.waiting) throw new Error('请等待用户确认。')
      if (state?.setup) throw new Error('dsh 设置检查不修改文件。')
      if (state?.readOnly || state?.book === 'investigation') throw new Error('只读调查不修改文件，包括临时文件和注释。')
      if (state?.help) throw new Error('帮助会话不修改文件。')
      if (state && !state.standalone) {
        if (actor.host !== undefined) throw new Error('Poteto 不向远程主机写入本地任务文件。')
        checkWrite(state, session.header.cwd, target.displayPath)
      }
      return next()
    }, { prepend: true })
  }
  ctx.on('agent/turn-stopping', ({ agent, signal }) => {
    const state = current(agent.session)
    const cwd = agent.session?.header.cwd
    if (!state || state.waiting || signal?.aborted || !cwd || !state.scratch) return
    const path = join(cwd, state.scratch)
    let issue
    if (!inside(cwd, path)) issue = '临时路径含符号链接，停止清理并报告，禁止跟随链接。'
    else if (lstatSync(path, { throwIfNoEntry: false })) {
      issue = '检查 ' + state.scratch + ' 的残留，仅清理本次生成的文件并验证。无法安全清理时报告残留。'
    } else if (canRemoveParent(state, cwd)) {
      issue = '本次新建的 .scratch 父目录仍为空。请用 rmdir .scratch 清理后复查。'
    } else if (state.book) issue = planIssue(state)
    if (!issue || state.reminded) return
    state.reminded = true
    agent.steer({ id: randomUUID(), role: 'user', source: { kind: 'pstack-workflow', form: 'notice' },
      content: [{ type: 'text', text: 'Poteto 收尾核对。' + issue + ' 遵守用户原有权限和暂停要求。' }] })
  })
}
