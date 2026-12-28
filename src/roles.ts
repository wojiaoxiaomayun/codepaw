import { computed, ref, watch } from 'vue'
import { message, navigate } from './board'
import { collection, writeStore } from './store'
import { byId } from './resources'
import { checkText } from './sensitiveText'

export type RolePart = { text?: string; groupId?: string; resourceId?: string }
export type RoleGroup = { id: string; name: string; mode: 'always' | 'demand'; members: string[] }
export type Role = {
  id: string
  revision: string
  name: string
  summary: string
  avatar: string
  archived: boolean
  description: RolePart[]
  groups: RoleGroup[]
}
export const roles = computed(() => collection<Role>('roles'))
export const modes = [
  { value: 'always', label: '始终使用' },
  { value: 'demand', label: '按需读取' },
]
export const bots = ['星云猫', '嫩芽', '宇航员', '蓝调', '月兔', '蜜蜂'].map((label, i) => ({
  label,
  value: 'bot-' + i,
}))
export const avatarOf = (r: Pick<Role, 'id' | 'avatar'>) =>
  bots.find((bot) => bot.value === r.avatar)?.value || bots[(r.id.charCodeAt(0) || 0) % bots.length].value
export const groupOf = (r: Role, id: string) => r.groups.find((g) => g.members.includes(id))
export function partName(r: Role, p: RolePart) {
  return (
    p.text ??
    (p.groupId ? r.groups.find((g) => g.id === p.groupId)?.name : byId(p.resourceId!)?.name) ??
    '引用失效'
  )
}
export function blankRole(): Role {
  return {
    id: crypto.randomUUID(),
    revision: '',
    name: '',
    summary: '',
    avatar: bots[roles.value.length % bots.length].value,
    archived: false,
    description: [],
    groups: [{ id: 'ungrouped', name: '未分组', mode: 'always', members: [] }],
  }
}
export function cloneRole(r: Role): Role {
  return JSON.parse(JSON.stringify(r))
}
export function duplicateRole(r: Role): Role {
  const copy = cloneRole(r)
  copy.name = r.name.trim() + ' 副本'
  copy.id = crypto.randomUUID()
  copy.revision = ''
  copy.archived = false
  for (const g of copy.groups) {
    if (g.id === 'ungrouped') continue
    const prev = g.id
    g.id = crypto.randomUUID()
    for (const p of copy.description) if (p.groupId === prev) p.groupId = g.id
  }
  return copy
}

export function checkRoleText(r: Role) {
  checkText(
    r.name,
    r.summary,
    ...r.groups.map((g) => g.name),
    r.description.map((p) => p.text || '').join(''),
  )
}

export function newRoleGroup(name: string, mode: RoleGroup['mode'] = 'always'): RoleGroup {
  return { id: crypto.randomUUID(), name: name.trim(), mode, members: [] }
}

export function removeRoleItem(r: Role, g: RoleGroup, id?: string, discard = false) {
  r.description = r.description.map((p) => {
    const match = id
      ? p.resourceId === id
      : p.groupId === g.id || (discard && g.members.includes(p.resourceId!))
    return match ? { text: '@' + partName(r, p) } : p
  })
  if (id) g.members.splice(g.members.indexOf(id), 1)
  else {
    if (!discard) r.groups.find((x) => x.id === 'ungrouped')!.members.push(...g.members)
    r.groups.splice(r.groups.indexOf(g), 1)
  }
}

// The index refers to the destination after removing any existing occurrences.
export function placeMembers(r: Role, ids: string[], to: RoleGroup, index?: number) {
  const moving = new Set(ids)
  for (const group of r.groups) group.members = group.members.filter((id) => !moving.has(id))
  to.members.splice(index ?? to.members.length, 0, ...ids)
}
export function roleSkillName(name: string) {
  return Array.from(
    name
      .trim()
      .toLowerCase()
      .replace(/[^\p{Ll}\p{Lo}\p{Nd}]+/gu, '-'),
  )
    .slice(0, 64)
    .join('')
    .replace(/^-|-$/g, '')
}

// Only a completed create or copy request changes membership. A library
// visit, a cancelled editor or a reverse link never adds a member.
type RoleTarget = { id?: string; member?: string; added?: string; replace?: string; create?: boolean }
export const roleLibrary = ref<{ id?: string; create?: boolean; copy?: boolean }>()
export const roleTarget = ref<RoleTarget>()
export function openRole(target: RoleTarget = {}, fromSession?: string) {
  roleTarget.value = target
  roleLibrary.value = undefined
  navigate('roles', { fromSession })
}
export function openLibrary(id?: string, create = false, copy = false) {
  roleLibrary.value = { id, create, copy }
  navigate('resources')
}

export function useRoleDraft() {
  const draft = ref<Role>()
  const saved = ref('')
  const problem = ref('')
  const saving = ref(false)
  const serialized = computed(() => JSON.stringify(draft.value))
  const dirty = computed(() => !!draft.value && serialized.value !== saved.value)
  const current = computed(() => roles.value.find((r) => r.id === draft.value?.id))
  const conflict = computed(
    () => !saving.value && !!draft.value?.revision && draft.value.revision !== current.value?.revision,
  )
  let timer: number | undefined
  let pending: Promise<boolean> | undefined

  function load(r?: Role, copy = false) {
    clearTimeout(timer)
    problem.value = ''
    draft.value = r && cloneRole(r)
    saved.value = copy ? '' : serialized.value
  }

  async function save() {
    const r = draft.value!
    const snapshot = cloneRole(r)
    saving.value = true
    problem.value = ''
    try {
      checkRoleText(snapshot)
      const revision = await writeStore<string>('SaveRole', snapshot)
      // The IPC response may arrive after further typing or a second window's write.
      if (draft.value === r) {
        snapshot.revision = revision
        r.revision = revision
        saved.value = JSON.stringify(snapshot)
      }
      return true
    } catch (e) {
      problem.value = message(e)
      return false
    } finally {
      saving.value = false
    }
  }

  async function flush(): Promise<boolean> {
    clearTimeout(timer)
    if (pending && !(await pending)) return false
    while (dirty.value && draft.value) {
      if (!draft.value.name.trim()) {
        problem.value = '请填写角色名称'
        return false
      }
      if (conflict.value) return false
      pending ??= save().finally(() => {
        pending = undefined
      })
      if (!(await pending)) return false
    }
    return true
  }
  watch(serialized, () => {
    clearTimeout(timer)
    if (!dirty.value) problem.value = ''
    if (!dirty.value || !draft.value?.name.trim() || conflict.value) return
    timer = window.setTimeout(() => void flush(), 500)
  })
  watch([conflict, dirty], ([changed, edited]) => {
    if (changed && !edited) load(current.value)
  })
  return { draft, dirty, problem, saving, conflict, current, load, flush }
}
