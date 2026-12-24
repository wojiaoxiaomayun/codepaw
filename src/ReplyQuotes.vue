<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { Check, Ellipsis, MessageSquareQuote, Pencil, Trash2 } from 'lucide-vue-next'
import type { ReplyQuote } from './draft'
import { shortLabel } from './textPreview'

const props = defineProps<{ quotes: ReplyQuote[] }>()
const emit = defineEmits<{ done: [] }>()
const id = useId()
const chip = ref<HTMLButtonElement>()
const panel = ref<HTMLDivElement>()
const last = computed(() => props.quotes[props.quotes.length - 1])
const editing = ref<ReplyQuote>()
const opened = ref(false)
let pinned = false
let delay: ReturnType<typeof setTimeout>

function place() {
  const el = panel.value
  const box = chip.value?.getBoundingClientRect()
  if (!el || !box || !el.matches(':popover-open')) return
  const above = box.top > innerHeight - box.bottom
  const space = above ? box.top : innerHeight - box.bottom
  el.style.maxHeight = Math.min(420, space - 18) + 'px'
  el.style.left = Math.max(10, Math.min(box.left, innerWidth - el.offsetWidth - 10)) + 'px'
  el.style.top = above ? 'auto' : box.bottom + 6 + 'px'
  el.style.bottom = above ? innerHeight - box.top + 6 + 'px' : 'auto'
}
function cleanup() {
  clearTimeout(delay)
  pinned = false
  opened.value = false
  editing.value = undefined
  window.removeEventListener('scroll', place, true)
  window.removeEventListener('resize', place)
}
onBeforeUnmount(cleanup)
function show(pin = false) {
  clearTimeout(delay)
  pinned ||= pin
  if (panel.value?.matches(':popover-open')) return
  panel.value?.showPopover()
  opened.value = true
  window.addEventListener('scroll', place, true)
  window.addEventListener('resize', place)
  place()
}
function toggle() {
  if (pinned) panel.value?.hidePopover()
  else show(true)
}
function hover() {
  clearTimeout(delay)
  if (opened.value) return
  delay = setTimeout(() => show(), 180)
}
function leave() {
  clearTimeout(delay)
  if (!pinned) delay = setTimeout(() => panel.value?.hidePopover(), 180)
}
async function edit(quote: ReplyQuote) {
  pinned = true
  editing.value = quote
  await nextTick()
  const field = panel.value?.querySelector('textarea')
  field?.focus({ preventScroll: true })
  field?.scrollIntoView({ block: 'nearest' })
}
function done() {
  panel.value?.hidePopover()
  emit('done')
}
function remove(index?: number) {
  if (index === undefined || props.quotes[index] === editing.value) editing.value = undefined
  if (index === undefined) props.quotes.splice(0)
  else props.quotes.splice(index, 1)
  if (!props.quotes.length) done()
}
function key(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    done()
  }
}
</script>

<template>
  <div class="reply-quotes" @pointerenter="hover" @pointerleave="leave">
    <button
      ref="chip"
      type="button"
      class="quote-chip"
      aria-label="查看引用和评论"
      :aria-expanded="opened"
      :aria-controls="id"
      :popovertarget="id"
      @click.prevent="toggle"
    >
      <MessageSquareQuote :size="15" class="accent" />
      <span class="summary">
        <strong class="truncate">{{ shortLabel(last.comment.trim()) || '所选文本' }}</strong>
        <span class="truncate">“{{ shortLabel(last.text) }}”</span>
      </span>
      <small v-if="quotes.length > 1">{{ quotes.length }}</small>
      <Ellipsis :size="15" />
    </button>
    <div
      :id="id"
      ref="panel"
      class="quote-popover"
      popover="auto"
      role="group"
      aria-label="引用和评论"
      @toggle="!panel?.matches(':popover-open') && cleanup()"
      @pointerdown="pinned = true"
      @keydown.stop
    >
      <div class="quote-list scroll">
        <div v-for="(quote, i) in quotes" :key="i" class="quote-row">
          <span class="number">{{ i + 1 }}</span>
          <div class="row">
            <span>所选文本</span>
            <button class="icon ml" title="编辑评论" aria-label="编辑评论" @click="edit(quote)">
              <Pencil />
            </button>
            <button class="icon remove" title="移除引用" aria-label="移除引用" @click="remove(i)">
              <Trash2 />
            </button>
          </div>
          <div class="excerpt scroll">{{ quote.text }}</div>
          <template v-if="editing === quote">
            <textarea
              v-model="quote.comment"
              rows="2"
              aria-label="用户评论"
              placeholder="写下评论，Shift + Enter 换行"
              @keydown="key"
            ></textarea>
            <button class="plain ml finish" @click="done"><Check :size="13" />完成</button>
          </template>
          <template v-else-if="quote.comment.trim()">
            <div class="label">用户评论</div>
            <div class="comment">{{ quote.comment }}</div>
          </template>
          <button v-else class="plain add-comment" @click="edit(quote)">添加评论</button>
        </div>
      </div>
      <div class="quote-actions row">
        <button class="plain ml" @click="remove()">全部移除</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.reply-quotes {
  width: fit-content;
  max-width: 100%;
  margin: 1px 1px 8px;
}
.quote-chip {
  background: var(--surface);
  border: 1px solid var(--edge);
  padding: 6px 9px;
  gap: 9px;
  max-width: min(290px, 100%);
  text-align: left;
  color: var(--muted);
  font-size: 12px;
}
.summary {
  display: grid;
  gap: 1px;
  min-width: 0;
}
.summary strong {
  color: var(--text);
  font-weight: 550;
}
.quote-chip small {
  padding: 1px 6px;
  background: var(--highlight);
  color: var(--accent);
  border-radius: var(--radius-pill);
}
.quote-popover {
  position: fixed;
  inset: auto;
  width: min(384px, 100vw - 20px);
  margin: 0;
  padding: 0;
  border: 1px solid var(--edge);
  border-radius: var(--radius-toolbar);
  box-shadow: var(--shadow);
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
  text-align: left;
}
.quote-popover:popover-open {
  display: flex;
  flex-direction: column;
}
.quote-list,
.excerpt {
  overscroll-behavior: contain;
}
.quote-row {
  position: relative;
  padding: 9px 12px 10px 35px;
}
.quote-row + .quote-row,
.quote-actions {
  border-top: 1px solid var(--border);
}
.number {
  position: absolute;
  left: 13px;
  top: 13px;
}
.number,
.quote-row .row,
.label {
  color: var(--muted);
  font-size: 12px;
}
.quote-row .row {
  gap: var(--item-gap);
}
.quote-row .icon {
  width: 24px;
  height: 24px;
}
.quote-row .icon svg {
  width: 14px;
}
.quote-row .remove:hover {
  color: var(--red);
}
.excerpt,
.comment {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.6;
  color: var(--text);
}
.excerpt {
  max-height: min(200px, 26vh);
}
.label,
.quote-row textarea,
.add-comment,
.finish {
  margin-top: 8px;
}
.quote-row textarea {
  width: 100%;
  font-size: 13px;
  min-height: 54px;
  max-height: 96px;
  padding: 7px 9px;
  background: var(--raised);
  border: 1px solid var(--accent);
  border-radius: var(--radius-option);
  resize: none;
}
.quote-popover .plain {
  font-size: 12px;
  padding: 4px 7px;
}
.quote-popover .add-comment,
.quote-popover .finish {
  color: var(--accent);
  background: var(--highlight);
}
.quote-actions {
  flex-shrink: 0;
  padding: 5px 8px;
}
</style>
