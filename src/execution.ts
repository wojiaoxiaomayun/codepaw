import type { Item, Session } from './board'

const labels: Record<string, string> = {
  commandExecution: '执行命令',
  fileChange: '编辑文件',
  mcpToolCall: '调用工具',
  dynamicToolCall: '调用工具',
  webSearch: '搜索网页',
  collabAgentToolCall: '协作任务',
  imageView: '查看图片',
  imageGeneration: '生成图片',
  contextCompaction: '压缩上下文',
}
export const isExecution = (i: Item) => Object.hasOwn(labels, i.type)

// ImageGenerationItem.status comes from the image backend, unlike the
// camelCase status shared by the other app-server tools.
export function imagePending(item: Item) {
  return (
    item.type === 'imageGeneration' &&
    ['inProgress', 'in_progress', 'generating', 'queued', 'pending'].includes(item.status || '')
  )
}

// Older versions of the server omit lifecycle timestamps on some tools.
export function recordStep(item: Item, old: Item | undefined, started: boolean) {
  const now = Date.now()
  item.live = started && (!item.status || item.status === 'inProgress' || imagePending(item))
  item.startedAtMs ??= old?.startedAtMs ?? (item.live ? now : undefined)
  if (item.live) item.status = 'inProgress'
  else {
    item.status ??= 'completed'
    item.completedAtMs ??= old?.completedAtMs ?? now
    item.durationMs ??= old?.durationMs
  }
  if (item.aggregatedOutput) item.truncated = item.aggregatedOutput.length > 100000
}

export function settleStep(i: Item, status: Session['status']) {
  i.live = false
  i.completedAtMs = Date.now()
  i.status = status === 'done' ? 'completed' : status
}

export function stepState(i: Item) {
  if (i.live) return '执行中'
  if (i.status === 'declined') return '已拒绝'
  if (i.status === 'interrupted') return '已停止'
  if (i.status === 'failed' || i.success === false || i.error || i.exitCode) return '失败'
  if (i.status === 'inProgress') return '未结束'
  return '完成'
}
export function stepTime(i: Item, now: number) {
  if (i.durationMs != null) return i.durationMs
  const end = i.live ? now : i.completedAtMs
  if (i.startedAtMs != null && end != null) return Math.max(0, end - i.startedAtMs)
}

export function formatTime(ms?: number) {
  if (ms == null) return ''
  if (ms < 1000) return Math.round(ms) + ' ms'
  if (ms < 60000) return Number((ms / 1000).toFixed(1)) + ' 秒'
  return Math.floor(ms / 60000) + ' 分 ' + Math.floor((ms / 1000) % 60) + ' 秒'
}

// Only shorten the common PowerShell launcher for display. The tooltip keeps the exact input.
export function commandSummary(command: string) {
  const body = command.replace(
    /^(?:"[^"]*\\(?:powershell|pwsh)\.exe"|(?:powershell|pwsh)(?:\.exe)?)\s+(?:-NoProfile\s+)?-Command\s+/i,
    '',
  )
  if (body === command) return command
  return (
    body
      .replace(/^(['"])([\s\S]*)\1$/, '$2')
      .replace(
        /^(?:\[Console\]::OutputEncoding\s*=\s*\[System\.Text\.Encoding\]::UTF8;\s*)?(?:\$OutputEncoding\s*=\s*\[System\.Text\.Encoding\]::UTF8;\s*)?/i,
        '',
      ) || command
  )
}

export function stepTitle(i: Item) {
  if (i.type === 'mcpToolCall' && i.server === 'codepaw_refs' && i.tool === 'read_role_resource') {
    const output = outputContent(i)
    try {
      const page = JSON.parse(typeof output === 'string' ? output : output[0]?.text || '')
      if (typeof page.name === 'string') return '已读角色资料 · ' + page.name
    } catch { /* Pending and rejected requests have no document page. */ }
    return i.error || i.status === 'failed' ? '读取角色资料失败' : '读取角色资料'
  }
  const actions = i.commandActions
    ?.map((a) => {
      if (a.type === 'read') return '读取 ' + (a.path || a.name || '文件')
      if (a.type === 'listFiles') return '列出目录 ' + (a.path || '')
      if (a.type === 'search') return ['搜索', a.query, a.path].filter(Boolean).join(' ')
    })
    .filter(Boolean)
  if (actions?.length) return actions.join(' · ')
  const info = [i.server, i.tool, i.query, i.path].filter(Boolean).join(' / ')
  return info ? labels[i.type] + ' · ' + info : labels[i.type]
}

function outputContent(i: Item) {
  // Only expose text results. Tool arguments, metadata and binary payloads
  // are not console output and can contain private or very large values.
  if (i.type === 'mcpToolCall' || i.type === 'dynamicToolCall') {
    const result = i.result as { content?: { text?: string }[] } | null
    const content = i.contentItems ?? result?.content
    if (Array.isArray(content)) return content
    if (typeof i.result === 'string') return i.result
  }
  return i.aggregatedOutput || ''
}

function outputError(i: Item) {
  return typeof i.error === 'string' ? i.error : (i.error as { message?: string } | null)?.message
}

// A collapsed step needs only a presence check. Don't build a log string
// for every tool in a group when the user opens the command list.
export function hasStepOutput(i: Item) {
  const content = outputContent(i)
  return !!outputError(i) || (typeof content === 'string' ? !!content : content.some((part) => !!part?.text))
}

export function stepOutput(i: Item) {
  const content = outputContent(i)
  let text = typeof content === 'string' ? content : content.map((part) => part?.text).filter(Boolean).join('\n')
  const error = outputError(i)
  if (error) text = text ? text + '\n' + error : error
  return i.truncated || text.length > 100000 ? '… 仅显示最后 10 万个字符\n' + text.slice(-100000) : text
}
