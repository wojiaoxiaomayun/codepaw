<script lang="ts">
let worker: Worker | undefined
let job = 0
type Token = { content: string; color?: string }
type Piece = Token & { hit?: number; referenced?: boolean }
const height = 22
</script>
<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { ArrowDown, ArrowUp, CornerDownLeft, Hash, Search, X } from 'lucide-vue-next'
import type { SourceRange, SourceRef } from './fileRefs'

const props = defineProps<{ file: SourceRef; source: string; full: boolean; light: boolean }>()
const emit = defineEmits<{ selectionMenu: [event: MouseEvent, range: SourceRange, text: string] }>()
const lines = computed(() => props.source.split(/\r\n?|\n/))
const count = computed(() => lines.value.length)
const viewport = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const jump = ref<HTMLInputElement>()
const row = ref(props.file.line)
const end = ref(props.file.end)
const query = ref('')
const lineInput = ref('')
const active = ref(0)
const top = ref(0)
const visible = ref(44)
const first = computed(() => Math.max(0, top.value - 16))
const last = computed(() => Math.min(count.value, top.value + visible.value + 16))
const colors = shallowRef<{ start: number; tokens: Token[][] }>()
const observer = new ResizeObserver(() => {
  if (viewport.value) visible.value = Math.ceil(viewport.value.clientHeight / height)
})
function scroll() {
  top.value = Math.floor((viewport.value?.scrollTop || 0) / height)
}
function locate(number: number) {
  const box = viewport.value
  if (!box) return
  const offset = Math.min(count.value, Math.max(1, number)) - 1
  box.scrollTop = Math.max(0, 10 + (offset - Math.min(Math.floor(box.clientHeight / height / 3), 6)) * height)
  box.scrollLeft = 0
  scroll()
}
onMounted(() => {
  observer.observe(viewport.value!)
  nextTick(() => locate(props.file.line || 1))
})
onUnmounted(() => observer.disconnect())

// Keep highlighting off the UI thread. For large files only send the current
// window and some preceding context; the original text stays searchable.
const chunk = computed(() =>
  count.value < 1600 && props.source.length < 128000 ? -1 : Math.floor(top.value / 160),
)
watch(
  [chunk, () => props.light, () => props.source],
  ([block, light], _, cleanup) => {
    colors.value = undefined
    const start = block < 0 ? 0 : Math.max(0, block * 160 - 100)
    const code = lines.value.slice(start, block < 0 ? undefined : (block + 2) * 160).join('\n')
    if (code.length > 256000 || code.split('\n').some((line) => line.length > 16000)) return
    const id = ++job
    const timer = window.setTimeout(
      () => {
        worker ??= new Worker(new URL('./sourceHighlighter.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => {
          if (data.id === id) colors.value = { start, tokens: data.tokens }
        }
        worker.postMessage({ id, code, light, path: props.file.path })
      },
      block < 0 ? 0 : 45,
    )
    cleanup(() => {
      clearTimeout(timer)
      if (worker && id === job) worker.onmessage = null
    })
  },
  { immediate: true },
)

// A cumulative match count per line avoids allocating a DOM node (or an
// object) for every match in the file, even for very common searches.
const pattern = computed(() =>
  query.value ? new RegExp(query.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : undefined,
)
const counts = computed(() => {
  const re = pattern.value
  if (!re) return []
  let n = 0
  return lines.value.map((line) => {
    while (re.test(line)) n++
    return n
  })
})
const total = computed(() => counts.value.at(-1) || 0)
const matchLine = computed(() => counts.value.findIndex((n) => n > active.value))
function step(delta: number) {
  if (!total.value) return
  active.value = (active.value + delta + total.value) % total.value
  locate(matchLine.value + 1)
  nextTick(reveal)
}
function reveal() {
  const box = viewport.value
  const mark = box?.querySelector<HTMLElement>('.current-hit')
  if (!box || !mark) return
  const left = mark.getBoundingClientRect().left - box.getBoundingClientRect().left
  if (left < 65 || left + mark.offsetWidth > box.clientWidth - 12)
    box.scrollLeft += left - box.clientWidth / 3
}
watch(query, () => {
  active.value = 0
  step(0)
})
watch(colors, () => {
  if (total.value) nextTick(reveal)
})
function go() {
  const n = Number(lineInput.value)
  if (!Number.isInteger(n) || n < 1 || n > count.value) {
    jump.value?.select()
    return
  }
  row.value = n
  end.value = undefined
  locate(n)
  viewport.value?.focus({ preventScroll: true })
}
function clearSearch() {
  query.value = ''
  search.value?.focus()
}
function keys(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || !props.full) return
  const key = event.key.toLowerCase()
  if (key !== 'f' && key !== 'g') return
  event.preventDefault()
  const field = key === 'f' ? search.value : jump.value
  field?.focus()
  field?.select()
}
defineExpose({ keys })

// The browser normalizes backward selections. Measure the text before each
// endpoint across all syntax/search spans. Line numbers are CSS, not text.
function sourcePoint(node: Node, offset: number) {
  const element = node instanceof Element ? node : node.parentElement
  const parent = element?.closest<HTMLElement>('.source-row')
  if (!parent || !viewport.value?.contains(parent)) return
  const prefix = document.createRange()
  prefix.selectNodeContents(parent)
  prefix.setEnd(node, offset)
  return { line: Number(parent.dataset.line), column: prefix.toString().length + 1 }
}
function selectionMenu(event: MouseEvent) {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const a = sourcePoint(range.startContainer, range.startOffset)
  const b = sourcePoint(range.endContainer, range.endOffset)
  if (!a || !b) return
  const text = selection.toString()
  if (!text) return
  emit('selectionMenu', event, { line: a.line, column: a.column, end: b.line, endColumn: b.column }, text)
}

// A search term may cross several Shiki tokens. Split at both boundaries
// without injecting HTML or changing the text copied from the code pane.
function pieces(text: string, index: number): Piece[] {
  const syntax = colors.value
  const tokens = syntax?.tokens[index - syntax.start] ?? [{ content: text }]
  const re = pattern.value
  let hit = counts.value[index - 1] || 0
  if (!re || counts.value[index] === hit) return tokens
  const result: Piece[] = []
  re.lastIndex = 0
  // A minified file can contain millions of hits on a single line. In that
  // case only split out the current hit, keeping navigation and counts exact.
  const dense = counts.value[index] - hit > 1000
  if (dense && index !== matchLine.value) return tokens
  if (dense) {
    while (hit < active.value && re.test(text)) hit++
  }
  let match = re.exec(text)
  let pos = 0
  for (const { content, color } of tokens) {
    const stop = pos + content.length
    while (pos < stop) {
      const inside = match && pos >= match.index
      const boundary = match ? match.index + (inside ? match[0].length : 0) : stop
      const next = Math.min(stop, boundary)
      result.push({ content: text.slice(pos, next), color, hit: inside ? hit : undefined })
      pos = next
      if (inside && pos === boundary) {
        hit++
        match = dense ? null : re.exec(text)
      }
    }
  }
  return result
}
function rowParts(text: string, index: number): Piece[] {
  const parts = pieces(text, index)
  const { line, column, end, endColumn } = props.file
  const n = index + 1
  if (!line || !column || !end || !endColumn || n < line || n > end || row.value !== line) return parts
  const from = n === line ? column - 1 : 0
  const to = n === end ? endColumn - 1 : text.length
  let offset = 0
  const result: Piece[] = []
  for (const part of parts) {
    const start = offset
    offset += part.content.length
    if (offset <= from || start >= to) {
      result.push(part)
      continue
    }
    if (start < from) result.push({ ...part, content: text.slice(start, from) })
    result.push({
      ...part,
      content: text.slice(Math.max(start, from), Math.min(offset, to)),
      referenced: true,
    })
    if (offset > to) result.push({ ...part, content: text.slice(to, offset) })
  }
  return result
}
const rows = computed(() =>
  lines.value.slice(first.value, last.value).map((line, i) => ({
    n: first.value + i + 1,
    parts: rowParts(line, first.value + i),
  })),
)
</script>

<template>
  <div v-if="full" class="source-tools row">
    <div class="find row">
      <Search :size="15" />
      <input
        ref="search"
        v-model="query"
        aria-label="搜索文件内容"
        placeholder="搜索文件内容"
        spellcheck="false"
        @keydown.enter.prevent="step($event.shiftKey ? -1 : 1)"
      />
      <kbd v-if="!query">Ctrl F</kbd>
      <span v-else class="matches">{{ total ? active + 1 + ' / ' + total : '无匹配' }}</span>
      <button v-if="query" class="icon" title="清空搜索" @click="clearSearch">
        <X />
      </button>
      <button class="icon" title="上一个匹配 (Shift + Enter)" :disabled="!total" @click="step(-1)">
        <ArrowUp />
      </button>
      <button class="icon" title="下一个匹配 (Enter)" :disabled="!total" @click="step(1)">
        <ArrowDown />
      </button>
    </div>
    <form class="line-jump row" @submit.prevent="go">
      <Hash :size="14" />
      <input
        ref="jump"
        v-model="lineInput"
        type="number"
        required
        min="1"
        :max="count"
        aria-label="跳转到行"
        placeholder="行号"
      />
      <kbd v-if="!lineInput">Ctrl G</kbd>
      <button class="icon" title="跳转到行"><CornerDownLeft /></button>
    </form>
  </div>
  <div
    class="source-code scroll"
    ref="viewport"
    @scroll="scroll"
    @contextmenu.prevent.stop="selectionMenu"
    tabindex="0"
    aria-label="文件内容"
    :style="{ '--digits': String(count).length + 'ch', '--row-height': height + 'px' }"
  >
    <div
      class="source-lines"
      :style="{ paddingTop: first * height + 'px', paddingBottom: (count - last) * height + 'px' }"
    >
      <div
        v-for="line in rows"
        :key="line.n"
        class="source-row"
        :data-line="line.n"
        :class="{
          located:
            row && line.n >= row && line.n <= (end || row) && !(line.n === end && file.endColumn === 1),
          found: line.n === matchLine + 1,
        }"
      >
        <span class="line-number" :data-number="line.n" aria-hidden="true"></span>
        <code
          ><span
            v-for="(part, i) in line.parts"
            :key="i"
            :style="{ color: part.color }"
            :class="{
              referenced: part.referenced,
              hit: part.hit !== undefined,
              'current-hit': part.hit === active,
            }"
            >{{ part.content }}</span
          ></code
        >
      </div>
    </div>
  </div>
  <footer class="row">
    <span v-if="row" class="range">第 {{ row }}{{ end && row < end ? '–' + end : '' }} 行</span>
    <span v-if="(end || row || 0) > count" class="stale">引用超出当前文件</span>
    <span v-else-if="full && total">匹配在第 {{ matchLine + 1 }} 行</span>
    <span class="ml">共 {{ count }} 行</span>
    <span v-if="full">当前工作区 · 只读</span>
  </footer>
</template>

<style scoped>
.source-tools {
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  gap: 12px;
}
.find,
.line-jump {
  background: var(--raised);
  border: 1px solid var(--border);
  color: var(--muted);
  padding: 3px 5px 3px 10px;
  gap: 5px;
  border-radius: 9px;
  font-size: 13px;
  min-width: 0;
}
.find:focus-within,
.line-jump:focus-within {
  border-color: var(--accent);
}
.find {
  flex: 1;
}
.line-jump {
  width: 170px;
}
input {
  flex: 1;
  width: 0;
  color: var(--text);
  padding-left: 3px;
}
input::-webkit-inner-spin-button {
  appearance: none;
}
kbd,
.matches {
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}
.icon {
  width: 26px;
  height: 26px;
}
.source-code {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: var(--code);
  color: var(--normal);
  outline: none;
  overflow-anchor: none;
  user-select: text;
}
.source-lines {
  min-width: 100%;
  width: max-content;
  font:
    13px/var(--row-height) 'Geist Mono',
    Consolas,
    'Microsoft Yahei UI',
    monospace;
  font-variant-ligatures: none;
  tab-size: 4;
  margin: 10px 0;
}
.source-row {
  display: flex;
  height: var(--row-height);
  padding-right: 22px;
  --line-bg: var(--code);
  background: var(--line-bg);
}
.source-row:hover {
  --line-bg: color-mix(in srgb, var(--raised) 50%, var(--code));
}
.source-row.located {
  --line-bg: color-mix(in srgb, var(--accent) 12%, var(--code));
}
.source-row.found {
  --line-bg: color-mix(in srgb, var(--amber) 8%, var(--code));
}
.line-number {
  background: var(--line-bg);
  position: sticky;
  left: 0;
  width: calc(max(2ch, var(--digits)) + 34px);
  padding-right: 14px;
  margin-right: 6px;
  text-align: right;
  color: var(--dim);
  user-select: none;
  border-right: 1px solid var(--border);
}
.line-number::before {
  content: attr(data-number);
  font-size: 12px;
}
.located .line-number {
  color: var(--accent);
  box-shadow: inset 3px 0 var(--accent);
}
code {
  font: inherit;
  white-space: pre;
  padding-left: 7px;
}
.referenced {
  background: color-mix(in srgb, var(--accent) 25%, transparent);
}
.hit {
  color: var(--text) !important;
  background: color-mix(in srgb, var(--amber) 38%, transparent);
}
.current-hit {
  background: var(--amber);
  color: var(--bg) !important;
}
footer.row {
  height: auto;
  padding: 8px 16px;
  font-size: 12px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  gap: 14px;
}
.range {
  color: var(--accent);
}
.stale {
  color: var(--amber);
}
</style>
