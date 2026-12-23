<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  Boxes,
  ChevronRight,
  Folder,
  FolderPlus,
  FileText,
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
  ShieldCheck,
  Clock3,
} from 'lucide-vue-next'
import { message, toast } from './board'
import { collection, writeStore } from './store'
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
import ResourceTags from './ResourceTags.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import { createMarkdown } from './markdown'
const group = ref('')
const query = ref('')
const selected = ref('')
const editor = ref<HTMLDialogElement>()
const draft = ref<Resource>(blankResource())
const saving = ref(false)
const problem = ref('')
const secret = ref('')
const confirmDelete = ref('')
const markdown = createMarkdown()
markdown.disable('image')
const folded = ref(new Set<string>())
const recent = ref<string[]>(readRecent())
function readRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem('codepaw.recentResources') || '[]')
  } catch {
    return []
  }
}
function select(id: string) {
  selected.value = id
  confirmDelete.value = ''
  recent.value = [id, ...recent.value.filter((i) => i !== id)].slice(0, 30)
  try {
    localStorage.setItem('codepaw.recentResources', JSON.stringify(recent.value))
  } catch {}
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
const list = computed(() =>
  resourceDocs.value
    .filter(
      (r) =>
        matches(r, query.value) &&
        (group.value === 'stars'
          ? r.favorite
          : group.value === 'recent'
            ? recent.value.includes(r.id)
            : below(r.parent, group.value)),
    )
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
function clearEditor() {
  secret.value = ''
  editorActive.value = false
}
const showContext = ref(false)
const context = computed(() => {
  const r = editorActive.value ? draft.value : item.value
  if (!r) return ''
  try {
    return expandResources([r.id], r).text
  } catch (e) {
    return message(e)
  }
})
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
const credentialChoices = computed(() => {
  const choices = new Map<string, string>()
  for (const r of resourceDocs.value) {
    if (r.endpoint === draft.value.endpoint && r.credential && !choices.has(r.credential))
      choices.set(r.credential, '沿用 ' + r.name + ' 的凭据')
  }
  return [{ value: '', label: '无绑定' }, ...Array.from(choices, ([value, label]) => ({ value, label }))]
})
function edit(r?: Resource, kind = '资源', duplicate = false) {
  const copy: Resource = r ? JSON.parse(JSON.stringify(r)) : blankResource(folder.value?.id, kind)
  if (duplicate)
    Object.assign(copy, { id: crypto.randomUUID(), revision: '', name: copy.name + ' 副本', credential: '' })
  if (pickedText.value) {
    copy.text = pickedText.value
    copy.name = copy.text
      .split('\n')[0]
      .replace(/^#+\s*/, '')
      .slice(0, 36)
    pickedText.value = ''
  }
  draft.value = copy
  secret.value = ''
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
    [draft.value.text, ...draft.value.fields.map((f) => f.name + ':' + f.value)].join('\n'),
  ),
)
async function save() {
  const r = draft.value
  if (saving.value || !r.name.trim()) return
  saving.value = true
  try {
    expandResources([r.id], r)
    if (suspicious.value) throw Error('检测到可能的密钥，请移出正文和普通字段，改用下方凭据绑定。')
    await writeStore('SaveResource', r, secret.value)
    editor.value?.close()
    changeGroup(r.kind === '分组' ? r.id : r.parent)
    if (r.kind !== '分组') select(r.id)
  } catch (e) {
    problem.value = message(e)
  } finally {
    saving.value = false
    secret.value = ''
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
    await writeStore('SaveResource', { ...r, favorite: !r.favorite }, '')
  } catch (e) {
    toast(message(e))
  }
}
async function move(e: DragEvent, parent: string) {
  const r = byId(e.dataTransfer?.getData('application/codepaw-resource') || '')
  if (!r || r.parent === parent) return
  try {
    await writeStore('SaveResource', { ...r, parent }, '')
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
      <button class="plain" @click="edit(undefined, '分组')"><FolderPlus :size="16" />新建分组</button>
      <button class="primary" @click="edit()"><Plus :size="16" />新建资源</button>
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
          <strong class="truncate">{{ folder?.name || '资源列表' }}</strong><small>{{ list.length }}</small>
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
          @dblclick="edit(r)"
          draggable="true"
          @dragstart="$event.dataTransfer?.setData('application/codepaw-resource', r.id)"
        >
          <FileText :size="17" /><span class="lib-grow"
            ><strong class="truncate">{{ r.name }}</strong
            ><ResourceTags v-if="r.tags" :model-value="r.tags" compact /><small v-else class="truncate">{{
              folderPath(r.parent) || r.text || r.kind
            }}</small></span
          ><Star v-if="r.favorite" :size="13" fill="currentColor" />
        </button>
        <div v-if="!list.length" class="tree-hint">{{ query ? '没有匹配的资源' : '暂无资源' }}</div>
      </section>
      <section v-if="item" :key="item.id" class="detail scroll">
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
            <button class="icon" title="复制为新资源" @click="edit(item, item.kind, true)"><Copy /></button>
            <button class="icon" title="编辑资源" @click="edit(item)"><Pencil /></button>
            <button class="plain lib-danger" title="删除资源" @click="remove(item)">
              <span v-if="confirmDelete === item.id">确认删除</span><Trash2 v-else :size="17" />
            </button>
          </div>
        </div>
        <h1>{{ item.name }}</h1>
        <div class="row resource-meta" v-if="item.tags || item.environment || item.kind !== '资源'">
          <span v-if="item.kind !== '资源'">{{ item.kind }}</span>
          <span v-if="item.environment">{{ item.environment }}</span>
          <ResourceTags :model-value="item.tags" />
        </div>
        <div class="row lib-tabs">
          <button
            :class="['plain', { picked: !showContext }]"
            :aria-pressed="!showContext"
            @click="showContext = false"
          >
            资源详情
          </button>
          <button
            :class="['plain', { picked: showContext }]"
            :aria-pressed="showContext"
            @click="showContext = true"
          >
            <Eye :size="16" />AI 上下文预览
          </button>
        </div>
        <div v-if="showContext" class="context-view">
          <div class="row"><ShieldCheck :size="17" />{{ context.length }} 字符 · 不含凭据</div>
          <pre class="lib-preview">{{ context }}</pre>
        </div>
        <div v-else class="resource-content">
          <div v-if="item.text" class="markdown resource-text" v-html="markdown.render(item.text)"></div>
          <section v-if="item.fields.length">
            <h2>自定义字段</h2>
            <dl class="resource-fields">
              <div v-for="(field, i) in item.fields" :key="i">
                <dt>{{ field.name }}</dt>
                <dd>{{ field.value || '—' }}</dd>
              </div>
            </dl>
          </section>
          <section v-if="item.endpoint">
            <h2 class="row">
              外部来源<span class="row credential"
                ><ShieldCheck :size="16" />{{ item.credential ? '已绑定凭据' : '只读' }}</span
              >
            </h2>
            <p>{{ item.endpoint }}</p>
          </section>
          <section v-if="item.refs.length">
            <h2>关联资源</h2>
            <div class="row linked">
              <button v-for="id in item.refs" :key="id" class="lib-chip" @click="openReference(id)">
                <Link2 :size="16" /><span class="truncate">{{ byId(id)?.name || '引用失效' }}</span>
              </button>
            </div>
          </section>
          <div class="ref-list">
            <FolderTree :size="17" />
            <span>{{
              usedBy.length ? '被引用 · ' + usedBy.join('、') : '在会话、待办或任务中输入 @ 引用这份资源'
            }}</span>
          </div>
        </div>
      </section>
      <div v-else class="lib-empty">
        <Library :size="42" />
        <h3>{{ resourceDocs.length ? '当前范围没有资源' : '保存第一份可复用的资料' }}</h3>
        <p>把常用内容保存一次，之后在会话、待办或任务里输入 @ 就能引用。</p>
        <button class="secondary" @click="edit()"><Plus :size="15" />新建资源</button>
      </div>
    </div>
    <dialog
      ref="editor"
      class="lib-dialog lib-editor resource-editor"
      :class="{ 'folder-editor': draft.kind === '分组' }"
      aria-labelledby="resource-editor-title"
      @close="clearEditor"
      @cancel.prevent="!saving && editor?.close()"
    >
      <div class="row editor-head">
        <h2 id="resource-editor-title">
          {{ draft.revision ? '编辑' : '新建' }}{{ draft.kind === '分组' ? '分组' : '资源' }}
        </h2>
        <button class="icon ml" type="button" title="关闭" :disabled="saving" @click="editor?.close()">
          <X />
        </button>
      </div>
      <form v-if="editorActive" @submit.prevent="save">
        <div class="scroll lib-form editor-body">
          <div :class="draft.kind === '分组' ? 'lib-form' : 'pair resource-name'">
            <label>名称<input v-model="draft.name" autofocus required placeholder="输入名称" /></label>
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
            <div class="lib-label">
              <ResourceTags editable v-model="draft.tags" />
            </div>
            <div class="lib-label">
              <label for="resource-body" class="row body-title">正文<span>Markdown</span></label>
              <div class="instructions">
                <textarea
                  id="resource-body"
                  rows="5"
                  placeholder="写下希望在其他地方复用的内容"
                  v-model="draft.text"
                />
                <div class="inline">
                  <ResourceLinks v-model="draft.refs" :exclude="draft.id" />
                  <button type="button" class="plain lib-add" @click="addField">
                    <Plus :size="16" />添加字段
                  </button>
                </div>
              </div>
            </div>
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
                  <Link2 :size="17" />外部来源<span class="lib-muted" v-if="draft.endpoint">已配置</span
                  ><ChevronRight class="ml" :size="18" />
                </summary>
                <div class="lib-form setting-fields">
                  <label
                    >固定 HTTPS GET 地址<input
                      v-model.trim="draft.endpoint"
                      placeholder="https://example.com/data"
                      @input="draft.credential = ''"
                  /></label>
                  <div v-if="draft.endpoint && credentialChoices.length > 1" class="lib-label">
                    授权凭据
                    <ChoiceMenu
                      kind="field"
                      label="授权凭据"
                      :options="credentialChoices"
                      :value="draft.credential"
                      @change="draft.credential = $event"
                    />
                  </div>
                  <label v-if="draft.endpoint"
                    >新 Authorization 值<input
                      type="password"
                      v-model.trim="secret"
                      autocomplete="new-password"
                      placeholder="留空保留所选绑定"
                  /></label>
                  <small
                    >凭据由 Windows 在本机保护，仅供绑定的地址使用。引用资源时不会自动读取远程数据。</small
                  >
                </div>
              </details>
              <details class="advanced" @toggle="revealSection">
                <summary class="setting">
                  <Eye :size="17" />AI 上下文预览<span class="lib-muted">{{ context.length }} 字符</span
                  ><ChevronRight class="ml" :size="18" />
                </summary>
                <pre class="lib-preview">{{ context }}</pre>
              </details>
            </div>
          </template>
        </div>
        <div class="footbar">
          <div v-if="problem || suspicious" class="lib-error scroll" role="alert">
            {{ problem || '请将密钥移到凭据管理中' }}
          </div>
          <div class="row">
            <button type="button" class="plain ml" :disabled="saving" @click="editor?.close()">取消</button>
            <button class="primary" :disabled="saving || !draft.name.trim()">保存</button>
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
  border-radius: 12px;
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
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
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
.credential,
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
</style>
