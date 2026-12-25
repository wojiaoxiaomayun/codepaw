<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { call, callWith } from 'mygo-runtime'
import {
  ArrowLeftRight,
  Check,
  Copy,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  History,
  LoaderCircle,
  MoreHorizontal,
  Search,
  Tag,
  X,
} from 'lucide-vue-next'
import { message, toast } from './board'
import { branchRevision, type GitStatus } from './git'
import { calendarDay, clockTime, timeZone } from './timeZone'
import { useContextMenu } from './contextMenu'
import { historyGraph, refName, rowHeight, shortID, type HistoryPage, type Revision } from './repoHistory'
import ChoiceMenu from './ChoiceMenu.vue'
import DatePicker from './DatePicker.vue'
import HistoryDetails from './HistoryDetails.vue'
import InfoHint from './InfoHint.vue'

const props = defineProps<{ repo: GitStatus }>()
const svn = computed(() => !!props.repo.svn)
const query = ref('')
const branch = ref('')
const day = ref('')
const entries = shallowRef<Revision[]>([])
const refs = shallowRef<Record<string, string>>({})
const head = ref('')
const cursor = ref(0)
const loading = ref(false)
const error = ref('')
const active = shallowRef<Revision>()
const checked = shallowRef<Revision[]>([])
const working = ref(false)
const expanded = ref(false)
const scroll = ref<HTMLElement>()
const body = ref<HTMLElement>()
const offset = ref(0)
const height = ref(500)
const split = ref(47)
const { menu, position, keys } = useContextMenu()
const target = shallowRef<Revision>()
const create = ref<HTMLDialogElement>()
const kind = ref<'branch' | 'tag'>('branch')
const refLabel = computed(() => (kind.value === 'branch' ? '分支' : '标签'))
const newName = ref('')
const saving = ref(false)
const createError = ref('')
const filtered = computed(() => !!query.value.trim() || !!day.value)
const graph = computed(() => historyGraph(entries.value, svn.value, filtered.value, !!cursor.value))
const first = computed(() => Math.max(0, Math.floor(offset.value / rowHeight) - 8))
const visible = computed(() =>
  graph.value.rows.slice(first.value, first.value + Math.ceil(height.value / rowHeight) + 16),
)
const id = (rev: Revision) => shortID(rev.id, svn.value)
const caption = (rev: Revision) => rev.message.split('\n')[0] || '无提交说明'
const pair = computed(() => {
  if (working.value) return { from: active.value!.id, to: 'WORKTREE' }
  if (checked.value.length === 2) return { from: checked.value[0].id, to: checked.value[1].id }
  return { from: '', to: active.value?.id || '' }
})
const labels = computed(() => {
  const result = new Map<string, string[]>()
  for (const [name, oid] of Object.entries(refs.value)) {
    const tags = result.get(oid) || []
    tags.push(name)
    result.set(oid, tags)
  }
  return result
})
const branches = computed(() => [
  { value: '', label: '全部分支', icon: GitBranch },
  ...Object.keys(refs.value)
    .filter((name) => !name.startsWith('refs/tags/'))
    .map((name) => ({
      value: name,
      label: refName(name),
      tag: name.startsWith('refs/remotes/')
        ? '远程'
        : name === 'refs/heads/' + props.repo.branch
          ? '当前'
          : '本地',
    })),
])
let snapshot = ''
let request: AbortController | undefined
let timer: number | undefined
let resize: ResizeObserver | undefined
let unmounted = false

function clear() {
  checked.value = []
  working.value = false
}
function choose(rev: Revision) {
  clear()
  active.value = rev
}
function compare(a: Revision, b: Revision) {
  working.value = false
  checked.value = entries.value.indexOf(a) > entries.value.indexOf(b) ? [a, b] : [b, a]
  active.value = b
}
function toggle(rev: Revision) {
  working.value = false
  const list = checked.value
  if (list.includes(rev)) {
    checked.value = list.filter((r) => r !== rev)
    active.value = checked.value[0] || rev
  } else if (list.length) compare(list[0], rev)
  else {
    checked.value = [rev]
    active.value = rev
  }
}
function click(rev: Revision, event: MouseEvent) {
  if ((event.ctrlKey || event.metaKey || event.shiftKey) && active.value && active.value !== rev)
    compare(active.value, rev)
  else choose(rev)
}
function reset() {
  request?.abort()
  clearTimeout(timer)
  clear()
  active.value = undefined
  expanded.value = false
  entries.value = []
  error.value = ''
  cursor.value = offset.value = 0
  scroll.value?.scrollTo(0, 0)
}
async function load(append = false, keepID = '') {
  request?.abort()
  const job = (request = new AbortController())
  loading.value = true
  error.value = ''
  try {
    const result = await callWith<HistoryPage>(
      'Board.RepoHistory',
      [
        props.repo.root,
        {
          provider: svn.value ? 'svn' : 'git',
          ref: branch.value,
          search: query.value.trim(),
          day: day.value,
          zone: timeZone.value,
          cursor: append ? cursor.value : 0,
          snapshot: append ? snapshot : '',
        },
      ],
      { signal: job.signal },
    )
    if (job.signal.aborted) return
    if (!append) {
      refs.value = result.refs || {}
      head.value = result.head || ''
      snapshot = result.snapshot || ''
    }
    entries.value = append ? [...entries.value, ...result.entries] : result.entries
    cursor.value = result.next
    if (!active.value) active.value = entries.value.find((r) => r.id === keepID) || entries.value[0]
  } catch (e) {
    if (!job.signal.aborted) error.value = message(e)
  } finally {
    if (!job.signal.aborted) loading.value = false
  }
}
function reload() {
  const keep = active.value?.id
  reset()
  void load(false, keep)
}
defineExpose({ reload, loading })
watch([branch, day, timeZone], () => {
  reset()
  void load()
})
watch(query, () => {
  reset()
  loading.value = true
  timer = window.setTimeout(() => void load(), 300)
})
onMounted(() => {
  resize = new ResizeObserver(() => {
    if (scroll.value) height.value = scroll.value.clientHeight
  })
  if (scroll.value) resize.observe(scroll.value)
  void load()
})
onUnmounted(() => {
  unmounted = true
  request?.abort()
  resize?.disconnect()
  clearTimeout(timer)
})
function drag(event: PointerEvent) {
  if (event.button !== 0 || !body.value) return
  const grip = event.currentTarget as HTMLElement
  grip.setPointerCapture(event.pointerId)
  const box = body.value.getBoundingClientRect()
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) setSplit((100 * (e.clientY - box.top)) / box.height)
  }
  grip.onlostpointercapture = () => (grip.onpointermove = null)
}
function setSplit(value: number) {
  split.value = Math.max(22, Math.min(74, Math.round(value)))
}
async function move(rev: Revision, by: number) {
  const index = entries.value.indexOf(rev) + by
  if (index < 0 || index >= entries.value.length || !scroll.value) return
  choose(entries.value[index])
  const el = scroll.value
  if (index * rowHeight < el.scrollTop) el.scrollTop = index * rowHeight
  if ((index + 1) * rowHeight > el.scrollTop + el.clientHeight)
    el.scrollTop = (index + 1) * rowHeight - el.clientHeight
  offset.value = el.scrollTop
  await nextTick()
  el.querySelector<HTMLElement>('[aria-current=true]')?.focus({ preventScroll: true })
}
async function context(event: MouseEvent, rev: Revision) {
  target.value = rev
  const anchor =
    event.type === 'click' ? (event.currentTarget as HTMLElement).getBoundingClientRect() : undefined
  await nextTick()
  position(event.clientX, event.clientY, anchor)
}
function closeMenu() {
  menu.value?.hidePopover()
}
function compareTarget(rev: Revision, withWorktree = false) {
  closeMenu()
  if (withWorktree) {
    choose(rev)
    working.value = true
  } else if (active.value) compare(active.value, rev)
}
async function copy(rev: Revision, body = false) {
  closeMenu()
  try {
    await navigator.clipboard.writeText(body ? rev.message : rev.id)
    toast(body ? '已复制提交说明' : svn.value ? '已复制版本号' : '已复制提交 ID')
  } catch {
    toast('复制失败')
  }
}
function startCreate(value: 'branch' | 'tag') {
  closeMenu()
  kind.value = value
  newName.value = createError.value = ''
  create.value?.showModal()
}
async function createRef() {
  if (saving.value || !target.value || !newName.value.trim()) return
  saving.value = true
  try {
    await call('Board.CreateHistoryRef', props.repo.root, target.value.id, kind.value, newName.value.trim())
    branchRevision.value++
    if (unmounted) return
    create.value?.close()
    toast('已创建本地' + refLabel.value + ' ' + newName.value.trim())
    reload()
  } catch (e) {
    createError.value = message(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="repo-history" :aria-label="svn ? 'SVN 版本时间线' : 'Git 提交历史'">
    <div v-show="!expanded" class="row history-tools">
      <ChoiceMenu
        v-if="!svn"
        kind="branch"
        label="筛选分支"
        :options="branches"
        :value="branch"
        @change="branch = $event"
      />
      <div v-else class="row timeline-title"><History :size="16" />版本时间线</div>
      <DatePicker label="按提交日期筛选" v-model="day" clearable />
      <div class="searchbar">
        <Search :size="15" />
        <input
          v-model="query"
          :placeholder="svn ? '搜索说明、作者或版本号' : '搜索说明、作者或提交 ID'"
          aria-label="搜索提交历史"
          @keydown.esc="query = ''"
        />
        <button v-if="query" class="icon" title="清空搜索" @click="query = ''"><X /></button>
      </div>
      <div class="row compare-tools">
        <span class="row"
          ><ArrowLeftRight :size="15" />{{
            checked.length ? '已选 ' + checked.length + ' / 2' : '选择对比'
          }}</span
        >
        <button v-if="checked.length || working" class="icon" title="清空对比选择" @click="clear">
          <X />
        </button>
        <InfoHint
          label="提交对比"
          text="勾选两条记录，或按住 Ctrl 点击另一条记录即可对比。默认从列表下方的记录对比到上方，支持交换方向。双击记录可展开详情。"
        />
      </div>
    </div>
    <div
      ref="body"
      class="history-body"
      :class="{ expanded, empty: !active }"
      :style="{ '--split': split + '%' }"
    >
      <div
        ref="scroll"
        v-show="!expanded"
        class="revision-scroll scroll"
        @scroll="offset = scroll?.scrollTop || 0"
      >
        <div
          v-if="entries.length"
          class="revision-list"
          :style="{
            '--graph': graph.width + 'px',
            height: entries.length * rowHeight + 'px',
            minWidth: graph.width + 225 + 'px',
          }"
        >
          <div
            v-for="({ entry, edges, cx, color }, index) in visible"
            :key="entry.id"
            class="revision row"
            :class="{ active: entry === active, marked: checked.includes(entry) }"
            :style="{ top: (first + index) * rowHeight + 'px', height: rowHeight + 'px' }"
            @contextmenu.prevent.stop="context($event, entry)"
          >
            <input
              type="checkbox"
              class="compare-check"
              :aria-label="'对比 ' + id(entry)"
              :checked="checked.includes(entry)"
              @change="toggle(entry)"
            />
            <button
              class="revision-main"
              :aria-current="entry === active"
              :aria-label="id(entry) + ' ' + caption(entry)"
              :tabindex="entry === active ? 0 : -1"
              @click="click(entry, $event)"
              @dblclick="expanded = true"
              @keydown.down.prevent="move(entry, 1)"
              @keydown.up.prevent="move(entry, -1)"
            >
              <svg class="graph" :width="graph.width" :height="rowHeight" aria-hidden="true">
                <path
                  v-for="(edge, i) in edges"
                  :key="i"
                  :d="edge.path"
                  :stroke="edge.color"
                  stroke-width="2"
                  fill="none"
                />
                <circle
                  v-if="entry.id === head"
                  :cx="cx"
                  :cy="rowHeight / 2"
                  r="8"
                  fill="none"
                  :stroke="color"
                  stroke-width="1.5"
                />
                <circle
                  :cx="cx"
                  :cy="rowHeight / 2"
                  :r="entry.parents && entry.parents.length > 1 ? 5.5 : 4.5"
                  :fill="color"
                  stroke="var(--surface)"
                  stroke-width="1.4"
                />
              </svg>
              <code class="revision-id" :title="entry.id">{{ id(entry) }}</code>
              <GitMerge v-if="(entry.parents?.length || 0) > 1" :size="14" class="merge" />
              <span
                v-if="entry.id === head || labels.has(entry.id)"
                class="row labels"
                :title="
                  [entry.id === head ? 'HEAD' : '', ...(labels.get(entry.id) || []).map(refName)]
                    .filter(Boolean)
                    .join(' · ')
                "
              >
                <b v-if="entry.id === head">HEAD</b>
                <span
                  v-for="name in labels.get(entry.id)?.slice(0, 2)"
                  :key="name"
                  class="row ref-name"
                  :class="{ tag: name.startsWith('refs/tags/'), remote: name.startsWith('refs/remotes/') }"
                >
                  <Tag v-if="name.startsWith('refs/tags/')" :size="11" /><GitBranch v-else :size="11" /><span
                    class="truncate"
                    >{{ refName(name) }}</span
                  >
                </span>
                <span v-if="(labels.get(entry.id)?.length || 0) > 2"
                  >+{{ labels.get(entry.id)!.length - 2 }}</span
                >
              </span>
              <span class="revision-title truncate" :title="entry.message">{{ caption(entry) }}</span>
              <span class="author truncate" :title="entry.author">{{ entry.author || '未知作者' }}</span>
              <time v-if="entry.time" :title="calendarDay(entry.time) + ' ' + clockTime(entry.time)">
                {{ calendarDay(entry.time) }}<span>{{ clockTime(entry.time).slice(0, 5) }}</span>
              </time>
            </button>
            <button class="icon more" :title="'更多操作 · ' + id(entry)" @click="context($event, entry)">
              <MoreHorizontal />
            </button>
          </div>
        </div>
        <div v-if="error" class="history-state" role="alert">
          <span class="red">{{ error }}</span><button class="secondary" @click="reload">重新加载</button>
        </div>
        <div
          v-else-if="loading && !entries.length"
          class="history-loading"
          role="status"
          aria-label="正在读取提交历史"
        >
          <div
            v-for="(width, i) in [38, 25, 45, 32, 22, 35, 28]"
            :key="i"
            aria-hidden="true"
            class="loading-row"
            :style="{ opacity: 1 - i / 8 }"
          >
            <i /><i /><i :style="{ width: width + '%' }" /><i /><i />
          </div>
        </div>
        <div v-else-if="loading" class="history-state" role="status">
          <LoaderCircle class="spin" :size="16" />正在读取更多记录…
        </div>
        <div v-else-if="cursor" class="history-state">
          <button class="secondary" @click="load(true)">{{ filtered ? '继续搜索' : '加载更多' }}</button>
        </div>
        <div v-else-if="!entries.length" class="history-state">
          <GitCommitHorizontal :size="20" />{{ filtered ? '没有匹配的提交' : '暂无提交记录' }}
          <button v-if="filtered" class="secondary" @click="query = day = ''">清空筛选</button>
        </div>
      </div>
      <div
        v-if="active && !expanded"
        role="separator"
        tabindex="0"
        aria-label="调整提交列表高度"
        aria-orientation="horizontal"
        class="history-grip"
        :aria-valuenow="split"
        aria-valuemin="22"
        aria-valuemax="74"
        @pointerdown.prevent="drag"
        @dblclick="setSplit(47)"
        @keydown.up.prevent="setSplit(split - 5)"
        @keydown.down.prevent="setSplit(split + 5)"
      />
      <HistoryDetails
        v-if="active"
        :key="pair.from + ':' + pair.to"
        :revision="active"
        :pair="pair"
        :root="repo.root"
        :svn="svn"
        :expanded="expanded"
        @clear="clear"
        @swap="checked = checked.slice().reverse()"
        @expand="expanded = !expanded"
        @copy="copy(active)"
      />
    </div>
    <div ref="menu" class="context-menu menu-list scroll" popover="auto" @keydown.stop="keys">
      <template v-if="target">
        <button @click="copy(target)"><Copy />{{ svn ? '复制版本号' : '复制提交 ID' }}</button>
        <button @click="copy(target, true)"><Copy />复制提交说明</button>
        <hr />
        <button v-if="active && active !== target" @click="compareTarget(target)">
          <ArrowLeftRight />与选中记录对比
        </button>
        <button @click="compareTarget(target, true)"><FileDiff />与工作区对比</button>
        <template v-if="!svn">
          <hr />
          <button @click="startCreate('branch')"><GitBranch />基于此提交新建分支…</button>
          <button @click="startCreate('tag')"><Tag />创建标签…</button>
        </template>
      </template>
    </div>
    <dialog ref="create" @cancel="saving && $event.preventDefault()">
      <form class="modal" @submit.prevent="createRef">
        <h3>在 {{ target && id(target) }} 创建本地{{ refLabel }}</h3>
        <input
          autofocus
          v-model="newName"
          :aria-label="refLabel + '名'"
          :placeholder="refLabel + '名'"
          :disabled="saving"
        />
        <div v-if="createError" class="red" role="alert">{{ createError }}</div>
        <div class="row">
          <button type="button" class="secondary ml" :disabled="saving" @click="create?.close()">取消</button
          ><button class="primary" :disabled="!newName.trim() || saving">
            <Check :size="16" />创建{{ refLabel }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.repo-history {
  grid-column: 1/-1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  container-type: inline-size;
  color: var(--normal);
  background: var(--surface);
}
.history-tools {
  flex: none;
  flex-wrap: wrap;
  padding: 9px 14px;
  border-bottom: 1px solid var(--border);
  gap: 8px;
  font-size: 13px;
}
.timeline-title {
  color: var(--muted);
  padding-right: 6px;
}
.history-tools :deep(.choice-trigger.branch),
.history-tools :deep(.date-trigger) {
  flex: none;
  width: auto;
  max-width: min(210px, 40%);
  padding: 6px 8px;
  height: 34px;
  font-size: 13px;
  color: var(--normal);
  background: transparent;
  border: none;
  border-radius: var(--radius-button);
}
.history-tools :deep(.choice-trigger.branch:hover),
.history-tools :deep(.date-trigger:hover),
.history-tools :deep([aria-expanded='true']) {
  background: var(--hover);
}
.history-tools .searchbar {
  flex: 1 1 220px;
  max-width: 420px;
  height: 34px;
  min-width: 165px;
  margin: 0;
  padding: 0 9px;
  gap: 6px;
  background: var(--side);
  border: 1px solid var(--edge);
  border-radius: var(--radius-field);
}
.searchbar input {
  flex: 1;
  min-width: 0;
}
.searchbar .icon,
.compare-tools .icon {
  height: 22px;
  width: 22px;
}
.searchbar:focus-within {
  border-color: var(--accent);
}
.compare-tools {
  color: var(--muted);
  margin-left: auto;
  font-size: 12px;
  white-space: nowrap;
  gap: 5px;
}
.compare-tools .row {
  gap: 5px;
}
.history-body {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-rows: clamp(88px, var(--split), max(88px, 100% - 174px)) 8px minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
}
.history-body.empty,
.history-body.expanded {
  grid-template-rows: minmax(0, 1fr);
}
.history-grip {
  position: relative;
  cursor: row-resize;
  touch-action: none;
  background: var(--side);
  border-block: 1px solid var(--border);
}
.history-grip::after {
  content: '';
  position: absolute;
  top: 2px;
  left: calc(50% - 18px);
  width: 36px;
  height: 2px;
  background: var(--edge);
  border-radius: var(--radius-pill);
}
.history-grip:hover,
.history-grip:focus-visible {
  background: var(--highlight);
}
.history-grip:hover::after,
.history-grip:focus-visible::after {
  background: var(--accent);
}
.revision-list {
  position: relative;
}
.revision {
  position: absolute;
  left: 8px;
  right: 8px;
  gap: 6px;
  font-size: 13px;
}
.revision-main {
  height: calc(100% - 4px);
  min-width: 0;
  flex: 1;
  justify-content: flex-start;
  gap: 9px;
  border-radius: var(--radius-item);
  padding-right: 8px;
  outline-offset: -2px;
}
.compare-check {
  appearance: none;
  display: grid;
  place-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  cursor: pointer;
  margin: 0 2px 0 4px;
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius-small);
}
.compare-check:hover,
.compare-check:focus-visible {
  border-color: var(--accent);
  outline: 2px solid var(--highlight);
  outline-offset: 1px;
}
.compare-check:checked {
  background: var(--accent);
  border-color: var(--accent);
}
.compare-check:checked::after {
  content: '';
  width: 7px;
  height: 4px;
  border: solid var(--surface);
  border-width: 0 0 2px 2px;
  transform: translateY(-1px) rotate(-45deg);
}
.active .revision-main,
.marked .revision-main {
  background: var(--selected);
  color: var(--text);
}
.revision-main:hover {
  background: var(--hover);
}
.active .revision-main:hover,
.marked .revision-main:hover {
  background: color-mix(in srgb, var(--accent) 19%, var(--surface));
}
.revision-id,
.author,
time {
  font-size: 12px;
  color: var(--muted);
}
.revision-id {
  flex: none;
  color: var(--accent);
}
.merge {
  color: var(--muted);
}
.revision-title {
  flex: 1;
  text-align: left;
}
.labels {
  max-width: 30%;
  gap: 4px;
  overflow: hidden;
  color: var(--accent);
  font-size: 11px;
}
.labels b,
.ref-name {
  padding: 2px 6px;
  border-radius: var(--radius-chip);
  background: var(--highlight);
  min-width: 0;
  gap: 3px;
}
.labels b {
  flex: none;
  background: var(--accent);
  color: var(--surface);
  font-weight: 600;
}
.labels .tag {
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 12%, transparent);
}
.labels .remote {
  color: var(--blue);
  background: color-mix(in srgb, var(--blue) 12%, transparent);
}
.author {
  width: clamp(70px, 10%, 155px);
  text-align: left;
}
time {
  flex: none;
  font-variant-numeric: tabular-nums;
}
time span {
  margin-left: 6px;
}
.more {
  width: 26px;
  height: 26px;
}
.history-loading {
  padding: 4px 24px;
  pointer-events: none;
}
.loading-row {
  display: flex;
  align-items: center;
  gap: 18px;
  height: 40px;
}
.loading-row i {
  width: 60px;
  height: 9px;
  border-radius: var(--radius-small);
  background: color-mix(in srgb, var(--muted) 14%, transparent);
}
.loading-row i:first-child {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
.loading-row i:nth-last-child(2) {
  margin-left: auto;
}
.loading-row i:last-child {
  width: 104px;
}
.history-state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 14px;
  color: var(--muted);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.history-state:only-child {
  min-height: min(260px, 100%);
}
.history-state .red {
  min-width: 0;
  white-space: pre-wrap;
}
.modal {
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
  font-size: 14px;
}
.modal input {
  padding: 10px 12px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-field);
  background: var(--raised);
}
.modal input:focus {
  border-color: var(--accent);
}
.red {
  overflow-wrap: anywhere;
}
@container (max-width:830px) {
  .author,
  .loading-row i:nth-last-child(2) {
    display: none;
  }
  .loading-row i:last-child {
    margin-left: auto;
  }
  .history-tools {
    padding: 8px;
  }
}
@container (max-width:655px) {
  time span {
    display: none;
  }
  .history-tools .searchbar {
    order: 2;
    flex-basis: 100%;
    max-width: none;
  }
  .revision-main {
    gap: 6px;
  }
  .revision {
    left: 4px;
    right: 4px;
    gap: 4px;
  }
  .labels .ref-name:nth-child(n + 2) {
    display: none;
  }
}
@container (max-width:455px) {
  .labels,
  .loading-row i:last-child {
    display: none;
  }
  .history-tools :deep(.date-trigger) {
    max-width: unset;
  }
  .history-tools :deep(.choice-trigger.branch) {
    max-width: 46%;
  }
}
@container (max-width:385px) {
  time {
    display: none;
  }
}
</style>
