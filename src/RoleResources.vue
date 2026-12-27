<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Library, Plus, Search, X, FileText, Sparkles, Cable } from 'lucide-vue-next'
import { resourceDocs, matches, folderPath, type Resource } from './resources'
import { groupOf, type Role } from './roles'
import ChoiceMenu from './ChoiceMenu.vue'

const props = defineProps<{ role?: Role; target: string; batch: boolean; mention: boolean }>()
const emit = defineEmits<{
  add: [ids: string[]]
  locate: [id: string]
  target: [id: string]
  close: []
  library: [create: boolean]
}>()
const query = ref(''),
  filter = ref('all')
const search = ref<HTMLInputElement>()
const checked = ref<string[]>([])
const kinds = [
  { value: 'all', label: '全部' },
  { value: 'docs', label: '资料' },
  { value: 'skills', label: '技能' },
  { value: 'mcp', label: 'MCP' },
]
const kind = (r: Resource) => (r.skill ? 'skills' : r.mcp ? 'mcp' : 'docs')
const candidates = computed(() =>
  resourceDocs.value.filter(
    (r) => !r.builtin && (filter.value === 'all' || filter.value === kind(r)) && matches(r, query.value),
  ),
)
const groups = computed(() => props.role?.groups.map((g) => ({ value: g.id, label: g.name })) || [])
const membership = (id: string) => props.role && groupOf(props.role, id)
function choose(id: string) {
  if (membership(id)) return emit('locate', id)
  if (!props.batch || props.mention) return emit('add', [id])
  const prev = checked.value.indexOf(id)
  if (prev === -1) checked.value.push(id)
  else checked.value.splice(prev, 1)
}
function reset() {
  checked.value = []
  search.value?.focus()
}
defineExpose({ reset })
</script>
<template>
  <section class="role-picker" aria-label="资源选择器" @keydown.esc.stop="emit('close')">
    <div class="row">
      <strong>资源库</strong>
      <button class="plain ml" title="打开资源库" @click="emit('library', false)">
        <Library :size="15" />打开
      </button>
      <button class="icon" title="收起资源库" @click="emit('close')"><X /></button>
    </div>
    <div v-if="role" class="row destination">
      <span>添加到</span>
      <ChoiceMenu
        kind="field"
        label="目标分组"
        trigger-class="plain lib-grow"
        :value="target"
        :options="groups"
        @change="emit('target', $event)"
      />
    </div>
    <label class="searchbar">
      <Search /><input
        ref="search"
        v-model="query"
        aria-label="搜索角色资源"
        placeholder="搜索名称、标签或正文"
      />
      <button v-if="query" class="icon" title="清空资源搜索" @click.prevent="query = ''"><X /></button>
    </label>
    <div class="row filters">
      <button
        v-for="k in kinds"
        :key="k.value"
        class="plain"
        :class="{ picked: k.value === filter }"
        :aria-pressed="k.value === filter"
        @click="filter = k.value"
      >
        {{ k.label }}
      </button>
    </div>
    <div class="item-list scroll">
      <button
        v-for="r in candidates"
        :key="r.id"
        class="pick-resource"
        :class="{ picked: batch && checked.includes(r.id) }"
        :title="[folderPath(r.parent), r.name, membership(r.id)?.name].filter(Boolean).join(' / ')"
        :draggable="!batch && !membership(r.id)"
        @dragstart="$event.dataTransfer?.setData('application/codepaw-role', 'member/' + r.id)"
        @click="choose(r.id)"
      >
        <component :is="r.skill ? Sparkles : r.mcp ? Cable : FileText" :size="16" />
        <span class="lib-grow"
          ><span class="truncate">{{ r.name }}</span>
          <small v-if="r.parent || membership(r.id)" class="truncate">{{
            [folderPath(r.parent), membership(r.id)?.name].filter(Boolean).join(' · ')
          }}</small>
        </span>
        <Check v-if="membership(r.id) || (batch && checked.includes(r.id))" class="accent" :size="16" /><Plus
          v-else
          :size="16"
        />
      </button>
      <div v-if="!candidates.length" class="lib-muted">{{ query ? '没有匹配的资源' : '暂无资源' }}</div>
    </div>
    <div class="row picker-foot">
      <button class="plain" @click="emit('library', true)"><Plus :size="15" />新建资料</button>
      <template v-if="batch">
        <button class="plain ml" @click="emit('close')">取消</button>
        <button v-if="!mention" class="primary" :disabled="!checked.length" @click="emit('add', checked)">
          添加 {{ checked.length }} 项
        </button>
      </template>
      <span v-else-if="role" class="lib-muted ml"
        >{{ role.groups.flatMap((g) => g.members).length }} 项已加入</span
      >
    </div>
  </section>
</template>
<style scoped>
.role-picker {
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: 12px;
  padding: 16px;
  background: var(--surface);
  border-left: 1px solid var(--border);
}
.role-picker .searchbar {
  max-width: none;
  flex: none;
}
.filters,
.picker-foot {
  flex-wrap: wrap;
}
.filters button {
  flex: 1;
}
.filters .picked {
  color: var(--accent);
}
.destination {
  font-size: 13px;
  color: var(--muted);
}
.destination :deep(button.lib-grow) {
  justify-content: space-between;
  background: var(--side);
  color: var(--text);
  padding: 7px 9px;
}
.item-list {
  flex: 1;
  gap: 6px;
}
.pick-resource {
  text-align: left;
  justify-content: flex-start;
  min-height: 36px;
  padding: 7px 8px;
  color: var(--normal);
}
.pick-resource span,
.pick-resource small {
  display: block;
}
.pick-resource small {
  margin-top: 4px;
}
.pick-resource > svg {
  color: var(--muted);
}
.pick-resource > svg.accent {
  color: var(--accent);
}
.picker-foot {
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
@media (max-height: 550px) {
  .role-picker {
    gap: 6px;
    padding: 8px;
  }
  .picker-foot {
    padding-top: 6px;
  }
}
</style>
