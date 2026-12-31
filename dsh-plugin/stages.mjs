// 仅为明确要求等待的对话增加一道检查。未识别的自然语言仍由技能和宿主处理。
// 必须来自用户输入。工具结果、计划、恢复提示和子任务回复都不是确认。
export function waitingForUser(waiting, input) {
  const text = input.replace(/^\/zh-pstack-[\w-]+\s*/, '').trim()
  if (/(?:等|待|需要|先让)我(?:明确)?(?:确认|批准|同意|答复|回复)|我(?:确认|批准|同意|答复|回复)(?:之)?(?:前|后再)|(?:先别|先不要|暂时不要)(?:写(?:入)?文件|改(?:动)?文件|动文件|写测试|运行测试|执行测试|执行命令)|(?:确认|批准)前(?:先)?(?:不|别)/.test(text)) return true
  if (!waiting || /[?？]/.test(text)) return waiting
  // 只有开头的明确批准才解除暂停，不从后文的示例或引用中提取授权。
  const reply = text.replace(/^(?:确定|确认|同意)采用(?:这套|上述|当前)(?:规则|方案)[，。]\s*/, '')
  return !/^(?:现在)?(?:确认执行|同意执行|确认可以|可以(?:开始(?:实现|执行|修改)?|实现|执行|改动|修改(?:代码)?)|开始(?:实现|执行|修改)|按(?:此|方案)执行)(?:$|[，。！\s])/.test(reply)
}

export const checkpoints = ['必须先完成的步骤', '独立工作流', '共享可变状态', '最小安全拆分']

export function hasCheckpoints(todos) {
  const found = new Set()
  for (const item of todos) {
    const content = item?.content
    if (typeof content !== 'string') continue
    const label = checkpoints.find(name => content.includes(name))
    if (label && /[\p{L}\p{N}]/u.test(content.split(label)[1])) found.add(label)
  }
  return found.size === checkpoints.length
}

export function readOnlyTask(prompt) {
  return prompt.split('\n').some(line => line.trim() === '只读任务')
}
