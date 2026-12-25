import { call } from 'mygo-runtime'
import { normalize } from './groups'
import {
  checkText,
  direct,
  existing,
  fail,
  match,
  page,
  perPage,
  project,
  register,
  review,
  safeText,
  textPage,
  type Field,
} from './appRegistry'
import {
  active,
  commands,
  copyCommand,
  currentCommand,
  deletableCommand,
  deleteCommand,
  history,
  importScript,
  newCommand,
  parseEnv,
  saveCommand,
  saveCommands,
  startCommand,
  stop,
  validateCommand,
  type Command,
  type Run,
  type Scripts,
} from './projectCommands'
function runMeta(run: Run) {
  return { runId: run.key, state: run.state, started: run.started, ended: run.ended, exitCode: run.exitCode }
}
function commandMeta(item: Command, path: string) {
  return {
    id: item.id,
    revision: item.revision,
    name: safeText(item.name),
    icon: item.icon,
    dir: safeText(item.dir),
    confirm: item.confirm,
    parallel: item.parallel,
    envKeys: Object.keys(parseEnv(item.env)),
    runs: history(path, item.id).map(runMeta),
  }
}
const commandKey: Field[] = ['path', ...existing]
const commandOptions: Field[] = ['dir', 'icon', 'env', 'confirm', 'parallel']
register(
  'commands',
  'list',
  '查询项目快捷指令与实例状态，含 runId，不含命令正文和环境变量值',
  ['path'],
  perPage,
  direct,
  (p) =>
    page(
      commands(project(p.path))
        .map((item) => commandMeta(item, p.path))
        .filter((item) => match(item.name, p)),
      p,
    ),
)
register('commands', 'get', '读取快捷指令的命令正文', commandKey, [], review, async (p, c) => {
  const path = project(p.path)
  const item = currentCommand(path, p.id, p.revision)
  checkText(item.command)
  await c.confirm({ 项目: path, 指令: item.name, 发送给当前会话: item.command })
  currentCommand(project(path), p.id, p.revision)
  return { ...commandMeta(item, path), command: item.command }
})
for (const [action, title] of [
  ['create', '新增快捷指令'],
  ['update', '编辑快捷指令'],
] as const) {
  const update = action === 'update'
  register(
    'commands',
    action,
    title,
    update ? commandKey : ['path', 'name', 'command'],
    update ? ['name', 'command', ...commandOptions] : commandOptions,
    review,
    async (p, c) => {
      const path = project(p.path)
      const before = update ? currentCommand(path, p.id, p.revision) : undefined
      const base = before ?? newCommand()
      checkText(p.name ?? '', p.command ?? '', p.dir ?? '', p.env ?? '')
      const item = validateCommand({
        ...base,
        name: p.name ?? base.name,
        command: p.command ?? base.command,
        dir: p.dir ?? base.dir,
        icon: p.icon ?? base.icon,
        env: p.env ?? base.env,
        confirm: p.confirm ?? base.confirm,
        parallel: p.parallel ?? base.parallel,
      })
      const changes: Record<string, string> = {}
      if (before?.name !== item.name) changes[before ? '新名称' : '名称'] = item.name
      if (before?.command !== item.command) {
        if (before) changes['原命令'] = safeText(before.command)
        changes[before ? '新命令' : '命令'] = item.command
      }
      if (before?.dir !== item.dir) changes['工作目录'] = item.dir || '项目根目录'
      if (before?.icon !== item.icon) changes['图标'] = item.icon
      if (before?.env !== item.env) changes['环境变量'] = item.env || (before ? '清空' : '无')
      if (before?.confirm !== item.confirm) changes['执行前确认'] = item.confirm ? '开启' : '关闭'
      if (before?.parallel !== item.parallel) changes['允许多实例'] = item.parallel ? '开启' : '关闭'
      if (!Object.keys(changes).length) fail('快捷指令没有变化')
      await c.confirm({
        项目: path,
        ...(before ? { 指令: before.name, '指令 ID': before.id } : {}),
        ...changes,
        操作范围: '仅保存快捷指令，不执行命令',
      })
      return commandMeta(await saveCommand(project(path), item), path)
    },
  )
}
register('commands', 'delete', '删除快捷指令', commandKey, [], review, async (p, c) => {
  const path = project(p.path)
  const item = deletableCommand(path, p.id, p.revision)
  await c.confirm({ 项目: path, 指令: item.name, '指令 ID': item.id, 命令: safeText(item.command) })
  await deleteCommand(project(path), p.id, p.revision)
  return { id: item.id, action: 'delete' }
})
register('commands', 'run', '启动已保存的快捷指令', commandKey, ['another'], review, async (p, c) => {
  const path = project(p.path)
  const item = currentCommand(path, p.id, p.revision)
  const running = history(path, item.id).filter(active)
  if (p.another && !item.parallel) fail('此指令未允许多个实例')
  if (running.length && !p.another) return { alreadyRunning: true, runs: running.map(runMeta) }
  await c.confirm({
    项目: path,
    指令: item.name,
    命令: item.command,
    工作目录: item.dir || '项目根目录',
    环境变量名: Object.keys(parseEnv(item.env)).join('、') || '无',
    操作: p.another ? '再启动一个实例' : '启动指令',
  })
  const run = startCommand(project(path), item, p.another)
  if (!(await run.ready)) fail('快捷指令未启动')
  return runMeta(run)
})
register('commands', 'stop', '停止快捷指令实例', commandKey, ['runId'], review, async (p, c) => {
  const path = project(p.path)
  currentCommand(path, p.id, p.revision)
  const running = history(path, p.id).filter(active)
  if (!p.runId && running.length > 1) fail('有多个运行实例，请查询后指定 runId')
  const run = running.find((r) => !p.runId || r.key === p.runId) ?? fail('找不到该指令的运行实例')
  await c.confirm({
    项目: path,
    指令: run.task.name,
    命令: run.task.command,
    工作目录: run.task.dir || '项目根目录',
    '实例 ID': run.key,
  })
  currentCommand(project(path), p.id, p.revision)
  if (!active(run) || !history(path, p.id).includes(run)) fail('该实例已经结束')
  if (!(await stop(run))) fail('停止快捷指令失败，请检查运行状态')
  return runMeta(run)
})

async function manifest(path: string, dir: string) {
  validateCommand({ ...newCommand(), name: 'scripts', command: 'scripts', dir })
  const { manager, scripts } = await call<Scripts>('Board.ProjectScripts', path, dir)
  const candidates = Object.keys(scripts || {}).map((name) => {
    const task = importScript(manager, name, dir)
    const duplicate =
      task &&
      commands(path).some(
        (c) => normalize(c.dir || '.') === normalize(dir || '.') && c.command === task.command,
      )
    return {
      name: safeText(name),
      task: duplicate ? undefined : task,
      reason: !task ? '请手动添加' : duplicate ? '已添加' : '',
    }
  })
  return { manager, candidates, scripts }
}
register(
  'commands',
  'scripts',
  '查看项目 package.json 可导入脚本名，不返回脚本正文',
  ['path'],
  ['dir', ...perPage],
  direct,
  async (p) => {
    const { manager, candidates } = await manifest(project(p.path), p.dir?.trim() || '')
    return {
      manager,
      ...page(
        candidates
          .filter((c) => match(c.name, p))
          .map(({ name, task, reason }) => ({ name, available: !!task, reason })),
        p,
      ),
    }
  },
)
register(
  'commands',
  'import_scripts',
  '批量导入选定项目脚本，不执行',
  ['path', 'scripts'],
  ['dir'],
  review,
  async (p, c) => {
    const path = project(p.path),
      dir = p.dir?.trim() || ''
    if (!p.scripts.length) fail('请选择脚本')
    checkText(...p.scripts, dir)
    const select = async () => {
      const { candidates } = await manifest(project(path), dir)
      return [...new Set(p.scripts)].map((name) =>
        validateCommand(
          candidates.find((x) => x.name === name)?.task ?? fail('脚本不可导入或已存在 · ' + name),
        ),
      )
    }
    const items = await select()
    await c.confirm({
      项目: path,
      目录: dir || '根目录',
      保存指令: items.map((t) => t.command + (t.confirm ? ' · 执行前确认' : '')),
    })
    const current = await select()
    if (items.some((t, i) => current[i].command !== t.command)) fail('脚本已变化，请重新查询')
    await c.check()
    await saveCommands(path, [...commands(path), ...items])
    return items.map((t) => commandMeta(currentCommand(path, t.id, t.id), path))
  },
)
register(
  'commands',
  'duplicate',
  '复制已保存的快捷指令，保留环境变量和执行前确认',
  commandKey,
  ['name'],
  review,
  async (p, c) => {
    const path = project(p.path),
      source = currentCommand(path, p.id, p.revision)
    const copy = copyCommand(source)
    if (p.name) copy.name = p.name
    checkText(copy.name)
    const item = validateCommand(copy)
    await c.confirm({
      项目: path,
      原指令: source.name,
      新指令: item.name,
      命令: safeText(item.command),
      环境变量名: Object.keys(parseEnv(item.env)),
    })
    currentCommand(project(path), p.id, p.revision)
    return commandMeta(await saveCommand(path, item), path)
  },
)
register(
  'commands',
  'reorder',
  '调整快捷指令顺序',
  [...commandKey, 'direction'],
  [],
  review,
  async (p, c) => {
    const path = project(p.path),
      item = currentCommand(path, p.id, p.revision)
    const list = commands(path).slice(),
      index = list.indexOf(item),
      to = index + (p.direction === 'up' ? -1 : 1)
    if (!list[to]) fail('已在边界')
    await c.confirm({ 项目: path, 指令: item.name, 交换位置: list[to].name })
    const latest = commands(project(path))
    if (
      latest.length !== list.length ||
      list.some((x, i) => latest[i].id !== x.id || latest[i].revision !== x.revision)
    )
      fail('指令已变化')
    list.splice(to, 0, ...list.splice(index, 1))
    await saveCommands(path, list)
    return { id: p.id, index: to }
  },
)
register(
  'commands',
  'restart',
  '停止指定实例，再用当前已保存的指令启动',
  [...commandKey, 'runId'],
  [],
  review,
  async (p, c) => {
    const path = project(p.path),
      item = currentCommand(path, p.id, p.revision)
    const previous =
      history(path, p.id).find((r) => r.key === p.runId && active(r)) ?? fail('运行实例不存在或已结束')
    await c.confirm({
      项目: path,
      实例: p.runId,
      指令: item.name,
      命令: item.command,
      工作目录: item.dir || '项目根目录',
      环境变量名: Object.keys(parseEnv(item.env)),
    })
    currentCommand(project(path), p.id, p.revision)
    if (!active(previous) || !(await stop(previous))) fail('该实例已结束或停止失败，未重新启动')
    await c.check()
    const run = startCommand(project(path), item, item.parallel)
    if (!(await run.ready)) fail('原实例已停止，新实例未启动')
    return runMeta(run)
  },
)
register(
  'commands',
  'get_script',
  '读取 package.json 指定脚本正文',
  ['path', 'name'],
  ['dir', 'offset', 'length'],
  review,
  async (p, c) => {
    const path = project(p.path)
    const { manager, scripts } = await manifest(path, p.dir?.trim() || '')
    if (!scripts || !Object.hasOwn(scripts, p.name)) fail('脚本不存在，请重新查询 scripts')
    const part = textPage(safeText(scripts[p.name]), p)
    await c.confirm({ 项目: path, 脚本: p.name, 发送给当前会话: part.text })
    return { manager, name: p.name, ...part }
  },
)
register(
  'commands',
  'output',
  '查看当前窗口缓存的快捷指令终端输出，默认最近一次',
  commandKey,
  ['runId', 'offset', 'length'],
  review,
  async (p, c) => {
    const path = project(p.path),
      item = currentCommand(path, p.id, p.revision)
    const run = history(path, p.id).find((r) => !p.runId || r.key === p.runId) ?? fail('找不到运行实例')
    const output = run.output
      .snapshot()
      .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g, '')
      .replace(/\r\n?/g, '\n')
    const part = textPage(output.split('\n').map(safeText).join('\n'), p, 16000)
    await c.confirm({ 项目: path, 指令: item.name, 实例: run.key, 发送给当前会话: part.text })
    currentCommand(project(path), p.id, p.revision)
    return { ...runMeta(run), ...part }
  },
)
