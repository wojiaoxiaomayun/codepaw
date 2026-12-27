<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import { Download, FileText, RefreshCw, Sparkles, X } from 'lucide-vue-next'
import { writeStore } from './store'
import { message, toast } from './board'
import { createMarkdown } from './markdown'
import { openLibrary, roleSkillName, type Role } from './roles'
import InfoHint from './InfoHint.vue'
import ParameterField from './ParameterField.vue'
import type { Parameter, Values } from './parameters'
import { checkField } from './sensitiveText'

type Preview = { token: string; files: string[]; notes?: string[]; count: number; fields?: Parameter[] }
const props = defineProps<{ role: Role; target: 'library' | 'export' }>()
const emit = defineEmits<{ close: [] }>()
const modal = ref<HTMLDialogElement>()
const name = ref(roleSkillName(props.role.name))
const summary = ref(props.role.summary)
const preview = ref<Preview>()
const fields = ref<Parameter[]>([])
const values = ref<Values>({})
function setValue(field: Parameter, value: string) {
  release()
  values.value[field.name] = value
  field.value = value
}
function resetValues() {
  values.value = {}
  void prepare()
}
const busy = ref(false),
  problem = ref(''),
  file = ref(''),
  content = ref(''),
  source = ref(false)
const md = createMarkdown()
md.disable('image')
// Resolve only paths present in this preview. A package link should never
// open a file in the workspace or navigate the WebView.
md.renderer.rules.link_open = (tokens, index, _, env) => {
  if (!env) return '<span>'
  const href = String(tokens[index].attrGet('href') || '')
  env.link = 'span'
  try {
    const dest = new URL(href, 'https://package.invalid/' + file.value)
    const path = decodeURIComponent(dest.pathname.slice(1))
    if (dest.host === 'package.invalid' && preview.value?.files.includes(path)) {
      env.link = 'button'
      return '<button type="button" class="link" data-entry="' + md.utils.escapeHtml(path) + '">'
    }
  } catch {
    // Leave malformed links as plain text.
  }
  return '<span>'
}
const markdown = computed(() => file.value.toLowerCase().endsWith('.md'))
const html = computed(() => md.render(content.value.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')))
const exporting = computed(() => props.target === 'export')
function release() {
  const token = preview.value?.token
  preview.value = undefined
  if (token) void call('Board.ReleaseRoleSkill', token).catch(() => {})
}
watch([name, summary], () => {
  release()
  problem.value = ''
})
async function read(path: string) {
  file.value = path
  content.value = ''
  const token = preview.value?.token
  try {
    const result = await call<string>('Board.RoleSkillFile', token, path)
    if (path === file.value && token === preview.value?.token) content.value = result
  } catch (e) {
    if (path === file.value) content.value = message(e)
  }
}
function follow(e: MouseEvent) {
  const path = (e.target as Element).closest('button')?.dataset.entry
  if (path) void read(path)
}
async function prepare() {
  if (busy.value) return
  release()
  problem.value = ''
  busy.value = true
  try {
    for (const [key, value] of Object.entries(values.value)) checkField(key, value)
    preview.value = await call<Preview>(
      'Board.PrepareRoleSkill',
      props.role.id,
      props.role.revision,
      name.value.trim(),
      summary.value.trim(),
      values.value,
    )
    fields.value = preview.value.fields || []
    await read('SKILL.md')
  } catch (e) {
    problem.value = message(e)
  } finally {
    busy.value = false
  }
}
async function commit() {
  if (!preview.value || busy.value) return
  busy.value = true
  try {
    const token = preview.value.token
    const result = exporting.value
      ? await call<string>('Board.CommitRoleSkill', token, 'export')
      : await writeStore<string>('CommitRoleSkill', token, 'library')
    if (!result) return
    preview.value = undefined
    toast(exporting.value ? '已导出到 ' + result : '已生成技能 · ' + name.value)
    emit('close')
    if (!exporting.value) openLibrary(result)
  } catch (e) {
    problem.value = message(e)
    release()
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  modal.value?.showModal()
  if (name.value && summary.value.trim()) void prepare()
})
onBeforeUnmount(release)
</script>
<template>
  <dialog
    ref="modal"
    class="lib-dialog role-skill"
    aria-label="技能包预览"
    @cancel.prevent="!busy && emit('close')"
  >
    <div class="row">
      <h2>技能包预览</h2>
      <InfoHint
        label="技能包预览"
        text="生成后可在会话中输入 $ 选择技能。导出文件夹会创建独立副本，不包含本机服务配置。未填写的参数会转为使用时询问。"
      />
      <button class="icon ml" title="关闭" :disabled="busy" @click="emit('close')"><X /></button>
    </div>
    <form class="lib-form" @submit.prevent="prepare">
      <label>技能名称<input v-model="name" :disabled="busy" required /></label>
      <label>用途简介<input v-model="summary" :disabled="busy" required /></label>
      <button class="secondary" :disabled="busy">
        <RefreshCw :size="15" />{{ busy ? '处理中' : '更新预览' }}
      </button>
    </form>
    <details v-if="fields.length" class="role-params lib-form" :inert="busy">
      <summary>参数 · {{ fields.length }}</summary>
      <button class="plain ml" @click="resetValues">恢复默认参数</button>
      <div v-for="field in fields" :key="field.name" class="parameter-row">
        <div class="row">
          <strong>{{ field.name }}</strong>
          <button class="plain ml" :class="{ picked: !field.value }" @click="setValue(field, '')">
            使用时询问
          </button>
        </div>
        <ParameterField
          :param="field"
          :model-value="field.value"
          @update:model-value="setValue(field, $event)"
        />
      </div>
    </details>
    <div v-if="problem" class="lib-danger" role="alert">{{ problem }}</div>
    <template v-if="preview">
      <div class="row package-info">
        <span class="lib-muted">{{ preview.count }} 项资源 · {{ preview.files.length }} 个文件</span>
        <button v-if="markdown" class="plain ml" @click="source = !source">
          {{ source ? '阅读' : '源码' }}
        </button>
      </div>
      <div class="package-body">
        <div class="item-list scroll">
          <button
            v-for="path in preview.files"
            :key="path"
            class="plain"
            :class="{ picked: path === file }"
            @click="read(path)"
          >
            <FileText :size="14" />{{ path }}
          </button>
        </div>
        <div class="package-content scroll" :key="file">
          <pre v-if="source || !markdown">{{ content }}</pre>
          <div v-else class="markdown" v-html="html" @click="follow" />
        </div>
      </div>
      <div v-if="preview.notes?.length" class="package-notes scroll">
        <div v-for="note in preview.notes">{{ note }}</div>
      </div>
    </template>
    <div class="row footbar">
      <button class="plain ml" :disabled="busy" @click="emit('close')">取消</button>
      <button class="primary" :disabled="!preview || busy" @click="commit">
        <Download v-if="exporting" :size="16" /><Sparkles v-else :size="16" />{{
          exporting ? '选择导出文件夹' : '生成到资源库'
        }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.role-skill {
  width: min(960px, 95vw);
  overflow-wrap: anywhere;
}
.lib-form {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 12px;
  margin-bottom: 14px;
}
.lib-form label {
  flex: 1 1 168px;
}
.lib-form label + label {
  flex-grow: 2;
}
.role-params.lib-form {
  display: block;
  margin-bottom: 12px;
}
.parameter-row {
  display: grid;
  gap: 6px;
  margin-top: 10px;
  font-size: 14px;
}
.package-body {
  display: grid;
  grid-template-columns: minmax(185px, 28%) minmax(0, 1fr);
  height: min(46vh, 500px);
  border: 1px solid var(--border);
  border-radius: var(--radius-field);
}
.package-info {
  min-height: 36px;
}
.item-list {
  padding: 10px;
  border-right: 1px solid var(--border);
  gap: 6px;
}
.item-list button {
  justify-content: start;
  white-space: normal;
  text-align: left;
  line-height: 1.5;
}
.item-list svg {
  flex: none;
}
.package-content {
  user-select: text;
  padding: 18px;
}
.package-content :deep(button[data-entry]) {
  display: inline;
  white-space: normal;
  text-align: left;
  text-decoration: underline;
}
.package-content pre {
  margin: 0;
  white-space: pre-wrap;
  font-size: 13px;
  line-height: 1.7;
}
.package-notes,
.lib-danger {
  margin: 12px 0;
  line-height: 1.7;
  font-size: 14px;
  max-height: 14vh;
}
.package-notes {
  color: var(--normal);
}
@media (max-width: 680px) {
  .role-skill {
    padding: 0 14px;
  }
  .package-body {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(50px, 30%) minmax(0, 1fr);
  }
  .item-list {
    border-right: none;
    border-bottom: 1px solid var(--border);
  }
}
</style>
