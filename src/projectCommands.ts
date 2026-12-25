import { call } from 'mygo-runtime'
import { reactive, shallowReactive, shallowRef } from 'vue'
import { useListOrder } from './listOrder'
import { commandsPrefix, profileValue, saveProfile } from './profile'
import {
  Play,
  Rocket,
  Hammer,
  FlaskConical,
  Database,
  Globe,
  Server,
  SquareTerminal,
  Package,
  CloudUpload,
  Bug,
  Zap,
} from 'lucide-vue-next'
import { message, normalize, toast } from './board'

export const icons = {
  Play,
  Rocket,
  Hammer,
  FlaskConical,
  Database,
  Globe,
  Server,
  SquareTerminal,
  Package,
  CloudUpload,
  Bug,
  Zap,
}
export type Command = {
  id: string
  revision: string
  name: string
  command: string
  icon: keyof typeof icons
  dir: string
  env: string
  confirm: boolean
  parallel: boolean
}
export function newCommand(): Command {
  return {
    id: crypto.randomUUID(),
    revision: '',
    name: '',
    command: '',
    icon: 'Play',
    dir: '',
    env: '',
    confirm: false,
    parallel: false,
  }
}
export function copyCommand(task: Command): Command {
  return { ...task, id: crypto.randomUUID(), revision: '', name: task.name + ' 副本' }
}

const catalog = new Map<string, { raw: string; list: Command[] }>()
// Use the original ID as the initial version of imported and legacy entries.
function versioned(c: Command) {
  return c.revision ? c : { ...c, revision: c.id }
}
export function commands(cwd: string): Command[] {
  const key = commandsPrefix + normalize(cwd)
  const raw = profileValue(key)
  if (catalog.get(key)?.raw !== raw) {
    let list: Command[] = []
    try {
      const saved = JSON.parse(raw || '[]')
      if (Array.isArray(saved))
        list = saved
          .filter((c) => c?.id && Object.hasOwn(icons, c.icon) && typeof c.command === 'string')
          .map(versioned)
    } catch {
      toast('读取快捷指令失败')
    }
    catalog.set(key, { raw, list: reactive(list) })
  }
  return catalog.get(key)!.list
}

export function saveCommands(cwd: string, list: Command[]) {
  return saveProfile(commandsPrefix + normalize(cwd), list.map(versioned))
}

export function validateCommand(task: Command): Command {
  const saved = { ...task, name: task.name.trim(), command: task.command.trim(), dir: task.dir.trim() }
  if (!saved.name || !saved.command) throw Error('请填写指令名称和命令')
  if (saved.name.length > 60) throw Error('指令名称最多 60 个字符')
  if (!Object.hasOwn(icons, saved.icon)) throw Error('请选择有效的指令图标')
  if (/^([a-z]:|[\\/])|(^|[\\/])\.\.([\\/]|$)/i.test(saved.dir)) throw Error('请填写项目内的相对目录')
  parseEnv(saved.env)
  return saved
}
export function currentCommand(cwd: string, id: string, revision: string) {
  const entry = commands(cwd).find((c) => c.id === id)
  if (!entry || entry.revision !== revision) throw Error('快捷指令不存在或版本已变化，请重新查询')
  return entry
}
export async function saveCommand(cwd: string, task: Command) {
  const saved = { ...validateCommand(task), revision: crypto.randomUUID() }
  const entries = commands(cwd).slice()
  if (task.revision) {
    const original = currentCommand(cwd, task.id, task.revision)
    entries[entries.indexOf(original)] = saved
  } else entries.push(saved)
  await saveCommands(cwd, entries)
  return saved
}
export function deletableCommand(cwd: string, id: string, revision: string) {
  const item = currentCommand(cwd, id, revision)
  if (history(cwd, id).some(active)) throw Error('请先停止正在运行的指令')
  return item
}
export async function deleteCommand(cwd: string, id: string, revision: string) {
  deletableCommand(cwd, id, revision)
  await saveCommands(
    cwd,
    commands(cwd).filter((c) => c.id !== id),
  )
  forget(cwd, id)
}
async function moveCommand(cwd: string, from: number, to: number) {
  const list = commands(cwd).slice()
  if (!list[from] || !list[to] || from === to) return
  list.splice(to, 0, list.splice(from, 1)[0])
  try {
    await saveCommands(cwd, list)
  } catch (e) {
    toast(message(e))
  }
}

export function useCommandOrder(cwd: () => string, onDrag?: () => void) {
  return useListOrder(
    'application/x-codepaw-command',
    () => commands(cwd()),
    (from, to) => moveCommand(cwd(), from, to),
    onDrag,
  )
}

export function parseEnv(text: string) {
  const env: Record<string, string> = Object.create(null)
  const keys = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const at = line.indexOf('=')
    const key = line.slice(0, at).trim()
    if (at < 1 || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) throw Error('环境变量应按 NAME=value 填写，每行一个')
    if (keys.has(key.toUpperCase())) throw Error('环境变量重复 · ' + key)
    keys.add(key.toUpperCase())
    env[key] = line.slice(at + 1)
  }
  return env
}

export type Scripts = { manager: string; scripts: Record<string, string> | null }
export function importScript(manager: string, name: string, dir: string) {
  // Keep manifest data out of PowerShell syntax, including cmd.exe metacharacters.
  if (
    !['npm', 'pnpm', 'yarn', 'bun'].includes(manager) ||
    !/^[\p{L}\p{N}_@][\p{L}\p{N}_.:@/+-]*$/u.test(name)
  )
    return
  const task = newCommand()
  task.dir = dir
  task.name = name
  task.command = manager + ' run ' + (name.startsWith('@') ? "'" + name + "'" : name)
  task.confirm = /deploy|publish|release|push|prod|migrate|clean|delete|reset|upload|ship/i.test(name)
  task.icon = task.confirm
    ? 'Rocket'
    : /build|compile/i.test(name)
      ? 'Hammer'
      : /test|check|lint/i.test(name)
        ? 'FlaskConical'
        : /dev|start|serve/i.test(name)
          ? 'Play'
          : 'SquareTerminal'
  return task
}

type Listener = (data: Uint8Array) => Promise<void>
// Keep a bounded byte history, including ANSI sequences, outside Vue reactivity.
// A single IPC reader fans out to the preview and the interactive tab.
class Output {
  blocks: Uint8Array[] = []
  used = 0
  listeners = new Set<Listener>()
  snapshot() {
    const decoder = new TextDecoder()
    return this.blocks.map((block, i) =>
      decoder.decode(i === this.blocks.length - 1 ? block.subarray(0, this.used) : block, { stream: true }),
    ).join('') + decoder.decode()
  }
  subscribe(write: Listener) {
    this.blocks.forEach(
      (block, i) => void write(i === this.blocks.length - 1 ? block.subarray(0, this.used) : block),
    )
    this.listeners.add(write)
    return () => this.listeners.delete(write)
  }
  async publish(data: Uint8Array) {
    const size = 32768
    for (let at = 0; at < data.length;) {
      if (!this.blocks.length || this.used === size) {
        if (this.blocks.length === 32) this.blocks.shift()
        this.blocks.push(new Uint8Array(size))
        this.used = 0
      }
      const count = Math.min(size - this.used, data.length - at)
      this.blocks.at(-1)!.set(data.subarray(at, at + count), this.used)
      this.used += count
      at += count
    }
    await Promise.all([...this.listeners].map((write) => write(data)))
  }
}

export const states = {
  starting: '启动中',
  running: '运行中',
  stopping: '停止中',
  stopped: '已停止',
  success: '已成功',
  failed: '已失败',
}
export type Run = {
  key: string
  cwd: string
  task: Command
  id: string
  state: keyof typeof states
  started: number
  ended?: number
  exitCode?: number
  output: Output
  ready: Promise<string>
  closing?: Promise<boolean>
}
export const active = (r: Run) => !r.ended
const runs = shallowReactive(new Map<string, Run[]>())
function runKey(cwd: string, id: string) {
  return normalize(cwd) + '\0' + id
}
export function history(cwd: string, id: string) {
  return runs.get(runKey(cwd, id)) || []
}
export function current(cwd: string, id: string) {
  const list = history(cwd, id)
  return list.find(active) || list[0]
}
export function forget(cwd: string, id: string) {
  runs.delete(runKey(cwd, id))
}
export const terminalRequest = shallowRef<{ run: Run }>()
export function openTerminal(run: Run) {
  terminalRequest.value = { run }
}

export type CommandDialog = {
  cwd: string
  page: 'list' | 'edit' | 'import' | 'delete' | 'confirm'
  task?: Command
  restart?: Run
  parallel?: boolean
}
export const commandDialog = shallowRef<CommandDialog>()
export function manage(cwd: string, page: CommandDialog['page'] = 'list', task?: Command) {
  commandDialog.value = { cwd, page, task }
}
export function launch(cwd: string, task: Command, restart?: Run, parallel = false) {
  const running = current(cwd, task.id)
  if (!restart && running && active(running) && !(parallel && task.parallel)) return openTerminal(running)
  const request = { cwd, task, restart, parallel, page: 'confirm' } as const
  if (task.confirm) commandDialog.value = request
  else void execute(request)
}
export async function execute({ cwd, task, restart, parallel }: CommandDialog) {
  if (!task) return
  if (restart && active(restart) && !(await stop(restart))) return
  if (!commands(cwd).includes(task)) return
  const list = history(cwd, task.id).filter(active)
  if (list.length && !(task.parallel && (parallel || restart))) return openTerminal(list[0])
  try {
    startCommand(cwd, task, !!(parallel || restart))
  } catch (e) {
    toast(message(e))
  }
}
// The terminal reader owns the lifetime of the process. Callers only need to
// wait for startup, including when a development server runs indefinitely.
export function startCommand(cwd: string, saved: Command, parallel = false) {
  const task = currentCommand(cwd, saved.id, saved.revision)
  const list = history(cwd, task.id).filter(active)
  if (list.length && !(parallel && task.parallel)) throw Error('快捷指令已经在运行')
  const env = parseEnv(task.env)
  const ready = call<string>('Board.CommandStart', cwd, { command: task.command, dir: task.dir, env })
  const run = shallowReactive<Run>({
    key: crypto.randomUUID(),
    cwd,
    task,
    ready,
    id: '',
    state: 'starting',
    started: Date.now(),
    output: new Output(),
  })
  runs.set(runKey(cwd, task.id), [run, ...list])
  void read(run)
  return run
}
async function read(run: Run) {
  try {
    const id = await run.ready
    if (!id) throw Error('请使用桌面版运行快捷指令')
    if (run.closing && (await run.closing)) return
    run.id = id
    run.state = 'running'
    while (!run.ended) {
      const chunk = await call<{ data: string; exitCode: number }>('Board.CommandRead', id)
      if (run.closing && (await run.closing)) return
      if (!chunk.data) {
        run.exitCode = chunk.exitCode
        run.state = chunk.exitCode === 0 ? 'success' : 'failed'
        break
      }
      await run.output.publish(Uint8Array.from(atob(chunk.data), (c) => c.charCodeAt(0)))
    }
  } catch (e) {
    if (run.closing && (await run.closing)) return
    if (run.id) await call('Board.TerminalClose', run.id).catch(() => {})
    run.state = 'failed'
    const error = message(e).replace(/[\x00-\x1f]/g, ' ')
    void run.output.publish(new TextEncoder().encode('\r\n' + error))
    toast(run.task.name + ' · ' + error)
  } finally {
    if (!run.ended) finish(run)
  }
}
function finish(run: Run) {
  run.id = ''
  run.ended = Date.now()
  const key = runKey(run.cwd, run.task.id)
  const list = runs.get(key)
  if (list?.includes(run)) runs.set(key, [run, ...list.filter(active)])
}
export function stop(run: Run) {
  if (run.ended) return Promise.resolve(true)
  if (run.closing) return run.closing
  run.state = 'stopping'
  run.closing = run.ready
    .then(async (id) => {
      if (id) await call('Board.TerminalClose', id)
      run.state = 'stopped'
      finish(run)
      return true
    })
    .catch((e) => {
      run.closing = undefined
      run.state = 'running'
      toast('停止指令失败 · ' + message(e))
      return false
    })
  return run.closing
}
