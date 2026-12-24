<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, ref } from 'vue'
import { call } from 'mygo-runtime'
import { Cable, Globe, Terminal, Unplug } from 'lucide-vue-next'
import ChoiceMenu from './ChoiceMenu.vue'
import McpTools from './McpTools.vue'
import { message } from './board'
import { writeStore } from './store'
import { type Resource } from './resources'
import { countTools } from './mcp'
const props = defineProps<{ item: Resource; editable?: boolean }>()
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
const checking = ref(false)
const result = ref('')
const error = ref('')
async function probe() {
  const item = props.item
  if (checking.value) return
  checking.value = true
  error.value = result.value = ''
  try {
    const tools = await call<string[]>('Board.ProbeMCP', item.id, item.revision)
    const missing = item.mcp!.allowed?.filter((t) => !tools.includes(t))
    if (missing?.length)
      throw Error('工具已不可用 · ' + missing.join('、') + '。保留原工具范围，请编辑服务并调整后重试。')
    if (JSON.stringify(item.mcp!.tools) !== JSON.stringify(tools))
      await writeStore('SaveResource', { ...item, mcp: { ...item.mcp, tools } })
    result.value = '连接成功，发现 ' + tools.length + ' 个工具'
  } catch (e) {
    error.value = message(e)
  } finally {
    checking.value = false
  }
}
</script>
<template>
  <template v-if="editable">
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
        <span class="source">JSON 导入 · {{ m.transport.toUpperCase() }}</span>
      </div>
      <div v-else-if="m.source" class="lib-label">
        <span class="hint-title">
          关联的 Codex 配置
          <InfoHint
            label="关联的 Codex 配置"
            text="连接参数和凭据沿用 Codex 配置。启用方式和工具范围只影响 CodePaw。"
          />
        </span>
        <span class="source truncate" :title="m.source"
          >{{ m.source }} · {{ m.transport.toUpperCase() }}</span
        >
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
            text="保存后可在详情测试连接，再选择允许使用的工具。"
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
          >启动命令<input
            v-model="m.command"
            required
            placeholder="可执行文件路径或命令名"
            spellcheck="false"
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
    <div class="lib-label" v-if="m.tools?.length">
      允许使用的工具
      <McpTools :tools="m.tools" label="服务工具范围" :value="m.allowed" @change="m.allowed = $event" />
    </div>
  </template>
  <section v-else class="mcp-info">
    <p v-if="item.text" class="description">{{ item.text }}</p>
    <dl>
      <div>
        <dt>配置来源</dt>
        <dd>{{ m.source ? 'Codex · ' + m.source : m.locked ? 'JSON 导入 · 已加密' : 'CodePaw 资源库' }}</dd>
      </div>
      <div>
        <dt>连接方式</dt>
        <dd>{{ m.transport === 'stdio' ? '本地命令 · STDIO' : '远程服务 · HTTP' }}</dd>
      </div>
      <div>
        <dt>启用方式</dt>
        <dd>{{ m.global ? '全局启用' : '按需启用' }}</dd>
      </div>
    </dl>
    <div class="row tool-title">
      <strong>可用工具</strong>
      <InfoHint
        v-if="m.tools?.length"
        label="可用工具"
        text="编辑服务可限制工具范围。会话和技能可在此范围内进一步选择。"
      />
      <span v-if="m.tools?.length">{{ countTools(m) }}</span>
      <button class="secondary ml" type="button" :disabled="checking" @click="probe">
        <Cable :size="16" />{{ checking ? '正在连接…' : '测试连接' }}
      </button>
    </div>
    <p v-if="error" class="lib-error" role="alert">{{ error }}</p>
    <p v-if="result" class="success" role="status">{{ result }}</p>
    <p v-if="!m.tools?.length">测试会启动服务并读取工具列表。只测试你信任的服务。</p>
    <template v-else>
      <div class="catalog">
        <span
          v-for="name of m.tools"
          :key="name"
          :class="{ excluded: m.allowed?.length && !m.allowed.includes(name) }"
          >{{ name }}</span
        >
      </div>
    </template>
  </section>
</template>
<style scoped>
.service-options {
  gap: 16px;
}
.service-options .source {
  padding: 10px 0;
  line-height: 1.5;
}
.mcp-info {
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
  padding-top: 22px;
  overflow-wrap: anywhere;
  color: var(--normal);
  font-size: 15px;
}
.mcp-info dl {
  margin: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-menu);
  padding: 0 16px;
  background: var(--surface);
}
.mcp-info dl div {
  display: grid;
  grid-template-columns: 84px 1fr;
  gap: 12px;
  padding: 13px 0;
}
.mcp-info dl div + div {
  border-top: 1px solid var(--border);
}
.mcp-info dt,
.tool-title span,
.mcp-info p {
  color: var(--muted);
  font-size: 14px;
}
.mcp-info p {
  margin: 0;
  line-height: 1.7;
}
.mcp-info .description {
  font-size: 15px;
  color: var(--normal);
}
.mcp-info .success {
  color: var(--green);
}
.mcp-info .lib-error {
  color: var(--red);
}
.mcp-info dd {
  margin: 0;
}
.tool-title {
  gap: 10px;
  flex-wrap: wrap;
}
.tool-title strong {
  font-size: 16px;
  color: var(--text);
}
.catalog {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.catalog span {
  padding: 6px 10px;
  color: var(--accent);
  background: var(--selected);
  border-radius: var(--radius-option);
  font-size: 14px;
}
.catalog .excluded {
  color: var(--muted);
  background: var(--side);
  text-decoration: line-through;
}
@media (max-width: 560px) {
  .lib-form .service-options {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
