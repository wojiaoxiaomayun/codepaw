<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ChevronRight,
  Clock3,
  Folder,
  FolderOpen,
  FolderPlus,
  Star,
  Search,
  X,
  Ellipsis,
  ShieldCheck,
  FilePlus2,
  Pencil,
  Copy,
  FolderInput,
  Trash2,
} from 'lucide-vue-next'
import { byId, folders, folderPath, matches, resourceDocs, type Resource } from './resources'
import { profileKeys, profileValue } from './profile'
import ChoiceMenu from './ChoiceMenu.vue'
import ResourceIcon from './ResourceIcon.vue'

const props = defineProps<{ selected?: string; parent: string }>()
const emit = defineEmits<{
  select: [id: string, reveal?: boolean, keepTree?: boolean]
  action: [action: string, id: string]
  move: [id: string, parent: string]
  parent: [id: string]
}>()
const type = ref('全部'),
  quick = ref(''),
  query = ref('')
const search = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const foldKey = 'codepaw.library.folders.v1'
const builtin = ':builtin',
  root = ':root'
function stringList(raw: string | null) {
  try {
    const ids = JSON.parse(raw || 'null')
    if (Array.isArray(ids)) return ids.filter((i): i is string => typeof i === 'string')
  } catch {}
  return []
}
const folded = ref(
  new Set(localStorage.getItem(foldKey) ? stringList(localStorage.getItem(foldKey)) : [builtin]),
)
watch(folded, () => localStorage.setItem(foldKey, JSON.stringify([...folded.value])), { deep: true })
const recent = computed(() => stringList(profileValue(profileKeys.recent)))
const types = ['全部', '资料', '技能', 'MCP']
const flat = computed(() => !!query.value.trim() || quick.value === '最近')
const docs = computed(() => {
  const result = resourceDocs.value.filter(
    (r) =>
      (type.value === '全部' || type.value === (r.skill ? '技能' : r.mcp ? 'MCP' : '资料')) &&
      (!quick.value || (quick.value === '收藏' ? r.favorite : recent.value.includes(r.id))) &&
      (!query.value.trim() || matches(r, query.value)),
  )
  return result.sort((a, b) =>
    quick.value === '最近'
      ? recent.value.indexOf(a.id) - recent.value.indexOf(b.id)
      : a.name.localeCompare(b.name, 'zh-CN'),
  )
})
type Row = { id: string; name: string; depth: number; item?: Resource; group?: boolean; count?: number }
const rows = computed(() => {
  const out: Row[] = []
  function doc(r: Resource, depth = 0) {
    out.push({ id: r.id, name: r.name, depth, item: r })
  }
  if (flat.value) {
    docs.value.forEach((r) => doc(r))
    return out
  }
  const children = new Map<string, Resource[]>()
  const files = new Map<string, Resource[]>()
  const add = (map: Map<string, Resource[]>, key: string, r: Resource) => {
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(r)
  }
  for (const folder of [...folders.value].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')))
    add(children, folder.parent, folder)
  for (const r of docs.value) add(files, r.builtin ? builtin : r.parent || root, r)
  function branch(id: string, name: string, depth: number, visible: boolean, item?: Resource) {
    const start = out.length
    const group: Row = { id, name, depth, group: true, item }
    if (visible) out.push(group)
    const open = visible && !folded.value.has(id)
    const direct = files.get(id) || []
    let count = direct.length
    for (const child of children.get(id) || []) count += branch(child.id, child.name, depth + 1, open, child)
    if (open) for (const r of direct) doc(r, depth + 1)
    group.count = count
    if (!count && visible && (quick.value || type.value !== '全部')) out.splice(start)
    return count
  }
  for (const f of children.get('') || []) branch(f.id, f.name, 0, true, f)
  if (files.has(root) || folders.value.length) branch(root, '未分组', 0, true)
  if (files.has(builtin)) branch(builtin, '内置资源', 0, true)
  return out
})
const target = ref('')
function toggle(row: Row) {
  if (!row.group) {
    emit('select', row.id)
    return
  }
  if (row.id !== builtin) emit('parent', row.item?.id || '')
  if (folded.value.has(row.id)) folded.value.delete(row.id)
  else folded.value.add(row.id)
}
function reveal(id: string) {
  const r = byId(id)
  if (!r) return
  if (!docs.value.some((item) => item.id === id)) clear()
  if (r.kind === '分组') folded.value.delete(id)
  let parent = r.builtin ? builtin : r.parent || root
  while (parent) {
    folded.value.delete(parent)
    parent = byId(parent)?.parent || ''
  }
  nextTick(() => list.value?.querySelector('.node.selected')?.scrollIntoView({ block: 'nearest' }))
}
let beforeSearch = ''
watch(query, (v, old) => {
  if (v.trim() && !old.trim()) beforeSearch = props.selected || ''
  if (
    !v.trim() &&
    old.trim() &&
    beforeSearch &&
    docs.value.some((r) => r.id === beforeSearch) &&
    beforeSearch !== props.selected
  )
    emit('select', beforeSearch, false, true)
})
function filter(next: string, shortcut = false) {
  if (shortcut) quick.value = quick.value === next ? '' : next
  else type.value = next
  if (!docs.value.some((r) => r.id === props.selected))
    emit('select', docs.value.find((r) => !r.builtin)?.id || '', false, true)
}
function clear() {
  beforeSearch = ''
  query.value = ''
  type.value = '全部'
  quick.value = ''
}
function escapeSearch(e: KeyboardEvent) {
  if (query.value) {
    e.stopPropagation()
    clearSearch()
  }
}
function clearSearch() {
  query.value = ''
  focusSearch()
}
function showAll() {
  const previous = beforeSearch
  clear()
  const prior = docs.value.find((r) => r.id === previous)
  emit('select', prior?.id || docs.value.find((r) => !r.builtin)?.id || '', false, true)
}
function focusSearch() {
  search.value?.focus()
  search.value?.select()
}
defineExpose({ reveal, clear, focusSearch })
const mime = 'application/codepaw-resource'
function drop(e: DragEvent, row: Row) {
  target.value = ''
  const id = e.dataTransfer?.getData(mime)
  if (row.group && row.id !== builtin && id) emit('move', id, row.item?.id || '')
}
function actions(row: Row) {
  const r = row.item!
  return [
    ...(row.group
      ? [
          { value: 'new', label: '新建资料', icon: FilePlus2 },
          { value: 'folder', label: '新建子分组', icon: FolderPlus },
        ]
      : []),
    { value: 'rename', label: '重命名', icon: Pencil },
    ...(!r.mcp?.locked && !r.mcp?.source && !row.group
      ? [{ value: 'copy', label: '复制为新资源', icon: Copy }]
      : []),
    { value: 'move', label: '移动到', icon: FolderInput },
    { value: 'delete', label: row.group ? '删除空分组' : '删除资源', icon: Trash2, caution: true },
  ]
}
function menu(e: Event) {
  const row = (e.currentTarget as HTMLElement).closest('.node')
  row?.querySelector<HTMLButtonElement>('.node-menu')?.click()
}
function key(e: KeyboardEvent, row: Row, i: number) {
  if (e.key === 'F2' && row.item && !row.item.builtin) emit('action', 'rename', row.id)
  else if (
    (e.key === 'ArrowRight' && folded.value.has(row.id)) ||
    (e.key === 'ArrowLeft' && !folded.value.has(row.id) && row.group)
  )
    toggle(row)
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
    list.value?.querySelectorAll<HTMLElement>('.node-main')[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  else return
  e.preventDefault()
}
</script>
<template>
  <div class="library-tree">
    <label class="searchbar row"
      ><Search /><input
        ref="search"
        v-model="query"
        placeholder="搜索名称、标签或正文"
        aria-label="搜索资源"
        @keydown.esc="escapeSearch"
      />
      <button v-if="query" class="icon" aria-label="清空搜索" @click="clearSearch"><X /></button>
    </label>
    <div class="types" role="group" aria-label="资源类型">
      <button
        v-for="t in types"
        :key="t"
        class="plain group-row"
        :aria-pressed="type === t"
        @click="filter(t)"
      >
        {{ t }}
      </button>
    </div>
    <div class="row shortcuts">
      <button class="plain" :aria-pressed="quick === '收藏'" @click="filter('收藏', true)">
        <Star :size="15" />收藏
      </button>
      <button class="plain" :aria-pressed="quick === '最近'" @click="filter('最近', true)">
        <Clock3 :size="15" />最近使用
      </button>
    </div>
    <div class="row tree-caption">
      <span>{{ query.trim() ? '搜索结果' : quick || '我的资源' }}</span><small>{{ docs.length }}</small>
      <button class="icon ml" title="新建分组" @click="emit('action', 'folder', '')"><FolderPlus /></button>
    </div>
    <div class="nodes scroll" ref="list" @dragend="target = ''">
      <div
        v-for="(row, i) in rows"
        :key="row.id"
        class="node"
        :class="{ selected: !row.group && row.id === selected, drop: target === row.id }"
        @contextmenu.prevent="menu"
        @dragover.prevent="row.group && row.id !== builtin && (target = row.id)"
        @dragleave="target = ''"
        @drop.prevent="drop($event, row)"
      >
        <button
          type="button"
          class="node-main"
          :class="{ 'folder-row': row.group, 'doc-row': !row.group, current: row.group && row.id === parent }"
          :style="{ paddingLeft: 8 + Math.min(row.depth, 5) * 14 + (row.group || flat ? 0 : 12) + 'px' }"
          :aria-expanded="row.group ? !folded.has(row.id) : undefined"
          :aria-current="row.id === selected ? 'true' : undefined"
          :title="[row.name, row.item && folderPath(row.item.parent)].filter(Boolean).join(' · ')"
          :draggable="!!row.item && !row.item.builtin"
          @dragstart="row.item && $event.dataTransfer?.setData(mime, row.id)"
          @click="toggle(row)"
          @keydown="key($event, row, i)"
          @keydown.shift.f10.prevent="menu"
        >
          <template v-if="row.group">
            <ChevronRight :class="{ open: !folded.has(row.id) }" :size="13" />
            <ShieldCheck v-if="row.id === builtin" :size="16" />
            <component v-else :is="folded.has(row.id) ? Folder : FolderOpen" class="folder" :size="16" />
          </template>
          <ResourceIcon v-else-if="row.item" :item="row.item" :size="16" />
          <span class="label"
            ><span class="truncate">{{ row.name }}</span>
            <small class="truncate" v-if="flat && row.item">{{
              row.item.builtin ? '内置资源' : folderPath(row.item.parent) || '未分组'
            }}</small>
          </span>
          <small v-if="row.group">{{ row.count }}</small>
          <Star v-if="row.item?.favorite" class="accent" :size="12" fill="currentColor" />
        </button>
        <ChoiceMenu
          v-if="row.item && !row.item.builtin"
          kind="field"
          trigger-class="icon node-menu"
          label="更多操作"
          :caption="row.name"
          value=""
          :options="actions(row)"
          @change="emit('action', $event, row.id)"
          ><Ellipsis :size="16"
        /></ChoiceMenu>
      </div>
      <div v-if="!rows.length" class="none">
        {{
          query.trim()
            ? '没有匹配的资源'
            : quick === '收藏'
              ? '暂无收藏'
              : quick
                ? '还没有最近使用的资源'
                : '暂无' + (type === '全部' ? '资源' : type)
        }}
        <button v-if="query || quick || type !== '全部'" class="plain accent" @click="showAll">
          查看全部
        </button>
      </div>
    </div>
  </div>
</template>
<style scoped>
.library-tree {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 14px 10px 8px;
  gap: 10px;
  border-right: 1px solid var(--border);
  background: var(--side);
}
.library-tree .searchbar {
  width: auto;
  flex: none;
  max-width: none;
  margin: 0 3px;
  gap: 7px;
}
.searchbar input {
  flex: 1;
  min-width: 0;
}
.searchbar .icon {
  width: 22px;
  height: 22px;
}
.types {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}
.types button,
.shortcuts button {
  font-size: 13px;
  padding: 7px 5px;
  gap: 6px;
  color: var(--normal);
}
.types button[aria-pressed='true'],
.shortcuts button[aria-pressed='true'] {
  background: var(--selected);
  color: var(--accent);
  font-weight: 600;
}
.shortcuts {
  gap: 8px;
  padding: 0 2px;
}
.shortcuts button {
  padding: 6px 9px;
}
.tree-caption {
  border-top: 1px solid var(--border);
  padding: 10px 4px 0 10px;
  font-size: 13px;
  color: var(--muted);
  gap: 8px;
}
.tree-caption button {
  width: 26px;
  height: 26px;
}
.nodes {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  overscroll-behavior: contain;
  padding: 3px;
  scroll-padding: 6px;
}
.node {
  display: flex;
  align-items: center;
  gap: 4px;
  border-radius: var(--radius-option);
  padding-right: 3px;
  flex: none;
}
.node.selected {
  background: var(--selected);
}
.node.drop {
  outline: 1px solid var(--accent);
  background: var(--hover);
}
.node-main {
  justify-content: flex-start;
  gap: 7px;
  flex: 1;
  min-width: 0;
  padding: 8px 5px;
  color: var(--normal);
  font-size: var(--type-ui);
  font-weight: 450;
  text-align: left;
  border-radius: var(--radius-option);
  min-height: 35px;
}
.folder-row {
  font-weight: 540;
}
.folder {
  color: var(--accent);
}
.folder-row.current .folder {
  color: var(--text);
}
.node.selected .node-main {
  color: var(--text);
}
.node-main > .open {
  transform: rotate(90deg);
}
.node :deep(button.node-menu) {
  width: 24px;
  height: 26px;
  opacity: 0;
}
.node:hover :deep(button.node-menu),
.node:focus-within :deep(button.node-menu),
.node.selected :deep(button.node-menu),
.node :deep(button.node-menu[aria-expanded='true']) {
  opacity: 1;
}
.label {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.none {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 18px 0;
  color: var(--muted);
  font-size: 13px;
}
</style>
