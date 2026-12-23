<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import { clockTime } from './timeZone'
import {
  ArrowLeft,
  Check,
  Copy,
  FileJson,
  Folder,
  GripVertical,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Square,
  SquareTerminal,
  Trash2,
  X,
  Zap,
} from 'lucide-vue-next'
import { message, nameOf, normalize } from './board'
import {
  copyCommand,
  type Run,
  active,
  commands,
  commandDialog,
  execute,
  forget,
  history,
  icons,
  importScript,
  launch,
  manage,
  useCommandOrder,
  newCommand,
  openTerminal,
  parseEnv,
  saveCommands,
  states,
  stop,
  type Command,
  type CommandDialog,
  type Scripts,
} from './projectCommands'

const props = defineProps<{ request: CommandDialog }>()
const modal = ref<HTMLDialogElement>()
const cwd = computed(() => props.request.cwd)
const list = computed(() => commands(cwd.value))
const { dragging, marker, drag, hover, drop, end, step } = useCommandOrder(() => cwd.value)
const page = computed(() => props.request.page)
const draft = ref(newCommand())
const error = ref('')
const scripts = ref<Scripts>()
const checked = ref<string[]>([])
const loading = ref(false)
const directory = ref('')
const titles = {
  list: '快捷指令管理',
  edit: '添加快捷指令',
  import: '导入项目脚本',
  delete: '删除快捷指令',
  confirm: '确认运行指令',
}
const title = computed(() =>
  page.value === 'edit' && props.request.task && list.value.some((c) => c.id === draft.value.id)
    ? '编辑快捷指令'
    : titles[page.value],
)
const existing = (task: Command) =>
  list.value.some((c) => normalize(c.dir || '.') === normalize(task.dir || '.') && c.command === task.command)
const candidates = computed(() =>
  Object.entries(scripts.value?.scripts || {}).map(([name, body]) => {
    const task = importScript(scripts.value!.manager, name, directory.value.trim())
    return { name, body, task, reason: !task ? '请手动添加' : existing(task) ? '已添加' : '' }
  }),
)
const available = computed(() => candidates.value.filter((c) => !c.reason).map((c) => c.name))
const selected = computed(() =>
  candidates.value.flatMap((c) => (c.task && !c.reason && checked.value.includes(c.name) ? [c.task] : [])),
)
let generation = 0
watch(
  () => props.request,
  async (request) => {
    generation++
    error.value = ''
    draft.value = request.task ? { ...request.task } : newCommand()
    if (request.page === 'import') void discover()
    await nextTick()
    modal.value?.querySelector<HTMLInputElement>('[autofocus]')?.focus()
  },
  { immediate: true },
)
onMounted(() => modal.value?.showModal())
function close() {
  commandDialog.value = undefined
}
function back() {
  manage(cwd.value)
}
function changeDir() {
  ++generation
  scripts.value = undefined
  checked.value = []
  loading.value = false
  error.value = ''
}
async function discover() {
  changeDir()
  const token = generation
  loading.value = true
  try {
    const res = await call<Scripts>('Board.ProjectScripts', cwd.value, directory.value.trim())
    if (token !== generation) return
    scripts.value = res
    checked.value = [...available.value]
  } catch (e) {
    if (token === generation) error.value = message(e)
  } finally {
    if (token === generation) loading.value = false
  }
}
function apply() {
  error.value = ''
  const task = draft.value
  try {
    if (page.value === 'confirm') {
      void execute(props.request)
      close()
      return
    }
    if (page.value === 'delete') {
      if (history(cwd.value, task.id).some(active)) throw Error('请先停止正在运行的指令')
      saveCommands(
        cwd.value,
        list.value.filter((c) => c.id !== task.id),
      )
      forget(cwd.value, task.id)
    } else if (page.value === 'import') {
      if (!selected.value.length) return
      saveCommands(cwd.value, [...list.value, ...selected.value])
    } else if (page.value === 'edit') {
      const saved = { ...task, name: task.name.trim(), command: task.command.trim(), dir: task.dir.trim() }
      if (!saved.name || !saved.command) throw Error('请填写指令名称和命令')
      if (/^([a-z]:|[\\/])|(^|[\\/])\.\.([\\/]|$)/i.test(saved.dir)) throw Error('请填写项目内的相对目录')
      parseEnv(saved.env)
      const entries = list.value.slice()
      const index = entries.findIndex((c) => c.id === saved.id)
      if (index === -1) entries.push(saved)
      else entries[index] = saved
      saveCommands(cwd.value, entries)
    }
    back()
  } catch (e) {
    error.value = message(e)
  }
}
function start(task: Command) {
  if (!task.confirm || history(cwd.value, task.id).some(active)) close()
  launch(cwd.value, task)
}
function showTerminal(run: Run) {
  openTerminal(run)
  close()
}
function importFromDraft() {
  directory.value = draft.value.dir
  manage(cwd.value, 'import')
}
</script>

<template>
  <dialog
    ref="modal"
    class="modal command-manager scroll"
    :aria-label="title"
    @cancel.prevent="close"
    @click.self="close"
  >
    <form @submit.prevent="apply" @input="error = ''">
      <div class="row heading">
        <button
          v-if="page !== 'list' && page !== 'confirm'"
          type="button"
          class="icon"
          title="返回快捷指令"
          @click="back"
        >
          <ArrowLeft />
        </button>
        <span v-else class="badge"><Zap :size="18" /></span>
        <h3>{{ title }}</h3>
        <button type="button" class="icon ml" title="关闭" @click="close"><X /></button>
      </div>
      <div class="project row">
        <Folder :size="14" /><strong>{{ nameOf(cwd) }}</strong
        ><span class="truncate" :title="cwd">{{ cwd }}</span>
      </div>
      <template v-if="page === 'list'">
        <div class="row tools">
          <b>项目指令 · {{ list.length }}</b>
          <button type="button" class="secondary ml" @click="manage(cwd, 'import')">
            <FileJson :size="15" />导入脚本
          </button>
          <button type="button" class="primary" @click="manage(cwd, 'edit')">
            <Plus :size="15" />添加指令
          </button>
        </div>
        <div v-if="!list.length" class="empty">
          <SquareTerminal :size="29" /><b>还没有快捷指令</b>
          <p>添加 PowerShell 命令，或从 package.json 导入脚本。</p>
        </div>
        <div
          v-for="(c, i) in list"
          :key="c.id"
          class="command-row"
          :class="{ moving: dragging === c.id }"
          :data-drop="marker?.index === i ? (marker.after ? 'after' : 'before') : undefined"
          :draggable="list.length > 1"
          @dragstart.stop="drag($event, c.id)"
          @dragover.stop="hover($event, i)"
          @drop.stop.prevent="drop"
          @dragend="end"
        >
          <div class="row">
            <span v-if="list.length > 1" class="grip" title="拖动排序"><GripVertical :size="16" /></span>
            <component :is="icons[c.icon]" class="accent" :size="17" />
            <button
              type="button"
              class="description"
              title="点击编辑，拖动排序 · Alt + ↑ / ↓"
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              @keydown.alt.up.prevent.stop="step($event, i, -1)"
              @keydown.alt.down.prevent.stop="step($event, i, 1)"
              @click="manage(cwd, 'edit', c)"
            >
              <b class="truncate">{{ c.name }}</b><code class="truncate" :title="c.command">{{
                c.command
              }}</code>
            </button>
            <button type="button" class="icon" title="编辑" @click="manage(cwd, 'edit', c)">
              <Pencil />
            </button>
            <button type="button" class="icon" title="复制" @click="manage(cwd, 'edit', copyCommand(c))">
              <Copy />
            </button>
            <button
              type="button"
              class="icon"
              title="删除"
              :disabled="history(cwd, c.id).some(active)"
              @click="manage(cwd, 'delete', c)"
            >
              <Trash2 />
            </button>
            <button type="button" class="icon lit" title="运行或打开终端" @click="start(c)"><Play /></button>
          </div>
          <div v-for="run in history(cwd, c.id)" :key="run.key" class="row runtime">
            {{ states[run.state] }} · {{ clockTime(run.started) }}
            <button type="button" class="plain ml" @click="showTerminal(run)">
              <SquareTerminal :size="14" />打开终端
            </button>
            <button v-if="active(run)" type="button" class="plain red" @click="stop(run)">
              <Square :size="12" />停止
            </button>
          </div>
        </div>
      </template>
      <template v-else-if="page === 'edit'">
        <div class="row tools">
          <b>指令信息</b>
          <button type="button" class="plain ml accent" @click="importFromDraft">
            <FileJson :size="15" />从 package.json 导入
          </button>
        </div>
        <label
          >名称<input autofocus v-model="draft.name" placeholder="例如，启动前端" maxlength="60"
        /></label>
        <div class="row choices">
          <button
            v-for="(icon, key) in icons"
            :key="key"
            type="button"
            class="icon"
            :aria-pressed="draft.icon === key"
            :title="key"
            @click="draft.icon = key"
          >
            <component :is="icon" />
          </button>
        </div>
        <label
          >PowerShell 命令<textarea
            v-model="draft.command"
            rows="2"
            spellcheck="false"
            placeholder="npm run dev"
          />
        </label>
        <label
          >工作目录<input v-model="draft.dir" placeholder="相对路径，如 frontend，留空使用项目根目录"
        /></label>
        <label
          >环境变量 <small>本机明文保存，请勿填写密钥</small
          ><textarea
            v-model="draft.env"
            rows="2"
            spellcheck="false"
            placeholder="NODE_ENV=development&#10;PORT=5173"
          />
        </label>
        <div class="row options">
          <label><input type="checkbox" v-model="draft.confirm" />执行前确认</label>
          <label><input type="checkbox" v-model="draft.parallel" />允许同时运行多个实例</label>
        </div>
      </template>
      <template v-else-if="page === 'import'">
        <div class="row scan">
          <input
            aria-label="脚本所在目录"
            v-model="directory"
            @input="changeDir"
            @keydown.enter.prevent="discover"
            placeholder="package.json 所在目录，留空使用项目根目录"
          />
          <button type="button" class="secondary" @click="discover" :disabled="loading">
            <RotateCw :size="14" />识别脚本
          </button>
        </div>
        <p v-if="loading">正在读取 package.json…</p>
        <p v-else-if="scripts && !candidates.length">这个 package.json 里没有 scripts。</p>
        <template v-else-if="candidates.length">
          <div class="row tools">
            <label
              ><input
                type="checkbox"
                :disabled="!available.length"
                :checked="!!available.length && selected.length === available.length"
                :indeterminate="!!selected.length && selected.length < available.length"
                @change="checked = selected.length === available.length ? [] : [...available]"
              />全选</label
            >
            <span class="ml subtle">{{ scripts?.manager }} · 已选 {{ selected.length }} 项</span>
          </div>
          <div class="scripts scroll">
            <label v-for="s in candidates" :key="s.name" class="row command-row">
              <input type="checkbox" v-model="checked" :value="s.name" :disabled="!!s.reason" />
              <span class="description"
                ><b class="truncate">{{ s.name }}</b
                ><code :title="s.body">{{ s.body }}</code></span
              >
              <small v-if="s.reason || s.task?.confirm">{{ s.reason || '执行前确认' }}</small>
            </label>
          </div>
          <p>导入只保存快捷指令。请在运行前检查项目脚本。</p>
        </template>
      </template>
      <template v-else>
        <p>
          {{
            page === 'delete' ? '确定删除' : '即将在此项目中' + (request.restart ? '重新运行' : '运行')
          }}「{{ draft.name }}」{{ page === 'delete' ? '？' : '' }}
        </p>
        <pre>{{ draft.command }}</pre>
        <p v-if="draft.dir">工作目录 · {{ draft.dir }}</p>
        <p v-if="request.restart && active(request.restart)">将先停止当前进程及其子进程。</p>
      </template>
      <p v-if="error" class="red" role="alert">{{ error }}</p>
      <div v-if="page !== 'list'" class="row dialog-actions">
        <button type="button" class="secondary ml" @click="close">取消</button>
        <button
          class="primary"
          :class="{ danger: page === 'delete' }"
          :disabled="page === 'import' && !selected.length"
        >
          <Check v-if="page === 'edit'" :size="15" />{{
            page === 'import'
              ? '导入所选 (' + selected.length + ')'
              : page === 'confirm'
                ? '确认运行'
                : page === 'delete'
                  ? '确认删除'
                  : '保存指令'
          }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.command-manager {
  width: min(540px, 94vw);
  max-height: 90vh;
  font-size: 13px;
  padding: 0;
}
form {
  padding: 20px 23px;
}
.heading {
  margin-bottom: 6px;
}
.badge {
  color: var(--accent);
  background: var(--highlight);
  display: grid;
  place-items: center;
  border-radius: 10px;
  width: 30px;
  height: 30px;
}
.project,
small,
code,
.runtime,
p {
  color: var(--muted);
  font-size: 12px;
}
.project {
  margin: 8px 0 18px;
  min-width: 0;
}
.project strong {
  max-width: 42%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--normal);
}
.tools {
  margin-bottom: 11px;
}
.command-row {
  position: relative;
  border-top: 1px solid var(--border);
  padding: 9px 1px;
}
.command-row[draggable='true'] {
  cursor: grab;
  user-select: none;
}
.grip {
  display: flex;
  padding: 7px 4px 7px 0;
  color: var(--dim);
}
.command-row:hover .grip {
  color: var(--accent);
}
.command-row.moving {
  opacity: 0.45;
}
.command-row[data-drop]::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  height: 2px;
  background: var(--accent);
  border-radius: 2px;
  pointer-events: none;
  z-index: 1;
  top: -1px;
}
.command-row[data-drop='after']::before {
  top: auto;
  bottom: -1px;
}
.command-row .row {
  gap: 3px;
}
.description {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: stretch;
  min-width: 0;
  text-align: left;
  gap: 3px;
  padding: 3px 6px;
}
.description code {
  overflow-wrap: anywhere;
}
.runtime {
  padding-left: 49px;
}
.empty {
  text-align: center;
  border: 1px dashed var(--edge);
  padding: 28px 5px;
  border-radius: 13px;
  display: grid;
  gap: 6px;
  justify-items: center;
  color: var(--muted);
}
label {
  display: block;
  color: var(--normal);
}
label + label {
  margin-top: 12px;
}
input:not([type='checkbox']),
textarea,
pre {
  margin: 6px 0 0;
  padding: 9px 11px;
  border: 1px solid var(--edge);
  border-radius: 10px;
  background: var(--side);
  width: 100%;
  min-width: 0;
  display: block;
  color: var(--text);
}
input:focus,
textarea:focus {
  border-color: var(--accent);
}
textarea,
pre,
code {
  font:
    12px/1.55 'Geist Mono',
    monospace;
}
textarea {
  resize: vertical;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 35vh;
}
.choices {
  gap: 6px;
  flex-wrap: wrap;
  margin: 9px 0 14px;
}
.choices button {
  width: 32px;
  height: 31px;
}
.choices button[aria-pressed='true'] {
  background: var(--selected);
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.options {
  margin-top: 15px;
  gap: 20px;
}
.options label,
.tools label,
.scripts label {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  cursor: pointer;
}
input[type='checkbox'] {
  margin: 0;
  accent-color: var(--accent);
  width: 15px;
  height: 15px;
  flex: none;
}
.scan {
  margin-bottom: 16px;
}
.scan input {
  margin: 0;
}
.scan button,
small {
  flex: none;
}
.scripts {
  max-height: 42vh;
}
.scripts label:hover {
  background: var(--hover);
}
.dialog-actions {
  margin-top: 20px;
}
p {
  margin-top: 12px;
  overflow-wrap: anywhere;
}
button.danger {
  background: var(--red);
}
p[role='alert'] {
  color: var(--red);
}
</style>
