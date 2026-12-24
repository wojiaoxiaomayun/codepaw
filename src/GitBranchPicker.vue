<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { call, callWith } from 'mygo-runtime'
import { ChevronDown, Cloud, GitBranch, LoaderCircle } from 'lucide-vue-next'
import { message, normalize, sessions } from './board'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { branchRevision } from './git'
import { checkGitBadge } from './gitPending'

type Branch = { ref: string; name: string; remote?: string }
type Checkout = {
  root: string
  current: string
  version: string
  dirty: boolean
  blocked: boolean
  branches: Branch[]
}
// Pane headers already share a lightweight status poll. Enumerate refs only
// when their menu opens, even when many panes share this project.
const props = defineProps<{ cwd: string; headerBranch?: string }>()
const checkout = shallowRef<Checkout>()
const current = computed(() => props.headerBranch || checkout.value?.current)
const reading = ref(false)
const selection = shallowRef<Branch>()
const dialog = ref<HTMLDialogElement>()
const working = ref(false)
const error = ref('')
let job: AbortController | undefined

const options = computed<Choice[]>(() => {
  const s = checkout.value
  const name = (!reading.value && s?.current) || current.value
  if (!name) return []
  const items: Choice[] = [{ value: 'current', label: name, icon: GitBranch, tag: '当前' }]
  if (s && !reading.value && !s.blocked)
    for (const b of s.branches) {
      items.push({
        value: b.ref,
        label: b.remote ? b.remote + '/' + b.name : b.name,
        icon: b.remote ? Cloud : GitBranch,
        tag: b.remote ? '远程' : '',
        disabled: s.dirty,
      })
    }
  return items
})
const running = computed(() => {
  if (!checkout.value) return false
  const root = normalize(checkout.value.root) + '\\'
  return sessions.value.some((s) => s.active && (normalize(s.cwd) + '\\').startsWith(root))
})
const status = computed(() => {
  const s = checkout.value
  if (reading.value) return '正在检查工作区…'
  if (!s) return '无法读取分支，请重新打开菜单'
  if (s.blocked) return '请先完成当前 Git 操作或解决冲突'
  if (s.dirty) return '请先提交全部更改，再切换分支'
  return s.branches.length ? '' : '没有其他可切换的分支'
})
async function load() {
  if (!props.cwd || selection.value) return
  job?.abort()
  const pending = (job = new AbortController())
  reading.value = true
  try {
    const next = await callWith<Checkout>('Board.GitBranches', [props.cwd], { signal: pending.signal })
    if (pending.signal.aborted) return
    checkout.value = next?.root ? next : undefined
    if (checkout.value) checkGitBadge(props.cwd, next.current, next.dirty)
  } catch {
    // Git is optional. An inaccessible project must not block composing.
    if (!pending.signal.aborted) checkout.value = undefined
  } finally {
    if (!pending.signal.aborted) reading.value = false
  }
}
function preload() {
  if (!props.headerBranch) void load()
}
watch(
  () => props.cwd,
  () => {
    job?.abort()
    reading.value = false
    checkout.value = selection.value = undefined
    preload()
  },
  { immediate: true },
)
watch(branchRevision, preload)
onMounted(() => window.addEventListener('focus', preload))
onUnmounted(() => {
  job?.abort()
  window.removeEventListener('focus', preload)
})
function close() {
  dialog.value?.close()
  selection.value = undefined
  error.value = ''
}
async function pick(ref: string) {
  const s = checkout.value
  const target = s?.branches.find((b) => b.ref === ref)
  if (!s || !target || s.blocked || s.dirty || reading.value || working.value) return
  job?.abort()
  selection.value = target
  await nextTick()
  dialog.value?.showModal()
  if (!target.remote && !running.value && !s.current.startsWith('HEAD · ')) void switchBranch()
}
async function switchBranch() {
  const s = checkout.value
  const target = selection.value
  if (!s || !target || s.blocked || s.dirty || working.value) return
  working.value = true
  try {
    await call('Board.GitSwitch', props.cwd, s.version, target.ref)
    close()
    branchRevision.value++
  } catch (e) {
    error.value = message(e)
  } finally {
    working.value = false
  }
}
function dismiss() {
  if (working.value) return
  const failed = !!error.value
  close()
  if (failed) void load()
}
</script>

<template>
  <ChoiceMenu
    v-if="current"
    :key="cwd"
    kind="branch"
    :trigger-class="headerBranch ? 'git-branch-control' : undefined"
    :caption="current"
    label="切换 Git 分支"
    value="current"
    :options="options"
    :disabled="working"
    :status="status"
    @open="load"
    @change="pick"
  >
    <template v-if="headerBranch" #default>
      <GitBranch :size="13" /><bdi class="git-branch truncate">{{ current }}</bdi>
      <ChevronDown :size="12" />
    </template>
  </ChoiceMenu>
  <dialog
    v-if="selection && checkout"
    ref="dialog"
    class="switch-dialog"
    @keydown.esc.stop
    @cancel.prevent="dismiss"
    @click.self="dismiss"
  >
    <div class="modal">
      <div class="modal-title row">
        <LoaderCircle v-if="working" class="spin" :size="18" /><GitBranch v-else :size="18" />
        <h3>{{ working ? '正在切换分支…' : error ? '未能切换分支' : '切换 Git 分支' }}</h3>
      </div>
      <div class="root truncate" :title="checkout.root">{{ checkout.root }}</div>
      <p class="destination">{{ checkout.current }} → {{ selection.name }}</p>
      <pre v-if="error" class="scroll" role="alert">{{ error }}</pre>
      <template v-else-if="!working">
        <p v-if="selection.remote">
          将从 {{ selection.remote }}/{{ selection.name }} 创建同名本地分支并跟踪它。
        </p>
        <p v-if="running" class="warning">该项目有任务正在运行，切换分支也会影响这些任务。</p>
        <p>切换将立即更新项目工作区，使用该目录的会话都会受到影响。</p>
      </template>
      <div v-if="!working" class="dialog-actions row">
        <button class="secondary ml" autofocus @click="dismiss">{{ error ? '关闭' : '取消' }}</button>
        <button v-if="!error" class="primary" @click="switchBranch">确认切换</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.switch-dialog {
  font-size: 13px;
  color: var(--normal);
  line-height: 1.6;
  text-align: left;
  white-space: normal;
}
.root {
  color: var(--muted);
  font-size: 12px;
}
p,
pre {
  margin-top: 10px;
  overflow-wrap: anywhere;
}
.destination {
  font-weight: 600;
  color: var(--text);
}
pre {
  white-space: pre-wrap;
  max-height: 35vh;
  color: var(--red);
  user-select: text;
}
.warning {
  color: var(--amber);
}
.dialog-actions {
  margin-top: 18px;
}
</style>
