<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, ref, watch } from 'vue'
import { Cable, Globe, Terminal, Unplug } from 'lucide-vue-next'
import ChoiceMenu from './ChoiceMenu.vue'
import { type Resource } from './resources'
const props = defineProps<{ item: Resource }>()
const m = computed(() => props.item.mcp!)
const transports = [
  { value: 'stdio', label: '本地命令 · STDIO', icon: Terminal },
  { value: 'http', label: '远程服务 · HTTP', icon: Globe },
]
const scopes = [
  { value: 'demand', label: '按需启用', hint: '选择服务或引用关联技能时启用', icon: Unplug },
  { value: 'global', label: '全局启用', hint: '默认用于 CodePaw 中的所有会话和任务', icon: Cable },
]
const args = ref(m.value.args?.join('\n') || '')
const env = ref(m.value.envVars?.join(' ') || '')
watch(m, (next) => {
  if (args.value.split('\n').filter(Boolean).join('\n') !== (next.args || []).join('\n'))
    args.value = next.args?.join('\n') || ''
  if (
    env.value
      .split(/[\s,，]+/)
      .filter(Boolean)
      .join(' ') !== (next.envVars || []).join(' ')
  )
    env.value = next.envVars?.join(' ') || ''
})
</script>
<template>
  <label>服务说明<input v-model="item.text" placeholder="可选，简述服务用途" /></label>
  <div class="pair service-options">
    <div v-if="m.locked" class="lib-label">
      <span class="hint-title">
        连接方式
        <InfoHint
          label="连接方式"
          text="连接配置已通过 Windows 加密保存。要更换连接参数，请以新名称导入，再切换相关技能或任务的引用。"
        />
      </span>
      <span class="source">JSON 导入 · 已加密 · {{ m.transport.toUpperCase() }}</span>
    </div>
    <div v-else-if="m.source" class="lib-label">
      <span class="hint-title">
        关联的 Codex 配置
        <InfoHint
          label="关联的 Codex 配置"
          text="连接参数和凭据沿用 Codex 配置。启用方式和工具范围只影响 CodePaw。"
        />
      </span>
      <span class="source truncate" :title="m.source">{{ m.source }} · {{ m.transport.toUpperCase() }}</span>
    </div>
    <div v-else class="lib-label">
      连接方式
      <ChoiceMenu
        kind="field"
        label="连接方式"
        :value="m.transport"
        :options="transports"
        @change="m.transport = $event === 'http' ? 'http' : 'stdio'"
      />
    </div>
    <div class="lib-label">
      <span class="hint-title">
        启用方式
        <InfoHint
          v-if="!m.tools?.length"
          label="启用方式"
          text="保存后测试连接，可在「可用工具」中选择工具范围。"
        />
      </span>
      <ChoiceMenu
        kind="field"
        label="启用方式"
        :value="m.global ? 'global' : 'demand'"
        :options="scopes"
        @change="m.global = $event === 'global'"
      />
    </div>
  </div>
  <template v-if="!m.locked && !m.source">
    <template v-if="m.transport === 'stdio'">
      <label
        >启动命令<input v-model="m.command" required placeholder="可执行文件路径或命令名" spellcheck="false"
      /></label>
      <label
        >启动参数<textarea
          rows="3"
          v-model="args"
          @input="m.args = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)"
          spellcheck="false"
          placeholder="每行一个参数，路径含空格时无需加引号"
        />
      </label>
      <div class="pair service-options">
        <label
          >工作目录<input v-model.trim="m.cwd" placeholder="可选，填写绝对路径" spellcheck="false"
        /></label>
        <label
          >传递环境变量<input
            v-model="env"
            @input="m.envVars = ($event.target as HTMLInputElement).value.split(/[\s,，]+/).filter(Boolean)"
            placeholder="多个变量名用空格分隔"
            spellcheck="false"
        /></label>
      </div>
    </template>
    <template v-else>
      <label
        >服务地址<input
          v-model.trim="m.url"
          required
          placeholder="https://example.com/mcp"
          spellcheck="false"
      /></label>
      <label
        >Bearer 令牌环境变量<input
          v-model.trim="m.tokenEnv"
          placeholder="可选，填写变量名"
          spellcheck="false"
      /></label>
    </template>
    <p class="lib-muted">仅使用可信服务。参数和地址会明文保存，密钥请通过环境变量传递。</p>
  </template>
</template>
<style scoped>
.service-options {
  gap: 16px;
}
.service-options .source {
  padding: 10px 0;
  line-height: 1.5;
}
</style>
