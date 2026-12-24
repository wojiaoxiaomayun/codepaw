<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { call } from 'mygo-runtime'
import {
  Boxes,
  Cable,
  ChevronRight,
  Folder,
  FolderPlus,
  FolderInput,
  Sparkles,
  FileText,
  FileJson,
  FolderTree,
  Library,
  Search,
  Pencil,
  Copy,
  Trash2,
  Plus,
  Star,
  Link2,
  X,
  Eye,
  Clock3,
} from 'lucide-vue-next'
import { message, toast } from './board'
import { collection, writeStore } from './store'
import { profileKeys, profileValue, saveProfile } from './profile'
import type { Todo } from './todos'
import {
  folders,
  resourceDocs,
  folderPath,
  byId,
  pickedText,
  matches,
  blankResource,
  expandResources,
  type Resource,
} from './resources'
import ResourceLinks from './ResourceLinks.vue'
import { completeParameters, resolveParameters, renderParams, kinds, presets } from './parameters'
import ResourceTags from './ResourceTags.vue'
import SkillFiles from './SkillFiles.vue'
import SkillActions from './SkillActions.vue'
import CodePawBuiltin from './CodePawBuiltin.vue'
import { appEnabled } from './codepaw'
import SkillImport from './SkillImport.vue'
import McpImport from './McpImport.vue'
import McpService from './McpService.vue'
import SkillDependencies from './SkillDependencies.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import { createMarkdown } from './markdown'
const group = ref('')
const query = ref('')
const selected = ref('')
const editor = ref<HTMLDialogElement>()
const draft = ref<Resource>(blankResource())
const saving = ref(false)
const skillImport = ref(false)
const importJob = ref('')
const importSource = ref('')
function releaseImport() {
  if (importJob.value) void call('Board.ReleaseSkillImport', importJob.value).catch(() => {})
  importJob.value = ''
}
onBeforeUnmount(releaseImport)
function editorClosed() {
  editorActive.value = false
  releaseImport()
}
const problem = ref('')
const confirmDelete = ref('')
const markdown = createMarkdown()
markdown.disable('image')
const folded = ref(new Set<string>())
const recent = computed<string[]>(() => {
  try {
    const ids = JSON.parse(profileValue(profileKeys.recent) || '[]')
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
})
let savingRecent = Promise.resolve()
function select(id: string) {
  selected.value = id
  confirmDelete.value = ''
  savingRecent = savingRecent.then(async () => {
    if (recent.value[0] === id) return
    await saveProfile(profileKeys.recent, [id, ...recent.value.filter((i) => i !== id)].slice(0, 30))
  }).catch((e) => toast('最近资源未能保存 · ' + message(e)))
}
function changeGroup(id: string) {
  group.value = id
  query.value = ''
  selected.value = ''
  confirmDelete.value = ''
}
const tree = computed(() => {
  const rows: { r: Resource; depth: number; branch: boolean }[] = []
  function children(id: string, depth: number) {
    for (const r of folders.value.filter((x) => x.parent === id)) {
      rows.push({ r, depth, branch: folders.value.some((x) => x.parent === r.id) })
      if (!folded.value.has(r.id)) children(r.id, depth + 1)
    }
  }
  children('', 0)
  return rows
})
function below(id: string, parent: string): boolean {
  if (!parent) return true
  while (id) {
    if (id === parent) return true
    id = byId(id)?.parent || ''
  }
  return false
}
const skillsOnly = computed(() => group.value === 'skills')
const mcpOnly = computed(() => group.value === 'mcp')
function copyBuiltin(item: Resource) {
  const draft = blankResource('', 'Skill')
  draft.name = 'codepaw-copy'
  draft.text = item.text
  draft.skill!.description = 'CodePaw 操作说明副本，不包含内置权限'
  edit(draft)
}
const importing = ref<'' | 'global' | 'json'>('')
function imported(id: string) {
  importing.value = ''
  changeGroup('mcp')
  select(id)
}
function openBuiltin(id: string) {
  changeGroup(byId(id)?.skill ? 'skills' : 'mcp')
  select(id)
}
function inScope(r: Resource) {
  if (mcpOnly.value) return r.kind === 'MCP'
  if (skillsOnly.value) return r.kind === 'Skill'
  if (group.value === 'stars') return r.favorite
  if (group.value === 'recent') return recent.value.includes(r.id)
  return below(r.parent, group.value)
}
const list = computed(() =>
  resourceDocs.value
    .filter((r) => inScope(r) && matches(r, query.value))
    .sort((a, b) =>
      group.value === 'recent'
        ? recent.value.indexOf(a.id) - recent.value.indexOf(b.id)
        : Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name),
    ),
)
const item = computed(() => list.value.find((r) => r.id === selected.value) || list.value[0])
const usedBy = computed(() => {
  const id = item.value?.id || ''
  return [
    ...resourceDocs.value.filter((r) => r.refs.includes(id)).map((r) => '资源 · ' + r.name),
    ...collection<{ name: string; refs: string[] }>('tasks')
      .filter((t) => t.refs.includes(id))
      .map((t) => '任务 · ' + t.name),
    ...collection<Todo>('todos')
      .filter((t) => t.resourceIds?.includes(id))
      .map((t) => '待办 · ' + (t.title.slice(0, 32) || t.files?.names.join('、'))),
  ]
})
function openReference(id: string) {
  changeGroup('')
  select(id)
}
const showContext = ref(false)
const preview = computed(() => {
  const r = editorActive.value ? draft.value : item.value
  if (!r) return { text: '', entries: [] }
  try {
    if (!r.skill && !r.mcp && r.kind !== '分组') {
      const resolved = resolveParameters({ refs: [r.id], text: '' }, {}, false, r)
      return {
        entries: resolved.entries,
        text: resolved.context,
        parameters: resolved.fields.map((p) => ({
          ...p,
          display: p.preset ? presets.find(([key]) => key === p.preset)?.[1] : resolved.labels[p.name],
        })),
      }
    }
    return expandResources([r.id], r)
  } catch (e) {
    return { text: message(e), entries: [] }
  }
})
const context = computed(() => preview.value.text)
const services = computed(() => preview.value.entries.filter((r) => r.mcp).map((r) => r.name))
const editorActive = ref(false)
const folder = computed(() => byId(group.value))
const groupChoices = computed(() => [
  { value: '', label: '未分组' },
  ...folders.value
    .filter((f) => !below(f.id, draft.value.id))
    .map((f) => ({
      value: f.id,
      label: folderPath(f.id),
      icon: Folder,
    })),
])
const canSwitch = ref(false)
const emptySkill = computed(() => {
  const r = draft.value
  return !r.name && !r.text && !r.skill?.description && !Object.keys(r.skillEdits?.add || {}).length
})
const alternatives = new Map<string, Resource>()
function changeType(kind: string) {
  if (draft.value.kind === kind || !canSwitch.value) return
  const prior = draft.value
  alternatives.set(prior.kind, prior)
  draft.value = alternatives.get(kind) ?? {
    ...blankResource(prior.parent, kind),
    name: prior.name,
    text: prior.mcp || kind === 'MCP' ? '' : prior.text,
    tags: prior.tags,
  }
  problem.value = ''
}
function useImport(loaded: Resource, job: string, source: string) {
  skillImport.value = false
  const base = editorActive.value ? draft.value : blankResource(folder.value?.id, 'Skill')
  const r = {
    ...base,
    name: loaded.name,
    text: loaded.text,
    skill: loaded.skill,
    skillEdits: loaded.skillEdits,
  }
  importJob.value = job
  importSource.value = source
  if (editorActive.value) draft.value = r
  else edit(r, 'Skill')
}
async function loadSkill(id: string, duplicate = false) {
  if (saving.value) return
  const original = byId(id)
  if (!original) return
  saving.value = true
  problem.value = ''
  try {
    const loaded = await call<Pick<Resource, 'name' | 'text' | 'skill' | 'skillEdits'> | null>(
      'Board.ReadSkill',
      id,
    )
    if (!loaded?.skill) return
    const r = {
      ...original,
      name: loaded.name,
      text: loaded.text,
      skill: loaded.skill,
      skillEdits: loaded.skillEdits,
    }
    if (editorActive.value) draft.value = r
    else edit(r, 'Skill', duplicate)
  } catch (e) {
    if (editorActive.value) problem.value = message(e)
    else toast(message(e))
  } finally {
    saving.value = false
  }
}
function edit(
  r?: Resource,
  kind = skillsOnly.value ? 'Skill' : mcpOnly.value ? 'MCP' : '资源',
  duplicate = false,
) {
  alternatives.clear()
  canSwitch.value = !r && kind !== '分组' && !pickedText.value
  const copy: Resource = r ? JSON.parse(JSON.stringify(r)) : blankResource(folder.value?.id, kind)
  if (duplicate)
    Object.assign(copy, {
      id: crypto.randomUUID(),
      revision: '',
      name: copy.name + (copy.skill ? '-copy' : ' 副本'),
    })
  if (duplicate && copy.mcp) copy.mcp.global = false
  if (pickedText.value) {
    copy.text = pickedText.value
    copy.name = copy.text
      .split('\n')[0]
      .replace(/^#+\s*/, '')
      .slice(0, 36)
    pickedText.value = ''
  }
  draft.value = copy
  problem.value = ''
  editorActive.value = true
  nextTick(() => editor.value?.showModal())
}
function addField() {
  draft.value.fields.push({ name: '', value: '' })
  nextTick(() =>
    editor.value?.querySelectorAll<HTMLInputElement>('.field-name')[draft.value.fields.length - 1]?.focus(),
  )
}
function revealSection(e: Event) {
  const panel = e.currentTarget as HTMLDetailsElement
  if (panel.open && panel.contains(document.activeElement)) panel.scrollIntoView({ block: 'nearest' })
}
const suspicious = computed(() =>
  /(?:api[_-]?key|密码|password|authorization|token|secret)\s*[:=：]\s*\S{4,}/i.test(
    [
      draft.value.text,
      draft.value.skill?.description,
      draft.value.mcp?.url,
      draft.value.mcp?.command,
      ...(draft.value.mcp?.args || []),
      ...draft.value.fields.map((f) => f.name + ':' + f.value),
      ...(draft.value.params || []).map((p) => p.name + ':' + p.value),
    ].join('\n'),
  ),
)
async function save() {
  const r = draft.value
  if (saving.value || !r.name.trim() || suspicious.value) return
  saving.value = true
  try {
    if (!r.skill && !r.mcp && r.kind !== '分组') {
      const text = [r.text, ...r.fields.map((f) => f.value)].join('\n')
      r.params = completeParameters({ text, refs: r.refs, params: r.params }, false, r)
    }
    expandResources([r.id], r)
    await writeStore('SaveResource', r)
    editor.value?.close()
    changeGroup(
      r.kind === '分组'
        ? r.id
        : skillsOnly.value && r.skill
          ? 'skills'
          : mcpOnly.value && r.mcp
            ? 'mcp'
            : r.parent,
    )
    if (r.kind !== '分组') select(r.id)
  } catch (e) {
    problem.value = message(e)
  } finally {
    saving.value = false
  }
}
async function remove(r: Resource) {
  if (confirmDelete.value !== r.id) {
    confirmDelete.value = r.id
    return
  }
  try {
    await writeStore('DeleteResource', r.id, r.revision)
    if (r.kind === '分组') changeGroup(r.parent)
    confirmDelete.value = ''
  } catch (e) {
    toast(message(e))
  }
}
async function favorite(r: Resource) {
  try {
    await writeStore('SaveResource', { ...r, favorite: !r.favorite })
  } catch (e) {
    toast(message(e))
  }
}
async function move(e: DragEvent, parent: string) {
  const r = byId(e.dataTransfer?.getData('application/codepaw-resource') || '')
  if (!r || r.builtin || r.parent === parent) return
  try {
    await writeStore('SaveResource', { ...r, parent })
  } catch (e) {
    toast(message(e))
  }
}
if (pickedText.value) edit()
</script>

<template>
  <section class="library-page resources-page">
    <div class="row page-head">
      <h1>资源库</h1>
      <span class="lib-muted optional">{{ resourceDocs.length }} 项资源</span>
      <label class="searchbar ml"
        ><Search /><input v-model="query" aria-label="搜索资源" placeholder="搜索名称、标签或内容"
      /></label>
      <button v-if="skillsOnly" class="plain" :disabled="saving" @click="skillImport = true">
        <FolderInput :size="16" />导入技能
      </button>
      <div v-else-if="mcpOnly" class="row mcp-import-actions">
        <button class="plain" @click="importing = 'global'"><FolderInput :size="16" />导入全局 MCP</button>
        <button class="plain" @click="importing = 'json'"><FileJson :size="16" />导入 JSON</button>
      </div>
      <button v-else class="plain" @click="edit(undefined, '分组')"><FolderPlus :size="16" />新建分组</button>
      <button class="primary" @click="edit()">
        <Plus :size="16" />{{ skillsOnly ? '新建技能' : mcpOnly ? '新建 MCP' : '新建资源' }}
      </button>
    </div>
    <div class="shelves">
      <section class="tree scroll">
        <button
          class="group-row"
          :class="{ picked: !group }"
          @click="changeGroup('')"
          @dragover.prevent
          @drop="move($event, '')"
        >
          <Boxes />全部资源<span class="ml">{{ resourceDocs.length }}</span>
        </button>
        <button class="group-row" :class="{ picked: group === 'stars' }" @click="changeGroup('stars')">
          <Star />收藏
        </button>
        <button class="group-row" :class="{ picked: group === 'recent' }" @click="changeGroup('recent')">
          <Clock3 />最近使用
        </button>
        <button class="group-row" :class="{ picked: skillsOnly }" @click="changeGroup('skills')">
          <Sparkles />Skills<span class="ml">{{ resourceDocs.filter((r) => r.skill).length }}</span>
        </button>
        <button class="group-row" :class="{ picked: mcpOnly }" @click="changeGroup('mcp')">
          <Cable />MCP 服务<span class="ml">{{ resourceDocs.filter((r) => r.mcp).length }}</span>
        </button>
        <div class="row groups-label">
          分组<button class="icon ml" title="添加分组" @click="edit(undefined, '分组')"><Plus /></button>
        </div>
        <div
          v-for="{ r, depth, branch } of tree"
          :key="r.id"
          class="row group-line"
          @dragover.prevent
          @drop="move($event, r.id)"
        >
          <button
            :class="['group-row', { picked: group === r.id }]"
            :style="{ paddingLeft: 10 + depth * 12 + 'px' }"
            @click="changeGroup(r.id)"
            @dblclick="edit(r)"
            draggable="true"
            @dragstart="$event.dataTransfer?.setData('application/codepaw-resource', r.id)"
          >
            <Folder /><span class="truncate">{{ r.name }}</span>
          </button>
          <button
            class="icon"
            v-if="branch"
            title="展开或收起分组"
            @click="folded.has(r.id) ? folded.delete(r.id) : folded.add(r.id)"
          >
            {{ folded.has(r.id) ? '＋' : '−' }}
          </button>
        </div>
        <small v-if="!tree.length" class="tree-hint">按自己的习惯整理资源</small>
      </section>
      <section class="index scroll">
        <div class="row index-head">
          <strong class="truncate">{{
            folder?.name || (skillsOnly ? '技能列表' : mcpOnly ? 'MCP 服务' : '资源列表')
          }}</strong><small>{{ list.length }}</small>
          <template v-if="folder"
            ><button class="icon ml" title="编辑分组" @click="edit(folder)"><Pencil /></button>
            <button class="plain lib-danger" title="删除空分组" @click="remove(folder)">
              <template v-if="confirmDelete === folder.id">确认</template><Trash2 v-else :size="15" /></button
          ></template>
        </div>
        <button
          v-for="r of list"
          :key="r.id"
          class="doc-row"
          :class="{ picked: r.id === item?.id }"
          @click="select(r.id)"
          @dblclick="!r.builtin && edit(r)"
          :draggable="!r.builtin"
          @dragstart="$event.dataTransfer?.setData('application/codepaw-resource', r.id)"
        >
          <component :is="r.skill ? Sparkles : r.mcp ? Cable : FileText" :size="17" /><span class="lib-grow"
            ><strong class="truncate">{{ r.name }}</strong
            ><small v-if="r.builtin" class="truncate"
              >内置 · {{ r.kind }} · {{ appEnabled ? '按需启用' : '已停用' }}</small
            ><ResourceTags v-else-if="r.tags" :model-value="r.tags" compact /><small
              v-else
              class="truncate"
              >{{
                r.mcp
                  ? r.mcp.transport.toUpperCase() + ' · ' + (r.mcp.global ? '全局启用' : '按需启用')
                  : r.skill?.description || folderPath(r.parent) || r.text || r.kind
              }}</small
            ></span
          ><Star v-if="r.favorite" :size="13" fill="currentColor" />
        </button>
        <div v-if="!list.length" class="tree-hint">
          {{ query ? '没有匹配项' : skillsOnly ? '暂无技能' : mcpOnly ? '暂无服务' : '暂无资源' }}
        </div>
      </section>
      <section v-if="item?.builtin" :key="item.id" class="detail scroll">
        <CodePawBuiltin :item="item" @copy="copyBuiltin(item)" @open="openBuiltin" />
      </section>
      <section v-else-if="item" :key="item.id" class="detail scroll">
        <div class="row actions">
          <span class="row breadcrumb">
            <Folder :size="17" /><span class="truncate" :title="folderPath(item.parent)">{{
              folderPath(item.parent) || '未分组'
            }}</span>
          </span>
          <div class="row ml">
            <button
              class="icon"
              :class="{ accent: item.favorite }"
              :aria-pressed="item.favorite"
              title="收藏或取消收藏"
              @click="favorite(item)"
            >
              <Star :fill="item.favorite ? 'currentColor' : 'none'" />
            </button>
            <button
              v-if="!item.mcp?.source && !item.mcp?.locked"
              class="icon"
              title="复制为新资源"
              @click="item.skill ? loadSkill(item.id, true) : edit(item, item.kind, true)"
            >
              <Copy />
            </button>
            <button class="icon" title="编辑资源" @click="edit(item)"><Pencil /></button>
            <button class="plain lib-danger" title="删除资源" @click="remove(item)">
              <span v-if="confirmDelete === item.id">确认删除</span><Trash2 v-else :size="17" />
            </button>
          </div>
        </div>
        <h1>{{ item.name }}</h1>
        <p v-if="item.skill" class="skill-description">{{ item.skill.description }}</p>
        <div class="row resource-meta" v-if="item.tags || item.environment || item.kind !== '资源'">
          <span v-if="item.skill" class="row accent"><Sparkles :size="15" />按需引用</span>
          <span v-else-if="item.mcp" class="row accent"><Cable :size="15" />MCP 服务</span>
          <span v-else-if="item.kind !== '资源'">{{ item.kind }}</span>
          <span v-if="item.environment">{{ item.environment }}</span>
          <ResourceTags :model-value="item.tags" />
        </div>
        <SkillActions v-if="item.skill" :item="item" />
        <div v-if="!item.mcp" class="row lib-tabs">
          <button
            :class="['plain', { picked: !showContext }]"
            :aria-pressed="!showContext"
            @click="showContext = false"
          >
            {{ item.skill ? '技能详情' : '资源详情' }}
          </button>
          <button
            :class="['plain', { picked: showContext }]"
            :aria-pressed="showContext"
            @click="showContext = true"
          >
            <Eye :size="16" />AI 上下文预览
          </button>
        </div>
        <div v-if="showContext && !item.mcp" class="context-view">
          <div class="row"><Eye :size="17" />{{ context.length }} 字符</div>
          <p v-if="services.length" class="lib-muted">随引用启用 MCP · {{ services.join('、') }}</p>
          <pre class="lib-preview">{{ context }}</pre>
        </div>
        <div v-else class="resource-content">
          <McpService v-if="item.mcp" :item="item" />
          <div v-else-if="item.text" class="markdown resource-text" v-html="markdown.render(item.text)"></div>
          <SkillFiles v-if="item.skill" :item="item" @reload="loadSkill(item.id)" />
          <section v-if="'parameters' in preview && preview.parameters?.length">
            <h2>输入参数</h2>
            <dl class="resource-fields">
              <div v-for="p in preview.parameters" :key="p.name">
                <dt>{{ p.name }}</dt>
                <dd>
                  {{ kinds[p.kind] }} · {{ p.required ? '必填' : '可选'
                  }}{{ p.display ? ' · ' + p.display : '' }}
                </dd>
              </div>
            </dl>
          </section>
          <section v-if="item.fields.length">
            <h2>自定义字段</h2>
            <dl class="resource-fields">
              <div v-for="(field, i) in item.fields" :key="i">
                <dt>{{ field.name }}</dt>
                <dd>{{ field.value || '—' }}</dd>
              </div>
            </dl>
          </section>
          <section v-if="item.refs.length">
            <h2>{{ item.skill ? '依赖的 MCP 服务' : '关联资源' }}</h2>
            <div class="row linked">
              <button v-for="id in item.refs" :key="id" class="lib-chip" @click="openReference(id)">
                <component :is="byId(id)?.mcp ? Cable : byId(id)?.skill ? Sparkles : Link2" :size="16" /><span
                  class="truncate"
                  >{{ byId(id)?.name || '引用失效' }}</span
                >
                <small v-if="item.skill">{{
                  item.mcpTools?.[id]?.length ? item.mcpTools[id].length + ' 个工具' : '默认工具'
                }}</small>
              </button>
            </div>
          </section>
          <div class="ref-list">
            <FolderTree :size="17" />
            <span>{{
              usedBy.length
                ? '被引用 · ' + usedBy.join('、')
                : item.mcp
                  ? '可在 MCP 菜单、技能或任务中启用'
                  : item.skill
                    ? '输入 $ 选择技能'
                    : '输入 @ 引用资源'
            }}</span>
          </div>
        </div>
      </section>
      <div v-else-if="mcpOnly" class="lib-empty">
        <Cable :size="40" />
        <h3>{{ query ? '没有匹配的服务' : '按需使用 MCP 工具' }}</h3>
        <p v-if="!query">从 Codex 或 JSON 导入，也可新建本地或远程服务。</p>
        <button v-if="query" class="secondary" @click="query = ''">清空搜索</button>
        <button v-else class="secondary" @click="importing = 'global'">
          <FolderInput :size="16" />从 Codex 导入
        </button>
      </div>
      <div v-else-if="skillsOnly" class="lib-empty">
        <Sparkles :size="40" />
        <h3>{{ query ? '没有匹配的技能' : '把常用技能存到资源库' }}</h3>
        <p v-if="!query">搜索技能或从 ZIP、文件夹导入，输入 $ 即可引用。</p>
        <button v-if="query" class="secondary" @click="query = ''">清空搜索</button>
        <button v-else class="secondary" :disabled="saving" @click="skillImport = true">
          <FolderInput :size="16" />选择技能来源
        </button>
      </div>
      <div v-else class="lib-empty">
        <Library :size="42" />
        <h3>{{ resourceDocs.length ? '当前范围没有资源' : '保存第一份可复用的资料' }}</h3>
        <p v-if="!resourceDocs.length">在会话、待办或任务中输入 @ 引用资源。</p>
        <button class="secondary" @click="edit()"><Plus :size="15" />新建资源</button>
      </div>
    </div>
    <SkillImport v-if="skillImport" @ready="useImport" @close="skillImport = false" />
    <McpImport
      v-if="importing"
      :json="importing === 'json'"
      :parent="folder?.id || ''"
      @saved="imported"
      @close="importing = ''"
    />
    <dialog
      ref="editor"
      class="lib-dialog lib-editor resource-editor"
      :class="{ 'folder-editor': draft.kind === '分组' }"
      aria-labelledby="resource-editor-title"
      @close="editorClosed"
      @cancel.prevent="!saving && editor?.close()"
    >
      <div class="row editor-head">
        <h2 id="resource-editor-title">
          {{ draft.revision ? '编辑' : '新建'
          }}{{ draft.kind === '分组' ? '分组' : draft.skill ? '技能' : draft.mcp ? 'MCP 服务' : '资源' }}
        </h2>
        <button class="icon ml" type="button" title="关闭" :disabled="saving" @click="editor?.close()">
          <X />
        </button>
      </div>
      <form v-if="editorActive" @submit.prevent="save">
        <div class="scroll lib-form editor-body">
          <div v-if="canSwitch" class="inline type-options" role="group" aria-label="资源类型">
            <button
              type="button"
              :aria-pressed="!draft.skill && !draft.mcp"
              :disabled="saving"
              @click="changeType('资源')"
            >
              <FileText :size="16" />普通资源
            </button>
            <button
              type="button"
              :aria-pressed="!!draft.skill"
              :disabled="saving"
              @click="changeType('Skill')"
            >
              <Sparkles :size="16" />Skill
            </button>
            <button type="button" :aria-pressed="!!draft.mcp" :disabled="saving" @click="changeType('MCP')">
              <Cable :size="16" />MCP 服务
            </button>
            <button
              v-if="draft.skill && !draft.skillEdits?.import"
              class="plain ml"
              type="button"
              :disabled="saving || !emptySkill"
              title="仅可导入到空白技能，避免覆盖草稿"
              @click="skillImport = true"
            >
              <FolderInput :size="16" />导入技能
            </button>
          </div>
          <p v-if="importJob && draft.skill" class="lib-muted">导入来源 · {{ importSource }}</p>
          <p v-else-if="draft.skillEdits?.import" class="lib-muted">
            {{ draft.revision ? '已从磁盘重新载入，请核对后保存。' : '保存后将在资源库创建独立副本。'
            }}{{ draft.skill?.dir }}
          </p>
          <div :class="draft.kind === '分组' ? 'lib-form' : 'pair resource-name'">
            <label
              >{{ draft.skill ? '技能名称' : draft.mcp ? '服务名称' : '名称'
              }}<input
                v-model="draft.name"
                autofocus
                required
                :placeholder="draft.skill ? '中文、小写字母、数字或连字符' : '输入名称'"
            /></label>
            <div class="lib-label">
              所属分组
              <ChoiceMenu
                kind="field"
                label="所属分组"
                :value="draft.parent"
                :options="groupChoices"
                :search-placeholder="groupChoices.length > 5 ? '搜索分组' : undefined"
                @change="draft.parent = $event"
              />
            </div>
          </div>
          <template v-if="draft.kind !== '分组'">
            <label v-if="draft.skill"
              >技能说明<input
                v-model="draft.skill.description"
                required
                placeholder="说明这个技能能做什么、适合何时使用"
            /></label>
            <div class="lib-label">
              <ResourceTags editable v-model="draft.tags" />
            </div>
            <McpService v-if="draft.mcp" :item="draft" editable />
            <template v-else>
              <div class="lib-label">
                <label for="resource-body" class="row body-title"
                  >{{ draft.skill ? '技能指令' : '正文'
                  }}<span>{{ draft.skill ? 'SKILL.md' : 'Markdown' }}</span></label
                >
                <div v-if="draft.skill" class="instructions">
                  <textarea
                    id="resource-body"
                    rows="5"
                    required
                    placeholder="写下操作步骤和输出要求。名称和说明会自动写入文件头。"
                    v-model="draft.text"
                  />
                </div>
                <ResourceLinks
                  v-else
                  v-model="draft.refs"
                  v-model:params="draft.params"
                  :field-values="draft.fields.map((f) => f.value)"
                  @rename="
                    (name, to) =>
                      draft.fields.forEach((f) => (f.value = renderParams(f.value, { [name]: to })))
                  "
                  v-model:text="draft.text"
                  :exclude="draft.id"
                  input-id="resource-body"
                  placeholder="写下可复用的内容，输入 {{ 插入参数、@ 引用资源、$ 选择技能。"
                >
                  <button type="button" class="plain lib-add" @click="addField">
                    <Plus :size="16" />添加字段
                  </button>
                </ResourceLinks>
                <small v-if="!draft.skill && services.length"
                  >随引用启用 MCP · {{ services.join('、') }}</small
                >
              </div>
              <SkillFiles v-if="draft.skill" :item="draft" editable @error="problem = $event" />
              <SkillDependencies v-if="draft.skill" :item="draft" />
              <label v-if="draft.environment !== undefined">环境<input v-model="draft.environment" /></label>
              <div v-if="draft.fields.length" class="lib-label custom-fields">
                自定义字段
                <div v-for="(f, i) in draft.fields" :key="i" class="row">
                  <input
                    class="field-name"
                    v-model="f.name"
                    placeholder="字段名"
                    :aria-label="'字段名 ' + (i + 1)"
                    required
                  />
                  <input v-model="f.value" placeholder="字段值" :aria-label="'字段值 ' + (i + 1)" />
                  <button type="button" title="移除字段" class="icon" @click="draft.fields.splice(i, 1)">
                    <X />
                  </button>
                </div>
              </div>
              <div class="settings-list">
                <details class="advanced" @toggle="revealSection">
                  <summary class="setting">
                    <Eye :size="17" />AI 上下文预览<span class="lib-muted">{{ context.length }} 字符</span
                    ><ChevronRight class="ml" :size="18" />
                  </summary>
                  <pre class="lib-preview">{{ context }}</pre>
                </details>
              </div>
            </template>
          </template>
        </div>
        <div class="footbar">
          <div v-if="problem || suspicious" class="lib-error scroll" role="alert">
            {{ suspicious ? '检测到疑似密码或密钥，请移除后再保存。' : problem }}
          </div>
          <div class="row">
            <button type="button" class="plain ml" :disabled="saving" @click="editor?.close()">取消</button>
            <button class="primary" :disabled="saving || !draft.name.trim() || suspicious">保存</button>
          </div>
        </div>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.resources-page .page-head button {
  font-size: 14px;
}
.type-options button {
  border-radius: var(--radius-button);
  padding: 9px 14px;
  font-size: 14px;
  border: 1px solid var(--border);
}
.mcp-import-actions {
  gap: 8px;
  flex-wrap: wrap;
}
.type-options button[aria-pressed='true'] {
  background: var(--selected);
  border-color: var(--accent);
  color: var(--accent);
}
.type-options button.plain {
  border-color: transparent;
}
.detail .skill-description {
  color: var(--normal);
  margin: 10px 0 0;
  line-height: 1.7;
  font-size: 15px;
}
.detail .lib-tabs {
  flex-wrap: wrap;
  gap: 8px;
}
.resource-meta .row,
.actions .row {
  gap: 8px;
}
.shelves {
  display: grid;
  grid-template-columns: clamp(160px, 18%, 228px) clamp(215px, 27%, 336px) minmax(0, 1fr);
  min-height: 0;
  flex: 1;
  border-top: 1px solid var(--border);
}
.tree,
.index {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-right: 1px solid var(--border);
  padding: 16px 12px;
  background: color-mix(in srgb, var(--side) 48%, transparent);
}
.tree > *,
.index > * {
  flex-shrink: 0;
}
.group-row,
.doc-row {
  width: 100%;
  justify-content: flex-start;
  color: var(--normal);
  padding: 10px 11px;
  text-align: left;
  min-width: 0;
  font-size: 14px;
  gap: 10px;
}
.group-row svg,
.doc-row svg {
  width: 17px;
  height: 17px;
  color: var(--accent);
}
.group-line .group-row {
  width: auto;
  flex: 1;
}
.groups-label,
.index-head {
  padding: 6px 10px;
  color: var(--muted);
  font-size: 14px;
  min-height: 40px;
}
.groups-label {
  border-top: 1px solid var(--border);
  margin-top: 6px;
  padding-top: 12px;
}
.index-head strong {
  color: var(--normal);
  font-size: 15px;
}
.tree-hint {
  display: block;
  padding: 8px 10px;
  color: var(--muted);
  font-size: 13px;
}
.doc-row {
  padding: 14px 12px;
  border-radius: var(--radius-menu);
}
.doc-row strong,
.doc-row small {
  display: block;
}
.doc-row strong {
  font-size: 15px;
  font-weight: 560;
}
.doc-row small {
  margin-top: 6px;
  font-size: 13px;
}
.doc-row.picked strong {
  color: var(--text);
}
.detail {
  padding: 24px 28px;
  overflow-wrap: anywhere;
}
.actions,
.resource-meta,
.linked {
  flex-wrap: wrap;
}
.breadcrumb {
  min-width: 0;
  color: var(--muted);
  flex: 1 1 94px;
}
.actions .icon {
  width: 32px;
  height: 32px;
}
.detail h1 {
  font-size: 24px;
  margin: 14px 0 0;
  line-height: 1.45;
}
.resource-meta {
  gap: 10px;
  margin-top: 12px;
  color: var(--muted);
}
.detail .lib-tabs {
  border-bottom: 1px solid var(--border);
  padding-bottom: 12px;
  margin: 22px 0;
}
.resource-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  color: var(--normal);
  font-size: 15px;
  line-height: 1.75;
}
.resource-content h2 {
  font-size: 16px;
  color: var(--text);
  margin-bottom: 10px;
}
.resource-content .resource-text {
  font-size: 15px;
  line-height: 1.85;
}
.resource-fields {
  overflow-wrap: anywhere;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-menu);
  margin: 0;
  padding: 0 16px;
}
.resource-fields div {
  display: grid;
  grid-template-columns: minmax(72px, 30%) minmax(0, 1fr);
  gap: 16px;
  padding: 12px 0;
}
.resource-fields div + div {
  border-top: 1px solid var(--border);
}
.resource-fields dd {
  margin: 0;
  white-space: pre-wrap;
}
.resource-fields dt,
.ref-list,
.context-view .row {
  font-weight: 400;
  color: var(--muted);
  font-size: 14px;
}
.ref-list {
  border-top: 1px solid var(--border);
  padding: 18px 0;
  display: flex;
  gap: 9px;
}
.ref-list svg {
  margin-top: 4px;
}
.linked button {
  font-size: 14px;
  padding: 7px 10px;
  gap: 8px;
}
.context-view pre,
.resource-editor pre {
  margin-top: 12px;
  font-size: 14px;
  padding: 16px;
}
.context-view pre {
  max-height: none;
}
.resource-editor.folder-editor {
  width: min(500px, 94vw);
}
.resource-editor .resource-name {
  gap: 16px;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
}
.resource-name :deep(.choice-trigger.field) {
  font-size: 15px;
}
.resource-editor .body-title {
  display: flex;
}
.body-title span {
  color: var(--muted);
  font-size: 13px;
}
.custom-fields .row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto;
}
@container (max-width: 820px) {
  .shelves {
    grid-template-columns: clamp(188px, 32%, 232px) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .tree {
    flex-direction: row;
    align-items: center;
    grid-column: span 2;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
  }
  .tree > * {
    width: auto;
  }
  .groups-label {
    margin-top: 0;
    margin-left: 4px;
    padding-top: 6px;
    border-top: 0;
    border-left: 1px solid var(--border);
  }
  .tree .tree-hint {
    display: none;
  }
  .detail {
    padding: 16px 18px;
  }
  .detail h1 {
    font-size: 21px;
  }
  .detail .lib-tabs {
    margin: 16px 0;
  }
  .index {
    padding: 12px 8px;
  }
  .doc-row {
    padding: 11px 9px;
  }
  .doc-row > svg:first-child {
    display: none;
  }
}
@container (max-width: 500px) {
  .shelves {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr);
  }
  .tree {
    grid-column: auto;
  }
  .index {
    flex-direction: row;
    padding: 8px 10px;
    align-items: center;
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
  .index-head {
    padding: 0;
    gap: 8px;
  }
  .index-head:not(:has(button)) {
    display: none;
  }
  .doc-row {
    width: min(190px, 80%);
    padding: 8px 12px;
  }
  .doc-row small {
    margin-top: 3px;
  }
}
</style>
