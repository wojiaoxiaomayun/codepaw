<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { MessageSquare, MessageSquarePlus, Sparkles, SquarePen, X } from 'lucide-vue-next'
import {
  connected,
  enqueue,
  make,
  nameOf,
  openTask,
  previewSessions,
  same,
  sessionDefaults,
  stateLabel,
  toast,
  view,
  visible,
} from './board'
import ChoiceMenu from './ChoiceMenu.vue'
import { terminalDraft, type TerminalExcerpt } from './terminalOutput'

const props = defineProps<{ cwd: string; hasSelection: boolean; read: () => TerminalExcerpt | undefined }>()
const emit = defineEmits<{ sent: [] }>()
const target = defineModel<string>('target')
const dialog = ref<HTMLDialogElement>()
const preview = ref<TerminalExcerpt>()
const destination = ref('')
const query = ref('')
const matches = computed(() => previewSessions.value.filter((s) => same(s.cwd, props.cwd)))
const options = computed(() => {
  const search = query.value.trim().toLowerCase()
  return [
    { value: '', label: '新建会话', icon: MessageSquarePlus },
    ...matches.value.map((s) => ({
      value: s.key,
      label: s.title,
      tag: stateLabel(s),
      icon: MessageSquare,
    })),
  ].filter((opt) => opt.label.toLowerCase().includes(search))
})
// A tab opened from a conversation stays bound to it even when focus moves.
// Never silently redirect a selection if that conversation disappears.
const preferred = computed(() => {
  if (target.value) return matches.value.find((s) => s.key === target.value)
  const current = view.value === 'all' ? visible.value.filter((s) => same(s.cwd, props.cwd)) : []
  if (current.length === 1) return current[0]
})
const ambiguous = computed(() => !preferred.value && (!!target.value || matches.value.length > 0))
const caption = computed(() => preferred.value?.title || (ambiguous.value ? '选择会话' : '新建会话'))
const chosen = computed(() => matches.value.find((s) => s.key === destination.value))
const missing = computed(() => !!destination.value && !chosen.value)
const queued = computed(() => {
  const s = chosen.value
  return s && (s.active || s.loading || s.starting || s.sending || s.queue.length || s.prompts.length)
})

function deliver(text: string) {
  if (!text.trim() || missing.value || !connected.value) return
  const waiting = queued.value
  const s = chosen.value ?? make(props.cwd, sessionDefaults.value, undefined, false)
  target.value = s.key
  // Reuse normal queue dispatch, including retry on failure and approval waits.
  // The user's draft and its attachments belong to a different message.
  enqueue(s, terminalDraft(text))
  dialog.value?.close()
  emit('sent')
  if (view.value !== 'all' || !visible.value.includes(s)) openTask(s)
  toast((s.queuePaused ? '已加入暂停的队列' : waiting ? '已排队分析' : '已提交分析') + ' · ' + nameOf(s.cwd))
}

async function analyze(review = false) {
  const excerpt = props.read()
  if (!excerpt?.text.trim()) return toast('暂无可分析的输出，请先运行命令或选中报错内容')
  destination.value = preferred.value?.key || ''
  if (!review && excerpt.selected && !ambiguous.value && connected.value) {
    deliver(excerpt.text)
    return
  }
  preview.value = excerpt
  query.value = ''
  await nextTick()
  dialog.value?.showModal()
}
</script>

<template>
  <div class="terminal-ai row">
    <button
      class="analyze"
      :title="hasSelection ? '发送选中的终端输出给 AI · ' + caption : '预览最近的终端输出并发送给 AI'"
      @mousedown.prevent
      @click="analyze()"
    >
      <Sparkles :size="14" />{{ hasSelection ? '发送给 AI' : 'AI 分析' }}
    </button>
    <button
      class="destination"
      title="预览输出并选择会话"
      aria-label="预览输出并选择会话"
      aria-haspopup="dialog"
      @mousedown.prevent
      @click="analyze(true)"
    >
      <span class="truncate">{{ caption }}</span><SquarePen :size="13" />
    </button>
  </div>
  <dialog
    class="terminal-analysis modal"
    ref="dialog"
    aria-label="分析终端输出"
    @close="preview = undefined"
    @keydown.stop
  >
    <template v-if="preview">
      <header class="row">
        <Sparkles :size="17" class="accent" />
        <h3>分析终端输出</h3>
        <button class="icon ml" title="关闭预览" @click="dialog?.close()"><X /></button>
      </header>
      <div class="row scope">
        <span class="truncate" :title="cwd">{{ nameOf(cwd) }}</span>
        <ChoiceMenu
          kind="thread"
          label="接收会话"
          form
          :options="options"
          :value="destination"
          :caption="destination ? chosen?.title || '请重新选择会话' : '新建会话'"
          @change="destination = $event"
          @search="query = $event"
          @dismiss="query = ''"
        />
      </div>
      <label for="terminal-log"
        >{{ preview.selected ? '选中的内容' : '最近的终端输出' }}
        <span v-if="preview.clipped"> · 仅保留末尾部分</span>
      </label>
      <textarea
        id="terminal-log"
        v-model="preview.text"
        autofocus
        spellcheck="false"
        @keydown.ctrl.enter.prevent="deliver(preview.text)"
      />
      <p>请在发送前移除密码、密钥等敏感信息。AI 将分析原因并给出解决步骤。</p>
      <div class="row">
        <span v-if="!connected" class="minus">请先连接 Codex</span>
        <span v-else-if="missing" class="minus">原会话已关闭，请重新选择</span>
        <span v-else-if="chosen?.queuePaused && chosen.queue.length" class="subtle">当前队列已暂停</span>
        <button class="secondary ml" @click="dialog?.close()">取消</button>
        <button
          class="primary"
          :disabled="!connected || missing || !preview.text.trim()"
          @click="deliver(preview.text)"
        >
          {{ queued ? '排队分析' : '发送给 AI' }}
        </button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.terminal-ai {
  margin-right: 9px;
  gap: 0;
  border: 1px solid var(--edge);
  border-radius: 7px;
  overflow: hidden;
  font-size: 12px;
}
.terminal-ai button {
  height: 24px;
  padding: 0 7px;
  gap: 5px;
  border-radius: 0;
}
.analyze {
  color: var(--accent);
}
.destination {
  max-width: 125px;
  color: var(--muted);
  border-left: 1px solid var(--edge);
}
.terminal-analysis {
  width: min(640px, 94vw);
  font-size: 13px;
}
.scope {
  margin: 16px 0;
  color: var(--muted);
}
.terminal-analysis textarea {
  display: block;
  margin-top: 6px;
  padding: 11px;
  width: 100%;
  height: min(38vh, 320px);
  background: var(--code);
  border: 1px solid var(--edge);
  border-radius: 8px;
  font:
    13px/1.55 Consolas,
    'Microsoft YaHei UI',
    monospace;
  resize: none;
  user-select: text;
}
.terminal-analysis textarea:focus {
  border-color: var(--accent);
}
.terminal-analysis p {
  margin: 10px 0 16px;
  color: var(--muted);
  line-height: 1.6;
}
@media (max-width: 940px) {
  .destination {
    max-width: 80px;
  }
  .terminal-ai {
    margin-right: 3px;
  }
}
@media (max-width: 650px) {
  .destination span {
    display: none;
  }
}
</style>
