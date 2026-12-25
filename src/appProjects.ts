import { call } from 'mygo-runtime'
import {
  addProjectFolder,
  removeProject,
  sections,
  listThreads,
  findMessage,
  history,
  marks,
  manageThread,
  type Thread,
} from './board'
import {
  saveGroup,
  moveProject,
  projectGroups,
  removeGroup,
  shiftGroup,
  swatches,
  normalize,
  ungrouped,
} from './groups'
import { profileKeys, profileValue, saveProfile } from './profile'
import type { GitStatus } from './git'
import {
  checkText,
  direct,
  fail,
  group,
  match,
  page,
  perPage,
  project,
  register,
  review,
  safeText,
  thread,
  existing,
} from './appRegistry'

function snapshot() {
  return JSON.stringify([projectGroups.value, sections.value])
}
function checkGroups(before: string) {
  if (before !== snapshot()) fail('项目或分组已变化，请重新查询')
}
register('projects', 'list', '查看项目、分组、颜色和顺序', [], perPage, direct, (p) =>
  page(
    sections.value
      .map((g, index) => ({
        id: g.id,
        name: safeText(g.name),
        paths: g.paths,
        color: g.id === ungrouped ? undefined : g.color,
        index,
      }))
      .filter((g) => match([g.name, ...g.paths].join(' '), p)),
    p,
  ),
)
register('projects', 'add', '将已有文件夹加入项目列表', [], ['path'], review, async (p, c) => {
  const path = p.path || (await call<string>('Board.ChooseFolder'))
  if (!path) fail('未添加项目，请停止操作')
  await c.confirm({ 项目目录: path })
  return { path: await addProjectFolder(path) }
})
register('projects', 'remove', '从项目列表移除，保留磁盘文件和会话', ['path'], [], review, async (p, c) => {
  const path = project(p.path),
    before = snapshot()
  await c.confirm({ 项目: path, 操作: '从 Codex 项目列表移除，保留磁盘文件和会话' })
  checkGroups(before)
  await removeProject(path)
  return { path, removed: true }
})
for (const update of [false, true]) {
  register(
    'projects',
    update ? 'update_group' : 'create_group',
    update ? '编辑分组，paths 替换全部成员' : '新建项目分组',
    update ? ['groupId'] : ['name'],
    update ? ['name', 'color', 'paths'] : ['color', 'paths'],
    review,
    async (p, c) => {
      const prior = update
        ? (projectGroups.value.find((g) => g.id === p.groupId) ?? fail('请选择已有自定义分组'))
        : undefined
      if (update && !p.name && !p.color && !p.paths) fail('请指定修改内容')
      const name = p.name?.trim() ?? prior!.name
      checkText(name)
      if (sections.value.some((g) => g.id !== prior?.id && g.name.toLowerCase() === name.toLowerCase()))
        fail('已存在同名分组')
      const paths = p.paths ? [...new Set(p.paths.map(project))] : (prior?.paths ?? [])
      const next = {
        id: prior?.id ?? crypto.randomUUID(),
        name,
        color: p.color ?? prior?.color ?? swatches[projectGroups.value.length % swatches.length][1],
        paths,
      }
      const before = snapshot()
      await c.confirm({
        原分组: prior?.name,
        分组: name,
        颜色: next.color,
        原成员: prior?.paths,
        保存后成员: paths,
        操作: '已选项目从原组移入，移出的项目回到未分组，不移动磁盘文件',
      })
      checkGroups(before)
      await saveGroup(next)
      return { id: next.id, name, color: next.color, paths: group(next.id).paths }
    },
  )
}
for (const action of ['delete_group', 'reorder_group'] as const) {
  const remove = action === 'delete_group'
  register(
    'projects',
    action,
    remove ? '删除分组，项目回到未分组' : '调整项目分组顺序',
    remove ? ['groupId'] : ['groupId', 'direction'],
    [],
    review,
    async (p, c) => {
      const g = group(p.groupId),
        before = snapshot(),
        delta = p.direction === 'up' ? -1 : 1
      if (g.id === ungrouped) fail('不能修改内置分组')
      const adjacent = projectGroups.value[projectGroups.value.findIndex((x) => x.id === g.id) + delta]
      if (!remove && !adjacent) fail('已在边界')
      await c.confirm({ 分组: g.name, ...(remove ? { 回到未分组: g.paths } : { 交换位置: adjacent.name }) })
      checkGroups(before)
      if (remove) await removeGroup(g.id)
      else await shiftGroup(g.id, delta)
      return { id: g.id, action }
    },
  )
}
register('projects', 'move', '调整项目分组', ['groupId', 'path'], [], review, async (p, c) => {
  const path = project(p.path),
    dest = group(p.groupId)
  const current = sections.value.find((g) => g.paths.some((x) => normalize(x) === normalize(path)))
  await c.confirm({
    项目: path,
    当前分组: current?.name || '未分组',
    目标分组: dest.name,
    操作范围: '仅变更 CodePaw 中的归属，不移动磁盘文件',
  })
  if (group(p.groupId).name !== dest.name || !group(current?.id || '').paths.includes(path))
    fail('项目归属已变化')
  await moveProject(path, dest.id)
  return { path, groupId: dest.id }
})

register(
  'projects',
  'status',
  '查看本地 Git 或 SVN 状态和变更文件名，不读取文件内容',
  ['path'],
  ['offset'],
  direct,
  async (p) => {
    const s = await call<GitStatus>('Board.GitStatus', p.path)
    return {
      system: !s.root ? 'none' : s.svn ? 'svn' : 'git',
      root: s.root,
      revision: s.version,
      branch: s.branch,
      upstream: s.upstream,
      ahead: s.ahead,
      behind: s.behind,
      operation: s.operation,
      ...page(
        (s.files ?? []).map((f) => ({ ...f, path: safeText(f.path) })),
        p,
      ),
    }
  },
)
register(
  'projects',
  'branches',
  '查询本地已知 Git 分支，不访问远端',
  ['path'],
  perPage,
  direct,
  async (p) => {
    const s = await call<{
      version: string
      current: string
      dirty: boolean
      blocked: boolean
      branches: { ref: string; name: string; remote?: string }[]
    }>('Board.GitBranches', p.path)
    return {
      revision: s.version,
      current: s.current,
      dirty: s.dirty,
      blocked: s.blocked,
      ...page(
        (s.branches ?? []).filter((b) => match(b.name, p)),
        p,
      ),
    }
  },
)
type Service = {
  id: string
  name: string
  project?: string
  source: string
  pid: number
  addresses: string[]
}
async function services() {
  const all = await call<Service[]>('Board.ListPortServices')
  return (all ?? []).map(({ id, name, project, source, pid, addresses }) => ({
    id,
    name: safeText(name),
    path: project,
    source,
    pid,
    addresses,
  }))
}
register(
  'projects',
  'ports',
  '查询 CodePaw 跟踪的本机监听服务',
  [],
  ['path', 'offset'],
  direct,
  async (p) => {
    const path = p.path ? project(p.path) : ''
    return page(
      (await services()).filter((s) => !path || normalize(s.path || '') === normalize(path)),
      p,
    )
  },
)
register(
  'projects',
  'stop_port',
  '停止当前监听进程，该进程的所有端口都会关闭',
  ['id', 'port'],
  [],
  review,
  async (p, c) => {
    const s =
      (await services()).find(
        (x) => x.id === p.id && x.addresses.some((addr) => addr.endsWith(':' + p.port)),
      ) ?? fail('端口已变化，请重新查询')
    await c.confirm({ 进程: s.name, 项目: s.path, 进程号: s.pid, 将关闭: s.addresses })
    await call('Board.StopPort', s.id, p.port)
    return { id: s.id, stopped: true }
  },
)

function threadMeta(t: Thread) {
  const pinned = marks.pins.has(t.id),
    favorite = marks.stars.has(t.id)
  return {
    id: t.id,
    title: safeText(t.name || '未命名会话'),
    updatedAt: t.updatedAt,
    cwd: t.cwd,
    pinned,
    favorite,
    revision: [t.updatedAt, Number(pinned), Number(favorite)].join('-'),
  }
}
register(
  'conversations',
  'list',
  '按标题、分组、项目、收藏、置顶或归档筛选，不读取正文',
  [],
  ['query', 'path', 'groupId', 'cursor', 'archived', 'pinned', 'favorite'],
  direct,
  async (p) => {
    if (p.path && p.groupId) fail('请选择项目或分组之一')
    const scope = p.groupId ? group(p.groupId).paths : p.path || undefined
    if (scope && !scope.length) return { items: [] }
    const result = await listThreads('', scope, p.cursor, p.archived ? { archived: true } : {})
    return {
      items: result.data
        .map(threadMeta)
        .filter(
          (t) =>
            match(t.title, p) &&
            (p.pinned === undefined || p.pinned === t.pinned) &&
            (p.favorite === undefined || p.favorite === t.favorite),
        ),
      nextCursor: result.nextCursor,
    }
  },
)
register(
  'conversations',
  'search',
  '按关键词搜索会话标题、提问和回复，返回匹配片段，按 nextCursor 翻页',
  ['query'],
  ['path', 'groupId', 'cursor', 'archived', 'pinned', 'favorite'],
  review,
  async (p, c) => {
    if (p.path && p.groupId) fail('请选择项目或分组之一')
    const scope = p.groupId ? group(p.groupId).paths : p.path || undefined
    if (scope && !scope.length) return { items: [] }
    await c.confirm({
      关键词: safeText(p.query),
      目录: scope ?? '全部',
      归档: !!p.archived,
      范围: '搜索本页会话的标题、提问和回复',
    })
    const result = await listThreads('', scope, p.cursor, p.archived ? { archived: true } : {})
    const items = new Map<
      string,
      ReturnType<typeof threadMeta> & { snippet?: string; itemId?: string; error?: string }
    >()
    let pos = 0
    async function search() {
      while (pos < result.data.length) {
        const t = result.data[pos++],
          meta = threadMeta(t)
        if (
          (p.pinned !== undefined && p.pinned !== meta.pinned) ||
          (p.favorite !== undefined && p.favorite !== meta.favorite)
        )
          continue
        if (match(meta.title, p)) {
          items.set(t.id, meta)
          continue
        }
        try {
          const hit = await findMessage(t, p.query.trim().toLowerCase(), undefined, c.check)
          if (hit) items.set(t.id, { ...meta, itemId: hit.itemId, snippet: safeText(hit.snippet) })
        } catch (e) {
          await c.check()
          items.set(t.id, { ...meta, error: safeText(String(e)) })
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, search))
    await c.check()
    return { items: result.data.flatMap((t) => items.get(t.id) ?? []), nextCursor: result.nextCursor }
  },
)
for (const [action, title] of [
  ['mark', '调整会话收藏和置顶'],
  ['rename', '重命名会话'],
  ['archive', '归档会话'],
  ['unarchive', '恢复归档会话'],
] as const) {
  register(
    'conversations',
    action,
    title,
    action === 'rename' ? [...existing, 'name'] : existing,
    action === 'mark' ? ['favorite', 'pinned'] : [],
    review,
    async (p, c) => {
      if (action === 'mark' && p.pinned === undefined && p.favorite === undefined)
        fail('请指定 pinned 或 favorite')
      if (p.name) checkText(p.name)
      const get = async () => {
        const t = await thread(p.id, action === 'unarchive')
        if (threadMeta(t).revision !== p.revision) fail('会话版本已变化，请重新查询')
        return t
      }
      const t = await get()
      await c.confirm({
        会话: safeText(t.name || '未命名会话'),
        项目: t.cwd,
        '会话 ID': t.id,
        新名称: p.name,
        收藏: p.favorite,
        置顶: p.pinned,
      })
      const current = await get()
      if (current.name !== t.name || current.cwd !== t.cwd) fail('会话已变化，请重新查询')
      await c.check()
      if (action === 'mark') {
        const pins = new Set(marks.pins),
          stars = new Set(marks.stars)
        if (p.pinned !== undefined) p.pinned ? pins.add(t.id) : pins.delete(t.id)
        if (p.favorite !== undefined) p.favorite ? stars.add(t.id) : stars.delete(t.id)
        await saveProfile(
          profileKeys.marks,
          { pins: [...pins], stars: [...stars] },
          profileValue(profileKeys.marks),
        )
      } else {
        await manageThread(current, action, p.name)
        const shown = history.value.find((x) => x.id === t.id)
        if (shown && action === 'rename') shown.name = current.name
      }
      return { id: t.id, action }
    },
  )
}
