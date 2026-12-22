<script lang="ts">
// Virtual scrolling can unmount a group while it is expanded.
const expanded = reactive(new WeakSet<Item>())
</script>
<script setup lang="ts">
import { computed, reactive } from 'vue'
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  FilePenLine,
  LoaderCircle,
  SquareTerminal,
} from 'lucide-vue-next'
import { now, type Item } from './board'
import { formatTime, stepOutput, stepState, stepTime, stepTitle } from './execution'

const props = defineProps<{ steps: Item[] }>()
const first = computed(() => props.steps[0])
const open = computed(() => expanded.has(first.value))
const running = computed(() => props.steps.some((i) => i.live))
const issues = computed(() => props.steps.filter((i) => !i.live && stepState(i) !== '完成'))
const total = computed(() => {
  const at = running.value ? now.value : 0
  let ms = 0
  for (const step of props.steps) {
    const time = stepTime(step, at)
    if (time == null) return ''
    ms += time
  }
  return formatTime(ms)
})
</script>

<template>
  <div class="execution" :class="{ open }">
    <button
      class="execution-summary"
      :aria-expanded="open"
      @click="open ? expanded.delete(first) : expanded.add(first)"
    >
      <ChevronRight :size="14" class="chevron" />
      <LoaderCircle v-if="running" :size="14" class="spin accent" />
      <SquareTerminal v-else :size="15" />
      <strong>执行过程</strong>
      <span>{{ steps.length }} 步</span>
      <span v-if="issues.length" class="issue truncate">{{
        issues.length === 1 ? stepState(issues[0]) : issues.length + ' 项异常'
      }}</span>
      <span v-else-if="running" class="accent truncate">执行中</span>
      <span v-if="total" class="time ml" title="各步骤耗时合计">{{ total }}</span>
    </button>
    <div v-if="open" class="execution-list scroll">
      <div v-for="step in steps" :key="step.id" class="step">
        <div class="row step-head">
          <LoaderCircle v-if="step.live" :size="14" class="spin accent" />
          <CircleCheck v-else-if="stepState(step) === '完成'" :size="14" class="plus" />
          <CircleAlert v-else :size="14" class="issue" />
          <span class="step-title">{{ stepTitle(step) }}</span>
          <span class="ml" :class="{ issue: !step.live && stepState(step) !== '完成' }">{{
            stepState(step)
          }}</span>
          <span class="time">{{ formatTime(stepTime(step, step.live ? now : 0)) }}</span>
        </div>
        <div v-if="step.cwd || step.exitCode != null" class="meta row">
          <span class="truncate" :title="step.cwd">{{ step.cwd }}</span>
          <span v-if="step.exitCode != null" class="ml" :class="{ issue: step.exitCode }"
            >退出码 {{ step.exitCode }}</span
          >
        </div>
        <div v-for="file in step.changes" :key="file.path" class="file row">
          <FilePenLine :size="13" />{{ file.path
          }}<template v-if="file.kind?.movePath || file.kind?.move_path">
            → {{ file.kind.movePath || file.kind.move_path }}</template
          >
        </div>
        <pre v-if="step.command" class="command">{{ step.command }}</pre>
        <pre
          v-if="
            step.aggregatedOutput ||
            step.error ||
            step.type === 'mcpToolCall' ||
            step.type === 'dynamicToolCall'
          "
          class="log"
          >{{ stepOutput(step) }}</pre>
      </div>
    </div>
  </div>
</template>

<style scoped>
.execution {
  margin: 4px 0 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  color: var(--muted);
  font-size: 12px;
}
.execution-summary {
  width: 100%;
  padding: 8px 10px;
  justify-content: flex-start;
  gap: 7px;
}
strong {
  font-size: 12.5px;
  color: var(--normal);
  font-weight: 550;
}
.open .chevron {
  transform: rotate(90deg);
}
.execution-list {
  max-height: min(42vh, 400px, max(96px, 100cqh - 108px));
  overscroll-behavior: contain;
}
.step {
  border-top: 1px solid var(--border);
  padding: 10px 12px;
  line-height: 1.6;
}
.step-head {
  gap: 6px;
  align-items: baseline;
}
.step-head svg {
  align-self: flex-start;
  margin-top: 3px;
}
.step-title {
  min-width: 0;
  color: var(--normal);
  font-weight: 500;
}
.step-head span:not(.step-title),
.meta .ml,
.time {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.time:empty,
.log:empty {
  display: none;
}
.issue {
  color: var(--red);
}
.file,
.meta {
  margin-top: 4px;
  padding-left: 20px;
}
.command {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 140px;
}
.log {
  margin-bottom: 0;
}
@container (max-width: 325px) {
  .execution-summary {
    gap: 5px;
    padding-inline: 6px;
  }
  .execution-summary .time {
    display: none;
  }
}
</style>
