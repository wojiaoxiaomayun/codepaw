import { call } from 'mygo-runtime'
import type { SessionConfig } from './defaults'
import { runThread, type Run, type WindowsSandboxStatus } from './tasks'
import { safeText } from './appRegistry'

const savedDescription =
  '返回保存后的 id、revision、documentHash、workspace、roleId（已绑定时）、model、effort、access 和 autoLearn。空模型跟随 Codex，空强度跟随模型。'
export const taskOutputs: Record<string, string> = {
  get: '返回磁盘上的 TASK.md 和 documentHash。external 表示文件与上次保存的内容不同，传 includeDefaults 可读取非敏感的固定默认值。',
  create: savedDescription,
  update: savedDescription,
  duplicate: savedDescription,
  runs: '按时间倒序返回 runId、配置、实际权限、发送状态、turnId 与原因代码。单次详情用 diagnose。',
  diagnose:
    'task、defaults、currentWindowsSandbox 为当前值。run 为指定或最近一次执行，无记录为 null。run.role 为执行时记录的角色与依赖版本，未记录时为空。run.configured 表示当时保存的设置，effectiveAccess 表示实际权限，turn 表示发送参数。messageSent 为是否已发送，null 表示无法确认。结合 stage、error、downgradeReason、windowsSandbox 诊断，缺失的历史信息不能用当前设置推断。',
  result:
    '返回单次执行的权限和发送诊断、摘要、错误、结构化结果及产出文件。learned 列出已更新的任务经验文件，learningError 表示更新失败。仅排查问题时优先用 diagnose。',
}

export function savedOptions({ model, effort, access }: SessionConfig) {
  return { model: safeText(model), effort: safeText(effort), access }
}

// Older versions stored the requested settings only inside the input snapshot.
// Never substitute today's settings for a missing historical observation.
export async function historicalConfigs(taskId: string, rows: Run[]): Promise<Record<string, SessionConfig>> {
  const ids = rows.filter((r) => !r.configured && r.start).map((r) => r.id)
  if (!ids.length) return {}
  return (await call<Record<string, SessionConfig>>('Board.TaskRunConfigs', taskId, ids)) || {}
}

function messageSent(r: Run) {
  if (r.turnId || r.status === 'done' || r.status === 'waiting' || r.tokens > 0) return true
  if (
    r.status === 'queued' ||
    r.status === 'skipped' ||
    r.start === 0 ||
    /消息未发送|未发送给 Codex/.test(r.error)
  )
    return false
  // A transport error in turn/start need not mean that the server rejected
  // the message. In particular, never advise an automatic retry in this case.
  if (
    r.status === 'failed' &&
    r.runtime &&
    r.runtime.stage !== 'turn/start' &&
    r.runtime.stage !== 'execution'
  )
    return false
  return null
}

function sandboxHint(status?: WindowsSandboxStatus) {
  if (status?.mode === 'disabled') return 'Windows 沙箱配置为禁用。'
  if (status?.readiness === 'notConfigured') return 'Windows 沙箱未配置。'
  if (status?.readiness === 'updateRequired') return 'Windows 沙箱需要更新。'
  return '没有证据确认 Windows 沙箱是原因。'
}

export function runDiagnosis(r: Run, snapshot?: SessionConfig) {
  const config = r.configured ?? snapshot
  const rt = r.runtime
  const expected = config ? (config.access === 'full' ? 'never' : 'on-request') : null
  const oldReadOnly = !rt && /Codex 仅允许只读.*消息未发送/.test(r.error)
  const effectiveAccess = rt?.effectiveAccess ?? (r.readOnlyFallback || oldReadOnly ? 'read-only' : null)
  const approvalMismatch =
    (rt?.approvalPolicy && expected && rt.approvalPolicy !== expected) ||
    (!rt && /审批策略与选择不一致/.test(r.error))
  const changed = config && effectiveAccess && config.access !== effectiveAccess
  const downgraded = !!(changed && (effectiveAccess === 'read-only' || config.access === 'full'))
  const sent = messageSent(r)
  const stage = r.turnId
    ? 'execution'
    : (rt?.stage ?? (oldReadOnly || approvalMismatch ? 'permissions' : null))
  const reasonCode = approvalMismatch
    ? 'approval_mismatch'
    : downgraded
      ? 'access_downgraded'
      : changed
        ? 'access_mismatch'
        : oldReadOnly
          ? 'codex_read_only'
          : r.status === 'failed'
            ? 'failed'
            : null
  return {
    role: r.role
      ? {
          ...r.role,
          name: safeText(r.role.name),
          sources: r.role.sources?.map(safeText),
          dependencies: Object.fromEntries(
            Object.entries(r.role.dependencies).map(([id, x]) => [id, { ...x, name: safeText(x.name) }]),
          ),
        }
      : null,
    configured: config ? savedOptions(config) : null,
    configurationSource: r.configured ? 'run' : snapshot ? 'snapshot' : 'unknown',
    requestedAccess: config?.access ?? null,
    effectiveAccess,
    accessSource: rt?.effectiveAccess
      ? rt.threadSource
      : r.readOnlyFallback
        ? 'readOnlyFallback'
        : oldReadOnly
          ? 'error'
          : null,
    sandboxPolicy: rt?.sandboxPolicy ?? null,
    expectedApprovalPolicy: expected,
    approvalPolicy: rt?.approvalPolicy ?? null,
    threadModel: rt?.threadModel ? safeText(rt.threadModel) : null,
    threadEffort: rt?.threadEffort ? safeText(rt.threadEffort) : null,
    turn: rt?.turn ? savedOptions(rt.turn) : null,
    stage,
    messageSent: sent,
    threadId: runThread(r) || '',
    turnId: r.turnId || null,
    readOnlyFallback: !!r.readOnlyFallback,
    reasonCode,
    downgradeReason: downgraded
      ? 'Codex 返回的文件权限低于任务配置。' +
        (config.access === 'workspace' ? sandboxHint(r.windowsSandbox) : '')
      : null,
    windowsSandbox: r.windowsSandbox ?? null,
  }
}
