<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import {
  CalendarClock,
  ChevronRight,
  Cpu,
  FolderOpen,
  MessagesSquare,
  Play,
  Settings2,
  X,
} from 'lucide-vue-next'
import { connected, message, projects, listThreads, type Thread } from './board'
import ChoiceMenu from './ChoiceMenu.vue'
import DatePicker from './DatePicker.vue'
import TimeField from './TimeField.vue'
import SessionOptions from './SessionOptions.vue'
import ResourceLinks from './ResourceLinks.vue'
import { expandResources, matches, resourceDocs } from './resources'
import { formatTime, newPlan, newTask, schedulerKinds, type Task } from './tasks'
import { writeStore } from './store'
const props = defineProps<{ original?: Task; duplicate: boolean }>()
const emit = defineEmits<{ close: []; saved: [string, boolean] }>()
const dialog = ref<HTMLDialogElement>()
const form = ref<Task>(props.original ? JSON.parse(JSON.stringify(props.original)) : newTask())
const text = ref('')
const root = ref('')
const directory = computed(
  () => form.value.workspace || root.value + '\\' + (form.value.name.trim() || '任务名称'),
)
const problem = ref('')
const hash = ref('')
const external = ref(false)
const conflicting = ref<{ text: string; hash: string }>()
const saving = ref(false)
const enabled = ref(!!form.value.plan.kind)
const scheduleFields = ref<HTMLElement>()
watch(
  enabled,
  (on) => {
    if (on) scheduleFields.value?.scrollIntoView({ block: 'nearest' })
  },
  { flush: 'post' },
)
function revealOptions(e: Event) {
  const panel = e.currentTarget as HTMLDetailsElement
  if (panel.open && panel.contains(document.activeElement)) panel.scrollIntoView({ block: 'nearest' })
}
const times = ref<number[]>([])
const scheduleError = ref('')
const targets = ref<Thread[]>([])
const scope = ref(form.value.history && !form.value.paths.length ? 'all' : 'selected')
const days = ref(Number.parseInt(form.value.history) || 7)
const range = computed(() => (/^\d+d$/.test(form.value.history) ? 'rolling' : form.value.history))
const ranges = [
  { value: 'today', label: '今天' },
  { value: 'yesterday', label: '昨天' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'rolling', label: '自定义最近天数' },
]
function setRange(value: string) {
  form.value.history = value === 'rolling' ? `${days.value}d` : (value as Task['history'])
}
const scopes = [
  { value: 'selected', label: '仅选中的项目' },
  { value: 'all', label: '全部可读项目' },
]
const sessionChoices = computed(() => [
  { value: 'new', label: '每次新建' },
  { value: 'previous', label: '延续上次会话' },
  ...(form.value.workspace ? [{ value: 'target', label: '指定目录中的会话' }] : []),
])
const targetChoices = computed(() =>
  targets.value.map((t) => ({ value: t.id, label: t.name || t.preview || t.id })),
)
const planChoices = Object.entries(schedulerKinds)
  .filter(([kind]) => kind)
  .map(([value, label]) => ({ value, label }))
const notifications = computed(() => [
  { value: 'all', label: '每次完成' },
  { value: 'failed', label: '仅失败' },
  ...(form.value.structured || form.value.notify === 'issue'
    ? [{ value: 'issue', label: '仅异常或提醒' }]
    : []),
  { value: 'silent', label: '静默' },
])
function toggleStructured() {
  if (!form.value.structured && form.value.notify === 'issue') form.value.notify = 'all'
}
const weekdays = ['日', '一', '二', '三', '四', '五', '六']
const ready = ref(false)
const context = computed(() => {
  try {
    return { ...expandResources(form.value.refs), error: '' }
  } catch (e) {
    return { text: '', entries: [], error: message(e) }
  }
})
const endpoints = computed(() => context.value.entries.filter((r) => r.endpoint))
const production = computed(() =>
  context.value.entries.filter((r) =>
    /生产|\bprod(?:uction)?\b/i.test([r.environment, ...r.fields.map((f) => f.value)].join(' ')),
  ),
)
const mention = computed(() => text.value.match(/@([^\s@]*)$/))
function addRef(id: string) {
  text.value = text.value.slice(0, mention.value?.index)
  if (!form.value.refs.includes(id)) form.value.refs.push(id)
}
if (!form.value.plan.kind) form.value.plan = { ...newPlan(), kind: 'daily', zone: form.value.zone }
if (props.duplicate) {
  Object.assign(form.value, {
    id: crypto.randomUUID(),
    revision: '',
    workspace: '',
    name: form.value.name + ' 副本',
    session: 'new',
    target: '',
    fetch: false,
  })
  enabled.value = false
}
onMounted(async () => {
  dialog.value?.showModal()
  try {
    root.value = await call<string>('Board.TaskRoot')
    if (props.original) {
      try {
        const doc = await call<{ text: string; hash: string }>('Board.TaskDocument', props.original.id)
        text.value = doc.text
        if (!props.duplicate) {
          hash.value = doc.hash
          external.value = props.original.hash !== doc.hash
        }
      } catch (e) {
        problem.value = '原文件无法读取。请重新选择目录或恢复 TASK.md。' + message(e)
      }
    }
    ready.value = true
  } catch (e) {
    problem.value = message(e)
  }
})
async function pick() {
  try {
    const selection = await call<{ path: string; document: { text: string; hash: string } } | null>(
      'Board.PickTaskFolder',
      !!form.value.revision,
    )
    if (!selection || selection.path === form.value.workspace) return
    const { path, document: doc } = selection
    form.value.workspace = path
    conflicting.value = undefined
    external.value = false
    hash.value = doc.hash
    form.value.target = ''
    form.value.session = 'new'
    if (doc.hash) {
      text.value = doc.text
      external.value = true
    }
    problem.value = ''
  } catch (e) {
    problem.value = message(e)
  }
}
function useDefaultDirectory() {
  form.value.workspace = ''
  form.value.session = 'new'
  form.value.target = ''
  hash.value = ''
  external.value = false
  conflicting.value = undefined
}
function resolveConflict(useDisk: boolean) {
  if (!conflicting.value) return
  if (useDisk) text.value = conflicting.value.text
  hash.value = conflicting.value.hash
  conflicting.value = undefined
  problem.value = ''
  external.value = false
}
watch(
  () => [form.value.session, form.value.workspace],
  async () => {
    if (form.value.session !== 'target' || !form.value.workspace) return
    try {
      targets.value = (await listThreads('', form.value.workspace)).data
    } catch (e) {
      problem.value = message(e)
    }
  },
  { immediate: true },
)
watch(
  () => [enabled.value, form.value.zone, JSON.stringify(form.value.plan)],
  (_, __, cleanup) => {
    times.value = []
    scheduleError.value = ''
    if (!enabled.value) return
    let stale = false
    const timer = setTimeout(async () => {
      try {
        const dates = await call<number[]>('Board.SchedulePreview', {
          ...form.value.plan,
          zone: form.value.zone,
        })
        if (!stale) {
          times.value = dates
          if (!dates.length) scheduleError.value = '请选择未来的日期和时间'
        }
      } catch (e) {
        if (!stale) scheduleError.value = message(e)
      }
    }, 120)
    cleanup(() => {
      clearTimeout(timer)
      stale = true
    })
  },
  { immediate: true },
)
async function save(start = false) {
  const t = form.value
  if (saving.value || !ready.value || !t.name.trim() || !text.value.trim()) return
  if (enabled.value && t.plan.kind === 'once' && !t.plan.date) {
    problem.value = '请选择执行日期'
    return
  }
  if (range.value === 'rolling') {
    if (!Number.isInteger(days.value) || days.value < 1 || days.value > 365) {
      problem.value = '请输入 1 至 365 天'
      return
    }
    t.history = `${days.value}d`
  }
  if (t.session === 'target' && !t.target) {
    problem.value = '请选择目标会话'
    return
  }
  if (t.history && scope.value === 'selected' && !t.paths.length) {
    problem.value = '请至少选择一个项目'
    return
  }
  try {
    new Intl.DateTimeFormat('zh-CN', { timeZone: t.zone })
  } catch {
    problem.value = '请填写有效的时区名称，例如 Asia/Shanghai'
    return
  }
  if (context.value.error) {
    problem.value = context.value.error
    return
  }
  saving.value = true
  try {
    if (t.revision && t.workspace === props.original?.workspace && hash.value) {
      const doc = await call<{ text: string; hash: string }>('Board.TaskDocument', t.id)
      if (doc.hash !== hash.value) {
        conflicting.value = doc
        problem.value = 'TASK.md 已在外部修改，请对照任务说明选择保留的版本。'
        return
      }
    }
    const task = {
      ...t,
      plan: enabled.value ? t.plan : newPlan(),
      target: t.session === 'target' ? t.target : '',
      paths: t.history && scope.value === 'selected' ? t.paths : [],
      fetch: !!endpoints.value.length && t.fetch,
    }
    await writeStore('SaveTask', task, text.value, hash.value)
    emit('saved', task.id, start)
  } catch (e) {
    problem.value = message(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="lib-dialog task-editor"
    aria-labelledby="task-editor-title"
    @cancel.prevent="!saving && emit('close')"
  >
    <div class="row editor-head">
      <h2 id="task-editor-title">{{ form.revision ? '编辑任务' : '新建任务' }}</h2>
      <button class="icon ml" title="关闭" @click="emit('close')"><X /></button>
    </div>
    <form @submit.prevent="save()">
      <div class="scroll lib-form editor-body">
        <label>任务名称<input autofocus v-model="form.name" required placeholder="输入任务名称" /></label>
        <p v-if="external" class="lib-error">已载入目录中的 TASK.md。请先核对内容，保存后使用当前版本。</p>
        <div v-if="conflicting">
          <b>磁盘中的 TASK.md</b>
          <pre class="lib-preview">{{ conflicting.text }}</pre>
          <div class="row">
            <button type="button" class="secondary" @click="resolveConflict(true)">采用磁盘内容</button>
            <button type="button" class="secondary" @click="resolveConflict(false)">保留下方编辑内容</button>
          </div>
          <small>选择版本后可继续编辑，点保存才会写入文件。</small>
        </div>
        <div class="lib-label">
          <label for="task-instructions">任务说明</label>
          <div class="instructions">
            <textarea
              id="task-instructions"
              v-model="text"
              rows="4"
              required
              placeholder="描述要完成的工作和期望的结果，输入 @ 可引用资源。"
            />
            <div v-if="mention" class="inline">
              <button
                v-for="r of resourceDocs.filter((r) => matches(r, mention?.[1] || '')).slice(0, 8)"
                :key="r.id"
                type="button"
                class="lib-chip"
                @click="addRef(r.id)"
              >
                {{ r.name }}
              </button>
            </div>
            <div class="inline">
              <ResourceLinks v-model="form.refs" />
              <button v-if="!form.history" type="button" class="plain lib-add" @click="setRange('today')">
                <MessagesSquare :size="15" />添加会话记录
              </button>
            </div>
          </div>
        </div>
        <p v-if="production.length" class="lib-error">
          涉及生产环境 · {{ production.map((r) => r.name).join('、') }}
        </p>
        <p v-if="context.error" class="lib-error">{{ context.error }}</p>
        <details v-if="context.text">
          <summary>预览引用内容 · {{ context.text.length }} 字符</summary>
          <pre class="lib-preview">{{ context.text }}</pre>
        </details>
        <div v-if="endpoints.length">
          <label class="inline"
            ><input type="checkbox" v-model="form.fetch" />允许任务执行时读取以下 HTTPS GET 数据并发送给
            Codex</label
          >
          <p class="lib-muted" v-for="r in endpoints" :key="r.id">
            {{ r.name }} · {{ r.endpoint }} {{ r.credential ? ' · 已绑定凭据' : '' }}
          </p>
        </div>
        <div class="lib-form extra-input" v-if="form.history">
          <div class="row">
            <MessagesSquare :size="16" />会话记录
            <button class="icon ml" type="button" title="移除会话记录" @click="setRange('')"><X /></button>
          </div>
          <div class="pair">
            <div class="lib-label">
              时间范围
              <ChoiceMenu kind="field" label="时间范围" :value="range" :options="ranges" @change="setRange" />
            </div>
            <div class="lib-label">
              授权范围
              <ChoiceMenu
                kind="field"
                label="授权范围"
                :value="scope"
                :options="scopes"
                @change="scope = $event"
              />
            </div>
          </div>
          <label v-if="range === 'rolling'"
            >最近天数<input type="number" required min="1" max="365" v-model.number="days"
          /></label>
          <div v-if="scope === 'selected'" class="targets scroll">
            <label v-for="path in projects" :key="path" class="inline">
              <input type="checkbox" :value="path" v-model="form.paths" />{{ path }}
            </label>
            <small v-if="!projects.length">请先添加项目，或更改授权范围。</small>
          </div>
          <small>将所选范围的提问和正式回复提供给本次 Codex 会话，排除本任务生成的会话。</small>
          <label v-if="!enabled"
            >时区<input v-model.trim="form.zone" required placeholder="Asia/Shanghai"
          /></label>
        </div>
        <div class="settings-list">
          <div class="setting task-directory">
            <span class="row"><FolderOpen :size="17" />工作目录</span>
            <span
              class="truncate lib-grow"
              dir="rtl"
              :title="form.workspace || directory + '\n保存时自动创建独立目录，每次执行的产出分开保存。'"
              ><bdi dir="ltr">{{ directory }}</bdi></span
            >
            <button type="button" class="plain" @click="pick">选择目录</button>
            <button
              type="button"
              v-if="form.workspace && !form.revision"
              class="plain"
              @click="useDefaultDirectory"
            >
              自动创建
            </button>
          </div>
          <small v-if="original && form.workspace !== original.workspace && !duplicate"
            >原目录与历史文件保留在原位置。</small
          >
          <div class="setting">
            <span class="row"><Cpu :size="17" />模型与权限</span>
            <div class="inline opts ml">
              <SessionOptions
                v-model:model="form.model"
                v-model:effort="form.effort"
                v-model:access="form.access"
              />
            </div>
          </div>
          <small v-if="form.access === 'read-only'">只读权限可能需要审批才能保存产出。</small>
          <p v-if="form.access === 'full'" class="lib-error">
            完全访问可读写工作目录外的文件且无需审批。请仅对可信任务启用。
          </p>
          <label class="setting timer">
            <CalendarClock :size="17" />定时执行
            <input type="checkbox" role="switch" v-model="enabled" />
          </label>
          <div v-if="enabled" ref="scheduleFields" class="lib-form setting-fields">
            <div class="pair">
              <div class="lib-label">
                重复规则
                <ChoiceMenu
                  kind="field"
                  label="重复规则"
                  :options="planChoices"
                  :value="form.plan.kind"
                  @change="form.plan.kind = $event as Task['plan']['kind']"
                />
              </div>
              <label v-if="form.plan.kind === 'interval'"
                >间隔分钟<input
                  type="number"
                  min="1"
                  max="525600"
                  required
                  v-model.number="form.plan.minutes"
              /></label>
              <div class="lib-label" v-else>时间<TimeField v-model="form.plan.time" /></div>
            </div>
            <div v-if="form.plan.kind === 'once'" class="lib-label">
              日期<DatePicker v-model="form.plan.date" :zone="form.zone" label="执行日期" />
            </div>
            <div class="inline weekdays" v-if="form.plan.kind === 'weekly'">
              <label v-for="(d, i) in weekdays" :key="d" class="inline"
                ><input type="checkbox" v-model="form.plan.days" :value="i" />{{ d }}</label
              >
            </div>
            <small v-if="scheduleError" class="lib-error">{{ scheduleError }}</small>
            <small v-else-if="form.plan.paused">当前已暂停，恢复后按计划执行</small>
            <small v-else-if="times.length"
              >预计执行 · {{ times.map((d) => formatTime(d, form.zone)).join('、') }}</small
            >
            <small v-else>正在计算执行时间…</small>
            <label>时区<input v-model.trim="form.zone" required placeholder="Asia/Shanghai" /></label>
          </div>
          <details
            class="advanced"
            @toggle="revealOptions"
            :open="!!original && (form.structured || form.session !== 'new' || form.notify !== 'all')"
          >
            <summary class="setting">
              <Settings2 :size="17" />会话、通知与输出<ChevronRight class="ml" :size="18" />
            </summary>
            <div class="lib-form setting-fields">
              <div class="pair">
                <div class="lib-label">
                  会话策略
                  <ChoiceMenu
                    kind="field"
                    label="会话策略"
                    :options="sessionChoices"
                    :value="form.session"
                    @change="form.session = $event as Task['session']"
                  />
                </div>
                <div class="lib-label">
                  通知
                  <ChoiceMenu
                    kind="field"
                    label="通知"
                    :options="notifications"
                    :value="form.notify"
                    @change="form.notify = $event as Task['notify']"
                  />
                </div>
              </div>
              <div class="lib-label" v-if="form.session === 'target'">
                目标会话
                <ChoiceMenu
                  kind="field"
                  label="目标会话"
                  search-placeholder="搜索当前目录中的会话"
                  :value="form.target"
                  :options="targetChoices"
                  @change="form.target = $event"
                />
              </div>
              <small v-if="!form.workspace">选择已有目录后，也可以指定该目录中的会话。</small>
              <label class="inline">
                <input type="checkbox" v-model="form.structured" @change="toggleStructured" />附加结构化结果
              </label>
              <small v-if="form.structured"
                >额外生成 result.json，方便跨次对比。可在任务说明中指定要保留的字段。</small
              >
            </div>
          </details>
        </div>
      </div>
      <div class="footbar">
        <div class="lib-error scroll" role="alert" v-if="problem">{{ problem }}</div>
        <div class="row">
          <button type="button" class="plain ml" @click="emit('close')">取消</button>
          <button class="secondary" :disabled="saving || !ready">保存</button>
          <button
            type="button"
            class="primary"
            :disabled="!connected || saving || !ready || !text.trim() || !form.name.trim()"
            @click="save(true)"
          >
            <Play :size="14" />保存并运行
          </button>
        </div>
      </div>
    </form>
  </dialog>
</template>
<style scoped>
.task-editor {
  --gutter: 28px;
  width: min(744px, 94vw);
  max-height: min(92dvh, 920px);
  padding: 0;
  overflow: hidden;
}
.task-editor[open],
form {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.editor-head {
  flex: none;
  padding: 20px var(--gutter) 14px;
}
.editor-head h2 {
  font-size: 21px;
  margin: 0;
}
.editor-body {
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
  padding: 4px var(--gutter) 12px;
  scroll-padding: 14px;
  overflow-anchor: none;
}
.editor-body label,
.editor-body .lib-label,
.editor-body summary {
  gap: 8px;
  font-size: 14px;
}
.editor-body > label,
.editor-body > .lib-label > label,
.editor-body .instructions textarea {
  font-size: 15px;
}
.editor-body small,
.editor-body .lib-muted {
  font-size: 13px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.editor-body p {
  margin: 0;
}
.editor-body :deep(.inline) {
  gap: 8px;
}
.editor-body :deep(.choice-trigger),
.editor-body :deep(.date-trigger),
.editor-body :deep(.lib-chip),
.editor-body .plain {
  font-size: 14px;
}
.instructions {
  border-radius: 12px;
  border: 1px solid var(--edge);
  background: var(--side);
}
.instructions:has(textarea:focus) {
  border-color: var(--accent);
}
.editor-body .instructions textarea {
  display: block;
  background: transparent;
  border: 0;
  padding: 12px 14px;
  field-sizing: content;
  resize: none;
  min-height: 112px;
  max-height: 40vh;
  line-height: 1.7;
}
.instructions > .inline {
  padding: 8px 10px 10px;
}
.instructions :deep(.lib-add) {
  border-color: transparent;
  background: var(--raised);
  padding: 7px 10px;
  font-size: 14px;
}
.instructions :deep(.lib-add[aria-expanded='true']) {
  border-color: var(--accent);
}
.extra-input {
  padding: 16px;
  border: 1px solid var(--edge);
  border-radius: 12px;
}
.editor-body .weekdays {
  gap: 16px;
}
.targets {
  max-height: 130px;
  overflow-wrap: anywhere;
}
.settings-list {
  border-top: 1px solid var(--border);
  padding-top: 8px;
}
.settings-list .setting {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 50px;
  color: var(--normal);
  font-size: 15px;
}
.setting > svg,
.setting .row > svg {
  color: var(--muted);
}
.setting > .row {
  flex: none;
  gap: 10px;
}
.task-directory .truncate {
  margin-left: 12px;
  color: var(--muted);
  font-size: 14px;
  text-align: right;
}
.task-directory .plain {
  color: var(--accent);
}
.opts {
  min-width: 0;
  color: var(--normal);
  justify-content: flex-end;
}
.opts :deep(.choice-trigger) {
  max-width: 100%;
}
.opts :deep(.choice-trigger:not(.caution, :hover, .expanded)) {
  background: var(--raised);
}
.settings-list > .lib-error,
.settings-list > small {
  display: block;
  padding: 0 0 10px 26px;
}
.setting-fields {
  padding: 6px 0 16px 26px;
  gap: 16px;
}
.timer,
.advanced summary {
  cursor: pointer;
  border-radius: 9px;
  padding: 0 10px;
  margin-inline: -10px;
}
.timer:hover,
.advanced summary:hover {
  background: var(--hover);
}
.advanced summary::before {
  display: none;
}
.advanced[open] > summary .ml {
  transform: rotate(90deg);
}
.advanced[open] > summary.setting {
  margin-bottom: 4px;
}
.timer input[role='switch'] {
  display: block;
  justify-items: start;
  width: 36px;
  height: 21px;
  margin-left: auto;
  padding: 3px;
  border: 0;
  border-radius: 12px;
  background: var(--dim);
}
.settings-list .timer input[role='switch']::before {
  content: '';
  display: block;
  width: 15px;
  height: 15px;
  background: white;
  border: 0;
  border-radius: 50%;
}
.timer input[role='switch']:checked {
  background: var(--accent);
}
.timer input[role='switch']:checked::before {
  background: var(--ink);
  transform: translateX(15px);
}
.task-editor .footbar {
  flex: none;
  position: static;
  padding: 16px var(--gutter);
}
.footbar .lib-error {
  margin-bottom: 10px;
  max-height: 15vh;
}
.footbar .row {
  gap: 12px;
}
.footbar button {
  font-size: 14px;
  padding: 9px 18px;
}
@media (max-height: 710px), (max-width: 680px) {
  .task-editor {
    --gutter: 20px;
    max-height: calc(100dvh - 32px);
  }
  .editor-head,
  .task-editor .footbar {
    padding-block: 12px;
  }
  .editor-body {
    gap: 14px;
    padding-block: 4px 8px;
  }
  .settings-list .setting {
    min-height: 44px;
  }
  .editor-body .instructions textarea {
    min-height: 92px;
    max-height: 32vh;
  }
  .setting-fields {
    padding-left: 0;
  }
}
</style>
