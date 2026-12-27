<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { callWith } from 'mygo-runtime'
import { ArrowRight, LoaderCircle, RefreshCw, WandSparkles, X } from 'lucide-vue-next'
import { connected, message, predictionDefaults, resumeForPrediction, type Session } from './board'
import { reading, type Draft } from './draft'
import { validPastes } from './pastes'

const props = defineProps<{ draft: Draft; session?: Session; cwd: string }>()
const emit = defineEmits<{ apply: [parts: string[]]; open: [] }>()
const dialog = ref<HTMLDialogElement>()
const visible = ref(false)
const pending = ref(false)
const result = ref('')
const error = ref('')
const elapsed = ref(0)
let request: AbortController | undefined
let timer: ReturnType<typeof setInterval> | undefined

// A rich editor represents pasted blocks and references as atomic nodes.
// Send only numbered labels and apply edits to the text between those nodes.
const input = computed(() => {
  const { text, pastes, mentions } = props.draft
  const blocks = [
    ...validPastes(text, pastes).map((r) => ({ ...r, label: '粘贴文本' })),
    ...validPastes(text, mentions).map((r) => ({ ...r, label: text[r.from] === '@' ? '文件引用' : '链接' })),
  ].sort((a, b) => a.from - b.from)
  const labels: string[] = []
  let pos = 0,
    draft = '',
    plain = ''
  for (const { from, to, label } of blocks) {
    const token = '⟦' + label + (labels.length + 1) + '⟧'
    if (from < pos || text.includes(token)) return
    labels.push(token)
    plain += text.slice(pos, from)
    draft += text.slice(pos, from) + token
    pos = to
  }
  if (!(plain + text.slice(pos)).trim()) return
  return { draft: draft + text.slice(pos), labels }
})
function parts(text: string) {
  const labels = input.value?.labels
  if (!labels?.length) return [text]
  const pieces = text.split(/(⟦(?:粘贴文本|文件引用|链接)\d+⟧)/)
  if (pieces.length !== labels.length * 2 + 1 || labels.some((label, i) => pieces[i * 2 + 1] !== label))
    return
  const plain = pieces.filter((_, i) => i % 2 === 0)
  if (plain.join('').trim()) return plain
}
const disabledReason = computed(() => {
  const s = props.session
  if (!connected.value) return '请先连接 Codex'
  if (!input.value) return '请先输入要优化的文字'
  if (reading(props.draft)) return '请等待附件加载完成'
  if (s?.active || s?.starting || s?.loading || s?.sending || s?.prompts.length) return '请等待当前操作完成'
  if (s?.threadId && !s.completedTurnId) return '请先完成一轮对话'
  return ''
})
function stop() {
  clearInterval(timer)
  request = undefined
  pending.value = false
}
function close() {
  request?.abort()
  stop()
  error.value = ''
  visible.value = false
  dialog.value?.close()
}
watch(
  [
    () => props.draft,
    input,
    () => props.cwd,
    () => props.session?.threadId,
    () => props.session?.completedTurnId,
    () => props.session?.active,
    () => props.session?.visibility,
  ],
  () => {
    if (visible.value) close()
    result.value = ''
  },
  { flush: 'sync' },
)
onBeforeUnmount(close)

function open() {
  if (disabledReason.value || pending.value) return
  emit('open')
  visible.value = true
  dialog.value?.showModal()
  if (!result.value) void optimize()
}
async function optimize() {
  const s = props.session
  const source = input.value
  if (!source || disabledReason.value || pending.value) return
  const job = (request = new AbortController())
  const { model, effort } = predictionDefaults.value
  const threadId = s?.threadId || ''
  const turnId = s?.completedTurnId || ''
  error.value = ''
  pending.value = true
  elapsed.value = 0
  const start = performance.now()
  timer = setInterval(() => {
    elapsed.value = Math.floor((performance.now() - start) / 1000)
  }, 1000)
  try {
    if (s && threadId) await resumeForPrediction(s, job.signal)
    if (job.signal.aborted) return
    const text = await callWith<string>(
      'Board.OptimizePrompt',
      [threadId, turnId, source.draft, model, effort],
      { signal: job.signal },
    )
    if (job.signal.aborted) return
    if (!text?.trim() || !parts(text)) throw Error('优化结果未保留原有内容，请重新优化')
    result.value = text
  } catch (err) {
    if (!job.signal.aborted) error.value = message(err)
  } finally {
    if (request === job) stop()
  }
}
const unchanged = computed(() => result.value === input.value?.draft)
defineExpose({ open, disabledReason })
function apply() {
  if (disabledReason.value || pending.value || !result.value || unchanged.value) return
  const replacement = parts(result.value)
  if (!replacement) return
  close()
  emit('apply', replacement)
}
</script>

<template>
  <button
    type="button"
    class="plain optimize-prompt"
    aria-label="优化提示词"
    :disabled="!!disabledReason"
    :title="disabledReason || '优化提示词，确认后替换草稿'"
    aria-haspopup="dialog"
    @click="open"
  >
    <WandSparkles :size="15" />优化
  </button>
  <dialog ref="dialog" class="modal optimize-dialog" aria-label="优化提示词" @cancel.prevent="close">
    <header class="row">
      <WandSparkles :size="18" class="accent" /><strong>优化提示词</strong>
      <button type="button" class="icon ml" aria-label="关闭优化预览" @click="close"><X /></button>
    </header>
    <section v-if="visible" class="scroll">
      <div class="label">原文</div>
      <div class="copy original scroll">{{ input?.draft }}</div>
      <div class="label row">
        <ArrowRight :size="14" />优化后
        <span class="ml">{{ session?.completedTurnId ? '结合当前对话' : '仅使用草稿' }}</span>
      </div>
      <div v-if="pending" class="waiting row" role="status">
        <LoaderCircle :size="18" class="spin accent" />正在优化…
        <span v-if="elapsed" aria-hidden="true">{{ elapsed }} 秒</span>
      </div>
      <div v-else-if="result" class="copy optimized">{{ result }}</div>
      <p v-if="error" class="issue" role="alert">{{ error }}</p>
      <p v-else-if="unchanged && !pending" role="status">原文已经很清晰，无需替换。</p>
    </section>
    <footer class="dialog-actions">
      <button v-if="!pending" type="button" class="plain" :disabled="!!disabledReason" @click="optimize">
        <RefreshCw :size="14" />重新优化
      </button>
      <button type="button" class="secondary ml" @click="close">取消</button>
      <button
        type="button"
        class="primary"
        :disabled="!result || pending || unchanged || !!disabledReason"
        @click="apply"
      >
        确认替换
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
.optimize-dialog[open] {
  width: min(580px, calc(100vw - 24px));
  max-height: calc(100dvh - 32px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  white-space: normal;
  text-align: left;
}
header {
  font-size: 16px;
}
section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: max-content;
  row-gap: 10px;
  min-height: 0;
  overflow-wrap: anywhere;
}
.label,
p {
  font-size: 12px;
  color: var(--muted);
}
p {
  margin: 0;
  line-height: 1.6;
}
.copy {
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  user-select: text;
  cursor: text;
  padding: 12px 14px;
  border-radius: var(--radius-menu);
}
.original {
  max-height: 18vh;
  background: var(--raised);
  color: var(--normal);
  margin-bottom: 6px;
}
.optimized {
  border: 1px solid color-mix(in srgb, var(--accent) 34%, transparent);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.waiting {
  min-height: 90px;
  justify-content: center;
  color: var(--normal);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.issue {
  color: var(--amber);
}
.optimize-dialog footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 14px;
}
@media (max-width: 400px) {
  .optimize-dialog {
    padding: 14px;
  }
  footer button {
    padding-inline: 8px;
  }
}
</style>
