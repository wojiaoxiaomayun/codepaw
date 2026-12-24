<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, ref } from 'vue'
import { ListOrdered, Pause, Play, ListStart, ShieldAlert } from 'lucide-vue-next'
import { connected, nameOf, sessionDefaults } from './board'
import { isRunning, queuedTodos, type Todo } from './todos'
import { shortLabel } from './textPreview'
import { pastePreview } from './pastes'
import ChoiceMenu from './ChoiceMenu.vue'
import {
  concurrency,
  heldProjects,
  occupied,
  paused,
  pauseQueue,
  queueTasks,
  setConcurrency,
} from './todoRuns'
const props = defineProps<{ items: Todo[] }>()
const limits = Array.from({ length: 8 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))
const dialog = ref<HTMLDialogElement>()
const batch = ref<Todo[]>([])
const eligible = computed(() =>
  props.items
    .filter((t) => !!t.cwd && !t.done && !t.queue && !isRunning(t))
    .sort((a, b) => a.created - b.created),
)
const full = computed(
  () => batch.value.filter((t) => (t.options ?? sessionDefaults.value).access === 'full').length,
)
function confirm() {
  batch.value = [...eligible.value]
  dialog.value?.showModal()
}
function start() {
  queueTasks(batch.value)
  dialog.value?.close()
}
</script>
<template>
  <div class="row queue-bar">
    <strong class="row"><ListOrdered :size="16" />执行队列</strong>
    <span class="row counters" title="所有项目共用并发上限，待回复的任务仍占用名额">
      <span>运行 {{ occupied }} / {{ concurrency }}</span>
      <span>排队 {{ queuedTodos.length }}</span>
    </span>
    <span class="ml"></span>
    <div class="row limit" title="不同项目可以并行，同一项目按队列顺序执行">
      并发上限
      <ChoiceMenu
        label="并发上限"
        kind="concurrency"
        :options="limits"
        :value="String(concurrency)"
        @change="setConcurrency(Number($event))"
      />
    </div>
    <button
      v-if="heldProjects.size && !paused"
      class="plain lit"
      :disabled="!connected"
      title="有任务失败或停止，点击后继续执行这些项目中排队的待办"
      @click="pauseQueue(false)"
    >
      <Play :size="13" />继续 {{ heldProjects.size }} 个暂停的项目
    </button>
    <button
      v-if="queuedTodos.length"
      class="plain"
      :class="{ lit: paused }"
      :disabled="paused && !connected"
      :title="paused ? '继续所有项目的队列' : '只暂停排队中的待办，运行中的任务会继续'"
      @click="pauseQueue(!paused)"
    >
      <Play v-if="paused" :size="13" /><Pause v-else :size="13" />{{ paused ? '继续队列' : '暂停队列' }}
    </button>
    <button
      class="plain lit batch"
      :disabled="!connected || !eligible.length"
      title="将当前筛选范围内已关联项目的待办加入队列"
      @click="confirm"
    >
      <ListStart :size="15" />批量执行
    </button>
  </div>
  <dialog class="batch-dialog" ref="dialog">
    <div class="hint-title">
      <h3>将 {{ batch.length }} 条待办加入队列？</h3>
      <InfoHint
        label="队列执行顺序"
        :text="`按创建时间从早到晚执行。同一项目依次执行，不同项目最多并行 ${concurrency} 条。`"
      />
    </div>
    <p v-if="items.some((item) => !item.cwd && !item.done)">未关联项目的待办已跳过。</p>
    <div class="scroll">
      <div
        class="row batch-item"
        v-for="(t, i) in batch"
        :key="t.id"
        :title="t.cwd + '\n' + shortLabel(pastePreview(t.title, t.pastes))"
      >
        {{ i + 1
        }}<span class="truncate">{{
          shortLabel(pastePreview(t.title, t.pastes)) || t.files?.names.join('、')
        }}</span>
        <span class="ml truncate">{{ nameOf(t.cwd) }}</span>
      </div>
    </div>
    <p v-if="full" class="row warning"><ShieldAlert :size="15" />{{ full }} 条待办使用完全访问权限</p>
    <div class="row">
      <button class="secondary ml" @click="dialog?.close()">取消</button>
      <button class="primary" :disabled="!connected" @click="start">
        {{ paused && queuedTodos.length ? '加入暂停的队列' : '确认加入队列' }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.queue-bar {
  margin-top: 15px;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 11px;
  border: 1px solid var(--border);
  background: var(--surface);
  border-radius: var(--radius-item);
  color: var(--muted);
  font-size: 12px;
}
.queue-bar strong {
  font-weight: 550;
  color: var(--normal);
  gap: 6px;
  font-size: 13px;
}
.queue-bar strong svg {
  color: var(--accent);
}
.counters {
  gap: 12px;
  font-variant-numeric: tabular-nums;
}
.counters span + span {
  border-left: 1px solid var(--edge);
  padding-left: 12px;
}
.queue-bar .limit {
  gap: 5px;
}
.queue-bar :deep(.concurrency) {
  font: inherit;
  background: var(--raised);
  color: var(--text);
  border-radius: var(--radius-small);
  padding: 3px 5px;
  border: 1px solid var(--edge);
  cursor: pointer;
}
.queue-bar button {
  font-size: 12px;
}
.batch-dialog {
  width: min(475px, 92vw);
  padding: 21px;
  font-size: 14px;
}
.batch-dialog p {
  font-size: 13px;
  line-height: 1.65;
  margin: 14px 0;
  color: var(--muted);
}
.batch-dialog .warning {
  color: var(--amber);
}
.batch-dialog .scroll {
  max-height: 38vh;
  margin: 14px 0 18px;
  padding: 5px 12px;
  background: var(--raised);
  border-radius: var(--radius-option);
}
.batch-item {
  font-size: 12px;
  color: var(--muted);
  padding: 6px 0;
}
.batch-item span:first-child {
  color: var(--text);
  flex: 1;
}
.batch-item span:last-child {
  max-width: 32%;
}
@container (width < 690px) {
  .queue-bar {
    gap: 7px;
  }
  .queue-bar strong {
    display: none;
  }
  .counters {
    gap: 6px;
  }
  .counters span + span {
    padding-left: 6px;
  }
}
</style>
