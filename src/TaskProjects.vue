<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, Folder, Layers3, Search, X } from 'lucide-vue-next'
import { color, nameOf, normalize, projects, sections } from './board'
import { collapsedGroups, ungrouped } from './groups'

const paths = defineModel<string[]>({ required: true })
const query = ref('')
const search = ref<HTMLInputElement>()
const folded = ref(new Set(collapsedGroups.value))
const filter = computed(() => normalize(query.value.trim()))
const selected = computed(() => new Set(paths.value.map(normalize)))
const known = computed(() => new Set(projects.value.map(normalize)))
// A saved grant stays visible and removable if a project leaves the sidebar.
const missing = computed(() => paths.value.filter((p) => !known.value.has(normalize(p))))
const grouped = computed(() => sections.value.length > 1 || !!missing.value.length)
const placeholder = computed(() => (grouped.value ? '搜索分组、项目或路径' : '搜索项目或路径'))
const groups = computed(() => {
  const all = [...sections.value]
  if (missing.value.length)
    all.push({ id: 'missing', name: '已不在项目列表', color: 'var(--muted)', paths: missing.value })
  return all.flatMap((group) => {
    const whole = !filter.value || (grouped.value && normalize(group.name).includes(filter.value))
    const entries = whole ? group.paths : group.paths.filter((p) => normalize(p).includes(filter.value))
    if (!entries.length) return []
    const count = entries.filter((p) => selected.value.has(normalize(p))).length
    const expanded = !grouped.value || !!filter.value || !folded.value.has(group.id)
    return [{ ...group, entries, count, expanded }]
  })
})
function toggleGroup(id: string) {
  if (folded.value.has(id)) folded.value.delete(id)
  else folded.value.add(id)
}
function toggle(entries: string[], event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  const next = new Map(paths.value.map((p) => [normalize(p), p]))
  for (const path of entries) {
    const key = normalize(path)
    if (!checked) next.delete(key)
    else if (!next.has(key)) next.set(key, path)
  }
  paths.value = [...next.values()]
}
function clearSearch() {
  query.value = ''
  search.value?.focus()
}
function escapeSearch(e: KeyboardEvent) {
  if (!query.value || e.isComposing) return
  e.preventDefault()
  clearSearch()
}
</script>

<template>
  <div v-if="known.size || missing.length" class="project-picker">
    <div class="row project-tools">
      <div class="project-search">
        <Search :size="16" />
        <input
          ref="search"
          v-model="query"
          :placeholder="placeholder"
          :aria-label="placeholder"
          @keydown.enter.prevent
          @keydown.esc="escapeSearch"
        />
        <button v-if="query" class="icon" type="button" aria-label="清空项目搜索" @click="clearSearch">
          <X />
        </button>
      </div>
      <span role="status">已选 {{ selected.size }} / {{ known.size + missing.length }}</span>
    </div>
    <div class="project-list item-list scroll" role="group" aria-label="授权项目">
      <div v-for="group in groups" :key="group.id" class="project-group item-list">
        <div v-if="grouped" class="row group-heading">
          <label
            :title="group.entries.length < group.paths.length ? '只勾选或取消匹配的项目' : '勾选或取消整组'"
          >
            <input
              type="checkbox"
              :aria-label="
                group.name + (group.entries.length < group.paths.length ? '的匹配项目' : '全部项目')
              "
              :checked="group.count === group.entries.length"
              :indeterminate="group.count > 0 && group.count < group.entries.length"
              @change="toggle(group.entries, $event)"
            />
          </label>
          <button
            type="button"
            :aria-expanded="group.expanded"
            :title="group.name"
            :disabled="!!filter"
            @click="toggleGroup(group.id)"
          >
            <Layers3 :size="16" :style="{ color: group.color }" />
            <span class="truncate">{{ group.name }}</span>
            <span class="ml"
              >{{ group.entries.length < group.paths.length ? '匹配 ' : '' }}{{ group.count }} /
              {{ group.entries.length }}</span
            >
            <ChevronRight v-if="!filter" :size="16" class="fold" />
          </button>
        </div>
        <template v-if="group.expanded">
          <label v-for="path in group.entries" :key="normalize(path)" class="project-option" :title="path">
            <input
              type="checkbox"
              :checked="selected.has(normalize(path))"
              :aria-label="path"
              @change="toggle([path], $event)"
            />
            <Folder :size="18" :style="{ color: group.id === ungrouped ? color(path) : group.color }" />
            <span class="project-info">
              <span class="truncate">{{ nameOf(path) }}</span>
              <span class="project-path truncate" dir="rtl"
                ><bdi dir="ltr">{{ path }}</bdi></span
              >
            </span>
          </label>
        </template>
      </div>
      <p v-if="!groups.length" class="project-empty">没有匹配的项目</p>
    </div>
  </div>
  <small v-else>暂无可选项目，请先添加项目。</small>
</template>

<style scoped>
.project-picker {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.project-tools {
  gap: 16px;
  flex-wrap: wrap;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.project-search {
  position: relative;
  flex: 1 1 180px;
  min-width: 0;
}
.project-search > svg,
.project-search button {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
}
.project-search > svg {
  left: 12px;
  pointer-events: none;
}
.project-search button {
  right: 6px;
}
.project-search input {
  padding: 8px 40px 8px 36px;
}
.project-list {
  max-height: 280px;
  gap: 8px;
  padding-right: 4px;
  margin-right: -4px;
}
.project-group {
  gap: 8px;
}
@media (min-height: 781px) {
  .project-list:has(.group-heading) {
    max-height: 294px;
  }
}
.group-heading label {
  padding: 9px 10px;
  margin-left: 3px;
  cursor: pointer;
  border-radius: var(--radius-option);
}
.group-heading label:hover {
  background: var(--hover);
}
.group-heading input[type='checkbox']:indeterminate {
  background: var(--accent);
  border-color: var(--accent);
}
.group-heading input:indeterminate::before {
  content: '';
  width: 8px;
  height: 2px;
  background: var(--ink);
}
.group-heading button {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  font-weight: 550;
  outline-offset: -2px;
}
.group-heading button:disabled {
  opacity: 1;
  cursor: default;
}
.group-heading button .ml {
  font-size: 13px;
  font-weight: 400;
  color: var(--muted);
}
.group-heading button[aria-expanded='true'] .fold {
  transform: rotate(90deg);
}
.group-heading ~ .project-option {
  margin-left: 18px;
}
.project-list .project-option {
  grid-template-columns: 16px 18px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-item);
  cursor: pointer;
  background: var(--raised);
}
.project-option:hover {
  background: var(--hover);
}
.project-option:has(:checked) {
  background: var(--highlight);
  border-color: color-mix(in srgb, var(--accent) 48%, transparent);
}
.project-option:has(:checked):hover,
.project-option:has(:focus-visible) {
  border-color: var(--accent);
}
.project-info {
  display: grid;
  min-width: 0;
  gap: 3px;
  color: var(--text);
  font-weight: 550;
  line-height: 21px;
}
.project-path {
  color: var(--muted);
  font-size: 13px;
  line-height: 18px;
  font-weight: 400;
  text-align: left;
}
.project-empty {
  color: var(--muted);
  padding: 20px 0;
  text-align: center;
}
@media (max-height: 780px) {
  .project-list {
    max-height: 208px;
  }
}
</style>
