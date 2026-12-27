<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  Folder,
  Layers3,
  MessageCircleQuestion,
  Search,
  X,
} from 'lucide-vue-next'
import { color, groupFilter, nameOf, navigate, projectFilter, projects, same, selectedGroup } from './board'
import { normalize } from './groups'
import { lane, todos, queuedTodos, type Todo } from './todos'
import { executeTodo, recoverRuns } from './todoRuns'
import TodoEditor from './TodoEditor.vue'
import TodoCard from './TodoCard.vue'
import TodoQueue from './TodoQueue.vue'

defineEmits<{ new: [cwd: string] }>()
const columns = [
  { id: 'pending', label: '待办', icon: Circle },
  { id: 'running', label: '进行中', icon: CircleDashed },
  { id: 'done', label: '已完成', icon: CircleCheck },
  { id: 'waiting', label: '待回复', icon: MessageCircleQuestion },
] as const
const filters = ['全部', '未完成', '已完成'] as const
const filter = ref<(typeof filters)[number]>('全部')
const query = ref('')
const board = ref<HTMLElement>()
const editor = ref<{ item: Todo; execute?: boolean }>()
const scope = computed(() =>
  projectFilter.value ? 'project:' + normalize(projectFilter.value) : 'group:' + groupFilter.value,
)
const scoped = computed(() => {
  if (projectFilter.value) return todos.value.filter((t) => same(t.cwd, projectFilter.value))
  if (!selectedGroup.value) return todos.value
  const paths = new Set(selectedGroup.value.paths.map(normalize))
  return todos.value.filter((t) => paths.has(normalize(t.cwd)))
})
const done = computed(() => scoped.value.filter((t) => t.done).length)
const emptyGroup = computed(() => selectedGroup.value?.paths.length === 0)
const duplicateNames = computed(() => {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const path of projects.value) {
    const name = nameOf(path).toLowerCase()
    if (seen.has(name)) duplicates.add(name)
    seen.add(name)
  }
  return duplicates
})
const matching = computed(() => {
  const q = query.value.trim().toLowerCase()
  return scoped.value.filter(
    (t) =>
      !q ||
      [t.title, t.target?.title || '', t.cwd || '未关联项目', ...(t.files?.names || [])].some((s) =>
        s.toLowerCase().includes(q),
      ),
  )
})
const order = computed(() => new Map(queuedTodos.value.map((t, i) => [t.id, i + 1])))
const lanes = computed(() =>
  columns
    .filter(({ id }) => filter.value === '全部' || (id === 'done') === (filter.value === '已完成'))
    .map((c) => ({
      ...c,
      items: matching.value
        .filter((t) => lane(t) === c.id)
        .sort((a, b) => (order.value.get(a.id) ?? Infinity) - (order.value.get(b.id) ?? Infinity)),
    })),
)

function resetFilters() {
  filter.value = '全部'
  query.value = ''
}
function run(item: Todo) {
  if (!item.cwd) editor.value = { item, execute: true }
  else {
    if (filter.value === '已完成') resetFilters()
    executeTodo(item)
  }
}
function saved() {
  const added = !editor.value
  editor.value = undefined
  resetFilters()
  if (added) nextTick(() => board.value?.querySelector('.pending ul')?.scrollTo(0, 0))
}
watch(scope, saved)
onMounted(recoverRuns)
</script>

<template>
  <section :key="scope" class="todo-view scroll">
    <div class="todo-list">
      <div class="heading row">
        <button
          v-if="selectedGroup || projectFilter"
          class="plain back"
          @click="navigate('todos', { group: '' })"
        >
          全部待办<ChevronRight :size="14" />
        </button>
        <h1 class="row" :title="projectFilter || selectedGroup?.name">
          <Folder v-if="projectFilter" :size="21" :style="{ color: color(projectFilter) }" />
          <Layers3 v-else-if="selectedGroup" :size="21" :style="{ color: selectedGroup.color }" />
          <span class="truncate">{{
            projectFilter ? nameOf(projectFilter) : selectedGroup?.name || '全部待办'
          }}</span>
        </h1>
        <div class="progress ml row" v-if="scoped.length">
          <span class="track"><i :style="{ width: (done / scoped.length) * 100 + '%' }" /></span>
          已完成 {{ done }} / {{ scoped.length }}
        </div>
      </div>
      <p
        v-if="projectFilter && duplicateNames.has(nameOf(projectFilter).toLowerCase())"
        class="path truncate"
        :title="projectFilter"
      >
        {{ projectFilter }}
      </p>
      <div v-if="emptyGroup" class="empty-group">
        <Layers3 />
        <h3>这个分组还没有项目</h3>
        <p>在侧栏将项目加入分组后，就可以为它添加待办。</p>
      </div>
      <template v-else>
        <TodoEditor
          :key="editor ? editor.item.id + !!editor.execute : scope"
          :item="editor?.item"
          :execute="editor?.execute"
          :draft-key="editor ? undefined : scope"
          @saved="saved"
          @cancel="editor = undefined"
          @new="$emit('new', $event)"
        />
        <TodoQueue :items="filter === '已完成' ? [] : matching" />
        <div class="toolbar row" v-if="scoped.length || query || filter !== '全部'">
          <div class="segments" role="group" aria-label="待办状态">
            <button
              v-for="f in filters"
              :key="f"
              :aria-pressed="filter === f"
              :class="{ chosen: filter === f }"
              @click="filter = f"
            >
              {{ f }}
            </button>
          </div>
          <label class="searchbar ml"
            ><Search />
            <input
              v-model="query"
              placeholder="搜索待办"
              aria-label="搜索待办"
              @keydown.esc.stop="query = ''"
            />
            <button v-if="query" class="icon" title="清空搜索" @click="query = ''"><X /></button>
          </label>
        </div>
        <div v-if="scoped.length && !lanes.some((l) => l.items.length)" class="no-match row">
          没有匹配的待办<button class="plain" @click="resetFilters">清除筛选</button>
        </div>
        <div ref="board" class="lanes" :style="{ '--lanes': lanes.length }">
          <div
            v-for="column in lanes"
            :key="column.id"
            class="lane"
            :class="column.id"
            :aria-label="column.label"
          >
            <div class="lane-title row">
              <component :is="column.icon" :size="16" />
              <strong>{{ column.label }}</strong><span class="count">{{ column.items.length }}</span>
            </div>
            <TransitionGroup
              v-if="column.items.length"
              tag="ul"
              class="scroll"
              move-class="todo-move"
              :css="false"
            >
              <TodoCard
                v-for="item in column.items"
                :key="item.id"
                :item="item"
                :position="order.get(item.id)"
                :duplicate="duplicateNames.has(nameOf(item.cwd).toLowerCase())"
                @run="run(item)"
                @edit="editor = { item }"
              />
            </TransitionGroup>
            <div v-else class="empty-lane">{{ column.id === 'pending' ? '还没有待办' : '暂无任务' }}</div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.todo-view {
  container-type: inline-size;
  background: var(--field);
}
.todo-list {
  max-width: 1540px;
  margin: 0 auto;
  padding: clamp(18px, 3cqw, 36px) clamp(14px, 2.7cqw, 42px) 48px;
}
.heading {
  margin-bottom: 17px;
  gap: 10px;
}
.back {
  margin-inline: -7px;
  color: var(--muted);
  gap: 3px;
}
h1 {
  font-size: var(--type-page);
  min-width: 0;
  gap: 8px;
}
.progress {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--muted);
}
.track {
  width: 80px;
  height: 5px;
  border-radius: var(--radius-chip);
  background: var(--border);
}
.track i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--accent), var(--green));
  border-radius: inherit;
  transition: width 0.2s;
}
.path {
  color: var(--dim);
  font-size: 12px;
  margin: -13px 0 18px;
}
.toolbar {
  margin-top: 18px;
  flex-wrap: wrap;
}
.searchbar {
  min-width: 0;
  width: min(42%, 230px);
  height: 36px;
  padding: 0 9px;
  gap: 6px;
  border-color: var(--border);
  background: var(--side);
}
.searchbar .icon {
  width: 22px;
}
.lanes {
  display: grid;
  grid-template-columns: repeat(var(--lanes), minmax(0, 1fr));
  align-items: start;
  gap: clamp(10px, 1.5cqw, 22px);
  margin-top: 22px;
}
.lane {
  min-width: 0;
  --lane-color: var(--accent);
  --lane-tint: color-mix(in srgb, var(--lane-color) 10%, transparent);
}
.running {
  --lane-color: var(--blue);
}
.done {
  --lane-color: var(--green);
}
.waiting {
  --lane-color: var(--amber);
}
.lane-title {
  margin-bottom: 10px;
  border-radius: var(--radius-menu);
  padding: 9px 12px;
  background: linear-gradient(100deg, var(--lane-tint), transparent);
  gap: 7px;
  color: var(--normal);
}
.lane-title svg {
  color: var(--lane-color);
  stroke-width: 2.1;
}
.lane-title strong {
  font-weight: 600;
  font-size: var(--type-ui);
}
.lane-title .count {
  color: var(--lane-color);
  background: var(--lane-tint);
  font-size: var(--type-caption);
}
ul {
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr);
}
.empty-lane {
  border: 1px dashed color-mix(in srgb, var(--lane-color) 26%, var(--border));
  color: var(--dim);
  border-radius: var(--radius-card);
  background:
    radial-gradient(circle, var(--lane-tint) 0.8px, transparent 1px) center / 18px 18px,
    linear-gradient(transparent, var(--lane-tint));
  display: grid;
  min-height: 86px;
  place-content: center;
  font-size: 12px;
}
.empty-group {
  text-align: center;
  margin: 100px auto;
  color: var(--muted);
  font-size: 13px;
}
.empty-group h3 {
  margin: 10px 0;
  color: var(--normal);
}
.no-match {
  justify-content: center;
  color: var(--muted);
  margin-top: 16px;
  font-size: 13px;
}
@container (min-width:800px) {
  .todo-list {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding-bottom: 20px;
  }
  .todo-list > * {
    flex-shrink: 0;
  }
  .lanes {
    flex: 1 0 172px;
    min-height: 0;
    grid-template-rows: minmax(0, 1fr);
    align-items: stretch;
  }
  .lane {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .lane-title {
    flex: none;
  }
  ul {
    grid-auto-rows: max-content;
    padding: 0 5px 3px 0;
    margin-right: -5px;
  }
}
@container (width < 800px) {
  .lanes {
    grid-template-columns: repeat(min(var(--lanes), 2), minmax(0, 1fr));
    row-gap: 22px;
  }
  ul {
    max-height: 48vh;
  }
}
@container (max-width:540px) {
  .track {
    display: none;
  }
  .heading h1 {
    font-size: 19px;
  }
  .segments button {
    padding-inline: 7px;
  }
  .searchbar {
    flex: 1;
    min-width: 120px;
  }
}
@container (max-width:435px) {
  .lanes {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
