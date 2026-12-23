<script setup lang="ts">
import { ref } from 'vue'
import { ChevronRight, CornerUpLeft, LoaderCircle, Pause, Pencil, Play, X } from 'lucide-vue-next'
import { connected, removeQueued, steer, steerBlock, type QueuedMessage, type Session } from './board'
import { hasDraft, quoteLabel, type Draft } from './draft'
import { shortLabel } from './textPreview'
import { pastePreview } from './pastes'

const props = defineProps<{ s: Session }>()
const emit = defineEmits<{ edit: [] }>()
const open = ref(true)
function summary(draft: Draft) {
  return [
    shortLabel(pastePreview(draft.text, draft.pastes).trim()),
    ...(draft.quotes || []).map((quote) => '“' + shortLabel(quoteLabel(quote)) + '”'),
    ...draft.files.map((f) => f.name),
  ]
    .filter(Boolean)
    .join(' · ')
}
function edit(item: QueuedMessage) {
  const { s } = props
  if (hasDraft(s.draft) || s.sending === item.id) return
  removeQueued(s, item)
  s.draft = item.draft
  emit('edit')
}
</script>

<template>
  <div class="message-queue">
    <div class="queue-head row">
      <button class="plain" :aria-expanded="open" @click="open = !open">
        <ChevronRight :size="13" :class="{ open }" />
        {{ s.queuePaused ? '队列已暂停' : '排队中' }} · {{ s.queue.length }}
      </button>
      <button
        v-if="s.queuePaused"
        class="plain accent ml"
        :disabled="!connected || !!s.sending || !!s.prompts.length"
        @click="s.queuePaused = false"
      >
        <Play :size="12" />继续发送
      </button>
      <button v-else class="plain ml" title="暂停后续发送" @click="s.queuePaused = true">
        <Pause :size="12" />暂停
      </button>
    </div>
    <div v-if="open" class="queue-items scroll">
      <div v-for="(item, i) in s.queue" :key="item.id" class="queued row">
        <LoaderCircle v-if="s.sending === item.id" :size="13" class="spin" />
        <span v-else class="number">{{ i + 1 }}</span>
        <span class="truncate" :title="summary(item.draft)">{{ summary(item.draft) }}</span>
        <button
          v-if="s.active"
          class="icon"
          :disabled="!!steerBlock(s, item.draft)"
          :title="steerBlock(s, item.draft) || '改为立即引导'"
          @click="steer(s, item)"
        >
          <CornerUpLeft />
        </button>
        <button
          class="icon"
          :disabled="hasDraft(s.draft) || s.sending === item.id"
          :title="hasDraft(s.draft) ? '输入框已有草稿' : '移回输入框编辑'"
          @click="edit(item)"
        >
          <Pencil />
        </button>
        <button
          class="icon"
          :disabled="s.sending === item.id"
          title="移出队列"
          @click="removeQueued(s, item)"
        >
          <X />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.message-queue {
  font-size: 12px;
  color: var(--muted);
  padding-bottom: 5px;
  border-bottom: 1px solid var(--edge);
  margin-bottom: 8px;
}
.queue-head {
  gap: 2px;
}
.plain {
  padding: 3px;
  font-size: inherit;
}
.open {
  transform: rotate(90deg);
}
.queue-items {
  max-height: min(84px, 12vh);
  overscroll-behavior: contain;
}
.queued {
  gap: 3px;
  min-height: 28px;
  padding-left: 3px;
}
.queued .truncate {
  flex: 1;
  margin-left: 5px;
  color: var(--normal);
}
.number {
  text-align: center;
  min-width: 13px;
  font-variant-numeric: tabular-nums;
}
.icon {
  height: 24px;
  width: 24px;
}
.icon svg {
  width: 14px;
  height: 14px;
}
@container (max-width: 450px) {
  .queue-items {
    max-height: 56px;
  }
}
</style>
