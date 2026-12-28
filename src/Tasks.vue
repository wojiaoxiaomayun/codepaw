<script setup lang="ts">
import { roles } from './roles'
import InfoHint from './InfoHint.vue'
import OpenDocumentButton from './OpenDocumentButton.vue'
import { openExternalFile, ruleFor } from './fileRules'
import { isPreviewImage } from './fileRefs'
import { isDocument } from './turnChanges'
import { computed, ref, watch, nextTick, onMounted } from 'vue'
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  ClipboardList,
  ChevronRight,
  CircleAlert,
  Copy,
  FileText,
  FolderOpen,
  Inbox,
  ListRestart,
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
  X,
} from 'lucide-vue-next'
import { call } from 'mygo-runtime'
import { calendarDay } from './timeZone'
import { connected, interrupt, make, message, openProjectFolder, sessionDefaults, toast } from './board'
import {
  taskList,
  runs,
  live,
  levels,
  runStates,
  runThread,
  planLabel,
  pickTaskFolder,
  formatTime,
  runNow,
  conversation,
  sessionFor,
  stopPreparing,
  selectedTask,
  type Task,
  type Run,
} from './tasks'
import { library, writeStore, schedulerError, nativeStore } from './store'
import TaskEditor from './TaskEditor.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import DatePicker from './DatePicker.vue'
import { createMarkdown, followMarkdownLink } from './markdown'
function roleName(id: string) {
  const r = roles.value.find((r) => r.id === id)
  return r ? r.name + (r.archived ? ' · 已归档' : '') : '角色已失效'
}
const md = createMarkdown()
md.disable('image')
const query = ref('')
const filter = ref('全部')
const edit = ref<{ task?: Task; duplicate: boolean }>()
const remove = ref('')
const confirm = ref<HTMLDialogElement>()
const folder = ref('')
watch(
  () => library.value.state.taskRoot,
  (path) => {
    if (path) folder.value = path
  },
)
const showRoot = ref(false)
const expanded = ref('')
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
const bySource = computed(() => history.value.filter((r) => !source.value || r.source === source.value))
const markedDays = computed(() => new Set(bySource.value.map((r) => calendarDay(r.created))))
const filtered = computed(() =>
  bySource.value.filter((r) => !day.value || calendarDay(r.created) === day.value),
)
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
const sourceLabel = (r: Run) => (r.retry ? '补跑 / 重试' : r.source === 'manual' ? '手动' : '定时')
function duration(r: Run) {
  if (!r.start || !r.end) return '—'
  const seconds = Math.max(0, Math.round((r.end - r.start) / 1000))
  if (seconds < 60) return seconds + ' 秒'
  const minutes = Math.floor(seconds / 60)
  return [
    minutes >= 60 && Math.floor(minutes / 60) + ' 小时',
    minutes % 60 && (minutes % 60) + ' 分',
    seconds % 60 && (seconds % 60) + ' 秒',
  ]
    .filter(Boolean)
    .join(' ')
}
function toggleRun(id: string) {
  expanded.value = expanded.value === id ? '' : id
}
function clearFilters() {
  query.value = ''
  filter.value = '全部'
}
function reset() {
  expanded.value = ''
  selectedFiles.value = []
  source.value = ''
  day.value = ''
  tab.value = '执行记录'
}
watch(selectedTask, reset)
function open(t: Task) {
  selectedTask.value = t.id
  const r = start(t)
  if (r) nextTick(() => (expanded.value = r.id))
}
async function configureRoot() {
  try {
    const result = await pickTaskFolder(false)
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
async function submit(id: string, retry = '', again?: Run) {
  try {
    const task = taskList.value.find((t) => t.id === id)
    if (task && start(task)) {
      const r = start(task)!
      open(task)
      if (r.status === 'waiting') conversation(r)
      return
    }
    reset()
    await runNow(id, retry, again)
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
      const task = taskList.value.find((t) => t.id === r.taskId)
      if (!task) throw Error('任务已变化，请刷新后重试')
      await writeStore('CancelQueuedTask', r.taskId, task.revision, r.id)
    } catch (e) {
      toast(message(e))
    }
  } else if (stopPreparing(r.id)) toast('正在停止，将在当前读取结束后取消执行')
  else if (s?.active) await interrupt(s)
  else toast('请进入对应会话处理或停止执行')
}
function outputDir(r: Run) {
  return r.workspace + '\\' + r.output
}
async function viewFile(r: Run, path: string) {
  // Image buttons use FilePreview via data-source. Office files and PDFs
  // cannot be read by the task's UTF-8 text preview.
  if (isPreviewImage(path)) return
  if (isDocument(path)) {
    try {
      await openExternalFile(outputDir(r), path)
    } catch (e) {
      toast('无法打开文档 · ' + message(e))
    }
    return
  }
  try {
    let data = await call<string>('Board.TaskPreview', r.id, path)
    fileName.value = path || '本次输入快照'
    isMarkdown.value = /\.md$/i.test(path)
    if (!path) {
      const snapshot = JSON.parse(data)
      data = snapshot.text
        ? [
            '任务说明',
            snapshot.text,
            ...(snapshot.roleText ? [snapshot.roleText] : []),
            ...Object.entries(snapshot.labels || {}).map(([key, value]) => key + ' · ' + (value || '未填写')),
            '完整快照',
            JSON.stringify(snapshot, null, 2),
          ].join('\n\n')
        : JSON.stringify(snapshot, null, 2)
    } else if (path === 'result.json') data = JSON.stringify(JSON.parse(data), null, 2)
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
          <span>任务根目录</span>
          <InfoHint label="任务根目录" text="仅影响以后自动创建的任务目录，已有文件保留原位置。" />
          <code class="truncate lib-grow" :title="folder">{{ folder }}</code><button
            class="secondary"
            @click="configureRoot"
          >
            更改目录
          </button>
        </div>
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
                  >{{ planLabel(t.plan) }}{{ t.plan.paused ? ' · 已暂停' : ''
                  }}{{ t.roleId ? ' · ' + roleName(t.roleId) : '' }}</small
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
                </template>
              </template>
              <p v-else>尚未执行</p>
              <small v-if="t.next">下次执行　{{ formatTime(t.next) }}</small>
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
          <p v-if="!taskList.length">可手动运行或设置计划，每次执行单独保存结果。</p>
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
            <span v-else-if="active.next">下次 {{ formatTime(active.next) }}</span>
          </div>
          <span class="truncate" v-if="active.roleId" :title="roleName(active.roleId)"
            >执行角色 · {{ roleName(active.roleId) }}</span
          >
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
          <div class="row lib-tabs task-tabs">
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
            <DatePicker label="按执行日期筛选" v-model="day" :marked="markedDays" clearable />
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
        <div v-if="tab === '执行记录' && filtered.length" class="history-table scroll">
          <table aria-label="执行记录">
            <thead>
              <tr>
                <th scope="col">触发时间</th>
                <th scope="col" class="source-col">来源</th>
                <th scope="col">执行状态</th>
                <th scope="col">耗时</th>
                <th scope="col" class="tokens-col">Token 用量</th>
                <th scope="col" class="files-col">产出</th>
                <th scope="col" class="operations">操作</th>
              </tr>
            </thead>
            <tbody v-for="r in filtered" :key="r.id" :class="{ expanded: expanded === r.id }">
              <tr class="entry-row" @click="toggleRun(r.id)">
                <td>
                  <button
                    class="run-toggle"
                    :aria-expanded="expanded === r.id"
                    :title="expanded === r.id ? '收起执行详情' : '展开执行详情'"
                    @click.stop="toggleRun(r.id)"
                  >
                    <ChevronRight :size="16" />
                    <span
                      >{{ formatTime(r.created)
                      }}<span class="compact-source">{{ sourceLabel(r) }}</span></span
                    >
                  </button>
                </td>
                <td class="source-col">{{ sourceLabel(r) }}</td>
                <td>
                  <div class="run-status">
                    <span :class="['state', r.status]" :title="runError(r)">{{ runStates[r.status] }}</span>
                    <span v-if="r.readOnlyFallback" class="level warning" title="本次运行仅获只读权限"
                      >只读</span
                    >
                    <span v-if="r.result && r.level" :class="['level', r.level]">{{ levels[r.level] }}</span>
                  </div>
                </td>
                <td class="duration">{{ duration(r) }}</td>
                <td class="tokens-col">{{ r.tokens ? r.tokens.toLocaleString() : '—' }}</td>
                <td class="files-col">
                  <button
                    v-if="r.output"
                    class="plain"
                    title="打开产出目录"
                    @click.stop="openProjectFolder(r.workspace + '\\' + r.output)"
                  >
                    <FolderOpen :size="16" />{{ r.files.length ? r.files.length + ' 个文件' : '目录' }}
                  </button>
                  <span v-else>—</span>
                </td>
                <td class="operations">
                  <div class="row">
                    <button v-if="runThread(r)" class="plain" @click.stop="conversation(r)">
                      <MessageCircle :size="16" />{{ r.status === 'waiting' ? '去回复' : '查看会话' }}
                    </button>
                    <button
                      v-else-if="r.status === 'failed' && runError(r)"
                      class="plain"
                      :aria-expanded="expanded === r.id"
                      @click.stop="toggleRun(r.id)"
                    >
                      <CircleAlert :size="16" />{{ expanded === r.id ? '收起原因' : '查看原因' }}
                    </button>
                    <button v-if="live(r)" class="plain" @click.stop="stop(r)">
                      <Square :size="14" />停止
                    </button>
                    <button
                      v-else-if="r.status !== 'done'"
                      class="plain"
                      :disabled="!!start(active)"
                      @click.stop="submit(active.id, r.id)"
                    >
                      <RotateCcw :size="15" />{{ r.status === 'skipped' ? '补跑' : '重试' }}
                    </button>
                    <button v-else-if="!runThread(r)" class="plain" @click.stop="toggleRun(r.id)">
                      详情
                    </button>
                  </div>
                </td>
              </tr>
              <tr v-if="expanded === r.id" class="run-info">
                <td colspan="7">
                  <div class="run-details">
                    <p v-if="r.readOnlyFallback && runThread(r)" class="warning">
                      Codex 本次仅允许只读。请在会话中查看结果，部分文件可能未写入。任务仍保留项目编辑设置。
                    </p>
                    <p v-if="runError(r)" :class="{ failed: r.status === 'failed' }">{{ r.error }}</p>
                    <p v-if="r.learningError" class="warning">任务经验未更新 · {{ r.learningError }}</p>
                    <p v-if="r.learned?.length">已更新任务经验 · {{ r.learned.join('、') }}</p>
                    <dl class="stats">
                      <div>
                        <dt>开始时间</dt>
                        <dd>{{ formatTime(r.start) }}</dd>
                      </div>
                      <div v-if="r.end">
                        <dt>结束时间</dt>
                        <dd>{{ formatTime(r.end) }}</dd>
                      </div>
                      <div v-if="r.tokens" class="compact-tokens">
                        <dt>Token 用量</dt>
                        <dd>{{ r.tokens.toLocaleString() }}</dd>
                      </div>
                      <div v-if="r.planned">
                        <dt>原计划</dt>
                        <dd>
                          {{ formatTime(r.planned)
                          }}<template v-if="r.missed > 1">
                            至 {{ formatTime(r.lastMissed) }} · 补跑首个时段</template
                          >
                        </dd>
                      </div>
                      <div v-if="r.from">
                        <dt>会话范围</dt>
                        <dd>{{ formatTime(r.from) }} 至 {{ formatTime(r.until) }}</dd>
                      </div>
                      <template v-if="r.role">
                        <div>
                          <dt>执行角色</dt>
                          <dd :title="r.role.revision">
                            {{ r.role.name }} · {{ r.role.revision.slice(0, 8) }}
                          </dd>
                        </div>
                        <div v-for="(dep, id) in r.role.dependencies" :key="id">
                          <dt>依赖版本</dt>
                          <dd :title="dep.revision">{{ dep.name }} · {{ dep.revision.slice(0, 8) }}</dd>
                        </div>
                        <div v-for="source in r.role.sources" :key="source">
                          <dt>工具来源</dt>
                          <dd>{{ source }}</dd>
                        </div>
                      </template>
                      <div v-for="(value, name) in r.labels" :key="name">
                        <dt>{{ name }}</dt>
                        <dd>{{ value || '未填写' }}</dd>
                      </div>
                    </dl>
                    <div v-if="r.result && Object.keys(fields(r)).length" class="row wrap">
                      <span v-for="(v, k) in fields(r)" :key="k" class="lib-chip"
                        >{{ k }} · {{ v ?? '—' }}</span
                      >
                    </div>
                    <div v-if="r.files.length" :data-source-root="outputDir(r)">
                      <div
                        v-for="f of r.files"
                        :key="f.path"
                        class="row output-file"
                        :data-open-file="f.path"
                      >
                        <button
                          class="plain file"
                          :data-source="isPreviewImage(f.path) ? f.path : undefined"
                          @click="viewFile(r, f.path)"
                        >
                          <FileText :size="16" /><span class="truncate">{{ f.path }}</span
                          ><small class="ml">{{ f.size.toLocaleString() }} B</small>
                        </button>
                        <OpenDocumentButton v-if="ruleFor(f.path)" :path="f.path" :cwd="outputDir(r)" />
                      </div>
                    </div>
                    <div v-if="r.output || r.start || !live(r)" class="row wrap run-links">
                      <button
                        v-if="r.output"
                        class="plain"
                        @click="openProjectFolder(r.workspace + '\\' + r.output)"
                      >
                        <FolderOpen :size="17" />产出目录
                      </button>
                      <button v-if="!live(r)" class="plain" @click="submit(active.id, '', r)">
                        <RotateCcw :size="16" />重新执行
                      </button>
                      <button v-if="r.start" class="plain" @click="viewFile(r, '')">
                        <ClipboardList :size="16" />输入快照
                      </button>
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else-if="tab === '任务产出' && history.some((r) => r.files.length)">
          <div v-for="r in history.filter((r) => r.files.length)" :key="r.id" class="file-group">
            <small>{{ formatTime(r.created) }} · {{ r.output }}</small>
            <div
              class="row output-file"
              v-for="f in r.files"
              :key="f.path"
              :data-source-root="outputDir(r)"
              :data-open-file="f.path"
            >
              <input
                type="checkbox"
                :aria-label="'选择 ' + f.path"
                v-model="selectedFiles"
                :value="r.workspace + '\\' + r.output + '\\' + f.path"
              />
              <button
                class="plain file"
                :data-source="isPreviewImage(f.path) ? f.path : undefined"
                @click="viewFile(r, f.path)"
              >
                <FileText :size="14" /><span class="truncate">{{ f.path }}</span>
              </button>
              <OpenDocumentButton v-if="ruleFor(f.path)" :path="f.path" :cwd="outputDir(r)" />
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
                <td>{{ formatTime(r.created) }}</td>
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
      <h2 class="hint-title">
        任务记忆
        <InfoHint
          v-if="memoryTask"
          label="任务记忆"
          :text="
            '后续执行可读取任务目录中的 MEMORY.md。' +
            (memoryTask.autoLearn && memoryTask.access !== 'read-only'
              ? '已开启自动积累，任务成功后可能更新记忆。'
              : '当前不会自动更新记忆。') +
            '请勿存放密码或密钥。'
          "
        />
      </h2>
      <form class="lib-form" v-if="memoryTask" @submit.prevent="saveMemory">
        <label
          >MEMORY.md<textarea
            aria-label="任务记忆"
            autofocus
            rows="10"
            v-model="memory.text"
            :readonly="!!start(memoryTask)"
            placeholder="记录下次执行需要了解的背景、偏好或进度"
          />
        </label>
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
      <div
        v-if="isMarkdown"
        class="markdown"
        v-html="md.render(content)"
        @mousedown.left="followMarkdownLink"
        @click="followMarkdownLink"
        @keydown.enter="followMarkdownLink"
      ></div>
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
  border-radius: var(--radius-menu);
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
.file-group {
  padding: 18px 19px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-card);
  background: var(--surface);
  min-width: 0;
}
.task-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  transition: border-color 0.18s;
}
.task-card .title:not(:disabled):hover {
  background: transparent;
  color: inherit;
}
.task-card:hover,
.task-card:focus-within {
  background: color-mix(in srgb, var(--hover) 35%, var(--surface));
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
  font-variant-numeric: tabular-nums;
}
.task-card small,
.file-group small {
  font-size: 13px;
}
.title strong {
  font-size: var(--type-section);
  line-height: 1.35;
  font-weight: 600;
}
.title > svg {
  color: var(--dim);
}
.stamp {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-menu);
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
  font-size: var(--type-item);
  line-height: 1.65;
  text-wrap: pretty;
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
.history-table {
  border: 1px solid var(--edge);
  border-radius: var(--radius-preview);
  background: var(--surface);
}
.history-table table {
  font-variant-numeric: tabular-nums;
  color: var(--normal);
  border-collapse: separate;
  border-spacing: 0 var(--item-gap);
}
.history-table th {
  padding: 14px;
  font-weight: 500;
}
.history-table th:first-child {
  padding-left: 38px;
}
.history-table th:last-child {
  text-align: right;
  padding-right: 24px;
}
.entry-row {
  cursor: pointer;
}
.entry-row td {
  padding: 13px 14px;
  height: 66px;
}
.history-table tbody:last-child tr:last-child td {
  border-bottom: 0;
}
.entry-row:hover,
.expanded .entry-row {
  background: var(--hover);
}
.run-toggle {
  padding: 6px 0;
  justify-content: start;
  font-size: 15px;
  text-align: left;
  color: var(--text);
}
.run-toggle svg {
  color: var(--muted);
}
.expanded .run-toggle svg {
  transform: rotate(90deg);
  color: var(--accent);
}
.run-status {
  display: flex;
  align-items: center;
  gap: 8px;
}
.level {
  font-size: 13px;
  border-radius: var(--radius-small);
  padding: 2px 6px;
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.operations .row {
  gap: 8px;
  justify-content: flex-end;
}
.entry-row .plain {
  color: var(--accent);
  padding: 7px;
}
.entry-row .plain:not(:disabled):hover {
  background: var(--highlight);
}
.run-info td {
  padding: 0;
  white-space: normal;
}
.run-details {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  padding: 20px 38px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  background: color-mix(in srgb, var(--side) 70%, transparent);
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 32px;
  margin: 0;
}
.stats div {
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
  overflow-wrap: anywhere;
  gap: 10px;
}
.stats dt {
  max-width: 100%;
  color: var(--muted);
}
.stats dd {
  margin: 0;
  white-space: pre-wrap;
}
.run-info .lib-chip {
  font-size: 14px;
}
.run-links {
  gap: 16px;
  margin-left: -7px;
}
.compact-source,
.stats .compact-tokens {
  display: none;
}
.output-file {
  gap: 8px;
  border-bottom: 1px solid var(--border);
}
.file {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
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
@container (max-width: 1070px) {
  .history-table th,
  .entry-row td {
    padding-inline: 9px;
  }
  .history-table th:first-child {
    padding-left: 33px;
  }
  .operations .row {
    flex-wrap: wrap;
  }
}
@container (max-width: 980px) {
  .files-col {
    display: none;
  }
  .run-status {
    flex-direction: column;
    align-items: start;
    gap: 4px;
  }
}
@container (max-width: 820px) {
  .tokens-col {
    display: none;
  }
  .stats .compact-tokens {
    display: flex;
  }
  .run-details {
    padding: 16px 20px;
  }
}
@container (max-width:750px) {
  .task-body {
    padding: 0 14px 22px;
  }
  .task-toolbar {
    margin-bottom: 16px;
  }
  .task-meta {
    margin-bottom: 14px;
  }
  .schedule-filters {
    margin: 0 14px 14px;
  }
  .source-col {
    display: none;
  }
  .compact-source {
    display: block;
    color: var(--muted);
    margin-top: 4px;
    font-size: 13px;
  }
  .entry-row .plain {
    padding: 6px 4px;
  }
}
@container (max-width: 590px) {
  .task-tabs .picked::after {
    bottom: -3px;
  }
}
</style>
