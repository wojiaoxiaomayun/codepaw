<script setup lang="ts">
import { computed } from 'vue'
import { Library, X } from 'lucide-vue-next'
import ChoiceMenu from './ChoiceMenu.vue'
import { byId, folderPath, resourceDocs } from './resources'

const ids = defineModel<string[]>({ required: true })
const props = defineProps<{ exclude?: string }>()
const choices = computed(() =>
  resourceDocs.value
    .filter((r) => r.id !== props.exclude && !ids.value.includes(r.id))
    .map((r) => ({
      value: r.id,
      label: r.name,
      hint: [folderPath(r.parent), r.tags].filter(Boolean).join(' · '),
    })),
)
</script>
<template>
  <div class="inline">
    <span class="lib-chip" v-for="(id, i) in ids" :key="id">
      <span class="truncate" :title="folderPath(byId(id)?.parent || '')">{{
        byId(id)?.name || '引用失效'
      }}</span>
      <button type="button" title="移除引用" @click="ids.splice(i, 1)"><X :size="14" /></button>
    </span>
    <ChoiceMenu
      kind="field"
      trigger-class="plain lib-add"
      label="引用资源"
      caption="选择资源"
      search-placeholder="搜索资源、分组或标签"
      value=""
      :options="choices"
      :status="!choices.length ? '暂无可添加的资源' : ''"
      @change="ids = [...ids, $event]"
    >
      <Library :size="15" />引用资源
    </ChoiceMenu>
  </div>
</template>
