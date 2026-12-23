<script lang="ts">
// Keep only the user's choice across virtual scrolling and compact mode.
const expanded = reactive(new WeakSet<Item>())
</script>
<script setup lang="ts">
import { computed, reactive } from 'vue'
import { ChevronRight, FilePenLine } from 'lucide-vue-next'
import type { Item } from './board'
import { hasStepOutput, stepOutput } from './execution'

const props = defineProps<{ step: Item }>()
const open = computed(() => expanded.has(props.step))
const hasOutput = computed(() => hasStepOutput(props.step))
</script>

<template>
  <template v-if="hasOutput || step.changes?.length">
    <button
      class="plain result-toggle"
      :aria-expanded="open"
      @click="open ? expanded.delete(step) : expanded.add(step)"
    >
      <ChevronRight :size="13" />
      {{ open ? '收起结果' : '查看结果' }}
      <span v-if="step.changes?.length">· {{ step.changes.length }} 个文件</span>
    </button>
    <div v-if="open" class="step-result">
      <div v-for="file in step.changes" :key="file.path" class="file row">
        <FilePenLine :size="13" />{{ file.path }}
        <template v-if="file.kind?.movePath || file.kind?.move_path">
          → {{ file.kind.movePath || file.kind.move_path }}
        </template>
      </div>
      <pre v-if="hasOutput" class="log">{{ stepOutput(step) }}</pre>
    </div>
  </template>
</template>

<style scoped>
.result-toggle {
  margin: 6px 0 0 -4px;
  padding: 3px 5px;
  gap: 4px;
  font-size: 12px;
}
.result-toggle[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
.file {
  margin-top: 4px;
  padding-left: 20px;
}
.log {
  margin-bottom: 0;
}
</style>
