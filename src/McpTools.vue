<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Search } from 'lucide-vue-next'

const props = defineProps<{ tools: string[]; value?: string[]; label: string }>()
const emit = defineEmits<{ change: [string[]] }>()
const query = ref('')
const chosen = computed(() => (props.value?.length ? props.value : props.tools))
const visible = computed(() =>
  props.tools.filter((t) => t.toLowerCase().includes(query.value.trim().toLowerCase())),
)
function toggle(t: string) {
  const next = chosen.value.includes(t) ? chosen.value.filter((x) => x !== t) : [...chosen.value, t]
  if (next.length)
    emit(
      'change',
      next.length === props.tools.length && next.every((x) => props.tools.includes(x)) ? [] : next,
    )
}
</script>
<template>
  <div class="mcp-tools" role="group" :aria-label="label">
    <div class="row tool-header">
      <span>{{
        value?.length ? '已选 ' + value.length + ' / ' + tools.length : '全部工具 · ' + tools.length
      }}</span>
      <button
        v-if="query.trim() && visible.length"
        class="plain"
        type="button"
        @click="emit('change', visible.length === tools.length ? [] : visible)"
      >
        仅选匹配项
      </button>
      <button type="button" class="plain ml" :disabled="!value?.length" @click="emit('change', [])">
        恢复全部
      </button>
    </div>
    <div class="row searchbar" v-if="tools.length > 6">
      <Search :size="15" /><input v-model="query" aria-label="搜索工具" placeholder="搜索工具" />
    </div>
    <div class="tool-scroll scroll">
      <div v-for="t in visible" :key="t" class="row tool-line">
        <button
          type="button"
          class="tool-check"
          :aria-pressed="chosen.includes(t)"
          :title="t"
          :disabled="chosen.length === 1 && chosen.includes(t)"
          @click="toggle(t)"
        >
          <span class="tick"><Check v-if="chosen.includes(t)" :size="13" /></span>
          <span class="truncate">{{ t }}</span>
        </button>
        <button type="button" class="plain" :aria-label="'仅选择 ' + t" @click="emit('change', [t])">
          仅此项
        </button>
      </div>
      <span v-if="!visible.length">没有匹配的工具</span>
    </div>
  </div>
</template>
<style scoped>
.mcp-tools,
.tool-scroll {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  color: var(--muted);
  font-size: 14px;
}
.tool-header {
  flex-wrap: wrap;
}
.tool-header,
.tool-line {
  gap: 8px;
}
.tool-header .plain,
.tool-line .plain {
  font-size: 13px;
  color: var(--accent);
  padding: 6px 8px;
  flex: none;
}
.mcp-tools .searchbar {
  flex: none;
  max-width: none;
  width: 100%;
}
.mcp-tools .searchbar input {
  background: transparent;
  border: 0;
  padding: 0;
  min-width: 0;
  flex: 1;
  font-size: 14px;
}
.tool-scroll {
  max-height: 228px;
  gap: 5px;
  overscroll-behavior: contain;
  padding: 3px;
}
.tool-line {
  flex: none;
}
.tool-check {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  padding: 8px;
  gap: 10px;
  color: var(--normal);
  font-size: 14px;
}
.tool-check:disabled {
  opacity: 1;
}
.tool-check[aria-pressed='true'] .tick {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--ink);
}
.tick {
  display: grid;
  place-items: center;
  border: 1px solid var(--edge);
  width: 16px;
  height: 16px;
  flex: none;
  border-radius: var(--radius-chip);
}
</style>
