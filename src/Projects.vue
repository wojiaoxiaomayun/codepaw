<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Cloud,
  Ellipsis,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Layers3,
  ListTodo,
  Pencil,
  Plus,
  Search,
  Settings2,
  SquareTerminal,
  Trash2,
  Zap,
  X,
} from 'lucide-vue-next'
import {
  chooseFolder,
  color,
  filterPage,
  groupFilter,
  isTemporary,
  message,
  nameOf,
  navigate,
  openBrowser,
  openProjectFolder,
  projectError,
  projectFilter,
  refreshProjects,
  removeProject,
  same,
  sections,
  sessions,
  toast,
  ungroupedEntries,
  view,
} from './board'
import {
  collapsedGroups,
  foldGroup,
  moveProject,
  normalize,
  owners,
  projectGroups,
  shiftGroup,
  ungrouped,
  type ProjectGroup,
} from './groups'
import { useContextMenu } from './contextMenu'
import { manage } from './projectCommands'
import GroupEditor from './GroupEditor.vue'
import EditorIcon from './EditorIcon.vue'
import { incomplete } from './todos'
import { openInEditor, savedEditors, type ProjectEditor } from './editors'

const emit = defineEmits<{
  create: [path: string]
  terminal: [path: string, session?: string]
  editors: []
}>()
const editor = ref<InstanceType<typeof GroupEditor>>()
const query = ref('')
const filter = computed(() => normalize(query.value.trim()))
const { menu, submenu, trigger, position, showSubmenu, closeSubmenu, leaveSubmenu, menuScrolled, keys } =
  useContextMenu()
const projectList = ref<HTMLDivElement>()
const addButton = ref<HTMLButtonElement>()
const sessionMenu = ref<string>()
const dragging = ref(''),
  over = ref('')
const menuProject = ref(''),
  menuGroup = ref<ProjectGroup>()
const currentGroup = computed(() => owners.value.get(normalize(menuProject.value))?.id || ungrouped)
const grouped = computed(() => projectGroups.value.length > 0)
const rows = computed(() => {
  const byPath = new Map<string, number>()
  for (const s of sessions.value) {
    if (!s.active) continue
    const key = normalize(s.cwd)
    byPath.set(key, (byPath.get(key) || 0) + 1)
  }
  return sections.value.flatMap((section) => {
    const matchGroup = grouped.value && normalize(section.name).includes(filter.value)
    const items = section.id === ungrouped ? ungroupedEntries.value : section.paths
    const entries = items.filter((p) => {
      if (!filter.value || matchGroup) return true
      const label = typeof p === 'string' ? nameOf(p) + ' ' + p : p.name
      return normalize(label).includes(filter.value)
    })
    if (filter.value && !entries.length) return []
    return [
      {
        section,
        entries,
        active: entries.reduce((n, p) => n + (typeof p === 'string' ? byPath.get(normalize(p)) || 0 : 0), 0),
      },
    ]
  })
})
const folded = (id: string) => !filter.value && collapsedGroups.value.includes(id)
async function fold(id: string, collapsed: boolean) {
  try {
    await foldGroup(id, collapsed)
  } catch (e) {
    toast(message(e))
  }
}
function reveal(p: string) {
  if (!rows.value.some((row) => row.entries.some((x) => typeof x === 'string' && same(x, p)))) query.value = ''
  const id = owners.value.get(normalize(p))?.id || ungrouped
  if (collapsedGroups.value.includes(id)) fold(id, false)
}
async function addProject() {
  const path = await chooseFolder()
  if (path) reveal(path)
}
function selectScope(scope: { project?: string; group?: string }) {
  if (view.value === 'tasks' || view.value === 'resources') navigate('all', scope)
  else filterPage(scope)
}
function selectGroup(id: string) {
  selectScope({ group: groupFilter.value === id ? '' : id })
}
function selectProject(path: string) {
  selectScope({
    project: same(path, projectFilter.value) ? '' : path,
  })
}
function edit(group?: ProjectGroup, first?: string, remove = false) {
  menu.value?.hidePopover()
  editor.value?.open(group, first, remove)
}
async function shift(group: ProjectGroup, delta: number) {
  menu.value?.hidePopover()
  try {
    await shiftGroup(group.id, delta)
  } catch (e) {
    toast(message(e))
  }
}
async function assign(path: string, section: ProjectGroup) {
  menu.value?.hidePopover()
  try {
    if ((owners.value.get(normalize(path))?.id || ungrouped) === section.id) return
    await moveProject(path, section.id)
    toast(nameOf(path) + ' 已移至“' + section.name + '”')
  } catch (e) {
    toast(message(e))
  }
}
function start(e: DragEvent, path: string) {
  if (!e.dataTransfer) return
  dragging.value = path
  e.dataTransfer.setData('application/x-codepaw-project', path)
  e.dataTransfer.effectAllowed = 'move'
}
function end() {
  dragging.value = over.value = ''
}
function hover(e: DragEvent, id: string) {
  if (!dragging.value || !e.dataTransfer) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  over.value = id
}
function drop(e: DragEvent, section: ProjectGroup) {
  if (dragging.value && dragging.value === e.dataTransfer?.getData('application/x-codepaw-project')) {
    e.preventDefault()
    assign(dragging.value, section)
  }
  end()
}
function openSessionMenu(e: MouseEvent, path: string, session: string) {
  void actions(e, undefined, path, session)
}
let menuTrigger: HTMLElement | undefined
// Scroll events from revealing the trigger can arrive after its menu opens.
let projectScroll = 0
function listScrolled() {
  if (!sessionMenu.value && projectList.value?.scrollTop !== projectScroll) menu.value?.hidePopover()
}
async function actions(e: MouseEvent, group?: ProjectGroup, path = '', session?: string) {
  if (!menu.value) return
  const trigger = e.currentTarget as HTMLElement
  if (e.type === 'click' && menuTrigger === trigger && menu.value.matches(':popover-open')) {
    menu.value.hidePopover()
    return
  }
  menuTrigger = trigger
  const box = trigger.getBoundingClientRect()
  projectScroll = projectList.value?.scrollTop ?? 0
  const x = e.type === 'contextmenu' ? e.clientX : box.right
  const y = e.type === 'contextmenu' ? e.clientY : box.top
  menuGroup.value = group
  menuProject.value = path
  sessionMenu.value = session
  closeSubmenu()
  await nextTick()
  position(x, y, session ? box : undefined)
}
function openFolder() {
  menu.value?.hidePopover()
  void openProjectFolder(menuProject.value)
}
function openTerminal() {
  menu.value?.hidePopover()
  emit('terminal', menuProject.value, sessionMenu.value)
}
function commandSettings() {
  menu.value?.hidePopover()
  manage(menuProject.value)
}
function openProjectView(target: 'git' | 'todos') {
  menu.value?.hidePopover()
  navigate(target, { project: menuProject.value, fromSession: sessionMenu.value })
}
function launchEditor(app: ProjectEditor) {
  menu.value?.hidePopover()
  void openInEditor(app, menuProject.value)
}
function configureEditors() {
  menu.value?.hidePopover()
  emit('editors')
}
const removal = ref<HTMLDialogElement>()
const target = ref('')
const deleting = ref(false)
const removalError = ref('')
async function askRemove() {
  if (!menuProject.value || sessionMenu.value || deleting.value) return
  target.value = menuProject.value
  removalError.value = ''
  closeSubmenu()
  menu.value?.hidePopover()
  menuTrigger?.closest('.project-row')?.querySelector<HTMLButtonElement>('.project-actions')?.focus()
  await nextTick()
  removal.value?.showModal()
}
async function confirmRemove() {
  if (deleting.value || !target.value) return
  deleting.value = true
  removalError.value = ''
  try {
    const labels = Array.from(projectList.value?.querySelectorAll<HTMLButtonElement>('.project-label') ?? [])
    const index = labels.findIndex((button) => button.dataset.project === target.value)
    const changed = await removeProject(target.value)
    removal.value?.close()
    toast(changed ? '已删除项目。若 Codex 仍显示，请完全退出后重新打开。' : '已从项目列表删除')
    await nextTick()
    const next = labels[index + 1] ?? labels[index - 1] ?? addButton.value
    next?.focus()
  } catch (e) {
    removalError.value = message(e)
  } finally {
    deleting.value = false
  }
}
defineExpose({ reveal, edit, openSessionMenu })
</script>
<template>
  <div class="side-title row">
    项目
    <button class="plain create-group ml" title="新建项目分组" @click="edit()">
      <Plus :size="13" />分组
    </button>
    <button ref="addButton" class="icon" title="添加项目文件夹" @click="addProject">
      <FolderPlus />
    </button>
  </div>
  <div class="project-search row">
    <Search :size="14" />
    <input
      v-model="query"
      placeholder="筛选项目或分组"
      aria-label="筛选项目或分组"
      @keydown.esc.stop="query = ''"
    />
    <button v-if="query" class="icon" title="清空筛选" @click="query = ''"><X /></button>
  </div>
  <div ref="projectList" class="projects scroll" :class="{ 'has-groups': grouped }" @scroll="listScrolled">
    <button v-if="projectError" class="sync-error red" :title="projectError" @click="refreshProjects">
      同步失败，点击重试
    </button>
    <div v-if="!rows.length" class="no-projects">没有匹配的项目</div>
    <section
      class="bucket"
      v-for="{ section, entries, active } in rows"
      :key="section.id"
      :class="{ 'drop-here': over === section.id }"
      @dragover="hover($event, section.id)"
      @drop="drop($event, section)"
      @dragleave="
        (e) => {
          if (
            !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null) &&
            over === section.id
          )
            over = ''
        }
      "
    >
      <div
        v-if="grouped"
        class="bucket-head row"
        :class="{ chosen: groupFilter === section.id }"
        @contextmenu.prevent="section.id !== ungrouped && actions($event, section)"
      >
        <button
          class="icon disclosure"
          :title="folded(section.id) ? '展开分组' : '折叠分组'"
          :aria-expanded="!folded(section.id)"
          :disabled="!!filter"
          @click="fold(section.id, !folded(section.id))"
        >
          <ChevronRight />
        </button>
        <button
          class="bucket-label"
          :title="section.name + ' · ' + entries.length + ' 个项目，' + active + ' 个运行中的会话'"
          :aria-pressed="groupFilter === section.id"
          @click="selectGroup(section.id)"
        >
          <Layers3 :size="15" :style="{ color: section.color }" />
          <span class="truncate">{{ section.name }}</span>
          <span class="total">{{ entries.length }}</span>
          <span v-if="active" class="active row ml" :title="active + ' 个任务运行中'"
            ><i class="dot running" />{{ active }}</span
          >
        </button>
        <button
          v-if="section.id !== ungrouped"
          class="icon more"
          title="分组选项"
          @click="actions($event, section)"
        >
          <Ellipsis />
        </button>
      </div>
      <div v-if="!grouped || !folded(section.id)" class="branch item-list">
        <div v-if="!entries.length && !grouped" class="no-projects">
          点击上方的文件夹按钮添加项目。
        </div>
        <button
          v-else-if="!entries.length && section.id !== ungrouped"
          class="empty-group"
          @click="edit(section)"
        >
          <Plus :size="13" />添加或拖入项目
        </button>
        <div v-for="p of entries" :key="typeof p === 'string' ? p : p.id" class="project">
          <button
            v-if="typeof p !== 'string'"
            class="cloud-project project-label"
            :title="p.name + ' · 在 ChatGPT 中打开'"
            :aria-label="p.name + '，在 ChatGPT 中打开'"
            @click="openBrowser('https://chatgpt.com/g/' + encodeURIComponent(p.id) + '/project')"
          >
            <Cloud :size="16" />
            <span class="truncate">{{ p.name }}</span>
            <ExternalLink class="ml" :size="13" />
          </button>
          <div
            v-else
            :class="['project-row row', { picked: same(p, projectFilter), moving: dragging === p }]"
            :draggable="grouped"
            @dragstart="start($event, p)"
            @dragend="end"
            @contextmenu.prevent="actions($event, undefined, p)"
          >
            <button
              class="project-label"
              :data-project="p"
              :title="p"
              :aria-pressed="same(p, projectFilter)"
              @click="selectProject(p)"
            >
              <Folder :size="16" :style="{ color: color(p) }" fill="currentColor" fill-opacity=".13" />
              <span class="truncate">{{ nameOf(p) }}</span>
              <span
                v-if="view === 'todos' && incomplete.byProject.has(normalize(p))"
                class="count ml"
                title="未完成待办"
                >{{ incomplete.byProject.get(normalize(p)) }}</span
              >
            </button>
            <button class="icon add" title="在此项目中新建会话" @click="emit('create', p)"><Plus /></button>
            <button
              class="icon project-actions"
              title="项目操作"
              aria-haspopup="true"
              popovertarget="project-menu"
              @click.prevent="actions($event, undefined, p)"
            >
              <Ellipsis />
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
  <Teleport defer to=".app">
    <div
      id="project-menu"
      ref="menu"
      class="project-menu context-menu menu-list scroll"
      popover="auto"
      @keydown.stop="keys"
      @scroll="menuScrolled"
    >
      <template v-if="menuGroup">
        <button @click="edit(menuGroup)"><Pencil />编辑分组</button>
        <button :disabled="menuGroup.id === projectGroups[0]?.id" @click="shift(menuGroup, -1)">
          <ArrowUp />上移分组
        </button>
        <button :disabled="menuGroup.id === projectGroups.at(-1)?.id" @click="shift(menuGroup, 1)">
          <ArrowDown />下移分组
        </button>
        <hr />
        <button class="red" @click="edit(menuGroup, undefined, true)"><Trash2 />删除分组</button>
      </template>
      <template v-else>
        <div class="move-title truncate" :title="menuProject">{{ nameOf(menuProject) }}</div>
        <button @click="openFolder"><FolderOpen />在文件夹中打开</button>
        <button @click="openTerminal"><SquareTerminal />在终端中打开</button>
        <template v-if="!isTemporary(menuProject)">
          <button @click="commandSettings"><Zap />快捷指令管理</button>
          <hr />
          <button @click="openProjectView('git')"><GitBranch />打开版本控制</button>
          <button @click="openProjectView('todos')"><ListTodo />打开 Todos</button>
        </template>
        <hr />
        <button v-for="app in savedEditors" :key="app.path" :title="app.path" @click="launchEditor(app)">
          <EditorIcon :icon="app.icon" :size="16" /><span class="truncate">用 {{ app.name }} 打开</span>
        </button>
        <button @click="configureEditors"><Settings2 />配置编辑器…</button>
        <hr v-if="!sessionMenu" />
        <div v-if="!sessionMenu" class="menu-branch" @mouseenter="showSubmenu()" @mouseleave="leaveSubmenu">
          <button
            ref="trigger"
            popovertarget="move-submenu"
            aria-haspopup="menu"
            @click.prevent="showSubmenu(true)"
            @keydown.right.prevent="showSubmenu(true)"
          >
            <Layers3 />移动到分组<ChevronRight class="ml" />
          </button>
          <div
            id="move-submenu"
            ref="submenu"
            class="move-submenu context-menu menu-list scroll"
            popover="auto"
            role="menu"
            aria-label="目标分组"
          >
            <button
              v-for="g in sections"
              :key="g.id"
              role="menuitemradio"
              :aria-checked="currentGroup === g.id"
              @click="assign(menuProject, g)"
            >
              <Layers3 :style="{ color: g.color }" /><span class="truncate">{{ g.name }}</span>
              <Check v-if="currentGroup === g.id" class="accent ml" />
            </button>
            <hr />
            <button role="menuitem" @click="edit(undefined, menuProject)"><Plus />新建分组</button>
          </div>
        </div>
        <template v-if="!sessionMenu && !isTemporary(menuProject)">
          <hr />
          <button class="red" @click="askRemove"><Trash2 />删除项目</button>
        </template>
      </template>
    </div>
    <dialog
      ref="removal"
      class="project-removal"
      aria-labelledby="remove-project-title"
      aria-describedby="remove-project-path remove-project-note"
      @click.self="!deleting && removal?.close()"
      @cancel="deleting && $event.preventDefault()"
    >
      <div class="modal">
        <h3 id="remove-project-title">删除项目“{{ nameOf(target) }}”？</h3>
        <p id="remove-project-path">{{ target }}</p>
        <p id="remove-project-note">
          将从 CodePaw 和本机 Codex 的项目列表中移除。文件和历史会话都会保留。
        </p>
        <p v-if="removalError" role="alert" class="red">{{ removalError }}</p>
        <div class="row">
          <button class="secondary ml" autofocus :disabled="deleting" @click="removal?.close()">取消</button>
          <button class="secondary red" :disabled="deleting" @click="confirmRemove">
            {{ deleting ? '正在删除…' : '确认删除' }}
          </button>
        </div>
      </div>
    </dialog>
  </Teleport>
  <GroupEditor ref="editor" />
</template>
<style scoped>
.sync-error {
  margin-bottom: 8px;
  padding: 6px 8px;
  font-size: 12px;
}
.project-label.cloud-project {
  width: 100%;
  padding-right: 9px;
  justify-content: start;
}
.cloud-project svg {
  color: var(--muted);
  fill: none;
}
.project-menu {
  max-height: min(520px, 100dvh - 16px);
}
.project-removal {
  width: min(430px, 100vw - 24px);
  max-height: calc(100dvh - 24px);
  overflow-wrap: anywhere;
}
.project-removal .modal {
  display: grid;
  gap: 12px;
  color: var(--normal);
  font-size: 13px;
  line-height: 1.6;
}
.project-removal h3 {
  color: var(--text);
}
#remove-project-path {
  padding: 8px 12px;
  border-radius: var(--radius-button);
  background: var(--raised);
  user-select: text;
}
.project-removal .row {
  margin-top: 4px;
}
.side-title {
  gap: 8px;
  padding-bottom: 6px;
}
.project-search {
  flex: none;
  margin: 0 3px 9px;
  height: 33px;
  padding: 0 8px;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: var(--radius-inset);
  color: var(--muted);
}
.project-search:focus-within {
  border-color: var(--accent);
}
.project-search input {
  min-width: 0;
  flex: 1;
  color: var(--text);
  font-size: 12.5px;
}
.project-search input::placeholder {
  color: var(--dim);
}
.project-search .icon {
  width: 19px;
  height: 19px;
}
.project-search .icon svg {
  width: 13px;
}
.create-group {
  font-size: 12px;
  gap: 3px;
  padding: 4px 6px;
}
.has-groups .bucket + .bucket {
  margin-top: 7px;
}
.bucket {
  border-radius: var(--radius-button);
}
.bucket-head {
  gap: var(--item-gap);
  min-height: 34px;
  border-radius: var(--radius-trigger);
  padding: 0 3px;
  color: var(--normal);
}
.bucket-head:hover {
  background: var(--hover);
}
.bucket-head.chosen {
  background: var(--selected);
  color: var(--text);
}
.bucket-head button:hover {
  background: transparent;
}
.bucket-head .icon {
  width: 21px;
  height: 23px;
}
.bucket-head .icon:hover {
  background: var(--edge);
}
.disclosure[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
.bucket-head .icon svg {
  width: 14px;
  height: 14px;
}
.bucket-head .more svg {
  width: 16px;
  height: 16px;
}
.bucket-label {
  flex: 1;
  min-width: 0;
  gap: 7px;
  justify-content: start;
  padding: 6px 4px;
  font-size: var(--type-ui);
  font-weight: 600;
}
.total {
  font-size: var(--type-caption);
  font-variant-numeric: tabular-nums;
  font-weight: 400;
  color: var(--dim);
}
.active {
  font-size: var(--type-caption);
  font-variant-numeric: tabular-nums;
  gap: 5px;
  font-weight: 500;
  color: var(--green);
}
.active .dot {
  height: 5px;
  width: 5px;
}
.has-groups .branch {
  margin: var(--item-gap) 0 0 13px;
  border-left: 1px solid var(--border);
  padding-left: 5px;
}
.has-groups .project-label {
  padding: 6px 3px 6px 9px;
  font-size: 13px;
  gap: 8px;
}
.has-groups .project-label svg {
  width: 14px;
  height: 14px;
}
.project-row[draggable='true']:active {
  cursor: grabbing;
}
.project-row.moving {
  opacity: 0.5;
}
.drop-here {
  outline: 1px dashed var(--accent);
  outline-offset: -1px;
  background: var(--highlight);
}
.empty-group {
  gap: 6px;
  font-size: 12px;
  color: var(--dim);
  padding: 7px 10px;
}
.move-title {
  font-size: 12px;
  color: var(--muted);
  padding: 6px 10px 9px;
}
</style>
