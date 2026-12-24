<script setup lang="ts">
import { ref } from 'vue'
import { Cable, ChevronDown, X } from 'lucide-vue-next'
import { byId, type Resource } from './resources'
import { available, countTools } from './mcp'
import McpAdd from './McpAdd.vue'
import McpTools from './McpTools.vue'
const props = defineProps<{ item: Resource }>()
const expanded = ref('')
function add(id: string) {
  props.item.refs.push(id)
  expanded.value = id
}
function remove(id: string) {
  props.item.refs = props.item.refs.filter((t) => t !== id)
  if (props.item.mcpTools) delete props.item.mcpTools[id]
}
function choose(id: string, tools: string[]) {
  if (!props.item.mcpTools) props.item.mcpTools = {}
  if (tools.length) props.item.mcpTools[id] = tools
  else delete props.item.mcpTools[id]
}
</script>
<template>
  <div class="lib-label dependencies">
    <div class="row">
      <span>依赖的 MCP 服务</span>
      <div class="ml">
        <McpAdd :ids="item.refs" @add="add" />
      </div>
    </div>
    <p class="lib-muted">发送此技能时自动为会话启用，后续可在输入框的 MCP 菜单中关闭。</p>
    <div class="dep" v-for="id of item.refs" :key="id">
      <div class="row">
        <button
          type="button"
          class="expand"
          :aria-expanded="expanded === id"
          @click="expanded = expanded === id ? '' : id"
        >
          <Cable :size="16" /><span class="truncate">{{ byId(id)?.name || '服务已失效' }}</span>
          <small class="ml" v-if="byId(id)?.mcp">{{ countTools(byId(id)!.mcp!, item.mcpTools?.[id]) }}</small>
          <ChevronDown :size="16" />
        </button>
        <button type="button" class="icon" title="移除 MCP 依赖" @click="remove(id)"><X /></button>
      </div>
      <template v-if="expanded === id">
        <McpTools
          v-if="byId(id)?.mcp?.tools?.length"
          :tools="available(byId(id)!.mcp!)"
          :label="byId(id)!.name + ' 依赖工具'"
          :value="item.mcpTools?.[id]"
          @change="choose(id, $event)"
        />
        <p v-else class="lib-muted">默认使用服务允许的工具。先在服务详情测试连接，即可选择具体工具。</p>
      </template>
    </div>
  </div>
</template>
<style scoped>
.dependencies {
  gap: 10px;
}
.dependencies .row,
.expand {
  gap: 8px;
}
.dep {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 8px;
  display: grid;
  gap: 8px;
}
.dep .expand {
  min-width: 0;
  flex: 1;
  justify-content: flex-start;
  padding: 8px;
  font-size: 15px;
}
.expand small {
  flex: none;
}
.expand[aria-expanded='true'] svg:last-child {
  transform: rotate(180deg);
}
.dep .mcp-tools,
.dep p {
  padding: 4px 10px 8px;
}
</style>
