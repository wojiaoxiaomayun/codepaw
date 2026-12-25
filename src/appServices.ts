import { call } from 'mygo-runtime'
import { blankResource, byId, resources, expandResources, type Resource } from './resources'
import { writeStore } from './store'
import { meta, parent } from './appResources'
import {
  checkDependencies,
  checkText,
  existing,
  fail,
  find,
  register,
  review,
  safeText,
  textPage,
  type Field,
  type Params,
} from './appRegistry'
import { probeService, type McpSpec } from './mcp'

const common: Field[] = ['parent', 'tags', 'favorite']
function choose(p: Params, kind: 'Skill' | 'MCP') {
  const r = find(resources.value, p)
  if (r.kind !== kind) fail('请选择 ' + kind)
  return r
}
function prepare(r: Resource, p: Params) {
  r.name = p.name?.trim() ?? r.name
  r.parent = p.parent ?? r.parent
  if (p.tags) r.tags = [...new Set(p.tags)].join(' ')
  r.favorite = p.favorite ?? r.favorite
  r.text = p.text ?? r.text
  checkText(p.name ?? '', p.text ?? '', p.tags?.join(' ') ?? '')
}
function saved(id: string) {
  return byId(id) ?? fail('未找到保存的资源')
}
function skillInfo(r: Resource) {
  return {
    ...meta(r),
    description: safeText(r.skill!.description),
    hash: r.skill!.hash,
    files: r.skill!.files ?? [],
    refs: r.refs,
    mcpTools: r.mcpTools,
  }
}
async function readSkill(r: Resource) {
  if (r.builtin) return r
  const loaded = await call<Resource>('Board.ReadSkill', r.id)
  return { ...r, name: loaded.name, text: loaded.text, skill: loaded.skill, skillEdits: loaded.skillEdits }
}
register(
  'resources',
  'get_skill',
  '查看技能指令、依赖和文件，可指定 file 读取附属文本',
  existing,
  ['file', 'offset', 'length'],
  review,
  async (p, c) => {
    const entry = choose(p, 'Skill'),
      r = await readSkill(entry)
    if (p.file && !r.skill?.files?.includes(p.file)) fail('找不到技能附属文件')
    const body = p.file ? await call<string>('Board.SkillFileText', r.id, r.skill!.hash, p.file) : r.text
    const part = textPage(safeText(body), p, 16000)
    await c.confirm({ 技能: r.name, 文件: p.file ?? 'SKILL.md', 发送给当前会话: part.text })
    choose(p, 'Skill')
    return { ...skillInfo(r), external: entry.skill!.hash !== r.skill!.hash, file: p.file, ...part }
  },
)
const skillFields: Field[] = ['refs', 'mcpTools', 'addFiles', 'addFilePaths', ...common]
for (const action of ['create_skill', 'update_skill', 'duplicate_skill'] as const) {
  const create = action === 'create_skill',
    copy = action === 'duplicate_skill'
  register(
    'resources',
    action,
    create
      ? '新建普通技能'
      : copy
        ? '复制技能为普通技能，复制内置说明不会授予内置能力'
        : '编辑技能指令、附属文件和依赖',
    create ? ['name', 'description', 'text'] : existing,
    create ? skillFields : ['name', 'description', 'text', 'removeFiles', 'hash', ...skillFields],
    review,
    async (p, c) => {
      const before = create ? undefined : choose(p, 'Skill')
      if (before?.builtin && !copy) fail('请用 duplicate_skill 将内置说明复制为普通技能')
      let r = before && !before.builtin ? await readSkill(before) : blankResource('', 'Skill')
      if (before?.builtin) {
        r.name = 'codepaw'
        r.text = before.text
        r.skill!.description = 'CodePaw 操作说明副本，不包含内置权限'
      }
      if (
        before &&
        !before.builtin &&
        ((p.hash !== undefined && p.hash !== r.skill!.hash) ||
          (!copy &&
            p.hash === undefined &&
            r.skill!.hash !== before.skill!.hash &&
            (p.text !== undefined ||
              p.description !== undefined ||
              p.addFiles ||
              p.addFilePaths ||
              p.removeFiles)))
      )
        fail('技能已变化，请用 get_skill 读取当前 hash 再保存')
      if (copy) Object.assign(r, { id: crypto.randomUUID(), revision: '', name: r.name + '-copy' })
      prepare(r, p)
      if (p.description !== undefined) r.skill = { ...r.skill!, description: p.description }
      checkText(p.description ?? '')
      for (const body of Object.values(p.addFiles ?? {})) checkText(body)
      if (p.refs) r.refs = [...new Set(p.refs)]
      if (p.mcpTools) r.refs = [...new Set([...r.refs, ...Object.keys(p.mcpTools)])]
      r.mcpTools = Object.fromEntries(
        Object.entries({ ...r.mcpTools, ...p.mcpTools }).filter(
          ([id, names]) => names.length && r.refs.includes(id),
        ),
      )
      r.skillEdits = { ...r.skillEdits, remove: p.removeFiles, inline: p.addFiles }
      const deps = expandResources([r.id], r).entries.filter((x) => x.id !== r.id)
      const dest = parent(r.parent)
      await c.confirm({
        技能: r.name,
        分组: dest,
        说明: r.skill!.description,
        指令: safeText(r.text),
        依赖: deps.map((x) => x.name),
        工具: r.mcpTools,
        写入文件: p.addFiles,
        本地文件: p.addFilePaths,
        移除文件: p.removeFiles,
      })
      if (before) choose(p, 'Skill')
      if (dest !== parent(r.parent)) fail('分组已变化')
      if (p.addFilePaths) {
        r.skillEdits.add = await call<Record<string, string>>(
          'Board.AppSkillFiles',
          c.notice.id,
          c.notice.grant,
        )
        await c.check()
      }
      checkDependencies(deps)
      await writeStore('SaveResource', r)
      return skillInfo(saved(r.id))
    },
  )
}
register('resources', 'search_skills', '在线搜索可导入的技能', ['query'], [], review, async (p, c) => {
  await c.confirm({ 在线搜索: p.query })
  return { items: await call('Board.SearchSkills', p.query) }
})
type Candidate = { name: string; description: string; path: string }
for (const preview of [true, false]) {
  register(
    'resources',
    preview ? 'preview_skill' : 'import_skill',
    preview
      ? '列出本地目录、ZIP 或远程仓库中的技能候选'
      : '从本地目录、ZIP 或远程仓库导入技能，多个候选用 index 指定',
    ['mode'],
    ['source', 'path', 'name', 'index', ...(preview ? [] : common)],
    review,
    async (p, c) => {
      if (p.mode === 'remote' && !p.source) fail('请提供远程技能 source')
      const job = crypto.randomUUID(),
        dest = parent(p.parent ?? '')
      await c.confirm({
        来源: p.mode,
        位置: p.mode === 'remote' ? p.source : p.path || '本机选择',
        远程技能: p.name,
        序号: p.index,
        目标分组: preview ? undefined : dest,
      })
      try {
        let loaded: Resource | null
        if (p.mode === 'folder') {
          loaded = p.path
            ? await call<Resource>('Board.AppReadSkillFolder', c.notice.id, c.notice.grant)
            : await call<Resource | null>('Board.ReadSkill', '')
        } else {
          const items =
            p.mode === 'zip' && p.path
              ? await call<Candidate[]>('Board.AppPrepareSkillZip', c.notice.id, c.notice.grant, job)
              : await call<Candidate[] | null>(
                  'Board.PrepareSkillImport',
                  job,
                  p.mode,
                  p.source ?? '',
                  p.name ?? '',
                )
          if (!items?.length) fail('未选择技能')
          if ((preview && p.index === undefined) || (items.length > 1 && p.index === undefined))
            return {
              imported: false,
              items: items.map(({ name, path, description }, index) => ({
                index,
                name,
                path,
                description: safeText(description),
              })),
            }
          loaded = await call<Resource>('Board.ReadImportedSkill', job, p.index ?? 0)
        }
        if (!loaded?.skill) fail('未选择技能目录')
        const r = {
          ...blankResource(p.parent, 'Skill'),
          name: loaded.name,
          text: loaded.text,
          skill: loaded.skill,
          skillEdits: loaded.skillEdits,
        }
        if (preview)
          return {
            imported: false,
            items: [
              {
                index: p.index ?? 0,
                name: r.name,
                description: safeText(r.skill.description),
                files: r.skill.files,
                hash: r.skill.hash,
              },
            ],
          }
        prepare(r, { ...p, name: r.name })
        checkText(r.text, r.skill.description)
        await c.check()
        await writeStore('SaveResource', r)
        return { ...skillInfo(saved(r.id)), imported: true }
      } finally {
        if (p.mode !== 'folder') await call('Board.ReleaseSkillImport', job).catch(() => {})
      }
    },
  )
}
register(
  'resources',
  'publish_skill',
  '安装技能到全局或项目，或导出到指定目录',
  [...existing, 'mode'],
  ['path'],
  review,
  async (p, c) => {
    const r = choose(p, 'Skill')
    if (r.builtin) fail('请先用 duplicate_skill 复制内置技能')
    await c.confirm({
      技能: r.name,
      位置: p.mode,
      目录: p.mode === 'global' ? 'Codex 全局' : p.path || '本机选择',
    })
    choose(p, 'Skill')
    const path =
      p.path && p.mode !== 'global'
        ? await call<string>('Board.AppPublishSkill', c.notice.id, c.notice.grant)
        : await call<string>('Board.PublishSkill', p.id, p.revision, p.mode)
    return { published: !!path, path }
  },
)

const connection: Field[] = ['transport', 'command', 'args', 'envVars', 'dir', 'url', 'tokenEnv']
const serverFields: Field[] = [...common, 'text', 'global', 'allowed', ...connection]
function serverInfo(r: Resource) {
  const m = r.mcp!
  return {
    ...meta(r),
    transport: m.transport,
    global: m.global,
    tools: m.tools ?? [],
    allowed: m.allowed ?? [],
    source: m.source,
    locked: !!m.locked,
  }
}
function connectionInfo(m: McpSpec) {
  return m.locked || m.source
    ? {}
    : {
        command: safeText(m.command ?? ''),
        args: m.args?.map(safeText),
        envVars: m.envVars,
        dir: m.cwd,
        url: safeText(m.url ?? ''),
        tokenEnv: m.tokenEnv,
      }
}
register(
  'resources',
  'get_mcp',
  '查看 MCP 服务连接参数和工具范围，受保护的连接只返回元数据',
  existing,
  [],
  review,
  async (p, c) => {
    const r = choose(p, 'MCP')
    const data = { ...serverInfo(r), ...connectionInfo(r.mcp!), text: safeText(r.text) }
    await c.confirm({ 发送给当前会话: data })
    choose(p, 'MCP')
    return data
  },
)
for (const action of ['create_mcp', 'update_mcp', 'duplicate_mcp'] as const) {
  const create = action === 'create_mcp',
    copy = action === 'duplicate_mcp'
  register(
    'resources',
    action,
    create
      ? '新建 MCP 服务，保存后可用 probe_mcp 发现工具'
      : copy
        ? '复制本地 MCP 服务，默认关闭全局启用'
        : '更新服务配置、全局启用或工具范围',
    create ? ['name'] : existing,
    create ? serverFields : ['name', ...serverFields],
    review,
    async (p, c) => {
      const before = create ? undefined : choose(p, 'MCP')
      if (before?.builtin) fail('内置 MCP 由内置技能管理')
      const r = before ? { ...before } : blankResource('', 'MCP')
      const m: McpSpec = { ...r.mcp! }
      if ((m.locked || m.source) && (copy || connection.some((k) => p[k] !== undefined)))
        fail('导入连接由源配置管理，可修改名称、全局启用与工具范围。更换连接请重新导入')
      if (copy) Object.assign(r, { id: crypto.randomUUID(), revision: '', name: r.name + ' 副本' })
      prepare(r, p)
      checkText(p.command ?? '', p.url ?? '', ...(p.args ?? []))
      for (const key of ['transport', 'command', 'args', 'envVars', 'url', 'tokenEnv', 'allowed'] as const)
        if (p[key] !== undefined) Object.assign(m, { [key]: p[key] })
      if (p.dir !== undefined) m.cwd = p.dir
      m.global = p.global ?? (copy ? false : m.global)
      r.mcp = m
      const dest = parent(r.parent)
      await c.confirm({
        服务: r.name,
        分组: dest,
        传输: m.transport,
        配置: connectionInfo(m),
        说明: r.text,
        全局启用: m.global,
        工具范围: m.allowed?.length ? m.allowed : '全部',
      })
      if (before) choose(p, 'MCP')
      if (dest !== parent(r.parent)) fail('分组已变化')
      await writeStore('SaveResource', r)
      return serverInfo(saved(r.id))
    },
  )
}
register(
  'resources',
  'probe_mcp',
  '测试已保存的 MCP 连接并更新工具清单',
  existing,
  [],
  review,
  async (p, c) => {
    const r = choose(p, 'MCP')
    await c.confirm({
      服务: r.name,
      配置: connectionInfo(r.mcp!),
      操作: '启动或连接服务，查询并保存工具清单',
    })
    choose(p, 'MCP')
    const tools = await probeService(r, c.check)
    return { ...serverInfo(saved(p.id)), tools }
  },
)
for (const preview of [true, false]) {
  register(
    'resources',
    preview ? 'preview_mcp' : 'import_mcp',
    preview ? '列出全局 MCP 或预览 json 中的服务' : '按名称从全局配置或 JSON 导入 MCP，凭据沿用界面存储方式',
    preview ? [] : ['names'],
    preview ? ['json'] : ['json', 'parent'],
    review,
    async (p, c) => {
      const json = p.json !== undefined
      const entries = await call<
        {
          name: string
          transport: string
          enabled?: boolean
          target?: string
          locked?: boolean
          problem?: string
        }[]
      >(json ? 'Board.PreviewMCPJSON' : 'Board.ListMCPImports', ...(json ? [p.json] : []))
      const items = (entries ?? []).map(({ name, transport, enabled, target, locked, problem }) => ({
        name,
        transport,
        enabled,
        target: target ? safeText(target) : undefined,
        locked,
        problem,
      }))
      if (!preview && !p.names.length) fail('请选择需要导入的服务')
      await c.confirm({
        来源: json ? 'JSON' : 'Codex 全局配置',
        服务: preview ? items : items.filter((i) => p.names.includes(i.name)),
        目标分组: preview ? undefined : parent(p.parent ?? ''),
      })
      if (preview) return { items }
      const id = json
        ? await writeStore<string>('ImportMCPJSON', p.json, p.names, p.parent ?? '')
        : await writeStore<string>('ImportMCP', p.names, p.parent ?? '')
      return {
        id,
        items: resources.value
          .filter((r) => r.mcp && !r.builtin && p.names.includes(json ? r.name : (r.mcp.source ?? '')))
          .map(serverInfo),
      }
    },
  )
}
