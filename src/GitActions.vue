<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { callWith } from 'mygo-runtime'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  CloudOff,
  GitCommitHorizontal,
  GitMerge,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
} from 'lucide-vue-next'
import { message, toast } from './board'
import type { GitAction, GitStatus } from './git'

const props = defineProps<{ repo: GitStatus; busy: boolean; draft: string; running?: GitAction }>()
const emit = defineEmits<{ run: [action: GitAction]; conflicts: [] }>()
const menu = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const choice = ref<GitAction>('commit')
const staged = computed(() => props.repo.files.filter((f) => f.staged))
const conflicts = computed(() => props.repo.files.filter((f) => f.kind === 'U'))
const merging = computed(() => props.repo.operation === 'MERGE_HEAD')
const tracking = computed(() => !!props.repo.upstream && !props.repo.operation)
const counts = ref({ ahead: 0, behind: 0 })
const remoteError = ref('')
const checking = ref(false)
let checked = 0
let job: AbortController | undefined
let timer: number

// A remote check runs independently of the local diff and draft. Only
// update counts for the checkout that requested it.
watch(
  () => props.repo,
  (s) => {
    counts.value = { ahead: s.ahead || 0, behind: s.behind || 0 }
    if (!tracking.value) remoteError.value = ''
  },
  { immediate: true },
)
async function checkRemote(force = false) {
  if (
    !tracking.value ||
    checking.value ||
    dialog.value?.open ||
    document.hidden ||
    (!force && (props.busy || Date.now() - checked < 30000))
  )
    return
  const { root, branch, upstream } = props.repo
  const task = (job = new AbortController())
  checking.value = true
  try {
    const answer = await callWith<{ ahead: number; behind: number }>(
      'Board.GitCheckRemote',
      [root, branch, upstream],
      { signal: task.signal },
    )
    if (!task.signal.aborted) {
      counts.value = answer
      remoteError.value = ''
    }
  } catch (e) {
    if (!task.signal.aborted) remoteError.value = message(e)
  } finally {
    if (job === task) {
      checked = Date.now()
      checking.value = false
    }
  }
}
watch(
  () => props.running,
  (action) => {
    if (!action) return
    job?.abort()
    checking.value = false
    remoteError.value = ''
  },
)
onMounted(() => {
  void checkRemote(true)
  timer = window.setInterval(() => void checkRemote(), 120000)
})
onUnmounted(() => {
  job?.abort()
  window.clearInterval(timer)
})

const labels: Record<GitAction, string> = {
  commit: '提交',
  commitUpdate: '提交并更新',
  commitPush: '提交并推送',
  commitSync: '提交并同步',
  pull: '仅拉取并合并',
  sync: '同步更改',
  abort: '中止合并',
  finish: '完成合并',
}
const primary = computed<GitAction>(() => {
  if (merging.value) return 'finish'
  if (!tracking.value) return 'commit'
  if (!staged.value.length && (counts.value.ahead || counts.value.behind)) return 'sync'
  return 'commitUpdate'
})
const canCommit = computed(
  () => !!staged.value.length && !!props.draft.trim() && !props.repo.operation && !conflicts.value.length,
)
const canRun = computed(() => {
  if (props.busy) return false
  if (conflicts.value.length || merging.value) return true
  return primary.value === 'sync' || canCommit.value
})
const caption = computed(() => {
  if (props.running) return labels[props.running] + '中…'
  if (conflicts.value.length) return '处理冲突 (' + conflicts.value.length + ')'
  if (primary.value === 'finish' || primary.value === 'sync') return labels[primary.value]
  if (!staged.value.length) return '提交'
  return (tracking.value ? '提交' : '提交已暂存更改') + ' (' + staged.value.length + ')'
})
const arrows = computed(() => {
  const { ahead, behind } = counts.value
  return [behind ? behind + '↓' : '', ahead ? ahead + '↑' : ''].filter(Boolean).join(' ')
})
const detail = computed(() =>
  !tracking.value
    ? ''
    : props.repo.upstream +
      ' · ' +
      (remoteError.value ? '上次已知状态 · ' : '') +
      '待拉取 ' +
      counts.value.behind +
      ' · 待推送 ' +
      counts.value.ahead,
)
const tips = computed(() => {
  if (props.busy) return props.running ? labels[props.running] + '中，请稍候' : '正在处理 Git 操作，请稍候'
  if (conflicts.value.length) return '点击查看待解决的冲突'
  if (!merging.value && props.repo.operation) return '请先在外部 Git 中完成当前操作'
  if (primary.value === 'sync') return '拉取、合并并推送当前分支'
  if (merging.value) return '提交合并结果，可选填合并说明'
  if (!props.repo.files.length) return '工作区干净，没有可提交的更改'
  if (!staged.value.length)
    return props.repo.files.some((f) => !f.blocked)
      ? '请先点击文件旁的「+」暂存更改'
      : '当前更改无法暂存，请查看文件提示'
  if (!props.draft.trim()) return '请填写提交说明'
  return (tracking.value ? '检查上游、提交并自动合并' : '确认本地提交') + ' · Ctrl+Enter'
})
const options = computed(() => {
  if (merging.value) return [{ value: 'abort', label: '中止合并', icon: RotateCcw, disabled: false }] as const
  return [
    { value: 'commit', label: '仅本地提交', icon: GitCommitHorizontal, disabled: !canCommit.value },
    {
      value: 'commitPush',
      label: '提交并推送',
      icon: ArrowUpFromLine,
      disabled: !canCommit.value || counts.value.behind > 0,
    },
    { value: 'commitSync', label: '提交并同步', icon: RefreshCw, disabled: !canCommit.value },
    { value: 'pull', label: '仅拉取并合并', icon: ArrowDownToLine, disabled: !!staged.value.length },
    { value: 'sync', label: '同步更改', icon: RefreshCw, disabled: !!staged.value.length },
  ] as const
})
const commits = computed(() => choice.value.startsWith('commit') || choice.value === 'finish')
const pushing = computed(() => ['commitPush', 'commitSync', 'sync'].includes(choice.value))
const description = computed(() => {
  switch (choice.value) {
    case 'commit':
      return '仅提交到本地仓库。'
    case 'commitUpdate':
      return '检查上游，提交已暂存的内容，再自动合并远程更新。此次操作不会推送。'
    case 'commitPush':
      return '检查上游，若远程有新提交则停止。否则提交并推送当前分支。'
    case 'commitSync':
      return '检查上游，提交已暂存的内容，自动合并远程更新后推送。遇到冲突会暂停。'
    case 'pull':
      return '拉取并自动合并上游更新，遇到冲突会暂停。此次操作不会推送。'
    case 'sync':
      return '拉取并自动合并上游更新，然后推送当前分支。遇到冲突会暂停。'
    case 'abort':
      return '将丢弃本次合并的解决结果和合并期间的相关编辑，回到合并前的本地提交。'
    case 'finish':
      return '用当前暂存区完成本地合并提交。之后可点击「同步更改」推送。'
  }
})
function openMenu(e: MouseEvent) {
  const panel = menu.value
  if (!panel) return
  if (panel.matches(':popover-open')) return panel.hidePopover()
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  panel.showPopover()
  panel.style.left = Math.max(8, box.right - panel.offsetWidth) + 'px'
  panel.style.top = Math.max(8, Math.min(box.bottom + 5, innerHeight - panel.offsetHeight - 8)) + 'px'
}
function ask(action: GitAction) {
  menu.value?.hidePopover()
  if (props.busy) return
  choice.value = action
  dialog.value?.showModal()
}
function activate() {
  if (!canRun.value) return toast(tips.value)
  if (conflicts.value.length) emit('conflicts')
  else ask(primary.value)
}
function run() {
  dialog.value?.close()
  emit('run', choice.value)
}
defineExpose({ activate, checkRemote })
</script>

<template>
  <div class="commit-row row">
    <button
      class="primary commit"
      :aria-busy="busy"
      :title="[tips, detail].filter(Boolean).join('\n')"
      @click="activate"
    >
      <LoaderCircle v-if="running" :size="15" class="spin" />
      <AlertTriangle v-else-if="conflicts.length" :size="15" />
      <GitMerge v-else-if="merging" :size="15" />
      <RefreshCw v-else-if="checking || primary === 'sync'" :class="{ spin: checking }" :size="14" />
      <Check v-else :size="16" />
      <span class="truncate">{{ caption }}</span>
      <span v-if="tracking && arrows && !running" class="arrows">{{ arrows }}</span>
    </button>
    <button
      v-if="tracking || merging"
      class="primary more-actions"
      title="更多 Git 操作"
      :disabled="busy"
      @click="openMenu"
    >
      <ChevronDown :size="16" />
    </button>
  </div>
  <button
    v-if="remoteError"
    class="plain remote-error"
    :title="remoteError"
    :disabled="busy || checking"
    @click="checkRemote(true)"
  >
    <CloudOff :size="14" />{{ checking ? '正在重试…' : '远程检查失败 · 重试' }}
  </button>
  <div ref="menu" popover="auto" class="git-options menu-list">
    <div class="truncate" :title="detail">{{ merging ? '正在合并' : repo.upstream }}</div>
    <button v-for="opt in options" :key="opt.value" :disabled="busy || opt.disabled" @click="ask(opt.value)">
      <component :is="opt.icon" :size="15" />{{ opt.label }}
    </button>
  </div>
  <dialog ref="dialog" @click.self="dialog?.close()">
    <div class="modal">
      <div class="row modal-title">
        <GitCommitHorizontal :size="20" />
        <h3>{{ labels[choice] }} · {{ repo.branch }}</h3>
      </div>
      <p class="truncate" :title="repo.root">{{ repo.root }}</p>
      <p v-if="tracking && choice !== 'commit'" class="upstream">{{ detail }}</p>
      <p>{{ description }}</p>
      <p v-if="pushing" class="push-warning">将把本分支所有未推送的提交发送到 {{ repo.upstream }}。</p>
      <template v-if="commits">
        <pre class="scroll">{{ draft.trim() || '使用 Git 默认合并说明' }}</pre>
        <p v-if="staged.length">已暂存 {{ staged.length }} 个文件</p>
        <ul v-if="staged.length" class="scroll">
          <li v-for="f in staged" :key="f.path">{{ f.from ? f.from + ' → ' : '' }}{{ f.path }}</li>
        </ul>
      </template>
      <div class="row dialog-actions">
        <button class="secondary ml" autofocus @click="dialog?.close()">取消</button>
        <button class="primary" :disabled="busy" @click="run">确认{{ labels[choice] }}</button>
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.commit-row {
  align-items: stretch;
  gap: 1px;
}
.commit-row button {
  padding: 7px;
  min-height: 34px;
}
.commit {
  flex: 1;
  min-width: 0;
  gap: 6px;
}
.commit:not(:last-child) {
  border-radius: 7px 0 0 7px;
}
.more-actions {
  border-radius: 0 7px 7px 0;
  flex: none;
  width: 32px;
}
.arrows {
  font-variant-numeric: tabular-nums;
}
.remote-error {
  margin-top: 7px;
  gap: 5px;
  color: var(--amber);
  font-size: 12px;
}
.git-options {
  inset: auto;
  position: fixed;
  margin: 0;
  padding: 5px;
  width: 197px;
  background: var(--surface);
  color: var(--normal);
  border: 1px solid var(--edge);
  border-radius: 11px;
  box-shadow: 0 10px 26px #0003;
  font-size: 13px;
}
.git-options div {
  padding: 7px 10px 8px;
  font-size: 12px;
  color: var(--muted);
}
.git-options button {
  padding: 8px 10px;
  width: 100%;
  justify-content: flex-start;
  gap: 9px;
}
.git-options button:nth-child(5) {
  border-top: 1px solid var(--border);
}
.modal {
  font-size: 13px;
  color: var(--normal);
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.modal h3 {
  white-space: normal;
}
.modal p {
  margin: 8px 0;
}
.modal .truncate {
  color: var(--muted);
}
.upstream {
  color: var(--blue);
}
.push-warning {
  color: var(--amber);
}
.modal pre {
  margin: 14px 0;
  padding: 10px;
  background: var(--raised);
  border-radius: 8px;
  white-space: pre-wrap;
  max-height: 20vh;
}
.modal ul {
  padding-left: 18px;
  max-height: 23vh;
}
.dialog-actions {
  margin-top: 16px;
}
</style>
