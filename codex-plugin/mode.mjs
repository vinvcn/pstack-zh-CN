import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export async function list(options, overrides = []) {
  const child = spawn('codex', ['app-server', '--stdio', ...overrides], { ...options, timeout: 15000 })
  await once(child, 'spawn')
  child.stderr.resume()
  const send = message => child.stdin.write(JSON.stringify(message) + '\n')
  const lines = createInterface({ input: child.stdout })
  try {
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'pstack_select', version: '1' } } })
    for await (const line of lines) {
      const message = JSON.parse(line)
      if (message.error) throw Error(JSON.stringify(message.error))
      if (message.id === 1) {
        send({ method: 'initialized', params: {} })
        send({ id: 2, method: 'skills/list', params: { cwds: [options.cwd], forceReload: true } })
      }
      if (message.id === 2) {
        const data = message.result.data[0]
        if (data.errors.length) throw Error('存在加载失败的技能，先检查 Codex 技能列表')
        return data.skills
      }
    }
    throw Error('未收到 skills/list 响应')
  } finally {
    lines.close()
    child.stdin.end()
    child.kill()
  }
}

// 只输出本次 CLI 进程的参数。保留目录中已有的停用项，不启用任何技能。
export function selection(rows, mode) {
  if (!['matt', 'poteto'].includes(mode)) throw Error('请选择 matt 或 poteto')
  const id = 'pstack-zh@vinvcn-pstack'
  if (!rows.some(s => s.pluginId === id && s.enabled)) throw Error('请先安装并启用 pstack-zh')
  const hide = mode === 'matt'
    ? s => s.pluginId === id
    : s => !s.pluginId && ['tdd', 'teach'].includes(s.name)
  const paths = new Set(rows.filter(s => !s.enabled || hide(s)).map(s => s.path))
  return 'skills.config=[' + [...paths].map(path =>
    '{path=' + JSON.stringify(path) + ',enabled=false}').join(',') + ']'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = await list({ cwd: process.cwd() })
  console.log(selection(rows, process.argv[2]))
}
