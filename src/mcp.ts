import { call } from 'mygo-runtime'
import { writeStore } from './store'
import { byId, mcpServers, type Resource } from './resources'
import type { Draft } from './draft'

export type McpSpec = {
  locked?: boolean
  source?: string
  transport: 'stdio' | 'http'
  global: boolean
  command?: string
  args?: string[]
  envVars?: string[]
  cwd?: string
  url?: string
  tokenEnv?: string
  tools?: string[]
  allowed?: string[]
}
// An omitted key inherits the global setting. [] uses the server's default tool set.
export type McpSelection = Record<string, string[] | false>
type Plan = Record<string, { revision: string; enabled: boolean; tools: string[] }>

export function available(m: McpSpec) {
  return m.allowed?.length ? m.allowed : m.tools || []
}
export function countTools(m: McpSpec, subset?: string[]) {
  const total = subset ? available(m).length : m.tools?.length || 0
  const n = subset?.length || m.allowed?.length || total
  return total ? (n === total ? n : n + ' / ' + total) + ' 个工具' : '未检测工具'
}

function dependencies(ids: string[], lookup: (id: string) => Resource | undefined): McpSelection {
  const deps: McpSelection = {}
  const visited = new Set<string>()
  function visit(id: string) {
    if (visited.has(id)) return
    visited.add(id)
    const item = lookup(id)
    if (!item || item.builtin) return
    if (item.mcp) {
      deps[id] = []
      return
    }
    if (!item.skill) {
      item.refs.forEach(visit)
      return
    }
    // A skill's MCP links grant its selected tools, not a direct service reference.
    for (const id of item.refs) {
      const tools = item.mcpTools?.[id] ?? []
      const prior = deps[id]
      deps[id] = !prior ? tools : !prior.length || !tools.length ? [] : [...new Set([...prior, ...tools])]
    }
  }
  ids.forEach(visit)
  return deps
}
export function taskMcp(ids: string[], entries: Resource[]) {
  for (const r of entries) {
    if (r.mcp && byId(r.id)?.revision !== r.revision) throw Error('MCP 配置已变化，请核对任务')
  }
  const snapshot = new Map(entries.map((r) => [r.id, r]))
  return dependencies(ids, (id) => snapshot.get(id))
}
export function resolveMcp(current?: McpSelection, draft?: Draft, app = false, role?: Record<string, string[]>) {
  const ids = draft?.files.flatMap((f) => (f.kind === 'resource' && f.data ? [f.data] : [])) || []
  const deps = dependencies(ids, byId)
  const selection: McpSelection = { ...current, ...draft?.mcp }
  let error = ''
  for (const [id, tools] of Object.entries(deps)) {
    // A skill can narrow the default. Keep an explicit, narrower session selection.
    const explicit = selection[id]
    if (tools && tools.length && explicit && explicit.length) {
      const common = tools.filter((t) => explicit.includes(t))
      if (!common.length) error = '技能所需的 MCP 工具与当前选择冲突，请调整工具范围或恢复默认'
      else selection[id] = common
    } else selection[id] = tools && tools.length ? tools : explicit || []
  }
  // Keep the session's own settings separate. Role services exist only for
  // this turn, including when they overlap with a skill explicitly attached.
  const persistent = { ...selection }
  for (const [id, tools] of Object.entries(role || {})) {
    const service = byId(id)
    if (!service?.mcp || service.builtin) {
      error = '角色关联的 MCP 服务已失效，请重新选择'
      continue
    }
    const explicit = draft?.mcp?.[id] ?? current?.[id]
    if (explicit === false) {
      error = service.name + ' 已在会话中关闭，请调整 MCP 设置或角色'
      continue
    }
    const attached = deps[id]
    let wanted = tools
    if (attached) wanted = !tools.length || !attached.length ? [] : [...new Set([...tools, ...attached])]
    if (explicit?.length) {
      const common = wanted.length ? wanted.filter((t) => explicit.includes(t)) : explicit
      if (!common.length) error = service.name + ' 与当前工具范围冲突 · ' + wanted.join('、')
      else selection[id] = common
    } else selection[id] = wanted
  }
  const config: Plan = {}
  for (const id of Object.keys(selection)) {
    if (!byId(id)?.mcp || byId(id)?.builtin) {
      if (draft?.mcp?.[id] || deps[id]) error = '关联的 MCP 服务已失效，请重新选择'
      delete selection[id]
      delete persistent[id]
    }
  }
  for (const r of mcpServers.value) {
    const m = r.mcp!
    const choice = selection[r.id]
    const enabled = choice === undefined ? m.global : choice !== false
    if (!enabled && !m.global && !m.source) continue
    const tools = choice || []
    if (enabled && tools.some((t) => !available(m).includes(t)))
      error = r.name + ' 的可用工具已变化，请重新选择'
    config[r.id] = { revision: r.revision, enabled, tools }
  }
  const key = Object.keys(config).length ? JSON.stringify(config) : ''
  return { selection: persistent, deps, config: key ? config : undefined, key: app ? key + ':app' : key, error }
}

export async function probeService(item: Resource, check?: () => Promise<void>) {
  const tools = await call<string[]>('Board.ProbeMCP', item.id, item.revision)
  const missing = item.mcp!.allowed?.filter((name) => !tools.includes(name))
  if (missing?.length)
    throw Error('工具已不可用 · ' + missing.join('、') + '。保留原工具范围，请编辑服务并调整后重试。')
  if (check) await check()
  if (JSON.stringify(item.mcp!.tools) !== JSON.stringify(tools))
    await writeStore('SaveResource', { ...item, mcp: { ...item.mcp!, tools } })
  return tools
}
