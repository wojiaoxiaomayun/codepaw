<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Ellipsis,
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
  X,
} from 'lucide-vue-next'
import {
  chooseFolder,
  color,
  groupFilter,
  message,
  nameOf,
  navigate,
  openProjectFolder,
  projectFilter,
  same,
  sections,
  sessions,
  toast,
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
import GroupEditor from './GroupEditor.vue'
import EditorIcon from './EditorIcon.vue'
import { incomplete } from './todos'
import { openInEditor, savedEditors, type ProjectEditor } from './editors'

const emit = defineEmits<{ create: [path: string]; terminal: [path: string, session?: string]; editors: [] }>()
const editor = ref<InstanceType<typeof GroupEditor>>()
const query = ref('')
const filter = computed(() => normalize(query.value.trim()))
const moveButton = ref<HTMLButtonElement>()
const groupMenu = ref<HTMLDivElement>()
const projectList = ref<HTMLDivElement>()
const sessionMenu = ref<string>()
const dragging = ref(''),
  over = ref('')
const menu = ref<HTMLDivElement>(),
  menuProject = ref(''),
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
    const entries = section.paths.filter(
      (p) => !filter.value || matchGroup || normalize(p).includes(filter.value),
    )
    if (filter.value && !entries.length) return []
    return [
      {
        section,
        entries,
        active: entries.reduce((n, p) => n + (byPath.get(normalize(p)) || 0), 0),
      },
    ]
  })
})
const folded = (id: string) => !filter.value && collapsedGroups.value.includes(id)
function fold(id: string, collapsed: boolean) {
  try {
    foldGroup(id, collapsed)
  } catch (e) {
    toast(message(e))
  }
}
function reveal(p: string) {
  if (!rows.value.some((row) => row.entries.some((x) => same(x, p)))) query.value = ''
  const id = owners.value.get(normalize(p))?.id || ungrouped
  if (collapsedGroups.value.includes(id)) fold(id, false)
}
function selectGroup(id: string) {
  navigate(view.value, { group: groupFilter.value === id ? '' : id })
}
function selectProject(path: string) {
  navigate(view.value, {
    project: same(path, projectFilter.value) ? '' : path,
  })
}
function edit(group?: ProjectGroup, first?: string, remove = false) {
  menu.value?.hidePopover()
  editor.value?.open(group, first, remove)
}
function shift(group: ProjectGroup, delta: number) {
  menu.value?.hidePopover()
  try {
    shiftGroup(group.id, delta)
  } catch (e) {
    toast(message(e))
  }
}
function assign(path: string, section: ProjectGroup) {
  menu.value?.hidePopover()
  try {
    if ((owners.value.get(normalize(path))?.id || ungrouped) === section.id) return
    moveProject(path, section.id)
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
let menuScroll = 0
function listScrolled() {
  if (!sessionMenu.value && projectList.value?.scrollTop !== projectScroll) menu.value?.hidePopover()
}
function menuScrolled() {
  if (menu.value?.scrollTop !== menuScroll) closeGroups()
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
  closeGroups()
  await nextTick()
  position(x, y, session ? box : undefined)
}
function position(x: number, y: number, anchor?: DOMRect) {
  const el = menu.value
  if (!el) return
  el.showPopover()
  const left = anchor ? anchor.right - el.offsetWidth : x + 5
  const top = anchor
    ? anchor.bottom + 6 + el.offsetHeight <= innerHeight - 8
      ? anchor.bottom + 6
      : anchor.top - el.offsetHeight - 6
    : y - 4
  place(el, left, top)
  el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
}
function place(el: HTMLElement, left: number, top: number) {
  el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, left)) + 'px'
  el.style.top = Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, top)) + 'px'
  el.scrollTop = 0
}
let leaveTimer: number | undefined
function showGroups(focus = false) {
  clearTimeout(leaveTimer)
  const panel = groupMenu.value
  const parent = menu.value
  const button = moveButton.value
  if (!panel || !button || !parent?.matches(':popover-open')) return
  if (!panel.matches(':popover-open')) {
    menuScroll = parent.scrollTop
    panel.showPopover()
    const box = parent.getBoundingClientRect()
    const right = box.right + 4
    const left = right + panel.offsetWidth <= innerWidth - 8 ? right : box.left - panel.offsetWidth - 4
    place(panel, left, button.getBoundingClientRect().top - 6)
  }
  if (focus) panel.querySelector('button')?.focus()
}
function closeGroups(restoreFocus = false) {
  clearTimeout(leaveTimer)
  const panel = groupMenu.value
  if (!panel?.matches(':popover-open')) return
  const focused = panel.contains(document.activeElement)
  panel.hidePopover()
  if (restoreFocus || focused) moveButton.value?.focus({ preventScroll: true })
}
function leaveGroups() {
  // Allow the pointer to cross the gap between the two menus.
  leaveTimer = window.setTimeout(closeGroups, 220)
}
onBeforeUnmount(() => clearTimeout(leaveTimer))
function openFolder() {
  menu.value?.hidePopover()
  void openProjectFolder(menuProject.value)
}
function openTerminal() {
  menu.value?.hidePopover()
  emit('terminal', menuProject.value, sessionMenu.value)
}
function openProjectView(target: 'git' | 'todos') {
  menu.value?.hidePopover()
  navigate(target, { project: menuProject.value })
}
function launchEditor(app: ProjectEditor) {
  menu.value?.hidePopover()
  void openInEditor(app, menuProject.value)
}
function configureEditors() {
  menu.value?.hidePopover()
  emit('editors')
}
function keys(e: KeyboardEvent) {
  const groupsOpen = groupMenu.value?.matches(':popover-open')
  if (groupsOpen && ['ArrowLeft', 'Escape'].includes(e.key)) {
    e.preventDefault()
    closeGroups(true)
    return
  }
  const panel = groupsOpen ? groupMenu.value : menu.value
  if (!panel || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
  e.preventDefault()
  const choices = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(
    (button) => button.closest('[popover]') === panel,
  )
  const index = choices.indexOf(document.activeElement as HTMLButtonElement)
  const next = e.key === 'ArrowDown' ? index + 1 : index <= 0 ? choices.length - 1 : index - 1
  choices[next % choices.length]?.focus()
}
defineExpose({ reveal, edit, openSessionMenu })
</script>
<template>
  <div class="side-title row">
    项目
    <button class="plain create-group ml" title="新建项目分组" @click="edit()">
      <Plus :size="13" />分组
    </button>
    <button class="icon" title="添加项目文件夹" @click="chooseFolder()"><FolderPlus /></button>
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
      <div v-if="!grouped || !folded(section.id)" class="branch">
        <div v-if="!entries.length && !grouped" class="no-projects">
          选择本地文件夹，或从历史会话中打开项目。
        </div>
        <button
          v-else-if="!entries.length && section.id !== ungrouped"
          class="empty-group"
          @click="edit(section)"
        >
          <Plus :size="13" />添加或拖入项目
        </button>
        <div v-for="p of entries" :key="p" class="project">
          <div
            :class="['project-row row', { picked: same(p, projectFilter), moving: dragging === p }]"
            :draggable="grouped"
            @dragstart="start($event, p)"
            @dragend="end"
            @contextmenu.prevent="actions($event, undefined, p)"
          >
            <button
              class="project-label"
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
      class="project-menu menu-list scroll"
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
        <hr />
        <button @click="openProjectView('git')"><GitBranch />打开 Git</button>
        <button @click="openProjectView('todos')"><ListTodo />打开 Todos</button>
        <hr />
        <button v-for="app in savedEditors" :key="app.path" :title="app.path" @click="launchEditor(app)">
          <EditorIcon :icon="app.icon" :size="16" /><span class="truncate">用 {{ app.name }} 打开</span>
        </button>
        <button @click="configureEditors"><Settings2 />配置编辑器…</button>
        <hr v-if="!sessionMenu" />
        <div v-if="!sessionMenu" class="move-branch" @mouseenter="showGroups()" @mouseleave="leaveGroups">
          <button
            ref="moveButton"
            popovertarget="move-submenu"
            aria-haspopup="menu"
            @click.prevent="showGroups(true)"
            @keydown.right.prevent="showGroups(true)"
          >
            <Layers3 />移动到分组<ChevronRight class="ml" />
          </button>
          <div
            id="move-submenu"
            ref="groupMenu"
            class="move-submenu menu-list scroll"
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
      </template>
    </div>
  </Teleport>
  <GroupEditor ref="editor" />
</template>
<style scoped>
.side-title {
  gap: 5px;
  padding-bottom: 6px;
}
.project-search {
  flex: none;
  margin: 0 3px 9px;
  height: 33px;
  padding: 0 8px;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: 11px;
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
  border-radius: 9px;
}
.bucket-head {
  gap: 0;
  min-height: 34px;
  border-radius: 7px;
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
  font-size: 13.5px;
  font-weight: 600;
}
.total {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--dim);
}
.active {
  font-size: 11px;
  gap: 5px;
  font-weight: 500;
  color: var(--green);
}
.active .dot {
  height: 5px;
  width: 5px;
}
.has-groups .branch {
  margin: 2px 0 3px 13px;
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
.project-menu,
.move-submenu {
  inset: auto;
  position: fixed;
  margin: 0;
  width: 218px;
  max-height: min(350px, 80vh);
  padding: 5px;
  border-radius: 12px;
  border: 1px solid var(--edge);
  background: var(--surface);
  color: var(--normal);
  box-shadow: 0 12px 35px #0004;
  font-size: 13px;
}
.move-branch:has(:popover-open) > button {
  background: var(--hover);
  color: var(--text);
}
.project-menu button {
  width: 100%;
  padding: 8px 10px;
  justify-content: start;
  gap: 10px;
  outline-offset: -2px;
}
.project-menu svg {
  width: 15px;
  height: 15px;
}
.project-menu hr {
  border: 0;
  border-top: 1px solid var(--border);
  margin: 4px;
}
.move-title {
  font-size: 12px;
  color: var(--muted);
  padding: 6px 10px 9px;
}
</style>
