import { randomUUID } from 'node:crypto'

// dsh 在 step 结束后会保留 max-tokens 状态。须在工具分派前丢弃截断的请求，
// 让运行时先记录 assistant/attempt，再从原有会话的最后一个完整步骤补试。
export function registerRecovery(ctx, active) {
  const budgets = new WeakMap()
  ctx.on('agent/request-finish', async ({ agent, turn, step, reason, usage, signal }, next) => {
    const action = await next()
    // dsh 对输入挤占输出空间的情况会给出 maxTokens，交给原生上下文压缩。
    if (action || signal.aborted || reason.kind !== 'max-tokens' || reason.maxTokens !== undefined) return action
    const { session } = agent
    const state = active(session)
    if (!state) return
    let budget = budgets.get(session)
    if (budget?.turn !== turn) {
      budget = { turn, steps: new Set() }
      budgets.set(session, budget)
    }
    if (budget.steps.has(step) || budget.steps.size >= 2) return
    budget.steps.add(step)
    const limit = usage?.outputTokens ? '（上次已用 ' + usage.outputTokens + ' token）' : ''
    const notice = '上一条模型输出达到上限' + limit + '，未完成。这是本步最后一次补试。'
    const scope = state.required ? '只做当前子任务，不再派发。' : '保留原来的分工和授权，等待批准的事项仍须等待。'
    const text = notice + (state.help
      ? '只回答用法，不执行示例。缺资料时只读缺少的说明。资料已齐就直接用一句中文给出可复制的命令和修改影响，限 100 字，省略链接、长文和举例。'
      : scope + '依据已有工具结果和待办继续，不要重复已完成的写入或外部操作。不确定时先核对现状。' +
        '只完成最小的一项，最多一次简短工具调用。若工作已完成，用几句话给出结论、证据和未完成项。')
    return {
      kind: 'retry',
      async beforeResend() {
        signal.throwIfAborted()
        session.append('user/message', {
          id: randomUUID(), role: 'user', source: { kind: 'pstack-recovery', form: 'notice' },
          content: [{ type: 'text', text }],
        }, { surfaceOp: 'append' })
      },
    }
  }, { prepend: true })
}
