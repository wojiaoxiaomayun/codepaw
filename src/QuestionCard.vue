<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { Check, ChevronDown, ChevronLeft, MessageCircleQuestion, Mic, Pencil, X } from 'lucide-vue-next'
import { toast, type Question } from './board'

const props = defineProps<{ questions: Question[]; busy: boolean }>()
const emit = defineEmits<{ reply: [answers?: Record<string, string>] }>()
const headingId = useId()
const card = ref<HTMLElement>()
const body = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const folded = ref(false)
const page = ref(0)
const current = computed(() => props.questions[page.value])
const last = computed(() => page.value === props.questions.length - 1)
const choices = ref<(number | undefined)[]>([])
const drafts = ref<string[]>([])
const answer = (i: number) => {
  const selected = choices.value[i]
  return selected === undefined ? drafts.value[i] || '' : props.questions[i].options?.[selected]?.label || ''
}
const canAdvance = computed(() => !props.busy && !!answer(page.value).trim())

function pick(index: number) {
  if (props.busy || !current.value.options?.[index]) return
  choices.value[page.value] = choices.value[page.value] === index ? undefined : index
}
function go(index: number) {
  page.value = index
  nextTick(() => {
    body.value?.scrollTo(0, 0)
    card.value?.focus({ preventScroll: true })
  })
}
function advance() {
  if (!canAdvance.value) return
  if (!last.value) return go(page.value + 1)
  const missing = props.questions.findIndex((_, i) => !answer(i).trim())
  if (missing >= 0) return go(missing)
  emit('reply', Object.fromEntries(props.questions.map((q, i) => [q.id, answer(i)])))
}
function voiceHint() {
  input.value?.focus()
  toast('按 Win + H 使用 Windows 语音输入')
}

// A keystroke must never select an option in another pane or replace text being edited.
function shortcuts(event: KeyboardEvent) {
  if (
    folded.value ||
    props.busy ||
    event.defaultPrevented ||
    event.isComposing ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.shiftKey
  )
    return
  const target = event.target
  if (
    !(target instanceof HTMLElement) ||
    target.isContentEditable ||
    target.matches('input, textarea, select')
  )
    return
  if (target === document.body) {
    if (document.querySelectorAll('.question-card:not(.folded)').length !== 1) return
  } else if (!card.value?.contains(target)) return
  if (document.querySelector('dialog[open], :popover-open')) return
  if (/^[1-9]$/.test(event.key)) {
    const index = Number(event.key) - 1
    if (!current.value.options?.[index]) return
    event.preventDefault()
    if (event.repeat) return
    pick(index)
    body.value?.querySelectorAll('button')[index]?.scrollIntoView({ block: 'nearest' })
    card.value?.focus({ preventScroll: true })
  } else if (event.key === 'Enter' && target === card.value) {
    event.preventDefault()
    if (!event.repeat) advance()
  }
}
onMounted(() => window.addEventListener('keydown', shortcuts))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcuts))
</script>

<template>
  <section
    class="question-card scroll"
    :class="{ folded }"
    ref="card"
    tabindex="-1"
    :aria-labelledby="headingId"
    :aria-busy="busy"
  >
    <button v-if="folded" class="unfold" title="展开问题" @click="folded = false">
      <MessageCircleQuestion :size="15" /><span :id="headingId" class="truncate">{{ current.question }}</span>
      <ChevronDown :size="15" class="ml" />
    </button>
    <template v-else>
      <div class="question-head row">
        <MessageCircleQuestion :size="14" /><span>问题</span>
        <span v-if="questions.length > 1" class="position">{{ page + 1 }} / {{ questions.length }}</span>
        <button class="dismiss ml" title="收起问题" aria-label="收起问题" @click="folded = true">
          <X :size="14" />
        </button>
      </div>
      <div class="question-body scroll" ref="body" :key="current.id">
        <h3 :id="headingId">{{ current.question }}</h3>
        <div class="options" v-if="current.options?.length" role="group" :aria-labelledby="headingId">
          <button
            v-for="(option, i) in current.options"
            :key="i"
            class="answer-choice"
            :aria-pressed="choices[page] === i"
            :aria-label="option.label"
            :title="option.description || undefined"
            :disabled="busy"
            @click="pick(i)"
          >
            <kbd aria-hidden="true">{{ i + 1 }}</kbd>
            <span>{{ option.label }}</span>
            <Check v-if="choices[page] === i" class="ml" :size="15" :stroke-width="2.5" />
          </button>
        </div>
      </div>
      <div class="reply-row row">
        <label class="custom-reply row">
          <Pencil :size="14" />
          <input
            :key="current.id"
            ref="input"
            :value="choices[page] === undefined ? drafts[page] : ''"
            :type="current.isSecret ? 'password' : 'text'"
            :aria-label="current.question"
            :placeholder="current.options?.length ? '或自行撰写回复' : '撰写回复'"
            :disabled="busy"
            autocomplete="off"
            @input="
              (event) => {
                choices[page] = undefined
                drafts[page] = (event.target as HTMLInputElement).value
              }
            "
            @keydown.enter="!$event.isComposing && $event.keyCode !== 229 && !$event.repeat && advance()"
          />
        </label>
        <div class="reply-buttons row">
          <button
            v-if="!current.isSecret"
            class="voice"
            :disabled="busy"
            title="Windows 语音输入 · Win + H"
            aria-label="语音输入快捷键"
            @click="voiceHint"
          >
            <Mic :size="16" />
          </button>
          <button
            class="pill"
            v-if="page"
            title="上一题"
            aria-label="上一题"
            :disabled="busy"
            @click="go(page - 1)"
          >
            <ChevronLeft :size="14" />
          </button>
          <button class="pill skip" :disabled="busy" @click="emit('reply')">
            {{ questions.length > 1 ? '全部跳过' : '跳过' }}
          </button>
          <button class="pill confirm" :disabled="!canAdvance" @click="advance">
            {{ last ? '发送' : '下一题' }}
          </button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.question-card {
  --card: light-dark(#fff, #2d2d2d);
  --line: light-dark(#dedfe2, #434343);
  --soft: light-dark(#1515150b, #ffffff0d);
  --subtle: light-dark(#737373, #aaa);
  --title: light-dark(#242424, #f2f2f2);
  display: flex;
  flex-direction: column;
  min-height: 0;
  max-height: min(60%, 510px);
  margin: 6px 13px 0;
  padding: 16px 16px 14px;
  border-radius: 20px;
  background: var(--card);
  border: 1px solid var(--line);
  color: var(--title);
  font-size: 13px;
  outline: 0;
}
.question-head {
  gap: 8px;
  color: var(--subtle);
  font-size: 12px;
  line-height: 20px;
  font-weight: 500;
}
.position {
  font-variant-numeric: tabular-nums;
}
.dismiss,
.voice {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex: none;
}
.dismiss {
  margin-block: -4px;
  margin-right: -5px;
}
.question-card button:not(:disabled):hover {
  background: var(--soft);
  color: var(--title);
}
.question-body {
  margin: 16px -8px 6px;
  padding: 0 8px;
  min-height: 0;
  overscroll-behavior: contain;
}
h3 {
  font-size: 13px;
  line-height: 21px;
  font-weight: 600;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.options {
  margin: 10px -7px 0;
}
.answer-choice {
  width: 100%;
  justify-content: flex-start;
  padding: 7px;
  min-height: 36px;
  gap: 8px;
  border-radius: 9px;
  line-height: 20px;
  font-weight: 550;
  white-space: normal;
  text-align: left;
}
.answer-choice span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.answer-choice:focus-visible {
  outline-offset: -2px;
}
kbd {
  display: inline-grid;
  place-items: center;
  height: 20px;
  min-width: 20px;
  padding: 0 3px;
  background: var(--soft);
  color: var(--subtle);
  border: 1px solid light-dark(#0001, #ffffff14);
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  flex-shrink: 0;
}
.question-card .answer-choice[aria-pressed='true'],
.question-card .answer-choice[aria-pressed='true']:not(:disabled):hover {
  background: color-mix(in srgb, var(--accent) 11%, var(--card));
}
.answer-choice[aria-pressed='true'] kbd {
  color: var(--ink);
  background: var(--accent);
  border-color: transparent;
}
.answer-choice svg {
  color: var(--accent);
}
.reply-row {
  margin-top: 2px;
  min-height: 28px;
  flex-shrink: 0;
}
.custom-reply {
  min-width: 0;
  flex: 1;
  padding: 4px 4px;
  margin-left: -1px;
  gap: 10px;
  border-radius: 7px;
  color: var(--subtle);
}
.custom-reply:focus-within {
  background: var(--soft);
  color: var(--title);
}
.custom-reply input {
  min-width: 0;
  width: 100%;
  color: var(--title);
  font-weight: 500;
  font-size: 13px;
}
.custom-reply input::placeholder {
  color: light-dark(#757575, #898989);
}
.reply-buttons {
  gap: 8px;
  margin-left: auto;
}
.pill {
  font-weight: 550;
  font-size: 12px;
  line-height: 18px;
  min-height: 28px;
  padding: 4px 9px;
  border: 1px solid var(--line);
  border-radius: 99px;
  background: color-mix(in srgb, var(--title) 3%, transparent);
}
.pill:not(.confirm):hover:not(:disabled) {
  border-color: var(--subtle);
}
.pill.confirm {
  background: var(--title);
  color: var(--card);
  border-color: transparent;
}
.pill.confirm:hover:not(:disabled) {
  background: var(--title);
  color: var(--card);
  opacity: 0.88;
}
.pill.confirm:disabled {
  opacity: 0.4;
}
.question-card.folded {
  padding: 5px 7px;
  border-radius: 13px;
}
.unfold {
  color: var(--normal);
  width: 100%;
  padding: 5px 8px;
  justify-content: flex-start;
}
@container (min-width:770px) {
  .question-card {
    width: min(88%, 840px);
    margin-inline: auto;
  }
}
@container (max-width:450px) {
  .question-card {
    margin: 4px 8px 0;
    padding: 10px 11px;
    border-radius: 15px;
  }
  .question-body {
    margin-block: 8px 5px;
  }
  .options {
    margin-top: 4px;
  }
  .answer-choice {
    min-height: 32px;
    padding-block: 5px;
  }
  .reply-buttons {
    gap: 4px;
  }
}
@container (max-width:350px) {
  .reply-row {
    flex-wrap: wrap;
    gap: 4px;
  }
  .custom-reply {
    flex-basis: 100%;
  }
  .reply-buttons {
    flex-wrap: wrap;
  }
}
/* In a short tile, pinning both the header and the reply field leaves
   no room for options. Scroll the whole card in that case. */
@container (max-height:380px) {
  .question-card:not(.folded) {
    display: block;
    max-height: 64%;
    overscroll-behavior: contain;
  }
  .question-body {
    overflow: visible;
  }
}
</style>
