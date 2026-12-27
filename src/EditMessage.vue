<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Pencil, LoaderCircle, X } from 'lucide-vue-next'
import { connected, enqueue, message, send, type Item, type Session } from './board'
import { hasDraft, reading, type Draft } from './draft'
import { messageDraft } from './messageActions'
import DraftInput from './DraftInput.vue'

const props = defineProps<{ s: Session; item: Item }>()
const emit = defineEmits<{ close: []; sent: [] }>()
const dialog = ref<HTMLDialogElement>()
const editor = ref<InstanceType<typeof DraftInput>>()
const draft = ref<Draft>()
const warning = ref('')
const busy = ref(false)
const queue = computed(() => props.s.active || props.s.queue.length > 0)
const disabled = computed(
  () =>
    busy.value ||
    !draft.value ||
    !hasDraft(draft.value) ||
    reading(draft.value) ||
    !connected.value ||
    props.s.loading ||
    (!queue.value && (props.s.starting || props.s.prompts.length > 0)),
)
onMounted(async () => {
  dialog.value?.showModal()
  const result = await messageDraft(props.item, props.s.cwd)
  draft.value = result.draft
  warning.value = result.warning
  await nextTick()
  editor.value?.focus()
})
async function submit() {
  if (disabled.value || !draft.value) return
  busy.value = true
  try {
    if (queue.value) enqueue(props.s, draft.value)
    else if (!(await send(props.s, draft.value))) {
      warning.value = props.s.problem || '未能发送，请稍后重试'
      return
    }
    dialog.value?.close()
    emit('sent')
  } catch (e) {
    warning.value = message(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <dialog
    class="edit-message modal"
    ref="dialog"
    aria-label="编辑并重发"
    @cancel.prevent="!busy && dialog?.close()"
    @close="emit('close')"
    @keydown.stop
    @drop.stop.prevent
    @dragover.stop.prevent
  >
    <header class="row">
      <Pencil :size="16" />
      <h3>编辑并重发</h3>
      <button class="icon ml" title="关闭编辑" :disabled="busy" @click="dialog?.close()"><X /></button>
    </header>
    <p>将在当前会话中追加一条消息，原消息和输入框草稿都会保留。</p>
    <DraftInput
      v-if="draft"
      ref="editor"
      :draft="draft"
      :cwd="s.cwd"
      :session="s"
      editing
      label="编辑消息"
      hint="输入要重新发送的内容"
      :inert="busy"
      @submit="submit"
      @steer="submit"
    />
    <LoaderCircle v-else class="spin" :size="18" />
    <p v-if="warning" class="warning">{{ warning }}</p>
    <footer class="row">
      <span v-if="queue && s.queuePaused">会话队列已暂停</span>
      <button class="secondary ml" :disabled="busy" @click="dialog?.close()">取消</button>
      <button class="primary" :disabled="disabled" @click="submit">
        <LoaderCircle v-if="busy" class="spin" :size="14" />{{ queue ? '排队发送' : '重新发送' }}
      </button>
    </footer>
  </dialog>
</template>
<style scoped>
.edit-message {
  width: min(560px, 92vw);
  text-align: left;
}
.edit-message .row {
  gap: 9px;
}
.edit-message p,
footer {
  font-size: 13px;
  color: var(--muted);
  margin: 10px 0 15px;
  line-height: 1.6;
}
.edit-message .warning {
  color: var(--amber);
}
.edit-message footer {
  margin: 16px 0 0;
}
.edit-message :deep(.composer) {
  --draft-size: var(--type-item);
  margin: 0;
  padding: 12px;
}
.edit-message :deep(textarea) {
  min-height: 105px;
  max-height: 40vh;
}
</style>
