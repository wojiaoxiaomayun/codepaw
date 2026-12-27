<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  BookOpen,
  Cable,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  Folder,
  FolderInput,
  Link2,
  Pencil,
  Plus,
  Star,
  Tag,
  Trash2,
  UserRoundPlus,
  X,
} from 'lucide-vue-next'
import { message, navigate, openBrowser } from './board'
import { byId, expandResources, folderPath, folders, resourceUsages, type Resource } from './resources'
import { resolveParameters, renderParams, kinds, presets } from './parameters'
import { avatarOf, roles } from './roles'
import { copyTable, createMarkdown } from './markdown'
import { probeService, countTools } from './mcp'
import ChoiceMenu from './ChoiceMenu.vue'
import ResourceLinks from './ResourceLinks.vue'
import ResourceTags from './ResourceTags.vue'
import ResourceIcon from './ResourceIcon.vue'
import RoleAvatar from './RoleAvatar.vue'
import SkillActions from './SkillActions.vue'
import SkillDependencies from './SkillDependencies.vue'
import SkillFiles from './SkillFiles.vue'
import McpService from './McpService.vue'
import McpTools from './McpTools.vue'
import InfoHint from './InfoHint.vue'
const props = defineProps<{
  item: Resource
  dirty: boolean
  saving: boolean
  conflict: boolean
  unsafe: boolean
  explicit: boolean
  problem: string
  source: string
  flush: () => Promise<boolean>
}>()
const emit = defineEmits<{
  select: [id: string]
  action: [action: string]
  role: [id: string]
  error: [msg: string]
  accept: []
  rescue: []
  discard: []
}>()
const content = ref<HTMLElement>(),
  name = ref<HTMLInputElement>()
const renaming = ref(!props.item.revision),
  editing = ref(!props.item.revision || !!props.item.skillEdits?.import)
const tags = ref(!props.item.revision)
const label = computed(() => (props.item.skill ? '技能名称' : props.item.mcp ? '服务名称' : '名称'))
const tab = ref('body')
const markdown = createMarkdown()
markdown.disable('image')
const html = computed(() => markdown.render(props.item.text))
const usage = computed(() => resourceUsages(props.item.id))
const roleUsers = computed(() =>
  usage.value
    .filter((u) => u.module === 'roles')
    .map((u) => roles.value.find((r) => r.id === u.id)!)
    .filter(Boolean),
)
const others = computed(() => usage.value.filter((u) => u.module !== 'roles'))
const links = computed(() => props.item.refs.map((id) => byId(id)).filter((r): r is Resource => !!r))
const fileCount = computed(
  () =>
    (props.item.skill?.files?.length || 0) +
    Object.keys(props.item.skillEdits?.add || {}).length -
    (props.item.skillEdits?.remove?.length || 0),
)
const tabs = computed(() => {
  const r = props.item
  const sections = [{ id: 'body', name: r.skill ? '技能指令' : r.mcp ? '服务配置' : '内容' }]
  if (r.skill)
    sections.push(
      { id: 'files', name: '附属文件 ' + fileCount.value },
      { id: 'dependencies', name: '依赖服务 ' + r.refs.length },
    )
  if (r.mcp) sections.push({ id: 'tools', name: '可用工具 ' + (r.mcp.tools?.length || 0) })
  else sections.push({ id: 'context', name: 'AI 上下文' })
  sections.push({ id: 'usage', name: '引用关系 ' + (usage.value.length + links.value.length) })
  return sections
})
const destination = computed(() => [
  { value: '', label: '未分组' },
  ...folders.value.map((f) => ({ value: f.id, label: folderPath(f.id), icon: Folder })),
])
const actions = computed(() => [
  { value: 'rename', label: '重命名', icon: Pencil },
  { value: 'move', label: '移动到', icon: FolderInput },
  ...(!props.item.mcp?.locked && !props.item.mcp?.source
    ? [{ value: 'copy', label: '复制为新资源', icon: Copy }]
    : []),
  { value: 'delete', label: '删除资源', icon: Trash2, caution: true },
])
const status = computed(() =>
  props.conflict
    ? '版本冲突'
    : props.saving
      ? '保存中'
      : props.problem
        ? '未保存'
        : props.explicit
          ? '待确认'
          : props.dirty
            ? '待保存'
            : props.item.revision
              ? '已保存'
              : '草稿',
)
const preview = computed(() => {
  const r = props.item
  try {
    if (r.skill) {
      const { entries, text } = expandResources([r.id], r)
      return { entries, text, parameters: [] }
    }
    const resolved = resolveParameters({ refs: [r.id], text: '' }, {}, false, r)
    return {
      entries: resolved.entries,
      text: resolved.context,
      parameters: resolved.fields.map((p) => ({
        ...p,
        display: p.preset ? presets.find(([key]) => key === p.preset)?.[1] : resolved.labels[p.name],
      })),
    }
  } catch (e) {
    return { entries: [], text: '', parameters: [], error: message(e) }
  }
})
const services = computed(() => preview.value.entries.filter((r) => r.mcp).map((r) => r.name))
function rename() {
  renaming.value = true
  nextTick(() => name.value?.select())
}
defineExpose({ rename })
function edit() {
  editing.value = true
  nextTick(() => content.value?.querySelector<HTMLTextAreaElement>('#resource-body')?.focus())
}
function markdownAction(e: MouseEvent | KeyboardEvent) {
  const target = e.target as HTMLElement
  const button = target.closest<HTMLButtonElement>('.copy-table')
  if (button && e.type === 'click') return void copyTable(button, props.item.text)
  const url = target.closest<HTMLElement>('.web-link')?.dataset.url
  if (url && (e instanceof KeyboardEvent ? !e.repeat : window.getSelection()?.isCollapsed)) {
    e.preventDefault()
    void openBrowser(url)
  }
}
function addField() {
  props.item.fields.push({ name: '', value: '' })
  nextTick(() =>
    content.value?.querySelectorAll<HTMLInputElement>('.field-name')[props.item.fields.length - 1]?.focus(),
  )
}
function switchTab(id: string) {
  tab.value = id
  if (content.value) content.value.scrollTop = 0
}
const checking = ref(false),
  result = ref(''),
  probeError = ref('')
watch(
  () => JSON.stringify(props.item.mcp),
  () => {
    if (!checking.value) result.value = probeError.value = ''
  },
)
async function probe() {
  if (checking.value || !(await props.flush())) return
  const r = byId(props.item.id)
  if (!r) return
  checking.value = true
  result.value = probeError.value = ''
  try {
    const tools = await probeService(r, async () => {
      if (props.dirty || props.item.revision !== r.revision) throw Error('配置已变更，请重新测试')
    })
    result.value = '连接成功，发现 ' + tools.length + ' 个工具'
  } catch (e) {
    probeError.value = message(e)
  } finally {
    checking.value = false
  }
}
async function follow(kind: string, id: string) {
  if (kind === 'resources') return emit('select', id)
  if (!(await props.flush())) return
  if (kind === 'tasks') {
    navigate('tasks')
    window.dispatchEvent(new CustomEvent('codepaw-task', { detail: id }))
  } else {
    navigate('todos', { group: '' })
    await nextTick()
    const row = document.getElementById('todo-' + id)
    row?.querySelector<HTMLElement>('.todo-title')?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'center' })
  }
}
</script>
<template>
  <section class="detail resource-editor">
    <div class="scroll doc-scroll" ref="content">
      <div class="document">
        <div class="row location">
          <ChoiceMenu
            kind="field"
            trigger-class="plain breadcrumb"
            label="所属分组"
            :value="item.parent"
            :options="destination"
            :search-placeholder="destination.length > 5 ? '搜索分组' : undefined"
            @change="item.parent = $event"
          >
            <Folder :size="15" /><span class="truncate">{{ folderPath(item.parent) || '未分组' }}</span
            ><ChevronDown :size="13" />
          </ChoiceMenu>
          <div class="row ml">
            <button
              class="icon"
              :class="{ accent: item.favorite }"
              :aria-pressed="item.favorite"
              title="收藏或取消收藏"
              @click="item.favorite = !item.favorite"
            >
              <Star :fill="item.favorite ? 'currentColor' : 'none'" />
            </button>
            <ChoiceMenu
              v-if="item.revision && !explicit"
              kind="field"
              form
              trigger-class="icon"
              label="资源操作"
              caption="更多"
              value=""
              :options="actions"
              @change="emit('action', $event)"
              ><Ellipsis
            /></ChoiceMenu>
          </div>
        </div>
        <div class="row title-line">
          <span class="type-mark"><ResourceIcon :item="item" :size="23" /></span>
          <input
            v-if="renaming"
            ref="name"
            class="title-input"
            v-model="item.name"
            :aria-label="label"
            :placeholder="label"
            @keydown.enter="!$event.isComposing && name?.blur()"
            @blur="renaming = !item.name.trim()"
          />
          <h1 v-else>
            <button title="重命名" @click="rename">
              <span :title="item.name">{{ item.name }}</span>
            </button>
          </h1>
        </div>
        <input
          v-if="item.skill"
          class="skill-description"
          v-model="item.skill.description"
          aria-label="技能说明"
          placeholder="说明这个技能能做什么、适合何时使用"
        />
        <div class="row meta">
          <span v-if="item.mcp"
            >{{ item.mcp.transport.toUpperCase() }} · {{ item.mcp.global ? '全局启用' : '按需启用' }}</span
          >
          <template v-if="!tags">
            <ResourceTags v-model="item.tags" />
            <button class="plain" @click="tags = true">
              <Tag :size="14" />{{ item.tags ? '编辑标签' : '添加标签' }}
            </button>
          </template>
          <template v-else>
            <div class="tag-edit"><ResourceTags editable v-model="item.tags" /></div>
            <button class="icon" title="完成标签编辑" @click="tags = false"><Check /></button>
          </template>
          <button class="plain usages" v-if="usage.length" @click="switchTab('usage')">
            <RoleAvatar v-for="r of roleUsers.slice(0, 3)" :key="r.id" :avatar="avatarOf(r)" :size="20" />
            {{
              roleUsers.length === usage.length
                ? roleUsers.length + ' 个角色使用中'
                : '被引用 ' + usage.length + ' 次'
            }}
          </button>
          <InfoHint
            v-if="usage.length"
            label="共享资源"
            text="修改会保存到同一份资源，所有引用它的角色、资料、任务和待办都会使用更新后的内容。"
          />
        </div>
        <p v-if="source" class="lib-muted">导入来源 · {{ source }}</p>
        <p v-else-if="item.skillEdits?.import" class="lib-muted">
          {{ item.revision ? '从磁盘重新载入' : '副本来源' }} · {{ item.skill?.dir }}
        </p>
        <nav class="row resource-tabs" aria-label="资源详情">
          <button
            v-for="section in tabs"
            :key="section.id"
            class="plain"
            :class="{ current: section.id === tab }"
            :aria-pressed="tab === section.id"
            @click="switchTab(section.id)"
          >
            {{ section.name }}
          </button>
        </nav>
        <div class="tab-content">
          <div v-if="item.mcp" v-show="tab === 'body'" class="lib-form"><McpService :item="item" /></div>
          <template v-else-if="tab === 'body'">
            <div class="row mode">
              <span class="lib-muted"
                >{{ item.skill ? 'SKILL.md' : 'Markdown' }} · {{ item.text.length }} 字符</span
              >
              <button v-if="editing" class="plain ml" @click="editing = false">
                <BookOpen :size="15" />阅读
              </button>
              <button v-else class="plain ml" @click="edit"><Pencil :size="15" />编辑</button>
            </div>
            <div v-if="editing" class="lib-form body-editor">
              <label class="visually-hidden" for="resource-body">{{
                item.skill ? '技能指令' : '正文'
              }}</label>
              <textarea
                v-if="item.skill"
                id="resource-body"
                v-model="item.text"
                placeholder="写下操作步骤和输出要求"
              />
              <ResourceLinks
                v-else
                v-model="item.refs"
                v-model:text="item.text"
                v-model:params="item.params"
                :exclude="item.id"
                input-id="resource-body"
                :field-values="item.fields.map((f) => f.value)"
                placeholder="写下可复用的内容，输入 {{ 插入参数、@ 引用资料、$ 选择技能。"
                @rename="
                  (name, to) => item.fields.forEach((f) => (f.value = renderParams(f.value, { [name]: to })))
                "
              >
                <button class="plain lib-add" @click="addField"><Plus :size="15" />添加字段</button>
              </ResourceLinks>
              <label v-if="item.environment !== undefined">环境<input v-model="item.environment" /></label>
              <details v-if="item.fields.length" class="lib-section" open>
                <summary>自定义字段 · {{ item.fields.length }}</summary>
                <div v-for="(f, i) of item.fields" :key="i" class="custom-field">
                  <input
                    v-model="f.name"
                    class="field-name"
                    placeholder="字段名"
                    :aria-label="'字段名 ' + (i + 1)"
                  />
                  <input v-model="f.value" placeholder="字段值" :aria-label="'字段值 ' + (i + 1)" />
                  <button class="icon" title="移除字段" @click="item.fields.splice(i, 1)"><X /></button>
                </div>
              </details>
            </div>
            <div v-else>
              <div
                v-if="item.text"
                class="markdown resource-text"
                v-html="html"
                @click="markdownAction"
                @keydown.enter="markdownAction"
                @dblclick="edit"
              />
              <button v-else class="plain" @click="edit"><Plus :size="16" />添加正文</button>
              <div class="lib-form extras" v-if="!item.skill">
                <details class="lib-section" v-if="preview.parameters.length">
                  <summary>输入参数 · {{ preview.parameters.length }}</summary>
                  <div class="row value" v-for="p in preview.parameters" :key="p.name">
                    <strong>{{ p.name }}</strong> {{ kinds[p.kind] }} ·
                    {{ p.display || (p.required ? '必填' : '未设默认值') }}
                  </div>
                </details>
                <details class="lib-section" v-if="item.fields.length || item.environment">
                  <summary>自定义字段</summary>
                  <div v-if="item.environment" class="row value">环境 · {{ item.environment }}</div>
                  <div v-for="(f, i) in item.fields" :key="i" class="row value">
                    <strong>{{ f.name }}</strong
                    >{{ f.value }}
                  </div>
                </details>
                <details class="lib-section" v-if="links.length">
                  <summary>关联资源 · {{ links.length }}</summary>
                  <div class="inline">
                    <button v-for="r in links" :key="r.id" class="lib-chip" @click="emit('select', r.id)">
                      <ResourceIcon :item="r" :size="15" /><span class="truncate">{{ r.name }}</span>
                    </button>
                  </div>
                </details>
              </div>
            </div>
          </template>
          <SkillFiles
            v-if="item.skill && tab === 'files'"
            :item="item"
            :saving="saving"
            @reload="emit('action', 'reload')"
            @error="emit('error', $event)"
          />
          <SkillDependencies v-if="item.skill && tab === 'dependencies'" :item="item" />
          <div v-if="item.mcp && tab === 'tools'" class="lib-form service-tools">
            <div class="row">
              <strong>允许使用的工具</strong
              ><InfoHint
                label="允许使用的工具"
                text="工具范围影响引用此服务的会话、技能和任务。至少保留一个工具，或在会话里关闭服务。"
              />
            </div>
            <McpTools
              v-if="item.mcp.tools?.length"
              :tools="item.mcp.tools"
              label="服务工具范围"
              :value="item.mcp.allowed"
              @change="item.mcp.allowed = $event"
            />
            <span v-else class="lib-muted">尚未检测工具</span>
          </div>
          <div v-if="tab === 'context'" class="context-view">
            <p class="lib-error" v-if="preview.error">{{ preview.error }}</p>
            <span v-else class="lib-muted">{{ preview.text.length }} 字符</span>
            <p v-if="services.length">随引用启用 MCP · {{ services.join('、') }}</p>
            <pre class="lib-preview" v-if="preview.text">{{ preview.text }}</pre>
          </div>
          <div v-if="tab === 'usage'" class="relations">
            <h3>引用的资源 · {{ links.length }}</h3>
            <button v-for="r in links" :key="r.id" class="plain" @click="emit('select', r.id)">
              <ResourceIcon :item="r" :size="16" /><span class="truncate">{{ r.name }}</span
              ><ChevronRight class="ml" :size="15" />
            </button>
            <h3>使用此资源 · {{ usage.length }}</h3>
            <button v-for="r in roleUsers" :key="r.id" class="plain" @click="emit('role', r.id)">
              <RoleAvatar :avatar="avatarOf(r)" /><span class="truncate">{{ r.name }}</span
              ><small class="ml">角色</small><ChevronRight :size="15" />
            </button>
            <button v-for="u in others" :key="u.module + u.id" class="plain" @click="follow(u.module, u.id)">
              <Link2 :size="16" /><span class="truncate">{{ u.name }}</span
              ><small class="ml">{{
                u.module === 'resources' ? '资源' : u.module === 'tasks' ? '任务' : '待办'
              }}</small
              ><ChevronRight :size="15" />
            </button>
          </div>
        </div>
      </div>
    </div>
    <div class="statusbar">
      <div class="lib-error" v-if="problem || conflict || probeError" role="alert">
        {{ conflict ? '另一窗口已修改或删除该资源，请核对后重新载入' : problem || probeError }}
      </div>
      <div v-if="result" class="probe-success" role="status">{{ result }}</div>
      <div class="row foot">
        <span class="lib-muted" role="status">{{ status }}</span>
        <template v-if="explicit || conflict || problem || !item.revision">
          <button class="plain ml" :disabled="saving" @click="emit('discard')">
            {{ conflict ? '载入新版' : !item.revision || explicit ? '取消' : '放弃修改' }}
          </button>
          <button v-if="conflict && !item.mcp && !item.skill" class="secondary" @click="emit('rescue')">
            保留为副本
          </button>
          <button
            v-if="!conflict"
            class="primary"
            :disabled="saving || unsafe || !item.name.trim()"
            @click="emit('accept')"
          >
            {{ problem && !unsafe && !explicit ? '重试' : '保存' }}
          </button>
        </template>
        <template v-else>
          <div class="row bottom-actions ml">
            <template v-if="item.mcp">
              <small>{{ countTools(item.mcp) }}</small>
              <button class="secondary" :disabled="checking" @click="probe">
                <Cable :size="15" />{{ checking ? '正在连接…' : '测试连接' }}
              </button>
              <InfoHint label="测试连接" text="测试会启动服务并读取工具列表。只测试你信任的服务。" />
            </template>
            <button class="plain" @click="emit('action', 'role')">
              <UserRoundPlus :size="15" />添加到角色
            </button>
            <SkillActions :item="item" :before-use="flush" />
          </div>
        </template>
      </div>
    </div>
  </section>
</template>
<style scoped>
.detail {
  container: detail / inline-size;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
.doc-scroll {
  flex: 1;
  min-height: 0;
  scroll-padding: 16px;
}
.document {
  max-width: 1020px;
  margin: auto;
  padding: 18px clamp(18px, 4cqw, 46px) 42px;
}
.location {
  justify-content: space-between;
  gap: 10px;
}
.location :deep(.breadcrumb) {
  justify-content: start;
  min-width: 0;
  max-width: 75%;
  gap: 6px;
}
.title-line {
  gap: 12px;
  margin-top: 14px;
}
.type-mark {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: var(--radius-card);
  background: var(--raised);
  flex: none;
}
h1 {
  margin: 0;
  min-width: 0;
  flex: 1;
}
.title-input,
h1 button {
  width: 100%;
  padding: 5px 7px;
  justify-content: start;
  font-size: var(--type-page);
  line-height: 1.3;
  font-weight: 620;
  letter-spacing: normal;
  white-space: normal;
  text-align: left;
  overflow-wrap: anywhere;
  color: var(--text);
  border: 1px solid transparent;
  border-radius: var(--radius-field);
}
h1 button span {
  display: -webkit-box;
  text-wrap: balance;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.title-input:hover,
.skill-description:hover {
  background: var(--hover);
}
.title-input:focus,
.skill-description:focus {
  background: var(--side);
  border-color: var(--accent);
}
.skill-description {
  display: block;
  width: 100%;
  font-size: 15px;
  color: var(--normal);
  border: 1px solid transparent;
  border-radius: var(--radius-field);
  margin-top: 8px;
  padding: 7px;
}
.meta {
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  color: var(--muted);
  font-size: 13px;
}
.usages {
  margin-left: auto;
}
.tag-edit {
  min-width: 0;
  flex: 1 1 160px;
}
.tag-edit :deep(label),
.visually-hidden {
  position: absolute;
  clip-path: inset(50%);
  width: 1px;
  height: 1px;
  overflow: hidden;
}
.tag-edit :deep(.resource-tags) {
  padding: 3px 8px;
}
.resource-tabs {
  flex-wrap: wrap;
  gap: 8px;
  margin: 22px 0 18px;
  padding-bottom: 9px;
  border-bottom: 1px solid var(--border);
}
.resource-tabs button {
  padding: 7px 10px;
  font-size: var(--type-ui);
  font-weight: 500;
}
.resource-tabs .current {
  color: var(--accent);
  background: var(--selected);
}
.tab-content {
  font-size: 14px;
  line-height: 1.65;
  color: var(--normal);
}
.mode {
  margin-bottom: 12px;
}
.resource-text,
.body-editor :deep(textarea#resource-body) {
  font-size: var(--type-reading);
  line-height: 1.8;
}
.resource-text {
  user-select: text;
  color: var(--text);
}
.resource-text :deep(pre) {
  white-space: pre;
  overflow: auto;
}
.body-editor :deep(.instructions) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.body-editor :deep(textarea#resource-body) {
  display: block;
  resize: vertical;
  min-height: clamp(180px, 30vh, 440px);
  field-sizing: content;
  max-height: 65vh;
  padding: 14px;
}
.body-editor :deep(.inline) {
  gap: 8px;
}
.custom-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto;
  gap: 8px;
  align-items: center;
  margin: 8px 0;
}
.extras {
  margin-top: 24px;
}
.value {
  padding: 5px 4px;
  flex-wrap: wrap;
}
.relations {
  display: grid;
  gap: 6px;
  grid-template-columns: minmax(0, 1fr);
}
.relations button {
  justify-content: start;
  color: var(--normal);
  gap: 10px;
  font-size: 14px;
  padding: 9px;
}
.relations h3 {
  font-size: 14px;
  margin: 12px 0 4px;
}
.context-view pre {
  white-space: pre-wrap;
  max-height: none;
  user-select: text;
}
.service-tools :deep(.tool-scroll) {
  max-height: none;
}
.statusbar {
  position: relative;
  border-top: 1px solid var(--border);
  padding: 12px clamp(14px, 3cqw, 32px);
  max-height: 42%;
  overflow: auto;
}
.foot,
.bottom-actions {
  flex-wrap: wrap;
  gap: 8px;
}
.bottom-actions {
  justify-content: end;
}
.bottom-actions :deep(.skill-tools) {
  margin: 0;
}
.bottom-actions :deep(.skill-tools > .primary) {
  order: 1;
}
.lib-error,
.probe-success {
  margin-bottom: 8px;
  font-size: 13px;
}
.probe-success {
  color: var(--green);
}
@container detail (max-width:530px) {
  .resource-text,
  .body-editor :deep(textarea#resource-body) {
    font-size: var(--type-item);
  }
  .document {
    padding: 12px 14px 28px;
  }
  .title-input,
  h1 button {
    font-size: 21px;
  }
  .resource-tabs {
    margin: 14px 0 10px;
    gap: 6px;
  }
  .resource-tabs button {
    padding: 7px;
    font-size: 13px;
  }
  .tab-content :deep(.pair) {
    grid-template-columns: minmax(0, 1fr);
  }
  .statusbar {
    padding: 10px 12px;
  }
  .foot {
    row-gap: 4px;
  }
}
</style>
