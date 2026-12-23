<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import { CalendarClock, FolderOpen, Play, ShieldCheck, X } from 'lucide-vue-next'
import { connected, message, projects, listThreads, type Thread } from './board'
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
const problem = ref('')
const hash = ref('')
const external = ref(false)
const conflicting = ref<{ text: string; hash: string }>()
const saving = ref(false)
const enabled = ref(!!form.value.plan.kind)
const times = ref<number[]>([])
const scheduleError = ref('')
const targets = ref<Thread[]>([])
const scope = ref(form.value.paths.length ? 'selected' : 'all')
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
  context.value.entries.filter((r) => /生产|\bprod(?:uction)?\b/i.test(r.environment)),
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
  <dialog ref="dialog" class="lib-dialog scroll" @cancel.prevent="!saving && emit('close')">
    <div class="row">
      <h2>{{ form.revision ? '编辑任务' : '新建任务' }}</h2>
      <button class="icon ml" title="关闭" @click="emit('close')"><X /></button>
    </div>
    <form class="lib-form" @submit.prevent="save()">
      <label>任务名称<input autofocus v-model="form.name" required placeholder="例如，每周工作总结" /></label>
      <div class="lib-label">
        工作目录
        <div class="row">
          <code class="lib-grow truncate" :title="form.workspace || root">{{
            form.workspace || root + ' / ' + (form.name || '任务名称')
          }}</code>
          <button type="button" class="plain" @click="pick"><FolderOpen :size="15" />选择目录</button>
          <button
            type="button"
            v-if="form.workspace && !form.revision"
            class="plain"
            @click="useDefaultDirectory"
          >
            自动创建
          </button>
        </div>
        <small v-if="!form.workspace">保存时创建独立目录，报告保存在 outputs 下。</small>
        <small v-if="original && form.workspace !== original.workspace && !duplicate"
          >原目录与历史文件保留在原位置。</small
        >
      </div>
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
      <label
        >任务说明<textarea
          v-model="text"
          rows="5"
          required
          placeholder="要完成什么、如何检查结果、需要生成哪些报告？输入 @ 引用资源。"
        />
      </label>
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
      <ResourceLinks v-model="form.refs" />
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
      <div class="pair">
        <label
          >读取 Codex 历史<select v-model="form.history">
            <option value="">不读取</option>
            <option value="week">本周至执行时</option>
            <option value="yesterday">昨天</option>
            <option value="7d">最近 7 天</option>
          </select></label
        >
        <label
          >会话策略<select v-model="form.session">
            <option value="new">每次新建</option>
            <option value="previous">延续上次会话</option>
            <option value="target" :disabled="!form.workspace">指定目录中的会话</option>
          </select></label
        >
      </div>
      <label v-if="form.session === 'target'"
        >目标会话<select v-model="form.target" required>
          <option value="">请选择</option>
          <option v-for="thread of targets" :key="thread.id" :value="thread.id">
            {{ thread.name || thread.preview || thread.id }}
          </option>
        </select></label
      >
      <template v-if="form.history">
        <label
          >授权范围<select v-model="scope">
            <option value="all">全部可读项目的会话</option>
            <option value="selected">仅选中的项目</option>
          </select></label
        >
        <div v-if="scope === 'selected'" class="targets scroll">
          <label v-for="path in projects" :key="path" class="inline"
            ><input type="checkbox" :value="path" v-model="form.paths" />{{ path }}</label
          >
        </div>
        <small
          >会将所选范围的提问和正式回复提供给本次 Codex
          会话，排除本任务生成的会话。请确认范围内不含敏感资料。</small
        >
      </template>
      <label class="inline"
        ><input type="checkbox" v-model="form.structured" />要求生成结构化结果（result.json）</label
      >
      <label class="inline timer"
        ><input type="checkbox" v-model="enabled" /><CalendarClock :size="16" />定时执行</label
      >
      <template v-if="enabled">
        <div class="pair">
          <label
            >重复规则<select v-model="form.plan.kind">
              <option v-for="kind in Object.keys(schedulerKinds).filter(Boolean)" :key="kind" :value="kind">
                {{ schedulerKinds[kind as keyof typeof schedulerKinds] }}
              </option>
            </select></label
          >
          <label v-if="form.plan.kind === 'interval'"
            >间隔分钟<input type="number" min="1" max="525600" required v-model.number="form.plan.minutes"
          /></label>
          <label v-else>时间<input type="time" v-model="form.plan.time" required /></label>
        </div>
        <label v-if="form.plan.kind === 'once'"
          >日期<input type="date" required v-model="form.plan.date"
        /></label>
        <div class="inline" v-if="form.plan.kind === 'weekly'">
          <label v-for="(d, i) in weekdays" :key="d" class="inline"
            ><input type="checkbox" v-model="form.plan.days" :value="i" />{{ d }}</label
          >
        </div>
        <small v-if="scheduleError" class="lib-error">{{ scheduleError }}</small>
        <small v-else>{{
          form.plan.paused
            ? '当前已暂停，恢复后按计划执行'
            : '预计执行 · ' + times.map((d) => formatTime(d, form.zone)).join('、')
        }}</small>
      </template>
      <div class="pair">
        <label>时区<input v-model.trim="form.zone" required placeholder="Asia/Shanghai" /></label>
        <label
          >通知<select v-model="form.notify">
            <option value="all">每次完成</option>
            <option value="issue">仅异常或提醒</option>
            <option value="failed">仅失败</option>
            <option value="silent">静默</option>
          </select></label
        >
      </div>
      <div class="inline opts">
        <ShieldCheck :size="16" /><SessionOptions
          v-model:model="form.model"
          v-model:effort="form.effort"
          v-model:access="form.access"
        />
      </div>
      <small v-if="form.access === 'read-only'">只读权限可能需要审批才能保存产出。</small>
      <p v-if="form.access === 'full'" class="lib-error">
        完全访问可读写工作目录外的文件且无需审批。请仅对可信任务启用。
      </p>
      <div class="footbar">
        <div class="lib-error" v-if="problem">{{ problem }}</div>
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
.timer {
  border-top: 1px solid var(--border);
  padding-top: 16px;
}
.opts {
  background: var(--side);
  border-radius: 12px;
  padding: 7px 10px;
  color: var(--muted);
}
.targets {
  max-height: 130px;
  overflow-wrap: anywhere;
}
dialog {
  width: min(690px, 94vw);
}
.footbar .lib-error {
  margin-bottom: 8px;
}
</style>
