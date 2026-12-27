<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { callWith } from 'mygo-runtime'
import { CornerDownLeft, LoaderCircle, Sparkles } from 'lucide-vue-next'
import { connected, predictionDefaults, resumeForPrediction, type Session } from './board'
import { savedSettings } from './defaults'
import ChoiceMenu from './ChoiceMenu.vue'

const props = defineProps<{ session?: Session }>()
const emit = defineEmits<{ open: []; insert: [text: string] }>()
const menu = ref<InstanceType<typeof ChoiceMenu>>()
const busy = ref(false)
const error = ref('')
const elapsed = ref(0)
// Keep just the latest successful result on the session, even if the pane
// unmounts. An empty list also counts as a completed prediction.
const messages = computed(() => {
  const s = props.session
  const cached = s?.manualPredictions
  if (cached && cached.threadId === s?.threadId && cached.turnId === s.completedTurnId) return cached.messages
})
const choices = computed(() =>
  (messages.value ?? []).map((text) => ({ value: text, label: text, icon: CornerDownLeft })),
)
const status = computed(() => {
  if (busy.value) return ''
  if (error.value) return error.value
  return messages.value?.length === 0 ? '这轮对话暂无合适的建议' : ''
})
const ready = computed(() => {
  const s = props.session
  return !!(
    connected.value &&
    s?.threadId &&
    s.completedTurnId &&
    s.visibility === 'open' &&
    !s.active &&
    !s.loading &&
    (!s.starting || busy.value) &&
    !s.sending &&
    !s.prompts.length
  )
})
let request: AbortController | undefined
let timer: ReturnType<typeof setInterval> | undefined
function stopLoading() {
  clearInterval(timer)
  request = undefined
  busy.value = false
}
function dismiss() {
  request?.abort()
  stopLoading()
  error.value = ''
}
function open() {
  emit('open')
  if (!messages.value) void predict()
}
async function predict() {
  const s = props.session
  if (!s?.completedTurnId || !ready.value || busy.value) return
  const { threadId, completedTurnId } = s
  const { model, effort } = predictionDefaults.value
  const count = savedSettings.predictionCount
  const job = (request = new AbortController())
  busy.value = true
  error.value = ''
  elapsed.value = 0
  const start = performance.now()
  timer = setInterval(() => {
    elapsed.value = Math.floor((performance.now() - start) / 1000)
  }, 1000)
  const current = () =>
    !job.signal.aborted && ready.value && props.session === s &&
    s.threadId === threadId && s.completedTurnId === completedTurnId
  try {
    await resumeForPrediction(s, job.signal)
    if (!current()) return
    const result = await callWith<string[]>(
      'Board.PredictMessages',
      [threadId, completedTurnId, model, effort, count],
      { signal: job.signal },
    )
    if (!current()) return
    s.manualPredictions = { threadId, turnId: completedTurnId, messages: result }
  } catch {
    if (current()) error.value = messages.value?.length ? '刷新失败，已保留上次预测' : '预测失败，请点击刷新重试'
  } finally {
    if (request === job) stopLoading()
  }
}
onBeforeUnmount(dismiss)
defineExpose({ ready, open: () => menu.value?.open() })
</script>

<template>
  <ChoiceMenu
    ref="menu"
    kind="suggestions"
    trigger-class="plain predict-message"
    label="预测下一条消息"
    :caption="ready ? '选择一条插入输入框' : '请先完成一轮对话'"
    value=""
    :options="choices"
    :disabled="!ready"
    :busy="busy"
    :status="status"
    @open="open"
    @refresh="predict"
    @dismiss="dismiss"
    @change="ready && emit('insert', $event)"
  >
    <template #loading>
      <span class="prediction-loading">
        <LoaderCircle :size="16" class="spin" aria-hidden="true" />
        {{ messages ? '正在刷新…' : '正在预测…' }}
        <span v-if="elapsed" aria-hidden="true">{{ elapsed }} 秒</span>
      </span>
    </template>
    <LoaderCircle v-if="busy" :size="15" class="spin" />
    <Sparkles v-else :size="15" />
    预测
  </ChoiceMenu>
</template>

<style scoped>
.prediction-loading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--normal);
  font-variant-numeric: tabular-nums;
}
.prediction-loading svg {
  color: var(--accent);
}
.prediction-loading span {
  color: var(--muted);
}
</style>
