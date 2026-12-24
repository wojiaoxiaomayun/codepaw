<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, nextTick, onMounted, ref } from 'vue'
import { call } from 'mygo-runtime'
import { Check, FileJson, Search, X } from 'lucide-vue-next'
import { message } from './board'
import { writeStore } from './store'
import { mcpServers } from './resources'

type Source = {
  name: string
  transport: string
  enabled?: boolean
  target?: string
  locked?: boolean
  problem?: string
}
const props = defineProps<{ parent: string; json: boolean }>()
const emit = defineEmits<{ close: []; saved: [string] }>()
const dialog = ref<HTMLDialogElement>()
const query = ref('')
const loading = ref(!props.json)
const saving = ref(false)
const error = ref('')
const sources = ref<Source[]>([])
const fileInput = ref<HTMLInputElement>()
const editor = ref<HTMLTextAreaElement>()
const raw = ref('')
const editing = ref(props.json)
const title = props.json ? '导入 MCP JSON' : '导入全局 MCP'
const example = `{
  "mcpServers": {
    "example": {
      "command": "node",
      "args": ["server.js"]
    }
  }
}`
const picked = ref<string[]>([])
const imported = computed(
  () => new Set(mcpServers.value.map((r) => (props.json ? r.name.toLowerCase() : r.mcp?.source))),
)
function unavailable(s: Source) {
  if (s.problem) return s.problem
  if (imported.value.has(props.json ? s.name.toLowerCase() : s.name))
    return props.json ? '已存在同名服务' : '已导入'
  return ''
}
const rows = computed(() =>
  sources.value.filter((s) => s.name.toLowerCase().includes(query.value.trim().toLowerCase())),
)
const choices = computed(() => rows.value.filter((s) => !unavailable(s)).map((s) => s.name))
const all = computed(
  () => choices.value.length > 0 && choices.value.every((name) => picked.value.includes(name)),
)
function toggle(names: string[], remove: boolean) {
  picked.value = remove
    ? picked.value.filter((name) => !names.includes(name))
    : [...new Set([...picked.value, ...names])]
}
onMounted(async () => {
  dialog.value?.showModal()
  if (props.json) {
    editor.value?.focus()
    return
  }
  try {
    sources.value = await call('Board.ListMCPImports')
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
})
function clearInput() {
  raw.value = ''
  error.value = ''
  editor.value?.focus()
}
async function readFile() {
  const file = fileInput.value?.files?.[0]
  if (!file) return
  fileInput.value!.value = ''
  error.value = ''
  if (file.size > 1024 * 1024) {
    error.value = 'JSON 文件不能超过 1 MB'
    return
  }
  loading.value = true
  try {
    raw.value = await file.text()
  } catch {
    error.value = '读取失败，请检查文件或直接粘贴 JSON'
  } finally {
    loading.value = false
  }
}
async function preview() {
  if (!raw.value.trim() || loading.value) return
  error.value = ''
  loading.value = true
  try {
    sources.value = await call<Source[]>('Board.PreviewMCPJSON', raw.value)
    query.value = ''
    picked.value = [...choices.value]
    editing.value = false
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
async function back() {
  error.value = ''
  editing.value = true
  await nextTick()
  editor.value?.focus()
}
async function save() {
  if (!picked.value.length || saving.value) return
  saving.value = true
  try {
    const id = props.json
      ? await writeStore<string>('ImportMCPJSON', raw.value, picked.value, props.parent)
      : await writeStore<string>('ImportMCP', picked.value, props.parent)
    emit('saved', id)
  } catch (e) {
    error.value = message(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="lib-dialog lib-editor mcp-import"
    :aria-label="title"
    :class="{ 'json-import': json }"
    @cancel.prevent="!saving && emit('close')"
  >
    <div class="row editor-head">
      <h2>{{ title }}</h2>
      <InfoHint
        v-if="!editing"
        label="导入 MCP 服务"
        :text="
          json
            ? '仅导入勾选项，不会启动服务或修改 Codex 配置。同名服务可返回上一步改名。'
            : '按服务名关联 Codex 的 config.toml。导入后在 CodePaw 中默认关闭，其他客户端不受影响。'
        "
      />
      <button type="button" class="icon ml" title="关闭" :disabled="saving" @click="emit('close')">
        <X />
      </button>
    </div>
    <div v-if="editing" class="scroll editor-body lib-form">
      <div class="row input-actions">
        <label for="mcp-json">粘贴 JSON 配置</label>
        <InfoHint
          label="JSON 配置"
          text="支持 mcpServers、mcp_servers、servers 和单个服务。导入后默认按需启用。含环境变量值或请求头的连接配置将由 Windows 加密保存。"
        />
        <input ref="fileInput" type="file" hidden accept=".json,application/json" @change="readFile" />
        <button type="button" class="plain ml" :disabled="loading" @click="fileInput?.click()">
          <FileJson :size="16" />选择文件
        </button>
        <button type="button" class="plain" :disabled="loading || !raw" @click="clearInput">清空</button>
      </div>
      <textarea
        id="mcp-json"
        ref="editor"
        v-model="raw"
        :disabled="loading"
        :placeholder="example"
        rows="10"
        autocomplete="off"
        spellcheck="false"
        @input="error = ''"
      />
    </div>
    <div v-else class="scroll editor-body">
      <p v-if="json">请核对服务来源，仅勾选可信服务。</p>
      <p v-else>请保留 Codex 的原始配置。</p>
      <div v-if="sources.length" class="row filter">
        <label class="searchbar"
          ><Search /><input
            v-model="query"
            :aria-label="json ? '搜索待导入服务' : '搜索全局 MCP'"
            placeholder="搜索服务"
        /></label>
        <button
          class="plain"
          type="button"
          :disabled="!choices.length || saving"
          @click="toggle(choices, all)"
        >
          {{ all ? '取消全选' : '全选' }}
        </button>
      </div>
      <div v-if="rows.length" class="source-list">
        <button
          v-for="s of rows"
          :key="s.name"
          type="button"
          :disabled="!!unavailable(s) || saving"
          :class="{ invalid: !!s.problem }"
          :aria-pressed="picked.includes(s.name)"
          @click="toggle([s.name], picked.includes(s.name))"
        >
          <span class="tick"
            ><Check v-if="picked.includes(s.name) || (!json && unavailable(s))" :size="14"
          /></span>
          <span class="server-label">
            <span class="truncate" :title="s.name">{{ s.name || '未命名服务' }}</span>
            <small v-if="json && (s.problem || s.target)" :title="s.target">{{
              s.problem || s.target
            }}</small>
          </span>
          <small v-if="json" class="ml">{{
            s.problem
              ? '无法导入'
              : unavailable(s) ||
                [s.transport.toUpperCase(), s.locked ? '加密保存' : ''].filter(Boolean).join(' · ')
          }}</small>
          <small v-else class="ml"
            >{{ s.transport.toUpperCase() }} ·
            {{ imported.has(s.name) ? '已导入' : s.enabled ? '原配置已启用' : '原配置已关闭' }}</small
          >
        </button>
      </div>
      <p v-else-if="!error">
        {{
          loading
            ? '正在读取全局配置…'
            : sources.length
              ? '没有匹配的服务'
              : '未在 Codex 全局配置中找到可导入的 MCP 服务。'
        }}
      </p>
    </div>
    <div class="footbar">
      <div v-if="error" role="alert" class="lib-error">{{ error }}</div>
      <div class="row" v-if="editing">
        <button type="button" class="plain ml" @click="emit('close')">取消</button>
        <button type="button" class="primary" :disabled="loading || !raw.trim()" @click="preview">
          {{ loading ? '正在读取…' : '预览服务' }}
        </button>
      </div>
      <div v-else class="row">
        <button v-if="json" type="button" class="plain" :disabled="saving" @click="back">上一步</button>
        <span class="lib-muted">已选 {{ picked.length }} 项</span>
        <button type="button" class="plain ml" :disabled="saving" @click="emit('close')">取消</button>
        <button type="button" class="primary" :disabled="!picked.length || saving" @click="save">
          {{ saving ? '正在导入…' : '确认导入' }}
        </button>
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.mcp-import {
  width: min(540px, 94vw);
}
.json-import {
  width: min(620px, 94vw);
}
.input-actions,
.json-import .footbar .row {
  gap: 8px;
  flex-wrap: wrap;
}
.input-actions .plain {
  padding: 7px 10px;
  gap: 7px;
}
.json-import .editor-body textarea {
  font:
    14px/1.65 'Geist Mono',
    monospace;
  min-height: 150px;
  height: clamp(160px, 34vh, 300px);
  padding: 14px;
  white-space: pre;
  overflow: auto;
  tab-size: 2;
}
.server-label {
  display: grid;
  min-width: 0;
  gap: 4px;
  text-align: left;
}
.source-list .server-label small {
  white-space: normal;
  overflow-wrap: anywhere;
}
.source-list button.invalid {
  opacity: 1;
}
.source-list .invalid small {
  color: var(--red);
}
.json-import .source-list button:disabled:not(.invalid) {
  opacity: 0.78;
}
.json-import .footbar .lib-error {
  overflow-wrap: anywhere;
}
.editor-body,
.source-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.editor-body > * {
  flex: none;
}
.editor-body p {
  color: var(--muted);
  line-height: 1.75;
  font-size: 14px;
}
.filter {
  gap: 10px;
}
.filter .searchbar {
  flex: 1;
  min-width: 0;
  max-width: none;
}
.source-list {
  gap: 6px;
}
.source-list button {
  justify-content: flex-start;
  gap: 12px;
  border: 1px solid var(--border);
  padding: 12px;
  font-size: 15px;
}
.source-list small {
  font-size: 13px;
  flex: none;
}
.source-list button[aria-pressed='true'] {
  border-color: var(--accent);
  background: var(--selected);
}
.tick {
  width: 17px;
  height: 17px;
  display: grid;
  place-items: center;
  flex: none;
  border: 1px solid var(--edge);
  border-radius: var(--radius-chip);
}
[aria-pressed='true'] .tick {
  background: var(--accent);
  color: var(--ink);
  border-color: var(--accent);
}
</style>
