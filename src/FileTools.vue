<script setup lang="ts">
import { ref } from 'vue'
import { ArrowDown, ArrowUp, CornerDownLeft, Hash, Search, X } from 'lucide-vue-next'

const props = defineProps<{ total: number; active: number; lines?: number }>()
const emit = defineEmits<{ step: [delta: number]; go: [line: number] }>()
const query = defineModel<string>({ required: true })
const search = ref<HTMLInputElement>()
const jump = ref<HTMLInputElement>()
const lineInput = ref('')
function go() {
  const n = Number(lineInput.value)
  if (!Number.isInteger(n) || n < 1 || !props.lines || n > props.lines) {
    jump.value?.select()
    return
  }
  emit('go', n)
}
function clearSearch() {
  query.value = ''
  search.value?.focus()
}
function keys(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey)) return
  const key = event.key.toLowerCase()
  if (key !== 'f' && key !== 'g') return
  event.preventDefault()
  const field = key === 'f' ? search.value : jump.value
  field?.focus()
  field?.select()
}
defineExpose({ keys })
</script>

<template>
  <div class="source-tools row">
    <div class="find row">
      <Search :size="15" />
      <input
        ref="search"
        v-model="query"
        aria-label="搜索文件内容"
        placeholder="搜索文件内容"
        spellcheck="false"
        @keydown.enter.prevent="$emit('step', $event.shiftKey ? -1 : 1)"
      />
      <kbd v-if="!query">Ctrl F</kbd>
      <span v-else class="matches">{{ total ? active + 1 + ' / ' + total : '无匹配' }}</span>
      <button v-if="query" class="icon" title="清空搜索" @click="clearSearch">
        <X />
      </button>
      <button class="icon" title="上一个匹配 (Shift + Enter)" :disabled="!total" @click="$emit('step', -1)">
        <ArrowUp />
      </button>
      <button class="icon" title="下一个匹配 (Enter)" :disabled="!total" @click="$emit('step', 1)">
        <ArrowDown />
      </button>
    </div>
    <form v-if="lines" class="line-jump row" @submit.prevent="go">
      <Hash :size="14" />
      <input
        ref="jump"
        v-model="lineInput"
        type="number"
        required
        min="1"
        :max="lines"
        aria-label="跳转到行"
        placeholder="行号"
      />
      <kbd v-if="!lineInput">Ctrl G</kbd>
      <button class="icon" title="跳转到行"><CornerDownLeft /></button>
    </form>
  </div>
</template>

<style scoped>
.source-tools {
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  gap: 12px;
}
.find,
.line-jump {
  background: var(--raised);
  border: 1px solid var(--border);
  color: var(--muted);
  padding: 3px 5px 3px 10px;
  gap: 5px;
  border-radius: var(--radius-button);
  font-size: 13px;
  min-width: 0;
}
.find:focus-within,
.line-jump:focus-within {
  border-color: var(--accent);
}
.find {
  flex: 1;
}
.line-jump {
  width: 170px;
}
input {
  flex: 1;
  width: 0;
  color: var(--text);
  padding-left: 3px;
}
input::-webkit-inner-spin-button {
  appearance: none;
}
kbd,
.matches {
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}
.icon {
  width: 26px;
  height: 26px;
}
</style>
