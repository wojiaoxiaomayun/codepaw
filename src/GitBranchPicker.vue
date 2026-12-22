<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { call, callWith } from 'mygo-runtime'
import { Cloud, GitBranch, LoaderCircle } from 'lucide-vue-next'
import { message, normalize, sessions } from './board'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { branchRevision } from './git'

type Branch = { ref: string; name: string; remote?: string }
type Checkout = {
  root: string
  current: string
  version: string
  dirty: boolean
  blocked: boolean
  branches: Branch[]
}
const props = defineProps<{ cwd: string }>()
const checkout = shallowRef<Checkout>()
const selection = shallowRef<Branch>()
const dialog = ref<HTMLDialogElement>()
const working = ref(false)
const error = ref('')
let job: AbortController | undefined

const options = computed<Choice[]>(() => {
  const s = checkout.value
  if (!s) return []
  const items: Choice[] = [{ value: 'current', label: s.current, icon: GitBranch, tag: '当前' }]
  if (!s.blocked)
    for (const b of s.branches) {
      items.push({
        value: b.ref,
        label: b.remote ? b.remote + '/' + b.name : b.name,
        icon: b.remote ? Cloud : GitBranch,
        tag: b.remote ? '远程' : '',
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
  if (s?.blocked) return '请先完成当前 Git 操作或解决冲突'
  if (!s?.branches.length) return '没有其他可切换的分支'
  return s.dirty ? '工作区有未提交的更改，切换前会请你确认' : ''
})
async function load() {
  if (!props.cwd || selection.value) return
  job?.abort()
  const pending = (job = new AbortController())
  try {
    const next = await callWith<Checkout>('Board.GitBranches', [props.cwd], { signal: pending.signal })
    if (!pending.signal.aborted) checkout.value = next?.root ? next : undefined
  } catch {
    // Git is optional. An inaccessible project must not block composing.
    if (!pending.signal.aborted) checkout.value = undefined
  }
}
watch(
  () => props.cwd,
  () => {
    job?.abort()
    checkout.value = selection.value = undefined
    void load()
  },
  { immediate: true },
)
watch(branchRevision, load)
onMounted(() => window.addEventListener('focus', load))
onUnmounted(() => {
  job?.abort()
  window.removeEventListener('focus', load)
})
function close() {
  dialog.value?.close()
  selection.value = undefined
  error.value = ''
}
async function pick(ref: string) {
  const s = checkout.value
  const target = s?.branches.find((b) => b.ref === ref)
  if (!s || !target || s.blocked || working.value) return
  job?.abort()
  selection.value = target
  await nextTick()
  dialog.value?.showModal()
  if (!s.dirty && !target.remote && !running.value && !s.current.startsWith('HEAD · ')) void switchBranch()
}
async function switchBranch() {
  const s = checkout.value
  const target = selection.value
  if (!s || !target || working.value) return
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
    v-if="checkout"
    :key="cwd"
    kind="branch"
    label="切换 Git 分支"
    value="current"
    :options="options"
    :disabled="working"
    :status="status"
    @change="pick"
  />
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
        <p v-if="checkout.dirty">将保留本地修改。如果切换会覆盖文件，Git 会停止操作。</p>
        <p v-else>切换将立即更新项目工作区，使用该目录的会话都会受到影响。</p>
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
