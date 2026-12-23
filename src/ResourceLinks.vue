<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { byId, folderPath, resourceDocs } from './resources'
const ids = defineModel<string[]>({ required: true })
defineProps<{ exclude?: string }>()
function pick(e: Event) {
  const select = e.target as HTMLSelectElement
  if (select.value && !ids.value.includes(select.value)) ids.value = [...ids.value, select.value]
  select.value = ''
}
</script>
<template>
  <div class="lib-label">
    引用资源
    <div v-if="ids.length" class="inline">
      <span class="lib-chip" v-for="(id, i) in ids" :key="id">
        <span class="truncate" :title="folderPath(byId(id)?.parent || '')">{{
          byId(id)?.name || '引用失效'
        }}</span>
        <button type="button" title="移除引用" @click="ids.splice(i, 1)"><X :size="14" /></button>
      </span>
    </div>
    <select aria-label="添加引用资源" @change="pick">
      <option value="">选择资源…</option>
      <option
        v-for="r in resourceDocs.filter((r) => r.id !== exclude && !ids.includes(r.id))"
        :key="r.id"
        :value="r.id"
      >
        {{ [folderPath(r.parent), r.name, r.environment].filter(Boolean).join(' / ') }}
      </option>
    </select>
  </div>
</template>
