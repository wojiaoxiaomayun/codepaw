<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowDown, LoaderCircle } from 'lucide-vue-next'
import { isTemporary, loadTurns, message, nameOf, toast, trimTurns, type Item, type Session } from './board'
import Message from './Message.vue'
import EditMessage from './EditMessage.vue'
import { forkReply } from './messageActions'
import ExecutionLog from './ExecutionLog.vue'
import GeneratedImage from './GeneratedImage.vue'
import { isExecution } from './execution'
import type { EditSummary } from './turnChanges'
import TurnRail from './TurnRail.vue'
import TurnReview from './TurnReview.vue'
import TurnTime from './TurnTime.vue'

const props = defineProps<{ s: Session; compact: boolean; changes?: EditSummary }>()
const stream = ref<HTMLDivElement>()
const list = ref<HTMLDivElement>()
const footer = ref<HTMLDivElement>()
const follow = ref(true)
let releaseTimer: ReturnType<typeof setTimeout> | undefined
function releaseHistory() {
  clearTimeout(releaseTimer)
  props.s.keepHistory = false
  trimTurns(props.s)
}
// Keep the reader's anchor through incoming turns and short trips to the bottom.
watch(
  follow,
  (latest) => {
    clearTimeout(releaseTimer)
    if (latest) releaseTimer = setTimeout(releaseHistory, 30_000)
    else props.s.keepHistory = true
  },
  { flush: 'sync' },
)
const scrollable = ref(false)
const selected = ref<Item>()
const editing = shallowRef<Item>()
const forking = ref(false)
async function fork(turnId: string) {
  if (forking.value || props.s.loading) return
  forking.value = true
  try {
    await forkReply(props.s, turnId)
  } catch (e) {
    toast('新建会话失败 · ' + message(e))
  } finally {
    forking.value = false
  }
}
const review = shallowRef<'current' | { item: Item; path: string }>()
const reviewedEdits = computed(() => (review.value === 'current' ? props.changes : review.value?.item.edits))
function reviewCurrent() {
  if (props.changes) review.value = 'current'
}
// Follow incoming patches only for the turn the user opened.
watch([() => props.s.editTurn, () => props.changes], ([turn, edits], [previous]) => {
  if (review.value === 'current' && (turn !== previous || !edits)) review.value = undefined
})
const current = ref(0)
const total = ref(0)
const visible = shallowRef<{ item: Item; index: number; top: number }[]>([])

// The first step anchors the row, including its height and disclosure state.
// Output deltas do not rebuild the virtual list.
const records = computed(() => {
  const prompt = props.s.prompts[0]
  const items: Item[] = []
  const groups = new Map<Item, Item[]>()
  const replies = new Set<Item>()
  const editsByTurn = new Map<string, EditSummary>()
  const timedReplies = new Map<string, Item>()
  let lastReply: Item | undefined
  // An edit card may separate a reply and its time, even across the virtual window.
  function pairTime(time: Item) {
    if (time.turnId && lastReply?.turnId === time.turnId) timedReplies.set(time.turnId, lastReply)
  }
  let steps: Item[] | undefined
  for (const [index, item] of props.s.items.entries()) {
    if (prompt?.asyncTurnId && prompt.params.itemId === item.id) continue
    if (item.type === 'agentMessage') {
      // Older models omit the phase. Check the original turn, even when compact
      // mode hides the commands that follow a progress update.
      const next = props.s.items[index + 1]
      const last =
        !next ||
        next.turnId !== item.turnId ||
        next.type === 'userMessage' ||
        next.type === 'turnTime' ||
        next.edits
      if (item.phase === 'final_answer' || (!item.phase && last)) {
        replies.add(item)
        lastReply = item
      }
    }
    if (item.type === 'turnTime') pairTime(item)
    if (item.edits && item.turnId) editsByTurn.set(item.turnId, item.edits)
    // An image is part of the reply, even when execution logs are hidden.
    if (isExecution(item) && item.type !== 'imageGeneration') {
      if (props.compact) continue
      if (!steps) {
        steps = []
        groups.set(item, steps)
        items.push(item)
      }
      steps.push(item)
      continue
    }
    if (item.type === 'reasoning' && (props.compact || !(item.summary?.length || item.text))) continue
    steps = undefined
    items.push(item)
  }
  if (props.s.pending) items.push(props.s.pending)
  if (!props.s.active && props.s.editCard) {
    const card = props.s.editCard
    items.push(card)
    if (card.edits && card.turnId) editsByTurn.set(card.turnId, card.edits)
  }
  if (props.s.turnTime) pairTime(props.s.turnTime)
  return { items, groups, replies, timedReplies, editsByTurn }
})
function timedReply(item: Item) {
  return item.turnId ? records.value.timedReplies.get(item.turnId) : undefined
}
// A final answer can omit details shared earlier. Compact mode filters
// only execution records and reasoning in the loop above.
const messages = computed(() => records.value.items)
const turns = computed(() =>
  messages.value.flatMap((item, index) => (item.type === 'userMessage' ? [{ item, index }] : [])),
)
const showRail = computed(
  () => !!props.s.cursor || turns.value.length > 1 || (turns.value.length === 1 && scrollable.value),
)

// Offsets are relative to the list (below the history button). Cache heights
// by message so prepending a page never transfers a measurement to another row.
let items: Item[] = []
let heights = new WeakMap<Item, number>()
const offsets = [0]
let top = 0
let anchorAfterPrepend: number | undefined
let lastScroll = 0
let width = 0
let frame = 0
let flashTimer: ReturnType<typeof setTimeout>

function estimate(item: Item) {
  if (item.type === 'turnTime') return 33
  if (item.type === 'imageGeneration') return Math.min(310, width * 0.7)
  if (item.edits)
    return 81 + Math.min(item.edits.files.length, 3) * 34 + (item.edits.files.length > 3 ? 34 : 0)
  if (item.type === 'reasoning') return 30
  if (item.type === 'userMessage') {
    return item.content?.some((x) => x.type === 'image' || x.type === 'localImage') ? 210 : 62
  }
  return 44 + Math.floor((item.text?.length || 0) / Math.max(24, width / 14)) * 26
}
function reflow(from: number) {
  for (let i = from; i < items.length; i++) {
    offsets[i + 1] = offsets[i] + (heights.get(items[i]) ?? estimate(items[i]))
  }
  offsets.length = items.length + 1
  total.value = offsets[items.length]
}
function lastBefore(count: number, test: (i: number) => boolean) {
  let lo = 0,
    hi = count
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (test(mid)) lo = mid
    else hi = mid
  }
  return lo
}
function rowAt(y: number) {
  return lastBefore(items.length, (i) => offsets[i] <= y)
}
function renderWindow(force = false) {
  const height = stream.value!.clientHeight
  const y = follow.value ? total.value - height : top
  const buffer = Math.max(360, height * 0.8)
  const start = rowAt(y - buffer)
  const end = Math.min(items.length, rowAt(y + height + buffer) + 1)
  const prompts = turns.value
  current.value = follow.value
    ? prompts.length - 1
    : lastBefore(prompts.length, (i) => offsets[prompts[i].index] <= y + 28)
  if (!force && (visible.value[0]?.index ?? 0) === start && visible.value.length === end - start) return
  visible.value = items.slice(start, end).map((item, i) => ({
    item,
    index: start + i,
    top: offsets[start + i],
  }))
}

function restore() {
  const el = stream.value
  if (!el?.isConnected || !list.value) return
  anchorAfterPrepend = undefined
  el.scrollTop = follow.value ? el.scrollHeight : list.value.offsetTop + top
  scrollable.value = el.scrollHeight > el.clientHeight + 1
  if (!scrollable.value && !props.s.loading) follow.value = true
  lastScroll = el.scrollTop
  top = lastScroll - list.value.offsetTop
}
function onScroll() {
  const el = stream.value
  // A queued scroll can fire after minimizing or switching panes.
  if (!el?.isConnected || !list.value || el.scrollTop === lastScroll) return
  const up = el.scrollTop < lastScroll
  lastScroll = el.scrollTop
  top = el.scrollTop - list.value.offsetTop
  follow.value = el.scrollHeight - el.clientHeight - el.scrollTop < 24
  if (up && el.scrollTop <= 48) older()
  selected.value = undefined
  renderWindow()
}

function onWheel(event: WheelEvent) {
  // At the top (including five short turns without a scrollbar) a wheel
  // gesture won't fire a scroll event.
  if (event.deltaY < 0 && !event.ctrlKey && stream.value?.scrollTop === 0) older()
}

// Keep the first visible row at the same pixel when an image decodes, a
// disclosure opens, or estimated rows above it receive their actual heights.
function measure() {
  const root = list.value
  // A cached board has no layout. Keep the last visible row heights and anchor.
  if (!root?.isConnected) return
  // At scrollTop 0 the history button sits above the old first row. After
  // a prepend that same pixel can belong to a newly inserted, unmeasured row.
  const anchor = anchorAfterPrepend ?? rowAt(top + 16)
  const before = offsets[anchor]
  let from = items.length
  if (width !== root.clientWidth) {
    width = root.clientWidth
    heights = new WeakMap()
    from = 0
  }
  for (const el of root.children) {
    const i = Number((el as HTMLElement).dataset.index)
    const size = el.getBoundingClientRect().height
    if (items[i] && heights.get(items[i]) !== size) {
      heights.set(items[i], size)
      from = Math.min(from, i)
    }
  }
  if (from < items.length) {
    reflow(from)
    top += offsets[anchor] - before
  }
  renderWindow(from < items.length)
  nextTick(restore)
}
const observer = new ResizeObserver(() => {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0
      measure()
    })
})
// Correct estimated offsets before newly mounted rows are painted. Subsequent
// size changes (streaming, decoded images) are batched by ResizeObserver.
watch(
  visible,
  () => {
    if (list.value) measure()
  },
  { flush: 'post' },
)
const vMeasure = {
  mounted: (el: HTMLElement) => observer.observe(el),
  unmounted: (el: HTMLElement) => observer.unobserve(el),
}
function reset() {
  if (!list.value) return
  const anchor = rowAt(top + 16)
  const old = items
  const delta = top - offsets[anchor]
  items = messages.value
  anchorAfterPrepend = undefined
  reflow(0)
  if (!follow.value && old[anchor]) {
    const index = items.indexOf(old[anchor])
    if (index >= 0) {
      top = offsets[index] + delta
      if (index > anchor) anchorAfterPrepend = index
    } else {
      // Compact mode may remove the row being read. Stay in that turn.
      const prompt = old.slice(0, anchor + 1).findLast((item) => item.type === 'userMessage')
      top = offsets[Math.max(0, prompt ? items.indexOf(prompt) : 0)]
    }
  }
  renderWindow(true)
  nextTick(restore)
}
function toBottom() {
  follow.value = true
  selected.value = undefined
  renderWindow()
  nextTick(restore)
}
function jump(index: number) {
  follow.value = false
  top = offsets[index] - 14
  selected.value = items[index]
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => (selected.value = undefined), 1500)
  renderWindow()
  nextTick(restore)
}
function older() {
  if (!props.s.cursor || props.s.loading) return
  follow.value = false
  void loadTurns(props.s)
}
onMounted(() => {
  width = list.value!.clientWidth
  observer.observe(stream.value!)
  observer.observe(footer.value!)
  reset()
  locate()
})
// Reattach at the saved position before the first paint or a queued scroll event.
onActivated(restore)
function locate() {
  if (!props.s.locateItem || !list.value) return
  const i = items.findIndex((item) => item.id === props.s.locateItem)
  if (i >= 0) jump(i)
  else if (follow.value) releaseHistory()
  props.s.locateItem = undefined
}
watch(() => props.s.locateItem, locate, { flush: 'post' })
watch(messages, reset)
onBeforeUnmount(() => {
  releaseHistory()
  observer.disconnect()
  cancelAnimationFrame(frame)
  clearTimeout(flashTimer)
})
defineExpose({ toBottom, reviewCurrent })
</script>

<template>
  <div class="stream scroll" ref="stream" @scroll.passive="onScroll" @wheel.passive="onWheel">
    <div class="flow" :class="{ indexed: showRail }">
      <button class="plain history-load" @click="older" v-if="s.cursor" :disabled="s.loading">
        <LoaderCircle v-if="s.loading" class="spin" :size="14" />
        {{ s.loading ? '正在读取会话…' : '加载更早的消息' }}
      </button>
      <div v-else-if="s.loading" class="no-rows"><LoaderCircle class="spin" :size="16" />正在读取会话…</div>
      <div v-if="!s.items.length && !s.turnTime && !s.active && !s.loading && !s.problem" class="blank mini">
        <img src="./crew.webp" alt="" draggable="false" />
        <h3>{{ s.cwd ? nameOf(s.cwd) : '开始新会话' }}</h3>
        <p v-if="isTemporary(s.cwd)">文件保存在独立目录，关闭后可从历史会话继续。</p>
        <p v-else-if="s.threadId">这段会话暂无可显示的消息。</p>
        <p v-else>{{ s.cwd ? '输入任务，开始这个项目的会话' : '可以先写任务，再选择项目或临时会话' }}</p>
      </div>
      <div class="message-list" ref="list" :style="{ height: total + 'px' }">
        <div
          v-for="row in visible"
          :key="row.item.id"
          v-measure
          class="message-row"
          :class="{ located: row.item === selected }"
          :data-index="row.index"
          :style="{ top: row.top + 'px' }"
        >
          <TurnTime
            v-if="row.item.type === 'turnTime'"
            :item="row.item"
            :reply="timedReply(row.item)"
            :forking="forking || s.loading"
            @fork="fork"
          />
          <GeneratedImage v-else-if="row.item.type === 'imageGeneration'" :item="row.item" />
          <ExecutionLog v-else-if="records.groups.has(row.item)" :steps="records.groups.get(row.item)!" />
          <Message
            v-else
            :item="row.item"
            :cwd="s.cwd"
            :reported="row.item.turnId ? records.editsByTurn.get(row.item.turnId) : undefined"
            :forking="forking || s.loading"
            :timed="timedReply(row.item) === row.item"
            :reply="
              records.replies.has(row.item) && !(s.active && (!s.turnId || row.item.turnId === s.turnId))
            "
            @edit="editing = row.item"
            @fork="fork"
            @review="review = { item: row.item, path: $event }"
          />
        </div>
      </div>
      <div class="message-footer" ref="footer">
        <slot />
        <TurnTime
          v-if="s.turnTime"
          :item="s.turnTime"
          :reply="timedReply(s.turnTime)"
          :forking="forking || s.loading"
          @fork="fork"
        />
      </div>
    </div>
  </div>
  <EditMessage v-if="editing" :s="s" :item="editing" @close="editing = undefined" @sent="toBottom" />
  <TurnReview
    v-if="reviewedEdits"
    :edits="reviewedEdits"
    :path="review === 'current' ? undefined : review?.path"
    @close="review = undefined"
  />
  <TurnRail
    v-if="showRail"
    :turns="turns"
    :current="current"
    :more="!!s.cursor"
    :loading="s.loading"
    @jump="jump"
    @older="older"
  />
  <button v-if="!follow && scrollable" @click="toBottom" class="jump icon" title="回到最新消息">
    <ArrowDown />
  </button>
</template>
