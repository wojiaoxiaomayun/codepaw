import { nextTick, shallowRef, toRaw } from 'vue'
import { call } from 'mygo-runtime'
import { view, type Session } from './board'
import { inputs, type Draft } from './draft'
import { byId } from './resources'
import { roles, roleTarget, avatarOf, type Role } from './roles'
import { collection, writeStore } from './store'
import type { Parameter, Values } from './parameters'
import { checkField } from './sensitiveText'
import { resolveMcp } from './mcp'
import { appInChat, selectsApp } from './codepaw'

export type RoleChoice = Pick<Role, 'id' | 'name' | 'revision' | 'avatar'> & {
  versions?: Record<string, string>
}
export function choice(r: Role): RoleChoice {
  return { id: r.id, name: r.name, revision: r.revision, avatar: avatarOf(r) }
}
export function liveRole(ref?: RoleChoice | null) {
  return ref ? roles.value.find((r) => r.id === ref.id) : undefined
}
function threadRole(thread: string) {
  return collection<{ thread: string; role: string }>('threadRoles').find((row) => row.thread === thread)
    ?.role
}
export function savedRole(thread: string) {
  const id = threadRole(thread)
  const r = id && roles.value.find((item) => item.id === id)
  return r ? choice(r) : undefined
}

// Serialize quick changes, including a switch while the first turn is starting.
const writes = new WeakMap<Session, Promise<void>>()
export function persistRole(s: Session) {
  if (!s.threadId || !s.roleReady) return
  const save = async () => {
    const id = s.role?.id || ''
    try {
      if ((threadRole(s.threadId) || '') !== id) await writeStore('BindThreadRole', s.threadId, id, s.title)
      s.roleProblem = ''
    } catch (e) {
      s.roleProblem = '角色绑定保存失败 · ' + String(e)
    }
  }
  const pending = (writes.get(s) || Promise.resolve()).then(save)
  writes.set(s, pending)
  return pending
}
export function setRole(s: Session, r?: Role) {
  s.role = r ? choice(r) : null
  void persistRole(s)
}
export const roleOrigin = shallowRef<{ draft: Draft; session?: Session }>()
export function manageRoles(draft: Draft, session?: Session) {
  roleOrigin.value = { draft, session }
  roleTarget.value = { id: (session ? session.role : draft.role)?.id }
  view.value = 'roles'
}
export function backToChat(apply?: Role) {
  if (!roleOrigin.value) return
  const { session, draft } = roleOrigin.value
  if (apply) {
    if (session) setRole(session, apply)
    else draft.role = choice(apply)
  }
  roleOrigin.value = undefined
  view.value = 'all'
  nextTick(() => {
    const root = session ? document.getElementById(session.key) : document.querySelector('.welcome')
    root?.querySelector<HTMLElement>('.ProseMirror,textarea')?.focus({ preventScroll: true })
  })
}
function refs(draft?: Draft) {
  return (
    draft?.files.flatMap((f) =>
      f.kind === 'resource' && f.data && !byId(f.data)?.builtin ? [f.data] : [],
    ) || []
  )
}
export function queuedRole(ref: RoleChoice | null | undefined, draft: Draft) {
  const r = liveRole(ref)
  if (!r) return ref ?? null
  const versions: Record<string, string> = {}
  function visit(id: string) {
    if (Object.hasOwn(versions, id)) return
    const item = byId(id)
    versions[id] = item?.revision || ''
    item?.refs.forEach(visit)
    item?.params?.forEach((p) => {
      if (p.kind === 'resource' && p.value) visit(p.value)
    })
  }
  r.groups.forEach((g) => g.members.forEach(visit))
  refs(draft).forEach(visit)
  return { ...choice(r), versions }
}
export function changedRole(ref: RoleChoice) {
  return (
    liveRole(ref)?.revision !== ref.revision ||
    Object.entries(ref.versions || {}).some(([id, v]) => byId(id)?.revision !== v)
  )
}

export type TurnPlan = {
  stamp: string
  text: string
  fields: Parameter[]
  demand: { key: string; name: string; summary: string }[]
  versions: Record<string, string>
  tools: Record<string, string[]>
  sources: string[] | null
  problem?: string
  body?: string
  instructions?: string
}
type Review = {
  role: Role
  draft?: Draft
  session?: Session
  submit?: (plan?: Prepared) => void
  notice?: string
  task?: { refs: string[]; text: string; params?: Parameter[]; appAccess?: string }
  action?: string
}
export const reviewing = shallowRef<Review>()
export function reviewRole(role: Role, draft?: Draft, session?: Session) {
  if (!reviewing.value) reviewing.value = { role, draft, session }
}
export function roleInputs(draft: Draft) {
  // Built-in permissions still require the actual explicit attachment.
  return inputs({
    ...draft,
    files: draft.files.filter((f) => f.kind !== 'resource' || byId(f.data || '')?.builtin),
  })
}
export async function calculateRole(review: Review, values: Values = {}) {
  const { role, draft, session } = review
  const r = liveRole(role)
  if (!r) throw Error('角色已删除 · ' + role.name + '，请重新选择或恢复默认')
  for (const [key, value] of Object.entries(values)) checkField(key, value)
  const task = review.task
  const req = {
    id: r.id,
    revision: r.revision,
    refs: task?.refs ?? refs(draft),
    values,
    task: task ? { params: task.params, text: task.text } : undefined,
  }
  const plan = await call<TurnPlan>('Board.PreviewRoleTurn', req)
  const app = task ? !!task.appAccess : !!draft && (selectsApp(draft) || appInChat(session?.threadId || ''))
  const mcp = resolveMcp(session?.mcp, draft, app, plan.tools)
  const input = task
    ? [{ type: 'text' as const, text: plan.instructions || task.text }]
    : draft
      ? roleInputs(draft)
      : []
  const builtin =
    draft?.files
      .filter((f) => f.kind === 'resource' && byId(f.data || '')?.builtin)
      .map((f) => byId(f.data!)!.text.length)
      .reduce((a, b) => a + b, 0) || 0
  if (builtin && plan.text.length + builtin > 128000)
    plan.problem = '角色和内置技能超过 128,000 字符，请移除附件或改为按需读取'
  return { role: r, req: { ...req, stamp: plan.stamp }, plan, mcp, input, app }
}
export type WorkRole = Pick<RoleChoice, 'id' | 'name' | 'revision' | 'avatar'> & {
  dependencies: Record<string, { name: string; revision: string }>
  sources?: string[] | null
}
export type WorkPlan = {
  role: WorkRole
  req: { id: string; revision: string; stamp: string; taskRun?: string }
  text: string
  tools: Record<string, string[]>
}
export type QueuedWork = { id: string; stamp: string; values: Values; tools: string }

function workRole(id: string) {
  const r = roles.value.find((item) => item.id === id)
  if (!r) throw Error('执行角色已失效，请重新选择')
  return r
}
export function previewWork(id: string, draft?: Draft, task?: Review['task']) {
  if (!reviewing.value) reviewing.value = { role: workRole(id), draft, task }
}
export async function queueWork(id: string, draft: Draft): Promise<QueuedWork | undefined> {
  const review = { role: workRole(id), draft }
  let p: Prepared | undefined = await calculateRole(review)
  if (p.plan.fields.length || p.plan.problem || p.mcp.error) {
    if (reviewing.value) throw Error('请先处理当前角色预览')
    p = await new Promise<Prepared | undefined>((submit) => {
      reviewing.value = { ...review, submit, action: '加入队列' }
    })
  }
  if (p) return { id, stamp: p.plan.stamp, values: p.req.values, tools: p.mcp.key }
}
export async function resolveQueuedWork(queued: QueuedWork, draft: Draft): Promise<WorkPlan> {
  const p = await calculateRole({ role: workRole(queued.id), draft }, queued.values)
  if (p.plan.problem || p.mcp.error) throw Error(p.plan.problem || p.mcp.error)
  if (p.plan.stamp !== queued.stamp || p.mcp.key !== queued.tools)
    throw Error('排队后执行角色、资料或工具已变化，请核对后重新执行')
  const dependencies = Object.fromEntries(
    Object.entries(p.plan.versions).map(([id, revision]) => [id, { name: byId(id)?.name || id, revision }]),
  )
  return {
    role: { ...choice(p.role), dependencies, sources: p.plan.sources },
    req: p.req,
    text: p.plan.text,
    tools: p.plan.tools,
  }
}
export type Prepared = Awaited<ReturnType<typeof calculateRole>>
const previews = new WeakMap<Draft, { id: string; values: Values; stamp: string; tools: string }>()
export function rememberPreview(draft: Draft, prepared: Prepared) {
  const { req, mcp } = prepared
  previews.set(toRaw(draft), { id: req.id, values: { ...req.values }, stamp: req.stamp, tools: mcp.key })
}
export async function prepareRole(s: Session, draft: Draft, ref: RoleChoice, queued: boolean) {
  const role = liveRole(ref)
  if (!role) throw Error('角色已删除 · ' + ref.name + '，请重新选择或恢复默认')
  if (queued && changedRole(ref))
    throw Error('队列中的角色或资料已更新 · ' + ref.name + '，请核对新版或改选角色')
  const review = { role, draft, session: s }
  const previous = previews.get(toRaw(draft))
  const saved = previous?.id === role.id ? previous : undefined
  let prepared: Prepared | undefined
  try {
    prepared = await calculateRole(review, saved?.values)
  } catch (e) {
    if (!saved) throw e
  }
  const changed = saved && (saved.stamp !== prepared?.plan.stamp || saved.tools !== prepared.mcp.key)
  const versions = prepared?.plan.versions
  if (
    queued &&
    versions &&
    Object.entries(ref.versions || {}).some(([id, version]) => versions[id] && versions[id] !== version)
  ) {
    throw Error('排队资料版本已变化，请核对新版后再继续')
  }
  if (!prepared || changed || prepared.plan.fields.length || prepared.plan.problem || prepared.mcp.error) {
    if (reviewing.value) throw Error('请先处理当前角色预览')
    return new Promise<Prepared | undefined>((submit) => {
      reviewing.value = {
        ...review,
        submit,
        notice: changed ? '角色、附件、参数或工具已变化，请核对新版' : undefined,
      }
    })
  }
  return prepared
}
export function previewValues(draft: Draft | undefined, id: string) {
  const saved = draft && previews.get(toRaw(draft))
  return saved?.id === id ? { ...saved.values } : {}
}
