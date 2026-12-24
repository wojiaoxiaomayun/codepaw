<script setup lang="ts">
import { computed } from 'vue'
import { Cable } from 'lucide-vue-next'
import ChoiceMenu from './ChoiceMenu.vue'
import { mcpServers } from './resources'
import { countTools } from './mcp'
const props = defineProps<{ ids: string[] }>()
const emit = defineEmits<{ add: [string] }>()
const choices = computed(() =>
  mcpServers.value
    .filter((r) => !props.ids.includes(r.id))
    .map((r) => ({
      value: r.id,
      label: r.name,
      keywords: [r.tags, r.text, r.mcp!.source].join(' '),
      hint: r.mcp!.transport.toUpperCase() + ' · ' + countTools(r.mcp!),
      icon: Cable,
    })),
)
</script>
<template>
  <ChoiceMenu
    kind="field"
    trigger-class="plain lib-add"
    label="添加 MCP"
    caption="资源库 · MCP 服务"
    search-placeholder="搜索服务、说明或标签"
    value=""
    :options="choices"
    :status="choices.length ? '' : '暂无可添加的服务，请先在资源库导入或新建'"
    @change="emit('add', $event)"
  >
    <Cable :size="16" />添加 MCP
  </ChoiceMenu>
</template>
