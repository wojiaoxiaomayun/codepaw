<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import {
  ArrowLeft,
  Cable,
  ChevronDown,
  FileJson,
  FilePlus2,
  Folder,
  FolderInput,
  FolderPlus,
  Library,
  PanelLeft,
  Plus,
  Sparkles,
  X,
  Maximize2,
  Minimize2,
} from 'lucide-vue-next'
import { message, toast } from './board'
import {
  byId,
  blankResource,
  folders,
  folderPath,
  pickedText,
  resourceDocs,
  resourceUsages,
  type Resource,
} from './resources'
import { roleLibrary, openRole } from './roles'
import { profileKeys, profileValue, saveProfile } from './profile'
import { writeStore } from './store'
import { cloneResource, useResourceDraft } from './resourceDraft'
import ResourceTree from './ResourceTree.vue'
import ResourceDetail from './ResourceDetail.vue'
import ResourceRole from './ResourceRole.vue'
import SkillImport from './SkillImport.vue'
import McpImport from './McpImport.vue'
import CodePawBuiltin from './CodePawBuiltin.vue'
import ChoiceMenu from './ChoiceMenu.vue'

const { draft, current, dirty, conflict, problem, unsafe, saving, explicit, load, flush } = useResourceDraft()
const page = ref<HTMLElement>(),
  tree = ref<InstanceType<typeof ResourceTree>>(),
  detail = ref<InstanceType<typeof ResourceDetail>>()
const parent = ref('')
const origin = ref<typeof roleLibrary.value>()
const adding = ref<Resource>()
const focusMode = ref(false),
  drawer = ref(false),
  collapsed = ref(false)
const widthKey = 'codepaw.library.width'
const preferred = ref(Number(localStorage.getItem(widthKey)) || 288)
const width = ref(0)
const narrow = computed(() => width.value < 790)
const visible = computed(() => !focusMode.value && (narrow.value ? drawer.value : !collapsed.value))
const maximum = computed(() => Math.max(244, Math.min(474, width.value - 500)))
const size = computed(() => Math.max(244, Math.min(maximum.value, preferred.value)))
const observer = new ResizeObserver(([entry]) => {
  if (entry.contentRect.width) width.value = entry.contentRect.width
})
onMounted(() => observer.observe(page.value!))
onBeforeUnmount(() => {
  observer.disconnect()
  releaseImport()
})
watch(narrow, () => (drawer.value = false))
let offset = 0
function start(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0) return
  offset = e.clientX - size.value
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function resize(next: number) {
  preferred.value = Math.round(Math.max(244, Math.min(maximum.value, next)))
  localStorage.setItem(widthKey, String(preferred.value))
}
function drag(e: PointerEvent) {
  if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) resize(e.clientX - offset)
}
function toggleTree() {
  if (narrow.value) drawer.value = !drawer.value
  else collapsed.value = !collapsed.value
  if (drawer.value) nextTick(() => tree.value?.focusSearch())
}
function key(e: KeyboardEvent) {
  if (document.querySelector('dialog[open],:popover-open')) return
  if (e.key === 'Escape') {
    if (drawer.value) drawer.value = false
    else if (focusMode.value) focusMode.value = false
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    if (!draft.value) return
    if (explicit.value) void accept()
    else void flush()
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    focusMode.value = false
    collapsed.value = false
    drawer.value = narrow.value
    nextTick(() => tree.value?.focusSearch())
  }
}
const createOptions = [
  { value: '资源', label: '新建资料', icon: FilePlus2 },
  { value: 'Skill', label: '新建技能', icon: Sparkles },
  { value: 'MCP', label: '新建 MCP', icon: Cable },
  { value: '分组', label: '新建分组', icon: FolderPlus },
]
const importOptions = [
  { value: 'skill', label: '导入技能', icon: FolderInput },
  { value: 'global', label: '导入全局 MCP', icon: Cable },
  { value: 'json', label: '导入 JSON', icon: FileJson },
]
const importing = ref(''),
  importSource = ref(''),
  reading = ref(false)
let importJob = ''
function releaseImport() {
  if (importJob) void call('Board.ReleaseSkillImport', importJob).catch(() => {})
  importJob = ''
  importSource.value = ''
}
let recentWrites = Promise.resolve()
function remember(id: string) {
  recentWrites = recentWrites
    .then(async () => {
      const ids: string[] = JSON.parse(profileValue(profileKeys.recent) || '[]')
      if (ids[0] !== id)
        await saveProfile(profileKeys.recent, [id, ...ids.filter((x) => x !== id)].slice(0, 30))
    })
    .catch((e) => toast('最近资源未能保存 · ' + message(e)))
}
const lastKey = 'codepaw.library.selection'
let previous = ''
function display(r?: Resource, confirm = false) {
  load(r, confirm)
  drawer.value = false
  if (!r) {
    focusMode.value = false
    parent.value = ''
    return
  }
  parent.value = r.parent
  if (r.revision) {
    previous = r.id
    localStorage.setItem(lastKey, r.id)
  } else nextTick(() => detail.value?.rename())
}
async function ready() {
  if (reading.value) return false
  const ok = await flush()
  if (!ok) drawer.value = false
  return ok
}
async function select(id: string, reveal = false, keepTree = false) {
  if (draft.value?.id !== id) {
    if (!(await ready())) return
    display(byId(id))
    if (keepTree && narrow.value) drawer.value = true
  }
  if (id) {
    if (draft.value) parent.value = draft.value.parent
    remember(id)
    if (reveal) tree.value?.reveal(id)
    if (!keepTree) drawer.value = false
  }
}
function first() {
  const prior = byId(localStorage.getItem(lastKey) || '')
  return prior && prior.kind !== '分组' ? prior : resourceDocs.value.find((r) => !r.builtin)
}
function discard() {
  releaseImport()
  handoff = ''
  display(current.value || byId(previous) || first())
}
let handoff = ''
async function accept() {
  if (!(await flush(true))) return
  const r = draft.value
  if (!r?.revision) return
  releaseImport()
  if (handoff === r.id) {
    handoff = ''
    openRole({ added: r.id, replace: origin.value?.copy ? origin.value.id : undefined })
    return
  }
  tree.value?.reveal(r.id)
}
watch(
  () => draft.value?.revision,
  (rev, prior) => {
    const item = draft.value
    if (rev && prior === '' && item) {
      previous = item.id
      localStorage.setItem(lastKey, item.id)
      tree.value?.reveal(item.id)
    }
  },
)
watch(
  () => draft.value?.parent,
  (id) => {
    if (id !== undefined) parent.value = id
  },
)
async function create(kind: string, location = parent.value) {
  if (!(await ready())) return
  const target = byId(location)?.kind === '分组' ? location : ''
  if (kind === '分组') return organize('folder', blankResource(target, kind))
  tree.value?.clear()
  display(blankResource(target, kind))
}
async function startImport(mode: string) {
  if (await ready()) {
    drawer.value = false
    importing.value = mode
  }
}
function useImport(item: Resource, job: string, source: string) {
  importing.value = ''
  importJob = job
  importSource.value = source
  display(
    {
      ...blankResource(parent.value, 'Skill'),
      name: item.name,
      text: item.text,
      skill: item.skill,
      skillEdits: item.skillEdits,
    },
    true,
  )
}
function imported(id: string) {
  importing.value = ''
  tree.value?.clear()
  display(byId(id))
  tree.value?.reveal(id)
}
async function copyOrReload(r: Resource, duplicate: boolean, fromRole = false) {
  const copy = cloneResource(r)
  if (copy.skill) {
    reading.value = true
    try {
      const loaded = await call<Resource | null>('Board.ReadSkill', r.id)
      if (!loaded?.skill) return
      Object.assign(copy, {
        name: loaded.name,
        text: loaded.text,
        skill: loaded.skill,
        skillEdits: loaded.skillEdits,
      })
    } catch (e) {
      return toast(message(e))
    } finally {
      reading.value = false
    }
  }
  if (duplicate) {
    copy.id = crypto.randomUUID()
    copy.revision = ''
    copy.name += copy.skill ? '-copy' : ' 副本'
    if (copy.mcp) copy.mcp.global = false
  }
  if (fromRole) handoff = copy.id
  display(copy, true)
}
function copyBuiltin(item: Resource) {
  const r = blankResource('', 'Skill')
  r.name = 'codepaw-copy'
  r.text = item.text
  r.skill!.description = 'CodePaw 操作说明副本，不包含内置权限'
  display(r, true)
}
const modal = ref<HTMLDialogElement>(),
  organizing = ref<Resource>()
const operation = ref(''),
  organizeError = ref(''),
  working = ref(false)
function below(id: string, ancestor: string) {
  while (id) {
    if (id === ancestor) return true
    id = byId(id)?.parent || ''
  }
  return false
}
const locations = computed(() => [
  { value: '', label: '未分组' },
  ...folders.value
    .filter((f) => !below(f.id, organizing.value?.id || ''))
    .map((f) => ({ value: f.id, label: folderPath(f.id), icon: Folder })),
])
function organize(action: string, r: Resource) {
  organizing.value = cloneResource(r)
  operation.value = action
  organizeError.value = ''
  nextTick(() => {
    modal.value?.showModal()
    modal.value?.querySelector('input')?.select()
  })
}
async function commitOrganization() {
  const r = organizing.value
  if (!r || working.value) return
  working.value = true
  try {
    if (operation.value === 'delete') {
      await writeStore('DeleteResource', r.id, r.revision)
      if (parent.value === r.id) parent.value = r.parent
      if (previous === r.id || draft.value?.id === r.id) display(first())
    } else {
      await writeStore('SaveResource', r)
      if (operation.value === 'folder') parent.value = r.id
      tree.value?.reveal(r.id)
    }
    modal.value?.close()
  } catch (e) {
    organizeError.value = message(e)
  } finally {
    working.value = false
  }
}
async function move(id: string, dest: string) {
  if (!(await ready())) return
  const item = byId(id)
  if (!item || item.builtin || item.parent === dest) return
  if (below(dest, id)) return toast('不能移动到自身或其子分组')
  try {
    await writeStore('SaveResource', { ...item, parent: dest })
    tree.value?.reveal(id)
  } catch (e) {
    toast(message(e))
  }
}
async function action(name: string, id: string) {
  if (!(await ready())) return
  const item = byId(id)
  if (name === 'folder') return create('分组', id)
  if (!item || item.builtin) return
  if (name === 'new') return create('资源', id)
  if (name === 'rename' && item.kind !== '分组') {
    await select(id)
    detail.value?.rename()
  } else if (name === 'copy' || name === 'reload') await copyOrReload(item, name === 'copy')
  else if (name === 'role') adding.value = item
  else organize(name, item)
}
async function visitRole(id?: string) {
  if (await ready()) openRole(id ? { id, member: draft.value?.id } : {})
}
onActivated(async () => {
  window.addEventListener('keydown', key)
  const request = roleLibrary.value
  if (!request && !pickedText.value) {
    if (!draft.value) display(first())
    return
  }
  if (!(await ready())) {
    toast('请先处理未保存的资源，再重新打开')
    roleLibrary.value = undefined
    pickedText.value = ''
    return
  }
  roleLibrary.value = undefined
  origin.value = request
  tree.value?.clear()
  if (pickedText.value) {
    const r = blankResource()
    r.text = pickedText.value
    r.name = r.text
      .split('\n')[0]
      .replace(/^#+\s*/, '')
      .slice(0, 36)
    pickedText.value = ''
    display(r, true)
  } else if (request?.create) {
    const r = blankResource()
    handoff = r.id
    display(r, true)
  } else if (request?.id) {
    const original = byId(request.id)
    if (request.copy && original && !original.skill && !original.mcp) await copyOrReload(original, true, true)
    else await select(request.id, true)
  } else display(first())
})
onDeactivated(() => {
  window.removeEventListener('keydown', key)
  drawer.value = focusMode.value = false
  if (!handoff) origin.value = undefined
})
</script>
<template>
  <section ref="page" class="library-page resources-page" :class="{ focused: focusMode, narrow }">
    <header class="row page-head">
      <button v-if="!focusMode" class="icon" title="切换资源树" :aria-expanded="visible" @click="toggleTree">
        <PanelLeft />
      </button>
      <h1>资源库</h1>
      <button v-if="origin" class="plain" @click="visitRole()"><ArrowLeft :size="16" />返回角色</button>
      <div class="ml row library-actions">
        <template v-if="!focusMode">
          <ChoiceMenu
            kind="field"
            form
            trigger-class="plain"
            label="导入"
            caption="选择导入方式"
            value=""
            :options="importOptions"
            @change="startImport"
            ><FolderInput :size="16" />导入<ChevronDown :size="13"
          /></ChoiceMenu>
          <ChoiceMenu
            kind="field"
            form
            trigger-class="primary"
            label="新建"
            caption="选择资源类型"
            value=""
            :options="createOptions"
            @change="create($event)"
            ><Plus :size="16" />新建<ChevronDown :size="13"
          /></ChoiceMenu>
        </template>
        <button
          v-if="draft"
          class="icon"
          :title="focusMode ? '退出全屏' : '全屏编辑'"
          @click="focusMode = !focusMode"
        >
          <Minimize2 v-if="focusMode" /><Maximize2 v-else />
        </button>
      </div>
    </header>
    <div class="shelves">
      <div v-if="visible && narrow" class="shade" @click="drawer = false" />
      <div class="tree" v-show="visible" :style="{ width: size + 'px' }">
        <ResourceTree
          ref="tree"
          :selected="draft?.id"
          :parent="parent"
          @parent="parent = $event"
          @select="select"
          @action="action"
          @move="move"
        />
        <div
          v-if="!narrow"
          class="tree-split"
          tabindex="0"
          role="separator"
          aria-label="调整资源树宽度"
          aria-orientation="vertical"
          :aria-valuenow="size"
          :aria-valuemin="244"
          :aria-valuemax="maximum"
          @pointerdown.prevent="start"
          @pointermove="drag"
          @dblclick="resize(288)"
          @keydown.left.prevent="resize(size - 16)"
          @keydown.right.prevent="resize(size + 16)"
        />
      </div>
      <div class="desk" :inert="(narrow && visible) || reading">
        <section class="detail scroll built-in" v-if="draft?.builtin" :key="draft.id">
          <CodePawBuiltin :item="draft" @copy="copyBuiltin(draft)" @open="select($event, true)" />
        </section>
        <ResourceDetail
          v-else-if="draft"
          ref="detail"
          :key="draft.id"
          :item="draft"
          :dirty="dirty"
          :saving="saving"
          :problem="unsafe ? '检测到疑似密钥，请移除后再保存。' : problem"
          :unsafe="unsafe"
          :conflict="conflict"
          :explicit="explicit"
          :source="importSource"
          :flush="flush"
          @action="action($event, draft.id)"
          @select="select($event, true)"
          @role="visitRole"
          @discard="discard"
          @rescue="copyOrReload(draft, true)"
          @accept="accept"
          @error="problem = $event"
        />
        <div v-else class="lib-empty">
          <Library :size="43" />
          <h3>{{ resourceDocs.length ? '选择资源' : '资源库' }}</h3>
          <button v-if="!visible && resourceDocs.length" class="secondary" @click="toggleTree">
            打开资源树
          </button>
          <button class="primary" @click="create('资源')"><Plus :size="16" />新建资料</button>
        </div>
      </div>
    </div>
    <SkillImport v-if="importing === 'skill'" @ready="useImport" @close="importing = ''" />
    <McpImport
      v-else-if="importing"
      :json="importing === 'json'"
      :parent="parent"
      @saved="imported"
      @close="importing = ''"
    />
    <ResourceRole v-if="adding" :item="adding" @close="adding = undefined" />
    <dialog
      class="lib-dialog organize"
      ref="modal"
      aria-label="整理资源"
      @cancel="working && $event.preventDefault()"
      @close="organizing = undefined"
    >
      <form v-if="organizing" @submit.prevent="commitOrganization">
        <div class="row">
          <h2>
            {{
              operation === 'delete'
                ? '确认删除'
                : operation === 'move'
                  ? '移动到'
                  : operation === 'folder'
                    ? '新建分组'
                    : '重命名分组'
            }}
          </h2>
          <button type="button" class="icon ml" title="关闭" :disabled="working" @click="modal?.close()">
            <X />
          </button>
        </div>
        <div class="lib-form">
          <label v-if="operation === 'folder' || operation === 'rename'"
            >分组名称<input required v-model="organizing.name" autofocus
          /></label>
          <strong v-else>{{ organizing.name }}</strong>
          <ChoiceMenu
            v-if="operation !== 'delete'"
            kind="field"
            label="所属分组"
            :options="locations"
            :value="organizing.parent"
            :search-placeholder="locations.length > 5 ? '搜索分组' : undefined"
            @change="organizing.parent = $event"
          />
          <div v-else-if="resourceUsages(organizing.id).length" class="lib-error">
            仍被引用 ·
            {{
              resourceUsages(organizing.id)
                .map((u) => u.name)
                .join('、')
            }}
          </div>
          <p v-else-if="organizing.skill">技能包和附属文件将一起删除。</p>
          <div v-if="organizeError" class="lib-error" role="alert">{{ organizeError }}</div>
        </div>
        <div class="row footbar">
          <button type="button" class="plain ml" :disabled="working" @click="modal?.close()">取消</button>
          <button :class="operation === 'delete' ? 'secondary lib-danger' : 'primary'" :disabled="working">
            {{ operation === 'delete' ? '确认删除' : '保存' }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.resources-page .page-head {
  flex: none;
  gap: 8px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
}
.library-actions {
  gap: 8px;
}
.resources-page.focused {
  position: fixed;
  inset: 0;
  z-index: 30;
}
.shelves,
.desk {
  display: flex;
  position: relative;
  min-height: 0;
  min-width: 0;
  flex: 1;
}
.desk {
  flex-direction: column;
}
.tree {
  position: relative;
  flex: none;
  min-height: 0;
  max-width: calc(100% - 36px);
}
.tree-split {
  position: absolute;
  right: -4px;
  inset-block: 0;
  width: 9px;
  cursor: ew-resize;
  z-index: 2;
  touch-action: none;
}
.tree-split:hover,
.tree-split:focus-visible {
  background: linear-gradient(90deg, transparent 3px, var(--accent) 3px 5px, transparent 5px);
}
.narrow .tree {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 5;
  box-shadow: var(--shadow);
}
.shade {
  position: absolute;
  inset: 0;
  z-index: 4;
  background: #08071788;
}
.built-in {
  padding: 20px clamp(16px, 3cqw, 40px);
  width: 100%;
  max-width: 970px;
  margin-inline: auto;
}
.organize {
  width: min(460px, 94vw);
  overflow-wrap: anywhere;
}
.organize .footbar {
  margin-top: 24px;
}
.lib-empty {
  flex: 1;
}
@container (max-width:510px) {
  .resources-page .page-head {
    padding: 10px;
  }
  .page-head h1 {
    font-size: 18px;
  }
}
</style>
