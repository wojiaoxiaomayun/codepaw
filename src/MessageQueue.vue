<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ChevronRight,
  CornerUpLeft,
  GripVertical,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  X,
} from 'lucide-vue-next'
import { connected, removeQueued, steer, steerBlock, type QueuedMessage, type Session } from './board'
import { hasDraft, quoteLabel, type Draft } from './draft'
import { shortLabel } from './textPreview'
import { pastePreview } from './pastes'
import { useListOrder } from './listOrder'
import RolePicker from './RolePicker.vue'
import { liveRole, setRole } from './roleTurns'

const props = defineProps<{ s: Session }>()
const emit = defineEmits<{ edit: [] }>()
const open = ref(true)
const pending = computed(() => props.s.queue.filter((q) => q.id !== props.s.sending))
const { dragging, marker, drag, hover, drop, end, step } = useListOrder(
  'application/x-codepaw-queued-message',
  () => pending.value,
  (from, to) => {
    const items = pending.value.slice()
    if (!items[from] || !items[to] || from === to) return
    items.splice(to, 0, items.splice(from, 1)[0])
    // Leave any turn/start or turn/steer already in flight in its original slot.
    const { s } = props
    let index = 0
    s.queue = s.queue.map((q) => (q.id === s.sending ? q : items[index++]))
  },
)
// If a turn finishes during a drag, wait for the drop or cancellation.
// Unmounting the pane also releases the hold without changing manual pause.
watch(
  dragging,
  (id, _, onCleanup) => {
    if (!id) return
    const { s } = props
    s.queueSorting = true
    onCleanup(() => {
      s.queueSorting = false
    })
  },
  { flush: 'sync' },
)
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
  if(item.draft.role !== undefined) {
    const role=liveRole(item.draft.role)
    if (!item.draft.role || role) setRole(s,role)
    else s.role=item.draft.role
    delete item.draft.role
  }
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
    <div v-if="open" class="queue-items item-list scroll">
      <div
        v-for="(item, i) in s.queue"
        :key="item.id"
        class="queued row"
        :class="{ moving: dragging === item.id }"
        :draggable="pending.length > 1 && item.id !== s.sending"
        :data-drop="
          marker && pending[marker.index] === item ? (marker.after ? 'after' : 'before') : undefined
        "
        @dragstart.stop="drag($event, item.id)"
        @dragover="hover($event, pending.indexOf(item))"
        @drop="drop"
        @dragend="end"
      >
        <LoaderCircle v-if="s.sending === item.id" :size="13" class="spin" />
        <template v-else>
          <span
            v-if="pending.length > 1"
            class="grip"
            tabindex="0"
            title="拖动排序 · Alt + ↑ / ↓"
            :aria-label="'调整第 ' + (i + 1) + ' 条消息的发送顺序'"
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            @keydown.alt.up.prevent.stop="step($event, pending.indexOf(item), -1)"
            @keydown.alt.down.prevent.stop="step($event, pending.indexOf(item), 1)"
            ><GripVertical :size="14"
          /></span>
          <span class="number">{{ i + 1 }}</span>
        </template>
        <span class="truncate" :title="summary(item.draft)">{{ summary(item.draft) }}</span>
        <RolePicker v-if="s.sending!==item.id && (s.role || item.draft.role || s.queuePaused)" :session="s" :draft="item.draft" queued/>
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
  gap: var(--item-gap);
}
.plain {
  padding: 3px;
  font-size: inherit;
}
.open {
  transform: rotate(90deg);
}
.queue-items {
  margin-top: var(--item-gap);
  max-height: min(92px, 12vh);
  overscroll-behavior: contain;
}
.queued {
  position: relative;
  gap: var(--item-gap);
  min-height: 28px;
  padding-left: 3px;
}
.queued[draggable='true'] {
  cursor: grab;
  user-select: none;
}
.grip {
  display: flex;
  align-items: center;
  height: 24px;
  color: var(--dim);
}
.queued:hover .grip,
.grip:focus-visible {
  color: var(--accent);
}
.queued.moving {
  opacity: 0.45;
}
.queued[data-drop='before'] {
  box-shadow: inset 0 2px var(--accent);
}
.queued[data-drop='after'] {
  box-shadow: inset 0 -2px var(--accent);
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
    max-height: 78px;
  }
  .queued:has(.queued-role) {
    flex-wrap:wrap;
    padding-block:4px;
  }
  .queued:has(.queued-role) > .truncate {
    flex-basis:calc(100% - 58px);
  }
  .queued :deep(.queued-role) {
    max-width:calc(100% - 100px);
  }
}
</style>
