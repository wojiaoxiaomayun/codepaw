<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted } from 'vue'
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  CircleStop,
  ClipboardList,
  ChevronRight,
  Copy,
  FileText,
  FolderOpen,
  Inbox,
  ListRestart,
  LoaderCircle,
  MessageCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Square,
  Timer,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-vue-next'
import { call } from 'mygo-runtime'
import { connected, interrupt, make, message, openProjectFolder, sessionDefaults, toast } from './board'
import {
  taskList,
  runs,
  live,
  levels,
  runStates,
  planLabel,
  formatTime,
  runNow,
  conversation,
  sessionFor,
  stopPreparing,
  selectedTask,
  type Task,
  type Run,
} from './tasks'
import { writeStore, schedulerError, nativeStore } from './store'
import TaskEditor from './TaskEditor.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import DatePicker from './DatePicker.vue'
import { createMarkdown } from './markdown'
const md = createMarkdown()
md.disable('image')
const query = ref('')
const filter = ref('全部')
const edit = ref<{ task?: Task; duplicate: boolean }>()
const remove = ref('')
const confirm = ref<HTMLDialogElement>()
const folder = ref('')
const showRoot = ref(false)
const selected = ref('')
const tab = ref('执行记录')
const source = ref('')
const sources = [
  { value: '', label: '全部来源' },
  { value: 'manual', label: '手动' },
  { value: 'scheduled', label: '定时' },
]
const day = ref('')
const preview = ref<HTMLDialogElement>()
const content = ref('')
const isMarkdown = ref(false)
const fileName = ref('')
const selectedFiles = ref<string[]>([])
const memoryDialog = ref<HTMLDialogElement>()
const memory = ref({ text: '', hash: '' })
const memoryTask = ref<Task>()
const memoryProblem = ref('')
const memorySaving = ref(false)
async function showMemory(t: Task) {
  try {
    const doc = await call<{ text: string; hash: string }>('Board.TaskMemory', t.id)
    if (selectedTask.value !== t.id) return
    memory.value = doc
    memoryProblem.value = ''
    memoryTask.value = t
    memoryDialog.value?.showModal()
  } catch (e) {
    toast(message(e))
  }
}
async function saveMemory() {
  const t = memoryTask.value
  if (!t || memorySaving.value) return
  memorySaving.value = true
  try {
    await writeStore('SaveTaskMemory', t.id, t.revision, memory.value.hash, memory.value.text)
    memoryDialog.value?.close()
  } catch (e) {
    memoryProblem.value = message(e)
  } finally {
    memorySaving.value = false
  }
}
const active = computed(() => taskList.value.find((t) => t.id === selectedTask.value))
const history = computed(() => runs.value.filter((r) => r.taskId === active.value?.id))
const dates = computed(() => new Intl.DateTimeFormat('sv-SE', { timeZone: active.value?.zone }))
const bySource = computed(() => history.value.filter((r) => !source.value || r.source === source.value))
const markedDays = computed(() => new Set(bySource.value.map((r) => dates.value.format(r.created))))
const filtered = computed(() =>
  bySource.value.filter((r) => !day.value || dates.value.format(r.created) === day.value),
)
const current = computed(() => filtered.value.find((r) => r.id === selected.value) || filtered.value[0])
const tabs = computed(() =>
  active.value?.structured || history.value.some((r) => r.result)
    ? ['执行记录', '任务产出', '结果对比']
    : ['执行记录', '任务产出'],
)
watch(tabs, (options) => {
  if (!options.includes(tab.value)) tab.value = '执行记录'
})
const withLevel = computed(() => history.value.some((r) => r.result && r.level))
const fields = (r: Run) => ({ ...r.result?.metrics, ...r.result?.fields })
const columns = computed(() => Array.from(new Set(history.value.flatMap((r) => Object.keys(fields(r))))))
function fieldValue(r: Run, key: string) {
  const data = r.result?.fields
  if (data && Object.hasOwn(data, key)) return data[key] ?? '—'
  const metrics = r.result?.metrics
  return metrics && Object.hasOwn(metrics, key) ? metrics[key] : '—'
}
const byTask = computed(() => {
  const map = new Map<string, Run>()
  for (const r of runs.value) if (!map.has(r.taskId) || live(r)) map.set(r.taskId, r)
  return map
})
const status = (t: Task) => (!t.plan.kind ? '未设置' : t.plan.paused ? '已暂停' : '已启用')
const list = computed(() =>
  taskList.value.filter(
    (t) =>
      (filter.value === '全部' || status(t) === filter.value) &&
      [t.name, t.workspace].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const start = (t: Task) => runs.value.find((r) => r.taskId === t.id && live(r))
const runError = (r: Run) => (r.status === 'interrupted' && r.error === '已停止执行' ? '' : r.error)
function clearFilters() {
  query.value = ''
  filter.value = '全部'
}
function reset() {
  selected.value = ''
  selectedFiles.value = []
  source.value = ''
  day.value = ''
  tab.value = '执行记录'
}
watch(selectedTask, reset)
function open(t: Task) {
  selectedTask.value = t.id
  const r = start(t)
  if (r) nextTick(() => (selected.value = r.id))
}
async function configureRoot() {
  try {
    const result = await call<{ path: string } | null>('Board.PickTaskFolder', false)
    if (!result) return
    await writeStore('SetTaskRoot', result.path)
    folder.value = result.path
  } catch (e) {
    toast(message(e))
  }
}
onMounted(async () => {
  if (nativeStore())
    try {
      folder.value = await call<string>('Board.TaskRoot')
    } catch (e) {
      toast(message(e))
    }
})
async function manage(t: Task, action: string) {
  if (action === 'delete' && remove.value !== t.id) {
    remove.value = t.id
    confirm.value?.showModal()
    return
  }
  try {
    await writeStore('ManageTask', t.id, t.revision, action)
    if (action === 'delete') {
      selectedTask.value = ''
      confirm.value?.close()
    }
  } catch (e) {
    toast(message(e))
  }
}
async function submit(id: string, retry = '') {
  try {
    const task = taskList.value.find((t) => t.id === id)
    if (task && start(task)) {
      const r = start(task)!
      open(task)
      if (r.status === 'waiting') conversation(r)
      return
    }
    reset()
    await runNow(id, retry)
  } catch (e) {
    toast(message(e))
  }
}
function saved(id: string, run: boolean) {
  edit.value = undefined
  clearFilters()
  if (run) void submit(id)
  else selectedTask.value = id
}
async function stop(r: Run) {
  const s = sessionFor(r)
  if (r.status === 'queued') {
    try {
      await writeStore('RecordTask', r.id, { status: 'interrupted', error: '已取消排队' })
    } catch (e) {
      toast(message(e))
    }
  } else if (stopPreparing(r.id)) toast('正在停止，将在当前读取结束后取消执行')
  else if (s?.active) await interrupt(s)
  else toast('请进入对应会话处理或停止执行')
}
async function viewFile(r: Run, path: string) {
  try {
    let data = await call<string>('Board.TaskPreview', r.id, path)
    fileName.value = path || '本次输入快照'
    isMarkdown.value = /\.md$/i.test(path)
    if (!path || path === 'result.json') data = JSON.stringify(JSON.parse(data), null, 2)
    content.value = data
    preview.value?.showModal()
  } catch (e) {
    toast('无法读取文件 · ' + message(e))
  }
}
function ask(t: Task) {
  const s = make(t.workspace, sessionDefaults.value)
  s.draft.text = '请结合选中的文件，'
  s.draft.files = selectedFiles.value.map((path) => ({
    name: path.split(/[\\/]/).pop()!,
    data: path,
    kind: 'path',
    size: 0,
  }))
}
</script>
<template>
  <section class="library-page task-page">
    <div v-if="schedulerError" class="lib-error">调度异常 · {{ schedulerError }}</div>
    <template v-if="!active">
      <div class="row page-head">
        <h1>任务</h1>
        <small class="optional"
          >{{ taskList.length }} 项 · {{ taskList.filter((t) => t.next).length }} 个计划已启用</small
        >
        <label class="searchbar ml"
          ><Search /><input v-model="query" placeholder="搜索任务" aria-label="搜索任务"
        /></label>
        <button class="icon" :class="{ lit: showRoot }" title="任务存储目录" @click="showRoot = !showRoot">
          <Settings2 />
        </button>
        <button class="primary" @click="edit = { duplicate: false }"><Plus :size="16" />新建任务</button>
      </div>
      <div class="storage" v-if="showRoot">
        <div class="row">
          <span>任务根目录</span><code class="truncate lib-grow" :title="folder">{{ folder }}</code
          ><button class="secondary" @click="configureRoot">更改目录</button>
        </div>
        <small>仅影响以后自动创建的任务目录，已有文件保留原位置。</small>
      </div>
      <div class="row schedule-filters">
        <span class="lib-muted">计划</span
        ><button
          v-for="f in ['全部', '已启用', '已暂停', '未设置']"
          :key="f"
          :class="['plain', { picked: filter === f }]"
          @click="filter = f"
        >
          {{ f }}
        </button>
      </div>
      <div class="scroll task-body">
        <div v-if="list.length" class="task-grid">
          <article v-for="t of list" :key="t.id" class="task-card">
            <button class="row title" @click="open(t)">
              <span class="stamp"><CalendarClock v-if="t.plan.kind" /><Timer v-else /></span>
              <span class="lib-grow"
                ><strong class="truncate">{{ t.name }}</strong>
                <small class="truncate"
                  >{{ planLabel(t.plan) }}{{ t.plan.paused ? ' · 已暂停' : '' }}</small
                ></span
              >
              <ChevronRight :size="16" />
            </button>
            <div class="card-info" @click="open(t)">
              <template v-if="byTask.get(t.id)">
                <template v-for="r of [byTask.get(t.id)!]" :key="r.id">
                  <div class="row">
                    <span :class="['state', r.status, r.level]">{{ runStates[r.status] }}</span>
                    <span v-if="r.result && r.level" :class="['state', r.level]">{{ levels[r.level] }}</span>
                    <span
                      v-if="runError(r) || (r.status === 'done' && t.structured && r.level === 'unknown')"
                      class="state warning"
                      >待核查</span
                    >
                    <small class="ml">{{ formatTime(r.created) }}</small>
                  </div>
                  <p v-if="runError(r) || r.summary">{{ runError(r) || r.summary }}</p>
                </template>
              </template>
              <p v-else>尚未执行</p>
              <small v-if="t.next">下次执行　{{ formatTime(t.next, t.zone) }} · {{ t.zone }}</small>
            </div>
            <div class="row card-footer">
              <button class="icon" title="打开任务目录" @click="openProjectFolder(t.workspace)">
                <FolderOpen />
              </button>
              <button
                class="icon"
                title="编辑任务"
                :disabled="!!start(t)"
                @click="edit = { task: t, duplicate: false }"
              >
                <Pencil />
              </button>
              <button
                v-if="t.plan.kind"
                class="icon"
                :title="t.plan.paused ? '恢复计划' : '暂停计划'"
                @click="manage(t, t.plan.paused ? 'resume' : 'pause')"
              >
                <ListRestart v-if="t.plan.paused" /><Pause v-else />
              </button>
              <button class="primary ml" :disabled="!connected && !start(t)" @click="submit(t.id)">
                <Play :size="13" />{{
                  start(t)?.status === 'waiting' ? '去回复' : start(t) ? '查看执行' : '立即执行'
                }}
              </button>
            </div>
          </article>
        </div>
        <div v-else class="lib-empty">
          <CalendarClock :size="44" />
          <h3>{{ taskList.length ? '没有匹配的任务' : '创建可重复执行的任务' }}</h3>
          <p v-if="!taskList.length">
            保存要重复执行的工作，随时运行或设置计划。每次执行都有独立的记录和产出目录。
          </p>
          <button v-if="taskList.length" class="secondary" @click="clearFilters">清除筛选</button>
          <button v-else class="secondary" @click="edit = { duplicate: false }">
            <Plus :size="15" />创建第一个任务
          </button>
        </div>
      </div>
    </template>
    <template v-else>
      <div class="row page-head detail-head">
        <button class="icon" title="返回全部任务" @click="selectedTask = ''"><ArrowLeft /></button>
        <h1 class="truncate lib-grow" :title="active.name">{{ active.name }}</h1>
        <button class="icon" title="任务记忆" @click="showMemory(active)"><BookOpen /></button>
        <button class="icon" title="复制任务" @click="edit = { task: active, duplicate: true }">
          <Copy />
        </button>
        <button
          class="icon"
          title="编辑任务"
          :disabled="!!start(active)"
          @click="edit = { task: active, duplicate: false }"
        >
          <Pencil />
        </button>
        <button class="icon" title="删除任务" :disabled="!!start(active)" @click="manage(active, 'delete')">
          <Trash2 />
        </button>
        <button class="primary" :disabled="!connected && !start(active)" @click="submit(active.id)">
          <Play :size="14" />{{
            start(active)?.status === 'waiting' ? '去回复' : start(active) ? '查看执行' : '立即执行'
          }}
        </button>
      </div>
      <div class="scroll task-body">
        <div class="row task-meta">
          <div class="row task-plan">
            <CalendarClock :size="17" class="accent" />
            {{ planLabel(active.plan) }}
            <span v-if="active.plan.paused">已暂停</span>
            <span v-else-if="active.next"
              >下次 {{ formatTime(active.next, active.zone) }} · {{ active.zone }}</span
            >
          </div>
          <div class="task-location">
            <button class="plain" @click="openProjectFolder(active.workspace)" :title="active.workspace">
              <FolderOpen :size="17" /><span class="truncate" dir="rtl"
                ><bdi dir="ltr">{{ active.workspace }}</bdi></span
              >
            </button>
          </div>
          <div v-if="active.plan.kind" class="row ml">
            <button class="plain" @click="manage(active, active.plan.paused ? 'resume' : 'pause')">
              {{ active.plan.paused ? '恢复计划' : '暂停计划' }}
            </button>
            <button class="plain" @click="manage(active, 'cancel')">取消计划</button>
          </div>
        </div>
        <div class="row task-toolbar">
          <div class="row task-tabs">
            <button
              v-for="option in tabs"
              :key="option"
              :class="['plain', { picked: tab === option }]"
              :aria-pressed="tab === option"
              @click="tab = option"
            >
              {{ option }}
            </button>
          </div>
          <div v-if="tab === '执行记录'" class="row task-filters ml">
            <DatePicker
              label="按执行日期筛选"
              v-model="day"
              :zone="active.zone"
              :marked="markedDays"
              clearable
            />
            <ChoiceMenu
              kind="field"
              label="按触发来源筛选"
              :value="source"
              :options="sources"
              @change="source = $event"
            />
          </div>
          <button
            v-if="tab === '任务产出'"
            class="secondary ml"
            :disabled="!selectedFiles.length"
            @click="ask(active)"
          >
            <MessageCircle :size="14" />结合所选文件追问
          </button>
        </div>
        <div v-if="tab === '执行记录' && current" class="history-panels">
          <div class="entries scroll">
            <button
              v-for="r in filtered"
              :key="r.id"
              class="entry-row"
              :class="{ picked: r.id === current.id }"
              :aria-pressed="r.id === current.id"
              @click="selected = r.id"
            >
              <strong>{{ formatTime(r.created, active.zone) }}</strong>
              <span class="row">
                <span :class="['state', r.status]">{{ runStates[r.status] }}</span>
                <span class="ml">{{
                  r.retry ? '补跑 / 重试' : r.source === 'manual' ? '手动' : '定时'
                }}</span>
              </span>
            </button>
          </div>
          <article :key="current.id" class="run-info scroll">
            <div class="row wrap run-heading">
              <span :class="['run-symbol', current.status]">
                <LoaderCircle v-if="live(current)" class="spin" :size="22" />
                <CheckCircle2 v-else-if="current.status === 'done'" :size="22" />
                <CircleStop v-else-if="current.status === 'interrupted'" :size="22" />
                <TriangleAlert v-else :size="22" />
              </span>
              <h2>{{ runStates[current.status] }}</h2>
              <span v-if="current.result && current.level" :class="['state', current.level]">{{
                levels[current.level]
              }}</span>
              <div class="row ml">
                <button v-if="current.threadId" class="plain" @click="conversation(current)">
                  <MessageCircle :size="16" />{{ current.status === 'waiting' ? '去回复' : '查看会话' }}
                </button>
                <button v-if="live(current)" class="secondary" @click="stop(current)">
                  <Square :size="14" />停止
                </button>
                <button
                  v-else-if="current.status !== 'done'"
                  class="secondary"
                  :disabled="!!start(active)"
                  @click="submit(active.id, current.id)"
                >
                  <RotateCcw :size="15" />{{ current.status === 'skipped' ? '补跑' : '重试' }}
                </button>
              </div>
            </div>
            <p v-if="runError(current)" class="run-text" :class="{ failed: current.status === 'failed' }">
              {{ current.error }}
            </p>
            <p v-if="current.summary" class="run-text">{{ current.summary }}</p>
            <div v-if="current.result && Object.keys(fields(current)).length" class="row wrap">
              <span v-for="(v, k) in fields(current)" :key="k" class="lib-chip"
                >{{ k }} · {{ v ?? '—' }}</span
              >
            </div>
            <dl v-if="current.start || current.planned || current.from" class="stats">
              <template v-if="current.start">
                <dt>开始时间</dt>
                <dd>{{ formatTime(current.start, active.zone) }}</dd>
                <template v-if="current.end">
                  <dt>执行时长</dt>
                  <dd>{{ Math.max(0, Math.round((current.end - current.start) / 1000)) }} 秒</dd>
                </template>
                <template v-if="current.tokens">
                  <dt>Token 用量</dt>
                  <dd>{{ current.tokens.toLocaleString() }}</dd>
                </template>
              </template>
              <template v-if="current.planned">
                <dt>原计划</dt>
                <dd>
                  {{ formatTime(current.planned, active.zone)
                  }}<template v-if="current.missed > 1">
                    至 {{ formatTime(current.lastMissed, active.zone) }} · 补跑首个时段
                  </template>
                </dd>
              </template>
              <template v-if="current.from">
                <dt>会话范围</dt>
                <dd>
                  {{ formatTime(current.from, active.zone) }} 至 {{ formatTime(current.until, active.zone) }}
                </dd>
              </template>
            </dl>
            <div v-if="current.files.length">
              <button
                v-for="f of current.files"
                :key="f.path"
                class="plain file"
                @click="viewFile(current, f.path)"
              >
                <FileText :size="16" /><span class="truncate">{{ f.path }}</span>
                <small class="ml">{{ f.size.toLocaleString() }} B</small>
              </button>
            </div>
            <div v-if="current.output || current.start" class="row wrap run-links">
              <button
                v-if="current.output"
                class="plain"
                @click="openProjectFolder(current.workspace + '\\' + current.output)"
              >
                <FolderOpen :size="17" />产出目录
              </button>
              <button v-if="current.start" class="plain" @click="viewFile(current, '')">
                <ClipboardList :size="16" />输入快照
              </button>
            </div>
          </article>
        </div>
        <div v-else-if="tab === '任务产出' && history.some((r) => r.files.length)">
          <div v-for="r in history.filter((r) => r.files.length)" :key="r.id" class="file-group">
            <small>{{ formatTime(r.created, active.zone) }} · {{ r.output }}</small>
            <div class="row" v-for="f in r.files" :key="f.path">
              <input
                type="checkbox"
                :aria-label="'选择 ' + f.path"
                v-model="selectedFiles"
                :value="r.workspace + '\\' + r.output + '\\' + f.path"
              />
              <button class="plain file" @click="viewFile(r, f.path)">
                <FileText :size="14" />{{ f.path }}
              </button>
            </div>
          </div>
        </div>
        <div class="scroll" v-else-if="tab === '结果对比' && history.length">
          <table>
            <thead>
              <tr>
                <th>时间</th>
                <th>执行状态</th>
                <th>摘要</th>
                <th v-if="withLevel">结果等级</th>
                <th v-for="k in columns" :key="k">{{ k }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in history" :key="r.id">
                <td>{{ formatTime(r.created, active.zone) }}</td>
                <td>{{ runStates[r.status] }}</td>
                <td class="truncate brief" :title="r.error || r.summary">
                  {{ r.error || r.summary || '—' }}
                </td>
                <td v-if="withLevel">{{ r.result ? levels[r.level] : '—' }}</td>
                <td v-for="k in columns" :key="k">{{ fieldValue(r, k) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="lib-empty"><Inbox :size="32" />暂无{{ tab }}</div>
      </div>
    </template>
    <TaskEditor
      v-if="edit"
      :original="edit.task"
      :duplicate="edit.duplicate"
      @close="edit = undefined"
      @saved="saved"
    />
    <dialog ref="confirm" class="lib-dialog" @close="remove = ''">
      <h2>删除「{{ active?.name }}」？</h2>
      <p>将移除任务及其计划，保留原工作目录、产出文件与 Codex 会话。</p>
      <div class="row footbar">
        <button class="plain ml" @click="confirm?.close()">取消</button
        ><button class="secondary lib-danger" v-if="active" @click="manage(active, 'delete')">
          确认删除
        </button>
      </div>
    </dialog>
    <dialog ref="memoryDialog" class="lib-dialog scroll" @close="memoryTask = undefined">
      <h2>任务记忆</h2>
      <form class="lib-form" v-if="memoryTask" @submit.prevent="saveMemory">
        <label
          >MEMORY.md<textarea
            aria-label="任务记忆"
            rows="10"
            v-model="memory.text"
            :readonly="!!start(memoryTask)"
            placeholder="记录下次执行需要了解的背景、偏好或进度"
          />
        </label>
        <small>保存在任务目录，后续执行可读取和更新。请勿存放密码或密钥。</small>
        <p class="lib-error" v-if="memoryProblem">{{ memoryProblem }}</p>
        <div class="row footbar">
          <button class="plain" type="button" :disabled="!!start(memoryTask)" @click="memory.text = ''">
            清空内容
          </button>
          <button class="plain ml" type="button" @click="memoryDialog?.close()">关闭</button>
          <button class="primary" :disabled="memorySaving || !!start(memoryTask)">保存记忆</button>
        </div>
      </form>
    </dialog>
    <dialog ref="preview" class="lib-dialog scroll report">
      <div class="row">
        <h2 class="truncate">{{ fileName }}</h2>
        <button class="icon ml" title="关闭预览" @click="preview?.close()"><X /></button>
      </div>
      <div v-if="isMarkdown" class="markdown" v-html="md.render(content)"></div>
      <pre v-else class="lib-preview">{{ content }}</pre>
    </dialog>
  </section>
</template>
<style scoped>
.task-body {
  flex: 1;
  min-height: 0;
  padding: 0 26px 30px;
}
.schedule-filters,
.storage {
  margin: 0 26px 19px;
  flex-wrap: wrap;
}
.storage {
  background: var(--surface);
  border: 1px solid var(--border);
  padding: 16px;
  border-radius: 12px;
  font-size: 13px;
}
.schedule-filters .plain {
  padding: 7px 12px;
  font-size: 14px;
}
.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 315px), 1fr));
  gap: 16px;
}
.task-card,
.run-info,
.file-group {
  padding: 18px 19px;
  border: 1px solid var(--edge);
  border-radius: 16px;
  background: var(--surface);
  min-width: 0;
}
.task-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  transition: border-color 0.18s;
}
.task-card:hover {
  border-color: color-mix(in srgb, var(--accent) 50%, var(--edge));
}
.title {
  width: 100%;
  text-align: left;
  gap: 12px;
}
.title strong,
.title small {
  display: block;
}
.title small {
  margin-top: 4px;
}
.task-card small,
.file-group small {
  font-size: 13px;
}
.title strong {
  font-size: 17px;
}
.title > svg {
  color: var(--dim);
}
.stamp {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--highlight);
  color: var(--accent);
  display: grid;
  place-items: center;
}
.stamp svg {
  width: 21px;
}
.card-info {
  flex: 1;
  cursor: pointer;
}
.card-info > .row {
  flex-wrap: wrap;
}
.card-info p {
  color: var(--normal);
  font-size: 14px;
  line-height: 1.65;
  margin: 9px 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.card-footer {
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.card-footer .primary {
  padding: 6px 13px;
}
.state {
  font-size: 14px;
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.state:before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.run-text {
  color: var(--normal);
  margin: 0;
  white-space: pre-wrap;
  font-size: 15px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.normal,
.done {
  color: var(--green);
}
.waiting,
.warning {
  color: var(--amber);
}
.failed,
.abnormal {
  color: var(--red);
}
.queued,
.running {
  color: var(--accent);
}
.wrap,
.task-meta,
.task-toolbar,
.task-filters,
.task-tabs {
  flex-wrap: wrap;
}
.task-page .detail-head {
  padding-bottom: 8px;
}
.detail-head .primary,
.task-body .plain,
.task-body .secondary {
  font-size: 14px;
  gap: 7px;
}
.task-meta {
  gap: 8px 18px;
  margin-bottom: 20px;
}
.task-plan {
  color: var(--normal);
  flex-wrap: wrap;
}
.task-plan span {
  color: var(--muted);
}
.task-location {
  min-width: 0;
  flex: 1 1 165px;
}
.task-location button {
  max-width: 100%;
}
.task-toolbar {
  gap: 12px;
  padding-bottom: 12px;
  margin-bottom: 20px;
  border-bottom: 1px solid var(--border);
}
.task-tabs .plain {
  position: relative;
  padding: 7px 12px;
  font-size: 15px;
  font-weight: 550;
}
.task-tabs .picked {
  background: transparent;
  color: var(--accent);
}
.task-tabs .picked::after {
  content: '';
  position: absolute;
  inset: auto 10px -13px;
  height: 3px;
  border-radius: 3px;
  background: var(--accent);
}
.brief {
  max-width: 300px;
}
.task-filters :deep(.date-trigger),
.task-filters :deep(.choice-trigger.field) {
  width: max-content;
  min-width: 118px;
  flex: none;
  font-size: 14px;
  padding: 6px 11px;
}
.history-panels {
  display: grid;
  grid-template-columns: clamp(214px, 24%, 260px) minmax(0, 1fr);
  align-items: start;
  gap: 20px;
}
.entries {
  display: grid;
  gap: 10px;
  padding: 4px;
  margin: -4px;
}
.entry-row {
  display: grid;
  gap: 10px;
  justify-content: stretch;
  text-align: left;
  padding: 15px 17px;
  border: 1px solid var(--border);
  border-radius: 13px;
  color: var(--muted);
}
.entry-row strong {
  color: var(--normal);
  font-size: 16px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
.entry-row.picked {
  border-color: color-mix(in srgb, var(--accent) 55%, var(--border));
  background: var(--selected);
}
.entry-row.picked strong {
  color: var(--text);
}
.run-info {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  padding: 24px;
}
.run-heading {
  gap: 12px;
}
.run-heading h2 {
  margin: 0;
  font-size: 19px;
}
.run-symbol {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: color-mix(in srgb, currentColor 11%, transparent);
}
.run-symbol.interrupted,
.run-symbol.skipped {
  color: var(--muted);
}
.run-info .lib-chip {
  font-size: 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.stats {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 12px 26px;
  margin: 0;
  line-height: 1.6;
  color: var(--muted);
}
.stats dd {
  color: var(--normal);
  margin: 0;
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}
.run-links {
  gap: 16px;
  border-top: 1px solid var(--border);
  padding-top: 14px;
  margin-bottom: -6px;
}
.run-links .plain {
  color: var(--normal);
}
.file {
  width: 100%;
  justify-content: flex-start;
  border-bottom: 1px solid var(--border);
  padding: 11px 5px;
  margin: 5px 0;
}
.file-group {
  margin: 10px 0;
}
table {
  width: 100%;
  white-space: nowrap;
  font-size: 14px;
  border-collapse: collapse;
}
td,
th {
  text-align: left;
  padding: 11px;
  border-bottom: 1px solid var(--border);
}
th {
  color: var(--muted);
  background: var(--surface);
}
.report {
  width: min(820px, 94vw);
  padding-bottom: 25px;
}
@container (width > 750px) {
  .task-body:has(.history-panels) {
    display: flex;
    flex-direction: column;
  }
  .history-panels {
    min-height: 0;
    grid-template-rows: minmax(0, 1fr);
  }
  .entries,
  .run-info {
    max-height: 100%;
  }
}
@container (max-width:750px) {
  .task-body {
    padding: 0 14px 22px;
  }
  .history-panels {
    grid-template-columns: 1fr;
  }
  .entries {
    display: flex;
  }
  .entry-row {
    flex: 0 0 198px;
    padding: 12px 14px;
    gap: 7px;
  }
  .task-toolbar {
    margin-bottom: 16px;
  }

  .task-meta {
    margin-bottom: 14px;
  }
  .history-panels {
    gap: 16px;
  }
  .schedule-filters {
    margin: 0 14px 14px;
  }
  .run-info {
    padding: 18px;
    gap: 16px;
  }
  .stats {
    gap: 10px 16px;
  }
}
@container (max-width: 590px) {
  .task-tabs .picked::after {
    bottom: -3px;
  }
}
</style>
